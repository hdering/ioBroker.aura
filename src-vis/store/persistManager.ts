import type { StateStorage } from 'zustand/middleware';
import {
    setStateDirectAsync,
    writeFileDirect,
    readFileDirect,
    readDirDirect,
    deleteFileDirect,
    getStateFromCache,
} from '../hooks/useIoBroker';
import { NS } from '../utils/namespace';
import { version as appVersion } from '../../package.json';
import { MAX_BACKUP_COUNT } from './adminPrefsStore';
import { recordChange, resyncHistoryKey, historyGroup, invalidateHistoryKey } from './editHistory';
import { mergeConfigRaw, rawFingerprint } from '../utils/configMerge';
import { carryProtectedContent } from '../utils/protectedCarryOver';
import { showRemoteNotice } from './remoteChangeNotice';

// Each localStorage key maps to its own ioBroker state (no more single blob).
// The {NS} prefix resolves to the running instance namespace (aura.0, aura.1…).
export const IOBROKER_STATE_MAP: Record<string, string> = {
    'aura-dashboard': `${NS}.config.dashboard`,
    'aura-theme': `${NS}.config.theme`,
    'aura-groups': `${NS}.config.groups`,
    'aura-config': `${NS}.config.app-config`,
    'aura-global-settings': `${NS}.config.global-settings`,
    'aura-group-defs': `${NS}.config.group-defs`,
    'aura-popup-config': `${NS}.config.popup-config`,
    'aura-widget-presets': `${NS}.config.widget-presets`,
};

export type SyncStoreKey =
    | 'aura-dashboard'
    | 'aura-theme'
    | 'aura-groups'
    | 'aura-config'
    | 'aura-global-settings'
    | 'aura-group-defs'
    | 'aura-popup-config'
    | 'aura-widget-presets';
const SYNC_STORE_KEYS = Object.keys(IOBROKER_STATE_MAP) as SyncStoreKey[];

// File-based backup storage. Each backup is its own JSON file under the
// <ns>.backups meta namespace. Filename = ISO-Timestamp → sortable + readable.
// The meta object is created by the adapter in onReady (main.js).
const BACKUP_NAMESPACE = `${NS}.backups`;
const BACKUP_FILE_PREFIX = 'backup-';
// Legacy plain-JSON suffix (backups written before gzip) and the current
// gzip+base64 suffix. New backups are gzipped because the combined payload of
// all sync-stores grew past the socket.io frame limit (~1 MB) — an uncompressed
// writeFile of that size silently drops the websocket and the write never
// lands. Gzip shrinks ~960 KB → ~60 KB; base64 keeps it a plain text transfer.
const BACKUP_FILE_SUFFIX = '.json';
const BACKUP_FILE_SUFFIX_GZ = '.json.gz';
// Sidecar next to each backup holding only its _ts/_changed/_details summary
// (a few hundred bytes). listBackupFiles reads these instead of every full
// payload — fetching all payloads is what used to cap retention at 20, since a
// single settings-page visit would otherwise pull one ~60 KB gzip blob per kept
// backup over the same socket that the config writes share.
const BACKUP_META_SUFFIX = '.meta.json';
// Aura version that wrote the backup, appended to the filename after the
// timestamp (`backup-<ts>-v0.66.0.json.gz`) so a restore after an update can be
// picked by release, not just by date. Legacy backups have no suffix — the
// timestamp stays a fixed-width prefix, so the lexical sort order is unchanged.
const BACKUP_VERSION_MARK = '-v';
/** Filename-safe form of a semver string (`0.66.0-beta.1` survives as-is). */
function versionForFilename(v: string): string {
    return v.replace(/[^0-9A-Za-z.\-_]/g, '-');
}

// ── gzip helpers (browser-native CompressionStream, base64 transport) ──────────
async function gzipToBase64(text: string): Promise<string> {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    const buf = new Uint8Array(await new Response(stream).arrayBuffer());
    let bin = '';
    const CHUNK = 0x8000; // chunk to avoid String.fromCharCode arg-count overflow
    for (let i = 0; i < buf.length; i += CHUNK) {
        bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
    }
    return btoa(bin);
}

async function gunzipFromBase64(b64: string): Promise<string> {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
}

/** Read a backup file and return its decoded JSON text, transparently
 *  decompressing the gzip+base64 format. Legacy plain-.json backups pass through. */
async function readBackupText(filename: string): Promise<string | null> {
    const raw = await readFileDirect(BACKUP_NAMESPACE, filename);
    if (raw == null) return null;
    if (filename.endsWith(BACKUP_FILE_SUFFIX_GZ)) {
        try {
            return await gunzipFromBase64(raw);
        } catch (err) {
            console.warn(`[aura backup] could not decompress ${filename}`, err);
            return null;
        }
    }
    return raw;
}

export const BACKUP_TS_KEY = '_ts';
// List of sync-store keys actually written in the save that produced this
// backup. Older backups predate this field → treated as empty (unknown).
export const BACKUP_CHANGED_KEY = '_changed';
// Structured, human-readable change descriptors (e.g. a moved widget). Only
// populated when a before-value is available (RAM original, same session).
export const BACKUP_DETAILS_KEY = '_details';
// Aura version that produced the backup. Missing on backups written before this
// field existed → the UI shows no version for them.
export const BACKUP_VERSION_KEY = '_version';

// One semantic change in a save. `label` is filled when exactly one entity of
// this kind changed; `count` when several were aggregated. The UI translates
// `kind` and interpolates label/count.
export interface BackupChangeDetail {
    store: string; // sync-store key, e.g. 'aura-dashboard'
    kind: string; // 'widget-moved' | 'tab-renamed' | 'store-changed' | …
    label?: string;
    count?: number;
}

/** `2026-09-21T14:34:07.891Z` + `0.66.0` → `backup-2026-09-21T14-34-07-891Z-v0.66.0`. */
function backupStem(ts: string, version: string): string {
    const stamp = ts.replace(/[:.]/g, '-');
    return version
        ? `${BACKUP_FILE_PREFIX}${stamp}${BACKUP_VERSION_MARK}${versionForFilename(version)}`
        : `${BACKUP_FILE_PREFIX}${stamp}`;
}

function tsToFilename(ts: string, version: string): string {
    return `${backupStem(ts, version)}${BACKUP_FILE_SUFFIX_GZ}`;
}

function tsToMetaFilename(ts: string, version: string): string {
    return `${backupStem(ts, version)}${BACKUP_META_SUFFIX}`;
}

/** Split a backup filename (without its suffix) back into timestamp and version.
 *  The version is optional: old files carry none, and a hand-renamed file may
 *  parse as neither. */
function parseBackupStem(stemWithPrefix: string): { ts: string; version: string } {
    const stem = stemWithPrefix.startsWith(BACKUP_FILE_PREFIX)
        ? stemWithPrefix.slice(BACKUP_FILE_PREFIX.length)
        : stemWithPrefix;
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z(?:-v(.+))?$/.exec(stem);
    if (!m) return { ts: stem, version: '' };
    return { ts: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${m[7]}Z`, version: m[8] || '' };
}

/** The sidecar belonging to a backup payload filename. */
function metaFilenameFor(backupFile: string): string {
    const suffix = backupFile.endsWith(BACKUP_FILE_SUFFIX_GZ) ? BACKUP_FILE_SUFFIX_GZ : BACKUP_FILE_SUFFIX;
    return `${backupFile.slice(0, -suffix.length)}${BACKUP_META_SUFFIX}`;
}

export function isBackupFile(name: string): boolean {
    // A sidecar also starts with the prefix and ends in .json — it is metadata,
    // never a restorable payload, so it must not show up as its own list entry.
    if (name.endsWith(BACKUP_META_SUFFIX)) return false;
    return (
        name.startsWith(BACKUP_FILE_PREFIX) &&
        (name.endsWith(BACKUP_FILE_SUFFIX_GZ) || name.endsWith(BACKUP_FILE_SUFFIX))
    );
}

// Persistent flag in localStorage marking a key as having unsaved edits.
// Survives F5 so loadConfigFromIoBroker can avoid overwriting unsaved work.
const DIRTY_PREFIX = '_aura_dirty:';
const dirtyFlagKey = (key: string) => DIRTY_PREFIX + key;

export function hasDirtyFlag(key: string): boolean {
    try {
        return localStorage.getItem(dirtyFlagKey(key)) === '1';
    } catch {
        return false;
    }
}
function setDirtyFlag(key: string): void {
    try {
        localStorage.setItem(dirtyFlagKey(key), '1');
    } catch {
        /* quota */
    }
}
function clearDirtyFlag(key: string): void {
    try {
        localStorage.removeItem(dirtyFlagKey(key));
    } catch {
        /* ignore */
    }
}
export { clearDirtyFlag };

let maxBackups = 5;
export function configureBackup(opts: { maxBackups: number }): void {
    maxBackups = Math.max(1, Math.min(MAX_BACKUP_COUNT, opts.maxBackups));
}

// In-session edit tracker. pending = key → new value; originals = key → pre-edit
// value (for revert). Both are RAM-only; the _dirty flag in localStorage is the
// cross-session signal.
const pending = new Map<string, string>();
const originals = new Map<string, string | null>();
const subscribers = new Set<() => void>();

// ── Concurrent editors ───────────────────────────────────────────────────────
// A key with unsaved edits ignores inbound changes, and a save writes the whole
// blob — so a second editor's save in the meantime was written over (last write
// won). saveToIoBroker now merges three ways instead: the server value this tab's
// stores descend from (syncedBase), this tab's value and the server's current one.
const syncedBase = new Map<string, string>();
// Fingerprints of this tab's last writes: a server value equal to one of them is
// our own write (echo not yet arrived, or an older one) — no other editor's change.
const ownWrites = new Map<string, string[]>();
const OWN_WRITES_KEPT = 5;

/** The server value this tab's store for `key` now descends from (load, applied
 *  inbound change). Not for values ignored while the key had unsaved edits. */
export function noteSyncedBase(key: string, raw: string): void {
    syncedBase.set(key, raw);
}

/** True when `raw` is neither the value this tab is based on nor one of its own
 *  writes — i.e. some other session (browser, frontend, MCP) saved it. */
export function isForeignValue(key: string, raw: string): boolean {
    if (raw === syncedBase.get(key)) return false;
    return !ownWrites.get(key)?.includes(rawFingerprint(raw));
}

// Keys whose inbound change was held back because this tab had unsaved edits.
// The next save merges it; a discard instead lets useConfigSync apply it, since
// the poll will not fetch a value it has already cached.
const heldRemote = new Set<string>();
export function markRemoteHeld(key: string): void {
    heldRemote.add(key);
}
/** Held keys that no longer have unsaved edits here (taken out of the set). */
export function takeReleasedRemote(): string[] {
    const released = [...heldRemote].filter((k) => !isPendingInThisTab(k));
    released.forEach((k) => heldRemote.delete(k));
    return released;
}

function noteOwnWrite(key: string, raw: string): void {
    const list = ownWrites.get(key) ?? [];
    list.push(rawFingerprint(raw));
    if (list.length > OWN_WRITES_KEPT) list.shift();
    ownWrites.set(key, list);
}

// Puts a merged value into the store of a key: RAM-only stores hydrate from it,
// persisted stores rehydrate from storage. Registered by configLoader, which knows
// the stores (importing them here would be a cycle).
let storeAdopter: ((key: SyncStoreKey, raw: string) => void) | null = null;
export function registerStoreAdopter(fn: (key: SyncStoreKey, raw: string) => void): void {
    storeAdopter = fn;
}

/** The dashboard's server copy has PIN-protected views as empty stubs; fill them
 *  from this tab's content so the redaction does not read as a removal. */
function fillProtectedStubs(base: unknown, local: unknown, remote: unknown): void {
    const layoutsOf = (v: unknown): unknown[] | null => {
        const st = (v as { state?: { layouts?: unknown } } | null)?.state;
        return st && Array.isArray(st.layouts) ? st.layouts : null;
    };
    const localLayouts = layoutsOf(local);
    if (!localLayouts) return;
    for (const side of [base, remote]) {
        const layouts = layoutsOf(side);
        if (layouts) carryProtectedContent(layouts, localLayouts);
    }
}

// External in-memory storage providers (e.g. aura-group-defs which skips localStorage).
const externalReaders = new Map<string, () => string | null>();
export function registerExternalReader(key: string, reader: () => string | null): void {
    externalReaders.set(key, reader);
}

// Save vetoes: a store can refuse to have its current value written — returns
// the reason, or null to let it through. The key is then left out of the save
// (and its backup) instead of aborting the whole save. Guards against a value
// that can only come from a loss, e.g. group defs emptied under live groups (#800).
const saveVetoes = new Map<string, () => string | null>();
export function registerSaveVeto(key: string, veto: () => string | null): void {
    saveVetoes.set(key, veto);
}

// Pre-save hooks run at the very start of saveToIoBroker (after the hydration
// guard, before any key is serialised) so they can mutate stores and have the
// result land in this same save — e.g. GC orphaned group defs so they don't
// accumulate in the persisted aura-group-defs blob.
const preSaveHooks = new Set<() => void>();
export function registerPreSaveHook(fn: () => void): void {
    preSaveHooks.add(fn);
}
function runPreSaveHooks(): void {
    preSaveHooks.forEach((fn) => {
        try {
            fn();
        } catch (e) {
            console.warn('[persistManager] pre-save hook failed', e);
        }
    });
}

/** True when group-defs is safe to persist: either no RAM-only reader is
 *  registered, or the reader (serialise) currently returns data — i.e. the
 *  store has hydrated from ioBroker. When false, a save/backup would silently
 *  drop every group / panels child (serialise refuses while unhydrated), so
 *  callers must refuse to write rather than produce an incomplete snapshot. */
export function groupDefsReadyForSave(): boolean {
    const reader = externalReaders.get('aura-group-defs');
    return !reader || reader() != null;
}

// Navigation-only writes (e.g. activeTabId / activeLayoutId) update localStorage
// but must NOT mark the key dirty — switching tabs is per-device viewing state,
// not a config edit the user expects to "save" or "revert".
let suppressDirtyDepth = 0;
export function withSuppressedDirty<T>(fn: () => T): T {
    suppressDirtyDepth++;
    try {
        return fn();
    } finally {
        suppressDirtyDepth--;
    }
}

// Screenshot harness: when on, every persistence side-effect is disabled —
// managedStorage never marks a key dirty and saveToIoBroker is a no-op. This
// guarantees the documentation screenshot runs cannot write anything back to
// the (real) ioBroker instance the dev server proxies to.
let screenshotMode = false;
export function setScreenshotMode(on: boolean): void {
    screenshotMode = on;
}
export function isScreenshotMode(): boolean {
    return screenshotMode;
}

/** Mark a key as dirty without buffering a value — used by RAM-only stores
 *  that provide their data via registerExternalReader at save time.
 *
 *  Declared after the two flags above because it reads them: the RAM-only stores
 *  mark dirty from a plain subscribe(), which cannot tell a user edit from the
 *  inbound hydration applyRaw performs when pulling from ioBroker. Without the
 *  guard every boot left aura-group-defs and aura-widget-presets pending, which
 *  dropped their inbound sync for the rest of the session and made the admin's
 *  bootstrap save rewrite both keys — burning a backup slot — on every open. */
export function markDirty(key: string): void {
    if (suppressDirtyDepth > 0) {
        // Hydration / bookkeeping, not an edit — but the store did change, so
        // the undo history takes the new state as its base.
        resyncHistoryKey(key);
        return;
    }
    if (screenshotMode) {
        // Never persisted; the DEV harness may still record to test the history.
        recordChange(key);
        return;
    }
    pending.set(key, '\x00'); // sentinel — replaced by externalReader at save time
    setDirtyFlag(key);
    recordChange(key);
    notify();
}

// ── Config that lives outside the sync stores ────────────────────────────────
// A few admin settings are owned by the adapter rather than by a store: the
// message presentation defaults live in `config.messageDefaults` because the
// adapter reads the very same datapoint to normalize payloads. Registering such a
// key here is what puts it under the global save bar — Speichern, Rückgängig,
// Ctrl+S and auto-save then treat it like any other admin edit, instead of the
// page writing itself on every keystroke with nothing to show for it.
export interface ExternalConfigKey {
    /** Write the current value. Resolve false to keep the key dirty for a retry. */
    save: () => Promise<boolean>;
    /** Drop the edit and go back to the last saved value. */
    revert: () => void;
}
const externalKeys = new Map<string, ExternalConfigKey>();

/** Idempotent per key — the editing page re-registers on every mount. */
export function registerExternalConfigKey(key: string, handlers: ExternalConfigKey): void {
    externalKeys.set(key, handlers);
}

/**
 * Mark an external key edited. RAM-only on purpose, unlike markDirty: the value
 * itself lives in the page, so a reload drops the edit — a localStorage flag
 * would outlive it and leave the save bar armed with nothing left to write.
 */
export function markExternalDirty(key: string): void {
    if (screenshotMode) return;
    pending.set(key, '\x00');
    // The page owns the value; if it registered a history adapter for the key
    // (registerHistoryStore), this is where its edit becomes an undo step.
    recordChange(key);
    notify();
}

function notify() {
    subscribers.forEach((fn) => fn());
}

export function subscribeDirty(fn: () => void): () => void {
    subscribers.add(fn);
    return () => subscribers.delete(fn);
}

/** True if any key has unsaved edits (in-session OR carried over from a previous session). */
export function isDirty(): boolean {
    if (pending.size > 0) return true;
    for (const key of SYNC_STORE_KEYS) {
        if (hasDirtyFlag(key)) return true;
    }
    return false;
}

/** Per-key dirty check — used by useConfigSync to gate inbound stateChange echoes. */
export function isPending(key: string): boolean {
    return pending.has(key) || hasDirtyFlag(key);
}

// Tracks the value we last wrote per key, with a TTL. The echo guard suppresses
// inbound stateChange iff (a) we wrote recently AND (b) the inbound value is
// byte-identical to what we wrote — i.e. it is actually our own echo, not a
// concurrent write from another tab/device that just happens to fall inside
// the 5 s window.
const savedAtMap = new Map<string, { ts: number; value: string }>();
const SAVED_TTL_MS = 5000;
/** Per-key recency check — suppresses the echo of our own ioBroker write only
 *  when the inbound value matches what we wrote. Callers that have the inbound
 *  raw value SHOULD pass it as `incomingValue`; otherwise the check falls back
 *  to a pure TTL gate (kept for the no-arg poll-fallback path). */
export function isSavingRecently(key?: string, incomingValue?: string): boolean {
    if (key) {
        const entry = savedAtMap.get(key);
        if (!entry) return false;
        if (Date.now() - entry.ts >= SAVED_TTL_MS) {
            savedAtMap.delete(key);
            return false;
        }
        if (incomingValue !== undefined && incomingValue !== entry.value) return false;
        return true;
    }
    for (const entry of savedAtMap.values()) {
        if (Date.now() - entry.ts < SAVED_TTL_MS) return true;
    }
    return false;
}

/** No-op: managedStorage.setItem now writes to localStorage immediately. */
export function flushKey(_key: string): void {
    notify();
}

/** No-op: managedStorage.setItem now writes to localStorage immediately. */
export function saveAll(): void {
    notify();
}

export function discardPending(): void {
    pending.clear();
    originals.clear();
    for (const key of SYNC_STORE_KEYS) clearDirtyFlag(key);
    notify();
}

/** Drop the RAM bookkeeping only. The read-only frontend uses this at boot: the
 *  dirty FLAGS in the shared localStorage belong to an admin in the same browser. */
export function discardPendingRam(): void {
    pending.clear();
    originals.clear();
    notify();
}

// ── Read-only frontend next to an admin in the same browser ──────────────────
// Both share localStorage. While the admin holds unsaved edits (dirty flag), the
// frontend must still show the SAVED config — but neither overwrite the admin's
// copy nor clear its flag. Two pieces: hydrateFromValue feeds persist's
// rehydrate() a value that never touches storage, and in read-only mode setItem
// leaves a dirty key's storage alone (its value is kept in RAM for a flush).
const hydrationOverride = new Map<string, string>();
let frontendReadOnly = false;

/** Frontend boot: this tab never owns the storage copy of a key an admin edits. */
export function setFrontendReadOnly(on: boolean): void {
    frontendReadOnly = on;
}

/** True on the frontend (set at its boot), false in the editor. */
export function isFrontendReadOnly(): boolean {
    return frontendReadOnly;
}

/**
 * Hydrate a store from `raw` without writing it to localStorage. `rehydrate`
 * is the store's persist.rehydrate; getItem serves the override meanwhile.
 */
export function hydrateFromValue(key: string, raw: string, rehydrate: () => void): void {
    hydrationOverride.set(key, raw);
    try {
        rehydrate();
    } finally {
        hydrationOverride.delete(key);
    }
    // The store now differs from the storage copy on purpose — not an edit.
    resyncHistoryKey(key);
}

function adoptMerged(key: SyncStoreKey, raw: string): void {
    withSuppressedDirty(() => {
        if (key !== 'aura-group-defs' && key !== 'aura-widget-presets') {
            if (frontendReadOnly && hasDirtyFlag(key)) {
                // An admin owns the storage copy — hydrate in memory only.
                hydrationOverride.set(key, raw);
                try {
                    storeAdopter?.(key, raw);
                } finally {
                    hydrationOverride.delete(key);
                }
            } else {
                try {
                    localStorage.setItem(key, raw);
                } catch {
                    /* quota — the store still gets it below */
                }
                storeAdopter?.(key, raw);
            }
        } else {
            storeAdopter?.(key, raw);
        }
        // A retry after a lost write must send the merged value, not the old one.
        const p = pending.get(key);
        if (p !== undefined && p !== '\x00') pending.set(key, raw);
    });
    // The undo steps were recorded against the unmerged state.
    invalidateHistoryKey(key);
}

/**
 * The value to write for `key`: `local` itself, or — when another editor saved
 * since this tab's base — `local` merged onto that save. The merge is adopted into
 * the store, so this tab shows what it wrote.
 */
function mergeConcurrentEdit(key: SyncStoreKey, local: string): string {
    const base = syncedBase.get(key) ?? originals.get(key) ?? null;
    const remote = getStateFromCache(IOBROKER_STATE_MAP[key])?.val;
    if (!base || typeof remote !== 'string' || remote.length < 3) return local;
    if (remote === base || remote === local) return local;
    if (ownWrites.get(key)?.includes(rawFingerprint(remote))) return local;
    const merged = mergeConfigRaw(base, local, remote, key === 'aura-dashboard' ? fillProtectedStubs : undefined);
    if (!merged) return local;
    if (merged.conflicts > 0) {
        console.warn(
            `[persistManager] ${key}: merged with a concurrent save — ${merged.conflicts} value(s) changed on both sides, this editor's kept`,
        );
    } else {
        console.info(`[persistManager] ${key}: merged with a concurrent save`);
    }
    showRemoteNotice('merged', merged.conflicts);
    if (merged.raw !== local) adoptMerged(key, merged.raw);
    return merged.raw;
}

// ── The other side: an admin tab next to the frontend ────────────────────────
// The frontend persists an in-place edit (timer events, auto-list sync) to the
// shared storage before it saves it to ioBroker. For the admin, storage then
// already equals the incoming state change, and a dirty flag the frontend holds
// until its write is confirmed looks like the admin's own — the change was
// dropped, the admin kept its older store and its next save wrote it back
// (#758). What this tab's stores last read from or wrote to storage tells the
// two apart.
const tabStorageCopy = new Map<string, string>();

/** True when storage still holds what this tab's store last read or wrote — false
 *  once another tab in this browser wrote the key. Keys this tab never persisted
 *  count as its own. */
export function storageIsThisTabs(key: string): boolean {
    const mine = tabStorageCopy.get(key);
    return mine === undefined || mine === localStorage.getItem(key);
}

/** isPending for an admin tab's inbound gate: a dirty flag only counts when the
 *  storage copy it marks is this tab's (see storageIsThisTabs). */
export function isPendingInThisTab(key: string): boolean {
    return pending.has(key) || (hasDirtyFlag(key) && storageIsThisTabs(key));
}

export function discardPendingKey(key: string): void {
    pending.delete(key);
    originals.delete(key);
    clearDirtyFlag(key);
    notify();
}

/** The saved value a pending key had before its first edit this session (null =
 *  the key did not exist); undefined when the key is not pending. */
export function getOriginal(key: string): string | null | undefined {
    return originals.has(key) ? originals.get(key) : undefined;
}

/**
 * After a reload the RAM original is gone while the dirty flag survives. The
 * persisted undo history brings the original back, so an undo that lands on the
 * saved value is recognised as clean (backToSaved) after the reload as well.
 */
export function seedOriginal(key: string, value: string | null): void {
    if (!originals.has(key) && (pending.has(key) || hasDirtyFlag(key))) originals.set(key, value);
}

export function revertAll(rehydrateFns: Array<() => void>): void {
    // One history entry for the whole revert — "discard everything" is itself
    // undoable. The rehydrate below writes localStorage's value back unchanged,
    // so managedStorage cannot see the change; the group compares the stores.
    historyGroup(() => revertAllInner(rehydrateFns), 'discard');
}

function revertAllInner(rehydrateFns: Array<() => void>): void {
    // External keys restore themselves — their value never went through
    // localStorage, so the loop below cannot reach it.
    externalKeys.forEach((handlers, key) => {
        if (pending.has(key)) handlers.revert();
    });
    // Restore each pending key to its pre-edit value, if we still have the
    // original (originals is RAM-only; F5 wipes it). Then clear dirty flags.
    originals.forEach((orig, key) => {
        try {
            if (orig === null) localStorage.removeItem(key);
            else localStorage.setItem(key, orig);
        } catch {
            /* quota */
        }
        clearDirtyFlag(key);
    });
    // Also clear any dirty flag we don't have an original for (cross-session
    // unsaved edits) — revert intent is "back to last-saved", which is whatever
    // ioBroker still has; next loadConfigFromIoBroker will pull it.
    for (const key of SYNC_STORE_KEYS) clearDirtyFlag(key);
    pending.clear();
    originals.clear();
    rehydrateFns.forEach((fn) => fn());
    notify();
}

/** Read raw value for a key: externalReader (if registered) → pending → localStorage */
function getRaw(key: SyncStoreKey): string | null {
    const external = externalReaders.get(key)?.();
    if (external !== undefined && external !== null) return external;
    const p = pending.get(key);
    if (p && p !== '\x00') return p;
    return localStorage.getItem(key) ?? null;
}

function buildBackupEntry(): Record<string, unknown> {
    const entry: Record<string, unknown> = {
        [BACKUP_TS_KEY]: new Date().toISOString(),
        [BACKUP_VERSION_KEY]: appVersion,
    };
    SYNC_STORE_KEYS.forEach((key) => {
        // A vetoed value is not what ioBroker holds — back up the stored one, so a
        // backup never preserves the loss it was refused for (#800).
        if (saveVetoes.get(key)?.()) {
            const stored = getStateFromCache(IOBROKER_STATE_MAP[key])?.val;
            if (typeof stored === 'string') entry[key] = stored;
            return;
        }
        const val = getRaw(key);
        if (val !== null) entry[key] = val;
    });
    return entry;
}

/** Public snapshot of all sync stores in the auto-backup payload shape.
 *  Used by the manual "download backup" button so its files match the auto-backup
 *  format and can be restored through applyBackupPayload. */
export function buildBackupPayload(): Record<string, unknown> {
    return buildBackupEntry();
}

// ── Change detail diffing ─────────────────────────────────────────────────────
// Minimal structural shapes for the dashboard store payload. Kept local (not
// imported from dashboardStore) to avoid a module cycle; only the fields we
// diff are typed.
interface WidgetLite {
    id?: string;
    type?: string;
    title?: string;
    datapoint?: string;
    gridPos?: { x?: number; y?: number; w?: number; h?: number };
    options?: { echartSeries?: unknown[] } & Record<string, unknown>;
}
interface TabLite {
    id?: string;
    name?: string;
    widgets?: WidgetLite[];
}
interface SectionLite {
    id?: string;
    name?: string;
    tabs?: TabLite[];
}
interface LayoutLite {
    id?: string;
    name?: string;
    sections?: SectionLite[];
}

type RawChange = { kind: string; label?: string };

function parseLayouts(raw: string): LayoutLite[] | null {
    try {
        const obj = JSON.parse(raw) as { state?: { layouts?: unknown } };
        const layouts = obj?.state?.layouts;
        return Array.isArray(layouts) ? (layouts as LayoutLite[]) : null;
    } catch {
        return null;
    }
}

function widgetLabel(w: WidgetLite): string {
    return (w.title && w.title.trim()) || w.type || 'Widget';
}

function gridChanged(a?: WidgetLite['gridPos'], b?: WidgetLite['gridPos']): boolean {
    return a?.x !== b?.x || a?.y !== b?.y || a?.w !== b?.w || a?.h !== b?.h;
}

// True when anything other than gridPos differs (title, datapoint, options…).
function widgetEdited(a: WidgetLite, b: WidgetLite): boolean {
    if (a === b) return false;
    // Reference check first: a grid drop re-emits every widget of the tab as a
    // fresh object whose fields are the very same references, only gridPos is
    // new. Stringifying each of them would put the whole config through
    // JSON.stringify twice on every drop — and this runs in the undo history
    // right after the pointer is released.
    const ra = a as Record<string, unknown>;
    const rb = b as Record<string, unknown>;
    const ka = Object.keys(ra);
    if (ka.length === Object.keys(rb).length && ka.every((k) => k === 'gridPos' || ra[k] === rb[k])) return false;
    return JSON.stringify({ ...a, gridPos: undefined }) !== JSON.stringify({ ...b, gridPos: undefined });
}

// Scan all option keys (except echartSeries, handled with nicer wording) for
// array values whose length changed → a list item was added/removed. Type-
// agnostic, so any widget that stores a list in options benefits with no rule.
function optionArrayDelta(
    before: Record<string, unknown> | undefined,
    after: Record<string, unknown> | undefined,
): { added: boolean; removed: boolean } {
    const bo = before ?? {};
    const ao = after ?? {};
    let added = false;
    let removed = false;
    new Set([...Object.keys(bo), ...Object.keys(ao)]).forEach((k) => {
        if (k === 'echartSeries') return;
        const bv = bo[k];
        const av = ao[k];
        if (Array.isArray(bv) && Array.isArray(av) && bv.length !== av.length) {
            if (av.length > bv.length) added = true;
            else removed = true;
        }
    });
    return { added, removed };
}

function diffWidgets(before: WidgetLite[], after: WidgetLite[], out: RawChange[]): void {
    const beforeById = new Map(before.filter((w) => w.id).map((w) => [w.id, w]));
    const afterById = new Map(after.filter((w) => w.id).map((w) => [w.id, w]));
    after.forEach((w) => {
        if (w.id && !beforeById.has(w.id)) out.push({ kind: 'widget-added', label: widgetLabel(w) });
    });
    before.forEach((w) => {
        if (w.id && !afterById.has(w.id)) out.push({ kind: 'widget-removed', label: widgetLabel(w) });
    });
    after.forEach((wa) => {
        const wb = wa.id ? beforeById.get(wa.id) : undefined;
        if (!wb) return;
        if (gridChanged(wb.gridPos, wa.gridPos)) out.push({ kind: 'widget-moved', label: widgetLabel(wa) });
        if (!widgetEdited(wb, wa)) return; // only gridPos changed (or nothing)
        const label = widgetLabel(wa);
        let specific = false;
        if ((wb.datapoint ?? '') !== (wa.datapoint ?? '')) {
            out.push({ kind: 'widget-dp', label });
            specific = true;
        }
        if ((wb.title ?? '') !== (wa.title ?? '')) {
            out.push({ kind: 'widget-renamed', label });
            specific = true;
        }
        // EChart series live in options.echartSeries — a length change means a
        // series was added/removed (reordering/editing falls through to generic).
        const sb = Array.isArray(wb.options?.echartSeries) ? wb.options!.echartSeries!.length : -1;
        const sa = Array.isArray(wa.options?.echartSeries) ? wa.options!.echartSeries!.length : -1;
        if (sb !== -1 && sa !== -1 && sb !== sa) {
            out.push({ kind: sa > sb ? 'series-added' : 'series-removed', label });
            specific = true;
        }
        // Generic: any OTHER array-valued option whose length changed means a
        // list item was added/removed. Works for every widget type (autolist
        // entries, table columns, conditions, media sources…) with no per-type
        // rule — echartSeries is excluded above as it has nicer wording.
        const delta = optionArrayDelta(wb.options, wa.options);
        if (delta.added) {
            out.push({ kind: 'widget-item-added', label });
            specific = true;
        }
        if (delta.removed) {
            out.push({ kind: 'widget-item-removed', label });
            specific = true;
        }
        // Anything else (scalar options, mobileOrder/tabletOrder, type) → generic.
        if (!specific) out.push({ kind: 'widget-edited', label });
    });
}

function diffTabs(before: TabLite[], after: TabLite[], out: RawChange[]): void {
    const beforeById = new Map(before.filter((t) => t.id).map((t) => [t.id, t]));
    const afterById = new Map(after.filter((t) => t.id).map((t) => [t.id, t]));
    after.forEach((t) => {
        if (t.id && !beforeById.has(t.id)) out.push({ kind: 'tab-added', label: t.name });
    });
    before.forEach((t) => {
        if (t.id && !afterById.has(t.id)) out.push({ kind: 'tab-removed', label: t.name });
    });
    after.forEach((ta) => {
        const tb = ta.id ? beforeById.get(ta.id) : undefined;
        if (!tb) return;
        if (ta.name !== tb.name) out.push({ kind: 'tab-renamed', label: ta.name });
        diffWidgets(tb.widgets ?? [], ta.widgets ?? [], out);
    });
}

function diffSections(before: SectionLite[], after: SectionLite[], out: RawChange[]): void {
    const beforeById = new Map(before.filter((sec) => sec.id).map((sec) => [sec.id, sec]));
    const afterById = new Map(after.filter((sec) => sec.id).map((sec) => [sec.id, sec]));
    after.forEach((sec) => {
        if (sec.id && !beforeById.has(sec.id)) out.push({ kind: 'section-added', label: sec.name });
    });
    before.forEach((sec) => {
        if (sec.id && !afterById.has(sec.id)) out.push({ kind: 'section-removed', label: sec.name });
    });
    after.forEach((sa) => {
        const sb = sa.id ? beforeById.get(sa.id) : undefined;
        if (!sb) return;
        if (sa.name !== sb.name) out.push({ kind: 'section-renamed', label: sa.name });
        diffTabs(sb.tabs ?? [], sa.tabs ?? [], out);
    });
}

function diffDashboard(beforeRaw: string, afterRaw: string): RawChange[] {
    const before = parseLayouts(beforeRaw);
    const after = parseLayouts(afterRaw);
    if (!before || !after) return [];
    return diffLayouts(before, after);
}

function diffLayouts(before: LayoutLite[], after: LayoutLite[]): RawChange[] {
    const out: RawChange[] = [];
    const beforeById = new Map(before.filter((l) => l.id).map((l) => [l.id, l]));
    const afterById = new Map(after.filter((l) => l.id).map((l) => [l.id, l]));
    after.forEach((l) => {
        if (l.id && !beforeById.has(l.id)) out.push({ kind: 'layout-added', label: l.name });
    });
    before.forEach((l) => {
        if (l.id && !afterById.has(l.id)) out.push({ kind: 'layout-removed', label: l.name });
    });
    after.forEach((la) => {
        const lb = la.id ? beforeById.get(la.id) : undefined;
        if (!lb) return;
        if (la.name !== lb.name) out.push({ kind: 'layout-renamed', label: la.name });
        diffSections(lb.sections ?? [], la.sections ?? [], out);
    });
    return out;
}

// Collapse raw changes per kind: one entity → keep its label; several → count.
function aggregate(store: string, raw: RawChange[]): BackupChangeDetail[] {
    const byKind = new Map<string, RawChange[]>();
    raw.forEach((r) => {
        const list = byKind.get(r.kind);
        if (list) list.push(r);
        else byKind.set(r.kind, [r]);
    });
    const out: BackupChangeDetail[] = [];
    byKind.forEach((list, kind) => {
        if (list.length === 1) out.push({ store, kind, label: list[0].label });
        else out.push({ store, kind, count: list.length });
    });
    return out;
}

/** Structured change list between two in-memory layout trees. The undo history
 *  labels its entries with this and so shares the wording of the backup list. */
export function describeLayoutsChange(before: unknown, after: unknown): BackupChangeDetail[] {
    if (!Array.isArray(before) || !Array.isArray(after)) return [];
    return aggregate('aura-dashboard', diffLayouts(before as LayoutLite[], after as LayoutLite[]));
}

// Produce change details for one saved key. `before === undefined` means no
// pre-save value is available (e.g. after F5) → coarse store-level fallback.
function summarizeKeyChange(key: SyncStoreKey, before: string | null | undefined, after: string): BackupChangeDetail[] {
    if (key === 'aura-dashboard' && typeof before === 'string') {
        const details = aggregate(key, diffDashboard(before, after));
        if (details.length > 0) return details;
    }
    return [{ store: key, kind: 'store-changed', label: key }];
}

async function pruneOldBackups(): Promise<number> {
    const files = await readDirDirect(BACKUP_NAMESPACE, '');
    const backupFiles = files
        .filter((f) => !f.isDir && isBackupFile(f.file))
        // Filename is ISO-timestamp → newest sorts last alphabetically, reverse it.
        .sort((a, b) => b.file.localeCompare(a.file));
    if (backupFiles.length <= maxBackups) return 0;
    const toDelete = backupFiles.slice(maxBackups);
    for (const f of toDelete) {
        await deleteFileDirect(BACKUP_NAMESPACE, f.file);
        // Take the summary sidecar with it — an orphan would linger forever.
        try {
            await deleteFileDirect(BACKUP_NAMESPACE, metaFilenameFor(f.file));
        } catch {
            /* pre-sidecar backup — nothing to delete */
        }
    }
    return toDelete.length;
}

async function writeBackup(changedKeys: SyncStoreKey[] = [], details: BackupChangeDetail[] = []): Promise<void> {
    try {
        const entry = buildBackupEntry();
        entry[BACKUP_CHANGED_KEY] = changedKeys;
        entry[BACKUP_DETAILS_KEY] = details;
        const ts = String(entry[BACKUP_TS_KEY]);
        const filename = tsToFilename(ts, appVersion);
        const payload = JSON.stringify(entry);
        // Gzip+base64 before writing — a raw ~1 MB writeFile exceeds the socket.io
        // frame limit and drops the connection without acknowledging the write.
        const compressed = await gzipToBase64(payload);
        console.info(
            `[aura backup] writing ${BACKUP_NAMESPACE}/${filename} (${payload.length} → ${compressed.length} bytes gzip+base64)`,
        );
        await writeFileDirect(BACKUP_NAMESPACE, filename, compressed);
        console.info('[aura backup] write acknowledged');
        // Summary sidecar so listing the backups never has to read the payloads.
        // Best effort: without it the row simply shows no change list.
        try {
            await writeFileDirect(
                BACKUP_NAMESPACE,
                tsToMetaFilename(ts, appVersion),
                JSON.stringify({
                    [BACKUP_TS_KEY]: ts,
                    [BACKUP_VERSION_KEY]: appVersion,
                    [BACKUP_CHANGED_KEY]: changedKeys,
                    [BACKUP_DETAILS_KEY]: details,
                }),
            );
        } catch (err) {
            console.warn('[aura backup] summary sidecar write failed', err);
        }
        const pruned = await pruneOldBackups();
        if (pruned > 0) console.info(`[aura backup] pruned ${pruned} old backup file(s) (cap ${maxBackups})`);
    } catch (err) {
        console.error('[aura backup] write failed', err);
    }
}

/** Snapshot the current stores — unsaved edits included — before a restore
 *  replaces them, so the restore stays reversible from the backup list even
 *  after a reload. Shows up in the list as "state before the restore". */
export function writeSafetyBackup(): Promise<void> {
    if (screenshotMode || !groupDefsReadyForSave()) return Promise.resolve();
    return writeBackup([...SYNC_STORE_KEYS], [{ store: 'aura-dashboard', kind: 'restore-safety' }]);
}

export interface BackupFileEntry {
    ts: string;
    filename: string;
    size: number;
    // Aura version that wrote the backup. Empty for backups from before the
    // version was recorded.
    version: string;
    // Sync-store keys written in the save that produced this backup. Empty for
    // backups created before the field existed (→ UI shows nothing extra).
    changed: string[];
    // Structured per-entity changes (moved widget, renamed tab…). Empty for
    // pre-Stufe-2 backups → UI falls back to the coarse `changed` labels.
    details: BackupChangeDetail[];
}

// Reads only the small summary sidecar per backup, never the payloads — those
// are fetched on demand in loadBackupPayload. Backups written before sidecars
// existed still need their payload read, which is why that fallback is budgeted:
// the retention limit must not turn one settings-page visit into a hundred
// parallel multi-megabyte reads on the socket the config writes share.
const LEGACY_SUMMARY_READ_BUDGET = 20;
export async function listBackupFiles(): Promise<BackupFileEntry[]> {
    const files = await readDirDirect(BACKUP_NAMESPACE, '');
    const backupFiles = files
        .filter((f) => !f.isDir && isBackupFile(f.file))
        .sort((a, b) => b.file.localeCompare(a.file));
    const sidecars = new Set(files.filter((f) => !f.isDir && f.file.endsWith(BACKUP_META_SUFFIX)).map((f) => f.file));
    // Spent newest-first: map() runs every callback up to its first await in
    // order, so the budget lands on the entries the user is most likely to read.
    let legacyBudget = LEGACY_SUMMARY_READ_BUDGET;
    return Promise.all(
        backupFiles.map(async (f) => {
            const suffix = f.file.endsWith(BACKUP_FILE_SUFFIX_GZ) ? BACKUP_FILE_SUFFIX_GZ : BACKUP_FILE_SUFFIX;
            // Reverse tsToFilename: backup-2026-05-17T14-23-11-456Z-v0.66.0 →
            // ts 2026-05-17T14:23:11.456Z, version 0.66.0.
            const { ts, version: nameVersion } = parseBackupStem(f.file.slice(0, -suffix.length));
            const metaName = metaFilenameFor(f.file);
            const useSidecar = sidecars.has(metaName);
            const legacyAllowed = !useSidecar && legacyBudget > 0;
            if (legacyAllowed) legacyBudget--;
            let changed: string[] = [];
            let details: BackupChangeDetail[] = [];
            let version = nameVersion;
            try {
                const raw = useSidecar
                    ? await readFileDirect(BACKUP_NAMESPACE, metaName)
                    : legacyAllowed
                      ? await readBackupText(f.file)
                      : null;
                if (raw) {
                    const parsed = JSON.parse(raw) as Record<string, unknown>;
                    const c = parsed[BACKUP_CHANGED_KEY];
                    if (Array.isArray(c)) changed = c.filter((x): x is string => typeof x === 'string');
                    const d = parsed[BACKUP_DETAILS_KEY];
                    if (Array.isArray(d)) {
                        details = d.filter(
                            (x): x is BackupChangeDetail =>
                                !!x && typeof x === 'object' && typeof (x as BackupChangeDetail).kind === 'string',
                        );
                    }
                    const v = parsed[BACKUP_VERSION_KEY];
                    if (typeof v === 'string' && v) version = v;
                }
            } catch {
                /* unreadable/old backup — leave changed/details empty */
            }
            return { ts, filename: f.file, size: f.size, version, changed, details };
        }),
    );
}

export async function loadBackupPayload(filename: string): Promise<Record<string, unknown> | null> {
    const raw = await readBackupText(filename);
    if (!raw) return null;
    try {
        return JSON.parse(raw) as Record<string, unknown>;
    } catch (err) {
        console.warn(`[aura backup] could not parse ${filename}`, err);
        return null;
    }
}

// Write one config state and resolve true only once the ioBroker write is
// ACK-confirmed (the socket setState callback fired). Resolves false if the ack
// does not arrive within `timeoutMs` — e.g. the websocket bounced mid-write
// (issue #496: a large backup writeFile can silently drop the socket). Callers
// use the result to decide whether the key may be marked clean or must stay
// dirty for a retry, so a lost write can never be silently reverted.
async function writeStateConfirmed(id: string, raw: string, timeoutMs = 10000): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
    });
    try {
        // ack=true: these are owned config-storage blobs (current values), not
        // pending commands, so they land acknowledged rather than as an unconfirmed
        // client write that no adapter ever acks.
        return await Promise.race([setStateDirectAsync(id, raw, true).then(() => true), timeout]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

/**
 * Write store(s) to ioBroker. By default only writes keys that are dirty
 * (Fix 3 — avoids cross-browser overwrites from unrelated saves). Pass
 * `all: true` for the initial bootstrap that seeds an empty ioBroker.
 *
 * Writes are ACK-confirmed (issue #496): a key's dirty/pending state is cleared
 * ONLY after ioBroker acknowledges its write. Until then the key stays pending,
 * so a lost or reordered write (websocket bounce during the backup file-I/O
 * burst) can't be silently reverted by a reconnect getState — it stays dirty and
 * the next save/auto-save retries it. The auto-backup runs only after the writes
 * are confirmed, so its heavy gzip+writeFile+prune I/O can't compete with (and
 * drop) the config-state write frame on the shared socket.
 *
 * `only` narrows the save to the listed keys. The read-only frontend uses it so
 * an in-place widget edit (timer schedule, auto-list sync) flushes the dashboard
 * and nothing else — without it such a flush also pushes whatever this browser
 * happens to hold for theme/groups/popup-config over the admin's config.
 *
 * Returns true synchronously once the writes are dispatched; the local stores
 * already hold the new value, so callers never await it.
 */
export function saveToIoBroker({
    backup = true,
    all = false,
    only,
}: { backup?: boolean; all?: boolean; only?: SyncStoreKey[] } = {}): boolean {
    // Screenshot harness active → never write to the real ioBroker instance.
    if (screenshotMode) return false;
    // Refuse to write while group-defs is unhydrated — otherwise this save (and
    // its backup) would omit every group / panels child and a later restore
    // would bring them back empty.
    if (!groupDefsReadyForSave()) {
        console.warn(
            '[persistManager] saveToIoBroker aborted — aura-group-defs not hydrated; refusing to write incomplete config/backup',
        );
        return false;
    }
    // Let registered hooks (e.g. group-def GC) tidy stores before we snapshot, so
    // their changes are part of this save and the dirty keys they touch are picked
    // up by the targetKeys computation below.
    runPreSaveHooks();
    const now = Date.now();
    const candidates: SyncStoreKey[] = only ? SYNC_STORE_KEYS.filter((k) => only.includes(k)) : SYNC_STORE_KEYS;
    const targetKeys: SyncStoreKey[] = all ? candidates : candidates.filter(isPending);

    const changedKeys: SyncStoreKey[] = [];
    const details: BackupChangeDetail[] = [];
    // Per-key ack promises (aligned with changedKeys) — resolve true when the
    // write is confirmed, false when it timed out / the socket dropped.
    const acks: Array<Promise<boolean>> = [];
    targetKeys.forEach((key) => {
        const veto = saveVetoes.get(key)?.();
        if (veto) {
            // Not written, and not left pending either: the value cannot become
            // writable by retrying, and a key stuck dirty would keep the save bar up.
            console.error(`[persistManager] ${key} not saved — ${veto}`);
            pending.delete(key);
            clearDirtyFlag(key);
            return;
        }
        // A bootstrap (`all`) seeds an empty ioBroker — nothing to merge with.
        // A held-back remote value is dealt with here: merged below, or written
        // over on purpose by a bootstrap — either way not applied later.
        heldRemote.delete(key);
        const localRaw = getRaw(key);
        const raw = localRaw && !all ? mergeConcurrentEdit(key, localRaw) : localRaw;
        if (raw) {
            // Pre-save value for diffing. First choice is the RAM original captured
            // on edit (most accurate). It is wiped on page reload / adapter restart,
            // though — so when it's gone, fall back to the value ioBroker still holds
            // (the subscription cache = last saved). Without this fallback every save
            // made after a reload produced only the coarse "store-changed" label
            // instead of the per-entity change (e.g. "Widget X moved").
            let before = originals.has(key) ? originals.get(key) : undefined;
            if (before === undefined) {
                const cached = getStateFromCache(IOBROKER_STATE_MAP[key])?.val;
                if (typeof cached === 'string') before = cached;
            }
            // Arm the echo guard up-front so our own NEW echo is suppressed. The key
            // stays pending (dirty flag + pending map) until the write is confirmed
            // below, so the isPending() gate in useConfigSync blocks any inbound
            // value until then.
            savedAtMap.set(key, { ts: now, value: raw });
            noteOwnWrite(key, raw);
            changedKeys.push(key);
            details.push(...summarizeKeyChange(key, before, raw));
            acks.push(
                writeStateConfirmed(IOBROKER_STATE_MAP[key], raw).then((ok) => {
                    if (ok) {
                        // The server holds what this tab holds — the next merge starts here.
                        noteSyncedBase(key, raw);
                        // Confirmed landed → now safe to drop dirty/pending.
                        clearDirtyFlag(key);
                        pending.delete(key);
                    } else {
                        // Unconfirmed (socket bounce / timeout): keep the key dirty &
                        // pending so the next save/auto-save retries it and a stale
                        // server value can't win the isPending() gate (issue #496).
                        console.warn(`[persistManager] save unconfirmed for ${key} — keeping dirty for retry`);
                    }
                    notify();
                    return ok;
                }),
            );
        } else {
            pending.delete(key);
        }
    });
    // Adapter-owned keys ride along with the same save. Kept out of `acks`, which
    // the backup path indexes against changedKeys — these are not sync stores and
    // have no place in a config backup.
    externalKeys.forEach((handlers, key) => {
        if (!pending.has(key)) return;
        void Promise.resolve(handlers.save()).then((ok) => {
            // Same rule as a sync store: only a confirmed write may clear the key,
            // so a lost one stays dirty and the next save retries it.
            if (ok) pending.delete(key);
            else console.warn(`[persistManager] save unconfirmed for ${key} — keeping dirty for retry`);
            notify();
        });
    });
    originals.clear();
    notify();
    // Run the backup only AFTER the config writes are confirmed, so the heavy
    // gzip+writeFile+prune file-I/O burst can't compete with (and drop) the
    // config-state write frame on the shared websocket (issue #496). Only back up
    // the keys that actually landed.
    if (backup) {
        void Promise.all(acks).then((results) => {
            const confirmed = changedKeys.filter((_, i) => results[i] !== false);
            if (confirmed.length > 0) void writeBackup(confirmed, details);
        });
    }
    return true;
}

/**
 * Hard reset: wipe every synced config store in ioBroker *and* locally.
 *
 * The old "reset" only cleared a few localStorage keys and reloaded — but the
 * real config lives in `<ns>.config.*` states, so loadConfigFromIoBroker pulled
 * everything straight back and the widgets reappeared. Here we empty each backend
 * state (loadConfigFromIoBroker skips `raw.length < 3`, so the stores fall back to
 * defaults on the next boot) and drop all localStorage keys + dirty/pending
 * bookkeeping so nothing re-hydrates the old config.
 *
 * Backups under `<ns>.backups` are intentionally left intact as a recovery path.
 * Resolves once every backend write has been acked; the caller should reload after.
 */
export async function resetAllConfig(): Promise<void> {
    // Screenshot harness must never write to the real instance.
    if (screenshotMode) return;
    await Promise.all(
        SYNC_STORE_KEYS.map((key) => {
            // Drop local copy + any pending/dirty bookkeeping so a save can't
            // resurrect the old value before the reload completes.
            try {
                localStorage.removeItem(key);
            } catch {
                /* ignore */
            }
            clearDirtyFlag(key);
            pending.delete(key);
            originals.delete(key);
            savedAtMap.delete(key);
            // Empty the backend state (ack=true: owned config value, not a command).
            return setStateDirectAsync(IOBROKER_STATE_MAP[key], '', true);
        }),
    );
    notify();
}

export const managedStorage: StateStorage = {
    getItem: (name) => {
        const override = hydrationOverride.get(name);
        if (override !== undefined) return override;
        const value = localStorage.getItem(name);
        if (value !== null) tabStorageCopy.set(name, value);
        return value;
    },
    setItem: (name, value) => {
        // A hydration from a remote value must not land in storage (the popup
        // store's onRehydrateStorage normalises with a set() of its own).
        if (hydrationOverride.has(name)) return;
        // Read-only frontend, key dirty in the shared storage: an admin owns that
        // copy. Keep this tab's value in RAM so an in-place flush (timer, auto-list)
        // sends what this tab shows, and leave storage and flag untouched.
        if (frontendReadOnly && hasDirtyFlag(name)) {
            pending.set(name, value);
            notify();
            return;
        }
        const current = localStorage.getItem(name);
        tabStorageCopy.set(name, value);
        if (current === value) {
            // No-op write (e.g. Zustand re-persisting the same state after rehydrate).
            // While suppressing dirty (navigation write), don't disturb existing pending
            // state — there may be unsaved real edits that must remain pending.
            // Also skip when the key already has a pending edit: a redundant same-value
            // write in the same synchronous burst (e.g. HeaderSection's reset clearing
            // many keys where only the first actually changed anything) must not wipe the
            // genuine pending edit the first write just registered. Real "back to saved"
            // reverts clear pending explicitly (revertAll / discardPending) before they
            // rehydrate, so this guard never blocks them.
            if (suppressDirtyDepth === 0 && !pending.has(name)) {
                pending.delete(name);
                originals.delete(name);
                clearDirtyFlag(name);
            }
            // The store may still have changed (a rehydrate writes the string
            // it just read straight back) — keep the history's base current.
            resyncHistoryKey(name);
            notify();
            return;
        }
        // current === null means this is the very first write to this key —
        // i.e. Zustand persist initializing defaults on a fresh install. Do NOT
        // mark dirty for that, otherwise a new device with empty localStorage
        // would see _dirty=1 on every store and refuse to load remote config.
        const isInit = current === null;
        const suppress = suppressDirtyDepth > 0 || screenshotMode;
        // Landing exactly on the last saved value again (undo back to where the
        // session started, or a toggle flipped twice) leaves the key clean — not
        // "unsaved" with nothing to write.
        const backToSaved = !isInit && !suppress && originals.get(name) === value;
        try {
            localStorage.setItem(name, value);
            if (!isInit && !suppress && !backToSaved) setDirtyFlag(name);
        } catch {
            console.warn('[persistManager] localStorage quota exceeded for key:', name);
        }
        if (!isInit && !suppress) {
            if (backToSaved) {
                pending.delete(name);
                originals.delete(name);
                clearDirtyFlag(name);
            } else {
                // First edit of the session captures the saved value — unless the
                // persisted undo history already seeded it after a reload (seedOriginal).
                if (!pending.has(name) && !originals.has(name)) originals.set(name, current);
                pending.set(name, value);
            }
        }
        // A user edit feeds the undo history; navigation and hydration only move
        // its base. Not gated on isInit: zustand no longer writes defaults when the
        // key is absent, so the first edit of a never-persisted key also arrives
        // with current === null — the history tells the two apart by comparing
        // against the state it accepted last. Screenshot mode never persists, but
        // the DEV harness may record to test the history.
        if (suppressDirtyDepth === 0) recordChange(name);
        else resyncHistoryKey(name);
        notify();
    },
    removeItem: (name) => {
        try {
            localStorage.removeItem(name);
        } catch {
            /* ignore */
        }
        tabStorageCopy.delete(name);
        clearDirtyFlag(name);
        pending.delete(name);
        originals.delete(name);
        notify();
    },
};
