// Last forecast per weather widget source, kept per device in localStorage.
//
// A phone that comes back after hours (iOS ends home-screen apps in the
// background) starts Aura from scratch: connect, then read every datapoint. The
// weather widget needs ~50 of them (adapter mode) or an internet round-trip
// (online mode) before it can draw anything, so it showed a spinner long after
// the rest of the tab. Painting the last known forecast right away and replacing
// it once fresh data arrives removes that wait (#1039).

const KEY_PREFIX = 'aura-weather-cache:';
/** Older than this the forecast is no use as a placeholder. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface Cached<T> {
    ts: number;
    data: T;
}

interface DailyShape {
    daily: { time: string[] } & Record<string, unknown>;
}

function localIsoDate(d: Date): string {
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * Drop the forecast days that lie in the past: the widget labels index 0 as
 * "today", so a cache from yesterday must start at today's entry.
 */
function trimPastDays<T extends DailyShape>(data: T, now: Date): T {
    const today = localIsoDate(now);
    const times = data.daily?.time;
    if (!Array.isArray(times)) return data;
    const first = times.findIndex((t) => typeof t === 'string' && t.slice(0, 10) >= today);
    const from = first < 0 ? times.length : first;
    if (from === 0) return data;
    const daily: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data.daily)) daily[k] = Array.isArray(v) ? v.slice(from) : v;
    return { ...data, daily: daily as T['daily'] };
}

export function loadWeatherCache<T extends DailyShape>(key: string, now: Date = new Date()): T | null {
    if (!key) return null;
    try {
        const raw = localStorage.getItem(KEY_PREFIX + key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Cached<T>;
        if (!parsed || typeof parsed.ts !== 'number' || !parsed.data) return null;
        if (now.getTime() - parsed.ts > MAX_AGE_MS) return null;
        return trimPastDays(parsed.data, now);
    } catch {
        return null;
    }
}

export function saveWeatherCache<T>(key: string, data: T): void {
    if (!key || !data) return;
    try {
        const entry: Cached<T> = { ts: Date.now(), data };
        localStorage.setItem(KEY_PREFIX + key, JSON.stringify(entry));
    } catch {
        /* storage full or blocked - the cache is only a placeholder */
    }
}
