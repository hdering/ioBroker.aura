// A popup view in a window narrower than the view was designed for (#1137).
//
//   AURA_BASE=http://127.0.0.1:5174 node tools/tests/popup-narrow.mjs
//
// The view's designed width used to be a hard minimum: on a phone the cards ran past
// the right edge of the dialog and the content could be dragged sideways. Checked in
// Chromium and WebKit: nothing sticks out, both margins are equal, and a view that has
// the room looks as designed. No ioBroker connection needed.
/* global document, window */
import { chromium, webkit } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const DP = 'demo.popupNarrow';
const VIEW = 'pv-narrow';
let failed = 0;
const check = (name, ok, detail = '') => {
    if (!ok) {
        failed++;
    }
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok || !detail ? '' : ` - ${detail}`}`);
};

const list = (id, x, y, w, h = 4) => ({
    id,
    type: 'list',
    title: id,
    datapoint: '',
    gridPos: { x, y, w, h },
    options: {
        autoHeight: true,
        entries: Array.from({ length: 3 }, (_, i) => ({ id: 'demo.value', label: `Punkt ${i + 1}` })),
    },
});
const chart = (id, x, y, w) => ({
    id,
    type: 'echart',
    title: id,
    datapoint: '',
    gridPos: { x, y, w, h: 8 },
    options: {
        echartSeries: [{ id: 's1', datapointId: 'demo.value', name: 'Wert', chartType: 'line' }],
    },
});

async function run(engine, name) {
    const browser = await engine.launch();
    const page = await browser.newPage();
    // The first start of a dev server bundles the dependencies.
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
    const open = async (viewport, widgets, options = {}) => {
        await page.keyboard.press('Escape');
        await page.waitForSelector('[data-aura-click-popup]', { state: 'detached', timeout: 5000 });
        await page.setViewportSize(viewport);
        await page.evaluate(
            ([dp, id, ws, opts]) => {
                window.__auraShot.mock({ 'demo.value': { val: 21.5, unit: '°C' }, [dp]: false });
                window.__auraShot.popupViews([{ id, name: 'Schmal', widgets: ws }]);
                window.__auraShot.dpTriggers([
                    {
                        id: 'pt',
                        name: 'Schmal',
                        enabled: true,
                        clause: { datapoint: dp, operator: 'true', value: '' },
                        host: {
                            id: 'ptw',
                            type: 'value',
                            title: 'Popup',
                            datapoint: dp,
                            gridPos: { x: 0, y: 0, w: 1, h: 1 },
                            options: { clickAction: { kind: 'popup-view', viewId: id }, ...opts },
                        },
                        resetDp: false,
                    },
                ]);
            },
            [DP, VIEW, widgets, options],
        );
        await page.waitForTimeout(400);
        await page.evaluate((dp) => window.__auraShot.mock({ [dp]: true }), DP);
        await page.waitForSelector('[data-aura-popup-widget]', { timeout: 15000 });
        await page.waitForTimeout(900);
        const m = await page.evaluate(() => {
            const sc = document.querySelector('[data-aura-click-popup] .overflow-auto');
            const s = sc.getBoundingClientRect();
            return {
                over: sc.scrollWidth - sc.clientWidth,
                dialog: Math.round(s.width),
                cards: [...sc.querySelectorAll('[data-aura-popup-widget]')].map((el) => {
                    const r = el.getBoundingClientRect();
                    return {
                        id: el.dataset.auraPopupWidget,
                        left: Math.round(r.left - s.left),
                        right: Math.round(s.right - r.right),
                        top: Math.round(r.top - s.top),
                        w: Math.round(r.width),
                        h: Math.round(r.height),
                    };
                }),
            };
        });
        if (process.env.OUT) {
            await page.screenshot({ path: `${process.env.OUT}/${name}-${viewport.width}-${widgets.length}.png` });
        }
        return m;
    };
    const inside = (m) => m.over <= 0 && m.cards.every((c) => c.left >= 0 && c.right >= 0);
    const apart = (m) =>
        m.cards.every((a, i) =>
            m.cards
                .slice(i + 1)
                .every(
                    (b) =>
                        a.left + a.w <= b.left + 1 ||
                        b.left + b.w <= a.left + 1 ||
                        a.top + a.h <= b.top + 1 ||
                        b.top + b.h <= a.top + 1,
                ),
        );
    const phone = { width: 402, height: 874 };
    const reported = [list('l', 0, 0, 12), chart('c', 0, 4, 12)];

    for (const [label, options] of [
        ['no width set', {}],
        ['popupWidth 370', { popupWidth: 370 }],
        ['popupPadding 4', { popupPadding: 4 }],
    ]) {
        const m = await open(phone, reported, options);
        check(`${name} phone, ${label}: nothing runs past the dialog`, inside(m), JSON.stringify(m));
        check(
            `${name} phone, ${label}: both margins are equal`,
            m.cards.every((c) => Math.abs(c.left - c.right) <= 1),
            JSON.stringify(m.cards),
        );
    }

    const tiles = await open(phone, [list('a', 0, 0, 6), list('b', 6, 0, 6), list('c', 0, 4, 12)]);
    check(
        `${name} phone: tiles side by side stay side by side`,
        inside(tiles) && tiles.cards[0].top === tiles.cards[1].top,
        JSON.stringify(tiles),
    );

    const wide = await open(phone, [list('a', 0, 0, 12), list('b', 12, 0, 12), chart('c', 0, 4, 24)]);
    check(`${name} phone: a view twice as wide stacks its cards`, inside(wide) && apart(wide), JSON.stringify(wide));
    check(
        `${name} phone: … each over the full width`,
        wide.cards.every((c) => c.w > 300),
        JSON.stringify(wide.cards),
    );

    const desk = await open({ width: 1280, height: 900 }, [
        list('a', 0, 0, 12),
        list('b', 12, 0, 12),
        chart('c', 0, 4, 24),
    ]);
    const [a, b, c] = desk.cards;
    check(
        `${name} desktop: designed size and arrangement`,
        inside(desk) && a.w === 360 && b.w === 360 && c.w === 730 && a.top === b.top,
        JSON.stringify(desk),
    );
    await browser.close();
}

await Promise.all([run(chromium, 'chromium'), run(webkit, 'webkit')]);
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
