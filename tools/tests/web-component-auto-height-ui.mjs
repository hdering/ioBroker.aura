// "Höhe automatisch an Inhalt anpassen" for the webcomponent widget (#1061,
// ioBroker/web-components#8): a component whose manifest declares size.autoHeight
// gets `autoHeight = true` from Aura, shows itself in its natural height, and the grid
// item follows it when it expands and collapses. A component without the declaration
// keeps its stored height, and the editor greys the option out with the reason.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/web-component-auto-height-ui.mjs
//
// The components are served by the browser itself (page.route): no adapter, no ioBroker.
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

// Rows of 40 px; with autoHeight its natural height, else it fills the box (size containment).
const moduleJs = (tag) => `
class Demo extends HTMLElement {
    #auto = false;
    rows = 2;
    set autoHeight(v) { this.autoSets = (this.autoSets || 0) + 1; this.#auto = !!v; this.render(); }
    get autoHeight() { return this.#auto; }
    connectedCallback() { this.render(); }
    render() {
        this.style.containerType = this.#auto ? 'inline-size' : 'size';
        if (!this.#auto) this.style.height = '100%';
        this.innerHTML = '';
        for (let i = 0; i < this.rows; i++) {
            const r = document.createElement('div');
            r.style.height = '40px';
            r.textContent = 'row ' + i;
            this.appendChild(r);
        }
    }
}
customElements.get('${tag}') || customElements.define('${tag}', Demo);
`;
const manifest = (tag, autoHeight) => ({
    manifestVersion: 1,
    tag,
    name: { en: tag, de: tag },
    module: `${tag}.js`,
    size: { width: 220, height: 140, ...(autoHeight ? { autoHeight: true } : {}) },
    settings: { type: 'panel', items: {} },
});

const browser = await chromium.launch();

async function openPage(tag, declared, options) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/adapter/aura-demo/webcomponents/**', (route) => {
        const url = new URL(route.request().url()).pathname;
        if (url.endsWith('.json')) {
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify(manifest(tag, declared)) });
        }
        return route.fulfill({ contentType: 'text/javascript', body: moduleJs(tag) });
    });
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
    await page.evaluate(
        ({ tag, options }) => {
            const shot = window.__auraShot;
            shot.mockObject({ 'system.config': { _id: 'system.config', type: 'config', common: { language: 'de' } } });
            shot.mockObjectView({
                instance: [
                    {
                        id: 'system.adapter.aura-demo.0',
                        value: {
                            _id: 'system.adapter.aura-demo.0',
                            common: { version: '1.0.0', webComponents: [`webcomponents/${tag}.json`] },
                        },
                    },
                ],
            });
            shot.showWidgets([
                {
                    id: 'wc-auto',
                    type: 'webcomponent',
                    title: 'Demo',
                    datapoint: '',
                    gridPos: { x: 0, y: 0, w: 6, h: 3 },
                    options: { wcTag: tag, wcAdapter: 'aura-demo', ...options },
                },
                {
                    id: 'below',
                    type: 'value',
                    title: 'Darunter',
                    datapoint: '',
                    gridPos: { x: 0, y: 3, w: 6, h: 2 },
                    options: {},
                },
            ]);
        },
        { tag, options },
    );
    await page.locator(tag).waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    return { ctx, page, errors };
}

const boxH = (page, id) =>
    page
        .locator(`[data-aura-widget="${id}"]`)
        .first()
        .evaluate((el) => Math.round(el.getBoundingClientRect().height));
const boxTop = (page, id) =>
    page
        .locator(`[data-aura-widget="${id}"]`)
        .first()
        .evaluate((el) => Math.round(el.getBoundingClientRect().top));
const setRows = (page, tag, n) =>
    page.evaluate(
        ({ tag, n }) => {
            const el = document.querySelector(tag);
            el.rows = n;
            el.render();
        },
        { tag, n },
    );

// ── declared: grows and shrinks with the content ─────────────────────────────
{
    const tag = 'aura-auto-demo';
    const { ctx, page, errors } = await openPage(tag, true, { autoHeight: true });
    eq('declared: element got autoHeight', await page.evaluate((t) => document.querySelector(t).autoHeight, tag), true);
    const h2 = await boxH(page, 'wc-auto');
    const below2 = await boxTop(page, 'below');
    await setRows(page, tag, 10);
    await page.waitForTimeout(500);
    const h10 = await boxH(page, 'wc-auto');
    const below10 = await boxTop(page, 'below');
    check('declared: expanding grows the tile', h10 >= h2 + 8 * 40 - 20, `${h2} -> ${h10}`);
    check('declared: the widget below moves down', below10 > below2 + 250, `${below2} -> ${below10}`);
    const elH = await page.evaluate((t) => Math.round(document.querySelector(t).getBoundingClientRect().height), tag);
    check('declared: all rows visible, no inner scrolling', h10 >= elH, `tile ${h10}, element ${elH}`);
    await setRows(page, tag, 1);
    await page.waitForTimeout(500);
    const h1 = await boxH(page, 'wc-auto');
    check('declared: collapsing shrinks the tile', h1 < h2, `${h2} -> ${h1}`);

    // iob-resize: the reported height wins over the measurement
    await page.evaluate(
        (t) =>
            document
                .querySelector(t)
                .dispatchEvent(
                    new CustomEvent('iob-resize', { detail: { height: 300 }, bubbles: true, composed: true }),
                ),
        tag,
    );
    await page.waitForTimeout(500);
    eq(
        'declared: iob-resize sets the element height',
        await page.evaluate((t) => Math.round(document.querySelector(t).getBoundingClientRect().height), tag),
        300,
    );
    check('declared: and the tile follows', (await boxH(page, 'wc-auto')) >= 300, String(await boxH(page, 'wc-auto')));
    eq('declared: no page errors', errors, []);
    await ctx.close();
}

// ── declared, option off: fills its box as before, gets no autoHeight ───────
{
    const tag = 'aura-auto-off-demo';
    const { ctx, page } = await openPage(tag, true, {});
    eq('off: autoHeight never set', await page.evaluate((t) => document.querySelector(t).autoSets ?? 0, tag), 0);
    const h = await boxH(page, 'wc-auto');
    await setRows(page, tag, 10);
    await page.waitForTimeout(400);
    eq('off: tile keeps its height', await boxH(page, 'wc-auto'), h);
    await ctx.close();
}

// ── not declared: the option does nothing and is greyed out in the editor ────
{
    const tag = 'aura-noauto-demo';
    const { ctx, page, errors } = await openPage(tag, false, { autoHeight: true });
    eq('undeclared: autoHeight never set', await page.evaluate((t) => document.querySelector(t).autoSets ?? 0, tag), 0);
    const h = await boxH(page, 'wc-auto');
    await setRows(page, tag, 10);
    await page.waitForTimeout(400);
    eq('undeclared: tile keeps its stored height', await boxH(page, 'wc-auto'), h);

    await page.evaluate(() => {
        window.__auraShot.unfoldSections();
        window.__auraShot.setEditMode(true);
    });
    await page.locator('[data-aura-widget="wc-auto"]').first().locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    const dlg = page.locator('.aura-widget-edit-modal');
    const opt = dlg.locator('[data-auto-height-option]');
    await opt.waitFor({ state: 'attached', timeout: 10000 });
    const text = await dlg.textContent();
    check('undeclared: editor names the reason', (text ?? '').includes('size.autoHeight'), '');
    eq('undeclared: no page errors', errors, []);
    await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} ok`);
process.exit(failed.length ? 1 : 0);
