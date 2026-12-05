/**
 * Switching display of the time switch (#1073): what the target is now, what the
 * scheduler wrote last and what it writes next.
 *
 * lastRun / nextRun are written by the adapter (main.js _timerSetLastRun /
 * _timerRefreshNext) as JSON { ts, eventId, label, value, source } — the value is
 * already the typed value that went (or goes) to the target.
 */

import { parseTimerValue } from './timerValue';

export type TimerRunSource = 'event' | 'range-end' | 'exception' | 'restore' | 'reapply';

export interface TimerRun {
    ts: number;
    eventId: string | null;
    label: string | null;
    value: boolean | number | string | null;
    source: TimerRunSource;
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
        source: (['event', 'range-end', 'exception', 'restore', 'reapply'] as const).includes(
            r.source as TimerRunSource,
        )
            ? (r.source as TimerRunSource)
            : 'event',
    };
}

/** What the target datapoint's object says about display: unit and value labels. */
export interface TargetMeta {
    unit?: string;
    states?: Record<string, string>;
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
export function formatTimerValue(v: unknown, meta?: TargetMeta): string {
    if (v === null || v === undefined || v === '') return '—';
    const label = meta?.states?.[String(v)];
    if (label) return label;
    const b = asBool(v);
    if (b !== null) return b ? 'Ein' : 'Aus';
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

const WEEKDAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** "07:00", "gestern 22:00", "morgen 06:30", "Sa 09:00", "24.12. 08:00". */
export function formatRunTime(ts: number, now: number = Date.now()): string {
    const d = new Date(ts);
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const n = new Date(now);
    const dayDiff = Math.round(
        (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
            new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) /
            86400000,
    );
    if (dayDiff === 0) return hm;
    if (dayDiff === -1) return `gestern ${hm}`;
    if (dayDiff === 1) return `morgen ${hm}`;
    if (dayDiff > 1 && dayDiff < 7) return `${WEEKDAY_SHORT[d.getDay()]} ${hm}`;
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}. ${hm}`;
}

/** Why the scheduler wrote — empty for a regular event. */
export function runSourceText(run: TimerRun): string {
    switch (run.source) {
        case 'exception':
            return run.label === 'vacation exception' ? 'Urlaub' : 'Feiertag';
        case 'restore':
            return 'nach Ausnahme';
        case 'reapply':
            return 'neu angewendet';
        case 'range-end':
            return 'Ende Zeitraum';
        default:
            return '';
    }
}

/** "07:00 → Ein" (+ " · Urlaub"), for the status line and tooltips. */
export function formatRun(run: TimerRun, meta?: TargetMeta, now?: number): string {
    const head = formatRunTime(run.ts, now);
    const val = run.value === null ? '' : ` → ${formatTimerValue(run.value, meta)}`;
    const why = runSourceText(run);
    return `${head}${val}${why ? ` · ${why}` : ''}`;
}

/** Summary of all targets: one target shows its value, several switches "2/3 ein". */
export function summarizeTargets(values: unknown[], meta?: TargetMeta): { kind: TargetKind; text: string } | null {
    if (values.length === 0) return null;
    if (values.length === 1) return { kind: classifyTargetValue(values[0]), text: formatTimerValue(values[0], meta) };
    const kinds = values.map(classifyTargetValue);
    if (kinds.every((k) => k === 'on' || k === 'off')) {
        const on = kinds.filter((k) => k === 'on').length;
        return { kind: on > 0 ? 'on' : 'off', text: `${on}/${values.length} ein` };
    }
    // Mixed or numeric targets: the first one stands for the group.
    return { kind: kinds[0], text: `${formatTimerValue(values[0], meta)} +${values.length - 1}` };
}
