// Statusübersicht: category "Firmware-Updates" (#1070) in the rendered widget.
//
//   AURA_BASE=http://localhost:5174 node tools/tests/status-overview-update-ui.mjs
//
// Covers:
//   - default (catUpdate unset): no update rows, even with a pending update
//   - catUpdate: the pending devices are listed under "Firmware-Updates", the up-to-date one is not
//   - the row reads „Update verfügbar“ / „Update läuft“
/* global window, document */
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` - ${detail}` : ''}`);
};

// [datapoint, device name, room, type, value]
const DPS = [
    ['hm-rpc.1.000A1B2C3D4E5F.0.UPDATE_PENDING', 'Thermostat Bad', 'Bad', 'boolean', true],
    ['zigbee2mqtt.0.0x00158d0001.update.state', 'Bewegungsmelder Flur', 'Flur', 'string', 'updating'],
    ['shelly.0.SHSW-25#A1B2C3#1.firmware', 'Rollladen Küche', 'Küche', 'boolean', false],
    // Real datapoints from #1070: HmIP has a text state and a flag on channel 0 - one row.
    [
        'hm-rpc.0.000A18A98A9B04.0.FIRMWARE_UPDATE_STATE',
        'Stellantrieb Schlafzimmer',
        'Schlafzimmer',
        'string',
        'LIVE_NEW_FIRMWARE_AVAILABLE',
    ],
    ['hm-rpc.0.000A18A98A9B04.0.UPDATE_PENDING', 'Doppelzeile', 'Abstellraum', 'boolean', true],
    ['shelly.1.shellyplussmoke#2cbcbbf70918#1.firmware', 'Rauchmelder Dach', 'Dach', 'boolean', true],
];
const OBJECTS = {
    state: DPS.map(([id, name, , type]) => ({
        id,
        value: {
            _id: id,
            type: 'state',
            common: { name, role: 'indicator', type, read: true, write: false },
            native: {},
        },
    })),
    device: [],
    enum: DPS.map(([id, , room]) => ({
        id: `enum.rooms.${room}`,
        value: { _id: `enum.rooms.${room}`, type: 'enum', common: { name: room, members: [id] } },
    })),
};
const VALUES = Object.fromEntries(DPS.map(([id, , , , v]) => [id, v]));

const browser = await chromium.launch();
const pageErrors = [];

async function open(options) {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
    await page.evaluate(
        ([objects, values]) => {
            const s = window.__auraShot;
            s.captureWrites(true);
            s.mockObjectView(objects);
            s.mockServerState(values);
            s.mock(values);
        },
        [OBJECTS, VALUES],
    );
    await page.evaluate(
        (opts) =>
            window.__auraShot.showWidgets([
                {
                    id: 'w-upd',
                    type: 'statusoverview',
                    title: 'Status',
                    datapoint: '',
                    layout: 'default',
                    gridPos: { x: 0, y: 0, w: 8, h: 10 },
                    options: { catWindow: false, catLight: false, catUnreach: false, catAlarm: false, ...opts },
                },
            ]),
        options,
    );
    return { ctx, page };
}

const text = (page) => page.evaluate(() => document.querySelector('.react-grid-item')?.textContent ?? '');

// ── 1. default: category off ──
{
    const { ctx, page } = await open({});
    await page.waitForFunction(
        () => /in Ordnung/i.test(document.querySelector('.react-grid-item')?.textContent ?? ''),
        null,
        {
            timeout: 30000,
        },
    );
    const t = await text(page);
    check('off by default: no update rows', !t.includes('Update verfügbar') && !t.includes('Thermostat Bad'), t);
    await ctx.close();
}

// ── 2. switched on ──
{
    const { ctx, page } = await open({ catUpdate: true });
    await page.waitForFunction(
        () => (document.querySelector('.react-grid-item')?.textContent ?? '').includes('Update verfügbar'),
        null,
        { timeout: 30000 },
    );
    const t = await text(page);
    check('section heading "Firmware-Updates"', t.includes('Firmware-Updates'), t);
    check('pending HomeMatic device listed', t.includes('Thermostat Bad') && t.includes('Update verfügbar'), t);
    check('running zigbee2mqtt update listed', t.includes('Bewegungsmelder Flur') && t.includes('Update läuft'), t);
    check('up-to-date Shelly not listed', !t.includes('Rollladen Küche'), t);
    check('HmIP FIRMWARE_UPDATE_STATE listed', t.includes('Stellantrieb Schlafzimmer'), t);
    check('HmIP UPDATE_PENDING next to it is dropped', !t.includes('Doppelzeile'), t);
    check('pending Shelly listed', t.includes('Rauchmelder Dach'), t);
    await page.screenshot({ path: 'tools/tests/out/status-overview-update.png' });
    await ctx.close();
}

// ── 3. row action "Shelly: Firmware-Update starten": only on the Shelly row ──
{
    const preset = {
        label: 'Update',
        targetDp: '{id}update',
        value: 'true',
        categories: ['update'],
        idPattern: 'shelly.',
        confirm: true,
    };
    const { ctx, page } = await open({ catUpdate: true, rowActions: [preset] });
    await page.waitForFunction(
        () => (document.querySelector('.react-grid-item')?.textContent ?? '').includes('Rauchmelder Dach'),
        null,
        { timeout: 30000 },
    );
    const buttons = page.locator('.react-grid-item button', { hasText: /^Update$/ });
    check('exactly one "Update" button (the Shelly row)', (await buttons.count()) === 1, String(await buttons.count()));
    const rowText = await buttons
        .first()
        .evaluate((b) => b.closest('div.py-1, .aura-status-trow, .aura-status-row-2l')?.textContent ?? '');
    check('the button sits on the Shelly row', rowText.includes('Rauchmelder Dach'), rowText);
    await buttons.first().click();
    await page.locator('.react-grid-item button', { hasText: 'Wirklich?' }).click();
    await page.waitForTimeout(300);
    const writes = await page.evaluate(() => window.__auraShot.writes());
    check(
        'confirmed tap writes true to …firmwareupdate',
        JSON.stringify(writes).includes('shelly.1.shellyplussmoke#2cbcbbf70918#1.firmwareupdate'),
        JSON.stringify(writes),
    );
    await ctx.close();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} FAILED` : `\n${results.length}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
