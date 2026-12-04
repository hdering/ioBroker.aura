'use strict';

/**
 * Announcement rules (issue #834, phase 4): lib/announcements.js on top of the
 * shared rule logic (src-vis/utils/announcements.ts via lib/shared/auraShared.js).
 *
 *   - speaks on the edge only, never on load or when a rule is saved
 *   - mode update speaks on every new trigger value (debounced)
 *   - `changed` re-fires on every change
 *   - time window (also across midnight), weekdays, cooldown, once per day
 *   - {{value}}, {{name}}, [[id]] in the text; target, volume in the payload
 *   - subscriptions follow the rules
 *   - #918: a dashboard edits only its own rules; the admin's save merges
 *   - #1049: the text also goes to output datapoints, optionally `volume;text`
 */

const assert = require('assert');
const { createAnnouncements } = require('../lib/announcements');
const shared = require('../lib/shared/auraShared');

function setup(states, opts = {}) {
    const said = [];
    const written = [];
    const subs = new Set();
    let saved = null;
    let clock = opts.at ?? new Date(2026, 9, 28, 12, 0, 0).getTime();
    const adapter = {
        log: { info() {}, warn() {}, error() {}, debug() {} },
        getForeignStateAsync: async (id) => (id in states ? { val: states[id] } : null),
        setForeignStateAsync: async (id, st) => {
            if (id === 'bad.0.tts') {
                throw new Error('no such state');
            }
            written.push([id, st.val, st.ack]);
        },
    };
    const engine = createAnnouncements(adapter, {
        announce: (p) => said.push(p),
        subscribe: async (id) => subs.add(id),
        unsubscribe: async (id) => subs.delete(id),
        lastFired: opts.lastFired,
        saveLastFired: (log) => {
            saved = log;
        },
        now: () => clock,
        speechBase: opts.speechBase,
        lang: opts.lang,
    });
    return {
        engine,
        said,
        written,
        subs,
        saved: () => saved,
        tick: (ms) => {
            clock += ms;
        },
        setClock: (t) => {
            clock = t;
        },
    };
}

const rule = (over = {}) => ({
    id: 'r1',
    name: 'Klingel',
    enabled: true,
    clause: { datapoint: 'hm.0.bell', operator: 'true', value: '' },
    text: 'Es hat geklingelt',
    ...over,
});

const cfg = (...rules) => JSON.stringify({ rules });

// Feed a value and wait until the engine processed it.
async function feed(env, id, val, rules) {
    env.engine.onStateChange(id, { val });
    // load() chains on the same queue, so awaiting it awaits the value as well.
    await env.engine.load(rules);
}

(async () => {
    // ── shared logic ─────────────────────────────────────────────────────────
    {
        const parsed = shared.parseAnnouncementConfig(
            cfg(rule({ timeFrom: '6:00', timeTo: '9:00', days: [1, 2, 9], volume: 140 }), { id: '' }, rule()),
        );
        assert.strictEqual(parsed.rules.length, 1, 'id-less and duplicate rules are dropped');
        assert.strictEqual(parsed.rules[0].timeFrom, '06:00');
        assert.deepStrictEqual(parsed.rules[0].days, [1, 2]);
        assert.strictEqual(parsed.rules[0].volume, 100);
        assert.deepStrictEqual(shared.parseAnnouncementConfig('{broken').rules, []);

        const r = shared.parseAnnouncementConfig(cfg(rule({ timeFrom: '22:00', timeTo: '06:00' }))).rules[0];
        assert.ok(shared.announcementInWindow(r, new Date(2026, 9, 28, 23, 30)));
        assert.ok(shared.announcementInWindow(r, new Date(2026, 9, 28, 6, 0, 59)));
        assert.ok(!shared.announcementInWindow(r, new Date(2026, 9, 28, 12, 0)));

        const day = shared.parseAnnouncementConfig(cfg(rule({ oncePerDay: true }))).rules[0];
        const t0 = new Date(2026, 9, 28, 8, 0).getTime();
        assert.ok(!shared.announcementLockAllows(day, t0, new Date(2026, 9, 28, 23, 59).getTime()));
        assert.ok(shared.announcementLockAllows(day, t0, new Date(2026, 9, 29, 0, 1).getTime()));
        const cool = shared.parseAnnouncementConfig(cfg(rule({ cooldownMin: 10 }))).rules[0];
        assert.ok(!shared.announcementLockAllows(cool, t0, t0 + 9 * 60_000));
        assert.ok(shared.announcementLockAllows(cool, t0, t0 + 10 * 60_000));

        const text = shared.parseAnnouncementConfig(
            cfg(
                rule({
                    clause: { datapoint: 'hm.0.dev.TEMP', operator: '>', value: '25' },
                    text: '{{name}} ist {{value}} Grad, draußen [[weather.0.temp]] Grad, [[gibt.es.nicht]]',
                }),
            ),
        ).rules[0];
        const tpl = shared.announcementTextTemplate(text);
        assert.deepStrictEqual(shared.announcementTextDps(tpl), ['hm.0.dev.TEMP', 'weather.0.temp', 'gibt.es.nicht']);
        assert.strictEqual(
            shared.renderAnnouncementText(
                tpl,
                new Map([
                    ['hm.0.dev.TEMP', 26.5],
                    ['weather.0.temp', 12],
                ]),
            ),
            'TEMP ist 26.5 Grad, draußen 12 Grad,',
        );
        assert.deepStrictEqual(shared.announcementPayload({ ...text, clientIds: ['a'], volume: 40 }, 'x'), {
            text: 'x',
            volume: 40,
            target: { clients: ['a'] },
        });
    }

    // ── edge: nothing on load, speaks on the rising edge only ────────────────
    {
        const states = { 'hm.0.bell': true };
        const env = setup(states);
        const rules = cfg(rule());
        await env.engine.load(rules);
        assert.deepStrictEqual([...env.subs], ['hm.0.bell']);
        assert.strictEqual(env.said.length, 0, 'a value present at load is the baseline');
        await feed(env, 'hm.0.bell', true, rules);
        assert.strictEqual(env.said.length, 0, 'still true = no edge');
        await feed(env, 'hm.0.bell', false, rules);
        await feed(env, 'hm.0.bell', true, rules);
        assert.strictEqual(env.said.length, 1);
        assert.deepStrictEqual(env.said[0], { text: 'Es hat geklingelt' });
        assert.ok(env.saved().r1, 'the firing is persisted for the lock');

        // Unknown ids are not the engine's.
        assert.strictEqual(env.engine.onStateChange('other.0.x', { val: 1 }), false);

        // A changed rule takes a new baseline instead of speaking.
        const changed = cfg(rule({ text: 'Klingel!' }));
        await env.engine.load(changed);
        assert.strictEqual(env.said.length, 1);

        // Removing the rule drops the subscription.
        await env.engine.load(cfg());
        assert.deepStrictEqual([...env.subs], []);
    }

    // ── #1049: output datapoints (Sonos, SayIt …) ────────────────────────────
    {
        const parsed = shared.parseAnnouncementConfig(
            cfg(
                rule({
                    outputs: [{ dp: ' sonos.0.tts ' }, { dp: '' }, { dp: 'sayit.0.tts.text', volume: 140 }],
                    noDevices: true,
                }),
            ),
        ).rules[0];
        assert.deepStrictEqual(parsed.outputs, [{ dp: 'sonos.0.tts' }, { dp: 'sayit.0.tts.text', volume: 100 }]);
        assert.strictEqual(parsed.noDevices, true);
        assert.strictEqual(
            shared.parseAnnouncementConfig(cfg(rule({ noDevices: true }))).rules[0].noDevices,
            undefined,
            'noDevices without outputs would silence the rule',
        );

        const states = { 'hm.0.bell': false };
        const env = setup(states);
        const outputs = [{ dp: 'sonos.0.tts', volume: 80 }, { dp: 'bad.0.tts' }, { dp: 'sayit.0.tts.text' }];
        let rules = cfg(rule({ outputs }));
        await env.engine.load(rules);
        await feed(env, 'hm.0.bell', true, rules);
        assert.strictEqual(env.said.length, 1, 'devices and datapoints together');
        assert.deepStrictEqual(
            env.written,
            [
                ['sonos.0.tts', '80;Es hat geklingelt', false],
                ['sayit.0.tts.text', 'Es hat geklingelt', false],
            ],
            'a failing output does not stop the others',
        );

        rules = cfg(rule({ id: 'r2', outputs, noDevices: true }));
        await env.engine.load(rules);
        await feed(env, 'hm.0.bell', false, rules);
        await feed(env, 'hm.0.bell', true, rules);
        assert.strictEqual(env.said.length, 1, 'noDevices: nothing on speech.say');
        assert.strictEqual(env.written.length, 4);
    }

    // ── #1068: Sonos tts plays files — the text goes there as online-voice URLs ─
    {
        const sonos = 'sonos.0.root.192_168_1_10.tts';
        assert.strictEqual(shared.announcementOutputPlaysFiles(sonos), true);
        assert.strictEqual(shared.announcementOutputPlaysFiles('sayit.0.tts.text'), false);
        assert.strictEqual(shared.announcementOutputHost(sonos), '192.168.1.10');

        const asked = [];
        const states = { 'hm.0.bell': false };
        const env = setup(states, {
            speechBase: async (ip) => {
                asked.push(ip);
                return { base: 'http://192.168.1.5:8095' };
            },
            lang: async () => 'de',
        });
        let rules = cfg(rule({ outputs: [{ dp: sonos, volume: 30 }, { dp: 'sayit.0.tts.text' }], noDevices: true }));
        await env.engine.load(rules);
        await feed(env, 'hm.0.bell', true, rules);
        assert.deepStrictEqual(asked, ['192.168.1.10'], 'the speaker address picks the interface');
        assert.deepStrictEqual(env.written, [
            [sonos, '30;http://192.168.1.5:8095/speech/tts.mp3?lang=de&text=Es%20hat%20geklingelt', false],
            ['sayit.0.tts.text', 'Es hat geklingelt', false],
        ]);

        // a long text: one URL per piece, the speaker queues them
        const long = `${'Das ist ein langer Satz mit vielen Wörtern. '.repeat(8)}Ende.`;
        const vals = shared.announcementFileValues({ dp: sonos }, long, 'http://h:1/aura/', 'en');
        assert.ok(vals.length > 1, 'split');
        assert.ok(vals.every((v) => v.startsWith('http://h:1/aura/speech/tts.mp3?lang=en&text=')));
        assert.ok(
            vals.every((v) => decodeURIComponent(v.split('text=')[1]).length <= 200),
            'each piece fits the online voice',
        );
        // a URL passes as it is, a file Sonos cannot fetch does not
        assert.deepStrictEqual(shared.announcementFileValues({ dp: sonos, volume: 50 }, 'http://x/gong.mp3', null), [
            '50;http://x/gong.mp3',
        ]);
        assert.strictEqual(shared.announcementFileValues({ dp: sonos }, '/sayit.0/tts.mp3', 'http://h:1'), null);
        assert.strictEqual(shared.announcementFileValues({ dp: sonos }, 'Hallo', null), null);

        // no way in: nothing is written, the text is never sent as a file name
        const env2 = setup({ 'hm.0.bell': false }, { speechBase: async () => ({ reason: 'no port' }) });
        rules = cfg(rule({ outputs: [{ dp: sonos }], noDevices: true }));
        await env2.engine.load(rules);
        await feed(env2, 'hm.0.bell', true, rules);
        assert.deepStrictEqual(env2.written, []);
    }

    // ── #1068: the address the speaker reaches Aura at ───────────────────────
    {
        const { speechBaseFor } = require('../lib/speechBase');
        const interfaces = {
            lo: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }],
            eth0: [{ family: 'IPv4', address: '10.0.0.2', netmask: '255.255.255.0', internal: false }],
            eth1: [{ family: 'IPv4', address: '192.168.1.5', netmask: '255.255.255.0', internal: false }],
        };
        const own = { port: 8095 };
        const web = { id: 'web.0', port: 8082 };
        assert.deepStrictEqual(speechBaseFor({ speakerIp: '192.168.1.10', own, interfaces }), {
            base: 'http://192.168.1.5:8095',
        });
        assert.deepStrictEqual(speechBaseFor({ speakerIp: null, own, interfaces }), { base: 'http://10.0.0.2:8095' });
        assert.deepStrictEqual(
            speechBaseFor({ speakerIp: '192.168.1.10', own: { port: 8095, bind: '10.0.0.2' }, interfaces }),
            {
                base: 'http://10.0.0.2:8095',
            },
        );
        assert.deepStrictEqual(speechBaseFor({ speakerIp: '192.168.1.10', own: null, web, interfaces }), {
            base: 'http://192.168.1.5:8082/aura',
        });
        assert.deepStrictEqual(
            speechBaseFor({ speakerIp: '192.168.1.10', own: { port: 8095, bind: '127.0.0.1' }, web, interfaces }),
            { base: 'http://192.168.1.5:8082/aura' },
            'own port on loopback: through the web instance',
        );
        assert.match(
            speechBaseFor({ own: null, web: { ...web, auth: true }, interfaces }).reason,
            /web.0 asks for a login/,
        );
        assert.match(speechBaseFor({ own: { port: 1, https: true }, web: null, interfaces }).reason, /HTTPS/);
        assert.match(speechBaseFor({ own, onlineTts: false, interfaces }).reason, /online voice/);
    }

    // ── mode update: every press, debounced ───────────────────────────────────
    {
        const env = setup({ 'hm.0.bell': true });
        const rules = cfg(rule({ mode: 'update' }));
        await env.engine.load(rules);
        await feed(env, 'hm.0.bell', true, rules);
        await feed(env, 'hm.0.bell', true, rules);
        assert.strictEqual(env.said.length, 1, 'the ack confirmation of the same press is swallowed');
        env.tick(3000);
        await feed(env, 'hm.0.bell', true, rules);
        assert.strictEqual(env.said.length, 2);
    }

    // ── changed: every change is a new edge ──────────────────────────────────
    {
        const env = setup({ 'x.0.mode': 'a' });
        const rules = cfg(
            rule({ clause: { datapoint: 'x.0.mode', operator: 'changed', value: '' }, text: '{{value}}' }),
        );
        await env.engine.load(rules);
        await feed(env, 'x.0.mode', 'b', rules);
        await feed(env, 'x.0.mode', 'c', rules);
        assert.deepStrictEqual(
            env.said.map((p) => p.text),
            ['b', 'c'],
        );
    }

    // ── window and once per day ──────────────────────────────────────────────
    {
        const env = setup({ 'hm.0.motion': false }, { at: new Date(2026, 9, 28, 5, 30).getTime() });
        const rules = cfg(
            rule({
                clause: { datapoint: 'hm.0.motion', operator: 'true', value: '' },
                text: 'Guten Morgen',
                timeFrom: '06:00',
                timeTo: '09:00',
                oncePerDay: true,
                clientIds: ['kitchen'],
            }),
        );
        await env.engine.load(rules);
        const pulse = async () => {
            await feed(env, 'hm.0.motion', true, rules);
            await feed(env, 'hm.0.motion', false, rules);
        };
        await pulse();
        assert.strictEqual(env.said.length, 0, 'before the window');
        env.setClock(new Date(2026, 9, 28, 7, 0).getTime());
        await pulse();
        await pulse();
        assert.strictEqual(env.said.length, 1, 'once per day');
        assert.deepStrictEqual(env.said[0].target, { clients: ['kitchen'] });
        env.setClock(new Date(2026, 9, 29, 7, 0).getTime());
        await pulse();
        assert.strictEqual(env.said.length, 2, 'next day again');
    }

    // ── the lock survives a restart through lastFired ────────────────────────
    {
        const at = new Date(2026, 9, 28, 7, 0).getTime();
        const env = setup({ 'hm.0.bell': false }, { at: at + 60_000, lastFired: { r1: at } });
        const rules = cfg(rule({ oncePerDay: true }));
        await env.engine.load(rules);
        await feed(env, 'hm.0.bell', true, rules);
        assert.strictEqual(env.said.length, 0);
    }

    // ── test button: speaks regardless of condition and lock ─────────────────
    {
        const env = setup({ 'hm.0.dev.TEMP': 21 });
        const text = await env.engine.test(
            rule({
                clause: { datapoint: 'hm.0.dev.TEMP', operator: '>', value: '50' },
                text: 'Es sind {{value}} Grad',
            }),
        );
        assert.strictEqual(text, 'Es sind 21 Grad');
        assert.strictEqual(env.said.length, 1);
        assert.strictEqual(env.saved(), null, 'a test does not count for the lock');
    }

    // ── #918: edits from a dashboard ─────────────────────────────────────────
    {
        const apply = shared.applyAnnouncementClientEdit;
        const admin = rule({ id: 'a1' });
        let conf = { rules: [admin] };

        let res = apply(conf, 'kueche', { op: 'upsert', rule: rule({ id: 'k1', name: 'Pizza', clientIds: [] }) });
        assert.strictEqual(res.error, undefined);
        assert.strictEqual(res.rule.owner, 'kueche');
        assert.deepStrictEqual(res.rule.clientIds, ['kueche'], 'no devices = only the own one, never all');
        conf = res.config;
        assert.deepStrictEqual(
            conf.rules.map((r) => r.id),
            ['a1', 'k1'],
        );

        res = apply(conf, 'kueche', { op: 'upsert', rule: rule({ id: 'k1', owner: 'flur', text: 'neu' }) });
        assert.strictEqual(res.rule.owner, 'kueche', 'the owner is not up to the client');
        assert.strictEqual(res.rule.text, 'neu');
        conf = res.config;

        // #1049: outputs are the admin's — a dashboard cannot add them, but keeps them.
        res = apply(conf, 'kueche', {
            op: 'upsert',
            rule: rule({ id: 'k1', text: 'neu', outputs: [{ dp: 'javascript.0.x' }], noDevices: true }),
        });
        assert.strictEqual(res.rule.outputs, undefined, 'a dashboard cannot write foreign datapoints');
        assert.strictEqual(res.rule.noDevices, undefined);
        const withOut = {
            rules: res.config.rules.map((r) => (r.id === 'k1' ? { ...r, outputs: [{ dp: 'sonos.0.tts' }] } : r)),
        };
        res = apply(withOut, 'kueche', { op: 'upsert', rule: rule({ id: 'k1', text: 'neu' }) });
        assert.deepStrictEqual(res.rule.outputs, [{ dp: 'sonos.0.tts' }], 'what the admin set stays');
        conf = {
            rules: res.config.rules.map((r) => {
                const { outputs, ...rest } = r;
                return rest;
            }),
        };

        assert.strictEqual(apply(conf, 'flur', { op: 'upsert', rule: rule({ id: 'k1' }) }).error, 'forbidden');
        assert.strictEqual(apply(conf, 'flur', { op: 'delete', id: 'k1' }).error, 'forbidden');
        assert.strictEqual(
            apply(conf, 'kueche', { op: 'upsert', rule: rule({ id: 'a1' }) }).error,
            'forbidden',
            'admin rule',
        );
        assert.strictEqual(apply(conf, 'kueche', { op: 'toggle', id: 'a1', enabled: false }).error, 'forbidden');
        assert.strictEqual(apply(conf, 'kueche', { op: 'delete', id: 'nope' }).error, 'notFound');
        assert.strictEqual(apply(conf, '', { op: 'delete', id: 'k1' }).error, 'invalid');
        assert.strictEqual(apply(conf, 'kueche', { op: 'upsert', rule: { name: 'no id' } }).error, 'invalid');

        res = apply(conf, 'kueche', { op: 'toggle', id: 'k1', enabled: false });
        assert.strictEqual(res.rule.enabled, false);
        res = apply(res.config, 'kueche', { op: 'delete', id: 'k1' });
        assert.deepStrictEqual(
            res.config.rules.map((r) => r.id),
            ['a1'],
        );

        let many = { rules: [] };
        for (let i = 0; i < 50; i++) {
            many = apply(many, 'kueche', { op: 'upsert', rule: rule({ id: `k${i}` }) }).config;
        }
        assert.strictEqual(apply(many, 'kueche', { op: 'upsert', rule: rule({ id: 'k50' }) }).error, 'limit');
        assert.strictEqual(apply(many, 'flur', { op: 'upsert', rule: rule({ id: 'f1' }) }).error, undefined);
    }

    // ── #918: the admin's save merges with what dashboards changed meanwhile ─
    {
        const { mergeAnnouncementConfig: merge, parseAnnouncementConfig: parse } = shared;
        {
            const a = rule({ id: 'a', text: 'A' });
            const b = rule({ id: 'b', text: 'B' });
            const k = rule({ id: 'k', text: 'K', owner: 'kueche' });
            const base = parse({ rules: [a, b] });
            // admin edited a, deleted b; a dashboard added k meanwhile
            const mine = parse({ rules: [{ ...a, text: 'A2' }] });
            const theirs = parse({ rules: [a, b, k] });
            assert.deepStrictEqual(
                merge(base, mine, theirs).rules.map((r) => [r.id, r.text]),
                [
                    ['a', 'A2'],
                    ['k', 'K'],
                ],
            );
        }
    }

    console.log('announcements: all tests passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
