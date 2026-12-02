import { create } from 'zustand';
import { useSyncExternalStore } from 'react';
import { useThemeStore } from '../store/themeStore';
import { wantedBrightness, type BrightnessSourceValue, type ThemeMode } from './themeResolve';

export type { ThemeMode } from './themeResolve';

// ── Datapoint-driven dark/light mode ─────────────────────────────────────────
// `<ns>.config.themeMode.frontend` carries a *mode*, not a theme: it says
// "show something dark now", it does not pick the design. Kept in its own
// (non-persisted) store so every consumer re-renders when it changes without
// the mode ever touching the saved themeId — writing it into themeStore used to
// overwrite the design chosen in the admin, so a device that had ever used the
// header sun/moon button ignored every theme preset from then on (#573).
//
// `rawMode` is what the datapoint says; `mode` is what applies. They differ only
// while the brightness source is `fixed` (#1048): the datapoint is then ignored,
// but its value is kept so switching the source back picks it up again without
// waiting for the next write.
interface ThemeModeState {
    mode: ThemeMode | null;
    rawMode: ThemeMode | null;
    setMode: (mode: ThemeMode | null) => void;
}

function gate(mode: ThemeMode | null): ThemeMode | null {
    return useThemeStore.getState().brightnessSource === 'fixed' ? null : mode;
}

export const useThemeModeStore = create<ThemeModeState>((set) => ({
    mode: null,
    rawMode: null,
    setMode: (mode) => set({ rawMode: mode, mode: gate(mode) }),
}));

// Re-gate whenever the source changes (admin switch, config sync).
useThemeStore.subscribe((s, prev) => {
    if (s.brightnessSource === prev.brightnessSource) return;
    const { rawMode, mode } = useThemeModeStore.getState();
    const next = gate(rawMode);
    if (next !== mode) useThemeModeStore.setState({ mode: next });
});

/** Non-React accessor for the active mode (effects, event handlers, boot code). */
export const themeModeOverride = {
    get value(): ThemeMode | null {
        return useThemeModeStore.getState().mode;
    },
    set value(mode: ThemeMode | null) {
        useThemeModeStore.getState().setMode(mode);
    },
};

export {
    resolveThemeModeId,
    resolveScopedThemeId,
    effectiveBrightnessSource,
    wantedBrightness,
    type ThemeScope,
} from './themeResolve';

/** The brightness this device's system asks for, live. */
function subscribeSystem(cb: () => void): () => void {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener('change', cb);
    return () => mq?.removeEventListener('change', cb);
}
export function systemBrightness(): ThemeMode {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
export function useSystemBrightness(): ThemeMode {
    return useSyncExternalStore(subscribeSystem, systemBrightness, () => 'light');
}

/**
 * The brightness asked for right now: the mode datapoint first, then the browser
 * while the theme follows it, otherwise none (the design decides).
 *
 * `source` is the brightness source in effect where it is asked — a layout or
 * section may set its own (#1063); without one the global source applies.
 */
export function useWantedBrightness(source?: BrightnessSourceValue): ThemeMode | null {
    const rawMode = useThemeModeStore((s) => s.rawMode);
    const globalSource = useThemeStore((s) => s.brightnessSource);
    const system = useSystemBrightness();
    return wantedBrightness(source ?? globalSource, rawMode, system);
}

// Last value seen on <ns>.config.themeMode.frontend, remembered per device.
// The DP only reaches the app once the socket is connected and the initial
// getState pass has run — several hundred ms after the first paint. Until then
// the frontend renders whatever theme localStorage / the remote config carry,
// which is why a tablet reloading at night flashed the daytime theme before
// snapping to dark. Seeding from this cache makes the first paint already
// correct; the DP value still has the final say once it arrives.
const CACHE_KEY = 'aura-theme-mode';

// Colours of the theme last rendered on this device, written by ThemeProvider
// and read by the inline boot script in index.html so the pre-React splash
// matches the theme instead of always being dark.
export const BOOT_COLORS_KEY = 'aura-boot-colors';

export function readCachedThemeMode(): ThemeMode | null {
    try {
        const v = localStorage.getItem(CACHE_KEY);
        return v === 'dark' || v === 'light' ? v : null;
    } catch {
        return null;
    }
}

export function writeCachedThemeMode(mode: ThemeMode | null): void {
    try {
        if (mode) localStorage.setItem(CACHE_KEY, mode);
        else localStorage.removeItem(CACHE_KEY);
    } catch {
        /* quota / private mode */
    }
}

/**
 * Apply the cached DP mode — call before React mounts so the very first paint
 * uses it. Only the mode store is touched, so a stale cache can no longer
 * outlive the datapoint: as soon as the DP arrives (or turns out to be empty)
 * the mode is corrected and the saved design reappears untouched.
 */
export function applyCachedThemeMode(): void {
    const mode = readCachedThemeMode();
    if (mode) useThemeModeStore.getState().setMode(mode);
}
