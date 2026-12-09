// "Format" button of the custom CSS / JS tabs (issue #1084): Prettier output,
// syntax errors with the right line, and the JS tab's `@import` header lines,
// which are not JavaScript and must survive formatting unchanged.
//
//   node tools/tests/code-format-logic.mjs
//
// No dev server needed - utils/formatCode.ts is bundled with esbuild.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-code-format-logic-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export * from './src-vis/utils/formatCode.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const { formatCode } = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const eq = (name, got, want) =>
    results.push({
        name,
        ok: JSON.stringify(got) === JSON.stringify(want),
        detail: `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    });

// ── 1. CSS ──
const css = await formatCode('.a{color:red;background:blue}@media(max-width:600px){.b{top:1px}}', 'css');
eq('css: rules and nested @media indented', css, {
    ok: true,
    code: '.a {\n  color: red;\n  background: blue;\n}\n@media (max-width: 600px) {\n  .b {\n    top: 1px;\n  }\n}\n',
});
const cssImport = await formatCode("@import url('https://x.test/f.css');\n:root{--r:4px}", 'css');
eq('css: @import kept', cssImport.ok && cssImport.code.startsWith("@import url('https://x.test/f.css');"), true);
const cssBroken = await formatCode('.a { color: red; }\n\n.b {\n  top: 1px;\n', 'css');
eq('css: syntax error reported', cssBroken.ok, false);
eq('css: error has a line', typeof cssBroken.line, 'number');
eq('css: message without "(l:c)" suffix', /\(\d+:\d+\)$/.test(cssBroken.error ?? ''), false);

// ── 2. JS ──
const js = await formatCode('function a(x){return x+1}', 'js');
eq('js: function formatted', js, { ok: true, code: 'function a(x) {\n  return x + 1;\n}\n' });

const withImports = await formatCode(
    "// helpers\n@import url('https://cdn.test/a.js');\n\n\n  @import 'https://cdn.test/b.js'\nfunction a(){}",
    'js',
);
eq('js: @import header kept, code formatted', withImports, {
    ok: true,
    code: "// helpers\n@import url('https://cdn.test/a.js');\n\n@import 'https://cdn.test/b.js'\n\nfunction a() {}\n",
});
const onlyImports = await formatCode("@import url('https://cdn.test/a.js');\n", 'js');
eq('js: only imports', onlyImports, { ok: true, code: "@import url('https://cdn.test/a.js');\n" });

const jsBroken = await formatCode("@import url('https://cdn.test/a.js');\n\nconst = 1;\n", 'js');
eq('js: syntax error reported', jsBroken.ok, false);
eq('js: error line counts the @import header', jsBroken.line, 3);

const failed = results.filter((x) => !x.ok);
for (const x of results) {
    console.log(`${x.ok ? '  ✓' : '  ✗'} ${x.name}${x.ok ? '' : ` — ${x.detail}`}`);
}
console.log(`\ncode-format-logic: ${results.length - failed.length}/${results.length} passed\n`);
process.exit(failed.length ? 1 : 0);
