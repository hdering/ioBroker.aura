import { useState } from 'react';
import { Plus, X, ArrowUp, ArrowDown } from 'lucide-react';
import type { LayoutMenuItem, LayoutSettings } from '../../../../store/dashboardStore';
import { useT, type TranslationKey } from '../../../../i18n';
import { ToggleRow, SubGroup, OverrideField } from '../shared/SettingControls';
import { OverrideState } from '../shared/OverrideState';
import { ResetDefaultsButton } from '../shared/ResetDefaultsButton';
import { useLayoutSetting } from '../shared/useLayoutSetting';
import { canMoveMenuItem, moveMenuItem } from '../../../../utils/menuItemOrder';
import { makeMenuItem, sectionMenuItemHost } from '../../../../utils/menuItems';
import { MenuItemFields, menuItemTypeLabelKey } from '../shared/MenuItemFields';
import { TitleActionField } from '../shared/TitleActionField';
import { Unavailable } from '../../../../components/config/Unavailable';

// layoutDrawer* keys reset together by the per-scope "reset" button.
const DRAWER_KEYS: (keyof LayoutSettings)[] = [
    'layoutDrawerEnabled',
    'layoutDrawerShowSingle',
    'layoutDrawerSize',
    'layoutDrawerAutoHide',
    'layoutDrawerPlacement',
    'layoutDrawerMobilePlacement',
    'layoutDrawerTabletPlacement',
    'layoutDrawerWidth',
    'layoutDrawerTopOffset',
    'layoutDrawerBottomOffset',
    'layoutDrawerShowTitle',
    'layoutDrawerTitle',
    'layoutDrawerTitleAction',
    'layoutDrawerTitleMarginTop',
    'layoutDrawerTitleMarginBottom',
    'layoutDrawerEntryStyle',
    'layoutDrawerEntryHeight',
    'layoutDrawerIndicatorStyle',
    'layoutDrawerFontSize',
    'layoutDrawerIconSize',
    'layoutDrawerTabs',
    'layoutDrawerBarAlignment',
    'layoutDrawerHideMobileScrollbar',
    'layoutDrawerPinned',
    'layoutDrawerItems',
];

type DrawerKey = Parameters<ReturnType<typeof useLayoutSetting>['eff']>[0];

// ── LayoutMenuItemRow ─────────────────────────────────────────────────────────
// Editor row for one extra menu element (clock / datapoint / text). Mirrors the
// tab-bar item editor, but the position toggle is top / bottom instead of L/M/R.

function LayoutMenuItemRow({
    item,
    onUpdate,
    onRemove,
    onMove,
    canMoveUp,
    canMoveDown,
    host,
    defaultExpanded = false,
    t,
}: {
    item: LayoutMenuItem;
    /** How the menu lays the element out on desktop — see sectionMenuItemHost. */
    host: ReturnType<typeof sectionMenuItemHost>;
    onUpdate: (patch: Partial<LayoutMenuItem>) => void;
    onRemove: () => void;
    onMove: (dir: -1 | 1) => void;
    canMoveUp: boolean;
    canMoveDown: boolean;
    /** A just-added element opens itself — nothing to configure while closed. */
    defaultExpanded?: boolean;
    t: ReturnType<typeof useT>;
}) {
    const [expanded, setExpanded] = useState(defaultExpanded);
    // The docked bar lays 'top' out at the leading and 'bottom' at the trailing edge —
    // name them by what the user sees there; the hint covers the drawer meaning.
    const inBar = host.variant === 'bar';
    const posLabels: Record<'top' | 'bottom', string> = inBar
        ? {
              top: t('settings.frontend.layoutDrawerItemPosLeft'),
              bottom: t('settings.frontend.layoutDrawerItemPosRight'),
          }
        : {
              top: t('settings.frontend.layoutDrawerItemPosTop'),
              bottom: t('settings.frontend.layoutDrawerItemPosBottom'),
          };
    const typeLabel = t(menuItemTypeLabelKey(item.type));

    const iSty = { background: 'var(--app-bg)', color: 'var(--text-primary)', border: '1px solid var(--app-border)' };

    return (
        <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--app-border)' }}>
            {/* The whole strip toggles, not just the caret; the controls on it
                stop the click so they keep doing their own job. */}
            <div
                className="flex items-center gap-2 px-2 py-1.5 cursor-pointer"
                style={{ background: 'var(--app-bg)' }}
                onClick={() => setExpanded((e) => !e)}
            >
                <div className="flex gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {(['top', 'bottom'] as const).map((pos) => (
                        <button
                            key={pos}
                            onClick={() => onUpdate({ position: pos })}
                            title={inBar ? t('settings.frontend.layoutDrawerItemPosBarHint') : undefined}
                            className="px-1.5 h-5 rounded text-[10px] font-bold flex items-center justify-center transition-colors"
                            style={{
                                background: item.position === pos ? 'var(--accent)' : 'var(--app-surface)',
                                color: item.position === pos ? '#fff' : 'var(--text-secondary)',
                                border: `1px solid ${item.position === pos ? 'var(--accent)' : 'var(--app-border)'}`,
                            }}
                        >
                            {posLabels[pos]}
                        </button>
                    ))}
                </div>
                <span className="text-xs flex-1 font-medium" style={{ color: 'var(--text-primary)' }}>
                    {typeLabel}
                </span>
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        onMove(-1);
                    }}
                    disabled={!canMoveUp}
                    title={t('common.moveUp')}
                    className="shrink-0 disabled:opacity-25 hover:opacity-70"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    <ArrowUp size={12} />
                </button>
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        onMove(1);
                    }}
                    disabled={!canMoveDown}
                    title={t('common.moveDown')}
                    className="shrink-0 disabled:opacity-25 hover:opacity-70"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    <ArrowDown size={12} />
                </button>
                <span className="text-[10px] px-1.5 py-0.5 shrink-0" style={{ color: 'var(--text-secondary)' }}>
                    {expanded ? '▲' : '▼'}
                </span>
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        onRemove();
                    }}
                    className="hover:opacity-70 shrink-0"
                    style={{ color: 'var(--accent-red)' }}
                >
                    <X size={13} />
                </button>
            </div>

            {expanded && (
                <div className="px-2 py-2 space-y-2 border-t" style={{ borderColor: 'var(--app-border)' }}>
                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <p className="text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                                {t('settings.frontend.layoutDrawerItemMarginTop')}
                            </p>
                            <input
                                type="number"
                                min={0}
                                max={200}
                                value={item.marginTop ?? 0}
                                onChange={(e) =>
                                    onUpdate({ marginTop: Math.min(200, Math.max(0, parseInt(e.target.value) || 0)) })
                                }
                                className="w-full text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                style={iSty}
                            />
                        </div>
                        <div>
                            <p className="text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                                {t('settings.frontend.layoutDrawerItemMarginBottom')}
                            </p>
                            <input
                                type="number"
                                min={0}
                                max={200}
                                value={item.marginBottom ?? 0}
                                onChange={(e) =>
                                    onUpdate({
                                        marginBottom: Math.min(200, Math.max(0, parseInt(e.target.value) || 0)),
                                    })
                                }
                                className="w-full text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                style={iSty}
                            />
                        </div>
                    </div>
                    <div>
                        <p className="text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                            {t('settings.frontend.layoutDrawerItemAlign')}
                        </p>
                        <div className="flex gap-1">
                            {(['left', 'center', 'right'] as const).map((v) => {
                                const labels = {
                                    left: t('settings.tabBar.alignLeft'),
                                    center: t('settings.tabBar.alignCenter'),
                                    right: t('settings.tabBar.alignRight'),
                                };
                                const active = (item.align ?? 'left') === v;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => onUpdate({ align: v === 'left' ? undefined : v })}
                                        className="flex-1 text-xs py-1 rounded-lg transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {labels[v]}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <MenuItemFields item={item} onUpdate={onUpdate} variant={host.variant} hostWidth={host.width} />
                </div>
            )}
        </div>
    );
}

// Global layout menu (hamburger) configuration. Extracted from the former
// FrontendSection into its own prominent Design sub-tab: the enable toggle sits at
// the top and all options render directly below it (no nested SubGroup).
export function LayoutMenuSection({ contextId }: { contextId: string | null }) {
    const t = useT();
    const { eff, setPatch, resetKeys, isDirty, level } = useLayoutSetting(contextId);
    // The element just added opens itself — a collapsed row shows nothing but its
    // type, and adding one is always the start of configuring it.
    const [addedId, setAddedId] = useState<string>();

    // Effective view + patch-writer so the existing markup keeps working while
    // reads/writes route to the active scope (global or per layout).
    const frontend = {
        layoutDrawerEnabled: eff('layoutDrawerEnabled')[0],
        layoutDrawerShowSingle: eff('layoutDrawerShowSingle')[0],
        layoutDrawerSize: eff('layoutDrawerSize')[0],
        layoutDrawerAutoHide: eff('layoutDrawerAutoHide')[0],
        layoutDrawerPlacement: eff('layoutDrawerPlacement')[0],
        layoutDrawerMobilePlacement: eff('layoutDrawerMobilePlacement')[0],
        layoutDrawerTabletPlacement: eff('layoutDrawerTabletPlacement')[0],
        layoutDrawerSidebarSide: eff('layoutDrawerSidebarSide')[0],
        layoutDrawerWidth: eff('layoutDrawerWidth')[0],
        layoutDrawerTopOffset: eff('layoutDrawerTopOffset')[0],
        layoutDrawerBottomOffset: eff('layoutDrawerBottomOffset')[0],
        layoutDrawerShowTitle: eff('layoutDrawerShowTitle')[0],
        layoutDrawerTitle: eff('layoutDrawerTitle')[0],
        layoutDrawerTitleAction: eff('layoutDrawerTitleAction')[0],
        layoutDrawerTitleMarginTop: eff('layoutDrawerTitleMarginTop')[0],
        layoutDrawerTitleMarginBottom: eff('layoutDrawerTitleMarginBottom')[0],
        layoutDrawerEntryStyle: eff('layoutDrawerEntryStyle')[0],
        layoutDrawerEntryHeight: eff('layoutDrawerEntryHeight')[0],
        layoutDrawerIndicatorStyle: eff('layoutDrawerIndicatorStyle')[0],
        layoutDrawerFontSize: eff('layoutDrawerFontSize')[0],
        layoutDrawerIconSize: eff('layoutDrawerIconSize')[0],
        layoutDrawerTabs: eff('layoutDrawerTabs')[0],
        layoutDrawerBarAlignment: eff('layoutDrawerBarAlignment')[0],
        layoutDrawerHideMobileScrollbar: eff('layoutDrawerHideMobileScrollbar')[0],
        layoutDrawerPinned: eff('layoutDrawerPinned')[0],
        layoutDrawerItems: eff('layoutDrawerItems')[0],
        showHeader: eff('showHeader')[0],
    };
    const updateFrontend = (patch: Partial<LayoutSettings>) => setPatch(patch);
    // Orange override bar + state line for one setting, same as in Header.
    const mark = (key: DrawerKey, labelKey: TranslationKey, px = false) => ({
        isOverridden: eff(key)[1],
        info: (
            <OverrideState
                contextId={contextId}
                keys={[key]}
                label={t(labelKey)}
                format={px ? (_, v) => (v === undefined ? '—' : `${v} px`) : undefined}
            />
        ),
    });

    // Tab sub-entries (#951) live in the stacked menu only: greyed out with icon-only
    // entries, or when every screen size shows the menu as a horizontal bar.
    const isBar = (p?: string) => p === 'top' || p === 'bottom';
    const desktopPl = frontend.layoutDrawerPlacement ?? 'floating';
    const narrowPl = (p?: string) => (!p || p === 'auto' ? desktopPl : p);
    const drawerTabsReason =
        (frontend.layoutDrawerEntryStyle ?? 'iconAndName') === 'iconOnly'
            ? t('settings.frontend.layoutDrawerTabsIconOnlyReason')
            : isBar(desktopPl) &&
                isBar(narrowPl(frontend.layoutDrawerMobilePlacement)) &&
                isBar(narrowPl(frontend.layoutDrawerTabletPlacement))
              ? t('settings.frontend.layoutDrawerTabsBarReason')
              : undefined;
    // Pinning only concerns the hamburger in the tab bar: greyed out unless some
    // screen size resolves to that placement ('auto' turns a sidebar into it).
    const narrowCanBeTabbar = (p?: string) => p === 'tabbar' || ((!p || p === 'auto') && desktopPl === 'sidebar');
    const drawerPinnedReason =
        desktopPl === 'tabbar' ||
        narrowCanBeTabbar(frontend.layoutDrawerMobilePlacement) ||
        narrowCanBeTabbar(frontend.layoutDrawerTabletPlacement)
            ? undefined
            : t('settings.frontend.layoutDrawerPinnedReason');

    const items = frontend.layoutDrawerItems ?? [];
    const itemHost = sectionMenuItemHost(frontend.layoutDrawerPlacement, frontend.layoutDrawerWidth);
    const updateItem = (id: string, patch: Partial<LayoutMenuItem>) => {
        updateFrontend({ layoutDrawerItems: items.map((it) => (it.id === id ? { ...it, ...patch } : it)) });
    };
    const removeItem = (id: string) => {
        updateFrontend({ layoutDrawerItems: items.filter((it) => it.id !== id) });
    };
    const moveItem = (id: string, dir: -1 | 1) => {
        updateFrontend({ layoutDrawerItems: moveMenuItem(items, id, dir) });
    };
    const addItem = (type: LayoutMenuItem['type']) => {
        const newItem = makeMenuItem<LayoutMenuItem>(type, { position: 'top' });
        // The drawer's block layout has room for the big two-line clock.
        if (type === 'clock') newItem.clockDisplay = 'datetime';
        setAddedId(newItem.id);
        updateFrontend({ layoutDrawerItems: [...items, newItem] });
    };

    return (
        <div
            className="rounded-xl p-6 space-y-3"
            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
        >
            <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {t('layouts.subtab.menu')}
                </h2>
                <ResetDefaultsButton
                    onReset={() => resetKeys(DRAWER_KEYS)}
                    disabled={!isDirty(DRAWER_KEYS)}
                    scoped={level !== 'global'}
                />
            </div>
            <p className="text-xs -mt-1" style={{ color: 'var(--text-secondary)' }}>
                {t('design.menu.hint')}
            </p>

            <ToggleRow
                label={t('settings.frontend.layoutDrawer')}
                {...mark('layoutDrawerEnabled', 'settings.frontend.layoutDrawer')}
                hint={t('settings.frontend.layoutDrawerHint')}
                value={frontend.layoutDrawerEnabled ?? false}
                onChange={(v) => updateFrontend({ layoutDrawerEnabled: v })}
            />
            {frontend.layoutDrawerEnabled && (
                <div className="space-y-3 pt-1">
                    <ToggleRow
                        label={t('settings.frontend.layoutDrawerShowSingle')}
                        {...mark('layoutDrawerShowSingle', 'settings.frontend.layoutDrawerShowSingle')}
                        hint={t('settings.frontend.layoutDrawerShowSingleHint')}
                        value={frontend.layoutDrawerShowSingle ?? false}
                        onChange={(v) => updateFrontend({ layoutDrawerShowSingle: v })}
                    />
                    <ToggleRow
                        label={t('settings.frontend.layoutDrawerShowTitle')}
                        {...mark('layoutDrawerShowTitle', 'settings.frontend.layoutDrawerShowTitle')}
                        value={frontend.layoutDrawerShowTitle ?? true}
                        onChange={(v) => updateFrontend({ layoutDrawerShowTitle: v })}
                    />
                    {(frontend.layoutDrawerShowTitle ?? true) && (
                        <SubGroup>
                            <OverrideField {...mark('layoutDrawerTitle', 'settings.frontend.layoutDrawerTitle')}>
                                <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('settings.frontend.layoutDrawerTitle')}
                                </p>
                                <input
                                    type="text"
                                    value={frontend.layoutDrawerTitle ?? ''}
                                    onChange={(e) => updateFrontend({ layoutDrawerTitle: e.target.value })}
                                    placeholder={t('layoutDrawer.title')}
                                    className="w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-primary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                />
                            </OverrideField>
                            <OverrideField {...mark('layoutDrawerTitleAction', 'titleAction.label')}>
                                <TitleActionField
                                    value={frontend.layoutDrawerTitleAction}
                                    onChange={(v) => updateFrontend({ layoutDrawerTitleAction: v })}
                                />
                            </OverrideField>
                            <div className="grid grid-cols-2 gap-3">
                                <OverrideField
                                    {...mark(
                                        'layoutDrawerTitleMarginTop',
                                        'settings.frontend.layoutDrawerItemMarginTop',
                                        true,
                                    )}
                                >
                                    <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                        {t('settings.frontend.layoutDrawerItemMarginTop')}
                                    </p>
                                    <div className="flex items-center gap-2">
                                        <input
                                            type="number"
                                            min={0}
                                            max={200}
                                            value={frontend.layoutDrawerTitleMarginTop ?? 0}
                                            onChange={(e) =>
                                                updateFrontend({
                                                    layoutDrawerTitleMarginTop: Math.min(
                                                        200,
                                                        Math.max(0, parseInt(e.target.value) || 0),
                                                    ),
                                                })
                                            }
                                            className="w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none"
                                            style={{
                                                background: 'var(--app-bg)',
                                                color: 'var(--text-primary)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                        />
                                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                            px
                                        </span>
                                    </div>
                                </OverrideField>
                                <OverrideField
                                    {...mark(
                                        'layoutDrawerTitleMarginBottom',
                                        'settings.frontend.layoutDrawerItemMarginBottom',
                                        true,
                                    )}
                                >
                                    <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                        {t('settings.frontend.layoutDrawerItemMarginBottom')}
                                    </p>
                                    <div className="flex items-center gap-2">
                                        <input
                                            type="number"
                                            min={0}
                                            max={200}
                                            value={frontend.layoutDrawerTitleMarginBottom ?? 0}
                                            onChange={(e) =>
                                                updateFrontend({
                                                    layoutDrawerTitleMarginBottom: Math.min(
                                                        200,
                                                        Math.max(0, parseInt(e.target.value) || 0),
                                                    ),
                                                })
                                            }
                                            className="w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none"
                                            style={{
                                                background: 'var(--app-bg)',
                                                color: 'var(--text-primary)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                        />
                                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                            px
                                        </span>
                                    </div>
                                </OverrideField>
                            </div>
                        </SubGroup>
                    )}
                    {/* Placement decides the menu type first (floating / tab-bar / docked sidebar). */}
                    <OverrideField {...mark('layoutDrawerPlacement', 'settings.frontend.layoutDrawerPlacement')}>
                        <p className="text-sm mb-1.5" style={{ color: 'var(--text-primary)' }}>
                            {t('settings.frontend.layoutDrawerPlacement')}
                        </p>
                        <div className="flex gap-1.5 flex-wrap">
                            {(['floating', 'tabbar', 'sidebar', 'top', 'bottom'] as const).map((v) => {
                                const labels = {
                                    floating: t('settings.frontend.layoutDrawerPlacementFloating'),
                                    tabbar: t('settings.frontend.layoutDrawerPlacementTabbar'),
                                    sidebar: t('settings.frontend.layoutDrawerPlacementSidebar'),
                                    top: t('settings.frontend.layoutDrawerPlacementTop'),
                                    bottom: t('settings.frontend.layoutDrawerPlacementBottom'),
                                };
                                const active = (frontend.layoutDrawerPlacement ?? 'floating') === v;
                                const autoHide = frontend.layoutDrawerAutoHide ?? false;
                                let disabledReason: string | undefined;
                                // Docked placements (sidebar / top / bottom) work with or without the
                                // header — only the hamburger placements are hidden while it shows.
                                if ((v === 'floating' || v === 'tabbar') && frontend.showHeader) {
                                    disabledReason = t('settings.frontend.layoutDrawerPlacementDisabledHeader');
                                } else if (v === 'tabbar' && autoHide) {
                                    disabledReason = t('settings.frontend.layoutDrawerPlacementTabbarDisabledAutoHide');
                                }
                                const disabled = !!disabledReason;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => {
                                            if (!disabled) updateFrontend({ layoutDrawerPlacement: v });
                                        }}
                                        disabled={disabled}
                                        title={disabledReason}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-medium ${disabled ? 'cursor-not-allowed' : 'hover:opacity-80'}`}
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                            opacity: disabled ? 0.4 : 1,
                                        }}
                                    >
                                        {labels[v]}
                                    </button>
                                );
                            })}
                        </div>
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                            {t('settings.frontend.layoutDrawerPlacementHint')}
                        </p>
                    </OverrideField>
                    {/* Separate placement below the mobile breakpoint — a docked sidebar
                        would eat the whole screen width there, and everyone wants a
                        different substitute (hamburger in the bar, floating, bar at the
                        bottom). 'auto' keeps the tab bar hideable on single-tab sections. */}
                    <OverrideField
                        {...mark('layoutDrawerMobilePlacement', 'settings.frontend.layoutDrawerMobilePlacement')}
                    >
                        <p className="text-sm mb-1.5" style={{ color: 'var(--text-primary)' }}>
                            {t('settings.frontend.layoutDrawerMobilePlacement')}
                        </p>
                        <div className="flex gap-1.5 flex-wrap">
                            {(['auto', 'floating', 'tabbar', 'sidebar', 'top', 'bottom'] as const).map((v) => {
                                const labels = {
                                    auto: t('settings.frontend.layoutDrawerMobilePlacementAuto'),
                                    floating: t('settings.frontend.layoutDrawerPlacementFloating'),
                                    tabbar: t('settings.frontend.layoutDrawerPlacementTabbar'),
                                    sidebar: t('settings.frontend.layoutDrawerPlacementSidebar'),
                                    top: t('settings.frontend.layoutDrawerPlacementTop'),
                                    bottom: t('settings.frontend.layoutDrawerPlacementBottom'),
                                };
                                const active = (frontend.layoutDrawerMobilePlacement ?? 'auto') === v;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => updateFrontend({ layoutDrawerMobilePlacement: v })}
                                        className="px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {labels[v]}
                                    </button>
                                );
                            })}
                        </div>
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                            {t('settings.frontend.layoutDrawerMobilePlacementHint')}
                        </p>
                    </OverrideField>
                    {/* Tablet band (#413): between the mobile and tablet breakpoints the
                        dashboard flows into columns to gain width, so the docked sidebar
                        should normally give way there too. Same choices as on mobile;
                        only matters once a tablet breakpoint is set in Grid & Mobile. */}
                    <OverrideField
                        {...mark('layoutDrawerTabletPlacement', 'settings.frontend.layoutDrawerTabletPlacement')}
                    >
                        <p className="text-sm mb-1.5" style={{ color: 'var(--text-primary)' }}>
                            {t('settings.frontend.layoutDrawerTabletPlacement')}
                        </p>
                        <div className="flex gap-1.5 flex-wrap">
                            {(['auto', 'floating', 'tabbar', 'sidebar', 'top', 'bottom'] as const).map((v) => {
                                const labels = {
                                    auto: t('settings.frontend.layoutDrawerMobilePlacementAuto'),
                                    floating: t('settings.frontend.layoutDrawerPlacementFloating'),
                                    tabbar: t('settings.frontend.layoutDrawerPlacementTabbar'),
                                    sidebar: t('settings.frontend.layoutDrawerPlacementSidebar'),
                                    top: t('settings.frontend.layoutDrawerPlacementTop'),
                                    bottom: t('settings.frontend.layoutDrawerPlacementBottom'),
                                };
                                const active = (frontend.layoutDrawerTabletPlacement ?? 'auto') === v;
                                return (
                                    <button
                                        key={v}
                                        data-aura-tablet-placement={v}
                                        onClick={() => updateFrontend({ layoutDrawerTabletPlacement: v })}
                                        className="px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {labels[v]}
                                    </button>
                                );
                            })}
                        </div>
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                            {t('settings.frontend.layoutDrawerTabletPlacementHint')}
                        </p>
                    </OverrideField>
                    <Unavailable reason={drawerPinnedReason}>
                        <ToggleRow
                            label={t('settings.frontend.layoutDrawerPinned')}
                            {...mark('layoutDrawerPinned', 'settings.frontend.layoutDrawerPinned')}
                            value={frontend.layoutDrawerPinned ?? false}
                            onChange={(v) => updateFrontend({ layoutDrawerPinned: v })}
                        />
                        <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                            {t('settings.frontend.layoutDrawerPinnedHint')}
                        </p>
                    </Unavailable>
                    {/* Placement-dependent options as an indented sub-group directly under the
                        placement chooser — makes clear which settings depend on the chosen placement.
                        Docked bar placements (top / bottom) have no extra options, so the group is
                        omitted for them to avoid a dangling accent rail. */}
                    {(frontend.layoutDrawerPlacement ?? 'floating') !== 'top' &&
                        (frontend.layoutDrawerPlacement ?? 'floating') !== 'bottom' && (
                            <SubGroup>
                                {((frontend.layoutDrawerPlacement ?? 'floating') === 'floating' ||
                                    (frontend.layoutDrawerPlacement ?? 'floating') === 'tabbar') && (
                                    <>
                                        <p
                                            className="text-[11px] font-semibold uppercase tracking-wide"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('settings.frontend.layoutDrawerHamburger')}
                                        </p>
                                        <OverrideField
                                            {...mark('layoutDrawerSize', 'settings.frontend.layoutDrawerSize')}
                                        >
                                            <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                                {t('settings.frontend.layoutDrawerSize')}
                                            </p>
                                            <div className="flex gap-1.5">
                                                {(['sm', 'md', 'lg'] as const).map((v) => {
                                                    const labels = {
                                                        sm: t('common.sizeSmall'),
                                                        md: t('common.sizeMedium'),
                                                        lg: t('common.sizeLarge'),
                                                    };
                                                    const active = (frontend.layoutDrawerSize ?? 'md') === v;
                                                    return (
                                                        <button
                                                            key={v}
                                                            onClick={() => updateFrontend({ layoutDrawerSize: v })}
                                                            className="px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
                                                            style={{
                                                                background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                                color: active ? '#fff' : 'var(--text-secondary)',
                                                                border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                                            }}
                                                        >
                                                            {labels[v]}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </OverrideField>
                                        <ToggleRow
                                            label={t('settings.frontend.layoutDrawerAutoHide')}
                                            {...mark('layoutDrawerAutoHide', 'settings.frontend.layoutDrawerAutoHide')}
                                            value={frontend.layoutDrawerAutoHide ?? false}
                                            onChange={(v) => updateFrontend({ layoutDrawerAutoHide: v })}
                                        />
                                        <p
                                            className="text-[10px]"
                                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                        >
                                            {t('settings.frontend.layoutDrawerAutoHideHint')}
                                        </p>
                                    </>
                                )}
                                {frontend.layoutDrawerPlacement === 'sidebar' && (
                                    <OverrideField
                                        {...mark(
                                            'layoutDrawerSidebarSide',
                                            'settings.frontend.layoutDrawerSidebarSide',
                                            true,
                                        )}
                                    >
                                        <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                            {t('settings.frontend.layoutDrawerSidebarSide')}
                                        </p>
                                        <div className="flex gap-1.5" data-aura-drawer-side>
                                            {(['left', 'right'] as const).map((v) => {
                                                const active = (frontend.layoutDrawerSidebarSide ?? 'left') === v;
                                                return (
                                                    <button
                                                        key={v}
                                                        onClick={() => updateFrontend({ layoutDrawerSidebarSide: v })}
                                                        className="px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
                                                        style={{
                                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                            color: active ? '#fff' : 'var(--text-secondary)',
                                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                                        }}
                                                    >
                                                        {t(
                                                            v === 'left'
                                                                ? 'settings.frontend.layoutDrawerSidebarLeft'
                                                                : 'settings.frontend.layoutDrawerSidebarRight',
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </OverrideField>
                                )}
                                {frontend.layoutDrawerPlacement === 'sidebar' && (
                                    <div className="grid grid-cols-2 gap-3">
                                        <OverrideField
                                            {...mark('layoutDrawerWidth', 'settings.frontend.layoutDrawerWidth', true)}
                                        >
                                            <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                                {t('settings.frontend.layoutDrawerWidth')}
                                            </p>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="number"
                                                    min={120}
                                                    max={600}
                                                    value={frontend.layoutDrawerWidth ?? 240}
                                                    onChange={(e) => {
                                                        const v = Math.min(
                                                            600,
                                                            Math.max(120, parseInt(e.target.value) || 240),
                                                        );
                                                        updateFrontend({ layoutDrawerWidth: v });
                                                    }}
                                                    className="w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none"
                                                    style={{
                                                        background: 'var(--app-bg)',
                                                        color: 'var(--text-primary)',
                                                        border: '1px solid var(--app-border)',
                                                    }}
                                                />
                                                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                                    px
                                                </span>
                                            </div>
                                        </OverrideField>
                                        <OverrideField
                                            {...mark(
                                                'layoutDrawerTopOffset',
                                                'settings.frontend.layoutDrawerTopOffset',
                                                true,
                                            )}
                                        >
                                            <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                                {t('settings.frontend.layoutDrawerTopOffset')}
                                            </p>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="number"
                                                    min={0}
                                                    max={400}
                                                    value={frontend.layoutDrawerTopOffset ?? 0}
                                                    onChange={(e) => {
                                                        const v = Math.min(
                                                            400,
                                                            Math.max(0, parseInt(e.target.value) || 0),
                                                        );
                                                        updateFrontend({ layoutDrawerTopOffset: v });
                                                    }}
                                                    className="w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none"
                                                    style={{
                                                        background: 'var(--app-bg)',
                                                        color: 'var(--text-primary)',
                                                        border: '1px solid var(--app-border)',
                                                    }}
                                                />
                                                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                                    px
                                                </span>
                                            </div>
                                        </OverrideField>
                                        <OverrideField
                                            {...mark(
                                                'layoutDrawerBottomOffset',
                                                'settings.frontend.layoutDrawerBottomOffset',
                                                true,
                                            )}
                                        >
                                            <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                                {t('settings.frontend.layoutDrawerBottomOffset')}
                                            </p>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="number"
                                                    min={0}
                                                    max={400}
                                                    value={frontend.layoutDrawerBottomOffset ?? 0}
                                                    onChange={(e) => {
                                                        const v = Math.min(
                                                            400,
                                                            Math.max(0, parseInt(e.target.value) || 0),
                                                        );
                                                        updateFrontend({ layoutDrawerBottomOffset: v });
                                                    }}
                                                    className="w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none"
                                                    style={{
                                                        background: 'var(--app-bg)',
                                                        color: 'var(--text-primary)',
                                                        border: '1px solid var(--app-border)',
                                                    }}
                                                />
                                                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                                    px
                                                </span>
                                            </div>
                                        </OverrideField>
                                    </div>
                                )}
                            </SubGroup>
                        )}
                    {/* Bar-only options (placement top / bottom): the section bar mirrors the
                        tab bar, so it exposes the same alignment + hide-mobile-scrollbar controls. */}
                    {((frontend.layoutDrawerPlacement ?? 'floating') === 'top' ||
                        (frontend.layoutDrawerPlacement ?? 'floating') === 'bottom') && (
                        <SubGroup>
                            <OverrideField {...mark('layoutDrawerBarAlignment', 'settings.tabBar.tabsAlignment')}>
                                <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('settings.tabBar.tabsAlignment')}
                                </p>
                                <div className="flex gap-1.5">
                                    {(['left', 'center', 'right', 'stretch'] as const).map((v) => {
                                        const labels = {
                                            left: t('settings.tabBar.alignLeft'),
                                            center: t('settings.tabBar.alignCenter'),
                                            right: t('settings.tabBar.alignRight'),
                                            stretch: t('settings.tabBar.alignStretch'),
                                        };
                                        const active = (frontend.layoutDrawerBarAlignment ?? 'left') === v;
                                        return (
                                            <button
                                                key={v}
                                                onClick={() => updateFrontend({ layoutDrawerBarAlignment: v })}
                                                className="px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
                                                style={{
                                                    background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                    color: active ? '#fff' : 'var(--text-secondary)',
                                                    border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                                }}
                                            >
                                                {labels[v]}
                                            </button>
                                        );
                                    })}
                                </div>
                            </OverrideField>
                            <ToggleRow
                                label={t('settings.tabBar.hideMobileScrollbar')}
                                {...mark('layoutDrawerHideMobileScrollbar', 'settings.tabBar.hideMobileScrollbar')}
                                value={frontend.layoutDrawerHideMobileScrollbar ?? false}
                                onChange={(v) => updateFrontend({ layoutDrawerHideMobileScrollbar: v })}
                            />
                        </SubGroup>
                    )}
                    <OverrideField {...mark('layoutDrawerEntryStyle', 'settings.frontend.layoutDrawerEntryStyle')}>
                        <p className="text-sm mb-1.5" style={{ color: 'var(--text-primary)' }}>
                            {t('settings.frontend.layoutDrawerEntryStyle')}
                        </p>
                        <div className="flex gap-1.5">
                            {(['iconAndName', 'iconOnly', 'nameOnly', 'bulletAndName'] as const).map((v) => {
                                const labels = {
                                    iconAndName: t('settings.frontend.layoutDrawerEntryStyleIconAndName'),
                                    iconOnly: t('settings.frontend.layoutDrawerEntryStyleIconOnly'),
                                    nameOnly: t('settings.frontend.layoutDrawerEntryStyleNameOnly'),
                                    bulletAndName: t('settings.frontend.layoutDrawerEntryStyleBulletAndName'),
                                };
                                const active = (frontend.layoutDrawerEntryStyle ?? 'iconAndName') === v;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => updateFrontend({ layoutDrawerEntryStyle: v })}
                                        className="px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {labels[v]}
                                    </button>
                                );
                            })}
                        </div>
                    </OverrideField>
                    <Unavailable reason={drawerTabsReason}>
                        <OverrideField {...mark('layoutDrawerTabs', 'settings.frontend.layoutDrawerTabs')}>
                            <p className="text-sm mb-1.5" style={{ color: 'var(--text-primary)' }}>
                                {t('settings.frontend.layoutDrawerTabs')}
                            </p>
                            <div className="flex gap-1.5 flex-wrap" data-testid="drawer-tabs-mode">
                                {(['off', 'collapsible', 'expanded'] as const).map((v) => {
                                    const labels = {
                                        off: t('settings.frontend.layoutDrawerTabsOff'),
                                        collapsible: t('settings.frontend.layoutDrawerTabsCollapsible'),
                                        expanded: t('settings.frontend.layoutDrawerTabsExpanded'),
                                    };
                                    const active = (frontend.layoutDrawerTabs ?? 'off') === v;
                                    return (
                                        <button
                                            key={v}
                                            data-value={v}
                                            onClick={() => updateFrontend({ layoutDrawerTabs: v })}
                                            className="px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
                                            style={{
                                                background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                color: active ? '#fff' : 'var(--text-secondary)',
                                                border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                            }}
                                        >
                                            {labels[v]}
                                        </button>
                                    );
                                })}
                            </div>
                            <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('settings.frontend.layoutDrawerTabsHint')}
                            </p>
                        </OverrideField>
                    </Unavailable>
                    <OverrideField
                        {...mark('layoutDrawerIndicatorStyle', 'settings.frontend.layoutDrawerIndicatorStyle')}
                    >
                        <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('settings.frontend.layoutDrawerIndicatorStyle')}
                        </p>
                        <div className="flex gap-1.5 flex-wrap">
                            {(['text', 'underline', 'filled', 'pills'] as const).map((v) => {
                                const labels = {
                                    text: t('settings.tabBar.styleText'),
                                    underline: t('settings.tabBar.styleUnderline'),
                                    filled: t('settings.tabBar.styleFilled'),
                                    pills: t('settings.tabBar.stylePills'),
                                };
                                const active = (frontend.layoutDrawerIndicatorStyle ?? 'filled') === v;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => updateFrontend({ layoutDrawerIndicatorStyle: v })}
                                        className="px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {labels[v]}
                                    </button>
                                );
                            })}
                        </div>
                    </OverrideField>
                    {/* Size fields side by side */}
                    <div className="grid grid-cols-3 gap-3">
                        <OverrideField
                            {...mark('layoutDrawerFontSize', 'settings.frontend.layoutDrawerFontSize', true)}
                        >
                            <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('settings.frontend.layoutDrawerFontSize')}
                            </p>
                            <div className="flex items-center gap-2">
                                <input
                                    type="number"
                                    min={10}
                                    max={28}
                                    value={frontend.layoutDrawerFontSize ?? 14}
                                    onChange={(e) => {
                                        const v = Math.min(28, Math.max(10, parseInt(e.target.value) || 14));
                                        updateFrontend({ layoutDrawerFontSize: v });
                                    }}
                                    className="w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-primary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                />
                                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                    px
                                </span>
                            </div>
                        </OverrideField>
                        <OverrideField
                            {...mark('layoutDrawerIconSize', 'settings.frontend.layoutDrawerIconSize', true)}
                        >
                            <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('settings.frontend.layoutDrawerIconSize')}
                            </p>
                            <div className="flex items-center gap-2">
                                <input
                                    type="number"
                                    min={10}
                                    max={40}
                                    value={frontend.layoutDrawerIconSize ?? 16}
                                    onChange={(e) => {
                                        const v = Math.min(40, Math.max(10, parseInt(e.target.value) || 16));
                                        updateFrontend({ layoutDrawerIconSize: v });
                                    }}
                                    className="w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-primary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                />
                                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                    px
                                </span>
                            </div>
                        </OverrideField>
                        <OverrideField
                            {...mark('layoutDrawerEntryHeight', 'settings.frontend.layoutDrawerEntryHeight', true)}
                        >
                            <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('settings.frontend.layoutDrawerEntryHeight')}
                            </p>
                            <div className="flex items-center gap-2">
                                <input
                                    type="number"
                                    min={32}
                                    max={120}
                                    value={frontend.layoutDrawerEntryHeight ?? 48}
                                    onChange={(e) => {
                                        const v = Math.min(120, Math.max(32, parseInt(e.target.value) || 48));
                                        updateFrontend({ layoutDrawerEntryHeight: v });
                                    }}
                                    className="w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-primary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                />
                                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                    px
                                </span>
                            </div>
                        </OverrideField>
                    </div>
                    <div className="border-t pt-3" style={{ borderColor: 'var(--app-border)' }}>
                        <OverrideField {...mark('layoutDrawerItems', 'settings.frontend.layoutDrawerItems')}>
                            <p className="text-sm mb-1.5" style={{ color: 'var(--text-primary)' }}>
                                {t('settings.frontend.layoutDrawerItems')}
                            </p>
                            <div className="space-y-1.5">
                                {items.map((item) => (
                                    <LayoutMenuItemRow
                                        key={item.id}
                                        item={item}
                                        onUpdate={(patch) => updateItem(item.id, patch)}
                                        onRemove={() => removeItem(item.id)}
                                        onMove={(dir) => moveItem(item.id, dir)}
                                        canMoveUp={canMoveMenuItem(items, item.id, -1)}
                                        canMoveDown={canMoveMenuItem(items, item.id, 1)}
                                        host={itemHost}
                                        defaultExpanded={item.id === addedId}
                                        t={t}
                                    />
                                ))}
                            </div>
                            <div className="flex gap-1.5 mt-2 flex-wrap">
                                {(['clock', 'datapoint', 'text', 'widget', 'idleReturn'] as const).map((type) => {
                                    const label = t(menuItemTypeLabelKey(type));
                                    return (
                                        <button
                                            key={type}
                                            onClick={() => addItem(type)}
                                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
                                            style={{
                                                background: 'var(--app-bg)',
                                                color: 'var(--text-secondary)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                        >
                                            <Plus size={11} /> {label}
                                        </button>
                                    );
                                })}
                            </div>
                        </OverrideField>
                    </div>
                </div>
            )}
        </div>
    );
}
