// Verifies the setpoint draft of the thermostat and climate +/- buttons.
//
//   node tools/tests/setpoint-draft-logic.mjs
//
// Quick taps count on from a local draft; the draft stays shown until the device reports it.
// No dev server needed — the module is pure and is bundled with esbuild.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import assert from 'node:assert/strict';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-setpoint-draft-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export * from './src-vis/utils/setpointDraft.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const m = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

// Shown value: the draft wins over the (still old) reported setpoint.
assert.equal(m.shownSetpoint(null, 20), 20);
assert.equal(m.shownSetpoint(21.5, 20), 21.5);
assert.equal(m.shownSetpoint(null, null), null);

// Three taps from 20 count 20.5 → 21 → 21.5, not 20.5 three times.
let shown = m.shownSetpoint(null, 20);
let draft = null;
for (let i = 0; i < 3; i++) {
    draft = shown + 0.5;
    shown = m.shownSetpoint(draft, 20);
}
assert.equal(shown, 21.5);

// Not confirmed before the write, nor by an echo of the old value.
assert.equal(m.draftConfirmed(21.5, 21.5, false), false);
assert.equal(m.draftConfirmed(21.5, 20, true), false);
assert.equal(m.draftConfirmed(21.5, null, true), false);
// Confirmed once the device reports the written value.
assert.equal(m.draftConfirmed(21.5, 21.5, true), true);
assert.equal(m.draftConfirmed(null, 21.5, true), false);

assert.ok(m.SETPOINT_SEND_DELAY_MS >= 300 && m.SETPOINT_SEND_DELAY_MS <= 1500);
assert.ok(m.SETPOINT_HOLD_MS > m.SETPOINT_SEND_DELAY_MS);

console.log('setpoint-draft-logic: ok');
