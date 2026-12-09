import { useState, useEffect } from 'react';
import { Database, Trash2 } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { DatapointPicker } from './DatapointPicker';
import type { NumberFormat } from '../../utils/formatValue';
import { getObjectDirect, getStateDirect } from '../../hooks/useIoBroker';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { detectHistoryAdapters, chartRangeLabel } from '../../hooks/useChartHistory';
import {
    detectJsonKeys,
    parseJsonAxisBounds,
    parseTimeLabel,
    resolveJsonArray,
    resolveJsonSeriesEntries,
    suggestJsonArrayPaths,
    type DeltaBucketSetting,
    type EChartSeriesConfig,
    type EChartTimeRange,
} from '../../hooks/useMultiSeriesData';
import { useT } from '../../i18n';
import { ColorPicker } from '../common/ColorPicker';
import { RangeChipsEditor } from './RangeChipsEditor';
import {
    INTERVAL_CODES,
    parseBucketCode,
    parseIntervalChips,
    parseRangeChips,
    RANGE_UNITS,
    rangeKey,
    type RangeUnit,
} from '../../utils/rangeChips';
import { DatapointManagerField } from './list/DatapointManagerField';
import { ConfigSection, SubGroup } from './ConfigSection';
import { ToggleRow, VisibleFieldsSection, type VisibleField } from './VisibleFieldsSection';
import { Unavailable } from './Unavailable';
import { ChartNavSettings, ECHART_NAV_KEYS } from './chart/ChartNavSettings';
import type { ManagedEntry } from './list/EntryListItem';
import { ChartModePanel, type EChartMode } from './chart/ChartModePanel';
import { ChartFormatPanel } from './chart/ChartFormatPanel';
import { ChartSeriesDetail } from './chart/ChartSeriesDetail';
import { ChartValuesPanel } from './chart/ChartValuesPanel';
import { ChartRefLinesPanel } from './chart/ChartRefLinesPanel';
import type { EChartRefLine } from '../../utils/chartRefLines';
import { CHART_TYPES, inputCls, inputStyle, type JsonProbe, type SeriesAdapterState } from './chart/chartShared';
import { usableInputs } from '../../utils/formulaSeries';

/** The datapoint a series' history adapter is detected from — a formula series asks its first input (#930). */
const detectDp = (s: EChartSeriesConfig): string =>
    s.source === 'formula' ? (usableInputs(s.formulaInputs)[0]?.datapointId ?? '') : s.datapointId;

interface EChartConfigProps {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}

const CHART_RANGES: EChartTimeRange[] = ['1h', '6h', '24h', '7d', '30d', '1y', 'total', 'custom'];

function generateId(): string {
    return Math.random().toString(36).slice(2, 9);
}

/**
 * One y-axis bound (min or max). Three sources, in the order they win at runtime: a datapoint that
 * delivers the bound live, the payload's own min/max block in JSON mode, the fixed number typed in
 * here (issue #550). `dataMin`/`dataMax` leave the bound to the data.
 *
 * A picked datapoint replaces the number field instead of sitting beside it — it overrules the
 * number anyway, and showing both invites the reading that they are added up.
 */
function AxisBoundRow({
    valueKey,
    dpKey,
    autoToken,
    placeholder,
    o,
    setO,
    onPickDp,
}: {
    valueKey: string;
    dpKey: string;
    autoToken: 'dataMin' | 'dataMax';
    placeholder: string;
    o: Record<string, unknown>;
    setO: (patch: Record<string, unknown>) => void;
    onPickDp: () => void;
}) {
    const tr = useT();
    const raw = (o[valueKey] as string | number | undefined) ?? '';
    const dpId = (o[dpKey] as string | undefined) ?? '';
    const isAuto = raw === autoToken;
    return (
        <div className="flex gap-1.5 items-center">
            {dpId ? (
                <div
                    className="flex-1 min-w-0 flex items-center gap-1 text-[11px] px-2.5 py-2 rounded-lg font-mono"
                    style={inputStyle}
                    title={dpId}
                >
                    <span className="truncate">{dpId}</span>
                    <button
                        onClick={() => setO({ [dpKey]: undefined })}
                        className="ml-auto shrink-0 hover:opacity-70"
                        style={{ color: 'var(--text-secondary)' }}
                        title={tr('echart.boundDpClear')}
                    >
                        <Trash2 size={11} />
                    </button>
                </div>
            ) : isAuto ? (
                <div className="flex-1 text-[11px] px-2.5 py-2 rounded-lg font-mono" style={inputStyle}>
                    {autoToken}
                </div>
            ) : (
                <input
                    type="number"
                    value={String(raw)}
                    onChange={(e) => setO({ [valueKey]: e.target.value !== '' ? Number(e.target.value) : undefined })}
                    placeholder={placeholder}
                    className={`${inputCls} flex-1`}
                    style={inputStyle}
                />
            )}
            <button
                onClick={onPickDp}
                className="px-2 py-1.5 rounded-lg shrink-0 hover:opacity-80"
                style={{
                    background: dpId ? 'var(--accent)' : 'var(--app-bg)',
                    color: dpId ? '#fff' : 'var(--text-secondary)',
                    border: `1px solid ${dpId ? 'var(--accent)' : 'var(--app-border)'}`,
                }}
                title={tr('echart.boundFromDp')}
            >
                <Database size={12} />
            </button>
            {!dpId && (
                <button
                    onClick={() => setO({ [valueKey]: isAuto ? undefined : autoToken })}
                    className="text-[10px] px-2 py-1.5 rounded-lg shrink-0"
                    style={{
                        background: isAuto ? 'var(--accent)' : 'var(--app-bg)',
                        color: isAuto ? '#fff' : 'var(--text-secondary)',
                        border: `1px solid ${isAuto ? 'var(--accent)' : 'var(--app-border)'}`,
                    }}
                >
                    Auto
                </button>
            )}
        </div>
    );
}

export function EChartConfig({ config, onConfigChange }: EChartConfigProps) {
    const t = useT();
    const o = config.options ?? {};
    const series = (o.echartSeries as EChartSeriesConfig[] | undefined) ?? [];
    const echartMode = (o.echartMode as string | undefined) ?? 'timeseries';
    const isComparison = echartMode === 'comparison';
    const isJson = echartMode === 'json';
    const echartXLabelCount = o.echartXLabelCount as number | undefined;
    const jsonTimeAxis = (o.echartJsonTimeAxis as boolean | undefined) ?? false;
    const echartShowYAxisRight = (o.echartShowYAxisRight as boolean | undefined) ?? true;
    // The right-axis switch only means something once a series actually sits on that axis.
    const usesRightAxis = series.some((s) => (s.yAxisIndex ?? 0) === 1);
    const echartAnimation = (o.echartAnimation as boolean | undefined) ?? true;
    const echartTooltip = (o.echartTooltip as boolean | undefined) ?? true;
    // Now line — a time axis marks the clock, a JSON category axis the label matching a text.
    const nowLineOffered = !isComparison;
    const hasTimeAxis = echartMode === 'timeseries' || (isJson && jsonTimeAxis);
    const nowLineByLabel = isJson && !jsonTimeAxis;
    const echartNowLineMatch = (o.echartNowLineMatch as string | undefined) ?? '';
    const echartNowLineColor = (o.echartNowLineColor as string | undefined) || '#ef4444';
    const echartNowLineLabel = (o.echartNowLineLabel as string | undefined) ?? '';
    const echartNowLinePosition = (o.echartNowLinePosition as string | undefined) === 'bottom' ? 'bottom' : 'top';
    const echartCurrentFrom = (o.echartCurrentFrom as 'last' | 'first' | undefined) ?? 'last';
    const echartCurrentAlign = (o.echartCurrentAlign as 'right' | 'left' | undefined) ?? 'right';
    // Comparison charts have always labelled their bars — keep that as their default (issue #543).
    const echartShowValues = (o.echartShowValues as boolean | undefined) ?? isComparison;
    // Share of the stack total at the data point (issue #569) — only offered once something stacks.
    const echartShowStackPercent = (o.echartShowStackPercent as boolean | undefined) ?? false;
    const anyStack = series.some((s) => s.stack);
    const anyPeriod = series.some((s) => !!s.periodValue);
    // The chart-wide number format each series inherits (issue #600) — already resolved against
    // the app-wide defaults, so a series row can name what "inherit" gives it.
    const { defaultDecimals, numberFormat: globalNumberFormat } = useGlobalSettingsStore();
    const chartDecimals = (o.decimals as number | undefined) ?? defaultDecimals;
    const chartNumberFormat = (o.numberFormat as NumberFormat | undefined) ?? globalNumberFormat;
    // Single widget-level range (replaces the former per-series ranges). Falls back to the
    // first series' old range so existing widgets keep their configured window after upgrade.
    const echartRange = (o.echartRange as EChartTimeRange | undefined) ?? series[0]?.historyRange ?? '24h';
    const echartRangeCustomValue =
        (o.echartRangeCustomValue as number | undefined) ?? series[0]?.historyRangeCustomValue ?? 24;
    const echartRangeCustomUnit =
        (o.echartRangeCustomUnit as RangeUnit | undefined) ?? series[0]?.historyRangeCustomUnit ?? 'h';
    const lockRange = (o.lockRange as boolean | undefined) ?? false;
    // Which presets the frontend range selector offers (default: all).
    const frontendPresets = CHART_RANGES.filter((r) => r !== 'custom');
    const visibleRanges = (o.echartVisibleRanges as EChartTimeRange[] | undefined) ?? frontendPresets;
    // An own chip list (issue #709) supersedes the preset toggles.
    const hasOwnChips = parseRangeChips(o.rangeChips).length > 0;
    const setO = (patch: Record<string, unknown>) => onConfigChange({ ...config, options: { ...o, ...patch } });
    // Interval chips re-bucket the counter series in the frontend (issue #1036).
    const hasDelta = series.some((s) => s.aggregate === 'delta');
    const intervalChips = parseIntervalChips(o.intervalChips);
    const toggleIntervalChip = (b: DeltaBucketSetting) => {
        const on = intervalChips.includes(b);
        // Kept in the bar's fine-to-coarse order, written as the short codes the MCP knows.
        const next = INTERVAL_CODES.filter((c) => {
            const cb = parseBucketCode(c)!;
            return cb === b ? !on : intervalChips.includes(cb);
        });
        setO({ intervalChips: next.length > 0 ? [...next] : undefined });
    };
    /**
     * The mode NEVER touches the series. It used to normalise their data sources — every series
     * to `json` in the JSON mode, back to `history` in the other two — which quietly flattened a
     * configured chart: a look into another mode and back left a JSON series reading history.
     * The JSON mode overrides the source where the data is read instead (see `sourceOf` in
     * EChartWidget), so switching the mode is lossless in every direction.
     */
    const setMode = (mode: 'timeseries' | 'comparison' | 'json') => setO({ echartMode: mode });
    const toggleVisibleRange = (r: EChartTimeRange) => {
        const next = visibleRanges.includes(r)
            ? visibleRanges.filter((x) => x !== r)
            : frontendPresets.filter((x) => visibleRanges.includes(x) || x === r);
        if (next.length === 0) return; // keep at least one preset selectable
        setO({ echartVisibleRanges: next });
    };
    const anyHistory = series.some((s) => !!s.historyInstance);
    /**
     * The series as rows of the dialog's master list. A series is named by hand, so `label` is
     * always set and the resolved-name lookup stays empty; its datapoint goes on the second line,
     * because a list of names alone says nothing about what is plotted.
     */
    const managedEntries: ManagedEntry[] = series.map((s) => {
        const typeLabel = CHART_TYPES.find((ct) => ct.id === s.chartType)?.label() ?? s.chartType;
        const formula = !isJson && s.source === 'formula';
        const source =
            s.source === 'json' || isJson ? t('echart.sourceJson') : formula ? t('echart.sourceFormula') : null;
        const dp = formula
            ? (s.formula ?? '').trim() || t('echart.noDatapoint')
            : s.datapointId || t('echart.noDatapoint');
        return {
            id: s.id,
            label: s.name,
            color: s.color ?? '#3b82f6',
            sublabel: [source ?? typeLabel, dp].join(' · '),
        };
    });
    const echartLeftUnit = (o.echartLeftUnit as string | undefined) ?? '';
    const echartRightUnit = (o.echartRightUnit as string | undefined) ?? '';
    const jsonAxisBounds = (o.echartJsonAxisBounds as boolean | undefined) ?? false;
    const echartJsonExtra = (o.echartJsonExtra as string | undefined) ?? '';

    /** Option key of the axis bound whose datapoint is being picked, e.g. `echartLeftMaxDp`. */
    const [pickerForBound, setPickerForBound] = useState<string | null>(null);
    const [adapterStates, setAdapterStates] = useState<Record<string, SeriesAdapterState>>({});
    const [jsonProbes, setJsonProbes] = useState<Record<string, JsonProbe>>({});
    // The category names the chart will show, in its order — to say which one the text hits.
    const nowLineCategories = nowLineByLabel
        ? [...new Set(series.flatMap((s) => jsonProbes[s.id]?.labels ?? []))].filter((l) => l !== '')
        : [];
    const nowLineNeedle = echartNowLineMatch.trim().toLowerCase();
    const nowLineHit = nowLineNeedle
        ? nowLineCategories.find((c) => c.toLowerCase().includes(nowLineNeedle))
        : undefined;

    const setSeries = (next: EChartSeriesConfig[]) => setO({ echartSeries: next });

    const updateSeries = (id: string, patch: Partial<EChartSeriesConfig>) => {
        setSeries(series.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    };

    /**
     * Store a series' value conversion (issue #540). A preset's suggested unit lands on the axis
     * the series is plotted against — the unit lives on the widget, not on the series, so picking
     * "W → kW" relabels the axis in one go. Both halves go into a single onConfigChange: series and
     * unit sit in the same options object, so two separate calls would overwrite each other.
     */
    const setSeriesTransform = (
        id: string,
        patch: { valueTransform?: string; valueFactor?: number; valueOffset?: number; unit?: string },
    ) => {
        const { unit, ...rest } = patch;
        const next = series.map((s) => (s.id === id ? { ...s, ...rest } : s));
        const target = series.find((s) => s.id === id);
        const axisKey = (target?.yAxisIndex ?? 0) === 1 ? 'echartRightUnit' : 'echartLeftUnit';
        setO(unit ? { echartSeries: next, [axisKey]: unit } : { echartSeries: next });
    };

    const addSeries = () => {
        const newId = generateId();
        const newSeries: EChartSeriesConfig = {
            id: newId,
            name: `Serie ${series.length + 1}`,
            datapointId: '',
            chartType: 'line',
            color: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4'][series.length % 6],
            source: isJson ? 'json' : 'history',
            historyRange: '24h',
            smooth: true,
            yAxisIndex: 0,
            lineWidth: 2,
        };
        setSeries([...series, newSeries]);
    };

    /**
     * Previous-year comparison (issue #730): a copy of the series that reads its history one year
     * back, inserted right below it — same datapoint, adapter and aggregation, never stacked (two
     * years summed up mean nothing), in a muted colour so the current year stays in front.
     */
    const addComparisonSeries = (id: string) => {
        const idx = series.findIndex((s) => s.id === id);
        if (idx < 0) return;
        const src = series[idx];
        const copy: EChartSeriesConfig = {
            ...src,
            id: generateId(),
            name: `${src.name} (${t('echart.prevYearSuffix')})`,
            color: '#94a3b8',
            stack: undefined,
            timeShift: 1,
            timeShiftUnit: 'year',
        };
        setSeries([...series.slice(0, idx + 1), copy, ...series.slice(idx + 1)]);
    };

    const removeSeries = (id: string) => {
        setSeries(series.filter((s) => s.id !== id));
    };

    /** Drag & drop in the dialog's master list: move one series to another position. */
    const reorderSeries = (from: number, to: number) => {
        if (from === to || from < 0 || from >= series.length) return;
        const next = [...series];
        const [moved] = next.splice(from, 1);
        next.splice(Math.max(0, Math.min(next.length, to)), 0, moved);
        setSeries(next);
    };

    /**
     * A series got a new datapoint. The cached adapter detection is keyed by series id, so it has
     * to go — otherwise the new datapoint would keep the old datapoint's history instances.
     */
    const changeSeriesDatapoint = (id: string, datapointId: string) => {
        updateSeries(id, { datapointId });
        if (!datapointId) return;
        setAdapterStates((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
    };

    // Read the actual datapoint value of every JSON series to learn its structure: which keys
    // exist, which ones hold label and value, and whether the labels are timestamps. Without
    // this the two key fields are pure guesswork for anyone who hasn't read the docs.
    // Probed per series, not per mode: a timeseries chart may hold JSON series next to history
    // ones (issue #595), so the source flag decides — with the JSON mode forcing it on.
    const jsonSeries = series.filter((s) => isJson || s.source === 'json');
    const jsonProbeKey = jsonSeries
        .map((s) => `${s.id}:${s.datapointId}:${s.jsonPath ?? ''}:${s.jsonAxisPath ?? ''}:${s.jsonMultiSeries ? 1 : 0}`)
        .join(',');
    useEffect(() => {
        for (const s of jsonSeries) {
            if (!s.datapointId || s.datapointId.includes('{{')) continue;
            getStateDirect(s.datapointId)
                .then((state) => {
                    // A multi-series template (issue #926) is probed on its first entry's points —
                    // they decide the keys and the axis type for every line alike.
                    const groups = s.jsonMultiSeries ? resolveJsonSeriesEntries(state?.val, s.jsonPath) : null;
                    const arr = groups ? (groups[0]?.data ?? null) : resolveJsonArray(state?.val, s.jsonPath);
                    if (!arr) {
                        setJsonProbes((prev) => ({
                            ...prev,
                            [s.id]: {
                                done: true,
                                invalid: true,
                                // Say where the arrays actually are instead of only that this
                                // path holds none (issue #550).
                                arrayPaths: suggestJsonArrayPaths(state?.val),
                                keys: [],
                                entries: 0,
                                timeLike: false,
                            },
                        }));
                        return;
                    }
                    const first = arr.find((i) => !!i && typeof i === 'object' && !Array.isArray(i)) as
                        | Record<string, unknown>
                        | undefined;
                    const keys = first ? Object.keys(first) : [];
                    const detected = first ? detectJsonKeys(first) : {};
                    const labelKey = s.jsonLabelKey || detected.labelKey;
                    const valueKey = s.jsonValueKey || detected.valueKey;
                    // Sample the first entries rather than all of them — enough to tell a
                    // timestamp column from a text one without walking a 1000-point array.
                    const sample = arr.slice(0, 10).filter((i) => !!i && typeof i === 'object') as Record<
                        string,
                        unknown
                    >[];
                    // `[x, y]` pairs carry their label in front, objects under the label key.
                    const labelOf = (i: unknown): string | undefined =>
                        Array.isArray(i)
                            ? String(i[0] ?? '')
                            : labelKey && i && typeof i === 'object'
                              ? String((i as Record<string, unknown>)[labelKey] ?? '')
                              : undefined;
                    const pair = first ? undefined : (arr.find(Array.isArray) as unknown[] | undefined);
                    const labels = sample.map(labelOf).filter((l): l is string => l !== undefined);
                    const timeLike = labels.length > 0 && labels.every((l) => parseTimeLabel(l) !== null);
                    setJsonProbes((prev) => ({
                        ...prev,
                        [s.id]: {
                            done: true,
                            keys,
                            labelKey,
                            valueKey,
                            sampleLabel: pair
                                ? String(pair[0] ?? '')
                                : labelKey && first
                                  ? String(first[labelKey] ?? '')
                                  : undefined,
                            sampleValue: pair
                                ? String(pair[1] ?? '')
                                : valueKey && first
                                  ? String(first[valueKey] ?? '')
                                  : undefined,
                            labels:
                                labelKey || pair
                                    ? arr
                                          .slice(0, 500)
                                          .map(labelOf)
                                          .filter((l): l is string => l !== undefined)
                                    : undefined,
                            seriesNames: groups?.map((g) => g.name),
                            bounds: parseJsonAxisBounds(state?.val, s),
                            entries: arr.length,
                            timeLike,
                        },
                    }));
                })
                .catch(() => {
                    setJsonProbes((prev) => ({
                        ...prev,
                        [s.id]: { done: true, invalid: true, keys: [], entries: 0, timeLike: false },
                    }));
                });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [jsonProbeKey]);

    // Timestamp labels only make sense on a time axis — switch it on the first time we see them,
    // unless the user has already made a choice.
    useEffect(() => {
        if (!isJson || o.echartJsonTimeAxis !== undefined) return;
        const probes = series.map((s) => jsonProbes[s.id]).filter((p) => p?.done && !p.invalid);
        if (probes.length > 0 && probes.every((p) => p.timeLike)) setO({ echartJsonTimeAxis: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isJson, jsonProbes, o.echartJsonTimeAxis]);

    // Detect history adapters when datapoint changes
    useEffect(() => {
        for (const s of series) {
            const dpId = detectDp(s);
            // Template datapoints ({{dp}}, {{parent}}.x) can't be resolved to a real object,
            // so adapter detection is skipped — a free-text instance field is shown instead.
            if (!dpId || dpId.includes('{{')) continue;
            // JSON series read the datapoint value directly — no history adapter involved.
            // In the JSON mode that goes for every series, whatever its stored source says.
            if (isJson || s.source === 'json') continue;
            const existing = adapterStates[s.id];
            // Only re-detect if we haven't already
            if (existing) continue;
            setAdapterStates((prev) => ({ ...prev, [s.id]: { adapters: [], checking: true } }));
            getObjectDirect(dpId)
                .then((obj) => {
                    const custom = obj?.common?.custom;
                    const adapters = custom
                        ? detectHistoryAdapters(custom as Record<string, { enabled?: boolean }>)
                        : [];
                    setAdapterStates((prev) => ({ ...prev, [s.id]: { adapters, checking: false } }));
                    // Auto-select the only history adapter when none is chosen yet.
                    if (adapters.length === 1 && !s.historyInstance) {
                        updateSeries(s.id, { historyInstance: adapters[0].instance });
                    }
                })
                .catch(() => {
                    setAdapterStates((prev) => ({ ...prev, [s.id]: { adapters: [], checking: false } }));
                });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [series.map((s) => detectDp(s)).join(',')]);

    const refreshAdapters = (id: string, datapointId: string) => {
        if (!datapointId) return;
        setAdapterStates((prev) => ({ ...prev, [id]: { adapters: [], checking: true } }));
        getObjectDirect(datapointId)
            .then((obj) => {
                const custom = obj?.common?.custom;
                const adapters = custom ? detectHistoryAdapters(custom as Record<string, { enabled?: boolean }>) : [];
                setAdapterStates((prev) => ({ ...prev, [id]: { adapters, checking: false } }));
                // Auto-select the only history adapter when none is chosen yet.
                const cur = series.find((x) => x.id === id);
                if (adapters.length === 1 && !cur?.historyInstance) {
                    updateSeries(id, { historyInstance: adapters[0].instance });
                }
            })
            .catch(() => {
                setAdapterStates((prev) => ({ ...prev, [id]: { adapters: [], checking: false } }));
            });
    };

    // Sichtbare Felder: the right axis, the now-line and the current value bring their own settings.
    const visibleFields: VisibleField[] = [
        { key: 'echartShowLegend', label: t('echart.showLegend'), def: !isComparison },
        {
            key: 'echartShowYAxis',
            label: t('echart.showYAxis'),
            children: usesRightAxis ? (
                <ToggleRow
                    visKey="echartShowYAxisRight"
                    label={t('echart.showYAxisRight')}
                    on={echartShowYAxisRight}
                    onChange={(v) => setO({ echartShowYAxisRight: v })}
                />
            ) : undefined,
        },
        {
            key: 'echartShowXAxis',
            label: t('echart.showXAxis'),
            children: (
                <Unavailable reason={hasTimeAxis ? undefined : t('echart.unavailTimeAxisOnly')}>
                    <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.xLabelCount')}
                    </label>
                    <input
                        type="number"
                        min={1}
                        max={24}
                        value={echartXLabelCount ?? ''}
                        placeholder={t('echart.xLabelCountAuto')}
                        onChange={(e) => {
                            const n = Math.round(Number(e.target.value));
                            setO({ echartXLabelCount: e.target.value && n >= 1 ? Math.min(24, n) : undefined });
                        }}
                        className="w-20 text-xs rounded-md px-2 py-1 text-center focus:outline-none"
                        style={inputStyle}
                    />
                    <p className="text-[10px] mt-1 leading-tight" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.xLabelCountHint')}
                    </p>
                </Unavailable>
            ),
        },
        { key: 'echartShowGridLines', label: t('echart.gridLines') },
        {
            key: 'echartNowLine',
            label: t('echart.nowLine'),
            def: false,
            disabledReason: nowLineOffered ? undefined : t('echart.unavailNowLineComparison'),
            children: (
                <>
                    <Unavailable reason={nowLineByLabel ? undefined : t('echart.unavailNowLineMatch')}>
                        <div className="mb-2">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('echart.nowLineMatch')}
                            </label>
                            <div className="flex gap-1.5">
                                <input
                                    type="text"
                                    value={echartNowLineMatch}
                                    onChange={(e) => setO({ echartNowLineMatch: e.target.value })}
                                    className={`${inputCls} flex-1 min-w-0`}
                                    style={inputStyle}
                                />
                                {nowLineCategories.length > 0 && (
                                    <select
                                        value=""
                                        onChange={(e) => e.target.value && setO({ echartNowLineMatch: e.target.value })}
                                        className={`${inputCls} shrink-0`}
                                        style={{ ...inputStyle, width: 'auto', maxWidth: 170 }}
                                    >
                                        <option value="">{t('echart.nowLineMatchPick')}</option>
                                        {nowLineCategories.map((c) => (
                                            <option key={c} value={c}>
                                                {c}
                                            </option>
                                        ))}
                                    </select>
                                )}
                            </div>
                            <p
                                className="aura-nowline-status text-[10px] mt-1 leading-tight"
                                style={{
                                    color:
                                        nowLineNeedle && !nowLineHit && nowLineCategories.length > 0
                                            ? 'var(--danger, #ef4444)'
                                            : 'var(--text-secondary)',
                                }}
                            >
                                {!nowLineByLabel
                                    ? null
                                    : !nowLineNeedle
                                      ? t('echart.nowLineMatchEmpty')
                                      : nowLineHit
                                        ? t('echart.nowLineMatchHit', { label: nowLineHit })
                                        : nowLineCategories.length > 0
                                          ? t('echart.nowLineMatchMiss', { text: echartNowLineMatch.trim() })
                                          : null}
                            </p>
                            <p className="text-[10px] mt-1 leading-tight" style={{ color: 'var(--text-secondary)' }}>
                                {t('echart.nowLineMatchHint')}
                            </p>
                        </div>
                    </Unavailable>
                    <label className="text-[11px] mt-2 mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.nowLineColor')}
                    </label>
                    <div className="flex gap-1.5 items-center">
                        <ColorPicker
                            value={echartNowLineColor}
                            onChange={(v) => setO({ echartNowLineColor: v })}
                            className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent shrink-0"
                        />
                        <input
                            type="text"
                            value={echartNowLineColor}
                            onChange={(e) => setO({ echartNowLineColor: e.target.value })}
                            className="flex-1 min-w-0 text-xs rounded-lg px-2.5 py-2 font-mono focus:outline-none"
                            style={inputStyle}
                            placeholder="#ef4444"
                        />
                    </div>
                    <label className="text-[11px] mt-2 mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.nowLineLabel')}
                    </label>
                    <div className="flex gap-1.5">
                        <input
                            type="text"
                            value={echartNowLineLabel}
                            onChange={(e) => setO({ echartNowLineLabel: e.target.value })}
                            className={`${inputCls} flex-1 min-w-0`}
                            style={inputStyle}
                            placeholder={t('echart.nowLineLabelPlaceholder')}
                        />
                        <select
                            value={echartNowLinePosition}
                            onChange={(e) => setO({ echartNowLinePosition: e.target.value })}
                            disabled={!echartNowLineLabel.trim()}
                            className={`${inputCls} shrink-0`}
                            style={{ ...inputStyle, width: 'auto' }}
                        >
                            <option value="top">{t('echart.nowLinePosTop')}</option>
                            <option value="bottom">{t('echart.nowLinePosBottom')}</option>
                        </select>
                    </div>
                    <p className="text-[10px] mt-1 leading-tight" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.nowLineLabelHint')}
                    </p>
                </>
            ),
        },
        {
            key: 'echartShowCurrent',
            label: t('echart.showCurrentValue'),
            disabledReason: isComparison ? t('echart.unavailCurrentComparison') : undefined,
            children: (
                <>
                    <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.currentValueSource')}
                    </label>
                    <div className="flex gap-1">
                        {(['last', 'first'] as const).map((v) => (
                            <button
                                key={v}
                                onClick={() => setO({ echartCurrentFrom: v })}
                                className="flex-1 text-[11px] py-1 rounded-md hover:opacity-80 transition-opacity"
                                style={{
                                    background: echartCurrentFrom === v ? 'var(--accent)' : 'var(--app-bg)',
                                    color: echartCurrentFrom === v ? '#fff' : 'var(--text-secondary)',
                                    border: `1px solid ${echartCurrentFrom === v ? 'var(--accent)' : 'var(--app-border)'}`,
                                }}
                            >
                                {v === 'last' ? t('echart.currentValueLast') : t('echart.currentValueFirst')}
                            </button>
                        ))}
                    </div>
                    <label className="text-[11px] mt-2 mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.currentValueAlign')}
                    </label>
                    <div className="flex gap-1">
                        {(['left', 'right'] as const).map((v) => (
                            <button
                                key={v}
                                onClick={() => setO({ echartCurrentAlign: v })}
                                className="flex-1 text-[11px] py-1 rounded-md hover:opacity-80 transition-opacity"
                                style={{
                                    background: echartCurrentAlign === v ? 'var(--accent)' : 'var(--app-bg)',
                                    color: echartCurrentAlign === v ? '#fff' : 'var(--text-secondary)',
                                    border: `1px solid ${echartCurrentAlign === v ? 'var(--accent)' : 'var(--app-border)'}`,
                                }}
                            >
                                {v === 'left' ? t('echart.alignLeft') : t('echart.alignRight')}
                            </button>
                        ))}
                    </div>
                </>
            ),
        },
    ];

    return (
        <>
            <VisibleFieldsSection fields={visibleFields} values={o} onChange={setO} />
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                <>
                    {/* ── Mode + series ───────────────────────────────────────────────────
                Both live in the "Datenpunkte verwalten" dialog: the series editor alone had
                grown past a thousand lines and pushed the global settings out of reach. */}
                    <div className="mb-3">
                        <DatapointManagerField
                            title={t('echart.manageSeries')}
                            label={t('echart.manageSeries')}
                            storageKey="aura-echart-dp-modal"
                            hint={t('echart.manageSeriesHint')}
                            count={series.length}
                            entries={managedEntries}
                            resolvedNames={{}}
                            entriesTabLabel={t('echart.seriesTab')}
                            selectHint={t('echart.pickSeries')}
                            emptyState={t('echart.noSeriesYet')}
                            addLabel={t('echart.addSeries')}
                            /* Tab order follows the decisions: the mode decides what a series even is,
                       the number format is the default every series inherits — both belong in
                       FRONT of the series, and each in its own tab so nothing pushes the series
                       list down the dialog (issue #600). */
                            entriesTabIndex={2}
                            tabs={[
                                {
                                    key: 'mode',
                                    label: t('echart.modeTab'),
                                    node: <ChartModePanel mode={echartMode as EChartMode} onChange={setMode} />,
                                },
                                {
                                    key: 'format',
                                    label: t('echart.formatTab'),
                                    node: (
                                        <ChartFormatPanel
                                            decimals={o.decimals as number | undefined}
                                            numberFormat={o.numberFormat as NumberFormat | undefined}
                                            onChange={setO}
                                        />
                                    ),
                                },
                                {
                                    key: 'values',
                                    label: t('echart.valuesTab'),
                                    node: (
                                        <ChartValuesPanel
                                            showValues={echartShowValues}
                                            showStackPercent={echartShowStackPercent}
                                            anyStack={anyStack}
                                            anyPeriod={anyPeriod}
                                            periodPlacement={
                                                (o.echartPeriodPlacement as 'legend' | 'row' | undefined) ?? 'legend'
                                            }
                                            onChange={setO}
                                        />
                                    ),
                                },
                                {
                                    key: 'lines',
                                    label: t('echart.refTab'),
                                    node: (
                                        <ChartRefLinesPanel
                                            lines={(o.echartRefLines as EChartRefLine[] | undefined) ?? []}
                                            isComparison={isComparison}
                                            hasRightAxis={usesRightAxis}
                                            onChange={(lines) =>
                                                setO({ echartRefLines: lines.length > 0 ? lines : undefined })
                                            }
                                        />
                                    ),
                                },
                            ]}
                            onAdd={addSeries}
                            onRemove={removeSeries}
                            onRemoveAll={() => setO({ echartSeries: [] })}
                            onReorder={reorderSeries}
                            renderDetail={(id) => {
                                const s = series.find((x) => x.id === id);
                                if (!s) return null;
                                return (
                                    <ChartSeriesDetail
                                        s={s}
                                        isComparison={isComparison}
                                        isJson={isJson}
                                        allSeriesJson={
                                            series.length > 0 && series.every((x) => isJson || x.source === 'json')
                                        }
                                        echartShowValues={echartShowValues}
                                        chartDecimals={chartDecimals}
                                        chartNumberFormat={chartNumberFormat}
                                        jsonTimeAxis={jsonTimeAxis}
                                        jsonAxisBounds={jsonAxisBounds}
                                        probe={jsonProbes[s.id]}
                                        adState={adapterStates[s.id]}
                                        update={(patch) => updateSeries(s.id, patch)}
                                        onTransform={(patch) => setSeriesTransform(s.id, patch)}
                                        onDatapointChange={(dpId) => changeSeriesDatapoint(s.id, dpId)}
                                        onDetect={() => refreshAdapters(s.id, detectDp(s))}
                                        onWidgetOption={setO}
                                        onAddComparison={() => addComparisonSeries(s.id)}
                                    />
                                );
                            }}
                        />
                    </div>
                </>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <SubGroup title={t('wf.history.timeRange')}>
                    <Unavailable
                        reason={
                            isComparison
                                ? t('echart.unavailRangeComparison')
                                : isJson
                                  ? t('echart.unavailRangeJson')
                                  : !anyHistory
                                    ? t('echart.unavailRangeNoHistory')
                                    : undefined
                        }
                    >
                        <div className="mb-2">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('echart.timeRange')}
                            </label>
                            <div className="flex gap-1 flex-wrap">
                                {CHART_RANGES.map((r) => (
                                    <button
                                        key={r}
                                        onClick={() => setO({ echartRange: r })}
                                        className="flex-1 text-[11px] py-1 rounded-md hover:opacity-80 transition-opacity"
                                        style={{
                                            background: echartRange === r ? 'var(--accent)' : 'var(--app-bg)',
                                            color: echartRange === r ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${echartRange === r ? 'var(--accent)' : 'var(--app-border)'}`,
                                            minWidth: 36,
                                        }}
                                    >
                                        {chartRangeLabel(r, t)}
                                    </button>
                                ))}
                            </div>
                            {echartRange === 'custom' && (
                                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                    <input
                                        type="number"
                                        min={1}
                                        max={999}
                                        value={echartRangeCustomValue}
                                        onChange={(e) =>
                                            setO({ echartRangeCustomValue: Math.max(1, Number(e.target.value) || 1) })
                                        }
                                        className="w-16 text-xs rounded-md px-2 py-1 text-center focus:outline-none"
                                        style={inputStyle}
                                    />
                                    {RANGE_UNITS.map((u) => (
                                        <button
                                            key={u}
                                            onClick={() => setO({ echartRangeCustomUnit: u })}
                                            className="text-[11px] px-2 py-1 rounded-md transition-opacity hover:opacity-80"
                                            style={{
                                                background:
                                                    echartRangeCustomUnit === u ? 'var(--accent)' : 'var(--app-bg)',
                                                color: echartRangeCustomUnit === u ? '#fff' : 'var(--text-secondary)',
                                                border: `1px solid ${echartRangeCustomUnit === u ? 'var(--accent)' : 'var(--app-border)'}`,
                                            }}
                                        >
                                            {t(`rangeChips.unit.${u}`)}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {!lockRange && !hasOwnChips && (
                                <div className="mt-2">
                                    <label
                                        className="text-[11px] mb-1 block"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('echart.visibleRanges')}
                                    </label>
                                    <div className="flex gap-1 flex-wrap">
                                        {frontendPresets.map((r) => {
                                            const active = visibleRanges.includes(r);
                                            return (
                                                <button
                                                    key={r}
                                                    onClick={() => toggleVisibleRange(r)}
                                                    className="flex-1 text-[11px] py-1 rounded-md hover:opacity-80 transition-opacity"
                                                    style={{
                                                        background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                        color: active ? '#fff' : 'var(--text-secondary)',
                                                        border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                                        minWidth: 36,
                                                    }}
                                                >
                                                    {chartRangeLabel(r, t)}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                            {!lockRange && (
                                <RangeChipsEditor
                                    value={o.rangeChips}
                                    defaults={[
                                        ...visibleRanges,
                                        ...(echartRange === 'custom'
                                            ? [rangeKey('custom', echartRangeCustomValue, echartRangeCustomUnit)]
                                            : []),
                                    ]}
                                    onChange={(next) => setO({ rangeChips: next })}
                                    withInterval={hasDelta}
                                />
                            )}
                            <Unavailable reason={hasDelta ? undefined : t('echart.intervalChipsNoDelta')}>
                                <div className="mt-2" data-testid="echart-interval-chips-config">
                                    <label
                                        className="text-[11px] mb-1 block"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('echart.intervalChips')}
                                    </label>
                                    <div className="flex gap-1 flex-wrap">
                                        {INTERVAL_CODES.map((code) => {
                                            const b = parseBucketCode(code)!;
                                            const active = intervalChips.includes(b);
                                            return (
                                                <button
                                                    key={code}
                                                    data-bucket={b}
                                                    onClick={() => toggleIntervalChip(b)}
                                                    className="flex-1 text-[11px] py-1 rounded-md hover:opacity-80 transition-opacity"
                                                    style={{
                                                        background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                        color: active ? '#fff' : 'var(--text-secondary)',
                                                        border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                                        minWidth: 36,
                                                    }}
                                                >
                                                    {t(`echart.intervalChip.${b}`)}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <p
                                        className="text-[10px] mt-1"
                                        style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                    >
                                        {t('echart.intervalChipsHint')}
                                    </p>
                                </div>
                            </Unavailable>
                            <label className="flex items-center gap-2 mt-2 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={lockRange}
                                    onChange={(e) => setO({ lockRange: e.target.checked })}
                                    className="rounded"
                                />
                                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('echart.lockRangeToggle')}
                                </span>
                            </label>
                            <ChartNavSettings
                                o={o}
                                set={setO}
                                keys={ECHART_NAV_KEYS}
                                forecastUnavailable={
                                    echartMode === 'timeseries' ? undefined : t('echart.forecastNeedsTimeseries')
                                }
                            />
                        </div>
                    </Unavailable>
                </SubGroup>
                <SubGroup title={t('cfg.echart.axes')}>
                    {/* Left Y-Axis */}
                    <div className="mb-2">
                        <p className="text-[11px] mb-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
                            {t('echart.yAxisLeft')}
                        </p>
                        <div className="flex gap-1.5 mb-1">
                            <input
                                type="text"
                                value={echartLeftUnit}
                                onChange={(e) => setO({ echartLeftUnit: e.target.value || undefined })}
                                placeholder={t('echart.unitLeft')}
                                className={`${inputCls} flex-1`}
                                style={inputStyle}
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <AxisBoundRow
                                valueKey="echartLeftMin"
                                dpKey="echartLeftMinDp"
                                autoToken="dataMin"
                                placeholder={t('echart.min')}
                                o={o}
                                setO={setO}
                                onPickDp={() => setPickerForBound('echartLeftMinDp')}
                            />
                            <AxisBoundRow
                                valueKey="echartLeftMax"
                                dpKey="echartLeftMaxDp"
                                autoToken="dataMax"
                                placeholder={t('echart.max')}
                                o={o}
                                setO={setO}
                                onPickDp={() => setPickerForBound('echartLeftMaxDp')}
                            />
                        </div>
                    </div>

                    {/* Right Y-Axis — the comparison bars all hang on the left one */}
                    <Unavailable reason={isComparison ? t('echart.unavailRightAxisComparison') : undefined}>
                        <div className="mb-2">
                            <p className="text-[11px] mb-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
                                {t('echart.yAxisRight')}
                            </p>
                            <div className="flex gap-1.5 mb-1">
                                <input
                                    type="text"
                                    value={echartRightUnit}
                                    onChange={(e) => setO({ echartRightUnit: e.target.value || undefined })}
                                    placeholder={t('echart.unitRight')}
                                    className={`${inputCls} flex-1`}
                                    style={inputStyle}
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <AxisBoundRow
                                    valueKey="echartRightMin"
                                    dpKey="echartRightMinDp"
                                    autoToken="dataMin"
                                    placeholder={t('echart.min')}
                                    o={o}
                                    setO={setO}
                                    onPickDp={() => setPickerForBound('echartRightMinDp')}
                                />
                                <AxisBoundRow
                                    valueKey="echartRightMax"
                                    dpKey="echartRightMaxDp"
                                    autoToken="dataMax"
                                    placeholder={t('echart.max')}
                                    o={o}
                                    setO={setO}
                                    onPickDp={() => setPickerForBound('echartRightMaxDp')}
                                />
                            </div>
                        </div>
                    </Unavailable>
                </SubGroup>
                <SubGroup title={t('echart.jsonOverride')} count={echartJsonExtra ? t('echart.active') : undefined}>
                    <p className="text-[10px] mb-1 leading-tight" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.jsonOverrideHint')}
                    </p>
                    <textarea
                        value={echartJsonExtra}
                        onChange={(e) => setO({ echartJsonExtra: e.target.value || undefined })}
                        placeholder={'{\n  "series": [...]\n}'}
                        rows={6}
                        className="w-full text-xs rounded-lg px-2.5 py-2 font-mono focus:outline-none resize-y"
                        style={inputStyle}
                    />
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.behavior')} sectionKey="behavior">
                <>
                    {/* Animation */}
                    <div className="flex items-center justify-between mb-2">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('echart.animation')}
                        </label>
                        <button
                            onClick={() => setO({ echartAnimation: !echartAnimation })}
                            className="relative w-9 h-5 rounded-full transition-colors"
                            style={{ background: echartAnimation ? 'var(--accent)' : 'var(--app-border)' }}
                        >
                            <span
                                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                style={{ left: echartAnimation ? '18px' : '2px' }}
                            />
                        </button>
                    </div>
                    {/* Hover tooltip (issue #1040) */}
                    <div className="flex items-center justify-between mb-2">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('echart.tooltip')}
                        </label>
                        <button
                            onClick={() => setO({ echartTooltip: echartTooltip ? false : undefined })}
                            className="relative w-9 h-5 rounded-full transition-colors"
                            style={{ background: echartTooltip ? 'var(--accent)' : 'var(--app-border)' }}
                        >
                            <span
                                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                style={{ left: echartTooltip ? '18px' : '2px' }}
                            />
                        </button>
                    </div>
                    {/* Live update interval (issue #1015) */}
                    <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('echart.liveInterval')}
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={3600}
                            value={(o.echartLiveInterval as number | undefined) ?? ''}
                            placeholder="0"
                            onChange={(e) => {
                                const n = Math.round(Number(e.target.value));
                                setO({ echartLiveInterval: e.target.value && n > 0 ? Math.min(3600, n) : undefined });
                            }}
                            className="w-20 text-xs rounded-md px-2 py-1 text-center focus:outline-none"
                            style={inputStyle}
                        />
                    </div>
                    <p className="text-[10px] mb-2 leading-tight" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.liveIntervalHint')}
                    </p>
                </>
            </ConfigSection>

            {/* Datapoint Picker Modal */}
            {/* Datapoint picker for an axis bound */}
            {pickerForBound && (
                <DatapointPicker
                    currentValue={(o[pickerForBound] as string | undefined) ?? ''}
                    onSelect={(id) => {
                        setO({ [pickerForBound]: id || undefined });
                        setPickerForBound(null);
                    }}
                    onClose={() => setPickerForBound(null)}
                />
            )}
        </>
    );
}
