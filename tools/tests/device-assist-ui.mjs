// "Gerät hinzufügen" in the editor, end to end against the dev server.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/device-assist-ui.mjs
//
// The object tree comes from tools/tests/fixtures/device-objects.mjs through the
// harness' object-view mock. Opens the dialog from the editor toolbar, filters by
// room and search, picks the thermostat, switches its humidity tile on, reorders,
// switches to "one below the other", inserts — and reads the group and its
// children back from the stores. Nothing is written to a datapoint.
import { chromium } from 'playwright';
import { deviceObjects } from './fixtures/device-objects.mjs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const LAYOUT = {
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
};

// Object view rows per type, plus enums: the thermostat and the Aqara are in "Bad".
const objects = deviceObjects();
objects['enum.rooms.bathroom'] = {
    _id: 'enum.rooms.bathroom',
    type: 'enum',
    common: { name: 'Bad', members: ['zigbee.0.00158d0001', 'hmip.0.devices.3014F7'] },
    native: {},
};
const byType = {};
for (const o of Object.values(objects)) (byType[o.type] ??= []).push({ id: o._id, value: o });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.evaluate(() =>
    localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
);
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });

try {
    await page.evaluate(
        ({ layout, rows }) => {
            window.__auraShot.seed({ layouts: [layout] });
            window.__auraShot.mockObjectView(rows);
            window.__auraShot.captureWrites(true);
        },
        { layout: LAYOUT, rows: byType },
    );
    await page.waitForTimeout(150);
    await page.evaluate(() => {
        window.location.hash = '#/admin/editor';
    });
    const open = page.locator('[data-aura-device-assist-open]');
    await open.waitFor({ timeout: 20000 });
    const defsBefore = await page.evaluate(() => window.__auraShot.groupDefIds());

    await open.click();
    const dlg = page.locator('[data-aura-device-assist]');
    await dlg.waitFor({ timeout: 5000 });
    await dlg.locator('[data-device-id]').first().waitFor({ timeout: 10000 });

    const listed = () => dlg.locator('[data-device-id]').evaluateAll((els) => els.map((e) => e.dataset.deviceId));
    const all = await listed();
    eq('all 12 fixture devices listed', all.length, 12);
    check('the text-only channel is hidden by default', !all.includes('javascript.0.notes'));

    await dlg.locator('[data-aura-device-room]').selectOption('Bad');
    eq('room filter: only the two bathroom devices', (await listed()).sort(), [
        'hmip.0.devices.3014F7',
        'zigbee.0.00158d0001',
    ]);
    await dlg.locator('[data-aura-device-search]').fill('heizung');
    eq('search narrows to the thermostat', await listed(), ['hmip.0.devices.3014F7']);

    await dlg.locator('[data-device-id="hmip.0.devices.3014F7"]').click();
    const rows = dlg.locator('[data-suggestion-key]');
    await rows.first().waitFor({ timeout: 5000 });
    eq(
        'suggestions: thermostat + humidity',
        await rows.evaluateAll((els) => els.map((e) => e.dataset.suggestionType)),
        ['thermostat', 'value'],
    );
    const checked = () => rows.evaluateAll((els) => els.map((e) => e.querySelector('input[type=checkbox]').checked));
    eq('only the thermostat starts selected', await checked(), [true, false]);
    eq(
        'group title defaults to the device name',
        await dlg.locator('[data-aura-device-title]').inputValue(),
        'Heizung Bad',
    );

    // Humidity on, move it to the top, one below the other, own title.
    await rows.nth(1).locator('input[type=checkbox]').check();
    await rows.nth(1).locator('button').first().click();
    eq('humidity moved to the top', await rows.evaluateAll((els) => els.map((e) => e.dataset.suggestionType)), [
        'value',
        'thermostat',
    ]);
    await dlg.locator('[data-aura-device-orientation="column"]').click();
    await dlg.locator('[data-aura-device-title]').fill('Bad Heizung');
    await dlg.locator('[data-aura-device-insert]').click();
    await dlg.waitFor({ state: 'detached', timeout: 5000 });

    const defsAfter = await page.evaluate(() => window.__auraShot.groupDefIds());
    const newDefs = defsAfter.filter((d) => !defsBefore.includes(d));
    eq('one new group definition', newDefs.length, 1);
    const kids = await page.evaluate((id) => window.__auraShot.groupDefChildren(id), newDefs[0]);
    eq(
        'children: humidity, then thermostat',
        kids.map((k) => [k.type, k.datapoint, k.title]),
        [
            ['value', 'hmip.0.devices.3014F7.channels.humidity', 'Luftfeuchte'],
            ['thermostat', 'hmip.0.devices.3014F7.channels.setPointTemperature', 'Heizung'],
        ],
    );
    eq(
        'one below the other',
        kids.map((k) => [k.gridPos.x, k.gridPos.y]),
        [
            [0, 0],
            [0, 4],
        ],
    );
    eq(
        'thermostat keeps its read-back',
        kids[1].options.actualDatapoint,
        'hmip.0.devices.3014F7.channels.actualTemperature',
    );
    check(
        'fresh child ids',
        kids.every((k) => !k.id.startsWith('dev-child')),
        JSON.stringify(kids.map((k) => k.id)),
    );

    // The group is on the tab, with its title.
    await page.getByText('Bad Heizung', { exact: true }).first().waitFor({ timeout: 5000 });
    check('group with its title is on the tab', true);
    eq('nothing written to a datapoint', await page.evaluate(() => window.__auraShot.writes().length), 0);

    // Unmatched devices: shown greyed out on request, not selectable.
    await open.click();
    await dlg.waitFor({ timeout: 5000 });
    await dlg.locator('[data-device-id]').first().waitFor({ timeout: 10000 });
    await dlg.locator('[data-aura-device-unmatched]').check();
    const notes = dlg.locator('[data-device-id="javascript.0.notes"]');
    check('unmatched device shown on request', (await notes.count()) === 1);
    check('and disabled', await notes.isDisabled());
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
    check('Escape closes the dialog', true);
} catch (e) {
    check('test ran through', false, e.message);
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
