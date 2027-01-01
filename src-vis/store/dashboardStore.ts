import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { managedStorage, flushKey, withSuppressedDirty, isFrontendReadOnly } from './persistManager';
import { stripAccessLayouts } from '../utils/accessContent';
import { useGroupDefsStore, newGroupDefId } from './groupDefsStore';
import { cloneWidget, finishClone, makeIdDeduper, newCloneScope, remapWidgetRefs } from '../utils/widgetCopy';
import { migrateTimerStatusItems, withStatusColumnsItems } from '../utils/headerItems';
import { slugify } from '../utils/slugify';
import type { WidgetConfig, WidgetCondition, BadgeDef, BadgeAggregate, BackgroundImage } from '../types';
import type { RecipeOrigin } from '../utils/recipeOrigin';
import { KEEP_PIN, type PinProtected, type PinRelock } from '../utils/pinLock';
import type { AllVars } from '../themes';
import type { SwipeAction } from '../utils/swipeNav';

// ── Menu extras (clock / datapoint / static text / widget) ────────────────────
// The three navigation chromes — header, tab bar and section menu — all host the
// same kind of extra element. Only the position axis differs, so the content
// fields live in one shared base and each host adds its own `position`.

export type MenuItemType = 'clock' | 'datapoint' | 'text' | 'widget' | 'idleReturn';

/**
 * What a click on the header title or the menu title does (#922). Unset or
 * 'none' = a plain label. 'home' = the layout's default section + default tab,
 * the same target as the idle return.
 */
export type TitleAction =
    | { kind: 'none' }
    | { kind: 'home' }
    | { kind: 'link-tab'; layoutId: string; tabId: string; sectionId?: string }
    | { kind: 'link-external'; url: string; newTab?: boolean };

export interface MenuItemContent {
    id: string;
    type: MenuItemType;
    // clock
    clockDisplay?: 'time' | 'date' | 'datetime';
    clockShowSeconds?: boolean;
    clockDateLength?: 'short' | 'long';
    clockCustomFormat?: string;
    // datapoint
    datapointId?: string;
    datapointTemplate?: string;
    // static text
    text?: string;
    /**
     * idleReturn — minutes the auto-return is paused for when this chip is
     * tapped. A pause with an end, not a switch: an "off" nobody remembers to
     * undo leaves a wall tablet parked on a secondary tab for days (#638).
     */
    idleReturnMinutes?: number;
    /** idleReturn — icon and label, icon only or label only. Default: both. */
    idleReturnShow?: 'both' | 'icon' | 'text';
    /** idleReturn — draw the chip's frame (border, tint while paused). Default: yes. */
    idleReturnBackground?: boolean;
    // widget — either a reference to a widget that lives on some dashboard tab
    // (`widgetId`, kept in sync with it) or an instance owned by this item
    // (`widget`, edited in the admin). `widget` wins when both are set.
    widgetId?: string;
    widget?: WidgetConfig;
    /**
     * Slot size in px — dragged on the preview in the element editor. A fresh
     * slot starts at the box the widget type has on a dashboard; undefined is
     * only left by configs written before that (bar: 120×32, block: full
     * width × 120).
     */
    widgetWidth?: number;
    widgetHeight?: number;
    /** Draw the widget's card (background/border/padding). Default: bare. */
    widgetCard?: boolean;
}

/** Extra element in the tab bar, placed left / centre / right of the tabs. */
export interface TabBarItem extends MenuItemContent {
    position: 'left' | 'center' | 'right';
}

// Extra element rendered in the layout menu (LayoutDrawer). Same content shapes as
// TabBarItem, but positioned above (top) or below (bottom) the layout list instead
// of left/center/right.
export interface LayoutMenuItem extends MenuItemContent {
    position: 'top' | 'bottom';
    /** Extra space in px above this element. */
    marginTop?: number;
    /** Extra space in px below this element. */
    marginBottom?: number;
    /**
     * Horizontal alignment inside the stacked menu column (sidebar / overlay).
     * Default `left`. The docked top / bottom bar hosts elements inline and ignores it.
     */
    align?: 'left' | 'center' | 'right';
}

/**
 * Extra element in the frontend header. `left` sits next to the dashboard title,
 * `right` in front of the connection badge / bell / admin / theme buttons.
 *
 * Before this existed the header had exactly one hard-wired clock and one
 * hard-wired datapoint slot; `deriveHeaderItems` (utils/menuItems) keeps those
 * old configs rendering by projecting them onto this list.
 */
export interface HeaderItem extends MenuItemContent {
    position: 'left' | 'right';
}

export interface TabBarSettings {
    height?: number; // px, default ~40
    background?: string; // CSS color or var(--...)
    activeColor?: string; // active tab text + indicator
    inactiveColor?: string; // inactive tab text
    indicatorStyle?: 'text' | 'underline' | 'filled' | 'pills';
    /**
     * Which edge the `underline` indicator sits on. `auto` (default) follows the
     * bar: a footer bar draws the line above the tab, a header bar below it, so
     * the marker always faces the dashboard. `top`/`bottom` pin it regardless.
     */
    indicatorSide?: 'auto' | 'top' | 'bottom';
    fontSize?: number | 'sm' | 'md' | 'lg'; // px when number; legacy keyword sizes still resolved
    iconSize?: number; // tab icon size in px, default 14
    tabsAlignment?: 'left' | 'center' | 'right' | 'stretch'; // navigation tabs position ('stretch' spreads the tabs evenly over the full bar width)
    hideMobileScrollbar?: boolean; // hide the scroll bar ("Laufleiste") under the tabs on phones and touch tablets
    showSingle?: boolean; // show the tab bar even when the section has only a single tab
    hidden?: boolean; // never show the tab bar in the frontend (tabs stay reachable via URL / section menu); the editor keeps it
    position?: 'top' | 'bottom'; // render the bar above the dashboard (default) or as a footer
    items?: TabBarItem[];
}

/**
 * Merge a global tab-bar config with an optional per-layout/-section override.
 * Every defined appearance field in the override wins; undefined fields inherit
 * the global value.
 *
 * `items` are ADDITIVE, not a whole-array override: inherited (global → layout)
 * items are authoritative and always kept; the override may only ADD further
 * items. Duplicate ids are collapsed keeping the first (inherited) occurrence, so
 * a stale per-scope snapshot of an inherited item can neither shadow it nor freeze
 * it at an outdated value — global item edits always propagate to every scope.
 */
export function resolveTabBarSettings(
    global: TabBarSettings | undefined,
    layout: TabBarSettings | undefined,
): TabBarSettings {
    const merged: TabBarSettings = { ...(global ?? {}) };
    const ov = layout ?? {};
    (Object.keys(ov) as (keyof TabBarSettings)[]).forEach((k) => {
        if (k === 'items') return; // items are merged below, not overridden
        if (ov[k] !== undefined) (merged as Record<string, unknown>)[k] = ov[k];
    });
    const baseItems = global?.items ?? [];
    const ownItems = ov.items ?? [];
    if (baseItems.length || ownItems.length) {
        const seen = new Set<string>();
        const items: TabBarItem[] = [];
        for (const it of [...baseItems, ...ownItems]) {
            if (it && !seen.has(it.id)) {
                seen.add(it.id);
                items.push(it);
            }
        }
        merged.items = items;
    }
    return merged;
}

// ── Per-layout overrideable settings ──────────────────────────────────────────
// All fields are optional; undefined = inherit from global.
export interface LayoutSettings {
    // Theme
    themeId?: string;
    // Design for one brightness only (#1048) — used while the mode datapoint or
    // the browser asks for that brightness; themeId stays the single choice.
    themeIdLight?: string;
    themeIdDark?: string;
    // What switches this layout/section between light and dark (#1063) — the
    // global setting's values; `fixed` keeps the scope on its design while the
    // rest of the dashboard follows the datapoint or the browser.
    brightnessSource?: 'fixed' | 'datapoint' | 'browser';
    customVars?: Partial<AllVars>;
    // Brightness-specific halves of the same override set (#640) — laid on top
    // of customVars when a light / dark theme is the one being rendered.
    customVarsLight?: Partial<AllVars>;
    customVarsDark?: Partial<AllVars>;
    // CSS
    customCSS?: string;
    customCSSEnabled?: boolean;
    customCSSInEditor?: boolean;
    // JS
    customJS?: string;
    customJSEnabled?: boolean;
    customJSInEditor?: boolean;
    // Typography
    fontScale?: number;
    controlScale?: number;
    // Spacing (Theme section)
    gridGap?: number;
    widgetPadding?: number;
    // Grid & Mobile
    gridRowHeight?: number;
    gridSnapX?: number;
    mobileBreakpoint?: number;
    mobileCols?: number;
    tabletBreakpoint?: number;
    tabletCols?: number;
    landscapeCols?: number;
    landscapeMaxHeight?: number;
    flowFill?: 'count' | 'height' | 'compact';
    gridWidthMode?: 'fixed' | 'fluid';
    gridCenter?: boolean;
    fluidDesignWidth?: number;
    fluidPerTab?: boolean;
    fluidMinScale?: number;
    fluidMaxScale?: number;
    gridHeightMode?: 'fixed' | 'scale' | 'fill';
    hideGridScrollbar?: boolean;
    // Guidelines
    guidelinesEnabled?: boolean;
    guidelinesWidth?: number;
    guidelinesHeight?: number;
    guidelinesShowInFrontend?: boolean;
    guidelinesShowResolution?: boolean;
    // Tab bar appearance & items
    tabBar?: TabBarSettings;

    // ── Layout-only overrides (global → layout; no section level) ────────────
    // These frame settings belong to a whole layout, not an individual section,
    // so useEffectiveSettings merges them from the layout level only.
    // Layout drawer / left-hand menu
    layoutDrawerEnabled?: boolean;
    layoutDrawerShowSingle?: boolean; // show the section menu even with a single section
    layoutDrawerSize?: 'sm' | 'md' | 'lg';
    layoutDrawerAutoHide?: boolean;
    layoutDrawerPlacement?: 'floating' | 'tabbar' | 'sidebar' | 'top' | 'bottom';
    layoutDrawerMobilePlacement?: 'auto' | 'floating' | 'tabbar' | 'sidebar' | 'top' | 'bottom';
    layoutDrawerTabletPlacement?: 'auto' | 'floating' | 'tabbar' | 'sidebar' | 'top' | 'bottom';
    layoutDrawerSidebarSide?: 'left' | 'right';
    layoutDrawerWidth?: number;
    layoutDrawerTopOffset?: number;
    layoutDrawerBottomOffset?: number;
    layoutDrawerShowTitle?: boolean;
    layoutDrawerTitle?: string;
    layoutDrawerTitleAction?: TitleAction; // click on the menu title (#922)
    layoutDrawerTitleMarginTop?: number;
    layoutDrawerTitleMarginBottom?: number;
    layoutDrawerEntryStyle?: 'iconAndName' | 'iconOnly' | 'nameOnly' | 'bulletAndName';
    layoutDrawerEntryHeight?: number;
    layoutDrawerIndicatorStyle?: 'text' | 'underline' | 'filled' | 'pills';
    layoutDrawerFontSize?: number;
    layoutDrawerIconSize?: number;
    // Tabs as sub-entries in the stacked section menu (#951). Layout-wide; a section
    // may set its own value in section.settings, read per entry by the menu itself.
    layoutDrawerTabs?: 'off' | 'collapsible' | 'expanded';
    // Horizontal-bar placement only (top/bottom): where the section entries sit and
    // whether the mobile scroll indicator is hidden — mirrors the tab bar.
    layoutDrawerBarAlignment?: 'left' | 'center' | 'right' | 'stretch';
    layoutDrawerHideMobileScrollbar?: boolean;
    // Tab-bar placement: hamburger stays fixed instead of scrolling with the tabs.
    layoutDrawerPinned?: boolean;
    layoutDrawerItems?: LayoutMenuItem[];
    // Header
    showHeader?: boolean;
    headerTitle?: string;
    headerTitleAction?: TitleAction; // click on the header title (#922)
    showConnectionBadge?: boolean;
    showAdminLink?: boolean;
    showMessageBell?: boolean;
    headerClockEnabled?: boolean;
    headerClockDisplay?: 'time' | 'date' | 'datetime';
    headerClockShowSeconds?: boolean;
    headerClockDateLength?: 'short' | 'long';
    headerClockCustomFormat?: string;
    headerDatapoint?: string;
    headerDatapointTemplate?: string;
    /**
     * Extra header elements. Undefined = derive from the legacy single-clock /
     * single-datapoint fields above (see utils/menuItems#deriveHeaderItems); an
     * empty array means "no extras", not "fall back".
     */
    headerItems?: HeaderItem[];
    // Navigation (idle-return)
    idleReturnEnabled?: boolean;
    idleReturnDelay?: number;
    // Idle state of the device (#822)
    idleStateEnabled?: boolean;
    idleStateDelay?: number;
    // Swipe navigation (#908) — per section switchable
    swipeNavEnabled?: boolean;
    swipeNavHorizontal?: SwipeAction;
    swipeNavVertical?: SwipeAction;
    swipeNavWrap?: boolean;
    // Icons for offline devices (#290) — layout level only: a device shows a
    // layout, so a section cannot sensibly switch its icon source.
    iconsOffline?: boolean;
}

export interface Tab {
    id: string;
    name: string;
    slug: string;
    widgets: WidgetConfig[];
    icon?: string; // icon name from WIDGET_ICON_MAP
    hideLabel?: boolean; // show only icon, hide text
    disabled?: boolean; // hidden in frontend, shown grayed-out in editor
    hidden?: boolean; // removed from the tab bar, but still reachable via its direct slug URL
    conditions?: WidgetCondition[]; // DP-based style/visibility conditions for tab button
    badges?: BadgeDef[]; // own overlay badges on the tab button
    badgeAggregate?: BadgeAggregate; // auto-count of widgets on this tab that show a badge
    pin?: string; // PIN gate: the tab's content only renders after this code was entered
    pinProtected?: boolean; // adapter marker on a redacted stub — content lives server-side
    pinLength?: number; // digit count of the PIN (keypad hint), never the PIN itself
    pinRelock?: PinRelock; // 'leave' (default) re-locks on navigating away, 'session' until reload
    pinHideLock?: boolean; // no padlock on the tab button - the gate stays, only the badge goes (#692)
    pinShowMarkers?: boolean; // conditions + own badges stay visible while locked (DP ids become readable) (#944)
    pinFrom?: string; // vault key of the section/tab whose PIN this one follows (linked PIN)
    pinCode?: string; // id of the named PIN (vault `codes`) this view uses - no secret, only the id
    access?: AccessRule; // only these ioBroker users/groups see the tab (#1091); enforced by the adapter
    accessProtected?: boolean; // adapter marker on a stub whose content only some users get (#1091)
    accessLocked?: boolean; // stub drawn with a padlock and „no permission“ (adapter option accessShowLocked)
    idleReturnExempt?: boolean; // never left automatically by the idle-return timer (#638)
    /** Grid fills the window in width and height (true) or stays fixed (false); unset = the section's grid settings (#1147). */
    gridFill?: boolean;
    /** Background image behind this tab's widgets; unset = the section's, then the layout's (#442). */
    backgroundImage?: BackgroundImage;
    /**
     * Linked tab (#896): this tab shows the widgets of the tab it points at instead
     * of its own (`widgets` stays empty). Name, icon, slug, order, conditions and
     * badges are this tab's own; the content and the PIN are the original's.
     */
    link?: TabLink;
    recipe?: RecipeOrigin; // made by the page assistant: template, choices and fingerprint (#1089)
}

/** One page built again from a newer template (applyRecipePages). */
export interface RecipePageChange {
    sectionId: string;
    tabId: string;
    widgets: WidgetConfig[];
    recipe: RecipeOrigin;
    /** Leave the page alone and put the new one behind it. */
    asNew?: { id: string; name: string };
}

/** Where a linked tab takes its content from — tab ids are only unique per section. */
/**
 * Visibility per ioBroker user (#1091): only the named users and the members of
 * the named groups see the section or tab. Names without `system.user.` /
 * `system.group.`. Empty lists = everybody.
 */
export interface AccessRule {
    users?: string[];
    groups?: string[];
}

export interface TabLink {
    sectionId: string;
    tabId: string;
}

/**
 * A Section ("Bereich") is the middle navigation level between a layout and its
 * tabs. Sections of the active layout are listed in the left-hand drawer menu.
 * Field-compatible with the pre-v3 DashboardLayout so the migration is a rehang.
 */
export interface Section {
    id: string;
    name: string;
    slug: string;
    tabs: Tab[];
    activeTabId: string;
    defaultTabId?: string; // tab shown when the section opens without a tab slug
    icon?: string; // icon name (Iconify ID or lucide PascalCase) for the section menu
    hidden?: boolean; // removed from the section menu, but still reachable via its direct slug URL
    conditions?: WidgetCondition[]; // DP-based style/visibility conditions for the section menu entry (#907)
    badges?: BadgeDef[]; // own overlay badges on the section menu entry
    badgeAggregate?: BadgeAggregate; // auto-count of widgets across the section's tabs that show a badge
    pin?: string; // PIN gate for the whole section (its tabs included)
    pinProtected?: boolean; // adapter marker on a redacted stub — content lives server-side
    pinLength?: number; // digit count of the PIN (keypad hint), never the PIN itself
    pinRelock?: PinRelock; // 'leave' (default) re-locks on navigating away, 'session' until reload
    pinHideLock?: boolean; // no padlock on the section menu entry - the gate stays, only the badge goes (#692)
    pinShowMarkers?: boolean; // menu entry's conditions + own badges stay visible while locked (#944)
    pinFrom?: string; // vault key of the section/tab whose PIN this one follows (linked PIN)
    pinCode?: string; // id of the named PIN (vault `codes`) this view uses - no secret, only the id
    access?: AccessRule; // only these ioBroker users/groups see the section (#1091); enforced by the adapter
    accessProtected?: boolean; // adapter marker on a stub whose content only some users get (#1091)
    accessLocked?: boolean; // stub drawn with a padlock and „no permission“ (adapter option accessShowLocked)
    settings?: LayoutSettings; // per-section content overrides (undefined = inherit)
    /** Background image for every tab of the section that sets none itself; unset = the layout's (#442). */
    backgroundImage?: BackgroundImage;
}

/**
 * A Layout is the top-level container, reachable by its own URL (`/view/<slug>`).
 * It is NOT device-bound; each end device simply opens the layout URL it needs,
 * so the section menus of different layouts never mix.
 */
export interface DashboardLayout {
    id: string;
    name: string;
    slug: string;
    sections: Section[];
    activeSectionId: string;
    defaultSectionId?: string; // section shown when the layout opens without a section slug
    icon?: string; // reserved for a future layout switcher
    hidden?: boolean; // reserved (layout-level hide)
    settings?: LayoutSettings; // layout-level overrides; layoutDrawerEnabled lives here
    /** Background image for every tab of the layout whose tab and section set none (#442). */
    backgroundImage?: BackgroundImage;
}

// ── helpers ───────────────────────────────────────────────────────────────────

const DEFAULT_TAB: Tab = { id: 'default', name: 'Dashboard', slug: 'dashboard', widgets: [] };

function makeDefaultSection(): Section {
    return { id: 'section-default', name: 'Standard', slug: 'default', tabs: [DEFAULT_TAB], activeTabId: 'default' };
}

function makeDefaultLayout(): DashboardLayout {
    return {
        id: 'layout-default',
        name: 'Standard',
        slug: 'default',
        sections: [makeDefaultSection()],
        activeSectionId: 'section-default',
    };
}

/** Apply fn to the layout with the given id */
function patchLayout(
    layouts: DashboardLayout[],
    layoutId: string,
    fn: (l: DashboardLayout) => DashboardLayout,
): DashboardLayout[] {
    return layouts.map((l) => (l.id === layoutId ? fn(l) : l));
}

/** The currently-selected section of a layout (falls back to the first). */
function activeSectionOf(l: DashboardLayout | undefined): Section | undefined {
    if (!l) return undefined;
    return l.sections.find((sec) => sec.id === l.activeSectionId) ?? l.sections[0];
}

/** Apply fn to the section with the given id inside the given layout. */
function patchSection(
    layouts: DashboardLayout[],
    layoutId: string,
    sectionId: string,
    fn: (sec: Section) => Section,
): DashboardLayout[] {
    return patchLayout(layouts, layoutId, (l) => ({
        ...l,
        sections: l.sections.map((sec) => (sec.id === sectionId ? fn(sec) : sec)),
    }));
}

/** Apply fn to the active section of the active layout (used by tab/widget CRUD). */
function patchActiveSection(s: DashboardState, fn: (sec: Section) => Section): DashboardLayout[] {
    const layout = s.layouts.find((l) => l.id === s.activeLayoutId) ?? s.layouts[0];
    const sec = activeSectionOf(layout);
    if (!layout || !sec) return s.layouts;
    return patchSection(s.layouts, layout.id, sec.id, fn);
}

function ensureSlugs(tabs: Tab[]): Tab[] {
    const seen = new Set<string>();
    return tabs.map((t) => {
        if (!t.slug) {
            const base = slugify(t.name ?? t.id);
            let slug = base;
            let i = 2;
            while (seen.has(slug)) slug = `${base}-${i++}`;
            seen.add(slug);
            return { ...t, slug };
        }
        seen.add(t.slug);
        return t;
    });
}

function layoutHoldsWidget(layouts: DashboardLayout[], layoutId: string, widgetId: string): boolean {
    const l = layouts.find((x) => x.id === layoutId);
    return !!l?.sections.some((sec) => sec.tabs.some((t) => t.widgets.some((w) => w.id === widgetId)));
}

function uniqueLayoutSlug(base: string, layouts: DashboardLayout[]): string {
    const seen = new Set(layouts.map((l) => l.slug));
    let slug = base;
    let i = 2;
    while (seen.has(slug)) slug = `${base}-${i++}`;
    return slug;
}

function uniqueTabSlug(base: string, tabs: Tab[]): string {
    const seen = new Set(tabs.map((t) => t.slug));
    let slug = base;
    let i = 2;
    while (seen.has(slug)) slug = `${base}-${i++}`;
    return slug;
}

function uniqueSectionSlug(base: string, sections: Section[]): string {
    const seen = new Set(sections.map((sec) => sec.slug));
    let slug = base;
    let i = 2;
    while (seen.has(slug)) slug = `${base}-${i++}`;
    return slug;
}

// ── GROUP widget helpers ──────────────────────────────────────────────────────

/**
 * Copy the tabs of a section/layout for a duplicate: every widget (and every
 * nested group child) gets a fresh id, and widget references inside the copy are
 * rewritten to the copies. One scope spans all tabs, so a click action pointing
 * at a widget on a sibling tab follows the duplicate instead of the original.
 */
function copyTabs<T extends Tab>(tabs: T[]): T[] {
    const scope = newCloneScope();
    const copied = tabs.map((tab) => ({ ...tab, widgets: tab.widgets.map((w) => cloneWidget(w, scope)) }));
    return remapWidgetRefs(copied, finishClone(scope));
}

/**
 * Migrate a GROUP widget from the old format (options.children) to the new
 * format (options.defId + groupDefsStore). Handles nested GROUP widgets.
 */
function migrateGroupWidget(w: WidgetConfig): WidgetConfig {
    if (w.type !== 'group') return w;
    if (w.options?.defId && !w.options?.children) return w; // already migrated
    const children = ((w.options?.children ?? []) as WidgetConfig[]).map(migrateGroupWidget);
    const defId = newGroupDefId();
    useGroupDefsStore.getState().setDef(defId, children);
    const { children: _removed, ...restOptions } = (w.options ?? {}) as Record<string, unknown>;
    return { ...w, options: { ...restOptions, defId } };
}

// ── state ─────────────────────────────────────────────────────────────────────

interface DashboardState {
    layouts: DashboardLayout[];
    activeLayoutId: string;
    editMode: boolean;

    // ── Layout CRUD ──────────────────────────────────────────────────────────
    addLayout: (name: string) => void;
    addLayoutFromImport: (layoutData: Omit<DashboardLayout, 'id'>) => void;
    duplicateLayout: (id: string, newName: string) => void;
    removeLayout: (id: string) => void;
    renameLayout: (id: string, name: string) => void;
    setLayoutSlug: (id: string, slug: string) => void;
    setLayoutIcon: (id: string, icon: string | undefined) => void;
    setLayoutHidden: (id: string, hidden: boolean) => void;
    setLayoutBackgroundImage: (id: string, image: BackgroundImage | undefined) => void;
    reorderLayouts: (fromIndex: number, toIndex: number) => void;
    setActiveLayout: (id: string) => void;

    // ── Section CRUD (on activeLayoutId) ─────────────────────────────────────
    addSection: (name: string) => void;
    addSectionFromImport: (sectionData: Omit<Section, 'id'>) => void;
    duplicateSection: (id: string, newName: string) => void;
    /**
     * Move or copy a whole section (with its tabs and widgets) from one layout into
     * a different layout. Move detaches it from the source (refused when it is the
     * source layout's only section); copy leaves the source untouched. Navigates to
     * the target layout so the moved/copied section becomes visible.
     */
    moveSectionToLayout: (
        sectionId: string,
        srcLayoutId: string,
        targetLayoutId: string,
        mode: 'move' | 'copy',
    ) => void;
    removeSection: (id: string) => void;
    /** Merge server-vault content back onto the redacted stubs (admin editor). */
    mergeProtectedContent: (
        entries: Record<
            string,
            {
                scope: 'section' | 'tab' | 'widget';
                pinRelock?: PinRelock;
                content: unknown;
                /**
                 * The protection is gone (the adapter restored this view and forgot
                 * the vault entry) — take the content, but leave no PIN behind.
                 */
                open?: boolean;
            }
        >,
    ) => void;
    renameSection: (id: string, name: string) => void;
    setSectionSlug: (id: string, slug: string) => void;
    setSectionIcon: (id: string, icon: string | undefined) => void;
    setSectionHidden: (id: string, hidden: boolean) => void;
    /** Patch arbitrary fields of a section on the active layout (e.g. badges). */
    updateSection: (id: string, patch: Partial<Section>) => void;
    reorderSections: (fromIndex: number, toIndex: number) => void;
    setActiveSection: (id: string) => void;
    setActiveLayoutAndSection: (layoutId: string, sectionId: string) => void;
    setDefaultSection: (layoutId: string, sectionId: string) => void;
    /** Update per-section content settings */
    updateSectionSettings: (layoutId: string, sectionId: string, patch: Partial<LayoutSettings>) => void;
    /**
     * PIN fields of one section (tabId null) or tab in any layout — the
     * „Zugriffsschutz“ overview edits views outside the active layout.
     */
    patchPinView: (
        layoutId: string,
        sectionId: string,
        tabId: string | null,
        // `access`: who sees the view (#1091), edited on the same page.
        patch: Partial<PinProtected> & { access?: AccessRule },
    ) => void;
    clearSectionSettings: (layoutId: string, sectionId: string, key: keyof LayoutSettings) => void;

    // ── Tab CRUD (on active section of activeLayoutId) ───────────────────────
    addTab: (name: string) => void;
    addTabFromImport: (tabData: Omit<Tab, 'id'>) => void;
    /**
     * Pages built again from a newer template (#1089), in any section of `layoutId`: the
     * widgets replaced (everything else of the tab stays), or with `asNew` a tab of its own
     * behind the old one, which is then not offered this version again.
     */
    applyRecipePages: (layoutId: string, changes: RecipePageChange[]) => void;
    /** Pass over a template version for one page; `undefined` offers it again. */
    skipRecipeUpdate: (layoutId: string, sectionId: string, tabId: string, rev: string | undefined) => void;
    removeTab: (id: string) => void;
    renameTab: (id: string, name: string) => void;
    updateTab: (
        id: string,
        patch: Partial<
            Pick<
                Tab,
                | 'name'
                | 'slug'
                | 'icon'
                | 'hideLabel'
                | 'disabled'
                | 'hidden'
                | 'idleReturnExempt'
                | 'gridFill'
                | 'conditions'
                | 'access'
                | 'pin'
                | 'pinRelock'
                | 'pinHideLock'
                | 'pinShowMarkers'
                | 'pinFrom'
                | 'pinCode'
                // Cleared together with `pin` when the protection is removed — a
                // leftover stub flag would keep the view locked with no PIN.
                | 'pinProtected'
                | 'pinLength'
                | 'badges'
                | 'badgeAggregate'
                | 'backgroundImage'
                // Re-point a linked tab (#896) at another original.
                | 'link'
                | 'recipe'
            >
        >,
    ) => void;
    setTabSlug: (id: string, slug: string) => void;
    setActiveTab: (id: string) => void;
    /** Navigate to a layout/section/tab. sectionId is auto-resolved from tabId when omitted. */
    setActiveLayoutAndTab: (layoutId: string, tabId: string, sectionId?: string) => void;
    reorderTabs: (fromIndex: number, toIndex: number) => void;
    /** Default tab of a section within the active layout (opened when no tab slug is given). */
    setDefaultTab: (sectionId: string, tabId: string) => void;
    /**
     * Move or copy a whole tab (with its widgets) from one section into any other
     * section — of the same or a different layout. Source is given explicitly so it
     * works from both the editor and the layouts admin list. Navigates to the target
     * so the moved/copied tab becomes visible.
     */
    moveTabToSection: (
        tabId: string,
        srcLayoutId: string,
        srcSectionId: string,
        targetLayoutId: string,
        targetSectionId: string,
        mode: 'move' | 'copy',
    ) => void;
    /**
     * Add a linked tab (#896) to the target section that shows the source tab's
     * widgets. A link to a linked tab points at its original instead. Navigates to
     * the new tab like moveTabToSection.
     */
    linkTabToSection: (
        tabId: string,
        srcLayoutId: string,
        srcSectionId: string,
        targetLayoutId: string,
        targetSectionId: string,
    ) => void;

    // ── Widget CRUD ──────────────────────────────────────────────────────────
    addWidget: (widget: WidgetConfig) => void;
    addWidgetToTab: (tabId: string, widget: WidgetConfig) => void;
    /** Adds `widget` to the tab that holds `hostId`, in any layout or section; false when no tab holds it. */
    addWidgetBeside: (hostId: string, widget: WidgetConfig) => boolean;
    removeWidget: (id: string) => void;
    removeWidgetInTab: (tabId: string, widgetId: string) => void;
    updateWidget: (id: string, config: Partial<WidgetConfig>) => void;
    updateWidgetInTab: (tabId: string, widgetId: string, config: Partial<WidgetConfig>) => void;
    updateLayouts: (widgets: WidgetConfig[]) => void;
    rescaleAllWidgetsX: (factor: number) => void;

    /** Cross-layout variants – operate on an explicit layoutId */
    addWidgetToLayoutTab: (layoutId: string, tabId: string, widget: WidgetConfig) => void;
    removeWidgetFromLayoutTab: (layoutId: string, tabId: string, widgetId: string) => void;
    updateWidgetInLayoutTab: (layoutId: string, tabId: string, widgetId: string, config: Partial<WidgetConfig>) => void;
    /** Patch a widget by id wherever it sits — every section/tab of `layoutId`, or of
     *  every layout when omitted. For views that render their own layout/tab instead of
     *  the store's active ones (frontend, popup embeds), where updateWidget misses (#731). */
    updateWidgetById: (widgetId: string, config: Partial<WidgetConfig>, layoutId?: string) => void;

    setEditMode: (editMode: boolean) => void;

    /** Update per-layout settings (pass undefined values to clear individual fields) */
    updateLayoutSettings: (layoutId: string, patch: Partial<LayoutSettings>) => void;
    /** Clear all per-layout settings for a layout (revert to global) */
    clearLayoutSettings: (layoutId: string, key: keyof LayoutSettings) => void;
}

// ── store ─────────────────────────────────────────────────────────────────────

/** Layout fields a widget stub decides — where the widget sits now. */
const WIDGET_PLACE_FIELDS = [
    'gridPos',
    'layout',
    'mobileOrder',
    'tabletOrder',
    'tabletCol',
    'tabletWide',
    'mobileCol',
    'mobileWide',
    'tabletBandCols',
    'mobileBandCols',
    'tabletBandWidths',
    'mobileBandWidths',
] as const;

/** Swap the widget stubs of `tab` for their vault content (mergeProtectedContent). */
function mergeProtectedWidgets(
    tab: Tab,
    entries: Record<string, { pinRelock?: PinRelock; content: unknown; open?: boolean }>,
): Tab {
    let changed = false;
    const widgets = (tab.widgets ?? []).map((w) => {
        const e = entries[`widget:${w.id}`];
        const c = e?.content as WidgetConfig | undefined;
        if (!c || typeof c !== 'object') return w;
        changed = true;
        const place: Partial<WidgetConfig> = {};
        for (const f of WIDGET_PLACE_FIELDS) if (w[f] !== undefined) Object.assign(place, { [f]: w[f] });
        return {
            ...c,
            ...place,
            id: w.id,
            pin: e?.open ? undefined : KEEP_PIN,
            pinCode: e?.open ? undefined : w.pinCode,
            pinRelock: e?.open ? undefined : e?.pinRelock,
            pinProtected: undefined,
            pinLength: undefined,
        } as WidgetConfig;
    });
    return changed ? { ...tab, widgets } : tab;
}

export const useDashboardStore = create<DashboardState>()(
    persist(
        (set, get) => ({
            layouts: [makeDefaultLayout()],
            activeLayoutId: 'layout-default',
            editMode: false,

            // ── Layout CRUD ────────────────────────────────────────────────────────

            addLayout: (name) => {
                const now = Date.now();
                const id = `layout-${now}`;
                const sectionId = `section-${now}`;
                const tabId = `tab-${now}`;
                set((s) => ({
                    layouts: [
                        ...s.layouts,
                        {
                            id,
                            name,
                            slug: uniqueLayoutSlug(slugify(name), s.layouts),
                            sections: [
                                {
                                    id: sectionId,
                                    name: 'Standard',
                                    slug: 'default',
                                    tabs: [{ ...DEFAULT_TAB, id: tabId, slug: 'dashboard' }],
                                    activeTabId: tabId,
                                },
                            ],
                            activeSectionId: sectionId,
                        },
                    ],
                    activeLayoutId: id,
                }));
            },

            addLayoutFromImport: (layoutData) => {
                const id = `layout-${Date.now()}`;
                set((s) => {
                    // Accept both new (sections[]) and legacy (tabs[]) exported layouts.
                    const legacy = layoutData as unknown as { tabs?: Tab[]; activeTabId?: string };
                    const sections: Section[] = Array.isArray(layoutData.sections)
                        ? layoutData.sections.map((sec) => ({ ...sec, tabs: ensureSlugs(sec.tabs ?? []) }))
                        : [
                              {
                                  id: `section-${Date.now()}`,
                                  name: layoutData.name,
                                  slug: 'default',
                                  tabs: ensureSlugs(legacy.tabs ?? []),
                                  activeTabId: legacy.activeTabId ?? legacy.tabs?.[0]?.id ?? 'default',
                              },
                          ];
                    return {
                        layouts: [
                            ...s.layouts,
                            {
                                ...layoutData,
                                id,
                                slug: uniqueLayoutSlug(slugify(layoutData.slug || layoutData.name), s.layouts),
                                sections,
                                activeSectionId: sections[0]?.id ?? '',
                            },
                        ],
                        activeLayoutId: id,
                    };
                });
            },

            duplicateLayout: (id, newName) => {
                const newId = `layout-${Date.now()}`;
                set((s) => {
                    const src = s.layouts.find((l) => l.id === id);
                    if (!src) return {};
                    const dup: DashboardLayout = JSON.parse(JSON.stringify(src));
                    dup.id = newId;
                    dup.name = newName;
                    dup.slug = uniqueLayoutSlug(slugify(newName), s.layouts);
                    // One scope for the whole layout (not copyTabs per section) so widget
                    // references across its sections follow the copy.
                    const scope = newCloneScope();
                    dup.sections = dup.sections.map((sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((tab) => ({
                            ...tab,
                            widgets: tab.widgets.map((w) => cloneWidget(w, scope)),
                        })),
                    }));
                    dup.sections = remapWidgetRefs(dup.sections, finishClone(scope));
                    return { layouts: [...s.layouts, dup], activeLayoutId: newId };
                });
            },

            removeLayout: (id) =>
                set((s) => {
                    if (s.layouts.length <= 1) return {};
                    const layouts = s.layouts.filter((l) => l.id !== id);
                    const activeLayoutId = s.activeLayoutId === id ? layouts[0].id : s.activeLayoutId;
                    return { layouts, activeLayoutId };
                }),

            renameLayout: (id, name) => set((s) => ({ layouts: patchLayout(s.layouts, id, (l) => ({ ...l, name })) })),

            setLayoutSlug: (id, slug) => set((s) => ({ layouts: patchLayout(s.layouts, id, (l) => ({ ...l, slug })) })),

            setLayoutIcon: (id, icon) => set((s) => ({ layouts: patchLayout(s.layouts, id, (l) => ({ ...l, icon })) })),

            setLayoutHidden: (id, hidden) =>
                set((s) => ({ layouts: patchLayout(s.layouts, id, (l) => ({ ...l, hidden })) })),

            setLayoutBackgroundImage: (id, backgroundImage) =>
                set((s) => ({ layouts: patchLayout(s.layouts, id, (l) => ({ ...l, backgroundImage })) })),

            reorderLayouts: (fromIndex, toIndex) =>
                set((s) => {
                    if (fromIndex === toIndex) return {};
                    if (fromIndex < 0 || fromIndex >= s.layouts.length) return {};
                    if (toIndex < 0 || toIndex >= s.layouts.length) return {};
                    const layouts = [...s.layouts];
                    const [moved] = layouts.splice(fromIndex, 1);
                    layouts.splice(toIndex, 0, moved);
                    return { layouts };
                }),

            setActiveLayout: (id) => {
                // Pure navigation state — must not mark the store dirty (see persistManager).
                withSuppressedDirty(() => set({ activeLayoutId: id }));
                flushKey('aura-dashboard');
            },

            // ── Section CRUD (on activeLayoutId) ─────────────────────────────────────

            addSection: (name) => {
                const now = Date.now();
                const sectionId = `section-${now}`;
                const tabId = `tab-${now}`;
                set((s) => ({
                    layouts: patchLayout(s.layouts, s.activeLayoutId, (l) => ({
                        ...l,
                        sections: [
                            ...l.sections,
                            {
                                id: sectionId,
                                name,
                                slug: uniqueSectionSlug(slugify(name), l.sections),
                                tabs: [{ ...DEFAULT_TAB, id: tabId, slug: 'dashboard' }],
                                activeTabId: tabId,
                            },
                        ],
                        activeSectionId: sectionId,
                    })),
                }));
            },

            addSectionFromImport: (sectionData) => {
                const id = `section-${Date.now()}`;
                set((s) => ({
                    layouts: patchLayout(s.layouts, s.activeLayoutId, (l) => ({
                        ...l,
                        sections: [
                            ...l.sections,
                            {
                                ...sectionData,
                                id,
                                slug: uniqueSectionSlug(slugify(sectionData.slug || sectionData.name), l.sections),
                                tabs: ensureSlugs(sectionData.tabs),
                            },
                        ],
                        activeSectionId: id,
                    })),
                }));
            },

            duplicateSection: (id, newName) => {
                const newId = `section-${Date.now()}`;
                set((s) => {
                    const layout = s.layouts.find((l) => l.id === s.activeLayoutId);
                    const src = layout?.sections.find((sec) => sec.id === id);
                    if (!layout || !src) return {};
                    const dup: Section = JSON.parse(JSON.stringify(src));
                    dup.id = newId;
                    dup.name = newName;
                    dup.slug = uniqueSectionSlug(slugify(newName), layout.sections);
                    dup.tabs = copyTabs(dup.tabs);
                    return {
                        layouts: patchLayout(s.layouts, s.activeLayoutId, (l) => ({
                            ...l,
                            sections: [...l.sections, dup],
                            activeSectionId: newId,
                        })),
                    };
                });
            },

            moveSectionToLayout: (sectionId, srcLayoutId, targetLayoutId, mode) =>
                set((s) => {
                    if (srcLayoutId === targetLayoutId) return {};
                    const srcLayout = s.layouts.find((l) => l.id === srcLayoutId);
                    const targetLayout = s.layouts.find((l) => l.id === targetLayoutId);
                    const srcSec = srcLayout?.sections.find((sec) => sec.id === sectionId);
                    if (!srcLayout || !targetLayout || !srcSec) return {};
                    // Never strand a layout with zero sections.
                    if (mode === 'move' && srcLayout.sections.length <= 1) return {};

                    const now = Date.now();
                    const newId = mode === 'copy' ? `section-${now}` : sectionId;

                    // Build the section for the target: deep-clone on copy (fresh widget
                    // ids and group defs via copyTabs), keep the original on move. Slug is
                    // made unique against the target layout's existing sections.
                    const base: Section =
                        mode === 'copy'
                            ? {
                                  ...(JSON.parse(JSON.stringify(srcSec)) as Section),
                                  tabs: copyTabs(JSON.parse(JSON.stringify(srcSec.tabs)) as Tab[]),
                              }
                            : { ...srcSec };
                    const slug = uniqueSectionSlug(slugify(base.slug || base.name), targetLayout.sections);
                    const newSec: Section = { ...base, id: newId, slug };

                    let layouts = s.layouts;
                    // 1) Move only: detach the section from its source layout and fix up
                    // the source's active/default section references.
                    if (mode === 'move') {
                        layouts = patchLayout(layouts, srcLayoutId, (l) => {
                            const sections = l.sections.filter((sec) => sec.id !== sectionId);
                            return {
                                ...l,
                                sections,
                                activeSectionId: l.activeSectionId === sectionId ? sections[0].id : l.activeSectionId,
                                defaultSectionId: l.defaultSectionId === sectionId ? undefined : l.defaultSectionId,
                            };
                        });
                    }
                    // 2) Append to the target layout and make it the active section there.
                    layouts = patchLayout(layouts, targetLayoutId, (l) => ({
                        ...l,
                        sections: [...l.sections, newSec],
                        activeSectionId: newId,
                    }));
                    // 3) Follow the section to its target layout so the change is visible.
                    return { activeLayoutId: targetLayoutId, layouts };
                }),

            removeSection: (id) =>
                set((s) => ({
                    layouts: patchLayout(s.layouts, s.activeLayoutId, (l) => {
                        if (l.sections.length <= 1) return l;
                        const sections = l.sections.filter((sec) => sec.id !== id);
                        const activeSectionId = l.activeSectionId === id ? sections[0].id : l.activeSectionId;
                        return { ...l, sections, activeSectionId };
                    }),
                })),

            renameSection: (id, name) =>
                set((s) => ({ layouts: patchSection(s.layouts, s.activeLayoutId, id, (sec) => ({ ...sec, name })) })),

            setSectionSlug: (id, slug) =>
                set((s) => ({ layouts: patchSection(s.layouts, s.activeLayoutId, id, (sec) => ({ ...sec, slug })) })),

            setSectionIcon: (id, icon) =>
                set((s) => ({ layouts: patchSection(s.layouts, s.activeLayoutId, id, (sec) => ({ ...sec, icon })) })),

            updateSection: (id, patch) =>
                set((s) => ({
                    layouts: patchSection(s.layouts, s.activeLayoutId, id, (sec) => ({ ...sec, ...patch })),
                })),

            // The adapter serves protected views as redacted stubs; after an admin
            // login the editor pulls the real content back from the vault and merges
            // it here (suppressed-dirty, so the merge itself is not a user edit). An
            // unchanged PIN becomes KEEP_PIN — the adapter reuses its stored hash on
            // the next save. Runs across every layout, not just the active one.
            mergeProtectedContent: (entries) =>
                withSuppressedDirty(() =>
                    set((s) => ({
                        layouts: s.layouts.map((l) => ({
                            ...l,
                            sections: l.sections.map((sec) => {
                                let next = sec;
                                const sEntry = entries[`section:${sec.id}`];
                                const sContent = sEntry?.content as
                                    | {
                                          tabs?: Tab[];
                                          conditions?: Section['conditions'];
                                          badges?: Section['badges'];
                                          badgeAggregate?: BadgeAggregate;
                                      }
                                    | undefined;
                                if (sContent && Array.isArray(sContent.tabs)) {
                                    // The vault's tabs, plus any tab only the stub has
                                    // (created next to the vault, e.g. by an older MCP).
                                    // Dropping those made the editor's tab list differ
                                    // from the frontend's tab bar, and the next save
                                    // deleted the tab without a word.
                                    const known = new Set(sContent.tabs.map((tb) => tb.id));
                                    const stubOnly = next.tabs.filter((tb) => !known.has(tb.id));
                                    next = {
                                        ...next,
                                        tabs: [...sContent.tabs, ...stubOnly],
                                        // The menu decoration is vault content too —
                                        // the stub never carries it, so a save that
                                        // did not put it back dropped the section's
                                        // badgeAggregate (and its conditions) for good.
                                        conditions: sContent.conditions,
                                        badges: sContent.badges,
                                        badgeAggregate: sContent.badgeAggregate,
                                        pin: sEntry?.open ? undefined : KEEP_PIN,
                                        pinProtected: undefined,
                                        pinLength: undefined,
                                        pinRelock: sEntry?.open ? undefined : sEntry?.pinRelock,
                                        pinFrom: sEntry?.open ? undefined : next.pinFrom,
                                        pinCode: sEntry?.open ? undefined : next.pinCode,
                                    };
                                }
                                return {
                                    ...next,
                                    tabs: next.tabs.map((tbIn) => {
                                        // Widgets with a view PIN of their own (scope "widget"):
                                        // the vault content at the stub's place, PIN kept.
                                        const tb = mergeProtectedWidgets(tbIn, entries);
                                        const tEntry = entries[`tab:${sec.id}:${tb.id}`];
                                        if (!tEntry?.content) return tb;
                                        const c = tEntry.content as Partial<Tab>;
                                        return {
                                            ...tb,
                                            widgets: c.widgets ?? tb.widgets,
                                            conditions: c.conditions,
                                            badges: c.badges,
                                            badgeAggregate: c.badgeAggregate,
                                            recipe: c.recipe,
                                            pin: tEntry.open ? undefined : KEEP_PIN,
                                            pinProtected: undefined,
                                            pinLength: undefined,
                                            pinRelock: tEntry.open ? undefined : tEntry.pinRelock,
                                            pinFrom: tEntry.open ? undefined : tb.pinFrom,
                                            pinCode: tEntry.open ? undefined : tb.pinCode,
                                        };
                                    }),
                                };
                            }),
                        })),
                    })),
                ),

            setSectionHidden: (id, hidden) =>
                set((s) => ({
                    layouts: patchSection(s.layouts, s.activeLayoutId, id, (sec) => ({ ...sec, hidden })),
                })),

            reorderSections: (fromIndex, toIndex) =>
                set((s) => ({
                    layouts: patchLayout(s.layouts, s.activeLayoutId, (l) => {
                        if (fromIndex === toIndex) return l;
                        if (fromIndex < 0 || fromIndex >= l.sections.length) return l;
                        if (toIndex < 0 || toIndex >= l.sections.length) return l;
                        const sections = [...l.sections];
                        const [moved] = sections.splice(fromIndex, 1);
                        sections.splice(toIndex, 0, moved);
                        return { ...l, sections };
                    }),
                })),

            setActiveSection: (id) => {
                // Pure navigation state — must not mark the store dirty (see persistManager).
                withSuppressedDirty(() =>
                    set((s) => ({
                        layouts: patchLayout(s.layouts, s.activeLayoutId, (l) => ({ ...l, activeSectionId: id })),
                    })),
                );
                flushKey('aura-dashboard');
            },

            setActiveLayoutAndSection: (layoutId, sectionId) => {
                // Pure navigation state — must not mark the store dirty (see persistManager).
                withSuppressedDirty(() =>
                    set((s) => ({
                        activeLayoutId: layoutId,
                        layouts: patchLayout(s.layouts, layoutId, (l) => ({ ...l, activeSectionId: sectionId })),
                    })),
                );
                flushKey('aura-dashboard');
            },

            setDefaultSection: (layoutId, sectionId) =>
                set((s) => ({
                    layouts: patchLayout(s.layouts, layoutId, (l) => ({ ...l, defaultSectionId: sectionId })),
                })),

            patchPinView: (layoutId, sectionId, tabId, patch) =>
                set((s) => ({
                    layouts: patchSection(s.layouts, layoutId, sectionId, (sec) =>
                        tabId === null
                            ? { ...sec, ...patch }
                            : { ...sec, tabs: sec.tabs.map((tb) => (tb.id === tabId ? { ...tb, ...patch } : tb)) },
                    ),
                })),

            updateSectionSettings: (layoutId, sectionId, patch) =>
                set((s) => ({
                    layouts: patchSection(s.layouts, layoutId, sectionId, (sec) => ({
                        ...sec,
                        settings: { ...sec.settings, ...patch },
                    })),
                })),

            clearSectionSettings: (layoutId, sectionId, key) =>
                set((s) => ({
                    layouts: patchSection(s.layouts, layoutId, sectionId, (sec) => {
                        if (!sec.settings) return sec;
                        const next = { ...sec.settings };
                        delete next[key];
                        return { ...sec, settings: Object.keys(next).length > 0 ? next : undefined };
                    }),
                })),

            // ── Tab CRUD ───────────────────────────────────────────────────────────

            addTab: (name) => {
                const id = `tab-${Date.now()}`;
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => {
                        const slug = uniqueTabSlug(slugify(name), sec.tabs);
                        return { ...sec, tabs: [...sec.tabs, { id, name, slug, widgets: [] }], activeTabId: id };
                    }),
                }));
            },

            applyRecipePages: (layoutId, changes) =>
                set((s) => ({
                    layouts: patchLayout(s.layouts, layoutId, (l) => ({
                        ...l,
                        sections: l.sections.map((sec) => {
                            let tabs = sec.tabs;
                            for (const c of changes) {
                                const at = c.sectionId === sec.id ? tabs.findIndex((tb) => tb.id === c.tabId) : -1;
                                if (at < 0) continue;
                                const old = tabs[at];
                                const { widgets, recipe } = c;
                                const next: Tab[] = c.asNew
                                    ? [
                                          old.recipe ? { ...old, recipe: { ...old.recipe, skip: recipe.rev } } : old,
                                          {
                                              id: c.asNew.id,
                                              name: c.asNew.name,
                                              slug: uniqueTabSlug(slugify(c.asNew.name), tabs),
                                              ...(old.icon ? { icon: old.icon } : {}),
                                              widgets,
                                              recipe,
                                          },
                                      ]
                                    : [{ ...old, widgets, recipe }];
                                tabs = [...tabs.slice(0, at), ...next, ...tabs.slice(at + 1)];
                            }
                            return tabs === sec.tabs ? sec : { ...sec, tabs };
                        }),
                    })),
                })),

            skipRecipeUpdate: (layoutId, sectionId, tabId, rev) =>
                set((s) => ({
                    layouts: patchSection(s.layouts, layoutId, sectionId, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((tb) =>
                            tb.id === tabId && tb.recipe ? { ...tb, recipe: { ...tb.recipe, skip: rev } } : tb,
                        ),
                    })),
                })),

            addTabFromImport: (tabData) => {
                let id = `tab-${Date.now()}`;
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => {
                        // Several pages added in one go share the millisecond.
                        for (let n = 2; sec.tabs.some((tb) => tb.id === id); n++) id = `tab-${Date.now()}-${n}`;
                        const slug = uniqueTabSlug(tabData.slug || slugify(tabData.name), sec.tabs);
                        return { ...sec, tabs: [...sec.tabs, { ...tabData, id, slug }], activeTabId: id };
                    }),
                }));
            },

            removeTab: (id) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => {
                        const tabs = sec.tabs.filter((t) => t.id !== id);
                        if (tabs.length === 0) tabs.push({ ...DEFAULT_TAB, id: `tab-${Date.now()}` });
                        return { ...sec, tabs, activeTabId: sec.activeTabId === id ? tabs[0].id : sec.activeTabId };
                    }),
                })),

            renameTab: (id, name) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) => (t.id === id ? { ...t, name } : t)),
                    })),
                })),

            updateTab: (id, patch) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)),
                    })),
                })),

            setTabSlug: (id, slug) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) => (t.id === id ? { ...t, slug } : t)),
                    })),
                })),

            setActiveTab: (id) => {
                let changed = false;
                // Pure navigation state — must not mark the store dirty (see persistManager).
                withSuppressedDirty(() =>
                    set((s) => {
                        const layout = s.layouts.find((l) => l.id === s.activeLayoutId) ?? s.layouts[0];
                        const sec = activeSectionOf(layout);
                        if (!sec || sec.activeTabId === id) return s;
                        changed = true;
                        return {
                            layouts: patchActiveSection(s, (x) => ({ ...x, activeTabId: id })),
                        };
                    }),
                );
                if (changed) flushKey('aura-dashboard');
            },

            setActiveLayoutAndTab: (layoutId, tabId, sectionId) => {
                // Pure navigation state — must not mark the store dirty (see persistManager).
                withSuppressedDirty(() =>
                    set((s) => {
                        const layout = s.layouts.find((l) => l.id === layoutId) ?? s.layouts[0];
                        if (!layout) return s;
                        // Resolve which section holds the tab when not explicitly given.
                        const secId =
                            sectionId ??
                            layout.sections.find((sec) => sec.tabs.some((t) => t.id === tabId))?.id ??
                            layout.activeSectionId ??
                            layout.sections[0]?.id;
                        return {
                            activeLayoutId: layout.id,
                            layouts: patchLayout(s.layouts, layout.id, (l) => ({
                                ...l,
                                activeSectionId: secId,
                                sections: l.sections.map((sec) =>
                                    sec.id === secId ? { ...sec, activeTabId: tabId } : sec,
                                ),
                            })),
                        };
                    }),
                );
                flushKey('aura-dashboard');
            },

            reorderTabs: (fromIndex, toIndex) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => {
                        const tabs = [...sec.tabs];
                        const [moved] = tabs.splice(fromIndex, 1);
                        tabs.splice(toIndex, 0, moved);
                        return { ...sec, tabs };
                    }),
                })),

            setDefaultTab: (sectionId, tabId) =>
                set((s) => ({
                    layouts: patchSection(s.layouts, s.activeLayoutId, sectionId, (sec) => ({
                        ...sec,
                        defaultTabId: tabId,
                    })),
                })),

            moveTabToSection: (tabId, srcLayoutId, srcSectionId, targetLayoutId, targetSectionId, mode) =>
                set((s) => {
                    const srcLayout = s.layouts.find((l) => l.id === srcLayoutId);
                    const srcSec = srcLayout?.sections.find((sec) => sec.id === srcSectionId);
                    if (!srcLayout || !srcSec) return {};
                    const srcTab = srcSec.tabs.find((t) => t.id === tabId);
                    if (!srcTab) return {};

                    const sameSection = targetLayoutId === srcLayout.id && targetSectionId === srcSec.id;
                    // Moving onto the tab's own section is a no-op; copying there duplicates it.
                    if (mode === 'move' && sameSection) return {};

                    const now = Date.now();
                    let layouts = s.layouts;

                    // 1) Move only: detach the tab from its source section (mirror removeTab's
                    // empty-section guard and active-tab fixup).
                    if (mode === 'move') {
                        layouts = patchSection(layouts, srcLayout.id, srcSec.id, (sec) => {
                            const tabs = sec.tabs.filter((t) => t.id !== tabId);
                            if (tabs.length === 0) tabs.push({ ...DEFAULT_TAB, id: `tab-${now}` });
                            return {
                                ...sec,
                                tabs,
                                activeTabId: sec.activeTabId === tabId ? tabs[0].id : sec.activeTabId,
                            };
                        });
                    }

                    // 2) Insert into the target section with a fresh id on copy and a slug
                    // made unique against the target's existing tabs.
                    const insertId = mode === 'copy' ? `tab-${now}` : tabId;
                    layouts = patchSection(layouts, targetLayoutId, targetSectionId, (sec) => {
                        const base: Tab =
                            mode === 'copy' ? copyTabs([JSON.parse(JSON.stringify(srcTab)) as Tab])[0] : { ...srcTab };
                        const slug = uniqueTabSlug(base.slug || slugify(base.name), sec.tabs);
                        const newTab: Tab = { ...base, id: insertId, slug };
                        return { ...sec, tabs: [...sec.tabs, newTab], activeTabId: insertId };
                    });

                    // 3) Follow the tab to its target so the change is visible.
                    return {
                        activeLayoutId: targetLayoutId,
                        layouts: patchLayout(layouts, targetLayoutId, (l) => ({
                            ...l,
                            activeSectionId: targetSectionId,
                        })),
                    };
                }),

            linkTabToSection: (tabId, srcLayoutId, srcSectionId, targetLayoutId, targetSectionId) =>
                set((s) => {
                    const srcSec = s.layouts
                        .find((l) => l.id === srcLayoutId)
                        ?.sections.find((sec) => sec.id === srcSectionId);
                    const srcTab = srcSec?.tabs.find((t) => t.id === tabId);
                    if (!srcSec || !srcTab) return {};
                    const link: TabLink = srcTab.link ?? { sectionId: srcSec.id, tabId: srcTab.id };
                    // A link inside the original's own section would just show the tab twice.
                    if (link.sectionId === targetSectionId) return {};
                    const insertId = `tab-${Date.now()}`;
                    const layouts = patchSection(s.layouts, targetLayoutId, targetSectionId, (sec) => {
                        const newTab: Tab = {
                            id: insertId,
                            name: srcTab.name,
                            slug: uniqueTabSlug(srcTab.slug || slugify(srcTab.name), sec.tabs),
                            widgets: [],
                            ...(srcTab.icon ? { icon: srcTab.icon } : {}),
                            ...(srcTab.hideLabel ? { hideLabel: true } : {}),
                            link,
                        };
                        return { ...sec, tabs: [...sec.tabs, newTab], activeTabId: insertId };
                    });
                    return {
                        activeLayoutId: targetLayoutId,
                        layouts: patchLayout(layouts, targetLayoutId, (l) => ({
                            ...l,
                            activeSectionId: targetSectionId,
                        })),
                    };
                }),

            // ── Widget CRUD ────────────────────────────────────────────────────────

            addWidget: (widget) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) =>
                            t.id === sec.activeTabId ? { ...t, widgets: [...t.widgets, widget] } : t,
                        ),
                    })),
                })),

            addWidgetBeside: (hostId, widget) => {
                for (const l of get().layouts)
                    for (const sec of l.sections)
                        for (const tab of sec.tabs)
                            if (tab.widgets.some((w) => w.id === hostId)) {
                                set((s) => ({
                                    layouts: patchSection(s.layouts, l.id, sec.id, (x) => ({
                                        ...x,
                                        tabs: x.tabs.map((t) =>
                                            t.id === tab.id ? { ...t, widgets: [...t.widgets, widget] } : t,
                                        ),
                                    })),
                                }));
                                return true;
                            }
                return false;
            },

            addWidgetToTab: (tabId, widget) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) => (t.id === tabId ? { ...t, widgets: [...t.widgets, widget] } : t)),
                    })),
                })),

            removeWidget: (id) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) =>
                            t.id === sec.activeTabId ? { ...t, widgets: t.widgets.filter((w) => w.id !== id) } : t,
                        ),
                    })),
                })),

            removeWidgetInTab: (tabId, widgetId) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) =>
                            t.id === tabId ? { ...t, widgets: t.widgets.filter((w) => w.id !== widgetId) } : t,
                        ),
                    })),
                })),

            addWidgetToLayoutTab: (layoutId, tabId, widget) =>
                set((s) => ({
                    layouts: patchLayout(s.layouts, layoutId, (l) => ({
                        ...l,
                        sections: l.sections.map((sec) => ({
                            ...sec,
                            tabs: sec.tabs.map((t) => (t.id === tabId ? { ...t, widgets: [...t.widgets, widget] } : t)),
                        })),
                    })),
                })),

            removeWidgetFromLayoutTab: (layoutId, tabId, widgetId) =>
                set((s) => ({
                    layouts: patchLayout(s.layouts, layoutId, (l) => ({
                        ...l,
                        sections: l.sections.map((sec) => ({
                            ...sec,
                            tabs: sec.tabs.map((t) =>
                                t.id === tabId ? { ...t, widgets: t.widgets.filter((w) => w.id !== widgetId) } : t,
                            ),
                        })),
                    })),
                })),

            updateWidgetById: (widgetId, config, layoutId) =>
                set((s) => ({
                    // A linked tab (#896) renders widgets that live in another layout —
                    // when the given layout does not hold the widget, look everywhere.
                    layouts: s.layouts.map((l) =>
                        layoutId && l.id !== layoutId && layoutHoldsWidget(s.layouts, layoutId, widgetId)
                            ? l
                            : {
                                  ...l,
                                  sections: l.sections.map((sec) => ({
                                      ...sec,
                                      tabs: sec.tabs.map((t) =>
                                          t.widgets.some((w) => w.id === widgetId)
                                              ? {
                                                    ...t,
                                                    widgets: t.widgets.map((w) =>
                                                        w.id === widgetId ? { ...w, ...config } : w,
                                                    ),
                                                }
                                              : t,
                                      ),
                                  })),
                              },
                    ),
                })),

            updateWidgetInLayoutTab: (layoutId, tabId, widgetId, config) =>
                set((s) => ({
                    layouts: patchLayout(s.layouts, layoutId, (l) => ({
                        ...l,
                        sections: l.sections.map((sec) => ({
                            ...sec,
                            tabs: sec.tabs.map((t) =>
                                t.id === tabId
                                    ? {
                                          ...t,
                                          widgets: t.widgets.map((w) => (w.id === widgetId ? { ...w, ...config } : w)),
                                      }
                                    : t,
                            ),
                        })),
                    })),
                })),

            updateWidget: (id, config) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) =>
                            t.id === sec.activeTabId
                                ? { ...t, widgets: t.widgets.map((w) => (w.id === id ? { ...w, ...config } : w)) }
                                : t,
                        ),
                    })),
                })),

            updateWidgetInTab: (tabId, widgetId, config) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) =>
                            t.id === tabId
                                ? { ...t, widgets: t.widgets.map((w) => (w.id === widgetId ? { ...w, ...config } : w)) }
                                : t,
                        ),
                    })),
                })),

            updateLayouts: (widgets) =>
                set((s) => ({
                    layouts: patchActiveSection(s, (sec) => ({
                        ...sec,
                        tabs: sec.tabs.map((t) => {
                            if (t.id !== sec.activeTabId) return t;
                            // The grid never draws the stub of a widget this page may not see
                            // (#1091): it stays, or a save would delete the stored widget.
                            const ids = new Set(widgets.map((w) => w.id));
                            const kept = t.widgets.filter((w) => w.accessProtected && !ids.has(w.id));
                            return { ...t, widgets: kept.length ? [...widgets, ...kept] : widgets };
                        }),
                    })),
                })),

            rescaleAllWidgetsX: (factor) =>
                set((s) => ({
                    layouts: s.layouts.map((l) => ({
                        ...l,
                        sections: l.sections.map((sec) => ({
                            ...sec,
                            tabs: sec.tabs.map((tab) => ({
                                ...tab,
                                widgets: tab.widgets.map((w) => ({
                                    ...w,
                                    gridPos: {
                                        ...w.gridPos,
                                        x: Math.max(0, Math.round(w.gridPos.x * factor)),
                                        w: Math.max(1, Math.round(w.gridPos.w * factor)),
                                    },
                                })),
                            })),
                        })),
                    })),
                })),

            setEditMode: (editMode) => set({ editMode }),

            updateLayoutSettings: (layoutId, patch) =>
                set((s) => ({
                    layouts: patchLayout(s.layouts, layoutId, (l) => ({
                        ...l,
                        settings: { ...l.settings, ...patch },
                    })),
                })),

            clearLayoutSettings: (layoutId, key) =>
                set((s) => ({
                    layouts: patchLayout(s.layouts, layoutId, (l) => {
                        if (!l.settings) return l;
                        const next = { ...l.settings };
                        delete next[key];
                        return { ...l, settings: Object.keys(next).length > 0 ? next : undefined };
                    }),
                })),
        }),
        {
            name: 'aura-dashboard',
            storage: createJSONStorage(() => managedStorage),
            // The frontend keeps sections and tabs only some users see (#1091) in
            // memory only: in localStorage they would outlive the page and greet the
            // next user of this browser. The adapter holds their content for the
            // stubs, so a config saved from here loses nothing. The editor stores
            // everything — it saves what it holds.
            partialize: (state) => {
                if (!isFrontendReadOnly()) return state;
                const layouts = stripAccessLayouts(state.layouts);
                return layouts === state.layouts ? state : { ...state, layouts };
            },
            merge: (persisted, current) => {
                const p = persisted as Record<string, unknown>;

                // ── Migrate v1 → v2: flat tabs → layouts[] ───────────────────────────
                if (Array.isArray(p.tabs) && !Array.isArray(p.layouts)) {
                    const tabs = ensureSlugs(p.tabs as Tab[]);
                    p.layouts = [
                        {
                            id: 'layout-default',
                            name: 'Standard',
                            slug: 'default',
                            tabs,
                            activeTabId: (p.activeTabId as string | undefined) ?? tabs[0]?.id ?? 'default',
                        },
                    ];
                    p.activeLayoutId = 'layout-default';
                    delete p.tabs;
                    delete p.activeTabId;
                }

                // ── Migrate v2 → v3: layouts[] (with tabs) → 1 layout with sections[] ─
                // Every existing layout becomes a Section ("Bereich") under a single
                // default layout, so the left menu keeps showing exactly the same
                // entries. A layout is field-compatible with a Section → simple rehang.
                if (
                    Array.isArray(p.layouts) &&
                    (p.layouts as Array<Record<string, unknown>>).some(
                        (l) => Array.isArray(l?.tabs) && !Array.isArray(l?.sections),
                    )
                ) {
                    const oldLayouts = p.layouts as Array<Record<string, unknown>>;
                    const sections: Section[] = oldLayouts.map((l) => ({
                        id: l.id as string,
                        name: l.name as string,
                        slug: l.slug as string,
                        tabs: ensureSlugs((l.tabs as Tab[]) ?? []),
                        activeTabId: (l.activeTabId as string) ?? (l.tabs as Tab[])?.[0]?.id ?? 'default',
                        defaultTabId: l.defaultTabId as string | undefined,
                        icon: l.icon as string | undefined,
                        hidden: l.hidden as boolean | undefined,
                        settings: l.settings as LayoutSettings | undefined,
                    }));
                    p.layouts = [
                        {
                            id: 'layout-default',
                            name: 'Standard',
                            slug: 'default',
                            sections,
                            activeSectionId:
                                (p.activeLayoutId as string | undefined) ?? sections[0]?.id ?? 'section-default',
                        },
                    ];
                    p.activeLayoutId = 'layout-default';
                }

                // Ensure sections/tabs have slugs, unique ids and a valid activeSectionId.
                // The v2→v3 rehang reused 'layout-default' for both the wrapping layout
                // AND its first section, so a section id could collide with a layout id.
                // Reassign any clashing section id (and fix the layout's active/default
                // pointers) so scope resolution can tell a layout from a section.
                if (Array.isArray(p.layouts)) {
                    const layoutIds = new Set((p.layouts as DashboardLayout[]).map((l) => l.id));
                    const usedSectionIds = new Set<string>();
                    p.layouts = (p.layouts as DashboardLayout[]).map((l) => {
                        let activeSectionId = l.activeSectionId;
                        let defaultSectionId = l.defaultSectionId;
                        const sections = (l.sections ?? []).map((sec, i) => {
                            let id = sec.id;
                            if (layoutIds.has(id) || usedSectionIds.has(id)) {
                                let fresh = `section-${l.id}-${i}`;
                                while (layoutIds.has(fresh) || usedSectionIds.has(fresh)) fresh = `${fresh}x`;
                                if (activeSectionId === sec.id) activeSectionId = fresh;
                                if (defaultSectionId === sec.id) defaultSectionId = fresh;
                                id = fresh;
                            }
                            usedSectionIds.add(id);
                            return { ...sec, id, tabs: ensureSlugs(sec.tabs ?? []) };
                        });
                        return {
                            ...l,
                            sections,
                            activeSectionId: activeSectionId ?? sections[0]?.id ?? '',
                            defaultSectionId,
                        };
                    });
                }

                // Migrate GROUP widgets: move options.children → groupDefsStore (defId ref)
                if (Array.isArray(p.layouts)) {
                    p.layouts = (p.layouts as DashboardLayout[]).map((l) => ({
                        ...l,
                        sections: l.sections.map((sec) => ({
                            ...sec,
                            tabs: sec.tabs.map((tab) => ({
                                ...tab,
                                // A folding time switch gets its status entries once (#1075),
                                // a status overview in layout "Spalten" its counts and "Alle aus".
                                widgets: tab.widgets.map((w) =>
                                    withStatusColumnsItems(migrateTimerStatusItems(migrateGroupWidget(w))),
                                ),
                            })),
                        })),
                    }));
                }

                // Repair duplicate widget ids left by copies made before #606 (copying a
                // tab or section kept the source ids, so the widget picker showed twins
                // and every id-keyed runtime key was shared). The first widget keeps its
                // id, later twins get a deterministic suffix.
                if (Array.isArray(p.layouts)) {
                    const dedupe = makeIdDeduper();
                    p.layouts = (p.layouts as DashboardLayout[]).map((l) => ({
                        ...l,
                        sections: l.sections.map((sec) => ({
                            ...sec,
                            tabs: sec.tabs.map((tab) => ({ ...tab, widgets: dedupe(tab.widgets) })),
                        })),
                    }));
                }

                return { ...current, ...p };
            },
        },
    ),
);

// ── Convenience selectors ─────────────────────────────────────────────────────

/** Returns the layout currently active in the admin editor */
export function useActiveLayout(): DashboardLayout {
    return useDashboardStore((s) => s.layouts.find((l) => l.id === s.activeLayoutId) ?? s.layouts[0]);
}

/** Returns the active section of the active layout (admin editor). */
export function useActiveSection(): Section {
    return useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
        return activeSectionOf(l) ?? l.sections[0];
    });
}

/** Returns a specific layout by slug (for the frontend readonly view) */
export function useLayoutBySlug(slug: string | undefined): DashboardLayout | undefined {
    return useDashboardStore((s) => (slug ? s.layouts.find((l) => l.slug === slug) : s.layouts[0]));
}

export interface ResolvedView {
    layout: DashboardLayout;
    section: Section;
}

/**
 * Resolve a layout + section from URL slugs.
 *
 * Priority: a first segment that matches a real layout slug wins. Otherwise
 * (legacy `/view/<oldLayoutSlug>` links, where old layouts are now sections of
 * the migrated default layout) fall back to the first layout and treat the given
 * slug as the section slug.
 */
export function resolveView(
    layouts: DashboardLayout[],
    layoutSlug: string | undefined,
    sectionSlug: string | undefined,
): ResolvedView | undefined {
    if (layouts.length === 0) return undefined;
    let layout = layoutSlug ? layouts.find((l) => l.slug === layoutSlug) : undefined;
    let secSlug = sectionSlug;
    if (!layout) {
        layout = layouts[0];
        if (layoutSlug && !sectionSlug) secSlug = layoutSlug;
    }
    // A section this viewer may not see (#1091) is an empty stub — never the one to land on.
    const visible = layout.sections.filter((sec) => !sec.accessProtected);
    // One shown with a padlock may be opened by its URL: it says „no permission“.
    const named = layout.sections.filter((sec) => !sec.accessProtected || sec.accessLocked);
    const section =
        (secSlug ? named.find((sec) => sec.slug === secSlug) : undefined) ??
        visible.find((sec) => sec.id === layout!.defaultSectionId) ??
        visible[0] ??
        layout.sections[0];
    return { layout, section };
}
