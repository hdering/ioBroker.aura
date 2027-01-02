// Media player (#1094): button sizes in px, times built from numbers, and shuffle/repeat
// sharing one datapoint (WiiM `loopmode`), including the separate status datapoint.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --port 5199
//   AURA_BASE=http://localhost:5199 node tools/tests/mediaplayer-controls.mjs
//
// Values, objects and writes stay inside the screenshot harness.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { measureWidget } = createRequire(import.meta.url)('../../lib/mcp/measure.js');
const METRICS = JSON.parse(readFileSync('public/ai/aura-widget-metrics.json', 'utf8'));

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const W = 'wiim.0.Wohnzimmer';
const objects = JSON.parse(readFileSync('tools/tests/fixtures/wiim.json', 'utf8'));

let failed = 0;
const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` - ${detail}` : ''}`);
};

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 40000 });

const OPTIONS = {
    titleDp: `${W}.title`,
    artistDp: `${W}.artist`,
    playStateDp: `${W}.status`,
    playValue: 'play',
    playDp: `${W}.resume`,
    pauseDp: `${W}.pause`,
    stopDp: `${W}.stop`,
    nextDp: `${W}.next`,
    prevDp: `${W}.previous`,
    shuffleDp: `${W}.loopmode`,
    repeatDp: `${W}.loopmode`,
    modeStateDp: `${W}.loop_mode`,
    mediaProgressDp: `${W}.curpos`,
    mediaLengthDp: `${W}.tracklength`,
    volumeDp: `${W}.volume`,
    muteDp: `${W}.mute`,
};
let seq = 0;
async function show(options = {}, { layout = 'default', h = 12, loop = 2 } = {}) {
    const widget = {
        id: `w-mc-${++seq}`,
        type: 'mediaplayer',
        title: 'WiiM',
        datapoint: '',
        layout,
        gridPos: { x: 0, y: 0, w: 20, h },
        options: { ...OPTIONS, ...options },
    };
    const values = {
        [`${W}.title`]: 'Blue in Green',
        [`${W}.artist`]: 'Miles Davis',
        [`${W}.status`]: 'play',
        [`${W}.curpos`]: 222.4,
        [`${W}.tracklength`]: 358.2,
        [`${W}.volume`]: 50,
        [`${W}.mute`]: false,
        // The writable one still holds an old command, the device reports `loop`.
        [`${W}.loopmode`]: 4,
        [`${W}.loop_mode`]: loop,
    };
    await page.evaluate(
        ([wd, v, objs]) => {
            window.__auraShot.mockObject(objs);
            window.__auraShot.mock(v);
            window.__auraShot.mockServerState(v);
            window.__auraShot.showWidgets([wd]);
        },
        [widget, values, objects],
    );
    await page.waitForSelector('.react-grid-item svg.lucide-pause');
    await page.waitForTimeout(400);
    if (process.env.SHOT) {
        await page
            .locator('.react-grid-item')
            .first()
            .screenshot({ path: `${process.env.SHOT}-${seq}.png` });
    }
    return widget;
}
const button = (icon) => page.locator(`.react-grid-item button:has(svg.lucide-${icon})`).first();
const size = async (icon) => {
    const b = await button(icon).boundingBox();
    return `${Math.round(b.width)}x${Math.round(b.height)}`;
};
const text = () => page.locator('.react-grid-item').first().innerText();

await show();
check(
    'unset: built-in sizes',
    (await size('pause')) === '38x38' && (await size('skip-back')) === '28x28',
    `${await size('pause')} ${await size('skip-back')}`,
);
check('times come from the numbers', /03:42[\s\S]*05:58/.test(await text()), await text());
check(
    'shuffle and repeat follow the status datapoint',
    (await button('shuffle').getAttribute('aria-pressed')) === 'true' &&
        (await button('repeat').getAttribute('aria-pressed')) === 'true',
);

await page.evaluate(() => window.__auraShot.captureWrites(true));
await button('shuffle').click();
await page.waitForTimeout(150);
const write = await page.evaluate(() => window.__auraShot.lastWrite);
check('shuffle off keeps repeat: 2 → 0', write?.id === `${W}.loopmode` && write?.val === 0, JSON.stringify(write));

await show({ showTime: false });
check('showTime false hides the times', !/03:42|05:58/.test(await text()), await text());

await show({}, { layout: 'compact', h: 4 });
check('compact: no time line unless asked for', !/03:42/.test(await text()), await text());
await show({ showTime: true }, { layout: 'compact', h: 4 });
check('compact: showTime true shows it', /03:42/.test(await text()), await text());

for (const layout of ['default', 'compact']) {
    await show({ buttonSize: 44, playButtonSize: 60 }, { layout, h: 16 });
    check(
        `${layout}: own sizes`,
        (await size('pause')) === '60x60' &&
            (await size('skip-back')) === '44x44' &&
            (await size('volume-2')) === '44x44',
        `${await size('pause')} ${await size('skip-back')} ${await size('volume-2')}`,
    );
}
await show({ buttonSize: 44 }, { h: 16 });
check('Play follows the other buttons', (await size('pause')) === '54x54', await size('pause'));

// What aura_measure adds has to be what the rows really grow by.
const rows = () =>
    page.evaluate(() => {
        const px = (icon) =>
            document
                .querySelector(`.react-grid-item svg.lucide-${icon}`)
                .closest('button')
                .parentElement.getBoundingClientRect().height;
        return px('pause') + px('volume-2');
    });
const small = await show({ showCover: false }, { h: 16 });
const before = await rows();
const large = await show({ showCover: false, buttonSize: 44, playButtonSize: 60 }, { h: 16 });
const grown = (await rows()) - before;
const min = (w) => measureWidget(w, { metrics: METRICS, grid: { rowHeight: 20, margin: 4 } }).requiredPx;
// The measured baseline has no mute button; its 28 px are only counted once sizes are set.
check(
    'aura_measure covers the larger buttons',
    min(large) - min(small) >= grown,
    `${min(large) - min(small)} vs ${grown}`,
);

// The editor writes plain numbers, and clearing the field goes back to the built-in size.
const edited = await show({}, { h: 16 });
await page.evaluate(() => {
    window.__auraShot.unfoldSections();
    window.__auraShot.setEditMode(true);
});
await page.waitForTimeout(500);
const card = page.locator('.react-grid-item').first();
await card.hover();
await card.locator('.aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
const modal = page.locator('.aura-widget-edit-modal');
await modal.waitFor({ timeout: 5000 });
const field = modal.locator('label:has-text("Übrige Tasten") input');
const play = modal.locator('label:has-text("Play") input[type="number"]');
const stored = () => page.evaluate((id) => window.__auraShot.widgetOptions(id)?.buttonSize, edited.id);
await field.scrollIntoViewIfNeeded();
await field.fill('44');
await page.waitForTimeout(600);
check('editor stores the size in px', (await stored()) === 44, String(await stored()));
check('Play placeholder shows its derived size', (await play.getAttribute('placeholder')) === '54');
if (process.env.SHOT) await modal.screenshot({ path: `${process.env.SHOT}-editor.png` });
await field.fill('');
await page.waitForTimeout(600);
check('an empty field removes it', (await stored()) == null, String(await stored()));

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
