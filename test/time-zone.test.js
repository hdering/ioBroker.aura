'use strict';

/**
 * Time zone of the timers (#1124): lib/timeZone.js and its effect on the schedule.
 * A server in UTC ended a daily range "until 23:00" at 00:00 Berlin time; with the
 * zone applied the same rule ends at 23:00 Berlin time.
 *
 *   node test/time-zone.test.js
 */

const assert = require('assert');
const { applyTimeZone, isValidTimeZone, timeZoneOffsetMin, formatOffset } = require('../lib/timeZone');
const { nextDueWrite } = require('../lib/timerNext');
const { parseSpecialDays } = require('../lib/specialDays');
const { formatReport } = require('../lib/backendCheck');

const NONE = parseSpecialDays(null);
const ALL = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
// Sunset in Berlin around the winter solstice: 15:54 local = 14:54 UTC.
const astroAt = (event, day) =>
    event === 'sunset' ? new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 14, 54)) : null;
const payload = {
    value: 'true',
    events: [
        {
            id: 'vitrine',
            enabled: true,
            weekdays: ALL,
            filter: 'all-days',
            trigger: {
                kind: 'dailyRange',
                from: { kind: 'astro', event: 'sunset', offsetMin: 10 },
                to: { kind: 'time', hour: 23, minute: 0 },
            },
        },
    ],
};
// 2026-12-21, 22:00 Berlin = 21:00 UTC: the range is on and ends within the hour.
const NOW = new Date(Date.UTC(2026, 11, 21, 21, 0));
const berlin = (ts) =>
    new Date(ts).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

let n = 0;
const test = (name, fn) => {
    fn();
    n++;
    console.log(`ok - ${name}`);
};

const savedTz = process.env.TZ;

test('valid and invalid zones', () => {
    assert.ok(isValidTimeZone('Europe/Berlin'));
    assert.ok(isValidTimeZone('UTC'));
    assert.ok(!isValidTimeZone('Mars/Base'));
    assert.ok(!isValidTimeZone(''));
    assert.ok(!isValidTimeZone(42));
});

test('offsets follow summer time', () => {
    assert.strictEqual(timeZoneOffsetMin('Europe/Berlin', Date.UTC(2026, 0, 15)), 60);
    assert.strictEqual(timeZoneOffsetMin('Europe/Berlin', Date.UTC(2026, 6, 15)), 120);
    assert.strictEqual(formatOffset(timeZoneOffsetMin('America/St_Johns', Date.UTC(2026, 0, 15))), 'UTC-03:30');
    assert.ok(Number.isNaN(timeZoneOffsetMin('Mars/Base')));
});

test('a server in UTC ends "23:00" at midnight Berlin time (the bug)', () => {
    const env = {};
    applyTimeZone('UTC', env);
    process.env.TZ = env.TZ;
    const next = nextDueWrite(payload, NOW, NONE, NONE, astroAt);
    assert.strictEqual(next.source, 'range-end');
    assert.strictEqual(berlin(next.ts), '00:00');
});

test('with Europe/Berlin applied the range ends at 23:00', () => {
    const env = {};
    const res = applyTimeZone('Europe/Berlin', env);
    assert.deepStrictEqual(res, { tz: 'Europe/Berlin', source: 'config' });
    process.env.TZ = env.TZ;
    const next = nextDueWrite(payload, NOW, NONE, NONE, astroAt);
    assert.strictEqual(next.source, 'range-end');
    assert.strictEqual(berlin(next.ts), '23:00');
});

test('empty and unknown settings keep the server zone', () => {
    process.env.TZ = 'UTC';
    const env = { TZ: 'UTC' };
    assert.deepStrictEqual(applyTimeZone('', env), { tz: 'UTC', source: 'server' });
    assert.deepStrictEqual(applyTimeZone('Mars/Base', env), { tz: 'UTC', source: 'server', invalid: 'Mars/Base' });
    assert.strictEqual(env.TZ, 'UTC');
});

test('the backend report names the zone', () => {
    const text = formatReport([], { version: '1.0.0', timeZone: 'Europe/Berlin (UTC+01:00)' });
    assert.ok(text.includes('timers compute in Europe/Berlin (UTC+01:00)'));
});

if (savedTz === undefined) delete process.env.TZ;
else process.env.TZ = savedTz;
console.log(`\n${n} tests passed`);
