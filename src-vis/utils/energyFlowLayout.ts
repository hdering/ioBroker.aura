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
 *
 * A node may hang behind another one (`parent`, one level): it sits one row or
 * column further out on the same side, a little smaller, and its line ends at the
 * parent instead of the house.
 */

export type FlowSide = 'top' | 'bottom' | 'left' | 'right';
export const FLOW_SIDES: readonly FlowSide[] = ['top', 'bottom', 'left', 'right'];

export interface FlowNodeBox {
    key: string;
    side: FlowSide;
    /** Key of the node this one hangs behind (same side, itself at the house). */
    parent?: string;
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
    /** Gap between a parent's text and the line docking there (thick pipes need more). */
    dock: number;
}

export const BASE_GEOMETRY: FlowGeometry = { r: 23, houseR: 31, cellW: 84, busGap: 14, gap: 8, corner: 10, dock: 2 };

export interface PlacedNode {
    key: string;
    side: FlowSide;
    /** Circle centre. */
    x: number;
    y: number;
    /** Circle radius: a node behind another one is smaller. */
    r: number;
    /** Line from the node to the house or its parent (points, node first) and as SVG path. */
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

/** Circle size of a node behind another one, relative to a node at the house. */
export const CHILD_SCALE = 0.87;

/**
 * Which node hangs behind which: child id → parent id. One level: whatever hangs
 * behind a child is taken to that child's parent. Unknown parents and loops are
 * dropped, those nodes dock at the house.
 */
export function flowParents(nodes: { id: string; parent?: string }[]): Map<string, string> {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const out = new Map<string, string>();
    for (const n of nodes) {
        const seen = new Set([n.id]);
        let top: string | undefined;
        let next = n.parent;
        while (next && byId.has(next)) {
            if (seen.has(next)) {
                top = undefined;
                break;
            }
            seen.add(next);
            top = next;
            next = byId.get(next)?.parent;
        }
        if (top) out.set(n.id, top);
    }
    return out;
}

/** A node at the house with the nodes behind it and the cells it takes along its side. */
interface FlowBranch<T> {
    node: T;
    kids: T[];
    /** First cell and number of cells on the side; the node sits in their middle. */
    start: number;
    cells: number;
}

function branchesOf<T extends Pick<FlowNodeBox, 'key' | 'side' | 'parent'>>(nodes: T[], side: FlowSide) {
    let start = 0;
    const list: FlowBranch<T>[] = nodes
        .filter((n) => n.side === side && !n.parent)
        .map((node) => {
            const kids = nodes.filter((n) => n.parent === node.key);
            const cells = Math.max(1, kids.length);
            const b = { node, kids, start, cells };
            start += cells;
            return b;
        });
    return { list, cells: start, kids: list.flatMap((b) => b.kids) };
}

function scaleGeometry(g: FlowGeometry, k: number): FlowGeometry {
    return {
        r: g.r * k,
        houseR: g.houseR * k,
        cellW: g.cellW * k,
        busGap: g.busGap * k,
        gap: g.gap * k,
        corner: g.corner * k,
        dock: g.dock * k,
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

type WidthNode = Pick<FlowNodeBox, 'key' | 'side' | 'parent'>;

/** Width needed left and right of the house centre; a column of nodes behind others widens only its side. */
function halfWidths(nodes: WidthNode[], base: FlowGeometry): { left: number; right: number } {
    const left = branchesOf(nodes, 'left');
    const right = branchesOf(nodes, 'right');
    const half = base.houseR + (left.cells || right.cells ? base.cellW + 2 * base.busGap : base.busGap);
    const outer = base.cellW + base.busGap;
    return { left: half + (left.kids.length ? outer : 0), right: half + (right.kids.length ? outer : 0) };
}

/** Width the diagram needs at k = 1: wider only spreads the nodes, narrower shrinks it. */
export function flowNaturalWidth(nodes: WidthNode[], base: FlowGeometry = BASE_GEOMETRY): number {
    const half = halfWidths(nodes, base);
    return Math.max(
        branchesOf(nodes, 'top').cells * base.cellW,
        branchesOf(nodes, 'bottom').cells * base.cellW,
        half.left + half.right,
        1,
    );
}

/**
 * Places `nodes` around the house in a box `width` wide. The text heights in the
 * boxes are at k = 1; the renderer multiplies them by the returned `k`.
 */
export function layoutFlow(nodes: FlowNodeBox[], width: number, base: FlowGeometry = BASE_GEOMETRY): FlowLayout {
    const topB = branchesOf(nodes, 'top');
    const bottomB = branchesOf(nodes, 'bottom');
    const leftB = branchesOf(nodes, 'left');
    const rightB = branchesOf(nodes, 'right');
    const top = topB.list.map((b) => b.node);
    const bottom = bottomB.list.map((b) => b.node);

    // ── how wide it has to be at k = 1 ──
    const need = flowNaturalWidth(nodes, base);
    const W = Math.max(1, width);
    const k = Math.min(1, W / need);
    const g = scaleGeometry(base, k);
    const kidR = g.r * CHILD_SCALE;

    const cellH = (n: FlowNodeBox) => (n.above + n.below) * k + 2 * g.r;
    const maxOf = (list: FlowNodeBox[], f: (n: FlowNodeBox) => number) => list.reduce((m, n) => Math.max(m, f(n)), 0);

    // ── vertical bands ──
    // Nodes behind others: a row of their own, outside the one at the house.
    const rowH = (list: FlowNodeBox[]) =>
        list.length ? maxOf(list, (n) => n.above * k) + 2 * kidR + maxOf(list, (n) => n.below * k) + 2 * g.busGap : 0;
    const topKidsH = rowH(topB.kids);
    const topAbove = maxOf(top, (n) => n.above * k);
    const topH = top.length ? topKidsH + topAbove + 2 * g.r + maxOf(top, (n) => n.below * k) : 0;
    const bottomAbove = maxOf(bottom, (n) => n.above * k);
    const bottomH = bottom.length ? bottomAbove + 2 * g.r + maxOf(bottom, (n) => n.below * k) : 0;
    // Left and right columns are laid out around the house's centre line: the
    // circles sit at an even pitch, symmetric to it, so a single node lies exactly
    // on it and its line runs straight — centring the whole cell (text above and
    // below differ) put a small jog into the line.
    type Side = typeof leftB;
    const all = (s: Side) => [...s.list.map((b) => b.node), ...s.kids];
    const pitch = (s: Side) => maxOf(all(s), cellH) + g.gap;
    const halfSpan = (s: Side) =>
        s.cells ? ((s.cells - 1) / 2) * pitch(s) + g.r + maxOf(all(s), (n) => Math.max(n.above, n.below) * k) : 0;
    const middleH = Math.max(2 * halfSpan(leftB), 2 * halfSpan(rightB), 2 * g.houseR + 2 * g.busGap);

    const mTop = top.length ? topH + 2 * g.busGap : 0;
    const mBottom = mTop + middleH;
    const bottomEnd = mBottom + (bottom.length ? 2 * g.busGap + bottomH : 0);
    const height = bottomEnd + rowH(bottomB.kids);

    // In the middle; an outer column on one side pushes the house aside only when it gets tight.
    const half = halfWidths(nodes, g);
    const cx = Math.max(half.left, Math.min(W / 2, W - half.right));
    const cy = mTop + middleH / 2;
    const busTop = topH + g.busGap;
    const busBottom = mBottom + g.busGap;

    const placed: PlacedNode[] = [];
    const add = (n: FlowNodeBox, x: number, y: number, r: number, points: [number, number][]) => {
        const pts = simplify(points);
        placed.push({
            key: n.key,
            side: n.side,
            x,
            y,
            r,
            points: pts,
            d: roundedPath(pts, g.corner),
            length: polylineLength(pts),
        });
    };

    // Top and bottom: evenly over the full width. The line of a node behind another
    // one ends at the parent's text, which sits between the two circles.
    const kidTopAbove = maxOf(topB.kids, (n) => n.above * k);
    const kidBottomAbove = maxOf(bottomB.kids, (n) => n.above * k);
    topB.list.forEach(({ node: n, kids, start, cells }) => {
        const x = ((start + cells / 2) * W) / topB.cells;
        const y = topKidsH + topAbove + g.r;
        add(n, x, y, g.r, [
            [x, y + g.r],
            [x, busTop],
            [cx, busTop],
            [cx, cy - g.houseR],
        ]);
        kids.forEach((c, i) => {
            const kx = ((start + i + 0.5) * W) / topB.cells;
            const ky = kidTopAbove + kidR;
            const bus = topKidsH - g.busGap;
            add(c, kx, ky, kidR, [
                [kx, ky + kidR],
                [kx, bus],
                [x, bus],
                [x, y - g.r - n.above * k - g.dock],
            ]);
        });
    });
    bottomB.list.forEach(({ node: n, kids, start, cells }) => {
        const x = ((start + cells / 2) * W) / bottomB.cells;
        const y = mBottom + 2 * g.busGap + bottomAbove + g.r;
        add(n, x, y, g.r, [
            [x, y - g.r],
            [x, busBottom],
            [cx, busBottom],
            [cx, cy + g.houseR],
        ]);
        kids.forEach((c, i) => {
            const kx = ((start + i + 0.5) * W) / bottomB.cells;
            const ky = bottomEnd + 2 * g.busGap + kidBottomAbove + kidR;
            const bus = bottomEnd + g.busGap;
            add(c, kx, ky, kidR, [
                [kx, ky - kidR],
                [kx, bus],
                [x, bus],
                [x, y + g.r + n.below * k + g.dock],
            ]);
        });
    });

    // Left and right: stacked, spread evenly over the middle band; nodes behind
    // others in a column of their own at the outer edge.
    const column = (s: Side, edge: number, dir: 1 | -1) => {
        const step = pitch(s);
        const at = (cell: number) => cy + (cell - (s.cells - 1) / 2) * step;
        const inner = edge + dir * (s.kids.length ? g.cellW + g.busGap : 0);
        const x = inner + (dir * g.cellW) / 2;
        const busX = inner + dir * (g.cellW + g.busGap);
        const kx = edge + (dir * g.cellW) / 2;
        const kidBus = edge + dir * (g.cellW + g.busGap / 2);
        s.list.forEach(({ node: n, kids, start, cells }) => {
            const y = at(start + (cells - 1) / 2);
            add(n, x, y, g.r, [
                [x + dir * g.r, y],
                [busX, y],
                [busX, cy],
                [cx - dir * g.houseR, cy],
            ]);
            kids.forEach((c, i) => {
                const ky = at(start + i);
                add(c, kx, ky, kidR, [
                    [kx + dir * kidR, ky],
                    [kidBus, ky],
                    [kidBus, y],
                    [x - dir * g.r, y],
                ]);
            });
        });
    };
    column(leftB, 0, 1);
    column(rightB, W, -1);

    return { k, geometry: g, width: W, height, house: { x: cx, y: cy }, nodes: placed };
}
