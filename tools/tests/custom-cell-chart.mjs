// ─────────────────────────────────────────────────────────────────────────────
// Diagramm in einer Custom-Zelle (issue #838)
// ─────────────────────────────────────────────────────────────────────────────
// The custom grid's 'widget' cell mirrors a chart widget of the dashboard
// (`embedWidgetId`) inside one cell. Checked: the mirror fills its cell, refuses
// itself / non-charts, the host's header items stay out of the chart, and the
// editor creates the cell and lists chart widgets only.
//
//   npm run dev                       (or set AURA_BASE)
//   node tools/tests/custom-cell-chart.mjs
//
// Runs against injected demo state with screenshotMode on, so no ioBroker object
// or state is ever touched. SHOT_DIR=<dir> also saves screenshots.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const SHOT_DIR = process.env.SHOT_DIR;

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const now = Date.now();
const curve = Array.from({ length: 96 }, (_, i) => [now - (95 - i) * 15 * 60 * 1000, 20 + 2 * Math.sin(i / 8)]);

const CHART_OPTIONS = {
    echartMode: 'timeseries',
    echartRange: '24h',
    echartShowCurrent: false,
    echartSeries: [
        {
            id: 's1',
            name: 'Temperatur',
            datapointId: 'demo.temp',
            chartType: 'line',
            historyInstance: 'history.0',
            yAxisIndex: 0,
        },
    ],
};
const comp = (componentKey) => ({ type: 'component', componentKey, align: 'center', valign: 'middle' });
// Thermostat with its circle on the left and the history on the right — the
// combination the issue asks for.
const host = (chartCell, extra = {}) => ({
    id: 'w-ccc-host',
    type: 'thermostat',
    title: 'Bad',
    datapoint: 'demo.set',
    layout: 'custom',
    gridPos: { x: 0, y: 0, w: 14, h: 6 },
    options: {
        presets: [19, 21],
        customGrid: { cols: 2, rows: 1, colSizes: ['1fr', '2fr'], cells: [comp('circle-menu'), chartCell] },
        ...extra,
    },
});
const source = {
    id: 'w-ccc-source',
    type: 'echart',
    title: 'Quelle',
    datapoint: '',
    layout: 'default',
    gridPos: { x: 0, y: 7, w: 14, h: 6 },
    options: CHART_OPTIONS,
};

const browser = await chromium.launch();
const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: SHOT_DIR ? 2 : 1,
    ignoreHTTPSErrors: true,
});
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
await page.evaluate((c) => {
    window.__auraShot.enableHistory(true);
    window.__auraShot.mockHistory({ 'demo.temp': c });
}, curve);

async function show(widgets, opts) {
    await page.evaluate(
        ([ws, o]) => {
            window.__auraShot.mock({ 'demo.set': 20, 'demo.temp': 21 });
            window.__auraShot.showWidgets(ws, o);
        },
        [widgets, opts],
    );
    await page.waitForTimeout(1500);
}
/** Size of the ECharts container inside the host's cell 1 (the line itself needs real history). */
const chartBox = () =>
    page.evaluate(() => {
        const cell = document.querySelector('.aura-widget-w-ccc-host .aura-custom-cell-1');
        const el = cell?.querySelector('[_echarts_instance_]');
        if (!cell || !el) return null;
        const c = cell.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { cw: c.width, ch: c.height, w: r.width, h: r.height };
    });
const cellText = () => page.locator('.aura-widget-w-ccc-host .aura-custom-cell-1').textContent();

// ── Mirror ───────────────────────────────────────────────────────────────────
const mirrorCell = { type: 'widget', embedWidgetId: source.id };
await show([host(mirrorCell), source]);
{
    const b = await chartBox();
    check('mirror draws the source chart in its cell', !!b && b.w > 100 && b.h > 60, JSON.stringify(b));
    check('and fills its width', !!b && b.w >= b.cw * 0.8, JSON.stringify(b));
}
check(
    'circle menu sits beside it',
    (await page.locator('.aura-widget-w-ccc-host .aura-custom-cell-0 .aura-circle-trigger').count()) === 1,
);
if (SHOT_DIR) await page.locator('.aura-widget-w-ccc-host').screenshot({ path: `${SHOT_DIR}/cell-chart-mirror.png` });

// Header items of the host stay in the host's own header.
await show([
    host(mirrorCell, { headerItems: [{ id: 'h1', kind: 'text', text: 'HDR-838', slot: 'r1-right' }] }),
    { ...source, options: { ...CHART_OPTIONS, showTitle: true } },
]);
check(
    'host header items are not repeated inside the chart',
    !((await cellText()) ?? '').includes('HDR-838'),
    (await cellText()) ?? '',
);
await show([host({ type: 'widget', embedWidgetId: 'w-ccc-host' })]);
check(
    'mirror of the host itself is refused and says why',
    ((await cellText()) ?? '').includes('nicht selbst spiegeln'),
);
await show([host({ type: 'widget', embedWidgetId: 'nope' })]);
check('missing source is named', ((await cellText()) ?? '').includes('nicht gefunden'));
await show([
    host({ type: 'widget', embedWidgetId: 'w-ccc-val' }),
    { id: 'w-ccc-val', type: 'value', title: 'Wert', datapoint: 'demo.temp', gridPos: { x: 0, y: 7, w: 4, h: 2 } },
]);
check('a non-chart source is refused', ((await cellText()) ?? '').includes('Kein Diagramm'));

// A chart that lives in a popup view can be mirrored too.
await page.evaluate(
    ([src]) =>
        window.__auraShot.popupViews([
            {
                id: 'pv-ccc',
                name: 'Wetter',
                widgets: [{ ...src, id: 'w-ccc-popup', gridPos: { x: 0, y: 0, w: 12, h: 6 } }],
            },
        ]),
    [source],
);
await show([host({ type: 'widget', embedWidgetId: 'w-ccc-popup' })]);
{
    const b = await chartBox();
    check('a chart from a popup view is mirrored', !!b && b.w > 100 && b.h > 60, JSON.stringify(b));
}
// Two charts mirroring each other end in a notice, not in endless nesting.
const echartHost = (id, other) => ({
    id,
    type: 'echart',
    title: id,
    layout: 'custom',
    gridPos: { x: 0, y: id.endsWith('a') ? 0 : 7, w: 14, h: 6 },
    options: { ...CHART_OPTIONS, customGrid: { cols: 1, rows: 1, cells: [{ type: 'widget', embedWidgetId: other }] } },
});
await show([echartHost('w-ccc-a', 'w-ccc-b'), echartHost('w-ccc-b', 'w-ccc-a')]);
check(
    'mutual mirrors stop with a notice',
    ((await page.locator('.aura-widget-w-ccc-a').textContent()) ?? '').includes('gegenseitig'),
    (await page.locator('.aura-widget-w-ccc-a').textContent()) ?? '',
);

// ── The advanced chart's own plot as a component of its custom grid ──────────
await show([
    {
        id: 'w-ccc-own',
        type: 'echart',
        title: 'Eigenes',
        layout: 'custom',
        gridPos: { x: 0, y: 0, w: 14, h: 7 },
        options: {
            ...CHART_OPTIONS,
            customGrid: {
                cols: 2,
                rows: 2,
                rowSizes: ['auto', '1fr'],
                colSizes: ['1fr', 'auto'],
                cells: [
                    { type: 'title' },
                    { type: 'text', text: 'RECHTS' },
                    { type: 'component', componentKey: 'chart', colSpan: 2 },
                ],
            },
        },
    },
]);
{
    const b = await page.evaluate(() => {
        const cell = document.querySelector('.aura-widget-w-ccc-own .aura-custom-cell-2');
        const el = cell?.querySelector('[_echarts_instance_]');
        if (!cell || !el) return null;
        const c = cell.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { cw: c.width, ch: c.height, w: r.width, h: r.height, text: cell.textContent };
    });
    check('component "chart" draws the own plot in its cell', !!b && b.w >= b.cw * 0.8 && b.h > 80, JSON.stringify(b));
    check('the plot carries no second title', !!b && !b.text.includes('Eigenes'), b?.text ?? '');
}
if (SHOT_DIR) await page.locator('.aura-widget-w-ccc-own').screenshot({ path: `${SHOT_DIR}/cell-chart-own.png` });

// ── Own history of the main datapoint (#1098) ───────────────────────────────
const ownHost = (cell) => ({
    id: 'w-ccc-ownhist',
    type: 'value',
    title: 'Temperatur',
    datapoint: 'demo.temp',
    layout: 'custom',
    gridPos: { x: 0, y: 0, w: 10, h: 7 },
    options: {
        unit: '°C',
        customGrid: {
            cols: 2,
            rows: 2,
            colSizes: ['1fr', 'auto'],
            rowSizes: ['auto', '1fr'],
            cells: [
                { type: 'title' },
                { type: 'value' },
                { type: 'widget', chartSource: 'own', colSpan: 2, ...cell },
                { type: 'empty' },
            ],
        },
    },
});
const ownChart = () =>
    page.evaluate(() => {
        const cell = document.querySelector('.aura-widget-w-ccc-ownhist .aura-custom-cell-2');
        const el = cell?.querySelector('[data-aura-cell-chart]');
        if (!cell || !el) return null;
        const c = cell.getBoundingClientRect();
        return {
            dp: el.getAttribute('data-aura-cell-chart'),
            points: Number(el.getAttribute('data-aura-cell-chart-points')),
            area: !!el.querySelector('.recharts-area-area'),
            line: !!el.querySelector('.recharts-line-curve'),
            yAxis: !!el.querySelector('.recharts-yAxis .recharts-cartesian-axis-tick'),
            grid: !!el.querySelector('.recharts-cartesian-grid'),
            cw: c.width,
            ch: c.height,
            w: el.querySelector('svg.recharts-surface')?.getBoundingClientRect().width ?? 0,
        };
    });
// The own chart finds its history instance from common.custom, like a chart without one set.
await page.evaluate(() =>
    window.__auraShot.mockObject(
        Object.fromEntries(
            ['demo.temp', 'demo.other'].map((id) => [
                id,
                { _id: id, type: 'state', common: { type: 'number', custom: { 'history.0': { enabled: true } } } },
            ]),
        ),
    ),
);
await show([ownHost({})]);
{
    const b = await ownChart();
    check('own chart draws the main datapoint', b?.dp === 'demo.temp' && b.points > 1, JSON.stringify(b));
    check('as an area by default, filling the cell width', !!b && b.area && b.w >= b.cw * 0.9, JSON.stringify(b));
    check('no axes or helper lines by default', !!b && !b.yAxis && !b.grid, JSON.stringify(b));
}
if (SHOT_DIR)
    await page.locator('.aura-widget-w-ccc-ownhist').screenshot({ path: `${SHOT_DIR}/cell-chart-ownhist.png` });
await show([ownHost({ chartStyle: 'line', chartYAxis: true, chartGrid: true })]);
{
    const b = await ownChart();
    check(
        'line style, value axis and helper lines on request',
        !!b && b.line && !b.area && b.yAxis && b.grid,
        JSON.stringify(b),
    );
}
await page.evaluate((c) => window.__auraShot.mockHistory({ 'demo.temp': c, 'demo.other': c }), curve);
await show([ownHost({ chartDp: 'demo.other' })]);
check('chartDp replaces the main datapoint', (await ownChart())?.dp === 'demo.other');

// ── Editor ───────────────────────────────────────────────────────────────────
await page.evaluate(() => window.__auraShot.unfoldSections());
await show(
    [
        {
            id: 'w-ccc-edit',
            type: 'universal',
            title: 'Raster',
            layout: 'custom',
            gridPos: { x: 0, y: 0, w: 20, h: 10 },
            options: { customGrid: { cols: 1, rows: 1, cells: [{ type: 'empty' }] } },
        },
        source,
    ],
    { editMode: true },
);
await page.evaluate(() => window.__auraShot.setEditMode(true));
await page.locator('.aura-widget-w-ccc-edit').hover();
await page.locator('.aura-widget-w-ccc-edit .aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
const dlg = page.locator('.aura-widget-edit-modal');
await dlg.waitFor({ timeout: 10000 });
await dlg.locator('button:has(> span:text-is("1/1"))').click();
await dlg.locator('select:has(option[value="widget"])').selectOption('widget');
await page.waitForTimeout(300);
const opts = () => page.evaluate(() => window.__auraShot.widgetOptions('w-ccc-edit'));
check('cell type "Diagramm" is offered and set', (await opts()).customGrid.cells[0].type === 'widget');
// The picker lists the chart widget, not the host itself.
const optionValues = await dlg
    .locator('.aura-widget-cell-editor select option')
    .evaluateAll((els) => els.map((e) => e.value));
// The popup view seeded above counts as well; the host itself never.
check(
    'mirror picker lists chart widgets only, popup views included',
    JSON.stringify(optionValues) === '["","w-ccc-source","w-ccc-popup"]',
    JSON.stringify(optionValues),
);
await dlg.locator('.aura-widget-cell-editor select').selectOption('w-ccc-source');
await page.waitForTimeout(200);
{
    const c = (await opts()).customGrid.cells[0];
    check('mirror choice is written', c.embedWidgetId === 'w-ccc-source', JSON.stringify(c));
}

// Own history: source switch, settings, then "advanced" makes it a real chart widget.
await dlg.locator('[data-aura-cell-chart-source="own"]').click();
await page.waitForTimeout(200);
check('source "own" is written', (await opts()).customGrid.cells[0].chartSource === 'own');
await dlg.locator('[data-aura-cell-chart-range]').selectOption('7d');
await dlg.locator('[data-aura-cell-chart-style]').selectOption('line');
await dlg.locator('[data-aura-cell-chart-opt="chartGrid"]').check();
await page.waitForTimeout(200);
{
    const c = (await opts()).customGrid.cells[0];
    check(
        'own settings are written',
        c.chartRange === '7d' && c.chartStyle === 'line' && c.chartGrid === true,
        JSON.stringify(c),
    );
}
await dlg.locator('[data-aura-cell-chart-advanced]').click();
await page.waitForTimeout(300);
{
    const c = (await opts()).customGrid.cells[0];
    const made = c.embedWidgetId
        ? await page.evaluate((id) => window.__auraShot.widgetOptions(id), c.embedWidgetId)
        : null;
    check(
        'advanced: the cell now mirrors a new chart widget',
        c.chartSource === undefined && !!c.embedWidgetId,
        JSON.stringify(c),
    );
    check(
        'advanced: the chart widget carries the settings',
        !!made && made.historyRange === '7d' && made.showGridLines === true,
        JSON.stringify(made),
    );
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
