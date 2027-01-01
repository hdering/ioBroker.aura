// Page assistant wizard (#1093): the Amortisation recipe asked step by step - forms, counters
// preselected from one adapter (no sum counted twice), AURA's own results not offered, the
// summary, and the created tab whose tiles read the widget that holds the details.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/recipe-wizard.mjs [--shots <dir>]
//
// Needs the instance behind the dev server to have sehybrid counters (the test system has).
// Writes are captured by the harness, nothing is saved.
import { chromium } from 'playwright';
import { join } from 'node:path';
const shotsArg = process.argv.indexOf('--shots');
const out = shotsArg > 0 ? process.argv[shotsArg + 1] : null;
if (out) (await import('node:fs')).mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => {
    results.push(ok);
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch();
const page = await (
    await browser.newContext({ viewport: { width: 1700, height: 1000 }, ignoreHTTPSErrors: true })
).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
    localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 }));
    localStorage.removeItem('aura-recipe-assist-v2');
});
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
const values = {
    'sehybrid.0.inverter.acEnergyWh': 7488573,
    'sehybrid.1.inverter.acEnergyWh': 35326400,
    'sehybrid.0.meter.1.mExportedWh': 30614367,
    'evcc.0.status.Grid.ReturnEnergy': 30614.367,
    'evcc.0.status.tariffGrid': 0.334,
    'evcc.0.status.tariffFeedIn': 0.1,
    'javascript.0.aura_test.payback.standby': 500,
};
await page.evaluate((v) => {
    const s = window.__auraShot;
    s.captureWrites(true);
    s.mockServerState(v);
    s.mock(v);
}, values);
await page.evaluate(() =>
    window.__auraShot.seed({
        layouts: [
            {
                id: 'l-dev',
                name: 'Haus',
                slug: 'haus',
                activeSectionId: 'sec',
                sections: [
                    {
                        id: 'sec',
                        name: 'Main',
                        slug: 'main',
                        activeTabId: 'tab',
                        tabs: [{ id: 'tab', name: 'Wohnen', slug: 'wohnen', widgets: [] }],
                    },
                ],
            },
        ],
    }),
);
await page.evaluate(() => {
    window.location.hash = '#/admin/editor';
});
const open = page.locator('[data-aura-recipe-assist-open]');
await open.waitFor({ timeout: 30000 });
await open.click();
const dlg = page.locator('[data-aura-recipe-assist]');
await dlg.locator('input[type=checkbox][data-aura-recipe]').first().waitFor({ timeout: 120000 });
for (const el of await dlg.locator('input[type=checkbox][data-aura-recipe]').all()) {
    const id = await el.getAttribute('data-aura-recipe');
    if ((await el.isChecked()) !== (id === 'payback')) await el.click();
}
await page.waitForTimeout(1000);
check('step 1: the templates', (await dlg.locator('[data-aura-recipe-phase="choose"]').count()) === 1);
await dlg.locator('[data-aura-recipe-next]').click();
await page.waitForTimeout(1500);
check('step 2: the datapoints', (await dlg.locator('[data-aura-recipe-phase="points"]').count()) === 1);
const pageTitle = (await dlg.locator('[data-aura-recipe-page-title]').textContent()) ?? '';
check('page title names the page', /Amortisation/.test(pageTitle), pageTitle);
const wiz = dlg.locator('[data-aura-wizard]');
check('the template asks its own questions there', (await wiz.count()) === 1);
const seen = {};
const order = {};
let prodValues = [];
let evccFilled = [];
let priceStepEvcc = -1;
for (let i = 0; i < 10; i++) {
    if (await dlg.locator('[data-aura-recipe-phase="preview"]').count()) break;
    await page.evaluate((v) => window.__auraShot.mock(v), values);
    await page.waitForTimeout(1000);
    const title =
        (await dlg
            .locator('[data-aura-wizard-title]')
            .textContent()
            .catch(() => null)) ?? '?';
    const cands = await dlg
        .locator('[data-aura-wizard-candidate]')
        .evaluateAll((els) => els.map((e) => `${e.dataset.auraWizardCandidate}=${e.dataset.on}`));
    seen[title] = cands;
    if (title === 'Erzeugung') {
        prodValues = await dlg
            .locator('[data-aura-wizard-value]')
            .evaluateAll((els) => els.map((e) => `${e.dataset.auraWizardValue}=${e.dataset.alive}`));
    }
    if (title.startsWith('Anlage')) {
        await dlg.locator('[data-aura-payback-field="startDate"]').fill('2015-05-01');
        await dlg.locator('[data-aura-payback-add="cost"]').click();
        await dlg.locator('[data-aura-payback-field="costAmount"]').fill('18000');
    }
    if (title.startsWith('Daten aus evcc')) {
        order.evcc = i;
        await dlg.locator('[data-aura-payback-evcc-apply]').click();
        await page.waitForTimeout(1500);
        evccFilled = await dlg
            .locator('[data-aura-payback-evcc-filled]')
            .evaluateAll((els) => els.map((e) => e.dataset.auraPaybackEvccFilled));
    }
    if (title.startsWith('Eigenbedarf')) {
        // The system's own draw is asked with the corrections.
        await dlg.locator('[data-aura-payback-add="systemUse"]').click();
        await dlg.locator('[data-aura-payback-field="systemUse-dp"]').fill('javascript.0.aura_test.payback.standby');
    }
    if (title.startsWith('Strompreis')) {
        priceStepEvcc = await dlg.locator('[data-aura-payback-evcc]').count();
        if (order.evcc === undefined) await dlg.locator('[data-aura-payback-field="price"]').fill('0,334');
    }
    await page.waitForTimeout(400);
    if (out) await dlg.screenshot({ path: join(out, `wizard-${i}.png`) });
    await dlg.locator('[data-aura-recipe-next]').click();
}
check(
    'step 3: the preview after the last question',
    (await dlg.locator('[data-aura-recipe-phase="preview"]').count()) === 1,
);
// Back from the preview lands on the last question, forward again on the preview.
await dlg.locator('[data-aura-recipe-back]').click();
await page.waitForTimeout(800);
const lastTitle =
    (await dlg
        .locator('[data-aura-wizard-title]')
        .textContent()
        .catch(() => null)) ?? '';
check('back: the last question again', /Korrekturen/.test(lastTitle), lastTitle);
await dlg.locator('[data-aura-recipe-next]').click();
await page.waitForTimeout(2000);
await page.evaluate((v) => window.__auraShot.mock(v), values);
await page.waitForTimeout(1200);
if (out) await dlg.screenshot({ path: join(out, 'preview.png') });
const prod = seen['Erzeugung'] ?? [];
check(
    'production: both inverters ticked',
    prod.includes('sehybrid.0.inverter.acEnergyWh=true') && prod.includes('sehybrid.1.inverter.acEnergyWh=true'),
    prod.join(' '),
);
check(
    'production: evcc sum not ticked as well',
    !prod.some((c) => c.startsWith('evcc.') && c.endsWith('=true')),
    prod.join(' '),
);
const exp = seen['Einspeisezähler'] ?? [];
check(
    'production: values shown, a counter without value marked',
    prodValues.includes('sehybrid.0.inverter.acEnergyWh=true') &&
        prodValues.includes('solaredge.0.1184338.lifeTimeData=false'),
    prodValues.join(' '),
);
check('evcc: its step comes first', order.evcc === 0, JSON.stringify(order));
check(
    'evcc: prices and export taken',
    evccFilled.includes('price') && evccFilled.includes('export'),
    evccFilled.join(' '),
);
check('evcc: not offered again with the prices', priceStepEvcc === 0, String(priceStepEvcc));
check(
    'evcc: export counter ticked in its own step',
    exp.includes('evcc.0.status.Grid.ReturnEnergy=true'),
    exp.join(' '),
);
check('export: AURA results not offered', !exp.some((c) => c.startsWith('aura.')), exp.join(' '));
const tiles = await dlg
    .locator('[data-aura-recipe-preview] [data-aura-payback="value"] [data-aura-payback-value]')
    .allTextContents();
check('preview: the tiles show numbers', tiles.length >= 5 && tiles.every((x) => /\d/.test(x)), JSON.stringify(tiles));
await dlg.locator('[data-aura-recipe-create]').click();
await page.waitForTimeout(1500);
const check2 = await page.evaluate(async () => {
    const { useDashboardStore } = await import('/src-vis/store/dashboardStore.ts');
    const all = useDashboardStore
        .getState()
        .layouts.flatMap((l) =>
            l.sections.flatMap((s) => s.tabs.map((t) => ({ sec: s.name, tab: t.name, widgets: t.widgets }))),
        );
    const tab = all.find((t) => t.widgets.some((w) => w.type === 'payback'));
    if (!tab) return 'no tab';
    const pb = tab.widgets.filter((w) => w.type === 'payback');
    const main = pb.filter((w) => !w.options.sourceWidget);
    const linked = pb.filter((w) => w.options.sourceWidget);
    return {
        sec: tab.sec,
        tab: tab.tab,
        main: main.map((w) => w.id),
        linkedOk: linked.every((w) => main.some((m) => m.id === w.options.sourceWidget)),
        linked: linked.length,
        producers: main[0]?.options.producers?.map((c) => c.datapoint),
        exportCounter: main[0]?.options.exportCounter?.datapoint,
        start: main[0]?.options.startDate,
        systemUse: main[0]?.options.systemUseCounter?.datapoint,
    };
});
check(
    'created: tab in a new Energie section',
    check2.sec === 'Energie' && check2.tab === 'Amortisation',
    JSON.stringify(check2),
);
check('created: tiles point at the new widget', check2.linkedOk && check2.linked === 8);
check(
    'created: system draw counter from the corrections step',
    check2.systemUse === 'javascript.0.aura_test.payback.standby',
    String(check2.systemUse),
);
check(
    'created: counters bound',
    JSON.stringify(check2.producers) === '["sehybrid.0.inverter.acEnergyWh","sehybrid.1.inverter.acEnergyWh"]',
);
await page.waitForTimeout(1500);
if (out) await page.screenshot({ path: join(out, 'created.png') });
check('no page errors', errs.length === 0, errs.join(' | '));
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
