import { useState, useEffect, useRef, useMemo } from 'react';
import { useConfigSync } from '../../hooks/useConfigSync';
import { version as appVersion } from '../../../package.json';
import { FEATURES } from '../../featureFlags';
import { AuraLogo } from '../../components/common/AuraLogo';
import { DOCS_URL } from '../../utils/docsUrl';
import { PortalTargetContext, PortalThemeContext } from '../../contexts/PortalTargetContext';
import { Navigate, Outlet, NavLink } from 'react-router-dom';
import {
    LayoutDashboard,
    Settings,
    LogOut,
    UserCheck,
    PenSquare,
    Save,
    Layers,
    Layers2,
    KeyRound,
    Palette,
    Sun,
    Moon,
    ExternalLink,
    Menu,
    X,
    AppWindow,
    BellRing,
    Megaphone,
    BookOpen,
    Code2,
    AlertTriangle,
    Activity,
    Shapes,
} from 'lucide-react';
import { useAuthStore, logout, adminToken, verifyAdminSession, loadAdminStatus } from '../../store/authStore';
import { vaultReadAll, vaultSetMcp } from '../../utils/pinApi';
import { installAccessContent, useAccessStore } from '../../store/accessStore';
import { onVaultRefreshRequest } from '../../utils/protectedCarryOver';
import { useMcpReleaseStore } from '../../store/mcpReleaseStore';
import { useThemeStore } from '../../store/themeStore';
import { getTheme, ADMIN_DARK_THEME } from '../../themes';
import {
    isDirty,
    isPending,
    hasDirtyFlag,
    IOBROKER_STATE_MAP,
    saveAll,
    revertAll,
    subscribeDirty,
    saveToIoBroker,
    configureBackup,
    groupDefsReadyForSave,
} from '../../store/persistManager';
import { useDashboardStore } from '../../store/dashboardStore';
import { resetEditHistory } from '../../store/editHistory';
import { restorePersistedHistory } from '../../store/editHistoryPersist';
import { useEditHistoryLifecycle, useUndoRedoShortcuts, wasSeededDefault } from '../../store/editHistorySetup';
import { EditHistoryControls } from './EditHistoryControls';
import { RemoteChangeNotice } from './RemoteChangeNotice';
import { useGroupStore } from '../../store/groupStore';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { useConfigStore } from '../../store/configStore';
import { usePopupConfigStore } from '../../store/popupConfigStore';
import { loadConfigUntilComplete, applyRaw } from '../../utils/configLoader';
import { markAdminConfigLoaded } from '../../utils/adminConfigLoaded';
import { checkInstallation } from '../../utils/installGuard';
import { SetupWizard } from '../../components/setup/SetupWizard';
import { offerSetupWizardIfFresh } from '../../store/setupWizardStore';
import { useAdminPrefsStore } from '../../store/adminPrefsStore';
import {
    useIoBroker,
    getObjectDirect,
    subscribeStateDirect,
    setStateDirect,
    sendToDirect,
} from '../../hooks/useIoBroker';
import { renameAllTimers } from '../../utils/publishTimerConfig';
import { renameAllCountdowns } from '../../utils/publishCountdown';
import { flushPublishedConfigs } from '../../utils/dpReplaceBackend';
import { useVersionGuard } from '../../hooks/useVersionGuard';
import { useT } from '../../i18n';
import { NS } from '../../utils/namespace';

function useSaveState() {
    const [dirty, setDirty] = useState(isDirty);
    const [saveError, setSaveError] = useState<string | null>(null);

    useEffect(() => subscribeDirty(() => setDirty(isDirty())), []);

    const save = () => {
        setSaveError(null);
        // Block saving while group-defs hasn't loaded from ioBroker — saving now
        // would drop every group / panels child and write an incomplete backup.
        if (!groupDefsReadyForSave()) {
            setSaveError(
                'Speichern blockiert: Gruppen-/Panels-Daten noch nicht aus ioBroker geladen. Bitte Seite neu laden, sobald die Instanz läuft.',
            );
            return;
        }
        try {
            saveAll();
            saveToIoBroker();
            const widgets = useDashboardStore
                .getState()
                .layouts.flatMap((l) => l.sections.flatMap((s) => s.tabs.flatMap((t) => t.widgets)));
            renameAllTimers(widgets);
            renameAllCountdowns(widgets);
            // Datapoint replace (#681): adapter copies of timer / countdown configs.
            void flushPublishedConfigs([
                widgets,
                ...Object.values(useGroupDefsStore.getState().defs),
                ...usePopupConfigStore.getState().views.map((v) => v.widgets),
            ]);
        } catch {
            setSaveError('Speichern fehlgeschlagen: localStorage-Speicher voll');
        }
    };

    const revert = () => {
        setSaveError(null);
        revertAll([
            () => useDashboardStore.persist.rehydrate(),
            () => useThemeStore.persist.rehydrate(),
            () => useGroupStore.persist.rehydrate(),
            () => useConfigStore.persist.rehydrate(),
            () => usePopupConfigStore.persist.rehydrate(),
            () => {
                const v = localStorage.getItem('aura-group-defs');
                if (v) applyRaw('aura-group-defs', v);
            },
        ]);
    };

    return { dirty, save, revert, saveError };
}

function useFrontendUrl(): string {
    return useDashboardStore((s) => {
        const layout = s.layouts.find((l) => l.id === s.activeLayoutId) ?? s.layouts[0];
        const isFirst = s.layouts[0]?.id === layout.id;
        // Mirror the frontend's default-open resolution: default section, then that
        // section's default tab — so the link reflects the configured defaults, not
        // whichever section/tab happens to be active in the editor.
        const section = layout.sections.find((x) => x.id === layout.defaultSectionId) ?? layout.sections[0];
        const defaultTab = section.tabs.find((t) => t.id === section.defaultTabId) ?? section.tabs[0];
        const tabSlug = defaultTab?.slug ?? defaultTab?.id ?? '';
        const multiSection = layout.sections.length > 1;
        const manyTabs = section.tabs.length > 1;
        // Base path to the layout/section.
        const base = multiSection ? `#/view/${layout.slug}/s/${section.slug}` : isFirst ? '#' : `#/view/${layout.slug}`;
        if (tabSlug && manyTabs) return base === '#' ? `#/tab/${tabSlug}` : `${base}/tab/${tabSlug}`;
        return base === '#' ? '#/' : base;
    });
}

/**
 * The editor can only edit a PIN-protected view if it has the real content, which
 * the adapter keeps server-side. Once logged in (Bearer token), pull it from the
 * vault and merge it onto the redacted stubs. Self-healing: it re-runs whenever a
 * stub reappears and idempotently stops once none remain. After a save the adapter
 * re-serves the redacted config; useConfigSync fills those stubs from the editor's
 * own copy and requests this read instead (#740).
 */
function useProtectedContentMerge(connected: boolean) {
    const sessionActive = useAuthStore((s) => s.sessionActive);
    const layouts = useDashboardStore((s) => s.layouts);
    const merge = useDashboardStore((s) => s.mergeProtectedContent);
    const setReleases = useMcpReleaseStore((s) => s.setAll);
    const busyRef = useRef(false);
    const hasStub = useMemo(
        () =>
            layouts.some((l) =>
                l.sections.some(
                    (sec) =>
                        sec.pinProtected ||
                        sec.accessProtected ||
                        sec.tabs.some(
                            (t) => t.pinProtected || t.accessProtected || (t.widgets ?? []).some((w) => w.pinProtected),
                        ),
                ),
            ),
        [layouts],
    );
    // A remote copy whose stubs useConfigSync filled with the editor's own content
    // (#740) leaves no stub behind — it asks for this read explicitly instead.
    const refreshWantedRef = useRef(false);
    const [refreshTick, setRefreshTick] = useState(0);
    useEffect(
        () =>
            onVaultRefreshRequest(() => {
                refreshWantedRef.current = true;
                setRefreshTick((n) => n + 1);
            }),
        [],
    );
    useEffect(() => {
        if (!connected || !sessionActive || busyRef.current) return;
        if (!hasStub && !refreshWantedRef.current) return;
        const token = adminToken();
        if (!token) return;
        refreshWantedRef.current = false;
        busyRef.current = true;
        // Restricted views (#1091) are filled from the same read — and first: the PIN
        // views inside them only exist once their stubs are.
        installAccessContent();
        vaultReadAll(token)
            .then((full) => {
                if (!full) return;
                const sections = full.sections;
                useAccessStore
                    .getState()
                    .setEntries(Object.fromEntries(Object.entries(full.access).map(([key, e]) => [key, e.node])));
                merge(sections);
                // Same read, the other half of it: which views the admin released
                // for the MCP server (the switch in the section/tab panel).
                setReleases(Object.fromEntries(Object.entries(sections).map(([key, s]) => [key, s.mcpWrite === true])));
                // A release flipped while the view had no vault entry yet (PIN typed,
                // then saved) — the entry exists now, so write it for real.
                const { pending, set: setRelease, clearPending } = useMcpReleaseStore.getState();
                for (const [key, want] of Object.entries(pending)) {
                    const entry = sections[key];
                    if (!entry) continue; // still nothing to release — keep it parked
                    if ((entry.mcpWrite === true) === want) {
                        clearPending(key);
                        continue;
                    }
                    void vaultSetMcp(token, key, want).then((res) => {
                        if (res !== 'ok') return; // 'unknown' cannot happen here, 'error' keeps it parked
                        clearPending(key);
                        setRelease(key, want);
                    });
                }
            })
            .finally(() => {
                busyRef.current = false;
                // A request that came in while this read ran gets its own read.
                if (refreshWantedRef.current) setRefreshTick((n) => n + 1);
            });
    }, [connected, sessionActive, hasStub, refreshTick, merge, setReleases]);
}

/**
 * The gate below is a persisted flag; the session behind it is an 8 h server token.
 * Ask the server whether it still stands — on mount and whenever the tab comes
 * back — so a long-open editor lands on the login page instead of quietly failing
 * every admin call (#632: the PIN change answered „wrong PIN“).
 */
function useSessionWatch(sessionActive: boolean) {
    useEffect(() => {
        if (!sessionActive) return;
        void verifyAdminSession();
        const onVisible = () => {
            if (document.visibilityState === 'visible') void verifyAdminSession();
        };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', onVisible);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', onVisible);
        };
    }, [sessionActive]);
}

export function AdminLayout() {
    const t = useT();
    const { sessionActive } = useAuthStore();
    useSessionWatch(sessionActive);
    const { dirty, save, revert, saveError } = useSaveState();
    // Unsaved edits that survived a reload (their _dirty flags did). Named in the
    // save bar until the user saves or discards; new edits after that are just edits.
    const [carriedOver, setCarriedOver] = useState<string[]>(() =>
        Object.keys(IOBROKER_STATE_MAP).filter((key) => hasDirtyFlag(key)),
    );
    useEffect(() => {
        if (!dirty) setCarriedOver([]);
    }, [dirty]);
    // Step-wise undo/redo — recorded only while the editor is mounted. The
    // buttons live in EditHistoryControls, so a history change re-renders those
    // and not this shell.
    useEditHistoryLifecycle();
    useUndoRedoShortcuts();
    // Keep a stable ref to the latest save() so the Ctrl+S / auto-save effects
    // (which don't depend on `save`) always invoke the current closure — and so
    // both paths surface the same save-blocked hint instead of failing silently.
    const saveRef = useRef(save);
    saveRef.current = save;
    const { adminThemeId, setAdminTheme } = useThemeStore();
    const frontendUrl = useFrontendUrl();
    const { connected } = useIoBroker();
    const { autoSave, autoSaveDelay, backupCount } = useAdminPrefsStore();

    // Detect install source: ioBroker stores it in system.adapter.<name>.common.installedFrom
    // — typically the npm package name (e.g. "iobroker.aura") for an npm install or a
    // tarball/git URL for a GitHub install.
    const [installSource, setInstallSource] = useState<'npm' | 'github' | null>(null);
    useEffect(() => {
        if (!connected) return;
        void getObjectDirect('system.adapter.aura').then((obj) => {
            const installedFrom = (obj?.common as { installedFrom?: string } | undefined)?.installedFrom;
            if (!installedFrom) {
                setInstallSource(null);
                return;
            }
            setInstallSource(/github\.com|\.tar\.gz|tarball/i.test(installedFrom) ? 'github' : 'npm');
        });
    }, [connected]);

    // Update hint (issue #617): the adapter compares the installed version against
    // the activated ioBroker repository and answers with its cached verdict. Purely
    // informational — the badge links to the release notes, installing stays a job
    // for the ioBroker adapter list.
    const [newVersion, setNewVersion] = useState<string | null>(null);
    useEffect(() => {
        if (!connected) return;
        let cancelled = false;
        void sendToDirect<{ updateAvailable?: boolean; latest?: string | null }>(NS, 'updateInfo', {}).then((res) => {
            if (cancelled || !res || typeof res !== 'object' || '__timeout' in res) return;
            setNewVersion(res.updateAvailable && res.latest ? res.latest : null);
        });
        return () => {
            cancelled = true;
        };
    }, [connected]);

    useEffect(() => {
        configureBackup({ maxBackups: backupCount });
    }, [backupCount]);

    useVersionGuard();

    // ── Datapoint-driven dark/light mode ──────────────────────────────────────
    // Mirrors the DP aura.0.config.themeMode.adminUi ('dark'|'light'|'') → admin theme.
    // The toggle button below also writes to this DP, so frontend and admin
    // stay in sync. Empty string = no override; do nothing.
    useEffect(() => {
        if (!connected) return;
        return subscribeStateDirect(`${NS}.config.themeMode.adminUi`, (state) => {
            if (state?.val == null) return;
            const raw = state.val;
            let desired: 'dark' | 'light' | null = null;
            if (raw === 'dark' || raw === 'light') desired = raw;
            else if (raw === true || raw === 1)
                desired = 'dark'; // legacy boolean
            else if (raw === false || raw === 0) desired = 'light'; // legacy boolean
            if (!desired) return;
            if (useThemeStore.getState().adminThemeId !== desired) setAdminTheme(desired);
        });
    }, [connected, setAdminTheme]);

    // Auto-sync on first connect: three cases
    //   1. Remote has data, local is empty  → apply remote immediately (avoids 10 s poll wait)
    //   2. Remote is empty, local has data  → push local to ioBroker (initial setup / recovery)
    //   3. Both have data or both empty     → nothing to do here; useConfigSync handles ongoing sync
    //
    // NOTE: isDirty() must NOT be used here. When localStorage is empty, Zustand
    // persist writes the default initial state via managedStorage.setItem(), which
    // spuriously sets isDirty()=true. Using it would cause saveToIoBroker() to run
    // with an empty localStorage and overwrite ioBroker with null values.
    const autoSyncedRef = useRef(false);
    const adminConfigLoadedRef = useRef(false);
    useEffect(() => {
        if (!connected || autoSyncedRef.current) return;
        autoSyncedRef.current = true;
        // Retries while reads fail (adapter still restarting after an update). Group
        // defs / presets count as loaded only once ioBroker actually answered (#800).
        // A config copy of another ioBroker installation on this address is dropped
        // first — it would otherwise show, and below even be pushed into an empty
        // instance (#1099). The page reloads then.
        void checkInstallation().then(async (reloading) => {
            if (reloading) return;
            const result = await loadConfigUntilComplete(true);
            adminConfigLoadedRef.current = true;
            markAdminConfigLoaded();
            // A fresh installation (seeded layout, no widget, assistant never finished)
            // gets the start assistant. Only after a complete load — a failed read
            // looks just like an empty dashboard.
            if (result.complete) offerSetupWizardIfFresh();
            // The loaded config is the base — nothing before it can be undone …
            resetEditHistory();
            // … except the steps a reload interrupted: they come back from IndexedDB
            // when their chain ends exactly at this state.
            void restorePersistedHistory();
            const localHasData = [
                'aura-dashboard',
                'aura-theme',
                'aura-groups',
                'aura-config',
                'aura-global-settings',
            ].some((key) => {
                // A default this admin wrote itself (seedMissingPersistedKeys) is not
                // local data — only an edit made on top of it is.
                if (wasSeededDefault(key) && !isPending(key)) return false;
                const v = localStorage.getItem(key);
                return v !== null && v.length > 10;
            });
            // Only when ioBroker answered every read and holds nothing. A failed read
            // looked exactly like "empty" and pushed this browser's copy — with the
            // RAM-only group defs as `{}` — over the whole config (#800).
            const remoteEmpty = result.complete && result.presentKeys.length === 0;
            if (remoteEmpty && localHasData) {
                // ioBroker is empty – push local config to ioBroker (bootstrap).
                // Use { all: true } because pending may be empty (Zustand init
                // suppresses dirty marking on first persist); we still need to
                // seed every key.
                saveToIoBroker({ all: true });
            }
            // Both have data and this device carries unsaved edits from an earlier
            // session (_dirty flags): they used to be pushed right here, which turned
            // a reload into a save nobody asked for. They stay unsaved now — the save
            // bar flags them as carried over, the restored history shows every step,
            // and Speichern / Verwerfen remain the user's decision.
        });
    }, [connected]);

    // React to external changes on aura.0.config.dashboard (subscription + polling)
    useConfigSync(connected, adminConfigLoadedRef);

    // Pull protected content out of the vault so the editor can edit it.
    useProtectedContentMerge(connected);

    // ── Ctrl+S / Cmd+S keyboard shortcut ──────────────────────────────────
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                if (isDirty()) saveRef.current();
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, []);

    // ── Auto-save countdown ────────────────────────────────────────────────
    const [countdown, setCountdown] = useState<number | null>(null);
    const autoSaveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const autoSaveDeadlineRef = useRef<number | null>(null);

    useEffect(() => {
        // Clear any running timer
        if (autoSaveTimerRef.current) {
            clearInterval(autoSaveTimerRef.current);
            autoSaveTimerRef.current = null;
        }
        setCountdown(null);
        autoSaveDeadlineRef.current = null;

        if (!autoSave || !dirty) return;

        const deadline = Date.now() + autoSaveDelay * 1000;
        autoSaveDeadlineRef.current = deadline;
        setCountdown(autoSaveDelay);

        autoSaveTimerRef.current = setInterval(() => {
            const remaining = Math.ceil((autoSaveDeadlineRef.current! - Date.now()) / 1000);
            if (remaining <= 0) {
                clearInterval(autoSaveTimerRef.current!);
                autoSaveTimerRef.current = null;
                setCountdown(null);
                if (isDirty()) saveRef.current();
            } else {
                setCountdown(remaining);
            }
        }, 500);

        return () => {
            if (autoSaveTimerRef.current) clearInterval(autoSaveTimerRef.current);
        };
    }, [autoSave, autoSaveDelay, dirty]);

    const adminTheme = adminThemeId === 'dark' ? ADMIN_DARK_THEME : getTheme(adminThemeId);
    const adminVars = Object.fromEntries(
        Object.entries(adminTheme.vars).map(([k, v]) => [k, v]),
    ) as React.CSSProperties;

    const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);

    // ── Collapsible sidebar for narrow windows ─────────────────────────────
    const SIDEBAR_BP = 768;
    const [isNarrow, setIsNarrow] = useState(() => window.innerWidth < SIDEBAR_BP);
    const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= SIDEBAR_BP);
    useEffect(() => {
        const handler = () => {
            const narrow = window.innerWidth < SIDEBAR_BP;
            setIsNarrow(narrow);
            if (!narrow) setSidebarOpen(true);
        };
        window.addEventListener('resize', handler);
        return () => window.removeEventListener('resize', handler);
    }, []);

    const NAV = [
        { to: '/admin', label: t('admin.nav.overview'), icon: LayoutDashboard, end: true },
        { to: '/admin/layouts', label: t('admin.nav.layouts'), icon: Layers2 },
        { to: '/admin/editor', label: t('admin.nav.editor'), icon: PenSquare },
        { to: '/admin/popups', label: t('admin.nav.popups'), icon: AppWindow },
        { to: '/admin/messages', label: t('admin.nav.messages'), icon: BellRing },
        { to: '/admin/announcements', label: t('admin.nav.announcements'), icon: Megaphone },
        ...(FEATURES.widgetDesigner
            ? [{ to: '/admin/widget-designer', label: t('admin.nav.widgetDesigner'), icon: Shapes }]
            : []),
        { to: '/admin/widgets', label: t('admin.nav.widgets'), icon: Layers },
        { to: '/admin/design', label: t('admin.nav.design'), icon: Palette },
        { to: '/admin/css-js', label: t('admin.nav.cssjs'), icon: Code2 },
        ...(FEATURES.loadTimesPage
            ? [{ to: '/admin/loadtimes', label: t('admin.nav.loadtimes'), icon: Activity }]
            : []),
        { to: '/admin/access', label: t('admin.nav.access'), icon: KeyRound },
        { to: '/admin/settings', label: t('admin.nav.settings'), icon: Settings },
    ];

    if (!sessionActive) return <Navigate to="/admin/login" replace />;

    return (
        <PortalThemeContext.Provider value={adminVars}>
            <PortalTargetContext.Provider value={portalTarget}>
                <div
                    className="h-screen flex"
                    style={{
                        ...adminVars,
                        colorScheme: adminTheme.dark ? 'dark' : 'light',
                        background: adminTheme.vars['--app-bg'],
                        color: adminTheme.vars['--text-primary'],
                    }}
                >
                    {/* Backdrop for overlay sidebar on narrow screens */}
                    {isNarrow && sidebarOpen && (
                        <div
                            className="fixed inset-0 z-40"
                            style={{ background: 'rgba(0,0,0,0.45)' }}
                            onClick={() => setSidebarOpen(false)}
                        />
                    )}
                    <aside
                        className={`aura-scroll flex flex-col h-screen overflow-y-auto transition-transform duration-200 ${
                            isNarrow
                                ? `fixed top-0 left-0 z-50 w-56 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`
                                : 'w-56 shrink-0 sticky top-0'
                        }`}
                        style={{ background: 'var(--app-surface)', borderRight: '1px solid var(--app-border)' }}
                    >
                        <div
                            className="px-5 py-5 border-b shrink-0 flex items-center justify-between"
                            style={{ borderColor: 'var(--app-border)' }}
                        >
                            <div title="Adaptive Unified Room Automation">
                                <p
                                    className="text-xs font-semibold uppercase tracking-widest mb-0.5 flex items-center gap-1.5"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <AuraLogo size={14} />
                                    Aura
                                </p>
                                <p className="font-bold text-lg leading-none" style={{ color: 'var(--text-primary)' }}>
                                    Admin
                                </p>
                                <p
                                    className="text-[10px] mt-0.5 flex items-center gap-1"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <span>v{appVersion}</span>
                                    {/* Instance in the version line (#801) — tells two admins apart. */}
                                    <span data-testid="admin-instance" style={{ opacity: 0.7 }}>
                                        · {NS}
                                    </span>
                                    {installSource && (
                                        <span
                                            title={
                                                installSource === 'github'
                                                    ? 'Installiert via GitHub'
                                                    : 'Installiert via npm'
                                            }
                                            className="px-1 rounded uppercase tracking-wide font-semibold"
                                            style={{
                                                fontSize: 8,
                                                background: installSource === 'github' ? '#1e293b' : '#7c2d12',
                                                color: '#fff',
                                            }}
                                        >
                                            {installSource}
                                        </span>
                                    )}
                                    {newVersion && (
                                        <a
                                            href="https://github.com/hdering/ioBroker.aura/releases"
                                            target="_blank"
                                            rel="noreferrer"
                                            title={t('admin.update.available', { v: newVersion })}
                                            className="px-1 rounded font-semibold hover:opacity-80 transition-opacity"
                                            style={{
                                                fontSize: 8,
                                                background: 'var(--accent)',
                                                color: '#fff',
                                            }}
                                        >
                                            ↑ {newVersion}
                                        </a>
                                    )}
                                </p>
                                {dirty && (
                                    <p className="text-[10px] mt-1 font-medium" style={{ color: 'var(--accent)' }}>
                                        {countdown !== null
                                            ? t('admin.save.autoIn', { s: String(countdown) })
                                            : t('admin.save.unsaved')}
                                    </p>
                                )}
                            </div>
                            <div className="flex items-center gap-1">
                                {isNarrow && (
                                    <button
                                        onClick={() => setSidebarOpen(false)}
                                        className="w-8 h-8 flex items-center justify-center rounded-lg hover:opacity-80 transition-opacity"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        <X size={15} />
                                    </button>
                                )}
                                <button
                                    onClick={() => {
                                        const next = adminTheme.dark ? 'light' : 'dark';
                                        setAdminTheme(next);
                                        setStateDirect(`${NS}.config.themeMode.adminUi`, next, true);
                                    }}
                                    className="w-8 h-8 flex items-center justify-center rounded-lg hover:opacity-80 transition-opacity"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-secondary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                    title={adminTheme.dark ? t('admin.nav.lightMode') : t('admin.nav.darkMode')}
                                >
                                    {adminTheme.dark ? <Sun size={15} /> : <Moon size={15} />}
                                </button>
                            </div>
                        </div>

                        <nav className="flex-1 p-3 space-y-1">
                            {NAV.map(({ to, label, icon: Icon, end }) => (
                                <NavLink
                                    key={to}
                                    to={to}
                                    end={end}
                                    onClick={() => {
                                        if (isNarrow) setSidebarOpen(false);
                                    }}
                                    className={({ isActive }) =>
                                        `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-opacity hover:opacity-80 ${isActive ? 'opacity-100' : 'opacity-60'}`
                                    }
                                    style={({ isActive }) => ({
                                        background: isActive ? 'var(--accent)22' : 'transparent',
                                        color: isActive ? 'var(--accent)' : 'var(--text-primary)',
                                    })}
                                >
                                    <Icon size={17} />
                                    {label}
                                </NavLink>
                            ))}
                        </nav>

                        <div className="p-3 space-y-1 border-t" style={{ borderColor: 'var(--app-border)' }}>
                            <a
                                href={frontendUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium opacity-60 hover:opacity-100 transition-opacity"
                                style={{ color: 'var(--text-primary)' }}
                            >
                                <ExternalLink size={17} /> {t('admin.nav.openFrontend')}
                            </a>
                            <a
                                href={DOCS_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium opacity-60 hover:opacity-100 transition-opacity"
                                style={{ color: 'var(--text-primary)' }}
                            >
                                <BookOpen size={17} /> {t('admin.nav.docs')}
                            </a>
                            <LoggedInAs />
                            <button
                                onClick={logout}
                                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium opacity-60 hover:opacity-100 transition-opacity"
                                style={{ color: 'var(--accent-red)' }}
                            >
                                <LogOut size={17} /> {t('admin.nav.logout')}
                            </button>
                        </div>
                    </aside>

                    <div className="flex-1 flex flex-col overflow-hidden" style={{ background: 'var(--app-bg)' }}>
                        {/* Save bar */}
                        <div
                            className="shrink-0 flex items-center gap-2 px-4 py-2 transition-all"
                            style={{
                                background: dirty ? 'var(--accent)1a' : 'var(--app-surface)',
                                borderBottom: `1px solid ${dirty ? 'var(--accent)66' : 'var(--app-border)'}`,
                                minHeight: '44px',
                            }}
                        >
                            {isNarrow && (
                                <button
                                    onClick={() => setSidebarOpen(true)}
                                    className="flex items-center justify-center w-8 h-8 rounded-lg hover:opacity-80 transition-opacity shrink-0"
                                    style={{ color: 'var(--text-secondary)', border: '1px solid var(--app-border)' }}
                                >
                                    <Menu size={16} />
                                </button>
                            )}
                            {saveError && (
                                <span
                                    className="flex items-center gap-1 text-xs mr-auto"
                                    style={{ color: 'var(--accent-red)' }}
                                >
                                    <AlertTriangle size={13} className="shrink-0" />
                                    {saveError}
                                </span>
                            )}
                            {dirty && (
                                <span
                                    className="flex items-center gap-2 text-xs font-medium min-w-0"
                                    style={{ color: 'var(--accent)' }}
                                    data-unsaved-status={carriedOver.length > 0 ? 'carried' : 'session'}
                                >
                                    <span
                                        className="w-2 h-2 rounded-full animate-pulse shrink-0"
                                        style={{ background: 'var(--accent)' }}
                                    />
                                    <span className="truncate">
                                        {countdown !== null
                                            ? t('admin.save.autoIn', { s: String(countdown) })
                                            : t('admin.save.unsaved')}
                                        {carriedOver.length > 0 && (
                                            <span className="font-normal" style={{ color: 'var(--text-secondary)' }}>
                                                {' · '}
                                                {t('admin.save.carriedOver')}
                                            </span>
                                        )}
                                    </span>
                                </span>
                            )}
                            <RemoteChangeNotice />
                            <EditHistoryControls />
                            {dirty ? (
                                <>
                                    <button
                                        onClick={revert}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium hover:opacity-80 transition-opacity"
                                        style={{
                                            background: 'var(--app-bg)',
                                            color: 'var(--text-secondary)',
                                            border: '1px solid var(--app-border)',
                                        }}
                                    >
                                        <X size={13} /> {t('admin.save.discard')}
                                    </button>
                                    <button
                                        onClick={save}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white hover:opacity-80 transition-opacity"
                                        style={{ background: 'var(--accent)' }}
                                    >
                                        <Save size={13} /> {t('admin.save.save')}
                                    </button>
                                </>
                            ) : (
                                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                    {t('admin.save.saved')}
                                </span>
                            )}
                        </div>

                        <main className="aura-scroll flex-1 overflow-auto">
                            <Outlet />
                        </main>
                    </div>
                    {/* Portal target: inside admin container so portals inherit admin theme CSS vars */}
                    <div ref={setPortalTarget} />
                    <SetupWizard save={save} />
                </div>
            </PortalTargetContext.Provider>
        </PortalThemeContext.Provider>
    );
}

/**
 * "ioBroker users only" (#1091): the backend is opened by the ioBroker login, so
 * say whose - the admin PIN names nobody.
 */
function LoggedInAs() {
    const t = useT();
    const info = useAuthStore((s) => s.loginInfo);
    useEffect(() => {
        void loadAdminStatus();
    }, []);
    if (!info || info.mode !== 'iobroker' || !info.iobrokerUser) return null;
    return (
        <div
            className="flex items-center gap-3 px-3 py-2 text-sm"
            style={{ color: 'var(--text-secondary)' }}
            data-aura-logged-in-as
            title={t('admin.nav.loggedInAsHint')}
        >
            <UserCheck size={17} className="shrink-0" />
            <span className="min-w-0 leading-tight">
                {t('admin.nav.loggedInAs')}{' '}
                <strong className="break-words" style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
                    {info.iobrokerUser}
                </strong>
            </span>
        </div>
    );
}
