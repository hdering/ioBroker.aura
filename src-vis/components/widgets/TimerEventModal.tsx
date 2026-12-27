/**
 * Modal editor for a single TimerEvent — opened directly from the Zeitschaltuhr
 * widget so users can add or edit events without entering widget-edit mode.
 *
 * Rendered into a portal (#portal-target) so it overlays the dashboard. Local
 * draft state is committed via onSave; cancel discards changes.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2, Clock as ClockIcon, Sunrise, CalendarRange, Calendar, Power, PowerOff, Repeat } from 'lucide-react';
import * as SunCalc from 'suncalc';
import type {
    TimerEvent,
    TimerEventConditions,
    TimerWeekday,
    TimerTrigger,
    TimerFilter,
    TimerAstroEvent,
    TimerDayPoint,
} from '../../types';
import { useSystemConfig } from '../../hooks/useSystemConfig';
import { usePortalTarget, usePortalThemeVars } from '../../contexts/PortalTargetContext';
import { useWidgetDialogZ } from '../../contexts/OverlayZContext';
import { DateTimeInput } from '../common/DateTimeInput';
import { useT, type TranslationKey } from '../../i18n';
import { ConfirmOverlay } from './ConfirmOverlay';
import { ClauseList, newClause } from '../config/ConditionEditor';
import { Unavailable } from '../config/Unavailable';
import { AuraIcon } from '../common/AuraIcon';
import { lucidePascalToIconify } from '../../utils/iconifyLoader';
import { chosenEventValue, type EventValueInput, type ResolvedValueChoice } from '../../utils/timerValue';
import { TimerTimeZoneHint } from './TimerTimeZoneHint';

interface Props {
    initial: TimerEvent;
    /** Admin opt-in: when true, the modal shows a per-event value override field. */
    allowValue?: boolean;
    /** Widget-level default value, shown as placeholder in the per-event field. */
    defaultValue?: string;
    /** Buttons and free field of the per-event value (#1110) — the admin's list or derived from the target. */
    valueInput?: EventValueInput;
    /** Admin opt-in (allowEventAnnounce, #918): an announcement per event. `all` = every device, else the one saving it. */
    announce?: { clientId: string; all: boolean };
    /** Admin opt-in (allowEventConditions, #1107): switch only when conditions hold. */
    allowConditions?: boolean;
    onSave: (ev: TimerEvent) => void;
    onCancel: () => void;
    onDelete?: () => void; // only shown when editing an existing event
}

// Labels are translation keys, resolved at render time (cal.day.N: 0 = Sunday).
const WEEKDAYS: { id: TimerWeekday; short: TranslationKey; long: TranslationKey }[] = [
    { id: 'mon', short: 'cal.day.1', long: 'clock.day.1' },
    { id: 'tue', short: 'cal.day.2', long: 'clock.day.2' },
    { id: 'wed', short: 'cal.day.3', long: 'clock.day.3' },
    { id: 'thu', short: 'cal.day.4', long: 'clock.day.4' },
    { id: 'fri', short: 'cal.day.5', long: 'clock.day.5' },
    { id: 'sat', short: 'cal.day.6', long: 'clock.day.6' },
    { id: 'sun', short: 'cal.day.0', long: 'clock.day.0' },
];

const ASTRO_EVENTS: { id: TimerAstroEvent; label: TranslationKey }[] = [
    { id: 'sunrise', label: 'timer.astro.sunrise' },
    { id: 'sunset', label: 'timer.astro.sunset' },
    { id: 'dawn', label: 'timer.astro.dawn' },
    { id: 'dusk', label: 'timer.astro.dusk' },
    { id: 'solarNoon', label: 'timer.astro.solarNoon' },
];

const FILTER_OPTIONS: { id: TimerFilter; label: TranslationKey }[] = [
    { id: 'all-days', label: 'timer.filter.allDays' },
    { id: 'no-special', label: 'timer.filter.noSpecial' },
    { id: 'only-holidays', label: 'timer.filter.onlyHolidays' },
    { id: 'only-vacation', label: 'timer.filter.onlyVacation' },
    { id: 'blocked', label: 'timer.filter.blocked' },
];

const TRIGGER_TABS: { id: TimerTrigger['kind']; label: TranslationKey; Icon: typeof ClockIcon }[] = [
    { id: 'time', label: 'timer.trigger.time', Icon: ClockIcon },
    { id: 'astro', label: 'timer.trigger.astro', Icon: Sunrise },
    { id: 'once', label: 'timer.trigger.once', Icon: Calendar },
    { id: 'range', label: 'timer.trigger.range', Icon: CalendarRange },
    { id: 'dailyRange', label: 'timer.trigger.dailyRange', Icon: Repeat },
];

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const labelCls = 'text-[11px] block mb-1';
const labelStyle: React.CSSProperties = { color: 'var(--text-secondary)' };

function toIconifyId(name: string): string {
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

function minutesToHHMM(m: number): string {
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
function hhmmToMinutes(s: string): number {
    const [h, m] = s.split(':').map((x) => Number(x) || 0);
    return Math.max(0, Math.min(24 * 60 - 1, h * 60 + m));
}

function freshTrigger(kind: TimerTrigger['kind']): TimerTrigger {
    const today = new Date();
    const isoNow = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    const isoEnd = new Date(today.getTime() + 60 * 60_000 - today.getTimezoneOffset() * 60_000)
        .toISOString()
        .slice(0, 16);
    if (kind === 'time') return { kind: 'time', hour: 8, minute: 0 };
    if (kind === 'astro') return { kind: 'astro', event: 'sunset', offsetMin: 0 };
    if (kind === 'once') return { kind: 'once', iso: isoNow };
    // Daily range (#1117): the usual night — sunset to sunrise.
    if (kind === 'dailyRange')
        return {
            kind: 'dailyRange',
            from: { kind: 'astro', event: 'sunset', offsetMin: 0 },
            to: { kind: 'astro', event: 'sunrise', offsetMin: 0 },
        };
    return { kind: 'range', fromIso: isoNow, toIso: isoEnd };
}

/** Whether the trigger switches on at its start and back at its end. */
function isRange(t: TimerTrigger): boolean {
    return t.kind === 'range' || t.kind === 'dailyRange';
}

/** A day point as wall-clock minutes on `day`, null without location or sun event. */
function dayPointDate(p: TimerDayPoint, day: Date, lat: number | null, lon: number | null): Date | null {
    if (p.kind === 'time') return new Date(day.getFullYear(), day.getMonth(), day.getDate(), p.hour, p.minute);
    if (lat == null || lon == null) return null;
    const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
    const base = SunCalc.getTimes(noon, lat, lon)[p.event];
    if (!(base instanceof Date) || isNaN(base.getTime())) return null;
    return new Date(base.getTime() + (p.offsetMin || 0) * 60000);
}

function hhmm(d: Date): string {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "Heute: 16:39 bis morgen 08:05" — today's daily range as the adapter computes it (lib/timerRange.js). */
function dailyRangeToday(
    t: Extract<TimerTrigger, { kind: 'dailyRange' }>,
    lat: number | null,
    lon: number | null,
): { from: string; to: string; nextDay: boolean } | null {
    const today = new Date();
    const from = dayPointDate(t.from, today, lat, lon);
    if (!from) return null;
    let to = dayPointDate(t.to, today, lat, lon);
    let nextDay = false;
    if (!to || to.getTime() <= from.getTime()) {
        to = dayPointDate(t.to, new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1), lat, lon);
        nextDay = true;
    }
    if (!to || to.getTime() <= from.getTime()) return null;
    return { from: hhmm(from), to: hhmm(to), nextDay };
}

/** The event as saved: condition rows without a datapoint are dropped, no rows = no conditions (#1107). */
function withConditions(ev: TimerEvent, allow: boolean | undefined): TimerEvent {
    if (!allow) return ev;
    const { conditions, ...rest } = ev;
    const clauses = (conditions?.clauses ?? []).filter((c) => c.datapoint.trim() !== '');
    if (!clauses.length) return rest;
    // Catching up / following only with what they need (#1107); follow only on a range.
    const follow = conditions?.follow === true && isRange(ev.trigger);
    const catchUp = follow ? undefined : conditions?.catchUp;
    const oneWay = follow && conditions?.followBack === false;
    const offMin = follow && !oneWay ? clampFollowOffMinutes(conditions?.followOffMin) : 0;
    return {
        ...rest,
        conditions: {
            clauses,
            logic: conditions?.logic ?? 'AND',
            ...(follow ? { follow: true } : {}),
            ...(oneWay ? { followBack: false } : {}),
            ...(offMin ? { followOffMin: offMin } : {}),
            ...(catchUp === 'minutes'
                ? { catchUp, catchUpMinutes: clampCatchUpMinutes(conditions?.catchUpMinutes) }
                : catchUp === 'until'
                  ? { catchUp, catchUpUntil: conditions?.catchUpUntil || '23:00' }
                  : {}),
        },
    };
}

/** Minutes of "catch up for a while": 1–1440, 60 when unset (as lib/timerWatch.js). */
function clampCatchUpMinutes(n: number | undefined): number {
    const v = Number(n);
    return Number.isFinite(v) && v > 0 ? Math.min(1440, Math.round(v)) : 60;
}

/** Off delay while following (#1117): 0–1440 minutes, 0 = at once (as lib/timerWatch.js). */
function clampFollowOffMinutes(n: number | undefined): number {
    const v = Number(n);
    return Number.isFinite(v) && v > 0 ? Math.min(1440, Math.round(v)) : 0;
}

/** The event as saved: an announcement speaks on the device that saved it (#918). */
function withAnnounce(ev: TimerEvent, announce: Props['announce']): TimerEvent {
    const { announce: text, announceClients: _drop, ...rest } = ev;
    const t = (text ?? '').trim();
    if (!announce) return ev;
    if (!t) return rest;
    return { ...rest, announce: t, announceClients: announce.all ? undefined : [announce.clientId] };
}

export function TimerEventModal({
    initial,
    allowValue,
    defaultValue,
    valueInput,
    announce,
    allowConditions,
    onSave,
    onCancel,
    onDelete,
}: Props) {
    const tr = useT();
    const [event, setEvent] = useState<TimerEvent>(initial);

    const [confirmDelete, setConfirmDelete] = useState(false);

    // Close on ESC — the delete question first, then the editor
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (confirmDelete) setConfirmDelete(false);
            else onCancel();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onCancel, confirmDelete]);

    const patch = (p: Partial<TimerEvent>) => setEvent((cur) => ({ ...cur, ...p }));
    const patchConditions = (p: Partial<TimerEventConditions>) =>
        setEvent((cur) => ({
            ...cur,
            conditions: { clauses: [], logic: 'AND', ...cur.conditions, ...p },
        }));

    const toggleWeekday = (d: TimerWeekday) => {
        const set = new Set(event.weekdays);
        if (set.has(d)) set.delete(d);
        else set.add(d);
        patch({ weekdays: WEEKDAYS.map((w) => w.id).filter((id) => set.has(id)) });
    };

    const t = event.trigger;
    const portal = usePortalTarget();
    const themeVars = usePortalThemeVars();
    const dialogZ = useWidgetDialogZ();
    // Without valueInput (older callers) the popup keeps on/off + free text.
    const choices: ResolvedValueChoice[] = valueInput?.choices ?? [
        { value: 'true', builtin: 'on' },
        { value: 'false', builtin: 'off' },
    ];
    const chosen = chosenEventValue(event, choices);
    const freeInput = valueInput ? valueInput.free : 'text';
    // On/off + free text is the classic hint; a list or a number field says what it offers.
    const onOff = choices.length === 2 && choices.every((c) => c.builtin);
    const valueHintKey: TranslationKey =
        onOff && freeInput !== 'number'
            ? 'timer.valueHint'
            : choices.length === 0
              ? 'timer.valueHintNumber'
              : freeInput
                ? 'timer.valueHintChoicesFree'
                : 'timer.valueHintChoices';

    // The frontend applies its theme as a CSS rule scoped to [data-aura-app="frontend"].
    // Portals rendered to document.body are OUTSIDE that scope, so we tag our root
    // div with the same attribute to pick up the frontend's --app-* CSS vars.
    return createPortal(
        <div
            data-aura-app="frontend"
            className="fixed inset-0 flex items-center justify-center"
            style={{ zIndex: dialogZ, background: 'rgba(0,0,0,0.5)', color: 'var(--text-primary)', ...themeVars }}
        >
            <div
                // The condition rows need room: datapoint, operator and value on one line (#1107).
                className={`relative rounded-2xl shadow-2xl ${allowConditions ? 'max-w-2xl' : 'max-w-md'} w-full max-h-[90vh] flex flex-col`}
                style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
            >
                {/* Header */}
                <div
                    className="flex items-center gap-2 px-4 py-3 border-b"
                    style={{ borderColor: 'var(--app-border)' }}
                >
                    <p className="text-sm font-semibold flex-1" style={{ color: 'var(--text-primary)' }}>
                        {onDelete ? tr('timer.editEvent') : tr('timer.newEvent')}
                    </p>
                    <button
                        onClick={onCancel}
                        className="hover:opacity-70"
                        style={{ color: 'var(--text-secondary)' }}
                        aria-label={tr('common.close')}
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                    <TimerTimeZoneHint />
                    {/* Enabled + Label */}
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => patch({ enabled: !event.enabled })}
                            className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                            style={{ background: event.enabled ? 'var(--accent-green)' : 'var(--app-border)' }}
                            title={event.enabled ? tr('timer.active') : tr('timer.inactive')}
                        >
                            <span
                                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                style={{ left: event.enabled ? '18px' : '2px' }}
                            />
                        </button>
                        <input
                            type="text"
                            value={event.label ?? ''}
                            onChange={(e) => patch({ label: e.target.value })}
                            placeholder={tr('timer.labelPlaceholder')}
                            className={`flex-1 ${inputCls} min-w-0`}
                            style={inputStyle}
                        />
                    </div>

                    {/* Trigger tabs */}
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {tr('timer.trigger')}
                        </label>
                        <div className="flex gap-1 mb-2">
                            {TRIGGER_TABS.map(({ id, label, Icon }) => {
                                const active = t.kind === id;
                                return (
                                    <button
                                        key={id}
                                        onClick={() => patch({ trigger: freshTrigger(id) })}
                                        className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] rounded-lg transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        <Icon size={12} /> {tr(label)}
                                    </button>
                                );
                            })}
                        </div>

                        {t.kind === 'time' && (
                            <DateTimeInput
                                kind="time"
                                wrapClassName="w-full"
                                value={`${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`}
                                onValue={(v) => {
                                    const [h, m] = v.split(':').map((x) => Number(x) || 0);
                                    patch({ trigger: { kind: 'time', hour: h, minute: m } });
                                }}
                                className={inputCls}
                                style={inputStyle}
                            />
                        )}

                        {t.kind === 'astro' && (
                            <div className="flex gap-1.5">
                                <select
                                    value={t.event}
                                    onChange={(e) =>
                                        patch({ trigger: { ...t, event: e.target.value as TimerAstroEvent } })
                                    }
                                    className={`flex-1 ${inputCls}`}
                                    style={inputStyle}
                                >
                                    {ASTRO_EVENTS.map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {tr(a.label)}
                                        </option>
                                    ))}
                                </select>
                                <div className="flex items-center gap-1 shrink-0">
                                    <input
                                        type="number"
                                        value={t.offsetMin}
                                        onChange={(e) =>
                                            patch({ trigger: { ...t, offsetMin: Number(e.target.value) || 0 } })
                                        }
                                        className={`w-16 ${inputCls}`}
                                        style={inputStyle}
                                        placeholder={tr('timer.offsetPlaceholder')}
                                    />
                                    <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                        {tr('timer.min')}
                                    </span>
                                </div>
                            </div>
                        )}

                        {t.kind === 'once' && (
                            <DateTimeInput
                                kind="datetime-local"
                                wrapClassName="w-full"
                                value={t.iso}
                                onValue={(v) => patch({ trigger: { kind: 'once', iso: v } })}
                                className={inputCls}
                                style={inputStyle}
                            />
                        )}

                        {t.kind === 'range' && (
                            <div className="space-y-1.5">
                                <div>
                                    <label
                                        className="text-[10px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {tr('timer.from')}
                                    </label>
                                    <DateTimeInput
                                        kind="datetime-local"
                                        wrapClassName="w-full"
                                        value={t.fromIso}
                                        onValue={(v) => patch({ trigger: { ...t, fromIso: v } })}
                                        className={inputCls}
                                        style={inputStyle}
                                    />
                                </div>
                                <div>
                                    <label
                                        className="text-[10px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {tr('timer.to')}
                                    </label>
                                    <DateTimeInput
                                        kind="datetime-local"
                                        wrapClassName="w-full"
                                        value={t.toIso}
                                        onValue={(v) => patch({ trigger: { ...t, toIso: v } })}
                                        className={inputCls}
                                        style={inputStyle}
                                    />
                                </div>
                                <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                    {tr('timer.rangeHint')}
                                </p>
                            </div>
                        )}

                        {t.kind === 'dailyRange' && (
                            <div className="space-y-1.5" data-testid="timer-event-daily-range">
                                <DayPointInput
                                    label={tr('timer.from')}
                                    point={t.from}
                                    onChange={(from) => patch({ trigger: { ...t, from } })}
                                />
                                <DayPointInput
                                    label={tr('timer.to')}
                                    point={t.to}
                                    onChange={(to) => patch({ trigger: { ...t, to } })}
                                />
                                <DailyRangeToday trigger={t} />
                                <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                    {tr('timer.dailyRangeHint')}
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Weekdays — for the recurring triggers; a daily range counts its start day */}
                    {(t.kind === 'time' || t.kind === 'astro' || t.kind === 'dailyRange') && (
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {tr('timer.weekdays')}
                            </label>
                            <div className="flex gap-1 flex-wrap">
                                {WEEKDAYS.map((w) => {
                                    const active = event.weekdays.includes(w.id);
                                    return (
                                        <button
                                            key={w.id}
                                            onClick={() => toggleWeekday(w.id)}
                                            title={tr(w.long)}
                                            className="px-2 py-1 text-[11px] rounded-lg transition-colors"
                                            style={{
                                                background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                color: active ? '#fff' : 'var(--text-secondary)',
                                                border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                            }}
                                        >
                                            {tr(w.short)}
                                        </button>
                                    );
                                })}
                            </div>
                            {event.weekdays.length === 0 && (
                                <p className="text-[10px] mt-1" style={{ color: 'var(--accent-red)' }}>
                                    {tr('timer.noWeekday')}
                                </p>
                            )}
                        </div>
                    )}

                    {/* Filter */}
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {tr('timer.filter')}
                        </label>
                        <select
                            value={event.filter}
                            onChange={(e) => patch({ filter: e.target.value as TimerFilter })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            {FILTER_OPTIONS.map((f) => (
                                <option key={f.id} value={f.id}>
                                    {tr(f.label)}
                                </option>
                            ))}
                        </select>
                        {event.filter === 'blocked' && (
                            <div className="flex gap-1.5 mt-1.5">
                                <div className="flex-1">
                                    <label
                                        className="text-[10px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {tr('timer.blockFrom')}
                                    </label>
                                    <DateTimeInput
                                        kind="time"
                                        wrapClassName="w-full"
                                        value={minutesToHHMM(event.blockFromMin ?? 0)}
                                        onValue={(v) => patch({ blockFromMin: hhmmToMinutes(v) })}
                                        className={inputCls}
                                        style={inputStyle}
                                    />
                                </div>
                                <div className="flex-1">
                                    <label
                                        className="text-[10px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {tr('timer.blockTo')}
                                    </label>
                                    <DateTimeInput
                                        kind="time"
                                        wrapClassName="w-full"
                                        value={minutesToHHMM(event.blockToMin ?? 0)}
                                        onValue={(v) => patch({ blockToMin: hhmmToMinutes(v) })}
                                        className={inputCls}
                                        style={inputStyle}
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Per-event value override (only when admin opted in) */}
                    {allowValue && (
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {tr('timer.valueOnFire')}
                            </label>
                            {/* Buttons: the admin's list, the target's states or on/off (#1110) */}
                            {choices.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 mb-1.5" data-testid="timer-value-choices">
                                    {choices.map((c) => {
                                        const active = c === chosen;
                                        // Everything the entry writes: "true · 10" (#1135).
                                        const written = [
                                            c.value,
                                            ...(c.extraValues ?? []).filter((v) => v.trim()),
                                        ].join(' · ');
                                        const color =
                                            c.color ||
                                            (c.builtin === 'on'
                                                ? 'var(--accent-green)'
                                                : c.builtin === 'off'
                                                  ? 'var(--accent-red)'
                                                  : 'var(--accent)');
                                        const BuiltinIcon =
                                            c.builtin === 'on' ? Power : c.builtin === 'off' ? PowerOff : null;
                                        const label =
                                            c.builtin === 'on'
                                                ? tr('timer.on')
                                                : c.builtin === 'off'
                                                  ? tr('common.off')
                                                  : c.label || c.value;
                                        return (
                                            <button
                                                key={c.id ?? c.value}
                                                onClick={() =>
                                                    patch(
                                                        active
                                                            ? { value: '', valueId: undefined }
                                                            : { value: c.value, valueId: c.id },
                                                    )
                                                }
                                                className="flex-1 min-w-[72px] flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] rounded-lg transition-colors"
                                                style={{
                                                    background: active ? color : 'var(--app-bg)',
                                                    color: active ? '#fff' : 'var(--text-secondary)',
                                                    border: `1px solid ${active ? color : 'var(--app-border)'}`,
                                                }}
                                                title={
                                                    c.label && c.label !== written
                                                        ? `${c.label} = ${written}`
                                                        : undefined
                                                }
                                                aria-pressed={active}
                                            >
                                                {BuiltinIcon ? (
                                                    <BuiltinIcon size={12} />
                                                ) : c.icon ? (
                                                    <AuraIcon icon={toIconifyId(c.icon)} width={12} height={12} />
                                                ) : null}
                                                <span className="truncate">{label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                            {freeInput === 'number' && (
                                <div className="flex items-center gap-1.5">
                                    <input
                                        type="number"
                                        inputMode="decimal"
                                        value={event.value ?? ''}
                                        onChange={(e) => patch({ value: e.target.value, valueId: undefined })}
                                        min={valueInput?.min}
                                        max={valueInput?.max}
                                        step={valueInput?.step ?? 'any'}
                                        placeholder={
                                            defaultValue
                                                ? tr('timer.defaultValue', { value: defaultValue })
                                                : tr('timer.valuePlaceholder')
                                        }
                                        className={inputCls}
                                        style={inputStyle}
                                        data-testid="timer-value-number"
                                    />
                                    {valueInput?.unit && (
                                        <span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                            {valueInput.unit}
                                        </span>
                                    )}
                                </div>
                            )}
                            {freeInput === 'text' && (
                                <input
                                    type="text"
                                    value={event.value ?? ''}
                                    onChange={(e) => patch({ value: e.target.value, valueId: undefined })}
                                    placeholder={
                                        defaultValue
                                            ? tr('timer.defaultValue', { value: defaultValue })
                                            : tr('timer.valuePlaceholder')
                                    }
                                    className={inputCls}
                                    style={inputStyle}
                                />
                            )}
                            <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {tr(valueHintKey, { def: defaultValue ? ` (${defaultValue})` : '' })}
                            </p>
                        </div>
                    )}
                    {/* Conditions (#1107): the adapter checks them at the moment of the event */}
                    {allowConditions && (
                        <div data-testid="timer-event-conditions">
                            <label className={labelCls} style={labelStyle}>
                                {tr('timer.conditions')}
                            </label>
                            <ClauseList
                                clauses={event.conditions?.clauses ?? []}
                                logic={event.conditions?.logic ?? 'AND'}
                                onChange={(clauses) =>
                                    patch({
                                        conditions: {
                                            ...event.conditions,
                                            clauses,
                                            logic: event.conditions?.logic ?? 'AND',
                                        },
                                    })
                                }
                                makeClause={newClause}
                                addLabel={tr('timer.conditionAdd')}
                                allowAge
                            />
                            <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {isRange(t) ? tr('timer.conditionsHintRange') : tr('timer.conditionsHint')}
                            </p>
                            <ConditionWatch event={event} patchConditions={patchConditions} />
                        </div>
                    )}
                    {/* Announcement when the event fires (#918) */}
                    {announce && (
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {tr('timer.announce')}
                            </label>
                            <input
                                type="text"
                                value={event.announce ?? ''}
                                onChange={(e) => patch({ announce: e.target.value })}
                                placeholder={tr('timer.announcePlaceholder')}
                                className={inputCls}
                                style={inputStyle}
                                data-testid="timer-event-announce"
                            />
                            <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {announce.all ? tr('timer.announceHintAll') : tr('timer.announceHintDevice')}
                            </p>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div
                    className="flex items-center gap-2 px-4 py-3 border-t"
                    style={{ borderColor: 'var(--app-border)' }}
                >
                    {onDelete && (
                        <button
                            onClick={() => setConfirmDelete(true)}
                            data-testid="timer-event-delete"
                            className="px-3 py-2 text-xs rounded-lg hover:opacity-80 flex items-center gap-1"
                            style={{
                                background: 'transparent',
                                color: 'var(--accent-red)',
                                border: '1px solid var(--accent-red)',
                            }}
                        >
                            <Trash2 size={12} /> {tr('common.delete')}
                        </button>
                    )}
                    <span className="flex-1" />
                    <button
                        onClick={onCancel}
                        className="px-3 py-2 text-xs rounded-lg hover:opacity-80"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        {tr('common.cancel')}
                    </button>
                    <button
                        onClick={() => onSave(withConditions(withAnnounce(event, announce), allowConditions))}
                        className="px-3 py-2 text-xs rounded-lg text-white hover:opacity-80"
                        style={{ background: 'var(--accent)' }}
                    >
                        {tr('common.save')}
                    </button>
                </div>

                {/* A stray tap must not drop a switching time (#1132). */}
                {confirmDelete && onDelete && (
                    <ConfirmOverlay
                        text={tr('timer.deleteConfirm')}
                        onConfirm={onDelete}
                        onCancel={() => setConfirmDelete(false)}
                    />
                )}
            </div>
        </div>,
        portal,
    );
}

/**
 * After the moment (#1107): a range may follow its condition, any event may catch up
 * within a window. Greyed out with the reason while there is no condition yet, and
 * catching up while the range follows its condition anyway.
 */
function ConditionWatch({
    event,
    patchConditions,
}: {
    event: TimerEvent;
    patchConditions: (p: Partial<TimerEventConditions>) => void;
}) {
    const tr = useT();
    const c = event.conditions;
    const hasClauses = (c?.clauses ?? []).some((cl) => cl.datapoint.trim() !== '');
    const range = isRange(event.trigger);
    const follow = range && c?.follow === true;
    const oneWay = follow && c?.followBack === false;
    const mode = c?.catchUp ?? '';
    return (
        <Unavailable reason={hasClauses ? undefined : tr('timer.catchUpNeedsCondition')}>
            <div className="space-y-2 mt-2" data-testid="timer-event-watch">
                {range && (
                    <div>
                        <label className="flex items-center gap-2 text-xs cursor-pointer">
                            <input
                                type="checkbox"
                                checked={follow}
                                onChange={(e) => patchConditions({ follow: e.target.checked })}
                                data-testid="timer-event-follow"
                            />
                            <span>{tr('timer.follow')}</span>
                        </label>
                        <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                            {tr('timer.followHint')}
                        </p>
                        {follow && (
                            <div className="mt-1.5">
                                <label className="flex items-center gap-2 text-xs cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={oneWay}
                                        onChange={(e) =>
                                            patchConditions({ followBack: e.target.checked ? false : undefined })
                                        }
                                        data-testid="timer-event-follow-oneway"
                                    />
                                    <span>{tr('timer.followOneWay')}</span>
                                </label>
                                <p
                                    className="text-[10px] mt-0.5"
                                    style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                >
                                    {tr('timer.followOneWayHint')}
                                </p>
                            </div>
                        )}
                        {follow && (
                            <Unavailable reason={oneWay ? tr('timer.followOffOneWay') : undefined}>
                                <div className="mt-1.5">
                                    <label className={labelCls} style={labelStyle}>
                                        {tr('timer.followOff')}
                                    </label>
                                    <div className="flex items-center gap-1 w-28">
                                        <input
                                            type="number"
                                            min={0}
                                            max={1440}
                                            value={c?.followOffMin ?? 0}
                                            onChange={(e) =>
                                                patchConditions({ followOffMin: Number(e.target.value) || 0 })
                                            }
                                            className={`w-20 ${inputCls}`}
                                            style={inputStyle}
                                            data-testid="timer-event-follow-off"
                                        />
                                        <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                            {tr('timer.min')}
                                        </span>
                                    </div>
                                    <p
                                        className="text-[10px] mt-0.5"
                                        style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                    >
                                        {tr('timer.followOffHint')}
                                    </p>
                                </div>
                            </Unavailable>
                        )}
                    </div>
                )}
                <Unavailable reason={follow ? tr('timer.catchUpFollows') : undefined}>
                    <label className={labelCls} style={labelStyle}>
                        {tr('timer.catchUp')}
                    </label>
                    <div className="flex gap-1.5">
                        <select
                            value={follow ? '' : mode}
                            onChange={(e) =>
                                patchConditions({
                                    catchUp: (e.target.value || undefined) as TimerEventConditions['catchUp'],
                                })
                            }
                            className={`flex-1 ${inputCls}`}
                            style={inputStyle}
                            data-testid="timer-event-catchup"
                        >
                            <option value="">{tr('timer.catchUp.off')}</option>
                            <option value="minutes">{tr('timer.catchUp.minutes')}</option>
                            <option value="until">{tr('timer.catchUp.until')}</option>
                        </select>
                        {!follow && mode === 'minutes' && (
                            <div className="flex items-center gap-1 shrink-0">
                                <input
                                    type="number"
                                    min={1}
                                    max={1440}
                                    value={c?.catchUpMinutes ?? 60}
                                    onChange={(e) => patchConditions({ catchUpMinutes: Number(e.target.value) || 0 })}
                                    className={`w-20 ${inputCls}`}
                                    style={inputStyle}
                                    data-testid="timer-event-catchup-minutes"
                                />
                                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {tr('timer.min')}
                                </span>
                            </div>
                        )}
                        {!follow && mode === 'until' && (
                            <DateTimeInput
                                kind="time"
                                wrapClassName="w-28 shrink-0"
                                value={c?.catchUpUntil || '23:00'}
                                onValue={(v) => patchConditions({ catchUpUntil: v })}
                                className={inputCls}
                                style={inputStyle}
                            />
                        )}
                    </div>
                    <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {tr('timer.catchUpHint')}
                    </p>
                </Unavailable>
            </div>
        </Unavailable>
    );
}

/**
 * Start or end of a daily range (#1117): a clock time or a sun event with an offset
 * in minutes — one select, "Uhrzeit" first, then the sun events.
 */
function DayPointInput({
    label,
    point,
    onChange,
}: {
    label: string;
    point: TimerDayPoint;
    onChange: (p: TimerDayPoint) => void;
}) {
    const tr = useT();
    return (
        <div>
            <label className="text-[10px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                {label}
            </label>
            <div className="flex gap-1.5">
                <select
                    value={point.kind === 'time' ? 'time' : point.event}
                    onChange={(e) => {
                        const v = e.target.value;
                        if (v === 'time') {
                            onChange(point.kind === 'time' ? point : { kind: 'time', hour: 22, minute: 0 });
                        } else {
                            onChange({
                                kind: 'astro',
                                event: v as TimerAstroEvent,
                                offsetMin: point.kind === 'astro' ? point.offsetMin : 0,
                            });
                        }
                    }}
                    className={`flex-1 ${inputCls}`}
                    style={inputStyle}
                >
                    <option value="time">{tr('timer.point.time')}</option>
                    {ASTRO_EVENTS.map((a) => (
                        <option key={a.id} value={a.id}>
                            {tr(a.label)}
                        </option>
                    ))}
                </select>
                {point.kind === 'time' ? (
                    <DateTimeInput
                        kind="time"
                        wrapClassName="w-28 shrink-0"
                        value={`${String(point.hour).padStart(2, '0')}:${String(point.minute).padStart(2, '0')}`}
                        onValue={(v) => {
                            const [h, m] = v.split(':').map((x) => Number(x) || 0);
                            onChange({ kind: 'time', hour: h, minute: m });
                        }}
                        className={inputCls}
                        style={inputStyle}
                    />
                ) : (
                    <div className="flex items-center gap-1 shrink-0">
                        <input
                            type="number"
                            value={point.offsetMin}
                            onChange={(e) => onChange({ ...point, offsetMin: Number(e.target.value) || 0 })}
                            className={`w-16 ${inputCls}`}
                            style={inputStyle}
                            placeholder={tr('timer.offsetPlaceholder')}
                        />
                        <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {tr('timer.min')}
                        </span>
                    </div>
                )}
            </div>
        </div>
    );
}

/** Today's times of a daily range, so "Sonnenuntergang + 15" reads as a time. */
function DailyRangeToday({ trigger }: { trigger: Extract<TimerTrigger, { kind: 'dailyRange' }> }) {
    const tr = useT();
    const sys = useSystemConfig();
    const today = dailyRangeToday(trigger, sys.latitude, sys.longitude);
    if (!today) return null;
    return (
        <p className="text-[11px]" style={{ color: 'var(--text-primary)' }} data-testid="timer-event-daily-today">
            {tr(today.nextDay ? 'timer.dailyRangeTodayNext' : 'timer.dailyRangeToday', {
                from: today.from,
                to: today.to,
            })}
        </p>
    );
}
