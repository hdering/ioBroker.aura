/**
 * Conditions of a timer event (#1107): "07:00 shutters up — only if the terrace door
 * is closed". The adapter checks them at the moment of the event (main.js
 * _timerTickWidget) with this very code, bundled into lib/shared/auraShared.js, so
 * the widget and the scheduler agree on what a condition means.
 *
 * The clauses are those of the widget conditions (ClauseList): datapoint, operator,
 * value or second datapoint, AND / OR and brackets. `changed` never holds here —
 * an event is a moment, not a change. Instead a clause can ask how long ago the value
 * last changed (#1134): `unchangedFor` / `changedWithin`, value in minutes.
 */

import type { ConditionClause, TimerEvent } from '../types';
import { evaluateClause } from './conditionEval';
import { combineClauseHits } from './clauseLogic';

interface ConditionPayload {
    allowEventConditions?: boolean;
}

/**
 * The clauses that count for an event: none when the timer does not allow
 * conditions (as allowEventValue for the value) or the event has none. Rows
 * without a datapoint are left out — a row just added and never filled in must
 * not block the event.
 */
export function timerEventClauses(
    ev: Pick<TimerEvent, 'conditions'> | null | undefined,
    payload: ConditionPayload | null | undefined,
): ConditionClause[] {
    if (!payload || payload.allowEventConditions !== true) return [];
    const clauses = ev?.conditions?.clauses;
    if (!Array.isArray(clauses)) return [];
    return clauses.filter(
        (c) => !!c && typeof c.datapoint === 'string' && c.datapoint.trim() !== '' && typeof c.operator === 'string',
    );
}

/** Whether the event switches only under conditions. */
export function timerEventHasConditions(
    ev: Pick<TimerEvent, 'conditions'> | null | undefined,
    payload: ConditionPayload | null | undefined,
): boolean {
    return timerEventClauses(ev, payload).length > 0;
}

/** Every datapoint the conditions read: the clause datapoints and compared datapoints. */
export function timerConditionDps(clauses: readonly ConditionClause[]): string[] {
    const ids = new Set<string>();
    for (const c of clauses) {
        ids.add(c.datapoint.trim());
        if (c.valueType === 'datapoint' && typeof c.value === 'string' && c.value.trim()) ids.add(c.value.trim());
    }
    return [...ids];
}

/**
 * "Unchanged for at least N minutes" / "changed within the last N minutes" (#1134).
 * Null for every other operator; false without a usable number or a known change.
 */
function evaluateAge(
    clause: ConditionClause,
    values: Map<string, unknown>,
    changedAt: Map<string, number> | undefined,
    nowMs: number,
): boolean | null {
    if (clause.operator !== 'unchangedFor' && clause.operator !== 'changedWithin') return null;
    const raw = clause.valueType === 'datapoint' ? values.get(clause.value) : clause.value;
    const text = String(raw ?? '')
        .trim()
        .replace(',', '.');
    const minutes = text === '' ? NaN : Number(text);
    const lc = changedAt?.get(clause.datapoint);
    if (!Number.isFinite(minutes) || minutes < 0 || lc === undefined || !Number.isFinite(lc)) return false;
    const age = nowMs - lc;
    return clause.operator === 'unchangedFor' ? age >= minutes * 60000 : age <= minutes * 60000;
}

/**
 * Whether the conditions hold for these values (datapoint → value; a datapoint
 * that does not exist or has no value is missing or null and fails its clause).
 * No clauses = met. `changedAt` = last change per datapoint in ms (state.lc).
 */
export function timerConditionsMet(
    ev: Pick<TimerEvent, 'conditions'> | null | undefined,
    payload: ConditionPayload | null | undefined,
    values: Map<string, unknown>,
    changedAt?: Map<string, number>,
    nowMs: number = Date.now(),
): boolean {
    const clauses = timerEventClauses(ev, payload);
    if (!clauses.length) return true;
    const trimmed = clauses.map((c) => ({
        ...c,
        datapoint: c.datapoint.trim(),
        value: c.valueType === 'datapoint' && typeof c.value === 'string' ? c.value.trim() : c.value,
    }));
    // A datapoint without a value fails its clause whatever the operator — "!= open" on
    // a sensor that is gone must not count as "not open". When in doubt, no switching.
    const known = (id: string) => values.get(id) !== null && values.get(id) !== undefined;
    const hits = trimmed.map(
        (c) =>
            known(c.datapoint) &&
            (c.valueType !== 'datapoint' || known(c.value)) &&
            (evaluateAge(c, values, changedAt, nowMs) ?? evaluateClause(c, values.get(c.datapoint), values)),
    );
    return combineClauseHits(trimmed, hits, ev?.conditions?.logic === 'OR' ? 'OR' : 'AND');
}
