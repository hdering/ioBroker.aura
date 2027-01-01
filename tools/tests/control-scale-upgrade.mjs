/**
 * Update from before 1.5.0: a changed font size must not enlarge icons and controls.
 * Run: node tools/tests/control-scale-upgrade.mjs
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { pinControlScale } = require('../../lib/controlScaleUpgrade.js');

let pass = 0;
let fail = 0;
const check = (name, ok, info = '') => {
    ok ? pass++ : fail++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` - ${info}`}`);
};
const app = (frontend) => JSON.stringify({ state: { frontend, other: 1 }, version: 0 });
const dash = (settings, section) =>
    JSON.stringify({ state: { layouts: [{ id: 'a', settings, sections: [{ id: 's', settings: section }] }] } });
const scaleOf = (raw) => raw && JSON.parse(raw).state.frontend.controlScale;

const out = pinControlScale(app({ fontScale: 1.3, gridGap: 8 }), dash());
check('font size 130 %: controls pinned to 100 %', scaleOf(out) === 1, out);
check(
    '…nothing else changes',
    JSON.stringify(JSON.parse(out)) ===
        JSON.stringify({ version: 0, state: { frontend: { fontScale: 1.3, gridGap: 8, controlScale: 1 }, other: 1 } }),
    out,
);
check('…a second run changes nothing', pinControlScale(out, dash()) === null);
check('a smaller font size counts too', scaleOf(pinControlScale(app({ fontScale: 0.9 }), dash())) === 1);
check('font size of a layout only', scaleOf(pinControlScale(app({ fontScale: 1 }), dash({ fontScale: 1.2 }))) === 1);
check('font size of a section only', scaleOf(pinControlScale(app({}), dash({}, { fontScale: 1.2 }))) === 1);
check('…without a stored app config', scaleOf(pinControlScale('', dash({ fontScale: 1.2 }))) === 1);
check('font size 100 %: untouched', pinControlScale(app({ fontScale: 1 }), dash({ fontScale: 1 })) === null);
check('no font size: untouched', pinControlScale(app({}), dash()) === null);
check('own control size: untouched', pinControlScale(app({ fontScale: 1.3, controlScale: 1.5 }), dash()) === null);
for (const bad of ['{broken', '[]', '5']) {
    check(`unreadable app config ${bad}: untouched`, pinControlScale(bad, dash({ fontScale: 1.2 })) === null);
}
check(
    'unreadable dashboard: the global size still counts',
    scaleOf(pinControlScale(app({ fontScale: 1.3 }), 'x')) === 1,
);

// the adapter: only for the first start of an existing installation, before the object is written
const Module = require('node:module');
const load = Module._load;
Module._load = function (id, ...rest) {
    if (id === '@iobroker/adapter-core') {
        return {
            Adapter: class {
                constructor(o) {
                    Object.assign(this, o);
                }
                on() {}
            },
            getAbsoluteDefaultDataDir: () => '.',
        };
    }
    return load.call(this, id, ...rest);
};
const startAdapter = require('../../main.js');
Module._load = load;
const run = async (native, established, failWrite = false) => {
    const aura = startAdapter({});
    const order = [];
    const obj = { _id: 'system.adapter.aura.0', common: {}, native };
    aura.namespace = 'aura.0';
    aura.config = {};
    aura.log = { info() {}, debug() {}, warn: () => order.push('warn'), error() {} };
    aura.encrypt = (v) => v;
    aura._wantLocalLinks = async () => ({});
    aura._decideOwnPort = async () => ({ ownPort: true, established, reason: 'r' });
    aura.getForeignObjectAsync = async () => obj;
    aura.setForeignObjectAsync = async () => order.push('object');
    aura.getStateAsync = async (id) => ({ val: id === 'config.app-config' ? app({ fontScale: 1.3 }) : dash() });
    aura.setStateAsync = async (id, st) => {
        if (failWrite) {
            throw new Error('no');
        }
        order.push(`${id}:${scaleOf(st.val)}:${st.ack}`);
    };
    await aura._syncOwnInstanceObject();
    return order.join(' ');
};
let o = await run({ port: 8095 }, true);
check('existing installation: state first, then the object', o === 'config.app-config:1:true object', o);
o = await run({ port: 8095 }, undefined);
check('new installation: no write', o === 'object', o);
o = await run({ port: 8095, ownPort: true }, true);
check('version that knows ownPort (1.5.0 or newer): no write', !o.includes('app-config'), o);
o = await run({ port: 8095 }, true, true);
check('a failed write does not stop the start', o === 'warn object', o);

console.log(`\ncontrol-scale-upgrade: ${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
