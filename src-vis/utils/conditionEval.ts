import { isActiveVal } from './groupTargets';
import { combineClauseHits } from './clauseLogic';
import type { WidgetCondition, ConditionClause } from '../types';

// Shared condition-evaluation logic. Used by useConditionStyle (widgets),
// useTabConditionStyle (tabs) and useBadges (badge visibility) so the operator
// semantics stay identical across all three.

/**
 * Token that stands for the element's own value — the widget's main datapoint, a
 * cell's own DP, a list row's DP. Lives here, in the leaf module, so the pure
 * evaluation side can be used without pulling in the value-source machinery (which
 * reaches the settings store through formatValue).
 */
export const OWN_DP_TOKEN = '{dp}';

export function evaluateClause(clause: ConditionClause, raw: unknown, values: Map<string, unknown>): boolean {
    const str = String(raw ?? '');
    const num = Number(raw);

    // Resolve the comparison value: static string vs second datapoint
    const isDpCompare = clause.valueType === 'datapoint';
    const cmpRaw: unknown = isDpCompare ? (values.get(clause.value) ?? null) : clause.value;
    const cmpStr = isDpCompare ? String(cmpRaw ?? '') : clause.value;
    const cmpNum = Number(cmpRaw);

    switch (clause.operator) {
        case '==':
            return str === cmpStr;
        case '!=':
            return str !== cmpStr;
        case '>':
            return !isNaN(num) && !isNaN(cmpNum) && num > cmpNum;
        case '>=':
            return !isNaN(num) && !isNaN(cmpNum) && num >= cmpNum;
        case '<':
            return !isNaN(num) && !isNaN(cmpNum) && num < cmpNum;
        case '<=':
            return !isNaN(num) && !isNaN(cmpNum) && num <= cmpNum;
        case 'true':
            return raw === true || raw === 1 || str === 'true' || str === '1';
        case 'false':
            return raw === false || raw === 0 || str === 'false' || str === '0';
        case 'active':
            return isActiveVal(raw as never);
        case 'inactive':
            return !isActiveVal(raw as never);
        case 'contains':
            return str.includes(cmpStr);
        case 'changed':
            // Needs the set of just-changed refs, which only evaluateClauseWithSource
            // receives. Plain callers (badges, cell rules, DP popup triggers) have no
            // change tracking, so the clause simply never matches there.
            return false;
        case 'unchangedFor':
        case 'changedWithin':
            // Need the moment of the last change, which only timerConditionsMet has (#1134).
            return false;
        default:
            return false;
    }
}

export function evaluateCondition(cond: WidgetCondition, values: Map<string, unknown>): boolean {
    if (!cond.clauses.length) return false;
    const results = cond.clauses.map((c) => evaluateClause(c, values.get(c.datapoint) ?? null, values));
    return combineClauseHits(cond.clauses, results, cond.logic ?? 'AND');
}

// Whether a condition's visibility control currently wants the widget/tab hidden.
// `hideWidget` gates the whole feature; `visibilityMode` picks the polarity:
//   'hideOnMatch' (default) — hide when the condition is true
//   'showOnMatch'           — show only when true, i.e. hide while it is false
export function conditionHides(cond: WidgetCondition, matched: boolean): boolean {
    if (!cond.hideWidget) return false;
    return cond.visibilityMode === 'showOnMatch' ? !matched : matched;
}
