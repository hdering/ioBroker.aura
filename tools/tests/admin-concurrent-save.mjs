// Two admins editing at once: saving in session 1 must not write over what session 2
// saved meanwhile.
//
//   node tools/tests/admin-concurrent-save.mjs
//
// No dev server: stores, persistManager, configLoader and useConfigSync's apply step
// are bundled with esbuild, ioBroker I/O is stubbed, localStorage is an in-memory map,
// the state cache is a Map the test fills the way stateChange events would.
//   A. Session 1 edits widget a, session 2 saves an edit of widget b and a new tab —
//      session 1's save keeps all three, and its store shows the merged result.
//   B. No concurrent save: the written value is exactly this editor's.
//   C. Same field changed in both sessions: the saving session's value wins.
//   D. Saving again before the echo of the previous save arrived: the stale cache is
//      this tab's own predecessor, not another editor's change — nothing reverts.
// And the hint in the save bar (src-vis/store/remoteChangeNotice.ts):
//   E. Another session saves while this one edits → "held"; the save → "merged".
//   F. The echo of this tab's own save never raises a hint.
//   G. Discarding the edits takes the held-back change over → "applied".
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync, readFileSync, readdirSync } from 'node:fs';

const root = process.cwd();
const builtinDir = join(root, 'src-vis', 'data', 'builtinPopups');
const builtinMap = {};
for (const f of readdirSync(builtinDir).filter((n) => n.endsWith('.json'))) {
    builtinMap[`../data/builtinPopups/${f}`] = JSON.parse(readFileSync(join(builtinDir, f), 'utf8'));
}
const writes = []; // [id, val] the admin sent to ioBroker
const stateCache = new Map(); // what the subscription delivered last
globalThis.__writes = writes;
globalThis.__cache = stateCache;
const stubPlugin = {
    name: 'aura-test-stubs',
    setup(b) {
        b.onLoad({ filter: /popupConfigStore\.ts$/ }, () => ({
            contents: readFileSync(join(root, 'src-vis', 'store', 'popupConfigStore.ts'), 'utf8').replace(
                /const _builtinModules = import\.meta\.glob[\s\S]*?\);/,
                `const _builtinModules = ${JSON.stringify(builtinMap)};`,
            ),
            loader: 'ts',
        }));
        b.onResolve({ filter: /(^|\/)useIoBroker$/ }, () => ({ path: 'stub-iobroker', namespace: 'stub' }));
        b.onResolve({ filter: /utils\/namespace$/ }, () => ({ path: 'stub-namespace', namespace: 'stub' }));
        b.onLoad({ filter: /^stub-iobroker$/, namespace: 'stub' }, () => ({
            contents: `
                export const setStateDirectAsync = async (id, val) => { globalThis.__writes.push([id, val]); };
                export const setStateDirect = (id, val) => { globalThis.__writes.push([id, val]); };
                export const subscribeStateDirect = () => () => {};
                export const revalidateItself = () => {};
                export const getStateDirect = async () => null;
                export const getStateChecked = async () => ({ ok: true, state: null });
                export const getStateFromCache = (id) => globalThis.__cache.get(id);
                export const writeFileDirect = async () => {};
                export const readFileDirect = async () => null;
                export const readDirDirect = async () => [];
                export const deleteFileDirect = async () => {};
            `,
            loader: 'js',
        }));
        b.onLoad({ filter: /^stub-namespace$/, namespace: 'stub' }, () => ({
            contents: `export const NS = 'aura.0';`,
            loader: 'js',
        }));
    },
};

const cache = join(root, 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-admin-concurrent-save-${process.pid}.mjs`);
await build({
    stdin: {
        contents: `
            export { rehydrateAll } from './src-vis/utils/configLoader.ts';
            export { applyOneState, holdBack, applyReleasedRemote } from './src-vis/hooks/useConfigSync.ts';
            export {
                isPendingInThisTab,
                saveToIoBroker,
                revertAll,
                takeReleasedRemote,
            } from './src-vis/store/persistManager.ts';
            export { getRemoteNotice, clearRemoteNotice } from './src-vis/store/remoteChangeNotice.ts';
            export { useDashboardStore } from './src-vis/store/dashboardStore.ts';
            export { hydrateGroupDefs } from './src-vis/store/groupDefsStore.ts';
            export { markWidgetPresetsHydrated } from './src-vis/store/widgetPresetsStore.ts';
        `,
        resolveDir: root,
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    plugins: [stubPlugin],
    define: { 'import.meta.env.DEV': 'false' },
    logLevel: 'warning',
});
const bundleUrl = pathToFileURL(bundle).href;

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${!ok && detail ? ` - ${detail}` : ''}`);
};

const DASH_ID = 'aura.0.config.dashboard';
const widget = (id, title, x) => ({
    id,
    type: 'value',
    title,
    datapoint: '',
    layout: 'default',
    gridPos: { x, y: 0, w: 4, h: 2 },
    options: {},
});
const tab = (id, widgets) => ({ id, name: id, slug: id, widgets });
const dashboard = (tabs) => ({
    state: {
        layouts: [
            {
                id: 'layout-default',
                name: 'Standard',
                slug: 'default',
                activeSectionId: 'sec',
                sections: [{ id: 'sec', name: 'Bereich', slug: 'bereich', activeTabId: 'tab1', tabs }],
            },
        ],
        activeLayoutId: 'layout-default',
        editMode: false,
    },
    version: 0,
});
const BASE = dashboard([tab('tab1', [widget('a', 'A', 0), widget('b', 'B', 4)])]);
const raw = (d) => JSON.stringify(d);
const clone = (d) => JSON.parse(JSON.stringify(d));

function serverSays(value) {
    stateCache.set(DASH_ID, { val: value, ack: true, ts: Date.now() });
}

/** What useConfigSync's subscription does with an incoming dashboard value. */
function deliver(mod, value) {
    if (mod.isPendingInThisTab('aura-dashboard')) {
        mod.holdBack('aura-dashboard', value);
        return 'skipped (pending)';
    }
    if (mod.applyOneState('aura-dashboard', value, false)) {
        mod.rehydrateAll(true);
        return 'applied';
    }
    return 'ignored';
}

let loadCount = 0;
async function boot() {
    const map = new Map([['aura-dashboard', raw(BASE)]]);
    globalThis.localStorage = {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
        clear: () => map.clear(),
        key: (i) => [...map.keys()][i] ?? null,
        get length() {
            return map.size;
        },
    };
    stateCache.clear();
    const mod = await import(`${bundleUrl}?boot=${++loadCount}`);
    mod.hydrateGroupDefs(JSON.stringify({ state: { defs: {} }, version: 0 }));
    mod.markWidgetPresetsHydrated();
    mod.rehydrateAll(true);
    // The config load: the server holds BASE, the subscription delivers it.
    serverSays(raw(BASE));
    deliver(mod, raw(BASE));
    return { mod, map };
}

async function save(mod) {
    writes.length = 0;
    mod.saveToIoBroker({ backup: false });
    await new Promise((r) => setTimeout(r, 50));
    const w = writes.find(([id]) => id === DASH_ID);
    return w ? JSON.parse(w[1]) : null;
}

const tabsOf = (d) => d.state.layouts[0].sections[0].tabs;
const titles = (d) =>
    tabsOf(d)[0]
        .widgets.map((w) => w.title)
        .join(',');
const storeState = (mod) => ({ state: { layouts: mod.useDashboardStore.getState().layouts } });
const update = (mod, id, patch) => mod.useDashboardStore.getState().updateWidget(id, patch);

// ── A: different widgets + a new tab from session 2 ─────────────────────────
{
    const { mod } = await boot();
    update(mod, 'a', { title: 'A eins' });
    const remote = clone(BASE);
    tabsOf(remote)[0].widgets[1].title = 'B zwei';
    tabsOf(remote).push(tab('tab2', [widget('c', 'C', 0)]));
    serverSays(raw(remote));
    check('A: inbound held back while session 1 edits', deliver(mod, raw(remote)) === 'skipped (pending)');
    const written = await save(mod);
    check('A: both widget edits written', written && titles(written) === 'A eins,B zwei', written && titles(written));
    const tabIds =
        written &&
        tabsOf(written)
            .map((t) => t.id)
            .join(',');
    check("A: session 2's new tab written", tabIds === 'tab1,tab2', tabIds);
    const shown = storeState(mod);
    check(
        'A: session 1 now shows the merged dashboard',
        titles(shown) === 'A eins,B zwei' && tabsOf(shown).length === 2,
        `${titles(shown)} / ${tabsOf(shown).length} tabs`,
    );
}

// ── B: no concurrent save ───────────────────────────────────────────────────
{
    const { mod, map } = await boot();
    update(mod, 'a', { title: 'A eins' });
    const local = map.get('aura-dashboard');
    const written = await save(mod);
    check('B: written exactly as edited', written && JSON.stringify(written) === local);
}

// ── C: same field in both sessions ──────────────────────────────────────────
{
    const { mod } = await boot();
    update(mod, 'a', { title: 'A eins' });
    const remote = clone(BASE);
    tabsOf(remote)[0].widgets[0].title = 'A zwei';
    tabsOf(remote)[0].widgets[0].gridPos.x = 8;
    serverSays(raw(remote));
    const written = await save(mod);
    const a = written && tabsOf(written)[0].widgets[0];
    check('C: saving session wins the shared field', a?.title === 'A eins', a?.title);
    check("C: the other field takes session 2's value", a?.gridPos.x === 8, String(a?.gridPos.x));
}

// ── D: saving again before the previous echo arrived ────────────────────────
{
    const { mod } = await boot();
    update(mod, 'a', { title: 'A eins' });
    const first = await save(mod);
    // First echo arrives.
    serverSays(raw(first));
    update(mod, 'b', { title: 'B eins' });
    const second = await save(mod);
    // Second echo NOT yet arrived: the cache still holds the first save.
    update(mod, 'a', { title: 'A drei' });
    const third = await save(mod);
    check(
        'D: second save keeps the first edit',
        second && titles(second) === 'A eins,B eins',
        second && titles(second),
    );
    check('D: third save reverts nothing', third && titles(third) === 'A drei,B eins', third && titles(third));
}

const kind = (mod) => mod.getRemoteNotice()?.kind ?? 'none';

// ── E: hint while editing, then merged on save ──────────────────────────────
{
    const { mod } = await boot();
    check('E: no hint after the load', kind(mod) === 'none', kind(mod));
    update(mod, 'a', { title: 'A eins' });
    const remote = clone(BASE);
    tabsOf(remote)[0].widgets[1].title = 'B zwei';
    serverSays(raw(remote));
    deliver(mod, raw(remote));
    check('E: "held" while this session edits', kind(mod) === 'held', kind(mod));
    await save(mod);
    check('E: "merged" after the save', kind(mod) === 'merged', kind(mod));
    check('E: nothing left to take over after the save', mod.takeReleasedRemote().length === 0);
}

// ── F: own echo is no hint ──────────────────────────────────────────────────
{
    const { mod } = await boot();
    update(mod, 'a', { title: 'A eins' });
    const first = await save(mod);
    update(mod, 'b', { title: 'B eins' }); // pending again when the echo arrives
    serverSays(raw(first));
    deliver(mod, raw(first));
    check('F: own echo raises no hint', kind(mod) === 'none', kind(mod));
}

// ── G: discard takes the held-back change over ──────────────────────────────
{
    const { mod } = await boot();
    update(mod, 'a', { title: 'A eins' });
    const remote = clone(BASE);
    tabsOf(remote)[0].widgets[1].title = 'B zwei';
    serverSays(raw(remote));
    deliver(mod, raw(remote));
    mod.revertAll([() => mod.useDashboardStore.persist.rehydrate()]);
    const released = mod.takeReleasedRemote();
    check('G: discard releases the held key', released.join() === 'aura-dashboard', released.join());
    mod.applyReleasedRemote(released);
    const shown = storeState(mod);
    check("G: store shows session 2's change, not the discarded one", titles(shown) === 'A,B zwei', titles(shown));
    check('G: "applied" hint', kind(mod) === 'applied', kind(mod));
}

rmSync(bundle, { force: true });
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
