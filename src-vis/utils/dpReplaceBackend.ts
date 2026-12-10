/**
 * Datapoint search & replace (#681), adapter side.
 *
 * Timer and countdown mirror their config into `<stateBaseId>.config`, which the
 * adapter schedules from — but only while the widget is rendered somewhere. A
 * replace run from the admin overview renders nothing, so the adapter would keep
 * switching the old datapoint. On save, the published copy of every widget the run
 * touched gets the same mapping; ids the saved widget no longer holds (undo,
 * discard) are left alone.
 */
import type { WidgetConfig } from '../types';
import { getStateDirect, setStateConfirmed } from '../hooks/useIoBroker';
import { remapPublished, widgetStrings, type DpHit, type ReplaceQuery } from './dpReplace';

/** widget id → the queries applied to it since the last save. */
const pending = new Map<string, ReplaceQuery[]>();

/** Remember the widgets an applied run changed. Cheap — the work happens on save. */
export function notePublishedConfigs(hits: DpHit[], query: ReplaceQuery): void {
    for (const h of hits) {
        const list = pending.get(h.widgetId) ?? [];
        if (!list.some((q) => q.from === query.from && q.to === query.to && q.mode === query.mode)) list.push(query);
        pending.set(h.widgetId, list);
    }
}

/** Saved state of every widget, wherever it lives. */
function findWidget(trees: WidgetConfig[][], id: string): WidgetConfig | undefined {
    for (const list of trees) {
        const w = list.find((x) => x.id === id);
        if (w) return w;
    }
    return undefined;
}

/**
 * Bring the adapter's copies in line after a save. `widgetLists` = every widget list
 * of the saved config (tabs, group definitions, popup views).
 */
export async function flushPublishedConfigs(widgetLists: WidgetConfig[][]): Promise<void> {
    if (pending.size === 0) return;
    const jobs = [...pending.entries()];
    pending.clear();
    await Promise.all(
        jobs.map(async ([widgetId, queries]) => {
            const w = findWidget(widgetLists, widgetId);
            const base = w?.options?.stateBaseId;
            if (!w || typeof base !== 'string' || !base) return;
            const stateId = `${base}.config`;
            const st = await getStateDirect(stateId).catch(() => null);
            if (typeof st?.val !== 'string' || !st.val) return;
            let parsed: unknown;
            try {
                parsed = JSON.parse(st.val);
            } catch {
                return;
            }
            const next = remapPublished(parsed, queries, widgetStrings(w));
            if (next !== parsed) await setStateConfirmed(stateId, JSON.stringify(next), false);
        }),
    );
}
