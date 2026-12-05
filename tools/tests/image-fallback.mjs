// Verifies the default picture of the image widget (issue #1071) against the dev
// server: with a datapoint and a fixed URL, the URL is shown while the datapoint
// is empty or its picture does not load; without a URL an empty datapoint says so.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/image-fallback.mjs
//
// Needs a CONNECTED dev server (proxy target = a live ioBroker): live updates of
// a datapoint only reach `useDatapoint` while the socket is up. The datapoints are
// fantasy ids fed through mock().
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const SRC_DP = 'aura-test.0.image1071.picon';
// Inline pictures: they load without any network, so a load error is our choice.
const OK_DP = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';
const DEFAULT_URL = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>';
const BROKEN = 'data:image/png;base64,AAAA';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 20000 });

let seq = 0;
async function show(options, values = {}) {
    const id = `fallback-${++seq}`;
    await page.evaluate(
        ([w, vals]) => {
            window.__auraShot.mockServerState(vals);
            window.__auraShot.mock(vals);
            window.__auraShot.showWidgets([w]);
        },
        [
            { id, type: 'image', title: 'Receiver', datapoint: '', gridPos: { x: 0, y: 0, w: 14, h: 10 }, options },
            values,
        ],
    );
    await page.waitForTimeout(800);
    return id;
}

async function write(id, val) {
    await page.waitForTimeout(20);
    await page.evaluate(([i, v]) => window.__auraShot.mock({ [i]: v }), [id, val]);
    await page.waitForTimeout(400);
}

const srcOf = (id) =>
    page.evaluate((i) => document.querySelector(`.aura-widget-${i} img`)?.getAttribute('src') ?? null, id);
const textOf = (id) => page.evaluate((i) => document.querySelector(`.aura-widget-${i}`)?.textContent ?? '', id);

// ── 1. Datapoint with a value wins over the URL ──────────────────────────────
{
    const id = await show({ imageDatapoint: SRC_DP, imageUrl: DEFAULT_URL }, { [SRC_DP]: OK_DP });
    check('value: datapoint picture shown', (await srcOf(id)) === OK_DP, await srcOf(id));

    // ── 2. Empty string → default picture (was "Keine URL …") ───────────────
    await write(SRC_DP, '');
    check('empty string: default picture', (await srcOf(id)) === DEFAULT_URL, await srcOf(id));

    // ── 3. Value comes back → datapoint picture again ────────────────────────
    await write(SRC_DP, OK_DP);
    check('value again: datapoint picture', (await srcOf(id)) === OK_DP, await srcOf(id));

    // ── 4. Picture that does not load → default picture ──────────────────────
    await write(SRC_DP, BROKEN);
    await page.waitForTimeout(400);
    check('load error: default picture', (await srcOf(id)) === DEFAULT_URL, await srcOf(id));
    check('load error: no error overlay', !(await textOf(id)).includes('Ladefehler'));
}

// ── 5. Null datapoint → default picture ──────────────────────────────────────
{
    const id = await show({ imageDatapoint: SRC_DP, imageUrl: DEFAULT_URL }, { [SRC_DP]: null });
    check('null: default picture', (await srcOf(id)) === DEFAULT_URL, await srcOf(id));
}

// ── 6. No URL: empty datapoint says so instead of "not configured" ───────────
{
    const id = await show({ imageDatapoint: SRC_DP }, { [SRC_DP]: '' });
    const text = await textOf(id);
    check('no URL: "Datenpunkt leer"', text.includes('Datenpunkt leer') && (await srcOf(id)) === null, text);
}

// ── 7. No URL: broken picture still shows the error overlay ──────────────────
{
    const id = await show({ imageDatapoint: SRC_DP }, { [SRC_DP]: BROKEN });
    await page.waitForTimeout(400);
    check('no URL: load error overlay', (await textOf(id)).includes('Ladefehler'));
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
