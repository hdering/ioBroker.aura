import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactGridLayout from 'react-grid-layout/legacy';
import { Loader2, Monitor } from 'lucide-react';
import { useBootLoading } from '../../utils/bootContext';
import { useDashboardStore, useActiveLayout, resolveTabBarSettings } from '../../store/dashboardStore';
import { useConfigStore } from '../../store/configStore';
import { docsUrl } from '../../utils/docsUrl';
import {
    GUIDELINES_CHROME,
    guidelinesTopInset,
    insetKeyFor,
    readMeasuredInset,
    storeMeasuredInset,
} from '../../utils/guidelinesInset';
import { tabBarShowsOnOwn, visibleTabCount } from '../../utils/tabBarVisible';
import { useIsProbe, useProbeFill } from '../../utils/probeContext';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { useWidgetCollapseStore } from '../../store/widgetCollapseStore';
import {
    collapsibleWidget,
    collapsedPadY,
    collapsedRows,
    isCollapsedNow,
    COLLAPSED_HEADER_FALLBACK_PX,
} from '../../utils/widgetCollapse';
import { useWidgetFullscreenStore } from '../../store/widgetFullscreenStore';
import { WidgetFullscreenOverlay } from './WidgetFullscreenOverlay';
import { useAutoHeightStore } from '../../store/autoHeightStore';
import { mirrorAutoHeightView, stacksToContent, usesContentAutoHeight } from '../../utils/autoHeight';
import { WidgetFrame } from './WidgetFrame';
import { TouchScrollbar } from './TouchScrollbar';
import { useReflowHiddenIds, useConditionReflowIds } from '../../hooks/useConditionStyle';
import { useEffectiveSettings } from '../../hooks/useEffectiveSettings';
import { ActiveLayoutContext } from '../../contexts/ActiveLayoutContext';
import { ViewVisibleContext } from '../../contexts/ViewVisibleContext';
import { ActiveSectionContext } from '../../contexts/ActiveSectionContext';
import { DashboardMobileContext } from '../../contexts/DashboardMobileContext';
import { StackedLayoutContext } from '../../hooks/useContentAutoHeight';
import type { WidgetConfig } from '../../types';
import type { Tab } from '../../store/dashboardStore';
import { useT } from '../../i18n';
import { getDragBridge, setDragBridge, setTabDropAccept, type TabDropAccept } from '../../utils/dragBridge';
import { verticalCompact } from '../../utils/gridCompact';
import {
    groupAutoShrink,
    groupRows,
    heightsForScope,
    isFramelessGroup,
    withContentHeights,
} from '../../utils/groupLayout';
import { clearResizeSize, showResizeSize } from '../../utils/resizeSizeBadge';
import { hasExpandedHeaderItems } from '../../utils/headerItems';
import { isGroupType } from '../../utils/groupTypes';
import { runtimeId, useRuntimeScope } from '../../contexts/RenderTransformContext';
import { TabChainProvider } from '../../contexts/TabChainContext';
import { mirrorFollowsSourceSize, mirrorTargetWidgetId, withSourceSize } from '../../utils/mirrorSource';
import { flowBands, flowGridTemplate, flowModeFor, normalizeFlowFill } from '../../utils/flowOrder';
import { useFlowHeights } from '../../hooks/useFlowHeights';
import { compactedRows, gridColumns, gridRows, tabGridModes } from '../../utils/gridColumns';
import { GridRowHeightContext, GridScaleContext } from '../../contexts/GridScaleContext';
import { useViewportWidth } from '../../hooks/useViewportWidth';
import { useLandscapeLow } from '../../hooks/useLandscapeLow';
import { useGridEditInteraction } from '../../hooks/useGridEditInteraction';
import { reportMetric } from '../../utils/perfMetrics';
import { resolveEmbedMobileHeight } from '../../utils/embedMobileHeight';
import { cardPadding } from '../../utils/cardPadding';
import { measureRenderedWidgets, reportSignature, sendRenderReport } from '../../utils/renderReport';
import { GridResizeContext, type GridResizeApi } from './GridResizeContext';
import { resizeInGrid } from '../../utils/gridResize';

// Default gap — overridden by config at runtime
const DEFAULT_MARGIN = 10;

/**
 * Widgets whose whole body is an embedded foreign document: the page inside scales
 * with the frame's width, so on the narrow mobile column the stored row count leaves
 * a tall empty band above and below the content (issue #645). They keep their desktop
 * aspect ratio on mobile instead, unless `mobileHeight` asks for rows or a fixed height
 * (#772) — see utils/embedMobileHeight and the mobile branch.
 */
const EMBED_TYPES = new Set(['iframe', 'html']);
/** Floor for that shrink, so a wide-and-flat frame doesn't collapse to a few pixels. */
const EMBED_MOBILE_MIN_H = 120;

interface DashboardProps {
    readonly?: boolean;
    editMode?: boolean;
    onLayoutChange?: (widgets: WidgetConfig[]) => void;
    /** Override tabs for frontend readonly view (specific layout by slug) */
    viewTabs?: Tab[];
    viewActiveTabId?: string;
    /** Layout ID for per-layout settings resolution. If omitted, uses activeLayout.id (admin editor). */
    layoutId?: string;
    /** Active section id — the dashboard renders the tabs of this section. */
    sectionId?: string;
    /** A visited section kept mounted but hidden while another one shows (#65):
     *  renders as usual, reports nothing. */
    inactive?: boolean;
    /** Rendered inside a tab mirror (MirrorWidget): no fullscreen overlay, guidelines,
     *  resolution badge, touch scrollbar or render report — those belong to the page. */
    embedded?: boolean;
    /** Embedded only: always the desktop grid, never the phone/tablet flow — the
     *  mirror scales the grid to its box instead. */
    forceGrid?: boolean;
    /** Embedded only: never stretch the rows to the visible height ('fill') — a mirror
     *  that fits the tab's height into its box would chase its own stretch. */
    noFillRows?: boolean;
}

/** Highest column a list of widgets occupies (x + w), floor 2. */
const usedColsOf = (list: readonly WidgetConfig[]) => list.reduce((m, w) => Math.max(m, w.gridPos.x + w.gridPos.w), 2);

export function Dashboard({
    readonly = false,
    editMode = false,
    onLayoutChange,
    viewTabs,
    viewActiveTabId,
    layoutId,
    sectionId,
    inactive = false,
    embedded = false,
    forceGrid = false,
    noFillRows = false,
}: DashboardProps) {
    const activeLayout = useActiveLayout();
    const { updateWidget, updateWidgetById, updateLayouts, removeWidget, addWidgetToLayoutTab } = useDashboardStore();

    // Resolve the section whose tabs this dashboard renders. The frontend passes an
    // explicit layoutId + sectionId (its layout may differ from the admin editor's
    // active layout); the admin editor falls back to the active layout's section.
    const section = useDashboardStore((s) => {
        const l = (layoutId ? s.layouts.find((x) => x.id === layoutId) : undefined) ?? activeLayout;
        return (
            (sectionId ? l.sections.find((sec) => sec.id === sectionId) : undefined) ??
            l.sections.find((sec) => sec.id === l.activeSectionId) ??
            l.sections[0]
        );
    });

    // Use effective settings cascade global → layout → section.
    const effectiveLayoutId = layoutId ?? activeLayout.id;
    const settings = useEffectiveSettings(effectiveLayoutId, section?.id);

    const cellSize = settings.gridRowHeight ?? 20;
    const widgetPadding = settings.widgetPadding ?? 16;
    // Measured content heights for auto-height widgets (RAM-only, per widget id).
    const autoHeights = useAutoHeightStore((s) => s.heights);
    // Measured group header heights — see groupRows / GroupWidget.
    const groupHeaderHeights = useAutoHeightStore((s) => s.groupHeaders);
    // Measured collapsed-header heights of folded non-group widgets (issue #676).
    const collapsedHeaderHeights = useAutoHeightStore((s) => s.collapsedHeaders);
    const snapX = settings.gridSnapX ?? settings.gridRowHeight ?? 20;
    const MARGIN = settings.gridGap ?? DEFAULT_MARGIN;
    const groupDefs = useGroupDefsStore((s) => s.defs);
    const groupCollapsed = useWidgetCollapseStore((s) => s.collapsed);
    // Inside a tab mirror the widgets register under a per-mirror runtime id, so the
    // copy and the original tab measure, fold and hide apart (see RuntimeScopeContext).
    const scope = useRuntimeScope();
    const rid = useCallback((id: string) => runtimeId(id, scope), [scope]);
    /** A folded widget (issue #676): only its header row shows, so the box shrinks
     *  to that row and the widgets below move up. Two paths draw the header — the
     *  GroupWidget for a group (measured into groupHeaders), the WidgetFrame for
     *  every other type (collapsedHeaders). The config that decides is the source
     *  group for a mirror of a group (the mirror shows the group's own header) and
     *  the mirror itself for everything else (its frame draws the header). Editor
     *  folding needs the widget's `collapseInEditor` as well — see collapsibleWidget. */
    const collapsedItemNow = useCallback(
        (w: WidgetConfig, source: WidgetConfig) => {
            const cfg = isGroupType(source.type) ? source : w;
            return (
                collapsibleWidget(cfg.type, cfg.options as Record<string, unknown> | undefined, { editMode }) &&
                // GroupWidget folds under the group's own id, the frame under its runtime id.
                isCollapsedNow(groupCollapsed, isGroupType(source.type) ? cfg.id : rid(cfg.id))
            );
        },
        [editMode, groupCollapsed, rid],
    );
    /** Same, for a non-group frame only (the group has its own height path). */
    const frameCollapsedNow = useCallback(
        (w: WidgetConfig, source: WidgetConfig) => !isGroupType(source.type) && collapsedItemNow(w, source),
        [collapsedItemNow],
    );
    /** True for a group that actually holds children — i.e. one whose height is
     *  derived from its content instead of the stored gridPos.h. */
    const hasGroupChildren = useCallback(
        (w?: WidgetConfig) => {
            if (!w || !isGroupType(w.type)) return false;
            const defId = w.options?.defId as string | undefined;
            return !!defId && (groupDefs[defId]?.length ?? 0) > 0;
        },
        [groupDefs],
    );
    // Every widget on the dashboard, by id — used to resolve a mirror's source so
    // a mirror of a group can hug/derive its height exactly like the source group
    // does (a mirror is not type 'group', so without this it would render at its
    // stored gridPos.h and compress the group's children — see the hug logic below).
    const allLayoutsForMirror = useDashboardStore((s) => s.layouts);
    const widgetById = useMemo(() => {
        const m = new Map<string, WidgetConfig>();
        for (const l of allLayoutsForMirror)
            for (const sec of l.sections) for (const tb of sec.tabs) for (const wdg of tb.widgets) m.set(wdg.id, wdg);
        return m;
    }, [allLayoutsForMirror]);
    const mobileBreakpoint = settings.mobileBreakpoint ?? 600;
    // Tablet band (#413): 0 = off, and a value at/below the mobile breakpoint is off too.
    const tabletBreakpoint = settings.tabletBreakpoint ?? 0;
    const tabletCols = Math.min(4, Math.max(1, Math.round(settings.tabletCols ?? 2)));
    // Columns of the phone flow — 1 is the classic single-column stack.
    const mobileCols = Math.min(4, Math.max(1, Math.round(settings.mobileCols ?? 1)));
    // The tablet band is measured on the window, not on this component's box — see
    // flowModeFor. The box (containerWidth, below) still decides the phone stack.
    const viewportWidth = useViewportWidth();
    // Phone in landscape (#1030): its own column count inside the tablet band.
    // 0 = off — the band keeps tabletCols, as it always did.
    const landscapeCols = Math.min(4, Math.max(0, Math.round(settings.landscapeCols ?? 0)));
    const landscapeLow = useLandscapeLow(landscapeCols > 0 ? (settings.landscapeMaxHeight ?? 500) : 0);
    const hideGridScrollbar = settings.hideGridScrollbar ?? false;
    const guidelinesEnabled = settings.guidelinesEnabled ?? false;
    const guidelinesWidth = settings.guidelinesWidth ?? 1280;
    const guidelinesHeight = settings.guidelinesHeight ?? 800;
    const guidelinesShowInFrontend = settings.guidelinesShowInFrontend ?? false;
    const guidelinesShowResolution = settings.guidelinesShowResolution ?? true;

    // A docked sidebar menu occupies real horizontal space to the left of the dashboard,
    // so the guideline (which marks the target *device* width) must subtract the menu
    // width: usable dashboard = deviceWidth − menu. A floating / tab-bar menu overlays
    // content without insetting the dashboard, so nothing is subtracted there.
    // The section menu (docked sidebar) only insets the dashboard when the active
    // layout has more than one visible section.
    const layoutForMenu = useDashboardStore((s) =>
        layoutId ? (s.layouts.find((x) => x.id === layoutId) ?? activeLayout) : activeLayout,
    );
    const visibleSectionCount = layoutForMenu.sections.filter((sec) => !sec.hidden).length;
    const dockedSidebar =
        (settings.layoutDrawerEnabled ?? false) &&
        (settings.layoutDrawerPlacement ?? 'floating') === 'sidebar' &&
        (visibleSectionCount > 1 || (settings.layoutDrawerShowSingle ?? false));
    const guidelinesMenuInset = dockedSidebar ? (settings.layoutDrawerWidth ?? 240) : 0;

    // Vertical chrome above the grid (header + top section bar + top tab bar).
    // The horizontal guideline marks the device's bottom edge, which in grid
    // content coordinates sits at guidelinesHeight − this inset. Computed from
    // settings (mirroring App.tsx's frame logic) so it is identical in the
    // frontend and the editor preview — see utils/guidelinesInset.ts (#489).
    const globalTabBar = useConfigStore((s) => s.frontend.tabBar);
    const drawerBarTop =
        (settings.layoutDrawerEnabled ?? false) &&
        (visibleSectionCount > 1 || (settings.layoutDrawerShowSingle ?? false)) &&
        (settings.layoutDrawerPlacement ?? 'floating') === 'top';
    const tabBarResolved = resolveTabBarSettings(
        resolveTabBarSettings(globalTabBar, layoutForMenu.settings?.tabBar),
        section?.settings?.tabBar,
    );
    const guidelineTabs = viewTabs ?? section?.tabs ?? [];
    // Same rule the bar itself uses. A section-menu hamburger injected into the bar
    // can make it render for a single tab too, but that only happens on mobile —
    // this estimator deliberately describes the desktop chrome (see file header).
    const tabBarVisible = tabBarShowsOnOwn(visibleTabCount(guidelineTabs), tabBarResolved);
    const guidelinesFallbackInset = guidelinesTopInset({
        showHeader: settings.showHeader ?? true,
        tabBarVisible,
        tabBarAtBottom: tabBarResolved.position === 'bottom',
        sectionBarTop: drawerBarTop,
    });
    const guidelinesInsetKey = insetKeyFor(effectiveLayoutId, section?.id);

    const showGuidelines = !embedded && guidelinesEnabled && (editMode || guidelinesShowInFrontend);
    // The resolution badge is independent of the guideline lines: it follows its
    // own toggle and shows in both the editor and the frontend when enabled.
    const showResolution = !embedded && guidelinesShowResolution;

    // Fixed-position overlay (badge + first-run hint). Rendered in BOTH the desktop
    // and the mobile branch so the resolution shows in every view, not only above the
    // mobile breakpoint.
    const resolutionOverlay = showResolution && (
        <>
            <ResolutionBadge />
            {!editMode && <GuidelinesHint />}
        </>
    );

    // In frontend view, use provided override; otherwise use the active section
    // A mirror with "Größe wie Quelle" is placed with its source's w × h (#1041) —
    // derived here once, so the desktop grid, the phone stack and the editor all see it.
    const rawTabs = viewTabs ?? section.tabs;
    const tabs = useMemo(
        () =>
            rawTabs.map((tab) => {
                const list = tab.widgets ?? [];
                const sized = list.map((w) => withSourceSize(w, widgetById));
                return sized.some((w, i) => w !== list[i]) ? { ...tab, widgets: sized } : tab;
            }),
        [rawTabs, widgetById],
    );
    const activeTabId = viewActiveTabId ?? section.activeTabId;

    // One stable callback for every frame — an inline arrow would defeat WidgetFrame's memo.
    // The frontend shows its own layout/tab (URL-driven), not the store's active ones, so
    // updateWidget (active layout → active section → active tab) would miss the widget and
    // drop the edit — a timer event or master toggle never stuck (#731). There the widget
    // is looked up by id in the rendered layout (visited tabs stay mounted, too).
    const frontendView = !!viewTabs;
    const handleConfigChange = useCallback(
        (cfg: WidgetConfig) =>
            frontendView ? updateWidgetById(cfg.id, cfg, effectiveLayoutId) : updateWidget(cfg.id, cfg),
        [frontendView, effectiveLayoutId, updateWidget, updateWidgetById],
    );

    // Track which tabs have ever been activated. Only those get their widgets
    // mounted — pre-mounting all tabs would defeat lazy widget chunks (echarts,
    // recharts) and load chart libs even on tabs that have no charts. Tabs the
    // user *did* visit stay mounted so iframe widgets keep their state.
    const [mountedTabIds, setMountedTabIds] = useState<Set<string>>(() =>
        activeTabId ? new Set([activeTabId]) : new Set(),
    );
    useEffect(() => {
        if (!activeTabId) return;
        setMountedTabIds((prev) => (prev.has(activeTabId) ? prev : new Set(prev).add(activeTabId)));
    }, [activeTabId]);

    // Perf: measure tab-switch latency in the live frontend (skip the initial
    // tab and the admin editor). Two rAFs → after the switched-in tab has painted.
    const tabSwitchFirstRef = useRef(true);
    useEffect(() => {
        if (editMode || inactive || embedded || !activeTabId) return;
        if (tabSwitchFirstRef.current) {
            tabSwitchFirstRef.current = false;
            return;
        }
        if (typeof performance === 'undefined' || typeof requestAnimationFrame === 'undefined') return;
        const start = performance.now();
        const raf2 = { id: 0 };
        const raf1 = requestAnimationFrame(() => {
            raf2.id = requestAnimationFrame(() => reportMetric('tabSwitch', performance.now() - start));
        });
        return () => {
            cancelAnimationFrame(raf1);
            if (raf2.id) cancelAnimationFrame(raf2.id);
        };
    }, [activeTabId, editMode, inactive, embedded]);

    const reflowHiddenIds = useReflowHiddenIds();
    // An off-screen probe render measures the same way and says so in its report
    // (utils/probeContext.tsx). Without the flag a measurement from a tab nobody
    // had open would read exactly like one from a screen in use.
    const isProbe = useIsProbe();
    const isFillProbe = useProbeFill();

    // ── Rendered geometry → the MCP server (utils/renderReport.ts) ──────────
    // Only from the real frontend (viewTabs), never from the admin editor: its
    // preview column is narrower than the dashboard and would report heights
    // nobody ever sees. Debounced, and only when something actually changed —
    // a report per render would be a socket message per condition update.
    const lastReportRef = useRef('');
    useEffect(() => {
        // A tab mirror is a copy at another size — the original tab reports itself.
        if (editMode || inactive || embedded || !viewTabs || !activeTabId) return;
        const tab = tabs.find((t) => t.id === activeTabId);
        if (!tab) return;
        let timer = 0;
        const send = () => {
            // A fill probe may render the tab that is also on screen, so the two
            // copies are told apart by whether they sit inside the probe container.
            const root = Array.from(document.querySelectorAll(`[data-aura-tab-id="${CSS.escape(activeTabId)}"]`)).find(
                (el) => !!el.closest('[data-aura-render-probe]') === isProbe,
            );
            if (!root) return;
            const widgets = measureRenderedWidgets(root);
            if (!widgets.length) return;
            const report = {
                tabId: activeTabId,
                tab: `${activeLayout.name} / ${section.name} / ${tab.name}`,
                viewport: { w: window.innerWidth, h: window.innerHeight },
                gridWidth: Math.round(root.getBoundingClientRect().width),
                presentation: { fontScale: settings.fontScale ?? 1, widgetPadding },
                grid: { rowHeight: cellSize, gap: MARGIN, snapX },
                widgets,
                ...(isProbe ? { probe: true } : {}),
                ...(isProbe && isFillProbe ? { fill: true } : {}),
                // A condition with „Reflow“ takes the card out of the grid entirely
                // (it stays mounted off-screen). Without this list the server sees a
                // widget it knows from the configuration simply not reported and
                // cannot tell "hidden on purpose" from "drew nothing".
                hidden: (tab.widgets ?? []).filter((w) => reflowHiddenIds.has(rid(w.id))).map((w) => w.id),
            };
            const signature = reportSignature(report);
            if (signature === lastReportRef.current) return;
            lastReportRef.current = signature;
            sendRenderReport(report);
        };
        // 1.2 s after the last change: long enough for lazy widget chunks and
        // the grid's own settle, short enough to be there when someone asks.
        const schedule = () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(send, 1200);
        };
        schedule();
        window.addEventListener('resize', schedule);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('resize', schedule);
        };
    }, [
        activeTabId,
        editMode,
        inactive,
        embedded,
        rid,
        viewTabs,
        tabs,
        activeLayout.name,
        section.name,
        settings.fontScale,
        widgetPadding,
        cellSize,
        MARGIN,
        snapX,
        reflowHiddenIds,
        isProbe,
        isFillProbe,
    ]);

    // Raw condition verdict (works in edit mode too) — drives group auto-shrink.
    const conditionReflowIds = useConditionReflowIds();

    // ── Widget fullscreen overlay (issue #644) ─────────────────────────────
    // Synchronous render-time check: only show the overlay when the widget that
    // triggered it is on the currently active tab. This avoids async useEffect
    // timing issues (all tabs stay mounted, so widget-unmount cleanup never fires).
    // A group child does not appear in
    // tabs[].widgets (its config lives in useGroupDefsStore), so "owner tab not
    // found" means "shown anyway" — the trigger can only have been on screen, and
    // App.tsx clears the overlay on every tab change regardless.
    const widgetFullscreen = useWidgetFullscreenStore((s) => s.target);
    const setWidgetFullscreen = useWidgetFullscreenStore((s) => s.setTarget);
    const widgetFullscreenTabId = widgetFullscreen
        ? (tabs.find((t) => (t.widgets ?? []).some((w) => w.id === widgetFullscreen.widgetId))?.id ?? null)
        : null;
    // A tab mirror leaves it to the page's own dashboard, which shows the overlay
    // for a widget it cannot find on its tabs anyway. A section that is kept mounted
    // in the background stays out too: the overlay is portaled into the page root
    // (#1114), out of the display:none wrapper that used to hide its copy of a group
    // child's overlay — every visited section would otherwise stack one on top.
    const showWidgetFullscreen =
        !embedded &&
        !inactive &&
        widgetFullscreen !== null &&
        (widgetFullscreenTabId === null || widgetFullscreenTabId === activeTabId);

    // ── container width measurement ────────────────────────────────────────
    // Use a callback ref instead of useRef + useEffect so that the ResizeObserver
    // is correctly connected to whichever DOM element is currently mounted.
    // A plain useEffect with [] deps could keep watching a detached element,
    // causing some browsers (Chrome) to fire with width=0, setting containerWidth=0
    // and making the tab appear blank ({rglWidth > 0 && ...} renders nothing).
    //
    // A zero is never believed, for the same reason and a worse one (#636). This
    // width decides which layout renders — below `mobileBreakpoint` the
    // single-column stack, in the tablet band the column flow, otherwise the
    // grid — and the element it is
    // measured on only exists INSIDE the chosen branch. A zero therefore does not
    // just blank the tab: it switches the branch, which mounts a different
    // scroller, which is measured, which switches it back. Reported from a phone
    // where that ran at 27 rebuilds a second — 342 DOM changes/s against 2/s on a
    // healthy device, at 14 fps, with the icons never surviving long enough to
    // finish loading. Delivering repeated zeros to this callback reproduces it
    // exactly (tools/tests/dashboard-zero-width.mjs). Keeping the last good width
    // costs nothing: a container that really has no width has nothing to lay out
    // anyway, and a hidden tab (display:none, measures 0) keeps the width it will
    // have when it is shown again instead of flashing blank on the way back.
    const roRef = useRef<ResizeObserver | null>(null);
    const [containerWidth, setContainerWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 0));
    // Visible height of the scroller's content box — only the fluid grid's
    // vertical 'fill' reads it (#413). A zero is never believed, like the width.
    const [containerHeight, setContainerHeight] = useState(0);
    // Width of the scroller's reserved scrollbar gutter (.aura-scroll: scrollbar-gutter
    // stable) — the frontend loses it on the same browser, so the editor's fluid preview
    // takes it off the target width too (#981).
    const [scrollGutter, setScrollGutter] = useState(0);
    // The live scroll element, exposed so TouchScrollbar can mirror its scroll
    // position (native scrollbars are hidden / invisible on touch devices).
    const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);

    const containerRefCallback = useCallback((el: HTMLDivElement | null) => {
        if (roRef.current) {
            roRef.current.disconnect();
            roRef.current = null;
        }
        setScrollEl(el);
        if (!el) return;
        // ONE source for this width, and it is the observer (#636).
        //
        // This used to seed the width from `el.clientWidth` here and then let the
        // observer correct it from `entry.contentRect.width`. Those are two
        // different boxes of the same element: clientWidth includes the padding,
        // contentRect does not, and the scroller carries `p-2`. Measured on a
        // 360 px phone: 360 against 344.
        //
        // That 16 px gap straddles a breakpoint, and this width decides which
        // layout renders. With `mobileBreakpoint` at 360 — the reporter's setting,
        // exactly their screen width — the seed says 360 ("not mobile", render the
        // grid) and the observer says 344 ("mobile", render the stack). Each branch
        // mounts its own scroller, which runs this callback again, which seeds 360
        // again. On a fast machine both updates land in one commit and it settles;
        // on their phone they land in separate ones and the dashboard rebuilt
        // itself 58 times a second, with the icons never surviving long enough to
        // appear.
        //
        // ResizeObserver delivers the first entry right after observe(), so
        // nothing is lost by waiting for it — and until then the initial state
        // (window.innerWidth) stands, which is the right order of magnitude. The
        // content box is also the better answer: the grid lives inside the padding.
        const ro = new ResizeObserver(([entry]) => {
            const w = Math.floor(entry.contentRect.width);
            if (w > 0) setContainerWidth(w);
            const h = Math.floor(entry.contentRect.height);
            if (h > 0) setContainerHeight(h);
            if (w > 0) setScrollGutter(Math.max(0, el.offsetWidth - el.clientWidth));
        });
        ro.observe(el);
        roRef.current = ro;
    }, []);

    // ── in editMode: lock grid width so the window can shrink without reflowing widgets ──
    // The grid width only grows (never shrinks) while editing. The container gets
    // overflow-x: auto so the user can scroll if the window is narrower than the grid.
    const [editWidth, setEditWidth] = useState(0);
    useEffect(() => {
        if (editMode && containerWidth > 0) {
            setEditWidth((prev) => Math.max(prev, containerWidth));
        }
        if (!editMode) {
            setEditWidth(0);
        }
    }, [editMode, containerWidth]);

    // RGL gets the locked width in editMode, actual containerWidth otherwise
    const rglWidth = editMode && editWidth > 0 ? editWidth : containerWidth;

    // ── touch devices: never drag/resize-persist the desktop grid ──────────────
    // On a coarse (touch-primary) pointer, tapping a widget to edit it easily
    // registers as an RGL drag; RGL then vertically compacts the WHOLE tab and
    // onDragStop persists new positions for *every* widget — silently wrecking a
    // layout arranged on desktop. The desktop grid can only be arranged sensibly
    // with a mouse anyway, so we disable drag/resize (and the writeback) whenever
    // the primary pointer is coarse — unless the user switches on the arrange mode
    // in the editor toolbar (#699): then only the grip drags. Config edits and
    // mobile ordering work either way.
    // Widget whose resize handle was grabbed although its height follows the content
    // (autoHeight): RGL pins minH = maxH, so the drag only changes the width. A small
    // hint at the handle says why (AutoHeightLockHint).
    const [heightLockHintId, setHeightLockHintId] = useState<string | null>(null);
    const heightLockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(
        () => () => {
            if (heightLockTimer.current) clearTimeout(heightLockTimer.current);
        },
        [],
    );
    // Locked on touch unless the arrange mode is on; there the grip is the only
    // drag handle and only real drags persist (#699, useGridEditInteraction).
    const gridEdit = useGridEditInteraction(editMode);
    const coarsePointer = gridEdit.coarse;
    const gridEditable = gridEdit.editable;

    // ── columns and render width of the desktop grid ─────────────────────
    // Keep cols ≥ the maximum column used across all tabs so RGL never clamps
    // widget positions. On the fixed grid a window narrower than the design width
    // (frontend) or an admin opened small overflows and the container scrolls
    // horizontally instead of reflowing widgets. The fluid mode (#413) keeps the
    // column count and stretches the columns to the window instead — frontend
    // only: the editor stays the design view on the fixed pitch, so there is room
    // to drag a widget further right and the frontend follows the new extent.
    const minCols = useMemo(() => tabs.reduce((max, tab) => Math.max(max, usedColsOf(tab.widgets ?? [])), 2), [tabs]);
    // Editor preview of the fluid grid (#981): laid out like the frontend, but on the
    // guidelines' target device instead of the editor's own (smaller) area — otherwise
    // the stretch would follow the admin window, not the wall tablet. Display only: the
    // grid units (x/y/w/h) are the same on every pitch, so edits store as before.
    const fluidPreviewOn = editMode && !embedded && (settings.editorFluidPreview ?? false);
    // The scroller's padding (sm:p-4) sits inside the device as well.
    const SCROLLER_PAD = 32;
    const previewWidth = Math.max(200, guidelinesWidth - guidelinesMenuInset - SCROLLER_PAD - scrollGutter);
    const previewHeight = Math.max(
        120,
        guidelinesHeight -
            (readMeasuredInset(guidelinesInsetKey) ?? guidelinesFallbackInset) -
            (tabBarVisible && tabBarResolved.position === 'bottom' ? GUIDELINES_CHROME.tabBar : 0) -
            SCROLLER_PAD,
    );
    // Each tab may fill the window or stay fixed on its own (#1147); the plain editor is always fixed.
    type GridTab = { widgets?: WidgetConfig[]; gridFill?: boolean };
    const modesFor = (tab: GridTab | undefined) =>
        tabGridModes(settings, editMode && !fluidPreviewOn ? false : tab?.gridFill);
    // Centred grid (#1104): frontend only — the editor stays the left-aligned design view
    // with room to drag further right; a tab mirror keeps the box it is given.
    const centerGrid = !editMode && !embedded && (settings.gridCenter ?? false);
    // "Jeder Tab füllt die Breite" (#1095): on the auto design width every tab takes its OWN
    // rightmost edge as 100 % — a narrower tab no longer keeps the gap the widest tab of the
    // section leaves it. Off (default), one extent for all tabs: a widget is equally wide on each.
    const gridColsFor = (tab: GridTab | undefined) => {
        const modes = modesFor(tab);
        return gridColumns({
            mode: modes.fluid ? 'fluid' : 'fixed',
            width: modes.fluid && fluidPreviewOn ? previewWidth : rglWidth,
            snapX,
            gap: MARGIN,
            usedCols: modes.perTab ? usedColsOf(tab?.widgets ?? []) : minCols,
            designWidth: modes.designWidth,
            minScale: settings.fluidMinScale ?? 0.6,
            maxScale: modes.maxScale,
            center: centerGrid,
        });
    };
    const activeGridTab = tabs.find((t) => t.id === activeTabId);
    const gridCols = gridColsFor(activeGridTab);
    const fluidPreview = fluidPreviewOn && gridCols.fluid;
    const effectiveRglWidth = gridCols.rglWidth;
    // Vertical counterpart (#413): only together with the fluid width, frontend only.
    const heightModeFor = (tab: GridTab | undefined) => {
        const mode = modesFor(tab).heightMode;
        return noFillRows && mode === 'fill' ? 'fixed' : mode;
    };
    const heightMode = heightModeFor(activeGridTab);
    const rowsFor = (tab: GridTab, usedRows: number, scaleX: number) =>
        gridRows({
            mode: heightModeFor(tab),
            rowHeight: cellSize,
            gap: MARGIN,
            scaleX,
            height: fluidPreviewOn ? previewHeight : containerHeight,
            usedRows,
            maxScale: modesFor(tab).maxScale,
        });

    // Rescaling when snapX changes is handled in AdminSettings via rescaleAllWidgetsX.

    // ── fill-tab: one widget covers the whole tab area ────────────────────
    // The fill widget is rendered as an absolute overlay above the tab tree. Like
    // the tabs themselves, every visited tab keeps its overlay mounted (hidden
    // when inactive) and its fill widget never joins that tab's grid — otherwise
    // a tab switch moved the widget between overlay and grid, and a keepAlive
    // iframe reloaded on every switch (#65).
    const activeTab = tabs.find((t) => t.id === activeTabId);
    const fillTabOverlays = tabs.flatMap((tab) => {
        if (tab.id !== activeTabId && !mountedTabIds.has(tab.id)) return [];
        const w = tab.widgets?.find((x) => (x.options as Record<string, unknown>)?.fillTab);
        return w ? [{ widget: w, tabId: tab.id, isActive: tab.id === activeTabId }] : [];
    });
    const fillTabIds = new Set(fillTabOverlays.map((o) => o.widget.id));
    // Desktop grid: a widget a condition hides with „Reflow“ stays in its tab's grid, as an
    // item that takes no cell and is not displayed, so the others still close the gap. Moved
    // to the hidden container instead, it was unmounted and mounted anew on every hide and
    // show — an iframe or html widget reloaded and the card stood empty for a moment, any
    // other widget started without its values. The hidden container keeps those whose grid
    // is not rendered: tabs not visited yet, and the active tab while all its grid widgets
    // are hidden (it shows the empty-tab notice instead of a grid).
    const gridHoldsHidden = (tab: { id: string; widgets?: WidgetConfig[] }) =>
        mountedTabIds.has(tab.id) &&
        (tab.id !== activeTabId ||
            (tab.widgets ?? []).some((w) => !reflowHiddenIds.has(rid(w.id)) && !fillTabIds.has(w.id)));
    // `fillTabMargin` (#1119): the overlay keeps the scroller's own padding, so the
    // widget stands as far from the menu and the edges as the tiles of a grid tab;
    // `fillTabMarginPx` sets that edge in px instead.
    const renderFillTabOverlays = (marginClass: string) =>
        fillTabOverlays.map(({ widget, tabId, isActive }) => {
            const o = widget.options as Record<string, unknown> | undefined;
            const px = o?.fillTabMargin && typeof o.fillTabMarginPx === 'number' ? o.fillTabMarginPx : undefined;
            return (
                <div
                    key={widget.id}
                    className={`absolute inset-0 ${o?.fillTabMargin && px === undefined ? marginClass : ''}`}
                    data-aura-fill-tab-overlay=""
                    style={{ zIndex: 10, display: isActive ? undefined : 'none', padding: px }}
                >
                    <TabChainProvider tabId={tabId}>
                        <ViewVisibleContext.Provider value={!inactive && isActive}>
                            <WidgetFrame
                                config={widget}
                                editMode={editMode}
                                onRemove={removeWidget}
                                onConfigChange={handleConfigChange}
                            />
                        </ViewVisibleContext.Provider>
                    </TabChainProvider>
                </div>
            );
        });

    // A widget dragged out of a group / panels lands on the active tab: appended
    // at the bottom, where the grid's compaction places it, and removed from its
    // source through the `remove` the source hands over in the drag bridge. The
    // drop zone is the whole scroller, not the tab's own box — that box is only as
    // tall as the widgets, so with a few of them most of the screen was free space
    // below, and a drop there hit nothing at all. The same step is registered for
    // the grip on a group child, which runs it on a plain click (no drag needed).
    const acceptIntoActiveTab = useCallback<TabDropAccept>(
        (widget, remove) => {
            if (!activeTab) return;
            addWidgetToLayoutTab(activeLayout.id, activeTab.id, {
                ...widget,
                id: `w-${Date.now()}`,
                gridPos: { ...widget.gridPos, y: 9999 },
            });
            remove(widget.id);
        },
        [activeTab, activeLayout.id, addWidgetToLayoutTab],
    );
    useEffect(() => {
        if (!editMode) return;
        setTabDropAccept(acceptIntoActiveTab);
        return () => setTabDropAccept(null);
    }, [editMode, acceptIntoActiveTab]);
    const tabDropHandlers = editMode
        ? {
              onDragOver: (e: React.DragEvent) => {
                  if (getDragBridge()) e.preventDefault();
              },
              onDrop: (e: React.DragEvent) => {
                  const bridge = getDragBridge();
                  if (!bridge) return;
                  e.preventDefault();
                  acceptIntoActiveTab(bridge.widget, bridge.remove);
                  setDragBridge(null);
              },
          }
        : {};

    // ── flow: the phone's single-column stack, or the tablet's N-column flow ──
    // One branch for both (#413). The phone stacks the tab's widgets in one column
    // by `mobileOrder` (or in `mobileCols` columns); between the mobile and tablet breakpoints the same stack
    // is laid out as a CSS grid of `tabletCols` columns by `tabletOrder`, wide
    // widgets spanning several columns in proportion to their desktop width. No
    // RGL in either — a stray drag can never touch the desktop gridPos. Groups
    // and media players see the mobile context in both: a tablet column is a
    // phone-width column, and their stacked form already knows how to size itself.
    const flowMode = forceGrid
        ? null
        : flowModeFor(
              { container: containerWidth, viewport: viewportWidth },
              { mobileBreakpoint, tabletBreakpoint, editMode },
          );
    // A phone turned sideways sits in the tablet band but is far less tall than a
    // tablet — it gets its own column count. Fewer columns than the band was arranged
    // for: pins past the last column are dealt anew (flowBands `reduced`).
    const landscapeActive = flowMode === 'tablet' && landscapeCols > 0 && landscapeLow;
    const flowCols = flowMode === 'tablet' ? (landscapeActive ? landscapeCols : tabletCols) : mobileCols;
    const flowReduced = landscapeActive && landscapeCols < tabletCols;
    // Filling the columns by height (#939) needs the cards' real heights. They are
    // measured on the active tab and frozen while the user works — see useFlowHeights.
    const flowFill = normalizeFlowFill(settings.flowFill);
    const fillByHeight = !!flowMode && flowCols > 1 && flowFill !== 'count';
    const activeTabWidgetIds = (tabs.find((tb) => tb.id === activeTabId)?.widgets ?? []).map((w) => w.id).join(',');
    const flowHeights = useFlowHeights(
        scrollEl,
        activeTabId,
        `${activeTabId}|${containerWidth}|${flowMode}|${flowCols}|${flowFill}|${activeTabWidgetIds}`,
        fillByHeight,
    );
    // Embedded in a mirror: no scrollbar gutters (the mirror computes the grid's
    // width without them) and a slim scrollbar-free scroller — wheel and touch still scroll.
    const scrollerStyle: React.CSSProperties = embedded
        ? { scrollbarGutter: 'auto', scrollbarWidth: 'none' }
        : { scrollbarGutter: 'stable both-edges' };
    // The fullscreen overlays sit NEXT to the layout branch, never inside it (#728).
    // Flow and grid are different trees, so a flip between them remounts all they
    // hold — an overlay inside would start over empty each time. A phone in
    // landscape flips as its bars come and go; the chart in the overlay refetched
    // on every flip and showed "no data" nearly the whole time. Here the overlay
    // is always the Fragment's second child and survives the flip.
    const overlays = (
        <DashboardMobileContext.Provider value={!!flowMode}>
            <ActiveLayoutContext.Provider value={effectiveLayoutId}>
                <ActiveSectionContext.Provider value={section?.id}>
                    {showWidgetFullscreen && (
                        <WidgetFullscreenOverlay target={widgetFullscreen!} onClose={() => setWidgetFullscreen(null)} />
                    )}
                </ActiveSectionContext.Provider>
            </ActiveLayoutContext.Provider>
        </DashboardMobileContext.Provider>
    );
    if (flowMode) {
        // Until a card is measured, its stored row height stands in.
        const flowHeightOf = (w: WidgetConfig) =>
            flowHeights[w.id] ?? w.gridPos.h * cellSize + (w.gridPos.h - 1) * MARGIN;
        return (
            <>
                <DashboardMobileContext.Provider value={true}>
                    {/* Phone/tablet stack: `autoHeightMobile` widgets take their content height (#1053). */}
                    <StackedLayoutContext.Provider value={true}>
                        <ActiveLayoutContext.Provider value={effectiveLayoutId}>
                            <ActiveSectionContext.Provider value={section?.id}>
                                <div className="flex-1 min-h-0 relative">
                                    {renderFillTabOverlays('p-2')}
                                    <div
                                        ref={containerRefCallback}
                                        className="aura-scroll aura-scroll-touch absolute inset-0 overflow-auto p-2"
                                        style={scrollerStyle}
                                    >
                                        {/* Reflow-hidden widgets from all tabs stay mounted so conditions keep
                                        evaluating, but are not rendered: off-screen they kept on laying out
                                        and animating, whatever tab is shown. */}
                                        <div style={{ display: 'none' }}>
                                            {tabs.flatMap((tab) =>
                                                (tab.widgets ?? [])
                                                    .filter((w) => reflowHiddenIds.has(rid(w.id)))
                                                    .map((w) => (
                                                        <WidgetFrame
                                                            key={w.id}
                                                            config={w}
                                                            editMode={false}
                                                            onRemove={removeWidget}
                                                            onConfigChange={handleConfigChange}
                                                        />
                                                    )),
                                            )}
                                        </div>
                                        {/* Mount-on-visit: tabs are rendered the first time the user activates
              them, and stay mounted afterwards (so iframe widgets keep state).
              Unvisited tabs are skipped entirely so their widgets don't pull in
              lazy chunks (echarts, recharts) on initial load. */}
                                        {tabs
                                            .filter((tab) => mountedTabIds.has(tab.id))
                                            .map((tab) => {
                                                const isActive = tab.id === activeTabId;
                                                const tabWidgets = (tab.widgets ?? []).filter(
                                                    (w) =>
                                                        (!w.accessProtected || w.accessLocked) &&
                                                        !reflowHiddenIds.has(rid(w.id)) &&
                                                        !fillTabIds.has(w.id),
                                                );
                                                const bands = flowBands(
                                                    tabWidgets,
                                                    flowMode,
                                                    flowCols,
                                                    fillByHeight
                                                        ? {
                                                              fill: flowFill,
                                                              heightOf: flowHeightOf,
                                                              gap: MARGIN,
                                                              reduced: flowReduced,
                                                          }
                                                        : { reduced: flowReduced },
                                                );
                                                // One box per widget — the same height rules whether it sits in the phone
                                                // stack, a tablet column or a full-width band; `span` only feeds the test hook.
                                                const renderBox = (w: WidgetConfig, span: number) => {
                                                    // A mirror renders its SOURCE inside, so the auto-height
                                                    // decision must follow the source's type/layout — otherwise a
                                                    // mirror of a group gets a fixed gridPos.h box on mobile and
                                                    // its stacked children only scroll instead of showing in full
                                                    // (issue #513). Same source resolution as the desktop branch.
                                                    const mirrorSrc = widgetById.get(mirrorTargetWidgetId(w) ?? '');
                                                    const ew = mirrorSrc ?? w;
                                                    // Group, media player, stacking weather layouts and content
                                                    // auto-height size to their content (utils/autoHeight).
                                                    // A mirror's own autoHeight may differ from the source's (#1041).
                                                    const autoHeight =
                                                        frameCollapsedNow(w, ew) ||
                                                        stacksToContent(
                                                            mirrorSrc ? mirrorAutoHeightView(w, mirrorSrc) : w,
                                                        );
                                                    // The section title draws no card and clips nothing, so with a
                                                    // small row count its text sticks out of the box above and below
                                                    // (centered). On the desktop grid that overflow is simply
                                                    // visible; the mobile stack lives in a scroller, so the topmost
                                                    // widget loses everything above the scroll box — the title looked
                                                    // cut off by the tab bar. Grow the box to the text instead
                                                    // of shrinking a deliberately tall header: minHeight, not height.
                                                    //
                                                    // Not `height + min-height: fit-content` any more: the header's
                                                    // row is h-full, and as a GRID item the percentage resolves
                                                    // against the specified 20 px while the intrinsic size is being
                                                    // computed — so "fit-content" was 20 px and the text stuck out
                                                    // again (the flex stack treated the percentage as auto). The box
                                                    // is therefore its own single-cell grid with only a min-height:
                                                    // its height is the taller of grid rows and content, the frame
                                                    // is stretched to it, and inside a stretched grid item h-full is
                                                    // definite again, so a deliberately tall header stays centred.
                                                    const growToContent = ew.type === 'header';
                                                    const boxHeight =
                                                        w.gridPos.h * cellSize + (w.gridPos.h - 1) * MARGIN;
                                                    // An embedded page fills the frame's width and keeps its own
                                                    // proportions, so a frame drawn wide on the desktop grid but
                                                    // stacked into the narrow mobile column showed the content
                                                    // small and centred in a tall empty box (issue #645). Hand the
                                                    // box the desktop aspect ratio instead of the raw row count:
                                                    // maxHeight keeps it from ever growing past the stored height,
                                                    // minHeight catches the wide-and-flat case.
                                                    // Responsive pages (Grafana) reflow instead of scaling and
                                                    // got squashed to a strip by that ratio (#772) — the widget
                                                    // picks rows or a fixed px height instead.
                                                    const embedHeight = EMBED_TYPES.has(ew.type)
                                                        ? resolveEmbedMobileHeight(ew.options)
                                                        : undefined;
                                                    const keepsAspect = embedHeight?.mode === 'aspect';
                                                    const desktopWidth = Math.max(
                                                        1,
                                                        w.gridPos.w * snapX + (w.gridPos.w - 1) * MARGIN,
                                                    );
                                                    const boxStyle = autoHeight
                                                        ? undefined
                                                        : growToContent
                                                          ? {
                                                                display: 'grid',
                                                                minHeight: boxHeight,
                                                            }
                                                          : keepsAspect
                                                            ? {
                                                                  aspectRatio: `${desktopWidth} / ${boxHeight}`,
                                                                  maxHeight: boxHeight,
                                                                  minHeight: Math.min(boxHeight, EMBED_MOBILE_MIN_H),
                                                              }
                                                            : embedHeight?.mode === 'px'
                                                              ? { height: embedHeight.px }
                                                              : {
                                                                    // 'panels' is a fixed-viewport carousel: its
                                                                    // slide track is absolutely positioned, so with
                                                                    // auto height the flex-1 viewport collapses to 0
                                                                    // (only title + dots show). It needs a definite
                                                                    // height like a normal widget — unlike group/
                                                                    // mediaplayer which size to their stacked content.
                                                                    height: boxHeight,
                                                                };
                                                    return (
                                                        <div
                                                            key={w.id}
                                                            data-aura-widget={w.id}
                                                            data-aura-widget-type={w.type}
                                                            data-aura-widget-rows={w.gridPos.h}
                                                            data-aura-flow-span={span}
                                                            data-aura-grow={
                                                                growToContent && !autoHeight ? '' : undefined
                                                            }
                                                            style={boxStyle}
                                                        >
                                                            <WidgetFrame
                                                                config={w}
                                                                editMode={editMode}
                                                                onRemove={removeWidget}
                                                                onConfigChange={handleConfigChange}
                                                            />
                                                        </div>
                                                    );
                                                };
                                                return (
                                                    <div
                                                        key={tab.id}
                                                        data-tab={tab.slug}
                                                        data-aura-tab-id={tab.id}
                                                        className={`aura-tab aura-tab-${tab.slug}`}
                                                        style={{ display: isActive ? undefined : 'none' }}
                                                    >
                                                        <TabChainProvider tabId={tab.id}>
                                                            <ViewVisibleContext.Provider value={!inactive && isActive}>
                                                                {isActive && tabWidgets.length === 0 ? (
                                                                    <div
                                                                        className="flex flex-col items-center justify-center flex-1 h-64 space-y-2"
                                                                        style={{ color: 'var(--text-secondary)' }}
                                                                    >
                                                                        <EmptyTabNotice readonly={readonly} />
                                                                    </div>
                                                                ) : (
                                                                    <div
                                                                        data-aura-flow-cols={flowCols}
                                                                        className="flex flex-col"
                                                                        style={{ gap: MARGIN }}
                                                                    >
                                                                        {bands.map((band, bi) =>
                                                                            band.kind === 'full' ? (
                                                                                renderBox(band.widget, flowCols)
                                                                            ) : (
                                                                                <div
                                                                                    key={`band-${bi}`}
                                                                                    data-aura-flow-band={bi}
                                                                                    data-aura-flow-band-cols={
                                                                                        band.columns.length
                                                                                    }
                                                                                    data-aura-flow-band-slots={
                                                                                        band.slots
                                                                                    }
                                                                                    style={{
                                                                                        display: 'grid',
                                                                                        // A block may have its own column count and shares (#851).
                                                                                        // A compact block (#939) keeps the column width of the
                                                                                        // full count and is centred.
                                                                                        gridTemplateColumns: band.slots
                                                                                            ? `repeat(${band.columns.length}, calc((100% - ${(band.slots - 1) * MARGIN}px) / ${band.slots}))`
                                                                                            : flowGridTemplate(
                                                                                                  band.columns.length,
                                                                                                  band.widths,
                                                                                              ),
                                                                                        justifyContent: band.slots
                                                                                            ? 'center'
                                                                                            : undefined,
                                                                                        gap: MARGIN,
                                                                                        alignItems: 'start',
                                                                                    }}
                                                                                >
                                                                                    {band.columns.map((col, ci) => (
                                                                                        <div
                                                                                            key={ci}
                                                                                            data-aura-flow-col={ci}
                                                                                            className="flex flex-col min-w-0"
                                                                                            style={{ gap: MARGIN }}
                                                                                        >
                                                                                            {col.map((w) =>
                                                                                                renderBox(w, 1),
                                                                                            )}
                                                                                        </div>
                                                                                    ))}
                                                                                </div>
                                                                            ),
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </ViewVisibleContext.Provider>
                                                        </TabChainProvider>
                                                    </div>
                                                );
                                            })}
                                    </div>
                                    {!embedded && coarsePointer && !hideGridScrollbar && (
                                        <TouchScrollbar
                                            target={scrollEl}
                                            revision={`${activeTabId}|${containerWidth}`}
                                        />
                                    )}
                                    {resolutionOverlay}
                                </div>
                            </ActiveSectionContext.Provider>
                        </ActiveLayoutContext.Provider>
                    </StackedLayoutContext.Provider>
                </DashboardMobileContext.Provider>
                {overlays}
            </>
        );
    }

    return (
        <>
            <ActiveLayoutContext.Provider value={effectiveLayoutId}>
                <ActiveSectionContext.Provider value={section?.id}>
                    <div className="flex-1 min-h-0 relative">
                        {renderFillTabOverlays(embedded ? 'p-2' : 'p-2 sm:p-4')}
                        <div
                            ref={containerRefCallback}
                            className={`aura-scroll aura-scroll-touch absolute inset-0 overflow-auto ${embedded ? 'p-2' : 'p-2 sm:p-4'}`}
                            data-aura-grid-mode={gridCols.fluid ? 'fluid' : 'fixed'}
                            data-aura-grid-height-mode={heightMode}
                            data-aura-fluid-preview={fluidPreview ? '' : undefined}
                            style={{
                                ...scrollerStyle,
                                ...(effectiveRglWidth > containerWidth ? { overflowX: 'auto' } : {}),
                            }}
                            {...tabDropHandlers}
                        >
                            {showGuidelines && (
                                <GuidelinesOverlay
                                    width={guidelinesWidth}
                                    showWidth={!gridCols.fluid}
                                    showHeight={heightMode === 'fixed'}
                                    height={guidelinesHeight}
                                    menuInset={guidelinesMenuInset}
                                    editMode={editMode}
                                    insetKey={guidelinesInsetKey}
                                    fallbackInset={guidelinesFallbackInset}
                                />
                            )}
                            {resolutionOverlay}
                            {rglWidth > 0 && (
                                <GridScaleContext.Provider value={gridCols.scale}>
                                    {/* Reflow-hidden widgets: see comment above for mobile branch. Here only
                                        those whose tab grid is not rendered — on a rendered grid they stay in
                                        it (see gridHoldsHidden). */}
                                    <div style={{ display: 'none' }}>
                                        {tabs.flatMap((tab) =>
                                            (tab.widgets ?? [])
                                                .filter(
                                                    (w) =>
                                                        reflowHiddenIds.has(rid(w.id)) &&
                                                        (fillTabIds.has(w.id) || !gridHoldsHidden(tab)),
                                                )
                                                .map((w) => (
                                                    <WidgetFrame
                                                        key={w.id}
                                                        config={w}
                                                        editMode={false}
                                                        onRemove={removeWidget}
                                                        onConfigChange={handleConfigChange}
                                                    />
                                                )),
                                        )}
                                    </div>

                                    {/* Mount-on-visit: see comment above for mobile branch. */}
                                    {tabs
                                        .filter((tab) => mountedTabIds.has(tab.id))
                                        .map((tab) => {
                                            const isActive = tab.id === activeTabId;
                                            // Columns, width and stretch of THIS tab's grid — the section's unless
                                            // every tab fills the width on its own (#1095).
                                            const tabGrid = gridColsFor(tab);
                                            // A widget this viewer may not see (#1091) is only its stub: never drawn,
                                            // unless the admin chose to show it with a padlock (accessLocked).
                                            const tabWidgets = (tab.widgets ?? []).filter(
                                                (w) => !w.accessProtected || w.accessLocked,
                                            );
                                            // Exclude the fillTab widget from the grid — it is rendered as an absolute overlay above
                                            const tabGridWidgets = tabWidgets.filter(
                                                (w) => !reflowHiddenIds.has(rid(w.id)) && !fillTabIds.has(w.id),
                                            );
                                            // The grid's items in the tab's own order: the shown widgets plus the
                                            // reflow-hidden ones (gridHoldsHidden). A stable order keeps every DOM
                                            // node in place — reordering moves nodes, and a moved iframe reloads.
                                            const tabItemWidgets = tabWidgets.filter((w) => !fillTabIds.has(w.id));
                                            // `rowPx` is the row height the grid really draws. Heights derived from
                                            // px (auto-height, group hug, folded header) are counted on it, so a
                                            // fluid grid that stretches its rows does not stretch the slack under
                                            // the content along (#759). Stored heights stay design rows.
                                            const layoutAt = (rowPx: number) =>
                                                tabGridWidgets.map((w) => {
                                                    // A mirror renders its SOURCE inside; for height it must hug/derive
                                                    // exactly like the source group would, so resolve the source and use
                                                    // it (`gw`) for all group-hug math while keeping the mirror's own
                                                    // identity/position (i/x/y/w) below.
                                                    const mirrorTarget = widgetById.get(mirrorTargetWidgetId(w) ?? '');
                                                    const gw = mirrorTarget ?? w;
                                                    const isGroup = isGroupType(gw.type);
                                                    // A device card's children measure and hide under a per-card
                                                    // runtime id (#743) — the card renders them under its own id.
                                                    // Inside a tab mirror every scope sits below the mirror's own.
                                                    const childScope = gw.type === 'devicecard' ? rid(gw.id) : scope;
                                                    const autoShrink = isGroup && groupAutoShrink(gw.options);
                                                    const frameless = isGroup && isFramelessGroup(gw.options);
                                                    const defId = isGroup
                                                        ? (gw.options?.defId as string | undefined)
                                                        : undefined;
                                                    // Auto-height children run on their measured rows (#741), counted on
                                                    // the pitch the group draws them at: an autoShrink group keeps the
                                                    // design pitch inside, a filled one stretches with the tab rows.
                                                    const storedChildren = defId ? (groupDefs[defId] ?? []) : [];
                                                    const childHeights = heightsForScope(
                                                        storedChildren,
                                                        autoHeights,
                                                        childScope,
                                                    );
                                                    const childrenAt = (px: number) =>
                                                        withContentHeights(
                                                            storedChildren,
                                                            childHeights,
                                                            widgetPadding,
                                                            px,
                                                            MARGIN,
                                                            frameless,
                                                        );
                                                    const groupChildren = childrenAt(autoShrink ? cellSize : rowPx);

                                                    // A non-autoShrink group hugs its children (equal GROUP_GAP spacing on
                                                    // all sides, no trailing row) in both views — see groupRows / GroupWidget.
                                                    // The hug is a FLOOR, not a fixed height: a gridPos.h stored above it is
                                                    // the user's stretch — the group was dragged taller in the editor so its
                                                    // children get more room — and is honoured in both views; the fill in
                                                    // GroupWidget spreads the extra rows evenly over the children (#680).
                                                    const groupCollapsedNow = isGroup && collapsedItemNow(w, gw);
                                                    // An empty group has nothing to hug: without this it would clamp to
                                                    // minH (= 1 row) in the editor, so a fresh group came out as a flat
                                                    // strip and its stored height had no effect at all.
                                                    const hugGroup =
                                                        isGroup &&
                                                        !autoShrink &&
                                                        !groupCollapsedNow &&
                                                        groupChildren.length > 0;
                                                    // Outer rows the group needs for these children. Packed positions, not
                                                    // the stored ones: the inner grid runs with compactType 'vertical' in
                                                    // the editor and verticalCompact in the frontend, so a stored gap (or a
                                                    // short neighbour in the next column) is never drawn — measuring it
                                                    // anyway made the box a row or two too tall (#680).
                                                    const groupHug = (list: WidgetConfig[], px = rowPx): number => {
                                                        const packed = verticalCompact(list);
                                                        const maxBottom = packed.length
                                                            ? Math.max(...packed.map((c) => c.gridPos.y + c.gridPos.h))
                                                            : 0;
                                                        if (maxBottom <= 0) return 0;
                                                        const showTitle = gw.options?.showTitle !== false;
                                                        const showIcon = gw.options?.showIcon !== false;
                                                        // Mirrors GroupWidget's hasHeaderContent, which counts a collapsible
                                                        // group's chevron bar too (frontend always, editor only when it folds
                                                        // there as well) — without it the box came out one header short.
                                                        const hasHeader =
                                                            (showTitle && !!gw.title) ||
                                                            showIcon ||
                                                            !!gw.options?.groupSwitch ||
                                                            collapsibleWidget(gw.type, gw.options, { editMode }) ||
                                                            hasExpandedHeaderItems(gw.options);
                                                        return groupRows(
                                                            maxBottom,
                                                            hasHeader,
                                                            showTitle && !!gw.title,
                                                            px,
                                                            MARGIN,
                                                            groupHeaderHeights[gw.id],
                                                            frameless,
                                                        );
                                                    };
                                                    // The floor counts EVERY child (the editor keeps hidden ones mounted), and
                                                    // the stretch is measured against that full set — so hiding a child in the
                                                    // frontend still shrinks the box by exactly that child, stretch kept.
                                                    const hugAll = hugGroup ? groupHug(groupChildren) : 0;
                                                    // The stored h is in design rows, so the stretch is too: measured
                                                    // against the hug on the stretched rows, the group's own stored hug
                                                    // would pass for a stretch and keep the box at its design height.
                                                    const designHug =
                                                        !hugGroup || rowPx === cellSize
                                                            ? hugAll
                                                            : groupHug(childrenAt(cellSize), cellSize);
                                                    const stretchRows = hugGroup
                                                        ? Math.max(0, (gw.gridPos.h ?? 0) - designHug)
                                                        : 0;

                                                    let minH = 1;
                                                    // Editor: the hug is the floor — RGL will not let the group be dragged
                                                    // below it, while a stretch above it stays resizable and gets persisted.
                                                    if (editMode && hugGroup) minH = hugAll;
                                                    // Hugged groups sit on floor + stretch; everything else keeps the stored h.
                                                    let h =
                                                        editMode && hugGroup
                                                            ? hugAll + stretchRows
                                                            : Math.max(w.gridPos.h ?? 2, minH);

                                                    // Auto-shrink: collapse the group's outer height to its remaining
                                                    // condition-visible children. The two views fit a different layout:
                                                    //  • Frontend — hidden children are removed and the rest compacted
                                                    //    upward, so the box fits the *compacted* visible layout exactly.
                                                    //  • Editor — every child stays mounted at its stored position (so
                                                    //    hidden ones remain editable). Fitting the visible children at
                                                    //    their *original* positions never cuts a visible widget; only
                                                    //    hidden children trailing below the last visible one fall past
                                                    //    the fold, reachable via the group's inner scrollbar.
                                                    if (autoShrink && groupChildren.length > 0) {
                                                        const visible = groupChildren.filter(
                                                            (c) => !conditionReflowIds.has(runtimeId(c.id, childScope)),
                                                        );
                                                        if (
                                                            visible.length > 0 &&
                                                            visible.length < groupChildren.length
                                                        ) {
                                                            const fitLayout = editMode
                                                                ? visible
                                                                : verticalCompact(visible);
                                                            const maxBottom = Math.max(
                                                                ...fitLayout.map((c) => c.gridPos.y + c.gridPos.h),
                                                            );
                                                            const innerH =
                                                                maxBottom > 0
                                                                    ? maxBottom * (cellSize + MARGIN) - MARGIN
                                                                    : 0;
                                                            const showTitle = gw.options?.showTitle !== false;
                                                            const titleBarH = editMode
                                                                ? gw.title
                                                                    ? 37
                                                                    : 36
                                                                : (showTitle && gw.title) || gw.options?.groupSwitch
                                                                  ? 37
                                                                  : 0;
                                                            const shrunk = Math.max(
                                                                1,
                                                                Math.ceil(
                                                                    (titleBarH + innerH + 10 + MARGIN) /
                                                                        (rowPx + MARGIN),
                                                                ),
                                                            );
                                                            h = Math.min(h, shrunk);
                                                            minH = Math.min(minH, h); // never let RGL clamp back up
                                                        }
                                                    }
                                                    // Frontend: hug a group to its compacted VISIBLE content, so the box wraps
                                                    // its children with an equal margin on all sides — condition-hidden
                                                    // children shrink it, the user's stretch (see above) stays on top.
                                                    if (!editMode && hugGroup) {
                                                        const visible = groupChildren.filter(
                                                            (c) => !conditionReflowIds.has(runtimeId(c.id, childScope)),
                                                        );
                                                        const hugVisible =
                                                            visible.length === groupChildren.length
                                                                ? hugAll
                                                                : groupHug(visible);
                                                        if (hugVisible > 0) {
                                                            h = hugVisible + stretchRows;
                                                            minH = Math.min(minH, h);
                                                        }
                                                    }
                                                    // Collapsed group: fold the outer box down to just the header.
                                                    // Mirrors GroupWidget, which hides the body in the same state. A
                                                    // user toggle lives in groupCollapsed; absent it, the config default
                                                    // applies. Frontend, and the editor when the group opts in.
                                                    if (groupCollapsedNow) {
                                                        const headerPx = groupHeaderHeights[gw.id] ?? 37;
                                                        const headerRows = Math.ceil(
                                                            (headerPx + 10 + MARGIN) / (rowPx + MARGIN),
                                                        );
                                                        h = Math.max(1, headerRows);
                                                        minH = Math.min(minH, h);
                                                    }
                                                    // Content auto-height (utils/autoHeight AUTO_HEIGHT_TYPES): size the item to
                                                    // the widget's measured content instead of the stored height. The widget
                                                    // reports its content px; add the frame chrome (padding top+bottom + border).
                                                    if (usesContentAutoHeight(w)) {
                                                        const px = autoHeights[rid(w.id)];
                                                        if (px && px > 0) {
                                                            const total =
                                                                px + cardPadding(w.options, widgetPadding).y * 2 + 2;
                                                            const rows = Math.max(
                                                                1,
                                                                Math.ceil((total + MARGIN) / (rowPx + MARGIN)),
                                                            );
                                                            h = rows;
                                                            minH = Math.min(minH, h);
                                                        }
                                                    }
                                                    // Collapsed widget of any other type (issue #676): fold the box
                                                    // down to the header row the frame draws. Last, so it wins over
                                                    // every content-derived height above.
                                                    if (frameCollapsedNow(w, gw)) {
                                                        h = collapsedRows(
                                                            collapsedHeaderHeights[rid(w.id)] ??
                                                                COLLAPSED_HEADER_FALLBACK_PX,
                                                            collapsedPadY(),
                                                            rowPx,
                                                            MARGIN,
                                                        );
                                                        minH = Math.min(minH, h);
                                                    }
                                                    // A derived height that is never persisted — content auto-height, folded
                                                    // card, a mirror of a group — is locked in the editor: RGL keeps a
                                                    // hand-resized row count in its own state until some OTHER layout change
                                                    // re-syncs it from props, so the card could be dragged taller than the
                                                    // frontend renders it, nothing was saved (no "Speichern"), and it
                                                    // snapped back on the next unrelated resize (#680). Pinning minH = maxH
                                                    // = h leaves the width resizable via the same corner handle. A group
                                                    // with children only gets the floor (minH = hug, set above): dragging
                                                    // it taller is a real stretch that buildTabUpdated persists.
                                                    const lockedH =
                                                        usesContentAutoHeight(w) ||
                                                        collapsedItemNow(w, gw) ||
                                                        (!!mirrorTarget && hasGroupChildren(gw));
                                                    return {
                                                        i: w.id,
                                                        x: Math.min(w.gridPos.x ?? 0, tabGrid.cols - 1),
                                                        y: w.gridPos.y ?? 9999,
                                                        w: Math.min(w.gridPos.w ?? 2, tabGrid.cols),
                                                        h,
                                                        minH,
                                                        ...(editMode && lockedH ? { minH: h, maxH: h } : {}),
                                                        // A folded widget in the editor keeps its stored height for the
                                                        // day it opens again — dragging its edge would only persist a
                                                        // transient row count, so the handle is taken away while folded.
                                                        ...(editMode && collapsedItemNow(w, gw)
                                                            ? { isResizable: false }
                                                            : {}),
                                                        // "Größe wie Quelle": the size is the source's — resize that one.
                                                        ...(editMode && mirrorFollowsSourceSize(w)
                                                            ? { isResizable: false }
                                                            : {}),
                                                    };
                                                });
                                            const designLayout = layoutAt(cellSize);
                                            // Row height of THIS tab: 'fill' stretches each tab to the screen by
                                            // its own content, counted at the design pitch — the derived heights
                                            // depend on the row height, so counting them on the stretched rows
                                            // would feed back into the fill. Once the stretch is known they are
                                            // derived again on the real rows (#759): content-sized cards no longer
                                            // carry the stretched slack, and the tab may end a little above the
                                            // bottom edge instead.
                                            const tabRows = rowsFor(
                                                tab,
                                                heightModeFor(tab) === 'fill' ? compactedRows(designLayout) : 0,
                                                tabGrid.scale,
                                            );
                                            const stretchedRowPx =
                                                tabRows.rowHeight !== cellSize ? tabRows.rowHeight : null;
                                            const tabLayout = stretchedRowPx ? layoutAt(stretchedRowPx) : designLayout;
                                            // A reflow-hidden item sits at 0/0 with no width and height: the grid's
                                            // collision test is strict on every edge, so it never touches another item,
                                            // moves none while packing, and adds nothing to the grid's height.
                                            const itemLayout =
                                                tabItemWidgets.length > tabGridWidgets.length
                                                    ? [
                                                          ...tabLayout,
                                                          ...tabItemWidgets
                                                              .filter((w) => reflowHiddenIds.has(rid(w.id)))
                                                              .map((w) => ({ i: w.id, x: 0, y: 0, w: 0, h: 0 })),
                                                      ]
                                                    : tabLayout;
                                            // Rendered heights of this pass — see the group rule in buildTabUpdated.
                                            const shownH = new Map(tabLayout.map((l): [string, number] => [l.i, l.h]));
                                            const buildTabUpdated = (
                                                newLayout: readonly {
                                                    i: string;
                                                    x: number;
                                                    y: number;
                                                    w: number;
                                                    h: number;
                                                }[],
                                            ) =>
                                                tabWidgets.map((w) => {
                                                    if (reflowHiddenIds.has(rid(w.id))) return w;
                                                    const pos = newLayout.find((l) => l.i === w.id);
                                                    if (!pos) return w;
                                                    // Content auto-height widgets size to their content and a mirror follows
                                                    // its source group — neither's rendered height is stored, so keep the
                                                    // canonical gridPos.h and never let a transient value get persisted on an
                                                    // unrelated drag/resize. An empty group derives nothing, so its height
                                                    // stays user-settable.
                                                    const mirrorSrc = widgetById.get(mirrorTargetWidgetId(w) ?? '');
                                                    // A widget folded in the editor (issue #676) renders at its header
                                                    // height; the stored one is what it opens back to.
                                                    const derivedH =
                                                        hasGroupChildren(mirrorSrc) ||
                                                        usesContentAutoHeight(w) ||
                                                        collapsedItemNow(w, mirrorSrc ?? w);
                                                    let h = derivedH ? w.gridPos.h : pos.h;
                                                    // A hugged group renders at max(stored h, hug). RGL hands that RENDERED
                                                    // h back for every widget of the tab on any drop (and once on mount via
                                                    // onLayoutChange), so writing it would turn an unrelated move into a
                                                    // change of the group. Only a height the user actually dragged — one
                                                    // that differs from what the group was rendered with — is persisted: the
                                                    // stretch above the hug, or the way back down to it (#680).
                                                    if (!derivedH && hasGroupChildren(w) && pos.h === shownH.get(w.id))
                                                        h = w.gridPos.h;
                                                    // Same place as before → same object. A drop re-emits every
                                                    // widget of the tab; keeping the untouched ones reference-stable
                                                    // lets the memoised WidgetFrame skip them.
                                                    const g = w.gridPos;
                                                    if (g.x === pos.x && g.y === pos.y && g.w === pos.w && g.h === h)
                                                        return w;
                                                    return { ...w, gridPos: { x: pos.x, y: pos.y, w: pos.w, h } };
                                                });
                                            // Did the user actually move/resize the grabbed card? RGL hands back the
                                            // RENDERED layout, and a derived height (folded card, hugging group,
                                            // auto-height widget) makes that differ from the stored one — everything
                                            // below such a widget sits higher than its gridPos.y. In the editor the
                                            // folded header is the card's own drag handle, so the click that expands it
                                            // also ends a zero-distance drag, and every widget below was written back
                                            // at its compacted y: „Speichern“ lit up although nothing had moved (#676
                                            // follow-up). RGL's own before/after item is the honest test.
                                            const itemMoved = (
                                                a: { x: number; y: number; w: number; h: number } | null | undefined,
                                                b: { x: number; y: number; w: number; h: number } | null | undefined,
                                            ) => !a || !b || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h;

                                            if (isActive && tabGridWidgets.length === 0) {
                                                return (
                                                    <div
                                                        key={tab.id}
                                                        data-tab={tab.slug}
                                                        className={`aura-tab aura-tab-${tab.slug} flex flex-col items-center justify-center flex-1 h-64 space-y-2`}
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        <EmptyTabNotice readonly={readonly} />
                                                    </div>
                                                );
                                            }

                                            // "Größe" in the edit dialog (#1086): sizes in cells, the corner
                                            // handle's way — covered neighbours move down, all persisted.
                                            const gridResize: GridResizeApi = {
                                                cols: tabGrid.cols,
                                                item: (id) => itemLayout.find((l) => l.i === id),
                                                resize: (id, nw, nh) => {
                                                    if (readonly) return;
                                                    const next = resizeInGrid(tabWidgets, id, nw, nh, tabGrid.cols);
                                                    const changed = next.filter((nwd, idx) => nwd !== tabWidgets[idx]);
                                                    if (!changed.length) return;
                                                    if (frontendView)
                                                        for (const cw of changed)
                                                            updateWidgetById(cw.id, cw, effectiveLayoutId);
                                                    else updateLayouts(next);
                                                },
                                            };
                                            return (
                                                <div
                                                    key={tab.id}
                                                    data-tab={tab.slug}
                                                    data-aura-tab-id={tab.id}
                                                    className={`aura-tab aura-tab-${tab.slug}`}
                                                    style={{
                                                        display: isActive ? undefined : 'none',
                                                        // Grid narrower than the window → equal margins (#1104);
                                                        // wider → auto margins resolve to 0 and it scrolls.
                                                        ...(centerGrid && tabGrid.rglWidth < containerWidth
                                                            ? { width: tabGrid.rglWidth, marginInline: 'auto' }
                                                            : {}),
                                                    }}
                                                >
                                                    <GridScaleContext.Provider value={tabGrid.scale}>
                                                        <TabChainProvider tabId={tab.id}>
                                                            <ViewVisibleContext.Provider value={!inactive && isActive}>
                                                                <GridRowHeightContext.Provider value={stretchedRowPx}>
                                                                    <GridResizeContext.Provider value={gridResize}>
                                                                        <ReactGridLayout
                                                                            className="layout"
                                                                            layout={itemLayout}
                                                                            cols={tabGrid.cols}
                                                                            rowHeight={tabRows.rowHeight}
                                                                            width={tabGrid.rglWidth}
                                                                            isDraggable={isActive && gridEditable}
                                                                            isResizable={isActive && gridEditable}
                                                                            draggableCancel=".nodrag"
                                                                            draggableHandle={gridEdit.draggableHandle}
                                                                            onDragStart={(_nl, _o, _n, _p, e, node) =>
                                                                                gridEdit.onInteractStart(e, node)
                                                                            }
                                                                            onDrag={(_nl, _o, _n, _p, e, node) =>
                                                                                gridEdit.onInteract(e, node)
                                                                            }
                                                                            onLayoutChange={(nl) => {
                                                                                if (isActive)
                                                                                    onLayoutChange?.(
                                                                                        buildTabUpdated(nl),
                                                                                    );
                                                                            }}
                                                                            onDragStop={(
                                                                                nl,
                                                                                oldItem,
                                                                                newItem,
                                                                                _p,
                                                                                e,
                                                                            ) => {
                                                                                if (
                                                                                    !isActive ||
                                                                                    readonly ||
                                                                                    !gridEdit.mayPersist(e)
                                                                                )
                                                                                    return;
                                                                                if (!itemMoved(oldItem, newItem))
                                                                                    return;
                                                                                // Skip if nothing moved (a click without drag fires onDragStop
                                                                                // too). buildTabUpdated hands back the very same object for an
                                                                                // untouched widget, so identity is the exact test — comparing
                                                                                // RGL's h against the stored one would flag every derived-height
                                                                                // item (group, auto-height card) on every click.
                                                                                const updated = buildTabUpdated(nl);
                                                                                if (
                                                                                    updated.some(
                                                                                        (uw, idx) =>
                                                                                            uw !== tabWidgets[idx],
                                                                                    )
                                                                                )
                                                                                    updateLayouts(updated);
                                                                            }}
                                                                            onResizeStart={(
                                                                                _nl,
                                                                                oldItem,
                                                                                _n,
                                                                                _p,
                                                                                e,
                                                                                node,
                                                                            ) => {
                                                                                gridEdit.onInteractStart(e, node);
                                                                                if (!oldItem) return;
                                                                                const rw = tabGridWidgets.find(
                                                                                    (x) => x.id === oldItem.i,
                                                                                );
                                                                                if (!usesContentAutoHeight(rw)) return;
                                                                                if (heightLockTimer.current)
                                                                                    clearTimeout(
                                                                                        heightLockTimer.current,
                                                                                    );
                                                                                setHeightLockHintId(oldItem.i);
                                                                            }}
                                                                            onResize={(
                                                                                _nl,
                                                                                _o,
                                                                                newItem,
                                                                                _p,
                                                                                e,
                                                                                node,
                                                                            ) => {
                                                                                gridEdit.onInteract(e, node);
                                                                                showResizeSize(node, newItem);
                                                                            }}
                                                                            onResizeStop={(
                                                                                nl,
                                                                                oldItem,
                                                                                newItem,
                                                                                _p,
                                                                                e,
                                                                                node,
                                                                            ) => {
                                                                                clearResizeSize(node);
                                                                                if (
                                                                                    oldItem &&
                                                                                    heightLockHintId === oldItem.i
                                                                                ) {
                                                                                    if (heightLockTimer.current)
                                                                                        clearTimeout(
                                                                                            heightLockTimer.current,
                                                                                        );
                                                                                    heightLockTimer.current =
                                                                                        setTimeout(
                                                                                            () =>
                                                                                                setHeightLockHintId(
                                                                                                    null,
                                                                                                ),
                                                                                            2500,
                                                                                        );
                                                                                }
                                                                                if (
                                                                                    !isActive ||
                                                                                    readonly ||
                                                                                    !gridEdit.mayPersist(e)
                                                                                )
                                                                                    return;
                                                                                if (!itemMoved(oldItem, newItem))
                                                                                    return;
                                                                                const updated = buildTabUpdated(nl);
                                                                                if (
                                                                                    updated.some(
                                                                                        (uw, idx) =>
                                                                                            uw !== tabWidgets[idx],
                                                                                    )
                                                                                )
                                                                                    updateLayouts(updated);
                                                                            }}
                                                                            margin={[MARGIN, MARGIN]}
                                                                            containerPadding={[0, 0]}
                                                                        >
                                                                            {tabItemWidgets.map((w) =>
                                                                                reflowHiddenIds.has(rid(w.id)) ? (
                                                                                    // Same element as when shown, only not displayed: the
                                                                                    // widget keeps its DOM node (gridHoldsHidden).
                                                                                    <div
                                                                                        key={w.id}
                                                                                        data-aura-reflow-hidden={w.id}
                                                                                        style={{ display: 'none' }}
                                                                                    >
                                                                                        <WidgetFrame
                                                                                            config={w}
                                                                                            editMode={
                                                                                                isActive && editMode
                                                                                            }
                                                                                            onRemove={removeWidget}
                                                                                            onConfigChange={
                                                                                                handleConfigChange
                                                                                            }
                                                                                        />
                                                                                    </div>
                                                                                ) : (
                                                                                    <div
                                                                                        key={w.id}
                                                                                        data-aura-widget={w.id}
                                                                                        data-aura-widget-type={w.type}
                                                                                        data-aura-widget-rows={
                                                                                            w.gridPos.h
                                                                                        }
                                                                                    >
                                                                                        <WidgetFrame
                                                                                            config={w}
                                                                                            editMode={
                                                                                                isActive && editMode
                                                                                            }
                                                                                            onRemove={removeWidget}
                                                                                            onConfigChange={
                                                                                                handleConfigChange
                                                                                            }
                                                                                        />
                                                                                        {heightLockHintId === w.id && (
                                                                                            <AutoHeightLockHint />
                                                                                        )}
                                                                                    </div>
                                                                                ),
                                                                            )}
                                                                        </ReactGridLayout>
                                                                    </GridResizeContext.Provider>
                                                                </GridRowHeightContext.Provider>
                                                            </ViewVisibleContext.Provider>
                                                        </TabChainProvider>
                                                    </GridScaleContext.Provider>
                                                </div>
                                            );
                                        })}
                                </GridScaleContext.Provider>
                            )}
                        </div>
                        {!embedded && coarsePointer && !hideGridScrollbar && (
                            <TouchScrollbar
                                target={scrollEl}
                                revision={`${activeTabId}|${effectiveRglWidth}|${containerWidth}`}
                            />
                        )}
                    </div>
                </ActiveSectionContext.Provider>
            </ActiveLayoutContext.Provider>
            {overlays}
        </>
    );
}

// ── Guidelines overlay ────────────────────────────────────────────────────
// Renders a vertical line at x=guidelinesWidth and a horizontal line at
// y=guidelinesHeight, positioned absolutely inside the grid's scroll container.
//
// Vertical line (width): right edge of the target width. A docked sidebar menu
// insets the dashboard, so subtract its width to land on the device's right edge
// (usable dashboard = width − menu). `menuInset` is the docked sidebar width
// (0 for a floating / tab-bar menu, which overlays content instead of insetting).
//
// Horizontal line (height): the device's bottom screen edge. The grid starts
// below the device chrome (header + top tab bar / section bar), so the device
// bottom sits at height − topInset in grid content coordinates.
//
// topInset (issue #489): the frontend MEASURES the real chrome from the DOM
// (the scroll container's viewport top) — exact for any styling. It publishes
// that measurement per layout/section (utils/guidelinesInset.ts) so the editor
// preview, which does NOT render the chrome (measuring its own toolbar would be
// wrong), reads the frontend's value instead. Until the frontend of that layout
// has been opened, the editor falls back to the settings-based estimate.
function GuidelinesOverlay({
    width,
    showWidth = true,
    showHeight = true,
    height,
    menuInset,
    editMode,
    insetKey,
    fallbackInset,
}: {
    width: number;
    /** False on the fluid grid (#413): it fills any width, a device edge means nothing there. */
    showWidth?: boolean;
    /** False when the fluid grid stretches its rows: the device bottom then moves with them. */
    showHeight?: boolean;
    height: number;
    menuInset: number;
    editMode: boolean;
    insetKey: string;
    fallbackInset: number;
}) {
    const markerRef = useRef<HTMLDivElement | null>(null);
    const [measured, setMeasured] = useState<number | null>(() => (editMode ? readMeasuredInset(insetKey) : null));

    useEffect(() => {
        if (editMode) {
            // Editor: the device chrome is not rendered here, so use the inset the
            // frontend measured. Re-read on cross-tab storage updates.
            setMeasured(readMeasuredInset(insetKey));
            const onStorage = () => setMeasured(readMeasuredInset(insetKey));
            window.addEventListener('storage', onStorage);
            return () => window.removeEventListener('storage', onStorage);
        }
        // Frontend: measure the real chrome above the grid (scroll container's
        // distance from the viewport top) and publish it for the editor.
        const parent = markerRef.current?.parentElement;
        if (!parent) return;
        const measure = () => {
            const top = Math.round(parent.getBoundingClientRect().top);
            setMeasured(top);
            storeMeasuredInset(insetKey, top);
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(parent);
        ro.observe(document.documentElement);
        window.addEventListener('resize', measure);
        return () => {
            ro.disconnect();
            window.removeEventListener('resize', measure);
        };
        // fallbackInset changes whenever the chrome config changes (header / tab
        // bar / section bar). Re-running then re-measures even when the grid's
        // size is unchanged and only its top position shifted (e.g. moving the
        // section bar from top to bottom) — a move the ResizeObserver misses.
    }, [editMode, insetKey, fallbackInset]);

    const topInset = measured ?? fallbackInset;
    const lineLeft = width - menuInset;
    const lineTop = height - topInset;

    return (
        <>
            <div
                ref={markerRef}
                aria-hidden
                style={{ position: 'absolute', top: 0, left: 0, width: 0, height: 0, pointerEvents: 'none' }}
            />
            {/* Vertical line: right edge of the target width */}
            {showWidth && (
                <div
                    aria-hidden
                    style={{
                        position: 'absolute',
                        top: 0,
                        left: lineLeft,
                        width: 0,
                        bottom: 0,
                        borderLeft: '2px dashed rgba(239,68,68,0.85)',
                        pointerEvents: 'none',
                        zIndex: 40,
                    }}
                >
                    <span
                        style={{
                            position: 'sticky',
                            top: 4,
                            display: 'inline-block',
                            background: 'rgba(239,68,68,0.85)',
                            color: '#fff',
                            fontSize: 10,
                            fontWeight: 600,
                            padding: '1px 5px',
                            borderRadius: 3,
                            whiteSpace: 'nowrap',
                            transform: 'translateX(4px)',
                            lineHeight: 1.6,
                        }}
                    >
                        {width} px
                    </span>
                </div>
            )}
            {/* Horizontal line: bottom edge of the target height */}
            {showHeight && (
                <div
                    aria-hidden
                    style={{
                        position: 'absolute',
                        left: 0,
                        top: lineTop,
                        right: 0,
                        height: 0,
                        borderTop: '2px dashed rgba(239,68,68,0.85)',
                        pointerEvents: 'none',
                        zIndex: 40,
                    }}
                >
                    <span
                        style={{
                            position: 'absolute',
                            left: 4,
                            top: 3,
                            background: 'rgba(239,68,68,0.85)',
                            color: '#fff',
                            fontSize: 10,
                            fontWeight: 600,
                            padding: '1px 5px',
                            borderRadius: 3,
                            whiteSpace: 'nowrap',
                            lineHeight: 1.6,
                        }}
                    >
                        {height} px
                    </span>
                </div>
            )}
        </>
    );
}

/** Shown at the resize handle while a widget with "Höhe automatisch an Inhalt
 *  anpassen" is resized: only the width follows the drag, the height the content. */
function AutoHeightLockHint() {
    const t = useT();
    return (
        <div
            className="absolute right-1 bottom-5 z-30 pointer-events-none max-w-[220px] rounded-md px-2 py-1 text-[10px] leading-snug shadow-lg"
            style={{
                background: 'var(--app-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--app-border)',
            }}
            data-auto-height-lock-hint=""
        >
            {t('dash.autoHeightLocked')}
        </div>
    );
}

// ── Live resolution readout + first-run hint ──────────────────────────────
// The badge shows the current device viewport size (window inner width/height) —
// the actual resolution of whatever opened the frontend (PC, tablet, phone). It
// complements the guideline target lines. On fresh installs guidelines + this
// readout default ON; the hint explains how to switch it off and offers a
// one-click "hide now".
const GUIDELINES_HINT_DISMISSED_KEY = 'aura-guidelines-hint-dismissed';

function ResolutionBadge() {
    const t = useT();
    const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
    useEffect(() => {
        const measure = () => setSize({ w: window.innerWidth, h: window.innerHeight });
        measure();
        window.addEventListener('resize', measure);
        window.addEventListener('orientationchange', measure);
        return () => {
            window.removeEventListener('resize', measure);
            window.removeEventListener('orientationchange', measure);
        };
    }, []);
    return (
        <div
            style={{
                position: 'fixed',
                right: 12,
                bottom: 12,
                zIndex: 45,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                background: 'rgba(239,68,68,0.95)',
                color: '#fff',
                fontWeight: 700,
                padding: '7px 14px',
                borderRadius: 999,
                pointerEvents: 'none',
                boxShadow: '0 2px 12px rgba(0,0,0,0.35)',
            }}
        >
            <Monitor size={18} strokeWidth={2.5} />
            <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.9 }}>{t('guidelines.resolutionLabel')}</span>
            <span style={{ fontSize: 16, fontVariantNumeric: 'tabular-nums', letterSpacing: 0.3 }}>
                {size.w} × {size.h}
            </span>
        </div>
    );
}

/** Body of a tab without widgets. The frontend (`readonly`) is what a fresh
 *  installation shows first, so it points at the admin and the getting-started
 *  guide; the editor keeps its own hint. */
function EmptyTabNotice({ readonly }: { readonly: boolean }) {
    const t = useT();
    const booting = useBootLoading();
    if (readonly && booting) {
        return (
            <p className="flex items-center gap-2" data-aura-boot-loading role="status">
                <Loader2 size={18} className="animate-spin" />
                {t('frontend.loadingDashboard')}
            </p>
        );
    }
    return (
        <>
            <p>{readonly ? t('frontend.noWidgets') : t('frontend.addWidgets')}</p>
            {readonly && (
                <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm" data-aura-empty-links>
                    <a href="#/admin" className="hover:underline" style={{ color: 'var(--accent)' }}>
                        {t('frontend.emptyAdmin')}
                    </a>
                    <a
                        href={docsUrl('start/')}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:underline"
                        style={{ color: 'var(--accent)' }}
                        data-aura-empty-docs
                    >
                        {t('frontend.emptyDocs')}
                    </a>
                </p>
            )}
        </>
    );
}

function GuidelinesHint() {
    const t = useT();
    const [dismissed, setDismissed] = useState(() => {
        try {
            return localStorage.getItem(GUIDELINES_HINT_DISMISSED_KEY) === '1';
        } catch {
            return false;
        }
    });
    if (dismissed) return null;
    const dismiss = () => {
        try {
            localStorage.setItem(GUIDELINES_HINT_DISMISSED_KEY, '1');
        } catch {
            /* quota — hint just reappears next load, harmless */
        }
        setDismissed(true);
    };
    return (
        <div
            style={{
                position: 'fixed',
                left: '50%',
                bottom: 44,
                transform: 'translateX(-50%)',
                zIndex: 46,
                maxWidth: 'min(92vw, 520px)',
                background: 'var(--app-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--app-border)',
                borderRadius: 10,
                boxShadow: '0 6px 24px rgba(0,0,0,0.25)',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                fontSize: 13,
            }}
        >
            <div style={{ lineHeight: 1.4 }}>{t('guidelines.hint')}</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button
                    onClick={dismiss}
                    className="px-3 py-1 rounded font-medium"
                    style={{ background: 'var(--accent)', color: '#fff' }}
                >
                    {t('guidelines.hintKeep')}
                </button>
            </div>
        </div>
    );
}
