// "Format" button of the custom CSS / JS tabs (issue #1084) and the HTML widget (#1103): Prettier output,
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

// ── 3. HTML (HTML widget, #1103) ──
const html = await formatCode('<div><b>Hi</b><script>aura.toggle("x")</script></div>', 'html');
eq('html: markup and embedded script formatted', html, {
    ok: true,
    code: "<div>\n  <b>Hi</b>\n  <script>\n    aura.toggle('x');\n  </script>\n</div>\n",
});
// A long paragraph must not be wrapped inside a placeholder that contains spaces.
const longText =
    '<p>Der aktuelle Netzbezug liegt heute Abend bei ziemlich genau {a:0_userdata.0.N1;b:0_userdata.0.N2;a + b} Watt laut Zähler.</p>';
const tok = await formatCode(longText, 'html');
eq('html: formatted', tok.ok, true);
eq('html: token kept on one line', tok.ok && tok.code.includes('{a:0_userdata.0.N1;b:0_userdata.0.N2;a + b}'), true);
const exprTok = await formatCode(
    "<div style=\"color:{{ 0_userdata.0.Netz < 0 ? '#0f0' : '#f00' }};width:{dp}px\">{dp}#battery.soc</div>",
    'html',
);
eq(
    'html: {{ }} and {dp} tokens survive in attribute and text',
    exprTok.ok &&
        exprTok.code.includes("{{ 0_userdata.0.Netz < 0 ? '#0f0' : '#f00' }}") &&
        exprTok.code.includes('{dp}px') &&
        exprTok.code.includes('{dp}#battery.soc'),
    true,
);
const styleTok = await formatCode('<style>.a{color:{dp}}</style><i>x</i>', 'html');
eq('html: <style> with a token kept as written', styleTok.ok && styleTok.code.includes('.a{color:{dp}}'), true);
const htmlBroken = await formatCode('<p>ok</p>\n<div><span>x</div>', 'html');
eq('html: unexpected closing tag reported', htmlBroken.ok, false);
eq('html: error line', htmlBroken.line, 2);

const failed = results.filter((x) => !x.ok);
for (const x of results) {
    console.log(`${x.ok ? '  ✓' : '  ✗'} ${x.name}${x.ok ? '' : ` — ${x.detail}`}`);
}
console.log(`\ncode-format-logic: ${results.length - failed.length}/${results.length} passed\n`);
process.exit(failed.length ? 1 : 0);
