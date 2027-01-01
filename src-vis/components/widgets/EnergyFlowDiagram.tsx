import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import {
    BatteryMedium,
    Car,
    Cylinder,
    Droplets,
    Flame,
    Gauge,
    Home,
    Plug,
    ShowerHead,
    Sun,
    UtilityPole,
} from 'lucide-react';
import type { RowClickProps } from '../../hooks/useRowPopup';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import {
    BASE_GEOMETRY,
    flowNaturalWidth,
    layoutFlow,
    reversePath,
    type FlowNodeBox,
    type FlowSide,
} from '../../utils/energyFlowLayout';

/**
 * Rail-style energy flow (energy-flow widget; evcc widget layout `rail` and the
 * custom-grid cell `flow-rail`): the house in the middle, sources and consumers docked on the
 * four sides, lines at right angles with running dots in the flow's colour. The
 * geometry is in utils/energyFlowLayout; this file only draws it — SVG for the
 * lines, HTML for the nodes (text truncation and icons come for free there).
 *
 * Variant `water` (energy-flow layout „Wasserfluss“): the same geometry drawn as
 * pipes — a wall, the bore filled with water while it flows, light ripples running
 * in the flow's direction — and a level fills its circle from below like a tank.
 */

export type FlowIconKind =
    | 'pv'
    | 'grid'
    | 'battery'
    | 'home'
    | 'car'
    | 'heat'
    | 'plug'
    | 'inflow'
    | 'meter'
    | 'tank'
    | 'tap';

export interface FlowNodeView {
    key: string;
    side: FlowSide;
    /** Key of the node this one hangs behind (on the same side); undefined = the house. */
    parent?: string;
    label: string;
    icon: FlowIconKind;
    /** Icon name from the icon picker; wins over `icon`. */
    customIcon?: string;
    /** Power shown in the circle, W (absolute). */
    power: number;
    /** Direction of the flow: towards the house, away from it, or none. */
    dir: 'in' | 'out' | 'none';
    /** Colour while power flows. */
    color: string;
    /** Ring around the circle, % (state of charge); null/undefined = none. */
    ring?: number | null;
    /** Text lines under the label (state of charge, daily energy). */
    lines: string[];
    /** Click handling of a node with its own action; undefined = not clickable. */
    click?: RowClickProps;
}

export interface EnergyFlowDiagramProps {
    nodes: FlowNodeView[];
    house: { power: number; lines: string[]; click?: RowClickProps };
    fmt: (w: number) => string;
    /** Size factor (flowScale × auto scale × font scale). */
    scale?: number;
    /**
     * Horizontal place: 'stretch' (default) spreads the nodes over the full width;
     * left/center/right keep the diagram at its natural width and place it.
     */
    align?: 'stretch' | 'left' | 'center' | 'right';
    /** 'power' (default): thin lines with running dots; 'water': pipes with running ripples. */
    variant?: 'power' | 'water';
    /** Below this value (in the unit `power` is given in) a node counts as idle; default 10 (W). */
    activeMin?: number;
    /** Speed of dots / ripples in px per second at scale 1, from the node's value; default by watts. */
    speed?: (value: number) => number;
}

// Text metrics at scale 1 — the layout reserves exactly this much room.
const CHIP_H = 16;
const LINE_H = 12;
const TEXT_GAP = 3;
/** Below this the node counts as idle (no line colour, no dots) — watts. */
const ACTIVE_W = 10;
const powerSpeed = (w: number) => 28 + Math.min(110, w / 40);
/** Water: bigger circles — a flow rate and its unit („12.5“ over „l/min“) need the room. */
const WATER_GEOMETRY = { ...BASE_GEOMETRY, r: 28, houseR: 36, cellW: 90, dock: 7 };

/**
 * The value in a circle. Water puts the unit on its own smaller line under the
 * number: „12.5 l/min“ in one line does not fit a circle.
 */
function ValueText({
    text,
    size,
    water,
    className,
}: {
    text: string;
    size: number;
    water: boolean;
    className?: string;
}) {
    const cut = water ? text.lastIndexOf(' ') : -1;
    if (cut < 0)
        return (
            <span
                className={className}
                style={{ fontSize: size, lineHeight: 1.15, fontWeight: 700, whiteSpace: 'nowrap' }}
            >
                {text}
            </span>
        );
    return (
        <span
            className={className}
            style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                lineHeight: 1.05,
                whiteSpace: 'nowrap',
            }}
        >
            <span style={{ fontSize: size * 1.1, fontWeight: 700 }}>{text.slice(0, cut)}</span>
            <span style={{ fontSize: size * 0.8, fontWeight: 500, opacity: 0.85 }}>{text.slice(cut + 1)}</span>
        </span>
    );
}

function boxFor(n: FlowNodeView): FlowNodeBox {
    const lines = n.lines.length * LINE_H;
    const base = { key: n.key, side: n.side, parent: n.parent };
    switch (n.side) {
        case 'top':
            return { ...base, above: CHIP_H + lines + TEXT_GAP, below: 0 };
        case 'bottom':
            return { ...base, above: 0, below: TEXT_GAP + CHIP_H + lines };
        default:
            return { ...base, above: CHIP_H + TEXT_GAP, below: lines ? TEXT_GAP + lines : 0 };
    }
}

function NodeIcon({ kind, custom, size }: { kind: FlowIconKind; custom?: string; size: number }) {
    const p = { size, strokeWidth: 1.8, style: { display: 'block', flex: 'none' } as CSSProperties };
    if (custom) {
        const Custom = getWidgetIcon(custom, Plug);
        return <Custom {...p} />;
    }
    switch (kind) {
        case 'pv':
            return <Sun {...p} />;
        case 'grid':
            return <UtilityPole {...p} />;
        case 'battery':
            return <BatteryMedium {...p} />;
        case 'home':
            return <Home {...p} />;
        case 'car':
            return <Car {...p} />;
        case 'heat':
            return <Flame {...p} />;
        case 'inflow':
            return <Droplets {...p} />;
        case 'meter':
            return <Gauge {...p} />;
        case 'tank':
            return <Cylinder {...p} />;
        case 'tap':
            return <ShowerHead {...p} />;
        default:
            return <Plug {...p} />;
    }
}

/** Running dots along `d`; speed grows with the power, spacing stays even. */
function FlowDots({
    d,
    length,
    color,
    speed: base,
    k,
}: {
    d: string;
    length: number;
    color: string;
    speed: number;
    k: number;
}) {
    const speed = base * k; // px per second
    const dur = Math.max(0.4, length / Math.max(1, speed));
    const count = Math.max(2, Math.round(length / (34 * k)));
    return (
        <>
            {Array.from({ length: count }, (_, i) => (
                <circle key={i} r={2.4 * k} fill={color}>
                    <animateMotion dur={`${dur}s`} begin={`${(-i * dur) / count}s`} repeatCount="indefinite" path={d} />
                </circle>
            ))}
        </>
    );
}

/**
 * A dash pattern running along `d` (in its direction): streaks, bubbles. Pattern
 * lengths are at scale 1; `speed` in px per second at scale 1.
 */
function Running({
    d,
    pattern,
    speed,
    k,
    width,
    opacity,
    className,
}: {
    d: string;
    pattern: number[];
    speed: number;
    k: number;
    width: number;
    opacity: number;
    className?: string;
}) {
    const period = pattern.reduce((a, b) => a + b, 0) * k;
    const dur = Math.max(0.3, period / Math.max(1, speed * k));
    return (
        <path
            className={className}
            d={d}
            fill="none"
            stroke="#ffffff"
            strokeOpacity={opacity}
            strokeWidth={width * k}
            strokeLinecap="round"
            strokeDasharray={pattern.map((v) => v * k).join(' ')}
        >
            <animate attributeName="stroke-dashoffset" from={period} to={0} dur={`${dur}s`} repeatCount="indefinite" />
        </path>
    );
}

/**
 * One pipe along `d` (in the flow's direction): the wall, the bore — empty while
 * nothing flows — and, while water flows, a body shaded darker at the walls and
 * lighter in the middle, a shimmering sheen, slow streaks and irregular air
 * bubbles at two depths, each at its own pace, so it reads as water rather than
 * as a dashed line.
 */
function Pipe({ d, color, active, speed, k }: { d: string; color: string; active: boolean; speed: number; k: number }) {
    return (
        <g className="aura-evcc-flow-pipe" data-active={active ? 'true' : undefined}>
            <path d={d} fill="none" stroke="var(--app-border)" strokeWidth={11 * k} strokeLinecap="round" />
            <path
                className="aura-evcc-flow-water"
                d={d}
                fill="none"
                stroke={active ? `color-mix(in srgb, ${color} 78%, #0b1f3a)` : 'var(--app-bg)'}
                strokeWidth={8 * k}
                strokeLinecap="round"
            />
            {active && (
                <>
                    <path d={d} fill="none" stroke={color} strokeWidth={4.5 * k} strokeLinecap="round" />
                    <path d={d} fill="none" stroke="#ffffff" strokeWidth={1.2 * k} strokeLinecap="round">
                        <animate
                            attributeName="stroke-opacity"
                            values="0.15;0.4;0.2;0.35;0.15"
                            dur="3.2s"
                            repeatCount="indefinite"
                        />
                    </path>
                    <Running d={d} pattern={[16, 24, 9, 33]} speed={speed * 0.6} k={k} width={4} opacity={0.18} />
                    <Running
                        d={d}
                        pattern={[0.01, 19, 0.01, 31, 0.01, 12, 0.01, 41]}
                        speed={speed * 0.8}
                        k={k}
                        width={1.4}
                        opacity={0.5}
                    />
                    <Running
                        className="aura-evcc-flow-ripple"
                        d={d}
                        pattern={[0.01, 14, 0.01, 23, 0.01, 9, 0.01, 29]}
                        speed={speed}
                        k={k}
                        width={2.4}
                        opacity={0.85}
                    />
                </>
            )}
        </g>
    );
}

function Ring({ pct, color, size, width }: { pct: number; color: string; size: number; width: number }) {
    const r = (size - width) / 2;
    const c = 2 * Math.PI * r;
    const v = Math.max(0, Math.min(100, pct));
    return (
        <svg
            width={size}
            height={size}
            className="aura-evcc-flow-ring"
            style={{ position: 'absolute', left: 0, top: 0, transform: 'rotate(-90deg)', pointerEvents: 'none' }}
        >
            <circle
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={color}
                strokeWidth={width}
                strokeLinecap="round"
                strokeDasharray={`${(c * v) / 100} ${c}`}
            />
        </svg>
    );
}

export function EnergyFlowDiagram({
    nodes,
    house,
    fmt,
    scale = 1,
    align = 'stretch',
    variant = 'power',
    activeMin = ACTIVE_W,
    speed = powerSpeed,
}: EnergyFlowDiagramProps) {
    const water = variant === 'water';
    const geo = water ? WATER_GEOMETRY : BASE_GEOMETRY;
    const isActive = (n: FlowNodeView) => n.dir !== 'none' && n.power > activeMin;
    const [node, setNode] = useState<HTMLDivElement | null>(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        if (!node) return;
        setWidth(node.clientWidth);
        const ro = new ResizeObserver((e) => {
            const w = e[0]?.contentRect.width;
            if (w != null) setWidth(w);
        });
        ro.observe(node);
        return () => ro.disconnect();
    }, [node]);

    const s = scale;
    const layout = useMemo(() => {
        const base = {
            r: geo.r * s,
            houseR: geo.houseR * s,
            cellW: geo.cellW * s,
            busGap: geo.busGap * s,
            gap: geo.gap * s,
            corner: geo.corner * s,
            dock: geo.dock * s,
        };
        const boxes = nodes.map((n) => {
            const b = boxFor(n);
            return { ...b, above: b.above * s, below: b.below * s };
        });
        return layoutFlow(boxes, width || 280, base);
    }, [nodes, width, s, geo]);

    const placed: CSSProperties =
        align === 'stretch'
            ? {}
            : {
                  // The geometry is linear in s, so is the width it needs.
                  maxWidth: Math.ceil(flowNaturalWidth(nodes.map(boxFor), geo) * s),
                  marginLeft: align === 'left' ? undefined : 'auto',
                  marginRight: align === 'right' ? undefined : 'auto',
              };

    const k = layout.k * s; // every text size and stroke below
    const g = layout.geometry;
    const byKey = new Map(layout.nodes.map((p) => [p.key, p]));

    return (
        <div
            ref={setNode}
            className="aura-evcc-flow relative w-full"
            style={{ height: layout.height, minWidth: 0, ...placed }}
            data-flow-k={layout.k.toFixed(3)}
        >
            <svg
                width={layout.width}
                height={layout.height}
                style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
            >
                {water &&
                    nodes.map((n) => {
                        const p = byKey.get(n.key);
                        if (!p) return null;
                        // Points run node → house; water out of the house runs the other way.
                        const d = n.dir === 'out' ? reversePath(p.points, g.corner) : p.d;
                        return (
                            <Pipe key={n.key} d={d} color={n.color} active={isActive(n)} speed={speed(n.power)} k={k} />
                        );
                    })}
                {!water &&
                    nodes.map((n) => {
                        const p = byKey.get(n.key);
                        if (!p) return null;
                        const active = isActive(n);
                        return (
                            <path
                                key={n.key}
                                d={p.d}
                                fill="none"
                                stroke={active ? n.color : 'var(--app-border)'}
                                strokeOpacity={active ? 0.45 : 0.8}
                                strokeWidth={2 * k}
                                strokeLinecap="round"
                            />
                        );
                    })}
                {!water &&
                    nodes.map((n) => {
                        const p = byKey.get(n.key);
                        if (!p || !isActive(n)) return null;
                        // Points run node → house; a flow into the house follows them,
                        // one out of it runs the other way.
                        const d = n.dir === 'in' ? p.d : reversePath(p.points, g.corner);
                        return (
                            <FlowDots
                                key={`dots-${n.key}`}
                                d={d}
                                length={p.length}
                                color={n.color}
                                speed={speed(n.power)}
                                k={k}
                            />
                        );
                    })}
            </svg>

            {nodes.map((n) => {
                const p = byKey.get(n.key);
                if (!p) return null;
                const active = isActive(n);
                const box = boxFor(n);
                const level =
                    water && n.ring != null && Number.isFinite(n.ring) ? Math.max(0, Math.min(100, n.ring)) : null;
                const chip = (
                    <span
                        className="aura-evcc-flow-label truncate"
                        style={{
                            maxWidth: '100%',
                            height: CHIP_H * k,
                            lineHeight: `${CHIP_H * k}px`,
                            fontSize: 10 * k,
                            fontWeight: 600,
                            padding: `0 ${6 * k}px`,
                            borderRadius: 6 * k,
                            color: active ? n.color : 'var(--text-secondary)',
                            background: `color-mix(in srgb, ${active ? n.color : 'var(--text-secondary)'} 16%, transparent)`,
                        }}
                    >
                        {n.label}
                    </span>
                );
                const lines = n.lines.map((l, i) => (
                    <span
                        key={i}
                        className="aura-evcc-flow-line truncate"
                        style={{
                            maxWidth: '100%',
                            height: LINE_H * k,
                            lineHeight: `${LINE_H * k}px`,
                            fontSize: 9.5 * k,
                            color: 'var(--text-secondary)',
                        }}
                    >
                        {l}
                    </span>
                ));
                const d = 2 * p.r;
                const ck = (k * p.r) / g.r; // what is drawn inside the circle shrinks with it
                // The SOC ring is a sibling of the bordered circle inside an unbordered box of the
                // same size: as a child of the circle it would be placed inside the border (padding
                // box) and sit shifted right and down by the border width.
                const circle = (
                    <div className="aura-evcc-flow-node-ring-box relative shrink-0" style={{ width: d, height: d }}>
                        <div
                            className="aura-evcc-flow-node-circle relative shrink-0 flex flex-col items-center justify-center"
                            style={{
                                width: d,
                                height: d,
                                borderRadius: '50%',
                                // Water: a level fills the circle from below like a tank.
                                background:
                                    level != null
                                        ? `linear-gradient(to top, color-mix(in srgb, ${n.color} 30%, var(--app-surface)) ${level}%, var(--app-surface) ${level}%)`
                                        : 'var(--app-surface)',
                                border: `${(water ? 2.5 : 1.5) * k}px solid ${active ? n.color : 'var(--app-border)'}`,
                                boxShadow: active
                                    ? `0 0 ${10 * k}px color-mix(in srgb, ${n.color} 45%, transparent)`
                                    : undefined,
                                color: active ? n.color : 'var(--text-secondary)',
                                boxSizing: 'border-box',
                            }}
                        >
                            <NodeIcon kind={n.icon} custom={n.customIcon} size={Math.round(15 * ck)} />
                            <ValueText
                                className="aura-evcc-flow-value"
                                text={fmt(n.power)}
                                size={9 * ck}
                                water={water}
                            />
                            {level != null && <span className="aura-evcc-flow-level" hidden data-level={level} />}
                        </div>
                        {!water && n.ring != null && Number.isFinite(n.ring) && (
                            <Ring pct={n.ring} color={n.color} size={d} width={3 * k} />
                        )}
                    </div>
                );
                const textGap = TEXT_GAP * k;
                return (
                    <div
                        key={n.key}
                        className={`aura-evcc-flow-node aura-evcc-flow-${n.side}${n.click ? ' aura-evcc-flow-node-clickable' : ''}`}
                        data-node={n.key}
                        data-parent={n.parent}
                        style={{
                            position: 'absolute',
                            left: p.x - g.cellW / 2,
                            top: p.y - p.r - box.above * k,
                            width: g.cellW,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            cursor: n.click ? 'pointer' : undefined,
                        }}
                        {...n.click}
                    >
                        {n.side === 'top' ? (
                            <>
                                {chip}
                                {lines}
                                <div style={{ height: textGap }} />
                                {circle}
                            </>
                        ) : n.side === 'bottom' ? (
                            <>
                                {circle}
                                <div style={{ height: textGap }} />
                                {chip}
                                {lines}
                            </>
                        ) : (
                            <>
                                {chip}
                                <div style={{ height: textGap }} />
                                {circle}
                                {lines.length > 0 && <div style={{ height: textGap }} />}
                                {lines}
                            </>
                        )}
                    </div>
                );
            })}

            <div
                className={`aura-evcc-flow-house flex flex-col items-center justify-center${house.click ? ' aura-evcc-flow-house-clickable' : ''}`}
                style={{
                    position: 'absolute',
                    left: layout.house.x - g.houseR,
                    top: layout.house.y - g.houseR,
                    width: 2 * g.houseR,
                    height: 2 * g.houseR,
                    borderRadius: '50%',
                    background: 'var(--app-surface)',
                    border: `${(water ? 3 : 2) * k}px solid var(--app-border)`,
                    color: 'var(--text-primary)',
                    boxSizing: 'border-box',
                    cursor: house.click ? 'pointer' : undefined,
                }}
                {...house.click}
            >
                <NodeIcon kind="home" size={Math.round(17 * k)} />
                <ValueText text={fmt(house.power)} size={10.5 * k} water={water} />
                {house.lines.map((l, i) => (
                    <span
                        key={i}
                        style={{
                            fontSize: 8.5 * k,
                            lineHeight: 1.1,
                            color: 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {l}
                    </span>
                ))}
            </div>
        </div>
    );
}
