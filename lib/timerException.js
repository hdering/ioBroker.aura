'use strict';

/**
 * Exception values for the timer widget (#757).
 *
 * A timer may carry a fixed value per special-day source (vacationValue for
 * vacationDp, holidaysValue for holidaysDp). While such a source marks today as
 * special, the scheduler writes that value once and holds it: regular events are
 * suppressed, only events filtered to exactly that source still fire. When the
 * exception ends, the value of the regular schedule that would be in effect now
 * is restored (see lastDueWrite).
 *
 * Pure logic — main.js injects ioBroker reads and the astro calculation.
 */

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const RESTORE_LOOKBACK_DAYS = 7;
const { rangeOccurrences } = require('./timerRange');

/**
 * @param {Date} d local date
 * @returns {string} zero-padded YYYY-MM-DD
 */
function dayKeyOf(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * @param {unknown} v raw option value
 * @returns {boolean} true when the option holds a usable exception value
 */
function hasValue(v) {
    return typeof v === 'string' && v.trim() !== '';
}

/**
 * Which exception is active today. Vacation wins over holidays.
 *
 * @param {object} payload timer config payload
 * @param {{has:(k:string)=>boolean}} holidays special-day matcher for holidaysDp
 * @param {{has:(k:string)=>boolean}} vacation special-day matcher for vacationDp
 * @param {string} dayKey today as YYYY-MM-DD
 * @returns {{kind:'vacation'|'holiday', value:string}|null} active exception or null
 */
function activeException(payload, holidays, vacation, dayKey) {
    if (!payload) {
        return null;
    }
    if (payload.vacationDp && hasValue(payload.vacationValue) && vacation.has(dayKey)) {
        return { kind: 'vacation', value: payload.vacationValue };
    }
    if (payload.holidaysDp && hasValue(payload.holidaysValue) && holidays.has(dayKey)) {
        return { kind: 'holiday', value: payload.holidaysValue };
    }
    return null;
}

/**
 * Whether an event is held back while an exception is active. Only events
 * filtered to the active source itself keep firing.
 *
 * @param {object} ev timer event
 * @param {{kind:string}|null} exc active exception
 * @returns {boolean} true when the event must not fire
 */
function suppressedByException(ev, exc) {
    if (!exc) {
        return false;
    }
    if (exc.kind === 'vacation') {
        return ev.filter !== 'only-vacation';
    }
    return ev.filter !== 'only-holidays';
}

/**
 * Day filter of one event, evaluated for `date`.
 *
 * @param {object} ev timer event
 * @param {Date} date moment the event fires
 * @param {{has:(k:string)=>boolean}} holidays special-day matcher
 * @param {{has:(k:string)=>boolean}} vacation special-day matcher
 * @returns {boolean} true when the event may fire
 */
function filterPasses(ev, date, holidays, vacation) {
    const dayKey = dayKeyOf(date);
    if (ev.filter === 'no-special') {
        return !holidays.has(dayKey) && !vacation.has(dayKey);
    }
    if (ev.filter === 'only-holidays') {
        return holidays.has(dayKey);
    }
    if (ev.filter === 'only-vacation') {
        return vacation.has(dayKey);
    }
    if (ev.filter === 'blocked') {
        const minNow = date.getHours() * 60 + date.getMinutes();
        const from = Number.isFinite(ev.blockFromMin) ? ev.blockFromMin : 0;
        const to = Number.isFinite(ev.blockToMin) ? ev.blockToMin : 0;
        // window may wrap midnight if from > to
        const inWindow = from <= to ? minNow >= from && minNow < to : minNow >= from || minNow < to;
        return !inWindow;
    }
    return true;
}

/**
 * Raw (unparsed) value an event writes: its own value when the widget allows it,
 * otherwise the widget value.
 *
 * @param {object} ev timer event
 * @param {object} payload timer config payload
 * @returns {string} raw value
 */
function eventBaseValue(ev, payload) {
    const choice = eventValueChoice(ev, payload);
    if (choice) {
        return choice.value;
    }
    const widgetValue = payload.value != null ? payload.value : 'true';
    const own =
        payload.allowEventValue === true &&
        typeof ev.value === 'string' &&
        ev.value !== '' &&
        eventValueAllowed(ev.value, payload)
            ? ev.value
            : null;
    return own != null ? own : widgetValue;
}

/**
 * Comparable form of a raw value, as main.js _parseValue reads it: "21" and "21,0"
 * are the same number, "TRUE" is true.
 *
 * @param {string} raw raw value
 * @returns {boolean|number|string} parsed value
 */
function comparableValue(raw) {
    const s = String(raw).trim();
    if (s.toLowerCase() === 'true') {
        return true;
    }
    if (s.toLowerCase() === 'false') {
        return false;
    }
    if (/^-?\d+([.,]\d+)?$/.test(s)) {
        return Number(s.replace(',', '.'));
    }
    return s;
}

/**
 * A per-event value counts only when it is on the admin's list (#1110); without a
 * list (allowedEventValues missing or empty) every value counts. Guards against an
 * event saved before the list was narrowed, or written past the popup.
 *
 * @param {string} raw the event's own value
 * @param {object} payload timer config payload
 * @returns {boolean} true when the value may be written
 */
function eventValueAllowed(raw, payload) {
    const list = Array.isArray(payload.allowedEventValues) ? payload.allowedEventValues : [];
    if (list.length === 0) {
        return true;
    }
    const v = comparableValue(raw);
    return list.some((a) => typeof a === 'string' && comparableValue(a) === v);
}

/**
 * The list entry an event chose (#1135). ev.valueId wins, as several entries may share
 * a value (true + 10, true + 60). An event without id goes by value; one whose entry was
 * deleted never slips to another entry with own values for the further targets.
 * Mirrored in src-vis/utils/timerValue.ts (chosenEventValue).
 *
 * @param {object} ev timer event
 * @param {object} payload timer config payload
 * @returns {{id?:string, value:string, extraValues?:string[]}|null} the entry or null
 */
function eventValueChoice(ev, payload) {
    if (payload?.allowEventValue !== true || !hasValue(ev?.value)) {
        return null;
    }
    const all = Array.isArray(payload.eventValueChoices) ? payload.eventValueChoices : [];
    const list = all.filter((c) => c && hasValue(c.value));
    const byId = ev.valueId ? list.find((c) => c.id === ev.valueId) : null;
    if (byId) {
        return byId;
    }
    const v = comparableValue(ev.value);
    const hasExtras = (c) => Array.isArray(c.extraValues) && c.extraValues.some(hasValue);
    return list.find((c) => comparableValue(c.value) === v && !(ev.valueId && hasExtras(c))) || null;
}

/**
 * The write the regular schedule would have made last — used to restore the
 * normal state when an exception ends. Looks back RESTORE_LOOKBACK_DAYS days over
 * time/astro events (weekday + filter of that day) and range start/end points.
 * One-shot events are ignored (they disable themselves after firing).
 *
 * @param {object} payload timer config payload
 * @param {Date} now current moment
 * @param {{has:(k:string)=>boolean}} holidays special-day matcher
 * @param {{has:(k:string)=>boolean}} vacation special-day matcher
 * @param {(event:string, date:Date, offsetMin:number)=>Date|null} astroAt astro resolver
 * @returns {{ev:object, ts:number, baseValue:string, invert:boolean}|null} latest due write
 */
function lastDueWrite(payload, now, holidays, vacation, astroAt) {
    const nowMs = now.getTime();
    let best = null;
    const consider = (ev, ts, invert) => {
        if (!Number.isFinite(ts) || ts > nowMs || nowMs - ts > RESTORE_LOOKBACK_DAYS * 86400000) {
            return;
        }
        if (!filterPasses(ev, new Date(ts), holidays, vacation)) {
            return;
        }
        if (!best || ts >= best.ts) {
            best = { ev, ts, baseValue: eventBaseValue(ev, payload), invert };
        }
    };
    for (const ev of Array.isArray(payload.events) ? payload.events : []) {
        if (!ev || !ev.enabled || !ev.trigger) {
            continue;
        }
        const t = ev.trigger;
        if (t.kind === 'range') {
            consider(ev, Date.parse(t.fromIso), false);
            consider(ev, Date.parse(t.toIso), true);
            continue;
        }
        if (t.kind === 'dailyRange') {
            // Daily range (#1117): its day filter counts for the start, the end follows it.
            const occs = rangeOccurrences(ev, nowMs - RESTORE_LOOKBACK_DAYS * 86400000, nowMs, astroAt);
            for (const occ of occs) {
                if (!filterPasses(ev, new Date(occ.from), holidays, vacation)) {
                    continue;
                }
                consider(ev, occ.from, false);
                if (occ.to <= nowMs && (!best || occ.to >= best.ts)) {
                    best = { ev, ts: occ.to, baseValue: eventBaseValue(ev, payload), invert: true };
                }
            }
            continue;
        }
        if (t.kind !== 'time' && t.kind !== 'astro') {
            continue;
        }
        for (let back = 0; back <= RESTORE_LOOKBACK_DAYS; back++) {
            const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 12, 0, 0, 0);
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
            consider(ev, ts, false);
        }
    }
    return best;
}

module.exports = {
    activeException,
    suppressedByException,
    filterPasses,
    eventBaseValue,
    eventValueAllowed,
    eventValueChoice,
    lastDueWrite,
    dayKeyOf,
};
