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
    stdin: { contents: "export * from './src-vis/utils/payback.ts';", resolveDir: process.cwd(), loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const { computePayback, paybackMissing, kwhFactor, counterFactor, parseDay, PAYBACK_REQUIRED } = await import(
    pathToFileURL(bundle).href
);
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

const failed = results.filter((x) => !x.ok);
for (const x of results) console.log(`${x.ok ? 'ok  ' : 'FAIL'} ${x.name}${x.ok ? '' : ` — ${x.detail}`}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
