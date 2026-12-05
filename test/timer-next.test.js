'use strict';

/**
 * Switching display of the timer widget (#1073):
 *  - lib/timerNext.js nextDueWrite — the next write the scheduler will make;
 *  - main.js writes timers.<id>.lastRun after a write and timers.<id>.nextRun
 *    when the plan changes (driven through the real _timerTick).
 *
 *   node test/timer-next.test.js
 */

const assert = require('assert');
const { parseSpecialDays } = require('../lib/specialDays');
const { nextDueWrite } = require('../lib/timerNext');

const ALL = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const NONE = parseSpecialDays(null);
const noAstro = () => null;
const at = (h, m) => ({ kind: 'time', hour: h, minute: m });
const ev = (id, trigger, extra = {}) => ({ id, enabled: true, weekdays: ALL, trigger, filter: 'all-days', ...extra });
const dk = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Wednesday 2026-10-07, 12:00 local time.
const NOW = new Date(2026, 9, 7, 12, 0, 0, 0);
const plus = (days, h = 0, m = 0) => new Date(2026, 9, 7 + days, h, m, 0, 0).getTime();

let n = 0;
const test = (name, fn) => {
    fn();
    n++;
    console.log(`  ok  ${name}`);
};

const lamp = {
    targetDp: 'x.0.lamp',
    value: 'true',
    allowEventValue: true,
    events: [ev('on', at(7, 0), { value: 'true' }), ev('off', at(19, 30), { value: 'false' })],
};

test('next is the later event of today', () => {
    const next = nextDueWrite(lamp, NOW, NONE, NONE, noAstro);
    assert.strictEqual(next.ev.id, 'off');
    assert.strictEqual(next.ts, plus(0, 19, 30));
    assert.strictEqual(next.baseValue, 'false');
    assert.strictEqual(next.source, 'event');
});

test('after the last event of the day: tomorrow morning', () => {
    const next = nextDueWrite(lamp, new Date(2026, 9, 7, 20, 0), NONE, NONE, noAstro);
    assert.strictEqual(next.ev.id, 'on');
    assert.strictEqual(next.ts, plus(1, 7, 0));
});

test('weekdays are respected (weekend-only event)', () => {
    const p = { ...lamp, events: [ev('sat', at(9, 0), { weekdays: ['sat'] })] };
    const next = nextDueWrite(p, NOW, NONE, NONE, noAstro);
    assert.strictEqual(WD[new Date(next.ts).getDay()], 'sat');
    assert.strictEqual(next.ts, plus(3, 9, 0));
});

test('disabled events and a timer without events give null', () => {
    assert.strictEqual(nextDueWrite({ ...lamp, events: [] }, NOW, NONE, NONE, noAstro), null);
    const off = { ...lamp, events: lamp.events.map((e) => ({ ...e, enabled: false })) };
    assert.strictEqual(nextDueWrite(off, NOW, NONE, NONE, noAstro), null);
});

test('day filter: "no-special" skips a holiday', () => {
    const p = { ...lamp, holidaysDp: 'h', events: [ev('m', at(7, 0), { filter: 'no-special' })] };
    const hol = parseSpecialDays(JSON.stringify([dk(new Date(plus(1)))]));
    const next = nextDueWrite(p, NOW, hol, NONE, noAstro);
    assert.strictEqual(next.ts, plus(2, 7, 0));
});

test('once and range: future points only, range end inverts', () => {
    const p = {
        ...lamp,
        events: [
            ev('o', { kind: 'once', iso: new Date(plus(0, 10)).toISOString() }), // past
            ev('r', {
                kind: 'range',
                fromIso: new Date(plus(0, 11)).toISOString(), // past
                toIso: new Date(plus(0, 13)).toISOString(),
            }),
        ],
    };
    const next = nextDueWrite(p, NOW, NONE, NONE, noAstro);
    assert.strictEqual(next.ev.id, 'r');
    assert.strictEqual(next.invert, true);
    assert.strictEqual(next.source, 'range-end');
});

test('astro events use the injected resolver', () => {
    const astro = (event, day) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 18, 15);
    const p = { ...lamp, events: [ev('a', { kind: 'astro', event: 'sunset', offsetMin: 0 })] };
    const next = nextDueWrite(p, NOW, NONE, NONE, astro);
    assert.strictEqual(next.ts, plus(0, 18, 15));
});

const heating = {
    targetDp: 'x.0.setpoint',
    value: '21',
    allowEventValue: true,
    vacationDp: 'u.0.vacation',
    vacationValue: '16',
    events: [ev('morning', at(6, 0), { value: '21' }), ev('night', at(22, 0), { value: '18' })],
};

test('vacation starting tomorrow: the exception value at midnight', () => {
    const vac = parseSpecialDays(JSON.stringify([dk(new Date(plus(1))), dk(new Date(plus(2)))]));
    const p = { ...heating, events: [ev('morning', at(6, 0), { value: '21' })] };
    const next = nextDueWrite(p, NOW, NONE, vac, noAstro);
    assert.strictEqual(next.source, 'exception');
    assert.strictEqual(next.exceptionKind, 'vacation');
    assert.strictEqual(next.baseValue, '16');
    assert.strictEqual(next.ts, plus(1));
});

test('during vacation regular events are held back, the end restores', () => {
    const vac = parseSpecialDays(JSON.stringify([dk(NOW), dk(new Date(plus(1)))]));
    const next = nextDueWrite(heating, NOW, NONE, vac, noAstro);
    assert.strictEqual(next.source, 'restore');
    assert.strictEqual(next.ts, plus(2));
    assert.strictEqual(next.baseValue, '18'); // night event of the day before
});

// ── Adapter glue ────────────────────────────────────────────────────────────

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
const createAdapter = require('../main.js');

function makeAdapter(payload) {
    const a = createAdapter({});
    const own = new Map();
    const objects = new Set(['timers.w1']);
    a.config = {};
    a.getForeignStateAsync = async () => null;
    a.setForeignStateAsync = async () => {};
    a.setStateAsync = async (id, val) => void own.set(id, val);
    a.getObjectAsync = async (id) => (objects.has(id) ? { _id: id, common: {} } : null);
    a.setObjectNotExistsAsync = async (id) => void objects.add(id);
    a._timerState = new Map([['w1', { enabled: true, payload }]]);
    a._timerFired = new Set();
    a._timerException = new Map();
    a._timerLastDay = a._currentDayKey();
    a._timerTickMs = 30000;
    return { a, own, objects };
}

(async () => {
    const atest = async (name, fn) => {
        await fn();
        n++;
        console.log(`  ok  ${name}`);
    };

    // An event due 10 s ago fires on this tick; the other one is planned tomorrow.
    const now = new Date();
    const due = new Date(now.getTime() - 10000);
    const payload = {
        targetDp: 'x.0.lamp',
        value: 'true',
        allowEventValue: true,
        events: [
            ev('fire', at(due.getHours(), due.getMinutes()), { value: 'true', label: 'Morgens' }),
            ev('later', at(due.getHours(), due.getMinutes()), {
                value: 'false',
                weekdays: [WD[new Date(now.getTime() + 86400000).getDay()]],
            }),
        ],
    };

    await atest('a fired event writes lastRun, nextRun moves on', async () => {
        // Skip in the first minute after midnight: "due" would be yesterday.
        if (due.getDate() !== now.getDate()) return;
        const { a, own, objects } = makeAdapter(payload);
        a._timerTickMs = 600000; // the event sits at the full minute, up to 70 s back
        await a._timerTick();
        assert.ok(objects.has('timers.w1.lastRun') && objects.has('timers.w1.nextRun'));
        const last = JSON.parse(own.get('timers.w1.lastRun'));
        assert.strictEqual(last.eventId, 'fire');
        assert.strictEqual(last.value, true);
        assert.strictEqual(last.label, 'Morgens');
        assert.strictEqual(last.source, 'event');
        const next = JSON.parse(own.get('timers.w1.nextRun'));
        assert.ok(next.ts > now.getTime());
        assert.ok(['fire', 'later'].includes(next.eventId));
    });

    await atest('nextRun is written only when it changes', async () => {
        const { a, own } = makeAdapter(payload);
        let writes = 0;
        const set = a.setStateAsync;
        a.setStateAsync = async (id, val) => {
            if (id.endsWith('.nextRun')) writes++;
            return set(id, val);
        };
        await a._timerRefreshNext('w1');
        await a._timerRefreshNext('w1');
        assert.strictEqual(writes, 1);
        assert.ok(own.get('timers.w1.nextRun'));
    });

    await atest('switched-off timer: nextRun empty', async () => {
        const { a, own } = makeAdapter(payload);
        a._timerState.get('w1').enabled = false;
        await a._timerRefreshNext('w1');
        assert.strictEqual(own.get('timers.w1.nextRun'), '');
    });

    await atest('no timer channel: no state written', async () => {
        const { a, own, objects } = makeAdapter(payload);
        objects.delete('timers.w1');
        await a._timerRefreshNext('w1');
        assert.strictEqual(own.has('timers.w1.nextRun'), false);
    });

    console.log(`timer-next: ${n} tests passed`);
    process.exit(0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
