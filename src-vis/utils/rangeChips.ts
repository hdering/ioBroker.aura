/**
 * User-defined time-range chips for the chart widgets (issue #709).
 *
 * A chip is stored as a short token — `"6h"`, `"3M"`, `"1y"`, `"total"`, optionally with its own
 * caption after `=` (`"3M=Quartal"`). The same notation works in the editor, in the MCP schema and
 * later in a datapoint, which is why the option is a plain string list rather than objects.
 *
 * A `+` adds a lead into the future for the rolling window of the advanced chart: `2d+36h` shows
 * 2 days that end 36 h from now — 12 h of history and 36 h of forecast.
 *
 * Tokens that spell one of the built-in presets resolve to that preset, so a chip list that merely
 * reorders the defaults fetches and buckets exactly like before. Everything else becomes a
 * `custom` range with value + unit.
 *
 * A `/` names the bar interval of the counter (`delta`) series while the chip is active (issue
 * #1036): `2y/M` shows two years as monthly bars. Codes: `h` `d` `w` `M` `q` `y` and `auto`.
 */
import type { DeltaBucketSetting, EChartTimeRange } from '../hooks/useMultiSeriesData';
import type { TranslationKey } from '../i18n';
import { deFallback, type Translate } from './deFallback';

/** German default of the captions — the widgets pass their `useT()` instead. */
const rangeDe = deFallback({
    'rangeChips.label.m': '{n} Min',
    'rangeChips.label.h': '{n} Std',
    'rangeChips.label.d.one': '{n} Tag',
    'rangeChips.label.d.other': '{n} Tage',
    'rangeChips.label.w.one': '{n} Woche',
    'rangeChips.label.w.other': '{n} Wochen',
    'rangeChips.label.M.one': '{n} Monat',
    'rangeChips.label.M.other': '{n} Monate',
    'rangeChips.label.y.one': '{n} Jahr',
    'rangeChips.label.y.other': '{n} Jahre',
    'rangeChips.total': 'Gesamt',
});

/** Interval code of a token → bucket. Case matters for `M` (month) vs. a minute, as in the ranges. */
const BUCKET_CODES: Record<string, DeltaBucketSetting> = {
    h: 'hour',
    d: 'day',
    w: 'week',
    M: 'month',
    q: 'quarter',
    Q: 'quarter',
    y: 'year',
    auto: 'auto',
};

/** Code a bucket is written as in a token — the inverse of `BUCKET_CODES`. */
export const BUCKET_CODE: Record<DeltaBucketSetting, string> = {
    hour: 'h',
    day: 'd',
    week: 'w',
    month: 'M',
    quarter: 'q',
    year: 'y',
    auto: 'auto',
};

/** Interval codes offered by the interval chip bar, fine to coarse. */
export const INTERVAL_CODES = ['auto', 'h', 'd', 'w', 'M', 'q', 'y'] as const;

/** One interval code (`M`, `q`, `auto`) → bucket setting, or null. */
export function parseBucketCode(raw: unknown): DeltaBucketSetting | null {
    if (typeof raw !== 'string') return null;
    const s = raw.trim();
    return BUCKET_CODES[s] ?? (s.toLowerCase() === 'auto' ? 'auto' : null);
}

/**
 * The configured interval chips — codes as an array or one string separated by commas, semicolons
 * or line breaks. Invalid codes are dropped, duplicates keep their first position.
 */
export function parseIntervalChips(raw: unknown): DeltaBucketSetting[] {
    const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,;\n]+/) : [];
    const out: DeltaBucketSetting[] = [];
    for (const item of list) {
        const b = parseBucketCode(item);
        if (b && !out.includes(b)) out.push(b);
    }
    return out;
}

/**
 * Units of a custom range: minutes, hours, days, weeks, calendar months, calendar years. Minutes are a
 * lowercase `m`, months an uppercase `M` (#766).
 */
export type RangeUnit = 'm' | 'h' | 'd' | 'w' | 'M' | 'y';

export const RANGE_UNITS: RangeUnit[] = ['m', 'h', 'd', 'w', 'M', 'y'];

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Tokens that ARE the built-in presets — kept as presets so their fetch step stays unchanged. */
const PRESET_TOKENS: Exclude<EChartTimeRange, 'custom'>[] = ['1h', '6h', '24h', '7d', '30d', '1y', 'total'];

export interface RangeChip {
    /** Normalised key without caption, e.g. `3M` or `2d+36h` — what the active chip is matched by. */
    key: string;
    range: EChartTimeRange;
    /** Set for `custom` only. */
    value?: number;
    unit?: RangeUnit;
    /** Lead into the future as a token (`36h`, `0h`), only when the chip names one. */
    lead?: string;
    /** Bar interval of the `delta` series while the chip is active (`2y/M`) — not part of `key`. */
    bucket?: DeltaBucketSetting;
    label: string;
}

/**
 * Span of `value` × `unit` ending at `now`. Months and years count back on the CALENDAR (Sep 24 →
 * Jun 24), not in fixed 30-day steps — otherwise a three-month window would drift against the
 * monthly bucket grid. A day that does not exist in the target month clamps to its last day.
 */
export function unitSpanMs(value: number, unit: RangeUnit, now: number = Date.now()): number {
    const n = Math.max(1, Math.round(value) || 1);
    if (unit === 'm') return n * MINUTE;
    if (unit === 'h') return n * HOUR;
    if (unit === 'd') return n * DAY;
    if (unit === 'w') return n * 7 * DAY;
    const d = new Date(now);
    const day = d.getDate();
    d.setDate(1);
    if (unit === 'M') d.setMonth(d.getMonth() - n);
    else d.setFullYear(d.getFullYear() - n);
    const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, daysInMonth));
    return now - d.getTime();
}

/** Caption of a range; presets keep their established labels. */
export function rangeLabel(value: number, unit: RangeUnit, t: Translate = rangeDe): string {
    const n = value;
    if (unit === 'm' || unit === 'h') return t(`rangeChips.label.${unit}` as TranslationKey, { n });
    return t(`rangeChips.label.${unit}.${value === 1 ? 'one' : 'other'}` as TranslationKey, { n });
}

/** Caption of a built-in preset (`24h` → "24 Std", `total` → "Gesamt"). */
export function presetRangeLabel(range: Exclude<EChartTimeRange, 'custom'>, t: Translate = rangeDe): string {
    if (range === 'total') return t('rangeChips.total');
    const m = /^(\d+)(h|d|y)$/.exec(range);
    return m ? rangeLabel(Number(m[1]), m[2] as RangeUnit, t) : range;
}

/** German captions of the presets — UI code uses presetRangeLabel(range, t) instead. */
export const PRESET_LABELS: Record<Exclude<EChartTimeRange, 'custom'>, string> = {
    '1h': presetRangeLabel('1h'),
    '6h': presetRangeLabel('6h'),
    '24h': presetRangeLabel('24h'),
    '7d': presetRangeLabel('7d'),
    '30d': presetRangeLabel('30d'),
    '1y': presetRangeLabel('1y'),
    total: presetRangeLabel('total'),
};

/**
 * Key of a range selection — the same for a preset and a custom range of equal length and unit,
 * so a configured "custom 24 h" lights up the `24h` chip.
 */
export function rangeKey(range: EChartTimeRange, value?: number, unit?: RangeUnit): string {
    if (range !== 'custom') return range;
    return `${Math.max(1, Math.round(value ?? 24) || 1)}${unit ?? 'h'}`;
}

/** Key of a chip with its lead — `2d+36h`; without a lead just the range key. */
export function chipKeyOf(base: string, lead?: string): string {
    return lead === undefined ? base : `${base}+${lead}`;
}

/** One token → chip, or null when it is not a valid range. */
export function parseRangeToken(raw: unknown, t: Translate = rangeDe): RangeChip | null {
    if (typeof raw !== 'string') return null;
    const eq = raw.indexOf('=');
    const full = (eq >= 0 ? raw.slice(0, eq) : raw).trim();
    const caption = eq >= 0 ? raw.slice(eq + 1).trim() : '';
    // `2y/M`, `2d+36h/h` — the interval comes last and is no part of the chip's key.
    const slash = full.indexOf('/');
    if (slash >= 0) {
        const bucket = parseBucketCode(full.slice(slash + 1));
        if (!bucket) return null;
        const chip = parseRangeToken(full.slice(0, slash) + (eq >= 0 ? `=${caption}` : ''), t);
        return chip && { ...chip, bucket };
    }
    const plus = full.indexOf('+');
    const body = (plus >= 0 ? full.slice(0, plus) : full).trim();
    let lead: string | undefined;
    if (plus >= 0) {
        const l = /^(\d{1,4})\s*(m|h|d|w|M|y)$/.exec(full.slice(plus + 1).trim());
        if (!l) return null;
        lead = `${Number(l[1])}${l[2]}`;
    }
    const chip = parseRangeBody(body, caption, t);
    return chip && lead !== undefined ? { ...chip, key: chipKeyOf(chip.key, lead), lead } : chip;
}

function parseRangeBody(body: string, caption: string, t: Translate): RangeChip | null {
    if (/^(total|gesamt|all)$/i.test(body)) {
        return { key: 'total', range: 'total', label: caption || presetRangeLabel('total', t) };
    }
    // Case matters for the unit: `M` is a month, a lowercase `m` a minute.
    const m = /^(\d{1,3})\s*(m|h|d|w|M|y)$/.exec(body);
    if (!m) return null;
    const value = Number(m[1]);
    if (value < 1) return null;
    const unit = m[2] as RangeUnit;
    const key = `${value}${unit}`;
    const preset = PRESET_TOKENS.find((p) => p === key);
    if (preset) return { key, range: preset, label: caption || presetRangeLabel(preset, t) };
    return { key, range: 'custom', value, unit, label: caption || rangeLabel(value, unit, t) };
}

/**
 * The configured chip list — an array of tokens or one string separated by commas, semicolons or line breaks. Invalid
 * tokens are dropped, duplicates keep their first position. Empty = the widget's built-in chips.
 */
export function parseRangeChips(raw: unknown, t: Translate = rangeDe): RangeChip[] {
    const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,;\n]+/) : [];
    const out: RangeChip[] = [];
    for (const item of list) {
        const chip = parseRangeToken(item, t);
        if (chip && !out.some((c) => c.key === chip.key)) out.push(chip);
    }
    return out;
}
