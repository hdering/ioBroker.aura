// Start-up changes to Aura's own instance object (lib/ownInstanceObject.js).
//
//   node tools/tests/own-instance-object.mjs
//
// Every write to system.adapter.aura.N restarts the instance - and with the web
// adapter extension on, the web instance too. Checked: all start-up changes land
// in ONE object (one write), a second start finds nothing left to do (no restart
// loop), and each change on its own still marks the object as changed.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { syncOwnInstanceObject } = require(join(process.cwd(), 'lib/ownInstanceObject.js'));
const { TOKEN_PLACEHOLDER } = require(join(process.cwd(), 'lib/mcp/clientConfig.js'));

const TOKEN = '0123456789abcdef0123456789abcdef';
const encrypt = (value) => `$/aes-192-cbc:enc:${value.length}`;
const linksFor = (webInstance) => ({
    frontend: { link: '%protocol%://%ip%:8095/', name: { en: 'Aura Frontend' } },
    backend: { link: '%protocol%://%ip%:8095/#/admin', name: { en: 'Aura Backend' } },
    ...(webInstance
        ? {
              web: { link: 'http://%ip%:8082/aura/', name: { en: 'Aura Frontend (web adapter)' } },
              webBackend: { link: 'http://%ip%:8082/aura/#/admin', name: { en: 'Aura Backend (web adapter)' } },
          }
        : {}),
});
const block = `{"mcpServers":{"aura":{"headers":{"Authorization":"Bearer ${TOKEN}"}}}}`;

let passed = 0;
let failed = 0;
async function test(name, fn) {
    try {
        await fn();
        passed++;
        console.log(`  ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`  FAIL ${name}\n       ${e.message}`);
    }
}

/** What MCP on + extension on via set_object looked like on a live system. */
function freshObject() {
    return {
        _id: 'system.adapter.aura.0',
        common: { localLinks: linksFor('') },
        native: {
            port: 8095,
            webInstance: 'web.0',
            mcpEnabled: true,
            mcpToken: TOKEN,
            mcpClientConfig: block,
            mcpDesktopConfig: block,
            resetAdminPin: true,
        },
    };
}
const deps = (over = {}) => ({
    encrypt,
    clearResetAdminPin: true,
    localLinks: async (webInstance) => linksFor(webInstance),
    ...over,
});

await test('every start-up change ends up in one object', async () => {
    const obj = freshObject();
    const r = await syncOwnInstanceObject(obj, deps());
    assert.equal(r.changed, true);
    assert.equal(r.plainMcpToken, TOKEN);
    assert.equal(obj.native.mcpToken, encrypt(TOKEN));
    assert.equal(obj.native.resetAdminPin, false);
    assert.equal(obj.common.localLinks.web.link, 'http://%ip%:8082/aura/');
    assert.ok(obj.native.mcpClientConfig.includes(TOKEN_PLACEHOLDER));
    assert.ok(obj.native.mcpDesktopConfig.includes(TOKEN_PLACEHOLDER));
    assert.ok(!obj.native.mcpClientConfig.includes(TOKEN));
    const texts = r.info.join('\n');
    assert.match(texts, /encrypted in place/);
    assert.match(texts, /token replaced by a placeholder/);
});

await test('second start: nothing left to write (no restart loop)', async () => {
    const obj = freshObject();
    await syncOwnInstanceObject(obj, deps());
    // next start: js-controller decrypts, the flag is false, links and blocks are current
    const r = await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: false }));
    assert.equal(r.changed, false);
    assert.equal(r.plainMcpToken, null);
    assert.deepEqual([...r.info, ...r.debug], []);
});

await test('an encrypted token is left alone', async () => {
    const obj = freshObject();
    obj.native.mcpToken = encrypt(TOKEN);
    obj.native.mcpClientConfig = obj.native.mcpDesktopConfig = '';
    obj.native.resetAdminPin = false;
    obj.common.localLinks = linksFor('web.0');
    const r = await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: false }));
    assert.equal(r.changed, false);
    assert.equal(obj.native.mcpToken, encrypt(TOKEN));
});

await test('the reset flag is cleared only after a reset ran', async () => {
    const obj = freshObject();
    obj.native.mcpToken = encrypt(TOKEN);
    obj.native.mcpClientConfig = obj.native.mcpDesktopConfig = '';
    obj.common.localLinks = linksFor('web.0');
    let r = await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: false }));
    assert.equal(r.changed, false);
    assert.equal(obj.native.resetAdminPin, true);
    r = await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: true }));
    assert.equal(r.changed, true);
    assert.equal(obj.native.resetAdminPin, false);
});

await test('legacy webInstance "*" is cleared before the links are built', async () => {
    const obj = freshObject();
    obj.native.webInstance = '*';
    const asked = [];
    await syncOwnInstanceObject(
        obj,
        deps({
            localLinks: async (webInstance) => {
                asked.push(webInstance);
                return linksFor(webInstance);
            },
        }),
    );
    assert.equal(obj.native.webInstance, '');
    assert.deepEqual(asked, ['']);
    assert.equal(obj.common.localLinks.web, undefined);
});

await test('a socket instance in webInstance moves to socketInstance', async () => {
    const obj = freshObject();
    obj.native.webInstance = 'socketio.0';
    obj.native.socketInstance = '';
    const r = await syncOwnInstanceObject(obj, deps());
    assert.equal(obj.native.webInstance, '');
    assert.equal(obj.native.socketInstance, 'socketio.0');
    assert.match(r.info.join('\n'), /moved socket backend "socketio\.0"/);
});

await test('switching the extension off drops the web links', async () => {
    const obj = freshObject();
    obj.native.mcpToken = encrypt(TOKEN);
    obj.native.mcpClientConfig = obj.native.mcpDesktopConfig = '';
    obj.native.resetAdminPin = false;
    obj.native.webInstance = '';
    obj.common.localLinks = linksFor('web.0');
    const r = await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: false }));
    assert.equal(r.changed, true);
    assert.equal(obj.common.localLinks.web, undefined);
    assert.equal(obj.common.localLinks.webBackend, undefined);
});

// ── #997: the own port is decided once ───────────────────────────────────────
const settled = () => {
    const obj = freshObject();
    obj.native.mcpToken = encrypt(TOKEN);
    obj.native.mcpClientConfig = obj.native.mcpDesktopConfig = '';
    obj.native.resetAdminPin = false;
    obj.common.localLinks = linksFor('web.0');
    return obj;
};

await test('first start with ownPort null: decided, written in the same object', async () => {
    const obj = settled();
    obj.native.ownPort = null;
    obj.native.webInstance = '';
    let asked = 0;
    const r = await syncOwnInstanceObject(
        obj,
        deps({
            clearResetAdminPin: false,
            decideOwnPort: async () => {
                asked++;
                return { ownPort: false, webInstance: 'web.0', reason: 'decided' };
            },
        }),
    );
    assert.equal(asked, 1);
    assert.equal(r.changed, true);
    assert.equal(obj.native.ownPort, false);
    assert.equal(obj.native.webInstance, 'web.0');
    assert.ok(r.info.includes('decided'));
});

await test('a decided ownPort is never asked again (no restart loop)', async () => {
    for (const v of [true, false]) {
        const obj = settled();
        obj.native.ownPort = v;
        obj.native.portRedirect = v;
        if (!v) {
            // off and not forwarded: the port was already cleared on an earlier start
            obj.native.port = 0;
            obj.native.portBefore = 8095;
        }
        let asked = 0;
        const r = await syncOwnInstanceObject(
            obj,
            deps({
                clearResetAdminPin: false,
                decideOwnPort: async () => {
                    asked++;
                    return { ownPort: !v, reason: 'x' };
                },
            }),
        );
        assert.equal(asked, 0, `ownPort ${v}`);
        assert.equal(r.changed, false, `ownPort ${v}`);
        assert.equal(obj.native.ownPort, v);
    }
});

await test('the decision does not overwrite a chosen web instance', async () => {
    const obj = settled();
    obj.native.ownPort = null;
    obj.native.webInstance = 'web.1';
    await syncOwnInstanceObject(
        obj,
        deps({
            clearResetAdminPin: false,
            decideOwnPort: async () => ({ ownPort: false, webInstance: 'web.0', reason: 'x' }),
        }),
    );
    assert.equal(obj.native.webInstance, 'web.1');
});

await test('the links follow the decision (ownPort passed to localLinks)', async () => {
    const obj = settled();
    obj.native.ownPort = null;
    let seen = null;
    await syncOwnInstanceObject(
        obj,
        deps({
            clearResetAdminPin: false,
            decideOwnPort: async () => ({ ownPort: false, reason: 'x' }),
            localLinks: async (webInstance, ownPort) => {
                seen = ownPort;
                return linksFor(webInstance);
            },
        }),
    );
    assert.equal(seen, false);
});

await test('forwarding the old port: on for a port in use, off for a new one, decided once', async () => {
    for (const [ownPort, want] of [
        [true, true],
        [false, false],
    ]) {
        const obj = settled();
        obj.native.ownPort = ownPort;
        obj.native.portRedirect = null;
        const r = await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: false }));
        assert.equal(r.changed, true);
        assert.equal(obj.native.portRedirect, want, `ownPort ${ownPort}`);
        const again = await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: false }));
        assert.equal(again.changed, false, 'second start writes nothing');
    }
    // decided together with ownPort on the first start, in the same write
    const obj = settled();
    obj.native.ownPort = null;
    obj.native.portRedirect = null;
    await syncOwnInstanceObject(
        obj,
        deps({ clearResetAdminPin: false, decideOwnPort: async () => ({ ownPort: false, reason: 'x' }) }),
    );
    assert.equal(obj.native.portRedirect, false);
    // switching the port off later keeps it on (it was decided while the port ran)
    const later = settled();
    later.native.ownPort = false;
    later.native.portRedirect = true;
    assert.equal((await syncOwnInstanceObject(later, deps({ clearResetAdminPin: false }))).changed, false);
    assert.equal(later.native.portRedirect, true);
});

await test('an unused port is cleared once and comes back with the forwarding', async () => {
    const obj = settled();
    obj.native.ownPort = false;
    obj.native.portRedirect = false;
    obj.native.port = 8096;
    const r = await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: false }));
    assert.equal(r.changed, true);
    assert.equal(obj.native.port, 0, 'admin and js-controller stop listing it');
    assert.equal(obj.native.portBefore, 8096);
    assert.ok(r.reasons.some((x) => x.startsWith('native.port')));
    assert.equal((await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: false }))).changed, false, 'no loop');
    // forwarding switched on again (dialog left the port empty): the number comes back
    obj.native.portRedirect = true;
    assert.equal((await syncOwnInstanceObject(obj, deps({ clearResetAdminPin: false }))).changed, true);
    assert.equal(obj.native.port, 8096);
    // a port still in use, or without a web instance, is never cleared
    for (const [ownPort, portRedirect, webInstance] of [
        [true, true, 'web.0'],
        [false, true, 'web.0'],
        [false, false, ''],
    ]) {
        const o = settled();
        Object.assign(o.native, { ownPort, portRedirect, webInstance, port: 8095 });
        await syncOwnInstanceObject(o, deps({ clearResetAdminPin: false }));
        assert.equal(o.native.port, 8095, JSON.stringify({ ownPort, portRedirect, webInstance }));
    }
});

await test('main.js writes its instance object in one place only at start-up', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(join(process.cwd(), 'main.js'), 'utf8');
    const own =
        /(setForeignObjectAsync|extendForeignObjectAsync|setForeignObject|extendForeignObject)\(\s*(`system\.adapter\.\$\{this\.namespace\}`|obj\._id)/g;
    // Not at start-up: the user adopts the browser's time zone in the timer editor (#1124).
    // One write of one key per click, and the restart it causes is what applies it.
    const onRequest =
        /extendForeignObjectAsync\(\s*`system\.adapter\.\$\{this\.namespace\}`,\s*\{ native: \{ timeZone: tz \} \}\)/g;
    assert.equal((src.match(onRequest) || []).length, 1, 'setTimeZone writes once');
    const hits = src.replace(onRequest, '').match(own) || [];
    assert.equal(hits.length, 1, `writes to the own instance object: ${hits.join(' | ')}`);
});

console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
