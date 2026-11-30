// Verifies the slideshow's "viewer" layout (issue #1044) in the browser.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/slideshow-viewer.mjs
//
// Server mocked like slideshow-widget.mjs. Checked: no automatic stepping,
// newest first by default, arrows and counter, the bar above or below the
// picture, caption with the time, keyboard arrows, a video that waits for the
// user (play/pause, ±10 s, seek, mute) and does not move on at its end, the
// refresh button re-reading the folder outside the cycle, and the
// settings dialog greying out what only the running show uses.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const COLORS = ['#e11d48', '#2563eb', '#16a34a', '#f59e0b'];
const svg = (name, i) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${COLORS[i % COLORS.length]}"/><text x="20" y="160" font-size="40" fill="#fff">${name}</text></svg>`;
// Capture times: c is the newest.
const DAY = Date.UTC(2026, 10, 27, 14, 5, 9);
const img = (name, time) => ({ path: `/cam/${name}`, name, kind: 'image', size: 100, time, dateSource: 'mtime' });
const server = {
    items: [img('a.svg', DAY - 3000), img('b.svg', DAY - 2000), img('c.svg', DAY)],
    video: null,
    mediaCalls: 0,
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.route('**/fs/media?**', (route) => {
    server.mediaCalls++;
    return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ path: '/cam', items: server.items, truncated: false, pending: 0 }),
    });
});
await page.route('**/fs/read?**', (route) => {
    const name = (new URL(route.request().url()).searchParams.get('path') ?? '').split('/').pop();
    if (name.endsWith('.webm') && server.video) {
        return route.fulfill({ status: 200, contentType: 'video/webm', body: server.video });
    }
    const i = server.items.findIndex((m) => m.name === name);
    if (i < 0) return route.fulfill({ status: 404, body: 'gone' });
    return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svg(name, i) });
});

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });

const W = (id) => page.locator(`.aura-widget-${id}`).first();
const shown = (id) =>
    W(id)
        .locator('[data-aura-slideshow-item]')
        .first()
        .getAttribute('data-aura-slideshow-item', { timeout: 10000 })
        .catch(() => null);
async function waitShown(id, name, timeout = 6000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
        if ((await shown(id)) === name) return true;
        await page.waitForTimeout(80);
    }
    return false;
}
async function mount(id, options, layout = 'viewer') {
    await page.evaluate(
        ([id, options, layout]) => {
            window.__auraShot.showWidgets([
                { id, type: 'slideshow', title: 'Kamera', layout, gridPos: { x: 0, y: 0, w: 16, h: 14 }, options },
            ]);
        },
        [id, options, layout],
    );
    await W(id).waitFor({ timeout: 15000 });
}
const counter = (id) =>
    W(id)
        .locator('.aura-slideshow-counter')
        .textContent({ timeout: 5000 })
        .catch(() => null);

// ── images ──────────────────────────────────────────────────────────────────
await mount('vw-1', { folder: '/cam', intervalSec: 2, showCaption: 'date' });
check('opens on the newest file (dateDesc by default)', await waitShown('vw-1', 'c.svg'), await shown('vw-1'));
check('counter 1 / 3', (await counter('vw-1'))?.replace(/\s/g, '') === '1/3', await counter('vw-1'));
await page.waitForTimeout(3500);
check('no timer: still on the same file after the interval', (await shown('vw-1')) === 'c.svg', await shown('vw-1'));
{
    const nav = W('vw-1').locator('.aura-slideshow-nav');
    const stage = W('vw-1').locator('.aura-slideshow-stage');
    const [n, s] = [await nav.boundingBox(), await stage.boundingBox()];
    check(
        'bar below the picture by default',
        n && s && n.y >= s.y + s.height - 1,
        JSON.stringify({ nav: n?.y, stageBottom: s && s.y + s.height }),
    );
}
await W('vw-1').locator('[data-aura-slideshow-next]').click();
check('next arrow: the older file', await waitShown('vw-1', 'b.svg', 3000), await shown('vw-1'));
check('counter 2 / 3', (await counter('vw-1'))?.replace(/\s/g, '') === '2/3', await counter('vw-1'));
await W('vw-1').locator('[data-aura-slideshow-prev]').click();
check('back arrow: the newest again', await waitShown('vw-1', 'c.svg', 3000), await shown('vw-1'));
{
    const cap = await W('vw-1').locator('.aura-slideshow-caption').textContent();
    check('caption carries the time', /\d{1,2}[:.]\d{2}[:.]\d{2}/.test(cap ?? ''), cap);
}
await W('vw-1').locator('[data-aura-slideshow-next]').focus();
await page.keyboard.press('ArrowRight');
check('arrow key steps while the widget has focus', await waitShown('vw-1', 'b.svg', 3000), await shown('vw-1'));
check('no pause marker in the viewer', (await W('vw-1').locator('.aura-slideshow-paused').count()) === 0);

// ── refresh button: re-read the folder at once (rescanMin is 30 by default) ──
{
    const before = server.mediaCalls;
    const saved = server.items;
    server.items = [...saved, img('d.svg', DAY + 1000)];
    await W('vw-1').locator('[data-aura-slideshow-refresh]').click();
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) {
        ok = /\/\s*4/.test((await counter('vw-1')) ?? '');
        if (!ok) await page.waitForTimeout(100);
    }
    check('refresh button reads the folder again', server.mediaCalls > before, `${before} -> ${server.mediaCalls}`);
    check('refresh: new file counted', ok, await counter('vw-1'));
    check('refresh: stays on the file on screen', (await shown('vw-1')) === 'b.svg', await shown('vw-1'));
    server.items = saved;
}

// ── bar on top ──────────────────────────────────────────────────────────────
await mount('vw-top', { folder: '/cam', navPosition: 'top' });
await waitShown('vw-top', 'c.svg');
{
    const n = await W('vw-top').locator('.aura-slideshow-nav').boundingBox();
    const s = await W('vw-top').locator('.aura-slideshow-stage').boundingBox();
    check('navPosition top: bar above the picture', n && s && n.y + n.height <= s.y + 1, JSON.stringify({ n, s }));
}

// ── the plain slideshow keeps going and has no bar ──────────────────────────
await mount('vw-show', { folder: '/cam', order: 'name', intervalSec: 2, transition: 'none' }, 'default');
check('slideshow layout: no bar', (await W('vw-show').locator('.aura-slideshow-nav').count()) === 0);
check('slideshow layout: still steps by itself', await waitShown('vw-show', 'b.svg', 5000), await shown('vw-show'));

// ── video ───────────────────────────────────────────────────────────────────
{
    const b64 = await page.evaluate(async () => {
        const c = document.createElement('canvas');
        c.width = 160;
        c.height = 120;
        const g = c.getContext('2d');
        const rec = new MediaRecorder(c.captureStream(25), { mimeType: 'video/webm' });
        const chunks = [];
        rec.ondataavailable = (e) => chunks.push(e.data);
        let i = 0;
        const iv = setInterval(() => {
            g.fillStyle = `hsl(${i++ * 20},80%,50%)`;
            g.fillRect(0, 0, 160, 120);
        }, 40);
        rec.start();
        await new Promise((r) => setTimeout(r, 1500));
        const stopped = new Promise((r) => (rec.onstop = r));
        rec.stop();
        await stopped;
        clearInterval(iv);
        const buf = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
        let bin = '';
        for (const b of buf) bin += String.fromCharCode(b);
        return btoa(bin);
    });
    server.video = Buffer.from(b64, 'base64');
    const vid = (name, time) => ({ path: `/cam/${name}`, name, kind: 'video', size: 1, time, dateSource: 'exif' });
    server.items = [vid('clip1.webm', DAY), vid('clip2.webm', DAY - 1000)];
    await mount('vw-vid', { folder: '/cam', includeVideos: true });
    await waitShown('vw-vid', 'clip1.webm');
    const v = () =>
        W('vw-vid')
            .locator('video')
            .first()
            .evaluate((el) => ({ paused: el.paused, muted: el.muted, t: el.currentTime, ended: el.ended }));
    await page.waitForTimeout(800);
    check('video waits for the user', (await v()).paused, JSON.stringify(await v()));
    const play = W('vw-vid').locator('[data-aura-slideshow-play]');
    check(
        'video controls in the bar',
        (await play.count()) === 1 && (await W('vw-vid').locator('.aura-slideshow-seek').count()) === 1,
    );
    await play.click();
    await page.waitForTimeout(400);
    check('play button starts it', !(await v()).paused, JSON.stringify(await v()));
    check('play button turns to pause', (await play.getAttribute('data-aura-slideshow-play')) === 'playing');
    await play.click();
    await page.waitForTimeout(200);
    check('pause button stops it', (await v()).paused, JSON.stringify(await v()));
    await W('vw-vid').locator('[data-aura-slideshow-seek="-10"]').click();
    check('back 10 s clamps at 0', (await v()).t === 0, JSON.stringify(await v()));
    const mute = W('vw-vid').locator('[data-aura-slideshow-mute]');
    check('starts muted without videoSound', (await mute.getAttribute('data-aura-slideshow-mute')) === 'muted');
    await mute.click();
    await play.click();
    await page.waitForTimeout(300);
    check('unmute: plays with sound', !(await v()).muted, JSON.stringify(await v()));
    // Let it run to the end: the viewer stays on the clip.
    await page.waitForTimeout(2500);
    check('at its end the video stays', (await shown('vw-vid')) === 'clip1.webm', await shown('vw-vid'));
    check('… and stands still', (await v()).paused, JSON.stringify(await v()));
    await W('vw-vid').locator('[data-aura-slideshow-next]').click();
    check('next arrow: next clip', await waitShown('vw-vid', 'clip2.webm', 3000), await shown('vw-vid'));
    check(
        'next clip waits too, bar reset',
        (await v()).paused && (await play.getAttribute('data-aura-slideshow-play')) === 'paused',
    );
}

// ── settings dialog ─────────────────────────────────────────────────────────
{
    server.items = [img('a.svg', DAY)];
    await mount('vw-cfg', { folder: '/cam' });
    await page.evaluate(() => window.__auraShot.setEditMode(true));
    await page.waitForTimeout(600);
    await page.evaluate(() => window.__auraShot.unfoldSections());
    await page.locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    await page.locator('[data-aura-slideshow-pick]').waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    const reasons = await page.locator('.aura-cfg-unavailable-reason').allTextContents();
    check(
        'viewer: interval and video length greyed out',
        reasons.filter((r) => r.includes('Diashow')).length === 1 &&
            (await page.locator('.aura-cfg-unavailable fieldset[disabled]').count()) >= 1,
        JSON.stringify(reasons),
    );
    check(
        'viewer: arrow bar position selectable',
        (await page.getByText('Leiste mit den Pfeilen', { exact: true }).count()) === 1 &&
            !reasons.some((r) => r.startsWith('Nur im Layout „Betrachter“')),
        `labels=${await page.getByText('Leiste mit den Pfeilen', { exact: true }).count()} ${JSON.stringify(reasons)}`,
    );
    await page.keyboard.press('Escape');
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
