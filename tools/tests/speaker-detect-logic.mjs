// Speakers for „Ausgabe an Datenpunkte“ (src-vis/utils/speakerDetectors.ts, #918):
// Alexa Commands.speak with the device name, Sonos tts, SayIt, any other writable
// media.tts state; order, read-only and duplicates, search.
//
//   node tools/tests/speaker-detect-logic.mjs
//
// No dev server needed.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import assert from 'node:assert';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-speaker-detect-${process.pid}.mjs`);
await build({
    entryPoints: ['src-vis/utils/speakerDetectors.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
});
const S = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

let passed = 0;
const check = (name, fn) => {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
};

const e = (id, extra = {}) => ({ id, name: id.split('.').pop(), rooms: [], funcs: [], ...extra });
const names = {
    'alexa2.0.Echo-Devices.G0922J0624540TWT': 'Wohnzimmer',
    'alexa2.0.Echo-Devices.G090L90971520APK': 'Keller',
    'sonos.0.root.192_168_1_10': 'Küche',
};
const deviceName = (id) => {
    const parts = id.split('.');
    for (let i = parts.length; i >= 2; i--) {
        const c = parts.slice(0, i).join('.');
        if (names[c]) return names[c];
    }
    return null;
};

const entries = [
    e('sayit.0.tts.text', { role: 'media.tts' }),
    e('alexa2.0.Echo-Devices.G0922J0624540TWT.Commands.speak', { role: 'media.tts', rooms: ['Wohnzimmer'] }),
    e('alexa2.0.Echo-Devices.G0922J0624540TWT.Commands.speak-volume', { role: 'level.volume' }),
    e('alexa2.0.Echo-Devices.G0922J0624540TWT.Commands.announcement', { role: 'media.tts' }),
    e('alexa2.0.Echo-Devices.G0922J0624540TWT.Commands.ssml', { role: 'media.tts' }),
    e('alexa2.0.Echo-Devices.G090L90971520APK.Commands.speak', { role: 'media.tts' }),
    e('alexa2.0.Echo-Devices.UNKNOWN1.Commands.speak', { role: 'media.tts' }),
    e('sonos.0.root.192_168_1_10.tts', { role: 'media.tts' }),
    e('sonos.0.root.192_168_1_11.tts', {}),
    e('squeezeboxrpc.0.Players.Bad.cmdPlayTTS', { role: 'media.tts', name: 'TTS Bad' }),
    e('foo.0.readonly', { role: 'media.tts', write: false }),
    e('foo.0.flag', { role: 'media.tts', type: 'boolean' }),
    e('hue.0.light.on', { role: 'switch' }),
];
const list = S.detectSpeakers(entries, deviceName);

check('finds Alexa, Sonos, SayIt and other media.tts', () => {
    assert.deepStrictEqual(
        list.map((s) => s.dp),
        [
            'alexa2.0.Echo-Devices.G090L90971520APK.Commands.speak',
            'alexa2.0.Echo-Devices.UNKNOWN1.Commands.speak',
            'alexa2.0.Echo-Devices.G0922J0624540TWT.Commands.speak',
            'sonos.0.root.192_168_1_11.tts',
            'sonos.0.root.192_168_1_10.tts',
            'sayit.0.tts.text',
            'squeezeboxrpc.0.Players.Bad.cmdPlayTTS',
        ],
    );
});
check('labels: device name, serial or IP as fallback', () => {
    const by = Object.fromEntries(list.map((s) => [s.dp, s]));
    assert.strictEqual(by['alexa2.0.Echo-Devices.G0922J0624540TWT.Commands.speak'].label, 'Wohnzimmer');
    assert.strictEqual(by['alexa2.0.Echo-Devices.G0922J0624540TWT.Commands.speak'].room, 'Wohnzimmer');
    assert.strictEqual(by['alexa2.0.Echo-Devices.UNKNOWN1.Commands.speak'].label, 'UNKNOWN1');
    assert.strictEqual(by['sonos.0.root.192_168_1_10.tts'].label, 'Küche');
    assert.strictEqual(by['sonos.0.root.192_168_1_11.tts'].label, '192.168.1.11');
    assert.strictEqual(by['sayit.0.tts.text'].label, 'sayit.0');
    assert.strictEqual(by['squeezeboxrpc.0.Players.Bad.cmdPlayTTS'].label, 'TTS Bad');
    assert.strictEqual(by['squeezeboxrpc.0.Players.Bad.cmdPlayTTS'].adapter, 'squeezeboxrpc');
});
check('read-only and boolean media.tts are left out', () => {
    assert.ok(!list.some((s) => s.dp.startsWith('foo.')));
});
check('Alexa: only speak, not announcement or ssml', () => {
    assert.ok(!list.some((s) => /Commands\.(announcement|ssml)$/.test(s.dp)));
    assert.strictEqual(list.filter((s) => s.adapter === 'alexa2').length, 3);
});
check('search by name, room, adapter title, datapoint', () => {
    const hit = (q) => list.filter((s) => S.speakerMatches(s, q)).map((s) => s.label);
    assert.deepStrictEqual(hit('keller'), ['Keller']);
    assert.deepStrictEqual(hit('sonos'), ['192.168.1.11', 'Küche']);
    assert.deepStrictEqual(hit('ALEXA').length, 3);
    assert.deepStrictEqual(hit('cmdPlayTTS'), ['TTS Bad']);
    assert.strictEqual(hit('  ').length, list.length);
});
check('adapter titles', () => {
    assert.strictEqual(S.speakerAdapterTitle('alexa2'), 'Alexa');
    assert.strictEqual(S.speakerAdapterTitle('squeezeboxrpc'), 'squeezeboxrpc');
});

console.log(`speaker-detect-logic: ${passed}/${passed} passed`);
