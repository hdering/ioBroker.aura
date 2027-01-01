'use strict';

/**
 * Visibility per ioBroker user (#1091) inside the adapter: _enforcePinVault with
 * restricted views next to PIN views, the restore of a PIN view inside a
 * restricted one, the viewer from the web extension's header, the MCP's
 * split/inflate, and the header the web extension forwards.
 *
 * `@iobroker/adapter-core` is stubbed out, as in config-revision.test.js.
 *
 *   node test/access-vault-adapter.test.js
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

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
const { VaultFile, DEFAULT_VAULT } = require('../lib/security/dashboardVault');
const { forwardHeaders } = require('../lib/webExtension');

const dirs = [];
function makeAdapter() {
    const a = createAdapter({});
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-acc-'));
    dirs.push(dir);
    a.vault = new VaultFile(dir);
    const data = DEFAULT_VAULT();
    data.serverSecret = 'x'.repeat(64);
    data.accessMode = 'both';
    a.vault.save(data);
    const states = new Map();
    a.getStateAsync = async (id) => states.get(id) ?? null;
    a.setStateAsync = async (id, st) => {
        states.set(id, { val: st.val, ack: st.ack });
    };
    a.setObjectNotExistsAsync = async () => {};
    a.getForeignObjectsAsync = async (pattern) => {
        if (pattern.startsWith('system.user.')) {
            return {
                'system.user.kind': { common: { name: 'Kind' } },
                'system.user.mama': { common: { name: 'Mama' } },
            };
        }
        return {
            'system.group.eltern': {
                common: { name: 'Eltern', members: ['system.user.mama'], acl: { state: { write: true } } },
            },
            'system.group.kinder': {
                common: { name: 'Kinder', members: ['system.user.kind'], acl: { state: { write: false } } },
            },
        };
    };
    const dashboard = () => JSON.parse(states.get('config.dashboard').val).state;
    const save = async (config) => {
        const st = { val: JSON.stringify({ state: config, version: 0 }) };
        states.set('config.dashboard', st);
        await a._enforcePinVault(st);
    };
    return { a, dashboard, save };
}

function editorConfig() {
    return {
        layouts: [
            {
                id: 'l1',
                slug: 'haus',
                sections: [
                    {
                        id: 'sAlarm',
                        name: 'Alarm',
                        slug: 'alarm',
                        access: { groups: ['eltern'] },
                        tabs: [
                            { id: 'tA', name: 'Anlage', slug: 'anlage', widgets: [{ id: 'wAlarm', type: 'alarm' }] },
                            {
                                id: 'tP',
                                name: 'Codes',
                                slug: 'codes',
                                pin: '4321',
                                widgets: [{ id: 'wCodes', type: 'value' }],
                            },
                        ],
                    },
                    {
                        id: 'sHaus',
                        name: 'Haus',
                        slug: 'haus',
                        tabs: [
                            { id: 'tOpen', name: 'Licht', slug: 'licht', widgets: [{ id: 'wLicht', type: 'switch' }] },
                            { id: 'tPin', name: 'Tresor', slug: 'tresor', pin: '1111', widgets: [{ id: 'wTresor' }] },
                        ],
                    },
                ],
            },
        ],
    };
}

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('editor save: restricted section out of the state, its PIN tab in the PIN vault', async () => {
    const { a, dashboard, save } = makeAdapter();
    await save(editorConfig());
    const pub = JSON.stringify(dashboard());
    assert.ok(!pub.includes('wAlarm') && !pub.includes('wCodes') && !pub.includes('eltern'), pub);
    assert.ok(pub.includes('wLicht'));
    const data = a.vault.load();
    assert.ok(data.access['section:sAlarm'], 'restricted section stored');
    assert.ok(data.sections['tab:sAlarm:tP'], 'PIN tab inside it stored in the PIN vault');
    assert.ok(data.sections['tab:sHaus:tPin'], 'other PIN tab stored');
    const inner = data.access['section:sAlarm'].node.tabs.find((t) => t.id === 'tP');
    assert.strictEqual(inner.pinProtected, true, 'the access node holds the PIN stub');
    assert.strictEqual(inner.pinLength, 4, 'and it is stamped');
});

test('a save with stubs and a new PIN elsewhere keeps the PIN view inside the restricted one', async () => {
    const { a, dashboard, save } = makeAdapter();
    await save(editorConfig());
    // What a frontend / an editor that never read the vault would send, plus a new PIN.
    const next = dashboard();
    next.layouts[0].sections[1].tabs[0].pin = '2222';
    await save(next);
    const data = a.vault.load();
    assert.ok(data.sections['tab:sAlarm:tP'], 'PIN content inside the restricted section survives');
    assert.ok(data.sections['tab:sHaus:tOpen'], 'the new PIN view is stored');
    assert.ok(data.access['section:sAlarm'], 'restricted section still stored');
    assert.ok(!JSON.stringify(dashboard()).includes('wAlarm'));
});

test('a clean config does not re-enter', async () => {
    const { a, dashboard, save } = makeAdapter();
    await save(editorConfig());
    const before = JSON.stringify(dashboard());
    let writes = 0;
    const orig = a.setStateAsync;
    a.setStateAsync = async (...args) => {
        writes++;
        return orig(...args);
    };
    await a._enforcePinVault({ val: JSON.stringify({ state: JSON.parse(before), version: 0 }) });
    assert.strictEqual(writes, 0);
});

test('deleting the restricted section drops its entry', async () => {
    const { a, dashboard, save } = makeAdapter();
    await save(editorConfig());
    const next = dashboard();
    next.layouts[0].sections.shift();
    await save(next);
    assert.ok(!a.vault.load().access['section:sAlarm']);
});

test('removing a PIN inside a restricted view restores it there', async () => {
    const { a, save } = makeAdapter();
    await save(editorConfig());
    const entry = a.vault.load().sections['tab:sAlarm:tP'];
    const ok = await a._restoreProtectedView('tab:sAlarm:tP', entry.content);
    assert.strictEqual(ok, true);
    const tab = a.vault.load().access['section:sAlarm'].node.tabs.find((t) => t.id === 'tP');
    assert.ok(!tab.pinProtected && tab.widgets.some((w) => w.id === 'wCodes'), JSON.stringify(tab));
});

test('viewer: X-Aura-User only over the local socket', async () => {
    const { a } = makeAdapter();
    const VIA_IPC = Symbol.for('iobroker.aura.viaIpc');
    const tcp = await a._accessViewer({ headers: { 'x-aura-user': 'mama' } });
    assert.strictEqual(tcp.user, null, 'TCP: header ignored');
    const ipc = await a._accessViewer({ headers: { 'x-aura-user': 'mama' }, [VIA_IPC]: true });
    assert.deepStrictEqual(ipc, { user: 'mama', groups: ['eltern'], all: false, stateWrite: true });
    const kid = await a._accessViewer({ headers: { 'x-aura-user': 'system.user.kind' }, [VIA_IPC]: true });
    assert.strictEqual(kid.user, 'kind');
    assert.strictEqual(kid.stateWrite, false);
    const admin = await a._accessViewer({ headers: { 'x-aura-user': 'admin' }, [VIA_IPC]: true });
    assert.strictEqual(admin.all, true);
});

test('MCP: inflate for reading, split before writing', async () => {
    const { a, dashboard, save } = makeAdapter();
    await save(editorConfig());
    const full = a.inflateAccessLayouts(dashboard().layouts);
    assert.ok(JSON.stringify(full).includes('wAlarm'), 'MCP sees the restricted section');
    full[0].sections[0].tabs[0].widgets.push({ id: 'wNeu', type: 'value' });
    const stored = a.splitAccessLayouts(full);
    assert.ok(!JSON.stringify(stored).includes('wNeu'), 'not written into the state');
    assert.ok(JSON.stringify(full).includes('wNeu'), 'the caller keeps its copy');
    assert.ok(JSON.stringify(a.vault.load().access['section:sAlarm'].node).includes('wNeu'), 'stored in the vault');
});

test('mode "PIN only": restricted content back in the state, rules kept; "both" splits again', async () => {
    const { a, dashboard, save } = makeAdapter();
    await save(editorConfig());
    const data = a.vault.load();
    data.accessMode = 'pin';
    a.vault.save(data);
    await a._reapplyAccessMode();
    let pub = JSON.stringify(dashboard());
    assert.ok(pub.includes('wAlarm') && pub.includes('eltern'), 'content and rule back in the state');
    assert.ok(!pub.includes('wCodes'), 'the PIN tab inside stays in the PIN vault');
    assert.deepStrictEqual(a.vault.load().access, {}, 'nothing held for users');
    assert.ok(a.vault.load().sections['tab:sAlarm:tP'], 'PIN tab still stored');
    // An editor save in "PIN only" leaves the rule where it is.
    await save(dashboard());
    assert.ok(JSON.stringify(dashboard()).includes('wAlarm'));
    const d2 = a.vault.load();
    d2.accessMode = 'both';
    a.vault.save(d2);
    await a._reapplyAccessMode();
    pub = JSON.stringify(dashboard());
    assert.ok(!pub.includes('wAlarm') && !pub.includes('eltern'), 'split out again');
    assert.ok(a.vault.load().access['section:sAlarm'].node.tabs.find((t) => t.id === 'tP').pinProtected);
});

test('„show with a padlock“: switching rebuilds the stubs in the state', async () => {
    const { a, dashboard, save } = makeAdapter();
    await save(editorConfig());
    const stubOf = () => dashboard().layouts[0].sections.find((x) => x.id === 'sAlarm');
    assert.ok(stubOf().hidden && !stubOf().accessLocked, 'off: anonymous stub');
    const data = a.vault.load();
    data.accessShowLocked = true;
    a.vault.save(data);
    await a._reapplyAccessMode();
    let s = stubOf();
    assert.ok(s.accessProtected && s.accessLocked && !s.hidden && s.name, 'on: named stub with a padlock');
    assert.ok(!JSON.stringify(dashboard()).includes('wAlarm'), 'still no content');
    const d2 = a.vault.load();
    delete d2.accessShowLocked;
    a.vault.save(d2);
    await a._reapplyAccessMode();
    s = stubOf();
    assert.ok(s.hidden && !s.accessLocked && s.name === '', 'off again');
    assert.ok(a.vault.load().access['section:sAlarm'].node.tabs.length, 'content kept');
});

test('PIN reset from the instance settings leaves "ioBroker users only"', () => {
    const { a } = makeAdapter();
    const data = a.vault.load();
    data.accessMode = 'iobroker';
    a.log = { warn() {}, info() {}, debug() {} };
    a._resetAdminPin(data);
    assert.strictEqual(a.vault.load().accessMode, 'both');
});

test('single widget: rule takes it out of the state; with a PIN the PIN stub is what is stored', async () => {
    const { a, dashboard, save } = makeAdapter();
    const cfg = editorConfig();
    const licht = cfg.layouts[0].sections[1].tabs[0];
    licht.widgets.push(
        { id: 'wCam', type: 'camera', title: 'Kamera', datapoint: 'cam.0.url', access: { users: ['mama'] } },
        {
            id: 'wSafe',
            type: 'value',
            title: 'Safe',
            datapoint: 'safe.0.code',
            pin: '2468',
            access: { groups: ['eltern'] },
        },
    );
    await save(cfg);
    const pub = JSON.stringify(dashboard());
    assert.ok(!pub.includes('cam.0.url') && !pub.includes('Kamera') && !pub.includes('safe.0.code'), pub);
    const data = a.vault.load();
    assert.strictEqual(data.access['widget:sHaus:tOpen:wCam'].node.title, 'Kamera');
    const safe = data.access['widget:sHaus:tOpen:wSafe'].node;
    assert.strictEqual(safe.pinProtected, true, 'the access entry holds the PIN stub');
    assert.ok(data.sections['widget:wSafe'], 'widget PIN content in the PIN vault');
    // An editor save with the stubs keeps both.
    await save(dashboard());
    assert.ok(a.vault.load().access['widget:sHaus:tOpen:wCam']);
    assert.ok(a.vault.load().sections['widget:wSafe']);
});

test('a mode with users warns when the web instance asks for no login', async () => {
    const { a } = makeAdapter();
    const warned = [];
    a.log = { info() {}, warn: (m) => warned.push(m), error() {}, debug() {} };
    const web = { native: { port: 8082, auth: false }, common: { host: 'h' }, type: 'instance' };
    a.getForeignObjectAsync = async (id) => (id === 'system.adapter.web.0' ? web : null);

    a.config = { webInstance: 'web.0' };
    assert.deepStrictEqual(await a._webLoginInfo(), {
        instance: 'web.0',
        found: true,
        auth: false,
        port: 8082,
        secure: false,
    });
    await a._warnWebLogin();
    assert.strictEqual(warned.length, 1);
    assert.ok(warned[0].includes('"web.0" has authentication off') && warned[0].includes('anonymous'), warned[0]);

    web.native.auth = true;
    warned.length = 0;
    await a._warnWebLogin();
    assert.strictEqual(warned.length, 0, 'login on: no warning');

    a.config = { webInstance: '' };
    await a._warnWebLogin();
    assert.ok(warned[0].includes('no web instance is set'), warned[0]);

    const data = a.vault.load();
    data.accessMode = 'iobroker';
    a.vault.save(data);
    a.config = { webInstance: 'web.9' };
    warned.length = 0;
    await a._warnWebLogin();
    assert.ok(warned[0].includes('"web.9" does not exist') && warned[0].includes('backend'), warned[0]);

    data.accessMode = 'pin';
    a.vault.save(data);
    warned.length = 0;
    await a._warnWebLogin();
    assert.strictEqual(warned.length, 0, 'PIN only needs no login');
});

test('web extension: client header dropped, login user forwarded', () => {
    const out = forwardHeaders({ headers: { host: 'h', 'x-aura-user': 'admin' }, socket: {}, user: 'kind' }, false);
    assert.strictEqual(out['x-aura-user'], 'kind');
    const anon = forwardHeaders(
        { headers: { host: 'h', 'X-Aura-User': 'admin', 'x-aura-user': 'admin' }, socket: {} },
        false,
    );
    assert.strictEqual(anon['x-aura-user'], undefined);
    assert.strictEqual(anon['X-Aura-User'], undefined);
});

(async () => {
    try {
        for (const t of tests) {
            await t.fn();
            passed++;
        }
        console.log(`access-vault-adapter: ${passed} tests passed`);
    } catch (e) {
        console.error(`FAIL after ${passed}: ${e.stack}`);
        process.exitCode = 1;
    } finally {
        for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
    }
})();
