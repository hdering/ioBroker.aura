// Regression cover for issue #1048 — light/dark per layout without detours.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/theme-brightness-scope.mjs
//
// A: the Hell/Dunkel tabs of the variable editor are always offered.
// B: a layout can carry its own light/dark design pair, also while the theme
//    follows the browser (layout designs used to be ignored then).
// D: a layout can keep its own source (#1063), e.g. stay dark while the rest switches.
// C: one setting says what switches brightness (fixed / datapoint / browser);
//    "fixed" ignores the mode datapoint and hides the header sun/moon button.
//
// Runs fully offline: every request to the ioBroker backend is aborted.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const SETTLE_MS = 3000;

const BG = {
    dark: 'rgb(17, 24, 39)',
    light: 'rgb(249, 250, 251)',
    amoled: 'rgb(0, 0, 0)',
    'catppuccin-latte': 'rgb(239, 241, 245)',
    'catppuccin-mocha': 'rgb(30, 30, 46)',
};

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const dashboard = (layoutSettings) =>
    JSON.stringify({
        state: {
            layouts: [
                {
                    id: 'layout-default',
                    name: 'Tablet',
                    slug: 'default',
                    ...(layoutSettings ? { settings: layoutSettings } : {}),
                    sections: [
                        {
                            id: 'section-1',
                            name: 'Home',
                            slug: 'home',
                            tabs: [{ id: 'tab-1', name: 'Dashboard', slug: 'dashboard', widgets: [] }],
                            activeTabId: 'tab-1',
                        },
                    ],
                    activeSectionId: 'section-1',
                },
            ],
            activeLayoutId: 'layout-default',
            editMode: false,
        },
        version: 0,
    });

const browser = await chromium.launch();

async function openPage({
    path = '/view/default',
    themeId = 'light',
    mode = null,
    layout,
    follow,
    source,
    prefersDark,
}) {
    const ctx = await browser.newContext({
        viewport: { width: 1200, height: 800 },
        colorScheme: prefersDark ? 'dark' : 'light',
    });
    await ctx.route('**/*', (route) => {
        const url = route.request().url();
        const backend = /socket\.io|[?&]sid=|\/proxy/.test(url);
        return url.startsWith(BASE) && !backend ? route.continue() : route.abort();
    });
    const page = await ctx.newPage();
    const theme = {
        themeId,
        customVars: {},
        customVarsLight: {},
        customVarsDark: {},
        userThemes: [],
        followBrowser: !!follow,
        browserDarkThemeId: 'dark',
        browserLightThemeId: 'light',
    };
    // Without `source` the seed is a config from before #1048.
    if (source) theme.brightnessSource = source;
    await page.addInitScript(
        ([dash, th, cachedMode]) => {
            if (sessionStorage.getItem('seeded')) return;
            sessionStorage.setItem('seeded', '1');
            // The admin is behind a session flag — same bypass the screenshots use.
            localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 }));
            localStorage.setItem('aura-dashboard', dash);
            localStorage.setItem('aura-theme', th);
            if (cachedMode) localStorage.setItem('aura-theme-mode', cachedMode);
            else localStorage.removeItem('aura-theme-mode');
        },
        [dashboard(layout), JSON.stringify({ state: theme, version: 0 }), mode],
    );
    await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
    await page.waitForTimeout(SETTLE_MS);
    return { ctx, page };
}

const frontendBg = (page) =>
    page.evaluate(() => getComputedStyle(document.querySelector('[data-aura-app="frontend"]')).backgroundColor);

async function render(opts) {
    const { ctx, page } = await openPage(opts);
    const bg = await frontendBg(page);
    const toggle = await page.locator('[data-aura-brightness-toggle]').count();
    await ctx.close();
    return { bg, toggle };
}

const pair = { themeIdLight: 'catppuccin-latte', themeIdDark: 'catppuccin-mocha' };

// ── B: layout pair ───────────────────────────────────────────────────────────
{
    const r = await render({ layout: pair, mode: 'dark' });
    check('dark mode: the layout dark half paints', r.bg === BG['catppuccin-mocha'], r.bg);
}
{
    const r = await render({ layout: pair, mode: 'light' });
    check('light mode: the layout light half paints', r.bg === BG['catppuccin-latte'], r.bg);
}
{
    const r = await render({ layout: pair });
    check('no brightness asked: the global design paints', r.bg === BG.light, r.bg);
}
{
    const r = await render({ layout: pair, follow: true, prefersDark: true });
    check('browser decides: the layout dark half paints', r.bg === BG['catppuccin-mocha'], r.bg);
}
{
    const r = await render({ layout: { themeId: 'amoled' }, follow: true, prefersDark: true });
    check('browser decides: a layout design of the right polarity is no longer ignored', r.bg === BG.amoled, r.bg);
}
{
    const r = await render({ layout: { themeId: 'amoled' }, follow: true, prefersDark: false });
    check('browser decides: wrong polarity falls back to the global pair', r.bg === BG.light, r.bg);
}

// ── C: brightness source ─────────────────────────────────────────────────────
{
    const r = await render({ themeId: 'light', mode: 'dark', source: 'fixed' });
    check('fixed: the mode datapoint is ignored', r.bg === BG.light, r.bg);
    check('fixed: no sun/moon button in the header', r.toggle === 0, String(r.toggle));
}
{
    const r = await render({ themeId: 'light', mode: 'dark', source: 'datapoint' });
    check('datapoint: the mode applies', r.bg === BG.dark, r.bg);
    check('datapoint: sun/moon button shown', r.toggle === 1, String(r.toggle));
}
{
    const r = await render({ themeId: 'light', mode: 'dark' });
    check('old config without a source keeps the datapoint working', r.bg === BG.dark, r.bg);
}

// ── D: own source per layout (#1063) ─────────────────────────────────────────
{
    const r = await render({
        themeId: 'light',
        mode: 'light',
        source: 'datapoint',
        layout: { brightnessSource: 'fixed', themeId: 'dark' },
    });
    check('layout fixed: stays dark while the datapoint says light', r.bg === BG.dark, r.bg);
    check('layout fixed: no sun/moon button in that layout', r.toggle === 0, String(r.toggle));
}
{
    const r = await render({
        themeId: 'dark',
        mode: 'light',
        follow: true,
        source: 'browser',
        prefersDark: false,
        layout: { brightnessSource: 'fixed', themeId: 'dark' },
    });
    check('layout fixed: stays dark while the browser asks for light', r.bg === BG.dark, r.bg);
}
{
    const r = await render({
        themeId: 'light',
        mode: 'dark',
        source: 'fixed',
        layout: { brightnessSource: 'datapoint' },
    });
    check('layout datapoint under a fixed global: the mode applies', r.bg === BG.dark, r.bg);
    check('layout datapoint under a fixed global: sun/moon button shown', r.toggle === 1, String(r.toggle));
}
{
    const { ctx, page } = await openPage({ path: '/#/admin/design?ctx=layout-default&tab=theme' });
    const card = page.locator('[data-aura-scope-brightness-source]');
    await card.waitFor({ state: 'visible', timeout: 30000 });
    const inherited = await card.getAttribute('data-aura-scope-brightness-source');
    check('layout card shows the inherited source', inherited === 'datapoint', String(inherited));
    await card.locator('[data-aura-scope-brightness-option="fixed"]').click();
    await page.waitForTimeout(400);
    const settings = await page.evaluate(
        () => JSON.parse(localStorage.getItem('aura-dashboard')).state.layouts[0].settings ?? {},
    );
    const global = await page.evaluate(() => JSON.parse(localStorage.getItem('aura-theme')).state);
    check(
        'picking "fixed" on a layout writes only the layout setting',
        settings.brightnessSource === 'fixed' && global.brightnessSource !== 'fixed',
        JSON.stringify({ layout: settings.brightnessSource, global: global.brightnessSource }),
    );
    await ctx.close();
}

// ── Admin ────────────────────────────────────────────────────────────────────
const sourceShown = async (opts) => {
    const { ctx, page } = await openPage({ ...opts, path: '/#/admin/design?ctx=global&tab=sync' });
    const card = page.locator('[data-aura-brightness-source]');
    await card.waitFor({ state: 'visible', timeout: 30000 });
    const v = await card.getAttribute('data-aura-brightness-source');
    return { ctx, page, v };
};
{
    const { ctx, v } = await sourceShown({ follow: true });
    check('old followBrowser config shows source "browser"', v === 'browser', String(v));
    await ctx.close();
}
{
    const { ctx, page, v } = await sourceShown({});
    check('old config without followBrowser shows source "datapoint"', v === 'datapoint', String(v));
    await page.locator('[data-aura-brightness-source-option="fixed"]').click();
    await page.waitForTimeout(300);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('aura-theme')).state);
    check(
        'picking "fixed" stores the source and clears followBrowser',
        saved.brightnessSource === 'fixed' && saved.followBrowser === false,
        JSON.stringify({ s: saved.brightnessSource, f: saved.followBrowser }),
    );
    await ctx.close();
}

// A: tabs always there; B: the layout grid writes a half.
{
    const { ctx, page } = await openPage({ path: '/#/admin/design?ctx=layout-default&tab=theme' });
    const vars = page.locator('[data-aura-theme-vars]');
    await vars.waitFor({ state: 'visible', timeout: 30000 });
    const tabs = await vars.locator('[data-aura-brightness]').count();
    check('variable editor offers Gemeinsam/Hell/Dunkel without a second brightness', tabs === 3, String(tabs));

    const presets = page.locator('[data-aura-theme-presets]');
    await presets.locator('[data-aura-brightness="dark"]').click();
    const offered = await presets
        .locator('[data-aura-theme-preset]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-aura-theme-preset')));
    check(
        'dark half offers only dark designs',
        !offered.includes('light') && offered.includes('amoled'),
        offered.join(','),
    );
    await presets.locator('[data-aura-theme-preset="amoled"]').click();
    await page.waitForTimeout(400);
    const settings = await page.evaluate(
        () => JSON.parse(localStorage.getItem('aura-dashboard')).state.layouts[0].settings ?? {},
    );
    check(
        'picking on the dark tab writes the layout themeIdDark only',
        settings.themeIdDark === 'amoled' && settings.themeId === undefined,
        JSON.stringify(settings),
    );
    await ctx.close();
}

// A fixed source still offers the halves in the preset grid (they apply once
// the source switches) — the tabs used to vanish there.
{
    const { ctx, page } = await openPage({ path: '/#/admin/design?ctx=layout-default&tab=theme', source: 'fixed' });
    const presets = page.locator('[data-aura-theme-presets]');
    await presets.waitFor({ state: 'visible', timeout: 30000 });
    const tabs = await presets.locator('[data-aura-brightness]').count();
    check('fixed source: preset grid still offers Gemeinsam/Hell/Dunkel', tabs === 3, String(tabs));
    await ctx.close();
}

// Variables tuned for a layout can be kept as an own theme — "My themes" is a
// global tab and only ever saw the global sets.
{
    const { ctx, page } = await openPage({
        path: '/#/admin/design?ctx=layout-default&tab=theme',
        layout: { themeId: 'amoled', customVars: { '--accent': '#ff0000' } },
    });
    const vars = page.locator('[data-aura-theme-vars]');
    await vars.waitFor({ state: 'visible', timeout: 30000 });
    await vars.locator('[data-aura-brightness="base"]').click();
    await vars.locator('[data-aura-save-vars-theme]').click();
    await page.waitForTimeout(400);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('aura-theme')).state.userThemes ?? []);
    const th = saved[0];
    check(
        'layout variables saved as own theme on the layout design',
        saved.length === 1 && th.baseId === 'amoled' && th.dark === true && th.vars['--accent'] === '#ff0000',
        JSON.stringify(th && { baseId: th.baseId, dark: th.dark, accent: th.vars['--accent'] }),
    );
    await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
