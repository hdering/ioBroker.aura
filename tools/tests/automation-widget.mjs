// Verifies the Schaltzentrale widget (issue #1096).
//
//   npm run dev            (or set AURA_BASE; needs a connected proxy target for the
//                           timer takeover check, which only runs while connected)
//   node tools/tests/automation-widget.mjs
//
// Checked: the registry (automations.registry) becomes one row per entry, grouped by
// kind; a timer shows its next run and a switch that writes timers.<key>.enabled; a
// countdown counts down and sends pause/+N/stop to countdowns.<key>.cmd; a protected
// entry has no name and no control; a never-published timer is greyed out with a hint;
// the "Aktiv" filter; groupBy room; kinds narrows the list; the timer widget takes an
// enabled value written from outside into its options instead of writing its own back;
// optional row fields (#1122): last run with reason, target state, kind icon — each can be switched off;
// only the scripts released in the widget (options.scripts) with their own name; allowAdd:
// "+" creates a timer in config.automations, the pencil edits and deletes it.
// Registry and live values come from the harness, writes are captured (captureWrites).
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const NS = 'aura.0';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
await page.evaluate(() => window.__auraShot.captureWrites(true));

const now = Date.now();
const registry = {
    v: 1,
    ts: now,
    items: [
        {
            kind: 'timer',
            key: 'k1',
            title: 'Flurlicht',
            targets: ['demo.light'],
            room: 'Flur',
            location: { layoutSlug: 'haus', tab: 'Wohnen', tabSlug: 'wohnen', widgetId: 'w-timer' },
            published: true,
            events: 2,
        },
        {
            kind: 'timer',
            key: 'k2',
            title: 'Garten',
            targets: ['demo.garden'],
            room: 'Garten',
            location: { layoutSlug: 'haus', tab: 'Außen', tabSlug: 'aussen' },
            published: false,
            events: 1,
        },
        {
            kind: 'countdown',
            key: 'c1',
            title: 'Kaffee',
            targets: ['demo.coffee'],
            room: 'Küche',
            location: { popupId: 'v1', popup: 'Küche', card: 'Maschine' },
            published: true,
        },
        {
            kind: 'timer',
            key: 's1',
            title: '',
            targets: [],
            room: '',
            location: null,
            published: true,
            protected: true,
        },
    ],
};
const nextRun = JSON.stringify({ ts: now + 3600_000, eventId: 'e1', label: 'Abends', value: true, source: 'event' });
const serverState = {
    [`${NS}.automations.registry`]: JSON.stringify(registry),
    // Fixed here: against a connected dev server the live pause of the instance would leak in.
    [`${NS}.automations.pauseAll`]: false,
    [`${NS}.automations.pauseUntil`]: 0,
    [`${NS}.automations.pauseSnapshot`]: '[]',
    [`${NS}.timers.k1.enabled`]: false,
    [`${NS}.timers.k1.nextRun`]: nextRun,
    [`${NS}.timers.k1.lastRun`]: JSON.stringify({
        ts: now - 60_000,
        eventId: 'e2',
        label: 'Morgens',
        value: false,
        source: 'range-end',
    }),
    'demo.light': true,
    [`${NS}.timers.s1.enabled`]: true,
    [`${NS}.timers.s1.nextRun`]: nextRun,
    [`${NS}.countdowns.c1.state`]: 'running',
    [`${NS}.countdowns.c1.endTs`]: now + 600_000,
    [`${NS}.countdowns.c1.remainingMs`]: 600_000,
    [`${NS}.countdowns.c1.durationMs`]: 900_000,
};

let autoSeq = 0;
// A fresh id per show: the same id would keep the widget's filter state across shows.
const automation = (options = {}) => ({
    id: `w-auto-${++autoSeq}`,
    type: 'automation',
    title: 'Schaltzentrale',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 12, h: 20 },
    options,
});
const timer = {
    id: 'w-timer',
    type: 'timer',
    title: 'Flurlicht',
    datapoint: '',
    gridPos: { x: 12, y: 0, w: 8, h: 8 },
    options: { stateBaseId: `${NS}.timers.k1`, targetDp: 'demo.light', enabled: true, events: [] },
};

async function show(widgets, overrides = {}) {
    await page.evaluate(
        ({ widgets, serverState }) => {
            const a = window.__auraShot;
            a.mockServerState(serverState);
            a.mock(serverState);
            a.showWidgets(widgets);
        },
        { widgets, serverState: { ...serverState, ...overrides } },
    );
    await page.waitForSelector('[data-testid="automation-row"]', { timeout: 20000 });
}

await show([automation(), timer]);
const rows = page.locator('[data-testid="automation-row"]');
check('one row per registry entry', (await rows.count()) === 4, `${await rows.count()}`);

const headings = await page.locator('[data-testid="automation-group"] > div:first-child').allTextContents();
check(
    'grouped by kind: timers first',
    headings[0] === 'Zeitschaltuhren' && headings[1] === 'Countdowns',
    headings.join('|'),
);

const k1 = rows.filter({ hasText: 'Flurlicht' });
check('timer row shows the place', (await k1.textContent()).includes('Wohnen'));
await page.waitForFunction(
    () =>
        [...document.querySelectorAll('[data-testid="automation-row"]')]
            .find((r) => r.textContent.includes('Flurlicht'))
            ?.querySelector('[role="switch"]')
            ?.getAttribute('aria-checked') === 'false',
    null,
    { timeout: 10000 },
);
check(
    'switch follows timers.<key>.enabled',
    (await k1.locator('[role="switch"]').getAttribute('aria-checked')) === 'false',
);
check('switched-off timer says "Aus"', (await k1.textContent()).includes('Aus'));

const protectedRow = rows.filter({ hasText: 'Geschützter Bereich' });
check(
    'protected entry: no name, no switch',
    (await protectedRow.count()) === 1 && (await protectedRow.locator('[role="switch"]').count()) === 0,
);
check(
    'protected entry still shows its next run',
    (await protectedRow.locator('[data-testid="automation-next"]').count()) === 1,
);
check(
    'protected entry has no target state',
    (await protectedRow.locator('[data-testid="automation-target-state"]').count()) === 0,
);

// ── Optional fields (#1122) ──────────────────────────────────────────────
const k1Last = k1.locator('[data-testid="automation-last"]');
check(
    'timer row shows its last run with value and reason',
    (await k1Last.count()) === 1 && /→ Aus · Ende Zeitraum/.test(await k1Last.textContent()),
    (await k1Last.count()) ? await k1Last.textContent() : 'missing',
);
const k1State = k1.locator('[data-testid="automation-target-state"]');
check(
    'timer row shows the state of its target',
    (await k1State.count()) === 1 &&
        (await k1State.getAttribute('data-state')) === 'on' &&
        (await k1State.textContent()).includes('Ein'),
    (await k1State.count()) ? await k1State.textContent() : 'missing',
);
check('kind icon shown by default', (await k1.locator('svg.lucide-clock').count()) === 1);

const garden = rows.filter({ hasText: 'Garten' });
check(
    'never-published timer greyed out with hint',
    (await garden.getAttribute('data-published')) === 'false' &&
        (await garden.textContent()).includes('Noch nicht aktiv'),
);
check('never-published timer has no switch', (await garden.locator('[role="switch"]').count()) === 0);

const coffee = rows.filter({ hasText: 'Kaffee' });
const coffeeText = await coffee.textContent();
check('countdown shows state and remaining time', /Läuft · (0?9:5\d|10:00)/.test(coffeeText), coffeeText);
check('popup place with device card', coffeeText.includes('Popup Küche · Maschine'), coffeeText);

// ── Writes ────────────────────────────────────────────────────────────────
await page.evaluate(() => window.__auraShot.writes(true));
await k1.locator('[role="switch"]').click();
let writes = await page.evaluate(() => window.__auraShot.writes());
check(
    'switch writes timers.<key>.enabled',
    writes.some((w) => w.id === `${NS}.timers.k1.enabled` && w.val === true),
    JSON.stringify(writes),
);

await page.evaluate(() => window.__auraShot.writes(true));
await coffee.locator('[data-testid="automation-cd-primary"]').click();
await coffee.locator('[data-testid="automation-cd-extend"]').click();
await coffee.locator('[data-testid="automation-cd-stop"]').click();
writes = (await page.evaluate(() => window.__auraShot.writes())).filter((w) => w.id === `${NS}.countdowns.c1.cmd`);
check(
    'countdown commands go to countdowns.<key>.cmd',
    writes.length === 3 && writes[0].val === 'pause' && writes[1].val === '+300' && writes[2].val === 'stop',
    JSON.stringify(writes),
);

// ── Filter ────────────────────────────────────────────────────────────────
await page.locator('[data-testid="automation-filter-active"]').click();
const activeTitles = await rows.allTextContents();
check(
    '"Aktiv" keeps the running countdown and the protected timer, drops the switched-off one',
    (await rows.count()) === 2 &&
        activeTitles.some((t) => t.includes('Kaffee')) &&
        !activeTitles.some((t) => t.includes('Flurlicht')),
    activeTitles.join(' | '),
);

// ── Timer widget takes the outside value over (#1096) ──────────────────────
const connected = await page.evaluate(() => !!window.__auraShot.connected?.() || navigator.onLine);
const takenOver = await page
    .waitForFunction(() => window.__auraShot.widgetOptions('w-timer')?.enabled === false, null, { timeout: 10000 })
    .then(() => true)
    .catch(() => false);
check('timer widget takes an outside enabled=false into its options', takenOver, connected ? '' : 'offline');
const timerWrites = (await page.evaluate(() => window.__auraShot.writes())).filter(
    (w) => w.id === `${NS}.timers.k1.enabled`,
);
check('…without writing its stored true back', !timerWrites.some((w) => w.val === true), JSON.stringify(timerWrites));

// ── Options ───────────────────────────────────────────────────────────────
await show([automation({ groupBy: 'room', showLocation: false })]);
const roomHeads = await page.locator('[data-testid="automation-group"] > div:first-child').allTextContents();
check(
    'groupBy room: rooms sorted, no room last',
    roomHeads.join('|') === 'Flur|Garten|Küche|Ohne Raum',
    roomHeads.join('|'),
);
check(
    'showLocation false hides the place',
    !(await rows.filter({ hasText: 'Flurlicht' }).textContent()).includes('Wohnen'),
);

await show([automation({ showRunReason: false })]);
{
    const last = rows.filter({ hasText: 'Flurlicht' }).locator('[data-testid="automation-last"]');
    const text = (await last.count()) ? await last.textContent() : '';
    check('showRunReason false drops the reason', /→ Aus/.test(text) && !text.includes('Ende Zeitraum'), text);
}
await show([
    automation({
        showKindIcon: false,
        showTargetState: false,
        showLastRun: false,
        showNextRun: false,
    }),
]);
{
    const flur = rows.filter({ hasText: 'Flurlicht' });
    const prot = rows.filter({ hasText: 'Geschützter Bereich' });
    check(
        'all optional fields can be switched off',
        (await flur.locator('[data-testid="automation-last"]').count()) === 0 &&
            (await page.locator('[data-testid="automation-target-state"]').count()) === 0 &&
            (await prot.locator('[data-testid="automation-next"]').count()) === 0 &&
            (await flur.locator('svg.lucide-clock').count()) === 0,
        await flur.textContent(),
    );
    check(
        'protected entry keeps its lock without the kind icon',
        (await prot.locator('svg.lucide-lock').count()) === 1,
    );
}

await show([automation({ kinds: ['countdown'], showUnpublished: false, showFilter: false })]);
check(
    'kinds narrows the list',
    (await rows.count()) === 1 && (await rows.first().getAttribute('data-kind')) === 'countdown',
);
check('showFilter false hides the chips', (await page.locator('[data-testid="automation-filter-all"]').count()) === 0);

// ── Pause and skip (#1096 phase 2) ──────────────────────────────────────────
await show([automation()], {
    [`${NS}.timers.k1.enabled`]: true,
    [`${NS}.timers.k1.pausedUntil`]: 0,
    [`${NS}.timers.k1.skipNext`]: '',
});
const flur = () => rows.filter({ hasText: 'Flurlicht' });
const dialog = page.locator('[data-testid="automation-dialog"]');
const lastWritesOf = async (id) => (await page.evaluate(() => window.__auraShot.writes())).filter((w) => w.id === id);

await page.evaluate(() => window.__auraShot.writes(true));
await flur().locator('[data-testid="automation-more"]').click();
check('⋯ opens the dialog', await dialog.isVisible());
await page.locator('[data-testid="automation-skip"]').click();
let w = await lastWritesOf(`${NS}.timers.k1.skipNext`);
const skipVal = w.length ? JSON.parse(String(w[0].val)) : null;
check(
    'skip writes the planned write to skipNext',
    skipVal?.eventId === 'e1' && skipVal?.source === 'event' && skipVal?.ts === now + 3600_000,
    JSON.stringify(w),
);
check('dialog closes after an action', (await dialog.count()) === 0);

await page.evaluate(() => window.__auraShot.writes(true));
await flur().locator('[data-testid="automation-more"]').click();
await page.locator('[data-testid="automation-pause-1h"]').click();
w = await lastWritesOf(`${NS}.timers.k1.pausedUntil`);
const pausedVal = Number(w[0]?.val);
check(
    'pause 1 h writes pausedUntil ≈ now + 1 h',
    Math.abs(pausedVal - (Date.now() + 3600_000)) < 60_000,
    JSON.stringify(w),
);

await flur().locator('[data-testid="automation-more"]').click();
await page.keyboard.press('Escape');
check('Escape closes the dialog', (await dialog.count()) === 0);

await page.evaluate((id) => window.__auraShot.mock({ [id]: Date.now() + 2 * 3600_000 }), `${NS}.timers.k1.pausedUntil`);
await page
    .waitForFunction(() => document.body.textContent.includes('Pausiert bis'), null, { timeout: 5000 })
    .catch(() => {});
check(
    'paused timer says "Pausiert bis"',
    (await flur().textContent()).includes('Pausiert bis'),
    await flur().textContent(),
);
await page.evaluate(() => window.__auraShot.writes(true));
await flur().locator('[data-testid="automation-more"]').click();
await page.locator('[data-testid="automation-end-pause"]').click();
w = await lastWritesOf(`${NS}.timers.k1.pausedUntil`);
check('end pause writes 0', w.length === 1 && Number(w[0].val) === 0, JSON.stringify(w));

await page.evaluate(({ p, s, v }) => window.__auraShot.mock({ [p]: 0, [s]: v }), {
    p: `${NS}.timers.k1.pausedUntil`,
    s: `${NS}.timers.k1.skipNext`,
    v: JSON.stringify({ eventId: 'e1', ts: now + 3600_000, source: 'event' }),
});
await page
    .waitForFunction(() => document.body.textContent.includes('eine übersprungen'), null, { timeout: 5000 })
    .catch(() => {});
check(
    'skipped write is marked in the row',
    (await flur().textContent()).includes('eine übersprungen'),
    await flur().textContent(),
);
await page.evaluate(() => window.__auraShot.writes(true));
await flur().locator('[data-testid="automation-more"]').click();
await page.locator('[data-testid="automation-unskip"]').click();
w = await lastWritesOf(`${NS}.timers.k1.skipNext`);
check('undo skip clears skipNext', w.length === 1 && w[0].val === '', JSON.stringify(w));

await page.evaluate(() => window.__auraShot.writes(true));
await page.locator('[data-testid="automation-pause-all"]').click();
await page.locator('[data-testid="automation-pause-indefinite"]').click();
const all = (await page.evaluate(() => window.__auraShot.writes())).filter((x) =>
    x.id.startsWith(`${NS}.automations.`),
);
check(
    'pause all until further notice: pauseUntil 0, pauseAll true',
    all.length === 2 &&
        all[0].id.endsWith('pauseUntil') &&
        all[0].val === 0 &&
        all[1].id.endsWith('pauseAll') &&
        all[1].val === true,
    JSON.stringify(all),
);
await page.evaluate(() => window.__auraShot.writes(true));
await page.locator('[data-testid="automation-pause-all"]').click();
await page.locator('[data-testid="automation-pause-morning"]').click();
w = await lastWritesOf(`${NS}.automations.pauseUntil`);
check(
    'pause all until tomorrow morning writes a 06:00 end',
    w.length === 1 && new Date(Number(w[0].val)).getHours() === 6,
    JSON.stringify(w),
);

await page.evaluate(({ a, u }) => window.__auraShot.mock({ [a]: true, [u]: Date.now() + 3 * 3600_000 }), {
    a: `${NS}.automations.pauseAll`,
    u: `${NS}.automations.pauseUntil`,
});
await page.waitForSelector('[data-testid="automation-paused-banner"]', { timeout: 5000 }).catch(() => {});
const banner = page.locator('[data-testid="automation-paused-banner"]');
check(
    'banner while all are paused',
    (await banner.count()) === 1 && (await banner.textContent()).includes('pausiert bis'),
);
check(
    '"Alle pausieren" hidden while paused',
    (await page.locator('[data-testid="automation-pause-all"]').count()) === 0,
);
check(
    'paused timers are not "Aktiv"',
    (await page.locator('[data-testid="automation-filter-active"]').textContent()).includes('(1)'),
    await page.locator('[data-testid="automation-filter-active"]').textContent(),
);
await page.evaluate(() => window.__auraShot.writes(true));
await page.locator('[data-testid="automation-resume-all"]').click();
w = await lastWritesOf(`${NS}.automations.pauseAll`);
check('"Fortsetzen" writes pauseAll false', w.length === 1 && w[0].val === false, JSON.stringify(w));

await show([automation({ allowPause: false })], {
    [`${NS}.timers.k1.enabled`]: true,
    [`${NS}.automations.pauseAll`]: false,
});
check(
    'allowPause false: no ⋯, no "Alle pausieren"',
    (await page.locator('[data-testid="automation-more"]').count()) === 0 &&
        (await page.locator('[data-testid="automation-pause-all"]').count()) === 0,
);

// ── Scripts released in the widget, items without a widget (#1096) ──────────
const registry3 = {
    v: 1,
    items: [
        {
            kind: 'script',
            key: 'script.js.Rollo',
            title: 'Rollos',
            targets: ['script.js.Rollo'],
            room: '',
            location: { free: true },
            published: true,
        },
        {
            kind: 'script',
            key: 'script.js.gone',
            title: 'gone',
            targets: ['script.js.gone'],
            room: '',
            location: { free: true },
            published: false,
        },
        {
            kind: 'script',
            key: 'script.js.other',
            title: 'Fremdes Skript',
            targets: ['script.js.other'],
            room: '',
            location: { free: true },
            published: true,
        },
        {
            kind: 'timer',
            key: 'f1',
            title: 'Terrasse',
            targets: ['demo.t'],
            room: '',
            location: { free: true, widgetId: 'free-1' },
            published: true,
            events: 1,
        },
    ],
};
await page.evaluate(() => window.__auraShot.mockSendTo({ setScriptEnabled: { ok: true } }));
const freeTimer = {
    id: 'free-1',
    type: 'timer',
    title: 'Terrasse',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 8, h: 8 },
    options: { stateBaseId: `${NS}.timers.f1`, targetDp: 'demo.t', enabled: true, events: [] },
};
await show(
    [automation({ scripts: [{ id: 'script.js.Rollo', name: 'Rollläden' }, { id: 'script.js.gone' }], allowAdd: true })],
    {
        [`${NS}.automations.registry`]: JSON.stringify(registry3),
        [`${NS}.config.automations`]: JSON.stringify({ items: [freeTimer] }),
        'script.js.Rollo': true,
        [`${NS}.timers.f1.enabled`]: true,
        [`${NS}.automations.pauseAll`]: false,
    },
);
const scriptHead = await page.locator('[data-testid="automation-group"] > div:first-child').allTextContents();
check('scripts get their own group', scriptHead.includes('Skripte'), scriptHead.join('|'));
check(
    'scripts not released in this widget are left out',
    (await rows.filter({ hasText: 'Fremdes Skript' }).count()) === 0,
);
const rolloRow = rows.filter({ hasText: 'Rollläden' });
check('own name replaces the object name', (await rolloRow.count()) === 1);
check(
    'running script row',
    (await rolloRow.textContent()).includes('Läuft') &&
        (await rolloRow.locator('[role="switch"]').getAttribute('aria-checked')) === 'true',
);
check(
    'free entries say "ohne Widget"',
    (await rows.filter({ hasText: 'Terrasse' }).textContent()).includes('ohne Widget'),
);
check(
    'missing script greyed out',
    (await rows.filter({ hasText: 'gone' }).textContent()).includes('Skript nicht gefunden'),
);
await rolloRow.locator('[role="switch"]').click();
await page.waitForTimeout(300);
const calls = await page.evaluate(() => window.__auraShot.sendToCalls());
const call = (Array.isArray(calls) ? calls : []).find((c) => c.command === 'setScriptEnabled');
check(
    'script switch goes through setScriptEnabled',
    call?.payload?.id === 'script.js.Rollo' && call?.payload?.enabled === false,
    JSON.stringify(calls),
);
await page.evaluate(({ a, u, sn }) => window.__auraShot.mock({ [a]: true, [u]: 0, [sn]: '["script.js.Rollo"]' }), {
    a: `${NS}.automations.pauseAll`,
    u: `${NS}.automations.pauseUntil`,
    sn: `${NS}.automations.pauseSnapshot`,
});
await page
    .waitForFunction(() => document.body.textContent.includes('Pausiert bis auf Weiteres'), null, { timeout: 5000 })
    .catch(() => {});
check(
    'script stopped by "pause all" says so',
    (await rolloRow.textContent()).includes('Pausiert bis auf Weiteres'),
    await rolloRow.textContent(),
);

// allowAdd: create, edit, delete
await page.evaluate(({ a }) => window.__auraShot.mock({ [a]: false }), { a: `${NS}.automations.pauseAll` });
check('allowAdd shows "+"', (await page.locator('[data-testid="automation-add"]').count()) === 1);
check(
    'pencil only on entries without a widget',
    (await rows.filter({ hasText: 'Terrasse' }).locator('[data-testid="automation-edit"]').count()) === 1 &&
        (await rolloRow.locator('[data-testid="automation-edit"]').count()) === 0,
);
await page.evaluate(() => window.__auraShot.writes(true));
await page.locator('[data-testid="automation-add"]').click();
await page.locator('[data-testid="automation-add-timer"]').click();
const editor = page.locator('[data-testid="automation-editor"]');
await editor.waitFor({ timeout: 5000 }).catch(() => {});
check('"+ Neue Zeitschaltuhr" opens the editor', await editor.isVisible());
await page.locator('[data-testid="automation-item-title"]').fill('Gießen');
await page.waitForTimeout(1200);
const cfgWrites = await lastWritesOf(`${NS}.config.automations`);
const saved = cfgWrites.length ? JSON.parse(String(cfgWrites[cfgWrites.length - 1].val)) : null;
check(
    'new item saved next to the existing one',
    saved?.items?.length === 2 && saved.items[0].id === 'free-1' && saved.items[1].title === 'Gießen',
    JSON.stringify(saved?.items?.map((i) => i.title)),
);
// #1118: the timer's own event dialog must open ABOVE the editor (ConfigModal, z 10000),
// not behind its backdrop.
await page.locator('[data-testid="automation-editor-widget"] button[title="Neues Ereignis"]').click();
const eventDialog = page.locator('div.fixed.inset-0', { hasText: 'Auslöser' }).last();
await eventDialog.waitFor({ timeout: 5000 }).catch(() => {});
const eventOnTop = await eventDialog
    .evaluate((root) => {
        const panel = root.firstElementChild;
        const r = panel.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 20);
        return !!hit && panel.contains(hit);
    })
    .catch((e) => String(e));
check('timer event dialog opens above the editor (#1118)', eventOnTop === true, String(eventOnTop));
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
if (await eventDialog.isVisible().catch(() => false)) {
    await eventDialog.locator('button').first().click();
}
await page.keyboard.press('Escape');
await editor.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
await page.evaluate(() => window.__auraShot.writes(true));
await rows.filter({ hasText: 'Terrasse' }).locator('[data-testid="automation-edit"]').click();
await editor.waitFor({ timeout: 5000 }).catch(() => {});
check(
    'pencil opens the stored item',
    (await page.locator('[data-testid="automation-item-title"]').inputValue()) === 'Terrasse',
);
await page.locator('[data-testid="automation-item-delete"]').click();
await page.locator('[data-testid="automation-item-delete-confirm"]').click();
await page.waitForTimeout(500);
const delWrites = await lastWritesOf(`${NS}.config.automations`);
const afterDel = delWrites.length ? JSON.parse(String(delWrites[delWrites.length - 1].val)) : null;
check(
    'delete removes the item and closes',
    afterDel && !afterDel.items.some((i) => i.id === 'free-1') && !(await editor.isVisible()),
    JSON.stringify(afterDel),
);

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\nautomation-widget: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
