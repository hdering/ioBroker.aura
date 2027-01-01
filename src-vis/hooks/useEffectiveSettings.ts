import { useMemo } from 'react';
import { useDashboardStore } from '../store/dashboardStore';
import { useConfigStore } from '../store/configStore';
import { useThemeStore } from '../store/themeStore';
import type { FrontendSettings } from '../store/configStore';
import type { LayoutSettings } from '../store/dashboardStore';
import type { ThemeVars } from '../themes';
import {
    effectiveBrightnessSource,
    resolveScopedThemeId,
    resolveThemeModeId,
    useThemeModeStore,
    useWantedBrightness,
} from '../utils/themeModeCache';
import { resolveThemeVars, type VarSets } from '../utils/themeVars';

// ── 3-level keys: overridable per layout AND per section (section wins) ──────
const LAYOUT_FRONTEND_KEYS: (keyof LayoutSettings & keyof FrontendSettings)[] = [
    'customCSS',
    'customCSSEnabled',
    'customCSSInEditor',
    'customJS',
    'customJSEnabled',
    'customJSInEditor',
    'fontScale',
    'controlScale',
    'gridRowHeight',
    'gridSnapX',
    'gridGap',
    'widgetPadding',
    'mobileBreakpoint',
    'mobileCols',
    'tabletBreakpoint',
    'tabletCols',
    'landscapeCols',
    'landscapeMaxHeight',
    'flowFill',
    'gridWidthMode',
    'gridCenter',
    'fluidDesignWidth',
    'fluidPerTab',
    'fluidMinScale',
    'fluidMaxScale',
    'gridHeightMode',
    'hideGridScrollbar',
    'guidelinesEnabled',
    'guidelinesWidth',
    'guidelinesHeight',
    'guidelinesShowInFrontend',
    'guidelinesShowResolution',
    // layoutDrawerEnabled stays 3-level: the per-section "hide menu here" toggle
    // writes it onto section.settings, so a section must be able to override it.
    'layoutDrawerEnabled',
    // Auto-return: a section like "Cameras" must be able to switch it off on its
    // own, without a layout of its own (#638).
    'idleReturnEnabled',
    'idleReturnDelay',
    // Idle state (#822): same scoping as auto-return.
    'idleStateEnabled',
    'idleStateDelay',
    // Swipe navigation (#908): a section with its own sliders / scrollers must be
    // able to switch it off.
    'swipeNavEnabled',
    'swipeNavHorizontal',
    'swipeNavVertical',
    'swipeNavWrap',
];

// ── 2-level keys: frame settings that belong to a whole layout ───────────────
// Merged from the layout level only — a section never overrides these.
const LAYOUT_ONLY_KEYS: (keyof LayoutSettings & keyof FrontendSettings)[] = [
    // Layout drawer / menu appearance
    'layoutDrawerShowSingle',
    'layoutDrawerSize',
    'layoutDrawerAutoHide',
    'layoutDrawerPlacement',
    'layoutDrawerMobilePlacement',
    'layoutDrawerTabletPlacement',
    'layoutDrawerSidebarSide',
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
    // Header
    'showHeader',
    'headerTitle',
    'headerTitleAction',
    'showConnectionBadge',
    'showAdminLink',
    'showMessageBell',
    'headerClockEnabled',
    'headerClockDisplay',
    'headerClockShowSeconds',
    'headerClockDateLength',
    'headerClockCustomFormat',
    'headerDatapoint',
    'headerDatapointTemplate',
    'headerItems',
    // Icon source for the device showing this layout (#290)
    'iconsOffline',
];

// Narrow selectors: stable settings-object references so these only re-render
// when the specific layout/section settings change (widget-only mutations keep
// the settings reference, so this stays stable across widget edits).
function useLayoutSettingsObj(layoutId?: string): LayoutSettings | undefined {
    return useDashboardStore((s) => (layoutId ? s.layouts.find((l) => l.id === layoutId)?.settings : undefined));
}
function useSectionSettingsObj(layoutId?: string, sectionId?: string): LayoutSettings | undefined {
    return useDashboardStore((s) => {
        if (!layoutId || !sectionId) return undefined;
        const l = s.layouts.find((x) => x.id === layoutId);
        return l?.sections.find((x) => x.id === sectionId)?.settings;
    });
}

/** Merged FrontendSettings: global → layout → section (section wins). */
export function useEffectiveSettings(layoutId?: string, sectionId?: string): FrontendSettings {
    const global = useConfigStore((s) => s.frontend);
    const ls = useLayoutSettingsObj(layoutId);
    const ss = useSectionSettingsObj(layoutId, sectionId);
    if (!ls && !ss) return global;

    const patch: Partial<FrontendSettings> = {};
    // Layout-only frame keys: layout level only (a section never overrides them).
    for (const key of LAYOUT_ONLY_KEYS) {
        const lv = ls?.[key as keyof LayoutSettings];
        if (lv !== undefined) (patch as Record<string, unknown>)[key] = lv;
    }
    // 3-level keys: layout first, then section (section wins).
    for (const key of LAYOUT_FRONTEND_KEYS) {
        const lv = ls?.[key as keyof LayoutSettings];
        if (lv !== undefined) (patch as Record<string, unknown>)[key] = lv;
        const sv = ss?.[key as keyof LayoutSettings];
        if (sv !== undefined) (patch as Record<string, unknown>)[key] = sv;
    }
    return { ...global, ...patch };
}

/**
 * The global theme id with the datapoint-driven dark/light mode applied. Used
 * wherever no layout/section context exists (ThemeProvider's :root vars).
 */
export function useGlobalThemeId(): string {
    const themeId = useThemeStore((s) => s.themeId);
    const darkId = useThemeStore((s) => s.browserDarkThemeId);
    const lightId = useThemeStore((s) => s.browserLightThemeId);
    const mode = useThemeModeStore((s) => s.mode);
    return resolveThemeModeId(themeId, mode, darkId, lightId);
}

/**
 * Effective theme ID: global → layout → section (falls back up the chain), with
 * the brightness asked for by the mode datapoint or the browser applied.
 */
export function useEffectiveThemeId(layoutId?: string, sectionId?: string): string {
    const globalId = useThemeStore((s) => s.themeId);
    const darkId = useThemeStore((s) => s.browserDarkThemeId);
    const lightId = useThemeStore((s) => s.browserLightThemeId);
    const source = useEffectiveBrightnessSource(layoutId, sectionId);
    const want = useWantedBrightness(source);
    const ls = useLayoutSettingsObj(layoutId);
    const ss = useSectionSettingsObj(layoutId, sectionId);
    // Each scope may carry its own light/dark pair (#1048) — also while the theme
    // follows the browser, where layout designs used to be ignored entirely.
    return resolveScopedThemeId({
        globalId,
        darkId,
        lightId,
        want,
        scopes: [ss, ls],
        followBrowser: source === 'browser',
    });
}

/**
 * What switches light/dark for this layout/section (#1063): its own source if
 * it (or, for a section, its layout) sets one, else the global one.
 */
export function useEffectiveBrightnessSource(layoutId?: string, sectionId?: string) {
    const global = useThemeStore((s) => s.brightnessSource);
    const ls = useLayoutSettingsObj(layoutId);
    const ss = useSectionSettingsObj(layoutId, sectionId);
    return effectiveBrightnessSource(global, [ss, ls]);
}

/** True when a scope carries own theme variables of any brightness. */
function ownVarSets(s: LayoutSettings | undefined): VarSets | undefined {
    if (!s) return undefined;
    if (s.customVars === undefined && s.customVarsLight === undefined && s.customVarsDark === undefined) {
        return undefined;
    }
    return { base: s.customVars, light: s.customVarsLight, dark: s.customVarsDark };
}

/**
 * The var sets of the nearest scope that defines any: global → layout → section.
 *
 * A scope owns its variables as a whole (that is how it always worked — a
 * layout's set replaces the global one, it does not merge into it), so the
 * light/dark split is resolved WITHIN the winning scope.
 */
export function useEffectiveVarSets(layoutId?: string, sectionId?: string): VarSets {
    const base = useThemeStore((s) => s.customVars);
    const light = useThemeStore((s) => s.customVarsLight);
    const dark = useThemeStore((s) => s.customVarsDark);
    const ls = useLayoutSettingsObj(layoutId);
    const ss = useSectionSettingsObj(layoutId, sectionId);
    return ownVarSets(ss) ?? ownVarSets(ls) ?? { base, light, dark };
}

/**
 * Effective custom theme vars for the brightness being rendered (#640).
 *
 * `dark` is the polarity of the theme that actually paints — not the
 * followBrowser flag: the mode datapoint and the header sun/moon button switch
 * brightness as well.
 */
export function useEffectiveCustomVars(layoutId: string | undefined, sectionId: string | undefined, dark: boolean) {
    // Destructured so the memo depends on the three stable set references rather
    // than on the wrapper object, which is rebuilt on every render.
    const { base, light, dark: darkSet } = useEffectiveVarSets(layoutId, sectionId);
    return useMemo(
        () => resolveThemeVars(dark, { base, light, dark: darkSet }),
        [dark, base, light, darkSet],
    ) as Partial<ThemeVars>;
}
