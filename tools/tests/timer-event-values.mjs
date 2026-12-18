// Time switch: values per event (#1110) — the event popup offers the admin's value
// list (and no on/off), or derives its buttons from the target datapoint; the event
// list shows the label of a listed value.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/timer-event-values.mjs
//
// Runs through the screenshot harness (`?shot=1`): states are mocked, nothing is written.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const ALL = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TARGET = 'demo.bad.thermostat.setpoint';
const timer = (options = {}) => ({
    id: 'w-timer-1110',
    type: 'timer',
    title: 'Heizung Bad',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 8, h: 8 },
    options: {
        stateBaseId: 'aura.0.timers.t-1110',
        targetDp: TARGET,
        value: '21',
        allowEventValue: true,
        showTargetState: false,
        showLastRun: false,
        showNextRun: false,
        events: [
            { id: 'a', enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: 6, minute: 0 }, value: '21' },
            { id: 'b', enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: 22, minute: 0 }, value: '17' },
        ],
        ...options,
    },
});
const numberObj = (extra = {}) => ({
    [TARGET]: {
        _id: TARGET,
        type: 'state',
        common: {
            name: 'Sollwert',
            type: 'number',
            role: 'level.temperature',
            unit: '°C',
            min: 5,
            max: 30,
            step: 0.5,
            read: true,
            write: true,
            ...extra,
        },
        native: {},
    },
});

const browser = await chromium.launch();
const pageErrors = [];

async function open(widget, objects) {
    const ctx = await browser.newContext({ viewport: { width: 800, height: 700 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
    await page.evaluate(
        ([w, obj]) => {
            const s = window.__auraShot;
            s.captureWrites(true);
            s.mockObject(obj);
            s.mockServerState({});
            s.mock({});
            s.showWidgets([w]);
        },
        [widget, objects],
    );
    await page.locator('.aura-widget-row').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    return { page, ctx };
}
const badges = async (page) =>
    (await page.locator('[data-testid="timer-value-badge"]').allInnerTexts()).map((s) => s.trim());
async function openFirstEvent(page) {
    await page.getByText('06:00').first().click();
    await page
        .locator('[data-testid="timer-value-choices"], [data-testid="timer-value-number"]')
        .first()
        .waitFor({ timeout: 5000 });
}
const choiceTexts = async (page) =>
    (await page.locator('[data-testid="timer-value-choices"] button').allInnerTexts()).map((s) => s.trim());

// 1. Admin's list: exactly these buttons, no free field, labels in the event list.
{
    const { page, ctx } = await open(
        timer({
            eventValues: [
                { value: '21', label: 'Komfort', color: '#f97316' },
                { value: '17', label: 'Eco' },
                { value: '5', label: 'Frostschutz' },
            ],
        }),
        numberObj(),
    );
    check(
        'list: badges show the labels',
        JSON.stringify(await badges(page)) === JSON.stringify(['Komfort', 'Eco']),
        JSON.stringify(await badges(page)),
    );
    await openFirstEvent(page);
    const texts = await choiceTexts(page);
    check(
        'list: popup offers exactly the listed values',
        JSON.stringify(texts) === JSON.stringify(['Komfort', 'Eco', 'Frostschutz']),
        JSON.stringify(texts),
    );
    check('list: no on/off button', !texts.includes('Ein') && !texts.includes('Aus'));
    check(
        'list: no free field without eventValueFree',
        (await page.locator('[data-testid="timer-value-number"]').count()) === 0 &&
            (await page.locator('.fixed input[type="text"][placeholder*="21"]').count()) === 0,
    );
    check(
        'list: the event value is pressed',
        (await page.locator('[data-testid="timer-value-choices"] button[aria-pressed="true"]').innerText()).trim() ===
            'Komfort',
    );
    await page.screenshot({ path: 'tools/tests/out/timer-event-values-list.png' });
    await ctx.close();
}

// 2. List + free input on a number target: number field with unit.
{
    const { page, ctx } = await open(
        timer({ eventValues: [{ value: '21', label: 'Komfort' }], eventValueFree: true }),
        numberObj(),
    );
    await openFirstEvent(page);
    check('list + free: number field shown', (await page.locator('[data-testid="timer-value-number"]').count()) === 1);
    await ctx.close();
}

// 3. No list, number target: number field with unit, no on/off.
{
    const { page, ctx } = await open(timer(), numberObj());
    check(
        'auto number: badge carries the unit',
        (await badges(page))[0] === '21 °C',
        JSON.stringify(await badges(page)),
    );
    await openFirstEvent(page);
    check('auto number: no on/off buttons', (await page.locator('[data-testid="timer-value-choices"]').count()) === 0);
    const num = page.locator('[data-testid="timer-value-number"]');
    check(
        'auto number: number field with range',
        (await num.count()) === 1 &&
            (await num.getAttribute('min')) === '5' &&
            (await num.getAttribute('max')) === '30' &&
            (await num.getAttribute('step')) === '0.5',
    );
    check(
        'auto number: unit next to the field',
        (await page.locator('.fixed').getByText('°C', { exact: true }).count()) >= 1,
    );
    await page.screenshot({ path: 'tools/tests/out/timer-event-values-number.png' });
    await ctx.close();
}

// 4. No list, target with common.states: their entries as buttons.
{
    const { page, ctx } = await open(
        timer({
            value: '1',
            events: [
                { id: 'a', enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: 6, minute: 0 }, value: '2' },
            ],
        }),
        numberObj({ unit: undefined, states: { 0: 'Aus', 1: 'Auto', 2: 'Komfort' } }),
    );
    check(
        'auto states: badge shows the state text',
        (await badges(page))[0] === 'Komfort',
        JSON.stringify(await badges(page)),
    );
    await openFirstEvent(page);
    const texts = await choiceTexts(page);
    check(
        'auto states: buttons from common.states',
        JSON.stringify(texts) === JSON.stringify(['Aus', 'Auto', 'Komfort']),
        JSON.stringify(texts),
    );
    await ctx.close();
}

// 5. Boolean target: on/off as before.
{
    const { page, ctx } = await open(
        timer({
            value: 'true',
            events: [
                {
                    id: 'a',
                    enabled: true,
                    weekdays: ALL,
                    trigger: { kind: 'time', hour: 6, minute: 0 },
                    value: 'false',
                },
            ],
        }),
        {
            [TARGET]: {
                _id: TARGET,
                type: 'state',
                common: { name: 'Licht', type: 'boolean', role: 'switch', read: true, write: true },
                native: {},
            },
        },
    );
    await openFirstEvent(page);
    const texts = await choiceTexts(page);
    check('boolean: on/off buttons', JSON.stringify(texts) === JSON.stringify(['Ein', 'Aus']), JSON.stringify(texts));
    await ctx.close();
}

// 6. Admin: the value list editor — greyed without allowEventValue, import from common.states.
{
    const statesObj = numberObj({ unit: undefined, states: { 0: 'Aus', 1: 'Auto', 2: 'Komfort' } });
    const { page, ctx } = await open(timer({ allowEventValue: false }), statesObj);
    const id = 'w-timer-1110';
    await page.evaluate(() => {
        window.__auraShot.setEditMode(true);
        window.__auraShot.unfoldSections();
    });
    await page.waitForTimeout(400);
    await page.locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    await page.waitForTimeout(500);
    const btn = page.locator('button[data-field="eventValues"]');
    check('editor: list button greyed without allowEventValue', (await btn.isDisabled()) === true);
    await page
        .getByText('Wert pro Ereignis erlauben')
        .locator('xpath=ancestor::div[1]/following-sibling::button[1]')
        .click();
    await page.waitForTimeout(300);
    check('editor: list button usable with allowEventValue', (await btn.isDisabled()) === false);
    await btn.click();
    await page.getByText('Aus Datenpunkt übernehmen').click();
    await page.waitForTimeout(500);
    check('editor: import adds a row per state', (await page.locator('[data-testid="timer-value-row"]').count()) === 3);
    const opts = await page.evaluate((wid) => window.__auraShot.widgetOptions(wid), id);
    check(
        'editor: stored as eventValues',
        JSON.stringify(opts?.eventValues) ===
            JSON.stringify([
                { value: '0', label: 'Aus' },
                { value: '1', label: 'Auto' },
                { value: '2', label: 'Komfort' },
            ]),
        JSON.stringify(opts?.eventValues),
    );
    check('editor: free input off by default', !opts?.eventValueFree);
    await page.screenshot({ path: 'tools/tests/out/timer-event-values-editor.png' });
    await ctx.close();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`timer-event-values: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
