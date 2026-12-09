// Completion data of the custom CSS / JS editor (issue #1084): the docs tables
// (css-klassen.md, design-tokens.md, css-js.md) are the source, placeholders are
// filled from the dashboard.
//
//   node tools/tests/code-completions-logic.mjs
//
// No dev server needed - utils/codeCompletions.ts is bundled with esbuild.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-code-completions-logic-${process.pid}.mjs`);
await build({
    stdin: {
        contents:
            "export * from './src-vis/utils/codeCompletions.ts'; export { parseCssClasses } from './src-vis/utils/cssClassOption.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const { parseDocTables, parseApiTable, expandBraces, collectDashboardNames, buildCompletionItems, parseCssClasses } =
    await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const eq = (name, got, want) =>
    results.push({
        name,
        ok: JSON.stringify(got) === JSON.stringify(want),
        detail: `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    });

const md = (f) => readFileSync(join('docs', 'einstellungen', f), 'utf8');
const classes = parseDocTables(md('css-klassen.md'));
const tokens = parseDocTables(md('design-tokens.md'));
const api = parseApiTable(md('css-js.md'));
const find = (list, label) => list.find((e) => e.label === label);

// ── 1. Docs tables ──
eq('expandBraces', expandBraces('.a-{x, y}-b'), ['.a-x-b', '.a-y-b']);
eq('css-klassen: many classes read', classes.filter((e) => e.kind === 'class').length > 80, true);
eq('class with group and info', find(classes, '.aura-tabs-bottom')?.group, 'Seitenaufbau');
eq('info is plain text', /[`*[]/.test(find(classes, '.aura-tabs-bottom')?.info ?? '`'), false);
eq('several tokens in one cell', !!find(classes, '.aura-widget-title') && !!find(classes, '.aura-widget-value'), true);
eq('brace group expanded', !!find(classes, '.aura-cond-icon-fx-<effekt>'), true);
eq('header row is no entry', classes.some((e) => /Selektor/.test(e.label)), false);
eq('attribute selectors', find(classes, '[data-aura-tab-id="<id>"]')?.kind, 'attr');
eq('--aura-* variables from css-klassen', find(classes, '--aura-widget-pad')?.kind, 'var');
eq('base token', find(tokens, '--accent')?.info, 'Primärakzent (blau)');
eq('element token names what it inherits', find(tokens, '--button-text')?.info, 'Button-Widget · erbt von --text-primary');
eq('api: setState with signature', find(api, 'setState')?.signature, 'setState(id, val, ack?)');
eq('api: registerFn', !!find(api, 'registerFn'), true);

// ── 2. Dashboard names ──
const layouts = [
    {
        id: 'l1',
        slug: 'tablet',
        sections: [
            {
                id: 's1',
                slug: 'home',
                tabs: [
                    {
                        id: 't1',
                        slug: 'wohnen',
                        widgets: [
                            { id: 'w1', type: 'light', title: 'Decke', options: { cssClass: 'kachel .gross' } },
                            {
                                id: 'g1',
                                type: 'group',
                                options: { children: [{ id: 'w2', type: 'shutter', options: { cssClass: 'kachel' } }] },
                            },
                        ],
                    },
                ],
            },
        ],
    },
];
const names = collectDashboardNames(layouts, parseCssClasses);
eq('layout slugs', names.layoutSlugs, ['tablet']);
eq('tab slugs', names.tabSlugs, ['wohnen']);
eq('widget types incl. group children', names.widgetTypes, ['light', 'group', 'shutter']);
eq('own classes, deduplicated', names.ownClasses, ['kachel', 'gross']);

// ── 3. Completion items ──
const items = buildCompletionItems([...classes, ...tokens], names);
const item = (label) => items.find((i) => i.label === label);
eq('type placeholder filled', !!item('.aura-widget-type-shutter'), true);
eq('widget id filled, title as detail', item('.aura-widget-w1')?.detail.endsWith('Decke'), true);
eq('own class offered', !!item('.kachel') && !!item('.gross'), true);
eq('own-class template not offered', !!item('.<eigene-klasse>'), false);
eq('template kept as snippet', item('.aura-widget-type-<typ>')?.snippet, '.aura-widget-type-${typ}');
eq('layout page class', !!item('.aura-page-tablet'), true);
eq('plain class has no snippet', item('.aura-widget')?.snippet, undefined);

const failed = results.filter((x) => !x.ok);
for (const x of results) {
    console.log(`${x.ok ? '  ✓' : '  ✗'} ${x.name}${x.ok ? '' : ` — ${x.detail}`}`);
}
console.log(`\ncode-completions-logic: ${results.length - failed.length}/${results.length} passed\n`);
process.exit(failed.length ? 1 : 0);
