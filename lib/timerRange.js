'use strict';

/**
 * Ranges of a timer: the one-shot range (fromIso … toIso) and the daily range
 * (#1117) — every day from a time or a sun event to a time or a sun event, e.g.
 * sunset + 15 min until sunrise. The start writes the event value, the end the
 * opposite, as with the one-shot range.
 *
 * A daily range belongs to the day it starts on: its weekdays and its day filter
 * count for the start, and its end is the first `to` moment after the start — on
 * the same day or the next (sunset → sunrise ends the next morning).
 *
 * Pure logic; main.js injects the astro calculation.
 */

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/**
 * @typedef {(event:string, date:Date, offsetMin:number)=>Date|null} AstroAt
 * @typedef {{from:number, to:number, day:Date}} RangeOccurrence
 */

/** Whether a trigger switches on at its start and back at its end. */
function isRangeTrigger(t) {
    return !!t && (t.kind === 'range' || t.kind === 'dailyRange');
}

/**
 * A time or sun point on a day.
 *
 * @param {object} p point: { kind:'time', hour, minute } or { kind:'astro', event, offsetMin }
 * @param {Date} day any moment of that day
 * @param {AstroAt} astroAt astro resolver
 * @returns {number} ms, NaN when the point is malformed or the sun event does not happen
 */
function pointOnDay(p, day, astroAt) {
    if (!p || typeof p !== 'object') {
        return NaN;
    }
    if (p.kind === 'time') {
        const h = Number(p.hour);
        const m = Number(p.minute);
        if (!Number.isFinite(h) || !Number.isFinite(m)) {
            return NaN;
        }
        return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0).getTime();
    }
    if (p.kind === 'astro') {
        const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12, 0, 0, 0);
        let d = null;
        try {
            d = astroAt(p.event, noon, Number(p.offsetMin) || 0);
        } catch {
            d = null;
        }
        return d ? d.getTime() : NaN;
    }
    return NaN;
}

/**
 * The daily range of an event that starts on this day, or null (other weekday,
 * malformed, or a sun event that does not happen).
 *
 * @param {object} ev timer event with a dailyRange trigger
 * @param {Date} day any moment of the start day
 * @param {AstroAt} astroAt astro resolver
 * @returns {RangeOccurrence|null} the occurrence
 */
function dailyRangeOn(ev, day, astroAt) {
    const t = ev && ev.trigger;
    if (!t || t.kind !== 'dailyRange') {
        return null;
    }
    const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12, 0, 0, 0);
    if (!Array.isArray(ev.weekdays) || !ev.weekdays.includes(WEEKDAYS[noon.getDay()])) {
        return null;
    }
    const from = pointOnDay(t.from, noon, astroAt);
    if (!Number.isFinite(from)) {
        return null;
    }
    let to = pointOnDay(t.to, noon, astroAt);
    if (!(to > from)) {
        const next = new Date(noon.getFullYear(), noon.getMonth(), noon.getDate() + 1, 12, 0, 0, 0);
        to = pointOnDay(t.to, next, astroAt);
    }
    if (!(to > from)) {
        return null;
    }
    return { from, to, day: noon };
}

/**
 * The occurrences of a range event whose start or end lies in [fromMs, toMs]
 * — one for a one-shot range, one per start day for a daily range.
 *
 * @param {object} ev timer event
 * @param {number} fromMs window start
 * @param {number} toMs window end
 * @param {AstroAt} astroAt astro resolver
 * @returns {RangeOccurrence[]} occurrences, earliest first
 */
function rangeOccurrences(ev, fromMs, toMs, astroAt) {
    const t = ev && ev.trigger;
    if (!t) {
        return [];
    }
    if (t.kind === 'range') {
        const from = Date.parse(t.fromIso);
        const to = Date.parse(t.toIso);
        if (!Number.isFinite(from) && !Number.isFinite(to)) {
            return [];
        }
        return [{ from, to, day: new Date(Number.isFinite(from) ? from : to) }];
    }
    if (t.kind !== 'dailyRange' || !(toMs >= fromMs)) {
        return [];
    }
    const out = [];
    // A daily range lasts less than two days: start two days before the window.
    const first = new Date(fromMs);
    const startDay = new Date(first.getFullYear(), first.getMonth(), first.getDate() - 2, 12, 0, 0, 0);
    for (let i = 0; ; i++) {
        const day = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + i, 12, 0, 0, 0);
        if (day.getTime() - 86400000 > toMs) {
            break;
        }
        const occ = dailyRangeOn(ev, day, astroAt);
        if (!occ) {
            continue;
        }
        const startIn = occ.from >= fromMs && occ.from <= toMs;
        const endIn = occ.to >= fromMs && occ.to <= toMs;
        if (startIn || endIn) {
            out.push(occ);
        }
    }
    return out;
}

/**
 * The occurrence of a range event that holds `ts` (start ≤ ts < end), or null.
 *
 * @param {object} ev timer event
 * @param {number} ts the moment
 * @param {AstroAt} astroAt astro resolver
 * @returns {RangeOccurrence|null} the occurrence
 */
function rangeAt(ev, ts, astroAt) {
    for (const occ of rangeOccurrences(ev, ts - 2 * 86400000, ts + 86400000, astroAt)) {
        if (occ.from <= ts && ts < occ.to) {
            return occ;
        }
    }
    return null;
}

/**
 * End of the range that started at startTs — the one-shot range's toIso, or the
 * end of the daily range starting then. NaN when unknown.
 *
 * @param {object} ev timer event
 * @param {number} startTs start of the range
 * @param {AstroAt} astroAt astro resolver
 * @returns {number} ms
 */
function rangeEndAfter(ev, startTs, astroAt) {
    const t = ev && ev.trigger;
    if (!t) {
        return NaN;
    }
    if (t.kind === 'range') {
        return Date.parse(t.toIso);
    }
    if (t.kind === 'dailyRange') {
        // The start may lie past midnight of its day (23:50 + 30 min): look at the day before too.
        const at = new Date(startTs);
        for (const back of [0, 1]) {
            const day = new Date(at.getFullYear(), at.getMonth(), at.getDate() - back, 12, 0, 0, 0);
            const occ = dailyRangeOn(ev, day, astroAt);
            // An astro start moves a little between two computations: allow a minute.
            if (occ && Math.abs(occ.from - startTs) < 60000) {
                return occ.to;
            }
        }
    }
    return NaN;
}

module.exports = {
    isRangeTrigger,
    pointOnDay,
    dailyRangeOn,
    rangeOccurrences,
    rangeAt,
    rangeEndAfter,
};
