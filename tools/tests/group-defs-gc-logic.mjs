// The editor's group-def GC must not drop the groups of PIN-protected views it
// holds only as stubs.
//
//   node tools/tests/group-defs-gc-logic.mjs
//
// src-vis/utils/groupTypes.ts (orphanGroupDefIds), bundled with esbuild. An editor
// without the vault content (no admin session, vault read not through yet) has the
// adapter's redacted stub: no widgets, so every group behind the PIN looked
// orphaned and lost its children on the next save.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const entry = join(cache, `aura-group-gc-entry-${process.pid}.ts`);
const bundle = join(cache, `aura-group-gc-logic-${process.pid}.mjs`);
writeFileSync(entry, `export * from ${JSON.stringify(join(process.cwd(), 'src-vis/utils/groupTypes.ts'))};\n`);
await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const m = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });
rmSync(entry, { force: true });

let failed = 0;
function check(name, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) failed++;
    console.log(
        `${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` - got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`,
    );
}

const grp = (id, defId) => ({ id, type: 'group', gridPos: { x: 0, y: 0, w: 4, h: 2 }, options: { defId } });
const val = (id) => ({ id, type: 'value', gridPos: { x: 0, y: 0, w: 4, h: 2 }, options: {} });
const defs = {
    'gd-open': [val('k1'), grp('k2', 'gd-nested')],
    'gd-nested': [val('k3')],
    'gd-pin': [val('k4')],
    'gd-orphan': [val('k5')],
};
const layouts = (pinTab, extra = {}) => [
    {
        id: 'L',
        sections: [
            {
                id: 's',
                ...extra,
                tabs: [{ id: 'open', widgets: [grp('w1', 'gd-open')] }, pinTab],
            },
        ],
    },
];

// Editor with the vault content merged: the PIN group is referenced, only the orphan goes.
check(
    'unlocked: only the real orphan',
    m.orphanGroupDefIds(defs, layouts({ id: 'pin', pin: '__keep__', widgets: [grp('w2', 'gd-pin')] }), []),
    ['gd-orphan'],
);
check(
    'a tab stub keeps every def',
    m.orphanGroupDefIds(defs, layouts({ id: 'pin', pinProtected: true, widgets: [] }), []),
    [],
);
check(
    'a section stub keeps every def',
    m.orphanGroupDefIds(defs, layouts({ id: 'pin', widgets: [] }, { pinProtected: true }), []),
    [],
);
check(
    'a tab only known from the vault (_vaultKeep) keeps every def',
    m.orphanGroupDefIds(defs, layouts({ id: 'pin', _vaultKeep: true, widgets: [] }), []),
    [],
);
check(
    'a widget stub keeps every def',
    m.orphanGroupDefIds(defs, layouts({ id: 'pin', widgets: [{ id: 'w3', type: 'group', pinProtected: true }] }), []),
    [],
);
// Views restricted to some ioBroker users (#1091) are stubs as well (`accessProtected`).
check(
    'a restricted section stub keeps every def',
    m.orphanGroupDefIds(defs, layouts({ id: 'pin', widgets: [] }, { accessProtected: true }), []),
    [],
);
check(
    'a restricted tab stub keeps every def',
    m.orphanGroupDefIds(defs, layouts({ id: 'pin', accessProtected: true, widgets: [] }), []),
    [],
);
check(
    'a restricted widget stub keeps every def',
    m.orphanGroupDefIds(
        defs,
        layouts({ id: 'pin', widgets: [{ id: 'w3', type: 'group', accessProtected: true }] }),
        [],
    ),
    [],
);
check(
    'a group in a popup view is referenced',
    m.orphanGroupDefIds(defs, layouts({ id: 'pin', widgets: [] }), [{ id: 'v', widgets: [grp('p1', 'gd-pin')] }]),
    ['gd-orphan'],
);
check('nothing loaded yet: nothing pruned', m.orphanGroupDefIds(defs, [], []), []);

if (failed) {
    console.log(`\n${failed} check(s) failed`);
    process.exit(1);
}
console.log('\ngroup-defs-gc-logic: all checks passed');
