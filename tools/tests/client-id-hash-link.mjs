// A ?client= behind the # in a real browser (#1136).
//
//   AURA_BASE=http://127.0.0.1:5236 node tools/tests/client-id-hash-link.mjs
//
// Needs a dev server; no ioBroker connection.
/* global document, window */
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://127.0.0.1:5174';
let failed = 0;
const eq = (name, got, want) => {
    const ok = got === want;
    if (!ok) {
        failed++;
    }
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` - got ${got}, want ${want}`}`);
};

const browser = await chromium.launch();
const page = await browser.newPage();
const id = async () => {
    await page.waitForFunction(
        () =>
            document.getElementById('root')?.childElementCount > 0 &&
            performance.getEntriesByType('resource').some((e) => e.name.includes('/connectionStore.ts')),
        null,
        { timeout: 60000 },
    );
    return page.evaluate(async () => {
        const url = performance
            .getEntriesByType('resource')
            .map((e) => e.name)
            .find((u) => u.includes('/connectionStore.ts'));
        return (await import(url)).useConnectionStore.getState().clientId;
    });
};
const query = () => new URL(page.url()).search;

await page.goto(`${BASE}/#/view/tablet/?client=wohnzimmer`, { waitUntil: 'domcontentloaded' });
eq('link to a layout sets the id', await id(), 'wohnzimmer');
eq('the parameter sits in front of the #', query(), '?client=wohnzimmer');

await page.evaluate(() => (window.location.hash = '#/tab/other'));
await page.reload({ waitUntil: 'domcontentloaded' });
eq('the id survives a tab change and a reload', await id(), 'wohnzimmer');

const reloaded = page.waitForEvent('domcontentloaded', { timeout: 30000 });
await page.evaluate(() => (window.location.hash = '#/view/tablet?client=kueche'));
await reloaded;
eq('another id in the open page takes over', await id(), 'kueche');
eq('…and replaces the old one', query(), '?client=kueche');

await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
