// UI test for the code editor of the HTML widget's static HTML (issue #1103):
// CodeMirror in HTML mode instead of the plain textarea, "Format" keeps the
// datapoint placeholders intact, a syntax error is reported with its line,
// completion of the frame's window.aura API inside <script>, and the API
// example buttons still append to the editor.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --host 127.0.0.1 --port 5199
//   AURA_BASE=http://127.0.0.1:5199 node tools/tests/html-code-editor-ui.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://127.0.0.1:5199';
const SHOT = process.env.AURA_SHOT; // optional screenshot path
const ID = 'w-html';

let passed = 0;
let failed = 0;
const check = (label, ok, detail = '') => {
    if (ok) passed++;
    else failed++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot, null, { timeout: 30000 });
await page.evaluate((id) => {
    window.__auraShot.showWidgets(
        [
            {
                id,
                type: 'html',
                title: 'HTML',
                datapoint: '',
                gridPos: { x: 0, y: 0, w: 6, h: 6 },
                options: {
                    htmlContent:
                        "<div style=\"color:{{ 0_userdata.0.Netz < 0 ? '#0f0' : '#f00' }}\"><b>{0_userdata.0.Temp;round(1)}</b> °C</div><p>Summe {a:0_userdata.0.A;b:0_userdata.0.B;a + b} W</p>",
                },
            },
        ],
        { editMode: true },
    );
    window.__auraShot.setEditMode(true);
}, ID);
await page.waitForTimeout(500);
await page.evaluate(() => window.__auraShot.unfoldSections());
await page.locator(`.aura-widget-${ID} .aura-edit-chrome button`).first().click();
await page.locator('button:text-is("Bearbeiten")').click();
await page.waitForTimeout(400);
await page.evaluate(() => window.__auraShot.unfoldSections());

const editor = page.locator('[data-code-editor="codemirror"]');
await editor.waitFor({ timeout: 15000 });
check('static HTML uses the CodeMirror editor', (await editor.count()) === 1);
check('no plain textarea left', (await page.locator('textarea[placeholder*="<b>"]').count()) === 0);

const opts = () => page.evaluate((id) => window.__auraShot.widgetOptions(id), ID);
const docText = () =>
    page.evaluate(() =>
        document.querySelector('[data-code-editor="codemirror"] .cm-editor').auraView.state.doc.toString(),
    );

// Syntax highlighting: tag names get their own token class.
check('HTML is highlighted', (await editor.locator('.cm-content span').count()) > 3);

// ── Format ──
await editor.locator('button', { hasText: 'Formatieren' }).click();
await page.waitForFunction(
    () => document.querySelector('[data-code-editor="codemirror"] .cm-editor').auraView.state.doc.lines > 2,
    null,
    { timeout: 15000 },
);
const formatted = await docText();
check('format puts the blocks on their own lines', formatted.split('\n').length >= 3, JSON.stringify(formatted));
check(
    'format keeps all placeholders',
    formatted.includes("{{ 0_userdata.0.Netz < 0 ? '#0f0' : '#f00' }}") &&
        formatted.includes('{0_userdata.0.Temp;round(1)}') &&
        formatted.includes('{a:0_userdata.0.A;b:0_userdata.0.B;a + b}'),
);
await page.waitForTimeout(400);
check('formatted HTML is saved to the widget', (await opts())?.htmlContent === formatted);

// ── Syntax error ──
await page.evaluate(() => {
    const v = document.querySelector('[data-code-editor="codemirror"] .cm-editor').auraView;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '<p>ok</p>\n<div><span>x</div>' } });
});
await editor.locator('button', { hasText: 'Formatieren' }).click();
const alert = editor.locator('[role="alert"]');
await alert.waitFor({ timeout: 15000 });
check('syntax error names line 2', (await alert.innerText()).includes('Zeile 2'), await alert.innerText());

// ── Completion of the frame API in <script> ──
await page.evaluate(() => {
    const v = document.querySelector('[data-code-editor="codemirror"] .cm-editor').auraView;
    const text = '<script>\n  aura.\n</script>';
    v.dispatch({
        changes: { from: 0, to: v.state.doc.length, insert: text },
        selection: { anchor: text.indexOf('aura.') + 5 },
    });
    v.focus();
});
await page.keyboard.press('Control+Space');
const list = page.locator('.cm-tooltip-autocomplete li');
await list.first().waitFor({ timeout: 5000 });
const labels = await list.allInnerTexts();
check(
    'aura. in <script> offers the frame API',
    ['setState', 'toggle', 'getState', 'subscribe', 'sendTo'].every((n) => labels.some((l) => l.includes(n))),
    labels.join(' | '),
);
check('frame API only (no dashboard-only calls)', labels.length === 5, String(labels.length));
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('Escape closes the completion list', (await list.count()) === 0);
check('… but not the edit dialog', (await editor.count()) === 1);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('Escape in the editor never closes the dialog', (await editor.count()) === 1);

// ── API examples still append ──
await page.evaluate(() => {
    const v = document.querySelector('[data-code-editor="codemirror"] .cm-editor').auraView;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '<p>a</p>' } });
});
await page.waitForTimeout(300);
const exampleBtn = page.locator('button:has-text("Beispiele zum Einfügen")').first();
if ((await exampleBtn.count()) > 0) {
    await exampleBtn.click();
    const insert = page.locator('button:text-is("Einfügen")').first();
    if ((await insert.count()) > 0) {
        await insert.click();
        await page.waitForTimeout(400);
        const t = await docText();
        check('API example appended in the editor', t.startsWith('<p>a</p>\n') && t.length > 10, JSON.stringify(t));
    } else console.log('  (no insert button found — example check skipped)');
} else console.log('  (no examples button found — example check skipped)');

if (SHOT) {
    await editor.locator('button', { hasText: 'Formatieren' }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: SHOT });
}

await browser.close();
console.log(`\nhtml-code-editor-ui: ${passed}/${passed + failed} passed\n`);
process.exit(failed ? 1 : 0);
