/**
 * Periods of the value tile's "Verbrauch aus Zählerstand" (#1089): the current rate ("Jetzt",
 * from the last minutes), today, this week (from Monday), this month, this year and the one
 * before each. Pure, local time.
 */

export const PERIOD_VALUES = [
    'rate',
    'today',
    'yesterday',
    'week',
    'lastWeek',
    'month',
    'lastMonth',
    'year',
    'lastYear',
] as const;
export type PeriodValue = (typeof PERIOD_VALUES)[number];

export function isPeriodValue(v: unknown): v is PeriodValue {
    return typeof v === 'string' && (PERIOD_VALUES as readonly string[]).includes(v);
}

/** Minutes the current rate ("Jetzt") is averaged over: long enough for a pulse meter to move. */
export const RATE_MINUTES = 15;

/**
 * Start and end (ms) of `period` around `now`, in local time; weeks start on Monday.
 * `rate` is the last RATE_MINUTES up to `now`: what the counter counted there, per hour, is "Jetzt".
 */
export function periodWindow(period: PeriodValue, now: Date = new Date()): { start: number; end: number } {
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();
    switch (period) {
        case 'rate':
            return { start: now.getTime() - RATE_MINUTES * 60_000, end: now.getTime() };
        case 'today':
            return { start: new Date(y, m, d).getTime(), end: new Date(y, m, d + 1).getTime() };
        case 'yesterday':
            return { start: new Date(y, m, d - 1).getTime(), end: new Date(y, m, d).getTime() };
        case 'week':
        case 'lastWeek': {
            const monday = d - ((now.getDay() + 6) % 7) - (period === 'lastWeek' ? 7 : 0);
            return { start: new Date(y, m, monday).getTime(), end: new Date(y, m, monday + 7).getTime() };
        }
        case 'month':
            return { start: new Date(y, m, 1).getTime(), end: new Date(y, m + 1, 1).getTime() };
        case 'lastMonth':
            return { start: new Date(y, m - 1, 1).getTime(), end: new Date(y, m, 1).getTime() };
        case 'year':
            return { start: new Date(y, 0, 1).getTime(), end: new Date(y + 1, 0, 1).getTime() };
        case 'lastYear':
            return { start: new Date(y - 1, 0, 1).getTime(), end: new Date(y, 0, 1).getTime() };
    }
}
