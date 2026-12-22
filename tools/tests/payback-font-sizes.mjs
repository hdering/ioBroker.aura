// Amortisation widget: own font size per element (percentFontSize, valueFontSize,
// totalFontSize, dateFontSize, detailFontSize, labelFontSize), in px, per layout.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/payback-font-sizes.mjs [--shots <dir>]
//
// Checked: the HTML layouts draw the px size, the ring converts px into its viewBox
// units (the text is that size on screen whatever the widget's size), an unset size
// keeps the layout's, and the editor lists the elements of the current layout in the
// bottom "Optik" section with the others greyed out.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const shotsArg = process.argv.indexOf('--shots');
const SHOTS = shotsArg > 0 ? process.argv[shotsArg + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failed = 0;
const check = (ok, name, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const DP = {
    wr1: 'javascript.0.aura_test.payback.wr1',
    exp: 'javascript.0.aura_test.payback.export',
};
const full = {
    startDate: '2015-05-01',
    costs: [{ id: 'c1', label: 'PV-Anlage', date: '2015-04-20', amount: 18000 }],
    producers: [{ id: 'wr1', datapoint: DP.wr1, label: 'WR1', unit: 'Wh' }],
    exportCounter: { id: 'exp', datapoint: DP.exp, label: 'Einspeisung', unit: 'Wh' },
    price: 0.3,
    feedIn: 0.12,
};
const widget = (id, layout, options, gridPos) => ({
    id,
    type: 'payback',
    title: 'Amortisation',
    datapoint: '',
    layout,
    gridPos,
    options,
});

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
await page.evaluate(() => window.__auraShot.unfoldSections());
await page.evaluate((dp) => {
    const values = { [dp.wr1]: 40000000, [dp.exp]: 30000000 };
    window.__auraShot.mockServerState(values);
    window.__auraShot.mock(values);
}, DP);

const sized = {
    ...full,
    percentFontSize: 20,
    valueFontSize: 30,
    totalFontSize: 15,
    dateFontSize: 10,
    detailFontSize: 9,
};
await page.evaluate(
    (w) => window.__auraShot.showWidgets(w, { gridRowHeight: 20, gridSnapX: 20 }),
    [
        widget('w-def', 'default', full, { x: 0, y: 0, w: 16, h: 9 }),
        widget('w-own', 'default', sized, { x: 17, y: 0, w: 16, h: 9 }),
        widget('w-dial', 'dial', sized, { x: 0, y: 10, w: 12, h: 14 }),
        widget('w-dial-big', 'dial', sized, { x: 13, y: 10, w: 20, h: 22 }),
    ],
);
await page.waitForTimeout(1500);

const px = (sel) =>
    page
        .locator(sel)
        .first()
        .evaluate((e) => parseFloat(getComputedStyle(e).fontSize));

check((await px('[data-aura-widget="w-def"] [data-aura-payback-savings]')) === 24, 'default keeps 24 px');
check((await px('[data-aura-widget="w-own"] [data-aura-payback-savings]')) === 30, 'own amount size 30 px');
check((await px('[data-aura-widget="w-own"] [data-aura-payback-date]')) === 10, 'own date size 10 px');
const details = await page
    .locator('[data-aura-widget="w-own"] .flex-wrap')
    .first()
    .evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
check(details === 9, 'own detail size 9 px', String(details));

// Ring: the percentage drawn at 20 px on screen in both sizes of the widget.
const ringPx = (id) =>
    page.locator(`[data-aura-widget="${id}"] [data-aura-payback-savings]`).evaluate((e) => {
        const svg = e.ownerSVGElement;
        const r = svg.getBoundingClientRect();
        const unit = Math.min(r.width / 100, r.height / 92);
        return parseFloat(e.getAttribute('font-size')) * unit;
    });
const small = await ringPx('w-dial');
const big = await ringPx('w-dial-big');
check(Math.abs(small - 20) < 0.5, 'ring percentage 20 px in a small widget', small.toFixed(2));
check(Math.abs(big - 20) < 0.5, 'ring percentage 20 px in a big widget', big.toFixed(2));
if (SHOTS)
    await page.screenshot({
        path: join(SHOTS, 'payback-font-sizes.png'),
        clip: { x: 0, y: 0, width: 900, height: 760 },
    });

// ── Editor ───────────────────────────────────────────────────────────────────
await page.evaluate(() => window.__auraShot.setEditMode(true));
await page.waitForTimeout(600);
const card = page.locator('[data-aura-widget="w-dial"]').first();
await card.hover();
await card.locator('.aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
await page.waitForTimeout(600);
const dlg = page.locator('.aura-widget-edit-modal');
const fields = dlg.locator('[data-aura-config-section="frame-look"] [data-payback-font-fields]');
check((await fields.count()) === 1, 'font sizes sit in the bottom Optik section');
const greyed = await fields
    .locator('fieldset[disabled] [data-payback-font]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-payback-font')));
check(
    JSON.stringify(greyed) === '["detailFontSize","labelFontSize"]',
    'dial greys out the elements it does not draw',
    JSON.stringify(greyed),
);
const pctIn = fields.locator('[data-payback-font="percentFontSize"]');
await pctIn.fill('24');
await page.waitForTimeout(400);
let opts = await page.evaluate(() => window.__auraShot.widgetOptions('w-dial'));
check(opts?.percentFontSize === 24, 'typing writes percentFontSize', String(opts?.percentFontSize));
await pctIn.fill('');
await page.waitForTimeout(400);
opts = await page.evaluate(() => window.__auraShot.widgetOptions('w-dial'));
check(opts?.percentFontSize === undefined, 'emptying removes it');

check(pageErrors.length === 0, 'no page errors', pageErrors.join(' | '));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall ok');
process.exit(failed ? 1 : 0);
