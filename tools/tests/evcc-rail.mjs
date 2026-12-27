// Layout `rail` of the energy-flow widget ("Fluss mit Verbrauchern").
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/evcc-rail.mjs
//
// Pins which nodes appear on which side, the running dots, the state-of-charge
// rings, that without an evcc instance no loadpoint shows up, that the loadpoint
// cards can be switched off, that the old `flow` layout is still the old SVG, and
// that the nodes never overlap — also with many consumers and in a narrow tile.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const OUT = 'tools/tests/out';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });

const PREFIX = 'demo.evcc';
const DPS = {
    pvPowerDatapoint: 'demo.flow.pv',
    homePowerDatapoint: 'demo.flow.home',
    gridPowerDatapoint: 'demo.flow.grid',
    batterySocDatapoint: 'demo.flow.soc',
    batteryPowerDatapoint: 'demo.flow.batt',
};

let n = 0;
async function show(v) {
    const values = {
        'demo.flow.pv': v.pv,
        'demo.flow.home': v.home,
        'demo.flow.grid': v.grid,
        'demo.flow.soc': v.soc,
        'demo.flow.batt': v.batt,
        [`${PREFIX}.loadpoint.1.status.chargePower`]: v.lp1 ?? 0,
        [`${PREFIX}.loadpoint.1.status.title`]: 'Carport',
        [`${PREFIX}.loadpoint.1.status.connected`]: true,
        [`${PREFIX}.loadpoint.1.status.vehicleSoc`]: 71,
        [`${PREFIX}.loadpoint.2.status.chargePower`]: v.lp2 ?? 0,
        [`${PREFIX}.loadpoint.2.status.title`]: 'Wärmepumpe',
        [`${PREFIX}.loadpoint.2.status.chargerFeatureHeating`]: true,
        'demo.flow.washer': 800,
        'demo.flow.dryer': 0,
        ...v.extra,
    };
    const id = `flow${++n}`;
    await page.evaluate(
        ([id, values, dps, prefix, count, opts, w, layout]) => {
            window.__auraShot.mockServerState(values);
            window.__auraShot.mock(values);
            window.__auraShot.showWidgets([
                {
                    id,
                    type: 'evcc',
                    title: 'Energie',
                    layout,
                    datapoint: '',
                    gridPos: { x: 0, y: 0, w, h: 14 },
                    options: {
                        evccPrefix: prefix,
                        loadpointCount: count,
                        showBattery: true,
                        powerUnit: 'auto',
                        ...dps,
                        ...opts,
                    },
                },
            ]);
        },
        [id, values, DPS, v.prefix ?? PREFIX, v.count ?? 1, v.opts ?? {}, v.w ?? 16, v.layout ?? 'rail'],
    );
    await page.waitForFunction((id) => !!document.querySelector(`.aura-widget-${id}`), id, { timeout: 10000 });
    await page.evaluate((values) => window.__auraShot.simulateReconnect(values), values);
    await page.waitForFunction(
        ([id, sel]) => !!document.querySelector(`.aura-widget-${id} ${sel}`),
        [id, v.layout === 'flow' ? 'svg' : '.aura-evcc-flow'],
        { timeout: 10000 },
    );
    await page.evaluate((values) => window.__auraShot.mock(values), values);
    await page.waitForTimeout(800);
    return id;
}

const read = (id) =>
    page.evaluate((id) => {
        const root = document.querySelector(`.aura-widget-${id}`);
        const nodes = [...root.querySelectorAll('.aura-evcc-flow-node')].map((e) => {
            const r = e.getBoundingClientRect();
            const c = e.querySelector('.aura-evcc-flow-node-circle').getBoundingClientRect();
            return {
                key: e.dataset.node,
                side: [...e.classList].find((c) => /^aura-evcc-flow-(top|bottom|left|right)$/.test(c))?.slice(15),
                label: e.querySelector('.aura-evcc-flow-label')?.textContent,
                value: e.querySelector('.aura-evcc-flow-value')?.textContent,
                lines: [...e.querySelectorAll('.aura-evcc-flow-line')].map((l) => l.textContent),
                ring: !!e.querySelector('.aura-evcc-flow-ring'),
                box: { l: r.left, t: r.top, r: r.right, b: r.bottom },
                circle: { l: c.left, t: c.top, r: c.right, b: c.bottom },
            };
        });
        const flow = root.querySelector('.aura-evcc-flow');
        const fr = flow.getBoundingClientRect();
        const house = root.querySelector('.aura-evcc-flow-house').getBoundingClientRect();
        return {
            nodes,
            k: Number(flow.dataset.flowK),
            flow: { l: fr.left, t: fr.top, r: fr.right, b: fr.bottom },
            house: { l: house.left, t: house.top, r: house.right, b: house.bottom },
            houseText: root.querySelector('.aura-evcc-flow-house').textContent,
            dots: root.querySelectorAll('.aura-evcc-flow circle animateMotion').length,
        };
    }, id);

const overlap = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
function noOverlap(name, r) {
    const boxes = [...r.nodes.map((x) => ({ k: x.key, ...x.box })), { k: 'house', ...r.house }];
    const hits = [];
    for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++)
            if (overlap(boxes[i], boxes[j])) hits.push(`${boxes[i].k}/${boxes[j].k}`);
    check(`${name}: no overlapping nodes`, hits.length === 0, hits.join(', '));
    const out = r.nodes.filter((x) => x.circle.l < r.flow.l - 1 || x.circle.r > r.flow.r + 1);
    check(`${name}: circles inside the diagram`, out.length === 0, out.map((x) => x.key).join(', '));
}

const shot = (id, name) => page.locator(`.aura-widget-${id}`).screenshot({ path: `${OUT}/evcc-rail-${name}.png` });
const sides = (r) => Object.fromEntries(r.nodes.map((x) => [x.key, x.side]));

// ── evcc noon: fixed sides, consumers, rings ────────────────────────────────
{
    const id = await show({
        pv: 6000,
        home: 1500,
        grid: -1500,
        batt: -1000,
        soc: 62,
        lp1: 2000,
        opts: {
            barConsumers: [
                { id: 'w', label: 'Waschmaschine', datapoint: 'demo.flow.washer' },
                { id: 'd', label: 'Trockner', datapoint: 'demo.flow.dryer' },
            ],
        },
    });
    const r = await read(id);
    eq('noon: sides', sides(r), {
        pv: 'top',
        grid: 'right',
        battery: 'left',
        lp1: 'bottom',
        'm:w': 'bottom',
        'm:d': 'bottom',
    });
    const node = (k) => r.nodes.find((x) => x.key === k);
    eq('noon: battery soc line + ring', [node('battery').lines, node('battery').ring], [['62 %'], true]);
    eq('noon: car soc + ring', [node('lp1').lines, node('lp1').ring], [['71 %'], true]);
    eq('noon: consumer', [node('m:w').label, node('m:w').value], ['Waschmaschine', '800 W']);
    eq('noon: idle consumer without lines', node('m:d').lines, []);
    check('noon: dots on the active lines', r.dots >= 10, `${r.dots}`);
    noOverlap('noon', r);
    await shot(id, 'noon');
}

// ── without evcc: no loadpoints, no cards ───────────────────────────────────
{
    const id = await show({
        prefix: '',
        pv: 2500,
        home: 0,
        grid: 300,
        batt: 500,
        soc: 80,
        opts: { homePowerDatapoint: '' },
    });
    const r = await read(id);
    eq(
        'no evcc: nodes',
        r.nodes.map((x) => x.key),
        ['pv', 'grid', 'battery'],
    );
    check('no evcc: house derived', /3\.3 kW/.test(r.houseText), r.houseText);
    await shot(id, 'no-evcc');
}

// ── loadpoint cards switched off ────────────────────────────────────────────
{
    const count = async (id) =>
        page.evaluate((id) => document.querySelector(`.aura-widget-${id} .aura-widget-row`).children.length, id);
    const on = await count(await show({ pv: 0, home: 500, grid: 500, batt: 0, soc: 50, lp1: 0 }));
    const off = await count(
        await show({ pv: 0, home: 500, grid: 500, batt: 0, soc: 50, lp1: 0, opts: { railLoadpointCards: false } }),
    );
    eq('cards: off removes one card', on - off, 1);
}

// ── many consumers, narrow tile ─────────────────────────────────────────────
const ks = {};
for (const [w, name] of [
    [16, 'wide'],
    [5, 'narrow'],
]) {
    const consumers = Array.from({ length: 7 }, (_, i) => ({
        id: `c${i}`,
        label: `Gerät mit langem Namen ${i + 1}`,
        datapoint: 'demo.flow.washer',
    }));
    const id = await show({
        pv: 4000,
        home: 2000,
        grid: 0,
        batt: 0,
        soc: 50,
        lp1: 0,
        w,
        opts: { barConsumers: consumers },
    });
    const r = await read(id);
    ks[name] = r.k;
    noOverlap(`many/${name}`, r);
    await shot(id, `many-${name}`);
}
check('many: a narrower tile shrinks the nodes further', ks.narrow < ks.wide && ks.wide <= 1, JSON.stringify(ks));

// ── few nodes in a normal tile: full size ───────────────────────────────────
{
    const id = await show({ pv: 1000, home: 1000, grid: 0, batt: 0, soc: 50, lp1: 0 });
    eq('few nodes: no shrinking', (await read(id)).k, 1);
}

// ── the old `flow` layout is untouched ──────────────────────────────────────
{
    const id = await show({ layout: 'flow', pv: 1000, home: 1000, grid: 0, batt: 0, soc: 50, lp1: 0 });
    const old = await page.evaluate(
        (id) => [
            !!document.querySelector(`.aura-widget-${id} svg[viewBox="0 0 220 170"]`),
            !!document.querySelector(`.aura-widget-${id} .aura-evcc-flow`),
        ],
        id,
    );
    eq('flow: still the old SVG, no rail diagram', old, [true, false]);
}

// ── socDecimals: every layout prints the charge levels with it (#1138) ───────
{
    const base = { pv: 1000, home: 1000, grid: 0, batt: 0, soc: 10.6, lp1: 0 };
    const vehicle = { [`${PREFIX}.loadpoint.1.status.vehicleSoc`]: 71.25 };
    const lines = async (opts) => {
        const r = await read(await show({ ...base, opts, extra: vehicle }));
        return ['battery', 'lp1'].map((k) => r.nodes.find((x) => x.key === k).lines[0]);
    };
    eq('socDecimals unset: whole percent', await lines({}), ['11 %', '71 %']);
    eq('socDecimals 1: battery and vehicle', await lines({ socDecimals: 1 }), ['10.6 %', '71.3 %']);
    for (const layout of ['default', 'flow', 'bar', 'battery', 'compact']) {
        const id = `soc-${layout}`;
        await page.evaluate(
            ([id, layout, dps, prefix]) =>
                window.__auraShot.showWidgets([
                    {
                        id,
                        type: 'evcc',
                        title: 'Energie',
                        layout,
                        datapoint: '',
                        gridPos: { x: 0, y: 0, w: 16, h: 14 },
                        options: { evccPrefix: prefix, loadpointCount: 1, socDecimals: 1, ...dps },
                    },
                ]),
            [id, layout, DPS, PREFIX],
        );
        await page.waitForFunction((id) => !!document.querySelector(`.aura-widget-${id}`), id, { timeout: 10000 });
        await page.evaluate((v) => window.__auraShot.simulateReconnect(v), { 'demo.flow.soc': 10.6 });
        await page.waitForTimeout(300);
        await page.evaluate((v) => window.__auraShot.mock(v), { 'demo.flow.soc': 10.6 });
        await page.waitForTimeout(500);
        const text = await page.evaluate((id) => document.querySelector(`.aura-widget-${id}`).textContent, id);
        check(`socDecimals 1: layout ${layout}`, text.includes('10.6%'), text);
        await shot(id, id);
    }
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
