'use strict';

/**
 * The next write a timer will make (#1073) — shown in the widget as "▸ 19:30 → Aus".
 *
 * Computed here and not in the browser: only the scheduler knows the whole rule
 * set — weekdays, astro times, day filters, holiday/vacation exceptions and the
 * restore when an exception ends. Mirrors _timerTickWidget/_applyTimerException
 * of main.js; pure logic, main.js injects the special-day matchers and astro.
 */

const {
    activeException,
    suppressedByException,
    filterPasses,
    eventBaseValue,
    lastDueWrite,
    dayKeyOf,
} = require('./timerException');
const { rangeOccurrences } = require('./timerRange');

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** Days ahead searched for weekday/astro events and exception changes. */
const LOOKAHEAD_DAYS = 8;

/**
 * @typedef {{ts:number, ev:object|null, baseValue:string, invert:boolean, source:'event'|'range-end'|'exception'|'restore', exceptionKind?:string}} NextWrite
 */

/**
 * @param {object} payload timer config payload
 * @param {Date} now current moment
 * @param {{has:(k:string)=>boolean}} holidays special-day matcher for holidaysDp
 * @param {{has:(k:string)=>boolean}} vacation special-day matcher for vacationDp
 * @param {(event:string, date:Date, offsetMin:number)=>Date|null} astroAt astro resolver
 * @returns {NextWrite|null} the earliest write after `now`, null when none is planned
 */
function nextDueWrite(payload, now, holidays, vacation, astroAt) {
    if (!payload || !Array.isArray(payload.events)) {
        return null;
    }
    const nowMs = now.getTime();
    /** @type {NextWrite|null} */
    let best = null;
    const take = (cand) => {
        if (!Number.isFinite(cand.ts) || cand.ts <= nowMs) {
            return;
        }
        if (!best || cand.ts < best.ts) {
            best = cand;
        }
    };
    const excOn = (ts) => activeException(payload, holidays, vacation, dayKeyOf(new Date(ts)));
    /** An event fires at ts unless its day filter or an exception of that day holds it back. */
    const eventFires = (ev, ts) =>
        filterPasses(ev, new Date(ts), holidays, vacation) && !suppressedByException(ev, excOn(ts));

    for (const ev of payload.events) {
        if (!ev || !ev.enabled || !ev.trigger || typeof ev.trigger !== 'object') {
            continue;
        }
        const t = ev.trigger;
        const baseValue = eventBaseValue(ev, payload);
        if (t.kind === 'once') {
            const ts = Date.parse(t.iso);
            if (ts > nowMs && eventFires(ev, ts)) {
                take({ ts, ev, baseValue, invert: false, source: 'event' });
            }
            continue;
        }
        if (t.kind === 'range') {
            const from = Date.parse(t.fromIso);
            const to = Date.parse(t.toIso);
            if (from > nowMs && eventFires(ev, from)) {
                take({ ts: from, ev, baseValue, invert: false, source: 'event' });
            }
            if (to > nowMs && eventFires(ev, to)) {
                take({ ts: to, ev, baseValue, invert: true, source: 'range-end' });
            }
            continue;
        }
        if (t.kind === 'dailyRange') {
            // Start and end of the coming daily ranges (#1117); the end only when the start
            // of its range was allowed to switch — it follows its start.
            const occs = rangeOccurrences(ev, nowMs, nowMs + LOOKAHEAD_DAYS * 86400000, astroAt);
            for (const occ of occs) {
                if (!eventFires(ev, occ.from)) {
                    continue;
                }
                if (occ.from > nowMs) {
                    take({ ts: occ.from, ev, baseValue, invert: false, source: 'event' });
                }
                if (occ.to > nowMs) {
                    take({ ts: occ.to, ev, baseValue, invert: true, source: 'range-end' });
                }
            }
            continue;
        }
        if (t.kind !== 'time' && t.kind !== 'astro') {
            continue;
        }
        for (let ahead = 0; ahead <= LOOKAHEAD_DAYS; ahead++) {
            const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead, 12, 0, 0, 0);
            if (!Array.isArray(ev.weekdays) || !ev.weekdays.includes(WEEKDAYS[day.getDay()])) {
                continue;
            }
            let ts;
            if (t.kind === 'time') {
                ts = new Date(day.getFullYear(), day.getMonth(), day.getDate(), t.hour, t.minute, 0, 0).getTime();
            } else {
                const d = astroAt(t.event, day, t.offsetMin || 0);
                ts = d ? d.getTime() : NaN;
            }
            if (ts > nowMs && eventFires(ev, ts)) {
                take({ ts, ev, baseValue, invert: false, source: 'event' });
                break; // later days of the same event cannot be earlier
            }
        }
    }

    // Exception changes at midnight: start writes the exception value, end restores
    // what the regular schedule would hold. Today's state is already applied by the tick.
    let prev = activeException(payload, holidays, vacation, dayKeyOf(now));
    for (let ahead = 1; ahead <= LOOKAHEAD_DAYS; ahead++) {
        const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead, 0, 0, 0, 0);
        if (best && best.ts < midnight.getTime()) {
            break;
        }
        const exc = activeException(payload, holidays, vacation, dayKeyOf(midnight));
        const sig = exc ? `${exc.kind}:${exc.value}` : null;
        const prevSig = prev ? `${prev.kind}:${prev.value}` : null;
        if (sig !== prevSig) {
            if (exc) {
                take({
                    ts: midnight.getTime(),
                    ev: null,
                    baseValue: exc.value,
                    invert: false,
                    source: 'exception',
                    exceptionKind: exc.kind,
                });
            } else {
                const last = lastDueWrite(payload, midnight, holidays, vacation, astroAt);
                if (last) {
                    take({
                        ts: midnight.getTime(),
                        ev: last.ev,
                        baseValue: last.baseValue,
                        invert: last.invert,
                        source: 'restore',
                    });
                }
            }
            break;
        }
        prev = exc;
    }
    return best;
}

module.exports = { nextDueWrite, LOOKAHEAD_DAYS };
