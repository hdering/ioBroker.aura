// Language of web components and of Aura's own widgets: a component translates into
// socket.systemLang, and that has to be the language of Aura's frontend, not the one
// of system.config (ioBroker on French, Aura on English showed German/French texts).
// A language switch hands the element a new socket. The Adapter-Status widget follows
// the frontend language too (it was German only).
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/web-component-language-ui.mjs
//
// The component is served by the browser itself (page.route): no adapter, no ioBroker.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

// shows the language of the socket it got
const moduleJs = `
class AuraLangDemo extends HTMLElement {
    #socket = null;
    set socket(v) { this.#socket = v; this.textContent = 'lang:' + (v && v.systemLang); }
    get socket() { return this.#socket; }
    set settings(v) {}
}
customElements.get('aura-lang-demo') || customElements.define('aura-lang-demo', AuraLangDemo);
`;
const manifest = {
    manifestVersion: 1,
    tag: 'aura-lang-demo',
    name: { en: 'Language demo', de: 'Sprach-Demo' },
    module: 'aura-lang-demo.js',
    size: { width: 220, height: 140 },
    settings: { type: 'panel', items: {} },
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.route('**/adapter/aura-demo/webcomponents/**', (route) => {
    const url = new URL(route.request().url()).pathname;
    if (url.endsWith('.json')) {
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(manifest) });
    }
    return route.fulfill({ contentType: 'text/javascript', body: moduleJs });
});
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
await page.evaluate(() => {
    const shot = window.__auraShot;
    shot.setFrontend({ language: 'en' });
    shot.mockObject({ 'system.config': { _id: 'system.config', type: 'config', common: { language: 'fr' } } });
    shot.mockObjectView({
        instance: [
            {
                id: 'system.adapter.aura-demo.0',
                value: {
                    _id: 'system.adapter.aura-demo.0',
                    common: { version: '1.0.0', webComponents: ['webcomponents/aura-lang-demo.json'] },
                },
            },
        ],
    });
    shot.showWidgets([
        {
            id: 'wc-lang',
            type: 'webcomponent',
            title: 'Demo',
            datapoint: '',
            gridPos: { x: 0, y: 0, w: 6, h: 6 },
            options: { wcTag: 'aura-lang-demo', wcAdapter: 'aura-demo' },
        },
        { id: 'as', type: 'adapterstatus', title: '', datapoint: '', gridPos: { x: 6, y: 0, w: 6, h: 8 }, options: {} },
    ]);
});
const el = page.locator('aura-lang-demo');
await el.waitFor({ timeout: 15000 });
await page.waitForFunction(() => document.querySelector('aura-lang-demo')?.textContent?.startsWith('lang:'), null, {
    timeout: 10000,
});
eq('system on fr, frontend on en: systemLang is en', await el.textContent(), 'lang:en');

const statusCard = page.locator('[data-aura-widget="as"]').first();
const statusText = async () => (await statusCard.textContent()) ?? '';
let text = await statusText();
check('Adapter status in English: title', text.includes('Adapter status'), text.slice(0, 120));
check('Adapter status in English: filter', text.includes('All') && !text.includes('Alle'), text.slice(0, 120));

await page.evaluate(() => window.__auraShot.setFrontend({ language: 'de' }));
await page
    .waitForFunction(() => document.querySelector('aura-lang-demo')?.textContent === 'lang:de', null, {
        timeout: 10000,
    })
    .catch(() => {});
eq('switched to de: the element gets a socket in de', await el.textContent(), 'lang:de');
await page.waitForTimeout(300);
text = await statusText();
check('Adapter status follows to German', text.includes('Adapter-Status') && text.includes('Alle'), text.slice(0, 120));

eq('no page errors', errors, []);

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
