// Payback widget (#1093): savings, progress, forecast, missing inputs and plausibility hints.
//
//   node tools/tests/payback-logic.mjs
//
// No dev server needed - utils/payback.ts is pure logic and is bundled with esbuild.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-payback-logic-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export * from './src-vis/utils/payback.ts'; export * from './src-vis/utils/paybackEvcc.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const {
    computePayback,
    paybackMissing,
    paybackRequired,
    paybackEnergy,
    paybackCounterKey,
    averagePrice,
    validPeriods,
    kwhFactor,
    counterFactor,
    parseDay,
    PAYBACK_REQUIRED,
    evccPayback,
    evccValueIds,
    paybackSeries,
    paybackCounters,
} = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const eq = (name, got, want) =>
    results.push({
        name,
        ok: JSON.stringify(got) === JSON.stringify(want),
        detail: `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    });
const near = (name, got, want, tol = 0.01) =>
    results.push({
        name,
        ok: typeof got === 'number' && Math.abs(got - want) <= tol,
        detail: `got ${got}, want ${want}`,
    });
const codes = (r) => r.warnings.map((w) => w.code);

// ── Units and dates ───────────────────────────────────────────────────────
eq('kwhFactor Wh', kwhFactor('Wh'), 0.001);
eq('kwhFactor kWh with space/case', kwhFactor(' kwh '), 1);
eq('kwhFactor MWh', kwhFactor('MWh'), 1000);
eq('kwhFactor unknown', kwhFactor('W'), null);
eq('counterFactor own setting wins', counterFactor({ unit: 'Wh' }, 'kWh'), { factor: 0.001, known: true });
eq('counterFactor auto from common.unit', counterFactor({ unit: 'auto' }, 'Wh'), { factor: 0.001, known: true });
eq('counterFactor no unit → kWh, unknown', counterFactor({}, undefined), { factor: 1, known: false });
eq('parseDay valid', parseDay('2020-03-01'), new Date(2020, 2, 1).getTime());
eq('parseDay impossible day', parseDay('2026-02-30'), null);
eq('parseDay empty', parseDay(''), null);

// ── Nothing entered: everything required is listed, no numbers ────────────
const blank = computePayback({ options: {}, readings: {} });
eq('blank: all required missing', blank.missing, PAYBACK_REQUIRED);
eq('blank: not ready', blank.ready, false);
eq('blank: no savings', blank.savings, null);

// ── A system like the user's: two inverters (WR1 replaced), grid export ───
const now = new Date(2026, 11, 17).getTime();
const base = {
    startDate: '2015-05-01',
    costs: [
        { id: 'c1', label: 'PV-Anlage', date: '2015-04-20', amount: 18000 },
        { id: 'c2', label: 'Ersatz-WR1', date: '2023-06-01', amount: 2000 },
    ],
    producers: [
        { id: 'wr1', datapoint: 'sehybrid.0.inverter.acEnergyWh', label: 'WR1' },
        { id: 'wr2', datapoint: 'sehybrid.1.inverter.acEnergyWh', label: 'WR2' },
    ],
    exportCounter: { id: 'exp', datapoint: 'sehybrid.0.meter.1.mExportedWh', label: 'Einspeisung' },
    price: 0.3,
    feedIn: 0.12,
};
const readings = { wr1: 7488.573, wr2: 35326.4, exp: 30614.367 };
const r = computePayback({ options: base, readings, now });
eq('full: nothing missing', r.missing, []);
eq('full: ready', r.ready, true);
near('full: produced = WR1 + WR2', r.producedKwh, 42814.973);
near('full: self = produced − export', r.selfKwh, 12200.606);
near('full: self value', r.selfValue, 12200.606 * 0.3);
near('full: export value', r.exportValue, 30614.367 * 0.12);
near('full: savings', r.savings, 12200.606 * 0.3 + 30614.367 * 0.12);
eq('full: invested = both items', r.invested, 20000);
near('full: progress', r.progress, (12200.606 * 0.3 + 30614.367 * 0.12) / 20000, 1e-6);
eq('full: not paid back', r.paidBack, false);
const years = (now - new Date(2015, 4, 1).getTime()) / 86_400_000 / 365.25;
near('full: per year = average since start', r.perYear, r.savings / years);
near(
    'full: forecast reaches the investment',
    r.savings + ((r.paybackDate - now) / 86_400_000 / 365.25) * r.perYear,
    20000,
    1,
);
eq('full: no warnings', codes(r), []);

// The old WR1's yield entered as a correction raises production and savings.
const corrected = computePayback({ options: { ...base, productionCorrection: 9000 }, readings, now });
near('correction: added to production', corrected.producedKwh, 42814.973 + 9000);
near('correction: added to self consumption', corrected.selfKwh, 12200.606 + 9000);

// The system's own draw (#1093: inverter standby): valued at the price, off the savings.
{
    const su = { ...base, systemUseCounter: { id: 'use', datapoint: 'x.0.standby', startReading: 100 } };
    const ru = computePayback({ options: su, readings: { ...readings, use: 1100 }, now });
    near('systemUse: kWh since the start', ru.systemUseKwh, 1000);
    near('systemUse: cost at the price', ru.systemUseCost, 300);
    near('systemUse: off the savings', ru.savings, r.savings - 300);
    near('systemUse: self consumption untouched', ru.selfKwh, r.selfKwh);
    near('systemUse: per year lower', ru.perYear, r.perYear - (1000 * 0.3) / years);
    eq('systemUse: date later', ru.paybackDate > r.paybackDate, true);
    eq(
        'systemUse: counter is read',
        paybackCounters(su).some((c) => c.id === 'use'),
        true,
    );
    eq('systemUse: no value = not ready', computePayback({ options: su, readings, now }).ready, false);
    const corr = computePayback({ options: { ...base, systemUseCorrection: 500 }, readings, now });
    near('systemUse: correction alone counts', corr.systemUseCost, 150);
    eq('systemUse: none = null', r.systemUseCost, null);
    eq('systemUse: key changes with the counter', paybackCounterKey(su) !== paybackCounterKey(base), true);
    // Tracking: the recorded part at its own prices, the rest at today's.
    const tracked = {
        since: now - 86_400_000,
        selfKwh0: r.selfKwh,
        exportKwh0: r.exportedKwh,
        selfKwh: 0,
        exportKwh: 0,
        selfValue: 0,
        exportValue: 0,
        useKwh0: 990,
        useKwh: 10,
        useValue: 5,
    };
    const rt = computePayback({
        options: { ...su, track: true },
        readings: { ...readings, use: 1100 },
        tracked,
        now,
    });
    near('systemUse tracked: before at the average, recorded as recorded', rt.systemUseCost, 990 * 0.3 + 5);
}

// Readings at the start are subtracted.
const startReading = computePayback({
    options: { ...base, exportCounter: { ...base.exportCounter, startReading: 614.367 } },
    readings,
    now,
});
near('startReading: subtracted from export', startReading.exportedKwh, 30000);

// ── Paid back already: date in the past, progress over 1 ──────────────────
const cheap = computePayback({ options: { ...base, costs: [{ id: 'c', amount: 5000 }] }, readings, now });
eq('cheap: paid back', cheap.paidBack, true);
eq('cheap: remaining 0', cheap.remaining, 0);
eq('cheap: payback date not in the future', cheap.paybackDate <= now, true);
eq('cheap: payback date after start', cheap.paybackDate > new Date(2015, 4, 1).getTime(), true);

// ── Plausibility hints ────────────────────────────────────────────────────
const wr1Only = computePayback({ options: { ...base, producers: [base.producers[0]] }, readings, now });
eq('production below export → selfNegative', codes(wr1Only).includes('selfNegative'), true);
eq('selfNegative books no negative value', wr1Only.selfValue, 0);
const low = computePayback({ options: base, readings: { ...readings, exp: 42000 }, now });
eq('under 5 % at home → selfLow', codes(low).includes('selfLow'), true);
const cent = computePayback({ options: { ...base, price: 30, feedIn: 8 }, readings, now });
eq('price in cent → priceCent twice', cent.warnings.filter((w) => w.code === 'priceCent').length, 2);
const swapped = computePayback({ options: { ...base, price: 0.08, feedIn: 0.3 }, readings, now });
eq('feed-in above price → feedInAbovePrice', codes(swapped).includes('feedInAbovePrice'), true);
const unknownUnit = computePayback({ options: base, readings, unknownUnits: ['wr2'], now });
eq('unknown unit named', unknownUnit.warnings.find((w) => w.code === 'unitUnknown')?.labels, ['WR2']);
const noValue = computePayback({ options: base, readings: { ...readings, wr2: null }, now });
eq('missing reading → not ready', noValue.ready, false);
eq('missing reading named', noValue.warnings.find((w) => w.code === 'noValue')?.labels, ['WR2']);
eq('missing reading: the investment is still known', noValue.invested, r.invested);
eq('nothing entered: no investment', blank.invested, null);
const young = computePayback({ options: { ...base, startDate: '2026-06-01' }, readings, now });
eq('under a year → uncertain', codes(young).includes('uncertain'), true);
const future = computePayback({ options: { ...base, startDate: '2027-06-01' }, readings, now });
eq(
    'start in the future → startFuture, not ready',
    [codes(future).includes('startFuture'), future.ready],
    [true, false],
);
const never = computePayback({
    options: { ...base, costs: [{ id: 'c', amount: 900000 }], yearlyCosts: 1000 },
    readings,
    now,
});
eq('running costs above benefit → never, no date', [codes(never).includes('never'), never.paybackDate], [true, null]);
const running = computePayback({ options: { ...base, yearlyCosts: 100 }, readings, now });
near('running costs subtracted', running.savings, r.savings - 100 * years, 0.05);

// ── Inputs: zero feed-in is valid, prices from datapoints ─────────────────
eq('feed-in 0 is an answer', paybackMissing({ ...base, feedIn: 0 }), []);
eq('price 0 is missing', paybackMissing({ ...base, price: 0 }), ['price']);
eq('price datapoint without value → missing', paybackMissing({ ...base, priceDp: 'evcc.0.status.tariffGrid' }, null), [
    'price',
]);
const fromDp = computePayback({
    options: { ...base, priceDp: 'evcc.0.status.tariffGrid', feedInDp: 'evcc.0.status.tariffFeedIn' },
    readings,
    priceFromDp: 0.334,
    feedInFromDp: 0.1,
    now,
});
eq('prices from datapoints', [fromDp.price, fromDp.feedIn], [0.334, 0.1]);

// ── Self-consumption counter instead of production ────────────────────────
const selfOnly = computePayback({
    options: { ...base, producers: [], selfCounter: { id: 'self', datapoint: 'x.0.self' } },
    readings: { exp: 30000, self: 12000 },
    now,
});
eq('self counter replaces production', selfOnly.missing, []);
near('self counter: production = self + export', selfOnly.producedKwh, 42000);

// ── Feed-in modes (#1093 feedback): no tariff, no feed-in at all ─────────
eq('mode none: tariff not required', paybackRequired({ feedInMode: 'none' }), [
    'startDate',
    'costs',
    'production',
    'export',
    'price',
]);
eq('mode zero: neither export nor tariff', paybackRequired({ feedInMode: 'zero' }), [
    'startDate',
    'costs',
    'production',
    'price',
]);
const { feedIn: _f, ...noTariff } = base;
eq('mode none: no feed-in → nothing missing', paybackMissing({ ...noTariff, feedInMode: 'none' }), []);
const none = computePayback({ options: { ...base, feedInMode: 'none' }, readings, now });
eq('mode none: export earns nothing', [none.exportValue, none.feedIn], [0, 0]);
near('mode none: self as before', none.selfValue, 12200.606 * 0.3);
eq(
    'mode none: no feedInAbovePrice',
    codes(computePayback({ options: { ...base, feedInMode: 'none', feedIn: 0.5 }, readings, now })).includes(
        'feedInAbovePrice',
    ),
    false,
);
const { exportCounter: _e, ...noExport } = noTariff;
const zero = computePayback({ options: { ...noExport, feedInMode: 'zero' }, readings, now });
eq('mode zero: ready without export counter', [zero.missing, zero.ready], [[], true]);
near('mode zero: all production used', zero.selfKwh, 42814.973);
eq(
    'mode zero: export counter not read',
    computePayback({ options: { ...base, feedInMode: 'zero' }, readings: { wr1: 1, wr2: 1 }, now }).ready,
    true,
);

// ── CO₂ ──────────────────────────────────────────────────────────────────
near(
    'co2: production × factor',
    computePayback({ options: { ...base, co2Factor: 0.38 }, readings, now }).co2Kg,
    42814.973 * 0.38,
);
eq('co2: none without factor', r.co2Kg, null);

// ── Earlier prices ────────────────────────────────────────────────────────
const d = (s) => parseDay(s);
const per = validPeriods({
    pricePeriods: [
        { id: 'b', until: '2020-12-31', price: 0.3 },
        { id: 'a', until: '2010-12-31', price: 0.2 },
        { id: 'x', until: 'nope', price: 1 },
    ],
});
eq(
    'validPeriods: sorted, invalid dropped',
    per.map((p) => p.id),
    ['a', 'b'],
);
// Half the time at 0.2, half at 0.4 → 0.3.
near(
    'averagePrice: halves',
    averagePrice(
        validPeriods({ pricePeriods: [{ id: 'p', until: '2020-01-01', price: 0.2 }] }),
        'price',
        0.4,
        d('2019-01-01') + 86_400_000 * 1,
        d('2020-01-02') + 365 * 86_400_000,
    ),
    0.3,
    0.001,
);
eq(
    'averagePrice: no current, past covered only',
    averagePrice(per, 'price', null, d('2021-01-02'), d('2022-01-01')),
    null,
);
eq(
    'averagePrice: feed-in falls back to current',
    averagePrice(per, 'feedIn', 0.12, d('2015-01-01'), d('2016-01-01')),
    0.12,
);
const withPeriods = computePayback({
    options: { ...base, pricePeriods: [{ id: 'p', until: '2020-12-31', price: 0.25, feedIn: 0.12 }] },
    readings,
    now,
});
const avg = (0.25 * (d('2021-01-01') - d('2015-05-01')) + 0.3 * (now - d('2021-01-01'))) / (now - d('2015-05-01'));
near('periods: day-weighted average price', withPeriods.avgPrice, avg, 1e-6);
near('periods: self valued with it', withPeriods.selfValue, 12200.606 * avg, 0.01);
eq('periods: marked as estimate', codes(withPeriods), ['periodsByDays']);
near("periods: forecast at today's price", withPeriods.perYear, r.perYear, 0.01);
eq(
    'periods: invalid one named',
    codes(computePayback({ options: { ...base, pricePeriods: [{ id: 'p', price: 0.2 }] }, readings, now })),
    ['periodInvalid'],
);

// ── Tracking: what the adapter recorded ───────────────────────────────────
const e = paybackEnergy(base, readings);
near('paybackEnergy: self', e.self, 12200.606);
const since = d('2026-01-01');
const tracked = {
    since,
    selfKwh0: 11000,
    exportKwh0: 28000,
    selfKwh: 1000,
    exportKwh: 2000,
    selfValue: 400,
    exportValue: 150,
};
const tr = computePayback({ options: { ...base, track: true }, readings, tracked, now });
// Before: 11000 × 0.3; recorded 400; the rest (200.606 kWh) at 0.3.
near('tracked: self value = before + recorded + rest', tr.selfValue, 11000 * 0.3 + 400 + 200.606 * 0.3, 0.01);
near('tracked: export value', tr.exportValue, 28000 * 0.12 + 150 + 614.367 * 0.12, 0.01);
eq('tracked: flagged', tr.tracking, true);
near(
    'tracked: forecast at recorded average',
    tr.perYear,
    ((12200.606 * 0.4 + 30614.367 * 0.075) / ((now - d('2015-05-01')) / 86_400_000)) * 365.25,
    0.5,
);
eq('tracked ignored without track', computePayback({ options: base, readings, tracked, now }).tracking, false);
eq(
    'tracked ignored before the start',
    computePayback({
        options: { ...base, track: true },
        readings,
        tracked: { ...tracked, since: d('2010-01-01') },
        now,
    }).tracking,
    false,
);
eq(
    'counter key: changes with a counter',
    paybackCounterKey(base) === paybackCounterKey({ ...base, producers: [base.producers[0]] }),
    false,
);
eq('counter key: not with the price', paybackCounterKey(base) === paybackCounterKey({ ...base, price: 0.5 }), true);

// ── evcc: what it knows goes in ───────────────────────────────────────────
const evIds = [
    'evcc.0.status.tariffGrid',
    'evcc.0.status.tariffFeedIn',
    'evcc.0.status.Grid.ReturnEnergy',
    'evcc.0.status.pvEnergy',
    'evcc.0.status.currency',
    'evcc.0.status.smartCostType',
    'evcc.0.status.Pv.0.title',
    'evcc.0.status.Pv.0.power',
];
eq('evcc value ids', evccValueIds('evcc.0', evIds), [
    'evcc.0.status.Pv.0.title',
    'evcc.0.status.pvEnergy',
    'evcc.0.status.currency',
    'evcc.0.status.smartCostType',
]);
const ev = evccPayback(
    'evcc.0',
    evIds,
    { 'evcc.0.status.pvEnergy': 0, 'evcc.0.status.currency': 'EUR', 'evcc.0.status.smartCostType': 'pricestatic' },
    {},
);
eq(
    'evcc: prices and export counter',
    [ev.patch.priceDp, ev.patch.feedInDp, ev.patch.exportCounter?.datapoint, ev.patch.exportCounter?.unit],
    ['evcc.0.status.tariffGrid', 'evcc.0.status.tariffFeedIn', 'evcc.0.status.Grid.ReturnEnergy', 'kWh'],
);
eq('evcc: pvEnergy 0 is no production counter', [ev.patch.producers, ev.productionMissing], [undefined, true]);
eq(
    'evcc: currency, no tracking for a static price',
    [ev.patch.currency, ev.patch.track, ev.dynamic],
    ['€', undefined, false],
);
const evPv = evccPayback(
    'evcc.1',
    ['evcc.1.status.tariffGrid', 'evcc.1.status.Pv.1.energy', 'evcc.1.status.Pv.0.Energy', 'evcc.1.status.Pv.0.title'],
    { 'evcc.1.status.Pv.0.title': 'Dach', 'evcc.1.status.smartCostType': 'pricedynamic' },
    { feedInMode: 'zero' },
);
eq(
    'evcc: PV meters with energy become producers',
    evPv.patch.producers?.map((c) => c.label),
    ['Dach', 'PV 2'],
);
eq('evcc: no export counter with no feed-in', evPv.patch.exportCounter, undefined);
eq('evcc: dynamic tariff switches recording on', [evPv.dynamic, evPv.patch.track], [true, true]);
const evKeep = evccPayback('evcc.0', evIds, {}, { producers: [{ id: 'wr', datapoint: 'x.0.total' }], currency: 'CHF' });
eq(
    'evcc: existing producers and currency stay',
    [evKeep.patch.producers, evKeep.patch.currency, evKeep.productionMissing],
    [undefined, undefined, false],
);

// ── History chart: the savings over time ─────────────────────────────────
{
    const D = 86_400_000;
    const so = {
        startDate: '2020-01-01',
        costs: [{ id: 'a', amount: 10000 }],
        producers: [{ id: 'pv', datapoint: 'pv.total' }],
        exportCounter: { id: 'ex', datapoint: 'grid.export' },
        price: 0.3,
        feedIn: 0.1,
    };
    const sNow = new Date(2024, 0, 1).getTime();
    const sRead = { pv: 40000, ex: 20000 };
    const sr = computePayback({ options: so, readings: sRead, now: sNow });
    const flat = paybackSeries(so, sr, sRead, {}, sNow);
    eq('series: starts at 0 on the start day', flat.actual[0], [parseDay('2020-01-01'), 0]);
    near('series: ends at the widget number', flat.actual.at(-1)[1], sr.savings);
    eq('series: one point a month (48 + now)', flat.actual.length, 49);
    near(
        'series: no history = straight line (half time, half value)',
        flat.actual[24][1],
        sr.savings * ((flat.actual[24][0] - flat.actual[0][0]) / (sNow - flat.actual[0][0])),
        1,
    );
    eq('series: no history named', flat.fromHistory, []);
    eq(
        'series: forecast runs from now to the payback day',
        [flat.forecast[0][0], flat.forecast[1][0], flat.forecast[1][1]],
        [sNow, sr.paybackDate, 10000],
    );
    eq('series: break-even = payback day', flat.breakEven, sr.paybackDate);
    // All energy in the first year (history): the curve reaches its end value after a year.
    const y1 = new Date(2021, 0, 1).getTime();
    const hist = {
        pv: [
            [y1, 40000],
            [sNow - D, 40000],
        ],
        ex: [
            [y1, 20000],
            [sNow - D, 20000],
        ],
    };
    const early = paybackSeries(so, sr, sRead, hist, sNow);
    near('series: history places the value (all earned in year one)', early.actual[12][1], sr.savings, 1);
    eq('series: counters with history named', early.fromHistory, ['pv', 'ex']);
    // Earlier price: the same kWh before the change are worth more → the curve rises faster early.
    const so2 = { ...so, pricePeriods: [{ id: 'p', until: '2021-12-31', price: 0.6 }] };
    const sr2 = computePayback({ options: so2, readings: sRead, now: sNow });
    const priced = paybackSeries(so2, sr2, sRead, {}, sNow);
    near('series: earlier prices — end still the widget number', priced.actual.at(-1)[1], sr2.savings);
    eq('series: earlier prices weigh the early years more', priced.actual[24][1] > sr2.savings / 2 + 100, true);
    // Paid back already: break-even in the past, no forecast.
    const sr3 = computePayback({ options: { ...so, costs: [{ id: 'a', amount: 3000 }] }, readings: sRead, now: sNow });
    const paid = paybackSeries({ ...so, costs: [{ id: 'a', amount: 3000 }] }, sr3, sRead, {}, sNow);
    eq('series: paid back = no forecast', paid.forecast, []);
    eq('series: break-even inside the curve', paid.breakEven > parseDay('2020-01-01') && paid.breakEven < sNow, true);
    // Running costs pull the curve down.
    const so4 = { ...so, yearlyCosts: 100 };
    const sr4 = computePayback({ options: so4, readings: sRead, now: sNow });
    near(
        'series: running costs — end still the widget number',
        paybackSeries(so4, sr4, sRead, {}, sNow).actual.at(-1)[1],
        sr4.savings,
    );
    eq('series: not ready = null', paybackSeries(so, { ...sr, ready: false }, sRead, {}, sNow), null);
    // A counter reset in the history (inverter swap) books nothing negative.
    const reset = {
        pv: [
            [y1, 20000],
            [y1 + 30 * D, 0],
            [sNow - D, 20000],
        ],
    };
    // The system's own draw lowers the curve and its end is still the widget number.
    const so5 = { ...so, systemUseCounter: { id: 'use', datapoint: 'x.0.use' } };
    const sRead5 = { ...sRead, use: 2000 };
    const sr5 = computePayback({ options: so5, readings: sRead5, now: sNow });
    const s5 = paybackSeries(so5, sr5, sRead5, {}, sNow);
    near('series: system draw — end still the widget number', s5.actual.at(-1)[1], sr5.savings);
    eq('series: system draw lowers the end', sr5.savings < sr.savings, true);
    const rs = paybackSeries(so, sr, sRead, reset, sNow);
    eq(
        'series: a counter drop never makes the curve fall',
        rs.actual.every((p, i) => i === 0 || p[1] >= rs.actual[i - 1][1] - 0.01),
        true,
    );
}

const failed = results.filter((x) => !x.ok);
for (const x of results) console.log(`${x.ok ? 'ok  ' : 'FAIL'} ${x.name}${x.ok ? '' : ` — ${x.detail}`}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
