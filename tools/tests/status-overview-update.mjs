// Statusübersicht: category "Firmware-Updates" (#1070) — detection by name, value
// reading, default off, and the extra patterns.
//
//   node tools/tests/status-overview-update.mjs
//
// No dev server: categoryOf, evaluateItem, isCategoryOn … are pure.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-status-update-${process.pid}.mjs`);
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

const dp = (id, type = 'boolean', role = 'indicator', over = {}) => ({
    id,
    name: id.split('.').slice(-2).join('.'),
    type,
    role,
    rooms: ['Flur'],
    funcs: [],
    logging: [],
    ...over,
});

const ON = { catUpdate: true };

// ── Default off ──────────────────────────────────────────────────────────────
eq('isCategoryOn: update off by default', m.isCategoryOn({}, 'update'), false);
eq('isCategoryOn: update on with catUpdate', m.isCategoryOn(ON, 'update'), true);
eq('isCategoryOn: battery still on by default', m.isCategoryOn({}, 'battery'), true);
eq(
    'discovery keys carry catUpdate + updateExtraPatterns',
    ['catUpdate', 'updateExtraPatterns'].every((k) => m.STATUS_DISCOVERY_KEYS.includes(k)),
    true,
);

// ── Detection ────────────────────────────────────────────────────────────────
const hm = dp('hm-rpc.1.000A1B2C3D4E5F.0.UPDATE_PENDING');
eq('off: HomeMatic UPDATE_PENDING not listed', m.categoryOf(hm, {}), null);
eq('HomeMatic UPDATE_PENDING', m.categoryOf(hm, ON), 'update');
eq('zigbee2mqtt update_available', m.categoryOf(dp('zigbee2mqtt.0.0x00158d0001.update_available'), ON), 'update');
eq(
    'zigbee2mqtt update.state (text)',
    m.categoryOf(dp('zigbee2mqtt.0.0x00158d0001.update.state', 'string', 'text'), ON),
    'update',
);
eq('Shelly firmware flag', m.categoryOf(dp('shelly.0.SHSW-25#A1B2C3#1.firmware'), ON), 'update');
eq(
    'Shelly firmwareupdate button is no indicator',
    m.categoryOf(dp('shelly.0.SHSW-25#A1B2C3#1.firmwareupdate', 'boolean', 'button'), ON),
    null,
);
eq('a "firmware" flag outside Shelly is not guessed', m.categoryOf(dp('mqtt.0.foo.firmware'), ON), null);
eq('UniFi upgradable', m.categoryOf(dp('unifi.0.default.devices.aa:bb.upgradable'), ON), 'update');
eq(
    'a version text is no update indicator',
    m.categoryOf(dp('shelly.0.SHSW-25#A1B2C3#1.version', 'string', 'text'), ON),
    null,
);
eq(
    'UNREACH stays unreach',
    m.categoryOf(dp('hm-rpc.1.000A1B2C3D4E5F.0.UNREACH', 'boolean', 'indicator.unreach'), ON),
    'unreach',
);
eq(
    'extra pattern',
    m.categoryOf(dp('mqtt.0.tasmota.info.newfw', 'string', 'state'), { ...ON, updateExtraPatterns: '/info\\.newfw$/' }),
    'update',
);
eq(
    'extra pattern needs the category on',
    m.categoryOf(dp('mqtt.0.tasmota.info.newfw', 'string', 'state'), { updateExtraPatterns: '/info\\.newfw$/' }),
    null,
);

// ── Values ───────────────────────────────────────────────────────────────────
const label = (val) => m.evaluateItem(hm, val, 'update', ON, undefined, true)?.label ?? null;
const sev = (val) => m.evaluateItem(hm, val, 'update', ON)?.severity ?? null;
eq('true → Update verfügbar', label(true), 'Update verfügbar');
eq('true is a hint (warn)', sev(true), 'warn');
eq('false → Aktuell (ok)', label(false), 'Aktuell');
eq('false is no hint', sev(false), null);
eq('1 → verfügbar', label(1), 'Update verfügbar');
eq('"available" → verfügbar', label('available'), 'Update verfügbar');
eq('"NEW_FIRMWARE_AVAILABLE" → verfügbar', label('NEW_FIRMWARE_AVAILABLE'), 'Update verfügbar');
eq('"updating" → läuft', label('updating'), 'Update läuft');
eq('"idle" → Aktuell', label('idle'), 'Aktuell');
eq('"UP_TO_DATE" → Aktuell', label('UP_TO_DATE'), 'Aktuell');
eq('"true" (text) → verfügbar', label('true'), 'Update verfügbar');
eq('null → Aktuell', label(null), 'Aktuell');

// ── Real datapoints from #1070 (hm-rpc HmIP, shelly) ─────────────────────────
const fwState = dp('hm-rpc.0.000A18A98A9B04.0.FIRMWARE_UPDATE_STATE', 'string', 'info.status');
const fwPending = dp('hm-rpc.0.000A18A98A9B04.0.UPDATE_PENDING', 'boolean', 'indicator');
const otherPending = dp('hm-rpc.0.002CE0C9990EF4.0.UPDATE_PENDING', 'boolean', 'indicator');
const shellyFw = dp('shelly.1.shellyplussmoke#2cbcbbf70918#1.firmware', 'boolean', 'state');
eq('HmIP FIRMWARE_UPDATE_STATE', m.categoryOf(fwState, ON), 'update');
eq('Shelly firmware (role state, instance 1)', m.categoryOf(shellyFw, ON), 'update');
eq(
    'Shelly firmwareupdateProgress (number) is no indicator',
    m.categoryOf(dp('shelly.1.shellyplussmoke#2cbcbbf70918#1.firmwareupdateProgress', 'number', 'value'), ON),
    null,
);
const st = (val) => m.evaluateItem(fwState, val, 'update', ON, undefined, true)?.label ?? null;
for (const [v, want] of [
    ['UP_TO_DATE', 'Aktuell'],
    ['LIVE_UP_TO_DATE', 'Aktuell'],
    ['NEW_FIRMWARE_AVAILABLE', 'Update verfügbar'],
    ['LIVE_NEW_FIRMWARE_AVAILABLE', 'Update verfügbar'],
    ['DELIVER_FIRMWARE_IMAGE', 'Wird übertragen'],
    ['LIVE_DELIVER_FIRMWARE_IMAGE', 'Wird übertragen'],
    ['READY_FOR_UPDATE', 'Update verfügbar'],
    ['DO_UPDATE_PENDING', 'Update verfügbar'],
    ['PERFORMING_UPDATE', 'Update läuft'],
    ['BACKGROUND_UPDATE_NOT_SUPPORTED', 'Aktuell'],
]) {
    eq(`FIRMWARE_UPDATE_STATE ${v}`, st(v), want);
}
const ids = (list) => list.map((c) => c.dp.id);
eq(
    'one row per HmIP channel: the text state wins over UPDATE_PENDING',
    ids(
        m.dedupeUpdates([
            { dp: fwPending, cat: 'update' },
            { dp: fwState, cat: 'update' },
            { dp: otherPending, cat: 'update' },
        ]),
    ),
    [fwState.id, otherPending.id],
);

// ── Row action "Shelly: Firmware-Update starten" ───────────────────────────
const preset = m.ROW_ACTION_PRESETS.find((p) => p.key === 'shelly-firmware').action;
eq('preset shows on a Shelly update row', m.actionsFor([preset], 'update', shellyFw.id).length, 1);
eq('preset hidden on a HomeMatic update row', m.actionsFor([preset], 'update', fwState.id).length, 0);
eq('preset hidden on other categories', m.actionsFor([preset], 'battery', shellyFw.id).length, 0);
eq(
    'preset targets the firmwareupdate button',
    m.fillRowTemplate(preset.targetDp, { id: shellyFw.id, device: 'x', name: 'n' }),
    'shelly.1.shellyplussmoke#2cbcbbf70918#1.firmwareupdate',
);
eq(
    'action without idPattern shows everywhere',
    m.actionsFor([{ label: 'A', targetDp: 'x', value: '1' }], 'update', fwState.id).length,
    1,
);
eq(
    'idPattern as /regex/',
    m.actionsFor([{ label: 'A', targetDp: 'x', value: '1', idPattern: '/^hm-rpc\.0\./' }], 'update', fwState.id).length,
    1,
);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
