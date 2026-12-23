// Visibility per ioBroker user (#1091), the frontend half of
// lib/security/accessSplit.js. The adapter keeps a restricted section or tab out
// of `config.dashboard` and leaves a stub (`accessProtected`, hidden, empty); the
// content comes from /api/aura/access/content (frontend: what this viewer may
// see) or /api/aura/vault (editor: everything). These helpers put it into the
// layouts and take it out again before the store is written to localStorage.

import type { AccessRule, DashboardLayout, Section, Tab } from '../store/dashboardStore';
import type { WidgetConfig } from '../types';

/** Same keys as the adapter (accessSplit.sectionKey / tabKey). */
export const accessSectionKey = (sectionId: string): string => `section:${sectionId}`;
export const accessTabKey = (sectionId: string, tabId: string): string => `tab:${sectionId}:${tabId}`;
export const accessWidgetKey = (sectionId: string, tabId: string, widgetId: string): string =>
    `widget:${sectionId}:${tabId}:${widgetId}`;

/** Where a widget sits — all its stub keeps (accessSplit WIDGET_PLACE_FIELDS). */
const WIDGET_PLACE_FIELDS = [
    'gridPos',
    'layout',
    'mobileOrder',
    'tabletOrder',
    'tabletCol',
    'tabletWide',
    'mobileCol',
    'mobileWide',
    'tabletBandCols',
    'mobileBandCols',
    'tabletBandWidths',
    'mobileBandWidths',
] as const;

function widgetStub(w: WidgetConfig): WidgetConfig {
    const out: Record<string, unknown> = { id: w.id, type: w.type, title: '', datapoint: '', accessProtected: true };
    for (const f of WIDGET_PLACE_FIELDS) if (w[f] !== undefined) out[f] = w[f];
    return out as unknown as WidgetConfig;
}

/** The tab with every widget stub that has content in `entries` filled; same tab when none. */
function fillWidgets(tab: Tab, sectionId: string, entries: Record<string, unknown>): Tab {
    const widgets = tab.widgets ?? [];
    if (!widgets.some((w) => isAccessStub(w))) return tab;
    let changed = false;
    const next = widgets.map((w) => {
        if (!isAccessStub(w)) return w;
        const node = entries[accessWidgetKey(sectionId, tab.id, w.id)] as WidgetConfig | undefined;
        if (!node || typeof node !== 'object') return w;
        changed = true;
        return { ...node };
    });
    return changed ? { ...tab, widgets: next } : tab;
}

/** Does this section/tab carry a rule? Empty lists are none. */
export function hasAccessRule(node: { access?: AccessRule } | null | undefined): boolean {
    const a = node?.access;
    return !!a && ((a.users?.length ?? 0) > 0 || (a.groups?.length ?? 0) > 0);
}

/** The node is a stub whose content only some users get. */
export function isAccessStub(node: { accessProtected?: boolean } | null | undefined): boolean {
    return node?.accessProtected === true;
}

function sectionStub(sec: Section): Section {
    return {
        id: sec.id,
        slug: sec.id,
        name: '',
        hidden: true,
        accessProtected: true,
        tabs: [],
        activeTabId: '',
    } as Section;
}

function tabStub(tab: Tab): Tab {
    return {
        id: tab.id,
        slug: tab.id,
        name: '',
        hidden: true,
        disabled: true,
        accessProtected: true,
        widgets: [],
    };
}

/**
 * The layouts with every stub that has content in `entries` replaced by it.
 * Returns the same array when nothing was filled, so a store subscription can
 * tell "nothing to do" from a change by reference. A stub keeps the navigation
 * state the store holds for it (activeTabId), which the adapter's copy lacks.
 */
export function inflateAccessLayouts(
    layouts: DashboardLayout[],
    entries: Record<string, unknown> | null | undefined,
): DashboardLayout[] {
    if (!entries || !Array.isArray(layouts)) return layouts;
    const keys = Object.keys(entries);
    if (!keys.length) return layouts;
    let changed = false;
    const next = layouts.map((layout) => {
        let lChanged = false;
        const sections = (layout.sections ?? []).map((sec) => {
            if (isAccessStub(sec)) {
                const node = entries[accessSectionKey(sec.id)] as Section | undefined;
                if (!node || typeof node !== 'object') return sec;
                lChanged = true;
                return { ...node, activeTabId: sec.activeTabId || node.activeTabId || '' } as Section;
            }
            let sChanged = false;
            const tabs = (sec.tabs ?? []).map((tab) => {
                if (!isAccessStub(tab)) {
                    const filled = fillWidgets(tab, sec.id, entries);
                    if (filled !== tab) sChanged = true;
                    return filled;
                }
                const node = entries[accessTabKey(sec.id, tab.id)] as Tab | undefined;
                if (!node || typeof node !== 'object') return tab;
                sChanged = true;
                return { ...node } as Tab;
            });
            if (!sChanged) return sec;
            lChanged = true;
            return { ...sec, tabs };
        });
        if (!lChanged) return layout;
        changed = true;
        return { ...layout, sections };
    });
    return changed ? next : layouts;
}

/**
 * The layouts with every node that carries a rule turned back into its stub —
 * what the frontend writes to localStorage, so content one user may see does not
 * stay in a browser the next user opens. The adapter keeps the content for a
 * stub, so a config saved from here loses nothing. Same array when nothing changed.
 */
export function stripAccessLayouts(layouts: DashboardLayout[]): DashboardLayout[] {
    if (!Array.isArray(layouts)) return layouts;
    let changed = false;
    const next = layouts.map((layout) => {
        let lChanged = false;
        const sections = (layout.sections ?? []).map((sec) => {
            if (hasAccessRule(sec)) {
                lChanged = true;
                return sectionStub(sec);
            }
            const ruled = (tab: Tab) => hasAccessRule(tab) || (tab.widgets ?? []).some(hasAccessRule);
            if (!(sec.tabs ?? []).some(ruled)) return sec;
            lChanged = true;
            return {
                ...sec,
                tabs: sec.tabs.map((tab) =>
                    hasAccessRule(tab)
                        ? tabStub(tab)
                        : ruled(tab)
                          ? { ...tab, widgets: tab.widgets.map((w) => (hasAccessRule(w) ? widgetStub(w) : w)) }
                          : tab,
                ),
            };
        });
        if (!lChanged) return layout;
        changed = true;
        return { ...layout, sections };
    });
    return changed ? next : layouts;
}

/**
 * The restricted nodes these layouts hold in full, by key — the editor's own
 * copy, which wins over the cached vault read when the adapter echoes a save as
 * stubs: the cache predates the edit that was just saved.
 */
export function accessNodesOf(layouts: DashboardLayout[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const layout of layouts ?? [])
        for (const sec of layout.sections ?? []) {
            if (hasAccessRule(sec)) {
                out[accessSectionKey(sec.id)] = sec;
                continue;
            }
            for (const tab of sec.tabs ?? []) {
                if (hasAccessRule(tab)) {
                    out[accessTabKey(sec.id, tab.id)] = tab;
                    continue;
                }
                for (const w of tab.widgets ?? []) if (hasAccessRule(w)) out[accessWidgetKey(sec.id, tab.id, w.id)] = w;
            }
        }
    return out;
}
