/**
 * Switching display of the time switch (#1073): what the target is now, what the
 * scheduler wrote last and what it writes next.
 *
 * lastRun / nextRun are written by the adapter (main.js _timerSetLastRun /
 * _timerRefreshNext) as JSON { ts, eventId, label, value, source } — the value is
 * already the typed value that went (or goes) to the target.
 */

import type { TranslationKey } from '../i18n';
import { parseTimerValue } from './timerValue';
import { deFallback, type Translate } from './deFallback';

/** German default of the texts below — the widgets pass their `useT()` instead. */
const timerDe = deFallback({
    'timer.on': 'Ein',
    'common.off': 'Aus',
    'timer.vacation': 'Urlaub',
    'timer.holiday': 'Feiertag',
    'cal.day.0': 'So',
    'cal.day.1': 'Mo',
    'cal.day.2': 'Di',
    'cal.day.3': 'Mi',
    'cal.day.4': 'Do',
    'cal.day.5': 'Fr',
    'cal.day.6': 'Sa',
    'timerStatus.yesterday': 'gestern {time}',
    'timerStatus.tomorrow': 'morgen {time}',
    'timerStatus.afterException': 'nach Ausnahme',
    'timerStatus.reapplied': 'neu angewendet',
    'timerStatus.rangeEnd': 'Ende Zeitraum',
    'timerStatus.skipped': 'übersprungen – Bedingung nicht erfüllt',
    'timerStatus.conditional': 'nur wenn Bedingung erfüllt',
    'timerStatus.skippedShort': 'übersprungen',
    'timerStatus.waiting': 'wartet auf Bedingung bis {time}',
    'timerStatus.waitingShort': 'wartet',
    'timerStatus.caughtUp': 'nachgeholt',
    'timerStatus.byCondition': 'Bedingung geändert',
    'timerStatus.onCount': '{on}/{total} ein',
    'timerStatus.paused': 'Pausiert',
    'timerStatus.autoOn': 'Automatik an',
    'timerStatus.autoOff': 'Automatik aus',
});

/**
 * `skipped`: timers.<id>.lastSkip — an event left out because its condition did not hold (#1107).
 * `catch-up`: written late, once its condition held within the window; `condition`: a range that
 * follows its condition switched because the condition changed.
 */
export type TimerRunSource =
    | 'event'
    | 'range-end'
    | 'exception'
    | 'restore'
    | 'reapply'
    | 'skipped'
    | 'catch-up'
    | 'condition';

const RUN_SOURCES: readonly TimerRunSource[] = [
    'event',
    'range-end',
    'exception',
    'restore',
    'reapply',
    'skipped',
    'catch-up',
    'condition',
];

export interface TimerRun {
    ts: number;
    eventId: string | null;
    label: string | null;
    value: boolean | number | string | null;
    source: TimerRunSource;
    /** nextRun of an event with conditions: whether it switches is only decided then (#1107). */
    conditional?: boolean;
    /** lastSkip of an event still waiting for its condition (catch-up / follow, #1107): until when. */
    waitUntil?: number;
}

/** Parse the JSON of timers.<id>.lastRun / .nextRun; null for '' or anything malformed. */
export function parseTimerRun(raw: unknown): TimerRun | null {
    if (raw == null || raw === '') return null;
    let o: unknown = raw;
    if (typeof raw === 'string') {
        try {
            o = JSON.parse(raw);
        } catch {
            return null;
        }
    }
    if (!o || typeof o !== 'object') return null;
    const r = o as Record<string, unknown>;
    const ts = Number(r.ts);
    if (!Number.isFinite(ts) || ts <= 0) return null;
    const v = r.value;
    return {
        ts,
        eventId: typeof r.eventId === 'string' ? r.eventId : null,
        label: typeof r.label === 'string' && r.label ? r.label : null,
        value: typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string' ? v : null,
        source: RUN_SOURCES.includes(r.source as TimerRunSource) ? (r.source as TimerRunSource) : 'event',
        ...(r.conditional === true ? { conditional: true } : {}),
        ...(Number.isFinite(Number(r.waitUntil)) && Number(r.waitUntil) > 0 ? { waitUntil: Number(r.waitUntil) } : {}),
    };
}

/** What the target datapoint's object says about display: unit and value labels. */
export interface TargetMeta {
    unit?: string;
    states?: Record<string, string>;
    type?: string; // common.type — picks the value input of the event popup (#1110)
    min?: number;
    max?: number;
    step?: number;
}

/** Boolean reading of a value: true/false, "true"/"false"; anything else null. */
function asBool(v: unknown): boolean | null {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
        const p = parseTimerValue(v);
        if (typeof p === 'boolean') return p;
    }
    return null;
}

export type TargetKind = 'on' | 'off' | 'other' | 'unknown';

/** on / off for switch values, other for numbers and text, unknown while nothing arrived. */
export function classifyTargetValue(v: unknown): TargetKind {
    if (v === null || v === undefined || v === '') return 'unknown';
    const b = asBool(v);
    if (b === true) return 'on';
    if (b === false) return 'off';
    return 'other';
}

/** Display text of a target value: Ein/Aus, the label from common.states, number with unit. */
export function formatTimerValue(v: unknown, meta?: TargetMeta, t: Translate = timerDe): string {
    if (v === null || v === undefined || v === '') return '—';
    const label = meta?.states?.[String(v)];
    if (label) return label;
    const b = asBool(v);
    if (b !== null) return b ? t('timer.on') : t('common.off');
    if (typeof v === 'number') {
        const n = Number.isInteger(v) ? String(v) : v.toLocaleString('de-DE', { maximumFractionDigits: 2 });
        return meta?.unit ? `${n} ${meta.unit}` : n;
    }
    return String(v);
}

/** Loose equality as the scheduler writes it: "21" equals 21, "true" equals true. */
export function sameTimerValue(a: unknown, b: unknown): boolean {
    const norm = (v: unknown) => (typeof v === 'string' ? parseTimerValue(v) : v);
    const x = norm(a);
    const y = norm(b);
    if (x === y) return true;
    // A switch that reports 1/0 for true/false.
    if (typeof x === 'boolean' && typeof y === 'number') return (y !== 0) === x;
    if (typeof y === 'boolean' && typeof x === 'number') return (x !== 0) === y;
    return false;
}

/**
 * Changed by hand since the timer's last write: the target holds another value
 * and changed after that write. A short grace covers devices that echo the
 * command a moment later.
 */
export function isManualOverride(last: TimerRun | null, val: unknown, lc: number | undefined): boolean {
    if (!last || last.value === null || val === null || val === undefined) return false;
    if (!lc || lc <= last.ts + 2000) return false;
    return !sameTimerValue(val, last.value);
}

/** "07:00", "gestern 22:00", "morgen 06:30", "Sa 09:00", "24.12. 08:00". */
export function formatRunTime(ts: number, now: number = Date.now(), t: Translate = timerDe): string {
    const d = new Date(ts);
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const n = new Date(now);
    const dayDiff = Math.round(
        (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
            new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) /
            86400000,
    );
    if (dayDiff === 0) return hm;
    if (dayDiff === -1) return t('timerStatus.yesterday', { time: hm });
    if (dayDiff === 1) return t('timerStatus.tomorrow', { time: hm });
    if (dayDiff > 1 && dayDiff < 7) return `${t(`cal.day.${d.getDay()}` as TranslationKey)} ${hm}`;
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}. ${hm}`;
}

/** Why the scheduler wrote — empty for a regular event. */
export function runSourceText(run: TimerRun, t: Translate = timerDe, now?: number): string {
    switch (run.source) {
        case 'exception':
            return run.label === 'vacation exception' ? t('timer.vacation') : t('timer.holiday');
        case 'restore':
            return t('timerStatus.afterException');
        case 'reapply':
            return t('timerStatus.reapplied');
        case 'range-end':
            return t('timerStatus.rangeEnd');
        case 'skipped':
            return run.waitUntil
                ? t('timerStatus.waiting', { time: formatRunTime(run.waitUntil, now, t) })
                : t('timerStatus.skipped');
        case 'catch-up':
            return t('timerStatus.caughtUp');
        case 'condition':
            return t('timerStatus.byCondition');
        default:
            if (run.conditional) return t('timerStatus.conditional');
            return '';
    }
}

/**
 * What the status line calls the last switching: the event left out for its
 * condition (lastSkip, #1107) when that came after the last write, else lastRun.
 * The "set by hand" check keeps using lastRun — a skip wrote nothing.
 */
export function latestRun(lastRun: TimerRun | null, lastSkip: TimerRun | null): TimerRun | null {
    if (lastSkip && (!lastRun || lastSkip.ts > lastRun.ts)) return lastSkip;
    return lastRun;
}

/** "07:00 → Ein" (+ " · Urlaub"), for the status line and tooltips. */
export function formatRun(run: TimerRun, meta?: TargetMeta, now?: number, t: Translate = timerDe): string {
    const head = formatRunTime(run.ts, now, t);
    const val = run.value === null ? '' : ` → ${formatTimerValue(run.value, meta, t)}`;
    const why = runSourceText(run, t, now);
    return `${head}${val}${why ? ` · ${why}` : ''}`;
}

/** Summary of all targets: one target shows its value, several switches "2/3 ein". */
export function summarizeTargets(
    values: unknown[],
    meta?: TargetMeta,
    t: Translate = timerDe,
): { kind: TargetKind; text: string } | null {
    if (values.length === 0) return null;
    if (values.length === 1)
        return { kind: classifyTargetValue(values[0]), text: formatTimerValue(values[0], meta, t) };
    const kinds = values.map(classifyTargetValue);
    if (kinds.every((k) => k === 'on' || k === 'off')) {
        const on = kinds.filter((k) => k === 'on').length;
        return { kind: on > 0 ? 'on' : 'off', text: t('timerStatus.onCount', { on, total: values.length }) };
    }
    // Mixed or numeric targets: the first one stands for the group.
    return { kind: kinds[0], text: `${formatTimerValue(values[0], meta, t)} +${values.length - 1}` };
}

// ── Folded header (#1075) ─────────────────────────────────────────────────────
// A folded timer has no body, so the frame derives the switching display from the
// stored options plus the live states it subscribes itself (utils/headerItems).

/** Everything the scheduler writes: targetDp plus the extra DPs, de-duplicated (as main.js _timerTargets). */
export function timerTargets(options: Record<string, unknown> | undefined): string[] {
    const o = options ?? {};
    const extra = Array.isArray(o.extraTargetDps) ? (o.extraTargetDps as unknown[]) : [];
    return [...new Set([o.targetDp, ...extra].map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean))];
}

/**
 * The adapter states of a stored timer: `<ns>.timers.<key>.lastRun / .nextRun`, key =
 * last segment of options.stateBaseId. Empty while the widget has no id yet.
 */
export function timerRunIds(
    options: Record<string, unknown> | undefined,
    ns: string,
): { lastRunId: string; lastSkipId: string; nextRunId: string } {
    const base = typeof options?.stateBaseId === 'string' ? options.stateBaseId : '';
    const key = base.split('.').pop() || '';
    if (!key) return { lastRunId: '', lastSkipId: '', nextRunId: '' };
    return {
        lastRunId: `${ns}.timers.${key}.lastRun`,
        lastSkipId: `${ns}.timers.${key}.lastSkip`,
        nextRunId: `${ns}.timers.${key}.nextRun`,
    };
}

/** "06:30 → Ein" — the folded header has no room for the reason. */
export function formatRunShort(run: TimerRun, meta?: TargetMeta, now?: number, t: Translate = timerDe): string {
    const head = formatRunTime(run.ts, now, t);
    if (run.source === 'skipped')
        return `${head} ${run.waitUntil ? t('timerStatus.waitingShort') : t('timerStatus.skippedShort')}`;
    return run.value === null ? head : `${head} → ${formatTimerValue(run.value, meta, t)}`;
}

export type TimerHeaderKey = 'timer:target' | 'timer:next' | 'timer:last' | 'timer:enabled';
export const TIMER_HEADER_KEYS: readonly TimerHeaderKey[] = [
    'timer:target',
    'timer:next',
    'timer:last',
    'timer:enabled',
];

/** Text variable of each value in a text item: {timerTarget} … */
export const TIMER_HEADER_VAR: Record<TimerHeaderKey, string> = {
    'timer:target': 'timerTarget',
    'timer:next': 'timerNext',
    'timer:last': 'timerLast',
    'timer:enabled': 'timerEnabled',
};

/** Colour of a target state, as the expanded chip: green on, accent for values, dimmed off. */
export const TARGET_KIND_COLOR: Record<TargetKind, string> = {
    on: 'var(--accent-green)',
    other: 'var(--accent)',
    off: 'var(--text-secondary)',
    unknown: 'var(--text-secondary)',
};

export interface TimerHeaderInput {
    /** Live values of every target, in timerTargets order. */
    targetValues: unknown[];
    /** Live value and last change of the main target, for the manual-override hand. */
    primaryVal?: unknown;
    primaryLc?: number;
    lastRun: TimerRun | null;
    /** Event left out last for its condition (timers.<id>.lastSkip, #1107). */
    lastSkip?: TimerRun | null;
    nextRun: TimerRun | null;
    /** Master switch of the timer. */
    enabled: boolean;
    meta?: TargetMeta;
    now?: number;
    /** Translator of the texts; German when omitted. */
    t?: Translate;
}

export interface TimerHeaderValue {
    text: string;
    /** Automatic colour (an item's own colour wins). */
    color?: string;
    /** Automatic symbol (an item's own symbol wins). */
    icon?: string;
}

/** One value of the folded header; null when there is nothing to say (no value yet, no next run). */
export function timerHeaderValue(key: string, input: TimerHeaderInput): TimerHeaderValue | null {
    const t = input.t ?? timerDe;
    switch (key) {
        case 'timer:target': {
            const vals = input.targetValues;
            if (!vals.some((v) => v !== undefined && v !== null)) return null;
            const sum = summarizeTargets(vals, input.meta, t);
            if (!sum) return null;
            const manual = isManualOverride(input.lastRun, input.primaryVal, input.primaryLc);
            return { text: sum.text, color: TARGET_KIND_COLOR[sum.kind], icon: manual ? 'lucide:hand' : undefined };
        }
        case 'timer:next': {
            // Master switch off: nothing will switch — say so instead of an empty gap.
            if (!input.enabled)
                return { text: t('timerStatus.paused'), color: 'var(--text-secondary)', icon: 'lucide:pause' };
            if (!input.nextRun) return null;
            return { text: formatRunShort(input.nextRun, input.meta, input.now, t), icon: 'lucide:clock' };
        }
        case 'timer:last': {
            const last = latestRun(input.lastRun, input.lastSkip ?? null);
            if (!last) return null;
            return {
                text: formatRunShort(last, input.meta, input.now, t),
                icon: last.source === 'skipped' ? (last.waitUntil ? 'lucide:hourglass' : 'lucide:ban') : 'lucide:check',
            };
        }
        case 'timer:enabled':
            return input.enabled
                ? { text: t('timerStatus.autoOn'), color: 'var(--accent-green)' }
                : { text: t('timerStatus.autoOff'), color: 'var(--text-secondary)' };
        default:
            return null;
    }
}
