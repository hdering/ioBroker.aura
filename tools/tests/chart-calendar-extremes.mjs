// Calendar extremes of a history series (#1089): `aggregate` max/min with a calendar bucket
// gives one point per bucket — the day's high and low of the outside temperature at noon, next
// to a weather series' daily forecast.
//
//   node tools/tests/chart-calendar-extremes.mjs
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const STUBS = {
    './useIoBroker': `export const getHistoryDirect = () => Promise.resolve([]);
        export const getStateFromCache = () => null;
        export const isStateFresh = () => false;
        export const getObjectDirect = () => Promise.resolve(null);`,
    './useChartHistory': `export const TOTAL_FLOOR_MS = 0;
        export const detectHistoryAdapters = () => Promise.resolve([]);`,
};

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-cal-extremes-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export { calendarExtremes, calendarExtremeStep } from './src-vis/hooks/useMultiSeriesData.ts';",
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
const { calendarExtremes, calendarExtremeStep } = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

let failed = 0;
const eq = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
    if (!ok) {
        console.log(`      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`);
        failed++;
    }
};

const H = 3_600_000;
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
// Hourly readings over two days, the low at 5:00 and the high at 15:00.
const data = [];
for (let d = 13; d <= 14; d++)
    for (let h = 0; h < 24; h++) data.push([at(d, h), (d === 13 ? 0 : 10) + (h === 5 ? -4 : h === 15 ? 6 : 0)]);

const days = (pts) => pts.map(([ts, v]) => [new Date(ts).getDate(), new Date(ts).getHours(), v]);
eq('daily high at noon of each day', days(calendarExtremes(data, 'day', 'max')), [
    [13, 12, 6],
    [14, 12, 16],
]);
eq(
    'daily low',
    days(calendarExtremes(data, 'day', 'min')).map((p) => p[2]),
    [-4, 6],
);
eq('unsorted input, one point per day', calendarExtremes([...data].reverse(), 'day', 'max').length, 2);
eq("a single reading is its day's extreme", days(calendarExtremes([[at(15, 7, 30), 3]], 'day', 'min')), [[15, 12, 3]]);
eq(
    'hour bucket: in the middle of the hour',
    calendarExtremes(
        [
            [at(13, 8, 10), 1],
            [at(13, 8, 50), 2],
        ],
        'hour',
        'max',
    ).map(([ts, v]) => [new Date(ts).getMinutes(), v]),
    [[30, 2]],
);
// Daily totals logged at 23:59 (a day's yield): summed per calendar month, the last day of a month
// stays in it.
const daily = [];
for (let d = 1; d <= 31; d++) daily.push([new Date(2026, 0, d, 23, 59).getTime(), 2]);
for (let d = 1; d <= 28; d++) daily.push([new Date(2026, 1, d, 23, 59).getTime(), 1.5]);
eq(
    'sum per month: daily totals become monthly totals',
    calendarExtremes(daily, 'month', 'total').map(([ts, v]) => [new Date(ts).getMonth(), v]),
    [
        [0, 62],
        [1, 42],
    ],
);
eq(
    'sum per year: one bar',
    calendarExtremes(daily, 'year', 'total').map(([ts, v]) => [new Date(ts).getFullYear(), v]),
    [[2026, 104]],
);
eq(
    'fetch step: hourly readings for days, daily for longer buckets',
    [calendarExtremeStep('hour'), calendarExtremeStep('day'), calendarExtremeStep('month')],
    [300_000, H, 24 * H],
);

if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
}
console.log('\nall checks passed');
