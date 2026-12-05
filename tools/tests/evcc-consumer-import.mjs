// evcc energy bar: importing consumers from the power meters ioBroker already has.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/evcc-consumer-import.mjs
//
// Options panel → "Verbraucher bearbeiten" → "Aus ioBroker übernehmen": the list
// shows power states only (no inverter, no site datapoint), largest draw first, and
// the picked ones land in options.barConsumers with name and guessed icon.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const results = [];
const eq = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    results.push(ok);
    console.log(
        `${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`,
    );
};

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
await page.evaluate(() => window.__auraShot.unfoldSections());

const st = (id, common) => ({
    id,
    value: { _id: id, type: 'state', common: { type: 'number', read: true, ...common } },
});
await page.evaluate(
    ([rows]) => {
        window.__auraShot.mockObjectView(rows);
        window.__auraShot.mockServerState({
            'shelly.0.plug1.Relay0.Power': 650,
            'fritzdect.0.DECT_1.power': 0.09,
            'fronius.0.inverter.PAC': 4000,
            'demo.site.home': 900,
        });
        window.__auraShot.showWidgets([
            {
                id: 'imp',
                type: 'evcc',
                title: 'E',
                layout: 'bar',
                datapoint: '',
                gridPos: { x: 0, y: 0, w: 16, h: 6 },
                options: { evccPrefix: 'demo.evcc', homePowerDatapoint: 'demo.site.home' },
            },
        ]);
        window.__auraShot.setEditMode(true);
    },
    [
        {
            device: [
                {
                    id: 'shelly.0.plug1',
                    value: { _id: 'shelly.0.plug1', type: 'device', common: { name: 'Waschmaschine' } },
                },
            ],
            channel: [
                {
                    id: 'fritzdect.0.DECT_1',
                    value: { _id: 'fritzdect.0.DECT_1', type: 'channel', common: { name: 'Kühlschrank' } },
                },
            ],
            state: [
                st('shelly.0.plug1.Relay0.Power', { name: 'Power', role: 'value.power', unit: 'W' }),
                st('fritzdect.0.DECT_1.power', { name: 'power', unit: 'kW' }),
                st('fronius.0.inverter.PAC', { role: 'value.power', unit: 'W' }),
                st('demo.site.home', { name: 'Haus', role: 'value.power', unit: 'W' }),
                st('shelly.0.plug1.Relay0.Energy', { role: 'value.power.consumption', unit: 'Wh' }),
            ],
            enum: [],
        },
    ],
);
await page.waitForTimeout(800);
await page.locator('.aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
await page.locator('.aura-evcc-consumers-open').click();
await page.locator('.aura-config-modal .aura-evcc-consumer-import').click();

const imp = page.locator('.aura-config-modal:has(.aura-evcc-import)');
await imp.locator('.aura-evcc-import-row').first().waitFor({ timeout: 10000 });
const rows = await imp
    .locator('.aura-evcc-import-row')
    .evaluateAll((els) => els.map((e) => [e.dataset.id, e.textContent.match(/[\d.,]+\s?k?W$/)?.[0] ?? null]));
eq('only consumers, largest draw first', rows, [
    ['shelly.0.plug1.Relay0.Power', '650 W'],
    ['fritzdect.0.DECT_1.power', '90 W'],
]);
await imp.locator('.aura-evcc-import-filter').fill('kühl');
eq('filter', await imp.locator('.aura-evcc-import-row').count(), 1);
await imp.locator('.aura-evcc-import-filter').fill('');
await imp.locator('.aura-evcc-import-row input[type=checkbox]').nth(0).check();
await imp.locator('.aura-evcc-import-row input[type=checkbox]').nth(1).check();
await imp.screenshot({ path: 'tools/tests/out/evcc-consumer-import.png' });
await imp.locator('.aura-evcc-import-apply').click();
await page.waitForTimeout(300);

const consumers = await page.evaluate(() =>
    (window.__auraShot.widgetOptions('imp').barConsumers ?? []).map(({ label, datapoint, icon }) => ({
        label,
        datapoint,
        icon: icon ?? null,
    })),
);
eq('imported into options', consumers, [
    { label: 'Waschmaschine', datapoint: 'shelly.0.plug1.Relay0.Power', icon: 'WashingMachine' },
    { label: 'Kühlschrank', datapoint: 'fritzdect.0.DECT_1.power', icon: 'Refrigerator' },
]);

// Opening the import again leaves out what is already in the list.
await page.locator('.aura-config-modal .aura-evcc-consumer-import').click();
await page.locator('.aura-config-modal:has(.aura-evcc-import) :text("Keine Leistungs-Datenpunkte gefunden.")').waitFor({
    timeout: 10000,
});
eq('second import: nothing left', true, true);

eq('no page errors', errors, []);
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\nevcc-consumer-import: ${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
