'use strict';

/**
 * The time zone the adapter computes wall-clock times in (#1124).
 *
 * The timers, the day keys and the special-day checks all work with local time —
 * the time zone of the Node process. In a Docker container that is often UTC while
 * the user lives in Europe/Berlin: a daily range "until 23:00" then ended at 00:00
 * local time. ioBroker itself has no time zone setting, so the instance config
 * carries one (native.timeZone, empty = the server's) and main.js applies it to
 * process.env.TZ before anything computes a date. Node picks up a changed TZ at
 * runtime.
 *
 * Pure helpers; main.js does the I/O.
 */

/**
 * Whether `tz` is an IANA time zone this Node knows (e.g. "Europe/Berlin").
 *
 * @param {unknown} tz candidate
 * @returns {boolean} true when usable
 */
function isValidTimeZone(tz) {
    if (typeof tz !== 'string' || !tz.trim()) {
        return false;
    }
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() });
        return true;
    } catch {
        return false;
    }
}

/**
 * The time zone the process computes in right now.
 *
 * @returns {string} IANA name, "UTC" when unknown
 */
function processTimeZone() {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
        return 'UTC';
    }
}

/**
 * Offset of a time zone from UTC at a moment, in minutes (Berlin in winter: 60).
 *
 * @param {string} tz IANA name
 * @param {number} [ts] the moment, default now
 * @returns {number} minutes east of UTC, NaN for an unknown zone
 */
function timeZoneOffsetMin(tz, ts = Date.now()) {
    if (!isValidTimeZone(tz)) {
        return NaN;
    }
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz.trim(),
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    }).formatToParts(new Date(ts));
    const n = (type) => Number(parts.find((p) => p.type === type)?.value);
    const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
    const whole = Math.floor(ts / 1000) * 1000;
    return Math.round((asUtc - whole) / 60000);
}

/**
 * "UTC+01:00" for an offset in minutes.
 *
 * @param {number} min minutes east of UTC
 * @returns {string} label
 */
function formatOffset(min) {
    if (!Number.isFinite(min)) {
        return 'UTC?';
    }
    const sign = min < 0 ? '-' : '+';
    const abs = Math.abs(min);
    return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/**
 * Applies the configured time zone to the process. An empty or unknown value keeps
 * the server's zone; an unknown one is reported back so main.js can warn.
 *
 * @param {unknown} configured native.timeZone
 * @param {NodeJS.ProcessEnv} [env] environment to change (tests pass their own)
 * @returns {{tz:string, source:'config'|'server', invalid?:string}} the zone now in effect
 */
function applyTimeZone(configured, env = process.env) {
    const want = typeof configured === 'string' ? configured.trim() : '';
    if (want && isValidTimeZone(want)) {
        env.TZ = want;
        return { tz: want, source: 'config' };
    }
    const tz = processTimeZone();
    return want ? { tz, source: 'server', invalid: want } : { tz, source: 'server' };
}

module.exports = { isValidTimeZone, processTimeZone, timeZoneOffsetMin, formatOffset, applyTimeZone };
