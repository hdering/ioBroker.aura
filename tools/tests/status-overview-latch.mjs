// Statusübersicht: how the widget merges the adapter's remembered entries into its
// live rows, how row actions fill their placeholders, and what the history layout
// makes of the adapter's record of closed hints.
//
//   node tools/tests/status-overview-latch.mjs
//
// No dev server: applyLatch, fillRowTemplate, findBatteryLevelDp … are pure. The
// adapter side has its own test (test/status-latch.test.js).
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-status-latch-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export * from './src-vis/utils/statusOverview.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    external: ['react'],
    logLevel: 'warning',
    plugins: [
        {
            name: 'stub-io',
            setup(b) {
                b.onResolve({ filter: /useIoBroker$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
                b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
                    contents: 'export const getObjectViewDirect = () => Promise.resolve({ rows: [] });',
                    loader: 'js',
                }));
            },
        },
    ],
});
const m = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

let failed = 0;
const eq = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) failed++;
    console.log(
        `${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` - got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`,
    );
};

const dp = (over = {}) => ({
    id: 'hm-rpc.1.0020DA499B8F41.0.LOW_BAT',
    name: 'Garage Oeffner Golf',
    type: 'boolean',
    role: 'indicator.lowbat',
    rooms: ['Garage'],
    funcs: [],
    logging: [],
    ...over,
});
const NOW = Date.UTC(2026, 9, 5, 12);
const DAY = 86400000;
const opts = { latchBattery: true };
const base = { id: dp().id, name: 'Garage Oeffner Golf', room: 'Garage', category: 'battery' };

// ── unchanged behaviour without the options ────────────────────────────────
eq('latch off by default', m.latchEnabled({}, 'battery'), false);
eq('latch on', m.latchEnabled(opts, 'battery'), true);
eq('latch needs the category', m.latchEnabled({ latchBattery: true, catBattery: false }, 'battery'), false);
eq(
    'no latch for windows',
    m.latchEnabled({ latchBattery: true, latchUnreach: true, latchAlarm: true }, 'window'),
    false,
);
eq('latch for alarms', m.latchEnabled({ latchAlarm: true }, 'alarm'), true);
eq('alarm latch needs the category', m.latchEnabled({ latchAlarm: true, catAlarm: false }, 'alarm'), false);

// ── applyLatch ───────────────────────────────────────────────────────────────
const liveLow = m.evaluateItem(dp(), true, 'battery', opts, NOW - DAY, true);
const liveOk = m.evaluateItem(dp(), false, 'battery', opts, NOW - DAY, true);
eq('no entry, alert → live row', m.applyLatch(liveLow, undefined, base, false, NOW)?.label, 'schwach');
eq('no entry, ok → nothing', m.applyLatch(liveOk, undefined, base, false, NOW), null);
eq('no entry, ok, show all → ok row', m.applyLatch(liveOk, undefined, base, true, NOW)?.severity, 'ok');

const open = { id: base.id, since: NOW - 3 * DAY, count: 3, active: false, ackedAt: null, snoozedUntil: null };
const quiet = m.applyLatch(liveOk, open, base, false, NOW);
eq('LOWBAT back to false, entry open → still listed', quiet?.severity, 'warn');
eq('… labelled as the problem', quiet?.label, 'schwach');
eq('… marked inactive', quiet?.latch?.active, false);
eq('… counts as hint', m.countsAsHint(quiet), true);
eq('… facts', m.latchFacts(quiet, true), [
    `seit ${m.formatDay(NOW - 3 * DAY)}`,
    '3× gemeldet',
    'meldet zurzeit nichts, bleibt gemerkt',
]);
eq('… no value loaded at all → still listed', m.applyLatch(null, open, base, false, NOW)?.latch?.active, false);

const loud = m.applyLatch(liveLow, { ...open, active: true }, base, false, NOW);
eq('alert + entry → active', loud?.latch?.active, true);

const snoozed = m.applyLatch(liveLow, { ...open, snoozedUntil: NOW + 2 * DAY }, base, false, NOW);
eq('snoozed → listed', !!snoozed, true);
eq('snoozed → not counted', m.countsAsHint(snoozed), false);
eq('snoozed → fact', m.latchFacts(snoozed, false).at(-1), `zurückgestellt bis ${m.formatDay(NOW + 2 * DAY)}`);
const expiredSnooze = m.applyLatch(liveLow, { ...open, snoozedUntil: NOW - 1 }, base, false, NOW);
eq('snooze over → counted again', m.countsAsHint(expiredSnooze), true);

const acked = { ...open, ackedAt: NOW - DAY, closedBy: 'ack' };
eq('closed entry hides the stale live alert', m.applyLatch(liveLow, acked, base, false, NOW), null);
eq('closed entry, show all → ok', m.applyLatch(liveLow, acked, base, true, NOW)?.severity, 'ok');

const reopened = m.applyLatch(liveLow, { ...open, active: true, reopenedAfter: NOW - 2 * DAY }, base, false, NOW);
eq('reopened → fact', m.latchFacts(reopened, false).at(-1), `trotz Wechsel am ${m.formatDay(NOW - 2 * DAY)}`);

const pctDp = dp({ id: 'zigbee.0.abc.battery', type: 'number', role: 'value.battery' });
const pctLive = m.evaluateItem(pctDp, 45, 'battery', opts, NOW, true);
eq(
    'percent entry gone quiet keeps the live percent',
    m.applyLatch(pctLive, { ...open, id: pctDp.id }, { ...base, id: pctDp.id }, false, NOW)?.label,
    '45 %',
);
// #1017: a quiet battery says what it reads now, not a bare "schwach".
const withLevels = { ...open, minLevel: 1.1, level: 1.6, unit: 'V' };
const quietV = m.applyLatch(liveOk, withLevels, base, false, NOW);
eq('LOWBAT quiet with a voltage → current level as label', quietV?.label, '1,6 V');
eq('… current in the latch info', [quietV?.latch?.level, quietV?.latch?.current], [1.1, 1.6]);
eq('… facts name the lowest level', m.latchFacts(quietV, false), [
    '3× gemeldet',
    'tiefster Wert 1,1 V',
    'meldet zurzeit nichts, bleibt gemerkt',
]);
eq(
    '… two-line facts leave it to the reading',
    m.latchFacts(quietV, false, true).includes('tiefster Wert 1,1 V'),
    false,
);
const voltDp = dp({
    id: 'hm-rpc.1.0020DA499B8F41.0.OPERATING_VOLTAGE',
    type: 'number',
    role: 'value.voltage',
    unit: 'V',
});
const voltLive = m.evaluateItem(voltDp, 1.5, 'battery', { ...opts, batteryVoltThreshold: 1.2 }, NOW, true);
if (voltLive)
    eq(
        'voltage entry gone quiet keeps the live voltage',
        m.applyLatch(voltLive, { ...open, id: voltDp.id }, { ...base, id: voltDp.id }, false, NOW)?.label,
        voltLive.label,
    );
eq(
    'formatLatchLevel',
    [m.formatLatchLevel(1.234, 'V'), m.formatLatchLevel(1450.4, 'mV'), m.formatLatchLevel(3.4, '%')],
    ['1,23 V', '1.450 mV', '3 %'],
);
eq(
    'unreach quiet entry',
    m.applyLatch(null, { ...open }, { ...base, category: 'unreach' }, false, NOW)?.label,
    'Offline',
);
const smoke = dp({ id: 'x.0.smoke.ALARM', role: 'sensor.alarm.fire', type: 'boolean' });
const smokeQuiet = m.applyLatch(
    m.evaluateItem(smoke, false, 'alarm', {}, NOW, true),
    { ...open, id: smoke.id },
    { ...base, id: smoke.id, category: 'alarm' },
    false,
    NOW,
);
eq('alarm gone quiet stays critical', [smokeQuiet?.severity, smokeQuiet?.label], ['crit', 'Ausgelöst']);
eq('alarm count reads "ausgelöst"', m.latchFacts(smokeQuiet, false)[0], '3× ausgelöst');
eq('alarm kind', m.latchKind(smoke, 'alarm', {}), 'bool');
eq('unresolved import entry is ignored', m.applyLatch(liveOk, { ...open, unresolved: true }, base, false, NOW), null);

// ── list parsing ─────────────────────────────────────────────────────────────
eq('parse list', [...m.parseLatchList(JSON.stringify([open])).keys()], [base.id]);
eq('parse garbage', m.parseLatchList('{nope').size, 0);
eq('parse non-array', m.parseLatchList('{}').size, 0);

// ── watch definitions ────────────────────────────────────────────────────────
eq('kind bool', m.latchKind(dp(), 'battery', {}), 'bool');
eq('kind pct', m.latchKind(pctDp, 'battery', {}), 'pct');
eq('kind reachable', m.latchKind(dp({ id: 'x.0.d.available', role: 'indicator.reachable' }), 'unreach', {}), 'boolInv');
eq('kind unreach', m.latchKind(dp({ id: 'x.0.d.UNREACH', role: 'indicator.unreach' }), 'unreach', {}), 'bool');

const cacheList = [
    dp(),
    dp({ id: 'hm-rpc.1.0020DA499B8F41.0.OPERATING_VOLTAGE', type: 'number', role: 'value.voltage' }),
    dp({ id: 'hm-rpc.1.0007DBE98D9753.0.LOW_BAT' }),
    dp({ id: 'hm-rpc.1.0007DBE98D9753.4.OPERATING_VOLTAGE', type: 'number', role: 'value.voltage' }),
    dp({ id: 'zigbee.0.xyz.battery_low' }),
    dp({ id: 'zigbee.0.xyz.battery', type: 'number', role: 'value.battery' }),
    dp({ id: 'zigbee.0.solo.battery_low' }),
];
eq('level: same channel', m.findBatteryLevelDp(cacheList[0], cacheList), {
    id: 'hm-rpc.1.0020DA499B8F41.0.OPERATING_VOLTAGE',
    unit: 'V',
});
eq('level: other channel of the device', m.findBatteryLevelDp(cacheList[2], cacheList), {
    id: 'hm-rpc.1.0007DBE98D9753.4.OPERATING_VOLTAGE',
    unit: 'V',
});
eq('level: percent sibling', m.findBatteryLevelDp(cacheList[4], cacheList), { id: 'zigbee.0.xyz.battery', unit: '%' });
eq('level: none', m.findBatteryLevelDp(cacheList[6], cacheList), null);
eq('level: percent dp is its own level', m.findBatteryLevelDp(pctDp, cacheList), null);

// ── row actions ──────────────────────────────────────────────────────────────
const ctx = { id: base.id, device: 'hm-rpc.1.0020DA499B8F41', name: 'Garage Oeffner Golf', room: 'Garage' };
eq('template serial', m.fillRowTemplate('gewechselt:{serial}', ctx), 'gewechselt:0020DA499B8F41');
eq(
    'template all',
    m.fillRowTemplate('{id}|{device}|{name}|{room}|{other}', ctx),
    `${base.id}|hm-rpc.1.0020DA499B8F41|Garage Oeffner Golf|Garage|{other}`,
);
eq('template no room', m.fillRowTemplate('[{room}]', { ...ctx, room: undefined }), '[]');
eq('device fallback', m.deviceIdFallback(base.id), 'hm-rpc.1.0020DA499B8F41');
eq('device fallback short id', m.deviceIdFallback('a.0.b'), 'a.0');
eq('typed true', m.typedActionValue('true'), true);
eq('typed number', m.typedActionValue('42'), 42);
eq('typed text', m.typedActionValue('gewechselt:x'), 'gewechselt:x');
const actions = [
    { label: 'A', targetDp: 'x', value: '1' },
    { label: 'B', targetDp: 'x', value: '1', categories: ['battery'] },
    { label: 'C', targetDp: 'x', value: '1', categories: ['window'] },
    { label: '', targetDp: 'x', value: '1' },
];
eq(
    'actions for battery',
    m.actionsFor(actions, 'battery').map((a) => a.label),
    ['A', 'B'],
);
eq(
    'actions for window',
    m.actionsFor(actions, 'window').map((a) => a.label),
    ['A', 'C'],
);
eq('actions unset', m.actionsFor(undefined, 'window'), []);

// ── presets ──────────────────────────────────────────────────────────────────
const presets = Object.fromEntries(m.ROW_ACTION_PRESETS.map((p) => [p.key, p]));
eq('four presets', Object.keys(presets), ['light-off', 'window-remind', 'battery-script', 'shelly-firmware']);
const off = presets['light-off'].action;
eq('light off: only light rows', m.actionsFor([off], 'light').length + m.actionsFor([off], 'window').length, 1);
eq('light off: targets the row itself', m.fillRowTemplate(off.targetDp, ctx), base.id);
eq('light off: writes boolean false', m.typedActionValue(m.fillRowTemplate(off.value, ctx)), false);
eq('light off needs no own datapoint', presets['light-off'].needsDp, false);
eq(
    'window remind text',
    m.fillRowTemplate(presets['window-remind'].action.value, ctx),
    'Garage Oeffner Golf (Garage) ist offen',
);
eq('battery script value', m.fillRowTemplate(presets['battery-script'].action.value, ctx), 'gewechselt:0020DA499B8F41');

// ── history layout ───────────────────────────────────────────────────────────
{
    const D = 86400000;
    const NOW = new Date(2026, 9, 8, 15, 0).getTime();
    eq('ago today', m.formatAgo(NOW - 3600000, NOW), 'heute');
    eq('ago yesterday', m.formatAgo(NOW - D, NOW), 'gestern');
    eq('ago days', m.formatAgo(NOW - 3 * D, NOW), 'vor 3 Tagen');
    eq('ago weeks', m.formatAgo(NOW - 40 * D, NOW), 'vor 6 Wochen');
    eq('ago months', m.formatAgo(NOW - 150 * D, NOW), 'vor 5 Monaten');
    eq('ago one year', m.formatAgo(NOW - 400 * D, NOW), 'vor 1 Jahr');
    eq('ago years', m.formatAgo(NOW - 800 * D, NOW), 'vor 2 Jahren');
    eq('span day', m.formatSpan(D), '1 Tag');
    eq('span weeks', m.formatSpan(21 * D), '3 Wochen');
    eq('span months', m.formatSpan(426 * D), '14 Monate');
    eq('span years', m.formatSpan(800 * D), '2 Jahre');

    const e = {
        id: 'a',
        closedAt: NOW,
        since: NOW - 21 * D,
        prevClosedAt: NOW - 426 * D,
        unit: 'V',
        levelBefore: 1.1,
        levelAfter: 1.5,
    };
    eq('weak span', m.weakSpan(e), 21 * D);
    eq('lifetime', m.lifetimeSpan(e), 426 * D);
    eq('no lifetime on a first change', m.lifetimeSpan({ id: 'a', closedAt: NOW }), null);
    eq('levels', m.formatLevels(e), '1,1 V → 1,5 V');
    eq('level before only', m.formatLevels({ ...e, levelAfter: undefined }), 'zuletzt 1,1 V');
    eq('no levels without a unit', m.formatLevels({ id: 'a', closedAt: NOW }), null);
    eq('reopen command', m.reopenCommand(e), `reopen:a@${NOW}`);

    eq('parse garbage', m.parseHistory('nope'), []);
    eq(
        'parse sorts newest first, drops broken entries',
        m
            .parseHistory(JSON.stringify([{ id: 'x', closedAt: 1 }, { id: 'y' }, { id: 'z', closedAt: 5 }]))
            .map((h) => h.id),
        ['z', 'x'],
    );
    eq('categories: battery/unreach/alarm when on', m.historyCategories({}), ['battery', 'unreach', 'alarm']);
    eq('categories: only battery', m.historyCategories({ catUnreach: false, catAlarm: false }), ['battery']);

    const rows = [0, 1, 2, 3].map((i) => ({
        id: `r${i}`,
        category: 'battery',
        closedAt: NOW - i * 20 * D,
        room: 'Garage',
    }));
    const sel = m.selectHistory(rows, { maxRows: 2 }, NOW);
    eq('cap', [sel.rows.map((r) => r.id), sel.hidden], [['r0', 'r1'], 2]);
    const aged = m.selectHistory(rows, { maxAgeDays: 30 }, NOW);
    eq('maxAgeDays', [aged.rows.map((r) => r.id), aged.hidden], [['r0', 'r1'], 0]);
    eq('scope: room of the entry', m.historyPassesScope(rows[0], { filterRooms: 'Garage' }), true);
    eq('scope: other room', m.historyPassesScope(rows[0], { filterRooms: 'Keller' }), false);
    eq('scope: exclude pattern', m.historyPassesScope(rows[0], { excludeIdPatterns: 'r0' }), false);
    eq(
        'scope: adapter',
        m.historyPassesScope({ id: 'hm-rpc.1.X.0.LOW_BAT', closedAt: 1 }, { filterAdapters: 'zigbee.0' }),
        false,
    );
}

// ── ignored (status.<cat>.ignored) ───────────────────────────────────────────
eq(
    'parseIgnoredList: ids of the JSON list',
    [...m.parseIgnoredList('[{"id":"evcc.0.loadpoint.3.status.vehicleSoc","name":"x"},{"nope":1}]')],
    ['evcc.0.loadpoint.3.status.vehicleSoc'],
);
eq('parseIgnoredList: garbage → empty', m.parseIgnoredList('{').size, 0);
const ign = m.ignoredItem(liveLow);
eq('ignored row: muted, not an alert', [ign.severity, ign.ignored, ign.latch], ['ok', true, undefined]);
eq('ignored row: not counted', m.countsAsHint({ ...liveLow, ignored: true }), false);
eq('ignored row: facts', m.latchFacts(ign, true), ['ignoriert']);
eq('adapter categories', ['battery', 'unreach', 'alarm', 'window', 'light'].map(m.isAdapterCategory), [
    true,
    true,
    true,
    false,
    false,
]);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
