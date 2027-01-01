// Updating pages from a newer template in the page assistant (#1089): the offer, skip, replace,
// as a new tab, one undo step. Needs a dev server (AURA_BASE) and a dump folder:
//
//   node tools/tests/recipe-update-ui.mjs --dump <dir> [--shots <dir>]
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
const shot = (el, name) => (arg('shots') ? el.screenshot({ path: `${arg('shots')}/${name}.png` }) : undefined);
const { browser, page, errors } = await openEditor(arg('dump'), /gas/i);
await page.evaluate(() => {
    const at = (re) => performance.getEntriesByType('resource').find((r) => re.test(r.name)).name;
    window.__mods = async () => ({
        ...(await import(/* @vite-ignore */ at(/store\/dashboardStore\.ts/))),
        ...(await import(/* @vite-ignore */ at(/store\/groupDefsStore\.ts/))),
        ...(await import(/* @vite-ignore */ at(/store\/editHistory\.ts/))),
        ...(await import(/* @vite-ignore */ at(/utils\/recipeOrigin\.ts/))),
    });
});
const dlg = page.locator('[data-aura-recipe-assist]');
const open = async () => {
    await page.locator('[data-aura-recipe-assist-open]').click({ timeout: 40000 });
    await dlg.locator('input[type=checkbox][data-aura-recipe]').first().waitFor({ timeout: 60000 });
};
const next = async (phase) => {
    await dlg.locator(`[data-aura-recipe-phase-btn="${phase}"]`).click();
    await page.waitForTimeout(800);
};
const tabs = () =>
    page.evaluate(async () => {
        const { useDashboardStore } = await window.__mods();
        return JSON.parse(JSON.stringify(useDashboardStore.getState().layouts[0].sections[1].tabs));
    });

await open();
check('nothing made here yet: no updates', (await dlg.locator('[data-aura-recipe-updates]').count()) === 0);
for (const el of await dlg.locator('input[type=checkbox][data-aura-recipe]').all()) {
    if (await el.isChecked()) {
        await el.click();
    }
}
for (const room of ['Oscar', 'GaesteWC', 'Wohnzimmer']) {
    await dlg.locator(`[data-aura-recipe-room="${room}"]`).click();
}
await next('preview');
await dlg.locator('[data-aura-recipe-create]').click();
await page.waitForTimeout(800);

// As if made from an older template: one widget less, another version. Wohnzimmer edited since.
await page.evaluate(async () => {
    const { useDashboardStore, useGroupDefsStore, pageFingerprint } = await window.__mods();
    const { defs } = useGroupDefsStore.getState();
    useDashboardStore.setState((s) => {
        const layouts = JSON.parse(JSON.stringify(s.layouts));
        const [start, rooms] = layouts[0].sections;
        for (const tab of rooms.tabs) {
            tab.widgets.pop();
            tab.recipe = { ...tab.recipe, rev: 'old', print: pageFingerprint(tab.widgets, defs) };
        }
        const by = (name) => rooms.tabs.find((x) => x.name === name);
        by('Wohnzimmer').widgets[0].title = 'Mein Titel';
        Object.assign(by('Oscar'), { icon: 'Bed', hideLabel: true });
        const ref = { kind: 'popup-widget', widgetId: by('Oscar').widgets[0].id };
        start.tabs[0].widgets = [
            {
                id: 'w-ref',
                type: 'value',
                title: 'Ref',
                datapoint: '',
                gridPos: { x: 0, y: 0, w: 9, h: 3 },
                options: { clickAction: ref },
            },
        ];
        return { layouts };
    });
});
const before = await tabs();
await page.waitForTimeout(1000);
await open();
const row = (name) => dlg.locator(`[data-aura-recipe-update="${name}"]`);
await row('Oscar').waitFor({ timeout: 10000 });
const ticked = (name) => row(name).locator('input').isChecked();
check('three pages are offered', (await dlg.locator('[data-aura-recipe-update]').count()) === 3);
check(
    'edited pages are not ticked, the others are',
    (await ticked('Oscar')) && (await ticked('GaesteWC')) && !(await ticked('Wohnzimmer')),
);
await shot(dlg, 'update-liste');
await row('GaesteWC').locator('[data-aura-recipe-update-skip]').click();
await page.waitForTimeout(500);
check('skipped: gone from the list', (await row('GaesteWC').count()) === 0);
check('skipped ones can be shown again', (await dlg.locator('[data-aura-recipe-update-skipped]').count()) === 1);
await row('Wohnzimmer').locator('input').click();
await next('preview');
const pick = (name) => dlg.locator('[data-aura-recipe-page^="update:"]', { hasText: name }).click();
const mode = (m) => dlg.locator(`[data-aura-recipe-update-mode="${m}"]`);
await pick('Oscar');
await page.waitForTimeout(1200);
check('unedited: replaced by default', (await mode('replace').getAttribute('aria-pressed')) === 'true');
check(
    'no warning for it',
    (await dlg.locator('[data-aura-recipe-update-lose], [data-aura-recipe-update-refs]').count()) === 0,
);
await shot(dlg, 'update-vorschau');
const shown = () => dlg.locator('[data-aura-recipe-preview]').evaluate((el) => el.children.length);
const newCount = await shown();
await dlg.locator('[data-aura-recipe-update-view="old"]').click();
await page.waitForTimeout(500);
check('current page can be looked at', (await shown()) === newCount - 1, `${await shown()} / ${newCount}`);
await dlg.locator('[data-aura-recipe-update-view="new"]').click();
await pick('Wohnzimmer');
check('edited: a new tab by default', (await mode('new').getAttribute('aria-pressed')) === 'true');
await mode('replace').click();
check('replacing an edited page warns', (await dlg.locator('[data-aura-recipe-update-lose]').count()) === 1);
await shot(dlg, 'update-warnung');
await mode('new').click();
await dlg.locator('[data-aura-recipe-create]').click();
await page.waitForTimeout(1200);

const after = await tabs();
const by = (list, name) => list.find((x) => x.name === name);
const [o0, o1] = [by(before, 'Oscar'), by(after, 'Oscar')];
check(
    'replaced: tab, address, icon stay',
    ['id', 'slug', 'icon', 'hideLabel'].every((k) => o0[k] === o1[k]),
);
check('replaced: the new widget is there', o1.widgets.length === o0.widgets.length + 1);
check(
    'replaced: known widgets keep their id',
    o0.widgets.every((w) => o1.widgets.some((x) => x.id === w.id)),
);
check('replaced: new version noted', o1.recipe.rev !== 'old' && o1.recipe.print !== o0.recipe.print);
const at = after.findIndex((x) => x.name === 'Wohnzimmer');
check(
    'as new tab: the edited page is untouched',
    JSON.stringify(after[at].widgets) === JSON.stringify(by(before, 'Wohnzimmer').widgets),
);
check(
    'as new tab: right behind it',
    after[at + 1]?.name.startsWith('Wohnzimmer (') && after[at + 1].slug !== after[at].slug,
);
check('as new tab: not offered for the old one again', after[at].recipe.skip === after[at + 1].recipe.rev);
check(
    'skipped page untouched',
    JSON.stringify(by(after, 'GaesteWC').widgets) === JSON.stringify(by(before, 'GaesteWC').widgets),
);

await open();
await page.waitForTimeout(1500);
check('done: nothing left to offer', (await dlg.locator('[data-aura-recipe-update]').count()) === 0);
await page.keyboard.press('Escape');
await page.evaluate(async () => (await window.__mods()).undo());
await page.waitForTimeout(500);
const undone = await tabs();
check(
    'one undo takes it all back',
    undone.length === before.length &&
        ['Oscar', 'Wohnzimmer'].every((n) => JSON.stringify(by(undone, n)) === JSON.stringify(by(before, n))),
);
// The energy overview opens its detail pages: the links lead to the same tabs afterwards.
await open();
for (const el of await dlg.locator('[data-aura-recipe-update] input:checked').all()) {
    await el.click();
}
for (const id of ['energy', 'gas']) {
    await dlg.locator(`input[data-aura-recipe="${id}"]`).click();
}
await next('preview');
await dlg.locator('[data-aura-recipe-create]').click();
await page.waitForTimeout(1000);
const energy = (age) =>
    page.evaluate(async (age) => {
        const { useDashboardStore, useGroupDefsStore, pageFingerprint } = await window.__mods();
        const { defs } = useGroupDefsStore.getState();
        if (age) {
            useDashboardStore.setState((s) => {
                const layouts = JSON.parse(JSON.stringify(s.layouts));
                const tab = layouts[0].sections.at(-1).tabs.find((x) => x.recipe.id === 'energy');
                tab.widgets.pop();
                tab.recipe = { ...tab.recipe, rev: 'old', print: pageFingerprint(tab.widgets, defs) };
                return { layouts };
            });
        }
        const list = useDashboardStore.getState().layouts[0].sections.at(-1).tabs;
        const tab = list.find((x) => x.recipe.id === 'energy');
        return {
            gas: list.find((x) => x.recipe.id === 'gas').id,
            rev: tab.recipe.rev,
            name: tab.name,
            links: tab.widgets.map((w) => w.options?.clickAction).filter((c) => c?.kind === 'link-tab'),
        };
    }, age);
const linked = await energy(true);
await open();
await row(linked.name).waitFor({ timeout: 10000 });
// GaesteWC was skipped before the undo, and still is.
await row('Oscar').locator('input').uncheck();
await next('preview');
await dlg.locator('[data-aura-recipe-create]').click();
await page.waitForTimeout(1000);
const relinked = await energy(false);
check(
    'overview replaced: its tiles still open the detail page',
    linked.links.length > 0 &&
        relinked.rev !== 'old' &&
        relinked.links.length >= linked.links.length &&
        relinked.links.every((c) => c.tabId === relinked.gas),
    JSON.stringify({ linked, relinked }),
);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
