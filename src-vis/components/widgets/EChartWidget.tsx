import ReactECharts from 'echarts-for-react';
import { useRef, useState, useEffect, useMemo } from 'react';
import { BarChart2, Loader } from 'lucide-react';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useResolvedColors } from '../../hooks/useResolvedColors';
import {
    useMultiSeriesData,
    useDatapointMeta,
    useAutoHistoryInstances,
    useHistoryNewest,
    rangeToMs,
    parseTimeLabel,
    seriesTimeShift,
    shiftTime,
    reducePeriod,
    periodFromBars,
    approxBucketCount,
    bucketStart,
    type DeltaBucketSetting,
    type EChartSeriesConfig,
    type EChartTimeRange,
    type JsonAxisBounds,
    type JsonFannedSeries,
} from '../../hooks/useMultiSeriesData';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useBoundSeriesNames } from '../../hooks/useBoundSeriesNames';
import { useJsonSeriesFanOut } from '../../hooks/useJsonSeriesFanOut';
import type { WidgetProps } from '../../types';
import { CustomGridView } from './CustomGridView';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { formatNum, type NumberFormat } from '../../utils/formatValue';
import { formatCustom } from '../../utils/dateValue';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { samplePreviewSeries } from '../../utils/sampleChartData';
import {
    bucketAxisLabel,
    bucketAxisMax,
    framedBucketMax,
    bucketAxisMinInterval,
    coarsestBucket,
    timeExtent,
    tooltipTimeLabel,
    type ChartBucket,
} from '../../utils/chartFormat';
import {
    alignStackedSeries,
    areaOpacityFor,
    carriedValues,
    outlineWidthFor,
    stackIdFor,
    stackShares,
    type StackDatum,
} from '../../utils/stackedSeries';
import { transformSign } from '../../utils/valueTransform';
import {
    assignOwnAxes,
    axisIsBoolean,
    axisIsTextOnly,
    axisIsZeroBased,
    axisValueLabels,
    gridLineAxis,
    parseValueLabels,
} from '../../utils/chartAxis';
import { legendGridTop, LEGEND_TOP, valueLabelGridTop } from '../../utils/chartLegend';
import { useT } from '../../i18n';
import {
    DEFAULT_REF_LINE_COLOR,
    firstX,
    refLineCarriers,
    refLineDatapoints,
    resolveRefLines,
    type EChartRefLine,
    type ResolvedRefLine,
} from '../../utils/chartRefLines';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { HistoryErrorNote } from './HistoryErrorNote';
import { chartRangeLabel } from '../../hooks/useChartHistory';
import {
    parseIntervalChips,
    parseRangeChips,
    rangeKey,
    rangeLabel,
    type RangeChip,
    type RangeUnit,
} from '../../utils/rangeChips';
import { useChartNav } from '../../hooks/useChartNav';
import { parseLead, parseNavFuture } from '../../utils/chartNav';
import {
    ChartControlsRow,
    ChartNavBar,
    chartControlCls,
    chartControlGap,
    chartControlSize,
    chartControlsBelow,
} from './ChartNavBar';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';

/** Stable fallback, so a chart without series does not hand the name hook a fresh array. */
const NO_SERIES: EChartSeriesConfig[] = [];
const NO_REF_LINES: EChartRefLine[] = [];

// Series are replaced, not merged: ECharts keeps a series that drops out of the option (a JSON
// entry removed while the chart is open, issue #926); everything else stays merged. The same goes
// for the y axes: an own scale switched off in the editor would otherwise linger (issue #959).
const REPLACE_SERIES = ['series', 'yAxis'];

const DEFAULT_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4'];

// Margin left over *outside* the axis labels. The grid runs with containLabel, so echarts
// measures the labels itself instead of us reserving a fixed 60px strip — short labels no
// longer leave a wide empty band next to the axis, long ones no longer get clipped (issue #541).
const AXIS_GAP = 6;
// containLabel does not know that the outermost y label sticks out half a line above and below
// the grid, so top/bottom keep a line's worth of room — otherwise the "0" is cut off.
const AXIS_GAP_V = 14;
// Least distance of a value label from the left/right canvas edge.
const LABEL_INSET = 2;

// Own scales stacked on the right (issue #959): echarts' default label margin, the slack for a
// rounded tick one digit longer than the data, and the space between two label strips.
const OWN_AXIS_LABEL_MARGIN = 8;
const OWN_AXIS_DIGIT = 6;
const OWN_AXIS_GAP = 8;

let measureCtx: CanvasRenderingContext2D | null | undefined;
/** Width of an axis label in px — echarts draws them at 10px in its default sans-serif. */
function labelTextWidth(text: string): number {
    if (measureCtx === undefined) {
        try {
            measureCtx = document.createElement('canvas').getContext('2d');
        } catch {
            measureCtx = null;
        }
    }
    if (!measureCtx) return text.length * 6;
    measureCtx.font = '10px sans-serif';
    return measureCtx.measureText(text).width;
}

/** The plot area of the first grid in px, or null before the first layout. Reaches into the
 *  echarts model — there is no public API for the laid-out grid rectangle. */
function plotRect(inst: unknown): { x: number; width: number } | null {
    try {
        const grid = (
            inst as {
                getModel?: () => {
                    getComponent: (
                        t: string,
                        i: number,
                    ) => { coordinateSystem?: { getRect?: () => unknown } } | undefined;
                };
            }
        )
            ?.getModel?.()
            ?.getComponent('grid', 0);
        const rect = grid?.coordinateSystem?.getRect?.() as { x: number; width: number } | undefined;
        return rect && Number.isFinite(rect.x) && rect.width > 0 ? rect : null;
    } catch {
        return null;
    }
}

const DEFAULT_NOW_LINE_COLOR = '#ef4444';
const NOW_LABEL_FONT = 11;
const NOW_LABEL_LINE = 14;
const NOW_LABEL_PAD_V = 2;
/** Height of the label box — the distance that moves it from beyond the line's end onto it. */
const NOW_LABEL_HEIGHT = NOW_LABEL_LINE + 2 * NOW_LABEL_PAD_V;

/** The now line's label with `{pattern}` replaced by the current time, e.g. "jetzt {HH:mm}". */
function formatNowLineLabel(template: string, now: number): string {
    return template.replace(/\{([^{}]+)\}/g, (_m, pattern: string) => formatCustom(new Date(now), pattern)).trim();
}

const PRESET_RANGES: EChartTimeRange[] = ['1h', '6h', '24h', '7d', '30d', '1y', 'total'];

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
    const result = { ...target };
    for (const key of Object.keys(source)) {
        const s = source[key];
        const t = result[key];
        const sIsPlainObj = !!s && typeof s === 'object' && !Array.isArray(s);
        if (sIsPlainObj && Array.isArray(t)) {
            // Object override on array target: apply object as defaults to each item
            // (e.g. `series: { type: 'line', step: 'end' }` applied to all series entries)
            result[key] = (t as unknown[]).map((item) =>
                item && typeof item === 'object' && !Array.isArray(item)
                    ? deepMerge(item as Record<string, unknown>, s as Record<string, unknown>)
                    : item,
            );
        } else if (sIsPlainObj && t && typeof t === 'object' && !Array.isArray(t)) {
            result[key] = deepMerge(t as Record<string, unknown>, s as Record<string, unknown>);
        } else {
            result[key] = s;
        }
    }
    return result;
}

/**
 * An axis bound read from a datapoint, as a number — `undefined` when the datapoint is unset,
 * empty or holds something non-numeric, so the next fallback in the chain takes over.
 */
function boundValue(v: boolean | number | string | null | undefined): number | undefined {
    if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
    return undefined;
}

/**
 * The advanced chart. In layout "custom" the grid comes first and the chart is one of its
 * components (`chart`): the plot with its range chips and paging bar, without title and icon —
 * the grid places those itself, next to buttons and texts of its own.
 */
export function EChartWidget(props: WidgetProps) {
    const { config } = props;
    if ((config.layout ?? 'default') !== 'custom') return <EChartBody {...props} />;
    const plot: WidgetProps['config'] = {
        ...config,
        layout: 'default',
        options: { ...config.options, showTitle: false, showIcon: false },
    };
    return (
        <CustomGridView
            config={config}
            value=""
            extraComponents={{
                chart: (
                    <div
                        className="aura-cell-chart w-full h-full min-w-0 min-h-0"
                        style={{ position: 'relative', alignSelf: 'stretch' }}
                    >
                        <EChartBody {...props} config={plot} />
                    </div>
                ),
            }}
        />
    );
}

function EChartBody({ config, editMode }: WidgetProps) {
    const { subscribe, getState, connected } = useIoBroker();
    const t = useT();

    const o = config.options ?? {};
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const WidgetIcon = getWidgetIcon(o.icon as string | undefined, BarChart2);
    const { defaultDecimals, numberFormat: globalNumFmt } = useGlobalSettingsStore();
    const decimals = (o.decimals as number) ?? defaultDecimals;
    const numFmt = (o.numberFormat as NumberFormat | undefined) ?? globalNumFmt;
    // Series names may carry bindings (issue #919) — resolved once here, so the axis, legend,
    // tooltip and period row all read the same text. A multi-series JSON template (issue #926)
    // becomes one plain JSON series per payload entry before anything else sees the list.
    const fannedSeries = useJsonSeriesFanOut(
        useBoundSeriesNames((o.echartSeries as EChartSeriesConfig[] | undefined) ?? NO_SERIES, config),
        o.echartMode === 'json',
        DEFAULT_COLORS,
    );
    // A series with a scale of its own (issue #959) moves onto an axis behind left/right from here
    // on, so every per-axis rule below (zero line, stacks, units, texts) treats it apart. Comparison
    // mode plots current values on one scale and has no use for it.
    const ownAxesOff = o.echartMode === 'comparison';
    const { series: echartSeries, ownAxes } = useMemo(
        () => (ownAxesOff ? { series: fannedSeries, ownAxes: [] } : assignOwnAxes(fannedSeries)),
        [fannedSeries, ownAxesOff],
    );
    // Boolean datapoints (issue #718): they plot as 0/1, draw as a step line by default and give an
    // axis of their own exactly the two ticks 0 and 1.
    const dpMeta = useDatapointMeta(echartSeries.map((s) => s.datapointId).filter((id) => !!id));
    const boolDps = dpMeta.bools;
    /**
     * Whether a series plots a switch state. A converted series (×100, +1 …) no longer lives on
     * 0/1, a delta series is a consumption and a JSON series a payload — none of them count.
     */
    const isBoolSeries = (s: EChartSeriesConfig): boolean =>
        boolDps.has(s.datapointId) &&
        s.aggregate !== 'delta' &&
        o.echartMode !== 'json' &&
        s.source !== 'json' &&
        (s.valueFactor ?? 1) === 1 &&
        !s.valueOffset;
    /**
     * A series may format its own numbers (issue #600): a kWh bar with two decimals next to a
     * percentage line without any. Unset falls back to the chart-wide setting above, which itself
     * falls back to the global default. Axis ticks stay chart-wide — an axis carries several series.
     * A boolean without its own decimals reads 0/1, not 1.00.
     */
    const fmtSeries = (v: number, s?: EChartSeriesConfig): string =>
        formatNum(v, s?.decimals ?? (s && isBoolSeries(s) ? 0 : decimals), s?.numberFormat ?? numFmt);
    /** Step line for a line/area — see `EChartSeriesConfig.step`. */
    const stepOf = (s: EChartSeriesConfig): boolean =>
        (s.chartType === 'line' || s.chartType === 'area') && (s.step ?? isBoolSeries(s));
    /**
     * Texts in place of values per series, e.g. `0=An; 1=Aus` (issue #718): typed ones first, then
     * the datapoint's `common.states`. Those describe RAW values, so a converted, differenced or
     * JSON series does not inherit them.
     */
    const labelsById = new Map(
        echartSeries.map((s) => {
            if (s.valueLabels?.trim()) return [s.id, parseValueLabels(s.valueLabels)];
            const raw =
                s.aggregate !== 'delta' &&
                o.echartMode !== 'json' &&
                s.source !== 'json' &&
                (s.valueFactor ?? 1) === 1 &&
                !s.valueOffset;
            return [s.id, (raw ? dpMeta.states.get(s.datapointId) : undefined) ?? new Map<number, string>()];
        }),
    );
    const seriesLabels = (s: EChartSeriesConfig) => labelsById.get(s.id) ?? new Map<number, string>();
    const leftValueLabels = axisValueLabels(echartSeries, 0, seriesLabels);
    const rightValueLabels = axisValueLabels(echartSeries, 1, seriesLabels);
    /** The text a value of series `s` maps to — undefined when it has none. */
    const mappedLabel = (v: number, s?: EChartSeriesConfig): string | undefined =>
        s ? seriesLabels(s).get(v) : undefined;
    /** A series value with its unit, or the axis text that replaces both. */
    const fmtWithUnit = (v: number, s: EChartSeriesConfig | undefined, unit: string, sep = ' '): string =>
        mappedLabel(v, s) ?? `${fmtSeries(v, s)}${unit ? `${sep}${unit}` : ''}`;
    const containerRef = useRef<HTMLDivElement>(null);
    // Colours, resolved against this widget's own element before they reach the
    // canvas. eCharts renders with `renderer: 'canvas'`, and a canvas has no CSS:
    // `ctx.fillStyle = 'var(--accent)'` is dropped (measured, fallback included),
    // so a series configured with a token used to be invisible. Resolved here,
    // the chart follows the theme like every other widget — including a design
    // picked per layout/section and the widget's own styleOverride, because the
    // lookup happens at the element and not at the document.
    const seriesColors = useResolvedColors(
        containerRef,
        echartSeries.map((s, idx) => s.color ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]),
    );
    /** The colour of series `idx`, with the palette as the last resort. */
    const colorAt = (idx: number) => seriesColors[idx] ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
    // Everything the canvas paints itself: labels, axis lines, grid lines, the
    // gauge track. These were hard-coded greys (#888/#444/#333/#555) — invisible
    // in the JSON and wrong in every light theme, where a #333 grid line is nearly
    // black on white. The fallbacks keep exactly the old look if a token is
    // missing. (The tooltip is a real DOM element; its tokens work and stay.)
    const [textColor, mutedColor, lineColor, gridColor, trackColor] = useResolvedColors(containerRef, [
        'var(--text-primary)',
        'var(--text-secondary)',
        'var(--app-border)',
        'var(--widget-border)',
        // An element token nobody has to set: unset it inherits the app border,
        // which is what the gauge track was approximating with #333.
        'var(--gauge-track, var(--app-border))',
    ]);
    const onCanvasText = textColor ?? '#ccc';
    /** Axis and legend labels. */
    const onCanvasMuted = mutedColor ?? '#888';
    /** Axis lines and the gauge's tick marks. */
    const onCanvasLine = lineColor ?? '#444';
    /** Grid lines behind the series. */
    const onCanvasGrid = gridColor ?? '#333';
    /** The unfilled part of the gauge arc. */
    const onCanvasTrack = trackColor ?? '#333';
    // Vertical marker at the current time on a time axis — forecasts, price curves and the day view
    // show where "now" sits between past and future.
    const echartNowLine = (o.echartNowLine as boolean | undefined) ?? false;
    // A category axis has no clock: the line goes to the category whose label contains this text
    // (e.g. "jetzt" for a payload labelled "heute 19:00", "▶ jetzt", "heute 21:00").
    const echartNowLineMatch = ((o.echartNowLineMatch as string | undefined) ?? '').trim().toLowerCase();
    // Text at the line ("jetzt", "jetzt {HH:mm}") — empty draws the bare line.
    const echartNowLineLabel = (o.echartNowLineLabel as string | undefined) ?? '';
    const echartNowLinePosition = o.echartNowLinePosition === 'bottom' ? 'bottom' : 'top';
    // The label sits on the card colour so it stays readable where it crosses a curve.
    const [nowLineColor, nowLabelBg] = useResolvedColors(containerRef, [
        (o.echartNowLineColor as string | undefined) || DEFAULT_NOW_LINE_COLOR,
        'var(--widget-bg, var(--app-bg))',
    ]);

    // Comparison mode names its bars on the x axis, so it only draws a legend when asked to (issue #742).
    const echartShowLegend = (o.echartShowLegend as boolean | undefined) ?? o.echartMode !== 'comparison';
    const echartLeftUnit = (o.echartLeftUnit as string | undefined) ?? '';
    const echartRightUnit = (o.echartRightUnit as string | undefined) ?? '';
    /**
     * Unit a series' numbers carry: its own `unit` first, then the one of its axis. An axis beyond
     * the right one (`yAxisIndex` 2+, axes added through echartJsonExtra) has no unit of the widget
     * — borrowing the left axis' "°C" for a rain series in mm would be wrong.
     */
    const unitFor = (s: EChartSeriesConfig | undefined, axisUnit?: string): string => {
        if (s?.unit !== undefined) return s.unit;
        if (axisUnit !== undefined) return axisUnit;
        const axis = s?.yAxisIndex ?? 0;
        return axis === 0 ? echartLeftUnit : axis === 1 ? echartRightUnit : '';
    };
    const echartLeftMin = o.echartLeftMin as number | string | undefined;
    const echartLeftMax = o.echartLeftMax as number | string | undefined;
    const echartRightMin = o.echartRightMin as number | string | undefined;
    const echartRightMax = o.echartRightMax as number | string | undefined;
    const echartJsonExtra = (o.echartJsonExtra as string | undefined) ?? '';
    // Both axis bounds can come from outside the config instead of being typed in: one datapoint
    // per bound (any mode), and in JSON mode a min/max block inside the payload itself (issue #550).
    const echartJsonAxisBounds = (o.echartJsonAxisBounds as boolean | undefined) ?? false;
    const leftMinDp = useDatapoint((o.echartLeftMinDp as string | undefined) ?? '');
    const leftMaxDp = useDatapoint((o.echartLeftMaxDp as string | undefined) ?? '');
    const rightMinDp = useDatapoint((o.echartRightMinDp as string | undefined) ?? '');
    const rightMaxDp = useDatapoint((o.echartRightMaxDp as string | undefined) ?? '');
    // Reference lines and bands (issue #959): fixed values or datapoint values, not in comparison mode.
    const refLineCfg =
        o.echartMode === 'comparison'
            ? NO_REF_LINES
            : ((o.echartRefLines as EChartRefLine[] | undefined) ?? NO_REF_LINES);
    const refLineStates = useTemplateStates(refLineDatapoints(refLineCfg));
    const refLineColors = useResolvedColors(
        containerRef,
        refLineCfg.map((l) => l.color || DEFAULT_REF_LINE_COLOR),
    );
    const echartShowYAxis = (o.echartShowYAxis as boolean | undefined) ?? true;
    // The right axis can be silenced on its own: a second series often only needs its own scale,
    // not a second set of numbers eating widget width (issue #541). Master switch still wins.
    const echartShowYAxisRight = echartShowYAxis && ((o.echartShowYAxisRight as boolean | undefined) ?? true);
    const echartShowXAxis = (o.echartShowXAxis as boolean | undefined) ?? true;
    const echartXLabelCount = o.echartXLabelCount as number | undefined;
    const echartShowGridLines = (o.echartShowGridLines as boolean | undefined) ?? true;
    // Charts whose values, axes and time span keep changing look broken while echarts morphs
    // one state into the next, so the animation can be switched off entirely (issue #574).
    const echartAnimation = (o.echartAnimation as boolean | undefined) ?? true;
    // Hover tooltip (and its axis pointer); written in every mode so a merging setOption turns it back on (#1040).
    const echartTooltip = (o.echartTooltip as boolean | undefined) ?? true;
    const echartShowCurrent = (o.echartShowCurrent as boolean | undefined) ?? true;
    // Rolling payloads can be sorted newest-first, so the "current" value is then the leftmost
    // point instead of the rightmost one (issue #549). Position of the block is free as well.
    const echartCurrentFrom = (o.echartCurrentFrom as 'last' | 'first' | undefined) ?? 'last';
    const echartCurrentAlign = (o.echartCurrentAlign as 'right' | 'left' | undefined) ?? 'right';
    const currentBlockCls = `flex items-center gap-2 shrink-0 ${echartCurrentAlign === 'left' ? 'order-first' : 'ml-auto'}`;
    // Where the period values go (issue #749): appended to the legend entries, or a row of their own
    // above the plot. Without a legend there is nothing to append to, so they take the row.
    const echartPeriodPlacement = (o.echartPeriodPlacement as 'legend' | 'row' | undefined) ?? 'legend';
    const echartMode = (o.echartMode as string | undefined) ?? 'timeseries';
    // Value labels at the data points. Comparison charts have always drawn them, so they stay
    // on there unless switched off explicitly; timeseries and JSON default to off (issue #543).
    const echartShowValues = (o.echartShowValues as boolean | undefined) ?? echartMode === 'comparison';
    /**
     * Per series the widget switch is only the default: bars usually want their numbers while the
     * temperature line over them reads better as a plain curve (issue #584).
     */
    const seriesShowValues = (s?: { showValues?: boolean }) => s?.showValues ?? echartShowValues;
    // Share of the stack total at the same data point, next to the value or instead of it
    // (issue #569). Only stacked series get one — see `stackShares`.
    const echartShowStackPercent = (o.echartShowStackPercent as boolean | undefined) ?? false;
    const isGauge = config.layout === ('gauge' as string);

    /** A stack share as a percentage. Whole percent is what a stack is read in; below 10 % one
     *  decimal keeps the thin slices apart instead of rounding a batch of them to the same 0 %. */
    const formatShare = (share: number) => `${formatNum(share * 100, share * 100 < 10 ? 1 : 0, numFmt)} %`;

    /**
     * Percentage suffix for the tooltip rows: each value's share of its stack at the hovered
     * index, computed from the rows echarts hands the formatter (issue #569). Stays empty while
     * the option is off, and for a stack only one series has a value at — 100 % of itself says
     * nothing.
     */
    const tooltipShare = (rows: { seriesIndex: number; num: number | null }[]) => {
        if (!echartShowStackPercent) return () => '';
        const acc = new Map<string, { total: number; count: number }>();
        for (const r of rows) {
            const cfg = echartSeries[r.seriesIndex];
            const id = cfg ? stackIdFor(cfg) : undefined;
            if (!id || r.num === null) continue;
            const a = acc.get(id) ?? { total: 0, count: 0 };
            a.total += Math.abs(r.num);
            a.count++;
            acc.set(id, a);
        }
        return (seriesIndex: number, num: number | null) => {
            const cfg = echartSeries[seriesIndex];
            const id = cfg ? stackIdFor(cfg) : undefined;
            const a = id ? acc.get(id) : undefined;
            if (!a || a.count < 2 || a.total === 0 || num === null) return '';
            return ` <span style="opacity:.7">${formatShare(Math.abs(num) / a.total)}</span>`;
        };
    };

    /**
     * Data-point labels, identical in every mode: the tooltip's formatter and the axis' unit.
     * `share` yields this series' share of its stack at a data index, and is only passed for
     * series that are actually stacked.
     */
    const valueLabel = (
        unit: string,
        opts: {
            /** Write the label into the mark instead of above it. */
            inside?: boolean;
            share?: (dataIndex: number) => number | null;
            /** Series the label belongs to — brings its own switch and its label interval. */
            series?: EChartSeriesConfig;
            /**
             * Point count of that series, so "every n-th" counts back from the newest point.
             * Omitted where one data item is a whole series (comparison mode) and thinning out
             * would silence entire bars.
             */
            count?: number;
        } = {},
    ) => {
        const { inside = false, share, series, count } = opts;
        const show = seriesShowValues(series);
        const withShare = echartShowStackPercent && !!share;
        if (!show && !withShare) return { show: false };
        // A dense series turns into a wall of numbers; every second or third point is enough to
        // read it by (issue #584). Counted from the last point, which keeps its label.
        const interval = count === undefined ? 1 : Math.max(1, Math.round(series?.labelInterval ?? 1));
        // A series drawn below the zero line (value factor ×−1, issue #594) has its "top" AT the
        // axis, so a label placed there lands inside the bars above it — put it under the mark.
        const drawsNegative = transformSign(series?.valueFactor) === -1;
        return {
            show: true,
            position: inside ? 'inside' : drawsNegative ? 'bottom' : 'top',
            color: inside ? '#fff' : onCanvasMuted,
            fontSize: 10,
            formatter: (p: { value: number | [number, number] | null; dataIndex: number }) => {
                const v = Array.isArray(p.value) ? p.value[1] : p.value;
                if (v === null || v === undefined) return '';
                if (interval > 1 && ((count ?? 0) - 1 - p.dataIndex) % interval !== 0) return '';
                const parts: string[] = [];
                if (show) parts.push(fmtWithUnit(v, series, unit));
                if (withShare) {
                    const s = share(p.dataIndex);
                    // Both on: the percentage is the aside, so it goes in brackets behind the value.
                    if (s !== null) parts.push(show ? `(${formatShare(s)})` : formatShare(s));
                }
                return parts.join(' ');
            },
        };
    };
    /**
     * Whether some value label sits ABOVE its mark and needs room under the legend (issue #713).
     * Stacked bars write theirs inside the bar, series drawn below zero put them underneath.
     */
    const labelsAbove = echartSeries.some(
        (s) =>
            (seriesShowValues(s) || (echartShowStackPercent && !!s.stack)) &&
            !(s.stack && s.chartType === 'bar') &&
            transformSign(s.valueFactor) !== -1,
    );
    /** Line labels hang on the symbols — echarts creates none while `showSymbol` is off. A
     *  percentage-only chart therefore needs them on the stacked series, and only there. */
    const labelSymbols = (s: EChartSeriesConfig) => seriesShowValues(s) || (echartShowStackPercent && !!s.stack);

    // ── Single widget-level range shared by all series (frontend-switchable unless locked) ──
    // Falls back to the first series' former per-series range so upgraded widgets keep their window.
    const cfgRange = (o.echartRange as EChartTimeRange | undefined) ?? echartSeries[0]?.historyRange ?? '24h';
    const cfgCustomVal =
        (o.echartRangeCustomValue as number | undefined) ?? echartSeries[0]?.historyRangeCustomValue ?? 24;
    const cfgCustomUnit =
        (o.echartRangeCustomUnit as RangeUnit | undefined) ?? echartSeries[0]?.historyRangeCustomUnit ?? 'h';
    const lockRange = o.lockRange === true;
    const chipSize = chartControlSize(o.rangeChipSize);
    const chipsBelow = chartControlsBelow(o.rangeChipPosition);
    const navSize = chartControlSize(o.navSize);
    const navBelow = chartControlsBelow(o.navPosition);
    // User-defined chips (issue #709) replace the presets AND the single custom chip below.
    const userChips = parseRangeChips(o.rangeChips as string[] | undefined, t);
    // Which presets the frontend selector offers (config-selectable; default: all).
    const cfgVisibleRanges = o.echartVisibleRanges as EChartTimeRange[] | undefined;
    const visibleRanges =
        cfgVisibleRanges && cfgVisibleRanges.length > 0
            ? PRESET_RANGES.filter((r) => cfgVisibleRanges.includes(r))
            : PRESET_RANGES;
    const chipList: RangeChip[] =
        userChips.length > 0
            ? userChips
            : [
                  ...visibleRanges.map((r) => ({ key: r, range: r, label: chartRangeLabel(r, t) })),
                  ...(cfgRange === 'custom'
                      ? [
                            {
                                key: rangeKey('custom', cfgCustomVal, cfgCustomUnit),
                                range: 'custom' as const,
                                value: cfgCustomVal,
                                unit: cfgCustomUnit,
                                label:
                                    cfgCustomUnit === 'h'
                                        ? `${cfgCustomVal} ${t('echart.unitHoursShort')}`
                                        : cfgCustomUnit === 'd'
                                          ? `${cfgCustomVal} ${
                                                cfgCustomVal === 1 ? t('echart.daySingular') : t('echart.dayPlural')
                                            }`
                                          : rangeLabel(cfgCustomVal, cfgCustomUnit, t),
                            },
                        ]
                      : []),
              ];
    // A configured default that is not among the user's chips would leave no chip lit — start on
    // the first one instead. A locked range keeps its configured window regardless. A chip with a
    // lead (`2d+36h`) still counts as the configured `2d` and brings its lead along.
    const cfgKey = rangeKey(cfgRange, cfgCustomVal, cfgCustomUnit);
    const startChip =
        !lockRange && userChips.length > 0
            ? (userChips.find((c) => rangeKey(c.range, c.value, c.unit) === cfgKey) ?? userChips[0])
            : null;
    const startRange = startChip?.range ?? cfgRange;
    const startCustomVal = startChip?.value ?? cfgCustomVal;
    const startCustomUnit = startChip?.unit ?? cfgCustomUnit;

    // Forecasts (points after now, written with their own timestamps) — time series only.
    const isTimeseries = echartMode === 'timeseries';
    const navFuture = isTimeseries ? parseNavFuture(o.echartNavFuture) : ({ kind: 'none' } as const);
    const navCurrent = isTimeseries && o.echartNavCurrent === 'starts-today' ? 'starts-today' : 'contains-now';

    // Popup charts opened from a value-display widget carry no history instance to inherit.
    // Detect the adapter per series from its resolved datapoint — auto-select the sole one,
    // or offer a selection field when several exist.
    const autoHistory = o.autoHistoryInstance === true;
    const { resolved, setPicked } = useAutoHistoryInstances(echartSeries, autoHistory);
    const historySeries = echartSeries.map((s) => ({
        ...s,
        historyInstance: s.historyInstance ?? resolved[s.id]?.instance,
    }));
    // ▶ runs up to the newest forecast point — found by a probe of its own.
    const newest = useHistoryNewest(
        historySeries,
        navFuture.kind === 'data' && o.echartDayNav === true && echartMode === 'timeseries',
        connected,
    );

    // Active range + paging (‹ › ⇥ 📅, issue #871), linked through the group and the datapoints.
    const nav = useChartNav({
        startRange,
        startCustomValue: startCustomVal,
        startCustomUnit,
        lockRange,
        paging: o.echartDayNav === true,
        startOnCurrent: o.echartDayNavDefault === true,
        anchor: o.echartNavAnchor === 'start' ? 'start' : 'end',
        startLead: startChip?.lead,
        future: navFuture,
        newest,
        current: navCurrent,
        group: typeof o.echartNavGroup === 'string' ? o.echartNavGroup.trim() : '',
        groupMode: o.echartNavGroupMode === 'date' ? 'date' : 'all',
        dateDp: (o.echartNavDateDp as string | undefined) ?? '',
        endDp: (o.echartNavEndDp as string | undefined) ?? '',
        freeRange: o.echartNavFreeRange === true,
        idleResetMinutes: Number(o.echartNavIdleReset) || 0,
        rangeDp: (o.echartNavRangeDp as string | undefined) ?? '',
        commandDp: (o.echartNavCommandDp as string | undefined) ?? '',
    });
    const activeRange = nav.range;
    const activeCustomVal = nav.customValue;
    const activeCustomUnit = nav.customUnit;
    const dayNav = nav.paging;
    // The absolute window while paging — every series is pinned to it.
    const dayWindow = nav.window;
    // Lead of the rolling window into the future: the chip's own (`2d+36h`), else the global one.
    const leadMs =
        isTimeseries && !dayWindow && activeRange !== 'total'
            ? (parseLead(nav.lead ?? (o.echartRangeLead as string | undefined)) ?? 0)
            : 0;
    // The rolling window with lead, framed exactly — the axis must not end at the newest point.
    const leadWindow = (() => {
        if (leadMs <= 0) return null;
        const end = Date.now() + leadMs;
        return { start: end - rangeToMs(activeRange, activeCustomVal, activeCustomUnit), end };
    })();
    // Points after now are data, not artefacts — the fetch neither stops at now nor trims them.
    const futureOn = isTimeseries && (navFuture.kind !== 'none' || leadMs > 0 || navCurrent === 'starts-today');

    // ── Bar interval of the counter (`delta`) series (issue #1036) ──
    // Three layers, the first that is set wins: the interval chip picked in the frontend, the
    // interval of the active range chip (`2y/M`), the series' own setting.
    const intervalChips = parseIntervalChips(o.intervalChips as string[] | undefined);
    const hasDelta = echartSeries.some((s) => s.aggregate === 'delta');
    const activeChip = chipList.find((c) => c.key === nav.chipKey);
    const [pickedBucket, setPickedBucket] = useState<DeltaBucketSetting | null>(null);
    // A range chip that names its own interval takes over again when it is picked.
    const chipBucket = activeChip?.bucket;
    useEffect(() => {
        if (chipBucket) setPickedBucket(null);
    }, [nav.chipKey, chipBucket]);
    // Window the interval is judged against — `total` has no known length up front.
    const bucketWindowMs = dayWindow
        ? dayWindow.end - dayWindow.start
        : activeRange === 'total'
          ? null
          : rangeToMs(activeRange, activeCustomVal, activeCustomUnit);
    /** An interval that would give more than 1500 bars or not even one is not offered. */
    const intervalUsable = (b: DeltaBucketSetting) => {
        if (b === 'auto' || bucketWindowMs === null) return true;
        const n = approxBucketCount(b, bucketWindowMs);
        return n <= 1500 && n >= 1;
    };
    const bucketOverride: DeltaBucketSetting | undefined =
        pickedBucket && intervalUsable(pickedBucket) ? pickedBucket : chipBucket;
    // What the interval bar lights up: the override, else what the first counter series is set to.
    const shownBucket: DeltaBucketSetting =
        bucketOverride ?? echartSeries.find((s) => s.aggregate === 'delta')?.deltaBucket ?? 'hour';

    /**
     * Where a series takes its data from, with the mode having the last word. The JSON mode reads
     * every series out of its datapoint value — that is what the mode IS — so it overrides the
     * stored source instead of rewriting it: switching the mode has to be lossless, or a chart
     * that once passed through another mode comes back with its sources flattened.
     */
    const sourceOf = (s: EChartSeriesConfig): 'history' | 'json' | 'formula' | 'weather' =>
        echartMode === 'json' ? 'json' : (s.source ?? 'history');

    // All series share the single widget-level range; auto-resolved instances fill in where none
    // is configured.
    const effectiveSeries = echartSeries.map((s) => ({
        ...s,
        source: sourceOf(s),
        // JSON series never carry a history instance — auto-detection must not graft one on,
        // or the range selector would appear for data that has no time window.
        historyInstance:
            sourceOf(s) === 'json' || sourceOf(s) === 'weather'
                ? undefined
                : (s.historyInstance ?? resolved[s.id]?.instance),
        // A shifted comparison bar is the last reading at the shifted "now" (issue #730) — raw rows,
        // not the average of the window's last bucket. An explicit aggregate stays.
        aggregate: echartMode === 'comparison' && !s.aggregate && seriesTimeShift(s) ? ('none' as const) : s.aggregate,
        deltaBucket: s.aggregate === 'delta' && bucketOverride ? bucketOverride : s.deltaBucket,
        historyRange: activeRange,
        historyRangeCustomValue: activeCustomVal,
        historyRangeCustomUnit: activeCustomUnit,
        // Day mode pins all series to one absolute calendar-day window.
        historyStart: dayWindow?.start,
        historyEnd: dayWindow?.end,
        historyLead: leadMs > 0 ? leadMs : undefined,
        historyFuture: futureOn || undefined,
    }));

    // A formula series may read every input from its own instance (#930).
    // A weather series has a time window like history (its forecast pages and zooms the same way).
    const hasHistory = effectiveSeries.some(
        (s) =>
            !!s.historyInstance ||
            s.source === 'weather' ||
            (s.source === 'formula' && !!s.formulaInputs?.some((i) => !!i.historyInstance)),
    );

    // Series whose resolved DP has several history adapters → render a selection field each.
    const instancePickers = autoHistory
        ? echartSeries
              .filter((s) => !s.historyInstance && (resolved[s.id]?.adapters.length ?? 0) > 1)
              .map((s) => ({
                  id: s.id,
                  name: s.name,
                  adapters: resolved[s.id]!.adapters,
                  value: resolved[s.id]!.instance ?? '',
              }))
        : [];

    // Live values held back to at most one batch per interval (issue #1015).
    const liveIntervalMs = Math.max(0, Number(o.echartLiveInterval) || 0) * 1000;
    const seriesDataMap = useMultiSeriesData(effectiveSeries, connected, subscribe, getState, liveIntervalMs);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const chartRef = useRef<any>(null);
    // The JSON branch redraws with `notMerge`, which drops series hidden via the legend. The
    // selection is kept here and written back as `legend.selected` on every redraw (issue #1014).
    const jsonLegendSelRef = useRef<Record<string, boolean>>({});
    const jsonLegendEvents = useMemo(() => {
        const keep = (e: { selected?: Record<string, boolean> }) => {
            if (e?.selected) jsonLegendSelRef.current = { ...e.selected };
        };
        // A click toggles (`legendselectchanged`); the select/unselect actions report on their own.
        return {
            legendselectchanged: keep,
            legendselected: keep,
            legendunselected: keep,
            legendselectall: keep,
            legendinverseselect: keep,
        };
    }, []);
    const [hasSize, setHasSize] = useState(false);
    // The legend wraps at the chart's width, so the grid can only clear it once we know that width.
    const [chartWidth, setChartWidth] = useState(0);
    // The now line walks along by itself, also while no datapoint changes.
    const [nowTs, setNowTs] = useState(() => Date.now());
    useEffect(() => {
        if (!echartNowLine) return;
        setNowTs(Date.now());
        const id = setInterval(() => setNowTs(Date.now()), 30_000);
        return () => clearInterval(id);
    }, [echartNowLine]);
    /**
     * Puts the now line onto the first series as a markLine — a series of its own would need a
     * name-less carrier, and the merging `setOption` of the timeseries chart keeps a series the
     * option no longer lists. The markLine is therefore written always, empty when there is no
     * line. `at` is the x value — a time, or a category label — and null for no line.
     */
    const withNowLine = <S extends object>(series: S[], at: number | string | null): S[] => {
        if (series.length === 0) return series;
        const show = echartNowLine && at !== null;
        const text = formatNowLineLabel(echartNowLineLabel, nowTs);
        const markLine = {
            silent: true,
            symbol: 'none',
            animation: false,
            // 'end' is the top of a vertical line, 'start' the bottom. A negative distance pulls the
            // box from beyond the line's end back inside the grid, so it neither needs room above
            // the plot nor covers the x axis labels.
            label: text
                ? {
                      show: true,
                      formatter: () => text,
                      position: echartNowLinePosition === 'bottom' ? 'start' : 'end',
                      distance: -NOW_LABEL_HEIGHT,
                      color: nowLineColor ?? DEFAULT_NOW_LINE_COLOR,
                      fontSize: NOW_LABEL_FONT,
                      lineHeight: NOW_LABEL_LINE,
                      padding: [NOW_LABEL_PAD_V, 5],
                      borderRadius: 3,
                      backgroundColor: nowLabelBg ?? 'transparent',
                  }
                : { show: false },
            lineStyle: { color: nowLineColor ?? DEFAULT_NOW_LINE_COLOR, width: 1.5, type: 'solid' },
            data: show ? [{ xAxis: at }] : [],
        };
        return [{ ...series[0], markLine }, ...series.slice(1)];
    };
    /** The current time when it lies within the plotted span — an x-only markLine is never clipped
     *  by echarts and would otherwise be drawn beside the grid. */
    const nowWithin = (extent: { min: number; max: number } | null): number | null =>
        extent && nowTs >= extent.min && nowTs <= extent.max ? nowTs : null;
    // Single ResizeObserver handles both initial sizing and tab-switch resize.
    // Avoids the two-effect race where the first effect returns early on visible
    // mount and the second effect never fires when switching to a hidden tab.
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const check = () => {
            const w = containerRef.current?.clientWidth ?? 0;
            const h = containerRef.current?.clientHeight ?? 0;
            if (w > 0 && h > 0) {
                setHasSize(true);
                setChartWidth(w);
                chartRef.current?.getEchartsInstance?.()?.resize?.();
            }
        };
        check();
        const ro = new ResizeObserver(check);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    /** `grid.top` below the legend (if any) and, when needed, the value labels on the highest mark. */
    const gridTop = (names: string[], legend: boolean) => {
        const top = legend ? legendGridTop(names, chartWidth, AXIS_GAP_V) : AXIS_GAP_V;
        return labelsAbove ? valueLabelGridTop(top, legend) : top;
    };

    // Dense series would otherwise stamp a label on every single point; echarts drops the
    // ones that would collide and keeps the rest readable.
    // The label of a point on the plot edge is centred on it and half of it hangs over the canvas —
    // the grid only reserves room for axis labels. It is pushed back inside instead (issue #703):
    // inside the PLOT, not just the canvas — clamped to the canvas alone, the first label of a
    // category chart lands on the y-axis numbers beside it.
    // The shift is measured from the point (`rect`), not from `labelRect`: echarts calls this again
    // on every relayout and hands in the rect AFTER the previous shift, so "already inside, dx 0"
    // would snap the label back to the middle of its point.
    const valueLabelLayout =
        echartSeries.some((s) => seriesShowValues(s)) || echartShowStackPercent
            ? (p: { rect: { x: number; width: number }; labelRect: { x: number; width: number } }) => {
                  const inst = chartRef.current?.getEchartsInstance?.();
                  const width: number = inst?.getWidth?.() ?? chartWidth;
                  const plot = plotRect(inst);
                  const lo = plot ? Math.max(LABEL_INSET, plot.x) : LABEL_INSET;
                  const hi = plot ? Math.min(width - LABEL_INSET, plot.x + plot.width) : width - LABEL_INSET;
                  const w = p.labelRect.width;
                  const left = p.rect.x + p.rect.width / 2 - w / 2; // where the centred label starts
                  let dx = 0;
                  if (left < lo) dx = lo - left;
                  else if (width > 0 && left + w > hi) dx = hi - left - w;
                  return { hideOverlap: true, dx };
              }
            : undefined;

    const allLoading = echartSeries.length > 0 && echartSeries.every((s) => seriesDataMap.get(s.id)?.loading);
    // A JSON series fills `points`, never `data` — both count as "there is something to draw",
    // or a timeseries chart fed only by JSON payloads would claim to have no data (issue #595).
    const hasAnyData = echartSeries.some((s) => {
        const r = seriesDataMap.get(s.id);
        return (r?.data.length ?? 0) > 0 || (r?.points?.length ?? 0) > 0;
    });
    // The first history adapter error among the series; with every series failing and nothing
    // left to draw it replaces the chart, otherwise it sits in the corner.
    const historyError = echartSeries.map((s) => seriesDataMap.get(s.id)?.error).find((e) => !!e);
    const allFailed = !!historyError && !hasAnyData && echartSeries.every((s) => !!seriesDataMap.get(s.id)?.error);

    // In the popup editor the series datapoints are {{placeholders}} that can't resolve,
    // so there is no real data. Render representative sample curves instead of "Keine Daten".
    const isPreview =
        editMode &&
        echartSeries.length > 0 &&
        !hasAnyData &&
        echartSeries.some((s) => (s.datapointId ?? '').includes('{{'));
    const previewData = isPreview ? echartSeries.map((_, idx) => samplePreviewSeries(idx)) : null;
    // A window without records renders as a flat line instead of "Keine Daten":
    //   • day mode: flat zero — the browsed day simply had nothing to log (e.g. no rain);
    //   • rolling range: flat at the current value — a change-logged datapoint that
    //     didn't change in the window has been constant at its live value the whole time.
    // Either way the line stops at now: a series without records has nothing to say about the
    // future, so a window lying wholly ahead (forecast paging) draws no line at all — a measured
    // series would otherwise sit there as a flat 0 next to the forecast.
    const flatLineData = (current: number | null): [number, number][] => {
        const now = Date.now();
        if (dayWindow) {
            const end = Math.min(dayWindow.end, now);
            if (end <= dayWindow.start) return [];
            return [
                [dayWindow.start, 0],
                [end, 0],
            ];
        }
        const val = current ?? 0;
        if (leadWindow) {
            if (now <= leadWindow.start) return [];
            return [
                [leadWindow.start, val],
                [now, val],
            ];
        }
        // `total` reports its floor (decades) rather than a real span — framing a flat line across
        // it would stretch the x axis over 20 empty years. With no records there is no recording
        // start to show anyway, so fall back to a day.
        const span = activeRange === 'total' ? 86_400_000 : rangeToMs(activeRange, activeCustomVal, activeCustomUnit);
        return [
            [now - span, val],
            [now, val],
        ];
    };
    /**
     * A JSON series' points as coordinates on the shared time axis (issue #595). Its labels are
     * timestamps rather than display labels, so the payload plots next to history data without
     * any resampling. Entries whose label is no timestamp are dropped: the time axis has no place
     * to put them, and the pure JSON mode's category axis is not available here.
     */
    const jsonTimePoints = (id: string): [number, number][] =>
        (seriesDataMap.get(id)?.points ?? [])
            .map((p): [number, number] | null => {
                const ts = parseTimeLabel(p.label);
                return ts === null ? null : [ts, p.value];
            })
            .filter((p): p is [number, number] => p !== null)
            .sort((a, b) => a[0] - b[0]);
    // Every point of a JSON series dropped for want of a timestamp: on the shared time axis a
    // label like "01" has no x coordinate. The payload DID parse, so `hasAnyData` says yes and the
    // chart would draw an empty frame with no explanation — only the mode with the category axis
    // can show labels like that, and the empty state says so.
    const jsonLabelsNoTime =
        echartMode !== 'json' &&
        echartMode !== 'comparison' &&
        echartSeries.length > 0 &&
        echartSeries.some((s) => sourceOf(s) === 'json' && (seriesDataMap.get(s.id)?.points?.length ?? 0) > 0) &&
        echartSeries.every((s) =>
            sourceOf(s) === 'json'
                ? jsonTimePoints(s.id).length === 0
                : (seriesDataMap.get(s.id)?.data.length ?? 0) === 0,
        );
    const seriesData = (idx: number, id: string): [number, number][] => {
        if (previewData) return previewData[idx];
        // JSON series bring their whole dataset in the datapoint value — no history, and hence
        // no flat-line fallback either: an empty payload simply has nothing to draw.
        const cfg = echartSeries[idx];
        if (cfg && sourceOf(cfg) === 'json') return jsonTimePoints(id);
        const r = seriesDataMap.get(id);
        const data = r?.data ?? [];
        // A delta series has no "constant since the last log" reading to draw flat — an empty
        // window simply means nothing was consumed, and no bars is the honest picture.
        if (echartSeries[idx]?.aggregate === 'delta') return data;
        // A failed query is no empty window — a flat line would pass the error off as data.
        if (r?.error) return data;
        if (data.length === 0 && r && !r.loading && (dayWindow !== null || !!effectiveSeries[idx]?.historyInstance)) {
            return flatLineData(r.current);
        }
        return data;
    };
    const seriesCurrent = (idx: number, id: string): number | null => {
        const fromFirst = echartCurrentFrom === 'first';
        if (previewData) {
            const pts = previewData[idx];
            return (fromFirst ? pts[0] : pts[pts.length - 1])[1];
        }
        // On the time axis a JSON payload is read in chronological order, not in the order the
        // array happens to be in — "last" has to mean the latest point, not the bottom row.
        const cfgCur = echartSeries[idx];
        if (cfgCur && sourceOf(cfgCur) === 'json') {
            const pts = jsonTimePoints(id);
            if (pts.length === 0) return seriesDataMap.get(id)?.current ?? null;
            return (fromFirst ? pts[0] : pts[pts.length - 1])[1];
        }
        const entry = seriesDataMap.get(id);
        let current = entry?.current ?? null;
        // "First" means the leftmost plotted point — the newest one for newest-first payloads.
        if (fromFirst) {
            const head = entry?.data?.[0]?.[1] ?? entry?.points?.[0]?.value;
            if (head !== undefined) current = head;
        }
        if (dayWindow && current === null && !entry?.loading) return 0;
        return current;
    };
    /**
     * Period value of each series over the charted window (issue #749), null where it has none.
     * A delta series reads it off its bars, so it grows with the live bar; every other history
     * series has a query of its own (see `periodFetch`). The preview reduces its sample curve.
     */
    const periodValues = echartSeries.map((s, idx): number | null => {
        const kind = s.periodValue;
        if (!kind || sourceOf(s) === 'json') return null;
        if (previewData) {
            const pts = previewData[idx];
            if (pts.length === 0) return null;
            return reducePeriod(kind, pts, pts[0][0], pts[pts.length - 1][0]);
        }
        // Delta bars and calendar sums carry the period in their bars: the sum of the months.
        if (s.aggregate === 'delta' || (s.aggregate === 'total' && s.deltaBucket))
            return periodFromBars(kind, seriesDataMap.get(s.id)?.data ?? []);
        return seriesDataMap.get(s.id)?.period ?? null;
    });
    /** A period value as text — never through the value texts: a sum of 3 is no "Heizen". */
    const periodText = (idx: number): string | null => {
        const v = periodValues[idx];
        if (v === null) return null;
        const cfg = echartSeries[idx];
        // The area under a curve carries an hour in its unit: W → Wh, kW → kWh (#930).
        const unit = cfg.periodValue === 'integral' && unitFor(cfg) ? `${unitFor(cfg)}h` : unitFor(cfg);
        return `${fmtSeries(v, cfg)}${unit ? ` ${unit}` : ''}`;
    };
    const periodInLegend = echartShowLegend && echartPeriodPlacement === 'legend';
    const periodRow = periodInLegend
        ? []
        : echartSeries
              .map((s, idx) => ({ s, color: colorAt(idx), text: periodText(idx) }))
              .filter((p): p is { s: EChartSeriesConfig; color: string; text: string } => p.text !== null);
    const periodLegendTexts = new Map<string, string>();
    if (periodInLegend) {
        echartSeries.forEach((s, idx) => {
            const text = periodText(idx);
            if (text !== null && !periodLegendTexts.has(s.name)) periodLegendTexts.set(s.name, text);
        });
    }
    /** Legend entry with the period value behind the name. */
    const legendLabel = (name: string) => {
        const text = periodLegendTexts.get(name);
        return text ? `${name}: ${text}` : name;
    };

    // Delta series draw no synthetic flat line, so "has history" alone doesn't mean there is
    // anything to render — an all-delta widget without bars must say "no data" rather than
    // show an empty axis frame.
    const allDelta = echartSeries.length > 0 && echartSeries.every((s) => s.aggregate === 'delta');
    const effHasData =
        !jsonLabelsNoTime &&
        (isPreview ||
            hasAnyData ||
            (echartSeries.length > 0 && !allLoading && !allDelta && !allFailed && (dayWindow !== null || hasHistory)));
    const effLoading = !isPreview && allLoading;

    // ── Shared y axes and current-value block (used by the timeseries and JSON branches) ──
    const hasRightAxis = echartSeries.some((s) => (s.yAxisIndex ?? 0) === 1);

    // Bounds a JSON payload asks for, per axis: the first series on that axis whose payload carries
    // a block wins — two payloads disagreeing about one axis cannot both be honoured.
    const jsonBoundsFor = (axis: 0 | 1): JsonAxisBounds | undefined => {
        if (!echartJsonAxisBounds) return undefined;
        for (const s of echartSeries) {
            if ((s.yAxisIndex ?? 0) !== axis) continue;
            const b = seriesDataMap.get(s.id)?.bounds;
            if (b && (b.min !== undefined || b.max !== undefined)) return b;
        }
        return undefined;
    };
    const jsonLeft = jsonBoundsFor(0);
    const jsonRight = jsonBoundsFor(1);
    // A bound datapoint is the most explicit choice, so it wins over the payload, and the payload
    // over the value typed into the config.
    const leftMin = boundValue(leftMinDp.value) ?? jsonLeft?.min ?? echartLeftMin;
    const leftMax = boundValue(leftMaxDp.value) ?? jsonLeft?.max ?? echartLeftMax;
    const rightMin = boundValue(rightMinDp.value) ?? jsonRight?.min ?? echartRightMin;
    const rightMax = boundValue(rightMaxDp.value) ?? jsonRight?.max ?? echartRightMax;
    // A stack is read as "these parts add up to that whole", which only works from a zero
    // baseline: cut the axis at 100 and the bottom band looks like it floats, while the band
    // heights stop being proportional to the values (issue #541). An explicit min still wins.
    // Bars and stacks are read from the zero line, and the grid lines have to come from an axis
    // that actually carries series — see utils/chartAxis (issue #594).
    const zeroBased = (axis: number) => axisIsZeroBased(echartSeries, axis);
    const gridAxis = gridLineAxis(echartSeries);
    const showGridOn = (axis: 0 | 1) => echartShowYAxis && echartShowGridLines && gridAxis === axis;

    // `{value}` hands the tick through unformatted, and with min/max on "Auto" (`dataMin`/
    // `dataMax`) the outermost ticks are raw samples — 16.759028325055955 °C instead of
    // 16.76 °C (issue #548). Run every tick through the widget's decimals/number format.
    // On an axis described by value texts a tick without one stays blank (`textOnly`, #1137).
    const axisLabelFormatter =
        (unit: string, labels: Map<number, string> = new Map(), bool = false, textOnly = false) =>
        (v: number): string =>
            labels.get(v) ?? (textOnly ? '' : `${formatNum(v, bool ? 0 : decimals, numFmt)}${unit ? ` ${unit}` : ''}`);
    /** The values plotted on an axis. */
    const axisValues = (axis: number): number[] =>
        echartSeries
            .filter((s) => (s.yAxisIndex ?? 0) === axis)
            .flatMap((s) => {
                const r = seriesDataMap.get(s.id);
                return [...(r?.data ?? []).map((p) => p[1]), ...(r?.points ?? []).map((p) => p.value)];
            })
            .filter((v) => Number.isFinite(v));
    const textOnlyAxis = (axis: number, labels: Map<number, string>) => axisIsTextOnly(labels, axisValues(axis));
    // A boolean axis spans exactly 0…1 in one step; an explicit bound still wins (issue #718).
    const boolAxis = (axis: number) => axisIsBoolean(echartSeries, axis, isBoolSeries);
    /**
     * Extra keys of an axis with booleans or value texts. Texts sit on whole numbers as a rule
     * (0/1/2 = Aus/Heizen/Kühlen), so such an axis keeps its ticks on integers — an interval of 0.5
     * would label only every second tick.
     */
    const axisExtras = (axis: number, labels: Map<number, string>, min: unknown, max: unknown) => {
        if (boolAxis(axis)) {
            return {
                interval: 1,
                ...(min === undefined ? { min: 0 } : {}),
                ...(max === undefined ? { max: 1 } : {}),
            };
        }
        return labels.size > 0 && [...labels.keys()].every(Number.isInteger) ? { minInterval: 1 } : {};
    };

    const leftAxis: Record<string, unknown> = {
        // Ids keep the axes matched under `replaceMerge` instead of recreated (issue #1015).
        id: 'y-left',
        type: 'value',
        // Fit the axis to the data range instead of forcing zero in — otherwise a
        // line at e.g. 200–250 sits at the top with the whole 0–200 band left blank.
        // Bars and stacks are the exception; see `zeroBased`.
        scale: !zeroBased(0) || leftMin !== undefined,
        axisLabel: {
            show: echartShowYAxis,
            color: onCanvasMuted,
            fontSize: 10,
            formatter: axisLabelFormatter(
                echartLeftUnit,
                leftValueLabels,
                boolAxis(0),
                textOnlyAxis(0, leftValueLabels),
            ),
        },
        axisTick: { show: echartShowYAxis },
        axisLine: { show: echartShowYAxis, lineStyle: { color: onCanvasLine } },
        splitLine: { show: showGridOn(0), lineStyle: { color: onCanvasGrid } },
        ...(leftMin !== undefined ? { min: leftMin } : {}),
        ...(leftMax !== undefined ? { max: leftMax } : {}),
        ...axisExtras(0, leftValueLabels, leftMin, leftMax),
    };

    const rightAxis: Record<string, unknown> = hasRightAxis
        ? {
              id: 'y-right',
              type: 'value',
              scale: !zeroBased(1) || rightMin !== undefined,
              axisLabel: {
                  show: echartShowYAxisRight,
                  color: onCanvasMuted,
                  fontSize: 10,
                  formatter: axisLabelFormatter(
                      echartRightUnit,
                      rightValueLabels,
                      boolAxis(1),
                      textOnlyAxis(1, rightValueLabels),
                  ),
              },
              axisTick: { show: echartShowYAxisRight },
              axisLine: { show: echartShowYAxisRight, lineStyle: { color: onCanvasLine } },
              splitLine: { show: showGridOn(1), lineStyle: { color: onCanvasGrid } },
              ...(rightMin !== undefined ? { min: rightMin } : {}),
              ...(rightMax !== undefined ? { max: rightMax } : {}),
              ...axisExtras(1, rightValueLabels, rightMin, rightMax),
          }
        : { id: 'y-right', show: false };

    // ── Own scales (issue #959) ──
    // Width of an axis' label strip, estimated from the numbers it will carry: echarts places an
    // axis with `offset` but does not move the next one out of its way, so a visible own scale has
    // to start behind the right axis' labels, and the plot has to leave room for them.
    const axisStripWidth = (
        axis: number,
        format: (v: number) => string,
        min?: number | string,
        max?: number | string,
    ): number => {
        const values = axisValues(axis);
        const lo = boundValue(min) ?? (values.length ? Math.min(...values) : 0);
        const hi = boundValue(max) ?? (values.length ? Math.max(...values) : 0);
        // A rounded tick beyond the data (96 → 100) can be a digit longer than either extreme.
        const widest = Math.max(...[lo, hi, 0].map((v) => labelTextWidth(format(v)))) + OWN_AXIS_DIGIT;
        return OWN_AXIS_LABEL_MARGIN + widest;
    };
    // Label strips per side, from the plot edge outwards: the left/right axis when it shows
    // labels, then every visible own scale on that side.
    const strips: Record<'left' | 'right', number[]> = {
        left: echartShowYAxis
            ? [
                  axisStripWidth(
                      0,
                      axisLabelFormatter(
                          echartLeftUnit,
                          leftValueLabels,
                          boolAxis(0),
                          textOnlyAxis(0, leftValueLabels),
                      ),
                      leftMin,
                      leftMax,
                  ),
              ]
            : [],
        right:
            hasRightAxis && echartShowYAxisRight
                ? [
                      axisStripWidth(
                          1,
                          axisLabelFormatter(
                              echartRightUnit,
                              rightValueLabels,
                              boolAxis(1),
                              textOnlyAxis(1, rightValueLabels),
                          ),
                          rightMin,
                          rightMax,
                      ),
                  ]
                : [],
    };
    const ownAxisList: Record<string, unknown>[] = ownAxes.map(({ index, series: s, side }) => {
        const show = s.ownAxisShow === true;
        const min = s.ownAxisMin;
        const max = s.ownAxisMax;
        const labels = axisValueLabels(echartSeries, index, seriesLabels);
        const format = axisLabelFormatter(unitFor(s), labels, boolAxis(index), textOnlyAxis(index, labels));
        const color = colorAt(echartSeries.indexOf(s));
        const offset = strips[side].reduce((sum, w) => sum + w + OWN_AXIS_GAP, 0);
        if (show) strips[side].push(axisStripWidth(index, format, min, max));
        return {
            id: `y-own-${index}`,
            type: 'value',
            position: side,
            offset: show ? offset : 0,
            show,
            scale: !zeroBased(index) || min !== undefined,
            axisLabel: { show, color, fontSize: 10, formatter: format },
            axisTick: { show },
            axisLine: { show, lineStyle: { color } },
            // One set of grid lines only — the left/right axis draws them (see gridLineAxis).
            splitLine: { show: false },
            ...(min !== undefined ? { min } : {}),
            ...(max !== undefined ? { max } : {}),
            ...axisExtras(index, labels, min, max),
        };
    });
    // The legacy containLabel measures every axis as if it sat at offset 0, so it reserves only
    // the widest strip; the stacked ones beyond it need the rest as extra grid margin.
    const extraMargin = (list: number[]) =>
        list.length > 1
            ? list.reduce((sum, w) => sum + w, 0) + OWN_AXIS_GAP * (list.length - 1) - Math.max(...list)
            : 0;
    const gridLeft = AXIS_GAP + extraMargin(strips.left);
    const gridRight = AXIS_GAP + extraMargin(strips.right);
    /**
     * A full `yAxis` array in echartJsonExtra replaces the widget's axes wholesale — own scales
     * included, and a series pointing at a missing axis breaks the whole chart. Put them back
     * behind whatever the array defines.
     */
    const keepOwnAxes = (opt: Record<string, unknown>): Record<string, unknown> => {
        if (ownAxes.length === 0 || !Array.isArray(opt.yAxis)) return opt;
        const yAxis = [...(opt.yAxis as unknown[])];
        ownAxes.forEach(({ index }, k) => {
            if (yAxis[index] === undefined) yAxis[index] = ownAxisList[k];
        });
        for (let i = 0; i < yAxis.length; i++) if (yAxis[i] === undefined) yAxis[i] = { show: false };
        return { ...opt, yAxis };
    };

    // ── Reference lines (issue #959) ──
    const refLines = resolveRefLines(refLineCfg, (id) => refLineStates[id]?.val, hasRightAxis);
    const refColorOf = (r: ResolvedRefLine) => refLineColors[r.index] ?? DEFAULT_REF_LINE_COLOR;
    const refTextOf = (r: ResolvedRefLine) => {
        const unit = r.axis === 1 ? echartRightUnit : echartLeftUnit;
        const fmt = (v: number) => `${formatNum(v, decimals, numFmt)}${unit ? ` ${unit}` : ''}`;
        const value = r.to === undefined ? fmt(r.from) : `${fmt(r.from)} – ${fmt(r.to)}`;
        const text = r.line.label?.trim() ?? '';
        return r.line.showValue ? (text ? `${text}: ${value}` : value) : text;
    };
    /** Carriers of the lines, appended behind the series; `x` pulls their values into the axis range. */
    const refSeries = (x: number | undefined) => refLineCarriers(refLines, x, refColorOf, refTextOf);
    /** Tooltip rows of the configured series only — the line carriers have nothing to say there. */
    const plottedOnly = (params: unknown): unknown =>
        Array.isArray(params)
            ? params.filter((p: { seriesIndex?: number }) => (p.seriesIndex ?? 0) < echartSeries.length)
            : params;

    // Current value(s) shown top-right — one per series, tinted with its colour.
    const currentValues = echartSeries
        .map((s, idx) => ({
            value: seriesCurrent(idx, s.id),
            color: colorAt(idx),
            unit: unitFor(s),
            // Kept around so the block can format each number the way its series asks for.
            series: s,
        }))
        .filter((c) => c.value !== null);

    const showCurrentBlock = echartShowCurrent && currentValues.length > 0;

    // Gauge mode: show first series' current value as a gauge
    if (isGauge) {
        const firstSeries = echartSeries[0];
        const gaugeValue = seriesCurrent(0, firstSeries?.id ?? '') ?? 0;
        const gaugeColor = colorAt(0);
        const gaugeUnit = unitFor(firstSeries, echartLeftUnit);

        const gaugeOption: Record<string, unknown> = {
            backgroundColor: 'transparent',
            animation: echartAnimation,
            series: [
                {
                    type: 'gauge',
                    // The gauge is a y axis too, so it takes the same bounds — but only real
                    // numbers: `dataMin`/`dataMax` mean nothing without a data range to read them
                    // from, and echarts would draw an empty dial.
                    ...(typeof leftMin === 'number' ? { min: leftMin } : {}),
                    ...(typeof leftMax === 'number' ? { max: leftMax } : {}),
                    radius: '85%',
                    progress: { show: true, width: 12 },
                    axisLine: { lineStyle: { width: 12, color: [[1, onCanvasTrack]] } },
                    axisTick: { show: false },
                    splitLine: { length: 8, lineStyle: { color: onCanvasLine, width: 1 } },
                    axisLabel: { color: onCanvasMuted, fontSize: 10 },
                    pointer: { show: true, length: '60%', width: 4 },
                    itemStyle: { color: gaugeColor },
                    detail: {
                        formatter: (v: number) => `${fmtSeries(v, firstSeries)}${gaugeUnit ? ` ${gaugeUnit}` : ''}`,
                        color: onCanvasText,
                        fontSize: 16,
                        offsetCenter: [0, '70%'],
                    },
                    title: { color: onCanvasMuted, fontSize: 11 },
                    data: [{ value: gaugeValue, name: firstSeries?.name ?? '' }],
                },
            ],
        };

        let mergedGauge = gaugeOption;
        if (echartJsonExtra) {
            try {
                const extra = JSON.parse(echartJsonExtra) as Record<string, unknown>;
                mergedGauge = deepMerge(gaugeOption, extra);
            } catch {
                // ignore invalid JSON
            }
        }

        return (
            <div ref={containerRef} className="aura-widget-row flex flex-col w-full h-full">
                <HeaderGroup>
                    {(showTitle || showIcon) && (
                        <TitleRow align={titleAlign} className="flex items-center gap-1 shrink-0 mb-1 min-w-0">
                            {showIcon && (
                                <WidgetIcon
                                    className="aura-widget-icon"
                                    size={iconSize}
                                    style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                                />
                            )}
                            {showTitle && (
                                <p
                                    className="aura-widget-title text-xs truncate flex-1 min-w-0"
                                    style={{
                                        '--aura-title-color': 'var(--text-secondary)',
                                        textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    }}
                                >
                                    {config.title}
                                </p>
                            )}
                            <HeaderSlotsInline />
                        </TitleRow>
                    )}
                    <HeaderSlotsRow2 />
                </HeaderGroup>
                <div className="flex-1 relative min-h-0">
                    {hasSize && (
                        <ReactECharts
                            ref={chartRef}
                            option={mergedGauge}
                            style={{ width: '100%', height: '100%' }}
                            opts={{ renderer: 'canvas' }}
                        />
                    )}
                </div>
            </div>
        );
    }

    // Comparison mode: categorical bar chart — each series = one bar with its current value
    if (echartMode === 'comparison') {
        const categories = echartSeries.map((s) => s.name);
        const values = echartSeries.map((s, idx) => seriesCurrent(idx, s.id));
        const hasData = values.some((v) => v !== null);
        // Every series is an echarts series of its own that only fills its own category, so the
        // legend can switch single bars off (issue #742). One shared stack keeps each bar centred
        // and full width in its slot instead of squeezing n bars side by side.
        const compSeries = echartSeries.map((s, idx) => ({
            type: 'bar',
            name: s.name,
            stack: 'comparison',
            itemStyle: { color: colorAt(idx) },
            data: values.map((v, i) => (i === idx ? v : null)),
            label: valueLabel(unitFor(s, echartLeftUnit), { series: s }),
            labelLayout: valueLabelLayout,
        }));
        const compLegendNames = echartSeries.map((s) => s.name);

        const compOption: Record<string, unknown> = {
            backgroundColor: 'transparent',
            animation: echartAnimation,
            tooltip: {
                trigger: 'axis',
                show: echartTooltip,
                backgroundColor: 'var(--app-surface, #1e1e1e)',
                borderColor: 'var(--app-border, #333)',
                textStyle: { color: 'var(--text-primary, #ccc)', fontSize: 11 },
                formatter: (params: unknown) => {
                    const items = plottedOnly(params) as {
                        seriesName: string;
                        value: number | null;
                        marker: string;
                        seriesIndex: number;
                    }[];
                    // Every category holds one bar; the other series sit there as empty items.
                    const p = items?.find((it) => it.value !== null && it.value !== undefined);
                    if (!p) return '';
                    const dispVal =
                        typeof p.value === 'number' ? fmtSeries(p.value, echartSeries[p.seriesIndex]) : p.value;
                    const unit = unitFor(echartSeries[p.seriesIndex], echartLeftUnit);
                    return `${p.marker} ${p.seriesName}: <b>${dispVal}${unit ? ` ${unit}` : ''}</b>`;
                },
            },
            legend: echartShowLegend
                ? { show: true, textStyle: { color: onCanvasMuted, fontSize: 11 }, top: LEGEND_TOP }
                : { show: false },
            grid: {
                left: AXIS_GAP,
                right: AXIS_GAP,
                top: echartShowLegend
                    ? gridTop(compLegendNames, true)
                    : labelsAbove
                      ? valueLabelGridTop(16, false)
                      : 16,
                bottom: AXIS_GAP_V,
                containLabel: true,
            },
            xAxis: {
                type: 'category',
                data: categories,
                show: echartShowXAxis,
                axisLabel: { show: echartShowXAxis, color: onCanvasMuted, fontSize: 10 },
                axisTick: { show: echartShowXAxis },
                axisLine: { show: echartShowXAxis, lineStyle: { color: onCanvasLine } },
                splitLine: { show: false },
            },
            yAxis: {
                type: 'value',
                axisLabel: {
                    show: echartShowYAxis,
                    color: onCanvasMuted,
                    fontSize: 10,
                    formatter: axisLabelFormatter(echartLeftUnit),
                },
                axisTick: { show: echartShowYAxis },
                axisLine: { show: echartShowYAxis, lineStyle: { color: onCanvasLine } },
                splitLine: { show: echartShowYAxis && echartShowGridLines, lineStyle: { color: onCanvasGrid } },
                ...(leftMin !== undefined ? { min: leftMin } : {}),
                ...(leftMax !== undefined ? { max: leftMax } : {}),
            },
            series: compSeries,
        };

        let mergedComp = compOption;
        if (echartJsonExtra) {
            try {
                const extra = JSON.parse(echartJsonExtra) as Record<string, unknown>;
                mergedComp = deepMerge(compOption, extra);
            } catch {
                /* ignore invalid JSON */
            }
        }

        return (
            <div ref={containerRef} className="aura-widget-row flex flex-col w-full h-full">
                <HeaderGroup>
                    {(showTitle || showIcon) && (
                        <TitleRow align={titleAlign} className="flex items-center gap-1 shrink-0 mb-1 min-w-0">
                            {showIcon && (
                                <WidgetIcon
                                    className="aura-widget-icon"
                                    size={iconSize}
                                    style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                                />
                            )}
                            {showTitle && (
                                <p
                                    className="aura-widget-title text-xs truncate flex-1 min-w-0"
                                    style={{
                                        '--aura-title-color': 'var(--text-secondary)',
                                        textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    }}
                                >
                                    {config.title}
                                </p>
                            )}
                            <HeaderSlotsInline />
                        </TitleRow>
                    )}
                    <HeaderSlotsRow2 />
                </HeaderGroup>
                <div className="flex-1 relative min-h-0">
                    {(echartSeries.length === 0 || !hasData) && (
                        <div
                            className="absolute inset-0 flex flex-col items-center justify-center gap-2"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            <BarChart2 size={28} strokeWidth={1.5} />
                            <span className="text-xs">{t('echart.noData')}</span>
                        </div>
                    )}
                    {hasSize && hasData && (
                        <ReactECharts
                            ref={chartRef}
                            option={mergedComp}
                            style={{ width: '100%', height: '100%' }}
                            opts={{ renderer: 'canvas' }}
                        />
                    )}
                </div>
            </div>
        );
    }

    // JSON mode: each series reads a label/value array straight out of its datapoint. The labels
    // form the x axis — as plain categories, or as a real time axis when they are timestamps
    // (`{"ts": "1785362400000", "val": 0}`, issue #509).
    if (echartMode === 'json') {
        const pointsPerSeries = echartSeries.map((s) => seriesDataMap.get(s.id)?.points ?? []);
        const jsonTimeAxis = o.echartJsonTimeAxis === true;

        // Category order: first series wins, labels only present in later series are appended.
        const categories: string[] = [];
        const seen = new Set<string>();
        if (!jsonTimeAxis) {
            for (const points of pointsPerSeries) {
                for (const p of points) {
                    if (seen.has(p.label)) continue;
                    seen.add(p.label);
                    categories.push(p.label);
                }
            }
        }

        // The category the now line marks: the first label containing the configured text.
        const nowCategory =
            !jsonTimeAxis && echartNowLineMatch
                ? (categories.find((c) => c.toLowerCase().includes(echartNowLineMatch)) ?? null)
                : null;

        // Time axis: labels become x coordinates. Entries whose label isn't a timestamp are
        // dropped — plotting them at an arbitrary position would be worse than omitting them.
        const timePointsPerSeries = jsonTimeAxis
            ? pointsPerSeries.map((points) =>
                  points
                      .map((p): [number, number] | null => {
                          const ts = parseTimeLabel(p.label);
                          return ts === null ? null : [ts, p.value];
                      })
                      .filter((p): p is [number, number] => p !== null)
                      .sort((a, b) => a[0] - b[0]),
              )
            : [];
        const jsonTimeExtent = jsonTimeAxis ? timeExtent(timePointsPerSeries) : null;

        // Labels missing from a series stay null so the line breaks instead of silently shifting
        // the remaining points onto the wrong categories.
        const jsonData: StackDatum[][] = echartSeries.map((_s, idx) => {
            if (jsonTimeAxis) return timePointsPerSeries[idx];
            const byLabel = new Map(pointsPerSeries[idx].map((p) => [p.label, p.value]));
            return categories.map((c) => byLabel.get(c) ?? null);
        });
        const jsonShares = stackShares(echartSeries, jsonData);

        const jsonSeriesList = echartSeries.map((s, idx) => {
            return {
                name: s.name,
                type: s.chartType === 'area' ? 'line' : s.chartType,
                // Stacked areas are read as bands, not as curves in front of each other, and are
                // therefore filled with the colour they were given — see `areaOpacityFor`.
                areaStyle: s.chartType === 'area' ? { opacity: areaOpacityFor(s) } : undefined,
                stack: stackIdFor(s),
                // A step line holds each value until the next one — smoothing would round the steps off.
                step: stepOf(s) ? 'end' : false,
                smooth: !stepOf(s) && (s.smooth ?? (s.chartType === 'line' || s.chartType === 'area')),
                smoothMonotone: 'x',
                // Stacked bands go without an outline — see `outlineWidthFor`.
                lineStyle: { width: outlineWidthFor(s), type: (s as JsonFannedSeries).lineType },
                itemStyle: { color: colorAt(idx) },
                data: jsonData[idx],
                yAxisIndex: s.yAxisIndex ?? 0,
                showSymbol: labelSymbols(s),
                // Above a stacked bar sits the next segment, so its label moves into the bar; on a
                // stacked line "inside" is the point itself, which is no better than "top".
                label: valueLabel(unitFor(s), {
                    inside: !!s.stack && s.chartType === 'bar',
                    share: s.stack ? (i: number) => jsonShares[idx]?.[i] ?? null : undefined,
                    series: s,
                    count: jsonData[idx].length,
                }),
                labelLayout: valueLabelLayout,
            };
        });

        const jsonHasData = jsonTimeAxis ? timePointsPerSeries.some((p) => p.length > 0) : categories.length > 0;

        // Own current-value block: the shared one is derived from history/preview data, which a
        // JSON series never has. Here "current" is simply the last point of the array.
        const jsonCurrentValues = echartSeries
            .map((s, idx) => {
                // On the time axis the points are sorted chronologically, so "last" means latest.
                const tp = timePointsPerSeries[idx] ?? [];
                const cp = pointsPerSeries[idx];
                const fromFirst = echartCurrentFrom === 'first';
                const tail = jsonTimeAxis
                    ? tp.length > 0
                        ? (fromFirst ? tp[0] : tp[tp.length - 1])[1]
                        : null
                    : cp.length > 0
                      ? (fromFirst ? cp[0] : cp[cp.length - 1]).value
                      : null;
                return {
                    value: tail,
                    color: colorAt(idx),
                    unit: unitFor(s),
                    series: s,
                };
            })
            .filter((c) => c.value !== null);
        const showJsonCurrent = echartShowCurrent && jsonCurrentValues.length > 0;

        const jsonLegendNames = jsonSeriesList.map((ser) => String(ser.name ?? ''));
        const jsonBoundaryGap = echartSeries.some((s) => s.chartType === 'bar');

        const jsonOption: Record<string, unknown> = {
            backgroundColor: 'transparent',
            animation: echartAnimation,
            tooltip: {
                trigger: 'axis',
                show: echartTooltip,
                backgroundColor: 'var(--app-surface, #1e1e1e)',
                borderColor: 'var(--app-border, #333)',
                textStyle: { color: 'var(--text-primary, #ccc)', fontSize: 11 },
                formatter: (params: unknown) => {
                    const items = plottedOnly(params) as {
                        axisValue: string | number;
                        seriesName: string;
                        value: number | [number, number] | null;
                        marker: string;
                        seriesIndex: number;
                    }[];
                    if (!items?.length) return '';
                    const rows = items
                        .map((p) => ({ ...p, num: Array.isArray(p.value) ? p.value[1] : p.value }))
                        .filter((p) => p.num !== null && p.num !== undefined);
                    const shareOf = tooltipShare(rows);
                    const lines = rows.map((p) => {
                        const seriesCfg = echartSeries[p.seriesIndex];
                        const unit = unitFor(seriesCfg);
                        return `${p.marker} ${p.seriesName}: <b>${fmtWithUnit(
                            p.num as number,
                            seriesCfg,
                            unit,
                            '\u202F',
                        )}</b>${shareOf(p.seriesIndex, p.num as number)}`;
                    });
                    const head = jsonTimeAxis
                        ? tooltipTimeLabel(
                              Number(items[0].axisValue),
                              undefined,
                              jsonTimeExtent,
                              t('echart.dateLocale'),
                          )
                        : items[0].axisValue;
                    return `${head}<br/>${lines.join('<br/>')}`;
                },
            },
            legend: echartShowLegend
                ? {
                      show: true,
                      textStyle: { color: onCanvasMuted, fontSize: 11 },
                      top: LEGEND_TOP,
                      data: jsonLegendNames,
                  }
                : { show: false },
            grid: {
                left: gridLeft,
                right: gridRight,
                top: gridTop(jsonLegendNames, echartShowLegend),
                bottom: AXIS_GAP_V,
                containLabel: true,
            },
            xAxis: jsonTimeAxis
                ? {
                      type: 'time',
                      show: echartShowXAxis,
                      axisLabel: { show: echartShowXAxis, color: onCanvasMuted, fontSize: 10, hideOverlap: true },
                      axisTick: { show: echartShowXAxis },
                      axisLine: { show: echartShowXAxis, lineStyle: { color: onCanvasLine } },
                      splitLine: { show: false },
                      splitNumber: echartXLabelCount && echartXLabelCount > 0 ? echartXLabelCount : 5,
                  }
                : {
                      type: 'category',
                      data: categories,
                      show: echartShowXAxis,
                      boundaryGap: jsonBoundaryGap,
                      // Without the gap the outer categories sit on the plot edge, and their
                      // centred labels hang over it — the legacy containLabel does not see that
                      // (issue #703). Aligned inward they stay whole.
                      axisLabel: {
                          show: echartShowXAxis,
                          color: onCanvasMuted,
                          fontSize: 10,
                          ...(jsonBoundaryGap ? {} : { alignMinLabel: 'left', alignMaxLabel: 'right' }),
                      },
                      axisTick: { show: echartShowXAxis },
                      axisLine: { show: echartShowXAxis, lineStyle: { color: onCanvasLine } },
                      splitLine: { show: false },
                  },
            yAxis: [leftAxis, rightAxis, ...ownAxisList],
            series: [
                ...withNowLine(jsonSeriesList, jsonTimeAxis ? nowWithin(jsonTimeExtent) : nowCategory),
                ...refSeries(jsonTimeAxis ? firstX(jsonData as unknown[][]) : categories.length > 0 ? 0 : undefined),
            ],
        };

        let mergedJson = jsonOption;
        if (echartJsonExtra) {
            try {
                const extra = JSON.parse(echartJsonExtra) as Record<string, unknown>;
                mergedJson = keepOwnAxes(deepMerge(jsonOption, extra));
            } catch {
                /* ignore invalid JSON */
            }
        }
        // Applied after the extra JSON: a `legend.selected` there is the start state, the clicks win.
        const keptSel = Object.fromEntries(
            Object.entries(jsonLegendSelRef.current).filter(([name]) => jsonLegendNames.includes(name)),
        );
        if (echartShowLegend && Object.keys(keptSel).length > 0) {
            const lg = (mergedJson.legend ?? {}) as Record<string, unknown>;
            const own = (lg.selected ?? {}) as Record<string, boolean>;
            mergedJson = { ...mergedJson, legend: { ...lg, selected: { ...own, ...keptSel } } };
        }

        return (
            <div ref={containerRef} className="aura-widget-row flex flex-col w-full h-full">
                {(showTitle || showIcon || showJsonCurrent) && (
                    <div className="flex items-center gap-1 shrink-0 mb-1 min-w-0">
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                            />
                        )}
                        {showTitle && (
                            <p
                                className="aura-widget-title text-xs truncate flex-1 min-w-0"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                }}
                            >
                                {config.title}
                            </p>
                        )}
                        {showJsonCurrent && (
                            <div className={currentBlockCls}>
                                {jsonCurrentValues.map((c, i) => (
                                    <span key={i} className="text-sm font-bold leading-none" style={{ color: c.color }}>
                                        {fmtWithUnit(c.value as number, c.series, c.unit)}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                )}
                <div className="flex-1 relative min-h-0">
                    {!jsonHasData && (
                        <div
                            className="absolute inset-0 flex flex-col items-center justify-center gap-2"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            <BarChart2 size={28} strokeWidth={1.5} />
                            <span className="text-xs">{t('echart.noData')}</span>
                        </div>
                    )}
                    {hasSize && jsonHasData && (
                        <ReactECharts
                            ref={chartRef}
                            option={mergedJson}
                            style={{ width: '100%', height: '100%' }}
                            opts={{ renderer: 'canvas' }}
                            onEvents={jsonLegendEvents}
                            notMerge
                        />
                    )}
                </div>
            </div>
        );
    }

    // Stacked series are resampled onto their shared timeline first: ECharts stacks by data index,
    // and each series brings its own history timestamps (issue #541).
    const alignedData = alignStackedSeries(
        echartSeries,
        echartSeries.map((s, idx) => seriesData(idx, s.id)),
    );
    const hasStack = echartSeries.some((s) => s.stack);
    const shares = stackShares(echartSeries, alignedData);

    // Bars of a `delta` series sit on a calendar grid (one per hour/day/…/year), so the axis must
    // label that grid instead of whatever days echarts' own ticks happen to fall on (issue #570).
    // The bucket comes from the fetch — an `auto` bucket over a `total` window depends on the
    // probed recording length. The coarsest wins: it is the one that needs the sparser labels.
    const axisBucket = isPreview
        ? undefined
        : coarsestBucket(
              echartSeries
                  .filter((s) => s.aggregate === 'delta')
                  .map((s) => seriesDataMap.get(s.id)?.deltaBucket as ChartBucket | undefined),
          );
    const dateLocale = t('echart.dateLocale');
    // Span of the plotted data — decides whether the tooltip carries the year (issue #712).
    const tooltipExtent = timeExtent(alignedData as (readonly [number, ...unknown[]] | null)[][]);

    /**
     * Right edge of a rolling bucketed chart (issue #598 follow-up). Echarts pads a time axis by
     * half a bar band at both ends; on the left the leading delta bar fills that reserve, on the
     * right nothing does, so the axis ran on half a bucket past the newest reading. See
     * `bucketAxisMax` for the value written. Day mode frames its own window, and a chart without
     * delta bars gets no reserve to compensate in the first place.
     */
    const rollingAxisMax = (() => {
        if (dayWindow || leadWindow || !axisBucket) return null;
        let dataMin = Infinity;
        let dataMax = -Infinity;
        let lastBucket = -Infinity;
        alignedData.forEach((points, idx) => {
            if (!points || points.length === 0) return;
            const first = points[0][0];
            const last = points[points.length - 1][0];
            if (!Number.isFinite(first) || !Number.isFinite(last)) return;
            dataMin = Math.min(dataMin, first);
            dataMax = Math.max(dataMax, last);
            if (echartSeries[idx]?.aggregate === 'delta') lastBucket = Math.max(lastBucket, last);
        });
        if (!Number.isFinite(dataMin) || !Number.isFinite(lastBucket)) return null;
        return bucketAxisMax(dataMin, dataMax, lastBucket, axisBucket);
    })();

    // The x span the axis shows: the framed day, or the data stretched to the bucket reserve.
    const framed = dayWindow ?? leadWindow;
    // A paged window over delta bars ends with its last bar, not at the start of the next one (#1142).
    const framedMax = (() => {
        if (!dayWindow || !axisBucket) return framed?.end ?? null;
        const now = Date.now();
        return framedBucketMax(dayWindow.end, bucketStart(dayWindow.end - 1, axisBucket), axisBucket, {
            toEnd:
                echartSeries.some((s) => s.aggregate !== 'delta') ||
                (echartNowLine && now >= dayWindow.start && now < dayWindow.end),
            hasBars: echartSeries.some((s) => s.chartType === 'bar'),
        });
    })();
    const nowLineExtent = framed
        ? { min: framed.start, max: framed.end }
        : tooltipExtent && { min: tooltipExtent.min, max: Math.max(tooltipExtent.max, rollingAxisMax ?? -Infinity) };

    const seriesList = echartSeries.map((s, idx) => {
        const data = alignedData[idx];
        return {
            // A stable id lets `replaceMerge` match the series to the one already drawn. Without
            // it echarts drops and recreates every series on each live value and replays the
            // draw-in animation across the whole window (issue #1015).
            id: `s${idx}:${s.id}`,
            name: s.name,
            type: s.chartType === 'area' ? 'line' : s.chartType,
            // A band is filled with the colour it was given, a single area stays a wash — see
            // `areaOpacityFor`; the series' own `areaOpacity` overrides both.
            areaStyle: s.chartType === 'area' ? { opacity: areaOpacityFor(s) } : undefined,
            stack: stackIdFor(s),
            // A step line holds each value until the next one — smoothing would round the steps off.
            step: stepOf(s) ? 'end' : false,
            smooth: !stepOf(s) && (s.smooth ?? (s.chartType === 'line' || s.chartType === 'area')),
            // Monotone smoothing never overshoots the data — a flat run of equal values
            // (e.g. dry days at 0) stays exactly flat instead of wobbling around it.
            smoothMonotone: 'x',
            // Stacked bands go without an outline — see `outlineWidthFor`.
            lineStyle: { width: outlineWidthFor(s), type: (s as JsonFannedSeries).lineType },
            itemStyle: { color: colorAt(idx) },
            data,
            yAxisIndex: s.yAxisIndex ?? 0,
            showSymbol: labelSymbols(s),
            // Above a stacked bar sits the next segment, so its label moves into the bar; on a
            // stacked line "inside" is the point itself, which is no better than "top".
            label: valueLabel(unitFor(s), {
                inside: !!s.stack && s.chartType === 'bar',
                share: s.stack ? (i: number) => shares[idx]?.[i] ?? null : undefined,
                series: s,
                count: data.length,
            }),
            labelLayout: valueLabelLayout,
            // A lone delta bar (one bucket logged so far) would otherwise be stretched across
            // the whole plot area, since echarts derives bar width from the point spacing.
            ...(s.aggregate === 'delta' ? { barMaxWidth: 40 } : {}),
        };
    });

    // Measured with the period values appended, or the grid would not clear a legend they wrap.
    const legendNames = seriesList.map((ser) => legendLabel(String(ser.name ?? '')));
    // A series with no point in the window (a measured series on a pure forecast window) keeps its
    // legend entry, greyed out — it is configured, it just has nothing here. Written always: the
    // merging setOption would keep a greyed entry once the series has points again.
    const legendData = seriesList
        .map((ser, idx) => ({
            name: String(ser.name ?? ''),
            empty: (alignedData[idx]?.length ?? 0) === 0 && !seriesDataMap.get(echartSeries[idx]?.id ?? '')?.loading,
        }))
        .filter((e, i, all) => all.findIndex((x) => x.name === e.name) === i)
        .map((e) =>
            e.empty
                ? { name: e.name, itemStyle: { opacity: 0.35 }, textStyle: { color: onCanvasMuted, opacity: 0.5 } }
                : { name: e.name, itemStyle: { opacity: 1 }, textStyle: { color: onCanvasMuted, opacity: 1 } },
        );

    const option: Record<string, unknown> = {
        backgroundColor: 'transparent',
        animation: echartAnimation,
        tooltip: {
            trigger: 'axis',
            show: echartTooltip,
            backgroundColor: 'var(--app-surface, #1e1e1e)',
            borderColor: 'var(--app-border, #333)',
            textStyle: { color: 'var(--text-primary, #ccc)', fontSize: 11 },
            formatter: (params: unknown) => {
                const items = plottedOnly(params) as {
                    axisValue: number;
                    seriesName: string;
                    value: [number, number | null];
                    marker: string;
                    seriesIndex: number;
                }[];
                if (!items?.length) return '';
                const ts = items[0].axisValue;
                // A bucketed bar is a whole year / month / day of consumption — its headline is the
                // bucket, not the second it happens to start at.
                const timeStr = tooltipTimeLabel(ts, axisBucket, tooltipExtent, dateLocale);
                // Aligning a stack pads the series that hadn't started yet with nulls \u2014 a row
                // reading "null" is noise, the series simply has nothing at this moment.
                const hit = hasStack ? items.filter((p) => typeof p.value?.[1] === 'number') : items;
                // Echarts only lists the series with a point at exactly this timestamp; the others
                // read their last known value (issue #898). Not a delta bar — that is one bucket's
                // consumption, which does not carry over — and not a series hidden via the legend.
                const selected: Record<string, boolean> =
                    chartRef.current?.getEchartsInstance?.()?.getOption?.()?.legend?.[0]?.selected ?? {};
                const listed = new Set(hit.map((p) => p.seriesIndex));
                const carried = carriedValues(
                    alignedData as [number, number | null][][],
                    ts,
                    (idx) =>
                        !listed.has(idx) &&
                        echartSeries[idx]?.aggregate !== 'delta' &&
                        selected[String(seriesList[idx]?.name ?? '')] !== false,
                );
                const shown = [
                    ...hit,
                    ...carried.flatMap((v, idx) =>
                        v === null
                            ? []
                            : [
                                  {
                                      axisValue: ts,
                                      seriesName: String(seriesList[idx].name ?? ''),
                                      value: [ts, v] as [number, number | null],
                                      marker: `<span style="display:inline-block;margin-right:4px;border-radius:10px;width:10px;height:10px;background-color:${colorAt(idx)};"></span>`,
                                      seriesIndex: idx,
                                  },
                              ],
                    ),
                ].sort((a, b) => a.seriesIndex - b.seriesIndex);
                if (!shown.length) return '';
                const unitOf = (idx: number) => unitFor(echartSeries[idx]);
                const shareOf = tooltipShare(shown.map((p) => ({ seriesIndex: p.seriesIndex, num: p.value[1] })));
                const lines = shown.map((p) => {
                    const unit = unitOf(p.seriesIndex);
                    // Stacked or not, echarts hands the formatter the series' own value, never the
                    // stacked one \u2014 the total is added below instead.
                    const raw = p.value[1];
                    const dispVal =
                        typeof raw === 'number' ? fmtWithUnit(raw, echartSeries[p.seriesIndex], unit, '\u202F') : raw;
                    // A comparison series is drawn over the current window — name the period its
                    // value actually comes from (issue #730).
                    const shift = echartSeries[p.seriesIndex] ? seriesTimeShift(echartSeries[p.seriesIndex]) : null;
                    const period =
                        shift && activeRange !== 'total'
                            ? ` <span style="opacity:.6">(${tooltipTimeLabel(
                                  shiftTime(ts, -shift.amount, shift.unit),
                                  axisBucket,
                                  tooltipExtent,
                                  dateLocale,
                              )})</span>`
                            : '';
                    return `${p.marker} ${p.seriesName}${period}: <b>${dispVal}</b>${shareOf(
                        p.seriesIndex,
                        typeof raw === 'number' ? raw : null,
                    )}`;
                });
                // The point of stacking is the sum (150 W battery + 50 W grid = 200 W house), so
                // spell it out \u2014 one line per stack, since each y axis stacks for itself.
                if (hasStack) {
                    const sums = new Map<string, { total: number; count: number; unit: string }>();
                    for (const p of shown) {
                        const cfg = echartSeries[p.seriesIndex];
                        const stackId = cfg ? stackIdFor(cfg) : undefined;
                        if (!stackId) continue;
                        const acc = sums.get(stackId) ?? { total: 0, count: 0, unit: unitOf(p.seriesIndex) };
                        acc.total += p.value[1] as number;
                        acc.count++;
                        sums.set(stackId, acc);
                    }
                    for (const acc of sums.values()) {
                        if (acc.count < 2) continue;
                        // The sum spans several series, which may format differently — so it reads
                        // in the chart-wide format rather than in any single series' own.
                        lines.push(
                            `<span style="opacity:.7">\u03A3</span> ${t('echart.stackTotal')}: <b>${formatNum(
                                acc.total,
                                decimals,
                                numFmt,
                            )}${acc.unit ? `\u202F${acc.unit}` : ''}</b>`,
                        );
                    }
                }
                return `${timeStr}<br/>${lines.join('<br/>')}`;
            },
        },
        legend: echartShowLegend
            ? {
                  show: true,
                  textStyle: { color: onCanvasMuted, fontSize: 11 },
                  top: LEGEND_TOP,
                  data: legendData,
                  // Written as null when unused — setOption merges, an omitted key would keep the old one.
                  formatter: periodLegendTexts.size > 0 ? legendLabel : null,
              }
            : { show: false },
        grid: {
            left: gridLeft,
            right: gridRight,
            top: gridTop(legendNames, echartShowLegend),
            bottom: AXIS_GAP_V,
            containLabel: true,
        },
        xAxis: {
            type: 'time',
            show: echartShowXAxis,
            axisLabel: {
                show: echartShowXAxis,
                color: onCanvasMuted,
                fontSize: 10,
                // Monthly bars over several years put a label at every month start, and a narrow
                // chart has no room for the default tick count — echarts drops the labels that
                // would collide instead of overprinting them (#869).
                hideOverlap: true,
                formatter: axisBucket
                    ? (v: number) =>
                          // The window end is the start of a bucket that is no longer part of it.
                          dayWindow && v >= dayWindow.end ? '' : bucketAxisLabel(v, axisBucket, dateLocale)
                    : null,
            },
            axisTick: { show: echartShowXAxis },
            axisLine: { show: echartShowXAxis, lineStyle: { color: onCanvasLine } },
            splitLine: { show: false },
            // A target, not an exact count — echarts still snaps the ticks to round times (#869).
            // Written as 5 (its default) when unset, since setOption merges an omitted key.
            splitNumber: echartXLabelCount && echartXLabelCount > 0 ? echartXLabelCount : 5,
            // Ticks have to land ON the bucket grid, or the formatter above finds nothing to label:
            // a two-bar yearly chart would otherwise get month ticks, none of them a January.
            minInterval: axisBucket ? bucketAxisMinInterval(axisBucket) : 0,
            // Day mode: frame exactly the selected calendar day, even when data is sparse.
            // Written unconditionally — `setOption` MERGES, so a key that is merely omitted keeps
            // the value of the previous option. Leaving day mode for a rolling range would then
            // stay framed on that one day and hide every other bar (issue #594).
            min: framed ? framed.start : null,
            max: framed ? framedMax : rollingAxisMax,
        },
        yAxis: [leftAxis, rightAxis, ...ownAxisList],
        series: [
            ...withNowLine(seriesList, nowWithin(nowLineExtent)),
            ...refSeries(firstX(seriesList.map((ser) => (ser.data ?? []) as unknown[]))),
        ],
    };

    let merged = option;
    if (echartJsonExtra) {
        try {
            const extra = JSON.parse(echartJsonExtra) as Record<string, unknown>;
            merged = keepOwnAxes(deepMerge(option, extra));
        } catch {
            // ignore invalid JSON
        }
    }

    // Frontend range selector — shown when at least one series has history and not locked.
    const rangeSelector =
        hasHistory && !lockRange ? (
            // The chips stay on one line; where they do not fit beside the paging bar, the bar
            // wraps into a row of its own, and only then do too many chips scroll (swipe).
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

    // Interval chips (issue #1036) — only a chart with counter series has bars to re-bucket.
    const intervalSelector =
        hasHistory && hasDelta && intervalChips.length > 0 ? (
            <div
                className={`nodrag flex ${chartControlGap(chipSize)} min-w-0 overflow-x-auto aura-no-scrollbar`}
                data-testid="echart-interval-chips"
            >
                {intervalChips.map((b) => {
                    const active = shownBucket === b;
                    const usable = intervalUsable(b);
                    return (
                        <button
                            key={b}
                            className={`${chartControlCls(chipSize)} shrink-0 whitespace-nowrap`}
                            style={{
                                background: active ? 'var(--accent)' : 'var(--app-border)',
                                color: active ? '#fff' : 'var(--text-secondary)',
                            }}
                            disabled={!usable}
                            data-bucket={b}
                            onClick={() => setPickedBucket(b)}
                        >
                            {t(`echart.intervalChip.${b}`)}
                        </button>
                    );
                })}
            </div>
        ) : null;
    const chipsRow =
        rangeSelector && intervalSelector ? (
            <div className="flex items-center gap-x-3 gap-y-1 min-w-0 flex-wrap">
                {rangeSelector}
                {intervalSelector}
            </div>
        ) : (
            rangeSelector || intervalSelector
        );

    const dayNavControls = dayNav && hasHistory ? <ChartNavBar nav={nav} chips={chipList} size={navSize} /> : null;
    // Chips and paging bar each sit above or below the chart on their own (#871).
    const controlsAt = (below: boolean) => (
        <ChartControlsRow
            chips={chipsBelow === below && chipsRow}
            bar={navBelow === below && dayNavControls}
            below={below}
        />
    );

    return (
        <div ref={containerRef} className="aura-widget-row flex flex-col w-full h-full">
            {(showTitle || showIcon || showCurrentBlock) && (
                <div className="flex items-center gap-1 shrink-0 mb-1 min-w-0">
                    {showIcon && (
                        <WidgetIcon
                            className="aura-widget-icon"
                            size={iconSize}
                            style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                        />
                    )}
                    {showTitle && (
                        <p
                            className="aura-widget-title text-xs truncate flex-1 min-w-0"
                            style={{
                                '--aura-title-color': 'var(--text-secondary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title}
                        </p>
                    )}
                    {showCurrentBlock && (
                        <div className={currentBlockCls}>
                            {currentValues.map((c, i) => (
                                <span key={i} className="text-sm font-bold leading-none" style={{ color: c.color }}>
                                    {fmtWithUnit(c.value as number, c.series, c.unit)}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            )}
            {controlsAt(false)}
            {periodRow.length > 0 && (
                <div
                    className="aura-chart-period shrink-0 mb-1 flex items-center gap-x-3 gap-y-0.5 flex-wrap min-w-0"
                    data-testid="echart-period-row"
                >
                    {periodRow.map((p) => (
                        <span key={p.s.id} className="flex items-center gap-1 min-w-0 text-xs leading-tight">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: p.color }} />
                            <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                                {p.s.name}
                            </span>
                            <span className="font-bold whitespace-nowrap" style={{ color: p.color }}>
                                {p.text}
                            </span>
                        </span>
                    ))}
                </div>
            )}
            {instancePickers.length > 0 && (
                <div className="shrink-0 mb-1 flex items-center gap-1 flex-wrap">
                    {instancePickers.map((p) => (
                        <select
                            key={p.id}
                            className="nodrag px-1.5 py-0.5 rounded text-[10px] font-medium focus:outline-none"
                            style={{
                                background: 'var(--app-border)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--app-border)',
                            }}
                            value={p.value}
                            onChange={(e) => setPicked(p.id, e.target.value)}
                            title={echartSeries.length > 1 ? p.name : t('echart.historyInstance')}
                        >
                            {p.adapters.map((a) => (
                                <option key={a.instance} value={a.instance}>
                                    {a.label}
                                </option>
                            ))}
                        </select>
                    ))}
                </div>
            )}
            <div className="flex-1 relative min-h-0">
                {isPreview && (
                    <span
                        className="absolute top-1 right-1 z-10 px-1.5 py-0.5 rounded text-[9px] font-medium pointer-events-none"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        {t('echart.preview')}
                    </span>
                )}
                {effLoading && (
                    <div
                        className="absolute inset-0 flex items-center justify-center"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <Loader size={20} className="animate-spin" />
                    </div>
                )}
                {!effLoading &&
                    (echartSeries.length === 0 || !effHasData) &&
                    (historyError && !isPreview ? (
                        <HistoryErrorNote message={historyError} variant="block" />
                    ) : (
                        <div
                            className="absolute inset-0 flex flex-col items-center justify-center gap-2"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            <BarChart2 size={28} strokeWidth={1.5} />
                            <span className="text-xs text-center px-2">
                                {jsonLabelsNoTime ? t('echart.noDataJsonLabels') : t('echart.noData')}
                            </span>
                        </div>
                    ))}
                {hasSize && effHasData && (
                    <ReactECharts
                        ref={chartRef}
                        option={merged}
                        style={{ width: '100%', height: '100%' }}
                        opts={{ renderer: 'canvas' }}
                        replaceMerge={REPLACE_SERIES}
                    />
                )}
                {effHasData && historyError && !isPreview && (
                    <HistoryErrorNote message={historyError} variant="badge" />
                )}
            </div>
            {controlsAt(true)}
        </div>
    );
}
