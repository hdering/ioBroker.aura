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
// The adapter's access protection (step „Anmeldung“): "PIN only", a web
// instance without login; a mode switch is recorded and answered.
await ctx.addInitScript(() => {
    window.__modeCalls = [];
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input.url;
        const send = (obj) =>
            Promise.resolve(
                new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } }),
            );
        if (url.endsWith('/api/aura/access/admin'))
            return send({
                principals: { users: [], groups: [] },
                settings: {},
                mode: 'pin',
                login: { user: 'admin', admin: true },
                web: { instance: 'web.0', found: true, auth: false, port: 8082, secure: false },
            });
        if (url.endsWith('/api/aura/admin/status'))
            return send({ configured: true, mode: window.__modeCalls.at(-1) ?? 'pin', passwordLogin: true });
        if (url.endsWith('/api/aura/access/mode')) {
            const mode = JSON.parse(init?.body ?? '{}').mode;
            window.__modeCalls.push(mode);
            return send({ ok: true, mode });
        }
        return realFetch(input, init);
    };
});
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
    eq('seven steps', await page.locator('[data-aura-setup-step]').count(), 7);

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

    // Login: the current mode is preselected, the way in is spelled out.
    await page.locator('[data-aura-setup-login]').waitFor({ state: 'visible', timeout: 5000 });
    check(
        'the login step starts on the current mode',
        (await page.locator('[data-aura-setup-access="pin"]').getAttribute('style')).includes('var(--accent)'),
    );
    check(
        '"PIN only" explains the admin PIN',
        (await page.locator('[data-aura-setup-login-how="pin"]').innerText()).includes('Admin-PIN'),
    );
    await page.locator('[data-aura-setup-access="both"]').click();
    const how = await page.locator('[data-aura-setup-login-how="both"]').innerText();
    check('"Both" names the address of the web instance', how.includes(':8082/aura/'), how);
    check(
        'and warns that the web instance asks for no login',
        (await page.locator('[data-aura-setup-web="missing"]').innerText()).includes('„web.0“'),
    );
    eq('nothing is switched before "Übernehmen"', await page.evaluate(() => window.__modeCalls), []);
    await page.locator('[data-aura-setup-next]').click();

    const summary = await page.locator('[data-aura-setup-summary]').innerText();
    check('the summary lists the size', summary.includes('1340 × 800'), summary);
    check('and the layout', summary.includes('Wohnzimmer'), summary);
    check('and the login', summary.includes('Beides'), summary);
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
    eq('the protection is switched to "Both"', await page.evaluate(() => window.__modeCalls), ['both']);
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

    // ── 4. Detailed path: every design step, drawn preview, applied ─────────
    const shots = new URL('./out/setup-wizard/', import.meta.url);
    const { mkdirSync } = await import('node:fs');
    mkdirSync(shots, { recursive: true });
    const scrolling = [];
    const shot = async (name) => {
        // Every step has to fit the dialog: a scrollbar hides settings below the fold.
        const over = await page.evaluate(() => {
            const el = document.querySelector('[data-aura-setup-wizard] .aura-scroll');
            return el ? el.scrollHeight - el.clientHeight : 0;
        });
        if (over > 1) {
            scrolling.push(`${name} (+${over}px)`);
        }
        await page.screenshot({ path: new URL(`${name}.png`, shots).pathname.replace(/^\/(\w:)/, '$1') });
    };
    await boot('');
    // Two sections, so the section menu has something to show in the frontend afterwards.
    await page.evaluate((layout) => {
        const second = { ...layout.sections[0], id: 'sec2', name: 'Garten', slug: 'garten' };
        window.__auraShot.seed({ layouts: [{ ...layout, sections: [layout.sections[0], second] }] });
    }, LAYOUT);
    await page.locator('[data-aura-action="open-setup-wizard"]').click();
    await wizard.waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-aura-setup-path-choice="full"]').click();
    eq('the detailed path has fourteen steps', await page.locator('[data-aura-setup-step]').count(), 14);
    await shot('01-welcome');
    const next = () => page.locator('[data-aura-setup-next]').click();
    await next();
    await page.locator('[data-aura-setup-device="wall"]').click();
    await next();
    // Raster
    check('the grid is explained with a drawing', await page.locator('[data-aura-setup-raster]').isVisible());
    check('next to a drawn dashboard', await page.locator('[data-aura-setup-preview]').isVisible());
    await page.locator('[data-aura-setup-number="gap"]').fill('16');
    check(
        'the drawing follows the value at once',
        (await page.locator('[data-aura-setup-raster]').textContent()).includes('16'),
    );
    await shot('02-raster');
    await next();
    // Width
    await page.locator('[data-aura-setup-width-mode="fluid"]').click();
    await page.locator('[data-aura-setup-height-mode="scale"]').click();
    check('the width step draws two screens', await page.locator('[data-aura-setup-width-diagram]').isVisible());
    await shot('03-width');
    await next();
    // Tablet & phone
    await page.locator('[data-aura-setup-grid="columns"]').click();
    check('the device drawing is shown', await page.locator('[data-aura-setup-devices]').isVisible());
    await shot('04-grid');
    await next();
    // Look
    await page.locator('[data-aura-setup-controls="1.3"]').click();
    await shot('05-look');
    await next();
    // Header
    await page.locator('[data-aura-setup-check="clock"]').check();
    await page.locator('[data-aura-setup-header-title]').fill('Zuhause');
    await shot('06-header');
    await next();
    // Section menu — right edge
    await page.locator('[data-aura-setup-menu="right"]').click();
    await shot('07-menu');
    await next();
    // Tab bar — bottom, pills
    await page.locator('[data-aura-setup-tab-position="bottom"]').click();
    await page.locator('[data-aura-setup-tab-style="pills"]').click();
    await shot('08-tabbar');
    await next();
    await page.locator('[data-aura-setup-swipe="tabs"]').click();
    await page.locator('[data-aura-setup-check="idle"]').check();
    await shot('09-nav');
    await next();
    await page.locator('[data-aura-setup-number-format="de"]').click();
    await page.locator('[data-aura-setup-decimals="1"]').click();
    eq(
        'the number sample follows the format',
        (await page.locator('[data-aura-setup-number-sample]').innerText()).includes('1.234,6'),
        true,
    );
    await shot('10-numbers');
    await next();
    await next(); // layout
    await shot('11-login');
    await next(); // login, unchanged
    await shot('12-done');
    eq('no step of the detailed path needs a scrollbar', scrolling, []);
    await page.locator('[data-aura-setup-apply]').click();
    await wizard.waitFor({ state: 'detached', timeout: 5000 });
    const fe2 = await frontend();
    eq('raster applied', fe2.gridGap, 16);
    eq('width applied', [fe2.gridWidthMode, fe2.gridHeightMode], ['fluid', 'scale']);
    eq('control size applied', fe2.controlScale, 1.3);
    eq('header title applied', fe2.headerTitle, 'Zuhause');
    eq('a clock is added to the header', (fe2.headerItems ?? []).filter((i) => i.type === 'clock').length, 1);
    eq(
        'the section menu sits on the right',
        [fe2.layoutDrawerEnabled, fe2.layoutDrawerPlacement, fe2.layoutDrawerSidebarSide],
        [true, 'sidebar', 'right'],
    );
    eq('tab bar applied', [fe2.tabBar?.position, fe2.tabBar?.indicatorStyle], ['bottom', 'pills']);
    eq(
        'navigation applied',
        [fe2.swipeNavEnabled, fe2.swipeNavHorizontal, fe2.idleReturnEnabled],
        [true, 'tabs', true],
    );
    const gs = await page.evaluate(() => JSON.parse(localStorage.getItem('aura-global-settings') ?? '{}')?.state ?? {});
    eq('number format applied', [gs.numberFormat, gs.defaultDecimals], ['de', 1]);

    // The frontend draws the docked menu on the right edge.
    await page.evaluate(() => {
        window.location.hash = '#/';
    });
    // The section menu, not the admin's own sidebar that is still unmounting after the route change.
    const aside = page.locator('aside', { hasText: 'Garten' }).first();
    await aside.waitFor({ state: 'visible', timeout: 15000 });
    const box = await aside.boundingBox();
    check('the frontend shows the sidebar on the right', box && box.x > 700, JSON.stringify(box));
    await shot('13-frontend-right-menu');

    // ── 5. Design assistant from Frontend-Design: only the design steps ─────
    await page.evaluate(() => {
        window.location.hash = '#/admin/design';
    });
    await page.locator('[data-aura-design-assistant]').click();
    await wizard.waitFor({ state: 'visible', timeout: 5000 });
    eq('the design assistant has ten steps', await page.locator('[data-aura-setup-step]').count(), 10);
    check('and starts with the grid', await page.locator('[data-aura-setup-raster]').isVisible());
    eq('it starts from the current values', await page.locator('[data-aura-setup-number="gap"]').inputValue(), '16');
    check('it has no skip link', (await page.locator('[data-aura-setup-skip]').count()) === 0);
    await page.locator('[data-aura-setup-step]').last().waitFor();
    for (let i = 0; i < 9; i++) {
        await next();
    }
    await page.locator('[data-aura-setup-apply]').click();
    await wizard.waitFor({ state: 'detached', timeout: 5000 });
    check('it stays on the design page', page.url().includes('#/admin/design'), page.url());
    eq('running through it unchanged keeps the menu', (await frontend()).layoutDrawerSidebarSide, 'right');
    eq('and keeps one clock', ((await frontend()).headerItems ?? []).filter((i) => i.type === 'clock').length, 1);
} catch (e) {
    check('test run', false, e.stack ?? String(e));
} finally {
    eq('no page errors', pageErrors, []);
    await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
