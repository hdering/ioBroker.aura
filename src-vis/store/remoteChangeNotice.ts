/**
 * "Someone else changed the config" — the hint in the admin save bar.
 *
 *   applied — another session saved, this editor had nothing unsaved and now
 *             shows the new state.
 *   held    — another session saved while this editor has unsaved edits; the
 *             change waits and is merged on the next save (or applied on discard).
 *   merged  — this editor's save was merged with another session's.
 *
 * Plain module with a listener set (no store imports) — persistManager and
 * useConfigSync both raise it.
 */
import { useSyncExternalStore } from 'react';

export type RemoteNoticeKind = 'applied' | 'held' | 'merged';
export interface RemoteNotice {
    kind: RemoteNoticeKind;
    /** merged: values both sessions changed (this editor's kept). */
    conflicts: number;
    /** Distinguishes two notices of the same kind (restarts the hide timer). */
    seq: number;
}

let current: RemoteNotice | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

export function showRemoteNotice(kind: RemoteNoticeKind, conflicts = 0): void {
    current = { kind, conflicts, seq: ++seq };
    emit();
}

export function clearRemoteNotice(): void {
    if (!current) return;
    current = null;
    emit();
}

export function getRemoteNotice(): RemoteNotice | null {
    return current;
}

function subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

export function useRemoteNotice(): RemoteNotice | null {
    return useSyncExternalStore(subscribe, getRemoteNotice, getRemoteNotice);
}
