// Door lock widget (#1092) in the browser: state text, action buttons, the
// confirmation before "open", and what each preset writes where.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/lock-ui.mjs
//
// captureWrites() keeps every click off the socket; the datapoints live under a root
// that exists nowhere. Screenshots of each case go to tools/tests/out/lock-*.png.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const OUT = 'tools/tests/out';
mkdirSync(OUT, { recursive: true });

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
const ctx = await browser.newContext({ viewport: { width: 900, height: 700 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
await page.evaluate(() => window.__auraShot.captureWrites(true));

const R = 'aura-selftest.0.lock';
const writes = (reset = false) => page.evaluate((r) => window.__auraShot.writes(r), reset);
/** The writes since the last call, then a fresh log. */
const take = async () => {
    const l = await writes();
    await writes(true);
    return l;
};
let n = 0;

/** Mounts one lock widget with the given state values and options. */
async function show(values, datapoint, options, layout = 'default', h = 5) {
    const id = `lock-${++n}`;
    await page.evaluate(
        ([vals, wid, dp, opts, lay, hh]) => {
            window.__auraShot.mockServerState(vals);
            window.__auraShot.mock(vals);
            window.__auraShot.showWidgets([
                {
                    id: wid,
                    type: 'lock',
                    title: 'Haustür',
                    datapoint: dp,
                    layout: lay,
                    gridPos: { x: 0, y: 0, w: 8, h: hh },
                    options: opts,
                },
            ]);
        },
        [values, id, datapoint, options, layout, h],
    );
    await page.waitForSelector(`.aura-widget-${id}`, { timeout: 10000 });
    // Offline the socket never connects and useDatapoint takes no live updates; a
    // simulated reconnect makes the widget subscribe, so later mock() calls arrive.
    await page.evaluate((vals) => {
        window.__auraShot.simulateDisconnect();
        window.__auraShot.simulateReconnect(vals);
    }, values);
    await page.waitForTimeout(400);
    await writes(true);
    return id;
}
const text = (id) => page.evaluate((w) => document.querySelector(`.aura-widget-${w}`)?.innerText ?? '', id);
const buttons = (id) =>
    page.evaluate(
        (w) =>
            [...document.querySelectorAll(`.aura-widget-${w} [data-aura-lock-action]`)].map(
                (b) => b.dataset.auraLockAction,
            ),
        id,
    );
const press = async (id, action) => {
    await page.click(`.aura-widget-${id} [data-aura-lock-action="${action}"]`);
    await page.waitForTimeout(250);
};
const confirmYes = async (id) => {
    await page.click(`.aura-widget-${id} button:has-text("Ja")`);
    await page.waitForTimeout(250);
};
const shot = (id, name) => page.locator(`.aura-widget-${id}`).screenshot({ path: `${OUT}/lock-${name}.png` });

// ── 1. Matter / type-detector: ACTUAL read, SET written, OPEN button ─────────
const M = `${R}.matter`;
let id = await show({ [`${M}.ACTUAL`]: false }, `${M}.ACTUAL`, {
    lockPreset: 'typedetector',
    lockCommandDp: `${M}.SET`,
    cmdOpenDp: `${M}.OPEN`,
});
check('matter: shows "Verriegelt"', (await text(id)).includes('Verriegelt'), await text(id));
eq('matter: three actions', await buttons(id), ['lock', 'unlock', 'open']);
await shot(id, 'matter-locked');
await press(id, 'unlock');
let log = await take();
eq(
    'matter: unlock writes SET true at once',
    log.map((w) => [w.id, w.val]),
    [[`${M}.SET`, true]],
);
check('matter: shows "Fährt" until the state answers', (await text(id)).includes('Fährt'), await text(id));
await page.evaluate((dp) => window.__auraShot.mock({ [dp]: true }), `${M}.ACTUAL`);
await page.waitForTimeout(300);
check('matter: answer → "Entriegelt"', (await text(id)).includes('Entriegelt'), await text(id));

// Open asks first and writes nothing yet.
await press(id, 'open');
log = await take();
eq('matter: open writes nothing before confirming', log.length, 0);
check('matter: confirmation is up', (await text(id)).includes('Ja'), await text(id));
await shot(id, 'matter-confirm');
await confirmYes(id);
log = await take();
eq(
    'matter: confirmed open writes OPEN true',
    log.map((w) => [w.id, w.val]),
    [[`${M}.OPEN`, true]],
);

// ── 2. HmIP-DLD: LOCK_STATE read, LOCK_TARGET_LEVEL 0/1/2 ───────────────────
const H = `${R}.hmip.1`;
id = await show({ [`${H}.LOCK_STATE`]: 2, [`${H}.ACTIVITY_STATE`]: 3 }, `${H}.LOCK_STATE`, {
    lockPreset: 'hmip_dld',
    lockCommandDp: `${H}.LOCK_TARGET_LEVEL`,
    movingDp: `${H}.ACTIVITY_STATE`,
    movingValues: '1,2',
    confirmOpen: false,
});
check('hmip: 2 = "Entriegelt"', (await text(id)).includes('Entriegelt'), await text(id));
await press(id, 'lock');
log = await take();
eq(
    'hmip: lock writes TARGET_LEVEL 0',
    log.map((w) => [w.id, w.val]),
    [[`${H}.LOCK_TARGET_LEVEL`, 0]],
);
await page.evaluate((v) => window.__auraShot.mock(v), { [`${H}.LOCK_STATE`]: 1 });
await page.waitForTimeout(200);
await press(id, 'open');
log = await take();
eq(
    'hmip: open without confirmation (confirmOpen false) writes 2',
    log.map((w) => w.val),
    [2],
);
await page.evaluate((v) => window.__auraShot.mock(v), { [`${H}.LOCK_STATE`]: 2 });
await page.waitForTimeout(300);
check('hmip: answer clears "Fährt"', (await text(id)).includes('Entriegelt'), await text(id));
await page.evaluate((v) => window.__auraShot.mock(v), { [`${H}.ACTIVITY_STATE`]: 1 });
await page.waitForTimeout(300);
check('hmip: ACTIVITY_STATE 1 → "Fährt"', (await text(id)).includes('Fährt'), await text(id));
check(
    'hmip: buttons locked while moving',
    await page.evaluate(
        (w) => [...document.querySelectorAll(`.aura-widget-${w} [data-aura-lock-action]`)].every((b) => b.disabled),
        id,
    ),
    '',
);

// ── 3. nuki-local: lockState numbers, one button per action, last action ────
const N = `${R}.nuki`;
id = await show(
    {
        [`${N}.status.lockState`]: 254,
        [`${N}.activity.lastActionText`]: 'Unlock',
        [`${N}.activity.lastUser`]: 'MQTT',
    },
    `${N}.status.lockState`,
    {
        lockPreset: 'nuki_local',
        cmdLockDp: `${N}.commands.lock`,
        cmdUnlockDp: `${N}.commands.unlock`,
        cmdOpenDp: `${N}.commands.unlatch`,
        lastActionDp: `${N}.activity.lastActionText`,
        lastUserDp: `${N}.activity.lastUser`,
    },
);
check('nuki: 254 = "Blockiert"', (await text(id)).includes('Blockiert'), await text(id));
check('nuki: last action line', (await text(id)).includes('Entriegeln · MQTT'), await text(id));
await shot(id, 'nuki-jammed');
await press(id, 'lock');
log = await take();
eq(
    'nuki: lock presses commands.lock',
    log.map((w) => [w.id, w.val]),
    [[`${N}.commands.lock`, true]],
);

// ── 4. NukiHub: text values; allowOpen off hides the button ─────────────────
const Q = `${R}.mqtt.lock`;
id = await show({ [`${Q}.state`]: 'unlatched' }, `${Q}.state`, {
    lockPreset: 'nukihub',
    lockCommandDp: `${Q}.action`,
    allowOpen: false,
});
check('nukihub: "unlatched" = "Geöffnet"', (await text(id)).includes('Geöffnet'), await text(id));
eq('nukihub: allowOpen false → no open button', await buttons(id), ['lock', 'unlock']);
await press(id, 'lock');
log = await take();
eq(
    'nukihub: lock writes the text "lock"',
    log.map((w) => [w.id, w.val]),
    [[`${Q}.action`, 'lock']],
);

// ── 5. Keymatic + compact: STATE itself, toggle + open ──────────────────────
const K = `${R}.keymatic.1`;
id = await show({ [`${K}.STATE`]: false }, `${K}.STATE`, { cmdOpenDp: `${K}.OPEN` }, 'compact', 2);
eq('compact locked: toggle = unlock, plus open', await buttons(id), ['unlock', 'open']);
await shot(id, 'compact');
await press(id, 'unlock');
log = await take();
eq(
    'keymatic: unlock writes STATE true',
    log.map((w) => [w.id, w.val]),
    [[`${K}.STATE`, true]],
);

// ── 6. Boolean preset has no "open" ─────────────────────────────────────────
id = await show({ [`${R}.bool.locked`]: true }, `${R}.bool.locked`, { lockPreset: 'boolean' });
eq('boolean: no open action', await buttons(id), ['lock', 'unlock']);
check('boolean: true = "Verriegelt"', (await text(id)).includes('Verriegelt'), await text(id));

// ── 7. Own symbol and colour per state ───────────────────────────────────────
id = await show({ [`${R}.look.state`]: false }, `${R}.look.state`, {
    lockedIcon: 'Star',
    lockedColor: 'rgb(255, 0, 255)',
    movingIcon: 'Hourglass',
    // A separate command DP: a write into the state DP itself would echo back at once.
    lockCommandDp: `${R}.look.cmd`,
});
const look = await page.evaluate((w) => {
    const root = document.querySelector(`.aura-widget-${w}`);
    const icon = root?.querySelector('svg.aura-widget-icon');
    const value = root?.querySelector('.aura-widget-value');
    return {
        icon: icon?.getAttribute('class') ?? '',
        iconColor: icon ? getComputedStyle(icon).color : '',
        valueColor: value ? getComputedStyle(value).color : '',
    };
}, id);
check('own icon for "locked"', !look.icon.includes('lucide-lock') && look.icon.includes('aura-widget-icon'), look.icon);
eq('own colour on the symbol', look.iconColor, 'rgb(255, 0, 255)');
eq('own colour on the state text', look.valueColor, 'rgb(255, 0, 255)');
await shot(id, 'own-look');
await press(id, 'unlock');
await take();
const moving = await page.evaluate(
    (w) => document.querySelector(`.aura-widget-${w} svg.aura-widget-icon`)?.getAttribute('class') ?? '',
    id,
);
check(
    'own "moving" icon does not spin',
    !moving.includes('lucide-loader') && !moving.includes('lucide-lock') && !moving.includes('animate-spin'),
    moving,
);

// ── 8. nuki-extended protocol (logs) ─────────────────────────────────────────
const X = `${R}.nukiext`;
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const logs = JSON.stringify([
    { name: 'User4', accountUserId: 1, action: 3, trigger: 0, state: 0, source: 0, date: iso(90) },
    { name: 'User3', action: 3, trigger: 255, state: 0, source: 2, date: iso(5) },
    { name: 'Nuki Keypad', action: 3, trigger: 255, state: 225, source: 2, date: iso(6) },
    { name: '', action: 2, trigger: 3, state: 0, source: 0, date: iso(60 * 30) },
    { name: '', action: 252, trigger: 0, state: 0, source: 0, date: iso(1) },
]);
id = await show({ [`${X}.state.lockState`]: 3, [`${X}.logs`]: logs }, `${X}.state.lockState`, {
    lockPreset: 'nuki_extended',
    lockCommandDp: `${X}._ACTION`,
    logDp: `${X}.logs`,
});
const lastLine = await page.evaluate(
    (w) => document.querySelector(`.aura-widget-${w} [data-aura-lock-log]`)?.textContent ?? '',
    id,
);
check('last line from the newest log entry', /User3 · (Fingerabdruck|Fingerprint)/.test(lastLine), lastLine);
await shot(id, 'log-line');
await page.click(`.aura-widget-${id} [data-aura-lock-log]`);
await page.waitForSelector('.aura-lock-log-modal', { timeout: 5000 });
const rows = await page.$$eval('.aura-lock-log-entry', (els) =>
    els.map((e) => ({ text: e.innerText.replace(/\s+/g, ' '), failed: e.hasAttribute('data-failed') })),
);
eq('log rows (252 left out)', rows.length, 4);
check('failed attempt marked', rows[1]?.failed === true, JSON.stringify(rows[1]));
check('app entry names the app', /User4 · App/.test(rows[2]?.text ?? ''), rows[2]?.text);
await page.locator('.aura-lock-log-modal > div').screenshot({ path: `${OUT}/lock-log-modal.png` });
await page.keyboard.press('Escape');
await page.waitForSelector('.aura-lock-log-modal', { state: 'detached', timeout: 3000 });
check('Escape closes the log', true);
id = await show(
    { [`${X}.state.lockState`]: 1, [`${X}.logs`]: logs },
    `${X}.state.lockState`,
    { lockPreset: 'nuki_extended', lockCommandDp: `${X}._ACTION`, logDp: `${X}.logs` },
    'compact',
    2,
);
check('compact: log button', (await page.$(`.aura-widget-${id} [data-aura-lock-log]`)) !== null);
await shot(id, 'log-compact');

// ── Forum wishes (#1092): highlight the possible actions, "open" always in a warning
//    colour, and the "Groß" layout (card) with the symbol filling the middle ─────────
const highlighted = (wid) =>
    page.evaluate(
        (w) =>
            [...document.querySelectorAll(`.aura-widget-${w} [data-aura-lock-action][data-highlight]`)].map(
                (b) => b.dataset.auraLockAction,
            ),
        wid,
    );
const HL = `${R}.hl`;
const hlOpts = { lockPreset: 'typedetector', lockCommandDp: `${HL}.SET`, cmdOpenDp: `${HL}.OPEN` };
id = await show({ [`${HL}.ACTUAL`]: false }, `${HL}.ACTUAL`, hlOpts);
eq('highlight current (default): locked → lock', await highlighted(id), ['lock']);
id = await show({ [`${HL}.ACTUAL`]: false }, `${HL}.ACTUAL`, { ...hlOpts, actionHighlight: 'available' });
eq('highlight available: locked → unlock + open', await highlighted(id), ['unlock', 'open']);
await page.evaluate((dp) => window.__auraShot.mock({ [dp]: true }), `${HL}.ACTUAL`);
await page.waitForTimeout(300);
eq('highlight available: unlocked → lock + open', await highlighted(id), ['lock', 'open']);
id = await show({ [`${HL}.ACTUAL`]: true }, `${HL}.ACTUAL`, {
    ...hlOpts,
    actionHighlight: 'none',
    openButtonColor: 'var(--accent-red)',
});
eq('highlight none + openButtonColor: only open', await highlighted(id), ['open']);
const openBorder = await page.evaluate(
    (w) => document.querySelector(`.aura-widget-${w} [data-aura-lock-action="open"]`)?.style.border ?? '',
    id,
);
check('open button in its own colour', openBorder.includes('--accent-red'), openBorder);
id = await show(
    { [`${HL}.ACTUAL`]: false },
    `${HL}.ACTUAL`,
    { ...hlOpts, actionHighlight: 'available', openButtonColor: 'var(--accent-red)' },
    'card',
    8,
);
const bigPx = await page.evaluate(
    (w) => document.querySelector(`.aura-widget-${w} .aura-lock-big svg`)?.getBoundingClientRect().height ?? 0,
    id,
);
check('card: big symbol fills the middle', bigPx > 80, `${Math.round(bigPx)} px`);
check('card: state text', (await text(id)).includes('Verriegelt'), await text(id));
eq('card: three actions', await buttons(id), ['lock', 'unlock', 'open']);
await shot(id, 'card-available');

// ── Interlock: an open door blocks locking or asks first (#1092) ─────────────
const IL = `${R}.interlock`;
const ilOpts = { lockPreset: 'typedetector', lockCommandDp: `${IL}.SET`, lockBlockDp: `${IL}.DOOR` };
id = await show({ [`${IL}.ACTUAL`]: true, [`${IL}.DOOR`]: true }, `${IL}.ACTUAL`, ilOpts);
check('interlock: "Tür offen" shown', (await text(id)).includes('Tür offen'), await text(id));
// aria-disabled: Playwright waits for "enabled"; a person can still press it and gets the notice.
await page.click(`.aura-widget-${id} [data-aura-lock-action="lock"]`, { force: true });
await page.waitForTimeout(250);
eq('interlock block: no write', await take(), []);
check(
    'interlock block: notice shown',
    (await page.locator(`.aura-widget-${id} [data-aura-lock-notice]`).count()) === 1,
);
await shot(id, 'interlock-blocked');
await page.click(`.aura-widget-${id} [data-aura-lock-notice] button`);
await press(id, 'unlock');
eq(
    'interlock: unlock still works',
    (await take()).map((w) => [w.id, w.val]),
    [[`${IL}.SET`, true]],
);
await page.evaluate((dp) => window.__auraShot.mock({ [dp]: false }), `${IL}.DOOR`);
await page.waitForTimeout(300);
check('interlock: door closed → no hint', !(await text(id)).includes('Tür offen'), await text(id));
await press(id, 'lock');
eq(
    'interlock: door closed → lock writes',
    (await take()).map((w) => [w.id, w.val]),
    [[`${IL}.SET`, false]],
);

id = await show({ [`${IL}.ACTUAL`]: true, [`${IL}.DOOR`]: 'open' }, `${IL}.ACTUAL`, {
    ...ilOpts,
    lockBlockMode: 'warn',
    confirmLock: true,
});
await press(id, 'lock');
eq('interlock warn: nothing before the answer', await take(), []);
check('interlock warn: asks', (await text(id)).includes('trotzdem verriegeln'), await text(id));
await confirmYes(id);
eq(
    'interlock warn: yes writes, no second question',
    (await take()).map((w) => [w.id, w.val]),
    [[`${IL}.SET`, false]],
);

id = await show({ [`${IL}.ACTUAL`]: true, [`${IL}.DOOR`]: true }, `${IL}.ACTUAL`, ilOpts, 'compact', 2);
const door = await page.evaluate((w) => {
    const el = document.querySelector(`.aura-widget-${w} [data-aura-lock-door]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { text: el.textContent.trim(), clipped: el.scrollWidth > Math.ceil(r.width) };
}, id);
eq('interlock compact: "Tür offen" in the state line, not cut', door, { text: '· Tür offen', clipped: false });
await shot(id, 'interlock-compact');

eq('no page errors', pageErrors, []);
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
