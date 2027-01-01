// Verifies the bars of a consumption chart against the range it names (issue #1142).
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/chart-bucket-count.mjs
//
// The reported chart: "7 Tage" drew 8 bars, and a period picked in the calendar (22.-28.) left an
// empty 29. at the right edge. Pass SHOT_DIR to keep screenshots.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const SHOT_DIR = process.env.SHOT_DIR;
const DP = 'demo.0.meter.energy';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};
const de = (ts) => new Date(ts).toLocaleString('de-DE');

// The reporter's moment: 29 Dec 2026, 06:20.
const NOW = new Date(2026, 11, 29, 6, 20).getTime();
const raw = [];
for (let ts = NOW - 40 * DAY; ts <= NOW; ts += HOUR) raw.push([ts, Math.round((ts - (NOW - 40 * DAY)) / HOUR)]);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
await ctx.clock.setFixedTime(new Date(NOW));
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });

await page.evaluate(
    ({ dp, raw }) => {
        const live = { [dp]: raw[raw.length - 1][1] };
        window.__auraShot.mock(live);
        window.__auraShot.mockServerState(live);
        window.__auraShot.mockHistory({ [dp]: raw });
        window.__auraShot.showWidgets(
            [
                {
                    id: 'w-bucket-count',
                    type: 'echart',
                    title: 'Strom',
                    datapoint: '',
                    layout: 'default',
                    gridPos: { x: 0, y: 0, w: 30, h: 12 },
                    options: {
                        echartDayNav: true,
                        echartNavFreeRange: true,
                        echartAnimation: false,
                        echartRange: '7d',
                        echartVisibleRanges: ['24h', '7d', '30d'],
                        echartSeries: [
                            {
                                id: 's1',
                                name: 'Strom',
                                datapointId: dp,
                                chartType: 'bar',
                                source: 'history',
                                historyInstance: 'history.0',
                                historyRange: '24h',
                                aggregate: 'delta',
                                deltaBucket: 'auto',
                                yAxisIndex: 0,
                            },
                        ],
                    },
                },
            ],
            { editMode: false },
        );
    },
    { dp: DP, raw },
);
// The history is only read while connected - told so once the widget listens (works offline too).
await page.locator('[data-testid="echart-nav-prev"]').waitFor({ timeout: 20000 });
await page.waitForTimeout(300);
await page.evaluate(() => window.__auraShot.simulateReconnect({}));

const read = () =>
    page.evaluate(() => {
        const s = window.__auraShot.chartSeries();
        const a = window.__auraShot.chartAxes(0);
        const x = Array.isArray(a?.xAxis) ? a.xAxis[0] : a?.xAxis;
        return { xs: (s?.[0]?.xs ?? []).map(Number), min: x?.min ?? null, max: x?.max ?? null };
    });
/** Two identical non-empty readings in a row. */
const settled = async () => {
    await page.waitForTimeout(400);
    let prev = '';
    for (let i = 0; i < 40; i++) {
        const r = await read();
        const snap = JSON.stringify(r);
        if (r.xs.length > 0 && snap === prev) return r;
        prev = snap;
        await page.waitForTimeout(150);
    }
    return read();
};
const shot = (name) => (SHOT_DIR ? page.screenshot({ path: `${SHOT_DIR}/${name}.png` }) : null);
const day = (d) => new Date(2026, 11, d).getTime();

let r = await settled();
check('7 Tage: 7 bars', r.xs.length === 7, r.xs.map(de).join(' | '));
check('from the 23rd to today', r.xs[0] === day(23) && r.xs[6] === day(29));
await shot('rolling');

await page.locator('button:text-is("30 Tage")').click();
r = await settled();
check('30 Tage: 30 bars', r.xs.length === 30, `${r.xs.length}`);
await page.locator('button:text-is("24 Std")').click();
r = await settled();
check('24 Std: 24 bars', r.xs.length === 24, `${r.xs.length}`);

await page.locator('button:text-is("7 Tage")').click();
await settled();
await page.locator('[data-testid="echart-nav-prev"]').click();
r = await settled();
check('a paged week: 7 bars', r.xs.length === 7, r.xs.map(de).join(' | '));
check('the axis ends with the last bar, not the day after', r.max === r.xs[6], `${de(r.max)} / ${de(r.xs[6])}`);
await shot('paged');

check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await browser.close();
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
