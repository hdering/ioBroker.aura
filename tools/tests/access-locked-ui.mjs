// ── Visible with a padlock (#1091, accessShowLocked) ─────────────────────────
// The adapter leaves a stub with its name and `accessLocked` for a view or widget
// the viewer may not see. The frontend lists it in the tab bar / drawer with a
// padlock and shows „Keine Berechtigung“ in place of the content; a widget stub
// becomes a locked tile at its place. Stubs without `accessLocked` stay invisible.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/access-locked-ui.mjs
//
// Runs on the screenshot harness (?shot=1).

import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const W = (id, extra = {}) => ({
    id,
    type: 'value',
    title: id,
    datapoint: `x.${id}`,
    layout: 'default',
    gridPos: { x: 0, y: 0, w: 8, h: 4 },
    options: {},
    ...extra,
});
const LAYOUT = {
    id: 'l-lock',
    name: 'Haus',
    slug: 'haus',
    activeSectionId: 'sOpen',
    sections: [
        {
            id: 'sOpen',
            name: 'Offen',
            slug: 'offen',
            activeTabId: 'tFree',
            tabs: [
                {
                    id: 'tFree',
                    name: 'Frei',
                    slug: 'frei',
                    widgets: [
                        W('Licht'),
                        {
                            id: 'wCam',
                            type: 'camera',
                            title: 'Kamera',
                            datapoint: '',
                            accessProtected: true,
                            accessLocked: true,
                            gridPos: { x: 8, y: 0, w: 8, h: 4 },
                            layout: 'default',
                        },
                        {
                            id: 'wHidden',
                            type: 'value',
                            title: '',
                            datapoint: '',
                            accessProtected: true,
                            gridPos: { x: 16, y: 0, w: 8, h: 4 },
                            layout: 'default',
                        },
                    ],
                },
                {
                    id: 'tKeller',
                    name: 'Keller',
                    slug: 'keller',
                    accessProtected: true,
                    accessLocked: true,
                    widgets: [],
                },
                {
                    id: 'tGone',
                    slug: 'tGone',
                    name: '',
                    hidden: true,
                    disabled: true,
                    accessProtected: true,
                    widgets: [],
                },
            ],
        },
        {
            id: 'sAlarm',
            name: 'Alarm',
            slug: 'alarm',
            accessProtected: true,
            accessLocked: true,
            activeTabId: 'tA',
            tabs: [
                { id: 'tA', name: 'Anlage', slug: 'anlage', accessProtected: true, accessLocked: true, widgets: [] },
            ],
        },
    ],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 } });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 40000 });
    await page.evaluate((l) => window.__auraShot.seed({ layouts: [l] }), LAYOUT);
    await page.evaluate(() => {
        window.location.hash = '#/view/haus/s/offen/tab/frei';
    });
    await page.waitForTimeout(1200);

    check('locked widget drawn as a tile', (await page.locator('[data-widget-no-access]').count()) === 1);
    const tile = await page.locator('[data-widget-no-access]').innerText();
    check(
        'tile names the widget and says no permission',
        tile.includes('Kamera') && tile.includes('Keine Berechtigung'),
        tile,
    );
    check('a stub without accessLocked stays invisible', (await page.locator('.aura-widget-wHidden').count()) === 0);
    const tabText = await page
        .locator('.aura-tabs')
        .innerText()
        .catch(() => '');
    check('locked tab listed in the tab bar', tabText.includes('Keller'), tabText.replace(/\s+/g, ' '));
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

    await page.evaluate(() => {
        window.location.hash = '#/view/haus/s/offen/tab/keller';
    });
    await page.waitForTimeout(800);
    const tabNotice = page.locator('[data-no-access="tab"]');
    check('locked tab shows the notice', (await tabNotice.count()) === 1);
    check('… with its name', (await tabNotice.innerText().catch(() => '')).includes('Keller'));
    if (process.env.SHOT2) await page.screenshot({ path: process.env.SHOT2 });

    await page.evaluate(() => {
        window.location.hash = '#/view/haus/s/alarm';
    });
    await page.waitForTimeout(800);
    const secNotice = page.locator('[data-no-access="section"]');
    check('locked section shows the notice', (await secNotice.count()) === 1);
    check('… with its name', (await secNotice.innerText().catch(() => '')).includes('Alarm'));
} finally {
    check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
    await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\naccess-locked-ui: ${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
