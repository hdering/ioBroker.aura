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
 * The widgets stay as they are; this one bundles them.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Hourglass, Lock, Pause, Play, Plus, Square, Workflow, type LucideIcon } from 'lucide-react';
import { runGuarded, useWidgetPinGate } from '../../hooks/widgetPinGate';
import { getStateDirect, setStateDirect, subscribeStateDirect, useIoBroker } from '../../hooks/useIoBroker';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { useContentAutoHeight } from '../../hooks/useContentAutoHeight';
import { useWidgetWriteLock } from '../../hooks/widgetWriteLock';
import { useConnectionStore } from '../../store/connectionStore';
import { useT, type TranslationKey } from '../../i18n';
import type { WidgetProps } from '../../types';
import { NS } from '../../utils/namespace';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { formatCountdown } from '../../utils/countdownFormat';
import { formatRunShort, parseTimerRun } from '../../utils/timerStatus';
import {
    AUTOMATION_KINDS,
    enabledValue,
    groupItems,
    itemTitle,
    liveIds,
    locationText,
    parseRegistry,
    tabRoute,
    type AutomationFilter,
    type AutomationGroupBy,
    type AutomationItem,
    type AutomationKind,
} from '../../utils/automationRegistry';
import { countdownStateId } from '../../utils/publishCountdown';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { scalePx, useScaledPx, useUiScale } from '../../contexts/UiScaleContext';

type LiveMap = ReturnType<typeof useTemplateStates>;

const REGISTRY_ID = `${NS}.automations.registry`;
const KIND_ICON: Record<AutomationKind, LucideIcon> = { timer: Clock, countdown: Hourglass };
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
    const filterMode = (o.filterMode as AutomationFilter | undefined) ?? 'all';
    const defaultFilter: AutomationFilter = filterMode === 'active' ? 'active' : 'all';
    const [filter, setFilter] = useState<AutomationFilter>(defaultFilter);
    useEffect(() => setFilter(defaultFilter), [defaultFilter]);
    const { fit: autoHeight, measureRef } = useContentAutoHeight(config);
    const rootRef = useCallback((el: HTMLDivElement | null) => measureRef(el), [measureRef]);

    const registry = useRegistry(connected);
    const all = useMemo(
        () => (registry ?? []).filter((it) => kinds.includes(it.kind) && (showUnpublished || it.published)),
        [registry, kinds, showUnpublished],
    );
    const ids = useMemo(() => all.flatMap((it) => liveIds(NS, it)), [all]);
    const live = useTemplateStates(ids);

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

    const isActive = (it: AutomationItem): boolean => {
        // A protected entry counts too: only its name and controls are hidden.
        if (!it.published) return false;
        if (it.kind === 'timer') return enabledValue(live[`${NS}.timers.${it.key}.enabled`]?.val);
        const phase = countdownView(live, it.key, now).phase;
        return phase === 'running' || phase === 'paused';
    };
    const shown = filter === 'active' ? all.filter(isActive) : all;
    const groups = groupItems(shown, groupBy, {
        kind: { timer: t('automation.kind.timer'), countdown: t('automation.kind.countdown') },
        none: groupBy === 'room' ? t('automation.noRoom') : t('automation.noPlace'),
        popup: t('automation.popup'),
        untitled: t('automation.untitled'),
    });

    const interactive = !editMode && !writeLocked;
    const toggleTimer = (it: AutomationItem, next: boolean) => {
        if (!interactive) return;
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

    const row = (it: AutomationItem) => {
        const KindIcon = it.protected ? Lock : KIND_ICON[it.kind];
        const place = showLocation ? locationText(it.location, t('automation.popup')) : '';
        const route = tabRoute(it.location);
        let sub = '';
        let control: React.ReactNode = null;
        let on = false;
        if (!it.published) {
            sub = t('automation.unpublished');
        } else if (it.kind === 'timer') {
            on = enabledValue(live[`${NS}.timers.${it.key}.enabled`]?.val);
            const next = on ? parseTimerRun(live[`${NS}.timers.${it.key}.nextRun`]?.val) : null;
            sub = !on
                ? t('automation.off')
                : next
                  ? t('automation.next', { text: formatRunShort(next, undefined, now, t) })
                  : t('automation.noNext');
            if (!it.protected) control = switchButton(it, on);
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
                <KindIcon
                    size={scalePx(16, uiScale)}
                    className="shrink-0"
                    style={{ color: on ? 'var(--accent)' : 'var(--text-secondary)' }}
                />
                <div className="flex-1 min-w-0">
                    <div className="text-sm leading-tight truncate" style={{ color: 'var(--text-primary)' }}>
                        {title}
                    </div>
                    <div className="text-xs leading-tight truncate" style={{ color: 'var(--text-secondary)' }}>
                        {sub}
                        {place && (
                            <>
                                {' · '}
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
                            </>
                        )}
                    </div>
                </div>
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
                {showFilter && all.length > 0 && (
                    <div className="flex gap-1 shrink-0 flex-wrap">
                        {chip('all', t('automation.filter.all', { n: all.length }))}
                        {chip('active', t('automation.filter.active', { n: all.filter(isActive).length }))}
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
        </div>
    );
}
