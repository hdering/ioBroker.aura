/**
 * Completion data for the custom CSS / JS editor (#1084).
 *
 * Single source of truth are the docs tables (css-klassen.md, design-tokens.md,
 * css-js.md): every new `aura-*` hook is documented there anyway, so the editor
 * learns it without a second list to keep in sync. Placeholders in a selector
 * (`.aura-widget-type-<typ>`) are filled from the user's own dashboard.
 *
 * Pure logic — no CodeMirror, no stores — so it can be unit-tested with esbuild.
 */

export type DocEntryKind = 'class' | 'var' | 'attr' | 'api';

export interface DocEntry {
    /** What gets inserted, e.g. `.aura-widget`, `--accent`, `setState`. */
    label: string;
    kind: DocEntryKind;
    /** Heading of the docs section the row sits in. */
    group: string;
    /** The row's description, markdown stripped. */
    info: string;
    /** JS API only: the documented call signature, e.g. `setState(id, val, ack?)`. */
    signature?: string;
}

function stripMarkdown(s: string): string {
    return s
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

function splitRow(line: string): string[] {
    // `| a | b |` → ['a', 'b']; escaped pipes do not occur in these tables.
    return line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
}

function backticked(cell: string): string[] {
    return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
}

/** `.a-{x,y}-b` → `.a-x-b`, `.a-y-b` (one brace group is all the docs use). */
export function expandBraces(token: string): string[] {
    const m = /\{([^{}]+)\}/.exec(token);
    if (!m) return [token];
    return m[1]
        .split(',')
        .flatMap((alt) => expandBraces(token.slice(0, m.index) + alt.trim() + token.slice(m.index + m[0].length)));
}

function kindOf(token: string): DocEntryKind | null {
    if (token.startsWith('--')) return 'var';
    if (token.startsWith('.')) return 'class';
    if (token.startsWith('[')) return 'attr';
    return null;
}

/**
 * Read the selector / variable tables of a docs page. Only the first column is
 * taken as the token; several tokens in one cell (`a` · `b` or `a` / `b`) each
 * get the row's description. A table whose header says "erbt" (element tokens)
 * gets "erbt von …" appended, matched to the token's position.
 */
export function parseDocTables(md: string): DocEntry[] {
    const out: DocEntry[] = [];
    const seen = new Set<string>();
    let group = '';
    let header: string[] = [];
    const lines = md.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const h = /^#{2,3}\s+(.+)$/.exec(line);
        if (h) {
            group = stripMarkdown(h[1]);
            continue;
        }
        if (!line.trim().startsWith('|')) continue;
        if (/^\|\s*-{3}/.test(line.trim())) continue;
        const cells = splitRow(line);
        if (/^\|\s*-{3}/.test((lines[i + 1] ?? '').trim())) {
            header = cells.map((c) => c.toLowerCase());
            continue;
        }
        const tokens = backticked(cells[0] ?? '');
        if (!tokens.length) continue;
        const inheritCol = header.findIndex((c) => c.startsWith('erbt'));
        const inherits = inheritCol > 0 ? backticked(cells[inheritCol] ?? '') : [];
        const descCol = inheritCol > 0 ? header.findIndex((c, idx) => idx > inheritCol && c) : 1;
        const desc = stripMarkdown(cells[descCol > 0 ? descCol : 1] ?? '');
        tokens.forEach((tok, idx) => {
            for (const label of expandBraces(tok)) {
                const kind = kindOf(label);
                // Wildcards like `.aura-cal-*` name a family, not an insertable class.
                if (!kind || seen.has(label) || label.includes('*')) continue;
                seen.add(label);
                const inh = inherits[idx] ?? (inherits.length === 1 ? inherits[0] : undefined);
                out.push({ label, kind, group, info: inh ? `${desc} · erbt von ${inh}` : desc });
            }
        });
    }
    return out;
}

/** The `window.aura` table of css-js.md: `setState(id, val, ack?)` → setState. */
export function parseApiTable(md: string): DocEntry[] {
    const out: DocEntry[] = [];
    for (const line of md.split(/\r?\n/)) {
        if (!line.trim().startsWith('|')) continue;
        const cells = splitRow(line);
        const sig = backticked(cells[0] ?? '')[0];
        const m = sig && /^([A-Za-z_$][\w$]*)\(/.exec(sig);
        if (!m) continue;
        if (out.some((e) => e.label === m[1])) continue;
        out.push({
            label: m[1],
            kind: 'api',
            group: 'window.aura',
            info: stripMarkdown(cells[1] ?? ''),
            signature: sig,
        });
    }
    return out;
}

// ── Dashboard names for placeholders ─────────────────────────────────────────

export interface DashboardNames {
    layoutSlugs: string[];
    tabSlugs: string[];
    tabIds: string[];
    widgetTypes: string[];
    widgets: { id: string; title?: string; type: string }[];
    ownClasses: string[];
}

type AnyObj = Record<string, unknown>;
const isObj = (v: unknown): v is AnyObj => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Collect slugs, ids, widget types and own class names from the layouts tree.
 * Walks generically (groups, device cards, popups nested in options all count)
 * instead of hard-wiring today's shape.
 */
export function collectDashboardNames(layouts: unknown, parseClasses: (raw: unknown) => string[]): DashboardNames {
    const names: DashboardNames = {
        layoutSlugs: [],
        tabSlugs: [],
        tabIds: [],
        widgetTypes: [],
        widgets: [],
        ownClasses: [],
    };
    const add = (arr: string[], v: unknown) => {
        if (typeof v === 'string' && v && !arr.includes(v)) arr.push(v);
    };
    const seenWidgets = new Set<string>();
    const walk = (node: unknown, depth: number) => {
        if (depth > 40) return;
        if (Array.isArray(node)) {
            node.forEach((n) => walk(n, depth + 1));
            return;
        }
        if (!isObj(node)) return;
        if (Array.isArray(node.sections)) add(names.layoutSlugs, node.slug);
        if (Array.isArray(node.widgets)) {
            add(names.tabSlugs, node.slug);
            add(names.tabIds, node.id);
        }
        if (typeof node.id === 'string' && typeof node.type === 'string' && 'options' in node) {
            add(names.widgetTypes, node.type);
            if (!seenWidgets.has(node.id)) {
                seenWidgets.add(node.id);
                names.widgets.push({
                    id: node.id,
                    type: node.type,
                    title: typeof node.title === 'string' && node.title ? node.title : undefined,
                });
            }
            if (isObj(node.options)) parseClasses(node.options.cssClass).forEach((c) => add(names.ownClasses, c));
        }
        for (const v of Object.values(node)) if (v && typeof v === 'object') walk(v, depth + 1);
    };
    walk(layouts, 0);
    return names;
}

export interface CompletionItem {
    label: string;
    kind: DocEntryKind;
    detail: string;
    info: string;
    /** Set when the label still holds `<placeholder>`s: insert as a snippet with fields. */
    snippet?: string;
    /** Filled from the user's own dashboard (own class, type, slug, id) — listed first. */
    fromDashboard?: boolean;
}

const PLACEHOLDER = /<([a-z-]+)>/g;

function valuesFor(placeholder: string, token: string, names: DashboardNames): { value: string; note?: string }[] {
    switch (placeholder) {
        case 'layout-slug':
            return names.layoutSlugs.map((value) => ({ value }));
        case 'tab-slug':
        case 'slug':
            return names.tabSlugs.map((value) => ({ value }));
        case 'typ':
            return names.widgetTypes.map((value) => ({ value }));
        case 'widget-id':
            return names.widgets.map((w) => ({ value: w.id, note: w.title ?? w.type }));
        case 'id':
            return token.includes('tab')
                ? names.tabIds.map((value) => ({ value }))
                : names.widgets.map((w) => ({ value: w.id, note: w.title ?? w.type }));
        case 'eigene-klasse':
            return names.ownClasses.map((value) => ({ value }));
        default:
            return [];
    }
}

/**
 * Turn docs entries into completion items. A token with exactly one known
 * placeholder is expanded once per value from the dashboard (each value its own
 * item); the template itself stays as a snippet so other values can be typed.
 */
export function buildCompletionItems(entries: DocEntry[], names: DashboardNames): CompletionItem[] {
    const out: CompletionItem[] = [];
    const seen = new Set<string>();
    const push = (item: CompletionItem) => {
        if (seen.has(item.label)) return;
        seen.add(item.label);
        out.push(item);
    };
    for (const e of entries) {
        const placeholders = [...e.label.matchAll(PLACEHOLDER)].map((m) => m[1]);
        if (!placeholders.length) {
            push({ label: e.label, kind: e.kind, detail: e.signature ?? e.group, info: e.info });
            continue;
        }
        if (placeholders.length === 1) {
            for (const { value, note } of valuesFor(placeholders[0], e.label, names)) {
                push({
                    label: e.label.replace(PLACEHOLDER, value),
                    kind: e.kind,
                    detail: note ? `${e.group} · ${note}` : e.group,
                    info: e.info,
                    fromDashboard: true,
                });
            }
        }
        // `.<eigene-klasse>` alone is no useful template — the expansions are enough.
        if (/^\.<[a-z-]+>$/.test(e.label)) continue;
        push({
            label: e.label,
            kind: e.kind,
            detail: e.group,
            info: e.info,
            snippet: e.label.replace(PLACEHOLDER, (_, p: string) => `\${${p}}`),
        });
    }
    return out;
}
