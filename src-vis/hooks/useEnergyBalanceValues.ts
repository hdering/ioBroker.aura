/**
 * useEnergyBalanceValues — resolves ONE aggregated number per energy-balance entry
 * over a shared time window, using a history adapter (history/influxdb/sql).
 *
 * It mirrors the history plumbing of the "Diagramm (erweitert)" widget
 * (`useMultiSeriesData` / `useChartHistory`): per entry it resolves a history
 * instance (explicit or auto-detected from `common.custom`), fetches the range via
 * `getHistoryDirect`, then reduces the returned points to a single value per the
 * entry's `aggregate` mode. The `last` mode short-circuits to the datapoint's current
 * state (the true last value) instead of a history query — a step-aggregated query
 * returns bucket averages, which can be non-zero even when the last logged value is 0.
 * The `consumption` mode sums the counter's booked rises instead of differencing the
 * window's ends, so a day counter that resets at midnight still adds up (see
 * `counterIncrease`). Entries without a history adapter fall back to the live state value.
 * A periodic tick keeps the window from freezing, and live updates refresh the value
 * immediately.
 */
import { useState, useEffect, useRef } from 'react';
import { getHistoryDirect, getObjectDirect, getStateDirect, getStateFromCache, type HistoryEntry } from './useIoBroker';
import { detectHistoryAdapters, TOTAL_FLOOR_MS } from './useChartHistory';
import { counterFetchStep, counterIncrease, deltaFetchCount } from './useMultiSeriesData';
// Moved next to `bucketDeltas` so the advanced chart's period value can share them (issue #749).
export { counterFetchStep, counterIncrease } from './useMultiSeriesData';
import type { EChartTimeRange } from './useMultiSeriesData';
import { unitSpanMs, type RangeUnit } from '../utils/rangeChips';
import type { ioBrokerState } from '../types';
import type { NumberFormat } from '../utils/formatValue';
import { applyValueTransform, transformMagnitude, transformSign } from '../utils/valueTransform';

export type EnergyAggregate = 'last' | 'delta' | 'consumption' | 'sum' | 'average' | 'max' | 'min';

export interface EnergyEntry {
    id: string;
    datapointId: string;
    label?: string; // Name in the legend. Bindings allowed, e.g. `{dp;date(DD.MM.)}` (issue #919).
    icon?: string;
    color?: string;
    unit?: string; // Overrides the widget's `unit` for this entry.
    decimals?: number;
    numberFormat?: NumberFormat;
    historyInstance?: string; // History instance (e.g. "history.0"); empty = auto-detected from the datapoint's custom settings.
    /**
     * How the entry's value is computed over the selected range. Default 'last'.
     * - 'last': current value of the datapoint, no history needed.
     * - 'delta': last minus first logged value in the range — the difference between start and end,
     *   right for a meter that only ever rises (total kWh, gas, water).
     * - 'consumption': sum of every rise in the range; a drop to 0 (day counter reset at midnight,
     *   meter swap) books nothing. Use this for any counter that can reset — 'delta' turns
     *   negative there. Identical to 'delta' for a monotonic meter, so the safe default for meters.
     * - 'sum' / 'average' / 'max' / 'min': over the logged readings in the range (for power or
     *   price datapoints, not meters).
     * Everything but 'last' needs a history adapter on the datapoint and follows the range buttons.
     */
    aggregate?: EnergyAggregate;
    /** Preset picked in the ƒx dialog (e.g. 'wh-kwh'); only remembers the choice, the numbers are valueFactor/valueOffset. */
    valueTransform?: string;
    /** Display conversion: shown value = raw × valueFactor + valueOffset (e.g. 0.001 for Wh → kWh). Datapoint and history stay untouched. With 'delta'/'consumption' the readings are converted first and differenced afterwards, so the offset cancels out. */
    valueFactor?: number;
    /** Added after valueFactor (see there). Cancels out with 'delta'/'consumption'. */
    valueOffset?: number;
    /**
     * Only one direction of a signed power datapoint: 'positive' keeps the part above 0, 'negative'
     * the part below 0 as a positive number, everything else counts 0. Splits one grid or battery
     * reading into import/export or discharge/charge without a script. Applied to each reading
     * (after valueFactor), so 'sum'/'average' over a range work too; meters ('delta'/'consumption')
     * ignore it.
     */
    signPart?: 'positive' | 'negative';
}

/**
 * Converts one reading of an entry for display (see `valueFactor`). Counter modes difference the
 * readings, so they run on the factor's MAGNITUDE and get its sign afterwards — a falling counter
 * would read as a row of resets otherwise (same as the advanced chart's `deltaTransform`).
 */
function entryReading(e: EnergyEntry, raw: number, counter: boolean): number {
    const factor = counter ? transformMagnitude(e.valueFactor) : e.valueFactor;
    const v = applyValueTransform(raw, factor, e.valueOffset) as number;
    if (counter || !e.signPart) return v;
    return e.signPart === 'negative' ? Math.max(0, -v) : Math.max(0, v);
}

/**
 * One entry's number for the window, in display units: the logged readings (sorted, raw) are
 * converted first and then reduced, so 'delta'/'consumption' difference converted readings —
 * the offset cancels out there, the factor's sign is applied to the finished value.
 */
export function aggregateEntry(
    e: EnergyEntry,
    data: [number, number][],
    mode: EnergyAggregate,
    windowStart: number,
): number | null {
    const differences = mode === 'consumption' || mode === 'delta';
    const conv = data.map((d): [number, number] => [d[0], entryReading(e, d[1], differences)]);
    const reduced = mode === 'consumption' ? counterIncrease(conv, windowStart) : reduce(conv, mode);
    return reduced !== null && differences ? reduced * transformSign(e.valueFactor) : reduced;
}

/** A live / current value converted for display; non-numbers come back as null. */
export function liveValue(e: EnergyEntry, val: unknown): number | null {
    return typeof val === 'number' ? entryReading(e, val, false) : null;
}

export interface EnergyValueResult {
    value: number | null;
    loading: boolean;
}

const RANGE_MS: Record<Exclude<EChartTimeRange, 'custom'>, number> = {
    '1h': 3_600_000,
    '6h': 21_600_000,
    '24h': 86_400_000,
    '7d': 604_800_000,
    '30d': 2_592_000_000,
    '1y': 31_536_000_000,
    // Not offered by this widget's preset lists; present so the range type stays shared.
    total: TOTAL_FLOOR_MS,
};

function getRangeMs(range: EChartTimeRange, customVal?: number, customUnit?: RangeUnit): number {
    // Weeks, calendar months and years like the advanced chart (issue #871).
    if (range === 'custom') return unitSpanMs(customVal ?? 24, customUnit ?? 'h');
    return RANGE_MS[range];
}

/** Aggregation interval based on the window in ms (undefined = raw data). */
function getStepForMs(rangeMs: number): number | undefined {
    if (rangeMs <= 3 * 3_600_000) return undefined;
    if (rangeMs <= 12 * 3_600_000) return 300_000;
    if (rangeMs <= 48 * 3_600_000) return 900_000;
    if (rangeMs <= 14 * 86_400_000) return 3_600_000;
    if (rangeMs <= 60 * 86_400_000) return 21_600_000;
    return Math.max(86_400_000, Math.ceil(rangeMs / 900 / 86_400_000) * 86_400_000);
}

/** Reduce a sorted [ts,val][] series to a single number per the aggregate mode. */
function reduce(data: [number, number][], mode: EnergyAggregate): number | null {
    if (data.length === 0) return null;
    const vals = data.map((d) => d[1]);
    switch (mode) {
        case 'delta':
            return vals[vals.length - 1] - vals[0];
        case 'sum':
            return vals.reduce((a, b) => a + b, 0);
        case 'average':
            return vals.reduce((a, b) => a + b, 0) / vals.length;
        case 'max':
            return Math.max(...vals);
        case 'min':
            return Math.min(...vals);
        case 'last':
        default:
            return vals[vals.length - 1];
    }
}

export function useEnergyBalanceValues(
    entries: EnergyEntry[],
    range: EChartTimeRange,
    connected: boolean,
    subscribe: (id: string, cb: (state: ioBrokerState) => void) => () => void,
    customVal?: number,
    customUnit?: RangeUnit,
    /** Absolute window while paging (issue #871); omitted = rolling up to now. */
    window?: { start: number; end: number } | null,
): Map<string, EnergyValueResult> {
    const winStart = window?.start;
    const winEnd = window?.end;
    // A window that ended in the past does not move: no refresh tick, no live 'last' updates.
    const winClosed = winEnd !== undefined && winEnd <= Date.now();
    const [results, setResults] = useState<Map<string, EnergyValueResult>>(new Map());
    // Runtime-resolved history instance per entry (for entries without an explicit one).
    const [resolvedInstances, setResolvedInstances] = useState<Record<string, string | null>>({});
    const [refreshTick, setRefreshTick] = useState(0);
    const mountedRef = useRef(true);
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const depKey = JSON.stringify(
        entries.map((e) => [
            e.id,
            e.datapointId,
            e.historyInstance,
            e.aggregate ?? 'last',
            e.valueFactor,
            e.valueOffset,
            e.signPart,
        ]),
    );
    const rangeMs =
        winStart !== undefined && winEnd !== undefined ? winEnd - winStart : getRangeMs(range, customVal, customUnit);

    // ── Auto-detect a history adapter for entries without an explicit instance ──
    useEffect(() => {
        if (!connected) return;
        entries.forEach((e) => {
            if (!e.datapointId || e.datapointId.includes('{{')) return;
            if (e.historyInstance) return; // explicit config wins
            if (resolvedInstances[e.id] !== undefined) return; // already tried
            getObjectDirect(e.datapointId)
                .then((obj) => {
                    if (!mountedRef.current) return;
                    const custom = obj?.common?.custom;
                    const adapters = custom
                        ? detectHistoryAdapters(custom as Record<string, { enabled?: boolean }>)
                        : [];
                    setResolvedInstances((prev) => ({ ...prev, [e.id]: adapters[0]?.instance ?? null }));
                })
                .catch(() => {
                    if (mountedRef.current) setResolvedInstances((prev) => ({ ...prev, [e.id]: null }));
                });
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depKey, connected]);

    const instanceKey = JSON.stringify(resolvedInstances);

    // ── Periodic refresh so the trailing window keeps moving ────────────────────
    useEffect(() => {
        if (!connected || entries.length === 0 || winClosed) return;
        const interval = rangeMs <= 3_600_000 ? 60_000 : rangeMs <= 86_400_000 ? 300_000 : 900_000;
        const id = globalThis.setInterval(() => setRefreshTick((t) => t + 1), interval);
        return () => clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depKey, connected, rangeMs, winClosed]);

    // ── Fetch + reduce one value per entry ──────────────────────────────────────
    useEffect(() => {
        if (!connected || entries.length === 0) return;

        setResults((prev) => {
            const next = new Map(prev);
            for (const e of entries) {
                const existing = next.get(e.id);
                next.set(e.id, { value: existing?.value ?? null, loading: true });
            }
            return next;
        });

        entries.forEach((e) => {
            if (!e.datapointId || e.datapointId.includes('{{')) {
                setResults((prev) => new Map(prev).set(e.id, { value: null, loading: false }));
                return;
            }
            const mode = e.aggregate ?? 'last';
            const instance = e.historyInstance ?? resolvedInstances[e.id] ?? undefined;

            // 'last' means the datapoint's current value. Read it live rather than from
            // history: a step-aggregated history query returns bucket *averages*, so the
            // last returned point can be a non-zero mean even when the true last logged
            // value is 0 (see #404). The current state is always the real last value.
            if (mode === 'last') {
                getStateDirect(e.datapointId).then((state) => {
                    if (!mountedRef.current) return;
                    const val = liveValue(e, state?.val);
                    setResults((prev) => new Map(prev).set(e.id, { value: val, loading: false }));
                });
                return;
            }

            if (!instance) {
                // No history adapter — a ranged aggregate can't be computed, so fall back to
                // the datapoint's current value (≈ 'last'). Fetch it live via getStateDirect
                // rather than the synchronous cache, which is empty on first mount before any
                // subscription has fired — otherwise pie/donut/bars render empty until the DP
                // next changes. Seed instantly from the cache if present to avoid a flash.
                const cached = getStateFromCache(e.datapointId);
                if (typeof cached?.val === 'number') {
                    const val = liveValue(e, cached.val);
                    setResults((prev) => new Map(prev).set(e.id, { value: val, loading: false }));
                }
                getStateDirect(e.datapointId).then((state) => {
                    if (!mountedRef.current) return;
                    const val = liveValue(e, state?.val);
                    setResults((prev) => new Map(prev).set(e.id, { value: val, loading: false }));
                });
                return;
            }

            // A paged window that reaches into the future is fetched up to now.
            const end = winEnd !== undefined ? Math.min(winEnd, Date.now()) : Date.now();
            const start = winStart ?? end - rangeMs;
            const isCounter = mode === 'consumption';
            const step = isCounter ? counterFetchStep(rangeMs) : getStepForMs(rangeMs);
            getHistoryDirect(e.datapointId, {
                instance,
                start,
                end,
                step,
                // See `counterFetchStep`: a counter's rises are summed client-side, so the fetch
                // must hand back readings the midnight reset is still visible in, not averages.
                aggregate: isCounter
                    ? !step
                        ? 'none'
                        : step >= 86_400_000
                          ? 'minmax'
                          : 'max'
                    : step
                      ? 'average'
                      : 'none',
                count: isCounter ? (step ? deltaFetchCount(step, rangeMs) : 3000) : 1000,
            })
                .then((raw: HistoryEntry[]) => {
                    if (!mountedRef.current) return;
                    const data: [number, number][] = raw
                        .filter(
                            (d): d is { ts: number; val: number; ack?: boolean; q?: number } =>
                                typeof d.val === 'number',
                        )
                        .map((d): [number, number] => [d.ts, d.val as number])
                        .sort((a, b) => a[0] - b[0]);
                    const value = aggregateEntry(e, data, mode, start);
                    setResults((prev) => new Map(prev).set(e.id, { value, loading: false }));
                })
                .catch(() => {
                    if (!mountedRef.current) return;
                    setResults((prev) => {
                        const next = new Map(prev);
                        const existing = next.get(e.id);
                        next.set(e.id, { value: existing?.value ?? null, loading: false });
                        return next;
                    });
                });
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depKey, instanceKey, connected, rangeMs, refreshTick, winStart, winEnd]);

    // ── Live updates: for 'last' reflect the new value instantly; other modes wait for
    //    the next refresh tick (a single point can't re-derive a range aggregate). ──
    useEffect(() => {
        if (!connected || entries.length === 0) return;
        const unsubs = entries
            .filter((e) => !!e.datapointId && !e.datapointId.includes('{{'))
            .map((e) => {
                const mode = e.aggregate ?? 'last';
                const instance = e.historyInstance ?? resolvedInstances[e.id] ?? undefined;
                return subscribe(e.datapointId, (state: ioBrokerState) => {
                    if (typeof state.val !== 'number') return;
                    if (instance && mode !== 'last') return; // ranged aggregate → refresh handles it
                    const val = liveValue(e, state.val);
                    setResults((prev) => new Map(prev).set(e.id, { value: val, loading: false }));
                });
            });
        return () => unsubs.forEach((u) => u());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depKey, instanceKey, connected, subscribe]);

    return results;
}
