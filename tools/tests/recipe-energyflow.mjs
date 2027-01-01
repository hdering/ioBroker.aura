// Page assistant (#1089): the „Energiefluss“ page — energy bar, current data, the day's
// balance, energy flow, power curve and the car card — built from the found states, once
// with evcc and once from a Shelly 3EM style script without evcc.
//
//   node tools/tests/recipe-energyflow.mjs
//
// No dev server needed.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-recipe-energyflow-${process.pid}.mjs`);
await build({
    stdin: {
        contents: [
            "export * from './src-vis/utils/dashboardRecipes.ts';",
            "export { buildRecipePage } from './src-vis/utils/recipeWidgets.ts';",
            "export { RECIPE_FORMAT } from './src-vis/utils/recipeSource.ts';",
            "export { default as recipes } from './src-vis/data/dashboardRecipes.json';",
        ].join('\n'),
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
});
const R = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

let failed = 0;
function eq(name, actual, expected) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a === e) console.log(`  ok   ${name}`);
    else {
        failed++;
        console.log(`  FAIL ${name}\n       got      ${a}\n       expected ${e}`);
    }
}

const state = (name, unit, extra = {}) => ({
    type: 'state',
    common: { name, type: 'number', role: 'value', ...(unit ? { unit } : {}), ...extra },
});
const logged = { custom: { 'history.0': { enabled: true } } };
const instance = (name) => ({ [`system.adapter.${name}`]: { type: 'instance', common: { enabled: true } } });

const recipe = R.recipes.find((r) => r.id === 'energyflow');
eq('recipe is there, checks clean', [!!recipe, R.checkRecipe(recipe)], [true, []]);
eq('format within this build', recipe.format <= R.RECIPE_FORMAT, true);

const grid = { cols: 90, rows: 40, rowHeight: 20, gap: 8 };
const byType = (page, type) => page.widgets.filter((w) => w.type === type);

// ── with evcc: two loadpoints, the second a heater ──────────────────────────
const evcc = {
    ...instance('evcc.0'),
    'evcc.0.status.pvPower': state('pvPower', 'W', logged),
    'evcc.0.status.homePower': state('homePower', 'W', logged),
    'evcc.0.status.Grid.Power': state('Grid power', '', logged),
    'evcc.0.status.Battery.Power': state('Battery power', 'W', logged),
    'evcc.0.status.Battery.Soc': state('Battery soc', '%'),
    'evcc.0.status.Grid.Energy': state('Grid energy', 'kWh', logged),
    'evcc.0.status.Grid.ReturnEnergy': state('Grid returnEnergy', 'kWh', logged),
    'evcc.0.status.pvEnergy': state('pvEnergy', 'kWh', logged),
    'evcc.0.loadpoint.1.status.chargePower': state('chargePower', 'W'),
    'evcc.0.loadpoint.1.status.vehicleSoc': state('vehicleSoc', '%'),
    'evcc.0.loadpoint.1.status.vehicleTitle': { type: 'state', common: { name: 'vehicleTitle', type: 'string' } },
    'evcc.0.loadpoint.1.status.vehicleRange': state('vehicleRange', 'km'),
    'evcc.0.loadpoint.1.status.smartCostActive': {
        type: 'state',
        common: { name: 'smartCostActive', type: 'boolean' },
    },
    'evcc.0.loadpoint.2.status.chargePower': state('chargePower', 'W'),
    'evcc.0.loadpoint.2.status.vehicleSoc': state('vehicleSoc', '%'),
};
const ctx = R.buildRecipeContext(evcc, { devices: [] });
const res = R.resolveRecipe(recipe, ctx);
const page = R.buildRecipePage(recipe, res, ctx, grid);
eq(
    'evcc: widgets of the page',
    page.widgets.map((w) => w.type),
    ['evcc', 'energiebilanz', 'energiebilanz', 'echart', 'energyflow', 'evcc', 'list'],
);
eq('evcc: nothing skipped', page.skipped, []);

const [bar, car] = byType(page, 'evcc');
eq(
    'bar: evcc layout bar on the found states',
    [bar.layout, bar.options.evccPrefix, bar.options.gridPowerDatapoint, bar.options.batterySocDatapoint],
    ['bar', 'evcc.0', 'evcc.0.status.Grid.Power', 'evcc.0.status.Battery.Soc'],
);

const flow = byType(page, 'energyflow')[0];
eq(
    'flow: nodes',
    flow.options.nodes.map((n) => [n.id, n.role, n.powerDatapoint, n.socDatapoint ?? null]),
    [
        ['pv', 'source', 'evcc.0.status.pvPower', null],
        ['battery', 'battery', 'evcc.0.status.Battery.Power', 'evcc.0.status.Battery.Soc'],
        ['grid', 'grid', 'evcc.0.status.Grid.Power', null],
        ['lp1', 'consumer', 'evcc.0.loadpoint.1.status.chargePower', 'evcc.0.loadpoint.1.status.vehicleSoc'],
        // a heater has a vehicleSoc state too: only the car's loadpoint gets the ring
        ['lp2', 'consumer', 'evcc.0.loadpoint.2.status.chargePower', null],
    ],
);
eq('flow: house from its own state', flow.options.homePowerDatapoint, 'evcc.0.status.homePower');
eq('flow: diagram in the middle of the tile', flow.options.diagramVAlign, 'center');

const [live, balance] = byType(page, 'energiebilanz');
eq('live: titles', [live.title, balance.title], ['Aktuelle Daten', 'Energiebilanz']);
eq(
    'live: production split by sign',
    live.options.bars[0].entries.map((e) => [e.datapointId, e.signPart]),
    [
        ['evcc.0.status.Grid.Power', 'negative'],
        ['evcc.0.status.Battery.Power', 'negative'],
    ],
);
eq('live: consumption total is the house', live.options.bars[1].totalDatapoint, 'evcc.0.status.homePower');
eq(
    'balance: today from the counters',
    balance.options.bars.flatMap((b) => b.entries.map((e) => [e.datapointId, e.aggregate])),
    [
        ['evcc.0.status.pvEnergy', 'consumption'],
        ['evcc.0.status.Grid.Energy', 'consumption'],
        ['evcc.0.status.Grid.ReturnEnergy', 'consumption'],
    ],
);
eq(
    'curve: a series per source',
    byType(page, 'echart')[0].options.echartSeries.map((s) => s.datapointId),
    ['evcc.0.status.pvPower', 'evcc.0.status.homePower', 'evcc.0.status.Grid.Power', 'evcc.0.status.Battery.Power'],
);

const cells = car.options.customGrid.cells;
eq(
    'car: custom evcc on the car loadpoint',
    [car.layout, car.options.evccPrefix, car.options.visibleLoadpoints],
    ['custom', 'evcc.0', [0]],
);
eq(
    'car: picture, name, charge, range, loadpoint',
    cells.map((c) => c.type),
    ['image', 'dp', 'empty', 'progress', 'empty', 'dp', 'component', 'empty'],
);
eq('car: picture drawn in, nothing fetched', cells[0].imageUrl.startsWith('data:image/svg+xml,'), true);
eq('car: red below 20 %', cells[3].conditions[0].clauses[0], { datapoint: '', operator: '<', value: '20' });

// Every widget sits inside the page and none overlaps another.
const overlap = page.widgets.some((a, i) =>
    page.widgets.some(
        (b, j) =>
            i < j &&
            a.gridPos.x < b.gridPos.x + b.gridPos.w &&
            b.gridPos.x < a.gridPos.x + a.gridPos.w &&
            a.gridPos.y < b.gridPos.y + b.gridPos.h &&
            b.gridPos.y < a.gridPos.y + a.gridPos.h,
    ),
);
eq(
    'layout: no overlap, inside the width',
    [overlap, page.widgets.every((w) => w.gridPos.x + w.gridPos.w <= grid.cols)],
    [false, true],
);

// Two columns as on the hand-built tab: bar, current data + balance side by side, curve on
// the left; flow, car + status box side by side on the right.
const flowW = byType(page, 'energyflow')[0];
const curve = byType(page, 'echart')[0];
const box = byType(page, 'list')[0];
eq('layout: bar only over the left column', bar.gridPos.x + bar.gridPos.w, flowW.gridPos.x);
eq(
    'layout: current data and balance share the row under the bar',
    [
        live.gridPos.y === balance.gridPos.y,
        live.gridPos.y === bar.gridPos.y + bar.gridPos.h,
        live.gridPos.x + live.gridPos.w === balance.gridPos.x,
        balance.gridPos.x + balance.gridPos.w === bar.gridPos.x + bar.gridPos.w,
    ],
    [true, true, true, true],
);
eq(
    'layout: curve under them, flow at the top right',
    [curve.gridPos.y === live.gridPos.y + live.gridPos.h, flowW.gridPos.y === bar.gridPos.y],
    [true, true],
);
eq(
    'layout: car and status box side by side under the flow',
    [
        car.gridPos.y === flowW.gridPos.y + flowW.gridPos.h,
        box.gridPos.y === car.gridPos.y,
        car.gridPos.x + car.gridPos.w === box.gridPos.x,
        box.gridPos.x + box.gridPos.w === grid.cols,
    ],
    [true, true, true, true],
);
eq('layout: both columns end on the same row', curve.gridPos.y + curve.gridPos.h, box.gridPos.y + box.gridPos.h);

eq(
    'status: boxes for optimisation and battery',
    [box.options.rowStyle, box.options.entries.map((e) => e.id)],
    ['boxed', ['evcc.0.loadpoint.1.status.smartCostActive', 'evcc.0.status.Battery.Soc']],
);

// ── switching a source off takes it out of every widget ─────────────────────
const noBattery = R.buildRecipePage(recipe, res, ctx, { ...grid }, { off: new Set(['bar-battery']) });
eq(
    'off: battery gone from the flow',
    byType(noBattery, 'energyflow')[0].options.nodes.map((n) => n.id),
    ['pv', 'grid', 'lp1', 'lp2'],
);
eq('off: and from the curve', byType(noBattery, 'echart')[0].options.echartSeries.length, 3);

// ── without evcc: a script with Shelly 3EM grid power and inverter power ────
const shelly = {
    ...instance('javascript.0'),
    '0_userdata.0.Energie.PV_Leistung': state('PV Leistung', 'W', logged),
    '0_userdata.0.Energie.Netz_Leistung': state('Netz Leistung', 'W', logged),
    '0_userdata.0.Energie.Hausverbrauch': state('Hausverbrauch', 'W', logged),
};
const sctx = R.buildRecipeContext(shelly, { devices: [] });
const spage = R.buildRecipePage(recipe, R.resolveRecipe(recipe, sctx), sctx, grid);
eq(
    'no evcc: bar, current data, flow, curve — no car',
    spage.widgets.map((w) => w.type),
    ['evcc', 'energiebilanz', 'echart', 'energyflow'],
);
const sbar = byType(spage, 'evcc')[0];
eq(
    'no evcc: bar without an instance, loadpoints off',
    [sbar.options.evccPrefix ?? null, sbar.options.showLoadpoints],
    [null, false],
);
eq(
    'no evcc: flow nodes',
    byType(spage, 'energyflow')[0].options.nodes.map((n) => n.id),
    ['pv', 'grid'],
);

if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
}
console.log('\nall passed');
