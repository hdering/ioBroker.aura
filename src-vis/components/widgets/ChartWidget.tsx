import { useState, useEffect, useMemo, useRef } from 'react';
import {
    LineChart,
    Line,
    AreaChart,
    Area,
    CartesianGrid,
    ResponsiveContainer,
    Tooltip,
    YAxis,
    XAxis,
    ReferenceLine,
} from 'recharts';
import { TrendingUp, BarChart2, Loader } from 'lucide-react';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useChartHistory, type ChartTimeRange, chartRangeLabel, TOTAL_FLOOR_MS } from '../../hooks/useChartHistory';
import {
    parseRangeChips,
    rangeKey,
    rangeLabel,
    unitSpanMs,
    type RangeChip,
    type RangeUnit,
} from '../../utils/rangeChips';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import type { WidgetProps } from '../../types';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { formatNum, type NumberFormat } from '../../utils/formatValue';
import { formatMinMax, formatYTick } from '../../utils/chartFormat';
import { samplePreviewHistory } from '../../utils/sampleChartData';
import { applyValueTransform } from '../../utils/valueTransform';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useChartNav } from '../../hooks/useChartNav';
import {
    ChartControlsRow,
    ChartNavBar,
    chartControlCls,
    chartControlGap,
    chartControlSize,
    chartControlsBelow,
} from './ChartNavBar';
import { HistoryErrorNote } from './HistoryErrorNote';
import { useFontScale, useScaledPx } from '../../contexts/UiScaleContext';
import { useT } from '../../i18n';

const PRESET_RANGES: ChartTimeRange[] = ['1h', '6h', '24h', '7d', '30d'];

/** Static sample series for the editor preview (computed once). */
const PREVIEW_HISTORY = samplePreviewHistory();

function formatTick(ts: number, rangeMs: number): string {
    const d = new Date(ts);
    if (rangeMs >= 2 * 86_400_000) {
        return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
    }
    return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

function formatLabel(ts: number): string {
    return new Date(ts).toLocaleString('de-DE', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export function ChartWidget({ config, editMode }: WidgetProps) {
    const t = useT();
    const { subscribe, connected } = useIoBroker();
    // Scoped (layout/section) font scale, like the text-* classes around it.
    const fontScale = useFontScale();

    const o = config.options ?? {};
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const { defaultDecimals, numberFormat: globalNumFmt } = useGlobalSettingsStore();
    const decimals = (o.decimals as number) ?? defaultDecimals;
    const numFmt = (o.numberFormat as NumberFormat | undefined) ?? globalNumFmt;
    const unit = o.unit as string | undefined;
    const historyInstance = o.historyInstance as string | undefined;
    // Set on popup charts opened from a value-display widget that had no history instance to
    // inherit — the chart then auto-detects the DP's adapter (selection field when several).
    const autoHistory = o.autoHistoryInstance === true;
    const cfgRange = (o.historyRange as ChartTimeRange | undefined) ?? '24h';
    const customVal = (o.historyRangeCustomValue as number | undefined) ?? 24;
    const customUnit = (o.historyRangeCustomUnit as RangeUnit | undefined) ?? 'h';
    const lockRange = o.lockRange === true;
    const chipSize = chartControlSize(o.rangeChipSize);
    const chipsBelow = chartControlsBelow(o.rangeChipPosition);
    const navSize = chartControlSize(o.navSize);
    const navBelow = chartControlsBelow(o.navPosition);
    // User-defined chips (issue #709) replace the presets and the single custom chip.
    const userChips = parseRangeChips(o.rangeChips as string[] | undefined, t);
    const chipList: RangeChip[] =
        userChips.length > 0
            ? userChips
            : [
                  ...PRESET_RANGES.map((r) => ({ key: r, range: r, label: chartRangeLabel(r, t) })),
                  ...(cfgRange === 'custom'
                      ? [
                            {
                                key: rangeKey('custom', customVal, customUnit),
                                range: 'custom' as const,
                                value: customVal,
                                unit: customUnit,
                                label: rangeLabel(customVal, customUnit, t),
                            },
                        ]
                      : []),
              ];
    // The configured default when it is one of the user's chips (or there are none, or the range
    // is locked) — otherwise the first chip, so one of them is always lit.
    const cfgKey = rangeKey(cfgRange, customVal, customUnit);
    const startChip =
        !lockRange && userChips.length > 0 && !userChips.some((c) => c.key === cfgKey) ? userChips[0] : null;
    const startRange = startChip?.range ?? cfgRange;
    const startVal = startChip?.value ?? customVal;
    const startUnit = startChip?.unit ?? customUnit;
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const showAverage = o.showAverage === true;
    const showAverageAsValue = o.showAverageAsValue === true;
    const showMinMaxAsValue = o.showMinMaxAsValue === true;
    const layout = config.layout ?? 'default';
    const lineColor = (o.lineColor as string | undefined) ?? 'var(--accent)';
    const unitColor = (o.unitColor as string | undefined) ?? 'var(--text-primary)';
    const avgColor = (o.avgColor as string | undefined) ?? lineColor;
    const showYAxis = o.showYAxis === true;
    const yAxisCompact = o.yAxisCompact !== false;
    const showXAxis = o.showXAxis !== false;
    const showGridLines = o.showGridLines === true;
    const WidgetIcon = getWidgetIcon(o.icon as string | undefined, TrendingUp);

    // ── Frontend-local range selection + paging (‹ › ⇥ 📅, issue #871) ──
    const nav = useChartNav({
        startRange,
        startCustomValue: startVal,
        startCustomUnit: startUnit,
        lockRange,
        paging: o.dayNav === true,
        startOnCurrent: o.dayNavDefault === true,
        anchor: o.navAnchor === 'start' ? 'start' : 'end',
        group: typeof o.navGroup === 'string' ? o.navGroup.trim() : '',
        groupMode: o.navGroupMode === 'date' ? 'date' : 'all',
        dateDp: (o.navDateDp as string | undefined) ?? '',
        endDp: (o.navEndDp as string | undefined) ?? '',
        freeRange: o.navFreeRange === true,
        idleResetMinutes: Number(o.navIdleReset) || 0,
        rangeDp: (o.navRangeDp as string | undefined) ?? '',
        commandDp: (o.navCommandDp as string | undefined) ?? '',
    });
    const activeRange = nav.range as ChartTimeRange;
    const activeCustomVal = nav.customValue;
    const activeCustomUnit = nav.customUnit;
    const navWindow = nav.window;

    // Calendar months/years: the span only changes with the date, so this stays stable between
    // renders and does not refetch on its own.
    const activeCustomMs = activeRange === 'custom' ? unitSpanMs(activeCustomVal, activeCustomUnit) : undefined;
    const activeKey = rangeKey(activeRange, activeCustomVal, activeCustomUnit);

    const effectiveRangeMs = navWindow
        ? navWindow.end - navWindow.start
        : (activeCustomMs ??
          (
              {
                  '1h': 3_600_000,
                  '6h': 21_600_000,
                  '24h': 86_400_000,
                  '7d': 604_800_000,
                  '30d': 2_592_000_000,
                  '1y': 31_536_000_000,
                  total: TOTAL_FLOOR_MS,
              } as Record<string, number>
          )[activeRange] ??
          86_400_000);

    // Auto-detected instance picked at runtime (only relevant when autoHistory and no
    // configured instance). useChartHistory falls back to its first detected adapter on its
    // own, so a single adapter needs no pick; this state only drives the multi-adapter case.
    const [pickedInstance, setPickedInstance] = useState<string | undefined>(undefined);
    const effInstance = historyInstance ?? (autoHistory ? pickedInstance : undefined);

    const raw = useChartHistory(
        config.datapoint,
        effInstance,
        activeRange,
        connected,
        subscribe,
        activeCustomMs,
        navWindow,
    );

    // Default the picker to the first adapter once several are detected.
    useEffect(() => {
        if (autoHistory && !historyInstance && raw.adapters.length > 1 && !pickedInstance) {
            setPickedInstance(raw.adapters[0].instance);
        }
    }, [autoHistory, historyInstance, raw.adapters, pickedInstance]);

    // A history range is available when an instance is configured, or one was auto-detected.
    const hasResolvedInstance = !!historyInstance || (autoHistory && raw.adapters.length > 0);
    const showAdapterPicker = autoHistory && !historyInstance && raw.adapters.length > 1;

    // In the popup editor the datapoint is a {{placeholder}} that can't resolve, so there
    // is no real history. Show a representative sample chart instead of an empty widget.
    const isPreview = editMode && (config.datapoint?.startsWith('{{') ?? false) && raw.history.length === 0;
    const rawHistory = isPreview ? PREVIEW_HISTORY : raw.history;
    // Display-only conversion (issue #540), applied before anything derived from the points:
    // average, y ticks and tooltips all read the converted series. Memoised so the points array
    // keeps its identity between renders — recharts re-renders on a new reference.
    const valueFactor = o.valueFactor as number | undefined;
    const valueOffset = o.valueOffset as number | undefined;
    const history = useMemo(
        () => rawHistory.map((p) => ({ t: p.t, v: applyValueTransform(p.v, valueFactor, valueOffset) })),
        [rawHistory, valueFactor, valueOffset],
    );
    const rawCurrent = isPreview ? rawHistory[rawHistory.length - 1].v : raw.current;
    const current = rawCurrent === null ? null : applyValueTransform(rawCurrent, valueFactor, valueOffset);
    const loading = isPreview ? false : raw.loading;

    const avg =
        (showAverage || showAverageAsValue) && history.length > 1
            ? history.reduce((sum, p) => sum + p.v, 0) / history.length
            : null;
    // Smallest and largest value of the loaded range, as numbers.
    const minMaxText = showMinMaxAsValue
        ? formatMinMax(
              history.map((p) => p.v),
              decimals,
              unit,
              numFmt,
          )
        : null;

    // Mount/unmount ResponsiveContainer based on container visibility.
    // Recharts' internal ResizeObserver fires when display:none collapses the container to 0×0
    // and logs a warning. Toggle hasSize bidirectionally so the chart unmounts on hide and
    // remounts on show (isAnimationActive=false means no flicker).
    const containerRef = useRef<HTMLDivElement>(null);
    const [hasSize, setHasSize] = useState(false);
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        setHasSize(el.clientWidth > 0 && el.clientHeight > 0);
        const ro = new ResizeObserver(() => {
            const w = containerRef.current?.clientWidth ?? 0;
            const h = containerRef.current?.clientHeight ?? 0;
            setHasSize(w > 0 && h > 0);
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const tooltipStyle = {
        background: 'var(--app-surface)',
        border: '1px solid var(--app-border)',
        borderRadius: 8,
        fontSize: Math.round(11 * fontScale),
        color: 'var(--text-primary)',
    };

    const tickStyle = { fontSize: Math.round(10 * fontScale), fill: 'var(--text-secondary)' };

    // Horizontal helper lines at the y ticks (issue #558) — drawn even when the y axis itself is
    // hidden, recharts computes the tick positions either way.
    const gridLines = showGridLines ? <CartesianGrid horizontal vertical={false} stroke="var(--app-border)" /> : null;

    // A failed history query replaces the placeholder, or marks a curve that is no longer current.
    const historyError = isPreview ? null : raw.error;
    const errorBadge =
        historyError && history.length > 1 ? <HistoryErrorNote message={historyError} variant="badge" /> : null;
    const noData =
        historyError && !loading ? (
            <HistoryErrorNote message={historyError} variant="block" />
        ) : (
            <div
                className="flex flex-col items-center justify-center h-full gap-2"
                style={{ color: 'var(--text-secondary)' }}
            >
                {loading ? (
                    <Loader size={20} strokeWidth={1.5} className="animate-spin" />
                ) : (
                    <BarChart2 size={24} strokeWidth={1} />
                )}
                <span className="text-xs">{loading ? t('historytable.loading') : t('chart.waitingForData')}</span>
            </div>
        );

    // "Vorschau" badge — marks the sample chart shown in the popup editor.
    const previewBadge = isPreview ? (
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
    ) : null;

    // Selection field for the history adapter — shown in the popup auto-detect case when the
    // resolved datapoint has more than one history instance to choose from.
    const adapterPicker = showAdapterPicker ? (
        <select
            className="nodrag px-1.5 py-0.5 rounded text-[10px] font-medium focus:outline-none"
            style={{
                background: 'var(--app-border)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--app-border)',
            }}
            value={pickedInstance ?? raw.adapters[0].instance}
            onChange={(e) => setPickedInstance(e.target.value)}
            title={t('echart.historyInstance')}
        >
            {raw.adapters.map((a) => (
                <option key={a.instance} value={a.instance}>
                    {a.label}
                </option>
            ))}
        </select>
    ) : null;

    // Range selector shown only when a history adapter is configured/detected and not locked
    const rangeSelector =
        hasResolvedInstance && !lockRange ? (
            <div className={`flex ${chartControlGap(chipSize)} flex-wrap`}>
                {chipList.map((c) => {
                    const active = activeKey === c.key;
                    return (
                        <button
                            key={c.key}
                            className={chartControlCls(chipSize)}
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

    // Paging bar, next to the chips — only where there is a history to page through.
    const navBar = nav.paging && hasResolvedInstance ? <ChartNavBar nav={nav} chips={chipList} size={navSize} /> : null;
    // Chips (with the adapter picker) and paging bar each sit above or below the chart (#871).
    const chipGroup =
        rangeSelector || adapterPicker ? (
            <div className="flex items-center gap-1 flex-wrap">
                {rangeSelector}
                {adapterPicker}
            </div>
        ) : null;
    const controlsAt = (below: boolean) => (
        <ChartControlsRow chips={chipsBelow === below && chipGroup} bar={navBelow === below && navBar} below={below} />
    );
    // While paging the axis frames the window itself, so an empty stretch shows as empty.
    const xDomain: [number | string, number | string] = navWindow
        ? [navWindow.start, navWindow.end]
        : ['dataMin', 'dataMax'];

    // ── CARD ─────────────────────────────────────────────────────────────────
    if (layout === 'card') {
        return (
            <div ref={containerRef} className="aura-widget-row flex flex-col h-full" style={{ position: 'relative' }}>
                {previewBadge}
                <div className="flex items-start justify-between mb-1">
                    <div className="flex items-start gap-1.5 min-w-0 flex-1">
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                strokeWidth={1.5}
                                style={{ '--aura-icon-color': lineColor, flexShrink: 0, marginTop: 2 }}
                            />
                        )}
                        <div className="min-w-0 flex-1">
                            {showTitle && (
                                <p
                                    className="aura-widget-title text-xs truncate"
                                    style={{
                                        '--aura-title-color': 'var(--text-secondary)',
                                        textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    }}
                                >
                                    {config.title}
                                </p>
                            )}
                            {current !== null && (
                                <p
                                    className="aura-widget-value text-xl font-bold leading-tight"
                                    style={{ color: 'var(--text-primary)' }}
                                >
                                    {formatNum(current, decimals, numFmt)}
                                    {unit && (
                                        <span className="text-lg ml-1 font-medium" style={{ color: unitColor }}>
                                            {unit}
                                        </span>
                                    )}
                                </p>
                            )}
                            {showAverageAsValue && avg !== null && (
                                <p className="text-xs leading-tight mt-0.5" style={{ color: avgColor }}>
                                    Ø {formatNum(avg, decimals, numFmt)}
                                    {unit ? ` ${unit}` : ''}
                                </p>
                            )}
                            {minMaxText && (
                                <p
                                    className="aura-chart-minmax text-xs leading-tight mt-0.5"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {minMaxText}
                                </p>
                            )}
                        </div>
                    </div>
                </div>
                {controlsAt(false)}
                <div className="flex-1 relative" style={{ minHeight: 1 }}>
                    {history.length > 1 ? (
                        hasSize ? (
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={history}>
                                    <defs>
                                        <linearGradient id={`grad-${config.id}`} x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor={lineColor} stopOpacity={0.3} />
                                            <stop offset="95%" stopColor={lineColor} stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    {gridLines}
                                    <YAxis
                                        domain={['auto', 'auto']}
                                        hide={!showYAxis}
                                        tick={tickStyle}
                                        tickLine={false}
                                        axisLine={false}
                                        width={showYAxis ? (yAxisCompact ? 22 : 36) : 0}
                                        tickFormatter={(v: number) => formatYTick(v, decimals, yAxisCompact, numFmt)}
                                    />
                                    <XAxis dataKey="t" type="number" domain={xDomain} scale="time" hide />
                                    <Tooltip
                                        contentStyle={tooltipStyle}
                                        labelFormatter={(label) => formatLabel(Number(label))}
                                        formatter={(v) =>
                                            `${formatNum(Number(v), decimals, numFmt)}${unit ? ` ${unit}` : ''}`
                                        }
                                    />
                                    <Area
                                        type="monotone"
                                        dataKey="v"
                                        stroke={lineColor}
                                        strokeWidth={2}
                                        fill={`url(#grad-${config.id})`}
                                        dot={false}
                                        isAnimationActive={false}
                                    />
                                    {showAverage && avg !== null && (
                                        <ReferenceLine
                                            y={avg}
                                            stroke={avgColor}
                                            strokeDasharray="4 3"
                                            strokeWidth={1.5}
                                            label={{
                                                value: `Ø ${formatNum(avg, decimals, numFmt)}${unit ? ` ${unit}` : ''}`,
                                                position: 'insideTopRight',
                                                fill: avgColor,
                                                fontSize: 10,
                                            }}
                                        />
                                    )}
                                </AreaChart>
                            </ResponsiveContainer>
                        ) : null
                    ) : (
                        noData
                    )}
                    {errorBadge}
                </div>
                {controlsAt(true)}
            </div>
        );
    }

    // ── DEFAULT ───────────────────────────────────────────────────────────────
    return (
        <div ref={containerRef} className="flex flex-col h-full" style={{ position: 'relative' }}>
            {previewBadge}
            <HeaderGroup>
                <div className="flex justify-between items-start mb-1">
                    {(showTitle || showIcon) && (
                        <TitleRow align={titleAlign} className="flex items-center gap-1 min-w-0 flex-1">
                            {showIcon && (
                                <WidgetIcon
                                    className="aura-widget-icon"
                                    size={iconSize}
                                    strokeWidth={1.5}
                                    style={{ '--aura-icon-color': lineColor, flexShrink: 0 }}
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
                    {current !== null && (
                        <div className="aura-widget-value flex flex-col items-end shrink-0 ml-2">
                            <span className="font-bold text-sm" style={{ color: 'var(--text-primary)' }}>
                                {formatNum(current, decimals, numFmt)}
                                {unit ? ` ${unit}` : ''}
                            </span>
                            {showAverageAsValue && avg !== null && (
                                <span className="text-[10px] leading-tight" style={{ color: avgColor }}>
                                    Ø {formatNum(avg, decimals, numFmt)}
                                    {unit ? ` ${unit}` : ''}
                                </span>
                            )}
                            {minMaxText && (
                                <span
                                    className="aura-chart-minmax text-[10px] leading-tight"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {minMaxText}
                                </span>
                            )}
                        </div>
                    )}
                </div>
                <HeaderSlotsRow2 />
            </HeaderGroup>
            {controlsAt(false)}
            <div className="flex-1 relative" style={{ minHeight: 1 }}>
                {history.length > 1 ? (
                    hasSize ? (
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={history}>
                                {gridLines}
                                <YAxis
                                    domain={['auto', 'auto']}
                                    hide={!showYAxis}
                                    tick={tickStyle}
                                    tickLine={false}
                                    axisLine={false}
                                    width={showYAxis ? (yAxisCompact ? 22 : 36) : 0}
                                    tickFormatter={(v: number) => formatYTick(v, decimals, yAxisCompact, numFmt)}
                                />
                                <XAxis
                                    dataKey="t"
                                    type="number"
                                    domain={xDomain}
                                    scale="time"
                                    hide={!showXAxis}
                                    tickFormatter={(ts) => formatTick(ts, effectiveRangeMs)}
                                    tick={tickStyle}
                                    tickLine={false}
                                    axisLine={false}
                                    minTickGap={40}
                                />
                                <Tooltip
                                    contentStyle={tooltipStyle}
                                    labelFormatter={(label) => formatLabel(Number(label))}
                                    formatter={(v) =>
                                        `${formatNum(Number(v), decimals, numFmt)}${unit ? ` ${unit}` : ''}`
                                    }
                                />
                                <Line
                                    type="monotone"
                                    dataKey="v"
                                    stroke={lineColor}
                                    strokeWidth={2}
                                    dot={false}
                                    isAnimationActive={false}
                                />
                                {showAverage && avg !== null && (
                                    <ReferenceLine
                                        y={avg}
                                        stroke={avgColor}
                                        strokeDasharray="4 3"
                                        strokeWidth={1.5}
                                        label={{
                                            value: `Ø ${formatNum(avg, decimals, numFmt)}${unit ? ` ${unit}` : ''}`,
                                            position: 'insideTopRight',
                                            fill: avgColor,
                                            fontSize: 10,
                                        }}
                                    />
                                )}
                            </LineChart>
                        </ResponsiveContainer>
                    ) : null
                ) : (
                    noData
                )}
                {errorBadge}
            </div>
            {controlsAt(true)}
        </div>
    );
}
