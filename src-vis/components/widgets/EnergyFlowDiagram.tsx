import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { BatteryMedium, Car, Flame, Home, Plug, Sun, UtilityPole } from 'lucide-react';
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
 */

export type FlowIconKind = 'pv' | 'grid' | 'battery' | 'home' | 'car' | 'heat' | 'plug';

export interface FlowNodeView {
    key: string;
    side: FlowSide;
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
}

export interface EnergyFlowDiagramProps {
    nodes: FlowNodeView[];
    house: { power: number; lines: string[] };
    fmt: (w: number) => string;
    /** Size factor (flowScale × auto scale × font scale). */
    scale?: number;
    /**
     * Horizontal place: 'stretch' (default) spreads the nodes over the full width;
     * left/center/right keep the diagram at its natural width and place it.
     */
    align?: 'stretch' | 'left' | 'center' | 'right';
}

// Text metrics at scale 1 — the layout reserves exactly this much room.
const CHIP_H = 16;
const LINE_H = 12;
const TEXT_GAP = 3;
/** Below this the node counts as idle (no line colour, no dots). */
const ACTIVE_W = 10;

function boxFor(n: FlowNodeView): FlowNodeBox {
    const lines = n.lines.length * LINE_H;
    switch (n.side) {
        case 'top':
            return { key: n.key, side: n.side, above: CHIP_H + lines + TEXT_GAP, below: 0 };
        case 'bottom':
            return { key: n.key, side: n.side, above: 0, below: TEXT_GAP + CHIP_H + lines };
        default:
            return { key: n.key, side: n.side, above: CHIP_H + TEXT_GAP, below: lines ? TEXT_GAP + lines : 0 };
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
        default:
            return <Plug {...p} />;
    }
}

/** Running dots along `d`; speed grows with the power, spacing stays even. */
function FlowDots({
    d,
    length,
    color,
    power,
    k,
}: {
    d: string;
    length: number;
    color: string;
    power: number;
    k: number;
}) {
    const speed = (28 + Math.min(110, power / 40)) * k; // px per second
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

export function EnergyFlowDiagram({ nodes, house, fmt, scale = 1, align = 'stretch' }: EnergyFlowDiagramProps) {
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
            r: BASE_GEOMETRY.r * s,
            houseR: BASE_GEOMETRY.houseR * s,
            cellW: BASE_GEOMETRY.cellW * s,
            busGap: BASE_GEOMETRY.busGap * s,
            gap: BASE_GEOMETRY.gap * s,
            corner: BASE_GEOMETRY.corner * s,
        };
        const boxes = nodes.map((n) => {
            const b = boxFor(n);
            return { ...b, above: b.above * s, below: b.below * s };
        });
        return layoutFlow(boxes, width || 280, base);
    }, [nodes, width, s]);

    const placed: CSSProperties =
        align === 'stretch'
            ? {}
            : {
                  // The geometry is linear in s, so is the width it needs.
                  maxWidth: Math.ceil(flowNaturalWidth(nodes) * s),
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
                {nodes.map((n) => {
                    const p = byKey.get(n.key);
                    if (!p) return null;
                    const active = n.dir !== 'none' && n.power > ACTIVE_W;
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
                {nodes.map((n) => {
                    const p = byKey.get(n.key);
                    if (!p || n.dir === 'none' || n.power <= ACTIVE_W) return null;
                    // Points run node → house; a flow into the house follows them,
                    // one out of it runs the other way.
                    const d = n.dir === 'in' ? p.d : reversePath(p.points, g.corner);
                    return (
                        <FlowDots key={`dots-${n.key}`} d={d} length={p.length} color={n.color} power={n.power} k={k} />
                    );
                })}
            </svg>

            {nodes.map((n) => {
                const p = byKey.get(n.key);
                if (!p) return null;
                const active = n.dir !== 'none' && n.power > ACTIVE_W;
                const box = boxFor(n);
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
                const d = 2 * g.r;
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
                                background: 'var(--app-surface)',
                                border: `${1.5 * k}px solid ${active ? n.color : 'var(--app-border)'}`,
                                boxShadow: active
                                    ? `0 0 ${10 * k}px color-mix(in srgb, ${n.color} 45%, transparent)`
                                    : undefined,
                                color: active ? n.color : 'var(--text-secondary)',
                                boxSizing: 'border-box',
                            }}
                        >
                            <NodeIcon kind={n.icon} custom={n.customIcon} size={Math.round(15 * k)} />
                            <span
                                className="aura-evcc-flow-value"
                                style={{ fontSize: 9 * k, lineHeight: 1.15, fontWeight: 700, whiteSpace: 'nowrap' }}
                            >
                                {fmt(n.power)}
                            </span>
                        </div>
                        {n.ring != null && Number.isFinite(n.ring) && (
                            <Ring pct={n.ring} color={n.color} size={d} width={3 * k} />
                        )}
                    </div>
                );
                const textGap = TEXT_GAP * k;
                return (
                    <div
                        key={n.key}
                        className={`aura-evcc-flow-node aura-evcc-flow-${n.side}`}
                        data-node={n.key}
                        style={{
                            position: 'absolute',
                            left: p.x - g.cellW / 2,
                            top: p.y - g.r - box.above * k,
                            width: g.cellW,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                        }}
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
                className="aura-evcc-flow-house flex flex-col items-center justify-center"
                style={{
                    position: 'absolute',
                    left: layout.house.x - g.houseR,
                    top: layout.house.y - g.houseR,
                    width: 2 * g.houseR,
                    height: 2 * g.houseR,
                    borderRadius: '50%',
                    background: 'var(--app-surface)',
                    border: `${2 * k}px solid var(--app-border)`,
                    color: 'var(--text-primary)',
                    boxSizing: 'border-box',
                }}
            >
                <NodeIcon kind="home" size={Math.round(17 * k)} />
                <span style={{ fontSize: 10.5 * k, lineHeight: 1.15, fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {fmt(house.power)}
                </span>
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
