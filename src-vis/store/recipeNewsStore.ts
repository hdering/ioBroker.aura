import { create } from 'zustand';
import recipesJson from '../data/dashboardRecipes.json';
import type { DashboardRecipe } from '../utils/dashboardRecipes';
import { useConfigStore } from './configStore';
import { loadRecipes, markRecipesSeen, readSeenRecipes, recipeNews, type RecipeNews } from '../utils/recipeSource';

/** All shipped recipes, withdrawn ones included (loadRecipes and the baseline filter them). */
const SHIPPED = recipesJson as unknown as DashboardRecipe[];

/** How often an open editor looks for a newly published recipe file. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

interface RecipeNewsState {
    /** Recipes published since the user last confirmed the news in the page assistant. */
    news: RecipeNews[];
    /** Fetches the published file and compares it with what the user saw. Never rejects. */
    check: () => Promise<void>;
    /** Compares freshly loaded recipes with what the user confirmed. */
    compare: (recipes: DashboardRecipe[]) => void;
    /** The user confirmed all of these recipes, or only the one with `id`: its hint goes. */
    markSeen: (recipes: DashboardRecipe[], id?: string) => void;
}

/**
 * The hint on the page assistant's button (#1089): something new or changed in the
 * published recipe file that the user has not confirmed as seen in this browser. Opening
 * the assistant alone does not count.
 */
export const useRecipeNewsStore = create<RecipeNewsState>((set, get) => ({
    news: [],
    check: async () => {
        // The dev server shows its own source file; the published copy is no news there.
        if (import.meta.env.DEV && localStorage.getItem('aura-recipes-remote') !== '1') return;
        const r = await loadRecipes(SHIPPED, fetch, useConfigStore.getState().frontend.recipeChannel);
        if (r.source !== 'remote' && r.source !== 'cache') return;
        get().compare(r.recipes);
    },
    compare: (recipes) => set({ news: recipeNews(recipes, readSeenRecipes(SHIPPED)) }),
    markSeen: (recipes, id) => {
        markRecipesSeen(recipes, SHIPPED, id);
        set((s) => ({ news: id === undefined ? [] : s.news.filter((n) => n.id !== id) }));
    },
}));

/** Checks once on mounting and then every few hours while the editor stays open. */
export function startRecipeNewsWatch(): () => void {
    const check = () => void useRecipeNewsStore.getState().check();
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => clearInterval(timer);
}
