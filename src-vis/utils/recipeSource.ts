/**
 * Where the page assistant's dashboard recipes come from (#1089): the copy published in the
 * repository (dashboard-recipes/recipes.json on main), fetched when the assistant opens, so a
 * new or improved page reaches every installation without a release. The recipes shipped
 * with this build are the fallback and the base: offline, on a timeout or a broken file the
 * assistant works as before.
 *
 * A remote recipe replaces the shipped one with the same id, a new id is added, one with
 * `"hidden": true` takes the shipped one away (raising `format` would not: the shipped copy
 * would stand in for it). Each one is
 * checked on its own and dropped alone when it
 *   - needs a newer format than this build understands (`format` > RECIPE_FORMAT: it uses a
 *     need kind, derive or option the code here does not have yet),
 *   - fails checkRecipe,
 *   - asks for a widget type outside the assistant's own set (no html, iframe …),
 * and options that could load or run something (html, url, script, click actions …) are
 * stripped. The file is data only; nothing in it is executed.
 */
import { checkRecipe, type DashboardRecipe } from './dashboardRecipes';

/**
 * What this build's resolver and page builder understand. Raise it whenever a recipe can use
 * something new (a need kind, a derive, a slot field), and give recipes that use it
 * `"format": <new number>` — older installations then keep their shipped copy.
 *
 * 2: slot fields `state` (a datapoint below an adapter instance) and `groupBy: "room"`,
 *    widgets camera, adapterstatus, scriptstatus, adapterlogs, messages, contact rows.
 * 3: `wizard` (steps with forms and slot choices), slot fields `bind`, `answers`,
 *    `sourceSlot`, `same`, `manyPick`, widgets payback and input (a slot that only collects
 *    datapoints).
 * 4: widgets energyflow, energyLive, energyBar (merged power slots), evccCar and evccStatus;
 *    slot field `row` (side by side inside a stack); slots with `same` are no longer listed
 *    in the assistant.
 * 5: weather layout `effects`.
 * 6: room pages as status band and lists (utils/roomPage): older versions keep their own copy.
 */
export const RECIPE_FORMAT = 6;

export const REMOTE_RECIPES_URL =
    'https://raw.githubusercontent.com/hdering/ioBroker.aura/main/dashboard-recipes/recipes.json';
/** Test channel: the source file itself, unpublished templates included. */
export const SOURCE_RECIPES_URL =
    'https://raw.githubusercontent.com/hdering/ioBroker.aura/main/src-vis/data/dashboardRecipes.json';

export type RecipeChannel = 'published' | 'source';

const CACHE_KEY = 'aura-dashboard-recipes';
const TIMEOUT_MS = 5000;

/** Widget types a recipe may ask for: what the page builder makes itself. */
const ALLOWED_WIDGETS = new Set([
    'clock',
    'weather',
    'statusoverview',
    'value',
    'chart',
    'energiebilanz',
    'evcc',
    'lock',
    'calendar',
    'trashSchedule',
    'list',
    'device',
    'weatherChart',
    'camera',
    'adapterstatus',
    'scriptstatus',
    'adapterlogs',
    'messages',
    'payback',
    'input',
    'energyflow',
    'energyLive',
    'energyBar',
    'evccCar',
    'evccStatus',
]);

/** Option keys a remote recipe may not set: anything that loads, links or runs. */
const UNSAFE_OPTION = /html|url|script|template|css|clickaction|iframe|^src$|href|code/i;

/** `local`: the dev server's own source file, so an unpublished change can be looked at first. */
export type RecipeSourceKind = 'remote' | 'cache' | 'bundled' | 'local';

export interface RecipeSourceResult {
    recipes: DashboardRecipe[];
    source: RecipeSourceKind;
    /** `updated` of the published file (YYYY-MM-DD), when it came from there. */
    updated?: string;
    /** Remote recipes left out, with the reason (for the console and the tests). */
    rejected: { id: string; reason: string }[];
    /** `source`: fetched from the test channel. */
    channel?: RecipeChannel;
}

function stripUnsafe(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(stripUnsafe);
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value)) if (!UNSAFE_OPTION.test(k)) out[k] = stripUnsafe(v);
        return out;
    }
    return value;
}

/**
 * The shipped recipes with the published ones merged in. `raw` is the parsed file: an array
 * of recipes, or `{ format?, updated?, recipes }`. Pure.
 */
export function mergeRemoteRecipes(
    raw: unknown,
    bundled: DashboardRecipe[],
): { recipes: DashboardRecipe[]; updated?: string; rejected: { id: string; reason: string }[] } {
    const list: unknown[] = Array.isArray(raw)
        ? raw
        : raw && typeof raw === 'object' && Array.isArray((raw as { recipes?: unknown }).recipes)
          ? (raw as { recipes: unknown[] }).recipes
          : [];
    const updatedRaw = raw && !Array.isArray(raw) ? (raw as { updated?: unknown }).updated : undefined;
    const updated = typeof updatedRaw === 'string' ? updatedRaw : undefined;
    const rejected: { id: string; reason: string }[] = [];
    const out = bundled.filter((r) => !r.hidden);
    for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as DashboardRecipe & { format?: number };
        const id = typeof rec.id === 'string' ? rec.id : '?';
        // Withdrawn: gone, the shipped copy too (needs nothing else, so any build understands it).
        if (rec.hidden === true) {
            const at = out.findIndex((r) => r.id === id);
            if (at >= 0) out.splice(at, 1);
            continue;
        }
        if ((rec.format ?? 1) > RECIPE_FORMAT) {
            rejected.push({ id, reason: `format ${rec.format}` });
            continue;
        }
        if (!Array.isArray(rec.sections)) {
            rejected.push({ id, reason: 'sections' });
            continue;
        }
        const errors = checkRecipe(rec);
        const badWidget = rec.sections
            .flatMap((s) => (Array.isArray(s.slots) ? s.slots : []))
            .find((slot) => !ALLOWED_WIDGETS.has(slot.widget));
        if (badWidget) errors.push(`widget ${badWidget.widget}`);
        if (errors.length) {
            rejected.push({ id, reason: errors.join('; ') });
            continue;
        }
        const clean: DashboardRecipe = {
            ...rec,
            sections: rec.sections.map((s) => ({
                ...s,
                // Options of the slot and of its needs (per adapter): nothing that loads or runs.
                slots: s.slots.map((slot) => ({
                    ...slot,
                    ...(slot.options ? { options: stripUnsafe(slot.options) as Record<string, unknown> } : {}),
                    need: stripUnsafe(slot.need) as typeof slot.need,
                })),
            })),
        };
        const at = out.findIndex((r) => r.id === rec.id);
        if (at >= 0) out[at] = clean;
        else out.push(clean);
    }
    return { recipes: out, updated, rejected };
}

function readCache(key = CACHE_KEY): { raw: unknown; updated?: string } | null {
    try {
        const s = localStorage.getItem(key);
        return s ? (JSON.parse(s) as { raw: unknown; updated?: string }) : null;
    } catch {
        return null;
    }
}

/**
 * The recipes for the assistant: fetched fresh, else the last good copy, else the shipped
 * ones. Never rejects.
 */
export async function loadRecipes(
    bundled: DashboardRecipe[],
    fetchImpl: typeof fetch = fetch,
    channel: RecipeChannel = 'published',
): Promise<RecipeSourceResult> {
    // The test channel keeps its own copy: switching back must not show unpublished templates.
    const cacheKey = channel === 'source' ? `${CACHE_KEY}:source` : CACHE_KEY;
    const url = channel === 'source' ? SOURCE_RECIPES_URL : REMOTE_RECIPES_URL;
    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        const res = await fetchImpl(url, { signal: ctrl.signal, cache: 'no-cache' }).finally(() => clearTimeout(timer));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw: unknown = await res.json();
        const merged = mergeRemoteRecipes(raw, bundled);
        if (merged.rejected.length) console.warn('[AURA] dashboard recipes left out:', merged.rejected);
        try {
            localStorage.setItem(cacheKey, JSON.stringify({ raw, updated: merged.updated }));
        } catch {
            // storage full or blocked: the fresh copy still serves this time
        }
        return { ...merged, source: 'remote', channel };
    } catch {
        const cached = readCache(cacheKey);
        if (cached) {
            const merged = mergeRemoteRecipes(cached.raw, bundled);
            return { ...merged, source: 'cache', channel };
        }
        return { recipes: bundled.filter((r) => !r.hidden), source: 'bundled', rejected: [] };
    }
}

// ── what is new since the user last confirmed (the hint on the assistant's button) ──────────

const SEEN_KEY = 'aura-dashboard-recipes-seen';

/** A recipe that differs from what the user last confirmed as seen in the assistant. */
export interface RecipeNews {
    id: string;
    kind: 'new' | 'changed';
}

/** FNV-1a over the recipe's JSON: enough to tell „same“ from „changed“. */
export function hashText(s: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
}

/** One fingerprint per recipe id. Pure. */
export function recipeSignatures(recipes: DashboardRecipe[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const r of recipes) out[r.id] = hashText(JSON.stringify(r));
    return out;
}

/** The recipes added or changed against `seen` (id → fingerprint). Withdrawn ones are no news. Pure. */
export function recipeNews(recipes: DashboardRecipe[], seen: Record<string, string>): RecipeNews[] {
    const now = recipeSignatures(recipes);
    const out: RecipeNews[] = [];
    for (const r of recipes) {
        if (!(r.id in seen)) out.push({ id: r.id, kind: 'new' });
        else if (seen[r.id] !== now[r.id]) out.push({ id: r.id, kind: 'changed' });
    }
    return out;
}

/**
 * What the user confirmed last. Before the first look that is the shipped set, cleaned the
 * same way a published copy is: a fresh installation gets no hint for what it already brings,
 * only for what was published after its build. That start is stored: an update of AURA that
 * ships the new templates must not take away a hint nobody confirmed.
 */
export function readSeenRecipes(bundled: DashboardRecipe[]): Record<string, string> {
    try {
        const s = localStorage.getItem(SEEN_KEY);
        if (s) return JSON.parse(s) as Record<string, string>;
    } catch {
        // unreadable: start from the shipped set
    }
    const start = recipeSignatures(mergeRemoteRecipes({ recipes: bundled }, []).recipes);
    writeSeen(start);
    return start;
}

function writeSeen(seen: Record<string, string>): void {
    try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    } catch {
        // storage blocked: the hint comes back next time, nothing worse
    }
}

/** The user confirmed these recipes, or only the one with `id`: no hint for them any more. */
export function markRecipesSeen(recipes: DashboardRecipe[], bundled: DashboardRecipe[], id?: string): void {
    const now = recipeSignatures(recipes);
    if (id === undefined) writeSeen(now);
    else if (id in now) writeSeen({ ...readSeenRecipes(bundled), [id]: now[id] });
}
