// Installing admin, layouts and ?client= links as separate apps (#1149).
//
//   AURA_BASE=http://127.0.0.1:5236 node tools/tests/app-manifest-ui.mjs
//
// Needs a dev server; no ioBroker connection.
/* global document, window */
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://127.0.0.1:5174';
let failed = 0;
const eq = (name, got, want) => {
    const ok = got === want;
    if (!ok) failed++;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` - got ${got}, want ${want}`}`);
};

const browser = await chromium.launch();
const page = await browser.newPage();
const open = async (path) => {
    await page.goto('about:blank');
    await page.goto(`${BASE}/${path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('root')?.childElementCount > 0, null, { timeout: 60000 });
};
const head = () =>
    page.evaluate(() => ({
        manifest: document.querySelector('link[rel="manifest"]').getAttribute('href'),
        icon: document.querySelector('link[rel="apple-touch-icon"]').getAttribute('href'),
        title: document.querySelector('meta[name="apple-mobile-web-app-title"]').content,
    }));
const here = () => page.evaluate(() => window.location.search + window.location.hash);

await open('');
let h = await head();
eq('root keeps the plain manifest', h.manifest, './manifest.webmanifest');
eq('root is called Aura', h.title, 'Aura');

await open('?client=ipad#/admin/login');
h = await head();
eq('admin has its own manifest', h.manifest, './manifest.webmanifest?start=%2Fadmin&name=Aura+Admin&client=ipad');
eq('admin has its own icon', h.icon, './apple-touch-icon-admin.png');
eq('admin has its own name', h.title, 'Aura Admin');

await page.evaluate(() => (window.location.hash = '#/view/default/tab/x'));
await page.waitForFunction(() => document.querySelector('link[rel="manifest"]').href.includes('view'));
h = await head();
eq('the manifest follows the navigation', /start=%2Fview%2Fdefault&/.test(h.manifest), true);
eq('a layout has the Aura icon', h.icon, './apple-touch-icon.png');

await open('?client=ipad&start=%2Fview%2Ftablet');
eq('an installed layout starts on its route', await here(), '?client=ipad&start=%2Fview%2Ftablet#/view/tablet');
await page.evaluate(() => (window.location.hash = '#/admin/login'));
await page.waitForFunction(() => !window.location.search.includes('start'), null, { timeout: 15000 });
eq('another page drops the start page from the address', await here(), '?client=ipad#/admin/login');
await open('?start=%2Fadmin');
eq('an installed admin starts in the admin', (await here()).startsWith('?start=%2Fadmin#/admin'), true);
await open('?start=%2Fadmin#/view/tablet');
eq('a route in the hash wins', await here(), '#/view/tablet');
await open('?start=https%3A%2F%2Fevil.example');
eq('a foreign start page is ignored', await here(), '');

// The adapter writes the name into the page; it must survive until the layouts are loaded.
await page.route(/\?start=%2Fview%2Fnot-loaded$/, async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace('app-title" content="Aura"', 'app-title" content="Flur"');
    await route.fulfill({ response: res, body });
});
await open('?start=%2Fview%2Fnot-loaded');
eq('the delivered name stays while the layout is unknown', (await head()).title, 'Flur');

await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
