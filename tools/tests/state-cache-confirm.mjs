// When a cached datapoint value may be trusted: only once it was confirmed after the
// datapoint was subscribed - subscribing alone does not make an old value current.
//
//   node tools/tests/state-cache-confirm.mjs
//
// No dev server needed - useIoBroker.ts and utils/openActionUrl.ts are bundled with
// esbuild and run against a fake server that answers with a delay and reports a change
// only for subscribed IDs. dp-stale-readers.mjs checks the same in the widgets.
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
Math.random = () => 0; // no random spread of the first request after a reconnect
/** Past the time a confirmed value counts as fresh without a subscription. */
const age = () => (clockOffset += 60 * 1000);

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const win = new EventTarget();
win.location = { origin: 'http://aura.test', protocol: 'http:', pathname: '/', search: '', hash: '', href: '' };
globalThis.window = win;
const doc = new EventTarget();
doc.visibilityState = 'visible';
globalThis.document = doc;

// ── fake server ───────────────────────────────────────────────────────────────
const states = {};
const subscribed = new Set();
const handlers = new Map();
let reads = [];
const fire = (ev, ...args) => (handlers.get(ev) ?? []).forEach((cb) => cb(...args));
const socket = {
    connected: false,
    on(ev, cb) {
        handlers.set(ev, [...(handlers.get(ev) ?? []), cb]);
        return socket;
    },
    emit(ev, ...args) {
        const cb = args[args.length - 1];
        if (ev === 'subscribe') subscribed.add(args[0]);
        if (ev === 'unsubscribe') subscribed.delete(args[0]);
        if (ev === 'getState') reads.push(args[0]);
        if (typeof cb === 'function') {
            const answer = ev === 'getState' ? (states[args[0]] ?? null) : null;
            setTimeout(() => socket.connected && cb(null, answer), 5);
        }
        return socket;
    },
    disconnect() {},
    destroy() {},
};
globalThis.io = { connect: () => socket };
let ts = 1000;
const set = (id, val) => {
    ts += 1000;
    states[id] = { val, ack: true, ts, lc: ts };
    if (socket.connected && subscribed.has(id)) fire('stateChange', id, states[id]);
};
const origLog = console.log;
const quiet = (fn) => {
    console.log = () => {}; // the connect banner is noise here
    fn();
    console.log = origLog;
};
const up = () => {
    socket.connected = true;
    quiet(() => fire('connect'));
};
const drop = () => {
    socket.connected = false;
    subscribed.clear();
    quiet(() => fire('disconnect'));
};

// ── bundle ────────────────────────────────────────────────────────────────────
const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const out = join(cache, `aura-state-confirm-${process.pid}.mjs`);
await build({
    stdin: {
        contents: `export * from './src-vis/hooks/useIoBroker.ts';
            export { openActionUrl } from './src-vis/utils/openActionUrl.ts';`,
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: out,
    logLevel: 'warning',
    define: { 'import.meta.env.DEV': 'false' },
});
const io = await import(pathToFileURL(out).href);
rmSync(out, { force: true });

io.getSocket();
up();
await wait(20);

/** Subscribes like a widget and remembers what it shows. */
const show = (id) => {
    const seen = [];
    const off = io.subscribeDpValue(id, (val) => seen.push(val));
    return { seen, off, last: () => seen[seen.length - 1] };
};

// ── 1. cached once, changed with nobody subscribed ────────────────────────────
set('t.a', 'old');
await io.prefetchStates(['t.a']);
check('a value read a moment ago is fresh', io.isStateFresh('t.a'));
age();
set('t.a', 'new');
const first = show('t.a');
check('subscribing does not make the old value fresh', !io.isStateFresh('t.a'));
const second = show('t.a');
check('the old value is the first paint', first.seen[0] === 'old' && second.seen[0] === 'old');
await wait(20);
check('the first reader shows the new value', first.last() === 'new', first.seen.join());
check('the second reader shows the new value', second.last() === 'new', second.seen.join());
age();
check('confirmed under a subscription, the value stays fresh', io.isStateFresh('t.a'));
reads = [];
const third = show('t.a');
check('a later reader needs no read', reads.length === 0 && third.last() === 'new', `${reads.length} reads`);
[first, second, third].forEach((r) => r.off());
check('without a subscription the value is not fresh for long', !io.isStateFresh('t.a'));

// ── 2. a read is not a change ─────────────────────────────────────────────────
set('t.event', 'old');
await io.prefetchStates(['t.event']);
age();
set('t.event', 'new');
const events = [];
io.subscribeStateDirect('t.event', (st) => events.push(st.val));
await io.getStateDirect('t.event');
check('a read is not reported to subscribers as a change', events.length === 0, events.join());
set('t.event', 'newer');
check('a real change is', events.join() === 'newer', events.join());

// ── 3. one-shot readers ───────────────────────────────────────────────────────
set('t.once', 'old');
await io.prefetchStates(['t.once']);
age();
set('t.once', 'new');
const once = await io.readValueDirect('t.once');
check('readValueDirect reads a value nobody kept current', once === 'new', String(once));
age();
set('t.once', 'host');
io.openActionUrl('http://{t.once}/', false);
await wait(20);
check('openActionUrl opens the current address', win.location.href === 'http://host/', win.location.href);

set('t.batch', 'old');
await io.prefetchStates(['t.batch', 't.a']);
age();
set('t.batch', 'new');
reads = [];
await io.prefetchStates(['t.batch']);
check('prefetchStates leaves cached values alone', reads.length === 0);
await io.confirmStates?.(['t.batch', 't.a']);
check('confirmStates reads them again', io.getStateFromCache('t.batch').val === 'new', reads.join());

// ── 4. changes while the connection is down ───────────────────────────────────
// The pass after a reconnect reads in chunks of 50. A reader that asks for a later ID by
// itself is answered first - the subscribers of that ID have to hear of the change anyway.
const IDS = Array.from({ length: 60 }, (_, i) => `t.many${i}`);
const LATE = IDS[IDS.length - 1];
for (const id of IDS) set(id, 'old');
const told = new Map(IDS.map((id) => [id, []]));
for (const id of IDS) io.subscribeStateDirect(id, (st) => told.get(id).push(st.val));
await Promise.all(IDS.map((id) => io.getStateDirect(id)));
const heard = (id) => told.get(id).join();

drop();
age();
for (const id of [IDS[0], LATE]) set(id, 'new');
up();
check('after a reconnect nothing is fresh until it was confirmed', !io.isStateFresh(IDS[1]));
void io.getStateDirect(LATE);
await wait(80);
check('first chunk: the subscriber hears of the change once', heard(IDS[0]) === 'new', heard(IDS[0]));
check('later chunk, read by someone else before: once as well', heard(LATE) === 'new', heard(LATE));
check('an unchanged value is not reported', heard(IDS[1]) === '', heard(IDS[1]));

drop();
set(LATE, 'offline');
up();
set(LATE, 'live');
await wait(80);
check('a change during the pass is reported once', heard(LATE) === 'new,live', heard(LATE));

origLog(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
