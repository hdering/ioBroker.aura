// The „New“ / „Changed“ marks of the page assistant stay until the user confirms them (#1089):
// opening and reopening keeps them, one tag confirms one template, the bar confirms all.
// Needs a dev server (AURA_BASE); the published recipe file is mocked.
//
//   node tools/tests/recipe-news-ui.mjs [--shot <file.png>]
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEditor } from './recipe-assist-boot.mjs';

const at = process.argv.indexOf('--shot');
const shotFile = at > 0 ? process.argv[at + 1] : undefined;
let failed = 0;
const check = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` got ${JSON.stringify(got)}`}`);
    failed += ok ? 0 : 1;
};

const recipes = JSON.parse(readFileSync('src-vis/data/dashboardRecipes.json', 'utf8'));
const gas = recipes.find((r) => r.id === 'gas');
const water = recipes.find((r) => r.id === 'water');
const published = {
    recipes: [
        { ...gas, description: { de: 'Anders', en: 'Other' } },
        { ...water, id: 'garden', title: { de: 'Garten', en: 'Garden' } },
    ],
};

const dump = mkdtempSync(join(tmpdir(), 'aura-news-'));
writeFileSync(
    join(dump, 'objects.json'),
    JSON.stringify({
        'enum.rooms.bad': { type: 'enum', common: { name: 'Bad', members: ['x.0.lamp'] }, native: {} },
        'x.0.lamp': { type: 'state', common: { name: 'Lampe', type: 'boolean', role: 'switch' }, native: {} },
    }),
);
const { browser, page, errors } = await openEditor(dump, /^$/, async (p) => {
    await p.addInitScript(() => localStorage.setItem('aura-recipes-remote', '1'));
    await p.route('**/dashboard-recipes/recipes.json', (r) =>
        r.fulfill({ json: published, headers: { 'access-control-allow-origin': '*' } }),
    );
});
rmSync(dump, { recursive: true });

const dlg = page.locator('[data-aura-recipe-assist]');
const badge = async () => {
    const b = page.locator('[data-aura-recipe-news]');
    return (await b.count()) ? Number(await b.getAttribute('data-aura-recipe-news')) : 0;
};
const marks = () => dlg.locator('[data-aura-recipe-fresh]').count();
const open = async () => {
    await page.locator('[data-aura-recipe-assist-open]').click({ timeout: 40000 });
    await dlg.locator('[data-aura-recipe-card="garden"]').waitFor({ timeout: 40000 });
};
const close = async () => {
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 10000 });
};

try {
    await page.locator('[data-aura-recipe-news]').waitFor({ timeout: 40000 });
    check('button before opening', await badge(), 2);
    await open();
    check('both marked', await marks(), 2);
    if (shotFile) await dlg.screenshot({ path: shotFile });
    await close();
    check('button after only opening', await badge(), 2);
    await open();
    check('still marked on reopening', await marks(), 2);

    const card = dlg.locator('[data-aura-recipe-card="garden"]');
    const was = await card.getAttribute('data-on');
    await card.locator('[data-aura-recipe-fresh]').click();
    check('one confirmed', [await marks(), await badge()], [1, 1]);
    check('confirming does not tick the template', await card.getAttribute('data-on'), was);
    await close();
    await open();
    check('the confirmed one stays confirmed', await marks(), 1);

    await dlg.locator('[data-aura-recipe-news-seen]').click();
    check('all confirmed', [await marks(), await badge()], [0, 0]);
    await close();
    await open();
    check('nothing marked on reopening', [await marks(), await badge()], [0, 0]);
    check('no page errors', errors, []);
} finally {
    await browser.close();
}
process.exit(failed ? 1 : 0);
