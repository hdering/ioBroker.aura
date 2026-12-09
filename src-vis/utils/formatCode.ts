/**
 * Pretty-print user CSS / JS from the admin's custom-code tabs (#1084).
 *
 * Prettier is loaded on demand: it is only needed when the user presses
 * "Format", so it stays out of the admin's initial bundle and never reaches
 * the frontend.
 */

export type CodeLanguage = 'css' | 'js';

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
