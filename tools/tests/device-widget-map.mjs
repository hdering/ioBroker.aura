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
const R = await load('src-vis/utils/deviceReport.ts', 'device-report');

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

const check = (name, ok, detail) => eq(name + (ok || detail === undefined ? '' : ' — ' + detail), !!ok, true);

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
eq(
    'Aqara pressure folded in, no tile of its own; the battery level is offered',
    sugg('zigbee.0.00158d0001').map((s) => s.labelKey),
    ['temperature', 'slot.BATTERY'],
);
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

console.log('history chart below the tile (#1098)');
{
    const PLUG = 'shelly.0.shellyplug-s#A1';
    const POWER = `${PLUG}.Relay0.Power`;
    eq(
        'nothing logged: no history offered',
        sugg(PLUG).some((s) => s.historyDp),
        false,
    );
    const logged = structuredClone(objects);
    logged[POWER].common.custom = { 'history.0': { enabled: true } };
    const ls = M.suggestWidgets(devices[PLUG], logged);
    const host = ls.find((s) => s.placement === 'tile');
    eq(
        'plug: the logged power is offered as history of the switch tile',
        [host.type, host.historyDp],
        ['switch', POWER],
    );
    eq('history stays off until chosen', host.history, undefined);
    const on = M.applyHistory(ls, (s) => s.key === host.key);
    const built = M.buildDeviceInsert(devices[PLUG], on);
    const w = built.widget;
    const cells = w.options.customGrid?.cells ?? [];
    const chart = cells.find((c) => c.type === 'widget');
    eq(
        'inserted: custom layout with an own chart of the power',
        [w.layout, chart?.chartSource, chart?.chartDp],
        ['custom', 'own', POWER],
    );
    eq('the chart spans the full width in the last row', chart?.colSpan ?? 1, w.options.customGrid.cols);
    eq('rows above keep their height, the chart takes the rest', w.options.customGrid.rowSizes.at(-1), '1fr');
    check('the tile grows for the chart', w.gridPos.h > M.buildDeviceInsert(devices[PLUG], ls).widget.gridPos.h);
    check(
        'header value stays in the frame header',
        Array.isArray(w.options.headerItems) && w.options.headerItems.length === 1,
    );
    const res = validateWidget(w, schema, {});
    eq(
        'history insert passes the MCP validator',
        [...res.errors, ...res.warnings.filter((x) => /liest die Option|unbekannt|unknown/i.test(x))],
        [],
    );
    const loggedT = structuredClone(objects);
    loggedT[`${WTH}.1.ACTUAL_TEMPERATURE`].common.custom = { 'influxdb.0': { enabled: true } };
    const th = M.suggestWidgets(devices[WTH], loggedT)[0];
    eq('thermostat: the actual temperature is its history', tail(th.historyDp), 'ACTUAL_TEMPERATURE');
    const thW = M.buildDeviceInsert(
        devices[WTH],
        M.applyHistory(M.suggestWidgets(devices[WTH], loggedT), () => true),
    ).widget;
    eq(
        'thermostat inserted with its custom layout and the chart',
        [thW.type, thW.layout, thW.options.customGrid.cells.some((c) => c.chartSource === 'own')],
        ['thermostat', 'custom', true],
    );
    const disabled = structuredClone(objects);
    disabled[POWER].common.custom = { 'history.0': { enabled: false } };
    eq(
        'a disabled history entry does not count',
        M.suggestWidgets(devices[PLUG], disabled).some((s) => s.historyDp),
        false,
    );
}

console.log('chart cell helpers (#1098)');
{
    const C = await load('src-vis/utils/embedCell.ts', 'embed-cell');
    const host = { datapoint: 'a.temp', title: 'Bad', options: { unit: '°C' } };
    eq('source defaults to the mirror', C.chartSourceOf({ type: 'widget' }), 'widget');
    eq(
        'own chart: main datapoint unless chartDp',
        [C.ownChartDp({ type: 'widget' }, host), C.ownChartDp({ type: 'widget', chartDp: 'b' }, host)],
        ['a.temp', 'b'],
    );
    eq('settings defaults', C.ownChartSettings({ type: 'widget', chartRange: 'nope' }), {
        range: '24h',
        style: 'area',
        color: undefined,
        yAxis: false,
        xAxis: false,
        grid: false,
    });
    const w = C.chartWidgetFromCell(
        {
            type: 'widget',
            chartSource: 'own',
            chartRange: '7d',
            chartStyle: 'line',
            chartGrid: true,
            chartColor: 'red',
        },
        host,
        'w-x',
    );
    eq(
        'advanced: a chart widget with the same settings',
        [
            w.type,
            w.datapoint,
            w.layout,
            w.options.historyRange,
            w.options.showGridLines,
            w.options.lineColor,
            w.options.unit,
        ],
        ['chart', 'a.temp', 'default', '7d', true, 'red', '°C'],
    );
    eq(
        'advanced: area becomes the card layout',
        C.chartWidgetFromCell({ type: 'widget', chartSource: 'own' }, host, 'w-y').layout,
        'card',
    );
    const vres = validateWidget({ ...w, title: 'x' }, schema, {});
    eq(
        'advanced chart passes the MCP validator',
        [...vres.errors, ...vres.warnings.filter((x) => /liest die Option|unbekannt|unknown/i.test(x))],
        [],
    );
    const g = C.withOwnChartRow({ cols: 2, rows: 1, cells: [{ type: 'title' }, { type: 'value' }], rowSizes: ['1fr'] });
    eq(
        'appended row: chart over both columns, filler behind',
        [g.rows, g.cells.map((c) => c.type), g.cells[2].colSpan, g.rowSizes],
        [2, ['title', 'value', 'widget', 'empty'], 2, ['auto', '1fr']],
    );
    const g1 = C.withOwnChartRow({ cols: 1, rows: 2, cells: [{ type: 'title' }, { type: 'value' }] });
    eq(
        'no row sizes before: rows above become auto',
        [g1.rowSizes, g1.cells[2].colSpan],
        [['auto', 'auto', '1fr'], undefined],
    );
    const F = require('../../lib/mcp/dpFit.js');
    const unlogged = F.historyFindings(
        {
            type: 'value',
            datapoint: 'a.temp',
            options: { customGrid: { cols: 1, rows: 1, cells: [{ type: 'widget', chartSource: 'own' }] } },
        },
        new Map([['a.temp', { logging: [] }]]),
    );
    check(
        'MCP: an own chart on an unlogged datapoint is warned about',
        unlogged.length === 1 && /eigener Verlauf/.test(unlogged[0]),
        unlogged.join(' | '),
    );
}

console.log('widget type choice (#1098)');
eq('wall thermostat offers thermostat or room climate', main(WTH).alternatives, ['thermostat', 'climate']);
const asClimate = M.suggestWidgets(devices[WTH], objects, undefined, (k) => (k === '0:main' ? 'climate' : undefined));
eq(
    'as room climate: reading in front, setpoint adjustable, humidity inside, window still a badge',
    asClimate.map((s) => [s.placement, s.type, tail(s.datapoint)]),
    [
        ['tile', 'climate', 'ACTUAL_TEMPERATURE'],
        ['badge', 'windowcontact', 'WINDOW_STATE'],
    ],
);
eq(
    'climate options',
    [
        tail(asClimate[0].options.targetDatapoint),
        asClimate[0].options.targetControl,
        tail(asClimate[0].options.humidityDatapoint),
        asClimate[0].alternatives,
    ],
    ['SET_POINT_TEMPERATURE', true, 'HUMIDITY', ['thermostat', 'climate']],
);
const climateInsert = M.buildDeviceInsert(devices[WTH], asClimate);
eq(
    'as room climate: one climate widget with the window badge',
    [climateInsert.widget.type, tail(climateInsert.widget.options.windowDp), climateInsert.widget.options.headerItems],
    ['climate', 'WINDOW_STATE', undefined],
);
const climateRes = validateWidget(climateInsert.widget, schema, {});
eq(
    'as room climate: passes the MCP validator',
    [...climateRes.errors, ...climateRes.warnings.filter((w) => /liest die Option|unbekannt|unknown/i.test(w))],
    [],
);
eq(
    'an unknown choice keeps the thermostat',
    M.suggestWidgets(devices[WTH], objects, undefined, () => 'gauge')[0].type,
    'thermostat',
);
eq('a sensor-only room climate offers no choice', sugg('zigbee.0.00158d0001')[0].alternatives, undefined);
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
    'without the thermostat the first extra is the tile, the window contact its status entry (#1098)',
    [
        onlyExtras.widget.type,
        onlyExtras.widget.options.statusItems?.length,
        M.insertShape(sugg(WTH).filter((s) => s.placement !== 'tile')),
    ],
    ['value', 1, 'single'],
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
    eq(
        'HmIP-BSM separate: three tiles ticked, the two further channels not',
        M.suggestWidgets(devices[BSM], objects, 'separate').map((s) => [
            s.placement,
            s.datapoint.slice(BSM.length + 1),
            s.primary,
        ]),
        [
            ['tile', '4.STATE', true],
            ['tile', '7.POWER', true],
            ['tile', '7.ENERGY_COUNTER', true],
            ['tile', '5.STATE', false],
            ['tile', '6.STATE', false],
        ],
    );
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

console.log('placement chosen by the user (#1098)');
{
    const BSM = 'hm-rpc.1.000860C9A3A241';
    const list = M.suggestWidgets(devices[BSM], objects, 'combined').filter((s) => s.primary);
    eq(
        'choices: a reading header/status/tile, a switch status/tile',
        list.map((s) => [s.type, M.placementChoices(s, list)]),
        [
            ['switch', ['tile', 'status']],
            ['value', ['tile', 'header', 'status', 'marker']],
            ['value', ['tile', 'header', 'status', 'marker']],
        ],
    );
    const pick = { '1:ELECTRIC_POWER': 'status', '1:CONSUMPTION': 'tile' };
    const moved = M.applyPlacements(list, (s) => pick[s.key.replace(/^\d+:/, '1:')]);
    eq(
        'the list itself is not changed',
        list.map((s) => s.placement),
        ['tile', 'header', 'header'],
    );
    eq(
        'placements applied',
        moved.map((s) => s.placement),
        ['tile', 'status', 'tile'],
    );
    const built = M.buildDeviceInsert(devices[BSM], moved, { titleFor: (s) => s.labelKey });
    const host = built.groupDefs['dev-def']?.[0];
    eq(
        'power as a value in the status row, with an Iconify icon',
        host?.options.statusItems?.map((i) => [tail(i.dp), i.display, i.unit, i.icon]),
        [['POWER', 'value', 'W', 'mdi:flash']],
    );
    eq(
        'energy a tile of its own: a group of two',
        built.groupDefs['dev-def']?.map((w) => w.type),
        ['switch', 'value'],
    );
    const res = validateWidget(host, schema, {});
    eq(
        '… the host passes the MCP validator',
        [...res.errors, ...res.warnings.filter((w) => /liest die Option|unbekannt|unknown/i.test(w))],
        [],
    );
    eq(
        'a placement the suggestion cannot take is ignored',
        M.applyPlacements(list, (s) => (s.type === 'switch' ? 'header' : undefined)).map((s) => s.placement),
        ['tile', 'header', 'header'],
    );

    const asBadge = M.buildDeviceInsert(
        devices[BSM],
        M.applyPlacements(list, (s) => (s.type === 'value' ? 'marker' : undefined)),
    );
    eq(
        'readings as badges on the corner: label with the value and unit',
        [
            asBadge.widget.type,
            asBadge.widget.options.headerItems ?? null,
            asBadge.widget.options.badges?.map((b) => [
                b.style,
                b.corner,
                b.label.replace(/\{.*\.(\w+)\}/, '{$1}'),
                b.icon ?? null,
            ]),
        ],
        [
            'switch',
            null,
            [
                ['label', 'top-right', '{POWER} W', 'mdi:flash'],
                ['label', 'top-right', '{ENERGY_COUNTER} Wh', 'mdi:gauge'],
            ],
        ],
    );
    const bres = validateWidget(asBadge.widget, schema, {});
    eq(
        '… passes the MCP validator',
        [...bres.errors, ...bres.warnings.filter((w) => /liest die Option|unbekannt|unknown/i.test(w))],
        [],
    );

    const WTH2 = 'hm-rpc.1.000A95699C7334';
    const wl = M.suggestWidgets(devices[WTH2], objects, 'combined');
    eq(
        'window contact next to a thermostat: badge offered',
        M.placementChoices(
            wl.find((s) => s.type === 'windowcontact'),
            wl,
        ),
        ['tile', 'status', 'badge'],
    );
    const toStatus = M.buildDeviceInsert(
        devices[WTH2],
        M.applyPlacements(wl, (s) => (s.type === 'windowcontact' ? 'status' : undefined)),
    );
    eq(
        'window moved to the status row: no badge, a status entry',
        [toStatus.widget.options.windowDp ?? null, toStatus.widget.options.statusItems?.map((i) => tail(i.dp))],
        [null, ['WINDOW_STATE']],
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

// ── HmIP-DLD door lock: no roles, recognised by its channel type ──────────────
console.log('\nHmIP-DLD');
{
    const L = 'hm-rpc.1.002A2409910644';
    const o = {};
    const add = (id, type, nativeType, common = {}) =>
        (o[id] = {
            _id: id,
            type,
            common: { name: id.split('.').pop(), ...common },
            native: nativeType ? { TYPE: nativeType } : {},
        });
    add(L, 'device', 'HmIP-DLD', { name: 'Türschloss' });
    add(`${L}.1`, 'channel', 'DOOR_LOCK_STATE_TRANSMITTER');
    const num = (n, write, states) =>
        add(`${L}.1.${n}`, 'state', '', { role: '', type: 'number', read: true, write, states });
    num('LOCK_STATE', false, { 0: 'UNKNOWN', 1: 'LOCKED', 2: 'UNLOCKED' });
    num('LOCK_TARGET_LEVEL', true, { 0: 'LOCKED', 1: 'UNLOCKED', 2: 'OPEN' });
    num('ACTIVITY_STATE', false, { 0: 'UNKNOWN', 1: 'UP', 2: 'DOWN', 3: 'STABLE' });
    num('PROCESS', false, { 0: 'STABLE', 1: 'NOT_STABLE' });
    add(`${L}.2`, 'channel', 'ACCESS_RECEIVER');
    add(`${L}.2.STATE`, 'state', '', { role: 'state', type: 'boolean', read: true, write: false });
    add(`${L}.2.ACCESS_AUTHORIZATION`, 'state', '', { role: '', type: 'number', read: true, write: true });
    const [dld] = D.detectDevices(o);
    eq(
        'one lock part on LOCK_STATE (its target level a setting the lock widget takes, see below)',
        dld?.parts.map((p) => [p.type, tail(p.mainId)]),
        [
            ['lock', 'LOCK_STATE'],
            ['setting', 'LOCK_TARGET_LEVEL'],
        ],
    );
    const ls = M.suggestWidgets(dld, o);
    eq(
        'lock widget with the HmIP-DLD preset',
        ls.map((x) => [x.type, tail(x.datapoint), tail(x.options.lockCommandDp)]),
        [['lock', 'LOCK_STATE', 'LOCK_TARGET_LEVEL']],
    );
    const built = M.buildDeviceInsert(dld, ls);
    const v = validateWidget(built.widget, schema, {});
    eq(
        'valid for the MCP validator, no unknown option',
        [...v.errors, ...v.warnings.filter((w) => /liest die Option|unbekannt|unknown/i.test(w))],
        [],
    );
}

// ── "Vorschlag passt nicht": the report for #1098 (deviceReport.ts) ───────────
console.log('\ndevice report');
{
    const FAL = 'hm-rpc.1.000595699CEE37';
    const list = M.suggestWidgets(devices[FAL], objects, 'separate');
    const text = R.deviceReport({
        device: devices[FAL],
        objects,
        mode: 'separate',
        suggestions: list.map((s, i) => ({ s, on: i !== 1 })),
        version: '9.9.9',
        askWhat: 'Was stimmt nicht?',
    });
    check('names adapter, model and version', text.includes('**Device:** hm-rpc · HmIP-FAL230-C6 · Aura 9.9.9'));
    check('no serial number in it', !text.includes('000595699CEE37'), text.match(/.*000595699CEE37.*/)?.[0]);
    check('no device or channel names in it', !/FußbodenheizungEG|Schlafzimmer|BadEG/.test(text));
    check('parts with their datapoint below the device', text.includes('- valve `.2.STATE`'));
    check('suggestions with ticks', /- ✓ binarysensor/.test(text) && /- ✗ binarysensor/.test(text));
    check(
        'objects table with the channel type',
        text.includes('| `.3.STATE` | CLIMATECONTROL_FLOOR_TRANSCEIVER | switch | boolean | rw |'),
    );
    check('asks what is wrong', text.includes('**Was stimmt nicht?**'));
}

// ── anonymised export: identifiers, names, values, a whole adapter (#1098) ────
console.log('\nanonymised export');
{
    eq(
        'identifiers',
        [
            'T8123P102203058F',
            '000A95699C7334',
            '78:45:58:ef:96:47',
            '20193019840302729059',
            '2c4b9eaa-de5e-38e1-8d1c-6b4d724f3a9e',
        ].map(R.isIdentifier),
        [true, true, true, true, true],
    );
    eq(
        'function names are no identifiers',
        ['temperatureC1', 'Relay0', 'hour12', 'insideTemperature1Fine', 'LOCK_TARGET_LEVEL', 'SHSW-25'].map(
            R.isIdentifier,
        ),
        [false, false, false, false, false, false],
    );
    eq(
        'repeated structure: host names are keys, channel numbers and weekdays stay',
        [
            ...R.repeatedKeys([
                'HandyHermann.alive',
                'HandyHermann.rps',
                'Tablet.alive',
                'Tablet.rps',
                '1.STATE',
                '1.LEVEL',
                '2.STATE',
                '2.LEVEL',
                'calendar.monday.borderCut',
                'calendar.monday.startTime',
                'calendar.friday.borderCut',
                'calendar.friday.startTime',
            ]),
        ].sort(),
        ['HandyHermann', 'Tablet'],
    );

    const o = {};
    const add = (id, type, common = {}) =>
        (o[id] = { _id: id, type, common: { name: 'Mein Gerät', ...common }, native: {} });
    const P = 'ping.0.iobroker';
    add(P, 'channel');
    for (const h of ['HandyHermann', 'Tablet Luisa']) {
        add(`${P}.${h}`, 'state', { role: 'indicator.reachable', type: 'boolean', write: false });
        add(`${P}.${h}.rps`, 'state', { role: 'value', type: 'number', write: false });
        add(`${P}.${h}.alive`, 'state', { role: 'indicator.reachable', type: 'boolean', write: false });
    }
    add(`${P}.info.url`, 'state', { role: 'url', type: 'string', write: false });
    add(`${P}.info.level`, 'state', { role: 'value', type: 'number', write: false, min: 0, max: 100, unit: '%' });
    const dev = { id: P, name: 'Mein Gerät', objectType: 'channel', rooms: ['Bad'], funcs: [], parts: [] };
    const values = {
        [`${P}.info.url`]: 'rtsp://user:secret@192.168.1.5',
        [`${P}.info.level`]: 42,
        [`${P}.HandyHermann.alive`]: true,
    };
    const text = R.deviceReport({ device: dev, objects: o, mode: 'combined', suggestions: [], askWhat: 'x', values });
    check('no host names', !/Hermann|Luisa/.test(text), text.match(/.*(Hermann|Luisa).*/)?.[0]);
    check('no device or room name', !/Mein Gerät|Bad/.test(text));
    check(
        'a text value is only marked',
        text.includes('| `.info.url` |  | url | string | r |  |  |  | text |') && !text.includes('secret'),
    );
    check(
        'numbers and booleans as they are',
        text.includes('| 0…100 |  | 42 |') && /\| `\.<name\d>\.alive` .*\| true \|/.test(text),
    );
    check('range column', text.includes('| % | 0…100 |'));

    // A whole adapter: one section per model, however many devices share it.
    const h = {};
    const hadd = (id, type, common = {}, native = {}) =>
        (h[id] = { _id: id, type, common: { name: id, ...common }, native });
    const devs = [];
    for (const [serial, model] of [
        ['000A1111111111', 'HmIP-PSM'],
        ['000A2222222222', 'HmIP-PSM'],
        ['000A3333333333', 'HmIP-BSM'],
    ]) {
        const id = `hm-rpc.1.${serial}`;
        hadd(id, 'device', {}, { TYPE: model });
        hadd(`${id}.3.STATE`, 'state', { role: 'switch', type: 'boolean' });
        devs.push({ id, name: serial, objectType: 'device', rooms: [], funcs: [], parts: [] });
    }
    const ar = R.adapterReport({ adapter: 'hm-rpc', devices: devs, objects: h, askWhat: 'x' });
    check('adapter: devices and kinds counted', ar.includes('**Adapter:** hm-rpc · 3 devices, 2 kinds'));
    check(
        'adapter: one section per model',
        ar.includes('### Kind 1: HmIP-PSM (2×)') && ar.includes('### Kind 2: HmIP-BSM (1×)'),
    );
    check('adapter: no serials', !/000A\d/.test(ar));
    eq(
        'adapter: state ids to read values for, one device per kind',
        R.adapterReportStateIds({ adapter: 'hm-rpc', devices: devs, objects: h }).length,
        2,
    );
    // Size: stays below a GitHub comment.
    const big = {};
    const bdevs = [];
    for (let d = 0; d < 25; d++) {
        const id = `x.0.dev${d}`;
        big[id] = { _id: id, type: 'device', common: { name: id }, native: { TYPE: `M${d}` } };
        for (let k = 0; k < 400; k++)
            big[`${id}.s${k}`] = {
                _id: `${id}.s${k}`,
                type: 'state',
                common: { role: 'value', type: 'number' },
                native: {},
            };
        bdevs.push({ id, name: id, objectType: 'device', rooms: [], funcs: [], parts: [] });
    }
    const btext = R.adapterReport({ adapter: 'x', devices: bdevs, objects: big, askWhat: 'x' });
    check('size: below a GitHub comment', btext.length <= 65536, String(btext.length));
    check('size: says what was left out', /more kinds left out/.test(btext) && /more \|/.test(btext));
}

// ── profiles and adapter rules found on a real installation (#1098) ───────────
console.log('\nadapter rules');
{
    const o = {};
    const add = (id, type, common = {}) =>
        (o[id] = { _id: id, type, common: { name: id.split('.').pop(), ...common }, native: {} });
    const s = (id, role, type, common = {}) => add(id, 'state', { role, type, read: true, write: true, ...common });
    const valid = (name, widget) => {
        const v = validateWidget(widget, schema, {});
        eq(name, [...v.errors, ...v.warnings.filter((w) => /liest die Option|unbekannt|unknown/i.test(w))], []);
    };
    // Mitsubishi: the climate profile makes it one aircontrol widget.
    const AC = 'mitsubishi-local-control.0.devices.e8c7';
    add(AC, 'device');
    add(`${AC}.control`, 'channel');
    add(`${AC}.info`, 'channel');
    s(`${AC}.control.power`, 'switch.power', 'boolean');
    s(`${AC}.control.targetTemperature`, 'level.temperature', 'number', { unit: '°C' });
    s(`${AC}.control.operationMode`, 'level.mode.airconditioner', 'number', { states: { 0: 'AUTO', 1: 'HEAT' } });
    s(`${AC}.control.dehumidifierLevel`, 'level.humidity', 'number', { unit: '%' });
    s(`${AC}.info.insideTemperature1Fine`, 'value.temperature', 'number', { write: false, unit: '°C' });
    // eufy: the cameras are devices inside the base station.
    const HB = 'eusec.0.T8030';
    add(HB, 'device');
    add(`${HB}.cameras`, 'channel');
    add(`${HB}.cameras.T81`, 'device');
    s(`${HB}.cameras.T81.motion_detected`, 'sensor.motion', 'boolean', { write: false });
    s(`${HB}.cameras.T81.stranger_person_detected`, 'sensor.motion', 'boolean', { write: false });
    s(`${HB}.cameras.T81.battery`, 'value.battery', 'number', { write: false, unit: '%' });
    // Open-Meteo: one weather widget on the location, not 49 temperatures.
    const W = 'open-meteo-weather.0.Home';
    add(W, 'device', { name: 'Zuhause' });
    s(`${W}.weather.current.temperature_2m`, 'value.temperature', 'number', { write: false, unit: '°C' });
    s(`${W}.weather.forecast.hourly.next_hours.hour0.temperature_2m`, 'value.temperature', 'number', { write: false });
    // A writable number with named values: a choice, not a slider.
    add('sehybrid.0.Ctrl', 'channel');
    s('sehybrid.0.Ctrl.storageControlMode', 'level', 'number', {
        min: 0,
        max: 1,
        states: { 0: 'Disabled', 1: 'Self consumption' },
    });
    s('sehybrid.0.Ctrl.limit', 'level.fill', 'number', { min: 5, max: 95, unit: '%' });

    const devs = Object.fromEntries(D.detectDevices(o).map((d) => [d.id, d]));
    const ac = M.suggestWidgets(devs[AC], o);
    eq(
        'Mitsubishi: one aircontrol',
        ac.map((x) => x.type),
        ['aircontrol'],
    );
    eq(
        'aircontrol datapoints from the climate profile',
        [ac[0].options.deviceType, tail(ac[0].options.powerDp), tail(ac[0].options.modeDp)],
        ['mitsubishi-local-control', 'power', 'operationMode'],
    );
    valid('aircontrol valid', M.buildDeviceInsert(devs[AC], ac).widget);

    eq('base station keeps nothing of the camera', devs[HB], undefined);
    eq(
        'camera: its own motion part, battery as status',
        devs[`${HB}.cameras.T81`]?.parts.map((p) => [p.kind ?? p.type, tail(p.mainId)]),
        [['motion', 'motion_detected']],
    );

    const w = M.suggestWidgets(devs[W], o);
    eq(
        'Open-Meteo: one weather widget',
        w.map((x) => x.type),
        ['weather'],
    );
    eq(
        'weather reads the location',
        [w[0].options.dataSource, w[0].options.adapterLocationPath, w[0].options.locationName],
        ['adapter', W, 'Zuhause'],
    );
    valid('weather valid', M.buildDeviceInsert(devs[W], w).widget);

    const se = M.suggestWidgets(devs['sehybrid.0.Ctrl'], o);
    const mode = se.find((x) => x.datapoint.endsWith('storageControlMode'));
    eq(
        'named values: enum with entries',
        [mode?.type, mode?.options.entries],
        [
            'enum',
            [
                { value: '0', label: 'Disabled' },
                { value: '1', label: 'Self consumption' },
            ],
        ],
    );
    const lim = se.find((x) => x.datapoint.endsWith('limit'));
    eq('slider takes min/max of the object', [lim?.type, lim?.options.min, lim?.options.max], ['slider', 5, 95]);
    valid('enum valid', { ...mode, id: 'x', gridPos: { x: 0, y: 0, w: 8, h: 4 }, title: 'x' });
}

// ── layout per suggestion ──
{
    const id = 'hm-rpc.1.000A95699C7334';
    const list = sugg(id);
    const pick = (layout) => M.applyLayouts(list, (s) => (s.type === 'thermostat' ? layout : undefined));
    const built = M.buildDeviceInsert(devices[id], pick('dial')).widget;
    eq('layout: goes into the widget', [built.type, built.layout], ['thermostat', 'dial']);
    eq('layout: valid', validateWidget(built, schema, {}).errors ?? [], []);
    eq(
        'layout: the default one stays unset',
        M.buildDeviceInsert(devices[id], pick('default')).widget.layout,
        undefined,
    );
    eq('layout: an unknown one is ignored', M.buildDeviceInsert(devices[id], pick('wave')).widget.layout, undefined);
    check('layout: custom is not offered', !M.layoutChoices(list[0]).includes('custom'));
}

// ── sizes on the target grid (#1098) ──
eq('size: the base grid keeps the cells', M.sizeOnGrid(8, 9, { rowHeight: 20, gap: 10 }), [8, 9]);
eq('size: no grid keeps the cells', M.sizeOnGrid(8, 9), [8, 9]);
eq('size: a 10/5 grid needs more cells for the same px', M.sizeOnGrid(8, 9, { rowHeight: 10, gap: 5 }), [16, 18]);
eq(
    'size: font scale 1.3 adds rows, not columns',
    M.sizeOnGrid(8, 9, { rowHeight: 20, gap: 10, fontScale: 1.3 }),
    [8, 11],
);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
