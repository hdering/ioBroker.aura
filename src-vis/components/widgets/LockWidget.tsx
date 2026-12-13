/**
 * LockWidget — door lock (#1092): big state, lock / unlock / open, optional
 * confirmation per action, "last action" line, protocol popup (nuki-extended `logs`,
 * LockLogModal). Value mapping and write targets come
 * from utils/lock.ts; battery, reachability and door contact are the shared status
 * datapoints every widget has (StatusBadges).
 *
 * Layouts: default (state row + buttons), card ("Groß": big centred state symbol that
 * fills the free space), compact (one row). Button highlight (actionHighlight): the
 * button of the current state, the actions that change the state, or none; openButtonColor
 * paints "Öffnen" in a fixed warning colour.
 *
 * Writes are marked as PIN actions 'lock' / 'unlock' / 'open', so "Bedienung schützen"
 * can guard opening only.
 */
import { useEffect, useMemo, useState } from 'react';
import { DoorOpen, HelpCircle, History, Loader2, Lock, LockOpen, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useT } from '../../i18n';
import type { TranslationKey } from '../../i18n';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useIoBroker } from '../../hooks/useIoBroker';
import { asPinAction } from '../../hooks/widgetPinGate';
import { useConfirmGate } from '../../hooks/useConfirmAction';
import type { WidgetProps } from '../../types';
import { valueHidden, valueTextOverride } from '../../utils/conditionSet';
import { contentPositionClass } from '../../utils/widgetUtils';
import { formatLastChange } from '../../utils/formatLastChange';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { readCommonStates } from '../../utils/commonStates';
import {
    LOCK_STATE_DEFAULTS,
    lastActionText,
    lockReadMap,
    lockWriteFor,
    matchesList,
    parseLockLog,
    resolveLockState,
    toggleActionFor,
    type LockAction,
    type LockState,
} from '../../utils/lock';
import { StatusBadges, WINDOW_OPEN_DEFAULT } from './StatusBadges';
import { ConfirmOverlay } from './ConfirmOverlay';
import { LOG_ACTION_LOOK, LockLogModal, logWho } from './LockLogModal';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';

/** How long a sent command shows "moving" while the state datapoint has not changed yet. */
const PENDING_MS = 30_000;

const STATE_LOOK: Record<LockState, { Icon: LucideIcon; color: string; label: TranslationKey }> = {
    locked: { Icon: Lock, color: LOCK_STATE_DEFAULTS.locked.color, label: 'lock.state.locked' },
    unlocked: { Icon: LockOpen, color: LOCK_STATE_DEFAULTS.unlocked.color, label: 'lock.state.unlocked' },
    open: { Icon: DoorOpen, color: LOCK_STATE_DEFAULTS.open.color, label: 'lock.state.open' },
    moving: { Icon: Loader2, color: LOCK_STATE_DEFAULTS.moving.color, label: 'lock.state.moving' },
    jammed: { Icon: TriangleAlert, color: LOCK_STATE_DEFAULTS.jammed.color, label: 'lock.state.jammed' },
    unknown: { Icon: HelpCircle, color: LOCK_STATE_DEFAULTS.unknown.color, label: 'lock.state.unknown' },
};

const ACTION_LOOK: Record<LockAction, { Icon: LucideIcon; label: TranslationKey }> = {
    lock: { Icon: Lock, label: 'lock.action.lock' },
    unlock: { Icon: LockOpen, label: 'lock.action.unlock' },
    open: { Icon: DoorOpen, label: 'lock.action.open' },
};

/** The state an action leads to — its button shows as current while the lock is there. */
const ACTION_TARGET: Record<LockAction, LockState> = { lock: 'locked', unlock: 'unlocked', open: 'open' };

/** Would pressing the action change the lock? (An open lock is unlocked already.) */
function changesState(a: LockAction, s: LockState): boolean {
    if (s === 'moving') return false;
    if (a === 'lock') return s !== 'locked';
    if (a === 'unlock') return s !== 'unlocked' && s !== 'open';
    return s !== 'open';
}

/** Width and height of an element, kept up to date. */
function useBoxSize() {
    // Callback ref: the box only exists in the card layout, which can be switched to live.
    const [el, ref] = useState<HTMLDivElement | null>(null);
    const [size, setSize] = useState({ w: 0, h: 0 });
    useEffect(() => {
        if (!el) return;
        const ro = new ResizeObserver(([e]) => {
            const { width, height } = e.contentRect;
            setSize((p) => (p.w === width && p.h === height ? p : { w: width, h: height }));
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [el]);
    return [ref, size] as const;
}

function toTime(v: unknown): number | null {
    if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
    if (typeof v === 'string' && v.trim()) {
        const ms = Date.parse(v);
        return Number.isFinite(ms) ? ms : null;
    }
    return null;
}

export function LockWidget({ config }: WidgetProps) {
    const t = useT();
    const o = config.options ?? {};
    const layout = config.layout ?? 'default';
    const { setState } = useIoBroker();

    const { value } = useDatapoint(config.datapoint);
    const { value: movingRaw } = useDatapoint((o.movingDp as string) ?? '');
    const { value: errorRaw } = useDatapoint((o.errorDp as string) ?? '');
    const { value: lastAction } = useDatapoint((o.lastActionDp as string) ?? '');
    const { value: lastUser } = useDatapoint((o.lastUserDp as string) ?? '');
    const { value: lastTime } = useDatapoint((o.lastTimeDp as string) ?? '');
    const { value: logRaw } = useDatapoint((o.logDp as string) ?? '');
    // Interlock (#1092): a door contact that is open blocks locking, or asks first.
    const lockBlockDp = (o.lockBlockDp as string) ?? '';
    const { value: lockBlockRaw } = useDatapoint(lockBlockDp);
    const doorOpen = !!lockBlockDp && matchesList(lockBlockRaw, (o.lockBlockValues as string) || WINDOW_OPEN_DEFAULT);
    const blockMode = o.lockBlockMode === 'warn' ? 'warn' : 'block';
    const lockBlocked = doorOpen && blockMode === 'block';
    const [notice, setNotice] = useState(false);
    const [doorWarn, setDoorWarn] = useState<(() => void) | null>(null);
    const log = useMemo(() => (o.logDp ? parseLockLog(logRaw) : []), [o.logDp, logRaw]);
    const [logOpen, setLogOpen] = useState(false);
    // Value texts of the "last action" datapoint — a number (nuki-extended) reads as its name.
    const lastActionDp = (o.lastActionDp as string) ?? '';
    const [lastActionStates, setLastActionStates] = useState<Record<string, string> | null>(null);
    useEffect(() => {
        setLastActionStates(null);
        if (!lastActionDp) return;
        let alive = true;
        readCommonStates(lastActionDp)
            .then((s) => alive && setLastActionStates(s))
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [lastActionDp]);

    // Every option is read here by name (not inside utils/lock.ts): the MCP schema
    // generator only sees reads on config.options in the widget itself.
    const lockOpts: Record<string, unknown> = {
        lockPreset: o.lockPreset,
        lockCommandDp: o.lockCommandDp,
        cmdLockDp: o.cmdLockDp,
        cmdUnlockDp: o.cmdUnlockDp,
        cmdOpenDp: o.cmdOpenDp,
        cmdLockValue: o.cmdLockValue,
        cmdUnlockValue: o.cmdUnlockValue,
        cmdOpenValue: o.cmdOpenValue,
        stateLocked: o.stateLocked,
        stateUnlocked: o.stateUnlocked,
        stateOpen: o.stateOpen,
        stateMoving: o.stateMoving,
        stateJammed: o.stateJammed,
    };
    const allowedActions: Record<LockAction, boolean> = {
        lock: o.allowLock !== false,
        unlock: o.allowUnlock !== false,
        open: o.allowOpen !== false,
    };
    const readMap = lockReadMap(lockOpts);
    const resting = resolveLockState(value, readMap, {
        moving: !!o.movingDp && matchesList(movingRaw, (o.movingValues as string) || 'true,1'),
        error: !!o.errorDp && matchesList(errorRaw, (o.errorValues as string) || 'true,1'),
    });

    // A command was sent and the lock has not answered yet: show "moving" until the
    // state datapoint changes or PENDING_MS pass. Keyed on the value it was sent at.
    const [pending, setPending] = useState<{ from: unknown; until: number } | null>(null);
    useEffect(() => {
        if (!pending) return;
        if (value !== pending.from) {
            setPending(null);
            return;
        }
        const id = setTimeout(() => setPending(null), Math.max(0, pending.until - Date.now()));
        return () => clearTimeout(id);
    }, [pending, value]);
    const state: LockState = pending && resting !== 'jammed' ? 'moving' : resting;

    const writeOf = (a: LockAction) => (allowedActions[a] ? lockWriteFor(a, lockOpts, config.datapoint) : null);
    const needsConfirm = (a: LockAction) =>
        a === 'open' ? o.confirmOpen !== false : a === 'lock' ? o.confirmLock === true : o.confirmUnlock === true;

    const gate = useConfirmGate(true);
    const run = (a: LockAction) => {
        const w = writeOf(a);
        if (!w) return;
        if (a === 'lock' && doorOpen && blockMode === 'block') {
            setNotice(true);
            return;
        }
        const go = () =>
            asPinAction(a, () => {
                // Already there (lock pressed on a locked lock): nothing will change.
                if (resting !== ACTION_TARGET[a]) setPending({ from: value, until: Date.now() + PENDING_MS });
                setState(w.dp, w.value);
            });
        // The door warning is the confirmation — a second "really?" would only repeat it.
        if (a === 'lock' && doorOpen) setDoorWarn(() => go);
        else if (needsConfirm(a)) gate.guard(go, t(ACTION_LOOK[a].label));
        else go();
    };

    // Own symbol and colour per state (empty = the defaults above). Read by name here,
    // where the MCP schema generator sees them.
    const own: Record<LockState, { icon?: string; color?: string }> = {
        locked: { icon: o.lockedIcon as string | undefined, color: o.lockedColor as string | undefined },
        unlocked: { icon: o.unlockedIcon as string | undefined, color: o.unlockedColor as string | undefined },
        open: { icon: o.openIcon as string | undefined, color: o.openColor as string | undefined },
        moving: { icon: o.movingIcon as string | undefined, color: o.movingColor as string | undefined },
        jammed: { icon: o.jammedIcon as string | undefined, color: o.jammedColor as string | undefined },
        unknown: { icon: o.unknownIcon as string | undefined, color: o.unknownColor as string | undefined },
    };
    const colorOf = (s: LockState) => own[s].color || STATE_LOOK[s].color;
    const look = { ...STATE_LOOK[state], color: colorOf(state) };
    const stateLabel = valueHidden(config) ? '' : (valueTextOverride(config) ?? t(look.label));
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const showLabel = o.showLabel !== false;
    const showActions = o.showActions !== false;
    const showLastAction = o.showLastAction !== false;
    const hasLog = !!o.logDp && o.showLog !== false;
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const iconSize = useScaledPx((o.iconSize as number) || 28);
    const smallIcon = useScaledPx(16);
    const actionHighlight = (o.actionHighlight as string) || 'current';
    const openButtonColor = (o.openButtonColor as string) || '';
    const [bigRef, bigBox] = useBoxSize();

    const lastParts: string[] = [];
    const ago = (ms: number) => formatLastChange(t as (k: string, v?: Record<string, string | number>) => string, ms);
    // The protocol knows who and how — its newest entry beats the separate datapoints.
    const newest = log[0];
    if (newest) {
        lastParts.push(t(LOG_ACTION_LOOK[newest.action].label));
        const who = logWho(newest, t);
        if (who) lastParts.push(who);
        lastParts.push(ago(newest.time));
    } else {
        const lastActionLabel = lastActionText(lastAction, lastActionStates, (a) => t(ACTION_LOOK[a].label));
        if (lastActionLabel) lastParts.push(lastActionLabel);
        if (lastUser !== undefined && lastUser !== null && String(lastUser).trim()) lastParts.push(String(lastUser));
        const lastMs = toTime(lastTime);
        if (lastMs !== null) lastParts.push(ago(lastMs));
    }
    // An open door (interlock datapoint) goes first in the second line, in the warning colour.
    if (doorOpen) lastParts.unshift(t('lock.doorOpen'));
    const lastLine =
        (showLastAction || doorOpen) && lastParts.length
            ? (showLastAction ? lastParts : lastParts.slice(0, 1)).join(' · ')
            : '';
    const lastColor = doorOpen ? 'var(--badge-warn, #f59e0b)' : 'var(--text-secondary)';

    const confirmOverlay = notice ? (
        <div
            data-aura-lock-notice=""
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-widget z-10"
            style={{ background: 'color-mix(in srgb, var(--app-card) 92%, transparent)', backdropFilter: 'blur(4px)' }}
            onClick={(e) => e.stopPropagation()}
        >
            <p className="text-sm text-center px-3 font-bold" style={{ color: 'var(--text-primary)' }}>
                {t('lock.doorOpen')}
            </p>
            <p className="text-xs text-center px-3" style={{ color: 'var(--text-secondary)', marginTop: -4 }}>
                {t('lock.doorOpenBlocked')}
            </p>
            <button
                onClick={() => setNotice(false)}
                className="px-3 py-1 rounded-lg text-xs font-medium transition-opacity hover:opacity-80"
                style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}
            >
                {t('common.ok')}
            </button>
        </div>
    ) : doorWarn ? (
        <ConfirmOverlay
            text={t('lock.doorOpenWarn')}
            detail={t(ACTION_LOOK.lock.label)}
            onConfirm={() => {
                const go = doorWarn;
                setDoorWarn(null);
                go();
            }}
            onCancel={() => setDoorWarn(null)}
        />
    ) : gate.pending ? (
        <ConfirmOverlay text={t('lock.confirm')} detail={gate.detail} onConfirm={gate.confirm} onCancel={gate.cancel} />
    ) : null;
    const logModal =
        hasLog && logOpen ? (
            <LockLogModal title={config.title ?? ''} entries={log} onClose={() => setLogOpen(false)} />
        ) : null;

    const StateIcon = getWidgetIcon(own[state].icon || undefined, look.Icon);
    // Only the built-in spinner turns; an own symbol for "moving" stays still.
    const spin = state === 'moving' && !own.moving.icon;
    const stateIcon = (size: number) => (
        <StateIcon
            className={`aura-widget-icon${spin ? ' animate-spin' : ''}`}
            size={size}
            style={{ '--aura-icon-color': look.color, color: look.color, flexShrink: 0 }}
        />
    );

    const actions = (['lock', 'unlock', 'open'] as LockAction[]).filter((a) => writeOf(a));

    // ── COMPACT: one row — icon, title, state, toggle + open as icon buttons ──
    if (layout === 'compact') {
        const toggle = toggleActionFor(state);
        const iconBtn = (a: LockAction) => {
            const A = ACTION_LOOK[a];
            return (
                <button
                    key={a}
                    data-aura-lock-action={a}
                    onClick={() => run(a)}
                    disabled={state === 'moving'}
                    aria-disabled={a === 'lock' && lockBlocked ? true : undefined}
                    className="aura-widget-action nodrag shrink-0 flex items-center justify-center rounded-lg hover:opacity-80 disabled:opacity-40"
                    style={{
                        ...(a === 'lock' && lockBlocked ? { opacity: 0.4 } : {}),
                        width: smallIcon * 2,
                        height: smallIcon * 2,
                        background: 'var(--app-bg)',
                        border: '1px solid var(--app-border)',
                        color: a === 'open' ? openButtonColor || 'var(--accent)' : 'var(--text-primary)',
                        ...(a === 'open' && openButtonColor
                            ? {
                                  background: `color-mix(in srgb, ${openButtonColor} 20%, var(--app-bg))`,
                                  border: `1px solid ${openButtonColor}`,
                              }
                            : {}),
                    }}
                    title={a === 'lock' && lockBlocked ? t('lock.doorOpenBlocked') : t(A.label)}
                    aria-label={t(A.label)}
                >
                    <A.Icon size={smallIcon} />
                </button>
            );
        };
        return (
            <div className="aura-widget-row flex items-center gap-3 h-full" style={{ position: 'relative' }}>
                {showIcon && stateIcon(iconSize)}
                <div className="flex-1 min-w-0">
                    {showTitle && (
                        <p
                            className="aura-widget-title text-sm font-medium truncate"
                            style={{
                                '--aura-title-color': 'var(--text-primary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title}
                        </p>
                    )}
                    {/* No second line here: an open door joins the state line (#1092). */}
                    {(showLabel || doorOpen) && (
                        // The hint keeps its width; a narrow tile shortens the state text instead.
                        <p
                            className="aura-widget-value text-xs font-semibold flex min-w-0 whitespace-pre"
                            style={{ color: look.color }}
                        >
                            {showLabel && <span className="truncate min-w-0">{stateLabel}</span>}
                            {doorOpen && (
                                <span data-aura-lock-door="" className="shrink-0" style={{ color: lastColor }}>
                                    {showLabel && stateLabel ? ' · ' : ''}
                                    {t('lock.doorOpen')}
                                </span>
                            )}
                        </p>
                    )}
                </div>
                {(showActions || hasLog) && (
                    <div className="flex items-center gap-1.5 shrink-0">
                        {hasLog && (
                            <button
                                data-aura-lock-log=""
                                onClick={() => setLogOpen(true)}
                                className="aura-widget-action nodrag shrink-0 flex items-center justify-center rounded-lg hover:opacity-80"
                                style={{
                                    width: smallIcon * 2,
                                    height: smallIcon * 2,
                                    color: 'var(--text-secondary)',
                                }}
                                title={t('lock.log.title')}
                                aria-label={t('lock.log.title')}
                            >
                                <History size={smallIcon} />
                            </button>
                        )}
                        {showActions && actions.includes(toggle) && iconBtn(toggle)}
                        {showActions && actions.includes('open') && iconBtn('open')}
                    </div>
                )}
                <StatusBadges config={config} />
                {confirmOverlay}
                {logModal}
            </div>
        );
    }

    // Which buttons are tinted (#1092): the one of the current state (default), the ones
    // that would change the state, or none. openButtonColor tints "Öffnen" always.
    const highlightOf = (a: LockAction): string | null => {
        if (a === 'open' && openButtonColor) return openButtonColor;
        if (actionHighlight === 'none') return null;
        const on = actionHighlight === 'available' ? changesState(a, state) : state === ACTION_TARGET[a];
        return on ? colorOf(ACTION_TARGET[a]) : null;
    };
    const actionsRow =
        showActions && actions.length > 0 ? (
            <div className="aura-lock-actions flex gap-1.5 mt-auto" data-count={actions.length}>
                {actions.map((a) => {
                    const A = ACTION_LOOK[a];
                    const current = state === ACTION_TARGET[a];
                    const hl = highlightOf(a);
                    return (
                        <button
                            key={a}
                            data-aura-lock-action={a}
                            data-highlight={hl ? '' : undefined}
                            onClick={() => run(a)}
                            disabled={state === 'moving'}
                            aria-pressed={current}
                            aria-disabled={a === 'lock' && lockBlocked ? true : undefined}
                            title={a === 'lock' && lockBlocked ? t('lock.doorOpenBlocked') : t(A.label)}
                            aria-label={t(A.label)}
                            className="aura-widget-action nodrag flex-1 min-w-0 flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium hover:opacity-85 disabled:opacity-40 transition-opacity"
                            style={{
                                background: hl ? `color-mix(in srgb, ${hl} 20%, var(--app-bg))` : 'var(--app-bg)',
                                border: `1px solid ${hl ?? 'var(--app-border)'}`,
                                color: 'var(--text-primary)',
                                ...(a === 'lock' && lockBlocked ? { opacity: 0.4 } : {}),
                            }}
                        >
                            <A.Icon size={smallIcon * 0.85} className="shrink-0" />
                            <span className="aura-lock-action-label truncate">{t(A.label)}</span>
                        </button>
                    );
                })}
            </div>
        ) : null;

    const header = (
        <HeaderGroup>
            {showTitle && (
                <TitleRow align={titleAlign} className="flex items-center gap-2">
                    <p
                        className="aura-widget-title text-xs truncate flex-1 min-w-0"
                        style={{
                            '--aura-title-color': 'var(--text-secondary)',
                            textAlign: titleAlign as React.CSSProperties['textAlign'],
                        }}
                    >
                        {config.title}
                    </p>
                    <HeaderSlotsInline />
                </TitleRow>
            )}
            <HeaderSlotsRow2 />
        </HeaderGroup>
    );

    // ── CARD ("Groß"): the state symbol fills the free space in the middle ──
    if (layout === 'card') {
        // The symbol takes what the box leaves, never less than the set icon size.
        const bigSize = Math.max(iconSize, Math.floor(Math.min(bigBox.w, bigBox.h) * 0.85));
        return (
            <div className="aura-widget-row flex flex-col h-full gap-2" style={{ position: 'relative' }}>
                {header}
                <div ref={bigRef} className="aura-lock-big flex-1 min-h-0 flex items-center justify-center">
                    {showIcon && bigBox.h > 0 && stateIcon(bigSize)}
                </div>
                {(showLabel || lastLine || hasLog) && (
                    <div className="flex flex-col items-center min-w-0 text-center">
                        {showLabel && (
                            <span
                                className="aura-widget-value text-base font-semibold truncate max-w-full"
                                style={{ color: look.color }}
                            >
                                {stateLabel}
                            </span>
                        )}
                        {lastLine && !hasLog && (
                            <span
                                className="aura-lock-last text-[11px] truncate max-w-full"
                                style={{ color: lastColor }}
                                title={lastLine}
                            >
                                {lastLine}
                            </span>
                        )}
                        {hasLog && (
                            <button
                                data-aura-lock-log=""
                                onClick={() => setLogOpen(true)}
                                className="aura-lock-last nodrag flex items-center gap-1 text-[11px] min-w-0 max-w-full hover:opacity-80"
                                style={{ color: lastColor }}
                                title={t('lock.log.title')}
                            >
                                <History size={11} className="shrink-0" />
                                <span className="truncate">{lastLine || t('lock.log.title')}</span>
                            </button>
                        )}
                    </div>
                )}
                {actionsRow}
                <StatusBadges config={config} />
                {confirmOverlay}
                {logModal}
            </div>
        );
    }

    // ── DEFAULT ──
    const posClass = contentPositionClass(o.contentPosition as string | undefined);
    return (
        <div className={`aura-widget-row flex flex-col h-full gap-2 ${posClass}`} style={{ position: 'relative' }}>
            {header}
            {(showIcon || showLabel || lastLine || hasLog) && (
                <div className="flex items-center gap-3 min-w-0">
                    {showIcon && (
                        <span
                            className="flex items-center justify-center rounded-full shrink-0"
                            style={{
                                width: iconSize * 1.7,
                                height: iconSize * 1.7,
                                background: `color-mix(in srgb, ${look.color} 15%, transparent)`,
                            }}
                        >
                            {stateIcon(iconSize)}
                        </span>
                    )}
                    <div className="flex flex-col min-w-0">
                        {showLabel && (
                            <span
                                className="aura-widget-value text-base font-semibold truncate"
                                style={{ color: look.color }}
                            >
                                {stateLabel}
                            </span>
                        )}
                        {lastLine && !hasLog && (
                            <span
                                className="aura-lock-last text-[11px] truncate"
                                style={{ color: lastColor }}
                                title={lastLine}
                            >
                                {lastLine}
                            </span>
                        )}
                        {hasLog && (
                            <button
                                data-aura-lock-log=""
                                onClick={() => setLogOpen(true)}
                                className="aura-lock-last nodrag flex items-center gap-1 text-[11px] min-w-0 text-left hover:opacity-80"
                                style={{ color: lastColor }}
                                title={t('lock.log.title')}
                            >
                                <History size={11} className="shrink-0" />
                                <span className="truncate">{lastLine || t('lock.log.title')}</span>
                            </button>
                        )}
                    </div>
                </div>
            )}
            {actionsRow}
            <StatusBadges config={config} />
            {confirmOverlay}
            {logModal}
        </div>
    );
}
