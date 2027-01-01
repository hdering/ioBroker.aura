// Time switch: daily range (#1117) — every day from a time or sun event to a time or
// sun event (sunset → sunrise), weekdays for the start, and the off delay of a range
// that follows its condition ("light on motion at night, off 2 min after the last").
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/timer-daily-range.mjs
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
const MOTION = { datapoint: 'demo.flur.motion', operator: 'true', value: '' };
const WID = 'w-timer-daily';
const timer = (events) => ({
    id: WID,
    type: 'timer',
    title: 'Licht Flur',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 8, h: 8 },
    options: {
        stateBaseId: 'aura.0.timers.t-daily',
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

async function open(widget) {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 1000 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
    await page.evaluate((w) => {
        const s = window.__auraShot;
        s.captureWrites(true);
        s.mockServerState({});
        s.mock({});
        s.showWidgets([w]);
    }, widget);
    await page.locator('.aura-widget-row').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    return { page, ctx };
}
const savedEvent = (page) => page.evaluate((id) => window.__auraShot.widgetOptions(id)?.events?.[0], WID);
const save = (page) => page.locator('.fixed').getByRole('button', { name: 'Speichern' }).click();

// 1. A time event switched to "Täglich": sunset → sunrise by default, weekdays shown.
{
    const { page, ctx } = await open(
        timer([{ id: 'a', enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: 18, minute: 0 } }]),
    );
    await page.getByText('18:00').first().click();
    await page.locator('.fixed').getByRole('button', { name: 'Täglich' }).click();
    const editor = page.locator('[data-testid="timer-event-daily-range"]');
    await editor.waitFor({ timeout: 5000 });
    const selects = editor.locator('select');
    check('daily: two points', (await selects.count()) === 2);
    check('daily: default from = sunset', (await selects.nth(0).inputValue()) === 'sunset');
    check('daily: default to = sunrise', (await selects.nth(1).inputValue()) === 'sunrise');
    check('daily: weekdays shown', (await page.locator('.fixed').getByText('Wochentage').count()) > 0);
    // From: sunset + 15 min; to: a clock time 06:30.
    await editor.locator('input[type="number"]').first().fill('15');
    await selects.nth(1).selectOption('time');
    const time = editor.locator('input').last();
    await time.fill('06:30');
    await time.blur();
    await page.screenshot({ path: 'tools/tests/out/timer-daily-range-edit.png' });
    await save(page);
    await page.waitForTimeout(300);
    const ev = await savedEvent(page);
    const t = ev?.trigger;
    check(
        'daily: saved',
        t?.kind === 'dailyRange' &&
            t.from?.kind === 'astro' &&
            t.from.event === 'sunset' &&
            t.from.offsetMin === 15 &&
            t.to?.kind === 'time' &&
            t.to.hour === 6 &&
            t.to.minute === 30,
        JSON.stringify(t),
    );
    const row = await page.locator('.aura-widget-row').first().innerText();
    check('daily: row shows from – to', row.includes('06:30') && row.includes('–'), row);
    await page.screenshot({ path: 'tools/tests/out/timer-daily-range-row.png' });
    await ctx.close();
}

// 2. Follow + off delay: offered on a daily range, saved, dropped again without follow.
{
    const { page, ctx } = await open(
        timer([
            {
                id: 'a',
                enabled: true,
                weekdays: ALL,
                trigger: {
                    kind: 'dailyRange',
                    from: { kind: 'astro', event: 'sunset', offsetMin: 0 },
                    to: { kind: 'astro', event: 'sunrise', offsetMin: 0 },
                },
                conditions: { clauses: [MOTION], logic: 'AND' },
            },
        ]),
    );
    await page.locator('.aura-widget-row').getByText(/ – /).first().click();
    const follow = page.locator('[data-testid="timer-event-follow"]');
    await follow.waitFor({ timeout: 5000 });
    check('follow: offered on a daily range', (await follow.count()) === 1);
    check(
        'off delay: hidden without follow',
        (await page.locator('[data-testid="timer-event-follow-off"]').count()) === 0,
    );
    await follow.check();
    const off = page.locator('[data-testid="timer-event-follow-off"]');
    await off.fill('2');
    await page.screenshot({ path: 'tools/tests/out/timer-daily-range-follow.png' });
    await save(page);
    await page.waitForTimeout(300);
    const ev = await savedEvent(page);
    check(
        'follow: saved with off delay',
        ev?.conditions?.follow === true && ev?.conditions?.followOffMin === 2,
        JSON.stringify(ev?.conditions),
    );

    // Do not switch back (#1134): saved as followBack false, the off delay goes.
    await page.locator('.aura-widget-row').getByText(/ – /).first().click();
    await follow.waitFor({ timeout: 5000 });
    await page.locator('[data-testid="timer-event-follow-oneway"]').check();
    await page.locator('[data-testid="timer-event-follow-off"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'tools/tests/out/timer-daily-range-oneway.png' });
    await save(page);
    await page.waitForTimeout(300);
    const one = await savedEvent(page);
    check(
        'do not switch back: saved, no off delay',
        one?.conditions?.follow === true &&
            one?.conditions?.followBack === false &&
            one?.conditions?.followOffMin === undefined,
        JSON.stringify(one?.conditions),
    );

    await page.locator('.aura-widget-row').getByText(/ – /).first().click();
    await follow.waitFor({ timeout: 5000 });
    await follow.uncheck();
    await save(page);
    await page.waitForTimeout(300);
    const ev2 = await savedEvent(page);
    check(
        'follow off: off delay dropped',
        ev2?.conditions?.follow === undefined && ev2?.conditions?.followOffMin === undefined,
        JSON.stringify(ev2?.conditions),
    );
    await ctx.close();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`timer-daily-range: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
