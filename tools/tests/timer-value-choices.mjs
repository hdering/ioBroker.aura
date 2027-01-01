// Values per timer event (#1110): what the event popup offers (the admin's list, or
// derived from the target datapoint) and which per-event values count.
//
//   node tools/tests/timer-value-choices.mjs
//
// No dev server needed: the util is pure, so it is bundled with esbuild and run directly.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-timer-value-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export * from './src-vis/utils/timerValue.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const V = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const eq = (name, got, want) =>
    results.push({
        name,
        ok: JSON.stringify(got) === JSON.stringify(want),
        detail: `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    });
const values = (input) => input.choices.map((c) => c.value);

// ── Automatic choice from the target ────────────────────────────────────────
eq(
    'boolean target: on/off, no free field',
    (({ choices, free }) => ({ v: choices.map((c) => c.builtin), free }))(
        V.eventValueInput(undefined, false, { type: 'boolean' }),
    ),
    { v: ['on', 'off'], free: null },
);

const thermostat = V.eventValueInput(undefined, false, { type: 'number', unit: '°C', min: 5, max: 30, step: 0.5 });
eq('number target: no on/off buttons', thermostat.choices, []);
eq(
    'number target: number field with unit and range',
    [thermostat.free, thermostat.unit, thermostat.min, thermostat.max, thermostat.step],
    ['number', '°C', 5, 30, 0.5],
);

const mode = V.eventValueInput(undefined, false, { type: 'number', states: { 0: 'Auto', 1: 'Manuell', 2: 'Urlaub' } });
eq(
    'states: their entries as buttons',
    mode.choices.map((c) => [c.value, c.label]),
    [
        ['0', 'Auto'],
        ['1', 'Manuell'],
        ['2', 'Urlaub'],
    ],
);
eq('states on a number: free field stays a number field', mode.free, 'number');

eq(
    'unknown target (meta not loaded): on/off + text as before',
    [values(V.eventValueInput(undefined, false, undefined)), V.eventValueInput(undefined, false, undefined).free],
    [['true', 'false'], 'text'],
);
eq('string target without states: on/off + text', V.eventValueInput([], false, { type: 'string' }).free, 'text');

// ── Own values of further targets, type check (#1135) ───────────────────────
const own = { on: '5', off: '0' };
const sw = V.timerOnOff(undefined, undefined);
eq('on/off default to true/false', sw, { on: 'true', off: 'false' });
eq('off value: own one or the opposite', [V.timerOnOff('21', '17').off, V.timerOnOff('21', '').off], ['17', '0']);
eq('further target follows an own off value', V.extraTargetValue(own, '17', V.timerOnOff('21', '17')), '0');
eq('further target: on value', V.extraTargetValue(own, 'true', sw), '5');
eq(
    'further target: off for false and 0',
    [V.extraTargetValue(own, 'false', sw), V.extraTargetValue(own, '0', sw)],
    ['0', '0'],
);
eq('further target: unset = same value', V.extraTargetValue({ on: '5' }, 'false', sw), 'false');
eq('no own value left: option dropped', V.cleanExtraTargetValues([{ on: '' }, {}]), undefined);
eq('index kept for targets without own values', V.cleanExtraTargetValues([{}, { on: '5', off: '' }]), [
    {},
    { on: '5' },
]);
eq(
    '"true / 5" fits neither boolean nor number',
    [V.mismatchedTimerValue(['true / 5'], 'boolean'), V.mismatchedTimerValue(['5', 'true / 5'], 'number')],
    ['true / 5', 'true / 5'],
);
eq(
    'fitting values and unknown types: no warning',
    [
        V.mismatchedTimerValue(['true', 'false', ''], 'boolean'),
        V.mismatchedTimerValue(['7,5'], 'number'),
        V.mismatchedTimerValue(['true / 5'], 'string'),
        V.mismatchedTimerValue(['true / 5'], undefined),
    ],
    [null, null, null, null].map(() => undefined),
);

// ── The admin's list ────────────────────────────────────────────────────────
const list = [{ value: '21', label: 'Komfort' }, { value: '17', label: 'Eco' }, { value: ' ' }];
eq('list wins over the target, blank rows dropped', values(V.eventValueInput(list, false, { type: 'boolean' })), [
    '21',
    '17',
]);
eq('list without free input: no free field', V.eventValueInput(list, false, { type: 'number' }).free, null);
eq(
    'list with free input on a number target: number field',
    V.eventValueInput(list, true, { type: 'number' }).free,
    'number',
);

// ── Which per-event values count ────────────────────────────────────────────
eq('allowed: list without free input', V.allowedEventValues(list, false), ['21', '17']);
eq('allowed: free input = no restriction', V.allowedEventValues(list, true), null);
eq('allowed: no list = no restriction', V.allowedEventValues(undefined, false), null);
eq('listed value is written', V.effectiveEventValue('17', '21', true, ['21', '17']), '17');
eq('unlisted value falls back to the default', V.effectiveEventValue('true', '21', true, ['21', '17']), '21');
eq('no list: any own value', V.effectiveEventValue('30', '21', true, null), '30');
eq('21.0 matches 21', V.eventValueAllowed('21.0', ['21']), true);
eq('21,5 matches 21.5 (decimal comma, as the adapter)', V.eventValueAllowed('21,5', ['21.5']), true);
eq('find the list entry of a raw value', V.findTimerValueChoice('17.0', list)?.label, 'Eco');
eq('no entry for an unlisted value', V.findTimerValueChoice('5', list), undefined);

// ── Own values per further target (#1135) ───────────────────────────────────
const scenes = [
    { id: 'dim', value: 'true', extraValues: ['10'], label: 'Gedimmt' },
    { id: 'hell', value: 'true', extraValues: ['60'], label: 'Hell' },
    { id: 'aus', value: 'false', label: 'Aus' },
];
const label = (ev, list = scenes) => V.resolveEventValue(ev, 'true', true, list, null).choice?.label;
eq('the id tells entries with the same value apart', label({ value: 'true', valueId: 'hell' }), 'Hell');
eq('an event without id goes by value', label({ value: 'true' }), 'Gedimmt');
eq('the default is not named after an entry with own values', label({}), undefined);
eq('a deleted entry does not become another one', label({ value: 'true', valueId: 'weg' }), undefined);
eq('a plain entry still names the default', label({}, [{ value: 'true', label: 'An' }]), 'An');
eq(
    'the entry decides the value, also after an edit',
    V.resolveEventValue({ value: 'true', valueId: 'x' }, '1', true, [{ id: 'x', value: '7' }], ['7']).raw,
    '7',
);
eq('no choice without allowEventValue', V.resolveEventValue({ value: 'false' }, '1', false, scenes, null).raw, '1');
let ids = 0;
const nextId = () => `n${++ids}`;
eq(
    'ids are given to every entry once one has own values, kept ones stay',
    V.withChoiceIds(
        [
            { value: 'true', extraValues: ['5'] },
            { id: 'k', value: 'false' },
        ],
        nextId,
    ).map((c) => c.id),
    ['n1', 'k'],
);
eq('plain lists stay without ids', V.withChoiceIds([{ value: '21' }], nextId), [{ value: '21' }]);
eq('trailing empty extra values are dropped', V.cleanValueChoice({ value: '1', extraValues: ['', '3', ''] }), {
    value: '1',
    extraValues: ['', '3'],
});
eq(
    'removing a target drops its column',
    V.dropExtraColumn(
        [
            { value: '1', extraValues: ['a', 'b'] },
            { value: '2', extraValues: ['c'] },
        ],
        0,
    ),
    [{ value: '1', extraValues: ['b'] }, { value: '2' }],
);
eq('plain lists are not published', V.publishedValueChoices([{ value: '21', label: 'x' }]), undefined);
eq('published without label', V.publishedValueChoices(scenes)[1], { id: 'hell', value: 'true', extraValues: ['60'] });

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? '  ok ' : 'FAIL '} ${r.name}${r.ok ? '' : ` — ${r.detail}`}`);
console.log(`timer-value-choices: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
