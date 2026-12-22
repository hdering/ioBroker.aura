// Das eCharts-Preset-Widget verwirft seinen Rahmen, solange sein Tab oder Bereich
// verborgen ist, und lädt ihn beim Zurückkehren frisch — dieselbe Regel wie beim
// iFrame-Widget (#65). Besuchte Tabs bleiben versteckt gemountet; ohne diese Regel
// lief die Diagrammseite (zrender, requestAnimationFrame) auf jedem besuchten Tab
// weiter. Mit „Aufrechterhalten“ bleibt der Rahmen wie bisher geladen.
//
//   npm run dev            (oder AURA_BASE setzen)
//   node tools/tests/echarts-preset-keepalive.mjs
//
// Die Diagrammseite kommt von einem lokalen Server (baseUrl), der seine Abrufe zählt.
import { chromium } from 'playwright';
import http from 'node:http';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const hits = {};
const server = http.createServer((req, res) => {
    const preset = new URL(req.url, 'http://x').searchParams.get('preset') ?? req.url;
    hits[preset] = (hits[preset] ?? 0) + 1;
    res.writeHead(200, { 'content-type': 'text/html' }).end(
        '<!doctype html><body style="background:#123">chart</body>',
    );
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const chart = (id, preset, extra = {}) => ({
    id,
    type: 'echartsPreset',
    title: id,
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 10, h: 8 },
    options: { presetId: preset, baseUrl: ORIGIN, ...extra },
});

const LAYOUT = {
    id: 'l-ec',
    name: 'eCharts',
    slug: 'ec',
    activeSectionId: 'sec-ec',
    sections: [
        {
            id: 'sec-ec',
            name: 'EC',
            slug: 'ec',
            activeTabId: 't-plain',
            tabs: [
                { id: 't-plain', name: 'Plain', slug: 'plain', widgets: [chart('w-plain', 'echarts.0.plain')] },
                {
                    id: 't-kept',
                    name: 'Kept',
                    slug: 'kept',
                    widgets: [chart('w-kept', 'echarts.0.kept', { keepAlive: true })],
                },
                {
                    id: 't-other',
                    name: 'Other',
                    slug: 'other',
                    widgets: [
                        {
                            id: 'w-info',
                            type: 'info',
                            title: 'Info',
                            datapoint: '',
                            gridPos: { x: 0, y: 0, w: 10, h: 4 },
                            options: {},
                        },
                    ],
                },
            ],
        },
        {
            id: 'sec-two',
            name: 'Two',
            slug: 'two',
            activeTabId: 't-two',
            tabs: [
                {
                    id: 't-two',
                    name: 'Two',
                    slug: 'two',
                    widgets: [
                        {
                            id: 'w-two',
                            type: 'info',
                            title: 'Two',
                            datapoint: '',
                            gridPos: { x: 0, y: 0, w: 10, h: 4 },
                            options: {},
                        },
                    ],
                },
            ],
        },
    ],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate((layout) => window.__auraShot.seed({ layouts: [layout] }), LAYOUT);

const goto = async (slug, sec = 'ec') => {
    await page.evaluate(
        ([s, b]) => {
            window.location.hash = `#/view/ec/s/${b}/tab/${s}`;
        },
        [slug, sec],
    );
    await page.waitForTimeout(400);
};
const sel = (preset) => `iframe[src*="preset=${encodeURIComponent(preset)}"]`;
const frames = (preset) => page.evaluate((s) => document.querySelectorAll(s).length, sel(preset));
const shown = (preset) =>
    page.evaluate((s) => {
        const f = document.querySelector(s);
        return !!f && f.getClientRects().length > 0;
    }, sel(preset));
const tag = (preset) =>
    page.evaluate((s) => {
        const f = document.querySelector(s);
        if (f) f.__auraTag = 'kept';
        return !!f;
    }, sel(preset));
const tagged = (preset) => page.evaluate((s) => document.querySelector(s)?.__auraTag === 'kept', sel(preset));

// ── Ohne „Aufrechterhalten“ (Vorgabe): verwerfen und frisch laden ────────────
await goto('plain');
check('das Diagramm lädt', (await shown('echarts.0.plain')) && hits['echarts.0.plain'] === 1);
await goto('other');
check('auf einem anderen Tab ist sein Rahmen aus dem DOM', (await frames('echarts.0.plain')) === 0);
await goto('plain');
check(
    'zurück auf dem Tab lädt es frisch',
    (await shown('echarts.0.plain')) && hits['echarts.0.plain'] === 2,
    `${hits['echarts.0.plain']} Abrufe`,
);
await goto('two', 'two');
check('in einem anderen Bereich ist sein Rahmen aus dem DOM', (await frames('echarts.0.plain')) === 0);
await goto('plain');
check(
    'zurück im Bereich lädt es frisch',
    (await shown('echarts.0.plain')) && hits['echarts.0.plain'] === 3,
    `${hits['echarts.0.plain']} Abrufe`,
);

// ── Mit „Aufrechterhalten“: derselbe Rahmen, kein neuer Abruf ────────────────
await goto('kept');
check('das aufrechterhaltene Diagramm lädt', (await tag('echarts.0.kept')) && hits['echarts.0.kept'] === 1);
for (let i = 0; i < 3; i++) {
    await goto('other');
    await goto('two', 'two');
    await goto('kept');
}
check('derselbe Rahmen nach Tab- und Bereichswechseln', await tagged('echarts.0.kept'));
check('kein weiterer Abruf', hits['echarts.0.kept'] === 1, `${hits['echarts.0.kept']} Abrufe`);
await goto('other');
check(
    'auf einem anderen Tab verborgen, nicht verworfen',
    (await frames('echarts.0.kept')) === 1 && !(await shown('echarts.0.kept')),
);

check('keine Seitenfehler', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
server.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exit(1);
