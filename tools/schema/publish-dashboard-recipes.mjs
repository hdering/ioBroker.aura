// Publishes the page assistant's dashboard recipes (#1089): copies
// src-vis/data/dashboardRecipes.json to dashboard-recipes/recipes.json, which every AURA
// fetches from GitHub (main) when the assistant opens — new or improved pages without a release.
//
//   npm run dashboard-recipes:publish          write the file (then commit + push it)
//   npm run dashboard-recipes:publish -- --check   only say whether it differs from the source
//
// Publishing is a step of its own on purpose: work in progress on the source file does not
// reach the installations until it is published. A recipe that needs code newer than the
// released versions carries "format": <n> (see RECIPE_FORMAT in src-vis/utils/recipeSource.ts);
// older installations skip it and keep their shipped copy.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = join(root, 'src-vis', 'data', 'dashboardRecipes.json');
const out = join(root, 'dashboard-recipes', 'recipes.json');
const formatMatch = /export const RECIPE_FORMAT = (\d+);/.exec(
    readFileSync(join(root, 'src-vis', 'utils', 'recipeSource.ts'), 'utf8'),
);
if (!formatMatch) {
    console.error('RECIPE_FORMAT not found in src-vis/utils/recipeSource.ts');
    process.exit(1);
}

const recipes = JSON.parse(readFileSync(src, 'utf8'));
const current = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;
const same = current && JSON.stringify(current.recipes) === JSON.stringify(recipes);

if (process.argv.includes('--check')) {
    console.log(
        same
            ? `dashboard-recipes/recipes.json: same as the source (${recipes.length} recipes, ${current.updated})`
            : 'dashboard-recipes/recipes.json: differs from the source — npm run dashboard-recipes:publish to publish',
    );
    process.exit(0);
}
if (same) {
    console.log(`dashboard-recipes/recipes.json: already published (${current.updated})`);
    process.exit(0);
}
const file = {
    format: Number(formatMatch[1]),
    updated: new Date().toISOString().slice(0, 10),
    recipes,
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(file, null, 4)}\n`);
console.log(`dashboard-recipes/recipes.json: ${recipes.length} recipes published (${file.updated}) — commit and push it`);
