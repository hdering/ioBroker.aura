// PIN on a widget's controls (options.actionPin, „Bedienschutz“): option parsing,
// grants per named PIN, the parked-write store and nested gates.
//
//   node tools/tests/action-pin-logic.mjs
//
// No dev server — utils/actionPin.ts, store/actionPinStore.ts and hooks/widgetPinGate.ts
// are bundled with esbuild; the security API client (utils/pinApi.ts) is replaced by a
// stub so the test decides what the adapter answers.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { basename, join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-action-pin-${process.pid}.mjs`);
await build({
    stdin: {
        contents: [
            "export * from './src-vis/utils/actionPin.ts';",
            "export { useActionPinStore } from './src-vis/store/actionPinStore.ts';",
            "export { makePinGate, asPinAction, runAsOne } from './src-vis/hooks/widgetPinGate.ts';",
            "export { pinActionsFor, dpLabels } from './src-vis/utils/widgetPinActions.ts';",
        ].join('\n'),
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
    plugins: [
        {
            name: 'stub-pin-api',
            setup(b) {
                b.onResolve({ filter: /utils\/pinApi$/ }, () => ({ path: 'pinApi', namespace: 'stub' }));
                b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
                    contents: `
                        export const calls = [];
                        export async function pinVerify(code, pin) {
                            calls.push([code, pin]);
                            const f = globalThis.__verify;
                            return f ? f(code, pin) : pin === '1234' ? { ok: true } : { ok: false, reason: 'wrong' };
                        }
                        export async function pinCodeLengths() { return { garage: 4, kids: 6 }; }`,
                    loader: 'js',
                }));
            },
        },
    ],
});
const m = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const eq = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    results.push(ok);
    console.log(
        `${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` - got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`,
    );
};
const tick = () => new Promise((r) => setTimeout(r, 0));
const store = m.useActionPinStore;
const reset = () => {
    store.getState().cancel();
    store.getState().lockAll();
    while (store.getState().prompt) store.getState().cancel();
    globalThis.__verify = undefined;
};

// ── option parsing ───────────────────────────────────────────────────────────
eq('no actionPin → null', m.readActionPin(undefined), null);
eq('no pinCode → null', m.readActionPin({ relock: 'each' }), null);
eq('defaults', m.readActionPin({ pinCode: 'garage' }), {
    pinCode: 'garage',
    relock: 'window',
    windowSec: 30,
    dps: [],
    actions: [],
    hideLock: false,
});
eq('unknown relock falls back to window', m.readActionPin({ pinCode: 'g', relock: 'forever' }).relock, 'window');
eq('dps are trimmed, junk dropped', m.readActionPin({ pinCode: 'g', dps: [' a.0.x ', '', 3] }).dps, ['a.0.x']);
eq('bad windowSec → default', m.readActionPin({ pinCode: 'g', windowSec: -4 }).windowSec, 30);

const all = m.readActionPin({ pinCode: 'g' });
const some = m.readActionPin({ pinCode: 'g', dps: ['a.0.door'] });
eq('no dps covers every write', m.pinCoversWrite(all, 'x.0.any'), true);
eq('dps: listed write is covered', m.pinCoversWrite(some, 'a.0.door'), true);
eq('dps: other write is free', m.pinCoversWrite(some, 'a.0.light'), false);
eq(
    'coversAll only without dps',
    [m.pinCoversAll(all), m.pinCoversAll(some), m.pinCoversAll(null)],
    [true, false, false],
);

// ── grants ───────────────────────────────────────────────────────────────────
eq(
    'each grants only the short grace that keeps one drag together',
    m.grantFor(m.readActionPin({ pinCode: 'g', relock: 'each' }), 0),
    {
        relock: 'window',
        until: m.EACH_GRACE_MS,
    },
);
eq('window grants until now + sec', m.grantFor(m.readActionPin({ pinCode: 'g', windowSec: 10 }), 1000), {
    relock: 'window',
    until: 11000,
});
eq('session has no end', m.grantFor(m.readActionPin({ pinCode: 'g', relock: 'session' }), 0), { relock: 'session' });
eq(
    'grantOpen respects until',
    [m.grantOpen({ relock: 'window', until: 5 }, 4), m.grantOpen({ relock: 'window', until: 5 }, 5)],
    [true, false],
);
const now = Date.now();
eq(
    'merge: session is not shortened by a window',
    m.mergeGrant({ relock: 'session' }, { relock: 'window', until: now + 1000 }).relock,
    'session',
);
eq(
    'merge: the later window wins',
    m.mergeGrant({ relock: 'window', until: now + 1000 }, { relock: 'window', until: now + 5000 }).until,
    now + 5000,
);

// ── store: park, verify, write ───────────────────────────────────────────────
{
    reset();
    const pin = m.readActionPin({ pinCode: 'garage' });
    const written = [];
    const p1 = store.getState().request(pin, 'Garage', 'a.0.door', () => written.push('door=1'));
    eq('a locked PIN parks the write', written, []);
    eq('… and shows the keypad', store.getState().prompt?.codeId, 'garage');
    await tick();
    eq('the keypad learns the digit count', store.getState().prompt?.len, 4);
    // A slider dragged on while the keypad is open: only the last value goes out.
    const p2 = store.getState().request(pin, 'Garage', 'a.0.level', () => written.push('level=10'));
    const p3 = store.getState().request(pin, 'Garage', 'a.0.level', () => written.push('level=40'));
    await store.getState().submit('0000');
    eq('a wrong PIN writes nothing', written, []);
    eq('… and says so', store.getState().prompt?.error, 'wrong');
    await store.getState().submit('1234');
    eq('the right PIN writes, last value per datapoint', written, ['door=1', 'level=40']);
    eq('every caller hears "written"', await Promise.all([p1, p2, p3]), ['written', 'written', 'written']);
    eq('keypad closed', store.getState().prompt, null);
    eq('the PIN is open now', store.getState().isOpen('garage'), true);
    const p4 = store.getState().request(pin, 'Garage', 'a.0.door', () => written.push('door=0'));
    eq('an open PIN writes at once', [await p4, written.at(-1)], ['written', 'door=0']);
}
{
    reset();
    const written = [];
    const p = store.getState().request(m.readActionPin({ pinCode: 'garage' }), 'G', 'a.0.x', () => written.push(1));
    store.getState().cancel();
    eq('cancel drops the write and says "cancelled"', [await p, written], ['cancelled', []]);
    eq('cancel grants nothing', store.getState().isOpen('garage'), false);
}
{
    reset();
    const each = m.readActionPin({ pinCode: 'garage', relock: 'each' });
    const p = store.getState().request(each, 'G', 'a.0.x', () => {});
    await store.getState().submit('1234');
    await p;
    eq(
        'relock each: open for the grace only',
        store.getState().grants.garage?.until - Date.now() <= m.EACH_GRACE_MS,
        true,
    );
}
{
    reset();
    const leave = m.readActionPin({ pinCode: 'garage', relock: 'leave' });
    const p = store.getState().request(leave, 'G', 'a.0.x', () => {});
    await store.getState().submit('1234');
    await p;
    eq('relock leave: open on the tab', store.getState().isOpen('garage'), true);
    store.getState().dropLeave();
    eq('… and closed after navigation', store.getState().isOpen('garage'), false);
}
{
    reset();
    const short = m.readActionPin({ pinCode: 'garage', windowSec: 0.05 });
    // windowSec is rounded to whole seconds — drive the timer with a hand-made grant instead.
    const p = store.getState().request({ ...short, windowSec: 1 }, 'G', 'a.0.x', () => {});
    await store.getState().submit('1234');
    await p;
    eq('relock window: open right after', store.getState().isOpen('garage'), true);
    await new Promise((r) => setTimeout(r, 1100));
    eq('… gone once the window ran out (grant removed)', store.getState().grants.garage, undefined);
}
{
    reset();
    globalThis.__verify = () => ({ ok: false, reason: 'ratelimited', retryAfter: 15 });
    const p = store.getState().request(m.readActionPin({ pinCode: 'garage' }), 'G', 'a.0.x', () => {});
    await store.getState().submit('1234');
    eq(
        'rate limit is passed on with its wait',
        [store.getState().prompt?.error, store.getState().prompt?.retryAfter],
        ['ratelimited', 15],
    );
    store.getState().cancel();
    await p;
}
{
    reset();
    // Two PINs waiting: one keypad at a time, the second follows.
    const w = [];
    const a = store.getState().request(m.readActionPin({ pinCode: 'garage' }), 'G', 'a', () => w.push('a'));
    const b = store.getState().request(m.readActionPin({ pinCode: 'kids' }), 'K', 'b', () => w.push('b'));
    eq('first PIN asked first', store.getState().prompt?.codeId, 'garage');
    await store.getState().submit('1234');
    eq('then the second', store.getState().prompt?.codeId, 'kids');
    await store.getState().submit('1234');
    eq('both written', [await a, await b, w], ['written', 'written', ['a', 'b']]);
}

// ── nested gates ─────────────────────────────────────────────────────────────
{
    reset();
    const outer = m.makePinGate(m.readActionPin({ pinCode: 'garage' }), 'Gruppe', null);
    const inner = m.makePinGate(m.readActionPin({ pinCode: 'kids', dps: ['a.0.door'] }), 'Tor', outer);
    eq('no PIN, no gate of its own: the parent passes through', m.makePinGate(null, 'x', outer) === outer, true);
    const w = [];
    const p = inner.guard('a.0.door', () => w.push('door'));
    eq('inner PIN asked first', store.getState().prompt?.codeId, 'kids');
    await store.getState().submit('1234');
    await tick();
    eq('then the group PIN', store.getState().prompt?.codeId, 'garage');
    eq('nothing written in between', w, []);
    await store.getState().submit('1234');
    eq('written after both', [await p, w], ['written', ['door']]);
    const q = inner.guard('a.0.light', () => w.push('light'));
    eq('a write outside the inner dps only needs the (open) group PIN', [await q, w.at(-1)], ['written', 'light']);
    eq('inner gate with dps does not cover all', inner.coversAll, false);
    eq('outer gate covers all', outer.coversAll, true);
}
{
    reset();
    const outer = m.makePinGate(m.readActionPin({ pinCode: 'garage' }), 'Gruppe', null);
    const inner = m.makePinGate(m.readActionPin({ pinCode: 'kids' }), 'Tor', outer);
    const w = [];
    const p = inner.guard('a.0.door', () => w.push('door'));
    await store.getState().submit('1234');
    await tick();
    store.getState().cancel();
    eq('cancel at the outer PIN writes nothing', [await p, w], ['cancelled', []]);
}

// ── named actions (A3) ───────────────────────────────────────────────────────
{
    const act = m.readActionPin({ pinCode: 'g', actions: ['up', ' on '], dps: ['x.0.y'] });
    eq('actions are parsed and trimmed', act.actions, ['up', 'on']);
    eq('a marked write in the list is covered', m.pinCoversWrite(act, 'a.0.level', 'up'), true);
    eq('another action is free', m.pinCoversWrite(act, 'a.0.level', 'stop'), false);
    eq('an unmarked write is free', m.pinCoversWrite(act, 'a.0.level'), false);
    eq('actions win over dps', m.pinCoversWrite(act, 'x.0.y', 'stop'), false);
    eq('with actions the PIN does not cover everything', m.pinCoversAll(act), false);
}
{
    reset();
    const gate = m.makePinGate(m.readActionPin({ pinCode: 'garage', actions: ['on'] }), 'Tor', null);
    const w = [];
    const free = m.asPinAction('off', () => gate.guard('a.0.door', () => w.push('off')));
    eq('off: written without a prompt', [await free, store.getState().prompt], ['written', null]);
    const asked = m.asPinAction('on', () => gate.guard('a.0.door', () => w.push('on')));
    eq('on: asks', store.getState().prompt?.codeId, 'garage');
    await store.getState().submit('1234');
    eq('… and writes after the PIN', [await asked, w], ['written', ['off', 'on']]);
    eq(
        'the mark ends with its block',
        m.pinCoversWrite(m.readActionPin({ pinCode: 'g', actions: ['on'] }), 'x'),
        false,
    );
    eq(
        'the outermost mark wins',
        m.asPinAction('up', () => m.asPinAction('position', () => gate.covers('z'))),
        false,
    );
}
{
    reset();
    // The action reaches an outer gate that is checked only after the inner PIN.
    const outer = m.makePinGate(m.readActionPin({ pinCode: 'kids', actions: ['up'] }), 'Gruppe', null);
    const inner = m.makePinGate(m.readActionPin({ pinCode: 'garage' }), 'Rollo', outer);
    const w = [];
    const p = m.asPinAction('up', () => inner.guard('a.0.level', () => w.push('up')));
    await store.getState().submit('1234');
    await tick();
    eq('outer PIN on the same action asks after the inner one', store.getState().prompt?.codeId, 'kids');
    await store.getState().submit('1234');
    eq('written after both', [await p, w], ['written', ['up']]);
}
{
    reset();
    // A pulse and its reset on one datapoint: one prompt, the pulse is not lost.
    const gate = m.makePinGate(m.readActionPin({ pinCode: 'garage' }), 'Tor', null);
    const w = [];
    m.runAsOne(gate, 'a.0.btn', () => {
        gate.guard('a.0.btn', () => w.push('pulse'));
        setTimeout(() => gate.guard('a.0.btn', () => w.push('reset')), 20);
    });
    eq('nothing before the PIN', w, []);
    await store.getState().submit('1234');
    await new Promise((r) => setTimeout(r, 60));
    eq('pulse and reset both written, in order', w, ['pulse', 'reset']);
    eq('one prompt only', store.getState().prompt, null);
}
{
    const pa = m.pinActionsFor({ type: 'enum', options: { entries: [{ value: '1', label: 'Heizen' }, { value: 2 }] } });
    eq('enum: one action per entry', pa, [
        { key: 'value:1', label: 'Heizen' },
        { key: 'value:2', label: '2' },
    ]);
    eq('enum from a JSON datapoint: none', m.pinActionsFor({ type: 'enum', options: { entriesSource: 'json' } }), []);
    eq(
        'shutter actions',
        m.pinActionsFor({ type: 'shutter' }).map((a) => a.key),
        ['up', 'down', 'stop', 'position', 'tilt'],
    );
    eq(
        'row labels for datapoints',
        m.dpLabels({ entries: [{ id: 'a.0.door', label: 'Garagentor' }, { id: 'a.0.x' }] }),
        {
            'a.0.door': 'Garagentor',
        },
    );
}

// ── no write path past the gate ──────────────────────────────────────────────
// A widget that writes through the hook-free helpers must run them behind the PIN
// gate (runGuarded / runGuardedAsync / gate.guard). The exceptions below write
// nothing a viewer triggers.
{
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const ALLOWED = {
        'AdapterLogsWidget.tsx': 'reads logs (sendTo query)',
        'AutoListWidget.tsx': 'list sync with the adapter, no user action',
        'CalendarWidget.tsx': 'calendar fetch request and error report',
        'LoadTimesWidget.tsx': 'load-time metrics',
        'DpPopupTriggers.tsx': 'resets the trigger datapoint after a popup opened by itself',
        'scenesApi.ts': 'queries; the edits are guarded in SceneEditModal',
        'announcementsApi.ts': 'api module; callers are guarded',
    };
    const walk = (dir) =>
        readdirSync(dir).flatMap((f) => {
            const full = join(dir, f);
            return statSync(full).isDirectory() ? walk(full) : [full];
        });
    const writes = /\b(setStateDirect|setStateDirectAsync|setStateEchoed|setStateConfirmed|sendToDirect)\(/;
    const offenders = walk(join(process.cwd(), 'src-vis', 'components', 'widgets'))
        .filter((f) => /\.tsx?$/.test(f))
        .filter((f) => {
            const src = readFileSync(f, 'utf8');
            if (!writes.test(src)) return false;
            if (ALLOWED[basename(f)]) return false;
            return !/runGuarded|pinGate\.guard|withPinGate/.test(src);
        })
        .map((f) => basename(f));
    eq('every widget write path past useIoBroker is behind the PIN gate', offenders, []);
}

const failed = results.filter((r) => !r).length;
console.log(`\naction-pin-logic: ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
