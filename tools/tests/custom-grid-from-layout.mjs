// Custom grid built from a widget's fixed layout (#768).
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/custom-grid-from-layout.mjs [--out <dir>] [--only <type>]
//
// For every preset (widget type × layout) the widget is drawn twice side by side:
// in the original layout and as "custom" with the grid the preset builds. With
// --out each pair is saved as one image for eyeballing; the checks compare where
// the visible pieces (title, value, icon, controls) end up in both renderings.
// Then the editor flow: switching to Custom asks how to start, every answer is
// tried, and the "Aus Layout übernehmen" menu rebuilds the grid.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const argv = process.argv.slice(2);
const OUT = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
const ONLY = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;
const THEME = argv.includes('--theme') ? argv[argv.indexOf('--theme') + 1] : null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const DP = 'demo.768.main';
const DP_ACTUAL = 'demo.768.actual';
const DP_BATT = 'demo.768.batt';

// ical adapter table: three events from now on, fixed relative to the run.
function calendarRows() {
    const at = (days, h, m = 0) => {
        const d = new Date();
        d.setDate(d.getDate() + days);
        d.setHours(h, m, 0, 0);
        return d.toISOString();
    };
    return [
        { event: 'Zahnarzt', _date: at(0, 23, 30), _end: at(0, 23, 59), _calName: 'Familie' },
        { event: 'Elternabend', _date: at(1, 19), _end: at(1, 21), _calName: 'Familie', location: 'Schule' },
        { event: 'Müllabfuhr', _date: at(3, 0), _allDay: true, _calName: 'Familie' },
    ];
}

// [type, layouts, options, values, w, h per layout]
const CASES = [
    {
        type: 'value',
        layouts: { default: [8, 4], card: [8, 4], compact: [8, 2], minimal: [8, 4] },
        options: { unit: '°C', decimals: 1 },
        val: 21.47,
        title: 'Wohnzimmer',
    },
    {
        type: 'climate',
        variant: 'target control',
        layouts: { default: [10, 6] },
        options: { targetDatapoint: DP_ACTUAL, humidityDatapoint: DP_BATT, targetControl: true },
        val: 21.5,
        actual: 22,
        title: 'Wohnzimmer',
    },
    {
        type: 'value',
        variant: 'thresholds+badges',
        layouts: { default: [8, 4], card: [8, 4], compact: [8, 2], minimal: [8, 4] },
        options: {
            unit: 'W',
            decimals: 0,
            icon: 'zap',
            colorThresholds: [[1000, '#ef4444']],
            batteryDp: DP_BATT,
            batteryMode: 'percent',
        },
        val: 1520,
        title: 'Leistung Waschmaschine',
    },
    {
        type: 'binarysensor',
        layouts: { default: [8, 4], card: [8, 4], compact: [8, 2], minimal: [8, 4] },
        options: { sensorType: 'motion' },
        val: true,
        title: 'Bewegung Flur',
    },
    {
        type: 'windowcontact',
        layouts: { default: [8, 4], card: [8, 4], compact: [8, 2], minimal: [8, 4] },
        options: {},
        val: 2,
        title: 'Fenster Bad',
    },
    {
        type: 'stateimage',
        layouts: { default: [8, 5], card: [8, 6], compact: [8, 3], minimal: [8, 6] },
        options: {},
        val: true,
        title: 'Garage',
    },
    {
        type: 'switch',
        layouts: { default: [8, 4], card: [8, 4], compact: [8, 2] },
        options: {},
        val: true,
        title: 'Stehlampe',
    },
    {
        type: 'switch',
        variant: 'off',
        layouts: { default: [8, 4], card: [8, 4], compact: [8, 2] },
        options: {},
        val: false,
        title: 'Stehlampe',
    },
    {
        type: 'thermostat',
        layouts: { default: [10, 6], compact: [10, 2], minimal: [10, 7], dial: [10, 8], circle: [6, 7] },
        options: { actualDatapoint: DP_ACTUAL },
        val: 22,
        actual: 20.5,
        title: 'Heizung Bad',
    },
    {
        type: 'thermostat',
        variant: 'no presets',
        layouts: { default: [10, 5], minimal: [10, 6], dial: [10, 7] },
        options: { actualDatapoint: DP_ACTUAL, showPresets: false },
        val: 19,
        actual: 21,
        title: 'Heizung Kind',
    },
    {
        type: 'climate',
        layouts: { default: [10, 5] },
        options: { targetDatapoint: DP_ACTUAL, humidityDatapoint: DP_BATT, showComfort: true, batteryDp: DP_BATT },
        val: 21.5,
        actual: 22,
        title: 'Wohnzimmer',
    },
    {
        type: 'weather',
        layouts: {
            default: [10, 9],
            effects: [10, 9],
            compact: [10, 2],
            minimal: [8, 5],
            outlook: [12, 9],
            stats: [12, 7],
        },
        // A fixed place: without an ioBroker connection the system location never answers.
        options: { forecastDays: 3, latitude: 48.1, longitude: 11.6 },
        val: null,
        title: 'Wetter',
    },
    {
        type: 'knob',
        layouts: { default: [6, 6], 'knob-scale': [6, 6], 'knob-endless': [6, 6] },
        options: { unit: '%', showMinMax: true },
        val: 42,
        title: 'Lüftung',
    },
    {
        type: 'dimmer',
        layouts: { default: [8, 4], compact: [8, 3], minimal: [6, 5] },
        options: {},
        val: 60,
        title: 'Deckenlicht',
    },
    {
        type: 'dimmer',
        variant: 'bar+icon+threshold',
        layouts: { default: [8, 4], compact: [8, 3], minimal: [6, 5] },
        options: { barStyle: true, controlMode: 'icon', colorThresholds: [[50, '#ef4444']], batteryDp: DP_BATT },
        val: 60,
        title: 'Deckenlicht',
    },
    {
        type: 'dimmer',
        variant: 'checkbox, no value',
        layouts: { default: [8, 4], compact: [8, 3], minimal: [6, 5] },
        options: { controlMode: 'checkbox', showValue: false },
        val: 0,
        title: 'Deckenlicht',
    },
    {
        type: 'shutter',
        layouts: { default: [8, 7], compact: [10, 2], minimal: [4, 7], circle: [6, 7] },
        options: {},
        val: 40,
        title: 'Rollladen Küche',
    },
    {
        type: 'shutter',
        variant: 'tilt+presets+badges',
        layouts: { default: [9, 8], compact: [10, 2], minimal: [4, 8] },
        options: {
            icon: 'blinds',
            tiltDp: DP_ACTUAL,
            positionPresets: [{ pos: 0 }, { pos: 50, label: 'Halb' }, { pos: 100 }],
            batteryDp: DP_BATT,
            batteryMode: 'percent',
            showTiltValue: true,
        },
        val: 40,
        actual: 30,
        title: 'Raffstore',
    },
    {
        type: 'shutter',
        variant: 'tilt slider-h, popup',
        layouts: { default: [9, 8] },
        options: { tiltDp: DP_ACTUAL, tiltControl: 'slider-h' },
        val: 70,
        actual: 30,
        title: 'Raffstore',
    },
    {
        type: 'slider',
        layouts: { default: [8, 3] },
        options: { unit: '%' },
        val: 35,
        title: 'Lautstärke',
    },
    {
        type: 'slider',
        variant: 'min/max, bar, actions, badge',
        layouts: { default: [8, 4] },
        options: {
            unit: '%',
            showMinMax: true,
            barStyle: true,
            barSize: 60,
            actions: [{ id: 'a1', icon: 'volume-x', dp: 'demo.768.x', value: 0 }],
            batteryDp: DP_BATT,
            batteryMode: 'percent',
        },
        val: 35,
        title: 'Lautstärke',
    },
    {
        type: 'slider',
        variant: 'scale',
        layouts: { default: [8, 4] },
        options: { unit: '°', showScale: true },
        val: 35,
        title: 'Winkel',
    },
    {
        type: 'slider',
        variant: 'vertical',
        layouts: { default: [3, 8] },
        options: { unit: '%', orientation: 'vertical', showMinMax: true },
        val: 35,
        title: 'Pegel',
    },
    {
        type: 'enum',
        layouts: { default: [8, 3], compact: [10, 2], minimal: [6, 5], card: [8, 4], circle: [6, 7] },
        options: {
            entries: [
                { value: '0', label: 'Aus' },
                { value: '1', label: 'Eco', color: '#22c55e' },
                { value: '2', label: 'Komfort' },
            ],
        },
        val: 1,
        title: 'Heizmodus',
    },
    {
        type: 'enum',
        variant: 'no colour, badge',
        layouts: { default: [8, 3], compact: [10, 2], minimal: [6, 5], card: [8, 4] },
        options: {
            entries: [
                { value: '0', label: 'Aus' },
                { value: '2', label: 'Komfort' },
            ],
            batteryDp: DP_BATT,
            batteryMode: 'percent',
        },
        val: 2,
        title: 'Heizmodus',
    },
    {
        type: 'button',
        layouts: { default: [6, 4], compact: [8, 2], minimal: [4, 3] },
        options: { icon: 'lightbulb', buttonLabel: 'Alles aus' },
        val: null,
        title: 'Szene',
    },
    {
        type: 'button',
        variant: 'no icon, top left',
        layouts: { default: [6, 4], compact: [8, 2], minimal: [4, 3] },
        options: { contentPosition: 'tl' },
        val: null,
        title: 'Szene Kino',
    },
    {
        type: 'httpRequest',
        layouts: { default: [8, 4], compact: [10, 2], minimal: [6, 3] },
        options: { url: 'http://127.0.0.1:9/x', buttonLabel: 'Auslösen' },
        val: null,
        title: 'Webhook',
    },
    {
        type: 'httpRequest',
        variant: 'centred',
        layouts: { default: [8, 4] },
        options: { url: 'http://127.0.0.1:9/x', contentPosition: 'cc', showIcon: false },
        val: null,
        title: 'Webhook',
    },
    {
        type: 'input',
        layouts: { default: [8, 3], compact: [10, 2] },
        options: { unit: 'min', placeholder: 'Dauer' },
        val: '15',
        title: 'Timer',
    },
    {
        type: 'input',
        variant: 'multiline',
        layouts: { default: [8, 5] },
        options: { multiline: true },
        val: 'Hallo',
        title: 'Notiz',
    },
    {
        type: 'clock',
        layouts: { default: [6, 4], card: [6, 4], minimal: [6, 3] },
        options: {},
        val: null,
        title: 'Uhrzeit',
        noDp: true,
    },
    {
        type: 'clock',
        variant: 'date+time, extras',
        layouts: { default: [8, 5], card: [8, 5], minimal: [8, 4] },
        options: { display: 'datetime', dateLength: 'long', showWeek: true, showSeconds: true },
        val: null,
        title: 'Heute',
        noDp: true,
    },
    {
        type: 'clock',
        variant: 'date only',
        layouts: { default: [6, 4], card: [6, 4], minimal: [6, 3] },
        options: { display: 'date' },
        val: null,
        title: 'Datum',
        noDp: true,
    },
    {
        type: 'clock',
        variant: 'custom format',
        layouts: { default: [6, 4], card: [6, 4], minimal: [6, 3] },
        options: { customFormat: 'HH:mm · KW ww' },
        val: null,
        title: 'Format',
        noDp: true,
    },
    {
        type: 'timer',
        layouts: { default: [8, 7], compact: [8, 5] },
        options: {
            targetDp: 'demo.768.target',
            events: [
                {
                    id: 'e1',
                    enabled: true,
                    label: 'Morgens',
                    weekdays: [1, 2, 3, 4, 5],
                    trigger: { kind: 'time', hour: 6, minute: 30 },
                    filter: 'all-days',
                },
                {
                    id: 'e2',
                    enabled: false,
                    weekdays: [0, 6],
                    trigger: { kind: 'time', hour: 22, minute: 0 },
                    filter: 'all-days',
                },
            ],
        },
        val: null,
        title: 'Zeitschaltuhr',
        noDp: true,
    },
    {
        type: 'countdown',
        layouts: { default: [8, 7], compact: [10, 2] },
        options: { durationSec: 600, presets: [300, 600, 1800] },
        val: null,
        title: 'Waschmaschine',
        noDp: true,
    },
    {
        type: 'mediaplayer',
        layouts: { default: [12, 8], compact: [12, 3] },
        options: {
            titleDp: 'demo.768.mtitle',
            artistDp: 'demo.768.martist',
            prevDp: 'demo.768.prev',
            nextDp: 'demo.768.next',
            volumeDp: 'demo.768.vol',
            mediaProgressDp: 'demo.768.mprog',
            mediaLengthDp: 'demo.768.mlen',
            chips: [{ id: 'c1', label: 'Radio', dp: 'demo.768.x', value: 1 }],
            batteryDp: DP_BATT,
            batteryMode: 'percent',
        },
        val: true,
        extra: {
            'demo.768.mtitle': 'Bohemian Rhapsody',
            'demo.768.martist': 'Queen',
            'demo.768.vol': 40,
            'demo.768.mprog': 90,
            'demo.768.mlen': 354,
        },
        title: 'Wohnzimmer',
    },
    {
        type: 'light',
        layouts: {
            'light-all': [8, 10],
            'light-brightness': [8, 9],
            'light-color': [8, 10],
            'light-temperature': [8, 9],
        },
        options: {
            switchDp: 'demo.768.lsw',
            brightnessDp: 'demo.768.lbri',
            temperatureDp: 'demo.768.lct',
            colorMode: 'hex',
            colorDp: 'demo.768.lcol',
        },
        val: null,
        extra: { 'demo.768.lsw': true, 'demo.768.lbri': 60, 'demo.768.lct': 3000, 'demo.768.lcol': '#ff8800' },
        title: 'Stehlampe',
        noDp: true,
    },
    {
        type: 'calendar',
        layouts: { default: [8, 8], card: [8, 5], compact: [12, 2], minimal: [5, 4], agenda: [10, 6] },
        options: {
            calendars: [
                {
                    id: 'c1',
                    type: 'adapter',
                    datapoint: 'demo.768.cal',
                    name: 'Familie',
                    color: '#3b82f6',
                    showName: true,
                },
            ],
        },
        val: null,
        extra: { 'demo.768.cal': JSON.stringify(calendarRows()) },
        title: 'Termine',
        noDp: true,
    },
    {
        type: 'evcc',
        layouts: {
            default: [12, 12],
            compact: [12, 4],
            flow: [12, 15],
            battery: [6, 5],
            production: [6, 5],
            consumption: [6, 5],
            loadpoints: [12, 7],
        },
        options: {
            evccPrefix: '',
            pvPowerDatapoint: 'demo.768.pv',
            homePowerDatapoint: 'demo.768.home',
            gridPowerDatapoint: 'demo.768.grid',
            batterySocDatapoint: 'demo.768.soc',
            batteryPowerDatapoint: 'demo.768.bpow',
        },
        val: null,
        extra: {
            'demo.768.pv': 4200,
            'demo.768.home': 1100,
            'demo.768.grid': -2500,
            'demo.768.soc': 76,
            'demo.768.bpow': 600,
        },
        title: 'Energie',
        noDp: true,
    },
];

// The forecast the weather widget would fetch — fixed, so nothing reaches out.
const WEATHER_JSON = {
    current: {
        temperature_2m: 21.5,
        relative_humidity_2m: 62,
        weather_code: 3,
        wind_speed_10m: 12.4,
        apparent_temperature: 20.8,
        cloud_cover: 75,
        precipitation: 0.2,
    },
    daily: {
        time: Array.from({ length: 8 }, (_, i) => `2026-03-${String(2 + i).padStart(2, '0')}`),
        weather_code: [3, 61, 80, 1, 2, 63, 71, 0],
        temperature_2m_max: [18.4, 15.2, 17.8, 21.3, 22.6, 16.9, 12.4, 19.1],
        temperature_2m_min: [7.2, 6.8, 8.1, 9.4, 10.2, 7.7, 2.3, 6.5],
        precipitation_probability_max: [10, 80, 65, 5, 0, 70, 45, 0],
        precipitation_sum: [0.2, 6.4, 3.1, 0, 0, 4.8, 2.2, 0],
    },
};

// The hourly forecast of the layouts "outlook" and "stats" (timeformat=unixtime).
const H0 = Math.floor(Date.now() / 3600000) * 3600 - 24 * 3600;
const hours = Array.from({ length: 24 * 9 }, (_, i) => i);
const days = Array.from({ length: 9 }, (_, i) => i);
const WEATHER_HOURLY_JSON = {
    hourly: {
        time: hours.map((i) => H0 + i * 3600),
        temperature_2m: hours.map((i) => 12 + 6 * Math.sin((i / 24) * 2 * Math.PI)),
        precipitation: hours.map((i) => (i % 40 > 35 ? 1.2 : 0)),
        precipitation_probability: hours.map((i) => (i % 40 > 35 ? 80 : 5)),
        wind_speed_10m: hours.map(() => 14),
        wind_gusts_10m: hours.map(() => 38),
        pressure_msl: hours.map((i) => 1015 - i * 0.1),
        weather_code: hours.map(() => 3),
    },
    daily: {
        time: days.map((i) => H0 + i * 86400),
        temperature_2m_max: days.map((i) => 17 + i),
        temperature_2m_min: days.map((i) => 6 + i),
        precipitation_sum: days.map(() => 1),
        weather_code: days.map(() => 3),
    },
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 });
await ctx.route(/api\.open-meteo\.com/, (route) =>
    route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(route.request().url().includes('hourly=') ? WEATHER_HOURLY_JSON : WEATHER_JSON),
    }),
);
await ctx.route(/brightsky|warnungen|dwd/i, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"alerts":[]}' }),
);
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
await page.evaluate(() => window.__auraShot.captureWrites(true));
if (THEME) await page.evaluate((t) => window.__auraShot.setTheme(t), THEME);

let seq = 0;
for (const c of CASES) {
    if (ONLY && c.type !== ONLY) continue;
    for (const [layout, [w, h]] of Object.entries(c.layouts)) {
        seq += 1;
        const idA = `p${seq}a`;
        const idB = `p${seq}b`;
        const vals = { [DP]: c.val, [DP_ACTUAL]: c.actual ?? null, [DP_BATT]: 64, ...(c.extra ?? {}) };
        const customOptions = await page.evaluate(
            async ([type, layout, options]) => {
                const m = await import('/src-vis/utils/customGridPresets/index.ts');
                return m.customOptionsFromLayout({ type, options }, layout);
            },
            [c.type, layout, c.options],
        );
        const grid = customOptions.customGrid;
        const label = `${c.type}${c.variant ? ` (${c.variant})` : ''} ${layout}`;
        if (!grid) {
            check(`${label}: preset exists`, false);
            continue;
        }
        const cellsOk = grid.cells.length === grid.cols * grid.rows;
        check(`${label}: grid ${grid.cols}×${grid.rows}, cells consistent`, cellsOk);

        await page.evaluate(
            ([vals, widgets]) => {
                window.__auraShot.mockServerState(vals);
                window.__auraShot.mock(vals);
                window.__auraShot.showWidgets(widgets);
            },
            [
                vals,
                [
                    {
                        id: idA,
                        type: c.type,
                        title: c.title,
                        datapoint: c.noDp ? '' : DP,
                        layout,
                        gridPos: { x: 0, y: 0, w, h },
                        options: c.options,
                    },
                    {
                        id: idB,
                        type: c.type,
                        title: c.title,
                        datapoint: c.noDp ? '' : DP,
                        layout: 'custom',
                        gridPos: { x: w + 1, y: 0, w, h },
                        options: customOptions,
                    },
                ],
            ],
        );
        await page.waitForSelector(`.aura-widget-${idA}`, { timeout: 15000 });
        await page.waitForSelector(`.aura-widget-${idB}`, { timeout: 15000 });
        // Once more after the mount: against a live instance the subscribe answers with
        // the (missing) server state and would replace the injected value.
        await page.evaluate((vals) => window.__auraShot.mock(vals), vals);
        await page.waitForTimeout(400);

        // Where do the pieces sit, relative to the widget box?
        const boxes = await page.evaluate(
            ([idA, idB]) => {
                const measure = (id) => {
                    const root = document.querySelector(`.aura-widget-${id}`);
                    const r0 = root.getBoundingClientRect();
                    const rel = (el) => {
                        if (!el) return null;
                        const r = el.getBoundingClientRect();
                        if (!r.width && !r.height) return null;
                        return { x: r.left - r0.left, y: r.top - r0.top, w: r.width, h: r.height };
                    };
                    const title = root.querySelector('.aura-widget-title');
                    const icon = root.querySelector('svg.aura-widget-icon, img.aura-widget-icon');
                    const forecast = root.querySelector('[data-aura-weather-outlook], [data-aura-weather-stats]');
                    return {
                        title: rel(title),
                        icon: rel(icon),
                        forecast: rel(forecast),
                        w: r0.width,
                        h: r0.height,
                    };
                };
                return { a: measure(idA), b: measure(idB) };
            },
            [idA, idB],
        );
        for (const key of ['title', 'icon']) {
            const a = boxes.a[key];
            const b = boxes.b[key];
            if (!a && !b) continue;
            // A centred title spans the row in the layout but hugs its text in the grid
            // cell — then the centres match, not the left edges.
            const sameX = (p, q) => Math.abs(p.x - q.x) <= 6 || Math.abs(p.x + p.w / 2 - (q.x + q.w / 2)) <= 6;
            const ok = !!a && !!b && sameX(a, b) && Math.abs(a.y - b.y) <= 8;
            check(
                `${label}: ${key} at the same spot`,
                ok,
                a && b
                    ? `orig ${a.x.toFixed(0)},${a.y.toFixed(0)} custom ${b.x.toFixed(0)},${b.y.toFixed(0)}`
                    : 'missing',
            );
        }
        if (boxes.a.forecast || layout === 'outlook' || layout === 'stats') {
            const { forecast: a } = boxes.a;
            const { forecast: b } = boxes.b;
            check(
                `${label}: forecast block as large as in the layout`,
                !!a && !!b && ['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) <= 10),
                JSON.stringify([a, b]),
            );
        }
        if (OUT) {
            const ra = await page.locator(`.aura-widget-${idA}`).boundingBox();
            const rb = await page.locator(`.aura-widget-${idB}`).boundingBox();
            const x = Math.min(ra.x, rb.x) - 8;
            const y = Math.min(ra.y, rb.y) - 8;
            await page.screenshot({
                path: path.join(OUT, `${String(seq).padStart(2, '0')}-${label.replace(/[^a-z0-9]+/gi, '_')}.png`),
                clip: {
                    x,
                    y,
                    width: Math.max(ra.x + ra.width, rb.x + rb.width) - x + 8,
                    height: Math.max(ra.y + ra.height, rb.y + rb.height) - y + 8,
                },
            });
        }
    }
}

// ── The rebuilt controls still work ─────────────────────────────────────────
if (!ONLY || ONLY === 'controls') {
    const grids = await page.evaluate(async () => {
        const m = await import('/src-vis/utils/customGridPresets/index.ts');
        return {
            dial: m.buildCustomGridFromLayout({ type: 'thermostat', options: {} }, 'dial'),
            card: m.buildCustomGridFromLayout({ type: 'switch', options: {} }, 'card'),
            compact: m.buildCustomGridFromLayout({ type: 'switch', options: {} }, 'compact'),
        };
    });
    await page.evaluate(
        ([DP, DP_ACTUAL, g]) => {
            const v = { [DP]: 22, [DP_ACTUAL]: 20.5, 'demo.768.sw': false };
            window.__auraShot.mockServerState(v);
            window.__auraShot.mock(v);
            window.__auraShot.showWidgets([
                {
                    id: 'ct1',
                    type: 'thermostat',
                    title: 'Bad',
                    datapoint: DP,
                    layout: 'custom',
                    gridPos: { x: 0, y: 0, w: 10, h: 9 },
                    options: { actualDatapoint: DP_ACTUAL, customGrid: g.dial },
                },
                {
                    id: 'ct2',
                    type: 'switch',
                    title: 'Lampe',
                    datapoint: 'demo.768.sw',
                    layout: 'custom',
                    gridPos: { x: 11, y: 0, w: 8, h: 4 },
                    options: { customGrid: g.card },
                },
                {
                    id: 'ct3',
                    type: 'switch',
                    title: 'Lampe',
                    datapoint: 'demo.768.sw',
                    layout: 'custom',
                    gridPos: { x: 11, y: 5, w: 8, h: 2 },
                    options: { customGrid: g.compact },
                },
            ]);
        },
        [DP, DP_ACTUAL, grids],
    );
    await page.waitForSelector('.aura-widget-ct1 [data-aura-thermo-dial]', { timeout: 15000 });
    await page.waitForTimeout(300);
    const last = () => page.evaluate(() => window.__auraShot.lastWrite);
    await page.evaluate(() => window.__auraShot.writes(true));
    await page.locator('.aura-widget-ct1 [data-aura-thermo-btn="plus"]').click();
    let w = await last();
    check('custom dial: "+" writes setpoint + step', w?.id === DP && w?.val === 22.5, JSON.stringify(w));

    // Drag on the arc: press at the far left end (minimum side), release → a write.
    const svg = await page.locator('.aura-widget-ct1 [data-aura-thermo-dial]').boundingBox();
    const side = Math.min(svg.width, svg.height);
    const ox = svg.x + (svg.width - side) / 2;
    const oy = svg.y + (svg.height - side) / 2;
    // Top of the arc (angle 270° in SVG terms) = the middle of the scale.
    await page.mouse.move(ox + side * 0.5, oy + side * (22 / 200));
    await page.mouse.down();
    await page.mouse.up();
    w = await last();
    check(
        'custom dial: a tap on the arc writes the value under the pointer',
        w?.id === DP && Math.abs(w?.val - 20) <= 1,
        JSON.stringify(w),
    );

    await page.locator('.aura-widget-ct2 button.aura-widget-action').first().click();
    w = await last();
    check('switch card grid: the icon toggles', w?.id === 'demo.768.sw' && w?.val === true, JSON.stringify(w));
    await page.evaluate(() => window.__auraShot.writes(true));
    await page.locator('.aura-widget-ct3 button.aura-widget-action').first().click();
    w = await last();
    check('switch compact grid: the toggle toggles', w?.id === 'demo.768.sw' && w?.val === true, JSON.stringify(w));

    // Phase 2: shutter buttons, dimmer control, knob dial style.
    const opts2 = await page.evaluate(async () => {
        const m = await import('/src-vis/utils/customGridPresets/index.ts');
        return {
            shutter: m.customOptionsFromLayout({ type: 'shutter', options: {} }, 'default'),
            dimmer: m.customOptionsFromLayout({ type: 'dimmer', options: {} }, 'default'),
            knob: m.customOptionsFromLayout({ type: 'knob', options: {} }, 'knob-endless'),
        };
    });
    await page.evaluate((o) => {
        const v = { 'demo.768.sh': 40, 'demo.768.dim': 60, 'demo.768.knob': 30 };
        window.__auraShot.mockServerState(v);
        window.__auraShot.mock(v);
        window.__auraShot.showWidgets([
            {
                id: 'ct4',
                type: 'shutter',
                title: 'Rollladen',
                datapoint: 'demo.768.sh',
                layout: 'custom',
                gridPos: { x: 0, y: 0, w: 8, h: 7 },
                options: o.shutter,
            },
            {
                id: 'ct5',
                type: 'dimmer',
                title: 'Licht',
                datapoint: 'demo.768.dim',
                layout: 'custom',
                gridPos: { x: 9, y: 0, w: 8, h: 4 },
                options: o.dimmer,
            },
            {
                id: 'ct6',
                type: 'knob',
                title: 'Regler',
                datapoint: 'demo.768.knob',
                layout: 'custom',
                gridPos: { x: 18, y: 0, w: 6, h: 6 },
                options: o.knob,
            },
        ]);
    }, opts2);
    await page.waitForSelector('.aura-widget-ct4 button', { timeout: 15000 });
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__auraShot.writes(true));
    // Up/stop/down column: the first button opens fully.
    await page.locator('.aura-widget-ct4 .aura-widget-action button').first().click();
    w = await last();
    check('shutter grid: "up" in the button column drives', w?.id === 'demo.768.sh', JSON.stringify(w));
    await page.evaluate(() => window.__auraShot.writes(true));
    await page.locator('.aura-widget-ct5 button.aura-widget-action').first().click();
    w = await last();
    check('dimmer grid: the control switches off', w?.id === 'demo.768.dim' && w?.val === 0, JSON.stringify(w));
    check(
        'knob grid from "Endlos" draws the endless dial',
        opts2.knob.dialStyle === 'endless' &&
            (await page
                .locator(
                    '.aura-widget-ct6 svg.aura-widget-value radialGradient, .aura-widget-ct6 svg.aura-widget-value circle',
                )
                .count()) > 1,
    );
}

// ── Editor flow ──────────────────────────────────────────────────────────────
if (!ONLY || ONLY === 'editor') {
    const openEditor = async (id) => {
        await page.locator(`.aura-widget-${id}`).hover();
        await page.locator('.aura-edit-chrome button').first().click();
        await page.locator('button:text-is("Bearbeiten")').click();
        const dlg = page.locator('.aura-widget-edit-modal');
        await dlg.waitFor({ timeout: 10000 });
        return dlg;
    };
    const opts = (id) => page.evaluate((id) => window.__auraShot.widgetOptions(id), id);
    const widget = (id) => page.evaluate((id) => window.__auraShot.widgets?.().find((w) => w.id === id) ?? null, id);

    await page.evaluate(
        ([DP, DP_ACTUAL]) => {
            const v = { [DP]: 22, [DP_ACTUAL]: 20.5 };
            window.__auraShot.mockServerState(v);
            window.__auraShot.mock(v);
            window.__auraShot.showWidgets(
                [
                    {
                        id: 'ed1',
                        type: 'thermostat',
                        title: 'Heizung Bad',
                        datapoint: DP,
                        layout: 'dial',
                        gridPos: { x: 0, y: 0, w: 10, h: 8 },
                        options: { actualDatapoint: DP_ACTUAL },
                    },
                ],
                { editMode: true },
            );
            window.__auraShot.setEditMode(true);
        },
        [DP, DP_ACTUAL],
    );
    await page.waitForSelector('.aura-widget-ed1', { timeout: 15000 });
    let dlg = await openEditor('ed1');
    const customPill = dlg.locator('button:text-is("Custom")');

    await customPill.click();
    const prompt = dlg.locator('.aura-custom-start');
    check('switching to Custom asks how to start', await prompt.isVisible());
    check(
        'prompt offers the layout it came from',
        (await prompt.locator('[data-aura-custom-start="layout"]').innerText()).includes('Rundskala'),
    );
    check(
        'no grid yet → second choice is the default grid',
        (await prompt.locator('[data-aura-custom-start="blank"]').count()) === 1,
    );
    await prompt.locator('[data-aura-custom-start="cancel"]').click();
    check('cancel keeps the layout', (await opts('ed1'))?.customGrid === undefined && !(await prompt.isVisible()));

    await customPill.click();
    await prompt.locator('[data-aura-custom-start="layout"]').click();
    let o = await opts('ed1');
    check(
        '"Rundskala übernehmen" writes the dial grid',
        o?.customGrid?.cells?.some((c) => c.componentKey === 'dial'),
        JSON.stringify(o?.customGrid?.cells?.map((c) => c.componentKey ?? c.type)),
    );
    await page.waitForTimeout(300);
    check(
        'custom widget draws the round scale',
        (await page.locator('.aura-widget-ed1 [data-aura-thermo-dial]').count()) === 1,
    );

    // Back to the default layout, then Custom again: now there is a grid to keep.
    await dlg.locator('button:text-is("Standard")').click();
    await customPill.click();
    check('existing grid → "keep" is offered', (await prompt.locator('[data-aura-custom-start="keep"]').count()) === 1);
    check(
        'prompt now names the default layout',
        (await prompt.locator('[data-aura-custom-start="layout"]').innerText()).includes('Standard'),
    );
    await prompt.locator('[data-aura-custom-start="keep"]').click();
    o = await opts('ed1');
    check(
        '"keep" leaves the dial grid untouched',
        o?.customGrid?.cells?.some((c) => c.componentKey === 'dial'),
    );

    // Rebuild menu inside the custom editor.
    const rebuild = dlg.locator('select[data-aura-custom-rebuild]');
    check('custom editor offers "Aus Layout übernehmen"', (await rebuild.count()) === 1);
    await rebuild.selectOption('compact');
    o = await opts('ed1');
    check(
        'menu rebuilds the grid from "Kompakt"',
        o?.customGrid?.rows === 1 && o?.customGrid?.cells?.some((c) => c.componentKey === 'btn-plus'),
    );
    await rebuild.selectOption('__blank');
    o = await opts('ed1');
    check('menu "Standard-Raster" clears the grid', o?.customGrid === undefined);
    void widget;
}

check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
