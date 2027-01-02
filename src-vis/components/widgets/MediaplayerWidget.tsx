import { useEffect, useMemo, useState } from 'react';
import {
    Music,
    Play,
    Pause,
    Square,
    SkipBack,
    SkipForward,
    Shuffle,
    Repeat,
    Repeat1,
    Volume2,
    VolumeX,
    Speaker,
} from 'lucide-react';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useIoBroker, getObjectDirect } from '../../hooks/useIoBroker';
import { normalizeStates } from '../../hooks/useDatapointList';
import { baseDpId } from '../../utils/dpRef';
import {
    combinedModeView,
    isCombinedMode,
    modeView,
    nextCombinedValue,
    nextModeValue,
    type ModeKind,
    type ModeMeta,
} from '../../utils/mediaMode';
import { formatMediaTime, mediaTime, mediaTimeDefault } from '../../utils/mediaTime';
import { mediaButtonSizes, roundButtonStyle } from '../../utils/mediaButtons';
import type { WidgetProps, CustomGrid } from '../../types';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { CustomGridView } from './CustomGridView';
import { StatusBadges } from './StatusBadges';
import { useStatusFields } from '../../hooks/useStatusFields';
import { useDashboardMobile } from '../../contexts/DashboardMobileContext';
import { resolveImageSource } from '../../utils/assetUrl';
import { isPlaybackActive } from '../../utils/mediaPlayback';
import { MarqueeText } from './MarqueeText';
import { useScaledPx } from '../../contexts/UiScaleContext';

// ── Types ─────────────────────────────────────────────────────────────────────

type MediaChip = {
    id: string;
    label: string;
    icon?: string;
    dp: string;
    value?: string | number | boolean;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Resolve a cover-art datapoint value into a browser-loadable image src.
 *  - empty / data: / absolute http(s) / protocol-relative → use as-is
 *  - base64 blob (long, no scheme, no slash) → data: URI
 *  - relative path (e.g. Sonos `sonos/coverImage/x.png`) → route through aura's
 *    `/webfs/` proxy. Such paths are served by the ioBroker web adapter, NOT by
 *    aura's own HTTP server, so resolving against `window.location.origin`
 *    directly would 404. `/webfs/` forwards the request to the web backend.
 *  A cache-buster is appended so the image refreshes on track change even when the
 *  adapter keeps writing the same filename (Sonos reuses `<ip>.png` per device).
 *  Title+artist alone was not enough (#782): Sonos often updates the title before
 *  the new image file is written, so the browser cached the OLD picture under the
 *  new track's key and kept it. The cover datapoint's own timestamp and a delayed
 *  second fetch (`pass`) close that window. */
function resolveCoverUrl(raw: string, title: string, artist: string, coverTs: number, pass: number): string {
    const url = resolveImageSource(raw);
    if (!url || url.startsWith('data:')) return url;
    const bust = [title.trim(), artist.trim(), coverTs || '', pass || ''].filter(Boolean).join('|');
    if (!bust) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}_aura_cb=${encodeURIComponent(bust)}`;
}

// ── Sub-components ────────────────────────────────────────────────────────────

function CoverImage({ src, Icon, iconSize }: { src: string; Icon: React.ElementType | null; iconSize: number }) {
    if (src) {
        return <img src={src} alt="" className="w-full h-full rounded-xl object-cover" />;
    }
    return (
        <div
            className="w-full h-full rounded-xl flex items-center justify-center"
            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
        >
            {Icon && <Icon size={iconSize} />}
        </div>
    );
}

function IconBtn({
    icon: Icon,
    size = 'sm',
    px,
    onClick,
    active,
}: {
    icon: React.ElementType;
    size?: 'sm' | 'md';
    /** Configured diameter (options.buttonSize); replaces the built-in size. */
    px?: number;
    onClick: () => void;
    active?: boolean;
}) {
    const sz = px ? Math.round(px / 2) : size === 'sm' ? 14 : 17;
    const pad = size === 'sm' ? 'p-1.5' : 'p-2';
    return (
        <button
            onClick={onClick}
            className={`aura-widget-action aura-ui-zoom relative ${pad} rounded-full hover:opacity-80 transition-opacity`}
            aria-pressed={active}
            style={{
                ...(px ? roundButtonStyle(px) : null),
                background: active ? 'color-mix(in srgb, var(--accent) 13%, transparent)' : 'var(--app-bg)',
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
                border: `1px solid ${active ? 'color-mix(in srgb, var(--accent) 27%, transparent)' : 'var(--app-border)'}`,
            }}
        >
            <Icon size={sz} />
            {active && (
                <span
                    className="absolute left-1/2 -translate-x-1/2 rounded-full pointer-events-none"
                    style={{ bottom: 1, width: 3, height: 3, background: 'var(--accent)' }}
                />
            )}
        </button>
    );
}

/** Title / subtitle text: cut off with an ellipsis, or scrolling when it does not
 *  fit and the marquee option is on (#921). */
function TrackText({ text, marquee }: { text: string; marquee: boolean }) {
    return marquee ? <MarqueeText text={text} /> : <>{text}</>;
}

const COVER_REFETCH_MS = 2500;

/** Shuffle/repeat datapoint: current mode for the button, and the write that steps it (#782).
 *  A datapoint carrying both modes serves both buttons; `stateRef` is the read-only twin some
 *  adapters report the device's own mode in, because they never update the writable one (#1094). */
function useModeDatapoint(ref: string, kind: ModeKind, stateRef: string) {
    const { setState } = useIoBroker();
    const { value: ownValue, state: ownState } = useDatapoint(ref);
    const { value: reported, state: reportedState } = useDatapoint(stateRef);
    const id = baseDpId(ref);
    const [meta, setMeta] = useState<ModeMeta | null>(null);
    useEffect(() => {
        setMeta(null);
        if (!id) return;
        let alive = true;
        getObjectDirect(id)
            .then((obj) => {
                if (!alive || !obj) return;
                const c = obj.common ?? {};
                setMeta({ type: c.type, role: c.role, states: normalizeStates(c.states) });
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [id]);
    // The newer of the two: a click shows at once, the next report of the device corrects it.
    const useReported =
        isCombinedMode(meta?.states) && reported != null && (reportedState?.ts ?? 0) >= (ownState?.ts ?? 0);
    const value = useReported ? reported : ownValue;
    const view = combinedModeView(value, meta, kind) ?? modeView(value, meta);
    const toggle = () => {
        if (id) setState(id, nextCombinedValue(value, meta, kind) ?? nextModeValue(value, meta));
    };
    return { ...view, toggle };
}

/** `common.unit` of a datapoint, '' while unknown. */
function useDpUnit(ref: string): string {
    const id = baseDpId(ref);
    const [unit, setUnit] = useState('');
    useEffect(() => {
        setUnit('');
        if (!id) return;
        let alive = true;
        getObjectDirect(id)
            .then((obj) => {
                if (alive && typeof obj?.common?.unit === 'string') setUnit(obj.common.unit);
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [id]);
    return unit;
}

function PlayPauseBtn({ playing, px, onClick }: { playing: boolean; px?: number; onClick: () => void }) {
    const Icon = playing ? Pause : Play;
    return (
        <button
            onClick={onClick}
            className="aura-widget-action aura-ui-zoom p-2.5 rounded-full hover:opacity-80 transition-opacity"
            style={{
                ...(px ? roundButtonStyle(px) : null),
                background: 'var(--accent)',
                color: '#fff',
                border: 'none',
            }}
        >
            <Icon size={px ? Math.round(px * 0.47) : 18} fill="currentColor" />
        </button>
    );
}

function VolumeSlider({
    pct,
    step,
    onChange,
    compact,
}: {
    pct: number;
    step: number;
    onChange: (p: number) => void;
    compact?: boolean;
}) {
    return (
        <input
            type="range"
            min={0}
            max={100}
            step={step}
            value={pct}
            onChange={(e) => onChange(Number(e.target.value))}
            style={{ accentColor: 'var(--accent)', width: compact ? '72px' : '100%' }}
            className="aura-widget-action nodrag h-1.5 rounded-full appearance-none cursor-pointer"
        />
    );
}

function ChipRow({ chips, onTrigger }: { chips: MediaChip[]; onTrigger: (chip: MediaChip) => void }) {
    return (
        <div className="flex gap-1.5 overflow-x-auto nodrag" style={{ scrollbarWidth: 'none', paddingBottom: '2px' }}>
            {chips.map((chip) => {
                const ChipIcon = getWidgetIcon(chip.icon, Music);
                return (
                    <button
                        key={chip.id}
                        onClick={() => onTrigger(chip)}
                        className="aura-ui-zoom flex items-center gap-1.5 px-3 py-1.5 rounded-full whitespace-nowrap hover:opacity-80 transition-opacity shrink-0"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                            fontSize: '11px',
                        }}
                    >
                        <ChipIcon size={12} />
                        {chip.label}
                    </button>
                );
            })}
        </div>
    );
}

function ProgressBar({ pct, progressStr, durationStr }: { pct: number; progressStr?: string; durationStr?: string }) {
    const hasText = !!(progressStr || durationStr);
    return (
        <div className="space-y-0.5">
            <div className="relative h-1 rounded-full overflow-hidden" style={{ background: 'var(--app-border)' }}>
                <div
                    className="absolute inset-y-0 left-0 rounded-full transition-[width]"
                    style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: 'var(--accent)' }}
                />
            </div>
            {hasText && (
                <div className="flex justify-between" style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>
                    <span>{progressStr ?? ''}</span>
                    <span>{durationStr ?? ''}</span>
                </div>
            )}
        </div>
    );
}

// ── Default custom grid for layout='custom' ───────────────────────────────────

export const DEFAULT_MEDIAPLAYER_GRID: CustomGrid = [
    { type: 'component', componentKey: 'cover', align: 'center', valign: 'middle' },
    { type: 'title', fontSize: 14, bold: true, align: 'left', valign: 'top' },
    { type: 'component', componentKey: 'play-pause', align: 'center', valign: 'middle' },
    { type: 'empty' },
    { type: 'field', fieldKey: 'artist', align: 'left', valign: 'middle' },
    { type: 'component', componentKey: 'volume-slider', align: 'right', valign: 'middle' },
    { type: 'empty' },
    { type: 'component', componentKey: 'chips', align: 'left', valign: 'bottom' },
    { type: 'empty' },
];

// ── Main widget ───────────────────────────────────────────────────────────────

export function MediaplayerWidget({ config }: WidgetProps) {
    const o = config.options ?? {};
    const layout = config.layout ?? 'default';
    const { setState } = useIoBroker();
    const isMobile = useDashboardMobile();

    const { value: title } = useDatapoint((o.titleDp as string) ?? '');
    const { value: artist } = useDatapoint((o.artistDp as string) ?? '');
    const { value: album } = useDatapoint((o.albumDp as string) ?? '');
    const { value: cover, state: coverState } = useDatapoint((o.coverDp as string) ?? '');
    const shuffle = useModeDatapoint((o.shuffleDp as string) ?? '', 'shuffle', (o.modeStateDp as string) ?? '');
    const repeat = useModeDatapoint((o.repeatDp as string) ?? '', 'repeat', (o.modeStateDp as string) ?? '');
    const { value: source } = useDatapoint((o.sourceDp as string) ?? '');
    const { value: playState } = useDatapoint((o.playStateDp as string) ?? '');
    const { value: rawVol } = useDatapoint((o.volumeDp as string) ?? '');
    const { value: muted } = useDatapoint((o.muteDp as string) ?? '');
    const { value: mediaProgress } = useDatapoint((o.mediaProgressDp as string) ?? '');
    const { value: mediaLength } = useDatapoint((o.mediaLengthDp as string) ?? '');
    const { value: mediaProgressStr } = useDatapoint((o.mediaProgressStrDp as string) ?? '');
    const { value: mediaLengthStr } = useDatapoint((o.mediaLengthStrDp as string) ?? '');

    const isPlaying = useMemo(() => isPlaybackActive(playState, o.playValue), [playState, o.playValue]);

    const progressUnit = useDpUnit((o.mediaProgressDp as string) ?? '');
    const lengthUnit = useDpUnit((o.mediaLengthDp as string) ?? '');
    const time = useMemo(
        () => mediaTime({ progress: mediaProgress, length: mediaLength, progressUnit, lengthUnit }),
        [mediaProgress, mediaLength, progressUnit, lengthUnit],
    );

    const progressPct = useMemo(() => {
        if (time.length && time.progress !== undefined) {
            return Math.min(100, Math.max(0, (time.progress / time.length) * 100));
        }
        if (typeof mediaLength === 'number' && mediaLength > 0 && typeof mediaProgress === 'number') {
            return Math.min(100, Math.max(0, (mediaProgress / mediaLength) * 100));
        }
        // Length 0 is a live stream: the position is a time then, not a percentage.
        if (mediaLength === 0) return 0;
        if (typeof mediaProgress === 'number' && mediaProgress >= 0 && mediaProgress <= 100) {
            return mediaProgress;
        }
        return 0;
    }, [time, mediaProgress, mediaLength]);

    // The adapter's own text wins; without one the numbers are formatted (#1094).
    const timeText = (text: unknown, seconds: number | undefined): string | undefined => {
        if (text != null && text !== '') return String(text);
        return seconds === undefined ? undefined : formatMediaTime(seconds);
    };
    const progressStr = timeText(mediaProgressStr, time.progress);
    const durationStr = timeText(mediaLengthStr, time.length);
    // Compact tiles are as flat as their one row: a time line there that nobody asked for
    // would push the content out of the card, so it needs the option or the text datapoints.
    const showTime = o.showTime !== false;
    const showCompactTime = mediaTimeDefault('compact', o) ? showTime : o.showTime === true;

    const { button: btnPx, play: playPx } = mediaButtonSizes(o);
    // Enlarged buttons may not fit beside each other in a narrow tile.
    const wrapControls = btnPx || playPx ? 'flex-wrap' : '';

    const showProgress = !!(o.mediaProgressDp || o.mediaLengthDp);

    const volMin = (o.volumeMin as number) ?? 0;
    const volMax = (o.volumeMax as number) ?? 100;
    const volStep = (o.volumeStep as number) ?? 1;
    const volRange = volMax - volMin || 1;

    const volPct =
        typeof rawVol === 'number' ? Math.min(100, Math.max(0, Math.round(((rawVol - volMin) / volRange) * 100))) : 0;

    const writeVol = (pct: number) => {
        if (!o.volumeDp) return;
        const raw = volMin + (pct / 100) * volRange;
        const stepped = Math.round(raw / volStep) * volStep;
        setState(o.volumeDp as string, stepped);
    };

    const trigger = (dp?: unknown) => {
        if (typeof dp === 'string' && dp) setState(dp, true);
    };

    const handlePlayPause = () => {
        if (isPlaying) trigger(o.pauseDp);
        else trigger(o.playDp);
    };

    const handleChip = (chip: MediaChip) => {
        if (!chip.dp) return;
        setState(chip.dp, chip.value !== undefined ? chip.value : true);
    };

    // muteViaVolume: Mute durch Volume=0 (z.B. Alexa unterstützt kein echtes Mute-Write)
    const muteViaVolume = !!o.muteViaVolume;
    const [savedVolPct, setSavedVolPct] = useState<number | null>(null);
    const isActuallyMuted = muteViaVolume ? volPct === 0 : Boolean(muted);

    const handleMute = () => {
        if (muteViaVolume) {
            if (volPct === 0) {
                writeVol(savedVolPct ?? 50);
                setSavedVolPct(null);
            } else {
                setSavedVolPct(volPct);
                writeVol(0);
            }
        } else if (typeof o.muteDp === 'string' && o.muteDp) {
            setState(o.muteDp, !muted);
        }
    };

    // Sichtbarkeits-Defaults (konfigurierbar via options.show*)
    const showCover = o.showCover !== false;
    const showSubtitle = o.showSubtitle !== false;
    const showSource = o.showSource !== false && !!o.sourceDp;
    const showShuffle = o.showShuffle !== false && !!o.shuffleDp;
    const showRepeat = o.showRepeat !== false && !!o.repeatDp;
    const showPrev = o.showPrev !== false && !!o.prevDp;
    const showNext = o.showNext !== false && !!o.nextDp;
    // Stop has no default button: the editor has offered stopDp for a long time
    // and nothing ever read it, so a configured datapoint is the request for the
    // button. showStop can still switch it off again.
    const showStop = o.showStop !== false && !!o.stopDp;
    const showVolume = o.showVolume !== false && !!o.volumeDp;
    const showMute = o.showMute !== false && (!!o.muteDp || muteViaVolume);
    const showVolumePresets = showVolume && o.showVolumePresets !== false;
    const chips = (o.chips as MediaChip[] | undefined) ?? [];
    const showChips = o.showChips !== false && chips.length > 0;

    const titleStr = String(title ?? '');
    const artistStr = String(artist ?? '');
    const albumStr = String(album ?? '');
    const sourceStr = String(source ?? '');
    const coverTs = typeof coverState?.ts === 'number' ? coverState.ts : 0;
    // Second fetch shortly after every change: catches the image file the adapter
    // writes only after it already announced the new track (#782).
    const [coverPass, setCoverPass] = useState(0);
    useEffect(() => {
        setCoverPass(0);
        const t = setTimeout(() => setCoverPass(1), COVER_REFETCH_MS);
        return () => clearTimeout(t);
    }, [cover, coverTs, titleStr, artistStr]);
    const coverStr = useMemo(
        () => resolveCoverUrl(String(cover ?? ''), titleStr, artistStr, coverTs, coverPass),
        [cover, titleStr, artistStr, coverTs, coverPass],
    );
    const subtitle = [artistStr, albumStr].filter(Boolean).join(' · ');
    const marquee = o.marquee === true;
    // MarqueeText clips by itself; an ellipsis would only cut its moving track.
    const cut = marquee ? 'min-w-0' : 'truncate';

    const { battery, reach, batteryIcon, reachIcon, statusBadges, statusItemCells } = useStatusFields(config);

    const showIcon = o.showIcon !== false;
    const WidgetIcon = getWidgetIcon(o.icon as string | undefined, Music);
    const iconSize = useScaledPx((o.iconSize as number) || 20);

    // Rows of the fixed layouts, also handed to the custom grid (#768).
    // Default: cover filling the row height, track info and controls beside it.
    const playerMain = (
        <div className="flex gap-3 flex-1 min-h-0">
            {/* Cover: self-stretch + aspect-ratio → quadratisch, so groß wie die Zeile */}
            {showCover && (
                <div
                    className="aura-widget-icon shrink-0 self-stretch rounded-xl overflow-hidden"
                    style={{ '--aura-icon-color': 'var(--text-secondary)', aspectRatio: '1 / 1' }}
                >
                    <CoverImage src={coverStr} Icon={showIcon ? WidgetIcon : null} iconSize={iconSize} />
                </div>
            )}

            {/* Rechte Spalte */}
            <div className="flex flex-col flex-1 min-w-0 gap-1 min-h-0">
                {/* Track info */}
                <div className="shrink-0 space-y-0.5 min-w-0">
                    <p
                        className={`aura-widget-title text-sm font-semibold ${cut} leading-snug`}
                        style={{ '--aura-title-color': 'var(--text-primary)' }}
                    >
                        <TrackText text={titleStr || '–'} marquee={marquee} />
                    </p>
                    {showSubtitle && subtitle && (
                        <p className={`text-xs ${cut}`} style={{ color: 'var(--text-secondary)' }}>
                            <TrackText text={subtitle} marquee={marquee} />
                        </p>
                    )}
                    {showSource && sourceStr && (
                        <p
                            className="flex items-center gap-1 text-[11px] truncate"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            <Speaker size={11} />
                            {sourceStr}
                        </p>
                    )}
                </div>

                {/* Flex-Spacer: schiebt Steuerung nach unten */}
                <div className="flex-1 min-h-0" />

                {/* Fortschrittsbalken */}
                {showProgress && (
                    <div className="shrink-0">
                        <ProgressBar
                            pct={progressPct}
                            progressStr={showTime ? progressStr : undefined}
                            durationStr={showTime ? durationStr : undefined}
                        />
                    </div>
                )}

                {/* Steuerung */}
                <div className={`shrink-0 flex items-center gap-1 ${wrapControls}`}>
                    {showShuffle && (
                        <IconBtn px={btnPx} icon={Shuffle} active={shuffle.active} onClick={shuffle.toggle} />
                    )}
                    {showPrev && <IconBtn px={btnPx} icon={SkipBack} onClick={() => trigger(o.prevDp)} />}
                    <PlayPauseBtn px={playPx} playing={isPlaying} onClick={handlePlayPause} />
                    {showStop && <IconBtn px={btnPx} icon={Square} onClick={() => trigger(o.stopDp)} />}
                    {showNext && <IconBtn px={btnPx} icon={SkipForward} onClick={() => trigger(o.nextDp)} />}
                    {showRepeat && (
                        <IconBtn
                            px={btnPx}
                            icon={repeat.one ? Repeat1 : Repeat}
                            active={repeat.active}
                            onClick={repeat.toggle}
                        />
                    )}
                </div>

                {/* Lautstärke: Mute + voller Slider + Zahl */}
                {(showMute || showVolume) && (
                    <div className="shrink-0 flex items-center gap-1.5">
                        {showMute && (
                            <IconBtn px={btnPx} icon={isActuallyMuted ? VolumeX : Volume2} onClick={handleMute} />
                        )}
                        {showVolume && (
                            <>
                                <VolumeSlider pct={volPct} step={volStep} onChange={writeVol} />
                                <span
                                    className="shrink-0 text-[10px] tabular-nums"
                                    style={{ color: 'var(--text-secondary)', minWidth: '24px' }}
                                >
                                    {volPct}%
                                </span>
                            </>
                        )}
                    </div>
                )}

                {/* Lautstärke-Schnellwahl */}
                {showVolumePresets && (
                    <div className="shrink-0 flex gap-1">
                        {[25, 50, 75, 100].map((p) => (
                            <button
                                key={p}
                                onClick={() => writeVol(p)}
                                className="flex-1 text-[10px] py-0.5 rounded hover:opacity-80 transition-opacity"
                                style={{
                                    background:
                                        volPct === p
                                            ? 'color-mix(in srgb, var(--accent) 13%, transparent)'
                                            : 'var(--app-bg)',
                                    color: volPct === p ? 'var(--accent)' : 'var(--text-secondary)',
                                    border: `1px solid ${volPct === p ? 'color-mix(in srgb, var(--accent) 27%, transparent)' : 'var(--app-border)'}`,
                                }}
                            >
                                {p}%
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
    // Compact: thumbnail, title, controls and volume in one row.
    const compactRow = (
        <div className="flex items-center gap-2 min-w-0">
            {/* Cover thumbnail */}
            {showCover && (
                <div
                    className="aura-widget-icon shrink-0 rounded-md overflow-hidden"
                    style={{ '--aura-icon-color': 'var(--text-secondary)', width: 36, height: 36 }}
                >
                    <CoverImage src={coverStr} Icon={showIcon ? WidgetIcon : null} iconSize={iconSize} />
                </div>
            )}

            {/* Title + Artist */}
            <div className="flex flex-col flex-1 min-w-0 leading-tight">
                <p
                    className={`aura-widget-title text-xs font-semibold ${cut}`}
                    style={{ '--aura-title-color': 'var(--text-primary)' }}
                >
                    <TrackText text={titleStr || '–'} marquee={marquee} />
                </p>
                {showSubtitle && subtitle && (
                    <p className={`text-[10px] ${cut}`} style={{ color: 'var(--text-secondary)' }}>
                        <TrackText text={subtitle} marquee={marquee} />
                    </p>
                )}
            </div>

            {/* Controls */}
            <div className="shrink-0 flex items-center gap-0.5">
                {showPrev && <IconBtn px={btnPx} icon={SkipBack} onClick={() => trigger(o.prevDp)} />}
                <PlayPauseBtn px={playPx} playing={isPlaying} onClick={handlePlayPause} />
                {showStop && <IconBtn px={btnPx} icon={Square} onClick={() => trigger(o.stopDp)} />}
                {showNext && <IconBtn px={btnPx} icon={SkipForward} onClick={() => trigger(o.nextDp)} />}
            </div>

            {/* Volume */}
            {(showMute || showVolume) && (
                <div className="shrink-0 flex items-center gap-1">
                    {showMute && <IconBtn px={btnPx} icon={isActuallyMuted ? VolumeX : Volume2} onClick={handleMute} />}
                    {showVolume && <VolumeSlider pct={volPct} step={volStep} onChange={writeVol} compact />}
                </div>
            )}
        </div>
    );
    const progressBar = (
        <ProgressBar
            pct={progressPct}
            progressStr={showCompactTime ? progressStr : undefined}
            durationStr={showCompactTime ? durationStr : undefined}
        />
    );

    // ── CUSTOM ───────────────────────────────────────────────────────────────────
    if (layout === 'custom') {
        const customGrid = (o.customGrid as CustomGrid | undefined) ?? DEFAULT_MEDIAPLAYER_GRID;
        return (
            <CustomGridView
                config={{ ...config, options: { ...o, customGrid } }}
                value={titleStr}
                extraFields={{
                    title: titleStr,
                    artist: artistStr,
                    album: albumStr,
                    source: sourceStr,
                    volume: `${volPct}%`,
                    battery,
                    reach,
                }}
                extraComponents={{
                    cover: <CoverImage src={coverStr} Icon={showIcon ? WidgetIcon : null} iconSize={iconSize} />,
                    'play-pause': <PlayPauseBtn px={playPx} playing={isPlaying} onClick={handlePlayPause} />,
                    stop: <IconBtn px={btnPx} icon={Square} onClick={() => trigger(o.stopDp)} />,
                    prev: <IconBtn px={btnPx} icon={SkipBack} onClick={() => trigger(o.prevDp)} />,
                    next: <IconBtn px={btnPx} icon={SkipForward} onClick={() => trigger(o.nextDp)} />,
                    shuffle: <IconBtn px={btnPx} icon={Shuffle} active={shuffle.active} onClick={shuffle.toggle} />,
                    repeat: (
                        <IconBtn
                            px={btnPx}
                            icon={repeat.one ? Repeat1 : Repeat}
                            active={repeat.active}
                            onClick={repeat.toggle}
                        />
                    ),
                    mute: <IconBtn px={btnPx} icon={isActuallyMuted ? VolumeX : Volume2} onClick={handleMute} />,
                    'volume-slider': <VolumeSlider pct={volPct} step={volStep} onChange={writeVol} />,
                    chips: showChips ? <ChipRow chips={chips} onTrigger={handleChip} /> : null,
                    'status-badges': statusBadges,
                    ...statusItemCells,
                    'battery-icon': batteryIcon,
                    'reach-icon': reachIcon,
                    player: <div className="w-full h-full flex flex-col">{playerMain}</div>,
                    'player-compact': <div className="w-full">{compactRow}</div>,
                    progress: showProgress ? <div className="w-full">{progressBar}</div> : null,
                    'chips-row': showChips ? (
                        <div className="w-full min-w-0">
                            <ChipRow chips={chips} onTrigger={handleChip} />
                        </div>
                    ) : null,
                }}
            />
        );
    }

    // ── MOBILE: vertikaler Aufbau ────────────────────────────────────────────────
    if (isMobile) {
        return (
            <div className="aura-widget-row flex flex-col gap-3 w-full">
                {/* Cover: halbe Widget-Breite, quadratisch, zentriert */}
                {showCover && (
                    <div
                        className="aura-widget-icon rounded-xl overflow-hidden self-center shrink-0"
                        style={{ '--aura-icon-color': 'var(--text-secondary)', width: '50%', aspectRatio: '1 / 1' }}
                    >
                        <CoverImage src={coverStr} Icon={showIcon ? WidgetIcon : null} iconSize={iconSize} />
                    </div>
                )}

                {/* Titel + Untertitel */}
                <div className="shrink-0 space-y-0.5 text-center min-w-0">
                    <p
                        className={`aura-widget-title text-base font-semibold ${cut}`}
                        style={{ '--aura-title-color': 'var(--text-primary)' }}
                    >
                        <TrackText text={titleStr || '–'} marquee={marquee} />
                    </p>
                    {showSubtitle && subtitle && (
                        <p className={`text-sm ${cut}`} style={{ color: 'var(--text-secondary)' }}>
                            <TrackText text={subtitle} marquee={marquee} />
                        </p>
                    )}
                    {showSource && sourceStr && (
                        <p
                            className="flex items-center justify-center gap-1 text-xs truncate"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            <Speaker size={12} />
                            {sourceStr}
                        </p>
                    )}
                </div>

                {/* Fortschritt */}
                {showProgress && (
                    <div className="shrink-0 px-1">
                        <ProgressBar
                            pct={progressPct}
                            progressStr={
                                (config.layout === 'compact' ? showCompactTime : showTime) ? progressStr : undefined
                            }
                            durationStr={
                                (config.layout === 'compact' ? showCompactTime : showTime) ? durationStr : undefined
                            }
                        />
                    </div>
                )}

                {/* Steuerung */}
                <div className={`shrink-0 flex items-center justify-center gap-2 ${wrapControls}`}>
                    {showShuffle && (
                        <IconBtn px={btnPx} icon={Shuffle} active={shuffle.active} onClick={shuffle.toggle} />
                    )}
                    {showPrev && <IconBtn px={btnPx} icon={SkipBack} size="md" onClick={() => trigger(o.prevDp)} />}
                    <PlayPauseBtn px={playPx} playing={isPlaying} onClick={handlePlayPause} />
                    {showStop && <IconBtn px={btnPx} icon={Square} size="md" onClick={() => trigger(o.stopDp)} />}
                    {showNext && <IconBtn px={btnPx} icon={SkipForward} size="md" onClick={() => trigger(o.nextDp)} />}
                    {showRepeat && (
                        <IconBtn
                            px={btnPx}
                            icon={repeat.one ? Repeat1 : Repeat}
                            active={repeat.active}
                            onClick={repeat.toggle}
                        />
                    )}
                </div>

                {/* Lautstärke */}
                {(showVolume || showMute) && (
                    <div className="shrink-0 space-y-1.5 px-1">
                        <div className="flex items-center gap-2">
                            {showMute && (
                                <IconBtn px={btnPx} icon={isActuallyMuted ? VolumeX : Volume2} onClick={handleMute} />
                            )}
                            {showVolume && <VolumeSlider pct={volPct} step={volStep} onChange={writeVol} />}
                            {showVolume && (
                                <span
                                    className="shrink-0 text-[11px] tabular-nums"
                                    style={{ color: 'var(--text-secondary)', minWidth: '28px', textAlign: 'right' }}
                                >
                                    {volPct} %
                                </span>
                            )}
                        </div>
                        {showVolumePresets && (
                            <div className="flex gap-1.5">
                                {[25, 50, 75, 100].map((p) => (
                                    <button
                                        key={p}
                                        onClick={() => writeVol(p)}
                                        className="flex-1 text-[11px] py-1 rounded-lg hover:opacity-80 transition-opacity"
                                        style={{
                                            background:
                                                volPct === p
                                                    ? 'color-mix(in srgb, var(--accent) 13%, transparent)'
                                                    : 'var(--app-bg)',
                                            color: volPct === p ? 'var(--accent)' : 'var(--text-secondary)',
                                            border: `1px solid ${volPct === p ? 'color-mix(in srgb, var(--accent) 27%, transparent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {p}%
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* Schnellzugriff-Chips */}
                {showChips && (
                    <div className="shrink-0">
                        <ChipRow chips={chips} onTrigger={handleChip} />
                    </div>
                )}

                <div className="shrink-0">
                    <StatusBadges config={config} />
                </div>
            </div>
        );
    }

    // ── COMPACT ──────────────────────────────────────────────────────────────────
    if (layout === 'compact') {
        return (
            <div className="aura-widget-row flex flex-col h-full gap-1 justify-center">
                {compactRow}

                {/* Progress bar */}
                {showProgress && progressBar}

                <StatusBadges config={config} />
            </div>
        );
    }

    // ── DEFAULT ──────────────────────────────────────────────────────────────────
    return (
        <div className="aura-widget-row flex flex-col h-full gap-2" style={{ position: 'relative' }}>
            {playerMain}

            {/* Chip-Zeile (volle Breite) */}
            {showChips && <ChipRow chips={chips} onTrigger={handleChip} />}

            <StatusBadges config={config} />
        </div>
    );
}
