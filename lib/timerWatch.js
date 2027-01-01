'use strict';

/**
 * Timer events that keep watching their condition after the moment (#1107, step 2).
 *
 *   - catch-up: the condition did not hold at the event, so the event waits. Once it
 *     holds within the window, the event switches late, then never again.
 *   - follow (ranges only): during the range the target follows the condition — it
 *     switches off when the condition stops holding (after the off delay, #1117) and
 *     back on when it holds again.
 *   - follow without switching back (#1134): the event writes its value every time the
 *     condition becomes true and never anything else — "a light somebody forgot goes
 *     off", as often as it happens.
 *
 * Pure logic; main.js keeps the entries (timers.<id>.watch), subscribes the
 * condition datapoints and does the writes.
 */

/** @typedef {{eventId: string, sig: string, mode: 'catchUp'|'follow', dueTs: number, untilTs: number, on?: boolean, oneWay?: boolean, offAt?: number, announced?: boolean}} WatchEntry */

/** Default and bounds of "catch up for N minutes". */
const CATCH_UP_DEFAULT_MIN = 60;
const CATCH_UP_MAX_MIN = 24 * 60;

/** Upper bound of the follow off delay (#1117), in minutes. */
const FOLLOW_OFF_MAX_MIN = 24 * 60;

/** How long a follow entry outlives its range end before it is dropped without the tick. */
const FOLLOW_GRACE_MS = 5 * 60 * 1000;

/**
 * The dedupe signature of an event's trigger: an edited trigger ends any waiting.
 *
 * @param {object} ev timer event
 */
function triggerSig(ev) {
    return JSON.stringify(ev && ev.trigger);
}

/**
 * How an event watches its condition after the moment, or null. Only with
 * conditions in force (timerEventHasConditions of auraShared, passed in).
 *
 * @param {object} ev timer event
 * @param {boolean} hasConditions whether the event's conditions count
 * @returns {'follow'|'catchUp'|null} the mode
 */
function watchMode(ev, hasConditions) {
    if (!hasConditions || !ev || !ev.conditions) {
        return null;
    }
    const c = ev.conditions;
    if (c.follow === true && ev.trigger && (ev.trigger.kind === 'range' || ev.trigger.kind === 'dailyRange')) {
        return 'follow';
    }
    if (c.catchUp === 'minutes' || c.catchUp === 'until') {
        return 'catchUp';
    }
    return null;
}

/**
 * A following range that never switches back (#1134): conditions.followBack false.
 * It holds no state of its own — only the moments its condition becomes true count.
 *
 * @param {object} ev timer event
 * @param {boolean} hasConditions whether the event's conditions count
 * @returns {boolean} true = writes the event value only
 */
function isOneWay(ev, hasConditions) {
    return watchMode(ev, hasConditions) === 'follow' && ev.conditions.followBack === false;
}

/**
 * Off delay of a range following its condition (#1117): when the condition stops
 * holding, the target stays on this long and switches off only if it has not come
 * back meanwhile — light on motion, off two minutes after the last one.
 *
 * @param {object} ev timer event
 * @returns {number} ms, 0 = switch off at once
 */
function followOffDelayMs(ev) {
    const n = Number(ev && ev.conditions && ev.conditions.followOffMin);
    return Number.isFinite(n) && n > 0 ? Math.min(FOLLOW_OFF_MAX_MIN, n) * 60000 : 0;
}

/**
 * "HH:mm" → [h, m], null when malformed.
 *
 * @param {unknown} s the text
 */
function parseHm(s) {
    const m = typeof s === 'string' ? s.trim().match(/^(\d{1,2}):(\d{2})$/) : null;
    if (!m) {
        return null;
    }
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) {
        return null;
    }
    return [h, min];
}

/**
 * End of the catch-up window of an event due at dueTs: N minutes later or the next
 * "HH:mm" after it, cut at the end of a range and at the timer's next write — a
 * late "on" must not land after the "off" that followed it.
 *
 * @param {object} ev timer event
 * @param {number} dueTs moment of the event
 * @param {number|null} nextWriteTs the timer's next planned write after dueTs
 * @returns {number|null} end of the window, null when there is none
 */
function catchUpWindowEnd(ev, dueTs, nextWriteTs) {
    const c = ev && ev.conditions;
    if (!c || !Number.isFinite(dueTs)) {
        return null;
    }
    let end = null;
    if (c.catchUp === 'minutes') {
        const n = Number(c.catchUpMinutes);
        const min = Number.isFinite(n) && n > 0 ? Math.min(CATCH_UP_MAX_MIN, n) : CATCH_UP_DEFAULT_MIN;
        end = dueTs + min * 60000;
    } else if (c.catchUp === 'until') {
        const hm = parseHm(c.catchUpUntil);
        if (!hm) {
            return null;
        }
        const d = new Date(dueTs);
        d.setHours(hm[0], hm[1], 0, 0);
        // The first such moment after the event — 01:00 after a sunset is the next night.
        if (d.getTime() <= dueTs) {
            d.setDate(d.getDate() + 1);
        }
        end = d.getTime();
    } else {
        return null;
    }
    if (ev.trigger && ev.trigger.kind === 'range') {
        const toTs = Date.parse(ev.trigger.toIso);
        if (Number.isFinite(toTs)) {
            end = Math.min(end, toTs);
        }
    }
    if (Number.isFinite(nextWriteTs)) {
        end = Math.min(end, nextWriteTs);
    }
    return end > dueTs ? end : null;
}

/**
 * The event an entry still belongs to: same id, same trigger, still enabled and
 * still watching the same way. Null = the entry is stale and goes.
 *
 * @param {WatchEntry} entry watch entry
 * @param {object} payload timer config payload
 * @param {(ev: object) => boolean} hasConditions whether an event's conditions count
 * @returns {object|null} the event
 */
function watchEvent(entry, payload, hasConditions) {
    if (!entry || !payload || !Array.isArray(payload.events)) {
        return null;
    }
    const ev = payload.events.find((e) => e && e.id === entry.eventId);
    if (!ev || !ev.enabled || triggerSig(ev) !== entry.sig) {
        return null;
    }
    const has = hasConditions(ev);
    // `on` means something else with and without switching back: a change of it starts over.
    return watchMode(ev, has) === entry.mode && isOneWay(ev, has) === (entry.oneWay === true) ? ev : null;
}

/**
 * What a watch entry does now that the condition was read.
 *
 * @param {WatchEntry} entry watch entry
 * @param {boolean} met whether the condition holds
 * @param {number} nowMs current moment
 * @param {number} [offDelayMs] follow only: how long the target stays on after the condition stopped holding
 * @returns {{write: 'start'|'end'|null, keep: boolean, expired: boolean, entry: WatchEntry}} the step
 */
function watchStep(entry, met, nowMs, offDelayMs = 0) {
    if (entry.mode === 'catchUp') {
        if (nowMs >= entry.untilTs) {
            return { write: null, keep: false, expired: true, entry };
        }
        if (met) {
            return { write: 'start', keep: false, expired: false, entry };
        }
        return { write: null, keep: true, expired: false, entry };
    }
    // follow: the range end itself is the tick's job (it reads `on`), this only drops leftovers.
    if (nowMs > entry.untilTs + FOLLOW_GRACE_MS) {
        return { write: null, keep: false, expired: true, entry };
    }
    if (nowMs >= entry.untilTs) {
        return { write: null, keep: true, expired: false, entry };
    }
    const { offAt, ...rest } = entry;
    if (met && !entry.on) {
        return { write: 'start', keep: true, expired: false, entry: { ...rest, on: true } };
    }
    if (met) {
        // Back before the off delay ran out: it stays on, the delay is forgotten.
        return { write: null, keep: true, expired: false, entry: offAt !== undefined ? rest : entry };
    }
    if (!entry.on) {
        return { write: null, keep: true, expired: false, entry };
    }
    if (entry.oneWay) {
        // Never back: armed again for the next time the condition holds.
        return { write: null, keep: true, expired: false, entry: { ...rest, on: false } };
    }
    if (offDelayMs > 0) {
        if (!Number.isFinite(offAt)) {
            return { write: null, keep: true, expired: false, entry: { ...entry, offAt: nowMs + offDelayMs } };
        }
        if (nowMs < offAt) {
            return { write: null, keep: true, expired: false, entry };
        }
    }
    return { write: 'end', keep: true, expired: false, entry: { ...rest, on: false } };
}

/**
 * timers.<id>.watch → entries; anything malformed is dropped.
 *
 * @param {unknown} raw state value or parsed list
 * @returns {WatchEntry[]} the entries
 */
function parseWatch(raw) {
    let list = raw;
    if (typeof raw === 'string') {
        if (!raw) {
            return [];
        }
        try {
            list = JSON.parse(raw);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(list)) {
        return [];
    }
    return list.filter(
        (e) =>
            e &&
            typeof e.eventId === 'string' &&
            typeof e.sig === 'string' &&
            (e.mode === 'catchUp' || e.mode === 'follow') &&
            Number.isFinite(e.dueTs) &&
            Number.isFinite(e.untilTs),
    );
}

module.exports = {
    watchMode,
    isOneWay,
    followOffDelayMs,
    catchUpWindowEnd,
    watchEvent,
    watchStep,
    parseWatch,
    triggerSig,
    CATCH_UP_DEFAULT_MIN,
    CATCH_UP_MAX_MIN,
    FOLLOW_GRACE_MS,
    FOLLOW_OFF_MAX_MIN,
};
