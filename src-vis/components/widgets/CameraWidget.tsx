import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { runGuarded, useWidgetPinGate, type PinGate } from '../../hooks/widgetPinGate';
import {
    Camera,
    BatteryMedium,
    Thermometer,
    Shield,
    Activity,
    Building2,
    RefreshCw,
    Maximize2,
    X,
    Phone,
    PhoneOff,
} from 'lucide-react';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { resolveImageSource } from '../../utils/assetUrl';
import { SwipeEdges } from '../common/SwipeEdges';
import type { WidgetProps, ioBrokerState } from '../../types';
import { getStateDirect, setStateDirect, subscribeDpValue, subscribeStateDirect } from '../../hooks/useIoBroker';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useWakeReload } from '../../hooks/useWakeReload';
import { useReloadTrigger } from '../../hooks/useReloadTrigger';
import { useConfirmAction } from '../../hooks/useConfirmAction';
import { ConfirmOverlay } from './ConfirmOverlay';
import { MomentaryButton, parseWrite } from './entryControls';
import {
    iframeScrollingAttr,
    resolveIframeInteractionMode,
    type IframeInteractionMode,
} from '../../utils/iframeInteraction';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { usePopupLayer } from '../../contexts/PopupLayerContext';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { t as tStatic, useT } from '../../i18n';

// ── Exported types (used by WidgetFrame config) ───────────────────────────────

export type CameraSlotType =
    | 'empty'
    | 'text'
    | 'datapoint'
    | 'manufacturer'
    | 'battery'
    | 'temperature'
    | 'armed'
    | 'motion'
    // ── write types: not a read-only display but a control ────────────────────
    | 'toggle'
    | 'button';

export interface CameraSlot {
    type: CameraSlotType;
    label?: string;
    value?: string; // static text for text / manufacturer
    datapoint?: string;
    trueLabel?: string; // armed / motion / toggle true display
    falseLabel?: string; // armed / motion / toggle false display
    // ── action slots (toggle / button) ────────────────────────────────────────
    /** Lucide/Iconify icon shown in front of the control. */
    icon?: string;
    /** toggle: value written when switching on / off. Default `true` / `false`. */
    onValue?: string;
    offValue?: string;
    /** button: value written on press. Default `true`. */
    pulseValue?: string;
    /** button: write `pulseResetValue` again after `pulseDelay` ms (momentary DPs). */
    pulseReset?: boolean;
    pulseResetValue?: string;
    pulseDelay?: number;
    /** button caption. Default „Auslösen“. */
    pulseLabel?: string;
    /** Require a confirmation tap before writing. */
    confirm?: boolean;
    confirmText?: string;
}

/** Slot types that write to their datapoint instead of only displaying it. */
export const CAMERA_ACTION_SLOT_TYPES: ReadonlySet<string> = new Set(['toggle', 'button']);

export function isCameraActionSlot(slot: CameraSlot): boolean {
    return CAMERA_ACTION_SLOT_TYPES.has(slot.type);
}

export type CameraTemplateId = 'stream-left' | 'stream-top' | 'stream-topleft' | 'stream-right' | 'stream-full';

export interface TemplateSpec {
    label: string;
    slotCount: number;
    gridAreas: string | null;
    gridCols: string;
    gridRows: string;
}

export const CAMERA_TEMPLATES: Record<CameraTemplateId, TemplateSpec> = {
    'stream-left': {
        get label() {
            return tStatic('camera.tmpl.left');
        },
        slotCount: 3,
        gridCols: '2fr 1fr',
        gridRows: '1fr 1fr 1fr',
        gridAreas: '"stream slot0" "stream slot1" "stream slot2"',
    },
    'stream-top': {
        get label() {
            return tStatic('camera.tmpl.top');
        },
        slotCount: 3,
        gridCols: '1fr 1fr 1fr',
        gridRows: '2fr 1fr',
        gridAreas: '"stream stream stream" "slot0 slot1 slot2"',
    },
    'stream-topleft': {
        get label() {
            return tStatic('camera.tmpl.topLeft');
        },
        slotCount: 5,
        gridCols: '1fr 1fr 1fr',
        gridRows: '1fr 1fr 1fr',
        gridAreas: '"stream stream slot0" "stream stream slot1" "slot2 slot3 slot4"',
    },
    'stream-right': {
        get label() {
            return tStatic('camera.tmpl.right');
        },
        slotCount: 3,
        gridCols: '1fr 2fr',
        gridRows: '1fr 1fr 1fr',
        gridAreas: '"slot0 stream" "slot1 stream" "slot2 stream"',
    },
    'stream-full': {
        get label() {
            return tStatic('camera.tmpl.full');
        },
        slotCount: 4,
        gridCols: '1fr',
        gridRows: '1fr',
        gridAreas: null,
    },
};

export const SLOT_TYPE_OPTIONS: { value: CameraSlotType; label: string; group?: 'action' }[] = [
    {
        value: 'empty',
        get label() {
            return tStatic('camera.slot.empty');
        },
    },
    {
        value: 'text',
        get label() {
            return tStatic('camera.slot.text');
        },
    },
    {
        value: 'datapoint',
        get label() {
            return tStatic('camera.slot.datapoint');
        },
    },
    {
        value: 'manufacturer',
        get label() {
            return tStatic('camera.slot.manufacturer');
        },
    },
    {
        value: 'battery',
        get label() {
            return tStatic('camera.slot.battery');
        },
    },
    {
        value: 'temperature',
        get label() {
            return tStatic('camera.slot.temperature');
        },
    },
    {
        value: 'armed',
        get label() {
            return tStatic('camera.slot.armed');
        },
    },
    {
        value: 'motion',
        get label() {
            return tStatic('camera.slot.motion');
        },
    },
    {
        value: 'toggle',
        group: 'action',
        get label() {
            return tStatic('camera.slot.toggle');
        },
    },
    {
        value: 'button',
        group: 'action',
        get label() {
            return tStatic('camera.slot.button');
        },
    },
];

// ── Internal types ────────────────────────────────────────────────────────────

type StreamMode = 'img' | 'video' | 'iframe' | 'rtsp-hint';
type WakeUpMode = 'auto' | 'onView' | 'onClick';
type StopReason = 'initial' | 'timeout' | 'error';

/**
 * Player pages that report their state to the embedding page. The eusec adapter's
 * go2rtc player (`stream.html?src=<serial>`) posts
 * `{ type: 'eusec-stream', src, state, detail }` via `window.parent.postMessage`.
 */
type PlayerState = 'waiting' | 'playing' | 'paused' | 'error';
interface PlayerStatus {
    state: PlayerState;
    detail?: string;
}
const PLAYER_STATES: readonly PlayerState[] = ['waiting', 'playing', 'paused', 'error'];

function parsePlayerMessage(data: unknown): PlayerStatus | null {
    if (!data || typeof data !== 'object') return null;
    const d = data as { type?: unknown; state?: unknown; detail?: unknown };
    if (d.type !== 'eusec-stream' || !PLAYER_STATES.includes(d.state as PlayerState)) return null;
    return { state: d.state as PlayerState, detail: typeof d.detail === 'string' ? d.detail : undefined };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Longest wait for `wakeUpReadyDp` before the wake-up counts as failed. */
const READY_WAIT_MAX_S = 120;

function detectMode(url: string): StreamMode {
    if (!url) return 'img';
    if (url.startsWith('rtsp://') || url.startsWith('rtsps://')) return 'rtsp-hint';
    const path = url.split('?')[0].toLowerCase();
    if (path.endsWith('.html') || path.endsWith('.htm')) return 'iframe';
    // Recorded clips (Ring's Livestream.mp4) — an <img> can never decode them. (#843)
    if (/\.(mp4|m4v|webm|mov|ogv)$/.test(path)) return 'video';
    return 'img';
}

/**
 * MJPEG streams (`.../stream.mjpeg`, `/mjpg/video.mjpg`, mjpg-streamer's `?action=stream`)
 * animate on their own. Reloading them on an interval would tear the connection down
 * every few seconds and look like a slow snapshot camera, so they always run live.
 */
export function isMjpegStreamUrl(url: string): boolean {
    if (!url) return false;
    const [rawPath, query = ''] = url.toLowerCase().split('?');
    const path = rawPath.replace(/\/+$/, '');
    if (/\.(mjpe?g)$/.test(path) || /\/(mjpe?g|mjpeg_stream|mjpegstream)(\/|$)/.test(path)) return true;
    return /(^|&)action=stream(&|$)/.test(query);
}

/**
 * Intercom (#836): go2rtc's `webrtc.html` sends the tablet microphone back to the
 * camera/doorbell when `media` contains `microphone`. The stream only carries it
 * while a call is accepted, so the microphone is never open by mere display — the
 * token is added for a call and stripped otherwise, even from a configured URL.
 */
const MIC_TOKEN = 'microphone';

export function talkStreamUrl(url: string, mic: boolean): string {
    let u: URL;
    try {
        u = new URL(url, typeof window !== 'undefined' ? window.location.href : 'http://localhost/');
    } catch {
        return url;
    }
    const tokens = (u.searchParams.get('media') ?? '').split(/[\s,+]+/).filter(Boolean);
    if (tokens.includes(MIC_TOKEN) === mic) return url;
    const next = mic
        ? [...(tokens.length ? tokens : ['video', 'audio']), MIC_TOKEN]
        : tokens.filter((t) => t !== MIC_TOKEN);
    if (next.length) u.searchParams.set('media', next.join('+'));
    else u.searchParams.delete('media');
    return u.toString();
}

// Getters: translated on every read, in the language active at render time.
const DEFAULT_LABELS: Partial<Record<CameraSlotType, string>> = {
    get battery() {
        return tStatic('camera.label.battery');
    },
    get temperature() {
        return tStatic('camera.label.temperature');
    },
    get armed() {
        return tStatic('camera.label.armed');
    },
    get motion() {
        return tStatic('camera.label.motion');
    },
    get manufacturer() {
        return tStatic('camera.label.manufacturer');
    },
};

function slotBool(val: unknown): boolean {
    return val === true || val === 1 || val === 'true' || val === '1';
}
function slotNum(val: unknown): number {
    return typeof val === 'number' ? val : parseFloat(String(val ?? ''));
}

function fmtSeconds(s: number): string {
    if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
    return `${s}s`;
}

// ── Action slots (toggle / button) ────────────────────────────────────────────
// Write slots share the list widgets' write-value coercion and momentary button so
// a camera action behaves exactly like the same control in a list row. Writes are
// inert in the editor — a click there is meant to select the widget, not to switch
// a real device.

const noopWrite = () => {};

function slotWriter(slot: CameraSlot, editMode: boolean, gate: PinGate | null) {
    // Behind the widget's PIN (options.actionPin) like every other control.
    return slot.datapoint && !editMode
        ? (id: string, val: boolean | number | string) => void runGuarded(gate, id, () => setStateDirect(id, val))
        : noopWrite;
}

/** True when the toggle's configured on-value matches the datapoint's value.
 *  Without custom write values a plain bool/1/'true' check decides. */
function slotToggleOn(slot: CameraSlot, value: unknown): boolean {
    if (slot.onValue) return String(value) === String(parseWrite(slot.onValue, true));
    return slotBool(value);
}

function SlotToggle({ slot, value, editMode }: { slot: CameraSlot; value: unknown; editMode: boolean }) {
    const t = useT();
    const pinGate = useWidgetPinGate();
    const btnRef = useRef<HTMLButtonElement>(null);
    const on = slotToggleOn(slot, value);
    const write = () => {
        if (!slot.datapoint) return;
        const next = on ? parseWrite(slot.offValue, false) : parseWrite(slot.onValue, true);
        slotWriter(slot, editMode, pinGate)(slot.datapoint, next);
    };
    const { run, pending, confirm, cancel } = useConfirmAction(write, !!slot.confirm);
    const hasLabels = !!(slot.trueLabel || slot.falseLabel);
    const activeColor = 'var(--accent)';

    return (
        <>
            {hasLabels ? (
                <button
                    ref={btnRef}
                    onClick={run}
                    className="shrink-0 text-[11px] px-2 py-0.5 rounded-full font-medium"
                    style={{
                        background: on
                            ? `color-mix(in srgb, ${activeColor} 18%, transparent)`
                            : 'color-mix(in srgb, var(--text-secondary) 14%, transparent)',
                        color: on ? activeColor : 'var(--text-secondary)',
                        border: 'none',
                        cursor: 'pointer',
                    }}
                >
                    {on ? slot.trueLabel || t('camera.toggleOn') : slot.falseLabel || t('camera.toggleOff')}
                </button>
            ) : (
                <button
                    ref={btnRef}
                    onClick={run}
                    className="shrink-0 relative w-9 h-[18px] rounded-full transition-colors"
                    style={{ background: on ? activeColor : 'var(--app-border)', border: 'none', cursor: 'pointer' }}
                >
                    <span
                        className="absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all"
                        style={{ left: on ? 'calc(100% - 16px)' : '2px' }}
                    />
                </button>
            )}
            {pending && (
                <ConfirmOverlay
                    popup
                    anchorRef={btnRef}
                    text={slot.confirmText}
                    onConfirm={confirm}
                    onCancel={cancel}
                />
            )}
        </>
    );
}

function SlotButton({ slot, editMode }: { slot: CameraSlot; editMode: boolean }) {
    const pinGate = useWidgetPinGate();
    return (
        // No `icon` here on purpose — the row/tile/chip around the control already
        // renders the slot icon in front of the label.
        <MomentaryButton
            entry={{
                id: slot.datapoint ?? '',
                pulseValue: slot.pulseValue,
                pulseReset: slot.pulseReset,
                pulseResetValue: slot.pulseResetValue,
                pulseDelay: slot.pulseDelay,
                pulseLabel: slot.pulseLabel,
                confirm: slot.confirm,
                confirmText: slot.confirmText,
            }}
            setState={slotWriter(slot, editMode, pinGate)}
        />
    );
}

function SlotControl({ slot, value, editMode }: { slot: CameraSlot; value: unknown; editMode: boolean }) {
    if (slot.type === 'button') return <SlotButton slot={slot} editMode={editMode} />;
    return <SlotToggle slot={slot} value={value} editMode={editMode} />;
}

// ── InfoCell ──────────────────────────────────────────────────────────────────

function InfoCell({
    slot,
    value,
    transparent,
    editMode,
}: {
    slot: CameraSlot;
    value: unknown;
    transparent?: boolean;
    editMode?: boolean;
}) {
    const t = useT();
    if (slot.type === 'empty')
        return <div style={{ background: transparent ? 'transparent' : 'var(--app-bg)', borderRadius: '4px' }} />;

    const label = slot.label ?? DEFAULT_LABELS[slot.type];
    const num = slotNum(value);
    const bool = slotBool(value);
    const sec: React.CSSProperties = { color: 'var(--text-secondary)' };
    const pri: React.CSSProperties = { color: 'var(--text-primary)' };
    const base = 'flex flex-col items-center justify-center h-full w-full p-1.5 gap-0.5 overflow-hidden';
    const bg = { background: transparent ? 'transparent' : 'var(--widget-bg)', borderRadius: '4px' };
    const Lbl = label ? (
        <span className="text-[9px] truncate max-w-full text-center" style={sec}>
            {label}
        </span>
    ) : null;

    if (isCameraActionSlot(slot)) {
        const SlotIcon = slot.icon ? getWidgetIcon(slot.icon, null) : null;
        return (
            <div className={`${base} relative`} style={{ ...bg, ...pri }}>
                {SlotIcon && <SlotIcon size={13} style={sec} />}
                {Lbl}
                <SlotControl slot={slot} value={value} editMode={!!editMode} />
            </div>
        );
    }

    switch (slot.type) {
        case 'text':
        case 'manufacturer':
            return (
                <div className={base} style={{ ...bg, ...pri }}>
                    {slot.type === 'manufacturer' && <Building2 size={13} style={sec} />}
                    {Lbl}
                    <span className="text-xs font-medium truncate max-w-full text-center">{slot.value || '–'}</span>
                </div>
            );
        case 'datapoint':
            return (
                <div className={base} style={{ ...bg, ...pri }}>
                    {Lbl}
                    <span className="text-xs font-medium truncate">{value != null ? String(value) : '–'}</span>
                </div>
            );
        case 'battery': {
            const pct = isNaN(num) ? null : Math.round(num);
            return (
                <div className={base} style={{ ...bg, ...pri }}>
                    <BatteryMedium size={13} style={sec} />
                    {Lbl}
                    <span className="text-xs font-medium tabular-nums">{pct != null ? `${pct}%` : '–'}</span>
                </div>
            );
        }
        case 'temperature': {
            const temp = isNaN(num) ? null : num.toFixed(1);
            return (
                <div className={base} style={{ ...bg, ...pri }}>
                    <Thermometer size={13} style={sec} />
                    {Lbl}
                    <span className="text-xs font-medium tabular-nums">{temp ? `${temp} °C` : '–'}</span>
                </div>
            );
        }
        case 'armed': {
            const color = bool ? '#ef4444' : '#22c55e';
            return (
                <div className={base} style={bg}>
                    <Shield size={13} color={color} />
                    {Lbl}
                    <span className="text-xs font-medium" style={{ color }}>
                        {bool ? slot.trueLabel || t('camera.armed') : slot.falseLabel || t('camera.disarmed')}
                    </span>
                </div>
            );
        }
        case 'motion': {
            const color = bool ? '#f59e0b' : undefined;
            return (
                <div className={base} style={bg}>
                    <Activity size={13} color={color} style={color ? undefined : sec} />
                    {Lbl}
                    <span className="text-xs font-medium" style={color ? { color } : pri}>
                        {bool
                            ? slot.trueLabel || t('camera.motionDetected')
                            : slot.falseLabel || t('camera.motionNone')}
                    </span>
                </div>
            );
        }
        default:
            return null;
    }
}

// ── InfoRow ───────────────────────────────────────────────────────────────────

function InfoRow({
    slot,
    value,
    transparent,
    editMode,
}: {
    slot: CameraSlot;
    value: unknown;
    transparent?: boolean;
    editMode?: boolean;
}) {
    const t = useT();
    if (slot.type === 'empty') return null;

    const label = slot.label ?? DEFAULT_LABELS[slot.type];
    const num = slotNum(value);
    const bool = slotBool(value);
    const sec: React.CSSProperties = { color: 'var(--text-secondary)' };
    const pri: React.CSSProperties = { color: 'var(--text-primary)' };
    const rowCls = 'flex items-center gap-1.5 px-2 rounded text-[11px]';
    const rowSty: React.CSSProperties = {
        background: transparent ? 'transparent' : 'var(--app-bg)',
        color: 'var(--text-primary)',
        minHeight: '26px',
        flexShrink: 0,
    };

    if (isCameraActionSlot(slot)) {
        const SlotIcon = slot.icon ? getWidgetIcon(slot.icon, null) : null;
        return (
            <div className={rowCls} style={rowSty}>
                {SlotIcon && <SlotIcon size={11} style={sec} className="shrink-0" />}
                {label && (
                    <span className="shrink-0 text-[10px] truncate" style={sec}>
                        {label}
                    </span>
                )}
                <span className="flex-1" />
                <SlotControl slot={slot} value={value} editMode={!!editMode} />
            </div>
        );
    }

    let icon: React.ReactNode = null;
    let display: React.ReactNode = '–';
    let valStyle: React.CSSProperties = pri;

    switch (slot.type) {
        case 'text':
        case 'manufacturer':
            icon = slot.type === 'manufacturer' ? <Building2 size={11} style={sec} /> : null;
            display = slot.value || '–';
            break;
        case 'datapoint':
            display = value != null ? String(value) : '–';
            break;
        case 'battery':
            icon = <BatteryMedium size={11} style={sec} />;
            display = !isNaN(num) ? `${Math.round(num)}%` : '–';
            break;
        case 'temperature':
            icon = <Thermometer size={11} style={sec} />;
            display = !isNaN(num) ? `${num.toFixed(1)} °C` : '–';
            break;
        case 'armed':
            valStyle = { color: bool ? '#ef4444' : '#22c55e' };
            icon = <Shield size={11} color={valStyle.color as string} />;
            display = bool ? slot.trueLabel || t('camera.armed') : slot.falseLabel || t('camera.disarmed');
            break;
        case 'motion':
            valStyle = bool ? { color: '#f59e0b' } : pri;
            icon = <Activity size={11} color={bool ? '#f59e0b' : undefined} style={bool ? undefined : sec} />;
            display = bool ? slot.trueLabel || t('camera.motionDetected') : slot.falseLabel || t('camera.motionNone');
            break;
    }

    return (
        <div className={rowCls} style={rowSty}>
            {icon && <span className="shrink-0">{icon}</span>}
            {label && (
                <span className="shrink-0 text-[10px]" style={sec}>
                    {label}
                </span>
            )}
            <span className="flex-1" />
            <span className="font-medium tabular-nums" style={valStyle}>
                {display}
            </span>
        </div>
    );
}

// ── StreamView ────────────────────────────────────────────────────────────────

interface StreamViewProps {
    streamUrl: string;
    mode: StreamMode;
    imgSrc: string;
    fitMode: 'cover' | 'contain';
    loadError: boolean;
    onError: () => void;
    onLoad: () => void;
    showTimestamp: boolean;
    lastRefresh: Date | null;
    editMode: boolean;
    refreshInterval: number;
    title?: string;
    streamSecondsLeft: number | null;
    onFullscreen?: () => void;
    transparent?: boolean;
    /** Bumped on wake-up from standby — folded into the element key to force a reload. */
    wakeNonce: number;
    /** Only relevant for `.html` streams, which render in an iframe. (issues #527/#529) */
    interactionMode: IframeInteractionMode;
    /** Last state the embedded player page reported, null when it never did. */
    playerStatus: PlayerStatus | null;
    onPlayerStatus: (status: PlayerStatus) => void;
    /** Intercom button over an iframe stream; undefined = option off. (#836) */
    talk?: TalkControl;
}

interface TalkControl {
    /** A call is accepted — drives the button. */
    active: boolean;
    /** This copy of the stream carries the microphone. Only one copy may: while
     *  fullscreen is open the tile reconnects without it. */
    micOn: boolean;
    onToggle: () => void;
}

function StreamView(p: StreamViewProps) {
    const t = useT();
    const placeholderBg = p.transparent ? 'transparent' : 'var(--app-bg)';
    const frameRef = useRef<HTMLIFrameElement>(null);
    const onPlayerStatusRef = useRef(p.onPlayerStatus);
    onPlayerStatusRef.current = p.onPlayerStatus;

    // Only this view's own iframe counts — the fullscreen copy has its own listener.
    useEffect(() => {
        if (p.mode !== 'iframe') return;
        const handler = (e: MessageEvent) => {
            if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
            const status = parsePlayerMessage(e.data);
            if (status) onPlayerStatusRef.current(status);
        };
        window.addEventListener('message', handler);
        return () => window.removeEventListener('message', handler);
    }, [p.mode]);

    if (!p.streamUrl) {
        return (
            <div
                className="flex flex-col items-center justify-center h-full gap-1.5"
                style={{ background: placeholderBg }}
            >
                <Camera size={26} style={{ color: 'var(--text-secondary)' }} />
                <span className="text-[10px] opacity-50" style={{ color: 'var(--text-secondary)' }}>
                    {t('iframe.noUrl')}
                </span>
            </div>
        );
    }
    if (p.mode === 'rtsp-hint') {
        return (
            <div
                className="flex flex-col items-center justify-center h-full gap-1 p-2"
                style={{ background: placeholderBg }}
            >
                <Camera size={22} style={{ color: 'var(--text-secondary)' }} />
                <p className="text-[10px] text-center" style={{ color: 'var(--text-secondary)' }}>
                    {t('camera.rtspUnsupported')}
                    <br />
                    <span className="opacity-60">{t('camera.rtspHint')}</span>
                </p>
            </div>
        );
    }

    const hasError = p.loadError && (p.mode === 'img' || p.mode === 'video');
    const frameSrc = p.talk ? talkStreamUrl(p.streamUrl, p.talk.micOn) : p.streamUrl;

    // Countdown color: green → amber ≤60s → red ≤10s
    const sLeft = p.streamSecondsLeft;
    const countdownColor =
        sLeft != null ? (sLeft <= 10 ? '#ef4444' : sLeft <= 60 ? '#f59e0b' : 'rgba(255,255,255,0.7)') : null;

    return (
        <div className="relative h-full w-full overflow-hidden">
            {p.mode === 'iframe' ? (
                <>
                    <iframe
                        ref={frameRef}
                        key={`${frameSrc}#${p.wakeNonce}`}
                        src={frameSrc}
                        title={p.title || t('camera.fallbackTitle')}
                        className="aura-frame-neutral"
                        allow={
                            p.talk
                                ? 'autoplay; fullscreen; picture-in-picture; microphone'
                                : 'autoplay; fullscreen; picture-in-picture'
                        }
                        scrolling={iframeScrollingAttr(p.interactionMode)}
                        style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
                    />
                    {/* Interaction blocker — clicks land on the widget frame and run its
                        click action instead of disappearing into the stream page. (#527) */}
                    {p.interactionMode === 'action' && (
                        <div className="absolute inset-0 z-[1]" style={{ pointerEvents: 'all', cursor: 'default' }} />
                    )}
                    {p.interactionMode !== 'action' && <SwipeEdges />}
                </>
            ) : p.mode === 'video' ? (
                // Muted, or the browser refuses to autoplay without a tap.
                <video
                    key={`${p.imgSrc}#${p.wakeNonce}`}
                    src={p.imgSrc}
                    autoPlay
                    muted
                    playsInline
                    controls
                    onError={p.onError}
                    onLoadedData={p.onLoad}
                    style={{ width: '100%', height: '100%', objectFit: p.fitMode, display: 'block' }}
                />
            ) : (
                // An MJPEG connection dropped during standby never re-opens on its
                // own — the src is unchanged, so only a remount re-requests it.
                // Snapshots keep one element: a remount per refresh shows an empty
                // (black) frame until the next picture has loaded.
                <img
                    key={p.refreshInterval > 0 ? 'snapshot' : `${p.imgSrc}#${p.wakeNonce}`}
                    src={p.imgSrc}
                    alt={p.title || t('camera.fallbackTitle')}
                    onError={p.onError}
                    onLoad={p.onLoad}
                    style={{ width: '100%', height: '100%', objectFit: p.fitMode, display: 'block' }}
                />
            )}

            {p.mode === 'iframe' && p.playerStatus?.state === 'waiting' && p.playerStatus.detail && (
                <div
                    className="absolute bottom-1 left-1/2 -translate-x-1/2 max-w-[90%] px-2 py-0.5 rounded text-[10px] truncate pointer-events-none"
                    style={{ background: 'rgba(0,0,0,0.6)', color: '#fff', zIndex: 2 }}
                >
                    {t('camera.stationBusy', { detail: p.playerStatus.detail })}
                </div>
            )}

            {hasError && (
                <div
                    className="absolute inset-0 flex flex-col items-center justify-center gap-1.5"
                    style={{ background: 'rgba(0,0,0,0.6)' }}
                >
                    <Camera size={24} style={{ color: '#ef4444' }} />
                    <p className="text-xs text-white opacity-80">{t('camera.connectionError')}</p>
                </div>
            )}

            {/* Countdown badge – bottom left */}
            {sLeft != null && !hasError && (
                <div
                    className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-mono flex items-center gap-0.5"
                    style={{ background: 'rgba(0,0,0,0.5)', color: countdownColor ?? '#fff' }}
                >
                    {fmtSeconds(sLeft)}
                </div>
            )}

            {/* Timestamp badge – bottom right */}
            {p.showTimestamp && p.lastRefresh && !hasError && p.mode === 'img' && (
                <div
                    className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-[9px] font-mono"
                    style={{ background: 'rgba(0,0,0,0.5)', color: 'rgba(255,255,255,0.8)' }}
                >
                    {p.lastRefresh.toLocaleTimeString('de-DE', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                    })}
                </div>
            )}

            {p.editMode && (
                <div
                    className="absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase"
                    style={{
                        background:
                            p.mode === 'iframe' ? '#3b82f6' : p.refreshInterval === 0 ? '#ef4444' : 'rgba(0,0,0,0.6)',
                        color: '#fff',
                    }}
                >
                    {p.mode === 'iframe'
                        ? 'HTML'
                        : p.mode === 'video'
                          ? 'VIDEO'
                          : p.refreshInterval === 0
                            ? 'LIVE'
                            : 'CAM'}
                </div>
            )}

            {!p.editMode && p.onFullscreen && !hasError && (
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        p.onFullscreen!();
                    }}
                    className="absolute top-1 right-1 p-1 rounded opacity-0 hover:opacity-100 transition-opacity"
                    style={{
                        background: 'rgba(0,0,0,0.5)',
                        border: 'none',
                        cursor: 'pointer',
                        color: '#fff',
                        lineHeight: 0,
                        // Above the `action`-mode interaction blocker, which would
                        // otherwise swallow the click. (mirrors IframeWidget)
                        zIndex: 2,
                    }}
                >
                    <Maximize2 size={13} />
                </button>
            )}

            {p.talk && p.mode === 'iframe' && <TalkButton talk={p.talk} editMode={p.editMode} />}
        </div>
    );
}

// ── TalkButton ────────────────────────────────────────────────────────────────

function TalkButton({ talk, editMode }: { talk: TalkControl; editMode: boolean }) {
    const t = useT();
    // Browsers hand out the microphone on secure pages only; over plain HTTP the
    // call would connect one-way and look broken, so say why instead.
    const secure = typeof window === 'undefined' || window.isSecureContext;
    const disabled = editMode || !secure;
    const Icon = talk.active ? PhoneOff : Phone;
    return (
        // Top centre: the bottom edge belongs to the stream-full overlay chips.
        <button
            type="button"
            className="aura-camera-talk absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium"
            data-talk={talk.active ? 'active' : 'idle'}
            disabled={disabled}
            onClick={(e) => {
                e.stopPropagation();
                if (!disabled) talk.onToggle();
            }}
            title={secure ? undefined : t('camera.micHttpsTitle')}
            style={{
                background: !secure ? 'rgba(0,0,0,0.6)' : talk.active ? '#ef4444' : '#22c55e',
                color: '#fff',
                border: 'none',
                cursor: disabled ? 'default' : 'pointer',
                // Above the `action`-mode interaction blocker, like the fullscreen button.
                zIndex: 2,
            }}
        >
            <Icon size={14} />
            {!secure ? t('camera.micHttpsOnly') : talk.active ? t('camera.hangUp') : t('camera.answer')}
        </button>
    );
}

// ── FullscreenPortal ──────────────────────────────────────────────────────────

function FullscreenPortal({ svProps, onClose }: { svProps: StreamViewProps; onClose: () => void }) {
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', handler);
        return () => document.removeEventListener('keydown', handler);
    }, [onClose]);

    return createPortal(
        <div
            className="fixed inset-0 flex items-center justify-center"
            style={{ zIndex: 9999, background: 'rgba(0,0,0,0.95)' }}
            onClick={onClose}
        >
            <button
                onClick={onClose}
                className="absolute top-3 right-3 p-2 rounded-full"
                style={{
                    background: 'rgba(255,255,255,0.15)',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#fff',
                    lineHeight: 0,
                    zIndex: 1,
                }}
            >
                <X size={22} />
            </button>
            <div className="w-full h-full" onClick={(e) => e.stopPropagation()}>
                {/* Fullscreen has no click action to protect, so the stream page stays
                    operable here even when the tile blocks interaction. */}
                <StreamView {...svProps} onFullscreen={undefined} interactionMode="contentOnly" />
            </div>
        </div>,
        document.body,
    );
}

// ── StreamCell ────────────────────────────────────────────────────────────────

interface StreamCellProps extends StreamViewProps {
    /** Stream loads on demand (wake-up DP and/or click/view trigger) instead of right away. */
    needsWake: boolean;
    wakeUpMode: WakeUpMode;
    waking: boolean;
    streamReady: boolean;
    stopReason: StopReason;
    doWake: () => void;
    sectionRef?: React.RefObject<HTMLDivElement>;
}

function StreamCell({
    needsWake,
    wakeUpMode,
    waking,
    streamReady,
    stopReason,
    doWake,
    sectionRef,
    editMode,
    ...svProps
}: StreamCellProps) {
    const t = useT();
    const wakeBg = svProps.transparent ? 'transparent' : 'var(--app-bg)';

    // ── onClick: not yet active or stream ended ──────────────────────────────────
    if (needsWake && wakeUpMode === 'onClick' && !waking && !streamReady) {
        const isReactivate = stopReason !== 'initial';
        const label =
            stopReason === 'timeout'
                ? t('camera.streamEnded')
                : stopReason === 'error'
                  ? t('camera.connectionLost')
                  : null;
        return (
            <div
                ref={sectionRef}
                onClick={editMode ? undefined : doWake}
                className="flex flex-col items-center justify-center h-full gap-1.5 select-none"
                style={{ background: wakeBg, cursor: editMode ? 'default' : 'pointer' }}
            >
                <div
                    className="flex items-center justify-center rounded-full w-9 h-9"
                    style={{
                        background: isReactivate ? 'rgba(239,68,68,0.15)' : 'var(--accent)',
                        opacity: isReactivate ? 1 : 0.85,
                        border: isReactivate ? '1.5px solid #ef4444' : 'none',
                    }}
                >
                    {isReactivate ? <RefreshCw size={16} color="#ef4444" /> : <Camera size={18} color="#fff" />}
                </div>
                {label && (
                    <span className="text-[10px] font-medium" style={{ color: '#ef4444' }}>
                        {label}
                    </span>
                )}
                {!editMode && (
                    <span className="text-[10px] opacity-50" style={{ color: 'var(--text-secondary)' }}>
                        {isReactivate ? t('camera.tapReactivate') : t('camera.tapActivate')}
                    </span>
                )}
            </div>
        );
    }

    // ── onView: not yet in viewport ──────────────────────────────────────────────
    if (needsWake && wakeUpMode === 'onView' && !waking && !streamReady) {
        return (
            <div ref={sectionRef} className="flex items-center justify-center h-full" style={{ background: wakeBg }}>
                <Camera size={24} style={{ color: 'var(--text-secondary)', opacity: 0.4 }} />
            </div>
        );
    }

    // ── Waking spinner ───────────────────────────────────────────────────────────
    if (waking) {
        return (
            <div
                ref={sectionRef}
                className="flex flex-col items-center justify-center h-full gap-1.5"
                style={{ background: wakeBg }}
            >
                <Camera size={24} style={{ color: 'var(--accent)' }} />
                <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('camera.activating')}
                </span>
            </div>
        );
    }

    // ── Active stream ────────────────────────────────────────────────────────────
    return (
        <div ref={sectionRef} className="h-full w-full overflow-hidden">
            <StreamView {...svProps} editMode={editMode} />
        </div>
    );
}

// ── Main CameraWidget ─────────────────────────────────────────────────────────

export function CameraWidget({ config, editMode, onNeedsActionButton }: WidgetProps) {
    const t = useT();
    const opts = config.options ?? {};
    const streamUrlMode = (opts.streamUrlMode as string) ?? 'static';
    const rawStreamUrlDp = (opts.streamUrlDp as string) ?? '';
    // Guard against URL-strings accidentally living in streamUrlDp (would crash ioBroker subscribe with "Invalid pattern").
    const isLikelyStateId = !!rawStreamUrlDp && !/[?#&=:\s]/.test(rawStreamUrlDp) && rawStreamUrlDp.includes('.');
    const streamUrlDp = streamUrlMode === 'datapoint' && isLikelyStateId ? rawStreamUrlDp : '';
    const { value: dpStreamUrl } = useDatapoint(streamUrlDp);
    const staticStreamUrl = (opts.streamUrl as string) ?? '';
    const streamUrl = streamUrlDp && dpStreamUrl != null && dpStreamUrl !== '' ? String(dpStreamUrl) : staticStreamUrl;
    const configuredRefresh = (opts.refreshInterval as number) ?? 5;
    const refreshInterval = isMjpegStreamUrl(streamUrl) || detectMode(streamUrl) === 'video' ? 0 : configuredRefresh;
    const fitMode = (opts.fitMode as 'cover' | 'contain') ?? 'cover';
    const showTimestamp = (opts.showTimestamp as boolean) ?? true;
    const wakeUpDp = (opts.wakeUpDp as string) ?? '';
    const wakeUpDelay = (opts.wakeUpDelay as number) ?? 3;
    const wakeUpReadyDp = (opts.wakeUpReadyDp as string) ?? '';
    // When a wake-up DP is configured, never auto-start. Treat stored 'auto' as 'onClick'.
    // Without one the stream starts right away unless a trigger is chosen — a player page
    // that starts the camera itself (eusec "start livestreams on demand") then only loads
    // on tap instead of waking the camera for every open view.
    const _rawWakeUpMode = opts.wakeUpMode as WakeUpMode | undefined;
    const wakeUpMode: WakeUpMode = wakeUpDp
        ? _rawWakeUpMode === 'onView'
            ? 'onView'
            : 'onClick'
        : _rawWakeUpMode === 'onClick' || _rawWakeUpMode === 'onView'
          ? _rawWakeUpMode
          : 'auto';
    const onDemand = wakeUpMode !== 'auto';
    const streamTimeout = (opts.streamTimeout as number) ?? 60;
    const reloadOnWake = (opts.reloadOnWake as boolean) ?? true;
    const videoRatio = (opts.videoRatio as number) ?? 60;
    const infoItems = (opts.infoItems as CameraSlot[]) ?? [];
    const cameraTemplate = (opts.cameraTemplate as CameraTemplateId) ?? 'stream-left';
    const customSlots = (opts.customSlots as CameraSlot[]) ?? [];
    const showTitle = opts.showTitle !== false;
    const showIcon = opts.showIcon !== false;
    const iconSize = useScaledPx((opts.iconSize as number) || 20);
    const titleAlign = (opts.titleAlign as string) ?? 'left';
    const WidgetIcon = getWidgetIcon(opts.icon as string | undefined, Camera);
    const layout = config.layout ?? 'minimal';
    const transparent = !!opts.transparent;

    const mode = detectMode(streamUrl);
    const interactionMode = resolveIframeInteractionMode(opts);

    // A stream torn down while the display slept only comes back on a fresh load
    // (issue #526). The editor is exempt — no live stream to save there.
    const wakeNonce = useWakeReload(reloadOnWake && !editMode && !!streamUrl && mode !== 'rtsp-hint');
    // External "content changed" signal (issue #853): a snapshot gets a fresh
    // cache-busted src below, iframe/MJPEG/video reload through the element key.
    const triggerNonce = useReloadTrigger((opts.reloadDp as string) ?? '');

    // An .html stream renders in an iframe: clicks stay inside that document and
    // never reach the frame's click action, so ask for a host-side action button.
    // The img/rtsp-hint modes are plain host DOM and need nothing. (issue #527)
    // In `action` mode the whole frame is clickable already, in `contentOnly` the
    // click action is deliberately inert — neither wants a button.
    useEffect(() => {
        onNeedsActionButton?.(mode === 'iframe' && interactionMode === 'content');
    }, [onNeedsActionButton, mode, interactionMode]);

    // ── Stream state ─────────────────────────────────────────────────────────────
    const [imgSrc, setImgSrc] = useState('');
    const [loadError, setLoadError] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
    const [waking, setWaking] = useState(false);
    const [streamReady, setStreamReady] = useState(false);
    const [stopReason, setStopReason] = useState<StopReason>('initial');
    const [streamSecondsLeft, setStreamSecondsLeft] = useState<number | null>(null);
    const [playerStatus, setPlayerStatus] = useState<PlayerStatus | null>(null);

    // Intercom button only makes sense for a player page; the editor shows it inert.
    const talkEnabled = !!opts.talk && mode === 'iframe';
    const [talking, setTalking] = useState(false);
    const talkingRef = useRef(false);
    // The widget's PIN (options.actionPin) for the intercom, read from the handlers.
    const pinGate = useWidgetPinGate();
    const pinGateRef = useRef(pinGate);
    pinGateRef.current = pinGate;
    const talkDpRef = useRef('');
    talkDpRef.current = editMode ? '' : ((opts.talkDp as string) ?? '');
    const popupLayer = usePopupLayer();

    const containerRef = useRef<HTMLDivElement>(null);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const wakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const readyUnsubRef = useRef<(() => void) | null>(null);
    const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const consecutiveErrRef = useRef(0);
    const streamReadyRef = useRef(false);
    streamReadyRef.current = streamReady;
    const wakeUpDpRef = useRef(wakeUpDp);
    const wakeUpDelayRef = useRef(wakeUpDelay);
    const wakeUpReadyDpRef = useRef(wakeUpReadyDp);
    wakeUpReadyDpRef.current = editMode ? '' : wakeUpReadyDp;
    const streamTimeoutCfgRef = useRef(streamTimeout);
    wakeUpDpRef.current = wakeUpDp;
    wakeUpDelayRef.current = wakeUpDelay;
    streamTimeoutCfgRef.current = streamTimeout;

    // ── Info DP subscriptions ─────────────────────────────────────────────────────
    const [dpValues, setDpValues] = useState<Record<string, ioBrokerState['val']>>({});

    const allDpKey = useMemo(() => {
        const ids = new Set<string>();
        infoItems.forEach((s) => s.datapoint && ids.add(s.datapoint));
        customSlots.forEach((s) => s.datapoint && ids.add(s.datapoint));
        return [...ids].sort().join(',');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        // eslint-disable-next-line react-hooks/exhaustive-deps
        JSON.stringify(infoItems.map((s) => s.datapoint)),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        JSON.stringify(customSlots.map((s) => s.datapoint)),
    ]);

    useEffect(() => {
        if (!allDpKey) return;
        const ids = allDpKey.split(',').filter(Boolean);
        const unsubs = ids.map((id) =>
            subscribeDpValue(id, (value) => setDpValues((prev) => ({ ...prev, [id]: value }))),
        );
        return () => unsubs.forEach((fn) => fn());
    }, [allDpKey]);

    // ── Wake-up / sleep helpers ───────────────────────────────────────────────────

    function clearCountdown() {
        if (countdownRef.current) {
            clearInterval(countdownRef.current);
            countdownRef.current = null;
        }
        setStreamSecondsLeft(null);
    }

    function startCountdown(seconds: number) {
        clearCountdown();
        setStreamSecondsLeft(seconds);
        countdownRef.current = setInterval(() => {
            setStreamSecondsLeft((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
        }, 1000);
    }

    // ── Intercom (#836) ──────────────────────────────────────────────────────────
    // A call keeps the stream and an enclosing popup open: neither the stream
    // timeout nor the popup's auto-close may cut off someone mid-sentence.

    function startCall() {
        if (talkingRef.current) return;
        talkingRef.current = true;
        setTalking(true);
        clearCountdown();
        if (talkDpRef.current) {
            const dp = talkDpRef.current;
            void runGuarded(pinGateRef.current, dp, () => setStateDirect(dp, true)).then((o) => {
                // PIN prompt cancelled: the call never started.
                if (o === 'cancelled' && talkingRef.current) {
                    talkingRef.current = false;
                    setTalking(false);
                }
            });
        }
    }

    function endCall() {
        if (!talkingRef.current) return;
        talkingRef.current = false;
        setTalking(false);
        if (talkDpRef.current) setStateDirect(talkDpRef.current, false);
    }

    function toggleCall() {
        if (!talkingRef.current) {
            startCall();
            return;
        }
        endCall();
        if (streamReadyRef.current && onDemand && streamTimeoutCfgRef.current > 0) {
            startCountdown(streamTimeoutCfgRef.current);
        }
    }

    useEffect(() => {
        if (!talkEnabled) endCall();
    }, [talkEnabled]);

    // Hang up when the widget goes away — popup closed, tab left, layout switched.
    useEffect(() => () => endCall(), []);

    useEffect(() => {
        if (!talking || !popupLayer) return;
        popupLayer.keepAlive();
        const id = setInterval(() => popupLayer.keepAlive(), 1000);
        return () => clearInterval(id);
    }, [talking, popupLayer]);

    function stopReadyWatch() {
        readyUnsubRef.current?.();
        readyUnsubRef.current = null;
    }

    function doSleep(reason: StopReason = 'initial') {
        endCall();
        if (wakeTimerRef.current) clearTimeout(wakeTimerRef.current);
        stopReadyWatch();
        clearCountdown();
        if (wakeUpDpRef.current) setStateDirect(wakeUpDpRef.current, false);
        consecutiveErrRef.current = 0;
        setWaking(false);
        setStreamReady(false);
        setStopReason(reason);
        setPlayerStatus(null);
    }

    function doWake() {
        if (wakeTimerRef.current) clearTimeout(wakeTimerRef.current);
        stopReadyWatch();
        clearCountdown();
        setStopReason('initial');
        setPlayerStatus(null);
        consecutiveErrRef.current = 0;
        const start = () => {
            if (wakeTimerRef.current) clearTimeout(wakeTimerRef.current);
            stopReadyWatch();
            setWaking(false);
            setStreamReady(true);
            if (streamTimeoutCfgRef.current > 0) {
                startCountdown(streamTimeoutCfgRef.current);
            }
        };
        // Without a wake-up DP the player starts the camera itself — nothing to wait for.
        if (!wakeUpDpRef.current) {
            start();
            return;
        }
        const readyDp = wakeUpReadyDpRef.current;
        if (readyDp) {
            // A recording camera (Ring) only has its clip after the recording — its
            // length, not a fixed delay, decides. Start on the first update after the
            // wake-up; the baseline ts filters a replay of the old value. (#843)
            let baselineTs: number | undefined;
            void getStateDirect(readyDp).then((st) => {
                baselineTs = st?.ts;
            });
            readyUnsubRef.current = subscribeStateDirect(readyDp, (st) => {
                if (st && st.ts !== baselineTs) start();
            });
        }
        setStateDirect(wakeUpDpRef.current, true);
        setWaking(true);
        setStreamReady(false);
        wakeTimerRef.current = readyDp
            ? setTimeout(() => doSleep('error'), READY_WAIT_MAX_S * 1000)
            : setTimeout(start, wakeUpDelayRef.current * 1000);
    }

    // The timeout only runs while the player reports neither 'playing' nor 'waiting':
    // a camera queued behind another one on the HomeBase, or one slow to wake, would
    // otherwise time out before the first picture. Pages that never report keep the
    // plain countdown from doWake().
    function handlePlayerStatus(status: PlayerStatus) {
        setPlayerStatus(status);
        if (!streamReadyRef.current || streamTimeoutCfgRef.current <= 0 || talkingRef.current) return;
        if (status.state === 'playing' || status.state === 'waiting') clearCountdown();
        else if (!countdownRef.current) startCountdown(streamTimeoutCfgRef.current);
    }

    // Countdown reaches 0 → auto-sleep
    useEffect(() => {
        if (streamSecondsLeft === 0 && streamReady) doSleep('timeout');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [streamSecondsLeft]);

    // ── Wake-up effects ────────────────────────────────────────────────────────────

    useEffect(() => {
        // No trigger → stream always ready (no on-demand control needed).
        if (!onDemand && streamUrl) {
            setStreamReady(true);
            return;
        }
        // URL missing, or the stream waits for its click/view trigger.
        setStreamReady(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wakeUpDp, streamUrl, wakeUpMode]);

    useEffect(() => {
        if (!streamUrl || wakeUpMode !== 'onClick') return;
        return () => doSleep();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wakeUpDp, streamUrl, wakeUpMode]);

    useEffect(() => {
        if (!streamUrl || wakeUpMode !== 'onView') return;
        const el = containerRef.current;
        if (!el) return;
        // Skip the initial callback that fires synchronously when observe() is called.
        // We only want to react to the widget *entering* the viewport after page load,
        // not to "it was already visible when the page loaded".
        let initialFire = true;
        const obs = new IntersectionObserver(
            ([entry]) => {
                if (initialFire) {
                    initialFire = false;
                    return;
                }
                if (entry.isIntersecting) doWake();
                else doSleep();
            },
            { threshold: 0.1 },
        );
        obs.observe(el);
        return () => {
            obs.disconnect();
            doSleep();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wakeUpDp, streamUrl, wakeUpMode]);

    // ── Image refresh loop ─────────────────────────────────────────────────────────
    const buildSrc = (url: string) => {
        if (!url || (mode !== 'img' && mode !== 'video')) return url;
        // Resolve after mode detection so an adapter path / base64 snapshot from a
        // datapoint loads too, without changing how the mode itself is derived.
        const resolved = resolveImageSource(url);
        // A clip is rewritten under the same name on every recording — never the cached one.
        if ((refreshInterval === 0 && mode !== 'video') || resolved.startsWith('data:')) return resolved;
        return resolved.includes('?') ? `${resolved}&_t=${Date.now()}` : `${resolved}?_t=${Date.now()}`;
    };

    // A refreshed snapshot is loaded off-screen first and only then swapped in, so
    // the previous picture stays up while the camera answers — like VIS does.
    // A failed preload still hands the URL to the <img>, whose onError then
    // counts it as before.
    const preloadRef = useRef<HTMLImageElement | null>(null);
    const cancelPreload = () => {
        const pending = preloadRef.current;
        if (pending) pending.onload = pending.onerror = null;
        preloadRef.current = null;
    };
    const showSnapshot = (src: string) => {
        cancelPreload();
        if (mode !== 'img' || refreshInterval === 0 || src.startsWith('data:')) {
            setImgSrc(src);
            setLastRefresh(new Date());
            return;
        }
        const img = new Image();
        preloadRef.current = img;
        img.onload = img.onerror = () => {
            if (preloadRef.current !== img) return;
            preloadRef.current = null;
            setImgSrc(src);
            setLastRefresh(new Date());
        };
        img.src = src;
    };

    useEffect(() => {
        if (!streamUrl || !streamReady || (mode !== 'img' && mode !== 'video')) return;
        setLoadError(false);
        showSnapshot(buildSrc(streamUrl));
        if (refreshInterval > 0) {
            intervalRef.current = setInterval(() => showSnapshot(buildSrc(streamUrl)), refreshInterval * 1000);
        }
        return () => {
            if (intervalRef.current) clearInterval(intervalRef.current);
            cancelPreload();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [streamUrl, refreshInterval, streamReady, mode]);

    useEffect(() => {
        if (!triggerNonce || !streamUrl || !streamReady || (mode !== 'img' && mode !== 'video')) return;
        setLoadError(false);
        showSnapshot(buildSrc(streamUrl));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [triggerNonce]);

    // ── Error handler ──────────────────────────────────────────────────────────────
    // For snapshot mode: require 3 consecutive errors before declaring stream dead.
    // For MJPEG (refreshInterval=0): single error is enough (connection closed by server).
    const MAX_ERRORS = refreshInterval > 0 ? 3 : 1;

    function handleStreamError() {
        setLoadError(true);
        if (!onDemand) return;
        consecutiveErrRef.current++;
        if (consecutiveErrRef.current >= MAX_ERRORS) {
            doSleep('error');
        }
    }

    function handleStreamLoad() {
        setLoadError(false);
        consecutiveErrRef.current = 0;
    }

    // ── Shared props ────────────────────────────────────────────────────────────────
    const needsWake = onDemand && !!streamUrl;

    const svProps: StreamViewProps = {
        streamUrl,
        mode,
        imgSrc,
        fitMode,
        loadError,
        onError: handleStreamError,
        onLoad: handleStreamLoad,
        showTimestamp,
        lastRefresh,
        editMode,
        refreshInterval,
        title: config.title,
        streamSecondsLeft,
        onFullscreen: editMode ? undefined : () => setFullscreen(true),
        transparent,
        wakeNonce: wakeNonce + triggerNonce,
        interactionMode,
        playerStatus,
        onPlayerStatus: handlePlayerStatus,
        talk: talkEnabled ? { active: talking, micOn: talking && !fullscreen, onToggle: toggleCall } : undefined,
    };

    const scProps: StreamCellProps = {
        ...svProps,
        needsWake,
        wakeUpMode,
        waking,
        streamReady,
        stopReason,
        doWake,
    };

    const portal = fullscreen ? (
        <FullscreenPortal
            svProps={{ ...svProps, talk: svProps.talk && { ...svProps.talk, micOn: talking } }}
            onClose={() => setFullscreen(false)}
        />
    ) : null;

    // ── MINIMAL layout ──────────────────────────────────────────────────────────────
    if (layout === 'minimal') {
        if (needsWake && wakeUpMode === 'onClick' && !waking && !streamReady) {
            const isReactivate = stopReason !== 'initial';
            return (
                <>
                    <div
                        ref={containerRef}
                        onClick={editMode ? undefined : doWake}
                        className="aura-widget-row flex flex-col items-center justify-center h-full gap-2 select-none rounded-[inherit]"
                        style={{
                            background: transparent ? 'transparent' : 'var(--app-bg)',
                            cursor: editMode ? 'default' : 'pointer',
                        }}
                    >
                        <div
                            className="flex items-center justify-center rounded-full w-10 h-10"
                            style={{
                                background: isReactivate ? 'rgba(239,68,68,0.15)' : 'var(--accent)',
                                opacity: isReactivate ? 1 : 0.85,
                                border: isReactivate ? '1.5px solid #ef4444' : 'none',
                            }}
                        >
                            {isReactivate ? <RefreshCw size={18} color="#ef4444" /> : <Camera size={20} color="#fff" />}
                        </div>
                        <HeaderGroup>
                            {(showTitle || showIcon) && (
                                <TitleRow
                                    align={titleAlign}
                                    className="flex items-center gap-1 min-w-0 max-w-[80%] justify-center"
                                >
                                    {showIcon && (
                                        <WidgetIcon
                                            className="aura-widget-icon"
                                            size={iconSize}
                                            style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                                        />
                                    )}
                                    {showTitle && (
                                        <p
                                            className="aura-widget-title text-xs truncate"
                                            style={{
                                                '--aura-title-color': 'var(--text-secondary)',
                                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                                            }}
                                        >
                                            {config.title}
                                        </p>
                                    )}
                                    <HeaderSlotsInline />
                                </TitleRow>
                            )}
                            <HeaderSlotsRow2 />
                        </HeaderGroup>
                        {stopReason === 'timeout' && (
                            <p className="text-[10px]" style={{ color: '#ef4444' }}>
                                {t('camera.streamEnded')}
                            </p>
                        )}
                        {stopReason === 'error' && (
                            <p className="text-[10px]" style={{ color: '#ef4444' }}>
                                {t('camera.connectionLost')}
                            </p>
                        )}
                        {!editMode && (
                            <p className="text-[10px] opacity-50" style={{ color: 'var(--text-secondary)' }}>
                                {isReactivate ? t('camera.tapReactivate') : t('camera.tapActivate')}
                            </p>
                        )}
                    </div>
                    {portal}
                </>
            );
        }
        if (needsWake && wakeUpMode === 'onView' && !waking && !streamReady) {
            return (
                <>
                    <div
                        ref={containerRef}
                        className="aura-widget-row flex flex-col items-center justify-center h-full gap-2 rounded-[inherit]"
                        style={{ background: transparent ? 'transparent' : 'var(--app-bg)' }}
                    >
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--text-secondary)' }}
                            />
                        )}
                        {showTitle && (
                            <p
                                className="aura-widget-title text-xs truncate max-w-[80%]"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                }}
                            >
                                {config.title}
                            </p>
                        )}
                    </div>
                    {portal}
                </>
            );
        }
        if (waking) {
            return (
                <>
                    <div
                        ref={containerRef}
                        className="aura-widget-row flex flex-col items-center justify-center h-full gap-2 rounded-[inherit]"
                        style={{ background: transparent ? 'transparent' : 'var(--app-bg)' }}
                    >
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--accent)' }}
                            />
                        )}
                        {showTitle && (
                            <p
                                className="aura-widget-title text-xs truncate max-w-[80%]"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                }}
                            >
                                {config.title}
                            </p>
                        )}
                        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {t('camera.activating')}
                        </p>
                    </div>
                    {portal}
                </>
            );
        }
        return (
            <>
                <div
                    ref={containerRef}
                    className="aura-widget-row aura-widget-value h-full w-full overflow-hidden rounded-[inherit]"
                >
                    <StreamView {...svProps} />
                </div>
                {portal}
            </>
        );
    }

    // ── DEFAULT (Standard) layout ───────────────────────────────────────────────────
    if (layout === 'default') {
        const vidH = Math.max(20, Math.min(85, videoRatio));
        return (
            <>
                <div
                    ref={containerRef}
                    className="aura-widget-row h-full w-full overflow-hidden rounded-[inherit] flex flex-col"
                    style={{ background: transparent ? 'transparent' : 'var(--widget-bg)' }}
                >
                    <div style={{ height: `${vidH}%`, flexShrink: 0, overflow: 'hidden' }}>
                        <StreamCell {...scProps} />
                    </div>
                    <div
                        style={{
                            height: `${100 - vidH}%`,
                            overflow: 'hidden auto',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '2px',
                            padding: '4px',
                        }}
                    >
                        <HeaderGroup>
                            {(showTitle || showIcon) && (
                                <TitleRow
                                    align={titleAlign}
                                    className="flex items-center gap-1 shrink-0 min-w-0"
                                    style={{ paddingBottom: '2px' }}
                                >
                                    {showIcon && (
                                        <WidgetIcon
                                            className="aura-widget-icon"
                                            size={iconSize}
                                            style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                                        />
                                    )}
                                    {showTitle && (
                                        <p
                                            className="aura-widget-title text-xs truncate flex-1 min-w-0"
                                            style={{
                                                '--aura-title-color': 'var(--text-secondary)',
                                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                                            }}
                                        >
                                            {config.title}
                                        </p>
                                    )}
                                    <HeaderSlotsInline />
                                </TitleRow>
                            )}
                            <HeaderSlotsRow2 />
                        </HeaderGroup>
                        {infoItems.length === 0 ? (
                            <p
                                className="text-[10px] text-center opacity-40 m-auto"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                {t('camera.noRows')}
                            </p>
                        ) : (
                            infoItems.map((item, i) => (
                                <InfoRow
                                    key={i}
                                    slot={item}
                                    value={item.datapoint ? dpValues[item.datapoint] : undefined}
                                    transparent={transparent}
                                    editMode={editMode}
                                />
                            ))
                        )}
                    </div>
                </div>
                {portal}
            </>
        );
    }

    // ── CUSTOM GRID layout ──────────────────────────────────────────────────────────
    const tmpl = CAMERA_TEMPLATES[cameraTemplate] ?? CAMERA_TEMPLATES['stream-left'];

    if (cameraTemplate === 'stream-full') {
        return (
            <>
                <div
                    ref={containerRef}
                    className="aura-widget-row relative h-full w-full overflow-hidden rounded-[inherit]"
                >
                    <StreamCell {...scProps} />
                    <div
                        className="absolute bottom-0 left-0 right-0 flex gap-1 p-1.5 flex-wrap justify-start items-end pointer-events-none"
                        style={{ background: 'linear-gradient(transparent, rgba(0,0,0,0.55))' }}
                    >
                        {customSlots.map((slot, i) => {
                            if (slot.type === 'empty') return null;
                            const val = slot.datapoint ? dpValues[slot.datapoint] : undefined;
                            const num = slotNum(val);
                            const bool = slotBool(val);
                            const lbl = slot.label ?? DEFAULT_LABELS[slot.type];
                            if (isCameraActionSlot(slot)) {
                                const SlotIcon = slot.icon ? getWidgetIcon(slot.icon, null) : null;
                                return (
                                    // The overlay strip itself is click-through so the stream keeps
                                    // its wake-up/click behaviour — only the control takes clicks.
                                    <span
                                        key={i}
                                        className="text-[10px] px-1.5 py-0.5 rounded font-medium flex items-center gap-1 pointer-events-auto"
                                        style={{
                                            // A bare button carries its own filled shape — the chip
                                            // backdrop would only double it up.
                                            background:
                                                slot.type === 'button' && !lbl && !SlotIcon
                                                    ? 'transparent'
                                                    : 'rgba(0,0,0,0.55)',
                                            color: '#fff',
                                        }}
                                    >
                                        {SlotIcon && <SlotIcon size={11} />}
                                        {lbl && <span style={{ opacity: 0.8 }}>{lbl}</span>}
                                        <SlotControl slot={slot} value={val} editMode={editMode} />
                                    </span>
                                );
                            }
                            let display = '–';
                            let color: string | undefined;
                            switch (slot.type) {
                                case 'text':
                                case 'manufacturer':
                                    display = slot.value || '–';
                                    break;
                                case 'datapoint':
                                    display = val != null ? String(val) : '–';
                                    break;
                                case 'battery':
                                    display = !isNaN(num) ? `${Math.round(num)}%` : '–';
                                    break;
                                case 'temperature':
                                    display = !isNaN(num) ? `${num.toFixed(1)}°C` : '–';
                                    break;
                                case 'armed':
                                    color = bool ? '#ef4444' : '#22c55e';
                                    display = bool
                                        ? slot.trueLabel || t('camera.armed')
                                        : slot.falseLabel || t('common.off');
                                    break;
                                case 'motion':
                                    if (bool) color = '#f59e0b';
                                    display = bool
                                        ? slot.trueLabel || t('camera.motionDetected')
                                        : slot.falseLabel || t('camera.motionNone');
                                    break;
                            }
                            return (
                                <span
                                    key={i}
                                    className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                                    style={{ background: 'rgba(0,0,0,0.55)', color: color ?? '#fff' }}
                                >
                                    {lbl ? `${lbl}: ${display}` : display}
                                </span>
                            );
                        })}
                    </div>
                </div>
                {portal}
            </>
        );
    }

    const filledSlots = customSlots.slice(0, tmpl.slotCount);
    const emptyCount = Math.max(0, tmpl.slotCount - filledSlots.length);

    return (
        <>
            <div
                ref={containerRef}
                className="aura-widget-row h-full w-full overflow-hidden rounded-[inherit]"
                style={{
                    display: 'grid',
                    gap: '2px',
                    gridTemplateColumns: tmpl.gridCols,
                    gridTemplateRows: tmpl.gridRows,
                    gridTemplateAreas: tmpl.gridAreas!,
                    background: transparent ? 'transparent' : 'var(--app-bg)',
                }}
            >
                <div style={{ gridArea: 'stream', overflow: 'hidden', borderRadius: '4px' }}>
                    <StreamCell {...scProps} />
                </div>
                {filledSlots.map((slot, i) => (
                    <div key={i} style={{ gridArea: `slot${i}`, overflow: 'hidden', borderRadius: '4px' }}>
                        <InfoCell
                            slot={slot}
                            value={slot.datapoint ? dpValues[slot.datapoint] : undefined}
                            transparent={transparent}
                            editMode={editMode}
                        />
                    </div>
                ))}
                {Array.from({ length: emptyCount }, (_, i) => (
                    <div
                        key={`pad-${i}`}
                        style={{
                            gridArea: `slot${filledSlots.length + i}`,
                            background: transparent ? 'transparent' : 'var(--app-bg)',
                            borderRadius: '4px',
                        }}
                    />
                ))}
            </div>
            {portal}
        </>
    );
}
