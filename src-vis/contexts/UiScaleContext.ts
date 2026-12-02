import { createContext, useContext } from 'react';

/**
 * The dashboard's font scale (Typography → font size) as a number, for sizes a
 * widget sets in pixels: icons, buttons, values with an own px size.
 *
 * Text drawn with Tailwind's text-* classes follows the scale through CSS
 * (`--font-scale`, index.css). An icon of `size={20}` or a button padded by a
 * px option cannot: without this, XXL made every label grow while the up/down
 * buttons of a shutter stayed the size they were.
 *
 * Provided wherever `--font-scale` is set for a widget tree — the frontend page
 * and the admin's previews — with the same, scoped (layout/section) value.
 * Anywhere else it is 1, as is the CSS fallback.
 */
export const UiScaleContext = createContext(1);

export const useUiScale = () => useContext(UiScaleContext);

/** `px` times the scale, rounded to whole pixels; untouched at scale 1. */
export function scalePx(px: number, scale: number): number {
    return scale === 1 ? px : Math.round(px * scale);
}

/** `px` scaled with the dashboard's font scale. */
export function useScaledPx(px: number): number {
    return scalePx(px, useContext(UiScaleContext));
}
