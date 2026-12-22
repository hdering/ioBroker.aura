/**
 * The widget's own text size (option `textScale`, percent): scales every text in
 * this one card on top of the dashboard's font scale, without touching the layout.
 */
export const TEXT_SCALE_MIN = 50;
export const TEXT_SCALE_MAX = 200;

/** The stored percentage as a factor; undefined when unset, invalid or 100. */
export function ownTextFactor(raw: unknown): number | undefined {
    const n = Number(raw);
    if (raw === undefined || raw === null || raw === '' || !Number.isFinite(n) || n <= 0) return undefined;
    const pct = Math.max(TEXT_SCALE_MIN, Math.min(TEXT_SCALE_MAX, Math.round(n)));
    return pct === 100 ? undefined : pct / 100;
}
