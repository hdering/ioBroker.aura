import { useSyncExternalStore } from 'react';

/**
 * Whether the admin's first config load from ioBroker has finished. That load
 * replaces the dashboard store wholesale, navigation pointers included (the saved
 * activeTabId is the tab edited last) — a deep link applied before it is undone
 * by it (#1112), so the editor applies its link again once this turns true.
 */
let loaded = false;
const listeners = new Set<() => void>();

export function markAdminConfigLoaded(): void {
    if (loaded) return;
    loaded = true;
    listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

export function useAdminConfigLoaded(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => loaded,
        () => loaded,
    );
}
