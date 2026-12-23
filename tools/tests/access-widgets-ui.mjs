// ── Zugriffsschutz › Geschützte Widgets ──────────────────────────────────────
// The overview lists every widget with a PIN of its own — display, controls or
// the alarm keypad — says what the control PIN covers and how long it stays open,
// and jumps to the widget in the editor. Widgets without a PIN stay out.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/access-widgets-ui.mjs
//
// Runs on the screenshot harness (?shot=1); /api/aura is answered by a fake.

import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const W = (id, type, extra = {}) => ({
    id,
    type,
    title: id,
    datapoint: `x.${id}`,
    layout: 'default',
    gridPos: { x: 0, y: 0, w: 8, h: 4 },
    options: {},
    ...extra,
});
const LAYOUT = {
    id: 'l-acc',
    name: 'Acc',
    slug: 'acc',
    activeSectionId: 'sec1',
    sections: [
        {
            id: 'sec1',
            name: 'Haus',
            slug: 'haus',
            activeTabId: 't1',
            tabs: [
                {
                    id: 't1',
                    name: 'Garage',
                    slug: 'garage',
                    widgets: [
                        W('Tor', 'switch', {
                            options: { actionPin: { pinCode: 'pc_kids', actions: ['on'], windowSec: 15 } },
                        }),
                        W('Tresor', 'value', { pinCode: 'pc_guest', pin: '__aura_link__', pinRelock: 'session' }),
                        W('Licht', 'switch'),
                    ],
                },
                {
                    id: 't2',
                    name: 'Sicherheit',
                    slug: 'sicherheit',
                    widgets: [
                        W('Alarm', 'alarm', { options: { pinCheck: 'aura', pinCode: 'pc_kids' } }),
                        W('Rollo', 'shutter', { options: { actionPin: { pinCode: 'pc_guest', relock: 'each' } } }),
                    ],
                },
            ],
        },
    ],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.addInitScript(() => {
    localStorage.setItem(
        'aura-auth',
        JSON.stringify({ state: { token: 'faketoken', sessionActive: true }, version: 0 }),
    );
    const codes = { pc_kids: { name: 'Kinder', len: 4 }, pc_guest: { name: 'Gäste', len: 6 } };
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input.url;
        if (!url.includes('/api/aura/')) return realFetch(input, init);
        const send = (status, obj) =>
            Promise.resolve(
                new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } }),
            );
        if (url.endsWith('admin/status')) return send(200, { configured: true });
        if (url.endsWith('admin/session')) return send(200, { ok: true });
        if (url.endsWith('vault/codes')) return send(200, { codes, views: {} });
        if (url.endsWith('/vault')) return send(200, { sections: {} });
        return send(404, { error: 'unknown endpoint' });
    };
});
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
    await page.goto(`${BASE}/?shot=1#/admin/editor`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 40000 });
    await page.evaluate((l) => window.__auraShot.seed({ layouts: [l] }), LAYOUT);
    await page.evaluate(
        (views) => window.__auraShot.popupViews(views),
        [
            {
                id: 'pv-door',
                name: 'Haustür',
                createdAt: 1,
                widgets: [
                    W('Öffner', 'button', { options: { actionPin: { pinCode: 'pc_kids', relock: 'session' } } }),
                    W('Klingel', 'value'),
                ],
            },
        ],
    );
    await page.waitForTimeout(600);
    await page.evaluate(() => {
        location.hash = '#/admin/access';
    });
    // Zugriffsschutz shows one part at a time (menu on the left).
    await page.locator('[data-aura-access-pane="widgets"] button').click();
    const card = page.locator('[data-testid="access-widgets"]');
    await card.waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);

    const rowIds = await card
        .locator('[data-testid^="access-widget-"]')
        .evaluateAll((els) =>
            els
                .map((e) => e.getAttribute('data-testid'))
                .filter((id) => !id.endsWith('-view') && !id.endsWith('-controls')),
        );
    eq('every widget with a PIN, in dashboard order — none without', rowIds, [
        'access-widget-Tor',
        'access-widget-Tresor',
        'access-widget-Alarm',
        'access-widget-Rollo',
        'access-widget-Öffner',
    ]);

    const cell = (id, part) =>
        card.locator(`[data-testid="access-widget-${id}"] [data-testid="access-widget-${part}"]`);
    const text = async (id, part) => (await cell(id, part).innerText()).replace(/\s+/g, ' ').trim();

    const tor = await text('Tor', 'controls');
    check('control PIN: its name', tor.includes('Kinder'), tor);
    check('… only the chosen action', tor.includes('Einschalten') && !tor.includes('Ausschalten'), tor);
    check('… and how long it stays open', tor.includes('15 s'), tor);
    eq('… no display PIN', await text('Tor', 'view'), '–');

    const tresor = await text('Tresor', 'view');
    check('display PIN: its name', tresor.includes('Gäste'), tresor);
    check('… kept open until reload', tresor.includes('Bis zum Neuladen'), tresor);
    eq('… no control PIN', await text('Tresor', 'controls'), '–');

    const alarm = await text('Alarm', 'controls');
    check('alarm keypad on an Aura PIN', alarm.includes('Kinder') && alarm.includes('Unscharf'), alarm);

    const rollo = await text('Rollo', 'controls');
    check('all actions + ask every time', rollo.includes('Alle Aktionen') && rollo.includes('Jedes Mal'), rollo);

    const where = (await card.locator('[data-testid="access-widget-Rollo"]').innerText()).replace(/\s+/g, ' ');
    check('the row says where the widget is', where.includes('Haus › Sicherheit'), where);

    const door = (await card.locator('[data-testid="access-widget-Öffner"]').innerText()).replace(/\s+/g, ' ');
    check('a popup widget: where it is', door.includes('Popup › Haustür'), door);
    check('… and its control PIN', door.includes('Kinder') && door.includes('Bis zum Neuladen'), door);
    await page.locator('[data-aura-access-pane="codes"] button').click();
    const kidsChips = await page.locator('[data-testid="access-code-pc_kids"]').innerText();
    await page.locator('[data-aura-access-pane="widgets"] button').click();
    check('the PIN list names the popup widget too', kidsChips.includes('Popup › Haustür › Öffner'), kidsChips);

    await card.locator('[data-testid="access-widget-Öffner"] button').click();
    await page.waitForTimeout(500);
    eq(
        'the button of a popup widget opens the popup editor',
        await page.evaluate(() => decodeURIComponent(location.hash)),
        '#/admin/popups/pv-door',
    );
    await page.evaluate(() => {
        location.hash = '#/admin/access';
    });
    await card.waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);

    await card.locator('[data-testid="access-widget-Rollo"] button').click();
    await page.waitForTimeout(500);
    const hash = await page.evaluate(() => decodeURIComponent(location.hash));
    check(
        'the button jumps to the widget in the editor',
        hash.startsWith('#/admin/editor?') && hash.includes('tab=t2') && hash.includes('focus=Rollo'),
        hash,
    );
    if (process.env.SHOT) {
        await page.evaluate(() => {
            location.hash = '#/admin/access';
        });
        await card.waitFor({ timeout: 10000 });
        await page.waitForTimeout(400);
        await card.screenshot({ path: process.env.SHOT });
    }
} finally {
    check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
    await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\naccess-widgets-ui: ${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
