// UI test for #1085: resizing (or dragging up) the widget that ends the grid.
//
// RGL sizes its container to the lowest item, live. Shrinking the last widget made
// the page shorter under the pointer, the browser clamped the scroll position, the
// page jumped up, and RGL shrank the widget further than the pointer had moved.
// While the pointer is down the grid now keeps its start height; it gives the
// space back after release.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --host 127.0.0.1 --port 5199   (or set AURA_BASE)
//   AURA_BASE=http://127.0.0.1:5199 node tools/tests/resize-bottom-edge.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://127.0.0.1:5199';
const GRID = { gridRowHeight: 20, gridSnapX: 20, gridGap: 10 };
const PITCH = GRID.gridRowHeight + GRID.gridGap;
const LAST_H = 12;
const SHRINK = 4;

const tile = (id, y, h) => ({
    id,
    type: 'value',
    title: id,
    datapoint: 'demo.temp',
    layout: 'default',
    options: { unit: '°C', decimals: 0 },
    gridPos: { x: 0, y, w: 8, h },
});
// Tall enough that the page scrolls; the last widget ends the grid.
const widgets = [tile('a', 0, 15), tile('b', 15, 15), tile('c', 30, 15), tile('last', 45, LAST_H)];

let passed = 0;
let failed = 0;
const check = (ok, label, detail = '') => {
    if (ok) passed++;
    else failed++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));

await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate(
    ({ widgets, grid }) => {
        localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 }));
        window.__auraShot.mock({ 'demo.temp': 21 });
        window.__auraShot.showWidgets(widgets, { editMode: true, ...grid });
    },
    { widgets, grid: GRID },
);
await page.locator('.aura-widget-last').waitFor();
await page.waitForTimeout(600);

// Scroll whatever scrolls the grid to its very end.
const SCROLL = () => {
    const grid = document.querySelector('.react-grid-layout');
    let el = grid?.parentElement ?? null;
    while (el) {
        const s = getComputedStyle(el);
        if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight) break;
        el = el.parentElement;
    }
    const sc = el ?? document.scrollingElement;
    return { el: sc, grid };
};
await page.evaluate((fn) => {
    const { el } = new Function(`return (${fn})()`)();
    el.scrollTop = el.scrollHeight;
}, SCROLL.toString());
await page.waitForTimeout(300);
const scrollTop = () =>
    page.evaluate((fn) => Math.round(new Function(`return (${fn})()`)().el.scrollTop), SCROLL.toString());
const gridState = () =>
    page.evaluate(() => {
        const g = document.querySelector('.react-grid-layout');
        return { minHeight: g?.style.minHeight ?? '', h: Math.round(g?.getBoundingClientRect().height ?? 0) };
    });

console.log('resize at the bottom edge (#1085)');
const top0 = await scrollTop();
check(top0 > 0, 'the page is scrolled to the end', `scrollTop ${top0}`);

const handle = await page
    .locator('.react-grid-item:has(.aura-widget-last) > .react-resizable-handle')
    .first()
    .boundingBox();
if (!handle) throw new Error('no resize handle');
const sx = handle.x + handle.width / 2;
const sy = handle.y + handle.height / 2;
await page.mouse.move(sx, sy);
await page.mouse.down();
const tops = [];
const steps = 16;
for (let i = 1; i <= steps; i++) {
    await page.mouse.move(sx, sy - (i * (SHRINK * PITCH + 5)) / steps);
    await page.waitForTimeout(20);
    tops.push(await scrollTop());
}
const during = await gridState();
check(
    tops.every((t) => Math.abs(t - top0) <= 1),
    'the page does not scroll while the widget shrinks',
    `scrollTop ${top0} → ${[...new Set(tops)].join('/')}`,
);
check(during.minHeight !== '', 'the grid holds its height while the pointer is down', `min-height ${during.minHeight}`);
await page.mouse.up();
await page.waitForTimeout(400);

const stored = await page.evaluate(() => window.__auraShot.widgetGridPos('last')?.h ?? null);
check(
    stored === LAST_H - SHRINK,
    `the widget shrinks by exactly the ${SHRINK} rows the pointer moved`,
    `h ${LAST_H} → ${stored}`,
);
const after = await gridState();
check(after.minHeight === '', 'the held height is released after the pointer is up', `min-height "${after.minHeight}"`);

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
