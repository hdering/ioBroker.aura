/**
 * Zeitschaltuhr-Widget (timer / scheduler).
 *
 * The widget config (events list, master enabled) lives in WidgetConfig.options
 * and is mirrored on save to two ioBroker states (publishTimerConfig.ts), which
 * the adapter watches to run a 30-second tick scheduler in main.js.
 *
 * Display:
 *   - status icon (grey = unconfigured, slate = master off, orange = master on
 *     but no enabled events, green = at least one event armed)
 *   - title + master switch
 *   - scrollable list of all events (weekday chips, trigger preview, target DP)
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWidgetPinGate } from '../../hooks/widgetPinGate';
import * as SunCalc from 'suncalc';
import {
    Timer,
    Sun,
    Sunset,
    Sunrise,
    Moon,
    CalendarRange,
    CalendarOff,
    Clock,
    Plus,
    Pencil,
    Power,
    PowerOff,
    Megaphone,
    Check,
    ArrowRight,
    Hand,
    ListFilter,
    Ban,
    Hourglass,
    Repeat,
} from 'lucide-react';
import type {
    WidgetProps,
    TimerEvent,
    TimerWeekday,
    TimerTrigger,
    TimerAstroEvent,
    TimerDayPoint,
    TimerEventValueOption,
    TimerExtraTargetValue,
} from '../../types';
import { contentPositionClass } from '../../utils/widgetUtils';
import {
    allowedEventValues,
    classifyTimerValue,
    eventValueInput,
    hasExtraValues,
    publishedValueChoices,
    resolveEventValue,
    parseTimerValue,
    type TimerValueChoice,
} from '../../utils/timerValue';
import { AuraIcon } from '../common/AuraIcon';
import { lucidePascalToIconify } from '../../utils/iconifyLoader';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { useSystemConfig } from '../../hooks/useSystemConfig';
import {
    dropSharedTemplateTimer,
    publishTimerConfig,
    publishTimerEnabled,
    type TimerConfigPayload,
} from '../../utils/publishTimerConfig';
import { useSharedTemplateMode } from '../../contexts/RenderTransformContext';
import { instanceBackendKey, templateInstanceKey } from '../../utils/templateInstanceKey';
import { TimerEventModal } from './TimerEventModal';
import { useConnectionStore } from '../../store/connectionStore';
import { TimerSpecialDaysModal, type SpecialDaysSource } from './TimerSpecialDaysModal';
import { summarizeSpecialDays, type SpecialDaysSummary } from '../../utils/specialDays';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { getStateDirect, subscribeStateDirect, useIoBroker } from '../../hooks/useIoBroker';
import { useWidgetFlush } from '../../contexts/WidgetFlushContext';
import { useContentAutoHeight } from '../../hooks/useContentAutoHeight';
import { useTimerTargetMeta } from '../../hooks/useTimerTargetMeta';
import { withTimerStatusItems } from '../../utils/headerItems';
import {
    formatRun,
    formatRunTime,
    formatTimerValue,
    isManualOverride,
    latestRun,
    parseTimerRun,
    summarizeTargets,
    timerTargets,
    type TargetMeta,
    type TimerRun,
} from '../../utils/timerStatus';
import { CustomGridView } from './CustomGridView';
import { timerEventClauses } from '../../utils/timerCondition';
import { saveAll, saveToIoBroker } from '../../store/persistManager';
import { NS } from '../../utils/namespace';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { t as tr, useT, type TranslationKey } from '../../i18n';

/**
 * Flush the dashboard config to ioBroker immediately after a user edit.
 * The frontend uses `ignoreDirty: true` in useConfigSync, so a pending-but-
 * unsaved change is otherwise overwritten by the next stateChange echo or
 * poll. Calling saveToIoBroker() arms the `isSavingRecently` window (5 s)
 * that suppresses our own echo and prevents the rollback.
 *
 * Scoped to the stores a timer lives in: aura-dashboard, plus aura-group-defs
 * for a timer inside a group / panels widget — without it that edit was never
 * sent and the next echo rolled it back (#731) — and aura-popup-config for a
 * timer placed in a popup view, whose edits TabEmbedBody writes back into the
 * view definition (#750). Only keys this tab actually
 * edited are written (saveToIoBroker skips clean ones). An unscoped save from
 * the read-only frontend would also push whatever this browser holds for
 * theme and the other stores, rolling the admin's config back to this device's
 * copy. popup-config is only written when this tab edited it (see above).
 *
 * Frontend only. In the editor the toggle is one more unsaved edit under the
 * save bar; flushing there would push every other unsaved change with it.
 */
function flushDashboard() {
    try {
        saveAll();
        saveToIoBroker({ only: ['aura-dashboard', 'aura-group-defs', 'aura-popup-config'] });
    } catch {
        /* offline / not configured */
    }
}

function newEvent(): TimerEvent {
    return {
        id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        enabled: true,
        label: '',
        weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
        trigger: { kind: 'time', hour: 8, minute: 0 },
        filter: 'all-days',
    };
}

const WEEKDAY_LABEL_SHORT: Record<TimerWeekday, TranslationKey> = {
    mon: 'cal.day.1',
    tue: 'cal.day.2',
    wed: 'cal.day.3',
    thu: 'cal.day.4',
    fri: 'cal.day.5',
    sat: 'cal.day.6',
    sun: 'cal.day.0',
};
const WEEKDAY_ORDER: TimerWeekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const ASTRO_SUNCALC_KEY: Record<TimerAstroEvent, keyof ReturnType<typeof SunCalc.getTimes>> = {
    sunrise: 'sunrise',
    sunset: 'sunset',
    dawn: 'dawn',
    dusk: 'dusk',
    solarNoon: 'solarNoon',
};

/**
 * Resolve an astro trigger to today's wall-clock time (HH:MM) at the given
 * location, applying the configured offset. Returns '' when no location is
 * known (system.config lat/lon unset) or SunCalc yields no time (e.g. polar
 * day/night) — the caller then falls back to the symbol-only preview.
 */
function astroTimeStr(
    t: Extract<TimerDayPoint, { kind: 'astro' }>,
    lat: number | null,
    lon: number | null,
    withOffset = true,
): string {
    if (lat == null || lon == null) return '';
    const base = SunCalc.getTimes(new Date(), lat, lon)[ASTRO_SUNCALC_KEY[t.event]];
    if (!(base instanceof Date) || isNaN(base.getTime())) return '';
    const d = new Date(base.getTime() + (withOffset ? t.offsetMin : 0) * 60000);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Rough astro times (minutes since 00:00) for sorting when no location is known. */
const ASTRO_FALLBACK_MIN: Record<TimerAstroEvent, number> = {
    dawn: 330,
    sunrise: 360,
    solarNoon: 720,
    sunset: 1080,
    dusk: 1110,
};

/**
 * Sort key of an event: recurring triggers (time / astro) by time of day,
 * then dated ones (once / range) by their start, in calendar order (#960).
 */
function eventSortKey(t: TimerTrigger, lat: number | null, lon: number | null): [number, string | number] {
    switch (t.kind) {
        case 'time':
            return [0, t.hour * 60 + t.minute];
        case 'astro': {
            let base = ASTRO_FALLBACK_MIN[t.event] ?? 720;
            if (lat != null && lon != null) {
                const d = SunCalc.getTimes(new Date(), lat, lon)[ASTRO_SUNCALC_KEY[t.event]];
                if (d instanceof Date && !isNaN(d.getTime())) base = d.getHours() * 60 + d.getMinutes();
            }
            return [0, base + t.offsetMin];
        }
        case 'once':
            return [1, t.iso ?? ''];
        case 'range':
            return [1, t.fromIso ?? ''];
        case 'dailyRange':
            // Recurring like time / astro: by its start (#1117).
            return t.from ? eventSortKey(t.from, lat, lon) : [0, 0];
        default:
            return [2, 0];
    }
}

/** Events ascending by time; equal times keep their order of entry. */
export function sortEventsByTime(events: TimerEvent[], lat: number | null, lon: number | null): TimerEvent[] {
    const keyed = events.map((ev, i) => ({ ev, i, k: eventSortKey(ev.trigger, lat, lon) }));
    keyed.sort((a, b) => {
        if (a.k[0] !== b.k[0]) return a.k[0] - b.k[0];
        const x = a.k[1];
        const y = b.k[1];
        if (x !== y) return typeof x === 'number' && typeof y === 'number' ? x - y : String(x) < String(y) ? -1 : 1;
        return a.i - b.i;
    });
    return keyed.map((k) => k.ev);
}

/**
 * Preview string for an event's trigger. For astro triggers, pass the resolved
 * wall-clock time (astroTimeStr) so the widget shows e.g. "06:45 ☀↑ +30m"
 * instead of the symbol alone. Set showSymbol=false to drop the ☀↑/☀↓ emoji
 * once a time is shown (falls back to the symbol when no time is available, so
 * the row is never blank).
 */
export function formatTrigger(t: TimerTrigger, astroTime?: string, showSymbol = true): string {
    switch (t.kind) {
        case 'time':
            return `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
        case 'astro': {
            const symbol =
                t.event === 'sunrise'
                    ? '☀↑'
                    : t.event === 'sunset'
                      ? '☀↓'
                      : t.event === 'dawn'
                        ? '🌄'
                        : t.event === 'dusk'
                          ? '🌆'
                          : '☀';
            const sign = t.offsetMin >= 0 ? '+' : '−';
            const mag = Math.abs(t.offsetMin);
            const offsetTxt = mag === 0 ? '' : `${sign}${mag}m`;
            // Keep the symbol whenever there's no resolved time to show in its
            // place, so hiding it never leaves the row blank.
            const head = showSymbol || !astroTime ? symbol : '';
            // The resolved time already contains the offset: put the rule in
            // brackets so "16:39 ☀↓ +15m" is not read as sunset 16:39 plus 15 (#1109).
            if (astroTime && offsetTxt) return `${astroTime} (${[head, offsetTxt].filter(Boolean).join(' ')})`;
            return [astroTime, head, offsetTxt].filter(Boolean).join(' ');
        }
        case 'once': {
            try {
                const d = new Date(t.iso);
                return d.toLocaleString(undefined, {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                });
            } catch {
                return t.iso;
            }
        }
        case 'range': {
            try {
                const f = new Date(t.fromIso);
                const to = new Date(t.toIso);
                const fmt = (d: Date) =>
                    d.toLocaleString(undefined, {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                    });
                return `${fmt(f)} – ${fmt(to)}`;
            } catch {
                return `${t.fromIso}…${t.toIso}`;
            }
        }
        case 'dailyRange':
            return `${formatTrigger(t.from, undefined, showSymbol)} – ${formatTrigger(t.to, undefined, showSymbol)}`;
    }
}

/** A range trigger: switches on at its start and back at its end (#1117). */
export function isRangeTrigger(t: TimerTrigger | undefined): boolean {
    return t?.kind === 'range' || t?.kind === 'dailyRange';
}

/** Whether the event writes the opposite too: a range, unless it never switches back (#1134). */
function switchesBack(ev: TimerEvent): boolean {
    return isRangeTrigger(ev.trigger) && !(ev.conditions?.follow === true && ev.conditions.followBack === false);
}

/** A recurring trigger: fires on weekdays, so its rows show them. */
function isWeekdayTrigger(t: TimerTrigger): boolean {
    return t.kind === 'time' || t.kind === 'astro' || t.kind === 'dailyRange';
}

function TriggerIcon({ trigger, size = 12 }: { trigger: TimerTrigger; size?: number }) {
    if (trigger.kind === 'time') return <Clock size={size} />;
    if (trigger.kind === 'once') return <CalendarRange size={size} />;
    if (trigger.kind === 'range') return <CalendarRange size={size} />;
    if (trigger.kind === 'dailyRange') return <Repeat size={size} />;
    // astro
    if (trigger.event === 'sunrise') return <Sunrise size={size} />;
    if (trigger.event === 'sunset') return <Sunset size={size} />;
    if (trigger.event === 'dawn') return <Sunrise size={size} />;
    if (trigger.event === 'dusk') return <Moon size={size} />;
    return <Sun size={size} />;
}

/**
 * Shows what an event *does* to the target — the green live-dot only tells you
 * the event is armed, not whether it switches the target on or off. For boolean
 * values we render a coloured Ein/Aus pill; other values are shown literally.
 * A 'range' trigger fires the value at the start and its inverse at the end, so
 * a boolean range shows both icons.
 */
function ValueBadge({
    raw,
    isRange,
    iconOnly,
    choice,
    meta,
}: {
    raw: string;
    isRange?: boolean;
    iconOnly?: boolean;
    /** The entry of the admin's value list (#1110): shows its label, icon and colour. */
    choice?: TimerValueChoice;
    /** The target's unit and states, so "21 °C" or "Komfort" instead of a bare number. */
    meta?: TargetMeta;
}) {
    const t = useT();
    const kind = classifyTimerValue(raw);
    const sz = iconOnly ? 12 : 11;

    // An entry with own values per target is named even here: "Dimmed" and "Bright" are both "on" (#1135).
    if (isRange && kind !== 'other' && !(choice && hasExtraValues(choice))) {
        return (
            <span className="flex items-center gap-0.5 shrink-0" title={t('timer.rangeSwitches')}>
                <Power size={sz} style={{ color: 'var(--accent-green)' }} />
                <PowerOff size={sz} style={{ color: 'var(--accent-red)' }} />
            </span>
        );
    }

    if (choice && (choice.label || choice.icon || choice.color)) {
        const color = choice.color || 'var(--text-secondary)';
        const text = choice.label || raw;
        const title = t('timer.setsValue', { value: choice.label ? `${choice.label} (${raw})` : raw });
        const icon = choice.icon ? (
            <AuraIcon
                icon={choice.icon.includes(':') ? choice.icon : lucidePascalToIconify(choice.icon)}
                width={iconOnly ? sz : 10}
                height={iconOnly ? sz : 10}
                style={{ color }}
            />
        ) : null;
        if (iconOnly && icon)
            return (
                <span className="shrink-0 flex items-center" title={title}>
                    {icon}
                </span>
            );
        return (
            <span
                className="flex items-center gap-0.5 shrink-0 text-[9px] font-semibold rounded px-1 py-0.5 max-w-[80px]"
                style={{ color, border: `1px solid ${choice.color || 'var(--app-border)'}` }}
                title={title}
                data-testid="timer-value-badge"
            >
                {icon}
                <span className="truncate">{text}</span>
            </span>
        );
    }

    if (kind === 'on' || kind === 'off') {
        const on = kind === 'on';
        const Icon = on ? Power : PowerOff;
        const color = on ? 'var(--accent-green)' : 'var(--accent-red)';
        const title = on ? t('timer.switchesOn') : t('timer.switchesOff');
        if (iconOnly)
            return (
                <span className="shrink-0 flex items-center" title={title}>
                    <Icon size={sz} style={{ color }} />
                </span>
            );
        return (
            <span
                className="flex items-center gap-0.5 shrink-0 text-[9px] font-semibold rounded px-1 py-0.5"
                style={{ color, border: `1px solid ${color}` }}
                title={title}
            >
                <Icon size={10} /> {on ? t('timer.on') : t('common.off')}
            </span>
        );
    }

    // other: the value that will be written, with the target's unit or state text (#1110)
    const shown = meta ? formatTimerValue(parseTimerValue(raw), meta, t) : raw;
    return (
        <span
            className="shrink-0 text-[9px] font-medium rounded px-1 py-0.5 max-w-[64px] truncate"
            style={{ color: 'var(--text-secondary)', border: '1px solid var(--app-border)' }}
            title={t('timer.setsValue', { value: shown === raw ? raw : `${shown} (${raw})` })}
            data-testid="timer-value-badge"
        >
            {shown}
        </span>
    );
}

/** An event that speaks when it fires (#918): megaphone, with the text unless iconOnly. */
function AnnounceBadge({ text, iconOnly }: { text?: string; iconOnly?: boolean }) {
    const tt = useT();
    const t = (text ?? '').trim();
    if (!t) return null;
    return (
        <span
            className="flex items-center gap-1 text-[10px] min-w-0 shrink"
            style={{ color: 'var(--accent)' }}
            title={tt('timer.announceWith', { text: t })}
            data-testid="timer-announce"
        >
            <Megaphone size={11} className="shrink-0" />
            {!iconOnly && <span className="truncate">{t}</span>}
        </span>
    );
}

/** An event that only switches under conditions (#1107): filter symbol, the clauses in the tooltip. */
function ConditionBadge({ ev }: { ev: TimerEvent }) {
    const tt = useT();
    const clauses = timerEventClauses(ev, { allowEventConditions: true });
    if (!clauses.length) return null;
    const fallback = ev.conditions?.logic === 'OR' ? 'OR' : 'AND';
    const text = clauses
        .map((c, i) => {
            const join = i === 0 ? '' : `${tt((c.join ?? fallback) === 'OR' ? 'cond.or' : 'cond.and')} `;
            if (c.operator === 'unchangedFor' || c.operator === 'changedWithin')
                return `${join}${c.datapoint} ${tt(`cond.${c.operator}`)} ${c.value} ${tt('timer.min')}`;
            const noValue = ['true', 'false', 'active', 'inactive'].includes(c.operator);
            return `${join}${c.datapoint} ${c.operator}${noValue ? '' : ` ${c.value}`}`;
        })
        .join(' ');
    return (
        <span
            className="flex items-center shrink-0"
            style={{ color: 'var(--accent)' }}
            title={tt('timer.conditionsWith', { text })}
            data-testid="timer-conditions"
        >
            <ListFilter size={11} />
        </span>
    );
}

function statusColor(masterEnabled: boolean, events: TimerEvent[], hasTarget: boolean): string {
    if (!hasTarget) return 'var(--text-secondary)'; // grey — admin hasn't set target yet
    if (events.length === 0) return 'var(--text-secondary)'; // grey — no events
    const armed = events.some((e) => e.enabled && e.weekdays.length > 0);
    if (!masterEnabled) return '#64748b'; // slate — master off
    if (!armed) return '#f59e0b'; // orange — master on but no active event
    return 'var(--accent-green)'; // green — armed and active
}

function weekdaysText(wd: TimerWeekday[]): string {
    if (wd.length === 0) return '—';
    if (wd.length === 7) return tr('timer.daily');
    // Mo-Fr block?
    const set = new Set(wd);
    const isWeekdaysOnly =
        ['mon', 'tue', 'wed', 'thu', 'fri'].every((d) => set.has(d as TimerWeekday)) &&
        !set.has('sat') &&
        !set.has('sun');
    if (isWeekdaysOnly) return tr('timer.monFri');
    const isWeekendOnly = set.has('sat') && set.has('sun') && wd.length === 2;
    if (isWeekendOnly) return tr('timer.satSun');
    return WEEKDAY_ORDER.filter((d) => set.has(d))
        .map((d) => tr(WEEKDAY_LABEL_SHORT[d]))
        .join(' ');
}

function shortDay(key?: string): string {
    if (!key) return '';
    const [, m, d] = key.split('-');
    return tr('timer.shortDate', { d, m });
}

/** Label of the special-days button: what is due, or just the name of the popup. */
function specialDaysLabel(sum: SpecialDaysSummary | null): string {
    if (!sum) return tr('timer.specialDays');
    const name = sum.kind === 'vacation' ? tr('timer.vacation') : tr('timer.holiday');
    const range = !!sum.to && sum.to !== sum.from;
    if (sum.when === 'today')
        return range ? tr('timer.specialUntil', { name, date: shortDay(sum.to) }) : tr('timer.specialToday', { name });
    return range
        ? tr('timer.specialFrom', { name, date: shortDay(sum.from) })
        : tr('timer.specialOn', { name, date: shortDay(sum.from) });
}

/** Events and master switch of one device in a shared popup / device card (#778). */
type TimerInstanceState = { events: TimerEvent[]; enabled: boolean };

export function TimerWidget({ config, editMode, onConfigChange }: WidgetProps) {
    const t = useT();
    const o = (config.options ?? {}) as Record<string, unknown>;
    const targetDp = o.targetDp as string | undefined;
    const extraTargetDps = o.extraTargetDps as string[] | undefined;
    const extraTargetDelays = o.extraTargetDelays as number[] | undefined;
    const extraTargetValues = o.extraTargetValues as TimerExtraTargetValue[] | undefined;
    // Everything the adapter writes (#774) — targetDp plus the extra DPs, as main.js _timerTargets.
    const targets = useMemo(() => timerTargets({ targetDp, extraTargetDps }), [targetDp, extraTargetDps]);
    // One stored timer rendered for many devices (popup view, device card): each
    // resolved target keeps its own events and schedule, otherwise all devices share
    // one schedule that writes only to the device opened last (#778). A device starts
    // with the template's events and gets its own copy on its first edit.
    const sharedMode = useSharedTemplateMode();
    const instanceKey = sharedMode === 'instance' ? templateInstanceKey(targets) : null;
    const instances = o.timerInstances as Record<string, TimerInstanceState> | undefined;
    const instance = instanceKey ? instances?.[instanceKey] : undefined;
    // Wrap the ?? [] fallback so an unconfigured widget doesn't hand a fresh array
    // to the publish effect on every render, which would re-publish on every tick.
    const ownEvents = instance?.events;
    const events = useMemo(() => ownEvents ?? (o.events as TimerEvent[] | undefined) ?? [], [ownEvents, o.events]);
    const masterEnabled = instance?.enabled ?? (o.enabled as boolean | undefined) ?? true;
    /** Write events / master switch — to this device's entry inside a shared template. */
    const writeTimerStateNow = (patch: Partial<TimerInstanceState>) => {
        if (!instanceKey) {
            onConfigChange({ ...config, options: { ...o, ...patch } });
            return;
        }
        const next = { events, enabled: masterEnabled, ...patch };
        onConfigChange({ ...config, options: { ...o, timerInstances: { ...instances, [instanceKey]: next } } });
    };
    // Changing the schedule or the master switch in the dashboard sits behind the
    // widget's PIN (options.actionPin) — it reaches the adapter's timer like a write.
    const pinGate = useWidgetPinGate();
    // The Schaltzentrale saves timers without a tab itself (#1096, AutomationItemEditor).
    const flush = useWidgetFlush() ?? flushDashboard;
    const writeTimerState = (patch: Partial<TimerInstanceState>) => {
        if (pinGate && !editMode) {
            void pinGate.guard(targetDp || 'sendTo:timerConfig', () => writeTimerStateNow(patch));
            return;
        }
        writeTimerStateNow(patch);
    };
    const targetValue = o.value as string | undefined;
    const offValue = (o.offValue as string | undefined)?.trim() || undefined;
    const allowEventValue = o.allowEventValue === true;
    // The admin's value list (#1110); without free input the adapter honors only these.
    const eventValueList = o.eventValues as TimerEventValueOption[] | undefined;
    const eventValueFree = o.eventValueFree === true;
    const allowedValues = useMemo(
        () => (allowEventValue ? allowedEventValues(eventValueList, eventValueFree) : null),
        [allowEventValue, eventValueList, eventValueFree],
    );
    const allowEventAnnounce = o.allowEventAnnounce === true;
    const allowEventConditions = o.allowEventConditions === true;
    const announceTarget = o.announceTarget === 'all' ? 'all' : 'device';
    const announceOutputs = o.announceOutputs as TimerConfigPayload['announceOutputs'];
    const announceNoDevices = o.announceNoDevices === true;
    const clientId = useConnectionStore((s) => s.clientId);
    const reapplyOnStart = o.reapplyOnStart === true;
    const holidaysDp = o.holidaysDp as string | undefined;
    const vacationDp = o.vacationDp as string | undefined;
    const holidaysValue = o.holidaysValue as string | undefined;
    const vacationValue = o.vacationValue as string | undefined;
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const showMaster = o.showMasterSwitch !== false;
    const showEvents = o.showEvents !== false;
    // Hidden or not, an empty list keeps its add button: otherwise deleting the last
    // event leaves no way to create one from the dashboard (#1132).
    const showAdd = o.showAddButton !== false || (showEvents && events.length === 0);
    const showAstroSymbol = o.showAstroSymbol !== false;
    // Holiday / vacation lists edited from the frontend (#785) — one tab per configured DP.
    const specialSources = useMemo<SpecialDaysSource[]>(
        () =>
            [
                { kind: 'vacation' as const, dp: vacationDp?.trim() ?? '', editable: o.vacationEditable !== false },
                { kind: 'holidays' as const, dp: holidaysDp?.trim() ?? '', editable: o.holidaysEditable !== false },
            ].filter((s) => s.dp),
        [vacationDp, holidaysDp, o.vacationEditable, o.holidaysEditable],
    );
    const showSpecialDays = o.showSpecialDaysButton !== false && specialSources.length > 0;
    // The button says what is due ("Urlaub heute", "Urlaub ab 01.03.") — a bare icon went unnoticed.
    const { value: vacationVal } = useDatapoint(showSpecialDays ? (vacationDp?.trim() ?? '') : '');
    const { value: holidaysVal } = useDatapoint(showSpecialDays ? (holidaysDp?.trim() ?? '') : '');
    const specialSummary = showSpecialDays
        ? summarizeSpecialDays(
              specialSources.map((src) => ({
                  kind: src.kind,
                  value: src.kind === 'vacation' ? vacationVal : holidaysVal,
              })),
          )
        : null;
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const WidgetIcon = getWidgetIcon(o.icon as string | undefined, Timer);
    const addIconName = o.addIcon as string | undefined;
    const AddIcon = getWidgetIcon(addIconName, Plus);
    const addIconSize = useScaledPx((o.addIconSize as number) || 16);
    const useAddIcon = !!addIconName;
    const posClass = contentPositionClass(o.contentPosition as string | undefined);

    // An announcement-only timer (#918) needs no target datapoint.
    const hasTarget = targets.length > 0 || allowEventAnnounce;
    const statusCol = statusColor(masterEnabled, events, hasTarget);
    const enabledCount = events.filter((e) => e.enabled && e.weekdays.length > 0).length;

    // Astro triggers only carry an event + offset — resolve them to today's
    // actual clock time (sunrise/sunset for this location) so the list shows a
    // time next to the symbol instead of the icon alone.
    const sys = useSystemConfig();
    const triggerLabel = (t: TimerTrigger): string =>
        t.kind === 'dailyRange'
            ? `${triggerLabel(t.from)} – ${triggerLabel(t.to)}`
            : formatTrigger(
                  t,
                  t.kind === 'astro' ? astroTimeStr(t, sys.latitude, sys.longitude) : undefined,
                  showAstroSymbol,
              );
    // Hover text of an astro trigger: "Sonnenuntergang 16:24 + 15 min = 16:39" (#1109).
    const triggerTitle = (trg: TimerTrigger): string | undefined => {
        if (trg.kind === 'dailyRange') {
            const part = (p: TimerDayPoint) => triggerTitle(p) ?? formatTrigger(p);
            return `${part(trg.from)} – ${part(trg.to)}`;
        }
        if (trg.kind !== 'astro') return undefined;
        const name = t(`timer.astro.${trg.event}` as TranslationKey);
        const base = astroTimeStr(trg, sys.latitude, sys.longitude, false);
        if (!base) return name;
        if (!trg.offsetMin) return `${name} ${base}`;
        return t('timer.astroTip', {
            event: name,
            base,
            sign: trg.offsetMin > 0 ? '+' : '−',
            min: Math.abs(trg.offsetMin),
            time: astroTimeStr(trg, sys.latitude, sys.longitude),
        });
    };

    // Assign a stable, instance-unique stateBaseId on first mount. Copies / group
    // clones get a fresh path because copyConfig + cloneChildren strip stateBaseId,
    // so they never collide on the backend with the original — even though their
    // config.id (top-level) or child id (inside a group def) may match.
    useLayoutEffect(() => {
        if (!o.stateBaseId) {
            const seg =
                typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : `t-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
            // A new timer also gets its status entries for the folded header (#1075);
            // a copy keeps the ones it has and its marker, so nothing is added twice.
            onConfigChange({
                ...config,
                options: { ...withTimerStatusItems(o), stateBaseId: `${NS}.timers.${seg}` },
            });
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Path segment for publish*/unpublish* (last component of stateBaseId).
    // Null until useLayoutEffect has stamped one in — publish effects gate on it.
    // Shared template: one schedule per device, none at all in the popup editor
    // preview (its datapoint is a sample) or while a {{token}} is unresolved.
    const baseKey = (o.stateBaseId as string | undefined)?.split('.').pop() || null;
    const backendKey = !baseKey
        ? null
        : sharedMode === 'template'
          ? null
          : sharedMode === 'instance'
            ? instanceKey
                ? instanceBackendKey(baseKey, instanceKey)
                : null
            : baseKey;
    const publishTitle =
        sharedMode === 'instance' && targets[0]
            ? `${config.title || 'Zeitschaltuhr'} · ${targets[0]}`
            : config.title || 'Zeitschaltuhr';
    // The pre-#778 schedule this template published under its base key goes away.
    useEffect(() => {
        if (sharedMode === 'instance' && baseKey) dropSharedTemplateTimer(baseKey);
    }, [sharedMode, baseKey]);

    // ── Mirror config to backend DPs whenever it changes ──────────────────────
    // The adapter scheduler subscribes to aura.0.timers.<backendKey>.{config,enabled}.
    const lastPublishedRef = useRef<string>('');
    useEffect(() => {
        if (!backendKey) return;
        const payload: TimerConfigPayload = {
            events,
            targetDp,
            extraTargetDps,
            extraTargetDelays: extraTargetDelays?.some((d) => d > 0) ? extraTargetDelays : undefined,
            extraTargetValues: extraTargetValues?.some((v) => v?.on || v?.off) ? extraTargetValues : undefined,
            value: targetValue,
            offValue,
            allowEventValue,
            allowedEventValues: allowedValues ?? undefined,
            eventValueChoices: allowEventValue ? publishedValueChoices(eventValueList) : undefined,
            allowEventAnnounce: allowEventAnnounce || undefined,
            allowEventConditions: allowEventConditions || undefined,
            announceTarget: allowEventAnnounce ? announceTarget : undefined,
            announceOutputs: allowEventAnnounce && announceOutputs?.length ? announceOutputs : undefined,
            announceNoDevices: allowEventAnnounce && announceOutputs?.length && announceNoDevices ? true : undefined,
            holidaysDp,
            vacationDp,
            holidaysValue,
            vacationValue,
            reapplyOnStart: reapplyOnStart || undefined,
            title: config.title,
        };
        const serialized = JSON.stringify(payload);
        if (serialized !== lastPublishedRef.current) {
            publishTimerConfig(backendKey, publishTitle, payload);
            lastPublishedRef.current = serialized;
        }
    }, [
        backendKey,
        publishTitle,
        config.title,
        events,
        targetDp,
        extraTargetDps,
        extraTargetDelays,
        extraTargetValues,
        targetValue,
        offValue,
        allowEventValue,
        allowedValues,
        eventValueList,
        allowEventAnnounce,
        allowEventConditions,
        announceTarget,
        announceOutputs,
        announceNoDevices,
        holidaysDp,
        vacationDp,
        holidaysValue,
        vacationValue,
        reapplyOnStart,
    ]);

    // The master switch lives in the options AND in timers.<key>.enabled, which the
    // adapter reads. The Schaltzentrale (#1096) switches the state alone, so a value
    // there that differs from what this widget last published is taken over into the
    // options — never overwritten with the stored one when the widget mounts.
    // undefined = not read yet (nothing is published before), null = no state yet.
    const { connected } = useIoBroker();
    const [remoteEnabled, setRemoteEnabled] = useState<boolean | null | undefined>(undefined);
    useEffect(() => {
        setRemoteEnabled(undefined);
        if (!backendKey || !connected) return;
        const id = `${NS}.timers.${backendKey}.enabled`;
        const toBool = (st: { val?: unknown } | null | undefined): boolean | null =>
            !st || st.val === null || st.val === undefined
                ? null
                : st.val === true || st.val === 'true' || st.val === 1 || st.val === '1';
        let cancelled = false;
        void getStateDirect(id).then((st) => {
            if (!cancelled) setRemoteEnabled(toBool(st));
        });
        const unsub = subscribeStateDirect(id, (st) => {
            if (!cancelled && st) setRemoteEnabled(toBool(st));
        });
        return () => {
            cancelled = true;
            unsub();
        };
    }, [backendKey, connected]);
    const lastEnabledRef = useRef<boolean | null>(null);
    useEffect(() => {
        if (!backendKey || remoteEnabled === undefined) return;
        if (remoteEnabled !== null && remoteEnabled !== masterEnabled && remoteEnabled !== lastEnabledRef.current) {
            lastEnabledRef.current = remoteEnabled;
            writeTimerStateNow({ enabled: remoteEnabled });
            if (!editMode) setTimeout(flush, 0);
            return;
        }
        if (lastEnabledRef.current !== masterEnabled) {
            publishTimerEnabled(backendKey, publishTitle, masterEnabled);
            lastEnabledRef.current = masterEnabled;
        }
    }, [backendKey, publishTitle, masterEnabled, remoteEnabled]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Switching display (#1073) ─────────────────────────────────────────────
    // The target's live value, plus what the adapter wrote last / writes next
    // (timers.<backendKey>.lastRun / .nextRun, see main.js _timerSetLastRun).
    const showTargetState = o.showTargetState !== false;
    const showLastRun = o.showLastRun !== false;
    const showNextRun = o.showNextRun !== false;
    const runBase = backendKey ? `${NS}.timers.${backendKey}` : '';
    const lastRunId = runBase ? `${runBase}.lastRun` : '';
    const lastSkipId = runBase && allowEventConditions ? `${runBase}.lastSkip` : '';
    const nextRunId = runBase ? `${runBase}.nextRun` : '';
    const watchIds = useMemo(
        () => [
            ...(showTargetState ? targets : []),
            // lastRun also tells the target-state chip whether the value was set by hand.
            ...(lastRunId && (showLastRun || showTargetState) ? [lastRunId] : []),
            ...(lastSkipId && showLastRun ? [lastSkipId] : []),
            ...(nextRunId && showNextRun ? [nextRunId] : []),
        ],
        [showTargetState, showLastRun, showNextRun, targets, lastRunId, lastSkipId, nextRunId],
    );
    const live = useTemplateStates(watchIds);
    const lastRun: TimerRun | null = lastRunId ? parseTimerRun(live[lastRunId]?.val) : null;
    const nextRun: TimerRun | null =
        nextRunId && showNextRun && masterEnabled ? parseTimerRun(live[nextRunId]?.val) : null;
    // Unit and value labels of the main target, so "21 °C" or "Komfort" instead of a bare number.
    const primaryTarget = targets[0] ?? '';
    // Also read when events carry their own value: it labels the badges and picks the popup input (#1110).
    const targetMeta = useTimerTargetMeta(primaryTarget, showTargetState || allowEventValue);
    const targetValues = showTargetState ? targets.map((id) => live[id]?.val) : [];
    const targetSummary =
        targetValues.length && targetValues.some((v) => v !== undefined && v !== null)
            ? summarizeTargets(targetValues, targetMeta, t)
            : null;
    const manual = !!targetSummary && isManualOverride(lastRun, live[primaryTarget]?.val, live[primaryTarget]?.lc);
    // An event left out for its condition (#1107) counts as the last switching when it came later.
    const lastSkip: TimerRun | null = lastSkipId ? parseTimerRun(live[lastSkipId]?.val) : null;
    const shownLast = latestRun(lastRun, lastSkip);
    const lastRunText = shownLast ? formatRun(shownLast, targetMeta, undefined, t) : '';
    const nextRunText = nextRun ? formatRun(nextRun, targetMeta, undefined, t) : '';
    // Event rows point at the event that switched last / switches next. A restore or
    // reapply names an older event — it did not "switch" now, so no marker there.
    const lastEventId =
        showLastRun &&
        shownLast &&
        (shownLast.source === 'event' ||
            shownLast.source === 'range-end' ||
            shownLast.source === 'skipped' ||
            shownLast.source === 'catch-up' ||
            shownLast.source === 'condition')
            ? shownLast.eventId
            : null;
    const lastSkipped = shownLast?.source === 'skipped';
    // Still waiting for its condition (catch-up / follow, #1107): an hourglass instead of the ban.
    const SkipIcon = shownLast?.waitUntil ? Hourglass : Ban;
    const nextEventId =
        nextRun && (nextRun.source === 'event' || nextRun.source === 'range-end') ? nextRun.eventId : null;
    const runMarker = (evId: string) =>
        evId === nextEventId ? (
            <ArrowRight
                size={10}
                className="aura-timer-next-marker shrink-0"
                style={{ color: 'var(--accent)' }}
                aria-label={t('timer.next')}
            >
                <title>{t('timer.nextWith', { text: nextRunText })}</title>
            </ArrowRight>
        ) : evId === lastEventId && lastSkipped ? (
            <SkipIcon
                size={10}
                className="aura-timer-skip-marker shrink-0"
                style={{ color: 'var(--text-secondary)' }}
                aria-label={t('timer.last')}
            >
                <title>{t('timer.lastWith', { text: lastRunText })}</title>
            </SkipIcon>
        ) : evId === lastEventId ? (
            <Check
                size={10}
                className="aura-timer-last-marker shrink-0"
                style={{ color: 'var(--accent-green)' }}
                aria-label={t('timer.last')}
            >
                <title>{t('timer.lastWith', { text: lastRunText })}</title>
            </Check>
        ) : null;

    const toggleMaster = () => {
        writeTimerState({ enabled: !masterEnabled });
        if (!editMode) setTimeout(flush, 0);
    };

    const toggleEvent = (eventId: string) => {
        const next = events.map((e) => (e.id === eventId ? { ...e, enabled: !e.enabled } : e));
        writeTimerState({ events: next });
        if (!editMode) setTimeout(flush, 0);
    };

    // ── Modal state ─────────────────────────────────────────────────────────────
    // editing === null: closed; editing === 'new': adding new; otherwise the event being edited
    const [editing, setEditing] = useState<TimerEvent | 'new' | null>(null);
    const [specialOpen, setSpecialOpen] = useState(false);

    const saveFromModal = (ev: TimerEvent) => {
        if (editing === 'new') {
            writeTimerState({ events: [...events, ev] });
        } else {
            writeTimerState({ events: events.map((x) => (x.id === ev.id ? ev : x)) });
        }
        setEditing(null);
        if (!editMode) setTimeout(flush, 0);
    };

    const deleteFromModal = () => {
        if (editing && editing !== 'new') {
            writeTimerState({ events: events.filter((x) => x.id !== editing.id) });
        }
        setEditing(null);
        if (!editMode) setTimeout(flush, 0);
    };

    const layout = config.layout ?? 'default';
    const isCompact = layout === 'compact';
    const isCustom = layout === 'custom';
    // "Höhe automatisch an Inhalt anpassen" (#1132): natural height, the grid item follows.
    // The custom grid needs a definite box, also inside an auto-height popup.
    const { fit, measureRef } = useContentAutoHeight(config);
    const autoHeight = fit && !isCustom;
    // Show every event — the list scrolls inside the widget rather than being
    // truncated with a "+N weitere" note the user can't expand. Sorted by time
    // of day (#960); the stored order stays the order of entry.
    const visibleEvents = useMemo(
        () => sortEventsByTime(events, sys.latitude, sys.longitude),
        [events, sys.latitude, sys.longitude],
    );

    // In edit mode the widget is shown inside the admin editor for layout/styling
    // only — interaction is disabled so the admin can't accidentally toggle the
    // master, add events, or open the event modal from the preview.
    const interactive = !editMode;

    // ── Reusable building blocks (also used as extraComponents in custom layout) ─
    const masterSwitch = (
        <button
            onClick={interactive ? toggleMaster : undefined}
            disabled={!interactive}
            className="nodrag aura-ui-zoom relative w-10 h-5 rounded-full transition-colors shrink-0"
            style={{
                background: masterEnabled ? 'var(--accent-green)' : 'var(--app-border)',
                cursor: interactive ? 'pointer' : 'default',
                opacity: interactive ? 1 : 0.6,
            }}
            aria-label={t('timer.masterToggle')}
            title={
                interactive
                    ? masterEnabled
                        ? t('timer.masterActive')
                        : t('timer.masterInactive')
                    : t('timer.disabledInEdit')
            }
        >
            <span
                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                style={{ left: masterEnabled ? '22px' : '2px' }}
            />
        </button>
    );

    const statusBubble = (
        <span
            className="text-[10px] truncate"
            style={{ color: 'var(--text-secondary)' }}
            title={
                targets.length
                    ? t('timer.targetTitle', { targets: targets.join(', '), value: targetValue ?? 'true' })
                    : hasTarget
                      ? t('timer.announceOnly')
                      : t('timer.noTarget')
            }
        >
            {!hasTarget
                ? t('timer.noTargetWarn')
                : events.length === 0
                  ? t('timer.noEvents')
                  : t('timer.activeOf', { active: enabledCount, total: events.length })}
        </span>
    );

    const eventList = (
        <div className={`flex flex-col gap-1 w-full ${autoHeight ? '' : 'flex-1 min-h-0 overflow-y-auto'}`}>
            {visibleEvents.map((ev) => {
                const isLive = ev.enabled && ev.weekdays.length > 0 && masterEnabled;
                return (
                    <div
                        key={ev.id}
                        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 group"
                        style={{
                            background: 'var(--app-bg)',
                            border: '1px solid var(--app-border)',
                            opacity: interactive ? 1 : 0.7,
                        }}
                    >
                        <button
                            onClick={interactive ? () => toggleEvent(ev.id) : undefined}
                            disabled={!interactive}
                            className="nodrag w-3 h-3 rounded-full shrink-0 transition-colors"
                            style={{
                                background: isLive ? 'var(--accent-green)' : 'var(--app-border)',
                                cursor: interactive ? 'pointer' : 'default',
                            }}
                            title={
                                interactive
                                    ? ev.enabled
                                        ? t('timer.eventActiveHint')
                                        : t('timer.eventInactiveHint')
                                    : ''
                            }
                        />
                        <button
                            onClick={interactive ? () => setEditing(ev) : undefined}
                            disabled={!interactive}
                            className="nodrag flex-1 flex items-center gap-1.5 min-w-0 text-left"
                            style={{ cursor: interactive ? 'pointer' : 'default' }}
                            title={interactive ? t('common.edit') : ''}
                        >
                            <span
                                className="text-[10px] shrink-0"
                                style={{ color: 'var(--text-secondary)', minWidth: 48 }}
                            >
                                {isWeekdayTrigger(ev.trigger) ? weekdaysText(ev.weekdays) : '—'}
                            </span>
                            <span
                                className="flex items-center gap-1 text-[10px] shrink-0"
                                style={{ color: 'var(--text-primary)' }}
                            >
                                <TriggerIcon trigger={ev.trigger} />
                                <span title={triggerTitle(ev.trigger)}>{triggerLabel(ev.trigger)}</span>
                                {runMarker(ev.id)}
                            </span>
                            {targets.length > 0 && (
                                <ValueBadge
                                    {...resolveEventValue(
                                        ev,
                                        targetValue,
                                        allowEventValue,
                                        eventValueList,
                                        allowedValues,
                                    )}
                                    meta={targetMeta}
                                    isRange={switchesBack(ev)}
                                />
                            )}
                            {allowEventAnnounce && <AnnounceBadge text={ev.announce} />}
                            {allowEventConditions && <ConditionBadge ev={ev} />}
                            {ev.label ? (
                                <span
                                    className="text-[10px] flex-1 truncate text-right"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {ev.label}
                                </span>
                            ) : (
                                <span className="flex-1" />
                            )}
                            {interactive && (
                                <Pencil
                                    size={10}
                                    className="opacity-0 group-hover:opacity-60 shrink-0"
                                    style={{ color: 'var(--text-secondary)' }}
                                />
                            )}
                        </button>
                    </div>
                );
            })}
            {events.length === 0 && (
                <p className="text-[10px] italic text-center" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                    {t('timer.noEventsYet')}
                </p>
            )}
        </div>
    );

    const addButton = (
        <button
            onClick={interactive ? () => setEditing('new') : undefined}
            disabled={!interactive}
            className="nodrag w-full min-w-0 flex items-center justify-center gap-1.5 py-1.5 text-[11px] rounded-lg hover:opacity-80 transition-opacity whitespace-nowrap"
            style={{
                background: 'var(--app-bg)',
                color: 'var(--text-secondary)',
                border: '1px dashed var(--app-border)',
                cursor: interactive ? 'pointer' : 'default',
                opacity: interactive ? 1 : 0.6,
            }}
            title={interactive ? t('timer.newEvent') : t('timer.disabledInEdit')}
        >
            {useAddIcon ? (
                <AddIcon size={addIconSize} />
            ) : (
                <>
                    <Plus size={12} className="shrink-0" />
                    {/* Shares the row with the special-days button — the short label fits half a row. */}
                    <span className="truncate">{showSpecialDays ? t('timer.event') : t('timer.addEvent')}</span>
                </>
            )}
        </button>
    );

    const iconNode = showIcon ? (
        <WidgetIcon
            className="aura-widget-icon"
            size={iconSize}
            style={{ '--aura-icon-color': statusCol, flexShrink: 0 }}
        />
    ) : null;

    /** Opens the holiday / vacation popup; highlighted while today is a special day. */
    const specialButton = (small: boolean) => {
        if (!showSpecialDays) return null;
        const today = specialSummary?.when === 'today';
        return (
            <button
                onClick={interactive ? () => setSpecialOpen(true) : undefined}
                disabled={!interactive}
                className={`nodrag w-full min-w-0 flex items-center justify-center gap-1 hover:opacity-80 transition-opacity ${small ? 'py-1 text-[10px] rounded-md' : 'py-1.5 text-[11px] rounded-lg'}`}
                style={{
                    background: today ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : 'var(--app-bg)',
                    color: today ? 'var(--accent)' : 'var(--text-secondary)',
                    border: today ? '1px solid var(--accent)' : '1px dashed var(--app-border)',
                    cursor: interactive ? 'pointer' : 'default',
                    opacity: interactive ? 1 : 0.6,
                }}
                aria-label={t('timer.specialDays')}
                title={interactive ? t('timer.editSpecialDays') : t('timer.disabledInEdit')}
            >
                <CalendarOff size={small ? 11 : 12} className="shrink-0" />
                <span className="truncate">{specialDaysLabel(specialSummary)}</span>
            </button>
        );
    };
    const specialDaysButton = specialButton(false);

    /** Bottom row: "+ Ereignis" and the special-days button side by side. */
    const actionsRow =
        showAdd || showSpecialDays ? (
            <div className="flex gap-1.5 w-full">
                {showAdd && <div className="flex-1 min-w-0">{addButton}</div>}
                {showSpecialDays && <div className="flex-1 min-w-0">{specialDaysButton}</div>}
            </div>
        ) : null;

    const modal = (
        <>
            {editing && (
                <TimerEventModal
                    initial={editing === 'new' ? newEvent() : editing}
                    allowValue={allowEventValue && targets.length > 0}
                    defaultValue={targetValue}
                    valueInput={eventValueInput(eventValueList, eventValueFree, targetMeta)}
                    announce={allowEventAnnounce ? { clientId, all: announceTarget === 'all' } : undefined}
                    allowConditions={allowEventConditions}
                    onSave={saveFromModal}
                    onCancel={() => setEditing(null)}
                    onDelete={editing === 'new' ? undefined : deleteFromModal}
                />
            )}
            {specialOpen && showSpecialDays && interactive && (
                <TimerSpecialDaysModal sources={specialSources} onClose={() => setSpecialOpen(false)} />
            )}
        </>
    );

    const countText =
        events.length === 0
            ? t('timer.noEventsHint')
            : `${t(enabledCount === 1 ? 'timer.countActiveOne' : 'timer.countActiveOther', { n: enabledCount })} / ${t(events.length === 1 ? 'timer.countEventsOne' : 'timer.countEventsOther', { n: events.length })}`;
    const targetTooltip = [
        ...targets.map(
            (id) => `${id}: ${formatTimerValue(live[id]?.val, id === primaryTarget ? targetMeta : undefined, t)}`,
        ),
        manual && live[primaryTarget]?.lc
            ? t('timer.manualAt', { time: formatRunTime(live[primaryTarget].lc, undefined, t) })
            : '',
        lastRunText ? t('timer.lastShort', { text: lastRunText }) : '',
        nextRunText ? t('timer.nextWith', { text: nextRunText }) : masterEnabled ? '' : t('timer.masterOff'),
    ]
        .filter(Boolean)
        .join('\n');

    // What the target is right now (#1073): dot + "Ein" / "Aus" / value, a hand when set by hand.
    const targetChip = targetSummary ? (
        <span
            className="aura-timer-state inline-flex items-center gap-1 text-[10px] shrink min-w-0 max-w-[55%]"
            data-state={targetSummary.kind}
            title={targetTooltip}
        >
            <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                    background:
                        targetSummary.kind === 'on'
                            ? 'var(--accent-green)'
                            : targetSummary.kind === 'other'
                              ? 'var(--accent)'
                              : 'var(--text-secondary)',
                    opacity: targetSummary.kind === 'off' || targetSummary.kind === 'unknown' ? 0.5 : 1,
                }}
            />
            <span
                className="truncate"
                style={{ color: targetSummary.kind === 'on' ? 'var(--accent-green)' : 'var(--text-secondary)' }}
            >
                {targetSummary.text}
            </span>
            {manual && (
                <Hand
                    size={10}
                    className="aura-timer-manual shrink-0"
                    style={{ color: 'var(--accent-yellow, var(--accent))' }}
                    aria-label={t('timer.manual')}
                />
            )}
        </span>
    ) : null;

    // "✓ 07:00 → Ein   → 19:30 → Aus" — last and next write of the scheduler (#1073).
    const runLine =
        (showLastRun && shownLast) || nextRun ? (
            <span className="aura-timer-runs flex items-center gap-2 min-w-0 overflow-hidden whitespace-nowrap">
                {showLastRun && shownLast && (
                    <span
                        className="aura-timer-last inline-flex items-center gap-0.5 min-w-0 shrink"
                        title={t('timer.lastWith', { text: lastRunText })}
                    >
                        {lastSkipped ? (
                            <SkipIcon size={10} className="shrink-0" style={{ color: 'var(--text-secondary)' }} />
                        ) : (
                            <Check size={10} className="shrink-0" style={{ color: 'var(--accent-green)' }} />
                        )}
                        <span className="truncate">{lastRunText}</span>
                    </span>
                )}
                {nextRun && (
                    <span
                        className="aura-timer-next inline-flex items-center gap-0.5 min-w-0 shrink"
                        title={t('timer.nextWith', { text: nextRunText })}
                    >
                        <ArrowRight size={10} className="shrink-0" style={{ color: 'var(--accent)' }} />
                        <span className="truncate">{nextRunText}</span>
                    </span>
                )}
            </span>
        ) : null;

    // Status line of the default layout: last/next switching once known, else the counts.
    const statusLine = (
        <p
            className="text-[10px] truncate"
            style={{ color: 'var(--text-secondary)' }}
            title={[
                targets.length
                    ? t('timer.targetTitle', { targets: targets.join(', '), value: targetValue ?? 'true' })
                    : hasTarget
                      ? t('timer.announceOnly')
                      : t('timer.noTarget'),
                hasTarget && runLine ? countText : '',
            ]
                .filter(Boolean)
                .join('\n')}
        >
            {!hasTarget ? t('timer.noTargetWarn') : (runLine ?? countText)}
        </p>
    );

    // Smaller master switch of the compact header.
    const masterSwitchSm = (
        <button
            onClick={interactive ? toggleMaster : undefined}
            disabled={!interactive}
            className="nodrag aura-ui-zoom relative w-8 h-4 rounded-full transition-colors shrink-0"
            style={{
                background: masterEnabled ? 'var(--accent-green)' : 'var(--app-border)',
                cursor: interactive ? 'pointer' : 'default',
                opacity: interactive ? 1 : 0.6,
            }}
        >
            <span
                className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                style={{ left: masterEnabled ? '18px' : '2px' }}
            />
        </button>
    );

    // Bottom row of the compact layout: small "+ Ereignis" and special-days buttons.
    const compactActions =
        showAdd || showSpecialDays ? (
            <div className="shrink-0 flex gap-1 w-full">
                {showAdd && (
                    <button
                        onClick={interactive ? () => setEditing('new') : undefined}
                        disabled={!interactive}
                        className="nodrag flex-1 min-w-0 py-1 text-[10px] rounded-md hover:opacity-80 flex items-center justify-center gap-1"
                        style={{
                            background: 'transparent',
                            color: 'var(--text-secondary)',
                            border: '1px dashed var(--app-border)',
                            cursor: interactive ? 'pointer' : 'default',
                            opacity: interactive ? 1 : 0.6,
                        }}
                    >
                        {useAddIcon ? <AddIcon size={addIconSize} /> : `+ ${t('timer.event')}`}
                    </button>
                )}
                {showSpecialDays && <div className="flex-1 min-w-0">{specialButton(true)}</div>}
            </div>
        ) : null;

    // Tight event list of the compact layout, add button below.
    const compactEvents = (
        <div className="flex-1 min-h-0 flex flex-col gap-0.5 w-full h-full">
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-0.5">
                {visibleEvents.map((ev) => (
                    <button
                        key={ev.id}
                        onClick={interactive ? () => setEditing(ev) : undefined}
                        disabled={!interactive}
                        className="nodrag flex items-center gap-1 text-[10px] text-left hover:opacity-80"
                        style={{
                            color: 'var(--text-primary)',
                            cursor: interactive ? 'pointer' : 'default',
                            opacity: interactive ? 1 : 0.7,
                        }}
                    >
                        <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{
                                background: ev.enabled && masterEnabled ? 'var(--accent-green)' : 'var(--app-border)',
                            }}
                        />
                        <TriggerIcon trigger={ev.trigger} />
                        <span className="font-mono" title={triggerTitle(ev.trigger)}>
                            {triggerLabel(ev.trigger)}
                        </span>
                        {runMarker(ev.id)}
                        {targets.length > 0 && (
                            <ValueBadge
                                {...resolveEventValue(ev, targetValue, allowEventValue, eventValueList, allowedValues)}
                                meta={targetMeta}
                                isRange={switchesBack(ev)}
                                iconOnly
                            />
                        )}
                        {allowEventAnnounce && <AnnounceBadge text={ev.announce} iconOnly />}
                        {allowEventConditions && <ConditionBadge ev={ev} />}
                        <span className="flex-1 truncate" style={{ color: 'var(--text-secondary)' }}>
                            {ev.label || (isWeekdayTrigger(ev.trigger) ? weekdaysText(ev.weekdays) : '')}
                        </span>
                    </button>
                ))}
            </div>
            {compactActions}
        </div>
    );

    // ── Custom layout: user-defined grid via CustomGridView ────────────────────
    if (isCustom) {
        return (
            <div className="aura-widget-row relative w-full h-full">
                <CustomGridView
                    config={config}
                    value={hasTarget ? (events.length === 0 ? '0' : String(enabledCount)) : '—'}
                    extraFields={{
                        status: hasTarget ? `${enabledCount}/${events.length}` : t('timer.noTargetDp'),
                        target: targets.join(', '),
                        value: targetValue ?? '',
                        count: String(events.length),
                        enabled: String(enabledCount),
                        countShort: events.length === 0 ? '—' : `${enabledCount}/${events.length}`,
                        targetState: targetSummary?.text ?? '',
                        lastRun: lastRunText,
                        nextRun: nextRunText,
                    }}
                    extraComponents={{
                        icon: iconNode,
                        master: showMaster ? masterSwitch : null,
                        status: statusBubble,
                        events: eventList,
                        add: showAdd ? addButton : null,
                        // The pieces of the fixed layouts (#768).
                        'status-line': statusLine,
                        'event-list': (
                            <div className="w-full h-full overflow-hidden flex flex-col gap-1">
                                {eventList}
                                {actionsRow && <div className="mt-auto pt-1">{actionsRow}</div>}
                            </div>
                        ),
                        'master-sm': showMaster ? masterSwitchSm : null,
                        'events-compact': compactEvents,
                        'special-days': specialDaysButton,
                        'special-days-sm': specialButton(true),
                        actions: actionsRow,
                        // Switching display (#1073).
                        'target-state': targetChip,
                        'run-line': runLine,
                    }}
                />
                {modal}
            </div>
        );
    }

    // ── Compact layout: one-line header + tight event list ─────────────────────
    if (isCompact) {
        return (
            <div
                ref={measureRef}
                className={`aura-widget-row flex flex-col gap-1 ${autoHeight ? '' : 'h-full'} ${posClass}`}
            >
                <div className="flex items-center gap-1.5">
                    {iconNode}
                    {showTitle && (
                        <p
                            className="aura-widget-title text-[11px] flex-1 truncate"
                            style={{
                                '--aura-title-color': 'var(--text-primary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title}
                        </p>
                    )}
                    {targetChip ?? (
                        <span
                            className="text-[10px] shrink-0"
                            style={{ color: 'var(--text-secondary)' }}
                            title={targetTooltip || undefined}
                        >
                            {events.length === 0 ? '—' : `${enabledCount}/${events.length}`}
                        </span>
                    )}
                    {showMaster && masterSwitchSm}
                </div>
                {showEvents && (
                    <div className={`flex flex-col gap-0.5 ${autoHeight ? '' : 'flex-1 min-h-0'}`}>
                        <div className={`flex flex-col gap-0.5 ${autoHeight ? '' : 'flex-1 min-h-0 overflow-y-auto'}`}>
                            {visibleEvents.map((ev) => (
                                <button
                                    key={ev.id}
                                    onClick={interactive ? () => setEditing(ev) : undefined}
                                    disabled={!interactive}
                                    className="nodrag flex items-center gap-1 text-[10px] text-left hover:opacity-80"
                                    style={{
                                        color: 'var(--text-primary)',
                                        cursor: interactive ? 'pointer' : 'default',
                                        opacity: interactive ? 1 : 0.7,
                                    }}
                                >
                                    <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{
                                            background:
                                                ev.enabled && masterEnabled
                                                    ? 'var(--accent-green)'
                                                    : 'var(--app-border)',
                                        }}
                                    />
                                    <TriggerIcon trigger={ev.trigger} />
                                    <span className="font-mono" title={triggerTitle(ev.trigger)}>
                                        {triggerLabel(ev.trigger)}
                                    </span>
                                    {runMarker(ev.id)}
                                    {targets.length > 0 && (
                                        <ValueBadge
                                            {...resolveEventValue(
                                                ev,
                                                targetValue,
                                                allowEventValue,
                                                eventValueList,
                                                allowedValues,
                                            )}
                                            meta={targetMeta}
                                            isRange={switchesBack(ev)}
                                            iconOnly
                                        />
                                    )}
                                    {allowEventAnnounce && <AnnounceBadge text={ev.announce} iconOnly />}
                                    {allowEventConditions && <ConditionBadge ev={ev} />}
                                    <span className="flex-1 truncate" style={{ color: 'var(--text-secondary)' }}>
                                        {ev.label || (isWeekdayTrigger(ev.trigger) ? weekdaysText(ev.weekdays) : '')}
                                    </span>
                                </button>
                            ))}
                        </div>
                        {compactActions}
                    </div>
                )}
                {!showEvents && showSpecialDays && <div className="mt-auto">{specialButton(true)}</div>}
                {modal}
            </div>
        );
    }

    return (
        <div
            ref={measureRef}
            className={`aura-widget-row flex flex-col gap-1.5 ${autoHeight ? '' : 'h-full'} ${posClass}`}
        >
            {/* Header */}
            <HeaderGroup>
                <TitleRow align={titleAlign} className="flex items-center gap-2">
                    {iconNode}
                    {showTitle && (
                        <p
                            className="aura-widget-title text-xs flex-1 truncate"
                            style={{
                                '--aura-title-color': 'var(--text-primary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title}
                        </p>
                    )}
                    {targetChip}
                    {showMaster && masterSwitch}
                    <HeaderSlotsInline />
                </TitleRow>
                <HeaderSlotsRow2 />
            </HeaderGroup>

            {/* Status sub-line */}
            {statusLine}

            {/* Event list */}
            {showEvents && (
                <div className={`flex flex-col gap-1 ${autoHeight ? '' : 'flex-1 overflow-hidden'}`}>
                    {eventList}
                    {actionsRow && <div className="mt-auto pt-1">{actionsRow}</div>}
                </div>
            )}
            {!showEvents && actionsRow && <div className="mt-auto">{actionsRow}</div>}

            {modal}
        </div>
    );
}
