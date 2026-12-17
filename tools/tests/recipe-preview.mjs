// Page assistant (#1089): the preview of recipes as the user would see them, and, beside it,
// a hand-built tab to compare with. Against the dev server (npm run dev).
//
//   node tools/tests/recipe-preview.mjs --recipes openings,alarms [--values http://host:8087]
//        [--pattern 'hm-rpc.*,unifi.*'] [--compare tab.json] [--font-scale 1.3] [--out dir]
//
//   --recipes   recipe ids to switch on; one screenshot of the assistant per page
//   --values    a simple-api instance to READ the current values from (GET /states, nothing
//               else). The dev server's own instance may be a copy without live values, and a
//               contact without a value reads „Offen“. Every value is served to the page by
//               the harness, so no widget asks the instance behind the dev server.
//   --pattern   which states to read (default *)
//   --objects   also take the object tree from the --values instance (GET /objects per type,
//               read only) instead of the one behind the dev server: the assistant finds what
//               that installation has (a copy may lack instances, e.g. no unifi)
//   --compare   a tab as aura_tab returns it ({ tab: { widgets } } or { widgets }), rendered
//               with the same values: the page the recipe should look like
//   --compare-tab  the same, read from the dashboard of the --values instance by tab id or
//               name (GET getPlainValue/aura.0.config.dashboard, read only)
//   --font-scale  dashboard font scale for both (the user's dashboards use 1.3)
//
// Writes go nowhere: the harness blocks them (captureWrites). The objects come from the
// instance behind the dev server, as in the assistant.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const recipes = (arg('recipes', '') || '').split(',').filter(Boolean);
const valuesUrl = arg('values', process.env.AURA_VALUES_URL);
const patterns = arg('pattern', '*').split(',');
const compare = arg('compare');
const compareTab = arg('compare-tab');
const useObjects = process.argv.includes('--objects');
const fontScale = Number(arg('font-scale', '1.3'));
const out = arg('out', join(process.cwd(), 'tools', 'tests', 'out', 'recipe-preview'));
mkdirSync(out, { recursive: true });

/** Current values, read through simple-api: { id: { val, ts, ack } }. */
async function readValues() {
    if (!valuesUrl) {
        return {};
    }
    const all = {};
    for (const p of patterns) {
        const res = await fetch(`${valuesUrl.replace(/\/$/, '')}/states?pattern=${encodeURIComponent(p)}`);
        if (!res.ok) {
            throw new Error(`simple-api ${res.status}`);
        }
        Object.assign(all, await res.json());
    }
    const mocks = {};
    for (const [id, s] of Object.entries(all)) {
        if (s && 'val' in s) {
            mocks[id] = { val: s.val, ts: s.ts, ack: s.ack };
        }
    }
    return mocks;
}

const LAYOUT = {
    id: 'l-dev',
    name: 'Haus',
    slug: 'haus',
    activeSectionId: 'sec',
    sections: [
        {
            id: 'sec',
            name: 'Main',
            slug: 'main',
            activeTabId: 'tab',
            tabs: [{ id: 'tab', name: 'Wohnen', slug: 'wohnen', widgets: [] }],
        },
    ],
};

/** The object tree of the --values instance, as getObjectView rows per type. */
async function readObjects() {
    if (!useObjects || !valuesUrl) {
        return null;
    }
    const byType = {};
    for (const type of ['state', 'channel', 'device', 'enum', 'instance']) {
        const res = await fetch(`${valuesUrl.replace(/\/$/, '')}/objects?pattern=*&type=${type}`);
        if (!res.ok) {
            throw new Error(`simple-api objects ${res.status}`);
        }
        byType[type] = Object.entries(await res.json()).map(([id, value]) => ({ id, value }));
    }
    return byType;
}

const values = await readValues();
const objects = await readObjects();
if (objects) {
    console.log(`${objects.state.length} states, ${objects.instance.length} instances from ${valuesUrl}`);
}
console.log(`${Object.keys(values).length} values${valuesUrl ? ` from ${valuesUrl}` : ''}`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 2200, height: 1300 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

async function boot() {
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
        localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 }));
        localStorage.removeItem('aura-recipe-assist-v2');
    });
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
    await page.evaluate(
        ({ values, fontScale, objects }) => {
            const shot = window.__auraShot;
            if (objects) {
                shot.mockObjectView(objects);
            }
            shot.captureWrites(true);
            shot.setFrontend({ fontScale });
            // Served for every read (getState) and put in the cache for every subscriber.
            shot.mockServerState(values);
            shot.mock(values);
        },
        { values, fontScale, objects },
    );
}

/**
 * The widgets of tab `key` (id or name) in the dashboard of the --values instance.
 *
 * @param key
 */
async function readTab(key) {
    const res = await fetch(`${valuesUrl.replace(/\/$/, '')}/getPlainValue/aura.0.config.dashboard`);
    let data = await res.json();
    if (typeof data === 'string') {
        data = JSON.parse(data);
    }
    const layouts = data.state?.layouts ?? data.layouts ?? [];
    for (const l of layouts) {
        for (const sec of l.sections ?? []) {
            for (const t of sec.tabs ?? []) {
                if (t.id === key || t.name === key) {
                    return t.widgets ?? [];
                }
            }
        }
    }
    throw new Error(`tab ${key} not found`);
}

if (compare || compareTab) {
    await boot();
    const raw = compare ? JSON.parse(readFileSync(compare, 'utf8')) : { widgets: await readTab(compareTab) };
    const widgets = raw.tab?.widgets ?? raw.widgets ?? raw;
    await page.evaluate((w) => window.__auraShot.showWidgets(w), widgets);
    await page.waitForTimeout(3000);
    await page.evaluate((v) => window.__auraShot.mock(v), values);
    await page.waitForTimeout(1000);
    const file = join(out, 'compare.png');
    await page.screenshot({ path: file, fullPage: true });
    console.log(`compare: ${file}`);
}

if (recipes.length) {
    await boot();
    await page.evaluate((l) => window.__auraShot.seed({ layouts: [l] }), LAYOUT);
    await page.evaluate(() => {
        window.location.hash = '#/admin/editor';
    });
    const open = page.locator('[data-aura-recipe-assist-open]');
    await open.waitFor({ timeout: 30000 });
    await open.click();
    const dlg = page.locator('[data-aura-recipe-assist]');
    // Step 1 of the assistant: the templates.
    await dlg.locator('input[type=checkbox][data-aura-recipe]').first().waitFor({ timeout: 120000 });
    for (const el of await dlg.locator('input[type=checkbox][data-aura-recipe]').all()) {
        const id = await el.getAttribute('data-aura-recipe');
        if ((await el.isChecked()) !== recipes.includes(id)) {
            await el.click();
        }
    }
    await page.waitForTimeout(1000);
    // Step 2: the datapoints, page by page.
    await dlg.locator('[data-aura-recipe-next]').click();
    await page.waitForTimeout(800);
    const keys = await dlg
        .locator('[data-aura-recipe-page]')
        .evaluateAll((els) => els.map((e) => e.dataset.auraRecipePage));
    for (const key of keys) {
        await dlg.locator(`[data-aura-recipe-page="${key}"]`).click();
        await page.waitForTimeout(2500);
        await page.evaluate((v) => window.__auraShot.mock(v), values);
        await page.waitForTimeout(800);
        const slots = await dlg
            .locator('[data-aura-recipe-slot]')
            .evaluateAll((els) =>
                els.map((e) => `${e.dataset.auraRecipeSlot}: ${e.innerText.replace(/\s+/g, ' ').slice(0, 80)}`),
            );
        const missing = await dlg.locator('[data-aura-recipe-missing]').allInnerTexts();
        // Step 3: the preview of the same page.
        await dlg.locator('[data-aura-recipe-phase-btn="preview"]').click();
        await page.waitForTimeout(2500);
        await page.evaluate((v) => window.__auraShot.mock(v), values);
        await page.waitForTimeout(800);
        const file = join(out, `${key.replace(/[^\w-]/g, '_')}.png`);
        await dlg.screenshot({ path: file });
        await dlg.locator('[data-aura-recipe-phase-btn="points"]').click();
        await page.waitForTimeout(500);
        console.log(`\n${key}: ${file}\n  ${slots.join('\n  ')}${missing.length ? `\n  ${missing.join(' ')}` : ''}`);
    }
}

if (errors.length) {
    console.log('page errors:', errors.slice(0, 5));
}
await browser.close();
