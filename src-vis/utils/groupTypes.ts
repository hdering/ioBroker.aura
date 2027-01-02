import type { WidgetConfig } from '../types';

/**
 * Widget types drawn by GroupWidget: the group itself and the device card (#743),
 * which is a group whose children resolve `{{dp}}` against the card's datapoint and
 * whose children are shared by every copy of the card. Everything that treats a
 * group's frame, header, height or editor specially asks this.
 */
export function isGroupType(type: string | undefined): boolean {
    return type === 'group' || type === 'devicecard';
}

/** Types whose children live in the groupDefsStore under `options.defId`. */
export const DEF_HOST_TYPES: ReadonlySet<string> = new Set(['group', 'panels', 'devicecard']);

/** The widget keeps its children under a group def (`options.defId`). */
export function hostsGroupDef<T extends Pick<WidgetConfig, 'type' | 'options'>>(
    w: T | undefined,
): w is T & { options: NonNullable<T['options']> & { defId: string } } {
    return !!w && DEF_HOST_TYPES.has(w.type) && typeof w.options?.defId === 'string' && !!w.options.defId;
}

/**
 * Every child of a group / panels / device card, nested groups included
 * (depth-first). Each def is visited once, so shared or cyclic defs are safe.
 */
export function collectGroupChildren(
    widget: Pick<WidgetConfig, 'type' | 'options'>,
    defs: Record<string, WidgetConfig[]>,
): WidgetConfig[] {
    const out: WidgetConfig[] = [];
    const visited = new Set<string>();
    const walk = (w: Pick<WidgetConfig, 'type' | 'options'>): void => {
        if (!hostsGroupDef(w) || visited.has(w.options.defId)) return;
        visited.add(w.options.defId);
        for (const child of defs[w.options.defId] ?? []) {
            out.push(child);
            walk(child);
        }
    };
    walk(widget);
    return out;
}

type GcWidgets = { widgets?: WidgetConfig[] };
type GcStubFlags = { pinProtected?: boolean; accessProtected?: boolean };
type GcLayout = {
    sections?: Array<GcWidgets & GcStubFlags & { tabs?: Array<GcWidgets & GcStubFlags> }>;
};

/** Collect all defIds reachable from a widget list (recursively follows nested groups). */
export function collectDefIds(
    widgets: WidgetConfig[] | undefined,
    defs: Record<string, WidgetConfig[]>,
    out: Set<string>,
): void {
    for (const w of widgets ?? []) {
        if (hostsGroupDef(w)) {
            const defId = w.options.defId;
            if (!out.has(defId)) {
                out.add(defId);
                if (defs[defId]) collectDefIds(defs[defId], defs, out);
            }
        }
    }
}

/**
 * True when the editor holds a protected view only as the adapter's redacted stub
 * (`pinProtected`, `accessProtected` for a view restricted to some users (#1091), or
 * a section tab marked `_vaultKeep`): its widgets — and the group widgets among
 * them — are in the server-side vault, not here.
 */
export function holdsProtectedStub(layouts: GcLayout[], views: GcWidgets[]): boolean {
    const isStub = (n: GcStubFlags | undefined) => !!(n?.pinProtected || n?.accessProtected);
    const stubWidget = (ws: WidgetConfig[] | undefined) => (ws ?? []).some((w) => isStub(w as GcStubFlags | undefined));
    for (const l of layouts) {
        for (const sec of l.sections ?? []) {
            if (isStub(sec)) return true;
            for (const tab of sec.tabs ?? []) {
                if (isStub(tab) || (tab as { _vaultKeep?: boolean })._vaultKeep) return true;
                if (stubWidget(tab.widgets)) return true;
            }
        }
    }
    return views.some((v) => stubWidget(v.widgets));
}

/**
 * The group defs no widget references any more — across every dashboard tab AND
 * popup view, nested groups included. Empty (prune nothing) when nothing is loaded
 * yet, or while a protected view is only a stub: a group inside it would look
 * orphaned, and its children were deleted on the next save (reported from use).
 */
export function orphanGroupDefIds(
    defs: Record<string, WidgetConfig[]>,
    layouts: GcLayout[],
    views: GcWidgets[],
): string[] {
    if (Object.keys(defs).length === 0) return [];
    // Safety net: if neither store has loaded yet, every def would look orphaned.
    if (layouts.length === 0 && views.length === 0) return [];
    if (holdsProtectedStub(layouts, views)) return [];
    const referenced = new Set<string>();
    for (const l of layouts) {
        for (const sec of l.sections ?? []) {
            for (const tab of sec.tabs ?? []) collectDefIds(tab.widgets, defs, referenced);
        }
    }
    for (const v of views) collectDefIds(v.widgets, defs, referenced);
    return Object.keys(defs).filter((id) => !referenced.has(id));
}
