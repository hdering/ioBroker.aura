# Dashboard recipes (published)

`recipes.json` holds the templates of the page assistant ("Seiten-Assistent", #1089). Every
AURA fetches it from GitHub (`main`) when the assistant opens, so a new or improved page
reaches installations without a release. Offline or on an error the assistant uses the last
fetched copy, then the recipes shipped with the installed version.

- Edit `src-vis/data/dashboardRecipes.json`, not this file.
- `npm run dashboard-recipes:publish` copies it here with today's date; commit and push.
- A recipe that uses something only newer code understands (a new need kind, derive or slot
  field) gets `"format": <n>` with n = `RECIPE_FORMAT` of that code
  (`src-vis/utils/recipeSource.ts`, raise it there). Older installations skip it.
- Each remote recipe is checked on its own (`checkRecipe`, allowed widget types); options that
  load or run something (html, url, script, click actions …) are stripped.
