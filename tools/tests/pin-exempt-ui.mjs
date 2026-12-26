// Exemptions from a named PIN (#1100) in the browser: an exempt device or user gets
// into a tab, a widget and its controls without the keypad and sees no padlock;
// everybody else is asked as before. Plus the admin side: trust, exempt, revoke.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --host 127.0.0.1 --port 5241
//   AURA_BASE=http://127.0.0.1:5241 node tools/tests/pin-exempt-ui.mjs
//
// Runs on the screenshot harness (?shot=1); /api/aura is answered by the test. The
// server side is covered by pin-exempt-api.mjs.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const DP = 'aura-selftest.0.pin-exempt.door';
const results = [];
const check = (name, ok, detail = '') => {
    results.push(ok);
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const gridPos = { x: 0, y: 0, w: 8, h: 4 };
const door = {
    id: 'w-door',
    type: 'switch',
    title: 'Garagentor',
    datapoint: DP,
    gridPos,
    options: { actionPin: { pinCode: 'garage' } },
};
const stub = { id: 'w-stub', type: 'switch', title: '', datapoint: '', gridPos: { ...gridPos, y: 5 } };
const LAYOUT = {
    id: 'l-ex',
    name: 'Ex',
    slug: 'ex',
    activeSectionId: 's1',
    sections: [
        {
            id: 's1',
            name: 'Haus',
            slug: 'haus',
            activeTabId: 't1',
            tabs: [
                {
                    id: 't1',
                    name: 'Start',
                    slug: 'start',
                    widgets: [door, { ...stub, pinProtected: true, pinLength: 4, pinCode: 'garage' }],
                },
                {
                    id: 't2',
                    name: 'Technik',
                    slug: 'technik',
                    pinProtected: true,
                    pinLength: 4,
                    pinCode: 'garage',
                    widgets: [],
                },
            ],
        },
    ],
};
const CONTENT = {
    'widget:w-stub': { ...stub, title: 'Tresorlicht', datapoint: `${DP}2` },
    'tab:s1:t2': { widgets: [{ id: 'w-t', type: 'switch', title: 'HEIZKELLER', datapoint: '', gridPos }] },
};

const browser = await chromium.launch();
const pageErrors = [];
const json = (r, status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** The dashboard as a viewer with these exemptions meets it; `me.exempt` may change later. */
async function frontend(exempt) {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    const me = { user: null, groups: [], all: false, readOnly: false, startLayout: null, mode: 'both', exempt };
    const opened = [];
    await page.route('**/api/aura/**', (r) => {
        const route = new URL(r.request().url()).pathname.split('/api/aura/')[1];
        const body = JSON.parse(r.request().postData() || '{}');
        if (route === 'access/me') return json(r, 200, me);
        if (route === 'access/content') return json(r, 200, { entries: {} });
        if (route === 'pin/codes') return json(r, 200, { codes: { garage: { len: 4 } } });
        if (route === 'pin/open') {
            opened.push(body.key);
            return me.exempt.includes('garage')
                ? json(r, 200, { content: CONTENT[body.key], pinRelock: 'leave', unlockToken: 'x' })
                : json(r, 403, { error: 'pin required' });
        }
        return json(r, 404, { error: 'unknown endpoint' });
    });
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 40000 });
    await page.evaluate(
        ([l, dp]) => {
            window.__auraShot.captureWrites(true);
            window.__auraShot.mock({ [dp]: false, [`${dp}2`]: false });
            window.__auraShot.seed({ layouts: [l] });
        },
        [LAYOUT, DP],
    );
    const answered = page.waitForResponse((r) => r.url().endsWith('access/content'), { timeout: 10000 });
    await page.evaluate(() => {
        location.hash = '#/view/ex/tab/start';
        window.__auraShot.simulateReconnect({});
    });
    await answered;
    await page.locator('.aura-widget-w-door').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    const press = async () => {
        await page.locator('.aura-widget-w-door button').first().click();
        await page.waitForTimeout(400);
    };
    const go = async (tab) => {
        await page.evaluate((t) => (location.hash = `#/view/ex/tab/${t}`), tab);
        await page.waitForTimeout(700);
    };
    return { ctx, page, me, opened, press, go };
}
const keypad = (page) => page.locator('[data-testid="action-pin-modal"]').count();
const writes = (page) => page.evaluate(() => window.__auraShot.writes(false).map((w) => w.id));

async function exemptViewer() {
    const { ctx, page, opened, press, go } = await frontend(['garage']);
    const text = () => page.locator('body').innerText();
    eq('exempt: no padlock on the controls', await page.locator('[data-action-pin-lock]').count(), 0);
    eq('exempt: the hidden widget is open', await page.locator('[data-widget-pin-locked]').count(), 0);
    check('exempt: … with its content', (await text()).includes('Tresorlicht'));
    await press();
    eq('exempt: a press asks nothing', await keypad(page), 0);
    check('exempt: … and writes', (await writes(page)).includes(DP));
    await go('technik');
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-tab.png` });
    check('exempt: the PIN tab shows its content', (await text()).includes('HEIZKELLER'));
    check('exempt: opened through pin/open', opened.includes('tab:s1:t2'), JSON.stringify(opened));
    await ctx.close();
}

async function otherViewer() {
    const { ctx, page, opened, press, go } = await frontend([]);
    eq('others: padlock on the controls', await page.locator('[data-action-pin-lock="closed"]').count(), 1);
    eq('others: the hidden widget stays a tile', await page.locator('[data-widget-pin-locked]').count(), 1);
    await press();
    eq('others: a press opens the keypad', await keypad(page), 1);
    eq('others: nothing is written', await writes(page), []);
    await page.keyboard.press('Escape');
    await go('technik');
    check('others: the PIN tab stays closed', !(await page.locator('body').innerText()).includes('HEIZKELLER'));
    eq('others: never asks to open without a PIN', opened, []);
    await ctx.close();
}

async function admin() {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, locale: 'de-DE' });
    await ctx.addInitScript(() => {
        localStorage.setItem(
            'aura-auth',
            JSON.stringify({ state: { token: 'faketoken', sessionActive: true }, version: 0 }),
        );
        sessionStorage.setItem('aura-access-pane', 'devices');
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    const state = {
        mode: 'pin',
        codes: { garage: { name: 'Garage', len: 4, exempt: { groups: ['eltern'] } } },
        views: {},
        devices: { d1: { name: 'Handy Ben', created: Date.now(), lastSeen: Date.now(), client: 'ben' } },
        thisDevice: null,
    };
    const trusted = [];
    await page.route('**/api/aura/**', (r) => {
        const route = new URL(r.request().url()).pathname.split('/api/aura/')[1];
        const body = JSON.parse(r.request().postData() || '{}');
        if (route === 'admin/status') return json(r, 200, { configured: true, mode: state.mode });
        if (route === 'admin/session') return json(r, 200, { ok: true });
        if (route === 'vault') return json(r, 200, { sections: {} });
        if (route === 'access/admin')
            return json(r, 200, {
                principals: {
                    users: [{ id: 'anna', name: 'Anna', enabled: true }],
                    groups: [{ id: 'eltern', name: 'Eltern', members: ['anna'], stateWrite: true }],
                },
                settings: {},
                mode: state.mode,
                login: { user: null, admin: false },
            });
        if (route === 'vault/codes') {
            if (r.request().method() === 'GET') return json(r, 200, state);
            const c = state.codes[body.id];
            if (body.exempt) c.exempt = body.exempt;
            return json(r, 200, { id: body.id, ...c });
        }
        if (route === 'device/trust') {
            trusted.push(body);
            const now = Date.now();
            if (body.client) {
                const id = `d-${body.client}`;
                state.devices[id] = { name: body.name, created: now, client: body.client, pending: 'waiting' };
                return json(r, 200, { id });
            }
            state.devices.d2 = { name: body.name, created: now, lastSeen: now };
            state.thisDevice = 'd2';
            return json(r, 200, { id: 'd2' });
        }
        if (route === 'device/revoke') {
            delete state.devices[body.id];
            return json(r, 200, { id: body.id, removed: true });
        }
        return json(r, 404, { error: 'unknown endpoint' });
    });
    await page.goto(`${BASE}/?shot=1#/admin/editor`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 40000 });
    await page.evaluate((l) => {
        const names = { ben: 'Handy Ben', kueche: 'Tablet Küche', flur: 'Tablet Flur' };
        const shot = window.__auraShot;
        shot.mockObjectView({ channel: Object.keys(names).map((c) => ({ id: `aura.0.clients.${c}`, value: {} })) });
        const info = {};
        Object.entries(names).forEach(([c, n], i) => {
            info[`aura.0.clients.${c}.info.name`] = n;
            info[`aura.0.clients.${c}.info.lastSeen`] = Date.now() - i * 3600_000;
        });
        shot.mockServerState(info);
        shot.seed({ layouts: [l] });
    }, LAYOUT);
    await page.evaluate(() => (location.hash = '#/admin/access'));
    const card = page.locator('[data-testid="access-devices"]');
    await card.waitFor({ timeout: 10000 });
    await page.locator('[data-testid="access-device-d1"]').waitFor({ timeout: 10000 });
    const pick = card.locator('select');
    await pick.locator('option[value="kueche"]').waitFor({ state: 'attached', timeout: 5000 });
    const offered = await pick.locator('option').allInnerTexts();
    const at = (name) => offered.findIndex((o) => o.startsWith(name));
    check('admin: connected devices are on offer', at('Tablet Flur') > 0, JSON.stringify(offered));
    check('admin: … the latest visitor first', at('Tablet Küche') < at('Tablet Flur'), JSON.stringify(offered));
    check('admin: … with its last visit', /^Tablet Küche – zuletzt .*\d:\d\d$/.test(offered[at('Tablet Küche')] ?? ''));
    check('admin: … without the trusted one', at('Handy Ben') < 0, JSON.stringify(offered));
    await pick.selectOption('kueche');
    const kitchen = page.locator('[data-testid="access-device-d-kueche"]');
    await kitchen.waitFor({ timeout: 5000 });
    eq('admin: a picked device goes by its client id', trusted[0], { name: 'Tablet Küche', client: 'kueche' });
    check('admin: it waits for the device', (await kitchen.innerText()).includes('wartet auf das Gerät'));
    if (process.env.SHOT)
        await page.locator('[data-testid="access-detail"]').screenshot({ path: `${process.env.SHOT}-waiting.png` });
    Object.assign(state.devices['d-kueche'], { pending: undefined, lastSeen: Date.now() });
    await kitchen.getByText('wartet auf das Gerät').waitFor({ state: 'detached', timeout: 9000 });
    check('admin: once it was there, the list follows', (await kitchen.innerText()).includes('zuletzt'));
    const ownOption = pick.locator('option', { hasText: '(Dieses Gerät)' });
    await pick.selectOption(await ownOption.getAttribute('value'));
    const mine = page.locator('[data-testid="access-device-d2"]');
    await mine.waitFor({ timeout: 5000 });
    check('admin: the trusted browser is marked', (await mine.innerText()).includes('Dieses Gerät'));
    check('admin: this browser is trusted at once', !('client' in trusted[1]), JSON.stringify(trusted[1]));
    eq('admin: no second offer to trust it', await ownOption.count(), 0);

    await page.locator('[data-aura-access-pane="codes"] button').first().click();
    const row = page.locator('[data-testid="access-exempt-garage"]');
    await row.locator('select').selectOption('device:d2');
    await row.locator('[data-exempt="device:d2"]').waitFor({ timeout: 5000 });
    eq('admin: the device joins, the group stays', state.codes.garage.exempt, {
        devices: ['d2'],
        groups: ['eltern'],
        users: [],
    });
    eq(
        'admin: PIN only - the group is struck through',
        await row.locator('[data-exempt="group:eltern"][data-off]').count(),
        1,
    );
    const people = row.locator('option[value^="user:"], option[value^="group:"]');
    eq('admin: PIN only - no groups or users in the list', await people.count(), 0);
    check(
        'admin: PIN only - one grey line says when they are',
        await row.locator('option', { hasText: 'Gruppen und Benutzer: nur bei' }).isDisabled(),
    );
    if (process.env.SHOT)
        await page.locator('[data-testid="access-detail"]').screenshot({ path: `${process.env.SHOT}-codes.png` });
    await row.locator('select').selectOption('client:flur');
    await row.locator('[data-exempt="device:d-flur"]').waitFor({ timeout: 5000 });
    eq('admin: a connected device joins in one step', state.codes.garage.exempt.devices, ['d2', 'd-flur']);
    await row.locator('[data-exempt="group:eltern"] button').click();
    await row.locator('[data-exempt="group:eltern"]').waitFor({ state: 'detached', timeout: 5000 });
    eq('admin: a chip is removed', state.codes.garage.exempt.groups, []);

    await page.locator('[data-aura-access-pane="devices"] button').first().click();
    check('admin: the device names its PIN', (await mine.innerText()).includes('Garage'));
    if (process.env.SHOT)
        await page.locator('[data-testid="access-detail"]').screenshot({ path: `${process.env.SHOT}-devices.png` });
    await page.locator('[data-testid="access-device-d1"]').getByTitle('Vertrauen entziehen').click();
    await page.locator('[data-testid="access-device-d1"]').waitFor({ state: 'detached', timeout: 5000 });
    check('admin: a revoked device is gone', !state.devices.d1);

    // With ioBroker users in play they can be chosen.
    state.mode = 'both';
    await page.evaluate(() => (location.hash = '#/admin/editor'));
    await card.waitFor({ state: 'detached', timeout: 5000 });
    await page.evaluate(() => (location.hash = '#/admin/access'));
    await page.locator('[data-aura-access-pane="codes"] button').first().click();
    await row.locator('option[value="user:anna"]').waitFor({ state: 'attached', timeout: 5000 });
    await row.locator('select').selectOption('group:eltern');
    await row.locator('[data-exempt="group:eltern"]').waitFor({ timeout: 5000 });
    eq('admin: both - a group can be chosen', state.codes.garage.exempt.groups, ['eltern']);
    await ctx.close();
}

for (const [name, r] of Object.entries({ exemptViewer, otherViewer, admin }).map(([n, f]) => [n, f()]))
    await r.catch((e) => check(`${name} ran through`, false, e.message));
eq('no page errors', pageErrors, []);
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\npin-exempt-ui: ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
