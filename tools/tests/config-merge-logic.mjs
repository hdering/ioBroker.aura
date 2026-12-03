// Two admins editing at once: a save must merge with what the other one saved
// meanwhile instead of writing it over.
//
//   node tools/tests/config-merge-logic.mjs
//
// Bundles src-vis/utils/configMerge.ts with esbuild and checks the three-way merge
// on dashboard-shaped data (layouts → sections → tabs → widgets, all lists by id).
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const entry = join(cache, `aura-config-merge-entry-${process.pid}.ts`);
const bundle = join(cache, `aura-config-merge-logic-${process.pid}.mjs`);
writeFileSync(entry, `export * from ${JSON.stringify(join(process.cwd(), 'src-vis/utils/configMerge.ts'))};\n`);
await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const { mergeConfig, mergeConfigRaw } = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });
rmSync(entry, { force: true });

let failed = 0;
function check(name, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) {
        failed++;
        console.error(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
    } else console.log(`ok   ${name}`);
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const dash = (widgets, extra = {}) => ({
    state: {
        activeLayoutId: 'L1',
        layouts: [{ id: 'L1', name: 'Haus', sections: [{ id: 'S1', tabs: [{ id: 'T1', name: 'Start', widgets }] }] }],
        ...extra,
    },
    version: 3,
});
const widgetsOf = (d) => d.state.layouts[0].sections[0].tabs[0].widgets;
const w = (id, title, x = 0) => ({ id, type: 'value', title, x, y: 0, w: 2, h: 1 });

const base = dash([w('a', 'A'), w('b', 'B'), w('c', 'C')]);

// 1. Different widgets edited on each side → both changes survive.
{
    const local = clone(base);
    widgetsOf(local)[0].title = 'A lokal';
    const remote = clone(base);
    widgetsOf(remote)[2].title = 'C remote';
    const r = mergeConfig(base, local, remote);
    check(
        'different widgets: titles',
        widgetsOf(r.value).map((x) => x.title),
        ['A lokal', 'B', 'C remote'],
    );
    check('different widgets: no conflict', r.conflicts, 0);
}

// 2. Widget added remotely, another added locally → both present, order kept.
{
    const local = clone(base);
    widgetsOf(local).push(w('l', 'L'));
    const remote = clone(base);
    widgetsOf(remote).splice(1, 0, w('r', 'R'));
    const r = mergeConfig(base, local, remote);
    check(
        'both added',
        widgetsOf(r.value).map((x) => x.id),
        ['a', 'r', 'b', 'c', 'l'],
    );
}

// 3. Removed remotely, untouched locally → stays removed.
{
    const local = clone(base);
    widgetsOf(local)[0].title = 'A lokal';
    const remote = clone(base);
    widgetsOf(remote).splice(1, 1);
    const r = mergeConfig(base, local, remote);
    check(
        'remote removal kept',
        widgetsOf(r.value).map((x) => x.id),
        ['a', 'c'],
    );
}

// 4. Removed locally but edited remotely → the remote edit survives (no silent loss).
{
    const local = clone(base);
    widgetsOf(local).splice(1, 1);
    const remote = clone(base);
    widgetsOf(remote)[1].title = 'B remote';
    const r = mergeConfig(base, local, remote);
    check(
        'local removal vs remote edit',
        widgetsOf(r.value).map((x) => x.title),
        ['A', 'B remote', 'C'],
    );
    check('local removal vs remote edit: conflict counted', r.conflicts, 1);
}

// 5. Same field changed on both sides → this editor wins, conflict counted.
{
    const local = clone(base);
    widgetsOf(local)[0].title = 'A lokal';
    const remote = clone(base);
    widgetsOf(remote)[0].title = 'A remote';
    widgetsOf(remote)[0].x = 4;
    const r = mergeConfig(base, local, remote);
    check('same widget, same field: ours', widgetsOf(r.value)[0].title, 'A lokal');
    check('same widget, other field: theirs', widgetsOf(r.value)[0].x, 4);
    check('same field conflict counted', r.conflicts, 1);
}

// 6. Remote reordered, local edited → remote order, local edit.
{
    const local = clone(base);
    widgetsOf(local)[1].title = 'B lokal';
    const remote = clone(base);
    widgetsOf(remote).reverse();
    const r = mergeConfig(base, local, remote);
    check(
        'remote reorder',
        widgetsOf(r.value).map((x) => x.title),
        ['C', 'B lokal', 'A'],
    );
}

// 7. New tab remotely, widget edit locally (the reported case: session 2 adds, session 1 saves).
{
    const local = clone(base);
    widgetsOf(local)[0].title = 'A lokal';
    const remote = clone(base);
    remote.state.layouts[0].sections[0].tabs.push({ id: 'T2', name: 'Neu', widgets: [w('z', 'Z')] });
    const r = mergeConfig(base, local, remote);
    check(
        'remote tab kept',
        r.value.state.layouts[0].sections[0].tabs.map((t) => t.id),
        ['T1', 'T2'],
    );
    check('local edit kept', widgetsOf(r.value)[0].title, 'A lokal');
}

// 8. Navigation state: local's own value is kept when the remote did not change it.
{
    const local = clone(base);
    local.state.activeLayoutId = 'L2';
    const remote = clone(base);
    widgetsOf(remote)[0].title = 'A remote';
    const r = mergeConfig(base, local, remote);
    check('local nav kept', r.value.state.activeLayoutId, 'L2');
    check('remote edit taken', widgetsOf(r.value)[0].title, 'A remote');
}

// 9. Object maps (group defs: id → def), key removed remotely.
{
    const b = { g1: { children: [w('x', 'X')] }, g2: { children: [] } };
    const l = clone(b);
    l.g1.children.push(w('y', 'Y'));
    const rm = clone(b);
    delete rm.g2;
    const r = mergeConfig(b, l, rm);
    check('map: remote delete + local add', Object.keys(r.value), ['g1']);
    check(
        'map: local child kept',
        r.value.g1.children.map((c) => c.id),
        ['x', 'y'],
    );
}

// 10. Raw entry point: invalid JSON → null (caller writes local unchanged).
check('raw: invalid json', mergeConfigRaw('{', '{}', '{}'), null);
{
    const local = clone(base);
    widgetsOf(local)[0].title = 'A lokal';
    const remote = clone(base);
    widgetsOf(remote)[2].title = 'C remote';
    const out = mergeConfigRaw(JSON.stringify(base), JSON.stringify(local), JSON.stringify(remote));
    check(
        'raw: merged',
        widgetsOf(JSON.parse(out.raw)).map((x) => x.title),
        ['A lokal', 'B', 'C remote'],
    );
}

if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
}
console.log('\nall config-merge checks passed');
