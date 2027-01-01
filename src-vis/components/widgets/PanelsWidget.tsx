/**
 * Panels Widget — horizontal swipeable slides, one widget per slide.
 *
 * Reuses the groupDefsStore to keep children (one WidgetConfig per slide). Each
 * slide fills the full viewport. Navigation: swipe / touch / mouse-drag,
 * pagination dots, prev/next arrows. Optional infinite loop + autoplay.
 *
 * This is the revived "slide-of-widgets" carousel, re-introduced as its own
 * widget type alongside the newer chip-strip 'carousel'.
 */
import { useEffect, useRef, useState } from 'react';
import { GalleryThumbnails, ChevronLeft, ChevronRight, Plus, Trash2, Loader } from 'lucide-react';
import type { WidgetProps, WidgetConfig, WidgetType } from '../../types';
import { WIDGET_BY_TYPE, WIDGET_REGISTRY } from '../../widgetRegistry';
import { WidgetFrame } from '../layout/WidgetFrame';
import { useT } from '../../i18n';
import { useGroupDefsStore, newGroupDefId } from '../../store/groupDefsStore';
import { getDragBridge, setDragBridge } from '../../utils/dragBridge';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { useDatapoint } from '../../hooks/useDatapoint';
import { isScreenshotMode } from '../../store/persistManager';
import { publishPanelSlides, panelActiveStateId } from '../../utils/publishPanelState';
import { copyWidget } from '../../utils/widgetCopy';
import { useScaledPx } from '../../contexts/UiScaleContext';

const SWIPE_THRESHOLD = 60; // px — minimum drag distance to trigger slide change
// px the pointer must travel before a swipe takes over. Below this we never
// capture the pointer, so taps/clicks reach interactive children (switches,
// buttons) unharmed; only a real horizontal drag starts paging.
const DRAG_START_THRESHOLD = 8;
// ms — a datapoint change this soon after a touch on this device counts as the
// user's own (a button row next to the panel), not as another device's move.
const OWN_TOUCH_WINDOW = 3000;

export function PanelsWidget({ config, editMode, onConfigChange }: WidgetProps) {
    const t = useT();

    // ── defId initialisation ────────────────────────────────────────────────
    // Mirrors GroupWidget: a stable temp defId (useRef) bridges the gap between
    // mount and the first onConfigChange round-trip. Persisted ONCE on mount via
    // useEffect — never re-seeded, so children can never end up under a defId the
    // saved dashboard doesn't reference.
    const tempDefIdRef = useRef<string | null>(null);
    const defId =
        (config.options?.defId as string | undefined) ??
        (() => {
            if (!tempDefIdRef.current) tempDefIdRef.current = newGroupDefId();
            return tempDefIdRef.current;
        })();

    // Persist the defId to aura-dashboard on first render if it wasn't saved yet.
    useEffect(() => {
        if (!config.options?.defId) {
            onConfigChange({ ...config, options: { ...config.options, defId } });
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const children = useGroupDefsStore((s) => s.defs[defId] ?? []);
    // Children hydrate from ioBroker after boot (can take a few seconds). Until
    // then an empty `children` means "still loading", not "genuinely empty" —
    // show a spinner instead of the empty hint in that window (mirrors GroupWidget).
    const defsHydrated = useGroupDefsStore((s) => s.hydrated);
    const isLoading = children.length === 0 && !defsHydrated;
    const setChildren = (next: WidgetConfig[]) => {
        useGroupDefsStore.getState().setDef(defId, next);
        // Defensive: also bump dashboard config so save flushes both keys together.
        // Without this, after a fresh widget add → save → reload cycle, the widget
        // can end up with options.defId set but the corresponding store entry empty
        // because aura-group-defs was saved before children were committed.
        if (config.options?.defId !== defId) {
            onConfigChange({ ...config, options: { ...config.options, defId } });
        }
    };

    // ── Options ──────────────────────────────────────────────────────────────
    const o = config.options ?? {};
    const transparent = !!o.transparent;
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const titleAlign = (o.titleAlign as string | undefined) ?? 'left';
    const iconSize = useScaledPx((o.iconSize as number | undefined) || 20);
    const WidgetIcon = getWidgetIcon(o.icon as string | undefined, GalleryThumbnails);
    const loop = !!o.loop;
    const showDots = o.showDots !== false;
    const showArrows = o.showArrows !== false;
    const autoplay = !!o.autoplay;
    const autoplayInterval = Math.max(1, (o.autoplayInterval as number | undefined) ?? 5);
    // Back to a chosen slide after a while without a touch (#288). Autoplay never
    // rests on a slide, so the two exclude each other.
    const homeReturn = !!o.homeReturn && !autoplay;
    const homeReturnDelay = Math.max(1, (o.homeReturnDelay as number | undefined) ?? 60);
    const homeSlide = (o.homeSlide as number | undefined) ?? 1; // 1 = first slide
    const swipeEdges = o.swipeEdges !== false;
    // Datapoint that selects the visible slide. Every panels widget gets one
    // provisioned automatically under aura.<n>.panels.<widgetId>.activeSlide;
    // `options.activeDp` overrides it with a datapoint of the user's choosing.
    // `activeDpBase` is the value the FIRST slide answers to (0 like vis' "view
    // in widget", or 1 for people who count from one); `activeDpWrite` mirrors
    // manual navigation back into the DP so external button rows stay in sync.
    const autoDp = panelActiveStateId(config.id);
    const activeDp = ((o.activeDp as string | undefined) ?? '').trim() || autoDp;
    const activeDpBase = (o.activeDpBase as number | undefined) === 1 ? 1 : 0;
    const activeDpWrite = o.activeDpWrite !== false;

    // Provision the auto datapoint as soon as the widget exists, so the user can
    // wire buttons to it straight after adding the panel, and keep its
    // `common.states` in step with the slide names so a select control can offer
    // them by name. Skipped until the defs store has hydrated — the empty
    // children array of a booting app would publish an empty slide list.
    const slideLabels = children.map((c, i) => c.title?.trim() || `${t('panels.slide')} ${i + 1}`);
    const slideLabelsKey = JSON.stringify(slideLabels);
    useEffect(() => {
        if (!defsHydrated) return;
        publishPanelSlides(config.id, config.title, JSON.parse(slideLabelsKey) as string[], activeDpBase);
    }, [config.id, config.title, slideLabelsKey, activeDpBase, defsHydrated]);

    // ── State ────────────────────────────────────────────────────────────────
    const [active, setActive] = useState(0);
    const [dragOver, setDragOver] = useState(false);
    const [drag, setDrag] = useState<{ startX: number; dx: number } | null>(null);
    // ── Seamless loop wrap ──────────────────────────────────────────────────
    // While set, the track animates onto a cloned edge slide (last→first or
    // first→last) instead of rewinding across the whole row; once the
    // transition lands on the clone, the transform snaps (without animation)
    // to the real slide the clone stands for.
    const [wrap, setWrap] = useState<null | 'fwd' | 'back'>(null);
    const [noAnim, setNoAnim] = useState(false);
    const wrapTimerRef = useRef<number | null>(null);
    // Clear a pending wrap safety-timer on unmount so its finishWrap (setState)
    // can't fire after the widget is gone.
    useEffect(
        () => () => {
            if (wrapTimerRef.current !== null) clearTimeout(wrapTimerRef.current);
        },
        [],
    );
    // Tracks an in-progress pointer interaction before it's promoted to a swipe.
    // `captured` flips true once movement crosses DRAG_START_THRESHOLD; only then
    // do we grab the pointer and start moving the slide track.
    const pendingDragRef = useRef<{ startX: number; pointerId: number; captured: boolean } | null>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const [viewportW, setViewportW] = useState(0);
    // Auto-advance pauses while the user is interacting with the panel. Hover and
    // focus are tracked SEPARATELY and OR-ed together: a single flag would let
    // onMouseLeave un-pause while a control is still focused (e.g. an open select),
    // so the slide would change out from under the open dropdown.
    const [hovered, setHovered] = useState(false);
    const [focusedWithin, setFocusedWithin] = useState(false);
    const interacting = hovered || focusedWithin;

    // Clamp active index when children count drops
    useEffect(() => {
        if (active >= children.length && children.length > 0) setActive(children.length - 1);
        if (children.length === 0 && active !== 0) setActive(0);
    }, [children.length, active]);

    // ── Datapoint binding (optional, two-way) ────────────────────────────────
    // Always-current `active` so the DP→slide effect can compare without taking
    // `active` as a dependency — re-running it on every slide change would let a
    // stale DP value yank the user back right after a swipe.
    const activeRef = useRef(0);
    activeRef.current = active;
    const { value: dpValue, state: dpState, setValue: setDpValue } = useDatapoint(activeDp);
    const dpTs = dpState?.ts ?? 0;
    const dpAck = dpState?.ack ?? true;
    const dpTsRef = useRef(0);
    dpTsRef.current = dpTs;
    // Last DP value the read effect consumed. Gates on the VALUE, not on render
    // count, so the echo of our own write is recognised and ignored.
    const seenDpRef = useRef<unknown>(undefined);
    // Set while a slide change originates from the DP, so the write-back below
    // knows not to push it straight back out.
    const adoptingRef = useRef(false);
    const prevActiveRef = useRef(0);
    // Whether the visible slide was chosen on THIS device. Several devices follow
    // one datapoint; the return home may only be written by the one that moved —
    // the idle wall tablet would otherwise pull the slide away from the phone
    // that is being used right now.
    const ownMoveRef = useRef(false);
    const lastTouchRef = useRef(0);
    useEffect(() => {
        if (!homeReturn) return;
        const note = () => {
            lastTouchRef.current = Date.now();
        };
        window.addEventListener('pointerdown', note, true);
        return () => window.removeEventListener('pointerdown', note, true);
    }, [homeReturn]);
    // Timestamp of the DP state at an unwritten return home: the DP still names the
    // slide we left, so the same command must be able to call it up again.
    const leftDpTsRef = useRef<number | null>(null);

    // DP → slide. Only NEW datapoint values are adopted; an out-of-range or
    // non-numeric value is ignored outright (clamping would silently park the
    // panel on slide 1 and hide the misconfiguration).
    useEffect(() => {
        if (!activeDp || editMode) return;
        if (children.length === 0) return;
        // A wrap animation owns `active` until it snaps — bail and retry when it
        // clears (wrap is a dependency), otherwise the jump fights the snap.
        if (wrap) return;
        const repeated = leftDpTsRef.current !== null && !dpAck && dpTs > leftDpTsRef.current;
        if (seenDpRef.current === dpValue && !repeated) return;
        seenDpRef.current = dpValue;
        leftDpTsRef.current = null;
        if (dpValue === null || dpValue === '') return;
        // Booleans pass through Number(): false → 0, true → 1, so a plain switch
        // can flip between two panels.
        const num = Number(dpValue);
        if (!Number.isFinite(num)) return;
        const idx = Math.round(num) - activeDpBase;
        if (idx < 0 || idx >= children.length) return;
        if (activeRef.current === idx) return;
        adoptingRef.current = true;
        setActive(idx);
    }, [dpValue, dpTs, dpAck, activeDp, activeDpBase, editMode, children.length, wrap]);

    // Slide → DP. Hooked to `active` rather than to goTo(), so every route that
    // moves the panel is covered: swipe, arrows, dots, autoplay, loop-wrap and
    // the clamp above.
    useEffect(() => {
        if (prevActiveRef.current === active) return; // first run / no movement
        prevActiveRef.current = active;
        if (adoptingRef.current) {
            adoptingRef.current = false; // this change came FROM the DP
            ownMoveRef.current = Date.now() - lastTouchRef.current < OWN_TOUCH_WINDOW;
            return;
        }
        ownMoveRef.current = true;
        if (!activeDp || !activeDpWrite || editMode) return;
        if (isScreenshotMode()) return; // the screenshot harness must not write
        setDpValue(active + activeDpBase);
    }, [active, activeDp, activeDpWrite, activeDpBase, editMode]); // eslint-disable-line react-hooks/exhaustive-deps

    // Track viewport width for transform math
    useEffect(() => {
        const el = viewportRef.current;
        if (!el) return;
        const ro = new ResizeObserver(([e]) => setViewportW(Math.floor(e.contentRect.width)));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    // Autoplay — suspended while `paused` (pointer over / focus inside the panel).
    // Re-entering the effect on un-pause restarts the interval from zero, so the
    // next slide is always a full interval away from the user's last interaction.
    // Advances via nextRef so the wrap-around uses the same seamless loop
    // animation as manual navigation (a plain setActive would rewind the track).
    const nextRef = useRef<() => void>(() => {});
    useEffect(() => {
        if (!autoplay || editMode || interacting || children.length < 2) return;
        const iv = setInterval(() => nextRef.current(), autoplayInterval * 1000);
        return () => clearInterval(iv);
    }, [autoplay, autoplayInterval, editMode, interacting, children.length]);

    // ── Return home after inactivity ─────────────────────────────────────────
    // Counted from the last touch, not from `interacting`: a tap leaves the
    // emulated hover (and a tapped control its focus) behind on touch devices, so
    // that flag would block the return for good. Touches inside an embedded page
    // stay invisible here.
    const lastActivityRef = useRef(0);
    const noteActivity = () => {
        lastActivityRef.current = Date.now();
    };
    const homeIndex = Math.max(0, Math.min(children.length - 1, Math.round(homeSlide) - 1));
    useEffect(() => {
        if (!homeReturn || editMode || children.length < 2 || active === homeIndex) return;
        lastActivityRef.current = Date.now(); // reaching a slide is activity as well
        let timer = 0;
        const check = () => {
            const left = lastActivityRef.current + homeReturnDelay * 1000 - Date.now();
            if (left > 0 || pendingDragRef.current) {
                timer = window.setTimeout(check, Math.max(left, 250));
                return;
            }
            if (!ownMoveRef.current) {
                adoptingRef.current = true; // return on this device only, see ownMoveRef
                leftDpTsRef.current = dpTsRef.current;
            }
            setActive(homeIndex);
        };
        timer = window.setTimeout(check, homeReturnDelay * 1000);
        return () => clearTimeout(timer);
    }, [homeReturn, homeReturnDelay, homeIndex, active, editMode, children.length]);

    // ── Navigation ───────────────────────────────────────────────────────────
    // Seamless loop needs the edge clones and px-based transform math, so it is
    // only active once the viewport is measured (and never in editMode, where
    // clones would duplicate the slide-CRUD controls).
    const smoothLoop = loop && !editMode && children.length > 1 && viewportW > 0;
    const finishWrap = () => {
        if (wrapTimerRef.current !== null) {
            clearTimeout(wrapTimerRef.current);
            wrapTimerRef.current = null;
        }
        setNoAnim(true);
        setWrap(null);
        // Two frames: let the snapped transform paint before re-enabling the
        // transition, otherwise the browser would animate the snap itself.
        requestAnimationFrame(() => requestAnimationFrame(() => setNoAnim(false)));
    };
    const startWrap = (dir: 'fwd' | 'back') => {
        setWrap(dir);
        setActive(dir === 'fwd' ? 0 : children.length - 1);
        // Safety net: if the transitionend event is lost (hidden tab, etc.) a
        // stuck wrap would lock navigation — snap shortly after the 280ms anyway.
        wrapTimerRef.current = window.setTimeout(finishWrap, 400);
    };
    const goTo = (i: number) => {
        if (children.length === 0) return;
        if (loop) {
            if (wrap) return; // a wrap animation is in flight — ignore further nav
            const n = children.length;
            if (smoothLoop) {
                if (i >= n && active === n - 1) {
                    startWrap('fwd');
                    return;
                }
                if (i < 0 && active === 0) {
                    startWrap('back');
                    return;
                }
            }
            setActive(((i % n) + n) % n);
        } else {
            setActive(Math.max(0, Math.min(children.length - 1, i)));
        }
    };
    const prev = () => goTo(active - 1);
    const next = () => goTo(active + 1);
    nextRef.current = next;

    // ── Pointer drag / swipe ─────────────────────────────────────────────────
    const onPointerDown = (e: React.PointerEvent) => {
        if (editMode || children.length < 2) return;
        // Only react to primary button / single-touch
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        // Record the start but DON'T capture yet — capturing here would swallow the
        // click on interactive children (switches/buttons). We take over only once
        // the pointer actually moves past DRAG_START_THRESHOLD (a real swipe).
        pendingDragRef.current = { startX: e.clientX, pointerId: e.pointerId, captured: false };
    };
    const onPointerMove = (e: React.PointerEvent) => {
        const pd = pendingDragRef.current;
        if (!pd) return;
        const dx = e.clientX - pd.startX;
        if (!pd.captured) {
            if (Math.abs(dx) < DRAG_START_THRESHOLD) return; // still could be a tap — let it be
            pd.captured = true;
            (e.currentTarget as HTMLElement).setPointerCapture(pd.pointerId);
        }
        setDrag({ startX: pd.startX, dx });
    };
    const onPointerUp = (e: React.PointerEvent) => {
        const pd = pendingDragRef.current;
        pendingDragRef.current = null;
        if (!pd) return;
        if (pd.captured) {
            (e.currentTarget as HTMLElement).releasePointerCapture?.(pd.pointerId);
            const dx = e.clientX - pd.startX;
            if (Math.abs(dx) > SWIPE_THRESHOLD) {
                if (dx < 0) next();
                else prev();
            }
        }
        setDrag(null);
    };

    // ── Slide CRUD (editMode) ────────────────────────────────────────────────
    const addSlide = (type: WidgetType) => {
        const meta = WIDGET_BY_TYPE[type];
        const newChild: WidgetConfig = {
            id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type,
            title: meta?.label ?? 'Widget',
            datapoint: '',
            gridPos: { x: 0, y: children.length, w: meta?.defaultW ?? 4, h: meta?.defaultH ?? 4 },
            options: { icon: meta?.iconName },
        };
        setChildren([...children, newChild]);
        setActive(children.length);
    };

    const removeSlide = (id: string) => {
        const idx = children.findIndex((c) => c.id === id);
        const nextChildren = children.filter((c) => c.id !== id);
        setChildren(nextChildren);
        if (idx <= active && active > 0) setActive(active - 1);
    };

    const updateChild = (updated: WidgetConfig) =>
        setChildren(children.map((c) => (c.id === updated.id ? updated : c)));

    const duplicateChild = (child: WidgetConfig) => {
        setChildren([...children, copyWidget(child)]);
        setActive(children.length);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setDragOver(false);
        const bridge = getDragBridge();
        if (!bridge) return;
        // Dropped back onto its own panels: nothing to move (see GroupWidget —
        // adding the copy and removing through the stale list lost the widget).
        if (children.some((c) => c.id === bridge.widget.id)) {
            setDragBridge(null);
            return;
        }
        const meta = WIDGET_BY_TYPE[bridge.widget.type as WidgetType];
        const newChild: WidgetConfig = {
            ...bridge.widget,
            id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            gridPos: {
                x: 0,
                y: children.length,
                w: meta?.defaultW ?? bridge.widget.gridPos.w,
                h: meta?.defaultH ?? bridge.widget.gridPos.h,
            },
        };
        setChildren([...children, newChild]);
        setActive(children.length);
        bridge.remove(bridge.widget.id);
        setDragBridge(null);
    };

    const dragHandlers = editMode
        ? {
              onDragOver: (e: React.DragEvent) => {
                  if (getDragBridge()) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setDragOver(true);
                  }
              },
              onDragEnter: (e: React.DragEvent) => {
                  if (getDragBridge()) {
                      e.preventDefault();
                      setDragOver(true);
                  }
              },
              onDragLeave: (e: React.DragEvent) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
              },
              onDrop: handleDrop,
          }
        : {};

    // ── Title bar (always shown in editMode as outer-grid drag handle) ───────
    const titleBar =
        (showTitle && config.title) || editMode ? (
            <div
                className="shrink-0 flex items-center gap-1.5 px-3 py-2.5 min-w-0"
                style={{
                    color: 'var(--text-secondary)',
                    borderBottom: transparent ? 'none' : '1px solid var(--widget-border)',
                    minHeight: editMode && !(showTitle && config.title) ? '36px' : undefined,
                }}
            >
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
                {editMode && (
                    <span className="text-[10px] shrink-0 ml-auto" style={{ color: 'var(--text-secondary)' }}>
                        {children.length === 0 ? t('panels.noSlides') : `${active + 1} / ${children.length}`}
                    </span>
                )}
            </div>
        ) : null;

    const atFirst = active === 0;
    const atLast = active === children.length - 1;
    const canPrev = children.length > 1 && (loop || !atFirst);
    const canNext = children.length > 1 && (loop || !atLast);

    // ── Render ───────────────────────────────────────────────────────────────
    // Translate: slide index * viewport width, plus live drag offset. With the
    // seamless loop the track carries a clone of the last slide up front and a
    // clone of the first at the end, so every index is shifted by one; a wrap
    // animates onto the neighbouring clone instead of rewinding across the row.
    const liveOffset = drag?.dx ?? 0;
    const slideIndex = wrap === 'fwd' ? children.length : wrap === 'back' ? -1 : active;
    const trackIndex = slideIndex + (smoothLoop ? 1 : 0);
    const translateX = viewportW > 0 ? -(trackIndex * viewportW) + liveOffset : 0;

    const renderSlide = (child: WidgetConfig, key: string) => (
        <div
            key={key}
            className={`relative shrink-0 p-1${swipeEdges && !editMode && children.length > 1 ? ' aura-swipe-edges-on' : ''}`}
            style={{
                width: viewportW || `${100 / Math.max(1, children.length)}%`,
                // Layout containment: a child widget resizing/ticking
                // can't reflow the sibling slides, so the track layer
                // stays valid through the whole transition.
                contain: 'layout',
            }}
        >
            <WidgetFrame
                config={child}
                editMode={editMode}
                onRemove={removeSlide}
                onConfigChange={updateChild}
                onDuplicate={() => duplicateChild(child)}
            />
            {editMode && (
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        removeSlide(child.id);
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="nodrag absolute top-1.5 left-1.5 z-10 w-7 h-7 flex items-center justify-center rounded-lg hover:opacity-80"
                    title={t('panels.removeSlide')}
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--app-border)',
                    }}
                >
                    <Trash2 size={12} />
                </button>
            )}
        </div>
    );

    return (
        <div
            className="aura-widget-row relative flex flex-col h-full"
            // Pause auto-advance while the user interacts: mouse over the panel, or
            // focus landing on any control inside it (onFocus/onBlur bubble from
            // children). editMode never autoplays, so the handlers are harmless there.
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocus={() => setFocusedWithin(true)}
            onBlur={(e) => {
                // Only clear focus-pause when focus leaves the panel entirely, not
                // when it moves between two controls inside it.
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocusedWithin(false);
            }}
            onPointerDownCapture={noteActivity}
            onPointerMoveCapture={noteActivity}
            onKeyDownCapture={noteActivity}
            onWheelCapture={noteActivity}
            {...dragHandlers}
        >
            {dragOver && (
                <div
                    className="nodrag pointer-events-none absolute inset-0 z-20 rounded-[inherit] border-2 border-dashed flex items-center justify-center"
                    style={{
                        borderColor: 'var(--accent)',
                        background: 'color-mix(in srgb, var(--accent) 10%, transparent)',
                    }}
                >
                    <p className="text-sm font-medium" style={{ color: 'var(--accent)' }}>
                        {t('panels.dropHere')}
                    </p>
                </div>
            )}
            {titleBar}

            <div
                ref={viewportRef}
                className="relative flex-1 min-h-0 overflow-hidden"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                style={{
                    touchAction: 'pan-y',
                    cursor: !editMode && children.length > 1 ? (drag ? 'grabbing' : 'grab') : undefined,
                }}
            >
                {children.length === 0 ? (
                    <div
                        className="absolute inset-0 flex items-center justify-center gap-1.5"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        {isLoading ? (
                            <>
                                <Loader size={14} className="animate-spin" />
                                <span className="text-xs">{t('common.loading')}</span>
                            </>
                        ) : (
                            <p className="text-xs text-center">
                                {editMode ? t('panels.empty.editHint') : t('panels.empty.viewHint')}
                            </p>
                        )}
                    </div>
                ) : (
                    <div
                        // Remounting when the clones appear (first viewport measurement)
                        // renders the shifted transform directly instead of animating the
                        // track from its clone-less position.
                        key={smoothLoop ? 'looped' : 'plain'}
                        className="absolute inset-0 flex"
                        onTransitionEnd={(e) => {
                            // A finished wrap animation sits on a clone — snap (without
                            // animation) to the real slide the clone stands for.
                            if (!wrap || e.target !== e.currentTarget || e.propertyName !== 'transform') return;
                            finishWrap();
                        }}
                        style={{
                            transform: `translate3d(${translateX}px, 0, 0)`,
                            transition: drag || noAnim ? 'none' : 'transform 280ms ease-out',
                            width: `${(children.length + (smoothLoop ? 2 : 0)) * 100}%`,
                            // Keep the slide track promoted to its own compositor layer so
                            // each transition just moves an existing texture instead of
                            // re-rasterising every slide on each autoplay tick — the main
                            // source of jank on weaker tablets. backfaceVisibility nudges
                            // stubborn GPUs into actually creating the layer.
                            willChange: 'transform',
                            backfaceVisibility: 'hidden',
                        }}
                    >
                        {smoothLoop && renderSlide(children[children.length - 1], 'clone-last')}
                        {children.map((child) => renderSlide(child, child.id))}
                        {smoothLoop && renderSlide(children[0], 'clone-first')}
                    </div>
                )}

                {/* Arrows — also shown in editMode so user can navigate slides while editing */}
                {(editMode || showArrows) && canPrev && (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            prev();
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="nodrag absolute left-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full z-10"
                        style={{
                            background: 'color-mix(in srgb, var(--app-bg) 80%, transparent)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                        aria-label={t('panels.prev')}
                    >
                        <ChevronLeft size={16} />
                    </button>
                )}
                {(editMode || showArrows) && canNext && (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            next();
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="nodrag absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full z-10"
                        style={{
                            background: 'color-mix(in srgb, var(--app-bg) 80%, transparent)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                        aria-label={t('panels.next')}
                    >
                        <ChevronRight size={16} />
                    </button>
                )}
            </div>

            {/* Dots — clickable in both modes; nodrag so RGL doesn't swallow the click in editMode */}
            {(showDots || editMode) && children.length > 1 && (
                <div className="nodrag shrink-0 flex items-center justify-center gap-1.5 py-1.5">
                    {children.map((c, i) => (
                        <button
                            key={c.id}
                            onClick={(e) => {
                                e.stopPropagation();
                                setActive(i);
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className="nodrag rounded-full transition-all"
                            style={{
                                width: i === active ? 16 : 6,
                                height: 6,
                                background: i === active ? 'var(--accent)' : 'var(--app-border)',
                                cursor: 'pointer',
                            }}
                            aria-label={`${t('panels.slide')} ${i + 1}`}
                        />
                    ))}
                </div>
            )}

            {/* Edit-mode: Add-slide picker */}
            {editMode && <PanelsAddPanel onAdd={addSlide} />}
        </div>
    );
}

// Every widget type that can live on a slide: all manually-addable types
// (excludes 'wizard-only' types like calendar) except the panels widget itself,
// sorted alphabetically by their displayed label. Derived from the registry so
// new widgets show up automatically — and stay sorted — without touching this file.
const PANEL_WIDGET_TYPES: WidgetType[] = WIDGET_REGISTRY.filter(
    (m) => m.addMode !== 'wizard-only' && m.type !== 'panels' && !m.hidden,
)
    .slice()
    .sort((a, b) => a.shortLabel.localeCompare(b.shortLabel, 'de'))
    .map((m) => m.type);

// ── Add-slide panel ─────────────────────────────────────────────────────────
function PanelsAddPanel({ onAdd }: { onAdd: (type: WidgetType) => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);

    const types: WidgetType[] = PANEL_WIDGET_TYPES;

    if (!open) {
        return (
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    setOpen(true);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="nodrag shrink-0 mx-2 mb-2 mt-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs"
                style={{
                    background: 'var(--app-bg)',
                    color: 'var(--text-secondary)',
                    border: '1px dashed var(--app-border)',
                }}
            >
                <Plus size={12} />
                {t('panels.addSlide')}
            </button>
        );
    }

    return (
        <div
            className="nodrag shrink-0 mx-2 mb-2 mt-1 p-2 rounded-md"
            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
            onPointerDown={(e) => e.stopPropagation()}
        >
            <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('panels.pickWidget')}
                </span>
                <button
                    onClick={() => setOpen(false)}
                    className="text-[11px]"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    ×
                </button>
            </div>
            <div className="flex flex-wrap gap-1">
                {types.map((type) => {
                    const meta = WIDGET_BY_TYPE[type];
                    if (!meta) return null;
                    const Icon = meta.Icon;
                    return (
                        <button
                            key={type}
                            onClick={(e) => {
                                e.stopPropagation();
                                onAdd(type);
                                setOpen(false);
                            }}
                            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] hover:opacity-80"
                            style={{
                                background: 'var(--widget-bg)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--app-border)',
                            }}
                            title={meta.hint}
                        >
                            <Icon size={12} style={{ color: meta.color }} />
                            {meta.shortLabel}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
