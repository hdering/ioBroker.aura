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
    /** Recipes published since the user last opened the page assistant. */
    news: RecipeNews[];
    /** Fetches the published file and compares it with what the user saw. Never rejects. */
    check: () => Promise<void>;
    /** The assistant showed these recipes: the hint goes. */
    markSeen: (recipes: DashboardRecipe[]) => void;
}

/**
 * The hint on the page assistant's button (#1089): something new or changed in the
 * published recipe file since the assistant was last opened in this browser.
 */
export const useRecipeNewsStore = create<RecipeNewsState>((set) => ({
    news: [],
    check: async () => {
        // The dev server shows its own source file; the published copy is no news there.
        if (import.meta.env.DEV && localStorage.getItem('aura-recipes-remote') !== '1') return;
        const r = await loadRecipes(SHIPPED, fetch, useConfigStore.getState().frontend.recipeChannel);
        if (r.source !== 'remote' && r.source !== 'cache') return;
        set({ news: recipeNews(r.recipes, readSeenRecipes(SHIPPED)) });
    },
    markSeen: (recipes) => {
        markRecipesSeen(recipes);
        set({ news: [] });
    },
}));

/** Checks once on mounting and then every few hours while the editor stays open. */
export function startRecipeNewsWatch(): () => void {
    const check = () => void useRecipeNewsStore.getState().check();
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => clearInterval(timer);
}
