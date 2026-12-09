/**
 * Free-form sort rules for the static and the dynamic list.
 *
 * Sorting used to be two fixed slots — a key plus a direction, and a tie-breaker with
 * the same — which could say "by name" or "by value" and, since issue #572, "by a
 * datapoint of the second line". What it could not say is *how* to compare: a text
 * datapoint holding `ON`/`OFF`/`ERROR` has no useful alphabetical order, rows whose
 * extra datapoint simply does not exist always landed in the same place, and three
 * criteria were one too many.
 *
 * A sort rule fixes that the same way a filter preset fixed the three fixed filter
 * modes (utils/listFilter): the admin writes a CHAIN of rules, each naming what it
 * reads (main value / row name / one datapoint of the second line), how it compares
 * (automatic, number, text, active first, or the datapoint's last change / last
 * update instead of its value — issue #687) and where rows without a value go.
 *
 * The two old option pairs stay readable: effectiveSortRules() maps them onto the
 * same chain, so stored dashboards sort exactly as before and both widgets have a
 * single code path.
 */
import { isActiveVal } from './groupTargets';
import {
    subMatchesKey,
    sortSubKey,
    type ListFilterCandidate,
    type ListFilterRow,
    type ListSortKey,
} from './listFilter';
import type { ioBrokerState } from '../types';
import type { TranslationKey } from '../i18n';
import { deFallback, type Translate } from './deFallback';

/**
 * German default of the sort texts. This module is bundled into the adapter
 * (tools/build/shared-entry.ts), so it never imports the i18n store — editors pass `useT()`.
 */
export const listSortDe = deFallback({
    'listSort.source.value': 'Wert',
    'listSort.source.name': 'Name',
    'listSort.source.sub': '2. Zeile',
    'listSort.mode.auto': 'Automatisch',
    'listSort.mode.auto.hint': 'Zahlen numerisch, Text alphabetisch (mit Zahlen darin)',
    'listSort.mode.number': 'Als Zahl',
    'listSort.mode.number.hint': 'Text wird in eine Zahl gewandelt; was keine ist, gilt als ohne Wert',
    'listSort.mode.text': 'Als Text',
    'listSort.mode.text.hint': 'Rein alphabetisch — „10“ steht damit vor „9“',
    'listSort.mode.active': 'Aktiv / Inaktiv',
    'listSort.mode.active.hint': 'An / > 0 zuerst, Rest danach',
    'listSort.mode.lastChange': 'Letzte Änderung',
    'listSort.mode.lastChange.hint': 'Nicht der Wert, sondern wann er sich zuletzt geändert hat (lc)',
    'listSort.mode.lastUpdate': 'Letzte Aktualisierung',
    'listSort.mode.lastUpdate.hint': 'Wann der Adapter zuletzt geschrieben hat (ts) — auch ohne Wertänderung',
    'listSort.order.oldestFirst': 'Älteste zuerst',
    'listSort.order.newestFirst': 'Neueste zuerst',
    'listSort.order.activeFirst': 'Aktive zuerst',
    'listSort.order.inactiveFirst': 'Inaktive zuerst',
    'listSort.order.asc': '↑ Aufsteigend',
    'listSort.order.desc': '↓ Absteigend',
    'listSort.rule.sub': '2. Zeile: {key}',
    'listSort.rule.firstDp': 'erster DP',
    'listSort.rule.newest': 'neueste zuerst',
    'listSort.rule.oldest': 'älteste zuerst',
    'listSort.rule.activeFirst': '{what} (aktive zuerst)',
    'listSort.rule.inactiveFirst': '{what} (inaktive zuerst)',
    'listSort.then': 'dann',
});

/** Which value of a row a sort rule reads. */
export type ListSortSource = 'value' | 'name' | 'sub';

/**
 * How the two values of a rule are compared.
 *
 * 'lastChange' / 'lastUpdate' do not read the value at all but the TIMESTAMP of the
 * datapoint the rule's source names (issue #687) — the same two stamps the second
 * line can already print (utils/subDpStamp).
 */
export type ListSortMode = 'auto' | 'number' | 'text' | 'active' | 'lastChange' | 'lastUpdate';

export interface ListSortRule {
    /** Default 'value' — the row's main datapoint. */
    source?: ListSortSource;
    /**
     * 'sub': which extra datapoint of the second line, matched against its label, its
     * full id or its last id segment — the same convention a filter rule's `subKey`
     * uses, so `{{parent}}.BATTERY` is addressed as `BATTERY` in every row.
     * Empty = the first extra datapoint of the row.
     */
    subKey?: string;
    /** Default 'asc'. With mode 'lastChange' / 'lastUpdate': oldest first. */
    order?: 'asc' | 'desc';
    /**
     * Default 'auto': numbers numerically, booleans false→true, everything else as
     * text. 'number' / 'text' force one of the two, 'active' puts on / > 0 first.
     * 'lastChange' / 'lastUpdate' ignore the value and compare the datapoint's
     * timestamp instead — `lc` resp. `ts` of whatever `source` names, so with 'sub'
     * the timestamp of that second-line datapoint.
     */
    mode?: ListSortMode;
    /** Where rows without a value land, regardless of direction. Default 'last'. */
    empty?: 'first' | 'last';
}

/** The option block both list widgets share for sorting — new chain plus the old pair. */
export interface ListSortOptions {
    /** The rule chain. Present and non-empty, it replaces sortBy/sortBy2 entirely. */
    sortRules?: ListSortRule[];
    sortBy?: ListSortKey;
    sortOrder?: 'asc' | 'desc';
    sortBy2?: ListSortKey;
    sortOrder2?: 'asc' | 'desc';
}

/** Translation key of each source's name — render with `t(SORT_SOURCE_LABELS[source])`. */
export const SORT_SOURCE_LABELS: Record<ListSortSource, TranslationKey> = {
    value: 'listSort.source.value',
    name: 'listSort.source.name',
    sub: 'listSort.source.sub',
};

/** Modes of the editor dropdown — `labelKey` / `hintKey` are translation keys. */
export const SORT_MODES: { value: ListSortMode; labelKey: TranslationKey; hintKey: TranslationKey }[] = [
    { value: 'auto', labelKey: 'listSort.mode.auto', hintKey: 'listSort.mode.auto.hint' },
    { value: 'number', labelKey: 'listSort.mode.number', hintKey: 'listSort.mode.number.hint' },
    { value: 'text', labelKey: 'listSort.mode.text', hintKey: 'listSort.mode.text.hint' },
    { value: 'active', labelKey: 'listSort.mode.active', hintKey: 'listSort.mode.active.hint' },
    { value: 'lastChange', labelKey: 'listSort.mode.lastChange', hintKey: 'listSort.mode.lastChange.hint' },
    { value: 'lastUpdate', labelKey: 'listSort.mode.lastUpdate', hintKey: 'listSort.mode.lastUpdate.hint' },
];

/** True for the two modes that read a timestamp instead of the value. */
export function isStampMode(mode: ListSortMode | undefined): boolean {
    return mode === 'lastChange' || mode === 'lastUpdate';
}

/** Direction labels — they only read right once the mode is known. */
export function orderLabels(mode: ListSortMode | undefined, t: Translate = listSortDe): { asc: string; desc: string } {
    if (isStampMode(mode)) return { asc: t('listSort.order.oldestFirst'), desc: t('listSort.order.newestFirst') };
    if (mode === 'active') return { asc: t('listSort.order.activeFirst'), desc: t('listSort.order.inactiveFirst') };
    if (mode === 'text') return { asc: 'A → Z', desc: 'Z → A' };
    return { asc: t('listSort.order.asc'), desc: t('listSort.order.desc') };
}

/** A criterion the chain can actually evaluate. */
export function isUsableRule(rule: ListSortRule | undefined): boolean {
    return !!rule;
}

/**
 * The chain the widgets sort by: the rules if the admin wrote any, otherwise the two
 * legacy option pairs mapped onto the same shape. Empty = keep the configured order.
 */
export function effectiveSortRules(o: ListSortOptions | undefined): ListSortRule[] {
    const rules = (o?.sortRules ?? []).filter(isUsableRule);
    if (rules.length) return rules;
    const out: ListSortRule[] = [];
    const push = (key: ListSortKey | undefined, order: 'asc' | 'desc' | undefined) => {
        if (!key || key === 'none') return;
        const sub = sortSubKey(key);
        if (sub !== null) out.push({ source: 'sub', subKey: sub, order });
        else out.push({ source: key === 'label' ? 'name' : 'value', order });
    };
    push(o?.sortBy, o?.sortOrder);
    // The old tie-breaker was ignored when it repeated the first key — keep that.
    if (o?.sortBy2 && o.sortBy2 !== 'none' && o.sortBy2 !== o.sortBy) push(o.sortBy2, o.sortOrder2);
    return out;
}

/** Does anything sort this list at all? */
export function hasSorting(o: ListSortOptions | undefined): boolean {
    return effectiveSortRules(o).length > 0;
}

/** The extra datapoint of the second line a 'sub' rule points at, or undefined. */
function subOf(rule: ListSortRule, row: ListFilterRow): ListFilterCandidate | undefined {
    const subs: ListFilterCandidate[] = row.subs ?? [];
    const key = (rule.subKey ?? '').trim();
    // No key = "the datapoint of the second line", which is what a list with exactly
    // one extra datapoint per row means. `find` with an empty key matches the first.
    return subs.find((s) => subMatchesKey(s, key));
}

/**
 * The timestamp a stamp rule reads, or 0 when the datapoint has none yet.
 *
 * Which datapoint is still the rule's `source`: 'sub' reads the extra datapoint of
 * the second line, everything else (including 'name', which has no stamp of its
 * own) the row's own one. 'lastChange' falls back to `ts` for the same reason
 * utils/subDpStamp does — some adapters leave `lc` at 0 until the first change,
 * and that must not read as "this device never reported".
 */
function ruleStamp(rule: ListSortRule, row: ListFilterRow): number {
    const src = rule.source === 'sub' ? subOf(rule, row) : row;
    if (!src) return 0;
    if (rule.mode === 'lastUpdate') return src.ts || 0;
    return src.lc || src.ts || 0;
}

/** Value one rule reads from a row — a timestamp in the two stamp modes. */
export function ruleValue(rule: ListSortRule, row: ListFilterRow): unknown {
    if (isStampMode(rule.mode)) return ruleStamp(rule, row) || null;
    const source = rule.source ?? 'value';
    if (source === 'name') return row.label ?? '';
    if (source === 'value') return row.value ?? null;
    const hit = subOf(rule, row);
    return hit ? (hit.value ?? null) : null;
}

/** true = there is nothing to compare, so the rule's `empty` decides the position. */
function isMissing(val: unknown, mode: ListSortMode): boolean {
    if (val === null || val === undefined || val === '') return true;
    // A datapoint that never reported has stamp 0 - that is "no value", not "1970".
    if (isStampMode(mode)) return !Number(val);
    // In number mode a non-numeric value has no place on the scale either.
    return mode === 'number' && !isFinite(Number(val));
}

function textOf(val: unknown): string {
    if (val === null || val === undefined) return '';
    if (typeof val === 'object') {
        try {
            return JSON.stringify(val);
        } catch {
            return '';
        }
    }
    return String(val);
}

/** The 'auto' comparison — the behaviour both widgets had before the rule chain. */
function compareAuto(a: unknown, b: unknown): number {
    if (typeof a === 'boolean' && typeof b === 'boolean') return (a ? 1 : 0) - (b ? 1 : 0);
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return textOf(a).localeCompare(textOf(b), undefined, { numeric: true, sensitivity: 'base' });
}

/** One rule against two rows. */
export function compareByRule(rule: ListSortRule, a: ListFilterRow, b: ListFilterRow): number {
    const mode = rule.mode ?? 'auto';
    const va = ruleValue(rule, a);
    const vb = ruleValue(rule, b);
    const ma = isMissing(va, mode);
    const mb = isMissing(vb, mode);
    if (ma || mb) {
        // Missing values are placed by `empty`, NOT by the direction: a row whose
        // battery datapoint does not exist should stay out of the way in both
        // directions — otherwise every "worst battery first" list starts with the
        // devices that have no battery at all.
        if (ma && mb) return 0;
        const last = (rule.empty ?? 'last') === 'last';
        return ma === last ? 1 : -1;
    }
    let cmp: number;
    if (mode === 'number' || isStampMode(mode)) cmp = Number(va) - Number(vb);
    else if (mode === 'text') cmp = textOf(va).localeCompare(textOf(vb), undefined, { sensitivity: 'base' });
    else if (mode === 'active')
        cmp = (isActiveVal(va as ioBrokerState['val']) ? 0 : 1) - (isActiveVal(vb as ioBrokerState['val']) ? 0 : 1);
    else cmp = compareAuto(va, vb);
    if (cmp === 0) return 0;
    return (rule.order ?? 'asc') === 'desc' ? -cmp : cmp;
}

/** The whole chain against two rows: the first rule that separates them wins. */
export function compareByRules(rules: ListSortRule[], a: ListFilterRow, b: ListFilterRow): number {
    for (const rule of rules) {
        const cmp = compareByRule(rule, a, b);
        if (cmp !== 0) return cmp;
    }
    return 0;
}

/**
 * Comparator over the widgets' own entry type, or null when nothing sorts.
 *
 * `toRow` is the expensive part (a rendered row name resolves `[[dp]]` tokens), so
 * with `keyOf` it is called once per entry instead of once per comparison.
 */
export function makeSortComparator<T>(
    rules: ListSortRule[],
    toRow: (item: T) => ListFilterRow,
    keyOf?: (item: T) => string,
): ((a: T, b: T) => number) | null {
    if (!rules.length) return null;
    if (!keyOf) return (a, b) => compareByRules(rules, toRow(a), toRow(b));
    const cache = new Map<string, ListFilterRow>();
    const rowOf = (item: T) => {
        const key = keyOf(item);
        let row = cache.get(key);
        if (!row) {
            row = toRow(item);
            cache.set(key, row);
        }
        return row;
    };
    return (a, b) => compareByRules(rules, rowOf(a), rowOf(b));
}

// ── Editor support ────────────────────────────────────────────────────────────

/** How one rule reads in a sentence — the summary on the button and in the hints. */
export function sortRuleLabel(rule: ListSortRule, t: Translate = listSortDe): string {
    const source = rule.source ?? 'value';
    const subKey = (rule.subKey ?? '').trim() || t('listSort.rule.firstDp');
    const what = source === 'sub' ? t('listSort.rule.sub', { key: subKey }) : t(SORT_SOURCE_LABELS[source]);
    const dir = (rule.order ?? 'asc') === 'desc' ? '↓' : '↑';
    const mode = rule.mode ?? 'auto';
    if (isStampMode(mode)) {
        // The stamp is the criterion, so it replaces 'Wert' instead of qualifying it -
        // only a second-line rule still has to say WHICH datapoint it watches.
        const stamp = t(mode === 'lastUpdate' ? 'listSort.mode.lastUpdate' : 'listSort.mode.lastChange');
        const of = source === 'sub' ? ` (${subKey})` : '';
        return `${stamp}${of} ${t((rule.order ?? 'asc') === 'desc' ? 'listSort.rule.newest' : 'listSort.rule.oldest')}`;
    }
    if (mode === 'active') {
        const key = (rule.order ?? 'asc') === 'desc' ? 'listSort.rule.inactiveFirst' : 'listSort.rule.activeFirst';
        return t(key, { what });
    }
    return `${what} ${dir}`;
}

/** The whole chain in one line, e.g. `Name ↑ · dann 2. Zeile: Akku ↓`. */
export function sortSummary(o: ListSortOptions | undefined, t: Translate = listSortDe): string {
    const rules = effectiveSortRules(o);
    if (!rules.length) return '';
    return rules.map((r) => sortRuleLabel(r, t)).join(` · ${t('listSort.then')} `);
}

/** A fresh rule for the "+ Kriterium" button — the main value, ascending. */
export function newSortRule(): ListSortRule {
    return { source: 'value' };
}

/** Rows in the order the chain puts them — the editor's live preview. */
export function sortPreview(rules: ListSortRule[], rows: ListFilterRow[]): ListFilterRow[] {
    if (!rules.length) return rows;
    return [...rows].sort((a, b) => compareByRules(rules, a, b));
}
