// Object reads around a dropped connection (#1088): a list with `{{parentname}}`
// kept showing the token until the page was reloaded, because getObjectDirect
//   - cached an error answer (null) for the whole session, and
//   - left a read whose socket went away in flight for good, so every later call
//     waited on the same promise.
// Checks that errors are not cached, that a disconnect ends open reads, that a
// (re)connect forgets objects found missing and bumps the retry epoch, and that a
// found object stays cached.
//
//   node tools/tests/object-cache-reconnect.mjs
//
// No dev server needed - useIoBroker.ts is bundled with esbuild and runs against a
// fake socket library and fake window/document.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

let failed = 0;
function check(name, ok, detail = '') {
    if (!ok) failed++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok || !detail ? '' : ` - ${detail}`}`);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ── fake browser ──────────────────────────────────────────────────────────────
const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
};
const win = new EventTarget();
win.location = { origin: 'http://aura.test', protocol: 'http:', pathname: '/', search: '', hash: '' };
globalThis.window = win;
const doc = new EventTarget();
doc.visibilityState = 'visible';
globalThis.document = doc;
// No random spread of the first request after a reconnect.
Math.random = () => 0;

// ── fake socket library ───────────────────────────────────────────────────────
// mode per object id: 'ok' answers the object, 'error' answers an error, 'silent'
// never answers. system.config always answers, it opens the request gate.
const mode = new Map();
const sockets = [];
globalThis.io = {
    connect() {
        const handlers = new Map();
        const s = {
            connected: false,
            sent: [],
            on(ev, cb) {
                if (!handlers.has(ev)) handlers.set(ev, []);
                handlers.get(ev).push(cb);
            },
            emit(ev, ...args) {
                if (handlers.has(ev)) {
                    for (const cb of handlers.get(ev)) cb(...args);
                    return s;
                }
                s.sent.push({ ev, args });
                const cb = args[args.length - 1];
                if (typeof cb !== 'function') return s;
                if (ev === 'getObject') {
                    const id = args[0];
                    const m = id === 'system.config' ? 'ok' : (mode.get(id) ?? 'ok');
                    if (m === 'silent') return s;
                    queueMicrotask(() =>
                        m === 'error'
                            ? cb('permissionError', null)
                            : cb(null, { _id: id, type: 'channel', common: { name: `Name ${id}` } }),
                    );
                } else queueMicrotask(() => cb(null, null));
                return s;
            },
            disconnect() {
                s.connected = false;
            },
            destroy() {
                s.connected = false;
            },
            fire(ev) {
                s.connected = ev === 'connect';
                for (const cb of handlers.get(ev) ?? []) cb();
            },
        };
        sockets.push(s);
        return s;
    },
};

// ── bundle ────────────────────────────────────────────────────────────────────
const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const out = join(cache, `aura-objcache-${process.pid}.mjs`);
await build({
    entryPoints: [join(process.cwd(), 'src-vis/hooks/useIoBroker.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: out,
    logLevel: 'warning',
    define: { 'import.meta.env.DEV': 'false' },
});
const io = await import(pathToFileURL(out).href);
rmSync(out, { force: true });

const origLog = console.log;
const quiet = (fn) => {
    console.log = () => {};
    try {
        return fn();
    } finally {
        console.log = origLog;
    }
};
const reads = (s, id) => s.sent.filter((m) => m.ev === 'getObject' && m.args[0] === id).length;

io.getSocket();
const s = sockets[0];
quiet(() => s.fire('connect'));
await wait(20);

// ── 1. an error answer is not cached ──────────────────────────────────────────
mode.set('alias.0.room.lamp', 'error');
check('error: resolves null', (await io.getObjectDirect('alias.0.room.lamp')) === null);
mode.set('alias.0.room.lamp', 'ok');
const again = await io.getObjectDirect('alias.0.room.lamp');
check('error: next call asks again and gets the object', again?.common?.name === 'Name alias.0.room.lamp');
check('error: two requests sent', reads(s, 'alias.0.room.lamp') === 2);

// ── 2. a found object stays cached ────────────────────────────────────────────
await io.getObjectDirect('alias.0.room.lamp');
check('found: answered from the cache', reads(s, 'alias.0.room.lamp') === 2);

// ── 3. a read lost with the socket ends on disconnect ─────────────────────────
mode.set('alias.0.room.blind', 'silent');
const lost = io.getObjectDirect('alias.0.room.blind');
const shared = io.getObjectDirect('alias.0.room.blind');
check('in flight: the second caller shares the read', reads(s, 'alias.0.room.blind') === 1);
let lostResult = 'pending';
void lost.then((o) => (lostResult = o));
await wait(10);
check('in flight: still waiting while connected', lostResult === 'pending');
quiet(() => s.fire('disconnect'));
await wait(10);
check('disconnect: open read ends with null', lostResult === null);
check('disconnect: shared caller ends too', (await shared) === null);

// ── 4. reconnect: the lost read is asked again ────────────────────────────────
mode.set('alias.0.room.blind', 'ok');
const before = reads(s, 'alias.0.room.blind');
quiet(() => s.fire('connect'));
await wait(30);
const blind = await io.getObjectDirect('alias.0.room.blind');
check('reconnect: lost read asked again', reads(s, 'alias.0.room.blind') === before + 1);
check('reconnect: object arrives', blind?.common?.name === 'Name alias.0.room.blind');

// ── 5. a null answer without error is forgotten on the next connect ───────────
{
    // Make the fake answer null (no error) once.
    const origEmit = s.emit;
    let once = true;
    s.emit = (ev, ...args) => {
        if (once && ev === 'getObject' && args[0] === 'alias.0.missing') {
            once = false;
            s.sent.push({ ev, args });
            queueMicrotask(() => args[args.length - 1](null, null));
            return s;
        }
        return origEmit(ev, ...args);
    };
    check('missing: resolves null', (await io.getObjectDirect('alias.0.missing')) === null);
    await io.getObjectDirect('alias.0.missing');
    check('missing: cached while connected', reads(s, 'alias.0.missing') === 1);
    quiet(() => s.fire('disconnect'));
    quiet(() => s.fire('connect'));
    await wait(30);
    const found = await io.getObjectDirect('alias.0.missing');
    check('missing: asked again after a reconnect', reads(s, 'alias.0.missing') === 2);
    check('missing: object found now', found?.common?.name === 'Name alias.0.missing');
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
