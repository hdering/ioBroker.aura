// Verifies when the light widget draws its big on/off button (#1108).
//
// The option "switch size (max.)" (powerButtonSize) only sizes the big button. With any
// other view (brightness, colour, temperature) the fixed layouts show on/off as a toggle
// in the tab pill instead, so the editor greys the slider out - it asks the same helper
// the widget builds its tabs with.
//
//   node tools/tests/light-power-button.mjs
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `light-power-button-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export * from './src-vis/utils/lightTabs.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const { lightTabsForLayout, lightShowsPowerButton, POWER_BUTTON_MAX_PX } = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

let failed = 0;
const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) {
        failed++;
    }
    console.log(
        `${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` - got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`,
    );
};

const none = { switchDp: '', brightnessDp: '', colorMode: 'none', temperatureDp: '', effectDp: '' };
const sw = { ...none, switchDp: 'a.ON' };
// The widget from issue #1108: switch, dimmer, colour temperature and RGB.
const full = { ...sw, brightnessDp: 'a.DIMMER', temperatureDp: 'a.TEMPERATURE', colorMode: 'rgb' };

check('issue widget: tabs', lightTabsForLayout('light-all', full), ['power', 'brightness', 'color', 'temperature']);
check('issue widget: no big button in light-all', lightShowsPowerButton('light-all', full), false);
check('issue widget: big button in custom', lightShowsPowerButton('custom', full), true);
check('switch only: big button', lightShowsPowerButton('light-all', sw), true);
check(
    'switch + dimmer in light-color: big button',
    lightShowsPowerButton('light-color', { ...sw, brightnessDp: 'a.DIMMER' }),
    true,
);
check(
    'switch + dimmer in light-brightness: pill',
    lightShowsPowerButton('light-brightness', { ...sw, brightnessDp: 'a.DIMMER' }),
    false,
);
check('switch + effects in light-all: pill', lightShowsPowerButton('light-all', { ...sw, effectDp: 'a.FX' }), false);
check('no switch: never', lightShowsPowerButton('custom', none), false);
check('editor and widget share the 480 px limit', POWER_BUTTON_MAX_PX, 480);

if (failed) {
    console.error(`${failed} check(s) failed`);
    process.exit(1);
}
console.log('all light power-button checks passed');
