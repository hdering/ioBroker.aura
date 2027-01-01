// Waking up after a long pause (#1039): an iPhone home-screen app comes back with
// a WebSocket that iOS has cut while socket.io still reports `connected`. Aura used
// to wait 15 s for a probe answer before reconnecting; after a long absence it now
// waits 3 s and connects without the random 0-2 s spread. A short absence keeps the
// patient 15 s probe. Also checks the weather widget's last-forecast cache.
//
//   node tools/tests/wake-reconnect.mjs
//
// No dev server needed - useIoBroker.ts and utils/weatherCache.ts are bundled with
// esbuild and run against a fake socket library and fake window/document.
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
let clockOffset = 0;
const realNow = Date.now.bind(Date);
Date.now = () => realNow() + clockOffset;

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
const setVisible = (visible) => {
    doc.visibilityState = visible ? 'visible' : 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
};

// ── fake socket library ───────────────────────────────────────────────────────
const sockets = [];
globalThis.io = {
    connect() {
        const handlers = new Map();
        const s = {
            connected: false,
            answers: true,
            sent: [],
            destroyed: false,
            on(ev, cb) {
                if (!handlers.has(ev)) handlers.set(ev, []);
                handlers.get(ev).push(cb);
            },
            emit(ev, ...args) {
                if (handlers.has(ev)) {
                    for (const cb of handlers.get(ev)) cb(...args);
                    return s;
                }
                s.sent.push({ ev, at: Date.now(), args });
                const cb = args[args.length - 1];
                if (s.answers && typeof cb === 'function') {
                    queueMicrotask(() =>
                        cb(null, ev === 'getObject' ? { _id: args[0] } : { val: 1, ts: 1, ack: true }),
                    );
                }
                return s;
            },
            disconnect() {
                s.destroyed = true;
                s.connected = false;
            },
            destroy() {
                s.destroyed = true;
                s.connected = false;
            },
            fireConnect() {
                s.connected = true;
                for (const cb of handlers.get('connect') ?? []) cb();
            },
        };
        sockets.push(s);
        return s;
    },
};

// ── bundle ────────────────────────────────────────────────────────────────────
const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
async function load(entry, name) {
    const out = join(cache, `aura-${name}-${process.pid}.mjs`);
    await build({
        entryPoints: [join(process.cwd(), entry)],
        bundle: true,
        platform: 'node',
        format: 'esm',
        outfile: out,
        logLevel: 'warning',
        define: { 'import.meta.env.DEV': 'false' },
    });
    const m = await import(pathToFileURL(out).href);
    rmSync(out, { force: true });
    return m;
}
const origLog = console.log;
const io = await load('src-vis/hooks/useIoBroker.ts', 'wake-io');
const wc = await load('src-vis/utils/weatherCache.ts', 'wake-weather');

// The connect banner of useIoBroker is noise here.
const quiet = (fn) => {
    console.log = () => {};
    try {
        return fn();
    } finally {
        console.log = origLog;
    }
};

// ── 1. first connect ──────────────────────────────────────────────────────────
io.getSocket();
const a = sockets[0];
quiet(() => a.fireConnect());
await wait(10);
check('connect: first request is getObject system.config', a.sent[0]?.ev === 'getObject');

// ── 2. long absence, dead socket: reconnect after ~1.5 s ─────────────────────
clockOffset += 2 * 60 * 1000; // past the grace period of a fresh connection
a.answers = false; // iOS cut the socket, socket.io still says "connected"
setVisible(false);
clockOffset += 10 * 60 * 1000;
setVisible(true);
await wait(1200);
check('long absence: no new socket before the short probe timeout', sockets.length === 1);
await wait(600);
check('long absence: dead socket replaced after ~1.5 s', sockets.length === 2, `sockets=${sockets.length}`);
check('long absence: old socket destroyed', a.destroyed);

const b = sockets[1];
quiet(() => b.fireConnect());
// handleConnected counts this as a reconnect - the spread would delay up to 2 s.
await wait(20);
check(
    'wake bounce: first request sent without the random spread',
    b.sent.some((m) => m.ev === 'getObject'),
);

// ── 3. short absence, live socket: probe answered, no bounce ─────────────────
clockOffset += 2 * 60 * 1000;
setVisible(false);
clockOffset += 30 * 1000;
setVisible(true);
await wait(100);
check(
    'short absence: probe sent',
    b.sent.some((m) => m.ev === 'getState'),
);
check('short absence: live socket kept', sockets.length === 2);

// ── 4. short absence, dead socket: keeps the patient 15 s probe ──────────────
clockOffset += 2 * 60 * 1000;
b.answers = false;
setVisible(false);
clockOffset += 30 * 1000;
setVisible(true);
await wait(3500);
check('short absence: no bounce after 3 s (15 s probe stays)', sockets.length === 2);

// ── 5. resume event counts as wake-up ────────────────────────────────────────
clockOffset += 10 * 1000; // past the 5 s dedupe
doc.dispatchEvent(new Event('resume'));
await wait(3400);
check('resume: dead socket replaced after ~1.5 s', sockets.length === 3, `sockets=${sockets.length}`);

// ── 6. weather cache ──────────────────────────────────────────────────────────
{
    const data = {
        current: { temperature_2m: 5, weather_code: 3 },
        daily: {
            time: ['2026-11-29', '2026-11-30', '2026-12-01'],
            weather_code: [1, 2, 3],
            temperature_2m_max: [10, 11, 12],
        },
    };
    wc.saveWeatherCache('adapter:x', data);
    const now = new Date(2026, 10, 30, 8, 0, 0); // 30 Nov, local time
    const saved = JSON.parse(store.get('aura-weather-cache:adapter:x'));
    saved.ts = now.getTime() - 60 * 60 * 1000;
    store.set('aura-weather-cache:adapter:x', JSON.stringify(saved));
    const got = wc.loadWeatherCache('adapter:x', now);
    check('weather cache: past days dropped, today first', got?.daily.time[0] === '2026-11-30');
    check(
        'weather cache: every daily series trimmed alike',
        JSON.stringify(got?.daily.weather_code) === '[2,3]' &&
            JSON.stringify(got?.daily.temperature_2m_max) === '[11,12]',
    );
    check('weather cache: current kept', got?.current.temperature_2m === 5);

    saved.ts = now.getTime() - 25 * 60 * 60 * 1000;
    store.set('aura-weather-cache:adapter:x', JSON.stringify(saved));
    check('weather cache: older than a day ignored', wc.loadWeatherCache('adapter:x', now) === null);
    check('weather cache: unknown key', wc.loadWeatherCache('adapter:none', now) === null);
    check('weather cache: empty key', wc.loadWeatherCache('', now) === null);
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
