// Renaming and deleting a section from the editor's section bar: warning with the tab names,
// linked tabs elsewhere, blank sections, and the last section being locked.
//
//   npm run dev            (oder AURA_BASE setzen)
//   node tools/tests/section-delete-editor.mjs
//
// Admin via the screenshot harness — no real configuration is touched.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const results = [];
const check = (name, ok, detail = '') => {
    results.push(ok);
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const tab = (id, name, extra = {}) => ({ id, name, slug: id, widgets: [], ...extra });
const section = (id, name, tabs) => ({ id, name, slug: id, activeTabId: tabs[0].id, tabs });
const layout = (id, name, sections) => ({ id, name, slug: id, activeSectionId: sections[0].id, sections });
const widget = {
    id: 'w1',
    type: 'info',
    title: 'Lampe',
    datapoint: '',
    layout: 'default',
    gridPos: { x: 0, y: 0, w: 10, h: 6 },
    options: {},
};
const layouts = [
    layout('l1', 'Haus', [
        section('s-eg', 'EG', [tab('t-licht', 'Licht', { widgets: [widget] }), tab('t-heiz', 'Heizung')]),
        section('s-og', 'OG', [tab('t-bad', 'Bad', { widgets: [{ ...widget, id: 'w2' }] })]),
        section('s-leer', 'Leer', [tab('t-leer', 'Dashboard')]),
    ]),
    layout('l2', 'Tablet', [
        section('s-tab', 'Tab', [tab('t-link', 'Lichtkopie', { link: { sectionId: 's-eg', tabId: 't-licht' } })]),
    ]),
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.addInitScript(() =>
    localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
);
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
await page.evaluate((ls) => window.__auraShot.seed({ layouts: ls, activeLayoutId: 'l1' }), layouts);
await page.evaluate(() => {
    window.location.hash = '#/admin/editor?layout=l1&tab=t-licht';
});

const trash = (id) => page.locator(`[data-aura-section-delete="${id}"]`);
const dialog = page.getByTestId('section-delete-dialog');
const warning = page.getByTestId('section-delete-warning');
const confirm = page.getByTestId('section-delete-confirm');
await trash('s-eg').waitFor({ state: 'visible', timeout: 20000 });

const height = async (sel) => (await page.locator(sel).first().boundingBox()).height;
const chipH = await height('.aura-section-manage-chip');
const tabH = await height('.aura-tab-manage-row');
check('section chips are as tall as tab chips', Math.abs(chipH - tabH) < 0.5, `${chipH} / ${tabH}`);
const rowH = (sel) =>
    page
        .locator(sel)
        .first()
        .evaluate((el) => el.closest('.px-6').getBoundingClientRect().height);
const rows = [await rowH('.aura-section-manage-chip'), await rowH('.aura-tab-manage-row')];
check('both rows are equally tall', Math.abs(rows[0] - rows[1]) < 0.5, rows.join(' / '));
if (process.env.SHOT_BAR) await page.screenshot({ path: process.env.SHOT_BAR });
await page.locator('[data-aura-section-rename="s-eg"]').click();
const caret = () => page.evaluate(() => [document.activeElement.selectionStart, document.activeElement.selectionEnd]);
const secCaret = await caret();
check('the name is not selected', secCaret[0] === secCaret[1], secCaret.join('-'));
const editH = await height('[data-aura-section-rename-input]');
if (process.env.SHOT_EDIT) await page.screenshot({ path: process.env.SHOT_EDIT });
const rowEdit = await page
    .locator('[data-aura-section-rename-input]')
    .evaluate((el) => el.closest('.px-6').getBoundingClientRect().height);
check('the row keeps its height too', Math.abs(rowEdit - rows[0]) < 0.5, `${rowEdit} / ${rows[0]}`);
check('renaming keeps the height', Math.abs(editH - chipH) < 0.5, `${editH} / ${chipH}`);
await page.keyboard.press('Escape');

const input = page.locator('[data-aura-section-rename-input]');
const chip = (name) => page.getByRole('button', { name, exact: true });
const rename = async (id, name, key) => {
    await page.locator(`[data-aura-section-rename="${id}"]`).click();
    await input.fill(name);
    if (key === 'ok') await page.locator('[data-aura-section-rename-ok]').click();
    else if (key) await page.keyboard.press(key);
    else await page.getByText('Dashboard-Editor').last().click();
    await input.waitFor({ state: 'detached' });
};
await rename('s-og', 'Oben', 'Enter');
check('Enter renames', (await chip('Oben').count()) === 1 && (await chip('OG').count()) === 0);
await rename('s-og', 'Mitte', 'ok');
check('the check mark renames', (await chip('Mitte').count()) === 1);
await rename('s-og', 'Oben', 'Enter');
await rename('s-og', 'Falsch', 'Escape');
check('Escape keeps the name', (await chip('Oben').count()) === 1 && (await chip('Falsch').count()) === 0);
await rename('s-og', '   ', 'Enter');
check('a blank name is ignored', (await chip('Oben').count()) === 1);
await rename('s-og', 'Dach', null);
check('leaving the field renames', (await chip('Dach').count()) === 1);

await trash('s-eg').click();
await dialog.waitFor({ state: 'visible' });
const text = await warning.innerText();
check('warning names both tabs', text.includes('Licht') && text.includes('Heizung') && text.includes('2'), text);
check('linked tab elsewhere is named', text.includes('Tablet › Lichtkopie'), text);
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' });
check('Escape keeps the section', (await trash('s-eg').count()) === 1);

await trash('s-eg').click();
await confirm.click();
await trash('s-eg').waitFor({ state: 'detached' });
check('dialog closes after deleting', (await dialog.count()) === 0);
check(
    'the next section opens',
    await page
        .locator('.aura-tab-manage-row', { hasText: 'Bad' })
        .waitFor({ timeout: 5000 })
        .then(
            () => true,
            () => false,
        ),
);

await trash('s-leer').click();
await dialog.waitFor({ state: 'visible' });
check('a blank section has no warning', (await warning.count()) === 0);
await confirm.click();
await trash('s-leer').waitFor({ state: 'detached' });
check('the last section cannot be deleted', await trash('s-og').isDisabled());

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
