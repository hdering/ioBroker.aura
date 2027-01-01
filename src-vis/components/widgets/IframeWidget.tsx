import { useState, useEffect, useRef, useCallback } from 'react';
import { MonitorDot, AlertTriangle, ExternalLink, X, Minus, Plus, Volume2, VolumeX } from 'lucide-react';
import { useDatapoint } from '../../hooks/useDatapoint';
import type { WidgetProps } from '../../types';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { resolveSandboxAttr, type SandboxPreset } from '../../utils/iframeSandbox';
import { iframeScrollingAttr, resolveIframeInteractionMode } from '../../utils/iframeInteraction';
import { useIframeColorScheme } from '../../hooks/useIframeColorScheme';
import { useIframePinchZoom } from '../../hooks/useIframePinchZoom';
import { useWakeReload } from '../../hooks/useWakeReload';
import { useIframeMute } from '../../hooks/useIframeMute';
import {
    clampIframeZoom,
    iframeZoomStyle,
    readDeviceZoom,
    resolveIframeZoom,
    stepIframeZoom,
    writeDeviceZoom,
} from '../../utils/iframeZoom';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { SwipeEdges } from '../common/SwipeEdges';
import { auraUrl } from '../../utils/basePath';
import { useViewVisible } from '../../contexts/ViewVisibleContext';
import { useInWidgetFullscreen } from '../../contexts/WidgetFullscreenContext';
import { useIframeCoveredByFullscreen } from '../../store/fullscreenIframeStore';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { useT } from '../../i18n';

const LOAD_TIMEOUT_MS = 8000;

export function IframeWidget({ config, onNeedsActionButton }: WidgetProps) {
    const t = useT();
    const opts = config.options ?? {};
    const urlMode = (opts.iframeUrlMode as string) ?? 'static';
    const rawIframeUrlDp = (opts.iframeUrlDp as string) ?? '';
    // Guard against URL-strings accidentally living in iframeUrlDp (would crash ioBroker subscribe with "Invalid pattern").
    const isLikelyStateId = !!rawIframeUrlDp && !/[/?#&=:\s]/.test(rawIframeUrlDp) && rawIframeUrlDp.includes('.');
    const iframeUrlDp = urlMode === 'datapoint' && isLikelyStateId ? rawIframeUrlDp : '';
    const { value: dpUrl } = useDatapoint(iframeUrlDp);
    const staticUrl = (opts.iframeUrl as string) ?? '';
    const rawUrl = iframeUrlDp && dpUrl != null && dpUrl !== '' ? String(dpUrl) : staticUrl;
    const useProxy = !!(opts.useProxy as boolean);
    const url = useProxy && rawUrl ? auraUrl(`/proxy?url=${encodeURIComponent(rawUrl)}`) : rawUrl;
    const keepAlive = (opts.keepAlive as boolean) ?? false;
    // Visited tabs/sections stay mounted while hidden. Without keepAlive the frame
    // is dropped while out of sight — no background traffic — and its next
    // appearance is a fresh load of the configured URL (#65).
    const viewVisible = useViewVisible();
    // Opened fullscreen, the page is there to be used: the blocker that hands the
    // tile's clicks to the click action would only lock it (#813).
    const inFullscreen = useInWidgetFullscreen();
    // While the overlay shows this widget, the tile underneath drops its frame —
    // keepAlive or not — so a stream does not play twice (#904).
    const coveredByFullscreen = useIframeCoveredByFullscreen(config.id, inFullscreen, !!url);
    const unloaded = (!keepAlive && !viewVisible) || coveredByFullscreen;
    const reloadOnWake = (opts.reloadOnWake as boolean) ?? false;
    const storedMode = resolveIframeInteractionMode(opts);
    const interactionMode = inFullscreen && storedMode === 'action' ? 'content' : storedMode;
    const refreshSeconds = (opts.refreshInterval as number) ?? 0;
    const sandboxEnabled = (opts.sandbox as boolean) ?? false;
    const sandboxPreset = opts.sandboxPreset as SandboxPreset | undefined;
    const sandboxCustom = opts.sandboxCustom as string | undefined;
    const baseZoom = clampIframeZoom((opts.iframeZoom as number) ?? 100);
    const zoomControls = (opts.iframeZoomControls as boolean) ?? false;
    const soundControl = (opts.iframeSoundControl as boolean) ?? false;
    const startMuted = (opts.iframeMuted as boolean) ?? false;
    const showTitle = opts.showTitle !== false;
    const showIcon = opts.showIcon !== false;
    const iconSize = useScaledPx((opts.iconSize as number) || 20);
    const titleAlign = (opts.titleAlign as string) ?? 'left';
    const WidgetIcon = getWidgetIcon(opts.icon as string | undefined, MonitorDot);

    const [tick, setTick] = useState(0);
    // Per-device override (issue #667). Seeded once: only this widget ever writes
    // it. Read even with the controls off, so switching them back on in the editor
    // shows the level this device had rather than an empty one.
    const [deviceZoom, setDeviceZoom] = useState<number | null>(() => readDeviceZoom(config.id));
    const [loaded, setLoaded] = useState(false);
    const [timedOut, setTimedOut] = useState(false);
    const [hintDismissed, setHintDismissed] = useState(false);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const frameBoxRef = useRef<HTMLDivElement | null>(null);
    const frameRef = useRef<HTMLIFrameElement | null>(null);
    const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // An embedded player torn down while the display slept only restarts on a
    // fresh load (issue #526). Deliberately overrides keepAlive — a frame kept
    // alive across a standby is exactly the one that never recovers.
    // Fullscreen reloads regardless: a wall tablet parked on a fullscreen stream is
    // the case #526 was about, and an overlay holds no state worth keeping.
    const wakeNonce = useWakeReload((reloadOnWake || inFullscreen) && !!url);
    // Brightness handed down to the embedded page (#663) — no-op in Blink.
    const colorSchemeStyle = useIframeColorScheme(frameBoxRef, opts, rawUrl);

    // Sound of the embedded media (#855): null = the page decides until the first
    // tap. Kept for the session, so a refresh tick does not undo the user's choice.
    const [muted, setMuted] = useState<boolean | null>(startMuted ? true : null);
    useEffect(() => setMuted(startMuted ? true : null), [startMuted]);
    const sound = useIframeMute(frameRef, soundControl || startMuted, muted, setMuted);
    const shownMuted = muted ?? sound.pageMuted ?? false;

    const zoom = resolveIframeZoom(baseZoom, deviceZoom, zoomControls);
    const zoomRef = useRef(zoom);
    zoomRef.current = zoom;
    const applyZoom = useCallback(
        (next: number | null) => {
            setDeviceZoom(next);
            writeDeviceZoom(config.id, next);
        },
        [config.id],
    );
    // Pinch only reaches the host where the blocker swallows the touches; the
    // buttons stay the way in for an operable page (see useIframePinchZoom).
    useIframePinchZoom(
        frameBoxRef,
        zoomControls && interactionMode === 'action',
        () => zoomRef.current,
        setDeviceZoom,
        applyZoom,
    );

    // Reset load state whenever URL or tick changes
    useEffect(() => {
        setLoaded(false);
        setTimedOut(false);
        setHintDismissed(false);
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        if (!url || unloaded) return;
        timeoutRef.current = setTimeout(() => setTimedOut(true), LOAD_TIMEOUT_MS);
        return () => {
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
        };
    }, [url, tick, wakeNonce, unloaded]);

    useEffect(() => {
        if (intervalRef.current) clearInterval(intervalRef.current);
        if (!url || refreshSeconds < 1 || keepAlive || unloaded) return;
        intervalRef.current = setInterval(() => setTick((n) => n + 1), refreshSeconds * 1000);
        return () => {
            if (intervalRef.current) clearInterval(intervalRef.current);
        };
    }, [url, refreshSeconds, keepAlive, unloaded]);

    // In `content` mode the embedded page swallows every click, so the frame's own
    // click action needs a host-side button — WidgetFrame renders it on this signal.
    // `action` has its own blocker overlay (below) and `contentOnly` opts out.
    useEffect(() => {
        onNeedsActionButton?.(!!url && interactionMode === 'content');
    }, [onNeedsActionButton, url, interactionMode]);

    if (!url) {
        return (
            <div className="aura-widget-row flex flex-col h-full">
                <HeaderGroup>
                    {(showTitle || showIcon) && (
                        <TitleRow
                            align={titleAlign}
                            className="flex items-center gap-1 shrink-0 mb-1 min-w-0 px-2 pt-2"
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
                <div
                    className="flex flex-col items-center justify-center flex-1 gap-2"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    <MonitorDot size={32} strokeWidth={1} />
                    <span className="text-xs opacity-60">{t('iframe.noUrl')}</span>
                </div>
            </div>
        );
    }

    const iframeKey = keepAlive ? `ka-${url}-w${wakeNonce}` : `${url}-${tick}-w${wakeNonce}`;

    const sandboxAttr = resolveSandboxAttr(sandboxPreset, sandboxCustom, sandboxEnabled ? 'extended' : 'off');

    return (
        <div className="aura-widget-row flex flex-col h-full">
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-1 shrink-0 mb-1 min-w-0 px-2 pt-2">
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
            <div
                ref={frameBoxRef}
                className="aura-widget-value relative flex-1 overflow-hidden group"
                style={{ borderRadius: 'inherit' }}
            >
                {!unloaded && (
                    <iframe
                        ref={frameRef}
                        key={iframeKey}
                        src={url}
                        sandbox={sandboxAttr}
                        allow="autoplay; fullscreen; picture-in-picture; web-share"
                        title={config.title || 'iFrame'}
                        scrolling={iframeScrollingAttr(interactionMode)}
                        onLoad={() => {
                            setLoaded(true);
                            if (timeoutRef.current) clearTimeout(timeoutRef.current);
                            sound.attach();
                        }}
                        style={{
                            border: 'none',
                            display: 'block',
                            ...iframeZoomStyle(zoom),
                            ...colorSchemeStyle,
                        }}
                    />
                )}
                {/* Interaction blocker — also the click path for the frame's action */}
                {interactionMode === 'action' && (
                    <div
                        className="absolute inset-0 z-[1]"
                        style={{ pointerEvents: 'all', cursor: 'default' }}
                        data-iframe-blocker=""
                    />
                )}
                {interactionMode !== 'action' && <SwipeEdges />}
                {(zoomControls || soundControl) && (
                    <div className="nodrag absolute bottom-1.5 right-1.5 z-[2] flex items-center gap-1.5">
                        {/* Sound (#855) – only a page of Aura's own origin can be reached */}
                        {soundControl && (
                            <button
                                className="aura-sound-ctl w-7 h-7 flex items-center justify-center rounded-md hover:bg-white/15"
                                style={{
                                    background: 'rgba(0,0,0,0.55)',
                                    color: '#fff',
                                    backdropFilter: 'blur(4px)',
                                    opacity: sound.reachable === false ? 0.45 : 1,
                                    cursor: sound.reachable === false ? 'not-allowed' : undefined,
                                }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (sound.reachable !== false) setMuted(!shownMuted);
                                }}
                                title={
                                    sound.reachable === false
                                        ? t('iframe.soundUnreachable')
                                        : shownMuted
                                          ? t('iframe.soundOn')
                                          : t('iframe.soundOff')
                                }
                                data-muted={shownMuted ? 'true' : 'false'}
                            >
                                {shownMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                            </button>
                        )}
                        {/* Zoom controls (#667) – the level they set lives on this device only */}
                        {zoomControls && (
                            <div
                                className="aura-zoom-ctl flex items-center rounded-md overflow-hidden"
                                style={{ background: 'rgba(0,0,0,0.55)', color: '#fff', backdropFilter: 'blur(4px)' }}
                                onClick={(e) => e.stopPropagation()}
                            >
                                <button
                                    onClick={() => applyZoom(stepIframeZoom(zoom, -1))}
                                    className="w-7 h-7 flex items-center justify-center hover:bg-white/15"
                                    title={t('iframe.zoomOut')}
                                >
                                    <Minus size={13} />
                                </button>
                                <button
                                    onClick={() => applyZoom(null)}
                                    className="px-1.5 h-7 text-[10px] tabular-nums hover:bg-white/15"
                                    title={t('iframe.zoomReset')}
                                >
                                    {zoom}%
                                </button>
                                <button
                                    onClick={() => applyZoom(stepIframeZoom(zoom, 1))}
                                    className="w-7 h-7 flex items-center justify-center hover:bg-white/15"
                                    title={t('iframe.zoomIn')}
                                >
                                    <Plus size={13} />
                                </button>
                            </div>
                        )}
                    </div>
                )}
                {/* Load-failure hint – shown after timeout if iframe never fired onLoad */}
                {timedOut && !loaded && !hintDismissed && (
                    <div
                        className="absolute inset-0 z-[3] flex items-center justify-center p-3"
                        style={{
                            background: 'color-mix(in srgb, var(--app-surface) 92%, transparent)',
                            backdropFilter: 'blur(2px)',
                        }}
                    >
                        <div
                            className="w-full max-w-xs rounded-xl p-4 space-y-3"
                            style={{
                                background: 'var(--app-surface)',
                                border: '1px solid var(--app-border)',
                                boxShadow: '0 4px 24px rgba(0,0,0,0.2)',
                            }}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <AlertTriangle size={16} style={{ color: '#f59e0b', flexShrink: 0 }} />
                                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                                        {t('iframe.loadFailTitle')}
                                    </span>
                                </div>
                                <button
                                    onClick={() => setHintDismissed(true)}
                                    className="hover:opacity-70 shrink-0"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <X size={14} />
                                </button>
                            </div>
                            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                                {t('iframe.loadFailCauses')}
                            </p>
                            <ul className="text-xs space-y-1.5" style={{ color: 'var(--text-secondary)' }}>
                                <li className="flex items-start gap-1.5">
                                    <span className="mt-0.5 shrink-0" style={{ color: '#f59e0b' }}>
                                        •
                                    </span>
                                    <span>
                                        <strong style={{ color: 'var(--text-primary)' }}>
                                            {t('iframe.causeCert')}
                                        </strong>{' '}
                                        – {t('iframe.causeCertHint')}
                                    </span>
                                </li>
                                <li className="flex items-start gap-1.5">
                                    <span className="mt-0.5 shrink-0" style={{ color: '#f59e0b' }}>
                                        •
                                    </span>
                                    <span>
                                        <strong style={{ color: 'var(--text-primary)' }}>
                                            {t('iframe.causeMixed')}
                                        </strong>{' '}
                                        – {t('iframe.causeMixedHint')}
                                    </span>
                                </li>
                                <li className="flex items-start gap-1.5">
                                    <span className="mt-0.5 shrink-0" style={{ color: '#f59e0b' }}>
                                        •
                                    </span>
                                    <span>
                                        <strong style={{ color: 'var(--text-primary)' }}>X-Frame-Options</strong> –{' '}
                                        {t('iframe.causeXfoHint')}
                                    </span>
                                </li>
                            </ul>
                            <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-center gap-1.5 w-full text-xs py-2 rounded-lg hover:opacity-80"
                                style={{ background: 'var(--accent)', color: '#fff' }}
                            >
                                <ExternalLink size={12} />
                                {t('iframe.openDirect')}
                            </a>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
