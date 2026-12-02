import { createContext, createElement, useContext, type ReactNode } from 'react';

/**
 * The dashboard's two size factors as numbers, for sizes a widget sets in pixels.
 *
 * - **Font scale** (Typography → font size, `fontScale`): text. Text drawn with
 *   Tailwind's text-* classes follows it through CSS (`--font-scale`, index.css);
 *   a table's or a value's own px font size reads it here.
 * - **Control scale** (Typography → controls, `controlScale`): icons, buttons,
 *   toggles, chips — everything one taps or that marks a widget. Unset, it follows
 *   the font scale, so one slider still grows both. Its CSS twin is `--ui-scale`
 *   (index.css falls back to `--font-scale` when it is not set).
 *
 * Without this, XXL made every label grow while the up/down buttons of a shutter
 * stayed the size they were.
 *
 * Provided wherever the variables are set for a widget tree — the frontend page and
 * the admin's previews — with the same, scoped (layout/section) values. Anywhere
 * else both are 1, as are the CSS fallbacks.
 */
export const UiScaleContext = createContext(1);
export const FontScaleContext = createContext(1);

/** Control scale: icons, buttons, toggles. */
export const useUiScale = () => useContext(UiScaleContext);
/** Font scale: text with an own px size. */
export const useFontScale = () => useContext(FontScaleContext);

/** `px` times the scale, rounded to whole pixels; untouched at scale 1. */
export function scalePx(px: number, scale: number): number {
    return scale === 1 ? px : Math.round(px * scale);
}

/** `px` scaled with the control scale (icons, buttons). */
export function useScaledPx(px: number): number {
    return scalePx(px, useContext(UiScaleContext));
}

/** `px` scaled with the font scale (text). */
export function useFontScaledPx(px: number): number {
    return scalePx(px, useContext(FontScaleContext));
}

/** Effective control scale: its own setting, else the font scale. */
export function effectiveControlScale(s: { fontScale?: number; controlScale?: number }): number {
    return s.controlScale ?? s.fontScale ?? 1;
}

/** Both contexts for a widget tree, from its effective settings. */
export function ScaleProvider({
    settings,
    children,
}: {
    settings: { fontScale?: number; controlScale?: number };
    children?: ReactNode;
}) {
    return createElement(
        FontScaleContext.Provider,
        { value: settings.fontScale ?? 1 },
        createElement(UiScaleContext.Provider, { value: effectiveControlScale(settings) }, children),
    );
}
