// Datapoint search & replace dialog (#681), end to end against the dev server.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/dp-replace-ui.mjs
//
// Opens the dialog from a row of the broken-references card, checks the preview
// (boundary, ?path, group child, popup, unticking), applies it, and expects one
// undo step that brings every store back.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const W = (id, type, extra = {}) => ({
    id,
    type,
    title: id,
    layout: 'default',
    gridPos: { x: 0, y: 0, w: 6, h: 4 },
    ...extra,
});
const OLD = 'alias.0.old.licht';
const NEW = 'alias.0.new.licht';

const LAYOUT = {
    id: 'l-rep',
    name: 'Haus',
    slug: 'haus',
    activeSectionId: 'sec',
    sections: [
        {
            id: 'sec',
            name: 'Main',
            slug: 'main',
            activeTabId: 'tab',
            tabs: [
                {
                    id: 'tab',
                    name: 'Wohnen',
                    slug: 'wohnen',
                    widgets: [
                        W('sw', 'switch', { datapoint: OLD, options: { statusDp: `${OLD}?on` } }),
                        W('ten', 'value', { datapoint: `${OLD}0`, options: {} }),
                        W('list', 'list', { datapoint: '', options: { entries: [{ id: OLD }, { id: 'alias.0.x' }] } }),
                        W('grp', 'group', {
                            datapoint: '',
                            gridPos: { x: 0, y: 4, w: 6, h: 4 },
                            options: { defId: 'G1' },
                        }),
                    ],
                },
            ],
        },
    ],
};
const DEFS = { G1: [W('child', 'value', { datapoint: OLD, options: {} })] };
const VIEWS = [{ id: 'V1', name: 'Pop', widgets: [W('pw', 'value', { datapoint: OLD, options: {} })] }];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.evaluate(() =>
    localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
);
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });

try {
    await page.evaluate(
        ({ layout, defs, views, old, neu }) => {
            window.location.hash = '#/';
            window.__auraShot.healthChecks(true);
            window.__auraShot.seed({ layouts: [layout] });
            window.__auraShot.groupDefs(defs);
            window.__auraShot.popupViews(views);
            window.__auraShot.mockSendTo({
                listTimers: { ok: true, items: [] },
                listLists: { ok: true, items: [] },
                listPanels: { ok: true, items: [] },
                // The old id is gone; of the new ones only the plain id exists.
                checkDps: (msg) => ({
                    ok: true,
                    missing: (msg?.ids ?? []).filter(
                        (id) => id === old || id === `${old}0` || (id !== neu && id.startsWith('alias.0.new')),
                    ),
                }),
            });
            window.__auraShot.mockObjectView({});
        },
        { layout: LAYOUT, defs: DEFS, views: VIEWS, old: OLD, neu: NEW },
    );
    await page.waitForTimeout(150);
    await page.evaluate(() => {
        window.location.hash = '#/admin';
    });
    await page.locator('[data-aura-health="broken"]').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('[data-aura-broken-row]').first().waitFor({ timeout: 10000 });
    await page.evaluate(() => window.__auraShot.editHistory(true));

    // Open from the row of the switch datapoint — the dialog starts prefilled.
    const row = page.locator('[data-aura-broken-row]', { hasText: 'sw' }).filter({ hasText: 'datapoint' }).first();
    await row.locator('[data-aura-broken-replace]').click();
    const dlg = page.locator('[data-aura-dp-replace]');
    await dlg.waitFor({ timeout: 5000 });
    check('prefilled with the broken id', (await dlg.locator('[data-aura-dp-replace-from]').inputValue()) === OLD);
    // Outside the editor no tab is on screen — layout / tab are greyed, with the reason.
    check(
        'overview: layout and tab scope greyed out',
        (await dlg.locator('[data-aura-dp-replace-scope="layout"]').isDisabled()) &&
            (await dlg.locator('[data-aura-dp-replace-scope="tab"]').isDisabled()),
    );
    check('overview: the reason is shown', (await dlg.locator('.aura-cfg-unavailable-reason').count()) === 1);
    check(
        'overview: searches everywhere',
        (await dlg.locator('[data-aura-dp-replace-scope="all"]').getAttribute('aria-checked')) === 'true',
    );

    // Uses are listed before a target is typed.
    const fields = async () =>
        dlg
            .locator('[data-aura-dp-replace-row]')
            .evaluateAll((els) => els.map((e) => e.getAttribute('data-aura-dp-replace-row')));
    const before = await fields();
    check('uses listed without a target', before.length === 5, JSON.stringify(before));
    check('boundary: …licht0 is not a hit', !(await dlg.innerText()).includes(`${OLD}0`));

    await dlg.locator('[data-aura-dp-replace-to]').fill(NEW);
    await page.waitForTimeout(700); // debounced existence check
    const text = await dlg.innerText();
    check('?path kept in preview', text.includes(`${NEW}?on`), text);
    check('group child and popup listed', text.includes('child') && text.includes('Popup Pop'), text);
    check(
        'no missing warning for an existing target',
        (await dlg.locator('[data-aura-dp-replace-missing]').count()) === 0,
    );

    // Untick the list row; apply the rest.
    await dlg.locator('[data-aura-dp-replace-row="options.entries[0].id"] input[type=checkbox]').uncheck();
    check(
        'count follows the selection',
        (await dlg.locator('[data-aura-dp-replace-count]').innerText()).startsWith('4'),
    );
    const histBefore = await page.evaluate(() => window.__auraShot.history().undo);
    await dlg.locator('[data-aura-dp-replace-apply]').click();
    await dlg.locator('[data-aura-dp-replace-done]').waitFor({ timeout: 3000 });

    const state = await page.evaluate(() => ({
        sw: window.__auraShot.widgetConfig('sw'),
        ten: window.__auraShot.widgetConfig('ten'),
        list: window.__auraShot.widgetConfig('list'),
        child: window.__auraShot.groupDefChildren('G1'),
        pw: window.__auraShot.popupViewWidgets('V1'),
        hist: window.__auraShot.history(),
    }));
    check('datapoint replaced', state.sw.datapoint === NEW, state.sw.datapoint);
    check('option with ?path replaced', state.sw.options.statusDp === `${NEW}?on`, state.sw.options.statusDp);
    check('look-alike untouched', state.ten.datapoint === `${OLD}0`);
    check('unticked row untouched', state.list.options.entries[0].id === OLD);
    check('group child replaced', state.child?.[0]?.datapoint === NEW);
    check('popup widget replaced', state.pw?.[0]?.datapoint === NEW);
    check(
        'one undo step for all stores',
        state.hist.undo === histBefore + 1 && state.hist.keys[0].length === 3,
        JSON.stringify(state.hist),
    );

    // Close and undo.
    await dlg
        .getByRole('button', { name: /Schließen|Close/ })
        .last()
        .click();
    await page.evaluate(() => window.__auraShot.undo());
    const back = await page.evaluate(() => ({
        sw: window.__auraShot.widgetConfig('sw').datapoint,
        child: window.__auraShot.groupDefChildren('G1')?.[0]?.datapoint,
        pw: window.__auraShot.popupViewWidgets('V1')?.[0]?.datapoint,
    }));
    check('undo restores every store', back.sw === OLD && back.child === OLD && back.pw === OLD, JSON.stringify(back));

    // Editor toolbar entry opens on the current tab.
    await page.evaluate(() => {
        window.location.hash = '#/admin/editor';
    });
    await page.locator('[data-aura-dp-replace-open]').click({ timeout: 15000 });
    await dlg.waitFor({ timeout: 5000 });
    check(
        'editor: scope defaults to the current tab',
        (await dlg.locator('[data-aura-dp-replace-scope="tab"]').getAttribute('aria-checked')) === 'true',
    );
    check(
        'editor: buttons name the open layout and tab',
        (await dlg.locator('[data-aura-dp-replace-scope="layout"]').innerText()).includes('Haus') &&
            (await dlg.locator('[data-aura-dp-replace-scope="tab"]').innerText()).includes('Wohnen'),
    );
    check('editor: no greyed scope', (await dlg.locator('.aura-cfg-unavailable-reason').count()) === 0);
    await dlg.locator('[data-aura-dp-replace-from]').fill(OLD);
    const tabRows = await fields();
    check('editor: tab scope drops the popup', tabRows.length === 4, JSON.stringify(tabRows));

    check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
} finally {
    await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
