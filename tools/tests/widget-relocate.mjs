// UI test: „Kopieren / Verschieben …“ (#1066) — one picker for every target a widget
// can go to: any tab, any group in any tab (nested and not mounted ones too) and the
// custom popup views.
//
//   1. Tab widget → group in the same tab (move): gone from the tab, last child of the group.
//   2. Group child → other group (move): leaves A, lands in B.
//   3. Group child → tab level.
//   4. Tab widget → group in ANOTHER tab (not mounted): def + group height follow, and the
//      group shows no inner scrollbar once that tab is opened.
//   5. Group child → tab in another layout really MOVES (it used to be copied: the old
//      menu removed the child from the active tab, where it never was).
//   6. Copy a group into another group: a deep clone with its own def.
//   7. Blocked targets: the own place (move only), the group itself, panels.
//   8. Search filters the tree and opens the paths to the matches.
//   9. One undo step restores both stores.
//  11. Copy as mirror: a mirror widget pointing at the original, on a tab and in a group;
//      greyed out for group children and for mirrors; never into the group itself.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --port 5199    (or set AURA_BASE)
//   AURA_BASE=http://localhost:5199 node tools/tests/widget-relocate.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5199';

let passed = 0;
let failed = 0;
const check = (ok, label, detail = '') => {
    if (ok) passed++;
    else failed++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
};

const value = (id, title, y = 0) => ({
    id,
    type: 'value',
    title,
    datapoint: 'demo.temp',
    layout: 'default',
    options: { unit: '°C', decimals: 0 },
    gridPos: { x: 0, y, w: 9, h: 3 },
});
const group = (id, title, defId, y, h, extra = {}) => ({
    id,
    type: 'group',
    title,
    datapoint: '',
    layout: 'default',
    options: { icon: 'Layers2', defId, ...extra },
    gridPos: { x: 10, y, w: 9, h },
});

const SETTINGS = { gridRowHeight: 20, gridSnapX: 20, gridGap: 10 };
const layouts = () => [
    {
        id: 'L1',
        name: 'Zuhause',
        slug: 'zuhause',
        activeSectionId: 'S1',
        settings: SETTINGS,
        sections: [
            {
                id: 'S1',
                name: 'Erdgeschoss',
                slug: 'eg',
                activeTabId: 'T1',
                tabs: [
                    {
                        id: 'T1',
                        name: 'Wohnzimmer',
                        slug: 'wohnzimmer',
                        widgets: [
                            value('w1', 'Temperatur'),
                            group('grpA', 'Gruppe A', 'defA', 0, 8),
                            group('grpB', 'Gruppe B', 'defB', 10, 5),
                            {
                                id: 'pan',
                                type: 'panels',
                                title: 'Folien',
                                datapoint: '',
                                layout: 'default',
                                options: { defId: 'defP' },
                                gridPos: { x: 0, y: 6, w: 9, h: 6 },
                            },
                        ],
                    },
                    {
                        id: 'T2',
                        name: 'Kueche',
                        slug: 'kueche',
                        widgets: [group('grpC', 'Gruppe C', 'defC', 0, 5)],
                    },
                ],
            },
        ],
    },
    {
        id: 'L2',
        name: 'Tablet',
        slug: 'tablet',
        activeSectionId: 'S2',
        settings: SETTINGS,
        sections: [
            {
                id: 'S2',
                name: 'Start',
                slug: 'start',
                activeTabId: 'T3',
                tabs: [{ id: 'T3', name: 'Uebersicht', slug: 'uebersicht', widgets: [value('w3', 'Andere')] }],
            },
        ],
    },
];
const defs = () => ({
    defA: [value('a1', 'Kind A1', 0), value('a2', 'Kind A2', 3)],
    defB: [value('b1', 'Kind B1', 0)],
    defC: [value('c1', 'Kind C1', 0)],
    defP: [value('p1', 'Folie 1', 0)],
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });

const reset = async () => {
    await page.evaluate(
        ({ layouts, defs }) => {
            localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 }));
            localStorage.removeItem('aura-relocate-mode');
            window.__auraShot.mock({ 'demo.temp': 21 });
            window.__auraShot.groupDefs(defs);
            window.__auraShot.seed({ layouts, activeLayoutId: 'L1', editMode: true });
            location.hash = '#/tab/wohnzimmer';
        },
        { layouts: layouts(), defs: defs() },
    );
    await page.waitForTimeout(800);
};

const kids = (defId) => page.evaluate((d) => (window.__auraShot.groupDefChildren(d) ?? []).map((c) => c.id), defId);
const tabHas = (id) => page.evaluate((i) => !!window.__auraShot.widgetConfig(i), id);
const gridH = (id) => page.evaluate((i) => window.__auraShot.widgetGridPos(i)?.h ?? null, id);

// Opens the widget's menu and the picker. A group child's menu button sits in its own frame.
const openPicker = async (widgetId) => {
    const frame = page.locator(`.aura-widget-${widgetId}`).first();
    await frame.scrollIntoViewIfNeeded();
    await frame.hover();
    await page.waitForTimeout(150);
    // The frame's OWN chrome (direct child) — a group also contains its children's chromes.
    const own = page.locator(
        `.aura-widget-${widgetId} > .aura-group-toolbar > button, .aura-widget-${widgetId} > .aura-edit-chrome > button`,
    );
    await own.last().waitFor();
    await own.last().click();
    await page.waitForTimeout(200);
    await page.locator('[data-aura-menu-relocate]').click();
    await page.waitForSelector('[data-relocate-dialog]');
};
const pick = async (key, mode = 'move') => {
    await page.locator(`[data-relocate-mode="${mode}"]`).click();
    await page.locator(`[data-relocate-row="${key}"]`).click();
    await page.locator('[data-relocate-run]').click();
    await page.waitForTimeout(400);
};

console.log('widget relocate (#1066)');

// 1. Tab widget → group in the same tab.
await reset();
let hA0 = await gridH('grpA');
await openPicker('w1');
await pick('g:grpA:defA');
check(!(await tabHas('w1')), '1. moved widget left the tab');
let a = await kids('defA');
check(a.at(-1) === 'w1' && a.length === 3, '1. … and is the last child of the group', a.join(','));
check((await gridH('grpA')) >= hA0, '1. group height did not shrink', `${hA0}→${await gridH('grpA')}`);

// 2. Group child → other group.
await reset();
await openPicker('a1');
await pick('g:grpB:defB');
a = await kids('defA');
let b = await kids('defB');
check(!a.includes('a1') && b.includes('a1'), '2. child moved from group A to group B', `A=${a} B=${b}`);

// 3. Group child → tab level.
await reset();
await openPicker('b1');
await pick('t:L1:T1');
check((await kids('defB')).length === 0 && (await tabHas('b1')), '3. child moved onto the tab');

// 4. Tab widget → group in another tab (not mounted).
await reset();
await openPicker('w1');
// Other tabs start folded — open the kitchen first.
await page.locator('[data-relocate-row="t:L1:T2"] button').click();
await pick('g:grpC:defC');
const c = await kids('defC');
check(c.includes('w1') && !(await tabHas('w1')), '4. widget moved into the group of another tab', c.join(','));
const grpC = await page.evaluate(() => window.__auraShot.widgetConfig('grpC'));
check(grpC.gridPos.h > 5, '4. that group grew with it although it was never rendered', `h=${grpC.gridPos.h}`);
await page.evaluate(() => (location.hash = '#/tab/kueche'));
await page.waitForTimeout(900);
const overflow = await page.evaluate(() => {
    const g = document.querySelector('.aura-widget-grpC');
    if (!g) return 'missing';
    const scrollers = [...g.querySelectorAll('*')].filter(
        (e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY),
    );
    return scrollers.length;
});
check(overflow === 0, '4. no inner scrollbar once its tab is open', `${overflow}`);

// 5. Group child → tab in another layout: a move, not a copy.
await reset();
await openPicker('a2');
await pick('t:L2:T3');
a = await kids('defA');
const onT3 = await page.evaluate(() => window.__auraShot.tabPin('S2', 'T3').widgets);
check(!a.includes('a2') && onT3 === 2, '5. child left its group and sits in the other layout', `A=${a} T3=${onT3}`);

// 6. Copy a group into another group: deep clone, own def.
await reset();
const defsBefore = await page.evaluate(() => window.__auraShot.groupDefIds().length);
await openPicker('grpA');
await pick('g:grpB:defB', 'copy');
b = await page.evaluate(() => window.__auraShot.groupDefChildren('defB'));
const clone = b.find((w) => w.type === 'group');
check(!!clone && clone.id !== 'grpA', '6. a copy of the group sits in group B', clone?.id ?? 'none');
check(clone?.options?.defId && clone.options.defId !== 'defA', '6. … with its own def', clone?.options?.defId);
check(
    (await page.evaluate(() => window.__auraShot.groupDefIds().length)) === defsBefore + 1 && (await tabHas('grpA')),
    '6. original group untouched, one new def',
);

// 7. Blocked targets.
await reset();
await openPicker('grpA');
await page.locator('[data-relocate-mode="move"]').click();
const block = (key) => page.locator(`[data-relocate-row="${key}"]`).getAttribute('data-relocate-block');
check((await block('g:grpA:defA')) === 'self', '7. a group cannot go into itself');
check((await block('t:L1:T1')) === 'here', '7. its own tab is greyed out when moving');
check((await block('g:pan:defP')) === 'onlyGroups', '7. panels are not a target');
await page.locator('[data-relocate-mode="copy"]').click();
check((await block('t:L1:T1')) === '', '7. … but its own tab is a target when copying (duplicate here)');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// 8. Search.
await reset();
await openPicker('w1');
await page.locator('[data-relocate-search]').fill('Gruppe C');
await page.waitForTimeout(150);
const rows = await page.evaluate(() =>
    [...document.querySelectorAll('[data-relocate-row]')].map((e) => e.getAttribute('data-relocate-row')),
);
check(
    rows.includes('g:grpC:defC') && rows.includes('t:L1:T2') && !rows.includes('g:grpA:defA'),
    '8. search keeps the match and its tab, drops the rest',
    rows.join(','),
);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// 9. One undo step restores both stores.
await reset();
await page.evaluate(() => window.__auraShot.editHistory(true));
await openPicker('a1');
await pick('t:L1:T1');
const h = await page.evaluate(() => window.__auraShot.history());
check(h.undo === 1, '9. the move is ONE history entry', JSON.stringify(h));
await page.mouse.click(5, 880);
await page.keyboard.press('Control+z');
await page.waitForTimeout(400);
check(
    (await kids('defA')).includes('a1') && !(await tabHas('a1')),
    '9. undo puts the child back into its group and off the tab',
);
await page.evaluate(() => window.__auraShot.editHistory(false));

// 10. Dragging the dialog by its title bar must not drag the widget behind it, and the
//     dialog opens large enough to show the tree (#1066 feedback).
await reset();
const pos0 = await page.evaluate(() => window.__auraShot.widgetGridPos('w1'));
await openPicker('w1');
const dlg = await page.locator('.aura-config-modal').boundingBox();
check(
    dlg.width >= 600 && dlg.height >= 600,
    '10. the dialog opens large',
    `${Math.round(dlg.width)}x${Math.round(dlg.height)}`,
);
await page.mouse.move(dlg.x + 80, dlg.y + 14);
await page.mouse.down();
for (let i = 1; i <= 10; i++) {
    await page.mouse.move(dlg.x + 80 + i * 25, dlg.y + 14 + i * 15);
    await page.waitForTimeout(15);
}
await page.mouse.up();
await page.waitForTimeout(400);
const dlg2 = await page.locator('.aura-config-modal').boundingBox();
const pos1 = await page.evaluate(() => window.__auraShot.widgetGridPos('w1'));
check(dlg2.x - dlg.x > 100, '10. the title bar moves the dialog', `dx=${Math.round(dlg2.x - dlg.x)}`);
check(
    JSON.stringify(pos0) === JSON.stringify(pos1),
    '10. ... and the widget behind it stays put',
    `${JSON.stringify(pos0)} -> ${JSON.stringify(pos1)}`,
);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// 11. Copy as mirror.
await reset();
await openPicker('w1');
await pick('g:grpB:defB', 'mirror');
let m = (await page.evaluate(() => window.__auraShot.groupDefChildren('defB'))).at(-1);
check(
    m.type === 'mirror' && m.options.targetWidgetId === 'w1' && m.id !== 'w1' && (await tabHas('w1')),
    '11. a mirror of the widget sits in group B, the original stays',
    JSON.stringify(m),
);
check(m.gridPos.w === 9 && m.gridPos.h === 3, '11. ... in the size of the original');
check(
    (await page.locator(`.aura-widget-${m.id}`).first().innerText()).includes('Temperatur'),
    '11. ... and shows its content',
);
await openPicker(m.id);
const mirrorBtn = page.locator('[data-relocate-mode="mirror"]');
check(await mirrorBtn.isDisabled(), '11. a mirror cannot be mirrored');
check(
    (await page.locator('[data-relocate-mode="copy"]').getAttribute('aria-checked')) === 'true',
    '11. ... the remembered mode falls back to copy',
);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await openPicker('a1');
check(await mirrorBtn.isDisabled(), '11. a group child cannot be mirrored');
check((await page.locator('[data-relocate-mirror-note]').count()) === 1, '11. ... and the dialog says why');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
// Group A mirrored into B: B now shows A, so a mirror of B must not go into A.
await openPicker('grpA');
await mirrorBtn.click();
check((await block('g:grpA:defA')) === 'self', '11. a group is not mirrored into itself');
await pick('g:grpB:defB', 'mirror');
await openPicker('grpB');
await mirrorBtn.click();
check((await block('g:grpA:defA')) === 'self', '11. ... nor into a group it already mirrors');
await pick('t:L2:T3', 'mirror');
check(
    (await page.evaluate(() => window.__auraShot.tabPin('S2', 'T3').widgets)) === 2,
    '11. a group mirror lands on a tab of another layout',
);

if (errors.length) console.log('  page errors:', errors.slice(0, 3));
check(errors.length === 0, 'no page errors');

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
