/**
 * CodeMirror completion sources for the custom CSS / JS editor (#1084).
 * Lives in the lazily loaded editor chunk, so the docs tables it reads never
 * reach the frontend bundle.
 */
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { snippetCompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import cssClassesMd from '../../../docs/einstellungen/css-klassen.md?raw';
import designTokensMd from '../../../docs/einstellungen/design-tokens.md?raw';
import cssJsMd from '../../../docs/einstellungen/css-js.md?raw';
import { useDashboardStore } from '../../store/dashboardStore';
import { parseCssClasses } from '../../utils/cssClassOption';
import {
    buildCompletionItems,
    collectDashboardNames,
    parseApiTable,
    parseDocTables,
    type CompletionItem,
    type DocEntryKind,
} from '../../utils/codeCompletions';

const CSS_ENTRIES = [...parseDocTables(cssClassesMd), ...parseDocTables(designTokensMd)];
const API_ENTRIES = parseApiTable(cssJsMd);

const TYPE_OF: Record<DocEntryKind, string> = {
    class: 'class',
    var: 'variable',
    attr: 'property',
    api: 'method',
};

function toCompletion(item: CompletionItem, boost = 0): Completion {
    const base: Completion = {
        label: item.label,
        type: TYPE_OF[item.kind],
        detail: item.detail,
        info: item.info || undefined,
        boost: boost + (item.fromDashboard ? 5 : 0),
    };
    return item.snippet ? snippetCompletion(item.snippet, base) : base;
}

/** Items are rebuilt per request: the dashboard (slugs, ids, own classes) may have changed. */
function currentCssItems(): CompletionItem[] {
    const names = collectDashboardNames(useDashboardStore.getState().layouts, parseCssClasses);
    return buildCompletionItems(CSS_ENTRIES, names);
}

const PSEUDOS: { label: string; snippet?: string }[] = [
    { label: ':hover' },
    { label: ':active' },
    { label: ':focus' },
    { label: ':focus-visible' },
    { label: ':first-child' },
    { label: ':last-child' },
    { label: ':nth-child()', snippet: ':nth-child(${n})' },
    { label: ':not()', snippet: ':not(${selector})' },
    { label: ':has()', snippet: ':has(${selector})' },
    { label: ':is()', snippet: ':is(${selector})' },
    { label: ':where()', snippet: ':where(${selector})' },
    { label: ':root' },
    { label: '::before' },
    { label: '::after' },
    { label: '::placeholder' },
    { label: '::selection' },
];

export function auraCssCompletions(context: CompletionContext): CompletionResult | null {
    // `--token` anywhere (property name when defining, inside var() when using).
    const v = context.matchBefore(/--[\w-]*/);
    if (v) {
        const options = currentCssItems()
            .filter((i) => i.kind === 'var')
            .map((i) => toCompletion(i, i.label.startsWith('--aura-') ? 0 : 1));
        return { from: v.from, options, validFor: /^--[\w-]*$/ };
    }
    // `.x:` / `.x::` in a selector → pseudo-classes / -elements (inside a rule
    // block the colon separates property and value — that is not ours).
    const ps = context.matchBefore(/::?[\w-]*/);
    // Not in an at-rule prelude either: `@media (max-width:` is a feature, not a pseudo.
    const atRule = /@/.test(context.state.doc.lineAt(context.pos).text);
    if (ps && !atRule && !isInsideBlock(context)) {
        const options = PSEUDOS.filter((p) => (ps.text.startsWith('::') ? p.label.startsWith('::') : true)).map((p) =>
            p.snippet
                ? snippetCompletion(p.snippet, { label: p.label, type: 'keyword' })
                : { label: p.label, type: 'keyword' },
        );
        return { from: ps.from, options, validFor: /^::?[\w-]*$/ };
    }
    // `[data-aura-…` attribute selectors.
    const a = context.matchBefore(/\[[\w-]*/);
    if (a) {
        const options = currentCssItems()
            .filter((i) => i.kind === 'attr')
            .map((i) => toCompletion(i));
        return { from: a.from, options, validFor: /^\[[\w-]*$/ };
    }
    // `.class` — but not the dot of a number (`0.5rem`, `.5s`).
    const c = context.matchBefore(/\.[\w-]*/);
    if (c) {
        const prev = c.from > 0 ? context.state.sliceDoc(c.from - 1, c.from) : '';
        if (/[\d]/.test(prev) || /^\.\d/.test(c.text)) return null;
        const options = currentCssItems()
            .filter((i) => i.kind === 'class')
            .map((i) => toCompletion(i, i.snippet ? -1 : 0));
        return { from: c.from, options, validFor: /^\.[\w-]*$/ };
    }
    // Ctrl+Space with nothing typed yet: offer what fits the position.
    if (context.explicit) {
        const word = context.matchBefore(/[\w-]*/);
        const from = word ? word.from : context.pos;
        const inBlock = isInsideBlock(context);
        if (!inBlock) {
            // Selector position: Aura classes, own widget classes, data attributes.
            const options = currentCssItems()
                .filter((i) => i.kind === 'class' || i.kind === 'attr')
                .map((i) => toCompletion(i, i.snippet ? -1 : 0));
            return { from, options, validFor: /^[\w-]*$/ };
        }
        const lineBefore = context.state.doc
            .lineAt(context.pos)
            .text.slice(0, context.pos - context.state.doc.lineAt(context.pos).from);
        if (/:[^;{}]*$/.test(lineBefore)) {
            // Value position (`color: |`): theme variables as var(--…).
            const options = currentCssItems()
                .filter((i) => i.kind === 'var')
                .map((i) => ({ ...toCompletion(i, i.label.startsWith('--aura-') ? 9 : 10), label: `var(${i.label})` }));
            return { from, options, validFor: /^[\w-]*$/ };
        }
    }
    return null;
}

type TreeNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>;

/**
 * True when the cursor sits in the declarations of a rule (`.x { | }`). The body
 * of `@media { | }` holds selectors again, so only a Block of a RuleSet counts.
 */
function isInsideBlock(context: CompletionContext): boolean {
    for (
        let node: TreeNode | null = syntaxTree(context.state).resolveInner(context.pos, -1);
        node;
        node = node.parent
    ) {
        if (node.name === 'Block') return node.parent?.name === 'RuleSet';
    }
    return false;
}

/**
 * The HTML widget's frame has its own, smaller `window.aura` (utils/htmlBridge):
 * it talks to the host by postMessage and knows only these five calls.
 */
const HTML_FRAME_API: { label: string; signature: string }[] = [
    { label: 'setState', signature: 'setState(id, val, ack?)' },
    { label: 'toggle', signature: 'toggle(id)' },
    { label: 'getState', signature: 'getState(id) → Promise' },
    { label: 'subscribe', signature: 'subscribe(id, cb(val, state)) → unsubscribe' },
    { label: 'sendTo', signature: 'sendTo(instance, command, message)' },
];

/** `aura.` in a `<script>` or `on…` handler of the HTML widget. */
export function auraHtmlApiCompletions(context: CompletionContext): CompletionResult | null {
    const m = context.matchBefore(/\baura\.[\w$]*/);
    if (!m) return null;
    const options: Completion[] = HTML_FRAME_API.map((e) => ({
        label: e.label,
        type: 'method',
        detail: e.signature,
        apply: `${e.label}(`,
    }));
    return { from: m.from + 'aura.'.length, options, validFor: /^[\w$]*$/ };
}

/** `aura.` / `window.aura.` → the documented API with its signature. */
export function auraJsCompletions(context: CompletionContext): CompletionResult | null {
    const m = context.matchBefore(/\baura\.[\w$]*/);
    if (!m) return null;
    const from = m.from + 'aura.'.length;
    const options: Completion[] = API_ENTRIES.map((e) => ({
        label: e.label,
        type: 'method',
        detail: e.signature,
        info: e.info || undefined,
        apply: `${e.label}(`,
    }));
    return { from, options, validFor: /^[\w$]*$/ };
}
