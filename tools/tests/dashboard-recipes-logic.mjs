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
            "export { roomPlan, roomRecipeFor } from './src-vis/utils/roomEnums.ts';",
            "export { findMeters, findSitePower } from './src-vis/utils/meterDetect.ts';",
            "export { periodWindow } from './src-vis/utils/periodWindow.ts';",
            "export { findPresence } from './src-vis/utils/presenceDetect.ts';",
            "export { mergeRemoteRecipes, loadRecipes, RECIPE_FORMAT, recipeNews, readSeenRecipes, markRecipesSeen } from './src-vis/utils/recipeSource.ts';",
            "export { pageFingerprint, recipeOrigin, recipeRevision } from './src-vis/utils/recipeOrigin.ts';",
            "export { countWidgetRefs, findRecipeUpdates, keptWidgetIds, updateAnswers, updatePicks } from './src-vis/utils/recipeUpdate.ts';",
            "export { buildRecipePage, roomLabel, shortName } from './src-vis/utils/recipeWidgets.ts';",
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
eq('room recipe: the room page has its own recipe', !!rooms[0].recipe, true);
{
    // Without function enums: the parts go by type into the recipe's sections.
    const plan = R.roomPlan(roomRecipe, ctx, 'Wohnzimmer');
    eq(
        'room plan without functions: the recipe sections by type',
        plan.groups.map((g) => [g.key, g.items.map((c) => c.id)]),
        [['sec:x', ['hm-rpc.0.C.1.LEVEL', 'hm-rpc.0.A.1.STATE', 'hm-rpc.0.B.1.STATE']]],
    );
}
{
    // With the user's enums: functions make the groups, a name finds a function, a channel
    // in a room of its own does not drag its device's other parts along, and a member no
    // device covers becomes a row of its own.
    const o = (id, type, common = {}) => ({ _id: id, type, common });
    const eobjects = [
        o('enum.rooms.bath', 'enum', {
            name: 'Bad',
            members: ['hm-rpc.0.L.1', 'hm-rpc.0.S.1', 'hm-rpc.0.K.1', 'hm-rpc.0.V.2', '0_userdata.0.Pool.ph'],
        }),
        o('enum.rooms.floor', 'enum', { name: 'EG', members: ['enum.rooms.bath2'] }),
        o('enum.rooms.bath2', 'enum', { name: 'Bad', members: ['hm-rpc.0.W.1'] }),
        o('enum.rooms.kids', 'enum', { name: 'Kind', members: ['hm-rpc.0.V.3'] }),
        o('enum.functions.light', 'enum', { name: 'Licht', members: ['hm-rpc.0.L.1'] }),
        o('enum.functions.heat', 'enum', {
            name: 'Heizung',
            members: ['hm-rpc.0.S.1', 'hm-rpc.0.V.2', 'hm-rpc.0.V.3'],
        }),
        o('enum.functions.close', 'enum', { name: 'Verschluss', members: ['hm-rpc.0.X.1'] }),
        o('hm-rpc.0.K.1', 'channel', { name: 'Bad.Licht.Schalter' }),
        o('0_userdata.0.Pool', 'folder', { name: 'Pool' }),
        o('0_userdata.0.Pool.ph', 'state', { name: 'ph', type: 'number', role: 'value' }),
    ];
    const edevices = [
        {
            id: 'hm-rpc.0.L',
            name: 'Bad.Decke',
            objectType: 'device',
            rooms: ['Bad'],
            funcs: ['Licht'],
            parts: [{ type: 'light', mainId: 'hm-rpc.0.L.1.STATE', states: [] }],
        },
        // A heater on a switch actuator: a socket by type, Heizung by its enum.
        {
            id: 'hm-rpc.0.S',
            name: 'Bad.Sitzheizung',
            objectType: 'device',
            rooms: ['Bad'],
            funcs: ['Heizung'],
            parts: [{ type: 'socket', mainId: 'hm-rpc.0.S.1.STATE', states: [] }],
        },
        // No function: its name says Licht.
        {
            id: 'hm-rpc.0.K',
            name: 'Bad.Licht.Schalter',
            objectType: 'device',
            rooms: ['Bad'],
            funcs: [],
            parts: [{ type: 'socket', mainId: 'hm-rpc.0.K.1.STATE', states: [] }],
        },
        // No function, no name: window contacts are Verschluss in this installation.
        {
            id: 'hm-rpc.0.W',
            name: 'Bad.Fenster',
            objectType: 'device',
            rooms: ['Bad'],
            funcs: [],
            parts: [{ type: 'window', mainId: 'hm-rpc.0.W.1.STATE', states: [] }],
        },
        {
            id: 'hm-rpc.0.X',
            name: 'Flur.Fenster',
            objectType: 'device',
            rooms: [],
            funcs: ['Verschluss'],
            parts: [{ type: 'window', mainId: 'hm-rpc.0.X.1.STATE', states: [] }],
        },
        {
            id: 'hm-rpc.0.Y',
            name: 'Kueche.Fenster',
            objectType: 'device',
            rooms: [],
            funcs: ['Verschluss'],
            parts: [{ type: 'window', mainId: 'hm-rpc.0.Y.1.STATE', states: [] }],
        },
        // A heating manifold: one channel per room, the device itself in none.
        {
            id: 'hm-rpc.0.V',
            name: 'Fussbodenheizung',
            objectType: 'device',
            rooms: ['Bad', 'Kind'],
            funcs: ['Heizung'],
            parts: [
                { type: 'valve', mainId: 'hm-rpc.0.V.1.LEVEL', states: [] },
                { type: 'valve', mainId: 'hm-rpc.0.V.2.LEVEL', states: [] },
                { type: 'valve', mainId: 'hm-rpc.0.V.3.LEVEL', states: [] },
            ],
        },
    ];
    // Function members for the fixture's X/Y windows: both Verschluss (X directly, Y by learning needs two).
    eobjects.find((x) => x._id === 'enum.functions.close').common.members.push('hm-rpc.0.Y.1');
    const ectx = R.buildRecipeContext(Object.fromEntries(eobjects.map((x) => [x._id, x])), { devices: edevices });
    eq('rooms: a flat and a nested enum of one name are one room', ectx.rooms.filter((r) => r === 'Bad').length, 1);
    const plan = R.roomPlan(roomRecipe, ectx, 'Bad');
    eq(
        'room plan: groups from the function enums (in enum order), name, learned type and the rest',
        plan.groups.map((g) => [g.key, g.items.map((c) => c.id)]),
        [
            ['fn:Verschluss', ['hm-rpc.0.W.1.STATE']],
            ['fn:Heizung', ['hm-rpc.0.S.1.STATE', 'hm-rpc.0.V.2.LEVEL']],
            ['fn:Licht', ['hm-rpc.0.L.1.STATE', 'hm-rpc.0.K.1.STATE']],
            ['rest', ['0_userdata.0.Pool.ph']],
        ],
    );
    eq('room plan: rows carry their heading', plan.groups[2].items[0].group, 'Licht');
    eq('room plan: a rest state named by its parent', plan.groups[3].items[0].name, 'Pool ph');
    const page = R.roomRecipeFor(roomRecipe, ectx, 'Bad');
    const r = R.resolveRecipe(page, ectx, { room: 'Bad' });
    const ids = r.sections.flatMap((x) => x.slots).flatMap((x) => x.chosen);
    eq(
        'room page: every row on the page',
        [
            'hm-rpc.0.L.1.STATE',
            'hm-rpc.0.K.1.STATE',
            'hm-rpc.0.S.1.STATE',
            'hm-rpc.0.W.1.STATE',
            '0_userdata.0.Pool.ph',
        ].every((id) => ids.includes(id)),
        true,
    );
}

console.log('room page: status band and lists');
{
    const st = (name, id) => ({ name, id });
    const objs = {};
    const devs = [];
    const members = [];
    const state = (id, common) => (objs[id] = { _id: id, type: 'state', common });
    const logged = { custom: { 'influxdb.0': { enabled: true } } };
    /** One device `x.0.<key>` with one part; `extra`: further states by slot name. */
    const dev = (room, key, name, type, common = {}, extra = {}, fn) => {
        const id = `x.0.${room}${key}`;
        const main = `${id}.1.V`;
        state(main, { type: 'boolean', write: true, ...common });
        const states = [st('SET', main), st('UNREACH', `${id}.0.UNREACH`)];
        for (const [slot, c] of Object.entries(extra)) {
            state(`${id}.1.${slot}`, { type: 'number', ...c });
            states.push(st(slot, `${id}.1.${slot}`));
        }
        devs.push({
            id,
            name: `${room}.${name}`,
            objectType: 'device',
            rooms: [room],
            funcs: [],
            parts: [{ type, mainId: main, states }],
        });
        members.push([room, id]);
        if (fn)
            (objs[`enum.functions.${fn}`] ??= {
                _id: `enum.functions.${fn}`,
                type: 'enum',
                common: { name: fn, members: [] },
            }).common.members.push(main);
        return main;
    };
    const num = { type: 'number', min: 0, max: 100 };
    const wall = (room) =>
        dev(
            room,
            'T',
            'Wandthermostat',
            'thermostat',
            { type: 'number' },
            {
                ACTUAL: { unit: '°C', ...logged },
                HUMIDITY: { unit: '% rF', ...logged },
            },
        );
    // A big room: lights, shutters, three contacts, a TV plug, smoke.
    wall('Wohnen');
    for (const n of ['Decke', 'Traeger', 'Wand']) dev('Wohnen', n, `Licht.${n}`, 'light', {}, {}, 'Licht');
    const led = dev('Wohnen', 'LED', 'LEDStreifen', 'hue', num, { DIMMER: { ...num, write: true } }, 'Licht');
    for (const n of ['links', 'rechts', 'mitte']) dev('Wohnen', `R${n}`, `Rolladen.Terrasse.${n}`, 'blind', num);
    for (const n of ['links', 'rechts']) dev('Wohnen', `F${n}`, `Fenster.Kontakt.${n}`, 'window', { write: false });
    dev('Wohnen', 'FT', 'Fenster.Fensterkontakt', 'window', { write: false });
    dev('Wohnen', 'TV', 'TV', 'socket', {}, { ELECTRIC_POWER: { unit: 'W' } }, 'Energie');
    dev('Wohnen', 'P', 'Praesenzmelder', 'motion', { write: false });
    dev('Wohnen', 'S', 'Rauchmelder', 'fireAlarm', { write: false });
    // A small one with a thermostat, no shutter; its heating relay only reports.
    wall('WC');
    dev('WC', 'L', 'Licht', 'light', {}, {}, 'Licht');
    const relay = dev('WC', 'H', 'Heizung', 'socket', {}, {}, 'Heizung');
    dev('WC', 'F', 'Fenster', 'window', { write: false });
    // No thermostat: the valve is switched here. No window contact.
    dev('Kueche', 'L', 'Licht', 'light', {}, {}, 'Licht');
    const valve = dev('Kueche', 'V', 'Fußbodenheizung', 'valve', {}, {}, 'Heizung');
    // One device only.
    dev('Dach', 'L', 'Licht', 'light', {}, {}, 'Licht');
    // Media, no lights.
    dev('Musik', 'M', 'Echo', 'media', { type: 'boolean' }, { STATE: { type: 'boolean' } });
    // More than one screen holds.
    for (let i = 1; i <= 16; i++) dev('Halle', `L${i}`, `Licht.Reihe${i}`, 'light', {}, {}, 'Licht');
    for (const room of new Set(members.map(([r]) => r)))
        objs[`enum.rooms.${room}`] = {
            _id: `enum.rooms.${room}`,
            type: 'enum',
            common: { name: room, members: members.filter(([r]) => r === room).map(([, id]) => id) },
        };
    const c = R.buildRecipeContext(objs, { devices: devs, lang: 'de' });
    const G = { cols: 104, rows: 36, rowHeight: 20, gap: 8, fontScale: 1.3, width: 1878, colWidth: 10, tabletRows: 26 };
    const build = (room, off, grid = G) => {
        const rec = R.roomRecipeFor(roomRecipe, c, room);
        return R.buildRecipePage(rec, R.resolveRecipe(rec, c, { room }), c, grid, { off: new Set(off ?? []) });
    };
    const titles = (p) => p.widgets.map((w) => w.title);
    const byTitle = (p, t) => p.widgets.find((w) => w.title === t);
    /** Every row of the page covers the full width without gap or overlap. */
    const tight = (p) => {
        const width = Math.max(...p.widgets.map((w) => w.gridPos.x + w.gridPos.w));
        const byY = new Map();
        p.widgets.forEach((w) => byY.set(w.gridPos.y, [...(byY.get(w.gridPos.y) ?? []), w.gridPos]));
        let y = 0;
        for (const [top, row] of [...byY].sort((a, b) => a[0] - b[0])) {
            let x = 0;
            for (const g of row.sort((a, b) => a.x - b.x)) {
                if (g.x !== x || g.h !== row[0].h) return false;
                x += g.w;
            }
            if (x !== width || top !== y) return false;
            y += row[0].h;
        }
        return y === p.rowsUsed;
    };

    const big = build('Wohnen');
    eq('big room: the blocks in order', titles(big), [
        'Temperatur',
        'Feuchte',
        'Fenster',
        'Licht an',
        'Bewegung',
        'Störungen',
        'Licht',
        'Fenster & Rollläden',
        'Heizung',
        'Klimaverlauf',
        'Weitere Geräte',
    ]);
    eq('big room: ends with the tablet screen', big.rowsUsed, 26);
    eq(
        'page never wider than a 1280 px tablet can shrink',
        Math.max(...big.widgets.map((w) => w.gridPos.x + w.gridPos.w)) * 18 + 8 <= 1600,
        true,
    );
    eq('three contacts: one figure', byTitle(big, 'Fenster').type, 'statusoverview');
    const shutters = byTitle(big, 'Fenster & Rollläden').options;
    eq(
        'shutter rows by name, each with its window',
        shutters.entries.map((e) => [e.label, e.subDps?.[0].id]),
        [
            ['Terrasse links', 'x.0.WohnenFlinks.1.V'],
            ['Terrasse mitte', undefined],
            ['Terrasse rechts', 'x.0.WohnenFrechts.1.V'],
        ],
    );
    eq('shutters: group buttons', shutters.groupActionType, 'shutter');
    const lamps = byTitle(big, 'Licht').options;
    eq('lights only: group switch', lamps.groupActionType, 'switch');
    const strip = lamps.entries.find((e) => e.label === 'LED Streifen');
    eq(
        'a colour light is dimmed, its hue left alone',
        [strip.id, strip.displayType, strip.id === led],
        ['x.0.WohnenLED.1.DIMMER', 'slider', false],
    );
    eq(
        'label: umlaut',
        lamps.entries.some((e) => e.label === 'Träger'),
        true,
    );
    const tv = byTitle(big, 'Weitere Geräte').options.entries.find((e) => e.label === 'TV');
    eq(
        'a metering plug shows its power, no switch',
        [tv.id, tv.displayType, tv.writable],
        ['x.0.WohnenTV.1.ELECTRIC_POWER', 'value', false],
    );
    eq('unreachable from the detected state', JSON.stringify(lamps.entries[0].conditions).includes('.0.UNREACH'), true);
    eq('chart: one decimal on the widget', byTitle(big, 'Klimaverlauf').options.decimals, 1);
    eq(
        'each row starts a block on narrow screens',
        big.widgets.filter((w) => w.tabletBandCols === 2).map((w) => w.title),
        ['Licht', 'Heizung'],
    );

    const wc = build('WC');
    eq('small room: the thermostat beside the list, the history below', titles(wc), [
        'Temperatur',
        'Feuchte',
        'Fenster',
        'Störungen',
        'Licht & Heizung',
        'Heizung',
        'Klimaverlauf',
    ]);
    eq('one contact: its own tile', byTitle(wc, 'Fenster').type, 'windowcontact');
    const rowOf = (p, id) => p.widgets.flatMap((w) => w.options.entries ?? []).find((e) => e.id === id);
    eq(
        'heating relay beside a thermostat only reports',
        [rowOf(wc, relay).displayType, rowOf(wc, relay).writable],
        ['states', false],
    );
    const kitchen = build('Kueche');
    eq(
        'no thermostat: the valve can be switched',
        [rowOf(kitchen, valve).displayType, rowOf(kitchen, valve).writable],
        ['switch', undefined],
    );
    eq('one device: status and one plain list', titles(build('Dach')), ['Störungen', 'Licht']);
    eq('one device: no giant boxed row', byTitle(build('Dach'), 'Licht').options.rowStyle, undefined);
    const music = build('Musik');
    const bar = music.widgets.at(-1);
    eq(
        'media: a bar over the full width',
        [bar.type, bar.layout, bar.gridPos.x, bar.gridPos.h],
        ['mediaplayer', 'compact', 0, 3],
    );
    const hall = build('Halle');
    eq('too much for a screen: longer page, rows keep their height', hall.rowsUsed > 26, true);

    for (const room of c.rooms) eq(`${room}: no gap, rows level`, tight(build(room)), true);
    eq(
        'switched off: the thermostat leaves its place',
        [titles(build('WC', ['heating'])).includes('Heizung'), tight(build('WC', ['heating']))],
        [false, true],
    );
    eq(
        'switched off: no status band',
        build('WC', ['temperature', 'humidity', 'windows', 'alerts']).widgets[0].title,
        'Licht & Heizung',
    );
    eq(
        'switched off: everything',
        build('WC', ['temperature', 'humidity', 'windows', 'alerts', 'lights', 'heating', 'chart']).widgets.length,
        0,
    );
    // The note on the tab is enough to build the same page again.
    const print = (p) => R.pageFingerprint(p.widgets, p.groupDefs);
    const rebuilt = (recipe, resolved, page, choice = {}) => {
        const o = JSON.parse(JSON.stringify(R.recipeOrigin(roomRecipe, resolved, choice, print(page))));
        const again = R.resolveRecipe(recipe, c, { room: o.room, picks: o.slots });
        return [o, R.buildRecipePage(recipe, again, c, G, { off: new Set(o.off ?? []) })];
    };
    for (const room of c.rooms) {
        const rec = R.roomRecipeFor(roomRecipe, c, room);
        const [o, page] = rebuilt(rec, R.resolveRecipe(rec, c, { room }), build(room));
        eq(
            `${room}: rebuilt from its note, the same page`,
            [o.id, o.room, print(page) === o.print],
            ['room', room, true],
        );
    }
    {
        const rec = R.roomRecipeFor(roomRecipe, c, 'Wohnen');
        const picks = { lights: ['x.0.WohnenDecke.1.V'] };
        const res = R.resolveRecipe(rec, c, { room: 'Wohnen', picks });
        const off = new Set(['chart']);
        const page = R.buildRecipePage(rec, res, c, G, { off });
        const [o, again] = rebuilt(rec, res, page, { picks, off });
        eq('note: the choices of the user', [o.slots.lights, o.picked, o.off], [picks.lights, ['lights'], ['chart']]);
        eq('rebuilt with the choices of the user', print(again) === o.print, true);
        const copy = JSON.parse(JSON.stringify(page));
        copy.widgets.forEach((w) => (w.id = `copy-${w.id}`));
        eq('fingerprint: fresh ids are no change', print(copy) === o.print, true);
        copy.widgets[0].title = 'Mine';
        eq('fingerprint: an edited widget is one', print(copy) === o.print, false);
        const group = (n) => ({ g: [{ id: `c${n}`, type: 'value', title: 'A', options: {} }] });
        const host = [{ id: 'h', type: 'group', title: '', options: { defId: 'g' } }];
        eq(
            'fingerprint: group children, ids aside',
            R.pageFingerprint(host, group(1)) === R.pageFingerprint(host, group(2)),
            true,
        );
        const other = group(1);
        other.g[0].title = 'B';
        eq(
            'fingerprint: an edited child is a change',
            R.pageFingerprint(host, group(1)) === R.pageFingerprint(host, other),
            false,
        );
        const published = R.mergeRemoteRecipes({ recipes: R.recipes }, []).recipes;
        eq(
            'template fingerprint: shipped = published copy',
            published
                .filter((r) => R.recipeRevision(r) !== R.recipeRevision(R.recipes.find((x) => x.id === r.id)))
                .map((r) => r.id),
            [],
        );
        eq(
            'template fingerprint: a changed one differs',
            R.recipeRevision({ ...roomRecipe, icon: 'X' }) === R.recipeRevision(roomRecipe),
            false,
        );
    }
    const coarse = {
        cols: 62,
        rows: 22,
        rowHeight: 20,
        gap: 10,
        fontScale: 1,
        width: 1248,
        colWidth: 20,
        tabletRows: 24,
    };
    eq(
        'another grid: fits it as well',
        [tight(build('Wohnen', [], coarse)), build('Wohnen', [], coarse).rowsUsed],
        [true, 24],
    );
}

console.log('updating a page from a newer template');
{
    const widget = (id, title, extra = {}) => ({
        id,
        type: 'value',
        title,
        datapoint: '',
        gridPos: { x: 0, y: 0, w: 30, h: 2 },
        ...extra,
    });
    const recipe = { id: 'a', title: 'A', kind: 'topic', sections: [] };
    const rev = R.recipeRevision(recipe);
    const widgets = [widget('w1', 'One')];
    const note = { id: 'a', rev: 'old', made: '2026-12-27', slots: {}, print: R.pageFingerprint(widgets, {}) };
    const tab = (id, patch = {}) => ({ id, name: id, widgets, recipe: note, ...patch });
    const found = R.findRecipeUpdates(
        [
            {
                id: 's',
                name: 'S',
                tabs: [
                    tab('stale'),
                    tab('edited', { widgets: [widget('w1', 'Mine')] }),
                    tab('current', { recipe: { ...note, rev } }),
                    tab('skipped', { recipe: { ...note, skip: rev } }),
                    tab('skippedOlder', { recipe: { ...note, skip: 'older' } }),
                    tab('byHand', { recipe: undefined }),
                    tab('withdrawn', { recipe: { ...note, id: 'gone' } }),
                    tab('locked', { pinProtected: true }),
                ],
            },
        ],
        [recipe],
        {},
    );
    eq(
        'offered: older version only',
        found.map((u) => [u.tabId, u.changed, u.skipped]),
        [
            ['stale', false, false],
            ['edited', true, false],
            ['skipped', false, true],
            ['skippedOlder', false, false],
        ],
    );
    eq('columns of the section', found[0].cols, 30);

    const slot = (id, patch = {}) => ({ id, label: id, widget: 'value', need: {}, ...patch });
    const page = {
        ...recipe,
        sections: [
            {
                id: 'x',
                title: 'x',
                slots: [
                    slot('one'),
                    slot('gone'),
                    slot('all', { many: true }),
                    slot('mine', { many: true }),
                    slot('twin', { same: 'one' }),
                    slot('fresh'),
                ],
            },
        ],
    };
    const res = (slotId, ...chosen) => ({
        slotId,
        status: 'found',
        chosen,
        candidates: chosen.map((id) => ({ id })),
        warnings: [],
    });
    const now = {
        recipeId: 'a',
        sections: [
            {
                sectionId: 'x',
                slots: [
                    res('one', 'b'),
                    res('gone', 'c'),
                    res('all', 'l1', 'l2', 'l3'),
                    res('mine', 'm1', 'm2'),
                    res('fresh', 'f'),
                ],
            },
        ],
        summary: {},
    };
    eq(
        'datapoints: kept while they exist, a whole kind searched again, own choice kept',
        R.updatePicks(
            page,
            now,
            {
                ...note,
                slots: { one: ['a'], gone: ['lost'], all: ['l1', 'l2'], mine: ['m1'], twin: ['a'], old: ['z'] },
                picked: ['mine'],
            },
            { objects: { a: {} }, instances: new Map() },
        ),
        { one: ['a'], mine: ['m1'] },
    );
    eq(
        'wizard: own answers over the new presets',
        R.updateAnswers(
            { ...recipe, wizard: { steps: [], answers: { p: { price: 1, fee: 2 }, q: { n: 1 } } } },
            { ...note, answers: { p: { price: 9 } } },
        ),
        { p: { price: 9, fee: 2 }, q: { n: 1 } },
    );
    const kept = R.keptWidgetIds(
        [widget('o1', 'One'), widget('o2', 'Old name', { datapoint: 'x.0.a' }), widget('o3', 'Gone')],
        [widget('n0', 'Added'), widget('n1', 'New name', { datapoint: 'x.0.a' }), widget('n2', 'One')],
    );
    eq('the same widget keeps its id', [...kept].sort(), [
        ['n1', 'o2'],
        ['n2', 'o1'],
    ]);
    eq(
        'click actions left without their widget',
        R.countWidgetRefs(
            [{ options: { clickAction: { widgetId: 'o3' } } }, { list: [{ widgetId: 'o1' }] }],
            new Set(['o3']),
        ),
        1,
    );
}

console.log('period windows');
{
    // A Wednesday, 10 Dec 2025, 15:30 local time.
    const now = new Date(2025, 11, 10, 15, 30);
    const d = (ms) => {
        const x = new Date(ms);
        return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`;
    };
    const w = (p) => {
        const r = R.periodWindow(p, now);
        return [d(r.start), d(r.end)];
    };
    eq('today', w('today'), ['2025-12-10', '2025-12-11']);
    eq('yesterday', w('yesterday'), ['2025-12-9', '2025-12-10']);
    eq('week starts on Monday', w('week'), ['2025-12-8', '2025-12-15']);
    eq('last week', w('lastWeek'), ['2025-12-1', '2025-12-8']);
    eq('month', w('month'), ['2025-12-1', '2026-1-1']);
    eq('last month', w('lastMonth'), ['2025-11-1', '2025-12-1']);
    eq('year', w('year'), ['2025-1-1', '2026-1-1']);
    eq('last year', w('lastYear'), ['2024-1-1', '2025-1-1']);
    const r = R.periodWindow('rate', now);
    eq('rate: the last 15 minutes up to now', [r.end - r.start, r.end], [15 * 60_000, now.getTime()]);
    eq(
        'a Sunday belongs to the week before it',
        R.periodWindow('week', new Date(2025, 11, 14, 9)).start,
        new Date(2025, 11, 8).getTime(),
    );
}

console.log('generated tiles');
{
    const tileRecipe = {
        id: 'tiles',
        kind: 'topic',
        title: 'T',
        sections: [
            {
                id: 's',
                title: 'S',
                slots: [
                    {
                        id: 'gt',
                        label: 'Gas heute',
                        need: { kind: 'meter', medium: 'gas' },
                        derive: 'delta:today',
                        widget: 'value',
                    },
                    {
                        id: 'wt',
                        label: 'Wasser heute',
                        need: { kind: 'meter', medium: 'water' },
                        derive: 'delta:today',
                        widget: 'value',
                    },
                    {
                        id: 'wm',
                        label: 'Wasser Monat',
                        need: { kind: 'meter', medium: 'water' },
                        derive: 'delta:month',
                        widget: 'value',
                    },
                    {
                        id: 'gy',
                        label: 'Gas gestern',
                        need: { kind: 'meter', medium: 'gas' },
                        derive: 'delta:today',
                        period: 'yesterday',
                        widget: 'value',
                    },
                    {
                        id: 'ei',
                        label: 'Bezug heute',
                        need: { kind: 'meter', medium: 'electricity', flow: 'import' },
                        derive: 'delta:today',
                        widget: 'value',
                    },
                ],
            },
        ],
    };
    const page = R.buildRecipePage(tileRecipe, R.resolveRecipe(tileRecipe, ctx), ctx, {
        cols: 90,
        rows: 40,
        rowHeight: 20,
        gap: 8,
    });
    const tile = (title) => page.widgets.find((w) => w.title === title);
    const pick = (w) => [w.type, w.datapoint, w.options.periodValue, w.options.unit, w.options.valueFactor ?? 1];
    eq('gas today: the counter, today, m³', pick(tile('Gas heute')), [
        'value',
        '0_userdata.0.Gas.Zaehlerstand',
        'today',
        ' m³',
        1,
    ]);
    eq('water today in litres', pick(tile('Wasser heute')), [
        'value',
        '0_userdata.0.Wasser.Zaehlerstand',
        'today',
        ' l',
        1000,
    ]);
    eq('water month stays m³', pick(tile('Wasser Monat')), [
        'value',
        '0_userdata.0.Wasser.Zaehlerstand',
        'month',
        ' m³',
        1,
    ]);
    eq('yesterday from the slot', tile('Gas gestern').options.periodValue, 'yesterday');
    eq('Wh counter in kWh', pick(tile('Bezug heute')), [
        'value',
        'sehybrid.0.meter.1.mImportedWh',
        'today',
        ' kWh',
        0.001,
    ]);
    eq('five tiles in one row up to the right edge', page.widgets.map((w) => w.gridPos.x + w.gridPos.w).at(-1), 90);
}

console.log('computed rate ("Jetzt" without a rate state)');
{
    const rateSlot = (id, label, need) => ({ id, label, need, derive: 'rate', widget: 'value' });
    const rateRecipe = {
        id: 'rate',
        kind: 'topic',
        title: 'R',
        sections: [
            {
                id: 's',
                title: 'S',
                slots: [
                    rateSlot('gn', 'Gas jetzt', { kind: 'meter', medium: 'gas' }),
                    rateSlot('in', 'Bezug jetzt', { kind: 'meter', medium: 'electricity', flow: 'import' }),
                ],
            },
        ],
    };
    const res = R.resolveRecipe(rateRecipe, ctx);
    const page = R.buildRecipePage(rateRecipe, res, ctx, { cols: 90, rows: 40, rowHeight: 20, gap: 8 });
    const tile = (title) => page.widgets.find((w) => w.title === title);
    const pick = (w) => [w.datapoint, w.options.periodValue, w.options.unit, w.options.valueFactor ?? 1];
    eq('a rate state next to the counter is used as is', pick(tile('Gas jetzt')), [
        meters.find((x) => x.id === '0_userdata.0.Gas.Zaehlerstand').rateId,
        undefined,
        tile('Gas jetzt').options.unit,
        1,
    ]);
    eq('no rate state: computed from the Wh counter, in W', pick(tile('Bezug jetzt')), [
        'sehybrid.0.meter.1.mImportedWh',
        'rate',
        ' W',
        1,
    ]);
    eq('nothing skipped', page.skipped, []);

    // A water counter without its flow state: computed, m³ per hour shown as l/min.
    const noFlow = { ...objects };
    delete noFlow['0_userdata.0.Wasser.Durchfluss_l_min'];
    const ctx2 = R.buildRecipeContext(noFlow);
    const waterRecipe = {
        ...rateRecipe,
        sections: [
            { id: 's', title: 'S', slots: [rateSlot('wn', 'Wasser jetzt', { kind: 'meter', medium: 'water' })] },
        ],
    };
    const w = R.buildRecipePage(waterRecipe, R.resolveRecipe(waterRecipe, ctx2), ctx2, {
        cols: 90,
        rows: 40,
        rowHeight: 20,
        gap: 8,
    }).widgets[0];
    eq('no flow state: water computed in l/min', pick(w), [
        '0_userdata.0.Wasser.Zaehlerstand',
        'rate',
        ' l/min',
        1000 / 60,
    ]);
}

console.log('presence');
{
    const pst = (id, name, role = 'indicator', write = false) => st(id, { name, type: 'boolean', role, write });
    const objs = Object.fromEntries(
        [
            pst('0_userdata.0.Anwesenheit.Hermann.anwesend', 'Hermann zu Hause'),
            pst('0_userdata.0.Anwesenheit.Margarete.anwesend', 'Margarete zu Hause'),
            pst('0_userdata.0.Anwesenheit.Jemand', 'Hermann oder Margarete zu Hause'),
            pst('0_userdata.0.Anwesenheit.Parameter.TuerPflicht', 'Gehen nur nach Tür', 'switch', true),
            pst('hm-rega.0.4711', 'Lisa anwesend', 'state', true),
            pst('hm-rpc.1.ABC.1.PRESENCE_DETECTION_STATE', 'Flur Präsenz', 'sensor.motion'),
            pst('javascript.0.Anwesenheitserkennung.Kueche.Anwesenheit_erkannt', 'Küche', 'state', true),
            pst('javascript.0.scriptEnabled.Basis.Anwesenheit.Kueche', 'Skript', 'switch.active', true),
        ].map((o) => [o._id, o]),
    );
    eq(
        'persons: by leaf or by name; no summary, setting, motion detector or room',
        R.findPresence(objs).map((p) => [p.name, p.id]),
        [
            ['Hermann', '0_userdata.0.Anwesenheit.Hermann.anwesend'],
            ['Lisa', 'hm-rega.0.4711'],
            ['Margarete', '0_userdata.0.Anwesenheit.Margarete.anwesend'],
        ],
    );
    const rec = {
        id: 'p',
        kind: 'overview',
        title: 'P',
        sections: [
            {
                id: 's',
                title: 'S',
                slots: [{ id: 'who', label: 'Wer', need: { kind: 'presence' }, many: true, widget: 'list' }],
            },
        ],
    };
    const pctx = R.buildRecipeContext(objs, { devices: [] });
    const w = R.buildRecipePage(rec, R.resolveRecipe(rec, pctx), pctx, { cols: 90, rows: 40, rowHeight: 20, gap: 8 })
        .widgets[0];
    eq(
        'presence list: one states row per person (found by id before found by name)',
        [w.type, w.options.entries.map((e) => [e.label, e.displayType, e.states.map((x) => x.label).join('/')])],
        [
            'list',
            [
                ['Hermann', 'states', 'zu Hause/unterwegs'],
                ['Margarete', 'states', 'zu Hause/unterwegs'],
                ['Lisa', 'states', 'zu Hause/unterwegs'],
            ],
        ],
    );
}

console.log('outdoor');
{
    const dev = (id, name, rooms, humid) => ({
        id,
        name,
        rooms,
        parts: [
            {
                type: 'temperature',
                mainId: `${id}.TEMP`,
                states: [{ name: 'ACTUAL', id: `${id}.TEMP` }, ...(humid ? [{ name: 'SECOND', id: `${id}.HUM` }] : [])],
            },
        ],
    });
    const octx = R.buildRecipeContext(
        {},
        {
            devices: [
                dev('hm.1', 'Wohnzimmer Thermometer', ['Wohnzimmer'], true),
                dev('hm.2', 'Garten Bodensensor', ['Garten'], false),
                dev('hm.3', 'Temperaturfühler', ['Außen'], true),
                dev('alias.0.T', 'Temperaturfühler', ['Außen'], true),
            ],
        },
    );
    const rec = {
        id: 'o',
        kind: 'overview',
        title: 'O',
        sections: [
            {
                id: 's',
                title: 'S',
                slots: [
                    {
                        id: 'out',
                        label: 'Außen',
                        need: { kind: 'device', types: ['temperature'], where: 'outdoor' },
                        widget: 'device',
                    },
                ],
            },
        ],
    };
    const r = slot(R.resolveRecipe(rec, octx), 'out');
    eq(
        'outdoor: not inside; Außen with humidity first, its alias after it, the garden last',
        r.candidates.map((c) => c.id),
        ['hm.3.TEMP', 'alias.0.T.TEMP', 'hm.2.TEMP'],
    );
    eq('outdoor: the plain Außen sensor is chosen', r.chosen, ['hm.3.TEMP']);
}

console.log('security, system and network pages');
{
    const st = (type, extra = {}) => ({ type: 'state', common: { type, ...extra } });
    const objs = {
        'system.adapter.unifi.0': inst('unifi.0'),
        'system.adapter.javascript.0': inst('javascript.0'),
        'unifi.0.default.health.www.latency': st('number', { unit: 'ms' }),
        'unifi.0.default.health.wan.rx_bytes-r': st('number', {
            custom: { 'influxdb.0': { enabled: true } },
        }),
        'unifi.0.default.health.wan.tx_bytes-r': st('number', {
            custom: { 'influxdb.0': { enabled: true } },
        }),
        'unifi.0.default.health.wlan.num_user': st('number'),
        'hm.W1.1.STATE': st('boolean'),
        'hm.W2.1.STATE': st('number'),
        'hm.S1.1.STATE': st('boolean'),
        'hm.F1.1.STATE': st('number'),
    };
    const part = (type, id, lowbat) => ({
        type,
        mainId: id,
        states: lowbat ? [{ name: 'LOWBAT', id: lowbat }] : [],
    });
    const devs = [
        {
            id: 'hm.W1',
            name: 'Küche Fenster',
            rooms: ['Küche'],
            parts: [part('window', 'hm.W1.1.STATE', 'hm.W1.0.LOWBAT')],
        },
        { id: 'hm.W2', name: 'Bad Fenster', rooms: ['Bad'], parts: [part('windowTilt', 'hm.W2.1.STATE')] },
        { id: 'hm.W3', name: 'Keller Fenster', rooms: [], parts: [part('window', 'hm.W3.1.STATE')] },
        { id: 'hm.S1', name: 'Flur Rauchmelder', rooms: ['Bad'], parts: [part('fireAlarm', 'hm.S1.1.STATE')] },
        { id: 'hm.F1', name: 'Keller Wassermelder', rooms: [], parts: [part('floodAlarm', 'hm.F1.1.STATE')] },
        {
            id: 'hm.T1',
            name: 'Bad Wandthermostat',
            rooms: ['Bad'],
            parts: [part('thermostat', 'hm.T1.1.SET'), part('windowTilt', 'hm.T1.1.WINDOW_STATE')],
        },
    ];
    const sctx = R.buildRecipeContext(objs, { devices: devs });
    sctx.rooms.push('Bad', 'Küche');
    const grid = { cols: 90, rows: 40, rowHeight: 20, gap: 8 };
    eq(
        'adapterState: * matches the site',
        R.adapterState(sctx, 'unifi.0', '*.health.www.latency'),
        'unifi.0.default.health.www.latency',
    );
    eq('adapterState: missing', R.adapterState(sctx, 'unifi.0', '*.health.www.xput_down'), undefined);

    const rec = (slots) => ({ id: 'x', kind: 'topic', title: 'X', sections: [{ id: 's', title: 'S', slots }] });
    const U = { kind: 'adapter', adapters: ['unifi'] };
    const net = rec([
        {
            id: 'lat',
            label: 'Latenz',
            need: U,
            state: '*.health.www.latency',
            widget: 'value',
            options: { decimals: 0 },
        },
        { id: 'gone', label: 'Speed', need: U, state: '*.health.www.xput_down', widget: 'value' },
        {
            id: 'd',
            label: 'Down',
            need: U,
            state: '*.health.wan.rx_bytes-r',
            widget: 'chart',
            merge: 'w',
            options: { valueFactor: 0.000008, unit: 'Mbit/s' },
        },
        { id: 'u', label: 'Up', need: U, state: '*.health.wan.tx_bytes-r', widget: 'chart', merge: 'w' },
        { id: 'c', label: 'Clients', need: U, state: '*.health.wlan.num_user', widget: 'chart' },
    ]);
    const nres = R.resolveRecipe(net, sctx);
    eq('state slot: an instance without the state is no candidate', slot(nres, 'gone').status, 'missing');
    const npage = R.buildRecipePage(net, nres, sctx, grid);
    eq(
        'state slots: a tile, one chart of two recorded series, the unrecorded chart skipped',
        [
            npage.widgets.map((w) => [w.type, w.datapoint]),
            npage.widgets[1].options.echartSeries.map((x) => [x.datapointId, x.valueFactor ?? 1]),
            npage.skipped,
        ],
        [
            [
                ['value', 'unifi.0.default.health.www.latency'],
                ['echart', 'unifi.0.default.health.wan.rx_bytes-r'],
            ],
            [
                ['unifi.0.default.health.wan.rx_bytes-r', 0.000008],
                ['unifi.0.default.health.wan.tx_bytes-r', 1],
            ],
            [{ slotId: 'c', reason: 'no-history' }],
        ],
    );

    const lists = rec([
        {
            id: 'win',
            label: 'Fenster',
            need: { kind: 'device', types: ['window', 'windowTilt'] },
            many: true,
            groupBy: 'room',
            widget: 'list',
        },
        {
            id: 'al',
            label: 'Melder',
            need: { kind: 'device', types: ['fireAlarm', 'floodAlarm'] },
            many: true,
            widget: 'list',
        },
    ]);
    const lpage = R.buildRecipePage(lists, R.resolveRecipe(lists, sctx), sctx, grid);
    const [win, al] = lpage.widgets;
    eq(
        'windows grouped by room in enum order, no room last, no thermostat; one contact mapping',
        win.options.entries.map((e) =>
            e.divider
                ? `# ${e.dividerLabel}`
                : `${e.label} ${e.displayType}/${e.contactPreset}/${e.contactValuesOpen ?? ''}`,
        ),
        [
            '# Bad',
            'Fenster contact/custom/true,2,3,4,5,6,7',
            '# Küche',
            'Fenster contact/custom/true,2,3,4,5,6,7',
            '# Ohne Raum',
            'Keller Fenster contact/custom/true,2,3,4,5,6,7',
        ],
    );
    eq(
        'conditions: low battery yellow, open red',
        win.options.entries.find((e) => e.id === 'hm.W1.1.STATE').conditions.map((c) => [c.id, c.color]),
        [
            ['c-lowbat', 'var(--accent-yellow)'],
            ['c-open', 'var(--accent-red)'],
        ],
    );
    eq(
        'alarm rows: states ALARM / quiet, numeric water from 1 up',
        al.options.entries.map((e) => [e.displayType, e.states[0].label, e.states[0].op ?? '=']),
        [
            ['states', 'Wasser erkannt', '>='],
            ['states', 'ALARM', '='],
        ],
    );

    // Columns: a long room-grouped list is cut between rooms so both columns end level.
    {
        const rooms = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8'];
        const many = rooms.flatMap((room, i) =>
            [0, 1].map((k) => ({
                id: `w.${i}.${k}`,
                name: `${room} Fenster ${k}`,
                rooms: [room],
                parts: [part('window', `w.${i}.${k}.STATE`)],
            })),
        );
        const cctx = R.buildRecipeContext({}, { devices: many });
        cctx.rooms.push(...rooms);
        const crec = {
            id: 'c',
            kind: 'topic',
            title: 'C',
            sections: [
                {
                    id: 's',
                    title: 'S',
                    header: false,
                    layout: 'columns',
                    columns: 2,
                    slots: [
                        {
                            id: 'win',
                            label: 'Fenster',
                            need: { kind: 'device', types: ['window'] },
                            many: true,
                            groupBy: 'room',
                            widget: 'list',
                        },
                    ],
                },
            ],
        };
        const cpage = R.buildRecipePage(crec, R.resolveRecipe(crec, cctx), cctx, { ...grid, fontScale: 1.3 });
        const parts = cpage.widgets.map((w) => ({
            x: w.gridPos.x,
            bottom: w.gridPos.y + w.gridPos.h,
            rooms: w.options.entries.filter((e) => e.divider).map((e) => e.dividerLabel),
        }));
        eq(
            'columns: one long list in two parts side by side, cut between rooms, all rooms once',
            [parts.length, parts[0].x, parts[1].x > 0, parts.flatMap((p) => p.rooms)],
            [2, 0, true, rooms],
        );
        eq('columns: both end within two rows', Math.abs(parts[0].bottom - parts[1].bottom) <= 2, true);
    }

    eq(
        'room labels: words apart, umlauts, names that read well stay',
        ['BueroMargarete', 'FlurEG', 'GaesteWC', 'Kueche', 'Keller Flur', 'Feuerraum', 'Michael', 'Quelle'].map((r) =>
            R.roomLabel(r, 'de'),
        ),
        ['Büro Margarete', 'Flur EG', 'Gäste WC', 'Küche', 'Keller Flur', 'Feuerraum', 'Michael', 'Quelle'],
    );
    eq(
        'device names: channel suffix and doubled name gone',
        R.shortName('Tuerklingelsensor 1 Tuerklingelsensor:1 1'),
        'Tuerklingelsensor 1',
    );

    // The network page from UniFi or from a FRITZ!Box: one slot, each adapter its own datapoint.
    {
        const network = R.recipes.find((r) => r.id === 'network');
        const fb = R.buildRecipeContext(
            {
                'system.adapter.tr-064.0': inst('tr-064.0'),
                'tr-064.0.states.wanReceiveRate': st('number', { unit: 'B/s' }),
                'tr-064.0.states.wanSendRate': st('number', { unit: 'B/s' }),
                'tr-064.0.states.wanDownstreamMax': st('number', { unit: 'bit/s' }),
                'tr-064.0.states.wanUpstreamMax': st('number', { unit: 'bit/s' }),
                'tr-064.0.states.wanLinkStatus': st('string'),
                'tr-064.0.states.externalIP': st('string'),
            },
            { devices: [] },
        );
        const fres = R.resolveRecipe(network, fb);
        const fpage = R.buildRecipePage(network, fres, fb, grid);
        const tiles = fpage.widgets.filter((w) => w.type === 'value');
        eq(
            'network on a FRITZ!Box: the six router tiles, rates in Mbit/s, the line in Mbit/s',
            tiles.map((w) => [w.datapoint.replace('tr-064.0.states.', ''), w.options.valueFactor ?? 1]),
            [
                ['wanReceiveRate', 0.000008],
                ['wanSendRate', 0.000008],
                ['wanDownstreamMax', 0.000001],
                ['wanUpstreamMax', 0.000001],
                ['wanLinkStatus', 1],
                ['externalIP', 1],
            ],
        );
        eq('network on a FRITZ!Box: the UniFi-only slots are missing', slot(fres, 'latency').status, 'missing');

        // "Searched for": what the missing slots looked for, so an empty page is not a mystery.
        const slotsOf = (recipe, ids) =>
            recipe.sections.flatMap((s) => s.slots).filter((s) => !ids || ids.includes(s.id));
        eq(
            'searchHints: UniFi not installed, the FRITZ!Box alternative is there',
            R.searchHints(slotsOf(network, ['latency', 'wan-down']), fb).map((h) => [h.adapter, h.instances, h.states]),
            [
                ['unifi', [], []],
                ['tr-064', ['tr-064.0'], ['states.wanReceiveRate']],
            ],
        );
        eq(
            'searchHints: UniFi running, the missing datapoints are named',
            R.searchHints(
                [
                    {
                        id: 'a',
                        label: 'A',
                        widget: 'value',
                        need: { kind: 'adapter', adapters: ['unifi'], state: '*.health.www.xput_down' },
                    },
                ],
                sctx,
            ),
            [{ kind: 'adapter', adapter: 'unifi', instances: ['unifi.0'], states: ['*.health.www.xput_down'] }],
        );
        eq(
            'searchHints: devices merged, meters and power one each',
            R.searchHints(
                [
                    { id: 'a', label: 'A', widget: 'x', need: { kind: 'device', types: ['window', 'windowTilt'] } },
                    { id: 'b', label: 'B', widget: 'x', need: [{ kind: 'device', types: ['door'] }, { kind: 'none' }] },
                    {
                        id: 'c',
                        label: 'C',
                        widget: 'x',
                        need: { kind: 'device', types: ['temperature'], where: 'outdoor' },
                    },
                    { id: 'd', label: 'D', widget: 'x', need: { kind: 'meter', medium: 'gas' } },
                    { id: 'e', label: 'E', widget: 'x', need: { kind: 'meter', medium: 'gas' } },
                    { id: 'f', label: 'F', widget: 'x', need: { kind: 'power', source: 'pv' } },
                    { id: 'g', label: 'G', widget: 'x', need: { kind: 'presence' } },
                ],
                fb,
            ),
            [
                { kind: 'device', types: ['window', 'windowTilt', 'door'], outdoor: false },
                { kind: 'device', types: ['temperature'], outdoor: true },
                { kind: 'meter', medium: 'gas', flow: undefined },
                { kind: 'power', source: 'pv' },
                { kind: 'presence' },
            ],
        );
        const upage = R.buildRecipePage(network, R.resolveRecipe(network, sctx), sctx, grid);
        eq(
            'network on UniFi: the same slot reads the UniFi datapoint with its factor',
            upage.widgets.filter((w) => w.type === 'value').map((w) => [w.datapoint, w.options.valueFactor ?? 1]),
            [
                ['unifi.0.default.health.wan.rx_bytes-r', 0.000008],
                ['unifi.0.default.health.wan.tx_bytes-r', 0.000008],
                ['unifi.0.default.health.wlan.num_user', 1],
                ['unifi.0.default.health.www.latency', 1],
            ],
        );
    }

    const scripts = R.recipes.find((r) => r.id === 'scripts');
    const spage = R.buildRecipePage(scripts, R.resolveRecipe(scripts, sctx), sctx, grid);
    eq(
        'scripts page: the script list, found through the javascript adapter',
        spage.widgets.map((w) => w.type),
        ['scriptstatus'],
    );
    const noJs = R.buildRecipeContext({}, { devices: [] });
    eq('scripts page: without javascript nothing found', R.resolveRecipe(scripts, noJs).summary.missing, 1);
    eq(
        'new recipes need format 2',
        ['openings', 'alarms', 'cameras', 'adapters', 'network'].map((id) => R.recipes.find((r) => r.id === id).format),
        [2, 2, 2, 2, 2],
    );
    eq('RECIPE_FORMAT understands them', R.RECIPE_FORMAT >= 2, true);
}

console.log('payback page with its wizard (format 3)');
{
    const payback = R.recipes.find((r) => r.id === 'payback');
    eq('payback needs format 3', [payback.format, R.RECIPE_FORMAT >= 3], [3, true]);
    const grid = { cols: 90, rows: 40, rowHeight: 20, gap: 8 };
    const res = R.resolveRecipe(payback, ctx);
    const pv = res.sections.flatMap((s) => s.slots).find((s) => s.slotId === 'pv');
    const exp = res.sections.flatMap((s) => s.slots).find((s) => s.slotId === 'export');
    const answers = {
        payback: { startDate: '2015-05-01', costs: [{ id: 'c', amount: 18000 }], price: 0.3, feedIn: 0.08 },
    };
    const page = R.buildRecipePage(payback, res, ctx, grid, { answers });
    const paybacks = page.widgets.filter((w) => w.type === 'payback');
    const main = paybacks.find((w) => !w.options.sourceWidget);
    eq('one widget holds the details, the others read it', paybacks.filter((w) => w.options.sourceWidget).length, 8);
    eq(
        'every tile points at that widget',
        paybacks.filter((w) => w.options.sourceWidget).every((w) => w.options.sourceWidget === main.id),
        true,
    );
    eq(
        'input slots make no widget',
        page.widgets.some((w) => w.type === 'input'),
        false,
    );
    eq(
        'the answers are in the widget',
        [main.options.startDate, main.options.price, main.layout],
        ['2015-05-01', 0.3, 'card'],
    );
    eq('the fixture finds production and export counters', [pv.chosen.length > 0, exp.chosen.length > 0], [true, true]);
    eq(
        'the counters the slots chose are bound',
        [(main.options.producers ?? []).map((c) => c.datapoint), main.options.exportCounter?.datapoint],
        [pv.chosen, exp.chosen[0]],
    );
    eq(
        'tiles show their value',
        paybacks.filter((w) => w.layout === 'minimal').map((w) => w.options.show),
        ['invested', 'savings', 'remaining', 'perDay', 'split', 'perYear'],
    );
    const top = paybacks.filter((w) => w.layout === 'minimal' && w.gridPos.y === 0);
    eq('the four figures fill the first row', [top.length, top.reduce((a, w) => a + w.gridPos.w, 0)], [4, 90]);
    // A slot switched off by the wizard (nothing ticked) is not bound; the answer stays.
    const off = R.buildRecipePage(payback, res, ctx, grid, {
        answers: {
            payback: { ...answers.payback, exportCounter: { id: 'x', datapoint: 'evcc.0.status.Grid.ReturnEnergy' } },
        },
        off: new Set(['export']),
    });
    eq(
        'switched-off slot: the answer is kept',
        off.widgets.find((w) => w.type === 'payback' && !w.options.sourceWidget).options.exportCounter.datapoint,
        'evcc.0.status.Grid.ReturnEnergy',
    );
}

console.log('published recipes (fetched from GitHub)');
{
    const bundled = R.recipes;
    const ids = (list) => list.map((r) => r.id);
    const published = JSON.parse(readFileSync(join(process.cwd(), 'dashboard-recipes', 'recipes.json'), 'utf8'));
    const m0 = R.mergeRemoteRecipes(published, bundled);
    eq('the published file passes completely', m0.rejected, []);
    eq('the published file is not newer than this build', published.format <= R.RECIPE_FORMAT, true);
    const slotOf = (rec, id) => rec.sections.flatMap((x) => x.slots).find((x) => x.id === id);
    const start = JSON.parse(JSON.stringify(bundled.find((r) => r.id === 'start')));
    start.title = { de: 'Start neu' };
    slotOf(start, 'outdoor').options = { decimals: 1, htmlTemplate: '<img src=x>', clickAction: { kind: 'url' } };
    const garden = {
        id: 'garden',
        kind: 'topic',
        title: 'Garten',
        sections: [
            { id: 's', title: 'S', slots: [{ id: 'c', label: 'Uhr', need: { kind: 'none' }, widget: 'clock' }] },
        ],
    };
    const future = { ...garden, id: 'future', format: R.RECIPE_FORMAT + 1 };
    const html = {
        ...garden,
        id: 'html',
        sections: [{ id: 's', title: 'S', slots: [{ id: 'h', label: 'H', need: { kind: 'none' }, widget: 'html' }] }],
    };
    const broken = {
        ...garden,
        id: 'broken',
        sections: [
            { id: 's', title: 'S', slots: [{ id: 'x', label: 'X', need: { kind: 'spaceship' }, widget: 'value' }] },
        ],
    };
    const m = R.mergeRemoteRecipes(
        { format: 1, updated: '2026-12-14', recipes: [start, garden, future, html, broken] },
        bundled,
    );
    const shown = ids(bundled.filter((r) => !r.hidden));
    eq('a remote recipe replaces the shipped one with its id, a new one is added', ids(m.recipes), [
        ...shown,
        'garden',
    ]);
    eq('replaced in place', m.recipes.find((r) => r.id === 'start').title, { de: 'Start neu' });
    eq(
        'options that load or run something are stripped',
        slotOf(
            m.recipes.find((r) => r.id === 'start'),
            'outdoor',
        ).options,
        {
            decimals: 1,
        },
    );
    eq(
        'too new, foreign widget, unknown need: left out, the rest stays',
        m.rejected.map((r) => r.id),
        ['future', 'html', 'broken'],
    );
    eq('the date of the published file', m.updated, '2026-12-14');
    eq(
        'garbage: the shipped recipes, hidden ones left out',
        ids(R.mergeRemoteRecipes('nonsense', bundled).recipes),
        shown,
    );
    eq(
        'a published { id, hidden: true } withdraws a shipped recipe',
        ids(R.mergeRemoteRecipes({ recipes: [{ id: 'gas', hidden: true }] }, bundled).recipes),
        shown.filter((id) => id !== 'gas'),
    );

    const ok = async () => ({ ok: true, json: async () => ({ updated: '2026-12-15', recipes: [garden] }) });
    const r1 = await R.loadRecipes(bundled, ok);
    eq(
        'fetched: remote, with its date',
        [r1.source, r1.updated, r1.recipes.length],
        ['remote', '2026-12-15', shown.length + 1],
    );
    const r2 = await R.loadRecipes(bundled, async () => {
        throw new Error('offline');
    });
    eq('offline without a cache: the shipped recipes', [r2.source, ids(r2.recipes)], ['bundled', shown]);
    const r3 = await R.loadRecipes(bundled, async () => ({ ok: false, status: 404, json: async () => ({}) }));
    eq('HTTP error: the shipped recipes', r3.source, 'bundled');
    // Test channel: the source file on main (an array, unpublished templates included).
    let asked = '';
    const r4 = await R.loadRecipes(
        bundled,
        async (url) => {
            asked = url;
            return { ok: true, json: async () => [garden] };
        },
        'source',
    );
    eq(
        'test channel: reads the source file, says so',
        [asked.endsWith('/main/src-vis/data/dashboardRecipes.json'), r4.channel, ids(r4.recipes).includes(garden.id)],
        [true, 'source', true],
    );

    // The hint on the assistant's button: what was published since the last look.
    const store = new Map();
    const hadStorage = globalThis.localStorage;
    globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    try {
        const first = await R.loadRecipes(bundled, async () => ({
            ok: true,
            json: async () => ({ recipes: bundled }),
        }));
        eq('first look, published = shipped: no hint', R.recipeNews(first.recipes, R.readSeenRecipes(bundled)), []);
        const gas = bundled.find((r) => r.id === 'gas');
        const changedGas = { ...gas, description: { de: 'Anders', en: 'Other' } };
        const later = R.mergeRemoteRecipes({ recipes: [garden, changedGas, { id: 'water', hidden: true }] }, bundled);
        eq(
            'a new and a changed recipe; a withdrawn one is no news',
            R.recipeNews(later.recipes, R.readSeenRecipes(bundled)),
            [
                { id: 'gas', kind: 'changed' },
                { id: 'garden', kind: 'new' },
            ],
        );
        eq(
            'an update that ships them keeps the unconfirmed hint',
            R.recipeNews(later.recipes, R.readSeenRecipes(later.recipes)).length,
            2,
        );
        R.markRecipesSeen(later.recipes, bundled, 'garden');
        eq('one confirmed: the other stays', R.recipeNews(later.recipes, R.readSeenRecipes(bundled)), [
            { id: 'gas', kind: 'changed' },
        ]);
        R.markRecipesSeen(later.recipes, bundled);
        eq('all confirmed: no hint', R.recipeNews(later.recipes, R.readSeenRecipes(bundled)), []);
        const again = R.mergeRemoteRecipes({ recipes: [garden, gas] }, bundled);
        eq(
            'gas changed back, water back again: both news against what was seen',
            R.recipeNews(again.recipes, R.readSeenRecipes(bundled))
                .map((n) => `${n.id}:${n.kind}`)
                .sort(),
            ['gas:changed', 'water:new'],
        );
    } finally {
        if (hadStorage) globalThis.localStorage = hadStorage;
        else delete globalThis.localStorage;
    }
}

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
