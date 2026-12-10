// Font size of the row name and the row value in the static and the dynamic list:
// list-wide (options.labelFontSize / valueFontSize), per row (entries[].fontSize /
// valueFontSize, the row wins) — in every layout that draws both.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/list-font-sizes.mjs
//
// Asked for in the forum: the name size could be set per row, the value had a
// fixed size. Values are injected through the screenshot harness — no write.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const DP = 'demo.value';
const MOCK = { [DP]: { val: 21.5, unit: '°C' } };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });

const widget = (type, layout, options) => ({
    id: 'fs',
    type,
    title: 'Schrift',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 8, h: 200 },
    options,
    ...(layout !== 'default' ? { layout } : {}),
});

/** Font size (px) of the innermost element whose own text is `text`. */
async function sizeOf(text) {
    return page.evaluate((text) => {
        const all = [...document.querySelectorAll('.react-grid-item *, [data-widget-id] *')];
        const hit = all.find(
            (el) =>
                [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() === text) ||
                (el.children.length === 0 && el.textContent.trim() === text),
        );
        return hit ? parseFloat(getComputedStyle(hit).fontSize) : null;
    }, text);
}

let failed = 0;
const expect = (what, got, want) => {
    const ok = got === want;
    if (!ok) failed++;
    console.log(`${ok ? '✓' : '✗'} ${what}: ${got} px${ok ? '' : ` (erwartet ${want})`}`);
};

// Offline the harness may show the placeholder dash instead of the mocked value —
// the size is what is checked, not the text.
const VALUE_RE = '^(–|21[.,]5)';
for (const type of ['list', 'autolist']) {
    for (const layout of ['default', 'compact', 'card', 'minimal']) {
        const entries = [
            { id: DP, label: 'Global' },
            { id: DP, label: 'Eigene', fontSize: 15, valueFontSize: 31 },
        ];
        await page.evaluate(
            ({ cfg, mock }) => {
                window.__auraShot.mock(mock);
                window.__auraShot.showWidgets([cfg], { editMode: false });
            },
            { cfg: widget(type, layout, { entries, labelFontSize: 13, valueFontSize: 23 }), mock: MOCK },
        );
        await page.waitForTimeout(300);
        expect(`${type}/${layout} Name global`, await sizeOf('Global'), 13);
        expect(`${type}/${layout} Name pro Zeile`, await sizeOf('Eigene'), 15);
        const values = await page.evaluate((re) => {
            const rx = new RegExp(re);
            return [...document.body.querySelectorAll('span, div, p, button')]
                .filter((el) => el.children.length === 0 && rx.test(el.textContent.trim()))
                .map((el) => parseFloat(getComputedStyle(el).fontSize));
        }, VALUE_RE);
        expect(`${type}/${layout} Wert global`, values[0] ?? null, 23);
        expect(`${type}/${layout} Wert pro Zeile`, values[1] ?? null, 31);
    }
}

if (pageErrors.length) {
    failed++;
    console.log('✗ Seitenfehler:', pageErrors);
}
await browser.close();
console.log(failed ? `\n${failed} fehlgeschlagen` : '\nalle bestanden');
process.exit(failed ? 1 : 0);
