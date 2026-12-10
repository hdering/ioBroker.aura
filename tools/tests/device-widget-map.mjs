// Detected device → Aura widgets (src-vis/utils/deviceWidgetMap.ts), for the
// "add device" assistant. Runs detectDevices over the fixture devices in
// tools/tests/fixtures/device-objects.mjs, checks the suggested widget per device
// type and validates every built group with the MCP validator (lib/mcp/validate.js),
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
const main = (id) => sugg(id).find((s) => s.primary);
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

console.log('side measurements');
const thermoSide = sugg('hmip.0.devices.3014F7').filter((s) => !s.primary);
eq(
    'thermostat humidity offered, unselected',
    thermoSide.map((s) => [s.type, s.labelKey, tail(s.datapoint), s.options.unit]),
    [['value', 'slot.HUMIDITY', 'humidity', '%']],
);
const plugSide = sugg('shelly.0.shellyplug-s#A1').filter((s) => !s.primary);
eq(
    'plug power offered, unselected',
    plugSide.map((s) => [s.labelKey, tail(s.datapoint), s.options.unit]),
    [['slot.ELECTRIC_POWER', 'Power', 'W']],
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

console.log('group');
const thermo = devices['hmip.0.devices.3014F7'];
const row = M.buildDeviceGroup(thermo, sugg('hmip.0.devices.3014F7'), { titleFor: (s) => s.labelKey });
const rowKids = row.groupDefs[row.widget.options.defId];
eq('group title = device name', row.widget.title, 'Heizung Bad');
eq(
    'row: children side by side',
    rowKids.map((c) => c.gridPos),
    [
        { x: 0, y: 0, w: 10, h: 6 },
        { x: 10, y: 0, w: 8, h: 4 },
    ],
);
eq('row: group spans the children', [row.widget.gridPos.w, row.widget.gridPos.h], [19, 8]);
eq(
    'titleFor names the children',
    rowKids.map((c) => c.title),
    ['thermostat', 'slot.HUMIDITY'],
);
const col = M.buildDeviceGroup(thermo, sugg('hmip.0.devices.3014F7'), { orientation: 'column', title: 'Bad' });
const colKids = col.groupDefs[col.widget.options.defId];
eq(
    'column: children below each other',
    colKids.map((c) => c.gridPos),
    [
        { x: 0, y: 0, w: 10, h: 6 },
        { x: 0, y: 6, w: 8, h: 4 },
    ],
);
eq('own group title', col.widget.title, 'Bad');
const hm = M.buildDeviceGroup(devices['hm-rpc.0.MEQ123'], sugg('hm-rpc.0.MEQ123'));
const hmKid = hm.groupDefs[hm.widget.options.defId][0];
eq(
    'status badge on the first child',
    [tail(hmKid.options.unreachDp), tail(hmKid.options.batteryDp)],
    ['UNREACH', 'LOWBAT'],
);

console.log('every built group passes the MCP validator');
for (const d of Object.values(devices)) {
    const g = M.buildDeviceGroup(d, M.suggestWidgets(d, objects), { titleFor: (s) => s.labelKey });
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
    eq(`${d.id}`, problems, []);
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
