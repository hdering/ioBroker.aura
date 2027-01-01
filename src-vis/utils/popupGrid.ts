/**
 * The grid of a popup view in a dialog that may be narrower than the view was designed for
 * (a phone, a small window, a set popup width; #1137). The cards never run past the dialog:
 *
 * - enough room: the designed columns, more of them when the dialog is wider;
 * - a little too narrow: the same arrangement with slightly narrower columns;
 * - much too narrow: the cards keep their column count, capped to the row, and wrap.
 */

/** Down to this share of the designed width the arrangement is kept and only its columns shrink. */
const KEEP_FROM = 0.75;

export interface PopupGridItem {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface PopupGrid {
    cols: number;
    /** The arrangement does not fit: place the cards with `wrapPopupItems`. */
    wrap: boolean;
}

/** `width` = inner width in px, `span` = columns the view uses, `colPx` = one column without its gap. */
export function popupGrid(width: number, span: number, colPx: number, gap: number): PopupGrid {
    if (width <= 0) return { cols: 12, wrap: false };
    const fitting = Math.max(2, Math.floor((width - gap) / (colPx + gap)));
    if (fitting >= span) return { cols: fitting, wrap: false };
    if (width >= KEEP_FROM * (span * (colPx + gap) - gap)) return { cols: Math.max(2, span), wrap: false };
    return { cols: Math.max(2, Math.round((width + gap) / (colPx + gap))), wrap: true };
}

/** Reading order, left to right, a new row when the next card does not fit. Keeps the input order. */
export function wrapPopupItems<T extends PopupGridItem>(items: T[], cols: number): T[] {
    const order = items.map((_, i) => i).sort((a, b) => items[a].y - items[b].y || items[a].x - items[b].x);
    const out = [...items];
    let x = 0;
    let y = 0;
    let rowH = 0;
    for (const i of order) {
        const w = Math.min(items[i].w, cols);
        if (x > 0 && x + w > cols) {
            x = 0;
            y += rowH;
            rowH = 0;
        }
        out[i] = { ...items[i], x, y, w };
        x += w;
        rowH = Math.max(rowH, items[i].h);
    }
    return out;
}
