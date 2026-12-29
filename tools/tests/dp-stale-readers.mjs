// Verifies that every reader of a datapoint shows a value that changed while nobody was
// subscribed to it - after opening a tab for the first time and after a dropped
// connection.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/dp-stale-readers.mjs
//
// After a page load the values of all tabs are prefetched, but only the mounted tab
// subscribes. Opening another tab later finds cache entries nobody kept current. The
// first reader to subscribe used to vouch for such an entry while it was still re-reading
// it, so every later reader kept the state from the page load until the datapoint happened
// to change again: an htmlTemplate next to a condition on the same datapoint, the second
// widget on a datapoint. HTML widgets, charts and the adapter weather never re-read a
// cached value at all.
//
// That needs a server that answers with a delay - `mockServerState` answers synchronously
// and hides it - so this test brings its own fake socket: it answers after some
// milliseconds and sends a stateChange only for subscribed IDs. No ioBroker needed.
// state-cache-confirm.mjs checks the cache itself, without a browser.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 600 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

// ── fake server ───────────────────────────────────────────────────────────────
await page.route('**/socket.io/**', (route) => route.abort());
await page.addInitScript(() => {
    // No random spread of the first request after a reconnect.
    Math.random = () => 0;
    const states = {};
    const subscribed = new Set();
    const handlers = new Map();
    const fire = (ev, ...args) => (handlers.get(ev) ?? []).forEach((cb) => cb(...args));
    const socket = {
        connected: false,
        on(ev, cb) {
            handlers.set(ev, [...(handlers.get(ev) ?? []), cb]);
            return socket;
        },
        emit(ev, ...args) {
            const cb = args[args.length - 1];
            if (ev === 'subscribe') {
                [args[0]].flat().forEach((id) => subscribed.add(id));
            }
            if (ev === 'unsubscribe') {
                [args[0]].flat().forEach((id) => subscribed.delete(id));
            }
            if (typeof cb !== 'function') {
                return socket;
            }
            const answer = ev === 'getState' ? (states[args[0]] ?? null) : null;
            setTimeout(() => socket.connected && cb(null, answer), 15);
            return socket;
        },
        disconnect() {},
        destroy() {},
    };
    window.io = { connect: () => socket };
    window.__server = {
        /** New values; only subscribed clients hear of them. */
        set(values, ts) {
            for (const [id, val] of Object.entries(values)) {
                states[id] = { val, ack: true, ts, lc: ts };
                if (socket.connected && subscribed.has(id)) fire('stateChange', id, states[id]);
            }
        },
        up() {
            socket.connected = true;
            fire('connect');
        },
        drop() {
            socket.connected = false;
            subscribed.clear();
            fire('disconnect');
        },
    };
});
const server = (fn, ...args) => page.evaluate(([f, a]) => window.__server[f](...a), [fn, args]);
const shot = (fn, ...args) => page.evaluate(([f, a]) => window.__auraShot[f](...a), [fn, args]);

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 20000 });
await server('up');

// ── widgets ───────────────────────────────────────────────────────────────────
const widget = (id, type, datapoint, slot, options = {}) => ({
    id,
    type,
    title: id,
    datapoint,
    gridPos: { x: slot * 8, y: 0, w: 8, h: 4 },
    options,
});
const plain = (id, dp, slot) => widget(id, 'value', dp, slot);
const template = (id, dp, slot) =>
    widget(id, 'value', 'demo.stale.other', slot, {
        htmlTemplate: `<b>[{${dp}}] [{s:${dp};s == 'run' ? 'running' : 'idle'}]</b>`,
    });
/** A widget that watches the datapoint only through a condition. */
const watcher = (id, dp, slot, operator = '==', rule = {}) => {
    const clause = { datapoint: dp, operator, value: 'run' };
    const conditions = [{ id: `${id}-rule`, logic: 'AND', clauses: [clause], style: { accent: '#22c55e' }, ...rule }];
    return widget(id, 'value', 'demo.stale.other', slot, { conditions });
};
const html = (id, dp, slot) =>
    widget(id, 'html', '', slot, {
        htmlApi: true,
        htmlContent: `<p id="v">-</p><script>window.aura.subscribe('${dp}', function (val) { document.getElementById('v').textContent = '[' + val + ']'; });</script>`,
    });
const large = (id, type, options) => ({
    ...widget(id, type, '', 0, options),
    gridPos: { x: 0, y: 0, w: 30, h: 14 },
});
const weather = large('w-weather', 'weather', { dataSource: 'adapter', adapterLocationPath: 'demo.wx' });
const chart = (series, echartMode = 'timeseries') =>
    large('w-chart', 'echart', {
        echartMode,
        echartRange: '24h',
        echartJsonExtra: '{"animation":false}',
        echartSeries: [{ id: 's', name: 'S', chartType: 'line', yAxisIndex: 0, datapointId: '', ...series }],
    });

const settle = (ms = 600) => page.waitForTimeout(ms);
const show = async (widgets) => {
    await shot('showWidgets', widgets);
    await settle();
};
const text = async (id) => {
    const card = page.locator(`.aura-widget-${id}`).first();
    if (await card.locator('iframe').count())
        return page.frameLocator(`.aura-widget-${id} iframe`).locator('#v').innerText();
    return (await card.innerText()).replace(/\s+/g, ' ');
};
const expectValue = async (what, id, value) => {
    const t = await text(id);
    const other = value === 'run' ? 'ready' : 'run';
    check(`${what}: ${id} shows "${value}"`, t.includes(value) && !t.includes(other), t);
};

// ── 1. First visit of a tab: cached once, changed with nobody subscribed ──────
const T = Date.now() - 60_000;
const DPS = ['demo.stale.a', 'demo.stale.b', 'demo.stale.c', 'demo.stale.d', 'demo.stale.changed'];
const NUMBERS = ['demo.stale.live', 'demo.stale.hist', 'demo.stale.input'];
const JSON_DP = 'demo.stale.json';
const DOOR = 'demo.stale.door';
const WX = 'demo.wx.weather.current';
// A dashboard caches far more than one tab shows. The pass after a reconnect reads the
// cache in chunks of 50, so what a tab shows is usually re-read by its widgets first.
const OTHERS = Array.from({ length: 60 }, (_, i) => `demo.stale.other${i}`);
const all = (ids, val) => Object.fromEntries(ids.map((id) => [id, val]));
const rows = (value) => JSON.stringify([{ label: T - 3600_000, value: 1 }, { label: T, value }]); // prettier-ignore

await server('set', all([...OTHERS, ...DPS], 'ready'), T);
await server('set', { ...all(NUMBERS, 10), [JSON_DP]: rows(10), [DOOR]: false }, T);
await server('set', { [`${WX}.temperature_2m`]: 5, [`${WX}.weather_code`]: 3 }, T);
const cells = OTHERS.map((dp) => `{${dp}}`).join('');
await show([widget('w-others', 'value', 'demo.stale.other', 0, { htmlTemplate: `<i>${cells}</i>` })]);
await show([...DPS, ...NUMBERS, JSON_DP, DOOR].map((dp, i) => plain(`w-warm-${i}`, dp, i)));
await show([weather]);
check('the weather is on screen', (await text('w-weather')).includes('5°'), await text('w-weather'));
await show([]);
await server('set', all(DPS, 'run'), T + 1000);
await server('set', { ...all(NUMBERS, 20), [JSON_DP]: rows(20), [DOOR]: true }, T + 1000);
await server('set', { [`${WX}.temperature_2m`]: 27 }, T + 1000);
// Cached values count as fresh for a few seconds after being confirmed (see
// dp-cache-freshness.mjs). Wait that out to exercise the stale path.
await settle(3600);

await shot('conditionNotify', true);
const notify = { severity: 'info', text: 'changed', actions: [] };
const visit = [
    watcher('w-watcher', 'demo.stale.a', 0),
    template('w-behind-condition', 'demo.stale.a', 7),
    plain('w-first', 'demo.stale.b', 1),
    template('w-second', 'demo.stale.b', 2),
    plain('w-third', 'demo.stale.b', 3),
    html('w-html', 'demo.stale.c', 4),
    // Only templates: unlike a widget's own datapoint, nothing stays subscribed offline.
    template('w-pair-1', 'demo.stale.d', 5),
    template('w-pair-2', 'demo.stale.d', 6),
    watcher('w-message', 'demo.stale.changed', 8, 'changed', { notify }),
];
await show(visit);
const shown = visit.filter((w) => !['w-watcher', 'w-message'].includes(w.id));
for (const w of shown) await expectValue('first visit', w.id, 'run');

// Re-reading a value is not a change: a rule waiting for one must not fire on opening.
const messages = () => page.evaluate(() => window.__auraShot.sentMessages().length);
check('opening a tab sends no message for a "changed" rule', (await messages()) === 0, `${await messages()}`);
await server('set', { 'demo.stale.changed': 'ready' }, T + 1500);
await settle();
check('a real change does', (await messages()) === 1, `${await messages()}`);

// ── 2. The same for charts and the adapter weather ────────────────────────────
const history = [
    [T - 7200_000, 5],
    [T - 3600_000, 10],
];
await shot('mockHistory', { 'demo.stale.hist': history, 'demo.stale.input': history });
const lastPoint = async (...config) => {
    await show([]);
    await show([chart(...config)]);
    const [s] = (await shot('chartSeries')) ?? [];
    return s?.ys?.at(-1);
};
const formula = {
    source: 'formula',
    formulaInputs: [{ name: 'a', datapointId: 'demo.stale.input' }],
    formula: 'a * 2',
    historyInstance: 'history.0',
};
for (const [name, expected, ...config] of [
    ['JSON series', 20, { source: 'json', datapointId: JSON_DP }],
    ['bar without history', 20, { datapointId: 'demo.stale.live', chartType: 'bar' }, 'comparison'],
    ['end of a history curve', 20, { datapointId: 'demo.stale.hist', historyInstance: 'history.0' }],
    ['formula series', 40, formula],
]) {
    const got = await lastPoint(...config);
    check(`first visit: chart, ${name}`, got === expected, `${got}, expected ${expected}`);
}
await show([weather]);
check('first visit: weather', (await text('w-weather')).includes('27°'), await text('w-weather'));

// ── 3. A popup trigger coming into scope takes the current value as its baseline ──
const clickAction = { kind: 'popup-html', html: '<b>DOOR-BELL</b>' };
const trigger = {
    id: 'pt-stale',
    name: 'Door',
    enabled: true,
    clause: { datapoint: DOOR, operator: 'true', value: '' },
    host: widget('w-door', 'value', DOOR, 0, { clickAction }),
    resetDp: false,
};
const popupOpen = () => page.locator('text=DOOR-BELL').first().isVisible();
await shot('dpTriggers', [trigger]);
await settle();
check('no popup for a change before the trigger was in scope', !(await popupOpen()));
await server('set', { [DOOR]: false }, T + 1600);
await server('set', { [DOOR]: true }, T + 1700);
await settle();
check('the next change opens it', await popupOpen());
await page.locator('.fixed.inset-0 button').first().click();
await shot('dpTriggers', false);

// ── 4. A change while the connection is down ──────────────────────────────────
await show(visit);
await server('drop');
// Longer than confirmed values count as fresh, see above.
await settle(3600);
await server('set', all(DPS, 'ready'), T + 2000);
await server('up');
await settle(1200);
for (const w of shown) await expectValue('reconnect', w.id, 'ready');

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
