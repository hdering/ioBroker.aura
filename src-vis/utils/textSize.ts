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
 * Types that size their text themselves, so the one size for the whole card would only be
 * a second knob for the same texts (#1130): it is neither offered nor applied there.
 * payback has a size per element; the others have one setting for all of their text.
 * feed has its own size only as a ticker.
 */
const OWN_TEXT_SIZE_TYPES = new Set<string>([
    'payback',
    'calendar',
    'jsontable',
    'historytable',
    'adapterlogs',
    'adapterstatus',
    'weather',
]);

/** False when the type sizes its own text — the frame's textSize does nothing there. */
export function textSizeApplies(type: string, layout?: string): boolean {
    if (OWN_TEXT_SIZE_TYPES.has(type)) return false;
    if (type === 'feed' && layout === 'ticker') return false;
    return true;
}

/**
 * Whether the edit dialog offers the field. The mirror draws another widget and takes that
 * widget's size when it is picked (MirrorConfig), so a field of its own makes no sense there.
 */
export function textSizeOffered(type: string, layout?: string): boolean {
    return type !== 'mirror' && textSizeApplies(type, layout);
}

/** The stored px size as a factor of the base; undefined when unset, invalid or the base. */
export function ownTextFactor(raw: unknown): number | undefined {
    const n = Number(raw);
    if (raw === undefined || raw === null || raw === '' || !Number.isFinite(n) || n <= 0) return undefined;
    const px = Math.max(TEXT_SIZE_MIN, Math.min(TEXT_SIZE_MAX, Math.round(n)));
    return px === TEXT_SIZE_BASE ? undefined : px / TEXT_SIZE_BASE;
}
