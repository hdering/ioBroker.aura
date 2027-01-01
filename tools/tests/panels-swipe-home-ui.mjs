// Panels widget (#288): a slide with an operable embedded page can be swiped away
// on a touch device, and the panel returns to a chosen slide after inactivity.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --port 5174
//   node tools/tests/panels-swipe-home-ui.mjs
//
// The swipes are real touch input through CDP: only that shows whether the browser
// hands the gesture to the host document or to the embedded page.
import { chromium } from 'playwright';
import http from 'node:http';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

// Counts its taps in the title of the embedding test, via postMessage.
const PAGE = `<!doctype html><html><body style="margin:0;height:100vh;background:#123">
<script>addEventListener('pointerdown',()=>parent.postMessage('tap','*'))</script></body></html>`;
const server = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const FRAME_URL = `http://127.0.0.1:${server.address().port}/`;

const results = [];
const check = (name, ok, detail = '') => {
    results.push(ok);
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();

async function open(touch) {
    const ctx = await browser.newContext({
        // Wider than the grid: a swipe the page does not use would scroll the dashboard.
        viewport: { width: 1500, height: 700 },
        hasTouch: touch,
        isMobile: touch,
    });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await page.evaluate(() => {
        window.__auraShot.captureWrites();
        window.__auraShot.unfoldSections();
        window.__taps = 0;
        addEventListener('message', (e) => e.data === 'tap' && window.__taps++);
    });
    return { ctx, page };
}

let seq = 0;
/** Three slides, the page in the middle. Returns the widget id. */
async function show(page, options = {}, frameOptions = {}) {
    const id = `w-panels-${++seq}`;
    await page.evaluate(
        ([wid, opts, frameOpts, url]) => {
            const child = (n, type, o) => ({
                id: `${wid}-s${n}`,
                type,
                title: `Slide ${n}`,
                datapoint: '',
                gridPos: { x: 0, y: 0, w: 10, h: 8 },
                options: o,
            });
            window.__auraShot.groupDefs({
                [`gd-${wid}`]: [
                    child(1, 'value', {}),
                    child(2, 'iframe', { iframeUrl: url, ...frameOpts }),
                    child(3, 'value', {}),
                ],
            });
            window.__auraShot.showWidgets([
                {
                    id: wid,
                    type: 'panels',
                    title: 'Panels',
                    datapoint: '',
                    gridPos: { x: 0, y: 0, w: 20, h: 14 },
                    options: { defId: `gd-${wid}`, ...opts },
                },
            ]);
        },
        [id, options, frameOptions, FRAME_URL],
    );
    await page.waitForTimeout(700);
    // Offline the datapoints are only subscribed once a connection is played.
    await page.evaluate(() => window.__auraShot.simulateReconnect({}));
    await page.waitForTimeout(150);
    return id;
}

/** 1-based slide on screen, read off the track position. */
const current = (page, id) =>
    page.evaluate((wid) => {
        const slides = [...document.querySelectorAll(`.aura-widget-${wid} .aura-widget`)];
        const host = document.querySelector(`.aura-widget-${wid}`).getBoundingClientRect();
        const mid = host.x + host.width / 2;
        const hit = slides.find((s) => {
            const r = s.getBoundingClientRect();
            return r.x < mid && r.right > mid;
        });
        return Number(hit?.className.match(/-s(\d)\b/)?.[1] ?? 0);
    }, id);
const dot = (page, id, n) =>
    page
        .locator(`.aura-widget-${id} button.rounded-full[aria-label$=" ${n}"]`)
        .first()
        .click()
        .then(() => page.waitForTimeout(400));
const frameBox = (page, id) => page.locator(`.aura-widget-${id} iframe`).first().boundingBox();

async function swipe(page, cdp, x, y, dx) {
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', [{ x, y }]);
    for (let i = 1; i <= 10; i++) {
        await send('touchMove', [{ x: x + (dx * i) / 10, y }]);
        await page.waitForTimeout(16);
    }
    await send('touchEnd', []);
    await page.waitForTimeout(450);
}

async function swipeTests() {
    const { ctx, page } = await open(true);
    const cdp = await ctx.newCDPSession(page);
    check('touch context reports a coarse pointer', await page.evaluate(() => matchMedia('(pointer: coarse)').matches));

    let id = await show(page);
    await dot(page, id, 2);
    let b = await frameBox(page, id);
    const y = b.y + b.height / 2;
    check('the embedded page is on screen', (await current(page, id)) === 2);
    await swipe(page, cdp, b.x + b.width / 2, y, -150);
    check('a swipe in the middle stays with the page', (await current(page, id)) === 2);
    check('and reaches it', (await page.evaluate(() => window.__taps)) > 0);
    await swipe(page, cdp, b.x + b.width - 10, y, -150);
    check('a swipe from the right edge goes on', (await current(page, id)) === 3, `slide ${await current(page, id)}`);
    await dot(page, id, 2);
    await swipe(page, cdp, b.x + 10, y, 150);
    check('a swipe from the left edge goes back', (await current(page, id)) === 1, `slide ${await current(page, id)}`);

    id = await show(page, { swipeEdges: false });
    await dot(page, id, 2);
    b = await frameBox(page, id);
    await swipe(page, cdp, b.x + b.width - 10, y, -150);
    check('swipeEdges off: the edge belongs to the page', (await current(page, id)) === 2);

    id = await show(page, {}, { interactionMode: 'action' });
    await dot(page, id, 2);
    b = await frameBox(page, id);
    await swipe(page, cdp, b.x + b.width / 2, y, -150);
    check('a locked page can be swiped anywhere', (await current(page, id)) === 3);
    await ctx.close();
}

async function mouseTests() {
    const { ctx, page } = await open(false);
    const id = await show(page);
    const shown = await page.evaluate(
        (wid) =>
            [...document.querySelectorAll(`.aura-widget-${wid} .aura-swipe-edge`)].map(
                (e) => getComputedStyle(e).display,
            ),
        id,
    );
    check(
        'with a mouse the edges are off (scrollbar stays usable)',
        shown.length === 2 && shown.every((d) => d === 'none'),
        shown.join(),
    );
    await ctx.close();
}

async function homeTests() {
    const { ctx, page } = await open(false);
    let id = await show(page, { homeReturn: true, homeReturnDelay: 2, homeSlide: 3 });
    await dot(page, id, 1);
    check('stays before the time is up', (await current(page, id)) === 1);
    await page.waitForTimeout(2300);
    check('returns to the chosen panel', (await current(page, id)) === 3, `slide ${await current(page, id)}`);

    await dot(page, id, 1);
    const box = await page.locator(`.aura-widget-${id}`).first().boundingBox();
    for (let i = 0; i < 6; i++) {
        await page.mouse.move(box.x + 60 + i * 5, box.y + 60);
        await page.waitForTimeout(500);
    }
    check('activity in the panel postpones it', (await current(page, id)) === 1);
    await page.waitForTimeout(2400);
    check('and it still returns with the pointer resting on it', (await current(page, id)) === 3);

    id = await show(page, { homeReturn: true, homeReturnDelay: 1, homeSlide: 9 });
    await page.waitForTimeout(1500);
    check('a target beyond the last panel means the last one', (await current(page, id)) === 3);

    id = await show(page, { homeSlide: 3, homeReturnDelay: 1 });
    await page.waitForTimeout(1500);
    check('off by default', (await current(page, id)) === 1);
    await ctx.close();
}

async function datapointTests() {
    const { ctx, page } = await open(false);
    const DP = 'demo.panel.active';
    const set = async (state) => {
        await page.evaluate(([d, s]) => window.__auraShot.mock({ [d]: s }), [DP, state]);
        await page.waitForTimeout(400);
    };
    const id = await show(page, { homeReturn: true, homeReturnDelay: 1, homeSlide: 1, activeDp: DP });
    await set({ val: 2, ack: false });
    check('the datapoint calls up a panel', (await current(page, id)) === 3);
    await page.waitForTimeout(1200);
    check('which returns home as well', (await current(page, id)) === 1);
    await set({ val: 2, ack: true });
    check('a repeated status report does not call it up again', (await current(page, id)) === 1);
    await set({ val: 2, ack: false });
    check('the same command does', (await current(page, id)) === 3, `slide ${await current(page, id)}`);
    await ctx.close();
}

async function editorTests() {
    const { ctx, page } = await open(false);
    const id = await show(page, { homeReturn: true });
    await page.evaluate(() => window.__auraShot.setEditMode(true));
    await page.waitForTimeout(400);
    await page.locator(`.aura-widget-${id} button[title="Widget-Optionen"]`).first().click();
    await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
    const select = page.locator('[data-panels-home-slide]');
    await select.waitFor({ timeout: 5000 }).catch(() => {});
    check('the editor offers the panels by name', (await select.count()) === 1);
    if (await select.count()) {
        check(
            'all three',
            (await select.locator('option').allInnerTexts()).join() === '1 – Slide 1,2 – Slide 2,3 – Slide 3',
        );
        await select.selectOption('2');
        await page.waitForTimeout(300);
        const o = await page.evaluate((wid) => window.__auraShot.widgetOptions(wid), id);
        check('and stores the pick', o?.homeSlide === 2, JSON.stringify(o));
    }
    await ctx.close();
}

// Independent pages, so they run side by side.
const settled = await Promise.allSettled([swipeTests(), mouseTests(), homeTests(), datapointTests(), editorTests()]);
for (const s of settled) if (s.status === 'rejected') check('test block ran through', false, String(s.reason));

await browser.close();
server.close();
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
