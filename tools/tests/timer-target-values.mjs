// Time switch: values per event for several target datapoints (#1135) — the value list
// has a column per datapoint, entries may share the main value, and the event keeps
// which entry it chose.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/timer-target-values.mjs
//
// Runs through the screenshot harness (`?shot=1`): states are mocked, nothing is written.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const ID = 'w-timer-1135';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));

const ALL = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const at = (hour) => ({ kind: 'time', hour, minute: 0 });
const timer = (options = {}) => ({
    id: ID,
    type: 'timer',
    title: 'Licht Bewegung',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 8, h: 8 },
    options: {
        stateBaseId: 'aura.0.timers.t-1135',
        targetDp: 'demo.lampe.STATE',
        extraTargetDps: ['demo.lampe.brightness'],
        extraTargetValues: [{ on: '5', off: '0' }],
        value: 'true',
        allowEventValue: true,
        showTargetState: false,
        showLastRun: false,
        showNextRun: false,
        ...options,
    },
});
const obj = (id, type) => ({ [id]: { _id: id, type: 'state', common: { name: id, type, write: true }, native: {} } });

const browser = await chromium.launch();
const pageErrors = [];

async function open(widget) {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
    await page.evaluate(
        ([w, objects]) => {
            const s = window.__auraShot;
            s.captureWrites(true);
            s.mockObject(objects);
            s.mockServerState({});
            s.mock({});
            s.showWidgets([w]);
        },
        [widget, { ...obj('demo.lampe.STATE', 'boolean'), ...obj('demo.lampe.brightness', 'number') }],
    );
    await page.locator('.aura-widget-row').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    const options = () => page.evaluate((id) => window.__auraShot.widgetOptions(id), ID);
    return { page, ctx, options };
}

const editor = async () => {
    const { page, ctx, options } = await open(timer({ extraTargetDps: ['demo.x.y', 'demo.lampe.brightness'] }));
    await page.evaluate(() => {
        window.__auraShot.setEditMode(true);
        window.__auraShot.unfoldSections();
    });
    await page.waitForTimeout(400);
    await page.locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    await page.locator('button[data-field="eventValues"]').click();
    const add = page.getByTestId('timer-value-add');
    const row = (i) => page.getByTestId('timer-value-row').nth(i);
    for (const [i, [value, extra, label]] of [
        ['true', '10', 'Gedimmt'],
        ['true', '60', 'Hell'],
        ['false', '', 'Aus'],
    ].entries()) {
        await add.click();
        await row(i).locator('input').nth(0).fill(value);
        if (extra) await row(i).getByTestId('timer-value-extra').nth(1).fill(extra);
        await row(i).locator('input').nth(3).fill(label);
    }
    await page.waitForTimeout(300);
    same(
        'editor: one column per further datapoint',
        await page.getByTestId('timer-value-extra-title').allInnerTexts(),
        ['y', 'brightness'],
    );
    const list = (await options()).eventValues;
    same(
        'editor: own values stored at the index of their datapoint',
        list.map((v) => [v.value, v.extraValues ?? null, v.label]),
        [
            ['true', ['', '10'], 'Gedimmt'],
            ['true', ['', '60'], 'Hell'],
            ['false', null, 'Aus'],
        ],
    );
    check('editor: every entry has its own id', new Set(list.map((v) => v.id).filter(Boolean)).size === 3);
    await page.screenshot({ path: 'tools/tests/out/timer-target-values-editor.png' });
    await page.keyboard.press('Escape');
    await page.locator('button[title="Datenpunkt entfernen"]').first().click();
    await page.waitForTimeout(300);
    same(
        'editor: removing a datapoint drops its column',
        (await options()).eventValues.map((v) => v.extraValues ?? null),
        [['10'], ['60'], null],
    );
    await ctx.close();
};

const popup = async () => {
    const { page, ctx, options } = await open(
        timer({
            eventValues: [
                { id: 'dim', value: 'true', extraValues: ['10'], label: 'Gedimmt' },
                { id: 'hell', value: 'true', extraValues: ['60'], label: 'Hell' },
                { id: 'aus', value: 'false', label: 'Aus' },
            ],
            events: [
                {
                    id: 'a',
                    enabled: true,
                    weekdays: ALL,
                    trigger: at(6),
                    filter: 'all-days',
                    value: 'true',
                    valueId: 'dim',
                },
                {
                    id: 'b',
                    enabled: true,
                    weekdays: ALL,
                    trigger: { kind: 'dailyRange', from: at(18), to: at(22) },
                    filter: 'all-days',
                    value: 'true',
                    valueId: 'hell',
                },
            ],
        }),
    );
    const badges = async () => (await page.getByTestId('timer-value-badge').allInnerTexts()).map((s) => s.trim());
    same('list: entries with the same value keep their name, a range too', await badges(), ['Gedimmt', 'Hell']);
    await page.getByText('06:00').first().click();
    const buttons = page.locator('[data-testid="timer-value-choices"] button');
    await buttons.first().waitFor({ timeout: 5000 });
    const pressed = () => buttons.evaluateAll((els) => els.map((e) => e.getAttribute('aria-pressed') === 'true'));
    same('popup: only the chosen entry is pressed', await pressed(), [true, false, false]);
    check(
        'popup: the tooltip names all values',
        (await buttons.nth(1).getAttribute('title')) === 'Hell = true · 60',
        String(await buttons.nth(1).getAttribute('title')),
    );
    await buttons.nth(1).click();
    same('popup: the other entry with the same value can be chosen', await pressed(), [false, true, false]);
    await page.screenshot({ path: 'tools/tests/out/timer-target-values-popup.png' });
    await page.locator('button:has-text("Speichern")').last().click();
    await page.waitForTimeout(400);
    const ev = (await options()).events.find((e) => e.id === 'a');
    same('popup: the event keeps value and entry', [ev.value, ev.valueId], ['true', 'hell']);
    same('list: shows the new entry', await badges(), ['Hell', 'Hell']);
    await ctx.close();
};

await Promise.all([editor(), popup()]);
check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`timer-target-values: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
