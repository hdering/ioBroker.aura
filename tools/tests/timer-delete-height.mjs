// Time switch (#1132): deleting an event asks first, an empty list keeps its add
// button although showAddButton is false, and autoHeight follows the event count.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --port 5197 --host 127.0.0.1
//   AURA_BASE=http://127.0.0.1:5197 node tools/tests/timer-delete-height.mjs
//
// Runs through the screenshot harness (`?shot=1`): writes are captured, nothing is sent.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
let failed = 0;
const check = (name, ok, detail = '') => {
    if (!ok) failed += 1;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail !== '' ? ` - ${detail}` : ''}`);
};

const ALL = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const events = (n) =>
    Array.from({ length: n }, (_, i) => ({
        id: `e${i}`,
        enabled: true,
        weekdays: ALL,
        trigger: { kind: 'time', hour: 6 + i, minute: 0 },
    }));

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1000, height: 1400 } })).newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
await page.evaluate(() => window.__auraShot.captureWrites(true));

let n = 0;
async function show(count, { layout, rows = 8, ...options } = {}) {
    const id = `w-timer-${++n}`;
    await page.evaluate(
        (w) => window.__auraShot.showWidgets([w]),
        {
            id,
            type: 'timer',
            title: 'Flurlicht',
            datapoint: '',
            ...(layout ? { layout } : {}),
            gridPos: { x: 0, y: 0, w: 8, h: rows },
            options: {
                stateBaseId: `aura.0.timers.${id}`,
                targetDp: 'demo.flur.licht',
                value: 'true',
                events: events(count),
                ...options,
            },
        },
    );
    await page.locator('.aura-widget-row').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(700);
    return id;
}
const stored = (id) => page.evaluate((i) => window.__auraShot.widgetOptions(i)?.events?.length, id);
const itemH = () => page.locator('.react-grid-item').first().evaluate((e) => Math.round(e.getBoundingClientRect().height));
const scrolls = () =>
    page
        .locator('.aura-widget-row')
        .first()
        .evaluate((r) =>
            [r, ...r.querySelectorAll('div')].some(
                (e) => /auto|scroll|hidden/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1,
            ),
        );
const addButton = () => page.locator('.aura-widget-row button', { hasText: 'Ereignis' });

// 1. Delete question, add button on the empty list — both fixed layouts.
for (const layout of ['default', 'compact']) {
    const id = await show(1, { layout, showAddButton: false });
    check(`${layout}: add button hidden while there is an event`, (await addButton().count()) === 0);
    const openRow = () => page.locator('.aura-widget-row button', { hasText: '06:00' }).click();
    const del = page.getByTestId('timer-event-delete');
    await openRow();
    await del.click();
    check(`${layout}: delete asks`, await page.getByText('Dieses Ereignis löschen?').isVisible());
    if (layout === 'default') await page.screenshot({ path: 'node_modules/.cache/timer-delete-confirm.png' });
    check(`${layout}: nothing deleted yet`, (await stored(id)) === 1);
    await page.keyboard.press('Escape');
    check(
        `${layout}: Escape closes the question only`,
        (await page.getByText('Dieses Ereignis löschen?').count()) === 0 && (await del.isVisible()),
    );
    await del.click();
    await page.getByRole('button', { name: 'Ja', exact: true }).click();
    await page.waitForTimeout(400);
    check(`${layout}: deleted after "Ja"`, (await stored(id)) === 0, await stored(id));
    check(`${layout}: add button on the empty list`, (await addButton().count()) === 1);
    await addButton().click();
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await page.waitForTimeout(400);
    check(`${layout}: new event created`, (await stored(id)) === 1, await stored(id));
    check(`${layout}: add button hidden again`, (await addButton().count()) === 0);
}

// 2. Height follows the events.
for (const layout of ['default', 'compact']) {
    await show(12, { layout });
    const fixed = await itemH();
    check(`${layout}: off scrolls in the stored box`, await scrolls());
    const h = [];
    for (const c of [0, 2, 12]) {
        await show(c, { layout, autoHeight: true });
        h.push(await itemH());
        check(`${layout}: ${c} events fit without scrolling`, !(await scrolls()));
    }
    if (layout === 'default') await page.screenshot({ path: 'node_modules/.cache/timer-auto-height.png' });
    check(`${layout}: grows with the events`, h[0] <= h[1] && h[1] < h[2] && h[2] > fixed, `${h} / fixed ${fixed}`);
}
{
    const id = await show(2, { autoHeight: true });
    const before = await itemH();
    for (let i = 0; i < 3; i++) {
        await addButton().click();
        await page.getByRole('button', { name: 'Speichern', exact: true }).click();
        await page.waitForTimeout(400);
    }
    check('adding events in place grows the widget', (await stored(id)) === 5 && (await itemH()) > before);
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
