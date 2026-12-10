import { dpVarMap, subAll } from './popupPlaceholders';
import { isResolvedDpId } from './subDpTemplate';
import { evaluateClause, OWN_DP_TOKEN } from './conditionEval';
import { combineClauseHits } from './clauseLogic';
import type { ElementConditionRule, ElementConditionTarget } from '../types';
import {
    dpSpeedFactor,
    elementAnimation,
    elementFxStyle,
    flashPhase,
    type ElementEffect,
    type ElementSpeed,
} from './condEffects';

/**
 * Conditional formatting for the rows of a list (issue #572).
 *
 * A list row is not one element but four — icon, name, value and the row itself —
 * so a rule names its `target`. Everything else is the machinery the custom-grid
 * cells already use: the same clause operators, the same "later rule wins per
 * field" merge.
 *
 * Two placeholder syntaxes meet here and mean different things. Keeping them apart
 * is the whole point of this module:
 *
 *   {dp}            the row's own VALUE      (conditionSources, single braces)
 *   {{parent}}.X    a neighbour DP's ID      (subDpTemplate, double braces)
 *
 * The second is what makes one rule work for 40 discovered thermostats: the clause
 * datapoint is resolved per row, exactly like the second line's template.
 */

export interface ElementCondResult {
    color?: string;
    bg?: string;
    bold?: boolean;
    italic?: boolean;
    icon?: string;
    iconColor?: string;
    iconSize?: number;
    /** Text size in px; undefined = the size the row renders the part at. */
    fontSize?: number;
    text?: string;
    effect?: ElementEffect;
    effectSpeed?: ElementSpeed;
    /** Speed `dp`: the duration factor the datapoint resolved to (0 = stands still). */
    effectFactor?: number;
    /** Flash: 0 = no change seen, 1/2 alternate per change (see condEffects.flashPhase). */
    effectPhase?: number;
    effectColor?: string;
    effectText?: string;
    hide?: boolean;
    /** Greyed out and not operable (issue #889) — only read on 'row' and 'value'. */
    disable?: boolean;
}

/** Merged effects per target. Absent target = no rule painted that part. */
export type RowCondResult = Partial<Record<ElementConditionTarget, ElementCondResult>>;

export const EMPTY_ROW_COND: RowCondResult = {};

/** Every target a rule can name — drives the editor's target select. */
export const ELEMENT_TARGETS: ElementConditionTarget[] = ['row', 'name', 'value', 'icon'];

/** '{dp}', an empty field and the element's own DP all mean "its own value". */
export function isOwnRef(ref: string | undefined, ownDp: string): boolean {
    return !ref || ref === OWN_DP_TOKEN || ref === ownDp;
}

/**
 * Resolve `{{parent}}` / `{{dp}}` / `{{name}}` in every clause of every rule against
 * one row's datapoint.
 *
 * A rule whose clause still holds an unresolved token is dropped for this row: a
 * top-level datapoint has no parent strang to answer `{{parent}}`, and silently
 * comparing against the literal string would paint rows at random. Rules without
 * tokens are returned unchanged, identity included, so a list without templates
 * costs nothing.
 */
export function resolveRuleRefs(rules: ElementConditionRule[] | undefined, rowDpId: string): ElementConditionRule[] {
    if (!rules?.length) return [];
    const map = dpVarMap(rowDpId);
    const out: ElementConditionRule[] = [];
    for (const rule of rules) {
        const clauses = rule.clauses ?? [];
        if (!clauses.length) continue;
        let changed = false;
        let dropped = false;
        const next = clauses.map((cl) => {
            const dp = subAll(cl.datapoint ?? '', map);
            const isDpValue = cl.valueType === 'datapoint';
            const val = isDpValue ? subAll(cl.value ?? '', map) : cl.value;
            if (dp && !isResolvedDpId(dp)) dropped = true;
            if (isDpValue && val && !isResolvedDpId(val)) dropped = true;
            if (dp === cl.datapoint && val === cl.value) return cl;
            changed = true;
            return { ...cl, datapoint: dp, value: val };
        });
        // The speed datapoint resolves like a clause one — a fan per row reads its own level.
        let speedDp = rule.effectSpeedDp;
        if (rule.effectSpeed === 'dp' && speedDp) {
            const r = subAll(speedDp, map);
            if (!isResolvedDpId(r)) dropped = true;
            if (r !== speedDp) {
                changed = true;
                speedDp = r;
            }
        }
        if (dropped) continue;
        out.push(changed ? { ...rule, clauses: next, effectSpeedDp: speedDp } : rule);
    }
    return out;
}

/** Clause refs that are not the row's own value and therefore need a subscription. */
export function ruleForeignRefs(rules: ElementConditionRule[], ownDp: string): string[] {
    const set = new Set<string>();
    for (const rule of rules) {
        for (const cl of rule.clauses ?? []) {
            if (!isOwnRef(cl.datapoint, ownDp)) set.add(cl.datapoint);
            if (cl.valueType === 'datapoint' && !isOwnRef(cl.value, ownDp)) set.add(cl.value);
        }
        if (rule.effectSpeed === 'dp' && !isOwnRef(rule.effectSpeedDp, ownDp)) set.add(rule.effectSpeedDp!);
    }
    set.delete('');
    return [...set];
}

/** The duration factor of a rule with speed `dp` — empty / {dp} reads the element's own value. */
export function ruleSpeedFactor(
    rule: Pick<ElementConditionRule, 'effectSpeed' | 'effectSpeedDp' | 'effectSpeedMax'>,
    ownDp: string,
    ownValue: unknown,
    values: Map<string, unknown>,
): number | undefined {
    if (rule.effectSpeed !== 'dp') return undefined;
    const ref = rule.effectSpeedDp;
    const raw = isOwnRef(ref, ownDp) ? ownValue : values.get(ref!);
    return raw === undefined ? undefined : dpSpeedFactor(raw, rule.effectSpeedMax);
}

function applyEffects(
    into: ElementCondResult,
    rule: ElementConditionRule,
    ownDp: string,
    ownValue: unknown,
    values: Map<string, unknown>,
): void {
    if (rule.color) into.color = rule.color;
    if (rule.bg) into.bg = rule.bg;
    if (rule.bold !== undefined) into.bold = rule.bold;
    if (rule.italic !== undefined) into.italic = rule.italic;
    if (rule.icon) into.icon = rule.icon;
    if (rule.iconColor) into.iconColor = rule.iconColor;
    if (rule.iconSize !== undefined) into.iconSize = rule.iconSize;
    if (rule.fontSize !== undefined) into.fontSize = rule.fontSize;
    if (rule.text !== undefined && rule.text !== '') into.text = rule.text;
    // Speed belongs to the effect it came with — a later rule's effect brings its own.
    if (rule.effect && rule.effect !== 'none') {
        into.effect = rule.effect;
        into.effectSpeed = rule.effectSpeed;
        into.effectFactor = ruleSpeedFactor(rule, ownDp, ownValue, values);
        into.effectPhase = rule.effect === 'flash' ? flashPhase(ownDp, ownValue) : undefined;
        into.effectColor = rule.effectColor || undefined;
        into.effectText = rule.effect === 'altText' ? (rule.effectText ?? '') : undefined;
    }
    // Hiding is absorbing — a later rule never brings the element back.
    if (rule.hide) into.hide = true;
    // So is disabling: one rule that locks the element keeps it locked.
    if (rule.disable) into.disable = true;
}

/** Does this one rule match for this element? The clause engine of a row rule,
 *  shared by the style verdict and the "send a message" effect. */
export function ruleMatches(
    rule: ElementConditionRule,
    ownDp: string,
    ownValue: unknown,
    values: Map<string, unknown>,
): boolean {
    const clauses = rule.clauses ?? [];
    if (!clauses.length) return false;
    const hits = clauses.map((cl) => {
        const raw = isOwnRef(cl.datapoint, ownDp) ? ownValue : values.get(cl.datapoint);
        // A compare value pointing back at the element's own datapoint has to be
        // resolved here as well — `values` holds only the foreign ones.
        const clause =
            cl.valueType === 'datapoint' && isOwnRef(cl.value, ownDp)
                ? { ...cl, valueType: 'static' as const, value: String(ownValue ?? '') }
                : cl;
        return evaluateClause(clause, raw, values);
    });
    return combineClauseHits(clauses, hits, rule.logic ?? 'AND');
}

/**
 * The rules with a "send a message" effect that currently match this element
 * (issue #605). Kept apart from evalRowRules because it is not a style verdict but
 * an event source: the caller compares it against the previous evaluation and
 * sends on the rising edge, per element — one row, one message.
 */
export function matchingNotifyRules(
    rules: ElementConditionRule[],
    ownDp: string,
    ownValue: unknown,
    values: Map<string, unknown>,
): ElementConditionRule[] {
    return rules.filter((r) => r.notify && ruleMatches(r, ownDp, ownValue, values));
}

/**
 * Evaluate a row's rules and merge the effects of every match.
 *
 * `rules` is the already-resolved concatenation of the list-wide rules and the
 * entry's own ones, in that order — so the entry wins, per field, simply by coming
 * later. The result keeps the targets apart; partOf() is what layers a row-level
 * effect under a part-specific one at render time.
 */
export function evalRowRules(
    rules: ElementConditionRule[],
    ownDp: string,
    ownValue: unknown,
    values: Map<string, unknown>,
): RowCondResult {
    const out: RowCondResult = {};
    let any = false;
    for (const rule of rules) {
        if (!(rule.clauses ?? []).length) continue;
        if (!ruleMatches(rule, ownDp, ownValue, values)) continue;
        any = true;
        const target = rule.target ?? 'row';
        applyEffects((out[target] ??= {}), rule, ownDp, ownValue, values);
    }
    return any ? out : EMPTY_ROW_COND;
}

/**
 * The effect that applies to one part of the row: what the row-level rules said,
 * overlaid with what the part-specific ones said.
 *
 * `bg`, `hide` and `disable` are deliberately NOT inherited from the row — a row
 * background is the row's, and hiding the row is not hiding its name. A disabled
 * row is locked as a whole by its wrapper (rowDisabled).
 */
export function partOf(
    res: RowCondResult | undefined,
    target: Exclude<ElementConditionTarget, 'row'>,
): ElementCondResult {
    if (!res) return {};
    const row = res.row;
    const own = res[target];
    if (!row && !own) return {};
    if (!row) return own!;
    const base: ElementCondResult = {
        color: row.color,
        bold: row.bold,
        italic: row.italic,
        fontSize: row.fontSize,
        effect: row.effect,
        effectSpeed: row.effectSpeed,
        effectFactor: row.effectFactor,
        effectPhase: row.effectPhase,
        effectColor: row.effectColor,
        effectText: row.effectText,
        ...(target === 'icon' ? { icon: row.icon, iconColor: row.iconColor, iconSize: row.iconSize } : null),
    };
    return own ? withOwnSpeed({ ...base, ...stripUndefined(own) }, own) : base;
}

/**
 * The effect on an element that is NOT a four-part row but a single value — a
 * second-line datapoint. Its editor offers no target select, so every rule lands
 * under 'row'; reading it through partOf() would silently drop exactly the two
 * things partOf() keeps away from a row's parts: the icon and `hide`. An explicit
 * 'value' rule still wins, should one ever reach here.
 */
export function elementOf(res: RowCondResult | undefined): ElementCondResult {
    if (!res) return {};
    const row = res.row;
    const own = res.value;
    if (!row) return own ?? {};
    return own ? withOwnSpeed({ ...row, ...stripUndefined(own) }, own) : row;
}

/** An effect of the part keeps its own speed — "normal" (undefined) must not inherit the row's. */
function withOwnSpeed(merged: ElementCondResult, own: ElementCondResult): ElementCondResult {
    if (own.effect) {
        merged.effectSpeed = own.effectSpeed;
        merged.effectFactor = own.effectFactor;
        merged.effectPhase = own.effectPhase;
        merged.effectColor = own.effectColor;
        merged.effectText = own.effectText;
    }
    return merged;
}

function stripUndefined(o: ElementCondResult): ElementCondResult {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
    return out as ElementCondResult;
}

/**
 * The inline animation an element effect produces. Inline rather than a class:
 * every render site already spreads a style object for the colour, so this rides
 * along instead of threading a className through a dozen components.
 */
export function condAnimation(part: ElementCondResult | undefined): string | undefined {
    return elementAnimation(part?.effect, part?.effectSpeed, part?.effectFactor, part?.effectPhase);
}

/**
 * The full inline style of an element effect — the animation plus the variables
 * its keyframes read (effect colour, alternating text). Spread into the element's
 * style object: `style={{ color, ...condFx(part) }}`.
 */
export function condFx(part: ElementCondResult | undefined): Record<string, string> {
    return elementFxStyle(part);
}

/**
 * The inline text style a rule paints on one part of a row — weight, slant, size
 * and the effect animation. Shared so every value rendering gets the same set: a
 * pill (labelled boolean, sensor role, state map, contact) has to answer a rule
 * exactly like a plain number does, and each of those used to build its own style
 * object and quietly forget one of the four.
 */
export function condTextStyle(
    part: ElementCondResult | undefined,
    /** Size in px when no rule sets one — the row's or the list's own setting. */
    baseFontSize?: number,
): {
    fontWeight?: number;
    fontStyle?: 'italic';
    fontSize?: number;
    animation?: string;
} {
    return {
        fontWeight: part?.bold ? 700 : undefined,
        fontStyle: part?.italic ? 'italic' : undefined,
        fontSize: part?.fontSize ?? (baseFontSize && baseFontSize > 0 ? baseFontSize : undefined),
        ...condFx(part),
    };
}

/** True when any rule hides the whole row. */
export function rowHidden(res: RowCondResult | undefined): boolean {
    return !!res?.row?.hide;
}

/** True when any rule disables the whole row (issue #889). */
export function rowDisabled(res: RowCondResult | undefined): boolean {
    return !!res?.row?.disable;
}
