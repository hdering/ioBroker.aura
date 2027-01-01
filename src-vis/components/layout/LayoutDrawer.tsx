import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Menu, X, LayoutDashboard, Lock, ChevronRight } from 'lucide-react';
import { useDashboardStore } from '../../store/dashboardStore';
import type { Section, Tab, LayoutMenuItem, DashboardLayout } from '../../store/dashboardStore';
import { useConfigStore } from '../../store/configStore';
import { ScrollRow } from './ScrollRow';
import { MenuItemView } from './MenuItemView';
import { useT } from '../../i18n';
import { isPinExempt, useAccessStore } from '../../store/accessStore';
import { hasPin, showsPinLock, sectionPinKey, tabPinKey, pendingPinTarget } from '../../utils/pinLock';
import { findLinkSource } from '../../utils/tabLink';
import { usePinStore } from '../../store/pinStore';
import type { AccessMe } from '../../utils/pinApi';
import { useBadges, useTabBadgeAggregate, type ResolvedBadge } from '../../hooks/useBadges';
import { Badge } from '../common/Badge';
import { BadgeOverlay } from '../widgets/BadgeOverlay';
import { useTabConditionStyle } from '../../hooks/useTabConditionStyle';
import type { BadgeCorner, BadgeSize } from '../../types';
import { NAV_ACTIVE, navIcon, navText } from '../../utils/navColors';
import { SECTION_DRAWER_OVERLAY_W } from '../../utils/menuItems';
import { AuraIcon } from '../common/AuraIcon';
import { elementFxStyle, navEffectClass, navEffectStyle } from '../../utils/condEffects';

export type LayoutDrawerSize = 'sm' | 'md' | 'lg';

interface LayoutDrawerProps {
    /** Currently active layout id (from URL or default). */
    activeLayoutId?: string;
    /** Currently active section id — the menu lists the sections of the active layout. */
    activeSectionId?: string;
    /** Currently active tab id (of the active section) — marks the tab sub-entry (#951). */
    activeTabId?: string;
    /**
     * Tabs as sub-entries under each section in the stacked menu (#951). A section's own
     * `settings.layoutDrawerTabs` wins. Ignored by the horizontal bar and with icon-only entries.
     */
    tabsMode?: 'off' | 'collapsible' | 'expanded';
    /** When true the trigger renders as a fixed floating button (used when header is hidden). */
    floating?: boolean;
    /** Hamburger size — controls icon and button dimensions. */
    size?: LayoutDrawerSize;
    /** Auto-hide button: only visible when pointer/touch is near the top edge. */
    autoHide?: boolean;
    /** Inline mode: render only the menu icon (no layout name) — used inside the TabBar. */
    iconOnly?: boolean;
    /** Show the menu title/header row. */
    showTitle?: boolean;
    /** Custom drawer header title; empty/undefined falls back to the localized default. */
    drawerTitle?: string;
    /** Click on the title (#922); undefined keeps it a plain label. Closes the overlay first. */
    onTitleClick?: () => void;
    /** How each entry in the drawer list is rendered. */
    entryStyle?: 'iconAndName' | 'iconOnly' | 'nameOnly' | 'bulletAndName';
    /** Selected-entry indicator style — mirrors the tab-bar indicator styles. */
    indicatorStyle?: 'text' | 'underline' | 'filled' | 'pills';
    /** Entry text font size in px. */
    fontSize?: number;
    /** Entry icon size in px. */
    iconSize?: number;
    /** 'overlay' = hamburger trigger + slide-in drawer; 'sidebar' = permanently docked left menu; 'bar' = permanently docked horizontal section bar. */
    variant?: 'overlay' | 'sidebar' | 'bar';
    /** For variant='bar': whether the bar sits above ('top') or below ('bottom') the dashboard — decides which edge carries the divider. */
    barPosition?: 'top' | 'bottom';
    /** For variant='bar': horizontal alignment of the section entries (mirrors the tab bar). */
    barAlignment?: 'left' | 'center' | 'right' | 'stretch';
    /** For variant='bar': hide the custom scroll indicator on mobile. */
    hideMobileScrollbar?: boolean;
    /** Width in px of the docked sidebar (variant='sidebar'). */
    width?: number;
    /** Docked sidebar: which screen edge it sits on — decides the edge carrying the divider. */
    side?: 'left' | 'right';
    /** Space in px between the layout list and the element directly above it (title / top items / top edge). */
    topOffset?: number;
    /** Space in px below the layout list (before the bottom items / bottom edge). */
    bottomOffset?: number;
    /** Extra space in px above the menu title row. */
    titleMarginTop?: number;
    /** Extra space in px below the menu title row. */
    titleMarginBottom?: number;
    /** Min height in px of each menu entry. */
    entryHeight?: number;
    /** Extra elements (clock/datapoint/text) rendered above/below the layout list. */
    items?: LayoutMenuItem[];
}

// Active-entry styling — mirrors TabBar's indicatorStyle. The vertical menu maps
// "underline" to a left accent bar (the natural equivalent for a stacked list).
function entryActiveStyle(
    isActive: boolean,
    style: NonNullable<LayoutDrawerProps['indicatorStyle']>,
): React.CSSProperties {
    if (!isActive) return { color: navText('var(--text-primary)'), borderLeft: '3px solid transparent' };
    switch (style) {
        case 'text':
            return { color: NAV_ACTIVE, borderLeft: '3px solid transparent' };
        case 'underline':
            return { color: NAV_ACTIVE, borderLeft: `3px solid ${NAV_ACTIVE}` };
        case 'pills':
            return {
                background: NAV_ACTIVE,
                color: '#fff',
                borderRadius: '0.5rem',
                borderLeft: '3px solid transparent',
            };
        case 'filled':
        default:
            // Subtle NEUTRAL elevated fill (not accent-tinted) with a rounded chip that
            // hugs the entry — the accent shows only in the bullet/icon. The overlay is
            // built from --text-primary so it adapts to light and dark themes.
            return {
                background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)',
                color: 'var(--text-primary)',
                borderRadius: '0.75rem',
                borderLeft: '3px solid transparent',
            };
    }
}

// Horizontal-bar variant of entryActiveStyle — mirrors the TabBar. "underline"
// maps to a bottom accent bar (the natural equivalent for a horizontal row).
function barEntryActiveStyle(
    isActive: boolean,
    style: NonNullable<LayoutDrawerProps['indicatorStyle']>,
): React.CSSProperties {
    if (!isActive) return { color: navText(), borderBottom: '2px solid transparent' };
    switch (style) {
        case 'text':
            return { color: NAV_ACTIVE, borderBottom: '2px solid transparent' };
        case 'underline':
            return { color: NAV_ACTIVE, borderBottom: `2px solid ${NAV_ACTIVE}` };
        case 'pills':
            return {
                background: NAV_ACTIVE,
                color: '#fff',
                borderRadius: '9999px',
                borderBottom: '2px solid transparent',
            };
        case 'filled':
        default:
            return {
                background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)',
                color: 'var(--text-primary)',
                borderRadius: '0.75rem',
                borderBottom: '2px solid transparent',
            };
    }
}

// ── Section conditions (#907) — the same rules a tab button takes ──────────────

type SectionCondition = ReturnType<typeof useTabConditionStyle>;

// Hooks need a component per entry, like TabBar's TabConditionWrapper.
function SectionConditionWrapper({
    section,
    children,
}: {
    section: Section;
    children: (result: SectionCondition) => React.ReactNode;
}) {
    const result = useTabConditionStyle(section.conditions);
    return <>{children(result)}</>;
}

/**
 * Lay a matching rule over an entry's indicator style. The entry styles above
 * resolve to concrete colours, so the rule replaces them here instead of through
 * var() fallbacks: text colours the label, the accent takes the place of the
 * active colour (underline, pill fill), the background tints any entry.
 */
function conditionEntryStyle(
    base: React.CSSProperties,
    isActive: boolean,
    style: NonNullable<LayoutDrawerProps['indicatorStyle']>,
    edge: 'borderLeft' | 'borderBottom',
    cond: SectionCondition,
): React.CSSProperties {
    const v = cond.cssVars;
    const out: React.CSSProperties = { ...base, ...(v as React.CSSProperties) };
    const accent = v['--tab-accent'];
    const text = v['--tab-text'];
    if (isActive && style === 'pills') {
        if (v['--tab-bg'] ?? accent) out.background = v['--tab-bg'] ?? accent;
        if (text) out.color = text;
    } else {
        if (isActive && accent) out.color = accent;
        else if (text) out.color = text;
        if (v['--tab-bg']) {
            out.background = v['--tab-bg'];
            out.borderRadius = base.borderRadius ?? '0.75rem';
        }
    }
    if (isActive && style === 'underline' && accent) out[edge] = `${edge === 'borderLeft' ? 3 : 2}px solid ${accent}`;
    if (v['--tab-border']) {
        out.boxShadow = `inset 0 0 0 1px ${v['--tab-border']}`;
        out.borderRadius = out.borderRadius ?? '0.75rem';
    }
    Object.assign(out, navEffectStyle(cond.effect, cond.effectSpeed));
    if (cond.disabled) out.opacity = 0.45;
    return out;
}

/**
 * Icon colour a matching rule asks for: its accent on every entry (also an inactive
 * one), else its text colour. On an active pill the accent already fills the entry,
 * so there the icon follows the text instead of vanishing into the fill.
 */
function conditionIconColor(
    isActive: boolean,
    style: NonNullable<LayoutDrawerProps['indicatorStyle']>,
    cond: SectionCondition,
): string | undefined {
    const v = cond.cssVars;
    if (isActive && style === 'pills') return v['--tab-text'];
    return v['--tab-accent'] ?? v['--tab-text'];
}

function conditionEntryClass(cond: SectionCondition): string {
    return [
        cond.bold ? 'aura-cond-bold' : '',
        cond.italic ? 'aura-cond-italic' : '',
        navEffectClass(cond.effect),
        cond.disabled ? 'aura-section-cond-disabled' : '',
    ]
        .filter(Boolean)
        .join(' ');
}

// Own badges + optional aggregate count (widgets with a visible badge across all
// of the section's tabs). The stacked menu has the width and shows them inline at
// the trailing edge; in the docked bar they sit on the entry's corners like on a
// tab button, so they never widen the entry and push the others out (#907).
function SectionBadges({ section, overlay = false }: { section: Section; overlay?: boolean }) {
    const own = useBadges(section.badges);
    const aggEnabled = section.badgeAggregate?.enabled ?? false;
    const allWidgets = useMemo(
        () => (aggEnabled ? section.tabs.flatMap((tab) => tab.widgets) : undefined),
        [aggEnabled, section.tabs],
    );
    const agg = useTabBadgeAggregate(allWidgets, section.badgeAggregate?.mode);

    const badges: ResolvedBadge[] = [...own];
    // A sum may legitimately be negative — see TabBadges.
    if (aggEnabled && agg.value !== 0) {
        badges.push({
            id: `__agg_${section.id}`,
            style: 'count',
            corner: (section.badgeAggregate?.corner as BadgeCorner) ?? 'top-right',
            color: section.badgeAggregate?.color,
            size: (section.badgeAggregate?.size as BadgeSize) ?? 'md',
            text: agg.text,
        });
    }
    if (!badges.length) return null;
    if (overlay) return <BadgeOverlay badges={badges} />;
    return (
        <span className="ml-auto shrink-0 flex items-center gap-1">
            {badges.map((b) => (
                <Badge key={b.id} style={b.style} size={b.size} color={b.color} text={b.text} icon={b.icon} />
            ))}
        </span>
    );
}

// ── Tab sub-entries (#951) ──────────────────────────────────────────────────────

/** Own badges + aggregate count of a tab, inline at the trailing edge like a section's. */
function DrawerTabBadges({ tab }: { tab: Tab }) {
    const own = useBadges(tab.badges);
    const aggEnabled = tab.badgeAggregate?.enabled ?? false;
    const agg = useTabBadgeAggregate(aggEnabled ? tab.widgets : undefined, tab.badgeAggregate?.mode);
    const badges: ResolvedBadge[] = [...own];
    if (aggEnabled && agg.value !== 0) {
        badges.push({
            id: `__agg_${tab.id}`,
            style: 'count',
            corner: (tab.badgeAggregate?.corner as BadgeCorner) ?? 'top-right',
            color: tab.badgeAggregate?.color,
            size: (tab.badgeAggregate?.size as BadgeSize) ?? 'sm',
            text: agg.text,
        });
    }
    if (!badges.length) return null;
    return (
        <span className="ml-auto shrink-0 flex items-center gap-1">
            {badges.map((b) => (
                <Badge key={b.id} style={b.style} size={b.size} color={b.color} text={b.text} icon={b.icon} />
            ))}
        </span>
    );
}

/**
 * Padlock on a tab sub-entry: the tab's own PIN, or for a linked tab its original's
 * (mirrors the tab bar). Inside a locked section the section's padlock already says
 * it, the tab stubs there carry no PIN of their own.
 */
function drawerTabLocked(
    layouts: DashboardLayout[],
    section: Section,
    tab: Tab,
    unlocked: Record<string, unknown>,
    viewer: AccessMe | null,
): boolean {
    const src = tab.link ? findLinkSource(layouts, tab.link) : undefined;
    if (src) {
        const gate = hasPin(src.section) ? src.section : hasPin(src.tab) ? src.tab : null;
        if (isPinExempt(viewer, gate?.pinCode)) return false; // opens by itself (#1100)
        return !!gate && showsPinLock(gate) && !!pendingPinTarget(src.section, src.tab, (k) => k in unlocked);
    }
    if (tab.accessLocked) return true;
    if (isPinExempt(viewer, tab.pinCode)) return false;
    return hasPin(tab) && showsPinLock(tab) && !(tabPinKey(section.id, tab.id) in unlocked);
}

function DrawerTabEntry({
    tab,
    isActive,
    locked,
    onSelect,
    indicatorStyle,
    fontSize,
    iconSize,
    height,
    showIcon,
}: {
    tab: Tab;
    isActive: boolean;
    locked: boolean;
    onSelect: () => void;
    indicatorStyle: NonNullable<LayoutDrawerProps['indicatorStyle']>;
    fontSize: number;
    iconSize: number;
    height: number;
    showIcon: boolean;
}) {
    const cond = useTabConditionStyle(tab.conditions);
    if (cond.hidden) return null;
    const condIcon = conditionIconColor(isActive, indicatorStyle, cond);
    return (
        <button
            type="button"
            data-aura-drawer-tab={tab.id}
            aria-current={isActive ? 'page' : undefined}
            aria-disabled={cond.disabled || undefined}
            onClick={() => {
                if (!cond.disabled) onSelect();
            }}
            className={`aura-drawer-tab relative w-full flex items-center gap-2 px-3 py-1 transition-colors hover:opacity-90 text-left ${conditionEntryClass(cond)}`}
            style={{
                minHeight: height,
                ...conditionEntryStyle(
                    entryActiveStyle(isActive, indicatorStyle),
                    isActive,
                    indicatorStyle,
                    'borderLeft',
                    cond,
                ),
            }}
        >
            {showIcon && tab.icon && (
                <span
                    data-aura-nav-icon="tab"
                    className="shrink-0 inline-flex items-center justify-center"
                    style={{
                        ...elementFxStyle(cond.parts.icon),
                        color:
                            condIcon ??
                            (isActive && indicatorStyle === 'pills'
                                ? 'currentColor'
                                : navIcon(isActive, isActive ? NAV_ACTIVE : navText())),
                    }}
                >
                    <AuraIcon icon={tab.icon} width={iconSize} height={iconSize} />
                </span>
            )}
            <span
                className={`truncate ${isActive ? 'font-semibold' : 'font-medium'}`}
                style={{ fontSize, ...elementFxStyle(cond.parts.title) }}
            >
                {tab.name}
            </span>
            {locked && (
                <Lock data-aura-pin-lock="tab" size={Math.round(fontSize * 0.85)} className="shrink-0 opacity-70" />
            )}
            <DrawerTabBadges tab={tab} />
        </button>
    );
}

function LayoutMenuItemView({ item, compact = false }: { item: LayoutMenuItem; compact?: boolean }) {
    return <MenuItemView item={item} variant={compact ? 'bar' : 'block'} />;
}

// Sizing scale for the trigger button. Icon + container scale together.
const SIZE_MAP: Record<
    LayoutDrawerSize,
    { icon: number; container: number; floatIcon: number; floatContainer: number }
> = {
    sm: { icon: 16, container: 28, floatIcon: 16, floatContainer: 36 },
    md: { icon: 20, container: 36, floatIcon: 18, floatContainer: 40 },
    lg: { icon: 26, container: 44, floatIcon: 24, floatContainer: 52 },
};

export function LayoutDrawer({
    activeLayoutId,
    activeSectionId,
    activeTabId,
    tabsMode = 'off',
    floating = false,
    size = 'md',
    autoHide = false,
    iconOnly = false,
    showTitle = true,
    drawerTitle,
    onTitleClick,
    entryStyle = 'iconAndName',
    indicatorStyle = 'filled',
    fontSize = 14,
    iconSize = 16,
    variant = 'overlay',
    barPosition = 'top',
    barAlignment = 'left',
    hideMobileScrollbar = false,
    width = 240,
    side = 'left',
    topOffset = 0,
    bottomOffset = 0,
    titleMarginTop = 0,
    titleMarginBottom = 0,
    entryHeight = 48,
    items = [],
}: LayoutDrawerProps) {
    const t = useT();
    const navigate = useNavigate();
    const layouts = useDashboardStore((s) => s.layouts);
    const [open, setOpen] = useState(false);
    const titleText = drawerTitle?.trim() || t('layoutDrawer.title');
    const titleNode = (cls: string) =>
        onTitleClick ? (
            <button
                type="button"
                onClick={() => {
                    setOpen(false);
                    onTitleClick();
                }}
                className={`${cls} text-left cursor-pointer`}
                style={{ color: 'var(--text-primary)' }}
                data-title-action=""
            >
                {titleText}
            </button>
        ) : (
            <span className={cls} style={{ color: 'var(--text-primary)' }}>
                {titleText}
            </span>
        );
    // Only floating trigger participates in auto-hide; inline header trigger is always visible.
    const [proximityVisible, setProximityVisible] = useState(!autoHide || !floating);

    // Mobile detection for the horizontal-bar variant — mirrors the tab bar so the
    // section bar forces left alignment + custom scroll indicator on small screens.
    const mobileBreakpoint = useConfigStore((s) => s.frontend.mobileBreakpoint ?? 600);
    const [isBarMobile, setIsBarMobile] = useState(() =>
        typeof window !== 'undefined' ? window.innerWidth < mobileBreakpoint : false,
    );
    useEffect(() => {
        const check = () => setIsBarMobile(window.innerWidth < mobileBreakpoint);
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
    }, [mobileBreakpoint]);

    // Auto-hide: show button when pointer is near the top edge of the viewport.
    // Touch: tap anywhere in the top 80px region also reveals it (for ~3s).
    useEffect(() => {
        if (!autoHide || !floating) {
            setProximityVisible(true);
            return;
        }
        setProximityVisible(false);

        let hideTimer: ReturnType<typeof setTimeout> | undefined;
        const showTransient = (ms: number) => {
            setProximityVisible(true);
            if (hideTimer) clearTimeout(hideTimer);
            hideTimer = setTimeout(() => setProximityVisible(false), ms);
        };

        const onMouseMove = (e: MouseEvent) => {
            if (e.clientY < 80 && e.clientX < 220) setProximityVisible(true);
            else setProximityVisible(false);
        };
        const onTouchStart = (e: TouchEvent) => {
            const touch = e.touches[0];
            if (touch && touch.clientY < 80) showTransient(3000);
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('touchstart', onTouchStart, { passive: true });
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('touchstart', onTouchStart);
            if (hideTimer) clearTimeout(hideTimer);
        };
    }, [autoHide, floating]);

    // Close drawer on Escape
    useEffect(() => {
        if (!open) return;
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setOpen(false);
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [open]);

    // Portal target: prefer the frontend container so the drawer inherits per-layout
    // theme CSS vars (otherwise vars scoped to [data-aura-app="frontend"] don't apply).
    // Resolved on every render, not once on mount: on the first render the container
    // is not committed to the DOM yet, and a memoised lookup then stuck on document.body
    // for good — the open drawer showed the global theme instead of the layout's (#1067).
    // The portal only exists while open, so the lookup is cheap.
    const portalTarget: HTMLElement =
        (document.querySelector('[data-aura-app="frontend"]') as HTMLElement | null) ?? document.body;

    const sz = SIZE_MAP[size];

    // Resolve active layout: prop > first layout (matches App.tsx default). The menu
    // lists the sections ("Bereiche") of this layout.
    const activeLayout = layouts.find((l) => l.id === activeLayoutId) ?? layouts[0];
    const sections = activeLayout?.sections ?? [];
    const activeSection = sections.find((sec) => sec.id === activeSectionId) ?? sections[0];
    // Padlock on every PIN-protected section that is still locked — the entry stays
    // clickable, it just leads to the unlock prompt instead of the content. Sections
    // with `pinHideLock` keep the gate but drop the badge (#692).
    const unlockedPins = usePinStore((s) => s.unlocked);
    const viewer = useAccessStore((s) => s.me);
    const sectionLocked = (section: Section): boolean =>
        section.accessLocked === true ||
        (hasPin(section) &&
            showsPinLock(section) &&
            !isPinExempt(viewer, section.pinCode) &&
            !(sectionPinKey(section.id) in unlockedPins));

    const goToSection = (section: Section) => {
        setOpen(false);
        if (!activeLayout) return;
        // The menu only shows with >1 section, so always encode the section segment.
        navigate(`/view/${activeLayout.slug}/s/${section.slug}`);
    };
    const goToTab = (section: Section, tab: Tab) => {
        setOpen(false);
        if (!activeLayout) return;
        navigate(`/view/${activeLayout.slug}/s/${section.slug}/tab/${tab.slug || tab.id}`);
    };

    // Tab sub-entries (#951). Folded state per section only once the viewer toggled it;
    // until then the active section is the open one.
    const [folds, setFolds] = useState<Record<string, boolean>>({});
    const tabsModeOf = (section: Section) =>
        entryStyle === 'iconOnly' ? 'off' : (section.settings?.layoutDrawerTabs ?? tabsMode);
    const subTabsOf = (section: Section): Tab[] =>
        tabsModeOf(section) === 'off' ? [] : section.tabs.filter((tb) => !tb.hidden);

    const showIcon = entryStyle === 'iconAndName' || entryStyle === 'iconOnly';
    const showName = entryStyle !== 'iconOnly';
    const showBullet = entryStyle === 'bulletAndName';
    const iconBox = iconSize + 16;

    // Shared section list — reused by the overlay drawer and the docked sidebar.
    // Container gets a little horizontal padding so the selected chip reads as inset.
    const visibleSections = sections.filter((sec) => !sec.hidden);
    const list = (
        <div
            className="flex-1 overflow-y-auto py-2 px-2"
            style={{ marginTop: topOffset || undefined, marginBottom: bottomOffset || undefined }}
        >
            {visibleSections.map((section) => (
                <SectionConditionWrapper key={section.id} section={section}>
                    {(cond) => {
                        const isActive = section.id === activeSection?.id;
                        if (cond.hidden) return null;
                        const condIcon = conditionIconColor(isActive, indicatorStyle, cond);
                        // Tab sub-entries (#951): only worth it from two visible tabs on.
                        const subTabs = subTabsOf(section);
                        const hasSubTabs = subTabs.length > 1;
                        const foldable = hasSubTabs && tabsModeOf(section) === 'collapsible';
                        const expanded =
                            hasSubTabs && (!foldable || (folds[section.id] ?? section.id === activeSection?.id));
                        // With its tabs open below, the active section only colours its text —
                        // the full indicator moves to the active tab, not twice in a row.
                        const sectionIndicator = isActive && expanded ? 'text' : indicatorStyle;
                        const sectionButton = (
                            <button
                                onClick={() => {
                                    if (!cond.disabled) goToSection(section);
                                }}
                                aria-disabled={cond.disabled || undefined}
                                aria-current={isActive ? 'page' : undefined}
                                data-aura-active={isActive || undefined}
                                title={entryStyle === 'iconOnly' ? section.name : undefined}
                                className={`relative w-full flex items-center gap-3 px-3 py-1.5 transition-colors hover:opacity-90 text-left ${entryStyle === 'iconOnly' ? 'justify-center' : ''} ${conditionEntryClass(cond)}`}
                                style={{
                                    minHeight: entryHeight,
                                    ...(foldable ? { paddingRight: 40 } : null),
                                    ...conditionEntryStyle(
                                        entryActiveStyle(isActive, sectionIndicator),
                                        isActive,
                                        sectionIndicator,
                                        'borderLeft',
                                        cond,
                                    ),
                                }}
                            >
                                {showBullet && (
                                    <span
                                        className="shrink-0 rounded-full"
                                        style={{
                                            width: 7,
                                            height: 7,
                                            background: isActive
                                                ? indicatorStyle === 'pills'
                                                    ? 'currentColor'
                                                    : NAV_ACTIVE
                                                : navText(),
                                        }}
                                    />
                                )}
                                {showIcon && (
                                    <span
                                        data-aura-nav-icon="section"
                                        className="rounded-lg flex items-center justify-center shrink-0"
                                        style={{
                                            ...elementFxStyle(cond.parts.icon),
                                            width: iconBox,
                                            height: iconBox,
                                            background: isActive
                                                ? `color-mix(in srgb, ${NAV_ACTIVE} 13%, transparent)`
                                                : 'var(--app-bg)',
                                            color: condIcon ?? navIcon(isActive, isActive ? NAV_ACTIVE : navText()),
                                        }}
                                    >
                                        {section.icon ? (
                                            <AuraIcon icon={section.icon} width={iconSize} height={iconSize} />
                                        ) : (
                                            <LayoutDashboard size={iconSize} />
                                        )}
                                    </span>
                                )}
                                {showName && (
                                    <span
                                        className={`truncate ${isActive ? 'font-semibold' : 'font-medium'}`}
                                        style={{ fontSize, ...elementFxStyle(cond.parts.title) }}
                                    >
                                        {section.name}
                                    </span>
                                )}
                                {sectionLocked(section) && (
                                    <Lock
                                        data-aura-pin-lock="section"
                                        size={Math.round(fontSize * 0.85)}
                                        className="shrink-0 opacity-70"
                                    />
                                )}
                                <SectionBadges section={section} />
                            </button>
                        );
                        if (!hasSubTabs) return sectionButton;
                        const tabIndent = showIcon ? iconBox + 12 : showBullet ? 19 : 12;
                        return (
                            <div className="aura-drawer-section relative" data-aura-drawer-section={section.id}>
                                {sectionButton}
                                {foldable && (
                                    <button
                                        type="button"
                                        data-aura-drawer-fold={section.id}
                                        aria-expanded={expanded}
                                        aria-label={t(
                                            expanded ? 'layoutDrawer.collapseTabs' : 'layoutDrawer.expandTabs',
                                        )}
                                        title={t(expanded ? 'layoutDrawer.collapseTabs' : 'layoutDrawer.expandTabs')}
                                        onClick={() => setFolds((f) => ({ ...f, [section.id]: !expanded }))}
                                        className="absolute right-1.5 w-8 h-8 flex items-center justify-center rounded-lg hover:opacity-70"
                                        style={{
                                            top: entryHeight / 2,
                                            transform: 'translateY(-50%)',
                                            color: navText('var(--text-secondary)'),
                                        }}
                                    >
                                        <ChevronRight
                                            size={Math.max(14, Math.round(fontSize * 1.05))}
                                            style={{
                                                transform: expanded ? 'rotate(90deg)' : undefined,
                                                transition: 'transform 150ms ease',
                                            }}
                                        />
                                    </button>
                                )}
                                {expanded && (
                                    <div
                                        className="aura-drawer-tabs flex flex-col gap-0.5 py-0.5"
                                        style={{ marginLeft: tabIndent }}
                                    >
                                        {subTabs.map((tab) => (
                                            <DrawerTabEntry
                                                key={tab.id}
                                                tab={tab}
                                                isActive={isActive && tab.id === activeTabId}
                                                locked={
                                                    !sectionLocked(section) &&
                                                    drawerTabLocked(layouts, section, tab, unlockedPins, viewer)
                                                }
                                                onSelect={() => {
                                                    if (!cond.disabled) goToTab(section, tab);
                                                }}
                                                indicatorStyle={indicatorStyle}
                                                fontSize={Math.max(10, fontSize - 1)}
                                                iconSize={Math.max(12, iconSize - 2)}
                                                height={Math.max(28, Math.round(entryHeight * 0.75))}
                                                showIcon={showIcon}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    }}
                </SectionConditionWrapper>
            ))}
        </div>
    );

    // Extra items rendered above (top) / below (bottom) the list. `list` is flex-1,
    // so the bottom group is naturally pushed to the bottom edge (footer).
    const renderItemGroup = (pos: 'top' | 'bottom') => {
        const groupItems = items.filter((i) => i.position === pos);
        if (groupItems.length === 0) return null;
        return (
            <div
                className={`px-4 py-3 space-y-2 shrink-0 ${pos === 'top' ? 'border-b' : 'border-t'}`}
                style={{ borderColor: 'var(--app-border)' }}
            >
                {groupItems.map((it) => (
                    <div
                        key={it.id}
                        style={{
                            marginTop: it.marginTop || undefined,
                            marginBottom: it.marginBottom || undefined,
                            // Left stays the plain block flow it always was; center / right
                            // shrink the element to its content and push it across.
                            ...(it.align === 'center' || it.align === 'right'
                                ? {
                                      display: 'flex',
                                      flexDirection: 'column',
                                      alignItems: it.align === 'center' ? 'center' : 'flex-end',
                                      textAlign: it.align,
                                  }
                                : undefined),
                        }}
                    >
                        <LayoutMenuItemView item={it} />
                    </div>
                ))}
            </div>
        );
    };

    // Docked horizontal bar: always visible section row above / below the dashboard,
    // mirroring the tab bar (scroll behaviour, alignment, hide-mobile-scrollbar). No
    // overlay/trigger, no portal. Extra items render inline at the leading (top-position)
    // / trailing (bottom-position) edge; sections sit in the aligned zone.
    if (variant === 'bar') {
        const leadItems = items.filter((i) => i.position === 'top');
        const trailItems = items.filter((i) => i.position === 'bottom');
        // Honour the configured alignment on every viewport — the grid zones + ScrollRow
        // handle narrow screens, so mobile no longer forces left (which ignored center/right).
        const alignment = barAlignment;
        const hasExtras = leadItems.length > 0 || trailItems.length > 0;
        const needsGrid = hasExtras || alignment !== 'left';

        const divider = <div className="w-px self-stretch mx-1 shrink-0" style={{ background: 'var(--app-border)' }} />;
        // Own gap-2 row, same spacing as the header slots — the bar's gap-1 is sized for
        // the section buttons and left neighbouring values touching (forum #1361807).
        const renderBarItems = (group: LayoutMenuItem[]) =>
            group.length > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                    {group.map((it) => (
                        <div key={it.id} className="shrink-0 flex items-center">
                            <LayoutMenuItemView item={it} compact />
                        </div>
                    ))}
                </div>
            );
        const sectionButtons = visibleSections.map((section) => (
            <SectionConditionWrapper key={section.id} section={section}>
                {(cond) => {
                    const isActive = section.id === activeSection?.id;
                    if (cond.hidden) return null;
                    const condIcon = conditionIconColor(isActive, indicatorStyle, cond);
                    return (
                        <button
                            onClick={() => {
                                if (!cond.disabled) goToSection(section);
                            }}
                            aria-disabled={cond.disabled || undefined}
                            aria-current={isActive ? 'page' : undefined}
                            data-aura-active={isActive || undefined}
                            title={entryStyle === 'iconOnly' ? section.name : undefined}
                            className={`relative flex items-center gap-2 whitespace-nowrap transition-colors hover:opacity-90 ${
                                entryStyle === 'iconOnly' ? 'justify-center px-2.5' : 'px-3'
                            } ${indicatorStyle === 'underline' ? 'py-2.5' : 'py-1.5'} ${conditionEntryClass(cond)}`}
                            style={conditionEntryStyle(
                                barEntryActiveStyle(isActive, indicatorStyle),
                                isActive,
                                indicatorStyle,
                                'borderBottom',
                                cond,
                            )}
                        >
                            {showBullet && (
                                <span
                                    className="shrink-0 rounded-full"
                                    style={{
                                        width: 7,
                                        height: 7,
                                        background: isActive
                                            ? indicatorStyle === 'pills'
                                                ? 'currentColor'
                                                : NAV_ACTIVE
                                            : navText(),
                                    }}
                                />
                            )}
                            {showIcon && (
                                <span
                                    data-aura-nav-icon="section"
                                    className="shrink-0 inline-flex items-center justify-center"
                                    style={{ ...elementFxStyle(cond.parts.icon), color: condIcon ?? navIcon(isActive) }}
                                >
                                    {section.icon ? (
                                        <AuraIcon icon={section.icon} width={iconSize} height={iconSize} />
                                    ) : (
                                        <LayoutDashboard size={iconSize} />
                                    )}
                                </span>
                            )}
                            {showName && (
                                <span
                                    className={`truncate ${isActive ? 'font-semibold' : 'font-medium'}`}
                                    style={{ fontSize, ...elementFxStyle(cond.parts.title) }}
                                >
                                    {section.name}
                                </span>
                            )}
                            {sectionLocked(section) && (
                                <Lock
                                    data-aura-pin-lock="section"
                                    size={Math.round(fontSize * 0.85)}
                                    className="shrink-0 opacity-70"
                                />
                            )}
                            <SectionBadges section={section} overlay />
                        </button>
                    );
                }}
            </SectionConditionWrapper>
        ));

        const containerStyle: React.CSSProperties = {
            background: 'var(--nav-bg, var(--app-surface))',
            // Divider faces the dashboard (same rule as the tab bar): below the bar at the
            // top, above the bar as a footer — so a footer bar keeps its subtle separating
            // line instead of losing it to the invisible screen edge.
            [barPosition === 'bottom' ? 'borderTop' : 'borderBottom']: '1px solid var(--app-border)',
            // Own stacking context above the dashboard grid (z-index:10) so section
            // badges overflowing the bar aren't hidden by opaque widgets below it.
            position: 'relative',
            zIndex: 20,
            // Same token as the tab bar, so both bars lift together (#640).
            boxShadow: 'var(--nav-shadow, none)',
            minHeight: entryHeight,
        };
        const ariaLabel = drawerTitle?.trim() || t('layoutDrawer.title');

        // Alignment 'stretch': the section entries share the whole bar width in equal parts
        // (#661). Same shape as the tab bar — extra items keep their natural width at the
        // edges, `.aura-nav-stretch` (index.css) spreads the entries in between. Nothing
        // scrolls here, the entries shrink instead.
        if (alignment === 'stretch') {
            return (
                <nav
                    className="aura-section-bar shrink-0 flex items-center"
                    style={containerStyle}
                    aria-label={ariaLabel}
                >
                    {leadItems.length > 0 && (
                        <div className="flex items-center gap-1 pl-2 shrink-0">{renderBarItems(leadItems)}</div>
                    )}
                    <div className="aura-nav-stretch flex items-center gap-1 flex-1 min-w-0 px-2">{sectionButtons}</div>
                    {trailItems.length > 0 && (
                        <div className="flex items-center gap-1 pr-2 shrink-0">{renderBarItems(trailItems)}</div>
                    )}
                </nav>
            );
        }

        if (needsGrid) {
            // Only centred sections need the symmetric `1fr auto 1fr` split, so they sit in
            // the middle of the bar. Left/right: the zone holding the sections takes all the
            // free width and the extra items keep their natural width — a half-and-half split
            // cut the section list off at the middle of the bar although there was room up
            // to the clock (#1069). The extra items may still shrink and scroll (min 0).
            const gridTemplateColumns =
                alignment === 'center'
                    ? 'minmax(0, 1fr) minmax(0, max-content) minmax(0, 1fr)'
                    : alignment === 'right'
                      ? 'minmax(0, max-content) minmax(0, 1fr)'
                      : 'minmax(0, 1fr) minmax(0, max-content)';
            return (
                <nav
                    className="aura-section-bar shrink-0"
                    style={{
                        ...containerStyle,
                        display: 'grid',
                        gridTemplateColumns,
                        alignItems: 'stretch',
                    }}
                    aria-label={ariaLabel}
                >
                    {/* Zone 1: leading items + sections when alignment=left */}
                    <ScrollRow
                        isMobile={isBarMobile}
                        hideIndicator={hideMobileScrollbar}
                        activeKey={activeSection?.id}
                        outerClassName="min-w-0"
                        scrollClassName="flex items-center w-full"
                    >
                        <div className="flex items-center gap-1 px-2">
                            {renderBarItems(leadItems)}
                            {alignment === 'left' && leadItems.length > 0 && divider}
                            {alignment === 'left' && sectionButtons}
                        </div>
                    </ScrollRow>

                    {/* Zone 2: sections when alignment=center (only rendered then) */}
                    {alignment === 'center' && (
                        <ScrollRow
                            isMobile={isBarMobile}
                            hideIndicator={hideMobileScrollbar}
                            activeKey={activeSection?.id}
                            scrollClassName="flex items-center justify-center w-full"
                        >
                            <div className="flex items-center gap-1 px-2">{sectionButtons}</div>
                        </ScrollRow>
                    )}

                    {/* Zone 3: sections when alignment=right + trailing items */}
                    <ScrollRow
                        isMobile={isBarMobile}
                        hideIndicator={hideMobileScrollbar}
                        activeKey={activeSection?.id}
                        outerClassName="min-w-0"
                        scrollClassName="flex items-center justify-end w-full"
                    >
                        <div className="flex items-center gap-1 px-2">
                            {alignment === 'right' && sectionButtons}
                            {alignment === 'right' && trailItems.length > 0 && divider}
                            {renderBarItems(trailItems)}
                        </div>
                    </ScrollRow>
                </nav>
            );
        }

        // Simple layout: alignment=left, no extra items.
        return (
            <nav className="aura-section-bar shrink-0 flex" style={containerStyle} aria-label={ariaLabel}>
                <ScrollRow
                    isMobile={isBarMobile}
                    hideIndicator={hideMobileScrollbar}
                    activeKey={activeSection?.id}
                    outerClassName="flex-1 min-w-0"
                    scrollClassName="flex items-center w-full"
                >
                    <div className="flex items-center gap-1 px-2">{sectionButtons}</div>
                </ScrollRow>
            </nav>
        );
    }

    // Docked sidebar: always visible, no overlay/trigger, no portal.
    if (variant === 'sidebar') {
        return (
            <aside
                className="h-full flex flex-col shrink-0 overflow-hidden"
                style={{
                    width,
                    // Same token as the section and tab bars, so "Navigation → background"
                    // reaches the docked drawer too (#814).
                    background: 'var(--nav-bg, var(--app-surface))',
                    ...(side === 'right'
                        ? { borderLeft: '1px solid var(--app-border)' }
                        : { borderRight: '1px solid var(--app-border)' }),
                }}
            >
                {showTitle && entryStyle !== 'iconOnly' && (
                    <div
                        className="flex items-center px-4 py-3 shrink-0"
                        style={{
                            borderBottom: '1px solid var(--app-border)',
                            marginTop: titleMarginTop || undefined,
                            marginBottom: titleMarginBottom || undefined,
                        }}
                    >
                        {titleNode('text-sm font-semibold truncate')}
                    </div>
                )}
                {renderItemGroup('top')}
                {list}
                {renderItemGroup('bottom')}
            </aside>
        );
    }

    const trigger = (
        <button
            onClick={() => setOpen(true)}
            className={
                floating
                    ? 'fixed top-3 left-3 z-40 flex items-center justify-center rounded-full shadow-lg transition-opacity duration-300'
                    : 'flex items-center gap-2 px-2 py-1 rounded-lg hover:opacity-80 transition-opacity'
            }
            style={
                floating
                    ? {
                          width: sz.floatContainer,
                          height: sz.floatContainer,
                          background: 'var(--app-surface)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--app-border)',
                          opacity: proximityVisible ? 1 : 0,
                          pointerEvents: proximityVisible ? 'auto' : 'none',
                      }
                    : { height: sz.container, color: 'var(--text-primary)' }
            }
            title={t('layoutDrawer.open')}
            aria-label={t('layoutDrawer.open')}
        >
            <Menu size={floating ? sz.floatIcon : sz.icon} />
            {!floating && !iconOnly && activeLayout && (
                <span className="text-sm font-medium truncate max-w-[160px]" style={{ color: 'var(--text-primary)' }}>
                    {activeLayout.name}
                </span>
            )}
        </button>
    );

    // Stacking: above the page chrome (bars z-20, banners z-50) but BELOW the overlays a
    // widget inside the drawer can open — click popup (z-300), confirm (z-400), fullscreen
    // (z-900). Those overlays live in the widget, so closing the drawer would unmount them;
    // they have to land on top of the still-open drawer instead.
    const drawer = open
        ? createPortal(
              <>
                  <div
                      className="fixed inset-0 z-[250]"
                      style={{ background: 'rgba(0,0,0,0.45)' }}
                      onClick={() => setOpen(false)}
                  />
                  <aside
                      className="fixed top-0 left-0 z-[251] h-full flex flex-col"
                      style={{
                          width: `min(${SECTION_DRAWER_OVERLAY_W}px, 85vw)`,
                          // The drawer lies over the dashboard, so it needs a closed ground:
                          // glass themes paint --app-surface nearly transparent, and the
                          // tabs and widgets behind showed straight through the entries
                          // (#814). The page background goes underneath, the navigation
                          // colour (same token as the section and tab bars) on top.
                          background: 'var(--app-bg)',
                          borderRight: '1px solid var(--app-border)',
                          boxShadow: '0 0 30px rgba(0,0,0,0.3)',
                          animation: 'auraDrawerIn 220ms ease-out',
                      }}
                  >
                      <div
                          aria-hidden
                          className="absolute inset-0 pointer-events-none"
                          style={{ zIndex: -1, background: 'var(--nav-bg, var(--app-surface))' }}
                      />
                      <div
                          className="flex items-center justify-between px-4 py-3 shrink-0"
                          style={{
                              borderBottom: '1px solid var(--app-border)',
                              marginTop: titleMarginTop || undefined,
                              marginBottom: titleMarginBottom || undefined,
                          }}
                      >
                          {showTitle ? titleNode('text-sm font-semibold') : <span />}
                          <button
                              onClick={() => setOpen(false)}
                              className="w-7 h-7 flex items-center justify-center rounded-lg hover:opacity-80"
                              style={{ color: 'var(--text-secondary)' }}
                              aria-label={t('common.close')}
                          >
                              <X size={15} />
                          </button>
                      </div>

                      {renderItemGroup('top')}
                      {list}
                      {renderItemGroup('bottom')}
                  </aside>
                  <style>{`@keyframes auraDrawerIn { from { transform: translateX(-100%); } to { transform: translateX(0); } }`}</style>
              </>,
              portalTarget,
          )
        : null;

    return (
        <>
            {trigger}
            {drawer}
        </>
    );
}
