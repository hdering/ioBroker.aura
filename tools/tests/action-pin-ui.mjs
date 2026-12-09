// PIN on a widget's controls (options.actionPin, „Bedienschutz“) in the browser.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --host 127.0.0.1 --port 5231
//   AURA_BASE=http://127.0.0.1:5231 node tools/tests/action-pin-ui.mjs
//
// The security API is answered by page.route: /pin/codes says the PIN has four
// digits, /pin/verify accepts 1234. captureWrites() keeps every write off the socket
// and lets the test count them — the point is that NOTHING goes out before the PIN.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const SW = 'aura-selftest.0.action-pin.switch';
const OTHER = 'aura-selftest.0.action-pin.other';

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

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

const verifyCalls = [];
await page.route('**/api/aura/pin/codes', (r) =>
    r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ codes: { garage: { len: 4 } } }),
    }),
);
await page.route('**/api/aura/pin/verify', (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    verifyCalls.push(body);
    const ok = body.code === 'garage' && body.pin === '1234';
    return r.fulfill({
        status: ok ? 200 : 401,
        contentType: 'application/json',
        body: JSON.stringify(ok ? { ok: true } : { error: 'invalid pin' }),
    });
});

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate(() => window.__auraShot.captureWrites(true));

const VALUES = { [SW]: false, [OTHER]: false };
const writes = (reset = false) => page.evaluate((r) => window.__auraShot.writes(r), reset);
const modal = () => page.locator('[data-testid="action-pin-modal"]');
const lockState = (id) =>
    page.evaluate(
        (i) =>
            document.querySelector(`.aura-widget-${i} [data-action-pin-lock]`)?.getAttribute('data-action-pin-lock') ??
            null,
        id,
    );

async function show(id, options, dp = SW) {
    await page.evaluate(
        ([w, v]) => {
            window.__auraShot.mock(v);
            window.__auraShot.showWidgets([w]);
        },
        [
            { id, type: 'switch', title: 'Garagentor', datapoint: dp, gridPos: { x: 0, y: 0, w: 8, h: 4 }, options },
            VALUES,
        ],
    );
    await page.waitForSelector(`.aura-widget-${id} button`, { timeout: 10000 });
    await page.evaluate((v) => window.__auraShot.mock(v), VALUES);
    await page.waitForTimeout(400);
    await writes(true);
}
async function press(id) {
    const box = await page.locator(`.aura-widget-${id} button`).first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(300);
}
async function type(digits) {
    for (const d of digits) await page.keyboard.press(d);
    await page.waitForTimeout(400);
}

// ── 1. A press asks first and writes nothing ─────────────────────────────────
await show('ap1', { actionPin: { pinCode: 'garage' } });
eq('padlock closed before the PIN', await lockState('ap1'), 'closed');
await press('ap1');
check('the keypad is up', (await modal().count()) === 1);
eq('nothing written while asking', (await writes()).length, 0);

// ── 2. Wrong PIN: no write, message, keypad stays ────────────────────────────
await type('0000');
eq('a wrong PIN writes nothing', (await writes()).length, 0);
check('the keypad says so', (await page.locator('[data-testid="action-pin-error"]').textContent()).trim().length > 0);
check('the keypad stays', (await modal().count()) === 1);

// ── 3. Right PIN: auto-submit at the 4th digit, exactly one write ────────────
await type('1234');
let log = await writes();
eq('the right PIN writes once', log.length, 1);
eq('… the switch datapoint', log.at(-1)?.id, SW);
eq('… the toggled value', log.at(-1)?.val, true);
check('keypad gone', (await modal().count()) === 0);
eq('padlock open while the grant runs', await lockState('ap1'), 'open');
eq('verify asked the server with the named PIN', verifyCalls.at(-1), { code: 'garage', pin: '1234' });

// ── 4. Within the window the next press writes at once ───────────────────────
await writes(true);
await press('ap1');
check('no keypad within the window', (await modal().count()) === 0);
eq('… and the write goes out', (await writes()).length, 1);

// ── 6. Cancel writes nothing ─────────────────────────────────────────────────
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate(() => window.__auraShot.captureWrites(true));
await show('ap3', { actionPin: { pinCode: 'garage' } });
await press('ap3');
check('keypad up after reload (grants are RAM only)', (await modal().count()) === 1);
await page.locator('[data-testid="action-pin-cancel"]').click();
await page.waitForTimeout(300);
eq('cancel writes nothing', (await writes()).length, 0);
check('keypad gone after cancel', (await modal().count()) === 0);
eq('padlock still closed', await lockState('ap3'), 'closed');

// ── 5. relock "each" asks every time (nothing is open after the cancel) ──────
await show('ap2', { actionPin: { pinCode: 'garage', relock: 'each' } });
await press('ap2');
check('relock each: keypad on the first press', (await modal().count()) === 1);
await type('1234');
eq('relock each: written after the PIN', (await writes()).length, 1);
await page.waitForTimeout(3300); // past the grace that keeps one drag together
await press('ap2');
check('relock each: asks again on the next press', (await modal().count()) === 1);
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
check('Escape closes the keypad', (await modal().count()) === 0);
eq('… without writing', (await writes()).length, 1);

// ── 7. dps: a write to another datapoint is free ─────────────────────────────
await show('ap4', { actionPin: { pinCode: 'garage', dps: [OTHER] } });
await press('ap4');
check('write outside the listed datapoints: no keypad', (await modal().count()) === 0);
eq('… written at once', (await writes()).length, 1);

// ── 8. PIN replaces the confirmation dialog ──────────────────────────────────
await show('ap5', { confirmAction: true, actionPin: { pinCode: 'garage' } });
await press('ap5');
check('with both options the keypad comes, not the confirm dialog', (await modal().count()) === 1);
const confirmUp = await page.evaluate(() => !!document.querySelector('.aura-widget-ap5 .rounded-widget.z-10'));
check('no confirmation overlay on top', !confirmUp);
await type('1234');
eq('the PIN alone lets the write through', (await writes()).length, 1);

// ── 9. hideLock ──────────────────────────────────────────────────────────────
await show('ap6', { actionPin: { pinCode: 'garage', hideLock: true } });
eq('hideLock draws no padlock', await lockState('ap6'), null);

// ── 9b. Only the action "on" asks (A3) ───────────────────────────────────────
// The PIN of step 8 is still open for its window — start from a fresh page.
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate(() => window.__auraShot.captureWrites(true));
await show('ap8', { actionPin: { pinCode: 'garage', relock: 'each', actions: ['on'] } });
await press('ap8');
check('actions [on]: switching on asks', (await modal().count()) === 1);
await page.locator('[data-testid="action-pin-cancel"]').click();
await page.waitForTimeout(250);
eq('… cancelled, nothing written', (await writes()).length, 0);
VALUES[SW] = true; // the switch is on now: pressing it switches off
await show('ap9', { actionPin: { pinCode: 'garage', relock: 'each', actions: ['on'] } });
VALUES[SW] = false;
await press('ap9');
check('actions [on]: switching off does not ask', (await modal().count()) === 0);
eq('… and writes false', (await writes()).at(-1)?.val, false);
await page.evaluate((v) => window.__auraShot.mock(v), VALUES);

// ── 10. Editor: context menu › Zugriffsschutz ─────────────────────────────────
await show('ap7', { actionPin: { pinCode: 'garage', dps: [SW] } });
await page.evaluate(() => window.__auraShot.setEditMode(true));
await page.waitForTimeout(600);
{
    const card = page.locator('[data-aura-widget="ap7"]');
    await card.hover();
    await card.locator('.aura-edit-chrome button').first().click();
    await page.locator('[data-testid="wf-menu-pin"]').click();
    await page.waitForTimeout(400);
    const ed = page.locator('[data-testid="action-pin-editor"]');
    check('the Zugriffsschutz panel opens', (await ed.count()) === 1);
    check('it lists the widget datapoint for "only these"', (await ed.locator(`text=${SW}`).count()) === 1);
    eq('relock shows the default', await ed.locator('[data-testid="action-pin-relock"]').inputValue(), 'window');
    const view = page.locator('[data-testid="view-pin-editor"]');
    check('the panel also offers "Anzeige schützen"', (await view.count()) === 1);
    check('… usable for a widget directly in a tab', (await view.locator('fieldset[disabled]').count()) === 0);
    check(
        'a switch offers "only these actions"',
        (await ed.locator('[data-testid="action-pin-scope-actions"]').count()) === 1,
    );
    if (process.env.SHOT)
        await ed.locator('xpath=ancestor::*[contains(@class,"rounded")][1]').screenshot({ path: process.env.SHOT });
    // Both parts are lifted the same way: the button, not „Kein PIN-Schutz“ in the list.
    const ctlOptions = () => ed.locator('select.aura-pin-code option').evaluateAll((os) => os.map((o) => o.value));
    check('a set control PIN: no „Kein PIN-Schutz“ in the list', !(await ctlOptions()).includes(''));
    const remove = ed.locator('.aura-pin-remove');
    eq('… a „PIN entfernen“ button instead', await remove.count(), 1);
    await remove.click();
    await page.waitForTimeout(300);
    eq(
        'the button lifts the control PIN',
        (await page.evaluate(() => window.__auraShot.widgetOptions('ap7')))?.actionPin,
        undefined,
    );
    check('… and the list offers „Kein PIN-Schutz“ again', (await ctlOptions()).includes(''));
    eq('… the button is gone', await remove.count(), 0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
}
eq('edit mode: no padlock drawn', await lockState('ap7'), null);

// ── 11. The menu marks a view PIN as well, not only a control PIN ─────────────
async function menuMarked(id) {
    const card = page.locator(`[data-aura-widget="${id}"]`);
    await card.hover();
    await card.locator('.aura-edit-chrome button').first().click();
    await page.waitForTimeout(250);
    const marked = (await page.locator('[data-testid="wf-menu-pin"] span.rounded-full').count()) === 1;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    return marked;
}
await page.evaluate(() => window.__auraShot.setEditMode(false));
await page.evaluate(
    ([v]) => {
        window.__auraShot.mock(v);
        window.__auraShot.showWidgets([
            {
                id: 'ap10',
                type: 'switch',
                title: 'Nur Anzeige',
                datapoint: 'x.y',
                pinCode: 'garage',
                pin: '__aura_link__',
                gridPos: { x: 0, y: 0, w: 8, h: 4 },
                options: {},
            },
            {
                id: 'ap11',
                type: 'switch',
                title: 'Ohne',
                datapoint: 'x.z',
                gridPos: { x: 8, y: 0, w: 8, h: 4 },
                options: {},
            },
        ]);
    },
    [VALUES],
);
await page.evaluate(() => window.__auraShot.setEditMode(true));
await page.waitForTimeout(600);
check('view PIN only: the menu entry is marked', await menuMarked('ap10'));
check('no PIN: the menu entry is not marked', !(await menuMarked('ap11')));
await page.evaluate(() => window.__auraShot.setEditMode(false));

eq('no page errors', pageErrors, []);
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\naction-pin-ui: ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
