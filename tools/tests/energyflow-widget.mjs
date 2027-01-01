// The energy-flow widget (type `energyflow`): generic nodes around the house.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/energyflow-widget.mjs
//
// Pins the drawing (sides by role and by choice, list order on a side, flow
// direction, derived house, SoC ring, daily values in Wh and kWh, empty state)
// and the settings (node popup: add, role, side, order; taking nodes over from
// an evcc instance incl. its loadpoints, twice without duplicates).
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
const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
await page.evaluate(() => window.__auraShot.unfoldSections());

const VALUES = {
    'd.pv': 5200,
    'd.grid': -800,
    'd.batt': -1200,
    'd.soc': 57,
    'd.wb': 2000,
    'd.carSoc': 64,
    'd.wash': 400,
    'd.pvToday': 12400,
    'd.importToday': 3.2,
    'd.exportToday': 7.75,
    'evcc.0.loadpoint.1.status.title': 'Carport',
    'evcc.0.loadpoint.2.status.title': 'Wärmepumpe',
    'evcc.0.loadpoint.2.status.chargerFeatureHeating': true,
};
const NODES = [
    { id: 'pv', role: 'source', label: 'Dach', powerDatapoint: 'd.pv', energyDatapoint: 'd.pvToday' },
    {
        id: 'grid',
        role: 'grid',
        label: 'Netz',
        powerDatapoint: 'd.grid',
        energyDatapoint: 'd.importToday',
        energy2Datapoint: 'd.exportToday',
    },
    { id: 'batt', role: 'battery', label: 'Speicher', powerDatapoint: 'd.batt', socDatapoint: 'd.soc' },
    { id: 'wash', role: 'consumer', label: 'Waschmaschine', powerDatapoint: 'd.wash', side: 'right' },
    {
        id: 'wb',
        role: 'consumer',
        label: 'Wallbox',
        powerDatapoint: 'd.wb',
        socDatapoint: 'd.carSoc',
        icon: 'lucide:car',
    },
];

let n = 0;
async function show(options, { edit = false, objectView = null, layout = undefined, objects = {} } = {}) {
    const id = `ef${++n}`;
    await page.keyboard.press('Escape');
    await page.evaluate(
        ([id, values, options, edit, objectView, layout, objects]) => {
            window.__auraShot.mockObject({
                'd.pvToday': { type: 'state', common: { unit: 'Wh' } },
                'd.importToday': { type: 'state', common: { unit: 'kWh' } },
                ...objects,
            });
            if (objectView) window.__auraShot.mockObjectView(objectView);
            window.__auraShot.mockServerState(values);
            window.__auraShot.mock(values);
            window.__auraShot.showWidgets(
                [
                    {
                        id,
                        type: 'energyflow',
                        title: 'Energiefluss',
                        datapoint: '',
                        gridPos: { x: 0, y: 0, w: 16, h: 12 },
                        options,
                        ...(layout ? { layout } : {}),
                    },
                ],
                edit ? { editMode: true } : undefined,
            );
            if (edit) window.__auraShot.setEditMode(true);
        },
        [id, VALUES, options, edit, objectView, layout, objects],
    );
    await page.waitForFunction((id) => !!document.querySelector(`.aura-widget-${id}`), id, { timeout: 10000 });
    await page.evaluate((values) => window.__auraShot.simulateReconnect(values), VALUES);
    await page.evaluate((values) => window.__auraShot.mock(values), VALUES);
    await page.waitForTimeout(800);
    return id;
}

const read = (id) =>
    page.evaluate((id) => {
        const root = document.querySelector(`.aura-widget-${id}`);
        return {
            nodes: [...root.querySelectorAll('.aura-evcc-flow-node')].map((e) => ({
                key: e.dataset.node,
                side: [...e.classList].find((c) => /^aura-evcc-flow-(top|bottom|left|right)$/.test(c))?.slice(15),
                label: e.querySelector('.aura-evcc-flow-label')?.textContent,
                value: e.querySelector('.aura-evcc-flow-value')?.textContent,
                lines: [...e.querySelectorAll('.aura-evcc-flow-line')].map((l) => l.textContent),
                ring: !!e.querySelector('.aura-evcc-flow-ring'),
                x: Math.round(e.getBoundingClientRect().left),
                cy: (() => {
                    const c = e.querySelector('.aura-evcc-flow-node-circle').getBoundingClientRect();
                    return Math.round(c.top + c.height / 2);
                })(),
            })),
            house: root.querySelector('.aura-evcc-flow-house')?.textContent ?? null,
            houseCy: (() => {
                const h = root.querySelector('.aura-evcc-flow-house')?.getBoundingClientRect();
                return h ? Math.round(h.top + h.height / 2) : null;
            })(),
            empty: root.querySelector('.aura-energyflow-empty')?.textContent ?? null,
            dots: root.querySelectorAll('.aura-evcc-flow circle animateMotion').length,
        };
    }, id);

// ── drawing ─────────────────────────────────────────────────────────────────
{
    const id = await show({ nodes: NODES, powerUnit: 'auto' });
    const r = await read(id);
    const node = (k) => r.nodes.find((x) => x.key === k);
    eq('sides: by role, consumer moved right', Object.fromEntries(r.nodes.map((x) => [x.key, x.side])), {
        pv: 'top',
        grid: 'right',
        batt: 'left',
        wash: 'right',
        wb: 'bottom',
    });
    eq('pv: Wh counter in kWh', node('pv').lines, ['12.4 kWh']);
    eq('grid: import and export', node('grid').lines, ['Bezug 3.20 kWh', 'Einsp. 7.75 kWh']);
    eq('battery: soc line + ring', [node('batt').lines, node('batt').ring], [['57 %'], true]);
    eq('wallbox: own icon, soc ring', [node('wb').ring, node('wb').value], [true, '2.0 kW']);
    // 5200 − 800 − 1200 = 3200 W flow into the house.
    check('house: derived from what flows in', /3\.2 kW/.test(r.house ?? ''), r.house);
    check('dots on the active lines', r.dots >= 10, String(r.dots));
    // A single node on a side lies on the house's centre line: its line runs straight.
    eq('left: single node on the centre line', node('batt').cy, r.houseCy);
    eq('right: two nodes symmetric to the centre line', node('grid').cy + node('wash').cy - 2 * r.houseCy, 0);
    await page.locator(`.aura-widget-${id}`).screenshot({ path: `${OUT}/energyflow-default.png` });
}

// ── own colours per node: used while power flows (grid: import / feed-in) ───
{
    const nodeColor = (id, key) =>
        page.evaluate(
            ([id, key]) =>
                getComputedStyle(
                    document.querySelector(
                        `.aura-widget-${id} .aura-evcc-flow-node[data-node="${key}"] .aura-evcc-flow-node-circle`,
                    ),
                ).borderTopColor,
            [id, key],
        );
    const coloured = NODES.map((x) =>
        x.id === 'pv'
            ? { ...x, color: '#ff00ff' }
            : x.id === 'grid'
              ? { ...x, color: '#ffff00', colorExport: '#00ffff' }
              : x,
    );
    const id = await show({ nodes: coloured });
    eq('colour: source uses its own colour', await nodeColor(id, 'pv'), 'rgb(255, 0, 255)');
    // d.grid = −800: feeding in.
    eq('colour: grid feeding in uses colorExport', await nodeColor(id, 'grid'), 'rgb(0, 255, 255)');
    const id2 = await show({ nodes: coloured.map((x) => (x.id === 'grid' ? { ...x, invert: true } : x)) });
    eq('colour: grid importing uses color', await nodeColor(id2, 'grid'), 'rgb(255, 255, 0)');
}

// ── order on a side follows the list ────────────────────────────────────────
{
    const two = [
        { id: 'a', role: 'consumer', label: 'A', powerDatapoint: 'd.wash' },
        { id: 'b', role: 'consumer', label: 'B', powerDatapoint: 'd.wb' },
    ];
    const r1 = await read(await show({ nodes: two }));
    const r2 = await read(await show({ nodes: [two[1], two[0]] }));
    const order = (r) => r.nodes.sort((p, q) => p.x - q.x).map((x) => x.key);
    eq(
        'order: list order left to right',
        [order(r1), order(r2)],
        [
            ['a', 'b'],
            ['b', 'a'],
        ],
    );
}

// ── own house datapoint, empty widget ───────────────────────────────────────
{
    const r = await read(await show({ nodes: NODES, homePowerDatapoint: 'd.wash' }));
    check('house: own datapoint wins', /0\.4 kW/.test(r.house ?? ''), r.house);
    const e = await read(await show({}));
    check('empty: hint instead of a diagram', !!e.empty && e.house === null, e.empty);
}

// ── position of the diagram in the tile ─────────────────────────────────────
{
    const small = [
        { id: 'pv', role: 'source', label: 'PV', powerDatapoint: 'd.pv' },
        { id: 'grid', role: 'grid', label: 'Netz', powerDatapoint: 'd.grid' },
    ];
    // Free room around the diagram: left/right/top/bottom gap to the widget's content box.
    const place = (id) =>
        page.evaluate((id) => {
            // Inner box: the scroller keeps a scrollbar gutter on the right.
            const el = document.querySelector(`.aura-widget-${id} .aura-widget-row`);
            const o = el.getBoundingClientRect();
            const left = o.left + el.clientLeft;
            const box = {
                left,
                right: left + el.clientWidth,
                top: o.top,
                bottom: o.top + el.clientTop + el.clientHeight,
            };
            const d = document.querySelector(`.aura-widget-${id} .aura-evcc-flow`).getBoundingClientRect();
            return {
                l: Math.round(d.left - box.left),
                r: Math.round(box.right - d.right),
                t: Math.round(d.top - box.top),
                b: Math.round(box.bottom - d.bottom),
            };
        }, id);
    const def = await place(await show({ nodes: small }));
    check('position default: full width', def.l <= 1 && def.r <= 1, JSON.stringify(def));
    check('position default: top', def.b > 50 && def.t < def.b, JSON.stringify(def));
    const bl = await place(await show({ nodes: small, diagramVAlign: 'bottom', diagramHAlign: 'left' }));
    check('position bottom-left', bl.b <= 1 && bl.l <= 1 && bl.r > 50 && bl.t > 50, JSON.stringify(bl));
    const cc = await place(await show({ nodes: small, diagramVAlign: 'center', diagramHAlign: 'center' }));
    check('position centre', Math.abs(cc.l - cc.r) <= 2 && cc.l > 50 && cc.t > 20 && cc.b > 20, JSON.stringify(cc));
    const tr = await place(await show({ nodes: small, diagramHAlign: 'right' }));
    check('position right', tr.r <= 1 && tr.l > 50, JSON.stringify(tr));
}

// ── settings: popup, add node, role/side, order ─────────────────────────────
const openEdit = async () => {
    await page.locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    await page.locator('.aura-energyflow-open').waitFor({ timeout: 10000 });
};
{
    const id = await show({ nodes: NODES.slice(0, 4) }, { edit: true });
    await openEdit();
    await page.locator('.aura-energyflow-open').click();
    const modal = page.locator('.aura-config-modal:has(.aura-energyflow-nodes)');
    await modal.locator('.aura-energyflow-add').click();
    // A new node opens on its own; side "left" moves it into the left group, after the battery.
    const fresh = modal.locator('.aura-energyflow-node[data-open="true"]');
    await fresh.locator('.aura-energyflow-node-name').fill('Sauna');
    await fresh.locator('.aura-energyflow-node-role').selectOption('consumer');
    await fresh.locator('.aura-energyflow-node-side').selectOption('left');
    await fresh.locator('.aura-evcc-dp-ef-power').fill('d.wash2');
    check(
        'settings: up only within the side (first of a side cannot go up)',
        await modal.locator('.aura-energyflow-group[data-side="left"] .aura-energyflow-node-up').first().isDisabled(),
    );
    await fresh.locator('.aura-energyflow-node-up').click();
    check(
        'settings: groups follow the sides',
        JSON.stringify(
            await modal.locator('.aura-energyflow-group').evaluateAll((g) => g.map((x) => x.dataset.side)),
        ) === JSON.stringify(['top', 'left', 'right']),
    );
    await modal.screenshot({ path: `${OUT}/energyflow-settings.png` });
    // The power picker opens with "power only" on; the chip switches it off.
    await fresh.locator('.aura-evcc-pick-ef-power').click();
    const chip = page.locator('.aura-dp-preset');
    await chip.waitFor({ timeout: 10000 });
    const before = await chip.getAttribute('aria-pressed');
    await chip.click();
    check(
        'picker: power-only preset on, switchable off',
        before === 'true' && (await chip.getAttribute('aria-pressed')) === 'false',
    );
    await page.keyboard.press('Escape');
    const nodes = await page.evaluate((id) => window.__auraShot.widgetOptions(id).nodes, id);
    eq(
        'settings: new node written, moved up one',
        nodes.map((x) => [x.label, x.role, x.side ?? null, x.powerDatapoint]),
        [
            ['Dach', 'source', null, 'd.pv'],
            ['Netz', 'grid', null, 'd.grid'],
            ['Sauna', 'consumer', 'left', 'd.wash2'],
            ['Speicher', 'battery', null, 'd.batt'],
            ['Waschmaschine', 'consumer', 'right', 'd.wash'],
        ],
    );
    await page.keyboard.press('Escape');
}

// ── settings: take over from evcc, twice ────────────────────────────────────
{
    const st = (id, common = {}) => ({
        id,
        value: { _id: id, type: 'state', common: { type: 'number', read: true, ...common } },
    });
    const view = {
        instance: [{ id: 'system.adapter.evcc.0', value: { type: 'instance', common: { enabled: true } } }],
        state: [
            st('evcc.0.status.pvPower', { role: 'value.power', unit: 'W' }),
            st('evcc.0.status.homePower', { role: 'value.power', unit: 'W' }),
            st('evcc.0.status.gridPower', { role: 'value.power', unit: 'W' }),
            st('evcc.0.status.batteryPower', { role: 'value.power', unit: 'W' }),
            st('evcc.0.status.batterySoc', { role: 'value.battery', unit: '%' }),
            st('evcc.0.loadpoint.1.status.chargePower', { role: 'value.power', unit: 'W' }),
            st('evcc.0.loadpoint.1.status.vehicleSoc', { unit: '%' }),
            st('evcc.0.loadpoint.1.status.title', { type: 'string' }),
            st('evcc.0.loadpoint.2.status.chargePower', { role: 'value.power', unit: 'W' }),
            st('evcc.0.loadpoint.2.status.title', { type: 'string' }),
            st('evcc.0.loadpoint.2.status.chargerFeatureHeating', { type: 'boolean' }),
        ],
        enum: [],
    };
    const id = await show({}, { edit: true, objectView: view });
    await openEdit();
    const take = page.locator('.aura-energyflow-take[data-instance="evcc.0"]');
    await take.waitFor({ timeout: 10000 });
    await take.click();
    await page.locator('.aura-energyflow-report').waitFor({ timeout: 10000 });
    const nodes = await page.evaluate((id) => window.__auraShot.widgetOptions(id).nodes, id);
    eq(
        'evcc: pv, grid, battery and both loadpoints',
        nodes.map((x) => [x.role, x.label, x.powerDatapoint, x.socDatapoint ?? null, x.icon ?? null]),
        [
            ['source', 'Erzeuger', 'evcc.0.status.pvPower', null, null],
            ['grid', 'Netz', 'evcc.0.status.gridPower', null, null],
            ['battery', 'Speicher', 'evcc.0.status.batteryPower', 'evcc.0.status.batterySoc', null],
            [
                'consumer',
                'Carport',
                'evcc.0.loadpoint.1.status.chargePower',
                'evcc.0.loadpoint.1.status.vehicleSoc',
                'lucide:car',
            ],
            ['consumer', 'Wärmepumpe', 'evcc.0.loadpoint.2.status.chargePower', null, 'lucide:flame'],
        ],
    );
    eq(
        'evcc: its homePower is not used (it leaves the loadpoints out)',
        await page.evaluate((id) => window.__auraShot.widgetOptions(id).homePowerDatapoint ?? null, id),
        null,
    );
    await take.click();
    await page.waitForTimeout(800);
    eq(
        'evcc: taking over twice adds nothing',
        await page.evaluate((id) => window.__auraShot.widgetOptions(id).nodes.length, id),
        5,
    );
}

// ── layout water: flow rates normalised to l/min, pipes, level fills the circle ──
{
    const W = [
        { id: 'main', role: 'grid', label: 'Hauptzähler', powerDatapoint: 'w.main', energyDatapoint: 'w.today' },
        { id: 'tank', role: 'battery', label: 'Zisterne', powerDatapoint: 'w.tank', socDatapoint: 'w.level' },
        { id: 'garden', role: 'consumer', label: 'Garten', powerDatapoint: 'w.garden' },
        { id: 'pool', role: 'consumer', label: 'Pool', powerDatapoint: 'w.pool' },
    ];
    await page.evaluate((v) => window.__auraShot.mock(v), {
        'w.main': 0.72,
        'w.tank': 0,
        'w.level': 63,
        'w.garden': 9.5,
        'w.pool': 300,
        'w.today': 412,
    });
    Object.assign(VALUES, {
        'w.main': 0.72,
        'w.tank': 0,
        'w.level': 63,
        'w.garden': 9.5,
        'w.pool': 300,
        'w.today': 412,
    });
    const id = await show(
        { nodes: W },
        {
            layout: 'water',
            objects: {
                'w.main': { type: 'state', common: { unit: 'm³/h' } },
                'w.garden': { type: 'state', common: { unit: 'l/min' } },
                'w.pool': { type: 'state', common: { unit: 'l/h' } },
                'w.today': { type: 'state', common: { unit: 'l' } },
            },
        },
    );
    await page.waitForTimeout(600);
    const r = await read(id);
    const node = (k) => r.nodes.find((x) => x.key === k);
    eq('water: m³/h in l/min, unit on its own line', node('main').value, '12l/min');
    eq('water: l/h in l/min', node('pool').value, '5.0l/min');
    eq('water: daily amount keeps its unit', node('main').lines, ['Bezug 412 l']);
    eq('water: role names', node('tank').label, 'Zisterne');
    const pipes = await page.evaluate(
        (id) =>
            [...document.querySelectorAll(`.aura-widget-${id} .aura-evcc-flow-pipe`)].map((g) => !!g.dataset.active),
        id,
    );
    eq('water: one pipe per node, idle cistern without water', pipes.filter(Boolean).length, 3);
    check('water: no dots, ripples instead', r.dots === 0, String(r.dots));
    // 0.72 m³/h = 12 l/min in, nothing from the cistern.
    check('water: house sums the inflow', /12\s*l\/min/.test((r.house ?? '').replace('l/min', ' l/min')), r.house);
    const level = await page.evaluate(
        (id) => document.querySelector(`.aura-widget-${id} [data-node="tank"] .aura-evcc-flow-level`)?.dataset.level,
        id,
    );
    eq('water: level fills the circle', level, '63');
    // The value must fit inside its circle.
    const fits = await page.evaluate((id) => {
        return [...document.querySelectorAll(`.aura-widget-${id} .aura-evcc-flow-node-circle`)].every((c) => {
            const v = c.querySelector('.aura-evcc-flow-value').getBoundingClientRect();
            const b = c.getBoundingClientRect();
            return v.width <= b.width * 0.85;
        });
    }, id);
    check('water: values fit their circles', fits);
    await page.locator(`.aura-widget-${id}`).screenshot({ path: `${OUT}/energyflow-water.png` });
}

// ── click action per node: own popup / tab jump, others fall through to the widget ──
{
    const html = (text) => ({ kind: 'popup-html', html: `<p>${text}</p>` });
    const popups = () => page.locator('div[class*="z-[300]"]');
    const popupText = async () => ((await popups().count()) ? await popups().first().innerText() : '');
    const nodeAt = (id, key) => page.locator(`.aura-widget-${id} .aura-evcc-flow-node[data-node="${key}"]`);
    const clickNode = async (id, key) => {
        await nodeAt(id, key).locator('.aura-evcc-flow-node-circle').click();
        await page.waitForTimeout(350);
    };
    const close = async () => {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(350);
    };
    const clickable = NODES.map((x) =>
        x.id === 'pv'
            ? { ...x, clickAction: html('Popup PV') }
            : x.id === 'batt'
              ? { ...x, clickAction: html('Popup Speicher'), popup: { title: 'Mein Akku' } }
              : x,
    );
    for (const layout of [undefined, 'water']) {
        const tag = layout ?? 'default';
        const id = await show({ nodes: clickable, clickAction: html('Popup Widget') }, { layout });
        await clickNode(id, 'pv');
        eq(`click ${tag}: exactly one popup`, await popups().count(), 1);
        const pv = await popupText();
        check(`click ${tag}: own content, node name as title`, /Popup PV/.test(pv) && /Dach/.test(pv), pv);
        await close();
        await clickNode(id, 'batt');
        const batt = await popupText();
        check(`click ${tag}: own title`, /Popup Speicher/.test(batt) && /Mein Akku/.test(batt), batt);
        await close();
        await clickNode(id, 'wb');
        const wb = await popupText();
        check(`click ${tag}: node without action opens the widget's`, /Popup Widget/.test(wb), wb);
        await close();
    }
    const plain = await show({ nodes: clickable });
    const cursor = (key) => nodeAt(plain, key).evaluate((e) => getComputedStyle(e).cursor);
    check(
        'click: pointer only on nodes with an action',
        (await cursor('pv')) === 'pointer' && (await cursor('wb')) !== 'pointer',
    );
    await clickNode(plain, 'wb');
    eq('click: no action anywhere, no popup', await popups().count(), 0);

    // Settings: the standard editor, stored on this node only.
    const id = await show({ nodes: clickable }, { edit: true });
    await nodeAt(id, 'pv').dispatchEvent('click');
    await page.waitForTimeout(350);
    eq('click: inert in edit mode', await popups().count(), 0);
    await openEdit();
    await page.locator('.aura-energyflow-open').click();
    const row = page.locator('.aura-energyflow-node[data-node="wb"]');
    await row.locator('.aura-energyflow-node-toggle').click();
    await row.locator('.aura-energyflow-node-click').click();
    const action = page.locator('select:has(option[value="link-tab"])').last();
    await action.waitFor({ timeout: 5000 });
    eq('click settings: starts on off', await action.inputValue(), 'none');
    const stored = () =>
        page.evaluate((id) => window.__auraShot.widgetOptions(id).nodes.find((x) => x.id === 'wb'), id);
    await action.selectOption('link-tab');
    await page.waitForTimeout(350);
    const tab = (await stored()).clickAction;
    check('click settings: tab link stored', tab?.kind === 'link-tab' && !!tab.tabId, JSON.stringify(tab));
    await page.screenshot({ path: `${OUT}/energyflow-click-settings.png` });
    await action.selectOption('popup-html');
    await page.waitForTimeout(350);
    await page.locator('label:has(> span:text-is("Vollbild")) > div').last().click();
    await page.waitForTimeout(350);
    eq('click settings: popup option stored on the node', (await stored()).popup, { fullscreen: true });
    await action.selectOption('none');
    await page.waitForTimeout(350);
    const off = await stored();
    check('click settings: off removes action and popup', !off.clickAction && !off.popup, JSON.stringify(off));
    for (let i = 0; i < 3; i++) await close();

    // The house: own action, own editor button; without one the widget's action opens.
    const house = (id) => page.locator(`.aura-widget-${id} .aura-evcc-flow-house`);
    const h1 = await show({
        nodes: NODES,
        clickAction: html('Popup Widget'),
        homeClickAction: html('Popup Haus'),
        homePowerDatapoint: 'd.wash',
    });
    await house(h1).click();
    await page.waitForTimeout(350);
    const ht = await popupText();
    check('click house: own popup titled Haus', /^Haus/.test(ht) && /Popup Haus/.test(ht), ht);
    eq('click house: exactly one popup', await popups().count(), 1);
    await close();
    const h2 = await show({ nodes: NODES, clickAction: html('Popup Widget') });
    await house(h2).click();
    await page.waitForTimeout(350);
    check("click house: without action the widget's", /Popup Widget/.test(await popupText()));
    await close();
    const h3 = await show({ nodes: NODES }, { edit: true });
    await openEdit();
    await page.locator('.aura-energyflow-house-click').click();
    await action.waitFor({ timeout: 5000 });
    const houseOpts = () =>
        page.evaluate((id) => {
            const o = window.__auraShot.widgetOptions(id);
            return [o.homeClickAction?.kind ?? null, o.homePopup ?? null];
        }, h3);
    await action.selectOption('popup-html');
    await page.waitForTimeout(350);
    await page.locator('label:has(> span:text-is("Vollbild")) > div').last().click();
    await page.waitForTimeout(350);
    eq('click house settings: stored', await houseOpts(), ['popup-html', { fullscreen: true }]);
    await action.selectOption('none');
    await page.waitForTimeout(350);
    eq('click house settings: off removes both', await houseOpts(), [null, null]);
    for (let i = 0; i < 2; i++) await close();

    // The jump itself: a node linked to the tab the settings picked.
    const jump = await show({ nodes: NODES.map((x) => (x.id === 'wb' ? { ...x, clickAction: tab } : x)) });
    await page.evaluate(() => (window.location.hash = '#/'));
    const before = await page.evaluate(() => window.location.hash);
    await clickNode(jump, 'wb');
    const after = await page.evaluate(() => window.location.hash);
    check(
        'click: tab link navigates, no popup',
        after !== before && (await popups().count()) === 0,
        `${before} → ${after}`,
    );
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
