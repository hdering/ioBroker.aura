// „Laufleiste ausblenden“ gilt für Handy und Tablet (#440). Ein Tablet ist breiter
// als der Mobil-Breakpoint und zeigt die native Laufleiste; die Option muss auch
// die abschalten. Mit Maus bleibt sie stehen — dort kann man nicht wischen.
//
//   npm run dev            (oder AURA_BASE setzen)
//   node tools/tests/tab-bar-hide-scrollbar.mjs
//
// Das Dashboard kommt aus dem Screenshot-Harness — kein Datenpunkt wird angefasst.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

let failed = 0;
const check = (name, ok, detail) => {
    if (!ok) {
        failed++;
    }
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` — ${JSON.stringify(detail)}`}`);
};

const layout = (hide) => ({
    id: 'l-bar',
    name: 'Bar',
    slug: 'bar',
    activeSectionId: 's1',
    sections: [
        {
            id: 's1',
            name: 'Haus',
            slug: 'haus',
            activeTabId: 't0',
            settings: { tabBar: { hideMobileScrollbar: hide } },
            tabs: Array.from({ length: 24 }, (_, i) => ({
                id: `t${i}`,
                name: `Raum Nummer ${i + 1}`,
                slug: `raum-${i + 1}`,
                widgets: [],
            })),
        },
    ],
});

const browser = await chromium.launch();

async function measure(width, touch, hide) {
    const ctx = await browser.newContext({
        viewport: { width, height: 800 },
        hasTouch: touch,
        isMobile: touch,
        ignoreHTTPSErrors: true,
    });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
    await page.evaluate((l) => window.__auraShot.seed({ layouts: [l] }), layout(hide));
    await page.evaluate(() => {
        window.location.hash = '#/view/bar/s/haus/tab/raum-1';
    });
    await page.waitForSelector('.aura-tabs .aura-scroll');
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
        const sc = document.querySelector('.aura-tabs .aura-scroll');
        sc.scrollLeft = 200;
        return {
            coarse: matchMedia('(pointer: coarse)').matches,
            native: getComputedStyle(sc).scrollbarWidth !== 'none',
            thumb: !!document.querySelector('.aura-tabs .aura-tab-scroll-ind'),
            scrolls: sc.scrollLeft === 200,
        };
    });
    await ctx.close();
    return r;
}

let r = await measure(1180, true, true);
check('Tablet, Option an: keine Leiste, scrollt weiter', r.coarse && !r.native && !r.thumb && r.scrolls, r);
r = await measure(1180, true, false);
check('Tablet, Option aus: native Leiste', r.coarse && r.native && r.scrolls, r);
r = await measure(390, true, true);
check('Handy, Option an: keine Leiste', !r.native && !r.thumb && r.scrolls, r);
r = await measure(390, true, false);
check('Handy, Option aus: eigener Balken', !r.native && r.thumb && r.scrolls, r);
r = await measure(1180, false, true);
check('Maus, Option an: native Leiste bleibt', !r.coarse && r.native && r.scrolls, r);

await browser.close();
process.exit(failed ? 1 : 0);
