import { create } from 'zustand';
import { useDashboardStore } from './dashboardStore';
import { isFrontendReadOnly, withSuppressedDirty } from './persistManager';
import { inflateAccessLayouts, stripAccessLayouts } from '../utils/accessContent';
import type { AccessMe } from '../utils/pinApi';

/**
 * Visibility per ioBroker user (#1091), the browser side.
 *
 * `entries` holds the content of the restricted sections and tabs this page may
 * show: for the frontend what /api/aura/access/content allowed its viewer, for
 * the editor everything /api/aura/vault holds. Kept in memory only. Whenever the
 * dashboard store holds a stub that has content here — after a remote update, a
 * rehydrate, or when the content arrives — the stub is filled in. The frontend
 * writes the store to localStorage without that content (dashboardStore
 * partialize), so it never outlives the page.
 *
 * `me` is the viewer as the adapter sees it: user, read-only, start layout.
 */
interface AccessState {
    me: AccessMe | null;
    /** The API answered at least once (or is known to be missing). */
    loaded: boolean;
    /** The first read of the content is over (answered, missing or failed). */
    contentLoaded: boolean;
    entries: Record<string, unknown>;
    /** When the last write was stopped because the viewer is read-only (ms). */
    blockedAt: number;
    setMe: (me: AccessMe | null) => void;
    setEntries: (entries: Record<string, unknown>) => void;
    noteBlocked: () => void;
}

export const useAccessStore = create<AccessState>((set) => ({
    me: null,
    loaded: false,
    contentLoaded: false,
    entries: {},
    blockedAt: 0,
    setMe: (me) => set({ me, loaded: true }),
    setEntries: (entries) => set({ entries }),
    noteBlocked: () => set({ blockedAt: Date.now() }),
}));

/** `true` when this device or user is not asked for the named PIN `code` (#1100). */
export function isPinExempt(me: AccessMe | null, code: string | undefined | null): boolean {
    return !!code && !!me && me.exempt.includes(code);
}

/**
 * Fill every stub of the dashboard store that has content (no-op when none).
 * `fresh`: the content itself changed — the frontend first turns what it shows
 * back into stubs, so a view this viewer lost is gone at once and a changed one
 * shows its new state. The editor never does: its copy may hold unsaved edits.
 */
export function applyAccessContent(fresh = false): void {
    const { entries } = useAccessStore.getState();
    const cur = useDashboardStore.getState().layouts;
    const base = fresh && isFrontendReadOnly() ? stripAccessLayouts(cur) : cur;
    const next = inflateAccessLayouts(base, entries);
    if (next === cur) return;
    // Content arriving is no edit: no dirty flag, no undo step.
    withSuppressedDirty(() => useDashboardStore.setState({ layouts: next }));
}

let installed = false;

/** Keep the store filled — once per page, from the first caller on. */
export function installAccessContent(): void {
    if (installed) return;
    installed = true;
    useDashboardStore.subscribe((s, prev) => {
        if (s.layouts !== prev.layouts) applyAccessContent();
    });
    useAccessStore.subscribe((s, prev) => {
        if (s.entries !== prev.entries) applyAccessContent(true);
    });
}

/** The cached entries, for useConfigSync to fill an incoming config before it is applied. */
export function accessEntries(): Record<string, unknown> {
    return useAccessStore.getState().entries;
}
