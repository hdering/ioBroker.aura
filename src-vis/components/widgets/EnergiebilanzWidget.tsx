/**
 * EnergiebilanzWidget — an arbitrary number of vertical 100%-stacked bars, each fed by an
 * arbitrary number of ioBroker datapoints. Every bar segment is sized by its share of that
 * bar's total and labelled with a percentage; a per-bar legend lists icon + aggregated value.
 *
 * Values are aggregated over a shared time window via a history adapter (see
 * `useEnergyBalanceValues`), matching the "Diagramm (erweitert)" data model. The two-sided
 * Produktion/Verbrauch reference layout is simply the N=2 case (legendSide left + right).
 */
import { useCallback, useMemo, useRef, useState, type CSSProperties, type RefCallback } from 'react';
import { PieChart as PieChartIcon } from 'lucide-react';
import type { WidgetConfig, WidgetProps } from '../../types';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useBoundTexts } from '../../hooks/useBoundTexts';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { formatNum, type NumberFormat } from '../../utils/formatValue';
import { autoScaleUnit, autoUnitDecimals } from '../../utils/valueTransform';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { lucidePascalToIconify } from '../../utils/iconifyLoader';
import { chartRangeLabel } from '../../hooks/useChartHistory';
import type { EChartTimeRange } from '../../hooks/useMultiSeriesData';
import { useEnergyBalanceValues, type EnergyEntry } from '../../hooks/useEnergyBalanceValues';
import { AuraIcon } from '../common/AuraIcon';
import { useT, t as tr } from '../../i18n';
import { parseRangeChips, rangeKey, rangeLabel, type RangeChip, type RangeUnit } from '../../utils/rangeChips';
import { useChartNav } from '../../hooks/useChartNav';
import {
    ChartControlsRow,
    ChartNavBar,
    chartControlCls,
    chartControlGap,
    chartControlSize,
    chartControlsBelow,
} from './ChartNavBar';
import { useScaledPx } from '../../contexts/UiScaleContext';

/** Presets offered by the frontend range selector (custom handled separately). */
const PRESET_RANGES: EChartTimeRange[] = ['1h', '6h', '24h', '7d', '30d'];
/** Full ordered set of frontend-selectable ranges (used to normalise the config list). `1y` is
 *  offered but not on by default, so existing widgets do not grow a chip (issue #871). */
const FRONTEND_RANGES: EChartTimeRange[] = ['1h', '6h', '24h', '7d', '30d', '1y', 'custom'];

// ── Types ─────────────────────────────────────────────────────────────────────

export interface EnergyBar {
    id: string;
    title?: string; // Heading above the group, next to its total. Bindings allowed (`{dp;date(DD.MM.)}`, issue #919).
    /** The datapoints of this group; each becomes one segment sized by its share of the group's total. */
    entries: EnergyEntry[];
    /** Where this bar's legend sits relative to the bar. Default 'below'. */
    legendSide?: 'left' | 'right' | 'below' | 'top';
    /** Datapoint holding this group's 100 % reference (a budget, a prepayment, a tank size). */
    totalDatapoint?: string;
    /** Static 100 % reference, in the unit the entries are shown in (after their valueFactor); used only when `totalDatapoint` is empty. */
    totalValue?: number;
    /** Preset picked in the ƒx dialog of `totalDatapoint`; only remembers the choice. */
    totalValueTransform?: string;
    /** Converts `totalDatapoint` into the unit the entries are shown in: raw × totalValueFactor + totalValueOffset (e.g. 0.001 for a reference in Wh next to kWh entries). */
    totalValueFactor?: number;
    /** Added after totalValueFactor. */
    totalValueOffset?: number;
    /** Label of the unused remainder in the legend. Default 'Rest'. Bindings allowed (issue #919). */
    restLabel?: string;
    /** Colour of the remainder segment. Default REST_COLOR. */
    restColor?: string;
    /** Show the unused remainder as its own segment. Default true. */
    showRest?: boolean;
    /** Swap the entry colours for `overColor` once the reference is used up. Default false. */
    overActive?: boolean;
    /** Share of the reference (in %) from which the warning colour applies. Default 100. */
    overThreshold?: number;
    /** Warning colour of the entries past the threshold. Default OVER_COLOR. */
    overColor?: string;
}

/** What each legend row shows. Default 'icon-value'. */
export type LegendFormat = 'value' | 'icon-value' | 'label' | 'label-value' | 'icon-label-value';

export interface EnergyBalanceOptions {
    bars: EnergyBar[];
    /** Visual style of each bar's composition. Default 'bars' (100%-stacked bar). */
    chartStyle?: 'bars' | 'pie' | 'donut';
    /** Width of each stacked bar in px (only for chartStyle 'bars'). Default 46. */
    barWidth?: number;
    /**
     * Where the first entry sits in the stack (only for chartStyle 'bars'). Default 'down' —
     * first entry on top, so a configured reference puts its "Rest" at the bottom. 'up'
     * stacks from the bottom instead, which reads like a filling tank.
     */
    barDirection?: 'down' | 'up';
    /** Max diameter of the pie/donut in px (only for chartStyle 'pie'/'donut'). Default 160. */
    pieSize?: number;
    /** Default unit shown after each value + total (per-entry unit overrides). */
    unit?: string;
    decimals?: number;
    numberFormat?: NumberFormat;
    /** Move every value and total along its unit's prefix ladder (850 Wh, 1.25 kWh, 3.4 MWh). Default false. */
    valueAutoUnit?: boolean;
    /** With `valueAutoUnit`: decimals once a value sits above the smallest unit of its ladder; unset = the normal decimals. */
    valueAutoUnitDecimals?: number;
    range?: EChartTimeRange;
    rangeCustomValue?: number;
    /** Unit of the own range: m, h, d, w, M (calendar months), y (calendar years). */
    rangeCustomUnit?: RangeUnit;
    /** Own range chips (`"1M"`, `"3M=Quartal"`, `"12M"`) — replace visibleRanges, like the advanced chart. */
    rangeChips?: string[];
    /** Paging ‹ › ⇥ 📅 through the active range (issue #871). */
    dayNav?: boolean;
    /** Open on the current window instead of the rolling one. Needs dayNav. */
    dayNavDefault?: boolean;
    /** The picked date is the window's 'end' (default) or 'start'. */
    navAnchor?: 'end' | 'start';
    /** Link group: charts with the same name share range and date. */
    navGroup?: string;
    navGroupMode?: 'all' | 'date';
    /** Date datapoint (read + write). */
    navDateDp?: string;
    /** End of a free range (read + write) — makes navDateDp the start (#931). */
    navEndDp?: string;
    /** The date button picks a free range from–to (#931). */
    navFreeRange?: boolean;
    /** Minutes without use after which the chart returns to its configured range (#932). */
    navIdleReset?: number;
    /** Range datapoint (read + write). */
    navRangeDp?: string;
    /** Command datapoint: prev, next, today, now. */
    navCommandDp?: string;
    /** Which presets the frontend range selector offers (default: all presets). */
    visibleRanges?: EChartTimeRange[];
    /** Hide the frontend range selector and pin the configured range. Default false. */
    lockRange?: boolean;
    /** Size of the range chips. Default 'sm'. */
    rangeChipSize?: 'sm' | 'md' | 'lg';
    /** Range chips above ('top', default) or below the chart. */
    rangeChipPosition?: 'top' | 'bottom';
    /** Size of the paging bar. Default 'sm'. */
    navSize?: 'sm' | 'md' | 'lg';
    /** Paging bar above ('top', default) or below the chart. */
    navPosition?: 'top' | 'bottom';
    showTitle?: boolean;
    /** Per-bar title + total above each bar. Default true. */
    showBarTitles?: boolean;
    /** Horizontal alignment of the per-bar title + total. Default 'center'. */
    barTitleAlign?: 'left' | 'center' | 'right';
    showTotals?: boolean;
    showPercent?: boolean;
    /** Show each entry's icon inside its bar segment / pie slice, next to the percentage. Default false. */
    showSegmentIcon?: boolean;
    /** Pull the percentage of pie/donut slices too small for an inside label outside on a leader line. Default true. */
    showOutsidePercent?: boolean;
    showLegend?: boolean;
    /** Legend position for all bars. Falls back to each bar's own `legendSide`, then 'below'. */
    legendSide?: 'left' | 'right' | 'below' | 'top';
    /** Horizontal text alignment of the legend rows. Defaults to the side (below → center, right → right, else left). */
    legendAlign?: 'left' | 'center' | 'right';
    legendFormat?: LegendFormat;
    /** Font size of the group title in px. Empty = 12. */
    barTitleFontSize?: number;
    /** Font size of the group total in px. Empty = 14. */
    totalFontSize?: number;
    /** Font size of the legend rows in px (icons scale along). Empty = 12. */
    legendFontSize?: number;
    /** Font size of the percentages in the segments/slices in px. Empty = 11. */
    percentFontSize?: number;
    /** Shared "Darstellung" appearance controls (written by the general config section). */
    icon?: string;
    showIcon?: boolean;
    iconSize?: number;
    titleAlign?: 'left' | 'center' | 'right';
}

const DEFAULT_COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];

/** Fallback colour of the "Rest" segment - readable on both themes without any config. */
export const REST_COLOR = '#94a3b8';
/** Fallback warning colour once a group reaches its reference (#607). */
export const OVER_COLOR = '#ef4444';
/** Synthetic entry ids: one per group for its reference datapoint and its remainder. */
const targetEntryId = (barId: string) => `__target-${barId}`;
const restEntryId = (barId: string) => `__rest-${barId}`;

function toIconifyId(name: string): string {
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

/** Representative sample bars shown in the editor before anything is configured. */
const SAMPLE_BARS: EnergyBar[] = [
    {
        id: 'sample-l',
        get title() {
            return tr('energyBalance.sample.production');
        },
        legendSide: 'left',
        entries: [
            { id: 's-pv', datapointId: '', icon: 'Sun', color: '#22c55e' },
            { id: 's-bat', datapointId: '', icon: 'BatteryCharging', color: '#3b82f6' },
            { id: 's-grid', datapointId: '', icon: 'Zap', color: '#f59e0b' },
        ],
    },
    {
        id: 'sample-r',
        get title() {
            return tr('energyBalance.sample.consumption');
        },
        legendSide: 'right',
        entries: [
            { id: 's-grid2', datapointId: '', icon: 'Zap', color: '#f59e0b' },
            { id: 's-car', datapointId: '', icon: 'Car', color: '#3b82f6' },
            { id: 's-home', datapointId: '', icon: 'House', color: '#22c55e' },
        ],
    },
];
const SAMPLE_VALUES: Record<string, number> = {
    's-pv': 11.11,
    's-bat': 6.51,
    's-grid': 10.36,
    's-grid2': 1.47,
    's-car': 4.9,
    's-home': 17.62,
};

interface Computed {
    entry: EnergyEntry;
    color: string;
    value: number; // null → 0 for sizing
    percent: number; // 0..100
}

const NO_BARS: EnergyBar[] = [];

/**
 * The bars with bindings in their texts resolved (issue #919): group title, entry labels and the
 * remainder's label, e.g. `{…day1.date;date(DD.MM.)}`. Texts whose datapoints have not arrived
 * yet read empty (the remainder falls back to 'Rest'). The labels are not part of the value
 * hook's fetch key, so a new label never re-queries the history.
 */
function useBoundBars(bars: EnergyBar[], config: WidgetConfig): EnergyBar[] {
    // Flat list per bar: [title, restLabel, ...entry labels].
    const texts = bars.flatMap((b) => [b.title, b.restLabel, ...(b.entries ?? []).map((e) => e.label)]);
    const resolved = useBoundTexts(texts, config, () => undefined);
    return useMemo(() => {
        if (resolved.every((r, i) => r === texts[i])) return bars;
        let k = 0;
        return bars.map((b) => {
            const title = resolved[k++];
            const restLabel = resolved[k++];
            const entries = (b.entries ?? []).map((e) => ({ ...e, label: resolved[k++] }));
            return { ...b, title, restLabel, entries };
        });
        // `texts` is derived from `bars`.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bars, resolved]);
}

export function EnergiebilanzWidget({ config, editMode }: WidgetProps) {
    const t = useT();
    const { subscribe, connected } = useIoBroker();
    const { defaultDecimals, numberFormat: globalNumFmt } = useGlobalSettingsStore();

    const o = (config.options ?? {}) as unknown as EnergyBalanceOptions;
    const showTitle = o.showTitle !== false;
    const showBarTitles = o.showBarTitles !== false;
    const barTitleAlign = o.barTitleAlign ?? 'center';
    const showTotals = o.showTotals !== false;
    const showPercent = o.showPercent !== false;
    const showSegmentIcon = o.showSegmentIcon === true;
    const showOutsidePercent = o.showOutsidePercent !== false;
    const showLegend = o.showLegend !== false;
    const chartStyle = o.chartStyle ?? 'bars';
    const barWidth = o.barWidth ?? 46;
    const barDirection = o.barDirection ?? 'down';
    const pieSize = o.pieSize ?? 160;
    const legendFormat = o.legendFormat ?? 'icon-value';
    const legendAlign = o.legendAlign;
    const unit = o.unit ?? 'kWh';
    const decimals = o.decimals ?? defaultDecimals ?? 2;
    const numFmt = o.numberFormat ?? globalNumFmt;
    // Per-element font sizes (#804); unset or 0 keeps the built-in size.
    const fontPx = (v: number | undefined, def: number) => (typeof v === 'number' && v > 0 ? v : def);
    const barTitleFontSize = fontPx(o.barTitleFontSize, 12);
    const totalFontSize = fontPx(o.totalFontSize, 14);
    const legendFontSize = fontPx(o.legendFontSize, 12);
    const percentFontSize = fontPx(o.percentFontSize, 11);

    // ── Time range — configured window, frontend-switchable unless locked ──
    const cfgRange = o.range ?? '24h';
    const cfgCustomVal = o.rangeCustomValue ?? 24;
    const cfgCustomUnit = o.rangeCustomUnit ?? 'h';
    const lockRange = o.lockRange === true;
    const chipSize = chartControlSize(o.rangeChipSize);
    const chipsBelow = chartControlsBelow(o.rangeChipPosition);
    const navSize = chartControlSize(o.navSize);
    const navBelow = chartControlsBelow(o.navPosition);
    // Which presets the frontend selector offers (config-selectable; default: all presets).
    const cfgVisibleRanges = o.visibleRanges;
    const visibleRanges =
        cfgVisibleRanges && cfgVisibleRanges.length > 0
            ? FRONTEND_RANGES.filter((r) => cfgVisibleRanges.includes(r))
            : PRESET_RANGES;

    // Own chips (issue #871) replace the preset toggles, same notation as the advanced chart.
    // `total` is left out: it would need the recording start probed per entry first.
    const userChips = parseRangeChips(o.rangeChips, t).filter((c) => c.range !== 'total');
    const chipList: RangeChip[] =
        userChips.length > 0
            ? userChips
            : visibleRanges.map((r) =>
                  r === 'custom'
                      ? {
                            key: rangeKey('custom', cfgCustomVal, cfgCustomUnit),
                            range: 'custom' as const,
                            value: cfgCustomVal,
                            unit: cfgCustomUnit,
                            label: rangeLabel(cfgCustomVal, cfgCustomUnit, t),
                        }
                      : { key: r, range: r, label: chartRangeLabel(r, t) },
              );
    // A configured default that is not among the own chips would leave no chip lit — start on
    // the first one instead.
    const startChip =
        !lockRange &&
        userChips.length > 0 &&
        !userChips.some((c) => c.key === rangeKey(cfgRange, cfgCustomVal, cfgCustomUnit))
            ? userChips[0]
            : null;
    // Active range + paging (‹ › ⇥ 📅), linked through the group and the datapoints.
    const nav = useChartNav({
        startRange: startChip?.range ?? cfgRange,
        startCustomValue: startChip?.value ?? cfgCustomVal,
        startCustomUnit: startChip?.unit ?? cfgCustomUnit,
        lockRange,
        paging: o.dayNav === true,
        startOnCurrent: o.dayNavDefault === true,
        anchor: o.navAnchor === 'start' ? 'start' : 'end',
        group: typeof o.navGroup === 'string' ? o.navGroup.trim() : '',
        groupMode: o.navGroupMode === 'date' ? 'date' : 'all',
        dateDp: o.navDateDp ?? '',
        endDp: o.navEndDp ?? '',
        freeRange: o.navFreeRange === true,
        idleResetMinutes: Number(o.navIdleReset) || 0,
        rangeDp: o.navRangeDp ?? '',
        commandDp: o.navCommandDp ?? '',
    });
    const range = nav.range;
    // Honor the shared "Darstellung" appearance controls (icon, hide icon, icon size, align).
    const showIcon = o.showIcon !== false;
    const iconSize = useScaledPx((o.iconSize as number) || 18);
    const titleAlign = (o.titleAlign as 'left' | 'center' | 'right') ?? 'left';
    const WidgetIcon = getWidgetIcon(o.icon, PieChartIcon);

    // Texts may carry bindings (issue #919) — resolved once, before legend and titles read them.
    const configuredBars = useBoundBars(o.bars ?? NO_BARS, config);
    const hasConfig = configuredBars.some((b) => (b.entries ?? []).some((e) => e.datapointId));
    const usingSample = editMode && !hasConfig;
    const bars = usingSample ? SAMPLE_BARS : configuredBars;

    // One flat subscription/fetch across every entry of every bar (ids are unique). The
    // per-group 100 % reference rides along as a synthetic 'last' entry: a reference is a
    // current setpoint, not a window aggregate, so the hook serves it from the live state
    // and keeps it updated without a history query (issue #596).
    const allEntries = useMemo(
        () => [
            ...bars.flatMap((b) => b.entries ?? []),
            ...bars
                .filter((b) => !!b.totalDatapoint)
                .map(
                    (b): EnergyEntry => ({
                        id: targetEntryId(b.id),
                        datapointId: b.totalDatapoint as string,
                        aggregate: 'last',
                        valueFactor: b.totalValueFactor,
                        valueOffset: b.totalValueOffset,
                    }),
                ),
        ],
        [bars],
    );
    const valueMap = useEnergyBalanceValues(
        usingSample ? [] : allEntries,
        range,
        connected,
        subscribe,
        nav.customValue,
        nav.customUnit,
        nav.window,
    );

    const getValue = (entryId: string): number | null =>
        usingSample ? (SAMPLE_VALUES[entryId] ?? null) : (valueMap.get(entryId)?.value ?? null);

    // Automatic unit (Wh → kWh → MWh): `ref` picks the rung, so "sum / target" share one unit.
    const autoUnit = o.valueAutoUnit === true;
    const scaled = (v: number, u: string, dec: number, nf: NumberFormat, ref = v) => {
        if (!autoUnit || !Number.isFinite(ref) || ref === 0) return { text: formatNum(v, dec, nf), unit: u };
        const r = autoScaleUnit(ref, u);
        const k = (r.value as number) / ref;
        const d = autoUnitDecimals(r.scaledUp, dec, o.valueAutoUnitDecimals);
        return { text: formatNum(v * k, d, nf), unit: r.unit ?? u };
    };
    const fmt = (v: number, e: EnergyEntry) => {
        const s = scaled(v, e.unit ?? unit, e.decimals ?? decimals, e.numberFormat ?? numFmt);
        return `${s.text} ${s.unit}`;
    };
    const fmtTotal = (v: number, ref = v) => scaled(v, unit, decimals, numFmt, ref);

    if (bars.length === 0) {
        return (
            <div
                className="w-full h-full flex items-center justify-center text-center px-3"
                style={{ color: 'var(--text-secondary)', fontSize: 12 }}
            >
                {t('energyBalance.noGroups')}
            </div>
        );
    }

    // Range chips and paging bar each sit above or below the bars (#871).
    const rangeSelector =
        !lockRange && chipList.length > 0 ? (
            <div className={`nodrag flex ${chartControlGap(chipSize)} min-w-0 overflow-x-auto aura-no-scrollbar`}>
                {chipList.map((c) => {
                    const active = nav.chipKey === c.key;
                    return (
                        <button
                            key={c.key}
                            className={`${chartControlCls(chipSize)} shrink-0 whitespace-nowrap`}
                            style={{
                                background: active ? 'var(--accent)' : 'var(--app-border)',
                                color: active ? '#fff' : 'var(--text-secondary)',
                            }}
                            onClick={() => nav.selectChip(c)}
                        >
                            {c.label}
                        </button>
                    );
                })}
            </div>
        ) : null;
    const navBar = nav.paging ? <ChartNavBar nav={nav} chips={chipList} size={navSize} /> : null;
    const controlsAt = (below: boolean) => (
        <ChartControlsRow
            chips={chipsBelow === below && rangeSelector}
            bar={navBelow === below && navBar}
            below={below}
        />
    );

    return (
        <div className="w-full h-full flex flex-col overflow-hidden" style={{ color: 'var(--text-primary)' }}>
            {showTitle && (config.title || showIcon) && (
                <div
                    className="flex items-center gap-1.5 mb-1 shrink-0"
                    style={{
                        fontSize: 13,
                        fontWeight: 600,
                        justifyContent:
                            titleAlign === 'center' ? 'center' : titleAlign === 'right' ? 'flex-end' : 'flex-start',
                    }}
                >
                    {showIcon && (
                        <WidgetIcon
                            className="aura-widget-icon"
                            size={iconSize}
                            style={{ '--aura-icon-color': 'var(--text-secondary)' }}
                        />
                    )}
                    {config.title && <span className="aura-widget-title">{config.title}</span>}
                </div>
            )}

            {controlsAt(false)}

            <div className="flex-1 min-h-0 flex items-stretch justify-center gap-4 overflow-x-auto aura-scroll">
                {bars.map((bar) => {
                    const entries = bar.entries ?? [];
                    const computed: Computed[] = entries.map((e, i) => {
                        const raw = getValue(e.id);
                        const value = typeof raw === 'number' ? raw : 0;
                        return {
                            entry: e,
                            color: e.color ?? DEFAULT_COLORS[i % DEFAULT_COLORS.length],
                            value: value < 0 ? 0 : value,
                            percent: 0,
                        };
                    });
                    const sum = computed.reduce((acc, c) => acc + c.value, 0);
                    // A group can pin its 100 % to a reference instead of its own sum: the
                    // entries then show their share of it and the unused part becomes a
                    // "Rest" segment ("147 EUR of a 160 EUR prepayment").
                    const targetRaw = bar.totalDatapoint
                        ? getValue(targetEntryId(bar.id))
                        : typeof bar.totalValue === 'number'
                          ? bar.totalValue
                          : null;
                    const target = typeof targetRaw === 'number' && targetRaw > 0 ? targetRaw : null;
                    // Past the reference the bar stays full and the remainder is gone, so an
                    // overrun reads as 100 % rather than as a slice bulging out of the circle.
                    const total = target !== null ? Math.max(target, sum) : sum;
                    const rest = target !== null ? Math.max(0, target - sum) : 0;
                    const totalText = fmtTotal(total);
                    if (rest > 0 && bar.showRest !== false) {
                        computed.push({
                            entry: {
                                id: restEntryId(bar.id),
                                datapointId: '',
                                label: bar.restLabel ?? t('energyBalance.rest'),
                            },
                            color: bar.restColor ?? REST_COLOR,
                            value: rest,
                            percent: 0,
                        });
                    }
                    for (const c of computed) c.percent = total > 0 ? (c.value / total) * 100 : 0;
                    const usedPct = target !== null ? (sum / target) * 100 : 0;
                    // Past the reference the bar is simply full, so without a colour change a
                    // blown budget looks exactly like a met one. From the configured share the
                    // entries (bar, pie and legend swatch alike) turn into the warning colour
                    // - the remainder keeps its own, it is what is left, not what is over (#607).
                    const overLimit =
                        bar.overActive === true && target !== null && usedPct >= (bar.overThreshold ?? 100);
                    const overColor = bar.overColor ?? OVER_COLOR;
                    if (overLimit) {
                        for (const c of computed) {
                            if (c.entry.id !== restEntryId(bar.id)) c.color = overColor;
                        }
                    }

                    const side = o.legendSide ?? bar.legendSide ?? 'below';
                    const legend = showLegend ? (
                        <Legend
                            items={computed}
                            side={side}
                            align={legendAlign}
                            format={legendFormat}
                            fmt={fmt}
                            fontSize={legendFontSize}
                        />
                    ) : null;
                    const chart =
                        chartStyle === 'bars' ? (
                            <StackedBar
                                items={computed}
                                total={total}
                                showPercent={showPercent}
                                showIcon={showSegmentIcon}
                                width={barWidth}
                                direction={barDirection}
                                fontSize={percentFontSize}
                            />
                        ) : (
                            <PieChart
                                items={computed}
                                total={total}
                                showPercent={showPercent}
                                showIcon={showSegmentIcon}
                                showOutside={showOutsidePercent}
                                donut={chartStyle === 'donut'}
                                size={pieSize}
                                fontSize={percentFontSize}
                                center={
                                    chartStyle === 'donut' && showTotals
                                        ? target !== null
                                            ? // With a reference the share of it is the headline number.
                                              { value: String(Math.round(usedPct)), unit: '%' }
                                            : { value: totalText.text, unit: totalText.unit }
                                        : null
                                }
                            />
                        );

                    return (
                        <div
                            key={bar.id}
                            className="flex flex-col items-center min-w-0"
                            style={{ flex: '1 1 0' }}
                            data-aura-energy-over={overLimit ? '1' : '0'}
                        >
                            {showBarTitles && (bar.title || showTotals) && (
                                <div className="mb-1.5 shrink-0 w-full" style={{ textAlign: barTitleAlign }}>
                                    {bar.title && (
                                        <div
                                            style={{
                                                fontSize: barTitleFontSize,
                                                fontWeight: 600,
                                                color: 'var(--text-secondary)',
                                            }}
                                        >
                                            {bar.title}
                                        </div>
                                    )}
                                    {showTotals && (
                                        <div
                                            style={{ fontSize: totalFontSize, fontWeight: 700 }}
                                            data-aura-energy-total={bar.id}
                                        >
                                            {target !== null ? (
                                                <>
                                                    {fmtTotal(sum, target).text} / {fmtTotal(target).text}{' '}
                                                    {fmtTotal(target).unit}
                                                    <span
                                                        style={{
                                                            fontSize: Math.round((totalFontSize * 11) / 14),
                                                            fontWeight: 600,
                                                            marginLeft: 4,
                                                            color: overLimit ? overColor : 'var(--text-secondary)',
                                                        }}
                                                    >
                                                        {Math.round(usedPct)} %
                                                    </span>
                                                </>
                                            ) : (
                                                <>
                                                    {totalText.text} {totalText.unit}
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                            {side === 'top' && legend && <div className="shrink-0 mb-1.5 w-full">{legend}</div>}
                            <div className="flex-1 min-h-0 w-full flex items-stretch justify-center gap-2">
                                {side === 'left' && legend}
                                {chart}
                                {side === 'right' && legend}
                            </div>
                            {side === 'below' && legend && <div className="shrink-0 mt-1.5 w-full">{legend}</div>}
                        </div>
                    );
                })}
            </div>
            {controlsAt(true)}
        </div>
    );
}

// ── Stacked bar ─────────────────────────────────────────────────────────────────

function StackedBar({
    items,
    total,
    showPercent,
    showIcon,
    width = 46,
    direction = 'down',
    fontSize = 11,
}: {
    items: Computed[];
    total: number;
    showPercent: boolean;
    showIcon: boolean;
    width?: number;
    direction?: 'down' | 'up';
    fontSize?: number;
}) {
    if (total <= 0) {
        return (
            <div
                className="rounded-lg self-stretch"
                style={{
                    width,
                    minHeight: 80,
                    background: 'color-mix(in srgb, var(--text-secondary) 12%, transparent)',
                    border: '1px dashed var(--app-border)',
                }}
                data-aura-energy-bar="empty"
            />
        );
    }
    return (
        <div
            className="rounded-lg overflow-hidden self-stretch flex"
            style={{ width, minHeight: 80, flexDirection: direction === 'up' ? 'column-reverse' : 'column' }}
            data-aura-energy-bar="stack"
            data-aura-energy-direction={direction}
        >
            {items.map((c) => {
                // Icon needs more vertical room than the percent label, so gate it on a
                // larger share; both are centred and stacked when they fit together.
                const wantIcon = showIcon && !!c.entry.icon && c.percent >= 12;
                const wantPct = showPercent && c.percent >= 8;
                // Grow by the SHARE, not the raw value: CSS hands out only `sum(flex-grow)`
                // of the free space when that sum is below 1, so small readings (0.01 + 0.04
                // + 0.02 kWh) used to collapse the bar to 7 % of its height (issue #560).
                const grow = total > 0 ? (c.value / total) * 100 : 0;
                return (
                    <div
                        key={c.entry.id}
                        className="flex flex-col items-center justify-center gap-0.5"
                        data-aura-energy-segment={c.entry.id}
                        style={{
                            flexGrow: grow,
                            flexBasis: 0,
                            background: c.color,
                            color: '#fff',
                            fontSize,
                            fontWeight: 600,
                            overflow: 'hidden',
                            minHeight: 0,
                        }}
                    >
                        {wantIcon && (
                            <AuraIcon
                                icon={toIconifyId(c.entry.icon!)}
                                width={15}
                                height={15}
                                style={{ color: '#fff' }}
                            />
                        )}
                        {wantPct && <span>{Math.round(c.percent)} %</span>}
                    </div>
                );
            })}
        </div>
    );
}

// ── Pie / Donut ─────────────────────────────────────────────────────────────────

/** Point on a circle; angle 0 = top, growing clockwise. */
function polar(cx: number, cy: number, r: number, angle: number): [number, number] {
    return [cx + r * Math.sin(angle), cy - r * Math.cos(angle)];
}

/** SVG path for an annular sector (rInner = 0 → filled pie slice). */
function sectorPath(cx: number, cy: number, rOuter: number, rInner: number, start: number, end: number): string {
    const large = end - start > Math.PI ? 1 : 0;
    const [xo0, yo0] = polar(cx, cy, rOuter, start);
    const [xo1, yo1] = polar(cx, cy, rOuter, end);
    if (rInner <= 0) {
        return `M ${cx} ${cy} L ${xo0} ${yo0} A ${rOuter} ${rOuter} 0 ${large} 1 ${xo1} ${yo1} Z`;
    }
    const [xi0, yi0] = polar(cx, cy, rInner, start);
    const [xi1, yi1] = polar(cx, cy, rInner, end);
    return `M ${xo0} ${yo0} A ${rOuter} ${rOuter} 0 ${large} 1 ${xo1} ${yo1} L ${xi1} ${yi1} A ${rInner} ${rInner} 0 ${large} 0 ${xi0} ${yi0} Z`;
}

// The pie is as tall as its row (capped at `size`) and as wide as it is tall. WebKit
// (every iOS browser) gives an svg with height:100% + width:auto + aspect-ratio inside a
// shrink-to-fit box a width of 0, so the pie vanished there (#877). Measure the box's
// height and size the svg in px; the CSS form only bridges the first paint.
function usePieSvgStyle(size: number): [RefCallback<HTMLDivElement>, CSSProperties] {
    const [height, setHeight] = useState(0);
    const ro = useRef<ResizeObserver | null>(null);
    const ref = useCallback((el: HTMLDivElement | null) => {
        ro.current?.disconnect();
        ro.current = null;
        if (!el) return;
        const read = () => setHeight(el.getBoundingClientRect().height);
        read();
        ro.current = new ResizeObserver(read);
        ro.current.observe(el);
    }, []);
    const side = Math.floor(Math.min(height, size));
    const style: CSSProperties =
        side > 0
            ? { width: side, height: side, flexShrink: 0 }
            : { height: '100%', maxHeight: size, width: 'auto', aspectRatio: '1 / 1' };
    return [ref, style];
}

function PieChart({
    items,
    total,
    showPercent,
    showIcon,
    showOutside,
    donut,
    center,
    size = 160,
    fontSize = 11,
}: {
    items: Computed[];
    total: number;
    showPercent: boolean;
    showIcon: boolean;
    showOutside: boolean;
    donut: boolean;
    center: { value: string; unit: string } | null;
    size?: number;
    fontSize?: number;
}) {
    const [boxRef, svgStyle] = usePieSvgStyle(size);
    const R = 46;
    const cx = 50;
    const cy = 50;
    const rInner = donut ? 26 : 0;
    // Percent labels live in viewBox units (7 ≈ the 11 px of the bars), so a configured
    // px size scales them relative to that default rather than mapping 1:1.
    const pctSize = (7 * fontSize) / 11;

    // Icon (foreignObject) + percentage (SVG text) at a slice centroid. Icon needs a bit
    // more room, so it's gated on a slightly larger share; when both show they stack.
    const renderLabel = (c: Computed, lx: number, ly: number) => {
        const wantIcon = showIcon && !!c.entry.icon && c.percent >= 10;
        const wantPct = showPercent && c.percent >= 8;
        if (!wantIcon && !wantPct) return null;
        const both = wantIcon && wantPct;
        return (
            <g style={{ pointerEvents: 'none' }}>
                {wantIcon && (
                    <foreignObject
                        x={lx - 6}
                        y={ly - (both ? 11 : 6)}
                        width={12}
                        height={12}
                        style={{ overflow: 'visible' }}
                    >
                        <div className="w-full h-full flex items-center justify-center">
                            <AuraIcon
                                icon={toIconifyId(c.entry.icon!)}
                                width={11}
                                height={11}
                                style={{ color: '#fff' }}
                            />
                        </div>
                    </foreignObject>
                )}
                {wantPct && (
                    <text
                        x={lx}
                        y={both ? ly + 5 : ly}
                        fill="#fff"
                        fontSize={pctSize}
                        fontWeight={600}
                        textAnchor="middle"
                        dominantBaseline="central"
                    >
                        {Math.round(c.percent)}%
                    </text>
                )}
            </g>
        );
    };

    if (total <= 0) {
        return (
            <div ref={boxRef} className="self-stretch min-h-0 shrink-0 flex items-center justify-center">
                <svg viewBox="0 0 100 100" style={svgStyle}>
                    <circle
                        cx={cx}
                        cy={cy}
                        r={R}
                        fill="none"
                        stroke="var(--app-border)"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                    />
                </svg>
            </div>
        );
    }

    const segments = items.filter((c) => c.value > 0);

    // Lay out every slice's angular span once so the slices and the small-slice outside
    // labels share the same geometry (angle 0 = top, growing clockwise).
    let acc = 0;
    const laid = segments.map((c) => {
        const frac = c.value / total;
        const start = acc;
        const end = acc + frac * 2 * Math.PI;
        acc = end;
        return { c, frac, start, end, mid: (start + end) / 2 };
    });

    // Slices below this share can't fit a readable label inside, so their percentage is
    // pulled outside the ring with a leader line instead of being dropped. Only when
    // percentages are shown and there's more than one slice.
    const OUTSIDE_MAX = 8;
    const outside =
        showPercent && showOutside && laid.length > 1
            ? laid.filter((s) => s.c.percent > 0 && s.c.percent < OUTSIDE_MAX && s.frac < 0.9999)
            : [];

    // Widen the viewBox only when there are outside labels, so a pie without tiny slices
    // still fills the box at full size.
    const pad = outside.length > 0 ? 22 : 2;
    const viewBox = `${-pad} ${-pad} ${100 + 2 * pad} ${100 + 2 * pad}`;

    // De-collide outside labels per side: sort by their natural edge-y, push apart to a
    // minimum gap, then shift the column up if it runs past the bottom margin.
    const MIN_GAP = 9;
    const yBottom = cy + R + 16;
    const adjY = new Map<string, number>();
    for (const sign of [1, -1] as const) {
        const col = outside
            .filter((s) => (Math.sin(s.mid) >= 0 ? 1 : -1) === sign)
            .map((s) => ({ id: s.c.entry.id, y: polar(cx, cy, R, s.mid)[1] }))
            .sort((a, b) => a.y - b.y);
        for (let i = 1; i < col.length; i++) {
            if (col[i].y - col[i - 1].y < MIN_GAP) col[i].y = col[i - 1].y + MIN_GAP;
        }
        const overflow = col.length ? col[col.length - 1].y - yBottom : 0;
        if (overflow > 0) for (const e of col) e.y -= overflow;
        for (const e of col) adjY.set(e.id, e.y);
    }

    return (
        <div ref={boxRef} className="self-stretch min-h-0 shrink-0 flex items-center justify-center">
            <svg viewBox={viewBox} style={svgStyle}>
                {laid.map((s) => {
                    const c = s.c;
                    // A single full-circle segment: draw a ring/disc (an arc from 0 to 2π is degenerate).
                    if (s.frac >= 0.9999) {
                        // Label sits at the top of the ring band; the donut centre still shows the total.
                        const [lx, ly] = polar(cx, cy, (R + rInner) / 2, 0);
                        const shape = donut ? (
                            <circle
                                cx={cx}
                                cy={cy}
                                r={(R + rInner) / 2}
                                fill="none"
                                stroke={c.color}
                                strokeWidth={R - rInner}
                            />
                        ) : (
                            <circle cx={cx} cy={cy} r={R} fill={c.color} />
                        );
                        return (
                            <g key={c.entry.id}>
                                {shape}
                                {renderLabel(c, lx, ly)}
                            </g>
                        );
                    }
                    const [lx, ly] = polar(cx, cy, (R + rInner) / 2, s.mid);
                    return (
                        <g key={c.entry.id}>
                            <path d={sectorPath(cx, cy, R, rInner, s.start, s.end)} fill={c.color} />
                            {renderLabel(c, lx, ly)}
                        </g>
                    );
                })}
                {outside.map((s) => {
                    const c = s.c;
                    const right = Math.sin(s.mid) >= 0;
                    const [ex, ey] = polar(cx, cy, R, s.mid);
                    const y = adjY.get(c.entry.id) ?? ey;
                    const kneeX = right ? cx + R + 7 : cx - R - 7;
                    const textX = right ? kneeX + 2 : kneeX - 2;
                    const label = c.percent < 1 ? '<1 %' : `${Math.round(c.percent)} %`;
                    return (
                        <g key={`o-${c.entry.id}`} style={{ pointerEvents: 'none' }}>
                            <polyline
                                points={`${ex},${ey} ${kneeX},${y} ${textX},${y}`}
                                fill="none"
                                stroke={c.color}
                                strokeWidth={0.6}
                                strokeOpacity={0.75}
                            />
                            <text
                                x={textX + (right ? 0.5 : -0.5)}
                                y={y}
                                fill={c.color}
                                fontSize={pctSize}
                                fontWeight={600}
                                textAnchor={right ? 'start' : 'end'}
                                dominantBaseline="central"
                            >
                                {label}
                            </text>
                        </g>
                    );
                })}
                {donut && center && (
                    <>
                        <text
                            x={cx}
                            y={center.unit ? cy - 2 : cy}
                            fill="var(--text-primary)"
                            fontSize={11}
                            fontWeight={700}
                            textAnchor="middle"
                            dominantBaseline="central"
                        >
                            {center.value}
                        </text>
                        {center.unit && (
                            <text
                                x={cx}
                                y={cy + 8}
                                fill="var(--text-secondary)"
                                fontSize={7}
                                textAnchor="middle"
                                dominantBaseline="central"
                            >
                                {center.unit}
                            </text>
                        )}
                    </>
                )}
            </svg>
        </div>
    );
}

// ── Legend ────────────────────────────────────────────────────────────────────

function Legend({
    items,
    side,
    align,
    format,
    fmt,
    fontSize = 12,
}: {
    items: Computed[];
    side: 'left' | 'right' | 'below' | 'top';
    align?: 'left' | 'center' | 'right';
    format: LegendFormat;
    fmt: (v: number, e: EnergyEntry) => string;
    fontSize?: number;
}) {
    // The icon keeps its 16:12 ratio to the text.
    const iconPx = Math.round((fontSize * 4) / 3);
    const isRight = side === 'right';
    // 'top'/'below' render a full-width, horizontally-stacked legend.
    const isStacked = side === 'below' || side === 'top';
    // Explicit alignment overrides the side-derived default (stacked → center, right → right, else left).
    const effAlign: 'left' | 'center' | 'right' = align ?? (isStacked ? 'center' : isRight ? 'right' : 'left');
    const alignRight = effAlign === 'right';
    const alignCenter = effAlign === 'center';
    const wantIcon = format === 'icon-value' || format === 'icon-label-value';
    const wantLabel = format === 'label' || format === 'label-value' || format === 'icon-label-value';
    const wantValue = format !== 'label';
    return (
        <div
            className={`flex flex-col justify-center gap-1 min-w-0 ${isStacked ? 'w-full' : 'flex-1'}`}
            style={{ alignItems: 'stretch' }}
        >
            {items.map((c) => {
                const iconEl = wantIcon && c.entry.icon && (
                    <AuraIcon
                        icon={toIconifyId(c.entry.icon)}
                        width={iconPx}
                        height={iconPx}
                        style={{ color: c.color, flexShrink: 0 }}
                    />
                );
                const labelEl = wantLabel && c.entry.label && (
                    <span
                        className={isStacked ? 'truncate' : ''}
                        style={{
                            color: c.color,
                            fontSize,
                            minWidth: 0,
                            textAlign: effAlign,
                            // Side legends wrap long labels (block below) instead of clipping.
                            overflowWrap: isStacked ? undefined : 'break-word',
                        }}
                    >
                        {c.entry.label}
                    </span>
                );
                const valueEl = wantValue && (
                    <span
                        className="truncate shrink-0"
                        style={{ color: c.color, fontSize, fontWeight: 600, textAlign: effAlign }}
                    >
                        {fmt(c.value, c.entry)}
                    </span>
                );
                // Side legends: icon beside a stacked label/value block, so a long label
                // wraps over multiple lines without ever overlapping the value.
                if (!isStacked) {
                    return (
                        <div
                            key={c.entry.id}
                            className="flex items-center gap-1.5 min-w-0"
                            style={{ flexDirection: alignRight ? 'row-reverse' : 'row' }}
                            title={c.entry.label}
                        >
                            {iconEl}
                            <div
                                className="flex flex-col min-w-0 flex-1"
                                style={{
                                    alignItems: alignRight ? 'flex-end' : alignCenter ? 'center' : 'flex-start',
                                }}
                            >
                                {labelEl}
                                {valueEl}
                            </div>
                        </div>
                    );
                }
                // Stacked (top/below): single inline row across the full width.
                return (
                    <div
                        key={c.entry.id}
                        className="flex items-center gap-1.5 min-w-0"
                        style={{
                            flexDirection: alignRight ? 'row-reverse' : 'row',
                            justifyContent: alignCenter ? 'center' : undefined,
                        }}
                        title={c.entry.label}
                    >
                        {iconEl}
                        {labelEl}
                        {valueEl}
                    </div>
                );
            })}
        </div>
    );
}
