#!/usr/bin/env node
/**
 * Integration test for the server-side security API (lib/security/apiHandler.js),
 * driven over a real http.Server with a temp on-disk vault — no adapter, no
 * ioBroker. Covers admin setup/login/change, the Bearer-gated vault read and the
 * PIN unlock incl. the brute-force lockout.
 *
 *   npm run test:security-api
 */

import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSecurityApi } = require('../../lib/security/apiHandler.js');
const { generateServerSecret, signToken } = require('../../lib/security/authCore.js');
const vaultMod = require('../../lib/security/dashboardVault.js');

let pass = 0;
const ok = (cond, msg) => {
    assert.ok(cond, msg);
    pass++;
};

// ── temp vault seeded with one protected section (PIN 1234) ──────────────────
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-secapi-'));
const vault = new vaultMod.VaultFile(dir);
{
    const config = {
        layouts: [
            {
                id: 'l1',
                slug: 'default',
                sections: [
                    {
                        id: 'sLocked',
                        name: 'Musik',
                        slug: 'musik',
                        pin: '1234',
                        tabs: [{ id: 't', name: 'A', slug: 'a', widgets: [{ id: 'wSecret', type: 'gauge' }] }],
                    },
                ],
            },
        ],
    };
    const { protected: prot } = vaultMod.splitDashboard(config);
    const data = vaultMod.DEFAULT_VAULT();
    data.serverSecret = generateServerSecret();
    data.sections = vaultMod.buildVaultSections(prot).sections;
    vault.save(data);
}

// The one thing the API cannot do on its own: write the restored payload back
// into config.dashboard (main.js owns the state). Recorded here instead.
const restored = [];
let restoreFails = false;
let codesChanged = 0;
let alarmWidgetCode = null;
const api = createSecurityApi({
    vault,
    log: { info() {}, warn() {}, error() {} },
    onCodesChanged: async () => {
        codesChanged++;
    },
    // #1037: an alarm widget that checks a named PIN itself.
    widgetCodeUsers: async (id) => (alarmWidgetCode === id ? ['widget:w-alarm'] : []),
    restoreView: async (key, content) => {
        if (restoreFails) throw new Error('state write failed');
        restored.push({ key, widgets: (content && content.tabs && content.tabs[0].widgets.length) ?? null });
        return true;
    },
});
const server = http.createServer((req, res) => {
    const parsedUrl = new URL(req.url, 'http://localhost');
    if (parsedUrl.pathname.startsWith('/api/aura/')) {
        api.handle(req, res, parsedUrl);
        return;
    }
    res.writeHead(404);
    res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/api/aura`;

/**
 * `token` goes out as a Bearer token (older frontends, own scripts); `auraToken`
 * in X-Aura-Token, the way the frontend sends it since #1082; `headers` adds
 * anything else — e.g. the web adapter's own Authorization in front of Aura.
 */
const call = async (method, route, { body, token, auraToken, headers: extra } = {}) => {
    const headers = { ...(extra || {}) };
    if (body) headers['Content-Type'] = 'application/json';
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (auraToken) headers['X-Aura-Token'] = auraToken;
    const res = await fetch(`${base}/${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let json = null;
    try {
        json = await res.json();
    } catch {
        /* no body */
    }
    return { status: res.status, json };
};

try {
    // ── admin setup / login ──────────────────────────────────────────────────
    let r = await call('GET', 'admin/status');
    ok(r.status === 200 && r.json.configured === false, 'status: not configured before setup');

    r = await call('POST', 'admin/setup', { body: { password: '12' } });
    ok(r.status === 400, 'setup rejects too-short password');

    r = await call('POST', 'admin/setup', { body: { password: 'letmein' } });
    ok(r.status === 200 && r.json.token, 'setup returns an admin token');
    let adminToken = r.json.token;

    r = await call('GET', 'admin/status');
    ok(r.status === 200 && r.json.configured === true, 'status: configured after setup');

    r = await call('POST', 'admin/setup', { body: { password: 'again' } });
    ok(r.status === 409, 'setup refused once configured');

    r = await call('POST', 'admin/login', { body: { password: 'wrong' } });
    ok(r.status === 401, 'login rejects wrong password');

    r = await call('POST', 'admin/login', { body: { password: 'letmein' } });
    ok(r.status === 200 && r.json.token, 'login returns a token for the right password');
    adminToken = r.json.token;

    // ── vault read is Bearer-gated ───────────────────────────────────────────
    r = await call('GET', 'vault');
    ok(r.status === 401, 'vault read without token → 401');

    r = await call('GET', 'vault', { token: 'not.a.valid.token' });
    ok(r.status === 401, 'vault read with a forged token → 401');

    r = await call('GET', 'vault', { token: adminToken });
    ok(r.status === 200 && r.json.sections['section:sLocked'], 'vault read with admin token returns sections');
    const secMeta = r.json.sections['section:sLocked'];
    ok(
        secMeta.content.tabs[0].widgets[0].id === 'wSecret',
        'vault content carries the protected widgets (for the editor)',
    );
    ok(!('pin' in secMeta) && !('hash' in secMeta), 'vault read never exposes the PIN or its hash');
    ok(secMeta.mcpWrite === false, 'a view is NOT released for the MCP server by default');

    // ── MCP release („Über MCP bearbeitbar“) ─────────────────────────────────
    // The way a protected view is opened for the AI server WITHOUT anybody typing
    // the PIN into a chat: an admin decides, and it is stored in the vault — not in
    // the config state, which any socket client can write.
    r = await call('POST', 'vault/mcp', { body: { key: 'section:sLocked', enabled: true } });
    ok(r.status === 401, 'granting a release without an admin token → 401');
    r = await call('POST', 'vault/mcp', { token: adminToken, body: { key: 'section:nope', enabled: true } });
    ok(r.status === 404, 'a release for a view the vault does not know → 404');
    r = await call('POST', 'vault/mcp', { token: adminToken, body: { key: 'section:sLocked', enabled: true } });
    ok(r.status === 200 && r.json.mcpWrite === true, 'admin grants the release');
    ok(vault.load().sections['section:sLocked'].mcpWrite === true, 'the release is stored in the vault');
    r = await call('GET', 'vault', { token: adminToken });
    ok(r.json.sections['section:sLocked'].mcpWrite === true, 'the editor sees the release it set');
    r = await call('POST', 'vault/mcp', { token: adminToken, body: { key: 'section:sLocked', enabled: false } });
    ok(r.status === 200 && r.json.mcpWrite === false, 'and can take it back');
    ok(!('mcpWrite' in vault.load().sections['section:sLocked']), 'revoking removes the flag entirely');

    // ── session probe (#632) ─────────────────────────────────────────────────
    // The frontend keeps the token in localStorage, which outlives the 8 h the
    // server honours it. Without a way to ask, an expired session still looked
    // logged in and every admin call failed with a misleading message.
    r = await call('GET', 'admin/session');
    ok(r.status === 401, 'session probe without a token → 401');
    r = await call('GET', 'admin/session', { token: 'not.a.valid.token' });
    ok(r.status === 401, 'session probe with a forged token → 401');
    r = await call('GET', 'admin/session', { token: adminToken });
    ok(r.status === 200 && r.json.ok === true, 'session probe accepts the live token');
    ok(typeof r.json.exp === 'number' && r.json.exp > Date.now(), 'and reports when it runs out');

    const staleToken = signToken({ role: 'admin' }, vault.load().serverSecret, -1000);
    r = await call('GET', 'admin/session', { token: staleToken });
    ok(r.status === 401, 'a token past its expiry → 401 (the reported case)');
    r = await call('GET', 'vault', { token: staleToken });
    ok(r.status === 401, 'and it opens nothing else either');
    r = await call('POST', 'admin/change', { token: staleToken, body: { newPassword: 'hijack' } });
    ok(r.status === 401, 'an expired session cannot change the password');
    r = await call('POST', 'admin/login', { body: { password: 'hijack' } });
    ok(r.status === 401, 'the refused change did not go through');

    // ── admin change ─────────────────────────────────────────────────────────
    r = await call('POST', 'admin/change', { token: adminToken, body: { newPassword: 'newpass' } });
    ok(r.status === 200, 'admin can change the password');
    ok(r.json.token && r.json.token !== adminToken, 'the change hands back a fresh session token');
    const changedToken = r.json.token;
    r = await call('GET', 'admin/session', { token: changedToken });
    ok(r.status === 200, 'the fresh token is a valid session');
    r = await call('POST', 'admin/login', { body: { password: 'newpass' } });
    ok(r.status === 200, 'login works with the new password');
    r = await call('POST', 'admin/login', { body: { password: 'letmein' } });
    ok(r.status === 401, 'old password no longer works');

    // ── PIN unlock ───────────────────────────────────────────────────────────
    r = await call('POST', 'pin/unlock', { body: { key: 'section:sLocked', pin: '0000' } });
    ok(r.status === 401, 'unlock rejects the wrong PIN');

    r = await call('POST', 'pin/unlock', { body: { key: 'section:sLocked', pin: '1234' } });
    ok(r.status === 200 && r.json.unlockToken, 'unlock accepts the right PIN and returns a token');
    ok(r.json.content.tabs[0].widgets[0].id === 'wSecret', 'unlock returns the protected content');
    const unlockToken = r.json.unlockToken;

    // ── pin/content: re-read an unlocked view (MCP wrote into the vault) ─────
    {
        const d = vault.load();
        d.sections['section:sLocked'].content.tabs[0].widgets.push({ id: 'wNew', type: 'value' });
        vault.save(d);
    }
    r = await call('POST', 'pin/content', { token: unlockToken, body: { key: 'section:sLocked' } });
    ok(
        r.status === 200 && r.json.content.tabs[0].widgets.some((w) => w.id === 'wNew'),
        'pin/content returns the current vault content',
    );
    r = await call('POST', 'pin/content', {
        auraToken: unlockToken,
        headers: { Authorization: 'Basic dXNlcjpwYXNz' },
        body: { key: 'section:sLocked' },
    });
    ok(r.status === 200, 'pin/content: grant in X-Aura-Token next to web Basic auth (#1082)');
    r = await call('POST', 'pin/content', { body: { key: 'section:sLocked' } });
    ok(r.status === 401, 'pin/content without a grant → 401');
    r = await call('POST', 'pin/content', { token: unlockToken, body: { key: 'tab:other:x' } });
    ok(r.status === 401, 'pin/content: a grant for another view → 401');
    r = await call('POST', 'pin/content', { token: adminToken, body: { key: 'section:sLocked' } });
    ok(r.status === 401, 'pin/content: an admin token is no view grant → 401');
    {
        // A grant from before the PIN changed no longer reads the view.
        const d = vault.load();
        const { salt, hash } = d.sections['section:sLocked'];
        d.sections['section:sLocked'].hash = 'x' + hash.slice(1);
        vault.save(d);
        r = await call('POST', 'pin/content', { token: unlockToken, body: { key: 'section:sLocked' } });
        ok(r.status === 401, 'pin/content: grant for an old PIN → 401');
        const d2 = vault.load();
        d2.sections['section:sLocked'].salt = salt;
        d2.sections['section:sLocked'].hash = hash;
        vault.save(d2);
    }
    r = await call('POST', 'pin/content', { token: unlockToken, body: { key: 'section:sLocked' } });
    ok(r.status === 200, 'pin/content works again with the original PIN');
    {
        // Back to the seeded content — the removal checks below count its widgets.
        const d = vault.load();
        const w = d.sections['section:sLocked'].content.tabs[0].widgets;
        d.sections['section:sLocked'].content.tabs[0].widgets = w.filter((x) => x.id !== 'wNew');
        vault.save(d);
    }
    {
        // Every vault write notifies (main.js bumps info.vaultRevision from it).
        let saves = 0;
        const v2 = new vaultMod.VaultFile(dir, { onSave: () => saves++ });
        v2.save(v2.load());
        ok(saves === 1, 'VaultFile calls onSave after a write');
    }

    r = await call('POST', 'pin/unlock', { body: { key: 'section:doesNotExist', pin: '1234' } });
    ok(r.status === 401, 'unlock for an unknown key → 401 (no oracle)');

    // ── brute-force lockout (fresh key so the earlier success did not reset) ──
    const bruteKey = 'section:sLocked';
    // First wipe attempts by a correct unlock, then 5 misses → 6th blocked.
    await call('POST', 'pin/unlock', { body: { key: bruteKey, pin: '1234' } });
    for (let i = 0; i < 5; i++) {
        const miss = await call('POST', 'pin/unlock', { body: { key: bruteKey, pin: '9999' } });
        ok(miss.status === 401, `miss ${i + 1} returns 401`);
    }
    r = await call('POST', 'pin/unlock', { body: { key: bruteKey, pin: '9999' } });
    ok(r.status === 429 && r.json.retryAfter > 0, 'sixth miss is locked out (429 with retryAfter)');
    // Even the CORRECT pin is refused while locked out.
    r = await call('POST', 'pin/unlock', { body: { key: bruteKey, pin: '1234' } });
    ok(r.status === 429, 'correct PIN also blocked during lockout window');

    // ── vault/remove („PIN entfernen“ in the editor) ─────────────────────────
    // Last, because it takes the seeded view away. Restore first, forget second:
    // until the content is back in config.dashboard the vault holds the only copy.
    r = await call('POST', 'vault/remove', { body: { key: 'section:sLocked' } });
    ok(r.status === 401, 'lifting the protection without an admin token → 401');
    r = await call('POST', 'vault/remove', { token: adminToken, body: {} });
    ok(r.status === 400, 'a removal without a key → 400');

    // A failing restore must NOT drop the entry — that would lose the content.
    restoreFails = true;
    r = await call('POST', 'vault/remove', { token: adminToken, body: { key: 'section:sLocked' } });
    ok(r.status === 500, 'a restore that throws answers 500');
    ok(!!vault.load().sections['section:sLocked'], '… and keeps the vault entry, the only copy');
    restoreFails = false;

    r = await call('POST', 'vault/remove', { token: adminToken, body: { key: 'section:sLocked' } });
    ok(r.status === 200 && r.json.removed === true && r.json.restored === true, 'admin lifts the protection');
    ok(r.json.content.tabs[0].widgets[0].id === 'wSecret', 'the answer carries the payload for the editor');
    ok(
        restored.length === 1 && restored[0].key === 'section:sLocked' && restored[0].widgets === 1,
        'the content went back into the config before the entry was dropped',
    );
    ok(!vault.load().sections['section:sLocked'], 'the entry is gone from the vault');
    r = await call('POST', 'vault/remove', { token: adminToken, body: { key: 'section:sLocked' } });
    ok(r.status === 200 && r.json.removed === false, 'a second removal is a no-op, not an error');
    ok(restored.length === 1, '… and does not restore anything twice');
    r = await call('GET', 'vault', { token: adminToken });
    ok(!r.json.sections['section:sLocked'], 'the editor no longer sees the view either');

    // ── named PINs ───────────────────────────────────────────────────────────
    r = await call('GET', 'vault/codes');
    ok(r.status === 401, 'codes list needs the admin token');
    r = await call('POST', 'vault/codes', { token: adminToken, body: { name: 'Kinder', pin: '12' } });
    ok(r.status === 400, 'a too-short named PIN is refused');
    r = await call('POST', 'vault/codes', { token: adminToken, body: { name: 'Kinder', pin: '2468' } });
    ok(r.status === 200 && r.json.id && r.json.name === 'Kinder' && r.json.len === 4, 'named PIN created');
    const codeId = r.json.id;
    ok(!JSON.stringify(r.json).includes('2468'), 'the answer never carries the code');
    {
        // A view that uses it (what a save after picking it in the editor leaves behind).
        const d = vault.load();
        const c = d.codes[codeId];
        d.sections['tab:sX:tY'] = {
            scope: 'tab',
            name: 'Kamera',
            salt: c.salt,
            hash: c.hash,
            len: c.len,
            code: codeId,
            pinRelock: 'leave',
            content: { widgets: [] },
        };
        vault.save(d);
    }
    r = await call('GET', 'vault/codes', { token: adminToken });
    ok(r.json.codes[codeId].name === 'Kinder' && r.json.views['tab:sX:tY'] === codeId, 'list shows PIN + its views');
    ok(r.json.codes[codeId].hash === undefined, 'the list never carries a hash');
    r = await call('POST', 'vault/codes', { token: adminToken, body: { id: codeId, pin: '135790' } });
    ok(r.status === 200 && r.json.len === 6, 'named PIN re-keyed');
    ok(codesChanged === 1, 'the config refresh hook ran after the new code');
    r = await call('POST', 'pin/unlock', { body: { key: 'tab:sX:tY', pin: '135790' } });
    ok(r.status === 200, 'the view opens with the new code at once');
    r = await call('POST', 'pin/unlock', { body: { key: 'tab:sX:tY', pin: '2468' } });
    ok(r.status === 401, '… and no longer with the old one');
    r = await call('POST', 'vault/codes', { token: adminToken, body: { id: codeId, name: 'Kids' } });
    ok(r.status === 200 && r.json.name === 'Kids' && codesChanged === 1, 'rename needs no config refresh');
    r = await call('POST', 'vault/codes/delete', { token: adminToken, body: { id: codeId } });
    ok(r.status === 409 && r.json.users[0] === 'tab:sX:tY', 'a PIN in use cannot be deleted');
    {
        const d = vault.load();
        delete d.sections['tab:sX:tY'];
        vault.save(d);
    }
    // ── digit counts for the widget keypad (options.actionPin) ───────────────
    r = await call('GET', 'pin/codes');
    ok(
        r.status === 200 && r.json.codes[codeId] && r.json.codes[codeId].len === 6,
        'pin/codes: public, carries the digit count',
    );
    ok(
        Object.values(r.json.codes).every((c) => Object.keys(c).join() === 'len'),
        'pin/codes hands out the length only — no name, no hash',
    );
    // ── widget PIN check (#1037) ─────────────────────────────────────────────
    r = await call('POST', 'pin/verify', { body: { code: codeId, pin: '135790' } });
    ok(r.status === 200 && r.json.ok === true, 'pin/verify: the right code is a yes');
    ok(Object.keys(r.json).length === 1, 'pin/verify hands out nothing but the yes');
    r = await call('POST', 'pin/verify', { body: { code: codeId, pin: '0000' } });
    ok(r.status === 401, 'pin/verify: a wrong code is a no');
    r = await call('POST', 'pin/verify', { body: { code: 'nope', pin: '0000' } });
    ok(r.status === 404 && r.json.error === 'unknown code', 'pin/verify: an unknown PIN id says so');
    for (let i = 0; i < 4; i++) await call('POST', 'pin/verify', { body: { code: codeId, pin: '0000' } });
    r = await call('POST', 'pin/verify', { body: { code: codeId, pin: '135790' } });
    ok(r.status === 429 && r.json.retryAfter > 0, 'pin/verify: five misses lock it, even for the right code');
    api.attempts.delete(`verify:${codeId}`);
    alarmWidgetCode = codeId;
    r = await call('POST', 'vault/codes/delete', { token: adminToken, body: { id: codeId } });
    ok(r.status === 409 && r.json.users.includes('widget:w-alarm'), 'a PIN an alarm widget asks for cannot be deleted');
    alarmWidgetCode = null;
    r = await call('POST', 'vault/codes/delete', { token: adminToken, body: { id: codeId } });
    ok(r.status === 200 && r.json.removed === true && !vault.load().codes[codeId], 'an unused PIN is deleted');

    // ── admin session cookie (#997, step 5) ──────────────────────────────────
    {
        api.attempts.clear(); // the lockout tests above left the login blocked
        const raw = async (method, route, headers = {}, body) =>
            fetch(`${base}/${route}`, {
                method,
                headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
                body: body ? JSON.stringify(body) : undefined,
            });
        let res = await raw('POST', 'admin/login', {}, { password: 'wrong' });
        ok(!res.headers.get('set-cookie'), 'a failed login sets no cookie');
        res = await raw('POST', 'admin/login', {}, { password: 'newpass' });
        const setCookie = res.headers.get('set-cookie') || '';
        ok(/^aura_admin=[^;]+;/.test(setCookie), 'login sets the session cookie');
        ok(/HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie), 'cookie is HttpOnly + SameSite=Strict');
        ok(
            /Path=\/(;|$)/.test(setCookie) && /Max-Age=28800/.test(setCookie),
            'cookie Path=/, lives as long as the token',
        );
        ok(!/Secure/i.test(setCookie), 'plain http: no Secure flag');
        const cookie = setCookie.split(';')[0];
        res = await raw('GET', 'vault', { Cookie: cookie, 'X-Aura-Request': '1' });
        ok(res.status === 200, 'cookie + X-Aura-Request authenticates an admin call');
        res = await raw('GET', 'vault', { Cookie: cookie });
        ok(res.status === 401, 'cookie without X-Aura-Request is refused (CSRF guard)');
        res = await raw('GET', 'admin/session', { Cookie: cookie, 'X-Aura-Request': '1' });
        ok(res.status === 200, 'session probe works on the cookie alone');
        res = await raw('GET', 'vault', { Cookie: 'aura_admin=forged.token', 'X-Aura-Request': '1' });
        ok(res.status === 401, 'a forged cookie is refused');
        res = await raw('GET', 'vault', { Cookie: 'aura_admin_1=' + cookie.split('=')[1], 'X-Aura-Request': '1' });
        ok(res.status === 401, "another instance's cookie name does not count");
        res = await raw('POST', 'admin/login', { 'X-Forwarded-Proto': 'https' }, { password: 'newpass' });
        ok(/;\s*Secure/i.test(res.headers.get('set-cookie') || ''), 'https (forwarded): Secure flag');
        res = await raw('POST', 'admin/logout', { Cookie: cookie, 'X-Aura-Request': '1' });
        ok(
            res.status === 200 && /^aura_admin=;.*Max-Age=0/.test(res.headers.get('set-cookie') || ''),
            'logout clears the cookie',
        );
        res = await raw('POST', 'admin/change', { Cookie: cookie, 'X-Aura-Request': '1' }, { newPassword: 'newpass' });
        ok(
            res.status === 200 && /^aura_admin=[^;]+;/.test(res.headers.get('set-cookie') || ''),
            'password change renews the cookie',
        );

        // ── token next to the web adapter's own login (#1082) ────────────────
        // Behind the web extension with authentication on, `Authorization` is
        // the web adapter's: Basic credentials or its OAuth/OIDC token. The
        // frontend sends Aura's token in X-Aura-Token; a foreign Authorization
        // value must never shadow a valid token or cookie.
        res = await raw('POST', 'admin/login', {}, { password: 'newpass' });
        const t = (await res.json()).token;
        const fresh = (res.headers.get('set-cookie') || '').split(';')[0];
        res = await raw('GET', 'vault', { 'X-Aura-Token': t });
        ok(res.status === 200, 'X-Aura-Token authenticates an admin call');
        res = await raw('GET', 'vault', { 'X-Aura-Token': t, Authorization: 'Basic dXNlcjpwYXNz' });
        ok(res.status === 200, 'X-Aura-Token next to web Basic auth');
        res = await raw('GET', 'vault', { 'X-Aura-Token': t, Authorization: 'Bearer web-oauth-token' });
        ok(res.status === 200, "X-Aura-Token next to the web adapter's own Bearer token");
        res = await raw('GET', 'vault', {
            Authorization: 'Bearer web-oauth-token',
            Cookie: fresh,
            'X-Aura-Request': '1',
        });
        ok(res.status === 200, 'a foreign Bearer token does not shadow the session cookie');
        res = await raw('GET', 'vault', { 'X-Aura-Token': 'forged.token' });
        ok(res.status === 401, 'a forged X-Aura-Token is refused');
        res = await raw('GET', 'vault', { 'X-Aura-Token': 'forged.token', Cookie: fresh });
        ok(res.status === 401, 'X-Aura-Token is no stand-in for the CSRF header');
    }

    // ── unknown route → JSON 404 (never the SPA) ─────────────────────────────
    r = await call('GET', 'nope');
    ok(r.status === 404 && r.json && r.json.error, 'unknown endpoint → JSON 404');
} finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`security-api: ${pass} checks passed`);
