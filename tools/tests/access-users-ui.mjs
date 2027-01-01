// ── Zugriffsschutz › Benutzer und Gruppen ────────────────────────────────────
// Groups and users in a card each; a group names its members, a user its groups.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/access-users-ui.mjs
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
            tabs: [{ id: 't1', name: 'Start', slug: 'start', widgets: [] }],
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
    sessionStorage.setItem('aura-access-pane', 'users');
    const principals = {
        users: [
            { id: 'admin', name: 'admin' },
            { id: 'mama', name: 'Mama' },
            { id: 'read', name: 'read' },
        ],
        groups: [
            { id: 'administrator', name: 'Administrator', members: ['admin'], stateWrite: true },
            { id: 'eltern', name: 'Eltern', members: ['mama'], stateWrite: true },
            { id: 'leer', name: 'Leer', members: [], stateWrite: false },
        ],
    };
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input.url;
        if (!url.includes('/api/aura/')) return realFetch(input, init);
        const send = (status, obj) =>
            Promise.resolve(
                new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } }),
            );
        if (url.endsWith('admin/status')) return send(200, { configured: true, mode: 'both' });
        if (url.endsWith('admin/session')) return send(200, { ok: true });
        if (url.endsWith('vault/codes')) return send(200, { codes: {}, views: {} });
        if (url.endsWith('/vault')) return send(200, { sections: {} });
        if (url.endsWith('access/admin'))
            return send(200, {
                principals,
                settings: {},
                mode: 'both',
                login: { user: 'admin', admin: true },
                web: { instance: 'web.0', found: true, auth: false },
            });
        return send(404, { error: 'unknown endpoint' });
    };
});
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
    await page.goto(`${BASE}/?shot=1#/admin/editor`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 40000 });
    await page.evaluate((l) => window.__auraShot.seed({ layouts: l }), [LAYOUT]);
    await page.waitForTimeout(600);
    await page.evaluate(() => {
        location.hash = '#/admin/access';
    });
    const groups = page.locator('[data-testid="access-groups"]');
    const users = page.locator('[data-testid="access-users-list"]');
    await groups.waitFor({ timeout: 10000 });
    const keys = (card) =>
        card
            .locator('[data-testid^="access-principal-"]')
            .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice('access-principal-'.length)));
    eq('groups card holds only groups', await keys(groups), ['group:administrator', 'group:eltern', 'group:leer']);
    eq('users card holds only users', await keys(users), ['user:admin', 'user:mama', 'user:read']);
    check('groups card counts', (await groups.innerText()).toUpperCase().includes('GRUPPEN (3)'));
    check('users card counts', (await users.innerText()).toUpperCase().includes('BENUTZER (3)'));
    const rel = (card, key) => card.locator(`[data-testid="access-principal-${key}"] [data-related]`).innerText();
    eq('a group names its members', await rel(groups, 'group:eltern'), 'Mitglieder: Mama');
    eq('an empty group says so', await rel(groups, 'group:leer'), 'Keine Mitglieder');
    eq('a user names its groups', await rel(users, 'user:mama'), 'Mitglied in: Eltern');
    eq('a user without group says so', await rel(users, 'user:read'), 'In keiner Gruppe');
    check('the start hint sits under the users', (await users.innerText()).includes('Das Start-Layout gilt nur'));
    const hint = page.locator('[data-aura-web-login-hint="both"]');
    check('a web instance without login is pointed out', (await hint.count()) === 1);
    const hintText = await hint.innerText();
    check(
        'the hint names the instance, the effect and the fix',
        hintText.includes('„web.0“') && hintText.includes('niemand') && hintText.includes('Authentifizierung'),
        hintText,
    );
    if (process.env.SHOT) await page.locator('[data-testid="access-detail"]').screenshot({ path: process.env.SHOT });
    eq('no page errors', pageErrors, []);
} catch (e) {
    check('run', false, e.message);
} finally {
    await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} ok`);
process.exit(failed ? 1 : 0);
