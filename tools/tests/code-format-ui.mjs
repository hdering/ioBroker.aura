// UI test for the code editor of the custom CSS / JS tabs (issue #1084):
// CodeMirror with highlighting, completion of Aura classes / variables / the
// window.aura API, search; plus the "Format" button and Shift+Alt+F, undo of a
// format, syntax errors with a clickable line, Tab / Shift+Tab, Enter keeping the
// indentation, Escape releasing Tab, and the height growing with the content.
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
                tabs: [
                    {
                        id: 'home',
                        name: 'Home',
                        slug: 'home',
                        widgets: [
                            {
                                id: 'w-lamp',
                                type: 'light',
                                title: 'Decke',
                                layout: 'default',
                                datapoint: 'demo.0.lamp',
                                options: { cssClass: 'kachel' },
                                gridPos: { x: 0, y: 0, w: 6, h: 4 },
                            },
                        ],
                    },
                ],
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
    await page.locator('[data-code-editor="codemirror"]').waitFor({ timeout: 30000 });
    await page.waitForTimeout(300);
}

await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate(() =>
    localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
);

const content = page.locator('.cm-content');
const formatBtn = page.getByRole('button', { name: 'Formatieren' });
// The EditorView hangs off .cm-editor as auraView (set by CodeMirrorEditor for tests).
const view = (fn, arg) =>
    content.evaluate(
        (el, [src, a]) => {
            const v = el.closest('.cm-editor').auraView;
            return new Function('v', 'a', src)(v, a);
        },
        [fn, arg],
    );
const value = () => view('return v.state.doc.toString()');
const setDoc = (text) =>
    view('v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: a }, userEvent: "input" })', text);
const setCaret = (anchor, head = anchor) =>
    view('v.dispatch({ selection: { anchor: a[0], head: a[1] } })', [anchor, head]);
const waitValue = (re) =>
    page.waitForFunction(
        (src) => new RegExp(src).test(document.querySelector('.cm-editor').auraView.state.doc.toString()),
        re.source,
        {
            timeout: 15000,
        },
    );
const completionLabels = () => page.locator('.cm-tooltip-autocomplete li .cm-completionLabel').allInnerTexts();

// ── 1. CSS editor basics ─────────────────────────────────────────────────────
console.log('\n1. CSS editor');
await open('css');
check(await content.isVisible(), 'CodeMirror editor is shown');
check(await page.locator('.cm-placeholder').isVisible(), 'placeholder shown while empty');
check(await formatBtn.isDisabled(), 'format button disabled while empty');
await setDoc('.a{color:red;top:0}');
await page.waitForTimeout(200);
check((await page.locator('.cm-line span').count()) >= 3, 'CSS is highlighted');
await page.locator('.cm-lineNumbers').first().waitFor();
check(await page.locator('.cm-lineNumbers').isVisible(), 'line numbers shown');

// ── 2. Format ────────────────────────────────────────────────────────────────
console.log('\n2. format');
await formatBtn.click();
await waitValue(/\n/);
check(
    (await value()) === '.a {\n  color: red;\n  top: 0;\n}\n',
    'button formats the CSS',
    JSON.stringify(await value()),
);
check(await page.getByText('Formatiert').isVisible(), 'success note shown');
await content.focus();
await page.keyboard.press('Control+z');
check((await value()) === '.a{color:red;top:0}', 'Ctrl+Z undoes the whole format', JSON.stringify(await value()));
await page.keyboard.press('Shift+Alt+F');
await waitValue(/^\.a \{\n/);
check((await value()).startsWith('.a {\n'), 'Shift+Alt+F formats too');
const stored = await page.evaluate(() => JSON.stringify(window.localStorage));
check(stored.includes('color: red;'), 'formatted CSS reaches the store');

// ── 3. Syntax error ──────────────────────────────────────────────────────────
console.log('\n3. syntax error');
await setDoc('.a { color: red; }\n\n.b {\n  top: 1px;\n');
await formatBtn.click();
const alert = page.getByRole('alert');
await alert.waitFor({ timeout: 15000 });
check((await alert.innerText()).includes('Syntaxfehler'), 'error is shown', await alert.innerText());
check((await value()).endsWith('top: 1px;\n'), 'text is left untouched on error');
check((await content.getAttribute('aria-invalid')) === 'true', 'editor is marked invalid');
check((await page.locator('.cm-lintRange-error').count()) === 1, 'faulty line is underlined in the editor');
const lineBtn = alert.getByRole('button', { name: /Zeile \d+/ });
const lineNo = Number(/Zeile (\d+)/.exec(await lineBtn.innerText())[1]);
await lineBtn.click();
const sel = await view(
    'const r = v.state.selection.main; return [v.state.doc.lineAt(r.from).number, r.from !== r.to || v.state.doc.lineAt(r.from).length === 0]',
);
check(sel[0] === lineNo && sel[1], 'clicking the line selects it in the editor', JSON.stringify(sel));
await page.keyboard.press('End');
await page.keyboard.type('x');
check((await alert.count()) === 0, 'typing clears the error panel');

// ── 3b. Live syntax check while typing (no Format needed) ────────────────────
console.log('\n3b. live syntax check');
await setDoc('.a { color: red; }\n.b { top: 1px; }}\n');
await page.locator('.cm-lintRange-error').waitFor({ timeout: 5000 });
check((await page.locator('.cm-lintRange-error').innerText()) === '}', 'stray "}" underlined without pressing Format');
check((await page.locator('.cm-lint-marker-error').count()) === 1, 'gutter marks the line');
check((await alert.count()) === 0, 'no error panel for the live check');
await page.locator('.cm-lintRange-error').hover();
await page.locator('.cm-tooltip-lint').waitFor({ timeout: 5000 });
check((await page.locator('.cm-tooltip-lint').innerText()).includes('Unexpected }'), 'hover shows the message');
await setDoc('.a { color: red; }\n.b { top: 1px; }\n');
await page.waitForFunction(() => !document.querySelector('.cm-lintRange-error'), null, { timeout: 5000 });
check(true, 'mark disappears once the CSS is valid again');
await setDoc('.a { color: red;\n');
await setCaret(17);
await page.locator('.cm-lint-marker-error').waitFor({ timeout: 5000 });
check(true, 'unclosed block at the end is marked');
// The line being typed is not judged while the cursor is on it.
await setDoc('.a {}\n');
await content.focus();
await setCaret(6);
await page.keyboard.type('.b { top: 0; }}');
await page.waitForTimeout(1300);
check((await page.locator('.cm-lintRange-error').count()) === 0, 'line under the cursor is not marked while typing');
await setCaret(0);
await page.locator('.cm-lintRange-error').waitFor({ timeout: 5000 });
check(true, 'leaving the line marks it');

// ── 4. Keyboard ──────────────────────────────────────────────────────────────
console.log('\n4. keyboard');
await setDoc('.a {\ncolor: red;\ntop: 0;\n}');
await content.focus();
await setCaret(5, 24);
await page.keyboard.press('Tab');
check(
    (await value()) === '.a {\n  color: red;\n  top: 0;\n}',
    'Tab indents the selected lines',
    JSON.stringify(await value()),
);
check(
    await content.evaluate((el) => el.contains(document.activeElement) || document.activeElement === el),
    'focus stays in the editor',
);
await page.keyboard.press('Shift+Tab');
check((await value()) === '.a {\ncolor: red;\ntop: 0;\n}', 'Shift+Tab outdents them', JSON.stringify(await value()));
await setDoc('.b {}');
await setCaret(4);
await page.keyboard.press('Enter');
check(
    /^\.b \{\n {2}\n?\}?/.test(await value()),
    'Enter inside "{}" indents the new line',
    JSON.stringify(await value()),
);
await page.keyboard.press('Escape');
await page.keyboard.press('Tab');
check(
    await content.evaluate((el) => !el.contains(document.activeElement) && document.activeElement !== el),
    'Escape, then Tab leaves the editor',
);

// ── 5. Completion ────────────────────────────────────────────────────────────
console.log('\n5. completion');
await setDoc('');
await content.focus();
await page.keyboard.type('.aura-tabs-b');
await page.locator('.cm-tooltip-autocomplete').waitFor({ timeout: 5000 });
check(
    (await completionLabels()).includes('.aura-tabs-bottom'),
    'Aura class offered',
    (await completionLabels()).slice(0, 5).join(', '),
);
await page.keyboard.press('Enter');
check((await value()) === '.aura-tabs-bottom', 'Enter inserts it', JSON.stringify(await value()));
await setDoc('');
await content.focus();
await page.keyboard.type('.kach');
await page.locator('.cm-tooltip-autocomplete').waitFor({ timeout: 5000 });
check((await completionLabels()).includes('.kachel'), 'own class of a widget offered');
await page.keyboard.press('Escape');
await setDoc('');
await content.focus();
await page.keyboard.type('.aura-widget-type-l');
await page.locator('.cm-tooltip-autocomplete').waitFor({ timeout: 5000 });
check((await completionLabels()).includes('.aura-widget-type-light'), 'widget type of the dashboard offered');
await page.keyboard.press('Escape');
await setDoc('.x { color: ');
await setCaret(12);
await page.keyboard.type('var(--acc');
await page.locator('.cm-tooltip-autocomplete').waitFor({ timeout: 5000 });
check((await completionLabels()).includes('--accent-green'), 'theme variable offered');
check(await page.locator('.cm-completionInfo').isVisible(), 'description shown next to the list');
await page.keyboard.press('Escape');
await setDoc('.x { top: 0');
await setCaret(11);
await page.keyboard.type('.5');
await page.waitForTimeout(400);
check((await page.locator('.cm-tooltip-autocomplete').count()) === 0, 'no class list after a number ("0.5")');
await page.keyboard.press('Control+f');
check(await page.locator('.cm-search').isVisible(), 'Ctrl+F opens search & replace');
await page.keyboard.press('Escape');

// Ctrl+Space with nothing typed: what fits the position.
const explicitAt = async (doc, pos) => {
    await setDoc(doc);
    await content.focus();
    await setCaret(pos);
    await page.keyboard.press('Control+Space');
    await page.locator('.cm-tooltip-autocomplete').waitFor({ timeout: 5000 });
    const labels = await completionLabels();
    await page.keyboard.press('Escape');
    return labels;
};
let labels = await explicitAt('', 0);
check(
    labels.includes('.kachel') && labels.every((l) => /^[.[]/.test(l)),
    'Ctrl+Space on an empty line: classes, own ones first',
);
labels = await explicitAt('.x { color:  }', 12);
check(labels[0]?.startsWith('var(--'), 'Ctrl+Space after "color:": theme variables first', labels[0]);
labels = await explicitAt('.x:', 3);
check(
    labels.includes(':hover') && !labels.includes('.aura-widget'),
    'after ".x:": pseudo-classes',
    labels.slice(0, 3).join(),
);
labels = await explicitAt('@media (max-width: 600px) {\n  \n}', 30);
check(labels.includes('.kachel') && labels.every((l) => /^[.[]/.test(l)), 'inside @media: classes again');

// ── 6. Height grows with the content ─────────────────────────────────────────
console.log('\n6. auto height');
const editorBox = page.locator('.cm-editor');
await setDoc('.a {}');
const h0 = (await editorBox.boundingBox()).height;
await setDoc(Array.from({ length: 40 }, (_, i) => `.c${i} { top: ${i}px; }`).join('\n'));
const h1 = (await editorBox.boundingBox()).height;
check(h1 > h0 + 200, 'editor grows with 40 lines', `${h0} → ${h1}`);
await setDoc(Array.from({ length: 400 }, (_, i) => `.c${i} { top: ${i}px; }`).join('\n'));
const h2 = (await editorBox.boundingBox()).height;
check(h2 <= 1000 * 0.7 + 4, 'growth stops at 70 % of the viewport', String(h2));

// ── 6b. Format button sits above the editor and stays visible ────────────────
console.log('\n6b. toolbar');
const toolbarBox = await page.getByTestId('code-toolbar').boundingBox();
check(
    toolbarBox.y + toolbarBox.height <= (await editorBox.boundingBox()).y + 1,
    'toolbar with Format sits above the editor',
);
// Scroll the page so the editor's top edge is gone: the toolbar sticks.
// A low window: the editor (max 70 % of it) plus the text above no longer fit.
await page.setViewportSize({ width: 1400, height: 420 });
await page.evaluate(() => {
    const ed = document.querySelector('.cm-editor');
    let el = ed.parentElement;
    while (el && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)))
        el = el.parentElement;
    const sc = el ?? document.scrollingElement;
    sc.scrollTop = sc.scrollHeight;
});
await page.waitForTimeout(200);
const btnBox = await formatBtn.boundingBox();
check(
    btnBox && btnBox.y >= 0 && btnBox.y + btnBox.height <= 420,
    'Format stays visible while scrolled',
    JSON.stringify(btnBox),
);
check(
    (await page.locator('.cm-editor').boundingBox()).y < (await page.getByTestId('code-toolbar').boundingBox()).y + 40,
    'editor top is scrolled under the toolbar (test is meaningful)',
);
await page.setViewportSize({ width: 1400, height: 1000 });

// ── 7. JS ────────────────────────────────────────────────────────────────────
console.log('\n7. JS');
await open('js');
check((await content.getAttribute('contenteditable')) === 'false', 'read-only while JS is off');
const sw = page.getByRole('switch').first();
if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
await page.waitForTimeout(200);
check((await content.getAttribute('contenteditable')) === 'true', 'editable once JS is on');
await setDoc('');
await content.focus();
await page.keyboard.type('window.aura.setS');
await page.locator('.cm-tooltip-autocomplete').waitFor({ timeout: 5000 });
check((await completionLabels()).includes('setState'), 'window.aura API offered');
check(
    (await page.locator('.cm-tooltip-autocomplete .cm-completionDetail').allInnerTexts()).some((d) =>
        d.includes('ack?'),
    ),
    'with its signature',
);
await page.keyboard.press('Escape');
await setDoc("@import url('https://cdn.test/a.js');\n\nconst = 1;\n");
await page.locator('.cm-lintRange-error').waitFor({ timeout: 5000 });
check(
    (await page.locator('.cm-lintRange-error').innerText()) === '=',
    'JS: live check marks "=" (line counted past @import)',
);
await setDoc("@import url('https://cdn.test/a.js');\nfunction a(x){return x+1}");
await formatBtn.click();
await waitValue(/return x \+ 1/);
check(
    (await value()) === "@import url('https://cdn.test/a.js');\n\nfunction a(x) {\n  return x + 1;\n}\n",
    'JS formatted, @import kept',
    JSON.stringify(await value()),
);

await browser.close();
console.log(`\ncode-format-ui: ${passed}/${passed + failed} passed\n`);
process.exit(failed ? 1 : 0);
