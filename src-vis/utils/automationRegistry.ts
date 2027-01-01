/**
 * Schaltzentrale (#1096): reading `aura.<inst>.automations.registry`, which the
 * adapter builds in lib/automationRegistry.js — every Zeitschaltuhr and Countdown
 * of the dashboard with the place its widget sits. Pure helpers, no React.
 */

export type AutomationKind = 'timer' | 'countdown' | 'script';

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
    /** A timer/countdown created in the Schaltzentrale widget (no widget on a tab), or a released script. */
    free?: boolean;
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

export const AUTOMATION_KINDS: readonly AutomationKind[] = ['timer', 'countdown', 'script'];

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
        if (!AUTOMATION_KINDS.includes(r.kind as AutomationKind) || !str(r.key)) continue;
        out.push({
            kind: r.kind as AutomationKind,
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
export function locationText(loc: AutomationLocation | null, popupLabel: string, freeLabel = ''): string {
    if (!loc) return '';
    if (loc.free) return freeLabel;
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
    labels: { kind: Record<AutomationKind, string>; none: string; popup: string; untitled: string; free?: string },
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
        return locationText(it.location ? { ...it.location, card: undefined } : null, labels.popup, labels.free);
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

/** Which optional fields a row shows (#1122) — each needs its own states. */
export interface AutomationLiveFields {
    /** The value of the switched datapoint(s). */
    targetState?: boolean;
    /** The timer's last write (and the event its condition left out). */
    lastRun?: boolean;
}

/** State ids an entry's row shows live. */
export function liveIds(ns: string, item: AutomationItem, fields: AutomationLiveFields = {}): string[] {
    if (!item.published) return [];
    // A script's own state mirrors common.enabled (javascript adapter).
    if (item.kind === 'script') return [item.key];
    const targets = fields.targetState && !item.protected ? item.targets : [];
    if (item.kind === 'timer') {
        const subs = ['enabled', 'nextRun', 'pausedUntil', 'skipNext'];
        // lastRun also tells the target chip whether the value was set by hand (TimerWidget).
        if (fields.lastRun || fields.targetState) subs.push('lastRun');
        if (fields.lastRun) subs.push('lastSkip');
        return [...subs.map((s) => `${ns}.timers.${item.key}.${s}`), ...targets];
    }
    return [
        ...['state', 'endTs', 'remainingMs', 'durationMs'].map((s) => `${ns}.countdowns.${item.key}.${s}`),
        ...targets,
    ];
}

/** Truthy enabled value as the adapter reads it (main.js _ingestTimerState); missing = on. */
export function enabledValue(v: unknown): boolean {
    if (v === undefined || v === null) return true;
    return v === true || v === 'true' || v === 1 || v === '1';
}

// ── Pause / skip (#1096 phase 2) ─────────────────────────────────────────────

export type PausePreset = '1h' | '4h' | 'morning' | 'week';
export const PAUSE_PRESETS: readonly PausePreset[] = ['1h', '4h', 'morning', 'week'];

/** End of a pause preset in ms. "morning" = the next 06:00. */
export function pausePresetEnd(preset: PausePreset, now: number): number {
    const H = 3600_000;
    if (preset === '1h') return now + H;
    if (preset === '4h') return now + 4 * H;
    if (preset === 'week') return now + 7 * 24 * H;
    const d = new Date(now);
    d.setHours(6, 0, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
}

/** A pause state's value → end in ms, 0 when not (or no longer) paused. */
export function pauseTs(v: unknown, now: number): number {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    return typeof n === 'number' && Number.isFinite(n) && n > now ? n : 0;
}

/** skipNext value of a planned write (nextRun) — only events and range ends can be skipped. */
export function skipValueOf(run: { ts: number; eventId?: string | null; source?: string } | null): string | null {
    if (!run || !run.eventId || (run.source !== 'event' && run.source !== 'range-end')) return null;
    return JSON.stringify({ eventId: run.eventId, ts: run.ts, source: run.source });
}

/** Whether a skipNext state holds a write to leave out. */
export function hasSkip(v: unknown): boolean {
    if (typeof v !== 'string' || !v.trim()) return false;
    try {
        const o = JSON.parse(v) as { eventId?: unknown };
        return typeof o?.eventId === 'string' && !!o.eventId;
    } catch {
        return false;
    }
}

/** <input type="datetime-local"> value ↔ ms (local time). */
export function toLocalInput(ts: number): string {
    const d = new Date(ts);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function fromLocalInput(v: string): number {
    const ts = new Date(v).getTime();
    return Number.isFinite(ts) ? ts : 0;
}
