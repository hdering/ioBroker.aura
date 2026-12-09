// View PIN of a single widget („Sichtschutz“, scope "widget") in the browser.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --host 127.0.0.1 --port 5231
//   AURA_BASE=http://127.0.0.1:5231 node tools/tests/widget-pin-ui.mjs
//
// The adapter serves such a widget as a stub (place + type, pinProtected); the test
// mounts that stub directly and answers /api/aura/pin/unlock itself with the vault
// content. What matters: nothing of the content is on the page before the PIN, the
// real widget appears at the stub's place after it, and a shared named PIN on the
// controls does not ask a second time.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const DP = 'aura-selftest.0.widget-pin.secret';

const results = [];
const check = (name, ok, detail = '') => {
    results.push(ok);
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const CONTENT = {
    id: 'wp1',
    type: 'switch',
    title: 'Tresorlicht',
    datapoint: DP,
    gridPos: { x: 0, y: 0, w: 6, h: 3 },
    options: { actionPin: { pinCode: 'garage' } },
};
const STUB = {
    id: 'wp1',
    type: 'switch',
    title: '',
    datapoint: '',
    gridPos: { x: 2, y: 1, w: 6, h: 3 },
    pinProtected: true,
    pinLength: 4,
    pinCode: 'garage',
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

const unlockCalls = [];
await page.route('**/api/aura/pin/unlock', (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    unlockCalls.push(body);
    const ok = body.key === 'widget:wp1' && body.pin === '1234';
    return r.fulfill({
        status: ok ? 200 : 401,
        contentType: 'application/json',
        body: JSON.stringify(
            ok
                ? { key: body.key, content: CONTENT, pinRelock: 'leave', unlockToken: 't', exp: Date.now() + 1e6 }
                : { error: 'invalid pin' },
        ),
    });
});
await page.route('**/api/aura/pin/codes', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: '{"codes":{"garage":{"len":4}}}' }),
);
await page.route('**/api/aura/pin/verify', (r) =>
    r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"must not be asked"}' }),
);

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate((dp) => {
    window.__auraShot.captureWrites(true);
    window.__auraShot.mock({ [dp]: false });
}, DP);
const writes = (reset = false) => page.evaluate((r) => window.__auraShot.writes(r), reset);
const tile = () => page.locator('[data-widget-pin-locked]');
const modal = () => page.locator('[data-testid="action-pin-modal"]');
const type = async (digits) => {
    for (const d of digits) await page.keyboard.press(d);
    await page.waitForTimeout(500);
};

await page.evaluate((w) => window.__auraShot.showWidgets([w]), STUB);
await page.waitForTimeout(800);

// ── 1. Locked: only the tile ─────────────────────────────────────────────────
check('the locked tile stands in for the widget', (await tile().count()) === 1);
check(
    'no switch rendered',
    (await page.locator('.aura-widget-wp1 button[role="switch"], .aura-widget-wp1 input').count()) === 0,
);
check('the title is nowhere on the page', !(await page.content()).includes('Tresorlicht'));

// ── 2. Wrong PIN ─────────────────────────────────────────────────────────────
await tile().click();
check('a tap opens the keypad', (await modal().count()) === 1);
await type('0000');
check('a wrong PIN keeps the tile', (await tile().count()) === 1);
check('… and says so', (await page.locator('[data-testid="action-pin-error"]').textContent()).trim().length > 0);

// ── 3. Right PIN: the real widget at the stub's place ────────────────────────
await type('1234');
check('keypad gone', (await modal().count()) === 0);
check('tile gone', (await tile().count()) === 0);
check(
    'the real widget renders with its title',
    (await page.locator('.aura-widget-wp1').textContent()).includes('Tresorlicht'),
);
eq('unlock went out under the widget key', unlockCalls.at(-1), { key: 'widget:wp1', pin: '1234' });

// ── 4. Same named PIN on the controls: no second prompt ──────────────────────
await writes(true);
const box = await page.locator('.aura-widget-wp1 button').first().boundingBox();
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(400);
check('the control PIN is already open', (await modal().count()) === 0);
eq('the press writes', (await writes()).at(-1)?.id, DP);

// ── 5. Edit mode: the stub never unlocks there ───────────────────────────────
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate(() => window.__auraShot.captureWrites(true));
await page.evaluate((w) => window.__auraShot.showWidgets([w]), STUB);
await page.evaluate(() => window.__auraShot.setEditMode(true));
await page.waitForTimeout(800);
check('edit mode: still the tile', (await tile().count()) === 1);
await tile().click();
await page.waitForTimeout(300);
check('edit mode: no keypad', (await modal().count()) === 0);

if (process.env.SHOT) {
    await page.evaluate(() => window.__auraShot.setEditMode(false));
    await page.waitForTimeout(400);
    await tile().screenshot({ path: process.env.SHOT });
}

eq('no page errors', pageErrors, []);
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\nwidget-pin-ui: ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
