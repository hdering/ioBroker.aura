import { useCallback, useEffect, useRef } from 'react';
import { getStateDirect, getStateFromCache, revalidateItself, subscribeStateDirect } from './useIoBroker';
import { NS } from '../utils/namespace';
import { useDashboardStore, type DashboardLayout } from '../store/dashboardStore';
import { accessEntries } from '../store/accessStore';
import { accessNodesOf, inflateAccessLayouts } from '../utils/accessContent';
import { hydrateGroupDefs } from '../store/groupDefsStore';
import { hydrateWidgetPresets } from '../store/widgetPresetsStore';
import {
    isPendingInThisTab,
    isSavingRecently,
    storageIsThisTabs,
    discardPendingKey,
    hasDirtyFlag,
    noteSyncedBase,
    isForeignValue,
    markRemoteHeld,
    takeReleasedRemote,
    subscribeDirty,
    IOBROKER_STATE_MAP,
    isScreenshotMode,
    type SyncStoreKey,
} from '../store/persistManager';
import { applyRemote, isRemoteRawSeen, rehydrateAll, rememberRemoteRaw } from '../utils/configLoader';
import { invalidateHistoryKey } from '../store/editHistory';
import { carryProtectedContent, requestVaultRefresh } from '../utils/protectedCarryOver';
import { showRemoteNotice } from '../store/remoteChangeNotice';

/** True when this key's storage copy belongs to an admin with unsaved edits. */
function adminOwnsStorage(key: SyncStoreKey, readOnly: boolean): boolean {
    return readOnly && key !== 'aura-group-defs' && key !== 'aura-widget-presets' && hasDirtyFlag(key);
}

/** Apply one state value received from ioBroker to localStorage + stores. */
export function applyOneState(key: SyncStoreKey, raw: string, readOnly: boolean): boolean {
    if (!raw || raw.length < 3) return false;
    // Screenshot harness owns the config — never let inbound ioBroker state
    // (subscription or poll) overwrite the seeded demo layout.
    if (isScreenshotMode()) return false;
    // Only reached when the key holds no unsaved edits here: the store takes (or
    // already shows) this value, so a later save merges against it.
    noteSyncedBase(key, raw);

    if (key === 'aura-group-defs') {
        hydrateGroupDefs(raw);
        return true;
    }
    if (key === 'aura-widget-presets') {
        hydrateWidgetPresets(raw);
        return true;
    }

    // Preserve in-memory navigation state (activeLayoutId / per-layout
    // activeSectionId / per-section activeTabId) for the dashboard key — it is
    // flushed directly to localStorage and must not be overwritten by a slightly
    // stale remote copy.
    let remoteStr = raw;
    let carried = false;
    if (key === 'aura-dashboard') {
        try {
            const parsed = JSON.parse(remoteStr) as Record<string, unknown>;
            const current = useDashboardStore.getState();
            if (parsed.state && typeof parsed.state === 'object') {
                const state = parsed.state as Record<string, unknown>;
                state.activeLayoutId = current.activeLayoutId;
                if (Array.isArray(state.layouts)) {
                    state.layouts = (state.layouts as Array<Record<string, unknown>>).map((l) => {
                        const cur = current.layouts.find((cl) => cl.id === (l as { id: string }).id);
                        if (!cur) return l;
                        const sections = Array.isArray(l.sections)
                            ? (l.sections as Array<Record<string, unknown>>).map((sec) => {
                                  const curSec = cur.sections.find((cs) => cs.id === (sec as { id: string }).id);
                                  return curSec ? { ...sec, activeTabId: curSec.activeTabId } : sec;
                              })
                            : l.sections;
                        return { ...l, activeSectionId: cur.activeSectionId, sections };
                    });
                    // The editor holds PIN-protected views with their content; the
                    // adapter's redacted copy would empty them until the vault merge
                    // refills them, unmounting every widget in between (#740).
                    if (!readOnly) carried = carryProtectedContent(state.layouts as unknown[], current.layouts);
                    // Restricted views (#1091): fill their stubs before the store takes the
                    // copy, so a remote update does not unmount them on the way.
                    // The editor's own copy wins over the cached vault read (it may hold
                    // what was just saved); then the vault is read again.
                    const own = readOnly ? {} : accessNodesOf(current.layouts);
                    const before = state.layouts;
                    state.layouts = inflateAccessLayouts(state.layouts as unknown as DashboardLayout[], {
                        ...accessEntries(),
                        ...own,
                    }) as unknown as Array<Record<string, unknown>>;
                    if (!readOnly && state.layouts !== before && Object.keys(own).length) carried = true;
                }
                parsed.state = state;
                remoteStr = JSON.stringify(parsed);
            }
        } catch {
            /* leave remoteStr unchanged */
        }
    }

    if (readOnly) {
        // The frontend: "already applied" is what this tab took over last, never
        // what storage holds — in the same browser that is the admin's copy, and
        // it equals the incoming value exactly when the admin has just saved.
        if (isRemoteRawSeen(key, raw)) return false;
        rememberRemoteRaw(key, raw);
        applyRemote(key, remoteStr, true);
        return true;
    }
    // The carried content is this editor's; content another device saved is only in
    // the vault — read it even when the filled copy equals ours and is skipped below.
    if (carried) requestVaultRefresh();
    // Storage equal to the incoming value only means "already shown" when this tab
    // put it there — the frontend in the same browser writes its edit to storage
    // before saving it (#758).
    if (remoteStr === localStorage.getItem(key) && storageIsThisTabs(key)) return false;
    applyRemote(key, remoteStr, readOnly);
    return true;
}

/**
 * Subscribes to each config state individually and polls every 30 s as fallback.
 * Each key is gated independently (per-key dirty + per-key isSavingRecently),
 * so an unrelated dirty key in this tab no longer blocks pushes for other keys.
 *
 * `ignoreDirty: true` disables the dirty guard entirely — used by the read-only
 * frontend, where local "dirty" comes only from navigation state and remote
 * should always win.
 */
export function useConfigSync(
    connected: boolean,
    configLoaded: React.MutableRefObject<boolean>,
    opts: { ignoreDirty?: boolean } = {},
): void {
    const ignoreDirty = opts.ignoreDirty ?? false;

    // 1. Subscribe to each state — immediate push on stateChange
    useEffect(() => {
        const unsubs = (Object.entries(IOBROKER_STATE_MAP) as [SyncStoreKey, string][]).map(([key, stateId]) => {
            // The config load and the poll below read these — not the reconnect pass.
            revalidateItself(stateId);
            return subscribeStateDirect(stateId, (state) => {
                if (!state?.val || !configLoaded.current) return;
                const incoming = String(state.val);
                if (!ignoreDirty && isPendingInThisTab(key)) {
                    holdBack(key, incoming);
                    return;
                }
                // Suppress only the byte-identical echo of our own recent write —
                // a different value within the TTL is a concurrent write from
                // another tab/device and MUST be applied (otherwise editing a
                // widget in one tab right after saving in another tab loses the
                // change because it falls inside the 5 s window).
                if (isSavingRecently(key, incoming)) return;
                const foreign = isForeignValue(key, incoming);
                if (applyOneState(key, incoming, ignoreDirty)) {
                    if (!ignoreDirty && foreign && !isSavingRecently(key)) showRemoteNotice('applied');
                    // Hydrated in memory for an admin's key: storage and its flag
                    // stay the admin's; a rehydrate would put that copy back.
                    if (adminOwnsStorage(key, ignoreDirty)) return;
                    // include global settings so a live change to defaultDecimals
                    // (etc.) reaches the store, not just localStorage — otherwise
                    // it only takes effect after a reload.
                    rehydrateAll(true);
                    discardPendingKey(key);
                    // Someone else's save — undo entries for this key no longer
                    // have a base to stand on.
                    invalidateHistoryKey(key);
                }
            });
        });
        // A change held back while this tab had unsaved edits: once the edits are
        // discarded (a save merges it instead), take it over now — the poll will
        // not fetch a value it has already cached.
        const unsubDirty = ignoreDirty
            ? () => {}
            : subscribeDirty(() => {
                  const released = takeReleasedRemote();
                  if (released.length === 0) return;
                  // After the discard has rehydrated its stores.
                  queueMicrotask(() => applyReleasedRemote(released));
              });
        return () => {
            unsubs.forEach((u) => u());
            unsubDirty();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 2. Polling every 30 s — fallback for HTTPS/proxy setups, and the catch-up after
    //    a reconnect. Asks the adapter's info.configRevision (the ts of each config
    //    state, a few bytes) and reads only the states that changed: a full read was
    //    the whole config.dashboard every 30 s on every device (#882). Without the
    //    revision (older adapter) every key is read as before.
    //    group-defs excluded from polling (large, RAM-only, subscription is sufficient).
    const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const poll = useCallback(async () => {
        if (!configLoaded.current) return;
        const revision = parseRevision((await getStateDirect(`${NS}.info.configRevision`))?.val);
        const pollKeys = (Object.keys(IOBROKER_STATE_MAP) as SyncStoreKey[])
            .filter((k) => k !== 'aura-group-defs' && k !== 'aura-widget-presets')
            // A key with unsaved edits is still read when the revision says it
            // changed — not applied, but cached: the save merges against it.
            .filter((k) => ignoreDirty || !isPendingInThisTab(k) || !!revision)
            .filter((k) => {
                if (!revision) return true;
                const id = IOBROKER_STATE_MAP[k];
                const ts = revision[id.slice(NS.length + 1)];
                return ts !== undefined && ts !== getStateFromCache(id)?.ts;
            });
        if (pollKeys.length === 0) return;
        Promise.all(
            pollKeys.map((key) =>
                getStateDirect(IOBROKER_STATE_MAP[key]).then((state) => {
                    if (!state?.val) return null;
                    const incoming = String(state.val);
                    if (!ignoreDirty && isPendingInThisTab(key)) {
                        holdBack(key, incoming);
                        return null;
                    }
                    // Same value-aware guard as the subscribe path: only skip if this
                    // is exactly our own recent write echoing back.
                    if (isSavingRecently(key, incoming)) return null;
                    const foreign = isForeignValue(key, incoming);
                    if (!applyOneState(key, incoming, ignoreDirty)) return null;
                    if (!ignoreDirty && foreign && !isSavingRecently(key)) showRemoteNotice('applied');
                    return key;
                }),
            ),
        ).then((results) => {
            const appliedKeys = results.filter(
                (k): k is Exclude<SyncStoreKey, 'aura-group-defs' | 'aura-widget-presets'> =>
                    k !== null && !adminOwnsStorage(k, ignoreDirty),
            );
            if (appliedKeys.length > 0) {
                // include global settings — see subscribe path above.
                rehydrateAll(true);
                appliedKeys.forEach((k) => discardPendingKey(k));
                appliedKeys.forEach((k) => invalidateHistoryKey(k));
            }
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const wasConnected = useRef(false);
    useEffect(() => {
        if (pollingRef.current) clearInterval(pollingRef.current);
        if (!connected) {
            pollingRef.current = null;
            return;
        }
        // Back online: whatever changed meanwhile (the reconnect pass skips these).
        // Not on the first connect — the config load reads everything then.
        if (wasConnected.current) void poll();
        wasConnected.current = true;
        pollingRef.current = globalThis.setInterval(poll, 30_000);
        return () => {
            if (pollingRef.current) {
                clearInterval(pollingRef.current);
                pollingRef.current = null;
            }
        };
    }, [connected, poll]);
}

/**
 * An inbound value this tab cannot take now (it has unsaved edits for the key).
 * Another session's save is remembered for the discard path and announced; the
 * echoes of this tab's own save (full or PIN-redacted) are not.
 */
export function holdBack(key: SyncStoreKey, incoming: string): void {
    if (!isForeignValue(key, incoming)) return;
    markRemoteHeld(key);
    if (!isSavingRecently(key)) showRemoteNotice('held');
}

/** Take over the cached server value of held-back keys whose edits are gone. */
export function applyReleasedRemote(released: string[]): void {
    let applied = false;
    for (const key of released as SyncStoreKey[]) {
        const val = getStateFromCache(IOBROKER_STATE_MAP[key])?.val;
        if (typeof val !== 'string' || !isForeignValue(key, val)) continue;
        if (isPendingInThisTab(key)) continue;
        if (applyOneState(key, val, false)) {
            rehydrateAll(true);
            discardPendingKey(key);
            invalidateHistoryKey(key);
            applied = true;
        }
    }
    if (applied) showRemoteNotice('applied');
}

/** info.configRevision → { 'config.dashboard': ts, … }; null when missing or garbled. */
function parseRevision(val: unknown): Record<string, number> | null {
    if (typeof val !== 'string' || !val) return null;
    try {
        const parsed = JSON.parse(val) as unknown;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, number>)
            : null;
    } catch {
        return null;
    }
}
