// UI test for the code inputs of the custom CSS / JS tabs (issue #1084): the
// "Format" button and Shift+Alt+F, native undo of a format, syntax errors with a
// clickable line, Tab / Shift+Tab indenting, Enter keeping the indentation,
// Escape releasing Tab, and the height growing with the content.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --host 127.0.0.1 --port 5199
//   AURA_BASE=http://127.0.0.1:5199 node tools/tests/code-format-ui.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://127.0.0.1:5199';

const LAYOUTS = [
    {
        id: 'layout-a',
        name: 'Tablet',
        slug: 'tablet',
        sections: [
            {
                id: 'home',
                name: 'Home',
                slug: 'home',
                tabs: [{ id: 'home', name: 'Home', slug: 'home', widgets: [] }],
                activeTabId: 'home',
            },
        ],
        activeSectionId: 'home',
    },
];

let passed = 0;
let failed = 0;
const check = (ok, label, detail = '') => {
    if (ok) passed++;
    else failed++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));

async function open(tab) {
    await page.goto('about:blank');
    await page.goto(`${BASE}/?shot=1#/admin/css-js?tab=${tab}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await page.evaluate((LAYOUTS) => {
        window.__auraShot.mock({});
        window.__auraShot.seed({ layouts: LAYOUTS, activeLayoutId: 'layout-a' });
    }, LAYOUTS);
    await page.waitForTimeout(500);
}

await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate(() =>
    localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
);

const ta = page.locator('textarea.aura-code-input');
const formatBtn = page.getByRole('button', { name: 'Formatieren' });
const value = () => ta.inputValue();
const caret = () => ta.evaluate((el) => [el.selectionStart, el.selectionEnd]);

// ── 1. CSS: format button, undo, shortcut ────────────────────────────────────
console.log('\n1. CSS format');
await open('css');
check(await ta.isVisible(), 'code input is shown');
check(await formatBtn.isDisabled(), 'format button disabled while empty');
await ta.fill('.a{color:red;top:0}');
await formatBtn.click();
await page.waitForFunction(() => document.querySelector('textarea.aura-code-input')?.value.includes('\n'), null, {
    timeout: 15000,
});
check(
    (await value()) === '.a {\n  color: red;\n  top: 0;\n}\n',
    'button formats the CSS',
    JSON.stringify(await value()),
);
check(await page.getByText('Formatiert').isVisible(), 'success note shown');
await ta.focus();
await page.keyboard.press('Control+z');
check((await value()) === '.a{color:red;top:0}', 'Ctrl+Z undoes the whole format', JSON.stringify(await value()));
await page.keyboard.press('Shift+Alt+F');
await page.waitForFunction(() => document.querySelector('textarea.aura-code-input')?.value.includes('\n'), null, {
    timeout: 15000,
});
check((await value()).startsWith('.a {\n'), 'Shift+Alt+F formats too');
const stored = await page.evaluate(() => JSON.stringify(window.localStorage));
check(stored.includes('color: red;'), 'formatted CSS reaches the store');

// ── 2. Syntax error ──────────────────────────────────────────────────────────
console.log('\n2. syntax error');
await ta.fill('.a { color: red; }\n\n.b {\n  top: 1px;\n');
await formatBtn.click();
const alert = page.getByRole('alert');
await alert.waitFor({ timeout: 15000 });
check((await alert.innerText()).includes('Syntaxfehler'), 'error is shown', await alert.innerText());
check((await value()).endsWith('top: 1px;\n'), 'text is left untouched on error');
check((await ta.getAttribute('aria-invalid')) === 'true', 'input is marked invalid');
const lineBtn = alert.getByRole('button', { name: /Zeile \d+/ });
check((await lineBtn.count()) === 1, 'error names a line');
await lineBtn.click();
const [s] = await caret();
const lineNo = Number(/Zeile (\d+)/.exec(await lineBtn.innerText())[1]);
const startOfLine = (await value())
    .split('\n')
    .slice(0, lineNo - 1)
    .reduce((n, l) => n + l.length + 1, 0);
check(s === startOfLine, 'clicking the line selects it in the input', `${s} vs ${startOfLine}`);
await ta.press('End');
await page.keyboard.type('x');
check((await alert.count()) === 0, 'typing clears the error');

// ── 3. Tab / Shift+Tab / Enter / Escape ──────────────────────────────────────
console.log('\n3. keyboard');
await ta.fill('.a {\ncolor: red;\ntop: 0;\n}');
// Select lines 2-3 and indent them.
await ta.evaluate((el) => el.setSelectionRange(5, 25));
await page.keyboard.press('Tab');
check(
    (await value()) === '.a {\n  color: red;\n  top: 0;\n}',
    'Tab indents the selected lines',
    JSON.stringify(await value()),
);
check(await ta.evaluate((el) => document.activeElement === el), 'focus stays in the input');
await page.keyboard.press('Shift+Tab');
check((await value()) === '.a {\ncolor: red;\ntop: 0;\n}', 'Shift+Tab outdents them', JSON.stringify(await value()));
await ta.evaluate((el) => el.setSelectionRange(4, 4));
await page.keyboard.press('Enter');
check((await value()).startsWith('.a {\n  \n'), 'Enter after "{" indents the new line', JSON.stringify(await value()));
await page.keyboard.type('x;');
await page.keyboard.press('Enter');
check((await value()).startsWith('.a {\n  x;\n  \n'), 'Enter keeps the indentation', JSON.stringify(await value()));
await page.keyboard.press('Escape');
await page.keyboard.press('Tab');
check(await ta.evaluate((el) => document.activeElement !== el), 'Escape, then Tab leaves the input');

// ── 4. Height grows with the content ─────────────────────────────────────────
console.log('\n4. auto height');
await ta.fill('.a {}');
const h0 = (await ta.boundingBox()).height;
await ta.fill(Array.from({ length: 40 }, (_, i) => `.c${i} { top: ${i}px; }`).join('\n'));
const h1 = (await ta.boundingBox()).height;
check(h1 > h0 + 200, 'input grows with 40 lines', `${h0} → ${h1}`);
await ta.fill(Array.from({ length: 400 }, (_, i) => `.c${i} { top: ${i}px; }`).join('\n'));
const h2 = (await ta.boundingBox()).height;
check(h2 <= 1000 * 0.7 + 4, 'growth stops at 70 % of the viewport', String(h2));

// ── 5. JS: @import header survives ───────────────────────────────────────────
console.log('\n5. JS format');
await open('js');
const sw = page.getByRole('switch').first();
if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
await ta.fill("@import url('https://cdn.test/a.js');\nfunction a(x){return x+1}");
await formatBtn.click();
await page.waitForFunction(
    () => document.querySelector('textarea.aura-code-input')?.value.includes('return x + 1'),
    null,
    { timeout: 15000 },
);
check(
    (await value()) === "@import url('https://cdn.test/a.js');\n\nfunction a(x) {\n  return x + 1;\n}\n",
    'JS formatted, @import kept',
    JSON.stringify(await value()),
);

await browser.close();
console.log(`\ncode-format-ui: ${passed}/${passed + failed} passed\n`);
process.exit(failed ? 1 : 0);
