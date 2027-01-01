// „Tab ausfüllen“ für iFrame, Bild, Diashow (#865) und HTML (#1050).
//
// Laufzeit: Ein Widget mit fillTab liegt als Overlay über dem ganzen Tab, nicht
// im Raster — seine Kachel ist so groß wie der Tab-Bereich.
// Editor: Der Schalter steht bei allen drei Typen unter „Optik“, ist im Tab mit
// nur diesem Widget bedienbar, mit weiteren Widgets gesperrt.
// Rand (#1119): Mit fillTabMargin lässt das Overlay den Rand eines Raster-Tabs frei,
// fillTabMarginPx setzt ihn in px; das Feld zeigt den Standard, Zurücksetzen erst nach Änderung.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --port 5199
//   AURA_BASE=http://localhost:5199 node tools/tests/fill-tab.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const SVG = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#2a6"/></svg>',
)}`;
const widget = (id, type, options = {}) => ({
    id,
    type,
    title: id,
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 4, h: 3 },
    options,
});
const TYPES = [
    { type: 'iframe', options: { iframeUrl: 'about:blank' } },
    { type: 'image', options: { imageUrl: SVG } },
    { type: 'slideshow', options: { folder: '/nirgends' } },
    { type: 'html', options: { htmlContent: '<b>Hallo</b>' } },
];

const LAYOUT = {
    id: 'l-ft',
    name: 'FillTab',
    slug: 'ft',
    activeSectionId: 'sec-ft',
    sections: [
        {
            id: 'sec-ft',
            name: 'FT',
            slug: 'ft',
            activeTabId: 't-iframe',
            tabs: [
                ...TYPES.map(({ type, options }) => ({
                    id: `t-${type}`,
                    name: type,
                    slug: type,
                    widgets: [widget(`w-${type}`, type, { ...options, fillTab: true })],
                })),
                {
                    id: 't-margin-px',
                    name: 'margin px',
                    slug: 'margin-px',
                    widgets: [
                        widget('w-margin-px', 'html', {
                            htmlContent: '<b>Rand</b>',
                            fillTab: true,
                            fillTabMargin: true,
                            fillTabMarginPx: 30,
                        }),
                    ],
                },
                {
                    id: 't-margin',
                    name: 'margin',
                    slug: 'margin',
                    widgets: [
                        widget('w-margin', 'html', { htmlContent: '<b>Rand</b>', fillTab: true, fillTabMargin: true }),
                    ],
                },
                ...TYPES.map(({ type, options }) => ({
                    id: `t-${type}-shared`,
                    name: `${type} shared`,
                    slug: `${type}-shared`,
                    widgets: [widget(`w-${type}-shared`, type, options), widget(`w-${type}-info`, 'value')],
                })),
            ],
        },
    ],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
await page.evaluate((layout) => window.__auraShot.seed({ layouts: [layout] }), LAYOUT);

const goto = async (slug) => {
    await page.evaluate((s) => {
        window.location.hash = `#/view/ft/s/ft/tab/${s}`;
    }, slug);
    await page.waitForTimeout(500);
};

// Runtime: the tile covers its overlay, and the overlay is far bigger than a 4×3 grid tile.
for (const { type } of TYPES) {
    await goto(type);
    const box = await page.evaluate((id) => {
        const el = document.querySelector(`.aura-widget-${id}`);
        if (!el || !el.offsetParent) return null;
        const overlay = el.closest('.absolute.inset-0');
        const r = el.getBoundingClientRect();
        const o = overlay?.getBoundingClientRect();
        return {
            w: r.width,
            h: r.height,
            ow: o?.width ?? 0,
            oh: o?.height ?? 0,
            inGrid: !!el.closest('.react-grid-item'),
        };
    }, `w-${type}`);
    check(
        `${type}: Kachel füllt den Tab`,
        !!box &&
            !box.inGrid &&
            box.ow > 900 &&
            box.oh > 500 &&
            Math.abs(box.w - box.ow) < 2 &&
            Math.abs(box.h - box.oh) < 2,
        JSON.stringify(box),
    );
}

// Margin (#1119): the tile keeps the grid tab's 16 px edge on every side, the overlay does not shrink.
{
    await goto('margin');
    const m = await page.evaluate(() => {
        const el = document.querySelector('.aura-widget-w-margin');
        const overlay = el?.closest('[data-aura-fill-tab-overlay]');
        if (!el || !overlay) return null;
        const r = el.getBoundingClientRect();
        const o = overlay.getBoundingClientRect();
        return { l: r.left - o.left, t: r.top - o.top, r: o.right - r.right, b: o.bottom - r.bottom, ow: o.width };
    });
    check(
        'Rand: 16 px Abstand rundum',
        !!m && m.ow > 900 && [m.l, m.t, m.r, m.b].every((v) => Math.abs(v - 16) < 1.5),
        JSON.stringify(m),
    );
    await goto('margin-px');
    const px = await page.evaluate(() => {
        const el = document.querySelector('.aura-widget-w-margin-px');
        const o = el?.closest('[data-aura-fill-tab-overlay]')?.getBoundingClientRect();
        return o ? [el.getBoundingClientRect().left - o.left, o.bottom - el.getBoundingClientRect().bottom] : null;
    });
    check('Rand in px: 30 px', !!px && px.every((v) => Math.abs(v - 30) < 1.5), JSON.stringify(px));
    await goto('html');
    const none = await page.evaluate(() => {
        const el = document.querySelector('.aura-widget-w-html');
        const o = el?.closest('[data-aura-fill-tab-overlay]')?.getBoundingClientRect();
        return o ? el.getBoundingClientRect().left - o.left : null;
    });
    check('ohne Rand: randlos', none !== null && Math.abs(none) < 1, String(none));
}

// Editor: toggle present under „Optik“, enabled alone, disabled next to another widget.
await page.evaluate(() => window.__auraShot.setEditMode(true));
const toggleState = async (id) => {
    const tile = page.locator(`.aura-widget-${id}`).first();
    await tile.hover();
    await tile.locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten"):visible').first().click();
    const modal = page.getByText(`(${id})`, { exact: true });
    await modal.waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__auraShot.unfoldSections());
    await page.waitForTimeout(300);
    const btn = page.locator('[data-aura-fill-tab] button').first();
    const state = (await btn.count())
        ? {
              disabled: await btn.isDisabled(),
              section: await btn.evaluate((el) => el.closest('details')?.querySelector('summary')?.innerText.trim()),
              btn,
          }
        : null;
    if (!state && process.env.DEBUG)
        console.log(
            await page.evaluate(
                () =>
                    [...document.querySelectorAll('summary')].map((s) => s.innerText).join('|') +
                    ' / ' +
                    document.querySelectorAll('[data-aura-fill-tab]').length,
            ),
        );
    return { state, modal };
};
const closeModal = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
};

for (const { type } of TYPES) {
    await goto(`${type}-shared`);
    const shared = await toggleState(`w-${type}-shared`);
    check(
        `${type}: Schalter gesperrt neben anderem Widget`,
        shared.state?.disabled === true,
        JSON.stringify(shared.state && { disabled: shared.state.disabled }),
    );
    await closeModal();

    await goto(type);
    const alone = await toggleState(`w-${type}`);
    check(`${type}: Schalter bedienbar als einziges Widget`, alone.state?.disabled === false);
    check(`${type}: Schalter unter Optik`, /^optik$/i.test(alone.state?.section ?? ''), alone.state?.section);
    if (alone.state) {
        await alone.state.btn.click();
        await page.waitForTimeout(200);
        const opts = await page.evaluate((id) => window.__auraShot.widgetOptions(id), `w-${type}`);
        check(`${type}: Ausschalten entfernt fillTab`, !opts?.fillTab, JSON.stringify(opts?.fillTab));
        // Switching fillTab moves the widget between overlay and grid — the dialog
        // remounts, so it is opened anew for each step.
        await closeModal();
        const marginBtn = page.locator('[data-aura-fill-tab-margin] button').first();
        const off = await toggleState(`w-${type}`);
        check(`${type}: Rand-Schalter gesperrt ohne fillTab`, await marginBtn.isDisabled());
        await off.state.btn.click();
        await page.waitForTimeout(300);
        await closeModal();
        await toggleState(`w-${type}`);
        await marginBtn.click();
        await page.waitForTimeout(200);
        const opts2 = await page.evaluate((id) => window.__auraShot.widgetOptions(id), `w-${type}`);
        check(
            `${type}: Rand-Schalter setzt fillTabMargin`,
            opts2?.fillTab === true && opts2?.fillTabMargin === true,
            JSON.stringify(opts2),
        );
        const pxInput = page.locator('[data-aura-fill-tab-margin-px] input').first();
        const reset = page.locator('[data-aura-fill-tab-margin-reset]').first();
        check(`${type}: Feld zeigt Standard 16`, (await pxInput.inputValue()) === '16', await pxInput.inputValue());
        check(`${type}: Zurücksetzen verborgen bei Standard`, !(await reset.isVisible()));
        await pxInput.fill('24');
        await page.waitForTimeout(200);
        const opts3 = await page.evaluate((id) => window.__auraShot.widgetOptions(id), `w-${type}`);
        check(`${type}: Feld setzt fillTabMarginPx`, opts3?.fillTabMarginPx === 24, JSON.stringify(opts3));
        check(`${type}: Zurücksetzen sichtbar nach Änderung`, await reset.isVisible());
        await reset.click();
        await page.waitForTimeout(200);
        const opts4 = await page.evaluate((id) => window.__auraShot.widgetOptions(id), `w-${type}`);
        check(
            `${type}: Zurücksetzen entfernt fillTabMarginPx`,
            opts4?.fillTabMarginPx === undefined && (await pxInput.inputValue()) === '16',
            JSON.stringify(opts4),
        );
    }
    await closeModal();
}

check('keine Seitenfehler', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} ok`);
process.exit(failed.length ? 1 : 0);
