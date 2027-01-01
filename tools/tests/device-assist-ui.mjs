// "Gerät hinzufügen" in the editor, end to end against the dev server.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/device-assist-ui.mjs
//
// The object tree comes from tools/tests/fixtures/device-objects.mjs through the
// harness' object-view mock. Opens the dialog from the editor toolbar, filters by
// room and search; inserts the HmIP wall thermostat as ONE thermostat tile (humidity
// in the header, window state as badge) and a two-relay Shelly as a group with
// numbered titles, then reads both back from the stores; reopens from the cache and
// refreshes. Nothing is written to a datapoint.
import { chromium } from 'playwright';
import { deviceObjects } from './fixtures/device-objects.mjs';

/** A device with a single part (fan: one fallback slider). */
const SINGLE_PART = 'tuya.0.fan1';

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
// The flush switch's power is recorded: the assistant offers it as history (#1098).
objects['hm-rpc.1.000860C9A3A241.7.POWER'].common.custom = { 'history.0': { enabled: true } };
// Writes the assistant could make; with a live connection Aura registers its client
// (aura.0.clients.*) on its own — that is not the assistant writing.
const dpWrites = () =>
    page.evaluate(() => window.__auraShot.writes().filter((w) => !w.id.startsWith('aura.0.clients.')).length);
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
    const dlg = page.locator('[data-aura-device-assist]');
    const listed = () => dlg.locator('[data-device-id]').evaluateAll((els) => els.map((e) => e.dataset.deviceId));
    const rows = dlg.locator('[data-suggestion-key]');
    const types = () => rows.evaluateAll((els) => els.map((e) => e.dataset.suggestionType));
    const checked = () => rows.evaluateAll((els) => els.map((e) => e.querySelector('input[type=checkbox]').checked));
    const openDialog = async () => {
        await open.click();
        await dlg.waitFor({ timeout: 5000 });
        await dlg.locator('[data-device-id]').first().waitFor({ timeout: 10000 });
    };
    /** Configs of the widgets on the tab, read through the harness. */
    const tabWidgets = () =>
        page.evaluate(() =>
            [...document.querySelectorAll('[data-aura-widget]')]
                .map((el) => window.__auraShot.widgetConfig(el.dataset.auraWidget))
                .filter(Boolean),
        );

    // ── 1. List and filters ───────────────────────────────────────────────────
    await openDialog();
    check('button carries the beta chip', (await page.locator('[data-aura-device-assist-beta]').count()) === 1);
    check(
        'beta notice shown in the dialog',
        /#1098/.test(await dlg.locator('[data-aura-device-beta-notice]').innerText()),
    );
    await page.screenshot({ path: process.env.AURA_SHOT_OUT ?? 'tools/tests/out/device-assist-beta.png' });
    const all = await listed();
    eq('all 18 fixture devices listed', all.length, 18);
    check('the text-only channel is hidden by default', !all.includes('javascript.0.notes'));
    await dlg.locator('[data-aura-device-room]').selectOption('Bad');
    eq('room filter: only the two bathroom devices', (await listed()).sort(), [
        'hmip.0.devices.3014F7',
        'zigbee.0.00158d0001',
    ]);
    await dlg.locator('[data-aura-device-search]').fill('heizung');
    eq('search narrows to the thermostat', await listed(), ['hmip.0.devices.3014F7']);
    await dlg.locator('[data-aura-device-room]').selectOption('');

    // ── 2. Wall thermostat: one tile, humidity in the header, window as badge ──
    const WTH = 'hm-rpc.1.000A95699C7334';
    await dlg.locator('[data-aura-device-search]').fill('wandthermostat');
    await dlg.locator(`[data-device-id="${WTH}"]`).click();
    await rows.first().waitFor({ timeout: 5000 });
    eq('suggestions: thermostat, humidity, window', await types(), ['thermostat', 'value', 'windowcontact']);
    eq('all selected', await checked(), [true, true, true]);
    // Widget type choice (#1098): the same datapoints as room climate, preview follows.
    const typeSel = dlg.locator('[data-aura-device-widget-type]');
    eq('one widget type choice', await typeSel.count(), 1);
    eq(
        'the preview shows the thermostat',
        await dlg.locator('[data-aura-device-preview]').getAttribute('data-aura-device-preview'),
        'thermostat',
    );
    await typeSel.selectOption('climate');
    eq('as room climate: humidity moves into the widget', await types(), ['climate', 'windowcontact']);
    await dlg.locator('[data-aura-device-preview="climate"]').waitFor({ timeout: 5000 });
    check('the preview shows the room climate', true);
    await page.screenshot({ path: 'tools/tests/out/device-assist-widget-type.png' });
    await dlg.locator('[data-aura-device-widget-type]').selectOption('thermostat');
    eq('back to the thermostat', await types(), ['thermostat', 'value', 'windowcontact']);
    // Layout per tile: the widget's own layouts, redrawn in the preview, kept per widget type.
    const layoutSel = dlg.locator('[data-aura-device-layout="0:main"]');
    eq(
        'layouts of the thermostat, without custom',
        await layoutSel.locator('option').evaluateAll((os) => os.map((o) => o.value)),
        ['default', 'compact', 'minimal', 'dial', 'circle'],
    );
    const previewHtml = () => dlg.locator('[data-aura-device-preview]').innerHTML();
    const before = await previewHtml();
    await layoutSel.selectOption('dial');
    await page.waitForTimeout(300);
    check('the preview follows the layout', (await previewHtml()) !== before);
    const offTile = dlg.locator('[data-suggestion-type="value"] [data-aura-device-layout]');
    check('a header value: layout greyed out', await offTile.isDisabled());
    await page.screenshot({ path: 'tools/tests/out/device-assist-layout.png' });
    eq(
        'result: one tile',
        await dlg.locator('[data-aura-device-result]').getAttribute('data-aura-device-result'),
        'single',
    );
    check(
        'arrangement greyed out with a reason',
        (await dlg.locator('[data-aura-device-orientation="row"]').isDisabled()) &&
            (await dlg.locator('[data-aura-device-orientation-box] .aura-cfg-unavailable-reason').count()) === 1,
    );
    const defsBefore = await page.evaluate(() => window.__auraShot.groupDefIds());
    await dlg.locator('[data-aura-device-insert]').click();
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
    eq('no group created', (await page.evaluate(() => window.__auraShot.groupDefIds())).length, defsBefore.length);
    const thermo = (await tabWidgets()).find((w) => w.type === 'thermostat');
    check('a thermostat widget is on the tab', !!thermo);
    eq('titled with the device name', thermo?.title, 'Luisa.Wandthermostat');
    eq(
        'humidity in the header',
        thermo?.options.headerItems?.map((h) => [h.source, h.dp, h.unit]),
        [['dp', `${WTH}.1.HUMIDITY`, '% rF']],
    );
    eq('inserted with the chosen layout', thermo?.layout, 'dial');
    eq('window state as badge', thermo?.options.windowDp, `${WTH}.1.WINDOW_STATE`);
    eq('battery badge', thermo?.options.batteryDp, `${WTH}.0.LOW_BAT`);

    // ── 3. Two relays: a group, numbered, one below the other ─────────────────
    await openDialog();
    await dlg.locator('[data-aura-device-search]').fill('doppel');
    await dlg.locator('[data-device-id="shelly.0.SHSW-25#2"]').click();
    await rows.first().waitFor({ timeout: 5000 });
    eq('suggestions: two switches', await types(), ['switch', 'switch']);
    eq(
        'result: group',
        await dlg.locator('[data-aura-device-result]').getAttribute('data-aura-device-result'),
        'group',
    );
    check('arrangement enabled', !(await dlg.locator('[data-aura-device-orientation="column"]').isDisabled()));
    await dlg.locator('[data-aura-device-orientation="column"]').click();
    await dlg.locator('[data-aura-device-title]').fill('Flur');
    await dlg.locator('[data-aura-device-insert]').click();
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
    const defsAfter = await page.evaluate(() => window.__auraShot.groupDefIds());
    const newDefs = defsAfter.filter((d) => !defsBefore.includes(d));
    eq('one new group definition', newDefs.length, 1);
    const kids = await page.evaluate((id) => window.__auraShot.groupDefChildren(id), newDefs[0]);
    eq(
        'children: both relays, numbered titles',
        kids.map((k) => [k.type, k.datapoint.split('.').slice(-2).join('.'), k.title]),
        [
            ['switch', 'Relay0.Switch', 'Steckdose 1'],
            ['switch', 'Relay1.Switch', 'Steckdose 2'],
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
    check(
        'fresh child ids',
        kids.every((k) => !k.id.startsWith('dev-child')),
        JSON.stringify(kids.map((k) => k.id)),
    );
    await page.getByText('Flur', { exact: true }).first().waitFor({ timeout: 5000 });
    check('group with its title is on the tab', true);
    eq('nothing written to a datapoint', await dpWrites(), 0);

    // ── 3b. Filters: adapter, device kind, already on the dashboard, pinning ──
    await openDialog();
    const SH2 = 'shelly.0.SHSW-25#2';
    const placedOf = (id) =>
        dlg.locator(`[data-device-id="${id}"] [data-aura-device-placed]`).getAttribute('data-aura-device-placed');
    eq('thermostat marked as fully on the dashboard', await placedOf(WTH), '2/2');
    eq('two relays marked as fully on the dashboard', await placedOf(SH2), '2/2');
    await dlg.locator('[data-aura-device-hide-placed]').check();
    let inList = await listed();
    check(
        'hide placed: thermostat and relays gone, the rest stays',
        !inList.includes(WTH) && !inList.includes(SH2) && inList.length === 16,
        JSON.stringify(inList),
    );
    await dlg.locator('[data-aura-device-hide-placed]').uncheck();
    await dlg.locator('[data-aura-device-adapter]').selectOption('shelly.0');
    inList = await listed();
    check('adapter filter: only shelly.0', inList.length > 0 && inList.every((id) => id.startsWith('shelly.0.')));
    await dlg.locator('[data-aura-device-adapter]').selectOption('');
    await dlg.locator('[data-aura-device-kind]').selectOption('Heizung');
    inList = await listed();
    check(
        'kind filter: thermostat in, relays out',
        inList.includes(WTH) && !inList.includes(SH2),
        JSON.stringify(inList),
    );
    await dlg.locator('[data-aura-device-pin]').click();
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
    await openDialog();
    eq('pinned kind filter survives reopening', await dlg.locator('[data-aura-device-kind]').inputValue(), 'Heizung');
    await dlg.locator('[data-aura-device-pin]').click();
    eq(
        'unpinning forgets the filters',
        await page.evaluate(() => localStorage.getItem('aura-device-assist-filters')),
        null,
    );
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });

    // ── 4. One widget or separate widgets (HmIP-BSM: switch + power + energy) ──
    await openDialog();
    const BSM = 'hm-rpc.1.000860C9A3A241';
    await dlg.locator('[data-aura-device-search]').fill('FlurEG');
    await dlg.locator(`[data-device-id="${BSM}"]`).click();
    await rows.first().waitFor({ timeout: 5000 });
    const result = () => dlg.locator('[data-aura-device-result]').getAttribute('data-aura-device-result');
    const pressed = () =>
        dlg
            .locator('[data-aura-device-mode]')
            .evaluateAll((els) =>
                els.filter((e) => e.getAttribute('aria-pressed') === 'true').map((e) => e.dataset.auraDeviceMode),
            );
    eq('one switch; its two further virtual channels offered', await types(), [
        'switch',
        'value',
        'value',
        'switch',
        'switch',
    ]);
    eq('… not ticked', await checked(), [true, true, true, false, false]);
    eq('starts combined', await pressed(), ['combined']);
    eq('combined: one tile', await result(), 'single');
    // Live preview (#1098): the real widget, redrawn with every choice.
    const preview = dlg.locator('[data-aura-device-preview]');
    const previewTiles = () => preview.locator('.react-grid-item').count();
    eq('preview: one tile, no inner grid', await previewTiles(), 0);
    await dlg.locator('[data-aura-device-mode="separate"]').click();
    eq('separate: a group', await result(), 'group');
    await page.waitForTimeout(300);
    eq('preview: the group with its three tiles', await previewTiles(), 3);
    await dlg.locator('[data-aura-device-mode="combined"]').click();
    await page.waitForTimeout(300);
    eq(
        'preview: back to one tile after switching to combined',
        [await previewTiles(), await preview.getAttribute('data-aura-device-preview')],
        [0, 'switch'],
    );
    if (process.env.AURA_SHOT_DIR) {
        await dlg.screenshot({ path: `${process.env.AURA_SHOT_DIR}/device-assist-back.png` });
    }
    // Placement per row: power from the header into the status row, shown there as a value.
    const powerSelect = dlg.locator('[data-suggestion-type="value"] [data-aura-device-placement]').first();
    eq(
        'placement: a reading offers tile, header, status row and badge',
        await powerSelect.locator('option').evaluateAll((os) => os.map((o) => o.value)),
        ['tile', 'header', 'status', 'marker'],
    );
    eq('placement: starts in the header', await powerSelect.inputValue(), 'header');
    eq('preview: no value in the status row yet', await preview.locator('[data-aura-status-value]').count(), 0);
    await powerSelect.selectOption('status');
    await preview.locator('[data-aura-status-value]').first().waitFor({ timeout: 5000 });
    eq('preview: power now a value in the status row', await preview.locator('[data-aura-status-value]').count(), 1);
    eq('still one tile', await result(), 'single');
    check(
        'the preview cannot be clicked',
        await preview
            .locator('[inert]')
            .count()
            .then((n) => n === 1),
    );
    if (process.env.AURA_SHOT_DIR) {
        await dlg.screenshot({ path: `${process.env.AURA_SHOT_DIR}/device-assist-preview.png` });
    }
    // As a badge on the corner: drawn in the preview, not clipped by its frame.
    await powerSelect.selectOption('marker');
    const badge = preview.locator('.aura-badge-corner').first();
    await badge.waitFor({ timeout: 5000 });
    check('preview: power as a corner badge', /W/.test(await badge.innerText()));
    const inside = await badge.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const f = el.closest('[data-aura-device-preview]').firstElementChild.getBoundingClientRect();
        return r.top >= f.top && r.right <= f.right;
    });
    check('… not cut off by the preview frame', inside);
    if (process.env.AURA_SHOT_DIR) {
        await dlg.screenshot({ path: `${process.env.AURA_SHOT_DIR}/device-assist-badge.png` });
    }
    await powerSelect.selectOption('header');
    // History (#1098): offered on the switch tile, drawn in the preview below the switch.
    const hist = dlg.locator('[data-aura-device-history]');
    eq('history offered once, on the switch tile', await hist.count(), 1);
    eq('history off by default', await hist.isChecked(), false);
    await hist.check();
    await preview.locator('[data-aura-cell-chart]').waitFor({ timeout: 5000 });
    eq(
        'preview: the power history below the switch',
        await preview.locator('[data-aura-cell-chart]').getAttribute('data-aura-cell-chart'),
        `${BSM}.7.POWER`,
    );
    if (process.env.AURA_SHOT_DIR) {
        await dlg.screenshot({ path: `${process.env.AURA_SHOT_DIR}/device-assist-history.png` });
    }
    await dlg.locator('[data-aura-device-insert]').click();
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
    // The inserted widget renders a tick after the dialog closes.
    await page
        .waitForFunction(
            () =>
                [...document.querySelectorAll('[data-aura-widget]')].some(
                    (el) => window.__auraShot.widgetConfig(el.dataset.auraWidget)?.title === 'FlurEG.Licht.Schalter',
                ),
            null,
            { timeout: 5000 },
        )
        .catch(() => {});
    const bsm = (await tabWidgets()).find((w) => w.title === 'FlurEG.Licht.Schalter');
    eq(
        'inserted: a switch with power and energy in the header',
        [bsm?.type, bsm?.options.headerItems?.map((h) => h.dp.split('.').pop())],
        ['switch', ['POWER', 'ENERGY_COUNTER']],
    );
    eq(
        'inserted: custom layout with the power history',
        [
            bsm?.layout,
            bsm?.options.customGrid?.cells
                .find((c) => c.type === 'widget')
                ?.chartDp?.split('.')
                .pop(),
        ],
        ['custom', 'POWER'],
    );
    const plain = SINGLE_PART;
    await openDialog();
    await dlg.locator('[data-aura-device-search]').fill('');
    await dlg.locator(`[data-device-id="${plain}"]`).click();
    await rows.first().waitFor({ timeout: 5000 });
    check(
        'a device with one part: the choice is greyed out with a reason',
        (await dlg.locator('[data-aura-device-mode="combined"]').isDisabled()) &&
            (await dlg.locator('[data-aura-device-mode-box] .aura-cfg-unavailable-reason').count()) === 1,
    );
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });

    // ── 4b. Add-on sensor: ticked only when it reports a value ────────────────
    const G3 = 'shelly.0.shelly1g3#e4b3233aedd4#1';
    await page.evaluate(
        (g3) =>
            window.__auraShot.mockServerState({ [`${g3}.Ext.temperature100C`]: 21.5, [`${g3}.Ext.humidity100`]: null }),
        G3,
    );
    await openDialog();
    await dlg.locator('[data-aura-device-search]').fill('Aussen');
    await dlg.locator(`[data-device-id="${G3}"]`).click();
    await rows.first().waitFor({ timeout: 5000 });
    await page
        .waitForFunction(
            () =>
                [...document.querySelectorAll('[data-aura-device-assist] [data-suggestion-key]')].filter((e) =>
                    /Zusatzsensor, (liefert|kein)/.test(e.textContent ?? ''),
                ).length === 2,
            null,
            { timeout: 5000 },
        )
        .catch(() => {});
    eq('add-on: temperature reports, humidity does not', await checked(), [true, true, false]);
    const addonText = await rows.evaluateAll((els) => els.map((e) => /kein Wert/.test(e.textContent ?? '')));
    eq('add-on: the row says which one reports nothing', addonText, [false, false, true]);
    await page.screenshot({ path: process.env.AURA_SHOT_OUT_ADDON ?? 'tools/tests/out/device-assist-addon.png' });
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });

    // ── 4c. Several devices at once ───────────────────────────────────────────
    // The G3's add-on is read at insert time (it was not opened): temperature reports.
    const PLUG = 'shelly.0.SHPLG-S#B2';
    await openDialog();
    const mark = (id) => dlg.locator(`[data-aura-device-mark="${id}"]`);
    await dlg.locator('[data-aura-device-search]').fill('Aussen');
    await mark(G3).check();
    await dlg.locator('[data-aura-device-search]').fill('Kühl');
    await mark(PLUG).check();
    await dlg.locator('[data-aura-device-search]').fill('');
    eq(
        'batch: two ticked, no device opened',
        [
            await dlg.locator('[data-aura-device-result]').getAttribute('data-aura-device-result'),
            await dlg.locator('[data-aura-device-insert]').innerText(),
        ],
        ['batch', '2 Geräte einfügen'],
    );
    await page.screenshot({ path: process.env.AURA_SHOT_OUT_BATCH ?? 'tools/tests/out/device-assist-batch.png' });
    await dlg.locator('[data-aura-device-insert]').click();
    await dlg.waitFor({ state: 'detached', timeout: 10000 });
    await page
        .waitForFunction(
            () =>
                ['Aussensteckdose', 'Kühlschrank'].every((title) =>
                    [...document.querySelectorAll('[data-aura-widget]')].some(
                        (el) => window.__auraShot.widgetConfig(el.dataset.auraWidget)?.title === title,
                    ),
                ),
            null,
            { timeout: 5000 },
        )
        .catch(() => {});
    const byTitle = async (title) => (await tabWidgets()).find((w) => w.title === title);
    const g3w = await byTitle('Aussensteckdose');
    eq(
        'batch: the G3 as a switch, the reporting add-on in its header',
        [g3w?.type, g3w?.options.headerItems?.map((h) => h.dp.split('.').pop())],
        ['switch', ['temperature100C']],
    );
    eq('batch: the plug as a switch', (await byTitle('Kühlschrank'))?.type, 'switch');
    await page.evaluate(() => window.__auraShot.mockServerState(false));

    await openDialog();
    await dlg.locator('[data-aura-device-search]').fill('shelly.0.SH');
    await dlg.locator('[data-aura-device-mark-all]').check();
    const shown = await dlg.locator('[data-aura-device-mark]:not([disabled])').count();
    eq(
        'select all shown: every listed device ticked, counted in the button',
        [
            await dlg.locator('[data-aura-device-mark]:checked').count(),
            await dlg.locator('[data-aura-device-insert]').innerText(),
        ],
        [shown, `${shown} Geräte einfügen`],
    );
    check('select all shown: more than one', shown > 1, String(shown));
    await dlg.locator('[data-aura-device-mark-all]').uncheck();
    eq('select all shown: unticked again', await dlg.locator('[data-aura-device-mark]:checked').count(), 0);
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });

    // ── 4d. "Vorschlag passt nicht": a report to copy, nothing sent ───────────
    await openDialog();
    await dlg.locator('[data-aura-device-search]').fill('FlurEG');
    await dlg.locator('[data-device-id="hm-rpc.1.000860C9A3A241"]').click();
    await rows.first().waitFor({ timeout: 5000 });
    await dlg.locator('[data-aura-device-report]').click();
    const reportBox = dlg.locator('[data-aura-device-report-text]');
    const reportReady = (re) =>
        page.waitForFunction(
            (src) => new RegExp(src).test(document.querySelector('[data-aura-device-report-text]')?.value ?? ''),
            re.source,
            { timeout: 10000 },
        );
    await reportReady(/\*\*Device:\*\*/);
    const reportText = await reportBox.inputValue();
    check(
        'report: shown with the device and its suggestions',
        /\*\*Device:\*\* hm-rpc/.test(reportText) && /- ✓ switch/.test(reportText),
    );
    check('report: no serial number', !reportText.includes('000860C9A3A241'));
    eq(
        'report: issue link',
        await dlg.locator('[data-aura-device-report-box] a').getAttribute('href'),
        'https://github.com/hdering/ioBroker.aura/issues/1098',
    );
    await page.screenshot({ path: process.env.AURA_SHOT_OUT_REPORT ?? 'tools/tests/out/device-assist-report.png' });
    await dlg.locator('[data-aura-device-report-scope="adapter"]').click();
    await reportReady(/\*\*Adapter:\*\* hm-rpc/);
    const adapterText = await reportBox.inputValue();
    check('report: whole adapter, one section per kind', /### Kind 1: /.test(adapterText), adapterText.slice(0, 400));
    check(
        'report: whole adapter, no serial numbers',
        !/hm-rpc\.1\.0/.test(adapterText) && !adapterText.includes('000860C9A3A241'),
    );
    await dlg.locator('[data-aura-device-report-values]').check();
    await reportReady(/\| value \|/);
    check('report: values column on request', (await reportBox.inputValue()).includes('| value |'));
    eq('report: nothing written', await dpWrites(), 0);
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });

    // Without a device: the adapter filter offers the export (unmatched devices cannot be picked).
    await openDialog();
    await dlg.locator('[data-aura-device-adapter]').selectOption('shelly.0');
    await dlg.locator('[data-aura-device-report]').click();
    await reportReady(/\*\*Adapter:\*\* shelly/);
    check('adapter filter: export without picking a device', true);
    await dlg.locator('[data-aura-device-adapter]').selectOption('');
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });

    // ── 5. Cached list, refresh on demand ──────────────────────────────────────
    const t0 = Date.now();
    await openDialog();
    check('reopened from the cache, no loading step', Date.now() - t0 < 2000, `${Date.now() - t0} ms`);
    check('count line names the load time', /·/.test(await dlg.locator('[data-aura-device-count]').innerText()));
    const refresh = dlg.locator('[data-aura-device-refresh]');
    await refresh.click();
    await page.waitForFunction(() => !document.querySelector('[data-aura-device-refresh]')?.disabled, null, {
        timeout: 20000,
    });
    eq('refresh: the list is back, all 18', (await listed()).length, 18);

    // ── 6. Unmatched devices: shown greyed out on request, not selectable ─────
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
