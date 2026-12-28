// Sizes of what the device assistant inserts (#1098): every fixture device, in both insert
// modes, rendered in the real frontend at the grids a dashboard uses. A widget whose content
// scrolls or reaches past its card was inserted too small.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/device-assist-sizes.mjs [--verbose]
//
// No datapoint is written: values are mocked in the harness.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import { deviceObjects } from './fixtures/device-objects.mjs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const VERBOSE = process.argv.includes('--verbose');

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const load = async (entry) => {
    const out = join(cache, `aura-sizes-${entry.replace(/\W/g, '_')}-${process.pid}.mjs`);
    await build({
        entryPoints: [entry],
        bundle: true,
        platform: 'node',
        format: 'esm',
        outfile: out,
        logLevel: 'error',
    });
    const mod = await import(pathToFileURL(out).href);
    rmSync(out, { force: true });
    return mod;
};
const D = await load('src-vis/utils/deviceDetect.ts');
const M = await load('src-vis/utils/deviceWidgetMap.ts');

const objects = deviceObjects();
const devices = D.detectDevices(objects);

/** A plausible value per state, so every widget renders with content. */
function mockValues() {
    const out = {};
    for (const [id, o] of Object.entries(objects)) {
        if (o.type !== 'state') continue;
        const c = o.common ?? {};
        if (c.type === 'boolean') out[id] = false;
        else if (c.type === 'number')
            out[id] = typeof c.min === 'number' && typeof c.max === 'number' ? (c.min + c.max) / 2 : 21.5;
        else if (c.states && typeof c.states === 'object') out[id] = Object.keys(c.states)[0];
        else out[id] = 'text';
    }
    return out;
}

/** Inserts per device and mode, as the dialog builds them with its defaults. */
function inserts(grid) {
    const list = [];
    for (const d of devices) {
        for (const mode of ['combined', 'separate']) {
            const chosen = M.suggestWidgets(d, objects, mode).filter((s) => s.primary);
            if (!chosen.length) continue;
            const built = M.buildDeviceInsert(d, chosen, { titleFor: (s) => s.labelKey, grid });
            list.push({ device: d.id, mode, ...built });
        }
    }
    // Every layout the dialog offers, once per widget type.
    const seen = new Set();
    for (const d of devices) {
        for (const s of M.suggestWidgets(d, objects, 'separate')) {
            if (seen.has(s.type)) continue;
            seen.add(s.type);
            for (const layout of M.layoutChoices(s)) {
                const chosen = M.applyLayouts([s], () => layout);
                const built = M.buildDeviceInsert(d, chosen, { titleFor: (x) => x.labelKey, grid });
                list.push({ device: d.id, mode: `layout ${layout}`, ...built });
            }
        }
    }
    return list;
}

const GRIDS = [
    { name: 'default 20/10', gridRowHeight: 20, gridGap: 10, fontScale: 1 },
    { name: 'fine 10/5', gridRowHeight: 10, gridGap: 5, fontScale: 1 },
    { name: 'default, font 1.3', gridRowHeight: 20, gridGap: 10, fontScale: 1.3 },
];

const browser = await chromium.launch();
let failed = 0;
try {
    for (const g of GRIDS) {
        const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/?shot=1#/`);
        await page.waitForFunction(() => window.__auraShot?.ready, null, { timeout: 30000 });
        const grid = { rowHeight: g.gridRowHeight, gap: g.gridGap, fontScale: g.fontScale };
        const items = inserts(grid);
        await page.evaluate((v) => window.__auraShot.mock(v), mockValues());
        // One widget per insert, stacked; ids made unique.
        let y = 0;
        const widgets = [];
        const defs = {};
        items.forEach((it, i) => {
            const w = structuredClone(it.widget);
            w.id = `w${i}`;
            if (w.type === 'group') {
                const defId = `def${i}`;
                defs[defId] = Object.values(it.groupDefs)[0].map((c, k) => ({ ...c, id: `w${i}c${k}` }));
                w.options = { ...w.options, defId };
            }
            w.gridPos = { ...w.gridPos, x: 0, y };
            y += w.gridPos.h;
            widgets.push(w);
        });
        await page.evaluate((d) => window.__auraShot.groupDefs(d), defs);
        await page.evaluate(
            ([w, o]) => window.__auraShot.showWidgets(w, o),
            [widgets, { gridRowHeight: g.gridRowHeight, gridGap: g.gridGap, fontScale: g.fontScale }],
        );
        await page.waitForTimeout(2500);
        const rendered = await page.evaluate(() => window.__auraShot.rendered('tab'));
        const byId = new Map(rendered.map((r) => [r.id, r]));
        let bad = 0;
        items.forEach((it, i) => {
            const ids = [`w${i}`, ...(Object.values(it.groupDefs)[0]?.map((_, k) => `w${i}c${k}`) ?? [])];
            for (const id of ids) {
                const r = byId.get(id);
                if (!r) continue;
                const tooSmall = r.scrolls || (r.cutPx ?? 0) > 1;
                if (tooSmall) bad++;
                if (tooSmall || VERBOSE)
                    console.log(
                        `  ${tooSmall ? 'SMALL' : 'ok   '} [${g.name}] ${it.device} ${it.mode} ${id} ${r.type} ${r.rows} rows ${r.px}px content ${r.contentPx}px${r.cutPx ? ` cut ${r.cutPx}px` : ''}`,
                    );
            }
        });
        console.log(`${bad ? 'FAIL' : 'ok  '} ${g.name}: ${items.length} inserts, ${bad} too small`);
        if (bad) failed++;
        await ctx.close();
    }
} finally {
    await browser.close();
}
process.exit(failed ? 1 : 0);
