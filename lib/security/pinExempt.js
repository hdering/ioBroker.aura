'use strict';

/**
 * Exemptions from a named PIN (#1100): whoever is on the PIN's `exempt` list is
 * not asked for it - neither for the views nor for the widget controls behind it.
 *
 * `data.codes[id].exempt = { users, groups, devices }`
 *   users, groups  ioBroker login behind the web instance (#1091), bare names
 *   devices        ids of trusted devices (`data.trustedDevices`)
 *
 * The list says who is free, not whom the PIN applies to: an unknown device or a
 * guest is always asked.
 *
 * A trusted device proves itself with a random secret in an HttpOnly cookie, of
 * which the vault keeps a hash. The client id would not do: it stands readable in
 * `clients.<id>.*` and can be typed into any browser.
 *
 * Picked from the connected devices, an entry starts without a secret (`pending`):
 * the browser with that client id fetches it once, on its next visit, and proves
 * itself with the cookie from then on.
 */

const crypto = require('node:crypto');
const { timingSafeEqualStr } = require('./authCore');
const { normRule, allowed } = require('./accessSplit');

/** Longest lifetime browsers grant a cookie (400 days); renewed on use. */
const TRUST_TTL_MS = 400 * 24 * 60 * 60 * 1000;
/** How often a device's `lastSeen` (and its cookie) is renewed. */
const SEEN_STEP_MS = 24 * 60 * 60 * 1000;
/** How long a device picked from the connected ones may take to fetch its secret. */
const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_NAME = 60;

// 256 random bits need no slow hash: there is nothing to guess.
function hashTrust(secret) {
    return crypto.createHash('sha256').update(String(secret)).digest('hex');
}

function cleanName(raw) {
    return typeof raw === 'string' ? raw.trim().slice(0, MAX_NAME) : '';
}

/** A client id as main.js writes it (sanitizeClientId), else ''. */
function cleanClient(raw) {
    return typeof raw === 'string' && /^[a-z0-9_-]{1,40}$/.test(raw) ? raw : '';
}

function newEntry(data, name, client, now) {
    if (!data.trustedDevices || typeof data.trustedDevices !== 'object') data.trustedDevices = {};
    const id = `d-${crypto.randomBytes(6).toString('hex')}`;
    data.trustedDevices[id] = { name: cleanName(name) || id, created: now, ...(client ? { client } : {}) };
    return id;
}

/** Give the entry its secret. The returned cookie value is the only time it is known. */
function arm(data, id, now) {
    const secret = crypto.randomBytes(32).toString('hex');
    const d = data.trustedDevices[id];
    delete d.pending;
    d.hash = hashTrust(secret);
    d.lastSeen = now;
    return `${id}.${secret}`;
}

function idOfClient(data, client) {
    const hit = client && Object.entries(data.trustedDevices || {}).find(([, d]) => d && d.client === client);
    return hit ? hit[0] : null;
}

/** Trust the browser that asks. An entry waiting for this client is the one it gets. */
function addDevice(data, name, client = '', now = Date.now()) {
    const waiting = idOfClient(data, client);
    const id = waiting && data.trustedDevices[waiting].pending ? waiting : newEntry(data, name, client, now);
    return { id, cookie: arm(data, id, now) };
}

/** Trust a connected device from elsewhere: it waits for that client's next visit. */
function inviteDevice(data, name, client, now = Date.now()) {
    const id = idOfClient(data, client) || newEntry(data, name, client, now);
    const d = data.trustedDevices[id];
    if (!d.hash) d.pending = now + PENDING_TTL_MS;
    return id;
}

function isWaiting(d, now = Date.now()) {
    return !!(d && !d.hash && d.pending > now);
}

/**
 * The visit of `client`, already trusted as `known` or not (null). Returns null when
 * nothing waits for it, else its device id and - for a new one - the cookie value.
 */
function claimDevice(data, client, known, now = Date.now()) {
    const id = idOfClient(data, client);
    if (!id || !isWaiting(data.trustedDevices[id], now)) return null;
    if (!known) return { id, cookie: arm(data, id, now) };
    // Trusted before under another client id: one entry is enough, it takes over the PINs.
    for (const c of Object.values(data.codes || {})) {
        const list = c && c.exempt && c.exempt.devices;
        if (Array.isArray(list) && list.includes(id)) c.exempt.devices = [...new Set([...list, known])];
    }
    removeDevice(data, id);
    data.trustedDevices[known].client = client;
    return { id: known, cookie: '' };
}

/** The id of the trusted device this cookie value belongs to, or null. */
function deviceOf(data, cookie) {
    const dot = typeof cookie === 'string' ? cookie.indexOf('.') : -1;
    if (dot <= 0) return null;
    const id = cookie.slice(0, dot);
    const devices = data.trustedDevices || {};
    const d = Object.prototype.hasOwnProperty.call(devices, id) ? devices[id] : null;
    return d && d.hash && timingSafeEqualStr(hashTrust(cookie.slice(dot + 1)), d.hash) ? id : null;
}

/** Forget a device, also on every PIN that exempts it. */
function removeDevice(data, id) {
    const devices = data.trustedDevices || {};
    if (!Object.prototype.hasOwnProperty.call(devices, id)) return false;
    delete devices[id];
    for (const c of Object.values(data.codes || {})) {
        if (!c || !c.exempt) continue;
        const next = cleanExempt(c.exempt, data);
        if (next) c.exempt = next;
        else delete c.exempt;
    }
    return true;
}

/** The list as stored: bare names, known devices only; null when nobody is exempt. */
function cleanExempt(raw, data) {
    if (!raw || typeof raw !== 'object') return null;
    const rule = normRule(raw) || { users: [], groups: [] };
    const known = data.trustedDevices || {};
    const devices = [...new Set(Array.isArray(raw.devices) ? raw.devices : [])]
        .filter((d) => typeof d === 'string' && Object.prototype.hasOwnProperty.call(known, d))
        .sort();
    if (!rule.users.length && !rule.groups.length && !devices.length) return null;
    return { users: rule.users, groups: rule.groups, devices };
}

/**
 * Ids of the named PINs that do not apply to this device / ioBroker login. Only
 * who is named counts: an administrator is asked like everybody else.
 */
function exemptCodes(data, deviceId, login) {
    const viewer = login && login.user ? { user: login.user, groups: login.groups || [], all: false } : null;
    return Object.entries(data.codes || {})
        .filter(([, c]) => {
            const e = c && c.exempt;
            if (!e) return false;
            if (deviceId && Array.isArray(e.devices) && e.devices.includes(deviceId)) return true;
            // No rule would mean "everyone" to allowed() - here it means nobody.
            return !!(viewer && normRule(e) && allowed(e, viewer));
        })
        .map(([id]) => id);
}

module.exports = {
    TRUST_TTL_MS,
    SEEN_STEP_MS,
    PENDING_TTL_MS,
    addDevice,
    inviteDevice,
    claimDevice,
    isWaiting,
    cleanClient,
    deviceOf,
    removeDevice,
    cleanExempt,
    cleanName,
    exemptCodes,
};
