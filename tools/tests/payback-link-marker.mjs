// Amortisation set in the editor: the tile whose details the others read (`sourceWidget`)
// is marked as data source, the others name it, and all of them share one frame colour.
// Nothing is drawn outside the editor.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/payback-link-marker.mjs [--shots <dir>]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const shotsArg = process.argv.indexOf('--shots');
const SHOTS = shotsArg > 0 ? process.argv[shotsArg + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const widget = (id, title, layout, options, gridPos) => ({
    id,
    type: 'payback',
    title,
    datapoint: '',
    layout,
    gridPos,
    options,
});
const master = { startDate: '2015-05-01', price: 0.3, feedIn: 0.12 };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 20000 });
await page.evaluate(
    (w) => window.__auraShot.showWidgets(w, { gridRowHeight: 20, gridSnapX: 20 }),
    [
        widget('pb-master', 'PV-Anlage', 'default', master, { x: 0, y: 0, w: 16, h: 10 }),
        widget(
            'pb-a',
            'Ersparnis',
            'minimal',
            { sourceWidget: 'pb-master', show: 'savings' },
            { x: 17, y: 0, w: 8, h: 5 },
        ),
        widget(
            'pb-b',
            'Rest',
            'minimal',
            { sourceWidget: 'pb-master', show: 'remaining' },
            { x: 26, y: 0, w: 8, h: 5 },
        ),
        widget('pb-lost', 'Verwaist', 'minimal', { sourceWidget: 'nope' }, { x: 17, y: 6, w: 8, h: 5 }),
        widget('pb-alone', 'Allein', 'compact', master, { x: 26, y: 6, w: 8, h: 4 }),
    ],
);
await page.waitForTimeout(1000);

check('no badge outside the editor', (await page.locator('[data-aura-payback-badge]').count()) === 0);

await page.evaluate(() => window.__auraShot.setEditMode(true));
await page.waitForTimeout(800);

const badge = (id) => page.locator(`.aura-widget-${id} [data-aura-payback-badge]`);
const frame = (id) => page.locator(`.aura-widget-${id} [data-aura-payback-link]`);

check(
    'master is marked as data source',
    (await badge('pb-master').getAttribute('data-aura-payback-badge')) === 'master',
);
const mText = (await badge('pb-master').textContent()) ?? '';
check('master counts its two tiles', /2/.test(mText), mText);
check('follower names the master', /PV-Anlage/.test((await badge('pb-a').textContent()) ?? ''));
check('second follower too', (await badge('pb-b').getAttribute('data-aura-payback-badge')) === 'follower');
check('missing source is flagged', (await badge('pb-lost').getAttribute('data-aura-payback-badge')) === 'missing');
check('a tile on its own has no marker', (await badge('pb-alone').count()) === 0);
const colors = await Promise.all(
    ['pb-master', 'pb-a', 'pb-b'].map((id) => frame(id).evaluate((e) => getComputedStyle(e).borderTopColor)),
);
check('the set shares one colour', new Set(colors).size === 1, colors.join(' | '));
if (SHOTS)
    await page.screenshot({
        path: join(SHOTS, 'payback-link-marker.png'),
        clip: { x: 0, y: 0, width: 900, height: 300 },
    });

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
