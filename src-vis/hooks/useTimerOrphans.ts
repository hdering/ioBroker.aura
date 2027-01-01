import { useCallback, useEffect, useRef, useState } from 'react';
import { useDashboardStore } from '../store/dashboardStore';
import { useGroupDefsStore } from '../store/groupDefsStore';
import { usePopupConfigStore } from '../store/popupConfigStore';
import { isDirty, subscribeDirty } from '../store/persistManager';
import { healthChecksSuppressed } from './healthChecks';
import { getStateChecked, sendToDirect } from './useIoBroker';
import { timerBackendKey } from '../utils/publishTimerConfig';
import { FREE_ITEMS_STATE, parseFreeItems } from '../utils/automationFreeItems';
import { instanceBase } from '../utils/templateInstanceKey';
import { NS } from '../utils/namespace';
import type { WidgetConfig } from '../types';

/** Walk all widgets we know about (dashboard layouts, group definitions, popup
 *  views) and apply `visit` to each. Single source of truth for "every widget
 *  that currently exists in the app config". */
function visitAllWidgets(visit: (w: WidgetConfig) => void): void {
    const layouts = useDashboardStore.getState().layouts;
    for (const l of layouts)
        for (const sec of l.sections) for (const tab of sec.tabs) for (const w of tab.widgets) visit(w);
    const defs = useGroupDefsStore.getState().defs;
    for (const children of Object.values(defs)) for (const w of children) visit(w);
    const views = usePopupConfigStore.getState().views;
    for (const v of views) for (const w of v.widgets) visit(w);
}

export interface OrphanItem {
    id: string;
    name: string;
}

/** Timers created in the Schaltzentrale (#1096) live in config.automations, not on a
 *  tab — without them every such timer looks orphaned and "Aufräumen" would delete its
 *  schedule (#1127). Null when the read failed: then nothing may count as orphaned. */
async function readFreeTimerKeys(): Promise<Set<string> | null> {
    const r = await getStateChecked(FREE_ITEMS_STATE);
    if (!r.ok) return null;
    const keys = new Set<string>();
    for (const w of parseFreeItems(r.state?.val)) {
        const k = timerBackendKey(w);
        if (k) keys.add(k);
    }
    return keys;
}

async function fetchRemoteItems(command: 'listTimers' | 'listLists' | 'listPanels'): Promise<OrphanItem[]> {
    const r = await sendToDirect<{ ok: boolean; items?: OrphanItem[]; widgetIds?: string[] }>(NS, command, {});
    if (r && typeof r === 'object') {
        const items = (r as { items?: OrphanItem[] }).items;
        if (Array.isArray(items))
            return items.map((it) => ({ id: String(it.id || ''), name: String(it.name || '') })).filter((it) => it.id);
        // Backward compatibility: older adapter only returned widgetIds.
        const ids = (r as { widgetIds?: string[] }).widgetIds;
        if (Array.isArray(ids)) return ids.map((id) => ({ id: String(id), name: '' }));
    }
    return [];
}

export interface OrphansState {
    timer: OrphanItem[];
    list: OrphanItem[];
    panel: OrphanItem[];
    loading: boolean;
    refresh: () => Promise<void>;
    cleanup: () => Promise<{ ok: number; fail: number }>;
}

export function useTimerOrphans(): OrphansState {
    const [timer, setTimer] = useState<OrphanItem[]>([]);
    const [list, setList] = useState<OrphanItem[]>([]);
    const [panel, setPanel] = useState<OrphanItem[]>([]);
    const [loading, setLoading] = useState(false);

    const refresh = useCallback(async () => {
        if (healthChecksSuppressed()) {
            setTimer([]);
            setList([]);
            setPanel([]);
            return;
        }
        // Group / device card children live only in RAM and arrive with the config
        // load. Before that every timer inside a group looks orphaned — and
        // "Aufräumen" would delete it (#788). The effect below re-runs on hydration.
        if (!useGroupDefsStore.getState().hydrated) return;
        setLoading(true);
        try {
            const [remoteTimer, remoteList, remotePanel, freeTimer] = await Promise.all([
                fetchRemoteItems('listTimers'),
                fetchRemoteItems('listLists'),
                fetchRemoteItems('listPanels'),
                readFreeTimerKeys(),
            ]);
            // Collected after the fetch, so a config load that landed meanwhile counts.
            const knownTimer = new Set<string>();
            const knownList = new Set<string>();
            const knownPanel = new Set<string>();
            visitAllWidgets((w) => {
                const tKey = timerBackendKey(w);
                if (tKey) knownTimer.add(tKey);
                // A status overview publishes to lists.<id> as well (#798).
                if (w.type === 'list' || w.type === 'autolist' || w.type === 'statusoverview') knownList.add(w.id);
                if (w.type === 'panels') knownPanel.add(w.id);
            });
            // Per-device schedules of a shared popup / device card timer (#778) belong to their base.
            for (const k of freeTimer ?? []) knownTimer.add(k);
            setTimer(freeTimer ? remoteTimer.filter((it) => !knownTimer.has(instanceBase(it.id))) : []);
            setList(remoteList.filter((it) => !knownList.has(it.id)));
            setPanel(remotePanel.filter((it) => !knownPanel.has(it.id)));
        } finally {
            setLoading(false);
        }
    }, []);

    const cleanup = useCallback(async () => {
        if (!useGroupDefsStore.getState().hydrated) return { ok: 0, fail: 0 };
        let ok = 0;
        let fail = 0;
        const send = async (command: 'deleteTimer' | 'deleteList' | 'deletePanel', widgetId: string) => {
            const r = await sendToDirect<{ ok: boolean }>(NS, command, { widgetId });
            if (r && typeof r === 'object' && 'ok' in r && (r as { ok: boolean }).ok) ok++;
            else fail++;
        };
        for (const it of timer) await send('deleteTimer', it.id);
        for (const it of list) await send('deleteList', it.id);
        for (const it of panel) await send('deletePanel', it.id);
        await refresh();
        return { ok, fail };
    }, [timer, list, panel, refresh]);

    const hydrated = useGroupDefsStore((s) => s.hydrated);
    useEffect(() => {
        if (hydrated) void refresh();
    }, [refresh, hydrated]);

    // Refresh when dirty → clean transitions (user just saved).
    const wasDirtyRef = useRef(isDirty());
    useEffect(() => {
        return subscribeDirty(() => {
            const now = isDirty();
            if (wasDirtyRef.current && !now) void refresh();
            wasDirtyRef.current = now;
        });
    }, [refresh]);

    return { timer, list, panel, loading, refresh, cleanup };
}
