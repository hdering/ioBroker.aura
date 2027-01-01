// The optional web adapter extension (lib/webExtension.js) and the base-path
// handling it relies on in main.js.
//
//   node tools/tests/web-extension.mjs
//
// A real express app with the web adapter's body parsers stands in for the web
// adapter, a stub HTTP server for Aura's own server. Checked: every route under
// /aura/ arrives at Aura without the prefix and with X-Aura-Base, bodies the web
// adapter already parsed arrive intact, WebSockets are tunnelled while every
// other upgrade still reaches the web adapter's own listener (pure-ws instances
// answer all of them), a stopped Aura gives 502 instead of a hanging request,
// and main.js writes the prefix back into index.html and proxied pages.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import http from 'node:http';
import net from 'node:net';

const require = createRequire(import.meta.url);
const express = require('express');
const bodyParser = require('body-parser');
const WebExtension = require(join(process.cwd(), 'lib/webExtension.js'));

// Stub @iobroker/adapter-core before main.js pulls it in (same trick as webfs-adapter-files.mjs).
const corePath = require.resolve('@iobroker/adapter-core');
require.cache[corePath] = {
    id: corePath,
    filename: corePath,
    loaded: true,
    exports: {
        Adapter: class {
            constructor(options) {
                this.name = options?.name;
                this.namespace = 'aura.0';
                this.log = { info() {}, warn() {}, error() {}, debug() {} };
            }
            on() {}
        },
    },
};
const main = require(join(process.cwd(), 'main.js'));

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${!ok && detail ? ` - ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const listen = (server) =>
    new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

// ── Stub of Aura's own server ───────────────────────────────────────────────
const seen = [];
const aura = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
        const entry = {
            method: req.method,
            url: req.url,
            headers: req.headers,
            body: Buffer.concat(chunks).toString(),
        };
        seen.push(entry);
        if (req.url.startsWith('/redirect')) {
            res.writeHead(302, { Location: '/aura/proxy?url=x' });
            res.end();
            return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-From': 'aura' });
        res.end(JSON.stringify(entry));
    });
});
aura.on('upgrade', (req, socket) => {
    seen.push({ upgrade: true, url: req.url, headers: req.headers });
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (d) => socket.write(`echo:${d}`));
    // http.Server sockets are half-open: without this the tunnel's far end lingers.
    socket.on('end', () => socket.destroy());
});
const auraPort = await listen(aura);

// ── Stand-in for the web adapter ────────────────────────────────────────────
const app = express();
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(bodyParser.text());
const web = http.createServer(app);
// What a pure-WebSocket web instance does: claim every upgrade, whatever the path.
const ownUpgrades = [];
web.on('upgrade', (req, socket) => {
    ownUpgrades.push(req.url);
    socket.end('HTTP/1.1 418 Web Adapter Socket\r\n\r\n');
});
const logs = [];
const fakeAdapter = {
    host: 'host-a',
    config: { usePureWebSockets: true },
    log: {
        info: (m) => logs.push(m),
        warn: (m) => logs.push(m),
        error: (m) => logs.push(m),
        debug() {},
    },
};
const ext = new WebExtension(
    web,
    { secure: false, port: 0 },
    fakeAdapter,
    { common: { host: 'host-a' }, native: { port: auraPort, secure: false } },
    app,
);
// The web adapter's static files come after the extensions.
app.use((req, res) => {
    res.writeHead(404, { 'X-From': 'web-static' });
    res.end('static');
});
const webPort = await listen(web);

function request(path, { method = 'GET', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: webPort, path, method, headers }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () =>
                resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }),
            );
        });
        req.on('error', reject);
        req.end(body);
    });
}

function upgrade(path) {
    return new Promise((resolve) => {
        const sock = net.connect(webPort, '127.0.0.1', () => {
            sock.write(
                `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${webPort}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
                    'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
            );
        });
        let buf = '';
        let pinged = false;
        sock.on('data', (d) => {
            buf += d.toString();
            if (buf.includes('101 Switching') && !pinged) {
                pinged = true;
                sock.write('ping');
            }
            if (buf.includes('echo:ping') || (!buf.startsWith('HTTP/1.1 101') && buf.includes('\r\n\r\n'))) {
                sock.destroy();
                resolve(buf);
            }
        });
        sock.on('close', () => resolve(buf));
        sock.on('error', () => resolve(buf));
        setTimeout(() => {
            sock.destroy();
            resolve(buf);
        }, 3000);
    });
}

// ── 1. Routing ───────────────────────────────────────────────────────────────
{
    const r = await request('/aura');
    eq('/aura redirects to /aura/', [r.status, r.headers.location], [301, '/aura/']);
    const q = await request('/aura?x=1');
    eq('the query survives the redirect', q.headers.location, '/aura/?x=1');
    const other = await request('/aurafoo');
    eq('/aurafoo is not ours', other.headers['x-from'], 'web-static');
    const vis = await request('/vis/index.html');
    eq('other web paths stay with the web adapter', vis.headers['x-from'], 'web-static');
}

// ── 2. HTTP forwarding ───────────────────────────────────────────────────────
{
    const r = await request('/aura/fs/roots?x=1', { headers: { Cookie: 'a=b' } });
    const s = JSON.parse(r.body);
    eq('GET arrives without the prefix', s.url, '/fs/roots?x=1');
    eq('the prefix is named in X-Aura-Base', s.headers['x-aura-base'], '/aura/');
    check('the client is named in X-Forwarded-For', !!s.headers['x-forwarded-for']);
    eq('the original host is kept for X-Forwarded-Host', s.headers['x-forwarded-host'], `127.0.0.1:${webPort}`);
    eq('cookies pass', s.headers.cookie, 'a=b');
    eq("Aura's response headers pass", r.headers['x-from'], 'aura');
    const root = JSON.parse((await request('/aura/')).body);
    eq("/aura/ is Aura's root", root.url, '/');

    const json = JSON.parse(
        (
            await request('/aura/api/aura/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: 'x y', n: 1 }),
            })
        ).body,
    );
    eq('a JSON body the web adapter parsed arrives intact', JSON.parse(json.body), { password: 'x y', n: 1 });
    eq('… with a matching Content-Length', Number(json.headers['content-length']), json.body.length);

    const form = JSON.parse(
        (
            await request('/aura/proxy?url=http%3A%2F%2Fx', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: 'user=a%20b&csrf=1&list[]=1&list[]=2',
            })
        ).body,
    );
    eq('a form body arrives as a form', new URLSearchParams(form.body).get('user'), 'a b');
    eq('… nested fields included', new URLSearchParams(form.body).getAll('list[]'), ['1', '2']);

    const text = JSON.parse(
        (
            await request('/aura/api/aura/x', {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },
                body: 'hello',
            })
        ).body,
    );
    eq('a text body arrives intact', text.body, 'hello');

    const bin = JSON.parse(
        (
            await request('/aura/api/aura/bin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: 'raw-bytes',
            })
        ).body,
    );
    eq('an unparsed body is streamed through', bin.body, 'raw-bytes');

    const redir = await request('/aura/redirect');
    eq(
        "Aura's redirects reach the browser unchanged",
        [redir.status, redir.headers.location],
        [302, '/aura/proxy?url=x'],
    );
}

// ── 3. WebSockets ────────────────────────────────────────────────────────────
{
    const before = seen.length;
    const ours = await upgrade('/aura/proxyws?url=ws%3A%2F%2Fx');
    check('an upgrade under /aura/ is tunnelled to Aura', ours.startsWith('HTTP/1.1 101'), ours.slice(0, 60));
    check('… and carries data both ways', ours.includes('echo:ping'), ours);
    const up = seen.slice(before).find((e) => e.upgrade);
    eq('… without the prefix', up?.url, '/proxyws?url=ws%3A%2F%2Fx');
    eq('… with X-Aura-Base', up?.headers['x-aura-base'], '/aura/');
    eq("the web adapter's socket did not see it", ownUpgrades.includes('/aura/proxyws?url=ws%3A%2F%2Fx'), false);

    const root = await upgrade('/?sid=1');
    check("a root upgrade still reaches the web adapter's socket", root.includes('418'), root.slice(0, 60));
    eq('… exactly once', ownUpgrades.filter((u) => u === '/?sid=1').length, 1);
}

// ── 3b. socket.io web instance: its listeners stay untouched (#784) ─────────
{
    const app3 = express();
    const web3 = http.createServer(app3);
    // engine.io only answers its own path and leaves every other upgrade alone.
    const ioUpgrades = [];
    const ioListener = (req, socket) => {
        if (req.url.startsWith('/socket.io/')) {
            ioUpgrades.push(req.url);
            socket.end('HTTP/1.1 418 socket.io\r\n\r\n');
        }
    };
    web3.on('upgrade', ioListener);
    const ext3 = new WebExtension(
        web3,
        { secure: false },
        { ...fakeAdapter, config: { usePureWebSockets: false } },
        { common: { host: 'host-a' }, native: { port: auraPort } },
        app3,
    );
    eq('socket.io: the web listener stays registered', web3.listeners('upgrade').includes(ioListener), true);
    eq('socket.io: Aura adds no listener of its own', web3.listenerCount('upgrade'), 1);
    const port3 = await listen(web3);
    const raw = (path) =>
        new Promise((resolve) => {
            const sock = net.connect(port3, '127.0.0.1', () =>
                sock.write(
                    `GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
                        'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
                ),
            );
            let buf = '';
            sock.on('data', (d) => {
                buf += d.toString();
                if (buf.includes('\r\n\r\n')) {
                    sock.destroy();
                    resolve(buf);
                }
            });
            sock.on('error', () => resolve(buf));
            setTimeout(() => {
                sock.destroy();
                resolve(buf);
            }, 3000);
        });
    check('socket.io: /aura/ upgrade tunnelled', (await raw('/aura/proxyws?url=x')).startsWith('HTTP/1.1 101'));
    check('socket.io: its own upgrade reaches it', (await raw('/socket.io/?EIO=4')).includes('418'));
    eq('socket.io: … exactly once', ioUpgrades.length, 1);
    await ext3.unload();
    eq('socket.io: unload leaves only the web listener', web3.listeners('upgrade').length, 1);
    web3.closeAllConnections();
    await new Promise((r) => web3.close(r));
}

// ── 3b2. Other extensions that look at the listeners (victron-cerbo) ────────
// victron-cerbo takes its own upgrades out of `emit` and adds a fallback that
// destroys an upgrade when it is the only listener left. Loaded BEFORE Aura, the
// old Aura took every listener off the server and called them itself - the
// fallback then counted one listener and closed every socket connection of web
// right after the handshake (CLOSE_ABNORMAL in the browser).
{
    const app4 = express();
    const web4 = http.createServer(app4);
    const wsUpgrades = [];
    const held = [];
    const wsListener = (req, socket) => {
        wsUpgrades.push(req.url);
        held.push(socket);
        socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    };
    web4.on('upgrade', wsListener);
    // cerboProxy.interceptUpgrades, reduced to what matters here
    const cerboEmit = web4.emit;
    const cerboIntercepted = (event, ...args) =>
        event === 'upgrade' && args[0].url.startsWith('/proxy/cerbo/')
            ? (args[1].end('HTTP/1.1 418 cerbo\r\n\r\n'), true)
            : cerboEmit.apply(web4, [event, ...args]);
    web4.emit = cerboIntercepted;
    const cerboFallback = (_req, socket) => {
        if (web4.listenerCount('upgrade') === 1) {
            socket.destroy();
        }
    };
    web4.on('upgrade', cerboFallback);

    const ext4 = new WebExtension(
        web4,
        { secure: false },
        fakeAdapter,
        { common: { host: 'host-a' }, native: { port: auraPort } },
        app4,
    );
    const after = web4.listeners('upgrade');
    check(
        'other extensions: the listeners of the server stay as they are',
        after.length === 2 && after[0] === wsListener && after[1] === cerboFallback,
    );
    const port4 = await listen(web4);
    const raw = (path, wait = 400) =>
        new Promise((resolve) => {
            const sock = net.connect(port4, '127.0.0.1', () =>
                sock.write(
                    `GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
                        'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
                ),
            );
            let buf = '';
            let closed = false;
            sock.on('data', (d) => (buf += d.toString()));
            sock.on('close', () => (closed = true));
            sock.on('error', () => {});
            setTimeout(() => {
                sock.destroy();
                resolve({ buf, closed });
            }, wait);
        });
    const root = await raw('/?sid=1');
    check("other extensions: web's socket answers", root.buf.startsWith('HTTP/1.1 101'), root.buf.slice(0, 40));
    eq('… and the connection stays open', root.closed, false);
    check('cerbo still gets its own upgrades', (await raw('/proxy/cerbo/ws')).buf.includes('418'));
    check('Aura still gets /aura/', (await raw('/aura/proxyws?url=x', 1500)).buf.startsWith('HTTP/1.1 101'));
    eq("… and web's socket did not see it", wsUpgrades.includes('/aura/proxyws?url=x'), false);

    // Somebody wraps `emit` after Aura, then Aura is unloaded (web reloads the
    // extension): Aura must not cut them off, it only stops taking upgrades.
    const outerEmit = web4.emit;
    const outer = (event, ...args) => outerEmit.apply(web4, [event, ...args]);
    web4.emit = outer;
    await ext4.unload();
    eq('unload: a later wrapper stays in place', web4.emit, outer);
    await raw('/aura/proxyws?url=y');
    eq('unload: /aura/ upgrades go to the listeners again', wsUpgrades.includes('/aura/proxyws?url=y'), true);
    held.forEach((s) => s.destroy());
    web4.closeAllConnections();
    await new Promise((r) => web4.close(r));
}

// ── 3b3. No socket server in web at all ───────────────────────────────────────
{
    const app5 = express();
    const web5 = http.createServer(app5);
    const ext5 = new WebExtension(
        web5,
        { secure: false },
        fakeAdapter,
        { common: { host: 'host-a' }, native: { port: auraPort } },
        app5,
    );
    eq('no socket server: Aura listens itself, or Node would never emit upgrades', web5.listenerCount('upgrade'), 1);
    await ext5.unload();
    eq('no socket server: unload removes it again', web5.listenerCount('upgrade'), 0);
}

// ── 3c. /aura/mcp in front of the web login (ExtAPI.publicRoutes) ────────────
// Built like web with authentication: the public paths first, then the body
// parsers and a login that refuses everything (web's OAuth2 layer answers Aura's
// token with 401), and only behind it the extension's own routes.
{
    const off = new WebExtension(
        http.createServer(),
        { secure: false },
        { ...fakeAdapter, config: {} },
        { common: { host: 'host-a' }, native: { port: auraPort } },
        express(),
    );
    eq(
        'MCP off: only the keyed proxy and the hand-over page are public',
        off.publicRoutes().map((r) => r.path),
        ['/aura/proxy', '/aura/handoff'],
    );
    // Only a key-shaped `t` or the path form passes; Aura checks the MAC (#1047).
    const k = 'AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB';
    eq('proxy key: ?url=…&t=', WebExtension.carriesProxyKey(`/proxy?url=x&t=${k}`), true);
    eq('proxy key: path form', WebExtension.carriesProxyKey(`/proxy/aHR0cDovL3g/${k}/a?b=1`), true);
    eq('proxy key: path form root', WebExtension.carriesProxyKey(`/proxy/aHR0cDovL3g/${k}`), true);
    eq('proxy key: none', WebExtension.carriesProxyKey('/proxy?url=x'), false);
    eq('proxy key: wrong shape', WebExtension.carriesProxyKey('/proxy?url=x&t=abc'), false);
    eq('proxy key: path form, wrong shape', WebExtension.carriesProxyKey('/proxy/aHR0cDovL3g/abc/a'), false);
    eq('proxy key: other path', WebExtension.carriesProxyKey(`/fs/roots?t=${k}`), false);
    await off.unload();

    const app4 = express();
    const web4 = http.createServer(app4);
    // Filled from publicRoutes() once the extension exists - web reads it per request too.
    let routes = [];
    app4.use((req, res, next) => {
        const route = routes.find((r) => req.path === r.path || req.path.startsWith(`${r.path}/`));
        return route ? route.handler(req, res, next) : next();
    });
    app4.use(bodyParser.json());
    app4.use((_req, res) => {
        res.writeHead(401, { 'X-From': 'web-login' });
        res.end('login required');
    });
    const ext4 = new WebExtension(
        web4,
        { secure: false, auth: true },
        { ...fakeAdapter, config: {} },
        { common: { host: 'host-a' }, native: { port: auraPort, mcpEnabled: true } },
        app4,
    );
    routes = ext4.publicRoutes();
    eq(
        'MCP on: /aura/mcp, the keyed proxy and the hand-over page are the public paths',
        routes.map((r) => r.path),
        ['/aura/proxy', '/aura/handoff', '/aura/mcp'],
    );
    const port4 = await listen(web4);
    const req4 = (path, { method = 'GET', headers = {}, body } = {}) =>
        new Promise((resolve, reject) => {
            const r = http.request({ host: '127.0.0.1', port: port4, path, method, headers }, (res) => {
                const chunks = [];
                res.on('data', (c) => chunks.push(c));
                res.on('end', () =>
                    resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }),
                );
            });
            r.on('error', reject);
            r.end(body);
        });
    for (const [path, method, ok] of [
        ['/aura/handoff', 'GET', true],
        ['/aura/handoff?client=kitchen', 'GET', true],
        ['/aura/handoff/x', 'GET', false],
        ['/aura/handoff', 'POST', false],
        ['/aura/', 'GET', false],
    ]) {
        const r = await req4(path, { method });
        eq(`hand-over page: ${method} ${path} ${ok ? 'in front of' : 'behind'} the login`, r.status !== 401, ok);
    }
    const rpc = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const r = await req4('/aura/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer aura-mcp-token' },
        body: rpc,
    });
    eq('MCP: answered by Aura, not by the login', [r.status, r.headers['x-from']], [200, 'aura']);
    const s = JSON.parse(r.body);
    eq('MCP: arrives as /mcp', s.url, '/mcp');
    eq('MCP: the token arrives', s.headers.authorization, 'Bearer aura-mcp-token');
    eq('MCP: the unparsed body is piped through', s.body, rpc);
    eq('MCP: the prefix is named in X-Aura-Base', s.headers['x-aura-base'], '/aura/');
    eq('MCP: the query survives', JSON.parse((await req4('/aura/mcp?x=1')).body).url, '/mcp?x=1');
    const page = await req4('/aura/index.html');
    eq('MCP on: every other /aura/ path stays behind the login', page.headers['x-from'], 'web-login');
    await ext4.unload();
    web4.closeAllConnections();
    await new Promise((resolve) => web4.close(resolve));
}

// ── 3d. Shared React for web components on web before 9.2.0 (forum, web 8.0.0) ──
{
    eq('8.0.0 is below 9.2.0', WebExtension.versionBelow('8.0.0', [9, 2, 0]), true);
    eq('9.1.17 is below 9.2.0', WebExtension.versionBelow('9.1.17', [9, 2, 0]), true);
    eq('9.2.0 is not', WebExtension.versionBelow('9.2.0', [9, 2, 0]), false);
    eq('a pre-release counts as its release', WebExtension.versionBelow('9.2.0-alpha.1', [9, 2, 0]), false);
    eq('10.0.0 is not', WebExtension.versionBelow('10.0.0', [9, 2, 0]), false);
    eq('no version: unknown', WebExtension.versionBelow('', [9, 2, 0]), null);

    const webWith = async (version) => {
        const a = express();
        const s = http.createServer(a);
        const e = new WebExtension(
            s,
            { secure: false },
            { ...fakeAdapter, version },
            { common: { host: 'host-a' }, native: { port: auraPort } },
            a,
        );
        a.use((_req, res) => {
            res.writeHead(404, { 'X-From': 'web-static' });
            res.end('static');
        });
        const port = await listen(s);
        const get = (path, headers = {}) =>
            new Promise((resolve, reject) => {
                const r = http.request({ host: '127.0.0.1', port, path, headers }, (res) => {
                    const chunks = [];
                    res.on('data', (c) => chunks.push(c));
                    res.on('end', () =>
                        resolve({
                            status: res.statusCode,
                            headers: res.headers,
                            body: Buffer.concat(chunks).toString(),
                        }),
                    );
                });
                r.on('error', reject);
                r.end();
            });
        const close = async () => {
            await e.unload();
            s.closeAllConnections();
            await new Promise((resolve) => s.close(resolve));
        };
        return { get, close };
    };

    const old = await webWith('8.0.0');
    const r = await old.get('/lib/esm/react-19.js?x=1');
    eq('web 8.0.0: React comes from Aura', r.headers['x-from'], 'aura');
    const s = JSON.parse(r.body);
    eq('… at its own path, query kept', s.url, '/lib/esm/react-19.js?x=1');
    eq('… marked, so Aura does not hand it back', s.headers[WebExtension.REACT_FALLBACK_HEADER], '1');
    eq('web 8.0.0: react-18 too', (await old.get('/lib/esm/react-18.js')).headers['x-from'], 'aura');
    eq('web 8.0.0: other /lib files stay with web', (await old.get('/lib/js/x.js')).headers['x-from'], 'web-static');
    eq(
        'web 8.0.0: a marked request (back from Aura) stays with web',
        (await old.get('/lib/esm/react-19.js', { [WebExtension.REACT_FALLBACK_HEADER]: '1' })).headers['x-from'],
        'web-static',
    );
    await old.close();

    const fresh = await webWith('9.2.0');
    eq('web 9.2.0: its own React', (await fresh.get('/lib/esm/react-19.js')).headers['x-from'], 'web-static');
    await fresh.close();
    const unknown = await webWith(undefined);
    eq('unknown web version: left alone', (await unknown.get('/lib/esm/react-19.js')).headers['x-from'], 'web-static');
    await unknown.close();
}

// ── 4. Aura not running ──────────────────────────────────────────────────────
{
    const closed = new Promise((r) => aura.close(r));
    aura.closeAllConnections();
    await closed;
    const r = await request('/aura/');
    eq('a stopped Aura answers 502', r.status, 502);
    check('… with a page that says so', /not reachable/.test(r.body));
    const ws = await upgrade('/aura/proxyws?url=x');
    check('a WebSocket to a stopped Aura gets 502', ws.startsWith('HTTP/1.1 502'), ws.slice(0, 60));
    const vis = await request('/vis/index.html');
    eq('the web adapter keeps serving', vis.headers['x-from'], 'web-static');
}

// ── 5. Lifecycle ─────────────────────────────────────────────────────────────
{
    eq('start page tile', ext.welcomePage().link, 'aura/');
    // The web adapter's start page drops entries without a relative localLink.
    eq('start page tile: localLink (else the start page hides it)', ext.welcomePage().localLink, 'aura/');
    check(
        'the start is logged with the target',
        logs.some((l) => l.includes(`127.0.0.1:${auraPort}`)),
    );
    await ext.unload();
    const listeners = web.listeners('upgrade');
    eq('unload restores the original upgrade listener', listeners.length, 1);
    eq('exports the class under its file name (web adapter lookup)', typeof WebExtension.webExtension, 'function');
    eq(
        'stripPrefix',
        [
            WebExtension.stripPrefix('/aura'),
            WebExtension.stripPrefix('/aura/x'),
            WebExtension.stripPrefix('/aurax'),
            WebExtension.stripPrefix('/x'),
        ],
        ['', '/x', null, null],
    );
}

// ── 5b. HTTP/2 (the web adapter serves HTTPS as HTTP/2) ──────────────────────
{
    const h = WebExtension.forwardHeaders(
        {
            headers: {
                ':method': 'GET',
                ':path': '/aura/',
                ':authority': '192.168.188.140:8082',
                ':scheme': 'https',
                cookie: 'a=b',
            },
            socket: { remoteAddress: '192.168.1.5' },
        },
        true,
    );
    eq(
        'HTTP/2: no pseudo-headers forwarded',
        Object.keys(h).filter((k) => k.startsWith(':')),
        [],
    );
    eq('HTTP/2: Host taken from :authority', h.host, '192.168.188.140:8082');
    eq('HTTP/2: X-Forwarded-Host too', h['x-forwarded-host'], '192.168.188.140:8082');
    eq('HTTP/2: proto https', h['x-forwarded-proto'], 'https');
    let thrown = null;
    for (const k of Object.keys(h)) {
        try {
            http.validateHeaderName(k);
        } catch (e) {
            thrown = e.code;
        }
    }
    eq('HTTP/2: every header name valid for HTTP/1', thrown, null);
}

// ── 6. Multihost: Aura on another host ───────────────────────────────────────
{
    const app2 = express();
    const web2 = http.createServer(app2);
    const ext2 = new WebExtension(
        web2,
        { secure: false },
        {
            ...fakeAdapter,
            host: 'host-a',
            getForeignObjectAsync: async (id) =>
                id === 'system.host.host-b'
                    ? { common: { address: ['127.0.0.1', '::1', '192.168.5.7', 'fe80::1'] } }
                    : null,
        },
        { common: { host: 'host-b' }, native: { port: 8095 } },
        app2,
    );
    await ext2.ready;
    eq("Aura on another host: forwards to that host's address", ext2.host, '192.168.5.7');
    await ext2.unload();

    // native.bind: Aura listens on exactly that address - there, not on 127.0.0.1.
    const app3 = express();
    const ext3 = new WebExtension(
        http.createServer(app3),
        { secure: false },
        fakeAdapter,
        { common: { host: 'host-a' }, native: { port: 8095, bind: '192.168.5.9' } },
        app3,
    );
    eq('bind to one address: forwards there', ext3.host, '192.168.5.9');
    await ext3.unload();

    const app4 = express();
    const ext4 = new WebExtension(
        http.createServer(app4),
        { secure: false },
        fakeAdapter,
        { common: { host: 'host-a' }, native: { port: 8095, bind: '127.0.0.1' } },
        app4,
    );
    eq('bind to 127.0.0.1 on the same host: forwards there', ext4.host, '127.0.0.1');
    await ext4.unload();

    // Only 127.0.0.1 on ANOTHER host cannot be reached at all - say so instead of
    // forwarding to an address that refuses.
    const app5 = express();
    const before = logs.length;
    let asked = false;
    const ext5 = new WebExtension(
        http.createServer(app5),
        { secure: false },
        {
            ...fakeAdapter,
            getForeignObjectAsync: async () => {
                asked = true;
                return null;
            },
        },
        { common: { host: 'host-b' }, native: { port: 8095, bind: '127.0.0.1' } },
        app5,
    );
    await ext5.ready;
    check(
        'bind to 127.0.0.1 on another host: warns',
        logs.slice(before).some((l) => l.includes('only listens on 127.0.0.1') && l.includes('host-b')),
    );
    eq('bind to 127.0.0.1 on another host: no address lookup', asked, false);
    await ext5.unload();
}

// ── 7. main.js: the prefix written back ──────────────────────────────────────
{
    const { requestBase, rewriteHtml, rewriteCss, serveStatic } = main;
    eq('requestBase: header', requestBase({ headers: { 'x-aura-base': '/aura/' } }), '/aura/');
    eq('requestBase: none', requestBase({ headers: {} }), '/');
    eq(
        'requestBase: rejects anything but plain segments',
        requestBase({ headers: { 'x-aura-base': '/a"><script>/' } }),
        '/',
    );
    eq('requestBase: rejects a missing slash', requestBase({ headers: { 'x-aura-base': '/aura' } }), '/');

    const page = '<html><head></head><body><a href="/x">x</a><img src="pic.png"></body></html>';
    const at = rewriteHtml(page, 'http://cam.local/index.html', '/aura/');
    check(
        'proxied page: links point below /aura/proxy',
        at.includes('href="/aura/proxy?url=http%3A%2F%2Fcam.local%2Fx"'),
        at,
    );
    check(
        'proxied page: the interceptor knows the prefix',
        at.includes('pp="/aura/proxy"') && at.includes('pw="/aura/proxyws"'),
    );
    check('proxied page: no bare /proxy left', !/'\/proxy/.test(at));
    const root = rewriteHtml(page, 'http://cam.local/index.html');
    check('proxied page on port 8095 unchanged', root.includes('href="/proxy?url=') && root.includes('pp="/proxy"'));
    eq(
        'proxied CSS',
        rewriteCss('a{background:url(b.png)}', 'http://cam.local/c.css', '/aura/'),
        "a{background:url('/aura/proxy?url=http%3A%2F%2Fcam.local%2Fb.png')}",
    );

    const serve = (base) =>
        new Promise((resolve) => {
            const res = {
                writeHead(status, headers) {
                    this.status = status;
                    this.headers = headers;
                },
                end(body) {
                    resolve({ status: this.status, body: String(body) });
                },
            };
            serveStatic('/', res, '192.168.1.2:8095', false, '', 'aura.1', base);
        });
    const direct = await serve('/');
    check(
        'index.html on port 8095: socket URL injected',
        direct.body.includes('window.__AURA_SOCKET_URL__="http://192.168.1.2:8095"'),
    );
    check('… and no base', !direct.body.includes('__AURA_BASE__'));
    const behind = await serve('/aura/');
    check('index.html behind the extension: base injected', behind.body.includes('window.__AURA_BASE__="/aura/"'));
    check('… no socket URL (the web adapter socket is used)', !behind.body.includes('__AURA_SOCKET_URL__'));
    check('… namespace still injected', behind.body.includes('window.__AURA_NAMESPACE__="aura.1"'));

    // 0.77.0 regression: a page path other than the root (a bookmarked `…/aura/`)
    // got index.html, whose relative assets then 404ed below that path.
    const { rootRedirect } = main;
    eq('rootRedirect /aura/', rootRedirect('/aura/'), '../');
    eq('rootRedirect /aura (no slash)', rootRedirect('/aura'), './');
    eq('rootRedirect keeps the query', rootRedirect('/a/b/c', '?client=x'), '../../?client=x');
    const deep = await new Promise((resolve) => {
        const res = {
            writeHead(status, headers) {
                this.status = status;
                this.headers = headers;
            },
            end() {
                resolve({ status: this.status, location: this.headers?.Location });
            },
        };
        serveStatic('/aura/', res, 'h', false, '', 'aura.0', '/', '?client=t', 'GET');
    });
    eq('a page path other than the root redirects to the root', deep, { status: 302, location: '../?client=t' });
    const asset = await new Promise((resolve) => {
        const res = {
            writeHead(status) {
                this.status = status;
            },
            end() {
                resolve(this.status);
            },
        };
        serveStatic('/aura/assets/x.js', res, 'h', false, '', 'aura.0', '/', '', 'GET');
    });
    eq('a missing asset stays a 404', asset, 404);

    // Caching + compression (#882): hashed bundle files are kept for good and sent
    // compressed; index.html is always asked again.
    const serveFile = (pathname, acceptEncoding) =>
        new Promise((resolve) => {
            const res = {
                writeHead(status, headers) {
                    this.status = status;
                    this.headers = headers ?? {};
                },
                end(body) {
                    resolve({ status: this.status, headers: this.headers, body });
                },
            };
            serveStatic(pathname, res, 'h', false, '', 'aura.0', '/', '', 'GET', acceptEncoding);
        });
    const { readdirSync, readFileSync } = await import('node:fs');
    const { brotliDecompressSync } = await import('node:zlib');
    const bundle = readdirSync(join(process.cwd(), 'www/assets')).find((f) => /^index-.+\.js$/.test(f));
    const plain = readFileSync(join(process.cwd(), 'www/assets', bundle));
    const br = await serveFile(`/assets/${bundle}`, 'gzip, deflate, br');
    eq('bundle file: cached for a year', br.headers['Cache-Control'], 'public, max-age=31536000, immutable');
    eq('bundle file: brotli when accepted', br.headers['Content-Encoding'], 'br');
    eq('bundle file: decompresses to the file', brotliDecompressSync(br.body).equals(plain), true);
    eq('bundle file: smaller than half', br.body.length < plain.length / 2, true);
    const raw = await serveFile(`/assets/${bundle}`, '');
    eq(
        'bundle file: plain without Accept-Encoding',
        [raw.headers['Content-Encoding'], raw.body.length],
        [undefined, plain.length],
    );
    const idx = await serveFile('/', 'br');
    eq('index.html: revalidated every time', idx.headers['Cache-Control'], 'no-cache');
    const icon = await serveFile('/icon-192.png', 'br');
    eq(
        'unhashed file: an hour, not compressed',
        [icon.headers['Cache-Control'], icon.headers['Content-Encoding']],
        ['public, max-age=3600', undefined],
    );
}

// Basic login of web lands in the session, so the socket handshake finds the user (#1091).
{
    const { persistBasicLogin } = WebExtension;
    let saved = 0;
    const mk = (user, auth, passport) => ({
        user,
        headers: auth ? { authorization: auth } : {},
        session: { ...(passport ? { passport } : {}), save: (cb) => (saved++, cb && cb()) },
    });
    const a = mk('read', 'Basic cmVhZDp4');
    eq('basic: session gets the user', [persistBasicLogin(a), a.session.passport, saved], [true, { user: 'read' }, 1]);
    const b = mk('read', 'Basic cmVhZDp4', { user: 'read' });
    eq('basic: already in the session, nothing written', persistBasicLogin(b), false);
    const c = mk('admin', 'Basic YWRtaW46eA==', { user: 'read' });
    eq('basic: other user replaces the session user', [persistBasicLogin(c), c.session.passport.user], [true, 'admin']);
    eq('no Basic header: untouched', persistBasicLogin(mk('read', 'Bearer x')), false);
    eq('no user: untouched', persistBasicLogin(mk(undefined, 'Basic cmVhZDp4')), false);
    eq('no session: untouched', persistBasicLogin({ user: 'read', headers: { authorization: 'Basic x' } }), false);
}

web.close();
web.closeAllConnections?.();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
