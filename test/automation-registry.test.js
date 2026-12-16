'use strict';

/**
 * Schaltzentrale (#1096): lib/automationRegistry.js
 *
 *   - published timers and countdowns get the place of their widget
 *   - widgets that never published are listed as published: false
 *   - device cards resolve one key per card (same hash as src-vis/utils/templateInstanceKey.ts)
 *   - popup views match their per-device keys by base
 *   - keys of the PIN vault stay nameless, keys of deleted widgets are left out
 *   - countdowns in datapoint mode are not adapter countdowns
 *   - room from enum.rooms of the target or one of its parents
 *   - the builder writes only when something changed
 *
 *   node test/automation-registry.test.js
 */

const assert = require('assert');
const {
    collectAutomations,
    createAutomationRegistry,
    hashKey,
    protectedBases,
    roomOf,
} = require('../lib/automationRegistry');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const W = (id, type, options = {}, extra = {}) => ({ id, type, title: '', datapoint: '', options, ...extra });

const layoutWith = (widgets, extraSections = []) => ({
    id: 'L1',
    name: 'Haus',
    slug: 'haus',
    sections: [
        { id: 'S1', name: 'Unten', slug: 'unten', tabs: [{ id: 'T1', name: 'Wohnen', slug: 'wohnen', widgets }] },
        ...extraSections,
    ],
});

const trees = (widgets, more = {}) => ({ layouts: [layoutWith(widgets)], defs: {}, views: [], ...more });
const live = (timers = {}, countdowns = {}, extra = {}) => ({
    timers: new Map(Object.entries(timers)),
    countdowns: new Map(Object.entries(countdowns)),
    ...extra,
});

test('published timer gets the place of its widget', () => {
    const w = W('w1', 'timer', { stateBaseId: 'aura.0.timers.abc', targetDp: 'hm.0.light' }, { title: 'Flur' });
    const { items } = collectAutomations(
        trees([w]),
        live({ abc: { title: 'Flur', targetDp: 'hm.0.light', events: [{}, {}] } }),
    );
    assert.strictEqual(items.length, 1);
    const it = items[0];
    assert.strictEqual(it.kind, 'timer');
    assert.strictEqual(it.key, 'abc');
    assert.strictEqual(it.title, 'Flur');
    assert.strictEqual(it.published, true);
    assert.strictEqual(it.events, 2);
    assert.deepStrictEqual(it.targets, ['hm.0.light']);
    assert.strictEqual(it.location.tab, 'Wohnen');
    assert.strictEqual(it.location.tabSlug, 'wohnen');
    assert.strictEqual(it.location.layoutSlug, 'haus');
    assert.strictEqual(it.location.section, '', 'one section: no section name');
    assert.strictEqual(it.location.widgetId, 'w1');
});

test('widget that never published is listed as published: false', () => {
    const w = W('w1', 'timer', { stateBaseId: 'aura.0.timers.abc', targetDp: 'x.0.a', events: [{}] });
    const { items } = collectAutomations(trees([w]), live());
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].published, false);
    assert.strictEqual(items[0].key, 'abc');
    assert.strictEqual(items[0].events, 1);
});

test('widget without stateBaseId (never rendered) is not listed', () => {
    const { items } = collectAutomations(trees([W('w1', 'timer', { targetDp: 'x.0.a' })]), live());
    assert.strictEqual(items.length, 0);
});

test('device card: one key per card, as the frontend hashes it', () => {
    const child = W('c1', 'timer', { stateBaseId: 'aura.0.timers.base', targetDp: '{{dp}}' });
    const card1 = W('d1', 'devicecard', { defId: 'def1' }, { datapoint: 'hm.0.lamp1.STATE', title: 'Lampe 1' });
    const card2 = W('d2', 'devicecard', { defId: 'def1' }, { datapoint: 'hm.0.lamp2.STATE', title: 'Lampe 2' });
    const key1 = `base_${hashKey('hm.0.lamp1.STATE')}`;
    const { items } = collectAutomations(
        trees([card1, card2], { defs: { def1: [child] } }),
        live({ [key1]: { title: 'Zeitschaltuhr · hm.0.lamp1.STATE', targetDp: 'hm.0.lamp1.STATE' } }),
    );
    assert.strictEqual(items.length, 2);
    const pub = items.find((i) => i.published);
    const unpub = items.find((i) => !i.published);
    assert.strictEqual(pub.key, key1);
    assert.strictEqual(pub.location.card, 'Lampe 1');
    assert.strictEqual(unpub.key, `base_${hashKey('hm.0.lamp2.STATE')}`);
    assert.strictEqual(unpub.location.card, 'Lampe 2');
});

test('hashKey matches the frontend FNV-1a', () => {
    // Value computed with src-vis/utils/templateInstanceKey.ts hashKey
    let h = 0x811c9dc5;
    const s = 'a|b';
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    assert.strictEqual(hashKey('a|b'), (h >>> 0).toString(36));
});

test('popup view: device keys matched by base', () => {
    const w = W('p1', 'countdown', { stateBaseId: 'aura.0.countdowns.cd', targetDp: '{{dp}}' }, { title: 'Nachlauf' });
    const views = [{ id: 'V1', name: 'Licht-Popup', widgets: [w] }];
    const { items } = collectAutomations(
        trees([], { views }),
        live({}, { cd_x1: { title: 'Nachlauf · hm.0.a', targetDp: 'hm.0.a' }, cd_x2: { targetDp: 'hm.0.b' } }),
    );
    assert.strictEqual(items.length, 2);
    assert.ok(items.every((i) => i.location.popup === 'Licht-Popup' && i.kind === 'countdown'));
    assert.strictEqual(items.find((i) => i.key === 'cd_x1').title, 'Nachlauf · hm.0.a');
    assert.strictEqual(items.find((i) => i.key === 'cd_x2').title, 'Nachlauf');
});

test('popup view that no device opened yet is not listed', () => {
    const w = W('p1', 'timer', { stateBaseId: 'aura.0.timers.t', targetDp: '{{dp}}' });
    const { items } = collectAutomations(trees([], { views: [{ id: 'V1', widgets: [w] }] }), live());
    assert.strictEqual(items.length, 0);
});

test('PIN vault: nameless entry; deleted widget: left out', () => {
    const vault = {
        'tab:S1:T9': { content: { widgets: [W('v1', 'timer', { stateBaseId: 'aura.0.timers.secret' })] } },
    };
    const { items } = collectAutomations(
        trees([]),
        live(
            { secret: { title: 'Tresor', targetDp: 'x.0.y' }, gone: { title: 'Weg' } },
            {},
            { protectedBases: protectedBases(vault) },
        ),
    );
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].key, 'secret');
    assert.strictEqual(items[0].protected, true);
    assert.strictEqual(items[0].title, '');
    assert.strictEqual(items[0].location, null);
    assert.deepStrictEqual(items[0].targets, []);
});

test('countdown in datapoint mode is skipped', () => {
    const w = W('c', 'countdown', { source: 'datapoint', stateBaseId: 'aura.0.countdowns.z', datapoint: 'x' });
    assert.strictEqual(collectAutomations(trees([w]), live()).items.length, 0);
});

test('room from the target or a parent', () => {
    const rooms = new Map([['hm.0.dev1', ['Küche']]]);
    assert.strictEqual(roomOf('hm.0.dev1.1.STATE', rooms), 'Küche');
    assert.strictEqual(roomOf('hm.0.other', rooms), '');
    const w = W('w1', 'timer', { stateBaseId: 'aura.0.timers.k', targetDp: 'hm.0.dev1.1.STATE' });
    const { items } = collectAutomations(trees([w]), live({ k: { targetDp: 'hm.0.dev1.1.STATE' } }, {}, { rooms }));
    assert.strictEqual(items[0].room, 'Küche');
});

test('multi-section layout names the section', () => {
    const w = W('w1', 'timer', { stateBaseId: 'aura.0.timers.k' });
    const t = trees([], {
        layouts: [layoutWith([w], [{ id: 'S2', name: 'Oben', slug: 'oben', tabs: [] }])],
    });
    const { items } = collectAutomations(t, live({ k: {} }));
    assert.strictEqual(items[0].location.section, 'Unten');
    assert.strictEqual(items[0].location.sectionSlug, 'unten');
});

test('free items (created in the widget) get location free', () => {
    const w = W('free-1', 'timer', { stateBaseId: 'aura.0.timers.fr', targetDp: 'x.0.a' }, { title: 'Ohne Widget' });
    const { items } = collectAutomations({ ...trees([]), free: [w] }, live({ fr: { targetDp: 'x.0.a' } }));
    assert.strictEqual(items.length, 1);
    assert.deepStrictEqual(items[0].location, { free: true, widgetId: 'free-1' });
    assert.strictEqual(items[0].title, 'Ohne Widget');
});

test('released scripts: object name, missing script unpublished', () => {
    const { items } = collectAutomations(
        trees([]),
        live(
            {},
            {},
            {
                scripts: ['script.js.common.Rollo', 'script.js.gone'],
                scriptNames: new Map([['script.js.common.Rollo', 'Rollläden nach Sonne']]),
            },
        ),
    );
    assert.strictEqual(items.length, 2);
    assert.ok(items.every((i) => i.kind === 'script'));
    assert.strictEqual(items[0].title, 'Rollläden nach Sonne');
    assert.strictEqual(items[1].published, false);
    assert.strictEqual(items[1].title, 'gone');
});

test('collectWidgetScripts: from every automation widget, deduplicated', () => {
    const { collectWidgetScripts } = require('../lib/automationRegistry');
    const auto = (id, scripts) => ({ id, type: 'automation', options: { scripts } });
    const ids = collectWidgetScripts({
        layouts: [
            {
                id: 'l',
                sections: [
                    {
                        id: 's',
                        tabs: [
                            {
                                id: 't',
                                widgets: [
                                    auto('a1', [{ id: 'script.js.a' }, { id: 'script.js.b', name: 'B' }]),
                                    { id: 'x', type: 'value', options: { scripts: [{ id: 'script.js.no' }] } },
                                ],
                            },
                        ],
                    },
                ],
            },
        ],
        defs: { g1: [auto('a2', [{ id: 'script.js.b' }, { id: 'hm.0.x' }, { id: 'script.js.c' }])] },
        views: [{ id: 'v', widgets: [auto('a3', 'junk')] }],
    });
    assert.deepStrictEqual(ids, ['script.js.a', 'script.js.b', 'script.js.c']);
});

test('parseAutomationConfig drops junk', () => {
    const { parseAutomationConfig } = require('../lib/automationConfig');
    const c = parseAutomationConfig(
        JSON.stringify({
            scripts: [{ id: 'script.js.a' }],
            items: [
                { id: 'f1', type: 'timer' },
                { id: 'f1', type: 'timer' },
                { id: 'f2', type: 'value' },
                { type: 'countdown' },
            ],
        }),
    );
    assert.deepStrictEqual(
        c.items.map((i) => i.id),
        ['f1'],
    );
    assert.deepStrictEqual(parseAutomationConfig('{broken'), { items: [] });
});

test('builder writes once per change', async () => {
    const writes = [];
    const pending = [];
    const timers = {
        setTimeout: (fn) => (pending.push(fn), pending.length),
        clearTimeout: () => {},
    };
    const dashboard = JSON.stringify({
        state: { layouts: [layoutWith([W('w1', 'timer', { stateBaseId: 'aura.0.timers.k' })])] },
    });
    let timerMap = new Map([['k', { title: 'A' }]]);
    const reg = createAutomationRegistry({
        readConfig: async () => ({ dashboard, groupDefs: null, popupConfig: null }),
        live: () => ({ timers: timerMap, countdowns: new Map() }),
        vault: () => null,
        rooms: async () => new Map(),
        write: async (v) => writes.push(JSON.parse(v)),
        timers,
        log: { debug() {}, warn() {} },
    });
    await reg.rebuild();
    await reg.rebuild();
    assert.strictEqual(writes.length, 1, 'unchanged: no second write');
    assert.strictEqual(writes[0].v, 1);
    assert.ok(writes[0].ts > 0);
    timerMap = new Map();
    await reg.rebuild();
    assert.strictEqual(writes.length, 2);
    assert.strictEqual(writes[1].items[0].published, false);
    reg.schedule();
    assert.strictEqual(pending.length, 1);
});

(async () => {
    for (const t of tests) {
        try {
            await t.fn();
            passed++;
        } catch (e) {
            console.error(`✗ ${t.name}\n  ${e.stack}`);
            process.exit(1);
        }
    }
    console.log(`automation-registry: ${passed}/${tests.length} passed`);
})();
