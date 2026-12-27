/**
 * Where a tab made by the page assistant came from (#1089): stored on the tab, so a later
 * version can offer to rebuild the page from a newer template with the same datapoints
 * (utils/recipeUpdate). Pages made before this carry nothing and cannot be recognised.
 */
import type { WidgetConfig } from '../types';
import type { DashboardRecipe, ResolvedRecipe } from './dashboardRecipes';
import { hostsGroupDef } from './groupTypes';
import { hashText, mergeRemoteRecipes, recipeSignatures } from './recipeSource';

export interface RecipeOrigin {
    id: string; // recipe id (`electricity`, `room`)
    room?: string; // room pages: the room label
    rev: string; // fingerprint of the template the page was built from
    made: string; // day it was built, YYYY-MM-DD
    slots: Record<string, string[]>; // datapoints used, by slot id
    picked?: string[]; // slots whose datapoints the user chose; the others were found by AURA
    off?: string[]; // slots the user switched off
    answers?: Record<string, Record<string, unknown>>; // what the user entered in the wizard's forms
    print: string; // fingerprint of the widgets as built: a different one now = edited since
    skip?: string; // template version the user passed over: not offered again
}

/**
 * Fingerprint of one template, the same whether it came with the build or from GitHub
 * (a published copy is cleaned on the way in).
 */
export function recipeRevision(recipe: DashboardRecipe): string {
    const clean = mergeRemoteRecipes({ recipes: [{ ...recipe, hidden: undefined }] }, []).recipes[0];
    return recipeSignatures([JSON.parse(JSON.stringify(clean ?? recipe)) as DashboardRecipe])[recipe.id];
}

/**
 * Fingerprint of a page's widgets, group children included. Ids do not count (a copied tab
 * gets fresh ones), nor does the order of keys; everything else does.
 */
export function pageFingerprint(widgets: WidgetConfig[], defs: Record<string, WidgetConfig[]>): string {
    const names = new Map<string, string>();
    const collect = (list: WidgetConfig[]) => {
        for (const w of list) {
            names.set(w.id, `#${names.size}`);
            const defId = hostsGroupDef(w) ? w.options.defId : undefined;
            if (!defId || names.has(defId)) continue;
            names.set(defId, `#${names.size}`);
            collect(defs[defId] ?? []);
        }
    };
    collect(widgets);
    const plain = (v: unknown): unknown => {
        if (typeof v === 'string') return names.get(v) ?? v;
        if (Array.isArray(v)) return v.map(plain);
        if (!v || typeof v !== 'object') return v;
        const o = v as Record<string, unknown>;
        return Object.fromEntries(
            Object.keys(o)
                .filter((k) => o[k] !== undefined)
                .sort()
                .map((k) => [k, plain(o[k])]),
        );
    };
    const children = [...names.keys()].filter((id) => defs[id]).map((id) => [names.get(id), plain(defs[id])]);
    return hashText(JSON.stringify([plain(widgets), children]));
}

/** The note for one page. `recipe` is the template itself, not the page made of it for a room. */
export function recipeOrigin(
    recipe: DashboardRecipe,
    resolved: ResolvedRecipe,
    choice: {
        picks?: Record<string, string[]>;
        off?: ReadonlySet<string>;
        answers?: Record<string, Record<string, unknown>>;
    },
    print: string,
    today = new Date(),
): RecipeOrigin {
    const slots: Record<string, string[]> = {};
    for (const s of resolved.sections.flatMap((x) => x.slots)) if (s.chosen.length) slots[s.slotId] = [...s.chosen];
    const picked = Object.keys(choice.picks ?? {}).filter((id) => slots[id]);
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
        id: recipe.id,
        ...(resolved.room ? { room: resolved.room } : {}),
        rev: recipeRevision(recipe),
        made: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`,
        slots,
        ...(picked.length ? { picked } : {}),
        ...(choice.off?.size ? { off: [...choice.off] } : {}),
        ...(choice.answers ? { answers: choice.answers } : {}),
        print,
    };
}
