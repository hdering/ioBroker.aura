// Weather as a chart source (#1089): src-vis/utils/weatherForecast.ts — parsing Open-Meteo's
// answers, the points of a field in a window, the day-before forecast for the past, daily values
// at noon, hourly values reduced per day. Fixed answers, no network.
//
//   node tools/tests/weather-forecast-logic.mjs
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const dir = join(tmpdir(), `aura-weather-${process.pid}`);
mkdirSync(dir, { recursive: true });
const out = join(dir, 'bundle.mjs');
await build({
    stdin: {
        contents: "export * from './src-vis/utils/weatherForecast.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: out,
    logLevel: 'error',
});
const W = await import(pathToFileURL(out).href);
rmSync(dir, { recursive: true, force: true });

let failed = 0;
const eq = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) failed++;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}`);
    if (!ok) console.log(`       got  ${JSON.stringify(got)}\n       want ${JSON.stringify(want)}`);
};

const H = 3_600_000;
const day = (d, h = 0) => new Date(2026, 11, d, h).getTime();
const sec = (ms) => ms / 1000;
// Two days hourly: 13 Dec and 14 Dec; "now" is 14 Dec 10:00.
const now = day(14, 10);
const hours = Array.from({ length: 48 }, (_, i) => day(13) + i * H);
const forecast = {
    hourly: {
        time: hours.map(sec),
        temperature_2m: hours.map((_, i) => i),
        precipitation: hours.map((_, i) => (i % 24 === 6 ? 1.5 : 0)),
        precipitation_probability: hours.map(() => null),
    },
    daily: {
        time: [day(13), day(14), day(15)].map(sec),
        temperature_2m_max: [23, 47, 30],
        temperature_2m_min: [0, 24, 10],
        sunshine_duration: [7200, 0, 3600],
    },
};
const previous = {
    hourly: {
        // The day before predicted 100 + hour for 13 Dec and for 14 Dec up to 11:00, then a gap.
        time: hours.map(sec),
        temperature_2m_previous_day1: hours.map((_, i) => (i <= 35 ? 100 + i : null)),
        precipitation_previous_day1: hours.map(() => 0),
    },
};
const data = { ...W.parseForecast(forecast), previous: W.parsePrevious(previous) };

console.log('parsing');
eq('times in ms', data.hourly.time[1] - data.hourly.time[0], H);
eq('a missing value stays null', data.hourly.values.precipitation_probability[0], null);
eq('previous run filed under the hourly name', data.previous.values.temperature_2m[0], 100);

console.log('hourly points');
const win = (id, run, a, b) => W.weatherPoints(data, id, run, a, b, now);
eq(
    'current: the window, in order',
    win('temperature', 'current', day(14, 8), day(14, 12)).map((p) => p[1]),
    [32, 33, 34, 35, 36],
);
eq(
    'previous: day-before forecast up to now, current after it',
    win('temperature', 'previous', day(14, 8), day(14, 12)).map((p) => p[1]),
    [132, 133, 134, 35, 36],
);
eq('nulls are left out, not drawn as 0', win('precipitationProbability', 'current', day(13), day(15)), []);
eq('unknown field: nothing', win('snowDepth', 'current', day(13), day(15)), []);

console.log('daily points');
eq(
    'at noon of their day',
    win('dayTemperatureMax', 'current', day(13), day(16)).map((p) => [
        new Date(p[0]).getDate(),
        new Date(p[0]).getHours(),
    ]),
    [
        [13, 12],
        [14, 12],
        [15, 12],
    ],
);
eq(
    'sunshine in hours',
    win('daySunshine', 'current', day(13), day(16)).map((p) => p[1]),
    [2, 0, 1],
);
eq(
    'previous: past days reduced from the hourly previous run, today and later from the forecast',
    win('dayTemperatureMax', 'previous', day(13), day(16)).map((p) => p[1]),
    [123, 47, 30],
);
eq(
    'reduceDaily sums per day',
    W.reduceDaily(data.hourly.time, data.hourly.values.precipitation, 'sum').map((p) => p[1]),
    [1.5, 1.5],
);

console.log('newest');
eq('hourly: the last hour', W.weatherNewest(data, 'temperature'), hours[47]);
eq('daily: noon of the last day', W.weatherNewest(data, 'dayTemperatureMax'), day(15, 12));

console.log('urls');
eq(
    'forecast url asks 14 days back, 16 ahead, unix time',
    /past_days=14&forecast_days=16.*timeformat=unixtime/.test(W.forecastUrl(49.4, 7.9)),
    true,
);
eq('previous url asks *_previous_day1', W.previousUrl(49.4, 7.9).includes('temperature_2m_previous_day1'), true);

console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
