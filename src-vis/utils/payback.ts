/**
 * Payback of a PV system, a battery, a heat pump (#1093): what it has saved so far, how much of
 * its cost that is, and when it will have paid for itself.
 *
 * Pure logic, no React: the widget reads the counters and prices and hands them in here.
 *
 * The savings come from counters that run for the system's whole life (an inverter's total
 * yield, the grid meter's export): reading now minus reading at the start. No history adapter
 * is needed for that, and a gap in the history (an adapter swapped) does not matter. The
 * forecast is the average benefit per day since the start, carried forward — a counter over
 * whole years already holds summer and winter; under one year the date is marked uncertain.
 *
 * What a counter missed (an inverter replaced, its new counter started at 0) is entered as a
 * correction in kWh. Several cost items (the system, a replacement inverter) add up to what
 * has to be paid back.
 */

/** Unit of a counter. `auto`: taken from the datapoint's `common.unit`. */
export type PaybackUnit = 'auto' | 'Wh' | 'kWh' | 'MWh';

export interface PaybackCounter {
    id: string;
    /** Counter datapoint: a total that only rises (inverter total yield, meter export). */
    datapoint: string;
    /** Short name for hints and the breakdown ("WR1"). */
    label?: string;
    /** Unit of the datapoint; default `auto` (from `common.unit`, kWh when it has none). */
    unit?: PaybackUnit;
    /** Reading at the system's start, in kWh. Default 0 (a counter that began with the system). */
    startReading?: number;
}

export interface PaybackCost {
    id: string;
    /** What it was ("PV-Anlage", "Ersatz-Wechselrichter"). */
    label?: string;
    /** When it was paid (YYYY-MM-DD), for the list only: every item counts towards the total. */
    date?: string;
    /** Amount in the widget's currency. */
    amount: number;
}

export interface PaybackOptions {
    /** Day the system went into operation (YYYY-MM-DD). Savings and the forecast count from here. */
    startDate?: string;
    /** Everything that has to be paid back. At least one item. */
    costs?: PaybackCost[];
    /** Running costs per year (insurance, maintenance, meter fee); subtracted from the savings. */
    yearlyCosts?: number;
    /** Counters of what the system produced; their sum is the production. */
    producers?: PaybackCounter[];
    /** Counter of what went into the grid (the grid meter's export / feed-in). Required. */
    exportCounter?: PaybackCounter;
    /** Counter of what was used at home directly. Optional; replaces production minus export. */
    selfCounter?: PaybackCounter;
    /** Produced before the counters began, in kWh (an old inverter's yield, from its portal). */
    productionCorrection?: number;
    /** Fed in before the export counter began, in kWh. */
    exportCorrection?: number;
    /** Electricity price per kWh (what a kWh from the grid costs, without the base fee). */
    price?: number;
    /** Datapoint holding the price per kWh; takes precedence over `price`. */
    priceDp?: string;
    /** Feed-in tariff per kWh. */
    feedIn?: number;
    /** Datapoint holding the feed-in tariff per kWh; takes precedence over `feedIn`. */
    feedInDp?: string;
    /** Currency symbol. Default €. */
    currency?: string;
}

/** A required input that is not there yet — the widget lists these instead of numbers. */
export type PaybackMissing = 'startDate' | 'costs' | 'production' | 'export' | 'price' | 'feedIn';

export const PAYBACK_REQUIRED: PaybackMissing[] = ['startDate', 'costs', 'production', 'export', 'price', 'feedIn'];

export type PaybackWarning =
    /** Production below export: the production counters miss something (inverter replaced?). */
    | { code: 'selfNegative' }
    /** Under 5 % used at home: probably the same cause, or the wrong counter. */
    | { code: 'selfLow'; share: number }
    /** A price above 2 per kWh is almost certainly entered in cent. */
    | { code: 'priceCent'; which: 'price' | 'feedIn' }
    /** Feed-in tariff above the electricity price: swapped? */
    | { code: 'feedInAbovePrice' }
    /** Counters without a unit: read as kWh. */
    | { code: 'unitUnknown'; labels: string[] }
    /** Counters without a value (datapoint missing or not yet read). */
    | { code: 'noValue'; labels: string[] }
    /** Start date in the future. */
    | { code: 'startFuture' }
    /** Less than a year of data: the date is a rough estimate. */
    | { code: 'uncertain' }
    /** The benefit does not cover the running costs: never paid back. */
    | { code: 'never' };

export interface PaybackInput {
    options: PaybackOptions;
    /** Counter readings in kWh (already converted), by counter id; null = no value. */
    readings: Record<string, number | null>;
    /** Counter ids whose unit could not be determined (read as kWh). */
    unknownUnits?: string[];
    /** Price per kWh from `priceDp` (null = no value); undefined = no datapoint, use `price`. */
    priceFromDp?: number | null;
    /** Feed-in tariff from `feedInDp`, as `priceFromDp`. */
    feedInFromDp?: number | null;
    now?: number;
}

export interface PaybackResult {
    missing: PaybackMissing[];
    warnings: PaybackWarning[];
    /** Everything required is there and every counter has a value: the numbers below are set. */
    ready: boolean;
    price: number | null;
    feedIn: number | null;
    producedKwh: number | null;
    exportedKwh: number | null;
    selfKwh: number | null;
    /** Share of the production used at home, 0..1. */
    selfShare: number | null;
    /** Value of the self-consumed energy (saved purchase). */
    selfValue: number | null;
    /** Earned by feeding in. */
    exportValue: number | null;
    /** Running costs so far. */
    runningCosts: number | null;
    /** selfValue + exportValue − runningCosts. */
    savings: number | null;
    /** Sum of the cost items. */
    invested: number | null;
    /** savings / invested; above 1 once paid back. */
    progress: number | null;
    /** What is still missing to the investment (0 once paid back). */
    remaining: number | null;
    /** Net benefit per year (average since the start, minus running costs). */
    perYear: number | null;
    /** Simple return per year in % (net benefit per year / invested). Not an IRR. */
    returnPct: number | null;
    /** Day the system has paid for itself (past or forecast), ms; null = not foreseeable. */
    paybackDate: number | null;
    paidBack: boolean;
    /** Years since the start. */
    years: number | null;
}

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;
/** Forecasts further out are not shown: "not foreseeable" is the honest answer. */
const MAX_YEARS = 50;

/** kWh per unit of `unit` (`common.unit` or the counter's setting); null = unknown. */
export function kwhFactor(unit: string | undefined | null): number | null {
    const u = (unit ?? '').trim().replace(/\s+/g, '').toLowerCase();
    if (u === 'wh') return 0.001;
    if (u === 'kwh') return 1;
    if (u === 'mwh') return 1000;
    if (u === 'gwh') return 1_000_000;
    return null;
}

/**
 * The factor a counter's raw value is multiplied by to get kWh: its own setting, else the
 * datapoint's unit. `known` false: neither says it, read as kWh (and warned about).
 */
export function counterFactor(
    counter: Pick<PaybackCounter, 'unit'>,
    commonUnit: string | undefined,
): { factor: number; known: boolean } {
    if (counter.unit && counter.unit !== 'auto') return { factor: kwhFactor(counter.unit) ?? 1, known: true };
    const f = kwhFactor(commonUnit);
    return f === null ? { factor: 1, known: false } : { factor: f, known: true };
}

/** `YYYY-MM-DD` → local midnight in ms; null for anything else. */
export function parseDay(day: string | undefined): number | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((day ?? '').trim());
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) || d.getDate() !== Number(m[3]) ? null : d.getTime();
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The counters the widget has to read: producers, export, self consumption (with a datapoint). */
export function paybackCounters(o: PaybackOptions): PaybackCounter[] {
    const list = [...(o.producers ?? [])];
    if (o.exportCounter) list.push(o.exportCounter);
    if (o.selfCounter) list.push(o.selfCounter);
    return list.filter((c) => !!c.datapoint?.trim());
}

function counterLabel(c: PaybackCounter, i: number): string {
    return c.label?.trim() || c.datapoint.split('.').slice(-2).join('.') || `#${i + 1}`;
}

/** What is missing, before any counter has been read (the editor's checklist uses this too). */
export function paybackMissing(o: PaybackOptions, priceFromDp?: number | null, feedInFromDp?: number | null) {
    const missing: PaybackMissing[] = [];
    if (parseDay(o.startDate) === null) missing.push('startDate');
    if (!(o.costs ?? []).some((c) => (num(c.amount) ?? 0) > 0)) missing.push('costs');
    const producers = (o.producers ?? []).filter((c) => c.datapoint?.trim());
    if (!producers.length && !o.selfCounter?.datapoint?.trim()) missing.push('production');
    if (!o.exportCounter?.datapoint?.trim()) missing.push('export');
    const price = o.priceDp?.trim() ? priceFromDp : num(o.price);
    if (price === null || price === undefined || price <= 0) missing.push('price');
    const feedIn = o.feedInDp?.trim() ? feedInFromDp : num(o.feedIn);
    // A feed-in tariff of 0 is a valid answer (no tariff any more); only "nothing entered" is missing.
    if (feedIn === null || feedIn === undefined || feedIn < 0) missing.push('feedIn');
    return missing;
}

export function computePayback(input: PaybackInput): PaybackResult {
    const o = input.options;
    const now = input.now ?? Date.now();
    const warnings: PaybackWarning[] = [];

    const hasPriceDp = !!o.priceDp?.trim();
    const hasFeedInDp = !!o.feedInDp?.trim();
    const price = hasPriceDp ? (input.priceFromDp ?? null) : num(o.price);
    const feedIn = hasFeedInDp ? (input.feedInFromDp ?? null) : num(o.feedIn);
    const missing = paybackMissing(o, input.priceFromDp, input.feedInFromDp);

    if (price !== null && price > 2) warnings.push({ code: 'priceCent', which: 'price' });
    if (feedIn !== null && feedIn > 2) warnings.push({ code: 'priceCent', which: 'feedIn' });
    if (price !== null && feedIn !== null && price > 0 && feedIn > price) warnings.push({ code: 'feedInAbovePrice' });

    const start = parseDay(o.startDate);
    if (start !== null && start > now) warnings.push({ code: 'startFuture' });

    const counters = paybackCounters(o);
    const unknown = counters.filter((c) => input.unknownUnits?.includes(c.id));
    if (unknown.length) warnings.push({ code: 'unitUnknown', labels: unknown.map(counterLabel) });
    const noValue = counters.filter((c) => num(input.readings[c.id]) === null);
    if (noValue.length) warnings.push({ code: 'noValue', labels: noValue.map(counterLabel) });

    const empty: PaybackResult = {
        missing,
        warnings,
        ready: false,
        price,
        feedIn,
        producedKwh: null,
        exportedKwh: null,
        selfKwh: null,
        selfShare: null,
        selfValue: null,
        exportValue: null,
        runningCosts: null,
        savings: null,
        invested: null,
        progress: null,
        remaining: null,
        perYear: null,
        returnPct: null,
        paybackDate: null,
        paidBack: false,
        years: null,
    };
    if (missing.length || noValue.length || start === null || start > now || price === null || feedIn === null) {
        return empty;
    }

    // Energy since the start: reading minus reading at the start, plus what the counters missed.
    const since = (c: PaybackCounter) => (num(input.readings[c.id]) ?? 0) - (num(c.startReading) ?? 0);
    const producers = (o.producers ?? []).filter((c) => c.datapoint?.trim());
    const exported = (o.exportCounter ? since(o.exportCounter) : 0) + (num(o.exportCorrection) ?? 0);
    let produced: number;
    let self: number;
    if (o.selfCounter?.datapoint?.trim()) {
        self = since(o.selfCounter);
        produced = producers.length
            ? producers.reduce((s, c) => s + since(c), 0) + (num(o.productionCorrection) ?? 0)
            : self + exported;
    } else {
        produced = producers.reduce((s, c) => s + since(c), 0) + (num(o.productionCorrection) ?? 0);
        self = produced - exported;
    }

    const selfShare = produced > 0 ? self / produced : null;
    if (self < 0) warnings.push({ code: 'selfNegative' });
    else if (selfShare !== null && selfShare < 0.05) warnings.push({ code: 'selfLow', share: selfShare });

    // A negative self consumption is a counting error, not a cost: it is not booked.
    const selfValue = Math.max(0, self) * price;
    const exportValue = Math.max(0, exported) * feedIn;
    const days = Math.max(1, (now - start) / DAY_MS);
    const years = days / YEAR_DAYS;
    const yearly = Math.max(0, num(o.yearlyCosts) ?? 0);
    const runningCosts = yearly * years;
    const savings = selfValue + exportValue - runningCosts;
    const invested = (o.costs ?? []).reduce((s, c) => s + Math.max(0, num(c.amount) ?? 0), 0);
    const progress = savings / invested;
    const remaining = Math.max(0, invested - savings);
    const perYear = ((selfValue + exportValue) / days) * YEAR_DAYS - yearly;
    const returnPct = (perYear / invested) * 100;
    if (days < 365) warnings.push({ code: 'uncertain' });

    const paidBack = savings >= invested;
    let paybackDate: number | null = null;
    const perDay = perYear / YEAR_DAYS;
    if (perDay > 0) {
        // Paid back: the day the average crossed the investment; else that day ahead.
        const daysToPayback = paidBack ? invested / perDay : days + remaining / perDay;
        if (daysToPayback / YEAR_DAYS <= MAX_YEARS) paybackDate = start + daysToPayback * DAY_MS;
    }
    if (!paidBack && paybackDate === null) warnings.push({ code: 'never' });

    return {
        ...empty,
        ready: true,
        producedKwh: produced,
        exportedKwh: exported,
        selfKwh: self,
        selfShare,
        selfValue,
        exportValue,
        runningCosts,
        savings,
        invested,
        progress,
        remaining,
        perYear,
        returnPct,
        paybackDate: paidBack ? Math.min(paybackDate ?? now, now) : paybackDate,
        paidBack,
        years,
    };
}
