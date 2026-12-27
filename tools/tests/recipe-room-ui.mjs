// Room pages in the page assistant (#1089): choose the rooms, preview, create — one new section
// with a tab per room that fills the window and flows into two columns below 1280 px.
// Needs a dev server (AURA_BASE) and the dump folder of room-page-fit.mjs:
//
//   node tools/tests/recipe-room-ui.mjs --dump <dir> [--shot <file.png>]
import { openEditor } from './recipe-assist-boot.mjs';

const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
};
let failed = 0;
const check = (name, ok, detail = '') => {
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
    failed += ok ? 0 : 1;
};

const { browser, page, errors } = await openEditor(arg('dump'));
await page.locator('[data-aura-recipe-assist-open]').click({ timeout: 40000 });
const dlg = page.locator('[data-aura-recipe-assist]');
await dlg.locator('input[type=checkbox][data-aura-recipe]').first().waitFor({ timeout: 60000 });
for (const el of await dlg.locator('input[type=checkbox][data-aura-recipe]').all()) {
    if (await el.isChecked()) {
        await el.click();
    }
}
check('the rooms are offered', (await dlg.locator('[data-aura-recipe-toggle-all="rooms"]').count()) === 1);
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
// Every page carries its note, and showing the page in the editor does not count as an edit.
for (const name of ['Oscar', 'Wohnzimmer', 'GaesteWC']) {
    await page.evaluate(async (name) => {
        const url = performance.getEntriesByType('resource').find((r) => /store\/dashboardStore\.ts/.test(r.name)).name;
        const { useDashboardStore } = await import(/* @vite-ignore */ url);
        const st = useDashboardStore.getState();
        const sec = st.layouts[0].sections[1];
        st.setActiveLayoutAndTab(st.layouts[0].id, sec.tabs.find((x) => x.name === name).id, sec.id);
    }, name);
    await page.waitForTimeout(2000);
}
const notes = await page.evaluate(async () => {
    const at = (re) => performance.getEntriesByType('resource').find((r) => re.test(r.name)).name;
    const { useDashboardStore } = await import(/* @vite-ignore */ at(/store\/dashboardStore\.ts/));
    const { useGroupDefsStore } = await import(/* @vite-ignore */ at(/store\/groupDefsStore\.ts/));
    const { pageFingerprint } = await import(/* @vite-ignore */ at(/utils\/recipeOrigin\.ts/));
    const { defs } = useGroupDefsStore.getState();
    return useDashboardStore.getState().layouts[0].sections[1].tabs.map((x) => ({
        name: x.name,
        room: x.recipe?.room,
        rev: x.recipe?.rev,
        same: x.recipe?.print === pageFingerprint(x.widgets, defs),
        bytes: JSON.stringify(x.recipe ?? {}).length,
    }));
});
check(
    'every page notes its room and template',
    notes.every((n) => n.room === n.name && n.rev),
    JSON.stringify(notes),
);
check(
    'looking at the pages is no edit',
    notes.every((n) => n.same),
    JSON.stringify(notes.filter((n) => !n.same)),
);
console.log(`       note: ${Math.max(...notes.map((n) => n.bytes))} bytes at most`);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
