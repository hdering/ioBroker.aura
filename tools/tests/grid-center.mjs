// Raster zentrieren (#1104): mit gridCenter steht ein Raster, das schmaler als das Fenster
// ist, mittig statt links — auf dem festen Raster und auf dem gedeckelten fluid-Raster.
// Ein schmaleres Fenster scrollt wie bisher, der Editor bleibt links ausgerichtet.
//
//   npm run dev            (oder AURA_BASE setzen)
//   node tools/tests/grid-center.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const browser = await chromium.launch();

/** 48 Spalten (48 · 30 + 10 = 1450 px bei snapX 20 / Abstand 10). */
const WIDGETS = [
    { id: 'A', x: 0, y: 0, w: 24, h: 4 },
    { id: 'B', x: 24, y: 0, w: 24, h: 4 },
];
const DESIGN_PX = 48 * 30 + 10;
const HALF = 24 * 20 + 23 * 10;

const widgetDefs = () =>
    WIDGETS.map((w) => ({
        id: w.id,
        type: 'value',
        title: `Widget ${w.id}`,
        datapoint: 'demo.t1',
        gridPos: { x: w.x, y: w.y, w: w.w, h: w.h },
        options: {},
    }));

async function show(width, settings, editMode = false) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, ignoreHTTPSErrors: true });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await page.evaluate(
        ([settings, widgets, editMode]) => {
            window.__auraShot.mock({ 'demo.t1': 21.5 });
            window.__auraShot.mockServerState({ 'demo.t1': 21.5 });
            window.__auraShot.setFrontend({
                gridSnapX: 20,
                gridGap: 10,
                mobileBreakpoint: 600,
                mobileCols: 1,
                tabletBreakpoint: 0,
                guidelinesEnabled: false,
                gridWidthMode: 'fixed',
                fluidDesignWidth: 0,
                fluidMinScale: 0.6,
                fluidMaxScale: 0,
                gridHeightMode: 'fixed',
                gridCenter: false,
                ...settings,
            });
            window.__auraShot.showWidgets(widgets, { editMode });
        },
        [settings, widgetDefs(), editMode],
    );
    await page.waitForSelector('[data-aura-widget="A"]', { timeout: 10000 });
    await page.waitForTimeout(400);
    const g = await page.evaluate(() => {
        const grid = document.querySelector('.react-grid-layout');
        const scroller = grid?.closest('.aura-scroll');
        // Content box of the scroller, gutter and padding excluded: a full-width probe child.
        const probe = document.createElement('div');
        scroller.prepend(probe);
        const pb = probe.getBoundingClientRect();
        probe.remove();
        const a = document.querySelector('[data-aura-widget="A"]').getBoundingClientRect();
        const b = document.querySelector('[data-aura-widget="B"]').getBoundingClientRect();
        const contentLeft = pb.left;
        const contentRight = pb.right;
        return {
            leftGap: a.left - contentLeft,
            rightGap: contentRight - b.right,
            aWidth: a.width,
            overflowX: scroller.scrollWidth - scroller.clientWidth,
        };
    });
    await ctx.close();
    return { ...g, pageErrors };
}

const approx = (a, b, tol = 2) => Math.abs(a - b) <= tol;
const fmt = (g) => `links ${g.leftGap.toFixed(1)}, rechts ${g.rightGap.toFixed(1)}`;

// ── aus (Standard): links ausgerichtet wie bisher ──
{
    const g = await show(2560, {});
    check('aus 2560: Raster beginnt links', approx(g.leftGap, 0, 2), fmt(g));
    check('aus 2560: rechts bleibt Platz', g.rightGap > 800, fmt(g));
}

// ── an, festes Raster, breites Fenster: gleiche Raender ──
{
    const g = await show(2560, { gridCenter: true });
    check('fest 2560: gleiche Raender', approx(g.leftGap, g.rightGap, 2) && g.leftGap > 400, fmt(g));
    check('fest 2560: Haelfte in Entwurfsbreite', approx(g.aWidth, HALF, 2), `${g.aWidth}`);
    check('fest 2560: kein Ueberlauf', g.overflowX <= 0, `${g.overflowX}`);
    check('fest 2560: keine Seitenfehler', g.pageErrors.length === 0, g.pageErrors.join(' | '));
}

// ── an, schmales Fenster: beginnt links, scrollt ──
{
    const g = await show(1100, { gridCenter: true });
    check('fest 1100: beginnt links', approx(g.leftGap, 0, 2), fmt(g));
    check('fest 1100: waagerechter Ueberlauf', g.overflowX > 0, `${g.overflowX}`);
}

// ── an, fluid mit Deckel: gestreckt bis zum Deckel, dann mittig ──
{
    const g = await show(2560, { gridCenter: true, gridWidthMode: 'fluid', fluidMaxScale: 1.2 });
    check('fluid 120 % 2560: gleiche Raender', approx(g.leftGap, g.rightGap, 2) && g.leftGap > 200, fmt(g));
}

// ── an, fluid ohne Deckel: fuellt wie bisher ──
{
    const g = await show(2560, { gridCenter: true, gridWidthMode: 'fluid' });
    check('fluid 2560: fuellt die Breite', approx(g.leftGap, 0, 2) && approx(g.rightGap, 0, 2), fmt(g));
}

// ── Editor: bleibt links ──
{
    const g = await show(2560, { gridCenter: true }, true);
    check('Editor 2560: bleibt links', approx(g.leftGap, 0, 2), fmt(g));
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\ngrid-center: ${results.length - failed.length}/${results.length} passed (Entwurf ${DESIGN_PX} px)\n`);
process.exit(failed.length ? 1 : 0);
