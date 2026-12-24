#!/usr/bin/env node
/**
 * Visibility per ioBroker user and group (#1091): the split that keeps restricted
 * sections and tabs out of the socket-readable state (lib/security/accessSplit.js),
 * its interplay with the PIN split, and the API routes that hand the content out
 * (lib/security/apiHandler.js) — over a real http.Server with a temp vault.
 *
 *   node tools/tests/access-split.mjs
 */

import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const acc = require('../../lib/security/accessSplit.js');
const vaultMod = require('../../lib/security/dashboardVault.js');
const { createSecurityApi, cleanAccessSettings, viewerInfo } = require('../../lib/security/apiHandler.js');
const { generateServerSecret, signToken } = require('../../lib/security/authCore.js');

let pass = 0;
const ok = (cond, msg) => {
    assert.ok(cond, msg);
    pass++;
};
const clone = (v) => JSON.parse(JSON.stringify(v));

const kind = { user: 'kind', groups: ['kinder'], all: false, stateWrite: false };
const mama = { user: 'mama', groups: ['eltern'], all: false, stateWrite: true };
const anon = { user: null, groups: [], all: false, stateWrite: false };
const admin = { user: 'admin', groups: [], all: true, stateWrite: true };

function sample() {
    return {
        layouts: [
            {
                id: 'l1',
                slug: 'haus',
                sections: [
                    {
                        id: 'sAlarm',
                        name: 'Alarm',
                        slug: 'alarm',
                        access: { groups: ['system.group.eltern'] },
                        tabs: [
                            { id: 'tA', name: 'Anlage', slug: 'anlage', widgets: [{ id: 'wAlarm', type: 'alarm' }] },
                        ],
                    },
                    {
                        id: 'sHaus',
                        name: 'Haus',
                        slug: 'haus',
                        tabs: [
                            { id: 'tOpen', name: 'Licht', slug: 'licht', widgets: [{ id: 'wLicht', type: 'switch' }] },
                            {
                                id: 'tKeller',
                                name: 'Keller',
                                slug: 'keller',
                                access: { users: ['mama', 'system.user.papa'] },
                                widgets: [{ id: 'wKeller', type: 'value' }],
                            },
                        ],
                    },
                ],
            },
        ],
    };
}

// ── rules ────────────────────────────────────────────────────────────────────
{
    ok(acc.normRule(undefined) === null, 'no rule');
    ok(acc.normRule({ users: [], groups: [] }) === null, 'empty lists are no rule');
    const r = acc.normRule({ users: ['system.user.b', 'a', 'a', ' '], groups: ['system.group.x'] });
    ok(JSON.stringify(r) === JSON.stringify({ users: ['a', 'b'], groups: ['x'] }), 'prefixes stripped, sorted, unique');
    ok(acc.allowed(undefined, anon), 'no rule: everyone');
    ok(!acc.allowed({ groups: ['eltern'] }, anon), 'rule: nobody without a login');
    ok(acc.allowed({ groups: ['eltern'] }, mama), 'group member');
    ok(!acc.allowed({ groups: ['eltern'] }, kind), 'not a member');
    ok(acc.allowed({ users: ['kind'] }, kind), 'named user');
    ok(acc.allowed({ users: ['x'] }, admin), 'admin sees everything');
}

// ── shown with a padlock (accessShowLocked) ───────────────────────────────────
{
    ok(!acc.showLockedOf({}) && acc.showLockedOf({ accessShowLocked: true }), 'option off by default');
    const cfg = sample();
    cfg.layouts[0].sections[1].tabs[0].widgets.push({
        id: 'wCam',
        type: 'camera',
        title: 'Kamera',
        datapoint: 'cam.0.url',
        gridPos: { x: 1, y: 2, w: 3, h: 4 },
        access: { users: ['mama'] },
    });
    const { entries } = acc.splitAccess(cfg, {}, { showLocked: true });
    ok(Object.keys(entries).length === 3, 'section, tab and widget taken out');
    const sStub = cfg.layouts[0].sections[0];
    ok(
        sStub.accessProtected &&
            sStub.accessLocked &&
            !sStub.hidden &&
            sStub.name === 'Alarm' &&
            sStub.slug === 'alarm',
        'section stub shown: name and slug, not hidden',
    );
    ok(
        sStub.tabs.length === 1 &&
            sStub.tabs[0].accessLocked &&
            sStub.tabs[0].name === 'Anlage' &&
            !sStub.tabs[0].widgets.length,
        'its tabs as shown stubs without widgets',
    );
    const tStub = cfg.layouts[0].sections[1].tabs[1];
    ok(
        tStub.accessLocked && !tStub.hidden && !tStub.disabled && tStub.name === 'Keller' && !tStub.widgets.length,
        'tab stub shown',
    );
    const wStub = cfg.layouts[0].sections[1].tabs[0].widgets[1];
    ok(
        wStub.accessLocked && wStub.title === 'Kamera' && wStub.datapoint === '' && wStub.gridPos.w === 3,
        'widget stub keeps title and place, no datapoint',
    );
    const pub = JSON.stringify(cfg);
    ok(!pub.includes('wAlarm') && !pub.includes('cam.0.url') && !pub.includes('eltern'), 'still no content or rule');
    // A shown stub coming back keeps its entry.
    const again = acc.splitAccess(clone(cfg), entries, { showLocked: true });
    ok(Object.keys(again.entries).length === 3 && !again.lost.length, 'shown stubs keep their entries');
    // Rebuilt without the option: anonymous again.
    const full = acc.inflateAccess(cfg, entries);
    acc.splitAccess(full, entries, {});
    ok(
        full.layouts[0].sections[0].hidden &&
            full.layouts[0].sections[0].name === '' &&
            !full.layouts[0].sections[0].accessLocked,
        'off again: anonymous stub',
    );
    // Inside a section the viewer may see, a tab they may not: shown stub.
    const nested = {
        sec: {
            scope: 'section',
            access: { groups: ['eltern', 'kinder'] },
            node: {
                id: 'sec',
                tabs: [
                    {
                        id: 't1',
                        name: 'Offen',
                        widgets: [{ id: 'w1', type: 'value', title: 'Geheim', access: { users: ['mama'] } }],
                    },
                    {
                        id: 't2',
                        name: 'Eltern',
                        access: { groups: ['eltern'] },
                        widgets: [{ id: 'w2', type: 'value' }],
                    },
                ],
            },
        },
    };
    const v = acc.viewContent(nested, kind, { showLocked: true }).sec;
    ok(v.tabs[1].accessLocked && v.tabs[1].name === 'Eltern' && !v.tabs[1].widgets.length, 'inner tab shown locked');
    ok(v.tabs[0].widgets[0].accessLocked && v.tabs[0].widgets[0].title === 'Geheim', 'inner widget shown locked');
    const h = acc.viewContent(nested, kind).sec;
    ok(h.tabs[1].hidden && !h.tabs[1].accessLocked && h.tabs[0].widgets[0].title === '', 'without the option hidden');
}

// ── split ────────────────────────────────────────────────────────────────────
{
    const cfg = sample();
    ok(acc.needsAccessSplit(cfg, {}), 'a rule needs the split');
    const { entries, lost } = acc.splitAccess(cfg, {});
    ok(!lost.length, 'nothing lost');
    ok(Object.keys(entries).sort().join() === 'section:sAlarm,tab:sHaus:tKeller', 'section and tab taken out');
    const pub = JSON.stringify(cfg);
    ok(
        !pub.includes('wAlarm') &&
            !pub.includes('wKeller') &&
            !pub.includes('"name":"Alarm"') &&
            !pub.includes('eltern'),
        'no content, name or rule in the public config',
    );
    ok(pub.includes('wLicht'), 'open content stays');
    const sStub = cfg.layouts[0].sections[0];
    ok(
        sStub.accessProtected === true && sStub.hidden === true && sStub.tabs.length === 0,
        'section stub hidden and empty',
    );
    const tStub = cfg.layouts[0].sections[1].tabs[1];
    ok(
        tStub.accessProtected && tStub.disabled && tStub.hidden && !tStub.widgets.length,
        'tab stub hidden, disabled, empty',
    );
    ok(entries['section:sAlarm'].node.access.groups[0] === 'eltern', 'node keeps the normalised rule');
    ok(!acc.needsAccessSplit(cfg, entries), 'a split config is clean (no re-entry)');

    // A save that sends the stubs back keeps the content.
    const again = clone(cfg);
    const r2 = acc.splitAccess(again, entries);
    ok(JSON.stringify(r2.entries) === JSON.stringify(entries), 'stubs keep their stored entries');

    // Deleting the node deletes the entry.
    const del = clone(cfg);
    del.layouts[0].sections.shift();
    ok(acc.needsAccessSplit(del, entries), 'a vanished stub needs the split');
    ok(!('section:sAlarm' in acc.splitAccess(del, entries).entries), 'entry of a deleted node dropped');

    // A stub without stored content is removed, not kept as an empty shell.
    const orphan = clone(cfg);
    const r3 = acc.splitAccess(orphan, {});
    ok(r3.lost.length === 2 && orphan.layouts[0].sections.length === 1, 'orphan stubs removed and reported');

    // Inflating gives the whole dashboard back.
    const full = acc.inflateAccess(cfg, entries);
    ok(
        JSON.stringify(full).includes('wAlarm') && JSON.stringify(full).includes('wKeller'),
        'inflate restores the nodes',
    );
    ok(!JSON.stringify(cfg).includes('wAlarm'), 'inflate does not touch its input');

    // Removing the rule in the editor: the node goes back to the public config.
    const open = acc.inflateAccess(cfg, entries);
    delete open.layouts[0].sections[0].access;
    const r4 = acc.splitAccess(open, entries);
    ok(!('section:sAlarm' in r4.entries) && JSON.stringify(open).includes('wAlarm'), 'rule removed: open again');

    // A tab stub inside a section that now gets a rule: the tab's node is kept.
    const nest = clone(cfg);
    nest.layouts[0].sections[1].access = { users: ['mama'] };
    const r5 = acc.splitAccess(nest, entries);
    const sec = r5.entries['section:sHaus'];
    ok(sec && JSON.stringify(sec.node).includes('wKeller'), 'nested tab stub filled from its entry');
    ok(!('tab:sHaus:tKeller' in r5.entries), 'nested tab has no entry of its own');

    // viewContent filters per viewer, nested tab rules included.
    const vc = acc.viewContent(r5.entries, mama);
    ok(vc['section:sHaus'] && JSON.stringify(vc).includes('wKeller'), 'mama sees section and tab');
    const papaView = acc.viewContent(r5.entries, { user: 'papa', groups: [], all: false });
    ok(!papaView['section:sHaus'], 'papa does not see the section (rule only names mama)');
    const nest2 = clone(cfg);
    nest2.layouts[0].sections[1].access = { groups: ['kinder', 'eltern'] };
    const r6 = acc.splitAccess(nest2, entries);
    const kv = acc.viewContent(r6.entries, kind);
    ok(kv['section:sHaus'] && !JSON.stringify(kv).includes('wKeller'), 'kind gets the section, the Keller tab as stub');
    ok(kv['section:sHaus'].tabs[1].accessProtected === true, 'denied nested tab is a stub');
    ok(Object.keys(acc.viewContent(entries, anon)).length === 0, 'anonymous gets nothing');
    ok(Object.keys(acc.viewContent(entries, admin)).length === 2, 'admin gets everything');
}

// ── with the PIN split ──────────────────────────────────────────────────────
{
    const cfg = sample();
    cfg.layouts[0].sections[0].pin = '1234';
    const { publicConfig, protected: prot } = vaultMod.splitDashboard(cfg);
    ok(publicConfig.layouts[0].sections[0].access, 'PIN stub keeps the rule for the access split');
    const sections = vaultMod.buildVaultSections(prot).sections;
    const { entries } = acc.splitAccess(publicConfig, {});
    const node = entries['section:sAlarm'].node;
    ok(
        node.pinProtected === true && !JSON.stringify(node).includes('wAlarm'),
        'restricted PIN section stored as PIN stub',
    );
    ok(sections['section:sAlarm'], 'PIN content in the PIN vault');
    ok(!acc.pinKeyAllowed(entries, 'section:sAlarm', kind), 'kind may not unlock it');
    ok(acc.pinKeyAllowed(entries, 'section:sAlarm', mama), 'mama may');
    ok(acc.pinKeyAllowed(entries, 'tab:sHaus:tOpen', kind), 'unrelated keys stay open');

    // A tab rule inside PIN content is applied on unlock.
    const content = {
        tabs: [
            { id: 'a', widgets: [{ id: 'w1' }] },
            { id: 'b', access: { users: ['mama'] }, widgets: [{ id: 'w2' }] },
        ],
    };
    ok(!JSON.stringify(acc.filterPinContent(content, kind)).includes('w2'), 'PIN content filtered for kind');
    ok(JSON.stringify(acc.filterPinContent(content, mama)).includes('w2'), 'and complete for mama');

    // Stamps reach PIN stubs inside restricted nodes.
    const e = entries['section:sAlarm'];
    vaultMod.stampPinLengths(acc.entryAsConfig(e), sections);
    ok(e.node.pinLength === 4, 'pinLength stamped inside the entry');
}

// ── settings + viewer info ──────────────────────────────────────────────────
{
    const s = cleanAccessSettings({
        'user:kind': { startLayout: 'kids', readOnly: true, junk: 1 },
        'group:eltern': { startLayout: 'haus' },
        bogus: { startLayout: 'x' },
        'user:leer': {},
    });
    ok(Object.keys(s).sort().join() === 'group:eltern,user:kind', 'settings cleaned');
    ok(viewerInfo(kind, s).readOnly === true && viewerInfo(kind, s).startLayout === 'kids', 'kind: own settings');
    ok(
        viewerInfo(mama, s).readOnly === false && viewerInfo(mama, s).startLayout === 'haus',
        'mama: group start layout',
    );
    ok(viewerInfo({ ...mama, stateWrite: false }, s).readOnly === true, 'ACL without state write: read-only');
    ok(viewerInfo(anon, s).readOnly === false, 'no login: not read-only (nothing to go by)');
    ok(viewerInfo(admin, { 'user:admin': { readOnly: true } }).readOnly === false, 'admin is never read-only');
}

// ── single widgets (#1091) ───────────────────────────────────────────────────
{
    const cfg = {
        layouts: [
            {
                id: 'l1',
                sections: [
                    {
                        id: 's1',
                        name: 'Haus',
                        tabs: [
                            {
                                id: 't1',
                                name: 'Licht',
                                widgets: [
                                    { id: 'wOpen', type: 'switch', title: 'Flur', gridPos: { x: 0, y: 0, w: 2, h: 2 } },
                                    {
                                        id: 'wCam',
                                        type: 'camera',
                                        title: 'Kamera',
                                        datapoint: 'cam.0.url',
                                        access: { users: ['mama'] },
                                        gridPos: { x: 2, y: 0, w: 4, h: 3 },
                                    },
                                ],
                            },
                            {
                                id: 't2',
                                name: 'Keller',
                                access: { users: ['mama'] },
                                widgets: [
                                    { id: 'wK', type: 'value', title: 'Kind-tabu', access: { groups: ['eltern'] } },
                                ],
                            },
                        ],
                    },
                ],
            },
        ],
    };
    ok(acc.needsAccessSplit(cfg, {}), 'a widget with a rule needs the split');
    const pub = clone(cfg);
    const { entries } = acc.splitAccess(pub, {});
    const wKey = acc.widgetKey('s1', 't1', 'wCam');
    ok(entries[wKey] && entries[wKey].scope === 'widget', 'widget entry stored');
    const stub = pub.layouts[0].sections[0].tabs[0].widgets[1];
    ok(stub.accessProtected === true && stub.gridPos.w === 4, 'stub keeps its place');
    ok(
        !JSON.stringify(pub).includes('cam.0.url') && !JSON.stringify(pub).includes('Kamera'),
        'content out of the state',
    );
    ok(!acc.needsAccessSplit(pub, entries), 'split config is clean');
    // A save with the stub keeps the stored widget; a moved stub moves it.
    const again = clone(pub);
    again.layouts[0].sections[0].tabs[0].widgets[1].gridPos = { x: 0, y: 4, w: 4, h: 3 };
    const r2 = acc.splitAccess(again, entries);
    ok(
        r2.entries[wKey].node.title === 'Kamera' && r2.entries[wKey].node.gridPos.y === 4,
        'stub save keeps content, takes place',
    );
    // Viewers
    ok(acc.viewContent(entries, mama)[wKey], 'mama gets the widget');
    ok(!acc.viewContent(entries, kind)[wKey], 'kind does not');
    ok(!acc.viewContent(entries, { ...admin, all: false })[wKey], 'an administrator in the frontend does not either');
    // Widget rule inside a restricted tab: filtered when the tab is handed out.
    const tKey = acc.tabKey('s1', 't2');
    const forMama = acc.viewContent(entries, { user: 'mama', groups: [], all: false })[tKey];
    ok(
        forMama && forMama.widgets[0].accessProtected === true,
        'widget inside the tab filtered for mama (not in eltern)',
    );
    const forPapa = acc.viewContent(entries, { user: 'mama', groups: ['eltern'], all: false })[tKey];
    ok(forPapa.widgets[0].title === 'Kind-tabu', 'and handed out to a member of eltern');
    // Inflate fills the widget stub back.
    const full = acc.inflateAccess(pub, entries);
    ok(full.layouts[0].sections[0].tabs[0].widgets[1].title === 'Kamera', 'inflate restores the widget');
    // Deleting the widget in the editor drops the entry.
    const del = clone(pub);
    del.layouts[0].sections[0].tabs[0].widgets.splice(1, 1);
    ok(acc.needsAccessSplit(del, entries), 'a deleted stub needs the split');
    ok(!acc.splitAccess(del, entries).entries[wKey], 'entry gone with the widget');
    // A PIN widget inside a restricted widget entry: only for whom it is visible.
    const pinEntries = {
        [wKey]: {
            scope: 'widget',
            layoutId: 'l1',
            sectionId: 's1',
            tabId: 't1',
            access: { users: ['mama'], groups: [] },
            node: { id: 'wCam', pinProtected: true },
        },
    };
    ok(!acc.pinKeyAllowed(pinEntries, 'widget:wCam', kind), 'PIN of a restricted widget: not for kind');
    ok(acc.pinKeyAllowed(pinEntries, 'widget:wCam', mama), 'PIN of a restricted widget: mama');
}

// ── API ──────────────────────────────────────────────────────────────────────
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-access-'));
const vault = new vaultMod.VaultFile(dir);
{
    const cfg = sample();
    cfg.layouts[0].sections[0].pin = '1234';
    const { publicConfig, protected: prot } = vaultMod.splitDashboard(cfg);
    const data = vaultMod.DEFAULT_VAULT();
    data.serverSecret = generateServerSecret();
    data.sections = vaultMod.buildVaultSections(prot).sections;
    data.access = acc.splitAccess(publicConfig, {}).entries;
    data.accessUsers = { 'user:kind': { readOnly: true, startLayout: 'kids' } };
    data.accessMode = 'both';
    vault.save(data);
}
const viewers = { kind, mama, admin };
const api = createSecurityApi({
    vault,
    log: { info() {}, warn() {}, error() {} },
    // The test names the viewer in a header; main.js believes X-Aura-User only over IPC.
    viewerOf: async (req) => viewers[req.headers['x-test-user']] || null,
    principals: async () => ({ users: [{ id: 'kind', name: 'Kind', enabled: true }], groups: [] }),
    webLogin: async () => ({ instance: 'web.0', found: true, auth: false }),
});
const server = http.createServer((req, res) => api.handle(req, res, new URL(req.url, 'http://localhost')));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/api/aura`;
async function call(method, route, { user, body, token } = {}) {
    const headers = { 'X-Aura-Request': '1' };
    if (user) headers['x-test-user'] = user;
    if (token) headers['X-Aura-Token'] = token;
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}/${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json().catch(() => null) };
}
try {
    let r = await call('GET', 'access/me', { user: 'kind' });
    ok(r.json.user === 'kind' && r.json.readOnly === true && r.json.startLayout === 'kids', '/access/me for kind');
    r = await call('GET', 'access/me');
    ok(r.json.user === null && r.json.readOnly === false, '/access/me without login');

    r = await call('GET', 'access/content', { user: 'mama' });
    ok(r.json.entries['section:sAlarm'] && r.json.entries['tab:sHaus:tKeller'], 'mama gets both views');
    r = await call('GET', 'access/content', { user: 'kind' });
    ok(Object.keys(r.json.entries).length === 0, 'kind gets nothing');
    r = await call('GET', 'access/content');
    ok(Object.keys(r.json.entries).length === 0, 'anonymous gets nothing');

    r = await call('POST', 'pin/unlock', { user: 'kind', body: { key: 'section:sAlarm', pin: '1234' } });
    ok(r.status === 403, 'kind cannot unlock the restricted PIN section, even with the PIN');
    r = await call('POST', 'pin/unlock', { user: 'mama', body: { key: 'section:sAlarm', pin: '1234' } });
    ok(r.status === 200 && JSON.stringify(r.json.content).includes('wAlarm'), 'mama unlocks it with the PIN');

    r = await call('GET', 'access/admin');
    ok(r.status === 401, '/access/admin needs the admin session');
    const secret = vault.load().serverSecret;
    const adminTok = signToken({ role: 'admin' }, secret, 60000);
    r = await call('GET', 'access/admin', { token: adminTok });
    ok(r.status === 200 && r.json.principals.users[0].id === 'kind' && r.json.rules['section:sAlarm'], '/access/admin');
    r = await call('GET', 'access/content', { token: adminTok });
    ok(Object.keys(r.json.entries).length === 0, 'frontend: an Aura admin session does not lift the rules');
    r = await call('GET', 'access/content', { user: 'admin' });
    ok(Object.keys(r.json.entries).length === 0, 'frontend: the rules apply to an ioBroker administrator too');
    r = await call('GET', 'access/me', { user: 'admin' });
    ok(r.json.user === 'admin' && r.json.readOnly === false, 'an administrator is never read-only');
    r = await call('GET', 'vault', { token: adminTok });
    ok(r.json.access && r.json.access['section:sAlarm'].node, '/vault carries the restricted nodes for the editor');

    r = await call('POST', 'access/settings', { body: { settings: { 'user:kind': { readOnly: true } } } });
    ok(r.status === 401, '/access/settings needs the admin session');
    r = await call('POST', 'access/settings', {
        token: adminTok,
        body: { settings: { 'group:eltern': { startLayout: 'x' } } },
    });
    ok(r.status === 200 && vault.load().accessUsers['group:eltern'].startLayout === 'x', 'settings stored');
    r = await call('GET', 'access/me', { user: 'mama' });
    ok(r.json.startLayout === 'x', 'group start layout applies');

    // ── Modes (#1091): PIN only / ioBroker users only / both ──
    r = await call('GET', 'admin/status', { user: 'admin' });
    ok(r.json.mode === 'both' && r.json.passwordLogin && r.json.iobrokerLogin && r.json.iobrokerAdmin, 'status: both');
    r = await call('POST', 'admin/login-iobroker', { user: 'mama' });
    ok(r.status === 403, 'ioBroker login of a non-administrator opens no backend');
    r = await call('POST', 'admin/login-iobroker');
    ok(r.status === 401, 'ioBroker login without a login');
    r = await call('POST', 'admin/login-iobroker', { user: 'admin' });
    ok(r.status === 200 && r.json.token && r.json.user === 'admin', 'administrator opens the backend by login');
    const loginTok = r.json.token;

    r = await call('POST', 'access/mode', { token: adminTok, body: { mode: 'iobroker' } });
    ok(r.status === 409, '"ioBroker only" needs the ioBroker admin login of this request');
    r = await call('POST', 'access/mode', { token: adminTok, body: { mode: 'nope' } });
    ok(r.status === 400, 'unknown mode refused');
    r = await call('POST', 'access/mode', { token: adminTok, user: 'admin', body: { mode: 'iobroker' } });
    ok(r.status === 200 && r.json.token && vault.load().accessMode === 'iobroker', 'switched to "ioBroker only"');
    r = await call('GET', 'access/admin', { token: adminTok });
    ok(r.status === 401, '"ioBroker only": a PIN session no longer counts');
    r = await call('GET', 'access/admin', { token: loginTok });
    ok(r.status === 200 && r.json.mode === 'iobroker', '"ioBroker only": the login session counts');
    r = await call('POST', 'admin/login', { body: { password: 'x' } });
    ok(r.status === 403, '"ioBroker only": password login refused');
    r = await call('POST', 'pin/unlock', { user: 'mama', body: { key: 'section:sAlarm', pin: '1234' } });
    ok(r.status === 403, '"ioBroker only": view PINs refused');
    r = await call('POST', 'pin/open', { user: 'mama', body: { key: 'section:sAlarm' } });
    ok(
        r.status === 200 && r.json.unlockToken && JSON.stringify(r.json.content).includes('wAlarm'),
        'pin/open for mama',
    );
    r = await call('POST', 'pin/open', { user: 'kind', body: { key: 'section:sAlarm' } });
    ok(r.status === 403, 'pin/open respects the rule');
    r = await call('POST', 'pin/open', { body: { key: 'section:sAlarm' } });
    ok(r.status === 401, 'pin/open needs a login');

    r = await call('POST', 'access/show-locked', { body: { value: true } });
    ok(r.status === 401, 'show-locked needs the admin');
    r = await call('POST', 'access/show-locked', { token: loginTok, body: { value: 'yes' } });
    ok(r.status === 400, 'show-locked wants a boolean');
    r = await call('POST', 'access/show-locked', { token: loginTok, body: { value: true } });
    ok(r.status === 200 && vault.load().accessShowLocked === true, 'show-locked stored');
    r = await call('GET', 'access/admin', { token: loginTok });
    ok(r.json.showLocked === true, 'access/admin reports show-locked');
    ok(
        r.json.web && r.json.web.instance === 'web.0' && r.json.web.found === true && r.json.web.auth === false,
        'access/admin reports the web instance and its login',
    );
    r = await call('POST', 'access/show-locked', { token: loginTok, body: { value: false } });
    ok(r.status === 200 && vault.load().accessShowLocked === undefined, 'show-locked off removes the flag');
    r = await call('POST', 'access/mode', { token: loginTok, body: { mode: 'pin' } });
    ok(r.status === 200 && vault.load().accessMode === 'pin', 'switched to "PIN only"');
    r = await call('POST', 'pin/open', { user: 'mama', body: { key: 'section:sAlarm' } });
    ok(r.status === 403, '"PIN only": pin/open refused');
    r = await call('POST', 'pin/unlock', { user: 'kind', body: { key: 'section:sAlarm', pin: '1234' } });
    ok(r.status === 200, '"PIN only": the rule does not apply, the PIN does');
    r = await call('GET', 'access/me', { user: 'kind' });
    ok(
        r.json.mode === 'pin' && r.json.readOnly === false && r.json.startLayout === null,
        '"PIN only": nothing per user',
    );
    r = await call('POST', 'admin/login-iobroker', { user: 'admin' });
    ok(r.status === 403, '"PIN only": no backend through the ioBroker login');
} finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`access-split: ${pass} checks passed`);
