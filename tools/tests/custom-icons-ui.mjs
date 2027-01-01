// Own icons in the icon picker (#1064), in the browser.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --port 5199    (or set AURA_BASE)
//   AURA_BASE=http://localhost:5199 node tools/tests/custom-icons-ui.mjs
//
// The adapter side (lib/customIcons.js, set `aura` in lib/adapterIcons.js) is
// covered by tools/tests/adapter-icons.mjs; here the routes are played by the
// test and sendTo by the harness. Checked: the own set is its own source, an
// empty set says how to fill it, an upload sends folder/file and base64, the
// fresh icon appears, a coloured SVG keeps its colours, picking writes the id,
// and deleting asks first — naming how often the icon is used.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5199';

let pass = 0;
const fails = [];
const check = (ok, label, detail = '') => {
    if (ok) pass++;
    else fails.push(`${label}${detail ? ` — ${detail}` : ''}`);
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
};

const MONO =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#000"/></svg>';
/** What the "adapter" holds — the routes answer from it. */
let files = [];
let colored = [];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.route('**/adapter-icons/sets', (r) =>
    r.fulfill({
        json: {
            sets: [
                {
                    id: 'aura',
                    custom: true,
                    title: 'Eigene Icons',
                    license: '',
                    count: files.length,
                    folders: [...new Set(files.filter((f) => f.includes('/')).map((f) => f.split('/')[0]))],
                    multicolor: false,
                    raster: false,
                },
            ],
        },
    }),
);
await page.route('**/adapter-icons/list?*', (r) =>
    r.fulfill({ json: { set: 'aura', icons: files, titles: {}, colored, truncated: false } }),
);
await page.route('**/adapter-icons/file/aura/**', (r) =>
    r.fulfill({ body: MONO, headers: { 'Content-Type': 'image/svg+xml' } }),
);

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate(() => window.__auraShot.unfoldSections());
await page.evaluate(() => window.__auraShot.mockServerState({ 'demo.temp': { val: 21.5, unit: '°C' } }));
await page.evaluate(() => window.__auraShot.mockSendTo({ customIcons: { ok: true } }));
const settle = (ms = 600) => page.waitForTimeout(ms);

await page.evaluate(() =>
    window.__auraShot.showWidgets([
        {
            id: 'w-own',
            type: 'value',
            title: 'w-own',
            datapoint: 'demo.temp',
            layout: 'default',
            gridPos: { x: 0, y: 0, w: 8, h: 6 },
            options: { showTitle: true, showIcon: true, icon: 'iob:aura/start.svg' },
        },
    ]),
);
await settle(1000);
const card = page.locator('[data-aura-widget="w-own"]').first();

await page.evaluate(() => window.__auraShot.setEditMode(true));
await settle();
await card.hover();
await card.locator('.aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
await settle();
const dlg = page.locator('.aura-widget-edit-modal');
const openPicker = async () => {
    // Playwright counts the dialog's fields as hidden while it animates in, so the
    // button is clicked through the DOM (as in adapter-icons-ui).
    // Title and icon are set in the header dialog (#725).
    const pickBtn = page.locator('[data-head-icon] [data-icon-pick]');
    if (!(await pickBtn.count())) {
        await dlg
            .locator('[data-header-items-open]')
            .first()
            .evaluate((e) => e.click());
        await settle(800);
    }
    await pickBtn.first().evaluate((e) => e.click());
    await settle(1000);
};
await openPicker();
const picker = page.locator('[data-aura-icon-picker]');
check((await picker.count()) === 1, 'picker opens');

// ── Source ────────────────────────────────────────────────────────────────────
const select = picker.locator('select[data-aura-icon-source]');
const ownOption = select.locator('option[value="adapter:aura"]');
check((await ownOption.count()) === 1, 'own icons are a source');
check(/Eigene Icons \(0\)/.test((await ownOption.textContent()) ?? ''), 'own source named and counted');
const inGroup = await ownOption.evaluate((o) => o.parentElement?.tagName === 'OPTGROUP');
check(!inGroup, 'own icons are not listed among the installed adapters');
// Icons the configuration already uses (#1150) — files of icon adapters included.
await select.selectOption('used');
await settle();
const usedTiles = await picker
    .locator('[data-icon-id]')
    .evaluateAll((els) => els.map((e) => [e.getAttribute('data-icon-id'), e.getAttribute('title')]));
check(
    usedTiles.some(([id, title]) => id === 'iob:aura/start.svg' && /1× verwendet/.test(title)),
    'the used source offers the icon of the widget with its count',
    JSON.stringify(usedTiles),
);
check(!usedTiles.some(([id]) => id === 'lucide:zap'), 'the used source leaves out unused icons');
await select.selectOption('adapter:aura');
await settle();
check((await picker.locator('[data-aura-icon-custom]').count()) === 1, 'upload row shown for the own set');
check(/hierher ziehen/.test((await picker.textContent()) ?? ''), 'an empty own set says how to fill it');

// ── Upload ────────────────────────────────────────────────────────────────────
await picker.locator('[data-aura-icon-upload-folder]').fill('meltem');
files = ['meltem/Lüfter 1.svg', 'meltem/bunt.svg'];
colored = ['meltem/bunt.svg'];
await picker.locator('[data-aura-icon-upload-input]').setInputFiles([
    { name: 'Lüfter 1.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(MONO) },
    { name: 'bunt.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(MONO) },
]);
await settle(1200);
const calls = await page.evaluate(() => window.__auraShot.sendToCalls());
const puts = calls.filter((c) => c.command === 'customIcons' && c.payload?.action === 'put');
check(puts.length === 2, 'one sendTo per file', String(puts.length));
check(puts[0]?.payload?.path === 'meltem/Lüfter 1.svg', 'upload goes into the folder', puts[0]?.payload?.path);
check(Buffer.from(puts[0]?.payload?.data ?? '', 'base64').toString() === MONO, 'file content sent as base64');
check((await picker.locator('[data-aura-icon-upload-note="ok"]').count()) === 1, 'success is reported');
const tiles = await picker
    .locator('[data-icon-id^="iob:aura/"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-icon-id')));
check(
    tiles.includes('iob:aura/meltem/Lüfter 1.svg') && tiles.includes('iob:aura/meltem/bunt.svg#original'),
    'fresh icons appear; a coloured SVG keeps its colours',
    JSON.stringify(tiles),
);

// ── Pick ──────────────────────────────────────────────────────────────────────
await picker.locator('[data-icon-id="iob:aura/meltem/Lüfter 1.svg"]').click();
await settle(500);
let opts = await page.evaluate(() => window.__auraShot.widgetOptions('w-own'));
check(opts?.icon === 'iob:aura/meltem/Lüfter 1.svg', 'picking writes the own icon id', String(opts?.icon));

// ── Delete ────────────────────────────────────────────────────────────────────
await openPicker();
check((await select.inputValue()) === 'adapter:aura', 'picker reopens on the own set');
await picker.locator('[data-icon-id="iob:aura/meltem/bunt.svg#original"]').hover();
await picker.locator('[data-aura-icon-delete="iob:aura/meltem/bunt.svg#original"]').click();
const confirm = picker.locator('[data-aura-icon-delete-confirm]');
check((await confirm.count()) === 1, 'delete asks first');
check(/nicht verwendet/.test((await confirm.textContent()) ?? ''), 'unused icon is said to be unused');
files = ['meltem/Lüfter 1.svg'];
colored = [];
await confirm.locator('[data-aura-icon-delete-ok]').click();
await settle(1000);
const del = (await page.evaluate(() => window.__auraShot.sendToCalls())).filter(
    (c) => c.command === 'customIcons' && c.payload?.action === 'delete',
);
check(del.length === 1 && del[0].payload.path === 'meltem/bunt.svg', 'delete sends the file path', JSON.stringify(del));
check(
    (await picker.locator('[data-icon-id="iob:aura/meltem/bunt.svg#original"]').count()) === 0,
    'deleted icon is gone',
);

await settle(300);
check(pageErrors.length === 0, 'no page errors', pageErrors.join(' | '));

await browser.close();
console.log(`\ncustom-icons-ui: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log(`  FAIL ${f}`);
process.exit(fails.length ? 1 : 0);
