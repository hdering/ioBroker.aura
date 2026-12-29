import { useState, useEffect, useCallback } from 'react';
import { useWidgetWriteLock } from './widgetWriteLock';
import { useWidgetPinGate } from './widgetPinGate';
import type { ioBrokerState, ObjectViewResult } from '../types';
import { version as appVersion } from '../../package.json';
import { splitDpRef, resolveDpValue } from '../utils/dpRef';
import { NS } from '../utils/namespace';
import { BEHIND_WEB_EXTENSION } from '../utils/basePath';
import { coerceToDpType } from '../utils/dpValueCoerce';
import { idPatternToRegExp, isIdPattern } from '../utils/idPattern';
import { isValidStateId } from '../utils/stateId';

interface IoBrokerSocket {
    connected: boolean;
    on(event: string, callback: (...args: unknown[]) => void): void;
    emit(event: string, ...args: unknown[]): void;
    disconnect(): void;
    /** `@iobroker/ws` only: close for good - its `disconnect()` reconnects by itself */
    destroy?(): void;
}

// The socket library is loaded at runtime from the web adapter
// (<script src="/socket.io/socket.io.js"> in index.html) instead of being
// bundled. web serves the matching library for its configured mode — classic
// socket.io v2 or @iobroker/ws ("pure web sockets") — and BOTH expose
// globalThis.io.connect(url). Bundling socket.io-client breaks against
// pure-ws servers ('No sid found'); calling io.connect without path/transport
// options lets each library use its own correct defaults.
interface IoBrokerSocketFactory {
    connect(url: string, opts?: Record<string, unknown>): IoBrokerSocket;
}

function getIo(): IoBrokerSocketFactory | null {
    const lib = (globalThis as unknown as { io?: IoBrokerSocketFactory }).io;
    return lib && typeof lib.connect === 'function' ? lib : null;
}

let ioRetryTimer: ReturnType<typeof setTimeout> | null = null;
let ioLoadWarned = false;

/** A single line emitted by the iobroker log stream. The frontend never
 *  receives the raw `log` socket event (anonymous web users have no
 *  permission for `requireLog`); entries arrive via the aura backend
 *  `getRecentLogs` RPC, which adds the monotonically increasing `seq`. */
export interface LogEntry {
    severity: 'silly' | 'debug' | 'info' | 'warn' | 'error';
    ts: number; // unix ms
    message: string;
    from: string; // e.g. 'host.iobroker', 'shelly.0', 'admin.0'
    seq?: number;
}

/** Always-on traffic counters for the on-device report (#636).
 *
 * The report's WebSocket wrapper only counts when `?diag=1` was in the URL
 * before the socket opened — and both device reports so far were taken by
 * appending the flag to a page that was already running, so every socket number
 * in them was a zero that meant nothing. These three cost one increment per
 * event, need no wrapper, and are therefore true whenever the report is opened.
 * A state-change storm and a reconnect loop are the two explanations a redraw
 * loop most often has, and neither could be ruled out without them. */
const traffic = { stateChanges: 0, connects: 0, disconnects: 0 };

/** Gets the new state and its ID - for a pattern subscription the ID of the state that changed */
export type StateChangeHandler = (state: ioBrokerState, id: string) => void;

// Module-level singleton
let socket: IoBrokerSocket | null = null;
// By state ID or by pattern (`hm-rpc.0.*.STATE`) - the server is subscribed to each key once.
const subscribers = new Map<string, Set<StateChangeHandler>>();
// The keys of `subscribers` that are patterns, with their regex. Empty on almost
// every dashboard, so a state change costs no more than the exact lookup then.
const statePatterns = new Map<string, RegExp>();
// Object subscriptions (subscribeObjectDirect): per object ID, renewed on every reconnect.
const objectSubscribers = new Map<string, Set<ObjectChangeHandler>>();
// The keys of objectSubscribers that are patterns, with their regex.
const objectPatterns = new Map<string, RegExp>();
const objectCache = new Map<string, ioBrokerObject | null>();
const connectionListeners = new Set<(connected: boolean) => void>();

// When the connection went away — null while connected. Kept at module level so
// every consumer of useConnectionLost() agrees on the same moment, even one that
// mounts in the middle of an outage. Starts set: until the first connect nothing
// on screen is live either.
let disconnectedSince: number | null = Date.now();
const offlineListeners = new Set<() => void>();

function notifyConnection(connected: boolean): void {
    const was = disconnectedSince;
    if (connected) disconnectedSince = null;
    else if (disconnectedSince === null) disconnectedSince = Date.now();
    connectionListeners.forEach((fn) => fn(connected));
    if (was !== disconnectedSince) offlineListeners.forEach((fn) => fn());
}

/** Epoch ms the socket went offline, null while connected. */
export function getDisconnectedSince(): number | null {
    return disconnectedSince;
}

export function onDisconnectedSinceChange(fn: () => void): () => void {
    offlineListeners.add(fn);
    return () => {
        offlineListeners.delete(fn);
    };
}

// ── Refresh state ───────────────────────────────────────────────────────────
// True from the moment we suspect the values on screen may be outdated (wake-up
// probe, reconnect) until every cached datapoint has been read again. The socket
// can report `connected` the whole time — a tab coming back from the background
// shows the old values for a second or more, and nothing told the user so.
// The connection indicator shows a spinner while this is set.
let refreshing = false;
let refreshGen = 0;
let refreshFailsafe: ReturnType<typeof setTimeout> | null = null;
const refreshListeners = new Set<(refreshing: boolean) => void>();
/** Never spin longer than this — a lost reply must not leave the spinner up for good. */
const REFRESH_FAILSAFE_MS = 15_000;

function setRefreshing(on: boolean): void {
    if (refreshFailsafe) {
        clearTimeout(refreshFailsafe);
        refreshFailsafe = null;
    }
    if (on) refreshFailsafe = globalThis.setTimeout(() => setRefreshing(false), REFRESH_FAILSAFE_MS);
    if (refreshing === on) return;
    refreshing = on;
    refreshListeners.forEach((fn) => fn(on));
}

/** True while the values on screen are being re-read after a wake-up or reconnect. */
export function isRefreshing(): boolean {
    return refreshing;
}

export function onRefreshingChange(fn: (refreshing: boolean) => void): () => void {
    refreshListeners.add(fn);
    return () => {
        refreshListeners.delete(fn);
    };
}

/** React binding for {@link isRefreshing}. */
export function useRefreshing(): boolean {
    const [value, setValue] = useState(refreshing);
    useEffect(() => {
        setValue(refreshing);
        return onRefreshingChange(setValue);
    }, []);
    return value;
}

// Perf: time from (re)connect to the first live stateChange — a proxy for how
// quickly the dashboard receives usable data. Reported once per connection.
let connectPerfMark = 0;
let firstStateReported = false;

// Last-known-good state for every ID that was ever fetched or received.
// Allows useDatapoint to initialize synchronously (no null-flash on mount).
const stateCache = new Map<string, ioBrokerState>();

export function getStateFromCache(id: string): ioBrokerState | null {
    return stateCache.get(id) ?? null;
}

// IDs with at least one live subscription right now, i.e. the ones whose cache
// entry is actually being kept current by inbound stateChange events.
//
// The cache alone says nothing about freshness: an entry survives after its last
// subscriber goes away, and from that moment on it silently rots, because a
// `stateChange` only arrives for IDs we are subscribed to. That is what made a
// popup show stale values — it subscribes on open and unsubscribes on close, so
// a datapoint that changed while the popup was closed kept its old cached value,
// and the mount-time `getState` was skipped precisely because the cache had an
// entry. Reopening showed the value from the previous open. (issue #528)
//
// Subscribing alone does not make an old entry current: an ID gets in here with the
// first value confirmed SINCE it was subscribed. Otherwise the first consumer to
// subscribe vouched for a value it was still re-reading itself, and every consumer
// after it kept showing that old value until the next stateChange.
const maintained = new Set<string>();

// When each cache entry was last confirmed against the server. Lets a value that
// was fetched moments ago (the load-time prefetch, whose whole point is to batch
// those round-trips) count as fresh even before anything subscribes to it, while
// an entry nobody has maintained since then goes stale on its own.
//
// Kept deliberately short: this window is the one place a missed change can still
// slip through (value confirmed at T, changed at T+1s with nobody subscribed,
// consumer mounts at T+2s and trusts the cache). It only has to span
// prefetch → first mount, which is well under a second in practice.
const verifiedAt = new Map<string, number>();
const FRESH_TTL_MS = 3000;

// What the subscribers of an ID held when a revalidation pass began, until they are told
// something newer. The pass compares with this instead of the cache: a consumer that
// re-reads the ID first has already updated the cache, but told nobody else.
const heldBySubscribers = new Map<string, ioBrokerState | undefined>();

/** Record an authoritative value: from a fetch, or pushed live by the server. */
function cacheState(id: string, state: ioBrokerState): void {
    stateCache.set(id, state);
    verifiedAt.set(id, Date.now());
    if (subscribers.has(id)) maintained.add(id);
}

/** Hand a state to the subscribers of its ID and of every pattern that matches it. */
function notifyState(id: string, state: ioBrokerState): void {
    heldBySubscribers.delete(id);
    subscribers.get(id)?.forEach((fn) => fn(state, id));
    if (statePatterns.size === 0) return;
    for (const [pattern, regex] of statePatterns) {
        if (regex.test(id)) subscribers.get(pattern)?.forEach((fn) => fn(state, id));
    }
}

/** True when the cached value for `id` can be trusted without a round-trip: either it
 *  was confirmed under a live subscription that keeps it current, or within FRESH_TTL_MS.
 *  A stale cached value is still worth rendering immediately (no null-flash), but has
 *  to be re-fetched to confirm. */
export function isStateFresh(id: string): boolean {
    if (!stateCache.has(id)) return false;
    if (maintained.has(id)) return true;
    const at = verifiedAt.get(id);
    return at !== undefined && Date.now() - at < FRESH_TTL_MS;
}

/** DEV-only: push a fabricated state into the cache and notify live subscribers,
 *  exactly like an inbound `stateChange` — but without any socket round-trip or
 *  write to ioBroker. Used by the screenshot harness to render widgets against
 *  controlled, side-effect-free values. Not wired up in production builds. */
export function __devInjectState(id: string, state: ioBrokerState): void {
    cacheState(id, state);
    // The harness IS the authority for injected IDs — mark them permanently fresh so
    // no consumer re-fetches them and overwrites the fabricated value with the real
    // one mid-screenshot.
    maintained.add(id);
    notifyState(id, state);
}

/** DEV-only: play a connection drop for the screenshot harness — every consumer
 *  sees `connected = false` and tears its subscription down, the socket itself
 *  stays up. Pair with __devSimulateReconnect. */
export function __devSimulateDisconnect(): void {
    maintained.clear();
    notifyConnection(false);
}

/** DEV-only: the matching reconnect. `states` is what the reconnect's revalidation
 *  pass fetched — it lands in the cache BEFORE the consumers re-subscribe, which is
 *  how it reaches nobody live (#900). */
export function __devSimulateReconnect(states: Record<string, ioBrokerState>): void {
    for (const [id, state] of Object.entries(states)) {
        cacheState(id, state);
        notifyState(id, state);
    }
    notifyConnection(true);
}

// DEV-only stubs for the screenshot harness. When set, the matching Direct*
// functions short-circuit with fabricated data instead of a socket round-trip —
// so history charts, adapter/script/log lists etc. render offline & side-effect
// free. Returning `undefined` from the sendTo stub means "not handled, fall
// through to the real socket". Not wired up in production builds.
// `step`/`aggregate` are handed over as requested, so a stub can emulate what the
// adapter would do with them — average smearing a spike, `minmax` keeping it.
/** The query a history stub is asked to answer. */
export interface DevHistoryQuery {
    start: number;
    end: number;
    count?: number;
    step?: number;
    aggregate?: HistoryAggregate;
    returnNewestEntries?: boolean;
    removeBorderValues?: boolean;
}
// A promise plays an adapter that answers late (#1013).
let devHistoryGen: ((id: string, opts: DevHistoryQuery) => HistoryEntry[] | Promise<HistoryEntry[]>) | null = null;
let devObjectView: ((type: string, startkey: string, endkey: string) => ObjectViewResult | undefined) | null = null;
let devSendTo: ((target: string, command: string, payload: unknown) => unknown) | null = null;
// Stands in for what the server would answer to `getState`. Lets a test model a
// datapoint that changed while the frontend held no subscription — the situation
// the cache-freshness logic exists for, and which is otherwise unreachable
// without writing to a real ioBroker instance.
let devGetState: ((id: string) => ioBrokerState | null | undefined) | null = null;

export function __devSetHistoryGen(fn: typeof devHistoryGen): void {
    devHistoryGen = fn;
}
/** True while the harness fabricates history — it answers without a connection. */
export function isHistoryStubbed(): boolean {
    return !!devHistoryGen;
}
export function __devSetObjectView(fn: typeof devObjectView): void {
    devObjectView = fn;
}
export function __devSetSendTo(fn: typeof devSendTo): void {
    devSendTo = fn;
}
export function __devSetGetState(fn: typeof devGetState): void {
    devGetState = fn;
}

// ── Value reads in flight (#882) ───────────────────────────────────────────────
// A bulk object read (the whole object DB is tens of MB on a large install) sent
// together with the first getState round-trips makes the values queue behind it —
// on a mobile link for many seconds. Bulk readers on the display side therefore
// wait for whenStateReadsIdle() before they ask.
let stateReadsInFlight = 0;
// getStateChecked reads still waiting for their answer, by id (see there).
const checkedReads = new Map<string, Promise<{ ok: boolean; state: ioBrokerState | null }>>();
let stateReadsSettledAt = 0;
const stateReadIdleWaiters = new Set<() => void>();

function stateReadStarted(): void {
    stateReadsInFlight++;
}

function stateReadDone(): void {
    stateReadsInFlight = Math.max(0, stateReadsInFlight - 1);
    if (stateReadsInFlight === 0) {
        stateReadsSettledAt = Date.now();
        stateReadIdleWaiters.forEach((fn) => fn());
    }
}

/**
 * Resolves once no getState is in flight and none has started for `quietMs` —
 * widgets mount in waves, so one empty moment is not the end of the first values.
 * Gives up after `maxWaitMs`, so a datapoint that never answers cannot block a
 * bulk reader for good.
 */
export function whenStateReadsIdle(quietMs = 300, maxWaitMs = 5000): Promise<void> {
    return new Promise((resolve) => {
        const started = Date.now();
        let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
        // eslint-disable-next-line prefer-const -- assigned below, finish needs it first
        let check: () => void;
        const finish = () => {
            stateReadIdleWaiters.delete(check);
            if (timer !== undefined) globalThis.clearTimeout(timer);
            resolve();
        };
        check = () => {
            if (timer !== undefined) globalThis.clearTimeout(timer);
            const left = maxWaitMs - (Date.now() - started);
            if (left <= 0) return finish();
            if (stateReadsInFlight > 0) {
                timer = globalThis.setTimeout(finish, left);
                return;
            }
            const quietFor = Date.now() - stateReadsSettledAt;
            if (quietFor >= quietMs) return finish();
            timer = globalThis.setTimeout(check, Math.min(quietMs - quietFor, left));
        };
        stateReadIdleWaiters.add(check);
        // First look one frame later: the widgets of the first paint send their reads
        // from effects that run after the caller's effect may already have asked.
        globalThis.setTimeout(check, 50);
    });
}

// DEV-only write log. Records what a control actually sent (id + value) so a
// Playwright test can assert the converted raw value — e.g. that a slat slider
// at 40 % writes 0.4 on a 0…1 datapoint — instead of inferring it from the DOM.
// Off (null) unless a test arms it; the write itself is untouched either way.
export interface DevWrite {
    id: string;
    val: boolean | number | string;
}
let devWriteLog: DevWrite[] | null = null;
export function __devSetWriteLog(on: boolean): void {
    devWriteLog = on ? [] : null;
}
export function __devWrites(): DevWrite[] {
    return devWriteLog ? [...devWriteLog] : [];
}
function noteWrite(id: string, val: boolean | number | string): void {
    devWriteLog?.push({ id, val });
}

// DEV-only: record writes instead of sending them. A harness test that clicks a
// control otherwise writes onto whatever ioBroker the dev server proxies —
// including datapoints the test invented, which the states database happily
// keeps. The local echo still runs, so the widget behaves as it would live.
let devBlockWrites = false;
export function __devSetBlockWrites(on: boolean): void {
    devBlockWrites = on;
}
/** True while a harness test keeps writes off the socket (object writes included). */
export function devWritesBlocked(): boolean {
    return devBlockWrites;
}

// Optimistic writes: when enabled, setState reflects the written value locally
// (cache + subscribers) immediately, instead of waiting for ioBroker to echo a
// stateChange back. Synced from the frontend setting via setOptimisticEcho().
// Some datapoints (e.g. plain 0_userdata variables with no adapter to ack them)
// never push an ack:false write back, leaving the UI stale until reload.
let optimisticEcho = true;
export function setOptimisticEcho(enabled: boolean): void {
    optimisticEcho = enabled;
}

// ioBroker rejects ID patterns with forbidden characters ("Invalid pattern on
// subscribe"). Filter them out client-side so a stale URL accidentally stored
// in a DP-field can never crash the socket. The allowed set mirrors
export { isValidStateId } from '../utils/stateId';

/** Fetch multiple state IDs in parallel and warm the cache. Returns when all have resolved (or 4 s timeout). */
export function prefetchStates(ids: string[], onProgress?: (loaded: number, total: number) => void): Promise<void> {
    return readStates(
        ids.filter((id) => !stateCache.has(id)),
        onProgress,
    );
}

/** Like prefetchStates, but also reads again what is cached and nobody kept current. */
export function confirmStates(ids: string[]): Promise<void> {
    return readStates(ids.filter((id) => !isStateFresh(id)));
}

function readStates(ids: string[], onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) return Promise.resolve();
    let loaded = 0;
    const total = unique.length;
    const fetches = unique.map(
        (id) =>
            new Promise<void>((resolve) => {
                // Route through the dev stub as well, so the harness controls every
                // getState path. Otherwise the prefetch reaches the real socket for a
                // fictional demo ID and caches whatever it answers.
                if (devGetState) {
                    const handled = devGetState(id);
                    if (handled !== undefined) {
                        if (handled) cacheState(id, handled);
                        onProgress?.(++loaded, total);
                        resolve();
                        return;
                    }
                }
                stateReadStarted();
                getSocket().emit('getState', id, (_err: unknown, state: ioBrokerState | null) => {
                    if (state) cacheState(id, state);
                    stateReadDone();
                    onProgress?.(++loaded, total);
                    resolve();
                });
            }),
    );
    const timeout = new Promise<void>((resolve) => globalThis.setTimeout(resolve, 4000));
    return Promise.race([Promise.all(fetches).then(() => undefined), timeout]);
}

// Determine initial socket URL:
// - Dev: Vite dev server proxies /socket.io → configured ioBroker (no CORS), use same origin
// - Prod: injected by aura server as window.__AURA_SOCKET_URL__, or persisted in localStorage
// - Behind the web adapter extension (`<web-port>/aura/`): the page's own origin IS the
//   web adapter, so its socket is used directly — the same one every other visu uses,
//   and the only one that is reachable through the cloud / the Visu App.
function getInitialUrl(): string {
    if (import.meta.env.DEV) return window.location.origin;
    if (BEHIND_WEB_EXTENSION) return window.location.origin;
    // Injected by the aura HTTP server into index.html — points to iobroker.web socket port
    const injected = (window as unknown as Record<string, unknown>)['__AURA_SOCKET_URL__'];
    if (injected && typeof injected === 'string') return injected;
    try {
        const stored = localStorage.getItem('aura-connection');
        if (stored) {
            const parsed = JSON.parse(stored) as { state?: { ioBrokerUrl?: string } };
            const storedUrl = parsed.state?.ioBrokerUrl;
            if (storedUrl) {
                try {
                    const u = new URL(storedUrl);
                    if (window.location.protocol === 'https:' && u.protocol === 'http:') {
                        return window.location.origin;
                    }
                    return u.origin;
                } catch {
                    return storedUrl;
                }
            }
        }
    } catch {
        /* ignore */
    }
    return window.location.origin;
}

let currentUrl = getInitialUrl();

/**
 * States whose owner re-reads them itself after a reconnect — the config states
 * (useConfigSync): config.dashboard can be megabytes, and the reconnect pass would
 * download it next to the config load (#882).
 */
const ownRevalidation = new Set<string>();
export function revalidateItself(id: string): void {
    ownRevalidation.add(id);
}

/**
 * Re-fetch every state we have ever cached and push the fresh value into the
 * cache + any live subscribers.
 *
 * Why the *cache* and not just the current subscriptions: a `disconnect` flips
 * `connected` to false, which tears down every useDatapoint effect, which
 * unsubscribes — so by the time we reconnect, `subscribers` is empty and a pass
 * over it would be a no-op. React then re-mounts the effects, but they skip
 * their `getState` round-trip whenever `stateCache` already holds a value
 * (that's the no-null-flash optimisation) — so any datapoint that changed while
 * we were offline stays visibly stale until it happens to change again. Only a
 * full page reload cleared it, because the cache is module state. (issue #528)
 *
 * Emitted in chunks so a dashboard with hundreds of datapoints doesn't fire one
 * giant burst at a socket that has just come up.
 */
function revalidateStates(s: IoBrokerSocket): void {
    // A pattern has no value of its own; the states it delivered are in the cache.
    const ids = [...new Set([...subscribers.keys(), ...stateCache.keys()])].filter(
        (id) => isValidStateId(id) && !ownRevalidation.has(id) && !isIdPattern(id),
    );
    // A pass for a newer socket supersedes this one; its answers end the refresh.
    const gen = ++refreshGen;
    if (ids.length === 0) {
        setRefreshing(false);
        return;
    }
    setRefreshing(true);
    for (const id of ids) {
        if (subscribers.has(id) && !heldBySubscribers.has(id)) heldBySubscribers.set(id, stateCache.get(id));
    }
    let pending = ids.length;
    const settle = (): void => {
        if (--pending === 0 && gen === refreshGen) setRefreshing(false);
    };
    const CHUNK = 50;
    const emitChunk = (from: number): void => {
        // A socket swapped out mid-pass (reconnect / bounce) makes the rest of
        // the chunks meaningless — the new socket runs its own pass.
        if (socket !== s) return;
        for (const id of ids.slice(from, from + CHUNK)) {
            s.emit('getState', id, (_err: unknown, state: unknown) => {
                settle();
                if (!state) return;
                const next = state as ioBrokerState;
                const prev = heldBySubscribers.has(id) ? heldBySubscribers.get(id) : stateCache.get(id);
                heldBySubscribers.delete(id);
                cacheState(id, next);
                // Only wake subscribers on an actual change — a reconnect on a
                // large dashboard would otherwise re-render every widget.
                if (prev && prev.val === next.val && prev.ts === next.ts && prev.ack === next.ack) return;
                notifyState(id, next);
            });
        }
        if (from + CHUNK < ids.length) globalThis.setTimeout(() => emitChunk(from + CHUNK), 25);
    };
    emitChunk(0);
}

// ── Wake-up liveness check ────────────────────────────────────────────────────
// A tab parked in the background for hours (Edge "sleeping tabs", OS suspend)
// comes back with a socket that may be dead in one of two ways: the library
// noticed and is reconnecting (handled by handleConnected), or the TCP leg to
// the aura WS proxy is still open while the upstream to the web adapter is gone
// — a zombie that reports `connected` and never delivers another stateChange.
// Probe it on wake-up: no answer in time means bounce, an answer means we are
// live and only need fresh values.
let livenessProbeAt = 0;
/** When the current socket last (re)connected - the probe leaves a fresh connection alone. */
let lastConnectAt = 0;
const PROBE_GRACE_MS = 60 * 1000;
/** A zombie never answers; a busy ioBroker answers late - give it that time before bouncing. */
const PROBE_TIMEOUT_MS = 15 * 1000;
/**
 * After a long absence a dead socket is the likely case, not a busy ioBroker: iOS
 * cuts the WebSocket of a home-screen app moments after it goes to the background,
 * while socket.io keeps reporting `connected`. Waiting the full 15 s there left the
 * phone on old or empty values for up to 20 s after opening Aura (#1039). A live
 * socket answers a single getState in milliseconds - also over a VPN - so a short
 * wait is enough; every second of it is a second of refresh bar on each wake-up.
 */
const WAKE_PROBE_TIMEOUT_MS = 1500;
/** Hidden at least this long counts as a wake-up. */
const LONG_ABSENCE_MS = 2 * 60 * 1000;
let lastProbeWasWake = false;
/** The next socket comes from a wake-up bounce: no web restart to spread the first request against. */
let skipWarmUpSpread = false;

function checkConnectionAlive(opts?: { ignoreVisibility?: boolean; wake?: boolean }): void {
    // Hidden tabs are normally left alone — but a detected freeze/long gap wants
    // the probe regardless, since that is exactly when the socket went stale.
    if (!opts?.ignoreVisibility && typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const wake = opts?.wake === true;
    const now = Date.now();
    // Several signals arrive together on wake-up (visibilitychange, focus, resume,
    // pageshow): one probe is enough - unless a wake signal follows a plain one.
    if (now - livenessProbeAt < 5000 && (lastProbeWasWake || !wake)) return;
    livenessProbeAt = now;
    lastProbeWasWake = wake;

    const s = socket;
    if (!s) return; // nothing mounted yet — getSocket() will connect on demand
    // From here on the values on screen are unconfirmed until the probe answers
    // and revalidateStates() has read them again (or a reconnect does so).
    setRefreshing(true);
    if (!s.connected) {
        bounceSocket();
        return;
    }

    // Just (re)connected: the library saw the server a moment ago, and a slow answer
    // now means a busy ioBroker (reconnecting clients after a web restart), not a zombie.
    // Bouncing then only adds one more connection that sends all its requests again.
    if (now - lastConnectAt < PROBE_GRACE_MS) return;

    let answered = false;
    const probeId = [...subscribers.keys()].find((id) => !isIdPattern(id)) ?? 'system.config';
    s.emit('getState', probeId, () => {
        answered = true;
        if (socket === s) revalidateStates(s);
    });
    globalThis.setTimeout(
        () => {
            // Still the same socket, still "connected", but no reply: zombie.
            if (!answered && socket === s) {
                // Only this device lost its socket - the server did not restart, so
                // the new one needs no random delay before its first request.
                skipWarmUpSpread = wake;
                bounceSocket();
            }
        },
        wake ? WAKE_PROBE_TIMEOUT_MS : PROBE_TIMEOUT_MS,
    );
}

// ── Tab-suspend detection ─────────────────────────────────────────────────────
// Edge's "put tabs to sleep" (and Chrome's tab freezing) suspend a background
// tab through the Page Lifecycle API: the document goes `frozen` and emits
// `resume` when it wakes. That event is the only *unambiguous* signal that the
// BROWSER suspended us — a plain long gap between timer ticks would equally fit
// a laptop that was asleep, which no browser setting can change. So the `resume`
// event drives the user-facing hint, while the coarse gap check below only
// triggers a data refresh.
let tabWasSuspended = false;
const suspendListeners = new Set<(suspended: boolean) => void>();

/** True once the browser has frozen and resumed this tab at least once. */
export function wasTabSuspended(): boolean {
    return tabWasSuspended;
}

export function onTabSuspended(fn: (suspended: boolean) => void): () => void {
    suspendListeners.add(fn);
    return () => {
        suspendListeners.delete(fn);
    };
}

/** True for Chromium browsers, whose sleeping-tab setting the hint can point at. */
export function isChromiumBrowser(): boolean {
    const brands = (navigator as { userAgentData?: { brands?: Array<{ brand: string }> } }).userAgentData?.brands;
    if (brands?.length) return brands.some((b) => /Chromium/i.test(b.brand));
    return /Chrome|Edg\//.test(navigator.userAgent);
}

/** 'edge' | 'chrome' | null — decides which settings path the hint names. */
export function chromiumFlavour(): 'edge' | 'chrome' | null {
    if (!isChromiumBrowser()) return null;
    return /Edg\//.test(navigator.userAgent) ? 'edge' : 'chrome';
}

if (typeof document !== 'undefined') {
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') {
            hiddenAt = Date.now();
            return;
        }
        const away = hiddenAt ? Date.now() - hiddenAt : 0;
        hiddenAt = 0;
        checkConnectionAlive({ wake: away >= LONG_ABSENCE_MS });
    });
    // Back from the back/forward cache (iOS restores a home-screen app this way too).
    window.addEventListener('pageshow', (e) => {
        if (e.persisted) checkConnectionAlive({ ignoreVisibility: true, wake: true });
    });
    // A network that comes back is a new one for the socket: the old leg is gone.
    window.addEventListener('online', () => checkConnectionAlive({ ignoreVisibility: true, wake: true }));
    // A window that only lost the focus (another app, DevTools, an iframe) kept its
    // socket and its stateChanges - nothing to catch up. Probing on every focus
    // re-read every cached datapoint (thousands in the admin) just as the click that
    // focused the window started a drag in the editor, which made it stutter. Only a
    // longer absence is worth a probe; sleep and tab freezing have their own triggers.
    const FOCUS_PROBE_AFTER_MS = 60_000;
    let blurredAt = 0;
    // The focusing click may be the start of a drag (focus fires before its
    // mousedown): ask once the button is up again, not in the middle of the move.
    let pointersDown = 0;
    window.addEventListener('blur', () => {
        blurredAt = Date.now();
        // A button released outside the window never sends its pointerup here.
        pointersDown = 0;
    });
    window.addEventListener('pointerdown', () => pointersDown++, true);
    const pointerUp = () => {
        pointersDown = Math.max(0, pointersDown - 1);
    };
    window.addEventListener('pointerup', pointerUp, true);
    window.addEventListener('pointercancel', pointerUp, true);
    const probeWhenIdle = () => {
        if (pointersDown > 0) {
            window.addEventListener('pointerup', () => globalThis.setTimeout(probeWhenIdle, 300), { once: true });
            return;
        }
        checkConnectionAlive();
    };
    window.addEventListener('focus', () => {
        const away = blurredAt ? Date.now() - blurredAt : Infinity;
        if (away >= FOCUS_PROBE_AFTER_MS) globalThis.setTimeout(probeWhenIdle, 50);
    });

    // Page Lifecycle API — not in the TS DOM lib, hence the string event names.
    document.addEventListener('resume', () => {
        if (!tabWasSuspended) {
            tabWasSuspended = true;
            suspendListeners.forEach((fn) => fn(true));
        }
        console.warn('[Aura] the browser suspended this tab (sleeping tabs / tab freezing) — refreshing datapoints');
        checkConnectionAlive({ ignoreVisibility: true, wake: true });
    });

    // Coarse fallback: a wall-clock gap far beyond the worst-case background
    // throttling (browsers clamp hidden-tab timers to ~1/min, never minutes)
    // means we were frozen or the device slept. Ambiguous, so it only refreshes
    // data — it never raises the hint.
    const HEARTBEAT_MS = 30000;
    const GAP_THRESHOLD_MS = 5 * 60 * 1000;
    let lastBeat = Date.now();
    globalThis.setInterval(() => {
        const now = Date.now();
        const gap = now - lastBeat;
        lastBeat = now;
        if (gap > GAP_THRESHOLD_MS) checkConnectionAlive({ ignoreVisibility: true, wake: true });
    }, HEARTBEAT_MS);
}

/** Events socket.io-client v2 emits locally on the socket itself - never sent to the server. */
const LOCAL_SOCKET_EVENTS = new Set([
    'connect',
    'connect_error',
    'connect_timeout',
    'connecting',
    'disconnect',
    'error',
    'reconnect',
    'reconnect_attempt',
    'reconnect_failed',
    'reconnect_error',
    'reconnecting',
    'ping',
    'pong',
]);

function createSocket(url: string): IoBrokerSocket {
    const io = getIo();
    if (!io) {
        if (!ioLoadWarned) {
            ioLoadWarned = true;
            console.error(
                '[useIoBroker] socket library not loaded (/socket.io/socket.io.js) — ' +
                    'is the ioBroker web/socketio adapter reachable? Showing offline and retrying…',
            );
        }
        notifyConnection(false);
        scheduleIoRetry();
        return makeStubSocket();
    }
    ioLoadWarned = false;
    // transports: websocket first, polling as fallback. The classic socket.io
    // client defaults to polling-first, which fails when the web adapter has
    // "Force web sockets" enabled (server rejects the polling handshake) — so we
    // must offer websocket first. @iobroker/ws ("pure web sockets") ignores this
    // option and uses its own pure-WS connect. We deliberately do NOT pass
    // `path` (socket.io's default /socket.io is already correct, and @iobroker/ws
    // would mishandle it — it connects at the root).
    const s = io.connect(url, { transports: ['websocket', 'polling'] });
    // A page loaded within web's cache window may hold the library of the old mode.
    watchSocketLibWhileOffline();

    // One request first, the rest after its answer - on every (re)connect. js-controller
    // checks the user's rights for each request and keeps users and groups in a cache;
    // while that cache is empty (web was restarted, e.g. by an Aura update) EVERY request
    // reads all users and groups on its own - with the jsonl DB each read walks all
    // objects. A dashboard reconnecting with hundreds of requests at once made 1,500 such
    // reads and blocked a large installation for minutes. The first answer means the
    // cache is filled, so the others only hit it. Requests made while offline wait here
    // too instead of in socket.io's buffer, so they come after the first one as well.
    const rawEmit = s.emit.bind(s) as (event: string, ...args: unknown[]) => unknown;
    let gate: Promise<void> | null = null;
    let openGate: (() => void) | null = null;
    const closeGate = (): void => {
        if (gate) return;
        gate = new Promise<void>((resolve) => (openGate = resolve));
    };
    const releaseGate = (): void => {
        const open = openGate;
        gate = null;
        openGate = null;
        open?.();
    };
    closeGate();
    (s as { emit: (event: string, ...args: unknown[]) => unknown }).emit = (event, ...args) => {
        // Classic socket.io v2 fires its own lifecycle events (`connect`, `disconnect`, …)
        // through this same `emit`. Holding those back would hold back the very `connect`
        // that sends the first request - the page stayed offline on every web instance
        // without "pure web sockets".
        if (!gate || LOCAL_SOCKET_EVENTS.has(event)) return rawEmit(event, ...args);
        void gate.then(() => rawEmit(event, ...args));
        return s;
    };
    // Taken when the socket is created: a wake-up bounce creates exactly this one.
    let wakeBounceConnect = skipWarmUpSpread;
    skipWarmUpSpread = false;
    const warmUp = (reconnect: boolean): void => {
        const spreadFirstRequest = !wakeBounceConnect;
        wakeBounceConnect = false;
        // Wait for the answer, however slow - only a lost one must not hold back forever.
        globalThis.setTimeout(releaseGate, 120000);
        const ask = (): void => {
            if (s.connected) rawEmit('getObject', 'system.config', () => releaseGate());
        };
        // After a web restart every device reconnects in the same second: spread their
        // first requests, so one of them fills the cache before the next one asks. Two
        // overlapping reads of users and groups are enough for js-controller 7 to empty
        // the cache again and again (ioBroker.js-controller#3648).
        // A socket that reconnects after a web restart is the case to spread; the first
        // connect of a wake-up bounce is one device alone (later reconnects spread again).
        if (reconnect && spreadFirstRequest) globalThis.setTimeout(ask, Math.random() * 2000);
        else ask();
    };

    // A re-established connection is signalled differently depending on the
    // runtime socket library: the bundled classic socket.io-client re-fires
    // 'connect', whereas @iobroker/ws ("pure web sockets") fires 'reconnect'.
    // Register the same recovery for BOTH events and dedupe with this flag so
    // it runs once per (re)connection. Without the 'reconnect' branch the
    // connection indicator stayed "offline" and subscriptions were never
    // re-established after the first drop on a pure-ws server, until a full
    // page reload created a fresh socket.
    let connectionActive = false;
    const handleConnected = (reconnected: boolean): void => {
        // A socket that was replaced (bounceSocket) must not come back to life.
        if (socket !== s) {
            if (typeof s.destroy === 'function') s.destroy();
            else s.disconnect();
            return;
        }
        if (connectionActive) return;
        connectionActive = true;
        lastConnectAt = Date.now();
        warmUp(traffic.connects > 0);
        traffic.connects++;
        connectPerfMark = typeof performance !== 'undefined' ? performance.now() : 0;
        firstStateReported = false;
        console.log(
            `%c Aura %c v${appVersion} %c ${reconnected ? 'reconnected' : 'connected'} %c ${url} `,
            'background:#6366f1;color:#fff;font-weight:bold;border-radius:3px 0 0 3px;padding:2px 6px;',
            'background:#1e293b;color:#cbd5e1;padding:2px 6px;',
            'background:#10b981;color:#fff;font-weight:bold;padding:2px 6px;',
            'background:#0f172a;color:#94a3b8;border-radius:0 3px 3px 0;padding:2px 6px;',
        );
        notifyConnection(true);
        // Re-subscribe and fetch current state for all active subscriptions.
        // Drop any stale entries with invalid ID pattern (would crash backend with "Invalid pattern on subscribe").
        Array.from(subscribers.keys()).forEach((id) => {
            if (!isValidStateId(id)) {
                if (import.meta.env.DEV)
                    console.warn('[useIoBroker] dropping stale invalid subscription on reconnect:', id);
                subscribers.delete(id);
            }
        });
        subscribers.forEach((_callbacks, id) => s.emit('subscribe', id));
        revalidateStates(s);
        // Objects: subscribe again and hand out the current object - it may have changed while offline.
        // A pattern names no object to read: its subscribers hear of the next change.
        objectSubscribers.forEach((_callbacks, id) => {
            s.emit('subscribeObjects', id);
            if (objectPatterns.has(id)) return;
            void getObjectDirect(id, { skipCache: true }).then((obj) => deliverObject(id, obj, id));
        });
        // Names that could not be read before (a reply in the middle of the drop) ask again.
        retryMissingObjects();
    };

    s.on('connect', () => handleConnected(false));
    s.on('reconnect', () => handleConnected(true));
    s.on('disconnect', () => {
        connectionActive = false;
        closeGate();
        traffic.disconnects++;
        // Nothing is being kept current while we are offline, so every cached value
        // now needs confirming — even for subscriptions that outlive the drop (the
        // non-hook `subscribeStateDirect` consumers, which don't watch `connected`).
        maintained.clear();
        // Reads lost with the socket never answer — don't let them hold back bulk readers.
        stateReadsInFlight = 0;
        // …and a config read must ask again after the reconnect, not wait forever.
        checkedReads.clear();
        // …and object reads the same: whoever waits on one would wait for good (#1088).
        abandonObjectReads();
        console.log(
            '%c Aura %c disconnected ',
            'background:#6366f1;color:#fff;font-weight:bold;border-radius:3px 0 0 3px;padding:2px 6px;',
            'background:#ef4444;color:#fff;font-weight:bold;border-radius:0 3px 3px 0;padding:2px 6px;',
        );
        notifyConnection(false);
        if (socket === s) watchSocketLibWhileOffline();
    });
    s.on('objectChange', (...args: unknown[]) => {
        const id = args[0] as string;
        const obj = (args[1] as ioBrokerObject | null | undefined) ?? null;
        // Keep the session cache current for every reader, subscribed or not
        if (objectCache.has(id)) objectCache.set(id, obj);
        deliverObject(id, obj, id);
        objectPatterns.forEach((regex, pattern) => {
            if (regex.test(id)) deliverObject(pattern, obj, id);
        });
    });
    s.on('stateChange', (...args: unknown[]) => {
        const id = args[0] as string;
        const state = args[1] as ioBrokerState;
        traffic.stateChanges++;
        if (state) cacheState(id, state);
        notifyState(id, state);
        // Perf: first live data after connect. Reported inline (rather than via
        // perfMetrics) to avoid an import cycle back into this module.
        if (!firstStateReported && connectPerfMark > 0 && typeof performance !== 'undefined') {
            firstStateReported = true;
            const shot = typeof window !== 'undefined' && Boolean((window as { __auraShot?: unknown }).__auraShot);
            if (!shot) {
                const dt = performance.now() - connectPerfMark;
                if (dt >= 0) {
                    void sendToDirect(NS, 'perfLog', {
                        metric: 'socketToFirstState',
                        value: Math.round(dt),
                        ts: Date.now(),
                    });
                }
            }
        }
    });

    return s;
}

export function getSocket(): IoBrokerSocket {
    if (!socket) socket = createSocket(currentUrl);
    return socket;
}

/** Live socket state for the on-device report (#636).
 *
 * "0 messages received" means something completely different when the library
 * never arrived than when the socket is connected and the dashboard is simply
 * quiet — and the first device report could not tell the two apart. Reads the
 * state directly instead of counting frames, so it stays true even when the
 * report was opened on an already-running page. */
export function socketDiagnostics(): {
    lib: boolean;
    connected: boolean;
    stub: boolean;
    url: string;
    stateChanges: number;
    connects: number;
    disconnects: number;
    subscriptions: number;
} {
    const lib = !!getIo();
    return {
        lib,
        connected: !!socket?.connected,
        // createSocket() hands out an inert stub while the library is missing.
        stub: !!socket && !lib,
        url: currentUrl,
        // Without this, "0 state changes" has two readings: a quiet system, or a
        // dashboard that subscribed to nothing and can only show stale cache.
        subscriptions: subscribers.size,
        ...traffic,
    };
}

function bounceSocket(): void {
    if (socket) {
        const old = socket;
        socket = null;
        // @iobroker/ws ("pure web sockets") reconnects after `disconnect()` - only
        // `destroy()` ends it. Without that every bounce left one more live socket
        // behind, each re-subscribing everything and sending its requests again.
        if (typeof old.destroy === 'function') old.destroy();
        else old.disconnect();
    }
    abandonObjectReads();
    notifyConnection(false);
    getSocket();
}

// Load-failure guard. The socket library is delivered by a separate
// <script src="/socket.io/socket.io.js"> served by the web adapter. If that
// adapter is briefly unreachable when the page loads (404 / network blip), the
// global never appears. Rather than throw — which would crash every getSocket()
// caller and white-screen the dashboard — createSocket() hands out this inert
// stub, keeps the connection indicator "offline", and schedules a retry.
function makeStubSocket(): IoBrokerSocket {
    return {
        connected: false,
        on() {},
        emit() {},
        disconnect() {},
    };
}

// Re-inject the socket-library script. The original tag in index.html does not
// re-fetch after a failed load, so simply polling for window.io would wait
// forever — we must request the script again (cache-busted) and connect once it
// arrives. Lets a dashboard left open through a web-adapter restart self-heal.
function loadSocketLib(): Promise<boolean> {
    return new Promise((resolve) => {
        if (getIo()) {
            resolve(true);
            return;
        }
        const el = document.createElement('script');
        el.src = `/socket.io/socket.io.js?_retry=${Date.now()}`;
        const done = (ok: boolean): void => {
            el.remove();
            resolve(ok && !!getIo());
        };
        el.onload = () => done(true);
        el.onerror = () => done(false);
        document.head.appendChild(el);
    });
}

function scheduleIoRetry(): void {
    if (ioRetryTimer) return;
    ioRetryTimer = setTimeout(() => {
        ioRetryTimer = null;
        void loadSocketLib().then((ok) => {
            if (ok) {
                // Library arrived — drop the stub so getSocket() builds a real one.
                socket = null;
                getSocket();
            } else {
                scheduleIoRetry();
            }
        });
    }, 1500);
}

// The web instance can switch between classic socket.io and "pure web sockets"
// (@iobroker/ws) while dashboards are open. web restarts and serves the other
// library from then on, but an open page keeps the one it loaded - and the two
// cannot talk to each other: a socket.io client knocking on a pure-ws server makes
// web log `"error" - No sid found` on every attempt until the page is reloaded.
// So while offline, look at what /socket.io/socket.io.js is now and swap the
// library in place when its kind changed. Subscriptions live in this module and
// are sent again on the next connect.
type SocketLibKind = 'socketio' | 'ws';

/** Kind of the library this page runs: socket.io-client exports a Manager, `@iobroker/ws` only `connect`. */
function loadedLibKind(): SocketLibKind | null {
    const lib = getIo() as (IoBrokerSocketFactory & { Manager?: unknown }) | null;
    if (!lib) return null;
    return typeof lib.Manager === 'function' ? 'socketio' : 'ws';
}

/** Kind of the library web serves right now, read past every cache (ws.js has max-age=60). */
async function servedLibKind(): Promise<SocketLibKind | null> {
    try {
        const res = await fetch(`/socket.io/socket.io.js?_kind=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return null;
        const text = await res.text();
        if (text.includes('ioBroker WebSockets')) return 'ws';
        if (/Socket\.IO v\d/.test(text)) return 'socketio';
    } catch {
        /* web restarting - ask again on the next round */
    }
    return null;
}

const LIB_CHECK_FIRST_MS = 4000;
const LIB_CHECK_MAX_MS = 60000;
let libCheckTimer: ReturnType<typeof setTimeout> | null = null;

function watchSocketLibWhileOffline(delay = LIB_CHECK_FIRST_MS): void {
    if (libCheckTimer || typeof window === 'undefined') return;
    libCheckTimer = setTimeout(() => {
        libCheckTimer = null;
        if (socket?.connected) return;
        void (async () => {
            const loaded = loadedLibKind();
            const served = await servedLibKind();
            if (socket?.connected) return;
            if (loaded && served && loaded !== served) {
                console.warn(
                    `[Aura] the web instance switched to ${served === 'ws' ? 'pure web sockets (@iobroker/ws)' : 'classic socket.io'} - loading its socket library`,
                );
                const old = socket;
                socket = null;
                if (old) {
                    if (typeof old.destroy === 'function') old.destroy();
                    else old.disconnect();
                }
                delete (globalThis as { io?: unknown }).io;
                if (await loadSocketLib()) {
                    getSocket();
                    watchSocketLibWhileOffline();
                    return;
                }
                // Not loaded: createSocket() hands out the stub and retries the script itself.
                getSocket();
                return;
            }
            watchSocketLibWhileOffline(Math.min(delay * 2, LIB_CHECK_MAX_MS));
        })();
    }, delay);
}

/** Update the ioBroker target and reconnect.
 *  In dev: notifies the Vite proxy plugin to change its target (no CORS restart needed).
 *  In prod: reconnects directly to the new URL. */
export async function reconnectSocket(newUrl: string): Promise<void> {
    if (import.meta.env.DEV) {
        try {
            await fetch('/api/dev/set-iobroker-url', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: newUrl }),
            });
        } catch {
            /* dev server not available */
        }
        // Socket still connects to same origin; proxy now routes to new target
        bounceSocket();
    } else {
        currentUrl = newUrl;
        bounceSocket();
    }
}

export function useIoBroker() {
    const [connected, setConnected] = useState(() => getSocket().connected);
    useEffect(() => {
        setConnected(getSocket().connected);
        connectionListeners.add(setConnected);
        return () => {
            connectionListeners.delete(setConnected);
        };
    }, []);

    const subscribe = useCallback(
        (id: string, callback: StateChangeHandler): (() => void) => subscribeStateDirect(id, callback),
        [],
    );

    // Writes from inside a locked widget body go nowhere: the admin editor is a
    // design surface, and a stray click (or an effect that syncs a datapoint on
    // mount) must not switch a real lamp. Outside a widget the context is false,
    // so the editor's own controls are untouched. (issue #655)
    const writeLocked = useWidgetWriteLock();
    // A widget with a PIN on its controls (options.actionPin) parks the write until
    // the named PIN is entered.
    const pinGate = useWidgetPinGate();
    const setState = useCallback(
        (id: string, val: boolean | number | string) => {
            if (writeLocked) return;
            if (pinGate) void pinGate.guard(id, () => setStateEchoed(id, val));
            else setStateEchoed(id, val);
        },
        [writeLocked, pinGate],
    );

    // Delegates to getStateDirect: identical behaviour (fetch, then cache the result
    // so a remount sees it synchronously — see issue #281), and this way the dev
    // getState stub covers the hook path too.
    const getState = useCallback((id: string): Promise<ioBrokerState | null> => getStateDirect(id), []);

    const getObjectView = useCallback((type: 'state' | 'channel' | 'device'): Promise<ObjectViewResult> => {
        return new Promise((resolve) => {
            getSocket().emit(
                'getObjectView',
                'system',
                type,
                { startkey: '', endkey: '\u9999' },
                (_err: unknown, result: ObjectViewResult) => resolve(result ?? { rows: [] }),
            );
        });
    }, []);

    return { connected, subscribe, setState, getState, getObjectView };
}

// ── Object metadata ───────────────────────────────────────────────────────────
export interface ioBrokerObject {
    _id: string;
    type: string;
    common: {
        name: string | Record<string, string>;
        type?: string;
        unit?: string;
        write?: boolean;
        role?: string;
        /** Value→text map for multi-state DPs (object / array / "k:v;…" string). */
        states?: Record<string, string> | string[] | string;
        custom?: Record<string, { enabled?: boolean; [key: string]: unknown }>;
    };
}

// Object cache (objectCache, declared above): definitions change rarely, so we cache them
// for the session. Invalidated automatically by setObjectDirect / extendObjectDirect /
// deleteObjectDirect, and kept current by the events of subscribed objects.
const objectInflight = new Map<string, Promise<ioBrokerObject | null>>();
// The open getObject reads with the way to end them: a read whose socket went away never
// answers, and everyone waiting on its promise would wait for good (#1088).
const objectPending = new Map<Promise<ioBrokerObject | null>, () => void>();
// Last resort for a read that neither answers nor sees its socket drop. Above the 120 s
// the warm-up gate may hold a request back.
const OBJECT_READ_TIMEOUT = 130000;

// Bumped on every (re)connect: readers that found no object ask again (useObjectRetryEpoch).
let objectRetryEpoch = 0;
const objectRetryListeners = new Set<(epoch: number) => void>();

/** End every open object read with null (not cached), so the next call asks again. */
function abandonObjectReads(): void {
    const ends = Array.from(objectPending.values());
    objectPending.clear();
    objectInflight.clear();
    ends.forEach((end) => end());
}

/** After a (re)connect: forget the objects found missing, they may only have been
 *  unreadable in the moment, and tell the name readers to ask again (#1088). */
function retryMissingObjects(): void {
    objectCache.forEach((obj, id) => {
        if (obj === null) objectCache.delete(id);
    });
    objectRetryEpoch++;
    objectRetryListeners.forEach((fn) => fn(objectRetryEpoch));
}

/** Changes on every (re)connect - an effect that reads objects lists it in its
 *  dependencies to fill in what it could not read before the connection broke. */
export function useObjectRetryEpoch(): number {
    const [epoch, setEpoch] = useState(objectRetryEpoch);
    useEffect(() => {
        setEpoch(objectRetryEpoch);
        objectRetryListeners.add(setEpoch);
        return () => {
            objectRetryListeners.delete(setEpoch);
        };
    }, []);
    return epoch;
}

export function invalidateObjectCache(id?: string): void {
    if (id) {
        objectCache.delete(id);
        objectInflight.delete(id);
    } else {
        objectCache.clear();
        objectInflight.clear();
    }
}

/** Seed the object cache, so getObjectDirect answers from it instead of the socket.
 *  DEV-only: lets a screenshot show the editor fields that depend on an object (the
 *  history adapters detected in `common.custom` above all) for a fabricated datapoint. */
export function __devInjectObject(id: string, obj: ioBrokerObject): void {
    objectCache.set(id, obj);
}

export function getObjectDirect(id: string, opts?: { skipCache?: boolean }): Promise<ioBrokerObject | null> {
    if (!opts?.skipCache) {
        if (objectCache.has(id)) return Promise.resolve(objectCache.get(id) ?? null);
        const inflight = objectInflight.get(id);
        if (inflight) return inflight;
    }
    let settled = false;
    // eslint-disable-next-line prefer-const -- set after `finish`, which clears it
    let timer: ReturnType<typeof setTimeout> | undefined;
    let resolveRead: (obj: ioBrokerObject | null) => void = () => {};
    const p = new Promise<ioBrokerObject | null>((resolve) => {
        resolveRead = resolve;
    });
    const finish = (obj: ioBrokerObject | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        objectPending.delete(p);
        if (objectInflight.get(id) === p) objectInflight.delete(id);
        resolveRead(obj);
    };
    timer = setTimeout(() => finish(null), OBJECT_READ_TIMEOUT);
    objectPending.set(p, () => finish(null));
    objectInflight.set(id, p);
    getSocket().emit('getObject', id, (err: unknown, obj: ioBrokerObject | null) => {
        // An error (not connected, not yet authenticated …) says nothing about the object:
        // don't remember it, or the name stays missing until the page is reloaded (#1088).
        // A late answer of an abandoned read still fills the cache.
        if (!err) objectCache.set(id, obj ?? null);
        finish(err ? null : (obj ?? null));
    });
    return p;
}

/** Gets the new object, or null when it was deleted, and the object's own ID - also for a pattern */
export type ObjectChangeHandler = (obj: ioBrokerObject | null, id: string) => void;

function deliverObject(key: string, obj: ioBrokerObject | null, id: string): void {
    objectSubscribers.get(key)?.forEach((fn) => {
        // A subscriber can be foreign code (a web component): one that throws must not
        // keep the change from the others.
        try {
            fn(obj, id);
        } catch (e) {
            console.error(`[useIoBroker] object subscriber of ${key} failed:`, e);
        }
    });
}

/**
 * Subscribe one object or a pattern of them (`system.adapter.*`): the callback gets the
 * object after every change (`null` once it is deleted) and its ID - not the current one,
 * read that with getObjectDirect. After a reconnect the subscribers of one object get it
 * as it is then. Returns the unsubscribe function.
 */
export function subscribeObjectDirect(id: string, callback: ObjectChangeHandler): () => void {
    // Components name their own IDs, and the backend does not take an invalid pattern.
    if (!isValidStateId(id)) return () => {};
    if (!objectSubscribers.has(id)) {
        objectSubscribers.set(id, new Set());
        if (isIdPattern(id)) objectPatterns.set(id, idPatternToRegExp(id));
        getSocket().emit('subscribeObjects', id);
    }
    objectSubscribers.get(id)!.add(callback);
    return () => {
        const subs = objectSubscribers.get(id);
        if (!subs) return;
        subs.delete(callback);
        if (subs.size === 0) {
            objectSubscribers.delete(id);
            objectPatterns.delete(id);
            getSocket().emit('unsubscribeObjects', id);
        }
    };
}

// ── History adapter ────────────────────────────────────────────────────────────
export type HistoryAggregate = 'none' | 'average' | 'min' | 'max' | 'minmax' | 'total' | 'count' | 'first' | 'last';

export interface HistoryEntry {
    ts: number;
    val: number | boolean | string | null;
    ack?: boolean;
    q?: number;
}

/** Readable text of a history adapter's error — it arrives as a string, an Error or a plain object. */
function historyErrorText(err: unknown): string {
    if (typeof err === 'string') return err;
    if (err instanceof Error) return err.message;
    const message = (err as { message?: unknown } | null)?.message;
    if (typeof message === 'string') return message;
    try {
        return JSON.stringify(err);
    } catch {
        return String(err);
    }
}

export function getHistoryDirect(
    id: string,
    opts: {
        instance: string;
        start: number;
        end?: number;
        step?: number;
        count?: number;
        aggregate?: HistoryAggregate;
        /** With a `count` cap: keep the NEWEST rows of the window instead of the oldest. */
        returnNewestEntries?: boolean;
        /** Leave out the edge rows the adapter adds before/after the window. */
        removeBorderValues?: boolean;
        /**
         * Reject with the adapter's error instead of resolving to no rows — for callers that show
         * it. Otherwise a failing query (e.g. InfluxDB refusing to average a field that also holds
         * strings) looks exactly like an empty window.
         */
        throwOnError?: boolean;
    },
): Promise<HistoryEntry[]> {
    const failed = (err: unknown): Promise<HistoryEntry[]> => {
        const message = historyErrorText(err);
        console.warn(`[aura] getHistory ${id} via ${opts.instance} failed: ${message}`);
        return opts.throwOnError ? Promise.reject(new Error(message)) : Promise.resolve([]);
    };
    if (devHistoryGen) {
        // The stub may throw to stand in for an adapter error.
        try {
            return Promise.resolve(
                devHistoryGen(id, {
                    start: opts.start,
                    end: opts.end ?? Date.now(),
                    count: opts.count,
                    step: opts.step,
                    aggregate: opts.aggregate,
                    returnNewestEntries: opts.returnNewestEntries,
                    removeBorderValues: opts.removeBorderValues,
                }),
            ).catch(failed);
        } catch (err) {
            return failed(err);
        }
    }
    return new Promise((resolve) => {
        getSocket().emit(
            'getHistory',
            id,
            {
                instance: opts.instance,
                start: opts.start,
                end: opts.end ?? Date.now(),
                count: opts.count ?? 1000,
                step: opts.step ?? null,
                aggregate: opts.aggregate ?? 'average',
                from: false,
                ack: false,
                q: false,
                addID: false,
                ignoreNull: false,
                // Only sent when asked for — the existing callers keep the adapter defaults.
                ...(opts.returnNewestEntries !== undefined ? { returnNewestEntries: opts.returnNewestEntries } : {}),
                ...(opts.removeBorderValues !== undefined ? { removeBorderValues: opts.removeBorderValues } : {}),
            },
            (err: unknown, result: HistoryEntry[] | undefined) => resolve(err ? failed(err) : (result ?? [])),
        );
    });
}

// ── Direct state subscription (non-hook) ──────────────────────────────────────
/**
 * Subscribe to a datapoint without a React hook. Returns an unsubscribe function.
 *
 * `id` may also be a pattern (`hm-rpc.0.*.STATE`, `0_userdata.0.lights.*`): the
 * callback then gets every matching state as it changes, with its ID as second
 * argument - changes only, there is no value of a pattern to read first.
 */
export function subscribeStateDirect(id: string, callback: StateChangeHandler): () => void {
    if (!isValidStateId(id)) {
        if (import.meta.env.DEV)
            console.warn('[useIoBroker] refused subscribeStateDirect with invalid ID pattern:', id);
        return () => {};
    }
    if (!subscribers.has(id)) {
        subscribers.set(id, new Set());
        getSocket().emit('subscribe', id);
        // The reconnect handler subscribes every key again, a pattern included.
        if (isIdPattern(id)) statePatterns.set(id, idPatternToRegExp(id));
        else if (isStateFresh(id)) maintained.add(id);
    }
    subscribers.get(id)!.add(callback);
    return () => {
        const subs = subscribers.get(id);
        if (subs) {
            subs.delete(callback);
            if (subs.size === 0) {
                subscribers.delete(id);
                statePatterns.delete(id);
                maintained.delete(id);
                getSocket().emit('unsubscribe', id);
            }
        }
    };
}

/**
 * Subscribe to a datapoint reference that may carry a JSON-path suffix
 * (`<stateId>?<path>`). The socket subscription always runs against the bare
 * state ID; the callback receives the value addressed by the path (or the raw
 * value when the ref has no path). Non-hook counterpart to useDatapoint, used
 * by the direct subscribers that render a user-configured datapoint value.
 */
export function subscribeDpValue(
    ref: string,
    callback: (value: ioBrokerState['val'], state: ioBrokerState) => void,
): () => void {
    const { id, path } = splitDpRef(ref);
    const deliver = (state: ioBrokerState): void => {
        callback(resolveDpValue(state?.val, path) as ioBrokerState['val'], state);
    };
    const fresh = isStateFresh(id);
    const unsubscribe = subscribeStateDirect(id, deliver);
    // Prime with the current value. A bare `subscribe` only yields *changes*: the
    // connect handler's getState pass covers subscriptions that already existed
    // when the socket connected, but a consumer mounting later (e.g. the section
    // menu opened from the mobile hamburger — its content is portal-mounted on
    // open) would otherwise render its placeholder until the DP happens to change.
    if (isValidStateId(id)) {
        // Paint the cached value straight away when there is one (avoids a
        // placeholder flash), then confirm it unless a live subscription was already
        // keeping it current — an unmaintained cache entry can be arbitrarily old.
        const cached = stateCache.get(id);
        if (cached) deliver(cached);
        if (!fresh) {
            let disposed = false;
            void getStateDirect(id).then((state) => {
                if (!disposed && state) deliver(state);
            });
            return () => {
                disposed = true;
                unsubscribe();
            };
        }
    }
    return unsubscribe;
}

/** Get the current state of a datapoint without a React hook. */
export function getStateDirect(id: string): Promise<ioBrokerState | null> {
    if (devGetState) {
        const handled = devGetState(id);
        if (handled !== undefined) {
            if (handled) cacheState(id, handled);
            return Promise.resolve(handled);
        }
    }
    return new Promise((resolve) => {
        stateReadStarted();
        getSocket().emit('getState', id, (_err: unknown, state: ioBrokerState | null) => {
            if (state) cacheState(id, state);
            stateReadDone();
            resolve(state ?? null);
        });
    });
}

/**
 * Like getStateDirect, but tells a failed read apart from a missing state:
 * `ok: false` when the socket answered with an error or not at all within
 * timeoutMs. The config load needs that distinction — a read that failed while
 * the adapter restarted must not count as "this config is empty" (#800).
 *
 * A read that timed out keeps running: the next call for the same id waits for
 * that answer instead of asking again. On a slow link a multi-MB config takes
 * longer than the timeout, and every retry used to start another full download
 * on top of the one still arriving (#882).
 */
export function getStateChecked(id: string, timeoutMs = 10000): Promise<{ ok: boolean; state: ioBrokerState | null }> {
    if (devGetState) {
        const handled = devGetState(id);
        if (handled !== undefined) {
            if (handled) cacheState(id, handled);
            return Promise.resolve({ ok: true, state: handled });
        }
    }
    let read = checkedReads.get(id);
    if (!read) {
        read = new Promise<{ ok: boolean; state: ioBrokerState | null }>((resolve) => {
            getSocket().emit('getState', id, (err: unknown, state: ioBrokerState | null) => {
                if (err) {
                    resolve({ ok: false, state: null });
                    return;
                }
                if (state) cacheState(id, state);
                resolve({ ok: true, state: state ?? null });
            });
        }).finally(() => checkedReads.delete(id));
        checkedReads.set(id, read);
    }
    const pending = read;
    return new Promise((resolve) => {
        const timer = globalThis.setTimeout(() => resolve({ ok: false, state: null }), timeoutMs);
        void pending.then((r) => {
            globalThis.clearTimeout(timer);
            resolve(r);
        });
    });
}

/**
 * Current value of a datapoint, prefetch cache first and a fetch only when the
 * cache holds nothing or a value nobody kept current. For one-shot readers — freezing the `[[dp]]` tokens of a
 * condition's message, where a token pointing at the datapoint that just
 * triggered is always fresh and must not wait on the socket.
 */
export async function readValueDirect(id: string): Promise<unknown> {
    return (isStateFresh(id) ? getStateFromCache(id) : await getStateDirect(id))?.val;
}

/** Set a state value without a React hook. */
// ── Read-only viewer (#1091) ────────────────────────────────────────────────
// A viewer the adapter reports as read-only (ioBroker ACL without state write, or
// the switch in Aura) switches nothing: every write on a user's behalf stops here.
// Aura's own bookkeeping (device registration, navigation, config) still goes
// out; only the controls of its own subtrees count as switching. The real fence
// is ioBroker's ACL on the web socket — this keeps the page from pretending.
let viewerReadOnly = false;
let onWriteBlocked: ((id: string) => void) | null = null;
const OWN_CONTROL_TREES = /^(timers|automations|countdowns|lists|scenes)\./;

export function setViewerReadOnly(on: boolean, onBlocked?: (id: string) => void): void {
    viewerReadOnly = on;
    onWriteBlocked = onBlocked ?? null;
}

export function isViewerReadOnly(): boolean {
    return viewerReadOnly;
}

function writeBlocked(id: string): boolean {
    if (!viewerReadOnly) return false;
    if (id.startsWith(`${NS}.`) && !OWN_CONTROL_TREES.test(id.slice(NS.length + 1))) return false;
    onWriteBlocked?.(id);
    return true;
}

export function setStateDirect(id: string, val: boolean | number | string, ack = false): void {
    if (writeBlocked(id)) return;
    noteWrite(id, val);
    if (devBlockWrites) return;
    withDpType(id, val, (v) => getSocket().emit('setState', id, { val: v, ack }));
}

/**
 * Hands `send` the value fitted to the datapoint's `common.type` (coerceToDpType):
 * an option text "1" written to a string DP goes out as "1", not 1. Synchronous
 * once the object is cached; the first write to a datapoint waits for its object.
 * Writes queued behind the same lookup keep their order (promise callbacks run in
 * registration order). Should the lookup hang, the raw value goes out after a
 * short wait rather than never.
 */
const DP_TYPE_WAIT_MS = 1500;
function withDpType(id: string, val: boolean | number | string, send: (v: boolean | number | string) => void): void {
    if (objectCache.has(id)) {
        send(coerceToDpType(val, objectCache.get(id)?.common?.type));
        return;
    }
    // The first of lookup or timeout sends; the loser finds `done` set and does nothing.
    let done = false;
    const finish = (v: boolean | number | string) => {
        if (done) return;
        done = true;
        send(v);
    };
    setTimeout(() => finish(val), DP_TYPE_WAIT_MS);
    getObjectDirect(id).then(
        (obj) => finish(coerceToDpType(val, obj?.common?.type)),
        () => finish(val),
    );
}

/**
 * Write and reflect the value locally in the same breath — the behaviour every
 * control widget has through the hook below, lifted out so the other two writers on
 * a user's behalf (custom JS, the HTML widget's `aura.setState`) share it. Without
 * the echo a button that writes a plain 0_userdata datapoint leaves the binding
 * next to it on the old value until something else ticks.
 */
export function setStateEchoed(id: string, val: boolean | number | string, ack = false): void {
    // No echo for a write that never went out: the control would show a state the house is not in.
    if (writeBlocked(id)) return;
    setStateDirect(id, val, ack);
    if (!optimisticEcho) return;
    const prev = stateCache.get(id);
    const ts = Date.now();
    const echo: ioBrokerState = {
        val,
        ack,
        ts,
        lc: prev && prev.val === val ? prev.lc : ts,
        from: prev?.from,
        q: prev?.q,
    };
    stateCache.set(id, echo);
    // Notify in a microtask so the caller's click handler finishes first
    // (keeps React batching predictable for the writing component).
    queueMicrotask(() => notifyState(id, echo));
}

/** Promise variant of setStateDirect: resolves once the server acks the write.
 * Use when the next step (e.g. a page reload) would otherwise race the buffered
 * websocket frame before it flushes. */
export function setStateDirectAsync(id: string, val: boolean | number | string, ack = false): Promise<void> {
    if (writeBlocked(id)) return Promise.resolve();
    noteWrite(id, val);
    if (devBlockWrites) return Promise.resolve();
    return new Promise((resolve) => {
        withDpType(id, val, (v) => getSocket().emit('setState', id, { val: v, ack }, () => resolve()));
    });
}

/**
 * Write and report whether the server confirmed it. False for an error or the
 * client's callback timeout. While the socket reconnects the client drops the
 * emit without ever calling back, so the promise stays pending — callers that
 * must not lose a write keep it until the next connect (publishTimerConfig).
 */
export function setStateConfirmed(id: string, val: boolean | number | string, ack = false): Promise<boolean> {
    if (writeBlocked(id)) return Promise.resolve(false);
    noteWrite(id, val);
    if (devBlockWrites) return Promise.resolve(true);
    return new Promise((resolve) => {
        withDpType(id, val, (v) => getSocket().emit('setState', id, { val: v, ack }, (err?: unknown) => resolve(!err)));
    });
}

/** Create or update an ioBroker object definition without a React hook. */
export function setObjectDirect(id: string, obj: object): void {
    invalidateObjectCache(id);
    getSocket().emit('setObject', id, obj, () => {
        /* ignore result */
    });
}

/** Merge a partial object patch into an existing ioBroker object (used to toggle common.enabled). */
export function extendObjectDirect(id: string, patch: object): Promise<void> {
    invalidateObjectCache(id);
    return new Promise((resolve) => {
        getSocket().emit('extendObject', id, patch, () => resolve());
    });
}

// Optional sink for backend round-trip timing. Wired from perfBreakdown when
// performance tracking is enabled in the adapter config; left null otherwise so
// sendToDirect stays zero-overhead by default.
let backendTimingSink: ((command: string, ms: number) => void) | null = null;
export function setBackendTimingSink(fn: ((command: string, ms: number) => void) | null): void {
    backendTimingSink = fn;
}

/** Send a command/message to another adapter instance or host (sendTo).
 *  Resolves with the callback result, or { __timeout: true } after timeoutMs (default 30s).
 *  Permission errors come back as the string 'permissionError'. */
export function sendToDirect<T = unknown>(
    target: string,
    command: string,
    payload: unknown,
    timeoutMs = 30000,
): Promise<T | { __timeout: true } | string | null> {
    if (devSendTo) {
        const handled = devSendTo(target, command, payload);
        if (handled !== undefined) return Promise.resolve((handled as T) ?? null);
    }
    const t0 = backendTimingSink ? performance.now() : 0;
    return new Promise((resolve) => {
        let settled = false;
        const done = (v: T | { __timeout: true } | string | null) => {
            if (!settled) {
                settled = true;
                resolve(v);
            }
        };
        getSocket().emit('sendTo', target, command, payload, (result: unknown) => {
            // Measure only real callback returns — a timeout would report the
            // full timeoutMs and skew the numbers. Don't record the perf command
            // itself (would be self-referential noise).
            if (backendTimingSink && command !== 'perfBreakdown' && command !== 'perfLog') {
                backendTimingSink(command, performance.now() - t0);
            }
            done((result as T) ?? null);
        });
        globalThis.setTimeout(() => done({ __timeout: true }), timeoutMs);
    });
}

/** Delete an ioBroker object by ID. Returns a promise that resolves when done.
 *  NOTE: the web socket silently drops delObject for non-admin sessions — the
 *  callback never fires, so this promise hangs. Callers that need guaranteed
 *  deletion should route via sendTo→adapter onMessage instead. */
export function deleteObjectDirect(id: string): Promise<void> {
    invalidateObjectCache(id);
    return new Promise((resolve) => {
        getSocket().emit('delObject', id, (_err: unknown) => resolve());
    });
}

// ── ioBroker Files API ────────────────────────────────────────────────────
// Files live under <adapter-namespace>/<filename> and bypass the per-state
// socket frame size limit. Used by the auto-backup system.

export interface IoBrokerFileEntry {
    file: string;
    size: number;
    isDir: boolean;
    modifiedAt: number; // unix ms, 0 if unknown
}

export function writeFileDirect(adapter: string, filename: string, data: string): Promise<void> {
    return new Promise((resolve, reject) => {
        getSocket().emit('writeFile', adapter, filename, data, (err: unknown) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

export function readFileDirect(adapter: string, filename: string): Promise<string | null> {
    return new Promise((resolve) => {
        getSocket().emit('readFile', adapter, filename, (err: unknown, data: unknown) => {
            if (err || data == null) {
                resolve(null);
                return;
            }
            // ioBroker classifies files by extension; binary types (e.g. .gz) come
            // back not as a string but as raw bytes, whose exact shape depends on the
            // host's storage backend / js-controller version: a string, a Buffer-like
            // {type:'Buffer', data:[...]}, an ArrayBuffer, or a typed-array view. Decode
            // every shape to text — returning null here surfaces as "backup has no data".
            try {
                if (typeof data === 'string') {
                    resolve(data);
                } else if (data instanceof ArrayBuffer) {
                    resolve(new TextDecoder().decode(new Uint8Array(data)));
                } else if (ArrayBuffer.isView(data)) {
                    resolve(new TextDecoder().decode(data as ArrayBufferView));
                } else if (data && typeof data === 'object' && 'data' in (data as Record<string, unknown>)) {
                    const arr = (data as { data: number[] }).data;
                    resolve(new TextDecoder().decode(new Uint8Array(arr)));
                } else {
                    resolve(null);
                }
            } catch {
                resolve(null);
            }
        });
    });
}

export function readDirDirect(adapter: string, path: string): Promise<IoBrokerFileEntry[]> {
    return new Promise((resolve) => {
        getSocket().emit('readDir', adapter, path, (err: unknown, files: unknown) => {
            if (err || !Array.isArray(files)) {
                resolve([]);
                return;
            }
            const out: IoBrokerFileEntry[] = [];
            for (const f of files as Array<Record<string, unknown>>) {
                const name = String(f.file ?? '');
                if (!name) continue;
                const stats = (f.stats as Record<string, unknown> | undefined) ?? {};
                out.push({
                    file: name,
                    size: Number(stats.size ?? 0),
                    isDir: Boolean(f.isDir),
                    modifiedAt: Number(stats.mtimeMs ?? stats.ctimeMs ?? 0),
                });
            }
            resolve(out);
        });
    });
}

export function deleteFileDirect(adapter: string, filename: string): Promise<void> {
    return new Promise((resolve) => {
        getSocket().emit('deleteFile', adapter, filename, (_err: unknown) => resolve());
    });
}

/** Returns the configured customUrl from the aura adapter instance, or window.location.origin. */
export async function getAuraBaseUrl(): Promise<string> {
    try {
        const result = await getObjectViewDirect('instance', 'system.adapter.aura.', 'system.adapter.aura.香');
        const row = result.rows[0];
        if (row) {
            const native = (row.value as unknown as { native?: { customUrl?: string } }).native;
            if (native?.customUrl) return native.customUrl.replace(/\/+$/, '');
        }
    } catch {
        /* ignore */
    }
    return window.location.origin;
}

// Standalone-Funktion – kein Hook, kein Reconnect-Seiteneffekt
export function getObjectListDirect(startkey: string, endkey: string): Promise<ObjectViewResult> {
    return new Promise((resolve) => {
        getSocket().emit(
            'getObjectList',
            { startkey, endkey, include_docs: true },
            (_err: unknown, result: ObjectViewResult) => resolve(result ?? { rows: [] }),
        );
    });
}

export function getObjectViewDirect(
    type: 'state' | 'channel' | 'device' | 'enum' | 'instance' | 'chart' | 'folder' | 'script',
    startkey = '',
    endkey = '\u9999',
): Promise<ObjectViewResult> {
    if (devObjectView) {
        const handled = devObjectView(type, startkey, endkey);
        if (handled !== undefined) return Promise.resolve(handled);
    }
    return new Promise((resolve) => {
        getSocket().emit(
            'getObjectView',
            'system',
            type,
            { startkey, endkey },
            (_err: unknown, result: ObjectViewResult) => resolve(result ?? { rows: [] }),
        );
    });
}
