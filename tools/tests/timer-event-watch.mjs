// Time switch: catch-up and follow per event (#1107, step 2) — the event popup offers
// "Nachholen" under the conditions (greyed out without a condition), a range offers
// "follow the condition" (which greys catch-up out), and the choice is saved.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/timer-event-watch.mjs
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
const HOME = { datapoint: 'demo.presence.home', operator: 'true', value: '' };
const WID = 'w-timer-watch';
const timer = (events) => ({
    id: WID,
    type: 'timer',
    title: 'Licht Flur',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 8, h: 8 },
    options: {
        stateBaseId: 'aura.0.timers.t-watch',
        targetDp: 'demo.flur.light',
        value: 'true',
        allowEventConditions: true,
        showTargetState: false,
        showLastRun: false,
        showNextRun: false,
        events,
    },
});

const browser = await chromium.launch();
const pageErrors = [];

async function open(widget, states = {}) {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
    await page.evaluate(
        ([w, st]) => {
            const s = window.__auraShot;
            s.captureWrites(true);
            s.mockServerState(st);
            s.mock(st);
            s.showWidgets([w]);
        },
        [widget, states],
    );
    await page.locator('.aura-widget-row').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    return { page, ctx };
}
const savedEvent = (page) => page.evaluate((id) => window.__auraShot.widgetOptions(id)?.events?.[0], WID);
const save = (page) => page.locator('.fixed').getByRole('button', { name: 'Speichern' }).click();

// 1. Time event with a condition: catch-up selectable, "until" saved with its time.
{
    const { page, ctx } = await open(
        timer([
            {
                id: 'a',
                enabled: true,
                weekdays: ALL,
                trigger: { kind: 'time', hour: 18, minute: 0 },
                conditions: { clauses: [HOME], logic: 'AND' },
            },
        ]),
    );
    await page.getByText('18:00').first().click();
    const watch = page.locator('[data-testid="timer-event-watch"]');
    await watch.waitFor({ timeout: 5000 });
    check(
        'time: no follow option outside a range',
        (await page.locator('[data-testid="timer-event-follow"]').count()) === 0,
    );
    const sel = page.locator('[data-testid="timer-event-catchup"]');
    check('time: catch-up enabled with a condition', await sel.isEnabled());
    await sel.selectOption('until');
    const time = watch.locator('input').last();
    await time.fill('23:30');
    await time.blur();
    await page.screenshot({ path: 'tools/tests/out/timer-event-watch-until.png' });
    await save(page);
    await page.waitForTimeout(300);
    const ev = await savedEvent(page);
    check(
        'time: catch-up until saved',
        ev?.conditions?.catchUp === 'until' && ev?.conditions?.catchUpUntil === '23:30',
        JSON.stringify(ev?.conditions),
    );
    check('time: clauses kept', ev?.conditions?.clauses?.length === 1, JSON.stringify(ev?.conditions));

    // Back to minutes: the default 60 is saved, "until" is dropped.
    await page.getByText('18:00').first().click();
    await sel.waitFor({ timeout: 5000 });
    await sel.selectOption('minutes');
    await save(page);
    await page.waitForTimeout(300);
    const ev2 = await savedEvent(page);
    check(
        'time: minutes saved with default, until dropped',
        ev2?.conditions?.catchUp === 'minutes' &&
            ev2?.conditions?.catchUpMinutes === 60 &&
            ev2?.conditions?.catchUpUntil === undefined,
        JSON.stringify(ev2?.conditions),
    );
    await ctx.close();
}

// 1b. Time since the last change (#1134): offered, minutes saved, readable in the tooltip.
{
    const { page, ctx } = await open(
        timer([
            {
                id: 'a',
                enabled: true,
                weekdays: ALL,
                trigger: { kind: 'time', hour: 18, minute: 0 },
                conditions: { clauses: [HOME], logic: 'AND' },
            },
        ]),
    );
    await page.getByText('18:00').first().click();
    const box = page.locator('[data-testid="timer-event-conditions"]');
    await box.locator('[data-testid="clause-operator"]').selectOption('unchangedFor');
    await box.getByPlaceholder('10', { exact: true }).fill('15');
    await page.screenshot({ path: 'tools/tests/out/timer-event-unchanged-for.png' });
    await save(page);
    await page.waitForTimeout(300);
    const c = (await savedEvent(page))?.conditions?.clauses?.[0];
    check('age: operator and minutes saved', c?.operator === 'unchangedFor' && c?.value === '15', JSON.stringify(c));
    const title = await page.locator('[data-testid="timer-conditions"]').first().getAttribute('title');
    check('age: tooltip readable', /Unverändert seit 15/.test(title ?? ''), title ?? '');
    await ctx.close();
}

// 2. No condition yet: catch-up greyed out with the reason.
{
    const { page, ctx } = await open(
        timer([{ id: 'a', enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: 18, minute: 0 } }]),
    );
    await page.getByText('18:00').first().click();
    await page.locator('[data-testid="timer-event-watch"]').waitFor({ timeout: 5000 });
    check('no condition: catch-up disabled', await page.locator('[data-testid="timer-event-catchup"]').isDisabled());
    check(
        'no condition: reason shown',
        (await page.locator('.fixed .aura-cfg-unavailable-reason').first().innerText()).includes('Bedingung'),
    );
    await ctx.close();
}

// 3. Range: follow greys catch-up out and is saved; catch-up is not saved alongside.
{
    const { page, ctx } = await open(
        timer([
            {
                id: 'a',
                enabled: true,
                weekdays: ALL,
                trigger: { kind: 'range', fromIso: '2030-01-01T18:00', toIso: '2030-01-01T23:00' },
                conditions: { clauses: [HOME], logic: 'AND', catchUp: 'minutes', catchUpMinutes: 30 },
            },
        ]),
    );
    await page.locator('.aura-widget-row').getByText(/ – /).first().click();
    const follow = page.locator('[data-testid="timer-event-follow"]');
    await follow.waitFor({ timeout: 5000 });
    check('range: follow offered', (await follow.count()) === 1);
    await follow.check();
    check('range: follow greys catch-up out', await page.locator('[data-testid="timer-event-catchup"]').isDisabled());
    await page.screenshot({ path: 'tools/tests/out/timer-event-watch-follow.png' });
    await save(page);
    await page.waitForTimeout(300);
    const ev = await savedEvent(page);
    check(
        'range: follow saved, catch-up dropped',
        ev?.conditions?.follow === true && ev?.conditions?.catchUp === undefined,
        JSON.stringify(ev?.conditions),
    );
    await ctx.close();
}

// 4. Status line: a waiting skip shows "wartet auf Bedingung bis …".
{
    const widget = timer([
        {
            id: 'a',
            enabled: true,
            weekdays: ALL,
            trigger: { kind: 'time', hour: 0, minute: 1 },
            conditions: { clauses: [HOME], logic: 'AND', catchUp: 'until', catchUpUntil: '23:59' },
        },
    ]);
    widget.options.showLastRun = true;
    const ts = new Date();
    ts.setHours(0, 1, 0, 0);
    const until = new Date();
    until.setHours(23, 59, 0, 0);
    const skip = { ts: ts.getTime(), eventId: 'a', label: null, source: 'skipped', waitUntil: until.getTime() };
    const { page, ctx } = await open(widget, { 'aura.0.timers.t-watch.lastSkip': JSON.stringify(skip) });
    const line = await page
        .locator('.aura-timer-last')
        .first()
        .innerText()
        .catch(() => '');
    check('status: waiting text', line.includes('wartet auf Bedingung bis 23:59'), line);
    await page.screenshot({ path: 'tools/tests/out/timer-event-watch-status.png' });
    await ctx.close();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`timer-event-watch: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
