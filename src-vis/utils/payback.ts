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
 *
 * Prices that changed over the years are entered as earlier prices ("until 31.12.2022:
 * 0.28"): the energy before is valued with the day-weighted average, since a lifetime counter
 * cannot say when a kWh was made. From the day the adapter records (`track`), every new kWh is
 * valued with the price of that moment instead — dynamic tariffs included; see `tracked`.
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

/**
 * How the system feeds in. `tariff`: paid per kWh (default). `none`: feeds in without
 * payment — the export counter is still needed (production minus export is what was used),
 * the tariff is not. `zero`: does not feed in at all — everything produced counts as used.
 */
export type PaybackFeedInMode = 'tariff' | 'none' | 'zero';

/** An earlier price: valid from the previous entry (or the start) up to and including `until`. */
export interface PaybackPricePeriod {
    id: string;
    /** Last day this price applied (YYYY-MM-DD). */
    until?: string;
    /** Electricity price per kWh in that time. */
    price?: number;
    /** Feed-in tariff per kWh in that time; left out: the current one. */
    feedIn?: number;
}

/**
 * What the adapter recorded since it started tracking (`track`): the energy since the start
 * at that moment, and every kWh after it valued with the price of its moment.
 */
export interface PaybackTracked {
    /** When tracking began, ms. */
    since: number;
    /** Self consumption since the system's start, at `since` (kWh). */
    selfKwh0: number;
    /** Export since the system's start, at `since` (kWh). */
    exportKwh0: number;
    /** Self consumption recorded after `since` (kWh). */
    selfKwh: number;
    /** Export recorded after `since` (kWh). */
    exportKwh: number;
    /** Value of `selfKwh`, each kWh at the price of its moment. */
    selfValue: number;
    /** Value of `exportKwh`, each kWh at the tariff of its moment. */
    exportValue: number;
    /** The system's own draw since the start, at `since` (kWh); 0 without a counter. */
    useKwh0?: number;
    /** The system's own draw recorded after `since` (kWh). */
    useKwh?: number;
    /** Cost of `useKwh`, each kWh at the price of its moment. */
    useValue?: number;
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
    /**
     * Counter of what the system itself draws and would not be drawn without it (an inverter's or
     * a battery's standby at night, conversion losses the production counter does not already
     * exclude). Optional; valued at the electricity price and subtracted from the savings.
     */
    systemUseCounter?: PaybackCounter;
    /** Drawn by the system before its counter began, in kWh. */
    systemUseCorrection?: number;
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
    /** How the system feeds in; default `tariff`. */
    feedInMode?: PaybackFeedInMode;
    /** Earlier prices, before the current one (`price` / `priceDp`). */
    pricePeriods?: PaybackPricePeriod[];
    /** CO₂ avoided per kWh produced, in kg (German grid mix about 0.38). Left out: not shown. */
    co2Factor?: number;
    /** The adapter writes the results to `aura.<inst>.payback.<widgetId>.*`. */
    publish?: boolean;
    /** The adapter values every new kWh with the price of its moment (dynamic tariffs). */
    track?: boolean;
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
    | { code: 'never' }
    /** Earlier prices are spread over the time by days (the counters cannot say when a kWh was made). */
    | { code: 'periodsByDays' }
    /** An earlier price without a valid date or price: ignored. */
    | { code: 'periodInvalid' };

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
    /** What the adapter recorded (`track`); left out: everything is valued with the prices entered. */
    tracked?: PaybackTracked | null;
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
    /** The system's own draw since the start (kWh); null without a counter. */
    systemUseKwh: number | null;
    /** What that draw cost at the electricity price; null without a counter. */
    systemUseCost: number | null;
    /** selfValue + exportValue − systemUseCost − runningCosts. */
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
    /** CO₂ avoided in kg (`co2Factor` × production); null without a factor. */
    co2Kg: number | null;
    /** Average electricity price the savings were valued with (earlier prices included). */
    avgPrice: number | null;
    /** The adapter's recording is part of the numbers. */
    tracking: boolean;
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

/** The counters the widget has to read: producers, export, self consumption, the system's own draw. */
export function paybackCounters(o: PaybackOptions): PaybackCounter[] {
    const list = [...(o.producers ?? [])];
    if (o.exportCounter && (o.feedInMode ?? 'tariff') !== 'zero') list.push(o.exportCounter);
    if (o.selfCounter) list.push(o.selfCounter);
    if (o.systemUseCounter) list.push(o.systemUseCounter);
    return list.filter((c) => !!c.datapoint?.trim());
}

function counterLabel(c: PaybackCounter, i: number): string {
    return c.label?.trim() || c.datapoint.split('.').slice(-2).join('.') || `#${i + 1}`;
}

/** The inputs this widget needs: no export counter without feed-in, no tariff without payment. */
export function paybackRequired(o: PaybackOptions): PaybackMissing[] {
    const mode = o.feedInMode ?? 'tariff';
    return PAYBACK_REQUIRED.filter(
        (m) => !(m === 'export' && mode === 'zero') && !(m === 'feedIn' && mode !== 'tariff'),
    );
}

/** Earlier prices with a valid day and price, oldest first; `end` is the first ms after `until`. */
export function validPeriods(o: PaybackOptions): (PaybackPricePeriod & { end: number })[] {
    return (o.pricePeriods ?? [])
        .map((p) => ({ ...p, end: (parseDay(p.until) ?? NaN) + DAY_MS }))
        .filter((p) => Number.isFinite(p.end) && (num(p.price) ?? 0) > 0)
        .sort((a, b) => a.end - b.end);
}

/**
 * Day-weighted average of the price (or tariff) over [from, to): earlier prices where they
 * apply, `current` after the last one. null when a stretch has no price.
 */
export function averagePrice(
    periods: (PaybackPricePeriod & { end: number })[],
    key: 'price' | 'feedIn',
    current: number | null,
    from: number,
    to: number,
): number | null {
    if (to <= from) {
        const p = periods.find((x) => x.end > from);
        return p ? (num(p[key]) ?? current) : current;
    }
    let t = from;
    let sum = 0;
    for (const p of periods) {
        if (p.end <= t) continue;
        const segEnd = Math.min(to, p.end);
        const v = num(p[key]) ?? current;
        if (v === null) return null;
        sum += v * (segEnd - t);
        t = segEnd;
        if (t >= to) break;
    }
    if (t < to) {
        if (current === null) return null;
        sum += current * (to - t);
    }
    return sum / (to - from);
}

/** What is missing, before any counter has been read (the editor's checklist uses this too). */
export function paybackMissing(o: PaybackOptions, priceFromDp?: number | null, feedInFromDp?: number | null) {
    const missing: PaybackMissing[] = [];
    const mode = o.feedInMode ?? 'tariff';
    if (parseDay(o.startDate) === null) missing.push('startDate');
    if (!(o.costs ?? []).some((c) => (num(c.amount) ?? 0) > 0)) missing.push('costs');
    const producers = (o.producers ?? []).filter((c) => c.datapoint?.trim());
    if (!producers.length && !o.selfCounter?.datapoint?.trim()) missing.push('production');
    if (mode !== 'zero' && !o.exportCounter?.datapoint?.trim()) missing.push('export');
    const price = o.priceDp?.trim() ? priceFromDp : num(o.price);
    if (price === null || price === undefined || price <= 0) missing.push('price');
    if (mode === 'tariff') {
        const feedIn = o.feedInDp?.trim() ? feedInFromDp : num(o.feedIn);
        // A feed-in tariff of 0 is a valid answer (no tariff any more); only "nothing entered" is missing.
        if (feedIn === null || feedIn === undefined || feedIn < 0) missing.push('feedIn');
    }
    return missing;
}

export function computePayback(input: PaybackInput): PaybackResult {
    const o = input.options;
    const now = input.now ?? Date.now();
    const warnings: PaybackWarning[] = [];
    const mode = o.feedInMode ?? 'tariff';

    const hasPriceDp = !!o.priceDp?.trim();
    const hasFeedInDp = !!o.feedInDp?.trim();
    const price = hasPriceDp ? (input.priceFromDp ?? null) : num(o.price);
    // Without payment the tariff is 0, whatever is still entered.
    const feedIn = mode !== 'tariff' ? 0 : hasFeedInDp ? (input.feedInFromDp ?? null) : num(o.feedIn);
    const missing = paybackMissing(o, input.priceFromDp, input.feedInFromDp);

    if (price !== null && price > 2) warnings.push({ code: 'priceCent', which: 'price' });
    if (mode === 'tariff' && feedIn !== null && feedIn > 2) warnings.push({ code: 'priceCent', which: 'feedIn' });
    if (mode === 'tariff' && price !== null && feedIn !== null && price > 0 && feedIn > price) {
        warnings.push({ code: 'feedInAbovePrice' });
    }

    const start = parseDay(o.startDate);
    if (start !== null && start > now) warnings.push({ code: 'startFuture' });

    const periods = validPeriods(o);
    if ((o.pricePeriods ?? []).length > periods.length) warnings.push({ code: 'periodInvalid' });

    const counters = paybackCounters(o);
    const unknown = counters.filter((c) => input.unknownUnits?.includes(c.id));
    if (unknown.length) warnings.push({ code: 'unitUnknown', labels: unknown.map(counterLabel) });
    const noValue = counters.filter((c) => num(input.readings[c.id]) === null);
    if (noValue.length) warnings.push({ code: 'noValue', labels: noValue.map(counterLabel) });

    // The investment is known from the cost items alone: shown while counters are still missing.
    const costSum = (o.costs ?? []).reduce((s, c) => s + Math.max(0, num(c.amount) ?? 0), 0);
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
        systemUseKwh: null,
        systemUseCost: null,
        savings: null,
        invested: costSum > 0 ? costSum : null,
        progress: null,
        remaining: null,
        perYear: null,
        returnPct: null,
        paybackDate: null,
        paidBack: false,
        years: null,
        co2Kg: null,
        avgPrice: null,
        tracking: false,
    };
    if (missing.length || noValue.length || start === null || start > now || price === null || feedIn === null) {
        return empty;
    }

    // Energy since the start: reading minus reading at the start, plus what the counters missed.
    const { produced, exported, self, systemUse } = paybackEnergy(o, input.readings);
    const hasSystemUse = hasSystemUseInput(o);

    const selfShare = produced > 0 ? self / produced : null;
    if (self < 0) warnings.push({ code: 'selfNegative' });
    else if (selfShare !== null && selfShare < 0.05) warnings.push({ code: 'selfLow', share: selfShare });

    // Valuation. Without tracking: all energy at the day-weighted price since the start. With it:
    // the energy up to `since` that way, the recorded part as recorded, and what came after the
    // adapter's last record (a few minutes at most) at today's price.
    const tr =
        o.track && input.tracked && input.tracked.since >= start && input.tracked.since <= now ? input.tracked : null;
    const pastEnd = tr ? tr.since : now;
    const feedInNow = feedIn;
    const avgPrice = averagePrice(periods, 'price', price, start, pastEnd) ?? price;
    const avgFeedIn = mode !== 'tariff' ? 0 : (averagePrice(periods, 'feedIn', feedInNow, start, pastEnd) ?? feedInNow);
    if (periods.some((p) => p.end > start)) warnings.push({ code: 'periodsByDays' });

    // A negative self consumption is a counting error, not a cost: it is not booked.
    let selfValue: number;
    let exportValue: number;
    // The system's own draw is a cost: each kWh was bought, or could have been used at home.
    let systemUseCost: number;
    if (tr) {
        const use0 = tr.useKwh0 ?? 0;
        const restUse = systemUse - use0 - (tr.useKwh ?? 0);
        systemUseCost = Math.max(0, Math.max(0, use0) * avgPrice + (tr.useValue ?? 0) + restUse * price);
    } else {
        systemUseCost = Math.max(0, systemUse) * avgPrice;
    }
    if (tr) {
        const restSelf = self - tr.selfKwh0 - tr.selfKwh;
        const restExport = exported - tr.exportKwh0 - tr.exportKwh;
        selfValue = Math.max(0, tr.selfKwh0) * avgPrice + tr.selfValue + restSelf * price;
        exportValue = Math.max(0, tr.exportKwh0) * avgFeedIn + tr.exportValue + restExport * feedInNow;
        selfValue = Math.max(0, selfValue);
        exportValue = Math.max(0, exportValue);
    } else {
        selfValue = Math.max(0, self) * avgPrice;
        exportValue = Math.max(0, exported) * avgFeedIn;
    }
    if (mode !== 'tariff') exportValue = 0;

    const days = Math.max(1, (now - start) / DAY_MS);
    const years = days / YEAR_DAYS;
    const yearly = Math.max(0, num(o.yearlyCosts) ?? 0);
    const runningCosts = yearly * years;
    const savings = selfValue + exportValue - systemUseCost - runningCosts;
    const invested = (o.costs ?? []).reduce((s, c) => s + Math.max(0, num(c.amount) ?? 0), 0);
    const progress = savings / invested;
    const remaining = Math.max(0, invested - savings);

    // The forecast: the energy per day so far, at the price that applies from now on. With
    // tracking (a dynamic tariff swings by the hour) that is the average of what was recorded.
    const futurePrice = tr && tr.selfKwh > 1 ? tr.selfValue / tr.selfKwh : price;
    const futureFeedIn = mode !== 'tariff' ? 0 : tr && tr.exportKwh > 1 ? tr.exportValue / tr.exportKwh : feedInNow;
    const futureUsePrice = tr && (tr.useKwh ?? 0) > 1 ? (tr.useValue ?? 0) / (tr.useKwh ?? 1) : price;
    const perYear =
        ((Math.max(0, self) * futurePrice +
            Math.max(0, exported) * futureFeedIn -
            Math.max(0, systemUse) * futureUsePrice) /
            days) *
            YEAR_DAYS -
        yearly;
    const returnPct = (perYear / invested) * 100;
    if (days < 365) warnings.push({ code: 'uncertain' });

    const paidBack = savings >= invested;
    let paybackDate: number | null = null;
    if (paidBack) {
        // The day the average since the start crossed the investment.
        const pastPerDay = (selfValue + exportValue - systemUseCost) / days - yearly / YEAR_DAYS;
        paybackDate = pastPerDay > 0 ? Math.min(now, start + (invested / pastPerDay) * DAY_MS) : now;
    } else {
        const perDay = perYear / YEAR_DAYS;
        if (perDay > 0) {
            const daysToPayback = days + remaining / perDay;
            if (daysToPayback / YEAR_DAYS <= MAX_YEARS) paybackDate = start + daysToPayback * DAY_MS;
        }
        if (paybackDate === null) warnings.push({ code: 'never' });
    }

    const co2 = num(o.co2Factor);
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
        systemUseKwh: hasSystemUse ? systemUse : null,
        systemUseCost: hasSystemUse ? systemUseCost : null,
        savings,
        invested,
        progress,
        remaining,
        perYear,
        returnPct,
        paybackDate,
        paidBack,
        years,
        co2Kg: co2 !== null && co2 > 0 ? Math.max(0, produced) * co2 : null,
        avgPrice,
        tracking: !!tr,
    };
}

/**
 * Production, export and self consumption since the start in kWh, from counter readings in kWh.
 * The adapter uses this too, to record what each new kWh is worth.
 */
export function paybackEnergy(
    o: PaybackOptions,
    readings: Record<string, number | null>,
): { produced: number; exported: number; self: number; systemUse: number } {
    const since = (c: PaybackCounter) => (num(readings[c.id]) ?? 0) - (num(c.startReading) ?? 0);
    const producers = (o.producers ?? []).filter((c) => c.datapoint?.trim());
    const zero = (o.feedInMode ?? 'tariff') === 'zero';
    const exported = zero
        ? 0
        : (o.exportCounter?.datapoint?.trim() ? since(o.exportCounter) : 0) + (num(o.exportCorrection) ?? 0);
    let produced: number;
    let self: number;
    if (!zero && o.selfCounter?.datapoint?.trim()) {
        self = since(o.selfCounter);
        produced = producers.length
            ? producers.reduce((s, c) => s + since(c), 0) + (num(o.productionCorrection) ?? 0)
            : self + exported;
    } else {
        produced = producers.reduce((s, c) => s + since(c), 0) + (num(o.productionCorrection) ?? 0);
        self = produced - exported;
    }
    const systemUse =
        (o.systemUseCounter?.datapoint?.trim() ? since(o.systemUseCounter) : 0) + (num(o.systemUseCorrection) ?? 0);
    return { produced, exported, self, systemUse };
}

/** A counter or a correction for the system's own draw is set: the widget shows it as a line. */
export function hasSystemUseInput(o: PaybackOptions): boolean {
    return !!o.systemUseCounter?.datapoint?.trim() || (num(o.systemUseCorrection) ?? 0) !== 0;
}

/** Which counters the energy depends on, as text: tracking starts over when this changes. */
export function paybackCounterKey(o: PaybackOptions): string {
    return JSON.stringify([
        o.feedInMode ?? 'tariff',
        o.startDate ?? '',
        num(o.productionCorrection) ?? 0,
        num(o.exportCorrection) ?? 0,
        num(o.systemUseCorrection) ?? 0,
        ...paybackCounters(o).map((c) => [c.datapoint.trim(), c.unit ?? 'auto', num(c.startReading) ?? 0]),
    ]);
}

/** A counter's history in kWh, oldest first: [ms, reading]. */
export type PaybackHistory = Record<string, [number, number][]>;

export interface PaybackSeries {
    /** Savings so far (net of running costs) at each point, from the start up to now. */
    actual: [number, number][];
    /** The forecast from now to the payback day; empty once paid back or when never. */
    forecast: [number, number][];
    invested: number;
    /** The day the savings crossed (or will cross) the investment; null = not foreseeable. */
    breakEven: number | null;
    /** Counters whose shape over time came from a history adapter (the rest: a straight line). */
    fromHistory: string[];
}

/**
 * The savings over time, for the history chart: what the system had saved at each month since
 * the start, and the forecast to the payback day.
 *
 * Its end is exactly the widget's number (`result`): the history only says WHEN the value was
 * earned. Each stretch's energy (from the counters' history, read between the logged points) is
 * valued with the price of that stretch — earlier prices included — and its share of the whole
 * places the curve. A counter without history counts as rising evenly from the start (a straight
 * line), and what the corrections add is spread evenly over the time too.
 */
export function paybackSeries(
    o: PaybackOptions,
    result: PaybackResult,
    readings: Record<string, number | null>,
    history: PaybackHistory,
    now = Date.now(),
): PaybackSeries | null {
    const start = parseDay(o.startDate);
    if (!result.ready || start === null || now <= start || result.invested === null || result.savings === null) {
        return null;
    }
    const span = now - start;
    const counters = paybackCounters(o);
    const fromHistory: string[] = [];

    // Each counter's anchors: its start reading, the logged readings in between, the reading now.
    const anchors = new Map<string, [number, number][]>();
    for (const c of counters) {
        const logged = (history[c.id] ?? [])
            .filter(([ts, v]) => ts > start && ts < now && Number.isFinite(v))
            .sort((a, b) => a[0] - b[0]);
        if (logged.length) fromHistory.push(c.id);
        anchors.set(c.id, [[start, num(c.startReading) ?? 0], ...logged, [now, num(readings[c.id]) ?? 0]]);
    }
    const readingAt = (id: string, t: number): number => {
        const a = anchors.get(id)!;
        let i = 1;
        while (i < a.length - 1 && a[i][0] < t) i++;
        const [t0, v0] = a[i - 1];
        const [t1, v1] = a[i];
        return t1 <= t0 ? v1 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    };

    // Points: every month's first day (every week under half a year), and now.
    const times: number[] = [start];
    const d = new Date(start);
    const weekly = span < 183 * DAY_MS;
    for (;;) {
        if (weekly) d.setDate(d.getDate() + 7);
        else d.setMonth(d.getMonth() + 1, 1);
        if (d.getTime() >= now) break;
        times.push(d.getTime());
    }
    times.push(now);

    const prodCorr = num(o.productionCorrection) ?? 0;
    const expCorr = num(o.exportCorrection) ?? 0;
    const useCorr = num(o.systemUseCorrection) ?? 0;
    const energyAt = (t: number) => {
        const share = (t - start) / span;
        const r: Record<string, number | null> = {};
        for (const c of counters) r[c.id] = readingAt(c.id, t);
        return paybackEnergy(
            {
                ...o,
                productionCorrection: prodCorr * share,
                exportCorrection: expCorr * share,
                systemUseCorrection: useCorr * share,
            },
            r,
        );
    };

    // What each stretch earned at its own prices; a counter that went down books nothing.
    const periods = validPeriods(o);
    const mode = o.feedInMode ?? 'tariff';
    const price = result.price ?? 0;
    const feedIn = mode === 'tariff' ? (result.feedIn ?? 0) : 0;
    const earned: number[] = [0];
    let prev = energyAt(start);
    let total = 0;
    for (let i = 1; i < times.length; i++) {
        const e = energyAt(times[i]);
        const p = averagePrice(periods, 'price', price, times[i - 1], times[i]) ?? price;
        const f = mode === 'tariff' ? (averagePrice(periods, 'feedIn', feedIn, times[i - 1], times[i]) ?? feedIn) : 0;
        total +=
            Math.max(0, e.self - prev.self) * p +
            Math.max(0, e.exported - prev.exported) * f -
            Math.max(0, e.systemUse - prev.systemUse) * p;
        earned.push(total);
        prev = e;
    }

    const gross = (result.selfValue ?? 0) + (result.exportValue ?? 0) - (result.systemUseCost ?? 0);
    const yearly = Math.max(0, num(o.yearlyCosts) ?? 0);
    const actual = times.map((t, i): [number, number] => {
        const share = total > 0 ? earned[i] / total : (t - start) / span;
        return [t, gross * share - (yearly * (t - start)) / (YEAR_DAYS * DAY_MS)];
    });
    // The last point is the widget's number, exactly.
    actual[actual.length - 1] = [now, result.savings];

    const invested = result.invested;
    let breakEven: number | null = null;
    for (let i = 1; i < actual.length; i++) {
        const [t0, v0] = actual[i - 1];
        const [t1, v1] = actual[i];
        if (v0 < invested && v1 >= invested) {
            breakEven = t0 + ((invested - v0) / (v1 - v0)) * (t1 - t0);
            break;
        }
    }
    if (breakEven === null && actual[0][1] >= invested) breakEven = start;

    const forecast: [number, number][] = [];
    if (breakEven === null && result.paybackDate !== null && result.paybackDate > now) {
        breakEven = result.paybackDate;
        forecast.push([now, result.savings], [result.paybackDate, invested]);
    }
    return { actual, forecast, invested, breakEven, fromHistory };
}
