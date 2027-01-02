// Media player shuffle / repeat buttons (#782) — the pure part.
//
//   node tools/tests/media-mode-logic.mjs
//
// No dev server needed: utils/mediaMode is pure and bundled with esbuild. Checks
// that a click steps the mode the way the adapter encodes it (button, boolean
// switch, enum) and that the button shows the mode as on/off.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-media-mode-${process.pid}.mjs`);
await build({
    stdin: {
        contents:
            "export * from './src-vis/utils/mediaMode.ts'; export * from './src-vis/utils/mediaTime.ts'; export * from './src-vis/utils/mediaButtons.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const { modeView, nextModeValue, combinedModeView, nextCombinedValue, mediaTime, formatMediaTime, mediaButtonSizes } =
    await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: !!ok, detail });
const eq = (name, got, want) =>
    check(name, Object.is(got, want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

// Sonos / Alexa: boolean switch
const bool = { type: 'boolean', role: 'media.mode.shuffle' };
eq('boolean on → off', nextModeValue(true, bool), false);
eq('boolean off → on', nextModeValue(false, bool), true);
eq('boolean without value → on', nextModeValue(null, bool), true);
check('boolean on shows active', modeView(true, bool).active);
check('boolean off not active', !modeView(false, bool).active);
eq('bare boolean value toggles without object', nextModeValue(true, null), false);

// Yamaha toggle button
const btn = { type: 'boolean', role: 'button' };
eq('button always writes true', nextModeValue(true, btn), true);
check('button never shows active', !modeView(true, btn).active);

// Sonos repeat: numeric enum
const sonosRepeat = { type: 'number', role: 'media.mode.repeat', states: { 0: 'none', 1: 'all', 2: 'one' } };
eq('enum 0 → 1', nextModeValue(0, sonosRepeat), 1);
eq('enum 1 → 2', nextModeValue(1, sonosRepeat), 2);
eq('enum 2 → 0 (wraps)', nextModeValue(2, sonosRepeat), 0);
check('enum none not active', !modeView(0, sonosRepeat).active);
check('enum all active, not one', modeView(1, sonosRepeat).active && !modeView(1, sonosRepeat).one);
check('enum one active + one', modeView(2, sonosRepeat).active && modeView(2, sonosRepeat).one);

// Spotify repeat: string enum
const spRepeat = { type: 'string', states: { off: 'off', context: 'context', track: 'track' } };
eq('string enum off → context', nextModeValue('off', spRepeat), 'context');
eq('string enum track → off', nextModeValue('track', spRepeat), 'off');
check('string enum track shows one', modeView('track', spRepeat).one);

// on/off strings without states, numbers without states
eq('"on" → "off"', nextModeValue('on', null), 'off');
eq('"off" → "on"', nextModeValue('off', null), 'on');
eq('number 1 → 0', nextModeValue(1, null), 0);
check('"off" not active', !modeView('off', null).active);
check('nothing known → trigger true', nextModeValue(undefined, null) === true);

// WiiM / Arylic: one enum for shuffle and repeat (#1094)
const loop = {
    type: 'number',
    role: 'level',
    states: {
        0: 'Repeat all',
        1: 'Repeat once',
        2: 'Shuffle + Repeat',
        3: 'Shuffle',
        4: 'No repeat',
        5: 'Shuffle + Repeat once',
    },
};
const json = (name, got, want) => eq(name, JSON.stringify(got), JSON.stringify(want));
json(
    'combined: 4 is all off',
    [4, 'shuffle', 'repeat'].slice(1).map((k) => combinedModeView(4, loop, k).active),
    [false, false],
);
json(
    'combined: 5 is shuffle + one',
    [combinedModeView(5, loop, 'shuffle').active, combinedModeView(5, loop, 'repeat')],
    [true, { active: true, one: true }],
);
json('combined: 0 is repeat all', combinedModeView(0, loop, 'repeat'), { active: true, one: false });
json(
    'combined: shuffle keeps repeat',
    [0, 1, 2, 3, 4, 5].map((v) => nextCombinedValue(v, loop, 'shuffle')),
    [2, 5, 0, 4, 3, 1],
);
json(
    'combined: repeat keeps shuffle',
    [0, 1, 2, 3, 4, 5].map((v) => nextCombinedValue(v, loop, 'repeat')),
    [1, 4, 5, 2, 0, 3],
);
eq('combined: no value yet counts as off', nextCombinedValue(null, loop, 'shuffle'), 3);
eq('a plain repeat enum is not combined', combinedModeView(1, sonosRepeat, 'repeat'), null);
eq(
    'a shuffle on/off enum is not combined',
    nextCombinedValue(0, { states: { 0: 'Shuffle off', 1: 'Shuffle on' } }, 'shuffle'),
    null,
);

// Times from numbers (#1094)
json(
    'wiim: "ms" that are seconds',
    mediaTime({ progress: 300.105, length: 358.213, progressUnit: 's', lengthUnit: 'ms' }),
    { progress: 300.105, length: 358.213 },
);
json('real milliseconds', mediaTime({ progress: 61000, length: 222000, progressUnit: 'ms', lengthUnit: 'ms' }), {
    progress: 61,
    length: 222,
});
json('milliseconds without a unit', mediaTime({ progress: 5000, length: 222000 }), { progress: 5, length: 222 });
json('seconds without a unit', mediaTime({ progress: 5, length: 222 }), { progress: 5, length: 222 });
json('mixed units', mediaTime({ progress: 61, length: 222000, progressUnit: 's', lengthUnit: 'ms' }), {
    progress: 61,
    length: 222,
});
json('a percentage is not a time', mediaTime({ progress: 42 }), {});
json('a declared percentage is not a time either', mediaTime({ progress: 42, length: 222, progressUnit: '%' }), {
    length: 222,
});
json('live stream: position only', mediaTime({ progress: 90, length: 0, progressUnit: 's' }), { progress: 90 });
eq('format mm:ss', formatMediaTime(222.9), '03:42');
eq('format h:mm:ss', formatMediaTime(3725), '1:02:05');

// Button sizes (#1094)
json('nothing set keeps the built-in sizes', mediaButtonSizes({}), {});
json('Play follows the other buttons', mediaButtonSizes({ buttonSize: 44 }), { button: 44, play: 54 });
json('both set', mediaButtonSizes({ buttonSize: 40, playButtonSize: 60 }), { button: 40, play: 60 });
json('only Play set', mediaButtonSizes({ playButtonSize: 60 }), { play: 60 });
json('a half-typed number is clamped', mediaButtonSizes({ buttonSize: 4 }), { button: 16, play: 26 });

const failed = results.filter((r) => !r.ok);
for (const r of failed) {
    console.log(`  FAIL ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
}
console.log(`media-mode: ${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
