/**
 * The widget's own text size (option `textSize`, px): the size of the card's normal
 * text (Tailwind text-sm, 14 px at font scale 1). Every other text in the card grows
 * or shrinks by the same ratio, on top of the dashboard's font scale — like the
 * title size, which is a px value scaled by the font scale too.
 */
export const TEXT_SIZE_BASE = 14;
export const TEXT_SIZE_MIN = 8;
export const TEXT_SIZE_MAX = 28;

/**
 * Types that set a size per element instead (the Amortisation widget): the one size
 * for the whole card would only be a second knob for the same texts, so it is
 * neither offered nor applied there.
 */
export const OWN_ELEMENT_FONT_TYPES = new Set<string>(['payback']);

/** The stored px size as a factor of the base; undefined when unset, invalid or the base. */
export function ownTextFactor(raw: unknown): number | undefined {
    const n = Number(raw);
    if (raw === undefined || raw === null || raw === '' || !Number.isFinite(n) || n <= 0) return undefined;
    const px = Math.max(TEXT_SIZE_MIN, Math.min(TEXT_SIZE_MAX, Math.round(n)));
    return px === TEXT_SIZE_BASE ? undefined : px / TEXT_SIZE_BASE;
}
