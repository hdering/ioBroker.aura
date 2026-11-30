import { getTheme } from '../themes';
import type { LayoutSettings } from '../store/dashboardStore';

// Pure theme resolution — no stores, no browser APIs, so node tests can bundle
// it on its own (tools/tests/theme-vars.mjs). themeModeCache re-exports it.

export type ThemeMode = 'dark' | 'light';

/**
 * Resolve a saved theme id against an active dark/light mode.
 *
 * A design whose polarity already matches the requested mode is kept as is — a
 * dark mode does not have to mean the plain `dark` preset. Only when the design
 * has the wrong polarity does the configured counterpart (the same pair the
 * browser sync uses) step in.
 */
export function resolveThemeModeId(
    themeId: string,
    mode: ThemeMode | null,
    darkThemeId: string,
    lightThemeId: string,
): string {
    if (!mode) return themeId;
    const wantDark = mode === 'dark';
    if (getTheme(themeId).dark === wantDark) return themeId;
    return wantDark ? darkThemeId : lightThemeId;
}

/** The theme fields a layout or section may carry. */
export type ThemeScope = Pick<LayoutSettings, 'themeId' | 'themeIdLight' | 'themeIdDark'> | undefined;

/**
 * The design a layout/section shows (#1048).
 *
 * `want` is the brightness something asks for — the mode datapoint, or the
 * browser while the theme follows it — and null when nothing does. Then the
 * nearest scope's single design wins, as it always did.
 *
 * With a brightness asked for, each scope (nearest first) offers its own half of
 * the pair, then its single design if that already has the right polarity; only
 * when no scope can answer does the global pair step in. Before, a layout could
 * hold one design only, and the global pair replaced it whenever the brightness
 * did not match — or always, while the theme followed the browser.
 */
export function resolveScopedThemeId(opts: {
    globalId: string;
    darkId: string;
    lightId: string;
    want: ThemeMode | null;
    /** Nearest first: section, then layout. */
    scopes: ThemeScope[];
    /** While the browser decides, the global single design is not a candidate — the pair is. */
    followBrowser: boolean;
}): string {
    const { globalId, darkId, lightId, want, scopes, followBrowser } = opts;
    if (!want) {
        for (const s of scopes) if (s?.themeId) return s.themeId;
        return globalId;
    }
    const wantDark = want === 'dark';
    for (const s of scopes) {
        const half = wantDark ? s?.themeIdDark : s?.themeIdLight;
        if (half) return half;
        if (s?.themeId && getTheme(s.themeId).dark === wantDark) return s.themeId;
    }
    if (!followBrowser && getTheme(globalId).dark === wantDark) return globalId;
    return wantDark ? darkId : lightId;
}
