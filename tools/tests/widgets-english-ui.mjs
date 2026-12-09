// Every widget type, drawn with the frontend on English: no page error, and no German
// text left in what the widgets draw by themselves (empty states, status lines, fallbacks).
// Widgets get no datapoints and no options, so this covers the texts a fresh widget shows.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/widgets-english-ui.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

// the widget types, read from the widget map
const mapSrc = fs.readFileSync(new URL('../../src-vis/components/widgets/widgetMap.ts', import.meta.url), 'utf8');
const TYPES = [...mapSrc.matchAll(/^\s{8}([a-zA-Z]+): [A-Z]\w+Widget,$/gm)].map((m) => m[1]);

// German that only German UI text contains (umlauts, ß, typical words)
const GERMAN = /[äöüÄÖÜß]|\b(keine?|nicht|konfiguriert|wählen|Datenpunkt|Lade|Warte|verbunden|Eintr(ag|äge)|Gerät)\b/i;
// what may stay: names that are the same in both languages, or user data
const ALLOWED = [/HmIP/];

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
// AURA_TEST_LANG=de shows the check catches German at all (it must fail then)
await page.evaluate((language) => window.__auraShot.setFrontend({ language }), process.env.AURA_TEST_LANG ?? 'en');

check('widget types found', TYPES.length > 40, `${TYPES.length}`);
for (const type of TYPES) {
    errors.length = 0;
    await page.evaluate(
        (type) =>
            window.__auraShot.showWidgets([
                { id: 'w', type, title: '', datapoint: '', gridPos: { x: 0, y: 0, w: 8, h: 8 }, options: {} },
            ]),
        type,
    );
    await page.waitForTimeout(400);
    const text = await page
        .locator('[data-aura-widget="w"]')
        .first()
        .innerText()
        .catch(() => '');
    const german = text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && GERMAN.test(l) && !ALLOWED.some((a) => a.test(l)));
    check(`${type}: English`, german.length === 0, german.slice(0, 3).join(' | '));
    check(`${type}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
}

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
