'use strict';

/**
 * Timer events that keep watching their condition after the moment (#1107, step 2):
 *
 *   - catch-up: skipped for its condition, the event waits within a window and switches
 *     as soon as the condition holds — never past the window, the timer's next write or
 *     the end of a range; a pause ends the waiting
 *   - follow (ranges): the target follows the condition until the range ends; the end
 *     only switches back what is still on
 *   - the window end of lib/timerWatch.js (minutes, "until HH:mm", range, next write)
 *
 * Drives the real scheduler of main.js with `@iobroker/adapter-core` stubbed out and a fake clock.
 *
 *   node test/timer-watch-adapter.test.js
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
const at = (h, m, day = 14) => new RealDate(2026, 9, day, h, m, 0).getTime();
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
const { catchUpWindowEnd, parseWatch } = require('../lib/timerWatch');

const ALL = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const HOME = { datapoint: 'x.0.home', operator: 'true', value: '' };

function event(id, h, m, conditions) {
    return { id, enabled: true, weekdays: ALL, trigger: { kind: 'time', hour: h, minute: m }, conditions };
}

function range(conditions, from = '10:05', to = '10:15') {
    return {
        id: 'r1',
        enabled: true,
        weekdays: ALL,
        trigger: { kind: 'range', fromIso: `2026-10-14T${from}`, toIso: `2026-10-14T${to}` },
        conditions,
    };
}

function makeAdapter(config, foreign = {}) {
    const a = createAdapter({});
    const writes = [];
    const states = {};
    const lc = {}; // last change per foreign state (#1134)
    const subs = new Set();
    a.config = {};
    a.getForeignStateAsync = async (id) => (id in foreign ? { val: foreign[id], lc: lc[id] } : null);
    a.setForeignStateAsync = async (id, val) =>
        void writes.push(`${new RealDate(clock).toTimeString().slice(0, 5)} ${id}=${JSON.stringify(val)}`);
    a.setStateAsync = async (id, val) => {
        states[id] = val && typeof val === 'object' && 'val' in val ? val.val : val;
    };
    a.getStateAsync = async (id) => (id in states ? { val: states[id] } : null);
    a.getObjectAsync = async () => ({ common: {} });
    a.setObjectNotExistsAsync = async () => {};
    a.subscribeForeignStatesAsync = async (id) => void subs.add(id);
    a.unsubscribeForeignStatesAsync = async (id) => void subs.delete(id);
    a._timerState = new Map();
    a._timerFired = new Set();
    a._timerException = new Map();
    a._timerLastDay = a._currentDayKey();
    a._timerTickMs = 30000;
    a._ingestTimerState('aura.0.timers.w1.config', JSON.stringify({ targetDp: 'x.0.light', value: 'true', ...config }));
    return { a, writes, states, foreign, subs, lc };
}

async function runUntil(a, h, m) {
    const end = at(h, m);
    while (clock < end) {
        clock += 30000;
        await a._timerTick();
    }
}

/** A condition datapoint changes: the value, then the adapter's stateChange. */
async function change(ctx, id, val, h, m) {
    await runUntil(ctx.a, h, m);
    if (ctx.foreign[id] !== val) ctx.lc[id] = clock;
    ctx.foreign[id] = val;
    await ctx.a.onStateChange(id, { val, ack: true });
    await ctx.a._timerWatchChain;
}

const json = (v) => (v ? JSON.parse(v) : null);

(async () => {
    let n = 0;
    const test = async (name, fn) => {
        clock = at(10, 0);
        await fn();
        n++;
        console.log(`  ok  ${name}`);
    };

    // ── time since the last change (#1134) ──────────────────────────────────
    const QUIET = [
        { datapoint: 'x.0.motion', operator: 'inactive', value: '' },
        { datapoint: 'x.0.motion', operator: 'unchangedFor', value: '10' },
    ];
    const ageTimer = (clauses, extra = {}) => ({
        value: 'false',
        allowEventConditions: true,
        events: [event('e1', 10, 5, { clauses, ...extra })],
    });
    const age = (operator, value) => [{ datapoint: 'x.0.motion', operator, value }];

    await test('unchangedFor: last change long enough ago, the event writes', async () => {
        const ctx = makeAdapter(ageTimer(QUIET), { 'x.0.motion': false });
        ctx.lc['x.0.motion'] = at(9, 50);
        await runUntil(ctx.a, 10, 10);
        assert.deepStrictEqual(ctx.writes, ['10:05 x.0.light=false']);
    });

    await test('unchangedFor with catch-up: off once 10 quiet minutes have passed, new motion starts over', async () => {
        const ctx = makeAdapter(ageTimer(QUIET, { catchUp: 'minutes', catchUpMinutes: 60 }), { 'x.0.motion': false });
        ctx.lc['x.0.motion'] = at(10, 0);
        await change(ctx, 'x.0.motion', true, 10, 8);
        await change(ctx, 'x.0.motion', false, 10, 12);
        await runUntil(ctx.a, 10, 21);
        assert.deepStrictEqual(ctx.writes, []);
        await runUntil(ctx.a, 10, 40);
        assert.deepStrictEqual(ctx.writes, ['10:22 x.0.light=false']);
    });

    await test('changedWithin: only shortly after a change', async () => {
        for (const [changed, expected] of [
            [at(10, 0), 1],
            [at(9, 50), 0],
        ]) {
            clock = at(10, 0);
            const ctx = makeAdapter(ageTimer(age('changedWithin', '10')), { 'x.0.motion': false });
            ctx.lc['x.0.motion'] = changed;
            await runUntil(ctx.a, 10, 10);
            assert.strictEqual(ctx.writes.length, expected);
        }
    });

    await test('age clauses without minutes or without a known change do not switch', async () => {
        for (const [operator, value, changed] of [
            ['unchangedFor', '', at(9, 0)],
            ['unchangedFor', 'abc', at(9, 0)],
            ['unchangedFor', '10', undefined],
            ['changedWithin', '10', undefined],
        ]) {
            clock = at(10, 0);
            const ctx = makeAdapter(ageTimer(age(operator, value)), { 'x.0.motion': false });
            ctx.lc['x.0.motion'] = changed;
            await runUntil(ctx.a, 10, 10);
            assert.deepStrictEqual(ctx.writes, [], `${operator} ${value}`);
        }
    });

    // ── window end (lib/timerWatch.js) ──────────────────────────────────────
    await test('window: minutes, default 60, cut at the next write', async () => {
        const due = at(10, 5);
        const ev = (c) => ({ trigger: { kind: 'time' }, conditions: { clauses: [], ...c } });
        assert.strictEqual(catchUpWindowEnd(ev({ catchUp: 'minutes', catchUpMinutes: 30 }), due, null), at(10, 35));
        assert.strictEqual(catchUpWindowEnd(ev({ catchUp: 'minutes' }), due, null), at(11, 5));
        assert.strictEqual(catchUpWindowEnd(ev({ catchUp: 'minutes' }), due, at(10, 20)), at(10, 20));
        assert.strictEqual(catchUpWindowEnd(ev({}), due, null), null);
    });

    await test('window: "until" is the first such moment after the event', async () => {
        const ev = (until) => ({ trigger: { kind: 'astro' }, conditions: { catchUp: 'until', catchUpUntil: until } });
        assert.strictEqual(catchUpWindowEnd(ev('23:00'), at(17, 30), null), at(23, 0));
        assert.strictEqual(catchUpWindowEnd(ev('01:00'), at(17, 30), null), at(1, 0, 15), 'the night after');
        assert.strictEqual(catchUpWindowEnd(ev('nonsense'), at(17, 30), null), null);
    });

    await test('window: a range ends it', async () => {
        const r = range({ catchUp: 'minutes', catchUpMinutes: 60 });
        assert.strictEqual(catchUpWindowEnd(r, at(10, 5), null), at(10, 15));
    });

    // ── catch-up ─────────────────────────────────────────────────────────────
    const catchUp30 = { clauses: [HOME], catchUp: 'minutes', catchUpMinutes: 30 };

    await test('catch-up: waits, then switches as soon as the condition holds', async () => {
        const ctx = makeAdapter(
            { allowEventConditions: true, events: [event('e1', 10, 5, catchUp30)] },
            { 'x.0.home': false },
        );
        await runUntil(ctx.a, 10, 6);
        assert.deepStrictEqual(ctx.writes, []);
        assert.strictEqual(json(ctx.states['timers.w1.lastSkip']).waitUntil, at(10, 35));
        assert.ok(ctx.subs.has('x.0.home'), 'condition datapoint subscribed');
        assert.strictEqual(parseWatch(ctx.states['timers.w1.watch']).length, 1, 'persisted');

        await change(ctx, 'x.0.home', true, 10, 12);
        assert.deepStrictEqual(ctx.writes, ['10:12 x.0.light=true']);
        assert.strictEqual(json(ctx.states['timers.w1.lastRun']).source, 'catch-up');
        const skip = json(ctx.states['timers.w1.lastSkip']);
        assert.strictEqual(skip.waitUntil, undefined);
        assert.ok(skip.caughtUp > 0);
        assert.strictEqual(ctx.states['timers.w1.watch'], '');
        assert.ok(!ctx.subs.has('x.0.home'), 'unsubscribed again');

        // Only once: the condition coming and going again writes nothing more.
        await change(ctx, 'x.0.home', false, 10, 14);
        await change(ctx, 'x.0.home', true, 10, 16);
        assert.strictEqual(ctx.writes.length, 1);
    });

    await test('catch-up: the window runs out, later changes write nothing', async () => {
        const ctx = makeAdapter(
            { allowEventConditions: true, events: [event('e1', 10, 5, catchUp30)] },
            { 'x.0.home': false },
        );
        await runUntil(ctx.a, 10, 40);
        assert.strictEqual(json(ctx.states['timers.w1.lastSkip']).waitUntil, undefined, 'no longer waiting');
        assert.ok(!ctx.subs.has('x.0.home'));
        await change(ctx, 'x.0.home', true, 10, 45);
        assert.deepStrictEqual(ctx.writes, []);
    });

    await test('catch-up: the next write of the timer ends the window', async () => {
        const ctx = makeAdapter(
            {
                allowEventConditions: true,
                events: [
                    event('e1', 10, 5, { ...catchUp30, catchUp: 'until', catchUpUntil: '23:00' }),
                    event('e2', 10, 20),
                ],
            },
            { 'x.0.home': false },
        );
        await runUntil(ctx.a, 10, 6);
        assert.strictEqual(json(ctx.states['timers.w1.lastSkip']).waitUntil, at(10, 20));
        await runUntil(ctx.a, 10, 21);
        await change(ctx, 'x.0.home', true, 10, 25);
        assert.deepStrictEqual(ctx.writes, ['10:20 x.0.light=true'], 'only e2, no late e1');
    });

    await test('catch-up: a pause ends the waiting', async () => {
        const ctx = makeAdapter(
            { allowEventConditions: true, events: [event('e1', 10, 5, catchUp30)] },
            { 'x.0.home': false },
        );
        await runUntil(ctx.a, 10, 6);
        ctx.a._timerState.get('w1').pausedUntil = at(10, 9);
        await runUntil(ctx.a, 10, 7);
        assert.strictEqual(ctx.a._timerWatchList('w1').length, 0);
        await change(ctx, 'x.0.home', true, 10, 12);
        assert.deepStrictEqual(ctx.writes, []);
    });

    await test('catch-up: an edited event stops waiting', async () => {
        const cfg = { allowEventConditions: true, events: [event('e1', 10, 5, catchUp30)] };
        const ctx = makeAdapter(cfg, { 'x.0.home': false });
        await runUntil(ctx.a, 10, 6);
        ctx.a._ingestTimerState(
            'aura.0.timers.w1.config',
            JSON.stringify({ targetDp: 'x.0.light', value: 'true', ...cfg, events: [event('e1', 11, 0, catchUp30)] }),
        );
        await change(ctx, 'x.0.home', true, 10, 8);
        assert.deepStrictEqual(ctx.writes, []);
        assert.strictEqual(ctx.a._timerWatchList('w1').length, 0);
    });

    await test('catch-up: a one-shot event is used up once caught up or over', async () => {
        const once = {
            id: 'o1',
            enabled: true,
            weekdays: [],
            trigger: { kind: 'once', iso: '2026-10-14T10:05' },
            conditions: catchUp30,
        };
        const ctx = makeAdapter({ allowEventConditions: true, events: [once] }, { 'x.0.home': false });
        await runUntil(ctx.a, 10, 6);
        assert.strictEqual(ctx.a._timerState.get('w1').payload.events[0].enabled, true, 'still waiting');
        await change(ctx, 'x.0.home', true, 10, 10);
        assert.deepStrictEqual(ctx.writes, ['10:10 x.0.light=true']);
        assert.strictEqual(ctx.a._timerState.get('w1').payload.events[0].enabled, false);

        clock = at(10, 0);
        const over = makeAdapter({ allowEventConditions: true, events: [once] }, { 'x.0.home': false });
        await runUntil(over.a, 10, 40);
        assert.strictEqual(over.a._timerState.get('w1').payload.events[0].enabled, false);
    });

    await test('catch-up of a range start: its end switches back as usual', async () => {
        const ctx = makeAdapter(
            {
                allowEventConditions: true,
                events: [range({ clauses: [HOME], catchUp: 'minutes', catchUpMinutes: 60 })],
            },
            { 'x.0.home': false },
        );
        await runUntil(ctx.a, 10, 6);
        assert.strictEqual(json(ctx.states['timers.w1.lastSkip']).waitUntil, at(10, 15), 'cut at the range end');
        await change(ctx, 'x.0.home', true, 10, 8);
        await runUntil(ctx.a, 10, 20);
        assert.deepStrictEqual(ctx.writes, ['10:08 x.0.light=true', '10:15 x.0.light=false']);
    });

    await test('waiting survives a restart (timers.<id>.watch)', async () => {
        const cfg = { allowEventConditions: true, events: [event('e1', 10, 5, catchUp30)] };
        const first = makeAdapter(cfg, { 'x.0.home': false });
        await runUntil(first.a, 10, 6);
        const saved = first.states['timers.w1.watch'];

        const second = makeAdapter(cfg, { 'x.0.home': true });
        Object.assign(second.states, first.states);
        second.a._timerWatch = new Map([['w1', parseWatch(saved)]]);
        clock = at(10, 9);
        await second.a._timerWatchRun('w1');
        assert.deepStrictEqual(second.writes, ['10:09 x.0.light=true']);
    });

    // ── follow ───────────────────────────────────────────────────────────────
    const follow = { clauses: [HOME], follow: true };

    await test('follow: the range follows its condition, the end switches back', async () => {
        const ctx = makeAdapter({ allowEventConditions: true, events: [range(follow)] }, { 'x.0.home': true });
        await runUntil(ctx.a, 10, 6);
        await change(ctx, 'x.0.home', false, 10, 8);
        await change(ctx, 'x.0.home', true, 10, 10);
        await runUntil(ctx.a, 10, 20);
        assert.deepStrictEqual(ctx.writes, [
            '10:05 x.0.light=true',
            '10:08 x.0.light=false',
            '10:10 x.0.light=true',
            '10:15 x.0.light=false',
        ]);
        assert.strictEqual(ctx.a._timerWatchList('w1').length, 0);
        assert.ok(!ctx.subs.has('x.0.home'));
    });

    await test('follow: off by its condition → the end writes nothing', async () => {
        const ctx = makeAdapter({ allowEventConditions: true, events: [range(follow)] }, { 'x.0.home': true });
        await runUntil(ctx.a, 10, 6);
        await change(ctx, 'x.0.home', false, 10, 8);
        await runUntil(ctx.a, 10, 20);
        assert.deepStrictEqual(ctx.writes, ['10:05 x.0.light=true', '10:08 x.0.light=false']);
        assert.strictEqual(json(ctx.states['timers.w1.lastRun']).source, 'condition');
    });

    await test('follow: start not met → waits for the condition within the range', async () => {
        const ctx = makeAdapter({ allowEventConditions: true, events: [range(follow)] }, { 'x.0.home': false });
        await runUntil(ctx.a, 10, 6);
        assert.deepStrictEqual(ctx.writes, []);
        assert.strictEqual(json(ctx.states['timers.w1.lastSkip']).waitUntil, at(10, 15));
        await change(ctx, 'x.0.home', true, 10, 9);
        await runUntil(ctx.a, 10, 20);
        assert.deepStrictEqual(ctx.writes, ['10:09 x.0.light=true', '10:15 x.0.light=false']);
    });

    await test('follow: start never met → nothing at all', async () => {
        const ctx = makeAdapter({ allowEventConditions: true, events: [range(follow)] }, { 'x.0.home': false });
        await runUntil(ctx.a, 10, 20);
        assert.deepStrictEqual(ctx.writes, []);
    });

    await test('follow: reapply inside the range writes what the condition says and keeps following', async () => {
        clock = at(10, 8);
        const ctx = makeAdapter({ allowEventConditions: true, events: [range(follow)] }, { 'x.0.home': false });
        await ctx.a._timerReapply('w1', 'button');
        assert.deepStrictEqual(ctx.writes, ['10:08 x.0.light=false']);
        await change(ctx, 'x.0.home', true, 10, 10);
        assert.deepStrictEqual(ctx.writes, ['10:08 x.0.light=false', '10:10 x.0.light=true']);
    });

    // ── daily range (#1117) ──────────────────────────────────────────────────
    const daily = (conditions, from, to, weekdays = ALL) => ({
        id: 'd1',
        enabled: true,
        weekdays,
        trigger: { kind: 'dailyRange', from, to },
        conditions,
    });
    const hm = (hour, minute) => ({ kind: 'time', hour, minute });
    // Sun stub: sunset 17:00, sunrise 07:30 on every day, plus the offset.
    const sun = (a) => {
        a._computeAstroDate = (event, date, offsetMin) => {
            const d = new RealDate(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0);
            const base = event === 'sunset' ? [17, 0] : event === 'sunrise' ? [7, 30] : null;
            if (!base) return null;
            d.setHours(base[0], base[1] + (offsetMin || 0));
            return d;
        };
    };
    async function runUntilTs(a, end) {
        while (clock < end) {
            clock += 30000;
            await a._timerTick();
        }
    }

    await test('daily range: sunset + 15 until sunrise, across midnight', async () => {
        clock = at(16, 50);
        const ctx = makeAdapter({
            events: [
                daily(
                    undefined,
                    { kind: 'astro', event: 'sunset', offsetMin: 15 },
                    { kind: 'astro', event: 'sunrise', offsetMin: 0 },
                ),
            ],
        });
        sun(ctx.a);
        await runUntilTs(ctx.a, at(7, 40, 15));
        assert.deepStrictEqual(ctx.writes, ['17:15 x.0.light=true', '07:30 x.0.light=false']);
    });

    await test('daily range: weekdays count for the start day', async () => {
        clock = at(16, 50);
        const day15 = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new RealDate(at(12, 0, 15)).getDay()];
        const ctx = makeAdapter({ events: [daily(undefined, hm(22, 0), hm(6, 0), [day15])] });
        await runUntilTs(ctx.a, at(7, 0, 15));
        assert.deepStrictEqual(ctx.writes, [], 'the night of the 14th is not one of its days');
        await runUntilTs(ctx.a, at(7, 0, 16));
        assert.deepStrictEqual(ctx.writes, ['22:00 x.0.light=true', '06:00 x.0.light=false']);
    });

    await test('daily range: next write and reapply know the night', async () => {
        clock = at(18, 0);
        const ctx = makeAdapter({ events: [daily(undefined, hm(22, 0), hm(6, 0))] });
        await ctx.a._timerTick();
        assert.strictEqual(json(ctx.states['timers.w1.nextRun']).ts, at(22, 0));
        clock = at(2, 0, 15);
        await ctx.a._timerReapply('w1', 'button');
        assert.deepStrictEqual(ctx.writes, ['02:00 x.0.light=true'], 'inside the range: on');
        await ctx.a._timerRefreshNext('w1');
        const next = json(ctx.states['timers.w1.nextRun']);
        assert.strictEqual(next.ts, at(6, 0, 15));
        clock = at(8, 0, 15);
        await ctx.a._timerReapply('w1', 'button');
        assert.deepStrictEqual(ctx.writes, ['02:00 x.0.light=true', '08:00 x.0.light=false'], 'after it: off');
    });

    await test('daily range: follows motion, the off delay keeps it on', async () => {
        const MOTION = { datapoint: 'x.0.motion', operator: 'true', value: '' };
        const ctx = makeAdapter(
            {
                allowEventConditions: true,
                events: [daily({ clauses: [MOTION], follow: true, followOffMin: 2 }, hm(10, 5), hm(10, 30))],
            },
            { 'x.0.motion': false },
        );
        await runUntil(ctx.a, 10, 6);
        assert.deepStrictEqual(ctx.writes, [], 'no motion at the start');
        await change(ctx, 'x.0.motion', true, 10, 7);
        await change(ctx, 'x.0.motion', false, 10, 8);
        await change(ctx, 'x.0.motion', true, 10, 9); // back within the delay: stays on
        await change(ctx, 'x.0.motion', false, 10, 11);
        await runUntil(ctx.a, 10, 20);
        await change(ctx, 'x.0.motion', true, 10, 25);
        await runUntil(ctx.a, 10, 40);
        assert.deepStrictEqual(ctx.writes, [
            '10:07 x.0.light=true',
            '10:13 x.0.light=false',
            '10:25 x.0.light=true',
            '10:30 x.0.light=false',
        ]);
        assert.strictEqual(ctx.a._timerWatchList('w1').length, 0);
    });

    await test('daily range: follow starts again the next day', async () => {
        const MOTION = { datapoint: 'x.0.motion', operator: 'true', value: '' };
        const ctx = makeAdapter(
            {
                allowEventConditions: true,
                events: [daily({ clauses: [MOTION], follow: true }, hm(10, 5), hm(10, 30))],
            },
            { 'x.0.motion': true },
        );
        await runUntilTs(ctx.a, at(10, 40, 15));
        assert.deepStrictEqual(ctx.writes, [
            '10:05 x.0.light=true',
            '10:30 x.0.light=false',
            '10:05 x.0.light=true',
            '10:30 x.0.light=false',
        ]);
    });

    // ── a range created or switched on while it runs (#1122) ──────────────────
    const SUNSET = { kind: 'astro', event: 'sunset', offsetMin: 0 };
    const SUNRISE = { kind: 'astro', event: 'sunrise', offsetMin: 0 };
    const nightCtx = (home) => {
        const ctx = makeAdapter(
            { allowEventConditions: true, events: [daily({ clauses: [HOME], follow: true }, SUNSET, SUNRISE)] },
            { 'x.0.home': home },
        );
        sun(ctx.a);
        ctx.a._timerSkippedStarts = new Set();
        return ctx;
    };

    await test('created after sunset: follows its condition from now, the end switches back', async () => {
        clock = at(20, 0);
        const ctx = nightCtx(true);
        await ctx.a._timerAdoptRunningRanges('w1');
        await ctx.a._timerWatchChain;
        assert.deepStrictEqual(ctx.writes, ['20:00 x.0.light=true'], 'on at once, not at the next sunset');
        await runUntilTs(ctx.a, at(7, 40, 15));
        assert.deepStrictEqual(ctx.writes, ['20:00 x.0.light=true', '07:30 x.0.light=false']);
    });

    await test('created after sunset, condition not met: waits for it within the range', async () => {
        clock = at(20, 0);
        const ctx = nightCtx(false);
        await ctx.a._timerAdoptRunningRanges('w1');
        await ctx.a._timerWatchChain;
        assert.deepStrictEqual(ctx.writes, []);
        await change(ctx, 'x.0.home', true, 21, 0);
        assert.deepStrictEqual(ctx.writes, ['21:00 x.0.light=true']);
    });

    await test('outside the range, already followed or switched off: nothing taken over', async () => {
        clock = at(12, 0);
        let ctx = nightCtx(true);
        await ctx.a._timerAdoptRunningRanges('w1');
        assert.strictEqual(ctx.a._timerWatchList('w1').length, 0, 'not running at noon');

        clock = at(16, 59);
        ctx = nightCtx(true);
        await runUntilTs(ctx.a, at(17, 1));
        await ctx.a._timerAdoptRunningRanges('w1');
        await ctx.a._timerWatchChain;
        assert.deepStrictEqual(ctx.writes, ['17:00 x.0.light=true'], 'started normally: no second write');
        assert.strictEqual(ctx.a._timerWatchList('w1').length, 1);

        clock = at(20, 0);
        ctx = nightCtx(true);
        ctx.a._ingestTimerState('aura.0.timers.w1.enabled', false);
        await ctx.a._timerAdoptRunningRanges('w1');
        assert.deepStrictEqual(ctx.writes, [], 'timer switched off');
    });

    await test('a start skipped with "skip next write" is not taken over', async () => {
        clock = at(16, 59);
        const ctx = nightCtx(true);
        ctx.a._ingestTimerState(
            'aura.0.timers.w1.skipNext',
            JSON.stringify({ eventId: 'd1', ts: at(17, 0), source: 'event' }),
        );
        await runUntilTs(ctx.a, at(20, 0));
        await ctx.a._timerAdoptRunningRanges('w1');
        await ctx.a._timerWatchChain;
        assert.deepStrictEqual(ctx.writes, []);
        assert.strictEqual(ctx.a._timerWatchList('w1').length, 0);
    });

    // ── follow without switching back (#1134) ────────────────────────────────
    const FORGOTTEN = {
        clauses: [
            { datapoint: 'x.0.light', operator: 'active', value: '' },
            { datapoint: 'x.0.motion', operator: 'inactive', value: '' },
            { datapoint: 'x.0.motion', operator: 'unchangedFor', value: '2' },
            { datapoint: 'x.0.light', operator: 'unchangedFor', value: '2' },
        ],
        follow: true,
        followBack: false,
    };
    const NIGHT_MOTION = {
        ...daily(
            { clauses: [{ datapoint: 'x.0.motion', operator: 'active', value: '' }], follow: true },
            SUNSET,
            SUNRISE,
        ),
        id: 'n1',
    };
    const forgotten = () => ({ ...daily(FORGOTTEN, hm(0, 0), hm(0, 0)), id: 'f1', value: 'false' });
    /** The light follows the writes, as the real datapoint would. */
    const lightCtx = (events, extra = {}) => {
        const ctx = makeAdapter(
            { allowEventConditions: true, allowEventValue: true, events, ...extra },
            { 'x.0.light': false, 'x.0.motion': false },
        );
        sun(ctx.a);
        ctx.a._timerSkippedStarts = new Set();
        ctx.lc['x.0.light'] = ctx.lc['x.0.motion'] = at(8, 0);
        const write = ctx.a.setForeignStateAsync;
        ctx.a.setForeignStateAsync = async (id, val) => {
            await write(id, val);
            if (ctx.foreign[id] !== val) ctx.lc[id] = clock;
            ctx.foreign[id] = val;
        };
        return ctx;
    };

    await test('no switching back: a forgotten light goes off every time, all day', async () => {
        const ctx = lightCtx([NIGHT_MOTION, forgotten()]);
        await runUntil(ctx.a, 10, 5);
        assert.deepStrictEqual(ctx.writes, [], 'watching without a start of its own (created at noon, restart)');
        await change(ctx, 'x.0.light', true, 10, 10); // by hand, no motion seen
        await runUntil(ctx.a, 10, 20);
        await change(ctx, 'x.0.light', true, 11, 0); // again
        await change(ctx, 'x.0.motion', true, 11, 1);
        await change(ctx, 'x.0.motion', false, 11, 5);
        await runUntil(ctx.a, 11, 30);
        assert.deepStrictEqual(ctx.writes, ['10:12 x.0.light=false', '11:07 x.0.light=false']);

        // At night the motion event works beside it, and midnight writes nothing by itself.
        await change(ctx, 'x.0.motion', true, 18, 0);
        await change(ctx, 'x.0.motion', false, 18, 3);
        await runUntilTs(ctx.a, at(0, 30, 15));
        assert.deepStrictEqual(ctx.writes.slice(2), ['18:00 x.0.light=true', '18:03 x.0.light=false']);

        // The next day too.
        clock = at(0, 30, 15);
        ctx.lc['x.0.light'] = clock;
        ctx.foreign['x.0.light'] = true;
        await runUntilTs(ctx.a, at(8, 0, 15));
        assert.deepStrictEqual(ctx.writes.slice(4), ['00:32 x.0.light=false']);
    });

    await test('no switching back: neither the end of the range nor reapply writes the opposite', async () => {
        const ev = { ...forgotten(), ...{ trigger: { kind: 'dailyRange', from: hm(10, 5), to: hm(10, 30) } } };
        const ctx = lightCtx([ev]);
        await change(ctx, 'x.0.light', true, 10, 10);
        await runUntil(ctx.a, 10, 40);
        assert.deepStrictEqual(ctx.writes, ['10:12 x.0.light=false']);
        await ctx.a._timerReapply('w1', 'button');
        assert.strictEqual(ctx.writes.length, 1);
        assert.strictEqual(ctx.states['timers.w1.nextRun'] || '', '', 'no planned write');
        assert.strictEqual(ctx.a._timerWatchList('w1').length, 0);
    });

    await test('no switching back: watches again after a pause', async () => {
        const ctx = lightCtx([forgotten()]);
        await runUntil(ctx.a, 10, 5);
        ctx.a._timerState.get('w1').pausedUntil = at(10, 20);
        await change(ctx, 'x.0.light', true, 10, 10);
        await runUntil(ctx.a, 10, 19);
        assert.deepStrictEqual(ctx.writes, []);
        await runUntil(ctx.a, 10, 25);
        assert.strictEqual(ctx.writes.length, 1);
    });

    await test('edited while on: the condition still switches it back', async () => {
        clock = at(20, 0);
        const ctx = lightCtx([NIGHT_MOTION]);
        ctx.a._timerAdoptSoon = new Map();
        await ctx.a._timerAdoptRunningRanges('w1');
        await change(ctx, 'x.0.motion', true, 20, 5);
        assert.deepStrictEqual(ctx.writes, ['20:05 x.0.light=true']);
        const moved = { ...NIGHT_MOTION, trigger: { ...NIGHT_MOTION.trigger, from: { ...SUNSET, offsetMin: 10 } } };
        ctx.a._ingestTimerState(
            'aura.0.timers.w1.config',
            JSON.stringify({ targetDp: 'x.0.light', value: 'true', allowEventConditions: true, events: [moved] }),
        );
        ctx.a._timerAdoptSoon.set('w1', 1); // the take-over is pending …
        await change(ctx, 'x.0.motion', false, 20, 6); // … when the motion ends
        ctx.a._timerAdoptSoon.delete('w1');
        await ctx.a._timerAdoptRunningRanges('w1');
        assert.deepStrictEqual(ctx.writes, ['20:05 x.0.light=true', '20:06 x.0.light=false']);
    });

    await test('without catch-up or follow nothing is watched', async () => {
        const ctx = makeAdapter(
            { allowEventConditions: true, events: [event('e1', 10, 5, { clauses: [HOME] })] },
            { 'x.0.home': false },
        );
        await runUntil(ctx.a, 10, 6);
        assert.strictEqual(ctx.a._timerWatchList('w1').length, 0);
        assert.strictEqual(json(ctx.states['timers.w1.lastSkip']).waitUntil, undefined);
        assert.strictEqual(ctx.subs.size, 0);
    });

    console.log(`\n${n} tests passed`);
    process.exit(0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
