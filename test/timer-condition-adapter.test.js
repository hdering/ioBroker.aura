'use strict';

/**
 * Conditions per timer event in the real scheduler (#1107):
 *
 *   - met → the event writes; not met → nothing written, timers.<key>.lastSkip names it
 *   - a datapoint without a value fails its clause (when in doubt, no switching)
 *   - allowEventConditions off → stored conditions do not count
 *   - AND / OR and comparing with a second datapoint, as the widget conditions
 *   - range: start skipped → end left out too; start written → end always written
 *   - a one-shot event that was skipped is used up
 *   - reapply: an unmet condition of the last due event writes nothing
 *   - nextRun says `conditional` for an event with conditions
 *
 * Drives the real _timerTick of main.js with `@iobroker/adapter-core` stubbed out and a fake clock.
 *
 *   node test/timer-condition-adapter.test.js
 */

const assert = require('assert');

class FakeAdapter {
    constructor(options) {
        this.name = options.name;
        this.namespace = 'aura.0';
        this.log = { info() {}, warn() {}, error() {}, debug() {} };
    }
    on() {}
}
const corePath = require.resolve('@iobroker/adapter-core');
require.cache[corePath] = { id: corePath, filename: corePath, loaded: true, exports: { Adapter: FakeAdapter } };

const RealDate = Date;
const at = (h, m) => new RealDate(2026, 9, 14, h, m, 0).getTime();
let clock = at(10, 0);
global.Date = class extends RealDate {
    constructor(...args) {
        super(...(args.length ? args : [clock]));
    }
    static now() {
        return clock;
    }
};

const createAdapter = require('../main.js');

const ALL = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const HOME = { datapoint: 'x.0.home', operator: 'true', value: '' };

function event(id, h, m, conditions) {
    return { id, enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: h, minute: m }, conditions };
}

/**
 * @param {object} config timer payload
 * @param {Record<string, unknown>} foreign foreign state values (missing = no state)
 */
function makeAdapter(config, foreign = {}) {
    const a = createAdapter({});
    const writes = [];
    const states = {};
    a.config = {};
    a.getForeignStateAsync = async (id) => (id in foreign ? { val: foreign[id] } : null);
    a.setForeignStateAsync = async (id, val) =>
        void writes.push(`${new RealDate(clock).toTimeString().slice(0, 5)} ${id}=${JSON.stringify(val)}`);
    a.setStateAsync = async (id, val) => {
        states[id] = val && typeof val === 'object' && 'val' in val ? val.val : val;
    };
    a.getStateAsync = async (id) => (id in states ? { val: states[id] } : null);
    a.getObjectAsync = async () => ({ common: {} });
    a.setObjectNotExistsAsync = async () => {};
    a._timerState = new Map();
    a._timerFired = new Set();
    a._timerException = new Map();
    a._timerLastDay = a._currentDayKey();
    a._timerTickMs = 30000;
    a._ingestTimerState('aura.0.timers.w1.config', JSON.stringify({ targetDp: 'x.0.light', value: 'true', ...config }));
    return { a, writes, states, foreign };
}

async function runUntil(a, h, m) {
    const end = at(h, m);
    while (clock < end) {
        clock += 30000;
        await a._timerTick();
    }
}

(async () => {
    let n = 0;
    const test = async (name, fn) => {
        clock = at(10, 0);
        await fn();
        n++;
        console.log(`  ok  ${name}`);
    };

    await test('condition met: the event writes', async () => {
        const { a, writes, states } = makeAdapter(
            { allowEventConditions: true, events: [event('e1', 10, 5, { clauses: [HOME] })] },
            { 'x.0.home': true },
        );
        await runUntil(a, 10, 10);
        assert.deepStrictEqual(writes, ['10:05 x.0.light=true']);
        assert.strictEqual(states['timers.w1.lastSkip'], undefined);
    });

    await test('condition not met: nothing written, lastSkip names the event', async () => {
        const { a, writes, states } = makeAdapter(
            { allowEventConditions: true, events: [{ ...event('e1', 10, 5, { clauses: [HOME] }), label: 'Licht' }] },
            { 'x.0.home': false },
        );
        await runUntil(a, 10, 10);
        assert.deepStrictEqual(writes, []);
        assert.deepStrictEqual(JSON.parse(states['timers.w1.lastSkip']), {
            ts: at(10, 5),
            eventId: 'e1',
            label: 'Licht',
            source: 'skipped',
        });
        assert.strictEqual(states['timers.w1.lastRun'], undefined, 'lastRun stays the last real write');
    });

    await test('a datapoint without a value fails its clause', async () => {
        const { a, writes } = makeAdapter({
            allowEventConditions: true,
            events: [event('e1', 10, 5, { clauses: [{ datapoint: 'x.0.gone', operator: '!=', value: 'x' }] })],
        });
        await runUntil(a, 10, 10);
        assert.deepStrictEqual(writes, []);
    });

    await test('allowEventConditions off: stored conditions do not count', async () => {
        const { a, writes } = makeAdapter({ events: [event('e1', 10, 5, { clauses: [HOME] })] }, { 'x.0.home': false });
        await runUntil(a, 10, 10);
        assert.deepStrictEqual(writes, ['10:05 x.0.light=true']);
    });

    await test('an empty clause row does not block the event', async () => {
        const { a, writes } = makeAdapter({
            allowEventConditions: true,
            events: [event('e1', 10, 5, { clauses: [{ datapoint: '', operator: '==', value: '' }] })],
        });
        await runUntil(a, 10, 10);
        assert.deepStrictEqual(writes, ['10:05 x.0.light=true']);
    });

    await test('OR, brackets and a compared datapoint as in the widget conditions', async () => {
        // home AND (outside > 5 OR outside > threshold-DP)
        const conditions = {
            clauses: [
                HOME,
                { datapoint: 'x.0.outside', operator: '>', value: '5', join: 'AND', bracket: 'open' },
                {
                    datapoint: 'x.0.outside',
                    operator: '>',
                    value: 'x.0.threshold',
                    valueType: 'datapoint',
                    join: 'OR',
                    bracket: 'in',
                },
            ],
            logic: 'AND',
        };
        const config = { allowEventConditions: true, events: [event('e1', 10, 5, conditions)] };
        const met = makeAdapter(config, { 'x.0.home': true, 'x.0.outside': 3, 'x.0.threshold': 2 });
        await runUntil(met.a, 10, 10);
        assert.deepStrictEqual(met.writes, ['10:05 x.0.light=true'], 'second branch of the OR holds');

        clock = at(10, 0);
        const unmet = makeAdapter(config, { 'x.0.home': true, 'x.0.outside': 3, 'x.0.threshold': 4 });
        await runUntil(unmet.a, 10, 10);
        assert.deepStrictEqual(unmet.writes, [], 'neither branch holds');
    });

    const range = (conditions) => ({
        id: 'r1',
        enabled: true,
        weekdays: ALL,
        trigger: { kind: 'range', fromIso: '2026-10-14T10:05', toIso: '2026-10-14T10:15' },
        conditions,
    });

    await test('range: start skipped → end left out too', async () => {
        const { a, writes, foreign } = makeAdapter(
            { allowEventConditions: true, events: [range({ clauses: [HOME] })] },
            { 'x.0.home': false },
        );
        await runUntil(a, 10, 10);
        foreign['x.0.home'] = true; // someone came home in between — the end still follows the start
        await runUntil(a, 10, 20);
        assert.deepStrictEqual(writes, []);
    });

    await test('range: start written → end written whatever the condition says then', async () => {
        const { a, writes, foreign } = makeAdapter(
            { allowEventConditions: true, events: [range({ clauses: [HOME] })] },
            { 'x.0.home': true },
        );
        await runUntil(a, 10, 10);
        foreign['x.0.home'] = false;
        await runUntil(a, 10, 20);
        assert.deepStrictEqual(writes, ['10:05 x.0.light=true', '10:15 x.0.light=false']);
    });

    await test('a skipped one-shot event is used up', async () => {
        const { a, writes } = makeAdapter(
            {
                allowEventConditions: true,
                events: [
                    {
                        id: 'o1',
                        enabled: true,
                        weekdays: [],
                        trigger: { kind: 'once', iso: '2026-10-14T10:05' },
                        conditions: { clauses: [HOME] },
                    },
                ],
            },
            { 'x.0.home': false },
        );
        await runUntil(a, 10, 10);
        assert.deepStrictEqual(writes, []);
        assert.strictEqual(a._timerState.get('w1').payload.events[0].enabled, false);
    });

    await test('reapply: unmet condition of the last due event writes nothing, met writes', async () => {
        clock = at(10, 30);
        const config = { allowEventConditions: true, events: [event('e1', 10, 5, { clauses: [HOME] })] };
        const unmet = makeAdapter(config, { 'x.0.home': false });
        await unmet.a._timerReapply('w1', 'button');
        assert.deepStrictEqual(unmet.writes, []);

        const met = makeAdapter(config, { 'x.0.home': true });
        await met.a._timerReapply('w1', 'button');
        assert.deepStrictEqual(met.writes, ['10:30 x.0.light=true']);
    });

    await test('nextRun says conditional for an event with conditions', async () => {
        const { a, states } = makeAdapter(
            {
                allowEventConditions: true,
                events: [event('e1', 10, 5, { clauses: [HOME] }), event('e2', 10, 15)],
            },
            { 'x.0.home': true },
        );
        await a._timerRefreshNext('w1');
        assert.strictEqual(JSON.parse(states['timers.w1.nextRun']).conditional, true);
        await runUntil(a, 10, 10);
        await a._timerRefreshNext('w1');
        const next = JSON.parse(states['timers.w1.nextRun']);
        assert.strictEqual(next.eventId, 'e2');
        assert.strictEqual(next.conditional, undefined);
    });

    console.log(`\n${n} tests passed`);
    process.exit(0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
