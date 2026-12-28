import type { WidgetConfig } from '../types';
import type { DashboardLayout } from '../store/dashboardStore';
import { useDashboardStore } from '../store/dashboardStore';
import { useGroupDefsStore } from '../store/groupDefsStore';
import { useConfigStore } from '../store/configStore';
import { useAutoHeightStore } from '../store/autoHeightStore';
import { usePopupConfigStore } from '../store/popupConfigStore';
import { historyGroup } from '../store/editHistory';
import { verticalCompact } from './gridCompact';
import { groupRows, isFramelessGroup, withContentHeights } from './groupLayout';
import { hostsGroupDef } from './groupTypes';
import { collapsibleWidget } from './widgetCollapse';
import { hasExpandedHeaderItems } from './headerItems';
import { copyWidget, freshWidgetId } from './widgetCopy';
import { createWidgetMirror, findDashboardWidget, mirrorTargetWidgetId } from './mirrorSource';

// "Kopieren / Verschieben …" (#1066): move or copy a widget between tabs, groups
// (in any tab, nested ones included) and custom popup views — or place a live
// mirror of it there. Everything here
// works on the stores directly — a target group in another tab is not mounted,
// so nothing can rely on GroupWidget's own handlers for it.

export type RelocateMode = 'move' | 'copy' | 'mirror';

/** Where a widget lives or goes. */
export type RelocateLoc =
    | { kind: 'tab'; layoutId: string; sectionId: string; tabId: string }
    | { kind: 'group'; defId: string; hostId: string; hostType: string }
    | { kind: 'view'; viewId: string };

/** One node of the target tree: a tab or a container widget inside it. */
export interface RelocateNode {
    key: string;
    loc: RelocateLoc;
    /** Tab name or the container's title ('' = untitled, see `ordinal`). */
    title: string;
    /** 1-based position among the untitled-able containers of its parent — for "Gruppe 3". */
    ordinal: number;
    /** Hosts referencing the same def (shared children), 1 for a plain group. */
    sharedCount: number;
    children: RelocateNode[];
}

export interface RelocateSection {
    layoutId: string;
    sectionId: string;
    layoutName: string;
    sectionName: string;
    tabs: RelocateNode[];
}

type Defs = Record<string, WidgetConfig[]>;

/** A container's position in the dashboard: who hosts it and where the host sits. */
interface DefHost {
    host: WidgetConfig;
    /** Container holding the host widget. */
    parent: { kind: 'tab'; layoutId: string; sectionId: string; tabId: string } | { kind: 'group'; defId: string };
    /** Layout/section whose grid settings the host is drawn with. */
    layoutId: string;
    sectionId: string;
}

/** Every def → every widget hosting it, across all layouts. Nested defs are walked once each. */
export function indexDefHosts(layouts: DashboardLayout[], defs: Defs): Map<string, DefHost[]> {
    const out = new Map<string, DefHost[]>();
    const walked = new Set<string>();
    const visit = (w: WidgetConfig, parent: DefHost['parent'], layoutId: string, sectionId: string) => {
        if (!hostsGroupDef(w)) return;
        const defId = w.options.defId;
        const list = out.get(defId) ?? [];
        list.push({ host: w, parent, layoutId, sectionId });
        out.set(defId, list);
        if (walked.has(defId)) return;
        walked.add(defId);
        for (const c of defs[defId] ?? []) visit(c, { kind: 'group', defId }, layoutId, sectionId);
    };
    for (const l of layouts)
        for (const sec of l.sections)
            for (const t of sec.tabs)
                for (const w of t.widgets)
                    visit(w, { kind: 'tab', layoutId: l.id, sectionId: sec.id, tabId: t.id }, l.id, sec.id);
    return out;
}

/**
 * Defs reachable from `widget` itself (its own children, grandchildren …). With
 * `layouts` also through widget mirrors on the way: a mirror of the widget placed
 * in such a def would end up showing itself.
 */
export function ownDefIds(widget: WidgetConfig, defs: Defs, layouts?: DashboardLayout[]): Set<string> {
    const out = new Set<string>();
    const walk = (w: WidgetConfig) => {
        const targetId = layouts && mirrorTargetWidgetId(w);
        const target = targetId ? findDashboardWidget(layouts, targetId) : undefined;
        if (target) {
            if (target.type !== 'mirror') walk(target);
            return;
        }
        if (!hostsGroupDef(w) || out.has(w.options.defId)) return;
        out.add(w.options.defId);
        for (const c of defs[w.options.defId] ?? []) walk(c);
    };
    walk(widget);
    return out;
}

/** Tree of every tab and every container widget in it, grouped by layout · section. */
export function buildRelocateTree(layouts: DashboardLayout[], defs: Defs): RelocateSection[] {
    const hosts = indexDefHosts(layouts, defs);
    const containerNodes = (widgets: WidgetConfig[], seen: Set<string>): RelocateNode[] => {
        const nodes: RelocateNode[] = [];
        let ordinal = 0;
        for (const w of widgets) {
            if (!hostsGroupDef(w)) continue;
            ordinal++;
            const defId = w.options.defId;
            // A def that already appears on this path (cycle) is not expanded again.
            const nested = seen.has(defId) ? [] : containerNodes(defs[defId] ?? [], new Set([...seen, defId]));
            nodes.push({
                key: `g:${w.id}:${defId}`,
                loc: { kind: 'group', defId, hostId: w.id, hostType: w.type },
                title: w.title?.trim() ?? '',
                ordinal,
                sharedCount: hosts.get(defId)?.length ?? 1,
                children: nested,
            });
        }
        return nodes;
    };
    const out: RelocateSection[] = [];
    for (const l of layouts)
        for (const sec of l.sections)
            out.push({
                layoutId: l.id,
                sectionId: sec.id,
                layoutName: l.name,
                sectionName: sec.name,
                tabs: sec.tabs.map((t, i) => ({
                    key: `t:${l.id}:${t.id}`,
                    loc: { kind: 'tab', layoutId: l.id, sectionId: sec.id, tabId: t.id },
                    title: t.name,
                    ordinal: i + 1,
                    sharedCount: 1,
                    children: containerNodes(t.widgets, new Set()),
                })),
            });
    return out;
}

/**
 * Where the widget with this id lives. A group child is looked up in the defs,
 * a tab widget in the tabs — the active tab first, since a repaired id may
 * still exist twice across tabs.
 */
export function findWidgetLoc(
    widgetId: string,
    opts: { inGroup: boolean; activeLayoutId?: string; activeTabId?: string },
): RelocateLoc | null {
    const layouts = useDashboardStore.getState().layouts;
    const defs = useGroupDefsStore.getState().defs;
    if (opts.inGroup) {
        const hosts = indexDefHosts(layouts, defs);
        for (const [defId, list] of hosts) {
            if (!(defs[defId] ?? []).some((c) => c.id === widgetId)) continue;
            const h = list[0];
            return { kind: 'group', defId, hostId: h.host.id, hostType: h.host.type };
        }
        return null;
    }
    let fallback: RelocateLoc | null = null;
    for (const l of layouts)
        for (const sec of l.sections)
            for (const t of sec.tabs) {
                if (!t.widgets.some((w) => w.id === widgetId)) continue;
                const loc: RelocateLoc = { kind: 'tab', layoutId: l.id, sectionId: sec.id, tabId: t.id };
                if (l.id === opts.activeLayoutId && t.id === opts.activeTabId) return loc;
                fallback ??= loc;
            }
    return fallback;
}

/** The widget as stored at `loc` — the frame's prop may lag a write behind. */
export function widgetAt(loc: RelocateLoc, widgetId: string): WidgetConfig | undefined {
    if (loc.kind === 'group') return useGroupDefsStore.getState().defs[loc.defId]?.find((c) => c.id === widgetId);
    if (loc.kind === 'view')
        return usePopupConfigStore
            .getState()
            .views.find((v) => v.id === loc.viewId)
            ?.widgets.find((w) => w.id === widgetId);
    const layout = useDashboardStore.getState().layouts.find((l) => l.id === loc.layoutId);
    for (const sec of layout?.sections ?? []) {
        const tab = sec.tabs.find((t) => t.id === loc.tabId);
        if (tab) return tab.widgets.find((w) => w.id === widgetId);
    }
    return undefined;
}

export function sameLoc(a: RelocateLoc | null, b: RelocateLoc | null): boolean {
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === 'tab' && b.kind === 'tab') return a.layoutId === b.layoutId && a.tabId === b.tabId;
    if (a.kind === 'group' && b.kind === 'group') return a.defId === b.defId;
    if (a.kind === 'view' && b.kind === 'view') return a.viewId === b.viewId;
    return false;
}

/** Why the widget cannot be mirrored: it is a mirror itself, or a mirror cannot find it (tab-level sources only). */
export function mirrorUnavailable(widget: WidgetConfig, source: RelocateLoc | null): 'isMirror' | 'notOnTab' | null {
    if (widget.type === 'mirror') return 'isMirror';
    return source?.kind === 'tab' ? null : 'notOnTab';
}

export type RelocateBlock = 'here' | 'self' | 'onlyGroups' | null;

/** Why a target cannot take the widget in this mode, or null when it can. */
export function relocateBlock(
    target: RelocateLoc,
    ctx: { widgetId: string; ownDefs: Set<string>; source: RelocateLoc | null; mode: RelocateMode },
): RelocateBlock {
    if (target.kind === 'group') {
        if (target.hostId === ctx.widgetId || ctx.ownDefs.has(target.defId)) return 'self';
        if (target.hostType !== 'group') return 'onlyGroups';
    }
    if (ctx.mode === 'move' && sameLoc(target, ctx.source)) return 'here';
    return null;
}

// ── Group heights ──────────────────────────────────────────────────────────────

interface GridMetrics {
    cellSize: number;
    margin: number;
    padding: number;
}

/** Grid metrics of a layout/section: section → layout → global, as useEffectiveSettings. */
export function gridMetricsFor(layoutId: string, sectionId: string): GridMetrics {
    const global = useConfigStore.getState().frontend;
    const layout = useDashboardStore.getState().layouts.find((l) => l.id === layoutId);
    const ls = layout?.settings;
    const ss = layout?.sections.find((s) => s.id === sectionId)?.settings;
    return {
        cellSize: ss?.gridRowHeight ?? ls?.gridRowHeight ?? global.gridRowHeight ?? 20,
        margin: ss?.gridGap ?? ls?.gridGap ?? global.gridGap ?? 10,
        padding: ss?.widgetPadding ?? ls?.widgetPadding ?? global.widgetPadding ?? 16,
    };
}

/**
 * Outer rows a group needs for these children — the editor's hug (see Dashboard).
 * Header height and content heights come from the last measurement when the group
 * was on screen; the fallbacks in groupRows cover a group never shown yet.
 */
export function groupHugRows(host: WidgetConfig, children: WidgetConfig[], g: GridMetrics): number {
    if (children.length === 0) return host.gridPos.h;
    const frameless = isFramelessGroup(host.options);
    const { heights, groupHeaders } = useAutoHeightStore.getState();
    const fitted = withContentHeights(children, heights, g.padding, g.cellSize, g.margin, frameless);
    const packed = verticalCompact(fitted);
    const maxBottom = Math.max(...packed.map((c) => c.gridPos.y + c.gridPos.h));
    const o = host.options ?? {};
    const showTitle = o.showTitle !== false;
    const hasHeader =
        (showTitle && !!host.title) ||
        o.showIcon !== false ||
        !!o.groupSwitch ||
        collapsibleWidget(host.type, o, { editMode: true }) ||
        hasExpandedHeaderItems(o);
    return groupRows(
        maxBottom,
        hasHeader,
        showTitle && !!host.title,
        g.cellSize,
        g.margin,
        groupHeaders[host.id],
        frameless,
    );
}

function setHostHeight(h: DefHost, rows: number): void {
    if (rows === h.host.gridPos.h) return;
    const gridPos = { ...h.host.gridPos, h: rows };
    if (h.parent.kind === 'tab') {
        useDashboardStore.getState().updateWidgetInLayoutTab(h.parent.layoutId, h.parent.tabId, h.host.id, { gridPos });
        return;
    }
    const { defs, setDef } = useGroupDefsStore.getState();
    const list = defs[h.parent.defId] ?? [];
    setDef(
        h.parent.defId,
        list.map((c) => (c.id === h.host.id ? { ...c, gridPos } : c)),
    );
}

/**
 * New children for a def and the host heights that follow — the same rules as
 * GroupWidget: a group that receives a widget grows to its new hug (never
 * shrinks), one that loses a widget follows its hug down unless the user had
 * stretched it taller (#680).
 */
function writeDef(defId: string, next: WidgetConfig[], role: 'add' | 'remove'): void {
    const { defs, setDef } = useGroupDefsStore.getState();
    const prev = defs[defId] ?? [];
    setDef(defId, next);
    const hosts =
        indexDefHosts(useDashboardStore.getState().layouts, useGroupDefsStore.getState().defs).get(defId) ?? [];
    for (const h of hosts) {
        // Panels and device cards size themselves differently — only groups hug.
        if (h.host.type !== 'group' || h.host.options?.autoShrink) continue;
        const g = gridMetricsFor(h.layoutId, h.sectionId);
        const stored = h.host.gridPos.h;
        const hugNext = groupHugRows(h.host, next, g);
        if (role === 'add') {
            if (hugNext > stored) setHostHeight(h, hugNext);
        } else if (next.length > 0) {
            const stretched = stored > groupHugRows(h.host, prev, g);
            setHostHeight(h, stretched ? Math.max(stored, hugNext) : hugNext);
        }
    }
}

/** Append a widget at the bottom of a group's children, keeping its size. */
export function appendChild(children: WidgetConfig[], widget: WidgetConfig): WidgetConfig[] {
    const maxY = children.reduce((m, c) => Math.max(m, c.gridPos.y + c.gridPos.h), 0);
    return verticalCompact([
        ...children,
        { ...widget, gridPos: { x: 0, y: maxY, w: widget.gridPos.w ?? 2, h: widget.gridPos.h ?? 2 } },
    ]);
}

function removeFrom(source: RelocateLoc, widgetId: string): void {
    if (source.kind === 'tab') {
        useDashboardStore.getState().removeWidgetFromLayoutTab(source.layoutId, source.tabId, widgetId);
    } else if (source.kind === 'group') {
        const children = useGroupDefsStore.getState().defs[source.defId] ?? [];
        writeDef(source.defId, verticalCompact(children.filter((c) => c.id !== widgetId)), 'remove');
    }
}

function addTo(target: RelocateLoc, widget: WidgetConfig): void {
    if (target.kind === 'tab') {
        const { addWidgetToLayoutTab } = useDashboardStore.getState();
        addWidgetToLayoutTab(target.layoutId, target.tabId, { ...widget, gridPos: { ...widget.gridPos, y: 9999 } });
    } else if (target.kind === 'group') {
        const children = useGroupDefsStore.getState().defs[target.defId] ?? [];
        writeDef(target.defId, appendChild(children, widget), 'add');
    } else {
        usePopupConfigStore
            .getState()
            .addWidgetToView(target.viewId, { ...widget, gridPos: { ...widget.gridPos, y: 9999 } });
    }
}

/**
 * Move, copy or mirror `widget` from `source` to `target` — one undo step. A move keeps
 * the id (references to the widget stay valid), except into a popup view, whose
 * widgets carry their own `pw-` ids. A copy is a self-contained clone (nested
 * group defs included). A mirror stays linked to `widget` and shows it live.
 */
export function relocateWidget(args: {
    widget: WidgetConfig;
    source: RelocateLoc | null;
    target: RelocateLoc;
    mode: RelocateMode;
}): boolean {
    const { widget, source, target, mode } = args;
    const defs = useGroupDefsStore.getState().defs;
    const layouts = useDashboardStore.getState().layouts;
    const ownDefs = ownDefIds(widget, defs, mode === 'mirror' ? layouts : undefined);
    const block = relocateBlock(target, { widgetId: widget.id, ownDefs, source, mode });
    if (block) return false;
    if (mode === 'move' && !source) return false;
    if (mode === 'mirror' && mirrorUnavailable(widget, source)) return false;
    historyGroup(
        () => {
            const toView = target.kind === 'view';
            const placed =
                mode === 'mirror'
                    ? createWidgetMirror(widget, freshWidgetId(toView ? 'pw-' : undefined))
                    : mode === 'copy'
                      ? copyWidget(widget, toView ? freshWidgetId('pw-') : undefined)
                      : toView
                        ? { ...widget, id: freshWidgetId('pw-') }
                        : widget;
            // Remove first: a move within one container list must not see the widget twice.
            if (mode === 'move' && source) removeFrom(source, widget.id);
            addTo(target, placed);
        },
        mode === 'move' ? 'Widget verschieben' : mode === 'mirror' ? 'Widget spiegeln' : 'Widget kopieren',
    );
    return true;
}
