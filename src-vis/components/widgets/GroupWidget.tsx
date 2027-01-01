import { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { Layers, Loader, ChevronDown } from 'lucide-react';
import ReactGridLayout from 'react-grid-layout/legacy';
import type { WidgetProps, WidgetConfig, WidgetType, ioBrokerState } from '../../types';
import { useAutoHeightStore } from '../../store/autoHeightStore';
import { useEffectiveSettings } from '../../hooks/useEffectiveSettings';
import { useActiveLayoutId } from '../../contexts/ActiveLayoutContext';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useGroupActionChildren } from '../../hooks/useGroupActionChildren';
import {
    groupChildDpIds,
    groupChildTarget,
    groupChildDimmerIds,
    groupChildShutterTargets,
    groupChildPulseIds,
    type GroupActionConfigOpts,
    type GroupActionType,
    type GroupTarget,
} from '../../utils/groupTargets';
import { GroupActionControl } from './GroupActionControl';
import { WIDGET_BY_TYPE } from '../../widgetRegistry';
// WidgetFrame is imported here — circular dep is safe because GroupWidget only
// uses WidgetFrame inside its render function, never at module-init time.
import { WidgetFrame } from '../layout/WidgetFrame';
import { useT } from '../../i18n';
import { CustomGridView } from './CustomGridView';
import { getDragBridge, setDragBridge } from '../../utils/dragBridge';
import { useDashboardMobile } from '../../contexts/DashboardMobileContext';
import { useGridScale, useStretchedRowHeight } from '../../contexts/GridScaleContext';
import { useGroupDefsStore, newGroupDefId } from '../../store/groupDefsStore';
import { GridResizeContext, type GridResizeApi } from '../layout/GridResizeContext';
import { resizeInGrid } from '../../utils/gridResize';
import { useWidgetCollapseStore } from '../../store/widgetCollapseStore';
import { collapseLink, collapsibleWidget } from '../../utils/widgetCollapse';
import { verticalCompact } from '../../utils/gridCompact';
import {
    groupAutoShrink,
    groupPitch,
    groupRows,
    heightsForScope,
    isFramelessGroup,
    withContentHeights,
} from '../../utils/groupLayout';
import { clearResizeSize, showResizeSize } from '../../utils/resizeSizeBadge';
import { ContentAutoHeightBlockedContext, StackedLayoutContext } from '../../hooks/useContentAutoHeight';
import { mirrorAutoHeightView, stacksToContent, usesContentAutoHeight } from '../../utils/autoHeight';
import { findDashboardWidget, mirrorTargetWidgetId } from '../../utils/mirrorSource';
import { useDashboardStore } from '../../store/dashboardStore';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { useReflowHiddenIds } from '../../hooks/useConditionStyle';
import { runtimeId, useRuntimeScope } from '../../contexts/RenderTransformContext';
import { copyWidget } from '../../utils/widgetCopy';
import { appendChild } from '../../utils/widgetRelocate';
import { hasExpandedHeaderItems } from '../../utils/headerItems';
import { HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useGridEditInteraction } from '../../hooks/useGridEditInteraction';
import { useScaledPx } from '../../contexts/UiScaleContext';

function mobileSort(children: WidgetConfig[]): WidgetConfig[] {
    return [...children].sort((a, b) => {
        const oa = a.mobileOrder ?? a.gridPos.y * 1000 + a.gridPos.x;
        const ob = b.mobileOrder ?? b.gridPos.y * 1000 + b.gridPos.x;
        return oa - ob;
    });
}

/** Empty-state line for a group: a spinner while children are still loading
 *  from ioBroker, otherwise the plain "no widgets" hint. */
function GroupEmptyState({ loading }: { loading: boolean }) {
    const t = useT();
    return (
        <div className="flex items-center justify-center gap-1.5 py-6" style={{ color: 'var(--text-secondary)' }}>
            {loading ? (
                <>
                    <Loader size={14} className="animate-spin" />
                    <span className="text-xs">{t('common.loading')}</span>
                </>
            ) : (
                <span className="text-xs">{t('group.noWidgets')}</span>
            )}
        </div>
    );
}

interface ChildActions {
    remove: (id: string) => void;
    change: (widget: WidgetConfig) => void;
    duplicate: (id: string) => void;
}
const NO_CHILD_ACTIONS: ChildActions = { remove: () => {}, change: () => {}, duplicate: () => {} };

/** True when two child objects differ in nothing but their identity. */
function sameChild(a: WidgetConfig, b: WidgetConfig): boolean {
    const keys = Object.keys(a) as (keyof WidgetConfig)[];
    if (keys.length !== Object.keys(b).length) return false;
    const p = a.gridPos;
    const q = b.gridPos;
    return keys.every((k) =>
        k === 'gridPos' ? p.x === q.x && p.y === q.y && p.w === q.w && p.h === q.h : a[k] === b[k],
    );
}

/** Hands out the object of the previous render for every child nothing changed on. */
function keepIdentity(next: WidgetConfig[], last: Map<string, WidgetConfig>): WidgetConfig[] {
    return next.map((c) => {
        const prev = last.get(c.id);
        if (prev && sameChild(prev, c)) return prev;
        last.set(c.id, c);
        return c;
    });
}

export function GroupWidget({ config, editMode, onConfigChange }: WidgetProps) {
    const t = useT();
    const configLayout = config.layout ?? 'default';
    // Same touch rules as the outer grid (#699): locked on touch unless arranging.
    const gridEdit = useGridEditInteraction(editMode);

    // ── defId initialisation ───────────────────────────────────────────────────
    // Stable temp defId used between mount and the first onConfigChange round-trip
    const tempDefIdRef = useRef<string | null>(null);
    const defId =
        (config.options?.defId as string | undefined) ??
        (() => {
            if (!tempDefIdRef.current) tempDefIdRef.current = newGroupDefId();
            return tempDefIdRef.current;
        })();

    // Persist the defId to aura-dashboard on first render if it wasn't saved yet
    useEffect(() => {
        if (!config.options?.defId) {
            onConfigChange({ ...config, options: { ...config.options, defId } });
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const children = useGroupDefsStore((s) => s.defs[defId] ?? []);
    // The children's frames are memoised (frameEqual in WidgetFrame), but a group
    // renders with the dashboard and on every measurement of its own box. Packing the
    // children makes a fresh object of each, and the handlers below were closures of
    // this render — so every child rendered along, on hidden tabs too, several times
    // per tab switch. Objects and handlers are kept as long as nothing changed.
    const shownChildren = useRef(new Map<string, WidgetConfig>());
    const childActions = useRef<ChildActions>(NO_CHILD_ACTIONS);
    const removeChild = useCallback((id: string) => childActions.current.remove(id), []);
    const changeChild = useCallback((w: WidgetConfig) => childActions.current.change(w), []);
    const duplicators = useRef(new Map<string, () => void>());
    const duplicatorOf = (id: string) => {
        let fn = duplicators.current.get(id);
        if (!fn) duplicators.current.set(id, (fn = () => childActions.current.duplicate(id)));
        return fn;
    };
    // Group children hydrate from ioBroker after boot (can take a few seconds).
    // Until then an empty `children` means "still loading", not "genuinely empty"
    // — show a spinner instead of the "no widgets" text in that window.
    const defsHydrated = useGroupDefsStore((s) => s.hydrated);
    const isLoading = children.length === 0 && !defsHydrated;
    // Children whose conditions resolved to hidden+reflow are kept out of the
    // inner grid (mirroring Dashboard's tab-level behaviour) so others slide up.
    // They still need to be rendered somewhere so their conditions keep being
    // evaluated — see the off-screen container at the bottom of this component.
    const reflowHiddenIds = useReflowHiddenIds();
    // Inside a device card the children register under a per-card runtime id (#743).
    const scope = useRuntimeScope();
    const isReflowHidden = (c: WidgetConfig) => reflowHiddenIds.has(runtimeId(c.id, scope));
    const reflowHiddenChildren = !editMode ? children.filter(isReflowHidden) : [];
    // Both views lay the children out packed upward. The frontend drops the
    // reflow-hidden ones first; the editor keeps every child (they stay editable)
    // but still packs them, because the inner grid runs with compactType
    // 'vertical' there and would draw them packed anyway — reading the stored
    // positions for the fill maths made the editor disagree with the frontend
    // about the group's height as soon as anything sat below a gap (#680).
    // Children with content auto-height (#741) run on the row count derived from
    // their measured content — see withContentHeights.
    const groupSettings = useEffectiveSettings(useActiveLayoutId());
    const cellSize = groupSettings.gridRowHeight ?? 20;
    const gridGap = groupSettings.gridGap ?? 10;
    const widgetPad = groupSettings.widgetPadding ?? 16;
    const allContentHeights = useAutoHeightStore((s) => s.heights);
    // withContentHeights reads by child id — inside a scope the heights sit under the runtime id.
    const contentHeights = useMemo(
        () => heightsForScope(children, allContentHeights, scope),
        [scope, children, allContentHeights],
    );
    // autoShrink groups keep their own scroll-based height logic and the classic
    // p-1 grid inset — the uniform-fill spacing below applies only to normal groups.
    const autoShrink = groupAutoShrink(config.options);
    // "Ohne Rahmen" (#981): no card, children on the tab's own pitch.
    const frameless = isFramelessGroup(config.options);
    // On a fluid tab with stretched rows the filled box grows with them, so the
    // content-sized rows are counted on the stretched pitch — the same one the
    // Dashboard hugs this group on (#759). autoShrink draws on the design pitch.
    const stretchedRowPx = useStretchedRowHeight();
    const childRowPx = !autoShrink && stretchedRowPx ? stretchedRowPx : cellSize;
    const sized = withContentHeights(children, contentHeights, widgetPad, childRowPx, gridGap, frameless);
    const gridChildren = keepIdentity(
        !editMode ? verticalCompact(sized.filter((c) => !isReflowHidden(c))) : verticalCompact(sized),
        shownChildren.current,
    );
    // A mirror renders its SOURCE, so in the phone stack it must size like the
    // source: a mirrored device card or group takes its natural height instead of
    // a fixed gridPos.h box it can only scroll in (#988) — same rule as the tab's
    // own stack (#513). A joined id string keeps the selector's result stable.
    const contentMirrorKey = useDashboardStore((s) => {
        let key = '';
        for (const c of children) {
            const tid = mirrorTargetWidgetId(c);
            if (!tid) continue;
            const src = findDashboardWidget(s.layouts, tid);
            if (src && src.type !== 'mirror' && stacksToContent(mirrorAutoHeightView(c, src))) key += `${c.id}|`;
        }
        return key;
    });
    const stacksInMobile = (c: WidgetConfig) => stacksToContent(c) || contentMirrorKey.includes(`${c.id}|`);
    const transparent = !!config.options?.transparent;
    const showTitle = config.options?.showTitle !== false;

    // ── Collapse ────────────────────────────────────────────────────────────────
    // A group with `defaultCollapsed` set is collapsible in the live dashboard:
    // its header stays, the body folds away, and the outer box shrinks to the
    // header (see Dashboard height computation). In the editor children must stay
    // reachable, so collapse applies there only when the group also opts in via
    // `collapseInEditor` — a click on the header then opens it for editing.
    const defaultCollapsed = !!config.options?.defaultCollapsed;
    const collapsible = collapsibleWidget(config.type, config.options, { editMode });
    const initCollapse = useWidgetCollapseStore((s) => s.init);
    const toggleCollapse = useWidgetCollapseStore((s) => s.toggle);
    const collapsed = useWidgetCollapseStore((s) => s.collapsed[config.id] ?? defaultCollapsed);
    useEffect(() => {
        if (defaultCollapsed) initCollapse(config.id, true);
    }, [config.id, defaultCollapsed, initCollapse]);
    // Link group (#1038): register while collapsible so the members follow a toggle.
    const setCollapseLink = useWidgetCollapseStore((s) => s.setLink);
    const link = collapsible ? collapseLink(config.options) : null;
    const linkGroup = link?.group;
    const linkMode = link?.mode;
    useEffect(() => {
        if (!linkGroup || !linkMode) return;
        setCollapseLink(config.id, { group: linkGroup, mode: linkMode });
        return () => setCollapseLink(config.id, null);
    }, [config.id, linkGroup, linkMode, setCollapseLink]);
    const isCollapsed = collapsible && collapsed;
    const showIcon = config.options?.showIcon !== false;
    const iconSize = useScaledPx((config.options?.iconSize as number | undefined) || 20);
    const WidgetIcon = getWidgetIcon(config.options?.icon as string | undefined, Layers);
    // The children's pitch MUST match the one the Dashboard used to size this
    // group's outer box (groupRows), and that one comes from the *effective*
    // settings — global → layout → section. Reading the global values here made
    // the two disagree as soon as a layout/section overrode the grid size (or the
    // global value was unset, where the old 80px fallback was 4x the real pitch):
    // the box was sized for one pitch and the children laid out on another, so
    // the group overflowed and showed its inner scrollbar.
    const dashboardIsMobile = useDashboardMobile();
    const gridScale = useGridScale();
    const [isDragOver, setIsDragOver] = useState(false);

    const containerRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 0, h: 0 });
    const width = size.w;
    const height = size.h;

    // A zero width is never believed, like the Dashboard's own (#636): a tab that is
    // not on screen is display:none and measures 0. Taking that over unmounted every
    // child on leaving the tab and built all of them again on the way back, each one
    // reading its datapoints anew. The last good size is kept instead — the observer
    // delivers the real one again as soon as the tab is shown.
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const ro = new ResizeObserver(([e]) => {
            const w = Math.floor(e.contentRect.width);
            if (w > 0) setSize({ w, h: Math.floor(e.contentRect.height) });
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const headerRef = useRef<HTMLDivElement>(null);
    const setGroupHeader = useAutoHeightStore((s) => s.setGroupHeader);
    const measuredHeaderPx = useAutoHeightStore((s) => s.groupHeaders[config.id]);

    // ── Group action control (switch / dimmer / shutter / momentary) ────────────
    const groupSwitchEnabled = !!config.options?.groupSwitch;
    const gaCfg = (config.options ?? {}) as GroupActionConfigOpts;
    const groupActionType = (gaCfg.groupActionType ?? 'switch') as GroupActionType;
    const { groupDimmerOnValue, groupIncludeNumbers, groupNumberOnValue, groupNumberOffValue, groupExcludeIds } = gaCfg;
    const groupExcludeSet = useMemo(() => new Set(groupExcludeIds ?? []), [groupExcludeIds]);
    // Mirrored children act as their source widget (#912).
    const actionChildren = useGroupActionChildren(children);
    const { subscribe, getState, setState } = useIoBroker();
    const [childStates, setChildStates] = useState<Record<string, ioBrokerState['val']>>({});
    // Live child state is only needed for the on/off switch aggregate.
    const childDpIds =
        groupSwitchEnabled && groupActionType === 'switch'
            ? groupChildDpIds(
                  actionChildren.filter((c) => !groupExcludeSet.has(c.id)),
                  gaCfg,
              )
            : [];
    const childDpKey = childDpIds.join(',');
    useEffect(() => {
        if (childDpIds.length === 0) return;
        childDpIds.forEach((id) => getState(id).then((s) => setChildStates((p) => ({ ...p, [id]: s?.val ?? null }))));
        const unsubs = childDpIds.map((id) =>
            subscribe(id, (s) => setChildStates((p) => ({ ...p, [id]: s?.val ?? null }))),
        );
        return () => unsubs.forEach((u) => u());
    }, [childDpKey]); // eslint-disable-line react-hooks/exhaustive-deps
    const groupSwitchTargets = useMemo<GroupTarget[]>(() => {
        if (!groupSwitchEnabled || groupActionType !== 'switch') return [];
        const cfg: GroupActionConfigOpts = {
            groupDimmerOnValue,
            groupIncludeNumbers,
            groupNumberOnValue,
            groupNumberOffValue,
        };
        return actionChildren
            .filter((c) => !groupExcludeSet.has(c.id))
            .map((c) => groupChildTarget(c, (id) => childStates[id] ?? null, cfg))
            .filter((x): x is GroupTarget => x !== null);
    }, [
        groupSwitchEnabled,
        groupActionType,
        actionChildren,
        childStates,
        groupDimmerOnValue,
        groupIncludeNumbers,
        groupNumberOnValue,
        groupNumberOffValue,
        groupExcludeSet,
    ]);
    const groupDimmerIds = useMemo(
        () => (groupSwitchEnabled ? groupChildDimmerIds(actionChildren, groupExcludeSet) : []),
        [groupSwitchEnabled, actionChildren, groupExcludeSet],
    );
    const groupShutterTargets = useMemo(
        () => (groupSwitchEnabled ? groupChildShutterTargets(actionChildren, groupExcludeSet) : []),
        [groupSwitchEnabled, actionChildren, groupExcludeSet],
    );
    const groupPulseIds = useMemo(
        () => (groupSwitchEnabled ? groupChildPulseIds(actionChildren, groupExcludeSet) : []),
        [groupSwitchEnabled, actionChildren, groupExcludeSet],
    );
    const hasAction =
        groupActionType === 'switch'
            ? groupSwitchTargets.length > 0
            : groupActionType === 'dimmer'
              ? groupDimmerIds.length > 0
              : groupActionType === 'shutter'
                ? groupShutterTargets.length > 0
                : groupPulseIds.length > 0;
    // Frontend: only when there is something to control. Editor: always (the
    // control shows a placeholder when there are no controllable DPs yet).
    const showMaster = groupSwitchEnabled && (editMode || hasAction);

    // Whether the header row carries any visible content. When it doesn't
    // (title + icon off, no master switch, not collapsible) the bar exists only
    // in the editor — as a drag handle for the outer grid and as clearance so
    // the group's config buttons don't collide with the first child's — so it
    // must not wear a divider that makes it look like a real header. Header items
    // count as content: they are drawn in this bar, never over the children (#832).
    const hasHeaderItems = hasExpandedHeaderItems(config.options);
    const hasHeaderContent = (showTitle && !!config.title) || showIcon || showMaster || collapsible || hasHeaderItems;

    // Report the real header height so the outer box (sized in Dashboard via
    // groupRows) reserves exactly what the bar occupies — icon size, master control
    // and font scale all change it, so it must be measured instead of guessed at
    // 36/37px. Being a few px short is what raised the group's inner scrollbar.
    // A zero of a bar that is there is not believed (see the size above): a tab that is
    // not on screen measures 0. Every group on it reported that on leaving and its real
    // height on the way back, and each report rendered the whole dashboard again.
    useEffect(() => {
        const el = headerRef.current;
        if (!hasHeaderContent || !el) {
            setGroupHeader(config.id, 0);
            return;
        }
        const report = () => {
            const h = Math.ceil(el.getBoundingClientRect().height);
            if (h > 0) setGroupHeader(config.id, h);
        };
        report();
        const ro = new ResizeObserver(report);
        ro.observe(el);
        return () => ro.disconnect();
    }, [config.id, hasHeaderContent, setGroupHeader]);

    if (configLayout === 'custom') return <CustomGridView config={config} value="" />;

    // Mobile layout: 'stack' (default) drops children into a single column;
    // 'keep' preserves the desktop side-by-side grid, scaled down to fit the
    // phone width (so a compact 2D arrangement doesn't blow up vertically).
    const mobileLayout = (config.options?.mobileLayout as string | undefined) ?? 'stack';
    const keepGrid = !editMode && dashboardIsMobile && mobileLayout === 'keep';
    const isMobile = !editMode && dashboardIsMobile && !keepGrid;

    // Column span the children were designed for — used by keepGrid so the grid
    // isn't clamped/reflowed on a narrow phone, just uniformly scaled.
    const designCols = Math.max(2, ...gridChildren.map((c) => c.gridPos.x + c.gridPos.w));
    // Column count derived from the group's pixel width assumes the inner pitch
    // (frontend.gridRowHeight + gridGap) equals the OUTER grid pitch. The outer
    // grid actually snaps on gridSnapX (not gridRowHeight) and may carry
    // layout/section setting overrides, so the two pitches can differ. When the
    // derived count drops below designCols — the span the children were authored
    // for — every child at x ≥ cols gets clamped into the last column (see the
    // layout map below), squeezing the whole group. This shows up sharply after
    // importing a tab authored on a dashboard with different grid settings.
    // Floor the count at designCols so the authored layout is always reproduced
    // (and scaled by RGL to the box width) instead of clamped.
    // On the fluid grid (#413) the box is stretched by gridScale: measure against the
    // width it was designed at, so the children stretch along instead of gaining columns.
    const designWidth = width / (gridScale > 0 ? gridScale : 1);
    const measuredCols = width > 0 ? Math.max(2, Math.floor((designWidth - gridGap) / (cellSize + gridGap))) : 4;
    const cols = keepGrid ? designCols : !isMobile && width > 0 ? Math.max(measuredCols, designCols) : 4;
    // ── Uniform GROUP_GAP inset + fill ──────────────────────────────────────────
    // Children sit on the outer grid pitch, so a fixed CSS inset would round the
    // box up a whole row and leave a gap. Instead the children are scaled to fill
    // the box (via a derived rowHeight) with GROUP_GAP applied as both the RGL
    // margin and containerPadding — giving one equal spacing on all four sides AND
    // between widgets, the same idea keepGrid uses on mobile. autoShrink / mobile
    // groups keep their own logic.
    const filled = !autoShrink && !keepGrid && !isMobile;
    const maxRow = gridChildren.length ? Math.max(...gridChildren.map((c) => c.gridPos.y + c.gridPos.h)) : 0;
    // Fill-scaling ties EVERY child to one derived rowHeight (box height / maxRow),
    // so resizing one child changes maxRow → recomputes the shared rowHeight →
    // visibly rescales the others (issue #500). It is used in BOTH views anyway: the
    // outer box can only snap to whole outer rows, while the children sit on the
    // denser GROUP_GAP pitch, so a fixed inner pitch always leaves up to one outer
    // row of slack at the bottom. In the frontend the fill absorbs it; leaving the
    // editor on the fixed cellSize pitch made that slack visible as a big gap
    // between the last child and the group edge, i.e. the editor no longer showed
    // what the frontend renders. On a hugged box the rescale is bounded by that
    // slack (< 1 row spread over maxRow rows); a group the user dragged taller
    // than its hug (#680) hands the extra rows to the same fill, so every child
    // grows evenly and both views show the same picture. The nominal pitch is
    // groupRowHeight, so a child is never shorter than on the tab grid.
    // Truncated to 1/100 px so the rows can never sum a hair ABOVE the box — the
    // editor's overflow-auto would answer that with a scrollbar.
    // Frameless (#981) runs the same fill on the outer pitch: on a hugged box the
    // row comes out at exactly cellSize, so the children match the tab grid.
    const pitch = groupPitch(cellSize, gridGap, frameless);
    const fillRowHeight =
        filled && height > 0 && maxRow > 0
            ? Math.max(8, Math.floor(((height - (maxRow - 1) * pitch.gap - 2 * pitch.inset) / maxRow) * 100) / 100)
            : null;

    // keepGrid squeezes only the WIDTH of the desktop arrangement into the phone column:
    // the rows keep their desktop height, the gaps between columns shrink with the width.
    // Square cells (rowHeight = column width) with full-size gaps scaled the height too,
    // but the content (icon, text) does not shrink with it — with 31 design columns the
    // gaps ate the width, the row fell to its 8 px floor and every child got a fraction
    // of its desktop height, so the group scrolled inside (#1106). The desktop fills its
    // stored box (see fillRowHeight); the phone box follows its content, so that fill is
    // taken from the stored row count here, never from the measured phone box.
    const keepScale = keepGrid && width > 0 ? Math.min(1, width / (designCols * (cellSize + gridGap) - gridGap)) : 1;
    const keepGapX = Math.floor(pitch.gap * keepScale * 100) / 100;
    const keepBoxPx = config.gridPos.h * cellSize + (config.gridPos.h - 1) * gridGap;
    const keepHeaderPx = measuredHeaderPx ?? (hasHeaderContent ? (showTitle && !!config.title ? 37 : 36) : 0);
    const keepRowHeight =
        keepGrid && maxRow > 0
            ? Math.max(
                  pitch.rowPx,
                  Math.floor(
                      ((keepBoxPx - keepHeaderPx - 2 * pitch.border - 2 * pitch.inset - (maxRow - 1) * pitch.gap) /
                          maxRow) *
                          100,
                  ) / 100,
              )
            : pitch.rowPx;
    const rowHeight = keepGrid ? keepRowHeight : (fillRowHeight ?? (filled ? pitch.rowPx : cellSize));

    const setChildren = (next: WidgetConfig[]) => useGroupDefsStore.getState().setDef(defId, next);

    const updateChild = (updated: WidgetConfig) =>
        setChildren(children.map((c) => (c.id === updated.id ? updated : c)));

    const computeH = (next: WidgetConfig[]) => {
        if (next.length === 0) return config.gridPos.h;
        // Packed, like the grid draws them — see gridChildren (#680).
        const fitted = withContentHeights(next, contentHeights, widgetPad, cellSize, gridGap, frameless);
        const maxBottom = Math.max(...verticalCompact(fitted).map((c) => c.gridPos.y + c.gridPos.h));
        return groupRows(
            maxBottom,
            hasHeaderContent,
            showTitle && !!config.title,
            cellSize,
            gridGap,
            undefined,
            frameless,
        );
    };

    const fitHeightToChildren = (next: WidgetConfig[]) => {
        const newH = computeH(next);
        if (newH > config.gridPos.h) {
            onConfigChange({ ...config, gridPos: { ...config.gridPos, h: newH } });
        }
    };

    // After a child was removed, moved or resized. A group sitting on its hug
    // follows the new hug, down as well as up. One the user dragged taller than
    // its hug keeps that height — the stretch is deliberate — and only grows when
    // the children no longer fit under it (#680). „Höhe an Inhalt anpassen“ in
    // the group's panel is the explicit way back to the hug.
    const shrinkToFit = (next: WidgetConfig[]) => {
        const stored = config.gridPos.h;
        const stretched = stored > computeH(children);
        const newH = stretched ? Math.max(stored, computeH(next)) : computeH(next);
        if (newH !== stored) {
            onConfigChange({ ...config, gridPos: { ...config.gridPos, h: newH } });
        }
    };

    const duplicateChild = (child: WidgetConfig) => {
        const maxY = children.reduce((m, c) => Math.max(m, c.gridPos.y + c.gridPos.h), 0);
        const next = verticalCompact([
            ...children,
            { ...copyWidget(child), gridPos: { ...child.gridPos, x: 0, y: maxY } },
        ]);
        setChildren(next);
        fitHeightToChildren(next);
    };

    const handleGroupDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOver(false);
        const bridge = getDragBridge();
        if (!bridge) return;
        // Dropped back onto its own group: nothing to move. Going on would add a
        // copy and then run the bridge's `remove`, which works on the child list
        // this render closed over — without the copy — and so lost the widget.
        if (children.some((c) => c.id === bridge.widget.id)) {
            setDragBridge(null);
            return;
        }
        const meta = WIDGET_BY_TYPE[bridge.widget.type as WidgetType];
        // Same placement as the menu's „Kopieren / Verschieben …“ (#1066): bottom of
        // the group, current size kept — the type default only when it has none.
        const next = appendChild(children, {
            ...bridge.widget,
            id: `child-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            gridPos: {
                ...bridge.widget.gridPos,
                w: bridge.widget.gridPos.w ?? meta?.defaultW ?? 2,
                h: bridge.widget.gridPos.h ?? meta?.defaultH ?? 2,
            },
        });
        setChildren(next);
        fitHeightToChildren(next);
        bridge.remove(bridge.widget.id);
        setDragBridge(null);
    };

    // ── Mobile order helpers ───────────────────────────────────────────────────
    const sorted = mobileSort(gridChildren);

    // ── Shared remove + configChange handlers ──────────────────────────────────
    const onRemove = (id: string) => {
        const next = verticalCompact(children.filter((c) => c.id !== id));
        setChildren(next);
        shrinkToFit(next);
    };

    // Condition-hidden+reflow children stay mounted so their useConditionStyle
    // subscriptions stay alive and can bring them back, but are not rendered:
    // off-screen they kept on laying out and animating.
    const offScreenHidden =
        reflowHiddenChildren.length > 0 ? (
            <div style={{ display: 'none' }}>
                {/* No content auto-height here: an unrendered child has no height. */}
                <ContentAutoHeightBlockedContext.Provider value={true}>
                    {reflowHiddenChildren.map((c) => (
                        <WidgetFrame
                            key={c.id}
                            config={c}
                            editMode={false}
                            onRemove={removeChild}
                            onConfigChange={changeChild}
                            inGroup
                        />
                    ))}
                </ContentAutoHeightBlockedContext.Provider>
            </div>
        ) : null;

    childActions.current = {
        remove: onRemove,
        change: updateChild,
        duplicate: (id) => {
            const child = gridChildren.find((c) => c.id === id);
            if (child) duplicateChild(child);
        },
    };

    // ── Title bar (always shown in editMode as outer-grid drag handle) ─────────
    const titleAlign = (config.options?.titleAlign as string | undefined) ?? 'left';
    // The head's own title / icon look (#725, #832). The frame leaves it out on a group
    // — set on the whole box the children would inherit it — so it rides on the bar.
    const ownTitleColor = (config.options?.titleColor as string | undefined) || undefined;
    const ownTitleSize = Number(config.options?.titleSize) || undefined;
    const ownIconColor = (config.options?.iconColor as string | undefined) || undefined;
    const ownClasses = [
        ownTitleColor ? 'aura-own-title-color' : '',
        ownTitleSize ? 'aura-own-title-size' : '',
        ownIconColor ? 'aura-own-icon-color' : '',
    ]
        .filter(Boolean)
        .join(' ');
    const ownVars = {
        '--own-title-color': ownTitleColor,
        // Scaled by the global font scale like every other explicit px size.
        '--own-title-size': ownTitleSize ? `calc(${ownTitleSize}px * var(--font-scale, 1))` : undefined,
        '--own-icon-color': ownIconColor,
    } as React.CSSProperties;
    const titleBar = hasHeaderContent ? (
        <div
            ref={headerRef}
            // aura-group-header: the hook for the group's head alone (#726) — its colour
            // comes from index.css, not inline, so custom CSS can restyle text and background.
            className={`aura-group-header shrink-0 flex flex-col justify-center gap-1 px-3 py-2.5 min-w-0 ${ownClasses}`}
            style={{
                ...ownVars,
                // When collapsed the body is gone, so drop the header's divider.
                // Same when the bar is just an empty editor drag strip (no
                // header content) — a divider would read as a real header.
                borderBottom:
                    transparent || frameless || isCollapsed || !hasHeaderContent
                        ? 'none'
                        : '1px solid var(--widget-border)',
                minHeight: editMode && !(showTitle && config.title) ? '36px' : undefined,
                cursor: collapsible ? 'pointer' : undefined,
            }}
            onClick={
                collapsible
                    ? (e) => {
                          // Don't let the toggle bubble to a widget-level click action
                          // (e.g. "open view") on the group frame.
                          e.stopPropagation();
                          toggleCollapse(config.id);
                      }
                    : undefined
            }
        >
            <TitleRow
                align={titleAlign}
                // min-h-5: the zero-height master control below needs a line to sit on
                // when title and icon are both off.
                className={`relative flex items-center gap-1.5 min-w-0 ${showMaster ? 'min-h-5' : ''}`}
            >
                {collapsible && (
                    <ChevronDown
                        size={16}
                        className="transition-transform shrink-0"
                        style={{
                            color: 'var(--text-secondary)',
                            transform: isCollapsed ? 'rotate(-90deg)' : undefined,
                        }}
                    />
                )}
                {showIcon && (
                    <WidgetIcon
                        className="aura-widget-icon"
                        size={iconSize}
                        style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                    />
                )}
                {showTitle && config.title && (
                    <span
                        className="aura-widget-title text-xs font-semibold truncate flex-1 min-w-0"
                        style={{ textAlign: titleAlign as React.CSSProperties['textAlign'] }}
                    >
                        {config.title}
                    </span>
                )}
                <HeaderSlotsInline />
                {showMaster && (
                    // Wrapper stops master-control clicks from bubbling to the header's
                    // collapse toggle when the group is collapsible. Zero height: the
                    // control (button ~25px) is taller than the title line (20px) and
                    // would grow the bar — a few px that round the hugged box up a whole
                    // row, which the fill then hands to the children (#915). Centred on
                    // the line, it overhangs into the bar's py-2.5 padding instead, so
                    // the divider sits at the same height with and without the action.
                    <div
                        className="ml-auto flex items-center h-0 min-w-0"
                        onClick={collapsible ? (e) => e.stopPropagation() : undefined}
                    >
                        <GroupActionControl
                            type={groupActionType}
                            cfg={gaCfg}
                            setState={setState}
                            switchTargets={groupSwitchTargets}
                            dimmerIds={groupDimmerIds}
                            shutterTargets={groupShutterTargets}
                            pulseIds={groupPulseIds}
                            staggerKey={config.id}
                            editing={editMode}
                            placeholderHint={t('group.masterPlaceholder')}
                            placeholderLabel={t('group.masterPlaceholderShort')}
                        />
                    </div>
                )}
            </TitleRow>
            <HeaderSlotsRow2 />
        </div>
    ) : null;

    const dragHandlers = editMode
        ? {
              onDragOver: (e: React.DragEvent) => {
                  if (getDragBridge()) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setIsDragOver(true);
                  }
              },
              onDragEnter: (e: React.DragEvent) => {
                  if (getDragBridge()) {
                      e.preventDefault();
                      setIsDragOver(true);
                  }
              },
              onDragLeave: (e: React.DragEvent) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragOver(false);
              },
              onDrop: handleGroupDrop,
          }
        : {};

    // ── Mobile layout ──────────────────────────────────────────────────────────
    if (isMobile) {
        return (
            // h-full so a group nested in a fixed-height container (e.g. a panels
            // slide) fills it and scrolls internally instead of overflowing. At the
            // top level the mobile-stack wrapper is auto-height, so h-full resolves
            // to content height and the page still scrolls as before.
            <div
                className={`aura-widget-row relative flex flex-col h-full min-h-0 ${isCollapsed ? 'justify-center' : ''}`}
                {...dragHandlers}
            >
                {isDragOver && (
                    <div
                        className="nodrag pointer-events-none absolute inset-0 z-20 rounded-[inherit] border-2 border-dashed flex items-center justify-center"
                        style={{
                            borderColor: 'var(--accent)',
                            background: 'color-mix(in srgb, var(--accent) 10%, transparent)',
                        }}
                    >
                        <p className="text-sm font-medium" style={{ color: 'var(--accent)' }}>
                            {t('group.dropHere')}
                        </p>
                    </div>
                )}
                {titleBar}

                {!isCollapsed && (
                    <div
                        // Frameless (#981): no inset, no scrollbar gutter and the tab's own gap
                        // between children, so a frameless group (device card) stacks exactly
                        // like the same widgets outside it — the classic p-1 inset showed as a
                        // phantom border on tablet/phone (#989). The gutter has to be switched
                        // off explicitly: `.aura-scroll` reserves one, which costs nothing with
                        // overlay scrollbars (Chrome on Android) but cut the children short on
                        // the right where scrollbars take space (Fully Kiosk's WebView, desktop).
                        className={`aura-scroll flex-1 overflow-auto min-h-0 ${frameless ? '' : 'p-1'}`}
                        style={{ scrollbarGutter: frameless ? 'auto' : 'stable both-edges' }}
                    >
                        <div
                            className={`flex flex-col ${frameless ? '' : 'gap-1.5'}`}
                            style={frameless ? { gap: gridGap } : undefined}
                        >
                            {sorted.map((child) => (
                                <div
                                    key={child.id}
                                    // A nested group, an auto-height child … takes its natural
                                    // height in the stack, as on the tab's own stack (#897).
                                    style={
                                        stacksInMobile(child)
                                            ? undefined
                                            : { height: child.gridPos.h * cellSize + (child.gridPos.h - 1) * gridGap }
                                    }
                                >
                                    <WidgetFrame
                                        config={child}
                                        editMode={false}
                                        onRemove={removeChild}
                                        onConfigChange={changeChild}
                                        onDuplicate={duplicatorOf(child.id)}
                                        inGroup
                                    />
                                </div>
                            ))}
                        </div>
                        {children.length === 0 && <GroupEmptyState loading={isLoading} />}
                    </div>
                )}
                {offScreenHidden}
            </div>
        );
    }

    // ── Desktop grid layout ────────────────────────────────────────────────────
    const shownLayout = gridChildren.map((c) => {
        const x = Math.min(c.gridPos.x, cols - 1);
        const w = Math.min(c.gridPos.w, cols - x);
        // An auto-height child's rows are derived (#741): pin them so the editor
        // only resizes its width, like the same widget on the tab.
        const lock = editMode && usesContentAutoHeight(c) ? { minH: c.gridPos.h, maxH: c.gridPos.h } : {};
        return { i: c.id, x, y: c.gridPos.y, w, h: c.gridPos.h, ...lock };
    });
    // Reflow-hidden children stay in the inner grid while it is drawn, as an item at 0/0 with no
    // width and height that is not displayed — same as on the tab (Dashboard gridHoldsHidden):
    // moved to the hidden container they were mounted anew on every hide and show. The items
    // keep the packing order of the stored positions, hidden ones included, so no DOM node moves.
    const gridShown = new Map(gridChildren.map((c) => [c.id, c]));
    const gridItems = reflowHiddenChildren.length
        ? [...children]
              .sort((a, b) => (a.gridPos.y !== b.gridPos.y ? a.gridPos.y - b.gridPos.y : a.gridPos.x - b.gridPos.x))
              .map((c) => gridShown.get(c.id) ?? c)
        : gridChildren;
    const layout = reflowHiddenChildren.length
        ? [...shownLayout, ...reflowHiddenChildren.map((c) => ({ i: c.id, x: 0, y: 0, w: 0, h: 0 }))]
        : shownLayout;
    const gridDrawn = width > 0 && !isCollapsed;
    // "Größe" in a child's edit dialog (#1086): same as its corner handle — covered siblings
    // move down, the group follows its children.
    const gridResize: GridResizeApi = {
        cols,
        item: (id) => layout.find((l) => l.i === id),
        resize: (id, nw, nh) => {
            const next = resizeInGrid(children, id, nw, nh, cols);
            if (next.every((c, idx) => c === children[idx])) return;
            setChildren(next);
            shrinkToFit(next);
        },
    };

    return (
        // A grid, not a stack: children keep their designed rows even on the phone (#1053).
        <StackedLayoutContext.Provider value={false}>
            <div
                className={`aura-widget-row relative flex flex-col h-full ${isCollapsed ? 'justify-center' : ''}`}
                {...dragHandlers}
            >
                {isDragOver && (
                    <div
                        className="nodrag pointer-events-none absolute inset-0 z-20 rounded-[inherit] border-2 border-dashed flex items-center justify-center"
                        style={{
                            borderColor: 'var(--accent)',
                            background: 'color-mix(in srgb, var(--accent) 10%, transparent)',
                        }}
                    >
                        <p className="text-sm font-medium" style={{ color: 'var(--accent)' }}>
                            {t('group.dropHere')}
                        </p>
                    </div>
                )}
                {titleBar}

                {/* Inner scrollable grid area – stop propagation so outer RGL doesn't
          intercept drags meant for the inner grid */}
                <div
                    ref={containerRef}
                    // `filled` groups: no CSS padding — the equal margin on all four sides
                    // comes from RGL containerPadding (GROUP_GAP) with the children scaled
                    // to fill, so the box hugs its rows without an extra empty row.
                    // Overflow hidden in BOTH views: the box is derived from the children,
                    // so the grid itself always fits, but a child whose own content needs
                    // more room than its cell (a widget at 1-2 grid rows, or a small row
                    // height) spills past it — WidgetFrame is deliberately overflow-visible
                    // for badges. In the editor that spill used to raise the group's
                    // scrollbar while the frontend clipped it, so the two views disagreed.
                    // autoShrink keeps the classic p-1 inset and its scroll behaviour.
                    // `nodrag` in the editor: touch drags reach the outer grid through
                    // native listeners that stopPropagation cannot stop, so a child's grip
                    // must also be a cancel area for the group's own item (#699).
                    className={`flex-1 min-h-0 ${filled || keepGrid ? 'p-0 overflow-hidden' : 'overflow-auto p-1'} ${editMode ? 'nodrag' : ''}`}
                    style={isCollapsed ? { display: 'none' } : undefined}
                    onMouseDown={editMode ? (e) => e.stopPropagation() : undefined}
                    onPointerDown={editMode ? (e) => e.stopPropagation() : undefined}
                >
                    {gridDrawn && (
                        <GridResizeContext.Provider value={gridResize}>
                            <ReactGridLayout
                                layout={layout}
                                cols={cols}
                                rowHeight={rowHeight}
                                width={width}
                                isDraggable={gridEdit.editable}
                                isResizable={gridEdit.editable}
                                compactType={editMode ? 'vertical' : null}
                                draggableCancel=".nodrag"
                                draggableHandle={gridEdit.draggableHandle}
                                onDragStart={(_l, _o, _n, _p, e, node) => gridEdit.onInteractStart(e, node)}
                                onDrag={(_l, _o, _n, _p, e, node) => gridEdit.onInteract(e, node)}
                                onResizeStart={(_l, _o, _n, _p, e, node) => gridEdit.onInteractStart(e, node)}
                                onDragStop={(newLayout, _o, _n, _p, e) => {
                                    if (!editMode || !gridEdit.mayPersist(e)) return;
                                    let changed = false;
                                    const updated = children.map((c) => {
                                        const pos = newLayout.find((l) => l.i === c.id);
                                        if (!pos) return c;
                                        // A derived (auto-height) h is never written back.
                                        const h = usesContentAutoHeight(c) ? c.gridPos.h : pos.h;
                                        if (
                                            pos.x === c.gridPos.x &&
                                            pos.y === c.gridPos.y &&
                                            pos.w === c.gridPos.w &&
                                            h === c.gridPos.h
                                        )
                                            return c;
                                        changed = true;
                                        return { ...c, gridPos: { x: pos.x, y: pos.y, w: pos.w, h } };
                                    });
                                    if (changed) {
                                        setChildren(updated);
                                        shrinkToFit(updated);
                                    }
                                }}
                                onResize={(_l, _o, newItem, _p, e, node) => {
                                    gridEdit.onInteract(e, node);
                                    showResizeSize(node, newItem);
                                }}
                                onResizeStop={(newLayout, _o, _n, _p, e, node) => {
                                    clearResizeSize(node);
                                    if (!editMode || !gridEdit.mayPersist(e)) return;
                                    let changed = false;
                                    const updated = children.map((c) => {
                                        const pos = newLayout.find((l) => l.i === c.id);
                                        if (!pos) return c;
                                        // A derived (auto-height) h is never written back.
                                        const h = usesContentAutoHeight(c) ? c.gridPos.h : pos.h;
                                        if (
                                            pos.x === c.gridPos.x &&
                                            pos.y === c.gridPos.y &&
                                            pos.w === c.gridPos.w &&
                                            h === c.gridPos.h
                                        )
                                            return c;
                                        changed = true;
                                        return { ...c, gridPos: { x: pos.x, y: pos.y, w: pos.w, h } };
                                    });
                                    if (changed) {
                                        setChildren(updated);
                                        shrinkToFit(updated);
                                    }
                                }}
                                margin={
                                    filled
                                        ? [pitch.gap, pitch.gap]
                                        : keepGrid
                                          ? [keepGapX, pitch.gap]
                                          : [gridGap, gridGap]
                                }
                                containerPadding={filled || keepGrid ? [pitch.inset, pitch.inset] : [0, 0]}
                            >
                                {gridItems.map((child) => (
                                    <div
                                        key={child.id}
                                        style={gridShown.has(child.id) ? undefined : { display: 'none' }}
                                    >
                                        <WidgetFrame
                                            config={child}
                                            editMode={editMode}
                                            onRemove={removeChild}
                                            onConfigChange={changeChild}
                                            onDuplicate={duplicatorOf(child.id)}
                                            inGroup
                                        />
                                    </div>
                                ))}
                            </ReactGridLayout>
                        </GridResizeContext.Provider>
                    )}

                    {children.length === 0 && !editMode && <GroupEmptyState loading={isLoading} />}
                </div>
                {!gridDrawn && offScreenHidden}
            </div>
        </StackedLayoutContext.Provider>
    );
}
