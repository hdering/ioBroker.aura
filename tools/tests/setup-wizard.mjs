// Start assistant (first setup) — walks the steps of "Erste Schritte" and hands
// over to the page assistant.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/setup-wizard.mjs
//
// Runs through the screenshot harness (`?shot=1`), no datapoint is touched. The
// harness suppresses the automatic offer (it would cover every docs shot); the
// test opens it with `setupWizard` in the query, the way a fresh install sees it.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

/** The seeded state of a fresh installation: one layout, one empty tab. */
const LAYOUT = {
    id: 'l-start',
    name: 'Standard',
    slug: 'default',
    activeSectionId: 'sec',
    sections: [
        {
            id: 'sec',
            name: 'Standard',
            slug: 'default',
            activeTabId: 'tab',
            tabs: [{ id: 'tab', name: 'Tab', slug: 'tab', widgets: [] }],
        },
    ],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

async function boot(query) {
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
        localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 }));
        localStorage.removeItem('aura-admin-prefs');
        localStorage.removeItem('aura-config');
        localStorage.removeItem('aura-theme');
        localStorage.removeItem('aura-dashboard');
    });
    await page.goto(`${BASE}/?shot=1${query}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await page.evaluate((layout) => {
        window.__auraShot.seed({ layouts: [layout] });
        window.__auraShot.mockObjectView({
            instance: [{ id: 'system.adapter.aura.0', value: { native: { mcpEnabled: false, mcpMode: 'read' } } }],
        });
        window.location.hash = '#/admin';
    }, LAYOUT);
}

const wizard = page.locator('[data-aura-setup-wizard]');
const frontend = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('aura-config') ?? '{}')?.state?.frontend ?? {});

try {
    // ── 1. Screenshot mode without the flag: no automatic offer ─────────────
    await boot('');
    await page.locator('[data-aura-start-card]').waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(1500);
    eq('the screenshot harness does not get the assistant on its own', await wizard.count(), 0);

    // ── 2. Opened from the overview card ────────────────────────────────────
    await page.locator('[data-aura-action="open-setup-wizard"]').click();
    await wizard.waitFor({ state: 'visible', timeout: 5000 });
    check('the card button opens the assistant', await wizard.isVisible());
    eq('six steps', await page.locator('[data-aura-setup-step]').count(), 6);

    // Language switches the assistant's own text before anything is applied.
    await page.locator('[data-aura-setup-lang="en"]').click();
    check('picking English translates the assistant', await wizard.getByText('Welcome to Aura').isVisible());
    eq('but the config keeps its language until "Apply"', (await frontend()).language ?? 'de', 'de');
    await page.locator('[data-aura-setup-lang="de"]').click();
    await page.locator('[data-aura-setup-next]').click();

    // Device: mixed → tablet columns preselected, size from the preset.
    await page.locator('[data-aura-setup-device="mixed"]').click();
    eq(
        'device "Handy und Tablets" takes its first size',
        await page.locator('[data-aura-setup-width]').inputValue(),
        '1280',
    );
    await page.locator('[data-aura-setup-width]').fill('1340');
    await page.locator('[data-aura-setup-height]').fill('800');
    await page.locator('[data-aura-setup-next]').click();

    const columns = page.locator('[data-aura-setup-grid="columns"]');
    check(
        'the grid step preselects columns for mixed devices',
        (await columns.getAttribute('style')).includes('var(--accent)'),
    );
    await page.locator('[data-aura-setup-mobile-cols="2"]').click();
    await page.locator('[data-aura-setup-next]').click();

    // Look: automatic brightness → two theme rows; font "Groß".
    await page.locator('[data-aura-setup-brightness="browser"]').click();
    check('automatic light/dark offers a light row', await wizard.getByText('Design bei hell').isVisible());
    await page.locator('[data-aura-setup-theme="md3-light"]').click();
    await page.locator('[data-aura-setup-theme="catppuccin-mocha"]').click();
    await page.locator('[data-aura-setup-font="1.3"]').click();
    check('the preview shows sample tiles', (await page.locator('[data-aura-setup-preview]').count()) === 2);
    await page.locator('[data-aura-setup-next]').click();

    // Layout name — default follows the device until typed.
    eq(
        'the layout name is suggested from the device',
        await page.locator('[data-aura-setup-layout-name]').inputValue(),
        'Zuhause',
    );
    await page.locator('[data-aura-setup-layout-name]').fill('Wohnzimmer');
    await page.locator('[data-aura-setup-next]').click();

    const summary = await page.locator('[data-aura-setup-summary]').innerText();
    check('the summary lists the size', summary.includes('1340 × 800'), summary);
    check('and the layout', summary.includes('Wohnzimmer'), summary);
    eq('nothing is applied before the last click', (await frontend()).guidelinesWidth ?? 1280, 1280);

    await page.locator('[data-aura-setup-apply]').click();
    await wizard.waitFor({ state: 'detached', timeout: 5000 });
    const fe = await frontend();
    eq('guidelines take the size', [fe.guidelinesWidth, fe.guidelinesHeight], [1340, 800]);
    eq(
        'frontend readout and lines are switched off',
        [fe.guidelinesShowInFrontend, fe.guidelinesShowResolution],
        [false, false],
    );
    eq('grid settings applied', [fe.tabletBreakpoint, fe.tabletCols, fe.mobileCols], [1280, 2, 2]);
    eq('font scale applied', fe.fontScale, 1.3);
    eq('the assistant is marked done', fe.setupWizardDone, true);
    const th = await page.evaluate(() => JSON.parse(localStorage.getItem('aura-theme') ?? '{}')?.state ?? {});
    eq(
        'brightness follows the browser with the picked themes',
        [th.brightnessSource, th.browserLightThemeId, th.browserDarkThemeId],
        ['browser', 'md3-light', 'catppuccin-mocha'],
    );
    const layout = await page.evaluate(
        () => JSON.parse(localStorage.getItem('aura-dashboard') ?? '{}')?.state?.layouts?.[0],
    );
    eq('the first layout is renamed', [layout?.name, layout?.slug], ['Wohnzimmer', 'wohnzimmer']);
    eq(
        'auto-save is on',
        await page.evaluate(() => JSON.parse(localStorage.getItem('aura-admin-prefs') ?? '{}')?.state?.autoSave),
        true,
    );

    await page.locator('[data-aura-recipe-assist]').waitFor({ state: 'visible', timeout: 20000 });
    check('it ends in the page assistant', await page.locator('[data-aura-recipe-assist]').isVisible());
    check('on the editor route', page.url().includes('#/admin/editor?assist=1'), page.url());

    // ── 3. Automatic offer on a fresh install; Skip marks it done ───────────
    await boot('&setupWizard=1');
    // The harness has no real config load; its seed stands in for it.
    const auto = await wizard
        .waitFor({ state: 'visible', timeout: 20000 })
        .then(() => true)
        .catch(() => false);
    check('a fresh installation gets the assistant', auto);
    if (auto) {
        await page.locator('[data-aura-setup-skip]').click();
        await wizard.waitFor({ state: 'detached', timeout: 5000 });
        eq('skipping marks it done', (await frontend()).setupWizardDone, true);
        eq('and changes nothing else', (await frontend()).guidelinesWidth ?? 1280, 1280);
    }
} catch (e) {
    check('test run', false, e.stack ?? String(e));
} finally {
    eq('no page errors', pageErrors, []);
    await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
