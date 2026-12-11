/**
 * One walk over every place a widget can live — dashboard tabs, popup views and the
 * group definitions reachable from either — shared by the broken-reference check
 * (hooks/useBrokenDpRefs) and the datapoint search & replace (utils/dpReplace, #681).
 *
 * Pure on purpose: no store, no hook, no i18n. The caller hands in the three config
 * trees, so the same walk can run in a unit test and in the adapter bundle.
 */
import type { WidgetConfig } from '../types';
import type { DashboardLayout } from '../store/dashboardStore';
import type { PopupView } from '../store/popupConfigStore';
import { hostsGroupDef } from './groupTypes';

export interface ConfigTrees {
    layouts: DashboardLayout[];
    defs: Record<string, WidgetConfig[]>;
    views: PopupView[];
}

/** Where a widget is stored — enough to write a changed copy back. */
export type WidgetAddr =
    | { store: 'dashboard'; layoutId: string; sectionId: string; tabId: string }
    | { store: 'groupDefs'; defId: string }
    | { store: 'popups'; viewId: string };

export interface WidgetSite {
    widget: WidgetConfig;
    addr: WidgetAddr;
    /** Where the top-level widget hosting this one sits — equals `addr` for top-level widgets. */
    host: WidgetAddr;
    /** Human-readable place, e.g. "Layout / Tab · in Gruppe". */
    location: string;
    /** Deep link into the editor that focuses the top-level host of this widget. */
    routeTo?: string;
    /**
     * Set for the children of a device card definition (#743): the child is listed
     * once per card, and `{{dp}}` & co. resolve against that card. Several sites may
     * therefore share one stored widget — writers dedupe by addr + widget id.
     */
    card?: WidgetConfig;
}

/**
 * Every widget with its storage address. Group definitions no dashboard or popup
 * widget reaches any more (orphans, collected on the next save) are left out: they
 * can neither be located nor fixed by the user.
 */
export function collectWidgetSites({ layouts, defs, views }: ConfigTrees): WidgetSite[] {
    const out: WidgetSite[] = [];

    // A defId is hosted by a group/panels widget on a tab or in a popup, possibly
    // nested inside other defs. The editor can only focus a *top-level* widget, so
    // every reachable defId maps back to its top-level host. First-wins keeps the
    // deep link stable when a def is referenced twice and doubles as cycle guard.
    type ParentLoc = { parent: WidgetConfig; route: string; locationPrefix: string; host: WidgetAddr };
    const defIdToParent = new Map<string, ParentLoc>();
    const cardDefs = new Set<string>();

    const mapDefTree = (defId: string, loc: ParentLoc): void => {
        if (!defId || defIdToParent.has(defId)) return;
        defIdToParent.set(defId, loc);
        for (const child of defs[defId] ?? []) {
            if (hostsGroupDef(child)) mapDefTree(child.options!.defId as string, loc);
        }
    };

    const visitTop = (w: WidgetConfig, addr: WidgetAddr, location: string, route: string): void => {
        if (hostsGroupDef(w)) {
            mapDefTree(w.options!.defId as string, { parent: w, route, locationPrefix: location, host: addr });
        }
        if (w.type === 'devicecard' && hostsGroupDef(w)) {
            const defId = w.options.defId as string;
            cardDefs.add(defId);
            const where = `${location} · in ${w.title || w.type}`;
            for (const child of defs[defId] ?? []) {
                out.push({
                    widget: child,
                    addr: { store: 'groupDefs', defId },
                    host: addr,
                    location: where,
                    routeTo: route,
                    card: w,
                });
            }
        }
        out.push({ widget: w, addr, host: addr, location, routeTo: route });
    };

    for (const l of layouts) {
        const multiSection = l.sections.length > 1;
        for (const sec of l.sections) {
            const prefix = multiSection ? `${l.name} / ${sec.name} / ` : `${l.name} / `;
            for (const tab of sec.tabs) {
                for (const w of tab.widgets) {
                    const route = `/admin/editor?layout=${encodeURIComponent(l.id)}&tab=${encodeURIComponent(tab.id)}&focus=${encodeURIComponent(w.id)}`;
                    visitTop(
                        w,
                        { store: 'dashboard', layoutId: l.id, sectionId: sec.id, tabId: tab.id },
                        `${prefix}${tab.name}`,
                        route,
                    );
                }
            }
        }
    }

    for (const v of views) {
        const location = `Popup ${v.name || v.id}`;
        for (const w of v.widgets) {
            const route = `/admin/popups/${encodeURIComponent(v.id)}?focus=${encodeURIComponent(w.id)}`;
            visitTop(w, { store: 'popups', viewId: v.id }, location, route);
        }
    }

    for (const [defId, children] of Object.entries(defs)) {
        const parentLoc = defIdToParent.get(defId);
        if (!parentLoc) continue; // orphaned def
        if (cardDefs.has(defId)) continue; // listed per card above
        const location = `${parentLoc.locationPrefix} · in ${parentLoc.parent.title || parentLoc.parent.type}`;
        for (const w of children) {
            out.push({
                widget: w,
                addr: { store: 'groupDefs', defId },
                host: parentLoc.host,
                location,
                routeTo: parentLoc.route,
            });
        }
    }
    return out;
}

/** List widgets whose `options.entries[].id` is a datapoint id. */
const ENTRY_ID_TYPES = new Set(['list', 'autolist']);

/**
 * Is `key` a field that holds one datapoint id? `datapoint`, `dp`, `datapointId`
 * (chart series), and anything ending in `Dp`, `Datapoint` or `DpId`
 * (`statusDp`, `humidityDatapoint`, custom cells' `statusDpId`).
 */
export function isDpKey(key: string): boolean {
    return (
        key === 'datapoint' ||
        key === 'dp' ||
        key === 'datapointId' ||
        key.endsWith('Dp') ||
        key.endsWith('Datapoint') ||
        key.endsWith('DpId')
    );
}

export type DpPath = (string | number)[];

/**
 * Calls `fn` for every string field of `widget` that holds a datapoint id: the
 * widget datapoint, every DP-named key anywhere in its options, and the row ids of
 * list widgets (separator rows excluded). Values are passed as stored — placeholders and `?path` included.
 */
export function forEachDpField(widget: WidgetConfig, fn: (path: DpPath, value: string) => void): void {
    if (typeof widget.datapoint === 'string') fn(['datapoint'], widget.datapoint);
    const entryIds = ENTRY_ID_TYPES.has(widget.type);

    const walk = (obj: unknown, path: DpPath): void => {
        if (!obj || typeof obj !== 'object') return;
        if (Array.isArray(obj)) {
            obj.forEach((item, i) => walk(item, [...path, i]));
            return;
        }
        for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
            const here = [...path, key];
            if (typeof val === 'string') {
                if (isDpKey(key)) fn(here, val);
            } else if (val && typeof val === 'object') {
                walk(val, here);
            }
        }
    };
    walk(widget.options, ['options']);

    if (entryIds && Array.isArray(widget.options?.entries)) {
        (widget.options.entries as unknown[]).forEach((e, i) => {
            const entry = e as { id?: unknown; divider?: unknown } | null;
            // A separator row carries a synthetic id (`divider:<n>`), no datapoint.
            if (entry?.divider === true) return;
            const id = entry?.id;
            if (typeof id === 'string') fn(['options', 'entries', i, 'id'], id);
        });
    }
}

/** `['options','rows',2,'dp']` → `options.rows[2].dp` */
export function formatDpPath(path: DpPath): string {
    return path.reduce<string>((acc, p) => (typeof p === 'number' ? `${acc}[${p}]` : acc ? `${acc}.${p}` : p), '');
}
