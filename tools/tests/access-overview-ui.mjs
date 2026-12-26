// ── Zugriffsschutz › Übersicht ───────────────────────────────────────────────
// One list of everything that is restricted: sections, tabs and widgets with a
// view PIN, a control PIN or a rule „Sichtbar für“, grouped by layout, with
// counts; what the chosen mode does not run is struck through; a click on a
// name opens the part of the page where it is set.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/access-overview-ui.mjs
//
// Runs on the screenshot harness (?shot=1); /api/aura is answered by a fake.

import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const MODE = process.env.MODE ?? 'both';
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
    name: 'Haus',
    slug: 'haus',
    activeSectionId: 'sec1',
    sections: [
        {
            id: 'sec1',
            name: 'Wohnen',
            slug: 'wohnen',
            activeTabId: 't1',
            access: { groups: ['eltern'] },
            tabs: [
                {
                    id: 't1',
                    name: 'Garage',
                    slug: 'garage',
                    pinCode: 'pc_kids',
                    pin: '__aura_link__',
                    widgets: [
                        W('Tor', 'switch', { options: { actionPin: { pinCode: 'pc_kids', actions: ['on'] } } }),
                        W('Kamera', 'value', { access: { users: ['mama'] } }),
                        W('Licht', 'switch'),
                    ],
                },
                { id: 't2', name: 'Offen', slug: 'offen', widgets: [W('Temp', 'value')] },
            ],
        },
        {
            id: 'sec2',
            name: 'Keller',
            slug: 'keller',
            activeTabId: 't3',
            pinCode: 'pc_guest',
            pin: '__aura_link__',
            tabs: [{ id: 't3', name: 'Heizung', slug: 'heizung', widgets: [] }],
        },
        {
            id: 'sec3',
            name: 'Frei',
            slug: 'frei',
            activeTabId: 't4',
            tabs: [{ id: 't4', name: 'Alles', slug: 'alles', widgets: [W('Uhr', 'value')] }],
        },
    ],
};

const LAYOUT2 = {
    id: 'l-two',
    name: 'Garten',
    slug: 'garten',
    activeSectionId: 'sec9',
    sections: [
        {
            id: 'sec9',
            name: 'Pool',
            slug: 'pool',
            activeTabId: 't9',
            access: { groups: ['eltern'] },
            tabs: [{ id: 't9', name: 'Technik', slug: 'technik', widgets: [] }],
        },
    ],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.addInitScript((mode) => {
    localStorage.setItem(
        'aura-auth',
        JSON.stringify({ state: { token: 'faketoken', sessionActive: true }, version: 0 }),
    );
    sessionStorage.removeItem('aura-access-pane');
    const codes = { pc_kids: { name: 'Kinder', len: 4 }, pc_guest: { name: 'Gäste', len: 6 } };
    const principals = {
        users: [
            { id: 'mama', name: 'Mama' },
            { id: 'read', name: 'read' },
        ],
        groups: [{ id: 'eltern', name: 'Eltern', members: ['mama'], stateWrite: true }],
    };
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input.url;
        if (!url.includes('/api/aura/')) return realFetch(input, init);
        const send = (status, obj) =>
            Promise.resolve(
                new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } }),
            );
        if (url.endsWith('admin/status')) return send(200, { configured: true, mode });
        if (url.endsWith('admin/session')) return send(200, { ok: true });
        if (url.endsWith('vault/codes')) return send(200, { codes, views: {} });
        if (url.endsWith('/vault')) return send(200, { sections: {} });
        if (url.endsWith('access/admin'))
            return send(200, { principals, settings: {}, mode, login: { user: 'admin', admin: true } });
        return send(404, { error: 'unknown endpoint' });
    };
}, MODE);
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
    await page.goto(`${BASE}/?shot=1#/admin/editor`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 40000 });
    await page.evaluate((l) => window.__auraShot.seed({ layouts: l }), [LAYOUT, LAYOUT2]);
    await page.waitForTimeout(600);
    await page.evaluate(() => {
        location.hash = '#/admin/access';
    });
    const card = page.locator('[data-testid="access-overview"]');
    await card.waitFor({ timeout: 10000 });
    check('the overview is the first part shown', true);
    await page.waitForTimeout(300);
    const lockToggle = await page.locator('[data-aura-show-locked]').count();
    check(
        '„Gesperrtes mit Schloss zeigen“ only where rules apply',
        MODE === 'pin' ? lockToggle === 0 : lockToggle === 1,
    );
    eq('no login hint while the web instance is unknown', await page.locator('[data-aura-web-login-hint]').count(), 0);
    if (process.env.SHOT3) await page.locator('[data-testid="access-detail"]').screenshot({ path: process.env.SHOT3 });
    await page.waitForTimeout(500);

    const ids = await card
        .locator('[data-testid^="access-overview-"]')
        .evaluateAll((els) =>
            els.map((e) => e.getAttribute('data-testid')).filter((id) => /^access-overview-[stw]:/.test(id)),
        );
    eq('only restricted nodes, in dashboard order', ids, [
        'access-overview-s:sec1',
        'access-overview-t:sec1:t1',
        'access-overview-w:Wohnen › Garage:Tor',
        'access-overview-w:Wohnen › Garage:Kamera',
        'access-overview-s:sec2',
        'access-overview-s:sec9',
    ]);
    const summary = (await card.locator('[data-testid="access-overview-summary"]').innerText()).replace(/\s+/g, ' ');
    check(
        'counts per kind',
        summary.includes('Alle 6') &&
            summary.includes('Bereiche 3') &&
            summary.includes('Tabs 1') &&
            summary.includes('Widgets 2'),
        summary,
    );
    const row = (key) => card.locator(`[data-testid="access-overview-${key}"]`);
    check('section rule names the group', (await row('s:sec1').innerText()).includes('Eltern'));
    check('tab PIN by its name', (await row('t:sec1:t1').innerText()).includes('Kinder'));
    check('widget rule names the user', (await row('w:Wohnen › Garage:Kamera').innerText()).includes('Mama'));
    const offCount = await card.locator('[data-off]').count();
    if (MODE === 'both') eq('nothing struck through in „Beides“', offCount, 0);
    if (MODE === 'iobroker') eq('view PINs struck through, action PIN not', offCount, 2);
    if (MODE === 'pin') eq('rules struck through', offCount, 3);

    if (process.env.SHOT) await card.screenshot({ path: process.env.SHOT });

    // ── filters ──
    const shownIds = () =>
        card
            .locator('[data-testid^="access-overview-"]')
            .evaluateAll((els) =>
                els.map((e) => e.getAttribute('data-testid')).filter((id) => /^access-overview-[stw]:/.test(id)),
            );
    await card.locator('[data-kind="widget"]').click();
    eq('only widgets', await shownIds(), [
        'access-overview-w:Wohnen › Garage:Tor',
        'access-overview-w:Wohnen › Garage:Kamera',
    ]);
    await card.locator('[data-kind="section"]').click();
    eq('only sections', await shownIds(), [
        'access-overview-s:sec1',
        'access-overview-s:sec2',
        'access-overview-s:sec9',
    ]);
    await card.locator('[data-kind="all"]').click();
    await card.locator('[data-testid="access-overview-who"]').selectOption('user:mama');
    eq('user Mama: directly and through group Eltern', await shownIds(), [
        'access-overview-s:sec1',
        'access-overview-w:Wohnen › Garage:Kamera',
        'access-overview-s:sec9',
    ]);
    await card.locator('[data-testid="access-overview-who"]').selectOption('user:read');
    check('user read: nothing granted', (await card.locator('[data-testid="access-overview-empty"]').count()) === 1);
    await card.locator('[data-testid="access-overview-who"]').selectOption('group:eltern');
    eq('group Eltern', await shownIds(), ['access-overview-s:sec1', 'access-overview-s:sec9']);
    await card.locator('[data-testid="access-overview-where"]').selectOption('l:l-two');
    eq('layout filter with group Eltern', await shownIds(), ['access-overview-s:sec9']);
    await card.getByRole('button', { name: 'Filter zurücksetzen' }).click();
    eq('reset shows everything again', (await shownIds()).length, 6);
    if (process.env.SHOT2) {
        await card.locator('[data-kind="widget"]').click();
        await card.screenshot({ path: process.env.SHOT2 });
        await card.locator('[data-kind="all"]').click();
    }

    await row('s:sec2').locator('button').first().click();
    await page.locator('[data-testid="access-views"]').waitFor({ timeout: 5000 });
    check('a section PIN opens „PINs für Bereiche/Layouts“', true);
    await page.locator('[data-aura-access-pane="overview"] button').click();
    await row('w:Wohnen › Garage:Kamera').locator('button').first().click();
    await page.locator('[data-testid="access-visibility"]').waitFor({ timeout: 5000 });
    check('a widget rule opens „Sichtbar für“', true);
    await page.locator('[data-aura-access-pane="overview"] button').click();
    await row('w:Wohnen › Garage:Tor').locator('button').last().click();
    await page.waitForTimeout(500);
    const hash = await page.evaluate(() => decodeURIComponent(location.hash));
    check('the arrow jumps to the widget in the editor', hash.includes('tab=t1') && hash.includes('focus=Tor'), hash);
} finally {
    check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
    await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\naccess-overview-ui: ${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
