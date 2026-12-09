// "Größe" in the widget edit dialog (issue #1086): width × height in grid cells.
//
//   AURA_BASE=http://127.0.0.1:5174 node tools/tests/widget-size-section.mjs
//
// Uses the screenshot harness. Checks:
//   - the dialog shows the drawn size, as a general block next to "Darstellung"
//   - typing a width (Enter) and the ± buttons resize the widget and persist gridPos
//   - a neighbour the widget now covers moves below it, also persisted
//   - a width beyond the grid is capped to its column count
//   - content auto-height greys out the height (with reason), the width still works
//   - a mirror with "Größe wie Quelle" greys out both fields
//   - a child inside a group is resized within the group's grid
// The collision maths is covered by grid-resize-logic.mjs.
/* global window */
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` - ${detail}` : ''}`);
};
const pos = (g) => (g ? `${g.x},${g.y},${g.w},${g.h}` : 'null');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 120000 });
await page.evaluate(() => window.__auraShot.captureWrites(true));

const value = (id, x, y, w, h, options = {}) => ({
    id,
    type: 'value',
    title: id,
    datapoint: `demo.size.${id}`,
    gridPos: { x, y, w, h },
    options,
});

async function show(widgets, groupDefs) {
    await page.evaluate(
        ({ ws, defs }) => {
            for (const w of ws) {
                if (w.datapoint) {
                    window.__auraShot.mock({ [w.datapoint]: 1 });
                }
            }
            if (defs) {
                window.__auraShot.groupDefs(defs);
            }
            window.__auraShot.showWidgets(ws);
        },
        { ws: widgets, defs: groupDefs },
    );
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__auraShot.setEditMode(true));
    await page.waitForTimeout(500);
}

/**
 * Open the edit dialog of the card `card` and unfold "Größe".
 *
 * @param card
 */
async function openSize(card) {
    await card.hover();
    await card.locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    const dlg = page.locator('.aura-widget-edit-modal');
    await dlg.waitFor({ timeout: 5000 });
    const sec = dlg.locator('[data-aura-size-section]');
    await sec.locator('summary').click();
    await page.waitForTimeout(150);
    return sec;
}

async function closeDialog() {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
}

const gp = (id) => page.evaluate((wid) => window.__auraShot.widgetGridPos(wid), id);

// ── 1. Width typed, neighbour pushed down, ± height ───────────────────────────
await show([value('a', 0, 0, 2, 2), value('b', 2, 0, 2, 2), value('c', 6, 0, 2, 2)]);
{
    const sec = await openSize(page.locator('.react-grid-item').first());
    check(
        'size block sits before "Darstellung"',
        await sec.evaluate((el) => {
            const next = el.nextElementSibling;
            return !!next && /Darstellung/.test(next.querySelector('summary')?.textContent ?? '');
        }),
    );
    check(
        'summary shows the drawn size',
        (await sec.locator('[data-aura-size-summary]').textContent())?.trim() === '2 × 2',
    );
    const wIn = sec.locator('input[data-aura-size="w"]');
    check('width field shows 2', (await wIn.inputValue()) === '2');
    await wIn.fill('4');
    await wIn.press('Enter');
    await page.waitForTimeout(300);
    check('a is 4 wide and stays at 0/0', pos(await gp('a')) === '0,0,4,2', pos(await gp('a')));
    check('b, now covered, moved below a', pos(await gp('b')) === '2,2,2,2', pos(await gp('b')));
    check('c, not covered, stayed', pos(await gp('c')) === '6,0,2,2', pos(await gp('c')));
    check('summary follows', (await sec.locator('[data-aura-size-summary]').textContent())?.trim() === '4 × 2');

    await sec.locator('button[aria-label="Höhe +1"]').click();
    await page.waitForTimeout(300);
    check('± button: a is 3 high', pos(await gp('a')) === '0,0,4,3', pos(await gp('a')));
    check('b moved below the taller a', pos(await gp('b')) === '2,3,2,2', pos(await gp('b')));

    await wIn.fill('99');
    await wIn.press('Enter');
    await page.waitForTimeout(300);
    const cols = Number(await wIn.getAttribute('max'));
    check('grid column count is offered as max', cols > 4, String(cols));
    check('a width capped to the grid', (await gp('a'))?.w === cols, pos(await gp('a')));
    const rendered = await page.evaluate(() => window.__auraShot.rendered().map((w) => w.id));
    check('grid still renders three widgets', (rendered ?? []).length === 3, JSON.stringify(rendered));
    await closeDialog();
}

// ── 2. Content auto-height: height greyed out, width works ───────────────────
await show([
    { ...value('auto', 0, 0, 3, 3, { autoHeight: true, entries: [] }), type: 'list', datapoint: '' },
    value('n', 3, 0, 2, 2),
]);
{
    const sec = await openSize(page.locator('.react-grid-item').first());
    const hDisabled = await sec.locator('input[data-aura-size="h"]').isDisabled();
    check('auto-height: height field disabled', hDisabled);
    check(
        'auto-height: reason is shown',
        (await sec.locator('.aura-cfg-unavailable-reason').allTextContents()).some((s) => /Inhalt/.test(s)),
    );
    const storedH = (await gp('auto'))?.h;
    const wIn = sec.locator('input[data-aura-size="w"]');
    check('auto-height: width field enabled', !(await wIn.isDisabled()));
    await wIn.fill('4');
    await wIn.press('Enter');
    await page.waitForTimeout(300);
    const g = await gp('auto');
    check('auto-height: width written', g?.w === 4, pos(g));
    check('auto-height: stored height untouched', g?.h === storedH, `${g?.h} vs ${storedH}`);
    await closeDialog();
}

// ── 3. Mirror with "Größe wie Quelle": both greyed out ────────────────────────
await show([
    value('src', 0, 0, 3, 2),
    {
        id: 'mir',
        type: 'mirror',
        title: 'mir',
        datapoint: '',
        gridPos: { x: 4, y: 0, w: 3, h: 2 },
        options: { targetWidgetId: 'src', sizeFromSource: true },
    },
]);
{
    const sec = await openSize(page.locator('.react-grid-item').nth(1));
    check('mirror: width disabled', await sec.locator('input[data-aura-size="w"]').isDisabled());
    check('mirror: height disabled', await sec.locator('input[data-aura-size="h"]').isDisabled());
    check(
        'mirror: reason names the source size',
        (await sec.locator('.aura-cfg-unavailable-reason').first().textContent())?.includes('Größe wie Quelle'),
    );
    await closeDialog();
}

// ── 4. Child inside a group ────────────────────────────────────────────────────
await show(
    [
        {
            id: 'grp',
            type: 'group',
            title: 'Gruppe',
            datapoint: '',
            gridPos: { x: 0, y: 0, w: 8, h: 10 },
            options: { defId: 'gdef-size-1' },
        },
    ],
    { 'gdef-size-1': [value('k1', 0, 0, 2, 2), value('k2', 2, 0, 2, 2)] },
);
{
    const child = page.locator('.react-grid-item .react-grid-item').first();
    const sec = await openSize(child);
    const wIn = sec.locator('input[data-aura-size="w"]');
    await wIn.fill('3');
    await wIn.press('Enter');
    await page.waitForTimeout(300);
    const kids = await page.evaluate(() => window.__auraShot.groupDefChildren('gdef-size-1'));
    const k1 = kids?.find((k) => k.id === 'k1')?.gridPos;
    const k2 = kids?.find((k) => k.id === 'k2')?.gridPos;
    check('group child: k1 is 3 wide', pos(k1) === '0,0,3,2', pos(k1));
    check('group child: k2 moved below k1', pos(k2) === '2,2,2,2', pos(k2));
    check('group: the group itself was not resized to the child', (await gp('grp'))?.w === 8, pos(await gp('grp')));
    await closeDialog();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\nwidget-size-section: ${results.length - failed.length}/${results.length} passed\n`);
process.exit(failed.length ? 1 : 0);
