// Energy balance (Diagramm Verteilung): signPart splits a signed power reading into one direction —
// grid import/export or battery discharge/charge from a single datapoint.
//
//   node tools/tests/energy-sign-part.mjs
//
// No dev server needed - the value helpers of useEnergyBalanceValues are bundled with esbuild.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-energy-sign-part-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export { liveValue, aggregateEntry } from './src-vis/hooks/useEnergyBalanceValues.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
    // The hook module pulls in the socket client, which reads Vite's env at import time.
    define: { 'import.meta.env': '{"DEV":false,"PROD":true}' },
});
// The socket client resolves its URL from the page when the module loads; a bare stub is enough,
// nothing connects in this test.
globalThis.window ??= { location: { origin: 'http://localhost', protocol: 'http:', host: 'localhost', search: '' } };
const { liveValue, aggregateEntry } = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

let failed = 0;
function check(name, actual, expected) {
    const ok = Object.is(actual, expected) || actual === expected;
    if (!ok) {
        failed++;
    }
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${actual}${ok ? '' : ` (erwartet ${expected})`}`);
}

const e = (signPart, extra = {}) => ({ id: 'x', datapointId: 'a.b', signPart, ...extra });

check('ohne signPart bleibt das Vorzeichen', liveValue(e(undefined), -359), -359);
check('positive: Bezug bleibt', liveValue(e('positive'), 359), 359);
check('positive: Einspeisung wird 0', liveValue(e('positive'), -359), 0);
check('negative: Einspeisung wird positiv', liveValue(e('negative'), -359), 359);
check('negative: Bezug wird 0', liveValue(e('negative'), 359), 0);
check('nach valueFactor (kW)', liveValue(e('negative', { valueFactor: 0.001 }), -2000), 2);
check(
    'average über Lesungen je Lesung geteilt',
    aggregateEntry(
        e('positive'),
        [
            [1, 100],
            [2, -300],
            [3, 200],
        ],
        'average',
        0,
    ),
    100,
);
check(
    'Zähler (consumption) ignorieren signPart',
    aggregateEntry(
        e('positive'),
        [
            [1, 10],
            [2, 15],
        ],
        'consumption',
        0,
    ),
    5,
);
check('kein Zahlenwert → null', liveValue(e('positive'), 'x'), null);

if (failed) {
    console.error(`${failed} Prüfung(en) fehlgeschlagen`);
    process.exit(1);
}
console.log('energy-sign-part: alle Prüfungen bestanden');
