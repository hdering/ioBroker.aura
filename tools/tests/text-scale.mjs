// Schriftgröße je Widget: options.textSize (px des normalen Texts) skaliert die Texte einer
// Karte zusätzlich zur Schriftskalierung des Layouts, ohne die anderen Widgets.
//
//   npm run dev            (oder AURA_BASE setzen)
//   node tools/tests/text-scale.mjs
//
// Geprüft: Titel und Wert schrumpfen um den Faktor, ein Widget ohne Option bleibt
// gleich, --ui-scale bleibt (Bedienelemente wachsen/schrumpfen nicht mit), und das
// Feld im Abschnitt „Optik" schreibt die Option bzw. löscht sie bei leerer Eingabe; hat der Typ
// schon einen eigenen „Optik"-Abschnitt, steht es dort und es gibt keinen zweiten (#1128).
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
        id: 'w-small',
        type: 'value',
        title: 'Klein',
        datapoint: '0_userdata.0.x',
        gridPos: { x: 0, y: 0, w: 4, h: 3 },
        options: { textSize: 12 },
    },
    {
        id: 'w-def',
        type: 'value',
        title: 'Standard',
        datapoint: '0_userdata.0.x',
        gridPos: { x: 4, y: 0, w: 4, h: 3 },
        options: {},
    },
    {
        id: 'w-lock',
        type: 'lock',
        title: 'Schloss',
        datapoint: '0_userdata.0.x',
        gridPos: { x: 8, y: 0, w: 4, h: 3 },
        options: {},
    },
];
await page.evaluate((w) => window.__auraShot.showWidgets(w, { widgetPadding: 16 }), widgets);
await settle(1200);

const card = (id) => page.locator(`[data-aura-widget="${id}"]`).first();
const look = (id) =>
    card(id).evaluate((el) => {
        const box = el.closest('.aura-widget') ?? el.querySelector('.aura-widget') ?? el;
        const cs = getComputedStyle(box);
        const sizes = [...box.querySelectorAll('[class*="text-"]')]
            .filter((n) => n.textContent.trim() && n.children.length === 0)
            .map((n) => parseFloat(getComputedStyle(n).fontSize));
        return {
            fs: cs.getPropertyValue('--font-scale').trim(),
            ui: cs.getPropertyValue('--ui-scale').trim(),
            sizes,
        };
    });

const small = await look('w-small');
const def = await look('w-def');
const F = 12 / 14;
check(Math.abs(parseFloat(small.fs) - F) < 1e-6, 'own --font-scale = textSize / 14', JSON.stringify(small));
check(small.ui === '1', '--ui-scale pinned, controls keep their size', JSON.stringify(small));
check(def.fs === '1', 'a widget without the option keeps the layout scale', JSON.stringify(def));
const maxSmall = Math.max(...small.sizes);
const maxDef = Math.max(...def.sizes);
check(
    small.sizes.length > 0 && Math.abs(maxSmall / maxDef - F) < 0.06,
    'texts shrink by the factor',
    `${maxSmall} vs ${maxDef}`,
);

// ── Editor field ──────────────────────────────────────────────────────────────
await page.evaluate(() => window.__auraShot.setEditMode(true));
await settle();
await card('w-def').hover();
await card('w-def').locator('.aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
await settle();
const dlg = page.locator('.aura-widget-edit-modal');
const input = dlg.locator('[data-text-scale-input]');
check((await input.count()) === 1, 'the Optik section offers the text size field');
check((await input.getAttribute('placeholder')) === '14', 'placeholder shows the base size');
const inOptik = await input.evaluate((e) =>
    e.closest('[data-aura-config-section]')?.getAttribute('data-aura-config-section'),
);
// The value widget has an Optik section of its own — the field joins it (#1128).
check(inOptik === 'look', "field sits in the value widget's Optik section", String(inOptik));
await input.evaluate((e) => e.closest('details')?.setAttribute('open', ''));
await input.fill('16');
await settle();
let opts = await page.evaluate(() => window.__auraShot.widgetOptions('w-def'));
check(opts?.textSize === 16, 'typing writes options.textSize', JSON.stringify(opts));
await input.fill('');
await settle();
opts = await page.evaluate(() => window.__auraShot.widgetOptions('w-def'));
check(opts?.textSize === undefined, 'emptying removes the option', JSON.stringify(opts));

// ── A type with its own "Optik" section: the field joins it, no second "Optik" (#1128) ──
await page.keyboard.press('Escape');
await settle();
await card('w-lock').hover();
await card('w-lock').locator('.aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
await settle();
const optikTitles = await dlg
    .locator('[data-aura-config-section] > summary')
    .evaluateAll((els) => els.filter((e) => e.textContent.trim().toLowerCase().startsWith('optik')).length);
check(optikTitles === 1, 'only one Optik section', String(optikTitles));
const lockInput = dlg.locator('[data-text-scale-input]');
check((await lockInput.count()) === 1, 'the text size field is there once');
const lockSection = await lockInput.evaluate((e) =>
    e.closest('[data-aura-config-section]')?.getAttribute('data-aura-config-section'),
);
check(lockSection === 'look', "field sits in the type's own Optik section", String(lockSection));

check(pageErrors.length === 0, 'no page errors', pageErrors.join(' | '));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall ok');
process.exit(failed ? 1 : 0);
