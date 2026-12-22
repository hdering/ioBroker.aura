/**
 * Live text of a widget's header items (issue #676) — see utils/headerItems for the
 * slots and sources. The frame calls this itself: a folded widget has no body that
 * could deliver its values, so every datapoint an item reads is subscribed here.
 * Nothing is subscribed while no item is visible, which is the case for virtually
 * every widget.
 */
import { useMemo } from 'react';
import { useTemplateStates } from './useTemplateValues';
import { useGlobalSettingsStore } from '../store/globalSettingsStore';
import { formatNum } from '../utils/formatValue';
import { renderTemplate } from '../utils/htmlTemplate';
import {
    LIST_VAR,
    conditionValues,
    dpItemTemplate,
    extraValueFor,
    extraValueText,
    headerConditionRefs,
    headerItemPlaceClasses,
    headerItemPasses,
    headerSourceCtx,
    fmtNumber,
    headerItemRefs,
    headerItemVisible,
    headerItems,
    itemUsesList,
    itemUsesOwn,
    itemUsesStatus,
    itemUsesTimer,
    timerHeaderRefs,
    listValues,
    ownValue,
    statusItemText,
    statusSeverityFor,
    statusSummaryCat,
    STATUS_LIGHTS_OFF,
    statusValueDefs,
    widgetItemText,
    type ListValues,
    type OwnValue,
    type ValueFormat,
} from '../utils/headerItems';
import { useWidgetValues } from '../store/widgetValuesStore';
import { useWidgetAction } from '../store/widgetActionsStore';
import { useTimerTargetMeta } from './useTimerTargetMeta';
import { NS } from '../utils/namespace';
import {
    TIMER_HEADER_KEYS,
    TIMER_HEADER_VAR,
    parseTimerRun,
    timerHeaderValue,
    timerRunIds,
    timerTargets,
    type TimerHeaderInput,
} from '../utils/timerStatus';
import { SEVERITY_COLOR } from '../utils/statusOverview';
import { useT } from '../i18n';
import type { WidgetHeaderSlot, WidgetConfig } from '../types';
import type { LucideIcon } from 'lucide-react';

export interface ResolvedHeaderItem {
    id: string;
    slot: WidgetHeaderSlot;
    /** Slot 'r1-center' beside a centred title: left or right of it. */
    titleSide?: 'before' | 'after';
    text: string;
    /** Source 'text': the text may hold HTML — the view sanitises it. */
    html?: boolean;
    /** Class naming the item by slot and position: 'aura-header-item-r1-right-0'. */
    placeClass?: string;
    icon?: string;
    iconSize?: number;
    iconColor?: string;
    textSize?: number;
    color?: string;
    /** Drawn as a pill with a background tinted in its colour. */
    chip?: boolean;
    /** Source 'action': the click-action icon, drawn as a button that runs the action. */
    action?: boolean;
    ActionIcon?: LucideIcon;
    /** A button with `text` as its label that runs this (status overview "Alle aus"). */
    onPress?: () => void;
}

const NONE: ResolvedHeaderItem[] = [];

/** Category names of the short texts — the same words the widget's sections use. */
const STATUS_CAT_LABEL = {
    battery: 'statusOverview.cat.battery',
    window: 'statusOverview.cat.window',
    light: 'statusOverview.cat.light',
    unreach: 'statusOverview.cat.unreach',
    alarm: 'statusOverview.cat.alarm',
    update: 'statusOverview.cat.update',
} as const;

/**
 * `active` false = the caller draws no header items right now; nothing is
 * subscribed then (the fold state decides which items are visible at all).
 */
export function useHeaderItems(
    config: WidgetConfig,
    collapsed: boolean,
    active = true,
    actionIcon?: LucideIcon,
): ResolvedHeaderItem[] {
    const t = useT();
    const { defaultDecimals, numberFormat } = useGlobalSettingsStore();
    const stored = config.options?.headerItems;
    const items = useMemo(
        () => (active ? headerItems(config.options).filter((i) => headerItemVisible(i, collapsed)) : []),
        // Only the item list and the fold state decide which items render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [stored, collapsed, active],
    );
    const entries = config.options?.entries;
    // Conditions (step 4) read the same sources as markers: own datapoint, list tokens.
    const ctx = useMemo(
        () => headerSourceCtx(config),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [config.datapoint, config.type, entries],
    );
    // Time-switch values (#1075): targets plus the adapter's lastRun / nextRun.
    const usesTimer = useMemo(() => items.some(itemUsesTimer), [items]);
    const targetDp = config.options?.targetDp;
    const extraTargetDps = config.options?.extraTargetDps;
    const stateBaseId = config.options?.stateBaseId;
    const timerRefs = useMemo(
        () => (usesTimer ? timerHeaderRefs(config, NS) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [usesTimer, config.type, targetDp, extraTargetDps, stateBaseId],
    );
    const refs = useMemo(
        () =>
            items.length
                ? [...new Set([...headerItemRefs(items, config), ...headerConditionRefs(items, ctx), ...timerRefs])]
                : [],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [items, config.datapoint, config.type, entries, ctx, timerRefs],
    );
    const states = useTemplateStates(refs);
    // Counts the widget body computed itself (status overview, #1011).
    const usesStatus = useMemo(() => items.some(itemUsesStatus), [items]);
    const status = useWidgetValues(config.id, usesStatus);
    // "Alle aus" only while the body offers it (mounted, tap-off on).
    const usesLightsOff = useMemo(
        () => items.some((i) => i.source === 'widget' && i.widgetValue === STATUS_LIGHTS_OFF),
        [items],
    );
    const lightsOff = useWidgetAction(config.id, STATUS_LIGHTS_OFF, usesLightsOff);
    const timerMeta = useTimerTargetMeta(usesTimer ? (timerTargets(config.options)[0] ?? '') : '', usesTimer);

    return useMemo(() => {
        if (!items.length) return NONE;
        const fmt: ValueFormat = {
            formatNum: (n, d) => formatNum(n, d, numberFormat),
            defaultDecimals,
        };
        const ownRef = config.datapoint?.trim();
        const own: OwnValue | null =
            ownRef && items.some(itemUsesOwn) ? ownValue(config, states[ownRef]?.val ?? null, fmt) : null;
        const list: ListValues | null = items.some(itemUsesList) ? listValues(config, states) : null;
        let timer: TimerHeaderInput | null = null;
        if (usesTimer) {
            const targets = timerTargets(config.options);
            const { lastRunId, lastSkipId, nextRunId } = timerRunIds(config.options, NS);
            const enabled = config.options?.enabled !== false;
            timer = {
                targetValues: targets.map((id) => states[id]?.val),
                primaryVal: targets[0] ? states[targets[0]]?.val : undefined,
                primaryLc: targets[0] ? (states[targets[0]]?.lc as number | undefined) : undefined,
                lastRun: lastRunId ? parseTimerRun(states[lastRunId]?.val) : null,
                lastSkip: lastSkipId ? parseTimerRun(states[lastSkipId]?.val) : null,
                // Like the body: no next switching while the master switch is off.
                nextRun: nextRunId && enabled ? parseTimerRun(states[nextRunId]?.val) : null,
                enabled,
                meta: timerMeta,
                t,
            };
        }

        const vars: Record<string, string> = {};
        const rawVars: Record<string, unknown> = {};
        if (own) {
            vars.dp = own.text;
            rawVars.dp = own.raw;
        }
        if (list) {
            for (const name of Object.values(LIST_VAR)) {
                const counted = name === 'count' || name === 'active';
                vars[name] = fmtNumber(list.raw[name], fmt, counted ? 0 : undefined);
                rawVars[name] = list.raw[name];
            }
        }
        if (timer) {
            for (const key of TIMER_HEADER_KEYS) {
                const text = timerHeaderValue(key, timer)?.text ?? '';
                vars[TIMER_HEADER_VAR[key]] = text;
                rawVars[TIMER_HEADER_VAR[key]] = text;
            }
        }
        if (usesStatus) {
            for (const { key, name } of statusValueDefs()) {
                const v = status?.[key] ?? null;
                vars[name] = fmtNumber(v, fmt, 0);
                rawVars[name] = v;
            }
        }
        const render = (template: string) =>
            renderTemplate(template, {
                vars,
                rawVars,
                resolve: (ref) => fmtNumber(states[ref]?.val ?? null, fmt),
                resolveRaw: (ref, field) => states[ref]?.[field] ?? null,
                ops: { formatNum: fmt.formatNum, decimals: defaultDecimals, t },
            });

        const places = headerItemPlaceClasses(headerItems(config.options));
        const values = items.some((i) => i.clauses?.length) ? conditionValues(states, ctx) : null;
        const out: ResolvedHeaderItem[] = [];
        for (const item of items) {
            // A condition that does not hold takes the item out entirely — no gap.
            if (values && !headerItemPasses(item, values, ctx)) continue;
            if (item.source === 'action') {
                out.push({
                    id: item.id,
                    slot: item.slot,
                    titleSide: item.titleSide,
                    text: '',
                    color: item.color,
                    placeClass: places.get(item.id),
                    action: true,
                    ActionIcon: actionIcon,
                });
                continue;
            }
            let text = '';
            // Automatic colour and symbol of a time-switch value; the item's own win.
            let autoColor: string | undefined;
            let autoIcon: string | undefined;
            if (item.source === 'widget' && item.widgetValue === STATUS_LIGHTS_OFF) {
                const on = status?.['status:light:hints'];
                if (!lightsOff || typeof on !== 'number' || on <= 0) continue;
                out.push({
                    id: item.id,
                    slot: item.slot,
                    titleSide: item.titleSide,
                    text: item.text || t('statusOverview.btn.allOff'),
                    placeClass: places.get(item.id),
                    icon: item.icon,
                    iconSize: item.iconSize,
                    iconColor: item.iconColor,
                    textSize: item.textSize,
                    color: item.color,
                    onPress: lightsOff,
                });
                continue;
            }
            const summaryCat = item.source === 'widget' ? statusSummaryCat(item.widgetValue) : null;
            if (summaryCat) {
                const n = status?.[`status:${summaryCat}:hints`];
                if (typeof n !== 'number' || n <= 0) continue;
                text =
                    summaryCat === 'window'
                        ? t('statusOverview.chip.open', { n })
                        : summaryCat === 'light'
                          ? t(n === 1 ? 'statusOverview.chip.lights.one' : 'statusOverview.chip.lights.other', { n })
                          : `${n} ${t(STATUS_CAT_LABEL[summaryCat])}`;
            } else if (item.source === 'widget' && timer && (item.widgetValue ?? '').startsWith('timer:')) {
                const v = timerHeaderValue(item.widgetValue ?? '', timer);
                if (!v) continue;
                text = v.text;
                autoColor = v.color;
                autoIcon = v.icon;
            } else if (item.source === 'dp') text = render(dpItemTemplate(item));
            else if (item.source === 'text') text = item.text ? render(item.text) : '';
            else {
                const extra = extraValueFor(item, config);
                text = (item.widgetValue ?? '').startsWith('status:')
                    ? statusItemText(item, status, fmt)
                    : extra
                      ? extraValueText(item, extra, states[extra.dp]?.val ?? null, fmt)
                      : widgetItemText(item, own, list, fmt);
            }
            // An item with nothing to say takes no room — no empty gap in the row.
            if (!text.trim() && !item.icon) continue;
            // A status hint count without its own colour takes the severity colour,
            // like the widget's own chip: green at none, orange, red when critical.
            let color = item.color || autoColor;
            const sevKey = !color && usesStatus ? statusSeverityFor(item) : null;
            if (sevKey) {
                const sev = status?.[sevKey];
                if (typeof sev === 'number')
                    color = sev >= 2 ? SEVERITY_COLOR.crit : sev === 1 ? SEVERITY_COLOR.warn : SEVERITY_COLOR.ok;
            }
            out.push({
                id: item.id,
                slot: item.slot,
                titleSide: item.titleSide,
                text,
                html: item.source === 'text',
                placeClass: places.get(item.id),
                icon: item.icon || autoIcon,
                iconSize: item.iconSize,
                iconColor: item.iconColor,
                textSize: item.textSize,
                color,
                chip: item.chip,
            });
        }
        return out;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        items,
        states,
        defaultDecimals,
        numberFormat,
        t,
        config.datapoint,
        config.options,
        actionIcon,
        ctx,
        usesStatus,
        status,
        usesTimer,
        timerMeta,
        lightsOff,
    ]);
}
