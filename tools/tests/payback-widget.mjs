// Payback widget (#1093) in the browser: checklist while inputs are missing, numbers and the
// date once everything is there, the three layouts, and the hints for implausible inputs.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/payback-widget.mjs [--shots <dir>]
//
// Counter values are injected through the screenshot harness (__auraShot.mock); no datapoint
// is written.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const shotsArg = process.argv.indexOf('--shots');
const SHOTS = shotsArg > 0 ? process.argv[shotsArg + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const DP = {
    wr1: 'javascript.0.aura_test.payback.wr1',
    wr2: 'javascript.0.aura_test.payback.wr2',
    exp: 'javascript.0.aura_test.payback.export',
    price: 'javascript.0.aura_test.payback.price',
    use: 'javascript.0.aura_test.payback.standby',
};
const counter = (id, dp, label) => ({ id, datapoint: dp, label, unit: 'Wh' });
const full = {
    startDate: '2015-05-01',
    costs: [
        { id: 'c1', label: 'PV-Anlage', date: '2015-04-20', amount: 18000 },
        { id: 'c2', label: 'Ersatz-WR1', date: '2023-06-01', amount: 2000 },
    ],
    producers: [counter('wr1', DP.wr1, 'WR1'), counter('wr2', DP.wr2, 'WR2')],
    exportCounter: counter('exp', DP.exp, 'Einspeisung'),
    price: 0.3,
    feedIn: 0.12,
};
const widget = (id, layout, options, gridPos) => ({
    id,
    type: 'payback',
    title: 'Amortisation',
    datapoint: '',
    layout,
    gridPos,
    options,
});

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 20000 });
// The counters are read with getState ('last'), so the values go in as the server's.
await page.evaluate((dp) => {
    const values = { [dp.wr1]: 7488573, [dp.wr2]: 35326400, [dp.exp]: 30614367, [dp.price]: 0.334, [dp.use]: 1000 };
    window.__auraShot.mockServerState(values);
    window.__auraShot.mock(values);
}, DP);

async function show(widgets) {
    await page.evaluate((w) => window.__auraShot.showWidgets(w, { gridRowHeight: 20, gridSnapX: 20 }), widgets);
    await page.waitForTimeout(1200);
}

// ── 1. Nothing entered: the checklist, all six open ────────────────────────
await show([widget('w-empty', 'default', {}, { x: 0, y: 0, w: 16, h: 12 })]);
const setup = page.locator('[data-aura-payback="setup"]');
check('empty widget shows the setup checklist', (await setup.count()) === 1);
check(
    'all six required inputs are open',
    (await page.locator('[data-aura-payback-need][data-open="true"]').count()) === 6,
    String(await page.locator('[data-aura-payback-need][data-open="true"]').count()),
);
if (SHOTS) await page.screenshot({ path: join(SHOTS, '1-setup.png'), clip: { x: 0, y: 0, width: 700, height: 400 } });

// ── 2. Half entered: done items ticked ──────────────────────────────────────
await show([widget('w-half', 'default', { ...full, price: undefined, costs: [] }, { x: 0, y: 0, w: 16, h: 12 })]);
const openNeeds = await page
    .locator('[data-aura-payback-need][data-open="true"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-aura-payback-need')));
check('only costs and price still open', JSON.stringify(openNeeds) === '["costs","price"]', JSON.stringify(openNeeds));

// ── 3. Everything there: the three layouts ──────────────────────────────────
await show([
    widget('w-def', 'default', full, { x: 0, y: 0, w: 16, h: 9 }),
    widget('w-card', 'card', full, { x: 17, y: 0, w: 20, h: 12 }),
    widget('w-cmp', 'compact', full, { x: 0, y: 13, w: 20, h: 3 }),
]);
const savings = await page.locator('[data-aura-payback="default"] [data-aura-payback-savings]').textContent();
// 12 200,606 kWh × 0,30 + 30 614,367 kWh × 0,12 = 7 333,9 €
check('default shows the savings', /7[.\s ]?334/.test(savings ?? ''), savings ?? '');
const date = await page.locator('[data-aura-payback="default"] [data-aura-payback-date]').textContent();
check('default shows the expected date', /voraussichtlich|Expected/.test(date ?? ''), date ?? '');
check('card layout rendered', (await page.locator('[data-aura-payback="card"]').count()) === 1);
const cardText = (await page.locator('[data-aura-payback="card"]').textContent()) ?? '';
check('card shows energy and return', /kWh/.test(cardText) && /%/.test(cardText), cardText.slice(0, 200));
const cmp = (await page.locator('[data-aura-payback="compact"]').textContent()) ?? '';
check('compact shows the percentage', /\d+\s?%/.test(cmp), cmp);
check('no hints for plausible inputs', (await page.locator('[data-aura-payback-warning]').count()) === 0);
if (SHOTS) await page.screenshot({ path: join(SHOTS, '3-layouts.png'), clip: { x: 0, y: 0, width: 900, height: 380 } });

// ── 4. Implausible: WR2 missing → production below export ───────────────────
await show([
    widget('w-neg', 'default', { ...full, producers: [full.producers[0]] }, { x: 0, y: 0, w: 16, h: 9 }),
    widget('w-cent', 'default', { ...full, price: 30 }, { x: 17, y: 0, w: 16, h: 9 }),
]);
const warnCodes = await page
    .locator('[data-aura-payback-warning]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-aura-payback-warning')));
check('production below export is pointed out', warnCodes.includes('selfNegative'), JSON.stringify(warnCodes));
check('a price in cent is pointed out', warnCodes.includes('priceCent'), JSON.stringify(warnCodes));
if (SHOTS) await page.screenshot({ path: join(SHOTS, '4-hints.png'), clip: { x: 0, y: 0, width: 900, height: 260 } });

// ── 5. Price from a datapoint ───────────────────────────────────────────────
await show([widget('w-dp', 'card', { ...full, price: undefined, priceDp: DP.price }, { x: 0, y: 0, w: 20, h: 12 })]);
check('price from a datapoint counts as entered', (await page.locator('[data-aura-payback="card"]').count()) === 1);

// ── 6. No feed-in tariff / no feed-in: no hints, no feed-in part; extras and CO₂ ──
const { feedIn: _f, ...noTariff } = full;
const { exportCounter: _e, ...noExport } = noTariff;
await show([
    widget('w-none', 'default', { ...noTariff, feedInMode: 'none' }, { x: 0, y: 0, w: 16, h: 9 }),
    widget('w-zero', 'compact', { ...noExport, feedInMode: 'zero' }, { x: 17, y: 0, w: 16, h: 3 }),
    widget(
        'w-extra',
        'card',
        {
            ...full,
            co2Factor: 0.38,
            extras: [{ id: 'x1', label: 'Strompreis', datapoint: DP.price, unit: '€', decimals: 3 }],
        },
        { x: 0, y: 10, w: 20, h: 12 },
    ),
]);
check('no tariff: numbers instead of the checklist', (await page.locator('[data-aura-payback="setup"]').count()) === 0);
const noneText = (await page.locator('[data-aura-payback="default"]').textContent()) ?? '';
check('no tariff: no feed-in line', !/Einspeisung|Feed-in/.test(noneText), noneText.slice(0, 160));
check(
    'no feed-in: compact without export counter',
    (await page.locator('[data-aura-payback="compact"]').count()) === 1,
);
const co2 = (await page.locator('[data-aura-payback-co2]').textContent()) ?? '';
// 42 815 kWh × 0,38 = 16,3 t
check('CO₂ from the factor', /16[,.]3\s?t/.test(co2), co2);
const extra = (await page.locator('[data-aura-payback-extra="x1"]').textContent()) ?? '';
check('extra value from its datapoint', /0[,.]334\s?€/.test(extra), extra);
if (SHOTS)
    await page.screenshot({ path: join(SHOTS, '6-modes-extras.png'), clip: { x: 0, y: 0, width: 900, height: 520 } });

// ── 7a. The system's own draw: a line in the breakdown, off the savings ─────
await show([
    widget(
        'w-use',
        'card',
        { ...full, systemUseCounter: { id: 'use', datapoint: DP.use, label: 'Standby', unit: 'kWh' } },
        { x: 0, y: 0, w: 20, h: 12 },
    ),
]);
const useLine = (await page.locator('[data-aura-payback-system-use]').textContent()) ?? '';
// 1000 kWh × 0,30 = 300 €
check('system draw shown as a cost', /−\s?300|300[,.]?\d*\s?€/.test(useLine) && /−/.test(useLine), useLine);
const useSavings = (await page.locator('[data-aura-payback="card"] [data-aura-payback-savings]').textContent()) ?? '';
// 7 333,9 − 300 = 7 033,9 €
check('system draw taken off the savings', /7[.\s ]?034/.test(useSavings), useSavings);
if (SHOTS)
    await page.screenshot({ path: join(SHOTS, '7a-system-use.png'), clip: { x: 0, y: 0, width: 520, height: 320 } });

// ── 7b. Dial: the ring with percentage and amount ───────────────────────────
await show([
    widget('w-dial', 'dial', full, { x: 0, y: 0, w: 10, h: 10 }),
    widget('w-dial-paid', 'dial', { ...full, costs: [{ id: 'c', amount: 5000 }] }, { x: 11, y: 0, w: 10, h: 10 }),
    widget('w-dial-setup', 'dial', {}, { x: 22, y: 0, w: 10, h: 10 }),
]);
const dials = page.locator('[data-aura-payback="dial"]');
check(
    'dial layout rendered twice (setup shows the checklist)',
    (await dials.count()) === 2,
    String(await dials.count()),
);
const dialPct = (await dials.first().locator('[data-aura-payback-savings]').textContent()) ?? '';
check('dial shows the percentage', /^\d+\s?%$/.test(dialPct.trim()), dialPct);
const dialDate = (await dials.first().locator('[data-aura-payback-date]').textContent()) ?? '';
check('dial shows the date', /\d{4}/.test(dialDate), dialDate);
check('dial ring has its arc segments', (await dials.first().locator('[data-aura-payback-ring] path').count()) >= 2);
if (SHOTS) await page.screenshot({ path: join(SHOTS, '7-dial.png'), clip: { x: 0, y: 0, width: 1100, height: 520 } });

// ── 7c. History: the savings over the years, investment line, forecast ──────
await page.evaluate((dp) => {
    const s = window.__auraShot;
    s.mockObject({
        [dp.wr1]: { type: 'state', common: { name: 'WR1', type: 'number', unit: 'Wh' } },
        [dp.exp]: { type: 'state', common: { name: 'Export', type: 'number', unit: 'Wh' } },
        [dp.wr2]: {
            type: 'state',
            common: { name: 'WR2', type: 'number', unit: 'Wh', custom: { 'history.0': { enabled: true } } },
        },
    });
    // WR2 logged since 2019, rising unevenly (more in summer).
    const pts = [];
    const from = new Date(2019, 0, 1).getTime();
    const now = Date.now();
    let v = 14000000;
    for (let t = from; t < now; t += 86_400_000 * 7) {
        const m = new Date(t).getMonth();
        v += (m >= 3 && m <= 8 ? 180000 : 60000) * (35326400 / 60000000);
        pts.push([t, Math.min(v, 35326400)]);
    }
    s.mockHistory({ [dp.wr2]: pts });
}, DP);
await show([
    widget('w-hist', 'history', full, { x: 0, y: 0, w: 30, h: 13 }),
    widget('w-hist-paid', 'history', { ...full, costs: [{ id: 'c', amount: 5000 }] }, { x: 31, y: 0, w: 20, h: 13 }),
]);
await page.waitForTimeout(1500);
const hists = page.locator('[data-aura-payback="history"]');
check('history layout rendered twice', (await hists.count()) === 2, String(await hists.count()));
const h1 = hists.first();
check('history: curve drawn', (await h1.locator('[data-aura-payback-chart-actual]').count()) === 1);
check('history: investment line', (await h1.locator('[data-aura-payback-chart-invested]').count()) === 1);
check(
    'history: forecast dashed to the payback day',
    (await h1.locator('[data-aura-payback-chart-forecast]').count()) === 1,
);
check('history: break-even marked', (await h1.locator('[data-aura-payback-chart-breakeven]').count()) === 1);
check(
    'history: partly estimated (only WR2 is logged)',
    (await h1.locator('[data-aura-payback-chart-estimated]').count()) === 1,
);
const h2 = hists.nth(1);
check('history paid back: no forecast', (await h2.locator('[data-aura-payback-chart-forecast]').count()) === 0);
check(
    'history paid back: break-even in the past',
    (await h2.locator('[data-aura-payback-chart-breakeven]').count()) === 1,
);
const box = await h1.locator('[data-aura-payback-chart] svg').boundingBox();
if (box) await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
await page.waitForTimeout(300);
const tip =
    (await h1
        .locator('[data-aura-payback-chart-tip]')
        .textContent()
        .catch(() => '')) ?? '';
check('history: hover shows month and amount', /\d{4}/.test(tip) && /€/.test(tip), tip);
if (SHOTS)
    await page.screenshot({ path: join(SHOTS, '7c-history.png'), clip: { x: 0, y: 60, width: 1280, height: 330 } });
await page.mouse.move(0, 0);
await page.evaluate(() => window.__auraShot.mockHistory(false));

// ── 7. Editor: the settings dialog with its sections and open markers ───────
await page.evaluate(() =>
    window.__auraShot.showWidgets(
        [
            {
                id: 'w-edit',
                type: 'payback',
                title: 'Amortisation',
                datapoint: '',
                layout: 'default',
                gridPos: { x: 0, y: 0, w: 16, h: 12 },
                options: { exportCounter: { id: 'export', datapoint: '' } },
            },
        ],
        { editMode: true, gridRowHeight: 20, gridSnapX: 20 },
    ),
);
await page.waitForTimeout(800);

// ── 8. Dialog: "Aus evcc übernehmen" with a mocked evcc instance ──────────
await page.evaluate(() => {
    const st = (id) => ({ id, value: { _id: id, type: 'state', common: {} } });
    window.__auraShot.mockObjectView({
        instance: [{ id: 'system.adapter.evcc.0', value: { type: 'instance' } }],
        state: [
            st('evcc.0.status.tariffGrid'),
            st('evcc.0.status.tariffFeedIn'),
            st('evcc.0.status.Grid.ReturnEnergy'),
            st('evcc.0.status.currency'),
        ],
    });
    window.__auraShot.mockServerState({ 'evcc.0.status.currency': 'EUR' });
});
await page.locator('[title="Widget-Optionen"]').first().click();
await page.getByText('Bearbeiten', { exact: true }).first().click();
await page.waitForTimeout(600);
await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
const evccBox = page.locator('[data-aura-payback-evcc]');
check('evcc box shown when an instance exists', (await evccBox.count()) === 1);
if (await evccBox.count()) {
    await page.locator('[data-aura-payback-evcc-apply]').click();
    await page.waitForTimeout(800);
    const filled = await page
        .locator('[data-aura-payback-evcc-filled]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-aura-payback-evcc-filled')));
    check(
        'evcc fills price, tariff, export counter, currency',
        JSON.stringify(filled) === '["price","feedIn","export","currency"]',
        JSON.stringify(filled),
    );
    check(
        'evcc says the production is still missing',
        (await page.locator('[data-aura-payback-evcc-noproduction]').count()) === 1,
    );
    const exportDp = await page.locator('[data-aura-payback-field="export-dp"]').inputValue();
    check('export counter field filled', exportDp === 'evcc.0.status.Grid.ReturnEnergy', exportDp);
    if (SHOTS) await evccBox.screenshot({ path: join(SHOTS, '8-evcc.png') });
}

// ── 9. The system's own draw in the dialog: add a counter, it lands in the options ──
{
    const add = page.locator('[data-aura-payback-add="systemUse"]');
    check('system draw: add button in the dialog', (await add.count()) === 1);
    await add.click();
    await page.waitForTimeout(300);
    check(
        'system draw: counter row appears',
        (await page.locator('[data-aura-payback-counter="systemUse"]').count()) === 1,
    );
    const opts = await page.evaluate(() => window.__auraShot.widgetOptions('w-edit'));
    check(
        'system draw: stored as systemUseCounter',
        opts?.systemUseCounter?.id === 'systemUse',
        JSON.stringify(opts?.systemUseCounter),
    );
    check(
        'system draw: correction field in the dialog',
        (await page.locator('[data-aura-payback-field="systemUseCorrection"]').count()) >= 1,
    );
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
