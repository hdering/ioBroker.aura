// Eigene CSS-Klassen je Widget (#1083): options.cssClass landet als Klassen an der
// Karte (.aura-widget), ungültige Namen werden verworfen, und das Feld im Abschnitt
// „Erweitert" schreibt die Option bzw. löscht sie bei leerer Eingabe.
//
//   npm run dev            (oder AURA_BASE setzen)
//   node tools/tests/css-class-option.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';

let failed = 0;
const check = (ok, name, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
const settle = (ms = 600) => page.waitForTimeout(ms);

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
await page.evaluate(() => window.__auraShot.unfoldSections());

const widgets = [
    {
        id: 'w-cls',
        type: 'value',
        title: 'Klassen',
        datapoint: '0_userdata.0.x',
        gridPos: { x: 0, y: 0, w: 4, h: 3 },
        options: { cssClass: 'kachel-gross, .wichtig 1kaputt kachel-gross' },
    },
    {
        id: 'w-grp',
        type: 'group',
        title: 'Gruppe',
        gridPos: { x: 4, y: 0, w: 4, h: 3 },
        options: { cssClass: 'wichtig' },
    },
    {
        id: 'w-none',
        type: 'value',
        title: 'Ohne',
        datapoint: '0_userdata.0.x',
        gridPos: { x: 8, y: 0, w: 4, h: 3 },
        options: {},
    },
];
await page.evaluate((w) => window.__auraShot.showWidgets(w), widgets);
await settle(1200);

const card = (id) => page.locator(`[data-aura-widget="${id}"]`).first();
const classes = (id) =>
    card(id).evaluate((el) => {
        const box = el.closest('.aura-widget') ?? el.querySelector('.aura-widget') ?? el;
        return [...box.classList];
    });

const c1 = await classes('w-cls');
check(c1.includes('kachel-gross') && c1.includes('wichtig'), 'own classes on the card', c1.join(' '));
check(!c1.some((c) => c.includes('kaputt')), 'invalid name dropped', c1.join(' '));
check(c1.filter((c) => c === 'kachel-gross').length === 1, 'duplicates removed');
check(c1.includes('aura-widget-w-cls') && c1.includes('aura-widget-type-value'), 'built-in classes stay');
const c2 = await classes('w-grp');
check(c2.includes('wichtig'), 'group gets the class too', c2.join(' '));
check((await page.locator('.aura-widget.wichtig').count()) === 2, 'one class addresses several widgets');

// ── Editor field ──────────────────────────────────────────────────────────────
await page.evaluate(() => window.__auraShot.setEditMode(true));
await settle();
await card('w-none').hover();
await card('w-none').locator('.aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
await settle();
const dlg = page.locator('.aura-widget-edit-modal');
const input = dlg.locator('[data-css-class-input]');
check((await input.count()) === 1, 'Erweitert offers the class field');
await input.evaluate((e) => e.closest('details')?.setAttribute('open', ''));
await input.fill('meine-klasse');
await settle();
let opts = await page.evaluate(() => window.__auraShot.widgetOptions('w-none'));
check(opts?.cssClass === 'meine-klasse', 'typing writes options.cssClass', JSON.stringify(opts));
check(await dlg.locator('[data-css-class-field]').getByText('.aura-widget-w-none').count(), 'hint names the id class');
await input.fill('2x');
await settle();
check((await dlg.locator('[data-css-class-field]').getByText('2x').count()) > 0, 'invalid name is reported');
await input.fill('');
await settle();
opts = await page.evaluate(() => window.__auraShot.widgetOptions('w-none'));
check(opts?.cssClass === undefined, 'emptying removes the option', JSON.stringify(opts));

check(pageErrors.length === 0, 'no page errors', pageErrors.join(' | '));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall ok');
process.exit(failed ? 1 : 0);
