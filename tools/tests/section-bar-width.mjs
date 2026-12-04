// Bereichsleiste mit Menü-Element (#1069): bei Ausrichtung links/rechts nimmt die
// Bereichszone die ganze freie Breite. Vorher teilte ein `1fr auto 1fr`-Raster die
// Leiste halb/halb — die Bereiche wurden in der Mitte abgeschnitten, obwohl bis zum
// Element (z. B. Uhr) noch Platz war.
//
//   npm run dev            (oder AURA_BASE setzen)
//   node tools/tests/section-bar-width.mjs
//
// Das Dashboard kommt aus dem Screenshot-Harness — kein Datenpunkt wird angefasst.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const NAMES = ['Home', 'Heizung', 'Geräte', 'Energie', 'iobroker', 'Pool', 'Beleuchtung'];
const section = (name, i) => ({
    id: `s${i}`,
    name,
    slug: `s${i}`,
    activeTabId: `t${i}`,
    tabs: [
        {
            id: `t${i}`,
            name: 'Übersicht',
            slug: 'uebersicht',
            widgets: [
                {
                    id: `w${i}`,
                    type: 'info',
                    title: name,
                    datapoint: '',
                    layout: 'default',
                    gridPos: { x: 0, y: 0, w: 10, h: 6 },
                    options: { showTitle: true },
                },
            ],
        },
    ],
});

const LAYOUT = {
    id: 'l-sbw',
    name: 'Breite',
    slug: 'breite',
    activeSectionId: 's0',
    sections: NAMES.map(section),
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate((layout) => window.__auraShot.seed({ layouts: [layout] }), LAYOUT);

const setup = async (alignment) => {
    await page.evaluate(
        (a) =>
            window.__auraShot.setFrontend({
                layoutDrawerEnabled: true,
                layoutDrawerPlacement: 'top',
                layoutDrawerBarAlignment: a,
                layoutDrawerItems: [{ id: 'clock', type: 'text', position: 'bottom', text: '14:38:36 04.12.2026' }],
            }),
        alignment,
    );
    await page.evaluate(() => {
        window.location.hash = '#/view/breite/s/s0/tab/uebersicht';
    });
    await page.waitForTimeout(400);
};

// Bereichs-Knöpfe, ihre Scrollzone und das Menü-Element.
const measure = () =>
    page.evaluate(() => {
        const bar = document.querySelector('.aura-section-bar');
        const btns = [...bar.querySelectorAll('button')].filter((b) => b.textContent?.trim());
        const scroller = btns[0]?.closest('.aura-scroll');
        const item = [...bar.querySelectorAll('div')].find((d) => d.textContent?.trim() === '14:38:36 04.12.2026');
        const r = (el) => el?.getBoundingClientRect();
        return {
            bar: Math.round(r(bar).width),
            count: btns.length,
            overflow: scroller ? scroller.scrollWidth - scroller.clientWidth : -1,
            zone: scroller ? Math.round(scroller.clientWidth) : 0,
            first: Math.round(r(btns[0]).left),
            last: Math.round(r(btns.at(-1)).right),
            itemLeft: item ? Math.round(r(item).left) : null,
            itemRight: item ? Math.round(r(item).right) : null,
        };
    });

for (const alignment of ['left', 'right']) {
    console.log(`\n── Ausrichtung ${alignment} + Menü-Element ──`);
    await setup(alignment);
    const m = await measure();
    check('alle Bereiche sind da', m.count === NAMES.length, JSON.stringify(m));
    check('die Bereichszone nimmt mehr als die halbe Leiste', m.zone > m.bar * 0.6, `${m.zone} von ${m.bar}`);
    check('die Bereiche passen ohne Scrollen', m.overflow <= 2, `${m.overflow}px Überlauf`);
    check('das Menü-Element bleibt sichtbar', m.itemRight !== null && m.itemRight <= m.bar + 1, JSON.stringify(m));
    check('Bereiche und Element überlappen nicht', m.itemLeft !== null && m.last <= m.itemLeft, JSON.stringify(m));
}

console.log('\n── Ausrichtung center + Menü-Element ──');
await setup('center');
const c = await measure();
check('alle Bereiche sind da', c.count === NAMES.length, JSON.stringify(c));
check('das Menü-Element bleibt sichtbar', c.itemRight !== null && c.itemRight <= c.bar + 1, JSON.stringify(c));

console.log('\n── zu schmal: die Bereiche scrollen, das Element bleibt ──');
await page.setViewportSize({ width: 600, height: 700 });
await setup('left');
const n = await measure();
check('die Bereiche scrollen', n.overflow > 2, JSON.stringify(n));
check('das Menü-Element bleibt sichtbar', n.itemRight !== null && n.itemRight <= n.bar + 1, JSON.stringify(n));

check('keine Seitenfehler', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
    failed.forEach((f) => console.log(`  FAIL ${f.name} — ${f.detail}`));
    process.exit(1);
}
