// Time switch: switching display (#1073) — live target value in the header, the
// adapter's last / next write in the status line, markers on the event rows and
// the hand when the target was changed by hand after the last switching.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/timer-switch-display.mjs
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
const BASE_ID = 'aura.0.timers.t-1073';
const timer = (options = {}, layout) => ({
    id: 'w-timer',
    type: 'timer',
    title: 'Flurlicht',
    datapoint: '',
    ...(layout ? { layout } : {}),
    gridPos: { x: 0, y: 0, w: 8, h: 8 },
    options: {
        stateBaseId: BASE_ID,
        targetDp: 'demo.flur.licht',
        value: 'true',
        allowEventValue: true,
        events: [
            { id: 'on', enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: 7, minute: 0 }, value: 'true' },
            { id: 'off', enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: 19, minute: 30 }, value: 'false' },
        ],
        ...options,
    },
});

const now = Date.now();
const run = (eventId, value, ts) => JSON.stringify({ ts, eventId, label: null, value, source: 'event' });
const defaultStates = {
    'demo.flur.licht': { val: true, lc: now - 3600000 },
    [`${BASE_ID}.lastRun`]: run('on', true, now - 3600000),
    [`${BASE_ID}.nextRun`]: run('off', false, now + 3600000),
};

const browser = await chromium.launch();
const pageErrors = [];

async function open(widget, states, objects = {}) {
    const ctx = await browser.newContext({ viewport: { width: 700, height: 500 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
    await page.evaluate(
        ([w, st, obj]) => {
            const s = window.__auraShot;
            s.captureWrites(true);
            s.mockObject(obj);
            s.mockServerState(st);
            s.mock(st);
            s.showWidgets([w]);
        },
        [widget, states, objects],
    );
    await page.locator('.aura-widget-row').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(600);
    return { page, ctx };
}
const text = async (page, sel) => ((await page.locator(sel).count()) ? (await page.locator(sel).first().innerText()).trim() : null);

// 1. Default layout: state chip, last / next, row markers.
{
    const { page, ctx } = await open(timer(), defaultStates);
    check('chip shows "Ein"', (await text(page, '.aura-timer-state')) === 'Ein', await text(page, '.aura-timer-state'));
    check(
        'chip is marked on',
        (await page.locator('.aura-timer-state').first().getAttribute('data-state')) === 'on',
    );
    const last = await text(page, '.aura-timer-last');
    const next = await text(page, '.aura-timer-next');
    check('status line: last switching', !!last && last.endsWith('→ Ein'), last);
    check('status line: next switching', !!next && next.endsWith('→ Aus'), next);
    check('last event row has the check', (await page.locator('.aura-timer-last-marker').count()) === 1);
    check('next event row has the arrow', (await page.locator('.aura-timer-next-marker').count()) === 1);
    check('no hand without a manual change', (await page.locator('.aura-timer-manual').count()) === 0);
    await page.screenshot({ path: 'tools/tests/out/timer-switch-display-default.png' });
    await ctx.close();
}

// 2. Changed by hand after the last switching.
{
    const { page, ctx } = await open(timer(), {
        ...defaultStates,
        'demo.flur.licht': { val: false, lc: now - 60000 },
    });
    check('manual: chip shows "Aus"', (await text(page, '.aura-timer-state')) === 'Aus');
    check('manual: hand is shown', (await page.locator('.aura-timer-manual').count()) === 1);
    const tip = await page.locator('.aura-timer-state').first().getAttribute('title');
    check('manual: tooltip says so', !!tip && tip.includes('Von Hand geändert'), tip);
    await ctx.close();
}

// 3. Numeric target with unit from the object.
{
    const { page, ctx } = await open(
        timer({ targetDp: 'demo.bad.soll', value: '21' }),
        {
            'demo.bad.soll': { val: 21, lc: now - 3600000 },
            [`${BASE_ID}.lastRun`]: run('on', 21, now - 3600000),
        },
        {
            'demo.bad.soll': {
                _id: 'demo.bad.soll',
                type: 'state',
                common: { name: 'Soll', type: 'number', role: 'level.temperature', unit: '°C', read: true, write: true },
                native: {},
            },
        },
    );
    check('number: chip "21 °C"', (await text(page, '.aura-timer-state')) === '21 °C', await text(page, '.aura-timer-state'));
    check('number: last run with unit', ((await text(page, '.aura-timer-last')) ?? '').endsWith('→ 21 °C'));
    check('number: no next run → no arrow', (await page.locator('.aura-timer-next').count()) === 0);
    await ctx.close();
}

// 4. Several targets.
{
    const { page, ctx } = await open(timer({ extraTargetDps: ['demo.a', 'demo.b'] }), {
        ...defaultStates,
        'demo.a': false,
        'demo.b': true,
    });
    check('several targets: "2/3 ein"', (await text(page, '.aura-timer-state')) === '2/3 ein', await text(page, '.aura-timer-state'));
    await ctx.close();
}

// 5. Everything switched off: old status line, no chip, no markers.
{
    const { page, ctx } = await open(
        timer({ showTargetState: false, showLastRun: false, showNextRun: false }),
        defaultStates,
    );
    check('off: no chip', (await page.locator('.aura-timer-state').count()) === 0);
    check('off: no run line', (await page.locator('.aura-timer-runs').count()) === 0);
    check('off: no markers', (await page.locator('.aura-timer-last-marker, .aura-timer-next-marker').count()) === 0);
    const body = await page.locator('.aura-widget-row').first().innerText();
    check('off: counts shown again', body.includes('2 aktive / 2 Ereignisse'), body);
    await ctx.close();
}

// 6. Master switched off: no next switching.
{
    const { page, ctx } = await open(timer({ enabled: false }), defaultStates);
    check('master off: no next run', (await page.locator('.aura-timer-next').count()) === 0);
    check('master off: last run still shown', (await page.locator('.aura-timer-last').count()) === 1);
    await ctx.close();
}

// 7. Compact layout: the chip takes the place of the count.
{
    const { page, ctx } = await open(timer({}, 'compact'), defaultStates);
    check('compact: chip in the header', (await text(page, '.aura-timer-state')) === 'Ein');
    check('compact: markers on rows', (await page.locator('.aura-timer-last-marker').count()) === 1);
    await page.screenshot({ path: 'tools/tests/out/timer-switch-display-compact.png' });
    await ctx.close();
}

// 8. Custom layout built from the default preset carries the chip.
{
    const probe = await open(timer(), defaultStates);
    const customGrid = await probe.page.evaluate(async (w) => {
        const m = await import('/src-vis/utils/customGridPresets/index.ts');
        return m.buildCustomGridFromLayout(w, 'default');
    }, timer());
    await probe.ctx.close();
    check('custom: preset has the target-state cell', JSON.stringify(customGrid).includes('target-state'));
    const { page, ctx } = await open(timer({ customGrid }, 'custom'), defaultStates);
    check('custom: chip rendered', (await text(page, '.aura-timer-state')) === 'Ein');
    await ctx.close();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`timer-switch-display: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
