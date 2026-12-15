'use strict';

/**
 * Pause and skip of the Zeitschaltuhr in the real scheduler (#1096, Schaltzentrale phase 2):
 *
 *   - timers.<key>.pausedUntil: no write while paused, none caught up, ends by itself
 *   - timers.<key>.skipNext: exactly that write is left out and the state cleared
 *   - automations.pauseAll / pauseUntil: every timer paused, ends at pauseUntil
 *   - nextRun follows pause and skip
 *
 * Drives the real _timerTick of main.js with `@iobroker/adapter-core` stubbed out and a fake clock.
 *
 *   node test/timer-pause-adapter.test.js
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
const config = {
    targetDp: 'x.0.light',
    value: 'true',
    events: [
        { id: 'e1', enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: 10, minute: 5 } },
        { id: 'e2', enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: 10, minute: 15 } },
    ],
};

function makeAdapter() {
    const a = createAdapter({});
    const writes = [];
    const states = {};
    a.config = {};
    a.getForeignStateAsync = async () => null;
    a.setForeignStateAsync = async () => void writes.push(new RealDate(clock).toTimeString().slice(0, 5));
    a.setStateAsync = async (id, val) => {
        states[id] = val && typeof val === 'object' && 'val' in val ? val.val : val;
    };
    a.getObjectAsync = async () => ({ common: {} });
    a.setObjectNotExistsAsync = async () => {};
    a._timerState = new Map();
    a._timerFired = new Set();
    a._timerException = new Map();
    a._timerLastDay = a._currentDayKey();
    a._timerTickMs = 30000;
    a._ingestTimerState('aura.0.timers.w1.config', JSON.stringify(config));
    return { a, writes, states };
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

    await test('without pause both events write', async () => {
        const { a, writes } = makeAdapter();
        await runUntil(a, 10, 20);
        assert.deepStrictEqual(writes, ['10:05', '10:15']);
    });

    await test('own pause: nothing while paused, nothing caught up, ends by itself', async () => {
        const { a, writes, states } = makeAdapter();
        a._ingestTimerState('aura.0.timers.w1.pausedUntil', at(10, 10));
        await runUntil(a, 10, 20);
        assert.deepStrictEqual(writes, ['10:15']);
        assert.strictEqual(states['timers.w1.pausedUntil'], 0, 'state cleared when the pause ran out');
        assert.strictEqual(a._timerState.get('w1').pausedUntil, 0);
    });

    await test('skipNext leaves out exactly that write and clears itself', async () => {
        const { a, writes, states } = makeAdapter();
        a._ingestTimerState(
            'aura.0.timers.w1.skipNext',
            JSON.stringify({ eventId: 'e1', ts: at(10, 5), source: 'event' }),
        );
        await runUntil(a, 10, 20);
        assert.deepStrictEqual(writes, ['10:15']);
        assert.strictEqual(states['timers.w1.skipNext'], '');
        assert.strictEqual(a._timerState.get('w1').skip, null);
    });

    await test('global pause until a time, then switched off by itself', async () => {
        const { a, writes, states } = makeAdapter();
        await a._setAutomationPause('until', at(10, 10));
        assert.deepStrictEqual(a._automationPause, { active: true, until: at(10, 10) });
        await runUntil(a, 10, 20);
        assert.deepStrictEqual(writes, ['10:15']);
        assert.strictEqual(states['automations.pauseAll'], false);
        assert.strictEqual(states['automations.pauseUntil'], 0);
    });

    await test('global pause without end holds until pauseAll false', async () => {
        const { a, writes } = makeAdapter();
        await a._setAutomationPause('all', true);
        await runUntil(a, 10, 20);
        assert.deepStrictEqual(writes, []);
        await a._setAutomationPause('all', false);
        assert.deepStrictEqual(a._automationPause, { active: false, until: 0 });
    });

    await test('a past pauseUntil does not pause', async () => {
        const { a } = makeAdapter();
        await a._setAutomationPause('until', at(9, 0));
        assert.strictEqual(a._automationPause.active, false);
    });

    await test('nextRun follows skip and pause', async () => {
        const { a, states } = makeAdapter();
        a._timerNextWritten = new Map();
        a._ensureTimerReapplyObject = async () => true;
        const next = async () => {
            await a._timerRefreshNext('w1');
            const v = states['timers.w1.nextRun'];
            return v ? JSON.parse(v) : null;
        };
        assert.strictEqual((await next()).eventId, 'e1');
        a._ingestTimerState(
            'aura.0.timers.w1.skipNext',
            JSON.stringify({ eventId: 'e1', ts: at(10, 5), source: 'event' }),
        );
        assert.strictEqual((await next()).eventId, 'e2');
        a._ingestTimerState('aura.0.timers.w1.skipNext', '');
        a._ingestTimerState('aura.0.timers.w1.pausedUntil', at(10, 10));
        assert.strictEqual((await next()).eventId, 'e2', 'first write after the pause');
        await a._setAutomationPause('all', true);
        assert.strictEqual(await next(), null, 'paused without end: nothing planned');
    });

    await test('pause all stops running released scripts and starts exactly those again', async () => {
        const { a, states } = makeAdapter();
        const objects = {
            'script.js.on': { type: 'script', common: { enabled: true } },
            'script.js.off': { type: 'script', common: { enabled: false } },
        };
        a._automationConfig = {
            scripts: [{ id: 'script.js.on' }, { id: 'script.js.off' }, { id: 'script.js.gone' }],
            items: [],
        };
        a.getForeignObjectAsync = async (id) => objects[id] ?? null;
        a.extendForeignObjectAsync = async (id, o) => void (objects[id].common.enabled = o.common.enabled);
        a.getStateAsync = async (id) => ({ val: states[id] });
        await a._setAutomationPause('all', true);
        assert.strictEqual(objects['script.js.on'].common.enabled, false);
        assert.strictEqual(states['automations.pauseSnapshot'], '["script.js.on"]');
        await a._setAutomationPause('all', false);
        assert.strictEqual(objects['script.js.on'].common.enabled, true);
        assert.strictEqual(objects['script.js.off'].common.enabled, false, 'was off before, stays off');
        assert.strictEqual(states['automations.pauseSnapshot'], '[]');
    });

    console.log(`timer-pause-adapter: ${n} tests passed`);
    process.exit(0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
