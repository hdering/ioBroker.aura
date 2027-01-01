// Door lock widget (#1092), edit dialog: "Gerät erkennen" fills preset and datapoints
// from the device of the state datapoint (nuki-local tree, HmIP-DLD tree), and the
// preset's values show greyed until "Benutzerdefiniert" is chosen.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/lock-config-ui.mjs
//
// The object view is mocked; nothing reaches ioBroker. Screenshot of the dialog:
// tools/tests/out/lock-config.png.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
mkdirSync('tools/tests/out', { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 1400 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });

const N = 'nuki-local.0.ABCDEF12';
const HD = 'hm-rpc.1.002A0000000000';
const st = (id, role, type, write = false) => ({ id, value: { type: 'state', common: { role, type, write } } });
const STATES = [
    st(`${N}.activity.lastActionText`, 'text', 'string'),
    st(`${N}.activity.lastDate`, 'date', 'string'),
    st(`${N}.activity.lastUser`, 'text', 'string'),
    st(`${N}.battery.percent`, 'value.battery', 'number'),
    st(`${N}.commands.lock`, 'button', 'boolean', true),
    st(`${N}.commands.unlatch`, 'button', 'boolean', true),
    st(`${N}.commands.unlock`, 'button', 'boolean', true),
    st(`${N}.status.doorOpen`, 'sensor.door', 'boolean'),
    st(`${N}.status.lockState`, 'value', 'number'),
    st(`${HD}.0.ERROR_JAMMED`, '', 'boolean'),
    st(`${HD}.0.LOW_BAT`, 'indicator.lowbat', 'boolean'),
    st(`${HD}.0.UNREACH`, 'indicator.unreach', 'boolean'),
    st(`${HD}.1.ACTIVITY_STATE`, '', 'number'),
    st(`${HD}.1.LOCK_STATE`, '', 'number'),
    st(`${HD}.1.LOCK_TARGET_LEVEL`, '', 'number', true),
];

/** Mounts one lock in edit mode and opens its edit dialog. */
async function openEditor(id, datapoint, options = {}) {
    await page.evaluate(
        ([wid, dp, opts, states, n, hd]) => {
            window.__auraShot.mockObjectView({ state: states });
            window.__auraShot.mockObject({ [n]: { type: 'device', common: {} }, [hd]: { type: 'device', common: {} } });
            window.__auraShot.mock({ [dp]: 1 });
            window.__auraShot.showWidgets(
                [
                    {
                        id: wid,
                        type: 'lock',
                        title: 'Haustür',
                        datapoint: dp,
                        gridPos: { x: 0, y: 0, w: 8, h: 5 },
                        options: opts,
                    },
                ],
                { editMode: true },
            );
            window.__auraShot.setEditMode(true);
        },
        [id, datapoint, options, STATES, N, HD],
    );
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__auraShot.unfoldSections());
    await page.locator(`.aura-widget-${id} .aura-edit-chrome button`).first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    await page.waitForTimeout(500);
}
const opts = (id) => page.evaluate((w) => window.__auraShot.widgetOptions(w), id);
const detect = async () => {
    await page.locator('[data-aura-cfg="lockDetect"]').click();
    await page.waitForTimeout(600);
};
const closeEditor = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
};

// ── nuki-local ──────────────────────────────────────────────────────────────
await openEditor('lc-nuki', `${N}.status.lockState`);
check(
    'section "Datenpunkte" holds the detect button',
    (await page.locator('[data-aura-cfg="lockDetect"]').count()) === 1,
);
await detect();
let o = await opts('lc-nuki');
eq('nuki: preset', o.lockPreset, 'nuki_local');
eq(
    'nuki: one datapoint per action',
    [o.cmdLockDp, o.cmdUnlockDp, o.cmdOpenDp],
    [`${N}.commands.lock`, `${N}.commands.unlock`, `${N}.commands.unlatch`],
);
eq(
    'nuki: last action',
    [o.lastActionDp, o.lastUserDp, o.lastTimeDp],
    [`${N}.activity.lastActionText`, `${N}.activity.lastUser`, `${N}.activity.lastDate`],
);
eq(
    'nuki: battery + door into the shared status keys',
    [o.batteryDp, o.windowDp],
    [`${N}.battery.percent`, `${N}.status.doorOpen`],
);
// The preset's values are shown, greyed.
const lockedField = page.locator('[data-aura-cfg="stateLocked"] input');
eq('preset values shown read-only', [await lockedField.inputValue(), await lockedField.isDisabled()], ['1', true]);
await page
    .locator('div.pointer-events-auto.rounded-xl.shadow-2xl')
    .first()
    .screenshot({ path: 'tools/tests/out/lock-config.png' })
    .catch(() => {});

// Custom starts from the mapping in effect and unlocks the fields.
await page.locator('[data-aura-cfg="lockPreset"] select').selectOption('custom');
await page.waitForTimeout(300);
o = await opts('lc-nuki');
eq(
    'custom copies the preset values',
    [o.lockPreset, o.stateLocked, o.stateMoving, o.cmdLockValue],
    ['custom', '1', '2,4,7', 'true'],
);
check('custom: fields editable', !(await lockedField.isDisabled()));
await closeEditor();

// ── HmIP-DLD ────────────────────────────────────────────────────────────────
await openEditor('lc-hmip', `${HD}.1.LOCK_STATE`);
await detect();
o = await opts('lc-hmip');
eq('hmip: preset + command', [o.lockPreset, o.lockCommandDp], ['hmip_dld', `${HD}.1.LOCK_TARGET_LEVEL`]);
eq(
    'hmip: moving / error / battery / unreach',
    [o.movingDp, o.errorDp, o.batteryDp, o.unreachDp],
    [`${HD}.1.ACTIVITY_STATE`, `${HD}.0.ERROR_JAMMED`, `${HD}.0.LOW_BAT`, `${HD}.0.UNREACH`],
);
await closeEditor();

// ── Widget that arrives with its datapoint set: detected on opening ─────────
await openEditor('lc-auto', `${HD}.1.LOCK_STATE`);
o = await opts('lc-auto');
eq(
    'unconfigured widget detected when the editor opens',
    [o.lockPreset, o.lockCommandDp],
    ['hmip_dld', `${HD}.1.LOCK_TARGET_LEVEL`],
);
await closeEditor();

// ── Detection keeps what the user already set elsewhere ─────────────────────
await openEditor('lc-keep', `${HD}.1.LOCK_STATE`, { confirmUnlock: true, allowOpen: false });
await detect();
o = await opts('lc-keep');
eq('detection merges, own settings stay', [o.lockPreset, o.confirmUnlock, o.allowOpen], ['hmip_dld', true, false]);
await closeEditor();

eq('no page errors', pageErrors, []);
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
