// Size of a widget set in grid cells from the edit dialog (issue #1086): the resized
// widget keeps its place, everything it now covers moves below it.
//
//   node tools/tests/grid-resize-logic.mjs
//
// No dev server needed - utils/gridResize.ts is pure and is bundled with esbuild.
// The dialog section itself is covered by widget-size-section.mjs.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-grid-resize-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export * from './src-vis/utils/gridResize.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const { resizeInGrid } = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const eq = (name, got, want) =>
    results.push({
        name,
        ok: JSON.stringify(got) === JSON.stringify(want),
        detail: `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    });
const ok = (name, cond, detail = '') => results.push({ name, ok: !!cond, detail });

const wd = (id, x, y, w, h) => ({ id, type: 'value', title: id, datapoint: '', gridPos: { x, y, w, h } });
const pos = (list) => Object.fromEntries(list.map((it) => [it.id, Object.values(it.gridPos).join(',')]));

// Wider into the neighbour on the right: the neighbour goes below.
{
    const items = [wd('a', 0, 0, 2, 2), wd('b', 2, 0, 2, 2), wd('c', 0, 2, 4, 1)];
    const out = resizeInGrid(items, 'a', 4, 2, 12);
    eq('wider: a takes 4 cells, b moves below a, c below b', pos(out), {
        a: '0,0,4,2',
        b: '2,2,2,2',
        c: '0,4,4,1',
    });
}

// The resized widget keeps its place even when the covered one starts higher up.
{
    const items = [wd('tall', 4, 0, 2, 4), wd('x', 0, 2, 2, 2)];
    const out = resizeInGrid(items, 'x', 6, 2, 12);
    eq('x stays at its row, the taller neighbour yields', pos(out), { tall: '4,4,2,4', x: '0,2,6,2' });
}

// Taller: the widget below is pushed, one beside it is not.
{
    const items = [wd('a', 0, 0, 2, 2), wd('below', 0, 2, 2, 2), wd('beside', 2, 0, 2, 4)];
    const out = resizeInGrid(items, 'a', 2, 5, 12);
    eq('taller: only the one below moves', pos(out), { a: '0,0,2,5', below: '0,5,2,2', beside: '2,0,2,4' });
    ok('untouched widget is the same object', out[2] === items[2]);
}

// Smaller: nobody moves (the grid packs the gap itself).
{
    const items = [wd('a', 0, 0, 4, 4), wd('b', 0, 4, 2, 2)];
    const out = resizeInGrid(items, 'a', 2, 2, 12);
    eq('smaller: no neighbour moves', pos(out), { a: '0,0,2,2', b: '0,4,2,2' });
    ok('smaller: b is the same object', out[1] === items[1]);
}

// Width is capped to the grid, and a widget running past the right edge moves left.
{
    const items = [wd('a', 8, 0, 2, 2)];
    eq('wider than the grid: capped to cols', pos(resizeInGrid(items, 'a', 40, 2, 12)), { a: '0,0,12,2' });
    eq('past the right edge: moves left', pos(resizeInGrid(items, 'a', 6, 2, 12)), { a: '6,0,6,2' });
}

// Minimum 1×1, rounding, unknown id.
{
    const items = [wd('a', 0, 0, 2, 2)];
    eq('below 1 becomes 1', pos(resizeInGrid(items, 'a', 0, -3, 12)), { a: '0,0,1,1' });
    eq('fractions round', pos(resizeInGrid(items, 'a', 2.6, 3.4, 12)), { a: '0,0,3,3' });
    eq('unknown id changes nothing', pos(resizeInGrid(items, 'zz', 5, 5, 12)), { a: '0,0,2,2' });
}

// No overlaps left behind in a crowded grid.
{
    const items = [];
    for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 6; c++) {
            items.push(wd(`w${r}${c}`, c * 2, r * 2, 2, 2));
        }
    }
    const out = resizeInGrid(items, 'w11', 6, 3, 12);
    const clash = [];
    for (let i = 0; i < out.length; i++) {
        for (let j = i + 1; j < out.length; j++) {
            const a = out[i].gridPos;
            const b = out[j].gridPos;
            if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) {
                clash.push(`${out[i].id}/${out[j].id}`);
            }
        }
    }
    eq('crowded grid: nothing overlaps afterwards', clash, []);
    eq('crowded grid: the resized one stays put', out.find((it) => it.id === 'w11').gridPos, {
        x: 2,
        y: 2,
        w: 6,
        h: 3,
    });
}

// ── Report ──
const failed = results.filter((r) => !r.ok);
for (const r of results) {
    console.log(`${r.ok ? '  ok  ' : '  FAIL'} ${r.name}${r.ok ? '' : ` - ${r.detail}`}`);
}
console.log(`\ngrid-resize-logic: ${results.length - failed.length}/${results.length} passed\n`);
process.exit(failed.length ? 1 : 0);
