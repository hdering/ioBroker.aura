// Door lock widget (#1092): value mapping, write targets and device detection
// (src-vis/utils/lock.ts), against the object trees of five real locks from the issue:
//   * Matter (Aqara U200) — type-detector lock: ACTUAL / SET / OPEN, PowerSource beside it
//   * HmIP-DLD — LOCK_STATE read, LOCK_TARGET_LEVEL 0/1/2 write, battery in channel 0
//   * HM-Sec-Key Keymatic — STATE (switch.lock, read+write), OPEN, DIRECTION, ERROR
//   * nuki-local — status.lockState 0…255, one button per action under commands.*
//   * nuki-extended — state.lockState 0…255, _ACTION 1/2/3, doorState only when a sensor reports
//   * NukiHub over MQTT — lock/state and lock/action as text
// Plus: a lock in a shared alias folder must not borrow a neighbour's battery.
//
//   node tools/tests/lock-logic.mjs
//
// No dev server needed.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-lock-logic-${process.pid}.mjs`);
await build({
    entryPoints: ['src-vis/utils/lock.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
});
const L = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

let failed = 0;
const eq = (name, got, want) => {
    const g = JSON.stringify(got);
    const w = JSON.stringify(want);
    if (g === w) console.log(`  ok   ${name}`);
    else {
        failed++;
        console.log(`  FAIL ${name}\n       got  ${g}\n       want ${w}`);
    }
};
const e = (id, role, type, write) => ({ id, role, type, write });

// ── state mapping ─────────────────────────────────────────────────────────────
console.log('state mapping');
const st = (preset, v, side) => L.resolveLockState(v, L.lockReadMap({ lockPreset: preset }), side);
eq('typedetector false = locked', st('typedetector', false), 'locked');
eq('typedetector true = unlocked', st('typedetector', true), 'unlocked');
eq('no preset = typedetector', st(undefined, true), 'unlocked');
eq('hmip 1 = locked', st('hmip_dld', 1), 'locked');
eq('hmip 2 = unlocked', st('hmip_dld', 2), 'unlocked');
eq('hmip 0 = unknown', st('hmip_dld', 0), 'unknown');
eq('hmip moving side DP wins', st('hmip_dld', 1, { moving: true }), 'moving');
eq('hmip jammed beats moving', st('hmip_dld', 1, { moving: true, error: true }), 'jammed');
eq('nuki-local 5 = open', st('nuki_local', 5), 'open');
eq('nuki-local 6 = unlocked (Lock n Go)', st('nuki_local', 6), 'unlocked');
eq('nuki-local 7 = moving', st('nuki_local', 7), 'moving');
eq('nuki-local 254 = jammed', st('nuki_local', 254), 'jammed');
eq('nuki-local 255 = unknown', st('nuki_local', 255), 'unknown');
eq('nukihub "unlatched" = open', st('nukihub', 'unlatched'), 'open');
eq('nukihub case-insensitive', st('nukihub', 'motorBlocked'), 'jammed');
eq('nukihub unlockedLnga = unlocked', st('nukihub', 'unlockedLnga'), 'unlocked');
eq('boolean true = locked', st('boolean', true), 'locked');
eq('null = unknown', st('typedetector', null), 'unknown');
const custom = { lockPreset: 'custom', stateLocked: 'ZU', stateUnlocked: 'AUF', stateOpen: '' };
eq('custom lists', L.resolveLockState('zu', L.lockReadMap(custom)), 'locked');

// ── write targets ─────────────────────────────────────────────────────────────
console.log('write targets');
const M = 'matter.0.controller.7.DoorLock-1';
const matterOpts = { lockPreset: 'typedetector', lockCommandDp: `${M}.SET`, cmdOpenDp: `${M}.OPEN` };
eq('matter lock → SET false', L.lockWriteFor('lock', matterOpts, `${M}.ACTUAL`), { dp: `${M}.SET`, value: false });
eq('matter unlock → SET true', L.lockWriteFor('unlock', matterOpts, `${M}.ACTUAL`), {
    dp: `${M}.SET`,
    value: true,
});
eq('matter open → OPEN true', L.lockWriteFor('open', matterOpts, `${M}.ACTUAL`), { dp: `${M}.OPEN`, value: true });
const H = 'hm-rpc.1.002A0000000000.1';
const hmipOpts = { lockPreset: 'hmip_dld', lockCommandDp: `${H}.LOCK_TARGET_LEVEL` };
eq('hmip open → TARGET_LEVEL 2', L.lockWriteFor('open', hmipOpts, `${H}.LOCK_STATE`), {
    dp: `${H}.LOCK_TARGET_LEVEL`,
    value: 2,
});
eq('keymatic lock → STATE itself', L.lockWriteFor('lock', { lockPreset: 'typedetector' }, 'hm-rpc.0.K.1.STATE'), {
    dp: 'hm-rpc.0.K.1.STATE',
    value: false,
});
eq('boolean has no open', L.lockWriteFor('open', { lockPreset: 'boolean' }, 'x.y.locked'), null);
eq(
    'nukihub unlatch text',
    L.lockWriteFor(
        'open',
        { lockPreset: 'nukihub', lockCommandDp: 'mqtt.0.nuki.lock.action' },
        'mqtt.0.nuki.lock.state',
    ),
    {
        dp: 'mqtt.0.nuki.lock.action',
        value: 'unlatch',
    },
);
eq('custom open value empty = none', L.lockWriteFor('open', { lockPreset: 'custom', cmdOpenValue: '' }, 'a.b.c'), null);
eq('toggle from locked = unlock', L.toggleActionFor('locked'), 'unlock');
eq('toggle from unknown = lock', L.toggleActionFor('unknown'), 'lock');

// ── detection ─────────────────────────────────────────────────────────────────
console.log('detection');
const matter = [
    e(`${M}.ACTUAL`, 'state', 'boolean', false),
    e(`${M}.OPEN`, 'button', 'boolean', true),
    e(`${M}.SET`, 'switch.lock', 'boolean', true),
    e('matter.0.controller.7.PowerSource-2.BATTERY', 'value.battery', 'number', false),
    e('matter.0.controller.7.PowerSource-2.LOWBAT', 'indicator.maintenance.lowbat', 'boolean', false),
    e('matter.0.controller.7.info.connection', 'indicator.connected', 'boolean', false),
];
eq('matter scopes reach the node folder', L.lockDetectionScopes(`${M}.ACTUAL`, 'folder'), [M, 'matter.0.controller.7']);
eq('matter from ACTUAL', L.detectLockDps(`${M}.ACTUAL`, matter), {
    lockPreset: 'typedetector',
    lockCommandDp: `${M}.SET`,
    cmdOpenDp: `${M}.OPEN`,
    batteryDp: 'matter.0.controller.7.PowerSource-2.BATTERY',
    batteryMode: 'percent',
});
eq('matter from SET reads ACTUAL', L.detectLockDps(`${M}.SET`, matter), {
    lockPreset: 'typedetector',
    datapoint: `${M}.ACTUAL`,
    lockCommandDp: `${M}.SET`,
    cmdOpenDp: `${M}.OPEN`,
    batteryDp: 'matter.0.controller.7.PowerSource-2.BATTERY',
    batteryMode: 'percent',
});

const HD = 'hm-rpc.1.002A0000000000';
const hmip = [
    e(`${HD}.0.ERROR_JAMMED`, '', 'boolean', false),
    e(`${HD}.0.LOW_BAT`, 'indicator.lowbat', 'boolean', false),
    e(`${HD}.0.OPERATING_VOLTAGE`, 'value.voltage', 'number', false),
    e(`${HD}.0.UNREACH`, 'indicator.unreach', 'boolean', false),
    e(`${HD}.1.ACTIVITY_STATE`, '', 'number', false),
    e(`${HD}.1.LOCK_STATE`, '', 'number', false),
    e(`${HD}.1.LOCK_TARGET_LEVEL`, '', 'number', true),
    e(`${HD}.1.PROCESS`, '', 'number', false),
];
eq('hmip scopes include the device', L.lockDetectionScopes(`${HD}.1.LOCK_STATE`, 'device'), [`${HD}.1`, HD]);
eq('hmip', L.detectLockDps(`${HD}.1.LOCK_STATE`, hmip), {
    lockPreset: 'hmip_dld',
    lockCommandDp: `${HD}.1.LOCK_TARGET_LEVEL`,
    movingDp: `${HD}.1.ACTIVITY_STATE`,
    movingValues: '1,2',
    errorDp: `${HD}.0.ERROR_JAMMED`,
    batteryDp: `${HD}.0.OPERATING_VOLTAGE`,
    batteryMode: 'voltage',
    batteryLowVoltage: 3.6,
    unreachDp: `${HD}.0.UNREACH`,
});

const K = 'hm-rpc.0.KEQ0000000';
const keymatic = [
    e(`${K}.0.LOWBAT`, 'indicator.lowbat', 'boolean', false),
    e(`${K}.0.STICKY_UNREACH`, 'indicator.unreach.sticky', 'boolean', true),
    e(`${K}.0.UNREACH`, 'indicator.unreach', 'boolean', false),
    e(`${K}.1.DIRECTION`, 'indicator.direction', 'number', false),
    e(`${K}.1.ERROR`, 'indicator.error', 'number', false),
    e(`${K}.1.OPEN`, 'button', 'boolean', true),
    e(`${K}.1.STATE`, 'switch.lock', 'boolean', true),
    e(`${K}.1.STATE_UNCERTAIN`, '', 'boolean', false),
];
eq('keymatic', L.detectLockDps(`${K}.1.STATE`, keymatic), {
    lockPreset: 'typedetector',
    cmdOpenDp: `${K}.1.OPEN`,
    movingDp: `${K}.1.DIRECTION`,
    movingValues: '1,2',
    errorDp: `${K}.1.ERROR`,
    errorValues: '1,2',
    batteryDp: `${K}.0.LOWBAT`,
    unreachDp: `${K}.0.UNREACH`,
});

const N = 'nuki-local.0.ABCDEF12';
const nuki = [
    e(`${N}.activity.lastActionText`, 'text', 'string', false),
    e(`${N}.activity.lastDate`, 'date', 'string', false),
    e(`${N}.activity.lastUser`, 'text', 'string', false),
    e(`${N}.battery.critical`, 'indicator.maintenance', 'boolean', false),
    e(`${N}.battery.keypadCritical`, 'indicator.maintenance', 'boolean', false),
    e(`${N}.battery.percent`, 'value.battery', 'number', false),
    e(`${N}.commands.lock`, 'button', 'boolean', true),
    e(`${N}.commands.lockNgo`, 'button', 'boolean', true),
    e(`${N}.commands.unlatch`, 'button', 'boolean', true),
    e(`${N}.commands.unlock`, 'button', 'boolean', true),
    e(`${N}.status.doorOpen`, 'sensor.door', 'boolean', false),
    e(`${N}.status.lockState`, 'value', 'number', false),
    e(`${N}.status.locked`, 'indicator', 'boolean', false),
];
eq('nuki-local', L.detectLockDps(`${N}.status.lockState`, nuki), {
    lockPreset: 'nuki_local',
    cmdLockDp: `${N}.commands.lock`,
    cmdUnlockDp: `${N}.commands.unlock`,
    cmdOpenDp: `${N}.commands.unlatch`,
    lastActionDp: `${N}.activity.lastActionText`,
    lastUserDp: `${N}.activity.lastUser`,
    lastTimeDp: `${N}.activity.lastDate`,
    batteryDp: `${N}.battery.percent`,
    batteryMode: 'percent',
    windowDp: `${N}.status.doorOpen`,
});

const lbl = (a) => `<${a}>`;
const NUKI_ACTIONS = { 0: 'NO_ACTION', 1: 'UNLOCK', 2: 'LOCK', 3: 'UNLATCH', 4: 'LOCK_N_GO' };
eq('last action 3 → open label', L.lastActionText(3, NUKI_ACTIONS, lbl), '<open>');
eq('last action 4 → states text', L.lastActionText(4, NUKI_ACTIONS, lbl), 'LOCK_N_GO');
eq('last action text without states', L.lastActionText('Unlock', null, lbl), '<unlock>');
eq('last action free text stays', L.lastActionText('Lock ’n’ Go', null, lbl), 'Lock ’n’ Go');
eq('last action empty', L.lastActionText(null, NUKI_ACTIONS, lbl), '');

const X = 'nuki-extended.0.smartlocks.wohnungstuer';
const nukiExt = (doorVal) => [
    e(`${X}._ACTION`, 'value', 'number', true),
    e(`${X}._ACTION.LOCK`, 'button', 'boolean', true),
    e(`${X}._ACTION.UNLATCH`, 'button', 'boolean', true),
    e(`${X}._ACTION.UNLOCK`, 'button', 'boolean', true),
    e(`${X}.state.batteryCharge`, 'state', 'number', false),
    e(`${X}.state.batteryCritical`, 'indicator.lowbat', 'boolean', true),
    { ...e(`${X}.state.doorState`, 'state', 'number', false), val: doorVal },
    e(`${X}.state.doorsensorBatteryCritical`, 'state', 'boolean', false),
    e(`${X}.state.keypadBatteryCritical`, 'state', 'boolean', false),
    e(`${X}.state.lastAction`, 'value', 'number', false),
    e(`${X}.state.lastStateUpdate`, 'date', 'number', false),
    e(`${X}.state.lockState`, 'value', 'number', false),
    e(`${X}.state.locked`, 'sensor.lock', 'boolean', false),
    e(`${X}.logs`, 'json', 'string', false),
];
const nukiExtBase = {
    lockPreset: 'nuki_extended',
    lockCommandDp: `${X}._ACTION`,
    lastActionDp: `${X}.state.lastAction`,
    lastTimeDp: `${X}.state.lastStateUpdate`,
    logDp: `${X}.logs`,
    batteryDp: `${X}.state.batteryCharge`,
    batteryMode: 'percent',
};
eq('nuki-extended scopes include the lock channel', L.lockDetectionScopes(`${X}.state.lockState`, 'channel'), [
    `${X}.state`,
    X,
]);
eq('nuki-extended without door sensor', L.detectLockDps(`${X}.state.lockState`, nukiExt(0)), nukiExtBase);
eq('nuki-extended door value unknown', L.detectLockDps(`${X}.state.lockState`, nukiExt(undefined)), nukiExtBase);
// Key order follows the detection: the door is found with the preset, the battery after.
const { batteryDp: xb, batteryMode: xm, ...nukiExtHead } = nukiExtBase;
eq('nuki-extended with door sensor', L.detectLockDps(`${X}.state.lockState`, nukiExt(2)), {
    ...nukiExtHead,
    windowDp: `${X}.state.doorState`,
    windowOpenValues: '3',
    batteryDp: xb,
    batteryMode: xm,
});
const xo = { lockPreset: 'nuki_extended', lockCommandDp: `${X}._ACTION` };
eq('nuki-extended unlatch → _ACTION 3', L.lockWriteFor('open', xo, `${X}.state.lockState`), {
    dp: `${X}._ACTION`,
    value: 3,
});
eq('nuki-extended lock → _ACTION 2', L.lockWriteFor('lock', xo, `${X}.state.lockState`), {
    dp: `${X}._ACTION`,
    value: 2,
});
eq('nuki-extended 254 = jammed', L.resolveLockState(254, L.lockReadMap(xo)), 'jammed');
eq('nuki-extended 6 = unlocked', L.resolveLockState(6, L.lockReadMap(xo)), 'unlocked');

// nuki-extended `logs`: the anonymised test run from #1092 (one entry per way).
const log = [
    {
        name: 'User4',
        accountUserId: 7350918264,
        action: 3,
        trigger: 0,
        state: 0,
        source: 0,
        date: '2026-12-11T13:10:46.000Z',
    },
    { name: 'User3', action: 3, trigger: 255, state: 0, source: 1, date: '2026-12-11T13:10:57.000Z' },
    { name: 'User3', action: 3, trigger: 255, state: 0, source: 2, date: '2026-12-11T13:11:05.000Z' },
    { name: '', action: 2, trigger: 2, state: 0, source: 0, date: '2026-12-11T13:10:18.000Z' },
    { name: '', action: 1, trigger: 2, state: 0, source: 0, date: '2026-12-11T13:10:24.000Z' },
    { name: '', action: 2, trigger: 3, state: 0, source: 0, date: '2026-12-10T21:00:01.000Z' },
    { name: 'Nuki Web ()', action: 2, trigger: 0, state: 0, source: 0, date: '2026-12-10T20:24:17.000Z' },
    { name: 'Nuki Keypad', action: 2, trigger: 255, state: 0, source: 0, date: '2026-12-10T08:38:09.000Z' },
    { name: 'Nuki Keypad', action: 3, trigger: 255, state: 225, source: 2, date: '2026-12-06T10:49:46.000Z' },
    { name: '', action: 252, trigger: 0, state: 0, source: 0, date: '2026-12-10T05:16:30.000Z' },
];
const parsed = L.parseLockLog(JSON.stringify(log));
const brief = (x) => [x.action, x.user, x.via, x.failed ? x.reason : 'ok'].join('|');
eq('log: newest first, 252 left out', parsed.map(brief), [
    'open|User3|fingerprint|ok',
    'open|User3|keypadCode|ok',
    'open|User4|app|ok',
    'unlock||button|ok',
    'lock||button|ok',
    'lock||auto|ok',
    'lock|Nuki Web|web|ok',
    'lock|Nuki Keypad|keypadButton|ok',
    'open|Nuki Keypad|fingerprint|wrongFingerprint',
]);
eq('log: time in ms', parsed[0].time, Date.parse('2026-12-11T13:11:05.000Z'));
eq('log: array accepted', L.parseLockLog(log, 2).length, 2);
eq('log: broken JSON', L.parseLockLog('{oops'), []);
eq('log: not a list', L.parseLockLog('{"a":1}'), []);

const Q = 'mqtt.0.nuki.lock';
const nukihub = [
    e(`${Q}.action`, '', 'string', true),
    e(`${Q}.battery.level`, '', 'number', false),
    e(`${Q}.state`, '', 'string', false),
];
eq('nukihub', L.detectLockDps(`${Q}.state`, nukihub), {
    lockPreset: 'nukihub',
    lockCommandDp: `${Q}.action`,
    batteryDp: `${Q}.battery.level`,
    batteryMode: 'percent',
});

// A shared alias folder: the grandparent is a folder of other devices.
eq('alias folder is not searched', L.lockDetectionScopes('alias.0.Haus.Tuer.SET', 'folder'), ['alias.0.Haus.Tuer']);
eq('adapter root is not searched', L.lockDetectionScopes('mqtt.0.lock.state', 'device'), ['mqtt.0.lock']);
eq('unknown device: nothing', L.detectLockDps('x.0.a.b', [e('x.0.a.b', 'value', 'number', false)]), {});

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
