// Room pages of the page assistant (#1089, src-vis/utils/roomPage.ts) in the real frontend:
// do they fit a 1280 × 800 tablet and a 1910 × 1190 screen without scrolling, is text cut?
//
//   npx vite --host 127.0.0.1 --port 5231 --strictPort      (AURA_IOBROKER_URL=http://127.0.0.1:9)
//   node tools/tests/room-page-fit.mjs --dump <dir> [--rooms A,B] [--sizes 1280x800,1910x1190]
//        [--compare <dir with exported tabs>] [--out <dir>] [--off slot,slot]
//
// --dump: a folder with objects.json ({ id: object }) and values.json ({ id: { val, ts, ack } }),
// as the simple-api answers /objects and /states. Everything is served from these files, writes
// are blocked, nothing talks to an ioBroker. Chart curves are made up around the current value.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';

const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = process.env.AURA_BASE ?? 'http://127.0.0.1:5231';
const dump = arg('dump');
const out = arg('out', join(process.cwd(), 'tools', 'tests', 'out', 'room-page-fit'));
const sizes = arg('sizes', '1280x800,1910x1190')
    .split(',')
    .map((s) => s.split('x').map(Number));
const only = (arg('rooms', '') || '').split(',').filter(Boolean);
const compare = arg('compare');
const off = new Set((arg('off', '') || '').split(',').filter(Boolean));
mkdirSync(out, { recursive: true });

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-room-fit-${process.pid}.mjs`);
await build({
    stdin: {
        contents: [
            "export { buildRecipeContext, resolveRoomRecipe } from './src-vis/utils/dashboardRecipes.ts';",
            "export { buildRecipePage } from './src-vis/utils/recipeWidgets.ts';",
            "export { default as recipes } from './src-vis/data/dashboardRecipes.json';",
        ].join('\n'),
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
});
const R = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const objects = JSON.parse(readFileSync(join(dump, 'objects.json'), 'utf8'));
for (const [id, o] of Object.entries(objects)) {
    o._id ??= id;
}
const all = JSON.parse(readFileSync(join(dump, 'values.json'), 'utf8'));
const GRID = { cols: 104, rows: 36, rowHeight: 20, gap: 8, fontScale: 1.3, width: 1878, colWidth: 10, tabletRows: 26 };
const ctx = R.buildRecipeContext(objects, { lang: 'de' });
const recipe = R.recipes.find((r) => r.id === 'room');
const pages = R.resolveRoomRecipe(recipe, ctx)
    .filter((r) => !only.length || only.includes(r.room))
    .map((r) => {
        const page = R.buildRecipePage(r.recipe, r, ctx, GRID, { off });
        return { key: r.room, widgets: page.widgets, rows: page.rowsUsed };
    });
if (compare) {
    for (const f of readdirSync(compare).filter((x) => x.endsWith('.json'))) {
        const tab = JSON.parse(readFileSync(join(compare, f), 'utf8')).tab;
        pages.push({ key: `ref-${f.replace('.json', '')}`, widgets: tab.widgets, rows: 26 });
    }
}

// Only what the pages can show: the enums and the devices named in the rooms.
const roots = new Set(
    Object.values(objects)
        .filter((o) => o.type === 'enum')
        .flatMap((o) => o.common?.members ?? [])
        .map((m) => m.split('.').slice(0, 3).join('.')),
);
const text = JSON.stringify(pages);
const wanted = (id) => roots.has(id.split('.').slice(0, 3).join('.')) || text.includes(`"${id}"`);
const view = {};
const values = {};
for (const [id, value] of Object.entries(objects)) {
    if (value.type === 'enum' || wanted(id)) {
        (view[value.type] ??= []).push({ id, value });
    }
}
for (const [id, s] of Object.entries(all)) {
    if (s && 'val' in s && wanted(id)) {
        values[id] = { val: s.val, ts: s.ts, ack: s.ack };
    }
}
const history = {};
const now = Date.now();
for (const id of new Set(
    pages.flatMap((p) => p.widgets.flatMap((w) => (w.options?.echartSeries ?? []).map((s) => s.datapointId))),
)) {
    const v = Number(values[id]?.val ?? 21);
    history[id] = Array.from({ length: 289 }, (_, i) => {
        const wave = Math.sin(i / 38) * 0.5 + Math.sin(i / 11) * 0.12;
        return [now - (288 - i) * 300000, Math.round((v + wave * (v > 30 ? 4 : 1.2)) * 10) / 10];
    });
}

const slug = (k) => k.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const layout = {
    id: 'l',
    name: 'Haus',
    slug: 'default',
    activeSectionId: 's',
    sections: [
        {
            id: 's',
            name: 'Räume',
            slug: 'raeume',
            icon: 'House',
            activeTabId: 't0',
            // As the assistant creates it.
            settings: { gridWidthMode: 'fluid', gridHeightMode: 'fill', tabletBreakpoint: 1280, tabletCols: 2 },
            tabs: pages.map((p, i) => ({ id: `t${i}`, name: p.key, slug: slug(p.key), widgets: p.widgets })),
        },
        {
            id: 's2',
            name: 'Start',
            slug: 'start',
            activeTabId: 'x',
            tabs: [{ id: 'x', name: 'x', slug: 'x', widgets: [] }],
        },
    ],
};
const FRONTEND = {
    showHeader: false,
    guidelinesEnabled: false,
    guidelinesShowResolution: false,
    gridRowHeight: 20,
    gridSnapX: 10,
    gridGap: 8,
    widgetPadding: 8,
    fontScale: 1.3,
    controlScale: 1.3,
    mobileBreakpoint: 600,
    layoutDrawerEnabled: true,
    layoutDrawerPlacement: 'sidebar',
    layoutDrawerWidth: 270,
    layoutDrawerEntryStyle: 'bulletAndName',
    layoutDrawerEntryHeight: 48,
};

const browser = await chromium.launch();
let bad = 0;
await Promise.all(
    sizes.map(async ([width, height]) => {
        const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
        page.on('pageerror', (e) => console.log(`page error ${width}: ${e.message}`));
        await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
        await page.evaluate(
            ({ view, values, history, layout, FRONTEND }) => {
                const s = window.__auraShot;
                s.captureWrites(true);
                s.mockObjectView(view);
                s.mockObject(Object.fromEntries(Object.values(view).flatMap((r) => r.map((x) => [x.id, x.value]))));
                s.mockHistory(history);
                s.setFrontend(FRONTEND);
                s.mockServerState(values);
                s.seed({ layouts: [layout] });
                s.simulateReconnect(values);
                s.mock(values);
            },
            { view, values, history, layout, FRONTEND },
        );
        for (const [i, p] of pages.entries()) {
            await page.evaluate((h) => (window.location.hash = h), `#/view/default/s/raeume/tab/${slug(p.key)}`);
            await page.waitForTimeout(i ? 1600 : 5000);
            await page.evaluate((v) => {
                window.__auraShot.simulateReconnect(v);
                window.__auraShot.mock(v);
            }, values);
            await page.waitForTimeout(1500);
            const found = await page.evaluate(() => {
                const res = [];
                const shown = (e) => e.checkVisibility?.({ visibilityProperty: true }) && e.getClientRects().length;
                const name = (e) => (e.innerText || '').replace(/\s+/g, ' ').slice(0, 50);
                for (const e of document.querySelectorAll('.aura-scroll, .aura-scroll *')) {
                    if (!shown(e)) {
                        continue;
                    }
                    const cs = getComputedStyle(e);
                    if (/auto|scroll/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1) {
                        res.push(`scrollt senkrecht ${e.scrollHeight - e.clientHeight}px: ${name(e)}`);
                    }
                    if (/auto|scroll/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1) {
                        res.push(`scrollt waagerecht ${e.scrollWidth - e.clientWidth}px: ${name(e)}`);
                    }
                    if (cs.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1 && name(e)) {
                        res.push(`Text gekürzt: ${name(e)}`);
                    }
                }
                return [...new Set(res)];
            });
            bad += found.length;
            const file = join(out, `${slug(p.key)}-${width}x${height}.png`);
            await page.screenshot({ path: file });
            console.log(`${width}x${height} ${p.key} (${p.rows} Zeilen): ${found.length ? found.join(' | ') : 'ok'}`);
        }
    }),
);
await browser.close();
process.exit(bad ? 1 : 0);
