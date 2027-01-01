'use strict';

/**
 * Announcement of a Zeitschaltuhr event (#918, phase 3).
 *
 * With `allowEventAnnounce` an event carries `announce` (text or sound file) and
 * speaks when it fires — on the device that saved it (`announceClients`), or
 * everywhere with `announceTarget: 'all'`. `announceOutputs` also writes the
 * text into foreign datapoints — an Alexa, SayIt, Sonos — like „Ausgabe an
 * Datenpunkte“ in Admin → Ansagen; with `announceNoDevices` only there. Pure:
 * the adapter fills in the `[[id]]` values, hands the payload to speech.say and
 * writes the outputs.
 */

/** At most this many output datapoints, as in Admin → Ansagen. */
const MAX_OUTPUTS = 20;

/**
 * The output datapoints of a timer, cleaned: `{dp, volume?}` with a non-empty
 * id and a volume 0–100. Bare strings count as a datapoint without volume.
 *
 * @param {unknown} raw payload.announceOutputs
 * @returns {{dp: string, volume?: number}[]}
 */
function timerAnnounceOutputs(raw) {
    if (!Array.isArray(raw)) {
        return [];
    }
    /** @type {{dp: string, volume?: number}[]} */
    const out = [];
    for (const o of raw) {
        const r = typeof o === 'string' ? { dp: o } : o && typeof o === 'object' ? o : null;
        const dp = r && typeof r.dp === 'string' ? r.dp.trim().slice(0, 512) : '';
        if (!dp || out.some((x) => x.dp === dp)) {
            continue;
        }
        /** @type {{dp: string, volume?: number}} */
        const item = { dp };
        const v = Number(r.volume);
        if (r.volume !== undefined && r.volume !== null && r.volume !== '' && Number.isFinite(v)) {
            item.volume = Math.round(Math.max(0, Math.min(100, v)));
        }
        out.push(item);
        if (out.length >= MAX_OUTPUTS) {
            break;
        }
    }
    return out;
}

/** A client id as sanitizeClientId() in main.js produces it. */
const CLIENT_ID_RE = /^[a-z0-9_-]{1,40}$/;

/**
 * What an event says and where, before `[[id]]` values are filled in.
 *
 * @param {object|null} payload the timer config (timers.<id>.config)
 * @param {object|null} ev the event that fired
 * @returns {{ template: string, payload: Record<string, unknown>, outputs?: {dp: string, volume?: number}[], noDevices?: boolean } | null}
 *   null = no announcement; noDevices = only the outputs speak
 */
function timerEventAnnouncement(payload, ev) {
    if (!payload || payload.allowEventAnnounce !== true || !ev) {
        return null;
    }
    const template = typeof ev.announce === 'string' ? ev.announce.trim() : '';
    if (!template) {
        return null;
    }
    /** @type {Record<string, unknown>} */
    const out = {};
    if (payload.announceTarget !== 'all' && Array.isArray(ev.announceClients)) {
        const clients = [...new Set(ev.announceClients.filter((c) => typeof c === 'string' && CLIENT_ID_RE.test(c)))];
        if (clients.length) {
            out.target = { clients };
        }
    }
    /** @type {{ template: string, payload: Record<string, unknown>, outputs?: {dp: string, volume?: number}[], noDevices?: boolean }} */
    const plan = { template, payload: out };
    const outputs = timerAnnounceOutputs(payload.announceOutputs);
    if (outputs.length) {
        plan.outputs = outputs;
        if (payload.announceNoDevices === true) {
            plan.noDevices = true;
        }
    }
    return plan;
}

/**
 * Whether the scheduler has anything to do for this timer: a target to write or
 * events allowed to speak.
 *
 * @param {object|null} payload the timer config
 * @param {string[]} targets resolved target datapoints
 */
function timerHasWork(payload, targets) {
    return targets.length > 0 || !!(payload && payload.allowEventAnnounce === true);
}

module.exports = { timerEventAnnouncement, timerHasWork, timerAnnounceOutputs };
