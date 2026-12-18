'use strict';

/**
 * Aura's own settings and relays do not stay at ack=false.
 *
 * The Admin health check (Mio) lists datapoints that have stood unacknowledged for
 * days as commands the adapter never took: config.themeMode.*, admin.pinHash,
 * timers.<id>.config/enabled, clients.<id>.speech.*, calendar.request/clientError.
 * Checked here against the real onStateChange of main.js:
 *
 *   - a write without ack is confirmed with the same value, nothing else runs
 *   - the acknowledged echo is processed like before (timer ingested) and not confirmed again
 *   - calendar.request / calendar.clientError are confirmed after they were taken
 *   - relays with a handler of their own (navigate.url, popup.open, speech.say) are left alone
 *
 *   node test/own-state-ack.test.js
 */

const assert = require('assert');

class FakeAdapter {
    constructor(options) {
        this.name = options.name;
        this.namespace = 'aura.0';
        this.log = { info() {}, warn() {}, error() {}, debug() {} };
    }
    on() {}
}
const corePath = require.resolve('@iobroker/adapter-core');
require.cache[corePath] = { id: corePath, filename: corePath, loaded: true, exports: { Adapter: FakeAdapter } };

const createAdapter = require('../main.js');

function makeAdapter() {
    const a = createAdapter({});
    const writes = [];
    a.config = {};
    a.setForeignStateAsync = async (id, st) => void writes.push({ id, ...st });
    a.setStateAsync = async (id, val, ack) => {
        const st = val && typeof val === 'object' && 'val' in val ? val : { val, ack: !!ack };
        writes.push({ id: `aura.0.${id}`, ...st });
    };
    a.getStateAsync = async () => null;
    a.getObjectAsync = async () => ({ common: {} });
    a.setObjectNotExistsAsync = async () => {};
    a._timerState = new Map();
    a._timerNextSoon = null;
    return { a, writes };
}

(async () => {
    let n = 0;
    const test = async (name, fn) => {
        await fn();
        n++;
        console.log(`  ok  ${name}`);
    };

    for (const rel of [
        'config.themeMode.frontend',
        'config.themeMode.adminUi',
        'admin.pinHash',
        'timers.w-1779308090017.config',
        'timers.t-1797370943490.enabled',
        'clients.4ed3a93de1261.speech.muted',
        'clients.4ed3a93de1261.speech.volume',
    ]) {
        await test(`${rel}: write without ack is confirmed`, async () => {
            const { a, writes } = makeAdapter();
            await a.onStateChange(`aura.0.${rel}`, { val: 'x', ack: false, ts: 1 });
            assert.deepStrictEqual(writes, [{ id: `aura.0.${rel}`, val: 'x', ack: true }]);
        });
    }

    await test('timer: the write is taken on the acknowledged echo, not confirmed twice', async () => {
        const { a, writes } = makeAdapter();
        const cfg = JSON.stringify({ title: 'T', events: [] });
        await a.onStateChange('aura.0.timers.w1.config', { val: cfg, ack: false, ts: 1 });
        assert.strictEqual(a._timerState.has('w1'), false);
        await a.onStateChange('aura.0.timers.w1.config', { val: cfg, ack: true, ts: 2 });
        assert.strictEqual(a._timerState.get('w1').payload.title, 'T');
        assert.strictEqual(writes.length, 1);
    });

    await test('a failed confirmation falls through to the handler', async () => {
        const { a } = makeAdapter();
        a.setForeignStateAsync = async () => {
            throw new Error('down');
        };
        await a.onStateChange('aura.0.timers.w1.enabled', { val: false, ack: false, ts: 1 });
        assert.strictEqual(a._timerState.get('w1').enabled, false);
    });

    await test('calendar.clientError is logged and confirmed', async () => {
        const { a, writes } = makeAdapter();
        await a.onStateChange('aura.0.calendar.clientError', { val: 'boom', ack: false, ts: 1 });
        assert.deepStrictEqual(writes, [{ id: 'aura.0.calendar.clientError', val: 'boom', ack: true }]);
    });

    await test('calendar.request is confirmed, also when it cannot be read', async () => {
        const { a, writes } = makeAdapter();
        await a.onStateChange('aura.0.calendar.request', { val: 'not json', ack: false, ts: 1 });
        assert.deepStrictEqual(writes, [{ id: 'aura.0.calendar.request', val: 'not json', ack: true }]);
        writes.length = 0;
        await a.onStateChange('aura.0.calendar.request', { val: 'not json', ack: true, ts: 2 });
        assert.deepStrictEqual(writes, []);
    });

    for (const rel of ['navigate.url', 'popup.open', 'speech.say', 'clients.c1.speech.say']) {
        await test(`${rel}: left to its own handler`, async () => {
            const { a, writes } = makeAdapter();
            await a.onStateChange(`aura.0.${rel}`, { val: 'x', ack: false, ts: 1 });
            assert.deepStrictEqual(writes, []);
        });
    }

    await test('foreign datapoints are never confirmed', async () => {
        const { a, writes } = makeAdapter();
        await a.onStateChange('aura.1.config.themeMode.frontend', { val: 'dark', ack: false, ts: 1 });
        assert.deepStrictEqual(writes, []);
    });

    console.log(`own-state-ack: ${n} passed`);
    process.exit(0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
