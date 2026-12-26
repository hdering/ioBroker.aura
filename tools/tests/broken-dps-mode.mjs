// Health card "widget references to missing DPs" vs. the `{mode}` placeholder of
// the air-control widget (#701). The Daikin profile stores mode-dependent ids
// with a literal `{mode}` that the widget fills live; the check used to probe the
// literal id, which never exists, and flagged every such field as missing.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/broken-dps-mode.mjs
//
// Now a `{mode}` id is probed once per mode slug and only reported when no
// variant exists. Device A owns the "cooling" variants, device B owns none.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const SLUGS = ['fanOnly', 'heating', 'cooling', 'auto', 'dry'];
const REL = 'climateControl.temperatureControl.operationModes.{mode}.setpoints.roomTemperature';
const ROOT_A = 'daikin-cloud.0.dev-a';
const ROOT_B = 'daikin-cloud.0.dev-b';

const CHIP_URL = 'http://192.0.2.25/YamahaExtendedControl/v1/main/setInput?input=server';

const withMode = (root, slug) => `${root}.${REL}`.replace('{mode}', slug);
const MISSING = [
    ...SLUGS.filter((s) => s !== 'cooling').map((s) => withMode(ROOT_A, s)),
    ...SLUGS.map((s) => withMode(ROOT_B, s)),
    // What the old check asked for — must no longer decide anything.
    `${ROOT_A}.${REL}`,
    `${ROOT_B}.${REL}`,
    // Row-action templates of the status overview (#1008) — never real ids.
    '{id}',
    '0_userdata.0.{device}.reminder',
    // A separator row's synthetic id and a URL in a chip (forum, v1.20.1) — an
    // adapter that is asked reports them missing; the check must not ask.
    'divider:1',
    CHIP_URL,
    // Condition/badge sources (#1133) — resolved from the widget, never real ids.
    '{dp}',
    '{list}',
    '{list:any}',
    '{list:count}',
];

const widget = (id, root, deviceType) => ({
    id,
    type: 'aircontrol',
    title: id,
    layout: 'default',
    gridPos: { x: 0, y: 0, w: 10, h: 8 },
    options: { deviceType, targetTempDp: `${root}.${REL}` },
});

const LAYOUT = {
    id: 'l-mode',
    name: 'Mode',
    slug: 'mode',
    activeSectionId: 'sec',
    sections: [
        {
            id: 'sec',
            name: 'Test',
            slug: 'test',
            activeTabId: 'tab',
            tabs: [
                {
                    id: 'tab',
                    name: 'Tab',
                    slug: 'tab',
                    widgets: [
                        widget('dev-a', ROOT_A, 'daikin-cloud'),
                        widget('dev-b', ROOT_B, 'daikin-cloud'),
                        // No profile named: falls back to the slugs of every profile.
                        widget('dev-b-custom', ROOT_B, 'custom'),
                        // Status overview row actions write to `{id}` & co., filled per row (#1008).
                        {
                            id: 'status',
                            type: 'statusoverview',
                            title: 'status',
                            layout: 'default',
                            gridPos: { x: 0, y: 8, w: 10, h: 8 },
                            options: {
                                rowActions: [
                                    { label: 'Aus', targetDp: '{id}', value: 'false' },
                                    { label: 'Mark', targetDp: '0_userdata.0.{device}.reminder', value: '1' },
                                ],
                            },
                        },
                        // Static list with a separator row: `divider:1` is no datapoint.
                        {
                            id: 'list-div',
                            type: 'list',
                            title: 'list-div',
                            layout: 'default',
                            gridPos: { x: 0, y: 16, w: 10, h: 6 },
                            options: { entries: [{ id: 'divider:1', divider: true }] },
                        },
                        // Conditions and badges fed by the widget itself or its list entries (#1133).
                        {
                            id: 'list-cond',
                            type: 'autolist',
                            title: 'list-cond',
                            layout: 'default',
                            gridPos: { x: 10, y: 0, w: 10, h: 6 },
                            options: {
                                entries: [],
                                conditions: ['{list:any}', '{list}', '{dp}'].map((datapoint, i) => ({
                                    id: `c${i}`,
                                    logic: 'AND',
                                    clauses: [{ datapoint, operator: '==', value: 'true' }],
                                    style: {},
                                })),
                                badges: [{ id: 'b1', dp: '{list:count}' }],
                            },
                        },
                        // Frame chip whose write DP holds a URL: reported, but as a URL.
                        {
                            id: 'url-chip',
                            type: 'mediaplayer',
                            title: 'url-chip',
                            layout: 'default',
                            gridPos: { x: 0, y: 22, w: 4, h: 2 },
                            options: { chips: [{ id: 'c1', label: 'Server', dp: CHIP_URL }] },
                        },
                    ],
                },
            ],
        },
    ],
};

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
        ({ layout, missing }) => {
            window.location.hash = '#/';
            window.__auraShot.healthChecks(true);
            window.__auraShot.seed({ layouts: [layout] });
            window.__auraShot.mockSendTo({
                listTimers: { ok: true, items: [] },
                listLists: { ok: true, items: [] },
                listPanels: { ok: true, items: [] },
                checkDps: { ok: true, missing },
            });
            window.__auraShot.mockObjectView({});
        },
        { layout: LAYOUT, missing: MISSING },
    );
    await page.waitForTimeout(150);
    await page.evaluate(() => {
        window.location.hash = '#/admin';
    });
    await page.locator('[data-aura-health="broken"]').waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(600);

    const rows = await page.locator('[data-aura-broken-row]').allInnerTexts();
    // Row text starts with the widget title, directly followed by "· <type>".
    const has = (id) => rows.some((r) => r.split('·')[0].trim() === id);
    check('three references reported', rows.length === 3, JSON.stringify(rows));
    check('device A (owns the cooling setpoint) is not reported', !has('dev-a'), JSON.stringify(rows));
    check('device B (no variant at all) is reported', has('dev-b'), JSON.stringify(rows));
    check('device B without a profile is reported too', has('dev-b-custom'), JSON.stringify(rows));
    check(
        'the row shows the id as configured, with {mode}',
        rows.filter((r) => !r.startsWith('url-chip')).every((r) => r.includes('{mode}')),
        JSON.stringify(rows),
    );
    check('status overview row-action placeholders are not reported', !has('status'), JSON.stringify(rows));
    check('list separator row is not reported', !has('list-div'), JSON.stringify(rows));
    check('condition and badge source tokens are not reported', !has('list-cond'), JSON.stringify(rows));
    check('URL in a chip is reported', has('url-chip'), JSON.stringify(rows));
    const kinds = await page
        .locator('[data-aura-broken-kind]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-aura-broken-kind')));
    check(
        'URL row is marked as url, the rest as missing',
        kinds.filter((k) => k === 'url').length === 1 && kinds.filter((k) => k === 'missing').length === 2,
        JSON.stringify(kinds),
    );
    check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
} finally {
    await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
