'use strict';

/**
 * Amortisation in the adapter (#1093): lib/paybackPublish.js.
 *
 *   - which widgets the adapter works for (publish / track), states per switch
 *   - results computed with the frontend's code, written only when they change
 *   - recording: energy since the last round at the price of now (dynamic tariff),
 *     restart from a stored recording, start over when the counters change,
 *     a counter that went down is not booked
 *   - widgets removed or switched off: their states go
 *
 *   node test/payback-publish.test.js
 */

const assert = require('assert');
const { PaybackPublishEngine, paybackWanted, paybackKeys } = require('../lib/paybackPublish');
const { collectWidgets } = require('../lib/widgetPublish');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const DAY = 86400000;
const T0 = new Date(2026, 11, 17, 12, 0, 0).getTime();

function makeEngine() {
    let now = T0;
    const writes = [];
    const ensured = [];
    const removed = [];
    const engine = new PaybackPublishEngine({
        now: () => now,
        ensure: (id, title, keys, currency) => ensured.push({ id, title, keys, currency }),
        write: (id, values) => writes.push({ id, ...values }),
        remove: (id, keys) => removed.push({ id, keys }),
    });
    const last = (id, key) => {
        for (let i = writes.length - 1; i >= 0; i--) {
            if (writes[i].id === id && key in writes[i]) {
                return writes[i][key];
            }
        }
        return undefined;
    };
    return { engine, writes, ensured, removed, last, advance: (ms) => (now += ms), at: () => now };
}

const options = (extra = {}) => ({
    startDate: '2015-05-01',
    costs: [{ id: 'c1', amount: 20000 }],
    producers: [{ id: 'wr', datapoint: 'pv.0.total', unit: 'kWh' }],
    exportCounter: { id: 'exp', datapoint: 'meter.0.export', unit: 'kWh' },
    priceDp: 'evcc.0.status.tariffGrid',
    feedIn: 0.1,
    ...extra,
});
const widget = (opts, id = 'w1') => new Map([[id, { id, title: 'PV', options: opts }]]);
const st = (val) => ({ val, ack: true, ts: T0, lc: T0 });

function feed(engine, total, exp, price) {
    engine.update('pv.0.total', st(total));
    engine.update('meter.0.export', st(exp));
    engine.update('evcc.0.status.tariffGrid', st(price));
}

test('only payback widgets with publish or track', () => {
    assert.strictEqual(paybackWanted({ type: 'payback', options: { publish: true } }), true);
    assert.strictEqual(paybackWanted({ type: 'payback', options: { track: true } }), true);
    assert.strictEqual(paybackWanted({ type: 'payback', options: {} }), false);
    assert.strictEqual(paybackWanted({ type: 'list', options: { publish: true } }), false);
    assert.deepStrictEqual(paybackKeys({ track: true }), ['tracked']);
    assert.ok(paybackKeys({ publish: true }).includes('savings'));
    assert.ok(!paybackKeys({ publish: true }).includes('tracked'));
});

test('collectWidgets finds them in tabs and group children', () => {
    const dashboard = JSON.stringify({
        layouts: [{ tabs: [{ widgets: [{ id: 'a', type: 'payback', options: { publish: true } }] }] }],
    });
    const groupDefs = JSON.stringify({
        state: { defs: { g: [{ id: 'b', type: 'payback', options: { track: true } }] } },
    });
    const map = collectWidgets({ dashboard, groupDefs }, paybackWanted);
    assert.deepStrictEqual([...map.keys()].sort(), ['a', 'b']);
});

test('watched ids: counters and price datapoints', () => {
    const { engine } = makeEngine();
    engine.setWidgets(widget(options({ publish: true })));
    assert.deepStrictEqual(engine.watchedIds().sort(), ['evcc.0.status.tariffGrid', 'meter.0.export', 'pv.0.total']);
});

test('publish: results with the frontend computation, written once', () => {
    const { engine, last, writes, ensured } = makeEngine();
    engine.setWidgets(widget(options({ publish: true })));
    feed(engine, 40000, 30000, 0.3);
    engine.tick();
    assert.strictEqual(ensured[0].currency, '€');
    assert.strictEqual(last('w1', 'ready'), true);
    // self 10000 × 0.3 + export 30000 × 0.1 = 6000 → 30 %
    assert.strictEqual(last('w1', 'savings'), 6000);
    assert.strictEqual(last('w1', 'progress'), 30);
    assert.strictEqual(last('w1', 'remaining'), 14000);
    assert.ok(last('w1', 'paybackDate') > T0);
    assert.match(last('w1', 'text'), /^30 % · 6000 € \/ 20000 € · \d\d\/\d{4}$/);
    const n = writes.length;
    engine.tick();
    assert.strictEqual(writes.length, n, 'nothing changed → nothing written');
});

test('publish: missing inputs are named', () => {
    const { engine, last } = makeEngine();
    engine.setWidgets(widget({ publish: true }));
    engine.tick();
    assert.strictEqual(last('w1', 'ready'), false);
    assert.match(last('w1', 'text'), /^missing: startDate/);
});

test('track: each kWh at the price of its moment', () => {
    const { engine, advance, last } = makeEngine();
    engine.setWidgets(widget(options({ track: true, publish: true })));
    feed(engine, 40000, 30000, 0.3);
    engine.tick(); // starts the recording
    const t0 = JSON.parse(last('w1', 'tracked'));
    assert.strictEqual(t0.since, T0);
    assert.strictEqual(t0.selfKwh0, 10000);
    // An hour at 0.10: 10 kWh produced, 4 exported → 6 self.
    advance(60 * 60 * 1000);
    feed(engine, 40010, 30004, 0.1);
    engine.tick();
    // An hour at 0.50: again 10 / 4.
    advance(60 * 60 * 1000);
    feed(engine, 40020, 30008, 0.5);
    engine.tick();
    const t = engine.tracked.get('w1');
    assert.strictEqual(t.selfKwh, 12);
    assert.strictEqual(t.exportKwh, 8);
    assert.ok(Math.abs(t.selfValue - (6 * 0.1 + 6 * 0.5)) < 1e-9);
    assert.ok(Math.abs(t.exportValue - 8 * 0.1) < 1e-9);
    // The published self value: 10000 before at today's price (0.5, no earlier prices) + 3.6 recorded.
    assert.strictEqual(last('w1', 'selfValue'), Math.round((10000 * 0.5 + 3.6) * 100) / 100);
});

test('track: the system draw at the price of its moment, published as a cost', () => {
    const { engine, advance, last } = makeEngine();
    engine.setWidgets(
        widget(
            options({
                track: true,
                publish: true,
                systemUseCounter: { id: 'use', datapoint: 'wr.0.standby', unit: 'kWh' },
            }),
        ),
    );
    const feedUse = (total, exp, use, price) => {
        feed(engine, total, exp, price);
        engine.update('wr.0.standby', st(use));
    };
    feedUse(40000, 30000, 1000, 0.3);
    engine.tick();
    assert.strictEqual(JSON.parse(last('w1', 'tracked')).useKwh0, 1000);
    // A night at 0.40: nothing produced, 1 kWh standby.
    advance(8 * 60 * 60 * 1000);
    feedUse(40000, 30000, 1001, 0.4);
    engine.tick();
    // A day at 0.20: 10 produced, 4 exported, 0.5 standby.
    advance(8 * 60 * 60 * 1000);
    feedUse(40010, 30004, 1001.5, 0.2);
    engine.tick();
    const t = engine.tracked.get('w1');
    assert.ok(Math.abs(t.useKwh - 1.5) < 1e-9);
    assert.ok(Math.abs(t.useValue - (1 * 0.4 + 0.5 * 0.2)) < 1e-9);
    assert.strictEqual(last('w1', 'systemUseKwh'), 1001.5);
    assert.strictEqual(last('w1', 'systemUseCost'), Math.round((1000 * 0.2 + 0.5) * 100) / 100);
    // A standby counter that went down books nothing.
    advance(60 * 1000);
    feedUse(40010, 30004, 0, 0.2);
    engine.tick();
    assert.ok(Math.abs(engine.tracked.get('w1').useKwh - 1.5) < 1e-9);
});

test('track: persisted at most every 5 minutes, all of it on flush', () => {
    const { engine, advance, writes } = makeEngine();
    engine.setWidgets(widget(options({ track: true })));
    feed(engine, 40000, 30000, 0.3);
    engine.tick();
    const count = () => writes.filter((w) => 'tracked' in w).length;
    assert.strictEqual(count(), 1);
    advance(60 * 1000);
    feed(engine, 40001, 30000, 0.3);
    engine.tick();
    assert.strictEqual(count(), 1, 'a minute later: in memory only');
    advance(5 * 60 * 1000);
    feed(engine, 40002, 30000, 0.3);
    engine.tick();
    assert.strictEqual(count(), 2);
    engine.flush();
    assert.strictEqual(JSON.parse(writes[writes.length - 1].tracked).selfKwh, 2);
});

test('track: restored after a restart, carries on', () => {
    const a = makeEngine();
    a.engine.setWidgets(widget(options({ track: true })));
    feed(a.engine, 40000, 30000, 0.3);
    a.engine.tick();
    a.advance(DAY);
    feed(a.engine, 40010, 30000, 0.3);
    a.engine.tick();
    a.engine.flush();
    const stored = a.last('w1', 'tracked');

    const b = makeEngine();
    b.engine.restoreTracked('w1', stored);
    b.engine.setWidgets(widget(options({ track: true })));
    feed(b.engine, 40015, 30000, 0.2);
    b.engine.tick();
    const t = b.engine.tracked.get('w1');
    assert.strictEqual(t.since, T0);
    assert.strictEqual(t.selfKwh, 15);
    assert.ok(Math.abs(t.selfValue - (10 * 0.3 + 5 * 0.2)) < 1e-9);
});

test('track: other counters → starts over; counter down → not booked', () => {
    const { engine, advance } = makeEngine();
    engine.setWidgets(widget(options({ track: true })));
    feed(engine, 40000, 30000, 0.3);
    engine.tick();
    advance(60 * 1000);
    feed(engine, 100, 30000, 0.3); // inverter replaced, counter from 0
    engine.tick();
    assert.strictEqual(engine.tracked.get('w1').selfKwh, 0);
    advance(60 * 1000);
    feed(engine, 110, 30000, 0.3);
    engine.tick();
    assert.strictEqual(engine.tracked.get('w1').selfKwh, 10, 'carries on from the new reading');
    const since = engine.tracked.get('w1').since;
    advance(60 * 1000);
    engine.setWidgets(widget(options({ track: true, productionCorrection: 40000 })));
    engine.tick();
    assert.ok(engine.tracked.get('w1').since > since, 'correction entered → new recording');
    assert.strictEqual(engine.tracked.get('w1').selfKwh, 0);
});

test('switched off or removed: states go', () => {
    const { engine, removed } = makeEngine();
    engine.setWidgets(widget(options({ track: true, publish: true })));
    engine.setWidgets(widget(options({ publish: true })));
    assert.deepStrictEqual(removed[0], { id: 'w1', keys: ['tracked'] });
    assert.strictEqual(engine.tracked.has('w1'), false);
    engine.setWidgets(new Map());
    assert.deepStrictEqual(removed[1], { id: 'w1', keys: null });
});

test('currency from the widget', () => {
    const { engine, ensured } = makeEngine();
    engine.setWidgets(widget(options({ publish: true, currency: 'CHF' })));
    engine.tick();
    assert.strictEqual(ensured[0].currency, 'CHF');
});

(async () => {
    for (const { name, fn } of tests) {
        try {
            await fn();
            passed++;
            console.log(`ok   ${name}`);
        } catch (e) {
            console.log(`FAIL ${name}\n     ${e.stack}`);
        }
    }
    console.log(`\n${passed}/${tests.length} passed`);
    process.exit(passed === tests.length ? 0 : 1);
})();
