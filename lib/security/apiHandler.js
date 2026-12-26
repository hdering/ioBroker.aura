'use strict';

/**
 * The HTTP surface of Aura's server-side security: admin login + section/tab PIN
 * unlock, all verified here on the adapter host (scrypt) so no secret is checked
 * in the browser. Isolated from main.js (it needs only a vault + a logger) so
 * tools/tests/security-api.mjs can drive it over a real http.Server.
 *
 * The vault argument is a { load(), save(data) } pair (see VaultFile). `data`
 * shape: { version, serverSecret, admin:{salt,hash}|null, sections:{key:{...}} }.
 *
 * `restoreView(key, content)` is the one thing that needs more than the vault: it
 * writes a payload back into `config.dashboard` (main.js owns the state). Left out
 * — as in the unit test — a removal only forgets the vault entry. `onCodesChanged()`
 * likewise refreshes the config after a named PIN got a new code.
 *
 * Admin session (#997, step 5): besides the Bearer token in the answer, a login
 * sets an HttpOnly cookie (`cookieName`, one per instance). Behind the web
 * extension Aura shares its origin with every other page of the web adapter, and
 * a token in localStorage would be readable by all of them; the frontend now
 * keeps the token only in memory and lets the cookie carry the session across a
 * reload. The cookie counts only with the `X-Aura-Request` header — a custom
 * header a foreign page cannot send without a CORS preflight nobody answers, so
 * a form or a sandboxed proxied page (WebKit sends even SameSite=Strict cookies
 * from those) cannot ride on it.
 */

const crypto = require('node:crypto');
const { hashSecret, verifySecret, signToken, verifyToken } = require('./authCore');
const { setRelease } = require('../mcp/protectedView');
const { saveCode, codeUsers } = require('./dashboardVault');
const {
    TRUST_TTL_MS,
    SEEN_STEP_MS,
    addDevice,
    deviceOf,
    inviteDevice,
    claimDevice,
    isWaiting,
    cleanClient,
    removeDevice,
    cleanExempt,
    cleanName,
    exemptCodes,
} = require('./pinExempt');
const {
    viewContent,
    filterPinContent,
    pinKeyAllowed,
    normRule,
    accessModeOf,
    showLockedOf,
    ACCESS_MODES,
} = require('./accessSplit');

const ADMIN_TTL_MS = 8 * 60 * 60 * 1000; // admin session ≈ a working day
/** Request header the frontend sends with every security API call (CSRF guard for the cookie). */
const REQUEST_HEADER = 'x-aura-request';
const UNLOCK_TTL_MS = 12 * 60 * 60 * 1000; // a view unlock outlives it; pinRelock re-locks anyway

/**
 * A short fingerprint of a view's current PIN, carried in its unlock grant. A new
 * code (or salt) changes it, so a grant for the old PIN stops reading the content.
 * Derived from the scrypt hash, never the hash itself — the token body is readable
 * by the client.
 */
function pinFingerprint(sec) {
    return crypto
        .createHash('sha256')
        .update(`${sec.salt || ''}:${sec.hash || ''}`)
        .digest('base64url')
        .slice(0, 16);
}

/** Request header that carries an Aura token (admin session, view unlock grant). */
const TOKEN_HEADER = 'x-aura-token';

/**
 * The Aura tokens a request presents, most specific first: the X-Aura-Token
 * header the frontend sends, then a Bearer token (older frontends, own scripts
 * against the standalone port). The frontend no longer uses `Authorization`:
 * behind the web extension with authentication on, the web adapter reads that
 * header itself — Basic credentials, its own OAuth/OIDC tokens — and answers any
 * Bearer token it did not issue with 401 before the request reaches Aura (#1082).
 */
function presentedTokens(req) {
    const out = [];
    const own = req && req.headers ? req.headers[TOKEN_HEADER] : undefined;
    if (typeof own === 'string' && own.trim()) {
        out.push(own.trim());
    }
    const h = (req && req.headers && req.headers['authorization']) || '';
    const m = /^Bearer\s+(.+)$/i.exec(String(h));
    if (m) {
        out.push(m[1].trim());
    }
    return out;
}

/** Value of cookie `name` in a request, or null. */
function readCookie(req, name) {
    const raw = (req && req.headers && req.headers.cookie) || '';
    for (const part of String(raw).split(';')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return null;
}

/** Did the request come over TLS (directly or as the web extension / a reverse proxy says)? */
function isSecureRequest(req) {
    if (req.socket && /** @type {any} */ (req.socket).encrypted) return true;
    const p = req.headers && req.headers['x-forwarded-proto'];
    return String(Array.isArray(p) ? p[0] : p || '')
        .toLowerCase()
        .startsWith('https');
}

/** Viewer without a login: sees only what has no rule (#1091). */
const ANONYMOUS = Object.freeze({ user: null, groups: [], all: false, stateWrite: false });

/**
 * The per-user settings an admin may store (#1091), cleaned: keys `user:<name>` /
 * `group:<id>`, values `{ startLayout?, readOnly? }`. Anything else is dropped.
 */
function cleanAccessSettings(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [k, v] of Object.entries(raw)) {
        if (!/^(user|group):[^\s]{1,100}$/.test(k) || !v || typeof v !== 'object') continue;
        const e = {};
        if (typeof v.startLayout === 'string' && v.startLayout.trim())
            e.startLayout = v.startLayout.trim().slice(0, 200);
        if (v.readOnly === true) e.readOnly = true;
        if (Object.keys(e).length) out[k] = e;
    }
    return out;
}

/**
 * What the frontend needs to know about its viewer: who it is, whether it may
 * switch anything and which layout it starts on. Read-only is the ACL of the
 * user's groups (no group with state write) or the switch in Aura; the start
 * layout the user's own setting, else that of the first of their groups that has
 * one.
 */
function viewerInfo(viewer, settings) {
    const s = settings || {};
    const own = (viewer.user && s[`user:${viewer.user}`]) || {};
    const groupSettings = (viewer.groups || []).map((g) => s[`group:${g}`]).filter(Boolean);
    const startLayout = own.startLayout || (groupSettings.find((g) => g.startLayout) || {}).startLayout || null;
    const readOnly =
        !!viewer.user &&
        !viewer.all &&
        (!viewer.stateWrite || own.readOnly === true || groupSettings.some((g) => g.readOnly === true));
    return {
        user: viewer.user || null,
        groups: viewer.groups || [],
        all: !!viewer.all,
        readOnly,
        startLayout,
    };
}

function createSecurityApi({
    vault,
    log,
    restoreView,
    onCodesChanged,
    widgetCodeUsers,
    viewerOf,
    principals,
    onAccessModeChanged,
    webLogin,
    clientOwner,
    cookieName = 'aura_admin',
}) {
    /** Cookie of a trusted device (#1100): long-lived, unlike the admin session next to it. */
    const trustCookieName = `${cookieName}_trust`;
    const noop = () => {};
    const logger = log || { info: noop, warn: noop, error: noop };
    // Per-bucket failed-attempt counters for the online brute-force lockout.
    const attempts = new Map();

    function rateLimit(bucket) {
        const rec = attempts.get(bucket);
        if (rec && rec.until > Date.now()) {
            return { blocked: true, retryAfter: Math.ceil((rec.until - Date.now()) / 1000) };
        }
        return { blocked: false, retryAfter: 0 };
    }

    /** Failed-attempt bucket of a named PIN — shared by /pin/unlock and /pin/verify. */
    function codeBucket(codeId) {
        return `code:${codeId}`;
    }

    function recordAttempt(bucket, ok) {
        if (ok) {
            attempts.delete(bucket);
            return;
        }
        const rec = attempts.get(bucket) || { count: 0, until: 0 };
        rec.count++;
        if (rec.count >= 5) {
            // 5 free tries, then 5s → 15s → 60s → 300s (capped). A 4-digit PIN takes
            // days to walk under this — the online defence the short code lacks.
            const steps = [5, 15, 60, 300];
            rec.until = Date.now() + steps[Math.min(rec.count - 5, steps.length - 1)] * 1000;
        }
        attempts.set(bucket, rec);
    }

    function readJsonBody(req, maxBytes = 512 * 1024) {
        return new Promise((resolve) => {
            let size = 0;
            const chunks = [];
            req.on('data', (c) => {
                size += c.length;
                if (size > maxBytes) {
                    req.destroy();
                    resolve({});
                    return;
                }
                chunks.push(c);
            });
            req.on('end', () => {
                if (!chunks.length) return resolve({});
                try {
                    resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
                } catch {
                    resolve({});
                }
            });
            req.on('error', () => resolve({}));
        });
    }

    /**
     * The admin payload of the first presented token that verifies — the
     * X-Aura-Token header, a Bearer token, or the session cookie when the request
     * carries the X-Aura-Request header — else `null`. Each candidate is checked
     * on its own: behind the web extension `Authorization` belongs to the web
     * adapter (Basic, its OAuth/OIDC token), and a foreign value there must not
     * shadow a valid Aura token or cookie (#1082).
     */
    function adminPayload(req, data) {
        const candidates = presentedTokens(req);
        if (req.headers && req.headers[REQUEST_HEADER]) {
            candidates.push(readCookie(req, cookieName));
        }
        // "ioBroker users only" (#1091): a session opened with the admin PIN no
        // longer counts, also one from before the switch.
        const usersOnly = accessModeOf(data) === 'iobroker';
        for (const token of candidates) {
            const payload = token ? verifyToken(token, data.serverSecret) : null;
            if (payload && payload.role === 'admin' && (!usersOnly || payload.via === 'iobroker')) {
                return payload;
            }
        }
        return null;
    }

    /** The ioBroker login of this request (web extension), never the Aura admin session. */
    async function loginOf(req) {
        if (!viewerOf) return ANONYMOUS;
        try {
            return (await viewerOf(req)) || ANONYMOUS;
        } catch {
            return ANONYMOUS;
        }
    }

    /**
     * Set-Cookie for an admin session (`maxAgeMs` 0 = delete). Path `/`: the
     * cookie must also reach Aura behind a reverse proxy sub-path, and the proxy
     * never hands it on to a target (lib/proxyJar.js).
     */
    function sessionCookie(req, token, maxAgeMs, name = cookieName) {
        const secure = isSecureRequest(req) ? '; Secure' : '';
        return `${name}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure}`;
    }

    /** A fresh admin session: token + expiry for the answer, cookie for the browser. */
    function newSession(req, data, extra = {}, via = 'pin') {
        const token = signToken({ role: 'admin', via }, data.serverSecret, ADMIN_TTL_MS);
        return {
            body: { ...extra, token, exp: Date.now() + ADMIN_TTL_MS },
            headers: { 'Set-Cookie': sessionCookie(req, token, ADMIN_TTL_MS) },
        };
    }

    function adminAuthed(req, data) {
        return !!adminPayload(req, data);
    }

    /**
     * The viewer of a frontend request (#1091): its ioBroker login, and the rules
     * apply to administrators too - neither the group administrator nor an Aura
     * admin session lifts them in the frontend (the editor reads the vault). In
     * "PIN only" the rules do not apply at all.
     */
    async function frontViewer(req, data) {
        const v = await loginOf(req);
        return accessModeOf(data) === 'pin' ? { ...v, all: true, stateWrite: true } : { ...v, all: false };
    }

    /** The trusted device behind this request, or null. Same CSRF guard as the session cookie. */
    function trustedDevice(req, data) {
        if (!req.headers || !req.headers[REQUEST_HEADER]) return null;
        return deviceOf(data, readCookie(req, trustCookieName));
    }

    /**
     * The named PINs this request is not asked for (#1100): its device or its
     * ioBroker login is on their list. "PIN only" knows no users, only devices.
     */
    async function exemptFor(req, data) {
        const login = accessModeOf(data) === 'pin' ? null : await loginOf(req);
        return exemptCodes(data, trustedDevice(req, data), login);
    }

    /**
     * The connected device (`clients.<id>`) this browser is, or '': named in
     * `X-Aura-Client: <id>.<token>`, and the token must be the one that owns the id.
     * That keeps a `?client=` link or a twin tablet from collecting the trust meant
     * for another device. Both are readable states, so this is no login: it only
     * decides who collects a trust an administrator has just given, once.
     */
    async function clientOf(req) {
        const raw = req.headers && req.headers[REQUEST_HEADER] ? String(req.headers['x-aura-client'] || '') : '';
        const dot = raw.indexOf('.');
        const id = cleanClient(raw.slice(0, Math.max(dot, 0)));
        const token = raw.slice(dot + 1);
        if (!id || !token || !clientOwner) return '';
        try {
            return (await clientOwner(id)) === token ? id : '';
        } catch {
            return '';
        }
    }

    /** Hand a waiting device its cookie (#1100). Returns the headers, or null when nothing waits. */
    function claimTrust(req, client) {
        const fresh = vault.load();
        const got = claimDevice(fresh, client, trustedDevice(req, fresh));
        if (!got) return null;
        // Not silent: other tabs of that browser asked without the cookie just now.
        vault.save(fresh);
        logger.info(`aura: device "${fresh.trustedDevices[got.id].name}" is trusted now`);
        const headers = got.cookie
            ? { 'Set-Cookie': sessionCookie(req, got.cookie, TRUST_TTL_MS, trustCookieName) }
            : {};
        return { id: got.id, headers };
    }

    /**
     * Note the visit of a trusted device, at most once a day, and renew its cookie.
     * Read and written in one go: `data` of the request may be stale by now.
     */
    function touchDevice(req, id) {
        const fresh = vault.load();
        const d = (fresh.trustedDevices || {})[id];
        if (!d || Date.now() - (d.lastSeen || 0) < SEEN_STEP_MS) return {};
        d.lastSeen = Date.now();
        vault.save(fresh, { silent: true });
        return { 'Set-Cookie': sessionCookie(req, readCookie(req, trustCookieName), TRUST_TTL_MS, trustCookieName) };
    }

    async function handle(req, res, parsedUrl) {
        const send = (code, obj, headers = {}) => {
            if (!res.headersSent) {
                res.writeHead(code, {
                    'Content-Type': 'application/json; charset=utf-8',
                    'Cache-Control': 'no-store',
                    ...headers,
                });
            }
            res.end(JSON.stringify(obj));
        };
        const sendSession = (/** @type {{body: object, headers: object}} */ s) => send(200, s.body, s.headers);

        const route = parsedUrl.pathname.slice('/api/aura/'.length).replace(/\/+$/, '');
        const method = req.method || 'GET';
        const data = vault.load();

        // GET /admin/status — is an admin password set yet? (drives first-run setup)
        if (route === 'admin/status' && method === 'GET') {
            const mode = accessModeOf(data);
            const login = mode === 'pin' ? ANONYMOUS : await loginOf(req);
            return send(200, {
                configured: !!(data.admin && data.admin.hash),
                mode,
                // Which ways into the backend this mode offers, and whether the
                // ioBroker login of this request is one (group administrator).
                passwordLogin: mode !== 'iobroker',
                iobrokerLogin: mode !== 'pin',
                iobrokerUser: login.user || null,
                iobrokerAdmin: !!(login.user && login.all),
            });
        }

        // POST /admin/setup {password} — first run only, before any password exists.
        if (route === 'admin/setup' && method === 'POST') {
            if (accessModeOf(data) === 'iobroker') return send(403, { error: 'password login disabled' });
            if (data.admin && data.admin.hash) return send(409, { error: 'already configured' });
            const body = await readJsonBody(req);
            const password = String((body && body.password) || '');
            if (password.length < 4) return send(400, { error: 'password too short' });
            data.admin = hashSecret(password);
            vault.save(data);
            logger.info('aura: admin password configured (first run)');
            return sendSession(newSession(req, data));
        }

        // POST /admin/login {password}
        if (route === 'admin/login' && method === 'POST') {
            if (accessModeOf(data) === 'iobroker') return send(403, { error: 'password login disabled' });
            const rl = rateLimit('admin:login');
            if (rl.blocked) return send(429, { error: 'too many attempts', retryAfter: rl.retryAfter });
            const body = await readJsonBody(req);
            const password = String((body && body.password) || '');
            if (!data.admin || !data.admin.hash || !verifySecret(password, data.admin.salt, data.admin.hash)) {
                recordAttempt('admin:login', false);
                return send(401, { error: 'invalid password' });
            }
            recordAttempt('admin:login', true);
            return sendSession(newSession(req, data));
        }

        // POST /admin/login-iobroker — the backend through the ioBroker login of this
        // request (#1091): a member of the group administrator, behind the web
        // instance with authentication. Not in "PIN only".
        if (route === 'admin/login-iobroker' && method === 'POST') {
            if (accessModeOf(data) === 'pin') return send(403, { error: 'iobroker login disabled' });
            const login = await loginOf(req);
            if (!login.user) return send(401, { error: 'no iobroker login' });
            if (!login.all) return send(403, { error: 'not an administrator' });
            logger.info(`aura: admin area opened by ioBroker user "${login.user}"`);
            return sendSession(newSession(req, data, { user: login.user }, 'iobroker'));
        }

        // POST /admin/logout — drop the session cookie. The token itself stays
        // valid until it expires (it is stateless); the frontend forgets it.
        if (route === 'admin/logout' && method === 'POST') {
            return send(200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
        }

        // GET /admin/session — Bearer admin. Is this session still valid?
        //
        // The frontend keeps the token in localStorage, so it survives long past the
        // 8 h the server honours it. Without this probe an expired session still
        // looked logged in and every admin call failed with a misleading message
        // (“wrong PIN” on the password change, #632); the editor asks on mount and
        // when the tab comes back, and bounces to the login page on a 401.
        if (route === 'admin/session' && method === 'GET') {
            const payload = adminPayload(req, data);
            if (!payload) return send(401, { error: 'unauthorized' });
            return send(200, { ok: true, exp: payload.exp });
        }

        // POST /admin/change {newPassword} — Bearer admin.
        if (route === 'admin/change' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            const newPassword = String((body && body.newPassword) || '');
            if (newPassword.length < 4) return send(400, { error: 'password too short' });
            data.admin = hashSecret(newPassword);
            vault.save(data);
            // A fresh token with the change: whoever just set the password should not
            // be thrown out minutes later because the old session was nearly up.
            return sendSession(newSession(req, data, { ok: true }));
        }

        // GET /vault — Bearer admin. Protected content + metadata for the editor.
        // Never returns a PIN (only a scrypt hash is stored); the editor keeps an
        // unchanged PIN with the KEEP sentinel instead.
        if (route === 'vault' && method === 'GET') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const out = {};
            for (const [key, s] of Object.entries(data.sections || {})) {
                out[key] = {
                    scope: s.scope,
                    name: s.name,
                    pinRelock: s.pinRelock,
                    // Whether this view is released for MCP editing, so the editor
                    // can draw the switch in the state it is really in.
                    mcpWrite: s.mcpWrite === true,
                    // The named PIN this view uses — no secret, only its id.
                    code: s.code,
                    content: s.content,
                };
            }
            // Restricted views (#1091): the editor fills their stubs from here.
            const access = {};
            for (const [key, e] of Object.entries(data.access || {})) {
                if (e && e.node) access[key] = { scope: e.scope, node: e.node };
            }
            return send(200, { sections: out, access });
        }

        // GET /access/me — public. Who this viewer is for Aura, read-only and the
        // start layout (#1091).
        if (route === 'access/me' && method === 'GET') {
            const mode = accessModeOf(data);
            // The ioBroker login: an administrator is never read-only, but sees the
            // frontend like everybody else (frontViewer). "PIN only": nothing per user.
            const login = await loginOf(req);
            const info = mode === 'pin' ? viewerInfo({ ...login, all: true }, {}) : viewerInfo(login, data.accessUsers);
            const client = await clientOf(req);
            const claimed = client ? claimTrust(req, client) : null;
            const now = vault.load();
            const device = claimed ? claimed.id : trustedDevice(req, now);
            // Trusted on the device itself: note which connected device that is.
            if (device && client && !now.trustedDevices[device].client) {
                now.trustedDevices[device].client = client;
                vault.save(now, { silent: true });
            }
            return send(
                200,
                {
                    ...info,
                    all: mode === 'pin',
                    mode,
                    // Named PINs this viewer is not asked for (#1100).
                    exempt: exemptCodes(now, device, mode === 'pin' ? null : login),
                },
                claimed ? claimed.headers : device ? touchDevice(req, device) : {},
            );
        }

        // GET /access/content — public. The restricted views this viewer may see,
        // `{ [key]: node }`; everything else stays here.
        if (route === 'access/content' && method === 'GET') {
            const viewer = await frontViewer(req, data);
            return send(200, { entries: viewContent(data.access || {}, viewer, { showLocked: showLockedOf(data) }) });
        }

        // GET /access/admin — Bearer admin. ioBroker's users and groups, the stored
        // per-user settings and the rule of every restricted view, for the
        // „Zugriffsschutz“ page.
        if (route === 'access/admin' && method === 'GET') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            let list = { users: [], groups: [] };
            try {
                if (principals) list = await principals();
            } catch {
                /* ioBroker unreachable: the page shows an empty list */
            }
            const rules = {};
            for (const [key, e] of Object.entries(data.access || {})) if (e) rules[key] = normRule(e.access);
            const login = await loginOf(req);
            let web = null;
            try {
                if (webLogin) web = await webLogin();
            } catch {
                /* unknown: no hint */
            }
            return send(200, {
                principals: list,
                settings: data.accessUsers || {},
                rules,
                mode: accessModeOf(data),
                showLocked: showLockedOf(data),
                // Who this request is logged in as in ioBroker: "ioBroker users only"
                // can only be chosen by a member of the group administrator.
                login: { user: login.user || null, admin: !!(login.user && login.all) },
                // The web instance of /aura/ and whether it asks for a login: without
                // one every viewer is anonymous and the rules per user hide from all.
                web,
            });
        }

        // POST /access/mode {mode} — Bearer admin. Which protection runs (#1091).
        // "ioBroker users only" refuses the admin PIN from then on: only chosen
        // through an ioBroker login of the group administrator, so whoever switches
        // has just proven the way back in.
        if (route === 'access/mode' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            const mode = body && body.mode;
            if (!ACCESS_MODES.includes(mode)) return send(400, { error: 'unknown mode' });
            if (mode === 'iobroker') {
                const login = await loginOf(req);
                if (!login.user || !login.all) return send(409, { error: 'iobroker admin login required' });
            }
            const before = accessModeOf(data);
            data.accessMode = mode;
            vault.save(data);
            if (before !== mode) {
                logger.info(`aura: access protection switched from "${before}" to "${mode}"`);
                if (onAccessModeChanged) await onAccessModeChanged();
            }
            // A PIN session ends with "ioBroker users only": hand out one of the login.
            if (mode === 'iobroker') {
                return sendSession(newSession(req, data, { ok: true, mode }, 'iobroker'));
            }
            return send(200, { ok: true, mode });
        }

        // POST /access/show-locked {value} — Bearer admin. Draw what a viewer may not
        // see with a padlock and „no permission“ instead of leaving it out (#1091).
        if (route === 'access/show-locked' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            if (!body || typeof body.value !== 'boolean') return send(400, { error: 'value must be true or false' });
            const before = showLockedOf(data);
            if (body.value) data.accessShowLocked = true;
            else delete data.accessShowLocked;
            vault.save(data);
            // The stubs in the state are rebuilt with the new look.
            if (before !== body.value && onAccessModeChanged) await onAccessModeChanged();
            return send(200, { ok: true, showLocked: body.value });
        }

        // POST /access/settings {settings} — Bearer admin. Replace the per-user
        // settings (start layout, read-only). In the vault, not in a state: any
        // socket client could lift its own read-only there.
        if (route === 'access/settings' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            data.accessUsers = cleanAccessSettings(body && body.settings);
            vault.save(data);
            return send(200, { ok: true, settings: data.accessUsers });
        }

        // GET /vault/codes — Bearer admin. The named PINs (name + digit count, never
        // the code) and which view uses which, for the „Zugriffsschutz“ overview.
        if (route === 'vault/codes' && method === 'GET') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const codes = {};
            for (const [id, c] of Object.entries(data.codes || {}))
                codes[id] = { name: c.name, len: c.len, ...(c.exempt ? { exempt: c.exempt } : {}) };
            const views = {};
            for (const [key, s] of Object.entries(data.sections || {})) if (s && s.code) views[key] = s.code;
            const devices = {};
            for (const [id, d] of Object.entries(data.trustedDevices || {}))
                devices[id] = {
                    name: d.name,
                    created: d.created,
                    lastSeen: d.lastSeen,
                    client: d.client,
                    // Picked from the connected devices, has not been back since.
                    pending: d.hash ? undefined : isWaiting(d) ? 'waiting' : 'expired',
                };
            return send(200, { codes, views, devices, thisDevice: trustedDevice(req, data) });
        }

        // POST /vault/codes {id?, name, pin?} — Bearer admin. Create a named PIN, or
        // rename / re-key one. A new code reaches every view that uses it at once;
        // `onCodesChanged` then refreshes the keypad digit counts in the config.
        if (route === 'vault/codes' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            const res = saveCode(data, {
                id: body && body.id ? String(body.id) : undefined,
                name: body && body.name,
                pin: body && body.pin,
            });
            if (res.error) return send(res.error === 'unknown code' ? 404 : 400, res);
            // Who is not asked for it (#1100); left out = unchanged.
            if (body && body.exempt !== undefined) {
                const exempt = cleanExempt(body.exempt, data);
                if (exempt) data.codes[res.id].exempt = exempt;
                else delete data.codes[res.id].exempt;
            }
            vault.save(data);
            // A fresh PIN has no views yet — only a re-keyed one changes digit counts.
            if (body && body.id && body.pin && onCodesChanged) {
                try {
                    await onCodesChanged();
                } catch (e) {
                    logger.warn(`aura: PIN vault — digit counts not refreshed: ${e.message}`);
                }
            }
            const c = data.codes[res.id];
            return send(200, { id: res.id, name: c.name, len: c.len, ...(c.exempt ? { exempt: c.exempt } : {}) });
        }

        // POST /device/trust {name, client?} — admin. Without `client` the browser that
        // asks gets the cookie; an already trusted one keeps its id and exemptions.
        // With `client` that connected device is meant: it gets its own on its next
        // access/me, which the vault change triggers at once when it is online.
        if (route === 'device/trust' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            const own = await clientOf(req);
            const fresh = vault.load();
            if (body && body.client !== undefined) {
                const client = cleanClient(body.client);
                if (!client) return send(400, { error: 'unknown client' });
                const id = inviteDevice(fresh, body.name, client);
                vault.save(fresh);
                return send(200, { id });
            }
            const known = trustedDevice(req, fresh);
            if (known) return send(200, { id: known });
            const { id, cookie } = addDevice(fresh, body && body.name, own);
            vault.save(fresh);
            logger.info(`aura: device "${fresh.trustedDevices[id].name}" is trusted now`);
            return send(200, { id }, { 'Set-Cookie': sessionCookie(req, cookie, TRUST_TTL_MS, trustCookieName) });
        }

        // POST /device/rename {id, name} — admin.
        if (route === 'device/rename' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            const fresh = vault.load();
            const id = String((body && body.id) || '');
            const name = cleanName(body && body.name);
            if (!Object.keys(fresh.trustedDevices || {}).includes(id)) return send(404, { error: 'unknown device' });
            if (!name) return send(400, { error: 'name required' });
            fresh.trustedDevices[id].name = name;
            vault.save(fresh, { silent: true });
            return send(200, { id });
        }

        // POST /device/revoke {id} — admin, from any browser: the cookie out there is
        // worthless from now on, every PIN asks that device again.
        if (route === 'device/revoke' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            const fresh = vault.load();
            const id = String((body && body.id) || '');
            const own = trustedDevice(req, fresh) === id;
            const removed = removeDevice(fresh, id);
            if (removed) {
                vault.save(fresh);
                logger.info(`aura: device ${id} is no longer trusted`);
            }
            return send(200, { id, removed }, own ? { 'Set-Cookie': sessionCookie(req, '', 0, trustCookieName) } : {});
        }

        // POST /vault/codes/delete {id} — Bearer admin. Only an unused PIN may go: a
        // view still pointing at it would silently keep a code nobody can see.
        if (route === 'vault/codes/delete' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            const id = String((body && body.id) || '');
            if (!data.codes || !data.codes[id]) return send(200, { id, removed: false });
            const users = codeUsers(data, id);
            // Widgets checking a code themselves (#1037: alarm with pinCheck "aura") count as users too.
            if (widgetCodeUsers) {
                try {
                    users.push(...((await widgetCodeUsers(id)) || []));
                } catch (e) {
                    logger.warn(`aura: PIN vault — widget users of ${id} not checked: ${e.message}`);
                }
            }
            // A widget can use the same PIN twice (view and controls) — name it once.
            if (users.length) return send(409, { error: 'in use', users: [...new Set(users)] });
            delete data.codes[id];
            vault.save(data);
            return send(200, { id, removed: true });
        }

        // POST /vault/mcp {key, enabled} — Bearer admin. The release the AI server
        // needs to change a protected view („Über MCP bearbeitbar“ in the editor).
        //
        // Admin-only and stored in the vault on purpose: config.dashboard is
        // writable by any connected socket client, so a release kept there would be
        // one that anybody could grant themselves. The PIN is not involved — the
        // point of this switch is that nobody has to type it into a chat.
        if (route === 'vault/mcp' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            const key = String((body && body.key) || '');
            const enabled = !!(body && body.enabled);
            const res = setRelease(vault, key, enabled);
            if (res.error) return send(404, res);
            logger.info(`aura: MCP release for ${key} ${enabled ? 'granted' : 'revoked'}`);
            return send(200, res);
        }

        // POST /vault/remove {key} — Bearer admin. „PIN entfernen“ in the editor:
        // put the view's content back into config.dashboard and forget the entry.
        //
        // Both halves in one step, on purpose. The content exists only here and in
        // the stub's place in the state, so a client that merely dropped the entry
        // would need a save to land the content — and a discarded edit in between
        // would take it with it. The answer carries the payload so the editor can
        // mirror the same result without waiting for the state to come back.
        // Idempotent: a key the vault does not know answers 200 with removed:false.
        if (route === 'vault/remove' && method === 'POST') {
            if (!adminAuthed(req, data)) return send(401, { error: 'unauthorized' });
            const body = await readJsonBody(req);
            const key = String((body && body.key) || '');
            if (!key) return send(400, { error: 'key required' });
            const entry = data.sections && data.sections[key];
            if (!entry) return send(200, { key, removed: false });
            let restored = false;
            if (restoreView) {
                try {
                    restored = await restoreView(key, entry.content);
                } catch (e) {
                    // The state write failed — keep the entry, it is the only copy.
                    logger.warn(`aura: PIN vault — ${key} not released: ${e.message}`);
                    return send(500, { error: 'restore failed' });
                }
            }
            // restoreView may have written the vault itself (a view inside a
            // restricted one, #1091): drop the entry from what is stored now.
            const fresh = vault.load();
            if (fresh.sections) delete fresh.sections[key];
            vault.save(fresh);
            logger.info(`aura: PIN vault — ${key} forgotten (PIN removed in the editor)`);
            return send(200, { key, removed: true, restored, scope: entry.scope, content: entry.content });
        }

        // POST /pin/unlock {key, pin} — verify the code server-side, hand back the
        // protected content and a signed unlock grant. Rate-limited per view.
        if (route === 'pin/unlock' && method === 'POST') {
            // "ioBroker users only": no view PINs - /pin/open instead.
            if (accessModeOf(data) === 'iobroker') return send(403, { error: 'pin disabled' });
            const body = await readJsonBody(req);
            const key = String((body && body.key) || '');
            const pin = String((body && body.pin) || '');
            const sec = (data.sections || {})[key];
            // Counted per named PIN, not per view: every widget with its own view PIN
            // would otherwise hand out five more free tries at the same code.
            const bucket = sec && sec.code ? codeBucket(sec.code) : `unlock:${key}`;
            const rl = rateLimit(bucket);
            if (rl.blocked) return send(429, { error: 'too many attempts', retryAfter: rl.retryAfter });
            // A PIN view inside a restricted one opens only for whom that is visible
            // to (#1091) — its id and the PIN must not be enough. Before the PIN is
            // checked, so the answer says nothing about the code.
            const viewer = await frontViewer(req, data);
            if (sec && !pinKeyAllowed(data.access || {}, key, viewer)) return send(403, { error: 'forbidden' });
            if (!sec || !verifySecret(pin, sec.salt, sec.hash)) {
                recordAttempt(bucket, false);
                return send(401, { error: 'invalid pin' });
            }
            recordAttempt(bucket, true);
            return send(200, {
                key,
                content: filterPinContent(sec.content, viewer, { showLocked: showLockedOf(data) }),
                pinRelock: sec.pinRelock,
                unlockToken: signToken({ key, v: pinFingerprint(sec) }, data.serverSecret, UNLOCK_TTL_MS),
                exp: Date.now() + UNLOCK_TTL_MS,
            });
        }

        // POST /pin/open {key} — "ioBroker users only" (#1091): a view PIN does not
        // apply, the view opens for every logged-in user it is visible to. In the
        // other modes only for a device or user exempt from its PIN (#1100). Same
        // answer as /pin/unlock, so the page keeps the content the same way.
        if (route === 'pin/open' && method === 'POST') {
            const usersOnly = accessModeOf(data) === 'iobroker';
            const body = await readJsonBody(req);
            const key = String((body && body.key) || '');
            const sec = (data.sections || {})[key];
            if (!usersOnly && !(sec && sec.code && (await exemptFor(req, data)).includes(sec.code)))
                return send(403, { error: 'pin required' });
            const viewer = await frontViewer(req, data);
            if (usersOnly && !viewer.user) return send(401, { error: 'no iobroker login' });
            if (!sec) return send(404, { error: 'unknown view' });
            if (!pinKeyAllowed(data.access || {}, key, viewer)) return send(403, { error: 'forbidden' });
            // `x`: opened through an exemption - the grant ends with it (/pin/content).
            const grant = { key, v: pinFingerprint(sec), ...(usersOnly ? {} : { x: true }) };
            return send(200, {
                key,
                content: filterPinContent(sec.content, viewer, { showLocked: showLockedOf(data) }),
                pinRelock: sec.pinRelock,
                unlockToken: signToken(grant, data.serverSecret, UNLOCK_TTL_MS),
                exp: Date.now() + UNLOCK_TTL_MS,
            });
        }

        // GET /pin/codes — public. Digit count of every named PIN, keyed by id and
        // nothing else: the keypad of a PIN-guarded widget control needs the length to
        // submit by itself. Views already expose it as `pinLength` on their stubs.
        if (route === 'pin/codes' && method === 'GET') {
            const codes = {};
            for (const [id, c] of Object.entries(data.codes || {})) codes[id] = { len: c.len };
            return send(200, { codes });
        }

        // POST /pin/verify {code, pin} — is this the code of the named PIN? (#1037)
        // For widgets that guard a command with a vault PIN (alarm, pinCheck "aura"):
        // the answer is a plain yes/no, nothing is unlocked or handed out. Rate-limited
        // per PIN with the same steps as the view unlock.
        if (route === 'pin/verify' && method === 'POST') {
            const body = await readJsonBody(req);
            const code = String((body && body.code) || '');
            const pin = String((body && body.pin) || '');
            const bucket = codeBucket(code);
            const rl = rateLimit(bucket);
            if (rl.blocked) {
                return send(429, { error: 'too many attempts', retryAfter: rl.retryAfter });
            }
            const c = code ? (data.codes || {})[code] : null;
            if (!c) {
                return send(404, { error: 'unknown code' });
            }
            if (!pin || !verifySecret(pin, c.salt, c.hash)) {
                recordAttempt(bucket, false);
                return send(401, { error: 'invalid pin' });
            }
            recordAttempt(bucket, true);
            return send(200, { ok: true });
        }

        // POST /pin/content {key} + unlockToken (X-Aura-Token or Bearer) — the view's CURRENT content
        // for a viewer who already unlocked it. The frontend keeps what /pin/unlock
        // handed out; without this, a change written into the vault (MCP, another
        // editor) only showed after a reload. 401 = no valid grant for this key and
        // PIN (expired, forged, PIN changed); 404 = the vault no longer holds it.
        if (route === 'pin/content' && method === 'POST') {
            const body = await readJsonBody(req);
            const key = String((body && body.key) || '');
            let grant = null;
            for (const t of presentedTokens(req)) {
                const p = verifyToken(t, data.serverSecret);
                if (p && p.key === key) {
                    grant = p;
                    break;
                }
            }
            if (!key || !grant) return send(401, { error: 'unauthorized' });
            const sec = (data.sections || {})[key];
            if (!sec) return send(404, { error: 'unknown view' });
            if (grant.v !== pinFingerprint(sec)) return send(401, { error: 'unauthorized' });
            if (grant.x && accessModeOf(data) !== 'iobroker' && !(await exemptFor(req, data)).includes(sec.code))
                return send(401, { error: 'unauthorized' });
            const viewer = await frontViewer(req, data);
            if (!pinKeyAllowed(data.access || {}, key, viewer)) return send(403, { error: 'forbidden' });
            return send(200, {
                key,
                content: filterPinContent(sec.content, viewer, { showLocked: showLockedOf(data) }),
                pinRelock: sec.pinRelock,
            });
        }

        return send(404, { error: 'unknown endpoint' });
    }

    return { handle, attempts };
}

module.exports = {
    createSecurityApi,
    cleanAccessSettings,
    viewerInfo,
    ADMIN_TTL_MS,
    UNLOCK_TTL_MS,
    REQUEST_HEADER,
    TOKEN_HEADER,
};
