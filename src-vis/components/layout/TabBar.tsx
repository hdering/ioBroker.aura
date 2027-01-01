import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Settings, X, GripVertical, ChevronDown, ChevronRight, Download, Upload, Lock } from 'lucide-react';
import {
    useDashboardStore,
    useActiveLayout,
    useActiveSection,
    resolveTabBarSettings,
} from '../../store/dashboardStore';
import type { Tab, TabBarItem, TabBarSettings, DashboardLayout } from '../../store/dashboardStore';
import { exportTab, importTab } from '../../utils/widgetExportImport';
import { ExportAnonymizeDialog } from '../config/ExportAnonymizeDialog';
import { useConfigStore } from '../../store/configStore';
import { IconPickerModal } from '../config/IconPickerModal';
import { NAV_ACTIVE, navIcon, navText } from '../../utils/navColors';
import { useT } from '../../i18n';
import { tabBarShowsOnOwn, visibleTabCount } from '../../utils/tabBarVisible';
import { isPinExempt, useAccessStore } from '../../store/accessStore';
import { hasPin, pendingPinTarget, showsPinLock, tabPinKey } from '../../utils/pinLock';
import { findLinkSource } from '../../utils/tabLink';
import { usePinStore } from '../../store/pinStore';
import { useTabConditionStyle } from '../../hooks/useTabConditionStyle';
import { useBadges, useTabBadgeAggregate } from '../../hooks/useBadges';
import { ConditionEditor } from '../config/ConditionEditor';
import { BadgeAggregateFields, BadgeEditor } from '../config/BadgeEditor';
import { ScrollRow } from './ScrollRow';
import { MenuItemView } from './MenuItemView';
import { BadgeOverlay } from '../widgets/BadgeOverlay';
import type { BadgeCorner, BadgeSize } from '../../types';
import type { ResolvedBadge } from '../../hooks/useBadges';
import { AuraIcon } from '../common/AuraIcon';
import { ResizablePopover, usePanelWidth } from '../common/ResizablePopover';
import { elementFxStyle, navEffectClass, navEffectStyle } from '../../utils/condEffects';

interface TabBarProps {
    readonly?: boolean;
    viewTabs?: Tab[];
    viewActiveTabId?: string;
    onViewTabClick?: (tab: Tab) => void;
    layoutUrlBase?: string;
    layoutId?: string;
    /** Active section id — the tab bar renders the tabs of this section. */
    sectionId?: string;
    /** Optional leading slot rendered before any left items / tabs (used for inline LayoutDrawer). */
    headerSlot?: React.ReactNode;
    /** Keep headerSlot fixed at the bar's leading edge instead of scrolling with the tabs. */
    pinHeaderSlot?: boolean;
}

const iCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const iSty = { background: 'var(--app-bg)', color: 'var(--text-primary)', border: '1px solid var(--app-border)' };

const FONT_SIZE_MAP: Record<string, string> = {
    sm: '0.75rem',
    md: '0.875rem',
    lg: '1rem',
};

function resolveTabBarFontSize(fs: TabBarSettings['fontSize']): string {
    if (typeof fs === 'number') return `${fs}px`;
    return FONT_SIZE_MAP[fs ?? 'md'];
}

// ── Item renderers ────────────────────────────────────────────

// Clock / datapoint / text / widget all render through the shared MenuItemView,
// which the header and the section menu use too.
function renderTabBarItem(item: TabBarItem) {
    return (
        <div key={item.id} className="shrink-0 flex items-center">
            <MenuItemView item={item} variant="bar" />
        </div>
    );
}

// Own gap-2 row, same spacing as the header slots — the bar's gap-1 is sized for the
// tabs and left neighbouring values touching (forum #1361807).
function renderTabBarItems(items: TabBarItem[]) {
    if (items.length === 0) return null;
    return <div className="flex items-center gap-2 shrink-0">{items.map(renderTabBarItem)}</div>;
}

// ── Computed tab styles based on indicatorStyle ────────────────────────────────
// Uses var(--tab-*) with fallbacks so condition CSS vars can override per-tab.

// Which edge the underline indicator sits on. `auto` follows the bar: a footer bar
// marks the active tab above the icon (the line faces the dashboard), a header bar
// below it — the classic look.
function indicatorSide(settings: TabBarSettings | undefined): 'top' | 'bottom' {
    const side = settings?.indicatorSide ?? 'auto';
    if (side !== 'auto') return side;
    return settings?.position === 'bottom' ? 'top' : 'bottom';
}

function tabStyle(isActive: boolean, settings: TabBarSettings | undefined): React.CSSProperties {
    const style = settings?.indicatorStyle ?? 'underline';
    const activeClr = settings?.activeColor ?? NAV_ACTIVE;
    const inactiveClr = settings?.inactiveColor ?? navText();

    if (style === 'pills') {
        return {
            background: isActive ? `var(--tab-bg, ${activeClr})` : 'var(--tab-bg, transparent)',
            color: isActive ? 'var(--tab-text, #fff)' : `var(--tab-text, ${inactiveClr})`,
            borderRadius: '9999px',
            padding: '4px 12px',
            borderBottom: 'none',
        };
    }

    if (style === 'filled') {
        return {
            background: isActive
                ? `var(--tab-bg, color-mix(in srgb, ${activeClr} 15%, transparent))`
                : 'var(--tab-bg, transparent)',
            color: isActive ? `var(--tab-text, ${activeClr})` : `var(--tab-text, ${inactiveClr})`,
            borderRadius: '8px',
            borderBottom: 'none',
        };
    }

    if (style === 'text') {
        // Colored text only — no underline, no background.
        return {
            color: isActive ? `var(--tab-accent, ${activeClr})` : `var(--tab-text, ${inactiveClr})`,
            borderBottom: 'none',
        };
    }

    // underline (default) — the border class picks the edge, this only colours it
    return {
        [indicatorSide(settings) === 'top' ? 'borderTopColor' : 'borderBottomColor']: isActive
            ? `var(--tab-accent, ${activeClr})`
            : 'transparent',
        color: isActive ? `var(--tab-accent, ${activeClr})` : `var(--tab-text, ${inactiveClr})`,
    };
}

// ── Tab condition wrapper — allows useTabConditionStyle per tab ────────────────

function TabConditionWrapper({
    tab,
    children,
}: {
    tab: Tab;
    children: (result: ReturnType<typeof useTabConditionStyle>) => React.ReactNode;
}) {
    const result = useTabConditionStyle(tab.conditions);
    return <>{children(result)}</>;
}

// ── Tab badges — own badges + optional aggregate count of child widgets ────────

function TabBadges({ tab }: { tab: Tab }) {
    const own = useBadges(tab.badges);
    const aggEnabled = tab.badgeAggregate?.enabled ?? false;
    const agg = useTabBadgeAggregate(aggEnabled ? tab.widgets : undefined, tab.badgeAggregate?.mode);

    const badges: ResolvedBadge[] = [...own];
    // A sum may legitimately be negative (grid feed-in), so "nothing to say" is a
    // zero, not "not positive".
    if (aggEnabled && agg.value !== 0) {
        badges.push({
            id: `__agg_${tab.id}`,
            style: 'count',
            corner: (tab.badgeAggregate?.corner as BadgeCorner) ?? 'top-right',
            color: tab.badgeAggregate?.color,
            size: (tab.badgeAggregate?.size as BadgeSize) ?? 'md',
            text: agg.text,
        });
    }
    return <BadgeOverlay badges={badges} />;
}

// ── Main component ─────────────────────────────────────────────────────────────

export function TabBar({
    readonly = false,
    viewTabs,
    viewActiveTabId,
    onViewTabClick,
    layoutUrlBase = '',
    layoutId,
    sectionId,
    headerSlot,
    pinHeaderSlot = false,
}: TabBarProps) {
    const t = useT();
    const activeLayout = useActiveLayout();
    const activeSection = useActiveSection();
    const specificLayout = useDashboardStore((s) =>
        layoutId ? (s.layouts.find((l) => l.id === layoutId) ?? null) : null,
    ) as DashboardLayout | null;
    const layout = specificLayout ?? activeLayout;
    // Resolve the section whose tabs + tab-bar settings this bar renders.
    const specificSection = sectionId ? (layout.sections.find((sec) => sec.id === sectionId) ?? null) : null;
    const section =
        specificSection ??
        (specificLayout
            ? (specificLayout.sections.find((sec) => sec.id === specificLayout.activeSectionId) ??
              specificLayout.sections[0])
            : activeSection);
    const { setActiveTab, addTab, addTabFromImport, removeTab, renameTab, updateTab, reorderTabs, editMode } =
        useDashboardStore();

    const tabs = viewTabs ?? section.tabs;
    const activeTabId = viewActiveTabId ?? section.activeTabId;
    // A PIN-protected tab wears a padlock until it was unlocked, so the viewer sees
    // why the tab does not simply open. In the editor the padlock always shows.
    // `pinHideLock` drops the badge for viewers only (#692) - in the editor it has to
    // stay, otherwise a protected tab looks exactly like a free one while editing.
    const unlockedPins = usePinStore((s) => s.unlocked);
    const allLayouts = useDashboardStore((s) => s.layouts);
    const viewer = useAccessStore((s) => s.me);
    const tabLocked = (tab: Tab): boolean => {
        // Shown with a padlock, no permission (#1091).
        if (tab.accessLocked) return true;
        // A linked tab (#896) is locked by its original's section or tab PIN.
        const src = tab.link ? findLinkSource(allLayouts, tab.link) : undefined;
        if (src) {
            const gate = hasPin(src.section) ? src.section : hasPin(src.tab) ? src.tab : null;
            if (!gate) return false;
            if (!readonly) return true;
            if (isPinExempt(viewer, gate.pinCode)) return false; // opens by itself (#1100)
            return showsPinLock(gate) && !!pendingPinTarget(src.section, src.tab, (k) => k in unlockedPins);
        }
        if (readonly && isPinExempt(viewer, tab.pinCode)) return false;
        return hasPin(tab) && (!readonly || (showsPinLock(tab) && !(tabPinKey(section.id, tab.id) in unlockedPins)));
    };
    const globalTabBar = useConfigStore((s) => s.frontend.tabBar);
    // Tab-bar settings cascade global → layout → section (section wins).
    const tbSettings = resolveTabBarSettings(
        resolveTabBarSettings(globalTabBar, layout.settings?.tabBar),
        section.settings?.tabBar,
    );
    const items = tbSettings?.items ?? [];

    const leftItems = items.filter((i) => i.position === 'left');
    const centerItems = items.filter((i) => i.position === 'center');
    const rightItems = items.filter((i) => i.position === 'right');
    const hasExtras = centerItems.length > 0 || rightItems.length > 0;

    const mobileBreakpoint = useConfigStore((s) => s.frontend.mobileBreakpoint ?? 600);
    const [isMobile, setIsMobile] = useState(() => window.innerWidth < mobileBreakpoint);
    useEffect(() => {
        const check = () => setIsMobile(window.innerWidth < mobileBreakpoint);
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
    }, [mobileBreakpoint]);

    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const navigate = useNavigate();

    const [settingsTabId, setSettingsTabId] = useState<string | null>(null);
    const [showTabExport, setShowTabExport] = useState(false);
    const [panelPos, setPanelPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
    const [conditionsOpen, setConditionsOpen] = useState(false);
    const [badgesOpen, setBadgesOpen] = useState(false);
    const tabPanel = usePanelWidth('frontend-tab', conditionsOpen || badgesOpen ? 600 : 256);
    const [iconPickerTabId, setIconPickerTabId] = useState<string | null>(null);
    const settingsBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

    const [dragIdx, setDragIdx] = useState<number | null>(null);
    const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

    const importTabRef = useRef<HTMLInputElement>(null);
    const handleImportTab = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                try {
                    const raw = JSON.parse(String(ev.target?.result ?? ''));
                    const tabData = importTab(raw);
                    if (!tabData) {
                        alert(t('tabBar.importInvalidFile'));
                        return;
                    }
                    addTabFromImport(tabData);
                } catch {
                    alert(t('tabBar.importInvalidFile'));
                }
                if (importTabRef.current) importTabRef.current.value = '';
            };
            reader.readAsText(file);
        },
        [addTabFromImport, t],
    );

    useEffect(() => {
        if (editingId && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [editingId]);

    useEffect(() => {
        if (!editMode) setSettingsTabId(null);
    }, [editMode]);

    useEffect(() => {
        setConditionsOpen(false);
    }, [settingsTabId]);

    const commitRename = () => {
        if (editingId && editingName.trim()) renameTab(editingId, editingName.trim());
        setEditingId(null);
    };

    const handleTabClick = (tabId: string) => {
        if (readonly) {
            const tab = tabs.find((t) => t.id === tabId);
            if (!tab) return;
            if (onViewTabClick) {
                onViewTabClick(tab);
            } else {
                navigate(`${layoutUrlBase}/tab/${tab.slug ?? tab.id}`);
            }
        } else {
            setActiveTab(tabId);
        }
    };

    const openSettings = (tabId: string) => {
        const btn = settingsBtnRefs.current.get(tabId);
        if (!btn) return;
        const rect = btn.getBoundingClientRect();
        setPanelPos({ top: rect.bottom + 6, left: rect.left });
        setSettingsTabId((prev) => (prev === tabId ? null : tabId));
    };

    // Hide the bar only when there is genuinely nothing to show: a single tab and
    // no extra items. Tab-bar items (clock / datapoint / text) — global, layout or
    // section scope — must render even when the section has just one tab, and so
    // must an injected headerSlot (the section-menu hamburger placed in the bar).
    // Switched off by the user (#910): gone in the frontend, injected slot or not —
    // App moves the section-menu hamburger elsewhere in that case.
    if (readonly && tbSettings?.hidden) return null;
    if (readonly && !headerSlot && !tabBarShowsOnOwn(visibleTabCount(tabs), tbSettings)) return null;

    const settingsTab = tabs.find((t) => t.id === settingsTabId);

    // ── Container style ──────────────────────────────────────────────────────────
    const barHeight = tbSettings?.height;
    const barBg = tbSettings?.background ?? 'var(--nav-bg, var(--app-surface))';
    const tabIconSize = tbSettings?.iconSize ?? 14;
    // Stable CSS hook for custom CSS: `.aura-tabs-bottom` / `.aura-tabs-top` say where
    // the bar sits, so a rule can give the footer bar extra room off the screen edge
    // without also padding the header variant.
    const barPosClass = tbSettings?.position === 'bottom' ? 'aura-tabs-bottom' : 'aura-tabs-top';
    const containerStyle: React.CSSProperties = {
        background: barBg,
        // Divider faces the dashboard: below the bar when it sits at the top, above the
        // bar when it is a footer — so a footer bar keeps its subtle separating line
        // instead of losing it to the invisible screen edge.
        [tbSettings?.position === 'bottom' ? 'borderTop' : 'borderBottom']: '1px solid var(--app-border)',
        fontSize: resolveTabBarFontSize(tbSettings?.fontSize),
        // Lift the bar into its own stacking context above the dashboard content.
        // Bottom-corner tab badges overflow downward past the bar (see .aura-badge-room);
        // without this, the following-sibling content — especially opaque iframe widgets —
        // paints over that overflow and hides the badge. The dashboard's grid wrapper is
        // itself z-index:10, so the bar must sit strictly above that (but below the
        // edit-mode guideline overlays at z-index 40+) to win the overlap.
        position: 'relative',
        zIndex: 20,
        // Lets a design lift the bar off the dashboard — the border alone is flat
        // against a surface of the same colour (#640).
        boxShadow: 'var(--nav-shadow, none)',
        ...(barHeight ? { minHeight: `${barHeight}px` } : {}),
    };

    // ── Tab rendering ────────────────────────────────────────────────────────────
    const renderTabs = () =>
        tabs.map((tab, idx) => (
            <TabConditionWrapper key={tab.id} tab={tab}>
                {({ cssVars, bold, italic, effect, effectSpeed, parts, hidden, disabled }) => {
                    // Frontend or readonly preview: hide disabled / hidden / condition-hidden tabs
                    // (hidden tabs stay reachable via their direct slug URL — they are only
                    //  removed from the tab bar, not from the layout)
                    if (readonly && (tab.disabled || tab.hidden || hidden)) return null;
                    // A rule may also lock the tab: it stays in the bar, greyed, and a click
                    // does not switch to it (issue #889). Like hiding, only in the frontend.
                    const condLocked = readonly && disabled;

                    const isActive = tab.id === activeTabId;
                    const ts = tabStyle(isActive, tbSettings);
                    const indicatorStyle = tbSettings?.indicatorStyle ?? 'underline';
                    // Only the marked edge carries a border, so the tab keeps the very
                    // same height whichever side the stripe sits on.
                    const underlineCls =
                        indicatorSide(tbSettings) === 'top' ? 'py-2.5 border-t-2' : 'py-2.5 border-b-2';
                    const isDraggingThis = dragIdx === idx;
                    const isDragTarget = dragOverIdx === idx && dragIdx !== null && dragIdx !== idx;

                    const baseOpacity = isDraggingThis ? 0.4 : tab.disabled || condLocked ? 0.45 : 1;

                    // `aura-tab-btn`, not `aura-tab`: the tab's CONTENT container in Dashboard.tsx
                    // has carried `aura-tab` since dc3841b0, so custom CSS written for the button
                    // would have moved the dashboard along with it.
                    return (
                        <div
                            className={`aura-tab-btn${isActive ? ' aura-tab-active' : ''} group relative flex items-center gap-1.5 px-3 cursor-pointer transition-colors whitespace-nowrap select-none ${indicatorStyle === 'underline' ? underlineCls : 'py-1.5'} ${bold ? 'aura-cond-bold' : ''} ${italic ? 'aura-cond-italic' : ''} ${editMode ? '' : navEffectClass(effect)} ${condLocked ? 'aura-tab-cond-disabled' : ''}`}
                            aria-disabled={condLocked || undefined}
                            aria-current={isActive ? 'page' : undefined}
                            data-aura-active={isActive || undefined}
                            style={{
                                ...(cssVars as React.CSSProperties),
                                ...ts,
                                opacity: baseOpacity,
                                ...(isDragTarget ? { boxShadow: '-2px 0 0 0 var(--accent)' } : {}),
                                ...(editMode ? null : navEffectStyle(effect, effectSpeed)),
                            }}
                            onDragOver={
                                editMode && !readonly
                                    ? (e) => {
                                          e.preventDefault();
                                          setDragOverIdx(idx);
                                      }
                                    : undefined
                            }
                            onDragEnter={
                                editMode && !readonly
                                    ? (e) => {
                                          e.preventDefault();
                                          setDragOverIdx(idx);
                                      }
                                    : undefined
                            }
                            onDragLeave={editMode && !readonly ? () => setDragOverIdx(null) : undefined}
                            onDrop={
                                editMode && !readonly
                                    ? (e) => {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          if (dragIdx !== null && dragIdx !== idx) reorderTabs(dragIdx, idx);
                                          setDragIdx(null);
                                          setDragOverIdx(null);
                                      }
                                    : undefined
                            }
                            onClick={() => {
                                if (condLocked) return;
                                setConfirmDeleteId(null);
                                handleTabClick(tab.id);
                            }}
                        >
                            {editMode && !readonly && (
                                <span
                                    draggable
                                    onDragStart={(e) => {
                                        e.stopPropagation();
                                        setDragIdx(idx);
                                        e.dataTransfer.effectAllowed = 'move';
                                        e.dataTransfer.setData('text/plain', String(idx));
                                    }}
                                    onDragEnd={() => {
                                        setDragIdx(null);
                                        setDragOverIdx(null);
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    style={{
                                        cursor: 'grab',
                                        color: 'var(--text-secondary)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        flexShrink: 0,
                                    }}
                                >
                                    <GripVertical size={12} />
                                </span>
                            )}

                            {tabLocked(tab) && (
                                <Lock
                                    data-aura-pin-lock="tab"
                                    size={tabIconSize}
                                    style={{ flexShrink: 0, opacity: 0.8 }}
                                />
                            )}

                            {tab.icon && (
                                <span
                                    data-aura-nav-icon="tab"
                                    style={{
                                        ...(editMode ? null : elementFxStyle(parts.icon)),
                                        width: tabIconSize,
                                        height: tabIconSize,
                                        flexShrink: 0,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        // A rule's accent colours the icon on an inactive tab too —
                                        // the label only takes it on the active one (#907). An active
                                        // pill is filled, so there the icon keeps following the text.
                                        color:
                                            (!(isActive && indicatorStyle === 'pills') && cssVars['--tab-accent']) ||
                                            navIcon(isActive),
                                    }}
                                >
                                    <AuraIcon
                                        icon={tab.icon}
                                        width={tabIconSize}
                                        height={tabIconSize}
                                        style={{ color: 'currentColor' }}
                                    />
                                </span>
                            )}

                            {!readonly && editingId === tab.id ? (
                                <input
                                    ref={inputRef}
                                    value={editingName}
                                    onChange={(e) => setEditingName(e.target.value)}
                                    onBlur={commitRename}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') commitRename();
                                        if (e.key === 'Escape') setEditingId(null);
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    className="w-24 text-sm rounded px-1.5 py-0.5 focus:outline-none"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-primary)',
                                        border: '1px solid var(--accent)',
                                    }}
                                />
                            ) : (
                                (!readonly || !tab.hideLabel) && (
                                    <span
                                        className="aura-tab-label"
                                        style={editMode ? undefined : elementFxStyle(parts.title)}
                                        onDoubleClick={(e) => {
                                            if (!readonly) {
                                                e.stopPropagation();
                                                setEditingId(tab.id);
                                                setEditingName(tab.name);
                                            }
                                        }}
                                    >
                                        {tab.name}
                                    </span>
                                )
                            )}

                            {!readonly && editMode && (
                                <button
                                    ref={(el) => {
                                        if (el) settingsBtnRefs.current.set(tab.id, el);
                                        else settingsBtnRefs.current.delete(tab.id);
                                    }}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        openSettings(tab.id);
                                    }}
                                    className="opacity-0 group-hover:opacity-100 w-4 h-4 flex items-center justify-center rounded transition-all hover:opacity-80"
                                    style={{
                                        color: settingsTabId === tab.id ? 'var(--accent)' : 'var(--text-secondary)',
                                    }}
                                >
                                    <Settings size={11} />
                                </button>
                            )}

                            {!readonly &&
                                editMode &&
                                tabs.length > 1 &&
                                (confirmDeleteId === tab.id ? (
                                    <>
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setConfirmDeleteId(null);
                                            }}
                                            className="w-4 h-4 flex items-center justify-center rounded-full text-xs transition-all hover:opacity-80"
                                            style={{ background: 'var(--app-border)', color: 'var(--text-secondary)' }}
                                        >
                                            ✕
                                        </button>
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                removeTab(tab.id);
                                                setConfirmDeleteId(null);
                                            }}
                                            className="w-4 h-4 flex items-center justify-center rounded-full text-xs transition-all hover:opacity-80"
                                            style={{ background: 'var(--accent-red)', color: '#fff' }}
                                        >
                                            ✓
                                        </button>
                                    </>
                                ) : (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setConfirmDeleteId(tab.id);
                                        }}
                                        className="opacity-0 group-hover:opacity-100 w-4 h-4 flex items-center justify-center rounded-full text-xs transition-all hover:opacity-80"
                                        style={{ background: 'var(--accent-red)', color: '#fff' }}
                                    >
                                        ✕
                                    </button>
                                ))}

                            <TabBadges tab={tab} />
                        </div>
                    );
                }}
            </TabConditionWrapper>
        ));

    // ── Tab settings portal ──────────────────────────────────────────────────────
    const panelWidth = tabPanel.width;
    // Clamp left so a far-right tab's panel (esp. the wide conditions/marker view)
    // stays inside the viewport instead of being cut off on the right edge.
    const panelLeft = Math.max(
        8,
        Math.min(
            panelPos.left,
            (typeof window !== 'undefined' ? window.innerWidth : panelPos.left + panelWidth) - panelWidth - 8,
        ),
    );
    const settingsPanel =
        settingsTabId && settingsTab
            ? createPortal(
                  <>
                      <div className="fixed inset-0 z-[998]" onClick={() => setSettingsTabId(null)} />
                      <ResizablePopover
                          className="p-3 space-y-3"
                          width={panelWidth}
                          onResize={tabPanel.setWidth}
                          onReset={tabPanel.resetWidth}
                          pinnedRight={panelLeft < panelPos.left}
                          style={{
                              top: panelPos.top,
                              left: panelLeft,
                              maxHeight: `calc(100vh - ${panelPos.top}px - 16px)`,
                              background: 'var(--app-surface)',
                              backdropFilter: 'blur(20px)',
                              WebkitBackdropFilter: 'blur(20px)',
                              border: '1px solid var(--app-border)',
                          }}
                      >
                          <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                                  {t('tabBar.settings')}
                              </span>
                              <button
                                  onClick={() => setSettingsTabId(null)}
                                  className="w-5 h-5 flex items-center justify-center rounded hover:opacity-70"
                              >
                                  <X size={12} style={{ color: 'var(--text-secondary)' }} />
                              </button>
                          </div>

                          <div>
                              <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                  {t('tabBar.name')}
                              </label>
                              <input
                                  type="text"
                                  value={settingsTab.name}
                                  onChange={(e) => updateTab(settingsTabId, { name: e.target.value })}
                                  className={iCls}
                                  style={iSty}
                              />
                          </div>

                          <div className="flex items-center justify-between">
                              <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                  {t('tabBar.hideLabel')}
                              </label>
                              <button
                                  onClick={() => updateTab(settingsTabId, { hideLabel: !settingsTab.hideLabel })}
                                  className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                  style={{ background: settingsTab.hideLabel ? 'var(--accent)' : 'var(--app-border)' }}
                              >
                                  <span
                                      className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                      style={{ left: settingsTab.hideLabel ? '18px' : '2px' }}
                                  />
                              </button>
                          </div>

                          <div className="flex items-center justify-between">
                              <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                  {t('tabBar.disabled')}
                              </label>
                              <button
                                  onClick={() => {
                                      const nonDisabledCount = tabs.filter((t) => !t.disabled).length;
                                      if (!settingsTab.disabled && nonDisabledCount <= 1) return; // last visible tab
                                      updateTab(settingsTabId, { disabled: !settingsTab.disabled });
                                  }}
                                  className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                  style={{ background: settingsTab.disabled ? 'var(--accent)' : 'var(--app-border)' }}
                              >
                                  <span
                                      className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                      style={{ left: settingsTab.disabled ? '18px' : '2px' }}
                                  />
                              </button>
                          </div>

                          <div className="flex items-center justify-between">
                              <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                  {t('tabBar.hidden')}
                              </label>
                              <button
                                  onClick={() => updateTab(settingsTabId, { hidden: !settingsTab.hidden })}
                                  className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                  style={{ background: settingsTab.hidden ? 'var(--accent)' : 'var(--app-border)' }}
                              >
                                  <span
                                      className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                      style={{ left: settingsTab.hidden ? '18px' : '2px' }}
                                  />
                              </button>
                          </div>

                          <div>
                              <div className="flex items-center justify-between mb-1.5">
                                  <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                      {t('tabBar.icon')}
                                  </label>
                                  {settingsTab.icon && (
                                      <button
                                          onClick={() => updateTab(settingsTabId, { icon: undefined })}
                                          className="text-[10px] hover:opacity-70"
                                          style={{ color: 'var(--text-secondary)' }}
                                      >
                                          {t('tabBar.remove')}
                                      </button>
                                  )}
                              </div>
                              <button
                                  onClick={() => setIconPickerTabId(settingsTabId)}
                                  className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg text-xs transition-colors hover:opacity-80"
                                  style={{
                                      background: 'var(--app-bg)',
                                      border: '1px solid var(--app-border)',
                                      color: 'var(--text-secondary)',
                                  }}
                              >
                                  {settingsTab.icon ? (
                                      <AuraIcon
                                          icon={settingsTab.icon}
                                          width={14}
                                          height={14}
                                          style={{ color: 'var(--accent)', flexShrink: 0 }}
                                      />
                                  ) : (
                                      <span
                                          className="w-3.5 h-3.5 rounded-sm shrink-0"
                                          style={{ background: 'var(--app-border)' }}
                                      />
                                  )}
                                  <span
                                      className="truncate"
                                      style={{
                                          color: settingsTab.icon ? 'var(--text-primary)' : 'var(--text-secondary)',
                                      }}
                                  >
                                      {settingsTab.icon ?? t('tabBar.selectIcon')}
                                  </span>
                              </button>
                          </div>

                          {/* ── Conditions section ──────────────────────────────────────── */}
                          <div className="border-t pt-2" style={{ borderColor: 'var(--app-border)' }}>
                              <button
                                  className="flex items-center gap-1.5 w-full text-left hover:opacity-80"
                                  onClick={() => setConditionsOpen((o) => !o)}
                              >
                                  <span style={{ color: 'var(--text-secondary)' }}>
                                      {conditionsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                  </span>
                                  <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                                      {t('tabBar.conditions')}
                                      {(settingsTab.conditions?.length ?? 0) > 0 && (
                                          <span
                                              className="ml-1.5 px-1 rounded-full text-[9px]"
                                              style={{ background: 'var(--accent)22', color: 'var(--accent)' }}
                                          >
                                              {settingsTab.conditions!.length}
                                          </span>
                                      )}
                                  </span>
                              </button>

                              {conditionsOpen && (
                                  <div className="mt-2">
                                      <ConditionEditor
                                          conditions={settingsTab.conditions ?? []}
                                          onChange={(next) => updateTab(settingsTabId, { conditions: next })}
                                          context="tab"
                                          style={{ width: '100%', padding: 0 }}
                                      />
                                  </div>
                              )}
                          </div>

                          {/* ── Badges section ──────────────────────────────────────────── */}
                          <div className="border-t pt-2" style={{ borderColor: 'var(--app-border)' }}>
                              <button
                                  className="flex items-center gap-1.5 w-full text-left hover:opacity-80"
                                  onClick={() => setBadgesOpen((o) => !o)}
                              >
                                  <span style={{ color: 'var(--text-secondary)' }}>
                                      {badgesOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                  </span>
                                  <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                                      {t('tabBar.badges')}
                                      {(settingsTab.badges?.length ?? 0) > 0 && (
                                          <span
                                              className="ml-1.5 px-1 rounded-full text-[9px]"
                                              style={{ background: 'var(--accent)22', color: 'var(--accent)' }}
                                          >
                                              {settingsTab.badges!.length}
                                          </span>
                                      )}
                                  </span>
                              </button>

                              {badgesOpen && (
                                  <div className="mt-2 space-y-2">
                                      <BadgeEditor
                                          badges={settingsTab.badges ?? []}
                                          onChange={(next) => updateTab(settingsTabId, { badges: next })}
                                          style={{ width: '100%', padding: 0 }}
                                      />
                                      {/* Aggregate badge over the widgets of this tab */}
                                      <BadgeAggregateFields
                                          value={settingsTab.badgeAggregate}
                                          onChange={(next) => updateTab(settingsTabId, { badgeAggregate: next })}
                                          labelKey="badge.tabAggregate"
                                          hintKey="badge.tabAggregateHint"
                                      />
                                  </div>
                              )}
                          </div>

                          {/* ── Export tab ──────────────────────────────────────────────── */}
                          <div className="border-t pt-2" style={{ borderColor: 'var(--app-border)' }}>
                              <button
                                  onClick={() => setShowTabExport(true)}
                                  className="flex items-center gap-1.5 w-full px-2.5 py-2 rounded-lg text-xs hover:opacity-80 transition-opacity"
                                  style={{
                                      background: 'var(--app-bg)',
                                      border: '1px solid var(--app-border)',
                                      color: 'var(--text-secondary)',
                                  }}
                              >
                                  <Download size={11} />
                                  {t('tabBar.exportTab')}
                              </button>
                          </div>
                      </ResizablePopover>
                      {showTabExport && (
                          <ExportAnonymizeDialog
                              onExport={(anon) => exportTab(settingsTab, anon)}
                              onClose={() => setShowTabExport(false)}
                          />
                      )}
                  </>,
                  document.body,
              )
            : null;

    const iconPickerModal = iconPickerTabId ? (
        <IconPickerModal
            current={tabs.find((t) => t.id === iconPickerTabId)?.icon ?? ''}
            onSelect={(name) => {
                updateTab(iconPickerTabId, { icon: name || undefined });
                setIconPickerTabId(null);
            }}
            onClose={() => setIconPickerTabId(null)}
        />
    ) : null;

    // ── Render ───────────────────────────────────────────────────────────────────

    // Honour the configured alignment on every viewport. The 3-zone grid + ScrollRow
    // handle narrow screens (horizontal scroll + mobile indicator), so there is no
    // need to force left on mobile — doing so ignored a center/right setting there.
    const tabsAlignment = tbSettings?.tabsAlignment ?? 'left';
    const hideMobileScrollbar = tbSettings?.hideMobileScrollbar ?? false;
    const needsGrid = hasExtras || tabsAlignment !== 'left';
    // Pinned hamburger: outside the scroll row, so opening a tab further along does
    // not scroll the section menu out of reach (mainly on phones).
    const pinSlot = pinHeaderSlot && Boolean(headerSlot);
    const scrollSlot = pinSlot ? null : headerSlot;
    const pinnedSlot = pinSlot ? (
        <div className="aura-tabs-pinned flex items-center shrink-0 pl-2">{headerSlot}</div>
    ) : null;

    const addTabBtn = !readonly && editMode && (
        <>
            <button
                onClick={() => addTab(`Tab ${tabs.length + 1}`)}
                className="px-3 py-2.5 text-sm transition-colors whitespace-nowrap hover:opacity-80"
                style={{ color: 'var(--text-secondary)' }}
            >
                {t('tabBar.addTab')}
            </button>
            <label
                className="flex items-center justify-center w-7 h-7 rounded cursor-pointer hover:opacity-80 transition-opacity shrink-0"
                style={{ color: 'var(--text-secondary)' }}
                title={t('tabBar.importTab')}
            >
                <Upload size={13} />
                <input ref={importTabRef} type="file" accept=".json" onChange={handleImportTab} className="hidden" />
            </label>
        </>
    );

    // Alignment 'stretch': the tabs share the whole bar width in equal parts (#661).
    // Nothing scrolls here — the tabs shrink instead of overflowing — so this path uses a
    // plain flex row: menu items keep their natural width at both edges, the tab row takes
    // the rest. `.aura-nav-stretch` (index.css) does the equal-share maths for the children.
    if (tabsAlignment === 'stretch') {
        const leadingExtras = headerSlot || leftItems.length > 0;
        const trailingExtras = centerItems.length > 0 || rightItems.length > 0 || Boolean(addTabBtn);
        return (
            <>
                <div className={`aura-tabs ${barPosClass} shrink-0 flex items-center`} style={containerStyle}>
                    {leadingExtras && (
                        <div className="flex items-center gap-1 pl-2 shrink-0">
                            {headerSlot}
                            {renderTabBarItems(leftItems)}
                        </div>
                    )}
                    <div className="aura-nav-stretch flex items-center gap-1 flex-1 min-w-0 px-2">{renderTabs()}</div>
                    {trailingExtras && (
                        <div className="flex items-center gap-1 pr-2 shrink-0">
                            {renderTabBarItems([...centerItems, ...rightItems])}
                            {addTabBtn}
                        </div>
                    )}
                </div>
                {settingsPanel}
                {iconPickerModal}
            </>
        );
    }

    // Centred tabs or centre items need the symmetric 1fr/auto/1fr split — that keeps zone 2
    // in the true middle (#820: centre items with left tabs used to sit next to the right
    // ones). Otherwise left/right tabs take the free width, the item zones only their own
    // (#791): a lone button on the right used to claim half the bar on a phone.
    const gridColumns =
        tabsAlignment === 'center' || centerItems.length > 0
            ? // minmax(0, max-content) instead of auto: too many centred tabs used to grow
              // the column past the bar, so they never scrolled (the active one stayed off-screen).
              'minmax(0, 1fr) minmax(0, max-content) minmax(0, 1fr)'
            : tabsAlignment === 'right'
              ? 'minmax(0, max-content) minmax(0, max-content) minmax(0, 1fr)'
              : 'minmax(0, 1fr) minmax(0, max-content) minmax(0, max-content)';

    // Centred / right tabs: the whole bar scrolls as one row. Per-zone scrolling
    // squeezed the 1fr zone of the hamburger and left items to 0 px as soon as the
    // tabs overflowed, so they were clipped for good. Here the grid is at least as
    // wide as the bar (tabs centred / right-aligned while they fit) and grows past
    // it when they do not — then hamburger and items scroll with the tabs and come
    // back at the start. Fixed in place only with the pin option.
    // Right tabs with a centre item keep the zone grid below: there the item must sit
    // in the true middle (#820), and zone 1 owns half the bar, so nothing is clipped.
    if (tabsAlignment === 'center' || (tabsAlignment === 'right' && centerItems.length === 0)) {
        const flowColumns =
            tabsAlignment === 'center' || centerItems.length > 0
                ? 'minmax(max-content, 1fr) max-content minmax(max-content, 1fr)'
                : 'max-content max-content minmax(max-content, 1fr)';
        return (
            <>
                <div className={`aura-tabs ${barPosClass} shrink-0 flex`} style={containerStyle}>
                    {pinnedSlot}
                    <ScrollRow
                        isMobile={isMobile}
                        hideIndicator={hideMobileScrollbar}
                        activeKey={activeTabId}
                        outerClassName="flex-1 min-w-0"
                        scrollClassName="flex items-center w-full"
                    >
                        <div
                            className="shrink-0"
                            data-aura-tab-zones=""
                            style={{
                                display: 'grid',
                                gridTemplateColumns: flowColumns,
                                alignItems: 'center',
                                width: 'max-content',
                                minWidth: '100%',
                            }}
                        >
                            {/* Zone 1: hamburger + left items */}
                            <div className="flex items-center gap-1 px-2">
                                {scrollSlot}
                                {renderTabBarItems(leftItems)}
                            </div>
                            {/* Zone 2: tabs when alignment=center + center items */}
                            <div className="flex items-center gap-1 px-2 justify-center">
                                {tabsAlignment === 'center' && renderTabs()}
                                {tabsAlignment === 'center' && addTabBtn}
                                {tabsAlignment === 'center' && centerItems.length > 0 && (
                                    <div
                                        className="w-px self-stretch mx-2 shrink-0"
                                        style={{ background: 'var(--app-border)' }}
                                    />
                                )}
                                {renderTabBarItems(centerItems)}
                            </div>
                            {/* Zone 3: tabs when alignment=right + right items */}
                            <div className="flex items-center gap-1 px-2 justify-end">
                                {tabsAlignment === 'right' && renderTabs()}
                                {tabsAlignment === 'right' && addTabBtn}
                                {tabsAlignment === 'right' && rightItems.length > 0 && (
                                    <div
                                        className="w-px self-stretch mx-2 shrink-0"
                                        style={{ background: 'var(--app-border)' }}
                                    />
                                )}
                                {renderTabBarItems(rightItems)}
                            </div>
                        </div>
                    </ScrollRow>
                </div>
                {settingsPanel}
                {iconPickerModal}
            </>
        );
    }

    if (needsGrid) {
        return (
            <>
                <div
                    className={`aura-tabs ${barPosClass} shrink-0`}
                    style={{
                        ...containerStyle,
                        display: 'grid',
                        gridTemplateColumns: pinSlot ? `auto ${gridColumns}` : gridColumns,
                        alignItems: 'stretch',
                    }}
                >
                    {pinnedSlot}
                    {/* Zone 1: left items + tabs when alignment=left */}
                    <ScrollRow
                        isMobile={isMobile}
                        hideIndicator={hideMobileScrollbar}
                        activeKey={activeTabId}
                        outerClassName="min-w-0"
                        scrollClassName="flex items-center w-full"
                    >
                        <div className="flex items-center gap-1 px-2">
                            {scrollSlot}
                            {renderTabBarItems(leftItems)}
                            {tabsAlignment === 'left' && leftItems.length > 0 && (
                                <div
                                    className="w-px self-stretch mx-1 shrink-0"
                                    style={{ background: 'var(--app-border)' }}
                                />
                            )}
                            {tabsAlignment === 'left' && renderTabs()}
                            {tabsAlignment === 'left' && addTabBtn}
                        </div>
                    </ScrollRow>

                    {/* Zone 2: center items (centred tabs use the flow bar above) */}
                    <ScrollRow
                        isMobile={isMobile}
                        hideIndicator={hideMobileScrollbar}
                        activeKey={activeTabId}
                        scrollClassName="flex items-center w-full"
                    >
                        {/* mx-auto instead of justify-center: auto margins drop to 0 on
                            overflow, so the start stays reachable by scrolling. */}
                        <div className="flex items-center gap-1 px-2 mx-auto">{renderTabBarItems(centerItems)}</div>
                    </ScrollRow>

                    {/* Zone 3: right items + tabs when alignment=right */}
                    <ScrollRow
                        isMobile={isMobile}
                        hideIndicator={hideMobileScrollbar}
                        activeKey={activeTabId}
                        outerClassName="min-w-0"
                        scrollClassName="flex items-center w-full"
                    >
                        <div className="flex items-center gap-1 px-2 ml-auto">
                            {tabsAlignment === 'right' && renderTabs()}
                            {tabsAlignment === 'right' && addTabBtn}
                            {tabsAlignment === 'right' && rightItems.length > 0 && (
                                <div
                                    className="w-px self-stretch mx-2 shrink-0"
                                    style={{ background: 'var(--app-border)' }}
                                />
                            )}
                            {renderTabBarItems(rightItems)}
                        </div>
                    </ScrollRow>
                </div>
                {settingsPanel}
                {iconPickerModal}
            </>
        );
    }

    // Simple layout: alignment=left, no center/right items
    return (
        <>
            <div className={`aura-tabs ${barPosClass} shrink-0 flex`} style={containerStyle}>
                {pinnedSlot}
                <ScrollRow
                    isMobile={isMobile}
                    hideIndicator={hideMobileScrollbar}
                    activeKey={activeTabId}
                    outerClassName="flex-1 min-w-0"
                    scrollClassName="flex items-center w-full"
                >
                    <div className="flex items-center gap-1 px-4">
                        {scrollSlot}
                        {renderTabBarItems(leftItems)}
                        {leftItems.length > 0 && (
                            <div
                                className="w-px self-stretch mx-1 shrink-0"
                                style={{ background: 'var(--app-border)' }}
                            />
                        )}
                        {renderTabs()}
                        {addTabBtn}
                    </div>
                </ScrollRow>
            </div>
            {settingsPanel}
            {iconPickerModal}
        </>
    );
}
