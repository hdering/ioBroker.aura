// Min/max of the selected range as numbers (showMinMaxAsValue) — Diagramm and Raumklima.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/chart-minmax-value.mjs
//
// The history is served point by point (mockHistory), two hours apart so no bucketing step
// merges two of them: the lowest point is 17.3, the highest 24.8.
// Checked: the readout appears only with the switch, in both chart layouts and under the
// climate widget's actual value, and the climate custom grid's "minmax" field fills.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok || !detail ? '' : ` - ${detail}`}`);
};

const VALUES = [20.1, 19.4, 17.3, 18.2, 21.0, 24.8, 23.5, 22.0, 21.2, 20.6];
const MINMAX = /↓\s*17[.,]3\s*·\s*↑\s*24[.,]8/;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });

let seq = 0;
/** Mounts one widget on a fresh datapoint id with the fixed series and returns its text. */
async function show(make) {
    const dp = `demo.minmax${++seq}`;
    const widget = make(dp, `w-minmax-${seq}`);
    const now = Date.now();
    const series = VALUES.map((v, i) => [now - (VALUES.length - 1 - i) * 7_200_000, v]);
    await page.evaluate(
        ([w, id, pts, cur]) => {
            window.__auraShot.mock({ [id]: cur });
            window.__auraShot.mockServerState({ [id]: cur });
            window.__auraShot.mockHistory({ [id]: pts });
            window.__auraShot.showWidgets([w]);
        },
        [widget, dp, series, VALUES[VALUES.length - 1]],
    );
    const sel = `.aura-widget-${widget.id}`;
    try {
        await page.waitForFunction((s) => !!document.querySelector(`${s} .recharts-line, ${s} .recharts-area`), sel, {
            timeout: 10000,
        });
    } catch {
        /* the checks below report the empty render */
    }
    await page.waitForTimeout(500);
    return page.evaluate((s) => (document.querySelector(s)?.innerText ?? '').replace(/\s+/g, ' ').trim(), sel);
}

const chart = (layout, options) => (dp, id) => ({
    id,
    type: 'chart',
    title: 'Temperatur',
    datapoint: dp,
    layout,
    gridPos: { x: 0, y: 0, w: 12, h: 8 },
    options: { historyInstance: 'history.0', historyRange: '24h', decimals: 1, unit: '°C', ...options },
});

const climate = (layout, options) => (dp, id) => ({
    id,
    type: 'climate',
    title: 'Wohnzimmer',
    datapoint: dp,
    layout,
    gridPos: { x: 0, y: 0, w: 24, h: 14 },
    options: { historyInstance: 'history.0', decimals: 1, unit: '°C', ...options },
});

{
    const text = await show(chart('default', {}));
    check('chart: no readout without the switch', !/↓/.test(text), text);
}
{
    const text = await show(chart('default', { showMinMaxAsValue: true }));
    check('chart default: min/max readout', MINMAX.test(text), text);
}
{
    const text = await show(chart('card', { showMinMaxAsValue: true, showAverageAsValue: true }));
    check('chart card: min/max readout', MINMAX.test(text), text);
    check('chart card: average stays', /Ø\s*\d/.test(text), text);
}
{
    const text = await show(climate('default', {}));
    check('climate: no readout without the switch', !/↓/.test(text), text);
}
{
    const text = await show(climate('default', { showMinMaxAsValue: true }));
    check('climate: min/max under the actual value', MINMAX.test(text), text);
}
{
    const text = await show(
        climate('custom', {
            customGrid: {
                cols: 1,
                rows: 2,
                cells: [{ type: 'value' }, { type: 'field', fieldKey: 'minmax' }],
            },
        }),
    );
    check('climate custom grid: "minmax" field', MINMAX.test(text), text);
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
