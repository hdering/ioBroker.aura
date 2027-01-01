// Visibility per ioBroker user (#1091), browser half: filling the adapter's stubs
// with the content a viewer may see, and turning them back into stubs before the
// frontend writes localStorage.
//
//   node tools/tests/access-content-logic.mjs
//
// src-vis/utils/accessContent.ts is bundled with esbuild and run against what the
// adapter half (lib/security/accessSplit.js) really produces.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const entry = join(cache, `aura-access-content-entry-${process.pid}.ts`);
const bundle = join(cache, `aura-access-content-logic-${process.pid}.mjs`);
writeFileSync(entry, `export * from ${JSON.stringify(join(process.cwd(), 'src-vis/utils/accessContent.ts'))};\n`);
await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const m = await import(pathToFileURL(bundle).href);
rmSync(entry, { force: true });
rmSync(bundle, { force: true });

const require = createRequire(import.meta.url);
const acc = require('../../lib/security/accessSplit.js');

let pass = 0;
const ok = (cond, msg) => {
    assert.ok(cond, msg);
    pass++;
};

const full = {
    layouts: [
        {
            id: 'l1',
            slug: 'haus',
            sections: [
                {
                    id: 'sAlarm',
                    name: 'Alarm',
                    slug: 'alarm',
                    activeTabId: 'tA',
                    access: { groups: ['eltern'] },
                    tabs: [{ id: 'tA', name: 'Anlage', slug: 'anlage', widgets: [{ id: 'wAlarm' }] }],
                },
                {
                    id: 'sHaus',
                    name: 'Haus',
                    slug: 'haus',
                    activeTabId: 'tOpen',
                    tabs: [
                        { id: 'tOpen', name: 'Licht', slug: 'licht', widgets: [{ id: 'wLicht' }] },
                        {
                            id: 'tK',
                            name: 'Keller',
                            slug: 'keller',
                            access: { users: ['mama'] },
                            widgets: [{ id: 'wK' }],
                        },
                    ],
                },
            ],
        },
    ],
};
const pub = JSON.parse(JSON.stringify(full));
const { entries } = acc.splitAccess(pub, {});
const mama = { user: 'mama', groups: ['eltern'], all: false };
const kind = { user: 'kind', groups: ['kinder'], all: false };

// Fill
const forMama = m.inflateAccessLayouts(pub.layouts, acc.viewContent(entries, mama));
ok(JSON.stringify(forMama).includes('wAlarm') && JSON.stringify(forMama).includes('wK'), 'mama: both views filled');
ok(
    forMama[0].sections[0].name === 'Alarm' && !forMama[0].sections[0].accessProtected,
    'filled section is the real one',
);
const forKind = m.inflateAccessLayouts(pub.layouts, acc.viewContent(entries, kind));
ok(forKind === pub.layouts, 'kind: nothing to fill, same array');
ok(m.inflateAccessLayouts(pub.layouts, {}) === pub.layouts, 'no entries: same array');

// Navigation state of the stub wins (the store keeps where the viewer is).
const nav = JSON.parse(JSON.stringify(pub.layouts));
nav[0].sections[0].activeTabId = 'tX';
ok(m.inflateAccessLayouts(nav, acc.viewContent(entries, mama))[0].sections[0].activeTabId === 'tX', 'activeTabId kept');

// Strip: back to stubs before localStorage, nothing of the content left.
const stripped = m.stripAccessLayouts(forMama);
const s = JSON.stringify(stripped);
ok(
    !s.includes('wAlarm') && !s.includes('wK') && !s.includes('eltern') && !s.includes('"Alarm"'),
    'strip removes content',
);
ok(s.includes('wLicht'), 'open content stays');
ok(stripped[0].sections[0].accessProtected && stripped[0].sections[1].tabs[1].accessProtected, 'stubs again');
ok(m.stripAccessLayouts(pub.layouts) === pub.layouts, 'nothing to strip: same array');

// The stripped copy, saved by a frontend, keeps the adapter's content.
const again = { layouts: JSON.parse(s) };
const r = acc.splitAccess(again, entries);
ok(JSON.stringify(r.entries) === JSON.stringify(entries) && !r.lost.length, 'adapter keeps content for frontend stubs');

// The editor's own nodes, for the carry on an echo.
const own = m.accessNodesOf(full.layouts);
ok(Object.keys(own).sort().join() === 'section:sAlarm,tab:sHaus:tK', 'accessNodesOf finds the restricted nodes');
ok(m.isAccessStub(pub.layouts[0].sections[0]) && !m.hasAccessRule({ access: { users: [] } }), 'predicates');

// Single widgets: the adapter's widget stub, filled and stripped again in the browser.
{
    const cfg = {
        layouts: [
            {
                id: 'l1',
                sections: [
                    {
                        id: 's1',
                        tabs: [
                            {
                                id: 't1',
                                widgets: [
                                    { id: 'wA', type: 'switch', title: 'Offen' },
                                    {
                                        id: 'wB',
                                        type: 'camera',
                                        title: 'Kamera',
                                        access: { users: ['mama'] },
                                        gridPos: { x: 1, y: 2, w: 3, h: 4 },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            },
        ],
    };
    const { entries: we } = acc.splitAccess(cfg, {});
    const wStub = cfg.layouts[0].sections[0].tabs[0].widgets[1];
    ok(m.isAccessStub(wStub) && wStub.gridPos.w === 3, 'adapter widget stub');
    const got = acc.viewContent(we, { user: 'mama', groups: [], all: false });
    const filled = m.inflateAccessLayouts(cfg.layouts, got);
    ok(filled[0].sections[0].tabs[0].widgets[1].title === 'Kamera', 'widget stub filled for mama');
    ok(m.inflateAccessLayouts(cfg.layouts, {}) === cfg.layouts, 'nothing for kind: same array');
    const back = m.stripAccessLayouts(filled);
    ok(
        !JSON.stringify(back).includes('Kamera') && back[0].sections[0].tabs[0].widgets[1].accessProtected,
        'stripped again',
    );
    ok(back[0].sections[0].tabs[0].widgets[1].gridPos.y === 2, 'the stripped stub keeps its place');
    ok(m.accessNodesOf(filled)['widget:s1:t1:wB'], 'accessNodesOf finds the widget');
    const r2 = acc.splitAccess({ layouts: JSON.parse(JSON.stringify(back)) }, we);
    ok(
        r2.entries['widget:s1:t1:wB'].node.title === 'Kamera' && !r2.lost.length,
        'adapter keeps the widget for the stub',
    );
}

console.log(`access-content-logic: ${pass} checks passed`);
