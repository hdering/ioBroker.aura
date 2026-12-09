/**
 * Free-form display filters for the static and the dynamic list.
 *
 * Both lists used to offer exactly three modes — Alle / Nur aktive / Nur inaktive —
 * which only ever looked at the row's MAIN datapoint and only ever asked "truthy?".
 * A filter preset replaces that with named rules the admin writes: an operator plus
 * a comparison value, applied to the main datapoint, to the extra datapoints of the
 * second line (see EntrySubLine / subDpTemplate), or to both at once.
 *
 * The operator engine is the one WidgetCondition / cell conditions already use
 * (utils/conditionEval) so `>=`, `contains` & co. behave identically everywhere;
 * only `empty` / `notEmpty` are added on top, because "the device did not answer"
 * is a list-specific thing to filter for.
 *
 * The three old modes stay as built-ins, so stored dashboards keep working and the
 * common case needs no configuration.
 */
import { isActiveVal } from './groupTargets';
import { evaluateClause } from './conditionEval';
import type { ConditionClause, ConditionOperator, ioBrokerState } from '../types';
import type { TranslationKey } from '../i18n';
import { deFallback, type Translate } from './deFallback';

/**
 * German default of the filter texts. This module is bundled into the adapter
 * (tools/build/shared-entry.ts), so it never imports the i18n store — the widgets and
 * editors pass `useT()`.
 */
const listFilterDe = deFallback({
    'common.all': 'Alle',
    'listFilter.onlyActive': 'Nur aktive',
    'listFilter.onlyInactive': 'Nur inaktive',
    'listFilter.op.active': 'ist aktiv (an / > 0)',
    'listFilter.op.inactive': 'ist inaktiv (aus / 0)',
    'listFilter.op.eq': 'ist gleich',
    'listFilter.op.ne': 'ist nicht gleich',
    'listFilter.op.gt': 'ist größer als',
    'listFilter.op.gte': 'ist größer/gleich',
    'listFilter.op.lt': 'ist kleiner als',
    'listFilter.op.lte': 'ist kleiner/gleich',
    'listFilter.op.contains': 'enthält Text',
    'listFilter.op.notContains': 'enthält Text nicht',
    'listFilter.op.true': 'ist true / 1',
    'listFilter.op.false': 'ist false / 0',
    'listFilter.op.empty': 'hat keinen Wert',
    'listFilter.op.notEmpty': 'hat einen Wert',
    'listFilter.source.main': 'Haupt-Datenpunkt',
    'listFilter.source.sub': 'Weitere Datenpunkte',
    'listFilter.source.both': 'Beide',
    'listFilter.source.name': 'Name',
    'listFilter.empty.search': 'Keine Treffer für „{q}“.',
    'listFilter.empty.allInactive': 'Alle Datenpunkte inaktiv.',
    'listFilter.empty.allActive': 'Alle Datenpunkte aktiv.',
    'listFilter.empty.preset': 'Kein Eintrag passt zu „{label}“.',
    'listFilter.empty.filter': 'Kein Eintrag passt zum Filter.',
});

/**
 * Condition operators plus the list-specific ones: the two "is there a value at
 * all" checks and `notContains`, which is what an EXCLUDING filter needs — the
 * free-text search can only ever narrow down to matches (issue #572).
 */
export type ListFilterOperator = ConditionOperator | 'empty' | 'notEmpty' | 'notContains';

/** Which value(s) of a row a rule reads. `name` is the rendered row name. */
export type ListFilterSource = 'main' | 'sub' | 'both' | 'name';

export interface ListFilterRule {
    /** Default 'main' — the row's own datapoint. */
    source?: ListFilterSource;
    /**
     * 'sub' / 'both': restrict to ONE extra datapoint, matched against its label, its
     * full id or its last id segment (case-insensitive, `{{parent}}.BATTERY` → BATTERY).
     * Empty = every extra datapoint of the row is a candidate.
     */
    subKey?: string;
    operator: ListFilterOperator;
    /** Comparison value. Ignored by active/inactive/true/false/empty/notEmpty. */
    value?: string;
    /** Several candidates (all extra datapoints): require ALL to match instead of one. */
    every?: boolean;
}

export interface ListFilterPreset {
    /** Stable key stored in valueFilter / backendValueFilter. */
    id: string;
    label: string;
    /** Iconify id / lucide name shown in the filter menu. */
    icon?: string;
    /** How several rules combine. Default 'AND'. */
    logic?: 'AND' | 'OR';
    rules: ListFilterRule[];
}

/** One extra datapoint of a row, with its live value. */
export interface ListFilterCandidate {
    id: string;
    label?: string;
    value: unknown;
    /** Last update, epoch ms — sorting by a timestamp reads it (utils/listSort). */
    ts?: number;
    /** Last change, epoch ms. */
    lc?: number;
}

/** Everything a filter may look at for one list row. */
export interface ListFilterRow {
    id: string;
    /** Rendered row name — what the free-text search matches on. */
    label?: string;
    /** Value of the row's main datapoint. */
    value: unknown;
    /** Last update of the main datapoint, epoch ms. */
    ts?: number;
    /** Last change of the main datapoint, epoch ms. */
    lc?: number;
    /** Extra datapoints of the second line (resolved, i.e. no template tokens left). */
    subs?: ListFilterCandidate[];
}

/** Options block both list widgets share for the filter feature. */
export interface ListFilterOptions {
    filterPresets?: ListFilterPreset[];
    /** Drop the built-in "Nur aktive" / "Nur inaktive" from the menu (presets only). */
    hideBuiltinFilters?: boolean;
    /** Hide the free-text field in the filter menu. */
    hideFilterSearch?: boolean;
    /** Placeholder of the free-text field. Default 'Suchen …'. */
    filterSearchPlaceholder?: string;
    /** Menu label of the built-in "active" mode. */
    filterActiveLabel?: string;
    /** Menu label of the built-in "inactive" mode. */
    filterInactiveLabel?: string;
}

export const BUILTIN_FILTER_MODES = ['all', 'active', 'inactive'] as const;

/** Operator table for the editor: label (translation key) plus whether a comparison value is needed. */
export const LIST_FILTER_OPERATORS: { value: ListFilterOperator; labelKey: TranslationKey; needsValue?: boolean }[] = [
    { value: 'active', labelKey: 'listFilter.op.active' },
    { value: 'inactive', labelKey: 'listFilter.op.inactive' },
    { value: '==', labelKey: 'listFilter.op.eq', needsValue: true },
    { value: '!=', labelKey: 'listFilter.op.ne', needsValue: true },
    { value: '>', labelKey: 'listFilter.op.gt', needsValue: true },
    { value: '>=', labelKey: 'listFilter.op.gte', needsValue: true },
    { value: '<', labelKey: 'listFilter.op.lt', needsValue: true },
    { value: '<=', labelKey: 'listFilter.op.lte', needsValue: true },
    { value: 'contains', labelKey: 'listFilter.op.contains', needsValue: true },
    { value: 'notContains', labelKey: 'listFilter.op.notContains', needsValue: true },
    { value: 'true', labelKey: 'listFilter.op.true' },
    { value: 'false', labelKey: 'listFilter.op.false' },
    { value: 'empty', labelKey: 'listFilter.op.empty' },
    { value: 'notEmpty', labelKey: 'listFilter.op.notEmpty' },
];

export function operatorNeedsValue(op: ListFilterOperator): boolean {
    return LIST_FILTER_OPERATORS.find((o) => o.value === op)?.needsValue === true;
}

/** Translation key of each source's name — the editor renders `t(SOURCE_LABEL_KEYS[source])`. */
export const SOURCE_LABEL_KEYS: Record<ListFilterSource, TranslationKey> = {
    main: 'listFilter.source.main',
    sub: 'listFilter.source.sub',
    both: 'listFilter.source.both',
    name: 'listFilter.source.name',
};

/** German source names (adapter side, tests). */
export const SOURCE_LABELS: Record<ListFilterSource, string> = {
    main: listFilterDe(SOURCE_LABEL_KEYS.main),
    sub: listFilterDe(SOURCE_LABEL_KEYS.sub),
    both: listFilterDe(SOURCE_LABEL_KEYS.both),
    name: listFilterDe(SOURCE_LABEL_KEYS.name),
};

/** Value as the search / the comparison sees it. */
function valueText(val: unknown): string {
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

function hasValue(val: unknown): boolean {
    return val !== null && val !== undefined && val !== '';
}

/**
 * Does this extra datapoint answer to `subKey`?
 *
 * Matched in order label → full id → last id segment, then a contains fallback, so
 * the same key works for a hand-picked datapoint of the static list and for a
 * `{{parent}}.BATTERY` template row of the dynamic one (which resolves per row).
 */
export function subMatchesKey(sub: ListFilterCandidate, subKey?: string): boolean {
    const key = (subKey ?? '').trim().toLowerCase();
    if (!key) return true;
    const label = (sub.label ?? '').toLowerCase();
    const id = (sub.id ?? '').toLowerCase();
    const last = id.split('.').pop() ?? '';
    if (label === key || id === key || last === key) return true;
    return id.endsWith(`.${key}`) || label.includes(key);
}

export const SUB_SORT_PREFIX = 'sub:';

/**
 * What a list sorts by. Beside name and value a key may point at a datapoint of
 * the second line (issue #572), written as `sub:<key>` — the key being the
 * datapoint's label or the last segment of its id, the same convention a filter
 * rule's `subKey` uses.
 */
export type ListSortKey = 'none' | 'label' | 'value' | `sub:${string}`;

/** The second-line key a sort setting points at, or null. */
export function sortSubKey(sortBy: string | undefined): string | null {
    return sortBy?.startsWith(SUB_SORT_PREFIX) ? sortBy.slice(SUB_SORT_PREFIX.length) : null;
}

/**
 * Live value of the second-line datapoint a sort key names, or null.
 *
 * The candidates are widened to `unknown` for the operator engine, but they always
 * come from an ioBroker state — the sort comparator needs that narrower type back.
 */
export function subValueByKey(subs: ListFilterCandidate[] | undefined, key: string): ioBrokerState['val'] {
    const hit = (subs ?? []).find((c) => subMatchesKey(c, key));
    return (hit ? hit.value : null) as ioBrokerState['val'];
}

/** Candidate values a rule compares against, in row order. */
function ruleCandidates(rule: ListFilterRule, row: ListFilterRow): unknown[] {
    const source = rule.source ?? 'main';
    // The name is the RENDERED one — both widgets pass getLabel(), so a `[[dp]]`
    // token in the name pattern is already resolved when a rule sees it.
    if (source === 'name') return [row.label ?? ''];
    const out: unknown[] = [];
    if (source === 'main' || source === 'both') out.push(row.value);
    if (source === 'sub' || source === 'both') {
        for (const sub of row.subs ?? []) if (subMatchesKey(sub, rule.subKey)) out.push(sub.value);
    }
    return out;
}

const EMPTY_DP_MAP = new Map<string, unknown>();

/** One rule against one row. */
export function ruleMatches(rule: ListFilterRule, row: ListFilterRow): boolean {
    if (!rule?.operator) return true;
    const candidates = ruleCandidates(rule, row);
    if (rule.operator === 'empty' || rule.operator === 'notEmpty') {
        // These two are ABOUT missing values, so an absent candidate is a result, not
        // a reason to skip: a row whose extra datapoint the device does not have is
        // exactly what "hat keinen Wert" is meant to find.
        if (!candidates.length) return rule.operator === 'empty';
        const test = (v: unknown) => (rule.operator === 'empty' ? !hasValue(v) : hasValue(v));
        return rule.every ? candidates.every(test) : candidates.some(test);
    }
    if (rule.operator === 'notContains') {
        // A negative rule is about ALL candidates: "no value of this row contains X".
        // `every` therefore has no meaning here, and a row with nothing to look at
        // passes — it cannot contain the text.
        const needle = (rule.value ?? '').toLowerCase();
        if (!needle) return true;
        return candidates.every((v) => !valueText(v).toLowerCase().includes(needle));
    }
    // Every other operator needs a value to compare. A null candidate is dropped
    // rather than compared: `!=` against a missing value would otherwise report
    // "true" for every dead datapoint and quietly fill the list with them.
    const usable = candidates.filter(hasValue);
    if (!usable.length) return false;
    const clause: ConditionClause = {
        datapoint: '',
        operator: rule.operator as ConditionOperator,
        value: rule.value ?? '',
        valueType: 'static',
    };
    const test = (v: unknown) => evaluateClause(clause, v, EMPTY_DP_MAP);
    return rule.every ? usable.every(test) : usable.some(test);
}

/** All rules of a preset against one row. An empty preset matches everything. */
export function presetMatches(preset: ListFilterPreset | undefined, row: ListFilterRow): boolean {
    const rules = (preset?.rules ?? []).filter((r) => !!r?.operator);
    if (!rules.length) return true;
    const results = rules.map((r) => ruleMatches(r, row));
    return (preset?.logic ?? 'AND') === 'OR' ? results.some(Boolean) : results.every(Boolean);
}

/**
 * The single entry point both widgets use: is this row visible under `mode`?
 *
 * `mode` is 'all' | 'active' | 'inactive' (built-ins) or a preset id. An unknown id
 * (preset deleted while a viewer still had it selected) falls back to showing the
 * row — better a stale filter than an empty widget.
 */
export function matchesFilterMode(
    mode: string | undefined,
    presets: ListFilterPreset[] | undefined,
    row: ListFilterRow,
): boolean {
    if (!mode || mode === 'all') return true;
    if (mode === 'active' || mode === 'inactive') {
        if (row.value === null || row.value === undefined) return false;
        const active = isActiveVal(row.value as never);
        return mode === 'active' ? active : !active;
    }
    const preset = presets?.find((p) => p.id === mode);
    if (!preset) return true;
    return presetMatches(preset, row);
}

/** Free-text search over the row name, its id and every value on the row. */
export function matchesSearch(row: ListFilterRow, term: string | undefined): boolean {
    const q = (term ?? '').trim().toLowerCase();
    if (!q) return true;
    const haystack = [row.label, row.id, valueText(row.value)];
    for (const sub of row.subs ?? []) haystack.push(sub.label, sub.id, valueText(sub.value));
    return haystack.some((h) => !!h && h.toLowerCase().includes(q));
}

// ── Filter menu ───────────────────────────────────────────────────────────────

export interface ListFilterChoice {
    key: string;
    label: string;
    icon?: string;
}

/** Entries of the header filter menu: the built-ins (unless hidden) plus the presets. */
export function buildFilterChoices(o: ListFilterOptions, t: Translate = listFilterDe): ListFilterChoice[] {
    const choices: ListFilterChoice[] = [{ key: 'all', label: t('common.all') }];
    if (!o.hideBuiltinFilters) {
        choices.push({ key: 'active', label: o.filterActiveLabel || t('listFilter.onlyActive') });
        choices.push({ key: 'inactive', label: o.filterInactiveLabel || t('listFilter.onlyInactive') });
    }
    for (const p of o.filterPresets ?? []) {
        if (p?.id) choices.push({ key: p.id, label: p.label || p.id, icon: p.icon });
    }
    return choices;
}

/** Menu label of the active mode — '' when it is 'all' or no longer exists. */
export function filterModeLabel(mode: string | undefined, choices: ListFilterChoice[]): string {
    if (!mode || mode === 'all') return '';
    return choices.find((c) => c.key === mode)?.label ?? '';
}

/** Message for a list that HAS entries but none of them pass the current filter. */
export function filterEmptyText(
    mode: string | undefined,
    search: string | undefined,
    label: string,
    t: Translate = listFilterDe,
): string {
    const q = (search ?? '').trim();
    if (q) return t('listFilter.empty.search', { q });
    if (mode === 'active') return t('listFilter.empty.allInactive');
    if (mode === 'inactive') return t('listFilter.empty.allActive');
    return label ? t('listFilter.empty.preset', { label }) : t('listFilter.empty.filter');
}

/**
 * Keeps a stored mode usable: a preset that was deleted (or a built-in that the
 * admin has since hidden) falls back to 'all' instead of filtering everything away.
 */
export function normalizeFilterMode(mode: string | undefined, choices: ListFilterChoice[]): string {
    if (!mode) return 'all';
    return choices.some((c) => c.key === mode) ? mode : 'all';
}

// ── Editor support ────────────────────────────────────────────────────────────

/**
 * Distinct values the configured datapoints currently hold, for the value dropdown
 * of the rule editor ("Auswahlset" instead of typing a literal). Sorted numerically
 * where possible and capped, since a list of 300 temperatures is not a choice.
 */
export function collectFilterValueOptions(
    rows: ListFilterRow[],
    source: ListFilterSource,
    subKey?: string,
    limit = 40,
): string[] {
    const seen = new Set<string>();
    for (const row of rows) {
        for (const val of ruleCandidates({ source, subKey, operator: '==' }, row)) {
            const text = valueText(val);
            if (text !== '') seen.add(text);
        }
    }
    return [...seen]
        .sort((a, b) => {
            const na = Number(a);
            const nb = Number(b);
            if (!isNaN(na) && !isNaN(nb)) return na - nb;
            return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
        })
        .slice(0, limit);
}

/** Keys offered for `subKey`: the labels / last segments of the known extra datapoints. */
export function collectSubKeyOptions(rows: ListFilterRow[]): { key: string; hint: string }[] {
    const map = new Map<string, string>();
    for (const row of rows) {
        for (const sub of row.subs ?? []) {
            const key = sub.label || sub.id.split('.').pop() || sub.id;
            if (!key || map.has(key)) continue;
            map.set(key, sub.id);
        }
    }
    return [...map].map(([key, hint]) => ({ key, hint }));
}

/** How many of `rows` a preset currently matches — the editor's live preview. */
export function countPresetMatches(preset: ListFilterPreset, rows: ListFilterRow[]): number {
    return rows.reduce((n, row) => (presetMatches(preset, row) ? n + 1 : n), 0);
}

let seq = 0;
/** Collision-free preset id. Prefixed so it can never clash with a built-in mode. */
export function newPresetId(): string {
    seq += 1;
    return `f${Date.now().toString(36)}${seq.toString(36)}`;
}
