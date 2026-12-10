// Datapoint search & replace across all widgets (#681) — pure logic of
// utils/dpReplace.ts and the shared walk in utils/dpRefs.ts.
//
//   node tools/tests/dp-replace-logic.mjs
//
// No dev server: both modules are bundled with esbuild.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-dp-replace-${process.pid}.mjs`);
await build({
    stdin: {
        contents: [
            "export * from './src-vis/utils/dpReplace.ts';",
            "export { collectWidgetSites, forEachDpField, formatDpPath } from './src-vis/utils/dpRefs.ts';",
        ].join('\n'),
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const M = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const W = (id, type, extra = {}) => ({
    id,
    type,
    title: id,
    layout: 'default',
    gridPos: { x: 0, y: 0, w: 4, h: 4 },
    ...extra,
});

const trees = () => ({
    layouts: [
        {
            id: 'L1',
            name: 'Haus',
            slug: 'haus',
            activeSectionId: 'S1',
            sections: [
                {
                    id: 'S1',
                    name: 'Main',
                    slug: 'main',
                    activeTabId: 'T1',
                    tabs: [
                        {
                            id: 'T1',
                            name: 'Wohnen',
                            slug: 'wohnen',
                            widgets: [
                                W('w-switch', 'switch', {
                                    datapoint: 'alias.0.wz.licht',
                                    options: { statusDp: 'alias.0.wz.licht.status' },
                                }),
                                W('w-ten', 'value', { datapoint: 'alias.0.example-10', options: {} }),
                                W('w-one', 'value', { datapoint: 'alias.0.example-1?soc', options: {} }),
                                W('w-list', 'list', {
                                    datapoint: '',
                                    options: {
                                        entries: [{ id: 'alias.0.wz.temp' }, { id: 'alias.0.kueche.temp' }],
                                        excludeIds: ['alias.0.wz.alt'],
                                    },
                                }),
                                W('w-html', 'html', {
                                    datapoint: '',
                                    options: {
                                        html: '<b>{alias.0.wz.temp;round(1)}</b> {alias.0.wzx.temp} {{ alias.0.wz.hum * 2 }} alias.0.wz.temp {alias.0.example-1.ts} {alias.0.example-1#soc}',
                                    },
                                }),
                                W('w-chart', 'echart', {
                                    datapoint: '',
                                    options: { series: [{ datapointId: 'alias.0.wz.power' }] },
                                }),
                                W('w-group', 'group', { datapoint: '', options: { defId: 'G1' } }),
                                W('w-card', 'devicecard', { datapoint: 'alias.0.wz.dev1', options: { defId: 'C1' } }),
                                W('w-card2', 'devicecard', { datapoint: 'alias.0.wz.dev2', options: { defId: 'C1' } }),
                            ],
                        },
                        {
                            id: 'T2',
                            name: 'Andere',
                            slug: 'andere',
                            widgets: [W('w-other', 'value', { datapoint: 'alias.0.wz.licht', options: {} })],
                        },
                    ],
                },
            ],
        },
    ],
    defs: {
        G1: [W('g-child', 'value', { datapoint: 'alias.0.wz.fenster', options: {} })],
        C1: [W('c-child', 'value', { datapoint: '{{dp}}.STATE', options: { batteryDp: 'alias.0.wz.batt' } })],
        ORPHAN: [W('o-child', 'value', { datapoint: 'alias.0.wz.licht', options: {} })],
    },
    views: [{ id: 'V1', name: 'Pop', widgets: [W('p-1', 'value', { datapoint: 'alias.0.wz.licht', options: {} })] }],
});

// ── shared walk ─────────────────────────────────────────────────────────────
{
    const t = trees();
    const sites = M.collectWidgetSites(t);
    const ids = sites.map((s) => s.widget.id);
    check('walk: orphan def skipped', !ids.includes('o-child'));
    check('walk: card child listed once per card', ids.filter((i) => i === 'c-child').length === 2);
    const g = sites.find((s) => s.widget.id === 'g-child');
    check(
        'walk: group child carries host tab',
        g?.host.store === 'dashboard' && g.host.tabId === 'T1' && g.addr.store === 'groupDefs',
    );
    const fields = [];
    M.forEachDpField(t.layouts[0].sections[0].tabs[0].widgets[3], (p, v) => fields.push([M.formatDpPath(p), v]));
    check(
        'dp fields: list rows count',
        fields.some(([p, v]) => p === 'options.entries[0].id' && v === 'alias.0.wz.temp'),
        JSON.stringify(fields),
    );
    const chart = [];
    M.forEachDpField(t.layouts[0].sections[0].tabs[0].widgets[5], (p) => chart.push(M.formatDpPath(p)));
    check('dp fields: chart datapointId counts', chart.includes('options.series[0].datapointId'), chart.join());
}

// ── exact ───────────────────────────────────────────────────────────────────
{
    const t = trees();
    const hits = M.findDpHits(t, { from: 'alias.0.example-1', to: 'alias.0.example-2', mode: 'exact' });
    const byW = Object.fromEntries(hits.map((h) => [h.widgetId + ':' + h.field, h]));
    check('exact: boundary — example-10 untouched', !hits.some((h) => h.widgetId === 'w-ten'));
    check('exact: ?path kept', byW['w-one:datapoint']?.after === 'alias.0.example-2?soc');
    const html = byW['w-html:options.html'];
    check(
        'exact: .ts and #path in template',
        html?.after.includes('{alias.0.example-2.ts}') && html.after.includes('{alias.0.example-2#soc}'),
        html?.after,
    );
    check('exact: newIds bare', eq(byW['w-one:datapoint']?.newIds, ['alias.0.example-2']));
}

// ── prefix ──────────────────────────────────────────────────────────────────
{
    const t = trees();
    const hits = M.findDpHits(t, { from: 'alias.0.wz.', to: 'alias.0.living', mode: 'prefix' });
    const get = (w, f) => hits.find((h) => h.widgetId === w && h.field === f);
    check('prefix: datapoint', get('w-switch', 'datapoint')?.after === 'alias.0.living.licht');
    check('prefix: option', get('w-switch', 'options.statusDp')?.after === 'alias.0.living.licht.status');
    check('prefix: list row', get('w-list', 'options.entries[0].id')?.after === 'alias.0.living.temp');
    check('prefix: other folder untouched', !get('w-list', 'options.entries[1].id'));
    check('prefix: id array', get('w-list', 'options.excludeIds[0]')?.after === 'alias.0.living.alt');
    check('prefix: chart series', get('w-chart', 'options.series[0].datapointId')?.after === 'alias.0.living.power');
    const html = get('w-html', 'options.html')?.after ?? '';
    check('prefix: binding with ops', html.includes('{alias.0.living.temp;round(1)}'), html);
    check('prefix: expression', html.includes('{{ alias.0.living.hum * 2 }}'), html);
    check('prefix: look-alike folder untouched', html.includes('{alias.0.wzx.temp}'), html);
    check(
        'prefix: prose outside braces untouched',
        html.includes('</b> {alias.0.wzx.temp} {{') && / alias\.0\.wz\.temp /.test(html),
        html,
    );
    check('prefix: group child', get('g-child', 'datapoint')?.after === 'alias.0.living.fenster');
    check('prefix: card child fixed dp once', hits.filter((h) => h.widgetId === 'c-child').length === 1);
    check('prefix: card placeholder untouched', !get('c-child', 'datapoint'));
    check('prefix: popup', !!get('p-1', 'datapoint'));
    check('prefix: orphan def skipped', !hits.some((h) => h.widgetId === 'o-child'));
    check('prefix: widget id/title never touched', !hits.some((h) => h.field === 'id' || h.field === 'title'));

    // scope
    const tab = M.findDpHits(
        t,
        { from: 'alias.0.wz', to: 'alias.0.living', mode: 'prefix' },
        { layoutId: 'L1', tabId: 'T2' },
    );
    check('scope: tab only', tab.length === 1 && tab[0].widgetId === 'w-other', tab.map((h) => h.widgetId).join());
    const lay = M.findDpHits(t, { from: 'alias.0.wz', to: 'alias.0.living', mode: 'prefix' }, { layoutId: 'L1' });
    check(
        'scope: layout keeps group children, drops popups',
        lay.some((h) => h.widgetId === 'g-child') && !lay.some((h) => h.widgetId === 'p-1'),
    );

    // apply
    const { trees: out, applied, stale } = M.applyDpHits(t, hits);
    check('apply: all applied', applied === hits.length && stale.length === 0, `${applied}/${hits.length}`);
    const tab1 = out.layouts[0].sections[0].tabs[0];
    check('apply: value written', tab1.widgets[0].datapoint === 'alias.0.living.licht');
    check('apply: list row written', tab1.widgets[3].options.entries[0].id === 'alias.0.living.temp');
    check('apply: original not mutated', t.layouts[0].sections[0].tabs[0].widgets[0].datapoint === 'alias.0.wz.licht');
    check('apply: untouched widget shared', tab1.widgets[1] === t.layouts[0].sections[0].tabs[0].widgets[1]);
    check('apply: orphan def shared', out.defs.ORPHAN === t.defs.ORPHAN);
    check('apply: def child written', out.defs.C1[0].options.batteryDp === 'alias.0.living.batt');

    // selection + stale
    const some = hits.filter((h) => h.widgetId === 'w-switch');
    const again = M.applyDpHits(out, some);
    check('apply: stale hit skipped', again.applied === 0 && again.stale.length === some.length);
}

// ── guards ──────────────────────────────────────────────────────────────────
{
    const t = trees();
    check(
        'guard: same from/to',
        M.findDpHits(t, { from: 'alias.0.wz', to: 'alias.0.wz.', mode: 'prefix' }).length === 0,
    );
    check('guard: empty to', M.findDpHits(t, { from: 'alias.0.wz', to: ' ', mode: 'exact' }).length === 0);
    check(
        'exact: folder id alone does not match children',
        M.findDpHits(t, { from: 'alias.0.wz', to: 'x.0.y', mode: 'exact' }).length === 0,
    );
}

// ── adapter copies (timer / countdown config) ───────────────────────────────
{
    const q = { from: 'alias.0.wz', to: 'alias.0.living', mode: 'prefix' };
    const published = {
        targetDp: 'alias.0.wz.licht',
        extraTargetDps: ['alias.0.wz.stehlampe', 'alias.0.kueche.licht'],
        events: [{ time: '07:00', value: 'true' }],
    };
    const saved = W('t', 'timer', {
        options: {
            targetDp: 'alias.0.living.licht',
            extraTargetDps: ['alias.0.living.stehlampe', 'alias.0.kueche.licht'],
        },
    });
    const out = M.remapPublished(published, [q], M.widgetStrings(saved));
    check('published: target remapped', out.targetDp === 'alias.0.living.licht');
    check(
        'published: array remapped, others kept',
        eq(out.extraTargetDps, ['alias.0.living.stehlampe', 'alias.0.kueche.licht']),
    );
    check('published: untouched branch shared', out.events === published.events);
    // After an undo the saved widget holds the old ids again — nothing changes.
    const undone = W('t', 'timer', {
        options: { targetDp: 'alias.0.wz.licht', extraTargetDps: ['alias.0.wz.stehlampe'] },
    });
    check('published: no change after undo', M.remapPublished(published, [q], M.widgetStrings(undone)) === published);
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
