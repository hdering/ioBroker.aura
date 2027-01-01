'use strict';

/**
 * QR code for the ioBroker Visu app: lib/visuApp.js and the message `qrCode`.
 *
 *   node test/visu-app.test.js
 */

const assert = require('assert');
const { buildVisuAppCode, getAddresses } = require('../lib/visuApp');

// ── Stub @iobroker/adapter-core before main.js pulls it in ────────────────────
class FakeAdapter {
    constructor(options) {
        this.name = options.name;
        this.namespace = 'aura.0';
        this.config = { webInstance: 'web.0' };
        this.log = { info() {}, warn() {}, error() {}, debug() {} };
    }
    on() {}
}
const corePath = require.resolve('@iobroker/adapter-core');
require.cache[corePath] = {
    id: corePath,
    filename: corePath,
    loaded: true,
    exports: { Adapter: FakeAdapter },
};
const createAdapter = require('../main.js');

const PASSWORD = 'pa|ss|https:wörd';
const web = (native) => ({
    _id: 'system.adapter.web.0',
    type: 'instance',
    common: { enabled: true, host: 'pi' },
    native: { port: 8082, bind: '0.0.0.0', secure: false, auth: false, ...native },
});
const cloud = (n, native, enabled = true) => ({
    _id: `system.adapter.cloud.${n}`,
    type: 'instance',
    common: { enabled, host: 'pi' },
    native: { useCredentials: true, server: 'iobroker.pro', ...native },
});
const ipv4 = (address, internal = false) => ({ family: 'IPv4', internal, address, netmask: '255.255.255.0' });
const HOST = {
    native: {
        hardware: {
            networkInterfaces: {
                lo: [ipv4('127.0.0.1', true)],
                docker0: [ipv4('172.17.0.1')],
                tun0: [ipv4('100.64.0.5')],
                eth0: [{ family: 'IPv6', internal: false, address: 'fe80::1' }, ipv4('192.168.1.10')],
            },
        },
    },
};

function createDeps({ webObj = web(), clouds = [], alive = true, answer } = {}) {
    const asked = [];
    const log = [];
    const objects = { 'system.adapter.web.0': webObj, 'system.host.pi': HOST };
    return {
        asked,
        log,
        getObject: async (id) => objects[id] || null,
        getInstances: async () => clouds,
        isAlive: async () => alive,
        sendTo: async (instance, command, message) => {
            asked.push({ instance, command, message });
            if (answer instanceof Error) {
                throw answer;
            }
            // as cloud does it
            return answer ?? btoa(`iotConfig|port:1|ips:|cu:me@example.com|cp:${PASSWORD}|https:false|auth:false`);
        },
        debug: (text) => log.push(text),
    };
}
const read = (code) => Buffer.from(code, 'base64').toString('utf8');

(async () => {
    // the whole line: the address in the own network first, no container network
    assert.strictEqual(
        read(await buildVisuAppCode(createDeps(), 'web.0')),
        'iotConfig|port:8082|ips:192.168.1.10/255.255.255.0,100.64.0.5/255.255.255.0|cu:|cp:|https:false|auth:false|app:aura',
    );
    assert.match(
        read(await buildVisuAppCode(createDeps({ webObj: web({ port: 443, secure: true, auth: true }) }), 'web.0')),
        /^iotConfig\|port:443\|.*\|https:true\|auth:true\|app:aura$/,
    );
    console.log('\u2713 names the web instance and Aura as the application');

    assert.strictEqual(await buildVisuAppCode(createDeps(), ''), '');
    assert.strictEqual(await buildVisuAppCode(createDeps(), 'web.7'), '');
    console.log('\u2713 no code without a web instance');

    assert.deepStrictEqual(await getAddresses(createDeps(), web({ bind: '192.168.1.77' })), ['192.168.1.77']);
    assert.deepStrictEqual(await getAddresses(createDeps(), web({ bind: '127.0.0.1' })), []);
    console.log('\u2713 names only addresses another device can reach');

    let deps = createDeps({
        clouds: [
            cloud(1, {}, false),
            cloud(2, { server: 'iobroker.net' }),
            cloud(3, { useCredentials: false }),
            cloud(4, { credentialType: 'manager', credentialId: 'pro' }),
        ],
    });
    assert.ok(read(await buildVisuAppCode(deps, 'web.0')).includes(`|cu:me@example.com|cp:${PASSWORD}|https:false|`));
    assert.deepStrictEqual(deps.asked, [
        {
            instance: 'cloud.4',
            command: 'qrCode',
            message: { instance: 'web.0', credentialType: 'manager', credentialId: 'pro' },
        },
    ]);
    console.log('\u2713 takes the account from the first cloud instance the app can use');

    for (const answer of [{ error: 'error_ssl' }, new Error('timeout'), '']) {
        deps = createDeps({ clouds: [cloud(0)], answer });
        assert.match(read(await buildVisuAppCode(deps, 'web.0')), /\|cu:\|cp:\|https:false\|auth:false\|app:aura$/);
    }
    deps = createDeps({ clouds: [cloud(0)], alive: false });
    assert.match(read(await buildVisuAppCode(deps, 'web.0')), /\|cu:\|cp:\|/);
    assert.deepStrictEqual(deps.asked, []);
    console.log('\u2713 without an account the code describes the local network');

    const aura = createAdapter({});
    const answers = [];
    const objects = { 'system.adapter.web.0': web(), 'system.host.pi': HOST };
    aura.getForeignObjectAsync = async (id) => objects[id] || null;
    aura.getForeignObjectsAsync = async () => ({});
    aura.sendTo = (_to, _command, answer) => answers.push(answer);
    await aura.onMessage({ command: 'qrCode', from: 'system.adapter.admin.0', callback: { id: 1 } });
    await aura.onMessage({ command: 'qrCode', from: 'system.adapter.web.0', callback: { id: 2 } });
    assert.match(read(answers[0]), /\|app:aura$/);
    assert.strictEqual(answers[1], '');
    console.log('\u2713 the instance answers with the code only to the admin');
    // main.js keeps timers of its own
    process.exit(0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
