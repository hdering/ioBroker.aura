// "Auf Handy/Tablet an Inhalt anpassen" (autoHeightMobile, #1053): a list drawn tall
// on the desktop to line up with its neighbours keeps that box in the grid, but in
// the stacked phone view takes its content height instead of leaving empty space.
// The same inside a group that stacks on the phone; a popup is not a stack.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --port 5197
//   AURA_BASE=http://localhost:5197 node tools/tests/auto-height-mobile.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const ROW = 20; // gridRowHeight of the harness layout
const GAP = 10;
const boxPx = (rows) => rows * ROW + (rows - 1) * GAP;

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const browser = await chromium.launch();
const pageErrors = [];
const mock = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`test.list.${i}`, { val: i * 2, unit: 'W' }]));
const entries = Array.from({ length: 4 }, (_, i) => ({ id: `test.list.${i}` }));
const list = (id, options, h = 30) => ({
    id,
    type: 'list',
    title: 'Liste',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 6, h },
    options: { entries, ...options },
});

async function open(width) {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 }, ignoreHTTPSErrors: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 20000 });
    await page.evaluate((m) => {
        window.__auraShot.mockServerState(m);
        window.__auraShot.mock(m);
    }, mock);
    return { ctx, page };
}
async function boxOf(page, widgets, id) {
    await page.evaluate((ws) => window.__auraShot.showWidgets(ws), widgets);
    await page.waitForTimeout(1200);
    return page.evaluate((wid) => {
        const el =
            document.querySelector(`[data-aura-widget="${wid}"]`) ?? document.querySelector(`.aura-widget-${wid}`);
        return el ? Math.round(el.getBoundingClientRect().height) : -1;
    }, id);
}

// ── desktop: the grid keeps the designed box ──────────────────────────────
{
    const { ctx, page } = await open(1280);
    const h = await boxOf(page, [list('w-m-1', { autoHeightMobile: true })], 'w-m-1');
    check('desktop: autoHeightMobile keeps the stored box', h === boxPx(30), `${h}px`);
    await ctx.close();
}

// ── phone: content height instead of the stored box ───────────────────────
{
    const { ctx, page } = await open(390);
    const off = await boxOf(page, [list('w-m-2', {})], 'w-m-2');
    check('phone: without the option the stored box stays', off === boxPx(30), `${off}px`);
    const on = await boxOf(page, [list('w-m-3', { autoHeightMobile: true })], 'w-m-3');
    check('phone: autoHeightMobile shrinks to the content', on > 0 && on < boxPx(30) / 2, `${on}px`);
    const short = await boxOf(page, [list('w-m-4', { autoHeightMobile: true }, 2)], 'w-m-4');
    check('phone: autoHeightMobile grows a short box to the content', Math.abs(short - on) <= 1, `${short} vs ${on}`);

    // In a group that stacks on the phone
    const group = {
        id: 'g-m-1',
        type: 'group',
        title: 'Gruppe',
        datapoint: '',
        gridPos: { x: 0, y: 0, w: 6, h: 40 },
        options: { defId: 'gdef-m-1' },
    };
    await page.evaluate(
        (kids) => window.__auraShot.groupDefs({ 'gdef-m-1': kids }),
        [list('w-m-5', { autoHeightMobile: true })],
    );
    const child = await boxOf(page, [group], 'w-m-5');
    check(
        'phone: group child with autoHeightMobile takes its content',
        child > 0 && child < boxPx(30) / 2,
        `${child}px`,
    );
    await ctx.close();
}

// ── editor: the toggle writes the option ──────────────────────────────────
{
    const { ctx, page } = await open(1280);
    await boxOf(page, [list('w-m-6', {})], 'w-m-6');
    await page.evaluate(() => window.__auraShot.setEditMode(true));
    await page.waitForTimeout(600);
    const card = page.locator('[data-aura-widget="w-m-6"]');
    await card.hover();
    await card.locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    await page.waitForTimeout(600);
    const dlg = page.locator('.aura-widget-edit-modal');
    const toggle = dlg.locator('[data-auto-height-mobile-option]');
    check('editor: toggle is offered', (await toggle.count()) === 1);
    await toggle.evaluate((b) => b.click());
    await page.waitForTimeout(300);
    const opts = await page.evaluate(() => window.__auraShot.widgetOptions('w-m-6'));
    check('editor: toggle writes options.autoHeightMobile', opts?.autoHeightMobile === true);
    await ctx.close();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `\n${failed.length} FAILED` : '\nall passed');
process.exit(failed.length ? 1 : 0);
