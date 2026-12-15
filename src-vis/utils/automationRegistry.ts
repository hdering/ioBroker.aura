/**
 * Schaltzentrale (#1096): reading `aura.<inst>.automations.registry`, which the
 * adapter builds in lib/automationRegistry.js — every Zeitschaltuhr and Countdown
 * of the dashboard with the place its widget sits. Pure helpers, no React.
 */

export type AutomationKind = 'timer' | 'countdown';

/** Where the widget of an entry sits. Tab fields for a tab, popup fields for a popup view. */
export interface AutomationLocation {
    layoutId?: string;
    layout?: string;
    layoutSlug?: string;
    sectionId?: string;
    /** Only set when the layout has more than one section. */
    section?: string;
    sectionSlug?: string;
    tabId?: string;
    tab?: string;
    tabSlug?: string;
    popupId?: string;
    popup?: string;
    /** Title of the device card the widget is a child of. */
    card?: string;
    widgetId?: string;
}

export interface AutomationItem {
    kind: AutomationKind;
    /** Backend key: timers.<key> / countdowns.<key>. */
    key: string;
    title: string;
    targets: string[];
    room: string;
    location: AutomationLocation | null;
    /** false: the widget has not been shown yet, so the adapter does not run it. */
    published: boolean;
    /** In a PIN-protected view: no name, no place, no controls. */
    protected?: boolean;
    /** Timers: number of events. */
    events?: number;
}

export type AutomationGroupBy = 'kind' | 'room' | 'location' | 'none';

/** Which rows the list starts with: all, or only switched-on timers and running/paused countdowns. */
export type AutomationFilter = 'all' | 'active';

export const AUTOMATION_KINDS: readonly AutomationKind[] = ['timer', 'countdown'];

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The registry state's value → entries; anything unreadable → []. */
export function parseRegistry(raw: unknown): AutomationItem[] {
    let data: unknown = raw;
    if (typeof raw === 'string') {
        if (!raw) return [];
        try {
            data = JSON.parse(raw);
        } catch {
            return [];
        }
    }
    const items = data && typeof data === 'object' ? (data as { items?: unknown }).items : null;
    if (!Array.isArray(items)) return [];
    const out: AutomationItem[] = [];
    for (const it of items) {
        if (!it || typeof it !== 'object') continue;
        const r = it as Record<string, unknown>;
        if ((r.kind !== 'timer' && r.kind !== 'countdown') || !str(r.key)) continue;
        out.push({
            kind: r.kind,
            key: str(r.key),
            title: str(r.title),
            targets: Array.isArray(r.targets) ? r.targets.filter((x): x is string => typeof x === 'string') : [],
            room: str(r.room),
            location: r.location && typeof r.location === 'object' ? (r.location as AutomationLocation) : null,
            published: r.published !== false,
            ...(r.protected === true ? { protected: true } : {}),
            ...(typeof r.events === 'number' ? { events: r.events } : {}),
        });
    }
    return out;
}

/** Hash route of the tab an entry sits on — same rule as MenuWidget / App.tsx viewBase. */
export function tabRoute(loc: AutomationLocation | null): string | null {
    if (!loc || !loc.layoutSlug || !loc.tabSlug) return null;
    const base = loc.sectionSlug ? `/view/${loc.layoutSlug}/s/${loc.sectionSlug}` : `/view/${loc.layoutSlug}`;
    return `${base}/tab/${loc.tabSlug}`;
}

/** "Wohnen · Lampe 1", "Erdgeschoss › Wohnen", "Popup Licht" — coarse to fine, empty parts left out. */
export function locationText(loc: AutomationLocation | null, popupLabel: string): string {
    if (!loc) return '';
    const parts: string[] = [];
    if (loc.popup !== undefined || loc.popupId) parts.push(`${popupLabel} ${loc.popup || loc.popupId || ''}`.trim());
    else {
        if (loc.section) parts.push(loc.section);
        if (loc.tab) parts.push(loc.tab);
    }
    const head = parts.join(' › ');
    return loc.card ? (head ? `${head} · ${loc.card}` : loc.card) : head;
}

/** Display name: title, else the first target, else the fallback. */
export function itemTitle(item: AutomationItem, fallback: string): string {
    return item.title || item.targets[0] || fallback;
}

export interface AutomationGroup {
    key: string;
    label: string;
    items: AutomationItem[];
}

/**
 * Groups in display order. `labels.kind` names the kinds; empty rooms / places go
 * last under `labels.none`. Within a group: published first, then by title.
 */
export function groupItems(
    items: AutomationItem[],
    groupBy: AutomationGroupBy,
    labels: { kind: Record<AutomationKind, string>; none: string; popup: string; untitled: string },
): AutomationGroup[] {
    const sortItems = (list: AutomationItem[]) =>
        [...list].sort(
            (a, b) =>
                Number(b.published && !b.protected) - Number(a.published && !a.protected) ||
                itemTitle(a, labels.untitled).localeCompare(itemTitle(b, labels.untitled)),
        );
    if (groupBy === 'none') return items.length ? [{ key: 'all', label: '', items: sortItems(items) }] : [];
    const map = new Map<string, AutomationItem[]>();
    const keyOf = (it: AutomationItem): string => {
        if (groupBy === 'kind') return it.kind;
        if (groupBy === 'room') return it.room;
        return locationText(it.location ? { ...it.location, card: undefined } : null, labels.popup);
    };
    for (const it of items) {
        const k = keyOf(it);
        if (!map.has(k)) map.set(k, []);
        map.get(k)!.push(it);
    }
    const keys = [...map.keys()].sort((a, b) => {
        if (groupBy === 'kind')
            return AUTOMATION_KINDS.indexOf(a as AutomationKind) - AUTOMATION_KINDS.indexOf(b as AutomationKind);
        if (!a) return 1;
        if (!b) return -1;
        return a.localeCompare(b);
    });
    return keys.map((k) => ({
        key: k || '-',
        label: groupBy === 'kind' ? labels.kind[k as AutomationKind] : k || labels.none,
        items: sortItems(map.get(k)!),
    }));
}

/** State ids an entry's row shows live. */
export function liveIds(ns: string, item: AutomationItem): string[] {
    if (!item.published) return [];
    if (item.kind === 'timer') return [`${ns}.timers.${item.key}.enabled`, `${ns}.timers.${item.key}.nextRun`];
    return ['state', 'endTs', 'remainingMs', 'durationMs'].map((s) => `${ns}.countdowns.${item.key}.${s}`);
}

/** Truthy enabled value as the adapter reads it (main.js _ingestTimerState); missing = on. */
export function enabledValue(v: unknown): boolean {
    if (v === undefined || v === null) return true;
    return v === true || v === 'true' || v === 1 || v === '1';
}
