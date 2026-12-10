// "Jeder Tab fuellt die Breite" (#1095): im Fluid-Raster mit Entwurfsbreite Auto gilt
// ohne die Option die rechteste Kante ALLER Tabs des Bereichs als 100 % - ein schmalerer
// Tab laesst rechts anteilig Platz. Mit fluidPerTab fuellt jeder Tab fuer sich.
//
//   npm run dev            (oder AURA_BASE setzen)
//   node tools/tests/grid-fluid-per-tab.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const widget = (id, x, y, w, h) => ({
    id,
    type: 'value',
    title: `Widget ${id}`,
    datapoint: 'demo.t1',
    gridPos: { x, y, w, h },
    options: {},
});

// Tab "breit" belegt 48 Spalten, Tab "schmal" nur 40.
const layoutWith = (activeTabId) => ({
    id: 'L',
    name: 'L',
    slug: 'l',
    activeSectionId: 'S',
    settings: { gridRowHeight: 20, gridSnapX: 20, gridGap: 10 },
    sections: [
        {
            id: 'S',
            name: 'S',
            slug: 's',
            activeTabId,
            tabs: [
                {
                    id: 'wide',
                    name: 'breit',
                    slug: 'breit',
                    widgets: [widget('A', 0, 0, 24, 4), widget('B', 24, 0, 24, 4)],
                },
                {
                    id: 'narrow',
                    name: 'schmal',
                    slug: 'schmal',
                    widgets: [widget('D', 0, 0, 20, 4), widget('E', 20, 0, 20, 4)],
                },
            ],
        },
    ],
});

const browser = await chromium.launch();

async function measure(settings, activeTabId, width = 1920) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await page.evaluate(
        ([settings, layout]) => {
            window.__auraShot.mock({ 'demo.t1': 21.5 });
            window.__auraShot.mockServerState({ 'demo.t1': 21.5 });
            window.__auraShot.setFrontend({
                mobileBreakpoint: 600,
                tabletBreakpoint: 0,
                guidelinesEnabled: false,
                gridWidthMode: 'fluid',
                fluidDesignWidth: 0,
                fluidMinScale: 0.6,
                fluidMaxScale: 0,
                gridHeightMode: 'fixed',
                fluidPerTab: false,
                ...settings,
            });
            window.__auraShot.seed({ layouts: [layout], activeLayoutId: 'L' });
        },
        [settings, layoutWith(activeTabId)],
    );
    // The frontend shows the tab from the URL, not the store's active one.
    await page.evaluate(
        (slug) => (window.location.hash = `#/view/l/s/s/tab/${slug}`),
        activeTabId === 'wide' ? 'breit' : 'schmal',
    );
    const last = activeTabId === 'wide' ? 'B' : 'E';
    await page.waitForSelector(`[data-aura-widget="${last}"]`, { state: 'visible', timeout: 10000 });
    await page.waitForTimeout(400);
    const g = await page.evaluate((last) => {
        const el = document.querySelector(`[data-aura-widget="${last}"]`);
        const scroller = el.closest('.aura-scroll');
        const sb = scroller.getBoundingClientRect();
        const cs = getComputedStyle(scroller);
        return {
            right: el.getBoundingClientRect().right,
            contentRight: sb.left + scroller.clientWidth - parseFloat(cs.paddingRight),
            overflowX: scroller.scrollWidth - scroller.clientWidth,
        };
    }, last);
    await ctx.close();
    return { ...g, pageErrors };
}

const gap = (g) => Math.round(g.contentRight - g.right);

// Bezug: der breiteste Tab ohne Option fuellt schon bisher - sein rechter Rand ist das Ziel.
const target = gap(await measure({}, 'wide'));
console.log(`  Bezug: breitester Tab, Luecke ${target} px`);
// Ohne Option: der schmale Tab laesst rechts Platz (~ 8/48 der Breite).
{
    const g = await measure({}, 'narrow');
    check('Bereich: schmaler Tab laesst rechts Platz', gap(g) - target > 150, `Luecke ${gap(g)} px`);
    check('Bereich: keine Seitenfehler', g.pageErrors.length === 0, g.pageErrors.join(' | '));
}
// Mit Option: beide Tabs enden am rechten Rand.
for (const tab of ['narrow', 'wide']) {
    const g = await measure({ fluidPerTab: true }, tab);
    check(`Je Tab: ${tab} endet am rechten Rand`, Math.abs(gap(g) - target) <= 1, `Luecke ${gap(g)} px`);
    check(`Je Tab: ${tab} ohne Ueberlauf`, g.overflowX <= 0, `${g.overflowX}px`);
    check(`Je Tab: ${tab} keine Seitenfehler`, g.pageErrors.length === 0, g.pageErrors.join(' | '));
}
// Feste Entwurfsbreite schlaegt die Option: 1920 px Entwurf auf 1920 px Fenster -> Platz bleibt.
{
    const g = await measure({ fluidPerTab: true, fluidDesignWidth: 1920 }, 'narrow');
    check('Feste Entwurfsbreite: Option wirkt nicht', gap(g) > 150, `Luecke ${gap(g)} px`);
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} ok`);
process.exit(failed.length ? 1 : 0);
