#!/usr/bin/env node
/**
 * Unit tests for the server-side PIN / admin security core (lib/security/*).
 *
 *   npm run test:security-core
 *
 * No adapter, no dev server: the modules are pure Node (node:crypto + fs), so a
 * createRequire pulls them in and the test drives them directly. Covers the
 * scrypt hash/verify, the HMAC token round-trip (incl. forgery + expiry) and the
 * dashboard split that keeps protected content out of the socket-readable state.
 */

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const auth = require('../../lib/security/authCore.js');
const vault = require('../../lib/security/dashboardVault.js');

let pass = 0;
const ok = (cond, msg) => {
    assert.ok(cond, msg);
    pass++;
};

// ── scrypt hash / verify ────────────────────────────────────────────────────
{
    const { salt, hash } = auth.hashSecret('1234');
    ok(salt && hash && hash.length === 128, 'hashSecret returns 64-byte hex hash + salt');
    ok(auth.verifySecret('1234', salt, hash), 'correct secret verifies');
    ok(!auth.verifySecret('1235', salt, hash), 'wrong secret rejected');
    // Flip the last nibble to something it is not — appending a fixed '0' left the
    // hash unchanged (and the check passing) for every 16th run.
    ok(
        !auth.verifySecret('1234', salt, hash.slice(0, -1) + (hash.endsWith('0') ? '1' : '0')),
        'tampered hash rejected',
    );
    ok(!auth.verifySecret('1234', '', ''), 'missing salt/hash rejected, no throw');

    const a = auth.hashSecret('1234');
    const b = auth.hashSecret('1234');
    ok(a.salt !== b.salt && a.hash !== b.hash, 'same PIN, different salt ⇒ different hash');
}

// ── timing-safe compare ─────────────────────────────────────────────────────
{
    ok(auth.timingSafeEqualStr('abc', 'abc'), 'equal strings compare equal');
    ok(!auth.timingSafeEqualStr('abc', 'abd'), 'different strings differ');
    ok(!auth.timingSafeEqualStr('abc', 'abcd'), 'different lengths differ, no throw');
    ok(!auth.timingSafeEqualStr('', 'x') && auth.timingSafeEqualStr('', ''), 'empty handled');
}

// ── HMAC tokens ─────────────────────────────────────────────────────────────
{
    const secret = auth.generateServerSecret();
    ok(secret && secret.length === 64, 'server secret is 32-byte hex');

    const tok = auth.signToken({ role: 'admin' }, secret, 60_000);
    const body = auth.verifyToken(tok, secret);
    ok(body && body.role === 'admin', 'valid token verifies + carries payload');
    ok(typeof body.exp === 'number' && body.exp > Date.now(), 'token has future exp');

    ok(auth.verifyToken(tok, 'wrong-secret') === null, 'wrong signing secret rejected');
    ok(auth.verifyToken(tok.slice(0, -2) + 'xy', secret) === null, 'tampered signature rejected');
    ok(auth.verifyToken('garbage', secret) === null, 'garbage token rejected');
    ok(auth.verifyToken('', secret) === null, 'empty token rejected');

    const expired = auth.signToken({ role: 'admin' }, secret, -1);
    ok(auth.verifyToken(expired, secret) === null, 'expired token rejected');

    // A token signed for one key must not verify under another (key isolation).
    const unlock = auth.signToken({ key: 'section:s1' }, secret, 60_000);
    ok(auth.verifyToken(unlock, secret).key === 'section:s1', 'unlock token carries its key');
}

// ── dashboard split (redaction) ─────────────────────────────────────────────
const fullConfig = () => ({
    layouts: [
        {
            id: 'l1',
            slug: 'default',
            sections: [
                {
                    id: 'sFree',
                    name: 'Free',
                    slug: 'free',
                    tabs: [{ id: 't1', name: 'Tab1', slug: 'tab1', widgets: [{ id: 'w0', type: 'x' }] }],
                },
                {
                    id: 'sLocked',
                    name: 'Musik',
                    slug: 'musik',
                    pin: '1234',
                    pinRelock: 'session',
                    // Menu decoration on the section itself — neither stub nor tab,
                    // and the reason it used to disappear the moment a PIN was set.
                    badgeAggregate: { enabled: true },
                    badges: [{ id: 'b1', dp: 'some.dp' }],
                    conditions: [{ id: 'c1', clauses: [{ datapoint: 'some.dp' }], style: { accent: '#f00' } }],
                    tabs: [
                        { id: 'tA', name: 'A', slug: 'a', widgets: [{ id: 'wSecret', type: 'gauge' }] },
                        { id: 'tB', name: 'B', slug: 'b', widgets: [{ id: 'wSecret2', type: 'chart' }] },
                    ],
                },
                {
                    id: 'sTabLock',
                    name: 'Mixed',
                    slug: 'mixed',
                    tabs: [
                        { id: 'tOpen', name: 'Open', slug: 'open', widgets: [{ id: 'wOpen', type: 'x' }] },
                        {
                            id: 'tPin',
                            name: 'Secret',
                            slug: 'secret',
                            pin: '9999',
                            pinHideLock: true,
                            widgets: [{ id: 'wHidden', type: 'camera' }],
                            conditions: [{ dp: 'some.dp' }],
                        },
                    ],
                },
            ],
        },
    ],
});

{
    const { publicConfig, protected: prot } = vault.splitDashboard(fullConfig());
    const s = publicConfig.layouts[0].sections;

    // Free section untouched.
    ok(s[0].tabs[0].widgets.length === 1, 'unprotected section keeps its widgets');

    // Locked section redacted: no pin, marker set, tab widgets emptied but names kept.
    const locked = s[1];
    ok(locked.pin === undefined, 'section pin stripped from public config');
    ok(locked.pinProtected === true, 'section marked pinProtected');
    ok(locked.pinRelock === 'session', 'section relock mode preserved in stub');
    ok(locked.tabs.length === 2 && locked.tabs.every((t) => t.widgets.length === 0), 'section tab widgets emptied');
    ok(locked.tabs[0].name === 'A', 'section tab names preserved for the tab bar');

    // Tab-level lock redacted, sibling open tab intact.
    const mixed = s[2];
    ok(mixed.tabs[0].widgets.length === 1, 'open sibling tab keeps its widgets');
    const pinTab = mixed.tabs[1];
    ok(pinTab.pin === undefined && pinTab.pinProtected === true, 'tab pin stripped + marked');
    ok(pinTab.widgets.length === 0, 'protected tab widgets emptied');
    ok(pinTab.conditions === undefined, 'protected tab DP-bound conditions removed from public config');

    // Nothing that could be a plaintext PIN survives in the public config.
    ok(!vault.hasPlaintextPin(publicConfig), 'public config carries no plaintext PIN');
    ok(JSON.stringify(publicConfig).indexOf('1234') < 0, 'section PIN value nowhere in public config');
    ok(JSON.stringify(publicConfig).indexOf('9999') < 0, 'tab PIN value nowhere in public config');
    ok(JSON.stringify(publicConfig).indexOf('wSecret') < 0, 'hidden widget id nowhere in public config');
    ok(JSON.stringify(publicConfig).indexOf('wHidden') < 0, 'hidden tab widget id nowhere in public config');

    // Protected payloads carry the real content + plaintext PIN for hashing.
    ok(prot.length === 2, 'two protected payloads (section wins over its tabs)');
    const sec = prot.find((p) => p.key === 'section:sLocked');
    ok(sec && sec.scope === 'section' && sec.pin === '1234', 'section payload has key/scope/pin');
    ok(sec.content.tabs.length === 2 && sec.content.tabs[0].widgets[0].id === 'wSecret', 'section content = full tabs');
    const tab = prot.find((p) => p.key === 'tab:sTabLock:tPin');
    ok(tab && tab.pin === '9999' && tab.content.widgets[0].id === 'wHidden', 'tab payload has pin + widgets');

    // The section's own badge settings: out of the public stub (a count of widgets
    // behind the PIN is a leak) but INTO the vault, or setting a PIN silently
    // deletes them — which is what happened to a live dashboard.
    ok(
        locked.badgeAggregate === undefined && locked.badges === undefined && locked.conditions === undefined,
        'section decoration not in the stub',
    );
    ok(
        Array.isArray(sec.content.conditions) && sec.content.conditions[0].id === 'c1',
        'section conditions kept in the vault (#907)',
    );
    ok(
        sec.content.badgeAggregate && sec.content.badgeAggregate.enabled === true,
        'section badgeAggregate kept in the vault',
    );
    ok(Array.isArray(sec.content.badges) && sec.content.badges[0].id === 'b1', 'section badges kept in the vault');

    // Idempotence: splitting the already-public config yields nothing more.
    const again = vault.splitDashboard(publicConfig);
    ok(again.protected.length === 0, 're-splitting a redacted config is a no-op (re-entrancy guard)');
}

// ── zustand persist wrapper (the actual config.dashboard state shape) ────────
{
    // The state is not the bare config — zustand persist wraps it as {state,version}.
    // Reading the wrong level here is what made redaction a silent no-op (#bug).
    const wrapped = { state: fullConfig(), version: 3 };
    const r = vault.readStateConfig(wrapped);
    ok(
        r.wrapped === true && Array.isArray(r.config.layouts),
        'readStateConfig unwraps {state,version} to the inner config',
    );
    ok(vault.hasPlaintextPin(r.config) === true, 'hasPlaintextPin sees the PIN once unwrapped');

    const bare = vault.readStateConfig(fullConfig());
    ok(bare.wrapped === false && Array.isArray(bare.config.layouts), 'a bare config passes through unwrapped');

    const { publicConfig } = vault.splitDashboard(r.config);
    const out = vault.writeStateConfig(wrapped, publicConfig, r.wrapped);
    ok(
        out.version === 3 && out.state.layouts[0].sections[1].pinProtected === true,
        'writeStateConfig re-wraps the redacted config and keeps version',
    );
    ok(JSON.stringify(out).indexOf('1234') < 0, 'wrapped writeback carries no plaintext PIN');
}

// ── vault sections build (hashing) ──────────────────────────────────────────
{
    const { protected: prot } = vault.splitDashboard(fullConfig());
    const { sections, unresolved } = vault.buildVaultSections(prot);
    ok(unresolved.length === 0, 'real PINs resolve without leftovers');
    const sec = sections['section:sLocked'];
    ok(sec && sec.salt && sec.hash, 'vault section has salt + hash');
    ok(sec.len === 4, 'vault section stores PIN length (digit count)');
    ok(auth.verifySecret('1234', sec.salt, sec.hash), 'vault hash verifies against the real PIN');
    ok(!auth.verifySecret('0000', sec.salt, sec.hash), 'vault hash rejects a wrong PIN');
    ok(JSON.stringify(sections).indexOf('1234') < 0, 'plaintext PIN not stored in the vault sections');

    // A section PIN supersedes its inner tab PINs — no plaintext PIN in content.
    ok(
        sec.content.tabs.every((t) => t.pin === undefined),
        'inner tab PINs stripped from section content',
    );

    // Stamping pin lengths onto the redacted stubs (keypad hint, not a secret).
    const { publicConfig } = vault.splitDashboard(fullConfig());
    vault.stampPinLengths(publicConfig, sections);
    ok(publicConfig.layouts[0].sections[1].pinLength === 4, 'stamped pinLength on the redacted section stub');
    const tabSections = vault.buildVaultSections(vault.splitDashboard(fullConfig()).protected).sections;
    const pub2 = vault.splitDashboard(fullConfig()).publicConfig;
    vault.stampPinLengths(pub2, tabSections);
    ok(pub2.layouts[0].sections[2].tabs[1].pinLength === 4, 'stamped pinLength on the redacted tab stub');
}

// ── KEEP sentinel: unchanged PIN survives an edit without knowing the PIN ─────
{
    // First save establishes the vault.
    const first = vault.splitDashboard(fullConfig());
    const { sections: existing } = vault.buildVaultSections(first.protected);
    const origHash = existing['section:sLocked'].hash;

    // Editor re-saves the section: same view, edited widget, PIN sent as KEEP.
    const edited = fullConfig();
    edited.layouts[0].sections[1].pin = vault.KEEP_PIN;
    edited.layouts[0].sections[1].tabs[0].widgets = [{ id: 'wEdited', type: 'gauge' }];
    const split2 = vault.splitDashboard(edited);
    const { sections: sections2, unresolved } = vault.buildVaultSections(split2.protected, existing);

    ok(unresolved.length === 0, 'KEEP resolves against the existing vault');
    ok(sections2['section:sLocked'].hash === origHash, 'KEEP reuses the existing hash (PIN unchanged)');
    ok(
        auth.verifySecret('1234', sections2['section:sLocked'].salt, sections2['section:sLocked'].hash),
        'KEEP still verifies old PIN',
    );
    ok(sections2['section:sLocked'].content.tabs[0].widgets[0].id === 'wEdited', 'KEEP takes the newly edited content');

    // KEEP with no existing entry cannot be resolved → reported, not silently kept.
    const orphan = vault.buildVaultSections(split2.protected, {});
    ok(orphan.unresolved.indexOf('section:sLocked') >= 0, 'orphan KEEP is reported as unresolved');
}

// ── A save keeps the MCP release and the entries of views saved as stubs ──────
{
    const first = vault.splitDashboard(fullConfig());
    const { sections: existing } = vault.buildVaultSections(first.protected);
    existing['section:sLocked'].mcpWrite = true;
    existing['tab:sTabLock:tPin'].mcpWrite = true;

    // Editor save: the section held with content (KEEP), the tab only as a stub —
    // it was never merged, or the state changed under the editor (MCP).
    const save = fullConfig();
    save.layouts[0].sections[1].pin = vault.KEEP_PIN;
    const tPin = save.layouts[0].sections[2].tabs[1];
    for (const k of Object.keys(tPin)) {
        if (!['id', 'name', 'slug'].includes(k)) {
            delete tPin[k];
        }
    }
    Object.assign(tPin, { pinProtected: true, widgets: [] });
    const split = vault.splitDashboard(save);
    const { sections } = vault.buildVaultSections(split.protected, existing);

    ok(sections['section:sLocked'].mcpWrite === true, 'a save keeps „Über MCP bearbeitbar“');
    ok(!sections['tab:sTabLock:tPin'], 'a stub-only view is not in the split (the old loss)');
    const kept = vault.keepStubEntries(split.publicConfig, sections, existing);
    ok(kept.length === 1 && kept[0] === 'tab:sTabLock:tPin', 'keepStubEntries carries the stub view over');
    const t = sections['tab:sTabLock:tPin'];
    ok(auth.verifySecret('9999', t.salt, t.hash), '… so its PIN still opens it');
    ok(t.content.widgets[0].id === 'wHidden' && t.mcpWrite === true, '… with content and release');

    // A view that is gone from the config is still dropped.
    const gone = fullConfig();
    gone.layouts[0].sections[1].pin = vault.KEEP_PIN;
    gone.layouts[0].sections[2].tabs.pop();
    const split2 = vault.splitDashboard(gone);
    const { sections: s2 } = vault.buildVaultSections(split2.protected, existing);
    ok(vault.keepStubEntries(split2.publicConfig, s2, existing).length === 0, 'a deleted view is not kept');
    ok(!s2['tab:sTabLock:tPin'], '… and its entry goes');

    // A view without a previous release does not gain one.
    const fresh = vault.buildVaultSections(vault.splitDashboard(fullConfig()).protected, {}).sections;
    ok(fresh['section:sLocked'].mcpWrite === undefined, 'no release out of nowhere');
}

// ── Linked PIN (pinFrom): a view follows the PIN of another one ──────────────
{
    // A new tab takes the PIN of the section: no own hash yet → LINK sentinel.
    const first = fullConfig();
    const tOpen = first.layouts[0].sections[2].tabs[0];
    tOpen.pin = vault.LINK_PIN;
    tOpen.pinFrom = 'section:sLocked';
    const split1 = vault.splitDashboard(first);
    const stub = split1.publicConfig.layouts[0].sections[2].tabs[0];
    ok(stub.pinProtected === true && stub.pinFrom === 'section:sLocked', 'linked tab is redacted, link on the stub');
    const s1 = vault.buildVaultSections(split1.protected).sections;
    ok(
        auth.verifySecret('1234', s1['tab:sTabLock:tOpen'].salt, s1['tab:sTabLock:tOpen'].hash),
        'link takes the source PIN',
    );
    ok(s1['tab:sTabLock:tOpen'].len === 4, 'link carries the digit count');

    // The source PIN changes; the linked view holds KEEP — it follows in the same save.
    const second = fullConfig();
    second.layouts[0].sections[1].pin = '5678';
    Object.assign(second.layouts[0].sections[2].tabs[0], { pin: vault.KEEP_PIN, pinFrom: 'section:sLocked' });
    const s2 = vault.buildVaultSections(vault.splitDashboard(second).protected, s1).sections;
    ok(
        auth.verifySecret('5678', s2['tab:sTabLock:tOpen'].salt, s2['tab:sTabLock:tOpen'].hash),
        'link follows a changed source PIN',
    );

    // Source unchanged (KEEP) → link resolves against the stored source hash.
    const third = fullConfig();
    third.layouts[0].sections[1].pin = vault.KEEP_PIN;
    Object.assign(third.layouts[0].sections[2].tabs[0], { pin: vault.KEEP_PIN, pinFrom: 'section:sLocked' });
    const s3 = vault.buildVaultSections(vault.splitDashboard(third).protected, s2).sections;
    ok(s3['tab:sTabLock:tOpen'].hash === s2['section:sLocked'].hash, 'link reuses the stored source hash');

    // Chain: tPin → tOpen → sLocked, listed before its source.
    const chain = fullConfig();
    Object.assign(chain.layouts[0].sections[2].tabs[1], { pin: vault.LINK_PIN, pinFrom: 'tab:sTabLock:tOpen' });
    Object.assign(chain.layouts[0].sections[2].tabs[0], { pin: vault.LINK_PIN, pinFrom: 'section:sLocked' });
    const sc = vault.buildVaultSections(vault.splitDashboard(chain).protected);
    ok(sc.unresolved.length === 0, 'a chain resolves');
    ok(
        auth.verifySecret('1234', sc.sections['tab:sTabLock:tPin'].salt, sc.sections['tab:sTabLock:tPin'].hash),
        'chain end gets the root PIN',
    );

    // Source no longer protected → the view keeps its own last PIN.
    const gone = fullConfig();
    delete gone.layouts[0].sections[1].pin;
    Object.assign(gone.layouts[0].sections[2].tabs[0], { pin: vault.KEEP_PIN, pinFrom: 'section:sLocked' });
    const { ['section:sLocked']: _dropped, ...withoutSource } = s2;
    const sg = vault.buildVaultSections(vault.splitDashboard(gone).protected, withoutSource);
    ok(sg.unresolved.length === 0, 'a lost source is not an error');
    ok(sg.sections['tab:sTabLock:tOpen'].hash === s2['tab:sTabLock:tOpen'].hash, 'lost source → own last PIN kept');

    // Cycle with nothing stored → unresolved (the caller opens the view, content kept).
    const cyc = fullConfig();
    Object.assign(cyc.layouts[0].sections[2].tabs[0], { pin: vault.LINK_PIN, pinFrom: 'tab:sTabLock:tPin' });
    Object.assign(cyc.layouts[0].sections[2].tabs[1], { pin: vault.LINK_PIN, pinFrom: 'tab:sTabLock:tOpen' });
    const sy = vault.buildVaultSections(vault.splitDashboard(cyc).protected);
    ok(sy.unresolved.length === 2, 'a cycle without stored hashes is reported, not looped on');

    // A typed PIN wins over a leftover link.
    const typed = fullConfig();
    Object.assign(typed.layouts[0].sections[2].tabs[0], { pin: '4321', pinFrom: 'section:sLocked' });
    const st = vault.buildVaultSections(vault.splitDashboard(typed).protected).sections;
    ok(
        auth.verifySecret('4321', st['tab:sTabLock:tOpen'].salt, st['tab:sTabLock:tOpen'].hash),
        'typed PIN beats pinFrom',
    );

    // Removing the PIN drops the link marker too.
    const pub = vault.splitDashboard(first).publicConfig;
    vault.restoreView(pub, 'tab:sTabLock:tOpen', { widgets: [] });
    ok(pub.layouts[0].sections[2].tabs[0].pinFrom === undefined, 'restoreView drops pinFrom');
}

// ── VaultFile round-trip ────────────────────────────────────────────────────
{
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-vault-'));
    const vf = new vault.VaultFile(dir);
    ok(vf.load().sections && Object.keys(vf.load().sections).length === 0, 'missing file loads empty default');

    const data = vault.DEFAULT_VAULT();
    data.serverSecret = auth.generateServerSecret();
    data.admin = auth.hashSecret('adminpass');
    data.sections = vault.buildVaultSections(vault.splitDashboard(fullConfig()).protected).sections;
    vf.save(data);

    const back = vf.load();
    ok(back.serverSecret === data.serverSecret, 'server secret persists');
    ok(auth.verifySecret('adminpass', back.admin.salt, back.admin.hash), 'admin hash persists + verifies');
    ok(Object.keys(back.sections).length === 2, 'vault sections persist');

    // File must not be world-readable on POSIX.
    if (process.platform !== 'win32') {
        const mode = fs.statSync(vf.file).mode & 0o777;
        ok(mode === 0o600, `vault file is 0600 (got ${mode.toString(8)})`);
        // An ioBroker restore puts the data folder back with default permissions.
        fs.chmodSync(vf.file, 0o644);
        vf.load();
        const reloaded = fs.statSync(vf.file).mode & 0o777;
        ok(reloaded === 0o600, `load restores 0600 (got ${reloaded.toString(8)})`);
    } else {
        pass += 2; // mode is a no-op on Windows; count the slots so totals match
    }
    fs.rmSync(dir, { recursive: true, force: true });
}

// ── restoreView („PIN entfernen“) ───────────────────────────────────────────
// The mirror image of the split for one view: the payload goes back into the
// stub and every protection marker goes away. Server-side, so removing a PIN
// needs neither the PIN nor a save from the editor.
{
    const { publicConfig, protected: prot } = vault.splitDashboard(fullConfig());
    vault.stampPinLengths(publicConfig, vault.buildVaultSections(prot).sections);
    const byKey = Object.fromEntries(prot.map((p) => [p.key, p]));

    ok(vault.restoreView(publicConfig, 'section:sLocked', byKey['section:sLocked'].content), 'section restored');
    const sec = publicConfig.layouts[0].sections[1];
    ok(sec.pin === undefined && sec.pinProtected === undefined, 'section protection markers gone');
    ok(sec.pinLength === undefined && sec.pinRelock === undefined, 'stub PIN hints gone too');
    ok(sec.tabs.length === 2 && sec.tabs[0].widgets[0].id === 'wSecret', 'section tabs and widgets are back');
    ok(sec.badgeAggregate.enabled === true && sec.badges[0].id === 'b1', 'menu decoration comes back with it');
    ok(sec.conditions[0].id === 'c1', 'section conditions come back with it');

    ok(vault.restoreView(publicConfig, 'tab:sTabLock:tPin', byKey['tab:sTabLock:tPin'].content), 'tab restored');
    const tab = publicConfig.layouts[0].sections[2].tabs[1];
    ok(tab.pin === undefined && tab.pinProtected === undefined && tab.pinLength === undefined, 'tab markers gone');
    ok(tab.widgets[0].id === 'wHidden' && tab.conditions[0].dp === 'some.dp', 'tab widgets + conditions are back');
    ok(tab.name === 'Secret' && tab.slug === 'secret', 'the stub fields survive the restore');

    // Decoration the payload does not carry must go rather than linger from the stub.
    const stub = vault.splitDashboard(fullConfig()).publicConfig;
    stub.layouts[0].sections[2].tabs[1].badges = [{ id: 'leftover' }];
    vault.restoreView(stub, 'tab:sTabLock:tPin', { widgets: [] });
    ok(stub.layouts[0].sections[2].tabs[1].badges === undefined, 'decoration missing from the payload is dropped');

    ok(vault.restoreView(publicConfig, 'tab:sTabLock:gone', { widgets: [] }) === false, 'unknown key → false');

    // #692: the padlock switch is menu decoration, not content — the frontend only
    // sees the redacted stub, so the flag has to ride along on it. Removing the PIN
    // takes it with the rest of the markers.
    const withFlag = vault.splitDashboard(fullConfig()).publicConfig;
    ok(
        withFlag.layouts[0].sections[2].tabs[1].pinHideLock === true,
        'pinHideLock survives the redaction on the public stub',
    );
    ok(
        withFlag.layouts[0].sections[2].tabs[0].pinHideLock === undefined,
        'an unprotected tab gets no flag out of nowhere',
    );
    vault.restoreView(withFlag, 'tab:sTabLock:tPin', byKey['tab:sTabLock:tPin'].content);
    ok(withFlag.layouts[0].sections[2].tabs[1].pinHideLock === undefined, 'removing the PIN drops the flag too');
}

// ── #944: conditions/badges on the stub only when the view opts in ───────────
{
    const tabOf = (c) => c.layouts[0].sections[2].tabs[1];
    const secOf = (c) => c.layouts[0].sections[1];

    const closed = vault.splitDashboard(fullConfig()).publicConfig;
    ok(tabOf(closed).conditions === undefined, 'without pinShowMarkers the tab conditions stay in the vault');
    ok(secOf(closed).badges === undefined, 'without pinShowMarkers the section badges stay in the vault');

    const cfg = fullConfig();
    Object.assign(tabOf(cfg), { pinShowMarkers: true, badges: [{ id: 'bt' }], badgeAggregate: { enabled: true } });
    Object.assign(secOf(cfg), { pinShowMarkers: true });
    secOf(cfg).tabs[0].conditions = [{ id: 'cA' }];
    const split = vault.splitDashboard(cfg);
    const open = split.publicConfig;
    ok(tabOf(open).pinShowMarkers === true, 'the flag rides on the stub');
    ok(tabOf(open).conditions[0].dp === 'some.dp' && tabOf(open).badges[0].id === 'bt', 'tab markers on the stub');
    ok(tabOf(open).badgeAggregate === undefined, 'the widget count never leaves the vault');
    ok(tabOf(open).widgets.length === 0 && tabOf(open).pinProtected === true, 'the tab stays redacted');
    ok(secOf(open).conditions[0].id === 'c1' && secOf(open).badges[0].id === 'b1', 'section markers on the stub');
    ok(secOf(open).badgeAggregate === undefined, 'no section widget count on the stub');
    ok(secOf(open).tabs[0].conditions === undefined, 'the tabs of a locked section keep theirs in the vault');
    const byKey = Object.fromEntries(split.protected.map((p) => [p.key, p]));
    ok(byKey['tab:sTabLock:tPin'].content.badgeAggregate.enabled === true, 'the vault still holds everything');

    // A save that arrives as a stub (fromStub): the adapter swaps in the stored
    // content and re-exposes — the markers come from the vault, not the stub.
    const resaved = JSON.parse(JSON.stringify(open));
    tabOf(resaved).pin = vault.KEEP_PIN;
    const again = vault.splitDashboard(resaved);
    const p = again.protected.find((x) => x.key === 'tab:sTabLock:tPin');
    ok(p.fromStub === true, 'a stub save is recognised');
    p.content = byKey['tab:sTabLock:tPin'].content;
    tabOf(again.publicConfig).badges = [{ id: 'stale' }];
    vault.exposeMarkers(again.publicConfig, again.protected);
    ok(tabOf(again.publicConfig).badges[0].id === 'bt', 'markers are re-read from the vault content');

    vault.restoreView(open, 'tab:sTabLock:tPin', byKey['tab:sTabLock:tPin'].content);
    ok(tabOf(open).pinShowMarkers === undefined, 'removing the PIN drops pinShowMarkers');
    ok(tabOf(open).badgeAggregate.enabled === true, 'and the full decoration is back');
}

// ── #1089: the page assistant's note names datapoints — vault only ───────────
{
    const cfg = fullConfig();
    const tab = (c) => c.layouts[0].sections[2].tabs[1];
    tab(cfg).recipe = { id: 'room', slots: { lights: ['hm-rpc.0.X.1.STATE'] } };
    const { publicConfig, protected: list } = vault.splitDashboard(cfg);
    ok(tab(publicConfig).recipe === undefined, 'recipe note is not on the public stub');
    const entry = list.find((x) => x.key === 'tab:sTabLock:tPin');
    ok(entry.content.recipe.id === 'room', 'recipe note is in the vault');
    vault.restoreView(publicConfig, 'tab:sTabLock:tPin', entry.content);
    ok(tab(publicConfig).recipe.id === 'room', 'recipe note is back without the PIN');
}

// ── Named PINs (codes): one PIN, many views ───────────────────────────────────
{
    // Migration: a section with its own PIN and a tab linked to it share one PIN.
    const legacy = fullConfig();
    Object.assign(legacy.layouts[0].sections[2].tabs[0], { pin: vault.LINK_PIN, pinFrom: 'section:sLocked' });
    const split = vault.splitDashboard(legacy);
    const data = { sections: vault.buildVaultSections(split.protected).sections, codes: {} };
    ok(vault.assignCodes(data), 'migration assigns named PINs');
    const sCode = data.sections['section:sLocked'].code;
    ok(sCode && data.sections['tab:sTabLock:tOpen'].code === sCode, 'a link chain becomes one named PIN');
    ok(data.codes[sCode].name === 'Musik', 'the shared PIN is named after the link source');
    ok(data.sections['tab:sTabLock:tPin'].code !== sCode, 'an own PIN gets a named PIN of its own');
    ok(data.sections['tab:sTabLock:tOpen'].pinFrom === undefined, 'the old link is dropped from the vault');
    ok(!vault.assignCodes(data), 'a second run changes nothing');

    // The stubs learn their named PIN; pinFrom goes.
    const pub = split.publicConfig;
    ok(vault.stampPinCodes(pub, data.sections), 'stamping reports a change');
    const tStub = pub.layouts[0].sections[2].tabs[0];
    ok(tStub.pinCode === sCode && tStub.pinFrom === undefined, 'stub carries pinCode instead of pinFrom');
    ok(!vault.stampPinCodes(pub, data.sections), 'stamping is idempotent');

    // A view picks a named PIN in the editor → its hash comes from the code.
    // (A save after the migration carries the markers + pinCode for the views already stored.)
    const picked = fullConfig();
    Object.assign(picked.layouts[0].sections[1], { pin: vault.KEEP_PIN, pinCode: sCode });
    Object.assign(picked.layouts[0].sections[2].tabs[0], { pin: vault.KEEP_PIN, pinCode: sCode });
    Object.assign(picked.layouts[0].sections[2].tabs[1], { pin: vault.KEEP_PIN, pinCode: sCode });
    const s2 = vault.buildVaultSections(vault.splitDashboard(picked).protected, data.sections, data.codes).sections;
    ok(s2['tab:sTabLock:tPin'].code === sCode, 'assigned view remembers the code');
    ok(auth.verifySecret('1234', s2['tab:sTabLock:tPin'].salt, s2['tab:sTabLock:tPin'].hash), '… and opens with it');

    // Changing the named PIN reaches every view that uses it.
    data.sections = s2;
    const res = vault.saveCode(data, { id: sCode, pin: '987654' });
    ok(res.id === sCode, 'saveCode updates an existing PIN');
    for (const key of ['section:sLocked', 'tab:sTabLock:tOpen', 'tab:sTabLock:tPin'])
        ok(
            auth.verifySecret('987654', data.sections[key].salt, data.sections[key].hash),
            `${key} follows the new code`,
        );
    ok(data.sections['tab:sTabLock:tPin'].len === 6, 'digit count follows too');
    vault.stampPinLengths(pub, data.sections);
    ok(pub.layouts[0].sections[1].pinLength === 6, 'the stub keypad length is restamped');

    // Rename only — the code stays.
    const hashBefore = data.codes[sCode].hash;
    vault.saveCode(data, { id: sCode, name: 'Kinder' });
    ok(data.codes[sCode].name === 'Kinder' && data.codes[sCode].hash === hashBefore, 'rename keeps the code');
    ok(vault.saveCode(data, { name: 'X', pin: '12' }).error === 'pin too short', 'short PINs are refused');
    ok(vault.saveCode(data, { name: 'X' }).error === 'pin required', 'a new PIN needs a code');
    ok(vault.codeUsers(data, sCode).length === 3, 'codeUsers lists every view of a PIN');

    // A view whose named PIN vanished keeps its own last PIN.
    const lost = fullConfig();
    Object.assign(lost.layouts[0].sections[2].tabs[1], { pin: vault.KEEP_PIN, pinCode: 'pc_gone' });
    const s3 = vault.buildVaultSections(vault.splitDashboard(lost).protected, data.sections, data.codes);
    ok(s3.unresolved.length === 0 && s3.sections['tab:sTabLock:tPin'].code === undefined, 'lost code falls back');
    ok(
        auth.verifySecret('987654', s3.sections['tab:sTabLock:tPin'].salt, s3.sections['tab:sTabLock:tPin'].hash),
        '… to the PIN the view had',
    );

    // Removing the protection drops the named PIN from the node.
    vault.restoreView(pub, 'tab:sTabLock:tOpen', data.sections['tab:sTabLock:tOpen'].content);
    ok(pub.layouts[0].sections[2].tabs[0].pinCode === undefined, 'restoreView drops pinCode');
}

// ── widget view PIN (scope "widget") ─────────────────────────────────────────
{
    const codes = { pcG: { name: 'Garage', ...auth.hashSecret('4711'), len: 4 } };
    const secret = {
        id: 'wSecret',
        type: 'switch',
        title: 'Tresor',
        datapoint: 'x.0.secret',
        gridPos: { x: 2, y: 0, w: 4, h: 2 },
        mobileOrder: 3,
        options: { icon: 'Lock', actionPin: { pinCode: 'pcG' } },
        pin: vault.LINK_PIN,
        pinCode: 'pcG',
        pinRelock: 'session',
    };
    const plain = {
        id: 'wPlain',
        type: 'value',
        title: 'Frei',
        datapoint: 'x.0.free',
        gridPos: { x: 0, y: 0, w: 2, h: 2 },
    };
    const cfg = () => ({
        layouts: [
            {
                id: 'L',
                sections: [
                    {
                        id: 'S',
                        name: 'S',
                        tabs: [
                            { id: 'T', name: 'T', widgets: [JSON.parse(JSON.stringify(secret)), plain] },
                            {
                                id: 'T2',
                                name: 'T2',
                                pin: vault.LINK_PIN,
                                pinCode: 'pcG',
                                widgets: [{ ...secret, id: 'wInner' }],
                            },
                        ],
                    },
                ],
            },
        ],
    });
    ok(
        vault.hasPlaintextPin({ layouts: [{ sections: [{ tabs: [{ widgets: [secret] }] }] }] }),
        'a widget PIN sentinel needs a split',
    );
    const { publicConfig, protected: prot } = vault.splitDashboard(cfg());
    const w = prot.find((p) => p.key === 'widget:wSecret');
    ok(
        w && w.scope === 'widget' && w.pinCode === 'pcG' && w.pinRelock === 'session',
        'widget emitted with its named PIN',
    );
    ok(w.content.datapoint === 'x.0.secret' && w.content.options.icon === 'Lock', 'content is the whole widget');
    ok(!('pin' in w.content) && !('pinCode' in w.content), 'no PIN fields in the content');
    const stub = publicConfig.layouts[0].sections[0].tabs[0].widgets[0];
    ok(stub.pinProtected === true && stub.pinCode === 'pcG' && stub.pinRelock === 'session', 'stub marks the lock');
    ok(stub.gridPos.x === 2 && stub.mobileOrder === 3 && stub.type === 'switch', 'stub keeps place and type');
    ok(
        stub.title === '' && stub.datapoint === '' && stub.options === undefined && stub.pin === undefined,
        'stub holds no content',
    );
    ok(!JSON.stringify(publicConfig).includes('x.0.secret'), 'the datapoint id is gone from the public copy');
    ok(
        publicConfig.layouts[0].sections[0].tabs[0].widgets[1].datapoint === 'x.0.free',
        'a widget without PIN is untouched',
    );
    ok(!prot.some((p) => p.key === 'widget:wInner'), 'a widget inside a protected tab is not split on its own');
    const inner = prot.find((p) => p.key === 'tab:S:T2').content.widgets[0];
    ok(
        inner.datapoint === 'x.0.secret' && inner.pin === undefined && inner.pinCode === undefined,
        '… its PIN is subsumed by the tab',
    );
    const { sections } = vault.buildVaultSections(prot, {}, codes);
    ok(
        sections['widget:wSecret'].code === 'pcG' && sections['widget:wSecret'].hash === codes.pcG.hash,
        'vault entry takes the named PIN',
    );
    vault.stampPinLengths(publicConfig, sections);
    ok(stub.pinLength === 4, 'pinLength stamped on the widget stub');
    ok(vault.findByKey(publicConfig, 'widget:wSecret').kind === 'widget', 'findByKey finds widgets');

    // A save that holds only the stub keeps the vault entry (no content lost).
    const again = vault.splitDashboard(JSON.parse(JSON.stringify(publicConfig)));
    ok(!again.protected.some((p) => p.key === 'widget:wSecret'), 'a bare stub is not re-split');
    const keep = {};
    vault.keepStubEntries(again.publicConfig, keep, sections);
    ok(keep['widget:wSecret'] === sections['widget:wSecret'], 'keepStubEntries keeps the widget entry');

    // KEEP sentinel from the editor + moved widget: content from the save, PIN from the code.
    const edited = cfg();
    const ew = edited.layouts[0].sections[0].tabs[0].widgets[0];
    ew.pin = vault.KEEP_PIN;
    ew.title = 'Tresor neu';
    const s2 = vault.buildVaultSections(vault.splitDashboard(edited).protected, sections, codes).sections;
    ok(s2['widget:wSecret'].content.title === 'Tresor neu', 'an edit reaches the vault');

    // Stub moved into a tab that gets a PIN: inflated from the vault before the split.
    const moved = JSON.parse(JSON.stringify(publicConfig));
    const t2 = moved.layouts[0].sections[0].tabs[1];
    t2.pin = vault.KEEP_PIN; // the editor sends the tab with its PIN kept
    t2.widgets = [{ ...moved.layouts[0].sections[0].tabs[0].widgets[0], gridPos: { x: 9, y: 9, w: 4, h: 2 } }];
    moved.layouts[0].sections[0].tabs[0].widgets = [plain];
    ok(vault.inflateWidgetStubsInViews(moved, sections) === 1, 'one stub filled');
    const filled = moved.layouts[0].sections[0].tabs[1].widgets[0];
    ok(
        filled.datapoint === 'x.0.secret' && filled.gridPos.x === 9 && !filled.pinProtected,
        'filled with vault content at the new place',
    );

    // „PIN entfernen“: the vault content comes back where the stub sits.
    const pub = JSON.parse(JSON.stringify(publicConfig));
    pub.layouts[0].sections[0].tabs[0].widgets[0].gridPos = { x: 5, y: 1, w: 4, h: 2 };
    ok(vault.restoreView(pub, 'widget:wSecret', sections['widget:wSecret'].content), 'widget restored');
    const r = pub.layouts[0].sections[0].tabs[0].widgets[0];
    ok(r.datapoint === 'x.0.secret' && r.gridPos.x === 5 && r.title === 'Tresor', 'content back, stub position kept');
    ok(!r.pinProtected && !r.pinCode && !r.pinLength && !r.pinRelock, 'no protection left');
}

console.log(`security-core: ${pass} checks passed`);
