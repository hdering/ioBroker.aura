// "Raster fuellt den Bildschirm" je Tab (#1147): gridFill am Tab schlaegt die
// Raster-Einstellungen des Bereichs - true fuellt Breite und Hoehe, false bleibt fest.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --port 5199 --host 127.0.0.1
//   AURA_BASE=http://127.0.0.1:5199 node tools/tests/tab-grid-fill.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://127.0.0.1:5199';
const GRID = { gridRowHeight: 20, gridSnapX: 20, gridGap: 10 };

let failed = 0;
let total = 0;
const check = (name, ok, detail = '') => {
    total++;
    if (!ok) failed++;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const widget = (id, x, y, w, h) => ({
    id,
    type: 'value',
    title: id,
    datapoint: 'demo.t1',
    gridPos: { x, y, w, h },
    options: {},
});
// Das Beispiel aus dem Issue: 2/3 + 1/3 nebeneinander, darunter eins ueber die ganze Breite.
const full = [widget('A', 0, 0, 20, 8), widget('B', 20, 0, 10, 8), widget('C', 0, 8, 30, 8)];
const small = [widget('D', 0, 0, 6, 4), widget('E', 6, 0, 6, 4)];

const browser = await chromium.launch();

async function open({ settings = {}, tabs, active, editMode = false, viewport = { width: 1920, height: 1000 } }) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await page.evaluate(
        ([settings, tabs, active, grid, editMode]) => {
            window.__auraShot.mock({ 'demo.t1': 21.5 });
            window.__auraShot.mockServerState({ 'demo.t1': 21.5 });
            window.__auraShot.setFrontend({
                mobileBreakpoint: 600,
                tabletBreakpoint: 0,
                guidelinesEnabled: false,
                guidelinesWidth: 1280,
                guidelinesHeight: 800,
                gridWidthMode: 'fixed',
                gridHeightMode: 'fixed',
                fluidDesignWidth: 0,
                fluidMinScale: 0.6,
                fluidMaxScale: 0,
                fluidPerTab: false,
                ...settings,
            });
            window.__auraShot.seed({
                layouts: [
                    {
                        id: 'L',
                        name: 'L',
                        slug: 'l',
                        activeSectionId: 'S',
                        settings: grid,
                        sections: [{ id: 'S', name: 'S', slug: 's', activeTabId: active, tabs }],
                    },
                ],
                activeLayoutId: 'L',
            });
            if (editMode) window.__auraShot.setEditMode?.(true);
            window.location.hash = `#/view/l/s/s/tab/${active}`;
        },
        [settings, tabs, active, GRID, editMode],
    );
    return { page, ctx, errors };
}

async function measure(opts, ids) {
    const { page, ctx, errors } = await open(opts);
    await page.waitForSelector(`[data-aura-widget="${ids[0]}"]:visible`, { state: 'visible', timeout: 15000 });
    await page.waitForTimeout(600);
    const g = await page.evaluate((ids) => {
        // A linked tab and its original may both be mounted - only the shown copy counts.
        const shown = (id) =>
            [...document.querySelectorAll(`[data-aura-widget="${id}"]`)].find((el) => el.getClientRects().length > 0);
        const boxes = ids.map((id) => {
            const r = shown(id).closest('.react-grid-item').getBoundingClientRect();
            return { w: r.width, h: r.height, right: r.right, bottom: r.bottom };
        });
        const sc = shown(ids[0]).closest('.aura-scroll');
        const sb = sc.getBoundingClientRect();
        const cs = getComputedStyle(sc);
        return {
            boxes,
            mode: sc.getAttribute('data-aura-grid-mode'),
            gapX: sb.left + sc.clientWidth - parseFloat(cs.paddingRight) - Math.max(...boxes.map((b) => b.right)),
            gapY: sb.top + sc.clientHeight - parseFloat(cs.paddingBottom) - Math.max(...boxes.map((b) => b.bottom)),
            overX: sc.scrollWidth - sc.clientWidth,
            overY: sc.scrollHeight - sc.clientHeight,
        };
    }, ids);
    await ctx.close();
    return { ...g, errors };
}

const tabsWith = (fillFull, fillSmall) => [
    { id: 'full', name: 'full', slug: 'full', widgets: full, gridFill: fillFull },
    { id: 'small', name: 'small', slug: 'small', widgets: small, gridFill: fillSmall },
];
const px = (n, cell) => n * cell + (n - 1) * GRID.gridGap;
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
const FILL = { gridWidthMode: 'fluid', gridHeightMode: 'fill' };

const fills = (name, g) => {
    // Like every fluid grid it may use the scrollbar reserve (10 px) inside the padding.
    check(`${name}: bis zum rechten Rand`, g.gapX <= 2 && g.gapX >= -12, `${g.gapX.toFixed(1)} px`);
    check(`${name}: bis zum unteren Rand`, near(g.gapY, 0), `${g.gapY.toFixed(1)} px`);
    check(`${name}: nichts scrollt`, g.overX <= 0 && g.overY <= 0, `${g.overX}/${g.overY}`);
    check(`${name}: keine Seitenfehler`, g.errors.length === 0, g.errors.join(' | '));
};

// Fester Bereich, nur ein Tab fuellt.
{
    const g = await measure({ tabs: tabsWith(true), active: 'full' }, ['A', 'B', 'C']);
    fills('An im festen Bereich', g);
    check('An: Verhaeltnis 2:1 bleibt', near(g.boxes[0].w / g.boxes[1].w, 2, 0.05), `${g.boxes[0].w}/${g.boxes[1].w}`);
    const s = await measure({ tabs: tabsWith(true), active: 'small' }, ['D', 'E']);
    check('Nachbar-Tab bleibt fest', s.mode === 'fixed' && near(s.boxes[0].h, px(4, 20)), `${s.mode} ${s.boxes[0].h}`);
}
// "Hoechstens strecken auf" des Bereichs gilt fuer den Tab nicht.
fills(
    'An trotz Streckgrenze',
    await measure({ settings: { ...FILL, fluidMaxScale: 1.1 }, tabs: tabsWith(true), active: 'full' }, ['A', 'B', 'C']),
);
// Feste Entwurfsbreite des Bereichs ebenso wenig.
fills(
    'An trotz Entwurfsbreite',
    await measure({ settings: { ...FILL, fluidDesignWidth: 1600 }, tabs: tabsWith(true), active: 'full' }, [
        'A',
        'B',
        'C',
    ]),
);
// Fuellender Bereich: Aus haelt den Tab fest, ohne Angabe fuellt er weiter.
{
    const off = await measure({ settings: FILL, tabs: tabsWith(undefined, false), active: 'small' }, ['D', 'E']);
    check('Aus im fuellenden Bereich: fest', off.mode === 'fixed', off.mode);
    check(
        'Aus: Design-Groesse',
        near(off.boxes[0].h, px(4, 20)) && near(off.boxes[0].w, px(6, 20), 8),
        `${off.boxes[0].w}x${off.boxes[0].h}`,
    );
    const inherit = await measure({ settings: FILL, tabs: tabsWith(undefined, false), active: 'full' }, [
        'A',
        'B',
        'C',
    ]);
    fills('Wie Bereich', inherit);
}
// Ein verknuepfter Tab uebernimmt die Angabe des Originals.
{
    const link = { id: 'ln', name: 'ln', slug: 'ln', widgets: [], link: { sectionId: 'S', tabId: 'full' } };
    fills('Verknuepfter Tab', await measure({ tabs: [...tabsWith(true), link], active: 'ln' }, ['A', 'B', 'C']));
    const own = await measure({ tabs: [...tabsWith(true), { ...link, gridFill: false }], active: 'ln' }, ['A']);
    check('Verknuepfter Tab mit eigenem Aus', own.mode === 'fixed', own.mode);
}
// Mobile: der Spaltenfluss bleibt.
{
    const { page, ctx } = await open({
        tabs: tabsWith(true),
        active: 'full',
        viewport: { width: 420, height: 800 },
    });
    await page.waitForSelector('[data-aura-widget="A"]', { state: 'visible', timeout: 15000 });
    check('Mobile: kein Raster', (await page.locator('.react-grid-item').count()) === 0);
    await ctx.close();
}

// Editor: Auswahl in den Tab-Einstellungen, Vorschau-Schalter folgt dem Tab.
{
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
    const page = await ctx.newPage();
    await page.addInitScript(() =>
        localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
    );
    await page.goto(`${BASE}/?shot=1#/admin/editor`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await page.evaluate(
        ([tabs, grid]) => {
            window.__auraShot.setFrontend({ gridWidthMode: 'fixed', editorFluidPreview: false });
            window.__auraShot.seed({
                layouts: [
                    {
                        id: 'L',
                        name: 'L',
                        slug: 'l',
                        activeSectionId: 'S',
                        settings: grid,
                        sections: [{ id: 'S', name: 'S', slug: 's', activeTabId: 'full', tabs }],
                    },
                ],
                activeLayoutId: 'L',
            });
        },
        [tabsWith(), GRID],
    );
    const preview = page.locator('[data-aura-fluid-preview-toggle]');
    await preview.waitFor({ timeout: 15000 });
    check('Editor: Vorschau im festen Bereich gesperrt', await preview.isDisabled());
    await page.locator('.aura-tab-manage-row', { hasText: 'full' }).locator('button').nth(1).click();
    const select = page.locator('[data-aura-tab-grid-fill]');
    await select.waitFor({ timeout: 5000 });
    check('Editor: Vorgabe "Wie Bereich"', (await select.inputValue()) === '');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await select.selectOption('on');
    check('Editor: Vorschau mit "An" frei', await preview.isEnabled());
    await select.selectOption('');
    check('Editor: zurueck auf "Wie Bereich"', await preview.isDisabled());
    await ctx.close();
}

await browser.close();
console.log(`\n${total - failed}/${total} ok`);
process.exit(failed ? 1 : 0);
