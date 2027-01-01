/**
 * Icon inventory of a layout (#290).
 *
 * "Which icons does this layout use?" has no single answer in the config: icons
 * sit in widget options, list entries, state maps, badges, custom cells, tab and
 * section headers, menu and header items, popup views and group children — and
 * every new widget adds fields of its own. So instead of enumerating fields the
 * inventory walks the JSON and takes
 *
 *   - every string that is a complete Iconify ID (`mdi:garage`), and
 *   - every legacy PascalCase Lucide name (`ZapOff`) stored under a key that
 *     mentions "icon".
 *
 * A false positive (a text like `on:off`) costs one 404 at the icon source,
 * which the adapter remembers for an hour — harmless. A miss would leave a
 * device without internet blank, which is the failure this exists to prevent.
 */
import type { DashboardLayout } from '../store/dashboardStore';
import type { FrontendSettings } from '../store/configStore';
import type { PopupView } from '../store/popupConfigStore';
import type { WidgetConfig } from '../types';
import { isIconifyId, isLucidePascalName, lucidePascalToIconify } from './iconId';
import { isAdapterIconId } from './adapterIconId';
import { collectWidgetSites } from './dpRefs';
import { collectDefIds } from './groupTypes';

/** Keys that mention "icon" but hold something else (colour, size, flag …). */
const NOT_AN_ICON_KEY = /color|colour|size|scale|pos|align|width|height|bg|opacity|show|hide|only|mode|style/i;

function isIconKey(key: string): boolean {
    return /icon/i.test(key) && !NOT_AN_ICON_KEY.test(key);
}

/** Guard against a cyclic structure — the config is JSON, but the walk is generic. */
const MAX_DEPTH = 40;

/** Calls `fn` once per place an icon is stored: Iconify ids, legacy names (converted) and `iob:` files. */
function forEachIcon(value: unknown, fn: (id: string) => void, key = '', depth = 0): void {
    if (depth > MAX_DEPTH || value == null) return;
    if (typeof value === 'string') {
        if (isIconifyId(value) || isAdapterIconId(value)) fn(value);
        else if (key && isIconKey(key) && isLucidePascalName(value)) fn(lucidePascalToIconify(value));
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value) forEachIcon(item, fn, '', depth + 1);
        return;
    }
    if (typeof value === 'object') {
        for (const [k, child] of Object.entries(value as Record<string, unknown>)) forEachIcon(child, fn, k, depth + 1);
    }
}

/**
 * Collect every Iconify ID found in `value`, recursively, into `into`. Icons of an
 * ioBroker icon adapter (`iob:`) stay out — they are local files, never preloaded.
 */
export function collectIconIds(value: unknown, into: Set<string> = new Set<string>()): Set<string> {
    forEachIcon(value, (id) => {
        if (!isAdapterIconId(id)) into.add(id);
    });
    return into;
}

export interface IconInventorySources {
    /** The layout a device shows — sections, tabs, widgets and its own settings. */
    layout?: DashboardLayout | null;
    /** Global frame settings; only the parts that carry icons are read. */
    frontend?: Partial<Pick<FrontendSettings, 'tabBar' | 'layoutDrawerItems' | 'headerItems'>> | null;
    /** Popup views — a popup can be opened from any widget, so all of them count. */
    popupViews?: PopupView[] | null;
    /** Group children live outside the layout tree, keyed by the group widget's `options.defId`. */
    groupDefs?: Record<string, WidgetConfig[]> | null;
}

/** The group definitions reachable from the layout and the popup views, nested groups included. */
function reachableDefs(src: IconInventorySources): WidgetConfig[][] {
    const defs = src.groupDefs;
    if (!defs) return [];
    const ids = new Set<string>();
    for (const section of src.layout?.sections ?? []) {
        for (const tab of section.tabs ?? []) collectDefIds(tab.widgets, defs, ids);
    }
    for (const view of src.popupViews ?? []) collectDefIds(view.widgets, defs, ids);
    return [...ids].map((id) => defs[id] ?? []);
}

/**
 * The complete, sorted icon inventory of one layout: the layout tree, the
 * global frame parts it shows, every popup view, and the children of the
 * groups in either.
 */
export function collectLayoutIconIds(src: IconInventorySources): string[] {
    const into = new Set<string>();
    if (src.layout) {
        collectIconIds(src.layout, into);
    }
    for (const children of reachableDefs(src)) collectIconIds(children, into);
    if (src.frontend) {
        collectIconIds(
            {
                tabBar: src.frontend.tabBar,
                layoutDrawerItems: src.frontend.layoutDrawerItems,
                headerItems: src.frontend.headerItems,
            },
            into,
        );
    }
    if (src.popupViews) collectIconIds(src.popupViews, into);
    return [...into].sort();
}

// ── Where an icon is used (#1150) ─────────────────────────────────────────────

export type IconUseKind = 'widget' | 'tab' | 'section' | 'layout' | 'popup' | 'menu' | 'header' | 'tabBar';

export interface IconUse {
    kind: IconUseKind;
    /** Title of the widget, tab, … — empty for the global menu, header and tab bar. */
    name: string;
    /** Human-readable place, e.g. "Tablet / Living / Lights". Empty for the global frame. */
    location: string;
    /** Admin route that leads there. */
    route: string;
}

/** The configuration across any number of layouts. */
export interface IconUseSources extends Omit<IconInventorySources, 'layout'> {
    layouts: DashboardLayout[];
}

/** The frame parts a settings object can carry, with the design tab that edits each. */
const FRAME_PARTS = [
    ['headerItems', 'header', 'header'],
    ['layoutDrawerItems', 'menu', 'menu'],
    ['tabBar', 'tabBar', 'tabbar'],
] as const;

/**
 * Every Iconify id with the places it is used in. Covers what
 * `collectLayoutIconIds` covers, so an id of that inventory always has a place.
 */
export function collectIconUses(src: IconUseSources): Map<string, IconUse[]> {
    const out = new Map<string, IconUse[]>();
    const add = (value: unknown, use: IconUse): void => {
        for (const id of collectIconIds(value)) {
            const list = out.get(id);
            if (list) list.push(use);
            else out.set(id, [use]);
        }
    };
    /** Header, menu and tab bar on their own, whatever else the settings hold as `rest`. */
    const addSettings = (settings: object | null | undefined, ctx: string, location: string, rest?: IconUse): void => {
        const left: Record<string, unknown> = { ...settings };
        for (const [key, kind, tab] of FRAME_PARTS) {
            add(left[key], {
                kind,
                name: '',
                location,
                route: `/admin/design?ctx=${encodeURIComponent(ctx)}&tab=${tab}`,
            });
            delete left[key];
        }
        if (rest) add(left, rest);
    };

    for (const layout of src.layouts) {
        const { sections, settings, ...own } = layout;
        const layoutUse: IconUse = {
            kind: 'layout',
            name: layout.name,
            location: '',
            route: `/admin/layouts?ctx=${encodeURIComponent(layout.id)}`,
        };
        add(own, layoutUse);
        addSettings(settings, layout.id, layout.name, layoutUse);
        for (const section of sections ?? []) {
            const { tabs, settings: sectionSettings, ...ownSection } = section;
            const route = `/admin/layouts?ctx=${encodeURIComponent(section.id)}`;
            const place = (sections ?? []).length > 1 ? `${layout.name} / ${section.name}` : layout.name;
            const sectionUse: IconUse = { kind: 'section', name: section.name, location: layout.name, route };
            add(ownSection, sectionUse);
            addSettings(sectionSettings, section.id, `${layout.name} / ${section.name}`, sectionUse);
            for (const tab of tabs ?? []) {
                const { widgets: _widgets, ...ownTab } = tab;
                add(ownTab, { kind: 'tab', name: tab.name, location: place, route });
            }
        }
    }

    const frame: Record<string, unknown> = {};
    for (const [key] of FRAME_PARTS) frame[key] = src.frontend?.[key];
    addSettings(frame, 'global', '');

    const views = src.popupViews ?? [];
    for (const view of views) {
        const { widgets: _widgets, ...own } = view;
        add(own, {
            kind: 'popup',
            name: view.name || view.id,
            location: '',
            route: `/admin/popups/${encodeURIComponent(view.id)}`,
        });
    }

    for (const site of collectWidgetSites({ layouts: src.layouts, defs: src.groupDefs ?? {}, views })) {
        add(site.widget, {
            kind: 'widget',
            name: site.widget.title || site.widget.type,
            location: site.location,
            route: site.routeTo ?? '',
        });
    }
    return out;
}

/**
 * How often each icon is stored in the configuration — Iconify ids and files of
 * icon adapters alike, most used first. Feeds "used in this project" in the picker.
 */
export function countIconUses(src: IconUseSources): Map<string, number> {
    const counts = new Map<string, number>();
    const tally = (id: string) => void counts.set(id, (counts.get(id) ?? 0) + 1);
    forEachIcon(src.layouts, tally);
    for (const [key] of FRAME_PARTS) forEachIcon(src.frontend?.[key], tally);
    forEachIcon(src.popupViews, tally);
    forEachIcon(src.groupDefs, tally);
    return new Map([...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}
