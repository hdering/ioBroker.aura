// Weather widget, layout "Effekte": which scene a weather code gives, and what the widget draws —
// the sky per condition, a moving canvas that stands still when it should.
//
//   AURA_BASE=http://127.0.0.1:5231 node tools/tests/weather-effects.mjs [--out <dir>]
import { chromium } from 'playwright';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const argv = process.argv.slice(2);
const OUT = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });

let failed = 0;
const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// ── The mapping ──────────────────────────────────────────────────────────────
const built = await build({
    entryPoints: ['src-vis/utils/weatherScene.ts'],
    bundle: true,
    write: false,
    format: 'esm',
});
const { weatherScene } = await import(
    `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);
const KINDS = {
    clear: [0, 1],
    cloudy: [2],
    overcast: [3],
    fog: [45, 48],
    rain: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82],
    snow: [71, 73, 75, 77, 85, 86],
    thunder: [95, 96, 99],
};
for (const [kind, codes] of Object.entries(KINDS)) {
    const wrong = codes.filter((code) => weatherScene({ code }).kind !== kind);
    check(`codes ${codes.join(', ')} → ${kind}`, wrong.length === 0, wrong.join(', '));
}
check(
    'every rain code rains',
    KINDS.rain.every((code) => weatherScene({ code }).rain > 0),
);
check(
    'every snow code snows',
    KINDS.snow.every((code) => weatherScene({ code }).snow > 0),
);
check('heavy rain is more than drizzle', weatherScene({ code: 65 }).rain > weatherScene({ code: 51 }).rain);
check('no rain under a clear sky', weatherScene({ code: 0, precipitation: 3 }).rain === 0);
check('unknown code → clouds', weatherScene({ code: 42 }).kind === 'cloudy');

const allCodes = Object.values(KINDS).flat();
check(
    'bright: every day sky is light and unveiled',
    allCodes.every((code) => {
        const s = weatherScene({ code, bright: true });
        const light = s.sky.every((c) => [1, 3, 5].every((i) => parseInt(c.slice(i, i + 2), 16) >= 0x90));
        return s.bright && light && s.veil[0] === 0 && s.veil[1] === 0;
    }),
);
check(
    'bright: the night is light too, but not the same as the day',
    allCodes.every((code) => {
        const s = weatherScene({ code, night: true, bright: true });
        const light = s.sky.every((c) => [1, 3, 5].every((i) => parseInt(c.slice(i, i + 2), 16) >= 0x90));
        return light && s.sky[0] !== weatherScene({ code, bright: true }).sky[0];
    }),
);
check(
    'dark: every day sky is dark',
    allCodes.every((code) => {
        const s = weatherScene({ code, dark: true });
        return s.dark && s.sky.every((c) => parseInt(c.slice(1, 3), 16) < 0x50 && parseInt(c.slice(3, 5), 16) < 0x70);
    }),
);

// ── The widget ───────────────────────────────────────────────────────────────
let code = 0;
const NOON = Date.UTC(2026, 5, 21, 11);
const NIGHT = Date.UTC(2026, 5, 21, 23);
const answer = () => ({
    current: {
        temperature_2m: 21.5,
        relative_humidity_2m: 62,
        weather_code: code,
        wind_speed_10m: 14,
        apparent_temperature: 20.8,
        cloud_cover: 40,
        precipitation: 0.8,
        pressure_msl: 1014,
    },
    daily: {
        time: Array.from({ length: 8 }, (_, i) => `2026-06-${21 + i}`),
        weather_code: [code, 61, 80, 1, 2, 63, 71, 0],
        temperature_2m_max: [24.4, 15.2, 17.8, 21.3, 22.6, 16.9, 12.4, 19.1],
        temperature_2m_min: [13.2, 6.8, 8.1, 9.4, 10.2, 7.7, 2.3, 6.5],
        precipitation_probability_max: [10, 80, 65, 5, 0, 70, 45, 0],
        precipitation_sum: [0.2, 6.4, 3.1, 0, 0, 4.8, 2.2, 0],
    },
});
const ALERTS = {
    alerts: [
        {
            id: 1,
            headline_de: 'Amtliche WARNUNG vor STARKEM GEWITTER',
            event_de: 'Gewitter',
            description_de: 'Es treten Gewitter mit Windböen auf.',
            severity: 'moderate',
            onset: '2026-06-21T10:00:00Z',
            expires: null,
        },
    ],
};

const browser = await chromium.launch();
const errors = [];

async function open(extra = {}) {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2, ...extra });
    const json = (body) => (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body()) });
    await ctx.route(/api\.open-meteo\.com/, json(answer));
    await ctx.route(
        /brightsky/,
        json(() => ALERTS),
    );
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    // Only Date is replaced: timers and animation frames keep running.
    await page.addInitScript((noon) => {
        const Real = Date;
        window.__clock = noon;
        globalThis.Date = class extends Real {
            constructor(...a) {
                super(...(a.length ? a : [window.__clock]));
            }
            static now() {
                return window.__clock;
            }
        };
    }, NOON);
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
    return page;
}

let seq = 0;
async function show(page, { layout = 'effects', options = {}, at = NOON, w = 14, h = 10, wait = 700 } = {}) {
    const id = `wx${++seq}`;
    await page.evaluate(
        ([id, layout, options, at, w, h, lat]) => {
            window.__clock = at;
            window.__auraShot.showWidgets([
                {
                    id,
                    type: 'weather',
                    title: 'Wetter',
                    datapoint: '',
                    layout,
                    gridPos: { x: 0, y: 0, w, h },
                    // A place of its own each time: nothing comes from the forecast cache.
                    options: { latitude: lat, longitude: 11.6, locationName: 'München', forecastDays: 4, ...options },
                },
            ]);
        },
        [id, layout, options, at, w, h, 48 + seq / 1000],
    );
    await page.waitForSelector(`.aura-widget-${id} .aura-widget-row`, { timeout: 15000 });
    await page.waitForTimeout(wait);
    return page.locator(`.aura-widget-${id}`);
}
const canvasData = (card) => card.locator('canvas').evaluate((c) => c.toDataURL());
const shot = async (card, name) => {
    if (OUT) await card.screenshot({ path: path.join(OUT, `${name}.png`) });
};

const page = await open();
for (const [name, c, at] of [
    ['clear', 0, NOON],
    ['cloudy', 2, NOON],
    ['overcast', 3, NOON],
    ['fog', 45, NOON],
    ['rain', 63, NOON],
    ['snow', 75, NOON],
    ['thunder', 95, NOON],
    ['clear', 0, NIGHT],
    ['rain', 63, NIGHT],
]) {
    code = c;
    const label = `${name}${at === NIGHT ? ' at night' : ''}`;
    const card = await show(page, { at, options: { skyStyle: 'natural' } });
    const sky = card.locator('[data-aura-weather-scene]');
    check(`${label}: scene`, (await sky.getAttribute('data-aura-weather-scene')) === name);
    check(`${label}: day/night`, (await sky.getAttribute('data-night')) === String(at === NIGHT));
    const [a, b] = await Promise.all([card.boundingBox(), sky.boundingBox()]);
    check(
        `${label}: sky fills the card`,
        Math.abs(a.width - b.width) <= 4 && Math.abs(a.height - b.height) <= 4,
        `${a.width}×${a.height} / ${b.width}×${b.height}`,
    );
    const before = await canvasData(card);
    await page.waitForTimeout(250);
    check(`${label}: moves`, before !== (await canvasData(card)));
    await shot(card, label.replaceAll(' ', '-'));
}

for (const [name, c, at] of [
    ['clear', 0, NOON],
    ['cloudy', 2, NOON],
    ['overcast', 3, NOON],
    ['fog', 45, NOON],
    ['rain', 63, NOON],
    ['snow', 75, NOON],
    ['thunder', 95, NOON],
    ['rain', 63, NIGHT],
]) {
    code = c;
    const day = at === NOON;
    const label = `bright ${name}${day ? '' : ' at night'}`;
    const card = await show(page, { at, options: { skyStyle: 'bright', showWarnings: name === 'thunder' }, h: 11 });
    const sky = card.locator('[data-aura-weather-scene]');
    check(`${label}: bright by day only`, (await sky.getAttribute('data-bright')) === String(day));
    const text = await card
        .locator('.aura-widget-row')
        .evaluate((el) => getComputedStyle(el).getPropertyValue('--text-primary').trim());
    check(`${label}: ${day ? 'dark' : 'white'} text`, text === (day ? '#14263a' : '#ffffff'), text);
    await shot(card, label.replaceAll(' ', '-'));
}

// Without the option the theme decides, by day and at night – also when it switches while shown.
for (const theme of ['light', 'dark']) {
    await page.evaluate((id) => window.__auraShot.setTheme(id), theme);
    for (const [name, c, at] of [
        ['clear', 0, NOON],
        ['cloudy', 2, NOON],
        ['overcast', 3, NOON],
        ['fog', 45, NOON],
        ['rain', 63, NOON],
        ['snow', 75, NOON],
        ['thunder', 95, NOON],
        ['clear', 0, NIGHT],
        ['cloudy', 2, NIGHT],
        ['rain', 63, NIGHT],
    ]) {
        code = c;
        const label = `${theme} theme ${name}${at === NIGHT ? ' at night' : ''}`;
        const card = await show(page, { at });
        const sky = card.locator('[data-aura-weather-scene]');
        const got = [await sky.getAttribute('data-bright'), await sky.getAttribute('data-dark')].join();
        check(`${label}: sky`, got === (theme === 'light' ? 'true,false' : 'false,true'), got);
        await shot(card, label.replaceAll(' ', '-'));
    }
}
{
    code = 0;
    const card = await show(page);
    await page.evaluate(() => window.__auraShot.setTheme('light'));
    await page.waitForTimeout(400);
    check('theme switch: the sky follows', (await card.locator('[data-bright="true"]').count()) === 1);
}

code = 63;
{
    const card = await show(page, { options: { effectAnimation: false } });
    const before = await canvasData(card);
    await page.waitForTimeout(250);
    check('animation off: still', before === (await canvasData(card)));
    check('animation off: a picture is drawn', before.length > 5000);
}
{
    const card = await show(page, { layout: 'default' });
    check('default layout has no sky', (await card.locator('[data-aura-weather-scene]').count()) === 0);
}
{
    const options = await page.evaluate(async () => {
        const m = await import('/src-vis/utils/customGridPresets/index.ts');
        return {
            effects: m.customOptionsFromLayout({ type: 'weather', options: {} }, 'effects'),
            plain: m.customOptionsFromLayout({ type: 'weather', options: { showEffects: true } }, 'default'),
        };
    });
    const card = await show(page, { layout: 'custom', options: options.effects });
    check('custom grid from effects keeps the sky', (await card.locator('[data-aura-weather-scene]').count()) === 1);
    await shot(card, 'custom');
    const plain = await show(page, { layout: 'custom', options: options.plain });
    check('custom grid from default has none', (await plain.locator('[data-aura-weather-scene]').count()) === 0);
}
{
    code = 95;
    await shot(await show(page, { options: { showWarnings: true }, h: 14 }), 'warnings');
    code = 0;
    await shot(await show(page, { options: { showForecast: false }, w: 8, h: 4 }), 'small');
}
// A widget fresh from the dialog: no scrollbar, and the type follows the widget's size.
for (const layout of ['default', 'effects']) {
    code = 3;
    const measure = async (w, h, options = {}) => {
        const card = await show(page, { layout, w, h, options: { forecastDays: 5, ...options } });
        return card.locator('.aura-widget-row').evaluate((el) => ({
            over: el.scrollHeight - el.clientHeight,
            font: parseFloat(getComputedStyle(el.querySelector('.tabular-nums')).fontSize),
        }));
    };
    const [dw, dh] = await page.evaluate(async () => {
        const m = await import('/src-vis/widgetRegistry.tsx');
        const d = m.WIDGET_BY_TYPE.weather;
        return [d.defaultW, d.defaultH];
    });
    const fresh = await measure(dw, dh);
    check(`${layout} ${dw}×${dh}: no scrollbar`, fresh.over <= 0, `${fresh.over} px over`);
    check(`${layout} ${dw}×${dh}: readable`, fresh.font >= 11, `${fresh.font} px`);
    const wrapped = await measure(dw, dh, { locationName: 'Garmisch-Partenkirchen, Bayern' });
    check(`${layout}: long place name still fits`, wrapped.over <= 0, `${wrapped.over} px over`);
    const large = await measure(20, 14);
    check(`${layout}: larger widget, larger type`, large.font > fresh.font * 1.2, `${fresh.font} → ${large.font} px`);
}
{
    code = 73;
    const card = await show(page);
    const canvas = card.locator('canvas');
    check('in view: runs', (await canvas.getAttribute('data-running')) === 'true');
    await card.evaluate((el) => (el.style.display = 'none'));
    await page.waitForTimeout(200);
    check('hidden (tab in the background): stops', (await canvas.getAttribute('data-running')) === 'false');
    await card.evaluate((el) => (el.style.display = ''));
    await page.waitForTimeout(200);
    check('shown again: runs again', (await canvas.getAttribute('data-running')) === 'true');
}
{
    const still = await open({ reducedMotion: 'reduce' });
    const card = await show(still);
    check('reduced motion: stands still', (await card.locator('canvas').getAttribute('data-running')) === 'false');
}
// The option in the edit dialog: usable with effects, greyed out without them.
for (const layout of ['effects', 'default']) {
    code = 63;
    const dialog = await open();
    await dialog.evaluate(() => window.__auraShot.unfoldSections());
    const card = await show(dialog, { layout });
    const id = `wx${seq}`;
    await dialog.evaluate(() => window.__auraShot.setEditMode(true));
    await dialog.waitForTimeout(600);
    const edited = dialog.locator(`.aura-widget-${id}`);
    await edited.hover();
    await dialog.locator('.aura-edit-chrome button').first().click();
    await dialog.locator('button:text-is("Bearbeiten")').click();
    const select = dialog.locator('.aura-widget-edit-modal [data-aura-weather-select="skyStyle"]');
    await select.waitFor({ state: 'attached', timeout: 10000 });
    const usable = await select.evaluate(
        (el) => !el.closest('fieldset[disabled], [inert]') && !el.matches(':disabled'),
    );
    check(
        `dialog, ${layout}: sky ${layout === 'effects' ? 'usable' : 'greyed out'}`,
        usable === (layout === 'effects'),
    );
    if (layout === 'effects') {
        const stored = () => dialog.evaluate((id) => window.__auraShot.widgetOptions(id)?.skyStyle, id);
        await select.selectOption('bright');
        await dialog.waitForTimeout(500);
        check('dialog: „Bright“ is stored', (await stored()) === 'bright');
        check('dialog: the sky follows', (await card.locator('[data-bright="true"]').count()) > 0);
        if (OUT) await dialog.screenshot({ path: path.join(OUT, 'dialog.png') });
        await select.selectOption('natural');
        await dialog.waitForTimeout(500);
        check('dialog: „Natural“ is stored', (await stored()) === 'natural');
        await select.selectOption('auto');
        await dialog.waitForTimeout(500);
        check('dialog: „Like the theme“ stores nothing', (await stored()) === undefined);
    }
    await dialog.context().close();
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
