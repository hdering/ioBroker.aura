import { useEffect } from 'react';
import { Sun, Moon, Circle } from 'lucide-react';
import { useThemeStore } from '../../../../store/themeStore';
import { resolveScopedThemeId, useThemeModeStore } from '../../../../utils/themeModeCache';
import type { LayoutSettings } from '../../../../store/dashboardStore';
import { getTheme } from '../../../../themes';
import type { VarScope } from '../../../../utils/themeVars';
import { browserBrightness, useEditBrightness } from './editBrightness';
import { useT } from '../../../../i18n';

/**
 * A light AND a dark theme are actually showing on this installation right now:
 * the theme follows the browser, or a dark/light mode is set.
 *
 * Only decides where the Design page OPENS (the visible half instead of the
 * shared set). The Hell/Dunkel tabs themselves are always offered (#1048): the
 * admin browser cannot know whether a tablet elsewhere has the mode datapoint
 * set, so hiding them on that guess left the halves unreachable.
 */
export function useHasTwoBrightnesses(): boolean {
    const followBrowser = useThemeStore((s) => s.followBrowser);
    const mode = useThemeModeStore((s) => s.mode);
    return followBrowser || mode !== null;
}

/**
 * The design a half (or the shared choice) of a scope stands for — the same
 * resolution the frontend applies (#1048).
 *
 * `base` is the scope's single design. `light`/`dark` is what the frontend shows
 * when that brightness is asked for: the scope's own half, its single design if
 * that already has the polarity, otherwise the global pair.
 */
export function useHalfThemeId(scope: VarScope, ls: LayoutSettings | undefined): string {
    const themeId = useThemeStore((s) => s.themeId);
    const followBrowser = useThemeStore((s) => s.followBrowser);
    const darkId = useThemeStore((s) => s.browserDarkThemeId);
    const lightId = useThemeStore((s) => s.browserLightThemeId);
    if (scope === 'base') return ls?.themeId ?? themeId;
    return resolveScopedThemeId({ globalId: themeId, darkId, lightId, want: scope, scopes: [ls], followBrowser });
}

/**
 * The half that is on screen right now — same order of precedence the frontend
 * uses: an explicit dark/light mode beats everything, then the browser sync,
 * then the polarity of the design that is simply set.
 *
 * The admin runs outside <App/>, so neither the mode datapoint subscription nor
 * the browser-sync effect is mounted here; both sources are read from what they
 * left behind (the mode store is seeded from its cache in main.tsx).
 */
export function useShownBrightness(): 'light' | 'dark' {
    const themeId = useThemeStore((s) => s.themeId);
    const followBrowser = useThemeStore((s) => s.followBrowser);
    const mode = useThemeModeStore((s) => s.mode);
    if (mode) return mode;
    if (followBrowser) return browserBrightness();
    return getTheme(themeId).dark ? 'dark' : 'light';
}

/**
 * Open the Design page on the half the user is looking at (#640).
 *
 * It used to start on "Gemeinsam" every time, which is the safe half (it feeds
 * both) but not the visible one: whoever clicked "Hell" or "Dunkel" once and
 * then set a colour on the wrong half saw nothing change and read it as the
 * accent overriding their value. Only the opening choice is made here — the
 * moment a tab is clicked the page stops deciding, and the Design page forgets
 * the choice again when it unmounts, so the next visit re-reads the screen.
 */
export function useStartBrightness(): void {
    const twoBrightnesses = useHasTwoBrightnesses();
    const shown = useShownBrightness();
    const startAt = useEditBrightness((s) => s.startAt);
    const forget = useEditBrightness((s) => s.forget);
    useEffect(() => {
        startAt(twoBrightnesses ? shown : 'base');
    }, [twoBrightnesses, shown, startAt]);
    useEffect(() => forget, [forget]);
}

interface BrightnessTabsProps {
    value: VarScope;
    onChange: (scope: VarScope) => void;
    /** Drop the "shared" tab where only the two halves make sense (preset picker). */
    scopes?: VarScope[];
    /** Scopes that currently carry something — marked with a dot. */
    filled?: VarScope[];
}

/** Segmented control: shared / light / dark. */
export function BrightnessTabs({
    value,
    onChange,
    scopes = ['base', 'light', 'dark'],
    filled = [],
}: BrightnessTabsProps) {
    const t = useT();
    const label: Record<VarScope, string> = {
        base: t('theme.scope.base'),
        light: t('theme.scope.light'),
        dark: t('theme.scope.dark'),
    };
    const icon: Record<VarScope, React.ReactNode> = {
        base: <Circle size={12} />,
        light: <Sun size={12} />,
        dark: <Moon size={12} />,
    };
    return (
        <div
            className="inline-flex rounded-lg p-0.5 gap-0.5"
            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
        >
            {scopes.map((s) => (
                <button
                    key={s}
                    data-aura-brightness={s}
                    aria-pressed={value === s}
                    onClick={() => onChange(s)}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors"
                    style={{
                        background: value === s ? 'color-mix(in srgb, var(--accent) 18%, transparent)' : 'transparent',
                        color: value === s ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                >
                    {icon[s]}
                    {label[s]}
                    {filled.includes(s) && (
                        <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ background: value === s ? 'var(--accent)' : 'var(--text-secondary)' }}
                        />
                    )}
                </button>
            ))}
        </div>
    );
}
