import { useState, useEffect, useMemo, useRef } from 'react';
import { getHistoryDirect, getStateFromCache, getObjectDirect, isStateFresh, type HistoryEntry } from './useIoBroker';
import { detectHistoryAdapters, TOTAL_FLOOR_MS, type DetectedAdapter } from './useChartHistory';
import { applyValueTransform, transformMagnitude, transformSign } from '../utils/valueTransform';
import { parseCommonStates } from '../utils/chartAxis';
import type { NumberFormat } from '../utils/formatValue';
import type { ioBrokerState } from '../types';
import { unitSpanMs, type RangeUnit } from '../utils/rangeChips';
import { loadWeather, weatherNewest, weatherPoints, type WeatherRun } from '../utils/weatherForecast';
import { systemLocation } from './systemLocation';
import {
    bucketFormula,
    combineBuckets,
    combineFormula,
    evalFormula,
    formulaProblem,
    FORMULA_RAW_COUNT,
    FORMULA_RAW_MAX_MS,
    integrate,
    integrateBuckets,
    timeAverage,
    usableInputs,
    type FormulaBucketMode,
    type FormulaInput,
} from '../utils/formulaSeries';

export type EChartTimeRange = '1h' | '6h' | '24h' | '7d' | '30d' | '1y' | 'total' | 'custom';

/** Calendar bucket the `delta` aggregation differences a rising counter over. */
export type DeltaBucket = 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'year';

/** Buckets from fine to coarse — hour, day, month, quarter and year nest; the week does not. */
export const DELTA_BUCKET_ORDER: DeltaBucket[] = ['hour', 'day', 'week', 'month', 'quarter', 'year'];

/** What the user picks — `auto` derives the bucket from the selected window (issue #536). */
export type DeltaBucketSetting = DeltaBucket | 'auto';

export interface EChartSeriesConfig {
    id: string;
    /**
     * Shown on the legend, in the tooltip, the period row and — in comparison mode — as the bar's
     * label on the x axis. May carry bindings like free HTML (issue #919): `{dp.id}`,
     * `{dp.id;date(DD.MM.)}`, `{{ a + b }}`, e.g. a forecast date from a datapoint. Reads `Serie n`
     * until the referenced datapoints have a value.
     */
    name: string;
    datapointId: string;
    chartType: 'line' | 'bar' | 'area' | 'scatter';
    /**
     * The line/bar colour: a theme token (`var(--accent-green)`) like everywhere
     * else, or a fixed value (`#3b82f6`, `rgb(...)`, `red`).
     *
     * A canvas cannot read CSS, so the widget resolves the token at its own
     * element before handing the option to eCharts (hooks/useResolvedColors.ts) —
     * which is what lets a chart follow the theme, a design picked per section and
     * the widget's own `styleOverride`. A token no theme defines resolves to
     * nothing and leaves the built-in palette in charge, which is also what an
     * unset colour does.
     */
    color?: string;
    historyInstance?: string;
    historyRange?: EChartTimeRange;
    historyRangeCustomValue?: number;
    historyRangeCustomUnit?: RangeUnit;
    smooth?: boolean;
    /**
     * Draw a line/area as a step line: each value holds until the next one (issue #718). Unset =
     * on for a boolean datapoint, off otherwise. Overrides `smooth`.
     */
    step?: boolean;
    /**
     * Texts in place of values, typed as `0=An; 1=Aus` (issue #718) — in the tooltip, the value
     * labels, the current-value block and, when every series on the axis agrees, on the axis. Unset
     * = the datapoint's own `common.states`, as long as the series is not converted (ƒx).
     */
    valueLabels?: string;
    /**
     * Y axis the series is plotted against: 0 = left, 1 = right. 2 and up only work with further
     * axes added through `echartJsonExtra` (a full `yAxis` array); such an axis has no widget unit,
     * so the series wants its own `unit`. With `ownAxis` only the side counts (0 left, 1 right).
     */
    yAxisIndex?: number;
    /**
     * Plot the series against a y scale of its own instead of the left/right axis (issue #959) —
     * e.g. a valve position 0–100 % across the full chart height next to temperatures in °C. The
     * scale's unit is the series' own `unit`. Not in comparison mode.
     */
    ownAxis?: boolean;
    /** Draw the own scale's labels outside the left/right axis (side from `yAxisIndex`), in the series colour. Default off = a hidden scale. */
    ownAxisShow?: boolean;
    /** Fixed start of the own scale (e.g. 0). Unset = fit to the data (bars and stacks start at 0). */
    ownAxisMin?: number;
    /** Fixed end of the own scale (e.g. 100). Unset = fit to the data. */
    ownAxisMax?: number;
    /**
     * Unit of this series' numbers in the tooltip, the value labels, the current-value block and the
     * period value — wins over the unit of its axis (`echartLeftUnit`/`echartRightUnit`). Empty
     * string = no unit at all. Unset = the axis unit.
     */
    unit?: string;
    lineWidth?: number;
    /**
     * Stack this series onto the other stacked series of its y axis (issue #541) — e.g. battery
     * discharge + grid draw adding up to the house consumption. Stacks are grouped per axis, since
     * summing values from two differently scaled axes would be meaningless. See `alignStackedSeries`
     * for why the points have to be resampled onto a shared timeline first.
     */
    stack?: boolean;
    /**
     * Outline a stacked area band with the series colour (default off). Off, because the outline of
     * a band at value 0 lies on the band below it and reads as a curve with no area — see
     * `outlineWidthFor`. Only meaningful for a stacked area.
     */
    stackOutline?: boolean;
    /**
     * Draw the value at every data point of this series, overriding the widget-wide
     * `echartShowValues` (issue #584). Unset = follow the widget. A bar chart with a temperature
     * line over it usually wants the numbers on the bars only.
     */
    showValues?: boolean;
    /**
     * Label only every n-th point (default 1 = every point, issue #584). Counted back from the
     * newest point, so the latest value always keeps its label. Only acts where the series has
     * more than one point — a comparison bar is never thinned out.
     */
    labelInterval?: number;
    /**
     * Fill opacity of an area in percent (10–100), unset = the default of `areaOpacityFor`: a
     * stacked band is opaque so it shows the colour it was given, a single area stays a wash to
     * see through (issue #557). Only meaningful for an area.
     */
    areaOpacity?: number;
    /** Absolute window override (ms epoch) — set by the widget's day navigation; wins over historyRange. */
    historyStart?: number;
    historyEnd?: number;
    /**
     * Lead of the rolling window into the future, in ms (forecasts) — set by the widget. The window
     * keeps its length and ends this far after now: `2d` with 36 h lead = now − 12 h … now + 36 h.
     */
    historyLead?: number;
    /**
     * The window may reach into the future and points after now are data (a forecast written with
     * its own timestamps) — set by the widget. An absolute window is not cut at now, and the live
     * value is never appended behind such points.
     */
    historyFuture?: boolean;
    /**
     * getHistory aggregation for stepped fetches (default `average`). `minmax` keeps the real
     * extreme points with their true timestamps — right for sparsely change-logged datapoints
     * (e.g. daily rain counters), where bucket averages smear resets and dropped empty buckets
     * let the chart interpolate across days. `none` disables bucketing entirely and returns the
     * raw logged points — no server-side averaging that could smear a value across a gap.
     * `delta` is for ever-rising totalisers (electricity/water meters): instead of the counter
     * reading it plots the consumption per calendar bucket — see `deltaBucket` (issue #521).
     * `total` with a `deltaBucket` sums every logged value per calendar bucket — for a datapoint
     * that stores finished daily values (a day's yield written at 23:59), not a running counter.
     */
    aggregate?: 'average' | 'minmax' | 'max' | 'min' | 'total' | 'none' | 'delta';
    /**
     * Calendar bucket the `delta` aggregation differences over (default `hour`; also `quarter`). `auto`
     * derives it from the active window instead — up to 1 day hourly, 45 days daily, 180 days weekly,
     * 3 years monthly, 10 years quarterly, beyond that yearly. A range chip with `/…` or the widget's
     * `intervalChips` override it in the frontend. With `aggregate` `max` or `min` it makes the
     * extremes calendar ones: one point per bucket (the day's high and low of a temperature), drawn
     * in the middle of it — unset there = equal steps over the window, as before. With `total` it
     * sums per calendar bucket: daily totals become monthly or yearly bars.
     */
    deltaBucket?: DeltaBucketSetting;
    /**
     * What a `delta` series reads. `meter` (default) = a counter reading: the bars difference it.
     * `power` = a power value in W: the bars are the area under its curve per bucket, in Wh (with
     * `valueFactor` 0.001 in kWh) — energy per day or month for a device that only reports its
     * current power. Read in fine averaged steps, so the bars wait for the periodic refetch.
     */
    deltaSource?: 'meter' | 'power';
    /**
     * Where the series gets its points from. `history` (default) queries a history adapter;
     * `json` reads a JSON array straight out of the datapoint's value — for datapoints that
     * already hold pre-aggregated label/value pairs (issue #509). `formula` computes the series
     * from several datapoints (`formulaInputs` + `formula`, issue #930) — `datapointId` stays empty.
     * `weather` draws the Open-Meteo forecast of a place (`weatherField`, `weatherRun`, optional
     * `weatherLatitude`/`weatherLongitude`, default the ioBroker system settings): 14 days back,
     * 16 days ahead, no datapoint and no history adapter. Daily fields sit at noon. Set
     * `echartNavFuture: "data"` and a lead (range chip `2d+36h`) to see the future.
     */
    source?: 'history' | 'json' | 'formula' | 'weather';
    /** `weather` series: what to draw (utils/weatherForecast WEATHER_FIELDS: temperature, dayTemperatureMax …). */
    weatherField?: string;
    /**
     * `weather` series: `current` forecast (default), `previous` = for the past what was forecast
     * the day before, `analysis` = the model up to now only (rain that fell).
     */
    weatherRun?: WeatherRun;
    /** `weather` series: the place; unset = ioBroker's system settings. */
    weatherLatitude?: number;
    weatherLongitude?: number;
    /**
     * Inputs of a `formula` series: variable name → datapoint, optionally with its own history
     * instance. Inputs logged on change only hold their last value until the next one.
     */
    formulaInputs?: FormulaInput[];
    /** Expression over the input names, e.g. `(is - ib) * u` or `a + b + c` (binding syntax, no JS). */
    formula?: string;
    /** Dotted path into the parsed JSON value down to the array, e.g. `data.hours`. Empty = root. */
    jsonPath?: string;
    /**
     * The array at `jsonPath` holds whole series instead of points (issue #926): one line per entry
     * `{"name": …, "data": […], "color"?: …, "lineStyle"?: "dashed"|"dotted", "yAxisIndex"?: …,
     * "type"?: "line"|"bar"|"area"|"scatter"}`, so the number of lines follows the payload. `data`
     * takes the same points as a plain JSON series, or `[x, y]` pairs. This series' own settings
     * (chart type, smoothing, unit, axis, stacking …) are the template of every line; name and
     * colour come from the entry — without a `color` each name keeps a palette colour of its own.
     */
    jsonMultiSeries?: boolean;
    /** Object key holding the x category (default `label`). */
    jsonLabelKey?: string;
    /** Object key holding the y value (default `value`). */
    jsonValueKey?: string;
    /**
     * Dotted path to the object holding the y-axis bounds, e.g. `axis` for
     * `{"axis": {"min": 0, "max": 100}, "data": [...]}`. Empty = look for the block automatically.
     * Only read when the widget has `echartJsonAxisBounds` switched on (issue #550).
     */
    jsonAxisPath?: string;
    /**
     * Display-only value conversion, per series (issue #540): every point, the live value and the
     * current-value block are shown as `raw * valueFactor + valueOffset` — the datapoint and its
     * history records are never touched. Set through the ƒx button next to the series' datapoint;
     * `valueTransform` only remembers which preset was picked (several share a factor, e.g. W→kW
     * and Wh→kWh are both ×0.001).
     *
     * A `delta` series is converted before differencing, so the offset cancels out — as it must:
     * a shifted counter reading consumes exactly as much per bucket as an unshifted one. Its SIGN
     * is applied afterwards instead — see `deltaTransform`.
     */
    valueTransform?: string;
    valueFactor?: number;
    valueOffset?: number;
    /**
     * Decimal places of this series' numbers (issue #600), unset = follow the chart-wide setting
     * in the "Datenpunkte verwalten" dialog (which itself falls back to the global default). A
     * kWh line next to a percentage wants a different precision than the rest of the chart.
     */
    decimals?: number;
    /** Thousands separator of this series' numbers, unset = follow the chart-wide setting. */
    numberFormat?: NumberFormat;
    /**
     * Comparison series (issue #730): read the history this many `timeShiftUnit`s further back and
     * draw it over the current window — e.g. 1 year = last year's monthly consumption next to this
     * year's bars. Unset / 0 = no shift. The shifted series is a frozen view: no live updates, its
     * "current" value is its newest point. In `echartMode: 'comparison'` the bar is the last
     * reading at now minus the shift; no reading there = empty bar. Needs history: without a
     * `historyInstance` the logging instance is detected even with `autoHistoryInstance` off.
     * Ignored for a `total` window and for JSON series.
     */
    timeShift?: number;
    /** Unit of `timeShift` (default `year`). Calendar steps, so a month back lands on the same day. */
    timeShiftUnit?: TimeShiftUnit;
    /**
     * One number over the charted window, shown next to the series (issue #749) — e.g. the energy
     * fed in over the selected 30 days. Follows the range buttons, the day navigation and a time
     * shift. `consumption` = sum of every rise (meters, reset-aware), `change` = end − start,
     * `min`/`max`/`average` over the readings, `integral` = area under the curve per hour (W → Wh,
     * #930); a `delta` series reads them off its bars. Placement:
     * widget option `echartPeriodPlacement`. Unset = none. Ignored for JSON series and in
     * comparison/JSON mode.
     */
    periodValue?: PeriodValueKind;
}

/**
 * What `EChartSeriesConfig.periodValue` computes over the window:
 * - `consumption`: sum of every rise of a counter — reset-aware like the `delta` bars;
 * - `change`: last reading minus first (end − start);
 * - `min` / `max` / `average`: over the readings;
 * - `integral`: area under the curve per hour, each reading held until the next (W → Wh).
 *
 * A `delta` series reads its bars instead: `consumption` and `change` are their sum, the other three
 * the smallest/largest/mean bar ("highest daily consumption").
 */
export type PeriodValueKind = 'consumption' | 'change' | 'min' | 'max' | 'average' | 'integral';

/** Calendar unit a comparison series is shifted by — see `EChartSeriesConfig.timeShift`. */
export type TimeShiftUnit = 'hour' | 'day' | 'week' | 'month' | 'year';

/**
 * Move `ts` by `amount` calendar units (negative = into the past). Days, weeks, months and years
 * step along the local calendar rather than in fixed milliseconds, so a year back from 1 March is
 * 1 March again and a day back across a DST switch keeps the wall-clock time. A day that doesn't
 * exist in the target month (31 → February) rolls over the way `Date` does.
 */
export function shiftTime(ts: number, amount: number, unit: TimeShiftUnit): number {
    if (!amount) return ts;
    if (unit === 'hour') return ts + amount * 3_600_000;
    const d = new Date(ts);
    if (unit === 'day') d.setDate(d.getDate() + amount);
    else if (unit === 'week') d.setDate(d.getDate() + amount * 7);
    else if (unit === 'month') d.setMonth(d.getMonth() + amount);
    else d.setFullYear(d.getFullYear() + amount);
    return d.getTime();
}

/** The shift of a comparison series in whole units back, or null when the series isn't shifted. */
export function seriesTimeShift(s: EChartSeriesConfig): { amount: number; unit: TimeShiftUnit } | null {
    const amount = Math.round(Number(s.timeShift) || 0);
    if (amount <= 0 || s.source === 'json') return null;
    return { amount, unit: s.timeShiftUnit ?? 'year' };
}

/** Start of the bucket right after the one `ts` falls into. */
export function nextBucketStart(ts: number, bucket: DeltaBucket): number {
    const d = new Date(bucketStart(ts, bucket));
    if (bucket === 'hour') d.setHours(d.getHours() + 1);
    else if (bucket === 'day') d.setDate(d.getDate() + 1);
    else if (bucket === 'week') d.setDate(d.getDate() + 7);
    else if (bucket === 'month') d.setMonth(d.getMonth() + 1);
    else if (bucket === 'quarter') d.setMonth(d.getMonth() + 3);
    else d.setFullYear(d.getFullYear() + 1);
    return d.getTime();
}

/**
 * A state or history value as a number the chart can plot: a boolean draws as 1/0 (issue #718),
 * anything else that is not a finite number is dropped.
 */
export function chartNumber(v: unknown): number | null {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return null;
}

/** Whether a datapoint is declared `common.type: boolean` — read from the (cached) object. */
export function datapointIsBoolean(id: string): Promise<boolean> {
    if (!id || id.includes('{{')) return Promise.resolve(false);
    return getObjectDirect(id)
        .then((obj) => obj?.common?.type === 'boolean')
        .catch(() => false);
}

/** What a chart takes from a datapoint's object (issue #718). */
export interface DatapointMeta {
    /** Datapoints declared `common.type: boolean`. */
    bools: Set<string>;
    /** Value texts from `common.states`, per datapoint — only those that declare any. */
    states: Map<string, Map<number, string>>;
}

/**
 * Type and value texts of the datapoints among `ids`, read from their (cached) objects. A boolean
 * series is drawn as a step line by default and gives a boolean-only axis exactly 0 and 1;
 * `common.states` is the default of a series' value texts.
 */
export function useDatapointMeta(ids: string[]): DatapointMeta {
    const [meta, setMeta] = useState<DatapointMeta>(() => ({ bools: new Set(), states: new Map() }));
    const key = ids.join('|');
    useEffect(() => {
        let alive = true;
        const wanted = ids.filter((id) => !!id && !id.includes('{{'));
        Promise.all(wanted.map((id) => getObjectDirect(id).catch(() => null))).then((objs) => {
            if (!alive) return;
            const bools = new Set<string>();
            const states = new Map<string, Map<number, string>>();
            objs.forEach((obj, i) => {
                if (obj?.common?.type === 'boolean') bools.add(wanted[i]);
                const m = parseCommonStates((obj?.common as { states?: unknown } | undefined)?.states);
                if (m.size > 0) states.set(wanted[i], m);
            });
            const sig = (m: DatapointMeta) =>
                JSON.stringify([[...m.bools].sort(), [...m.states.entries()].map(([k, v]) => [k, [...v]])]);
            setMeta((prev) => (sig(prev) === sig({ bools, states }) ? prev : { bools, states }));
        });
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    return meta;
}

/** A series' raw number as it should be displayed — see `valueFactor` / `valueOffset`. */
function seriesValue(s: EChartSeriesConfig, raw: number): number {
    return applyValueTransform(raw, s.valueFactor, s.valueOffset);
}

/**
 * The same conversion split into magnitude and sign, for the `delta` path (issue #594).
 *
 * A negative factor — "draw feed-in / battery charging below the zero line" — turns a rising
 * counter into a falling one, and `bucketDeltas` reads every step of a falling counter as a reset
 * or a glitch: the series came out as a row of zeros. So the counter is differenced on its
 * MAGNITUDE and the sign lands on the finished bars. For a positive factor that is the very same
 * number (`f·(a−b) = f·a − f·b`), so nothing about an existing chart changes.
 */
export function deltaTransform(s: EChartSeriesConfig): { factor: number; sign: 1 | -1 } {
    return { factor: transformMagnitude(s.valueFactor) ?? 1, sign: transformSign(s.valueFactor) };
}

/** A counter reading in the magnitude space `bucketDeltas` differences in. */
function deltaMagnitude(s: EChartSeriesConfig, raw: number): number {
    return applyValueTransform(raw, deltaTransform(s).factor, s.valueOffset);
}

/**
 * One line a multi-series JSON template fans out into (issue #926) — set by the widget, never
 * stored: `jsonSeriesEntry` names the payload entry the line reads its points from, `lineType`
 * carries the entry's `lineStyle`.
 */
export interface JsonFannedSeries extends EChartSeriesConfig {
    jsonSeriesEntry?: string;
    lineType?: 'solid' | 'dashed' | 'dotted';
}

/** One series of a multi-series JSON payload (issue #926), with its points still raw. */
export interface JsonSeriesEntry {
    name: string;
    data: unknown[];
    color?: string;
    lineStyle?: 'solid' | 'dashed' | 'dotted';
    yAxisIndex?: number;
    chartType?: EChartSeriesConfig['chartType'];
}

/** One label/value pair of a JSON-sourced series. */
export interface JsonPoint {
    label: string;
    value: number;
}

/** Y-axis scale a JSON payload asks for — either bound may be missing (issue #550). */
export interface JsonAxisBounds {
    min?: number;
    max?: number;
}

export interface SeriesDataResult {
    data: [number, number][];
    current: number | null;
    loading: boolean;
    /** Categorical points — only filled for `source: 'json'` series. */
    points?: JsonPoint[];
    /** Y-axis min/max the payload carries alongside its data — only for `source: 'json'`. */
    bounds?: JsonAxisBounds;
    /**
     * Calendar bucket the points were differenced over — only for `aggregate: 'delta'`. Reported
     * rather than re-derived, because an `auto` bucket over a `total` window depends on the probed
     * recording length, which only the fetch knows (issue #570).
     */
    deltaBucket?: DeltaBucket;
    /**
     * The series' `periodValue` over the window — only for history series that are not `delta`
     * (those derive it from their bars). Undefined until the fetch came back.
     */
    period?: number | null;
    /**
     * The history adapter's error from the last fetch, e.g. InfluxDB refusing to average a field
     * that also holds strings. Cleared by the next successful fetch; `data` keeps what was there.
     */
    error?: string;
}

const RANGE_MS: Record<Exclude<EChartTimeRange, 'custom'>, number> = {
    '1h': 3_600_000,
    '6h': 21_600_000,
    '24h': 86_400_000,
    '7d': 604_800_000,
    '30d': 2_592_000_000,
    '1y': 31_536_000_000,
    total: TOTAL_FLOOR_MS,
};

const RANGE_STEP: Record<Exclude<EChartTimeRange, 'custom'>, number | undefined> = {
    '1h': undefined,
    '6h': 300_000,
    '24h': 900_000,
    '7d': 3_600_000,
    '30d': 21_600_000,
    // A year at the 6 h step would be ~1460 rows and run into the `count` cap below.
    '1y': 86_400_000,
    // Unused: a `total` window sizes its step from the probed span instead, since how long it
    // actually is only becomes known after the probe.
    total: 86_400_000,
};

/**
 * Millisecond span of a range selection — also used by the widget to frame flat "no change" windows.
 *
 * `total` has no configured span; it reports the floor, which is what live-window trimming needs
 * (never trim). The fetch path does NOT use this for `total` — it probes the real start instead.
 */
export function rangeToMs(range: EChartTimeRange, customValue?: number, customUnit?: RangeUnit): number {
    if (range === 'custom') return unitSpanMs(customValue ?? 24, customUnit ?? 'h');
    return RANGE_MS[range];
}

function getRangeMs(s: EChartSeriesConfig): number {
    return rangeToMs(s.historyRange ?? '24h', s.historyRangeCustomValue, s.historyRangeCustomUnit);
}

/** Length of the window actually fetched — an absolute day window overrides the rolling range. */
function windowMs(s: EChartSeriesConfig): number {
    if (typeof s.historyStart === 'number' && typeof s.historyEnd === 'number') {
        return s.historyEnd - s.historyStart;
    }
    return getRangeMs(s);
}

/** Row cap of a raw (unstepped) history fetch. */
export const RAW_FETCH_COUNT = 1000;

const RAW_CAP_STEPS = [10_000, 15_000, 30_000, 60_000, 120_000, 300_000];

/**
 * Step for re-fetching a short window whose raw answer hit `RAW_FETCH_COUNT`. Up to 3 h a series
 * is fetched raw, but a datapoint written every few seconds logs more than 1000 rows in that time:
 * the adapter then hands back only part of the window and the curve breaks off — 180 minutes looked
 * broken while 181 (the first 5-min-stepped span) was fine. The finest step whose rows stay below
 * the cap; `minmax` comes back as up to four rows per step.
 */
export function rawCapStep(rangeMs: number, aggregate?: EChartSeriesConfig['aggregate']): number {
    const perStep = aggregate === 'minmax' ? 4 : 1;
    return (
        RAW_CAP_STEPS.find((st) => Math.ceil(rangeMs / st) * perStep <= RAW_FETCH_COUNT * 0.9) ??
        Math.ceil((rangeMs * perStep) / (RAW_FETCH_COUNT * 0.9) / 60_000) * 60_000
    );
}

function getStepForMs(rangeMs: number): number | undefined {
    if (rangeMs <= 3 * 3_600_000) return undefined;
    if (rangeMs <= 12 * 3_600_000) return 300_000;
    if (rangeMs <= 48 * 3_600_000) return 900_000;
    if (rangeMs <= 14 * 86_400_000) return 3_600_000;
    // Beyond ~2 months the 6 h step exceeds the 1000-row `count` cap — drop to daily, then scale
    // in whole days so even a multi-year `total` window stays at ≈900 rows.
    if (rangeMs <= 60 * 86_400_000) return 21_600_000;
    return Math.max(86_400_000, Math.ceil(rangeMs / 900 / 86_400_000) * 86_400_000);
}

// ── Counter deltas (issue #521) ───────────────────────────────────────────────
// A totaliser (electricity/water meter) logs an ever-rising reading. Plotting it raw gives a
// flat-looking line, because the absolute value (12345 kWh) dwarfs the swings (1.4 kWh). The
// `delta` aggregation instead differences the reading per calendar bucket, so the chart shows
// consumption per hour/day/week/month.

/** Start of the local calendar bucket `ts` falls into. */
/** Fetch step for calendar extremes: fine enough that each bucket holds several readings. */
export function calendarExtremeStep(bucket: DeltaBucket): number {
    return bucket === 'hour' ? 300_000 : bucket === 'day' ? 3_600_000 : 86_400_000;
}

/**
 * Rows a calendar sum reads raw before it falls back to the adapter's per-step sums: a year of
 * daily totals is 365 rows and summed exactly, a dense datapoint is pre-summed per step instead.
 */
export const CALENDAR_SUM_RAW_COUNT = 5000;

/**
 * One point per calendar bucket at the bucket's middle: the highest (or lowest) value in it — a
 * day's high and low at noon, next to a forecast's daily values — or the SUM of its values, which
 * turns logged daily totals into monthly and yearly ones. Pure.
 */
export function calendarExtremes(
    data: [number, number][],
    bucket: DeltaBucket,
    kind: 'max' | 'min' | 'total',
): [number, number][] {
    const by = new Map<number, number>();
    for (const [ts, v] of data) {
        const b = bucketStart(ts, bucket);
        const cur = by.get(b);
        if (kind === 'total') by.set(b, (cur ?? 0) + v);
        else if (cur === undefined || (kind === 'max' ? v > cur : v < cur)) by.set(b, v);
    }
    return [...by.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([b, v]): [number, number] => [b + Math.round((nextBucketStart(b, bucket) - b) / 2), v]);
}

export function bucketStart(ts: number, bucket: DeltaBucket): number {
    const d = new Date(ts);
    d.setMinutes(0, 0, 0);
    if (bucket === 'hour') return d.getTime();
    // setHours(0,…) rather than subtracting 24 h — keeps DST switch days intact.
    d.setHours(0, 0, 0, 0);
    if (bucket === 'day') return d.getTime();
    if (bucket === 'week') {
        // ISO weeks start on Monday; getDay() is Sunday-based.
        d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
        return d.getTime();
    }
    d.setDate(1);
    if (bucket === 'month') return d.getTime();
    // Day is already 1, so setting the month can't roll over into the next one.
    if (bucket === 'quarter') {
        d.setMonth(d.getMonth() - (d.getMonth() % 3));
        return d.getTime();
    }
    d.setMonth(0);
    return d.getTime();
}

/** Start of the bucket immediately preceding the one `ts` falls into. */
export function prevBucketStart(ts: number, bucket: DeltaBucket): number {
    const d = new Date(bucketStart(ts, bucket));
    if (bucket === 'hour') d.setHours(d.getHours() - 1);
    else if (bucket === 'day') d.setDate(d.getDate() - 1);
    else if (bucket === 'week') d.setDate(d.getDate() - 7);
    else if (bucket === 'month') d.setMonth(d.getMonth() - 1);
    else if (bucket === 'quarter') d.setMonth(d.getMonth() - 3);
    else d.setFullYear(d.getFullYear() - 1);
    return d.getTime();
}

/**
 * Concrete bucket for a bucket setting and the window it is charted over (issue #536).
 *
 * An unset bucket keeps the historical `hour` default, so widgets configured before `auto` existed
 * render unchanged. `auto` picks the bucket that gives a readable number of bars for the window:
 * a day of hourly bars, a week or month of daily bars, a year of monthly bars. The thresholds sit
 * above the nominal window lengths (26 h, 45 d, 400 d) so a custom "25 hours" or "31 days" lands in
 * the bucket a user would expect rather than one step coarser. The weekly band only ever comes from
 * a custom window (no preset falls into it) and keeps a "90 days" selection at ~13 bars instead of
 * the three a monthly bucket would give.
 *
 * Monthly bars reach up to three years and quarterly ones up to ten (issue #1036): a two-year
 * window used to drop straight to the yearly bucket and came out as three bars.
 */
export function resolveDeltaBucket(setting: DeltaBucketSetting | undefined, rangeMs: number): DeltaBucket {
    if (setting !== 'auto') return setting ?? 'hour';
    if (rangeMs <= 26 * 3_600_000) return 'hour';
    if (rangeMs <= 45 * 86_400_000) return 'day';
    if (rangeMs <= 180 * 86_400_000) return 'week';
    if (rangeMs <= 1130 * 86_400_000) return 'month';
    if (rangeMs <= 3700 * 86_400_000) return 'quarter';
    return 'year';
}

/**
 * Number of bars a bucket would give over a window, roughly — used to grey out interval chips
 * whose choice would flood the chart (hourly bars over a year) or leave it with a single bar.
 */
export function approxBucketCount(bucket: DeltaBucket, rangeMs: number): number {
    const len: Record<DeltaBucket, number> = {
        hour: 3_600_000,
        day: 86_400_000,
        week: 7 * 86_400_000,
        month: 30.44 * 86_400_000,
        quarter: 91.31 * 86_400_000,
        year: 365.25 * 86_400_000,
    };
    return rangeMs / len[bucket];
}

/**
 * getHistory step for a delta fetch. Hour buckets are fetched hourly; larger buckets are also
 * fetched hourly and re-bucketed locally, because adapters align their own buckets to UTC —
 * a server-side day bucket would cut the local day at the wrong hour. Only long windows drop to a
 * daily step so the row count stays sane.
 *
 * A whole day is where it stops. A step coarser than that used to be taken for multi-year windows,
 * but it cannot carry a resetting counter at all: several reset cycles then fall into one step, and
 * the `minmax` rows a step comes back as expose exactly one climb of them — a two-day step showed a
 * `total` window at a fraction of the real yield (issue #562). The rows a daily step costs are paid
 * for out of the row budget instead, see `deltaFetchCount`.
 */
export function deltaFetchStep(bucket: DeltaBucket, rangeMs: number): number {
    if (bucket === 'hour') return 3_600_000;
    if (rangeMs <= 125 * 86_400_000) return 3_600_000;
    return 86_400_000;
}

/**
 * Step a `deltaSource: 'power'` series is read in — fine enough that the area under the averaged
 * steps matches the area under the readings, coarse enough to stay near 15 000 rows: one minute up
 * to ten days, five minutes for a month and a half, about half an hour for a year.
 */
export function powerFetchStep(rangeMs: number): number {
    return Math.max(60_000, Math.ceil(rangeMs / 15_000 / 60_000) * 60_000);
}

/** Run-up a power series is read with before its first bucket: the held value at the edge. */
export const POWER_RUNUP_MS = 6 * 3_600_000;

/** Starts of the calendar buckets from `first` up to (not including) `end`. */
export function bucketStartsBetween(first: number, end: number, bucket: DeltaBucket): number[] {
    const out: number[] = [];
    for (let b = bucketStart(first, bucket); b < end; b = nextBucketStart(b, bucket)) out.push(b);
    return out;
}

/**
 * Row budget for a delta fetch — a cap the adapter trims the result to, so it has to cover the
 * whole window: a truncated series silently drops bars off one end.
 *
 * An hourly step returns one row per hour, a daily one up to four (`minmax` hands back start, min,
 * max and end of the step). The floor keeps short windows at the value they always asked for, the
 * ceiling stops a `total` window whose probe reaches back years from asking for a payload nobody
 * can read anyway — at four rows a day it still covers well over a decade.
 */
export function deltaFetchCount(step: number, rangeMs: number): number {
    const rows = step >= 86_400_000 ? Math.ceil(rangeMs / 86_400_000) * 4 : Math.ceil(rangeMs / step);
    return Math.min(20_000, Math.max(3000, rows + 100));
}

/**
 * Left edge a rolling window opens at (issue #598).
 *
 * A `delta` series plots one bar per calendar bucket, stamped at the bucket's START. A 7-day window
 * that opens at 14:30 therefore still renders a bar for the whole first day, sitting half a day to
 * the left of the window, while every other series honestly begins at `now − range`. A rolling
 * chart lets ECharts derive the axis from the data, so the axis stretched out to that bar and the
 * lines appeared to start in the middle of the first day.
 *
 * So the window opens where the bars do: on a bucket edge of the delta series that share it. All
 * series then start at the same instant, and the leading bar covers a period that is actually
 * charted. Only the START moves — the nominal `rangeMs` still picks step and bucket, so the
 * resolution doesn't drift with the time of day.
 *
 * Which edge: the one that leaves as many bars as the range names, the running bucket included —
 * 7 days = 7 daily bars, 1 year = 12 monthly ones (issue #1142). Snapping `now − range` back gave
 * one more, since a rolling window touches both a partial first and a partial last bucket. A range
 * of about one bucket (24 h in daily bars) keeps the earlier edge, so the running bar has one to
 * stand next to; so does a window with a lead, whose axis is framed from `now − range` on.
 *
 * Series on an absolute window are already pinned to calendar edges, and a `total` series sizes
 * itself from a per-datapoint probe — neither shares this window, so neither gets a say in it.
 *
 * With several buckets in play the COARSEST one sets the edge, rather than whichever happens to
 * start earliest. Hour, day, month and year nest, so the coarse edge is an edge of every finer
 * bucket too and all of them land on it exactly. The one unit that doesn't nest is the week — a
 * month can begin mid-week — so a week bucket charted next to a month or year one can still hang
 * up to six days off the left edge. Taking the earliest edge instead would make that worse, not
 * better: the monthly bars would then hang out by most of a month.
 */
export function rollingWindowStart(series: EChartSeriesConfig[], rangeMs: number, end: number): number {
    const order = DELTA_BUCKET_ORDER;
    const coarsest = series
        .filter(
            (s) =>
                !!s.datapointId &&
                s.source !== 'json' &&
                s.aggregate === 'delta' &&
                !(typeof s.historyStart === 'number' && typeof s.historyEnd === 'number') &&
                (s.historyRange ?? '24h') !== 'total' &&
                windowMs(s) === rangeMs,
        )
        .reduce((acc, s) => Math.max(acc, order.indexOf(resolveDeltaBucket(s.deltaBucket, rangeMs))), -1);

    const start = end - rangeMs;
    if (coarsest < 0) return start;
    const bucket = order[coarsest];
    // The tolerance absorbs the uneven buckets: 365 days are 52 weeks and 12 months.
    const bars = Math.ceil(approxBucketCount(bucket, rangeMs) - 0.15);
    if (bars < 2 || series.some((s) => (s.historyLead ?? 0) > 0)) return bucketStart(start, bucket);
    const back = bars - 1;
    const opened =
        bucket === 'quarter'
            ? shiftTime(bucketStart(end, bucket), -back * 3, 'month')
            : shiftTime(bucketStart(end, bucket), -back, bucket);
    return bucketStart(opened, bucket);
}

/**
 * Timestamp the history adapter's oldest record for `id` sits at, for a `total` window (issue #536).
 *
 * A coarse monthly-step probe stays at a couple of hundred rows even across decades, and the first
 * bucket that carries an actual value marks the recording start to within a month — precise enough
 * to size the real fetch, which then picks its own step from that span. Adapters that pad empty
 * buckets with nulls are handled by skipping non-numeric rows. Returns null when the adapter reports
 * nothing at all, or when the probe fails; the caller then falls back to the floor.
 */
async function probeHistoryStart(id: string, instance: string, end: number): Promise<number | null> {
    try {
        const entries = await getHistoryDirect(id, {
            instance,
            start: end - TOTAL_FLOOR_MS,
            end,
            step: 30 * 86_400_000,
            aggregate: 'min',
            count: 1000,
        });
        const first = entries.find((e) => chartNumber(e.val) !== null);
        return first ? first.ts : null;
    } catch {
        return null;
    }
}

/** How far ahead the newest-point probe looks — more than any forecast runs. */
const NEWEST_PROBE_AHEAD_MS = 2 * 366 * 86_400_000;

/**
 * Timestamp of the newest record AFTER now — the end of a forecast written with its own
 * timestamps (`echartNavFuture: data`). null when nothing lies in the future. Asked with
 * `returnNewestEntries`, but the newest of the rows is taken either way: an adapter that ignores
 * the flag still returns the window's rows, and a forecast fits well into the count.
 */
async function probeHistoryNewest(id: string, instance: string, now: number): Promise<number | null> {
    try {
        const entries = await getHistoryDirect(id, {
            instance,
            start: now,
            end: now + NEWEST_PROBE_AHEAD_MS,
            aggregate: 'none',
            count: 5000,
            returnNewestEntries: true,
            removeBorderValues: true,
        });
        const newest = entries.reduce((m, e) => (chartNumber(e.val) !== null && e.ts > m ? e.ts : m), -Infinity);
        return Number.isFinite(newest) && newest > now ? newest : null;
    } catch {
        return null;
    }
}

/**
 * Newest future record over all history series (see `probeHistoryNewest`), re-read every 15 min
 * so a forecast the script extends moves the limit along. `undefined` while the first answer is
 * pending or when `enabled` is off; null when no series reaches past now.
 */
export function useHistoryNewest(
    series: EChartSeriesConfig[],
    enabled: boolean,
    connected: boolean,
): number | null | undefined {
    const [newest, setNewest] = useState<number | null | undefined>(undefined);
    const targets = enabled ? series.filter((s) => !!s.datapointId && !!s.historyInstance && s.source !== 'json') : [];
    // A weather series reaches as far as the forecast does.
    const weather = enabled ? series.filter((s) => s.source === 'weather') : [];
    const key = JSON.stringify([
        targets.map((s) => [s.datapointId, s.historyInstance]),
        weather.map((s) => [s.weatherField, s.weatherLatitude, s.weatherLongitude]),
    ]);
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (!enabled || !connected) return;
        const id = globalThis.setInterval(() => setTick((t) => t + 1), 900_000);
        return () => clearInterval(id);
    }, [enabled, connected]);
    useEffect(() => {
        if (!enabled || !connected || targets.length + weather.length === 0) {
            setNewest(undefined);
            return;
        }
        let alive = true;
        const now = Date.now();
        const weatherNewestOf = (s: EChartSeriesConfig): Promise<number | null> =>
            (typeof s.weatherLatitude === 'number' && typeof s.weatherLongitude === 'number'
                ? Promise.resolve({ lat: s.weatherLatitude, lon: s.weatherLongitude })
                : systemLocation()
            )
                .then((p) => (p ? loadWeather(p.lat, p.lon, 'current') : null))
                .then((w) => (w ? weatherNewest(w, s.weatherField ?? 'temperature') : null))
                .catch(() => null);
        Promise.all([
            ...targets.map((s) => probeHistoryNewest(s.datapointId, s.historyInstance as string, now)),
            ...weather.map(weatherNewestOf),
        ]).then((all) => {
            if (!alive) return;
            const found = all.filter((v): v is number => v !== null);
            setNewest(found.length > 0 ? Math.max(...found) : null);
        });
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, enabled, connected, tick]);
    return newest;
}

export interface DeltaSeries {
    /** One point per bucket: [bucket start, consumption within the bucket]. */
    points: [number, number][];
    /**
     * The trailing bucket's start, plus the value a live reading has to be differenced against to
     * reproduce that bucket's bar — lets a live state update grow the still-open bar without
     * refetching. `lastBase` is not a reading the counter ever had: it is the last reading minus
     * what the bucket has already accumulated, so `live − lastBase` keeps the consumption booked
     * so far. For a plain monotonic meter it works out to the previous bucket's reading.
     */
    lastBucket: number | null;
    lastBase: number | null;
}

/**
 * Does this series come from a counter that RESETS, rather than one that only ever rises?
 *
 * A day counter (a PV inverter's day yield, `sourceanalytix.*.01_currentDay`) falls back to ~0 on
 * every single day; a meter's stray low reading — an adapter restart — happens once. So a fall to
 * below half the reading it fell from counts as a turnover, and the series is a resetting counter
 * when those turnovers show up on at least two days AND on at least a third of the days that carry
 * data. Two thresholds, because either alone misreads a case: a single day of data with one glitch
 * would be a ratio of 1, and a handful of glitches over a long window would pass a plain count.
 *
 * `bucketDeltas` needs the distinction because at a coarse resolution a reset and a glitch look
 * alike within one day — see the drop handling there (issue #562).
 */
export function looksLikeResettingCounter(data: [number, number][]): boolean {
    const days = new Set<number>();
    const turnoverDays = new Set<number>();
    let prev: number | null = null;
    for (const [ts, val] of data) {
        const day = bucketStart(ts, 'day');
        days.add(day);
        if (prev !== null && prev > 0 && val < prev / 2) turnoverDays.add(day);
        prev = val;
    }
    return turnoverDays.size >= 2 && turnoverDays.size * 3 >= days.size;
}

/**
 * Difference a counter series into per-bucket consumption.
 *
 * The series is walked in timestamp order and every rise is booked onto the bucket of the reading
 * that realises it, so a bucket's bar is the sum of the rises inside it plus the rise out of the
 * previous bucket. For a plain monotonic meter that is exactly `max(bucket) − max(previous bucket)`,
 * which is what this used to compute directly. Buckets without any record are skipped, so their
 * consumption folds into the next bucket that has one rather than showing a false zero, and a
 * bucket with no predecessor at all is left with the rises inside it — a counter whose logging
 * just started still renders instead of waiting for its second bucket.
 *
 * Drops are where the two kinds of counter part ways (issue #545):
 *
 * - A counter that RESETS — a PV inverter's day yield, `solaredge.*.lastDayData` — falls back to
 *   ~0 at midnight. The drop books nothing and the climb that follows is real production, so the
 *   day ends up with its full yield. Differencing the daily maxima instead (the old behaviour)
 *   gave a negative number on every day that produced less than its predecessor, which was
 *   clamped to 0 — those bars went missing, and the rest showed only the difference to the day
 *   before rather than the day's own total.
 * - A GLITCH — an adapter restart writing one stray low reading — is followed by a jump straight
 *   back to where the counter was. Booking that jump would invent a bar the size of the entire
 *   meter reading. So a suspicious drop arms a guard, and the next rise that lands back at or
 *   above the pre-drop reading is discarded instead of booked.
 *
 * Which drop is suspicious was decided by WHERE it happens: one across a day boundary is a
 * turnover, one inside a day a glitch. That reads a resetting counter wrong as soon as the rows
 * are coarse (issue #562). A day counter's reset lands a few records INTO the new day, because the
 * reading it still held at midnight comes first — the flushed last sample of the old day, or the
 * `start` row of a daily `minmax` fetch. The turnover was then taken for a glitch, and since the
 * next rise is the whole day's climb in one step, every day that reached the previous day's level
 * was discarded: monthly and yearly bars came out at roughly half. So a series that turns over
 * daily (`looksLikeResettingCounter`) gets ONE unguarded drop per local day — its reset — and
 * every further drop that day is still treated as a glitch.
 *
 * A series that only ever rises never reaches either path and comes out exactly as before.
 *
 * `data` must be sorted by timestamp. `windowStart` drops the leading baseline bucket, which only
 * exists to difference against.
 */
export function bucketDeltas(data: [number, number][], bucket: DeltaBucket, windowStart: number): DeltaSeries {
    const sums = new Map<number, number>();
    const resetting = looksLikeResettingCounter(data);
    let prevVal: number | null = null;
    let prevTs = 0;
    /** Reading an intra-day drop fell from, while the rise back to it is still to come. */
    let glitchHigh: number | null = null;
    /** Local day whose turnover a resetting counter has already been granted. */
    let turnoverDay: number | null = null;
    for (const [ts, val] of data) {
        const b = bucketStart(ts, bucket);
        if (!sums.has(b)) sums.set(b, 0);
        if (prevVal !== null) {
            let inc = val - prevVal;
            if (inc < 0) {
                // Nothing to book either way — a reset consumed nothing, and a glitch is not a
                // reading at all. Suspicious is a drop inside a day, unless it is the daily
                // turnover of a resetting counter (which may sit either side of midnight).
                const day = bucketStart(ts, 'day');
                const turnover = resetting && turnoverDay !== day;
                if (!turnover && bucketStart(prevTs, 'day') === day) glitchHigh ??= prevVal;
                if (resetting) turnoverDay = day;
                inc = 0;
            } else if (inc > 0 && glitchHigh !== null) {
                if (val >= glitchHigh) inc = 0;
                // Either outcome settles the guard: a rise that stayed below the pre-drop reading
                // means the counter really is climbing again from a lower level.
                glitchHigh = null;
            }
            sums.set(b, sums.get(b)! + inc);
        }
        prevVal = val;
        prevTs = ts;
    }
    const buckets = [...sums.keys()].sort((a, b) => a - b);
    const points: [number, number][] = [];
    for (const b of buckets) {
        if (b < windowStart) continue;
        points.push([b, sums.get(b)!]);
    }
    const lastBucket = buckets.length > 0 ? buckets[buckets.length - 1] : null;
    return {
        points,
        lastBucket,
        lastBase: lastBucket !== null && prevVal !== null ? prevVal - sums.get(lastBucket)! : null,
    };
}

/**
 * Total increase a counter booked inside the window — reset- and glitch-aware (issue #561).
 *
 * `delta` is a plain `end − start`, which only holds for a counter that rises forever. A DAY
 * counter (`sourceanalytix.*.01_currentDay`, a PV inverter's day yield) falls back to 0 at
 * midnight, so on a rolling 24 h window `end − start` compares today's part-day against
 * yesterday's finished day and comes out negative — the share each entry then contributes to
 * its bar is meaningless.
 *
 * So instead of differencing the two ends, every rise in the series is booked and summed, which
 * is what `bucketDeltas` already does for the advanced chart's `delta` bars (#545): a midnight
 * drop books nothing and the climb after it is real consumption, while a stray low reading
 * inside a day is told apart from a reset and its jump back discarded. Summing the hourly
 * buckets it returns gives the window's total, i.e. the sum of the daily values whenever the
 * window sits on day boundaries. For a monotonic meter the result is identical to `delta`.
 */
export function counterIncrease(data: [number, number][], windowStart: number): number | null {
    if (data.length === 0) return null;
    // Hour buckets, anchored on the window's own hour so nothing inside it is trimmed away.
    const { points } = bucketDeltas(data, 'hour', bucketStart(windowStart, 'hour'));
    return points.reduce((sum, p) => sum + p[1], 0);
}

/**
 * getHistory step for a `consumption` fetch — `undefined` means raw readings.
 *
 * The rises are summed client-side, so the fetch must not average the midnight reset of a day
 * counter away: a step comes back as `max` (the reading at the step's end), which keeps every
 * drop visible, and once the step is a whole day the extra low row of a `minmax` fetch is what
 * makes the reset visible at all (#545). The steps stay well below the row cap while giving the
 * sum enough resolution — the only increase a step can swallow is the part that falls inside
 * the very step the counter resets in, which for a day counter is the middle of the night.
 * `getStepForMs` cannot be reused: its coarse end would return a single row for a 1 h window,
 * and one reading has no rise to book.
 *
 * A whole day is the coarsest step there is: beyond that one step holds several reset cycles of a
 * day counter and its `minmax` rows expose only one climb of them, which cut long windows down to a
 * fraction of the real increase (issue #562). Long windows pay for the extra rows out of the row
 * budget instead (`deltaFetchCount`).
 */
export function counterFetchStep(rangeMs: number): number | undefined {
    if (rangeMs <= 3 * 3_600_000) return undefined; // raw — every logged reading
    if (rangeMs <= 48 * 3_600_000) return 900_000; // 15 min → ≥ 96 rows for a day
    if (rangeMs <= 45 * 86_400_000) return 3_600_000; // hourly → ≤ 1080 rows
    return 86_400_000;
}

// ── Period value (issue #749) ─────────────────────────────────────────────────
// One number per series over the charted window. It has a history query of its own: the curve is
// fetched as bucket averages, and neither the rises of a counter nor a real extreme survive that —
// a 30-day line at a 6 h step puts the window's start reading half a step off and flattens every
// peak. The counter kinds use exactly the fetch of the "Diagramm (Verteilung)" widget, so both
// widgets show the same number for the same window.

/** getHistory parameters for a period value over a window of `rangeMs`. */
export function periodFetch(
    kind: PeriodValueKind,
    rangeMs: number,
): { step: number | undefined; aggregate: 'none' | 'max' | 'min' | 'minmax' | 'average'; count: number } {
    if (kind === 'consumption' || kind === 'change') {
        const step = counterFetchStep(rangeMs);
        return {
            step,
            aggregate: !step ? 'none' : step >= 86_400_000 ? 'minmax' : 'max',
            count: step ? deltaFetchCount(step, rangeMs) : 3000,
        };
    }
    const step = getStepForMs(rangeMs);
    // A bucket's own max/min keeps the real extreme; an average of averages is still the average —
    // and so is the area under bucket averages.
    return { step, aggregate: step ? (kind === 'integral' ? 'average' : kind) : 'none', count: 1000 };
}

/**
 * Reduce the rows of a `periodFetch` to the period value. `data` must be sorted and converted
 * (for `consumption` into the magnitude space — the caller puts the sign back on). The adapter's
 * border rows outside `[start, end]` are dropped for the reading kinds — a reading from before the
 * window is no extreme of it. The counter kinds keep the leading one: the reading the window
 * opened with is exactly the baseline the first rise is measured from.
 */
export function reducePeriod(
    kind: PeriodValueKind,
    data: [number, number][],
    start: number,
    end: number,
): number | null {
    if (kind === 'consumption' || kind === 'change') {
        // A border row after the window would book a rise that happened later.
        const upToEnd = data.filter((p) => p[0] <= end);
        if (kind === 'consumption') return counterIncrease(upToEnd, start);
        return upToEnd.length > 0 ? upToEnd[upToEnd.length - 1][1] - upToEnd[0][1] : null;
    }
    if (kind === 'integral') return integrate(data, start, Math.min(end, Date.now()));
    const inside = data.filter((p) => p[0] >= start && p[0] <= end);
    const rows = inside.length > 0 ? inside : data;
    if (rows.length === 0) return null;
    const vals = rows.map((p) => p[1]);
    if (kind === 'min') return Math.min(...vals);
    if (kind === 'max') return Math.max(...vals);
    return vals.reduce((a, b) => a + b, 0) / vals.length;
}

/**
 * Period value of a `delta` series, read off its bars: the window's consumption is their sum, and
 * min/max/average are those of a single bar — "the highest daily consumption".
 */
export function periodFromBars(kind: PeriodValueKind, bars: [number, number][]): number | null {
    if (bars.length === 0) return null;
    const vals = bars.map((p) => p[1]);
    if (kind === 'min') return Math.min(...vals);
    if (kind === 'max') return Math.max(...vals);
    const sum = vals.reduce((a, b) => a + b, 0);
    return kind === 'average' ? sum / vals.length : sum;
}

/** Key names commonly used for the y value, best guess first. */
const VALUE_KEY_HINTS = ['value', 'val', 'y', 'v', 'wert', 'amount', 'count'];
/** Key names commonly used for the x label, best guess first. */
const LABEL_KEY_HINTS = ['label', 'ts', 'timestamp', 'time', 'date', 'datum', 'x', 'name', 't', 'key'];

/**
 * Guess which object keys hold the label and the value, so a `{"ts": …, "val": …}` datapoint
 * charts without anyone having to know the field names. Well-known names win; otherwise the
 * first numeric field becomes the value and the first remaining field the label.
 */
export function detectJsonKeys(sample: Record<string, unknown>): { labelKey?: string; valueKey?: string } {
    const keys = Object.keys(sample);
    if (keys.length === 0) return {};
    const numeric = keys.filter((k) => {
        const v = sample[k];
        return (typeof v === 'number' || typeof v === 'string') && v !== '' && Number.isFinite(Number(v));
    });
    // Well-known value names first: they are the strongest signal, and pinning the value down
    // keeps a numeric-looking label (`"ts": "1785362400000"`, `"stunde": "08"`) from being
    // mistaken for it. Only then pick the label, falling back to field order — objects are
    // written label-first by convention.
    let valueKey = VALUE_KEY_HINTS.find((h) => keys.includes(h));
    const labelKey =
        LABEL_KEY_HINTS.find((h) => keys.includes(h) && h !== valueKey) ?? keys.find((k) => k !== valueKey);
    valueKey ??= numeric.find((k) => k !== labelKey) ?? keys.find((k) => k !== labelKey);
    return { labelKey, valueKey };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * The object hiding inside an array wrapper — `[{"yAxis": {…}, "data": […]}]` instead of
 * `{"yAxis": {…}, "data": […]}`, the shape a script writes when it wraps a payload that already
 * was an array (issue #550). Only a single-element array whose object carries a nested array
 * counts, so an array of real data entries is never mistaken for a wrapper.
 */
function wrapperObject(node: unknown): Record<string, unknown> | undefined {
    if (!Array.isArray(node) || node.length !== 1 || !isPlainObject(node[0])) return undefined;
    const only = node[0];
    return Object.values(only).some(Array.isArray) ? only : undefined;
}

/** Follow one path segment, seeing through an array wrapper around the object that holds it. */
function stepInto(node: unknown, key: string): unknown {
    if (Array.isArray(node)) {
        // A numeric segment picks the element (`0.data`); any other one is looked up in the
        // objects the array holds, so a path written for the payload itself keeps resolving
        // when that payload arrives wrapped in an array.
        if (/^\d+$/.test(key)) return node[Number(key)];
        for (const item of node) {
            if (isPlainObject(item) && item[key] !== undefined) return item[key];
        }
        return undefined;
    }
    return isPlainObject(node) ? node[key] : undefined;
}

/** Resolve the array a JSON datapoint's value holds, following the configured path. */
export function resolveJsonArray(raw: unknown, jsonPath?: string): unknown[] | null {
    let parsed: unknown = raw;
    if (typeof raw === 'string') {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return null;
        }
    }
    const path = (jsonPath ?? '').trim();
    if (path) {
        parsed = path.split('.').filter(Boolean).reduce<unknown>(stepInto, parsed);
    }
    if (!Array.isArray(parsed)) return null;
    // A wrapper array is not the data: hand out the array it holds, so the same payload charts
    // with or without the wrapper — and with or without a path pointing past it.
    const wrapped = wrapperObject(parsed);
    if (wrapped) {
        const nested = Object.values(wrapped).filter(Array.isArray) as unknown[][];
        // One nested array is unambiguous; with several the path has to say which one.
        if (nested.length === 1) return nested[0];
    }
    return parsed;
}

/**
 * Every path inside a payload that points at a non-empty array — what the editor offers when the
 * configured path found nothing, so "no JSON array here" comes with the paths that would work
 * instead of leaving the structure to be guessed (issue #550).
 *
 * Wrapper arrays are seen through exactly like `resolveJsonArray` does, so `[{"data": […]}]`
 * suggests `data` and not `0.data`. Walks two object levels — deeper nesting is rare enough
 * that a suggestion list would turn into noise.
 */
export function suggestJsonArrayPaths(raw: unknown, maxPaths = 4): string[] {
    let parsed: unknown = raw;
    if (typeof raw === 'string') {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return [];
        }
    }
    const root = isPlainObject(parsed) ? parsed : wrapperObject(parsed);
    if (!root) return [];
    const found: string[] = [];
    const walk = (obj: Record<string, unknown>, prefix: string, depth: number) => {
        for (const [key, value] of Object.entries(obj)) {
            if (found.length >= maxPaths) return;
            const path = prefix ? `${prefix}.${key}` : key;
            if (Array.isArray(value)) {
                if (value.length > 0) found.push(path);
            } else if (isPlainObject(value) && depth > 0) {
                walk(value, path, depth - 1);
            }
        }
    };
    walk(root, '', 1);
    return found;
}

/**
 * Turn a JSON datapoint's raw value into label/value points.
 *
 * Accepts the value as an already-parsed object/array or as a JSON string (the usual case for
 * ioBroker string datapoints). Field names are optional — when unset they are detected from the
 * first entry. Entries whose value doesn't parse to a finite number are dropped; the array order
 * is kept as-is and becomes the category order on the x axis.
 */
export function parseJsonSeries(raw: unknown, s: JsonFannedSeries): JsonPoint[] {
    if (s.jsonSeriesEntry !== undefined) {
        const entry = resolveJsonSeriesEntries(raw, s.jsonPath).find((e) => e.name === s.jsonSeriesEntry);
        return entry ? parseJsonPoints(entry.data, s) : [];
    }
    const parsed = resolveJsonArray(raw, s.jsonPath);
    return parsed ? parseJsonPoints(parsed, s) : [];
}

/**
 * Label/value points out of a data array: objects (`{"ts": …, "val": …}`, keys configured or
 * detected) or `[x, y]` pairs — the shape ECharts itself takes and the one a script exporting a
 * time series most likely writes (issue #926).
 */
export function parseJsonPoints(parsed: unknown[], s: EChartSeriesConfig): JsonPoint[] {
    const firstObj = parsed.find(isPlainObject);
    const detected = firstObj ? detectJsonKeys(firstObj) : {};
    const labelKey = s.jsonLabelKey || detected.labelKey || 'label';
    const valueKey = s.jsonValueKey || detected.valueKey || 'value';
    const points: JsonPoint[] = [];
    for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const pair = Array.isArray(item);
        if (pair && item.length < 2) continue;
        const rec = item as Record<string, unknown>;
        const value = Number(pair ? item[1] : rec[valueKey]);
        if (!Number.isFinite(value)) continue;
        points.push({ label: String((pair ? item[0] : rec[labelKey]) ?? ''), value: seriesValue(s, value) });
    }
    return points;
}

const LINE_STYLES = ['solid', 'dashed', 'dotted'] as const;
const CHART_TYPES = ['line', 'bar', 'area', 'scatter'] as const;

/** The points array of a series entry: `data`, else the first array it carries. */
function entryData(e: Record<string, unknown>): unknown[] | undefined {
    if (Array.isArray(e.data)) return e.data;
    return Object.values(e).find(Array.isArray) as unknown[] | undefined;
}

/**
 * Whether `v` is one series of a multi-series payload — an object carrying an array of points. A
 * wrapper (`{"series": [...]}`) carries an array too, but one of such objects, not of points.
 */
function isSeriesEntry(v: unknown): v is Record<string, unknown> {
    if (!isPlainObject(v)) return false;
    const data = entryData(v);
    return !!data && !data.some((p) => isPlainObject(p) && entryData(p) !== undefined);
}

/**
 * The series a multi-series JSON payload describes (issue #926), following `jsonPath` and seeing
 * through an object or array wrapper around the list, so `{"series": [...]}` charts with an empty
 * path. Names are made unique — every line is keyed by its name, so a doubled one would steal the
 * other's points.
 */
export function resolveJsonSeriesEntries(raw: unknown, jsonPath?: string): JsonSeriesEntry[] {
    let node: unknown = raw;
    if (typeof raw === 'string') {
        try {
            node = JSON.parse(raw);
        } catch {
            return [];
        }
    }
    for (const seg of (jsonPath ?? '').trim().split('.').filter(Boolean)) node = stepInto(node, seg);
    let list: unknown[] | undefined;
    for (let depth = 0; depth < 3 && !list; depth++) {
        if (Array.isArray(node)) {
            if (node.some(isSeriesEntry)) list = node;
            else if (node.length === 1 && isPlainObject(node[0])) node = node[0];
            else return [];
        } else if (isPlainObject(node)) {
            node = Object.values(node).find((v) => Array.isArray(v) && v.some(isSeriesEntry));
        } else return [];
    }
    if (!list) return [];
    const seen = new Map<string, number>();
    const entries: JsonSeriesEntry[] = [];
    list.forEach((e, idx) => {
        if (!isSeriesEntry(e)) return;
        const base = String(e.name ?? e.label ?? e.title ?? `#${idx + 1}`);
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        const type = e.type ?? e.chartType;
        const axis = Number(e.yAxisIndex);
        entries.push({
            name: n > 1 ? `${base} (${n})` : base,
            data: entryData(e) ?? [],
            color: typeof e.color === 'string' && e.color.trim() ? e.color.trim() : undefined,
            lineStyle: LINE_STYLES.find((l) => l === e.lineStyle),
            yAxisIndex:
                e.yAxisIndex !== undefined && e.yAxisIndex !== null && Number.isFinite(axis) && axis >= 0
                    ? Math.floor(axis)
                    : undefined,
            chartType: CHART_TYPES.find((c) => c === type),
        });
    });
    return entries;
}

/** Key names a payload may use for the two bounds, best guess first. */
const AXIS_MIN_KEYS = ['min', 'yMin', 'ymin', 'minValue', 'axisMin', 'yAxisMin'];
const AXIS_MAX_KEYS = ['max', 'yMax', 'ymax', 'maxValue', 'axisMax', 'yAxisMax'];
/** Object keys commonly wrapping the bounds — checked before any other nested object. */
const AXIS_BLOCK_KEYS = ['yAxis', 'yaxis', 'axis', 'axes', 'scale', 'range', 'limits', 'bounds', 'meta'];

/** First of `keys` that holds a finite number (numeric strings count) — `undefined` if none does. */
function numberAt(obj: Record<string, unknown>, keys: string[]): number | undefined {
    for (const k of keys) {
        const v = obj[k];
        if (typeof v === 'number' && Number.isFinite(v)) return v;
        if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
    }
    return undefined;
}

/**
 * The objects a node offers as a place for the bounds block: itself, or — when the payload
 * arrives wrapped in an array — the object inside that wrapper. Entries of a plain data array
 * are deliberately not offered: a `min` next to a point's value is per-point data, not an axis.
 */
function boundsCandidates(node: unknown): Record<string, unknown>[] {
    if (isPlainObject(node)) return [node];
    const wrapped = wrapperObject(node);
    return wrapped ? [wrapped] : [];
}

function boundsOf(obj: Record<string, unknown>): JsonAxisBounds | undefined {
    const min = numberAt(obj, AXIS_MIN_KEYS);
    const max = numberAt(obj, AXIS_MAX_KEYS);
    return min === undefined && max === undefined ? undefined : { min, max };
}

/**
 * Read the y-axis scale a JSON datapoint asks for — the payload's own `min`/`max` block, so a
 * script that already knows its value range can hand the axis over instead of leaving it to the
 * data (issue #550).
 *
 * The block is looked for next to the data rather than at one fixed place: the object itself
 * first, then a well-known wrapper (`axis`, `yAxis`, `scale`, `range`, ...), then any other nested
 * object carrying min/max — walking from the root down along `jsonPath`, so both
 * `{"min": 0, "max": 100, "data": [...]}` and `{"data": {"axis": {...}, "hours": [...]}}` are
 * found. `jsonAxisPath` pins the block down when a payload holds several candidates.
 *
 * Bounds go through the series' value conversion, exactly like its points: a payload scaled
 * W → kW must not keep a raw-watt axis.
 */
export function parseJsonAxisBounds(raw: unknown, s: EChartSeriesConfig): JsonAxisBounds | undefined {
    let parsed: unknown = raw;
    if (typeof raw === 'string') {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return undefined;
        }
    }
    const roots = boundsCandidates(parsed);
    if (roots.length === 0) return undefined;

    const scaled = (b: JsonAxisBounds): JsonAxisBounds => {
        const min = b.min === undefined ? undefined : seriesValue(s, b.min);
        const max = b.max === undefined ? undefined : seriesValue(s, b.max);
        // Hand the two bounds over in ascending order: a payload may write them the other way
        // round (`{"yMin": 20, "yMax": 0}`, issue #550) and a negative value factor flips them
        // anyway — a min above its max draws a mirrored, unreadable axis.
        return min !== undefined && max !== undefined && min > max ? { min: max, max: min } : { min, max };
    };

    const explicit = (s.jsonAxisPath ?? '').trim();
    if (explicit) {
        const target = explicit.split('.').filter(Boolean).reduce<unknown>(stepInto, parsed);
        for (const cand of boundsCandidates(target)) {
            const found = boundsOf(cand);
            if (found) return scaled(found);
        }
        return undefined;
    }

    // Root first, then every object step of the data path — the block usually sits beside the array.
    const candidates: Record<string, unknown>[] = [...roots];
    let cursor: unknown = parsed;
    for (const seg of (s.jsonPath ?? '').trim().split('.').filter(Boolean)) {
        cursor = stepInto(cursor, seg);
        const next = boundsCandidates(cursor);
        if (next.length === 0) break;
        candidates.push(...next);
    }

    for (const cand of candidates) {
        const direct = boundsOf(cand);
        if (direct) return scaled(direct);
        for (const key of AXIS_BLOCK_KEYS) {
            const block = cand[key];
            if (!isPlainObject(block)) continue;
            const found = boundsOf(block);
            if (found) return scaled(found);
        }
        for (const value of Object.values(cand)) {
            if (!isPlainObject(value)) continue;
            const found = boundsOf(value);
            if (found) return scaled(found);
        }
    }
    return undefined;
}

/**
 * Read a JSON label as a point in time — for datapoints that key their entries by timestamp
 * (`{"ts": "1785362400000", "val": 0}`) rather than by a display label.
 *
 * Accepts epoch milliseconds, epoch seconds (anything below the year-2001 millisecond mark is
 * treated as seconds) and any string `Date.parse` understands, e.g. ISO 8601. Returns null when
 * the label is not a timestamp, so the caller can fall back to the category axis.
 */
export function parseTimeLabel(label: string): number | null {
    const trimmed = label.trim();
    if (!trimmed) return null;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
        const n = Number(trimmed);
        // Below 1e8 (≈ March 1973 in seconds) nothing is a plausible epoch — a bare "2024"
        // is a year label, and silently plotting it in 1970 would be worse than dropping it.
        if (!Number.isFinite(n) || n < 1e8) return null;
        // 1e11 ms = 1973, 1e11 s = year 5138 — no realistic dataset sits on the wrong side.
        return n < 1e11 ? n * 1000 : n;
    }
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
}

export interface SeriesInstanceResolution {
    /** Effective history instance to use — the sole detected adapter, or the picked one. */
    instance?: string;
    /** All detected adapters for this series' datapoint — drives the selection field. */
    adapters: DetectedAdapter[];
}

/**
 * Resolve a history-adapter instance per series at runtime for series that carry no
 * configured instance — used when a popup chart is opened from a value-display widget
 * that has no history instance to inherit (so `enabled` is the popup auto-flag).
 *
 *   • exactly one detected adapter  → auto-selected
 *   • several detected adapters      → first one as default, switchable via the returned picker
 *
 * Series with an explicit `historyInstance` are left untouched (no entry in `resolved`).
 */
export function useAutoHistoryInstances(
    series: EChartSeriesConfig[],
    enabled: boolean,
): {
    resolved: Record<string, SeriesInstanceResolution>;
    setPicked: (seriesId: string, instance: string) => void;
} {
    const [adaptersById, setAdaptersById] = useState<Record<string, DetectedAdapter[]>>({});
    const [pickedById, setPickedById] = useState<Record<string, string>>({});
    const mountedRef = useRef(true);
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    // Series needing detection: enabled, no configured instance, and a resolvable (non-template) DP.
    const detectId = (s: EChartSeriesConfig) =>
        s.source === 'formula' ? (usableInputs(s.formulaInputs)[0]?.datapointId ?? '') : s.datapointId;
    // A shifted series (issue #730) is detected even with auto-detection off: without an instance it
    // has no past to read, and the live value it would fall back to is exactly what it must not show.
    const targets = series.filter(
        (s) => (enabled || !!seriesTimeShift(s)) && !s.historyInstance && detectId(s) && !detectId(s).includes('{{'),
    );
    const depKey = targets.map((s) => `${s.id}:${detectId(s)}`).join(',');

    useEffect(() => {
        if (targets.length === 0) {
            setAdaptersById({});
            return;
        }
        targets.forEach((s) => {
            getObjectDirect(detectId(s))
                .then((obj) => {
                    if (!mountedRef.current) return;
                    const custom = obj?.common?.custom;
                    const adapters = custom
                        ? detectHistoryAdapters(custom as Record<string, { enabled?: boolean }>)
                        : [];
                    setAdaptersById((prev) => ({ ...prev, [s.id]: adapters }));
                })
                .catch(() => {});
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depKey, enabled]);

    const resolved: Record<string, SeriesInstanceResolution> = {};
    for (const s of series) {
        if (s.historyInstance) continue; // explicit config wins — nothing to resolve
        const adapters = adaptersById[s.id] ?? [];
        let instance: string | undefined;
        if (adapters.length === 1) instance = adapters[0].instance;
        else if (adapters.length > 1) instance = pickedById[s.id] ?? adapters[0].instance;
        resolved[s.id] = { instance, adapters };
    }

    const setPicked = (seriesId: string, instance: string) =>
        setPickedById((prev) => ({ ...prev, [seriesId]: instance }));

    return { resolved, setPicked };
}

/**
 * Whether the points of a bucketed fetch are something a single live reading cannot stand next
 * to. `max`/`min` are the extreme of a whole step and `total` its sum; an average over more than
 * an hour (30 days at 6 h, a year at a day) smooths a daily cycle the reading is part of. A raw or
 * finely bucketed series, `minmax` (real readings at real times) and a boolean (0/1 either way)
 * keep taking live points — that is what lets a curve drop to a fresh 0 (issue #510).
 */
export function isBucketOnly(
    aggregate: EChartSeriesConfig['aggregate'],
    step: number | undefined,
    isBool: boolean,
): boolean {
    if (!step) return false;
    if (aggregate === 'max' || aggregate === 'min' || aggregate === 'total') return true;
    const averaged = aggregate === 'average' || (aggregate === undefined && !isBool);
    return averaged && step > 3_600_000;
}

interface FormulaLoad {
    data: [number, number][];
    current: number | null;
    period: number | null;
    /** The curve came back in buckets a single live value is not comparable with. */
    bucketOnly: boolean;
    deltaBucket?: DeltaBucket;
    /** The inputs' current values — the live recompute starts from them. */
    vars: Record<string, number>;
    error?: string;
}

/**
 * Fetch and compute one `formula` series (#930): every input over the window, laid on one
 * timeline with each input holding its last value, the formula on top, then the series'
 * conversion. Up to `FORMULA_RAW_MAX_MS` the inputs come raw and the result is bucketed here
 * (exact for any formula); beyond it they come as bucket averages. `delta` differences each input
 * on its own and applies the formula per bucket.
 */
async function loadFormulaSeries(
    s: EChartSeriesConfig,
    all: EChartSeriesConfig[],
    readState: (id: string) => Promise<ioBrokerState | null>,
): Promise<FormulaLoad> {
    const formula = (s.formula ?? '').trim();
    const inputs = usableInputs(s.formulaInputs);
    const empty: FormulaLoad = { data: [], current: null, period: null, bucketOnly: false, vars: {} };
    if (inputs.length === 0 || formulaProblem(formula, s.formulaInputs)) return empty;

    const states = await Promise.all(inputs.map((i) => readState(i.datapointId)));
    const vars: Record<string, number> = {};
    inputs.forEach((i, k) => {
        const n = chartNumber(states[k]?.val);
        if (n !== null) vars[i.name] = n;
    });
    const liveRaw = Object.keys(vars).length === inputs.length ? evalFormula(formula, vars) : null;
    const live = liveRaw !== null ? seriesValue(s, liveRaw) : null;

    const instanceOf = (i: FormulaInput) => i.historyInstance || s.historyInstance;
    if (inputs.some((i) => !instanceOf(i))) return { ...empty, current: live, vars };

    const now = Date.now();
    const range = s.historyRange ?? '24h';
    const hasAbsWindow = typeof s.historyStart === 'number' && typeof s.historyEnd === 'number';
    const isTotal = !hasAbsWindow && range === 'total';
    const shift = isTotal ? null : seriesTimeShift(s);
    const back = (ts: number) => (shift ? shiftTime(ts, -shift.amount, shift.unit) : ts);
    const fwd = (ts: number) => (shift ? shiftTime(ts, shift.amount, shift.unit) : ts);

    let start: number;
    let end: number;
    let rangeMs: number;
    if (isTotal) {
        const first = await probeHistoryStart(inputs[0].datapointId, instanceOf(inputs[0]) as string, now);
        start = first ?? now - TOTAL_FLOOR_MS;
        end = now;
        rangeMs = now - start;
    } else {
        rangeMs = hasAbsWindow ? (s.historyEnd as number) - (s.historyStart as number) : getRangeMs(s);
        end = hasAbsWindow
            ? s.historyFuture
                ? (s.historyEnd as number)
                : Math.min(s.historyEnd as number, now)
            : now + (s.historyLead ?? 0);
        start = hasAbsWindow ? (s.historyStart as number) : rollingWindowStart(all, rangeMs, end);
    }
    const frozen = !!shift || (hasAbsWindow && (s.historyEnd as number) < now);
    const qStart = back(start);

    const toRows = (entries: HistoryEntry[]): [number, number][] =>
        entries
            .map((e) => ({ ts: e.ts, num: chartNumber(e.val) }))
            .filter((e): e is { ts: number; num: number } => e.num !== null)
            .map((e): [number, number] => [e.ts, e.num])
            .sort((a, b) => a[0] - b[0]);

    try {
        if (s.aggregate === 'delta') {
            const bucket = resolveDeltaBucket(s.deltaBucket, rangeMs);
            const step = deltaFetchStep(bucket, rangeMs);
            const qEnd = shift ? Math.min(nextBucketStart(back(end), bucket), now) : back(end);
            const windowStart = bucketStart(qStart, bucket);
            const power = s.deltaSource === 'power';
            const powerEnd = Math.min(qEnd, now);
            const powerStep = powerFetchStep(rangeMs);
            const powerStarts = power ? bucketStartsBetween(windowStart, powerEnd, bucket) : [];
            const sources = await Promise.all(
                inputs.map(async (i) => {
                    if (power) {
                        // Each input integrated per bucket on its own (W → Wh), then the formula.
                        const from = windowStart - POWER_RUNUP_MS;
                        const entries = await getHistoryDirect(i.datapointId, {
                            instance: instanceOf(i) as string,
                            start: from,
                            end: qEnd,
                            step: powerStep,
                            aggregate: 'average',
                            count: Math.min(20_000, Math.ceil((qEnd - from) / powerStep) + 100),
                            throwOnError: true,
                        });
                        return { name: i.name, data: integrateBuckets(toRows(entries), powerStarts, powerEnd) };
                    }
                    const entries = await getHistoryDirect(i.datapointId, {
                        instance: instanceOf(i) as string,
                        start: prevBucketStart(qStart, bucket),
                        end: qEnd,
                        step,
                        aggregate: step >= 86_400_000 ? 'minmax' : 'max',
                        count: deltaFetchCount(step, rangeMs),
                        throwOnError: true,
                    });
                    return { name: i.name, data: bucketDeltas(toRows(entries), bucket, windowStart).points };
                }),
            );
            const lastShown = bucketStart(end, bucket);
            let bars = combineBuckets(formula, sources).map(([b, v]): [number, number] => [
                shift ? bucketStart(fwd(b), bucket) : b,
                applyValueTransform(v, s.valueFactor) as number,
            ]);
            if (shift) bars = bars.filter((p) => p[0] <= lastShown);
            if (hasAbsWindow) {
                bars = bars.filter((p) => p[0] >= (s.historyStart as number) && p[0] < (s.historyEnd as number));
            }
            return {
                data: bars,
                current: bars.length > 0 ? bars[bars.length - 1][1] : null,
                period: null,
                bucketOnly: true,
                deltaBucket: bucket,
                vars,
            };
        }

        const qEnd = back(end);
        // Buckets stop at now — a forecast reads on.
        const qTo = s.historyFuture ? qEnd : Math.min(qEnd, back(now));
        const raw = s.aggregate === 'none' || rangeMs <= FORMULA_RAW_MAX_MS;
        const step =
            s.aggregate === 'none'
                ? undefined
                : hasAbsWindow || isTotal || range === 'custom'
                  ? getStepForMs(rangeMs)
                  : RANGE_STEP[range];
        const sources = await Promise.all(
            inputs.map(async (i) => ({
                name: i.name,
                data: toRows(
                    await getHistoryDirect(i.datapointId, {
                        instance: instanceOf(i) as string,
                        start: qStart,
                        end: qEnd,
                        ...(raw || !step
                            ? { aggregate: 'none' as const, count: FORMULA_RAW_COUNT }
                            : { step, aggregate: 'average' as const, count: 1000 }),
                        throwOnError: true,
                    }),
                ),
            })),
        );
        const combined = combineFormula(formula, sources, qStart).map(([t, v]): [number, number] => [
            t,
            seriesValue(s, v),
        ]);

        let period: number | null = null;
        const kind = s.periodValue;
        if (kind === 'integral') period = integrate(combined, qStart, qTo);
        else if (kind === 'average') period = timeAverage(combined, qStart, qTo);
        else if (kind) period = reducePeriod(kind, combined, qStart, qEnd);

        const mode: FormulaBucketMode =
            s.aggregate === 'min' || s.aggregate === 'max' || s.aggregate === 'minmax' || s.aggregate === 'total'
                ? s.aggregate
                : 'average';
        const bucketed = raw && !!step;
        let data = (bucketed ? bucketFormula(combined, qStart, qTo, step as number, mode) : combined).map(
            ([t, v]): [number, number] => [fwd(t), v],
        );
        if (hasAbsWindow) {
            data = data.filter((p) => p[0] >= (s.historyStart as number) && p[0] < (s.historyEnd as number));
        }
        const bucketOnly = !!step && isBucketOnly(s.aggregate, step, false);
        if (frozen) {
            return { data, current: data.length > 0 ? data[data.length - 1][1] : null, period, bucketOnly, vars };
        }
        if (!bucketOnly && live !== null && data.length > 0 && data[data.length - 1][1] !== live) {
            data = [...data, [now, live]];
        }
        return {
            data,
            current: live ?? (data.length > 0 ? data[data.length - 1][1] : null),
            period,
            bucketOnly,
            vars,
        };
    } catch (err) {
        return { ...empty, current: live, vars, error: err instanceof Error ? err.message : String(err) };
    }
}

export function useMultiSeriesData(
    series: EChartSeriesConfig[],
    connected: boolean,
    subscribe: (id: string, cb: (state: ioBrokerState) => void) => () => void,
    getState?: (id: string) => Promise<ioBrokerState | null>,
    /** Live readings are collected and applied at most this often, all at once (issue #1015). 0 = at once. */
    liveIntervalMs = 0,
): Map<string, SeriesDataResult> {
    const [resultsMap, setResultsMap] = useState<Map<string, SeriesDataResult>>(new Map());
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const depKey = JSON.stringify(
        series.map((s) => [
            s.id,
            s.datapointId,
            s.historyInstance,
            s.historyRange,
            s.historyRange === 'custom' ? s.historyRangeCustomValue : undefined,
            s.historyRange === 'custom' ? s.historyRangeCustomUnit : undefined,
            s.historyStart,
            s.historyEnd,
            s.historyLead,
            s.historyFuture,
            s.aggregate,
            // The RESOLVED bucket, so an `auto` series refetches when the window change moves it
            // into a different bucket.
            s.aggregate === 'delta' ? resolveDeltaBucket(s.deltaBucket, windowMs(s)) : undefined,
            s.aggregate === 'max' || s.aggregate === 'min' || s.aggregate === 'total' ? s.deltaBucket : undefined,
            s.source,
            s.source === 'formula' ? s.formula : undefined,
            s.source === 'formula' ? s.formulaInputs : undefined,
            s.jsonPath,
            (s as JsonFannedSeries).jsonSeriesEntry,
            s.jsonLabelKey,
            s.jsonValueKey,
            s.jsonAxisPath,
            s.valueFactor,
            s.valueOffset,
            seriesTimeShift(s)?.amount,
            seriesTimeShift(s)?.unit,
            s.periodValue,
            s.source === 'weather' ? [s.weatherField, s.weatherRun, s.weatherLatitude, s.weatherLongitude] : undefined,
        ]),
    );

    // Period value per series (issue #749) — its own state, because every other path rebuilds the
    // series' result object from scratch and would drop it.
    const [periodMap, setPeriodMap] = useState<Map<string, number | null>>(new Map());
    // What a live reading needs to move the period value without a refetch: the value as fetched
    // and the last reading it accounts for (a magnitude for `consumption`), plus the window's first
    // reading for `change`.
    const periodLiveRef = useRef<Map<string, { kind: PeriodValueKind; value: number; last: number; first: number }>>(
        new Map(),
    );

    // Last raw value seen per JSON series — lets the live subscription bail out of a re-render
    // when an adapter re-writes the identical payload (same flicker guard as numeric series).
    const lastRawRef = useRef<Map<string, string>>(new Map());

    // Per delta series: the still-open trailing bucket, the counter reading it differences against,
    // and the calendar unit it was bucketed by — lets a live state update grow the current bar
    // without a refetch. The unit is recorded rather than re-derived, so an `auto` or `total` series
    // (whose bucket depends on the probed window length) can't disagree with the fetch that filled
    // the bar. `base` is a MAGNITUDE, like everything `bucketDeltas` sees — the series' sign is put
    // back on when the growing bar is published (issue #594).
    const deltaBaseRef = useRef<Map<string, { bucket: number; base: number; unit: DeltaBucket }>>(new Map());

    // Series whose last fetch came back in buckets a single reading is not comparable with (see
    // `isBucketOnly`). Appending the reading bent the line to the current value at the right edge —
    // a year of daily minima ending in this afternoon's temperature. Such a series takes no live
    // POINTS; its "current" still follows the live state, which is what the value block shows.
    const bucketOnlyRef = useRef<Set<string>>(new Set());

    // Per formula series the inputs' latest values — what a live reading of one input recomputes
    // the formula with (#930).
    const formulaVarsRef = useRef<Map<string, Record<string, number>>>(new Map());

    // ── Periodic refresh so a long-open browser does not drift away from the database ─────────
    // Without it the history is read exactly once and everything after that is live socket
    // traffic: a missed update, a suspended tab or a reconnect leaves the curve short forever,
    // and the aggregation grid never rolls on. Same cadence as the simple chart widget
    // (hooks/useChartHistory.ts), but silent — a tick must not flash the spinner.
    const [refreshTick, setRefreshTick] = useState(0);
    const silentRef = useRef(false);
    // Generation of the history fetch effect — see `stale()` there.
    const fetchGenRef = useRef(0);
    useEffect(() => {
        if (!connected || series.length === 0) return;
        // A window pinned to a past day is a frozen view — there is nothing new to read.
        const live = series.some(
            (s) => !seriesTimeShift(s) && !(typeof s.historyEnd === 'number' && s.historyEnd < Date.now()),
        );
        if (!live) return;
        const shortest = Math.min(...series.map((s) => windowMs(s)));
        const interval = shortest <= 3_600_000 ? 60_000 : shortest <= 86_400_000 ? 300_000 : 900_000;
        const id = globalThis.setInterval(() => {
            silentRef.current = true;
            setRefreshTick((t) => t + 1);
        }, interval);
        return () => clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depKey, connected]);

    // Fetch history for all series
    useEffect(() => {
        if (!connected || series.length === 0) return;

        // Every run supersedes the previous one: a slower answer for the OLD range (3 months still
        // in flight after the switch to 24 h) must not overwrite the new one (#1013).
        const gen = ++fetchGenRef.current;
        const stale = () => !mountedRef.current || gen !== fetchGenRef.current;

        // Mark all as loading (skipped for a periodic refresh: the curve is already on screen)
        const silent = silentRef.current;
        silentRef.current = false;
        if (!silent) {
            setResultsMap((prev) => {
                const next = new Map(prev);
                for (const s of series) {
                    const existing = next.get(s.id);
                    next.set(s.id, { data: existing?.data ?? [], current: existing?.current ?? null, loading: true });
                }
                return next;
            });
        }

        // Series that no longer take a period value (or take it from their bars) lose the old one.
        setPeriodMap((prev) => {
            const keep = new Set(
                series.filter((s) => s.periodValue && s.aggregate !== 'delta' && s.source !== 'json').map((s) => s.id),
            );
            if ([...prev.keys()].every((k) => keep.has(k))) return prev;
            return new Map([...prev].filter(([k]) => keep.has(k)));
        });
        for (const id of [...periodLiveRef.current.keys()]) {
            if (!series.some((s) => s.id === id && s.periodValue && s.aggregate !== 'delta')) {
                periodLiveRef.current.delete(id);
            }
        }

        series.forEach((s) => {
            if (s.source === 'formula') {
                const readState = (id: string): Promise<ioBrokerState | null> => {
                    const cached = getStateFromCache(id);
                    if (!getState || isStateFresh(id)) return Promise.resolve(cached);
                    return getState(id).catch(() => cached);
                };
                loadFormulaSeries(s, series, readState).then((r) => {
                    if (stale()) return;
                    if (r.bucketOnly) bucketOnlyRef.current.add(s.id);
                    else bucketOnlyRef.current.delete(s.id);
                    formulaVarsRef.current.set(s.id, r.vars);
                    setResultsMap((prev) => {
                        const next = new Map(prev);
                        next.set(s.id, {
                            data: r.data,
                            current: r.current,
                            loading: false,
                            ...(r.deltaBucket ? { deltaBucket: r.deltaBucket } : {}),
                            ...(r.error ? { error: r.error } : {}),
                        });
                        return next;
                    });
                    if (s.periodValue && s.aggregate !== 'delta') {
                        setPeriodMap((prev) =>
                            prev.get(s.id) === r.period ? prev : new Map(prev).set(s.id, r.period),
                        );
                    }
                });
                return;
            }
            if (s.source === 'weather') {
                // The forecast of the place, fetched by the browser (utils/weatherForecast) — no
                // datapoint, no history. It reaches into the future by nature.
                const abs = typeof s.historyStart === 'number' && typeof s.historyEnd === 'number';
                const nowW = Date.now();
                const rangeMs = abs ? (s.historyEnd as number) - (s.historyStart as number) : getRangeMs(s);
                const end = abs ? (s.historyEnd as number) : nowW + (s.historyLead ?? 0);
                const start = abs ? (s.historyStart as number) : rollingWindowStart(series, rangeMs, end);
                const run = s.weatherRun ?? 'current';
                const place =
                    typeof s.weatherLatitude === 'number' && typeof s.weatherLongitude === 'number'
                        ? Promise.resolve({ lat: s.weatherLatitude, lon: s.weatherLongitude })
                        : systemLocation();
                place
                    .then((p) => {
                        if (!p) throw new Error('no location (ioBroker system settings or the series)');
                        return loadWeather(p.lat, p.lon, run);
                    })
                    .then((w) => {
                        if (stale()) return;
                        const data = weatherPoints(w, s.weatherField ?? 'temperature', run, start, end, nowW).map(
                            ([ts, v]): [number, number] => [ts, seriesValue(s, v)],
                        );
                        const past = data.filter((pt) => pt[0] <= nowW);
                        const current = past.length ? past[past.length - 1][1] : (data[0]?.[1] ?? null);
                        setResultsMap((prev) => new Map(prev).set(s.id, { data, current, loading: false }));
                    })
                    .catch((err: unknown) => {
                        if (stale()) return;
                        setResultsMap((prev) => {
                            const existing = prev.get(s.id);
                            return new Map(prev).set(s.id, {
                                data: existing?.data ?? [],
                                current: existing?.current ?? null,
                                loading: false,
                                error: `Open-Meteo: ${err instanceof Error ? err.message : String(err)}`,
                            });
                        });
                    });
                return;
            }
            if (!s.datapointId) {
                setResultsMap((prev) => {
                    const next = new Map(prev);
                    const existing = next.get(s.id);
                    next.set(s.id, { data: existing?.data ?? [], current: existing?.current ?? null, loading: false });
                    return next;
                });
                return;
            }

            if (s.source === 'json') {
                // JSON series: the datapoint value IS the whole dataset — no history query.
                const applyJson = (state: ioBrokerState | null) => {
                    if (stale()) return;
                    const points = parseJsonSeries(state?.val, s);
                    const bounds = parseJsonAxisBounds(state?.val, s);
                    lastRawRef.current.set(
                        s.id,
                        typeof state?.val === 'string' ? state.val : JSON.stringify(state?.val),
                    );
                    setResultsMap((prev) => {
                        const next = new Map(prev);
                        next.set(s.id, {
                            data: [],
                            points,
                            bounds,
                            current: points.length > 0 ? points[points.length - 1].value : null,
                            loading: false,
                        });
                        return next;
                    });
                };
                const cachedJson = getStateFromCache(s.datapointId);
                if (cachedJson || !getState) applyJson(cachedJson);
                // A cached value nobody kept current is only the first paint.
                if (getState && !isStateFresh(s.datapointId))
                    getState(s.datapointId)
                        .then(applyJson)
                        .catch(() => applyJson(cachedJson));
                return;
            }

            if (!s.historyInstance) {
                // A shifted series shows the past (issue #730) — with no history to read it from,
                // its bar stays empty rather than passing the live value off as last month's.
                if (seriesTimeShift(s)) {
                    setResultsMap((prev) => new Map(prev).set(s.id, { data: [], current: null, loading: false }));
                    return;
                }
                // No history adapter configured — seed current value from live state so
                // comparison-mode bars (and timeseries first point) render immediately.
                const cached = getStateFromCache(s.datapointId);
                const seedFromState = (state: ioBrokerState | null) => {
                    if (stale()) return;
                    const num = chartNumber(state?.val);
                    const val = num !== null ? seriesValue(s, num) : null;
                    setResultsMap((prev) => {
                        const next = new Map(prev);
                        const existing = next.get(s.id);
                        next.set(s.id, { data: existing?.data ?? [], current: val, loading: false });
                        return next;
                    });
                };
                if (cached || !getState) seedFromState(cached);
                if (getState && !isStateFresh(s.datapointId)) {
                    getState(s.datapointId)
                        .then(seedFromState)
                        .catch(() => seedFromState(cached));
                }
                return;
            }

            const range = s.historyRange ?? '24h';
            // Captured before the closures below: TS drops the narrowing the guard above established
            // for the property itself once it is read inside a callback.
            const instance = s.historyInstance;
            const hasAbsWindow = typeof s.historyStart === 'number' && typeof s.historyEnd === 'number';
            const now = Date.now();
            // `total` = everything the adapter holds. Its length is unknown up front, so the window
            // is probed first and the fetch below is sized from the result.
            const isTotal = !hasAbsWindow && range === 'total';
            // A comparison series reads an earlier window and is moved forward onto this one
            // (issue #730). "Since recording started" has no earlier counterpart.
            const shift = isTotal ? null : seriesTimeShift(s);
            const back = (ts: number) => (shift ? shiftTime(ts, -shift.amount, shift.unit) : ts);
            const fwd = (ts: number) => (shift ? shiftTime(ts, shift.amount, shift.unit) : ts);

            /**
             * Fetch and publish one series over a known window. `rangeMs` is the NOMINAL span the
             * step and delta bucket are chosen from — for a pinned day window that is the full day
             * even once `end` has been clamped to now, so the resolution doesn't drift through the day.
             */
            /**
             * The series' period value over the QUERIED window (shifted back for a comparison
             * series) — a query of its own, see `periodFetch`. Converted like the curve; a
             * `consumption` sums rises in the magnitude space and takes the sign afterwards, the
             * same as a delta bar (issue #594).
             */
            const fetchPeriod = (kind: PeriodValueKind, qStart: number, qEnd: number, rangeMs: number) => {
                const { step, aggregate, count } = periodFetch(kind, rangeMs);
                const magnitude = kind === 'consumption';
                getHistoryDirect(s.datapointId, { instance, start: qStart, end: qEnd, step, aggregate, count })
                    .then((entries: HistoryEntry[]) => {
                        if (stale()) return;
                        const data = entries
                            .map((e) => ({ ts: e.ts, num: chartNumber(e.val) }))
                            .filter((e): e is { ts: number; num: number } => e.num !== null)
                            .map((e): [number, number] => [
                                e.ts,
                                magnitude ? deltaMagnitude(s, e.num) : seriesValue(s, e.num),
                            ])
                            .sort((a, b) => a[0] - b[0]);
                        const reduced = reducePeriod(kind, data, qStart, qEnd);
                        const value = reduced !== null && magnitude ? reduced * deltaTransform(s).sign : reduced;
                        if (value !== null && data.length > 0) {
                            periodLiveRef.current.set(s.id, {
                                kind,
                                value,
                                last: data[data.length - 1][1],
                                first: data[0][1],
                            });
                        } else {
                            periodLiveRef.current.delete(s.id);
                        }
                        setPeriodMap((prev) => (prev.get(s.id) === value ? prev : new Map(prev).set(s.id, value)));
                    })
                    .catch(() => {
                        // Keep what is on screen — the next refresh tries again.
                    });
            };

            const fetchWindow = (start: number, end: number, rangeMs: number, isBool: boolean, capStep?: number) => {
                // `none` = raw points: skip bucketing so the adapter returns the actual logged
                // values instead of per-bucket averages.
                const wantRaw = s.aggregate === 'none';
                const isDelta = s.aggregate === 'delta';
                // A power value integrated per bucket instead of a counter differenced per bucket.
                const isPower = isDelta && s.deltaSource === 'power';
                const bucket = resolveDeltaBucket(s.deltaBucket, rangeMs);
                // Calendar buckets: fetched finer, then one max/min/sum per calendar bucket. A sum
                // reads raw rows first — summed exactly, with no step edge moving a total logged at
                // 23:59 into the next month — and only a datapoint too dense for that comes back
                // pre-summed per step (`capStep`).
                const calKind =
                    (s.aggregate === 'max' || s.aggregate === 'min' || s.aggregate === 'total') && s.deltaBucket
                        ? s.aggregate
                        : null;
                const calBucket = calKind ? bucket : null;
                const calSum = calKind === 'total';
                const step = calBucket
                    ? calSum
                        ? capStep
                        : calendarExtremeStep(calBucket)
                    : isPower
                      ? powerFetchStep(rangeMs)
                      : isDelta
                        ? deltaFetchStep(bucket, rangeMs)
                        : wantRaw
                          ? undefined
                          : (capStep ??
                            (hasAbsWindow || isTotal || range === 'custom'
                                ? getStepForMs(rangeMs)
                                : RANGE_STEP[range]));
                // Delta needs one bucket of run-up before the window: the first visible bar is the
                // difference against the reading the counter had when the window opened. A `total`
                // window has nothing before it — bucketDeltas then differences the first bucket
                // against its own lowest reading, which is what "since recording started" means.
                // Everything up to the bucketing runs in the QUERIED (shifted) time; the timestamps
                // move forward onto the displayed window right after. A shifted delta series reads
                // its trailing bucket to the end — last year's October in full, not up to today's
                // date — capped at now for a shift shorter than one bucket.
                const qStart = back(start);
                const qEnd = shift && isDelta ? Math.min(nextBucketStart(back(end), bucket), Date.now()) : back(end);
                const deltaWindowStart = isDelta ? bucketStart(qStart, bucket) : qStart;
                // A power curve needs no previous bucket to difference against, only the value it
                // held when the first bucket opened.
                // A sum reads its first bucket whole, so the first bar is no partial month.
                const fetchStart = isPower
                    ? deltaWindowStart - POWER_RUNUP_MS
                    : isDelta
                      ? prevBucketStart(qStart, bucket)
                      : calSum
                        ? bucketStart(qStart, bucket)
                        : qStart;

                // Delta bars and calendar sums carry their period value in the bars.
                if (s.periodValue && !isDelta && !calSum) fetchPeriod(s.periodValue, qStart, qEnd, rangeMs);

                getHistoryDirect(s.datapointId, {
                    instance,
                    start: fetchStart,
                    end: qEnd,
                    step,
                    // `delta` never reaches the adapter — it is differenced client-side. An hourly
                    // step comes back as `max`, a counter's reading at the step's end, with any
                    // sub-hour glitch already swallowed by the aggregation. Once the step is a whole
                    // day it can contain an entire reset cycle of a day counter, and only the extra
                    // low row of a `minmax` fetch makes that reset visible to `bucketDeltas` (#545).
                    // Spelled out rather than reusing `isDelta`, so the else branch keeps the
                    // narrowing that drops `delta` from the adapter's aggregate union.
                    aggregate:
                        s.aggregate === 'delta'
                            ? s.deltaSource === 'power'
                                ? 'average'
                                : (step ?? 0) >= 86_400_000
                                  ? 'minmax'
                                  : 'max'
                            : step
                              ? // A bucket average of a switch is a duty cycle (0.25, 0.6 …), which
                                // no 0/1 axis can label — a boolean takes the bucket's `max`
                                // instead: "was it on at all" (issue #718).
                                (s.aggregate ?? (isBool ? 'max' : 'average'))
                              : 'none',
                    count: isPower
                        ? Math.min(20_000, Math.ceil((qEnd - fetchStart) / (step as number)) + 100)
                        : isDelta
                          ? deltaFetchCount(step as number, rangeMs)
                          : calBucket
                            ? step
                                ? Math.ceil((qEnd - fetchStart) / step) + 48
                                : CALENDAR_SUM_RAW_COUNT
                            : RAW_FETCH_COUNT,
                    throwOnError: true,
                })
                    .then((entries: HistoryEntry[]) => {
                        if (stale()) return;
                        // A short window fetched raw that filled the row cap is missing part of
                        // itself — fetched again in fine steps. An explicit `none` stays raw.
                        if (calSum && calBucket && !step) {
                            if (entries.length >= CALENDAR_SUM_RAW_COUNT) {
                                fetchWindow(start, end, rangeMs, isBool, calendarExtremeStep(calBucket));
                                return;
                            }
                        } else if (!step && !wantRaw && entries.length >= RAW_FETCH_COUNT) {
                            fetchWindow(start, end, rangeMs, isBool, rawCapStep(rangeMs, s.aggregate));
                            return;
                        }
                        // Calendar buckets take no live points: the open bucket grows with the refetch.
                        if (calBucket || isBucketOnly(s.aggregate, step, isBool)) bucketOnlyRef.current.add(s.id);
                        else bucketOnlyRef.current.delete(s.id);
                        let data: [number, number][] = entries
                            // Raw rows of a boolean come back as true/false and plot as 1/0 (#718).
                            .map((e) => ({ ts: e.ts, num: chartNumber(e.val) }))
                            .filter((e): e is { ts: number; num: number } => e.num !== null)
                            // Converted here, at the single point every downstream path flows through:
                            // the plotted points, the delta bucketing and the "current" value all
                            // derive from `data` (issue #540). A delta series is differenced on the
                            // magnitude — its sign goes onto the finished bars (issue #594).
                            .map((e): [number, number] => [
                                // Delta buckets are cut in the queried time, so their calendar edges
                                // stay intact; plain points move onto the displayed window here.
                                isDelta ? e.ts : fwd(e.ts),
                                isDelta ? deltaMagnitude(s, e.num) : seriesValue(s, e.num),
                            ])
                            .sort((a, b) => a[0] - b[0]);

                        if (calBucket) {
                            let ext = calendarExtremes(data, calBucket, calKind as 'max' | 'min' | 'total');
                            if (hasAbsWindow)
                                ext = ext.filter(
                                    (p) => p[0] >= (s.historyStart as number) && p[0] < (s.historyEnd as number),
                                );
                            else ext = ext.filter((p) => p[0] >= start);
                            setResultsMap((prev) =>
                                new Map(prev).set(s.id, {
                                    data: ext,
                                    current: ext.length > 0 ? ext[ext.length - 1][1] : null,
                                    loading: false,
                                }),
                            );
                            return;
                        }

                        if (isDelta) {
                            const { sign } = deltaTransform(s);
                            // Power: the area per bucket, up to now — the open bucket grows with
                            // the periodic refetch, not with live readings (no counter base).
                            const powerEnd = Math.min(qEnd, Date.now());
                            const res = isPower
                                ? {
                                      points: integrateBuckets(
                                          data,
                                          bucketStartsBetween(deltaWindowStart, powerEnd, bucket),
                                          powerEnd,
                                      ),
                                      lastBucket: null,
                                      lastBase: null,
                                  }
                                : bucketDeltas(data, bucket, deltaWindowStart);
                            const { lastBase } = res;
                            // A shifted bucket start is snapped back onto the bucket grid: a week a
                            // year back does not start on a Monday a year later. The reading at the
                            // very end of the read-to-the-end bucket opens the NEXT one — a bar past
                            // the displayed window, dropped here.
                            const lastShown = bucketStart(end, bucket);
                            const points: [number, number][] = shift
                                ? res.points
                                      .map(([b, v]): [number, number] => [bucketStart(fwd(b), bucket), v])
                                      .filter(([b]) => b <= lastShown)
                                : res.points;
                            // A comparison series never grows a live bar.
                            const lastBucket = shift ? null : res.lastBucket;
                            // Same edge trim as below, but applied to the finished bars: the run-up
                            // bucket has already served its purpose as the difference baseline.
                            const bars = (
                                hasAbsWindow
                                    ? points.filter(
                                          (p) => p[0] >= (s.historyStart as number) && p[0] < (s.historyEnd as number),
                                      )
                                    : points
                            ).map(([ts, v]): [number, number] => [ts, v * sign]);
                            if (lastBucket !== null && lastBase !== null) {
                                deltaBaseRef.current.set(s.id, {
                                    bucket: lastBucket,
                                    base: lastBase,
                                    unit: bucket,
                                });
                            } else {
                                deltaBaseRef.current.delete(s.id);
                            }
                            setResultsMap((prev) => {
                                const next = new Map(prev);
                                // "Current" is the latest bucket's consumption, not the counter reading.
                                next.set(s.id, {
                                    data: bars,
                                    current: bars.length > 0 ? bars[bars.length - 1][1] : null,
                                    loading: false,
                                    deltaBucket: bucket,
                                });
                                return next;
                            });
                            return;
                        }

                        // An aggregated answer carries one row per bucket, stamped in the middle of
                        // it — plus a BORDER row the adapter puts on the window start, holding the
                        // last reading before the window. That reading is folded into the first
                        // bucket as well, so the border row is a duplicate: on a line an extra
                        // vertex at the left edge, on bars a second bar half a step in front of the
                        // first one, carrying a value from outside the window (issue #685). Kept
                        // when it is all there is — a datapoint that was not written inside the
                        // window still has to show what it holds, not an empty chart.
                        if (step && data.length > 1 && data[0][0] <= start) {
                            data = data.filter((p) => p[0] > start);
                        }

                        // The same middle-of-the-bucket stamp at the RIGHT edge: the last bucket is
                        // only partly elapsed, so its row carries a timestamp up to half a step in
                        // the FUTURE. Every live update that follows lands in front of it, and the
                        // line runs backwards from the tail to the newest value — a permanent kink
                        // at the end of the curve, because nothing re-sorts the array afterwards.
                        // The live value appended below carries the window to `now` instead.
                        if (step && data.length > 1 && data[data.length - 1][0] > end) {
                            data = data.filter((p) => p[0] <= end);
                        }

                        // The adapter's border row AFTER the queried end is a reading from after the
                        // shifted "now" — moved forward it lands past the window and would pass as
                        // the comparison bar's value (issue #730).
                        if (shift) data = data.filter((p) => p[0] <= end);

                        if (hasAbsWindow) {
                            // History adapters append border values at the window edges (last value
                            // before start, first value after end). For a pinned calendar-day window
                            // they leak the neighbour days in — e.g. the midnight reset of a daily
                            // rain counter lands exactly on the end border and hides the day total.
                            const winStart = s.historyStart as number;
                            const winEnd = s.historyEnd as number;
                            data = data.filter((p) => p[0] >= winStart && p[0] < winEnd);
                        }

                        // A pinned PAST day is a frozen view: its "current" is that day's last value,
                        // never the live state. So is a comparison series — the live state belongs
                        // to the present, not to last year.
                        if (shift || (hasAbsWindow && (s.historyEnd as number) < Date.now())) {
                            const current = data.length > 0 ? data[data.length - 1][1] : null;
                            setResultsMap((prev) => {
                                const next = new Map(prev);
                                next.set(s.id, { data, current, loading: false });
                                return next;
                            });
                            return;
                        }

                        // Rolling / live window: the displayed "current" must be the datapoint's real
                        // present value. History adapters append a boundary point at `now` that holds
                        // the LAST logged value, so a datapoint that dropped (e.g. power → 0) without a
                        // fresh log would otherwise keep showing its stale value (issue #510). Read the
                        // live state; when it differs from the held tail, extend the line to it so the
                        // curve drops to reality instead of running flat.
                        const finish = (state: ioBrokerState | null) => {
                            if (stale()) return;
                            const liveNum = chartNumber(state?.val);
                            const liveVal = liveNum !== null ? seriesValue(s, liveNum) : null;
                            let outData = data;
                            // Points after now are a forecast: the live value appended behind them
                            // would close the curve with a jump back to the present.
                            const tNow = Date.now();
                            const past = s.historyFuture ? data.filter((p) => p[0] <= tNow) : data;
                            const appendLive = !bucketOnlyRef.current.has(s.id) && past.length === data.length;
                            if (
                                appendLive &&
                                liveVal !== null &&
                                data.length > 0 &&
                                data[data.length - 1][1] !== liveVal
                            ) {
                                outData = [...data, [Date.now(), liveVal]];
                            }
                            const current = liveVal ?? (past.length > 0 ? past[past.length - 1][1] : null);
                            setResultsMap((prev) => {
                                const next = new Map(prev);
                                next.set(s.id, { data: outData, current, loading: false });
                                return next;
                            });
                        };
                        const cached = getStateFromCache(s.datapointId);
                        if (!getState || isStateFresh(s.datapointId)) finish(cached);
                        else
                            getState(s.datapointId)
                                .then(finish)
                                .catch(() => finish(cached));
                    })
                    .catch((err: unknown) => {
                        if (stale()) return;
                        setResultsMap((prev) => {
                            const next = new Map(prev);
                            const existing = next.get(s.id);
                            next.set(s.id, {
                                data: existing?.data ?? [],
                                current: existing?.current ?? null,
                                loading: false,
                                error: `${instance}: ${err instanceof Error ? err.message : String(err)}`,
                            });
                            return next;
                        });
                    });
            };

            // Only an unset aggregation depends on the type — the object is cached after the first read.
            const isBoolP = s.aggregate ? Promise.resolve(false) : datapointIsBoolean(s.datapointId);

            if (isTotal) {
                // Probe first, then fetch the discovered window. A probe that finds nothing falls
                // back to the floor, which simply yields an empty chart — same as any other window
                // without records.
                Promise.all([probeHistoryStart(s.datapointId, instance, now), isBoolP]).then(([first, isBool]) => {
                    if (stale()) return;
                    const start = first ?? now - TOTAL_FLOOR_MS;
                    fetchWindow(start, now, now - start, isBool);
                });
                return;
            }

            const rangeMs = hasAbsWindow ? (s.historyEnd as number) - (s.historyStart as number) : getRangeMs(s);
            // A forecast window reads on into the future; everything else stops at now.
            const end = hasAbsWindow
                ? s.historyFuture
                    ? (s.historyEnd as number)
                    : Math.min(s.historyEnd as number, now)
                : now + (s.historyLead ?? 0);
            // Rolling windows open on the shared bucket edge, so the delta bars and the plain
            // series start at the same instant (issue #598).
            const windowStart = hasAbsWindow ? (s.historyStart as number) : rollingWindowStart(series, rangeMs, end);
            isBoolP.then((isBool) => {
                if (stale()) return;
                fetchWindow(windowStart, end, rangeMs, isBool);
            });
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depKey, connected, refreshTick]);

    // Subscribe to live updates for all series
    useEffect(() => {
        if (!connected || series.length === 0) return;
        /**
         * With an interval set, readings are held back and handed on together — the latest one per
         * subscription — at most once per interval, so a chart over datapoints that report every
         * second redraws in one go instead of on every reading (issue #1015). The first reading after
         * a quiet spell goes through on the next tick.
         */
        const pending = new Map<(state: ioBrokerState) => void, ioBrokerState>();
        let timer: ReturnType<typeof setTimeout> | null = null;
        let lastFlush = 0;
        const flush = () => {
            timer = null;
            lastFlush = Date.now();
            const batch = [...pending];
            pending.clear();
            for (const [cb, state] of batch) cb(state);
        };
        const sub: typeof subscribe =
            liveIntervalMs > 0
                ? (id, cb) =>
                      subscribe(id, (state) => {
                          pending.set(cb, state);
                          if (timer === null)
                              timer = setTimeout(flush, Math.max(0, lastFlush + liveIntervalMs - Date.now()));
                      })
                : subscribe;
        /**
         * Move the period value along with a live reading (issue #749): a counter books the rise,
         * `change` is measured against the window's first reading, min/max widen. An average needs
         * the whole window and waits for the periodic refetch. A drop books nothing — a reset, or a
         * glitch the next refetch sorts out.
         */
        const livePeriod = (s: EChartSeriesConfig, raw: number, val: number) => {
            const info = periodLiveRef.current.get(s.id);
            if (!info) return;
            let next: number;
            let last = val;
            if (info.kind === 'consumption') {
                last = deltaMagnitude(s, raw);
                next = last > info.last ? info.value + (last - info.last) * deltaTransform(s).sign : info.value;
            } else if (info.kind === 'change') {
                next = val - info.first;
            } else if (info.kind === 'min') {
                next = Math.min(info.value, val);
            } else if (info.kind === 'max') {
                next = Math.max(info.value, val);
            } else {
                return;
            }
            periodLiveRef.current.set(s.id, { ...info, value: next, last });
            if (next === info.value) return;
            setPeriodMap((prev) => new Map(prev).set(s.id, next));
        };
        // A formula series recomputes on every reading of any input (#930); delta bars wait for the
        // periodic refetch, a frozen view takes nothing.
        const formulaUnsubs = series
            .filter(
                (s) =>
                    s.source === 'formula' &&
                    s.aggregate !== 'delta' &&
                    !seriesTimeShift(s) &&
                    !(typeof s.historyEnd === 'number' && s.historyEnd < Date.now()),
            )
            .flatMap((s) => {
                const formula = (s.formula ?? '').trim();
                if (formulaProblem(formula, s.formulaInputs)) return [];
                const inputs = usableInputs(s.formulaInputs);
                return inputs.map((input) =>
                    sub(input.datapointId, (state: ioBrokerState) => {
                        const num = chartNumber(state.val);
                        if (num === null) return;
                        const vars = { ...(formulaVarsRef.current.get(s.id) ?? {}), [input.name]: num };
                        formulaVarsRef.current.set(s.id, vars);
                        if (inputs.some((i) => !(i.name in vars))) return;
                        const raw = evalFormula(formula, vars);
                        if (raw === null) return;
                        const val = seriesValue(s, raw);
                        setResultsMap((prev) => {
                            const existing = prev.get(s.id);
                            if (!existing || existing.loading || existing.current === val) return prev;
                            const next = new Map(prev);
                            // Without history there is no curve, and buckets take no single reading.
                            if (bucketOnlyRef.current.has(s.id) || existing.data.length === 0) {
                                next.set(s.id, { ...existing, current: val });
                                return next;
                            }
                            const cutoff =
                                typeof s.historyStart === 'number'
                                    ? s.historyStart
                                    : rollingWindowStart(series, getRangeMs(s), Date.now() + (s.historyLead ?? 0));
                            const kept = existing.data.filter((p) => p[0] >= cutoff && p[0] < state.ts);
                            next.set(s.id, { ...existing, data: [...kept, [state.ts, val]], current: val });
                            return next;
                        });
                    }),
                );
            });
        const unsubs = series
            .filter((s) => s.source !== 'formula')
            // Series pinned to a past absolute window are a frozen view — no live appends.
            .filter(
                (s) =>
                    !!s.datapointId &&
                    (s.source === 'json' ||
                        // A comparison series shows the past — the live value is not part of it.
                        (!seriesTimeShift(s) && !(typeof s.historyEnd === 'number' && s.historyEnd < Date.now()))),
            )
            .map((s) => {
                if (s.source === 'json') {
                    // JSON datapoints are rewritten as a whole — re-parse the payload instead of
                    // appending a point, and skip the update when the raw value is unchanged.
                    return sub(s.datapointId, (state: ioBrokerState) => {
                        const rawStr = typeof state.val === 'string' ? state.val : JSON.stringify(state.val);
                        if (lastRawRef.current.get(s.id) === rawStr) return;
                        lastRawRef.current.set(s.id, rawStr);
                        const points = parseJsonSeries(state.val, s);
                        const bounds = parseJsonAxisBounds(state.val, s);
                        setResultsMap((prev) => {
                            const next = new Map(prev);
                            next.set(s.id, {
                                data: [],
                                points,
                                bounds,
                                current: points.length > 0 ? points[points.length - 1].value : null,
                                loading: false,
                            });
                            return next;
                        });
                    });
                }
                if (s.aggregate === 'delta') {
                    // A delta series' points are per-bucket differences — appending the raw counter
                    // reading would spike the chart. Only the still-open trailing bar can grow, and
                    // only while the update still falls into its bucket; once the counter rolls into
                    // the next bucket the base is stale and the next refetch takes over.
                    return sub(s.datapointId, (state: ioBrokerState) => {
                        const num = chartNumber(state.val);
                        if (num === null) return;
                        // The unit comes from the fetch that filled the bar, not from a second
                        // resolution here — an `auto`/`total` series would otherwise disagree with it
                        // and silently stop growing the trailing bar.
                        const info = deltaBaseRef.current.get(s.id);
                        if (!info || bucketStart(state.ts, info.unit) !== info.bucket) return;
                        // `info.base` came out of already-converted history, so the live reading has
                        // to be converted too before the two are differenced — in the same magnitude
                        // space the bars were differenced in, with the sign put back on afterwards
                        // (issue #594).
                        const { sign } = deltaTransform(s);
                        const diff = Math.max(0, deltaMagnitude(s, num) - info.base) * sign;
                        setResultsMap((prev) => {
                            const existing = prev.get(s.id);
                            if (!existing || existing.loading || existing.data.length === 0) return prev;
                            const last = existing.data[existing.data.length - 1];
                            // Adapters re-write unchanged values on every poll — bail out of the
                            // re-render when the bar wouldn't move.
                            if (last[0] !== info.bucket || last[1] === diff) return prev;
                            const data: [number, number][] = [...existing.data.slice(0, -1), [info.bucket, diff]];
                            const next = new Map(prev);
                            next.set(s.id, { data, current: diff, loading: false, deltaBucket: info.unit });
                            return next;
                        });
                    });
                }
                return sub(s.datapointId, (state: ioBrokerState) => {
                    const num = chartNumber(state.val);
                    if (num === null) return;
                    const val = seriesValue(s, num);
                    livePeriod(s, num, val);
                    // Buckets a reading is not comparable with: only the value block follows it,
                    // the curve waits for the next periodic refetch to bring the grown bucket.
                    if (bucketOnlyRef.current.has(s.id)) {
                        setResultsMap((prev) => {
                            const existing = prev.get(s.id);
                            if (!existing || existing.loading || existing.current === val) return prev;
                            const next = new Map(prev);
                            next.set(s.id, { ...existing, current: val });
                            return next;
                        });
                        return;
                    }
                    setResultsMap((prev) => {
                        const existing = prev.get(s.id);
                        // Adapters often re-write unchanged values on every poll (only the ts
                        // moves). Appending those points rebuilt the chart each time — visible
                        // as a periodic flicker. Returning the previous map bails out of the
                        // re-render entirely.
                        if (existing && !existing.loading && existing.current === val) return prev;
                        const next = new Map(prev);
                        let newData: [number, number][];
                        if (s.historyInstance && existing) {
                            // Same left edge the fetch used, re-derived against the current time so
                            // it rolls on. Taking a plain `now - range` here would trim the leading
                            // bucket back off on the first live update (issue #598).
                            const cutoff =
                                typeof s.historyStart === 'number'
                                    ? s.historyStart
                                    : rollingWindowStart(series, getRangeMs(s), Date.now() + (s.historyLead ?? 0));
                            const trimmed = existing.data.filter((p) => p[0] >= cutoff);
                            const tail = trimmed.length > 0 ? trimmed[trimmed.length - 1][0] : -Infinity;
                            if (s.historyFuture && tail > state.ts) {
                                // Later points are the forecast, not an artefact: the reading goes
                                // in at its place and they stay.
                                newData = [
                                    ...trimmed.filter((p) => p[0] !== state.ts),
                                    [state.ts, val] as [number, number],
                                ].sort((a, b) => a[0] - b[0]);
                            } else if (tail === state.ts) {
                                newData = trimmed;
                            } else if (tail > state.ts) {
                                // A point already stamped LATER than the reading that just arrived
                                // can only be an aggregation artefact (a bucket stamped in the
                                // middle of its still-open interval) or a clock that ran ahead.
                                // Appending behind it would bend the line backwards for the rest of
                                // the session, so the newer reading supersedes that tail.
                                newData = [...trimmed.filter((p) => p[0] < state.ts), [state.ts, val]];
                            } else {
                                newData = [...trimmed, [state.ts, val]];
                            }
                        } else {
                            const prev2 = existing?.data ?? [];
                            const combined: [number, number][] = [...prev2, [state.ts, val]];
                            newData = combined.slice(-120);
                        }
                        next.set(s.id, { data: newData, current: val, loading: false });
                        return next;
                    });
                });
            });
        return () => {
            unsubs.forEach((u) => u());
            formulaUnsubs.forEach((u) => u());
            if (timer !== null) clearTimeout(timer);
            pending.clear();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depKey, connected, subscribe, liveIntervalMs]);

    return useMemo(() => {
        if (periodMap.size === 0) return resultsMap;
        const merged = new Map(resultsMap);
        for (const [id, period] of periodMap) {
            const r = merged.get(id);
            if (r) merged.set(id, { ...r, period });
        }
        return merged;
    }, [resultsMap, periodMap]);
}
