'use strict';

const utils = require('@iobroker/adapter-core');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const SunCalc = require('suncalc');
const { inlineTouchIcon, appManifest, appHead, appName, startRoute } = require('./lib/appManifest');
const { CountdownEngine, COUNTDOWN_STATE_DEFS, countdownAnnouncement } = require('./lib/countdowns');
const auraShared = require('./lib/shared/auraShared');
const { timerEventAnnouncement, timerHasWork } = require('./lib/timerAnnounce');
const { nextDueWrite } = require('./lib/timerNext');
const {
    watchMode,
    isOneWay,
    followOffDelayMs,
    catchUpWindowEnd,
    watchEvent,
    watchStep,
    parseWatch,
    triggerSig,
} = require('./lib/timerWatch');
const { rangeOccurrences, rangeEndAfter } = require('./lib/timerRange');
const { StaggeredWriter, clampDelay } = require('./lib/staggeredWrite');
const { StatusLatchEngine, LATCH_CATEGORIES, STATUS_STATE_DEFS } = require('./lib/statusLatch');
const { WidgetPublishEngine, PUBLISH_STATE_DEFS, collectWidgets } = require('./lib/widgetPublish');
const { PaybackPublishEngine, PAYBACK_STATE_DEFS, TRACKED_STATE_DEF, paybackWanted } = require('./lib/paybackPublish');
/** Record of battery changes kept by the former battery script — imported once (status.battery.history). */
const LEGACY_BATTERY_HISTORY_ID = '0_userdata.0.Batterien.Verlauf';

/** Channel names of aura.<inst>.status.<cat> (Statusübersicht, remembered hints). */
const STATUS_CATEGORY_NAMES = { battery: 'Batteries', unreach: 'Unreachable', alarm: 'Smoke & water alarms' };
const { parseSpecialDays } = require('./lib/specialDays');
const {
    activeException,
    suppressedByException,
    filterPasses: timerFilterPasses,
    eventBaseValue,
    eventValueChoice,
    lastDueWrite,
} = require('./lib/timerException');
const { handleAuthDiscovery, handleMcpRequest } = require('./lib/mcp/httpEndpoint');
const { resolveBothConfigs } = require('./lib/mcp/clientConfig');
const {
    listenAddress,
    isLoopbackOnly,
    loopbackProblems,
    mcpBaseOptions,
    publicBase,
    portHolders,
    usedResourceCheck,
    ownPortNumber,
} = require('./lib/serverBind');
const { syncOwnInstanceObject } = require('./lib/ownInstanceObject');
const { pinControlScale } = require('./lib/controlScaleUpgrade');
const { ipcPath, legacySocketPath, defaultDataRoot, removeStaleSocket, isPipe } = require('./lib/ipcEndpoint');
const { mergeRenderReport, pruneBackups, renderReportEntry } = require('./lib/mcp/auraConfig');
const { generateServerSecret } = require('./lib/security/authCore');
const {
    splitDashboard,
    exposeMarkers,
    buildVaultSections,
    keepStubEntries,
    fillVaultKeptTabs,
    inflateWidgetStubsInViews,
    unredactView,
    restoreView,
    stampPinLengths,
    assignCodes,
    stampPinCodes,
    hasPlaintextPin,
    readStateConfig,
    writeStateConfig,
    VaultFile,
} = require('./lib/security/dashboardVault');
const { createSecurityApi } = require('./lib/security/apiHandler');
const {
    needsAccessSplit,
    splitAccess,
    showLockedOf,
    inflateAccess,
    entryAsConfig,
    ADMIN_GROUP,
    accessModeOf,
} = require('./lib/security/accessSplit');

/**
 * Set on a request that came in over the local socket of the web extension
 * (_startIpcServer). Only there is `X-Aura-User` believed (#1091): the TCP port is
 * open to anyone who can reach it, the local socket only to the web adapter.
 */
const VIA_IPC = Symbol.for('iobroker.aura.viaIpc');
/** Header in which the web extension names the logged-in ioBroker user. */
const USER_HEADER = 'x-aura-user';
const { createIconCache } = require('./lib/iconCache');
const { createAdapterIcons, ioBrokerIconSource } = require('./lib/adapterIcons');
const { createCustomIcons, CUSTOM_ICON_DIR } = require('./lib/customIcons');
const { createConfigGuard, CONFIG_KEYS } = require('./lib/configGuard');
const { runBackendCheck: buildBackendReport, resolveTarget, listBackends } = require('./lib/backendCheck');
const { applyTimeZone, isValidTimeZone, timeZoneOffsetMin, formatOffset } = require('./lib/timeZone');
const { createSceneService, SCENE_COMMANDS } = require('./lib/scenes');
const { createSayitBridge, SAYIT_PREFIX } = require('./lib/sayitBridge');
const { createAnnouncements, writeAnnouncementOutputs } = require('./lib/announcements');
const { createMediaLibrary, parseRange } = require('./lib/mediaLibrary');
const { createFeedProxy } = require('./lib/feedProxy');
const { isBlockedHost, guardedLookup, isCrossSite } = require('./lib/proxyGuard');
const { createProxyJar, readCookie, foreignCookies, targetOrigin } = require('./lib/proxyJar');
const { createMovedHandler, isSocketUpgrade, receiverPage } = require('./lib/portRedirect');
const { webInstanceNote } = require('./lib/webInstanceNote');
const { buildVisuAppCode } = require('./lib/visuApp');
const { createTtsProxy } = require('./lib/ttsProxy');
const { speechBaseFor } = require('./lib/speechBase');
const { createStatusDiscovery } = require('./lib/statusDiscovery');
const { createStateUsages } = require('./lib/stateUsages');
const { createAutomationRegistry } = require('./lib/automationRegistry');
const {
    globalPauseExpired,
    nextWithPause,
    parseSkip,
    pauseEnd,
    skipMatches,
    skipStale,
    toTs,
} = require('./lib/timerPause');
const { adapterTimers } = require('./lib/timers');
const { createAutoListSync } = require('./lib/autoListSync');
const { compareVersions, usableRepoNames, bestRepoVersion, computeAdapterUpdates } = require('./lib/adapterUpdates');
const { repoWebComponents } = require('./lib/repoWebComponents');
const { readRepositories } = require('./lib/repoContent');
const { HELP, COMMANDS } = require('./lib/help');

// ── Calendar fetch helper ────────────────────────────────────────────────────

const FETCH_TIMEOUT_MS = 15000;

function fetchUrl(url, _depth = 0) {
    if (_depth > 5) return Promise.reject(new Error('Too many redirects'));
    return new Promise((resolve, reject) => {
        let settled = false;
        const done = (fn, val) => {
            if (!settled) {
                settled = true;
                fn(val);
            }
        };

        const target = new URL(url);
        const lib = target.protocol === 'https:' ? https : http;
        const options = {
            hostname: target.hostname,
            port: target.port || (target.protocol === 'https:' ? 443 : 80),
            path: target.pathname + target.search,
            method: 'GET',
            timeout: FETCH_TIMEOUT_MS,
            headers: {
                'User-Agent': 'Mozilla/5.0 (ioBroker-Aura)',
                Accept: 'text/calendar, */*',
            },
        };
        const req = lib.request(options, (res) => {
            if ((res.statusCode === 301 || res.statusCode === 302) && res.headers.location) {
                fetchUrl(res.headers.location, _depth + 1)
                    .then((v) => done(resolve, v))
                    .catch((e) => done(reject, e));
                return;
            }
            let data = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => (data += chunk));
            res.on('end', () => done(resolve, data));
        });
        req.on('timeout', () => {
            req.destroy();
            done(reject, new Error(`Timeout after ${FETCH_TIMEOUT_MS}ms: ${url}`));
        });
        req.on('error', (e) => done(reject, e));
        req.end();
    });
}

// ── Message system (issue #429) ──────────────────────────────────────────────
// A "message" is an info/warning/error notice that scripts push into Aura by
// writing JSON (or plain text) to one of the `messages.send` datapoints. The
// adapter is the single place where a payload is parsed, defaulted and archived;
// the frontend only ever consumes finished entries from `messages.history` /
// `messages.lastMessage`, so there is no second rule set to keep in sync.

/**
 * Normalise a client id before it becomes an object-id segment. Ids used to be
 * pure hex fingerprints; since #620 a user can pin a speaking one ("kitchen-tablet"),
 * so dots (which would nest the tree), whitespace and exotic characters have to go.
 * Mirrors sanitizeClientId() in src-vis/store/connectionStore.ts — keep both in sync.
 */
const RESERVED_CLIENT_IDS = ['register', 'resolution', 'deleterequest'];

function sanitizeClientId(raw) {
    const clean = String(raw == null ? '' : raw)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
    // The relay states live directly under clients.*, so those names cannot be clients.
    return RESERVED_CLIENT_IDS.includes(clean) ? '' : clean;
}

/**
 * Fallback object name for a client that registered without one. A generated
 * fingerprint (16 hex chars) is shortened to its first 8 — the label the whole UI
 * uses for it — but a pinned speaking id is kept whole: cutting "wohnzimmer-tablet"
 * down to "wohnzimm" only looked like a bug in the object tree (#624).
 */
function defaultClientName(cId) {
    return /^[0-9a-f]{16}$/.test(cId) ? cId.slice(0, 8) : cId;
}

/**
 * Idle-return control (issue #638).
 *
 * `snoozeMinutes` pauses the frontend's auto-return for that many minutes and is
 * counted down by the adapter, so a pause always ends on its own — a wall tablet
 * that was "just paused for a moment" can never be stuck off its default tab for
 * days. `delay` overrides the dashboard setting for one device: -1 keeps the
 * configured behaviour, 0 switches auto-return off, anything above is seconds.
 */
const IDLE_SNOOZE_MAX_MIN = 1440;
const IDLE_DELAY_MAX_SEC = 86400;
/**
 * A client counts as switched on while its heartbeat (info.lastSeen, written every
 * minute by the frontend) is younger than this. Leaves room for browsers that
 * throttle timers in background tabs to once a minute (#868).
 */
const IDLE_CLIENT_ONLINE_MS = 3 * 60 * 1000;

/**
 * popup.close (global and per client, #861): true closes every open popup; the client resets it.
 *
 * @type {ioBroker.SettableStateObject}
 */
const POPUP_CLOSE_OBJ = {
    type: 'state',
    common: {
        name: 'Close all open popups (true; reset by the client)',
        type: 'boolean',
        role: 'button',
        read: false,
        write: true,
        def: false,
    },
    native: {},
};

function clampIdleSnooze(val) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(IDLE_SNOOZE_MAX_MIN, n);
}

function clampIdleDelay(val) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n) || n < 0) return -1;
    return Math.min(IDLE_DELAY_MAX_SEC, n);
}

const MESSAGE_SEVERITIES = ['info', 'success', 'warning', 'error'];

const MESSAGE_POSITIONS = [
    'top-left',
    'top-center',
    'top-right',
    'center-left',
    'center',
    'center-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
];

/** What `clients.<id>.speech.lastResult` can say (#834); mirrors SPEECH_RESULTS in src-vis/utils/speech.ts. */
const SPEECH_RESULT_STATES = {
    played: 'played',
    blocked: 'blocked (autoplay, waiting for a tap)',
    muted: 'muted',
    skipped: 'skipped (display off or queue full)',
    interrupted: 'interrupted',
    unsupported: 'unsupported (no voice in this browser, online voice off)',
    error: 'error',
};

/** Auto-close default per severity, in seconds. 0 = stays until dismissed. */
const MESSAGE_DEFAULT_DURATION = { info: 8, success: 8, warning: 15, error: 0 };
const MESSAGE_DEFAULT_POSITION = 'top-right';

const MESSAGE_HISTORY_SIZE_DEFAULT = 100;
const MESSAGE_HISTORY_SIZE_MAX = 1000;
const MESSAGE_RETENTION_DAYS_DEFAULT = 30;

// Hard caps: a runaway script must not be able to blow up the history datapoint.
const MESSAGE_STR_MAX = 4000;
// Titles render as sanitised HTML too, so markup eats into the budget.
const MESSAGE_TITLE_MAX = 1000;
const MESSAGE_ID_MAX = 128;
const MESSAGE_ACTIONS_MAX = 6;
const MESSAGE_TARGET_CLIENTS_MAX = 50;
// CSS colour strings; a cap is enough, React puts them in a style object where a
// value can only ever be a value.
const MESSAGE_COLOR_MAX = 64;

const MESSAGE_APPEARANCES = ['bar', 'filled', 'outline', 'plain'];
const MESSAGE_ALIGNS = ['left', 'center', 'right'];
/** How the card prints `ts` when the timestamp is switched on. */
const MESSAGE_TIME_FORMATS = ['time', 'datetime'];
const MESSAGE_DEFAULT_TIME_FORMAT = 'time';

// ── Update check (issue #617) ────────────────────────────────────────────────
// The repository object that the admin already keeps up to date is the only
// source: no HTTP request of our own, and it automatically honours whichever
// repo (stable/beta) the user has activated.
/** Delay after startup before the first check — the repo object may still be loading. */
const UPDATE_CHECK_DELAY_MS = 30_000;
/**
 * How often the repo object is re-read afterwards. Hourly: it costs two object
 * reads against the local objects DB, and the admin refreshes the repository on
 * its own schedule — checking more often than that only shortens the gap between
 * a new release appearing there and the notice going out.
 */
const UPDATE_CHECK_INTERVAL_MS = 3600_000;
/** Message ids carry the version so a fresh release is a new entry, not a silent replace. */
const UPDATE_MESSAGE_ID_PREFIX = 'aura-update-';

// parseVersion / compareVersions live in lib/adapterUpdates.js (shared with the
// adapter-status update list, issue #962).

/** ioBroker object ids allow a restricted charset — layout slugs are free user text. */
function sanitizeIdSegment(raw) {
    return String(raw || '')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 64);
}

// ── Proxy helpers ────────────────────────────────────────────────────────────

const STRIP_HEADERS = new Set([
    'x-frame-options',
    'content-security-policy',
    'x-content-type-options',
    'x-xss-protection',
    'cross-origin-resource-policy',
    'cross-origin-embedder-policy',
    'cross-origin-opener-policy',
]);

const PROXY_TIMEOUT_MS = 15_000;

/**
 * What a proxied document may still do once it runs in an opaque origin behind
 * the web extension (#997). Missing on purpose: `allow-same-origin` (the whole
 * point — no access to the shared origin's cookies, storage and web session) and
 * `allow-top-navigation` (a page must not navigate the dashboard away).
 */
const PROXY_SANDBOX_CSP =
    'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals ' +
    'allow-downloads allow-pointer-lock allow-presentation allow-orientation-lock';

/** Browser cookie naming this browser's server-side proxy jar (lib/proxyJar.js). */
const PROXY_JAR_COOKIE = 'aura_pj';

/**
 * Path form of a proxy URL behind the web extension (#1047):
 * `<base>proxy/<origin, base64url>/<key>/<target path>?<target query>`.
 *
 * WebKit lets an opaque-origin (sandboxed) document change only the query and
 * fragment of its URL with `history.pushState/replaceState`, never the path. So
 * the `?url=` page cannot move itself to `/` there, a single-page app routes on
 * `/aura/proxy` (Angular: "/404"), and URLs built from `document.baseURI` land
 * inside the `url=` parameter. Under the path form the document's path IS the
 * target's path below a fixed root, `<base href>` maps onto that root, and
 * relative URLs resolve like on the target itself.
 */
const PROXY_PATH_RE = /^\/proxy\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22})(\/[^?#]*)?$/;

/**
 * @param {string} origin `http(s)://host[:port]`
 * @returns {string} the origin segment of a path-form proxy URL
 */
function encodeProxyOrigin(origin) {
    return Buffer.from(origin, 'utf8').toString('base64url');
}

/**
 * @param {string} seg the origin segment of a path-form proxy URL
 * @returns {string|null} the http(s) origin, or null for anything else
 */
function decodeProxyOrigin(seg) {
    try {
        const o = Buffer.from(seg, 'base64url').toString('utf8');
        const u = new URL(o);
        return (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === o ? o : null;
    } catch {
        return null;
    }
}

/**
 * Responses a browser renders as plain media, never as a document that runs
 * script — those keep working unsandboxed (the sound switch reaches into the
 * media document of a proxied video link).
 */
function isInertMedia(contentType) {
    const ct = String(contentType || '').toLowerCase();
    return /^(image\/(?!svg)|video\/|audio\/|font\/)/.test(ct);
}

/**
 * The path prefix a request came in under: `/aura/` when the web adapter
 * extension (lib/webExtension.js) forwarded it, `/` on Aura's own port. The
 * extension strips the prefix from the URL and names it in `X-Aura-Base`; every
 * URL Aura writes into a response (index.html, proxied pages, redirects) has to
 * carry it again, or the browser asks the web adapter's root for it.
 *
 * Only the shape is checked — the header changes nothing but the paths written
 * back to the same client, so a forged one only breaks that client's own page.
 *
 * @param {import('node:http').IncomingMessage} req the request
 * @returns {string} `/` or `/<segment>/…/`
 */
function requestBase(req) {
    const raw = req && req.headers ? req.headers['x-aura-base'] : undefined;
    const v = Array.isArray(raw) ? raw[0] : raw;
    return typeof v === 'string' && /^\/(?:[A-Za-z0-9._-]+\/)*$/.test(v) ? v : '/';
}

/**
 * Stand-ins for what a sandboxed (opaque-origin) page cannot use, injected ahead
 * of the page's own scripts behind the web extension (#997):
 *
 *  - `localStorage` / `sessionStorage` throw a SecurityError there, and most
 *    single-page apps die on the first access. They get an in-memory Storage
 *    (gone on reload — the page's own state, never the shared origin's).
 *  - `document.cookie` throws as well. It reads the target's script-visible
 *    cookies from the server-side jar and keeps what the page writes in memory;
 *    the requests themselves carry the jar's cookies (lib/proxyJar.js).
 *  - Aura's sound switch cannot reach into an opaque frame, so the page answers
 *    `{auraMute: bool|null}` messages from its parent (null = only report) and reports
 *    `{auraMuteState: bool|null}` back (src-vis/hooks/useIframeMute.ts).
 *
 * @param {string} cookies initial `document.cookie` value
 */
function sandboxShim(cookies) {
    const initial = JSON.stringify(cookies || '').replace(/</g, '\\u003c');
    return (
        `<script>(function(){` +
        `function mk(){var d=Object.create(null);return{` +
        `getItem:function(k){k=String(k);return k in d?d[k]:null},` +
        `setItem:function(k,v){d[String(k)]=String(v)},` +
        `removeItem:function(k){delete d[String(k)]},` +
        `clear:function(){d=Object.create(null)},` +
        `key:function(i){var k=Object.keys(d)[i];return k===undefined?null:k},` +
        `get length(){return Object.keys(d).length}}}` +
        `['localStorage','sessionStorage'].forEach(function(n){` +
        `try{window[n].length;}catch(e){try{Object.defineProperty(window,n,{value:mk(),configurable:true});}catch(x){}}` +
        `});` +
        `try{document.cookie;}catch(e){` +
        `var jar={};String(${initial}).split(';').forEach(function(p){var i=p.indexOf('=');if(i>0)jar[p.slice(0,i).trim()]=p.slice(i+1).trim();});` +
        `try{Object.defineProperty(document,'cookie',{configurable:true,` +
        `get:function(){return Object.keys(jar).map(function(k){return k+'='+jar[k]}).join('; ')},` +
        `set:function(v){v=String(v);var f=v.split(';')[0],i=f.indexOf('=');if(i<=0)return;var k=f.slice(0,i).trim();` +
        `if(/;\\s*max-age=(-|0(;|$))/i.test(v))delete jar[k];else jar[k]=f.slice(i+1).trim();}});}catch(x){}` +
        `}` +
        `var want=null;` +
        `function media(){return document.querySelectorAll('video,audio')}` +
        `function report(){var m=media()[0];try{parent.postMessage({auraMuteState:m?m.muted:null},'*');}catch(e){}}` +
        `function apply(){if(want===null)return;media().forEach(function(m){if(m.muted!==want)m.muted=want;});}` +
        `addEventListener('message',function(e){var d=e.data;if(e.source!==parent||!d||typeof d!=='object'||!('auraMute' in d))return;if(typeof d.auraMute==='boolean'){want=d.auraMute;apply();}report();});` +
        `['loadstart','play'].forEach(function(t){document.addEventListener(t,function(e){var m=e.target;if(want!==null&&m&&typeof m.muted==='boolean')m.muted=want;report();},true);});` +
        `document.addEventListener('volumechange',report,true);` +
        `addEventListener('DOMContentLoaded',report);` +
        `})();</script>`
    );
}

/**
 * Rewrite a proxied HTML page so its links, resources and requests go through
 * `/proxy` again.
 *
 * @param {string} html the page
 * @param {string} baseUrl the URL it came from
 * @param {string} [base] Aura's path prefix (`/` or `/aura/`)
 * @param {{sign?: (absUrl: string) => string, sandbox?: {cookies: string} | null, pathRoot?: string, pathForm?: boolean}} [opts]
 *   `sign` returns the `&t=…` capability key for a target URL (lib/proxyJar.js);
 *   `sandbox` is set when the page is served with `CSP: sandbox` behind the web
 *   extension — it then gets stand-ins for the storage the opaque origin lacks.
 *   `pathRoot` is the root of the path-form URLs for this target (PROXY_PATH_RE),
 *   `pathForm` whether the page was requested in that form: its own-origin URLs
 *   then stay in the path form and its `<base href>` is mapped instead of dropped.
 *   A `?url=` page with a `pathRoot` moves to the path form where the browser
 *   refuses to move it to `/` (WebKit in the sandbox, #1047).
 */
function rewriteHtml(html, baseUrl, base = '/', opts = {}) {
    const proxyPath = `${base}proxy`;
    const proxyWsPath = `${base}proxyws`;
    const sign = opts.sign || (() => '');
    const targetOrigin = new URL(baseUrl).origin;
    const pathRoot = opts.pathRoot || '';
    const pathForm = !!(opts.pathForm && pathRoot);
    function toProxy(url) {
        if (!url) return url;
        const trimmed = url.trim();
        if (/^(data:|javascript:|blob:|mailto:|tel:|#)/.test(trimmed)) return url;
        try {
            const u = new URL(trimmed, baseUrl);
            if (pathForm && u.origin === targetOrigin) return `${pathRoot}${u.pathname}${u.search}${u.hash}`;
            const abs = u.toString();
            return `${proxyPath}?url=${encodeURIComponent(abs)}${sign(abs)}`;
        } catch {
            return url;
        }
    }

    /** `<base>`: dropped, except a same-origin one in the path form (its href is mapped below). */
    function keepBase(tag) {
        if (!pathForm) return '';
        const m = /\bhref\s*=\s*(["'])([^"']*)\1/i.exec(tag);
        if (!m) return tag;
        try {
            return new URL(m[2].trim(), baseUrl).origin === targetOrigin ? tag : '';
        } catch {
            return '';
        }
    }

    const SKIP_RE = /(<(?:script|style)\b[^>]*>)([\s\S]*?)(<\/(?:script|style)>)/gi;

    function rewriteSegment(seg) {
        let out = seg.replace(/<base\b[^>]*>/gi, keepBase);
        out = out.replace(
            /\b(src|href|action)(\s*=\s*)(["'])([^"']*)\3/gi,
            (_, attr, eq, q, url) => `${attr}${eq}${q}${toProxy(url)}${q}`,
        );
        out = out.replace(/<form\b([^>]*)>/gi, (match, attrs) => {
            if (/\baction\s*=/i.test(attrs)) return match;
            return `<form${attrs} action="${toProxy(baseUrl)}">`;
        });
        out = out.replace(/\bsrcset(\s*=\s*)(["'])([^"']*)\2/gi, (_, eq, q, val) => {
            const rw = val.replace(/([^,\s]+)(\s*(?:[^,]*))/g, (m, url, rest) => toProxy(url) + rest);
            return `srcset${eq}${q}${rw}${q}`;
        });
        return out;
    }

    const parts = [];
    let last = 0;
    let m;
    SKIP_RE.lastIndex = 0;
    while ((m = SKIP_RE.exec(html)) !== null) {
        parts.push(rewriteSegment(html.slice(last, m.index)));
        parts.push(rewriteSegment(m[1]) + m[2] + m[3]);
        last = m.index + m[0].length;
    }
    parts.push(rewriteSegment(html.slice(last)));
    let out = parts.join('');

    const tgtNoProto = targetOrigin.replace(/^https?:/, '');
    const wsProto = targetOrigin.startsWith('https:') ? 'wss:' : 'ws:';
    const shim = opts.sandbox ? sandboxShim(opts.sandbox.cookies) : '';
    const target = new URL(baseUrl);
    const targetPath = `${target.pathname}${target.search}${target.hash}`;
    const wsSnippet =
        `${shim}<script>(function(){` +
        `var tgt=${JSON.stringify(targetOrigin)},tgtNP=${JSON.stringify(tgtNoProto)},wsp=${JSON.stringify(wsProto)},` +
        `pp=${JSON.stringify(proxyPath)},pw=${JSON.stringify(proxyWsPath)},tq=${JSON.stringify(sign(baseUrl))},` +
        `pr=${JSON.stringify(pathRoot)},pf=${pathForm ? 'true' : 'false'};` +
        // Path form: the document already sits at the target's path. Elsewhere it
        // moves to `/`; where the browser refuses that (WebKit, sandboxed) it
        // reloads in the path form instead (#1047).
        `if(!pf){try{history.replaceState(history.state,'','/');}catch(e){` +
        `if(pr){location.replace(pr+${JSON.stringify(targetPath).replace(/</g, '\\u003c')});return;}}}` +
        `function rw(u){` +
        `try{` +
        `var s=String(u);` +
        `if(s.startsWith(pp))return u;` +
        `if(s.charAt(0)==='/'&&s.charAt(1)!=='/'){` +
        `return pf?pr+s:pp+'?url='+encodeURIComponent(tgt+s)+tq;` +
        `}` +
        `var a=new URL(s,location.href);` +
        `if((a.origin===location.origin&&!a.pathname.startsWith(pp))||a.origin===tgt){` +
        `return pf?pr+a.pathname+a.search+a.hash:pp+'?url='+encodeURIComponent(tgt+a.pathname+a.search+a.hash)+tq;` +
        `}` +
        `}catch(e){}` +
        `return u;` +
        `}` +
        // Path form: router URLs (`/login`, `<base>/dashboard`) go below the root.
        // WebKit refuses any path change of a sandboxed document — then only the
        // state is stored and the app goes on without the address changing.
        `if(pf){['pushState','replaceState'].forEach(function(m){` +
        `var o=history[m];` +
        `history[m]=function(st,ti,u){` +
        `if(u===undefined||u===null)return o.apply(history,arguments);` +
        `try{return o.call(history,st,ti,rw(String(u)));}catch(e){return o.call(history,st,ti);}` +
        `};});}` +
        `var _W=window.WebSocket;` +
        `window.WebSocket=function(u,p){` +
        `try{` +
        `var a=new URL(u.replace(/^wss?:/,'https:'),location.href);` +
        `if(a.pathname===pw)return new _W(u,p);` +
        `if(a.origin===location.origin||a.origin===tgt){` +
        `u=pw+'?url='+encodeURIComponent(wsp+tgtNP+a.pathname+(a.search||''))+tq;` +
        `}` +
        `}catch(e){}` +
        `return new _W(u,p);` +
        `};` +
        `Object.assign(window.WebSocket,_W);` +
        `var _xo=XMLHttpRequest.prototype.open;` +
        `XMLHttpRequest.prototype.open=function(){` +
        `if(arguments[1])arguments[1]=rw(String(arguments[1]));` +
        `return _xo.apply(this,arguments);` +
        `};` +
        `var _f=window.fetch;` +
        `if(_f)window.fetch=function(r,o){` +
        `if(typeof r==='string')r=rw(r);` +
        `return _f.call(window,r,o);` +
        `};` +
        `try{` +
        `var _lp=Object.getPrototypeOf(location),_hd=Object.getOwnPropertyDescriptor(_lp,'href');` +
        `if(_hd&&_hd.set)Object.defineProperty(_lp,'href',{get:_hd.get,set:function(u){_hd.set.call(this,rw(String(u)));},configurable:true});` +
        `}catch(e){}` +
        `['assign','replace'].forEach(function(m){` +
        `var o=location[m].bind(location);` +
        `try{location[m]=function(u){o(rw(u));};}catch(e){}` +
        `});` +
        `document.addEventListener('click',function(e){` +
        `if(e.defaultPrevented)return;` +
        `var el=e.target;` +
        `while(el&&el.tagName!=='A')el=el.parentElement;` +
        `if(!el)return;` +
        `var h=el.getAttribute('href');` +
        `if(!h)return;` +
        `var rh=rw(h);` +
        `if(rh!==h){e.preventDefault();location.href=rh;}` +
        `},false);` +
        // Bubble phase on window: a single-page app (Angular, React …) that handles
        // the submit itself has called preventDefault by now — leave it alone (#881).
        // A GET submission replaces the action's query, which would drop `?url=`,
        // so the target URL is assembled here and navigated to directly.
        `window.addEventListener('submit',function(e){` +
        `if(e.defaultPrevented)return;` +
        `var form=e.target;` +
        `if(!form||form.tagName!=='FORM')return;` +
        `var sb=e.submitter||null;` +
        `var meth=((sb&&sb.getAttribute('formmethod'))||form.getAttribute('method')||'get').toLowerCase();` +
        `if(meth==='dialog')return;` +
        `var act=form.getAttribute('action')||'';` +
        `var abs=form.action;` +
        `if(act.indexOf(pp)===0){` +
        `if(meth!=='get')return;` +
        `abs=new URL(form.action).searchParams.get('url');` +
        `if(!abs)return;` +
        `}` +
        `if(meth==='get'){` +
        `var fd;try{fd=new FormData(form,sb);}catch(x){fd=new FormData(form);}` +
        `var t=new URL(abs,location.href);` +
        `t.search=new URLSearchParams(fd).toString();` +
        `var dest=rw(t.toString());` +
        `e.preventDefault();` +
        `var tg=form.getAttribute('target');` +
        `if(tg&&tg!=='_self')window.open(dest,tg);else location.href=dest;` +
        `return;` +
        `}` +
        `var rh=rw(abs);` +
        `if(rh!==abs){e.preventDefault();form.setAttribute('action',rh);form.submit();}` +
        `},false);` +
        `try{` +
        `function rwAttr(el,a){var v=el.getAttribute&&el.getAttribute(a);if(v){var r=rw(v);if(r!==v)el.setAttribute(a,r);}}` +
        `function rwTree(n){` +
        `if(n.nodeType!==1)return;` +
        `rwAttr(n,'src');` +
        `try{n.querySelectorAll('[src]').forEach(function(c){rwAttr(c,'src');});}catch(e){}` +
        `}` +
        `var _mo=new MutationObserver(function(muts){` +
        `muts.forEach(function(m){` +
        `if(m.type==='attributes'){rwAttr(m.target,m.attributeName);}` +
        `else{m.addedNodes.forEach(rwTree);}` +
        `});` +
        `});` +
        `_mo.observe(document,{attributes:true,attributeFilter:['src'],childList:true,subtree:true});` +
        `}catch(e){}` +
        `})();</script>`;

    if (/<\/head>/i.test(out)) {
        out = out.replace(/<\/head>/i, `${wsSnippet}</head>`);
    } else if (/<head>/i.test(out)) {
        out = out.replace(/<head>/i, `<head>${wsSnippet}`);
    } else {
        out = wsSnippet + out;
    }
    return out;
}

/**
 * @param {string} css the stylesheet
 * @param {string} baseUrl the URL it came from
 * @param {string} [base] Aura's path prefix
 * @param {(absUrl: string) => string} [sign] capability key suffix, see rewriteHtml
 */
function rewriteCss(css, baseUrl, base = '/', sign = () => '') {
    function toProxy(url) {
        const trimmed = url.replace(/^['"]|['"]$/g, '').trim();
        if (!trimmed || /^(data:|#)/.test(trimmed)) return url;
        try {
            const abs = new URL(trimmed, baseUrl).toString();
            return `'${`${base}proxy?url=${encodeURIComponent(abs)}${sign(abs)}`}'`;
        } catch {
            return url;
        }
    }
    return css.replace(/url\(([^)]*)\)/gi, (_, inner) => `url(${toProxy(inner)})`);
}

function bufferResponse(proxyRes) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        proxyRes.on('data', (c) => chunks.push(c));
        proxyRes.on('end', () => resolve(Buffer.concat(chunks)));
        proxyRes.on('error', reject);
    });
}

function buildFwdHeaders(req) {
    const h = {
        Accept: req.headers['accept'] || 'text/html,*/*',
        'Accept-Language': req.headers['accept-language'] || 'en',
        'User-Agent': 'Mozilla/5.0 (ioBroker-Aura)',
    };
    for (const k of ['content-type', 'content-length', 'cookie', 'x-csrftoken', 'x-requested-with']) {
        if (req.headers[k])
            h[
                k
                    .split('-')
                    .map((p) => p[0].toUpperCase() + p.slice(1))
                    .join('-')
            ] = req.headers[k];
    }
    return h;
}

function buildHeaders(incoming) {
    const out = {};
    for (const [key, val] of Object.entries(incoming)) {
        if (!STRIP_HEADERS.has(key.toLowerCase())) out[key] = val;
    }
    return out;
}

// Add/extend the X-Forwarded-* chain on requests we forward to the backend
// (web/socketio adapter). Without this the backend sees every proxied
// connection as coming from 127.0.0.1 (the aura proxy) and logs noise like
// `No sid found from ::ffff:127.0.0.1`; with it the real client IP/proto is
// preserved. Respects an upstream proxy's existing headers (e.g. nginx in
// front of aura) by appending rather than overwriting.
function applyForwardedHeaders(headers, req) {
    const prior = req.headers['x-forwarded-for'];
    const clientIp = req.socket && req.socket.remoteAddress;
    const xff = prior ? (clientIp ? `${prior}, ${clientIp}` : String(prior)) : clientIp;
    if (xff) {
        headers['X-Forwarded-For'] = xff;
        // Real client = first hop in the chain.
        headers['X-Real-IP'] = req.headers['x-real-ip'] || String(xff).split(',')[0].trim();
    }
    headers['X-Forwarded-Proto'] =
        req.headers['x-forwarded-proto'] || (req.socket && req.socket.encrypted ? 'https' : 'http');
    if (req.headers['host']) headers['X-Forwarded-Host'] = req.headers['x-forwarded-host'] || req.headers['host'];
}

/**
 * Does a state change of a watched datapoint count as a real value? Foreign states
 * only once acknowledged; own states and user/script datapoints always.
 *
 * @param {string} id datapoint ID of the change
 * @param {ioBroker.State | null | undefined} state new state, null when deleted
 * @param {string} namespace own namespace, e.g. aura.0
 */
function isConfirmedValue(id, state, namespace) {
    if (!state || state.ack) {
        return true;
    }
    return id.startsWith(`${namespace}.`) || id.startsWith('0_userdata.') || id.startsWith('javascript.');
}

/**
 * Own datapoints (relative ids) that are settings or data, not commands with a
 * handler of their own: an unacknowledged write is confirmed as it is. The rest
 * of Aura's writable states are relays the adapter or a client clears itself.
 */
const OWN_ACK_ON_WRITE =
    /^(?:config\.themeMode\.(?:frontend|adminUi)|admin\.pinHash|timers\.[^.]+\.(?:config|enabled)|clients\.[^.]+\.(?:speech\.(?:muted|volume|lastResult)|info\.userAgent))$/;

/** Upstream must answer the WebSocket upgrade within this; the open socket has no timeout. */
const WS_HANDSHAKE_TIMEOUT_MS = 15000;

/**
 * @param {import('node:http').IncomingMessage} req the upgrade request
 * @param {import('node:net').Socket} socket the client socket
 * @param {string} targetWsUrl ws(s):// target
 * @param {ioBroker.Logger} log logger
 * @param {boolean} [sendForwardedFor] add X-Forwarded-* (backend pass-through)
 * @param {boolean} [guard] user-supplied target: refuse the ioBroker host itself
 * @param {string} [cookie] Cookie header for the target; undefined = the browser's own
 */
function proxyWebSocket(req, socket, targetWsUrl, log, sendForwardedFor = true, guard = false, cookie = undefined) {
    let targetUrl;
    try {
        targetUrl = new URL(targetWsUrl);
        if (!['ws:', 'wss:'].includes(targetUrl.protocol)) throw new Error('Only ws/wss');
    } catch {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
    }

    const isSecure = targetUrl.protocol === 'wss:';
    const lib = isSecure ? https : http;
    const opts = {
        hostname: targetUrl.hostname,
        port: targetUrl.port || (isSecure ? 443 : 80),
        path: targetUrl.pathname + (targetUrl.search || ''),
        method: 'GET',
        headers: {
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            Host: targetUrl.host,
            'Sec-WebSocket-Version': req.headers['sec-websocket-version'] || '13',
            'Sec-WebSocket-Key': req.headers['sec-websocket-key'],
        },
        rejectUnauthorized: false,
        timeout: WS_HANDSHAKE_TIMEOUT_MS,
    };
    // User-supplied iframe targets (/proxyws): nothing on the ioBroker host itself.
    if (guard) opts.lookup = guardedLookup;
    if (req.headers['sec-websocket-protocol'])
        opts.headers['Sec-WebSocket-Protocol'] = req.headers['sec-websocket-protocol'];
    const cookieHeader = cookie === undefined ? req.headers['cookie'] : cookie;
    if (cookieHeader) opts.headers['Cookie'] = cookieHeader;
    if (sendForwardedFor) applyForwardedHeaders(opts.headers, req);

    const proxyReq = lib.request(opts);
    let upgraded = false;
    // Only the handshake is bounded: after the upgrade the socket timeout is cleared below.
    proxyReq.on('timeout', () => {
        if (!upgraded) proxyReq.destroy(new Error(`no upgrade within ${WS_HANDSHAKE_TIMEOUT_MS} ms`));
    });
    proxyReq.on('upgrade', (proxyRes, proxySocket, proxyHead) => {
        upgraded = true;
        const lines = [
            'HTTP/1.1 101 Switching Protocols',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Accept: ${proxyRes.headers['sec-websocket-accept']}`,
        ];
        if (proxyRes.headers['sec-websocket-protocol'])
            lines.push(`Sec-WebSocket-Protocol: ${proxyRes.headers['sec-websocket-protocol']}`);
        socket.write(`${lines.join('\r\n')}\r\n\r\n`);
        if (proxyHead && proxyHead.length) proxySocket.unshift(proxyHead);
        // Upgraded sockets carry a long-lived, mostly idle WebSocket: disable any
        // inherited inactivity timeout, send frames immediately, and let TCP
        // keepalive reap a leg whose peer vanished without a FIN (router/NAT drop
        // while the browser tab was suspended).
        for (const sock of [socket, proxySocket]) {
            sock.setTimeout(0);
            sock.setNoDelay(true);
            sock.setKeepAlive(true, 30000);
        }
        proxySocket.pipe(socket);
        socket.pipe(proxySocket);
        // Tear down BOTH legs whenever either one ends. `pipe` alone only
        // forwards a clean FIN — an abruptly destroyed upstream (web adapter
        // restart, dropped route) emits 'close' without 'end' or 'error', which
        // used to leave the browser leg open forever. The client then believed it
        // was still connected, never reconnected, and every datapoint silently
        // froze until a full page reload. (issue #528)
        const closeBoth = () => {
            socket.destroy();
            proxySocket.destroy();
        };
        proxySocket.on('error', closeBoth);
        socket.on('error', closeBoth);
        proxySocket.on('close', closeBoth);
        socket.on('close', closeBoth);
    });
    proxyReq.on('error', (e) => {
        log.debug(`aura: WS proxy error for ${targetWsUrl}: ${e.message}`);
        socket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        socket.destroy();
    });
    proxyReq.end();
}

// ── Socket.io backend address ──────────────────────────────────

function formatHostPort(host, port) {
    return host && host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`;
}

// ── Static file serving ──────────────────────────────────────────────────────

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.m4v': 'video/mp4',
    '.mov': 'video/quicktime',
    '.avif': 'image/avif',
    '.ogv': 'video/ogg',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'text/xml; charset=utf-8',
    '.zip': 'application/zip',
};

/**
 * The web path a request asks Aura to answer on the web adapter's behalf:
 * `/webfs/<path>` → `/<path>`, and a bare `/adapter/<name>/…` as it is. The
 * latter is what free HTML carries — an adapter's weather HTML in a state with
 * `url("/adapter/openmeteo-notify/icons/…")` in its CSS — and what vis, vis-2
 * and Lovelace serve from their own origin. Rewriting every such path inside
 * HTML, CSS and scripts cannot be done reliably, so the server answers it.
 * Other web-adapter roots (`/vis.0/…`, `/<adapter>.admin/…`) stay under
 * `/webfs`: an instance's storage can hold config files. (#885)
 *
 * @param {string} pathname request path, still percent-encoded
 * @returns {string|null} the web path, or null when the request is not one of these
 */
function webFsPath(pathname) {
    if (pathname === '/webfs' || pathname.startsWith('/webfs/')) return pathname.slice('/webfs'.length) || '/';
    if (pathname.startsWith('/adapter/')) return pathname;
    return null;
}

/**
 * `/adapter/<name>/<file>` is the ioBroker web adapter's mapping onto the file
 * storage of `<name>.admin` — that is where adapters keep the graphics they
 * publish as relative paths in states (pirate-weather's weather icons are the
 * common case). Aura can read that storage itself, so such a request never has
 * to depend on which instance sits behind the configured socket port: a
 * `socketio` instance, or a `web` instance on a different port than the one
 * configured, answers 404 for adapter files and the image stays blank. (#519)
 *
 * Returns `{ adapter, file }` for a servable path, `null` for anything else —
 * traversal segments and encoded NULs are rejected rather than sanitised.
 *
 * @param {string} p path below `/webfs`, still percent-encoded
 * @returns {{adapter: string, file: string}|null} the adapter and the file below its `.admin` storage, or null
 */
function parseAdapterAssetPath(p) {
    const m = /^\/adapter\/([A-Za-z0-9][A-Za-z0-9._-]*)\/(.+)$/.exec(p);
    if (!m) return null;
    let file;
    try {
        file = decodeURIComponent(m[2]);
    } catch {
        return null;
    }
    if (file.includes('\0') || file.includes('\\')) return null;
    const parts = file.split('/');
    if (parts.some((s) => s === '' || s === '.' || s === '..')) return null;
    return { adapter: m[1], file };
}

/**
 * `/<adapter>.<n>/<file>.<audio>` — a sound file in an instance's file storage,
 * the form SayIt hands to VIS (`/sayit.0/tts.mp3`) and the speech output plays
 * (#834). Answered from the file storage like the adapter assets, so an
 * announcement does not depend on a web adapter behind the socket port. Audio
 * only: the storage of other instances holds config files nobody should be able
 * to read through Aura's server.
 *
 * @param {string} p path below `/webfs`, still percent-encoded
 * @returns {{meta: string, file: string}|null} the storage and the file in it, or null
 */
function parseStorageAudioPath(p) {
    const m = /^\/([A-Za-z0-9][A-Za-z0-9_-]*\.\d+)\/(.+)$/.exec(p);
    if (!m) return null;
    let file;
    try {
        file = decodeURIComponent(m[2]);
    } catch {
        return null;
    }
    if (file.includes('\0') || file.includes('\\')) return null;
    const parts = file.split('/');
    if (parts.some((s) => s === '' || s === '.' || s === '..')) return null;
    if (!/\.(mp3|wav|ogg|oga|m4a|aac|opus)$/i.test(file)) return null;
    return { meta: m[1], file };
}

const WWW_DIR = path.join(__dirname, 'www');

// Bundle files carry a content hash in their name (vite: name-<8 chars>.ext), so the
// browser may keep them for good. Without any cache header it fetched all of them
// again on every page load — megabytes on a phone (#882).
const IMMUTABLE_ASSET = /^assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;
const COMPRESSIBLE = new Set(['.js', '.mjs', '.css', '.json', '.svg', '.txt', '.map', '.webmanifest']);
/** Compressed copies, by file + encoding + size; www/ only changes with an update (restart). */
const compressedCache = new Map();

/** Home screen icons as data: URIs, by file name; www/ only changes with an update (restart). */
const touchIcons = new Map();

/**
 * @param {string} file a PNG in www/
 * @returns {string | null} the file as a data: URI, null when it cannot be read
 */
function touchIconUri(file) {
    if (!touchIcons.has(file)) {
        try {
            const png = fs.readFileSync(path.join(WWW_DIR, file));
            touchIcons.set(file, `data:image/png;base64,${png.toString('base64')}`);
        } catch {
            return null;
        }
    }
    return touchIcons.get(file);
}

/**
 * The encoding to answer with: brotli, else gzip, else none.
 *
 * @param {string} acceptEncoding the request's Accept-Encoding header
 * @returns {'br' | 'gzip' | null} the encoding
 */
function pickEncoding(acceptEncoding) {
    if (/\bbr\b/.test(acceptEncoding)) return 'br';
    if (/\bgzip\b/.test(acceptEncoding)) return 'gzip';
    return null;
}

/**
 * The file compressed with this encoding, computed once per file.
 *
 * @param {string} abs the file's path
 * @param {Buffer} data its content
 * @param {'br' | 'gzip'} enc the encoding
 * @returns {Buffer} the compressed content
 */
function compressed(abs, data, enc) {
    const key = `${abs}|${enc}|${data.length}`;
    let out = compressedCache.get(key);
    if (!out) {
        out =
            enc === 'br'
                ? zlib.brotliCompressSync(data, {
                      params: {
                          [zlib.constants.BROTLI_PARAM_QUALITY]: 9,
                          [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length,
                      },
                  })
                : zlib.gzipSync(data, { level: 9 });
        compressedCache.set(key, out);
    }
    return out;
}

/**
 * Where a page path that is not Aura's root sends the browser: back to the root,
 * as a RELATIVE location, so it also lands right behind a reverse proxy that
 * mounts Aura below a sub-path, or behind the web adapter extension.
 *
 * The frontend loads its files relative to the page (`./assets/…`), so it only
 * works at its root; the router lives in the hash, which the browser keeps
 * across the redirect. `/aura/#/view/x` → `../` → `/#/view/x`.
 *
 * @param {string} pathname the path as Aura's server sees it (prefix stripped)
 * @param {string} [search] the query, kept (`?client=…`)
 * @returns {string} the relative location
 */
function rootRedirect(pathname, search = '') {
    const depth = Math.max(0, (pathname.match(/\//g) || []).length - 1);
    return (depth ? '../'.repeat(depth) : './') + (search || '');
}

/**
 * React for ioBroker web components (`@iobroker/web-components`): a component
 * built with React imports `<base>/lib/esm/react-19.js` (or `react-18.js`), the
 * same folder level as `<base>/adapter/`, so all components on a page share one
 * React. Aura's own server answers these two files from the package instead of
 * asking the web adapter, which only has them from 9.2.0 on. Behind the web
 * extension (`/aura/`) the web adapter serves them itself.
 *
 * @param {string} pathname request path
 * @returns {string|null} the file in the package, or null when the request is not one of these
 */
function reactEsmFile(pathname) {
    const m = /^\/lib\/esm\/(react-1[89]\.js)$/.exec(pathname);
    if (!m) return null;
    try {
        return require.resolve(`@iobroker/web-components/esm/${m[1]}`);
    } catch {
        return null;
    }
}

/**
 * Send one of the React files of {@link reactEsmFile}, compressed if the browser
 * takes it. They change with an update of Aura only, but carry no version in their
 * URL, so the browser asks again after an hour.
 *
 * @param {string} abs the file
 * @param {import('node:http').ServerResponse} res the response
 * @param {string} method GET or HEAD
 * @param {string} acceptEncoding the request's Accept-Encoding header
 * @param {() => void} fallback called when the file cannot be read
 */
function serveReactEsm(abs, res, method, acceptEncoding, fallback) {
    fs.readFile(abs, (err, data) => {
        if (err) {
            fallback();
            return;
        }
        const headers = {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            Vary: 'Accept-Encoding',
        };
        /** @type {Buffer} */
        let body = data;
        const enc = pickEncoding(acceptEncoding);
        if (enc) {
            body = compressed(abs, data, enc);
            headers['Content-Encoding'] = enc;
        }
        headers['Content-Length'] = body.length;
        res.writeHead(200, headers);
        res.end(method === 'HEAD' ? undefined : body);
    });
}

function serveStatic(
    pathname,
    res,
    host,
    isSecure,
    socketUrlOverride,
    namespace,
    base = '/',
    search = '',
    method = 'GET',
    acceptEncoding = '',
    startPageName = '',
) {
    const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    const abs = path.join(WWW_DIR, rel);
    if (!abs.startsWith(WWW_DIR)) {
        res.writeHead(403);
        res.end();
        return;
    }

    const serveIndex = (data) => {
        let socketUrl;
        if (socketUrlOverride) {
            socketUrl = socketUrlOverride;
        } else {
            const proto = isSecure ? 'https' : 'http';
            socketUrl = `${proto}://${host || 'localhost'}`;
        }
        const ns = namespace || 'aura.0';
        // Behind the web adapter extension the page's own origin is the web adapter,
        // whose socket the frontend uses directly (see getInitialUrl) — the host this
        // server sees there is the forwarder's, not one the browser could reach.
        const injection =
            base === '/'
                ? `<script>window.__AURA_SOCKET_URL__=${JSON.stringify(socketUrl)};window.__AURA_NAMESPACE__=${JSON.stringify(ns)}</script>`
                : `<script>window.__AURA_BASE__=${JSON.stringify(base)};window.__AURA_NAMESPACE__=${JSON.stringify(ns)}</script>`;
        const page = inlineTouchIcon(appHead(data.toString('utf8'), search, startPageName), touchIconUri);
        const html = page.replace('</head>', () => `${injection}</head>`);
        // Always asked again: it names the current bundle files.
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(html, 'utf8');
    };

    fs.readFile(abs, (err, data) => {
        if (err) {
            // Only serve SPA fallback for extension-less paths (React Router navigation).
            // Asset requests (.js, .css, …) that are missing are real 404s — returning
            // index.html would cause the browser to reject them due to wrong MIME type.
            if (path.extname(pathname)) {
                res.writeHead(404);
                res.end('Not found');
                return;
            }
            // Any other page path: the relative assets would resolve below it and
            // 404 (0.77.0: a bookmarked `…/aura/` from the old web extension days),
            // so send the browser to the root instead of serving index.html here.
            if (method === 'GET' || method === 'HEAD') {
                res.writeHead(302, { Location: rootRedirect(pathname, search), 'Cache-Control': 'no-store' });
                res.end();
                return;
            }
            fs.readFile(path.join(WWW_DIR, 'index.html'), (err2, idx) => {
                if (err2) {
                    res.writeHead(404);
                    res.end('Not found');
                    return;
                }
                serveIndex(idx);
            });
            return;
        }
        if (rel === 'index.html') {
            serveIndex(data);
            return;
        }
        // Admin, layouts and ?client= links install as apps of their own (#1149).
        if (rel === 'manifest.webmanifest' && search.length > 1) {
            const body = JSON.stringify(appManifest(JSON.parse(data.toString('utf8')), search, sanitizeClientId));
            res.writeHead(200, { 'Content-Type': MIME_TYPES['.webmanifest'], 'Cache-Control': 'no-cache' });
            res.end(method === 'HEAD' ? undefined : body);
            return;
        }
        const ext = path.extname(abs).toLowerCase();
        const headers = {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': IMMUTABLE_ASSET.test(rel.replace(/\\/g, '/'))
                ? 'public, max-age=31536000, immutable'
                : 'public, max-age=3600',
        };
        /** @type {Buffer} */
        let body = data;
        if (COMPRESSIBLE.has(ext) && data.length > 1024) {
            headers.Vary = 'Accept-Encoding';
            const enc = pickEncoding(acceptEncoding);
            if (enc) {
                body = compressed(abs, data, enc);
                headers['Content-Encoding'] = enc;
            }
        }
        headers['Content-Length'] = body.length;
        res.writeHead(200, headers);
        res.end(method === 'HEAD' ? undefined : body);
    });
}

// ── Adapter ──────────────────────────────────────────────────────────────────

class Aura extends utils.Adapter {
    constructor(options = {}) {
        super({ ...options, name: 'aura' });
        this.on('ready', this.onReady.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('objectChange', this.onObjectChange.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('unload', this.onUnload.bind(this));
        this._httpServer = null;
        /** Cookies and capability keys of sandboxed /proxy pages, see lib/proxyJar.js */
        this._proxyJar = createProxyJar();
        /** @type {Set<string> | undefined} timer warnings already logged, each only once */
        this._timerWarned = undefined;
        // Serializes every change to messages.history, see _updateMessageHistory
        this._messageHistoryQueue = Promise.resolve();
        /** @type {ReturnType<typeof createMediaLibrary> | undefined} slideshow folder lists, see /fs/media */
        this._mediaLibrary = undefined;
        /** @type {ReturnType<typeof createStatusDiscovery> | undefined} Statusübersicht discovery, see statusDiscover */
        this._statusDiscovery = undefined;
        /** @type {ReturnType<typeof createStateUsages> | undefined} where the dashboards use states, see getStateUsages */
        this._stateUsages = undefined;
        /** @type {ReturnType<typeof createAutomationRegistry> | undefined} Schaltzentrale registry, see _initAutomationRegistry */
        this._automationRegistry = undefined;
        /** @type {{ active: boolean, until: number }} pause of all timers (#1096), see _setAutomationPause */
        this._automationPause = { active: false, until: 0 };
        /** @type {ReturnType<typeof createAutoListSync> | undefined} dynamic list sync, see _initAutoListSync */
        this._autoListSync = undefined;
        /** @type {ReturnType<typeof createCustomIcons> | undefined} own icons, see customIcons */
        this._customIcons = undefined;
        /** @type {number} bumped on every own-icon change; the icon set listing is cached by it */
        this._customIconsRev = 0;
        /** @type {any} */
        this._autoListTimer = null;
        /** @type {Record<string, number> | undefined} see _initConfigRevision */
        this._configRevision = undefined;
    }

    // State-based calendar fetch: frontend writes {id, url, ttl?} to calendar.request,
    // adapter checks calendar.cache first, falls back to fetching, writes
    // {id, content|error} to calendar.response.
    async onStateChange(id, state) {
        // Settings and data of Aura's own that a write simply sets (theme mode, timer
        // config, a device's speech volume …): confirm an unacknowledged write, so the
        // datapoint does not stand as a command nobody took (Admin health check). The
        // acknowledged echo comes back here and is processed like before.
        if (state && !state.ack && id.startsWith(`${this.namespace}.`)) {
            const rel = id.slice(this.namespace.length + 1);
            if (OWN_ACK_ON_WRITE.test(rel)) {
                const done = await this.setForeignStateAsync(id, { val: state.val, ack: true }).then(
                    () => true,
                    () => false,
                );
                if (done) return;
            }
        }

        // Client-side error report (timeout after all retries exhausted)
        if (id.endsWith('calendar.clientError') && state && !state.ack && state.val) {
            this.log.warn(`[calendar] client error: ${String(state.val)}`);
            await this.setStateAsync('calendar.clientError', state.val, true).catch(() => {});
            return;
        }

        // Values of watched datapoints (lists, announcements, remembered hints, countdown
        // triggers) count once the owning adapter confirmed them (ack) — a command
        // (ack=false) has not happened yet. Aura's own states and user/script datapoints
        // (0_userdata, javascript), which scripts write with ack=false, count right away.
        const confirmed = isConfirmedValue(id, state, this.namespace);

        // A datapoint a published list reads (#798). First and not returned: a list
        // may show aura's own states, and other features watch the same ids.
        if (confirmed && this._publish && this._publishSubscribed && this._publishSubscribed.has(id)) {
            this._publish.update(id, state || null);
        }
        // A counter or price an Amortisation widget reads (#1093).
        if (confirmed && this._payback && this._paybackSubscribed.has(id)) {
            this._payback.update(id, state || null);
        }
        // A condition a timer event is waiting for or following (#1107).
        if (confirmed && this._timerWatchDps && this._timerWatchDps.size) {
            for (const [widgetId, dps] of this._timerWatchDps) {
                if (dps.has(id)) void this._timerWatchRun(widgetId);
            }
        }

        // Announcement rules (#834 phase 4): a datapoint they read (not returned —
        // other features may watch the same id) and the rules themselves.
        if (this._announcements) {
            if (confirmed) {
                this._announcements.onStateChange(id, state);
            }
            if (id === `${this.namespace}.config.announcements` && state) {
                await this._announcements.load(state.val);
                return;
            }
        }

        // Schaltzentrale (#1096): timers/countdowns created in the widget, without a widget on a tab
        if (state && id === `${this.namespace}.config.automations`) {
            this._automationRegistry?.schedule();
            return;
        }

        // Schaltzentrale (#1096): pause every timer, optionally until a time
        if (
            state &&
            (id === `${this.namespace}.automations.pauseAll` || id === `${this.namespace}.automations.pauseUntil`)
        ) {
            if (!state.ack) await this._setAutomationPause(id.endsWith('.pauseAll') ? 'all' : 'until', state.val);
            return;
        }

        // Timer widget config/enabled — frontend writes ack=false, ingest into schedule map
        if (id.startsWith(`${this.namespace}.timers.`) && state) {
            // Pause / skip (#1096): normalised and acknowledged, then ingested like config.
            const own = id.match(/\.timers\.([^.]+)\.(pausedUntil|skipNext)$/);
            if (own && !state.ack) {
                const val =
                    own[2] === 'pausedUntil'
                        ? toTs(state.val) > Date.now()
                            ? toTs(state.val)
                            : 0
                        : parseSkip(state.val)
                          ? JSON.stringify(parseSkip(state.val))
                          : '';
                await this.setStateAsync(id.slice(this.namespace.length + 1), val, true).catch(() => {});
                const name = this._timerState.get(own[1])?.payload?.title || own[1];
                if (own[2] === 'pausedUntil') {
                    this.log.info(
                        val
                            ? `[timers] ${name} paused until ${new Date(Number(val)).toLocaleString()}`
                            : `[timers] ${name}: pause ended`,
                    );
                } else if (val) {
                    this.log.debug(`[timers] ${name}: next write skipped`);
                }
                this._ingestTimerState(id, val);
                return;
            }
            const reapply = id.match(/\.timers\.([^.]+)\.reapply$/);
            if (reapply) {
                if (state.ack || !state.val) return;
                await this._timerReapply(reapply[1], 'reapply DP');
                await this.setStateAsync(id.slice(this.namespace.length + 1), state.val, true).catch(() => {});
                return;
            }
            this._ingestTimerState(id, state.val);
            if (id.endsWith('.config')) this._automationRegistry?.schedule();
            // Created, edited or switched on during a range that follows its condition (#1122).
            const live = id.match(/\.timers\.([^.]+)\.(config|enabled)$/);
            if (live) this._timerScheduleAdopt(live[1]);
            return;
        }

        // Statusübersicht: remembered hints (register / cmd)
        if (id.startsWith(`${this.namespace}.status.`) && state) {
            await this._onStatusStateChange(id, state);
            return;
        }
        // A datapoint the remembered hints watch. Not returned: another feature may
        // have subscribed the same id.
        if (confirmed && this._statusLatch && state && this._statusSubscribed.has(id)) {
            this._statusLatch.update(id, state);
        }
        // A countdown's trigger datapoint (#796). Not returned either.
        if (confirmed && this._countdowns && state && this._countdownTriggerSubs?.has(id)) {
            await this._countdowns.ingestTrigger(id, state.val);
        }

        // Countdown widget config/cmd (#675)
        if (id.startsWith(`${this.namespace}.countdowns.`) && state) {
            await this._onCountdownStateChange(id, state);
            return;
        }

        // Client register relay: frontend writes {clientId, name} → adapter creates object tree
        if (id.endsWith('clients.register') && state && !state.ack && state.val) {
            let reg;
            try {
                reg = JSON.parse(String(state.val));
            } catch {
                await this.setStateAsync('clients.register', '', true);
                return;
            }
            if (!reg.clientId) {
                await this.setStateAsync('clients.register', '', true);
                return;
            }

            const cId = sanitizeClientId(reg.clientId);
            if (!cId) {
                await this.setStateAsync('clients.register', '', true);
                return;
            }
            const displayName = reg.name ? String(reg.name) : defaultClientName(cId);

            await this._ensureClientTree(cId, displayName);
            // The resolution relay fires on every connect and may have built the tree
            // first — with the fallback name, since it carries none. Registering right
            // after that has to correct the channel name, or the object tree keeps the
            // fallback forever (#624).
            await this._setClientChannelName(cId, displayName);
            // Populate the freshly-created selector with the current view/tab list.
            await this._syncNavigateTargets();

            await this.setStateAsync(`clients.${cId}.info.name`, { val: displayName, ack: true });
            await this.setStateAsync(`clients.${cId}.info.lastSeen`, { val: Date.now(), ack: true });
            if (reg.userAgent) {
                await this.setStateAsync(`clients.${cId}.info.userAgent`, {
                    val: String(reg.userAgent),
                    ack: true,
                });
            }

            this.log.info(`[clients] registered: ${cId} (${displayName})`);
            await this.setStateAsync('clients.register', '', true);
            return;
        }

        // Client resolution relay: frontend writes {clientId, width, height} → adapter stores the
        // per-client viewport resolution. Fired on connect and (debounced) on resize/rotation, so
        // this is also where an incomplete client tree heals itself.
        if (id.endsWith('clients.resolution') && state && !state.ack && state.val) {
            let payload;
            try {
                payload = JSON.parse(String(state.val));
            } catch {
                await this.setStateAsync('clients.resolution', '', true);
                return;
            }
            const cId = payload ? sanitizeClientId(payload.clientId) : '';
            const width = Number(payload && payload.width);
            const height = Number(payload && payload.height);
            const userAgent = payload && payload.userAgent ? String(payload.userAgent) : '';
            if (cId && Number.isFinite(width) && Number.isFinite(height)) {
                // Build the WHOLE client tree here, not just the resolution DPs: this relay
                // fires on every connect, while the register relay runs once per client and
                // is skipped for good once info.name carries a value. A client whose
                // registration never reached the adapter would otherwise be stuck without
                // navigate.* / popup.* forever (#532).
                if (await this._ensureClientTree(cId)) await this._syncNavigateTargets();
                await this.setStateAsync(`clients.${cId}.info.lastSeen`, { val: Date.now(), ack: true });
                await this.setStateAsync(`clients.${cId}.info.resolutionWidth`, { val: Math.round(width), ack: true });
                await this.setStateAsync(`clients.${cId}.info.resolutionHeight`, {
                    val: Math.round(height),
                    ack: true,
                });
                if (userAgent) {
                    // Backfill for clients registered before the userAgent DP existed;
                    // the resolution relay fires on every connect, so this self-heals.
                    await this.setObjectNotExistsAsync(`clients.${cId}.info.userAgent`, {
                        type: 'state',
                        common: { name: 'User agent', type: 'string', role: 'text', read: true, write: true, def: '' },
                        native: {},
                    });
                    await this.setStateAsync(`clients.${cId}.info.userAgent`, { val: userAgent, ack: true });
                }
                // First token wins: it marks the browser that owns this id. A second device
                // with the same fingerprint reads a foreign token and moves to a new id (#844).
                const deviceToken = payload.deviceToken ? String(payload.deviceToken).slice(0, 64) : '';
                if (deviceToken) {
                    await this._ensureClientDeviceTokenDp(cId);
                    const owner = await this.getStateAsync(`clients.${cId}.info.deviceToken`);
                    if (!owner || !owner.val) {
                        await this.setStateAsync(`clients.${cId}.info.deviceToken`, { val: deviceToken, ack: true });
                    }
                }
            }
            await this.setStateAsync('clients.resolution', '', true);
            return;
        }

        // Client delete relay: write a clientId here → the adapter tears down that
        // client's whole object tree. Documented in docs/einstellungen/settings.md.
        // A command is a write with ack=false (ioBroker rule for own states). An
        // acknowledged write — "Bestätigt" ticked in the Admin object tree — is not
        // executed, but no longer swallowed without a word either (#624): it is
        // logged and cleared, so the next try starts from an empty relay.
        if (id.endsWith('clients.deleteRequest') && state && state.val) {
            if (state.ack) {
                this.log.warn(
                    `[clients] deleteRequest "${state.val}" was written with ack=true and is ignored — write it without ack`,
                );
                await this.setStateAsync('clients.deleteRequest', '', true);
                return;
            }
            const clientId = sanitizeClientId(state.val);
            if (clientId) await this._deleteClientTree(clientId);
            else this.log.warn(`[clients] deleteRequest: "${state.val}" is not a valid client id`);
            await this.setStateAsync('clients.deleteRequest', '', true);
            return;
        }

        // A client rename writes clients.<id>.info.name (Admin → Verbundene Geräte, or a
        // script). Mirror it onto the channel so the object tree shows the same name —
        // it otherwise keeps whatever the client was called when it first registered.
        // Only commands (ack=false); the register relay renames the channel itself
        // and writes the name acknowledged.
        if (/\.clients\.[^.]+\.info\.name$/.test(id) && state && !state.ack && state.val) {
            const cId = id.split('.')[3];
            if (cId) {
                await this._setClientChannelName(cId, String(state.val));
                await this.setStateAsync(`clients.${cId}.info.name`, { val: String(state.val), ack: true });
            }
            return;
        }

        // Idle-return control (issue #638): the frontend and any script write these
        // ack=false; normalise the value and ack it so the DP shows what actually
        // took effect. `snoozeMinutes` counts itself down in _idleReturnTick.
        if (id.endsWith('.idleReturn.snoozeMinutes') && state && !state.ack) {
            const minutes = clampIdleSnooze(state.val);
            await this.setForeignStateAsync(id, { val: minutes, ack: true });
            return;
        }
        // A client's idle state or idle detection changed → refresh the summary (#868).
        if (/\.clients\.[^.]+\.idle\.(active|enabled)$/.test(id)) {
            this._scheduleIdleSummary();
            return;
        }
        // The idle-state delay (#822) follows the same -1 / 0 / seconds rules.
        if ((id.endsWith('.idleReturn.delay') || /\.clients\.[^.]+\.idle\.delay$/.test(id)) && state && !state.ack) {
            const delay = clampIdleDelay(state.val);
            await this.setForeignStateAsync(id, { val: delay, ack: true });
            return;
        }

        // Navigate selector → relay the chosen "<viewSlug>/<tabSlug>" to the
        // matching navigate.url DP (global or per-client). The frontend already
        // subscribes to navigate.url and resolves it to an in-app route.
        if (id.endsWith('.navigate.target') && state && !state.ack && state.val) {
            const target = String(state.val).trim();
            const urlDp = id.replace(/\.navigate\.target$/, '.navigate.url');
            if (target) await this.setForeignStateAsync(urlDp, { val: target, ack: false });
            // Reset the selector so the same entry can be picked again.
            await this.setForeignStateAsync(id, { val: '', ack: true });
            return;
        }

        // Any config state: remember the value; a write without ack saves the
        // previous one first (see onReady). Falls through to the handlers below.
        if (id.startsWith(`${this.namespace}.config.`) && state) {
            this._bumpConfigRevision(id.slice(this.namespace.length + 1), state.ts);
        }
        if (id.startsWith(`${this.namespace}.config.`) && state && this._configGuard) {
            const saved = await this._configGuard
                .onChange(id, state)
                .catch((e) => (this.log.warn(`[config-guard] ${e.message}`), null));
            if (saved) {
                this.log.info(
                    `aura: ${id} was written by ${state.from} without ack — previous value kept as ${this.namespace}.backups/${saved}`,
                );
            }
        }

        // Dashboard config changed → rebuild the navigate selector dropdowns and
        // the per-layout message datapoints.
        // The Statusübersicht's stored filters (excludeIdPatterns …) apply at once.
        if (
            state &&
            (id === `${this.namespace}.config.dashboard` ||
                id === `${this.namespace}.config.group-defs` ||
                id === `${this.namespace}.config.popup-config`)
        ) {
            this._scheduleStatusWidgetOptions();
            this._schedulePublishWidgets();
            this._schedulePayback();
            this._stateUsages?.invalidate();
            this._automationRegistry?.schedule();
        }
        if (id.endsWith('.config.dashboard') && state) {
            // Server-side PIN gate: strip protected sections/tabs (their PINs and
            // widgets) out of this socket-readable state into the vault BEFORE any
            // other client can read it. Idempotent — a redacted config carries no
            // plaintext PIN, so the writeback does not re-enter here.
            await this._enforcePinVault(state);
            await this._syncNavigateTargets();
            return;
        }

        // ── Messages (issue #429) ─────────────────────────────────────────────
        // Presentation defaults changed in Admin → Meldungen. Re-read regardless of
        // the ack flag: the frontend writes it as an owned config value (ack=true).
        if (id.endsWith('.config.messageDefaults') && state) {
            await this._loadMessageDefaults(state.val);
            return;
        }

        // Command datapoints, all self-clearing. Only unacknowledged writes count;
        // our own ack=true confirmations must not re-enter the handlers.
        if (id.endsWith('.messages.send') && state && !state.ack && state.val) {
            const rel = id.slice(`${this.namespace}.`.length);
            let origin = { kind: 'global' };
            let m = rel.match(/^clients\.([^.]+)\.messages\.send$/);
            if (m) {
                origin = { kind: 'client', clientId: m[1] };
            } else if ((m = rel.match(/^layouts\.([^.]+)\.messages\.send$/))) {
                // The id segment is the sanitized slug; hand on the original one.
                const known = this._layoutSlugs && this._layoutSlugs.get(m[1]);
                origin = { kind: 'layout', slug: known ? known.slug : m[1] };
            }
            await this._handleMessageSend(String(state.val), origin, rel);
            return;
        }

        if (id.endsWith('.messages.ack') && state && !state.ack && state.val) {
            await this._handleMessageMark(state.val, 'ack');
            return;
        }

        if (id.endsWith('.messages.dismiss') && state && !state.ack && state.val) {
            await this._handleMessageMark(state.val, 'dismiss');
            return;
        }

        if (id.endsWith('.messages.clear') && state && !state.ack && state.val) {
            await this._handleMessageClear();
            return;
        }

        if (!id.endsWith('calendar.request') || !state || state.ack || !state.val) return;
        // Taken: the request stays readable, now as confirmed (that echo ends at the line above).
        await this.setStateAsync('calendar.request', state.val, true).catch(() => {});
        let req;
        try {
            req = JSON.parse(String(state.val));
        } catch {
            return;
        }
        if (!req.url || !req.id) return;

        const ttlMs = (typeof req.ttl === 'number' && req.ttl > 0 ? req.ttl : 900) * 1000;
        const now = Date.now();

        let cache = {};
        try {
            const cs = await this.getStateAsync('calendar.cache');
            if (cs?.val) cache = JSON.parse(String(cs.val));
        } catch {
            /* start with empty cache on parse error */
        }

        const hit = cache[req.url];
        if (hit && typeof hit.fetchedAt === 'number' && now - hit.fetchedAt < ttlMs) {
            this.log.debug(`[calendar] cache hit: url=${req.url} age=${Math.round((now - hit.fetchedAt) / 1000)}s`);
            await this.setStateAsync('calendar.response', JSON.stringify({ id: req.id, content: hit.content }), true);
            return;
        }

        this.log.debug(`[calendar] fetch request id=${req.id} url=${req.url}`);
        try {
            const content = await fetchUrl(req.url);
            this.log.debug(`[calendar] fetch ok: ${content.length} bytes (id=${req.id})`);
            cache[req.url] = { content, fetchedAt: now };
            await this.setStateAsync('calendar.cache', JSON.stringify(cache), true);
            await this.setStateAsync('calendar.response', JSON.stringify({ id: req.id, content }), true);
        } catch (err) {
            this.log.error(`[calendar] fetch error (id=${req.id}): ${String(err)}`);
            if (hit?.content) {
                this.log.warn(`[calendar] serving stale cache for url=${req.url}`);
                await this.setStateAsync(
                    'calendar.response',
                    JSON.stringify({ id: req.id, content: hit.content }),
                    true,
                );
            } else {
                await this.setStateAsync('calendar.response', JSON.stringify({ id: req.id, error: String(err) }), true);
            }
        }
    }

    // Called when a timer-widget state OBJECT appears, changes, or is deleted.
    // Pairs with subscribeObjects('timers.*') in onReady — the moment a freshly
    // copied/created widget's state object lands, we read its current value and
    // ingest it. Without this, the scheduler would only see the widget on next
    // adapter restart. Deletes are handled symmetrically to keep _timerState in
    // sync with what actually exists on disk.
    async onObjectChange(id, obj) {
        if (this._sayit && this._sayit.onObjectChange(id)) return;
        if (id.startsWith(`${this.namespace}.countdowns.`)) {
            await this._onCountdownObjectChange(id, obj);
            if (!obj) this._automationRegistry?.schedule();
            return;
        }
        if (!id.startsWith(`${this.namespace}.timers.`)) return;
        if (!obj) this._automationRegistry?.schedule();
        const m = id.match(/^.+\.timers\.([^.]+)\.(config|enabled)$/);
        if (!m) return;
        const widgetId = m[1];
        const kind = m[2];

        if (obj && obj.type === 'state') {
            try {
                const localId = id.slice(this.namespace.length + 1);
                const st = await this.getStateAsync(localId);
                // Treat a missing value the same as the initial-scan path: ingest with
                // null/'' so the entry exists but stays inert until a real value lands.
                this._ingestTimerState(id, st ? st.val : kind === 'enabled' ? true : '');
            } catch (e) {
                this.log.warn(`[timers] objectChange ingest failed (${id}): ${e.message}`);
            }
            return;
        }

        if (!obj) {
            // Object deleted — drop the widget entry if both halves are gone.
            const entry = this._timerState.get(widgetId);
            if (!entry) return;
            if (kind === 'config') entry.payload = null;
            else if (kind === 'enabled') entry.enabled = true;
            if (entry.payload === null) this._timerState.delete(widgetId);
            else this._timerState.set(widgetId, entry);
        }
    }

    /**
     * Which web/socketio instance aura proxies to. An instance picked in the
     * configuration wins over the port — then port, bind address and the HTTPS
     * flag come from the instance object instead of being typed a second time.
     *
     * @returns {Promise<object>} the target, see lib/backendCheck.resolveTarget
     */
    async resolveSocketBackend() {
        let objs;
        try {
            objs = await this.getForeignObjectsAsync('system.adapter.*', 'instance');
        } catch (e) {
            this.log.warn(`aura: socket backend auto-detect failed (${e.message}) — falling back to 127.0.0.1`);
            objs = {};
        }
        this._instanceObjects = objs;
        return resolveTarget({
            objects: objs,
            socketPort: this.config.socketPort || 8082,
            webInstance: this.config.socketInstance,
        });
    }

    /**
     * Admin link to the frontend behind the web adapter extension, or null while
     * it is off. Also says in the log when the chosen web instance cannot load it.
     *
     * @param {string} webInstance the chosen web instance, e.g. `web.0` - empty = extension off
     * @returns {Promise<string|null>} e.g. `http://%ip%:8082/aura/`
     */
    async _webExtensionLink(webInstance) {
        const id = String(webInstance || '').trim();
        if (!id) return null;
        let obj = null;
        try {
            obj = /** @type {ioBroker.Object} */ (await this.getForeignObjectAsync(`system.adapter.${id}`));
        } catch {
            /* reported below */
        }
        if (!obj || obj.type !== 'instance') {
            this.log.warn(`aura: web adapter extension — instance "${id}" does not exist, /aura/ is not served`);
            return null;
        }
        if (!obj.common?.enabled) {
            this.log.warn(`aura: web adapter extension — "${id}" is disabled, /aura/ is not served`);
        } else {
            this.log.info(
                `aura: web adapter extension on — also reachable as <${id}>/aura/ (${id} reloads the extension when these settings change - web before 9.3 restarts instead)`,
            );
        }
        const n = obj.native || {};
        return `${n.secure ? 'https' : 'http'}://%ip%:${n.port || 8082}/aura/`;
    }

    /**
     * `native` and host of the web instance of the extension, or null while it is
     * off or unknown.
     *
     * @returns {Promise<{ port?: number, secure?: boolean, auth?: boolean, bind?: unknown, host?: string } | null>} what is needed of it
     */
    async _webInstanceNative() {
        const id = String(this.config.webInstance || '').trim();
        if (!id) return null;
        try {
            const obj = /** @type {ioBroker.Object} */ (await this.getForeignObjectAsync(`system.adapter.${id}`));
            if (!obj || obj.type !== 'instance') return null;
            const n = obj.native || {};
            return {
                port: Number(n.port) || 8082,
                secure: !!n.secure,
                auth: !!n.auth,
                bind: n.bind,
                host: obj.common?.host || '',
            };
        } catch {
            return null;
        }
    }

    /**
     * Other instances that js-controller 8 lists as holding this TCP port on this
     * host (used-resources registry). Empty on an older js-controller, or when
     * nobody holds it - which does not promise the port is free.
     *
     * @param {number} port the own port
     * @param {string|undefined} bindAddr the listen address, undefined = all interfaces
     * @returns {Promise<string[]>} instance names, e.g. `['web.1']`
     */
    async _portHolders(port, bindAddr) {
        const check = usedResourceCheck(this);
        if (!check) {
            return [];
        }
        try {
            const held = await check('tcpPort', bindAddr ? { port, bind: bindAddr } : { port });
            return portHolders(held, this.namespace);
        } catch (e) {
            this.log.debug(`aura: could not ask js-controller who uses port ${port} (${e.message})`);
            return [];
        }
    }

    /**
     * Before the server opens its port: name what will get in the way. js-controller
     * 8 registers the port of every instance from `native.port`/`native.bind` itself,
     * so another adapter on the same port shows up here instead of only as EADDRINUSE.
     *
     * @param {number} port the own port
     * @param {string|undefined} bindAddr the listen address, undefined = all interfaces
     */
    async _checkBind(port, bindAddr) {
        const holders = await this._portHolders(port, bindAddr);
        if (holders.length) {
            this.log.warn(
                `aura: port ${port} is registered by ${holders.join(', ')} on this host — the server will probably not start. Change "Port" in the instance configuration.`,
            );
        }
        if (isLoopbackOnly(this.config.bind)) {
            const web = await this._webInstanceNative();
            const problems = loopbackProblems({
                bind: this.config.bind,
                webInstance: this.config.webInstance,
                webHost: web?.host,
                auraHost: this.host,
            });
            problems.forEach((p) => this.log.warn(`aura: ${p}`));
        }
    }

    // ── server-side PIN / admin security ────────────────────────────────────────

    /**
     * Prepare the on-disk vault (security.json in the instance data dir, NOT the
     * socket-readable files namespace), generate the token-signing secret once and
     * migrate any plaintext PIN that is still sitting in config.dashboard into it.
     * Runs early in onReady so the HTTP endpoints always find a ready vault.
     */
    _instanceDataDir() {
        let dir;
        try {
            dir = utils.getAbsoluteInstanceDataDir(this);
        } catch {
            const base =
                typeof utils.getAbsoluteDefaultDataDir === 'function' ? utils.getAbsoluteDefaultDataDir() : '.';
            dir = path.join(base, this.namespace);
        }
        try {
            fs.mkdirSync(dir, { recursive: true });
        } catch {
            /* exists */
        }
        return dir;
    }

    async _initPinVault() {
        const dir = this._instanceDataDir();
        // A vault made in this very start = a new installation (_decideOwnPort, #997).
        this._vaultCreatedNow = !fs.existsSync(path.join(dir, 'security.json'));
        // info.vaultRevision = time of the last vault write. Says nothing about the
        // content; an unlocked frontend re-reads its view (/pin/content) when it
        // moves — otherwise an MCP write into a protected tab only showed after F5.
        await this.setObjectNotExistsAsync('info.vaultRevision', {
            type: 'state',
            common: {
                name: 'Last change of the PIN vault (for unlocked frontends)',
                type: 'number',
                role: 'value.time',
                read: true,
                write: false,
                def: 0,
            },
            native: {},
        });
        this.vault = new VaultFile(dir, {
            onSave: () => {
                this.setStateAsync('info.vaultRevision', { val: Date.now(), ack: true }).catch(() => {});
                this._automationRegistry?.schedule();
            },
        });
        const data = this.vault.load();
        if (!data.serverSecret) {
            data.serverSecret = generateServerSecret();
            this.vault.save(data);
        }
        if (this.config.resetAdminPin === true) this._resetAdminPin(data);
        this._securityApi = createSecurityApi({
            vault: this.vault,
            log: this.log,
            restoreView: (key, content) => this._restoreProtectedView(key, content),
            onCodesChanged: () => this._syncPinCodes(),
            widgetCodeUsers: (id) => this._widgetCodeUsers(id),
            viewerOf: (req) => this._accessViewer(req),
            principals: () => this._accessPrincipals(),
            onAccessModeChanged: () => this._reapplyAccessMode(),
            webLogin: () => this._webLoginInfo(),
            // The browser that owns a client id (#844), for trusting a connected device.
            clientOwner: async (id) => {
                const st = await this.getStateAsync(`clients.${id}.info.deviceToken`);
                return st && st.val ? String(st.val) : '';
            },
            // One cookie per instance: cookies ignore the port, aura.0 and aura.1
            // on one host would otherwise log each other out.
            cookieName: `aura_admin_${this.instance ?? 0}`,
        });
        try {
            const st = await this.getStateAsync('config.dashboard');
            // Forced: stubs written before „show with a padlock“ changed follow it now.
            if (st && st.val) await this._enforcePinVault(st, { force: true });
            await this._warnWebLogin();
            // Views stored before PINs had names get one now (old links become shared PINs).
            await this._syncPinCodes();
        } catch (e) {
            this.log.warn(`aura: PIN vault init could not read config.dashboard — ${e.message}`);
        }
        this.log.debug(`aura: PIN vault ready (${dir})`);
    }

    /**
     * "Reset admin PIN on next start" in the instance settings: drop the
     * admin hash so the editor offers first-run setup again, and rotate the signing
     * secret so sessions opened with the old PIN end too. Section/tab PINs stay.
     * Only someone who may edit the instance object gets here — a state would let
     * any socket client (the frontend included) take over the admin area.
     * The flag is cleared by _syncOwnInstanceObject() right after, in the one write
     * of the instance object per start (which makes js-controller restart it once).
     */
    _resetAdminPin(data) {
        data.admin = null;
        data.serverSecret = generateServerSecret();
        // "ioBroker users only" refuses the admin PIN: the reset is also the way
        // back in when that login no longer works (#1091).
        const wasUsersOnly = accessModeOf(data) === 'iobroker';
        if (wasUsersOnly) data.accessMode = 'both';
        this.vault.save(data);
        const modeNote = wasUsersOnly ? '; access protection switched from "ioBroker users only" to "both"' : '';
        this.log.warn(`aura: admin PIN reset from the instance settings — set a new one in the admin area${modeNote}`);
    }

    /**
     * Apply a changed protection mode (#1091) to the stored dashboard: split the
     * restricted views out, or put them back for "PIN only".
     */
    async _reapplyAccessMode() {
        try {
            const st = await this.getStateAsync('config.dashboard');
            // Forced: the stubs are rebuilt even when nothing else changed, so
            // „show with a padlock“ reaches the views that are already split.
            if (st && st.val) await this._enforcePinVault(st, { force: true });
        } catch (e) {
            this.log.warn(`aura: could not apply the access mode: ${e.message}`);
        }
        await this._warnWebLogin();
    }

    /**
     * The web instance AURA is served under as /aura/ and whether it asks for a
     * login (#1091). The rules per ioBroker user only see a user behind one.
     *
     * @returns {Promise<{ instance: string | null, found: boolean, auth: boolean, port?: number, secure?: boolean }>} what the hint needs, and where /aura/ is served
     */
    async _webLoginInfo() {
        const id = String(this.config.webInstance || '').trim();
        const web = id ? await this._webInstanceNative() : null;
        const info = { instance: id || null, found: !!web, auth: !!(web && web.auth) };
        return web ? { ...info, port: web.port, secure: web.secure } : info;
    }

    /**
     * @returns {Promise<string>} the QR code for the ioBroker Visu app, empty when it cannot be made
     */
    async _visuAppCode() {
        try {
            return await buildVisuAppCode(
                {
                    getObject: (id) => this.getForeignObjectAsync(id),
                    getInstances: async (adapter) =>
                        Object.values(
                            (await this.getForeignObjectsAsync(`system.adapter.${adapter}.*`, 'instance')) || {},
                        ),
                    isAlive: async (id) => !!(await this.getForeignStateAsync(`system.adapter.${id}.alive`))?.val,
                    sendTo: (id, command, message) => this.sendToAsync(id, command, message, { timeout: 5000 }),
                    debug: (text) => this.log.debug(text),
                },
                String(this.config.webInstance || '').trim(),
            );
        } catch (e) {
            this.log.warn(`aura: cannot create the QR code for the Visu app: ${e?.message || e}`);
            return '';
        }
    }

    /** Log once per start or switch when a mode with users runs without any login. */
    async _warnWebLogin() {
        try {
            const mode = accessModeOf(this.vault.load());
            if (mode === 'pin') return;
            const w = await this._webLoginInfo();
            if (w.auth) return;
            const why = !w.instance
                ? 'no web instance is set'
                : !w.found
                  ? `the web instance "${w.instance}" does not exist`
                  : `the web instance "${w.instance}" has authentication off`;
            const effect =
                mode === 'iobroker'
                    ? 'nobody can log into the backend - "Reset admin PIN on next start" in the instance settings switches back to "both"'
                    : 'every viewer is anonymous, so what "visible for" restricts is shown to nobody';
            this.log.warn(`aura: access protection "${mode}" needs an ioBroker login, but ${why}: ${effect}`);
        } catch {
            /* only a hint */
        }
    }

    /**
     * Given a config.dashboard state value that still carries plaintext PINs, move
     * the protected sections/tabs into the vault and write the redacted copy back.
     * A no-op once the config is already redacted — that is the re-entrancy guard.
     */
    async _enforcePinVault(state, opts = {}) {
        if (!this.vault || !state || state.val == null) return;
        let parsed;
        try {
            parsed = JSON.parse(String(state.val));
        } catch {
            return;
        }
        // The state carries zustand's persist wrapper ({ state:{layouts}, version });
        // work on the inner config and re-wrap the redacted copy the same way.
        const { config, wrapped } = readStateConfig(parsed);
        if (!config) return;
        // The split works in place: what the state held, before it.
        const unchanged = JSON.stringify(parsed);
        const data = this.vault.load();
        const pinWork = hasPlaintextPin(config);
        // Visibility per user (#1091): a node with a rule, or an entry whose stub is gone.
        // In the mode "PIN only" the rules are not applied: what the vault still holds
        // goes back into the config, the rules stay on the nodes for a later switch.
        const usersOn = accessModeOf(data) !== 'pin';
        const held = Object.keys(data.access || {}).length > 0;
        const accessWork = usersOn ? (opts.force && held) || needsAccessSplit(config, data.access || {}) : held;
        if (!pinWork && !accessWork) return; // already clean → nothing to do

        // Work on the whole dashboard: a restricted view that arrives as its stub
        // (a frontend, an editor that has not read the vault) gets its stored node
        // back first. Otherwise the PIN split would not see the PIN views inside it
        // and drop their content from the vault.
        const full = held ? inflateAccess(config, data.access) : config;
        let publicConfig = full;
        if (pinWork) this._splitPinViews(full, data, (pc) => (publicConfig = pc));
        if (usersOn) this._splitAccessInto(publicConfig, data);
        else data.access = {};
        this.vault.save(data);
        const outValue = writeStateConfig(parsed, publicConfig, wrapped);
        const out = JSON.stringify(outValue);
        // A forced pass that changed nothing writes nothing: no reload in every browser.
        if (out === unchanged) return;
        await this.setStateAsync('config.dashboard', { val: out, ack: true });
        this.log.debug(
            `aura: config.dashboard redacted — ${Object.keys(data.sections || {}).length} protected view(s), ` +
                `${Object.keys(data.access || {}).length} restricted view(s) held server-side`,
        );
    }

    /**
     * The PIN half of _enforcePinVault: split the PIN views of `config` into
     * `data.sections` and hand the redacted copy to `setPublic`.
     *
     * @param {object} config inner config with plaintext PINs
     * @param {object} data the loaded vault, changed in place
     * @param {(publicConfig: object) => void} setPublic receives the redacted copy
     */
    _splitPinViews(config, data, setPublic) {
        // A locked widget that now sits in a view with its own PIN: put its vault
        // content back first, so the view's payload carries the real widget.
        inflateWidgetStubsInViews(config, data.sections || {});
        const { publicConfig, protected: prot } = splitDashboard(config);
        setPublic(publicConfig);
        // Data-loss guard: a view that arrived as a redacted stub (fromStub) has no
        // real widgets in this payload — reuse the content already in the vault so
        // setting/keeping a PIN on a stub never wipes what it was protecting.
        for (const p of prot) {
            if (p.fromStub && data.sections && data.sections[p.key]) {
                p.content = data.sections[p.key].content;
            } else if (p.scope === 'section') {
                // Tabs the editor knew only as stubs (added by the MCP meanwhile)
                // keep the content the vault holds for them.
                const prev = data.sections && data.sections[p.key];
                fillVaultKeptTabs(p.content, prev && prev.content);
            }
        }
        // Shown markers (#944) come from the real view, not from the stub it arrived as.
        exposeMarkers(publicConfig, prot);
        const { sections, unresolved } = buildVaultSections(prot, data.sections || {}, data.codes || {});
        const kept = keepStubEntries(publicConfig, sections, data.sections || {});
        if (kept.length) {
            this.log.debug(`aura: PIN vault — kept ${kept.length} view(s) saved as stub: ${kept.join(', ')}`);
        }
        if (unresolved.length) {
            // A "keep the current PIN" marker pointed at a PIN the vault does not
            // know (only reachable by hand-editing the state). Never drop the view's
            // content: restore it into the public copy, open, and warn.
            this.log.warn(
                `aura: PIN vault — ${unresolved.length} view(s) referenced an unknown stored PIN; left open: ${unresolved.join(', ')}`,
            );
            for (const key of unresolved) unredactView(publicConfig, config, key);
        }
        data.sections = sections;
        assignCodes(data);
        stampPinLengths(publicConfig, sections);
        stampPinCodes(publicConfig, sections);
    }

    /**
     * The visibility half of _enforcePinVault (#1091): take the restricted sections
     * and tabs out of `publicConfig` (in place) into `data.access`. PIN stubs inside
     * them get the same stamps as the public ones.
     *
     * @param {object} publicConfig inner config, after the PIN split
     * @param {object} data the loaded vault, changed in place
     */
    _splitAccessInto(publicConfig, data) {
        const { entries, lost } = splitAccess(publicConfig, data.access || {}, { showLocked: showLockedOf(data) });
        if (lost.length) {
            this.log.warn(
                `aura: ${lost.length} restricted view(s) arrived as an empty stub with no stored content — removed: ${lost.join(', ')}`,
            );
        }
        for (const e of Object.values(entries)) {
            const c = entryAsConfig(e);
            stampPinLengths(c, data.sections || {});
            stampPinCodes(c, data.sections || {});
        }
        data.access = entries;
    }

    /**
     * Restricted views of the vault (#1091), `{}` without a vault.
     *
     * @returns {Record<string, any>} `data.access`
     */
    _accessEntries() {
        if (!this.vault) return {};
        try {
            return this.vault.load().access || {};
        } catch {
            return {};
        }
    }

    /**
     * Dashboard content the vault holds — PIN views and restricted views — as one
     * root for the server's own walks (published widgets, payback, automations,
     * PIN users). They walk deep, so the shape only has to contain the nodes.
     *
     * @returns {object | null} the root, or null without a vault
     */
    _vaultContentRoot() {
        if (!this.vault) return null;
        try {
            const data = this.vault.load();
            return { ...(data.sections || {}), _access: data.access || {} };
        } catch {
            return null;
        }
    }

    /**
     * The MCP's write path (#1091): split the restricted views out of `layouts`
     * before they are written, so they never reach the socket-readable state.
     *
     * @param {unknown[]} layouts layouts as the MCP wants to store them
     * @returns {unknown[]} the layouts with stubs in place of restricted views
     */
    splitAccessLayouts(layouts) {
        if (!this.vault || !Array.isArray(layouts)) return layouts;
        // A copy: the caller may go on using its layouts after the write.
        const cfg = { layouts: JSON.parse(JSON.stringify(layouts)) };
        const data = this.vault.load();
        if (accessModeOf(data) === 'pin') return layouts;
        if (!needsAccessSplit(cfg, data.access || {})) return layouts;
        this._splitAccessInto(cfg, data);
        this.vault.save(data);
        return cfg.layouts;
    }

    /**
     * The layouts with every restricted view filled in from the vault — what the
     * MCP reads (#1091).
     *
     * @param {unknown[]} layouts layouts from the state
     * @returns {unknown[]} layouts with the stored nodes in place of the stubs
     */
    inflateAccessLayouts(layouts) {
        if (!Array.isArray(layouts)) return layouts;
        const entries = this._accessEntries();
        if (!Object.keys(entries).length) return layouts;
        return inflateAccess({ layouts }, entries).layouts;
    }

    /**
     * Who asks (#1091): the ioBroker user the web extension names in X-Aura-User,
     * believed only on a request over the local socket. Without a login — the own
     * port, web without authentication — the viewer has no user and sees only what
     * has no rule. The Aura admin session is checked by the security API itself.
     *
     * @param {import('node:http').IncomingMessage} req the request
     * @returns {Promise<{user: string | null, groups: string[], all: boolean, stateWrite: boolean}>} the viewer
     */
    async _accessViewer(req) {
        const raw = req && /** @type {any} */ (req)[VIA_IPC] ? req.headers[USER_HEADER] : undefined;
        const user = typeof raw === 'string' ? raw.trim().replace(/^system\.user\./, '') : '';
        if (!user) return { user: null, groups: [], all: false, stateWrite: false };
        const p = await this._accessPrincipals();
        const mine = p.groups.filter((g) => g.members.includes(user));
        const groups = mine.map((g) => g.id);
        const all = user === 'admin' || groups.includes(ADMIN_GROUP);
        return { user, groups, all, stateWrite: all || mine.some((g) => g.stateWrite) };
    }

    /**
     * ioBroker's users and groups, read at most every 30 s.
     *
     * @returns {Promise<{users: {id: string, name: string, enabled: boolean}[], groups: {id: string, name: string, members: string[], stateWrite: boolean}[]}>} users and groups, ids without prefix
     */
    async _accessPrincipals() {
        const now = Date.now();
        if (this._principalCache && now - this._principalCache.ts < 30000) return this._principalCache.value;
        const [users, groups] = await Promise.all([
            this.getForeignObjectsAsync('system.user.*', 'user').catch(() => ({})),
            this.getForeignObjectsAsync('system.group.*', 'group').catch(() => ({})),
        ]);
        const label = (/** @type {any} */ n, /** @type {string} */ id) =>
            (typeof n === 'string' ? n : n && (n[this._sysLanguage || 'en'] || n.en || n.de || Object.values(n)[0])) ||
            id;
        const value = {
            users: Object.entries(users || {})
                .filter(([id]) => id.startsWith('system.user.'))
                .map(([id, o]) => {
                    const bare = id.slice('system.user.'.length);
                    const c = /** @type {any} */ (o && o.common) || {};
                    return { id: bare, name: String(label(c.name, bare)), enabled: c.enabled !== false };
                }),
            groups: Object.entries(groups || {})
                .filter(([id]) => id.startsWith('system.group.'))
                .map(([id, o]) => {
                    const bare = id.slice('system.group.'.length);
                    const c = /** @type {any} */ (o && o.common) || {};
                    return {
                        id: bare,
                        name: String(label(c.name, bare)),
                        members: (Array.isArray(c.members) ? c.members : []).map((m) =>
                            String(m).replace(/^system\.user\./, ''),
                        ),
                        stateWrite: !!(c.acl && c.acl.state && c.acl.state.write),
                    };
                }),
        };
        this._principalCache = { ts: now, value };
        return value;
    }

    /**
     * Give every protected view a named PIN and mirror it — plus the keypad digit
     * count — onto the redacted stubs in `config.dashboard`. Runs at start (the
     * migration of views stored before PINs had names) and after a named PIN got
     * a new code. Writes only when something changed.
     */
    /**
     * Widgets that check a named PIN themselves (#1037: alarm widget with
     * `pinCheck: 'aura'`; any widget with `options.actionPin`) — as `widget:<id>`, so the vault refuses to delete a code
     * one of them still asks for. Walks the dashboard, group children, popups and
     * the content of PIN-protected views.
     *
     * @param {string} codeId named PIN id
     * @returns {Promise<string[]>} users of the code
     */
    async _widgetCodeUsers(codeId) {
        const roots = [];
        for (const id of ['config.dashboard', 'config.group-defs', 'config.popup-config']) {
            const st = await this.getStateAsync(id);
            if (st && typeof st.val === 'string' && st.val) {
                try {
                    roots.push(JSON.parse(st.val));
                } catch {
                    /* unreadable state: nothing to find there */
                }
            }
        }
        if (this.vault) {
            try {
                roots.push(this._vaultContentRoot() || {});
            } catch {
                /* vault unreadable: the sections are checked by codeUsers anyway */
            }
        }
        const users = new Set();
        const walk = (node, depth) => {
            if (!node || typeof node !== 'object' || depth > 40) {
                return;
            }
            if (Array.isArray(node)) {
                for (const x of node) {
                    walk(x, depth + 1);
                }
                return;
            }
            const o = node.options;
            if (node.type === 'alarm' && o && o.pinCheck === 'aura' && o.pinCode === codeId) {
                users.add(`widget:${node.id || '?'}`);
            }
            // PIN-guarded controls of any widget (options.actionPin).
            if (o && o.actionPin && typeof o.actionPin === 'object' && o.actionPin.pinCode === codeId) {
                users.add(`widget:${node.id || '?'}`);
            }
            for (const v of Object.values(node)) {
                if (v && typeof v === 'object') {
                    walk(v, depth + 1);
                }
            }
        };
        for (const r of roots) {
            walk(r, 0);
        }
        return [...users];
    }

    async _syncPinCodes() {
        if (!this.vault) return;
        const data = this.vault.load();
        let dirty = assignCodes(data);
        // PIN stubs inside restricted views (#1091) live in the vault, not in the state.
        for (const e of Object.values(data.access || {})) {
            const before = JSON.stringify(e.node);
            const c = entryAsConfig(e);
            stampPinLengths(c, data.sections || {});
            stampPinCodes(c, data.sections || {});
            if (JSON.stringify(e.node) !== before) dirty = true;
        }
        if (dirty) this.vault.save(data);
        const st = await this.getStateAsync('config.dashboard');
        if (!st || st.val == null) return;
        const parsed = JSON.parse(String(st.val));
        const { config, wrapped } = readStateConfig(parsed);
        if (!config) return;
        const before = JSON.stringify(config);
        stampPinLengths(config, data.sections || {});
        stampPinCodes(config, data.sections || {});
        if (JSON.stringify(config) === before) return;
        await this.setStateAsync('config.dashboard', {
            val: JSON.stringify(writeStateConfig(parsed, config, wrapped)),
            ack: true,
        });
    }

    /**
     * Put one view's vault payload back into `config.dashboard` and leave it open
     * — the „PIN entfernen“ half that needs the state. Called by the security API
     * before it forgets the entry; throwing keeps the entry, since it is the only
     * other copy of the content.
     *
     * Returns false when the config has no node for that key any more (a tab
     * deleted while it was protected) — then there is nothing to restore and the
     * caller may still drop the orphaned entry.
     */
    async _restoreProtectedView(key, content) {
        const st = await this.getStateAsync('config.dashboard');
        if (!st || st.val == null) return false;
        const parsed = JSON.parse(String(st.val));
        const { config, wrapped } = readStateConfig(parsed);
        if (!config) return false;
        if (!restoreView(config, key, content)) {
            // The view may sit inside a restricted section or tab (#1091): then it is
            // restored there, in the vault, and the state stays as it is.
            const data = this.vault ? this.vault.load() : null;
            for (const e of Object.values((data && data.access) || {})) {
                if (restoreView(entryAsConfig(e), key, content)) {
                    this.vault.save(data);
                    this.log.info(`aura: PIN vault — ${key} restored inside a restricted view (protection removed)`);
                    return true;
                }
            }
            return false;
        }
        const outValue = writeStateConfig(parsed, config, wrapped);
        await this.setStateAsync('config.dashboard', { val: JSON.stringify(outValue), ack: true });
        this.log.info(`aura: PIN vault — ${key} restored into config.dashboard (protection removed)`);
        return true;
    }

    /**
     * May this request use /proxy (or /proxyws) for `targetUrl`, and with which jar?
     *
     * - A valid `t` key (handed out by the rewriter) admits the request whatever
     *   the browser calls it — the sub-requests of a sandboxed page are all
     *   `cross-site`, without a Referer.
     * - Otherwise a cross-site request is a foreign page using the visitor's
     *   browser: refused, as before.
     * - Behind the web extension (`base` ≠ `/`) the page is sandboxed and its
     *   cookies live in the jar the `aura_pj` browser cookie names (made here
     *   on first use). On Aura's own port nothing changes: no sandbox, no jar.
     *
     * @param {import('node:http').IncomingMessage} req the request
     * @param {URL} targetUrl the proxy target
     * @param {string} base Aura's path prefix of this request
     * @returns {{jarId: string|null, sandboxed: boolean, setJarCookie: string|null, keyed: boolean} | null} null = refuse
     */
    _proxyAccess(req, targetUrl, base, pathKey = null) {
        const sandboxed = base !== '/';
        let t = pathKey;
        if (!t) {
            try {
                t = new URL(req.url || '/', 'http://localhost').searchParams.get('t');
            } catch {
                /* no key */
            }
        }
        const keyed = t ? this._proxyJar.verifyKey(t, targetOrigin(targetUrl)) : null;
        if (keyed) return { jarId: sandboxed ? keyed : null, sandboxed, setJarCookie: null, keyed: true };
        // The path form exists only with a key; a request that came past web's
        // login (lib/webExtension.js publicRoutes) only with a valid one.
        if (pathKey || req.headers['x-aura-public']) return null;
        if (isCrossSite(req)) return null;
        if (!sandboxed) return { jarId: null, sandboxed: false, setJarCookie: null, keyed: false };
        let jarId = this._proxyJar.jarFromCookieValue(readCookie(req, PROXY_JAR_COOKIE));
        let setJarCookie = null;
        if (!jarId) {
            jarId = this._proxyJar.newJarId();
            const secure = String(req.headers['x-forwarded-proto'] || '').startsWith('https') ? '; Secure' : '';
            setJarCookie = `${PROXY_JAR_COOKIE}=${this._proxyJar.jarCookieValue(jarId)}; Path=${base}; HttpOnly; SameSite=Lax${secure}`;
        }
        return { jarId, sandboxed: true, setJarCookie, keyed: false };
    }

    /**
     * `&t=<key>` for a URL the rewriter hands to a sandboxed page, '' without a jar.
     *
     * @param {string|null} jarId the page's jar
     * @param {string} absUrl the URL the page will request through the proxy
     */
    _proxyKeyParam(jarId, absUrl) {
        if (!jarId) return '';
        try {
            const u = new URL(absUrl);
            if (!/^(https?|wss?):$/.test(u.protocol)) return '';
            return `&t=${this._proxyJar.key(jarId, targetOrigin(u))}`;
        } catch {
            return '';
        }
    }

    /**
     * Root of the path-form proxy URLs for one target origin (see PROXY_PATH_RE),
     * '' without a jar (Aura's own port) or for a non-http(s) URL.
     *
     * @param {string|null} jarId the page's jar
     * @param {string} base Aura's path prefix
     * @param {string|URL} absUrl any URL of the target
     * @returns {string} `<base>proxy/<origin>/<key>`, without a trailing slash
     */
    _proxyPathRoot(jarId, base, absUrl) {
        if (!jarId) return '';
        try {
            const u = absUrl instanceof URL ? absUrl : new URL(absUrl);
            if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
            const origin = targetOrigin(u);
            return `${base}proxy/${encodeProxyOrigin(origin)}/${this._proxyJar.key(jarId, origin)}`;
        } catch {
            return '';
        }
    }

    /**
     * Where a client reaches the frontend, as options for lib/mcp/clientConfig's
     * resolveBaseUrl: the web instance's `/aura` without an own port (#997),
     * else the own port.
     *
     * @returns {Promise<{ customUrl?: string, port?: number, https?: boolean, pathPrefix?: string }>} the options
     */
    async _frontendBaseOptions() {
        const web = this._noOwnPort || isLoopbackOnly(this.config.bind) ? await this._webInstanceNative() : null;
        return mcpBaseOptions({
            customUrl: this.config.customUrl,
            port: ownPortNumber(this.config),
            https: !!this.config.secure,
            bind: this.config.bind,
            web,
            noOwnPort: !!this._noOwnPort,
        });
    }

    /** Dispatch a /api/aura/ request to the security API (see lib/security/apiHandler). */
    async handleSecurityApi(req, res, parsedUrl) {
        if (!this._securityApi) {
            if (!res.headersSent) res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'vault not ready' }));
            return;
        }
        return this._securityApi.handle(req, res, parsedUrl);
    }

    /**
     * Answer `/webfs/adapter/<name>/<file>` straight from the ioBroker file
     * storage (`<name>.admin`) instead of proxying it to the web adapter. See
     * parseAdapterAssetPath for why. Resolves `false` when the file is not
     * there, so the caller can still fall back to the proxy — the web adapter
     * may know paths aura does not (custom routes, other file roots).
     *
     * @param {{adapter: string, file: string}} asset parsed request path
     * @param {import('node:http').ServerResponse} res response to write to
     * @returns {Promise<boolean>} true when the response was written
     */
    async serveAdapterAsset(asset, res) {
        return this.serveStorageFile(`${asset.adapter}.admin`, asset.file, res);
    }

    /**
     * Answer a request with one file of the ioBroker file storage. Resolves
     * `false` when it is not there, so the caller can fall back to the proxy.
     *
     * @param {string} meta storage id (`pirate-weather.admin`, `sayit.0`)
     * @param {string} file path below it
     * @param {import('node:http').ServerResponse} res response to write to
     * @returns {Promise<boolean>} true when the response was written
     */
    async serveStorageFile(meta, file, res) {
        const asset = { file };
        let data;
        let mime;
        try {
            const raw = await this.readFileAsync(meta, file);
            // adapter-core resolves either { file, mimeType } or [ data, mimeType ]
            if (Array.isArray(raw)) [data, mime] = raw;
            else if (raw && typeof raw === 'object') ({ file: data, mimeType: mime } = raw);
            else data = raw;
        } catch {
            return false;
        }
        if (data === undefined || data === null) return false;
        const body = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
        if (!body.length) return false;
        const ct = MIME_TYPES[path.extname(asset.file).toLowerCase()] || mime || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'max-age=30' });
        res.end(body);
        return true;
    }

    /**
     * One HTTP probe against the socket backend. Returns a verdict object rather
     * than throwing, because "it refused the connection" is exactly the finding
     * the check wants to report. See lib/backendCheck.
     *
     * @param {object} at `{ host, port, secure, path }`
     * @returns {Promise<object>} `{ status, location, error }`
     */
    probeBackend(at) {
        return new Promise((resolve) => {
            let done = false;
            const finish = (v) => {
                if (!done) {
                    done = true;
                    resolve(v);
                }
            };
            try {
                const lib = at.secure ? https : http;
                const req = lib.request(
                    {
                        hostname: at.host,
                        port: at.port,
                        path: at.path,
                        method: 'GET',
                        timeout: 4000,
                        rejectUnauthorized: false,
                        headers: { 'user-agent': 'aura-backend-check' },
                    },
                    (res) => {
                        res.resume();
                        finish({ status: res.statusCode || 0, location: res.headers?.location || '' });
                    },
                );
                req.on('timeout', () => {
                    req.destroy();
                    finish({ status: 0, error: 'no answer within 4 s' });
                });
                req.on('error', (e) => finish({ status: 0, error: e.message }));
                req.end();
            } catch (e) {
                finish({ status: 0, error: e.message });
            }
        });
    }

    /**
     * Applies native.timeZone to the process (see lib/timeZone.js) and publishes the
     * zone in effect to info.timeZone, where the timer editor compares it with the
     * browser's zone.
     */
    _applyTimeZone() {
        const res = applyTimeZone(this.config.timeZone);
        if (res.invalid) {
            this.log.warn(`aura: unknown time zone "${res.invalid}" in the instance settings - using ${res.tz}`);
        }
        const label = `${res.tz} (${formatOffset(timeZoneOffsetMin(res.tz))})`;
        this.log.info(`aura: timers compute in ${label}${res.source === 'server' ? ', the server time zone' : ''}`);
        this._timeZone = res.tz;
        this.setStateAsync('info.timeZone', res.tz, true).catch(() => {
            /* the state may not exist yet on a very old instance */
        });
    }

    /**
     * Run the backend self-check and publish the verdict: the full report goes to
     * `info.backendCheck` (and into the config dialog on demand), every finding
     * that is not `ok` goes to the log with its hint. A misconfigured backend is
     * the single most common cause of "aura does not work" reports, and until now
     * it only ever produced one warn line nobody read.
     *
     * @param {object} [opts] options
     * @param {boolean} [opts.quiet] do not log, only return (used by the config button)
     * @returns {Promise<object>} the check result, see lib/backendCheck.runBackendCheck
     */
    async runBackendCheck(opts = {}) {
        let objects = {};
        try {
            objects = await this.getForeignObjectsAsync('system.adapter.*', 'instance');
        } catch (e) {
            this.log.debug(`aura: backend check could not read the instances (${e.message})`);
        }
        const alive = {};
        for (const id of Object.keys(objects)) {
            const short = id.replace(/^system\.adapter\./, '');
            const name = objects[id]?.common?.name;
            if (name !== 'web' && name !== 'socketio') continue;
            try {
                const st = await this.getForeignStateAsync(`${id}.alive`);
                if (st) alive[short] = !!st.val;
            } catch {
                /* alive stays unknown */
            }
        }
        let version = '';
        try {
            version = require('./package.json').version;
        } catch {
            /* ignore */
        }
        const result = await buildBackendReport({
            objects,
            config: this.config,
            alive,
            server: {
                port: ownPortNumber(this.config),
                bind: listenAddress(this.config.bind) || '',
                https: !!this._httpsActive,
                httpsWanted: !!this.config.secure,
                listening: !!this._httpServer?.listening,
                off: !!this._noOwnPort,
                redirect: !!this._portRedirect && !!this._httpServer?.listening,
                web: this.config.webInstance || '',
                sharedWith: this._webSharedWith || '',
            },
            probe: (at) => this.probeBackend(at),
            ownReact: !!reactEsmFile('/lib/esm/react-19.js'),
            meta: {
                version,
                checkedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
                timeZone: this._timeZone
                    ? `${this._timeZone} (${formatOffset(timeZoneOffsetMin(this._timeZone))})`
                    : '',
            },
        });

        try {
            await this.setStateAsync('info.backendCheck', result.text, true);
        } catch {
            /* the state may not exist yet on a very old instance */
        }
        if (!opts.quiet) {
            for (const f of result.findings) {
                if (f.level === 'ok' || f.level === 'info') {
                    this.log.debug(`aura: backend check — ${f.title}`);
                    continue;
                }
                const line = `aura: backend check — ${f.title}${f.hint ? ` → ${f.hint}` : ''}`;
                if (f.level === 'error') this.log.error(line);
                else this.log.warn(line);
            }
            // a note (pure WebSockets, the old port forwarding) is nothing to look into
            if (result.level === 'ok' || result.level === 'info') this.log.debug('aura: backend check passed');
            else {
                this.log.info(
                    'aura: open the aura instance settings and press "Check backend" for the full report ' +
                        `(also in ${this.namespace}.info.backendCheck)`,
                );
            }
        }
        return result;
    }

    /**
     * The proxy's own experience of the backend. A 404 on `/webfs/...` means the
     * instance behind the socket port does not serve what a widget asked for —
     * exactly the case of #519, where the user saw "load error" and nothing else.
     * Warned once per path prefix, and at most a handful of times, so a broken
     * dashboard cannot flood the log.
     *
     * @param {string} backendPath the path as sent to the backend
     * @param {number} status the status the backend answered with
     * @param {string} hostPort the backend address, for the message
     * @param {string} [error] transport error, when there was no answer at all
     */
    _noteBackendResponse(backendPath, status, hostPort, error) {
        if (!error && (status < 400 || status === 401 || status === 403)) return;
        this._backendNotices = this._backendNotices || new Set();
        if (this._backendNotices.size >= 8) return;
        const key = `${status}:${String(backendPath).split('/').slice(0, 3).join('/')}`;
        if (this._backendNotices.has(key)) return;
        this._backendNotices.add(key);
        const what = error ? `could not be reached (${error})` : `answered ${status}`;
        this.log.warn(
            `aura: the backend at ${hostPort} ${what} for ${backendPath} — a widget asked for this file and ` +
                'will show a load error. Check the web instance in the aura settings ("Check backend").',
        );
    }

    async startHttpServer() {
        const port = ownPortNumber(this.config);
        const useHttps = !!this.config.secure;

        const backend = await this.resolveSocketBackend();
        this._socketTarget = backend;
        const socketHost = backend.host;
        // A picked instance brings its own port; only the port mode falls back to
        // the number in the configuration.
        const socketPort = backend.port || this.config.socketPort || 8082;
        const socketSecure = backend.found ? backend.secure : !!this.config.socketSecure;
        const socketHostPort = formatHostPort(socketHost, socketPort);
        // Only forward X-Forwarded-For to the socket backend for engine.io modes
        // (classic socket.io / forceWebSockets), which establish the session inline.
        // For usePureWebSockets the backend relies on the connection looking like
        // localhost; forwarding the real IP breaks the session ("No sid found" on
        // every ping). When no backend was detected, stay conservative and don't
        // forward (works for every mode, just logs localhost). See lib/backendCheck.
        const socketSendForwardedFor = backend.found && !backend.pureWs;
        if (backend.found) {
            const proto = socketSecure ? 'https' : 'http';
            const mode = backend.pureWs ? 'pure-ws (iobroker.ws)' : 'socket.io';
            const extra = backend.conflicts.length ? ` (other matches ignored: ${backend.conflicts.join(', ')})` : '';
            this.log.debug(
                `aura: socket.io backend ${proto}://${socketHostPort} (via ${backend.id}, ${mode}, X-Forwarded-For ${socketSendForwardedFor ? 'on' : 'off'})${extra}`,
            );
        } else {
            this.log.warn(
                `aura: no enabled web/socketio instance found for ${backend.mode === 'instance' ? backend.wanted : `port ${socketPort}`} — proxying to ${socketHostPort}`,
            );
        }

        // Pipe a request through to the socket backend (the ioBroker web adapter)
        // — cookies and all, so authenticated web instances keep working.
        const proxyToWebBackend = (req, res, backendPath) => {
            const socketLib = socketSecure ? https : http;
            const fwdHeaders = { ...req.headers, host: socketHostPort };
            if (socketSendForwardedFor) applyForwardedHeaders(fwdHeaders, req);
            const proxyReq = socketLib.request(
                {
                    hostname: socketHost,
                    port: socketPort,
                    path: backendPath,
                    method: req.method,
                    headers: fwdHeaders,
                    timeout: 30000,
                    rejectUnauthorized: false,
                },
                (proxyRes) => {
                    this._noteBackendResponse(backendPath, proxyRes.statusCode, socketHostPort);
                    res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
                    proxyRes.pipe(res, { end: true });
                },
            );
            proxyReq.on('timeout', () => {
                proxyReq.destroy();
                if (!res.headersSent) {
                    res.writeHead(504);
                    res.end('Proxy timeout');
                }
            });
            proxyReq.on('error', (e) => {
                this._noteBackendResponse(backendPath, 502, socketHostPort, e.message);
                if (!res.headersSent) {
                    res.writeHead(502);
                    res.end(`Proxy error: ${e.message}`);
                }
            });
            req.pipe(proxyReq, { end: true });
        };

        // ── File-system helpers ──────────────────────────────────────────────────
        const fsRootsConfig = Array.isArray(this.config.fsRoots)
            ? this.config.fsRoots
                  .filter((r) => r && r.path)
                  .map((r) => ({ label: String(r.label || r.path), path: path.resolve(String(r.path)) }))
            : [];

        const insideRoots = (abs) => fsRootsConfig.some((r) => abs === r.path || abs.startsWith(r.path + path.sep));
        const resolveSafePath = (rawPath) => {
            const abs = path.resolve(rawPath);
            if (!insideRoots(abs)) throw Object.assign(new Error('path outside allowed roots'), { statusCode: 403 });
            return abs;
        };
        // Slideshow folder lists with capture dates (#848); created on first use.
        const mediaLibrary = () =>
            (this._mediaLibrary ??= createMediaLibrary({
                dataDir: this._instanceDataDir(),
                isAllowed: insideRoots,
                log: this.log,
                timers: adapterTimers(this),
            }));

        // Icons are served from our own origin (see lib/iconCache.js): the public
        // Iconify hosts are blocked by mobile tracker blockers and unreachable
        // from kiosk devices without internet, which left widgets iconless (#636).
        // What the cache holds is mirrored into info.iconCache so an offline
        // installation can see which icons its devices will get (#290).
        await this.setObjectNotExistsAsync('info.iconCache', {
            type: 'state',
            common: {
                name: 'Icons the adapter serves from its own cache (JSON: total, per prefix count + names, updatedAt)',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });
        const publishIconCache = (summary) => {
            try {
                this.setState('info.iconCache', JSON.stringify(summary), true);
            } catch (e) {
                this.log.debug(`aura: info.iconCache not written — ${e.message}`);
            }
        };
        const iconCache = createIconCache({
            dir: this._instanceDataDir(),
            log: this.log,
            onChange: publishIconCache,
            timers: adapterTimers(this),
        });
        publishIconCache(iconCache.summary());
        // Icons of installed ioBroker icon adapters (#716) — served from their
        // own storage, never bundled or re-hosted by Aura.
        const adapterIcons = createAdapterIcons({ source: ioBrokerIconSource(this), log: this.log });
        // RSS/Atom feeds of the news widget (#854), fetched and cached server-side.
        const feedProxy = createFeedProxy({ log: this.log });
        // Online voice for devices without speechSynthesis (Fully / Android WebView, #834).
        const ttsProxy = createTtsProxy({ log: this.log, enabled: () => this.config.speechOnlineTts !== false });

        const handler = (req, res) => {
            let parsedUrl;
            try {
                parsedUrl = new URL(req.url, 'http://localhost');
            } catch {
                res.writeHead(400);
                res.end();
                return;
            }
            const { pathname } = parsedUrl;
            const base = requestBase(req);

            // Discovery probes must never reach the SPA fallback. An unknown path
            // without a file extension is answered with index.html and status 200,
            // so a client asking /.well-known/oauth-authorization-server got
            // "<!doctype html>" where it expected JSON and died on JSON.parse —
            // which is exactly what stops mcp-remote (Claude Desktop) from
            // connecting. A plain 404 is the honest answer: /mcp authenticates
            // with a static token, there is no authorization server to find. (#612)
            if (handleAuthDiscovery(pathname, res, req.method)) {
                return;
            }

            if (iconCache.handle(req, res, parsedUrl)) {
                return;
            }
            if (adapterIcons.handle(req, res, parsedUrl)) {
                return;
            }
            // Proxy and file routes answer only Aura's own pages, not a foreign web
            // page driving a visitor's browser (lib/proxyGuard.js). A sandboxed
            // proxied page is cross-site too; its URLs carry a key for /proxy only.
            if (
                (pathname === '/feed' || pathname.startsWith('/feed/') || pathname.startsWith('/fs/')) &&
                isCrossSite(req)
            ) {
                res.writeHead(403);
                res.end('Cross-site request refused');
                return;
            }
            if (feedProxy.handle(req, res, parsedUrl)) {
                return;
            }
            if (ttsProxy.handle(req, res, parsedUrl)) {
                return;
            }

            // A device coming from the old port, before web's login (lib/portRedirect.js).
            if (pathname === '/handoff' && (req.method === 'GET' || req.method === 'HEAD')) {
                res.writeHead(200, {
                    'Content-Type': 'text/html; charset=utf-8',
                    'Cache-Control': 'no-store',
                    'X-Content-Type-Options': 'nosniff',
                });
                res.end(req.method === 'HEAD' ? undefined : receiverPage());
                return;
            }

            // MCP endpoint for AI assistants. Off unless enabled in the instance
            // config, and it refuses everything without a token — this server has
            // no authentication of its own, so an open /mcp would hand the whole
            // dashboard configuration to anyone who can reach the port.
            if (pathname === '/mcp') {
                if (!this.config.mcpEnabled) {
                    res.writeHead(404);
                    res.end('Not found');
                    return;
                }
                handleMcpRequest(req, res, {
                    adapter: this,
                    token: this.config.mcpToken,
                    mode: this.config.mcpMode || 'read',
                    version: require('./package.json').version || '',
                }).catch((err) => {
                    this.log.warn(`aura: MCP request failed — ${err.message}`);
                    if (!res.headersSent) {
                        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                    }
                    res.end(JSON.stringify({ error: String(err.message || err) }));
                });
                return;
            }

            const proxyPathForm = pathname.startsWith('/proxy/') ? PROXY_PATH_RE.exec(pathname) : null;
            if (pathname === '/proxy' || proxyPathForm) {
                let urlParam = parsedUrl.searchParams.get('url');
                /** key of a path-form request, null for `?url=` */
                let pathKey = null;
                if (proxyPathForm) {
                    const origin = decodeProxyOrigin(proxyPathForm[1]);
                    if (!origin) {
                        res.writeHead(400);
                        res.end('Invalid proxy URL');
                        return;
                    }
                    urlParam = origin + (proxyPathForm[3] || '/') + parsedUrl.search;
                    pathKey = proxyPathForm[2];
                }
                if (!urlParam) {
                    res.writeHead(400);
                    res.end('Missing url parameter');
                    return;
                }

                let targetUrl;
                try {
                    targetUrl = new URL(urlParam);
                    if (!['http:', 'https:'].includes(targetUrl.protocol)) throw new Error('Only http/https allowed');
                } catch (e) {
                    res.writeHead(400);
                    res.end(`Invalid proxy URL: ${e.message}`);
                    return;
                }
                if (isBlockedHost(targetUrl.hostname)) {
                    res.writeHead(403);
                    res.end('Proxy target not allowed');
                    return;
                }
                const access = this._proxyAccess(req, targetUrl, base, pathKey);
                if (!access) {
                    res.writeHead(403);
                    res.end('Cross-site request refused');
                    return;
                }
                const { jarId, sandboxed, setJarCookie, keyed } = access;
                const sign = (/** @type {string} */ abs) => this._proxyKeyParam(jarId, abs);
                // fetch/XHR of a sandboxed page come from an opaque origin (`Origin:
                // null`), so for the browser every one of them is cross-origin and
                // needs CORS. The key already proves the page is one of ours, for
                // this target only — the proxy answers for the target.
                const corsFor = keyed && req.headers.origin === 'null';
                if (corsFor && req.method === 'OPTIONS' && req.headers['access-control-request-method']) {
                    res.writeHead(204, {
                        'Access-Control-Allow-Origin': 'null',
                        'Access-Control-Allow-Credentials': 'true',
                        'Access-Control-Allow-Methods': String(req.headers['access-control-request-method']),
                        'Access-Control-Allow-Headers': String(req.headers['access-control-request-headers'] || ''),
                        'Access-Control-Max-Age': '600',
                        Vary: 'Origin',
                    });
                    res.end();
                    return;
                }

                const lib = targetUrl.protocol === 'https:' ? https : http;
                const fwdHeaders = buildFwdHeaders(req);
                fwdHeaders['Referer'] = `${targetUrl.origin}/`;
                // The browser's cookies are the shared origin's (the web session,
                // Aura's admin cookie) — never the target's business. Behind the
                // extension the target's own cookies come from the jar; on Aura's
                // own port the browser still holds them, minus Aura's and web's.
                delete fwdHeaders['Cookie'];
                const cookie = jarId ? this._proxyJar.header(jarId, targetUrl) : foreignCookies(req.headers.cookie);
                if (cookie) fwdHeaders['Cookie'] = cookie;

                const reqOptions = {
                    hostname: targetUrl.hostname,
                    port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
                    path: targetUrl.pathname + targetUrl.search,
                    method: req.method,
                    timeout: PROXY_TIMEOUT_MS,
                    headers: fwdHeaders,
                    rejectUnauthorized: false,
                    lookup: guardedLookup,
                };

                const proxyReq = lib.request(reqOptions, (proxyRes) => {
                    /** Response headers for the browser: jar instead of Set-Cookie, sandbox behind the extension. */
                    const outHeaders = () => {
                        const rh = buildHeaders(proxyRes.headers);
                        if (jarId) {
                            this._proxyJar.store(jarId, targetUrl, proxyRes.headers['set-cookie']);
                            delete rh['set-cookie'];
                        }
                        if (sandboxed && !isInertMedia(proxyRes.headers['content-type'])) {
                            rh['content-security-policy'] = PROXY_SANDBOX_CSP;
                        }
                        if (setJarCookie) rh['set-cookie'] = setJarCookie;
                        if (corsFor) {
                            for (const k of Object.keys(rh))
                                if (k.toLowerCase().startsWith('access-control-')) delete rh[k];
                            rh['access-control-allow-origin'] = 'null';
                            rh['access-control-allow-credentials'] = 'true';
                            rh['access-control-expose-headers'] = Object.keys(proxyRes.headers).join(', ');
                            rh['vary'] = 'Origin';
                        }
                        return rh;
                    };
                    const st = proxyRes.statusCode || 200;
                    if ([301, 302, 303, 307, 308].includes(st) && proxyRes.headers.location) {
                        const absLocation = new URL(proxyRes.headers.location, targetUrl.toString()).toString();
                        const rh = outHeaders();
                        // A path-form page stays in the path form (a login's redirect
                        // to the app), else WebKit would land on `?url=` again.
                        const locRoot = pathKey ? this._proxyPathRoot(jarId, base, absLocation) : '';
                        if (locRoot) {
                            const lu = new URL(absLocation);
                            rh['location'] = `${locRoot}${lu.pathname}${lu.search}${lu.hash}`;
                        } else {
                            rh['location'] = `${base}proxy?url=${encodeURIComponent(absLocation)}${sign(absLocation)}`;
                        }
                        res.writeHead(st, rh);
                        res.end();
                        proxyRes.resume();
                        return;
                    }

                    const ct = (proxyRes.headers['content-type'] || '').toLowerCase();
                    const isHtml = ct.includes('text/html');
                    const isCss = ct.includes('text/css');

                    if (isHtml || isCss) {
                        const resHeaders = outHeaders();
                        delete resHeaders['content-length'];
                        bufferResponse(proxyRes)
                            .then((buf) => {
                                const charset = (ct.match(/charset=([^\s;]+)/) || [])[1] || 'utf-8';
                                const enc = charset.toLowerCase() === 'utf-8' ? 'utf8' : 'latin1';
                                let text = buf.toString(enc);
                                text = isHtml
                                    ? rewriteHtml(text, targetUrl.toString(), base, {
                                          sign,
                                          pathRoot: this._proxyPathRoot(jarId, base, targetUrl),
                                          pathForm: !!pathKey,
                                          sandbox: sandboxed
                                              ? { cookies: jarId ? this._proxyJar.scriptCookies(jarId, targetUrl) : '' }
                                              : null,
                                      })
                                    : rewriteCss(text, targetUrl.toString(), base, sign);
                                res.writeHead(proxyRes.statusCode || 200, resHeaders);
                                res.end(text, enc);
                            })
                            .catch((e) => {
                                if (!res.headersSent) res.writeHead(502);
                                res.end(`Proxy rewrite error: ${e.message}`);
                            });
                    } else {
                        res.writeHead(st, outHeaders());
                        proxyRes.pipe(res, { end: true });
                    }
                });

                proxyReq.on('timeout', () => {
                    proxyReq.destroy();
                    if (!res.headersSent) {
                        res.writeHead(504);
                        res.end('Proxy timeout');
                    }
                });
                proxyReq.on('error', (e) => {
                    if (!res.headersSent) {
                        res.writeHead(/** @type {NodeJS.ErrnoException} */ (e).code === 'EAURABLOCKED' ? 403 : 502);
                        res.end(`Proxy error: ${e.message}`);
                    }
                });
                req.pipe(proxyReq, { end: true });
                return;
            }

            // ── File-system routes ────────────────────────────────────────────────
            if (pathname.startsWith('/fs/')) {
                const fsPath = parsedUrl.searchParams.get('path') || '';

                if (pathname === '/fs/roots') {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(fsRootsConfig));
                    return;
                }

                if (pathname === '/fs/list') {
                    if (!fsPath) {
                        res.writeHead(400);
                        res.end('Missing path parameter');
                        return;
                    }
                    let abs;
                    try {
                        abs = resolveSafePath(fsPath);
                    } catch (e) {
                        res.writeHead(e.statusCode || 500);
                        res.end(e.message);
                        return;
                    }
                    fs.readdir(abs, { withFileTypes: true }, (err, entries) => {
                        if (err) {
                            res.writeHead(err.code === 'ENOENT' ? 404 : 500);
                            res.end(err.message);
                            return;
                        }
                        const items = entries.map((ent) => {
                            let size = null,
                                mtime = null,
                                mime = null;
                            if (!ent.isDirectory()) {
                                try {
                                    const st = fs.statSync(path.join(abs, ent.name));
                                    size = st.size;
                                    mtime = st.mtimeMs;
                                } catch {
                                    /* ignore */
                                }
                                const rawMime =
                                    MIME_TYPES[path.extname(ent.name).toLowerCase()] || 'application/octet-stream';
                                mime = rawMime.split(';')[0].trim();
                            }
                            return { name: ent.name, isDir: ent.isDirectory(), size, mtime, mime };
                        });
                        items.sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name)));
                        const parent = fsRootsConfig.some((r) => r.path === abs) ? null : path.dirname(abs);
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ path: abs, parent, entries: items }));
                    });
                    return;
                }

                if (pathname === '/fs/media') {
                    if (!fsPath) {
                        res.writeHead(400);
                        res.end('Missing path parameter');
                        return;
                    }
                    let abs;
                    try {
                        abs = resolveSafePath(fsPath);
                    } catch (e) {
                        res.writeHead(e.statusCode || 500);
                        res.end(e.message);
                        return;
                    }
                    const recursive = parsedUrl.searchParams.get('recursive') === '1';
                    fs.promises
                        .stat(abs)
                        .then((st) => {
                            if (!st.isDirectory()) {
                                res.writeHead(400);
                                res.end('path is not a directory');
                                return;
                            }
                            return mediaLibrary()
                                .list(abs, recursive)
                                .then((body) => {
                                    res.writeHead(200, {
                                        'Content-Type': 'application/json',
                                        'Cache-Control': 'no-store',
                                    });
                                    res.end(JSON.stringify(body));
                                });
                        })
                        .catch((/** @type {NodeJS.ErrnoException} */ e) => {
                            if (res.headersSent) return;
                            res.writeHead(e.code === 'ENOENT' ? 404 : 500);
                            res.end(e.message);
                        });
                    return;
                }

                if (pathname === '/fs/read') {
                    if (!fsPath) {
                        res.writeHead(400);
                        res.end('Missing path parameter');
                        return;
                    }
                    let abs;
                    try {
                        abs = resolveSafePath(fsPath);
                    } catch (e) {
                        res.writeHead(e.statusCode || 500);
                        res.end(e.message);
                        return;
                    }
                    const streamFile = (finalPath) => {
                        const ct = MIME_TYPES[path.extname(finalPath).toLowerCase()] || 'application/octet-stream';
                        let st;
                        try {
                            st = fs.statSync(finalPath);
                        } catch (e) {
                            res.writeHead(e.code === 'ENOENT' ? 404 : 500);
                            res.end(e.message);
                            return;
                        }
                        // Validators let a slideshow that shows the same photos again
                        // revalidate with a 304 instead of loading them anew; byte ranges
                        // are what <video> asks for, and Safari plays no mp4 without (#848).
                        const etag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
                        const headers = {
                            'Content-Type': ct,
                            'Cache-Control': 'max-age=30',
                            'Accept-Ranges': 'bytes',
                            ETag: etag,
                            'Last-Modified': new Date(st.mtimeMs).toUTCString(),
                        };
                        if (req.headers['if-none-match'] === etag) {
                            res.writeHead(304, headers);
                            res.end();
                            return;
                        }
                        const range = parseRange(req.headers.range, st.size);
                        if (range === 'unsatisfiable') {
                            res.writeHead(416, { ...headers, 'Content-Range': `bytes */${st.size}` });
                            res.end();
                            return;
                        }
                        const stream = range
                            ? fs.createReadStream(finalPath, { start: range.start, end: range.end })
                            : fs.createReadStream(finalPath);
                        stream.on('open', () => {
                            if (range) {
                                res.writeHead(206, {
                                    ...headers,
                                    'Content-Range': `bytes ${range.start}-${range.end}/${st.size}`,
                                    'Content-Length': range.end - range.start + 1,
                                });
                            } else {
                                res.writeHead(200, { ...headers, 'Content-Length': st.size });
                            }
                            if (req.method === 'HEAD') {
                                stream.destroy();
                                res.end();
                                return;
                            }
                            stream.pipe(res);
                        });
                        stream.on('error', (/** @type {NodeJS.ErrnoException} */ e) => {
                            if (!res.headersSent) {
                                res.writeHead(e.code === 'ENOENT' ? 404 : 500);
                                res.end(e.message);
                            }
                        });
                    };
                    fs.lstat(abs, (err, lstat) => {
                        if (err) {
                            res.writeHead(err.code === 'ENOENT' ? 404 : 500);
                            res.end(err.message);
                            return;
                        }
                        if (lstat.isDirectory()) {
                            res.writeHead(400);
                            res.end('path is a directory');
                            return;
                        }
                        if (lstat.isSymbolicLink()) {
                            fs.realpath(abs, (err2, real) => {
                                if (err2) {
                                    res.writeHead(500);
                                    res.end(err2.message);
                                    return;
                                }
                                const ok = fsRootsConfig.some(
                                    (r) => real === r.path || real.startsWith(r.path + path.sep),
                                );
                                if (!ok) {
                                    res.writeHead(403);
                                    res.end('symlink outside whitelist');
                                    return;
                                }
                                streamFile(real);
                            });
                        } else {
                            streamFile(abs);
                        }
                    });
                    return;
                }

                res.writeHead(404);
                res.end('Unknown fs endpoint');
                return;
            }

            // Security API: server-side admin login + PIN unlock. Kept ahead of the
            // SPA fallback so an unknown /api path returns JSON 404, not index.html.
            if (pathname === '/api/aura' || pathname.startsWith('/api/aura/')) {
                this.handleSecurityApi(req, res, parsedUrl).catch((err) => {
                    this.log.warn(`aura: security API crashed — ${err.message}`);
                    if (!res.headersSent) {
                        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                    }
                    res.end(JSON.stringify({ error: 'internal error' }));
                });
                return;
            }

            // `/webfs/<path>` serves paths that exist on the ioBroker web adapter
            // but not on aura's own server. Adapters publish assets as relative
            // paths — sonos album art (`sonos/coverImage/<ip>.png`), pirate-weather
            // icons (`/adapter/pirate-weather/icons/…`) — so widgets resolve such
            // image DPs to `/webfs/…`, hitting aura's origin. `/adapter/<name>/…`
            // is answered from the file storage directly (see serveAdapterAsset),
            // everything else is piped to the socket backend (default :8082).
            // A bare `/adapter/<name>/…` is answered the same way, for free HTML
            // that references adapter files directly (see webFsPath, #885).
            const webAdapterPrefixes = ['/socket.io', '/echarts', '/lib'];
            const reactEsm = req.method === 'GET' || req.method === 'HEAD' ? reactEsmFile(pathname) : null;
            // The web extension asked for it because web has no copy (before 9.2.0):
            // handing it back to web would come straight back here.
            const reactFromExt = !!req.headers['x-aura-react-fallback'];
            const reactMissing = () => {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('not found');
            };
            if (reactEsm) {
                serveReactEsm(reactEsm, res, req.method, String(req.headers['accept-encoding'] || ''), () =>
                    reactFromExt ? reactMissing() : proxyToWebBackend(req, res, req.url),
                );
                return;
            }
            if (reactFromExt && /^\/lib\/esm\/react-1[89]\.js$/.test(pathname)) {
                reactMissing();
                return;
            }
            const webfsPath = webFsPath(pathname);
            const isWebFs = webfsPath !== null;
            if (isWebFs || webAdapterPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
                // Strip the `/webfs` prefix so the backend receives the real web path.
                const backendPath = pathname.startsWith('/webfs') ? req.url.slice('/webfs'.length) || '/' : req.url;
                // Adapter assets live in the objects DB, which aura can read on its
                // own — no detour over the web adapter, and no dependency on the
                // configured socket port pointing at a file-serving instance (#519).
                const asset = isWebFs && req.method === 'GET' ? parseAdapterAssetPath(webfsPath) : null;
                // Sound files of an instance's storage (SayIt's tts.mp3, #834) likewise.
                const audio = isWebFs && req.method === 'GET' && !asset ? parseStorageAudioPath(webfsPath) : null;
                if (asset || audio) {
                    const fallback = () => {
                        if (!res.headersSent) proxyToWebBackend(req, res, backendPath);
                    };
                    (asset ? this.serveAdapterAsset(asset, res) : this.serveStorageFile(audio.meta, audio.file, res))
                        .then((served) => {
                            if (!served) fallback();
                        })
                        .catch(() => fallback());
                    return;
                }
                proxyToWebBackend(req, res, backendPath);
                return;
            }

            const isSecure = req.socket.encrypted === true || req.headers['x-forwarded-proto'] === 'https';
            const serve = (startPageName = '') =>
                serveStatic(
                    pathname,
                    res,
                    req.headers.host,
                    isSecure,
                    this.config.socketUrl || '',
                    this.namespace,
                    base,
                    parsedUrl.search,
                    req.method,
                    String(req.headers['accept-encoding'] || ''),
                    startPageName,
                );
            const start = pathname === '/' || pathname === '/index.html' ? startRoute(parsedUrl.search) : '';
            if (!start) {
                serve();
                return;
            }
            // The page of an app with its own start page carries its name (#1149).
            this.getStateAsync('config.dashboard').then(
                (st) => serve(appName(start, st && st.val)),
                () => serve(appName(start, null)),
            );
        };

        let server;
        let httpsActive = false;
        if (useHttps) {
            try {
                if (!this.config.certPublic || !this.config.certPrivate) {
                    throw new Error('certPublic and certPrivate must be selected in adapter config');
                }
                this.log.debug(
                    `aura: loading certificates — public="${this.config.certPublic}" private="${this.config.certPrivate}" chained="${this.config.certChained || ''}"`,
                );
                let certificates;
                /** @type {any} */
                let rawResult;
                if (typeof this.getCertificatesAsync === 'function') {
                    rawResult = await this.getCertificatesAsync(
                        this.config.certPublic,
                        this.config.certPrivate,
                        this.config.certChained || '',
                    );
                    this.log.debug(
                        `aura: getCertificatesAsync raw result keys: ${Object.keys(rawResult || {}).join(', ')}`,
                    );
                    // Some adapter-core versions resolve with [certificates, letsEncrypt] array
                    if (Array.isArray(rawResult)) {
                        certificates = rawResult[0];
                    } else {
                        certificates = rawResult?.certificates ?? rawResult;
                    }
                } else {
                    certificates = await new Promise((resolve, reject) => {
                        this.getCertificates(
                            this.config.certPublic,
                            this.config.certPrivate,
                            this.config.certChained || '',
                            (err, certs) => (err ? reject(err) : resolve(certs)),
                        );
                    });
                }
                this.log.debug(
                    `aura: certificates object keys: ${Object.keys(certificates || {}).join(', ')} | key=${certificates?.key ? `present (${String(certificates.key).length} chars)` : 'MISSING'} cert=${certificates?.cert ? `present (${String(certificates.cert).length} chars)` : 'MISSING'}`,
                );
                if (!certificates?.key || !certificates?.cert) {
                    throw new Error(
                        `certificates loaded but key/cert are empty (got keys: ${Object.keys(certificates || {}).join(', ') || 'none'})`,
                    );
                }
                server = https.createServer(certificates, handler);
                httpsActive = true;
            } catch (e) {
                this.log.error(`aura: HTTPS startup failed (${e.message}) — falling back to HTTP`);
                server = http.createServer(handler);
            }
        } else {
            server = http.createServer(handler);
        }

        const onUpgrade = (req, socket, _head) => {
            let parsedUrl;
            try {
                parsedUrl = new URL(req.url, 'http://localhost');
            } catch {
                return;
            }
            const isClassicSocketIo = parsedUrl.pathname.startsWith('/socket.io/');
            const isPureWs = parsedUrl.pathname === '/';
            if (isClassicSocketIo || isPureWs) {
                const wsScheme = socketSecure ? 'wss' : 'ws';
                let targetReqUrl = req.url;
                // Pure web sockets (@iobroker/ws): the server (ioBroker.ws.server)
                // closes any root WS upgrade that arrives without a non-empty `sid`
                // query param ("No sid found" → 501 invalid sid → close after 500ms →
                // the client reconnects every ~5s). The client always sends
                // ?sid=<Date.now()>, but a reverse proxy in front of aura can drop or
                // empty the query on the root path. Guarantee a sid so the connection
                // is accepted; the server only requires it to be non-empty (auth
                // setups use the session cookie regardless). Classic socket.io is
                // untouched — its sid is issued by the engine.io handshake under
                // /socket.io/.
                let injected = false;
                if (isPureWs && !parsedUrl.searchParams.get('sid')) {
                    const sid = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
                    const base = req.url.split('?')[0] || '/';
                    const rest = parsedUrl.search
                        ? parsedUrl.search.replace(/^\?/, '').replace(/(^|&)sid=([^&]*)/, '')
                        : '';
                    const extra = rest.replace(/^&/, '');
                    targetReqUrl = `${base}?sid=${sid}${extra ? `&${extra}` : ''}`;
                    injected = true;
                }
                // Diagnostic (debug-level): shows what the backend actually receives
                // for each WS upgrade — useful when chasing "No sid found" / protocol
                // mismatches. Enable the adapter's debug log level to see it.
                this.log.debug(
                    `aura: WS upgrade in="${parsedUrl.pathname}" pure=${isPureWs} sid=${parsedUrl.searchParams.has('sid') ? 'present' : 'none'} injected=${injected} -> "${String(targetReqUrl).split('?')[0]}"`,
                );
                proxyWebSocket(
                    req,
                    socket,
                    `${wsScheme}://${socketHostPort}${targetReqUrl}`,
                    this.log,
                    socketSendForwardedFor,
                );
                return;
            }
            if (parsedUrl.pathname !== '/proxyws') return;
            const targetWsUrl = parsedUrl.searchParams.get('url');
            if (!targetWsUrl) {
                socket.destroy();
                return;
            }
            let wsHost = '';
            try {
                wsHost = new URL(targetWsUrl).hostname;
            } catch {
                /* proxyWebSocket answers 400 */
            }
            let wsAccess = null;
            try {
                wsAccess = this._proxyAccess(req, new URL(targetWsUrl), requestBase(req));
            } catch {
                /* proxyWebSocket answers 400 */
            }
            if ((!wsAccess && wsHost) || (wsHost && isBlockedHost(wsHost))) {
                socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
                socket.destroy();
                return;
            }
            // Same cookie rule as /proxy: the jar behind the extension, else the
            // browser's minus Aura's and web's own.
            let wsCookie = '';
            try {
                wsCookie =
                    wsAccess && wsAccess.jarId
                        ? this._proxyJar.header(wsAccess.jarId, new URL(targetWsUrl))
                        : foreignCookies(req.headers.cookie);
            } catch {
                /* invalid URL — proxyWebSocket answers 400 */
            }
            proxyWebSocket(req, socket, targetWsUrl, this.log, true, true, wsCookie);
        };
        server.on('upgrade', onUpgrade);

        const bindAddr = listenAddress(this.config.bind);
        server.on('error', (/** @type {NodeJS.ErrnoException} */ e) => {
            if (e.code === 'EADDRINUSE') {
                this._portHolders(port, bindAddr).then((holders) => {
                    const who = holders.length
                        ? `${holders.join(', ')} ${holders.length === 1 ? 'uses' : 'use'} it`
                        : 'another aura instance or service is listening on this port';
                    this.log.error(
                        `aura: port ${port} is already in use — ${who}. Change "Port" in the instance configuration to a free value (default 8095) and restart.`,
                    );
                });
                this.setState('info.connection', false, true);
            } else {
                this.log.error(`aura: server error: ${e.message}`);
            }
        });

        // The MCP client block needs the protocol that is actually in use — HTTPS
        // can fail at startup and fall back to HTTP, so config.secure would lie.
        this._httpsActive = httpsActive;
        this._httpServer = null;
        const ipcOk = await this._startIpcServer(handler, onUpgrade);
        // No own port (#997): the local socket is the only way in, the web
        // extension serves everything under <web>/aura/.
        this._noOwnPort = false;
        this._portRedirect = false;
        // A web instance serves ONE Aura instance under /aura/ (the one it loaded
        // first, lib/webExtension.js) - the other one is not reached there.
        this._webSharedWith = '';
        if (this.config.webInstance) {
            this._webSharedWith = (await this._webInstancesOfOtherAura(true)).get(this.config.webInstance) || '';
        }
        if (this._webSharedWith) {
            this.log.warn(
                `aura: ${this.config.webInstance} is also chosen by ${this._webSharedWith} — a web instance serves one Aura instance as <web>/aura/, the other one is not reached there. Choose another web instance for one of them (the web log names the one that stays off)`,
            );
        }
        if (this.config.ownPort === false) {
            const why = await this._ownPortStillNeeded(ipcOk);
            if (!why) {
                this._noOwnPort = true;
                this.log.info(`aura: no port of its own — reachable through ${this.config.webInstance} as <web>/aura/`);
                this._logMcpState(`<${this.config.webInstance}>/aura/mcp`);
                if (this.config.portRedirect === true) {
                    // Transition (step 10): the old port only moves devices over.
                    this._listenMovedPort(server, handler, onUpgrade, port, bindAddr);
                    return;
                }
                this.runBackendCheck().catch((e) => this.log.debug(`aura: backend check failed (${e.message})`));
                return;
            }
            this.log.warn(`aura: the own port is switched off, but ${why} — opening port ${port} anyway`);
        } else {
            this.log.info(
                `aura: the own port ${port} is deprecated — Aura is also reachable through a web instance (<web>/aura/); switch the port off in the instance settings once nothing points at it any more`,
            );
        }
        await this._checkBind(port, bindAddr);
        server.listen(port, bindAddr, () => {
            const where = bindAddr ? `${bindAddr}:${port}` : `port ${port}`;
            const only = isLoopbackOnly(this.config.bind)
                ? ' — not reachable in the network, only through the web instance (/aura/)'
                : '';
            this.log.info(`aura: ${httpsActive ? 'HTTPS' : 'HTTP'} server listening on ${where}${only}`);
            // A wrong socket port is the most common cause of "aura does not work":
            // check it once, here, where the answer is still cheap to act on.
            this.runBackendCheck().catch((e) => this.log.debug(`aura: backend check failed (${e.message})`));
            this._logMcpState(`/mcp on port ${port}`);
        });
        this._httpServer = server;
    }

    /**
     * The old own port as a forward only (#997, step 10, lib/portRedirect.js): a
     * page load gets the hand-over page to `<web>/aura/`, the ioBroker socket is
     * still passed through for dashboards left open, everything else is gone.
     *
     * @param {import('node:http').Server} server the server of the old port
     * @param {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void} handler Aura's full handler
     * @param {(req: import('node:http').IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => void} onUpgrade Aura's full upgrade handler
     * @param {number} port the old port
     * @param {string|undefined} bindAddr where to listen
     */
    _listenMovedPort(server, handler, onUpgrade, port, bindAddr) {
        this._portRedirect = true;
        /** @type {Map<string, number>} address → last time it was logged */
        const seen = new Map();
        const moved = createMovedHandler({
            full: handler,
            target: async () => {
                const web = await this._webInstanceNative();
                return web ? { port: Number(web.port) || 8082, secure: !!web.secure, auth: !!web.auth } : null;
            },
            port,
            onVisit: (ip, proxied) => {
                const now = Date.now();
                const key = proxied ? `proxy:${proxied}` : ip;
                if ((seen.get(key) || 0) > now - 3600_000) {
                    return;
                }
                if (seen.size > 500) {
                    seen.clear();
                }
                seen.set(key, now);
                if (proxied) {
                    // the forward would point at <that host>:<web port>, which a proxy does not pass
                    this.log.warn(
                        `aura: ${proxied} reaches the old port ${port} through a reverse proxy — not forwarded, the page tells the visitor what to change. Point the proxy at ${this.config.webInstance} (its port, whole host, WebSockets on) instead of port ${port}`,
                    );
                    return;
                }
                this.log.info(
                    `aura: ${ip || 'a device'} still opened the old port ${port} — forwarded to ${this.config.webInstance} (<web>/aura/). Switch "forward the old port" off once no device comes this way any more`,
                );
            },
        });
        server.removeAllListeners('request');
        server.on('request', moved);
        server.removeListener('upgrade', onUpgrade);
        server.on('upgrade', (req, socket, head) => {
            let pathname = '';
            try {
                pathname = new URL(req.url || '/', 'http://localhost').pathname;
            } catch {
                /* destroyed below */
            }
            if (isSocketUpgrade(pathname)) {
                onUpgrade(req, socket, head);
                return;
            }
            socket.destroy();
        });
        this._checkBind(port, bindAddr).then(() =>
            server.listen(port, bindAddr, () => {
                this.log.info(
                    `aura: the old port ${port} only forwards to ${this.config.webInstance} (<web>/aura/) and takes each device's settings along — a transition, removed with the own port in a coming major version`,
                );
                this.runBackendCheck().catch((e) => this.log.debug(`aura: backend check failed (${e.message})`));
            }),
        );
        this._httpServer = server;
    }

    /**
     * Say once at start whether the MCP endpoint is usable.
     *
     * @param {string} where where it answers, for the log
     */
    _logMcpState(where) {
        if (!this.config.mcpEnabled) {
            return;
        }
        if (this.config.mcpToken) {
            this.log.info(
                `aura: MCP endpoint available at ${where} — an AI assistant can ` +
                    `change your dashboard through it; every write is backed up to ${this.namespace}.backups`,
            );
        } else {
            // Enabled but unusable is worse than disabled, because nothing
            // else in this server would refuse the request.
            this.log.warn(
                'aura: MCP is enabled but no token is set — every request is rejected. ' +
                    'Set the token in the adapter configuration.',
            );
        }
    }

    /**
     * The local endpoint for the web adapter extension (lib/ipcEndpoint.js, #997):
     * the same routes as the TCP server, on a Unix socket / named pipe instead of
     * a port. Plain HTTP - the connection never leaves this machine, and SSL is
     * the web instance's business. Failing here only costs the extension its
     * preferred route; it then keeps using the TCP port — and without an own
     * port (#997) the caller opens it after all.
     *
     * @param {import('node:http').RequestListener} handler the request handler of the TCP server
     * @param {(req: import('node:http').IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => void} onUpgrade its upgrade handler
     * @returns {Promise<boolean>} whether the socket is listening
     */
    _startIpcServer(handler, onUpgrade) {
        let where = null;
        let settle = (/** @type {boolean} */ _ok) => {};
        const done = new Promise((resolve) => {
            settle = (ok) => {
                settle = () => {};
                resolve(ok);
            };
        });
        try {
            const dataRoot = defaultDataRoot();
            const legacy = legacySocketPath(this.namespace, dataRoot);
            if (legacy) {
                removeStaleSocket(legacy);
            }
            where = ipcPath(this.namespace, dataRoot);
            if (!where) {
                this.log.debug('aura: no ioBroker data directory - no local socket for the web extension');
                return Promise.resolve(false);
            }
            if (!isPipe(where)) {
                fs.mkdirSync(path.dirname(where), { recursive: true });
            }
            removeStaleSocket(where);
            // Requests over this socket come from the web extension (#1091, VIA_IPC).
            const ipc = http.createServer((req, res) => {
                /** @type {any} */ (req)[VIA_IPC] = true;
                handler(req, res);
            });
            ipc.on('upgrade', onUpgrade);
            ipc.on('error', (/** @type {NodeJS.ErrnoException} */ e) => {
                this.log.warn(
                    `aura: local socket ${where} for the web extension failed (${e.code || e.message}) - it keeps using the TCP port`,
                );
                settle(false);
            });
            ipc.listen(where, () => {
                if (!isPipe(where)) {
                    try {
                        // Only the ioBroker user (web runs as the same) may connect.
                        fs.chmodSync(where, 0o600);
                    } catch {
                        /* filesystem without modes */
                    }
                }
                this.log.info(`aura: local socket for the web extension: ${where}`);
                settle(true);
            });
            this._ipcServer = ipc;
        } catch (e) {
            this.log.warn(`aura: local socket ${where || ''} for the web extension not started (${e.message})`);
            settle(false);
        }
        return done;
    }

    // Build the common.states map for the navigate selector from the persisted
    // dashboard config. Hierarchy: layout → section ("Bereich") → tab.
    //   multi-section layout → key "<layoutSlug>/<sectionSlug>/<tabSlug>"
    //   single-section layout → key "<layoutSlug>/<tabSlug>" (shorter form)
    // Disabled tabs are skipped (they are hidden in the frontend anyway).
    _buildNavigateStates(dashboardRaw) {
        const states = {};
        try {
            const parsed = JSON.parse(dashboardRaw);
            // Restricted views (#1091) are targets too: a script may send a device there.
            const layouts = /** @type {any[]} */ (
                this.inflateAccessLayouts(parsed && parsed.state && parsed.state.layouts)
            );
            if (!Array.isArray(layouts)) return states;
            for (const layout of layouts) {
                const layoutSlug = layout && layout.slug;
                if (!layoutSlug || !Array.isArray(layout.sections)) continue;
                const layoutName = layout.name || layoutSlug;
                const multi = layout.sections.length > 1;
                for (const section of layout.sections) {
                    if (!section || !Array.isArray(section.tabs)) continue;
                    const sectionSlug = section.slug || section.id;
                    const sectionName = section.name || sectionSlug;
                    for (const tab of section.tabs) {
                        if (!tab || tab.disabled) continue;
                        const tabSlug = tab.slug || tab.id;
                        if (!tabSlug) continue;
                        if (multi) {
                            states[`${layoutSlug}/${sectionSlug}/${tabSlug}`] =
                                `${layoutName} / ${sectionName} / ${tab.name || tabSlug}`;
                        } else {
                            states[`${layoutSlug}/${tabSlug}`] = `${layoutName} / ${tab.name || tabSlug}`;
                        }
                    }
                }
            }
        } catch {
            /* malformed config → empty dropdown */
        }
        return states;
    }

    // Refresh the common.states of every navigate.target selector (global + each
    // client) from the current dashboard config. Cheap to call on startup, on a
    // dashboard config change, and after a new client registers.
    // Replace common.states fully (extendObject deep-merges and would keep stale
    // keys for views/tabs that were deleted or renamed). No-op if unchanged.
    async _setTargetStates(objId, states) {
        const obj = await this.getObjectAsync(objId);
        if (!obj || obj.type !== 'state') return;
        obj.common = obj.common || /** @type {ioBroker.StateCommon} */ ({});
        // Repair the role on objects created before the fix: role 'value' rejects
        // a writable string (E1009/E1011). The selector is a writable text DP.
        const roleWrong = obj.common.role !== 'text';
        const statesChanged = JSON.stringify(obj.common.states) !== JSON.stringify(states);
        if (!roleWrong && !statesChanged) return;
        obj.common.role = 'text';
        obj.common.states = states;
        await this.setObjectAsync(objId, obj);
    }

    /**
     * IDs of all known clients, enumerated over the `clients.<id>` channels.
     * Anchored on the channel — every client has one, whichever relay created it.
     * The backfills used to enumerate over `.navigate.url` and therefore skipped
     * exactly the clients that were missing it (#532).
     */
    async _listClientIds() {
        const view = await this.getObjectViewAsync('system', 'channel', {
            startkey: `${this.namespace}.clients.`,
            endkey: `${this.namespace}.clients.￿`,
        });
        const ids = [];
        for (const row of (view && view.rows) || []) {
            // aura.0.clients.<id> — exactly four segments, so the info / navigate /
            // popup sub-channels of a client are skipped.
            const parts = row.id.split('.');
            if (parts.length === 4) ids.push(parts[3]);
        }
        return ids;
    }

    /**
     * Client ids for the per-minute idle ticks, read at most every 10 minutes.
     * The ticks used `getStatesAsync('clients.*.idle.*')`: a wildcard in the middle
     * of the id makes js-controller enumerate every object in the database (a full
     * SCAN), several times a minute — on jsonl installs that alone is a steady load
     * on the controller. Clients registering or being deleted drop the cache.
     */
    async _cachedClientIds() {
        const c = this._clientIdCache;
        if (c && Date.now() - c.at < 10 * 60 * 1000) return c.ids;
        const ids = await this._listClientIds();
        this._clientIdCache = { ids, at: Date.now() };
        return ids;
    }

    /** Reads the given relative ids of every client in one states-DB request. */
    async _readClientStates(suffixes) {
        const ids = [];
        for (const cId of await this._cachedClientIds()) {
            for (const s of suffixes) ids.push(`${this.namespace}.clients.${cId}.${s}`);
        }
        if (!ids.length) return {};
        return (await this.getForeignStatesAsync(ids)) || {};
    }

    /**
     * Create the per-client object tree. Idempotent, and called from the register relay,
     * the resolution relay (every connect) and the startup backfill alike, so a client
     * always ends up with the full tree even if one of those paths never ran.
     * Returns true when the tree was incomplete, so callers can skip follow-up work.
     */
    async _ensureClientTree(cId, displayName) {
        const base = `clients.${cId}`;
        if (this._clientIdCache && !this._clientIdCache.ids.includes(cId)) this._clientIdCache = null;
        // navigate.url is the sentinel: it is created together with the rest of the tree
        // and never on its own. Datapoints added later need their own backfill.
        if (await this.getObjectAsync(`${base}.navigate.url`)) return false;
        const name = displayName || defaultClientName(cId);

        await this.setObjectNotExistsAsync(base, { type: 'channel', common: { name }, native: {} });
        await this.setObjectNotExistsAsync(`${base}.info`, {
            type: 'channel',
            common: { name: 'Info' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.info.lastSeen`, {
            type: 'state',
            common: { name: 'Last Seen', type: 'number', role: 'date', read: true, write: false, def: 0 },
            native: {},
        });
        await this._alignCommon(`${base}.info.lastSeen`, { write: false });
        await this.setObjectNotExistsAsync(`${base}.info.resolutionWidth`, {
            type: 'state',
            common: {
                name: 'Screen resolution width',
                type: 'number',
                role: 'value',
                unit: 'px',
                read: true,
                write: false,
                def: 0,
            },
            native: {},
        });
        await this._alignCommon(`${base}.info.resolutionWidth`, { write: false });
        await this.setObjectNotExistsAsync(`${base}.info.resolutionHeight`, {
            type: 'state',
            common: {
                name: 'Screen resolution height',
                type: 'number',
                role: 'value',
                unit: 'px',
                read: true,
                write: false,
                def: 0,
            },
            native: {},
        });
        await this._alignCommon(`${base}.info.resolutionHeight`, { write: false });
        await this.setObjectNotExistsAsync(`${base}.info.userAgent`, {
            type: 'state',
            common: { name: 'User agent', type: 'string', role: 'text', read: true, write: true, def: '' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.navigate`, {
            type: 'channel',
            common: { name: 'Navigation' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.navigate.url`, {
            type: 'state',
            common: { name: 'Navigate', type: 'string', role: 'url', read: true, write: true, def: '' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.navigate.target`, {
            type: 'state',
            common: {
                name: 'Navigate to view/tab (select)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
                states: {},
            },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.popup`, {
            type: 'channel',
            common: { name: 'Popups' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.popup.open`, {
            type: 'state',
            common: {
                name: 'Open a popup view (name, id or JSON {view,dp,title,width,height})',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this._ensureClientPopupCloseDp(cId);
        await this._ensureClientMessageDps(cId);
        await this._ensureIdleReturnDps(cId);
        await this._ensureIdleStateDps(cId);
        await this._ensureSpeechDps(cId);
        // Last: its default value is what the frontend waits for before it writes
        // heartbeat and idle state — every other datapoint has to exist by then.
        await this.setObjectNotExistsAsync(`${base}.info.name`, {
            type: 'state',
            common: { name: 'Client Name', type: 'string', role: 'text', read: true, write: true, def: name },
            native: {},
        });
        this.log.debug(`[clients] completed object tree for ${cId}`);
        return true;
    }

    /** clients.<id>.info.deviceToken — added after the tree, so it carries its own backfill (#844). */
    async _ensureClientDeviceTokenDp(cId) {
        await this.setObjectNotExistsAsync(`clients.${cId}.info.deviceToken`, {
            type: 'state',
            common: {
                name: 'Device token (browser that owns this client id)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
    }

    /** Keep the client channel's name in sync with clients.<id>.info.name. */
    async _setClientChannelName(cId, name) {
        const base = `clients.${cId}`;
        try {
            const obj = await this.getObjectAsync(base);
            if (!obj || !name || obj.common?.name === name) return;
            await this.extendObjectAsync(base, { common: { name } });
        } catch {
            /* object vanished mid-rename */
        }
    }

    /**
     * Delete a client's whole object tree (clients.<id> and everything below it).
     *
     * The list of datapoints per client keeps growing — messages.* arrived with #429 —
     * so the ids are enumerated instead of spelled out: an unlisted leftover kept the
     * client visible in the object tree, which looked exactly like "delete does not
     * work" (#624). Children go first so no parent is removed while it still has any.
     */
    async _deleteClientTree(cId) {
        this._clientIdCache = null;
        const base = `${this.namespace}.clients.${cId}`;
        const ids = new Set([base]);
        for (const type of ['state', 'channel', 'folder', 'device']) {
            try {
                const view = await this.getObjectViewAsync('system', type, {
                    startkey: `${base}.`,
                    endkey: `${base}.￿`,
                });
                for (const row of (view && view.rows) || []) ids.add(row.id);
            } catch {
                /* view unavailable → the known ids below still get us most of the way */
            }
        }
        // Renaming a half-built client writes info.name via setState even though no
        // object exists; delObject leaves that orphan value behind, and the stale name
        // would keep the frontend from ever re-registering (#532). Such values are
        // invisible to the object view, hence the explicit list.
        for (const known of [
            'info.name',
            'info.lastSeen',
            'info.resolutionWidth',
            'info.resolutionHeight',
            'idle.active',
            'idle.enabled',
            'speech.playing',
            'speech.lastResult',
        ]) {
            ids.add(`${base}.${known}`);
        }
        // Deepest first, so clients.<id> is the last object to go.
        const ordered = [...ids].sort((a, b) => b.split('.').length - a.split('.').length || b.localeCompare(a));
        this.log.info(`[clients] deleting client: ${base} (${ordered.length} objects)`);
        for (const objId of ordered) {
            try {
                await this.delForeignObjectAsync(objId);
            } catch {
                /* ignore missing */
            }
            try {
                await this.delForeignStateAsync(objId);
            } catch {
                /* not a state, or already gone */
            }
        }
        this.log.info(`[clients] deleted: ${base}`);
    }

    /**
     * Re-derive everything that depends on the dashboard config: the navigate
     * selector dropdowns, the per-client object trees, and the per-layout message
     * datapoints. Called on startup, after a client registers, and whenever
     * config.dashboard changes.
     */
    async _syncNavigateTargets() {
        try {
            const st = await this.getStateAsync('config.dashboard');
            const raw = st && st.val ? String(st.val) : '';
            const states = this._buildNavigateStates(raw);
            await this._setTargetStates('navigate.target', states);
            for (const cId of await this._listClientIds()) {
                try {
                    // Doubles as the backfill for clients whose tree is incomplete.
                    await this._ensureClientTree(cId);
                    // Reported values, read-only for users — also on trees created before.
                    for (const dp of ['info.lastSeen', 'info.resolutionWidth', 'info.resolutionHeight']) {
                        await this._alignCommon(`clients.${cId}.${dp}`, { write: false });
                    }
                    // Unconditional: _ensureClientTree short-circuits on an existing
                    // navigate.url, so a client from before the messages channel
                    // existed would never be reached from there (#429).
                    await this._ensureClientMessageDps(cId);
                    // Same story for the idle-return controls (#638).
                    await this._ensureIdleReturnDps(cId);
                    // And for the idle state (#822).
                    await this._ensureIdleStateDps(cId);
                    // And for the speech output (#834).
                    await this._ensureSpeechDps(cId);
                    // And for popup.close (#861).
                    await this._ensureClientPopupCloseDp(cId);
                    await this._setTargetStates(`clients.${cId}.navigate.target`, states);
                } catch {
                    /* ignore a client object that vanished mid-sync */
                }
            }
            await this._syncLayoutMessageDps(raw);
        } catch (e) {
            this.log.warn(`[navigate] sync targets failed: ${e.message}`);
        }
    }

    // ── Messages (issue #429) ─────────────────────────────────────────────────

    /** Archive mechanics — instance settings, edited in the ioBroker instance config. */
    _messageConfig() {
        const size = Number(this.config?.messageHistorySize);
        const days = Number(this.config?.messageRetentionDays);
        return {
            historySize:
                Number.isFinite(size) && size > 0
                    ? Math.min(size, MESSAGE_HISTORY_SIZE_MAX)
                    : MESSAGE_HISTORY_SIZE_DEFAULT,
            retentionDays: Number.isFinite(days) && days >= 0 ? days : MESSAGE_RETENTION_DAYS_DEFAULT,
        };
    }

    /**
     * Presentation defaults for messages that do not spell every field out.
     *
     * Lives in the `config.messageDefaults` datapoint rather than in the instance
     * config: Aura's own admin (Admin → Meldungen) edits it, and both sides read
     * the same value — the adapter for normalization, the frontend for the one
     * field that is purely a rendering concern (maxVisible). Cached because
     * _normalizeMessage runs per message; refreshed by the state subscription.
     */
    _messageDefaults() {
        const d = this._messageDefaultsCache || {};
        const num = (v, min, max, fallback) => {
            const n = Number(v);
            return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
        };
        const durations = d.durations && typeof d.durations === 'object' ? d.durations : {};
        return {
            position: MESSAGE_POSITIONS.includes(d.position) ? d.position : MESSAGE_DEFAULT_POSITION,
            durations: {
                info: num(durations.info, 0, 86400, MESSAGE_DEFAULT_DURATION.info),
                success: num(durations.success, 0, 86400, MESSAGE_DEFAULT_DURATION.success),
                warning: num(durations.warning, 0, 86400, MESSAGE_DEFAULT_DURATION.warning),
                error: num(durations.error, 0, 86400, MESSAGE_DEFAULT_DURATION.error),
            },
            width: num(d.width, 0, 4000, 0),
            transparency: num(d.transparency, 0, 95, 0),
            appearance: MESSAGE_APPEARANCES.includes(d.appearance) ? d.appearance : 'bar',
            align: MESSAGE_ALIGNS.includes(d.align) ? d.align : 'left',
            showTime: d.showTime === true,
            timeFormat: MESSAGE_TIME_FORMATS.includes(d.timeFormat) ? d.timeFormat : MESSAGE_DEFAULT_TIME_FORMAT,
            errorsRequireAck: d.errorsRequireAck === true,
            // Severities read out by the devices that show them (#834).
            speakSeverities: Array.isArray(d.speakSeverities)
                ? d.speakSeverities.filter((s) => MESSAGE_SEVERITIES.includes(s))
                : [],
        };
    }

    /** Re-read config.messageDefaults into the cache. Tolerates a missing/broken DP. */
    async _loadMessageDefaults(raw) {
        try {
            let text = raw;
            if (text === undefined) {
                const st = await this.getStateAsync('config.messageDefaults');
                text = st && st.val ? String(st.val) : '';
            }
            const parsed = text ? JSON.parse(String(text)) : {};
            this._messageDefaultsCache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (e) {
            this.log.warn(`[messages] config.messageDefaults unreadable, using built-in defaults: ${e.message}`);
            this._messageDefaultsCache = {};
        }
    }

    /**
     * Parse and normalize one payload written to a `messages.send` datapoint.
     * Returns null when the payload is unusable (the caller still clears the DP).
     *
     * A value that does not start with `{` is taken as the message body, so the
     * simplest case stays a one-liner in Blockly.
     *
     * `origin` supplies the implicit target and is one of
     *   { kind: 'global' } · { kind: 'client', clientId } · { kind: 'layout', slug }
     * An explicit `target` inside the JSON always wins over the implicit one.
     */
    _normalizeMessage(raw, origin = { kind: 'global' }) {
        const text = typeof raw === 'string' ? raw.trim() : '';
        if (!text) return null;

        let src;
        if (text.startsWith('{')) {
            try {
                src = JSON.parse(text);
            } catch (e) {
                this.log.warn(`[messages] ignoring invalid JSON payload: ${e.message}`);
                return null;
            }
            if (!src || typeof src !== 'object' || Array.isArray(src)) {
                this.log.warn('[messages] ignoring payload: expected a JSON object');
                return null;
            }
        } else {
            src = { text };
        }

        const str = (v, max = MESSAGE_STR_MAX) => {
            if (typeof v !== 'string') return undefined;
            const s = v.trim();
            return s ? s.slice(0, max) : undefined;
        };
        const clamp = (v, min, max) => {
            const n = Number(v);
            if (!Number.isFinite(n)) return undefined;
            return Math.max(min, Math.min(max, n));
        };

        const defaults = this._messageDefaults();
        const severity = MESSAGE_SEVERITIES.includes(src.severity) ? src.severity : 'info';
        // "Errors always need confirming" is an admin-wide switch; a payload can opt in
        // per message but not opt out of it.
        const requireAck = src.requireAck === true || (defaults.errorsRequireAck && severity === 'error');

        // Auto-close is tri-state: an explicit number wins (0 = stays open), otherwise
        // the severity default. A message that demands a confirmation never expires.
        const explicitDuration = clamp(src.durationSec, 0, 86400);
        const durationSec = requireAck ? 0 : (explicitDuration ?? defaults.durations[severity]);

        const actions = Array.isArray(src.actions)
            ? src.actions
                  .slice(0, MESSAGE_ACTIONS_MAX)
                  .map((a) => {
                      const label = str(a && a.label, 80);
                      const dp = str(a && a.dp, 256);
                      if (!label || !dp) return null;
                      return {
                          label,
                          dp,
                          // Kept as a string; the frontend parses it to bool/number/string
                          // exactly like every other "value to write" field in Aura.
                          value: a.value === undefined || a.value === null ? '' : String(a.value).slice(0, 256),
                          close: a.close !== false,
                      };
                  })
                  .filter(Boolean)
            : undefined;

        // Implicit target from the datapoint that was written; explicit wins.
        const target = {};
        if (origin.kind === 'client' && origin.clientId) target.clients = [String(origin.clientId)];
        if (origin.kind === 'layout' && origin.slug) target.layout = String(origin.slug);
        const rawTarget = src.target && typeof src.target === 'object' && !Array.isArray(src.target) ? src.target : {};
        if (Array.isArray(rawTarget.clients)) {
            const clients = rawTarget.clients
                .map((c) => str(c, 128))
                .filter(Boolean)
                .slice(0, MESSAGE_TARGET_CLIENTS_MAX);
            if (clients.length) target.clients = clients;
        }
        if (str(rawTarget.layout, 128)) target.layout = str(rawTarget.layout, 128);
        if (str(rawTarget.tab, 128)) target.tab = str(rawTarget.tab, 128);

        this._messageSeq = ((this._messageSeq || 0) + 1) % 1e6;
        const ts = Date.now();

        const msg = {
            id: str(src.id, MESSAGE_ID_MAX) || `m${ts.toString(36)}-${this._messageSeq.toString(36)}`,
            ts,
            severity,
            read: false,
            durationSec,
            requireAck,
            position: MESSAGE_POSITIONS.includes(src.position) ? src.position : defaults.position,
            priority: clamp(src.priority, 0, 100) ?? 0,
            persist: src.persist !== false,
        };

        const title = str(src.title, MESSAGE_TITLE_MAX);
        if (title) msg.title = title;
        const body = str(src.text);
        if (body) msg.text = body;
        const html = str(src.html);
        if (html) msg.html = html;
        const image = str(src.image, 2000);
        if (image) msg.image = image;
        const icon = str(src.icon, 128);
        if (icon) msg.icon = icon;
        const view = str(src.view, 128);
        if (view) msg.view = view;
        const dp = str(src.dp, 256);
        if (dp) msg.dp = dp;

        // Size and transparency fall back to the admin defaults; 0 there means
        // "let the toast decide", so the field simply stays absent.
        const width = clamp(src.width, 0, 4000) ?? defaults.width;
        if (width) msg.width = width;
        const height = clamp(src.height, 0, 4000);
        if (height) msg.height = height;
        const transparency = clamp(src.transparency, 0, 95) ?? defaults.transparency;
        if (transparency) msg.transparency = transparency;

        // Appearance. Defaults apply per field, so a message can take the admin's
        // look and still override just the colour.
        msg.appearance = MESSAGE_APPEARANCES.includes(src.appearance) ? src.appearance : defaults.appearance;
        msg.align = MESSAGE_ALIGNS.includes(src.align) ? src.align : defaults.align;
        const color = str(src.color, MESSAGE_COLOR_MAX);
        if (color) msg.color = color;
        const background = str(src.background, MESSAGE_COLOR_MAX);
        if (background) msg.background = background;
        const textColor = str(src.textColor, MESSAGE_COLOR_MAX);
        if (textColor) msg.textColor = textColor;

        // Timestamp on the card. Tri-state like every other presentation field: an
        // explicit boolean wins, otherwise the admin default decides. The format is
        // only carried when the line is actually shown, so a payload that switches
        // it off stays as small as before.
        const showTime = typeof src.showTime === 'boolean' ? src.showTime : defaults.showTime;
        if (showTime) {
            msg.showTime = true;
            msg.timeFormat = MESSAGE_TIME_FORMATS.includes(src.timeFormat) ? src.timeFormat : defaults.timeFormat;
        }

        const ackDp = str(src.ackDp, 256);
        if (ackDp) {
            msg.ackDp = ackDp;
            msg.ackValue =
                src.ackValue === undefined || src.ackValue === null ? 'true' : String(src.ackValue).slice(0, 256);
        }
        if (actions && actions.length) msg.actions = actions;
        if (Object.keys(target).length) msg.target = target;

        // Read out (#834). Tri-state like showTime: an explicit boolean wins,
        // otherwise the admin's per-severity default. Only carried when on.
        const speak = typeof src.speak === 'boolean' ? src.speak : defaults.speakSeverities.includes(severity);
        if (speak) msg.speak = true;

        // A message with no visible body at all would render as an empty box.
        if (!msg.title && !msg.text && !msg.html && !msg.image && !msg.view) {
            this.log.warn('[messages] ignoring payload without title, text, html, image or view');
            return null;
        }
        return msg;
    }

    /** Current archive, newest first. Never throws — a corrupt DP starts over. */
    async _readMessageHistory() {
        try {
            const st = await this.getStateAsync('messages.history');
            if (!st || !st.val) return [];
            const parsed = JSON.parse(String(st.val));
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            this.log.warn(`[messages] history unreadable, starting a fresh one: ${e.message}`);
            return [];
        }
    }

    /** Apply retention + ring size, then publish history and the unread counter. */
    async _writeMessageHistory(list) {
        const { historySize, retentionDays } = this._messageConfig();
        let out = Array.isArray(list) ? list.filter((m) => m && typeof m === 'object') : [];
        if (retentionDays > 0) {
            const cutoff = Date.now() - retentionDays * 86400_000;
            out = out.filter((m) => Number(m.ts) >= cutoff);
        }
        out.sort((a, b) => Number(b.ts) - Number(a.ts));
        out = out.slice(0, historySize);
        await this.setStateAsync('messages.history', { val: JSON.stringify(out), ack: true });
        await this.setStateAsync('messages.unreadCount', { val: out.filter((m) => m.read !== true).length, ack: true });
        return out;
    }

    /**
     * Read-modify-write of the archive, one at a time. A script that closes an
     * error and sends the all-clear in the same breath (`messages.dismiss` plus
     * `messages.send`) starts two handlers that both read the old history; the
     * later write then drops the other's change and the error stays open.
     * `mutate(history)` returns the new list, or null to leave it untouched.
     */
    _updateMessageHistory(mutate) {
        const run = this._messageHistoryQueue.then(async () => {
            const next = await mutate(await this._readMessageHistory());
            return next ? this._writeMessageHistory(next) : null;
        });
        this._messageHistoryQueue = run.catch(() => undefined);
        return run;
    }

    /**
     * Tell every connected client to close an open toast. Rides on lastMessage —
     * a close marker carries `dismissed`, which a real message never does, so the
     * frontend can tell them apart without a second datapoint.
     */
    async _broadcastMessageClose(id, read) {
        await this.setStateAsync('messages.lastMessage', {
            val: JSON.stringify({ id, ts: Date.now(), dismissed: true, read: read === true }),
            ack: true,
        });
    }

    /**
     * Normalize → archive → publish. The one path every entry point shares: the
     * `messages.send` datapoints and the `notify` sendTo command alike.
     * Returns the delivered message, or null when the payload was unusable.
     */
    async _deliverMessage(raw, origin) {
        const msg = this._normalizeMessage(raw, origin);
        if (!msg) return null;
        if (msg.persist) {
            // Same id replaces its predecessor instead of stacking, so a
            // repeating notice ("washer done") stays a single entry.
            await this._updateMessageHistory((history) => [msg, ...history.filter((m) => m.id !== msg.id)]);
        }
        await this.setStateAsync('messages.lastMessage', { val: JSON.stringify(msg), ack: true });
        this.log.debug(`[messages] ${msg.severity}: ${msg.title || msg.text || msg.id}`);
        return msg;
    }

    /** A `messages.send` write: deliver, then clear the datapoint again. */
    async _handleMessageSend(raw, origin, sendDpId) {
        try {
            await this._deliverMessage(raw, origin);
        } catch (e) {
            this.log.error(`[messages] send failed: ${e.message}`);
        } finally {
            // Always clear, even on a rejected payload — otherwise the same broken
            // value sits in the DP and re-fires on every adapter restart.
            await this.setStateAsync(sendDpId, { val: '', ack: true });
        }
    }

    /** `messages.ack` / `messages.dismiss`. Id or `*` for all. */
    async _handleMessageMark(rawId, mode) {
        const id = String(rawId ?? '').trim();
        const cmdDp = mode === 'ack' ? 'messages.ack' : 'messages.dismiss';
        if (!id) {
            await this.setStateAsync(cmdDp, { val: '', ack: true });
            return;
        }
        try {
            await this._updateMessageHistory((history) => {
                const hit = id === '*' ? history : history.filter((m) => m.id === id);
                if (!hit.length) return null;
                const now = Date.now();
                return history.map((m) =>
                    id === '*' || m.id === id
                        ? { ...m, dismissed: true, ...(mode === 'ack' ? { read: true, ackedAt: now } : {}) }
                        : m,
                );
            });
            await this._broadcastMessageClose(id, mode === 'ack');
        } catch (e) {
            this.log.error(`[messages] ${mode} failed: ${e.message}`);
        } finally {
            await this.setStateAsync(cmdDp, { val: '', ack: true });
        }
    }

    /** `messages.clear` button: wipe the archive. */
    async _handleMessageClear() {
        try {
            await this._updateMessageHistory(() => []);
            await this._broadcastMessageClose('*', false);
            this.log.info('[messages] history cleared');
        } catch (e) {
            this.log.error(`[messages] clear failed: ${e.message}`);
        } finally {
            await this.setStateAsync('messages.clear', { val: false, ack: true });
        }
    }

    /** The `messages.*` channel and its config datapoint. Called once from onReady. */
    async _ensureMessageTree() {
        await this.setObjectNotExistsAsync('config.messageDefaults', {
            type: 'state',
            common: {
                name: 'Message presentation defaults (JSON, edited in Admin → Meldungen)',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('messages', {
            type: 'channel',
            common: { name: 'Messages (info / warning / error)' },
            native: {},
        });
        await this.setObjectNotExistsAsync('messages.send', {
            type: 'state',
            common: {
                name: 'Send a message (JSON payload or plain text)',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('messages.history', {
            type: 'state',
            common: {
                name: 'Message archive (JSON array, newest first)',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '[]',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('messages.lastMessage', {
            type: 'state',
            common: {
                name: 'Most recent message (JSON)',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('messages.unreadCount', {
            type: 'state',
            common: {
                name: 'Unconfirmed messages',
                type: 'number',
                role: 'value',
                read: true,
                write: false,
                def: 0,
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('messages.ack', {
            type: 'state',
            common: {
                name: 'Confirm a message (write its id, or * for all)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('messages.dismiss', {
            type: 'state',
            common: {
                name: 'Close a message on all clients (write its id, or * for all)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('messages.clear', {
            type: 'state',
            common: {
                name: 'Clear the message archive',
                type: 'boolean',
                role: 'button',
                read: false,
                write: true,
                def: false,
            },
            native: {},
        });
    }

    /**
     * The per-client send datapoint. Split out of _ensureClientTree because that
     * function short-circuits on its navigate.url sentinel — every datapoint added
     * after the tree was invented needs its own backfill, or existing installations
     * would never get it (#532).
     */
    async _ensureClientMessageDps(cId) {
        const base = `clients.${cId}`;
        await this.setObjectNotExistsAsync(`${base}.messages`, {
            type: 'channel',
            common: { name: 'Messages' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.messages.send`, {
            type: 'state',
            common: {
                name: 'Send a message to this client only (JSON payload or plain text)',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
    }

    /**
     * The per-client idle-return controls (issue #638). Split out of
     * _ensureClientTree for the same reason as the message datapoint: that
     * function short-circuits on its navigate.url sentinel, so anything added
     * after the tree was invented needs its own backfill.
     */
    async _ensureIdleReturnDps(cId) {
        const base = `clients.${cId}`;
        await this.setObjectNotExistsAsync(`${base}.idleReturn`, {
            type: 'channel',
            common: { name: 'Auto-return to the default tab' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.idleReturn.snoozeMinutes`, {
            type: 'state',
            common: {
                name: 'Pause auto-return for N minutes (counts down to 0)',
                type: 'number',
                role: 'level.timer',
                unit: 'min',
                min: 0,
                max: IDLE_SNOOZE_MAX_MIN,
                read: true,
                write: true,
                def: 0,
            },
            native: {},
        });
        await this._alignCommon(`${base}.idleReturn.snoozeMinutes`, { role: 'level.timer' });
        await this.setObjectNotExistsAsync(`${base}.idleReturn.delay`, {
            type: 'state',
            common: {
                name: 'Auto-return delay for this client (-1 = use dashboard setting, 0 = off)',
                type: 'number',
                role: 'level.timer',
                unit: 's',
                min: -1,
                max: IDLE_DELAY_MAX_SEC,
                read: true,
                write: true,
                def: -1,
            },
            native: {},
        });
        await this._alignCommon(`${base}.idleReturn.delay`, { role: 'level.timer' });
    }

    /** clients.<id>.popup.close (#861) — own backfill, the tree short-circuits on navigate.url. */
    async _ensureClientPopupCloseDp(cId) {
        await this.setObjectNotExistsAsync(`clients.${cId}.popup`, {
            type: 'channel',
            common: { name: 'Popups' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`clients.${cId}.popup.close`, POPUP_CLOSE_OBJ);
        await this._alignCommon(`clients.${cId}.popup.close`, { read: false });
    }

    /**
     * Brings `common` fields of an object created by an older version in line —
     * setObjectNotExists leaves existing objects untouched (English names, role flags).
     */
    async _alignCommon(id, common) {
        try {
            const obj = await this.getObjectAsync(id);
            if (!obj) return;
            const stale = Object.entries(common).some(([k, v]) => obj.common?.[k] !== v);
            if (stale) await this.extendObjectAsync(id, { common });
        } catch (e) {
            this.log.debug(`aura: align ${id} failed: ${e.message}`);
        }
    }

    /**
     * The per-client idle state (issue #822): the frontend flips `active` once
     * nobody has touched the device for the configured time and back on the next
     * input, so a popup trigger (screensaver) or a script can react to it.
     * `delay` overrides the dashboard setting for this one device.
     */
    async _ensureIdleStateDps(cId) {
        const base = `clients.${cId}`;
        await this.setObjectNotExistsAsync(`${base}.idle`, {
            type: 'channel',
            common: { name: 'Idle state of this client' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.idle.active`, {
            type: 'state',
            common: {
                name: 'Nobody has used this client for the idle delay (written by the client)',
                type: 'boolean',
                role: 'indicator',
                read: true,
                write: false,
                def: false,
            },
            native: {},
        });
        await this._alignCommon(`${base}.idle.active`, { write: false });
        await this.setObjectNotExistsAsync(`${base}.idle.enabled`, {
            type: 'state',
            common: {
                name: 'Idle detection is on for this client (written by the client)',
                type: 'boolean',
                role: 'indicator',
                read: true,
                write: false,
                def: true,
            },
            native: {},
        });
        await this._alignCommon(`${base}.idle.enabled`, { write: false });
        await this.setObjectNotExistsAsync(`${base}.idle.delay`, {
            type: 'state',
            common: {
                name: 'Idle after N seconds on this client (-1 = use dashboard setting, 0 = off)',
                type: 'number',
                role: 'level.timer',
                unit: 's',
                min: -1,
                max: IDLE_DELAY_MAX_SEC,
                read: true,
                write: true,
                def: -1,
            },
            native: {},
        });
        await this._alignCommon(`${base}.idle.delay`, { role: 'level.timer' });
    }

    /**
     * The per-client speech output (issue #834). `say` is the command (cleared by
     * the client once it took it), `playing` / `lastResult` are written by the
     * client, `muted` / `volume` are settings of this one device. Own backfill for
     * the same navigate.url-sentinel reason as the others above.
     */
    async _ensureSpeechDps(cId) {
        const base = `clients.${cId}`;
        await this.setObjectNotExistsAsync(`${base}.speech`, {
            type: 'channel',
            common: { name: 'Speech output of this client' },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.speech.say`, {
            type: 'state',
            common: {
                name: 'Speak on this client only (text, sound file, "volume;text" or JSON)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.speech.playing`, {
            type: 'state',
            common: {
                name: 'An announcement is playing (written by the client)',
                type: 'boolean',
                role: 'indicator',
                read: true,
                write: false,
                def: false,
            },
            native: {},
        });
        await this._alignCommon(`${base}.speech.playing`, { write: false });
        await this.setObjectNotExistsAsync(`${base}.speech.lastResult`, {
            type: 'state',
            common: {
                name: 'Result of the last announcement (written by the client)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
                states: SPEECH_RESULT_STATES,
            },
            native: {},
        });
        // Objects of older versions miss newer results (`unsupported`).
        const lastResult = await this.getObjectAsync(`${base}.speech.lastResult`);
        const known = lastResult?.common?.states;
        if (known && typeof known === 'object' && Object.keys(SPEECH_RESULT_STATES).some((k) => !(k in known))) {
            await this.extendObjectAsync(`${base}.speech.lastResult`, { common: { states: SPEECH_RESULT_STATES } });
        }
        await this.setObjectNotExistsAsync(`${base}.speech.muted`, {
            type: 'state',
            common: {
                name: 'Mute announcements on this client',
                type: 'boolean',
                role: 'switch',
                read: true,
                write: true,
                def: false,
            },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${base}.speech.volume`, {
            type: 'state',
            common: {
                name: 'Default volume of announcements on this client',
                type: 'number',
                role: 'level.volume',
                unit: '%',
                min: 0,
                max: 100,
                read: true,
                write: true,
                def: 100,
            },
            native: {},
        });
    }

    /**
     * Hand an announcement to every client via `speech.say` — the relay of the
     * SayIt bridge. The clients clear the datapoint once they took it.
     */
    async _announce(payload) {
        try {
            await this.setStateAsync('speech.say', { val: JSON.stringify(payload), ack: true });
        } catch (e) {
            this.log.warn(`[speech] announce failed: ${e.message}`);
        }
    }

    /**
     * One minute of every running idle-return snooze. Counting down in the state
     * itself (instead of holding an end timestamp in memory) keeps the remaining
     * minutes visible in the object tree and survives an adapter restart.
     */
    async _idleReturnTick() {
        const ids = [`${this.namespace}.idleReturn.snoozeMinutes`];
        try {
            const perClient = await this._readClientStates(['idleReturn.snoozeMinutes']);
            for (const [fullId, st] of Object.entries(perClient)) {
                if (st) ids.push(fullId);
            }
        } catch {
            /* no client has the datapoint yet */
        }
        for (const fullId of ids) {
            try {
                const st = await this.getForeignStateAsync(fullId);
                const left = clampIdleSnooze(st && st.val);
                if (left <= 0) continue;
                await this.setForeignStateAsync(fullId, { val: left - 1, ack: true });
            } catch {
                /* datapoint vanished mid-tick */
            }
        }
    }

    /** Coalesce bursts of idle writes (several panels at once) into one summary run. */
    _scheduleIdleSummary() {
        if (this._idleSummaryTimer) return;
        this._idleSummaryTimer = this.setTimeout(() => {
            this._idleSummaryTimer = null;
            this._updateIdleSummary().catch((e) => this.log.warn(`[idle] summary failed: ${e.message}`));
        }, 500);
    }

    /**
     * Idle state across all clients (issue #868): `idle.allIdle` is true once no
     * panel is in use any more, `idle.inUse` counts the panels that are. Only
     * clients that are switched on (heartbeat in info.lastSeen younger than
     * IDLE_CLIENT_ONLINE_MS) and have idle detection on (idle.enabled) take part —
     * a tablet that was switched off mid-use would otherwise block the summary
     * with its last `idle.active = false` forever.
     */
    async _updateIdleSummary() {
        const prefix = `${this.namespace}.clients.`;
        const idleStates = await this._readClientStates(['idle.enabled', 'idle.active', 'info.lastSeen']);
        const now = Date.now();
        let inUse = 0;
        for (const [fullId, seen] of Object.entries(idleStates)) {
            if (!fullId.endsWith('.info.lastSeen')) continue;
            const cId = fullId.slice(prefix.length).split('.')[0];
            if (!seen || !(now - Number(seen.val) < IDLE_CLIENT_ONLINE_MS)) continue;
            const enabled = idleStates[`${prefix}${cId}.idle.enabled`];
            if (enabled && (enabled.val === false || enabled.val === 'false')) continue;
            const active = idleStates[`${prefix}${cId}.idle.active`];
            if (!(active && (active.val === true || active.val === 'true'))) inUse++;
        }
        await this.setStateChangedAsync('idle.inUse', { val: inUse, ack: true });
        await this.setStateChangedAsync('idle.allIdle', { val: inUse === 0, ack: true });
    }

    /**
     * Layouts from the dashboard config, keyed by the sanitized id segment used
     * for their datapoints. The original slug is kept alongside: sanitizing is
     * lossy, and a message written to `layouts.<segment>.messages.send` must carry
     * the slug the frontend actually knows.
     */
    _buildLayoutSlugs(dashboardRaw) {
        const out = new Map(); // id segment → { slug, name }
        try {
            const parsed = JSON.parse(dashboardRaw);
            const layouts = parsed && parsed.state && parsed.state.layouts;
            if (!Array.isArray(layouts)) return out;
            for (const layout of layouts) {
                const slug = layout && layout.slug;
                if (!slug) continue;
                const seg = sanitizeIdSegment(slug);
                if (seg && !out.has(seg)) out.set(seg, { slug: String(slug), name: layout.name || String(slug) });
            }
        } catch {
            /* malformed config → no layout datapoints */
        }
        return out;
    }

    /**
     * One `layouts.<slug>.messages.send` per layout, so a script can address a
     * single dashboard without spelling out a target filter. Renamed and deleted
     * layouts have their channel removed again — otherwise every rename would
     * leave a dead datapoint behind.
     */
    async _syncLayoutMessageDps(dashboardRaw) {
        const wanted = this._buildLayoutSlugs(dashboardRaw);
        // Cached for _handleMessageSend: it needs the real slug behind an id segment.
        this._layoutSlugs = wanted;
        if (wanted.size) {
            await this.setObjectNotExistsAsync('layouts', {
                type: 'channel',
                common: { name: 'Per-layout message inputs' },
                native: {},
            });
        }
        for (const [seg, { slug, name }] of wanted) {
            await this.setObjectNotExistsAsync(`layouts.${seg}`, {
                type: 'channel',
                common: { name },
                native: { slug },
            });
            await this.setObjectNotExistsAsync(`layouts.${seg}.messages`, {
                type: 'channel',
                common: { name: 'Messages' },
                native: {},
            });
            await this.setObjectNotExistsAsync(`layouts.${seg}.messages.send`, {
                type: 'state',
                common: {
                    name: `Send a message to layout "${name}" (JSON payload or plain text)`,
                    type: 'string',
                    role: 'json',
                    read: true,
                    write: true,
                    def: '',
                },
                native: {},
            });
        }

        // Drop orphans. Enumerated over the channel view so a partially created
        // layout branch is cleaned up too.
        try {
            const view = await this.getObjectViewAsync('system', 'channel', {
                startkey: `${this.namespace}.layouts.`,
                endkey: `${this.namespace}.layouts.￿`,
            });
            const prefix = `${this.namespace}.layouts.`;
            for (const row of (view && view.rows) || []) {
                const rest = String(row.id).slice(prefix.length);
                // Only the layout level itself — the `messages` sub-channel goes
                // away with its parent.
                if (!rest || rest.includes('.')) continue;
                if (wanted.has(rest)) continue;
                this.log.info(`[messages] removing datapoints of deleted layout "${rest}"`);
                for (const objId of [`layouts.${rest}.messages.send`, `layouts.${rest}.messages`, `layouts.${rest}`]) {
                    try {
                        await this.delObjectAsync(objId);
                    } catch {
                        /* already gone */
                    }
                }
            }
        } catch (e) {
            this.log.warn(`[messages] layout datapoint cleanup failed: ${e.message}`);
        }
    }

    // ── Update check (issue #617) ────────────────────────────────────────────

    /**
     * Latest version of this adapter according to the activated repositories.
     * Returns { version, repo } or null when the repo object holds nothing usable
     * (fresh installation, repo never fetched, adapter not listed there).
     */
    async _readRepoVersion() {
        const sys = await this.getForeignObjectAsync('system.config');
        const active = sys?.common?.activeRepo ?? [];
        const names = (typeof active === 'string' ? [active] : Array.isArray(active) ? active : []).map(String);
        /** @type {Record<string, any>} */
        const repos = await readRepositories(this);
        // js-controller 5 allows several repositories at once; the highest offer wins.
        return bestRepoVersion(repos, usableRepoNames(names, repos), this.name);
    }

    /**
     * Available adapter updates measured against the *active* repositories —
     * what the admin's adapter list shows. `admin.X.info.updatesJson` lags behind
     * a repository switch until admin's next scheduled refresh (issue #962).
     *
     * Cached for a minute: system.repositories is several MB, and every open
     * adapter-status widget asks on its own.
     */
    async _adapterUpdates(force = false) {
        const now = Date.now();
        if (!force && this._adapterUpdatesCache && now - this._adapterUpdatesCache.at < 60_000) {
            return this._adapterUpdatesCache.result;
        }
        const sys = await this.getForeignObjectAsync('system.config');
        const repos = await readRepositories(this);
        const view = await this.getObjectViewAsync('system', 'adapter', {
            startkey: 'system.adapter.',
            endkey: 'system.adapter.香',
        });
        const adapters = [];
        for (const row of (view && view.rows) || []) {
            const c = row.value?.common;
            const name = c?.name || String(row.id).slice('system.adapter.'.length);
            if (!name) continue;
            adapters.push({ name, version: c?.version, ignoreVersion: c?.ignoreVersion });
        }
        const computed = computeAdapterUpdates({ activeRepo: sys?.common?.activeRepo, repos, adapters });
        const result = computed
            ? { ok: true, repos: computed.repos, updates: computed.updates, checkedAt: now }
            : { ok: false, error: 'no active repository data' };
        this._adapterUpdatesCache = { at: now, result };
        return result;
    }

    /**
     * Web components of adapters that are not installed: the short forms of
     * `common.webComponents` in the active repositories (lib/repoWebComponents),
     * for the "add widget" dialog. Cached for ten minutes - system.repositories is
     * several MB and changes only when admin refreshes it.
     */
    async _repoWebComponents() {
        const now = Date.now();
        if (this._repoWebComponentsCache && now - this._repoWebComponentsCache.at < 600_000) {
            return this._repoWebComponentsCache.result;
        }
        const sys = await this.getForeignObjectAsync('system.config');
        const repos = await readRepositories(this);
        const found = repoWebComponents({ activeRepo: sys?.common?.activeRepo, repos });
        const result = found
            ? { ok: true, repos: found.repos, components: found.components }
            : { ok: false, error: 'no repository data', components: [] };
        this._repoWebComponentsCache = { at: now, result };
        return result;
    }

    /**
     * Aura's server as a speaker on the network reaches it, for announcements to
     * Sonos, which plays files only (#1068, lib/speechBase.js).
     *
     * @param {string|null} speakerIp the speaker's IPv4 address, if known
     * @returns {Promise<{ base: string } | { reason: string }>} the base URL, or why there is none
     */
    async _speechBase(speakerIp) {
        const web = await this._webInstanceNative();
        return speechBaseFor({
            speakerIp,
            onlineTts: this.config.speechOnlineTts !== false,
            own:
                this.config.ownPort === false
                    ? null
                    : { port: ownPortNumber(this.config), https: !!this.config.secure, bind: this.config.bind },
            web: web
                ? {
                      id: String(this.config.webInstance),
                      port: web.port,
                      secure: web.secure,
                      auth: web.auth,
                      bind: web.bind,
                      sameHost: !web.host || !this.host || web.host === this.host,
                  }
                : null,
        });
    }

    /** Language for the update notice. system.config decides, English otherwise. */
    async _systemLanguage() {
        if (this._sysLanguage === undefined) {
            try {
                const sys = await this.getForeignObjectAsync('system.config');
                this._sysLanguage = sys?.common?.language || 'en';
            } catch {
                this._sysLanguage = 'en';
            }
        }
        return this._sysLanguage;
    }

    /**
     * Compare the installed version against the repository and cache the verdict
     * for the `updateInfo` command. The admin badge always gets it; the frontend
     * notice only when it is switched on in the instance config (off by default —
     * nobody wants an update banner on a wall tablet unasked).
     */
    async _checkForUpdate() {
        const installed = this._installedVersion || '';
        try {
            const latest = await this._readRepoVersion();
            // Strictly newer only: a beta install must not be told to "update" to
            // the older stable release it was built from.
            const newer = !!latest && compareVersions(installed, latest.version) === -1;
            const announced = this._updateInfo?.latest || null;
            this._updateInfo = {
                installed,
                latest: latest ? latest.version : null,
                repo: latest ? latest.repo : null,
                updateAvailable: newer,
                checkedAt: Date.now(),
            };
            if (newer) {
                if (announced !== latest.version) {
                    this.log.info(
                        `[update] ${latest.version} available (installed ${installed}, repo "${latest.repo}")`,
                    );
                }
                if (this.config.updateNotify === true) await this._notifyUpdate(latest.version, installed);
            }
        } catch (e) {
            this.log.debug(`[update] check failed: ${e.message}`);
        }
        return this._updateInfo;
    }

    /**
     * Raise the notice through the ordinary message pipeline, so it shows up in
     * the toast layer, the bell and the archive without a second mechanism.
     *
     * The id carries the version, which makes the archive itself the memory: an
     * entry for this version means every client was told already, and an adapter
     * restart does not pop the same toast a second time. The notice for a version
     * that has since been superseded is dropped in the same breath.
     */
    async _notifyUpdate(latest, installed) {
        const id = `${UPDATE_MESSAGE_ID_PREFIX}${latest}`;
        let known = false;
        await this._updateMessageHistory((history) => {
            if (history.some((m) => m && m.id === id)) {
                known = true;
                return null;
            }
            const kept = history.filter(
                (m) => !(m && typeof m.id === 'string' && m.id.startsWith(UPDATE_MESSAGE_ID_PREFIX)),
            );
            return kept.length !== history.length ? kept : null;
        });
        if (known) return false;
        const de = (await this._systemLanguage()) === 'de';
        await this._deliverMessage(
            JSON.stringify({
                id,
                severity: 'info',
                // Confirmed by default: an info toast fades after eight seconds, and a
                // notice raised exactly once per version must not be able to slip past
                // while nobody is looking at the tablet. requireAck also pins
                // durationSec to 0 and brings the notice back after a reload until
                // somebody actually answers it. Switchable, because a wall display that
                // nobody ever touches wants the opposite.
                requireAck: this.config.updateNotifyAck !== false,
                icon: 'mdi:package-up',
                title: de ? 'Update verfügbar' : 'Update available',
                text: de
                    ? `Aura ${latest} ist verfügbar — installiert ist ${installed}.`
                    : `Aura ${latest} is available — ${installed} is installed.`,
            }),
            { kind: 'global' },
        );
        return true;
    }

    /** First check shortly after startup, then on a slow interval. */
    _startUpdateCheck() {
        const run = () => this._checkForUpdate().catch(() => {});
        this._updateCheckTimeout = this.setTimeout(() => {
            this._updateCheckTimeout = null;
            run();
        }, UPDATE_CHECK_DELAY_MS);
        this._updateCheckInterval = this.setInterval(run, UPDATE_CHECK_INTERVAL_MS);
    }

    /**
     * First start with a version that knows `native.ownPort` (#997): keep the own
     * port or go without it. An installation that has been running (its PIN vault
     * exists, or a dashboard is stored - a restore may miss the data folder) keeps
     * the port — kiosk URLs, bookmarks, reverse proxies and MCP clients point at
     * it; the admin can switch it off. It gets a free web instance on this host
     * as well, so <web>/aura/ works before anything is moved. A new installation goes
     * without when a web instance on this host can carry the extension (the
     * chosen one, else the first one found), and keeps the port when none can.
     *
     * @param {Record<string, any>} native the instance's native, before the change
     * @returns {Promise<{ ownPort: boolean, webInstance?: string, established?: boolean, reason: string }>} the decision and its log line
     */
    async _decideOwnPort(native) {
        let established = false;
        try {
            established = fs.existsSync(path.join(this._instanceDataDir(), 'security.json')) && !this._vaultCreatedNow;
        } catch {
            established = true;
        }
        if (!established) {
            established = await this._hasStoredDashboard();
        }
        if (established) {
            const via = String(native.webInstance || '') || (await this._pickWebInstance(true));
            return {
                ownPort: true,
                established: true,
                ...(via ? { webInstance: via } : {}),
                reason: `aura: existing installation keeps its own port ${native.port || 8095} — it is deprecated; ${
                    via
                        ? `Aura is now also reachable through ${via} (<web>/aura/). Move the devices there, then switch the port off in the instance settings`
                        : 'no free web instance on this host — add one and choose it in the instance settings to reach Aura as <web>/aura/'
                }`,
            };
        }
        const web = String(native.webInstance || '') || (await this._pickWebInstance());
        if (!web) {
            return {
                ownPort: true,
                reason: 'aura: new installation, but no web instance on this host — Aura keeps its own port; add a web instance and switch the port off in the instance settings',
            };
        }
        return {
            ownPort: false,
            webInstance: web,
            reason: `aura: new installation — no port of its own, Aura is reached through ${web} (<web>/aura/)`,
        };
    }

    /**
     * Update from before 1.5.0: icons and controls keep their size although the
     * font size scales them since 1.13.0 (lib/controlScaleUpgrade.js).
     */
    async _keepControlSize() {
        try {
            const [app, dashboard] = await Promise.all([
                this.getStateAsync('config.app-config'),
                this.getStateAsync('config.dashboard'),
            ]);
            const val = pinControlScale(app?.val, dashboard?.val);
            if (val) {
                await this.setStateAsync('config.app-config', { val, ack: true });
                this.log.info(
                    'aura: the font size now scales icons and controls too — set "Icons & controls" to 100 % so the dashboards look as before (Frontend Design → Typography)',
                );
            }
        } catch (e) {
            this.log.warn(`aura: could not keep the size of icons and controls: ${e.message}`);
        }
    }

    /**
     * Whether a dashboard is stored that is more than the empty one a new
     * installation is created with (`def` in io-package.json).
     *
     * @returns {Promise<boolean>} true for an installation that has been used
     */
    async _hasStoredDashboard() {
        try {
            const st = await this.getStateAsync('config.dashboard');
            const val = String(st?.val ?? '').replace(/\s+/g, '');
            return !!val && !['{}', 'null', '{"widgets":[]}'].includes(val);
        } catch {
            return false;
        }
    }

    /**
     * A web instance on this host for the extension: enabled before disabled,
     * then the lowest number. '' when there is none.
     *
     * @param {boolean} [enabledOnly] leave disabled ones out
     * @returns {Promise<string>} e.g. `web.0`
     */
    async _pickWebInstance(enabledOnly = false) {
        let objects = {};
        try {
            objects = (await this.getForeignObjectsAsync('system.adapter.web.*', 'instance')) || {};
        } catch {
            return '';
        }
        // a web instance serves one Aura instance under /aura/
        const taken = await this._webInstancesOfOtherAura();
        const list = Object.values(objects)
            .filter((o) => o && o.type === 'instance' && /^system\.adapter\.web\.\d+$/.test(o._id))
            .filter((o) => !this.host || !o.common?.host || o.common.host === this.host)
            .filter((o) => !taken.has(o._id.slice('system.adapter.'.length)))
            .map((o) => ({ id: o._id.slice('system.adapter.'.length), enabled: !!o.common?.enabled }))
            .sort(
                (a, b) =>
                    Number(b.enabled) - Number(a.enabled) || a.id.localeCompare(b.id, undefined, { numeric: true }),
            );
        const usable = enabledOnly ? list.filter((w) => w.enabled) : list;
        return usable.length ? usable[0].id : '';
    }

    /**
     * Web instances other Aura instances already run in: a web instance mounts the
     * extension of one Aura instance under /aura/, a second one there is not reached.
     *
     * @param {boolean} [enabledOnly] only running-capable (enabled) Aura instances - web
     *   loads no extension for a disabled one, so only those clash right now
     * @returns {Promise<Map<string, string>>} web instance id → Aura instance id
     */
    async _webInstancesOfOtherAura(enabledOnly = false) {
        const taken = new Map();
        let objects = {};
        try {
            objects = (await this.getForeignObjectsAsync('system.adapter.aura.*', 'instance')) || {};
        } catch {
            return taken;
        }
        for (const o of Object.values(objects)) {
            const id = String(o?._id || '').slice('system.adapter.'.length);
            const web = String(o?.native?.webInstance || '');
            if (enabledOnly && o?.common?.enabled === false) {
                continue;
            }
            if (id && id !== this.namespace && /^web\.\d+$/.test(web) && !taken.has(web)) {
                taken.set(web, id);
            }
        }
        return taken;
    }

    /**
     * Why the own port has to stay open although it is switched off, or null when
     * it may stay closed: the web extension needs a chosen web instance on this
     * host and the local socket (lib/ipcEndpoint.js) — without them nothing else
     * would reach Aura at all.
     *
     * @param {boolean} ipcOk whether the local socket is listening
     * @returns {Promise<string|null>} the reason for the log, or null
     */
    async _ownPortStillNeeded(ipcOk) {
        if (!this.config.webInstance) {
            return 'no web instance is chosen for the web adapter extension';
        }
        const web = await this._webInstanceNative();
        if (!web) {
            return `the web instance "${this.config.webInstance}" does not exist`;
        }
        if (web.host && this.host && web.host !== this.host) {
            return `${this.config.webInstance} runs on host "${web.host}", Aura on "${this.host}" — the extension reaches Aura only over its port`;
        }
        if (!ipcOk) {
            return 'the local socket for the web extension could not be opened';
        }
        return null;
    }

    /**
     * Links the instance offers in admin: the own server and, with the web
     * adapter extension on, the same pages under `<web-port>/aura/` (#936).
     *
     * @param {string} webInstance the chosen web instance - empty = extension off
     * @param {boolean} [ownPort] whether Aura keeps a port of its own (#997)
     */
    async _wantLocalLinks(webInstance, ownPort = true) {
        // a bare host as base URL means <host>/aura once the web instance is the way in
        const base = this.config.customUrl
            ? publicBase(this.config.customUrl, !ownPort || isLoopbackOnly(this.config.bind))
            : null;
        const langs = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];
        const makeName = (v) => Object.fromEntries(langs.map((l) => [l, v]));

        const frontendLink = base ? `${base}/` : `%protocol%://%ip%:%port%/`;
        const backendLink = base ? `${base}/#/admin` : `%protocol%://%ip%:%port%/#/admin`;
        /** @type {Record<string, { link: string, name: Record<string, string> }>} */
        const wantLinks = {
            frontend: { link: frontendLink, name: makeName('Aura Frontend') },
            backend: { link: backendLink, name: makeName('Aura Backend') },
        };
        const webLink = await this._webExtensionLink(webInstance);
        if (webLink && !base && (!ownPort || isLoopbackOnly(this.config.bind))) {
            // No own port, or it only answers on this machine: the web instance is the way in.
            wantLinks.frontend.link = webLink;
            wantLinks.backend.link = `${webLink}#/admin`;
        } else if (webLink) {
            wantLinks.web = { link: webLink, name: makeName('Aura Frontend (web adapter)') };
            wantLinks.webBackend = { link: `${webLink}#/admin`, name: makeName('Aura Backend (web adapter)') };
        }
        return wantLinks;
    }

    /**
     * Brings the own instance object up to date - MCP token in clear text, the
     * one-shot PIN reset flag, localLinks, masked MCP client blocks, legacy
     * `webInstance` values - and writes it at most ONCE. Every write makes
     * js-controller restart this instance, and with the web adapter extension on
     * the web instance as well; separate writes used to cost up to three restarts
     * of both in a row (lib/ownInstanceObject.js).
     */
    async _syncOwnInstanceObject() {
        try {
            const obj = await this.getForeignObjectAsync(`system.adapter.${this.namespace}`);
            if (!obj) {
                return;
            }
            const { changed, reasons, plainMcpToken, info, debug } = await syncOwnInstanceObject(obj, {
                encrypt: (value) => this.encrypt(value),
                clearResetAdminPin: this.config.resetAdminPin === true,
                localLinks: (webInstance, ownPort) => this._wantLocalLinks(webInstance, ownPort),
                decideOwnPort: async (native) => {
                    const decision = await this._decideOwnPort(native);
                    // Without `native.ownPort` the version before was older than 1.5.0. Runs
                    // before the write of the instance object, which restarts this instance.
                    if (decision.established) {
                        await this._keepControlSize();
                    }
                    return decision;
                },
            });
            // This run holds what js-controller decrypted and the values from before
            // the migrations; put the real ones in place before anything reads them.
            if (plainMcpToken) {
                this.config.mcpToken = plainMcpToken;
            }
            this.config.resetAdminPin = false;
            this.config.webInstance = obj.native.webInstance || '';
            this.config.socketInstance = obj.native.socketInstance || '';
            this.config.ownPort = obj.native.ownPort !== false;
            info.forEach((line) => this.log.info(line));
            debug.forEach((line) => this.log.debug(line));
            if (changed) {
                // Every write restarts this instance (and reloads the web extension), so say why.
                this.log.info(`aura: writing the instance object: ${reasons.join('; ')}`);
                await this.setForeignObjectAsync(obj._id, obj);
                return true;
            }
        } catch (e) {
            this.log.warn(`Could not update instance object: ${e.message}`);
        }
        return false;
    }

    /**
     * After a write to the own instance object js-controller restarts this
     * instance within moments. Starting everything up in that window only ends
     * in "adapter is shutting down" warnings and rejected DB calls once the
     * connection closes. Wait for the terminate instead; if none comes (the
     * controller does not restart on every change), carry on with the start.
     *
     * @returns {Promise<boolean>} true when the instance is being unloaded
     */
    _awaitRestartAfterOwnWrite() {
        // The stop often arrives before the write has even returned: then there is
        // nothing to wait for (and an adapter timer would be refused while unloading).
        if (this._unloading) return Promise.resolve(true);
        return new Promise((resolve) => {
            const done = (unloading) => {
                this.clearTimeout(timer);
                this._onUnloadStarted = null;
                resolve(unloading);
            };
            const timer = this.setTimeout(() => done(false), 5000);
            this._onUnloadStarted = () => done(true);
        });
    }

    async onReady() {
        this.log.debug('aura adapter started');

        // The time zone before anything computes a date: timers, day keys and special
        // days all use local time, and a container often runs in UTC (#1124).
        this._applyTimeZone();

        // The PIN vault first: a pending "reset admin PIN" runs there, and the one
        // write below then clears its flag together with everything else.
        await this._initPinVault();
        if (await this._syncOwnInstanceObject()) {
            this.log.info('aura: instance object updated - waiting for js-controller to restart the instance');
            if (await this._awaitRestartAfterOwnWrite()) {
                return;
            }
        }

        await this.setObjectNotExistsAsync('config', {
            type: 'channel',
            common: { name: 'Configuration' },
            native: {},
        });
        await this.setObjectNotExistsAsync('navigate', { type: 'channel', common: { name: 'Navigation' }, native: {} });
        await this.setObjectNotExistsAsync('calendar', {
            type: 'channel',
            common: { name: 'Calendar fetch relay' },
            native: {},
        });
        await this.setObjectNotExistsAsync('logs', {
            type: 'channel',
            common: { name: 'Adapter log stream (for AdapterLogsWidget)' },
            native: {},
        });
        await this.setObjectNotExistsAsync('logs.latest', {
            type: 'state',
            common: {
                name: 'Latest log entry (JSON)',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('admin', { type: 'channel', common: { name: 'Admin access' }, native: {} });
        await this.setObjectNotExistsAsync('clients', {
            type: 'channel',
            common: { name: 'Connected clients' },
            native: {},
        });
        await this.setObjectNotExistsAsync('lists', {
            type: 'channel',
            common: { name: 'List widget exports' },
            native: {},
        });
        await this.setObjectNotExistsAsync('timers', {
            type: 'channel',
            common: { name: 'Timers (timer widgets)' },
            native: {},
        });
        await this._alignCommon('timers', { name: 'Timers (timer widgets)' });
        await this.setObjectNotExistsAsync('panels', {
            type: 'channel',
            common: { name: 'Panels widget slide selectors' },
            native: {},
        });
        await this._ensureMessageTree();
        await this.setObjectNotExistsAsync('speech', {
            type: 'channel',
            common: { name: 'Speech output (all clients)' },
            native: {},
        });
        await this.setObjectNotExistsAsync('speech.say', {
            type: 'state',
            common: {
                name: 'Speak on every client (text, sound file, "volume;text" or JSON)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('config.automations', {
            type: 'state',
            common: {
                name: 'Timers/countdowns created in the Schaltzentrale widget, without a widget on a tab (JSON)',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('config.announcements', {
            type: 'state',
            common: {
                name: 'Announcement rules (JSON, edited in Admin → Ansagen)',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('speech.announcementLog', {
            type: 'state',
            common: {
                name: 'When each announcement rule last spoke (JSON, for its lock)',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });
        // popup.open comes from instanceObjects; popup.close was added later (#861).
        await this.setObjectNotExistsAsync('popup', {
            type: 'channel',
            common: { name: 'Popups' },
            native: {},
        });
        await this.setObjectNotExistsAsync('popup.close', POPUP_CLOSE_OBJ);
        await this._alignCommon('popup.close', { read: false });

        await this.setObjectNotExistsAsync('config.dashboard', {
            type: 'state',
            common: {
                name: 'Dashboard configuration',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '{"widgets":[]}',
            },
            native: {},
        });

        // ── Active navigation mirror (read-only) ─────────────────────────────
        // Reflects the layout / section (Bereich) / tab the frontend currently
        // displays. Written by the frontend on every navigation. This is
        // per-instance, not per-client: with several tablets open, the last one
        // to navigate wins. For per-device state use the clients.* channel.
        await this.setObjectNotExistsAsync('info.activeLayout', {
            type: 'state',
            common: {
                name: 'Currently displayed layout',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('info.activeSection', {
            type: 'state',
            common: {
                name: 'Currently displayed section',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });
        await this._alignCommon('info.activeSection', { name: 'Currently displayed section' });
        await this.setObjectNotExistsAsync('info.activeTab', {
            type: 'state',
            common: {
                name: 'Currently displayed tab',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });

        // ── Rendered widget geometry (read-only, written by the frontend) ────
        // What the widgets of the open tab actually measure in the browser. The
        // MCP server can compute a height from its metrics table but cannot look
        // at the result — and that table ages with every CSS change. The frontend
        // reports rendered height, content height and "does it scroll" per widget
        // once a tab has settled (src-vis/utils/renderReport.ts → sendTo
        // 'renderReport'), and aura_rendered reads it back from here.
        await this.setObjectNotExistsAsync('info.rendered', {
            type: 'state',
            common: {
                name: 'Rendered widget geometry per tab (JSON, written by the frontend)',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });

        // ── Render probe request (written by the adapter, read by the frontends) ─
        // aura_rendered can only report a tab somebody had OPEN — a hidden tab is
        // display:none and measures zero. That left the one tool that can say what
        // a widget really measures without an answer for a freshly built tab,
        // which is exactly when the question matters: the model had to ask a human
        // to open it. Writing a tab id here makes every live frontend render that
        // tab off-screen once and report it (src-vis/components/layout/RenderProbe.tsx).
        await this.setObjectNotExistsAsync('info.renderProbe', {
            type: 'state',
            common: {
                name: 'Tab the frontends should measure off-screen (JSON, written by the adapter)',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });

        // ── Installed adapter version ────────────────────────────────────────
        // Read-only mirror of package.json/io-package common.version so the
        // running version can be bound anywhere in the frontend (or read by
        // scripts) without a sendTo round-trip. Written on every start, so an
        // upgrade updates it as soon as the new instance comes up.
        await this.setObjectNotExistsAsync('info.version', {
            type: 'state',
            common: {
                name: 'Installed adapter version',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });
        let installedVersion = '';
        try {
            installedVersion = require('./package.json').version || '';
        } catch {
            /* ignore — leave empty */
        }
        // Kept in memory too: the update check compares against it on every run.
        this._installedVersion = installedVersion;
        await this.setStateAsync('info.version', { val: installedVersion, ack: true });

        // ── Theme mode DPs ───────────────────────────────────────────────────
        // Independent control: frontend (tablets/users) and admin (editor) each
        // have their own DP so scheduling one doesn't affect the other.
        //
        // Migration runs BEFORE the channel is created because
        // setObjectNotExistsAsync would no-op on an existing state object of the
        // same id (legacy v0.9.161/0.9.162 left config.themeMode as a state).
        this.log.debug('[themeMode] init: starting DP setup');
        let themeModeSeed = null;
        try {
            const seedFrom = async (legacyId) => {
                const legacy = await this.getObjectAsync(legacyId);
                if (!legacy) {
                    this.log.debug(`[themeMode] legacy '${legacyId}': not found`);
                    return null;
                }
                this.log.debug(
                    `[themeMode] legacy '${legacyId}': found, type=${legacy.type}, common.type=${legacy.common && legacy.common.type}`,
                );
                if (legacy.type !== 'state') {
                    this.log.debug(`[themeMode] legacy '${legacyId}': not a state — leaving as is`);
                    return null;
                }
                const cur = await this.getStateAsync(legacyId);
                this.log.debug(`[themeMode] legacy '${legacyId}': current val=${cur && JSON.stringify(cur.val)}`);
                await this.delObjectAsync(legacyId);
                this.log.debug(`[themeMode] legacy '${legacyId}': deleted`);
                const v = cur && cur.val;
                if (v === 'dark' || v === 'light') return v;
                if (v === true) return 'dark';
                if (v === false) return 'light';
                return null;
            };
            themeModeSeed = (await seedFrom('config.darkMode')) ?? (await seedFrom('config.themeMode'));
            this.log.debug(`[themeMode] migration seed = ${JSON.stringify(themeModeSeed)}`);
        } catch (e) {
            this.log.warn(`[themeMode] legacy cleanup threw: ${e && e.stack ? e.stack : e}`);
        }

        // Pre-creation snapshot — what does each id currently look like?
        for (const id of ['config.themeMode', 'config.themeMode.frontend', 'config.themeMode.adminUi']) {
            try {
                const obj = await this.getObjectAsync(id);
                this.log.debug(
                    `[themeMode] pre-create '${id}': ${obj ? `exists (type=${obj.type}, common.type=${obj.common && obj.common.type})` : 'does NOT exist'}`,
                );
            } catch (e) {
                this.log.warn(`[themeMode] pre-create getObject '${id}' threw: ${e && e.message ? e.message : e}`);
            }
        }

        try {
            this.log.debug('[themeMode] creating channel config.themeMode');
            await this.setObjectNotExistsAsync('config.themeMode', {
                type: 'channel',
                common: { name: 'Theme mode overrides (frontend & admin independently)' },
                native: {},
            });
        } catch (e) {
            this.log.error(`[themeMode] create channel threw: ${e && e.stack ? e.stack : e}`);
        }

        for (const [subId, label] of [
            ['config.themeMode.frontend', 'Frontend'],
            ['config.themeMode.adminUi', 'Admin'],
        ]) {
            const common = {
                name: `${label} theme mode ('dark'|'light'|''); empty = no override`,
                /** @type {ioBroker.CommonType} */
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
                states: { dark: 'dark', light: 'light' },
            };
            try {
                // Use extendObjectAsync (upsert) rather than setObjectNotExistsAsync:
                // setObjectNotExists skips the DB write when the objects cache reports
                // the id as existing, which can leave a phantom (cache says exists, DB
                // empty → Objects browser shows the DP missing while post-create logs
                // 'exists'). extendObject always issues a write, so the DP is guaranteed
                // to persist, and it folds in the stale-role ('level.mode.color') fix.
                this.log.debug(`[themeMode] upserting state ${subId}`);
                await this.extendObjectAsync(subId, { type: 'state', common, native: {} });
            } catch (e) {
                this.log.error(`[themeMode] create/migrate ${subId} threw: ${e && e.stack ? e.stack : e}`);
            }
        }

        // One-time migration: the admin override used to live at
        // 'config.themeMode.admin', but ioBroker's Admin Objects tree hides any
        // id ending in '.admin' in non-expert mode (objectBrowserUtils filter),
        // so the DP was effectively invisible. Move its value to the renamed,
        // always-visible 'config.themeMode.adminUi' and drop the old object.
        try {
            const legacyAdmin = await this.getObjectAsync('config.themeMode.admin');
            if (legacyAdmin) {
                const cur = await this.getStateAsync('config.themeMode.admin');
                const v = cur && (cur.val === 'dark' || cur.val === 'light') ? cur.val : '';
                if (v) {
                    this.log.debug(`[themeMode] migrating config.themeMode.admin → adminUi (val='${v}')`);
                    await this.setStateAsync('config.themeMode.adminUi', v, true);
                }
                await this.delObjectAsync('config.themeMode.admin');
                this.log.debug('[themeMode] removed legacy hidden config.themeMode.admin');
            }
        } catch (e) {
            this.log.warn(`[themeMode] admin→adminUi migration threw: ${e && e.stack ? e.stack : e}`);
        }

        // Post-creation snapshot — did each id end up existing?
        for (const id of ['config.themeMode', 'config.themeMode.frontend', 'config.themeMode.adminUi']) {
            try {
                const obj = await this.getObjectAsync(id);
                this.log.debug(
                    `[themeMode] post-create '${id}': ${obj ? `exists (type=${obj.type}, common.type=${obj.common && obj.common.type})` : 'STILL MISSING'}`,
                );
            } catch (e) {
                this.log.warn(`[themeMode] post-create getObject '${id}' threw: ${e && e.message ? e.message : e}`);
            }
        }

        if (themeModeSeed) {
            try {
                this.log.debug(`[themeMode] seeding frontend with '${themeModeSeed}'`);
                await this.setStateAsync('config.themeMode.frontend', themeModeSeed, true);
            } catch (e) {
                this.log.warn(`[themeMode] frontend seed threw: ${e && e.stack ? e.stack : e}`);
            }
            try {
                this.log.debug(`[themeMode] seeding admin with '${themeModeSeed}'`);
                await this.setStateAsync('config.themeMode.adminUi', themeModeSeed, true);
            } catch (e) {
                this.log.warn(`[themeMode] admin seed threw: ${e && e.stack ? e.stack : e}`);
            }
        }
        this.log.debug('[themeMode] init: done');

        const configStates = [
            { id: 'config.theme', name: 'Theme configuration' },
            { id: 'config.groups', name: 'Group configuration' },
            { id: 'config.app-config', name: 'App configuration' },
            { id: 'config.global-settings', name: 'Global settings' },
            { id: 'config.group-defs', name: 'Group widget definitions' },
            { id: 'config.popup-config', name: 'Popup configuration' },
            { id: 'config.widget-presets', name: 'Widget designer presets' },
        ];
        for (const s of configStates) {
            await this.setObjectNotExistsAsync(s.id, {
                type: 'state',
                common: { name: s.name, type: 'string', role: 'json', read: true, write: true, def: '' },
                native: {},
            });
        }

        // Clean up the legacy single-state backup blob on instances that still
        // have it (backups now live as files under <ns>.backups).
        try {
            await this.delObjectAsync('config.dashboard_backup');
        } catch {
            /* object may not exist – ignore */
        }

        // Meta namespace for auto-backup files (aura.0.backups). Required for
        // ioBroker writeFile/readFile under that path. Each backup is a JSON
        // file inside this meta object.
        await this.setObjectNotExistsAsync('backups', {
            type: 'meta',
            common: { name: 'Auto-backup files', type: 'meta.user' },
            native: {},
        });
        // The user's own icons (#1064): files under aura.0.icons, offered as icon set
        // `aura`. meta.user, so an ioBroker backup (BackItUp) carries them as well.
        await this.setObjectNotExistsAsync(CUSTOM_ICON_DIR, {
            type: 'meta',
            common: { name: 'Own icons', type: 'meta.user' },
            native: {},
        });
        // MCP snapshots (mcp-*.json[.gz]) to the configured retention — also clears
        // what versions without a limit piled up. In the background: an old
        // instance may hold hundreds of files.
        pruneBackups(this)
            .then((n) => n && this.log.info(`aura: removed ${n} old MCP backup(s) from ${this.namespace}.backups`))
            .catch((e) => this.log.warn(`aura: pruning MCP backups failed: ${e.message}`));

        await this.setObjectNotExistsAsync('navigate.url', {
            type: 'state',
            common: {
                name: 'Navigate to URL or tab slug',
                type: 'string',
                role: 'url',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });

        // Combined view/tab selector. common.states is kept in sync with the
        // dashboard config (_syncNavigateTargets) so it offers a dropdown of all
        // view/tab combinations. Writing a key relays "<viewSlug>/<tabSlug>" to
        // navigate.url, which the frontend resolves to an in-app route.
        await this.setObjectNotExistsAsync('navigate.target', {
            type: 'state',
            common: {
                name: 'Navigate to view/tab (select)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
                states: {},
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('calendar.cache', {
            type: 'state',
            common: {
                name: 'Calendar fetch cache (JSON: {url: {content, fetchedAt}})',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '{}',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('calendar.request', {
            type: 'state',
            common: {
                name: 'Calendar fetch request (JSON: {id, url})',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('calendar.response', {
            type: 'state',
            common: {
                name: 'Calendar fetch response (JSON: {id, content|error})',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('calendar.clientError', {
            type: 'state',
            common: {
                name: 'Calendar client error (written by frontend after all retries failed)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('admin.pinHash', {
            type: 'state',
            common: {
                name: 'Admin PIN hash (FNV-1a, managed by frontend)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('clients.deleteRequest', {
            type: 'state',
            common: {
                name: 'Client delete request (write clientId to delete that client tree)',
                type: 'string',
                role: 'text',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('clients.register', {
            type: 'state',
            common: {
                name: 'Client register relay (write JSON {clientId, name} to create client object tree)',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('clients.resolution', {
            type: 'state',
            common: {
                name: 'Client resolution relay (write JSON {clientId, width, height} to store per-client resolution)',
                type: 'string',
                role: 'json',
                read: true,
                write: true,
                def: '',
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('idle', {
            type: 'channel',
            common: { name: 'Idle state across all clients' },
            native: {},
        });
        await this.setObjectNotExistsAsync('idle.allIdle', {
            type: 'state',
            common: {
                name: 'Nobody is using any client (switched-on clients with idle detection on)',
                type: 'boolean',
                role: 'indicator',
                read: true,
                write: false,
                def: true,
            },
            native: {},
        });
        await this.setObjectNotExistsAsync('idle.inUse', {
            type: 'state',
            common: {
                name: 'Number of clients currently in use',
                type: 'number',
                role: 'value',
                read: true,
                write: false,
                def: 0,
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('idleReturn', {
            type: 'channel',
            common: { name: 'Auto-return to the default tab (all clients)' },
            native: {},
        });
        await this.setObjectNotExistsAsync('idleReturn.snoozeMinutes', {
            type: 'state',
            common: {
                name: 'Pause auto-return on all clients for N minutes (counts down to 0)',
                type: 'number',
                role: 'level.timer',
                unit: 'min',
                min: 0,
                max: IDLE_SNOOZE_MAX_MIN,
                read: true,
                write: true,
                def: 0,
            },
            native: {},
        });
        await this._alignCommon('idleReturn.snoozeMinutes', { role: 'level.timer' });
        await this.setObjectNotExistsAsync('idleReturn.delay', {
            type: 'state',
            common: {
                name: 'Auto-return delay for all clients (-1 = use dashboard setting, 0 = off)',
                type: 'number',
                role: 'level.timer',
                unit: 's',
                min: -1,
                max: IDLE_DELAY_MAX_SEC,
                read: true,
                write: true,
                def: -1,
            },
            native: {},
        });
        await this._alignCommon('idleReturn.delay', { role: 'level.timer' });

        this.subscribeStates('calendar.request');
        this.subscribeStates('calendar.clientError');
        this.subscribeStates('clients.deleteRequest');
        this.subscribeStates('clients.register');
        this.subscribeStates('clients.resolution');

        // ── Idle-return control (issue #638) ──────────────────────────────────
        // Writes are normalised + acked in onStateChange; the snooze counts itself
        // down here so a pause always expires, even if the device that started it
        // never comes back.
        this.subscribeStates('idleReturn.*');
        this.subscribeStates('clients.*.idleReturn.*');
        // Idle state (#822): only the per-client delay needs normalising.
        this.subscribeStates('clients.*.idle.delay');
        // Idle summary across all clients (#868): changes trigger a run, the interval
        // drops clients whose heartbeat stopped (switched off, browser closed).
        this.subscribeStates('clients.*.idle.active');
        this.subscribeStates('clients.*.idle.enabled');
        this._idleSummaryInterval = this.setInterval(() => this._scheduleIdleSummary(), 30000);
        this._scheduleIdleSummary();
        this._idleReturnInterval = this.setInterval(
            () => this._idleReturnTick().catch((e) => this.log.warn(`[idleReturn] tick error: ${e.message}`)),
            60000,
        );

        // Navigate selector: relay target selections and keep dropdowns in sync
        // with the dashboard config (views/tabs added, renamed or removed).
        this.subscribeStates('navigate.target');
        this.subscribeStates('clients.*.navigate.target');
        // Renames: mirror clients.<id>.info.name onto the client channel (#624).
        this.subscribeStates('clients.*.info.name');
        this.subscribeStates('config.dashboard');
        // Foreign writes to the config states — a script or another tool writing
        // aura.0.config.* without ack — keep their previous value in the backup
        // ring (lib/configGuard). The frontend and the MCP server back up their own
        // acknowledged writes, so those pass through untouched.
        this._configGuard = createConfigGuard(this);
        await this._configGuard.prime();
        for (const short of Object.keys(CONFIG_KEYS)) {
            if (short !== 'config.dashboard') this.subscribeStates(short);
        }
        await this._initConfigRevision();
        await this._initInstallId();
        // Also completes the object tree of every known client (navigate.*, popup.*,
        // messages.*) and syncs the per-layout message datapoints.
        await this._syncNavigateTargets();

        // ── Messages (issue #429) ─────────────────────────────────────────────
        this.subscribeStates('messages.send');
        this.subscribeStates('messages.ack');
        this.subscribeStates('messages.dismiss');
        this.subscribeStates('messages.clear');
        this.subscribeStates('clients.*.messages.send');
        this.subscribeStates('layouts.*.messages.send');
        this.subscribeStates('config.messageDefaults');
        await this._loadMessageDefaults();
        // Re-publish the counter so a restart cannot leave a stale value behind
        // (retention may have expired entries while the adapter was down).
        await this._updateMessageHistory((history) => history);

        // ── Speech output (issue #834) ────────────────────────────────────────
        // speech.say is consumed by the clients; the adapter only relays SayIt's
        // browser announcements until SayIt can address Aura itself.
        this._sayit = createSayitBridge(this, { announce: (p) => this._announce(p) });
        this.on('fileChange', (id, fileName, size) => this._sayit?.onFileChange(id, fileName, size));
        this.subscribeForeignObjectsAsync(`${SAYIT_PREFIX}*`).catch((e) =>
            this.log.warn(`[sayit] could not subscribe: ${e.message}`),
        );
        await this._sayit.scan();

        // Announcement rules of Admin → Ansagen (#834 phase 4), run here so a lock
        // holds across devices and nothing depends on an open dashboard.
        /** @type {Record<string, number>} */
        let announcementLog = {};
        try {
            const st = await this.getStateAsync('speech.announcementLog');
            const parsed = st && st.val ? JSON.parse(String(st.val)) : {};
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) announcementLog = parsed;
        } catch {
            /* a broken log only forgets the locks */
        }
        this._announcements = createAnnouncements(this, {
            announce: (p) => this._announce(p),
            subscribe: (id) => this._foreignSub(id, 'announcement'),
            unsubscribe: (id) => this._foreignUnsub(id, 'announcement'),
            lastFired: announcementLog,
            speechBase: (speakerIp) => this._speechBase(speakerIp),
            lang: () => this._systemLanguage(),
            saveLastFired: (log) =>
                this.setStateAsync('speech.announcementLog', { val: JSON.stringify(log), ack: true }).catch((e) =>
                    this.log.warn(`[announcements] could not save the lock: ${e.message}`),
                ),
        });
        this.subscribeStates('config.announcements');
        try {
            const st = await this.getStateAsync('config.announcements');
            await this._announcements.load(st ? st.val : '');
        } catch (e) {
            this.log.warn(`[announcements] could not load the rules: ${e.message}`);
        }

        // ── Timer widget scheduler ─────────────────────────────────────────────
        // Subscribe to per-widget config/enabled DPs and run a tick to evaluate
        // due triggers. The frontend (TimerWidget) writes config as JSON to
        // aura.<inst>.timers.<widgetId>.config and master state to .enabled.
        this.subscribeStates('timers.*');
        // Also watch for new timer state OBJECTS — when a fresh widget is created
        // (especially as a copy of an existing one) the frontend calls setObject for
        // aura.0.timers.<UUID>.{config,enabled} before writing the value. Some
        // backends do not deliver the very first setState through the pattern
        // subscription installed at startup, so the new widget would only get
        // picked up on the next adapter restart. The object-change handler ingests
        // the current value as soon as the object appears, so the scheduler sees
        // the widget within seconds instead of requiring a restart.
        this.subscribeObjects('timers.*');
        this._timerState = new Map(); // widgetId → { enabled, payload }
        this._timerFired = new Set(); // dedupe key → true (cleared at midnight)
        this._timerException = new Map(); // widgetId → active exception signature or null (#757)
        this._timerReapplyEnsured = new Map(); // widgetId → Promise<boolean>: reapply/lastRun/nextRun exist (#872, #1073)
        this._timerNextWritten = new Map(); // widgetId → nextRun value last written (#1073)
        this._timerNextSoon = new Map(); // widgetId → pending nextRun refresh after a config change
        this._timerAdoptSoon = new Map(); // widgetId → pending take-over of running ranges after a change (#1122)
        this._timerSkippedStarts = new Set(); // `${widgetId}:${eventId}:${ts}` range starts skipped by skipNext (#1122)
        this._timerWatch = new Map(); // widgetId → events still watching their condition (#1107, lib/timerWatch.js)
        this._timerWatchDps = new Map(); // widgetId → condition datapoints subscribed for them
        this._timerLastDay = this._currentDayKey();
        await this._loadAstroLocation();
        try {
            const existing = await this.getStatesAsync(`${this.namespace}.timers.*`);
            for (const [fullId, st] of Object.entries(existing || {})) {
                if (!st) continue;
                const watch = fullId.match(/\.timers\.([^.]+)\.watch$/);
                if (watch) {
                    const list = parseWatch(st.val);
                    if (list.length) this._timerWatch.set(watch[1], list);
                    continue;
                }
                this._ingestTimerState(fullId, st.val);
            }
            this.log.debug(`[timers] loaded ${this._timerState.size} timer widget(s)`);
        } catch (e) {
            this.log.warn(`[timers] initial scan failed: ${e.message}`);
        }
        // Untitled timers used to be created as "Zeitschaltuhr" — English object names now.
        for (const [widgetId, entry] of this._timerState.entries()) {
            try {
                const ch = await this.getObjectAsync(`timers.${widgetId}`);
                if (ch?.common?.name === 'Zeitschaltuhr') {
                    await this._syncTimerName(widgetId, entry.payload?.title);
                }
            } catch (e) {
                this.log.debug(`[timers] rename of ${widgetId} failed: ${e.message}`);
            }
        }
        // Catch up what was missed while the adapter was down (#872).
        for (const [widgetId, entry] of this._timerState.entries()) {
            if (entry.payload?.reapplyOnStart !== true) continue;
            await this._timerReapply(widgetId, 'adapter start').catch((e) =>
                this.log.warn(`[timers] reapply on start failed (${widgetId}): ${e.message}`),
            );
        }
        // Events still waiting for their condition (#1107): subscribe again and catch up
        // what came true while the adapter was down, if the window is still open.
        for (const widgetId of [...this._timerWatch.keys()]) {
            void this._timerWatchRun(widgetId);
        }
        const tickSec = Math.max(5, Math.min(600, Number(this.config.timerTickSeconds) || 30));
        this._timerTickMs = tickSec * 1000;
        this._timerInterval = this.setInterval(
            () => this._timerTick().catch((e) => this.log.warn(`[timers] tick error: ${e.message}`)),
            this._timerTickMs,
        );
        this.log.debug(`[timers] scheduler tick = ${tickSec}s`);

        // ── Countdown widget engine (#675) ─────────────────────────────────────
        // The CountdownWidget publishes its config to countdowns.<key>.config and
        // writes commands to .cmd; the engine runs the countdown here so it
        // survives a closed tab, and re-arms from the persisted endTs after a
        // restart. Status goes back through .state/.endTs/.remainingMs/.durationMs.
        this.subscribeStates('countdowns.*');
        this.subscribeObjects('countdowns.*');
        this._countdownObjectsEnsured = new Set();
        this._countdowns = new CountdownEngine({
            ...adapterTimers(this),
            log: this.log,
            writeStatus: (key, status) => this._writeCountdownStatus(key, status),
            writeTarget: (dp, raw, why) => this._writeCountdownTarget(dp, raw, why),
            onEnded: (key, entry) => this._announceCountdownEnd(key, entry),
        });
        try {
            const existing = await this.getStatesAsync(`${this.namespace}.countdowns.*`);
            this._ingestCountdownScan(existing || {});
            await this._countdowns.restore();
            await this._syncCountdownTriggers();
            this.log.debug(`[countdowns] loaded ${this._countdowns.size} countdown(s)`);
        } catch (e) {
            this.log.warn(`[countdowns] initial scan failed: ${e.message}`);
        }

        // ── Schaltzentrale (#1096, lib/automationRegistry.js) ──────────────────
        // Every timer and countdown with the place its widget sits, for the
        // automation widget: automations.registry.
        await this._initAutomationRegistry();

        // ── Statusübersicht: remembered hints (lib/statusLatch.js) ──────────────
        // Widgets announce the datapoints they watch through status.register; the
        // adapter subscribes them itself, so a weak battery is remembered even
        // while no browser is open. Entries go out through status.<cat>.list.
        await this._initStatusLatch();

        // ── Widget content as datapoints (#798, lib/widgetPublish.js) ───────────
        // Lists and the Statusübersicht with publishCount write count/items/text/ts
        // to lists.<widgetId>, computed here so a report is right with no browser open.
        await this._initWidgetPublish();

        // ── Amortisation (#1093, lib/paybackPublish.js) ─────────────────────────
        // Results to payback.<widgetId>, and every new kWh valued with the price of
        // its moment, so a dynamic tariff counts as it was.
        await this._initPayback();

        // ── Dynamische Liste: periodic sync (#893, lib/autoListSync.js) ─────────
        // Searches the autolist filters in the adapter's own rhythm and writes the
        // entries once, instead of every open browser doing it on its own.
        this._initAutoListSync();

        // ── Live log relay for AdapterLogsWidget ───────────────────────────────────
        // The iobroker.web socket exposed to the frontend cannot deliver `requireLog`
        // events to anonymous users, so we collect logs here. The widget polls
        // `getRecentLogs(sinceSeq)` through sendTo and receives only the delta.
        this._logBuffer = [];
        this._logSeq = 0;
        this._logBufferLimit = 500;
        const pushLog = (entry) => {
            if (!entry) return;
            this._logSeq = (this._logSeq + 1) | 0;
            const enriched = {
                seq: this._logSeq,
                severity: entry.severity || 'info',
                ts: typeof entry.ts === 'number' ? entry.ts : Date.now(),
                message: String(entry.message ?? ''),
                from: String(entry.from ?? ''),
            };
            this._logBuffer.push(enriched);
            if (this._logBuffer.length > this._logBufferLimit) {
                this._logBuffer.splice(0, this._logBuffer.length - this._logBufferLimit);
            }
        };
        try {
            // js-controller forwards every system log via the 'log' event on the
            // adapter event emitter as long as requireLog(true) is active.
            // Register listener first so we never miss an entry between
            // requireLog() returning and the first incoming forward.
            this.on('log', pushLog);
            if (typeof this.requireLog === 'function') {
                this.requireLog(true);
            } else {
                this.log.warn('[adapter-logs] requireLog method not available on this js-controller version');
            }
            // Seed entry so the widget shows immediate confirmation that the relay
            // is active even on a quiet system.
            pushLog({
                severity: 'info',
                ts: Date.now(),
                message: 'Aura log relay activated (requireLog=true).',
                from: this.namespace,
            });
            this.log.debug('[adapter-logs] requireLog active — relay ready');
        } catch (e) {
            this.log.warn(`[adapter-logs] requireLog failed: ${e?.message ?? e}`);
        }

        // ── Frontend load-time metrics ─────────────────────────────────────────────
        // The frontend measures its own load performance (initial load, paint,
        // socket warm-up, tab switches, long tasks) and posts samples via
        // sendTo('perfLog'). We keep a persisted ring buffer — analogous to the log
        // relay above — that the "Ladezeiten" widget reads back through
        // getLoadHistory, and mirror each metric's latest value into aura.0.metrics.*
        // so it is visible in the object tree and can optionally be historised by a
        // history adapter.
        this._perfBuffer = [];
        this._perfSeq = 0;
        this._perfBufferLimit = 1000;
        this._perfDirty = false;
        this._perfPersistTimer = null;
        // Per-widget / per-command performance attribution. RAM-only: each client
        // sends a rolling snapshot (perfBreakdown) that we keep as the latest per
        // client; the widget reads it back via getPerfBreakdown. Repopulates within
        // seconds after a restart, so it is not persisted.
        this._perfBreakdownByClient = {};
        this._perfBreakdownClientLimit = 50;
        const PERF_METRICS = {
            initialLoad: 'Initial page load (navigation → loadEventEnd)',
            firstContentfulPaint: 'First contentful paint',
            socketToFirstState: 'WebSocket connect → first state',
            tabSwitch: 'Tab switch (activation → rendered)',
            longTaskMax: 'Longest long-task in session',
            ttfb: 'Time to first byte (RTT + server)',
            transfer: 'Document download (response transfer)',
            dns: 'DNS lookup',
            tcp: 'Connection setup (TCP/TLS)',
            backendPing: 'Backend round-trip time (RTT)',
        };
        this._perfMetricKeys = Object.keys(PERF_METRICS);
        try {
            await this.setObjectNotExistsAsync('metrics', {
                type: 'channel',
                common: { name: 'Frontend load-time metrics' },
                native: {},
            });
            for (const [key, name] of Object.entries(PERF_METRICS)) {
                await this.setObjectNotExistsAsync(`metrics.${key}`, {
                    type: 'state',
                    common: { name, type: 'number', role: 'value', unit: 'ms', read: true, write: false, def: 0 },
                    native: {},
                });
            }
            // Meta namespace for the persisted history file (like `backups` above).
            await this.setObjectNotExistsAsync('perfdata', {
                type: 'meta',
                common: { name: 'Load-time history files', type: 'meta.user' },
                native: {},
            });
            // Seed the ring buffer from the persisted history so the chart keeps its
            // trend across adapter restarts.
            try {
                const raw = await this.readFileAsync(`${this.namespace}.perfdata`, 'loadHistory.json');
                const blob = raw && raw.file != null ? raw.file : raw;
                const text = Buffer.isBuffer(blob) ? blob.toString('utf8') : typeof blob === 'string' ? blob : null;
                if (text) {
                    const parsed = JSON.parse(text);
                    if (Array.isArray(parsed)) {
                        this._perfBuffer = parsed.slice(-this._perfBufferLimit);
                        this._perfSeq = this._perfBuffer.reduce((mx, e) => Math.max(mx, e?.seq | 0), 0);
                    }
                }
            } catch {
                /* no history yet — ignore */
            }
            this.log.debug(`[perf] load-time metrics ready (${this._perfBuffer.length} historical sample(s))`);
        } catch (e) {
            this.log.warn(`[perf] metrics init failed: ${e?.message ?? e}`);
        }

        await this.startHttpServer();
        this._startUpdateCheck();
        this.setState('info.connection', true, true);
        this.log.debug('aura ready');
    }

    // ── Timer scheduler helpers ──────────────────────────────────────────────

    _currentDayKey(d = new Date()) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    /**
     * Parse a state value coming from one of the timers.* DPs and update the
     * in-memory schedule map. Called both during initial scan and on state changes.
     */
    /** Schaltzentrale (#1096): automations.registry, rebuilt when config, vault or the set of keys changes. */
    async _initAutomationRegistry() {
        await this.extendObjectAsync('automations', {
            type: 'folder',
            common: { name: 'Schaltzentrale' },
            native: {},
        });
        await this.extendObjectAsync('automations.registry', {
            type: 'state',
            common: {
                name: 'Timers and countdowns of the dashboard (JSON)',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });
        // Pause of all timers (#1096): pauseAll = on/off, pauseUntil = end in ms (0 = none).
        await this.extendObjectAsync('automations.pauseAll', {
            type: 'state',
            common: {
                name: 'Pause all timers',
                desc: 'true = no timer writes; ends at pauseUntil, or when set to false',
                type: 'boolean',
                role: 'switch',
                read: true,
                write: true,
                def: false,
            },
            native: {},
        });
        await this.extendObjectAsync('automations.pauseUntil', {
            type: 'state',
            common: {
                name: 'Pause all timers until',
                desc: 'End of the pause (ms); writing a future time pauses all timers until then. 0 = no end',
                type: 'number',
                role: 'value.time',
                read: true,
                write: true,
                def: 0,
            },
            native: {},
        });
        await this.extendObjectAsync('automations.pauseSnapshot', {
            type: 'state',
            common: {
                name: 'Scripts stopped by "pause all"',
                desc: 'JSON list of the released scripts that were running when the pause began; started again when it ends',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '[]',
            },
            native: {},
        });
        const pauseAll = await this.getStateAsync('automations.pauseAll').catch(() => null);
        const pauseUntil = await this.getStateAsync('automations.pauseUntil').catch(() => null);
        this._automationPause = {
            active: pauseAll?.val === true,
            until: pauseAll?.val === true ? toTs(pauseUntil?.val) : 0,
        };
        this.subscribeStates('automations.pauseAll');
        this.subscribeStates('automations.pauseUntil');
        this.subscribeStates('config.automations');
        this._automationRegistry = createAutomationRegistry({
            readConfig: async () => {
                const [dashboard, groupDefs, popupConfig, automations] = await Promise.all(
                    ['config.dashboard', 'config.group-defs', 'config.popup-config', 'config.automations'].map(
                        async (id) => {
                            const st = await this.getStateAsync(id);
                            return st ? st.val : null;
                        },
                    ),
                );
                return { dashboard, groupDefs, popupConfig, automations };
            },
            scriptNames: async (ids) => {
                const names = new Map();
                for (const id of ids) {
                    /** @type {any} */
                    const obj = await this.getForeignObjectAsync(id).catch(() => null);
                    if (!obj || obj.type !== 'script') continue;
                    const n = obj.common && obj.common.name;
                    const label = typeof n === 'string' ? n : n && (n.de || n.en || Object.values(n)[0]);
                    names.set(id, label || id.split('.').pop());
                }
                return names;
            },
            live: () => {
                const timers = new Map();
                for (const [key, entry] of this._timerState || []) {
                    if (entry && entry.payload) timers.set(key, entry.payload);
                }
                const countdowns = new Map();
                for (const key of this._countdowns ? this._countdowns.keys() : []) {
                    countdowns.set(key, this._countdowns.config(key) || {});
                }
                return { timers, countdowns };
            },
            vault: () => this._vaultContentRoot(),
            rooms: async () => {
                const enums = (await this.getForeignObjectsAsync('enum.rooms.*', 'enum')) || {};
                const members = new Map();
                for (const [id, obj] of Object.entries(enums)) {
                    const name = obj && obj.common && obj.common.name;
                    const label =
                        (typeof name === 'string' ? name : name && (name.de || name.en || Object.values(name)[0])) ||
                        id.split('.').pop();
                    for (const m of (obj && obj.common && obj.common.members) || []) {
                        if (!members.has(m)) members.set(m, []);
                        members.get(m).push(label);
                    }
                }
                return members;
            },
            write: async (val) => {
                await this.setStateAsync('automations.registry', { val, ack: true });
            },
            timers: adapterTimers(this),
            log: this.log,
        });
        this._automationRegistry.schedule(0);
    }

    _ingestTimerState(fullId, val) {
        // fullId: aura.<inst>.timers.<widgetId>.{config|enabled}
        const m = fullId.match(/^.+\.timers\.([^.]+)\.(config|enabled|pausedUntil|skipNext)$/);
        if (!m) return;
        const widgetId = m[1];
        const kind = m[2];
        const entry = this._timerState.get(widgetId) || { enabled: true, payload: null };
        if (kind === 'pausedUntil') {
            entry.pausedUntil = toTs(val);
        } else if (kind === 'skipNext') {
            entry.skip = parseSkip(val);
        } else if (kind === 'enabled') {
            entry.enabled = val === true || val === 'true' || val === 1 || val === '1';
        } else if (kind === 'config') {
            if (val == null || val === '') {
                entry.payload = null;
            } else {
                try {
                    entry.payload = typeof val === 'string' ? JSON.parse(val) : val;
                } catch (e) {
                    this.log.warn(`[timers] config parse error (${widgetId}): ${e.message}`);
                    entry.payload = null;
                }
            }
            // NOTE: we deliberately do NOT call _syncTimerName here. TimerWidget
            // republishes the config state on every keystroke while mounted, so a
            // rename-on-ingest would spam the object DB. Title sync happens only on
            // explicit save via the renameTimer onMessage handler.
            if (entry.payload) void this._ensureTimerReapplyObject(widgetId, entry.payload.title);
        }
        // Switched off, emptied or paused: staggered writes still pending must not land (#974, #1096).
        if (!entry.enabled || !entry.payload || this._timerPauseEnd(entry, Date.now())) {
            this._staggerWriter?.cancel(`timer:${widgetId}`);
        }
        this._timerState.set(widgetId, entry);
        this._timerScheduleNextRefresh(widgetId);
    }

    /**
     * An edited schedule shows its new next write within a second instead of on the
     * next tick (#1073). Debounced: the widget republishes its config on every edit.
     */
    _timerScheduleNextRefresh(widgetId) {
        if (!this._timerNextSoon) return;
        const timers = adapterTimers(this);
        timers.clearTimeout(this._timerNextSoon.get(widgetId));
        this._timerNextSoon.set(
            widgetId,
            timers.setTimeout(() => {
                this._timerNextSoon.delete(widgetId);
                this._timerRefreshNext(widgetId).catch((e) =>
                    this.log.debug(`[timers] nextRun refresh failed (${widgetId}): ${e.message}`),
                );
            }, 1000),
        );
    }

    /**
     * Take over running ranges after a change (#1122), debounced like the nextRun
     * refresh: the widget republishes its config on every edit.
     */
    _timerScheduleAdopt(widgetId) {
        if (!this._timerAdoptSoon) return;
        const timers = adapterTimers(this);
        timers.clearTimeout(this._timerAdoptSoon.get(widgetId));
        this._timerAdoptSoon.set(
            widgetId,
            timers.setTimeout(() => {
                this._timerAdoptSoon.delete(widgetId);
                this._timerAdoptRunningRanges(widgetId).catch((e) =>
                    this.log.warn(`[timers] running range not taken over (${widgetId}): ${e.message}`),
                );
            }, 1500),
        );
    }

    /**
     * A range that follows its condition (#1107) and runs right now, but nobody follows
     * it: the event was created or edited after its start, or the timer was switched
     * on during it (#1122). The scheduler only acts on a start inside its tick window,
     * so such a range used to wait for its next start — "sunset to sunrise" created at
     * 18:00 did nothing until the next evening. It now follows from here, as if its
     * start had found the condition not met: met now = switched on, else nothing written.
     * A start left out with "skip next write" stays left out.
     *
     * An event edited while its target was on keeps that: a condition that has stopped
     * holding meanwhile still switches it back (#1134).
     *
     * @param {string} widgetId the timer
     * @param {boolean} [oneWayOnly] only events that never switch back (#1134): they watch
     *   whenever their range runs, also after a restart, a pause or a holiday value
     */
    async _timerAdoptRunningRanges(widgetId, oneWayOnly = false) {
        const entry = this._timerState.get(widgetId);
        const payload = entry?.payload;
        if (!entry || !entry.enabled || !payload || !Array.isArray(payload.events)) return;
        const nowMs = Date.now();
        if (this._timerPauseEnd(entry, nowMs)) return;
        if (!timerHasWork(payload, this._timerTargets(payload))) return;
        const holidays = await this._resolveSpecialDays(payload.holidaysDp);
        const vacation = await this._resolveSpecialDays(payload.vacationDp);
        const exc = activeException(payload, holidays, vacation, this._currentDayKey(new Date(nowMs)));
        if (oneWayOnly && exc) return;
        const astroAt = this._timerAstroAt();
        const has = (ev) => auraShared.timerEventHasConditions(ev, payload);
        let adopted = 0;
        for (const ev of payload.events) {
            if (!ev || !ev.enabled || !ev.trigger) continue;
            if (ev.trigger.kind !== 'range' && ev.trigger.kind !== 'dailyRange') continue;
            if (suppressedByException(ev, exc)) continue;
            if (watchMode(ev, has(ev)) !== 'follow') continue;
            const oneWay = isOneWay(ev, has(ev));
            if (oneWayOnly && !oneWay) continue;
            const known = this._timerWatchList(widgetId).find((w) => w.eventId === ev.id);
            if (known && watchEvent(known, payload, has)) continue;
            // The event's own last write: its start (range running) or its end (range over).
            const last = lastDueWrite({ ...payload, events: [ev] }, new Date(nowMs), holidays, vacation, astroAt);
            if (!last || last.invert) continue;
            const toTs = rangeEndAfter(ev, last.ts, astroAt);
            if (!(toTs > nowMs)) continue;
            if (this._timerSkippedStarts?.has(`${widgetId}:${ev.id}:${last.ts}`)) continue;
            this.log.debug(
                `[timers] ${payload.title || widgetId}: ${ev.label || ev.id} — range running, follows its condition from now`,
            );
            const wasOn = !oneWay && known?.mode === 'follow' && known.on === true && !known.oneWay;
            await this._timerWatchQueue(() =>
                this._timerWatchAdd(widgetId, ev, 'follow', last.ts, toTs, {
                    on: wasOn,
                    ...(wasOn ? { announced: true } : {}),
                    ...(oneWay ? { oneWay: true } : {}),
                }),
            );
            adopted++;
        }
        if (adopted) await this._timerWatchRun(widgetId);
    }

    /**
     * timers.<id>.nextRun (#1073): the next write the scheduler will make, as JSON
     * { ts, eventId, label, value, source }, '' when nothing is planned. Written
     * only when it changes; holidays/vacation are passed in by the tick.
     */
    async _timerRefreshNext(widgetId, holidays, vacation) {
        const entry = this._timerState.get(widgetId);
        let json = '';
        const payload = entry?.payload;
        if (entry && entry.enabled && payload && Array.isArray(payload.events)) {
            const targets = this._timerTargets(payload);
            if (timerHasWork(payload, targets)) {
                const hol = holidays ?? (await this._resolveSpecialDays(payload.holidaysDp));
                const vac = vacation ?? (await this._resolveSpecialDays(payload.vacationDp));
                const astro = (event, date, offsetMin) => this._computeAstroDate(event, date, offsetMin);
                // Paused: the first write after the pause; a skipped write is left out (#1096).
                const next = nextWithPause(
                    (from) => nextDueWrite(this._timerPlanned(payload), from, hol, vac, astro),
                    new Date(),
                    this._timerPauseEnd(entry, Date.now()),
                    entry.skip,
                );
                if (next) {
                    json = JSON.stringify({
                        ts: next.ts,
                        eventId: next.ev?.id ?? null,
                        label:
                            next.source === 'exception'
                                ? this._exceptionLabel(next.exceptionKind)
                                : next.ev?.label || null,
                        value: targets.length ? this._timerWriteValue(payload, next.baseValue, next.invert) : null,
                        source: next.source,
                        // Only decided at the moment: "(only if …)" in the widget (#1107).
                        ...(next.source === 'event' && auraShared.timerEventHasConditions(next.ev, payload)
                            ? { conditional: true }
                            : {}),
                    });
                }
            }
        }
        this._timerNextWritten ??= new Map();
        if (this._timerNextWritten.get(widgetId) === json) return;
        if (!(await this._ensureTimerReapplyObject(widgetId, payload?.title))) return;
        this._timerNextWritten.set(widgetId, json);
        await this.setStateAsync(`timers.${widgetId}.nextRun`, json, true);
    }

    /**
     * The value a write puts on the main target. The end of a range writes the admin's
     * "off" value (#1135; the "on" value when the range itself wrote "off"), without one
     * the opposite: true → false, 42 → 0, text → ''.
     */
    _timerWriteValue(payload, baseValue, invert) {
        const v = this._parseValue(baseValue);
        if (!invert) return v;
        const { on, off, ownOff } = this._timerOnOff(payload);
        if (ownOff) return v === off && v !== on ? on : off;
        return this._timerOpposite(v);
    }

    _timerOpposite(v) {
        return typeof v === 'boolean' ? !v : typeof v === 'number' ? 0 : '';
    }

    /** The main target's "on" and "off" value (#1135): value / offValue, off defaults to the opposite. */
    _timerOnOff(payload) {
        const set = (raw) => typeof raw === 'string' && raw.trim() !== '';
        const on = this._parseValue(set(payload?.value) ? payload.value : 'true');
        const ownOff = set(payload?.offValue);
        return { on, off: ownOff ? this._parseValue(payload.offValue) : this._timerOpposite(on), ownOff };
    }

    /** timers.<id>.lastRun (#1073): what the scheduler wrote last, JSON { ts, eventId, label, value, source }. */
    async _timerSetLastRun(widgetId, info) {
        try {
            const title = this._timerState.get(widgetId)?.payload?.title;
            if (!(await this._ensureTimerReapplyObject(widgetId, title))) return;
            await this.setStateAsync(`timers.${widgetId}.lastRun`, JSON.stringify(info), true);
        } catch (e) {
            this.log.debug(`[timers] lastRun write failed (${widgetId}): ${e.message}`);
        }
    }

    async _syncTimerName(widgetId, title) {
        const base = `timers.${widgetId}`;
        const ch = await this.getObjectAsync(base);
        if (!ch) return;
        const want = title || 'Timer';
        if (ch.common?.name === want) return;
        await this.extendObjectAsync(base, { common: { name: want } });
        await this.extendObjectAsync(`${base}.config`, { common: { name: `${want} — config` } });
        await this.extendObjectAsync(`${base}.enabled`, { common: { name: `${want} — enabled` } });
        for (const sub of ['reapply', 'lastRun', 'lastSkip', 'nextRun', 'watch']) {
            if (await this.getObjectAsync(`${base}.${sub}`)) {
                await this.extendObjectAsync(`${base}.${sub}`, { common: { name: `${want} — ${sub}` } });
            }
        }
        this.log.info(`[timers] renamed ${this.namespace}.${base} → "${want}"`);
    }

    async _resolveSpecialDays(dp) {
        if (!dp) return parseSpecialDays(null);
        try {
            const st = await this.getForeignStateAsync(dp);
            return parseSpecialDays(st ? st.val : null);
        } catch {
            return parseSpecialDays(null);
        }
    }

    _weekdayMatches(weekdays, date) {
        if (!Array.isArray(weekdays) || weekdays.length === 0) return false;
        const map = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
        return weekdays.includes(map[date.getDay()]);
    }

    _parseValue(raw) {
        if (typeof raw !== 'string') return raw;
        const s = raw.trim();
        if (s === '') return '';
        if (s.toLowerCase() === 'true') return true;
        if (s.toLowerCase() === 'false') return false;
        // German decimal comma too: "14,5" must reach a number DP as 14.5 (#769).
        if (/^-?\d+([.,]\d+)?$/.test(s)) return Number(s.replace(',', '.'));
        return s;
    }

    _astroPattern(event) {
        // Map our event names to SunCalc.getTimes() result keys.
        if (event === 'sunrise') return 'sunrise';
        if (event === 'sunset') return 'sunset';
        if (event === 'dawn') return 'dawn';
        if (event === 'dusk') return 'dusk';
        if (event === 'solarNoon') return 'solarNoon';
        return 'sunset';
    }

    /**
     * Load latitude/longitude from system.config once at scheduler startup and
     * cache them for astro calculations. We do NOT rely on the host's
     * this.getAstroDate(): that method is provided by js-controller at runtime
     * and is absent on some hosts ("this.getAstroDate is not a function"), so we
     * compute sun times locally with the bundled `suncalc` dependency instead.
     * Missing coordinates leave the cache undefined → astro events are skipped.
     */
    async _loadAstroLocation() {
        this._astroLat = undefined;
        this._astroLon = undefined;
        try {
            const sys = await this.getForeignObjectAsync('system.config');
            const lat = Number(sys && sys.common && sys.common.latitude);
            const lon = Number(sys && sys.common && sys.common.longitude);
            if (Number.isFinite(lat) && Number.isFinite(lon)) {
                this._astroLat = lat;
                this._astroLon = lon;
                this.log.debug(`[timers] astro location ${lat}, ${lon}`);
            } else {
                this.log.warn('[timers] no latitude/longitude in system.config — astro timer events will not fire');
            }
        } catch (e) {
            this.log.warn(`[timers] could not read system.config for astro: ${e.message}`);
        }
    }

    /**
     * Compute the astro Date for the given event on the day of `date`, applying
     * an optional offset in minutes. Returns null when coordinates are missing
     * or SunCalc cannot resolve the event (e.g. polar day/night → Invalid Date).
     */
    _computeAstroDate(event, date, offsetMin) {
        if (!Number.isFinite(this._astroLat) || !Number.isFinite(this._astroLon)) return null;
        const times = SunCalc.getTimes(date, this._astroLat, this._astroLon);
        const base = times[this._astroPattern(event)];
        if (!(base instanceof Date) || Number.isNaN(base.getTime())) return null;
        return new Date(base.getTime() + (Number(offsetMin) || 0) * 60000);
    }

    /** The astro resolver the pure timer modules take: (event, date, offsetMin) → Date | null. */
    _timerAstroAt() {
        return (event, date, offsetMin) => this._computeAstroDate(event, date, offsetMin);
    }

    async _filterPasses(ev, date, holidays, vacation) {
        return timerFilterPasses(ev, date, holidays, vacation);
    }

    /** Every DP a timer writes: targetDp plus extraTargetDps (#774), trimmed and deduplicated. */
    _timerTargets(payload) {
        const all = [payload.targetDp, ...(Array.isArray(payload.extraTargetDps) ? payload.extraTargetDps : [])];
        return [...new Set(all.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()))];
    }

    /**
     * The timer's targets with their delay after the trigger (#974): targetDp at 0,
     * extraTargetDps[i] at extraTargetDelays[i] ms, with its own values from
     * extraTargetValues[i] (#1135). Same order and dedupe as _timerTargets.
     */
    _timerTargetItems(payload) {
        const extras = Array.isArray(payload.extraTargetDps) ? payload.extraTargetDps : [];
        const delays = Array.isArray(payload.extraTargetDelays) ? payload.extraTargetDelays : [];
        const values = Array.isArray(payload.extraTargetValues) ? payload.extraTargetValues : [];
        const all = [
            { id: payload.targetDp, delayMs: 0, own: null },
            ...extras.map((id, i) => ({ id, delayMs: delays[i], own: values[i], extraIndex: i })),
        ];
        const seen = new Set();
        const out = [];
        for (const it of all) {
            if (typeof it.id !== 'string' || !it.id.trim()) continue;
            const id = it.id.trim();
            if (seen.has(id)) continue;
            seen.add(id);
            out.push({ id, delayMs: clampDelay(it.delayMs), own: it.own, extraIndex: it.extraIndex });
        }
        return out;
    }

    /**
     * What a further target gets when the main target gets `val` (#1135): its own "off"
     * value when that is the main target's off value or false / 0 / '', its own "on" value
     * for anything else; without one the same value. Mirrored in
     * src-vis/utils/timerValue.ts (extraTargetValue).
     */
    _timerTargetValue(payload, own, val) {
        const { on, off } = this._timerOnOff(payload);
        const isOff = val !== on && (val === off || val === false || val === 0 || val === '');
        const raw = isOff ? own?.off : own?.on;
        return typeof raw === 'string' && raw.trim() !== '' ? this._parseValue(raw) : val;
    }

    /** Shared engine for delayed writes (#974) — timer targets and staggered group actions. */
    _stagger() {
        if (!this._staggerWriter) {
            this._staggerWriter = new StaggeredWriter({
                write: (id, val) => this.setForeignStateAsync(id, val, false),
                ...adapterTimers(this),
            });
        }
        return this._staggerWriter;
    }

    /**
     * Write the timer's value to all its targets. Targets with a delay (#974) are
     * written later; a new write of the same timer drops those still pending.
     */
    async _writeTarget(widgetId, payload, baseValue, ev, override, source = 'event') {
        const val = override !== undefined ? override : this._parseValue(baseValue);
        const name = ev.label || ev.id;
        // The chosen list entry may name a value per further target (#1135). Not when switching
        // back (override): that always writes the on/off columns.
        const chosen = override === undefined ? eventValueChoice(ev, payload)?.extraValues : null;
        const items = this._timerTargetItems(payload).map(({ id, delayMs, own, extraIndex }) => {
            const raw = extraIndex === undefined ? undefined : chosen?.[extraIndex];
            const hasRaw = typeof raw === 'string' && raw.trim() !== '';
            return {
                id,
                delayMs,
                val: hasRaw ? this._parseValue(raw) : this._timerTargetValue(payload, own, val),
            };
        });
        const write = async (id, targetVal) => {
            try {
                await this.setForeignStateAsync(id, targetVal, false);
                this.log.debug(`[timers] fired ${name}: ${id} ← ${JSON.stringify(targetVal)}`);
            } catch (e) {
                this.log.warn(`[timers] write failed (${id}): ${e.message}`);
            }
        };
        const ts = Date.now();
        await this._stagger().run(`timer:${widgetId}`, items, write);
        await this._timerSetLastRun(widgetId, {
            ts,
            eventId: ev.id ?? null,
            label: ev.label || null,
            value: val,
            source,
        });
    }

    /**
     * One-shot disable for 'once' events — write back the updated config with
     * the event flipped to enabled=false so it doesn't fire again after restart.
     */
    async _disableOnceEvent(widgetId, eventId) {
        const entry = this._timerState.get(widgetId);
        if (!entry || !entry.payload || !Array.isArray(entry.payload.events)) return;
        const next = {
            ...entry.payload,
            events: entry.payload.events.map((e) => (e.id === eventId ? { ...e, enabled: false } : e)),
        };
        entry.payload = next;
        this._timerState.set(widgetId, entry);
        try {
            await this.setStateAsync(`timers.${widgetId}.config`, JSON.stringify(next), false);
        } catch (e) {
            this.log.warn(`[timers] could not persist disabled 'once' event: ${e.message}`);
        }
    }

    /**
     * Exception value (#757): write it once when the exception starts (or its
     * value changes), restore the regular schedule's last write when it ends.
     * After an adapter start an active exception is written once more; an
     * exception that ended while the adapter was down is not restored.
     */
    async _applyTimerException(widgetId, payload, exc, now, holidays, vacation) {
        const sig = exc ? `${exc.kind}:${exc.value}` : null;
        const prev = this._timerException.has(widgetId) ? this._timerException.get(widgetId) : null;
        if (sig === prev) return;
        this._timerException.set(widgetId, sig);
        if (exc) {
            await this._writeTarget(
                widgetId,
                payload,
                exc.value,
                { label: this._exceptionLabel(exc.kind) },
                undefined,
                'exception',
            );
            return;
        }
        if (!(await this._writeLastDue(widgetId, payload, now, holidays, vacation, 'restore'))) {
            this.log.debug(`[timers] ${this._exceptionLabel(prev.split(':')[0])} ended — no regular event to restore`);
        }
    }

    _exceptionLabel(kind) {
        return kind === 'vacation' ? 'vacation exception' : 'holiday exception';
    }

    /** Write what the regular schedule wrote last (see lastDueWrite); false when nothing is due. */
    async _writeLastDue(widgetId, payload, now, holidays, vacation, source) {
        const last = lastDueWrite(this._timerPlanned(payload), now, holidays, vacation, (event, date, offsetMin) =>
            this._computeAstroDate(event, date, offsetMin),
        );
        if (!last) return false;
        // Conditions (#1107): an event whose condition does not hold now writes nothing —
        // no stepping back to an older event. The end of a range has no own condition.
        if (!last.invert) {
            const check = await this._timerConditionCheck(payload, last.ev);
            // A range that follows its condition: inside the range the condition decides
            // between start and end value, and the range keeps following it from here.
            const toTs = rangeEndAfter(last.ev, last.ts, this._timerAstroAt());
            if (
                watchMode(last.ev, auraShared.timerEventHasConditions(last.ev, payload)) === 'follow' &&
                toTs > now.getTime()
            ) {
                await this._timerWatchQueue(() =>
                    this._timerWatchAdd(widgetId, last.ev, 'follow', last.ts, toTs, {
                        on: check.met,
                        announced: true,
                    }),
                );
                if (!check.met) {
                    this.log.info(
                        `[timers] ${payload.title || widgetId} (${source}): ${last.ev.label || last.ev.id} — ${this._timerConditionReason(check)}, end value written`,
                    );
                    await this._writeTarget(
                        widgetId,
                        payload,
                        last.baseValue,
                        last.ev,
                        this._timerWriteValue(payload, last.baseValue, true),
                        source,
                    );
                    return true;
                }
            } else if (!check.met) {
                this.log.info(
                    `[timers] ${payload.title || widgetId} (${source}): ${last.ev.label || last.ev.id} not written — ${this._timerConditionReason(check)}`,
                );
                return true;
            }
        }
        const override = last.invert ? this._timerWriteValue(payload, last.baseValue, true) : undefined;
        await this._writeTarget(widgetId, payload, last.baseValue, last.ev, override, source);
        return true;
    }

    /**
     * Conditions of a timer event (#1107), read fresh at the moment of the event.
     * A datapoint that does not exist or has no value reads as null, which makes its
     * clause fail — when in doubt the event does not switch.
     *
     * @returns {Promise<{met: boolean, missing: string[]}>} verdict and the datapoints without a value
     */
    async _timerConditionCheck(payload, ev) {
        const clauses = auraShared.timerEventClauses(ev, payload);
        if (!clauses.length) return { met: true, missing: [] };
        const values = new Map();
        const changedAt = new Map(); // last change per datapoint, for unchangedFor / changedWithin (#1134)
        const missing = [];
        for (const id of auraShared.timerConditionDps(clauses)) {
            let val = null;
            try {
                const st = await this.getForeignStateAsync(id);
                val = st ? st.val : null;
                if (st && Number.isFinite(st.lc)) changedAt.set(id, st.lc);
            } catch {
                val = null;
            }
            if (val === null || val === undefined) missing.push(id);
            values.set(id, val ?? null);
        }
        return { met: auraShared.timerConditionsMet(ev, payload, values, changedAt, Date.now()), missing };
    }

    /** Log text of an unmet condition. */
    _timerConditionReason(check) {
        return check.missing.length ? `condition not met (no value: ${check.missing.join(', ')})` : 'condition not met';
    }

    /** timers.<id>.lastSkip (#1107): the event left out last because its condition did not hold, JSON { ts, eventId, label, source: 'skipped' }. */
    async _timerSetLastSkip(widgetId, info) {
        try {
            const title = this._timerState.get(widgetId)?.payload?.title;
            if (!(await this._ensureTimerReapplyObject(widgetId, title))) return;
            await this.setStateAsync(`timers.${widgetId}.lastSkip`, JSON.stringify(info), true);
        } catch (e) {
            this.log.debug(`[timers] lastSkip write failed (${widgetId}): ${e.message}`);
        }
    }

    /**
     * Whether the start of this range was left out for its condition (#1107) — then its
     * end is left out too, or it would switch off what someone switched on by hand.
     * Read from lastSkip, so it holds across an adapter restart.
     */
    async _timerRangeStartSkipped(widgetId, ev, fromTs) {
        if (!Number.isFinite(fromTs)) return false;
        try {
            const st = await this.getStateAsync(`timers.${widgetId}.lastSkip`);
            const info = st && st.val ? JSON.parse(String(st.val)) : null;
            // A start caught up later (#1107) is a start like any other: its end switches back.
            return !!info && info.eventId === ev.id && Number(info.ts) === fromTs && !info.caughtUp;
        } catch {
            return false;
        }
    }

    // ── Conditions watched after the event (#1107, lib/timerWatch.js) ──────────
    // catch-up: an event skipped for its condition waits for it within a window.
    // follow: a range switches off when its condition stops holding, on when it holds again.
    // Entries live in this._timerWatch and timers.<id>.watch (survives a restart); every
    // change goes through _timerWatchQueue, so a condition change and the tick never
    // edit the same list at once.

    /** Run fn after every watch change queued before it; resolves with its result. */
    _timerWatchQueue(fn) {
        const p = (this._timerWatchChain || Promise.resolve()).then(() => fn());
        this._timerWatchChain = p.catch((e) => this.log.warn(`[timers] condition watch failed: ${e.message}`));
        return p;
    }

    /** Check the waiting events of a timer — on a change of a condition datapoint and on every tick. */
    _timerWatchRun(widgetId) {
        return this._timerWatchQueue(() => this._timerWatchCheck(widgetId)).catch(() => {});
    }

    _timerWatchList(widgetId) {
        return this._timerWatch?.get(widgetId) || [];
    }

    /** Store the entries of a timer (memory and timers.<id>.watch) and fit the subscriptions. */
    async _timerWatchSet(widgetId, list) {
        if (!this._timerWatch) this._timerWatch = new Map();
        const before = JSON.stringify(this._timerWatchList(widgetId));
        if (list.length) this._timerWatch.set(widgetId, list);
        else this._timerWatch.delete(widgetId);
        if (before !== JSON.stringify(list) && this._timerState.has(widgetId)) {
            const title = this._timerState.get(widgetId)?.payload?.title;
            if (await this._ensureTimerReapplyObject(widgetId, title)) {
                await this.setStateAsync(
                    `timers.${widgetId}.watch`,
                    list.length ? JSON.stringify(list) : '',
                    true,
                ).catch((e) => this.log.debug(`[timers] watch write failed (${widgetId}): ${e.message}`));
            }
        }
        await this._timerWatchSubscribe(widgetId);
    }

    /** Subscribe exactly the condition datapoints the timer's entries read. */
    async _timerWatchSubscribe(widgetId) {
        if (!this._timerWatchDps) this._timerWatchDps = new Map();
        const payload = this._timerState.get(widgetId)?.payload;
        const want = new Set();
        for (const w of this._timerWatchList(widgetId)) {
            const ev = Array.isArray(payload?.events) ? payload.events.find((e) => e && e.id === w.eventId) : null;
            if (!ev) continue;
            for (const id of auraShared.timerConditionDps(auraShared.timerEventClauses(ev, payload))) want.add(id);
        }
        const have = this._timerWatchDps.get(widgetId) || new Set();
        const owner = `timer:${widgetId}`;
        for (const id of want) {
            if (!have.has(id)) await this._foreignSub(id, owner).catch(() => {});
        }
        for (const id of have) {
            if (!want.has(id)) await this._foreignUnsub(id, owner).catch(() => {});
        }
        if (want.size) this._timerWatchDps.set(widgetId, want);
        else this._timerWatchDps.delete(widgetId);
    }

    /** Start watching an event; an older entry of the same event is replaced. Call inside _timerWatchQueue. */
    async _timerWatchAdd(widgetId, ev, mode, dueTs, untilTs, extra = {}) {
        const list = this._timerWatchList(widgetId).filter((w) => w.eventId !== ev.id);
        list.push({ eventId: ev.id, sig: triggerSig(ev), mode, dueTs, untilTs, ...extra });
        await this._timerWatchSet(widgetId, list);
    }

    /**
     * An entry ends: lastSkip loses its "waiting until", a caught-up start is marked
     * (its range end then switches back), and a one-shot event that will not run any
     * more is used up.
     */
    async _timerWatchEnded(widgetId, w, { caughtUpTs = 0, useUp = false } = {}) {
        try {
            const st = await this.getStateAsync(`timers.${widgetId}.lastSkip`);
            const info = st && st.val ? JSON.parse(String(st.val)) : null;
            if (info && info.eventId === w.eventId && Number(info.ts) === w.dueTs && (info.waitUntil || caughtUpTs)) {
                const { waitUntil: _gone, ...rest } = info;
                await this._timerSetLastSkip(widgetId, caughtUpTs ? { ...rest, caughtUp: caughtUpTs } : rest);
            }
        } catch {
            // lastSkip unreadable: nothing to tidy
        }
        if (useUp && w.mode === 'catchUp') {
            const ev = this._timerState.get(widgetId)?.payload?.events?.find((e) => e && e.id === w.eventId);
            if (ev?.trigger?.kind === 'once') await this._disableOnceEvent(widgetId, w.eventId);
        }
    }

    /** Stop every entry of a timer — switched off, paused, an exception began. Call inside _timerWatchQueue. */
    async _timerWatchClear(widgetId, why) {
        const list = this._timerWatchList(widgetId);
        if (!list.length) return;
        const name = this._timerState.get(widgetId)?.payload?.title || widgetId;
        this.log.debug(`[timers] ${name}: stopped watching conditions — ${why}`);
        for (const w of list) await this._timerWatchEnded(widgetId, w, { useUp: true });
        await this._timerWatchSet(widgetId, []);
    }

    /** Take an event's follow entry off the list (its range ended); returns it. Call inside _timerWatchQueue. */
    async _timerWatchTake(widgetId, ev) {
        const sig = triggerSig(ev);
        const list = this._timerWatchList(widgetId);
        const hit = list.find((w) => w.eventId === ev.id && w.sig === sig && w.mode === 'follow');
        if (hit) {
            await this._timerWatchEnded(widgetId, hit);
            await this._timerWatchSet(
                widgetId,
                list.filter((w) => w !== hit),
            );
        }
        return hit || null;
    }

    /**
     * The payload without the events that never switch back (#1134): they write when their
     * condition comes true, not at a planned moment — so they are no "next" write, end no
     * catch-up window and leave nothing to re-apply (their range end would write the opposite).
     */
    _timerPlanned(payload) {
        if (!payload || !Array.isArray(payload.events)) return payload;
        const oneWay = (ev) => isOneWay(ev, auraShared.timerEventHasConditions(ev, payload));
        return payload.events.some(oneWay)
            ? { ...payload, events: payload.events.filter((ev) => !oneWay(ev)) }
            : payload;
    }

    /** The timer's next planned write after ts — the latest end of a catch-up window. */
    _timerNextWriteAfter(payload, ts, holidays, vacation) {
        const next = nextDueWrite(
            this._timerPlanned(payload),
            new Date(ts),
            holidays,
            vacation,
            (event, date, offsetMin) => this._computeAstroDate(event, date, offsetMin),
        );
        return next ? next.ts : null;
    }

    /** Read the conditions of every watching event of a timer and switch where they say so. Call inside _timerWatchQueue. */
    async _timerWatchCheck(widgetId) {
        const list = this._timerWatchList(widgetId);
        if (!list.length) return;
        const entry = this._timerState.get(widgetId);
        const payload = entry?.payload;
        const nowMs = Date.now();
        if (!entry || !payload || !Array.isArray(payload.events)) {
            await this._timerWatchSet(widgetId, []);
            return;
        }
        if (!entry.enabled) return this._timerWatchClear(widgetId, 'timer switched off');
        if (this._timerPauseEnd(entry, nowMs)) return this._timerWatchClear(widgetId, 'timer paused');
        const holidays = await this._resolveSpecialDays(payload.holidaysDp);
        const vacation = await this._resolveSpecialDays(payload.vacationDp);
        if (activeException(payload, holidays, vacation, this._currentDayKey(new Date(nowMs)))) {
            return this._timerWatchClear(widgetId, 'holiday / vacation value active');
        }
        const has = (ev) => auraShared.timerEventHasConditions(ev, payload);
        const keep = [];
        let wrote = false;
        for (const w of list) {
            const ev = watchEvent(w, payload, has);
            if (!ev && w.on && !w.oneWay && this._timerAdoptSoon?.has(widgetId)) {
                // Just edited while on: the take-over in a moment needs to know (#1134).
                keep.push(w);
                continue;
            }
            if (!ev) {
                // Edited, switched off or deleted: the waiting ends, nothing is written.
                await this._timerWatchEnded(widgetId, w);
                continue;
            }
            const name = `${payload.title || widgetId}: ${ev.label || ev.id}`;
            const check =
                nowMs < w.untilTs ? await this._timerConditionCheck(payload, ev) : { met: false, missing: [] };
            const step = watchStep(w, check.met, nowMs, followOffDelayMs(ev));
            const baseValue = eventBaseValue(ev, payload);
            if (step.write === 'start') {
                const source = w.mode === 'catchUp' ? 'catch-up' : 'condition';
                this.log.debug(`[timers] ${name} ${w.mode === 'catchUp' ? 'caught up' : 'on again'} — condition met`);
                await this._writeTarget(widgetId, payload, baseValue, ev, undefined, source);
                // The event happens for the first time now: its announcement goes with it (#918).
                if (!w.announced) {
                    const plan = timerEventAnnouncement(payload, ev);
                    if (plan) await this._announceTemplate(plan, `[timers] ${ev.label || ev.id}`);
                }
                await this._timerWatchEnded(widgetId, w, { caughtUpTs: Date.now(), useUp: w.mode === 'catchUp' });
                wrote = true;
            } else if (step.write === 'end') {
                this.log.debug(`[timers] ${name} switched back — ${this._timerConditionReason(check)}`);
                await this._writeTarget(
                    widgetId,
                    payload,
                    baseValue,
                    ev,
                    this._timerWriteValue(payload, baseValue, true),
                    'condition',
                );
                wrote = true;
            } else if (step.expired) {
                if (w.mode === 'catchUp') this.log.debug(`[timers] ${name} not caught up — window over`);
                await this._timerWatchEnded(widgetId, w, { useUp: true });
            }
            if (step.keep) keep.push(step.write === 'start' ? { ...step.entry, announced: true } : step.entry);
        }
        await this._timerWatchSet(widgetId, keep);
        if (wrote) this._timerScheduleNextRefresh(widgetId);
    }

    /**
     * Re-apply the schedule now (#872): write the value that is due at this moment —
     * the active exception value, else the last regular write. Triggered by the
     * timers.<id>.reapply button and, with reapplyOnStart, on adapter start.
     */
    async _timerReapply(widgetId, reason) {
        const entry = this._timerState.get(widgetId);
        const payload = entry?.payload;
        const name = payload?.title || widgetId;
        if (!payload || !Array.isArray(payload.events)) {
            this.log.debug(`[timers] reapply ${name} (${reason}): no schedule`);
            return;
        }
        if (!entry.enabled) {
            this.log.debug(`[timers] reapply ${name} (${reason}): timer is switched off`);
            return;
        }
        if (this._timerTargets(payload).length === 0) return;
        const now = new Date();
        const holidays = await this._resolveSpecialDays(payload.holidaysDp);
        const vacation = await this._resolveSpecialDays(payload.vacationDp);
        const exc = activeException(payload, holidays, vacation, this._currentDayKey(now));
        // The next tick must not write the same exception (or the same restore) again.
        this._timerException.set(widgetId, exc ? `${exc.kind}:${exc.value}` : null);
        this.log.debug(`[timers] reapply ${name} (${reason})`);
        if (exc) {
            await this._writeTarget(
                widgetId,
                payload,
                exc.value,
                { label: this._exceptionLabel(exc.kind) },
                undefined,
                'reapply',
            );
            return;
        }
        if (!(await this._writeLastDue(widgetId, payload, now, holidays, vacation, 'reapply'))) {
            this.log.debug(`[timers] reapply ${name}: no regular event due in the last days`);
        }
    }

    /**
     * The adapter-owned states of a timer — reapply button (#872), lastRun and nextRun
     * (#1073); the frontend only creates config/enabled. Resolves false while the
     * timer channel does not exist (yet). Memoised per widget as a promise, so a write
     * right after a config ingest waits for the objects instead of racing them.
     *
     * @returns {Promise<boolean>} true when the states exist
     */
    _ensureTimerReapplyObject(widgetId, title) {
        if (!(this._timerReapplyEnsured instanceof Map)) this._timerReapplyEnsured = new Map();
        const known = this._timerReapplyEnsured.get(widgetId);
        if (known) return known;
        const name = title || 'Timer';
        /** @type {(sub: string, desc: string) => ioBroker.SettableStateObject} */
        const json = (sub, desc) => ({
            type: 'state',
            common: { name: `${name} — ${sub}`, desc, type: 'string', role: 'json', read: true, write: false, def: '' },
            native: {},
        });
        const p = (async () => {
            try {
                if (!(await this.getObjectAsync(`timers.${widgetId}`))) {
                    this._timerReapplyEnsured?.delete(widgetId);
                    return false;
                }
                await this.setObjectNotExistsAsync(`timers.${widgetId}.reapply`, {
                    type: 'state',
                    common: {
                        name: `${name} — reapply`,
                        desc: 'true = write the value the schedule wants right now',
                        type: 'boolean',
                        role: 'button',
                        read: false,
                        write: true,
                        def: false,
                    },
                    native: {},
                });
                await this.setObjectNotExistsAsync(
                    `timers.${widgetId}.lastRun`,
                    json('lastRun', 'Last write of the schedule: { ts, eventId, label, value, source }'),
                );
                await this.setObjectNotExistsAsync(
                    `timers.${widgetId}.lastSkip`,
                    json(
                        'lastSkip',
                        "Last event left out because its condition did not hold: { ts, eventId, label, source, waitUntil? }, '' when none",
                    ),
                );
                await this.setObjectNotExistsAsync(
                    `timers.${widgetId}.watch`,
                    json(
                        'watch',
                        "Events watching their condition after the moment (catch-up, follow): adapter bookkeeping, '' when none",
                    ),
                );
                await this.setObjectNotExistsAsync(
                    `timers.${widgetId}.nextRun`,
                    json('nextRun', "Next planned write: { ts, eventId, label, value, source }, '' when none"),
                );
                // Schaltzentrale (#1096): pause until a time, leave out one planned write.
                await this.setObjectNotExistsAsync(`timers.${widgetId}.pausedUntil`, {
                    type: 'state',
                    common: {
                        name: `${name} — pausedUntil`,
                        desc: 'No writes until this time (ms); 0 = not paused. Ends by itself.',
                        type: 'number',
                        role: 'value.time',
                        read: true,
                        write: true,
                        def: 0,
                    },
                    native: {},
                });
                await this.setObjectNotExistsAsync(`timers.${widgetId}.skipNext`, {
                    type: 'state',
                    common: {
                        name: `${name} — skipNext`,
                        desc: "Planned write to leave out, { eventId, ts, source } as in nextRun; '' = none",
                        type: 'string',
                        role: 'json',
                        read: true,
                        write: true,
                        def: '',
                    },
                    native: {},
                });
                return true;
            } catch (e) {
                this._timerReapplyEnsured?.delete(widgetId);
                this.log.debug(`[timers] could not create timer states (${widgetId}): ${e.message}`);
                return false;
            }
        })();
        this._timerReapplyEnsured.set(widgetId, p);
        return p;
    }

    async _timerTick() {
        const now = new Date();
        const dayKey = this._currentDayKey(now);
        if (dayKey !== this._timerLastDay) {
            this._timerFired.clear();
            this._timerLastDay = dayKey;
            // Kept across midnight — a range runs into the next day — but not for ever.
            for (const k of this._timerSkippedStarts || []) {
                if (Number(k.split(':').pop()) < now.getTime() - 8 * 86400000) this._timerSkippedStarts.delete(k);
            }
        }
        // The window starts where the previous tick ended: setInterval drifts a few ms
        // per tick (more under load), and a fixed now - tick window left those ms
        // uncovered — an event due exactly in such a gap never fired. Capped at two
        // ticks so a long stall or a clock jump does not replay a whole backlog.
        const nowMs = now.getTime();
        const prevEnd = this._timerWindowEnd;
        const winStart = Number.isFinite(prevEnd)
            ? Math.max(Math.min(prevEnd, nowMs), nowMs - 2 * this._timerTickMs)
            : nowMs - this._timerTickMs;
        this._timerWindowEnd = nowMs;

        // The global pause ran out (#1096): every timer writes again.
        if (globalPauseExpired(this._automationPause, nowMs)) {
            this.log.debug('[timers] pause of all timers ended');
            await this._writeAutomationPause(false, 0);
        }

        for (const [widgetId, entry] of this._timerState.entries()) {
            // One broken timer (e.g. an event without a trigger) must not stop the others.
            try {
                await this._timerHousekeeping(widgetId, entry, nowMs);
                await this._timerTickWidget(widgetId, entry, now, dayKey, winStart);
                // After the writes: a fired event moves nextRun on to the following one (#1073).
                await this._timerRefreshNext(widgetId);
            } catch (e) {
                const msg = `[timers] ${widgetId} skipped: ${e.message}`;
                if (this._timerWarned?.has(msg)) continue;
                (this._timerWarned ??= new Set()).add(msg);
                this.log.warn(msg);
            }
        }
    }

    /** Until when a timer writes nothing: its own pause and the pause of all timers (#1096). */
    _timerPauseEnd(entry, nowMs) {
        const g = this._automationPause || { active: false, until: 0 };
        return pauseEnd({ ownUntil: entry?.pausedUntil, globalActive: g.active, globalUntil: g.until }, nowMs);
    }

    /** A timer's own pause ran out, or its skipped write is long gone: clear the state (#1096). */
    async _timerHousekeeping(widgetId, entry, nowMs) {
        if (entry.pausedUntil && entry.pausedUntil <= nowMs) {
            entry.pausedUntil = 0;
            this.log.debug(`[timers] ${entry.payload?.title || widgetId}: pause ended`);
            await this.setStateAsync(`timers.${widgetId}.pausedUntil`, 0, true).catch(() => {});
            this._timerScheduleNextRefresh(widgetId);
        }
        if (skipStale(entry.skip, nowMs)) {
            entry.skip = null;
            await this.setStateAsync(`timers.${widgetId}.skipNext`, '', true).catch(() => {});
        }
    }

    /**
     * automations.pauseAll / pauseUntil written (#1096). pauseUntil in the future
     * pauses until then; pauseAll true without an end pauses until switched off.
     *
     * @param {'all' | 'until'} which the state written
     * @param {unknown} val its value
     */
    async _setAutomationPause(which, val) {
        const now = Date.now();
        const cur = this._automationPause || { active: false, until: 0 };
        let next;
        if (which === 'all') {
            const on = val === true || val === 'true' || val === 1 || val === '1';
            next = on ? { active: true, until: cur.until > now ? cur.until : 0 } : { active: false, until: 0 };
        } else {
            const ts = toTs(val);
            next = ts > now ? { active: true, until: ts } : { active: cur.active, until: 0 };
        }
        if (next.active !== cur.active || next.until !== cur.until) {
            this.log.info(
                !next.active
                    ? '[timers] pause of all timers ended'
                    : next.until
                      ? `[timers] all timers paused until ${new Date(next.until).toLocaleString()}`
                      : '[timers] all timers paused until switched on again',
            );
        }
        await this._writeAutomationPause(next.active, next.until);
    }

    /** Stores and acknowledges the global pause, then moves every nextRun. */
    async _writeAutomationPause(active, until) {
        const was = !!this._automationPause?.active;
        this._automationPause = { active, until };
        if (was !== active) await this._pauseReleasedScripts(active);
        if (active) for (const widgetId of this._timerState.keys()) this._staggerWriter?.cancel(`timer:${widgetId}`);
        await this.setStateAsync('automations.pauseAll', active, true).catch(() => {});
        await this.setStateAsync('automations.pauseUntil', until, true).catch(() => {});
        for (const widgetId of this._timerState.keys()) this._timerScheduleNextRefresh(widgetId);
    }

    /**
     * "Pause all" also stops the scripts released in automation widgets (options.scripts, #1096)
     * and starts again exactly those that were running — remembered in
     * automations.pauseSnapshot, so a restart in between loses nothing.
     *
     * @param {boolean} pause true = the pause starts, false = it ends
     */
    async _pauseReleasedScripts(pause) {
        try {
            if (pause) {
                const stopped = [];
                for (const id of this._automationRegistry?.scriptIds() || []) {
                    /** @type {any} */
                    const obj = await this.getForeignObjectAsync(id).catch(() => null);
                    if (!obj || obj.type !== 'script' || obj.common?.enabled !== true) continue;
                    await this.extendForeignObjectAsync(id, { common: { enabled: false } });
                    stopped.push(id);
                }
                await this.setStateAsync('automations.pauseSnapshot', JSON.stringify(stopped), true);
                if (stopped.length) this.log.info(`[automations] paused scripts: ${stopped.join(', ')}`);
                return;
            }
            const st = await this.getStateAsync('automations.pauseSnapshot');
            let ids = [];
            try {
                ids = st && st.val ? JSON.parse(String(st.val)) : [];
            } catch {
                ids = [];
            }
            for (const id of Array.isArray(ids) ? ids : []) {
                if (typeof id !== 'string' || !id.startsWith('script.js.')) continue;
                /** @type {any} */
                const obj = await this.getForeignObjectAsync(id).catch(() => null);
                if (!obj || obj.type !== 'script') continue;
                await this.extendForeignObjectAsync(id, { common: { enabled: true } });
            }
            await this.setStateAsync('automations.pauseSnapshot', '[]', true);
            if (ids.length) this.log.info(`[automations] started scripts again: ${ids.join(', ')}`);
        } catch (e) {
            this.log.warn(`[automations] scripts not ${pause ? 'paused' : 'started again'}: ${e.message}`);
        }
    }

    async _timerTickWidget(widgetId, entry, now, dayKey, winStart) {
        // Events watching their condition (#1107) stop with the timer: switched off,
        // paused (no catching up later, #1096) or emptied.
        if (!entry.enabled || this._timerPauseEnd(entry, now.getTime()) || !entry.payload) {
            if (this._timerWatchList(widgetId).length) await this._timerWatchRun(widgetId);
        }
        if (!entry.enabled) return;
        // Paused (#1096): nothing at all, not even holiday/vacation values, and no catching up later.
        if (this._timerPauseEnd(entry, now.getTime())) return;
        const payload = entry.payload;
        if (!payload || !Array.isArray(payload.events)) return;
        const targets = this._timerTargets(payload);
        // Admin hasn't configured the target yet — unless the events only speak (#918).
        if (!timerHasWork(payload, targets)) return;

        const holidays = await this._resolveSpecialDays(payload.holidaysDp);
        const vacation = await this._resolveSpecialDays(payload.vacationDp);

        const exc = activeException(payload, holidays, vacation, dayKey);
        await this._applyTimerException(widgetId, payload, exc, now, holidays, vacation);

        for (const ev of payload.events) {
            if (!ev || !ev.enabled) continue;
            if (!ev.trigger || typeof ev.trigger !== 'object') continue; // malformed (e.g. hand-written) entry
            if (suppressedByException(ev, exc)) continue;

            // Determine candidate fire times for today (or absolute for once/range)
            const candidates = []; // [{ ts, key, invert? }]
            // The trigger is part of every dedupe key: an edited event keeps its id, and
            // a time moved later on the same day has to fire again (#778).
            const sig = JSON.stringify(ev.trigger);

            if (ev.trigger.kind === 'time') {
                if (!this._weekdayMatches(ev.weekdays, now)) continue;
                const ts = new Date(now);
                ts.setHours(ev.trigger.hour, ev.trigger.minute, 0, 0);
                candidates.push({ ts: ts.getTime(), key: `${widgetId}:${ev.id}:${dayKey}:time:${sig}` });
            } else if (ev.trigger.kind === 'astro') {
                if (!this._weekdayMatches(ev.weekdays, now)) continue;
                let astroDate;
                try {
                    astroDate = this._computeAstroDate(ev.trigger.event, now, ev.trigger.offsetMin || 0);
                } catch (e) {
                    this.log.warn(`[timers] astro failed (${ev.trigger.event}): ${e.message}`);
                    continue;
                }
                if (!astroDate) continue;
                candidates.push({ ts: astroDate.getTime(), key: `${widgetId}:${ev.id}:${dayKey}:astro:${sig}` });
            } else if (ev.trigger.kind === 'once') {
                const ts = Date.parse(ev.trigger.iso);
                if (!Number.isFinite(ts)) continue;
                candidates.push({ ts, key: `${widgetId}:${ev.id}:once:${sig}`, isOnce: true });
            } else if (ev.trigger.kind === 'range') {
                const fts = Date.parse(ev.trigger.fromIso);
                const tts = Date.parse(ev.trigger.toIso);
                if (Number.isFinite(fts)) candidates.push({ ts: fts, key: `${widgetId}:${ev.id}:range:start:${sig}` });
                if (Number.isFinite(tts))
                    candidates.push({
                        ts: tts,
                        key: `${widgetId}:${ev.id}:range:end:${sig}`,
                        invert: true,
                        fromTs: fts,
                    });
            } else if (ev.trigger.kind === 'dailyRange') {
                // Daily range (#1117): starts today, or started yesterday and ends now.
                const occs = rangeOccurrences(ev, winStart, now.getTime(), this._timerAstroAt());
                for (const occ of occs) {
                    const day = this._currentDayKey(occ.day);
                    candidates.push({ ts: occ.from, key: `${widgetId}:${ev.id}:drange:start:${day}:${sig}` });
                    candidates.push({
                        ts: occ.to,
                        key: `${widgetId}:${ev.id}:drange:end:${day}:${sig}`,
                        invert: true,
                        fromTs: occ.from,
                        filterAtStart: true,
                    });
                }
            }

            for (const c of candidates) {
                if (c.ts <= winStart || c.ts > now.getTime()) continue;
                if (this._timerFired.has(c.key)) continue;
                // "Skip next write" of the Schaltzentrale (#1096): this one is left out, once.
                if (skipMatches(entry.skip, ev.id, c.ts, c.invert)) {
                    this._timerFired.add(c.key);
                    // A skipped range start is not taken over later either (#1122).
                    if (!c.invert) this._timerSkippedStarts?.add(`${widgetId}:${ev.id}:${c.ts}`);
                    entry.skip = null;
                    this.log.debug(`[timers] ${payload.title || widgetId}: ${ev.label || ev.id} skipped`);
                    await this.setStateAsync(`timers.${widgetId}.skipNext`, '', true).catch(() => {});
                    continue;
                }
                // The end of a daily range follows its start: the day filter of the start counts.
                const filterDate = c.filterAtStart ? new Date(c.fromTs) : now;
                if (!(await this._filterPasses(ev, filterDate, holidays, vacation))) continue;

                // Conditions (#1107): checked at the moment of the event; not met = left out,
                // or waiting for them (catch-up), or the range following them (follow).
                let followFrom = null;
                let oneWay = false;
                if (auraShared.timerEventHasConditions(ev, payload)) {
                    const name = `${payload.title || widgetId}: ${ev.label || ev.id}`;
                    const mode = watchMode(ev, true);
                    oneWay = isOneWay(ev, true);
                    if (c.invert) {
                        // A range following its condition ends as its condition left it.
                        const follow = await this._timerWatchQueue(() => this._timerWatchTake(widgetId, ev));
                        if (oneWay) {
                            // Never switches back (#1134): the watching just ends.
                            this._timerFired.add(c.key);
                            continue;
                        }
                        if (follow) {
                            if (!follow.on) {
                                this._timerFired.add(c.key);
                                this.log.debug(`[timers] ${name} range end left out — off by its condition`);
                                continue;
                            }
                        } else if (await this._timerRangeStartSkipped(widgetId, ev, c.fromTs)) {
                            // The end of a range follows its start.
                            this._timerFired.add(c.key);
                            this.log.debug(`[timers] ${name} range end left out — its start was skipped`);
                            continue;
                        }
                    } else {
                        const check = await this._timerConditionCheck(payload, ev);
                        const untilTs =
                            mode === 'follow'
                                ? rangeEndAfter(ev, c.ts, this._timerAstroAt())
                                : mode === 'catchUp'
                                  ? catchUpWindowEnd(
                                        ev,
                                        c.ts,
                                        this._timerNextWriteAfter(payload, c.ts, holidays, vacation),
                                    )
                                  : null;
                        const watches = Number.isFinite(untilTs) && untilTs > now.getTime();
                        if (!check.met) {
                            this._timerFired.add(c.key);
                            this.log.info(
                                `[timers] ${name} skipped — ${this._timerConditionReason(check)}${
                                    watches ? `, waiting until ${new Date(untilTs).toLocaleString()}` : ''
                                }`,
                            );
                            await this._timerSetLastSkip(widgetId, {
                                ts: c.ts,
                                eventId: ev.id ?? null,
                                label: ev.label || null,
                                source: 'skipped',
                                ...(watches ? { waitUntil: untilTs } : {}),
                            });
                            if (watches) {
                                await this._timerWatchQueue(() =>
                                    this._timerWatchAdd(
                                        widgetId,
                                        ev,
                                        mode,
                                        c.ts,
                                        untilTs,
                                        mode === 'follow' ? { on: false, ...(oneWay ? { oneWay: true } : {}) } : {},
                                    ),
                                );
                            } else if (c.isOnce) {
                                await this._disableOnceEvent(widgetId, ev.id);
                            }
                            continue;
                        }
                        if (mode === 'follow' && watches) followFrom = untilTs;
                    }
                }

                // Per-event override only honored when admin opted in and (#1110) the value is
                // on the admin's list; empty string falls back too.
                const baseValue = eventBaseValue(ev, payload);

                let writeVal;
                if (c.invert) writeVal = this._timerWriteValue(payload, baseValue, true);
                await this._writeTarget(widgetId, payload, baseValue, ev, writeVal, c.invert ? 'range-end' : 'event');
                this._timerFired.add(c.key);
                // The end of a range only switches back; it has nothing to say (#918).
                if (!c.invert) {
                    const plan = timerEventAnnouncement(payload, ev);
                    if (plan) await this._announceTemplate(plan, `[timers] ${ev.label || ev.id}`);
                }
                // The range now follows its condition until its end (#1107).
                if (followFrom !== null) {
                    await this._timerWatchQueue(() =>
                        this._timerWatchAdd(widgetId, ev, 'follow', c.ts, followFrom, {
                            on: true,
                            announced: true,
                            ...(oneWay ? { oneWay: true } : {}),
                        }),
                    );
                }

                if (c.isOnce) {
                    await this._disableOnceEvent(widgetId, ev.id);
                }
            }
        }

        // Events that never switch back watch whenever their range runs (#1134).
        await this._timerAdoptRunningRanges(widgetId, true);

        // Waiting / following events (#1107): an exception, an edit or the end of a window
        // ends them; a condition change between the ticks was handled on its own.
        if (this._timerWatchList(widgetId).length) await this._timerWatchRun(widgetId);
    }

    // ── Countdown widget (#675) ─────────────────────────────────────────────────
    // Glue between the countdowns.* states and lib/countdowns.js: the engine
    // owns the transitions, this section only reads/writes ioBroker.

    /** aura.<inst>.countdowns.<key>.<sub> → { key, sub } or null. */
    _countdownIdParts(fullId) {
        const m = fullId.match(/^.+\.countdowns\.([^.]+)\.(config|cmd|state|endTs|remainingMs|durationMs|startedBy)$/);
        return m ? { key: m[1], sub: m[2] } : null;
    }

    /**
     * Initial scan: configs first so every key exists, then the persisted status
     * so restore() knows what was running when the adapter stopped.
     */
    _ingestCountdownScan(states) {
        const status = new Map();
        for (const [fullId, st] of Object.entries(states)) {
            if (!st) continue;
            const p = this._countdownIdParts(fullId);
            if (!p) continue;
            if (p.sub === 'config') {
                // Not marked as ensured: an older install lacks states added since (startedBy, #918).
                this._countdowns.ingestConfig(p.key, st.val);
            } else if (p.sub !== 'cmd') {
                const cur = status.get(p.key) || {};
                cur[p.sub] = st.val;
                status.set(p.key, cur);
            }
        }
        for (const [key, partial] of status) {
            if (this._countdowns.has(key)) this._countdowns.ingestStatus(key, partial);
        }
    }

    async _onCountdownStateChange(id, state) {
        if (!this._countdowns) return;
        const p = this._countdownIdParts(id);
        if (!p) return;
        if (p.sub === 'config') {
            // Status objects may not exist yet for a countdown created by a script.
            await this._ensureCountdownObjects(p.key);
            this._countdowns.ingestConfig(p.key, state.val);
            this._automationRegistry?.schedule();
            // Let the status writes land before the next state change is handled,
            // so a cmd that follows the config never overtakes its publish.
            await this._countdowns.settle();
            await this._syncCountdownTriggers();
            return;
        }
        if (p.sub === 'cmd') {
            if (state.ack) return;
            const cmd = String(state.val ?? '').trim();
            if (!cmd) return;
            await this._ensureCountdownObjects(p.key);
            await this._countdowns.command(p.key, cmd);
            try {
                await this.setStateAsync(`countdowns.${p.key}.cmd`, cmd, true);
            } catch (e) {
                this.log.debug(`[countdowns] cmd ack failed (${p.key}): ${e.message}`);
            }
        }
    }

    /**
     * A freshly created widget's config object may land before its first value
     * reaches the pattern subscription — ingest the current value as soon as the
     * object appears (same reasoning as the timers). A deleted config object
     * forgets the countdown.
     */
    async _onCountdownObjectChange(id, obj) {
        if (!this._countdowns) return;
        const p = this._countdownIdParts(id);
        if (!p || p.sub !== 'config') return;
        if (obj && obj.type === 'state') {
            try {
                const st = await this.getStateAsync(`countdowns.${p.key}.config`);
                await this._ensureCountdownObjects(p.key);
                this._countdowns.ingestConfig(p.key, st ? st.val : '');
                await this._countdowns.settle();
                await this._syncCountdownTriggers();
            } catch (e) {
                this.log.warn(`[countdowns] objectChange ingest failed (${id}): ${e.message}`);
            }
            return;
        }
        if (!obj) {
            this._countdowns.remove(p.key);
            this._countdownObjectsEnsured.delete(p.key);
            await this._syncCountdownTriggers();
        }
    }

    /**
     * Subscribe the trigger datapoints the countdowns watch, drop the ones no
     * longer watched, and hand the current value of every new one to the engine
     * once (remembered, never acted upon). Serialized: the editor republishes a
     * config per keystroke.
     */
    _syncCountdownTriggers() {
        const run = async () => {
            if (!this._countdowns) return;
            if (!this._countdownTriggerSubs) this._countdownTriggerSubs = new Set();
            const want = new Set(this._countdowns.watchedTriggers());
            for (const id of want) {
                if (!this._countdownTriggerSubs.has(id)) {
                    this._countdownTriggerSubs.add(id);
                    await this._foreignSub(id, 'countdown');
                }
            }
            for (const id of [...this._countdownTriggerSubs]) {
                if (!want.has(id)) {
                    this._countdownTriggerSubs.delete(id);
                    await this._foreignUnsub(id, 'countdown');
                }
            }
            for (const id of this._countdowns.unprimedTriggers()) {
                try {
                    const st = await this.getForeignStateAsync(id);
                    this._countdowns.primeTrigger(id, st ? st.val : null);
                } catch (e) {
                    this.log.warn(`[countdowns] could not read trigger ${id}: ${e.message}`);
                }
            }
        };
        const next = (this._countdownSyncChain || Promise.resolve()).then(run, run);
        this._countdownSyncChain = next.catch((e) => this.log.warn(`[countdowns] trigger sync failed: ${e.message}`));
        return this._countdownSyncChain;
    }

    // ── Foreign subscriptions shared by several features ────────────────────────
    // ioBroker does not count subscriptions: one unsubscribeForeignStates drops the
    // id for everybody. The remembered hints and the countdown triggers may watch
    // the same datapoint, so both go through this reference count.

    async _foreignSub(id, owner) {
        if (!this._foreignSubOwners) this._foreignSubOwners = new Map();
        let owners = this._foreignSubOwners.get(id);
        if (!owners) {
            owners = new Set();
            this._foreignSubOwners.set(id, owners);
        }
        const first = owners.size === 0;
        owners.add(owner);
        if (first) await this.subscribeForeignStatesAsync(id);
    }

    async _foreignUnsub(id, owner) {
        const owners = this._foreignSubOwners?.get(id);
        if (!owners || !owners.delete(owner)) return;
        if (owners.size === 0) {
            this._foreignSubOwners.delete(id);
            await this.unsubscribeForeignStatesAsync(id);
        }
    }

    /** Create the channel and its six states unless they exist (once per key). */
    async _ensureCountdownObjects(key, title) {
        if (this._countdownObjectsEnsured.has(key)) return;
        this._countdownObjectsEnsured.add(key);
        const base = `countdowns.${key}`;
        const name = title || 'Countdown';
        try {
            await this.setObjectNotExistsAsync(base, { type: 'channel', common: { name }, native: {} });
            for (const [sub, def] of Object.entries(COUNTDOWN_STATE_DEFS)) {
                await this.setObjectNotExistsAsync(`${base}.${sub}`, {
                    type: 'state',
                    common: { name: `${name} — ${sub}`, ...def },
                    native: {},
                });
            }
        } catch (e) {
            this._countdownObjectsEnsured.delete(key);
            this.log.warn(`[countdowns] could not create objects for ${key}: ${e.message}`);
        }
    }

    /** Publish the engine's status (ack=true). Partial objects carry only the ticker's remainingMs. */
    async _writeCountdownStatus(key, status) {
        await this._ensureCountdownObjects(key);
        for (const sub of ['state', 'endTs', 'remainingMs', 'durationMs', 'startedBy']) {
            if (status[sub] === undefined) continue;
            try {
                await this.setStateAsync(`countdowns.${key}.${sub}`, status[sub], true);
            } catch (e) {
                this.log.warn(`[countdowns] status write failed (${key}.${sub}): ${e.message}`);
            }
        }
    }

    async _writeCountdownTarget(targetDp, raw, why) {
        const val = this._parseValue(raw);
        try {
            await this.setForeignStateAsync(targetDp, val, false);
            this.log.debug(`[countdowns] ${why}: ${targetDp} ← ${JSON.stringify(val)}`);
        } catch (e) {
            this.log.warn(`[countdowns] write failed (${targetDp}): ${e.message}`);
        }
    }

    /**
     * The countdown's end announcement (#918): on the device that started it, on
     * every device or on a list, with `[[id]]` values read now.
     *
     * @param {string} key countdown key
     * @param {{ config: object|null, startedBy: string }} entry the engine's entry
     */
    async _announceCountdownEnd(key, entry) {
        const plan = countdownAnnouncement(entry.config, entry.startedBy);
        if (plan) await this._announceTemplate(plan, `[countdowns] ${key}`);
    }

    /**
     * Speak a planned announcement (countdown end, timer event; #918): read the
     * `[[id]]` values of the template now and hand the text to speech.say.
     *
     * With `outputs` the text also goes into foreign datapoints (Alexa, SayIt, Sonos —
     * as in Admin → Ansagen); `noDevices` leaves the Aura devices silent.
     *
     * @param {{ template: string, payload: Record<string, unknown>, outputs?: {dp: string, volume?: number}[], noDevices?: boolean }} plan
     *   text template, speech.say fields and output datapoints
     * @param {string} tag log prefix
     */
    async _announceTemplate(plan, tag) {
        const values = new Map();
        for (const id of auraShared.announcementTextDps(plan.template)) {
            try {
                const st = await this.getForeignStateAsync(id);
                values.set(id, st ? st.val : null);
            } catch {
                values.set(id, null);
            }
        }
        const text = auraShared.renderAnnouncementText(plan.template, values).trim();
        if (!text) return;
        this.log.info(`${tag} announces: ${text}`);
        if (!(plan.noDevices && plan.outputs?.length)) await this._announce({ text, ...plan.payload });
        if (plan.outputs?.length) {
            await writeAnnouncementOutputs(this, plan.outputs, text, {
                speechBase: (ip) => this._speechBase(ip),
                lang: () => this._systemLanguage(),
                tag,
            });
        }
    }

    async _syncCountdownName(key, title) {
        const base = `countdowns.${key}`;
        const ch = await this.getObjectAsync(base);
        if (!ch) return;
        const want = title || 'Countdown';
        if (ch.common?.name === want) return;
        await this.extendObjectAsync(base, { common: { name: want } });
        for (const sub of Object.keys(COUNTDOWN_STATE_DEFS)) {
            await this.extendObjectAsync(`${base}.${sub}`, { common: { name: `${want} — ${sub}` } });
        }
        this.log.info(`[countdowns] renamed ${this.namespace}.${base} → "${want}"`);
    }

    // ── Statusübersicht: remembered hints ───────────────────────────────────────
    // Glue between the status.* states and lib/statusLatch.js: the engine owns the
    // entries, this section only reads and writes ioBroker.

    /**
     * info.configRevision = { "config.dashboard": ts, … } of the synced config states.
     * The frontend polls this instead of the states: config.dashboard can be megabytes,
     * and a poll every 30 s on every device downloaded all of it each time (#882).
     */
    async _initConfigRevision() {
        await this.setObjectNotExistsAsync('info.configRevision', {
            type: 'state',
            common: {
                name: 'Last change of each config state (for the frontend sync)',
                type: 'string',
                role: 'json',
                read: true,
                write: false,
                def: '{}',
            },
            native: {},
        });
        /** @type {Record<string, number>} */
        const revision = {};
        for (const short of Object.keys(CONFIG_KEYS)) {
            const st = await this.getStateAsync(short).catch(() => null);
            if (st) revision[short] = st.ts;
        }
        this._configRevision = revision;
        await this.setStateAsync('info.configRevision', { val: JSON.stringify(revision), ack: true });
    }

    /**
     * info.installId: a random id, written once when the instance is created. Browsers
     * keep a copy of the config in localStorage per origin (host:port), so a fresh
     * ioBroker or a re-created instance on the same address used to inherit the old
     * dashboard — and the admin even pushed it into the empty instance (#1099). The
     * frontend drops its copy when this id differs from the one it stored.
     */
    async _initInstallId() {
        await this.setObjectNotExistsAsync('info.installId', {
            type: 'state',
            common: {
                name: 'Installation id (browsers drop config copies of another installation)',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
            },
            native: {},
        });
        const st = await this.getStateAsync('info.installId').catch(() => null);
        if (st && typeof st.val === 'string' && st.val) return;
        await this.setStateAsync('info.installId', { val: require('node:crypto').randomUUID(), ack: true });
    }

    /**
     * @param {string} short  e.g. "config.dashboard"
     * @param {number} ts  the state's new timestamp
     */
    _bumpConfigRevision(short, ts) {
        if (!this._configRevision || !(short in CONFIG_KEYS) || this._configRevision[short] === ts) return;
        this._configRevision[short] = ts;
        this.setState('info.configRevision', { val: JSON.stringify(this._configRevision), ack: true });
    }

    async _initStatusLatch() {
        this._statusSubscribed = new Set();
        this._statusWriteChain = Promise.resolve();
        // register, cmd and dashboard edits run one after the other — two commands
        // written within milliseconds must both land (no interleaving across awaits).
        this._statusOpChain = Promise.resolve();
        this._statusNameCache = new Map();
        const queue = (fn) => {
            this._statusWriteChain = this._statusWriteChain.then(fn).catch((e) => {
                this.log.warn(`[status] write failed: ${e.message}`);
            });
        };
        this._statusLatch = new StatusLatchEngine({
            log: this.log,
            writeList: (cat, list) => {
                queue(() => this.setStateAsync(`status.${cat}.list`, JSON.stringify(list), true));
                // A remembered hint is part of what a published Statusübersicht shows.
                if (this._publish) {
                    this._publish.latchChanged();
                }
            },
            writeEvent: (cat, evt) => {
                this.log.info(`[status] ${cat} ${evt.type}${evt.reason ? ` (${evt.reason})` : ''}: ${evt.name}`);
                queue(() => this.setStateAsync(`status.${cat}.event`, JSON.stringify(evt), true));
            },
            writeSources: (cat, sources) =>
                queue(() => this.setStateAsync(`status.${cat}.sources`, JSON.stringify(sources), true)),
            writeHistory: (cat, history) =>
                queue(() => this.setStateAsync(`status.${cat}.history`, JSON.stringify(history), true)),
            writeIgnored: (cat, ignored) => {
                queue(() => this.setStateAsync(`status.${cat}.ignored`, JSON.stringify(ignored), true));
                if (this._publish) {
                    this._publish.latchChanged();
                }
            },
            historyMax: Number(this.config?.statusHistorySize) || undefined,
            historyDays: Number.isFinite(Number(this.config?.statusHistoryDays))
                ? Number(this.config.statusHistoryDays)
                : undefined,
        });
        try {
            await this.setObjectNotExistsAsync('status', {
                type: 'channel',
                common: { name: 'Status overview - remembered hints' },
                native: {},
            });
            await this._alignCommon('status', { name: 'Status overview - remembered hints' });
            await this.setObjectNotExistsAsync('status.register', {
                type: 'state',
                common: {
                    name: 'Widgets announce the datapoints they watch (JSON)',
                    type: 'string',
                    role: 'json',
                    read: true,
                    write: true,
                    def: '',
                },
                native: {},
            });
            for (const cat of LATCH_CATEGORIES) {
                await this.setObjectNotExistsAsync(`status.${cat}`, {
                    type: 'channel',
                    common: { name: STATUS_CATEGORY_NAMES[cat] || cat },
                    native: {},
                });
                await this._alignCommon(`status.${cat}`, { name: STATUS_CATEGORY_NAMES[cat] || cat });
                for (const [sub, def] of Object.entries(STATUS_STATE_DEFS)) {
                    await this.setObjectNotExistsAsync(`status.${cat}.${sub}`, {
                        type: 'state',
                        common: { name: `${cat} — ${sub}`, ...def },
                        native: {},
                    });
                }
                const [list, sources, history, ignored] = await Promise.all([
                    this.getStateAsync(`status.${cat}.list`),
                    this.getStateAsync(`status.${cat}.sources`),
                    this.getStateAsync(`status.${cat}.history`),
                    this.getStateAsync(`status.${cat}.ignored`),
                ]);
                this._statusLatch.restore(cat, {
                    list: list && list.val,
                    sources: sources && sources.val,
                    history: history && history.val,
                    ignored: ignored && ignored.val,
                });
            }
            await this._importLegacyBatteryHistory();
            // The widgets' filters as stored, before the first subscribe — a pattern
            // added while no browser was open must not watch anything at start.
            await this._readStatusWidgetOptions();
            this.subscribeStates('status.*');
            this._statusLatch.tick();
            await this._syncStatusSubscriptions(true);
            this._statusLatchInterval = this.setInterval(() => {
                if (this._statusLatch.tick()) {
                    this._syncStatusSubscriptions(false).catch((e) =>
                        this.log.warn(`[status] resubscribe failed: ${e.message}`),
                    );
                }
            }, 3600 * 1000);
        } catch (e) {
            this.log.warn(`[status] init failed: ${e.message}`);
        }
    }

    /**
     * One-time takeover of the former battery script's record of changes
     * (0_userdata.0.Batterien.Verlauf): imported while the own history is still
     * empty. Later the same records come through `import:<JSON>` on battery.cmd.
     */
    async _importLegacyBatteryHistory() {
        if (this._statusLatch.history('battery').length) {
            return;
        }
        let st;
        try {
            st = await this.getForeignStateAsync(LEGACY_BATTERY_HISTORY_ID);
        } catch {
            return;
        }
        const raw = st && typeof st.val === 'string' ? st.val.trim() : '';
        if (!raw || raw === '[]') {
            return;
        }
        const res = this._statusLatch.command('battery', `import:${raw}`);
        if (res.done) {
            this.log.info(
                `[status] battery history taken over from ${LEGACY_BATTERY_HISTORY_ID} — the old datapoint is no longer read`,
            );
        } else if (res.errors.length) {
            this.log.info(`[status] ${LEGACY_BATTERY_HISTORY_ID} not imported: ${res.errors.join('; ')}`);
        }
    }

    /**
     * Subscribe what the engine watches, drop what it no longer does, and feed the
     * current value of every newly watched datapoint once (`all` = every one, at start).
     *
     * @param all - feed the current value of every watched datapoint, not just the new ones
     */
    async _syncStatusSubscriptions(all) {
        const want = new Set(this._statusLatch.watchedIds());
        const fresh = [];
        for (const id of want) {
            if (!this._statusSubscribed.has(id)) {
                this._statusSubscribed.add(id);
                fresh.push(id);
                await this._foreignSub(id, 'status');
            }
        }
        for (const id of [...this._statusSubscribed]) {
            if (!want.has(id)) {
                this._statusSubscribed.delete(id);
                await this._foreignUnsub(id, 'status');
            }
        }
        const read = all ? [...want] : fresh;
        // Level datapoints first, so an entry opened by the alert value right after
        // starts with the current voltage as its minimum.
        const levels = new Set(this._statusLatch.levelIds());
        read.sort((a, b) => Number(levels.has(b)) - Number(levels.has(a)));
        for (const id of read) {
            try {
                const st = await this.getForeignStateAsync(id);
                if (st) {
                    this._statusLatch.update(id, st);
                }
            } catch (e) {
                this.log.debug(`[status] read ${id} failed: ${e.message}`);
            }
        }
        if (fresh.length) {
            this.log.debug(`[status] watching ${want.size} datapoint(s), ${fresh.length} new`);
        }
    }

    /**
     * Run status work one piece at a time (register, cmd, dashboard edits).
     *
     * @param fn async work
     */
    _statusSerial(fn) {
        this._statusOpChain = this._statusOpChain.then(fn).catch((e) => this.log.warn(`[status] ${e.message}`));
        return this._statusOpChain;
    }

    async _onStatusStateChange(id, state) {
        if (!this._statusLatch || state.ack) {
            return;
        }
        const rel = id.slice(this.namespace.length + 1);
        if (rel === 'status.register') {
            let payload;
            try {
                payload = JSON.parse(String(state.val || ''));
            } catch {
                return;
            }
            const all = Array.isArray(payload) ? payload : [payload];
            // A Statusübersicht that publishes its content (#798) registers what it
            // shows — not a remembered-hint watch list.
            const list = all.filter((p) => !(p && p.publish === true));
            for (const p of all) {
                if (p && p.publish === true) {
                    await this._publishSerial(() => this._registerPublishStatus(p));
                }
            }
            await this._statusSerial(async () => {
                let changed = false;
                for (const p of list) {
                    await this._improveStatusNames(p);
                    changed = this._statusLatch.register(p).changed || changed;
                }
                if (changed) {
                    await this._syncStatusSubscriptions(false);
                }
                await this.setStateAsync('status.register', state.val, true);
            });
            return;
        }
        const m = rel.match(/^status\.([^.]+)\.cmd$/);
        if (!m || !this._statusLatch.has(m[1])) {
            return;
        }
        const raw = String(state.val ?? '').trim();
        if (!raw) {
            return;
        }
        const cat = m[1];
        await this._statusSerial(async () => {
            const res = this._statusLatch.command(cat, raw);
            if (!res.ok) {
                this.log.info(`[status] ${cat}: ${res.errors.join('; ')}`);
            }
            // The result first, then the ack: a caller that waits for ack=true
            // finds the matching result already there.
            await this.setStateAsync(
                `status.${cat}.cmdResult`,
                JSON.stringify({ ts: Date.now(), cmd: raw.slice(0, 500), ...res }),
                true,
            );
            await this.setStateAsync(`status.${cat}.cmd`, raw, true);
        });
    }

    /**
     * The options of every Statusübersicht in the stored dashboard (layouts, group
     * children, popups) → the engine, which applies their id filters to the
     * registrations. A dashboard edit takes effect at once, open browser or not.
     *
     * @returns {Promise<boolean>} whether the watched datapoints changed
     */
    async _readStatusWidgetOptions() {
        const map = new Map();
        const walk = (node, depth) => {
            if (!node || typeof node !== 'object' || depth > 40) {
                return;
            }
            if (Array.isArray(node)) {
                for (const x of node) {
                    walk(x, depth + 1);
                }
                return;
            }
            if (
                node.type === 'statusoverview' &&
                typeof node.id === 'string' &&
                node.options &&
                typeof node.options === 'object'
            ) {
                map.set(node.id, node.options);
            }
            for (const v of Object.values(node)) {
                if (v && typeof v === 'object') {
                    walk(v, depth + 1);
                }
            }
        };
        // Every store read → the map is every Statusübersicht there is, and a
        // registration of a widget not in it belongs to a deleted one (#1131). A
        // store that failed to read (or holds no dashboard at all) proves nothing.
        let complete = true;
        for (const key of ['config.dashboard', 'config.group-defs', 'config.popup-config']) {
            try {
                const st = await this.getStateAsync(key);
                if (st && typeof st.val === 'string' && st.val.length > 2) {
                    walk(JSON.parse(st.val), 0);
                } else if (key === 'config.dashboard') {
                    complete = false;
                }
            } catch (e) {
                complete = false;
                this.log.debug(`[status] ${key} not read: ${e.message}`);
            }
        }
        return this._statusLatch.setWidgetOptions(map, { complete }).changed;
    }

    /** Dashboard saved → filters again, a little later (an editor saves in bursts). */
    _scheduleStatusWidgetOptions() {
        if (!this._statusLatch) {
            return;
        }
        if (this._statusOptionsTimer) {
            this.clearTimeout(this._statusOptionsTimer);
        }
        this._statusOptionsTimer = this.setTimeout(() => {
            this._statusOptionsTimer = null;
            this._statusSerial(async () => {
                if (await this._readStatusWidgetOptions()) {
                    await this._syncStatusSubscriptions(false);
                }
            });
        }, 1000);
    }

    // ── Widget content as datapoints (#798) ─────────────────────────────────────
    // Glue between lists.<widgetId>.* and lib/widgetPublish.js: the engine decides
    // what a widget shows, this section reads the dashboard and moves values.

    async _initWidgetPublish() {
        this._publishSubscribed = new Set();
        this._publishMetaLoaded = new Set();
        /** widget id → title its objects were last written with */
        this._publishEnsured = new Map();
        /** widget id → registration JSON last stored in the channel's native */
        this._publishPersisted = new Map();
        /** widget id → hash the widget sent with its registration */
        this._publishHashes = new Map();
        this._publishWriteChain = Promise.resolve();
        this._publishOpChain = Promise.resolve();
        const queue = (fn) => {
            this._publishWriteChain = this._publishWriteChain.then(fn).catch((e) => {
                this.log.warn(`[lists] write failed: ${e.message}`);
            });
        };
        this._publish = new WidgetPublishEngine({
            log: this.log,
            defer: (fn) => this.setTimeout(fn, 500),
            setTimer: (fn, ms) => this.setTimeout(fn, ms),
            clearTimer: (h) => this.clearTimeout(/** @type {any} */ (h)),
            latch: this._statusLatch
                ? {
                      entries: (cat) => (this._statusLatch.has(cat) ? this._statusLatch.entries(cat) : []),
                      isIgnored: (cat, id) => this._statusLatch.isIgnored(cat, id),
                  }
                : null,
            writeList: (widgetId, data) => queue(() => this._writePublishedList(widgetId, data)),
            removeList: (widgetId) =>
                queue(async () => {
                    this._publishEnsured.delete(widgetId);
                    this._publishPersisted.delete(widgetId);
                    await this.delObjectAsync(`lists.${widgetId}`, { recursive: true });
                    this.log.info(`[lists] removed ${this.namespace}.lists.${widgetId}`);
                }),
        });
        try {
            // What the channels already hold: a Statusübersicht's registration (it
            // must survive a restart with no browser open) and the last content (so
            // a restart does not move `ts`).
            const prefix = `${this.namespace}.lists.`;
            const channels = (await this.getForeignObjectsAsync(`${prefix}*`, 'channel')) || {};
            const existing = [];
            for (const [fullId, obj] of Object.entries(channels)) {
                const widgetId = fullId.slice(prefix.length);
                if (!widgetId || widgetId.includes('.')) {
                    continue;
                }
                existing.push(widgetId);
                const reg = obj && obj.native && obj.native.statusItems;
                if (Array.isArray(reg)) {
                    this._publishHashes.set(widgetId, String(obj.native.statusHash || ''));
                    this._publish.registerStatus(widgetId, reg);
                    this._publishPersisted.set(widgetId, JSON.stringify(this._publish.statusItems(widgetId)));
                }
                const items = await this.getStateAsync(`lists.${widgetId}.items`);
                if (items && typeof items.val === 'string') {
                    this._publish.seedPublished(widgetId, items.val);
                }
            }
            await this._publishSerial(() => this._readPublishWidgets(existing));
        } catch (e) {
            this.log.warn(`[lists] init failed: ${e.message}`);
        }
    }

    /**
     * Run publish work one piece at a time (dashboard reads, registrations).
     *
     * @param fn async work
     */
    _publishSerial(fn) {
        this._publishOpChain = this._publishOpChain.then(fn).catch((e) => this.log.warn(`[lists] ${e.message}`));
        return this._publishOpChain;
    }

    /**
     * The publishing widgets of the stored dashboard → the engine; then names,
     * rooms and subscriptions for what they read.
     *
     * @param {string[]} [orphans] channel ids found at start — the ones no widget claims are removed
     * @returns {Promise<boolean>} false when the dashboard could not be read (nothing changed)
     */
    async _readPublishWidgets(orphans) {
        /** @type {any} */
        const cfg = {};
        for (const [key, stateId] of [
            ['dashboard', 'config.dashboard'],
            ['groupDefs', 'config.group-defs'],
            ['popupConfig', 'config.popup-config'],
        ]) {
            const st = await this.getStateAsync(stateId);
            cfg[key] = st ? st.val : null;
        }
        // An unreadable or empty dashboard is no reason to delete anybody's datapoints.
        if (typeof cfg.dashboard !== 'string' || cfg.dashboard.length < 3) {
            return false;
        }
        try {
            JSON.parse(cfg.dashboard);
        } catch {
            return false;
        }
        // PIN-protected sections and tabs live in the vault, not in config.dashboard.
        try {
            cfg.extra = this._vaultContentRoot();
        } catch {
            cfg.extra = null;
        }
        const widgets = collectWidgets(cfg);
        this._publish.setWidgets(widgets);
        for (const id of orphans || []) {
            if (!widgets.has(id)) {
                await this.delObjectAsync(`lists.${id}`, { recursive: true }).catch(() => {});
                this.log.info(`[lists] removed ${this.namespace}.lists.${id} (no widget publishes there)`);
            }
        }
        // At start: a registration left in an object without type (only the native, none
        // of the four states) is not in the channel scan. Read it by id; the loop below
        // writes the channel and its states again.
        if (orphans) {
            for (const [id, w] of widgets) {
                if (w.type !== 'statusoverview' || this._publish.statusItems(id)) {
                    continue;
                }
                const obj = await this.getForeignObjectAsync(`${this.namespace}.lists.${id}`).catch(() => null);
                const reg = obj && obj.native && obj.native.statusItems;
                if (Array.isArray(reg)) {
                    this._publishHashes.set(id, String(obj.native.statusHash || ''));
                    this._publish.registerStatus(id, reg);
                }
            }
        }
        // A registration that came in before the dashboard was saved is stored now.
        for (const [id, w] of widgets) {
            if (w.type === 'statusoverview') {
                await this._persistPublishStatus(id);
            }
        }
        await this._loadPublishMeta();
        await this._syncPublishSubscriptions();
        return true;
    }

    /** Dynamic lists: the sync engine and its once-a-minute tick (each widget has its own interval). */
    _initAutoListSync() {
        const stateOf = {
            dashboard: 'config.dashboard',
            groupDefs: 'config.group-defs',
            popupConfig: 'config.popup-config',
        };
        this._autoListSync = createAutoListSync({
            log: this.log,
            getObjectView: (type, startkey, endkey) => this.getObjectViewAsync('system', type, { startkey, endkey }),
            readConfig: async () => {
                /** @type {Record<string, unknown>} */
                const out = {};
                for (const [key, stateId] of Object.entries(stateOf)) {
                    const st = await this.getStateAsync(stateId);
                    out[key] = st ? st.val : null;
                }
                return out;
            },
            writeConfig: async (key, raw) => {
                await this.setStateAsync(stateOf[key], { val: raw, ack: true });
            },
        });
        // The first round a little after the start, when the rest has settled.
        this._autoListTimer = this.setTimeout(() => {
            this._autoListTimer = this.setInterval(() => this._autoListSync.tick(), 60 * 1000);
            this._autoListSync.tick();
        }, 30 * 1000);
    }

    // ── Amortisation (#1093) ────────────────────────────────────────────────────
    // Glue between payback.<widgetId>.* and lib/paybackPublish.js: the engine computes
    // and records, this section reads the dashboard and moves values.

    async _initPayback() {
        /** @type {Set<string>} */
        this._paybackSubscribed = new Set();
        this._paybackChain = Promise.resolve();
        const queue = (fn) => {
            this._paybackChain = this._paybackChain.then(fn).catch((e) => {
                this.log.warn(`[payback] write failed: ${e.message}`);
            });
        };
        this._payback = new PaybackPublishEngine({
            log: this.log,
            ensure: (widgetId, title, keys, currency) =>
                queue(async () => {
                    const base = `payback.${widgetId}`;
                    await this.extendObjectAsync(base, { type: 'channel', common: { name: title }, native: {} });
                    for (const key of keys) {
                        const def = key === 'tracked' ? TRACKED_STATE_DEF : PAYBACK_STATE_DEFS[key];
                        /** @type {ioBroker.StateCommon} */
                        const common = { name: `${title} — ${key}`, ...def };
                        if (common.unit === 'currency') {
                            common.unit = currency;
                        }
                        await this.extendObjectAsync(`${base}.${key}`, { type: 'state', common, native: {} });
                    }
                }),
            write: (widgetId, values) =>
                queue(async () => {
                    for (const [key, val] of Object.entries(values)) {
                        await this.setStateAsync(`payback.${widgetId}.${key}`, val, true);
                    }
                }),
            remove: (widgetId, keys) =>
                queue(async () => {
                    if (!keys) {
                        await this.delObjectAsync(`payback.${widgetId}`, { recursive: true });
                        this.log.info(`[payback] removed ${this.namespace}.payback.${widgetId}`);
                        return;
                    }
                    for (const key of keys) {
                        await this.delObjectAsync(`payback.${widgetId}.${key}`).catch(() => {});
                    }
                }),
        });
        try {
            // Recordings survive a restart: read them back before the first round.
            const prefix = `${this.namespace}.payback.`;
            const channels = (await this.getForeignObjectsAsync(`${prefix}*`, 'channel')) || {};
            const existing = [];
            for (const fullId of Object.keys(channels)) {
                const widgetId = fullId.slice(prefix.length);
                if (!widgetId || widgetId.includes('.')) {
                    continue;
                }
                existing.push(widgetId);
                const st = await this.getStateAsync(`payback.${widgetId}.tracked`);
                if (st && typeof st.val === 'string') {
                    this._payback.restoreTracked(widgetId, st.val);
                }
            }
            await this._readPaybackWidgets(existing);
        } catch (e) {
            this.log.warn(`[payback] init failed: ${e.message}`);
        }
        this._paybackInterval = this.setInterval(() => this._payback.tick(), 60 * 1000);
    }

    /**
     * The Amortisation widgets that publish or record → the engine; then units and
     * subscriptions for what they read, and a first round.
     *
     * @param {string[]} [orphans] channel ids found at start — the ones no widget claims are removed
     */
    async _readPaybackWidgets(orphans) {
        /** @type {any} */
        const cfg = {};
        for (const [key, stateId] of [
            ['dashboard', 'config.dashboard'],
            ['groupDefs', 'config.group-defs'],
            ['popupConfig', 'config.popup-config'],
        ]) {
            const st = await this.getStateAsync(stateId);
            cfg[key] = st ? st.val : null;
        }
        if (typeof cfg.dashboard !== 'string' || cfg.dashboard.length < 3) {
            return;
        }
        try {
            JSON.parse(cfg.dashboard);
        } catch {
            return;
        }
        try {
            cfg.extra = this._vaultContentRoot();
        } catch {
            cfg.extra = null;
        }
        const widgets = collectWidgets(cfg, paybackWanted);
        this._payback.setWidgets(widgets);
        for (const id of orphans || []) {
            if (!widgets.has(id)) {
                await this.delObjectAsync(`payback.${id}`, { recursive: true }).catch(() => {});
                this.log.info(`[payback] removed ${this.namespace}.payback.${id} (no widget uses it)`);
            }
        }
        for (const id of this._payback.metaIds()) {
            this._payback.setMeta(id, await this.getForeignObjectAsync(id).catch(() => null));
        }
        const want = new Set(this._payback.watchedIds());
        for (const id of want) {
            if (!this._paybackSubscribed.has(id)) {
                this._paybackSubscribed.add(id);
                await this._foreignSub(id, 'payback');
                this._payback.update(id, await this.getForeignStateAsync(id).catch(() => null));
            }
        }
        for (const id of [...this._paybackSubscribed]) {
            if (!want.has(id)) {
                this._paybackSubscribed.delete(id);
                await this._foreignUnsub(id, 'payback');
            }
        }
        this._payback.tick();
    }

    /** Dashboard saved → read the Amortisation widgets again, a little later. */
    _schedulePayback() {
        if (!this._payback) {
            return;
        }
        if (this._paybackTimer) {
            this.clearTimeout(this._paybackTimer);
        }
        this._paybackTimer = this.setTimeout(() => {
            this._paybackTimer = null;
            this._readPaybackWidgets().catch((e) => this.log.warn(`[payback] ${e.message}`));
        }, 1500);
    }

    /** Dashboard saved → read again, a little later (an editor saves in bursts). */
    _schedulePublishWidgets() {
        if (!this._publish) {
            return;
        }
        if (this._publishWidgetsTimer) {
            this.clearTimeout(this._publishWidgetsTimer);
        }
        this._publishWidgetsTimer = this.setTimeout(() => {
            this._publishWidgetsTimer = null;
            this._publishSerial(() => this._readPublishWidgets());
        }, 1000);
    }

    /** Object names/units/states of the rows and the room enums. */
    async _loadPublishMeta() {
        try {
            const enums = (await this.getForeignObjectsAsync('enum.rooms.*', 'enum')) || {};
            const members = new Map();
            for (const [id, obj] of Object.entries(enums)) {
                const name = obj && obj.common && obj.common.name;
                const label =
                    (typeof name === 'string' ? name : name && (name.de || name.en || Object.values(name)[0])) ||
                    id.split('.').pop();
                for (const m of (obj && obj.common && obj.common.members) || []) {
                    if (!members.has(m)) {
                        members.set(m, []);
                    }
                    members.get(m).push(label);
                }
            }
            this._publish.setRooms(members);
        } catch (e) {
            this.log.debug(`[lists] rooms not read: ${e.message}`);
        }
        for (const id of this._publish.metaIds()) {
            if (this._publishMetaLoaded.has(id)) {
                continue;
            }
            this._publishMetaLoaded.add(id);
            try {
                this._publish.setMeta(id, await this.getForeignObjectAsync(id));
            } catch {
                this._publish.setMeta(id, null);
            }
        }
        this._publish.refresh();
    }

    /** Subscribe what the published widgets read, drop the rest, feed new ones once. */
    async _syncPublishSubscriptions() {
        const want = new Set(this._publish.watchedIds());
        const fresh = [];
        for (const id of want) {
            if (!this._publishSubscribed.has(id)) {
                this._publishSubscribed.add(id);
                fresh.push(id);
                await this._foreignSub(id, 'publish');
            }
        }
        for (const id of [...this._publishSubscribed]) {
            if (!want.has(id)) {
                this._publishSubscribed.delete(id);
                await this._foreignUnsub(id, 'publish');
            }
        }
        for (const id of fresh) {
            try {
                this._publish.update(id, await this.getForeignStateAsync(id));
            } catch (e) {
                this.log.debug(`[lists] read ${id} failed: ${e.message}`);
            }
        }
    }

    /**
     * A Statusübersicht announced what it shows (status.register, `publish: true`).
     *
     * @param {object} payload {source, items: [{id, cat, name?, room?, role?, type?, states?, min?, max?, unit?}]}
     */
    async _registerPublishStatus(payload) {
        if (!this._publish) {
            return;
        }
        const widgetId = String(payload.source || '').trim();
        if (!/^[A-Za-z0-9_-]+$/.test(widgetId)) {
            return;
        }
        if (typeof payload.hash === 'string') {
            this._publishHashes.set(widgetId, payload.hash);
        }
        if (!this._publish.registerStatus(widgetId, payload.items).changed) {
            return;
        }
        await this._persistPublishStatus(widgetId);
        await this._syncPublishSubscriptions();
    }

    /** Keep a known widget's registration in its channel, so a restart has it without a browser. */
    async _persistPublishStatus(widgetId) {
        const w = this._publish.widgets.get(widgetId);
        const items = this._publish.statusItems(widgetId);
        if (!w || !items) {
            return;
        }
        const json = JSON.stringify(items);
        if (this._publishPersisted.get(widgetId) === json) {
            return;
        }
        await this._ensurePublishObjects(widgetId, w.title);
        // statusHash lets the widget skip sending the same list again after a reload.
        await this.extendObjectAsync(`lists.${widgetId}`, {
            native: { statusItems: items, statusHash: this._publishHashes.get(widgetId) || '' },
        });
        this._publishPersisted.set(widgetId, json);
    }

    /** Channel + the four states, named after the widget (again when the title changed). */
    async _ensurePublishObjects(widgetId, title) {
        if (this._publishEnsured.get(widgetId) === title) {
            return;
        }
        const base = `lists.${widgetId}`;
        await this.extendObjectAsync(base, { type: 'channel', common: { name: title }, native: {} });
        // extendObject, not setObjectNotExists: a count created by an older version
        // (role level, writable — the browser wrote it) becomes read-only here.
        for (const [sub, def] of Object.entries(PUBLISH_STATE_DEFS)) {
            await this.extendObjectAsync(`${base}.${sub}`, {
                type: 'state',
                common: { name: `${title} — ${sub}`, ...def },
                native: {},
            });
        }
        this._publishEnsured.set(widgetId, title);
    }

    async _writePublishedList(widgetId, data) {
        await this._ensurePublishObjects(widgetId, data.title);
        const base = `lists.${widgetId}`;
        await this.setStateAsync(`${base}.items`, data.items, true);
        await this.setStateAsync(`${base}.text`, data.text, true);
        await this.setStateAsync(`${base}.ts`, data.ts, true);
        // count last: a script triggered by it finds items and text already there.
        await this.setStateAsync(`${base}.count`, data.count, true);
    }

    /**
     * A widget sends the datapoint's own name when it knows nothing better — for
     * evcc.0.loadpoint.3.status.vehicleSoc that is "vehicleSoc", which tells nobody
     * which car is meant. Such a name is replaced by the nearest title above it: a
     * `title` state beside it or in a parent, else the name of a parent channel or
     * device that says more than its own id segment.
     *
     * @param payload one registration (watch names are changed in place)
     */
    async _improveStatusNames(payload) {
        const watch = payload && Array.isArray(payload.watch) ? payload.watch : [];
        for (const w of watch) {
            if (!w || typeof w.id !== 'string') {
                continue;
            }
            const tail = w.id.slice(w.id.lastIndexOf('.') + 1).toLowerCase();
            const name = typeof w.name === 'string' ? w.name.trim() : '';
            if (name && name !== w.id && name.toLowerCase() !== tail) {
                continue;
            }
            if (!this._statusNameCache.has(w.id)) {
                this._statusNameCache.set(w.id, await this._statusParentTitle(w.id));
            }
            const better = this._statusNameCache.get(w.id);
            if (better) {
                w.name = better;
            }
        }
    }

    /**
     * The nearest meaningful title above a datapoint (see _improveStatusNames).
     *
     * @param id datapoint id
     * @returns {Promise<string|null>} the title, or null
     */
    async _statusParentTitle(id) {
        const parts = id.split('.');
        const textOf = (n) => {
            if (typeof n === 'string') {
                return n.trim();
            }
            if (n && typeof n === 'object') {
                return String(n.de || n.en || Object.values(n)[0] || '').trim();
            }
            return '';
        };
        // Down to <adapter>.<instance>.<x> — the instance itself names nothing.
        for (let i = parts.length - 1; i >= 3; i--) {
            const parent = parts.slice(0, i).join('.');
            try {
                const st = await this.getForeignStateAsync(`${parent}.title`);
                const t = st && typeof st.val === 'string' ? st.val.trim() : '';
                if (t) {
                    return t;
                }
            } catch {
                /* no title state */
            }
            try {
                const obj = await this.getForeignObjectAsync(parent);
                const n = obj && (obj.type === 'channel' || obj.type === 'device') ? textOf(obj.common?.name) : '';
                const seg = parts[i - 1].toLowerCase();
                if (n && n.toLowerCase() !== seg && n !== parent && !/^\d+$/.test(n)) {
                    return n;
                }
            } catch {
                /* no object */
            }
        }
        return null;
    }

    // ── onMessage: frontend → backend RPC (adapter-status widget) ───────────────
    // Frontend calls sendTo('aura.0', 'upgradeAdapter' | 'restartAdapter', payload, cb).
    // We acknowledge via this.sendTo(msg.from, msg.command, result, msg.callback).
    async onMessage(msg) {
        if (!msg || !msg.command) return;
        const reply = (result) => {
            if (msg.callback && msg.from) this.sendTo(msg.from, msg.command, result, msg.callback);
        };

        // A description of all messages for AI agents and scripts (lib/help.js)
        if (msg.command === 'help') {
            reply({ help: HELP, commands: COMMANDS });
            return;
        }

        try {
            // Admin → Ansagen "Test": speak one rule now, conditions and lock aside.
            if (msg.command === 'announcementTest') {
                if (!this._announcements) {
                    reply({ ok: false, error: 'not ready' });
                    return;
                }
                const text = await this._announcements.test(msg.message && msg.message.rule);
                reply({ ok: true, text });
                return;
            }

            // Ansagen widget (#918): a dashboard adds, changes, switches or deletes one
            // of its own rules. Applied here so a device only touches what it owns, and
            // serialized so two devices saving at once do not overwrite each other.
            if (msg.command === 'announcementEdit') {
                const m = msg.message || {};
                const run = async () => {
                    const st = await this.getStateAsync('config.announcements');
                    const cur = auraShared.parseAnnouncementConfig(st ? st.val : '');
                    const res = auraShared.applyAnnouncementClientEdit(cur, m.clientId, m.edit);
                    if (res.error) return { ok: false, error: res.error };
                    await this.setStateAsync('config.announcements', { val: JSON.stringify(res.config), ack: true });
                    return { ok: true, rule: res.rule };
                };
                const next = (this._announcementEditChain || Promise.resolve()).then(run, run);
                this._announcementEditChain = next.catch(() => {});
                reply(await next);
                return;
            }

            // Statusübersicht: which datapoints it watches, found in the local object DB
            // instead of the browser downloading all of it (#882).
            if (msg.command === 'statusDiscover') {
                this._statusDiscovery ??= createStatusDiscovery({
                    getObjectView: (type, startkey, endkey) =>
                        this.getObjectViewAsync('system', type, { startkey, endkey }),
                    getStates: (ids) => this.getForeignStatesAsync(ids),
                    timers: adapterTimers(this),
                });
                const m = msg.message || {};
                reply(await this._statusDiscovery.discover(m.opts, m.overrides));
                return;
            }

            // admin: where the dashboards use states (common.supportedMessages.stateUsages). Asked without
            // ids whenever its object browser opens - the analysis is kept until the configuration changes.
            if (msg.command === 'getStateUsages') {
                this._stateUsages ??= createStateUsages({
                    namespace: this.namespace,
                    readConfig: async () => {
                        const [dashboard, groupDefs, popupConfig] = await Promise.all(
                            ['config.dashboard', 'config.group-defs', 'config.popup-config'].map(async (id) => {
                                const st = await this.getStateAsync(id);
                                return st ? st.val : null;
                            }),
                        );
                        return { dashboard, groupDefs, popupConfig };
                    },
                    // The "Aura Backend" link of the instance: own port, web adapter or customUrl
                    linkBase: async () => {
                        /** @type {any} */
                        const obj = await this.getForeignObjectAsync(`system.adapter.${this.namespace}`).catch(
                            () => null,
                        );
                        return obj?.common?.localLinks?.backend?.link || '';
                    },
                });
                const m = msg.message || {};
                reply(await this._stateUsages.answer({ ids: m.ids, lang: m.lang || (await this._systemLanguage()) }));
                return;
            }

            // Dynamische Liste: does the adapter sync this widget — and with `now`, sync it at once (#893).
            if (msg.command === 'autolistSync') {
                if (!this._autoListSync) {
                    reply({ ok: false, error: 'not ready' });
                    return;
                }
                const m = msg.message || {};
                reply(await this._autoListSync.request(m.widgetId, m.now === true));
                return;
            }

            // Icon picker: upload or delete one of the user's own icons (#1064).
            if (msg.command === 'customIcons') {
                this._customIcons ??= createCustomIcons({ adapter: this });
                reply(await this._customIcons.handleMessage(msg.message));
                return;
            }

            if (msg.command === 'auraPing') {
                // Connectivity check from frontend: tells widget the new handler is actually running.
                let version = '';
                try {
                    version = require('./package.json').version;
                } catch {
                    /* ignore */
                }
                reply({ ok: true, version, namespace: this.namespace });
                return;
            }

            // ── MCP token generator (config dialog button) ────────────────────
            // 32 hex chars from the CSPRNG. The admin config writes the returned
            // `native` back into the form, so the user never has to invent one —
            // and a self-chosen token is exactly where weak secrets come from.
            if (msg.command === 'generateMcpToken') {
                const token = require('node:crypto').randomBytes(16).toString('hex');
                // The adapter cannot know which address the client will use to reach
                // it, so a configured customUrl wins and otherwise a placeholder is
                // left in — better an obvious gap than a confidently wrong host.
                // Only listening on 127.0.0.1: the client comes in through the web
                // instance's /aura/mcp, which the extension lets past the web login.
                const web =
                    this._noOwnPort || isLoopbackOnly(this.config.bind) ? await this._webInstanceNative() : null;
                const blocks = await resolveBothConfigs(
                    {
                        ...mcpBaseOptions({
                            customUrl: this.config.customUrl,
                            port: ownPortNumber(this.config),
                            https: this._httpsActive,
                            bind: this.config.bind,
                            web,
                            noOwnPort: !!this._noOwnPort,
                        }),
                        timers: adapterTimers(this),
                    },
                    token,
                );
                reply({
                    native: {
                        mcpToken: token,
                        mcpClientConfig: blocks.http,
                        mcpDesktopConfig: blocks.desktop,
                    },
                    result: 'MCP token generated',
                });
                return;
            }

            // ── Backend self-check (config dialog) ────────────────────────────
            // Fills the dropdown of web/socketio instances. The label carries the
            // port, because that is the number people get wrong.
            // Web instances the extension can be loaded into (Aura settings →
            // "Web adapter extension"). Empty value = extension off.
            // The note under that dropdown: web instances other Aura instances use.
            if (msg.command === 'webInstanceNote') {
                const named = String(msg.message?.webInstance || '');
                const chosen = /^web\.\d+$/.test(named) ? named : '';
                // What changes for the devices, while they still come over the own port.
                const moving = chosen && this.config.ownPort !== false;
                const web = moving
                    ? (await this.getForeignObjectAsync(`system.adapter.${chosen}`).catch(() => null))?.native
                    : null;
                reply(
                    webInstanceNote({
                        taken: await this._webInstancesOfOtherAura(),
                        chosen,
                        lang: await this._systemLanguage(),
                        https: !!web?.secure,
                        login: !!web?.auth,
                    }),
                );
                return;
            }

            // The QR code for the ioBroker Visu app under that note. It may contain the ioBroker.pro
            // password, so only the admin gets it, and neither the code nor its content is logged.
            if (msg.command === 'qrCode') {
                reply(String(msg.from || '').startsWith('system.adapter.admin.') ? await this._visuAppCode() : '');
                return;
            }

            if (msg.command === 'listWebInstances') {
                let objects = {};
                try {
                    objects = await this.getForeignObjectsAsync('system.adapter.web.*', 'instance');
                } catch {
                    /* an empty list still leaves "off" */
                }
                const taken = await this._webInstancesOfOtherAura();
                const options = Object.values(objects || {})
                    .filter((o) => o && o.type === 'instance' && /^system\.adapter\.web\.\d+$/.test(o._id))
                    .map((o) => {
                        const id = o._id.slice('system.adapter.'.length);
                        const n = o.native || {};
                        const flags = [
                            n.secure ? 'HTTPS' : '',
                            o.common?.enabled ? '' : 'disabled',
                            taken.has(id) ? `already used by ${taken.get(id)} - pick another one` : '',
                        ]
                            .filter(Boolean)
                            .join(', ');
                        return {
                            value: id,
                            label: `${id} — port ${n.port || '?'}${flags ? `, ${flags}` : ''}`,
                        };
                    })
                    .sort((a, b) => a.value.localeCompare(b.value, undefined, { numeric: true }));
                reply([{ value: '', label: 'none (Aura opens its own port)' }, ...options]);
                return;
            }

            if (msg.command === 'listSocketBackends') {
                let objects = {};
                try {
                    objects = await this.getForeignObjectsAsync('system.adapter.*', 'instance');
                } catch {
                    /* an empty list still leaves manual entry */
                }
                const options = listBackends(objects)
                    .filter((c) => c.enabled)
                    .map((c) => ({
                        value: c.id,
                        label: `${c.id} — port ${c.port}${c.secure ? ', HTTPS' : ''}`,
                        description: c.kind === 'socketio' ? 'socketio: socket only, serves no files' : undefined,
                    }));
                reply([{ value: '', label: 'automatic (use the port below)' }, ...options]);
                return;
            }

            // The "Check backend" button. Returns the report both as the button's
            // own result and as a native field, so it stays readable (and
            // copyable — for a forum post) after the snackbar is gone.
            if (msg.command === 'checkBackend') {
                const result = await this.runBackendCheck({ quiet: true });
                reply({
                    native: { backendCheckReport: result.text },
                    result: result.level === 'ok' ? 'Backend OK' : 'See the report below',
                });
                return;
            }

            // ── Update check (issue #617) ─────────────────────────────────────
            // What the admin badge asks for on connect. Serves the cached verdict;
            // { refresh: true } forces a fresh look at the repository object.
            if (msg.command === 'updateInfo') {
                const force = !!(msg.message && msg.message.refresh === true);
                reply(force || !this._updateInfo ? await this._checkForUpdate() : this._updateInfo);
                return;
            }

            // Adapter-status widget: updates against the active repositories
            // (issue #962). { refresh: true } bypasses the one-minute cache.
            if (msg.command === 'adapterUpdates') {
                reply(await this._adapterUpdates(!!(msg.message && msg.message.refresh === true)));
                return;
            }

            // "Add widget" dialog: web components of adapters that are not installed,
            // from the short forms in the active repositories
            if (msg.command === 'webComponentsRepo') {
                reply(await this._repoWebComponents());
                return;
            }

            // ── Messages (issue #429) ─────────────────────────────────────────
            // sendTo('aura.0', 'notify', {...}, cb) — the scripting counterpart to
            // writing messages.send. Takes an object or a plain string, and replies
            // with the assigned id so the caller can confirm or close it later.
            if (msg.command === 'notify' || msg.command === 'message') {
                const payload = msg.message;
                if (payload === undefined || payload === null || payload === '') {
                    reply({ ok: false, error: 'empty payload' });
                    return;
                }
                const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
                const delivered = await this._deliverMessage(raw, { kind: 'global' });
                if (!delivered) {
                    reply({ ok: false, error: 'payload needs at least a title, text, html, image or view' });
                    return;
                }
                reply({ ok: true, id: delivered.id, ts: delivered.ts });
                return;
            }

            // Confirm or close from a script, mirroring messages.ack / .dismiss.
            if (msg.command === 'notifyAck' || msg.command === 'notifyDismiss') {
                const id = String(msg.message?.id ?? msg.message ?? '').trim();
                if (!id) {
                    reply({ ok: false, error: 'missing message id' });
                    return;
                }
                await this._handleMessageMark(id, msg.command === 'notifyAck' ? 'ack' : 'dismiss');
                reply({ ok: true, id });
                return;
            }

            if (msg.command === 'restartAdapter') {
                const id = String(msg.message?.id || '').trim();
                if (!id || !/^[a-z0-9_-]+\.\d+$/i.test(id)) {
                    reply({ ok: false, error: `Invalid instance id: ${id}` });
                    return;
                }
                const objId = `system.adapter.${id}`;
                const obj = await this.getForeignObjectAsync(objId);
                if (!obj) {
                    reply({ ok: false, error: `Object not found: ${objId}` });
                    return;
                }
                // Toggle common.enabled: false → 600ms → true forces controller to restart.
                const wasEnabled = obj.common?.enabled === true;
                await this.extendForeignObjectAsync(objId, { common: { enabled: false } });
                await new Promise((r) => this.setTimeout(r, 600));
                await this.extendForeignObjectAsync(objId, { common: { enabled: true } });
                this.log.info(`[adapter-status] restart ${id} (was ${wasEnabled ? 'enabled' : 'disabled'})`);
                reply({ ok: true });
                return;
            }

            // Timer editor → "adopt this browser's time zone" (#1124). Written to the instance
            // config; js-controller restarts the instance, which applies it in onReady.
            if (msg.command === 'setTimeZone') {
                const tz = String(msg.message?.timeZone ?? '').trim();
                if (tz && !isValidTimeZone(tz)) {
                    reply({ ok: false, error: `Unknown time zone: ${tz}` });
                    return;
                }
                if (tz === String(this.config.timeZone || '').trim()) {
                    reply({ ok: true, timeZone: this._timeZone, restart: false });
                    return;
                }
                await this.extendForeignObjectAsync(`system.adapter.${this.namespace}`, { native: { timeZone: tz } });
                this.log.info(`aura: time zone set to ${tz || 'the server time zone'} - restarting`);
                reply({ ok: true, timeZone: tz, restart: true });
                return;
            }

            if (
                msg.command === 'listTimers' ||
                msg.command === 'listLists' ||
                msg.command === 'listPanels' ||
                msg.command === 'listCountdowns'
            ) {
                const ns =
                    msg.command === 'listTimers'
                        ? 'timers'
                        : msg.command === 'listLists'
                          ? 'lists'
                          : msg.command === 'listPanels'
                            ? 'panels'
                            : 'countdowns';
                try {
                    const channels = await this.getChannelsOfAsync(ns);
                    const prefix = `${this.namespace}.${ns}.`;
                    const items = (channels || [])
                        .filter((c) => (c?._id || '').startsWith(prefix))
                        .map((c) => ({ id: c._id.slice(prefix.length), name: c?.common?.name || '' }))
                        .filter((it) => it.id && !it.id.includes('.'));
                    // Legacy field kept for older frontends that only consume the IDs.
                    reply({ ok: true, items, widgetIds: items.map((it) => it.id) });
                } catch (e) {
                    reply({ ok: false, error: e?.message || String(e) });
                }
                return;
            }

            if (msg.command === 'checkDps') {
                const ids = Array.isArray(msg.message?.ids)
                    ? msg.message.ids.filter((id) => typeof id === 'string' && id)
                    : [];
                const missing = [];
                await Promise.all(
                    ids.map(async (id) => {
                        try {
                            const obj = await this.getForeignObjectAsync(id);
                            if (!obj) missing.push(id);
                        } catch {
                            missing.push(id);
                        }
                    }),
                );
                reply({ ok: true, missing });
                return;
            }

            if (msg.command === 'deleteList') {
                const widgetId = String(msg.message?.widgetId || '').trim();
                if (!widgetId) {
                    reply({ ok: false, error: `Invalid widgetId: ${widgetId}` });
                    return;
                }
                const base = `lists.${widgetId}`;
                // Not an orphan: the adapter remembers having created these objects and
                // would go on writing the values without them.
                if (this._publish && this._publish.widgets.has(widgetId)) {
                    reply({ ok: false, error: `${this.namespace}.${base} belongs to a widget that still publishes` });
                    return;
                }
                const results = {};
                for (const sub of Object.keys(PUBLISH_STATE_DEFS)) {
                    try {
                        await this.delObjectAsync(`${base}.${sub}`);
                        results[sub] = 'ok';
                    } catch (e) {
                        results[sub] = e?.message || String(e);
                    }
                }
                try {
                    await this.delObjectAsync(base);
                    results.channel = 'ok';
                } catch (e) {
                    results.channel = e?.message || String(e);
                }
                this.log.info(`[lists] deleteList ${this.namespace}.${base} → ${JSON.stringify(results)}`);
                reply({ ok: true, results });
                return;
            }

            if (msg.command === 'deletePanel') {
                const widgetId = String(msg.message?.widgetId || '').trim();
                if (!/^[a-zA-Z0-9_-]+$/.test(widgetId)) {
                    reply({ ok: false, error: `Invalid widgetId: ${widgetId}` });
                    return;
                }
                const base = `panels.${widgetId}`;
                const results = {};
                try {
                    await this.delObjectAsync(`${base}.activeSlide`);
                    results.activeSlide = 'ok';
                } catch (e) {
                    results.activeSlide = e?.message || String(e);
                }
                try {
                    await this.delObjectAsync(base);
                    results.channel = 'ok';
                } catch (e) {
                    results.channel = e?.message || String(e);
                }
                this.log.info(`[panels] deletePanel ${this.namespace}.${base} → ${JSON.stringify(results)}`);
                reply({ ok: true, results });
                return;
            }

            if (msg.command === 'renameTimer') {
                const widgetId = String(msg.message?.widgetId || '').trim();
                const title = String(msg.message?.title || '');
                if (!widgetId || !/^[a-zA-Z0-9_-]+$/.test(widgetId)) {
                    reply({ ok: false, error: `Invalid widgetId: ${widgetId}` });
                    return;
                }
                try {
                    await this._syncTimerName(widgetId, title);
                    reply({ ok: true });
                } catch (e) {
                    reply({ ok: false, error: e?.message || String(e) });
                }
                return;
            }

            if (msg.command === 'deleteTimer') {
                const widgetId = String(msg.message?.widgetId || '').trim();
                if (!widgetId || !/^[a-zA-Z0-9_-]+$/.test(widgetId)) {
                    reply({ ok: false, error: `Invalid widgetId: ${widgetId}` });
                    return;
                }
                const base = `${this.namespace}.timers.${widgetId}`;
                const localBase = `timers.${widgetId}`;
                const results = {};
                // Stop watching its conditions first (#1107): memory and subscriptions.
                await this._timerWatchQueue(async () => {
                    this._timerWatch?.delete(widgetId);
                    await this._timerWatchSubscribe(widgetId);
                }).catch(() => {});
                for (const sub of [
                    'config',
                    'enabled',
                    'reapply',
                    'lastRun',
                    'lastSkip',
                    'nextRun',
                    'watch',
                    'pausedUntil',
                    'skipNext',
                ]) {
                    try {
                        await this.delObjectAsync(`${localBase}.${sub}`);
                        results[sub] = 'ok';
                    } catch (e) {
                        results[sub] = e?.message || String(e);
                    }
                }
                try {
                    await this.delObjectAsync(localBase);
                    results.channel = 'ok';
                } catch (e) {
                    results.channel = e?.message || String(e);
                }
                this._timerState.delete(widgetId);
                this._timerException.delete(widgetId);
                this._timerReapplyEnsured?.delete(widgetId);
                this._timerNextWritten?.delete(widgetId);
                adapterTimers(this).clearTimeout(this._timerNextSoon?.get(widgetId));
                this._timerNextSoon?.delete(widgetId);
                adapterTimers(this).clearTimeout(this._timerAdoptSoon?.get(widgetId));
                this._timerAdoptSoon?.delete(widgetId);
                this._staggerWriter?.cancel(`timer:${widgetId}`);
                this.log.info(`[timers] deleteTimer ${base} → ${JSON.stringify(results)}`);
                reply({ ok: true, results });
                return;
            }

            if (msg.command === 'renameCountdown') {
                const key = String(msg.message?.widgetId || '').trim();
                const title = String(msg.message?.title || '');
                if (!key || !/^[a-zA-Z0-9_-]+$/.test(key)) {
                    reply({ ok: false, error: `Invalid widgetId: ${key}` });
                    return;
                }
                try {
                    await this._syncCountdownName(key, title);
                    reply({ ok: true });
                } catch (e) {
                    reply({ ok: false, error: e?.message || String(e) });
                }
                return;
            }

            if (msg.command === 'deleteCountdown') {
                const key = String(msg.message?.widgetId || '').trim();
                if (!key || !/^[a-zA-Z0-9_-]+$/.test(key)) {
                    reply({ ok: false, error: `Invalid widgetId: ${key}` });
                    return;
                }
                const localBase = `countdowns.${key}`;
                const results = {};
                if (this._countdowns) this._countdowns.remove(key);
                if (this._countdownObjectsEnsured) this._countdownObjectsEnsured.delete(key);
                await this._syncCountdownTriggers();
                for (const sub of Object.keys(COUNTDOWN_STATE_DEFS)) {
                    try {
                        await this.delObjectAsync(`${localBase}.${sub}`);
                        results[sub] = 'ok';
                    } catch (e) {
                        results[sub] = e?.message || String(e);
                    }
                }
                try {
                    await this.delObjectAsync(localBase);
                    results.channel = 'ok';
                } catch (e) {
                    results.channel = e?.message || String(e);
                }
                this.log.info(
                    `[countdowns] deleteCountdown ${this.namespace}.${localBase} → ${JSON.stringify(results)}`,
                );
                reply({ ok: true, results });
                return;
            }

            if (msg.command === 'getRecentLogs') {
                const sinceSeq = Number(msg.message?.sinceSeq) || 0;
                const buf = this._logBuffer || [];
                // Optional comma-separated instance filter. Tokens may be either
                // an adapter name ("aura", "admin") matching every instance of it,
                // or a full instance id ("aura.0", "admin.1") matching exactly.
                const rawInstances = msg.message?.instances;
                const tokens = (Array.isArray(rawInstances) ? rawInstances : String(rawInstances ?? '').split(','))
                    .map((t) => String(t).trim().toLowerCase())
                    .filter(Boolean);
                const matchesInstance = (from) => {
                    if (tokens.length === 0) return true;
                    const src = String(from ?? '').toLowerCase();
                    const adapter = src.includes('.') ? src.slice(0, src.indexOf('.')) : src;
                    return tokens.some((tok) => (tok.includes('.') ? src === tok : adapter === tok));
                };
                let entries = sinceSeq > 0 ? buf.filter((e) => e.seq > sinceSeq) : buf.slice();
                if (tokens.length > 0) entries = entries.filter((e) => matchesInstance(e.from));
                reply({ ok: true, entries, latestSeq: this._logSeq || 0 });
                return;
            }

            if (msg.command === 'ping') {
                // No-op round-trip so the frontend can measure network RTT.
                reply({ ok: true, t: Date.now() });
                return;
            }

            // ── Rendered geometry from the frontend ──────────────────────────
            // What the widgets of the open tab actually measure in the browser.
            // Shape and cap live in lib/mcp/auraConfig.js next to the reader, so
            // writer and reader cannot drift apart in silence.
            if (msg.command === 'renderReport') {
                const parsed = renderReportEntry(msg.message);
                if (!parsed) {
                    reply({ ok: false, error: 'missing tabId or widgets' });
                    return;
                }
                let store = {};
                try {
                    const cur = await this.getStateAsync('info.rendered');
                    const prev = cur && cur.val ? JSON.parse(/** @type {string} */ (cur.val)) : null;
                    if (prev && prev.tabs && typeof prev.tabs === 'object') store = prev.tabs;
                } catch {
                    // Unreadable or not JSON — start over rather than lose the new report.
                }
                const tabs = mergeRenderReport(store, parsed.tabId, parsed.entry);
                await this.setStateAsync('info.rendered', {
                    val: JSON.stringify({ ts: parsed.entry.ts, tabs }),
                    ack: true,
                });
                reply({ ok: true, tabId: parsed.tabId, widgets: parsed.entry.widgets.length });
                return;
            }

            if (msg.command === 'perfLog') {
                if (this.config.perfTracking === false) {
                    reply({ ok: true, disabled: true });
                    return;
                }
                const m = msg.message || {};
                const metric = String(m.metric || '');
                const value = Number(m.value);
                if (!this._perfMetricKeys || !this._perfMetricKeys.includes(metric) || !Number.isFinite(value)) {
                    reply({ ok: false, error: 'invalid metric or value' });
                    return;
                }
                if (!Array.isArray(this._perfBuffer)) this._perfBuffer = [];
                this._perfSeq = (this._perfSeq + 1) | 0;
                // Attribute the sample to the reporting client so the widget can
                // separate devices (a slow tablet vs. a fast desktop) instead of
                // blending every client onto one line. Both fields are optional and
                // capped so a rogue client cannot bloat the persisted buffer.
                const client = typeof m.client === 'string' ? m.client.slice(0, 32) : '';
                const clientName = typeof m.clientName === 'string' ? m.clientName.slice(0, 64) : '';
                const entry = {
                    seq: this._perfSeq,
                    ts: typeof m.ts === 'number' ? m.ts : Date.now(),
                    metric,
                    value: Math.round(value * 100) / 100,
                };
                if (client) entry.client = client;
                if (clientName) entry.clientName = clientName;
                this._perfBuffer.push(entry);
                if (this._perfBuffer.length > this._perfBufferLimit) {
                    this._perfBuffer.splice(0, this._perfBuffer.length - this._perfBufferLimit);
                }
                try {
                    await this.setStateAsync(`metrics.${metric}`, { val: entry.value, ack: true });
                } catch (e) {
                    this.log.debug(`[perf] setState metrics.${metric} failed: ${e?.message ?? e}`);
                }
                this._perfSchedulePersist();
                reply({ ok: true, seq: entry.seq });
                return;
            }

            if (msg.command === 'getLoadHistory') {
                const m = msg.message || {};
                const sinceSeq = Number(m.sinceSeq) || 0;
                const limit = Math.max(1, Math.min(5000, Number(m.limit) || this._perfBufferLimit || 1000));
                const metricFilter = typeof m.metric === 'string' && m.metric ? m.metric : null;
                let entries = (this._perfBuffer || []).slice();
                if (sinceSeq > 0) entries = entries.filter((e) => e.seq > sinceSeq);
                if (metricFilter) entries = entries.filter((e) => e.metric === metricFilter);
                if (entries.length > limit) entries = entries.slice(entries.length - limit);
                reply({ ok: true, entries, latestSeq: this._perfSeq || 0 });
                return;
            }

            if (msg.command === 'perfBreakdown') {
                if (this.config.perfTracking === false) {
                    reply({ ok: true, disabled: true });
                    return;
                }
                const m = msg.message || {};
                const client = typeof m.client === 'string' && m.client ? m.client.slice(0, 32) : 'unknown';
                const clientName = typeof m.clientName === 'string' ? m.clientName.slice(0, 64) : '';
                const widgetOn = this.config.perfWidgetTracking === true;
                const rawEntries = Array.isArray(m.entries) ? m.entries : [];
                const entries = [];
                for (const e of rawEntries) {
                    if (!e || typeof e !== 'object') continue;
                    const cat = String(e.cat || '');
                    if (cat !== 'widgetRender' && cat !== 'widgetReady' && cat !== 'backend') continue;
                    // Per-widget categories only stored when that (costly) tracking is on.
                    if (!widgetOn && cat !== 'backend') continue;
                    entries.push({
                        cat,
                        key: String(e.key || '').slice(0, 64),
                        label: String(e.label || '').slice(0, 96),
                        count: Math.max(0, Number(e.count) | 0),
                        avg: Math.max(0, Math.round(Number(e.avg) || 0)),
                        max: Math.max(0, Math.round(Number(e.max) || 0)),
                        last: Math.max(0, Math.round(Number(e.last) || 0)),
                    });
                    if (entries.length >= 300) break;
                }
                if (!this._perfBreakdownByClient) this._perfBreakdownByClient = {};
                this._perfBreakdownByClient[client] = { ts: Date.now(), clientName, entries };
                // Prune to the most recent N clients to bound memory.
                const clients = Object.keys(this._perfBreakdownByClient);
                if (clients.length > (this._perfBreakdownClientLimit || 50)) {
                    clients
                        .sort((a, b) => this._perfBreakdownByClient[a].ts - this._perfBreakdownByClient[b].ts)
                        .slice(0, clients.length - (this._perfBreakdownClientLimit || 50))
                        .forEach((c) => delete this._perfBreakdownByClient[c]);
                }
                reply({ ok: true });
                return;
            }

            if (msg.command === 'getPerfBreakdown') {
                const map = this._perfBreakdownByClient || {};
                const clients = Object.entries(map).map(([client, v]) => ({
                    client,
                    clientName: v.clientName || '',
                    ts: v.ts,
                    entries: v.entries || [],
                }));
                reply({ ok: true, clients });
                return;
            }

            // ── Scenes widget (#825): surface for the ioBroker scenes adapter ──
            if (SCENE_COMMANDS.has(msg.command)) {
                if (!this._scenes) {
                    this._scenes = createSceneService(this, { lang: () => this._sysLanguage });
                }
                reply(await this._scenes.handle(msg.command, msg.message));
                return;
            }

            if (msg.command === 'setScriptEnabled') {
                const id = String(msg.message?.id || '').trim();
                const enabled = !!msg.message?.enabled;
                if (!id || !id.startsWith('script.js.')) {
                    reply({ ok: false, error: `Invalid script id: ${id}` });
                    return;
                }
                const obj = await this.getForeignObjectAsync(id);
                if (!obj || obj.type !== 'script') {
                    reply({ ok: false, error: `Script not found: ${id}` });
                    return;
                }
                await this.extendForeignObjectAsync(id, { common: { enabled } });
                this.log.info(`[script-status] ${enabled ? 'start' : 'stop'} ${id}`);
                reply({ ok: true });
                return;
            }

            if (msg.command === 'staggeredWrite') {
                // Group action with a delay between devices (#974): the adapter runs the
                // sequence, so it completes even when the tablet sleeps or the page closes.
                // { key, items: [{ id, val, delayMs }] } starts a run, { key, cancel: true }
                // drops what is still pending (stop button).
                const key = String(msg.message?.key || '').trim();
                if (!/^[\w.:-]{1,128}$/.test(key)) {
                    reply({ ok: false, error: `Invalid key: ${key}` });
                    return;
                }
                const runKey = `group:${key}`;
                if (msg.message?.cancel === true) {
                    reply({ ok: true, cancelled: this._stagger().cancel(runKey) });
                    return;
                }
                const raw = Array.isArray(msg.message?.items) ? msg.message.items.slice(0, 200) : [];
                const items = [];
                for (const it of raw) {
                    const id = typeof it?.id === 'string' ? it.id.trim() : '';
                    if (!id) continue;
                    const obj = await this.getForeignObjectAsync(id).catch(() => null);
                    // Only real, writable states — never a channel or a read-only DP.
                    if (!obj || obj.type !== 'state' || obj.common?.write === false) {
                        this.log.warn(`[stagger] skipped ${id}: not a writable state`);
                        continue;
                    }
                    items.push({ id, val: it.val, delayMs: clampDelay(it.delayMs) });
                }
                const scheduled = await this._stagger().run(runKey, items, async (id, val) => {
                    try {
                        await this.setForeignStateAsync(id, val, false);
                    } catch (e) {
                        this.log.warn(`[stagger] write failed (${id}): ${e.message}`);
                    }
                });
                this.log.debug(`[stagger] ${key}: ${items.length} writes, ${scheduled} delayed`);
                reply({ ok: true, scheduled });
                return;
            }

            if (msg.command === 'upgradeAdapter') {
                const name = String(msg.message?.name || '').trim();
                if (!name || !/^[a-z0-9_-]+$/i.test(name)) {
                    reply({ ok: false, error: `Invalid adapter name: ${name}` });
                    return;
                }
                // Find a host that runs this adapter (use the first instance's common.host).
                const instances = await this.getObjectViewAsync('system', 'instance', {
                    startkey: `system.adapter.${name}.`,
                    endkey: `system.adapter.${name}.香`,
                });
                const host = instances?.rows?.[0]?.value?.common?.host;
                if (!host) {
                    reply({ ok: false, error: `No host found for adapter ${name}` });
                    return;
                }

                const execId = Date.now();
                const hostTarget = `system.host.${host}`;
                const out = [];
                const err = [];
                let exitCode = null;

                // Forward host cmdStdout / cmdStderr / cmdExit back to caller (one final reply on exit).
                const onSubMsg = (subMsg) => {
                    if (!subMsg || subMsg.message?.id !== execId) return;
                    if (subMsg.command === 'cmdStdout') out.push(String(subMsg.message.data ?? ''));
                    else if (subMsg.command === 'cmdStderr') err.push(String(subMsg.message.data ?? ''));
                    else if (subMsg.command === 'cmdExit') {
                        if (exitCode !== null) return; // host fires cmdExit twice — keep only first
                        exitCode = subMsg.message.data;
                        this.removeListener('message', onSubMsg);
                        this.log.info(`[adapter-status] upgrade ${name} exit ${exitCode}`);
                        this._adapterUpdatesCache = null; // installed version just changed
                        reply({ ok: exitCode === 0, exitCode, stdout: out.join('\n'), stderr: err.join('\n') });
                    }
                };
                this.on('message', onSubMsg);

                // Safety timeout — if host never responds (unlikely), tell the frontend.
                this.setTimeout(
                    () => {
                        if (exitCode === null) {
                            this.removeListener('message', onSubMsg);
                            this.log.warn(`[adapter-status] upgrade ${name} timeout (no cmdExit from ${hostTarget})`);
                            reply({ ok: false, error: 'timeout', stdout: out.join('\n'), stderr: err.join('\n') });
                        }
                    },
                    5 * 60 * 1000,
                );

                this.log.info(`[adapter-status] upgrade ${name} via ${hostTarget}`);
                this.sendToHost(host, 'cmdExec', { data: `upgrade ${name}`, id: execId });
                return;
            }
        } catch (e) {
            this.log.error(`[adapter-status] ${msg.command} failed: ${e?.message ?? e}`);
            reply({ ok: false, error: e?.message ?? String(e) });
        }
    }

    // Debounced persistence of the load-time ring buffer to the perfdata meta file.
    _perfSchedulePersist() {
        this._perfDirty = true;
        if (this._perfPersistTimer) return;
        this._perfPersistTimer = this.setTimeout(() => {
            this._perfPersistTimer = null;
            void this._perfPersistNow();
        }, 5000);
    }

    async _perfPersistNow() {
        if (!this._perfDirty) return;
        this._perfDirty = false;
        try {
            await this.writeFileAsync(
                `${this.namespace}.perfdata`,
                'loadHistory.json',
                JSON.stringify(this._perfBuffer || []),
            );
        } catch (e) {
            this.log.warn(`[perf] persist failed: ${e?.message ?? e}`);
        }
    }

    onUnload(callback) {
        this._unloading = true;
        this._onUnloadStarted?.();
        const finish = () => {
            try {
                // Node removes the socket file on close.
                this._ipcServer?.close();
                if (this._httpServer) {
                    this._httpServer.close(() => callback());
                } else {
                    callback();
                }
            } catch {
                callback();
            }
        };
        try {
            try {
                this.requireLog(false);
            } catch {
                /* ignore */
            }
            this._sayit?.stop();
            this._statusDiscovery?.stop();
            if (this._autoListTimer) {
                // Either handle — the start timeout or the interval behind it.
                this.clearTimeout(this._autoListTimer);
                this.clearInterval(this._autoListTimer);
                this._autoListTimer = null;
            }
            this._announcements?.stop();
            this._mediaLibrary?.flush().catch(() => {});
            if (this._timerInterval) {
                this.clearInterval(this._timerInterval);
                this._timerInterval = null;
            }
            this._staggerWriter?.dispose();
            if (this._countdowns) {
                this._countdowns.dispose();
            }
            this._automationRegistry?.dispose();
            if (this._statusOptionsTimer) {
                this.clearTimeout(this._statusOptionsTimer);
                this._statusOptionsTimer = null;
            }
            if (this._statusLatchInterval) {
                this.clearInterval(this._statusLatchInterval);
                this._statusLatchInterval = null;
            }
            if (this._publishWidgetsTimer) {
                this.clearTimeout(this._publishWidgetsTimer);
                this._publishWidgetsTimer = null;
            }
            if (this._publish) {
                this._publish.stop();
            }
            if (this._paybackInterval) {
                this.clearInterval(this._paybackInterval);
                this._paybackInterval = null;
            }
            if (this._paybackTimer) {
                this.clearTimeout(this._paybackTimer);
                this._paybackTimer = null;
            }
            if (this._payback) {
                this._payback.flush();
            }
            if (this._idleReturnInterval) {
                this.clearInterval(this._idleReturnInterval);
                this._idleReturnInterval = null;
            }
            if (this._idleSummaryInterval) {
                this.clearInterval(this._idleSummaryInterval);
                this._idleSummaryInterval = null;
            }
            if (this._idleSummaryTimer) {
                this.clearTimeout(this._idleSummaryTimer);
                this._idleSummaryTimer = null;
            }
            if (this._perfPersistTimer) {
                this.clearTimeout(this._perfPersistTimer);
                this._perfPersistTimer = null;
            }
            if (this._updateCheckTimeout) {
                this.clearTimeout(this._updateCheckTimeout);
                this._updateCheckTimeout = null;
            }
            if (this._updateCheckInterval) {
                this.clearInterval(this._updateCheckInterval);
                this._updateCheckInterval = null;
            }
            // Flush any pending load-time samples before shutting down.
            if (this._perfDirty) {
                this._perfPersistNow().finally(finish);
            } else {
                finish();
            }
        } catch {
            callback();
        }
    }
}

if (require.main !== module) {
    module.exports = (options) => new Aura(options);
    module.exports.sanitizeClientId = sanitizeClientId;
    module.exports.parseAdapterAssetPath = parseAdapterAssetPath;
    module.exports.webFsPath = webFsPath;
    module.exports.parseStorageAudioPath = parseStorageAudioPath;
    module.exports.requestBase = requestBase;
    module.exports.rewriteHtml = rewriteHtml;
    module.exports.rewriteCss = rewriteCss;
    module.exports.serveStatic = serveStatic;
    module.exports.rootRedirect = rootRedirect;
    module.exports.Aura = Aura;
} else {
    new Aura();
}
