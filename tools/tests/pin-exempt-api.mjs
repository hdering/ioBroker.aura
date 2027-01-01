#!/usr/bin/env node
/**
 * Exemptions from a named PIN (#1100) over the real security API: trusted devices
 * (cookie), ioBroker users and groups, and what ends an exemption.
 *
 *   npm run test:pin-exempt-api
 */

import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSecurityApi } = require('../../lib/security/apiHandler.js');
const { generateServerSecret } = require('../../lib/security/authCore.js');
const { exemptCodes } = require('../../lib/security/pinExempt.js');
const vaultMod = require('../../lib/security/dashboardVault.js');

let pass = 0;
const ok = (cond, msg) => {
    assert.ok(cond, msg);
    pass++;
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-exempt-'));
let saves = 0;
const vault = new vaultMod.VaultFile(dir, { onSave: () => saves++ });
{
    const data = vaultMod.DEFAULT_VAULT();
    data.serverSecret = generateServerSecret();
    data.accessMode = 'both';
    const a = vaultMod.saveCode(data, { name: 'Garage', pin: '1234' }).id;
    const b = vaultMod.saveCode(data, { name: 'Technik', pin: '5678' }).id;
    const view = (code, id) => ({
        scope: 'tab',
        name: id,
        ...(({ salt, hash, len }) => ({ salt, hash, len }))(data.codes[code]),
        code,
        pinRelock: 'leave',
        content: { widgets: [{ id, type: 'gauge' }] },
    });
    data.sections = {
        'tab:s:garage': view(a, 'wG'),
        'tab:s:technik': view(b, 'wT'),
        // Restricted to „eltern“ on top of the PIN.
        'tab:s:eltern': view(a, 'wE'),
    };
    data.access = {
        'tab:s:eltern': {
            scope: 'tab',
            access: { users: [], groups: ['eltern'] },
            sectionId: 's',
            node: { id: 'eltern', pinProtected: true },
        },
    };
    vault.save(data);
}
const [garage, technik] = ['Garage', 'Technik'].map(
    (n) => Object.entries(vault.load().codes).find(([, c]) => c.name === n)[0],
);

const people = {
    mama: { user: 'mama', groups: ['eltern'], all: false, stateWrite: true },
    kind: { user: 'kind', groups: ['kinder'], all: false, stateWrite: true },
    admin: { user: 'admin', groups: ['administrator'], all: true, stateWrite: true },
};
const api = createSecurityApi({
    vault,
    viewerOf: async (req) => people[req.headers['x-test-user']] || null,
    // clients.<id>.info.deviceToken: which browser owns a client id.
    clientOwner: async (id) => ({ tablet: 'aa11', flur: 'bb22', handy: 'cc33' })[id] || '',
    cookieName: 'aura_admin_0',
});
const server = http.createServer((req, res) => api.handle(req, res, new URL(req.url, 'http://x')));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/api/aura`;
const call = async (method, route, { token, user, cookie, body, client, csrf = true } = {}) => {
    const headers = {};
    if (csrf) headers['X-Aura-Request'] = '1';
    if (token) headers['X-Aura-Token'] = token;
    if (user) headers['x-test-user'] = user;
    if (client) headers['X-Aura-Client'] = client;
    if (cookie) headers.Cookie = cookie;
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}/${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json(), setCookie: res.headers.get('set-cookie') || '' };
};
const open = (key, who = {}) => call('POST', 'pin/open', { ...who, body: { key } });
const setExempt = (id, exempt) => call('POST', 'vault/codes', { token, body: { id, exempt } });
let token;

try {
    token = (await call('POST', 'admin/setup', { body: { password: 'secret' } })).json.token;

    // ── trusting a device ────────────────────────────────────────────────────
    let r = await call('POST', 'device/trust', { body: { name: 'Handy' } });
    ok(r.status === 401 && !r.setCookie, 'trusting a device needs the admin');
    r = await call('POST', 'device/trust', { token, body: { name: '  Handy Anna ' } });
    ok(r.status === 200 && r.json.id, 'the admin trusts this browser');
    const phone = r.json.id;
    ok(
        /^aura_admin_0_trust=/.test(r.setCookie) && /HttpOnly/.test(r.setCookie) && /SameSite=Strict/.test(r.setCookie),
        'HttpOnly, SameSite=Strict cookie of its own',
    );
    ok(/Max-Age=34560000/.test(r.setCookie), 'it lives 400 days');
    const cookie = r.setCookie.split(';')[0];
    const secret = cookie.split('.')[1];
    ok(!JSON.stringify(vault.load()).includes(secret), 'the vault holds no secret, only its hash');
    ok(vault.load().trustedDevices[phone].name === 'Handy Anna', 'the name is trimmed');
    r = await call('POST', 'device/trust', { token, cookie, body: { name: 'nochmal' } });
    ok(r.json.id === phone && Object.keys(vault.load().trustedDevices).length === 1, 'trusting twice adds nothing');
    r = await call('GET', 'vault/codes', { token, cookie });
    ok(r.json.thisDevice === phone && r.json.devices[phone].name === 'Handy Anna', 'the list knows this device');
    ok(!JSON.stringify(r.json).includes('hash'), 'and hands out no hash');

    // ── trust alone opens nothing ────────────────────────────────────────────
    r = await open('tab:s:garage', { cookie });
    ok(r.status === 403, 'a trusted device on no list is still asked');
    r = await setExempt(garage, { devices: [phone, 'd-unknown'] });
    ok(r.json.exempt.devices.join() === phone, 'only known devices get onto a list');
    r = await open('tab:s:garage', { cookie });
    ok(r.status === 200 && r.json.content.widgets[0].id === 'wG', 'an exempt device opens the view');
    const grant = r.json.unlockToken;
    r = await call('GET', 'access/me', { cookie });
    ok(r.json.exempt.join() === garage, 'access/me names the PINs this device is not asked for');

    // ── everybody else ───────────────────────────────────────────────────────
    ok((await open('tab:s:technik', { cookie })).status === 403, 'another PIN stays closed');
    ok((await open('tab:s:garage')).status === 403, 'another device stays out');
    ok((await open('tab:s:garage', { cookie, csrf: false })).status === 403, 'the cookie needs X-Aura-Request');
    ok(
        (await open('tab:s:garage', { cookie: `aura_admin_0_trust=${phone}.${'0'.repeat(64)}` })).status === 403,
        'a wrong secret does not count',
    );
    ok((await open('tab:s:garage', { cookie: 'aura_admin_0_trust=constructor.x' })).status === 403, 'nor a made-up id');
    ok((await open('tab:s:gibtsnicht', { cookie })).status === 403, 'an unknown view says nothing');
    ok((await open('tab:s:eltern', { cookie })).status === 403, 'an exemption does not lift „Sichtbar für“');
    ok((await open('tab:s:eltern', { cookie, user: 'mama' })).status === 200, 'whoever may see it gets in');
    r = await call('POST', 'pin/unlock', { cookie, body: { key: 'tab:s:garage', pin: '' } });
    ok(r.status === 401, 'pin/unlock still wants the PIN');
    r = await call('POST', 'pin/verify', { cookie, body: { code: garage, pin: '' } });
    ok(r.status === 401, 'pin/verify too: the alarm keypad knows no exemption');
    r = await call('POST', 'pin/unlock', { body: { key: 'tab:s:garage', pin: '1234' } });
    ok(r.status === 200, 'the PIN works as before');
    const pinGrant = r.json.unlockToken;

    // ── ioBroker users and groups ────────────────────────────────────────────
    await setExempt(technik, { groups: ['system.group.eltern'], users: ['system.user.kind'] });
    ok((await open('tab:s:technik', { user: 'mama' })).status === 200, 'by group');
    ok((await open('tab:s:technik', { user: 'kind' })).status === 200, 'by user');
    ok((await open('tab:s:technik', { user: 'admin' })).status === 403, 'an administrator who is not named is asked');
    ok((await open('tab:s:technik')).status === 403, 'nobody logged in: asked');
    ok(
        exemptCodes({ codes: { a: { exempt: { users: [], groups: [], devices: ['x'] } } } }, null, people.mama)
            .length === 0,
        'a list with devices only frees no user',
    );
    r = await call('POST', 'vault/codes', { token, body: { id: technik, name: 'Keller', pin: '8765' } });
    ok(r.json.exempt.groups.join() === 'eltern', 'rename and new code keep the list');

    // ── modes ────────────────────────────────────────────────────────────────
    const mode = (m) => {
        const d = vault.load();
        d.accessMode = m;
        vault.save(d);
    };
    mode('pin');
    ok((await open('tab:s:technik', { user: 'mama' })).status === 403, 'PIN only: no users');
    ok((await open('tab:s:garage', { cookie })).status === 200, 'PIN only: devices count');
    r = await call('GET', 'access/me', { cookie, user: 'mama' });
    ok(r.json.exempt.join() === garage, 'PIN only: access/me agrees');
    mode('iobroker');
    ok((await open('tab:s:garage', { cookie })).status === 401, 'users only: a login is needed, trusted or not');
    r = await call('GET', 'access/me', { cookie, user: 'mama' });
    ok(r.json.exempt.length === 2, 'users only: exemptions still count for control PINs');
    mode('both');

    // ── last visit ───────────────────────────────────────────────────────────
    r = await call('GET', 'access/me', { cookie });
    ok(!r.setCookie, 'a second visit on the same day writes nothing');
    {
        const d = vault.load();
        d.trustedDevices[phone].lastSeen = Date.now() - 2 * 24 * 60 * 60 * 1000;
        vault.save(d);
    }
    const before = saves;
    r = await call('GET', 'access/me', { cookie });
    ok(r.setCookie.startsWith(`${cookie};`), 'a later visit renews the cookie');
    ok(Date.now() - vault.load().trustedDevices[phone].lastSeen < 60_000, 'and is noted');
    ok(saves === before, 'without telling every browser that the vault changed');

    // ── taking it back ───────────────────────────────────────────────────────
    const content = (t, who = {}) => call('POST', 'pin/content', { ...who, token: t, body: { key: 'tab:s:garage' } });
    ok((await content(grant, { cookie })).status === 200, 'the grant reads the view while the exemption holds');
    ok((await content(grant)).status === 401, 'not on another device');
    ok((await call('POST', 'device/revoke', { body: { id: phone } })).status === 401, 'revoking needs the admin');
    r = await call('POST', 'device/rename', { token, body: { id: phone, name: 'Handy' } });
    ok(r.status === 200 && vault.load().trustedDevices[phone].name === 'Handy', 'rename');
    r = await call('POST', 'device/revoke', { token, cookie, body: { id: phone } });
    ok(r.json.removed === true && /Max-Age=0/.test(r.setCookie), 'revoked, the own cookie is cleared');
    ok(!vault.load().codes[garage].exempt, 'the device left the list of the PIN');
    ok((await open('tab:s:garage', { cookie })).status === 403, 'the old cookie is worthless');
    ok((await content(grant, { cookie })).status === 401, 'an open view closes');
    ok((await content(pinGrant)).status === 200, 'one opened with the PIN does not');
    await setExempt(technik, {});
    ok(!vault.load().codes[technik].exempt, 'an empty list is no list');

    // ── a connected device, picked from elsewhere ────────────────────────────
    const me = (who) => call('GET', 'access/me', who);
    const list = async () => (await call('GET', 'vault/codes', { token })).json.devices;
    const pick = (client, name = client) => call('POST', 'device/trust', { token, body: { name, client } });
    r = await call('POST', 'device/trust', { body: { name: 'x', client: 'tablet' } });
    ok(r.status === 401, 'picking one needs the admin');
    ok((await pick('../x')).status === 400, 'a client id is checked');
    r = await pick('tablet', 'Tablet Küche');
    const tablet = r.json.id;
    ok(r.status === 200 && !r.setCookie, 'the admin browser gets no cookie for it');
    ok((await list())[tablet].pending === 'waiting', 'it waits for the device');
    ok((await pick('tablet')).json.id === tablet, 'picked twice: one entry');
    await setExempt(garage, { devices: [tablet] });
    ok((await open('tab:s:garage', { client: 'tablet.aa11' })).status === 403, 'waiting opens nothing');
    ok((await open('tab:s:garage', { cookie: `aura_admin_0_trust=${tablet}.` })).status === 403, 'nor an empty secret');
    for (const [who, why] of [
        [{}, 'a browser without a client id'],
        [{ client: 'flur.bb22' }, 'another device'],
        [{ client: 'tablet.bb22' }, 'the right id with a foreign token (?client= link)'],
        [{ client: 'tablet.' }, 'no token'],
        [{ client: 'unknown.' }, 'an id nobody owns'],
        [{ client: 'tablet.aa11', csrf: false }, 'no X-Aura-Request'],
    ]) {
        r = await me(who);
        ok(!r.setCookie && !r.json.exempt.length, `collects nothing: ${why}`);
    }
    const savesBefore = saves;
    r = await me({ client: 'tablet.aa11' });
    ok(/^aura_admin_0_trust=.*HttpOnly.*SameSite=Strict/.test(r.setCookie), 'the device itself gets the cookie');
    ok(r.json.exempt.join() === garage, 'and is exempt in the same answer');
    ok(saves === savesBefore + 1, 'its other tabs are told');
    const tabletCookie = r.setCookie.split(';')[0];
    ok((await open('tab:s:garage', { cookie: tabletCookie })).status === 200, 'it opens the view');
    ok(!(await list())[tablet].pending, 'the entry no longer waits');
    r = await me({ client: 'tablet.aa11' });
    ok(!r.setCookie && !r.json.exempt.length, 'the secret is handed out once');
    ok(
        (await pick('tablet')).json.id === tablet && !(await list())[tablet].pending,
        'picking it again changes nothing',
    );

    r = await pick('flur');
    const flur = r.json.id;
    {
        const d = vault.load();
        d.trustedDevices[flur].pending = Date.now() - 1;
        vault.save(d);
    }
    ok((await list())[flur].pending === 'expired', 'too late: expired');
    ok(!(await me({ client: 'flur.bb22' })).setCookie, 'nothing to collect any more');
    ok(
        (await pick('flur')).json.id === flur && (await list())[flur].pending === 'waiting',
        'picked again: waits again',
    );

    // Trusted on the device before anyone knew its client id, then picked as well.
    r = await call('POST', 'device/trust', { token, body: { name: 'Handy' } });
    const [handy, handyCookie] = [r.json.id, r.setCookie.split(';')[0]];
    const twin = (await pick('handy')).json.id;
    await setExempt(garage, { devices: [tablet, twin] });
    r = await me({ client: 'handy.cc33', cookie: handyCookie });
    ok(!r.setCookie && r.json.exempt.join() === garage, 'an already trusted browser takes over the PINs');
    ok(!(await list())[twin] && (await list())[handy].client === 'handy', 'and stays one entry');
    r = await call('POST', 'device/trust', { token, client: 'flur.bb22', body: { name: 'Flur' } });
    ok(r.json.id === flur && r.setCookie, 'trusting on the device itself settles a waiting entry');
} finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`pin-exempt-api: ${pass} checks passed`);
