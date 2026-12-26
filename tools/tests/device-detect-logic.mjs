// Device detection for the "add device" assistant (src-vis/utils/deviceDetect.ts),
// built on @iobroker/type-detector. Fixtures follow real object trees:
//   * Aqara temperature/humidity/pressure sensor modelled as a channel (zigbee)
//   * Homematic dimmer: device → channel 1 → LEVEL
//   * devices-adapter alias: folder alias.0.Wohnzimmer → channel Licht (SET/ACTUAL)
//   * HmIP thermostat, Matter lock, Shelly roller shutter
//   * a channel with nothing the detector knows (text only)
// Plus: enums → rooms/functions, translated names, rootIds, no state in two parts.
//
//   node tools/tests/device-detect-logic.mjs
//
// No dev server needed.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-device-detect-${process.pid}.mjs`);
await build({
    entryPoints: ['src-vis/utils/deviceDetect.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
});
const D = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });
const profBundle = join(cache, `aura-device-profiles-${process.pid}.mjs`);
await build({
    entryPoints: ['src-vis/utils/deviceProfiles.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: profBundle,
    logLevel: 'error',
});
const P = await import(pathToFileURL(profBundle).href);
rmSync(profBundle, { force: true });
const mapBundle = join(cache, `aura-device-widget-map-${process.pid}.mjs`);
await build({
    entryPoints: ['src-vis/utils/deviceWidgetMap.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: mapBundle,
    logLevel: 'error',
});
const M = await import(pathToFileURL(mapBundle).href);
rmSync(mapBundle, { force: true });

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

// ── fixtures ──────────────────────────────────────────────────────────────────
const objects = {};
const obj = (id, type, name, common = {}) => {
    objects[id] = { _id: id, type, common: { name, ...common }, native: {} };
};
const st = (id, role, type, common = {}) =>
    obj(id, 'state', id.split('.').pop(), { role, type, read: true, write: false, ...common });

// Aqara as channel
obj('zigbee.0.00158d0001', 'channel', { de: 'Bad Klima', en: 'Bath climate' });
st('zigbee.0.00158d0001.temperature', 'value.temperature', 'number', { unit: '°C' });
st('zigbee.0.00158d0001.humidity', 'value.humidity', 'number', { unit: '%' });
st('zigbee.0.00158d0001.pressure', 'value.pressure', 'number', { unit: 'hPa' });
st('zigbee.0.00158d0001.battery', 'value.battery', 'number', { unit: '%' });
st('zigbee.0.00158d0001.available', 'indicator.reachable', 'boolean');

// Homematic dimmer: device → channel → states
obj('hm-rpc.0.MEQ123', 'device', 'Licht Esstisch');
obj('hm-rpc.0.MEQ123.0', 'channel', 'Wartung');
st('hm-rpc.0.MEQ123.0.UNREACH', 'indicator.maintenance.unreach', 'boolean');
obj('hm-rpc.0.MEQ123.1', 'channel', 'Dimmer');
st('hm-rpc.0.MEQ123.1.LEVEL', 'level.dimmer', 'number', { write: true, unit: '%', min: 0, max: 100 });
st('hm-rpc.0.MEQ123.1.WORKING', 'indicator.working', 'boolean');

// devices-adapter alias light
obj('alias.0.Wohnzimmer', 'folder', 'Wohnzimmer');
obj('alias.0.Wohnzimmer.Licht', 'channel', 'Deckenlicht', { role: 'light' });
st('alias.0.Wohnzimmer.Licht.SET', 'switch.light', 'boolean', { write: true });
st('alias.0.Wohnzimmer.Licht.ACTUAL', 'state.light', 'boolean');

// HmIP thermostat
obj('hmip.0.devices.3014F7', 'device', 'Heizung Bad');
obj('hmip.0.devices.3014F7.channels', 'channel', 'channels');
st('hmip.0.devices.3014F7.channels.setPointTemperature', 'level.temperature', 'number', {
    write: true,
    unit: '°C',
});
st('hmip.0.devices.3014F7.channels.actualTemperature', 'value.temperature', 'number', { unit: '°C' });

// Matter lock
obj('matter.0.lock1', 'device', 'Haustür');
st('matter.0.lock1.SET', 'switch.lock', 'boolean', { write: true });
st('matter.0.lock1.OPEN', 'button', 'boolean', { write: true, read: false });

// Shelly roller
obj('shelly.0.SHSW-25#1', 'device', 'Rollladen Küche');
obj('shelly.0.SHSW-25#1.Shutter', 'channel', 'Shutter');
st('shelly.0.SHSW-25#1.Shutter.Position', 'level.blind', 'number', { write: true, unit: '%' });

// Nothing to recognise
obj('javascript.0.notes', 'channel', 'Notizen');
st('javascript.0.notes.text', 'text', 'string', { write: true });

// enums
obj(
    'enum.rooms.bathroom',
    'enum',
    { de: 'Bad', en: 'Bathroom' },
    {
        members: ['zigbee.0.00158d0001', 'hmip.0.devices.3014F7'],
    },
);
obj('enum.rooms.living', 'enum', 'Wohnzimmer', { members: ['alias.0.Wohnzimmer.Licht'] });
obj('enum.functions.light', 'enum', 'Licht', {
    members: ['hm-rpc.0.MEQ123.1.LEVEL', 'alias.0.Wohnzimmer.Licht'],
});

// ── detection ─────────────────────────────────────────────────────────────────
const all = D.detectDevices(objects);
const byId = Object.fromEntries(all.map((d) => [d.id, d]));
const types = (id) => (byId[id]?.parts ?? []).map((p) => p.type);
const slots = (id, type) => {
    const p = byId[id]?.parts.find((x) => x.type === type);
    return p ? Object.fromEntries(p.states.map((s) => [s.name, s.id.split('.').pop()])) : null;
};

console.log('roots');
eq(
    'devices + channels without device, sorted, unmatched dropped',
    all.map((d) => d.id),
    [
        'alias.0.Wohnzimmer.Licht',
        'hm-rpc.0.MEQ123',
        'hmip.0.devices.3014F7',
        'matter.0.lock1',
        'shelly.0.SHSW-25#1',
        'zigbee.0.00158d0001',
    ],
);
eq('channel below a device is not a root of its own', !!byId['hm-rpc.0.MEQ123.1'], false);
eq('Aqara is reported as channel', byId['zigbee.0.00158d0001'].objectType, 'channel');
eq('HM dimmer is reported as device', byId['hm-rpc.0.MEQ123'].objectType, 'device');

console.log('types and slots');
eq('Aqara: temperature + pressure', types('zigbee.0.00158d0001').sort(), ['pressure', 'temperature']);
eq('Aqara temperature slots', slots('zigbee.0.00158d0001', 'temperature'), {
    ACTUAL: 'temperature',
    SECOND: 'humidity',
    BATTERY: 'battery',
});
eq(
    'Aqara mainId is the temperature',
    byId['zigbee.0.00158d0001'].parts.find((p) => p.type === 'temperature').mainId,
    'zigbee.0.00158d0001.temperature',
);
eq('HM dimmer found through its channel', types('hm-rpc.0.MEQ123'), ['dimmer']);
eq('HM dimmer SET = LEVEL', slots('hm-rpc.0.MEQ123', 'dimmer')?.SET, 'LEVEL');
eq('HM dimmer UNREACH from channel 0', slots('hm-rpc.0.MEQ123', 'dimmer')?.UNREACH, 'UNREACH');
eq('alias light', types('alias.0.Wohnzimmer.Licht'), ['light']);
eq('alias light slots', slots('alias.0.Wohnzimmer.Licht', 'light'), { SET: 'SET', ON_ACTUAL: 'ACTUAL' });
eq('HmIP thermostat', types('hmip.0.devices.3014F7'), ['thermostat']);
eq('HmIP thermostat SET/ACTUAL', slots('hmip.0.devices.3014F7', 'thermostat'), {
    SET: 'setPointTemperature',
    ACTUAL: 'actualTemperature',
});
eq('Matter lock', types('matter.0.lock1'), ['lock']);
eq('Matter lock OPEN', slots('matter.0.lock1', 'lock')?.OPEN, 'OPEN');
eq('Shelly blind', types('shelly.0.SHSW-25#1'), ['blind']);
eq('state roles are carried', byId['shelly.0.SHSW-25#1'].parts[0].states[0].role, 'level.blind');
eq(
    'required flag on the main slot',
    byId['hm-rpc.0.MEQ123'].parts[0].states.find((s) => s.name === 'SET').required,
    true,
);

console.log('no state twice');
const used = all.flatMap((d) => d.parts.flatMap((p) => p.states.map((s) => s.id)));
eq('every state in at most one part', used.length, new Set(used).size);

console.log('names, rooms, functions');
eq('translated name, de', byId['zigbee.0.00158d0001'].name, 'Bad Klima');
eq(
    'translated name, en',
    D.detectDevices(objects, { lang: 'en', rootIds: ['zigbee.0.00158d0001'] })[0].name,
    'Bath climate',
);
eq('plain name', byId['hm-rpc.0.MEQ123'].name, 'Licht Esstisch');
eq('room at the channel', byId['zigbee.0.00158d0001'].rooms, ['Bad']);
eq('room in english', D.detectDevices(objects, { lang: 'en', rootIds: ['hmip.0.devices.3014F7'] })[0].rooms, [
    'Bathroom',
]);
eq('function at a state below the device', byId['hm-rpc.0.MEQ123'].funcs, ['Licht']);
eq(
    'room + function at the alias channel',
    [byId['alias.0.Wohnzimmer.Licht'].rooms, byId['alias.0.Wohnzimmer.Licht'].funcs],
    [['Wohnzimmer'], ['Licht']],
);
eq('no enums → empty lists', [byId['matter.0.lock1'].rooms, byId['matter.0.lock1'].funcs], [[], []]);
eq('objectName falls back to the id', D.objectName({ _id: 'a.0.b.c', type: 'state', common: {} }), 'c');

console.log('options');
const unmatched = D.detectDevices(objects, { includeUnmatched: true }).find((d) => d.id === 'javascript.0.notes');
eq('includeUnmatched keeps an empty device', unmatched && unmatched.parts, []);
eq(
    'rootIds limits the search',
    D.detectDevices(objects, { rootIds: ['matter.0.lock1', 'nope.0.x'] }).map((d) => d.id),
    ['matter.0.lock1'],
);
eq(
    'excludedTypes drops a type',
    D.detectDevices(objects, { rootIds: ['zigbee.0.00158d0001'], excludedTypes: ['info', 'pressure'] })[0].parts.map(
        (p) => p.type,
    ),
    ['temperature'],
);
eq('partState', D.partState(byId['matter.0.lock1'].parts[0], 'SET')?.id, 'matter.0.lock1.SET');

// ── no device functions (found on a real installation, 52k objects) ───────────
{
    const o = {};
    const add = (id, type, name, common = {}) => (o[id] = { _id: id, type, common: { name, ...common }, native: {} });
    const s = (id, role, type, common = {}) =>
        add(id, 'state', id.split('.').pop(), { role, type, read: true, write: true, ...common });
    // Shelly 1 with add-on sensor: calibration offsets, a read-only add-on input
    add('shelly.0.SHSW-1#98CD#1', 'device', 'Garage Licht');
    add('shelly.0.SHSW-1#98CD#1.Relay0', 'channel', 'Relay0');
    s('shelly.0.SHSW-1#98CD#1.Relay0.Switch', 'switch', 'boolean');
    add('shelly.0.SHSW-1#98CD#1.ext', 'channel', 'ext');
    s('shelly.0.SHSW-1#98CD#1.ext.temperatureC1', 'value.temperature', 'number', { write: false, unit: '°C' });
    s('shelly.0.SHSW-1#98CD#1.ext.temperatureOffsetC1', 'level.temperature', 'number', { unit: '°C' });
    s('shelly.0.SHSW-1#98CD#1.ext.temperatureF1', 'value.temperature', 'number', { write: false, unit: '°F' });
    s('shelly.0.SHSW-1#98CD#1.ext.switch1', 'switch', 'boolean', { write: false });
    add('shelly.0.SHSW-1#98CD#1.Sys', 'channel', 'Sys');
    s('shelly.0.SHSW-1#98CD#1.Sys.eco', 'state', 'boolean');
    // UniFi network client
    add('unifi.0.default.clients.8a:f3', 'device', '192.168.188.113');
    s('unifi.0.default.clients.8a:f3.blocked', 'switch', 'boolean');
    s('unifi.0.default.clients.8a:f3.blocked2', 'state', 'boolean');
    s('unifi.0.default.clients.8a:f3.is_online', 'indicator.reachable', 'boolean', { write: false });
    // trashschedule: read-only bin colours
    add('trashschedule.0.type', 'channel', 'Typ');
    s('trashschedule.0.type.papier.color', 'level.color.rgb', 'string', { write: false });
    // Aura's own browser clients
    add('aura.0.clients.a286', 'device', 'Macintosh');
    s('aura.0.clients.a286.speech.volume', 'level.volume', 'number');
    const detected = D.detectDevices(o);
    const found = Object.fromEntries(detected.map((d) => [d.id, d.parts.map((p) => p.type)]));
    eq(
        'Shelly relay: a socket and a temperature, no thermostat, no socket for eco mode or the add-on input',
        found['shelly.0.SHSW-1#98CD#1'],
        ['socket', 'temperature'],
    );
    eq(
        'Shelly add-on: the Celsius reading, not its Fahrenheit twin',
        detected.find((d) => d.id === 'shelly.0.SHSW-1#98CD#1')?.parts.find((p) => p.type === 'temperature')?.mainId,
        'shelly.0.SHSW-1#98CD#1.ext.temperatureC1',
    );
    eq('UniFi client "blocked" is no socket', found['unifi.0.default.clients.8a:f3'], undefined);
    eq('read-only bin colour is no colour light', found['trashschedule.0.type'], undefined);
    eq("Aura's own clients are no devices", found['aura.0.clients.a286'], undefined);
}

// ── zigbee plug with countdown (#1098, BlitzWolf BW-SHP15 = TS011F_plug_3) ──────
{
    const o = {};
    const add = (id, type, name, common = {}) => (o[id] = { _id: id, type, common: { name, ...common }, native: {} });
    const s = (name, role, type, common = {}) =>
        add(`zigbee.0.a4c138${name ? `.${name}` : ''}`, 'state', name, {
            role,
            type,
            read: true,
            write: false,
            ...common,
        });
    add('zigbee.0.a4c138', 'device', 'Steckdose Büro', { type: 'TS011F_plug_3' });
    s('available', 'indicator.reachable', 'boolean');
    s('child_lock', 'state', 'boolean', { write: true });
    s('countdown', 'level', 'number', { write: true, unit: 's', min: 0, max: 43200 });
    s('current', 'value.current', 'number', { unit: 'A', min: 0 });
    s('device_query', 'button', 'boolean', { read: false, write: true });
    s('energy', 'value.energy', 'number', { unit: 'kWh', min: 0 });
    s('indicator_mode', 'state', 'string', { write: true, states: { off: 'off', on: 'on' } });
    s('link_quality', 'value', 'number', { min: 0, max: 255 });
    s('load_power', 'value.power', 'number', { unit: 'W' });
    s('power_outage_memory', 'state', 'string', { write: true, states: { on: 'on', off: 'off' } });
    s('state', 'switch', 'boolean', { write: true });
    s('voltage', 'level.voltage', 'number', { unit: 'V', min: 0 });
    const [dev] = D.detectDevices(o);
    const socket = dev.parts.find((p) => p.type === 'socket');
    eq(
        'plug: one socket, no slider for the countdown; countdown and choices as settings, unticked',
        dev.parts.map((p) => [p.type, p.mainId.split('.').pop(), !!p.optional]),
        [
            ['socket', 'state', false],
            ['setting', 'countdown', true],
            ['setting', 'indicator_mode', true],
            ['setting', 'power_outage_memory', true],
        ],
    );
    {
        eq(
            'plug: two choice settings do not make it start as separate widgets',
            M.defaultInsertMode(dev, o),
            'combined',
        );
        const list = M.suggestWidgets(dev, o, 'combined');
        eq(
            'plug combined: settings go into the status row as number field and choices',
            list.map((s) => [s.type, s.placement, s.primary]),
            [
                ['switch', 'tile', true],
                ['value', 'header', true],
                ['value', 'header', true],
                // current and voltage: offered, not ticked
                ['value', 'header', false],
                ['value', 'header', false],
                ['slider', 'status', false],
                ['enum', 'status', false],
                ['enum', 'status', false],
            ],
        );
        const built = M.buildDeviceInsert(
            dev,
            list.map((s) => ({ ...s, primary: true })),
            { titleFor: (s) => s.labelKey },
        );
        eq(
            'plug: status entries open a number field or the choices',
            built.widget.options.statusItems?.map((i) => [
                i.dp.split('.').pop(),
                i.display,
                i.action,
                i.min ?? null,
                i.max ?? null,
                i.unit ?? null,
                i.states ?? null,
            ]),
            [
                ['countdown', 'value', 'set', 0, 43200, 's', null],
                ['indicator_mode', 'value', 'select', null, null, null, 'off:off;on:on'],
                ['power_outage_memory', 'value', 'select', null, null, null, 'on:on;off:off'],
            ],
        );
        const { validateWidget } = createRequire(import.meta.url)('../../lib/mcp/validate.js');
        const schema = JSON.parse(readFileSync('public/ai/aura-widget-schema.json', 'utf8'));
        const res = validateWidget(built.widget, schema, {});
        eq(
            'plug: the widget with set/select entries passes the MCP validator',
            [...res.errors, ...res.warnings.filter((w) => /liest die Option|unbekannt|unknown/i.test(w))],
            [],
        );
    }
    eq('plug: the switch is the socket', socket?.mainId, 'zigbee.0.a4c138.state');
    eq(
        'plug: power, current, read-only level.voltage and value.energy are its readings',
        Object.fromEntries(
            (socket?.states ?? [])
                .filter((st) => ['ELECTRIC_POWER', 'CURRENT', 'VOLTAGE', 'CONSUMPTION'].includes(st.name))
                .map((st) => [st.name, st.id.split('.').pop()]),
        ),
        { ELECTRIC_POWER: 'load_power', CURRENT: 'current', VOLTAGE: 'voltage', CONSUMPTION: 'energy' },
    );
    eq('zigbee model from common.type', P.deviceModel(o['zigbee.0.a4c138']), 'TS011F_plug_3');
    {
        // Settings of the installation stay out (#1098): Shelly button/input wiring, power-on state.
        const sh = {};
        const put = (id, type, common = {}) =>
            (sh[id] = { _id: id, type, common: { name: id, ...common }, native: {} });
        const R = 'shelly.0.SHSW-1#1';
        put(R, 'device');
        put(`${R}.Relay0`, 'channel');
        put(`${R}.Relay0.Switch`, 'state', { role: 'switch', type: 'boolean', read: true, write: true });
        const timer = { role: 'level.timer', type: 'number', unit: 's', read: true, write: true };
        put(`${R}.Relay0.AutoTimerOff`, 'state', timer);
        const choice = { role: 'state', type: 'string', read: true, write: true, states: { a: 'A', b: 'B' } };
        for (const n of ['ButtonType', 'ButtonReverse', 'InputType', 'InputMode', 'InitialState'])
            put(`${R}.Relay0.${n}`, 'state', choice);
        const [shelly] = D.detectDevices(sh);
        eq(
            'Shelly: the auto-off timer is a setting, button/input wiring and power-on state are not',
            shelly.parts.filter((p) => p.type === 'setting').map((p) => p.mainId.split('.').pop()),
            ['AutoTimerOff'],
        );
    }
    eq('objects of the caller keep their role', o['zigbee.0.a4c138.voltage'].common.role, 'level.voltage');

    // A slider whose ACTUAL is some other number below the device: no feedback of the SET.
    const q = {};
    const qa = (id, type, name, common = {}) => (q[id] = { _id: id, type, common: { name, ...common }, native: {} });
    qa('x.0.fan', 'device', 'Lüfter');
    qa('x.0.fan.speed', 'state', 'speed', { role: 'level', type: 'number', read: true, write: true, min: 0, max: 100 });
    qa('x.0.fan.rssi', 'state', 'rssi', { role: 'value', type: 'number', read: true, write: false, min: 0, max: 255 });
    const [fan] = D.detectDevices(q);
    eq(
        'slider: an ACTUAL with another range is dropped',
        fan?.parts[0]?.states.map((st) => st.name),
        ['SET'],
    );
}

// ── HmIP: one relay = transmitter channel + three virtual channels ───────────
{
    const o = {};
    const add = (id, type, name, common = {}) => (o[id] = { _id: id, type, common: { name, ...common }, native: {} });
    const s = (id, role, type, common = {}) =>
        add(id, 'state', id.split('.').pop(), { role, type, read: true, write: false, ...common });
    // HmIP-BSM as the CCU exposes it: 3 = actual (read-only), 4-6 = virtual receivers, 7 = metering
    const D0 = 'hm-rpc.1.000860C9A3A241';
    add(D0, 'device', 'FlurEG.Licht.Schalter');
    for (const n of [0, 3, 4, 5, 6, 7]) add(`${D0}.${n}`, 'channel', `FlurEG.Licht.Schalter:${n}`);
    s(`${D0}.0.UNREACH`, 'indicator.unreach', 'boolean');
    s(`${D0}.3.STATE`, 'state', 'boolean');
    for (const n of [4, 5, 6]) s(`${D0}.${n}.STATE`, 'switch', 'boolean', { write: true });
    s(`${D0}.7.POWER`, 'value.power', 'number', { unit: 'W' });
    s(`${D0}.7.ENERGY_COUNTER`, 'value.power.consumption', 'number', { unit: 'Wh' });
    const [dev] = D.detectDevices(o);
    eq(
        'HmIP-BSM: one switch, not three',
        dev.parts.map((p) => p.type),
        ['socket'],
    );
    eq(
        'first virtual channel, actual value and metering',
        Object.fromEntries(dev.parts[0].states.filter((x) => !x.indicator).map((x) => [x.name, x.id.slice(D0.length)])),
        {
            SET: '.4.STATE',
            ACTUAL: '.3.STATE',
            CHANNEL_5: '.5.STATE',
            CHANNEL_6: '.6.STATE',
            ELECTRIC_POWER: '.7.POWER',
            CONSUMPTION: '.7.ENERGY_COUNTER',
        },
    );
    // Two real relays in one device stay two (each with its own transmitter).
    const D1 = 'hm-rpc.1.00316080001127';
    add(D1, 'device', 'BadOG.Licht.Schalter');
    for (const n of [3, 4, 5, 6, 7, 8, 9, 10]) add(`${D1}.${n}`, 'channel', `c${n}`);
    s(`${D1}.3.STATE`, 'state', 'boolean');
    s(`${D1}.7.STATE`, 'state', 'boolean');
    for (const n of [4, 5, 6, 8, 9, 10]) s(`${D1}.${n}.STATE`, 'switch', 'boolean', { write: true });
    const two = D.detectDevices(o, { rootIds: [D1] })[0];
    eq(
        'two relays stay two',
        two.parts.map((p) => p.mainId.slice(D1.length)),
        ['.4.STATE', '.8.STATE'],
    );
}

// ── hm-rpc channel types (native.TYPE, deviceProfiles.ts) ─────────────────────
{
    const o = {};
    const add = (id, type, name, nativeType, common = {}) =>
        (o[id] = { _id: id, type, common: { name, ...common }, native: nativeType ? { TYPE: nativeType } : {} });
    const s = (id, role, type, common = {}) =>
        add(id, 'state', id.split('.').pop(), '', { role, type, read: true, write: false, ...common });
    // HmIP-FAL230-C6: valve outputs, writable STATE with role switch
    const F = 'hm-rpc.1.000595699CEE37';
    add(F, 'device', 'FußbodenheizungEG', 'HmIP-FAL230-C6');
    add(`${F}.0`, 'channel', 'FußbodenheizungEG:0', 'MAINTENANCE');
    s(`${F}.0.UNREACH`, 'indicator.unreach', 'boolean');
    s(`${F}.0.OPERATING_VOLTAGE`, 'value.voltage', 'number', { unit: 'V' });
    add(`${F}.1`, 'channel', 'FußbodenheizungEG:1', 'CLIMATECONTROL_FLOOR_PUMP_TRANSCEIVER');
    add(`${F}.2`, 'channel', 'FußbodenheizungEG.Schlafzimmer', 'CLIMATECONTROL_FLOOR_TRANSCEIVER');
    add(`${F}.3`, 'channel', 'FußbodenheizungEG.BadEG', 'CLIMATECONTROL_FLOOR_TRANSCEIVER');
    for (const n of [1, 2, 3]) {
        s(`${F}.${n}.STATE`, 'switch', 'boolean', { write: true });
        s(`${F}.${n}.FROST_PROTECTION`, 'indicator', 'boolean');
    }
    // CCU virtual keys: LEVEL per key
    const R = 'hm-rpc.0.BidCoS-RF';
    add(R, 'device', 'HM-RCV-50 BidCoS-RF', 'HM-RCV-50');
    for (const n of [1, 2]) {
        add(`${R}.${n}`, 'channel', `BidCoS-RF:${n}`, 'VIRTUAL_KEY');
        s(`${R}.${n}.LEVEL`, 'level', 'number', { write: true });
    }
    // window handle and water sensor: STATE with the bare role state
    const H = 'hm-rpc.1.0007DBE98D9753';
    add(H, 'device', 'Fenstergriff Bad', 'HmIP-SRH');
    add(`${H}.1`, 'channel', 'Fenstergriff Bad:1', 'ROTARY_HANDLE_TRANSCEIVER');
    s(`${H}.1.STATE`, 'state', 'number', { states: { 0: 'CLOSED', 1: 'TILTED', 2: 'OPEN' } });
    const W = 'hm-rpc.0.MEQ0123456';
    add(W, 'device', 'Wassermelder Keller', 'HM-Sec-WDS-2');
    add(`${W}.1`, 'channel', 'Wassermelder Keller:1', 'WATERDETECTIONSENSOR');
    s(`${W}.1.STATE`, 'state', 'number');
    // Without native.TYPE the roles decide, as before.
    const N = 'hm-rpc.1.NONATIVE';
    add(N, 'device', 'Ohne native', '');
    add(`${N}.2`, 'channel', 'Ohne native:2', '');
    s(`${N}.2.STATE`, 'switch', 'boolean', { write: true });
    // Classic dimmer HM-LC-Dim1T-DR: channel 1 DIMMER, 2 and 3 VIRTUAL_DIMMER with the same
    // states (all LEVEL writable, so the write-flag rule finds no transmitter). Once with
    // channel types, once without.
    const dimmer = (id, withTypes) => {
        add(id, 'device', 'FlurOG.Licht', withTypes ? 'HM-LC-Dim1T-DR' : '');
        add(`${id}.0`, 'channel', 'FlurOG.Licht:0', withTypes ? 'MAINTENANCE' : '');
        s(`${id}.0.UNREACH`, 'indicator.unreach', 'boolean');
        for (const n of [1, 2, 3]) {
            add(`${id}.${n}`, 'channel', `FlurOG.Licht:${n}`, withTypes ? (n === 1 ? 'DIMMER' : 'VIRTUAL_DIMMER') : '');
            s(`${id}.${n}.LEVEL`, 'level.dimmer', 'number', { write: true, unit: '%' });
            s(`${id}.${n}.LEVEL_REAL`, 'value.dimmer', 'number', { unit: '%' });
            s(`${id}.${n}.WORKING`, 'indicator.working', 'boolean');
        }
    };
    const DIM = 'hm-rpc.2.OEQ0331779';
    const DIM0 = 'hm-rpc.2.OEQNONATIVE';
    dimmer(DIM, true);
    dimmer(DIM0, false);
    // HmIP-PS whose transmitter STATE carries no write flag: the write-flag rule cannot tell
    // it from its copies, the channel types can.
    const PS = 'hm-rpc.1.0001D3C99C3C8A';
    add(PS, 'device', 'BadOG.Handtuchheizung', 'HMIP-PS');
    add(`${PS}.2`, 'channel', 'BadOG.Handtuchheizung:2', 'SWITCH_TRANSMITTER');
    o[`${PS}.2.STATE`] = {
        _id: `${PS}.2.STATE`,
        type: 'state',
        common: { name: 'STATE', role: 'switch', type: 'boolean', read: true },
        native: {},
    };
    for (const n of [3, 4, 5]) {
        add(`${PS}.${n}`, 'channel', `BadOG.Handtuchheizung:${n}`, 'SWITCH_VIRTUAL_RECEIVER');
        s(`${PS}.${n}.STATE`, 'switch', 'boolean', { write: true });
    }

    const devs = D.detectDevices(o, { includeUnmatched: true });
    const by = (id) => devs.find((d) => d.id === id);
    eq(
        'FAL230: valves, not sockets; no voltage part',
        by(F).parts.map((p) => p.type),
        ['valve', 'valve', 'valve'],
    );
    eq(
        'FAL230: channel names as labels, default name none',
        by(F).parts.map((p) => p.label ?? null),
        [null, 'Schlafzimmer', 'BadEG'],
    );
    eq('FAL230: the valve is its STATE', by(F).parts[1].mainId, `${F}.2.STATE`);
    eq('CCU virtual keys are no device', by(R), undefined);
    eq(
        'window handle',
        by(H).parts.map((p) => p.type),
        ['windowTilt'],
    );
    eq(
        'water sensor',
        by(W).parts.map((p) => p.type),
        ['floodAlarm'],
    );
    eq(
        'HM-LC-Dim1T: one dimmer, the virtual channels go',
        by(DIM).parts.map((p) => [p.type, p.mainId.slice(DIM.length)]),
        [['dimmer', '.1.LEVEL']],
    );
    eq(
        'HmIP-PS by channel types: one socket, the transmitter as actual value',
        by(PS).parts.map((p) => [
            p.type,
            p.mainId.slice(PS.length),
            p.states.find((x) => x.name === 'ACTUAL')?.id.slice(PS.length) ?? null,
        ]),
        [['socket', '.3.STATE', '.2.STATE']],
    );
    eq(
        'HM-LC-Dim1T without channel types: three, as before',
        by(DIM0).parts.map((p) => p.type),
        ['dimmer', 'dimmer', 'dimmer'],
    );
    eq(
        'without native.TYPE: roles as before',
        by(N).parts.map((p) => p.type),
        ['socket'],
    );
}

// ── model profiles (src-vis/data/deviceProfiles.json) ─────────────────────────
{
    const o = {};
    const add = (id, type, name, common = {}) => (o[id] = { _id: id, type, common: { name, ...common }, native: {} });
    const s = (id, role, type, common = {}) =>
        add(id, 'state', id.split('.').pop(), { role, type, read: true, write: false, ...common });
    // Shelly Gen3: the device temperature paired with the add-on's humidity
    const G = 'shelly.0.shelly1g3#e4b3233aedd4#1';
    add(G, 'device', 'Aussensteckdose');
    s(`${G}.Relay0.Switch`, 'switch', 'boolean', { write: true });
    s(`${G}.Relay0.temperatureC`, 'value.temperature', 'number', { unit: '°C' });
    s(`${G}.Ext.temperature100C`, 'value.temperature', 'number', { unit: '°C' });
    s(`${G}.Ext.humidity100`, 'value.humidity', 'number', { unit: '%' });
    // Shelly Gen1 relay with add-on slots 1 and 3
    const S = 'shelly.0.SHSW-1#98CDAC2DDB9B#1';
    add(S, 'device', 'Garten.Shelly.Aussensteckdose');
    s(`${S}.Relay0.Switch`, 'switch', 'boolean', { write: true });
    s(`${S}.ext.temperatureC1`, 'value.temperature', 'number', { unit: '°C' });
    s(`${S}.ext.temperatureC3`, 'value.temperature', 'number', { unit: '°C' });
    // Shelly H&T: the sensor is the device, nothing optional
    const H = 'shelly.0.SHHT-1#706CE5#1';
    add(H, 'device', 'Pool.Temperatursensor');
    s(`${H}.tmp.temperatureC`, 'value.temperature', 'number', { unit: '°C' });
    const devs = D.detectDevices(o);
    const by = (id) => devs.find((d) => d.id === id);
    const temp = by(G).parts.find((p) => p.type === 'temperature');
    eq(
        'Gen3: the add-on temperature pairs with the add-on humidity',
        temp.states.filter((x) => !x.indicator).map((x) => x.id.slice(G.length)),
        ['.Ext.temperature100C', '.Ext.humidity100'],
    );
    eq(
        'Gen3: add-on part optional and an add-on (live tick), relay not',
        by(G)
            .parts.map((p) => [p.type, !!p.optional, !!p.addon])
            .sort(),
        [
            ['socket', false, false],
            ['temperature', true, true],
        ],
    );
    eq(
        'Gen1: slot 1, not the last slot',
        by(S)
            .parts.find((p) => p.type === 'temperature')
            .mainId.slice(S.length),
        '.ext.temperatureC1',
    );
    eq(
        'Gen1: add-on slot optional',
        by(S)
            .parts.map((p) => [p.type, !!p.optional])
            .sort(),
        [
            ['socket', false],
            ['temperature', true],
        ],
    );
    eq(
        'H&T: own sensor not optional',
        by(H).parts.map((p) => [p.type, !!p.optional]),
        [['temperature', false]],
    );
}

// ── profile parts named outright (fullybrowser: every command is `switch`) ──────
console.log('\nprofile parts (fullybrowser)');
{
    const o = {};
    const add = (id, type, name, common = {}) => (o[id] = { _id: id, type, common: { name, ...common }, native: {} });
    const s = (id, role, type, common = {}) =>
        add(id, 'state', id.split('.').pop(), { role, type, read: true, write: true, ...common });
    const T = 'fullybrowser.0.TabletFlurEG';
    add(T, 'device', 'TabletFlurEG');
    add(`${T}.Commands`, 'channel', 'Commands');
    add(`${T}.Info`, 'channel', 'Info');
    for (const n of [
        'daydreamSwitch',
        'isInForeground',
        'lockedModeSwitch',
        'motionDetectionSwitch',
        'screenSwitch',
        'screensaverSwitch',
    ])
        s(`${T}.Commands.${n}`, 'switch', 'boolean');
    s(`${T}.Commands.rebootDevice`, 'button', 'boolean');
    s(`${T}.Commands.screenBrightness`, 'value', 'number');
    s(`${T}.Commands.setAudioVolume`, 'value', 'number');
    for (const n of ['screenOn', 'isInScreensaver', 'motionDetectorStarted', 'kioskLocked'])
        s(`${T}.Info.${n}`, 'value', 'boolean', { write: false });
    s(`${T}.Info.batteryLevel`, 'value', 'number', { write: false });
    s(`${T}.Info.screenBrightness`, 'value', 'number', { write: false });
    s(`${T}.Info.ramFreeMemory`, 'value', 'number', { write: false });
    s(`${T}.alive`, 'indicator.reachable', 'boolean', { write: false });
    const [dev] = D.detectDevices(o);
    eq(
        'parts in profile order, kinds instead of types',
        dev.parts.map((p) => [p.kind, p.type, p.mainId.slice(T.length + 1), !!p.optional]),
        [
            ['screen', 'socket', 'Commands.screenSwitch', false],
            ['brightness', 'slider', 'Commands.screenBrightness', false],
            ['volume', 'slider', 'Commands.setAudioVolume', true],
            ['screensaver', 'socket', 'Commands.screensaverSwitch', true],
            ['motionDetection', 'socket', 'Commands.motionDetectionSwitch', true],
            ['kioskLock', 'socket', 'Commands.lockedModeSwitch', true],
        ],
    );
    eq(
        'screen slots: battery and alive as indicators',
        dev.parts[0].states.map((x) => [x.name, x.id.slice(T.length + 1), x.indicator]),
        [
            ['SET', 'Commands.screenSwitch', false],
            ['ACTUAL', 'Info.screenOn', false],
            ['BATTERY', 'Info.batteryLevel', true],
            ['UNREACH', 'alive', true],
        ],
    );
    eq('brightness carries its 0-255 range', dev.parts[1].options, { min: 0, max: 255 });
    // A tablet without a screen switch: the part is not offered, the rest still is.
    delete o[`${T}.Commands.screenSwitch`];
    eq('missing main state: part left out', D.detectDevices(o)[0].parts[0].kind, 'brightness');
}

// ── add-on value check (addonConnected) ───────────────────────────────────────
console.log('\nadd-on value check');
{
    const now = 1_800_000_000_000;
    const tC = { _id: 'x.temperatureC1', type: 'state', common: { unit: '°C' } };
    const hum = { _id: 'x.humidity1', type: 'state', common: { unit: '%' } };
    const ok = (name, st, obj, want) => eq(name, P.addonConnected(st, obj, now), want);
    ok('no state', null, tC, false);
    ok('null value', { val: null, ts: now }, tC, false);
    ok('fresh 21.5 °C', { val: 21.5, ts: now - 60_000 }, tC, true);
    ok('numeric string', { val: '21.5', ts: now }, tC, true);
    ok('DS18B20 gone: -127 °C', { val: -127, ts: now }, tC, false);
    ok('stale for two days', { val: 21.5, ts: now - 2 * 86_400_000 }, tC, false);
    ok('humidity 140 %', { val: 140, ts: now }, hum, false);
    ok('humidity 55 %', { val: 55, ts: now }, hum, true);
    ok('boolean is no reading', { val: true, ts: now }, tC, false);
    ok('common.min/max win', { val: 5, ts: now }, { ...tC, common: { unit: '°C', min: 10, max: 40 } }, false);
}

// ── zigbee wireless button (#1098, Aqara WXKG11LM) and colour strip (ZB-RGBCW) ──
{
    const zb = (root, model) => {
        const o = {};
        o[root] = { _id: root, type: 'device', common: { name: model, type: model }, native: {} };
        const s = (name, role, type, common = {}) =>
            (o[`${root}.${name}`] = {
                _id: `${root}.${name}`,
                type: 'state',
                common: { name, role, type, read: true, write: false, ...common },
                native: {},
            });
        return [o, s];
    };
    {
        const [o, s] = zb('zigbee.0.00158d0002', 'WXKG11LM');
        const acts = ['single', 'double', 'triple', 'quadruple', 'hold', 'release'];
        s('action', 'state', 'string', { states: Object.fromEntries(acts.map((a) => [a, a])) });
        s('available', 'indicator.reachable', 'boolean');
        s('battery', 'value.battery', 'number', { unit: '%', min: 0, max: 100 });
        s('device_query', 'button', 'boolean', { read: false, write: true });
        s('device_temperature', 'value.temperature', 'number', { unit: '°C', min: 0 });
        for (const b of ['single', 'double', 'triple', 'quadruple', 'hold']) s(b, 'button', 'boolean');
        s('link_quality', 'value', 'number', { min: 0, max: 255 });
        s('msg_from_zigbee', 'state', 'string');
        s('power_outage_count', 'value', 'number', { min: 0 });
        s('send_payload', 'state', 'string', { write: true });
        s('voltage', 'level.voltage', 'number', { unit: 'mV', min: 0 });
        const [dev] = D.detectDevices(o);
        eq(
            'WXKG11LM: the last button press first, the chip temperature unticked, no battery voltage',
            dev.parts.map((p) => [p.type, p.kind ?? null, p.mainId.split('.').pop(), !!p.optional]),
            [
                ['enum', 'buttonAction', 'action', false],
                ['socket', 'buttonSingle', 'single', true],
                ['socket', 'buttonDouble', 'double', true],
                ['socket', 'buttonTriple', 'triple', true],
                ['socket', 'buttonQuadruple', 'quadruple', true],
                ['socket', 'buttonHold', 'hold', true],
                ['temperature', null, 'device_temperature', true],
            ],
        );
        eq('WXKG11LM: optional parts are no add-on sensors (no live tick)', dev.parts.filter((p) => p.addon).length, 0);
        eq(
            'WXKG11LM: battery and reachability go with the button',
            dev.parts[0].states.map((st) => [st.name, st.id.split('.').pop()]),
            [
                ['ACTUAL', 'action'],
                ['BATTERY', 'battery'],
                ['UNREACH', 'available'],
                ['BATTERY_VOLTAGE', 'voltage'],
            ],
        );
        const main = M.suggestWidgets(dev, o, 'separate').find((w) => w.datapoint.endsWith('.action'));
        eq(
            'WXKG11LM: read-only enum with the six actions',
            [main?.type, main?.options.showSelect, main?.options.entries?.length],
            ['enum', false, 6],
        );
        eq('WXKG11LM: action shows when it last changed', main?.options.showLastChange, true);
        eq('WXKG11LM: starts combined, the triggers are no relays', M.defaultInsertMode(dev, o), 'combined');
        const comb = M.suggestWidgets(dev, o);
        eq(
            'WXKG11LM combined: the button hosts, triggers stay unticked tiles, chip temperature in the header',
            comb.map((w) => [w.datapoint.split('.').pop(), w.type, w.placement, w.primary]),
            [
                ['action', 'enum', 'tile', true],
                ['battery', 'value', 'header', false],
                ['voltage', 'value', 'header', false],
                ['single', 'switch', 'tile', false],
                ['double', 'switch', 'tile', false],
                ['triple', 'switch', 'tile', false],
                ['quadruple', 'switch', 'tile', false],
                ['hold', 'switch', 'tile', false],
                ['device_temperature', 'value', 'header', false],
            ],
        );
        const dbl = comb.find((w) => w.datapoint.endsWith('.double'));
        eq(
            'WXKG11LM: trigger is a momentary button',
            [dbl.options.controlMode, dbl.options.momentary],
            ['button', true],
        );
        eq('WXKG11LM: a trigger can only be a tile', M.placementChoices(dbl, comb), ['tile']);
        const ins = M.buildDeviceInsert(dev, [comb[0], dbl], { titleFor: (w) => w.labelKey });
        const child = Object.values(ins.groupDefs)
            .flat()
            .find((w) => w.datapoint?.endsWith('.double'));
        eq(
            'WXKG11LM: the button reads its part name',
            [child?.options.onText, child?.options.offText],
            ['buttonDouble', 'buttonDouble'],
        );
    }
    {
        const [o, s] = zb('zigbee.0.0x84fd27', 'ZB-RGBCW');
        o['zigbee.0.0x84fd27.color_rgb'] = {
            _id: 'zigbee.0.0x84fd27.color_rgb',
            type: 'channel',
            common: { name: 'color_rgb' },
            native: {},
        };
        o['zigbee.0.0x84fd27.color_xy'] = {
            _id: 'zigbee.0.0x84fd27.color_xy',
            type: 'channel',
            common: { name: 'color_xy' },
            native: {},
        };
        const rw = { write: true };
        s('available', 'indicator.reachable', 'boolean');
        s('brightness', 'level.dimmer', 'number', { ...rw, min: 0, max: 100 });
        s('brightness_move', 'level', 'number', { read: false, write: true, min: -50, max: 50 });
        s('color', 'state', 'string', rw);
        s('color_rgb.b', 'level.color.blue', 'number', { ...rw, min: 0, max: 255 });
        s('color_rgb.g', 'level.color.green', 'number', { ...rw, min: 0, max: 255 });
        s('color_rgb.r', 'level.color.red', 'number', { ...rw, min: 0, max: 255 });
        s('color_xy.x', 'level.color', 'number', { ...rw, min: 0, max: 1 });
        s('color_xy.y', 'level.color', 'number', { ...rw, min: 0, max: 1 });
        s('colortemp', 'level.color.temperature', 'number', rw);
        s('colortemp_move', 'level', 'number', { read: false, write: true, min: -50, max: 50 });
        s('device_query', 'button', 'boolean', { read: false, write: true });
        s('hex_color', 'level.color.rgb', 'string', rw);
        s('link_quality', 'value', 'number', { min: 0, max: 255 });
        s('msg_from_zigbee', 'state', 'string');
        s('send_payload', 'state', 'string', rw);
        s('state', 'switch.light', 'boolean', rw);
        s('transition_time', 'state', 'number', { read: false, write: true, unit: 'sec' });
        const [dev] = D.detectDevices(o);
        eq(
            'ZB-RGBCW: one colour light; no slider for color_xy.y or colortemp_move, no second light on hex_color',
            dev.parts.map((p) => [p.type, p.mainId.split('.').slice(3).join('.')]),
            [['rgb', 'color_rgb.r']],
        );
    }
    {
        // Zigbee group of two RGBCW strips: color_rgb with state/brightness/colortemp, plus
        // color_hs.hue/saturation — one lamp, one light widget.
        const [o, s] = zb('zigbee.0.group_1', 'group');
        for (const c of ['color_rgb', 'color_hs'])
            o[`zigbee.0.group_1.${c}`] = {
                _id: `zigbee.0.group_1.${c}`,
                type: 'channel',
                common: { name: c },
                native: {},
            };
        const rw = { write: true };
        s('brightness', 'level.dimmer', 'number', { ...rw, min: 0, max: 100 });
        s('brightness_move', 'level', 'number', { read: false, write: true, min: -50, max: 50 });
        s('color', 'level.color', 'string', rw);
        s('color_hs.hue', 'level.color.hue', 'number', { ...rw, min: 0, max: 360 });
        s('color_hs.saturation', 'level.color.saturation', 'number', { ...rw, min: 0, max: 100 });
        s('color_rgb.b', 'level.color.blue', 'number', { ...rw, min: 0, max: 255 });
        s('color_rgb.g', 'level.color.green', 'number', { ...rw, min: 0, max: 255 });
        s('color_rgb.r', 'level.color.red', 'number', { ...rw, min: 0, max: 255 });
        s('colortemp', 'level.color.temperature', 'number', rw);
        s('hex_color', 'level.color.rgb', 'string', rw);
        s('hue_move', 'level', 'number', { read: false, write: true, min: -50, max: 50 });
        s('state', 'switch', 'boolean', rw);
        const [dev] = D.detectDevices(o);
        eq(
            'zigbee group: one colour light, no second one on color_hs',
            dev.parts.filter((p) => p.type !== 'setting').map((p) => [p.type, p.mainId.split('.').slice(3).join('.')]),
            [['rgb', 'color_rgb.r']],
        );
    }
    {
        // A write-only level is a command elsewhere too, no slider.
        const [o, s] = zb('zigbee.0.0xabc', 'X');
        s('state', 'switch', 'boolean', { write: true });
        s('step', 'level', 'number', { read: false, write: true, min: -50, max: 50 });
        const [dev] = D.detectDevices(o);
        eq(
            'write-only level is no slider',
            dev.parts.map((p) => p.type),
            ['socket'],
        );
    }
    {
        // A mains voltage on its own is named a voltage, not electricity.
        const o = {
            'mqtt.0.meter': { _id: 'mqtt.0.meter', type: 'channel', common: { name: 'meter' }, native: {} },
            'mqtt.0.meter.voltage': {
                _id: 'mqtt.0.meter.voltage',
                type: 'state',
                common: { name: 'v', role: 'value.voltage', type: 'number', unit: 'V', read: true, write: false },
                native: {},
            },
        };
        const [dev] = D.detectDevices(o);
        eq(
            'voltage alone: kind voltage',
            dev?.parts.map((p) => [p.type, p.kind ?? null]),
            [['electricity', 'voltage']],
        );
    }
}

// ── #1098: HmIP-SLO light sensor, ZG-204ZM presence sensor, HM-CC-VG-1 thermostat group ──
{
    const tree = (root, rootCommon = {}, rootNative = {}) => {
        const o = { [root]: { _id: root, type: 'device', common: { name: 'dev', ...rootCommon }, native: rootNative } };
        const ch = (n, type) =>
            (o[`${root}.${n}`] = {
                _id: `${root}.${n}`,
                type: 'channel',
                common: { name: `c${n}` },
                native: { TYPE: type },
            });
        const s = (name, role, type, common = {}) =>
            (o[`${root}.${name}`] = {
                _id: `${root}.${name}`,
                type: 'state',
                common: { name, ...(role ? { role } : {}), type, read: true, write: false, ...common },
                native: {},
            });
        return { o, ch, s };
    };
    {
        const { o, ch, s } = tree('hm-rpc.1.0012ABC', {}, { TYPE: 'HmIP-SLO' });
        ch(0, 'MAINTENANCE');
        ch(1, 'BRIGHTNESS_TRANSMITTER');
        ch(2, 'COND_SWITCH_TRANSMITTER');
        s('0.LOW_BAT', 'indicator.lowbat', 'boolean');
        s('0.UNREACH', 'indicator.unreach', 'boolean');
        s('0.OPERATING_VOLTAGE', 'value.voltage', 'number', { unit: 'V' });
        for (const n of ['AVERAGE', 'CURRENT', 'HIGHEST', 'LOWEST']) {
            s(`1.${n}_ILLUMINATION`, '', 'number', { unit: 'Lux', min: 0, max: 163830 });
            s(`1.${n}_ILLUMINATION_STATUS`, '', 'number', { min: 0, max: 2 });
        }
        const [dev] = D.detectDevices(o);
        eq(
            'HmIP-SLO: the current illuminance, with battery and reachability',
            dev?.parts.map((p) => [p.type, p.states.map((x) => `${x.name}=${x.id.split('.').slice(3).join('.')}`)]),
            [
                ['illuminance', ['ACTUAL=1.CURRENT_ILLUMINATION', 'LOWBAT=0.LOW_BAT', 'UNREACH=0.UNREACH']],
                ['illuminance', ['ACTUAL=1.AVERAGE_ILLUMINATION']],
                ['illuminance', ['ACTUAL=1.HIGHEST_ILLUMINATION']],
                ['illuminance', ['ACTUAL=1.LOWEST_ILLUMINATION']],
                ['electricity', ['VOLTAGE=0.OPERATING_VOLTAGE']],
            ],
        );
        eq(
            'HmIP-SLO: only the current illuminance ticked; extras offered',
            dev.parts.map((p) => [p.kind ?? null, !!p.optional]),
            [
                [null, false],
                ['illuminanceAverage', true],
                ['illuminanceHighest', true],
                ['illuminanceLowest', true],
                ['batteryVoltage', true],
            ],
        );
        const sug = M.suggestWidgets(dev, o);
        eq(
            'HmIP-SLO combined: current illuminance hosts, the rest in its header, unticked',
            sug.map((w) => [w.datapoint.split('.').slice(3).join('.'), w.type, w.placement, w.primary]),
            [
                ['1.CURRENT_ILLUMINATION', 'value', 'tile', true],
                ['1.AVERAGE_ILLUMINATION', 'value', 'header', false],
                ['1.HIGHEST_ILLUMINATION', 'value', 'header', false],
                ['1.LOWEST_ILLUMINATION', 'value', 'header', false],
                ['0.OPERATING_VOLTAGE', 'value', 'header', false],
            ],
        );
    }
    {
        const { o, s } = tree('zigbee.0.a4c1380', { type: 'ZG-204ZM' });
        s('available', 'indicator.reachable', 'boolean');
        s('battery', 'value.battery', 'number', { unit: '%', min: 0, max: 100 });
        s('device_query', 'button', 'boolean', { read: false, write: true });
        s('fading_time', 'level', 'number', { write: true, unit: 's', min: 0, max: 28800 });
        s('illuminance_raw', 'value.brightness', 'number', { unit: 'lx' });
        s('indicator', 'state', 'boolean', { write: true });
        s('link_quality', 'value', 'number', { min: 0, max: 255 });
        s('motion_detection_mode', 'state', 'string', {
            write: true,
            states: { only_pir: 'only_pir', pir_and_radar: 'pir_and_radar', only_radar: 'only_radar' },
        });
        s('motion_detection_sensitivity', 'level', 'number', { write: true, unit: 'x', min: 0, max: 10 });
        s('motion_state', 'state', 'string', {
            states: { none: 'none', large: 'large', small: 'small', static: 'static' },
        });
        s('msg_from_zigbee', 'state', 'string');
        s('presence', 'state', 'boolean');
        s('send_payload', 'state', 'string', { write: true });
        s('static_detection_distance', 'level', 'number', { write: true, unit: 'm', min: 0, max: 6 });
        s('static_detection_sensitivity', 'level', 'number', { write: true, unit: 'x', min: 0, max: 10 });
        const [dev] = D.detectDevices(o);
        eq(
            'ZG-204ZM: presence first, motion type unticked, illuminance; tuning only as settings',
            dev.parts.map((p) => [p.type, p.kind ?? null, p.mainId.split('.').pop(), !!p.optional]),
            [
                ['motion', 'presence', 'presence', false],
                ['enum', 'motionState', 'motion_state', true],
                ['illuminance', null, 'illuminance_raw', false],
                ['setting', null, 'fading_time', true],
                ['setting', null, 'motion_detection_mode', true],
                ['setting', null, 'motion_detection_sensitivity', true],
                ['setting', null, 'static_detection_distance', true],
                ['setting', null, 'static_detection_sensitivity', true],
            ],
        );
        const main = M.suggestWidgets(dev, o, 'combined').find((w) => w.datapoint.endsWith('.presence'));
        eq(
            'ZG-204ZM: presence as a motion sensor tile',
            [main?.type, main?.options.sensorType],
            ['binarysensor', 'motion'],
        );
    }
    {
        const { o, ch, s } = tree('hm-rpc.0.INT0000001', {}, { TYPE: 'HM-CC-VG-1' });
        ch(0, 'MAINTENANCE');
        ch(1, 'CLIMATECONTROL_RT_TRANSCEIVER');
        ch(2, 'SHUTTER_CONTACT');
        s('0.LOWBAT', 'indicator.lowbat', 'boolean');
        s('0.UNREACH', 'indicator.unreach', 'boolean');
        s('1.ACTUAL_HUMIDITY', '', 'number', { unit: '%', min: 0, max: 99 });
        s('1.ACTUAL_TEMPERATURE', 'value.temperature', 'number', { unit: '°C', min: -10, max: 50 });
        s('1.BOOST_MODE', 'switch.mode.boost', 'boolean', { read: false, write: true });
        s('1.CONTROL_MODE', 'indicator', 'number', { min: 0, max: 3 });
        s('1.MANU_MODE', 'level.temperature', 'number', { read: false, write: true, unit: '°C' });
        s('1.SET_TEMPERATURE', 'level.temperature', 'number', { write: true, unit: '°C', min: 4.5, max: 30 });
        s('2.STATE', 'sensor.window', 'boolean');
        const [dev] = D.detectDevices(o);
        const th = dev.parts.find((p) => p.type === 'thermostat');
        eq(
            'HM-CC-VG-1: room temperature and humidity stay with the thermostat despite other ranges',
            ['ACTUAL', 'HUMIDITY'].map((n) =>
                th?.states
                    .find((x) => x.name === n)
                    ?.id.split('.')
                    .slice(3)
                    .join('.'),
            ),
            ['1.ACTUAL_TEMPERATURE', '1.ACTUAL_HUMIDITY'],
        );
    }
}

// ── #1098: Shelly 3EM — consumption, not the energy fed back; relay optional; phases ──
{
    const R = 'shelly.0.SHEM-3#C45BBE6A1234#1';
    const o = { [R]: { _id: R, type: 'device', common: { name: '3EM' }, native: {} } };
    const s = (name, role, type, common = {}) =>
        (o[`${R}.${name}`] = {
            _id: `${R}.${name}`,
            type: 'state',
            common: { name, role, type, read: true, write: false, ...common },
            native: {},
        });
    s('online', 'indicator.reachable', 'boolean');
    s('Relay0.Switch', 'switch', 'boolean', { write: true });
    s('Relay0.AutoTimerOff', 'level.timer', 'number', { write: true, unit: 's' });
    s('Relay0.AutoTimerOn', 'level.timer', 'number', { write: true, unit: 's' });
    for (const e of [0, 1, 2]) {
        o[`${R}.Emeter${e}`] = { _id: `${R}.Emeter${e}`, type: 'channel', common: { name: `Phase ${e}` }, native: {} };
        s(`Emeter${e}.Current`, 'value.current', 'number', { unit: 'A' });
        s(`Emeter${e}.Power`, 'value.power', 'number', { unit: 'W' });
        s(`Emeter${e}.PowerFactor`, 'value', 'number');
        s(`Emeter${e}.Total`, 'value.energy.consumed', 'number', { unit: 'Wh' });
        s(`Emeter${e}.Total_Returned`, 'value.energy.consumed', 'number', { unit: 'Wh' });
        s(`Emeter${e}.Voltage`, 'value.voltage', 'number', { unit: 'V' });
    }
    s('Total.ConsumedPower', 'value.energy.consumed', 'number', { unit: 'Wh' });
    s('Total.Current', 'value.current', 'number', { unit: 'A' });
    s('Total.InstantPower', 'value.power', 'number', { unit: 'W' });
    s('Total.Total_Returned', 'value.energy.consumed', 'number', { unit: 'Wh' });
    s('Total.Voltage', 'value.voltage', 'number', { unit: 'V' });
    s('Total.VoltageMean', 'value.voltage', 'number', { unit: 'V' });
    const [dev] = D.detectDevices(o);
    const rel = (id) => id.slice(R.length + 1);
    const list = M.suggestWidgets(dev, o, 'separate');
    eq(
        'SHEM-3: ticked = total power and consumption',
        list.filter((x) => x.primary).map((x) => [x.labelKey, rel(x.datapoint)]),
        [
            ['activePower', 'Total.InstantPower'],
            ['slot.CONSUMPTION', 'Total.ConsumedPower'],
        ],
    );
    eq(
        'SHEM-3: no Total_Returned except the optional feed-in',
        list.filter((x) => /_Returned$/.test(x.datapoint)).map((x) => [x.labelKey, !!x.optional]),
        [['feedIn', true]],
    );
    eq(
        'SHEM-3: phases offered with power and current, not ticked',
        list
            .filter((x) => /^phase/.test(x.labelKey))
            .map((x) => [x.labelKey, x.labelVars?.phase, rel(x.datapoint), x.primary]),
        [
            ['phasePower', 1, 'Emeter0.Power', false],
            ['phasePower', 2, 'Emeter1.Power', false],
            ['phasePower', 3, 'Emeter2.Power', false],
            ['phaseCurrent', 1, 'Emeter0.Current', false],
            ['phaseCurrent', 2, 'Emeter1.Current', false],
            ['phaseCurrent', 3, 'Emeter2.Current', false],
            ['phaseVoltage', 1, 'Emeter0.Voltage', false],
            ['phaseVoltage', 2, 'Emeter1.Voltage', false],
            ['phaseVoltage', 3, 'Emeter2.Voltage', false],
        ],
    );
    eq(
        'SHEM-3: every phase voltage once, no plain voltage part',
        dev.parts.filter((p) => /Voltage/.test(p.mainId)).map((p) => [p.kind, rel(p.mainId)]),
        [
            ['phaseVoltage', 'Emeter0.Voltage'],
            ['phaseVoltage', 'Emeter1.Voltage'],
            ['phaseVoltage', 'Emeter2.Voltage'],
        ],
    );
    eq(
        'SHEM-3: the relay keeps no voltage of the meter',
        dev.parts.find((p) => p.type === 'socket')?.states.map((x) => x.name),
        ['SET'],
    );
    {
        // Host unticked, everything else on its header: one tile with the header, not loose tiles.
        const comb = M.suggestWidgets(dev, o, 'combined').map((x) => ({
            ...x,
            placement: x.placement === 'tile' ? 'header' : x.placement,
        }));
        const vals = comb.filter((x) => x.type === 'value').slice(0, 5);
        eq('header only: one widget', M.insertShape(vals), 'single');
        const built = M.buildDeviceInsert(dev, vals, { titleFor: (x) => x.labelKey });
        eq(
            'header only: first value is the tile, the rest its header',
            [built.widget.datapoint && rel(built.widget.datapoint), built.widget.options.headerItems?.length],
            ['Total.InstantPower', 4],
        );
        const tiles = M.suggestWidgets(dev, o, 'separate')
            .filter((x) => x.type === 'value')
            .slice(0, 9);
        const group = M.buildDeviceInsert(dev, tiles, { titleFor: (x) => x.labelKey });
        const pos = Object.values(group.groupDefs)[0].map((w) => [w.gridPos.x, w.gridPos.y]);
        eq('nine tiles: four per row, three rows', [...new Set(pos.map(([, y]) => y))].length, 3);
        eq('nine tiles: rows start at x 0', pos.filter(([x]) => x === 0).length, 3);
    }
    eq(
        'SHEM-3: relay and its timers offered, not ticked',
        list.filter((x) => /Relay0/.test(x.datapoint)).map((x) => [rel(x.datapoint), x.primary]),
        [
            ['Relay0.Switch', false],
            ['Relay0.AutoTimerOff', false],
            ['Relay0.AutoTimerOn', false],
        ],
    );
}
{
    // Any metering part showing the power is "Leistung", not "Energie"
    const R = 'zigbee.0.plug';
    const o = { [R]: { _id: R, type: 'device', common: { name: 'Plug', type: 'X' }, native: {} } };
    const s = (name, role, type, common = {}) =>
        (o[`${R}.${name}`] = {
            _id: `${R}.${name}`,
            type: 'state',
            common: { name, role, type, read: true, write: false, ...common },
            native: {},
        });
    s('load_power', 'value.power', 'number', { unit: 'W' });
    s('voltage', 'value.voltage', 'number', { unit: 'V' });
    const [dev] = D.detectDevices(o);
    eq('power meter part is named activePower', dev?.parts.find((p) => p.type === 'electricity')?.kind, 'activePower');
}

// ── readings offered unticked: plug metering, battery level and voltage, further channels ──
// Reported in #1098 with these objects: HmIP-PSM-2, HM-ES-PMSw1-Pl, HmIP-BSM, zigbee RH3040,
// WSD500A and MCCGQ11LM.
{
    const mk = (root, model, zigbee) => {
        const o = {
            [root]: {
                _id: root,
                type: 'device',
                common: { name: 'Gerät', ...(zigbee ? { type: model } : {}) },
                native: zigbee ? {} : { TYPE: model },
            },
        };
        const ch = (n, type) =>
            (o[`${root}.${n}`] = {
                _id: `${root}.${n}`,
                type: 'channel',
                common: { name: `Gerät:${n}` },
                native: { TYPE: type },
            });
        const s = (name, role, type, common = {}) =>
            (o[`${root}.${name}`] = {
                _id: `${root}.${name}`,
                type: 'state',
                common: { name, role, type, read: true, write: false, ...common },
                native: {},
            });
        return [o, ch, s];
    };
    const rows = (o, mode = 'combined') => {
        const [dev] = D.detectDevices(o);
        return M.suggestWidgets(dev, o, mode).map((w) => [
            w.datapoint.slice(dev.id.length + 1),
            w.labelKey,
            w.placement,
            w.primary,
        ]);
    };
    const w = { write: true };
    const meter = (s, n) => {
        s(`${n}.CURRENT`, 'value.current', 'number', { unit: 'mA', min: 0, max: 65535 });
        s(`${n}.ENERGY_COUNTER`, 'value.power.consumption', 'number', { unit: 'Wh', min: 0, max: 838859.1 });
        s(`${n}.FREQUENCY`, 'value.frequency', 'number', { unit: 'Hz', min: 29.52, max: 70.47 });
        s(`${n}.POWER`, 'value.power', 'number', { unit: 'W', min: 0, max: 163830 });
        s(`${n}.VOLTAGE`, 'value.voltage', 'number', { unit: 'V', min: 0, max: 409.5 });
    };
    // HmIP switch actuator: keys, transmitter channel, three virtual channels, metering, week program.
    const hmip = (model, keys, light) => {
        const root = 'hm-rpc.1.0001A2B3C4D5E6';
        const [o, ch, s] = mk(root, model);
        ch(0, 'MAINTENANCE');
        s('0.ACTUAL_TEMPERATURE', 'value.temperature', 'number', { unit: '°C' });
        s('0.OPERATING_VOLTAGE', 'value.voltage', 'number', { unit: 'V', min: 0, max: 25.2 });
        s('0.UNREACH', 'indicator.unreach', 'boolean');
        for (let k = 1; k <= keys; k++) {
            ch(k, 'KEY_TRANSCEIVER');
            s(`${k}.PRESS_SHORT`, 'button', 'boolean', { read: false, write: true });
        }
        const tx = keys + 1;
        ch(tx, 'SWITCH_TRANSMITTER');
        s(`${tx}.STATE`, 'state', 'boolean');
        for (let k = tx + 1; k <= tx + 3; k++) {
            ch(k, 'SWITCH_VIRTUAL_RECEIVER');
            s(`${k}.STATE`, 'switch', 'boolean', w);
            s(`${k}.ON_TIME`, 'timer.off', 'number', { read: false, write: true, unit: 's' });
        }
        ch(tx + 4, 'ENERGIE_METER_TRANSMITTER');
        meter(s, tx + 4);
        ch(tx + 6, 'SWITCH_WEEK_PROFILE');
        if (light) {
            o['enum.functions.light'] = {
                _id: 'enum.functions.light',
                type: 'enum',
                common: { name: 'Licht', members: [`${root}.${tx + 1}`] },
            };
        }
        return o;
    };
    const relay = (label, sw, c1, c2, m) => [
        [`${sw}.STATE`, label, 'tile', true],
        [`${m}.POWER`, 'slot.ELECTRIC_POWER', 'header', true],
        [`${m}.ENERGY_COUNTER`, 'slot.CONSUMPTION', 'header', true],
        [`${m}.CURRENT`, 'slot.CURRENT', 'header', false],
        [`${m}.VOLTAGE`, 'slot.VOLTAGE', 'header', false],
        [`${m}.FREQUENCY`, 'slot.FREQUENCY', 'header', false],
        [`${c1}.STATE`, 'slot.CHANNEL', 'status', false],
        [`${c2}.STATE`, 'slot.CHANNEL', 'status', false],
    ];
    const psm = hmip('HmIP-PSM-2', 1);
    eq('HmIP-PSM-2: current, voltage, frequency and channels 4/5 offered', rows(psm), relay('socket', 3, 4, 5, 6));
    const bsm = hmip('HmIP-BSM', 2, true);
    eq('HmIP-BSM: the same on a light', rows(bsm), relay('light', 4, 5, 6, 7));
    const [pdev] = D.detectDevices(psm);
    const plist = M.suggestWidgets(pdev, psm);
    eq('HmIP-PSM-2: still one tile by default', M.defaultInsertMode(pdev, psm), 'combined');
    eq(
        'HmIP-PSM-2: channel number for the label',
        plist.filter((x) => x.labelKey === 'slot.CHANNEL').map((x) => x.labelVars),
        [{ channel: '4' }, { channel: '5' }],
    );
    const built = M.buildDeviceInsert(pdev, plist, { titleFor: (x) => x.labelKey }).widget;
    eq(
        'HmIP-PSM-2 all ticked: readings in the header, channels toggle from the status row',
        [
            built.options.headerItems.map((h) => [h.dp.split('.').pop(), h.unit, h.icon]),
            built.options.statusItems.map((i) => [i.dp.split('.').slice(-2).join('.'), i.action]),
        ],
        [
            [
                ['POWER', 'W', 'Zap'],
                ['ENERGY_COUNTER', 'Wh', 'Gauge'],
                ['CURRENT', 'mA', 'Zap'],
                ['VOLTAGE', 'V', 'Zap'],
                ['FREQUENCY', 'Hz', 'Activity'],
            ],
            [
                ['4.STATE', 'toggle'],
                ['5.STATE', 'toggle'],
            ],
        ],
    );
    eq(
        'HmIP-PSM-2: nothing more ticked than before',
        plist.filter((x) => x.primary).map((x) => x.labelKey),
        ['socket', 'slot.ELECTRIC_POWER', 'slot.CONSUMPTION'],
    );
    {
        const [o, ch, s] = mk('hm-rpc.0.MEQ0123456', 'HM-ES-PMSw1-Pl');
        ch(0, 'MAINTENANCE');
        s('0.UNREACH', 'indicator.unreach', 'boolean');
        s('0.RSSI_PEER', 'value.rssi', 'number', { unit: 'dBm' });
        ch(1, 'SWITCH');
        s('1.STATE', 'switch', 'boolean', w);
        s('1.WORKING', 'indicator.working', 'boolean');
        ch(2, 'POWERMETER');
        meter(s, 2);
        ch(3, 'CONDITION_POWER');
        s('3.DECISION_VALUE', undefined, 'number', { min: 0, max: 255 });
        eq('HM-ES-PMSw1-Pl: current, voltage and frequency offered', rows(o), [
            ['1.STATE', 'socket', 'tile', true],
            ['2.POWER', 'slot.ELECTRIC_POWER', 'header', true],
            ['2.ENERGY_COUNTER', 'slot.CONSUMPTION', 'header', true],
            ['2.CURRENT', 'slot.CURRENT', 'header', false],
            ['2.VOLTAGE', 'slot.VOLTAGE', 'header', false],
            ['2.FREQUENCY', 'slot.FREQUENCY', 'header', false],
        ]);
    }
    const zigbee = (model) => {
        const [o, , s] = mk('zigbee.0.00158d0003', model, true);
        s('available', 'indicator.reachable', 'boolean');
        s('battery', 'value.battery', 'number', { unit: '%', min: 0, max: 100 });
        s('link_quality', 'value', 'number', { min: 0, max: 255 });
        s('msg_from_zigbee', 'state', 'string');
        s('send_payload', 'state', 'string', w);
        return [o, s];
    };
    {
        const [o, s] = zigbee('RH3040');
        s('battery_low', 'indicator.lowbat', 'boolean');
        s('occupancy', 'sensor.motion', 'boolean');
        s('tampered', 'indicator', 'boolean');
        eq('RH3040: battery level offered', rows(o), [
            ['occupancy', 'motion', 'tile', true],
            ['battery', 'slot.BATTERY', 'header', false],
        ]);
    }
    const mV = { unit: 'mV', min: 0 };
    {
        const [o, s] = zigbee('WSD500A');
        s('humidity', 'value.humidity', 'number', { unit: '%', min: 0, max: 100 });
        s('temperature', 'value.temperature', 'number', { unit: '°C' });
        s('voltage', 'level.voltage', 'number', mV);
        eq('WSD500A: battery level and voltage offered', rows(o), [
            ['temperature', 'temperature', 'tile', true],
            ['battery', 'slot.BATTERY', 'header', false],
            ['voltage', 'slot.BATTERY_VOLTAGE', 'header', false],
        ]);
    }
    {
        const [o, s] = zigbee('MCCGQ11LM');
        s('contact', 'sensor', 'boolean');
        s('device_temperature', 'value.temperature', 'number', { unit: '°C', min: 0 });
        s('opened', 'sensor.contact', 'boolean');
        s('power_outage_count', 'value', 'number', { min: 0 });
        s('trigger_count', 'value', 'number', { min: 0 });
        s('voltage', 'level.voltage', 'number', mV);
        // The battery belongs to the contact and the chip temperature: offered once.
        eq('MCCGQ11LM: battery level and voltage offered once', rows(o), [
            ['opened', 'contact', 'tile', true],
            ['battery', 'slot.BATTERY', 'header', false],
            ['voltage', 'slot.BATTERY_VOLTAGE', 'header', false],
            ['device_temperature', 'temperature', 'header', false],
        ]);
        o['zigbee.0.00158d0003.battery'].common.custom = { 'history.0': { enabled: true } };
        const [dev] = D.detectDevices(o);
        eq(
            'MCCGQ11LM: a recorded battery level is no history of the contact',
            M.suggestWidgets(dev, o)[0].historyDp,
            undefined,
        );
    }
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
