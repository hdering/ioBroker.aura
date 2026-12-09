import type { WidgetConfig } from '../types';

type Pos = WidgetConfig['gridPos'];

const overlaps = (a: Pos, b: Pos) =>
    a.w > 0 &&
    a.h > 0 &&
    b.w > 0 &&
    b.h > 0 &&
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y;

/**
 * Sets one widget of a grid to `w` × `h` cells (#1086) and moves every widget it now covers
 * below it — the way a drag on the corner handle pushes its neighbours away, but without the
 * grid's packing order deciding who yields: the resized widget always keeps its place.
 * A width wider than the grid is cut to `cols`; one that runs past the right edge moves the
 * widget left. Widgets that do not move come back as the same object.
 */
export function resizeInGrid<T extends WidgetConfig>(
    items: readonly T[],
    id: string,
    w: number,
    h: number,
    cols: number,
): T[] {
    const target = items.find((it) => it.id === id);
    if (!target) return [...items];
    const width = Math.max(1, Math.min(Math.round(w), Math.max(1, cols)));
    const height = Math.max(1, Math.round(h));
    const x = Math.max(0, Math.min(target.gridPos.x, cols - width));
    const pos = new Map<string, Pos>(items.map((it) => [it.id, it.gridPos]));
    pos.set(id, { ...target.gridPos, x, w: width, h: height });

    // Everything a moved widget lands on goes below it, in turn — top-down, so a chain of
    // stacked neighbours keeps its order.
    const queue = [id];
    for (let guard = 0; queue.length && guard < 10000; guard++) {
        const moverId = queue.shift()!;
        const mover = pos.get(moverId)!;
        const hit = items
            .filter((it) => it.id !== id && it.id !== moverId && overlaps(mover, pos.get(it.id)!))
            .sort((a, b) => pos.get(a.id)!.y - pos.get(b.id)!.y);
        for (const it of hit) {
            // Everything moved lands at or below the resized widget's bottom edge, so it
            // never comes back onto it — the resized widget itself never moves.
            const p = pos.get(it.id)!;
            if (!overlaps(mover, p)) continue;
            pos.set(it.id, { ...p, y: mover.y + mover.h });
            queue.push(it.id);
        }
    }

    return items.map((it) => {
        const p = pos.get(it.id)!;
        const g = it.gridPos;
        return p.x === g.x && p.y === g.y && p.w === g.w && p.h === g.h ? it : { ...it, gridPos: p };
    });
}
