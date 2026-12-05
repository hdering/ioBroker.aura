// Import list of the evcc energy bar's consumers: which states count as power
// meters, how they are named, which room and icon they get.
//
//   node tools/tests/power-meters-logic.mjs
//
// No dev server needed - utils/powerMeters.ts is pure logic and is bundled with esbuild.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-power-meters-logic-${process.pid}.mjs`);
await build({
    stdin: { contents: "export * from './src-vis/utils/powerMeters.ts';", resolveDir: process.cwd(), loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const { findPowerMeters, guessConsumerIcon } = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const eq = (name, got, want) =>
    results.push({
        name,
        ok: JSON.stringify(got) === JSON.stringify(want),
        detail: `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    });

const st = (id, common) => ({ _id: id, type: 'state', common: { type: 'number', read: true, ...common } });
const objects = [
    // Shelly plug: device carries the name, the channel is just "Relay0"
    { _id: 'shelly.0.SHPLG#1', type: 'device', common: { name: 'Waschmaschine' } },
    { _id: 'shelly.0.SHPLG#1.Relay0', type: 'channel', common: { name: 'Relay0' } },
    st('shelly.0.SHPLG#1.Relay0.Power', { name: 'Power', role: 'value.power', unit: 'W' }),
    st('shelly.0.SHPLG#1.Relay0.Energy', { name: 'Energy', role: 'value.power.consumption', unit: 'Wh' }),
    // FRITZ!DECT: unit kW, no role
    { _id: 'fritzdect.0.DECT_1', type: 'channel', common: { name: 'Kühlschrank Keller' } },
    st('fritzdect.0.DECT_1.power', { name: 'power', unit: 'kW', role: 'value' }),
    // three-phase meter: total yes, phases no
    { _id: 'shelly.0.3EM', type: 'device', common: { name: 'Sauna' } },
    st('shelly.0.3EM.Total.Power', { name: 'Power', role: 'value.power', unit: 'W' }),
    st('shelly.0.3EM.Emeter0.Power_L1', { name: 'L1', role: 'value.power', unit: 'W' }),
    // inverter and evcc are the site, not consumers
    st('fronius.0.inverter.PAC', { role: 'value.power', unit: 'W' }),
    st('evcc.0.status.homePower', { role: 'value.power', unit: 'W' }),
    // setpoint, string, unreadable — none of them a reading
    st('hm-rpc.0.X.LEVEL', { role: 'level.power', unit: 'W' }),
    st('mqtt.0.text', { type: 'string', unit: 'W' }),
    st('tuya.0.secret', { unit: 'W', read: false }),
    // free datapoint, named itself; already in use → left out
    st('0_userdata.0.Trockner', { name: 'Trockner Leistung', unit: 'W' }),
    st('0_userdata.0.used', { name: 'Haus', unit: 'W' }),
    st('energiefluss-erweitert.0.calculation.consumption.consumption', { role: 'value.power', unit: 'W' }),
];
const enums = [
    { _id: 'enum.rooms.basement', type: 'enum', common: { name: { de: 'Keller' }, members: ['fritzdect.0.DECT_1'] } },
    { _id: 'enum.rooms.bath', type: 'enum', common: { name: 'Bad', members: ['shelly.0.SHPLG#1.Relay0.Power'] } },
];

const found = findPowerMeters(objects, enums, new Set(['0_userdata.0.used']));
eq(
    'ids',
    found.map((m) => m.id),
    ['shelly.0.SHPLG#1.Relay0.Power', 'fritzdect.0.DECT_1.power', 'shelly.0.3EM.Total.Power', '0_userdata.0.Trockner'],
);
eq(
    'names (device over channel over state)',
    found.map((m) => m.name),
    ['Waschmaschine', 'Kühlschrank Keller', 'Sauna', 'Trockner'],
);
eq(
    'rooms (from the state or a parent)',
    found.map((m) => m.room ?? null),
    ['Bad', 'Keller', null, null],
);
eq(
    'icons',
    found.map((m) => m.icon ?? null),
    ['WashingMachine', 'Refrigerator', 'Flame', 'Wind'],
);
eq('heat pump is no heater', guessConsumerIcon('Wärmepumpe'), 'Fan');
eq('nothing known → default', guessConsumerIcon('Steckdose 3'), undefined);

let failed = 0;
for (const r of results) {
    console.log(`${r.ok ? '  ok  ' : '  FAIL'} ${r.name}${r.ok ? '' : ` — ${r.detail}`}`);
    if (!r.ok) failed++;
}
console.log(`\npower-meters-logic: ${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
