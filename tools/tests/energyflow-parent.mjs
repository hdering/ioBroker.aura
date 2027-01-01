// Energy-flow widget: nodes behind other nodes (`parent`).
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/energyflow-parent.mjs
//
// Pins the drawing on all four sides (further out, no overlap, line ends at the
// parent, everything inside the box at desktop and phone width), the values (house
// counts only what docks there, sum without a datapoint, rest), broken parent
// chains, and the settings (choose, grey out, delete the parent).
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const OUT = 'tools/tests/out';
fs.mkdirSync(OUT, { recursive: true });

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
    if (ok) passed++;
    else failed++;
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const browser = await chromium.launch();
const ctx = await browser.newContext({
    viewport: { width: 1300, height: 1000 },
    deviceScaleFactor: 2,
    ignoreHTTPSErrors: true,
});
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
await page.evaluate(() => window.__auraShot.unfoldSections());

const VALUES = {
    'd.inv': 5000,
    'd.east': 3100,
    'd.west': 2100,
    'd.grid': -800,
    'd.batt': -1200,
    'd.soc': 57,
    'd.kitchen': 1800,
    'd.oven': 1200,
    'd.dish': 300,
    'd.office': 250,
    'd.pc': 150,
    'd.today': 4.2,
};
const NODES = [
    { id: 'inv', role: 'source', label: 'Wechselrichter', powerDatapoint: 'd.inv' },
    { id: 'east', role: 'source', label: 'Ost', powerDatapoint: 'd.east', parent: 'inv' },
    { id: 'west', role: 'source', label: 'West', powerDatapoint: 'd.west', parent: 'inv' },
    { id: 'grid', role: 'grid', label: 'Netz', powerDatapoint: 'd.grid' },
    { id: 'batt', role: 'battery', label: 'Speicher', powerDatapoint: 'd.batt', socDatapoint: 'd.soc' },
    { id: 'kitchen', role: 'consumer', label: 'Küche', powerDatapoint: 'd.kitchen', showRest: true },
    { id: 'oven', role: 'consumer', label: 'Herd', icon: 'lucide:flame', powerDatapoint: 'd.oven', parent: 'kitchen' },
    { id: 'dish', role: 'consumer', label: 'Spüler', powerDatapoint: 'd.dish', parent: 'kitchen' },
    { id: 'office', role: 'consumer', label: 'Büro', powerDatapoint: 'd.office' },
];

let n = 0;
async function show(options, { edit = false, layout, w = 16, h = 18 } = {}) {
    const id = `ep${++n}`;
    await page.evaluate(
        ([id, values, options, edit, layout, w, h]) => {
            window.__auraShot.mockServerState(values);
            window.__auraShot.mock(values);
            window.__auraShot.showWidgets(
                [
                    {
                        id,
                        type: 'energyflow',
                        title: 'Energiefluss',
                        datapoint: '',
                        gridPos: { x: 0, y: 0, w, h },
                        options,
                        ...(layout ? { layout } : {}),
                    },
                ],
                edit ? { editMode: true } : undefined,
            );
            if (edit) window.__auraShot.setEditMode(true);
        },
        [id, VALUES, options, edit, layout, w, h],
    );
    await page.waitForFunction((id) => !!document.querySelector(`.aura-widget-${id}`), id, { timeout: 10000 });
    await page.evaluate((values) => window.__auraShot.simulateReconnect(values), VALUES);
    await page.evaluate((values) => window.__auraShot.mock(values), VALUES);
    await page.waitForTimeout(600);
    return id;
}

const read = (id) =>
    page.evaluate((id) => {
        const flow = document.querySelector(`.aura-widget-${id} .aura-evcc-flow`);
        const f = flow.getBoundingClientRect();
        const rel = (e) => {
            const b = e.getBoundingClientRect();
            return { l: b.left - f.left, t: b.top - f.top, r: b.right - f.left, b: b.bottom - f.top };
        };
        const nodes = {};
        for (const e of flow.querySelectorAll('.aura-evcc-flow-node')) {
            const c = rel(e.querySelector('.aura-evcc-flow-node-circle'));
            nodes[e.dataset.node] = {
                parent: e.dataset.parent ?? null,
                side: [...e.classList].find((x) => /^aura-evcc-flow-(top|bottom|left|right)$/.test(x))?.slice(15),
                value: e.querySelector('.aura-evcc-flow-value')?.textContent,
                lines: [...e.querySelectorAll('.aura-evcc-flow-line')].map((l) => l.textContent),
                box: rel(e),
                x: (c.l + c.r) / 2,
                y: (c.t + c.b) / 2,
                d: c.r - c.l,
            };
        }
        const house = flow.querySelector('.aura-evcc-flow-house');
        return {
            nodes,
            house: house.textContent,
            houseBox: rel(house),
            w: f.width,
            h: f.height,
            k: Number(flow.dataset.flowK),
            // Start and end of every line, in the order of the nodes.
            lines: [...flow.querySelectorAll(':scope > svg > path')].map((p) => {
                const a = p.getPointAtLength(0);
                const b = p.getPointAtLength(p.getTotalLength());
                return [a.x, a.y, b.x, b.y];
            }),
        };
    }, id);

const overlap = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1;
/** Everything inside the diagram, nothing on top of anything else. */
function clean(tag, r) {
    const boxes = [...Object.entries(r.nodes).map(([key, v]) => [key, v.box]), ['house', r.houseBox]];
    const out = boxes.filter(([, b]) => b.l < -1 || b.t < -1 || b.r > r.w + 1 || b.b > r.h + 1).map(([key]) => key);
    const hits = [];
    boxes.forEach(([a, x], i) => boxes.slice(i + 1).forEach(([b, y]) => overlap(x, y) && hits.push(`${a}/${b}`)));
    check(`${tag}: inside, no overlap (k ${r.k})`, !out.length && !hits.length, [...out, ...hits].join(' '));
}

// ── drawing: top and bottom, values ─────────────────────────────────────────
{
    const id = await show({ nodes: NODES, powerUnit: 'auto' });
    const r = await read(id);
    const { inv, east, west, kitchen, oven, dish, batt } = r.nodes;
    eq('parent on the node', [east.parent, inv.parent], ['inv', null]);
    check('top: strings above the inverter', east.y < inv.y - inv.d && west.y === east.y);
    check('bottom: appliances below the kitchen', oven.y > kitchen.y + kitchen.d && dish.y === oven.y);
    check('parent centred over its nodes', Math.abs((oven.x + dish.x) / 2 - kitchen.x) < 1);
    check('nodes behind are smaller', oven.d < kitchen.d * 0.95, `${oven.d} / ${kitchen.d}`);
    const line = r.lines[Object.keys(r.nodes).indexOf('oven')];
    check(
        'line runs from the appliance to its parent',
        Math.abs(line[0] - oven.x) < 1 &&
            Math.abs(line[2] - kitchen.x) < 1 &&
            Math.abs(line[3] - kitchen.box.b - 2) < 1,
        JSON.stringify(line),
    );
    check('battery still on the centre line', Math.abs(batt.y - (r.houseBox.t + r.houseBox.b) / 2) < 1);
    // 5000 − 800 − 1200: the strings are part of the inverter.
    check('house: strings not counted twice', /3\.0 kW/.test(r.house), r.house);
    eq('rest: 1800 − 1200 − 300', kitchen.lines, ['Rest 300 W']);
    eq('no rest without the option', inv.lines, []);
    clean('desktop', r);
    await page.locator(`.aura-widget-${id}`).screenshot({ path: `${OUT}/energyflow-parent.png` });
}

// ── left and right ──────────────────────────────────────────────────────────
const sideways = NODES.map((x) =>
    x.id === 'inv' ? { ...x, side: 'left' } : x.id === 'kitchen' ? { ...x, side: 'right' } : x,
);
{
    const id = await show({ nodes: sideways });
    const r = await read(id);
    const { inv, east, west, kitchen, oven, dish } = r.nodes;
    eq('side comes from the parent', [east.side, oven.side], ['left', 'right']);
    check('left: strings further out', east.x < inv.x - inv.d && Math.abs((east.y + west.y) / 2 - inv.y) < 1);
    check(
        'right: appliances further out',
        oven.x > kitchen.x + kitchen.d && Math.abs((oven.y + dish.y) / 2 - kitchen.y) < 1,
    );
    clean('sideways', r);
    await page.locator(`.aura-widget-${id}`).screenshot({ path: `${OUT}/energyflow-parent-sideways.png` });
}

// ── sums without a datapoint ────────────────────────────────────────────────
{
    const noDp = (ids) => (x) => (ids.includes(x.id) ? { ...x, powerDatapoint: '' } : x);
    const r = await read(await show({ nodes: NODES.map(noDp(['inv', 'kitchen'])), powerUnit: 'W' }));
    eq('sum: inverter and kitchen', [r.nodes.inv.value, r.nodes.kitchen.value], ['5200 W', '1500 W']);
    check('sum: counts for the house', /3200 W/.test(r.house), r.house);
    eq('sum: no rest without an own value', r.nodes.kitchen.lines, []);
    // Hybrid inverter: PV 1000 behind it, battery charging with 1200 → 200 W flow into it.
    const hybrid = await read(
        await show({
            powerUnit: 'W',
            nodes: [
                { id: 'i', role: 'source', label: 'Hybrid', powerDatapoint: '' },
                { id: 'p', role: 'source', label: 'PV', powerDatapoint: 'd.soc', parent: 'i' },
                { id: 'b', role: 'battery', label: 'Akku', powerDatapoint: 'd.batt', parent: 'i' },
                { id: 'x', role: 'consumer', label: 'leer', powerDatapoint: '' },
            ],
        }),
    );
    eq(
        'sum: signed, empty node without others behind it stays hidden',
        [hybrid.nodes.i.value, Object.keys(hybrid.nodes)],
        ['1143 W', ['i', 'p', 'b']],
    );
}

// ── chains, loops, unknown parents ──────────────────────────────────────────
{
    const c = (id, parent) => ({ id, role: 'consumer', label: id, powerDatapoint: 'd.pc', parent });
    const r = await read(
        await show({ nodes: [c('a'), c('b', 'a'), c('c', 'b'), c('l1', 'l2'), c('l2', 'l1'), c('u', 'gone')] }),
    );
    eq(
        'chain flattened, loop and unknown at the house',
        Object.fromEntries(Object.entries(r.nodes).map(([k, v]) => [k, v.parent])),
        {
            a: null,
            b: 'a',
            c: 'a',
            l1: null,
            l2: null,
            u: null,
        },
    );
    clean('chains', r);
}

// ── water, phone width ──────────────────────────────────────────────────────
{
    const id = await show({ nodes: NODES }, { layout: 'water' });
    const r = await read(id);
    clean('water', r);
    const fits = await page.evaluate(
        (id) =>
            [...document.querySelectorAll(`.aura-widget-${id} .aura-evcc-flow-node-circle`)].every((c) => {
                const v = c.querySelector('.aura-evcc-flow-value').getBoundingClientRect();
                return v.width <= c.getBoundingClientRect().width * 0.95;
            }),
        id,
    );
    check('water: values fit their circles', fits);
    await page.locator(`.aura-widget-${id}`).screenshot({ path: `${OUT}/energyflow-parent-water.png` });
    for (const [tag, nodes] of [
        ['narrow', NODES],
        ['narrow sideways', sideways],
    ]) {
        const nid = await show({ nodes }, { w: 5 });
        clean(tag, await read(nid));
        await page
            .locator(`.aura-widget-${nid}`)
            .screenshot({ path: `${OUT}/energyflow-parent-${tag.replace(' ', '-')}.png` });
    }
}

// ── settings ────────────────────────────────────────────────────────────────
{
    const id = await show({ nodes: NODES }, { edit: true });
    await page.locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    await page.locator('.aura-energyflow-open').waitFor({ timeout: 10000 });
    eq('summary names the parent', (await page.locator('.aura-energyflow-summary li').allInnerTexts()).slice(5, 7), [
        'Küche · Unten',
        'Herd · hinter Küche',
    ]);
    await page.locator('.aura-energyflow-open').click();
    const modal = page.locator('.aura-config-modal:has(.aura-energyflow-nodes)');
    const row = (key) => modal.locator(`.aura-energyflow-node[data-node="${key}"]`);
    const stored = () => page.evaluate((id) => window.__auraShot.widgetOptions(id).nodes, id);
    const get = async (key) => (await stored()).find((x) => x.id === key);
    eq(
        'list: indented below the parent',
        await modal.locator('.aura-energyflow-children .aura-energyflow-node').count(),
        4,
    );

    await row('office').locator('.aura-energyflow-node-toggle').click();
    const parent = row('office').locator('.aura-energyflow-node-parent');
    eq('choices: house and the nodes docked there', await parent.locator('option').allInnerTexts(), [
        'Haus',
        'Wechselrichter',
        'Netz',
        'Speicher',
        'Küche',
    ]);
    check('rest greyed without nodes behind', await row('office').locator('.aura-energyflow-node-rest').isDisabled());
    await parent.selectOption('kitchen');
    await page.waitForTimeout(350);
    eq('chosen parent stored', (await get('office')).parent, 'kitchen');
    check('side greyed with a parent', await row('office').locator('.aura-energyflow-node-side').isDisabled());
    await modal.screenshot({ path: `${OUT}/energyflow-parent-settings.png` });
    await row('office').locator('.aura-energyflow-node-up').click();
    await page.waitForTimeout(350);
    eq('order among the nodes behind', (await stored()).map((x) => x.id).slice(5), [
        'kitchen',
        'oven',
        'office',
        'dish',
    ]);

    await row('kitchen').locator('.aura-energyflow-node-toggle').click();
    check(
        'parent greyed while others hang behind',
        await row('kitchen').locator('.aura-energyflow-node-parent').isDisabled(),
    );
    check('rest available', await row('kitchen').locator('.aura-energyflow-node-rest').isEnabled());
    await row('kitchen').locator('.aura-energyflow-node-remove').click();
    await page.waitForTimeout(350);
    eq(
        'deleting the parent: the rest docks at the house',
        [(await stored()).length, (await get('oven')).parent ?? null],
        [8, null],
    );
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
