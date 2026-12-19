import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { managedStorage } from './persistManager';
import type { TabBarSettings, LayoutMenuItem, HeaderItem, TitleAction } from './dashboardStore';
import type { SwipeAction } from '../utils/swipeNav';

export interface FrontendSettings {
    customCSS: string;
    customCSSEnabled: boolean;
    customCSSInEditor: boolean;
    customJS: string;
    customJSEnabled: boolean;
    customJSInEditor: boolean;
    showHeader: boolean;
    headerTitle: string;
    /** Click on the header title (#922). */
    headerTitleAction: TitleAction;
    showConnectionBadge: boolean;
    showAdminLink: boolean;
    /** Bell with the unread-message counter (issue #429). */
    showMessageBell: boolean;
    // Header clock
    headerClockEnabled: boolean;
    headerClockDisplay: 'time' | 'date' | 'datetime';
    headerClockShowSeconds: boolean;
    headerClockDateLength: 'short' | 'long';
    headerClockCustomFormat: string;
    // Header datapoint
    headerDatapoint: string;
    headerDatapointTemplate: string;
    /**
     * Extra header elements (clock / datapoint / text / widget). Undefined on
     * configs written before this existed — deriveHeaderItems() then projects the
     * two legacy slots above onto this list, so nothing disappears on upgrade.
     */
    headerItems?: HeaderItem[];
    gridRowHeight: number;
    gridSnapX: number;
    gridGap: number;
    widgetPadding: number;
    // Tab bar appearance & items — global defaults; layouts may override per-field
    tabBar: TabBarSettings;
    wizardMaxDatapoints: number;
    fontScale: number;
    /** Size factor of icons and controls (buttons, toggles, chips). Unset = follows fontScale. */
    controlScale?: number;
    mobileBreakpoint: number;
    /** Columns of the phone flow below mobileBreakpoint (1 = the classic single-column stack). */
    mobileCols: number;
    /** Below this width (and at/above mobileBreakpoint) the dashboard flows its widgets
     *  into `tabletCols` columns instead of the desktop grid. 0 (or ≤ mobileBreakpoint) = off. */
    tabletBreakpoint: number;
    tabletCols: number;
    /** Columns of the tablet band while the window is a low landscape screen — a phone
     *  turned sideways (#1030). 0 = off (tabletCols applies). */
    landscapeCols: number;
    /** Window height (px) up to which a landscape window counts as a phone for landscapeCols. */
    landscapeMaxHeight: number;
    /** How a column flow (tablet, or a phone with mobileCols > 1) deals its unpinned cards (#939):
     *  'count' = fewest cards, 'height' = shortest column, 'compact' = as few columns as needed. */
    flowFill: 'count' | 'height' | 'compact';
    /** Desktop grid width (#413): 'fixed' keeps every column ≈ gridSnapX px wide (a wider
     *  window leaves space, a narrower one scrolls); 'fluid' keeps the column count and
     *  stretches the columns so the widgets fill the window. Heights stay in px. */
    gridWidthMode: 'fixed' | 'fluid';
    /** Desktop grid narrower than the window (fixed grid, or fluid capped by fluidMaxScale):
     *  draw it centred instead of left-aligned. Frontend only, the editor stays left (#1104). */
    gridCenter: boolean;
    /** Fluid grid: width in px the layout was designed for. 0 = the width the section's
     *  widgets occupy, so the content always spans the full window. */
    fluidDesignWidth: number;
    /** Fluid grid with design width 0 (auto): every tab takes its OWN rightmost widget edge as
     *  100 %, so each tab fills the window; off = one extent for all tabs of the section (#1095). */
    fluidPerTab: boolean;
    /** Fluid grid: smallest factor the design is squeezed to; below it the grid scrolls. */
    fluidMinScale: number;
    /** Fluid grid: largest factor the design is stretched to (ultra-wide screens); 0 = no cap. */
    fluidMaxScale: number;
    /** Fluid grid, vertical: 'fixed' keeps gridRowHeight px rows; 'scale' scales the rows with the
     *  width (widgets keep their aspect ratio); 'fill' stretches the rows until the tab's content
     *  reaches the bottom of the screen (never squeezes). Ignored on the fixed grid. */
    gridHeightMode: 'fixed' | 'scale' | 'fill';
    /** Editor: lay the fluid grid out like the frontend on the guidelines' target size
     *  (guidelinesWidth × guidelinesHeight) instead of the fixed design pitch. Display only —
     *  positions and sizes are still stored in grid cells. Ignored on the fixed grid. */
    editorFluidPreview: boolean;
    language: 'de' | 'en';
    /** Start assistant finished or skipped — for the installation, not one browser.
     *  Unset on fresh installs: the admin then offers it after the first config load. */
    setupWizardDone?: boolean;
    /**
     * Page assistant: where the templates come from. `published` (default): the released file
     * on GitHub. `source`: the source file on GitHub's main branch, unpublished templates
     * included — a test channel for whoever tries new templates before they are released.
     */
    recipeChannel?: 'published' | 'source';
    /** Hide the draggable touch scroll indicator over the dashboard grid (mobile/coarse pointers). */
    hideGridScrollbar: boolean;
    // Guidelines overlay
    guidelinesEnabled: boolean;
    guidelinesWidth: number;
    guidelinesHeight: number;
    guidelinesShowInFrontend: boolean;
    /** Show a live badge with the current device viewport resolution (window inner size). */
    guidelinesShowResolution: boolean;
    // Layout drawer (hamburger) — global toggle
    layoutDrawerEnabled: boolean;
    layoutDrawerShowSingle: boolean;
    layoutDrawerSize: 'sm' | 'md' | 'lg';
    /** Floating button auto-hides; reveals near top edge (mouse) or top-touch (touch). */
    layoutDrawerAutoHide: boolean;
    /**
     * floating/tabbar: hamburger trigger opening an overlay (only when header is hidden).
     * sidebar: permanently docked left menu (no overlay), always visible — works with or without header.
     * top/bottom: permanently docked horizontal section bar (like the tab bar) above / below the dashboard.
     */
    layoutDrawerPlacement: 'floating' | 'tabbar' | 'sidebar' | 'top' | 'bottom';
    /**
     * Placement below the mobile breakpoint, where a docked sidebar would eat too
     * much horizontal space. 'auto' puts the hamburger into the tab bar when that
     * bar is visible anyway and floats it otherwise, so a single-tab section can
     * keep its bar-less look; any other value forces that placement on mobile.
     */
    layoutDrawerMobilePlacement: 'auto' | 'floating' | 'tabbar' | 'sidebar' | 'top' | 'bottom';
    /**
     * Placement in the tablet band (between mobileBreakpoint and tabletBreakpoint,
     * #413). Same choices and the same 'auto' rule as on mobile: the docked sidebar
     * becomes a hamburger so the column flow gets the width, everything else stays.
     */
    layoutDrawerTabletPlacement: 'auto' | 'floating' | 'tabbar' | 'sidebar' | 'top' | 'bottom';
    /** Docked sidebar (placement='sidebar'): left (default) or right edge of the screen. */
    layoutDrawerSidebarSide?: 'left' | 'right';
    /** Width in px of the docked sidebar (placement='sidebar'). */
    layoutDrawerWidth: number;
    /** Top offset in px of the docked sidebar menu content (placement='sidebar'). */
    layoutDrawerTopOffset: number;
    /** Bottom offset in px of the docked sidebar menu content (placement='sidebar'). */
    layoutDrawerBottomOffset: number;
    /** Show the menu title/header row. */
    layoutDrawerShowTitle: boolean;
    /** Drawer header title; empty falls back to the localized default ("Layouts"). */
    layoutDrawerTitle: string;
    /** Click on the menu title (#922). */
    layoutDrawerTitleAction: TitleAction;
    /** Extra space in px above the menu title row. */
    layoutDrawerTitleMarginTop: number;
    /** Extra space in px below the menu title row. */
    layoutDrawerTitleMarginBottom: number;
    /** How entries are shown in the drawer list. */
    layoutDrawerEntryStyle: 'iconAndName' | 'iconOnly' | 'nameOnly' | 'bulletAndName';
    /** Min height in px of each menu entry. */
    layoutDrawerEntryHeight: number;
    /** Selected-entry indicator style — mirrors the tab-bar indicator styles. */
    layoutDrawerIndicatorStyle: 'text' | 'underline' | 'filled' | 'pills';
    /** Entry text font size in px. */
    layoutDrawerFontSize: number;
    /** Entry icon size in px. */
    layoutDrawerIconSize: number;
    /** Tabs of each section as sub-entries in the stacked menu (#951): off, foldable per section, always open. */
    layoutDrawerTabs: 'off' | 'collapsible' | 'expanded';
    /** Horizontal-bar placement (top/bottom): alignment of the section entries in the bar. */
    layoutDrawerBarAlignment: 'left' | 'center' | 'right' | 'stretch';
    /** Horizontal-bar placement (top/bottom): hide the custom scroll indicator on mobile. */
    layoutDrawerHideMobileScrollbar: boolean;
    /** Tab-bar placement: keep the hamburger fixed at the bar's leading edge instead of scrolling away with the tabs. */
    layoutDrawerPinned: boolean;
    /** Extra elements (clock/datapoint/text) rendered above/below the layout list. */
    layoutDrawerItems: LayoutMenuItem[];
    // Idle return — auto-switch back to default tab after inactivity
    idleReturnEnabled: boolean;
    /** Seconds of inactivity before returning to the default tab. */
    idleReturnDelay: number;
    /** Idle state (#822): write clients.<id>.idle.active after `idleStateDelay` seconds without input. */
    idleStateEnabled: boolean;
    /** Seconds without input before the device counts as idle. */
    idleStateDelay: number;
    /** Swipe navigation (#908): a touch swipe across the dashboard switches tab / section. */
    swipeNavEnabled: boolean;
    /** What a horizontal swipe switches. */
    swipeNavHorizontal: SwipeAction;
    /** What a vertical swipe switches — only once the content is scrolled to its edge. */
    swipeNavVertical: SwipeAction;
    /** After the last tab / section continue with the first one. */
    swipeNavWrap: boolean;
    /**
     * Icons for devices without internet (#290): load every icon the layout
     * uses right after boot instead of on first display, keep them on the
     * device, and never fall back to the public Iconify hosts.
     */
    iconsOffline: boolean;
    /**
     * Optimistic writes: reflect a setState locally the instant it is sent,
     * instead of waiting for ioBroker to push the change back. Fixes stale UI
     * for datapoints that never echo an ack:false write (e.g. plain
     * 0_userdata variables with no adapter). Default true.
     */
    optimisticUpdates: boolean;
    // Super-admin access (empty = feature disabled)
    superAdminKey: string;
    /**
     * Base URL prepended to relative ioBroker admin paths (e.g. "/meteoalarm.admin/icons/...")
     * encountered in JSON-rendered images. Empty → auto-derive from current host on port 8081.
     * Example: "http://192.168.188.168:8081"
     */
    adminBaseUrl: string;
    /**
     * Global per-device battery-type assignments (resolved deviceId → type + optional quantity).
     * Overrides library auto-detection. Edited on the Admin → Batterien page, read by the
     * Statusübersicht widget. A device's battery type is a property of the device, not of a widget.
     */
    batteryTypeOverrides: Record<string, { type: string; quantity?: number }>;
    /**
     * Battery devices to ignore everywhere (inventory, low-battery warnings, stats).
     * Stored as resolved device ids (same key as batteryTypeOverrides). For false
     * positives or devices the user does not want tracked. Managed on Admin → Batterien.
     */
    batteryHiddenDevices: string[];
    /**
     * Reachability escape hatch for the Statusübersicht widget (global, applies to all such
     * widgets). Extra datapoint id patterns (text or /regex/) to treat as offline indicators
     * when the built-in heuristic misses them; `offlineInvert` flips the semantics for those
     * DPs (value FALSE means offline).
     */
    offlineExtraPatterns: string;
    offlineInvert: boolean;
}

interface ConfigState {
    frontend: FrontendSettings;
    /** Per-type size overrides. If missing, the registry defaultW/H is used. */
    widgetDefaults: Record<string, { w: number; h: number }>;
    updateFrontend: (patch: Partial<FrontendSettings>) => void;
    setWidgetDefault: (type: string, w: number, h: number) => void;
    resetWidgetDefault: (type: string) => void;
}

export const DEFAULT_FRONTEND: FrontendSettings = {
    customCSS: '',
    customCSSEnabled: true,
    customCSSInEditor: false,
    customJS: '',
    customJSEnabled: false,
    customJSInEditor: false,
    showHeader: true,
    headerTitle: 'Aura',
    headerTitleAction: { kind: 'none' },
    showConnectionBadge: true,
    showAdminLink: false,
    showMessageBell: false,
    headerClockEnabled: false,
    headerClockDisplay: 'time',
    headerClockShowSeconds: false,
    headerClockDateLength: 'short',
    headerClockCustomFormat: '',
    headerDatapoint: '',
    headerDatapointTemplate: '',
    gridRowHeight: 20,
    gridSnapX: 20,
    gridGap: 10,
    widgetPadding: 16,
    tabBar: {},
    wizardMaxDatapoints: 500,
    fontScale: 1,
    mobileBreakpoint: 600,
    mobileCols: 1,
    // Off by default: a persisted config without the key gets this value too, and a
    // wall tablet at 800 or 1024 px whose grid was designed for exactly that width
    // must not wake up in a two-column flow after an update (#413). Opt in per
    // layout or globally in the Grid section.
    tabletBreakpoint: 0,
    tabletCols: 2,
    // Off by default: existing tablet flows keep their column count (#1030).
    landscapeCols: 0,
    landscapeMaxHeight: 500,
    flowFill: 'count',
    // Off by default like the tablet band: a stretched grid would change every
    // existing dashboard after an update (#413).
    gridWidthMode: 'fixed',
    gridCenter: false,
    fluidDesignWidth: 0,
    fluidPerTab: false,
    fluidMinScale: 0.6,
    fluidMaxScale: 0,
    gridHeightMode: 'fixed',
    editorFluidPreview: false,
    language: 'de',
    hideGridScrollbar: false,
    // Fresh installs show the guidelines + resolution readout in the frontend so
    // users immediately see their device's viewport size (with a dismissible hint
    // explaining how to switch it off). Existing installs keep their persisted
    // values — zustand-persist rehydration overrides these defaults.
    guidelinesEnabled: true,
    guidelinesWidth: 1280,
    guidelinesHeight: 800,
    guidelinesShowInFrontend: true,
    guidelinesShowResolution: true,
    layoutDrawerEnabled: false,
    layoutDrawerShowSingle: false,
    layoutDrawerSize: 'md',
    layoutDrawerAutoHide: false,
    layoutDrawerPlacement: 'floating',
    layoutDrawerMobilePlacement: 'auto',
    layoutDrawerTabletPlacement: 'auto',
    layoutDrawerWidth: 240,
    layoutDrawerTopOffset: 0,
    layoutDrawerBottomOffset: 0,
    layoutDrawerShowTitle: true,
    layoutDrawerTitle: '',
    layoutDrawerTitleAction: { kind: 'none' },
    layoutDrawerTitleMarginTop: 0,
    layoutDrawerTitleMarginBottom: 0,
    layoutDrawerEntryStyle: 'iconAndName',
    layoutDrawerEntryHeight: 48,
    layoutDrawerIndicatorStyle: 'filled',
    layoutDrawerFontSize: 14,
    layoutDrawerIconSize: 16,
    layoutDrawerTabs: 'off',
    layoutDrawerBarAlignment: 'left',
    layoutDrawerHideMobileScrollbar: false,
    layoutDrawerPinned: false,
    layoutDrawerItems: [],
    idleReturnEnabled: false,
    idleReturnDelay: 30,
    idleStateEnabled: true,
    idleStateDelay: 120,
    swipeNavEnabled: false,
    swipeNavHorizontal: 'tabs',
    swipeNavVertical: 'off',
    swipeNavWrap: false,
    iconsOffline: false,
    optimisticUpdates: true,
    superAdminKey: '',
    adminBaseUrl: '',
    batteryTypeOverrides: {},
    batteryHiddenDevices: [],
    offlineExtraPatterns: '',
    offlineInvert: false,
};

export const useConfigStore = create<ConfigState>()(
    persist(
        (set) => ({
            frontend: DEFAULT_FRONTEND,
            widgetDefaults: {},
            updateFrontend: (patch) => set((s) => ({ frontend: { ...s.frontend, ...patch } })),
            setWidgetDefault: (type, w, h) =>
                set((s) => ({ widgetDefaults: { ...s.widgetDefaults, [type]: { w, h } } })),
            resetWidgetDefault: (type) =>
                set((s) => {
                    const next = { ...s.widgetDefaults };
                    delete next[type];
                    return { widgetDefaults: next };
                }),
        }),
        {
            name: 'aura-config',
            storage: createJSONStorage(() => managedStorage),
            // Deep-merge persisted `frontend` onto DEFAULT_FRONTEND so configs saved
            // before a new setting was added still get its default (zustand's default
            // merge is shallow and would drop newly-added keys → undefined at runtime).
            merge: (persisted, current) => {
                const p = (persisted ?? {}) as Partial<ConfigState>;
                const pf: Partial<FrontendSettings> = p.frontend ?? {};
                const frontend = { ...DEFAULT_FRONTEND, ...pf };
                // The resolution badge is independent of the guideline lines and defaults ON,
                // but only for fresh installs. An existing install (persisted frontend present)
                // that predates this key must NOT get the badge switched on by the upgrade —
                // otherwise every existing client would suddenly show it. Absence of the key in
                // a persisted frontend = existing install → keep it off until explicitly enabled.
                if (p.frontend && pf.guidelinesShowResolution === undefined) {
                    frontend.guidelinesShowResolution = false;
                }
                return {
                    ...current,
                    ...p,
                    frontend,
                    widgetDefaults: p.widgetDefaults ?? current.widgetDefaults,
                };
            },
        },
    ),
);
