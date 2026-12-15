'use strict';

/**
 * Pause and skip of the Zeitschaltuhr (#1096, Schaltzentrale phase 2) — pure logic for main.js.
 *
 *   timers.<key>.pausedUntil   ms timestamp; no writes until then, 0 = not paused. Ends by itself.
 *   timers.<key>.skipNext      JSON { eventId, ts, source } of ONE planned write to leave out; '' = none.
 *                              Taken from nextRun; cleared once that write would have happened.
 *   automations.pauseAll       every timer paused (holiday, party, visitors) …
 *   automations.pauseUntil     … until this ms timestamp; 0 = until switched off again.
 *
 * Countdowns are not paused: a started countdown is something someone just asked for.
 * A paused timer writes nothing at all - no events, no holiday/vacation values - and does not catch
 * up afterwards: the next write is the first one due after the pause.
 */

/** A planned write found again after an astro time moved a little: within this many ms. */
const SKIP_TOLERANCE_MS = 60_000;

/** @param {unknown} v state value @returns {number} timestamp in ms, 0 when none */
function toTs(v) {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * skipNext as stored → object, null when empty or broken
 *
 * @param {unknown} raw state value
 * @returns {{ eventId: string, ts: number, source: string } | null} the write to leave out
 */
function parseSkip(raw) {
    let v = raw;
    if (typeof v === 'string') {
        if (!v.trim()) {
            return null;
        }
        try {
            v = JSON.parse(v);
        } catch {
            return null;
        }
    }
    if (!v || typeof v !== 'object') {
        return null;
    }
    const o = /** @type {Record<string, unknown>} */ (v);
    const ts = toTs(o.ts);
    if (typeof o.eventId !== 'string' || !o.eventId || !ts) {
        return null;
    }
    return { eventId: o.eventId, ts, source: o.source === 'range-end' ? 'range-end' : 'event' };
}

/**
 * Whether a write is the one to leave out
 *
 * @param {{ eventId: string, ts: number, source: string } | null | undefined} skip from parseSkip
 * @param {string | null | undefined} eventId event of the write
 * @param {number} ts when it is due
 * @param {boolean} [invert] the end of a range
 * @returns {boolean} true = skip it
 */
function skipMatches(skip, eventId, ts, invert) {
    if (!skip || !eventId || skip.eventId !== eventId) {
        return false;
    }
    if (!!invert !== (skip.source === 'range-end')) {
        return false;
    }
    return Math.abs(skip.ts - ts) <= SKIP_TOLERANCE_MS;
}

/**
 * Until when a timer writes nothing
 *
 * @param {{ ownUntil?: number, globalActive?: boolean, globalUntil?: number }} p its own pause and the global one
 * @param {number} now ms
 * @returns {number | null} null = not paused, Infinity = until switched off, else the end in ms
 */
function pauseEnd(p, now) {
    const own = toTs(p.ownUntil) > now ? toTs(p.ownUntil) : null;
    let global = null;
    if (p.globalActive) {
        const until = toTs(p.globalUntil);
        global = until === 0 ? Infinity : until > now ? until : null;
    }
    if (own === null) {
        return global;
    }
    if (global === null) {
        return own;
    }
    return Math.max(own, global);
}

/**
 * The global pause ran out
 *
 * @param {{ active: boolean, until: number }} global automations.pauseAll / pauseUntil
 * @param {number} now ms
 * @returns {boolean} true = switch it off now
 */
function globalPauseExpired(global, now) {
    return !!global.active && global.until > 0 && now >= global.until;
}

/**
 * The next write with pause and skip applied
 *
 * @template {{ ts: number, ev?: { id?: string } | null, invert?: boolean }} T
 * @param {(from: Date) => T | null} nextFrom the next write strictly after `from` (lib/timerNext nextDueWrite)
 * @param {Date} now current moment
 * @param {number | null} end from pauseEnd
 * @param {{ eventId: string, ts: number, source: string } | null | undefined} skip from parseSkip
 * @returns {T | null} the write nextRun shows
 */
function nextWithPause(nextFrom, now, end, skip) {
    if (end === Infinity) {
        return null;
    }
    // A write due exactly at the end of the pause still happens: the tick after it is no longer paused.
    let next = nextFrom(end ? new Date(end - 1) : now);
    if (next && skipMatches(skip, next.ev?.id, next.ts, next.invert)) {
        next = nextFrom(new Date(next.ts));
    }
    return next;
}

/**
 * A skip whose write is long gone (the timer was off or paused at the time) is dropped
 *
 * @param {{ ts: number } | null | undefined} skip from parseSkip
 * @param {number} now ms
 * @returns {boolean} true = clear skipNext
 */
function skipStale(skip, now) {
    return !!skip && skip.ts < now - 5 * SKIP_TOLERANCE_MS;
}

module.exports = {
    SKIP_TOLERANCE_MS,
    globalPauseExpired,
    nextWithPause,
    parseSkip,
    pauseEnd,
    skipMatches,
    skipStale,
    toTs,
};
