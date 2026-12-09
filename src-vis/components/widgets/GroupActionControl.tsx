/**
 * GroupActionControl — the configurable group action shown in a list header or
 * group title bar. Its type (switch/dimmer/shutter/momentary) decides the
 * control rendered and how it writes to all collected targets at once:
 *   - switch    → tri-state toggle (GroupMasterSwitch), on/off all targets;
 *                 from the mixed state with groupMixedAction 'ask' a small
 *                 popup asks "all on" or "all off" first
 *   - dimmer    → slider 0–100, writes the level to all dimmer/level DPs
 *   - shutter   → ▲ ■ ▼ buttons, up/stop/down to every shutter target
 *   - momentary → one push button, writes a pulse value to all target DPs
 *
 * In the editor an empty type shows a dashed placeholder (like GroupMasterSwitch)
 * so the configurer sees where the control will appear once DPs exist.
 */
import { useId, useRef, useState, type CSSProperties } from 'react';
import { useWidgetPinGate } from '../../hooks/widgetPinGate';
import { ChevronUp, ChevronDown, Square } from 'lucide-react';
import { GroupMasterSwitch } from './GroupMasterSwitch';
import { ConfirmOverlay } from './ConfirmOverlay';
import { useGroupControl } from '../../hooks/useGroupControl';
import { useT } from '../../i18n';
import type { GroupActionConfigOpts, GroupActionType, GroupTarget, ShutterTarget } from '../../utils/groupTargets';
import { cancelStaggered, runStaggered, staggerDelay, type StaggerItem } from '../../utils/staggeredWrite';

type SetState = (id: string, v: boolean | number | string) => void;

function coerce(v: string | number | boolean | undefined, fallback: boolean | number | string) {
    if (v === undefined || v === '') return fallback;
    if (typeof v !== 'string') return v;
    if (v === 'true') return true;
    if (v === 'false') return false;
    const n = Number(v);
    return v.trim() !== '' && Number.isFinite(n) ? n : v;
}

interface Props {
    type: GroupActionType;
    cfg: GroupActionConfigOpts;
    setState: SetState;
    switchTargets: GroupTarget[];
    dimmerIds: string[];
    shutterTargets: ShutterTarget[];
    pulseIds: string[];
    /** Owner of staggered runs (#974) — the host widget id, so a new command or stop drops the pending ones. */
    staggerKey?: string;
    editing?: boolean;
    placeholderHint?: string;
    placeholderLabel?: string;
    className?: string;
}

const cmdBtnCls =
    'aura-ui-zoom nodrag shrink-0 flex items-center justify-center rounded transition-colors disabled:opacity-30';
const cmdBtnStyle: CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-secondary)',
    border: '1px solid var(--widget-border)',
    width: 24,
    height: 24,
};

function Placeholder({ label, hint, className = '' }: { label?: string; hint?: string; className?: string }) {
    return (
        <span className={`nodrag shrink-0 inline-flex items-center gap-1 ${className}`} title={hint}>
            {label && (
                <span className="text-[9px] whitespace-nowrap" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                    {label}
                </span>
            )}
            <span
                className="relative w-9 h-[18px] rounded-full shrink-0"
                style={{ background: 'transparent', border: '1px dashed var(--app-border)', opacity: 0.6 }}
                aria-hidden
            >
                <span
                    className="absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full"
                    style={{ background: 'var(--app-border)' }}
                />
            </span>
        </span>
    );
}

export function GroupActionControl({
    type,
    cfg,
    setState,
    switchTargets,
    dimmerIds,
    shutterTargets,
    pulseIds,
    staggerKey,
    editing = false,
    placeholderHint,
    placeholderLabel,
    className = '',
}: Props) {
    // Hooks must run unconditionally regardless of the active type.
    const t = useT();
    const fallbackKey = useId();
    const key = staggerKey || fallbackKey;
    const step = cfg.groupStaggerMs;
    const { aggregate, toggleAll, setAll, activeCount, total, turnsOn, asks } = useGroupControl(
        switchTargets,
        cfg.groupMixedAction,
        { key, stepMs: step },
    );
    const pinGate = useWidgetPinGate();
    /** Write one value per device, device n delayed by n × groupStaggerMs (#974). */
    const writeAll = (writes: { id: string; val: boolean | number | string }[]) =>
        runStaggered(
            key,
            writes.map((w, i): StaggerItem => ({ ...w, delayMs: staggerDelay(i, step) })),
            setState,
            pinGate,
        );
    const [level, setLevel] = useState(0);
    const [asking, setAsking] = useState(false);
    const anchorRef = useRef<HTMLSpanElement>(null);
    const pulsePendingRef = useRef(false);

    if (type === 'switch') {
        const choose = (on: boolean) => {
            setAsking(false);
            setAll(on);
        };
        const sw = (
            <GroupMasterSwitch
                aggregate={aggregate}
                onToggle={asks ? () => setAsking(true) : toggleAll}
                style={cfg.groupSwitchStyle}
                title={t(
                    asks ? 'groupAction.clickAsk' : turnsOn ? 'groupAction.clickAllOn' : 'groupAction.clickAllOff',
                    {
                        active: activeCount,
                        total,
                    },
                )}
                editing={editing}
                placeholderHint={placeholderHint}
                placeholderLabel={placeholderLabel}
                className={className}
            />
        );
        // Nothing to switch → no anchor wrapper, so an empty header keeps no gap.
        if (aggregate === 'none') return sw;
        return (
            <span ref={anchorRef} className="shrink-0 inline-flex items-center">
                {sw}
                {asking && (
                    <ConfirmOverlay
                        popup
                        anchorRef={anchorRef}
                        text={t('widget.group.mixedPrompt')}
                        choices={[
                            { label: t('widget.group.allOn'), onClick: () => choose(true) },
                            { label: t('widget.group.allOff'), onClick: () => choose(false) },
                        ]}
                        onConfirm={() => choose(turnsOn)}
                        onCancel={() => setAsking(false)}
                    />
                )}
            </span>
        );
    }

    if (type === 'dimmer') {
        if (dimmerIds.length === 0)
            return editing ? (
                <Placeholder label={placeholderLabel} hint={placeholderHint} className={className} />
            ) : null;
        const applyLevel = () => writeAll(dimmerIds.map((id) => ({ id, val: level })));
        return (
            <div className={`nodrag shrink-0 flex items-center gap-1.5 ${className}`}>
                <input
                    type="range"
                    min={0}
                    max={100}
                    value={level}
                    onChange={(e) => setLevel(Number(e.target.value))}
                    onMouseUp={applyLevel}
                    onTouchEnd={applyLevel}
                    onPointerUp={applyLevel}
                    className="nodrag w-16 h-1.5 rounded-full cursor-pointer"
                    style={{ accentColor: 'var(--accent)' }}
                    title={placeholderHint}
                />
                <span className="text-[10px] tabular-nums w-7 text-right" style={{ color: 'var(--text-secondary)' }}>
                    {level}%
                </span>
            </div>
        );
    }

    if (type === 'shutter') {
        const active = shutterTargets.filter((t) => t.upDp || t.downDp || t.positionDp || t.stopDp);
        if (active.length === 0)
            return editing ? (
                <Placeholder label={placeholderLabel} hint={placeholderHint} className={className} />
            ) : null;
        type Write = { id: string; val: boolean | number | string };
        const up = () =>
            writeAll(
                active.flatMap((t): Write[] => {
                    if (t.upDp) return [{ id: t.upDp, val: t.upValue ?? coerce(t.writeValue, true) }];
                    if (t.positionDp) return [{ id: t.positionDp, val: t.invert ? 0 : 100 }];
                    return [];
                }),
            );
        const down = () =>
            writeAll(
                active.flatMap((t): Write[] => {
                    if (t.downDp) return [{ id: t.downDp, val: t.downValue ?? coerce(t.writeValue, true) }];
                    if (t.positionDp) return [{ id: t.positionDp, val: t.invert ? 100 : 0 }];
                    return [];
                }),
            );
        // Stop is never staggered: it reaches every shutter at once and drops the rest of a run.
        const stop = () => {
            cancelStaggered(key);
            active.forEach((t) => t.stopDp && setState(t.stopDp, coerce(t.writeValue, true)));
        };
        return (
            <div className={`nodrag shrink-0 flex items-center gap-1 ${className}`}>
                <button
                    onClick={up}
                    title={t('shutter.up')}
                    aria-label={t('shutter.up')}
                    className={cmdBtnCls}
                    style={cmdBtnStyle}
                >
                    <ChevronUp size={14} />
                </button>
                <button onClick={stop} title="Stop" aria-label="Stop" className={cmdBtnCls} style={cmdBtnStyle}>
                    <Square size={10} />
                </button>
                <button
                    onClick={down}
                    title={t('shutter.down')}
                    aria-label={t('shutter.down')}
                    className={cmdBtnCls}
                    style={cmdBtnStyle}
                >
                    <ChevronDown size={14} />
                </button>
            </div>
        );
    }

    // momentary
    if (pulseIds.length === 0)
        return editing ? <Placeholder label={placeholderLabel} hint={placeholderHint} className={className} /> : null;
    const pressNow = () => {
        const pulse = coerce(cfg.groupPulseValue, true);
        const gap = cfg.groupPulseDelay ?? 500;
        // With a delay between devices (#974) each device gets its whole pulse shifted.
        const items: StaggerItem[] = pulseIds.map((id, i) => ({ id, val: pulse, delayMs: staggerDelay(i, step) }));
        const staggered = items.some((it) => it.delayMs > 0);
        if (!cfg.groupPulseReset) {
            runStaggered(key, items, setState, pinGate);
            return;
        }
        const resetVal = coerce(cfg.groupPulseResetValue, false);
        pulsePendingRef.current = true;
        if (!staggered) {
            pulseIds.forEach((id) => setState(id, pulse));
            setTimeout(() => {
                pulseIds.forEach((id) => setState(id, resetVal));
                pulsePendingRef.current = false;
            }, gap);
            return;
        }
        const resets = items.map((it) => ({ id: it.id, val: resetVal, delayMs: it.delayMs + gap }));
        runStaggered(key, [...items, ...resets], setState, pinGate);
        setTimeout(
            () => {
                pulsePendingRef.current = false;
            },
            Math.max(...resets.map((it) => it.delayMs)),
        );
    };
    const press = () => {
        if (pulsePendingRef.current) return;
        // Pulse and reset are one action: behind the widget's PIN as a whole, or a
        // reset parked while the keypad is open would replace the pulse it belongs to.
        if (pinGate && pulseIds.some((id) => pinGate.covers(id))) {
            void pinGate.guard(pulseIds[0], pressNow);
            return;
        }
        pressNow();
    };
    return (
        <button
            onClick={press}
            className={`nodrag shrink-0 text-[11px] font-medium px-2.5 py-1 rounded-lg transition-transform active:scale-95 ${className}`}
            style={{ background: 'var(--accent)', color: '#fff', border: 'none', cursor: 'pointer' }}
        >
            {cfg.groupPulseLabel || t('entry.trigger')}
        </button>
    );
}
