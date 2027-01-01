/**
 * Pages of the page assistant for which a newer template exists (#1089): which ones, with
 * what they are built again, and what keeps its id. The note on the tab (utils/recipeOrigin)
 * says where a page came from. Pure; nothing here changes a page.
 */
import type { WidgetConfig } from '../types';
import type { DashboardRecipe, RecipeContext, ResolvedRecipe } from './dashboardRecipes';
import { pageFingerprint, recipeRevision, type RecipeOrigin } from './recipeOrigin';

export interface RecipeUpdate {
    /** Page key in the assistant; tab ids are only unique per section. */
    key: string;
    sectionId: string;
    sectionName: string;
    tabId: string;
    tabName: string;
    note: RecipeOrigin;
    /** The template as it is now. */
    recipe: DashboardRecipe;
    /** Edited since it was made. */
    changed: boolean;
    /** The user passed over this version. */
    skipped: boolean;
    /** Columns the section's pages use. */
    cols: number;
}

interface UpdateTab {
    id: string;
    name: string;
    widgets?: WidgetConfig[];
    recipe?: RecipeOrigin;
    pinProtected?: boolean;
    accessProtected?: boolean;
}

/** The pages of `sections` made from an older version of one of `recipes`. */
export function findRecipeUpdates(
    sections: { id: string; name: string; tabs: UpdateTab[] }[],
    recipes: DashboardRecipe[],
    defs: Record<string, WidgetConfig[]>,
): RecipeUpdate[] {
    const known = new Map(recipes.filter((r) => Array.isArray(r.sections)).map((r) => [r.id, r]));
    const revs = new Map<string, string>();
    const revOf = (r: DashboardRecipe) => {
        if (!revs.has(r.id)) revs.set(r.id, recipeRevision(r));
        return revs.get(r.id) as string;
    };
    const out: RecipeUpdate[] = [];
    for (const section of sections) {
        const cols = Math.max(
            0,
            ...section.tabs.flatMap((tab) => (tab.widgets ?? []).map((w) => w.gridPos.x + w.gridPos.w)),
        );
        for (const tab of section.tabs) {
            const note = tab.recipe;
            const recipe = note && known.get(note.id);
            // A locked view without its content cannot be compared, let alone replaced.
            if (!note || !recipe || tab.pinProtected || tab.accessProtected) continue;
            const rev = revOf(recipe);
            if (rev === note.rev) continue;
            out.push({
                key: `update:${section.id}:${tab.id}`,
                sectionId: section.id,
                sectionName: section.name,
                tabId: tab.id,
                tabName: tab.name,
                note,
                recipe,
                changed: pageFingerprint(tab.widgets ?? [], defs) !== note.print,
                skipped: note.skip === rev,
                cols,
            });
        }
    }
    return out;
}

/**
 * The datapoints a page is built again with: what the user chose and single datapoints stay
 * as long as they exist; „all devices of a kind“ is searched again, so new ones come along.
 * `page` is the page's recipe (a room's own one), `fresh` what the search finds now.
 */
export function updatePicks(
    page: DashboardRecipe,
    fresh: ResolvedRecipe,
    note: RecipeOrigin,
    ctx: Pick<RecipeContext, 'objects' | 'instances'>,
): Record<string, string[]> {
    const found = new Map(fresh.sections.flatMap((s) => s.slots).map((s) => [s.slotId, s]));
    const instances = new Set([...ctx.instances.values()].flat());
    const out: Record<string, string[]> = {};
    for (const slot of page.sections.flatMap((s) => s.slots)) {
        if (slot.same) continue;
        const now = found.get(slot.id);
        if (slot.many && !note.picked?.includes(slot.id) && now?.chosen.length) continue;
        const exists = (id: string) =>
            !!ctx.objects[id] || instances.has(id) || !!now?.candidates.some((c) => c.id === id);
        const kept = (note.slots[slot.id] ?? []).filter(exists);
        if (kept.length) out[slot.id] = kept;
    }
    return out;
}

/** The wizard's answers for the new version: the user's, over what the template presets now. */
export function updateAnswers(recipe: DashboardRecipe, note: RecipeOrigin): RecipeOrigin['answers'] {
    if (!note.answers) return undefined;
    const preset = (recipe.wizard?.answers ?? {}) as Record<string, Record<string, unknown>>;
    const out: Record<string, Record<string, unknown>> = { ...preset };
    for (const [key, given] of Object.entries(note.answers)) out[key] = { ...preset[key], ...given };
    return out;
}

/**
 * New widget id → the old id it takes over. Click actions and runtime datapoints address a
 * widget by its id, so the same widget (type and datapoint, or type and title) keeps it.
 */
export function keptWidgetIds(before: WidgetConfig[], after: WidgetConfig[]): Map<string, string> {
    const out = new Map<string, string>();
    const taken = new Set<string>();
    const pass = (same: (a: WidgetConfig, b: WidgetConfig) => boolean) => {
        for (const w of after) {
            if (out.has(w.id)) continue;
            const hit = before.find((o) => !taken.has(o.id) && o.type === w.type && same(o, w));
            if (!hit) continue;
            out.set(w.id, hit.id);
            taken.add(hit.id);
        }
    };
    pass((a, b) => (a.datapoint ?? '') === (b.datapoint ?? '') && a.title === b.title);
    pass((a, b) => !!a.datapoint && a.datapoint === b.datapoint);
    pass((a, b) => !!a.title && a.title === b.title);
    return out;
}

/** How many click actions in `elsewhere` point at one of `ids`. */
export function countWidgetRefs(elsewhere: unknown, ids: ReadonlySet<string>): number {
    if (!ids.size || !elsewhere || typeof elsewhere !== 'object') return 0;
    let n = 0;
    for (const [k, v] of Object.entries(elsewhere)) {
        if (k === 'widgetId' && typeof v === 'string') n += ids.has(v) ? 1 : 0;
        else n += countWidgetRefs(v, ids);
    }
    return n;
}
