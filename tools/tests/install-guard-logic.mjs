// Config copy of another ioBroker installation (#1099) — utils/installGuard.ts:
//   - same id: nothing happens
//   - browser without a stored id: takes the id over, drops nothing
//   - different id: config keys + their dirty flags dropped, other keys kept, reload
//   - no answer / no id from the adapter: nothing happens
//
//   node tools/tests/install-guard-logic.mjs
//
// No dev server needed — useIoBroker / persistManager are stubbed, the module is bundled with esbuild.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-install-guard-logic-${process.pid}.mjs`);
const stubs = {
    name: 'stubs',
    setup(b) {
        b.onResolve({ filter: /hooks\/useIoBroker$/ }, () => ({ path: 'useIoBroker', namespace: 'stub' }));
        b.onResolve({ filter: /store\/persistManager$/ }, () => ({ path: 'persistManager', namespace: 'stub' }));
        b.onResolve({ filter: /utils\/namespace$|^\.\/namespace$/ }, () => ({ path: 'namespace', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
            contents: {
                useIoBroker: 'export const getStateChecked = (...a) => globalThis.__stub.read(...a);',
                persistManager:
                    "export const IOBROKER_STATE_MAP = { 'aura-dashboard': 'x', 'aura-theme': 'y' };" +
                    "export const clearDirtyFlag = (k) => localStorage.removeItem('_aura_dirty:' + k);" +
                    'export const isScreenshotMode = () => false;',
                namespace: "export const NS = 'aura.0';",
            }[args.path],
            loader: 'js',
        }));
    },
};
await build({
    stdin: { contents: "export * from './src-vis/utils/installGuard.ts';", resolveDir: process.cwd(), loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
    plugins: [stubs],
});
const { checkInstallation } = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

let failed = 0;
const eq = (name, got, want) => {
    const g = JSON.stringify(got);
    const w = JSON.stringify(want);
    const ok = g === w;
    if (!ok) failed++;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` — got ${g}, want ${w}`}`);
};

function setup(storage, read) {
    const map = new Map(Object.entries(storage));
    globalThis.localStorage = {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
    };
    let reloads = 0;
    globalThis.window = { location: { reload: () => reloads++ } };
    globalThis.console.warn = () => {};
    globalThis.__stub = { read: async (id) => (id === 'aura.0.info.installId' ? read : { ok: false, state: null }) };
    return { map, reloads: () => reloads };
}

const copy = {
    'aura-dashboard': '{"old":1}',
    'aura-theme': '{"t":1}',
    '_aura_dirty:aura-dashboard': '1',
    'aura-connection': 'keep',
};

{
    const { map, reloads } = setup({ ...copy, 'aura-install-id': 'A' }, { ok: true, state: { val: 'A' } });
    eq('same id: no reload', await checkInstallation(), false);
    eq('same id: copy kept', [map.get('aura-dashboard'), reloads()], ['{"old":1}', 0]);
}
{
    const { map, reloads } = setup({ ...copy }, { ok: true, state: { val: 'B' } });
    eq('no stored id: no reload', await checkInstallation(), false);
    eq(
        'no stored id: id taken over, copy kept',
        [map.get('aura-install-id'), map.get('aura-dashboard'), reloads()],
        ['B', '{"old":1}', 0],
    );
}
{
    const { map, reloads } = setup({ ...copy, 'aura-install-id': 'A' }, { ok: true, state: { val: 'B' } });
    eq('other installation: reloads', await checkInstallation(), true);
    eq('other installation: config + dirty flag dropped, rest kept, new id', [...map.keys()].sort(), [
        'aura-connection',
        'aura-install-id',
    ]);
    eq('other installation: id stored, one reload', [map.get('aura-install-id'), reloads()], ['B', 1]);
}
{
    const { map } = setup({ ...copy, 'aura-install-id': 'A' }, { ok: false, state: null });
    eq('no answer: nothing happens', [await checkInstallation(), map.get('aura-dashboard')], [false, '{"old":1}']);
}
{
    const { map } = setup({ ...copy, 'aura-install-id': 'A' }, { ok: true, state: null });
    eq('adapter without id: nothing happens', [await checkInstallation(), map.get('aura-install-id')], [false, 'A']);
}
{
    setup({ ...copy }, null);
    globalThis.__stub.read = () => Promise.reject(new Error('socket gone'));
    eq('read throws: no reload, no error', await checkInstallation(), false);
}

if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
}
console.log('\nall passed');
