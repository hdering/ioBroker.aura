/**
 * usePeriodConsumption — what a meter counted in a calendar period (today, this week,
 * this month, this year, or the one before), for the value tile (#1089).
 *
 * Same computation as the energy balance and the advanced chart: the counter's history
 * (history/influxdb/sql, auto-detected) over the period's window, its rises summed
 * (`consumption`, so a counter that resets at midnight still adds up). The window
 * follows the clock: at midnight "today" moves on by itself.
 */
import { useEffect, useMemo, useState } from 'react';
import { getObjectDirect, useIoBroker } from './useIoBroker';
import { detectHistoryAdapters } from './useChartHistory';
import { useEnergyBalanceValues, type EnergyEntry } from './useEnergyBalanceValues';

import { periodWindow, RATE_MINUTES, type PeriodValue } from '../utils/periodWindow';

export { PERIOD_VALUES, isPeriodValue, periodWindow, type PeriodValue } from '../utils/periodWindow';

/**
 * The counter `dp` counted in `period`, in the datapoint's own unit (the caller applies its
 * display factor). `rate`: what it counted in the last minutes, per hour (m³ → m³/h,
 * kWh → kW, Wh → W). `period` undefined or no datapoint: nothing is fetched, the result is null.
 */
export function usePeriodConsumption(
    dp: string | undefined,
    period: PeriodValue | undefined,
): { value: number | null; loading: boolean; noHistory: boolean } {
    const { connected, subscribe } = useIoBroker();
    // Without a history adapter nothing can be counted — the energy balance would quietly show
    // the reading instead, which on a tile titled "heute" reads as a wrong number.
    const [noHistory, setNoHistory] = useState(false);
    useEffect(() => {
        setNoHistory(false);
        if (!period || !dp || dp.includes('{{') || !connected) return;
        let alive = true;
        getObjectDirect(dp)
            .then((obj) => {
                const custom = obj?.common?.custom as Record<string, { enabled?: boolean }> | undefined;
                if (alive) setNoHistory(!custom || detectHistoryAdapters(custom).length === 0);
            })
            .catch(() => alive && setNoHistory(false));
        return () => {
            alive = false;
        };
    }, [dp, period, connected]);
    // The window is recomputed once a minute, so "today" turns over at midnight.
    const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
    useEffect(() => {
        if (!period) return;
        const id = globalThis.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 60_000);
        return () => clearInterval(id);
    }, [period]);

    const win = useMemo(
        () => (period ? periodWindow(period, new Date(minute * 60_000)) : null),
        // Only a new window when the period's start changes, not every minute.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [period, period ? periodWindow(period, new Date(minute * 60_000)).start : 0],
    );
    const entries: EnergyEntry[] = useMemo(
        () => (period && dp ? [{ id: 'period', datapointId: dp, aggregate: 'consumption' }] : []),
        [dp, period],
    );
    const results = useEnergyBalanceValues(entries, '24h', connected, subscribe, undefined, undefined, win);
    const r = results.get('period');
    const counted = r?.value ?? null;
    const value = counted === null ? null : period === 'rate' ? (counted * 60) / RATE_MINUTES : counted;
    return { value: noHistory ? null : value, loading: r?.loading ?? false, noHistory };
}
