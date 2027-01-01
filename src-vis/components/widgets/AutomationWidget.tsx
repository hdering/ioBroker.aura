/**
 * Schaltzentrale (#1096) — every Zeitschaltuhr and Countdown of the dashboard in
 * one list, whatever tab, popup view or device card its widget sits on.
 *
 * The list comes from `automations.registry`, which the adapter builds
 * (lib/automationRegistry.js); each row shows its own states live:
 *   - timer:     timers.<key>.enabled / .nextRun — the switch writes .enabled, which
 *                the adapter runs on and the timer widget takes over (TimerWidget)
 *   - countdown: countdowns.<key>.state / .endTs / .remainingMs — commands go to .cmd
 * Entries in a PIN-protected view show no name and no controls; a timer whose
 * widget was never shown is listed greyed out — the adapter does not know it yet.
 *
 * Besides them: scripts released in this widget (options.scripts) with an on/off
 * switch, and — with allowAdd — timers and countdowns created right here, without a
 * widget on a tab (config.automations, AutomationItemEditor).
 *
 * The widgets stay as they are; this one bundles them.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    ArrowRight,
    Ban,
    Check,
    Clock,
    Hand,
    Hourglass,
    Lock,
    MoreHorizontal,
    Pencil,
    Pause,
    PauseCircle,
    Play,
    Plus,
    ScrollText,
    Square,
    Workflow,
    type LucideIcon,
} from 'lucide-react';
import { runGuarded, useWidgetPinGate } from '../../hooks/widgetPinGate';
import {
    getStateDirect,
    sendToDirect,
    setStateDirect,
    subscribeStateDirect,
    useIoBroker,
} from '../../hooks/useIoBroker';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { useContentAutoHeight } from '../../hooks/useContentAutoHeight';
import { useWidgetWriteLock } from '../../hooks/widgetWriteLock';
import { useConnectionStore } from '../../store/connectionStore';
import { useT, type TranslationKey } from '../../i18n';
import type { WidgetConfig, WidgetProps } from '../../types';
import { NS } from '../../utils/namespace';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { formatCountdown } from '../../utils/countdownFormat';
import {
    formatRun,
    formatRunShort,
    formatRunTime,
    isManualOverride,
    latestRun,
    parseTimerRun,
    summarizeTargets,
    type TargetMeta,
    type TimerRun,
} from '../../utils/timerStatus';
import { useTimerTargetMetas } from '../../hooks/useTimerTargetMeta';
import {
    AUTOMATION_KINDS,
    enabledValue,
    groupItems,
    hasSkip,
    itemTitle,
    liveIds,
    locationText,
    parseRegistry,
    pauseTs,
    skipValueOf,
    tabRoute,
    type AutomationFilter,
    type AutomationGroupBy,
    type AutomationItem,
    type AutomationKind,
} from '../../utils/automationRegistry';
import { countdownStateId } from '../../utils/publishCountdown';
import { AutomationPauseDialog } from './AutomationPauseDialog';
import { AutomationItemEditor } from './AutomationItemEditor';
import { parseReleasedScripts } from '../config/AutomationScriptPicker';
import { FREE_ITEMS_STATE, newFreeItem, readFreeItems, type FreeItemType } from '../../utils/automationFreeItems';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { scalePx, useScaledPx, useUiScale } from '../../contexts/UiScaleContext';

type LiveMap = ReturnType<typeof useTemplateStates>;

const REGISTRY_ID = `${NS}.automations.registry`;
/** Pause of all timers (#1096 phase 2), main.js _setAutomationPause. */
const PAUSE_ALL_ID = `${NS}.automations.pauseAll`;
const PAUSE_UNTIL_ID = `${NS}.automations.pauseUntil`;
/** Released scripts "pause all" stopped (#1096 phase 3). */
const PAUSE_SNAPSHOT_ID = `${NS}.automations.pauseSnapshot`;
const KIND_ICON: Record<AutomationKind, LucideIcon> = { timer: Clock, countdown: Hourglass, script: ScrollText };
/** Added by the +5 min button of a countdown, in seconds. */
const EXTEND_SECONDS = 300;

/** The registry state, read and followed. undefined = not read yet. */
function useRegistry(connected: boolean): AutomationItem[] | undefined {
    const [raw, setRaw] = useState<unknown>(undefined);
    useEffect(() => {
        // Also before the socket is up: the screenshot harness answers from its cache.
        let cancelled = false;
        void getStateDirect(REGISTRY_ID).then((st) => {
            if (!cancelled) setRaw(st ? st.val : null);
        });
        const unsub = subscribeStateDirect(REGISTRY_ID, (st) => {
            if (!cancelled) setRaw(st ? st.val : null);
        });
        return () => {
            cancelled = true;
            unsub();
        };
    }, [connected]);
    return useMemo(() => (raw === undefined ? undefined : parseRegistry(raw)), [raw]);
}

/** Countdown phase and remaining time at `now`, as CountdownWidget derives them. */
function countdownView(live: LiveMap, key: string, now: number): { phase: string; remainingMs: number } {
    const num = (sub: string) => Number(live[countdownStateId(key, sub as 'state')]?.val) || 0;
    const phase = String(live[countdownStateId(key, 'state')]?.val ?? 'unknown') || 'unknown';
    const endTs = num('endTs');
    if (phase === 'running') return { phase, remainingMs: Math.max(0, endTs - now) };
    if (phase === 'paused') return { phase, remainingMs: num('remainingMs') };
    if (phase === 'idle') return { phase, remainingMs: num('remainingMs') || num('durationMs') };
    return { phase, remainingMs: 0 };
}

export function AutomationWidget({ config, editMode }: WidgetProps) {
    const t = useT();
    const navigate = useNavigate();
    const writeLocked = useWidgetWriteLock();
    const pinGate = useWidgetPinGate();
    const { connected } = useIoBroker();
    const clientId = useConnectionStore((s) => s.clientId);
    const uiScale = useUiScale();
    const o = config.options ?? {};
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const titleAlign = (o.titleAlign as 'left' | 'center' | 'right') ?? 'left';
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const Icon = getWidgetIcon((o.icon as string) ?? 'Workflow', Workflow);
    const kinds = useMemo(() => {
        const stored = (o.kinds as AutomationKind[] | undefined) ?? [];
        const k = Array.isArray(stored) ? stored.filter((x): x is AutomationKind => AUTOMATION_KINDS.includes(x)) : [];
        return k.length ? k : [...AUTOMATION_KINDS];
    }, [o.kinds]);
    const groupBy = ((o.groupBy as AutomationGroupBy | undefined) ?? 'kind') as AutomationGroupBy;
    const showFilter = o.showFilter !== false;
    const showLocation = o.showLocation !== false;
    const showUnpublished = o.showUnpublished !== false;
    // Optional fields of a row (#1122), all on by default — as in the timer widget.
    const showKindIcon = o.showKindIcon !== false;
    const showTargetState = o.showTargetState !== false;
    const showLastRun = o.showLastRun !== false;
    const showNextRun = o.showNextRun !== false;
    const showRunReason = o.showRunReason !== false;
    const allowPause = o.allowPause !== false;
    const allowAdd = o.allowAdd === true;
    // Scripts are released per widget; the registry holds those of every widget.
    const ownScripts = useMemo(
        () => new Map(parseReleasedScripts(o.scripts).map((s) => [s.id, (s.name ?? '').trim()])),
        [o.scripts],
    );
    const filterMode = (o.filterMode as AutomationFilter | undefined) ?? 'all';
    const defaultFilter: AutomationFilter = filterMode === 'active' ? 'active' : 'all';
    const [filter, setFilter] = useState<AutomationFilter>(defaultFilter);
    useEffect(() => setFilter(defaultFilter), [defaultFilter]);
    const { fit: autoHeight, measureRef } = useContentAutoHeight(config);
    const rootRef = useCallback((el: HTMLDivElement | null) => measureRef(el), [measureRef]);

    const registry = useRegistry(connected);
    const all = useMemo(
        () =>
            (registry ?? [])
                .filter(
                    (it) =>
                        kinds.includes(it.kind) &&
                        (showUnpublished || it.published) &&
                        (it.kind !== 'script' || ownScripts.has(it.key)),
                )
                .map((it) =>
                    it.kind === 'script' && ownScripts.get(it.key) ? { ...it, title: ownScripts.get(it.key)! } : it,
                ),
        [registry, kinds, showUnpublished, ownScripts],
    );
    const ids = useMemo(
        () => [
            PAUSE_ALL_ID,
            PAUSE_UNTIL_ID,
            PAUSE_SNAPSHOT_ID,
            ...all.flatMap((it) => liveIds(NS, it, { targetState: showTargetState, lastRun: showLastRun })),
        ],
        [all, showTargetState, showLastRun],
    );
    const live = useTemplateStates(ids);
    // Unit and value labels of each entry's main target: "21 °C" / "Komfort" instead of a bare number.
    const metas = useTimerTargetMetas(
        showTargetState || showLastRun || showNextRun
            ? all.filter((it) => it.kind !== 'script' && it.published && !it.protected).map((it) => it.targets[0] ?? '')
            : [],
    );

    // A running countdown counts down once a second; nothing else needs a clock.
    const anyRunning = all.some(
        (it) => it.kind === 'countdown' && live[countdownStateId(it.key, 'state')]?.val === 'running',
    );
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!anyRunning) return;
        const h = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(h);
    }, [anyRunning]);

    // Pause (#1096 phase 2): all timers until pauseUntil (0 = until resumed), or one timer.
    const globalPaused = live[PAUSE_ALL_ID]?.val === true;
    const globalUntil = globalPaused ? pauseTs(live[PAUSE_UNTIL_ID]?.val, now) : 0;
    const pausedScripts = useMemo(() => {
        try {
            const v = JSON.parse(String(live[PAUSE_SNAPSHOT_ID]?.val ?? '[]')) as unknown;
            return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
        } catch {
            return new Set<string>();
        }
    }, [live]);
    const timerIds = (key: string) => ({
        enabled: `${NS}.timers.${key}.enabled`,
        nextRun: `${NS}.timers.${key}.nextRun`,
        pausedUntil: `${NS}.timers.${key}.pausedUntil`,
        skipNext: `${NS}.timers.${key}.skipNext`,
        lastRun: `${NS}.timers.${key}.lastRun`,
        lastSkip: `${NS}.timers.${key}.lastSkip`,
    });
    /** End of a timer's pause in ms, Infinity = until resumed, 0 = not paused. */
    const pausedEnd = (key: string): number => {
        const own = pauseTs(live[timerIds(key).pausedUntil]?.val, now);
        const global = globalPaused ? globalUntil || Infinity : 0;
        return Math.max(own, global);
    };
    const isActive = (it: AutomationItem): boolean => {
        // A protected entry counts too: only its name and controls are hidden.
        if (!it.published) return false;
        if (it.kind === 'timer') return enabledValue(live[timerIds(it.key).enabled]?.val) && !pausedEnd(it.key);
        if (it.kind === 'script') return live[it.key]?.val === true;
        const phase = countdownView(live, it.key, now).phase;
        return phase === 'running' || phase === 'paused';
    };
    const shown = filter === 'active' ? all.filter(isActive) : all;
    const groups = groupItems(shown, groupBy, {
        kind: {
            timer: t('automation.kind.timer'),
            countdown: t('automation.kind.countdown'),
            script: t('automation.kind.script'),
        },
        free: t('automation.free'),
        none: groupBy === 'room' ? t('automation.noRoom') : t('automation.noPlace'),
        popup: t('automation.popup'),
        untitled: t('automation.untitled'),
    });

    const interactive = !editMode && !writeLocked;
    const toggleTimer = (it: AutomationItem, next: boolean) => {
        if (!interactive) return;
        if (it.kind === 'script') {
            // Through the backend like the Skript-Status widget: it checks the id is a script.
            runGuarded(pinGate, it.key, () => void sendToDirect(NS, 'setScriptEnabled', { id: it.key, enabled: next }));
            return;
        }
        const id = `${NS}.timers.${it.key}.enabled`;
        runGuarded(pinGate, id, () => setStateDirect(id, next, false));
    };
    const countdownCmd = (it: AutomationItem, cmd: string) => {
        if (!interactive) return;
        const id = countdownStateId(it.key, 'cmd');
        const starts = cmd === 'start' || cmd === 'resume' || cmd === 'toggle';
        runGuarded(pinGate, id, () =>
            setStateDirect(id, starts && clientId ? JSON.stringify({ cmd, client: clientId }) : cmd, false),
        );
    };
    const write = (id: string, val: boolean | number | string) => {
        if (!interactive) return;
        runGuarded(pinGate, id, () => setStateDirect(id, val, false));
    };
    const pauseAll = (until: number) => {
        // A time ends the pause by itself; without one it holds until "Fortsetzen".
        if (until) write(PAUSE_UNTIL_ID, until);
        else {
            write(PAUSE_UNTIL_ID, 0);
            write(PAUSE_ALL_ID, true);
        }
    };
    const [dialog, setDialog] = useState<{ item: AutomationItem } | 'all' | null>(null);
    const untilText = (end: number) =>
        end === Infinity
            ? t('automation.pausedIndefinite')
            : t('automation.pausedUntil', { time: formatRunTime(end, Date.now(), t) });
    const hasTimers = all.some((it) => it.kind !== 'countdown' && it.published && !it.protected);

    // Timers and countdowns without a widget on a tab (allowAdd): created and edited here.
    const [editing, setEditing] = useState<WidgetConfig | null>(null);
    const [addMenu, setAddMenu] = useState(false);
    const canEdit = allowAdd && interactive;
    const addItem = (type: FreeItemType) => {
        setAddMenu(false);
        if (!canEdit) return;
        runGuarded(pinGate, FREE_ITEMS_STATE, () =>
            setEditing(newFreeItem(type, t(type === 'timer' ? 'automation.new.timer' : 'automation.new.countdown'))),
        );
    };
    const editItem = (it: AutomationItem) => {
        const id = it.location?.widgetId;
        if (!canEdit || !id) return;
        runGuarded(pinGate, FREE_ITEMS_STATE, () => {
            void readFreeItems().then((items) => {
                const w = items.find((x) => x.id === id);
                if (w) setEditing(w);
            });
        });
    };

    const goTo = (it: AutomationItem) => {
        const route = tabRoute(it.location);
        if (route && !editMode) navigate(route);
    };

    const header = (
        <HeaderGroup>
            {(showTitle || showIcon) && (
                <TitleRow align={titleAlign} className="flex items-center gap-2 shrink-0">
                    {showIcon && (
                        <Icon
                            size={iconSize}
                            style={{ '--aura-icon-color': 'var(--accent)' }}
                            className="aura-widget-icon shrink-0"
                        />
                    )}
                    {showTitle && (
                        <p
                            className="aura-widget-title text-xs flex-1 min-w-0 truncate"
                            style={{
                                '--aura-title-color': 'var(--text-secondary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title || t('automation.title')}
                        </p>
                    )}
                    <HeaderSlotsInline />
                </TitleRow>
            )}
            <HeaderSlotsRow2 />
        </HeaderGroup>
    );

    const chip = (value: AutomationFilter, label: string) => (
        <button
            key={value}
            onClick={() => setFilter(value)}
            className="text-xs px-2 py-0.5 rounded-full"
            style={{
                background: filter === value ? 'var(--accent)' : 'var(--app-bg)',
                color: filter === value ? 'var(--accent-contrast, #fff)' : 'var(--text-secondary)',
                border: `1px solid ${filter === value ? 'var(--accent)' : 'var(--app-border)'}`,
            }}
            data-testid={`automation-filter-${value}`}
        >
            {label}
        </button>
    );

    const switchButton = (it: AutomationItem, on: boolean) => (
        <button
            role="switch"
            aria-checked={on}
            aria-label={on ? t('automation.disable') : t('automation.enable')}
            title={on ? t('automation.disable') : t('automation.enable')}
            disabled={!interactive}
            onClick={(e) => {
                e.stopPropagation();
                toggleTimer(it, !on);
            }}
            className="relative shrink-0 rounded-full transition-colors"
            style={{
                width: scalePx(36, uiScale),
                height: scalePx(20, uiScale),
                background: on ? 'var(--accent-green)' : 'var(--app-border)',
                cursor: interactive ? 'pointer' : 'default',
            }}
            data-testid="automation-switch"
        >
            <span
                className="absolute top-0.5 rounded-full transition-all"
                style={{
                    width: scalePx(16, uiScale),
                    height: scalePx(16, uiScale),
                    left: on ? `calc(100% - ${scalePx(18, uiScale)}px)` : 2,
                    background: '#fff',
                }}
            />
        </button>
    );

    const iconButton = (label: string, onClick: () => void, children: React.ReactNode, testId: string) => (
        <button
            title={label}
            aria-label={label}
            disabled={!interactive}
            onClick={(e) => {
                e.stopPropagation();
                onClick();
            }}
            className="shrink-0 p-1 rounded-md hover:opacity-70 disabled:opacity-40"
            style={{ color: 'var(--text-secondary)' }}
            data-testid={testId}
        >
            {children}
        </button>
    );

    const runText = (run: TimerRun, meta: TargetMeta | undefined) =>
        showRunReason ? formatRun(run, meta, now, t) : formatRunShort(run, meta, now, t);
    const s10 = scalePx(10, uiScale);
    /** One piece of the second line: icon + truncating text. */
    const runPart = (key: string, icon: React.ReactNode, text: string, title: string) => (
        <span key={key} className="inline-flex items-center gap-0.5 min-w-0 shrink" title={title} data-testid={key}>
            {icon}
            <span className="truncate">{text}</span>
        </span>
    );
    /** What the switched datapoint holds now (#1122): dot + "Ein" / "Aus" / value, a hand when set by hand. */
    const targetChip = (it: AutomationItem, meta: TargetMeta | undefined): React.ReactNode => {
        if (!showTargetState || !it.published || it.protected || it.kind === 'script' || !it.targets.length)
            return null;
        const values = it.targets.map((id) => live[id]?.val);
        if (!values.some((v) => v !== undefined && v !== null)) return null;
        const sum = summarizeTargets(values, meta, t);
        if (!sum) return null;
        const primary = it.targets[0];
        const manual =
            it.kind === 'timer' &&
            isManualOverride(parseTimerRun(live[timerIds(it.key).lastRun]?.val), live[primary]?.val, live[primary]?.lc);
        return (
            <span
                className="aura-automation-state inline-flex items-center gap-1 text-xs shrink min-w-0 max-w-[35%]"
                data-state={sum.kind}
                title={it.targets.join('\n')}
                data-testid="automation-target-state"
            >
                <span
                    className="rounded-full shrink-0"
                    style={{
                        width: scalePx(8, uiScale),
                        height: scalePx(8, uiScale),
                        background:
                            sum.kind === 'on'
                                ? 'var(--accent-green)'
                                : sum.kind === 'other'
                                  ? 'var(--accent)'
                                  : 'var(--text-secondary)',
                        opacity: sum.kind === 'off' || sum.kind === 'unknown' ? 0.5 : 1,
                    }}
                />
                <span
                    className="truncate"
                    style={{ color: sum.kind === 'on' ? 'var(--accent-green)' : 'var(--text-secondary)' }}
                >
                    {sum.text}
                </span>
                {manual && (
                    <Hand
                        size={s10}
                        className="shrink-0"
                        style={{ color: 'var(--accent-yellow, var(--accent))' }}
                        aria-label={t('timer.manual')}
                    />
                )}
            </span>
        );
    };

    const row = (it: AutomationItem) => {
        const KindIcon = it.protected ? Lock : KIND_ICON[it.kind];
        const place = showLocation ? locationText(it.location, t('automation.popup'), t('automation.free')) : '';
        const route = tabRoute(it.location);
        const meta = it.protected ? undefined : metas[it.targets[0] ?? ''];
        let sub = '';
        /** Last / next switching of a timer (#1122), in place of `sub`. */
        const parts: React.ReactNode[] = [];
        let control: React.ReactNode = null;
        let on = false;
        if (!it.published) {
            sub = it.kind === 'script' ? t('automation.scriptMissing') : t('automation.unpublished');
        } else if (it.kind === 'script') {
            const running = live[it.key]?.val === true;
            on = running;
            sub =
                globalPaused && pausedScripts.has(it.key)
                    ? untilText(globalUntil || Infinity)
                    : running
                      ? t('automation.scriptRunning')
                      : t('automation.scriptStopped');
            if (!it.protected) control = switchButton(it, running);
        } else if (it.kind === 'timer') {
            const tid = timerIds(it.key);
            const enabled = enabledValue(live[tid.enabled]?.val);
            const end = enabled ? pausedEnd(it.key) : 0;
            on = enabled && !end;
            const next = on && showNextRun ? parseTimerRun(live[tid.nextRun]?.val) : null;
            const skipped = hasSkip(live[tid.skipNext]?.val);
            // Last switching: what the adapter wrote, or the event its condition left out (#1107).
            const last = showLastRun
                ? latestRun(parseTimerRun(live[tid.lastRun]?.val), parseTimerRun(live[tid.lastSkip]?.val))
                : null;
            if (last) {
                const text = runText(last, meta);
                const LastIcon = last.source === 'skipped' ? (last.waitUntil ? Hourglass : Ban) : Check;
                parts.push(
                    runPart(
                        'automation-last',
                        <LastIcon
                            size={s10}
                            className="shrink-0"
                            style={{
                                color: last.source === 'skipped' ? 'var(--text-secondary)' : 'var(--accent-green)',
                            }}
                        />,
                        text,
                        t('timer.lastWith', { text }),
                    ),
                );
            }
            if (!enabled)
                parts.push(
                    <span key="off" className="shrink-0">
                        {t('automation.off')}
                    </span>,
                );
            else if (end)
                parts.push(
                    <span key="paused" className="min-w-0 truncate">
                        {untilText(end)}
                    </span>,
                );
            else if (next) {
                const text = runText(next, meta) + (skipped ? ` · ${t('automation.oneSkipped')}` : '');
                parts.push(
                    runPart(
                        'automation-next',
                        <ArrowRight size={s10} className="shrink-0" style={{ color: 'var(--accent)' }} />,
                        text,
                        t('timer.nextWith', { text }),
                    ),
                );
            } else if (showNextRun)
                parts.push(
                    <span key="none" className="min-w-0 truncate">
                        {t('automation.noNext')}
                    </span>,
                );
            if (!it.protected)
                control = (
                    <span className="flex items-center gap-1 shrink-0">
                        {allowPause &&
                            enabled &&
                            iconButton(
                                t('automation.more'),
                                () => setDialog({ item: it }),
                                <MoreHorizontal size={scalePx(16, uiScale)} />,
                                'automation-more',
                            )}
                        {switchButton(it, enabled)}
                    </span>
                );
        } else {
            const cd = countdownView(live, it.key, now);
            on = cd.phase === 'running' || cd.phase === 'paused';
            const stateLabel = t(`countdown.state.${cd.phase}` as TranslationKey);
            sub =
                cd.phase === 'running' || cd.phase === 'paused'
                    ? `${stateLabel} · ${formatCountdown(cd.remainingMs)}`
                    : stateLabel;
            if (!it.protected && cd.phase !== 'unknown') {
                const s = scalePx(14, uiScale);
                control = (
                    <span className="flex items-center gap-0.5 shrink-0">
                        {on &&
                            iconButton(
                                t('automation.extend'),
                                () => countdownCmd(it, `+${EXTEND_SECONDS}`),
                                <Plus size={s} />,
                                'automation-cd-extend',
                            )}
                        {iconButton(
                            cd.phase === 'running'
                                ? t('countdown.pause')
                                : cd.phase === 'paused'
                                  ? t('countdown.resume')
                                  : t('countdown.start'),
                            () =>
                                countdownCmd(
                                    it,
                                    cd.phase === 'running' ? 'pause' : cd.phase === 'paused' ? 'resume' : 'start',
                                ),
                            cd.phase === 'running' ? (
                                <Pause size={s} fill="currentColor" />
                            ) : (
                                <Play size={s} fill="currentColor" />
                            ),
                            'automation-cd-primary',
                        )}
                        {on &&
                            iconButton(
                                t('countdown.stop'),
                                () => countdownCmd(it, 'stop'),
                                <Square size={s} fill="currentColor" />,
                                'automation-cd-stop',
                            )}
                    </span>
                );
            }
        }
        const title = it.protected ? t('automation.protected') : itemTitle(it, t('automation.untitled'));
        return (
            <div
                key={`${it.kind}:${it.key}`}
                className="aura-automation-row flex items-center gap-2 rounded-lg px-2 py-1.5"
                style={{
                    background: 'var(--app-bg)',
                    border: '1px solid var(--app-border)',
                    opacity: it.published ? 1 : 0.55,
                }}
                data-kind={it.kind}
                data-active={on || undefined}
                data-published={it.published ? undefined : 'false'}
                data-testid="automation-row"
            >
                {(showKindIcon || it.protected) && (
                    <KindIcon
                        size={scalePx(16, uiScale)}
                        className="shrink-0"
                        style={{ color: on ? 'var(--accent)' : 'var(--text-secondary)' }}
                    />
                )}
                <div className="flex-1 min-w-0">
                    <div className="text-sm leading-tight truncate" style={{ color: 'var(--text-primary)' }}>
                        {title}
                    </div>
                    {(sub || parts.length > 0 || place) && (
                        <div
                            className="aura-automation-sub text-xs leading-tight flex items-center gap-2 min-w-0 overflow-hidden whitespace-nowrap"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            {sub && <span className="min-w-0 truncate">{sub}</span>}
                            {parts}
                            {place && (
                                // The place stays readable: the switching texts give way first.
                                <span className="shrink-0 max-w-[45%] truncate">
                                    {(sub || parts.length > 0) && '· '}
                                    {route && !editMode ? (
                                        <button
                                            onClick={() => goTo(it)}
                                            className="underline decoration-dotted hover:opacity-70"
                                            title={t('automation.goTo')}
                                            data-testid="automation-goto"
                                        >
                                            {place}
                                        </button>
                                    ) : (
                                        <span>{place}</span>
                                    )}
                                </span>
                            )}
                        </div>
                    )}
                </div>
                {targetChip(it, meta)}
                {canEdit &&
                    it.location?.free &&
                    it.kind !== 'script' &&
                    !it.protected &&
                    iconButton(
                        t('automation.edit'),
                        () => editItem(it),
                        <Pencil size={scalePx(14, uiScale)} />,
                        'automation-edit',
                    )}
                {control}
            </div>
        );
    };

    let body: React.ReactNode;
    if (registry === undefined) {
        body = connected ? null : (
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {t('automation.notConnected')}
            </p>
        );
    } else {
        body = (
            <>
                {globalPaused && (
                    <div
                        className="flex items-center gap-2 text-xs px-2 py-1.5 rounded-lg shrink-0"
                        style={{ background: '#f59e0b22', border: '1px solid #f59e0b55', color: 'var(--text-primary)' }}
                        data-testid="automation-paused-banner"
                    >
                        <PauseCircle size={scalePx(14, uiScale)} className="shrink-0" style={{ color: '#f59e0b' }} />
                        <span className="flex-1 min-w-0">
                            {globalUntil
                                ? t('automation.allPausedUntil', { time: formatRunTime(globalUntil, Date.now(), t) })
                                : t('automation.allPausedIndefinite')}
                        </span>
                        <button
                            onClick={() => write(PAUSE_ALL_ID, false)}
                            disabled={!interactive}
                            className="shrink-0 px-2 py-0.5 rounded-md hover:opacity-80 disabled:opacity-40"
                            style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)' }}
                            data-testid="automation-resume-all"
                        >
                            {t('automation.resume')}
                        </button>
                    </div>
                )}
                {((showFilter && all.length > 0) || (allowPause && hasTimers && !globalPaused) || allowAdd) && (
                    <div className="flex gap-1 shrink-0 flex-wrap items-center">
                        {showFilter && all.length > 0 && (
                            <>
                                {chip('all', t('automation.filter.all', { n: all.length }))}
                                {chip('active', t('automation.filter.active', { n: all.filter(isActive).length }))}
                            </>
                        )}
                        {allowPause && hasTimers && !globalPaused && (
                            <button
                                onClick={() => interactive && setDialog('all')}
                                disabled={!interactive}
                                className="ml-auto flex items-center gap-1 text-xs px-2 py-0.5 rounded-full hover:opacity-80 disabled:opacity-40"
                                style={{
                                    background: 'var(--app-bg)',
                                    color: 'var(--text-secondary)',
                                    border: '1px solid var(--app-border)',
                                }}
                                data-testid="automation-pause-all"
                            >
                                <PauseCircle size={scalePx(12, uiScale)} />
                                {t('automation.pauseAll')}
                            </button>
                        )}
                        {allowAdd &&
                            (addMenu ? (
                                <span
                                    className={`flex items-center gap-1 ${allowPause && hasTimers && !globalPaused ? '' : 'ml-auto'}`}
                                >
                                    {(['timer', 'countdown'] as const).map((type) => (
                                        <button
                                            key={type}
                                            onClick={() => addItem(type)}
                                            className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full hover:opacity-80"
                                            style={{
                                                background: 'var(--accent)',
                                                color: 'var(--accent-contrast, #fff)',
                                                border: '1px solid var(--accent)',
                                            }}
                                            data-testid={`automation-add-${type}`}
                                        >
                                            {type === 'timer' ? (
                                                <Clock size={scalePx(12, uiScale)} />
                                            ) : (
                                                <Hourglass size={scalePx(12, uiScale)} />
                                            )}
                                            {t(type === 'timer' ? 'automation.new.timer' : 'automation.new.countdown')}
                                        </button>
                                    ))}
                                </span>
                            ) : (
                                <button
                                    onClick={() => canEdit && setAddMenu(true)}
                                    disabled={!canEdit}
                                    title={t('automation.add')}
                                    aria-label={t('automation.add')}
                                    className={`${allowPause && hasTimers && !globalPaused ? '' : 'ml-auto'} flex items-center text-xs px-1.5 py-0.5 rounded-full hover:opacity-80 disabled:opacity-40`}
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-secondary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                    data-testid="automation-add"
                                >
                                    <Plus size={scalePx(12, uiScale)} />
                                </button>
                            ))}
                    </div>
                )}
                <div
                    className={`flex flex-col gap-1 ${autoHeight ? '' : 'flex-1 min-h-0 overflow-y-auto'}`}
                    data-testid="automation-list"
                >
                    {groups.length === 0 && (
                        <p className="text-xs px-1" style={{ color: 'var(--text-secondary)' }}>
                            {all.length === 0 ? t('automation.empty') : t('automation.emptyActive')}
                        </p>
                    )}
                    {groups.map((g) => (
                        <div key={g.key} className="flex flex-col gap-1" data-testid="automation-group">
                            {g.label && (
                                <div
                                    className="text-xs font-medium px-1 pt-1"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {g.label}
                                </div>
                            )}
                            {g.items.map(row)}
                        </div>
                    ))}
                </div>
            </>
        );
    }

    return (
        <div
            ref={rootRef}
            className={`aura-widget-row w-full flex flex-col gap-2 ${autoHeight ? '' : 'h-full overflow-hidden'}`}
        >
            {header}
            {body}
            {editing && <AutomationItemEditor initial={editing} onClose={() => setEditing(null)} />}
            {dialog === 'all' && (
                <AutomationPauseDialog
                    title={t('automation.pauseAllTitle')}
                    subtitle={t('automation.pauseAllHint')}
                    allowIndefinite
                    onPause={pauseAll}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog &&
                dialog !== 'all' &&
                (() => {
                    const it = dialog.item;
                    const tid = timerIds(it.key);
                    const next = parseTimerRun(live[tid.nextRun]?.val);
                    const skipVal = skipValueOf(next);
                    const skipped = hasSkip(live[tid.skipNext]?.val);
                    const ownUntil = pauseTs(live[tid.pausedUntil]?.val, Date.now());
                    const actions = [
                        ...(skipped
                            ? [
                                  {
                                      label: t('automation.unskip'),
                                      onClick: () => write(tid.skipNext, ''),
                                      testId: 'automation-unskip',
                                  },
                              ]
                            : skipVal && !ownUntil && !globalPaused
                              ? [
                                    {
                                        label: t('automation.skipNext'),
                                        hint: next ? formatRunShort(next, undefined, Date.now(), t) : undefined,
                                        onClick: () => write(tid.skipNext, skipVal),
                                        testId: 'automation-skip',
                                    },
                                ]
                              : []),
                        ...(ownUntil
                            ? [
                                  {
                                      label: t('automation.endPause'),
                                      hint: untilText(ownUntil),
                                      onClick: () => write(tid.pausedUntil, 0),
                                      testId: 'automation-end-pause',
                                  },
                              ]
                            : []),
                    ];
                    return (
                        <AutomationPauseDialog
                            title={itemTitle(it, t('automation.untitled'))}
                            actions={actions}
                            onPause={(until) => write(tid.pausedUntil, until)}
                            onClose={() => setDialog(null)}
                        />
                    );
                })()}
        </div>
    );
}
