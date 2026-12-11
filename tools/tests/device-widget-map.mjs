// Detected device → Aura widgets (src-vis/utils/deviceWidgetMap.ts), for the
// "add device" assistant. Runs detectDevices over the fixture devices in
// tools/tests/fixtures/device-objects.mjs, checks the suggested widget per device
// type and validates every built insert (single widget and group) with the MCP validator (lib/mcp/validate.js),
// so an option the widget does not read fails here, not silently in a dashboard.
//
//   node tools/tests/device-widget-map.mjs
//
// No dev server needed.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { deviceObjects } from './fixtures/device-objects.mjs';

const require = createRequire(import.meta.url);
const { validateWidget } = require('../../lib/mcp/validate.js');
const schema = JSON.parse(readFileSync('public/ai/aura-widget-schema.json', 'utf8'));

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const load = async (entry, tag) => {
    const file = join(cache, `aura-${tag}-${process.pid}.mjs`);
    await build({
        entryPoints: [entry],
        bundle: true,
        platform: 'node',
        format: 'esm',
        outfile: file,
        logLevel: 'error',
    });
    const mod = await import(pathToFileURL(file).href);
    rmSync(file, { force: true });
    return mod;
};
const D = await load('src-vis/utils/deviceDetect.ts', 'device-detect');
const M = await load('src-vis/utils/deviceWidgetMap.ts', 'device-widget-map');
const MEM = await load('src-vis/utils/deviceModelMemory.ts', 'device-model-memory');

let failed = 0;
const eq = (name, got, want) => {
    const g = JSON.stringify(got);
    const w = JSON.stringify(want);
    if (g === w) {
        console.log(`  ok   ${name}`);
    } else {
        failed++;
        console.log(`  FAIL ${name}\n       got  ${g}\n       want ${w}`);
    }
};

const objects = deviceObjects();
const devices = Object.fromEntries(D.detectDevices(objects).map((d) => [d.id, d]));
const sugg = (id) => M.suggestWidgets(devices[id], objects);
const main = (id) => sugg(id).find((s) => s.placement === 'tile');
const tail = (id) => (id ? id.split('.').pop() : id);
const tails = (opts) =>
    Object.fromEntries(
        Object.entries(opts).map(([k, v]) => [k, typeof v === 'string' && v.includes('.') ? tail(v) : v]),
    );

console.log('widget per device type');
eq(
    'alias light → switch with read-back',
    [main('alias.0.Wohnzimmer.Licht').type, tails(main('alias.0.Wohnzimmer.Licht').options)],
    ['switch', { statusDp: 'ACTUAL' }],
);
eq(
    'HM dimmer → dimmer on LEVEL',
    [main('hm-rpc.0.MEQ123').type, tail(main('hm-rpc.0.MEQ123').datapoint)],
    ['dimmer', 'LEVEL'],
);
eq(
    'HmIP thermostat → thermostat SET + ACTUAL',
    [
        main('hmip.0.devices.3014F7').type,
        tail(main('hmip.0.devices.3014F7').datapoint),
        tails(main('hmip.0.devices.3014F7').options),
    ],
    ['thermostat', 'setPointTemperature', { actualDatapoint: 'actualTemperature' }],
);
eq(
    'Hue light → light in hsv mode',
    [main('hue.0.Stehlampe').type, tail(main('hue.0.Stehlampe').datapoint), tails(main('hue.0.Stehlampe').options)],
    [
        'light',
        'level',
        {
            switchDp: 'on',
            brightnessDp: 'level',
            temperatureDp: 'ct',
            colorMode: 'hsv',
            hueDp: 'hue',
            saturationDp: 'sat',
        },
    ],
);
eq(
    'Matter lock → lock widget via its own detection',
    [main('matter.0.lock1').type, tail(main('matter.0.lock1').datapoint), tails(main('matter.0.lock1').options)],
    ['lock', 'ACTUAL', { lockPreset: 'typedetector', lockCommandDp: 'SET', cmdOpenDp: 'OPEN' }],
);
eq(
    'Shelly roller → shutter with stop and tilt',
    [main('shelly.0.SHSW-25#1').type, tails(main('shelly.0.SHSW-25#1').options)],
    ['shutter', { stopDp: 'Pause', tiltDp: 'Tilt' }],
);
eq('Shelly plug → switch', main('shelly.0.shellyplug-s#A1').type, 'switch');
eq(
    'Aqara → climate with humidity and pressure',
    [main('zigbee.0.00158d0001').type, tails(main('zigbee.0.00158d0001').options)],
    ['climate', { humidityDatapoint: 'humidity', unit: '°C', pressureDatapoint: 'pressure' }],
);
eq('Aqara pressure folded in, no tile of its own', sugg('zigbee.0.00158d0001').length, 1);
eq(
    'boolean window → windowcontact, boolean preset',
    [main('zigbee.0.window1').type, main('zigbee.0.window1').options],
    ['windowcontact', { statePreset: 'boolean' }],
);
eq(
    'motion → binarysensor motion',
    [main('zigbee.0.motion1').type, main('zigbee.0.motion1').options],
    ['binarysensor', { sensorType: 'motion' }],
);
eq(
    'Sonos → mediaplayer',
    [main('sonos.0.root.192_168_1_50').type, tails(main('sonos.0.root.192_168_1_50').options)],
    [
        'mediaplayer',
        {
            playStateDp: 'state',
            playDp: 'play',
            pauseDp: 'pause',
            nextDp: 'next',
            prevDp: 'prev',
            artistDp: 'current_artist',
            titleDp: 'current_title',
            coverDp: 'current_cover',
            volumeDp: 'volume',
            muteDp: 'muted',
        },
    ],
);
eq('writable number without own widget → slider', main('tuya.0.fan1').type, 'slider');

console.log('side measurements and placement');
const thermoSide = sugg('hmip.0.devices.3014F7').filter((s) => s.placement !== 'tile');
eq(
    'thermostat humidity goes to the header, selected',
    thermoSide.map((s) => [s.placement, s.primary, s.labelKey, tail(s.datapoint), s.options.unit]),
    [['header', true, 'slot.HUMIDITY', 'humidity', '%']],
);
const plugSide = sugg('shelly.0.shellyplug-s#A1').filter((s) => s.placement !== 'tile');
eq(
    'plug power goes to the header',
    plugSide.map((s) => [s.placement, s.labelKey, tail(s.datapoint), s.options.unit]),
    [['header', 'slot.ELECTRIC_POWER', 'Power', 'W']],
);
const WTH = 'hm-rpc.1.000A95699C7334';
eq(
    'wall thermostat: thermostat tile, humidity in header, window as badge',
    sugg(WTH).map((s) => [s.placement, s.type, tail(s.datapoint)]),
    [
        ['tile', 'thermostat', 'SET_POINT_TEMPERATURE'],
        ['header', 'value', 'HUMIDITY'],
        ['badge', 'windowcontact', 'WINDOW_STATE'],
    ],
);
eq(
    'a window without a thermostat stays a tile',
    sugg('zigbee.0.window1').map((s) => s.placement),
    ['tile'],
);
const DOUBLE = 'shelly.0.SHSW-25#2';
eq(
    'Shelly 2.5: both relays found (one per channel)',
    sugg(DOUBLE).map((s) => [s.placement, s.type, s.datapoint.split('.').slice(-2).join('.')]),
    [
        ['tile', 'switch', 'Relay0.Switch'],
        ['tile', 'switch', 'Relay1.Switch'],
    ],
);
const double = M.buildDeviceInsert(devices[DOUBLE], sugg(DOUBLE));
eq(
    'two equal tiles: group, titles numbered',
    [double.widget.type, double.groupDefs[double.widget.options.defId].map((c) => c.title)],
    ['group', ['socket 1', 'socket 2']],
);
eq(
    'keys unique per device',
    Object.values(devices).every((d) => {
        const keys = M.suggestWidgets(d, objects).map((s) => s.key);
        return keys.length === new Set(keys).size;
    }),
    true,
);

console.log('status badges');
eq('HM: UNREACH + LOWBAT from channel 0', tails(M.deviceStatusOptions(devices['hm-rpc.0.MEQ123'])), {
    unreachDp: 'UNREACH',
    batteryDp: 'LOWBAT',
});
eq('Aqara: battery percent', tails(M.deviceStatusOptions(devices['zigbee.0.00158d0001'])), {
    batteryDp: 'battery',
    batteryMode: 'percent',
});
eq('no status datapoints → nothing', M.deviceStatusOptions(devices['matter.0.lock1']), {});

console.log('one device, one tile');
const wth = M.buildDeviceInsert(devices[WTH], sugg(WTH));
eq('wall thermostat: one widget, no group', [wth.widget.type, Object.keys(wth.groupDefs).length], ['thermostat', 0]);
eq('titled with the device name', wth.widget.title, 'Luisa.Wandthermostat');
eq(
    'humidity as header item',
    wth.widget.options.headerItems.map((h) => [h.source, h.slot, tail(h.dp), h.unit, h.icon]),
    [['dp', 'r1-right', 'HUMIDITY', '% rF', 'Droplets']],
);
eq('window state as window badge', tail(wth.widget.options.windowDp), 'WINDOW_STATE');
eq(
    'status badges and read-back kept',
    [tail(wth.widget.options.unreachDp), tail(wth.widget.options.batteryDp), tail(wth.widget.options.actualDatapoint)],
    ['UNREACH', 'LOW_BAT', 'ACTUAL_TEMPERATURE'],
);
eq('insertShape: single', M.insertShape(sugg(WTH)), 'single');
const noHeader = M.buildDeviceInsert(
    devices[WTH],
    sugg(WTH).filter((s) => s.placement === 'tile'),
);
eq(
    'header and badge left out when unticked',
    [noHeader.widget.options.headerItems, noHeader.widget.options.windowDp],
    [undefined, undefined],
);
const onlyExtras = M.buildDeviceInsert(
    devices[WTH],
    sugg(WTH).filter((s) => s.placement !== 'tile'),
);
eq(
    'without the thermostat the extras become tiles of their own',
    [onlyExtras.widget.type, onlyExtras.groupDefs[onlyExtras.widget.options.defId]?.map((c) => c.type)],
    ['group', ['value', 'windowcontact']],
);

console.log('group of several tiles');
const thermo = devices['hmip.0.devices.3014F7'];
const asTiles = sugg('hmip.0.devices.3014F7').map((s) => ({ ...s, placement: 'tile' }));
eq('insertShape: group', M.insertShape(asTiles), 'group');
const row = M.buildDeviceInsert(thermo, asTiles, { titleFor: (s) => s.labelKey });
const rowKids = row.groupDefs[row.widget.options.defId];
eq('group title = device name', row.widget.title, 'Heizung Bad');
eq(
    'row: side by side, even height',
    rowKids.map((c) => c.gridPos),
    [
        { x: 0, y: 0, w: 10, h: 6 },
        { x: 10, y: 0, w: 8, h: 6 },
    ],
);
eq('row: group spans the children', [row.widget.gridPos.w, row.widget.gridPos.h], [19, 8]);
eq(
    'titleFor names the children',
    rowKids.map((c) => c.title),
    ['thermostat', 'slot.HUMIDITY'],
);
const col = M.buildDeviceInsert(thermo, asTiles, { orientation: 'column', title: 'Bad' });
const colKids = col.groupDefs[col.widget.options.defId];
eq(
    'column: below each other, even width',
    colKids.map((c) => c.gridPos),
    [
        { x: 0, y: 0, w: 10, h: 6 },
        { x: 0, y: 6, w: 10, h: 4 },
    ],
);
eq('own group title', col.widget.title, 'Bad');
const hm = M.buildDeviceInsert(devices['hm-rpc.0.MEQ123'], sugg('hm-rpc.0.MEQ123'));
eq(
    'status badge on the single widget',
    [tail(hm.widget.options.unreachDp), tail(hm.widget.options.batteryDp)],
    ['UNREACH', 'LOWBAT'],
);

console.log('combined or separate');
{
    const BSM = 'hm-rpc.1.000860C9A3A241';
    const PLUG = 'shelly.0.SHPLG-S#B2';
    const DUO = 'shelly.0.SHSW-25#2';
    eq(
        'default: one tile for a single switch, separate tiles for two relays',
        [BSM, PLUG, DUO, 'hm-rpc.1.000A95699C7334'].map((id) => M.defaultInsertMode(devices[id], objects)),
        ['combined', 'combined', 'separate', 'combined'],
    );
    const shape = (id, mode) =>
        M.suggestWidgets(devices[id], objects, mode).map((s) => [s.placement, s.type, tail(s.datapoint)]);
    const bsm = M.buildDeviceInsert(devices[BSM], M.suggestWidgets(devices[BSM], objects, 'combined'));
    eq(
        'HmIP-BSM combined: one switch, actual value read back',
        [bsm.widget.type, tails(bsm.widget.options).statusDp],
        ['switch', 'STATE'],
    );
    eq(
        'HmIP-BSM combined: power and energy in the header',
        bsm.widget.options.headerItems?.map((h) => [tail(h.dp), h.unit, h.icon]),
        [
            ['POWER', 'W', 'Zap'],
            ['ENERGY_COUNTER', 'Wh', 'Gauge'],
        ],
    );
    eq('… two cells wider per header value', bsm.widget.gridPos.w, 12);
    eq('HmIP-BSM separate: three tiles', shape(BSM, 'separate'), [
        ['tile', 'switch', 'STATE'],
        ['tile', 'value', 'POWER'],
        ['tile', 'value', 'ENERGY_COUNTER'],
    ]);
    eq('Shelly plug: its own temperature is no part (profile Shelly Gen1)', shape(PLUG, 'combined'), [
        ['tile', 'switch', 'Switch'],
    ]);
    eq('two relays combined: the second one toggles from the status row', shape(DUO, 'combined'), [
        ['tile', 'switch', 'Switch'],
        ['status', 'switch', 'Switch'],
    ]);
    const duo = M.buildDeviceInsert(devices[DUO], M.suggestWidgets(devices[DUO], objects, 'combined'), {
        titleFor: () => 'Steckdose',
    });
    eq(
        '… as a toggle entry',
        duo.widget.options.statusItems?.map((s) => [s.dp.split('.').slice(-2).join('.'), s.action, s.icon]),
        [['Relay1.Switch', 'toggle', 'mdi:power-plug']],
    );
    eq('… and no group', [duo.widget.type, Object.keys(duo.groupDefs).length], ['switch', 0]);

    // Shelly relay with an add-on climate sensor: the switch hosts, the readings go into its header.
    const G3 = 'shelly.0.shelly1g3#e4b3233aedd4#1';
    eq(
        'Shelly relay + climate sensor: one switch, the inverted-input flag is no second one',
        devices[G3].parts.map((p) => p.type).sort(),
        ['socket', 'temperature'],
    );
    eq('… combined: the switch hosts, temperature and humidity in its header', shape(G3, 'combined'), [
        ['tile', 'switch', 'Switch'],
        ['header', 'value', 'temperature100C'],
        ['header', 'value', 'humidity100'],
    ]);
    eq(
        '… the add-on readings are offered, not ticked (profile: may not be connected)',
        M.suggestWidgets(devices[G3], objects, 'combined').map((x) => x.primary),
        [true, false, false],
    );
    const g3 = M.buildDeviceInsert(devices[G3], M.suggestWidgets(devices[G3], objects, 'combined'));
    eq(
        '… header icons',
        g3.widget.options.headerItems?.map((h) => [h.icon, h.unit]),
        [
            ['Thermometer', '°C'],
            ['Droplets', '%'],
        ],
    );

    // Floor heating actuator: valves (read-only binary sensors) named after their channel.
    const FAL = 'hm-rpc.1.000595699CEE37';
    eq('FAL230: several valves start separate', M.defaultInsertMode(devices[FAL], objects), 'separate');
    const fal = M.buildDeviceInsert(devices[FAL], M.suggestWidgets(devices[FAL], objects), {
        titleFor: () => 'Ventil',
    });
    eq(
        '… a group of binary sensors titled by channel',
        fal.groupDefs[fal.widget.options.defId].map((c) => [c.type, c.title, c.options.sensorType]),
        [
            ['binarysensor', 'Schlafzimmer', 'generic'],
            ['binarysensor', 'BadEG', 'generic'],
            ['binarysensor', 'Büro', 'generic'],
        ],
    );
    const falOne = M.buildDeviceInsert(devices[FAL], M.suggestWidgets(devices[FAL], objects, 'combined'));
    eq(
        '… combined: the others in the status row, labelled',
        falOne.widget.options.statusItems?.map((s) => [s.label, s.action ?? null]),
        [
            ['BadEG', null],
            ['Büro', null],
        ],
    );
}

console.log('every built insert passes the MCP validator');
for (const d of Object.values(devices)) {
    const all = M.suggestWidgets(d, objects);
    for (const g of [
        M.buildDeviceInsert(d, all),
        M.buildDeviceInsert(d, M.suggestWidgets(d, objects, 'combined')),
        M.buildDeviceInsert(
            d,
            all.map((s) => ({ ...s, placement: 'tile' })),
            { titleFor: (s) => s.labelKey },
        ),
    ]) {
        const problems = [];
        const check = (w) => {
            const res = validateWidget(w, schema, {});
            for (const e of res.errors) {
                problems.push(`${w.type}: ${e}`);
            }
            for (const wn of res.warnings) {
                if (/liest die Option|unbekannt|unknown/i.test(wn)) {
                    problems.push(`${w.type}: ${wn}`);
                }
            }
        };
        check(g.widget);
        for (const c of Object.values(g.groupDefs).flat()) {
            check(c);
        }
        eq(`${d.id} (${g.widget.type})`, problems, []);
    }
}

// ── "remember for all devices of this model" (deviceModelMemory.ts) ─────────────
console.log('\nmodel memory');
{
    const objs = deviceObjects();
    const A = 'shelly.0.shelly1g3#e4b3233aedd4#1';
    const B = 'shelly.0.shelly1g3#0011223344aa#1';
    // A second device of the same model, other serial, other name.
    for (const [id, o] of Object.entries({ ...objs })) {
        if (id === A || id.startsWith(`${A}.`)) {
            const nid = B + id.slice(A.length);
            objs[nid] = { ...o, _id: nid, common: { ...o.common, name: id === A ? 'Garage' : o.common?.name } };
        }
    }
    const devs = Object.fromEntries(D.detectDevices(objs).map((d) => [d.id, d]));
    eq('model key: adapter and model', MEM.modelKey(A, objs), 'shelly|shelly1g3');
    eq('same key for the other serial', MEM.modelKey(B, objs), 'shelly|shelly1g3');
    eq('no model, no key', MEM.modelKey('javascript.0.notes', objs), null);
    const sa = M.suggestWidgets(devs[A], objs, 'separate');
    // User on A: the switch moved to the front, the add-on temperature (with humidity) left out.
    const byType = (list, re) => list.find((x) => re.test(x.datapoint));
    const want = [byType(sa, /Switch$/)];
    const ordered = [...want, byType(sa, /temperature/)];
    const mem = MEM.memoryFrom(A, 'separate', ordered, (x) => want.includes(x));
    eq('signatures are device-relative', [mem.on, mem.off], [['main|.Relay0.Switch'], ['main|.Ext.temperature100C']]);
    const sb = M.suggestWidgets(devs[B], objs, 'separate');
    const ap = MEM.applyMemory(B, sb, mem);
    const onB = [...sb]
        .sort((x, y) => ap.order[x.key] - ap.order[y.key])
        .map((x) => [x.datapoint.slice(B.length), ap.on[x.key]]);
    eq('carries over to the other device: order and ticks', onB, [
        ['.Relay0.Switch', true],
        ['.Ext.temperature100C', false],
    ]);
    globalThis.localStorage = (() => {
        const m = new Map();
        return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
    })();
    MEM.saveModelMemory('shelly|shelly1g3', mem);
    eq('stored and read back', MEM.loadModelMemory('shelly|shelly1g3'), mem);
    MEM.saveModelMemory('shelly|shelly1g3', null);
    eq('forgotten', MEM.loadModelMemory('shelly|shelly1g3'), null);
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
