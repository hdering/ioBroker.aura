'use strict';

/**
 * Where the dashboards use states: lib/stateUsages.js and the message getStateUsages in main.js, which admin asks
 * (common.supportedMessages.stateUsages).
 *
 *   - which fields count, and what the widget does there (read / write / trigger)
 *   - place in the requested language, editor link, config state, disabled tabs
 *   - group children, device cards resolved per card, popups, tab and section markers
 *   - `{mode}` placeholders as patterns, `{{dp}}` and separator rows left out
 *   - filter by ids, patterns included
 *   - analysis kept until the configuration changes; main.js answers via sendTo
 *
 *   node test/state-usages.test.js
 */

const assert = require('assert');
const { collectStateUsages, filterStateUsages, createStateUsages, parseConfig } = require('../lib/stateUsages');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const W = (id, type, extra = {}) => ({
    id,
    type,
    title: '',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 4, h: 4 },
    ...extra,
});
const tab = (id, name, widgets, extra = {}) => ({ id, name, slug: id, widgets, ...extra });
const section = (id, name, tabs) => ({ id, name, slug: id, tabs, activeTabId: tabs[0] && tabs[0].id });
const layout = (id, name, sections) => ({ id, name, slug: id, sections, activeSectionId: sections[0].id });

/** All usages of a configuration in one language, optionally only some ids */
function usagesOf(trees, request = {}, linkBase) {
    const all = collectStateUsages(
        { layouts: trees.layouts || [], defs: trees.defs || {}, views: trees.views || [] },
        { namespace: 'aura.0', linkBase },
    );
    return filterStateUsages(all, { lang: 'en', ...request });
}

const byId = (usages, id) => usages.filter((u) => u.id === id);
const one = (usages, id) => {
    const list = byId(usages, id);
    assert.strictEqual(list.length, 1, `${id}: one usage, got ${JSON.stringify(list)}`);
    return list[0];
};

// ── fields and access ─────────────────────────────────────────────────────────

test('a switch shows and sets its datapoint, a value display only shows it', () => {
    const usages = usagesOf({
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'Kitchen', [
                        W('w1', 'switch', { title: 'Light', datapoint: 'hm-rpc.0.ABC.1.STATE' }),
                        W('w2', 'value', { title: 'Temperature', datapoint: 'hm-rpc.0.ABC.2.TEMPERATURE' }),
                    ]),
                ]),
            ]),
        ],
    });
    assert.deepStrictEqual(one(usages, 'hm-rpc.0.ABC.1.STATE'), {
        id: 'hm-rpc.0.ABC.1.STATE',
        access: ['read', 'write'],
        where: ['Layout "Home"', 'Tab "Kitchen"', 'Widget "Light"'],
        objectId: 'aura.0.config.dashboard',
        link: '%protocol%://%ip%:%port%/#/admin/editor?layout=l1&tab=t1&focus=w1',
    });
    assert.deepStrictEqual(one(usages, 'hm-rpc.0.ABC.2.TEMPERATURE').access, ['read']);
});

test('named fields: buttons write, controls read and write, a trigger starts something', () => {
    const usages = usagesOf({
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'Living', [
                        W('shutter', 'shutter', {
                            datapoint: 'knx.0.blind.position',
                            options: {
                                openDp: 'knx.0.blind.up',
                                closeDp: 'knx.0.blind.down',
                                actualPositionDp: 'knx.0.blind.actual',
                                tiltDp: 'knx.0.blind.tilt',
                            },
                        }),
                        W('cd', 'countdown', {
                            options: { targetDp: 'shelly.0.fan.Switch', triggerDp: 'hm-rpc.0.bath.MOTION' },
                        }),
                    ]),
                ]),
            ]),
        ],
    });
    assert.deepStrictEqual(one(usages, 'knx.0.blind.position').access, ['read', 'write']);
    assert.deepStrictEqual(one(usages, 'knx.0.blind.up').access, ['write']);
    assert.deepStrictEqual(one(usages, 'knx.0.blind.down').access, ['write']);
    assert.deepStrictEqual(one(usages, 'knx.0.blind.actual').access, ['read']);
    assert.deepStrictEqual(one(usages, 'knx.0.blind.tilt').access, ['read', 'write']);
    assert.deepStrictEqual(one(usages, 'shelly.0.fan.Switch').access, ['write']);
    assert.deepStrictEqual(one(usages, 'hm-rpc.0.bath.MOTION').access, ['trigger']);
    // without a title the widget is named by its type
    assert.deepStrictEqual(one(usages, 'knx.0.blind.up').where, ['Layout "Home"', 'Tab "Living"', 'Widget (shutter)']);
});

test('per-widget rules: lock, climate setpoint, panels, alarm modes, fill limits', () => {
    const usages = usagesOf({
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'Door', [
                        // no command datapoints: the actions write the state datapoint
                        W('lock1', 'lock', { datapoint: 'nuki.0.door1.state' }),
                        // one command datapoint for all: the state is only shown
                        W('lock2', 'lock', {
                            datapoint: 'nuki.0.door2.state',
                            options: { lockCommandDp: 'nuki.0.door2.action' },
                        }),
                        // own datapoints for lock and unlock, open switched off
                        W('lock3', 'lock', {
                            datapoint: 'nuki.0.door3.state',
                            options: {
                                cmdLockDp: 'nuki.0.door3.lock',
                                cmdUnlockDp: 'nuki.0.door3.unlock',
                                allowOpen: false,
                            },
                        }),
                        // open allowed without its own datapoint: falls back to the state
                        W('lock4', 'lock', {
                            datapoint: 'nuki.0.door4.state',
                            options: { cmdLockDp: 'nuki.0.door4.lock', cmdUnlockDp: 'nuki.0.door4.unlock' },
                        }),
                        W('clim', 'climate', { options: { targetDatapoint: 'hm-rpc.0.room.SET_POINT' } }),
                        W('p1', 'panels', { options: { activeDp: '0_userdata.0.panel.active' } }),
                        W('p2', 'panels', { options: { activeDp: '0_userdata.0.panel.shown', activeDpWrite: false } }),
                        W('alarm', 'alarm', { options: { modes: [{ activeDp: 'alarm.0.mode.away' }] } }),
                        W('fill', 'fill', { options: { limits: [{ datapoint: '0_userdata.0.tank.min' }] } }),
                    ]),
                ]),
            ]),
        ],
    });
    assert.deepStrictEqual(one(usages, 'nuki.0.door1.state').access, ['read', 'write']);
    assert.deepStrictEqual(one(usages, 'nuki.0.door2.state').access, ['read']);
    assert.deepStrictEqual(one(usages, 'nuki.0.door2.action').access, ['write']);
    assert.deepStrictEqual(one(usages, 'nuki.0.door3.state').access, ['read']);
    assert.deepStrictEqual(one(usages, 'nuki.0.door3.lock').access, ['write']);
    assert.deepStrictEqual(one(usages, 'nuki.0.door4.state').access, ['read', 'write']);
    assert.deepStrictEqual(one(usages, 'hm-rpc.0.room.SET_POINT').access, ['read', 'write']);
    assert.deepStrictEqual(one(usages, '0_userdata.0.panel.active').access, ['read', 'write']);
    assert.deepStrictEqual(one(usages, '0_userdata.0.panel.shown').access, ['read']);
    assert.deepStrictEqual(one(usages, 'alarm.0.mode.away').access, ['read']);
    // a draggable limit is shown and set
    assert.deepStrictEqual(one(usages, '0_userdata.0.tank.min').access, ['read', 'write']);
});

test('chips, list rows, cells, timer targets, conditions, badges and texts', () => {
    const usages = usagesOf({
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'All', [
                        W('chips', 'chips', {
                            options: {
                                chips: [
                                    { id: 'c1', label: 'Movie', dp: 'scene.0.Movie', value: true },
                                    { id: 'c2', label: 'Off', dp: 'scene.0.Off', value: true, activeValue: true },
                                ],
                            },
                        }),
                        W('list', 'list', {
                            options: {
                                entries: [
                                    { id: 'zigbee.0.lamp.state', displayType: 'switch' },
                                    { id: 'zigbee.0.sensor.temperature' },
                                    { id: 'divider:1', divider: true },
                                ],
                            },
                        }),
                        W('grid', 'universal', {
                            options: {
                                customGrid: {
                                    cells: [
                                        { type: 'switch', dpId: 'sonoff.0.plug.POWER' },
                                        { type: 'dp', dpId: 'sonoff.0.plug.ENERGY' },
                                    ],
                                },
                            },
                        }),
                        W('timer', 'timer', {
                            options: {
                                targetDp: 'hm-rpc.0.heat.SET',
                                extraTargetDps: ['hm-rpc.0.heat2.SET'],
                                allowEventConditions: true,
                                events: [
                                    {
                                        id: 'e1',
                                        conditions: {
                                            clauses: [
                                                { datapoint: 'hm-rpc.0.window.STATE', operator: 'false', value: '' },
                                                {
                                                    datapoint: 'weather.0.temp',
                                                    operator: '>',
                                                    value: '0_userdata.0.minTemp',
                                                    valueType: 'datapoint',
                                                },
                                            ],
                                        },
                                    },
                                ],
                            },
                        }),
                        W('html', 'html', {
                            title: 'Pool [[0_userdata.0.pool.name]]',
                            options: {
                                html: '<b>{0_userdata.0.pool.temp}</b> {0_userdata.0.pool.json?data.ph} {{dp}}',
                                conditions: [
                                    { clauses: [{ datapoint: 'alias.0.pool.pump', operator: '==', value: true }] },
                                ],
                                badges: [{ id: 'b1', style: 'count', dp: 'alias.0.pool.errors' }],
                            },
                        }),
                    ]),
                ]),
            ]),
        ],
    });
    assert.deepStrictEqual(one(usages, 'scene.0.Movie').access, ['write']);
    assert.deepStrictEqual(one(usages, 'scene.0.Off').access, ['read', 'write']);
    assert.deepStrictEqual(one(usages, 'zigbee.0.lamp.state').access, ['read', 'write']);
    assert.deepStrictEqual(one(usages, 'zigbee.0.sensor.temperature').access, ['read']);
    assert.strictEqual(byId(usages, 'divider:1').length, 0, 'a separator row is no datapoint');
    assert.deepStrictEqual(one(usages, 'sonoff.0.plug.POWER').access, ['read', 'write']);
    assert.deepStrictEqual(one(usages, 'sonoff.0.plug.ENERGY').access, ['read']);
    assert.deepStrictEqual(one(usages, 'hm-rpc.0.heat.SET').access, ['write']);
    assert.deepStrictEqual(one(usages, 'hm-rpc.0.heat2.SET').access, ['write']);
    for (const id of [
        '0_userdata.0.pool.name',
        '0_userdata.0.pool.temp',
        '0_userdata.0.pool.json',
        'alias.0.pool.pump',
        'alias.0.pool.errors',
        // conditions of a timer event (#1107)
        'hm-rpc.0.window.STATE',
        'weather.0.temp',
    ]) {
        assert.deepStrictEqual(one(usages, id).access, ['read'], id);
    }
    // `[[…]]` is no part of the name
    assert.deepStrictEqual(one(usages, 'alias.0.pool.pump').where.at(-1), 'Widget "Pool"');
    assert.ok(!usages.some((u) => u.id.includes('{')), 'no placeholder as id');
});

test('one usage per id and widget, the accesses merged', () => {
    const usages = usagesOf({
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'Kitchen', [
                        W('w1', 'switch', {
                            title: 'Light',
                            datapoint: 'hm-rpc.0.L.STATE',
                            options: { statusDp: 'hm-rpc.0.L.STATE', html: '{hm-rpc.0.L.STATE}' },
                        }),
                        W('w2', 'value', { title: 'Light 2', datapoint: 'hm-rpc.0.L.STATE' }),
                    ]),
                ]),
            ]),
        ],
    });
    const list = byId(usages, 'hm-rpc.0.L.STATE');
    assert.strictEqual(list.length, 2, 'one per widget');
    assert.deepStrictEqual(
        list.map((u) => [u.where.at(-1), u.access]),
        [
            ['Widget "Light"', ['read', 'write']],
            ['Widget "Light 2"', ['read']],
        ],
    );
});

test('{mode} in an id becomes a pattern, only with adapter.instance fixed', () => {
    const usages = usagesOf({
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'Climate', [
                        W('ac', 'aircontrol', {
                            options: {
                                fanSpeedDp: 'daikin.0.{mode}.fanSpeed',
                                vaneHDp: '{mode}.vane',
                                powerDp: 'daikin.0.power',
                            },
                        }),
                    ]),
                ]),
            ]),
        ],
    });
    const fan = one(usages, 'daikin.0.*.fanSpeed');
    assert.strictEqual(fan.pattern, true);
    assert.deepStrictEqual(fan.access, ['read', 'write']);
    assert.ok(!usages.some((u) => u.id.includes('vane')), 'no fixed head: left out');
    assert.ok(!byId(usages, 'daikin.0.power')[0].pattern);
});

// ── places ────────────────────────────────────────────────────────────────────

test('sections, popups, disabled tabs, tab and section markers', () => {
    const usages = usagesOf({
        layouts: [
            layout('l1', 'Home', [
                {
                    ...section('s1', 'Ground floor', [
                        tab('t1', 'Kitchen', [W('w1', 'value', { title: 'T', datapoint: 'mqtt.0.kitchen.temp' })], {
                            badges: [{ id: 'b', style: 'count', dp: 'mqtt.0.kitchen.open' }],
                        }),
                        tab('t2', 'Old', [W('w2', 'value', { title: 'X', datapoint: 'mqtt.0.old.value' })], {
                            disabled: true,
                        }),
                    ]),
                    conditions: [{ clauses: [{ datapoint: 'mqtt.0.floor.alarm', operator: '==', value: true }] }],
                },
                section('s2', 'Upper floor', [tab('t3', 'Bath', [])]),
            ]),
        ],
        views: [{ id: 'v1', name: 'Details', widgets: [W('p1', 'value', { title: 'Hum', datapoint: 'mqtt.0.hum' })] }],
    });
    assert.deepStrictEqual(one(usages, 'mqtt.0.kitchen.temp').where, [
        'Layout "Home"',
        'Section "Ground floor"',
        'Tab "Kitchen"',
        'Widget "T"',
    ]);
    assert.deepStrictEqual(one(usages, 'mqtt.0.kitchen.open'), {
        id: 'mqtt.0.kitchen.open',
        access: ['read'],
        where: ['Layout "Home"', 'Section "Ground floor"', 'Tab "Kitchen"'],
        objectId: 'aura.0.config.dashboard',
        link: '%protocol%://%ip%:%port%/#/admin/editor?layout=l1&tab=t1',
    });
    assert.deepStrictEqual(one(usages, 'mqtt.0.floor.alarm').where, ['Layout "Home"', 'Section "Ground floor"']);
    assert.strictEqual(one(usages, 'mqtt.0.old.value').active, false);
    assert.strictEqual('active' in one(usages, 'mqtt.0.kitchen.temp'), false, 'active only when false');
    assert.deepStrictEqual(one(usages, 'mqtt.0.hum'), {
        id: 'mqtt.0.hum',
        access: ['read'],
        where: ['Popup "Details"', 'Widget "Hum"'],
        objectId: 'aura.0.config.popup-config',
        link: '%protocol%://%ip%:%port%/#/admin/popups/v1?focus=p1',
    });
});

test('group children: under their group, stored in group-defs, the link focuses the group', () => {
    const usages = usagesOf({
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'Kitchen', [W('g1', 'group', { title: 'Lights', options: { defId: 'def-1' } })]),
                ]),
            ]),
        ],
        defs: {
            'def-1': [
                W('c1', 'switch', { title: 'Ceiling', datapoint: 'zigbee.0.ceiling.state' }),
                W('g2', 'group', { title: 'Inner', options: { defId: 'def-2' } }),
            ],
            // def-2 hosts def-1 again: no endless walk
            'def-2': [
                W('c2', 'switch', { title: 'Lamp', datapoint: 'zigbee.0.lamp.state' }),
                W('g3', 'group', { options: { defId: 'def-1' } }),
            ],
            orphan: [W('o1', 'value', { datapoint: 'zigbee.0.orphan.state' })],
        },
    });
    assert.deepStrictEqual(one(usages, 'zigbee.0.ceiling.state'), {
        id: 'zigbee.0.ceiling.state',
        access: ['read', 'write'],
        where: ['Layout "Home"', 'Tab "Kitchen"', 'Widget "Lights"', 'Widget "Ceiling"'],
        objectId: 'aura.0.config.group-defs',
        link: '%protocol%://%ip%:%port%/#/admin/editor?layout=l1&tab=t1&focus=g1',
    });
    assert.deepStrictEqual(one(usages, 'zigbee.0.lamp.state').where.slice(2), [
        'Widget "Lights"',
        'Widget "Inner"',
        'Widget "Lamp"',
    ]);
    assert.strictEqual(byId(usages, 'zigbee.0.orphan.state').length, 0, 'a group nobody shows is no usage');
});

test('device card: the shared children resolved per card, with its further datapoints', () => {
    const card = (id, title, dp) =>
        W(id, 'devicecard', {
            title,
            datapoint: dp,
            options: { defId: 'card-def', extraDps: [{ key: 'outside', dp: 'hm-rpc.0.OUT.1.TEMPERATURE' }] },
        });
    const usages = usagesOf({
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'Rooms', [
                        card('k1', 'Kitchen', 'hm-rpc.0.K.1.SET'),
                        card('k2', 'Bath', 'hm-rpc.0.B.1.SET'),
                    ]),
                ]),
            ]),
        ],
        defs: {
            'card-def': [
                W('ch1', 'thermostat', {
                    title: '{{name}}',
                    datapoint: '{{dp}}',
                    options: { actualDatapoint: '{{parent}}.ACTUAL' },
                }),
                W('ch2', 'value', { title: 'Outside', datapoint: '{{outside}}' }),
            ],
        },
    });
    // the card shows its datapoint, the thermostat in it ({{dp}}, titled {{name}}) sets it
    assert.deepStrictEqual(
        byId(usages, 'hm-rpc.0.K.1.SET').map((u) => [u.where.slice(2), u.access, u.objectId]),
        [
            [['Widget "Kitchen"'], ['read'], 'aura.0.config.dashboard'],
            [['Widget "Kitchen"', 'Widget "SET"'], ['read', 'write'], 'aura.0.config.group-defs'],
        ],
    );
    assert.deepStrictEqual(one(usages, 'hm-rpc.0.K.1.ACTUAL').where.slice(2), ['Widget "Kitchen"', 'Widget "SET"']);
    assert.ok(one(usages, 'hm-rpc.0.B.1.ACTUAL').link.endsWith('focus=k2'), 'the link focuses that card');
    const outside = byId(usages, 'hm-rpc.0.OUT.1.TEMPERATURE');
    // each card names it as further datapoint and shows it in the child
    assert.strictEqual(outside.length, 4);
    assert.ok(!usages.some((u) => u.id.includes('{')), 'no placeholder left');
});

test('PIN-protected stubs and broken entries add nothing and break nothing', () => {
    const usages = usagesOf({
        layouts: [
            null,
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'Secret', [{ id: 'w1', type: 'switch', gridPos: {}, pinProtected: true }], {
                        pinProtected: true,
                    }),
                    null,
                ]),
            ]),
        ],
        views: [null, { id: 'v' }],
    });
    assert.deepStrictEqual(usages, []);
});

// ── request ───────────────────────────────────────────────────────────────────

test('ids filter: exact ids and the patterns that match one of them', () => {
    const trees = {
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'Main', [
                    tab('t1', 'All', [
                        W('w1', 'value', { datapoint: 'a.0.x' }),
                        W('w2', 'value', { datapoint: 'a.0.y' }),
                        W('w3', 'aircontrol', { options: { fanSpeedDp: 'daikin.0.{mode}.fan' } }),
                    ]),
                ]),
            ]),
        ],
    };
    assert.deepStrictEqual(
        usagesOf(trees, { ids: ['a.0.x', 'daikin.0.cool.fan'] }).map((u) => u.id),
        ['a.0.x', 'daikin.0.*.fan'],
    );
    assert.deepStrictEqual(usagesOf(trees, { ids: ['a.0.z'] }), []);
    assert.strictEqual(usagesOf(trees, { ids: [] }).length, 3, 'empty list = all');
});

test('where in the requested language, English when unknown; link from the instance', () => {
    const trees = {
        layouts: [
            layout('l1', 'Home', [
                section('s1', 'EG', [tab('t1', 'Küche', [W('w1', 'value', { title: 'Temp', datapoint: 'a.0.x' })])]),
                section('s2', 'OG', []),
            ]),
        ],
    };
    assert.deepStrictEqual(usagesOf(trees, { lang: 'de' })[0].where, [
        'Layout "Home"',
        'Bereich "EG"',
        'Tab "Küche"',
        'Widget "Temp"',
    ]);
    assert.deepStrictEqual(usagesOf(trees, { lang: 'zh-cn' })[0].where[1], '区域 "EG"');
    assert.deepStrictEqual(usagesOf(trees, { lang: 'xx' })[0].where[1], 'Section "EG"');
    // web adapter extension: the backend link of the instance object
    assert.strictEqual(
        usagesOf(trees, {}, 'http://%ip%:8082/aura/#/admin')[0].link,
        'http://%ip%:8082/aura/#/admin/editor?layout=l1&tab=t1&focus=w1',
    );
});

test('parseConfig: persist envelopes and plain shapes', () => {
    const trees = parseConfig({
        dashboard: JSON.stringify({ version: 3, state: { layouts: [{ id: 'l' }] } }),
        groupDefs: JSON.stringify({ defs: { d: [] } }),
        popupConfig: { state: { views: [{ id: 'v' }] } },
    });
    assert.deepStrictEqual(trees, { layouts: [{ id: 'l' }], defs: { d: [] }, views: [{ id: 'v' }] });
    assert.deepStrictEqual(parseConfig({ dashboard: null, groupDefs: '', popupConfig: undefined }), {
        layouts: [],
        defs: {},
        views: [],
    });
    assert.throws(() => parseConfig({ dashboard: '{broken' }), /config\.dashboard/);
});

// ── cache ─────────────────────────────────────────────────────────────────────

function dashboardState(dp) {
    return JSON.stringify({
        version: 3,
        state: {
            layouts: [
                layout('l1', 'Home', [section('s1', 'Main', [tab('t1', 'T', [W('w1', 'value', { datapoint: dp })])])]),
            ],
        },
    });
}

test('the analysis is kept until invalidate; concurrent requests read once', async () => {
    let reads = 0;
    let dp = 'a.0.first';
    const usages = createStateUsages({
        namespace: 'aura.0',
        readConfig: async () => {
            reads++;
            return { dashboard: dashboardState(dp), groupDefs: null, popupConfig: null };
        },
        linkBase: async () => '',
    });
    const [a, b] = await Promise.all([usages.answer({}), usages.answer({ ids: ['a.0.first'] })]);
    assert.strictEqual(reads, 1);
    assert.strictEqual(a.version, 1);
    assert.deepStrictEqual(
        a.usages.map((u) => u.id),
        ['a.0.first'],
    );
    assert.deepStrictEqual(
        b.usages.map((u) => u.id),
        ['a.0.first'],
    );
    await usages.answer({ lang: 'de' });
    assert.strictEqual(reads, 1, 'kept');

    dp = 'a.0.second';
    usages.invalidate();
    assert.deepStrictEqual(
        (await usages.answer({})).usages.map((u) => u.id),
        ['a.0.second'],
    );
    assert.strictEqual(reads, 2);
});

test('a change during a read is not lost', async () => {
    let dp = 'a.0.old';
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let reads = 0;
    const usages = createStateUsages({
        namespace: 'aura.0',
        readConfig: async () => {
            reads++;
            const value = dashboardState(dp);
            if (reads === 1) {
                await gate;
            }
            return { dashboard: value, groupDefs: null, popupConfig: null };
        },
        linkBase: async () => '',
    });
    const first = usages.answer({});
    dp = 'a.0.new';
    usages.invalidate();
    const second = usages.answer({});
    release();
    assert.deepStrictEqual(
        (await first).usages.map((u) => u.id),
        ['a.0.old'],
    );
    assert.deepStrictEqual(
        (await second).usages.map((u) => u.id),
        ['a.0.new'],
    );
    assert.deepStrictEqual(
        (await usages.answer({})).usages.map((u) => u.id),
        ['a.0.new'],
    );
    assert.strictEqual(reads, 2);
});

test('an unreadable configuration answers with error', async () => {
    const usages = createStateUsages({
        namespace: 'aura.0',
        readConfig: async () => ({ dashboard: '{broken', groupDefs: null, popupConfig: null }),
        linkBase: async () => '',
    });
    const answer = await usages.answer({});
    assert.strictEqual(answer.version, 1);
    assert.deepStrictEqual(answer.usages, []);
    assert.match(answer.error, /config\.dashboard/);
});

// ── main.js ───────────────────────────────────────────────────────────────────

test('main.js: getStateUsages answers via sendTo, from the cache until the config changes', async () => {
    class FakeAdapter {
        constructor(options) {
            this.name = options.name;
            this.namespace = 'aura.0';
            this.log = { info() {}, warn() {}, error() {}, debug() {} };
        }
        on() {}
    }
    const corePath = require.resolve('@iobroker/adapter-core');
    require.cache[corePath] = { id: corePath, filename: corePath, loaded: true, exports: { Adapter: FakeAdapter } };
    const createAdapter = require('../main.js');

    const a = createAdapter({});
    const states = new Map([
        ['config.dashboard', { val: dashboardState('hm-rpc.0.X.STATE'), ack: true }],
        ['config.group-defs', { val: JSON.stringify({ state: { defs: {} } }), ack: true }],
        ['config.popup-config', { val: JSON.stringify({ state: { views: [] } }), ack: true }],
    ]);
    let reads = 0;
    a.getStateAsync = async (id) => {
        reads++;
        return states.get(id) || null;
    };
    a.setState = () => {};
    a.getForeignObjectAsync = async (id) => {
        if (id === 'system.config') {
            return { common: { language: 'de' } };
        }
        if (id === 'system.adapter.aura.0') {
            return { common: { localLinks: { backend: { link: 'https://dash.example/#/admin' } } } };
        }
        return null;
    };
    const replies = [];
    a.sendTo = (to, command, result, callback) => replies.push({ to, command, result, callback });
    const ask = (message) =>
        a.onMessage({ command: 'getStateUsages', message, from: 'system.adapter.admin.0', callback: { id: 7 } });

    await ask({ ids: ['hm-rpc.0.X.STATE'] });
    assert.strictEqual(replies.length, 1);
    assert.strictEqual(replies[0].to, 'system.adapter.admin.0');
    assert.strictEqual(replies[0].command, 'getStateUsages');
    assert.deepStrictEqual(replies[0].callback, { id: 7 });
    assert.deepStrictEqual(replies[0].result, {
        version: 1,
        usages: [
            {
                id: 'hm-rpc.0.X.STATE',
                access: ['read'],
                where: ['Layout "Home"', 'Tab "T"', 'Widget (value)'],
                objectId: 'aura.0.config.dashboard',
                link: 'https://dash.example/#/admin/editor?layout=l1&tab=t1&focus=w1',
            },
        ],
    });
    assert.strictEqual(reads, 3, 'the three config states');

    await ask({ lang: 'de' });
    assert.strictEqual(reads, 3, 'answered from the cache');
    assert.strictEqual(replies[1].result.usages[0].where[0], 'Layout "Home"');

    // a saved group definition (the dashboard path would also redact PINs and sync the navigation)
    states.set('config.dashboard', { val: dashboardState('hm-rpc.0.Y.STATE'), ack: true });
    await a.onStateChange('aura.0.config.group-defs', { val: '{}', ack: true, ts: 1 });
    await ask({});
    assert.strictEqual(reads, 6, 'read again after the change');
    assert.deepStrictEqual(
        replies[2].result.usages.map((u) => u.id),
        ['hm-rpc.0.Y.STATE'],
    );

    // without a callback nobody is answered
    await a.onMessage({ command: 'getStateUsages', message: {}, from: 'system.adapter.admin.0' });
    assert.strictEqual(replies.length, 3);
});

(async () => {
    for (const t of tests) {
        try {
            await t.fn();
            passed++;
            console.log(`  ok   ${t.name}`);
        } catch (e) {
            console.log(`  FAIL ${t.name}\n${e.stack}`);
            process.exitCode = 1;
        }
    }
    console.log(`\n${passed} passed`);
    process.exit(process.exitCode || 0);
})();
