import type { CSSProperties, ReactNode } from 'react';
import { Bell, Clock, Menu, Wifi, Hand } from 'lucide-react';
import { getTheme } from '../../themes';
import { formatNum } from '../../utils/formatValue';
import { previewThemeId, type Draft, type MenuPlacement, type T, type TabAlign, type TabStyle } from './setupDraft';

/** Which part of the preview the current step explains. */
export type Highlight = 'grid' | 'raster' | 'width' | 'header' | 'tabbar' | 'menu' | 'nav' | 'numbers' | 'look' | null;

type Vars = Record<string, string | undefined>;

/** Preview width — larger on wide screens (Tailwind 2xl, matches the column in setupUi). */
const previewWidth = () => (typeof window !== 'undefined' && window.innerWidth >= 1536 ? 480 : 400);
/** Wider designs are drawn as if the screen were this wide, or the text would be dust. */
const MAX_VIRTUAL_W = 1000;
const HEADER_H = 48;

/** Sample cards in grid cells, sized for the default pitch (20 px cells, 10 px gap). */
const SAMPLE_TILES: { w: number; h: number; kind: 'temp' | 'power' | 'lights' | 'chart' | 'weather' | 'energy' }[] = [
    { w: 8, h: 5, kind: 'temp' },
    { w: 8, h: 5, kind: 'power' },
    { w: 12, h: 8, kind: 'chart' },
    { w: 8, h: 8, kind: 'lights' },
    { w: 8, h: 5, kind: 'energy' },
    { w: 12, h: 5, kind: 'weather' },
    { w: 8, h: 5, kind: 'temp' },
    { w: 8, h: 8, kind: 'lights' },
];

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
    kind: (typeof SAMPLE_TILES)[number]['kind'];
}

/** Which grid the dashboard uses at this width — the same rule as the frontend (#413). */
export function gridModeAt(d: Draft, width: number): { mode: 'phone' | 'tablet' | 'desktop'; cols: number } {
    if (d.mobileBreakpoint > 0 && width < d.mobileBreakpoint) return { mode: 'phone', cols: d.mobileCols };
    if (d.tabletBreakpoint > d.mobileBreakpoint && width < d.tabletBreakpoint)
        return { mode: 'tablet', cols: d.tabletCols };
    return { mode: 'desktop', cols: 0 };
}

/**
 * Lays the sample cards out the way the dashboard would at `areaW` × `areaH` px:
 * a shelf-packed grid on the desktop (fixed or fluid), a column flow on tablet and phone.
 */
function layoutTiles(d: Draft, areaW: number, areaH: number, viewW: number): Box[] {
    const { gap, snapX, rowHeight } = d;
    const pitchX = snapX + gap;
    const pitchY = rowHeight + gap;
    const pxH = (h: number) => h * rowHeight + (h - 1) * gap;
    const grid = gridModeAt(d, viewW);
    if (grid.mode !== 'desktop') {
        const n = Math.max(1, grid.cols);
        const colW = (areaW - gap * (n + 1)) / n;
        const heights = Array<number>(n).fill(gap);
        return SAMPLE_TILES.map((s) => {
            const c = heights.indexOf(Math.min(...heights));
            const h = pxH(s.h);
            const box = { x: gap + c * (colW + gap), y: heights[c], w: colW, h, kind: s.kind };
            heights[c] += h + gap;
            return box;
        });
    }
    // Desktop: the cards were designed for the guideline width — pack them into that many columns.
    const cols = Math.max(4, Math.floor((d.width - gap) / pitchX));
    let x = 0;
    let y = 0;
    let rowBottom = 0;
    const cells = SAMPLE_TILES.map((s) => {
        const w = Math.min(s.w, cols);
        if (x + w > cols) {
            x = 0;
            y = rowBottom;
        }
        const c = { x, y, w, h: s.h, kind: s.kind };
        x += w;
        rowBottom = Math.max(rowBottom, y + s.h);
        return c;
    });
    const extentX = Math.max(...cells.map((c) => c.x + c.w)) * pitchX + gap;
    const extentY = Math.max(...cells.map((c) => c.y + c.h)) * pitchY + gap;
    let fx = 1;
    let fy = 1;
    let offsetX = 0;
    if (d.widthMode === 'fluid') {
        fx = areaW / extentX;
        if (d.heightMode === 'scale') fy = fx;
        else if (d.heightMode === 'fill') fy = Math.max(1, areaH / extentY);
    } else if (d.center && extentX < areaW) {
        offsetX = (areaW - extentX) / 2;
    }
    return cells.map((c) => ({
        x: offsetX + (gap + c.x * pitchX) * fx,
        y: (gap + c.y * pitchY) * fy,
        w: (c.w * snapX + (c.w - 1) * gap) * fx,
        h: pxH(c.h) * fy,
        kind: c.kind,
    }));
}

function hlStyle(on: boolean, v: Vars, scale: number): CSSProperties {
    if (!on) return {};
    const t = 3 / scale;
    return {
        outline: `${t}px solid ${v['--accent']}`,
        outlineOffset: -t,
        boxShadow: `0 0 0 ${2 * t}px color-mix(in srgb, ${v['--accent']} 35%, transparent)`,
        position: 'relative',
        zIndex: 2,
    };
}

function TabStrip({
    labels,
    style,
    align,
    height,
    fontScale,
    v,
    bg,
    leading,
}: {
    labels: string[];
    style: TabStyle;
    align: TabAlign;
    height: number;
    fontScale: number;
    v: Vars;
    bg?: string;
    leading?: ReactNode;
}) {
    const justify = { left: 'flex-start', center: 'center', right: 'flex-end', stretch: 'stretch' }[align];
    return (
        <div
            style={{
                height,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '0 10px',
                background: bg ?? v['--nav-bg'] ?? v['--app-surface'],
                borderBottom: `1px solid ${v['--app-border']}`,
                flexShrink: 0,
            }}
        >
            {leading}
            <div style={{ display: 'flex', flex: 1, justifyContent: justify, gap: 6, height: '100%' }}>
                {labels.map((l, i) => {
                    const active = i === 0;
                    const pill = style === 'pills' || style === 'filled';
                    return (
                        <div
                            key={l}
                            style={{
                                flex: align === 'stretch' ? 1 : undefined,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '0 14px',
                                margin: pill ? '6px 0' : 0,
                                fontSize: 14 * fontScale,
                                fontWeight: active ? 600 : 400,
                                color: active
                                    ? style === 'filled' || style === 'pills'
                                        ? '#fff'
                                        : v['--accent']
                                    : v['--text-secondary'],
                                background: active && pill ? v['--accent'] : 'transparent',
                                borderRadius: style === 'pills' ? 999 : style === 'filled' ? 6 : 0,
                                borderBottom:
                                    active && style === 'underline'
                                        ? `3px solid ${v['--accent']}`
                                        : '3px solid transparent',
                                borderTop: '3px solid transparent',
                            }}
                        >
                            {l}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

function Toggle({ on, scale, v }: { on: boolean; scale: number; v: Vars }) {
    return (
        <span
            style={{
                width: 36 * scale,
                height: 20 * scale,
                borderRadius: 999,
                background: on ? v['--accent'] : (v['--switch-off-bg'] ?? v['--app-border']),
                position: 'relative',
                flexShrink: 0,
            }}
        >
            <span
                style={{
                    position: 'absolute',
                    top: 2 * scale,
                    left: on ? undefined : 2 * scale,
                    right: on ? 2 * scale : undefined,
                    width: 16 * scale,
                    height: 16 * scale,
                    borderRadius: 999,
                    background: '#fff',
                }}
            />
        </span>
    );
}

function TileBody({ box, d, v, t, hlNumbers }: { box: Box; d: Draft; v: Vars; t: T; hlNumbers: boolean }) {
    const fs = d.fontScale;
    const cs = d.controlScale ?? fs;
    const num = (n: number) => formatNum(n, d.decimals, d.numberFormat);
    const valueStyle: CSSProperties = {
        color: v['--text-primary'],
        fontSize: 24 * fs,
        fontWeight: 600,
        lineHeight: 1.15,
        ...(hlNumbers
            ? { background: `color-mix(in srgb, ${v['--accent']} 25%, transparent)`, borderRadius: 4, padding: '0 4px' }
            : {}),
    };
    const title = (s: string) => (
        <div style={{ color: v['--text-secondary'], fontSize: 12 * fs, marginBottom: 4 }}>{s}</div>
    );
    switch (box.kind) {
        case 'temp':
            return (
                <>
                    {title(t('setup.sample.living'))}
                    <span style={valueStyle}>{num(21.5)} °C</span>
                </>
            );
        case 'power':
            return (
                <>
                    {title(t('setup.sample.power'))}
                    <span style={valueStyle}>{num(1234.5)} W</span>
                </>
            );
        case 'energy':
            return (
                <>
                    {title(t('setup.sample.energy'))}
                    <span style={valueStyle}>{num(12.34)} kWh</span>
                </>
            );
        case 'weather':
            return (
                <>
                    {title(t('setup.sample.weather'))}
                    <span style={valueStyle}>☀ {num(18)} °C</span>
                </>
            );
        case 'lights':
            return (
                <>
                    {title(t('setup.sample.lights'))}
                    {[t('setup.sample.light1'), t('setup.sample.light2'), t('setup.sample.light3')].map((l, i) => (
                        <div
                            key={l}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 6,
                                padding: `${5 * cs}px 0`,
                                fontSize: 14 * fs,
                                color: v['--text-primary'],
                            }}
                        >
                            <span style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                                {l}
                            </span>
                            <Toggle on={i !== 1} scale={cs} v={v} />
                        </div>
                    ))}
                </>
            );
        case 'chart': {
            const pts = [30, 42, 38, 55, 70, 64, 80, 72, 50, 44];
            const path = pts.map((p, i) => `${(i / (pts.length - 1)) * 100},${100 - p}`).join(' ');
            return (
                <>
                    {title(t('setup.sample.chart'))}
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ width: '100%', height: '70%' }}>
                        <polyline
                            points={path}
                            fill="none"
                            stroke={v['--accent']}
                            strokeWidth={3}
                            vectorEffect="non-scaling-stroke"
                        />
                    </svg>
                </>
            );
        }
    }
}

/**
 * A small, drawn dashboard in the draft's theme, header, tab bar, menu, grid and number
 * format. It is laid out in real CSS pixels for the target screen and scaled down, so a
 * 16 px gap looks like a 16 px gap next to a 20 px cell. `highlight` rings the part the
 * current step explains.
 */
export { previewWidth };

export function MiniDashboard({
    draft: d,
    t,
    highlight,
    width = previewWidth(),
    screen,
}: {
    draft: Draft;
    t: T;
    highlight: Highlight;
    width?: number;
    /** Screen size to draw; default the target device of the draft. */
    screen?: { w: number; h: number };
}) {
    const v = getTheme(previewThemeId(d)).vars as unknown as Vars;
    const sw = screen?.w ?? d.width;
    const sh = screen?.h ?? d.height;
    const vw = Math.min(Math.max(320, sw), MAX_VIRTUAL_W);
    const vh = Math.round(vw * (sh / Math.max(1, sw)));
    const scale = width / vw;
    const grid = gridModeAt(d, sw);
    // Below the tablet breakpoint the frontend turns a docked sidebar into a menu button ('auto').
    const menu: MenuPlacement =
        grid.mode !== 'desktop' && (d.menu === 'left' || d.menu === 'right') ? 'button' : d.menu;
    const sidebar = menu === 'left' || menu === 'right';
    const tabH = d.tabHeight;
    const headerH = d.showHeader ? HEADER_H * Math.max(1, d.fontScale * 0.9) : 0;
    const barsH = headerH + tabH + (menu === 'top' || menu === 'bottom' ? tabH : 0);
    const sidebarW = sidebar ? 200 : 0;
    const areaW = vw - sidebarW;
    const areaH = vh - barsH;
    const tiles = layoutTiles(d, areaW, areaH, sw);
    const tabs = [t('setup.sample.tabHome'), t('setup.sample.tabLights'), t('setup.sample.tabEnergy')];
    const sections = [t('setup.sample.secGround'), t('setup.sample.secUpper'), t('setup.sample.secGarden')];
    const hamburger = (
        <span style={{ display: 'flex', color: v['--text-primary'], ...hlStyle(highlight === 'menu', v, scale) }}>
            <Menu size={20 * d.fontScale} />
        </span>
    );
    const tabBar = (
        <div style={hlStyle(highlight === 'tabbar' || highlight === 'nav', v, scale)}>
            <TabStrip labels={tabs} style={d.tabStyle} align={d.tabAlign} height={tabH} fontScale={d.fontScale} v={v} />
        </div>
    );
    const sectionBar = (
        <div style={hlStyle(highlight === 'menu', v, scale)}>
            <TabStrip labels={sections} style="filled" align="left" height={tabH} fontScale={d.fontScale} v={v} />
        </div>
    );
    const rasterOverlay = highlight === 'raster' && grid.mode === 'desktop' && d.widthMode === 'fixed';
    const pitchX = d.snapX + d.gap;
    const pitchY = d.rowHeight + d.gap;

    return (
        <div
            data-aura-setup-preview
            style={{
                width,
                height: vh * scale,
                overflow: 'hidden',
                borderRadius: 10,
                border: `1px solid ${v['--app-border']}`,
                boxShadow: '0 4px 18px rgba(0,0,0,0.18)',
            }}
        >
            <div
                style={{
                    width: vw,
                    height: vh,
                    transform: `scale(${scale})`,
                    transformOrigin: '0 0',
                    background: v['--app-bg'],
                    display: 'flex',
                    flexDirection: 'column',
                    position: 'relative',
                    overflow: 'hidden',
                }}
            >
                {d.showHeader && (
                    <div
                        style={{
                            height: headerH,
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 14,
                            padding: '0 16px',
                            background: v['--header-bg'] ?? v['--app-surface'],
                            color: v['--header-text'] ?? v['--text-primary'],
                            borderBottom: `1px solid ${v['--app-border']}`,
                            fontSize: 17 * d.fontScale,
                            ...hlStyle(highlight === 'header', v, scale),
                        }}
                    >
                        {menu === 'button' && hamburger}
                        <span style={{ fontWeight: 700, flex: 1 }}>{d.headerTitle || 'Aura'}</span>
                        {d.headerClock && (
                            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                <Clock size={16 * d.fontScale} /> 12:34
                            </span>
                        )}
                        {d.showBell && <Bell size={18 * d.fontScale} />}
                        {d.showConnection && <Wifi size={18 * d.fontScale} style={{ color: v['--accent-green'] }} />}
                    </div>
                )}
                {menu === 'top' && sectionBar}
                {d.tabPosition === 'top' && tabBar}
                <div
                    style={{
                        flex: 1,
                        display: 'flex',
                        flexDirection: menu === 'right' ? 'row-reverse' : 'row',
                        minHeight: 0,
                    }}
                >
                    {sidebar && (
                        <div
                            style={{
                                width: sidebarW,
                                flexShrink: 0,
                                padding: 10,
                                background: v['--nav-bg'] ?? v['--app-surface'],
                                [menu === 'right' ? 'borderLeft' : 'borderRight']: `1px solid ${v['--app-border']}`,
                                ...hlStyle(highlight === 'menu', v, scale),
                            }}
                        >
                            {sections.map((s, i) => (
                                <div
                                    key={s}
                                    style={{
                                        padding: '10px 12px',
                                        marginBottom: 4,
                                        borderRadius: 8,
                                        fontSize: 14 * d.fontScale,
                                        color: i === 0 ? '#fff' : v['--text-primary'],
                                        background: i === 0 ? v['--accent'] : 'transparent',
                                    }}
                                >
                                    {s}
                                </div>
                            ))}
                        </div>
                    )}
                    <div
                        style={{
                            flex: 1,
                            position: 'relative',
                            overflow: 'hidden',
                            ...hlStyle(highlight === 'width' || highlight === 'grid', v, scale),
                            ...(rasterOverlay
                                ? {
                                      backgroundImage: `repeating-linear-gradient(90deg, transparent 0 ${d.gap}px, color-mix(in srgb, ${v['--accent']} 12%, transparent) ${d.gap}px ${pitchX}px), repeating-linear-gradient(180deg, transparent 0 ${d.gap}px, color-mix(in srgb, ${v['--accent']} 12%, transparent) ${d.gap}px ${pitchY}px)`,
                                  }
                                : {}),
                        }}
                    >
                        {tiles.map((b, i) => (
                            <div
                                key={i}
                                style={{
                                    position: 'absolute',
                                    left: b.x,
                                    top: b.y,
                                    width: b.w,
                                    height: b.h,
                                    boxSizing: 'border-box',
                                    padding: d.padding,
                                    overflow: 'hidden',
                                    background: v['--widget-bg'],
                                    border: `${v['--widget-border-width'] ?? '1px'} solid ${v['--widget-border']}`,
                                    borderRadius: v['--widget-radius'],
                                    boxShadow: v['--widget-shadow'],
                                    display: 'flex',
                                    flexDirection: 'column',
                                }}
                            >
                                <TileBody box={b} d={d} v={v} t={t} hlNumbers={highlight === 'numbers'} />
                            </div>
                        ))}
                        {highlight === 'nav' && d.swipe !== 'off' && (
                            <div
                                style={{
                                    position: 'absolute',
                                    inset: 0,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    pointerEvents: 'none',
                                }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 12,
                                        padding: '10px 18px',
                                        borderRadius: 999,
                                        background: v['--accent'],
                                        color: '#fff',
                                        fontSize: 28,
                                        boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
                                    }}
                                >
                                    ← <Hand size={34} /> →
                                </div>
                            </div>
                        )}
                        {highlight === 'nav' && d.idleReturn && (
                            <div
                                style={{
                                    position: 'absolute',
                                    right: 12,
                                    bottom: 12,
                                    padding: '6px 12px',
                                    borderRadius: 8,
                                    background: v['--accent'],
                                    color: '#fff',
                                    fontSize: 18,
                                }}
                            >
                                {t('setup.nav.idleBadge', { s: d.idleDelay, tab: tabs[0] })}
                            </div>
                        )}
                    </div>
                </div>
                {d.tabPosition === 'bottom' && tabBar}
                {menu === 'bottom' && sectionBar}
                {menu === 'button' && !d.showHeader && (
                    <div
                        style={{
                            position: 'absolute',
                            left: 12,
                            top: headerH + (d.tabPosition === 'top' ? tabH : 0) + 12,
                            width: 44,
                            height: 44,
                            borderRadius: 999,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: v['--accent'],
                            color: '#fff',
                            boxShadow: '0 3px 12px rgba(0,0,0,0.3)',
                            zIndex: 3,
                            ...hlStyle(highlight === 'menu', v, scale),
                        }}
                    >
                        <Menu size={22} />
                    </div>
                )}
            </div>
        </div>
    );
}

// ── Explanatory drawings ─────────────────────────────────────────────────────

const LABEL = { fontSize: 11, fill: 'var(--text-secondary)' } as const;

function Dim({
    x1,
    y1,
    x2,
    y2,
    label,
    lx,
    ly,
    anchor = 'middle',
    fs,
}: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    label: string;
    lx: number;
    ly: number;
    anchor?: 'start' | 'middle' | 'end';
    fs: number;
}) {
    return (
        <g>
            <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="var(--accent)"
                strokeWidth={fs * 0.15}
                markerStart="url(#aura-setup-arrow)"
                markerEnd="url(#aura-setup-arrow)"
            />
            <text x={lx} y={ly} textAnchor={anchor} style={{ ...LABEL, fontSize: fs, fill: 'var(--text-primary)' }}>
                {label}
            </text>
        </g>
    );
}

/**
 * The grid explained: cells, a card spanning several of them, the gap between two cards
 * and the padding inside one — drawn to scale with the draft's numbers.
 */
export function RasterDiagram({ draft: d, t }: { draft: Draft; t: T }) {
    const { snapX, rowHeight, gap, padding } = d;
    const cols = 6;
    const rows = 4;
    const left = 70;
    const top = 34;
    const gridW = cols * snapX + (cols + 1) * gap;
    const gridH = rows * rowHeight + (rows + 1) * gap;
    const W = left + gridW + 10;
    const H = top + gridH + 34;
    const fs = Math.max(10, W / 30);
    const cx = (c: number) => left + gap + c * (snapX + gap);
    const cy = (r: number) => top + gap + r * (rowHeight + gap);
    const cardW = 3 * snapX + 2 * gap;
    const cardH = 3 * rowHeight + 2 * gap;
    const padIn = Math.min(padding, cardW / 2 - 2, cardH / 2 - 2);
    return (
        <svg data-aura-setup-raster viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxHeight: 215 }}>
            <defs>
                <marker
                    id="aura-setup-arrow"
                    viewBox="0 0 10 10"
                    refX="5"
                    refY="5"
                    markerWidth="4"
                    markerHeight="4"
                    orient="auto-start-reverse"
                >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--accent)" />
                </marker>
            </defs>
            <rect x={left} y={top} width={gridW} height={gridH} fill="var(--app-bg)" stroke="var(--app-border)" />
            {Array.from({ length: rows }).map((_, r) =>
                Array.from({ length: cols }).map((__, c) => (
                    <rect
                        key={`${r}-${c}`}
                        x={cx(c)}
                        y={cy(r)}
                        width={snapX}
                        height={rowHeight}
                        fill="color-mix(in srgb, var(--accent) 10%, transparent)"
                        stroke="color-mix(in srgb, var(--accent) 35%, transparent)"
                        strokeDasharray="3 2"
                        strokeWidth={0.6}
                    />
                )),
            )}
            {/* two cards: 3×3 cells each */}
            {[0, 3].map((c) => (
                <g key={c}>
                    <rect
                        x={cx(c)}
                        y={cy(0)}
                        width={cardW}
                        height={cardH}
                        rx={Math.min(8, cardW / 8)}
                        fill="var(--widget-bg)"
                        stroke="var(--text-secondary)"
                        strokeWidth={1}
                    />
                    {c === 0 && padIn > 1 && (
                        <rect
                            x={cx(c) + padIn}
                            y={cy(0) + padIn}
                            width={cardW - 2 * padIn}
                            height={cardH - 2 * padIn}
                            fill="none"
                            stroke="var(--accent)"
                            strokeDasharray="4 3"
                            strokeWidth={0.8}
                        />
                    )}
                </g>
            ))}
            <Dim
                x1={cx(0)}
                y1={top - 8}
                x2={cx(0) + snapX}
                y2={top - 8}
                lx={cx(0)}
                ly={top - 14}
                anchor="start"
                fs={fs}
                label={t('setup.raster.dimCol', { n: snapX })}
            />
            <Dim
                x1={left - 8}
                y1={cy(3)}
                x2={left - 8}
                y2={cy(3) + rowHeight}
                lx={left - 12}
                ly={cy(3) + rowHeight / 2 + fs / 3}
                anchor="end"
                fs={fs}
                label={t('setup.raster.dimRow', { n: rowHeight })}
            />
            <Dim
                x1={cx(3) - gap}
                y1={cy(3) + rowHeight + gap + 12}
                x2={cx(3)}
                y2={cy(3) + rowHeight + gap + 12}
                lx={cx(3) - gap / 2}
                ly={cy(3) + rowHeight + gap + 14 + fs}
                fs={fs}
                label={t('setup.raster.dimGap', { n: gap })}
            />
            {padIn > 1 && (
                <text
                    x={cx(0) + cardW / 2}
                    y={cy(0) + cardH / 2 + fs / 3}
                    textAnchor="middle"
                    style={{ ...LABEL, fontSize: fs * 0.9, fill: 'var(--accent)' }}
                >
                    {t('setup.raster.dimPad', { n: padding })}
                </text>
            )}
        </svg>
    );
}

/** One schematic screen with three cards, for the width and device drawings. */
function Screen({
    w,
    h,
    x,
    y,
    label,
    children,
}: {
    w: number;
    h: number;
    x: number;
    y: number;
    label: string;
    children: ReactNode;
}) {
    return (
        <g transform={`translate(${x} ${y})`}>
            <rect width={w} height={h} rx={6} fill="var(--app-bg)" stroke="var(--text-secondary)" strokeWidth={1.2} />
            <svg x={0} y={0} width={w} height={h} overflow="hidden">
                {children}
            </svg>
            <text x={w / 2} y={h + 15} textAnchor="middle" style={LABEL}>
                {label}
            </text>
        </g>
    );
}

function Card({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
    return (
        <rect
            x={x}
            y={y}
            width={Math.max(0, w)}
            height={Math.max(0, h)}
            rx={3}
            fill="color-mix(in srgb, var(--accent) 30%, var(--widget-bg))"
            stroke="var(--accent)"
            strokeWidth={0.8}
        />
    );
}

/** Three cards designed 150 px wide on a 200 px wide window, drawn on a narrow and a wide screen. */
export function WidthDiagram({ draft: d, t }: { draft: Draft; t: T }) {
    const design = 150;
    const cards = [
        { x: 6, y: 6, w: 66, h: 36 },
        { x: 78, y: 6, w: 66, h: 36 },
        { x: 6, y: 48, w: 138, h: 30 },
    ];
    const draw = (screenW: number, screenH: number) => {
        if (d.widthMode === 'fixed') {
            const off = d.center && screenW > design ? (screenW - design) / 2 : 0;
            return cards.map((c, i) => <Card key={i} x={c.x + off} y={c.y} w={c.w} h={c.h} />);
        }
        const fx = screenW / design;
        const fy = d.heightMode === 'scale' ? fx : d.heightMode === 'fill' ? Math.max(1, screenH / 84) : 1;
        return cards.map((c, i) => <Card key={i} x={c.x * fx} y={c.y * fy} w={c.w * fx} h={c.h * fy} />);
    };
    return (
        <svg data-aura-setup-width-diagram viewBox="0 0 330 140" style={{ width: '100%', maxWidth: 400 }}>
            <Screen x={4} y={4} w={110} h={100} label={t('setup.width.narrow')}>
                {draw(110, 100)}
                {d.widthMode === 'fixed' && (
                    <rect x={4} y={94} width={60} height={3} rx={1.5} fill="var(--text-secondary)" opacity={0.6} />
                )}
            </Screen>
            <Screen x={126} y={4} w={200} h={100} label={t('setup.width.wide')}>
                {draw(200, 100)}
            </Screen>
        </svg>
    );
}

/** PC, tablet and phone side by side, each with the column rule that applies at its width. */
export function DevicesDiagram({ draft: d, t }: { draft: Draft; t: T }) {
    const devices = [
        { w: 150, h: 92, width: Math.max(d.tabletBreakpoint, 1280, d.width) },
        { w: 92, h: 120, width: d.tabletBreakpoint > d.mobileBreakpoint ? Math.max(d.mobileBreakpoint, 820) : 820 },
        { w: 52, h: 100, width: 390 },
    ];
    let x = 4;
    return (
        <svg data-aura-setup-devices viewBox="0 0 330 150" style={{ width: '100%', maxWidth: 400 }}>
            {devices.map((dev, i) => {
                const g = gridModeAt(d, dev.width);
                const label =
                    g.mode === 'desktop'
                        ? t('setup.grid.diagDesigned')
                        : g.cols === 1
                          ? t('setup.grid.diagCol1')
                          : t('setup.grid.diagCols', { n: g.cols });
                const inner = dev.w - 8;
                let content: ReactNode;
                if (g.mode === 'desktop') {
                    // The design as built, scaled down when the screen is narrower.
                    const k = Math.min(1, inner / 120);
                    content = [
                        { x: 0, y: 0, w: 38, h: 26 },
                        { x: 42, y: 0, w: 38, h: 26 },
                        { x: 84, y: 0, w: 36, h: 54 },
                        { x: 0, y: 30, w: 80, h: 24 },
                    ].map((c, j) => <Card key={j} x={4 + c.x * k} y={4 + c.y * k} w={c.w * k} h={c.h * k} />);
                } else {
                    const n = Math.max(1, g.cols);
                    const cw = (inner - (n - 1) * 3) / n;
                    const heights = [18, 26, 14, 22, 18, 30];
                    const colY = Array<number>(n).fill(4);
                    content = heights.map((h, j) => {
                        const c = colY.indexOf(Math.min(...colY));
                        const el = <Card key={j} x={4 + c * (cw + 3)} y={colY[c]} w={cw} h={h} />;
                        colY[c] += h + 3;
                        return el;
                    });
                }
                const el = (
                    <Screen key={i} x={x} y={4} w={dev.w} h={dev.h} label={label}>
                        {content}
                    </Screen>
                );
                x += dev.w + 14;
                return el;
            })}
        </svg>
    );
}

/** Tiny screen pictogram for one menu placement (choice buttons in the menu step). */
export function MenuPictogram({ placement }: { placement: MenuPlacement }) {
    const accent = 'var(--accent)';
    const muted = 'color-mix(in srgb, var(--text-secondary) 35%, transparent)';
    const side = placement === 'left' || placement === 'right';
    const cx0 = placement === 'left' ? 18 : 4;
    const cw = side ? 13 : 17;
    return (
        <svg viewBox="0 0 64 42" width={64} height={42} aria-hidden>
            <rect x={0.5} y={0.5} width={63} height={41} rx={4} fill="var(--app-bg)" stroke="var(--app-border)" />
            <rect x={1} y={1} width={62} height={6} fill={muted} />
            {placement === 'left' && <rect x={1} y={7} width={14} height={34} fill={accent} opacity={0.75} />}
            {placement === 'right' && <rect x={49} y={7} width={14} height={34} fill={accent} opacity={0.75} />}
            {placement === 'top' && <rect x={1} y={7} width={62} height={5} fill={accent} opacity={0.75} />}
            {placement === 'bottom' && <rect x={1} y={36} width={62} height={5} fill={accent} opacity={0.75} />}
            {placement === 'button' && (
                <g fill={accent}>
                    <rect x={3} y={2} width={6} height={1.2} />
                    <rect x={3} y={3.9} width={6} height={1.2} />
                    <rect x={3} y={5.8} width={6} height={1.2} />
                </g>
            )}
            {[0, 1, 2].map((i) => (
                <rect
                    key={i}
                    x={cx0 + i * (cw + 2)}
                    y={placement === 'top' ? 15 : 11}
                    width={cw}
                    height={14}
                    rx={2}
                    fill={muted}
                />
            ))}
        </svg>
    );
}
