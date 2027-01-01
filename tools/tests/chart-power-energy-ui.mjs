// Energy bars from a power value in the real widget (issue #1093, `deltaSource: 'power'`).
//
//   AURA_BASE=http://localhost:5173 node tools/tests/chart-power-energy-ui.mjs
//
// Needs a dev server. A PV-like power value logged on change only: 1000 W from 10:00 to 16:00,
// 0 W otherwise. Checked:
//   1. daily bars: 6 kWh per whole day, today up to now (12:00) = 2 kWh;
//   2. a formula over two power values per day (battery out / in × 100);
//   3. the editor: "Datenpunkt liefert" appears with the delta aggregation, picking "Leistung"
//      stores deltaSource and turns W into kWh.
// The maths is covered by chart-power-energy.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const H = 3_600_000;
const DAY = 24 * H;
const FIXED = (() => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    return d.getTime();
})();
const now = FIXED;
const today = now - 12 * H;

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const pv = [];
const charge = [];
const discharge = [];
for (let d = 10; d >= 0; d--) {
    const day = today - d * DAY;
    pv.push([day + 10 * H, 1000], [day + 16 * H, 0]);
    charge.push([day + 10 * H, 2000], [day + 13 * H, 0]); // 6 kWh in
    discharge.push([day + 18 * H, 500], [day + 23 * H, 0]); // 2.5 kWh out
}
const history = {
    'test.pw.pv': pv.filter((p) => p[0] <= now),
    'test.pw.in': charge.filter((p) => p[0] <= now),
    'test.pw.out': discharge.filter((p) => p[0] <= now),
};
const values = {};
for (const [id, pts] of Object.entries(history)) {
    values[id] = pts[pts.length - 1][1];
}

let no = 0;
const echart = (series, options = {}) => ({
    id: `w-power-${++no}`,
    type: 'echart',
    title: 'Energie',
    datapoint: '',
    layout: 'default',
    gridPos: { x: 0, y: 0, w: 24, h: 12 },
    options: {
        echartMode: 'timeseries',
        echartRange: '7d',
        echartJsonExtra: '{"animation":false}',
        decimals: 2,
        echartSeries: series,
        ...options,
    },
});
const pvSeries = {
    id: 'pv',
    name: 'PV',
    datapointId: 'test.pw.pv',
    chartType: 'bar',
    historyInstance: 'history.0',
    aggregate: 'delta',
    deltaSource: 'power',
    deltaBucket: 'day',
    valueFactor: 0.001,
    unit: 'kWh',
    yAxisIndex: 0,
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
await ctx.clock.setFixedTime(FIXED);
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 120000 });
await page.evaluate(
    ({ h, v }) => {
        window.__auraShot.mockHistory(h, { borderValues: true });
        window.__auraShot.mock(v);
        window.__auraShot.mockServerState(v);
    },
    { h: history, v: values },
);
const show = async (cfg, wait = 2000) => {
    await page.evaluate((w) => window.__auraShot.showWidgets([w]), cfg);
    await page.waitForTimeout(wait);
};
const seriesOf = () => page.evaluate(() => window.__auraShot.chartSeries());
const near = (a, b) => Math.abs(a - b) < 0.01;

// -- 1. daily bars from W --------------------------------------------------------------------
await show(echart([pvSeries]));
{
    const [s] = (await seriesOf()) ?? [];
    const ys = s?.ys ?? [];
    const full = ys.slice(0, -1);
    check('one bar per day', ys.length >= 7 && ys.length <= 8, `${ys.length} bars`);
    check(
        'a whole day of 1000 W for 6 h is 6 kWh',
        full.length > 0 && full.every((y) => near(y, 6)),
        JSON.stringify(ys),
    );
    check('today up to 12:00 is 2 kWh', near(ys.at(-1), 2), String(ys.at(-1)));
    check('the bar starts on midnight', (s?.xs ?? []).at(-1) === today, `${(s?.xs ?? []).at(-1)} vs ${today}`);
}

// -- 2. battery efficiency per day -----------------------------------------------------------
await show(
    echart([
        {
            id: 'eff',
            name: 'Speicher',
            datapointId: '',
            source: 'formula',
            formulaInputs: [
                { name: 'rein', datapointId: 'test.pw.in' },
                { name: 'raus', datapointId: 'test.pw.out' },
            ],
            formula: 'raus / rein * 100',
            chartType: 'bar',
            historyInstance: 'history.0',
            aggregate: 'delta',
            deltaSource: 'power',
            deltaBucket: 'day',
            unit: '%',
            yAxisIndex: 0,
        },
    ]),
);
{
    const [s] = (await seriesOf()) ?? [];
    const full = (s?.ys ?? []).slice(0, -1);
    check(
        'battery out / in per whole day = 2.5 / 6',
        full.length > 0 && full.every((y) => near(y, (2.5 / 6) * 100)),
        JSON.stringify(s?.ys),
    );
}

// -- 3. editor -------------------------------------------------------------------------------
await page.evaluate(() => window.__auraShot.unfoldSections());
const edited = {
    ...echart([{ ...pvSeries, deltaSource: undefined, valueFactor: undefined, unit: 'W' }]),
    id: 'w-power-edit',
};
await page.evaluate((w) => {
    window.__auraShot.showWidgets([w], { editMode: true });
    window.__auraShot.setEditMode(true);
}, edited);
await page.waitForTimeout(1200);
await page.locator('.aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
await page.locator('button:has-text("Datenpunkte verwalten")').first().click();
const dlg = page.locator('.aura-config-modal');
const sel = dlg.locator('[data-aura-delta-source]');
await sel.waitFor({ timeout: 10000 });
check('"Datenpunkt liefert" is offered for the delta aggregation', (await sel.count()) === 1);
await sel.selectOption('power');
await page.waitForTimeout(300);
const stored = await page.evaluate(() => window.__auraShot.widgetOptions('w-power-edit'));
const st = stored?.echartSeries?.[0] ?? {};
check(
    'picking "Leistung" stores deltaSource, factor 0.001 and kWh',
    st.deltaSource === 'power' && st.valueFactor === 0.001 && st.unit === 'kWh',
    JSON.stringify({ d: st.deltaSource, f: st.valueFactor, u: st.unit }),
);
await sel.scrollIntoViewIfNeeded();
await page.screenshot({ path: 'tools/tests/out/chart-power-energy-editor.png' });
await sel.selectOption('meter');
await page.waitForTimeout(300);
const back = (await page.evaluate(() => window.__auraShot.widgetOptions('w-power-edit')))?.echartSeries?.[0] ?? {};
check(
    'back to "Zählerstand" undoes it',
    !back.deltaSource && back.valueFactor === undefined,
    JSON.stringify(back.unit),
);

check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
