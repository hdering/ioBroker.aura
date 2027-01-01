import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Sun, Moon, Settings, WifiOff } from 'lucide-react';
import {
    useIoBroker,
    setStateDirect,
    getStateDirect,
    subscribeStateDirect,
    prefetchStates,
    setOptimisticEcho,
    getObjectViewDirect,
    setBackendTimingSink,
    wasTabSuspended,
    onTabSuspended,
    chromiumFlavour,
    useRefreshing,
} from './hooks/useIoBroker';
import { useCustomJs } from './hooks/useCustomJs';
import { useCustomCss } from './hooks/useCustomCss';
import { useConfigSync } from './hooks/useConfigSync';
import { useUnlockedContentRefresh } from './hooks/useUnlockedContentRefresh';
import { useAccessViewer } from './hooks/useAccessViewer';
import { isPinExempt, useAccessStore } from './store/accessStore';
import { ReadOnlyBadge } from './components/common/ReadOnlyBadge';
import { useActiveSelectionSync } from './hooks/useActiveSelectionSync';
import { useVersionGuard } from './hooks/useVersionGuard';
import { useConnectionLost } from './hooks/useConnectionLost';
import { useConnectionStore, legacyFingerprintId, isFingerprintClientId } from './store/connectionStore';
import { useGlobalSettingsStore } from './store/globalSettingsStore';
import { useConfigStore } from './store/configStore';
import { useDashboardStore, resolveView, resolveTabBarSettings } from './store/dashboardStore';
import { useNavigationStore } from './store/navigationStore';
import { useThemeStore } from './store/themeStore';
import { bumpThemeEpoch } from './store/themeEpoch';
import { getTheme } from './themes';
import { loadConfigUntilComplete } from './utils/configLoader';
import { checkInstallation } from './utils/installGuard';
import { Dashboard } from './components/layout/Dashboard';
import { BootLoadingContext } from './utils/bootContext';
import { RenderProbe } from './components/layout/RenderProbe';
import { FocusedWidgetContext } from './contexts/FocusedWidgetContext';
import { ScaleProvider, effectiveControlScale } from './contexts/UiScaleContext';
import { TabBar } from './components/layout/TabBar';
import { LayoutDrawer } from './components/layout/LayoutDrawer';
import { MenuItemView } from './components/layout/MenuItemView';
import { useWidgetFullscreenStore } from './store/widgetFullscreenStore';
import { resolveIdleReturn } from './utils/idleReturn';
import {
    effectiveDelayOverride,
    effectiveSnooze,
    syncIdleReturnDps,
    useIdleReturnStore,
} from './store/idleReturnStore';
import {
    useEffectiveBrightnessSource,
    useEffectiveThemeId,
    useEffectiveCustomVars,
    useEffectiveSettings,
} from './hooks/useEffectiveSettings';
import { useSwipeNavigation } from './hooks/useSwipeNavigation';
import { useIconPreload } from './hooks/useIconPreload';
import { useIdleStateDp, restartIdleState } from './hooks/useIdleStateDp';
import { useT } from './i18n';
import { tabBarShowsOnOwn, visibleTabCount } from './utils/tabBarVisible';
import { tabletBandActive } from './utils/flowOrder';
import { deriveHeaderItems, resolveMenuWidget } from './utils/menuItems';
import type { MenuItemContent, Section, Tab, TitleAction } from './store/dashboardStore';

import { discardPendingRam, isScreenshotMode, setFrontendReadOnly } from './store/persistManager';
import { usePopupConfigStore, newTriggerHost } from './store/popupConfigStore';
import { usePopupRuntimeStore } from './store/popupRuntimeStore';
import { DpPopupTriggers } from './components/widgets/popup/DpPopupTriggers';
import { ToastLayer } from './components/messages/ToastLayer';
import { SpeechOutput } from './components/speech/SpeechOutput';
import { MessageBell } from './components/layout/MessageBell';
import type { MessageScope } from './store/messagesStore';
import { NS } from './utils/namespace';
import { themeModeOverride, useThemeModeStore, writeCachedThemeMode, type ThemeMode } from './utils/themeModeCache';
import { baseDpId } from './utils/dpRef';
import { initPerfMetrics, setPerfTracking, reportBackendPing } from './utils/perfMetrics';
import { setBreakdownTracking, recordBackendCall } from './utils/perfBreakdown';
import { PinPrompt } from './components/common/PinPrompt';
import { NoAccessView } from './components/common/NoAccess';
import { ActionPinHost } from './components/common/ActionPinHost';
import { useActionPinStore } from './store/actionPinStore';
import { usePinStore, unlockedReader } from './store/pinStore';
import { useUnlockContentStore } from './store/unlockContentStore';
import {
    activePinKeys,
    pendingPinTarget,
    pinEscapeTarget,
    sectionPinKey,
    tabPinKey,
    unlocksFor,
    type EscapeTarget,
} from './utils/pinLock';
import { pinUnlock, pinOpen } from './utils/pinApi';
import { tabBgImage } from './utils/backgroundImage';
import { findLinkSource } from './utils/tabLink';
import { openActionUrl } from './utils/openActionUrl';
import { BackgroundImageLayer, BG_IMAGE_HOST_STYLE } from './components/common/BackgroundImageLayer';

/** The datapoint that forces a brightness on every device. */
const THEME_MODE_DP = `${NS}.config.themeMode.frontend`;

/**
 * Hand the brightness back to whatever decides it automatically (#640).
 *
 * Clearing it locally is not enough: the mode lives in a datapoint, so the next
 * reload — and every other device — would read the forced value straight back.
 * An empty datapoint is the documented "no mode forced".
 */
function releaseThemeMode(): void {
    themeModeOverride.value = null;
    writeCachedThemeMode(null);
    setStateDirect(THEME_MODE_DP, '');
}

// ── ConnectionBadge ────────────────────────────────────────────────────────

function ConnectionBadge() {
    const { connected } = useIoBroker();
    return (
        <div
            className="flex items-center gap-2 px-3 py-1 rounded-full text-sm font-medium"
            style={{
                background: connected ? 'var(--accent-green)22' : 'var(--accent-red)22',
                color: connected ? 'var(--accent-green)' : 'var(--accent-red)',
            }}
        >
            <span
                className={`w-2 h-2 rounded-full ${connected ? 'animate-pulse' : ''}`}
                style={{ background: connected ? 'var(--accent-green)' : 'var(--accent-red)' }}
            />
            {connected ? 'Verbunden' : 'Getrennt'}
        </div>
    );
}

// ── ConnectionIndicator ────────────────────────────────────────────────────
// Fixed-overlay dot: green for 2 s on startup, red while disconnected.
// Always rendered; visible/hidden via opacity so it never shifts layout.
// When the full badge is active it already shows "Getrennt" – the dot is
// then suppressed for disconnects to avoid duplication.
// While re-reading the datapoints after a wake-up or reconnect (useRefreshing),
// and while there is no connection yet but the offline banner is still within its
// grace period, it shows a thin bar across the top edge instead (.aura-refresh-bar):
// the values on screen may still be the old ones. So the page always says something
// until it is current: the bar while loading, the banner once offline.
// Delayed so a quick refresh does not flicker.

const REFRESH_BAR_DELAY_MS = 300;

function ConnectionIndicator({ showBadge, offline }: { showBadge: boolean; offline: boolean }) {
    const { connected } = useIoBroker();
    const t = useT();
    const refreshing = useRefreshing();
    // The bar also runs while there is no connection yet, until the offline banner
    // takes over (CONNECTION_LOST_GRACE_MS): on start-up and during a reconnect the
    // values on screen are not current either, and a page without any hint would
    // look as if it had finished loading.
    // The screenshot harness runs against a dead proxy target on purpose (see
    // useConnectionLost) — no endless bar there.
    const loading = connected ? refreshing : !offline && !isScreenshotMode();
    const [bar, setBar] = useState(false);
    useEffect(() => {
        if (!loading) {
            setBar(false);
            return;
        }
        const timer = setTimeout(() => setBar(true), REFRESH_BAR_DELAY_MS);
        return () => clearTimeout(timer);
    }, [loading]);
    const [startupVisible, setStartupVisible] = useState(true);
    const wasConnectedRef = useRef(false);
    const [everConnected, setEverConnected] = useState(false);

    // On first connect: mark, then hide green dot after 2 s
    useEffect(() => {
        if (!connected) return;
        if (!wasConnectedRef.current) {
            wasConnectedRef.current = true;
            setEverConnected(true);
            const t = setTimeout(() => setStartupVisible(false), 2000);
            return () => clearTimeout(t);
        }
    }, [connected]);

    // Disconnect dot: red, only relevant once we were connected before
    const disconnectDot = everConnected && !connected && !showBadge;

    const visible = startupVisible || disconnectDot;
    const color = startupVisible && connected ? 'var(--accent-green)' : 'var(--accent-red)';
    // Suppress startup dot if badge covers it and we're connected (badge shows "Verbunden")
    const suppressed = startupVisible && connected && showBadge;

    if (bar && loading) {
        return <div className="aura-refresh-bar" role="status" aria-label={t('connection.refreshing')} />;
    }

    if (!visible || suppressed) return null;

    return (
        <div className="fixed top-3 right-3 z-50 pointer-events-none">
            <span
                className={`block w-3 h-3 rounded-full ${connected ? 'animate-pulse' : ''}`}
                style={{ background: color, boxShadow: `0 0 6px ${color}` }}
            />
        </div>
    );
}

// ── TabSleepHint ────────────────────────────────────────────────────────────
// Chromium's "sleeping tabs" (Edge) / tab freezing (Chrome) suspends a tab that
// sat idle in the background for hours. Waking it now revalidates every
// datapoint (issue #528), so this notice is informational rather than an error —
// it just tells the user why the dashboard stood still and how to opt this page
// out. Only shown on Chromium, where that setting exists, and only after a
// freeze actually happened. Dismissal is permanent per browser profile.

const TAB_SLEEP_DISMISSED_KEY = 'aura-tabsleep-hint-dismissed';

function TabSleepHint() {
    const t = useT();
    const flavour = useMemo(() => chromiumFlavour(), []);
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        if (!flavour) return;
        try {
            if (localStorage.getItem(TAB_SLEEP_DISMISSED_KEY)) return;
        } catch {
            /* storage blocked — show the hint anyway */
        }
        // A freeze that happened before this component mounted still counts.
        if (wasTabSuspended()) setVisible(true);
        return onTabSuspended(() => setVisible(true));
    }, [flavour]);

    if (!visible) return null;

    const dismiss = (): void => {
        try {
            localStorage.setItem(TAB_SLEEP_DISMISSED_KEY, '1');
        } catch {
            /* ignore */
        }
        setVisible(false);
    };

    // Top-right, clearing the connection dot above it — the bottom edge is already
    // taken by the client-ID badge (left) and the guidelines hint (centre).
    return (
        <div
            className="fixed top-12 right-3 z-50 max-w-sm rounded-xl px-4 py-3 shadow-lg text-sm"
            style={{
                background: 'var(--app-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--app-border)',
            }}
        >
            <div className="font-medium mb-1">{t('tabSleep.title')}</div>
            <div style={{ color: 'var(--text-secondary)' }}>{t('tabSleep.body')}</div>
            <div className="mt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {flavour === 'edge' ? t('tabSleep.pathEdge') : t('tabSleep.pathChrome')}
            </div>
            <button
                onClick={dismiss}
                className="mt-3 px-3 py-1 rounded-lg text-xs font-medium hover:opacity-90"
                style={{ background: 'var(--accent)', color: '#fff' }}
            >
                {t('tabSleep.dismiss')}
            </button>
        </div>
    );
}

// ── ConnectionLostBanner ────────────────────────────────────────────────────
// After a few seconds without a socket every widget still shows its last value,
// and a status overview would keep saying "all fine" although nothing is watched
// any more. The banner says so in words; the greyed widgets (data-aura-offline on
// the page root, index.css) say it at a glance.

function ConnectionLostBanner({ since }: { since: number }) {
    const t = useT();
    const time = new Date(since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return (
        <div
            role="status"
            className="aura-offline-banner fixed top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium shadow-lg max-w-[calc(100vw-2rem)]"
            style={{
                // Glass themes give --app-surface an alpha of 0.05–0.38, so the
                // banner alone would let the dashboard show through (#826). The
                // surface is layered over the opaque system Canvas, which
                // follows the theme's color-scheme (light/dark).
                background: 'linear-gradient(var(--app-surface), var(--app-surface)), Canvas',
                color: 'var(--text-primary)',
                border: '1px solid var(--accent-red)',
            }}
        >
            <WifiOff size={14} className="shrink-0" style={{ color: 'var(--accent-red)' }} />
            <span className="truncate">{t('connection.lost', { time })}</span>
        </div>
    );
}

// ── ClientIdBadge ───────────────────────────────────────────────────────────
// Opt-in overlay (global setting, toggled in Settings → Connected Devices) that
// shows THIS device its own client ID, so it can be identified without opening
// the backend. Tap to copy. Fixed bottom-left so it clears the connection dot.

function ClientIdBadge() {
    const { clientId, clientName } = useConnectionStore();
    const [copied, setCopied] = useState(false);

    const copy = () => {
        void navigator.clipboard?.writeText(clientId).then(
            () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
            },
            () => {},
        );
    };

    return (
        <button
            onClick={copy}
            className="fixed bottom-3 left-3 z-50 flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-mono shadow-lg hover:opacity-90"
            style={{
                background: 'var(--app-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--app-border)',
            }}
            title="Client-ID kopieren"
        >
            {clientName && (
                <span className="font-sans font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {clientName}
                </span>
            )}
            <span>
                {copied ? '✓ ' : ''}ID: {clientId}
            </span>
        </button>
    );
}

// Scan widget options for ioBroker DP IDs to warm the prefetch cache.
// Recognizes values in keys whose name ends with "Dp", "Datapoint", or equals "datapoint"/"dpId".
function collectOptionDps(obj: unknown, ids: Set<string>): void {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
        obj.forEach((item) => collectOptionDps(item, ids));
        return;
    }
    for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
        const k = key.toLowerCase();
        if (
            typeof val === 'string' &&
            val &&
            (k === 'datapoint' || k === 'dpid' || k.endsWith('dp') || k.endsWith('datapoint'))
        ) {
            // Strip any JSON-path suffix — the cache is warmed per bare state ID.
            ids.add(baseDpId(val));
        } else if (val && typeof val === 'object') {
            collectOptionDps(val, ids);
        }
    }
}

export default function App() {
    const { tabSlug, layoutSlug, sectionSlug } = useParams<{
        tabSlug?: string;
        layoutSlug?: string;
        sectionSlug?: string;
    }>();
    const navigate = useNavigate();
    const { frontend } = useConfigStore();
    const { setTheme } = useThemeStore();
    const { connected, subscribe } = useIoBroker();
    const { clientId, clientIdPinned, clientName, deviceToken, pinClientId, splitClientId } = useConnectionStore();

    // Wire up passive frontend load-time metrics (initial load, FCP, long tasks).
    useEffect(() => {
        initPerfMetrics();
        // Read the adapter's performance-tracking switches from its native config
        // and gate recording accordingly. perfTracking (page metrics + backend
        // round-trip timing) defaults on; perfWidgetTracking (the costly per-widget
        // instrumentation) defaults off — both overridable in the adapter settings.
        void (async () => {
            try {
                const res = await getObjectViewDirect('instance', 'system.adapter.aura.', 'system.adapter.aura.香');
                const native = (res.rows?.[0]?.value as unknown as { native?: Record<string, unknown> })?.native ?? {};
                const perfTracking = native.perfTracking !== false;
                const perfWidgetTracking = native.perfWidgetTracking === true;
                setPerfTracking(perfTracking);
                setBreakdownTracking({ backend: perfTracking, widget: perfWidgetTracking });
                setBackendTimingSink(perfTracking ? recordBackendCall : null);
            } catch {
                /* config unreadable — keep defaults (page metrics on, per-widget off) */
                setBreakdownTracking({ backend: true, widget: false });
                setBackendTimingSink(recordBackendCall);
            }
        })();
    }, []);

    // Measure a backend round-trip (RTT) once the socket is connected — a clean
    // network-latency signal (spikes over VPN) independent of device/render cost.
    const pingedRef = useRef(false);
    useEffect(() => {
        if (connected && !pingedRef.current) {
            pingedRef.current = true;
            void reportBackendPing();
        }
    }, [connected]);

    // Determine which layout + section to display based on the URL slugs.
    // resolveView also handles legacy `/view/<oldLayoutSlug>` links (old layouts
    // are now sections of the migrated default layout).
    const allLayouts = useDashboardStore((s) => s.layouts);
    // The widget options panel only exists in edit mode, and edit mode only exists in the admin
    // editor — which needs a login and is therefore out of reach for the screenshot harness. In
    // DEV `?shot=1` the harness may switch it on (`__auraShot.setEditMode`) so a test can open a
    // panel; anywhere else this stays false and the frontend is read-only as before.
    const storeEditMode = useDashboardStore((s) => s.editMode);
    const shotEditMode = import.meta.env.DEV && isScreenshotMode() && storeEditMode;
    const view = useMemo(() => resolveView(allLayouts, layoutSlug, sectionSlug), [allLayouts, layoutSlug, sectionSlug]);
    const layout = view?.layout;
    const section = view?.section;
    const tabs = useMemo<Tab[]>(() => section?.tabs ?? [], [section?.tabs]);

    // Effective settings cascade: global → layout → section (per-section overrides).
    const effectiveThemeId = useEffectiveThemeId(layout?.id, section?.id);
    const effectiveSettings = useEffectiveSettings(layout?.id, section?.id);
    const currentTheme = getTheme(effectiveThemeId);
    // Own variables for the brightness that actually paints here (#640) — the
    // scope cascade picks the set, the theme's polarity picks the half.
    const effectiveCustomVars = useEffectiveCustomVars(layout?.id, section?.id, currentTheme.dark);

    /**
     * The brightness this device would show with no mode forced — the browser's
     * own preference while the sync is on, otherwise the polarity of the design
     * that is configured here. The header button compares against it to decide
     * whether a press forces a mode or hands the brightness back (#640).
     */
    // The source in effect HERE — a layout/section may keep its own (#1063).
    const brightnessSource = useEffectiveBrightnessSource(layout?.id, section?.id);
    const brightnessSourceRef = useRef(brightnessSource);
    brightnessSourceRef.current = brightnessSource;
    const automaticBrightness = (): ThemeMode => {
        const { themeId: savedThemeId } = useThemeStore.getState();
        if (brightnessSource === 'browser') {
            return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        }
        return getTheme(section?.settings?.themeId ?? layout?.settings?.themeId ?? savedThemeId).dark
            ? 'dark'
            : 'light';
    };

    // URL base for the current layout+section context. The section segment is only
    // added when the layout has more than one section (single-section layouts keep
    // the shorter `/view/<layout>` form).
    const viewBase = useMemo(() => {
        if (!layout) return '';
        const parts = [`/view/${layout.slug}`];
        if (section && layout.sections.length > 1) parts.push(`s/${section.slug}`);
        return parts.join('/');
    }, [layout, section]);

    // Track viewport width so a docked sidebar layout menu can collapse into an
    // overlay hamburger on mobile — matching the same breakpoint the Dashboard
    // uses to switch to its single-column stack. When the viewport grows back
    // past the breakpoint the sidebar re-docks automatically.
    const [viewportWidth, setViewportWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 0));
    useEffect(() => {
        const onResize = () => setViewportWidth(window.innerWidth);
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onResize);
        return () => {
            window.removeEventListener('resize', onResize);
            window.removeEventListener('orientationchange', onResize);
        };
    }, []);
    const mobileBreakpoint = effectiveSettings.mobileBreakpoint ?? 600;
    const isMobileViewport = viewportWidth > 0 && viewportWidth < mobileBreakpoint;
    // Tablet band (#413) — the same viewport rule the dashboard uses for its column flow.
    const isTabletViewport =
        !isMobileViewport &&
        tabletBandActive(viewportWidth, {
            mobileBreakpoint,
            tabletBreakpoint: effectiveSettings.tabletBreakpoint ?? 0,
        });

    // ── Prefetch (silent, background) ────────────────────────────────────────
    // Warm the state cache for the active tab before widgets mount so they render
    // with real values immediately. Other tabs are prefetched silently in the
    // background after the active tab is ready — no loading screen, no blocking.
    const prefetchDoneRef = useRef(false);

    const datapointsForTab = useCallback(
        (tabId: string): string[] => {
            const tab = tabs.find((t) => t.id === tabId);
            if (!tab) return [];
            const ids = new Set<string>();
            (tab.widgets ?? []).forEach((w) => {
                if (w.datapoint) ids.add(baseDpId(w.datapoint));
                if (w.options) collectOptionDps(w.options, ids);
            });
            return [...ids];
        },
        [tabs],
    );

    // Datapoints of the navigation chromes (header, tab bar, section menu). They live
    // outside tab.widgets, so without this they would only be fetched once their
    // element mounts — queued behind the whole prefetch burst.
    const navDatapoints = useMemo((): string[] => {
        const tabBar = resolveTabBarSettings(
            resolveTabBarSettings(frontend.tabBar, layout?.settings?.tabBar),
            section?.settings?.tabBar,
        );
        const items: MenuItemContent[] = [
            ...deriveHeaderItems(effectiveSettings),
            ...(tabBar.items ?? []),
            ...(effectiveSettings.layoutDrawerItems ?? []),
        ];
        const ids = new Set<string>();
        for (const it of items) {
            if (it.type === 'datapoint' && it.datapointId) ids.add(baseDpId(it.datapointId));
            if (it.type === 'widget') {
                const w = resolveMenuWidget(it, allLayouts)?.widget;
                if (w?.datapoint) ids.add(baseDpId(w.datapoint));
                if (w?.options) collectOptionDps(w.options, ids);
            }
        }
        return [...ids];
    }, [effectiveSettings, frontend.tabBar, layout?.settings?.tabBar, section?.settings?.tabBar, allLayouts]);

    // ── Local active tab state (frontend only — doesn't affect admin editor)
    // URL slug takes priority; fall back to defaultTabId or first tab
    const [activeTabId, setActiveTabId] = useState<string>(() => {
        if (tabSlug && section?.tabs) {
            const tab = section.tabs.find((t) => (t.slug ?? t.id) === tabSlug);
            if (tab) return tab.id;
        }
        return section?.defaultTabId ?? section?.activeTabId ?? tabs[0]?.id ?? '';
    });

    // Mirror the currently displayed layout / section / tab into read-only DPs
    // (aura.<n>.info.active{Layout,Section,Tab}) so scripts can react to it.
    const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId), [tabs, activeTabId]);
    useActiveSelectionSync(connected, layout, section, activeTab);

    // Prefetch active tab on connect, then background-prefetch remaining tabs.
    // Dashboard is always visible immediately — no blocking on prefetch completion.
    useEffect(() => {
        if (!connected || prefetchDoneRef.current || !activeTabId) return;
        prefetchDoneRef.current = true;
        // Navigation chromes are visible on every tab — warm them with the active tab.
        const activeIds = [...navDatapoints, ...datapointsForTab(activeTabId)];
        prefetchStates(activeIds).then(() => {
            // After active tab is warm, silently prefetch remaining tabs
            const otherIds = tabs.filter((t) => t.id !== activeTabId).flatMap((t) => datapointsForTab(t.id));
            if (otherIds.length > 0) void prefetchStates(otherIds);
        });
    }, [connected, activeTabId, datapointsForTab, navDatapoints, tabs]);

    // Reset active tab when the layout's tabs change (e.g. after ioBroker config
    // rehydration). Depend on layout.tabs (not just layout.id) because the loaded
    // layout often keeps the same id as the default (layout-default) while its
    // tabs change completely — without re-validating, activeTabId stays on the
    // stale "default" tab and Dashboard renders nothing in a fresh session.
    // Always respect URL slug first so F5 stays on the correct tab.
    useEffect(() => {
        if (!section?.tabs?.length) return;
        if (tabSlug) {
            const tab = section.tabs.find((t) => (t.slug ?? t.id) === tabSlug);
            if (tab) {
                if (tab.id !== activeTabId) setActiveTabId(tab.id);
                return;
            }
        }
        if (section.tabs.some((t) => t.id === activeTabId)) return;
        setActiveTabId(section.defaultTabId ?? section.tabs[0].id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [layout?.id, section?.id, section?.tabs, tabSlug]);

    // If active tab is disabled, jump to the first visible (non-disabled, non-hidden) tab.
    // Hidden tabs are intentionally not bounced: they stay reachable via their direct slug URL.
    useEffect(() => {
        const active = tabs.find((t) => t.id === activeTabId);
        if (!active || !active.disabled) return;
        const next = tabs.find((t) => !t.disabled && !t.hidden) ?? tabs.find((t) => !t.disabled);
        if (next) setActiveTabId(next.id);
    }, [tabs, activeTabId]);

    // Clear the widget fullscreen overlay whenever the active tab changes.
    const setWidgetFullscreen = useWidgetFullscreenStore((s) => s.setTarget);
    useEffect(() => {
        setWidgetFullscreen(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeTabId]);

    // Silently warm cache for newly-visited tabs (background, non-blocking)
    useEffect(() => {
        if (!connected || !activeTabId) return;
        const ids = datapointsForTab(activeTabId);
        if (ids.length > 0) void prefetchStates(ids);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeTabId, connected]);

    // Keep the module-level optimistic-write flag in sync with the setting.
    useEffect(() => {
        setOptimisticEcho(frontend.optimisticUpdates !== false);
    }, [frontend.optimisticUpdates]);

    // Idle-return: switch to the layout default after configured inactivity period.
    // The configuration is only the baseline — a datapoint may override the delay
    // or pause the whole thing for a while, and a tab may opt out entirely (#638).
    const idleSnooze = useIdleReturnStore(effectiveSnooze);
    const idleDelayOverride = useIdleReturnStore(effectiveDelayOverride);
    const idleTabExempt = tabs.find((t) => t.id === activeTabId)?.idleReturnExempt ?? false;
    const widgetFullscreen = useWidgetFullscreenStore((s) => s.target);
    const { armed: idleReturnEnabled, delaySec: idleReturnDelay } = resolveIdleReturn({
        configEnabled: !!effectiveSettings.idleReturnEnabled,
        configDelay: effectiveSettings.idleReturnDelay ?? 30,
        delayOverride: idleDelayOverride,
        snoozeMinutes: idleSnooze,
        tabExempt: idleTabExempt,
        fullscreen: !!widgetFullscreen,
    });
    // Jump back to the layout default via the URL (not setActiveTabId directly).
    // The default is layout-scoped: the layout's default section and, within it,
    // that section's default tab — regardless of which section/tab the viewer
    // drifted onto (a kiosk left on a secondary section must still come home).
    // Driving the route slug keeps it in sync with activeTabId exactly like a
    // manual tab click does. Setting activeTabId alone left the slug pointing at
    // the previously-viewed tab, so re-clicking that tab was a no-op navigation
    // (slug unchanged → sync effect never fired) and the tab bar felt dead until
    // the user clicked a different tab first. Kept in a ref so the timer always
    // sees the latest layout/route without re-subscribing the listeners.
    const idleReturnNavRef = useRef<() => void>(() => {});
    idleReturnNavRef.current = () => {
        if (!layout) return;
        const targetSection = layout.sections.find((sec) => sec.id === layout.defaultSectionId) ?? layout.sections[0];
        if (!targetSection) return;
        const defaultTabId = targetSection.defaultTabId ?? targetSection.tabs[0]?.id ?? '';
        if (!defaultTabId) return;
        // Already exactly on the default section + default tab → nothing to do.
        if (targetSection.id === section?.id && defaultTabId === activeTabId) return;
        const defaultTab = targetSection.tabs.find((t) => t.id === defaultTabId);
        const tabSlugPart = defaultTab?.slug ?? defaultTabId;
        const base =
            layout.sections.length > 1 ? `/view/${layout.slug}/s/${targetSection.slug}` : `/view/${layout.slug}`;
        navigate(`${base}/tab/${tabSlugPart}`);
    };
    // Publish the armed state for the pause chip (it cannot resolve the scoped
    // settings itself, and "paused" must be distinguishable from "never armed").
    const setIdleReturnState = useIdleReturnStore((s) => s.set);
    useEffect(() => {
        setIdleReturnState({ armed: idleReturnEnabled || idleSnooze > 0 });
    }, [idleReturnEnabled, idleSnooze, setIdleReturnState]);
    useEffect(() => {
        if (!idleReturnEnabled) return;
        let timer: ReturnType<typeof setTimeout>;
        const reset = () => {
            clearTimeout(timer);
            timer = setTimeout(() => idleReturnNavRef.current(), idleReturnDelay * 1000);
        };
        // `scroll` needs the capture phase: the dashboard scrolls inside its own
        // container and a scroll event does not bubble to the window. Without it,
        // reading a long page counted as inactivity (#638).
        const events = ['pointermove', 'keydown', 'touchstart', 'click', 'wheel'] as const;
        events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
        window.addEventListener('scroll', reset, { passive: true, capture: true });
        reset();
        return () => {
            clearTimeout(timer);
            events.forEach((e) => window.removeEventListener(e, reset));
            window.removeEventListener('scroll', reset, { capture: true });
        };
    }, [idleReturnEnabled, idleReturnDelay]);

    // Handle widget click-action tab/layout navigation
    const consumeNav = useNavigationStore((s) => s.consume);
    const pendingNav = useNavigationStore((s) => s.pending);
    const focusWidgetId = useNavigationStore((s) => s.focusWidgetId);
    const setFocusWidget = useNavigationStore((s) => s.setFocusWidget);
    useEffect(() => {
        if (!pendingNav) return;
        const nav = consumeNav();
        if (!nav) return;
        // A navigation intent may reference the layout directly, or (legacy click
        // actions / migrated links) reference what is now a section by its old
        // layoutId. Resolve the target layout + section + tab across the tree.
        const allL = useDashboardStore.getState().layouts;
        let targetLayout = allL.find((l) => l.id === nav.layoutId);
        let targetSection = targetLayout?.sections.find((sec) => sec.id === nav.sectionId);
        // Find the section (and its layout) that actually holds the target tab.
        if (!targetSection) {
            for (const l of allL) {
                const sec = l.sections.find((s) => s.tabs.some((t) => t.id === nav.tabId));
                if (sec) {
                    targetLayout = l;
                    targetSection = sec;
                    break;
                }
            }
        }
        if (!targetLayout || !targetSection) return;
        const targetTab = targetSection.tabs.find((t) => t.id === nav.tabId);
        if (!targetTab) return;
        const tabSl = targetTab.slug ?? targetTab.id;
        const base =
            targetLayout.sections.length > 1
                ? `/view/${targetLayout.slug}/s/${targetSection.slug}`
                : `/view/${targetLayout.slug}`;
        navigate(`${base}/tab/${tabSl}`);
        // Sprung: Widget — pulse-highlight the target widget once the tab is shown.
        // WidgetFrame reads FocusedWidgetContext and applies the highlight while it
        // matches its config.id; setting it after the route switch also scrolls it
        // into view on the freshly mounted tab.
        if (nav.widgetId) setFocusWidget(nav.widgetId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingNav]);

    // Clear the widget highlight after the pulse animation has had time to play.
    useEffect(() => {
        if (!focusWidgetId) return;
        const tid = setTimeout(() => setFocusWidget(null), 3500);
        return () => clearTimeout(tid);
    }, [focusWidgetId, setFocusWidget]);

    // Deliberately NO cross-tab localStorage sync here. An admin in another tab
    // of this browser writes its UNSAVED edits to the very same keys, so
    // rehydrating on `storage` events showed every drag in the frontend before
    // Speichern. Saved changes arrive over the socket (useConfigSync:
    // subscription + 30 s poll) — for this browser like for every other device.

    // Apply effective custom CSS (per-section/layout overrides global when set)
    useCustomCss(layout?.id, section?.id, false);

    // Custom JS — runs always in frontend; installs window.aura helper API.
    useCustomJs(layout?.id, section?.id, false);

    // Apply per-layout / per-section theme overrides on top of global ThemeProvider vars.
    // Written as a scoped <style> rule ([data-aura-app="frontend"] { ... }) so that
    // CSS custom-property inheritance overrides :root values without conflicting with
    // ThemeProvider's effect on document.documentElement (parent effects run after child effects).
    // Both scopes matter: reading only section.settings here meant a design picked
    // for a whole layout never reached the frontend at all (#573).
    const layoutThemeRef = useRef<HTMLStyleElement | null>(null);
    const layoutSettings = layout?.settings;
    const sectionSettings = section?.settings;
    const scopedFontScale = sectionSettings?.fontScale ?? layoutSettings?.fontScale;
    useEffect(() => {
        const overridden =
            sectionSettings?.themeId !== undefined ||
            sectionSettings?.themeIdLight !== undefined ||
            sectionSettings?.themeIdDark !== undefined ||
            // An own brightness source changes the design without any own
            // theme field (#1063) — :root still shows the global brightness.
            sectionSettings?.brightnessSource !== undefined ||
            layoutSettings?.brightnessSource !== undefined ||
            sectionSettings?.customVars !== undefined ||
            sectionSettings?.customVarsLight !== undefined ||
            sectionSettings?.customVarsDark !== undefined ||
            layoutSettings?.themeId !== undefined ||
            layoutSettings?.themeIdLight !== undefined ||
            layoutSettings?.themeIdDark !== undefined ||
            layoutSettings?.customVars !== undefined ||
            layoutSettings?.customVarsLight !== undefined ||
            layoutSettings?.customVarsDark !== undefined ||
            scopedFontScale !== undefined;
        if (!overridden) {
            if (layoutThemeRef.current) {
                layoutThemeRef.current.textContent = '';
                bumpThemeEpoch();
            }
            return;
        }
        if (!layoutThemeRef.current) {
            layoutThemeRef.current = document.createElement('style');
            layoutThemeRef.current.id = 'aura-layout-theme';
            document.head.appendChild(layoutThemeRef.current);
        }
        const vars = { ...currentTheme.vars, ...effectiveCustomVars };
        const declarations = Object.entries(vars)
            .filter(([, v]) => v)
            .map(([k, v]) => `  ${k}: ${v};`)
            .join('\n');
        const fontScaleDecl = scopedFontScale !== undefined ? `\n  --font-scale: ${scopedFontScale};` : '';
        // Native chrome follows `color-scheme`, not our variables: ThemeProvider
        // sets it from the GLOBAL theme, so a layout that overrides a dark global
        // with a light design kept dark scrollbars, selects and date pickers —
        // most visible as a dark scrollbar in a widget whose content outgrows its
        // box. `color-scheme` inherits, so scoping it here is enough.
        const schemeDecl = `\n  color-scheme: ${currentTheme.dark ? 'dark' : 'light'};`;
        layoutThemeRef.current.textContent = `[data-aura-app="frontend"] {\n${declarations}${fontScaleDecl}${schemeDecl}\n}`;
        // Same as in ThemeProvider: the scoped variables are applied, so whoever
        // has to resolve one in JavaScript (the chart canvas) may do it now.
        bumpThemeEpoch();
    }, [layoutSettings, sectionSettings, scopedFontScale, currentTheme, effectiveCustomVars]);

    // ── Load config from ioBroker on first connect ────────────────────────────
    // Frontend is read-only — clear the pending Map after loading remote config.
    // On first store mount in a fresh session (incognito, new device) Zustand
    // persist writes its default state via managedStorage.setItem, which
    // populates `pending` and makes isDirty() return true forever. That would
    // make useConfigSync skip every incoming stateChange (admin layout edits
    // would never propagate without F5).
    const ioBrokerConfigLoaded = useRef(false);
    // State twin of the ref for effects that must wait for the saved config
    // (the icon preload below): the ref never re-renders anything.
    const [configSettled, setConfigSettled] = useState(false);
    useEffect(() => {
        if (!connected || ioBrokerConfigLoaded.current) return;
        ioBrokerConfigLoaded.current = true;
        // Frontend is read-only: ignore _dirty flags (any "dirty" here is just
        // navigation state — remote always wins). includeGlobalSettings=true so
        // defaultDecimals (and other global settings) come from ioBroker rather
        // than each browser's stale localStorage — otherwise a browser that never
        // had the setting written locally renders with the store default (e.g.
        // 2 decimals) while another shows the configured 0.
        // An admin in this same browser may hold unsaved edits (dirty flags in the
        // shared localStorage). This tab shows the saved config regardless, but it
        // must neither overwrite that copy nor clear those flags.
        setFrontendReadOnly(true);
        // Retries while reads fail; group defs / presets count as loaded only once
        // ioBroker actually answered (#800).
        // A config copy of another ioBroker installation on this address is dropped
        // first and the page reloads (#1099).
        void checkInstallation().then((reloading) => {
            if (reloading) return;
            void loadConfigUntilComplete(true, { ignoreDirty: true }).finally(() => {
                discardPendingRam();
                setConfigSettled(true);
            });
        });
    }, [connected]);

    // Icons for devices without internet (#290): load the layout's whole icon
    // inventory once the saved config is here, and remember per device whether
    // the public Iconify hosts are to be skipped on the next boot. The
    // screenshot harness seeds its layouts directly, so there is no remote
    // config to wait for there.
    useIconPreload(layout, !!effectiveSettings.iconsOffline, configSettled || isScreenshotMode());

    // React to external changes on aura.0.config.dashboard (subscription + polling)
    useConfigSync(connected, ioBrokerConfigLoaded, { ignoreDirty: true });
    useUnlockedContentRefresh(connected);
    // Who looks (#1091): restricted views this viewer may see, read-only, start layout.
    useAccessViewer(connected);

    // Start layout per ioBroker user or group (#1091), once per page load. The
    // device comes first: a URL that names a view (the bookmark of a wall tablet,
    // a navigate.target) is left alone — only the bare start page follows the user.
    const accessLoaded = useAccessStore((s) => s.loaded);
    const accessContentLoaded = useAccessStore((s) => s.contentLoaded);
    // A fresh browser has no cached copy: until the saved config and the content of
    // the views this viewer may see are here, an empty tab says "loading", not
    // "no widgets". Capped, so a config that never completes still shows the notice.
    const [bootCapped, setBootCapped] = useState(false);
    useEffect(() => {
        const timer = globalThis.setTimeout(() => setBootCapped(true), 15000);
        return () => clearTimeout(timer);
    }, []);
    const bootLoading = !isScreenshotMode() && !bootCapped && (!configSettled || !accessContentLoaded);
    const startLayout = useAccessStore((s) => s.me?.startLayout ?? null);
    const startLayoutDone = useRef(false);
    useEffect(() => {
        if (startLayoutDone.current || !accessLoaded || !configSettled) return;
        startLayoutDone.current = true;
        if (!startLayout || layoutSlug || sectionSlug || tabSlug) return;
        const target = allLayouts.find((l) => l.id === startLayout || l.slug === startLayout);
        if (target && target.id !== layout?.id) navigate(`/view/${target.slug}`, { replace: true });
    }, [accessLoaded, configSettled, startLayout, layoutSlug, sectionSlug, tabSlug, allLayouts, layout?.id, navigate]);

    // Detect adapter upgrades: if the live adapter version diverges from the
    // bundled one (e.g. after a npm install of a new aura release), reload.
    useVersionGuard();

    // ── Browser-theme sync ────────────────────────────────────────────────────
    // Subscribes to the theme store so it re-applies the correct theme whenever
    // a config sync rehydrates the store and overwrites themeId.
    useEffect(() => {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const applyIfFollowing = () => {
            if (themeModeOverride.value) return; // explicit DP override beats browser
            const {
                followBrowser: fb,
                browserDarkThemeId: dark,
                browserLightThemeId: light,
                themeId,
            } = useThemeStore.getState();
            if (!fb) return;
            const desired = mq.matches ? dark : light;
            if (themeId !== desired) setTheme(desired);
        };
        // The system switching brightness releases a manual override. The header's
        // sun/moon button means "show me the other one now", not "stop following
        // the system for good" — and because the mode lives in a datapoint that
        // every device reads, one press used to disable the automatic switch
        // everywhere until someone cleared it in the admin (#640).
        const onSystemChange = () => {
            // rawMode, not the gated mode: with a fixed global source a layout of
            // its own following the browser still has a forced mode to let go.
            const followsSystem = useThemeStore.getState().followBrowser || brightnessSourceRef.current === 'browser';
            if (followsSystem && useThemeModeStore.getState().rawMode) {
                releaseThemeMode();
            }
            applyIfFollowing();
        };
        applyIfFollowing();
        mq.addEventListener('change', onSystemChange);
        const unsub = useThemeStore.subscribe(applyIfFollowing);
        // Also react to the mode datapoint being cleared — browser sync takes
        // over again the moment the explicit override goes away.
        const unsubMode = useThemeModeStore.subscribe(applyIfFollowing);
        return () => {
            mq.removeEventListener('change', onSystemChange);
            unsub();
            unsubMode();
        };
    }, [setTheme]);

    // ── Datapoint-driven dark/light mode ──────────────────────────────────────
    // Subscribes to aura.0.config.themeMode.frontend ('dark'|'light'|''). The
    // value is a *mode*, not a design: it lives in its own store and is applied
    // on top of the effective theme (resolveThemeModeId), so a design whose
    // polarity already matches stays untouched and the saved themeId is never
    // overwritten. Before that, one press of the header sun/moon button pinned
    // the device to the plain dark/light preset for good and made every design
    // picked in the admin look like it had no effect (#573).
    useEffect(() => {
        // Documentation screenshots pick their own theme; the instance behind the dev proxy
        // must not pull them back to whatever it is set to (that is why the frontend shots
        // used to come out dark). Every other write is blocked in screenshot mode too.
        if (isScreenshotMode()) return;
        return subscribeStateDirect(`${NS}.config.themeMode.frontend`, (state) => {
            if (state?.val == null) return;
            const raw = state.val;
            let mode: ThemeMode | null;
            if (raw === '') mode = null;
            else if (raw === 'dark' || raw === 'light') mode = raw;
            else if (raw === true || raw === 1)
                mode = 'dark'; // legacy boolean
            else if (raw === false || raw === 0)
                mode = 'light'; // legacy boolean
            else return;
            themeModeOverride.value = mode;
            // Remember it so the next reload paints this mode before the socket
            // is even connected (see applyCachedThemeMode in main.tsx).
            writeCachedThemeMode(mode);
        });
    }, []);

    // Activate tab when URL slug changes
    useEffect(() => {
        if (!tabSlug || !tabs.length) return;
        const tab = tabs.find((t) => (t.slug ?? t.id) === tabSlug);
        if (tab && tab.id !== activeTabId) setActiveTabId(tab.id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tabSlug, layout?.id]);

    // Shared navigate handler used by both global and per-client subscriptions
    const handleNavigate = useCallback(
        (val: string, clearId: string) => {
            if (!val) return;
            if (val.startsWith('http://') || val.startsWith('https://') || val.startsWith('//')) {
                window.location.href = val;
            } else if (val.startsWith('/')) {
                // Absolute in-app route, e.g. "/view/haus/tab/buero" or "/tab/buero"
                navigate(val);
            } else if (val.includes('/')) {
                // navigate.target selector value. New form: "<layout>/<section>/<tab>";
                // legacy form: "<layout>/<tab>" (still supported — resolveView treats a
                // non-matching first segment as a section of the default layout).
                const parts = val.split('/').filter(Boolean);
                if (parts.length >= 3) {
                    navigate(`/view/${parts[0]}/s/${parts[1]}/tab/${parts[2]}`);
                } else if (parts.length === 2) {
                    navigate(`/view/${parts[0]}/tab/${parts[1]}`);
                } else {
                    navigate(`/view/${parts[0]}`);
                }
            } else {
                const tab = tabs.find((t) => (t.slug ?? t.id) === val);
                if (tab) setActiveTabId(tab.id);
            }
            // Cleared acknowledged: the command was taken. Left at ack=false it stands
            // as an unconfirmed command in the Admin health check.
            setStateDirect(clearId, '', true);
        },
        [tabs, navigate],
    );

    // Shared popup.open handler (global + per-client). Accepts a popup-view id or
    // name, or a JSON payload {view, dp, title, width, height} where `dp` becomes the
    // view's {{dp}} context and width/height (px) map to popupWidth/popupHeight (#762);
    // `fullscreen: true` covers the whole screen.
    // Clears the datapoint afterwards, like handleNavigate.
    const handlePopupOpen = useCallback((val: string, clearId: string) => {
        if (!val) return;
        let viewRef = val;
        let dp: string | undefined;
        let title: string | undefined;
        let width: number | undefined;
        let height: number | undefined;
        let fullscreen = false;
        if (val.startsWith('{')) {
            try {
                const payload = JSON.parse(val) as {
                    view?: string;
                    dp?: string;
                    title?: string;
                    width?: number | string;
                    height?: number | string;
                    fullscreen?: boolean | string;
                };
                viewRef = String(payload.view ?? '').trim();
                dp = payload.dp ? String(payload.dp) : undefined;
                title = payload.title ? String(payload.title) : undefined;
                const px = (v: unknown) => {
                    const n = Number(v);
                    return v !== undefined && v !== null && v !== '' && Number.isFinite(n) && n > 0
                        ? Math.round(n)
                        : undefined;
                };
                width = px(payload.width);
                height = px(payload.height);
                fullscreen = payload.fullscreen === true || payload.fullscreen === 'true';
            } catch {
                console.warn('[aura] popup.open: invalid JSON payload', val);
                setStateDirect(clearId, '', true);
                return;
            }
        }
        const views = usePopupConfigStore.getState().views;
        const view =
            views.find((v) => v.id === viewRef) ?? views.find((v) => v.name.toLowerCase() === viewRef.toLowerCase());
        if (!view) {
            console.warn('[aura] popup.open: unknown popup view', viewRef);
            setStateDirect(clearId, '', true);
            return;
        }
        const host = newTriggerHost();
        usePopupRuntimeStore.getState().openPopup({
            key: `dp:${clearId}`,
            widget: {
                ...host,
                title: title ?? view.name,
                datapoint: dp ?? '',
                options: {
                    ...host.options,
                    popupWidth: width,
                    popupHeight: height,
                    popupFullscreen: fullscreen || undefined,
                },
            },
            action: { kind: 'popup-view', viewId: view.id, dp },
        });
        setStateDirect(clearId, '', true);
    }, []);

    // popup.close (global + per-client, #861): true closes every open popup on
    // this device; the datapoint resets itself to false like popup.open.
    const handlePopupClose = useCallback((val: unknown, clearId: string) => {
        if (!val || val === 'false' || val === '0') return;
        const runtime = usePopupRuntimeStore.getState();
        // Ends a screensaver cycle like the auto-close timeout (#856); widget-click
        // popups do the same for themselves.
        if (runtime.active) restartIdleState();
        runtime.closeAll();
        setStateDirect(clearId, false, true);
    }, []);

    // Subscribe to global navigate datapoint (affects all clients)
    useEffect(() => {
        const dp = `${NS}.navigate.url`;
        return subscribe(dp, (state) => {
            handleNavigate(String(state.val ?? '').trim(), dp);
        });
    }, [subscribe, layout?.id, handleNavigate]);

    // Register this client in ioBroker on connect and subscribe to per-client navigate.
    // The server-side name (clients.<id>.info.name) is authoritative: once the client
    // exists we NEVER overwrite it from here. Renames always write that DP directly
    // (see ClientsCard.saveName), so re-pushing the local/UA name on reconnect would only
    // ever clobber a name set from another device (where this device's localStorage
    // clientName is empty and the UA fallback "Linux; Android 10; K" would win).
    // We therefore only register — with the local name or the UA fallback — on FIRST
    // contact, when no server name exists yet.
    // `connected` toggles on every websocket reconnect (~10 min); the ref guards against
    // re-running the check on every reconnect within a session — but only once a name
    // actually exists on the server. Latching it on the write itself meant a register
    // that never landed (socket just came up, tab suspended mid-write) was never retried
    // for the lifetime of the page, which on a kiosk tablet is weeks (#532).
    // The ref remembers WHICH id was settled, not just that something was: adopting or
    // pinning an id below changes clientId, and the effect has to run again for the new one.
    const registeredRef = useRef<string | null>(null);
    useEffect(() => {
        if (!connected || registeredRef.current === clientId) return;

        let cancelled = false;
        void (async () => {
            // Anchor the id in localStorage on first contact. Before that, adopt the id
            // this device owned under the old user-agent-based fingerprint, so the update
            // does not orphan an already-named device (#620). Once pinned, the id never
            // moves again — browser updates and resolution changes no longer touch it.
            if (!clientIdPinned) {
                let adopt = clientId;
                const legacy = legacyFingerprintId();
                if (legacy !== clientId) {
                    const legacyName = await getStateDirect(`${NS}.clients.${legacy}.info.name`);
                    if (cancelled) return;
                    if (legacyName && String(legacyName.val ?? '').length > 0) adopt = legacy;
                }
                pinClientId(adopt);
                // Adopted a different id → the effect re-runs and registers under that one.
                if (adopt !== clientId) return;
            }

            const existing = await getStateDirect(`${NS}.clients.${clientId}.info.name`);
            if (cancelled) return;
            // Already registered → server name wins; leave it untouched. The userAgent /
            // resolution are still refreshed via the resolution relay on every connect.
            if (existing && String(existing.val ?? '').length > 0) {
                registeredRef.current = clientId;
                return;
            }

            // First registration: seed the name from this device's stored name, else the
            // UA fallback. Register via relay state (direct setObject is admin-only).
            const initialName = clientName || navigator.userAgent.match(/\(([^)]+)\)/)?.[1] || 'Aura Client';
            setStateDirect(
                `${NS}.clients.register`,
                JSON.stringify({ clientId, name: initialName, userAgent: navigator.userAgent }),
            );
        })();
        return () => {
            cancelled = true;
        };
    }, [connected, clientId, clientIdPinned, clientName, pinClientId]);

    // Report this client's viewport resolution: once on connect and (debounced)
    // whenever the window is resized or the device rotates. The adapter stores it
    // in clients.<id>.info.resolutionWidth / .resolutionHeight.
    // The report also carries this browser's device token; the adapter stores the first
    // one it sees as the owner of the id. Two identical devices (same model, same
    // browser) share a fingerprint and therefore the auto-generated id — the one that
    // finds a foreign token on its id moves to a fresh one instead of reporting (#844).
    // Two twins that start together (power back after an outage) both find no owner
    // yet; the adapter keeps the first token, so the loser checks again shortly after
    // its report instead of sharing the id until the next connect, days later on a kiosk.
    useEffect(() => {
        // Unpinned → the register effect above is about to settle the id; report after.
        if (!connected || !clientIdPinned) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let cancelled = false;
        const rechecks: ReturnType<typeof setTimeout>[] = [];
        const report = () =>
            setStateDirect(
                `${NS}.clients.resolution`,
                JSON.stringify({
                    clientId,
                    width: window.innerWidth,
                    height: window.innerHeight,
                    userAgent: navigator.userAgent,
                    deviceToken,
                }),
            );
        const onResize = () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(report, 500);
        };
        const mayCollide = !!deviceToken && isFingerprintClientId(clientId);
        // true → another browser owns the id; the effect re-runs for the new one and
        // registers it as a new device.
        const leftForeignId = async () => {
            const owner = await getStateDirect(`${NS}.clients.${clientId}.info.deviceToken`);
            if (cancelled) return true;
            const ownerToken = String(owner?.val ?? '');
            if (!ownerToken || ownerToken === deviceToken) return false;
            splitClientId();
            return true;
        };
        void (async () => {
            if (mayCollide && (await leftForeignId())) return;
            report();
            window.addEventListener('resize', onResize);
            window.addEventListener('orientationchange', onResize);
            if (mayCollide)
                for (const ms of [5000, 15000, 30000, 60000]) rechecks.push(setTimeout(() => void leftForeignId(), ms));
        })();
        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
            rechecks.forEach(clearTimeout);
            window.removeEventListener('resize', onResize);
            window.removeEventListener('orientationchange', onResize);
        };
    }, [connected, clientId, clientIdPinned, deviceToken, splitClientId]);

    // Mirror the idle-return control datapoints (global + this client) into the
    // store the timer and the header chip read (#638).
    useEffect(() => syncIdleReturnDps(clientId), [clientId]);

    // Report this device's idle state — the datapoint a screensaver popup trigger watches (#822).
    useIdleStateDp({
        clientId,
        clientReady: clientIdPinned,
        connected,
        enabled: effectiveSettings.idleStateEnabled !== false,
        delaySec: effectiveSettings.idleStateDelay ?? 120,
    });

    // Subscribe to per-client navigate datapoint
    useEffect(() => {
        const dpId = `${NS}.clients.${clientId}.navigate.url`;
        return subscribe(dpId, (state) => {
            handleNavigate(String(state.val ?? '').trim(), dpId);
        });
    }, [subscribe, clientId, layout?.id, handleNavigate]);

    // Subscribe to the popup.open datapoints (global + per client). Same
    // write-then-self-clear contract as navigate.url above.
    // Payload: a popup-view name or id, or JSON {"view":"…","dp":"…","title":"…","width":…,"height":…}.
    useEffect(() => {
        const globalId = `${NS}.popup.open`;
        const clientDpId = `${NS}.clients.${clientId}.popup.open`;
        const unsubGlobal = subscribe(globalId, (state) => {
            handlePopupOpen(String(state.val ?? '').trim(), globalId);
        });
        const unsubClient = subscribe(clientDpId, (state) => {
            handlePopupOpen(String(state.val ?? '').trim(), clientDpId);
        });
        return () => {
            unsubGlobal();
            unsubClient();
        };
    }, [subscribe, clientId, handlePopupOpen]);

    useEffect(() => {
        const globalId = `${NS}.popup.close`;
        const clientDpId = `${NS}.clients.${clientId}.popup.close`;
        const unsubGlobal = subscribe(globalId, (state) => handlePopupClose(state.val, globalId));
        const unsubClient = subscribe(clientDpId, (state) => handlePopupClose(state.val, clientDpId));
        return () => {
            unsubGlobal();
            unsubClient();
        };
    }, [subscribe, clientId, handlePopupClose]);

    const layoutUrlBase = viewBase;

    const showBadge = effectiveSettings.showHeader && effectiveSettings.showConnectionBadge;
    const showClientIdBadge = useGlobalSettingsStore((s) => s.showClientIdBadge);
    const connectionLostSince = useConnectionLost();

    const activeTabSlug = useMemo(() => {
        const t = tabs.find((t) => t.id === activeTabId);
        return t?.slug ?? null;
    }, [tabs, activeTabId]);

    // ── PIN gate ─────────────────────────────────────────────────────────────
    // A section or tab carrying a `pin` renders the unlock keypad instead of its
    // content until the code was entered. The gate sits here, in front of the
    // Dashboard, so it covers every way in equally: a click in the section menu,
    // a click in the tab bar, a widget click-action and a bookmarked slug URL.
    const unlockedPins = usePinStore((s) => s.unlocked);
    const unlockPin = usePinStore((s) => s.unlock);
    const retainPins = usePinStore((s) => s.retain);
    const isPinUnlocked = useMemo(() => unlockedReader(unlockedPins), [unlockedPins]);
    // A linked tab (#896) carries no PIN of its own — it is gated by its original's
    // (section and tab), and the unlock goes out under the original's key, so the
    // server hands back the original's content.
    const linkSrc = useMemo(
        () => (activeTab?.link ? findLinkSource(allLayouts, activeTab.link) : undefined),
        [allLayouts, activeTab],
    );
    const pinGate = useMemo(() => {
        if (shotEditMode) return null;
        const own = pendingPinTarget(section, activeTab?.link ? undefined : activeTab, isPinUnlocked);
        if (own) return { target: own, section, tab: activeTab };
        if (!linkSrc) return null;
        const linked = pendingPinTarget(linkSrc.section, linkSrc.tab, isPinUnlocked);
        // Prompted as a tab: the link's own section stays open and keeps its tab bar.
        return linked
            ? {
                  target: { ...linked, scope: 'tab' as const, name: activeTab?.name ?? linked.name },
                  item: linked.scope === 'section' ? linkSrc.section : linkSrc.tab,
                  section: linkSrc.section,
                  tab: linkSrc.tab,
              }
            : null;
    }, [shotEditMode, section, activeTab, linkSrc, isPinUnlocked]);
    const pinTarget = pinGate?.target ?? null;
    // A view this viewer may not see, shown with a padlock (#1091): nothing to
    // unlock, only the notice in place of the content.
    const noAccess = useMemo(() => {
        if (shotEditMode || pinTarget) return null;
        if (section?.accessLocked) return { scope: 'section' as const, name: section.name };
        if (activeTab?.accessLocked) return { scope: 'tab' as const, name: activeTab.name };
        return null;
    }, [shotEditMode, pinTarget, section, activeTab]);
    const pageBgImage = pinTarget ? undefined : tabBgImage(layout, section, activeTab);

    // Content the server handed back after a successful unlock (RAM-only). Merged
    // over the redacted stubs so the real widgets render once a view is open.
    const unlockedContent = useUnlockContentStore((s) => s.content);
    const setUnlockContent = useUnlockContentStore((s) => s.setContent);
    const retainUnlockContent = useUnlockContentStore((s) => s.retain);

    // Digit count of the pending PIN — drives the keypad; never the PIN itself.
    const promptPinLength = useMemo(() => {
        if (!pinGate) return 4;
        const item =
            'item' in pinGate ? pinGate.item : pinGate.target.scope === 'section' ? pinGate.section : pinGate.tab;
        return item?.pinLength ?? 4;
    }, [pinGate]);

    // The tabs actually rendered: a section unlock swaps in its full tabs, a tab
    // unlock swaps that tab's widgets back in. While still locked, pinTarget wins
    // and PinPrompt renders instead — so this only matters once a view is open.
    const contentOfSection = useCallback(
        (sec: Section): Tab[] => {
            const secEntry = unlockedContent[sectionPinKey(sec.id)];
            const secContent = secEntry?.content as { tabs?: Tab[] } | undefined;
            const base: Tab[] = Array.isArray(secContent?.tabs) ? (secContent!.tabs as Tab[]) : (sec.tabs ?? []);
            return base.map((tb) => {
                const entry = unlockedContent[tabPinKey(sec.id, tb.id)];
                if (!entry) return tb;
                const c = entry.content as Partial<Tab>;
                return {
                    ...tb,
                    widgets: c.widgets ?? tb.widgets,
                    conditions: c.conditions,
                    badges: c.badges,
                    badgeAggregate: c.badgeAggregate,
                    pinProtected: undefined,
                };
            });
        },
        [unlockedContent],
    );
    // A linked tab (#896) shows its original's widgets — unlocked content included.
    // The original's section is read through contentOfSection only, never resolved
    // for links itself, so two sections linking each other cannot loop.
    const tabsOfSection = useCallback(
        (sec: Section): Tab[] =>
            contentOfSection(sec).map((tb) => {
                if (!tb.link) return tb;
                const src = findLinkSource(allLayouts, tb.link);
                const srcTab = src && contentOfSection(src.section).find((x) => x.id === src.tab.id);
                // How the grid fills the window belongs to the widgets (#1147) — unless the link says otherwise.
                return { ...tb, widgets: srcTab?.widgets ?? [], gridFill: tb.gridFill ?? srcTab?.gridFill };
            }),
        [contentOfSection, allLayouts],
    );
    const effectiveTabs = useMemo(() => (section ? tabsOfSection(section) : tabs), [tabs, section, tabsOfSection]);
    // The tab bar gets the stored tabs (their own conditions, badges, PIN stubs) —
    // only a linked tab takes its original's widgets, for the badge aggregate.
    const tabBarTabs = useMemo(
        () =>
            tabs.some((tb) => tb.link)
                ? tabs.map((tb) => (tb.link ? (effectiveTabs.find((e) => e.id === tb.id) ?? tb) : tb))
                : tabs,
        [tabs, effectiveTabs],
    );

    // ── Visited sections stay mounted (#65) ─────────────────────────────────
    // Like visited tabs inside a section (Dashboard's mountedTabIds), a section
    // the user opened keeps its dashboard mounted, only hidden, while another
    // section of the same layout shows — a keepAlive iframe would otherwise start
    // over on its home page after every section switch. Each keeps the tab it was
    // left on. A section that is (again) behind its PIN drops out; a layout switch
    // starts over.
    const [keptSectionIds, setKeptSectionIds] = useState<string[]>([]);
    const keptLayoutRef = useRef(layout?.id);
    const lastTabBySectionRef = useRef(new Map<string, string>());
    useEffect(() => {
        if (keptLayoutRef.current !== layout?.id) {
            keptLayoutRef.current = layout?.id;
            lastTabBySectionRef.current.clear();
            setKeptSectionIds([]);
        }
        if (!section || pinTarget) return;
        setKeptSectionIds((prev) => (prev.includes(section.id) ? prev : [...prev, section.id]));
    }, [layout?.id, section, pinTarget]);
    useEffect(() => {
        if (section && tabs.some((t) => t.id === activeTabId)) lastTabBySectionRef.current.set(section.id, activeTabId);
    }, [section, tabs, activeTabId]);
    const dashboardViews = useMemo(() => {
        if (!layout) return [];
        const ids = section && !keptSectionIds.includes(section.id) ? [...keptSectionIds, section.id] : keptSectionIds;
        return ids.flatMap((id) => {
            if (section && id === section.id) {
                return pinTarget || noAccess ? [] : [{ id, tabs: effectiveTabs, activeTabId, active: true }];
            }
            const sec = layout.sections.find((s) => s.id === id);
            if (!sec || sec.accessLocked || pendingPinTarget(sec, undefined, isPinUnlocked)) return [];
            const secTabs = tabsOfSection(sec);
            const last = lastTabBySectionRef.current.get(id);
            const tabId = secTabs.some((t) => t.id === last) ? last! : (secTabs[0]?.id ?? '');
            return [{ id, tabs: secTabs, activeTabId: tabId, active: false }];
        });
    }, [
        layout,
        section,
        keptSectionIds,
        pinTarget,
        noAccess,
        effectiveTabs,
        activeTabId,
        isPinUnlocked,
        tabsOfSection,
    ]);

    // Verify a code server-side (production) or fall back to the client-side match
    // when the config still carries a plaintext PIN (dev server with no adapter, or
    // the brief window before the adapter has redacted a freshly saved config).
    const handlePinUnlock = useCallback(
        async (code: string): Promise<boolean> => {
            if (!pinTarget || !pinGate) return false;
            const legacy = pinGate.section?.pin || pinGate.tab?.pin;
            if (legacy) {
                const grants = unlocksFor(pinGate.section, pinGate.tab, code);
                if (!grants.length) return false;
                grants.forEach((g) => unlockPin(g.key, g.relock));
                return true;
            }
            const res = await pinUnlock(pinTarget.key, code);
            if (!res.ok) return false;
            setUnlockContent(
                pinTarget.key,
                res.result.content,
                res.result.pinRelock,
                res.result.unlockToken || undefined,
            );
            unlockPin(pinTarget.key, res.result.pinRelock);
            return true;
        },
        [pinTarget, pinGate, unlockPin, setUnlockContent],
    );

    // "ioBroker users only" (#1091): a view PIN does not apply - the view opens by
    // itself for the logged-in viewer. Only when that fails (no login) does the
    // keypad show, which then says the PIN is not accepted.
    // The same for a device or user exempt from this PIN (#1100).
    const opensItself = useAccessStore((s) => s.me?.mode === 'iobroker' || isPinExempt(s.me, pinTarget?.code));
    const [openFailed, setOpenFailed] = useState<string | null>(null);
    const autoOpenKey = opensItself && pinTarget && openFailed !== pinTarget.key ? pinTarget.key : null;
    // Who looks is known a moment after the config: do not flash the keypad at
    // somebody who is about to get in without it. Capped for a missing API.
    const [pinPromptDue, setPinPromptDue] = useState(isScreenshotMode());
    useEffect(() => {
        const timer = globalThis.setTimeout(() => setPinPromptDue(true), 1500);
        return () => clearTimeout(timer);
    }, []);
    useEffect(() => {
        if (!autoOpenKey) return;
        let cancelled = false;
        void pinOpen(autoOpenKey).then((res) => {
            if (cancelled) return;
            if (!res.ok) {
                setOpenFailed(autoOpenKey);
                return;
            }
            setUnlockContent(
                autoOpenKey,
                res.result.content,
                res.result.pinRelock,
                res.result.unlockToken || undefined,
            );
            unlockPin(autoOpenKey, res.result.pinRelock);
        });
        return () => {
            cancelled = true;
        };
    }, [autoOpenKey, setUnlockContent, unlockPin]);

    // Everything unlocked with the default relock mode falls shut again as soon as
    // the viewer moves on to another section / tab. A linked tab on screen keeps
    // its original's unlock open.
    const linkSrcSectionId = linkSrc?.section.id;
    const linkSrcTabId = linkSrc?.tab.id;
    const activeKeys = useMemo(
        () => [
            ...activePinKeys(section?.id, activeTabId),
            ...(linkSrcSectionId && linkSrcTabId ? activePinKeys(linkSrcSectionId, linkSrcTabId) : []),
        ],
        [section?.id, activeTabId, linkSrcSectionId, linkSrcTabId],
    );
    useEffect(() => {
        retainPins(activeKeys);
        retainUnlockContent(activeKeys);
        // PIN-guarded widget controls with relock "leave" close on any navigation.
        useActionPinStore.getState().dropLeave();
    }, [activeKeys, retainPins, retainUnlockContent]);

    // Last view the viewer was actually allowed to see — where "cancel" returns to.
    const lastFreeViewRef = useRef<EscapeTarget | null>(null);
    useEffect(() => {
        if (!pinTarget && section?.id && activeTabId)
            lastFreeViewRef.current = { sectionId: section.id, tabId: activeTabId };
    }, [pinTarget, section?.id, activeTabId]);

    const goToView = useCallback(
        (target: EscapeTarget) => {
            if (!layout) return;
            const sec = layout.sections.find((s) => s.id === target.sectionId);
            if (!sec) return;
            const base = layout.sections.length > 1 ? `/view/${layout.slug}/s/${sec.slug}` : `/view/${layout.slug}`;
            const tab = sec.tabs.find((t) => t.id === target.tabId);
            navigate(tab ? `${base}/tab/${tab.slug ?? tab.id}` : base);
        },
        [layout, navigate],
    );

    // Only offer "cancel" when there is somewhere free to go — on a dashboard whose
    // every view is locked the prompt would otherwise dismiss into nothing.
    // A locked section drops its tabs from the bar — the tab names alone would
    // already give away what is behind the lock. The bar itself stays as long as
    // it carries something else (the section-menu hamburger, clock/text items),
    // so the viewer is never stranded on the prompt.
    const sectionLocked = pinTarget?.scope === 'section' || noAccess?.scope === 'section';

    const pinEscape = useMemo(
        () =>
            pinTarget && layout
                ? pinEscapeTarget(
                      // A link to a locked original is no way out — it would prompt again.
                      layout.sections.map((sec) => ({
                          ...sec,
                          tabs: sec.tabs.map((tb) => {
                              const src = tb.link && findLinkSource(allLayouts, tb.link);
                              return src && pendingPinTarget(src.section, src.tab, isPinUnlocked)
                                  ? { ...tb, pinProtected: true }
                                  : tb;
                          }),
                      })),
                      section?.id,
                      lastFreeViewRef.current,
                      isPinUnlocked,
                  )
                : null,
        [pinTarget, layout, allLayouts, section?.id, isPinUnlocked],
    );

    // Scope for the message target filter. Slug, id and name are all passed on:
    // a `target` is usually hand-written in a script, so any of the three should hit.
    const messageScope = useMemo<MessageScope>(() => {
        const tab = tabs.find((t) => t.id === activeTabId);
        return {
            clientId,
            layoutId: layout?.id,
            layoutSlug: layout?.slug,
            layoutName: layout?.name,
            tabId: tab?.id,
            tabSlug: tab?.slug,
            tabName: tab?.name,
        };
    }, [clientId, layout?.id, layout?.slug, layout?.name, tabs, activeTabId]);

    // The section menu (formerly the layout drawer) lists the sections of the
    // active layout and only appears when that layout has more than one visible
    // section — mirroring the old "menu shows only with >1 entry" behaviour.
    const visibleSectionCount = (layout?.sections ?? []).filter((sec) => !sec.hidden).length;
    const drawerEnabled =
        (effectiveSettings.layoutDrawerEnabled ?? false) &&
        (visibleSectionCount > 1 || (effectiveSettings.layoutDrawerShowSingle ?? false));
    const drawerSize = effectiveSettings.layoutDrawerSize ?? 'md';
    const drawerAutoHide = effectiveSettings.layoutDrawerAutoHide ?? false;
    // Tab-bar settings cascade global → layout → section, same as the bar itself.
    const tabBarResolved = resolveTabBarSettings(
        resolveTabBarSettings(frontend.tabBar, layout?.settings?.tabBar),
        section?.settings?.tabBar,
    );
    // Below the mobile breakpoint the configured mobile placement wins outright.
    // 'auto' only rewrites a docked sidebar (which would eat the whole screen width
    // there): into the tab bar when that bar is visible anyway, otherwise as a
    // floating hamburger — so a single-tab section keeps its clean, bar-less look.
    // Every other desktop placement passes through unchanged.
    // The tablet band (#413) has its own placement with the same choices: the
    // dashboard flows into columns there to gain width, so 'auto' gives the docked
    // sidebar up the same way; 'sidebar' keeps it standing next to the flow.
    const desktopPlacement = effectiveSettings.layoutDrawerPlacement ?? 'floating';
    const mobilePlacement = effectiveSettings.layoutDrawerMobilePlacement ?? 'auto';
    const tabletPlacement = effectiveSettings.layoutDrawerTabletPlacement ?? 'auto';
    const autoNarrowPlacement =
        desktopPlacement === 'sidebar'
            ? tabBarShowsOnOwn(visibleTabCount(tabs), tabBarResolved)
                ? 'tabbar'
                : 'floating'
            : desktopPlacement;
    const mobileChoice = mobilePlacement === 'auto' ? autoNarrowPlacement : mobilePlacement;
    const tabletChoice = tabletPlacement === 'auto' ? autoNarrowPlacement : tabletPlacement;
    const drawerPlacement = isMobileViewport ? mobileChoice : isTabletViewport ? tabletChoice : desktopPlacement;
    // A narrow-screen placement that deliberately differs from the desktop one —
    // explicitly configured, or the auto-rewritten sidebar — is the chosen host even
    // when a header is shown; the header rules below only guard the pass-through case.
    const mobileRelocated =
        (isMobileViewport && (mobilePlacement !== 'auto' || mobileChoice !== desktopPlacement)) ||
        (isTabletViewport && (tabletPlacement !== 'auto' || tabletChoice !== desktopPlacement));
    // Docked sidebar: always-visible left menu, works with or without header — overrides overlay placements.
    const drawerSidebar = drawerEnabled && drawerPlacement === 'sidebar';
    const drawerSidebarRight = (effectiveSettings.layoutDrawerSidebarSide ?? 'left') === 'right';
    const drawerWidth = effectiveSettings.layoutDrawerWidth ?? 240;
    // Docked horizontal section bar (like the tab bar), above or below the dashboard.
    // Works with or without the header — the bar is self-contained (no hamburger).
    const drawerBarTop = drawerEnabled && drawerPlacement === 'top';
    const drawerBarBottom = drawerEnabled && drawerPlacement === 'bottom';
    const drawerBar = drawerBarTop || drawerBarBottom;
    // Exactly one host shows the hamburger: the tab bar, a floating overlay button or
    // the header. Tab bar wins when that placement is active — with a visible header
    // only if the menu was relocated for mobile, otherwise the header hosts it.
    const drawerInTabBar =
        drawerEnabled &&
        drawerPlacement === 'tabbar' &&
        !tabBarResolved.hidden &&
        (mobileRelocated || (!effectiveSettings.showHeader && !drawerAutoHide));
    const drawerFloating =
        drawerEnabled && !drawerSidebar && !drawerBar && !effectiveSettings.showHeader && !drawerInTabBar;
    const drawerShowTitle = effectiveSettings.layoutDrawerShowTitle ?? true;
    const drawerTitle = effectiveSettings.layoutDrawerTitle ?? '';
    const drawerTitleMarginTop = effectiveSettings.layoutDrawerTitleMarginTop ?? 0;
    const drawerTitleMarginBottom = effectiveSettings.layoutDrawerTitleMarginBottom ?? 0;
    const drawerEntryStyle = effectiveSettings.layoutDrawerEntryStyle ?? 'iconAndName';
    const drawerEntryHeight = effectiveSettings.layoutDrawerEntryHeight ?? 48;
    const drawerIndicatorStyle = effectiveSettings.layoutDrawerIndicatorStyle ?? 'filled';
    const drawerFontSize = effectiveSettings.layoutDrawerFontSize ?? 14;
    const drawerIconSize = effectiveSettings.layoutDrawerIconSize ?? 16;
    const drawerTabsMode = effectiveSettings.layoutDrawerTabs ?? 'off';
    const drawerItems = effectiveSettings.layoutDrawerItems ?? [];

    // Click on the header / menu title (#922). Undefined keeps the title a plain label.
    const titleClick = (action: TitleAction | undefined): (() => void) | undefined => {
        if (!action || action.kind === 'none') return undefined;
        if (action.kind === 'link-tab' && !action.tabId) return undefined;
        if (action.kind === 'link-external' && !action.url.trim()) return undefined;
        return () => {
            switch (action.kind) {
                case 'home':
                    idleReturnNavRef.current();
                    break;
                case 'link-tab':
                    useNavigationStore
                        .getState()
                        .navigateTo(action.layoutId, action.tabId, undefined, action.sectionId);
                    break;
                case 'link-external':
                    openActionUrl(action.url, action.newTab);
                    break;
            }
        };
    };
    const headerTitleClick = titleClick(effectiveSettings.headerTitleAction);
    const drawerTitleClick = titleClick(effectiveSettings.layoutDrawerTitleAction);

    // Header extras. Configs written before #634 carry no headerItems — the two
    // legacy slots (one clock, one datapoint) are projected onto the list there.
    const headerItems = deriveHeaderItems(effectiveSettings);
    const headerLeftItems = headerItems.filter((it) => it.position === 'left');
    const headerRightItems = headerItems.filter((it) => it.position !== 'left');

    // Tab bar can be placed above the dashboard (default) or as a footer below it.
    const tabBarAtBottom = tabBarResolved.position === 'bottom';

    const tabBarNode = (
        <TabBar
            readonly
            layoutId={layout?.id}
            sectionId={section?.id}
            viewTabs={sectionLocked ? [] : tabBarTabs}
            viewActiveTabId={activeTabId}
            onViewTabClick={(tab) => {
                const slug = tab.slug ?? tab.id;
                navigate(viewBase ? `${viewBase}/tab/${slug}` : `/tab/${slug}`);
            }}
            layoutUrlBase={layoutUrlBase}
            pinHeaderSlot={effectiveSettings.layoutDrawerPinned ?? false}
            headerSlot={
                drawerInTabBar ? (
                    <LayoutDrawer
                        activeLayoutId={layout?.id}
                        activeSectionId={section?.id}
                        activeTabId={activeTabId}
                        tabsMode={drawerTabsMode}
                        size={drawerSize}
                        iconOnly
                        showTitle={drawerShowTitle}
                        drawerTitle={drawerTitle}
                        onTitleClick={drawerTitleClick}
                        titleMarginTop={drawerTitleMarginTop}
                        titleMarginBottom={drawerTitleMarginBottom}
                        entryStyle={drawerEntryStyle}
                        entryHeight={drawerEntryHeight}
                        indicatorStyle={drawerIndicatorStyle}
                        fontSize={drawerFontSize}
                        iconSize={drawerIconSize}
                        items={drawerItems}
                    />
                ) : undefined
            }
        />
    );

    // Docked horizontal section bar — rendered above the tab bar (placement 'top')
    // or below it (placement 'bottom'), so the section menu is the outermost strip.
    const sectionMenuBar = drawerBar ? (
        <LayoutDrawer
            activeLayoutId={layout?.id}
            activeSectionId={section?.id}
            activeTabId={activeTabId}
            tabsMode={drawerTabsMode}
            variant="bar"
            barPosition={drawerBarBottom ? 'bottom' : 'top'}
            barAlignment={effectiveSettings.layoutDrawerBarAlignment ?? 'left'}
            hideMobileScrollbar={effectiveSettings.layoutDrawerHideMobileScrollbar ?? false}
            drawerTitle={drawerTitle}
            onTitleClick={drawerTitleClick}
            entryStyle={drawerEntryStyle}
            entryHeight={drawerEntryHeight}
            indicatorStyle={drawerIndicatorStyle}
            fontSize={drawerFontSize}
            iconSize={drawerIconSize}
            items={drawerItems}
        />
    ) : null;

    // Swipe navigation (#908) over the dashboard area. Bars, header and drawer sit
    // outside the host: their own horizontal scroll and buttons stay untouched.
    const swipeHostRef = useRef<HTMLDivElement>(null);
    useSwipeNavigation(swipeHostRef, {
        enabled: !!effectiveSettings.swipeNavEnabled && !shotEditMode && !pinTarget && !widgetFullscreen,
        horizontal: effectiveSettings.swipeNavHorizontal ?? 'tabs',
        vertical: effectiveSettings.swipeNavVertical ?? 'off',
        wrap: !!effectiveSettings.swipeNavWrap,
        tabs,
        activeTabId,
        sections: layout?.sections ?? [],
        activeSectionId: section?.id,
        onTab: (tab) => {
            const slug = tab.slug ?? tab.id;
            navigate(viewBase ? `${viewBase}/tab/${slug}` : `/tab/${slug}`);
        },
        onSection: (sec) => {
            // Same target as a click in the section menu: the section opens on its default tab.
            if (layout) navigate(`/view/${layout.slug}/s/${sec.slug}`);
        },
    });

    // data-aura-scale marks the subtree whose Tailwind text-* utilities follow the
    // font scale (index.css). It is deliberately a second marker: the admin's widget
    // previews carry it as well, while data-aura-app="frontend" stays the badge of the
    // real frontend (scoped theme rule, portal targets).
    return (
        <div
            data-aura-app="frontend"
            data-aura-scale=""
            data-aura-offline={connectionLostSince !== null ? '' : undefined}
            className={`aura-page${layout?.slug ? ` aura-page-${layout.slug}` : ''}${activeTabSlug ? ` aura-${activeTabSlug}` : ''} h-full flex flex-col overflow-hidden`}
            style={
                {
                    background: 'var(--app-bg)',
                    color: 'var(--text-primary)',
                    // Effective (scoped) control scale for CSS-sized controls (aura-ui-zoom, slider thumb).
                    '--ui-scale': String(effectiveControlScale(effectiveSettings)),
                } as React.CSSProperties
            }
        >
            <ScaleProvider settings={effectiveSettings}>
                <ConnectionIndicator showBadge={showBadge} offline={connectionLostSince !== null} />
                <TabSleepHint />
                {connectionLostSince !== null && <ConnectionLostBanner since={connectionLostSince} />}
                {showClientIdBadge && <ClientIdBadge />}
                <DpPopupTriggers layoutId={layout?.id} tabId={activeTabId} />
                <ToastLayer scope={messageScope} />
                <SpeechOutput scope={messageScope} clientReady={clientIdPinned} />
                {drawerFloating && (
                    <LayoutDrawer
                        activeLayoutId={layout?.id}
                        activeSectionId={section?.id}
                        activeTabId={activeTabId}
                        tabsMode={drawerTabsMode}
                        floating
                        size={drawerSize}
                        autoHide={drawerAutoHide}
                        showTitle={drawerShowTitle}
                        drawerTitle={drawerTitle}
                        onTitleClick={drawerTitleClick}
                        titleMarginTop={drawerTitleMarginTop}
                        titleMarginBottom={drawerTitleMarginBottom}
                        entryStyle={drawerEntryStyle}
                        entryHeight={drawerEntryHeight}
                        indicatorStyle={drawerIndicatorStyle}
                        fontSize={drawerFontSize}
                        iconSize={drawerIconSize}
                        items={drawerItems}
                    />
                )}
                <div
                    className={drawerSidebar ? 'flex-1 min-h-0 flex' : 'contents'}
                    style={drawerSidebar && drawerSidebarRight ? { flexDirection: 'row-reverse' } : undefined}
                >
                    {drawerSidebar && (
                        <LayoutDrawer
                            side={drawerSidebarRight ? 'right' : 'left'}
                            activeLayoutId={layout?.id}
                            activeSectionId={section?.id}
                            activeTabId={activeTabId}
                            tabsMode={drawerTabsMode}
                            variant="sidebar"
                            width={drawerWidth}
                            topOffset={effectiveSettings.layoutDrawerTopOffset ?? 0}
                            bottomOffset={effectiveSettings.layoutDrawerBottomOffset ?? 0}
                            showTitle={drawerShowTitle}
                            drawerTitle={drawerTitle}
                            onTitleClick={drawerTitleClick}
                            titleMarginTop={drawerTitleMarginTop}
                            titleMarginBottom={drawerTitleMarginBottom}
                            entryStyle={drawerEntryStyle}
                            entryHeight={drawerEntryHeight}
                            indicatorStyle={drawerIndicatorStyle}
                            fontSize={drawerFontSize}
                            iconSize={drawerIconSize}
                            items={drawerItems}
                        />
                    )}
                    <div className={drawerSidebar ? 'flex-1 min-w-0 flex flex-col' : 'contents'}>
                        {effectiveSettings.showHeader && (
                            <header
                                className="aura-header flex items-center justify-between px-4 sm:px-6 py-4 shrink-0"
                                style={{
                                    background: 'var(--app-surface)',
                                    borderBottom: '1px solid var(--app-border)',
                                }}
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    {drawerEnabled && !drawerSidebar && !drawerInTabBar && !drawerBar && (
                                        <LayoutDrawer
                                            activeLayoutId={layout?.id}
                                            activeSectionId={section?.id}
                                            activeTabId={activeTabId}
                                            tabsMode={drawerTabsMode}
                                            size={drawerSize}
                                            showTitle={drawerShowTitle}
                                            drawerTitle={drawerTitle}
                                            onTitleClick={drawerTitleClick}
                                            titleMarginTop={drawerTitleMarginTop}
                                            titleMarginBottom={drawerTitleMarginBottom}
                                            entryStyle={drawerEntryStyle}
                                            entryHeight={drawerEntryHeight}
                                            indicatorStyle={drawerIndicatorStyle}
                                            fontSize={drawerFontSize}
                                            iconSize={drawerIconSize}
                                            items={drawerItems}
                                        />
                                    )}
                                    <h1 className="aura-titel text-xl font-bold tracking-tight truncate">
                                        {headerTitleClick ? (
                                            <button
                                                type="button"
                                                onClick={headerTitleClick}
                                                className="block max-w-full truncate text-left cursor-pointer"
                                                data-title-action=""
                                            >
                                                {effectiveSettings.headerTitle || 'Aura'}
                                            </button>
                                        ) : (
                                            effectiveSettings.headerTitle || 'Aura'
                                        )}
                                    </h1>
                                    {headerLeftItems.map((it) => (
                                        <div key={it.id} className="shrink-0 flex items-center self-stretch">
                                            <MenuItemView item={it} variant="bar" />
                                        </div>
                                    ))}
                                </div>
                                <div className="flex items-center gap-3">
                                    {headerRightItems.map((it) => (
                                        <div key={it.id} className="shrink-0 flex items-center self-stretch">
                                            <MenuItemView item={it} variant="bar" />
                                        </div>
                                    ))}
                                    {showBadge && <ConnectionBadge />}
                                    {effectiveSettings.showMessageBell && <MessageBell />}
                                    {effectiveSettings.showAdminLink && (
                                        <a
                                            href="#/admin"
                                            className="w-8 h-8 flex items-center justify-center rounded-full hover:opacity-80 transition-opacity"
                                            style={{
                                                background: 'var(--app-bg)',
                                                color: 'var(--text-secondary)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                            title="Admin"
                                        >
                                            <Settings size={15} />
                                        </a>
                                    )}
                                    {/* With a fixed brightness (#1048) the button would write a
                                    datapoint nobody reads — so it is not offered. */}
                                    {brightnessSource !== 'fixed' && (
                                        <button
                                            data-aura-brightness-toggle
                                            onClick={() => {
                                                // Flip the mode only — the design stays whatever the
                                                // admin configured, so toggling back restores it (#573).
                                                const nextMode: ThemeMode = currentTheme.dark ? 'light' : 'dark';
                                                // Toggling back to what would be shown anyway means "let go"
                                                // rather than "force the same thing": the second press hands
                                                // the brightness back to the automatic switch instead of
                                                // pinning it for good on every device (#640).
                                                if (nextMode === automaticBrightness()) {
                                                    releaseThemeMode();
                                                    return;
                                                }
                                                themeModeOverride.value = nextMode;
                                                writeCachedThemeMode(nextMode);
                                                setStateDirect(THEME_MODE_DP, nextMode);
                                            }}
                                            className="w-8 h-8 flex items-center justify-center rounded-full hover:opacity-80 transition-opacity"
                                            style={{
                                                background: 'var(--app-bg)',
                                                color: 'var(--text-secondary)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                            title={currentTheme.dark ? 'Hell-Modus' : 'Dunkel-Modus'}
                                        >
                                            {currentTheme.dark ? <Sun size={15} /> : <Moon size={15} />}
                                        </button>
                                    )}
                                </div>
                            </header>
                        )}
                        {drawerBarTop && sectionMenuBar}
                        {!tabBarAtBottom && tabBarNode}
                        <div
                            ref={swipeHostRef}
                            className="flex-1 min-h-0 flex flex-col relative"
                            style={pageBgImage ? BG_IMAGE_HOST_STYLE : undefined}
                        >
                            {/* Behind the dashboard's scroller, not inside it: the image stays
                            put while the widgets scroll over it (#442). Not behind a PIN
                            prompt — the tab is not open yet. */}
                            {pageBgImage && <BackgroundImageLayer image={pageBgImage} />}
                            <ActionPinHost />
                            <ReadOnlyBadge />
                            {pinTarget && !autoOpenKey && (accessLoaded || pinPromptDue) && (
                                <PinPrompt
                                    key={pinTarget.key}
                                    scope={pinTarget.scope}
                                    name={pinTarget.name}
                                    pinLength={promptPinLength}
                                    onUnlock={handlePinUnlock}
                                    onCancel={pinEscape ? () => goToView(pinEscape) : undefined}
                                />
                            )}
                            {noAccess && <NoAccessView scope={noAccess.scope} name={noAccess.name} />}
                            <FocusedWidgetContext.Provider value={focusWidgetId}>
                                <BootLoadingContext.Provider value={bootLoading}>
                                    {/* One dashboard per visited section, in one keyed list so
                                React keeps each instance across a section switch. */}
                                    {dashboardViews.map((v) => (
                                        <div key={v.id} style={{ display: v.active ? 'contents' : 'none' }}>
                                            <Dashboard
                                                readonly={!shotEditMode}
                                                editMode={v.active && shotEditMode}
                                                inactive={!v.active}
                                                viewTabs={v.tabs}
                                                viewActiveTabId={v.activeTabId}
                                                layoutId={layout?.id}
                                                sectionId={v.id}
                                            />
                                        </div>
                                    ))}
                                </BootLoadingContext.Provider>
                                {/* Measures a tab NOBODY has open, off-screen, when the
                                adapter asks for it (aura_rendered probe:true). Until
                                this existed, the one tool that can say what a widget
                                really measures had no answer for a tab that had just
                                been built — the model had to ask a human to open it. */}
                                {!pinTarget && <RenderProbe activeTabId={activeTabId} />}
                            </FocusedWidgetContext.Provider>
                        </div>
                        {tabBarAtBottom && tabBarNode}
                        {drawerBarBottom && sectionMenuBar}
                    </div>
                </div>
            </ScaleProvider>
        </div>
    );
}
