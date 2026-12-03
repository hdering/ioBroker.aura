/**
 * Loads config from separate ioBroker states in parallel.
 * Handles migration from the old single-blob format automatically.
 *
 * Old format: aura.0.config.dashboard contained all keys nested:
 *   { "aura-dashboard": "...", "aura-theme": "...", ... }
 * New format: each key has its own state (aura.0.config.theme etc.)
 */
import { getStateChecked, setStateDirect } from '../hooks/useIoBroker';
import {
    IOBROKER_STATE_MAP,
    type SyncStoreKey,
    hasDirtyFlag,
    clearDirtyFlag,
    hydrateFromValue,
    isScreenshotMode,
    noteSyncedBase,
    registerStoreAdopter,
} from '../store/persistManager';
import { hydrateGroupDefs, markGroupDefsHydrated } from '../store/groupDefsStore';
import { hydrateWidgetPresets, markWidgetPresetsHydrated } from '../store/widgetPresetsStore';
import { useDashboardStore } from '../store/dashboardStore';
import { useThemeStore } from '../store/themeStore';
import { useGroupStore } from '../store/groupStore';
import { useConfigStore } from '../store/configStore';
import { useGlobalSettingsStore } from '../store/globalSettingsStore';
import { usePopupConfigStore } from '../store/popupConfigStore';
import { NS } from './namespace';

type StoreKey = SyncStoreKey | 'aura-global-settings';

// What the read-only frontend last took over from ioBroker, byte for byte as
// delivered. In the same browser as an admin, storage is no yardstick for
// "already shown": the admin writes its unsaved copy there, so storage equals the
// incoming value the moment the admin saves — while this tab still shows the
// older saved state it hydrated in memory. useConfigSync compares against this.
const remoteRawSeen = new Map<string, string>();

export function rememberRemoteRaw(key: string, raw: string): void {
    remoteRawSeen.set(key, raw);
}

export function isRemoteRawSeen(key: string, raw: string): boolean {
    return remoteRawSeen.get(key) === raw;
}

/** Apply a raw JSON string for a given key to localStorage + store.
 *  Also clears the _dirty flag — values pulled from ioBroker are by definition
 *  synced. */
export function applyRaw(key: StoreKey, raw: string): void {
    if (key === 'aura-group-defs') {
        hydrateGroupDefs(raw);
        clearDirtyFlag(key);
        return;
    }
    if (key === 'aura-widget-presets') {
        hydrateWidgetPresets(raw);
        clearDirtyFlag(key);
        return;
    }
    try {
        localStorage.setItem(key, raw);
    } catch {
        /* quota — in-memory only */
    }
    clearDirtyFlag(key);
}

const PERSISTED_STORES: Record<string, { persist: { rehydrate: () => unknown } } | undefined> = {
    'aura-dashboard': useDashboardStore,
    'aura-theme': useThemeStore,
    'aura-groups': useGroupStore,
    'aura-config': useConfigStore,
    'aura-popup-config': usePopupConfigStore,
    'aura-global-settings': useGlobalSettingsStore,
};

/** Rehydrate one persisted store from what managedStorage.getItem serves. */
export function rehydrateOne(key: StoreKey): void {
    void PERSISTED_STORES[key]?.persist.rehydrate();
}

// A save merged with another editor's: show the merged value (persistManager has
// already put it into storage for the persisted stores).
registerStoreAdopter((key, raw) => {
    if (key === 'aura-group-defs') hydrateGroupDefs(raw);
    else if (key === 'aura-widget-presets') hydrateWidgetPresets(raw);
    else rehydrateOne(key);
});

/**
 * Apply a value pulled from ioBroker. `readOnly` (the frontend) protects an admin
 * in the same browser: a key carrying a dirty flag keeps its localStorage copy and
 * the flag; the store is hydrated from the remote value in memory only. The
 * RAM-only stores have no storage copy to protect.
 */
export function applyRemote(key: StoreKey, raw: string, readOnly: boolean): void {
    if (readOnly && key !== 'aura-group-defs' && key !== 'aura-widget-presets' && hasDirtyFlag(key)) {
        hydrateFromValue(key, raw, () => rehydrateOne(key));
        return;
    }
    applyRaw(key, raw);
}

/** Rehydrate all stores from localStorage / in-memory state. */
export function rehydrateAll(includeGlobalSettings = true): void {
    useDashboardStore.persist.rehydrate();
    useThemeStore.persist.rehydrate();
    useGroupStore.persist.rehydrate();
    useConfigStore.persist.rehydrate();
    usePopupConfigStore.persist.rehydrate();
    if (includeGlobalSettings) useGlobalSettingsStore.persist.rehydrate();
}

export interface ConfigLoadResult {
    /** Any store was updated. */
    changed: boolean;
    /** Every read was answered. False when one failed or timed out — the missing
     *  keys are then unknown, not empty (#800). */
    complete: boolean;
    /** Keys whose read failed — their stores still hold whatever they held before. */
    failedKeys: StoreKey[];
    /** Keys ioBroker answered with a real value. */
    presentKeys: StoreKey[];
}

/**
 * Load all config states from ioBroker in parallel.
 * Automatically migrates from old single-blob format.
 *
 * Honors per-key _dirty flags: keys with cross-session unsaved edits are
 * skipped (their localStorage value wins; saveToIoBroker will push it).
 * Pass `ignoreDirty: true` from the read-only frontend to always pull remote.
 *
 * A failed read lands in `failedKeys` and never counts as an empty state: an
 * admin that booted while the adapter restarted took "no answer" for an empty
 * config, marked the RAM-only group defs as loaded and pushed `{}` over every
 * group child (#800).
 */
export async function loadConfigFromIoBroker(
    includeGlobalSettings = false,
    { ignoreDirty = false }: { ignoreDirty?: boolean } = {},
): Promise<ConfigLoadResult> {
    // Screenshot harness controls the layout entirely — never pull the real
    // instance config, otherwise it would race with / clobber the injected demo.
    if (isScreenshotMode()) return { changed: false, complete: true, failedKeys: [], presentKeys: [] };
    const keys = Object.keys(IOBROKER_STATE_MAP) as SyncStoreKey[];
    const extraKeys: StoreKey[] = includeGlobalSettings ? [...keys, 'aura-global-settings'] : keys;

    // Load all states in parallel
    const stateIds = extraKeys.map((key) =>
        key === 'aura-global-settings' ? `${NS}.config.global-settings` : IOBROKER_STATE_MAP[key as SyncStoreKey],
    );
    const reads = await Promise.all(stateIds.map((id) => getStateChecked(id)));
    const results = reads.map((r) => r.state);
    const failedKeys = extraKeys.filter((_, i) => !reads[i].ok);
    const presentKeys = extraKeys.filter((_, i) => {
        const val = results[i]?.val;
        return val != null && String(val).length >= 3;
    });

    let changed = false;

    // Check if the dashboard state contains the old blob format
    const dashboardResult = results[stateIds.indexOf(`${NS}.config.dashboard`)];
    const dashboardRaw = dashboardResult?.val ? String(dashboardResult.val) : '';
    const isOldBlob = dashboardRaw.includes('"aura-dashboard"') || dashboardRaw.includes('"aura-theme"');

    if (isOldBlob) {
        // Migration: extract individual keys from the old blob and write to separate states
        try {
            const blob = JSON.parse(dashboardRaw) as Record<string, unknown>;
            for (const key of extraKeys) {
                // aura-group-defs is RAM-only (never written to localStorage), so a
                // page reload already wipes any unsaved edit — there is nothing to
                // preserve. Honouring its _dirty flag here would skip the load,
                // leave the store empty, and the next save would then overwrite the
                // real group children in ioBroker with {}. Always hydrate it from
                // remote; applyRaw clears the stale flag.
                if (!ignoreDirty && key !== 'aura-group-defs' && key !== 'aura-widget-presets' && hasDirtyFlag(key))
                    continue; // preserve unsaved edits
                const val = blob[key];
                if (!val) continue;
                const raw = typeof val === 'string' ? val : JSON.stringify(val);
                if (!raw || raw.length < 3) continue;
                if (ignoreDirty) rememberRemoteRaw(key, raw);
                applyRemote(key, raw, ignoreDirty);
                // Write to new separate state so next load uses new format
                const stateId =
                    key === 'aura-global-settings'
                        ? `${NS}.config.global-settings`
                        : IOBROKER_STATE_MAP[key as SyncStoreKey];
                setStateDirect(stateId, raw);
                changed = true;
            }
        } catch {
            /* ignore malformed blob */
        }
    } else {
        // New format: each result maps directly to its key
        for (let i = 0; i < extraKeys.length; i++) {
            const key = extraKeys[i];
            // aura-group-defs is RAM-only: see note above. Skipping it on a dirty
            // flag empties the group-children store and lets the next save clobber
            // ioBroker with {}. Always hydrate it from remote.
            if (!ignoreDirty && key !== 'aura-group-defs' && key !== 'aura-widget-presets' && hasDirtyFlag(key))
                continue; // preserve unsaved edits
            const state = results[i];
            if (!state?.val) continue;
            const raw = String(state.val);
            if (!raw || raw.length < 3) continue;
            if (ignoreDirty) rememberRemoteRaw(key, raw);
            noteSyncedBase(key, raw);
            const current =
                key === 'aura-group-defs' || key === 'aura-widget-presets' ? null : localStorage.getItem(key);
            if (current === raw) continue;
            applyRemote(key, raw, ignoreDirty);
            changed = true;
        }
    }

    // Rehydrate from storage — except the keys applyRemote hydrated in memory:
    // their storage copy is the admin's unsaved one and must not win back.
    if (changed) {
        for (const key of extraKeys) {
            if (ignoreDirty && key !== 'aura-group-defs' && key !== 'aura-widget-presets' && hasDirtyFlag(key))
                continue;
            rehydrateOne(key);
        }
    }
    return { changed, complete: failedKeys.length === 0, failedKeys, presentKeys };
}

/**
 * The RAM-only stores (group defs, widget presets) refuse to save until they
 * count as loaded. A value from ioBroker already did that in applyRaw; this
 * flips the flag for the remaining case: ioBroker answered and holds nothing
 * (first-time user). A failed read leaves the flag alone — "no answer" is not
 * "empty", and taking it for empty let the next save write `{}` (#800). A
 * malformed value also stays unloaded, so it is never saved over.
 */
export function settleRamStores(result: ConfigLoadResult): void {
    const answeredEmpty = (key: StoreKey) => !result.failedKeys.includes(key) && !result.presentKeys.includes(key);
    if (answeredEmpty('aura-group-defs')) markGroupDefsHydrated();
    if (answeredEmpty('aura-widget-presets')) markWidgetPresetsHydrated();
}

/**
 * loadConfigFromIoBroker + settleRamStores, repeated while reads fail (adapter
 * restarting after an update, socket bouncing). Resolves with the first complete
 * result, or with the last one once the attempts are used up — the keys that
 * never answered then stay unloaded and block their saves.
 */
export async function loadConfigUntilComplete(
    includeGlobalSettings = false,
    opts: { ignoreDirty?: boolean } = {},
    { attempts = 10, delayMs = 3000 }: { attempts?: number; delayMs?: number } = {},
): Promise<ConfigLoadResult> {
    for (let i = 1; ; i++) {
        const result = await loadConfigFromIoBroker(includeGlobalSettings, opts);
        settleRamStores(result);
        if (result.complete) return result;
        if (i >= attempts) {
            console.error(
                `[configLoader] config load still incomplete after ${i} attempts (${result.failedKeys.join(', ')}) — saves of these keys stay blocked`,
            );
            return result;
        }
        console.warn(`[configLoader] config load incomplete (${result.failedKeys.join(', ')}) — retrying`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
}
