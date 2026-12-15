'use strict';

/**
 * Pause and skip of the Zeitschaltuhr (#1096): lib/timerPause.js
 *
 *   node test/timer-pause.test.js
 */

const assert = require('assert');
const {
    globalPauseExpired,
    nextWithPause,
    parseSkip,
    pauseEnd,
    skipMatches,
    skipStale,
    toTs,
} = require('../lib/timerPause');

let passed = 0;
const test = (name, fn) => {
    try {
        fn();
        passed++;
    } catch (e) {
        console.error(`✗ ${name}\n  ${e.stack}`);
        process.exit(1);
    }
};

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const H = 3600_000;

test('toTs', () => {
    assert.strictEqual(toTs(5), 5);
    assert.strictEqual(toTs('7'), 7);
    assert.strictEqual(toTs(0), 0);
    assert.strictEqual(toTs(-3), 0);
    assert.strictEqual(toTs(''), 0);
    assert.strictEqual(toTs(null), 0);
    assert.strictEqual(toTs('x'), 0);
});

test('parseSkip', () => {
    assert.deepStrictEqual(parseSkip('{"eventId":"e1","ts":100,"source":"event"}'), {
        eventId: 'e1',
        ts: 100,
        source: 'event',
    });
    assert.strictEqual(parseSkip(''), null);
    assert.strictEqual(parseSkip('{broken'), null);
    assert.strictEqual(parseSkip({ eventId: '', ts: 1 }), null);
    assert.strictEqual(parseSkip({ eventId: 'e', ts: 0 }), null);
    assert.strictEqual(parseSkip({ eventId: 'e', ts: 5, source: 'range-end' }).source, 'range-end');
    assert.strictEqual(parseSkip({ eventId: 'e', ts: 5, source: 'whatever' }).source, 'event');
});

test('skipMatches: same event, close time, same edge', () => {
    const skip = { eventId: 'e1', ts: NOW, source: 'event' };
    assert.ok(skipMatches(skip, 'e1', NOW));
    assert.ok(skipMatches(skip, 'e1', NOW + 50_000), 'astro moved a little');
    assert.ok(!skipMatches(skip, 'e1', NOW + 120_000), 'next day / far away');
    assert.ok(!skipMatches(skip, 'e2', NOW));
    assert.ok(!skipMatches(skip, 'e1', NOW, true), 'range end is another write');
    assert.ok(skipMatches({ ...skip, source: 'range-end' }, 'e1', NOW, true));
    assert.ok(!skipMatches(null, 'e1', NOW));
    assert.ok(!skipMatches(skip, null, NOW));
});

test('pauseEnd: own, global, both', () => {
    assert.strictEqual(pauseEnd({}, NOW), null);
    assert.strictEqual(pauseEnd({ ownUntil: NOW + H }, NOW), NOW + H);
    assert.strictEqual(pauseEnd({ ownUntil: NOW - 1 }, NOW), null, 'over');
    assert.strictEqual(pauseEnd({ globalActive: true }, NOW), Infinity, 'no end = until switched off');
    assert.strictEqual(pauseEnd({ globalActive: true, globalUntil: NOW + 2 * H }, NOW), NOW + 2 * H);
    assert.strictEqual(pauseEnd({ globalActive: true, globalUntil: NOW - 1 }, NOW), null, 'global ran out');
    assert.strictEqual(pauseEnd({ globalActive: false, globalUntil: NOW + H }, NOW), null);
    assert.strictEqual(pauseEnd({ ownUntil: NOW + 3 * H, globalActive: true, globalUntil: NOW + H }, NOW), NOW + 3 * H);
    assert.strictEqual(pauseEnd({ ownUntil: NOW + H, globalActive: true }, NOW), Infinity);
});

test('globalPauseExpired', () => {
    assert.ok(globalPauseExpired({ active: true, until: NOW }, NOW));
    assert.ok(!globalPauseExpired({ active: true, until: NOW + 1 }, NOW));
    assert.ok(!globalPauseExpired({ active: true, until: 0 }, NOW), 'no end');
    assert.ok(!globalPauseExpired({ active: false, until: NOW - 5 }, NOW));
});

// Writes every full hour, event id = hour
const hourly = (from) => {
    const ts = Math.floor(from.getTime() / H) * H + H;
    return { ts, ev: { id: `h${new Date(ts).getUTCHours()}` }, invert: false };
};

test('nextWithPause: plain, paused, skipped', () => {
    assert.strictEqual(nextWithPause(hourly, new Date(NOW), null, null).ts, NOW + H);
    assert.strictEqual(nextWithPause(hourly, new Date(NOW), Infinity, null), null);
    // Pause until 15:00: the write at 15:00 itself still happens
    assert.strictEqual(nextWithPause(hourly, new Date(NOW), NOW + 3 * H, null).ts, NOW + 3 * H);
    // Skip 13:00 → 14:00
    const skip = { eventId: 'h13', ts: NOW + H, source: 'event' };
    assert.strictEqual(nextWithPause(hourly, new Date(NOW), null, skip).ts, NOW + 2 * H);
    // Skip of another write changes nothing
    assert.strictEqual(nextWithPause(hourly, new Date(NOW), null, { ...skip, eventId: 'h20' }).ts, NOW + H);
    assert.strictEqual(
        nextWithPause(() => null, new Date(NOW), null, skip),
        null,
    );
});

test('skipStale', () => {
    assert.ok(skipStale({ ts: NOW - 10 * 60_000 }, NOW));
    assert.ok(!skipStale({ ts: NOW - 60_000 }, NOW));
    assert.ok(!skipStale(null, NOW));
});

console.log(`timer-pause: ${passed} tests passed`);
