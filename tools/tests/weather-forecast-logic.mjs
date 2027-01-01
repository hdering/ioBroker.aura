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
        contents:
            "export * from './src-vis/utils/weatherForecast.ts'; export * from './src-vis/utils/weatherOutlook.ts';",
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

console.log('outlook (replaces the weather script)');
{
    // "now" 14 Dec 10:00. Next 24 h: warmest 15:00 (12 °C), coldest 5:00 next day (-2 °C);
    // rain likely from 18:00; gusts 45 km/h at 21:00; pressure 1012 now, 1016 twelve hours ago.
    const now2 = day(14, 10);
    const hrs = Array.from({ length: 72 }, (_, i) => day(13) + i * H);
    const at = (t) => new Date(t);
    const json = {
        hourly: {
            time: hrs.map(sec),
            temperature_2m: hrs.map((t) =>
                at(t).getDate() === 14 && at(t).getHours() === 15
                    ? 12
                    : at(t).getDate() === 15 && at(t).getHours() === 5
                      ? -2
                      : 4,
            ),
            precipitation_probability: hrs.map((t) => (t >= day(14, 18) && t < day(14, 21) ? 80 : 10)),
            precipitation: hrs.map((t) => (t >= day(14, 18) && t < day(14, 21) ? 1 : 0)),
            wind_gusts_10m: hrs.map((t) => (t === day(14, 21) ? 45 : 20)),
            pressure_msl: hrs.map((t) => (t === day(13, 22) ? 1016 : t === day(14, 10) ? 1012 : 1014)),
            weather_code: hrs.map(() => 3),
        },
        daily: {
            time: Array.from({ length: 8 }, (_, i) => day(14 + i)).map(sec),
            temperature_2m_max: [12, 9, 15, 8, 7, 6, 5, 30],
            precipitation_probability_max: [80, 10, 60, 0, 0, 0, 0, 90],
            precipitation_sum: [3, 0, 0.5, 0, 0, 0, 0, 9],
        },
    };
    const d2 = W.parseForecast(json);
    const st = W.weatherStats(d2, now2);
    eq(
        'max and min of the next 24 h with their hour',
        [st.max24, at(st.max24At).getHours(), st.min24, at(st.min24At).getHours()],
        [12, 15, -2, 5],
    );
    eq('next rain: the first likely hour', at(st.rainAt).getHours(), 18);
    eq('rain in 48 h: highest chance and sum', [st.rainProb48, st.rainSum48], [80, 3]);
    eq('frost in 48 h', [st.frost48, st.min48], [true, -2]);
    eq('gusts', [st.gust24, at(st.gust24At).getHours()], [45, 21]);
    eq('pressure trend over 12 h', st.pressureTrend12, -4);
    const wk = W.weekOutlook(d2, now2);
    eq(
        'week: 7 days from today, rain days and warmest (day 8 is outside)',
        [wk.rainDays, at(wk.warmestDay).getDate(), wk.warmestMax],
        [2, 16, 15],
    );
    const tt = (k, v = {}) =>
        `${k}${
            Object.keys(v).length
                ? ':' +
                  Object.entries(v)
                      .map(([a, b]) => `${a}=${b}`)
                      .join(',')
                : ''
        }`;
    const lines = W.outlookLines(d2, now2, 'de', tt, () => 'bewölkt');
    eq(
        'six lines in order',
        lines.map((l) => l.id),
        ['now', 'temp', 'rain', 'wind', 'pressure', 'week'],
    );
    eq('temperature line names the warmest hour', lines[1].text, 'wx.tempText:min=-2,max=12,when=wx.today 15 Uhr');
    eq('rain line', lines[2].text, 'wx.rainText:when=wx.today 18 Uhr,prob=80,sum=3,0');
    eq('falling pressure', lines[4].text, 'wx.pressureFalling:d=4,0,p=1012');
    eq(
        'english hour format',
        W.whenText(day(15, 6), now2, 'en', { today: 'today', tomorrow: 'tomorrow' }),
        'tomorrow 06:00',
    );
    const dry = W.parseForecast({
        ...json,
        hourly: { ...json.hourly, precipitation_probability: hrs.map(() => 5), precipitation: hrs.map(() => 0) },
    });
    eq('no rain: said so', W.outlookLines(dry, now2, 'de', tt, () => 'x')[2].text, 'wx.rainNone');
}

console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
