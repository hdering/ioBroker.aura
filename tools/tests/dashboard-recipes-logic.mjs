// Dashboard recipes for the start templates (#1089): meter and site power detection
// (src-vis/utils/meterDetect.ts) and the recipe resolver (src-vis/utils/dashboardRecipes.ts).
// Fixtures follow a real installation:
//   * a gas script in 0_userdata with counter, kWh copy, rate and period states
//   * the camera reader behind it over MQTT (no unit, no role)
//   * a water counter with its flow next to it
//   * sehybrid (SolarEdge) grid meter with phases, evcc with unit-less grid states
//   * a Shelly plug counter (one device, no house meter), a switched-off solaredge instance
//   * sourceanalytix aggregates
// Devices for the device needs are given directly, the detection has tests of its own.
//
//   node tools/tests/dashboard-recipes-logic.mjs
//   node tools/tests/dashboard-recipes-logic.mjs --objects <objects.jsonl|objects.json>
//     resolves the shipped recipes against a real object dump and prints a report
//
// No dev server needed.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-dashboard-recipes-${process.pid}.mjs`);
await build({
    stdin: {
        contents: [
            "export * from './src-vis/utils/dashboardRecipes.ts';",
            "export { findMeters, findSitePower } from './src-vis/utils/meterDetect.ts';",
            "export { default as recipes } from './src-vis/data/dashboardRecipes.json';",
        ].join('\n'),
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
});
const R = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

// ── report mode ─────────────────────────────────────────────────────────────
const objArg = process.argv.indexOf('--objects');
if (objArg > 0) {
    const file = process.argv[objArg + 1];
    const text = readFileSync(file, 'utf8');
    let objects = {};
    if (file.endsWith('.jsonl')) {
        for (const line of text.split('\n')) {
            if (!line) {
                continue;
            }
            let row;
            try {
                row = JSON.parse(line);
            } catch {
                continue;
            }
            if (row.k === '**META**') {
                continue;
            }
            if (row.v == null) {
                delete objects[row.k];
            } else {
                objects[row.k] = row.v;
            }
        }
    } else {
        objects = JSON.parse(text);
    }
    for (const [k, v] of Object.entries(objects)) {
        v._id ??= k;
    }
    const t = Date.now();
    const ctx = R.buildRecipeContext(objects);
    console.log(`${Object.keys(objects).length} objects, context ${Date.now() - t} ms, ${ctx.rooms.length} rooms`);
    for (const rec of R.recipes) {
        const results = rec.kind === 'room' ? R.resolveRoomRecipe(rec, ctx) : [R.resolveRecipe(rec, ctx)];
        for (const res of results) {
            console.log(`\n=== ${rec.id}${res.room ? ` / ${res.room}` : ''}  ${JSON.stringify(res.summary)}`);
            for (const sec of res.sections) {
                for (const s of sec.slots) {
                    if (rec.kind === 'room' && !s.chosen.length) {
                        continue;
                    }
                    const c = s.candidates
                        .slice(0, 3)
                        .map((x) => `${x.id}(${x.score})`)
                        .join(', ');
                    const chosen =
                        s.chosen.length > 3
                            ? `${s.chosen.slice(0, 3).join(', ')} …+${s.chosen.length - 3}`
                            : s.chosen.join(', ');
                    console.log(
                        `  ${s.slotId.padEnd(14)} ${s.status.padEnd(9)} ${s.warnings.join(',')} -> ${chosen}  [${c}]`,
                    );
                }
            }
        }
    }
    process.exit(0);
}

// ── tests ───────────────────────────────────────────────────────────────────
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

const logged = { 'influxdb.0': { enabled: true } };
const st = (id, common) => ({ _id: id, type: 'state', common: { read: true, ...common } });
const inst = (id, enabled = true) => ({ _id: `system.adapter.${id}`, type: 'instance', common: { enabled } });
const list = [
    inst('ical.0'),
    inst('ical.1'),
    inst('trashschedule.0', false),
    inst('evcc.0'),
    inst('sehybrid.0'),
    inst('solaredge.0', false),
    inst('mqtt.0'),
    { _id: 'enum.rooms.living', type: 'enum', common: { name: { de: 'Wohnzimmer', en: 'Living room' }, members: [] } },
    { _id: 'enum.rooms.attic', type: 'enum', common: { name: 'Dachboden', members: [] } },
    // gas script
    st('0_userdata.0.Gas.Zaehlerstand', {
        name: 'Zählerstand Gas',
        type: 'number',
        unit: 'm³',
        role: 'value.gas',
        custom: logged,
    }),
    st('0_userdata.0.Gas.Zaehlerstand_kWh', {
        name: 'Zählerstand Gas in kWh',
        type: 'number',
        unit: 'kWh',
        role: 'value.energy.consumed',
        custom: logged,
    }),
    st('0_userdata.0.Gas.Leistung_kW', {
        name: 'Gas-Leistung',
        type: 'number',
        unit: 'kW',
        role: 'value.power',
        custom: logged,
    }),
    st('0_userdata.0.Gas.Heute_m3', { name: 'Gas heute', type: 'number', unit: 'm³', role: 'value', custom: logged }),
    st('0_userdata.0.Gas.Monat_kWh', {
        name: 'Gas dieser Monat',
        type: 'number',
        unit: 'kWh',
        role: 'value',
        custom: logged,
    }),
    st('0_userdata.0.Gas.Parameter.Stand_Jahresbeginn_m3', {
        name: 'Zählerstand 1.1.',
        type: 'number',
        unit: 'm³',
        role: 'level',
    }),
    st('mqtt.0.gasmeter.main.value', { name: 'gasmeter/main/value', type: 'number', role: 'variable' }),
    st('mqtt.0.gasmeter.main.rate', { name: 'gasmeter/main/rate', type: 'number', role: 'variable' }),
    // a guest network is no gas
    st('0_userdata.0.Netzwerk.Gast.Volumen', { name: 'Gast Volumen', type: 'number', unit: 'm³' }),
    // water
    st('0_userdata.0.Wasser.Zaehlerstand', {
        name: 'Zählerstand Wasser',
        type: 'number',
        unit: 'm³',
        role: 'value.water',
        custom: logged,
    }),
    st('0_userdata.0.Wasser.Durchfluss_l_min', {
        name: 'Wasser-Durchfluss',
        type: 'number',
        unit: 'l/min',
        role: 'value.flow',
    }),
    st('0_userdata.0.Wasser.Nacht_Liter', { name: 'Verbrauch letzte Nacht', type: 'number', unit: 'l', role: 'value' }),
    // heating oil in litres is no water
    st('0_userdata.0.Tank.Heizoel', { name: 'Heizöl', type: 'number', unit: 'l', role: 'value.fill' }),
    // sehybrid: grid meter with phases, inverter
    st('sehybrid.0.meter.1.mImportedWh', {
        name: 'mImportedWh',
        type: 'number',
        unit: 'Wh',
        role: 'value.energy.consumed',
        custom: logged,
    }),
    st('sehybrid.0.meter.1.mImportedWhA', {
        name: 'mImportedWhA',
        type: 'number',
        unit: 'Wh',
        role: 'value.energy.consumed',
        custom: logged,
    }),
    st('sehybrid.0.meter.1.mExportedWh', {
        name: 'mExportedWh',
        type: 'number',
        unit: 'Wh',
        role: 'value.energy.produced',
        custom: logged,
    }),
    st('sehybrid.0.meter.1.mPower', {
        name: 'mPower',
        type: 'number',
        unit: 'W',
        role: 'value.power.active',
        custom: logged,
    }),
    st('sehybrid.0.meter.1.mPowerB', {
        name: 'mPowerB',
        type: 'number',
        unit: 'W',
        role: 'value.power.active',
        custom: logged,
    }),
    st('sehybrid.0.inverter.acEnergyWh', {
        name: 'acEnergyWh',
        type: 'number',
        unit: 'Wh',
        role: 'value.energy.produced',
        custom: logged,
    }),
    st('sehybrid.0.inverter.acPower', {
        name: 'acPower',
        type: 'number',
        unit: 'W',
        role: 'value.power.active',
        custom: logged,
    }),
    st('sehybrid.0.battery.1.maxChargeContinuousPower', {
        name: 'max',
        type: 'number',
        unit: 'W',
        role: 'value.power.active',
    }),
    // evcc: grid without unit, a loadpoint counter, a period
    st('evcc.0.status.Grid.Power', { name: 'Power', type: 'number', role: 'value' }),
    st('evcc.0.status.homePower', {
        name: 'homePower',
        type: 'number',
        unit: 'W',
        role: 'value.power',
        custom: logged,
    }),
    st('evcc.0.status.residualPower', { name: 'residualPower', type: 'number', unit: 'W', role: 'value.power' }),
    st('evcc.0.loadpoint.1.status.chargeTotalImport', {
        name: 'chargeTotalImport',
        type: 'number',
        unit: 'kWh',
        role: 'value.energy',
        custom: logged,
    }),
    st('evcc.0.loadpoint.1.status.last24h.energy', {
        name: 'energy',
        type: 'number',
        unit: 'Wh',
        role: 'value.energy',
    }),
    // a switched-off adapter: stale values
    st('solaredge.0.1184338.lifeTimeData', {
        name: 'lifeTimeData',
        type: 'number',
        unit: 'Wh',
        role: 'value.energy.produced',
        custom: logged,
    }),
    st('solaredge.0.1184338.currentPower', { name: 'currentPower', type: 'number', unit: 'W', role: 'value.power' }),
    // one device's counter, and a single consumer's power
    { _id: 'shelly.0.SHPLG-S#1', type: 'device', common: { name: 'Kühlschrank' } },
    { _id: 'shelly.0.SHPLG-S#1.Relay0', type: 'channel', common: { name: 'Relay0' } },
    st('shelly.0.SHPLG-S#1.Relay0.Energy', {
        name: 'Energy',
        type: 'number',
        unit: 'Wh',
        role: 'value.energy.consumed',
        custom: logged,
    }),
    st('shelly.0.SHPLG-S#1.Relay0.Power', { name: 'Power', type: 'number', unit: 'W', role: 'value.power' }),
    // aggregates
    st('sourceanalytix.0.x.2024.consumed.months.01_January', {
        name: '01_January',
        type: 'number',
        unit: 'kWh',
        role: 'value',
    }),
];
const objects = Object.fromEntries(list.map((o) => [o._id, o]));

console.log('meters');
const meters = R.findMeters(objects);
const byMedium = (m, flow) => meters.filter((x) => x.medium === m && (!flow || x.flow === flow)).map((x) => x.id);
eq('gas: counter first, kWh copy, MQTT reader last; no periods, no parameter', byMedium('gas'), [
    '0_userdata.0.Gas.Zaehlerstand',
    '0_userdata.0.Gas.Zaehlerstand_kWh',
    'mqtt.0.gasmeter.main.value',
]);
eq(
    'gas counter carries its rate',
    meters.find((x) => x.id === '0_userdata.0.Gas.Zaehlerstand').rateId,
    '0_userdata.0.Gas.Leistung_kW',
);
eq('water: counter with flow, no night litres, no heating oil', byMedium('water'), [
    '0_userdata.0.Wasser.Zaehlerstand',
]);
eq(
    'water rate',
    meters.find((x) => x.id === '0_userdata.0.Wasser.Zaehlerstand').rateId,
    '0_userdata.0.Wasser.Durchfluss_l_min',
);
eq('grid import: sehybrid total, no phase', byMedium('electricity', 'import'), ['sehybrid.0.meter.1.mImportedWh']);
eq('grid export', byMedium('electricity', 'export'), ['sehybrid.0.meter.1.mExportedWh']);
eq('pv: inverter, not the switched-off solaredge', byMedium('electricity', 'pv'), ['sehybrid.0.inverter.acEnergyWh']);
eq('single devices and the wallbox are consumption', byMedium('electricity', 'consumption'), [
    'evcc.0.loadpoint.1.status.chargeTotalImport',
    'shelly.0.SHPLG-S#1.Relay0.Energy',
]);
eq('device counter named after the device', meters.find((x) => x.id.startsWith('shelly')).name, 'Kühlschrank Energy');

console.log('site power');
const power = R.findSitePower(objects);
const bySource = (s) => power.filter((x) => x.source === s).map((x) => x.id);
eq('grid: evcc without unit (known state) and the sehybrid total; no phase, no residual', bySource('grid').sort(), [
    'evcc.0.status.Grid.Power',
    'sehybrid.0.meter.1.mPower',
]);
eq('pv: inverter only', bySource('pv'), ['sehybrid.0.inverter.acPower']);
eq('home: evcc', bySource('home'), ['evcc.0.status.homePower']);
eq(
    'no consumer power, no limits',
    power.some((x) => /shelly|maxCharge/.test(x.id)),
    false,
);

console.log('resolver');
const devices = [
    {
        id: 'hm-rpc.0.A',
        name: 'Fenster links',
        objectType: 'device',
        rooms: ['Wohnzimmer'],
        funcs: [],
        parts: [{ type: 'windowTilt', mainId: 'hm-rpc.0.A.1.STATE', states: [] }],
    },
    {
        id: 'hm-rpc.0.B',
        name: 'Fenster rechts',
        objectType: 'device',
        rooms: ['Wohnzimmer'],
        funcs: [],
        parts: [{ type: 'window', mainId: 'hm-rpc.0.B.1.STATE', states: [] }],
    },
    {
        id: 'hm-rpc.0.C',
        name: 'Deckenlicht',
        objectType: 'device',
        rooms: ['Wohnzimmer'],
        funcs: [],
        parts: [{ type: 'dimmer', mainId: 'hm-rpc.0.C.1.LEVEL', states: [] }],
    },
    {
        id: 'evcc.0',
        name: 'evcc',
        objectType: 'device',
        rooms: [],
        funcs: [],
        parts: [{ type: 'evcc', mainId: 'evcc.0.status.pvPower', states: [], widget: 'evcc' }],
    },
];
const ctx = R.buildRecipeContext(objects, { devices });
eq('rooms from enum.rooms in enum order, translated', ctx.rooms, ['Wohnzimmer', 'Dachboden']);
eq('instances: enabled only', [...ctx.instances.keys()].sort(), ['evcc', 'ical', 'mqtt', 'sehybrid']);

const recipe = {
    id: 't',
    kind: 'overview',
    title: 'T',
    sections: [
        {
            id: 's',
            title: 'S',
            slots: [
                { id: 'clock', label: 'Uhr', need: { kind: 'none' }, widget: 'clock' },
                {
                    id: 'cal',
                    label: 'Termine',
                    need: { kind: 'adapter', adapters: ['ical'] },
                    many: true,
                    widget: 'calendar',
                },
                { id: 'cal1', label: 'Termine', need: { kind: 'adapter', adapters: ['ical'] }, widget: 'calendar' },
                {
                    id: 'trash',
                    label: 'Müll',
                    need: { kind: 'adapter', adapters: ['trashschedule'] },
                    widget: 'trashSchedule',
                },
                {
                    id: 'trashReq',
                    label: 'Müll',
                    need: { kind: 'adapter', adapters: ['trashschedule'] },
                    required: true,
                    widget: 'trashSchedule',
                },
                {
                    id: 'win',
                    label: 'Fenster',
                    need: { kind: 'device', types: ['window', 'windowTilt'] },
                    many: true,
                    widget: 'statusoverview',
                },
                {
                    id: 'gasDay',
                    label: 'Gas heute',
                    need: { kind: 'meter', medium: 'gas' },
                    derive: 'delta:today',
                    widget: 'value',
                },
                {
                    id: 'gasNow',
                    label: 'Gas jetzt',
                    need: { kind: 'meter', medium: 'gas' },
                    derive: 'rate',
                    widget: 'value',
                },
                { id: 'grid', label: 'Netz', need: { kind: 'power', source: 'grid' }, widget: 'value' },
                {
                    id: 'car',
                    label: 'E-Auto',
                    need: [
                        { kind: 'device', types: ['evcc'] },
                        { kind: 'adapter', adapters: ['evcc'] },
                    ],
                    widget: 'evcc',
                },
            ],
        },
    ],
};
const res = R.resolveRecipe(recipe, ctx);
const slot = (r, id) => r.sections.flatMap((s) => s.slots).find((s) => s.slotId === id);
const brief = (s) => [s.status, s.chosen, s.warnings];
eq('none is always found', brief(slot(res, 'clock')), ['found', [], []]);
eq('many takes every instance', brief(slot(res, 'cal')), ['found', ['ical.0', 'ical.1'], []]);
eq('two equal instances for one slot: ambiguous, first as default', brief(slot(res, 'cal1')), [
    'ambiguous',
    ['ical.0'],
    [],
]);
eq('switched-off adapter: missing', brief(slot(res, 'trash')), ['missing', [], []]);
eq('required and missing: warning', brief(slot(res, 'trashReq')), ['missing', [], ['required-missing']]);
eq('devices of several types', brief(slot(res, 'win')), ['found', ['hm-rpc.0.A.1.STATE', 'hm-rpc.0.B.1.STATE'], []]);
eq('gas counter clearly ahead: found', brief(slot(res, 'gasDay')), ['found', ['0_userdata.0.Gas.Zaehlerstand'], []]);
eq('two grid sources at the same score: ambiguous', slot(res, 'grid').status, 'ambiguous');
eq('device inside an instance replaces the instance', brief(slot(res, 'car')), [
    'found',
    ['evcc.0.status.pvPower'],
    [],
]);

const picked = R.resolveRecipe(recipe, ctx, {
    picks: { grid: ['sehybrid.0.meter.1.mPower'], gasDay: ['mqtt.0.gasmeter.main.value'] },
});
eq('pick wins', brief(slot(picked, 'grid')), ['found', ['sehybrid.0.meter.1.mPower'], []]);
eq('picked counter without history: not-logged', brief(slot(picked, 'gasDay')), [
    'found',
    ['mqtt.0.gasmeter.main.value'],
    ['not-logged'],
]);
eq('summary', res.summary, { found: 6, ambiguous: 2, missing: 2 });

const roomRecipe = {
    id: 'room',
    kind: 'room',
    title: 'Raum',
    sections: [
        {
            id: 'x',
            title: 'X',
            slots: [
                {
                    id: 'lights',
                    label: 'Licht',
                    need: { kind: 'device', types: ['dimmer', 'light'] },
                    many: true,
                    widget: 'list',
                },
                {
                    id: 'win',
                    label: 'Fenster',
                    need: { kind: 'device', types: ['window', 'windowTilt'] },
                    many: true,
                    widget: 'list',
                },
            ],
        },
    ],
};
const rooms = R.resolveRoomRecipe(roomRecipe, ctx);
eq(
    'room recipe: only rooms with a device',
    rooms.map((r) => r.room),
    ['Wohnzimmer'],
);
eq('room recipe: devices of the room', slot(rooms[0], 'lights').chosen, ['hm-rpc.0.C.1.LEVEL']);

console.log('shipped recipes');
for (const rec of R.recipes) {
    eq(`checkRecipe ${rec.id}`, R.checkRecipe(rec), []);
}
eq(
    'checkRecipe finds errors',
    R.checkRecipe({
        id: 'bad',
        kind: 'overview',
        title: 'B',
        sections: [
            {
                id: 's',
                title: 'S',
                slots: [
                    { id: 'a', label: 'A', need: { kind: 'meter', medium: 'oil' }, widget: 'value' },
                    { id: 'a', label: 'A', need: { kind: 'device', types: [] }, derive: 'delta:today', widget: '' },
                ],
            },
        ],
    }),
    [
        'bad/s/a: medium oil',
        'bad/s/a: Slot-Id doppelt',
        'bad/s/a: widget fehlt',
        'bad/s/a: types leer',
        'bad/s/a: derive nur bei meter',
    ],
);
eq(
    'recipeText falls back to en, then de',
    [R.recipeText({ de: 'Start', en: 'Home' }, 'fr'), R.recipeText({ de: 'Start' }, 'en')],
    ['Home', 'Start'],
);

if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
}
console.log('\nall ok');
