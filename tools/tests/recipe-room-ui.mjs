// Room pages in the page assistant (#1089): choose the rooms, preview, create — one new section
// with a tab per room that fills the window and flows into two columns below 1280 px.
// Needs a dev server (AURA_BASE) and the dump folder of room-page-fit.mjs:
//
//   node tools/tests/recipe-room-ui.mjs --dump <dir> [--shot <file.png>]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
};
const BASE = process.env.AURA_BASE ?? 'http://127.0.0.1:5231';
const objects = JSON.parse(readFileSync(join(arg('dump'), 'objects.json'), 'utf8'));
const roots = new Set(
    Object.values(objects)
        .filter((o) => o.type === 'enum')
        .flatMap((o) => o.common?.members ?? [])
        .map((m) => m.split('.').slice(0, 3).join('.')),
);
const view = {};
for (const [id, value] of Object.entries(objects)) {
    if (value.type === 'enum' || roots.has(id.split('.').slice(0, 3).join('.'))) {
        (view[value.type] ??= []).push({ id, value });
    }
}

let failed = 0;
const check = (name, ok, detail = '') => {
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
    failed += ok ? 0 : 1;
};

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 2000, height: 1200 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// The template may still be held back in the source (`hidden`): offered here all the same.
await page.route('**/data/dashboardRecipes.json*', async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(/"?hidden"?:\s*(true|!0)/g, 'hidden: false');
    await route.fulfill({ response: res, body });
});
const tab = { id: 't', name: 'Start', slug: 'start', widgets: [] };
const layout = {
    id: 'l',
    name: 'Haus',
    slug: 'haus',
    activeSectionId: 's',
    sections: [{ id: 's', name: 'Main', slug: 'main', activeTabId: 't', tabs: [tab] }],
};
const boot = () => page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await boot();
await page.evaluate(() =>
    localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
);
await boot();
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
await page.evaluate(
    ({ view, layout }) => {
        const s = window.__auraShot;
        s.mockObjectView(view);
        s.captureWrites(true);
        s.setFrontend({ fontScale: 1.3, gridSnapX: 10, gridGap: 8 });
        s.seed({ layouts: [layout] });
        window.location.hash = '#/admin/editor';
    },
    { view, layout },
);
await page.locator('[data-aura-recipe-assist-open]').click({ timeout: 40000 });
const dlg = page.locator('[data-aura-recipe-assist]');
await dlg.locator('input[type=checkbox][data-aura-recipe]').first().waitFor({ timeout: 60000 });
for (const el of await dlg.locator('input[type=checkbox][data-aura-recipe]').all()) {
    if (await el.isChecked()) {
        await el.click();
    }
}
await dlg.locator('[data-aura-recipe-toggle-all="rooms"]').click();
await dlg.locator('[data-aura-recipe-next]').click();
check('no choice of layouts any more', (await dlg.locator('[data-aura-room-layout]').count()) === 0);
const rooms = await dlg.locator('[data-aura-recipe-page^="room:"]').count();
check('a page per room', rooms > 5, `${rooms}`);
await dlg.locator('[data-aura-recipe-phase-btn="preview"]').click();
await dlg.locator('[data-aura-recipe-page="room:Wohnzimmer"]').click();
await page.waitForTimeout(2500);
const box = await dlg.locator('[data-aura-recipe-preview]').evaluate((el) => {
    const kids = [...el.children].filter((k) => !k.style.borderTop);
    return { page: parseFloat(el.style.height), end: Math.max(...kids.map((k) => k.offsetTop + k.offsetHeight)) };
});
check('preview fills the screen like the page', box.page - box.end < 20 && box.page >= box.end, JSON.stringify(box));
if (arg('shot')) {
    await dlg.screenshot({ path: arg('shot') });
}
await dlg.locator('[data-aura-recipe-create]').click();
await page.waitForTimeout(1500);
const made = await page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').find((r) => /store\/dashboardStore\.ts/.test(r.name)).name;
    const { useDashboardStore } = await import(/* @vite-ignore */ url);
    const l = useDashboardStore.getState().layouts[0];
    return l.sections.map((s) => ({ settings: s.settings, tabs: s.tabs.length }));
});
check('one new section, the old one untouched', made.length === 2 && made[0].tabs === 1 && made[1].tabs === rooms);
check(
    'the section fills the window and flows below 1280 px',
    JSON.stringify(made[1]?.settings) ===
        JSON.stringify({ gridWidthMode: 'fluid', gridHeightMode: 'fill', tabletBreakpoint: 1280, tabletCols: 2 }),
    JSON.stringify(made[1]?.settings),
);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
