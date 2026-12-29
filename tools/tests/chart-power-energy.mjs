// Energy bars out of a power value — "Diagramm (erweitert)", `aggregate: 'delta'` with
// `deltaSource: 'power'` (issue #1093: storage and inverter only report W, no counters).
//
//   node tools/tests/chart-power-energy.mjs
//
// Pure helpers, bundled with esbuild and driven directly: the area per calendar bucket, the bucket
// starts of a window and the fetch step.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import assert from 'node:assert/strict';

// The socket layer the hook imports would run browser-only setup on load — stubbed at bundle time.
const STUBS = {
    './useIoBroker': `export const getHistoryDirect = () => Promise.resolve([]);
        export const getStateDirect = () => Promise.resolve(null);
        export const getStateFromCache = () => null;
        export const isStateFresh = () => false;
        export const getObjectDirect = () => Promise.resolve(null);`,
    './useChartHistory': `export const TOTAL_FLOOR_MS = 0;
        export const detectHistoryAdapters = () => [];`,
};

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-chart-power-${process.pid}.mjs`);
await build({
    stdin: {
        contents: `export { powerFetchStep, bucketStartsBetween, bucketStart } from './src-vis/hooks/useMultiSeriesData.ts';
            export { integrateBuckets, combineBuckets } from './src-vis/utils/formulaSeries.ts';`,
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    external: ['react'],
    logLevel: 'warning',
    plugins: [
        {
            name: 'stub-io',
            setup(b) {
                b.onResolve({ filter: /^\.\/use(IoBroker|ChartHistory)$/ }, (a) => ({
                    path: a.path,
                    namespace: 'stub',
                }));
                b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
            },
        },
    ],
});
const m = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

let n = 0;
const check = (name, fn) => {
    fn();
    n++;
    console.log(`  ok  ${name}`);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

const M = 60_000;
const H = 3_600_000;
const day = (d, h = 0) => new Date(2026, 5, d, h, 0, 0, 0).getTime();

check('a day of 1000 W for 6 h is 6000 Wh, held across the night', () => {
    // Change-only logging: 0 W in the evening before, 1000 W from 10:00 to 16:00, 0 W after.
    const pts = [
        [day(1, 20), 0],
        [day(2, 10), 1000],
        [day(2, 16), 0],
    ];
    const starts = m.bucketStartsBetween(day(2), day(4), 'day');
    assert.deepEqual(starts, [day(2), day(3)]);
    const bars = m.integrateBuckets(pts, starts, day(4));
    assert.equal(bars.length, 2);
    assert.ok(near(bars[0][1], 6000), String(bars[0][1]));
    assert.ok(near(bars[1][1], 0));
});

check('a value running over midnight is split between the days', () => {
    const pts = [
        [day(1, 22), 500],
        [day(2, 2), 0],
    ];
    const bars = m.integrateBuckets(pts, m.bucketStartsBetween(day(1), day(3), 'day'), day(3));
    assert.ok(near(bars[0][1], 1000)); // 22:00–24:00
    assert.ok(near(bars[1][1], 1000)); // 00:00–02:00
});

check('the open bucket runs only up to now, a bucket before the first value is left out', () => {
    const pts = [[day(2, 12), 200]];
    const now = day(2, 18);
    const bars = m.integrateBuckets(pts, m.bucketStartsBetween(day(1), now, 'day'), now);
    assert.equal(bars.length, 1, 'day 1 has no value — no bar instead of a 0');
    assert.equal(bars[0][0], day(2));
    assert.ok(near(bars[0][1], 1200));
});

check('averaged steps give the same area as the readings', () => {
    // 10 s readings alternating 0/600 W over an hour vs. their 1-minute averages (300 W).
    const raw = [];
    for (let t = 0; t < H; t += 10_000) {
        raw.push([day(2, 9) + t, (t / 10_000) % 2 ? 600 : 0]);
    }
    const avg = [];
    for (let t = 0; t < H; t += M) {
        avg.push([day(2, 9) + t, 300]);
    }
    avg.push([day(2, 10), 0]);
    raw.push([day(2, 10), 0]);
    const starts = m.bucketStartsBetween(day(2), day(3), 'day');
    assert.ok(near(m.integrateBuckets(raw, starts, day(3))[0][1], 300));
    assert.ok(near(m.integrateBuckets(avg, starts, day(3))[0][1], 300));
});

check('monthly buckets follow the calendar', () => {
    const starts = m.bucketStartsBetween(new Date(2026, 0, 15).getTime(), new Date(2026, 3, 1).getTime(), 'month');
    assert.deepEqual(
        starts,
        [0, 1, 2].map((mo) => new Date(2026, mo, 1).getTime()),
    );
});

check('battery efficiency: discharged / charged per bucket via the formula', () => {
    const starts = m.bucketStartsBetween(day(2), day(3), 'day');
    const charged = m.integrateBuckets(
        [
            [day(2, 10), 2000],
            [day(2, 13), 0],
        ],
        starts,
        day(3),
    );
    const discharged = m.integrateBuckets(
        [
            [day(2, 19), 500],
            [day(3, 6), 0], // runs into the next day — cut at midnight
        ],
        starts,
        day(3),
    );
    const eff = m.combineBuckets('out / in * 100', [
        { name: 'in', data: charged },
        { name: 'out', data: discharged },
    ]);
    // 6000 Wh in, 500 W from 19:00 to midnight = 2500 Wh out on that day.
    assert.ok(near(charged[0][1], 6000));
    assert.ok(near(discharged[0][1], 2500), String(discharged[0][1]));
    assert.ok(near(eff[0][1], (2500 / 6000) * 100));
});

check('fetch step: 1 min for short windows, coarser for long ones, ~15 000 rows max', () => {
    assert.equal(m.powerFetchStep(24 * H), M);
    assert.equal(m.powerFetchStep(10 * 24 * H), M);
    assert.equal(m.powerFetchStep(45 * 24 * H), 5 * M);
    const year = 365 * 24 * H;
    assert.ok(year / m.powerFetchStep(year) <= 15_000);
    assert.equal(m.powerFetchStep(year) % M, 0);
});

console.log(`chart-power-energy: ${n} checks passed`);
