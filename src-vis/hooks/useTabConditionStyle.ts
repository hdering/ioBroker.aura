import { useState, useEffect, useMemo, useRef } from 'react';
import { useIoBroker } from './useIoBroker';
import { useConnectionStore } from '../store/connectionStore';
import { withClientIdConditions } from '../utils/clientIdToken';
import { splitDpRef, resolveDpValue } from '../utils/dpRef';
import { conditionHides } from '../utils/conditionEval';
import { evaluateConditionWithSource } from '../utils/conditionSources';
import type { WidgetCondition, ConditionStyle, ConditionElement } from '../types';
import { dpSpeedFactor, type NavEffect, type EffectSpeed, type ElementFx } from '../utils/condEffects';

/** The parts of an entry a rule can animate on their own: its label and its icon. */
export type NavPart = 'title' | 'icon';
const NAV_PARTS: NavPart[] = ['title', 'icon'];

/** An element effect of a nav rule — no own value, so the speed datapoint must be named. */
function navElementFx(el: ConditionElement, values: Map<string, unknown>): ElementFx | null {
    if (!el.effect || el.effect === 'none' || el.effect === 'flash') return null;
    const fx: ElementFx = { effect: el.effect, effectSpeed: el.effectSpeed };
    if (el.effectSpeed === 'dp') {
        const raw = el.effectSpeedDp ? values.get(el.effectSpeedDp) : undefined;
        fx.effectFactor = raw === undefined ? undefined : dpSpeedFactor(raw, el.effectSpeedMax);
    }
    if (el.effectColor) fx.effectColor = el.effectColor;
    if (el.effect === 'altText') fx.effectText = el.effectText ?? '';
    return fx;
}

function styleToTabVars(style: ConditionStyle): Record<string, string> {
    const v: Record<string, string> = {};
    if (style.accent) v['--tab-accent'] = style.accent;
    if (style.bg) v['--tab-bg'] = style.bg;
    if (style.border) v['--tab-border'] = style.border;
    // borderWidth / radius / opacity are widget-frame properties; a tab button has no
    // equivalent, so the editor hides those fields in the tab context instead of
    // emitting variables nothing reads.
    // Same precedence as the widget frame: an explicit ring colour, else whichever
    // colour the rule does set. Read only by the effect `border`.
    const ring = style.ringColor ?? style.border ?? style.accent;
    if (ring) v['--cond-ring'] = ring;
    if (style.textPrimary) v['--tab-text'] = style.textPrimary;
    if (style.textSecondary) v['--tab-text2'] = style.textSecondary;
    return v;
}

export interface TabConditionResult {
    cssVars: Record<string, string>;
    bold: boolean;
    italic: boolean;
    effect: NavEffect | null;
    effectSpeed?: EffectSpeed;
    /** Effects on the label (title) and the icon alone (#1065). */
    parts: Partial<Record<NavPart, ElementFx>>;
    hidden: boolean;
    /** Greyed out and not clickable while a rule with `disableWidget` matches (issue #889). */
    disabled: boolean;
}

const EMPTY_RESULT: TabConditionResult = {
    cssVars: {},
    bold: false,
    italic: false,
    effect: null,
    parts: {},
    hidden: false,
    disabled: false,
};

export function useTabConditionStyle(rawConditions?: WidgetCondition[]): TabConditionResult {
    // `{{clientId}}` in a rule stands for this device (#896).
    const clientId = useConnectionStore((s) => s.clientId);
    const conditions = useMemo(() => withClientIdConditions(rawConditions, clientId), [rawConditions, clientId]);
    const { subscribe, getState } = useIoBroker();
    const valuesRef = useRef<Map<string, unknown>>(new Map());
    const [result, setResult] = useState<TabConditionResult>(() => {
        if (!conditions?.length) return EMPTY_RESULT;
        const mayHide = conditions.some((c) => c.hideWidget);
        return mayHide ? { ...EMPTY_RESULT, hidden: true } : EMPTY_RESULT;
    });

    useEffect(() => {
        const conds = conditions ?? [];
        if (!conds.length) {
            setResult(EMPTY_RESULT);
            return;
        }

        const uniqueIds = [
            ...new Set(
                conds
                    .flatMap((c) =>
                        c.clauses.flatMap((cl) => {
                            const ids = [cl.datapoint];
                            if (cl.valueType === 'datapoint' && cl.value) ids.push(cl.value);
                            return ids;
                        }),
                    )
                    // A label / icon effect may take its speed from a datapoint.
                    .concat(
                        conds.flatMap((c) =>
                            NAV_PARTS.map((p) => c.elements?.[p]).flatMap((el) =>
                                el?.effectSpeed === 'dp' && el.effectSpeedDp ? [el.effectSpeedDp] : [],
                            ),
                        ),
                    )
                    .filter(Boolean),
            ),
        ];

        if (!uniqueIds.length) {
            setResult(EMPTY_RESULT);
            return;
        }

        const recompute = () => {
            const merged: Record<string, string> = {};
            let bold = false;
            let italic = false;
            let effect: NavEffect | null = null;
            let effectSpeed: EffectSpeed | undefined;
            const parts: Partial<Record<NavPart, ElementFx>> = {};
            let hidden = false;
            let disabled = false;

            for (const cond of conds) {
                // A tab has no main datapoint and no list, so it passes no source
                // context — but it must share the operator path with widgets and
                // badges, whose AND/OR default it otherwise contradicts.
                const matched = evaluateConditionWithSource(cond, valuesRef.current, undefined);
                if (matched) {
                    Object.assign(merged, styleToTabVars(cond.style));
                    if (cond.style.bold !== undefined) bold = cond.style.bold;
                    if (cond.style.italic !== undefined) italic = cond.style.italic;
                    if (cond.effect && cond.effect !== 'none') {
                        effect = cond.effect;
                        effectSpeed = cond.effectSpeed;
                    }
                    for (const p of NAV_PARTS) {
                        const el = cond.elements?.[p];
                        const fx = el && navElementFx(el, valuesRef.current);
                        if (fx) parts[p] = fx;
                    }
                    if (cond.disableWidget) disabled = true;
                }
                if (conditionHides(cond, matched)) hidden = true;
            }
            setResult((prev) => {
                if (
                    prev.effect === effect &&
                    prev.effectSpeed === effectSpeed &&
                    prev.bold === bold &&
                    prev.italic === italic &&
                    prev.hidden === hidden &&
                    prev.disabled === disabled &&
                    JSON.stringify(prev.parts) === JSON.stringify(parts) &&
                    JSON.stringify(prev.cssVars) === JSON.stringify(merged)
                )
                    return prev;
                return { cssVars: merged, bold, italic, effect, effectSpeed, parts, hidden, disabled };
            });
        };

        const unsubscribers = uniqueIds.map((ref) => {
            // Socket uses the bare state ID; values are keyed by the full ref (incl. JSON path).
            const { id, path } = splitDpRef(ref);
            getState(id).then((state) => {
                if (state !== null) {
                    valuesRef.current.set(ref, resolveDpValue(state.val, path));
                    recompute();
                }
            });
            return subscribe(id, (state) => {
                valuesRef.current.set(ref, resolveDpValue(state?.val, path));
                recompute();
            });
        });

        recompute();
        return () => unsubscribers.forEach((fn) => fn());
    }, [conditions, subscribe, getState]);

    return result;
}
