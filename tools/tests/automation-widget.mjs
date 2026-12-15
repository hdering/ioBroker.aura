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
// enabled value written from outside into its options instead of writing its own back.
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
    [`${NS}.timers.k1.enabled`]: false,
    [`${NS}.timers.k1.nextRun`]: nextRun,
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

async function show(widgets) {
    await page.evaluate(
        ({ widgets, serverState }) => {
            const a = window.__auraShot;
            a.mockServerState(serverState);
            a.mock(serverState);
            a.showWidgets(widgets);
        },
        { widgets, serverState },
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
check('protected entry still shows its next run', (await protectedRow.textContent()).includes('Nächste'));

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

await show([automation({ kinds: ['countdown'], showUnpublished: false, showFilter: false })]);
check(
    'kinds narrows the list',
    (await rows.count()) === 1 && (await rows.first().getAttribute('data-kind')) === 'countdown',
);
check('showFilter false hides the chips', (await page.locator('[data-testid="automation-filter-all"]').count()) === 0);

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\nautomation-widget: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
