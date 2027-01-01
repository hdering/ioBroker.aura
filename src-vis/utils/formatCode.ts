/**
 * Pretty-print user CSS / JS from the admin's custom-code tabs (#1084) and the
 * HTML widget's static HTML (#1103).
 *
 * Prettier is loaded on demand: it is only needed when the user presses
 * "Format", so it stays out of the admin's initial bundle and never reaches
 * the frontend.
 */

export type CodeLanguage = 'css' | 'js' | 'html';

export type FormatResult = { ok: true; code: string } | { ok: false; error: string; line?: number; column?: number };

const BASE_OPTIONS = {
    tabWidth: 2,
    printWidth: 100,
    singleQuote: true,
    trailingComma: 'all' as const,
    endOfLine: 'lf' as const,
};

/**
 * The custom-JS tab accepts `@import url('…');` lines at the very top (see
 * useCustomJs). They are not JavaScript, so they are split off before Prettier
 * sees the code and put back unchanged afterwards. Leading comments and blank
 * lines belong to that header too, matching the runtime's parseImports().
 */
const JS_IMPORT_RE = /^@import\s+(?:url\(\s*)?['"]([^'"]+)['"]\s*\)?\s*;?\s*$/;

function splitJsImports(code: string): { header: string[]; body: string; bodyLineOffset: number } {
    const lines = code.split('\n');
    let lastImport = -1;
    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (!trimmed || trimmed.startsWith('//')) continue;
        if (!JS_IMPORT_RE.test(trimmed)) break;
        lastImport = i;
    }
    if (lastImport < 0) return { header: [], body: code, bodyLineOffset: 0 };
    const header = lines
        .slice(0, lastImport + 1)
        .map((l) => l.trim())
        .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''));
    return { header, body: lines.slice(lastImport + 1).join('\n'), bodyLineOffset: lastImport + 1 };
}

/**
 * The HTML widget fills `{dp}`, `{a:dp1;b:dp2;a + b}` and `{{ expr }}` tokens at
 * runtime (utils/htmlTemplate). Prettier sees them as plain text and may wrap a
 * long paragraph inside one, so every token in markup is swapped for a word
 * without spaces before formatting and put back afterwards. Tokens spanning
 * lines stay as they are (masking them would shift the error line numbers), and
 * so do `<script>` / `<style>` bodies, where braces are code, not tokens.
 */
const TOKEN_RE = /\{\{[^\n]*?\}\}|\{[^{}\n]+\}/g;
const RAW_BLOCK_RE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

export function maskTemplateTokens(code: string): { masked: string; restore: (text: string) => string } {
    const tokens: string[] = [];
    // A marker that cannot already occur in the document.
    let tag = 'AURATPL';
    while (code.includes(tag)) tag += 'X';
    const mask = (part: string) =>
        part.replace(TOKEN_RE, (m) => {
            tokens.push(m);
            return `${tag}${tokens.length - 1}${tag}`;
        });
    let masked = '';
    let last = 0;
    for (const m of code.matchAll(RAW_BLOCK_RE)) {
        masked += mask(code.slice(last, m.index)) + m[0];
        last = m.index + m[0].length;
    }
    masked += mask(code.slice(last));
    const back = new RegExp(`${tag}(\\d+)${tag}`, 'g');
    return {
        masked,
        restore: (text) => (tokens.length ? text.replace(back, (_, i: string) => tokens[Number(i)] ?? _) : text),
    };
}

interface PrettierSyntaxError {
    message?: string;
    loc?: { start?: { line?: number; column?: number } };
}

function toError(err: unknown, lineOffset: number): FormatResult {
    const e = (err ?? {}) as PrettierSyntaxError;
    const start = e.loc?.start;
    const line = start?.line !== undefined ? start.line + lineOffset : undefined;
    // Prettier appends a code frame after the first line; the message itself ends
    // with "(line:col)" relative to the formatted part — replace it with ours.
    let message = String(e.message ?? err).split('\n')[0];
    message = message.replace(/\s*\(\d+:\d+\)\s*$/, '').replace(/^\w*SyntaxError:\s*/, '');
    return { ok: false, error: message, line, column: start?.column };
}

export async function formatCode(code: string, language: CodeLanguage): Promise<FormatResult> {
    const prettier = await import('prettier/standalone');
    if (language === 'html') {
        // postcss/babel format embedded <style>/<script> and on* handlers; where
        // those do not parse (e.g. a token in a CSS value), Prettier keeps them as written.
        const [html, postcss, babel, estree] = await Promise.all([
            import('prettier/plugins/html'),
            import('prettier/plugins/postcss'),
            import('prettier/plugins/babel'),
            import('prettier/plugins/estree'),
        ]);
        const { masked, restore } = maskTemplateTokens(code);
        try {
            const out = await prettier.format(masked, {
                ...BASE_OPTIONS,
                parser: 'html',
                plugins: [html, postcss, babel, estree],
            });
            return { ok: true, code: restore(out) };
        } catch (err) {
            const res = toError(err, 0);
            return res.ok ? res : { ...res, error: restore(res.error) };
        }
    }
    if (language === 'css') {
        const postcss = await import('prettier/plugins/postcss');
        try {
            const out = await prettier.format(code, { ...BASE_OPTIONS, parser: 'css', plugins: [postcss] });
            return { ok: true, code: out };
        } catch (err) {
            return toError(err, 0);
        }
    }

    const [babel, estree] = await Promise.all([import('prettier/plugins/babel'), import('prettier/plugins/estree')]);
    const { header, body, bodyLineOffset } = splitJsImports(code);
    try {
        const formatted = body.trim()
            ? await prettier.format(body, { ...BASE_OPTIONS, parser: 'babel', plugins: [babel, estree] })
            : '';
        const head = header.join('\n');
        const out = head && formatted ? `${head}\n\n${formatted}` : head ? `${head}\n` : formatted;
        return { ok: true, code: out };
    } catch (err) {
        return toError(err, bodyLineOffset);
    }
}
