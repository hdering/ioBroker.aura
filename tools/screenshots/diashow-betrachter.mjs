// Documentation screenshot for the slideshow's "viewer" layout (issue #1044).
// Output: docs/widgets/assets/diashow/betrachter.png (camera clip, bar below with video controls)
//
//   npm run dev            (or set AURA_BASE)
//   node tools/screenshots/diashow-betrachter.mjs
//
// /fs/media and /fs/read are answered by Playwright routes; the clip is recorded
// in the page from a canvas (a driveway at dusk with a car coming up).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const OUT = 'docs/widgets/assets/diashow';
mkdirSync(OUT, { recursive: true });

const DAY = Date.UTC(2026, 10, 27, 17, 42, 18);
const CLIPS = ['einfahrt_174218.webm', 'einfahrt_171003.webm', 'einfahrt_163551.webm', 'garten_152940.webm'];
const ITEMS = CLIPS.map((name, i) => ({
    path: `/media/kamera/${name}`,
    name,
    kind: 'video',
    size: 1_800_000,
    time: DAY - i * 1_900_000,
    dateSource: 'mtime',
}));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));

let video = null;
await page.route('**/fs/media?**', (r) =>
    r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ path: '/media/kamera', items: ITEMS, truncated: false, pending: 0 }),
    }),
);
await page.route('**/fs/read?**', (r) =>
    video ? r.fulfill({ status: 200, contentType: 'video/webm', body: video }) : r.fulfill({ status: 404, body: '' }),
);

await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });

const b64 = await page.evaluate(async () => {
    const W = 640;
    const H = 360;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const draw = (t) => {
        const sky = g.createLinearGradient(0, 0, 0, H * 0.55);
        sky.addColorStop(0, '#1e293b');
        sky.addColorStop(1, '#475569');
        g.fillStyle = sky;
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#334155';
        g.fillRect(40, 70, 220, 140); // house
        g.fillStyle = '#fbbf24';
        g.fillRect(80, 110, 40, 34);
        g.fillRect(170, 110, 40, 34);
        g.fillStyle = '#3f6212';
        g.fillRect(0, H * 0.58, W, H);
        g.fillStyle = '#6b7280';
        g.beginPath();
        g.moveTo(W * 0.45, H * 0.58);
        g.lineTo(W * 0.62, H * 0.58);
        g.lineTo(W * 0.95, H);
        g.lineTo(W * 0.2, H);
        g.fill();
        const x = 520 - t * 6; // the car comes up the drive
        g.fillStyle = '#b91c1c';
        g.fillRect(x, 250, 110, 38);
        g.fillRect(x + 20, 228, 66, 26);
        g.fillStyle = '#111827';
        g.beginPath();
        g.arc(x + 22, 290, 11, 0, 7);
        g.arc(x + 88, 290, 11, 0, 7);
        g.fill();
    };
    const rec = new MediaRecorder(c.captureStream(25), { mimeType: 'video/webm' });
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    let t = 0;
    draw(0);
    const iv = setInterval(() => draw(++t), 40);
    rec.start();
    await new Promise((r) => setTimeout(r, 3000));
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.stop();
    await stopped;
    clearInterval(iv);
    const buf = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
    let bin = '';
    for (const b of buf) bin += String.fromCharCode(b);
    return btoa(bin);
});
video = Buffer.from(b64, 'base64');

await page.evaluate(() =>
    window.__auraShot.showWidgets([
        {
            id: 'w-viewer',
            type: 'slideshow',
            title: 'Kamera Einfahrt',
            layout: 'viewer',
            gridPos: { x: 0, y: 0, w: 20, h: 15 },
            options: { folder: '/media/kamera', includeVideos: true, showCaption: 'nameDate', fit: 'cover' },
        },
    ]),
);
const tile = page.locator('.aura-widget-w-viewer').first();
await tile.locator('[data-aura-slideshow-play]').waitFor({ timeout: 20000 });
await page.waitForTimeout(600);
await tile.locator('[data-aura-slideshow-play]').click();
await page.waitForTimeout(1400);
await tile.locator('[data-aura-slideshow-play]').click();
await page.mouse.move(5, 5);
await page.waitForTimeout(400);
await tile.screenshot({ path: `${OUT}/betrachter.png` });
console.log('✓ betrachter.png');

await browser.close();
