/**
 * Geometry of the rail-style energy flow diagram (evcc widget, layout `rail`).
 *
 * The house sits in the middle; every other node docks on one of four sides.
 * Each side has a collector rail between its nodes and the house and one trunk
 * into the house, so a node's line is: stub to the rail, along the rail, trunk
 * into the house — right angles with rounded corners. Positions only, no React:
 * the widget renders the nodes as HTML on top of the SVG lines this returns.
 *
 * Top and bottom spread over the full width, left and right stack in the middle
 * band. The diagram is as tall as its content; when the width is too small for a
 * side, everything shrinks by one common factor `k` (the circles keep one size).
 */

export type FlowSide = 'top' | 'bottom' | 'left' | 'right';
export const FLOW_SIDES: readonly FlowSide[] = ['top', 'bottom', 'left', 'right'];

export interface FlowNodeBox {
    key: string;
    side: FlowSide;
    /** Height of what is drawn above the circle (label, values), px at k = 1. */
    above: number;
    /** Height of what is drawn below the circle, px at k = 1. */
    below: number;
}

export interface FlowGeometry {
    /** Node circle radius. */
    r: number;
    /** House circle radius. */
    houseR: number;
    /** Width of one node cell (label chip), also the width of a side column. */
    cellW: number;
    /** Distance between a node row/column and its collector rail, and rail to house band. */
    busGap: number;
    /** Vertical gap between two nodes of a left/right column. */
    gap: number;
    /** Corner radius of the lines. */
    corner: number;
}

export const BASE_GEOMETRY: FlowGeometry = { r: 23, houseR: 31, cellW: 84, busGap: 14, gap: 8, corner: 10 };

export interface PlacedNode {
    key: string;
    side: FlowSide;
    /** Circle centre. */
    x: number;
    y: number;
    /** Line from the node to the house (points, node first) and as SVG path. */
    points: [number, number][];
    d: string;
    /** Path length, px. */
    length: number;
}

export interface FlowLayout {
    /** Common shrink factor (≤ 1); multiply every size the renderer draws by it. */
    k: number;
    geometry: FlowGeometry;
    width: number;
    height: number;
    house: { x: number; y: number };
    nodes: PlacedNode[];
}

function scaleGeometry(g: FlowGeometry, k: number): FlowGeometry {
    return {
        r: g.r * k,
        houseR: g.houseR * k,
        cellW: g.cellW * k,
        busGap: g.busGap * k,
        gap: g.gap * k,
        corner: g.corner * k,
    };
}

/** Drops repeated and collinear points, so a straight line stays one segment. */
function simplify(points: [number, number][]): [number, number][] {
    const out: [number, number][] = [];
    for (const p of points) {
        const last = out[out.length - 1];
        if (last && Math.abs(last[0] - p[0]) < 0.01 && Math.abs(last[1] - p[1]) < 0.01) continue;
        if (out.length >= 2) {
            const a = out[out.length - 2];
            const b = out[out.length - 1];
            const cross = (b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0]);
            if (Math.abs(cross) < 0.01) {
                out[out.length - 1] = p;
                continue;
            }
        }
        out.push(p);
    }
    return out;
}

const fx = (n: number) => Math.round(n * 100) / 100;

/** Polyline as SVG path with rounded corners (quadratic, radius `r` at most). */
export function roundedPath(points: [number, number][], r: number): string {
    const pts = simplify(points);
    if (pts.length === 0) return '';
    let d = `M ${fx(pts[0][0])} ${fx(pts[0][1])}`;
    for (let i = 1; i < pts.length; i++) {
        const p = pts[i];
        if (i === pts.length - 1) {
            d += ` L ${fx(p[0])} ${fx(p[1])}`;
            break;
        }
        const a = pts[i - 1];
        const b = pts[i + 1];
        const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]);
        const l2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
        const rr = Math.min(r, l1 / 2, l2 / 2);
        const s: [number, number] = [p[0] - ((p[0] - a[0]) / l1) * rr, p[1] - ((p[1] - a[1]) / l1) * rr];
        const e: [number, number] = [p[0] + ((b[0] - p[0]) / l2) * rr, p[1] + ((b[1] - p[1]) / l2) * rr];
        d += ` L ${fx(s[0])} ${fx(s[1])} Q ${fx(p[0])} ${fx(p[1])} ${fx(e[0])} ${fx(e[1])}`;
    }
    return d;
}

export function polylineLength(points: [number, number][]): number {
    let n = 0;
    for (let i = 1; i < points.length; i++)
        n += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    return n;
}

/** Same polyline, other direction (for flows towards the node). */
export function reversePath(points: [number, number][], r: number): string {
    return roundedPath([...points].reverse(), r);
}

/**
 * Places `nodes` around the house in a box `width` wide. The text heights in the
 * boxes are at k = 1; the renderer multiplies them by the returned `k`.
 */
/** Width the diagram needs at k = 1: wider only spreads the nodes, narrower shrinks it. */
export function flowNaturalWidth(nodes: Pick<FlowNodeBox, 'side'>[], base: FlowGeometry = BASE_GEOMETRY): number {
    const count = (side: FlowSide) => nodes.filter((n) => n.side === side).length;
    const sideW = count('left') || count('right') ? base.cellW + 2 * base.busGap : base.busGap;
    return Math.max(count('top') * base.cellW, count('bottom') * base.cellW, 2 * (base.houseR + sideW), 1);
}

export function layoutFlow(nodes: FlowNodeBox[], width: number, base: FlowGeometry = BASE_GEOMETRY): FlowLayout {
    const by = (side: FlowSide) => nodes.filter((n) => n.side === side);
    const top = by('top');
    const bottom = by('bottom');
    const left = by('left');
    const right = by('right');

    // ── how wide it has to be at k = 1 ──
    const need = flowNaturalWidth(nodes, base);
    const W = Math.max(1, width);
    const k = Math.min(1, W / need);
    const g = scaleGeometry(base, k);

    const cellH = (n: FlowNodeBox) => (n.above + n.below) * k + 2 * g.r;
    const maxOf = (list: FlowNodeBox[], f: (n: FlowNodeBox) => number) => list.reduce((m, n) => Math.max(m, f(n)), 0);

    // ── vertical bands ──
    const topAbove = maxOf(top, (n) => n.above * k);
    const topH = top.length ? topAbove + 2 * g.r + maxOf(top, (n) => n.below * k) : 0;
    const bottomAbove = maxOf(bottom, (n) => n.above * k);
    const bottomH = bottom.length ? bottomAbove + 2 * g.r + maxOf(bottom, (n) => n.below * k) : 0;
    // Left and right columns are laid out around the house's centre line: the
    // circles sit at an even pitch, symmetric to it, so a single node lies exactly
    // on it and its line runs straight — centring the whole cell (text above and
    // below differ) put a small jog into the line.
    const pitch = (list: FlowNodeBox[]) => maxOf(list, cellH) + g.gap;
    const halfSpan = (list: FlowNodeBox[]) =>
        list.length
            ? ((list.length - 1) / 2) * pitch(list) + g.r + maxOf(list, (n) => Math.max(n.above, n.below) * k)
            : 0;
    const middleH = Math.max(2 * halfSpan(left), 2 * halfSpan(right), 2 * g.houseR + 2 * g.busGap);

    const mTop = top.length ? topH + 2 * g.busGap : 0;
    const mBottom = mTop + middleH;
    const height = mBottom + (bottom.length ? 2 * g.busGap + bottomH : 0);

    const cx = W / 2;
    const cy = mTop + middleH / 2;
    const busTop = topH + g.busGap;
    const busBottom = mBottom + g.busGap;
    const busLeft = g.cellW + g.busGap;
    const busRight = W - g.cellW - g.busGap;

    const placed: PlacedNode[] = [];
    const add = (n: FlowNodeBox, x: number, y: number, points: [number, number][]) => {
        const pts = simplify(points);
        placed.push({
            key: n.key,
            side: n.side,
            x,
            y,
            points: pts,
            d: roundedPath(pts, g.corner),
            length: polylineLength(pts),
        });
    };

    // Top and bottom: evenly over the full width.
    top.forEach((n, i) => {
        const x = ((i + 0.5) * W) / top.length;
        const y = topAbove + g.r;
        add(n, x, y, [
            [x, y + g.r],
            [x, busTop],
            [cx, busTop],
            [cx, cy - g.houseR],
        ]);
    });
    bottom.forEach((n, i) => {
        const x = ((i + 0.5) * W) / bottom.length;
        const y = mBottom + 2 * g.busGap + bottomAbove + g.r;
        add(n, x, y, [
            [x, y - g.r],
            [x, busBottom],
            [cx, busBottom],
            [cx, cy + g.houseR],
        ]);
    });

    // Left and right: stacked, spread evenly over the middle band.
    const column = (list: FlowNodeBox[], x: number, busX: number, dir: 1 | -1) => {
        const step = pitch(list);
        list.forEach((n, i) => {
            const y = cy + (i - (list.length - 1) / 2) * step;
            add(n, x, y, [
                [x + dir * g.r, y],
                [busX, y],
                [busX, cy],
                [cx - dir * g.houseR, cy],
            ]);
        });
    };
    column(left, g.cellW / 2, busLeft, 1);
    column(right, W - g.cellW / 2, busRight, -1);

    return { k, geometry: g, width: W, height, house: { x: cx, y: cy }, nodes: placed };
}
