import { useConfigStore } from '../../store/configStore';
import { useThemeStore, normalizeBrightnessSource, type BrightnessSource } from '../../store/themeStore';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { deriveHeaderItems } from '../../utils/menuItems';
import type { NumberFormat } from '../../utils/formatValue';
import { de, type TranslationKey } from '../../i18n/de';
import { en } from '../../i18n/en';

export type Lang = 'de' | 'en';
export type DeviceKind = 'wall' | 'phone' | 'pc' | 'mixed';
export type WizardPath = 'quick' | 'full';
/** Section menu as the assistant offers it: a docked bar/sidebar on one edge, a menu button, or none.
 *  'button' is the floating hamburger — in the header while that shows, otherwise floating. */
export type MenuPlacement = 'off' | 'top' | 'left' | 'right' | 'bottom' | 'button';
export type TabStyle = 'text' | 'underline' | 'filled' | 'pills';
export type TabAlign = 'left' | 'center' | 'right' | 'stretch';

/** Everything the assistant collects. Nothing reaches the stores before "Übernehmen". */
export interface Draft {
    path: WizardPath;
    language: Lang;
    device: DeviceKind;
    width: number;
    height: number;
    /** 0 = desktop grid on every width above the phone breakpoint. */
    tabletBreakpoint: number;
    tabletCols: number;
    mobileCols: number;
    mobileBreakpoint: number;
    landscapeCols: number;
    flowFill: 'count' | 'height' | 'compact';
    // Raster
    rowHeight: number;
    snapX: number;
    gap: number;
    padding: number;
    // Width
    widthMode: 'fixed' | 'fluid';
    center: boolean;
    heightMode: 'fixed' | 'scale' | 'fill';
    // Look
    themeId: string;
    brightness: BrightnessSource;
    lightThemeId: string;
    darkThemeId: string;
    fontScale: number;
    /** undefined = follows the font size. */
    controlScale: number | undefined;
    // Header
    showHeader: boolean;
    headerTitle: string;
    headerClock: boolean;
    showBell: boolean;
    showConnection: boolean;
    // Tab bar
    tabPosition: 'top' | 'bottom';
    tabStyle: TabStyle;
    tabAlign: TabAlign;
    tabHeight: number;
    // Menu (layouts / sections)
    menu: MenuPlacement;
    // Navigation
    swipe: 'off' | 'tabs' | 'sections';
    idleReturn: boolean;
    idleDelay: number;
    // Numbers
    decimals: number;
    numberFormat: NumberFormat;
    // Layout
    layoutName: string;
    autoSave: boolean;
}

/** The assistant speaks the language picked in step 1 before it is applied. */
export function makeT(lang: Lang) {
    const dict = lang === 'en' ? en : de;
    return (key: TranslationKey, vars?: Record<string, string | number>) => {
        const str = dict[key] ?? de[key] ?? key;
        return vars ? str.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`)) : str;
    };
}
export type T = ReturnType<typeof makeT>;

export type Patch = (p: Partial<Draft>) => void;

export function defaultLayoutName(device: DeviceKind, t: T): string {
    return t(`setup.layout.default.${device}` as TranslationKey);
}

/** The grid behaviour a device kind usually wants (docs: start/#grid-und-breakpoints). */
export function recommendedGrid(device: DeviceKind): Pick<Draft, 'tabletBreakpoint' | 'tabletCols' | 'mobileCols'> {
    return device === 'mixed'
        ? { tabletBreakpoint: 1280, tabletCols: 2, mobileCols: 1 }
        : { tabletBreakpoint: 0, tabletCols: 2, mobileCols: 1 };
}

/**
 * Start values. The start assistant on a fresh install begins from the recommendation for a
 * wall tablet; the design assistant begins from what is configured, so "Weiter" through every
 * step changes nothing.
 */
export function initialDraft(mode: 'start' | 'design'): Draft {
    const fe = useConfigStore.getState().frontend;
    const th = useThemeStore.getState();
    const gs = useGlobalSettingsStore.getState();
    const tb = fe.tabBar ?? {};
    const lang: Lang = fe.language === 'en' ? 'en' : 'de';
    const grid =
        mode === 'design'
            ? { tabletBreakpoint: fe.tabletBreakpoint, tabletCols: fe.tabletCols, mobileCols: fe.mobileCols }
            : recommendedGrid('wall');
    return {
        path: mode === 'design' ? 'full' : 'quick',
        language: lang,
        device: 'wall',
        width: fe.guidelinesWidth || 1280,
        height: fe.guidelinesHeight || 800,
        ...grid,
        mobileBreakpoint: fe.mobileBreakpoint || 600,
        landscapeCols: fe.landscapeCols ?? 0,
        flowFill: fe.flowFill ?? 'count',
        rowHeight: fe.gridRowHeight || 20,
        snapX: fe.gridSnapX || fe.gridRowHeight || 20,
        gap: fe.gridGap ?? 10,
        padding: fe.widgetPadding ?? 16,
        widthMode: fe.gridWidthMode ?? 'fixed',
        center: !!fe.gridCenter,
        heightMode: fe.gridHeightMode ?? 'fixed',
        themeId: th.themeId,
        brightness: normalizeBrightnessSource(th.brightnessSource, th.followBrowser),
        lightThemeId: th.browserLightThemeId,
        darkThemeId: th.browserDarkThemeId,
        fontScale: fe.fontScale || 1,
        controlScale: fe.controlScale,
        showHeader: fe.showHeader !== false,
        headerTitle: fe.headerTitle ?? 'Aura',
        headerClock: deriveHeaderItems(fe).some((i) => i.type === 'clock'),
        showBell: !!fe.showMessageBell,
        showConnection: fe.showConnectionBadge !== false,
        tabPosition: tb.position ?? 'top',
        tabStyle: tb.indicatorStyle ?? 'underline',
        tabAlign: tb.tabsAlignment ?? 'left',
        tabHeight: tb.height ?? 40,
        menu: !fe.layoutDrawerEnabled
            ? 'off'
            : fe.layoutDrawerPlacement === 'sidebar'
              ? fe.layoutDrawerSidebarSide === 'right'
                  ? 'right'
                  : 'left'
              : fe.layoutDrawerPlacement === 'top' || fe.layoutDrawerPlacement === 'bottom'
                ? fe.layoutDrawerPlacement
                : 'button',
        swipe: fe.swipeNavEnabled ? (fe.swipeNavHorizontal === 'off' ? 'tabs' : fe.swipeNavHorizontal) : 'off',
        idleReturn: !!fe.idleReturnEnabled,
        idleDelay: fe.idleReturnDelay || 30,
        decimals: gs.defaultDecimals,
        numberFormat: gs.numberFormat,
        layoutName: defaultLayoutName('wall', makeT(lang)),
        autoSave: true,
    };
}

/** The theme the preview draws with — the dark one when the device decides. */
export function previewThemeId(d: Draft): string {
    return d.brightness === 'browser' ? d.darkThemeId : d.themeId;
}
