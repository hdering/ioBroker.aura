/**
 * Shared custom-grid layout renderer used by all widgets that support layout='custom'.
 * Default 3×3 grid, but parameterized via CustomGridDef for arbitrary cols/rows (used by Universal Widget).
 */
import { scalePx, useUiScale } from '../../contexts/UiScaleContext';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useConfirmAction, useConfirmGate } from '../../hooks/useConfirmAction';
import type { WidgetConfig, CustomCell, CustomGrid, CustomGridDef, CellPopupOptions } from '../../types';
import { resolveImageSource } from '../../utils/assetUrl';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { formatNum, type NumberFormat } from '../../utils/formatValue';
import { lastChangeTs } from '../../utils/subDpStamp';
import { SliderScale } from './SliderScale';
import { stepDecimals } from '../../utils/sliderScale';
import { applyValueTransform, autoScaleUnit, autoUnitDecimals } from '../../utils/valueTransform';
import { formatTimeDisplay, hasTimeDisplay } from '../../utils/timeDisplay';
import { useT, t as tr } from '../../i18n';
import { baseDpId } from '../../utils/dpRef';
import { cellStateActive } from '../../utils/cellState';
import { cellBarColor } from '../../utils/cellBarColor';
import { BarValueLabel, BAR_VALUE_EMPTY_COLOR, BAR_VALUE_FILLED_COLOR } from './BarValueLabel';
import { useCellConditionStyle, type CellCondResult } from '../../hooks/useCellConditionStyle';
import { condDisabledProps } from '../../utils/condDisabled';
import { parseEnumEntriesJson } from '../../utils/enumEntriesJson';
import { EnumCircleContent, EnumCurrent, EnumOptionLabel, entryRenderMode, type EnumEntry } from './enumEntry';
import { CircleMenu, type CircleMenuItem } from './CircleMenu';
import { EmbeddedWidget } from './EmbeddedWidget';
import { useDashboardStore } from '../../store/dashboardStore';
import { EMBED_MIRROR_TYPES, chartSourceOf, ownChartDp } from '../../utils/embedCell';

// The own chart of a 'widget' cell (#1098) brings recharts — loaded only when a cell draws one.
const CellChart = React.lazy(() => import('./CellChart'));
import { usePopupConfigStore } from '../../store/popupConfigStore';
import { HtmlSelect } from '../common/HtmlSelect';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { HelpCircle, Minus, Plus, Send } from 'lucide-react';
import type { DateOutputFormat } from '../../utils/dateValue';
import { useDateValueFields, type DateValueSettings } from '../common/DateValueFields';
import { ConfirmOverlay } from './ConfirmOverlay';
import { CheckboxControl } from './CheckboxControl';
import { useRowPopup } from '../../hooks/useRowPopup';
import type { RowPopupOptions } from '../../utils/rowClickAction';
import { elementFxStyle } from '../../utils/condEffects';

// ── Default grid (title top-left, large value + unit in middle row) ──────────

export const DEFAULT_CUSTOM_GRID: CustomGrid = [
    { type: 'title', fontSize: 12, align: 'left', valign: 'top' },
    { type: 'empty' },
    { type: 'empty' },
    { type: 'value', fontSize: 20, align: 'left', valign: 'middle' },
    { type: 'unit', fontSize: 14, align: 'left', valign: 'middle' },
    { type: 'empty' },
    { type: 'empty' },
    { type: 'empty' },
    { type: 'empty' },
];

/** Which cell owns each grid slot — a spanning cell owns every slot it covers (row-major). */
function slotOwners(cols: number, rows: number, cells: CustomCell[]): number[] {
    const owner = Array.from({ length: cols * rows }, (_, i) => i);
    const taken = new Array<boolean>(cols * rows).fill(false);
    cells.forEach((cell, i) => {
        if (taken[i]) return;
        const col = i % cols;
        const row = Math.floor(i / cols);
        const colSpan = Math.max(1, Math.min(cell.colSpan ?? 1, cols - col));
        const rowSpan = Math.max(1, Math.min(cell.rowSpan ?? 1, rows - row));
        for (let r = row; r < row + rowSpan; r++)
            for (let c = col; c < col + colSpan; c++) {
                const k = r * cols + c;
                if (!taken[k]) {
                    owner[k] = i;
                    taken[k] = true;
                }
            }
    });
    return owner;
}

/**
 * Non-empty cells that lie on a slot of an earlier spanning cell — e.g. lamps and
 * values placed on a floor-plan image that spans the whole grid. The span is lifted
 * above its neighbours (z-index 1), so these get painted above the span.
 */
export function overlayCells(cols: number, rows: number, cells: CustomCell[]): number[] {
    const owner = slotOwners(cols, rows, cells);
    return cells.flatMap((cell, i) => (i < owner.length && owner[i] !== i && cell.type !== 'empty' ? [i] : []));
}

const GRID_GAP = 2; // the grid's own gap
export const GRID_LINE_MAX = 10;

/** Line thickness in px, clamped to 1..GRID_LINE_MAX (default 1). */
export function gridLineWidth(raw: unknown): number {
    const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 1;
    return Math.max(1, Math.min(GRID_LINE_MAX, n));
}

/**
 * Separator lines between the cells (#793). One overlay item per slot draws the line on its
 * right and bottom edge, centred in the gap. A boundary inside a spanning cell is skipped,
 * and a line only bridges the gap crossing when it continues on the other side. A line
 * thicker than the gap widens that gap (colGap/rowGap) so it never covers cell content.
 */
function GridLines({
    cols,
    rows,
    cells,
    v,
    h,
    color,
    width,
    colGap,
    rowGap,
}: {
    cols: number;
    rows: number;
    cells: CustomCell[];
    v: boolean;
    h: boolean;
    color?: string;
    width: number;
    colGap: number;
    rowGap: number;
}) {
    const owner = slotOwners(cols, rows, cells);
    const at = (r: number, c: number) => owner[r * cols + c];
    const vEdge = (r: number, c: number) => c < cols - 1 && at(r, c) !== at(r, c + 1);
    const hEdge = (r: number, c: number) => r < rows - 1 && at(r, c) !== at(r + 1, c);
    const vOff = -(colGap + width) / 2;
    const hOff = -(rowGap + width) / 2;
    // Not --widget-border: borderless themes (Lovelace, Material 3, …) set it to transparent,
    // which hid lines the user explicitly switched on (#870) - same rule colour as the list (#846).
    const bg = color || 'color-mix(in srgb, var(--text-secondary) 35%, transparent)';
    const items: React.ReactNode[] = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const showV = v && vEdge(r, c);
            const showH = h && hEdge(r, c);
            if (!showV && !showH) continue;
            items.push(
                <div
                    key={`gl${r}-${c}`}
                    aria-hidden
                    className="aura-custom-grid-line"
                    style={{
                        gridRow: r + 1,
                        gridColumn: c + 1,
                        position: 'relative',
                        pointerEvents: 'none',
                        zIndex: 2,
                        minWidth: 0,
                        minHeight: 0,
                    }}
                >
                    {showV && (
                        <span
                            style={{
                                position: 'absolute',
                                top: 0,
                                bottom: r < rows - 1 && vEdge(r + 1, c) ? -rowGap : 0,
                                right: vOff,
                                width,
                                background: bg,
                            }}
                        />
                    )}
                    {showH && (
                        <span
                            style={{
                                position: 'absolute',
                                left: 0,
                                right: c < cols - 1 && hEdge(r, c + 1) ? -colGap : 0,
                                bottom: hOff,
                                height: width,
                                background: bg,
                            }}
                        />
                    )}
                </div>,
            );
        }
    }
    return <>{items}</>;
}

/** Default for the Universal Widget — empty 3×3. */
export const DEFAULT_UNIVERSAL_GRID: CustomGridDef = {
    cols: 3,
    rows: 3,
    cells: Array.from({ length: 9 }, () => ({ type: 'empty' as const })),
};

/**
 * Normalize an arbitrary stored value to a CustomGridDef.
 * Accepts legacy array (assumes 3×3) or the new object form.
 */
export function normalizeGrid(raw: unknown, fallback?: CustomGrid | CustomGridDef): CustomGridDef {
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'cells' in raw) {
        const def = raw as CustomGridDef;
        const cols = Math.max(1, Math.floor(def.cols || 3));
        const rows = Math.max(1, Math.floor(def.rows || 3));
        const need = cols * rows;
        const cells = (def.cells ?? []).slice(0, need);
        while (cells.length < need) cells.push({ type: 'empty' });
        const colSizes = Array.isArray(def.colSizes) && def.colSizes.length === cols ? def.colSizes : undefined;
        const rowSizes = Array.isArray(def.rowSizes) && def.rowSizes.length === rows ? def.rowSizes : undefined;
        const out: CustomGridDef = { cols, rows, cells, colSizes, rowSizes };
        if (typeof def.bg === 'string' && def.bg) out.bg = def.bg;
        if (typeof def.borderColor === 'string' && def.borderColor) out.borderColor = def.borderColor;
        if (def.vLines === true) out.vLines = true;
        if (def.hLines === true) out.hLines = true;
        if (typeof def.lineColor === 'string' && def.lineColor) out.lineColor = def.lineColor;
        if (typeof def.lineWidth === 'number' && def.lineWidth > 1) out.lineWidth = gridLineWidth(def.lineWidth);
        return out;
    }
    if (Array.isArray(raw)) {
        const cells = raw.slice(0, 9);
        while (cells.length < 9) cells.push({ type: 'empty' });
        return { cols: 3, rows: 3, cells };
    }
    if (fallback) {
        if (Array.isArray(fallback)) return { cols: 3, rows: 3, cells: [...fallback] };
        return fallback;
    }
    return { cols: 3, rows: 3, cells: [...DEFAULT_CUSTOM_GRID] };
}

// ── Style helpers ─────────────────────────────────────────────────────────────

/** An own px size of a cell, following the dashboard's font scale like the text-* classes do. */
const fsPx = (px: number) => `calc(${px}px * var(--font-scale, 1))`;

function cellTextStyle(cell: CustomCell, defaultColor: string, cond?: CellCondResult): React.CSSProperties {
    const wrap = cell.wrap === true;
    // A matched per-cell condition overrides the static color/bold/italic.
    const bold = cond?.bold ?? cell.bold;
    const italic = cond?.italic ?? cell.italic;
    const fontSize = cond?.fontSize ?? cell.fontSize;
    return {
        fontSize: fontSize ? fsPx(fontSize) : undefined,
        fontWeight: bold ? 'bold' : undefined,
        fontStyle: italic ? 'italic' : undefined,
        color: cond?.color || cell.color || defaultColor,
        // clip keeps the text's own baseline visible to a 'baseline' cell (#879).
        overflow: wrap || cell.allowOverflow ? 'visible' : effectiveValign(cell) === 'baseline' ? 'clip' : 'hidden',
        // A clipped flex item keeps min-width:auto (only scroll containers drop it), so
        // without the 0 a long text widens past its cell and the ellipsis never shows.
        minWidth: effectiveValign(cell) === 'baseline' ? 0 : undefined,
        textOverflow: wrap || cell.allowOverflow ? undefined : 'ellipsis',
        whiteSpace: wrap ? 'normal' : 'nowrap',
        wordBreak: wrap ? 'break-word' : undefined,
        overflowWrap: wrap ? 'anywhere' : undefined,
        // Align the wrapped lines *within* the text box too. Without this the box
        // grows to (near) full cell width when wrapping, so the container's
        // justify-content no longer visibly centers it and the lines fall back to
        // the default left alignment.
        // Vertical text runs top/bottom, so its lines follow the vertical alignment (#734).
        textAlign: isVerticalText(cell)
            ? verticalStart(cell)
            : cell.align === 'right'
              ? 'right'
              : cell.align === 'center'
                ? 'center'
                : 'left',
        // 1.3 (not 1.15) so descenders (g, j, p, q, y) aren't clipped by overflow:hidden.
        // An explicit lineHeight takes over completely, reserve included (#933).
        lineHeight: cell.lineHeight ?? 1.3,
        // Descenders point to the block end — the bottom, or the left side of turned text.
        ...(cell.lineHeight !== undefined
            ? {}
            : isVerticalText(cell)
              ? { paddingBlockEnd: '0.1em' }
              : { paddingBottom: '0.1em' }),
        position: cell.allowOverflow ? 'relative' : undefined,
        zIndex: cell.allowOverflow ? 1 : undefined,
    };
}

function cellWrapStyle(cell: CustomCell, index: number, cols: number, rows: number): React.CSSProperties {
    const col = (index % cols) + 1;
    const row = Math.floor(index / cols) + 1;
    const colSpan = Math.max(1, Math.min(cell.colSpan ?? 1, cols + 1 - col));
    const rowSpan = Math.max(1, Math.min(cell.rowSpan ?? 1, rows + 1 - row));
    const wrap = cell.wrap === true;
    const valign = effectiveValign(cell);
    const baseline = valign === 'baseline';
    // When wrap is on we must keep overflow visible (otherwise the wrapped
    // lines get clipped) and top-align so the cell grows downward predictably.
    return {
        display: 'flex',
        // clip, not hidden: a hidden box is a scroll container and the grid then
        // takes its bottom edge as baseline instead of the text's (#879).
        overflow: wrap || cell.allowOverflow ? 'visible' : baseline ? 'clip' : 'hidden',
        alignItems: baseline
            ? 'last baseline'
            : wrap
              ? valign === 'bottom'
                  ? 'flex-end'
                  : valign === 'middle'
                    ? 'center'
                    : 'flex-start'
              : valign === 'top'
                ? 'flex-start'
                : valign === 'bottom'
                  ? 'flex-end'
                  : 'center',
        // Baseline cells of one row share the bottom-most text line; the cell then
        // hugs its content instead of stretching over the row.
        ...(baseline ? { alignSelf: 'last baseline', maxHeight: '100%', minHeight: 0 } : null),
        justifyContent: cell.align === 'left' ? 'flex-start' : cell.align === 'right' ? 'flex-end' : 'center',
        padding: '2px',
        gridRow: rowSpan > 1 ? `${row} / span ${rowSpan}` : row,
        gridColumn: colSpan > 1 ? `${col} / span ${colSpan}` : col,
        position: colSpan > 1 || rowSpan > 1 ? 'relative' : undefined,
        zIndex: colSpan > 1 || rowSpan > 1 ? 1 : undefined,
        ...(cell.bg && !hugsContent(cell) ? { background: cell.bg, borderRadius: 6 } : null),
    };
}

/** Text-like cells whose background may hug the content as a label instead of filling the cell (#732). */
export const CONTENT_BG_TYPES = new Set<CustomCell['type']>([
    'title',
    'value',
    'unit',
    'text',
    'field',
    'dp',
    'state-text',
    'lastchange',
]);

function hugsContent(cell: CustomCell): boolean {
    return cell.bgMode === 'content' && CONTENT_BG_TYPES.has(cell.type);
}

/** Vertical alignment as rendered: 'baseline' only works on horizontal text cells, the rest sit at the bottom (#879). */
function effectiveValign(cell: CustomCell): NonNullable<CustomCell['valign']> {
    const valign = cell.valign ?? 'middle';
    if (valign !== 'baseline') return valign;
    return CONTENT_BG_TYPES.has(cell.type) && !isVerticalText(cell) ? 'baseline' : 'bottom';
}

/** Text cells set to run vertically (#734) — the same text-like types that may hug their background. */
function isVerticalText(cell: CustomCell): boolean {
    return !!cell.textDirection && cell.textDirection !== 'horizontal' && CONTENT_BG_TYPES.has(cell.type);
}

/**
 * Where vertical text sits along its own (vertical) line, from the cell's valign.
 * The line starts at the top, except for counter-clockwise text: that is the
 * clockwise layout turned by 180°, so its start ends up at the bottom.
 */
function verticalStart(cell: CustomCell): 'start' | 'end' | 'center' {
    const valign = effectiveValign(cell);
    if (valign === 'middle') return 'center';
    const top = cell.textDirection === 'vertical-ccw' ? 'end' : 'start';
    return valign === 'top' ? top : top === 'start' ? 'end' : 'start';
}

/**
 * Writing mode for the outermost content element of a vertical text cell.
 * writing-mode (not a plain rotate) so the box itself turns upright and the grid
 * cell keeps its size; counter-clockwise is clockwise turned by 180° because
 * `sideways-lr` is missing on older WebViews.
 */
function textDirBlockStyle(cell: CustomCell): React.CSSProperties | null {
    if (!isVerticalText(cell)) return null;
    const base: React.CSSProperties = { maxHeight: '100%', minHeight: 0 };
    switch (cell.textDirection) {
        case 'vertical-ccw':
            return { ...base, writingMode: 'vertical-rl', transform: 'rotate(180deg)' };
        case 'stacked':
            return { ...base, writingMode: 'vertical-lr', textOrientation: 'upright' };
        default:
            return { ...base, writingMode: 'vertical-rl' };
    }
}

/** Label background around the content of a hugging cell — a matched condition's bg wins. */
function contentBgStyle(cell: CustomCell, cond: CellCondResult): React.CSSProperties | null {
    if (!hugsContent(cell)) return null;
    const bg = cond.bg || cell.bg;
    // Logical padding: the wide side follows the text, also when it runs vertically (#734).
    return bg ? { background: bg, borderRadius: 6, paddingBlock: '0.1em', paddingInline: '0.45em' } : null;
}

function emptyCellStyle(index: number, cols: number): React.CSSProperties {
    return { gridRow: Math.floor(index / cols) + 1, gridColumn: (index % cols) + 1 };
}

/** Merge a matched per-cell condition's background into the cell wrapper style. */
function withCondBg(base: React.CSSProperties, cond: CellCondResult, cell?: CustomCell): React.CSSProperties {
    // Also the single place a cell's effect is applied: every cell type wraps
    // itself with this, so the effect needs no threading through each of them.
    const fx = elementFxStyle(cond);
    // A hugging cell paints the condition's bg on its label (contentBgStyle), not the cell.
    const bg = cell && hugsContent(cell) ? undefined : cond.bg;
    if (!bg && !fx.animation) return base;
    return { ...base, ...(bg ? { background: bg, borderRadius: 6 } : null), ...fx };
}

function alignItemsFromCell(cell: CustomCell): React.CSSProperties['alignItems'] {
    // In vertical text the column's cross axis runs top/bottom.
    if (isVerticalText(cell)) {
        const s = verticalStart(cell);
        return s === 'center' ? 'center' : s === 'start' ? 'flex-start' : 'flex-end';
    }
    return cell.align === 'center' ? 'center' : cell.align === 'right' ? 'flex-end' : 'flex-start';
}

function formatLastChange(lc: number, fmt: 'relative' | 'time' | 'datetime'): string {
    const d = new Date(lc);
    if (fmt === 'time') {
        return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    }
    if (fmt === 'datetime') {
        const date = d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
        const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        return `${date} ${time}`;
    }
    const diffMs = Date.now() - lc;
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return 'gerade eben';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `vor ${diffMin} Min`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `vor ${diffH} Std`;
    const diffD = Math.floor(diffH / 24);
    if (diffD === 1) return 'gestern';
    return `vor ${diffD} Tagen`;
}

const lcStyle: React.CSSProperties = {
    fontSize: fsPx(9),
    color: 'var(--text-secondary)',
    opacity: 0.65,
    lineHeight: 1,
    display: 'block',
};

function LastChangeLine({ lc, fmt }: { lc: number | undefined; fmt: string }) {
    const [, setTick] = useState(0);
    useEffect(() => {
        if (fmt !== 'relative' || !lc) return;
        const id = setInterval(() => setTick((t) => t + 1), 30_000);
        return () => clearInterval(id);
    }, [fmt, lc]);
    if (!lc) return null;
    return <span style={lcStyle}>{formatLastChange(lc, (fmt as 'relative' | 'time' | 'datetime') ?? 'relative')}</span>;
}

// ── Read-only cell sub-components ─────────────────────────────────────────────

/** Subscribes to an arbitrary ioBroker DP and renders its value. */
function DpCellView({
    cell,
    index,
    cols,
    rows,
    defaultDecimals,
    globalNumFmt,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    defaultDecimals: number;
    globalNumFmt?: NumberFormat;
}) {
    const t = useT();
    const { state, value } = useDatapoint(cell.dpId ?? '');
    const cond = useCellConditionStyle(cell, value);
    const decimals = cell.decimals ?? defaultDecimals;
    const numFmt = cell.numberFormat ?? globalNumFmt;
    const tValue = applyValueTransform(value, cell.valueFactor, cell.valueOffset);
    // Time datapoints (epoch s/ms, ISO string, HH:mm) are rendered as time/date when
    // configured; unreadable values show the placeholder instead of "Invalid Date".
    const timeStr = hasTimeDisplay(cell.valueTimeFormat)
        ? (formatTimeDisplay(tValue, cell.valueTimeFormat, t, cell.valueTimePattern) ?? '–')
        : null;
    // A dp cell has no unit field — its unit is the suffix (" Wh"), so that is what moves along
    // the prefix ladder. The spacing in front of it stays as typed.
    const suffix = cell.suffix ?? '';
    const auto = cell.valueAutoUnit && !timeStr ? autoScaleUnit(tValue, suffix.trim()) : null;
    const shown = auto ? auto.value : tValue;
    const dec = auto ? autoUnitDecimals(auto.scaledUp, decimals, cell.valueAutoUnitDecimals) : decimals;
    const formatted =
        timeStr ?? (shown === null ? '–' : typeof shown === 'number' ? formatNum(shown, dec, numFmt) : String(shown));
    const shownSuffix = auto?.unit
        ? `${suffix.slice(0, suffix.length - suffix.trimStart().length)}${auto.unit}`
        : suffix;
    const content = `${cell.prefix ?? ''}${formatted}${shownSuffix}`;
    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;
    const labelBg = contentBgStyle(cell, cond);
    const textSty = cellTextStyle(cell, 'var(--text-primary)', cond);
    const wrapSty = withCondBg(cellWrapStyle(cell, index, cols, rows), cond, cell);
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapSty}>
            {cond.hide ? null : cell.showLastChange ? (
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 1,
                        alignItems: alignItemsFromCell(cell),
                        ...labelBg,
                        ...textDirBlockStyle(cell),
                    }}
                >
                    <span style={textSty}>{content}</span>
                    <LastChangeLine
                        lc={lastChangeTs(state, cell.lastChangeSource)}
                        fmt={cell.lastChangeFormat ?? 'relative'}
                    />
                </div>
            ) : (
                <span style={{ ...textSty, ...labelBg, ...textDirBlockStyle(cell) }}>{content}</span>
            )}
        </div>
    );
}

/** Subscribes to a DP and renders only its last-change timestamp as the cell content. */
function LastChangeCellView({
    cell,
    index,
    cols,
    rows,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
}) {
    const { state, value } = useDatapoint(cell.dpId ?? '');
    const cond = useCellConditionStyle(cell, value);
    const lc = lastChangeTs(state, cell.lastChangeSource);
    const fmt = cell.lastChangeFormat ?? 'relative';
    const [, setTick] = useState(0);
    useEffect(() => {
        if (fmt !== 'relative' || !lc) return;
        const id = setInterval(() => setTick((t) => t + 1), 30_000);
        return () => clearInterval(id);
    }, [fmt, lc]);
    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;
    const textSty = { ...cellTextStyle(cell, 'var(--text-primary)', cond), ...contentBgStyle(cell, cond) };
    const wrapSty = withCondBg(cellWrapStyle(cell, index, cols, rows), cond, cell);
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapSty}>
            {!cond.hide && (
                <span style={{ ...textSty, ...textDirBlockStyle(cell) }}>{lc ? formatLastChange(lc, fmt) : '–'}</span>
            )}
        </div>
    );
}

/** Renders an image from a static URL/base64 or from a datapoint value (URL / path / base64). */
function ImageCellView({ cell, index, cols, rows }: { cell: CustomCell; index: number; cols: number; rows: number }) {
    const { value: dpValue } = useDatapoint(cell.dpId ?? '');
    const cond = useCellConditionStyle(cell, dpValue);
    // A configured datapoint takes precedence; its value carries the image (URL / path / base64).
    const src = (() => {
        if (cell.dpId && dpValue != null) return resolveImageSource(String(dpValue));
        return cell.imageUrl ? resolveImageSource(cell.imageUrl) : '';
    })();
    if (!src || cond.hide)
        return (
            <div
                className={`aura-custom-cell-${index}`}
                style={
                    cond.hide ? withCondBg(cellWrapStyle(cell, index, cols, rows), cond) : emptyCellStyle(index, cols)
                }
            />
        );

    // Explicit pixel dimensions override the cell-filling default; cellWrapStyle
    // already flex-centers (respecting align/valign) so the image positions correctly.
    const hasPx = cell.imageWidth != null || cell.imageHeight != null;
    const imgStyle: React.CSSProperties = hasPx
        ? {
              width: cell.imageWidth != null ? cell.imageWidth : 'auto',
              height: cell.imageHeight != null ? cell.imageHeight : 'auto',
              maxWidth: '100%',
              maxHeight: '100%',
              objectFit: cell.objectFit ?? 'contain',
              display: 'block',
          }
        : { width: '100%', height: '100%', objectFit: cell.objectFit ?? 'contain', display: 'block' };
    return (
        <div
            {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)}
            style={withCondBg({ ...cellWrapStyle(cell, index, cols, rows), padding: 0 }, cond)}
        >
            <img src={src} alt="" style={imgStyle} />
        </div>
    );
}

/** Renders a widget-supplied React node (interactive element or icon). */
function ComponentCellView({
    cell,
    index,
    cols,
    rows,
    extraComponents,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    extraComponents?: Record<string, React.ReactNode>;
}) {
    const node = extraComponents?.[cell.componentKey ?? ''];
    if (!node) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;
    // When fontSize is set, treat it as an explicit pixel size for the component
    // (useful for SVG components like the knob dial). Without it, the component
    // fills the cell as before.
    const size = cell.fontSize;
    return (
        <div
            className={`aura-custom-cell-${index}`}
            style={{
                ...cellWrapStyle(cell, index, cols, rows),
                padding: '2px',
                // A component may follow the cell's colour (the widget icons do) — set as a
                // variable so a component without that hook simply ignores it.
                ...(cell.color ? { '--aura-cell-color': cell.color } : null),
            }}
        >
            {size ? (
                <div
                    style={{
                        // Components that size themselves (e.g. +/− buttons) may follow it.
                        '--aura-cell-size': fsPx(size),
                        width: fsPx(size),
                        height: fsPx(size),
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    {node}
                </div>
            ) : (
                node
            )}
        </div>
    );
}

/** Renders static / widget-derived content (title, value, unit, free text, extra field). */
function StaticCellView({
    cell,
    index,
    cols,
    rows,
    title,
    value,
    rawValue,
    unit,
    extraFields,
    valueColor,
    mainDpId,
    globalNumFmt,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    title: string;
    value: string;
    rawValue?: number | null;
    unit?: string;
    extraFields?: Record<string, string>;
    /** Optional override for the default color of 'value' cells (used by widgets whose current value carries a per-entry color, e.g. EnumWidget). */
    valueColor?: string;
    /** Main DP id for 'value' cells wanting to show last-change timestamp. */
    mainDpId?: string;
    /** Global thousands-separator default; per-cell numberFormat overrides it. */
    globalNumFmt?: NumberFormat;
}) {
    const { state: mainState } = useDatapoint(mainDpId ?? '');
    const cond = useCellConditionStyle(cell, mainState?.val, mainDpId);
    const content = (() => {
        switch (cell.type) {
            case 'title':
                return title;
            case 'value': {
                const displayVal =
                    cell.decimals !== undefined && rawValue != null
                        ? formatNum(rawValue, cell.decimals, cell.numberFormat ?? globalNumFmt)
                        : value;
                return `${cell.prefix ?? ''}${displayVal}${cell.suffix ?? ''}`;
            }
            case 'unit':
                return unit ?? '';
            case 'text':
                return cell.text ?? '';
            case 'field':
                return extraFields?.[cell.fieldKey ?? ''] ?? '';
            default:
                return '';
        }
    })();

    if (cell.type === 'empty' || !content)
        return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;

    // A rule may replace the text outright — the same effect a list row's value has.
    const shown = cond.text ?? content;
    const fallbackColor = cell.type === 'value' && valueColor ? valueColor : 'var(--text-primary)';
    const baseSty = cellTextStyle(cell, fallbackColor, cond);
    // The title cell is the widget's title: it carries the class custom CSS aims at, and
    // its colour goes through the hook's variable so a plain `.aura-widget-title` rule wins.
    const isTitle = cell.type === 'title';
    const textCls = isTitle ? 'aura-widget-title' : undefined;
    const textSty: React.CSSProperties = isTitle
        ? { ...baseSty, color: undefined, '--aura-title-color': baseSty.color as string }
        : baseSty;
    const wrapSty = withCondBg(cellWrapStyle(cell, index, cols, rows), cond, cell);
    const labelBg = contentBgStyle(cell, cond);
    const lc = lastChangeTs(mainState, cell.lastChangeSource);
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrapSty} />;
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapSty}>
            {cell.showLastChange && lc ? (
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 1,
                        alignItems: alignItemsFromCell(cell),
                        ...labelBg,
                        ...textDirBlockStyle(cell),
                    }}
                >
                    <span className={textCls} style={textSty}>
                        {shown}
                    </span>
                    <LastChangeLine lc={lc} fmt={cell.lastChangeFormat ?? 'relative'} />
                </div>
            ) : (
                <span className={textCls} style={{ ...textSty, ...labelBg, ...textDirBlockStyle(cell) }}>
                    {shown}
                </span>
            )}
        </div>
    );
}

// ── Interactive cell sub-components (Universal Widget) ────────────────────────

/** Parse a user-supplied payload string (e.g. "true", "100", "an") into bool/number/string. */
function parseCellValue(raw: string | undefined, fallback: boolean | number | string): boolean | number | string {
    if (raw === undefined || raw === '') return fallback;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
    return raw;
}

/** Button-mode switch caption: the per-state label (trueText/falseText) wins, then the
 *  state-independent `text`, then the AN/AUS default. */
function switchButtonLabel(cell: CustomCell, on: boolean): string {
    return (on ? cell.trueText : cell.falseText) || cell.text || tr(on ? 'toggle.onCaps' : 'toggle.offCaps');
}

/** Boolean toggle bound to a DP. */
function SwitchCellView({
    cell,
    index,
    cols,
    rows,
    uniformCh = 0,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    uniformCh?: number;
}) {
    const uiScale = useUiScale();
    const own = useDatapoint(cell.dpId ?? '');
    const setValue = own.setValue;
    // Split command/status devices (MQTT plugs: writes land on cmnd.POWER, the real state
    // is reported on stat.POWER) drive the look from a second DP — clicks still write to
    // dpId. Without statusDpId both come from dpId as before (issue #567).
    const statusRef = cell.statusDpId?.trim() ?? '';
    const status = useDatapoint(statusRef);
    const state = statusRef ? status.state : own.state;
    const readValue = statusRef ? status.value : own.value;
    const cond = useCellConditionStyle(cell, readValue);
    const btnRef = useRef<HTMLButtonElement | null>(null);
    const trueWrite = parseCellValue(cell.trueValue, true);
    const falseWrite = parseCellValue(cell.falseValue, false);
    // An explicit AN-payload doubles as the state comparison, but only while reading the DP
    // we write to — a status DP reports its own vocabulary and needs stateMode 'condition'.
    const on =
        cell.stateMode !== 'condition' && !statusRef && cell.trueValue !== undefined && cell.trueValue !== ''
            ? String(readValue) === String(trueWrite)
            : cellStateActive(cell, readValue, statusRef || (cell.dpId ?? ''));
    const doToggle = () => {
        if (cell.momentary) {
            const delay = cell.momentaryDelay ?? 500;
            setValue(trueWrite);
            setTimeout(() => setValue(falseWrite), delay);
        } else {
            setValue(on ? falseWrite : trueWrite);
        }
    };
    const { run: handleClick, pending, confirm, cancel } = useConfirmAction(doToggle, !!cell.confirmAction);
    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;
    const wrap = withCondBg(
        {
            ...cellWrapStyle(cell, index, cols, rows),
            position: 'relative' as const,
            ...(cell.showLastChange ? { flexDirection: 'column' as const, gap: 2 } : {}),
        },
        cond,
    );
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrap} />;
    const lcLine = cell.showLastChange && (
        <LastChangeLine lc={lastChangeTs(state, cell.lastChangeSource)} fmt={cell.lastChangeFormat ?? 'relative'} />
    );
    if (cell.controlMode === 'button') {
        const pad = scalePx(cell.buttonSize ?? 8, uiScale);
        const label = switchButtonLabel(cell, on);
        // Per-state colours win over the state-independent base colour, which in turn
        // falls back to the theme accent / white.
        const btnBg = (on ? cell.buttonTrueColor : cell.buttonFalseColor) || cell.color || 'var(--accent)';
        // A matched condition overrides text colour and font like on text cells (#842).
        const btnFg =
            cond.color || (on ? cell.buttonTrueTextColor : cell.buttonFalseTextColor) || cell.buttonTextColor || '#fff';
        const btnFontSize = cond.fontSize ?? cell.fontSize;
        const widthStyle: React.CSSProperties =
            cell.buttonWidth === 'full'
                ? { width: '100%' }
                : cell.buttonWidth === 'uniform' && uniformCh > 0
                  ? { minWidth: `calc(${uniformCh}ch + ${pad * 4}px)` }
                  : {};
        return (
            <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrap}>
                <button
                    ref={btnRef}
                    onClick={handleClick}
                    className="nodrag rounded-lg font-medium hover:opacity-85 transition-opacity"
                    style={{
                        background: btnBg,
                        color: btnFg,
                        border: 'none',
                        cursor: 'pointer',
                        padding: `${pad}px ${pad * 2}px`,
                        fontSize: btnFontSize ? fsPx(btnFontSize) : undefined,
                        fontWeight: (cond.bold ?? cell.bold) ? 'bold' : undefined,
                        fontStyle: (cond.italic ?? cell.italic) ? 'italic' : undefined,
                        textAlign: 'center',
                        ...widthStyle,
                    }}
                    aria-label={label}
                >
                    {label}
                </button>
                {pending && (
                    <ConfirmOverlay
                        popup
                        anchorRef={btnRef}
                        text={cell.confirmText}
                        onConfirm={confirm}
                        onCancel={cancel}
                    />
                )}
                {lcLine}
            </div>
        );
    }
    // Image mode shares the icon mode's button; without an image it falls back to the icon.
    if (cell.controlMode === 'icon' || cell.controlMode === 'image') {
        const iconName = on ? cell.trueIcon || cell.iconName : cell.falseIcon || cell.iconName;
        const color =
            cond.color ||
            (on ? cell.trueColor || cell.color || 'var(--accent-green)' : cell.falseColor || 'var(--text-secondary)');
        const Icon = getWidgetIcon(cond.icon || iconName, HelpCircle);
        const size = scalePx(cell.fontSize ?? 28, uiScale);
        const image = cell.controlMode === 'image' ? (on ? cell.trueImage : cell.falseImage || cell.trueImage) : '';
        return (
            <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrap}>
                <button
                    ref={btnRef}
                    onClick={handleClick}
                    className="nodrag flex items-center justify-center transition-transform hover:scale-110"
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
                    aria-label={switchButtonLabel(cell, on)}
                >
                    {image ? (
                        <img
                            src={resolveImageSource(image)}
                            style={{ width: size, height: size, objectFit: 'contain' }}
                            alt=""
                        />
                    ) : (
                        <Icon size={size} style={{ color }} />
                    )}
                </button>
                {pending && (
                    <ConfirmOverlay
                        popup
                        anchorRef={btnRef}
                        text={cell.confirmText}
                        onConfirm={confirm}
                        onCancel={cancel}
                    />
                )}
                {lcLine}
            </div>
        );
    }
    // Checkbox (issue #683): as tall as the toggle below; fontSize scales it like the icon mode.
    if (cell.controlMode === 'checkbox') {
        return (
            <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrap}>
                <CheckboxControl
                    ref={btnRef}
                    onClick={handleClick}
                    checked={on}
                    size={cell.fontSize ?? 24}
                    color={cond.color || cell.trueColor || cell.color || 'var(--accent)'}
                    className="nodrag"
                    aria-label={switchButtonLabel(cell, on)}
                />
                {pending && (
                    <ConfirmOverlay
                        popup
                        anchorRef={btnRef}
                        text={cell.confirmText}
                        onConfirm={confirm}
                        onCancel={cancel}
                    />
                )}
                {lcLine}
            </div>
        );
    }
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrap}>
            <button
                ref={btnRef}
                onClick={handleClick}
                className="nodrag relative rounded-full transition-colors"
                style={{
                    width: scalePx(44, uiScale),
                    height: scalePx(24, uiScale),
                    background: on ? cell.color || 'var(--accent)' : 'var(--app-border)',
                    border: 'none',
                    cursor: 'pointer',
                }}
                aria-label={cell.text || 'toggle'}
            >
                <span
                    className="absolute bg-white rounded-full shadow transition-transform"
                    style={{
                        top: scalePx(2, uiScale),
                        width: scalePx(20, uiScale),
                        height: scalePx(20, uiScale),
                        left: on ? scalePx(22, uiScale) : scalePx(2, uiScale),
                    }}
                />
            </button>
            {pending && (
                <ConfirmOverlay
                    popup
                    anchorRef={btnRef}
                    text={cell.confirmText}
                    onConfirm={confirm}
                    onCancel={cancel}
                />
            )}
            {lcLine}
        </div>
    );
}

/** Range slider bound to a numeric DP. Supports bar-style rendering. */
function SliderCellView({
    cell,
    index,
    cols,
    rows,
    defaultDecimals,
    globalNumFmt,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    defaultDecimals: number;
    globalNumFmt?: NumberFormat;
}) {
    const own = useDatapoint(cell.dpId ?? '');
    const setValue = own.setValue;
    // Split command/status devices: the position comes from the read-back DP while
    // dragging still writes to dpId (issue #866, same as the switch cell's #567).
    const statusRef = cell.statusDpId?.trim() ?? '';
    const status = useDatapoint(statusRef);
    const { state, value } = statusRef ? status : own;
    const [pending, setPending] = useState<number | null>(null);
    const cond = useCellConditionStyle(cell, value);
    const min = cell.min ?? 0;
    const max = cell.max ?? 100;
    const step = cell.step ?? 1;
    const isVertical = cell.orientation === 'vertical';
    const barStyle = !!cell.barStyle;
    const barSize = cell.barSize ?? 100;
    // Same as the progress cell: the fill (and the native slider's accent) follows a
    // matched condition. Leaving the twin behind would only move the surprise.
    const color = cellBarColor(cell, cond);
    const num = typeof value === 'number' ? value : Number(value ?? min);
    const displayVal = pending ?? (Number.isFinite(num) ? num : min);
    const fillRatio = Math.max(0, Math.min(1, (displayVal - min) / (max - min)));
    const valuePos = cell.valuePosition ?? 'none';
    const decimals = cell.decimals ?? defaultDecimals;
    const numFmt = cell.numberFormat ?? globalNumFmt;
    const valueLabel = `${cell.prefix ?? ''}${Number.isFinite(num) ? formatNum(displayVal, decimals, numFmt) : '–'}${cell.suffix ?? ''}`;

    const writeStepped = (v: number) => {
        const stepped = Math.round(v / step) * step;
        setValue(Math.max(min, Math.min(max, stepped)));
    };

    const getBarValue = (e: React.PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = isVertical ? 1 - (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width;
        return min + Math.max(0, Math.min(1, ratio)) * (max - min);
    };

    const onBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        writeStepped(getBarValue(e));
    };

    const onBarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!(e.buttons & 1)) return;
        writeStepped(getBarValue(e));
    };

    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;

    const barEl = (
        <div
            className="nodrag relative rounded-2xl overflow-hidden select-none cursor-pointer"
            style={{
                width: isVertical ? `${barSize}%` : '100%',
                height: isVertical ? '100%' : `${barSize}%`,
                background: `color-mix(in srgb, ${color} 20%, var(--app-bg))`,
                // Without touch-action the browser takes a finger drag as page scroll and cancels the pointer.
                touchAction: isVertical ? 'pan-x' : 'pan-y',
            }}
            onPointerDown={onBarPointerDown}
            onPointerMove={onBarPointerMove}
            onPointerUp={() => setPending(null)}
            onPointerCancel={() => setPending(null)}
        >
            {isVertical ? (
                <div
                    className="absolute bottom-0 left-0 right-0 rounded-t-2xl"
                    style={{ height: `${fillRatio * 100}%`, background: color }}
                />
            ) : (
                <div
                    className="absolute top-0 left-0 bottom-0 rounded-r-2xl"
                    style={{ width: `${fillRatio * 100}%`, background: color }}
                />
            )}
            {isVertical ? (
                <div
                    className="absolute pointer-events-none rounded-full"
                    style={{
                        top: `${(1 - fillRatio) * 100}%`,
                        transform: 'translateY(6px)',
                        left: '20%',
                        right: '20%',
                        height: '3px',
                        background: 'rgba(255,255,255,0.85)',
                    }}
                />
            ) : (
                <div
                    className="absolute pointer-events-none rounded-full"
                    style={{
                        left: `${fillRatio * 100}%`,
                        transform: 'translateX(-9px)',
                        top: '20%',
                        bottom: '20%',
                        width: '3px',
                        background: 'rgba(255,255,255,0.85)',
                    }}
                />
            )}
        </div>
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const vertAttrs: any = isVertical ? { orient: 'vertical' } : {};
    const nativeEl = (
        <input
            {...vertAttrs}
            type="range"
            min={min}
            max={max}
            step={step}
            value={displayVal}
            onChange={(e) => setValue(Number(e.target.value))}
            className="nodrag w-full h-1.5 rounded-full appearance-none cursor-pointer"
            style={{
                accentColor: color,
                ...(isVertical
                    ? {
                          writingMode: 'vertical-lr' as React.CSSProperties['writingMode'],
                          direction: 'rtl',
                          height: '100%',
                          width: 'auto',
                      }
                    : {}),
            }}
        />
    );

    // Scale under (horizontal) or beside (vertical) the track. It shares the
    // track's inset — half a thumb for the native control (index.css), none for
    // the bar, which runs edge to edge. The numbers follow the step, not the
    // cell's `decimals`: a scale reads better tight than padded with zeroes.
    const scaleEl = cell.showScale ? (
        <SliderScale
            min={min}
            max={max}
            step={step}
            labelEvery={cell.scaleLabelEvery || undefined}
            ticks={cell.scaleTicks !== false}
            vertical={isVertical}
            inset={barStyle ? 0 : 8}
            format={(v) => formatNum(v, stepDecimals(step), numFmt)}
        />
    ) : null;
    const bareControl = barStyle ? barEl : nativeEl;
    const controlEl = scaleEl ? (
        isVertical ? (
            <div style={{ height: '100%', display: 'flex', alignItems: 'stretch', gap: 2 }}>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {bareControl}
                </div>
                {scaleEl}
            </div>
        ) : (
            <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
                <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center' }}>{bareControl}</div>
                {scaleEl}
            </div>
        )
    ) : (
        bareControl
    );
    const wrapBase = barStyle
        ? { ...cellWrapStyle(cell, index, cols, rows), padding: '4px' }
        : { ...cellWrapStyle(cell, index, cols, rows), padding: '4px 8px' };
    const wrapStyle = withCondBg(
        cell.showLastChange ? { ...wrapBase, flexDirection: 'column' as const, gap: 2 } : wrapBase,
        cond,
    );
    const lcLine = cell.showLastChange && (
        <LastChangeLine lc={lastChangeTs(state, cell.lastChangeSource)} fmt={cell.lastChangeFormat ?? 'relative'} />
    );

    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrapStyle} />;

    if (valuePos === 'none') {
        return (
            <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapStyle}>
                <div
                    style={{
                        flex: cell.showLastChange ? 1 : undefined,
                        width: '100%',
                        height: cell.showLastChange ? undefined : '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    {controlEl}
                </div>
                {lcLine}
            </div>
        );
    }

    const flexDir =
        valuePos === 'left'
            ? 'row'
            : valuePos === 'right'
              ? 'row-reverse'
              : valuePos === 'top'
                ? 'column'
                : 'column-reverse';
    const valueEl = (
        <span
            style={{
                ...cellTextStyle(cell, 'var(--text-primary)', cond),
                flexShrink: 0,
                textAlign: 'center',
                minWidth: valuePos === 'left' || valuePos === 'right' ? '2.5em' : undefined,
            }}
        >
            {valueLabel}
        </span>
    );

    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapStyle}>
            <div
                style={{
                    flex: cell.showLastChange ? 1 : undefined,
                    width: '100%',
                    height: cell.showLastChange ? undefined : '100%',
                    display: 'flex',
                    flexDirection: flexDir,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                }}
            >
                {valueEl}
                <div
                    style={{
                        flex: 1,
                        minWidth: 0,
                        minHeight: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '100%',
                        height: '100%',
                    }}
                >
                    {controlEl}
                </div>
            </div>
            {lcLine}
        </div>
    );
}

/** Button that writes a fixed payload to a DP on click. */
function ButtonCellView({ cell, index, cols, rows }: { cell: CustomCell; index: number; cols: number; rows: number }) {
    const { state, value, setValue } = useDatapoint(cell.dpId ?? '');
    const cond = useCellConditionStyle(cell, value);
    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;
    const onClick = () => setValue(parseCellValue(cell.sendValue, ''));
    const wrap = withCondBg(
        cell.showLastChange
            ? { ...cellWrapStyle(cell, index, cols, rows), flexDirection: 'column' as const, gap: 2 }
            : cellWrapStyle(cell, index, cols, rows),
        cond,
    );
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrap} />;
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrap}>
            <button
                onClick={onClick}
                className="nodrag px-3 py-1.5 rounded-lg text-xs font-medium hover:opacity-85 transition-opacity"
                style={{
                    background: cond.color || cell.color || 'var(--accent)',
                    color: '#fff',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: (cond.fontSize ?? cell.fontSize) ? fsPx((cond.fontSize ?? cell.fontSize)!) : undefined,
                    fontWeight: (cond.bold ?? cell.bold) ? 'bold' : undefined,
                    fontStyle: (cond.italic ?? cell.italic) ? 'italic' : undefined,
                }}
            >
                {cond.text ?? cell.text ?? '⏵'}
            </button>
            {cell.showLastChange && (
                <LastChangeLine
                    lc={lastChangeTs(state, cell.lastChangeSource)}
                    fmt={cell.lastChangeFormat ?? 'relative'}
                />
            )}
        </div>
    );
}

/** Static Lucide / Iconify icon. */
function IconCellView({
    cell,
    index,
    cols,
    rows,
    mainDpId,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    /** The widget's own datapoint — a static icon has none, so `{dp}` means this. */
    mainDpId?: string;
}) {
    const uiScale = useUiScale();
    const { state: mainState } = useDatapoint(mainDpId ?? '');
    const cond = useCellConditionStyle(cell, mainState?.val, mainDpId);
    const Icon = getWidgetIcon(cond.icon || cell.iconName, HelpCircle);
    const size = scalePx(cell.fontSize ?? 28, uiScale);
    const wrapSty = withCondBg(cellWrapStyle(cell, index, cols, rows), cond);
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrapSty} />;
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapSty}>
            <Icon size={size} style={{ color: cond.iconColor || cond.color || cell.color || 'var(--text-primary)' }} />
        </div>
    );
}

/** Icon whose symbol+color depend on the DP value (binary). */
function StateIconCellView({
    cell,
    index,
    cols,
    rows,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
}) {
    const uiScale = useUiScale();
    const { state, value } = useDatapoint(cell.dpId ?? '');
    const cond = useCellConditionStyle(cell, value);
    // 'boolean' mode (default): truthy coercion. 'condition' mode: shared operator engine
    // so numeric datapoints (e.g. a dimmer 0=off / >0=on) drive the icon. See issue #467.
    const truthy = cellStateActive(cell, value, cell.dpId ?? '');
    const iconName = truthy ? cell.trueIcon || cell.iconName : cell.falseIcon || cell.iconName;
    const baseColor = truthy
        ? cell.trueColor || cell.color || 'var(--accent)'
        : cell.falseColor || cell.color || 'var(--text-secondary)';
    // A matched per-cell condition can override the icon symbol and/or its color.
    const color = cond.color || baseColor;
    const Icon = getWidgetIcon(cond.icon || iconName, HelpCircle);
    const size = scalePx(cell.fontSize ?? 28, uiScale);
    const wrapSty = withCondBg(cellWrapStyle(cell, index, cols, rows), cond);
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrapSty} />;
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapSty}>
            {cell.showLastChange ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
                    <Icon size={size} style={{ color }} />
                    <LastChangeLine
                        lc={lastChangeTs(state, cell.lastChangeSource)}
                        fmt={cell.lastChangeFormat ?? 'relative'}
                    />
                </div>
            ) : (
                <Icon size={size} style={{ color }} />
            )}
        </div>
    );
}

/** +/− stepper that increments / decrements a numeric DP by `step`, clamped to [min, max]. */
function StepperCellView({
    cell,
    index,
    cols,
    rows,
    defaultDecimals,
    globalNumFmt,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    defaultDecimals: number;
    globalNumFmt?: NumberFormat;
}) {
    const uiScale = useUiScale();
    const { state, value, setValue } = useDatapoint(cell.dpId ?? '');
    const cond = useCellConditionStyle(cell, value);
    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;
    const min = cell.min ?? -Infinity;
    const max = cell.max ?? Infinity;
    const step = cell.step ?? 1;
    const num = typeof value === 'number' ? value : Number(value ?? 0);
    const cur = Number.isFinite(num) ? num : 0;
    const decimals = cell.decimals ?? defaultDecimals;
    const numFmt = cell.numberFormat ?? globalNumFmt;
    const display = Number.isFinite(num) ? formatNum(num, decimals, numFmt) : '–';
    const color = cell.color || 'var(--accent)';
    const btnSize = scalePx(cell.fontSize ?? 14, uiScale);
    const stepBtn = scalePx(22, uiScale);
    const wrapSty = withCondBg(cellWrapStyle(cell, index, cols, rows), cond);
    const change = (delta: number) => {
        const next = Math.max(min, Math.min(max, cur + delta));
        setValue(next);
    };
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrapSty} />;
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapSty}>
            <div className="nodrag flex flex-col items-center gap-0.5 w-full">
                <div className="flex items-center gap-1 w-full">
                    <button
                        onClick={() => change(-step)}
                        className="rounded-lg flex items-center justify-center hover:opacity-85"
                        style={{
                            background: color,
                            color: '#fff',
                            border: 'none',
                            minWidth: stepBtn,
                            height: stepBtn,
                            fontSize: btnSize,
                            cursor: 'pointer',
                        }}
                    >
                        −
                    </button>
                    <span
                        className="flex-1 text-center tabular-nums"
                        style={{ ...cellTextStyle(cell, 'var(--text-primary)', cond), whiteSpace: 'nowrap' }}
                    >
                        {`${cell.prefix ?? ''}${display}${cell.suffix ?? ''}`}
                    </span>
                    <button
                        onClick={() => change(step)}
                        className="rounded-lg flex items-center justify-center hover:opacity-85"
                        style={{
                            background: color,
                            color: '#fff',
                            border: 'none',
                            minWidth: stepBtn,
                            height: stepBtn,
                            fontSize: btnSize,
                            cursor: 'pointer',
                        }}
                    >
                        +
                    </button>
                </div>
                {cell.showLastChange && (
                    <LastChangeLine
                        lc={lastChangeTs(state, cell.lastChangeSource)}
                        fmt={cell.lastChangeFormat ?? 'relative'}
                    />
                )}
            </div>
        </div>
    );
}

/** Free text / number input bound to a DP. Writes live or on Enter / Send / blur. */
function InputCellView({ cell, index, cols, rows }: { cell: CustomCell; index: number; cols: number; rows: number }) {
    const t = useT();
    const uiScale = useUiScale();
    const { state, value, setValue } = useDatapoint(cell.dpId ?? '');
    const cond = useCellConditionStyle(cell, value);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const isNumber = cell.inputMode === 'number';
    const multiline = !!cell.multiline;
    // A textarea is always plain text — number parsing only applies to single-line inputs.
    const numericInput = isNumber && !multiline;
    const submitMode = (cell.submitMode as 'submit' | 'live' | undefined) ?? 'submit';
    const showSubmit = cell.showSubmit !== false;
    // Command-field mode: pure entry box that never mirrors the DP and empties itself
    // after each send. The DP is left untouched — clearing it would be a second state
    // change that consumers (scripts, notifications) would act on.
    const clearAfterSubmit = !!cell.clearAfterSubmit && submitMode === 'submit';
    // Unit right of the field (issue #622). Empty = nothing rendered, so cells built
    // before the option look exactly as they did.
    const cellUnit = (cell.inputUnit ?? '').trim();
    const externalStr = value == null ? '' : String(value);
    const [draft, setDraft] = useState(clearAfterSubmit ? '' : externalStr);
    const [dirty, setDirty] = useState(false);
    const lastSeen = useRef(externalStr);

    // Sync local draft when the DP changes externally (unless the user is editing
    // or a confirmation is pending — in which case dirty stays true).
    useEffect(() => {
        if (clearAfterSubmit) return; // command field: never show the DP value
        if (externalStr !== lastSeen.current) {
            lastSeen.current = externalStr;
            if (!dirty) setDraft(externalStr);
        }
    }, [externalStr, dirty, clearAfterSubmit]);

    const writeValue = (v: string) => {
        lastSeen.current = v;
        if (numericInput) {
            if (v === '') return;
            const n = Number(v);
            if (!Number.isFinite(n)) return;
            const min = cell.min ?? -Infinity;
            const max = cell.max ?? Infinity;
            setValue(Math.max(min, Math.min(max, n)));
        } else {
            setValue(v);
        }
    };

    const doCommit = () => {
        writeValue(draft);
        if (clearAfterSubmit) setDraft('');
        setDirty(false);
    };
    // Optional security confirmation before writing (only meaningful in submit mode).
    const {
        run: runCommit,
        pending,
        confirm,
        cancel,
    } = useConfirmAction(doCommit, !!cell.confirmAction && submitMode === 'submit');

    const commit = () => {
        if (clearAfterSubmit) {
            // Resending the same text must write again, so the "unchanged value"
            // shortcut below is skipped for command fields.
            if (draft === '') {
                setDirty(false);
                return;
            }
            runCommit();
            return;
        }
        if (draft === lastSeen.current) {
            setDirty(false);
            return;
        }
        runCommit();
    };

    const onChange = (v: string) => {
        setDraft(v);
        if (submitMode === 'live') {
            writeValue(v);
            setDirty(false);
        } else {
            setDirty(clearAfterSubmit ? v !== '' : v !== lastSeen.current);
        }
    };

    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;

    const inputSty: React.CSSProperties = {
        background: 'var(--app-bg)',
        color: cond.color || cell.color || 'var(--text-primary)',
        border: '1px solid var(--app-border)',
        borderRadius: 8,
        padding: '4px 6px',
        fontSize: (cond.fontSize ?? cell.fontSize) ? fsPx((cond.fontSize ?? cell.fontSize)!) : fsPx(12),
        fontWeight: (cond.bold ?? cell.bold) ? 'bold' : undefined,
        fontStyle: (cond.italic ?? cell.italic) ? 'italic' : undefined,
        width: '100%',
        minWidth: 0,
        textAlign: cell.align === 'center' ? 'center' : cell.align === 'right' ? 'right' : 'left',
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (submitMode === 'live') return;
        // Enter submits in single-line mode; Ctrl/Cmd+Enter submits in multiline mode.
        if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            commit();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(clearAfterSubmit ? '' : lastSeen.current);
            setDirty(false);
            (e.currentTarget as HTMLElement).blur();
        }
    };

    // Blur commits the draft — except for a command field, where an accidental tap next
    // to the field would fire off the message. There the send is always explicit.
    const onBlurCommit = submitMode === 'submit' && !clearAfterSubmit ? commit : undefined;

    // Same type scale as the field itself, one notch quieter in colour. `self-center`
    // keeps it on the first line of a textarea instead of stretching down the box.
    const unitEl = cellUnit ? (
        <span
            className="aura-input-unit shrink-0 self-center"
            style={{
                color: 'var(--text-secondary)',
                fontSize: inputSty.fontSize,
            }}
        >
            {cellUnit}
        </span>
    ) : null;

    const submitBtn =
        submitMode === 'submit' && showSubmit ? (
            <button
                type="button"
                onClick={commit}
                disabled={!dirty}
                title={t('customGrid.send')}
                className="nodrag shrink-0 flex items-center justify-center rounded-lg transition-opacity disabled:opacity-40 hover:opacity-80"
                style={{
                    background: dirty ? 'var(--accent)' : 'var(--app-bg)',
                    color: dirty ? '#fff' : 'var(--text-secondary)',
                    border: `1px solid ${dirty ? 'var(--accent)' : 'var(--app-border)'}`,
                    padding: '4px 6px',
                }}
            >
                <Send size={scalePx(12, uiScale)} />
            </button>
        ) : null;

    const wrapSty = withCondBg({ ...cellWrapStyle(cell, index, cols, rows), padding: '2px 4px' }, cond);
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrapSty} />;
    const columnWrap = cell.showLastChange || multiline;
    return (
        <div
            ref={containerRef}
            {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)}
            style={columnWrap ? { ...wrapSty, flexDirection: 'column' as const, gap: 2 } : wrapSty}
        >
            {multiline ? (
                <>
                    <textarea
                        value={draft}
                        onChange={(e) => onChange(e.target.value)}
                        onBlur={onBlurCommit}
                        onKeyDown={onKeyDown}
                        placeholder={cell.text || ''}
                        className="nodrag focus:outline-none resize-none flex-1 w-full min-h-0"
                        style={{ ...inputSty, minHeight: 0 }}
                    />
                    {(unitEl || submitBtn) && (
                        <div className="flex items-center justify-end gap-1 w-full shrink-0">
                            {unitEl}
                            {submitBtn}
                        </div>
                    )}
                </>
            ) : (
                <div className="flex items-center gap-1 w-full min-w-0">
                    <input
                        type={numericInput ? 'number' : 'text'}
                        value={draft}
                        onChange={(e) => onChange(e.target.value)}
                        onBlur={onBlurCommit}
                        onKeyDown={onKeyDown}
                        min={numericInput ? cell.min : undefined}
                        max={numericInput ? cell.max : undefined}
                        step={numericInput ? cell.step : undefined}
                        placeholder={cell.text || ''}
                        className="nodrag focus:outline-none flex-1 min-w-0"
                        style={inputSty}
                    />
                    {unitEl}
                    {submitBtn}
                </div>
            )}
            {pending && (
                <ConfirmOverlay
                    popup
                    anchorRef={containerRef}
                    text={cell.confirmText}
                    onConfirm={confirm}
                    onCancel={cancel}
                />
            )}
            {cell.showLastChange && (
                <LastChangeLine
                    lc={lastChangeTs(state, cell.lastChangeSource)}
                    fmt={cell.lastChangeFormat ?? 'relative'}
                />
            )}
        </div>
    );
}

/** Read-only progress bar visualising a numeric DP in [min, max]. */
function ProgressCellView({
    cell,
    index,
    cols,
    rows,
    defaultDecimals,
    globalNumFmt,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    defaultDecimals: number;
    globalNumFmt?: NumberFormat;
}) {
    const { state, value } = useDatapoint(cell.dpId ?? '');
    const cond = useCellConditionStyle(cell, value);
    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;
    const min = cell.min ?? 0;
    const max = cell.max ?? 100;
    const isVertical = cell.orientation === 'vertical';
    const barSize = cell.barSize ?? 100;
    // A matched condition paints the bar, not only the number on top of it — see
    // cellBarColor for why that was not obvious from the outside.
    const color = cellBarColor(cell, cond);
    // Display-only transform: value mapped into display space; min/max are in display units.
    const rawNum = typeof value === 'number' ? value : Number(value ?? min);
    const num = applyValueTransform(rawNum, cell.valueFactor, cell.valueOffset);
    const cur = Number.isFinite(num) ? num : min;
    const ratio = Math.max(0, Math.min(1, (cur - min) / (max - min)));
    const decimals = cell.decimals ?? defaultDecimals;
    const numFmt = cell.numberFormat ?? globalNumFmt;
    const label = `${cell.prefix ?? ''}${Number.isFinite(num) ? formatNum(num, decimals, numFmt) : '–'}${cell.suffix ?? ''}`;
    const wrapSty = withCondBg(
        cell.showLastChange
            ? { ...cellWrapStyle(cell, index, cols, rows), padding: '4px', flexDirection: 'column' as const, gap: 2 }
            : { ...cellWrapStyle(cell, index, cols, rows), padding: '4px' },
        cond,
    );
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrapSty} />;
    // Split text colours as soon as one of the two is set (#720). Untouched cells keep
    // the old single-colour label with its difference blend, so a saved dashboard does
    // not change its look on update.
    const splitText = !!(cell.valueFilledColor || cell.valueEmptyColor);
    const inside = cell.valuePlacement !== 'outside';
    const trackBg = cell.trackColor || `color-mix(in srgb, ${color} 20%, var(--app-bg))`;
    const bar = (
        <div
            className="relative rounded-2xl overflow-hidden"
            data-aura-progress-bar=""
            style={{
                width: isVertical ? `${barSize}%` : '100%',
                height: isVertical ? '100%' : `${barSize}%`,
                background: trackBg,
            }}
        >
            {isVertical ? (
                <div
                    className="absolute bottom-0 left-0 right-0 rounded-t-2xl"
                    style={{ height: `${ratio * 100}%`, background: color, transition: 'height 200ms ease' }}
                />
            ) : (
                <div
                    className="absolute top-0 left-0 bottom-0 rounded-r-2xl"
                    style={{ width: `${ratio * 100}%`, background: color, transition: 'width 200ms ease' }}
                />
            )}
            {cell.showValue &&
                inside &&
                (splitText ? (
                    <BarValueLabel
                        ratio={ratio}
                        vertical={isVertical}
                        filledColor={cell.valueFilledColor || BAR_VALUE_FILLED_COLOR}
                        emptyColor={cell.valueEmptyColor || BAR_VALUE_EMPTY_COLOR}
                        textStyle={cellTextStyle(cell, '#fff', cond)}
                    >
                        <span>{label}</span>
                    </BarValueLabel>
                ) : (
                    <div
                        className="absolute inset-0 flex items-center justify-center pointer-events-none"
                        style={{ ...cellTextStyle(cell, '#fff', cond), mixBlendMode: 'difference' }}
                    >
                        <span>{label}</span>
                    </div>
                ))}
        </div>
    );
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapSty}>
            <div
                style={{
                    flex: cell.showLastChange ? 1 : undefined,
                    width: '100%',
                    height: cell.showLastChange ? undefined : '100%',
                    minHeight: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                }}
            >
                {cell.showValue && !inside ? (
                    <>
                        {/* Value beside the bar (#719): the bar keeps its share of what is
                            left once the number has taken its room. */}
                        <div
                            style={{
                                flex: 1,
                                // A long label in a narrow cell gives way (ellipsis) before
                                // the bar vanishes altogether.
                                minWidth: 12,
                                height: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            {bar}
                        </div>
                        <span
                            data-aura-bar-value="outside"
                            style={{
                                ...cellTextStyle(cell, 'var(--text-primary)', cond),
                                minWidth: 0,
                                flexShrink: 1,
                            }}
                        >
                            {label}
                        </span>
                    </>
                ) : (
                    bar
                )}
            </div>
            {cell.showLastChange && (
                <LastChangeLine
                    lc={lastChangeTs(state, cell.lastChangeSource)}
                    fmt={cell.lastChangeFormat ?? 'relative'}
                />
            )}
        </div>
    );
}

/** Text label whose content + color depend on a binary DP value. */
function StateTextCellView({
    cell,
    index,
    cols,
    rows,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
}) {
    const { state, value } = useDatapoint(cell.dpId ?? '');
    const cond = useCellConditionStyle(cell, value);
    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;
    // stateMode 'condition' lets string/numeric states (MQTT 'ON'/'OFF') pick the label
    // instead of only the boolean shapes (issue #567).
    const truthy = cellStateActive(cell, value, cell.dpId ?? '');
    const label = truthy ? (cell.trueText ?? '') : (cell.falseText ?? '');
    // Fallbacks must match the editor's default color swatches (#22c55e / #64748b),
    // so the preselected colors apply immediately without the user touching the picker.
    const color = truthy ? cell.trueColor || cell.color || '#22c55e' : cell.falseColor || cell.color || '#64748b';
    // A matched per-cell condition takes precedence over the true/false color.
    const textSty = { ...cellTextStyle(cell, color, cond), color: cond.color || color };
    const wrapSty = withCondBg(cellWrapStyle(cell, index, cols, rows), cond, cell);
    const labelBg = contentBgStyle(cell, cond);
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrapSty} />;
    return (
        <div {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)} style={wrapSty}>
            {cell.showLastChange ? (
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 1,
                        alignItems: alignItemsFromCell(cell),
                        ...labelBg,
                        ...textDirBlockStyle(cell),
                    }}
                >
                    <span style={textSty}>{label}</span>
                    <LastChangeLine
                        lc={lastChangeTs(state, cell.lastChangeSource)}
                        fmt={cell.lastChangeFormat ?? 'relative'}
                    />
                </div>
            ) : (
                <span style={{ ...textSty, ...labelBg, ...textDirBlockStyle(cell) }}>{label}</span>
            )}
        </div>
    );
}

/**
 * Dropdown bound to a DP — the standalone Auswahlfeld widget as a single cell.
 *
 * Entries come either from the cell's own list or, in JSON mode, live from a
 * datapoint holding the list (issue #615, same option set as the widget). The
 * dropdown is the shared HtmlSelect, so an entry's icon, image or HTML shows up
 * in the open list too — a native <option> can only print text.
 */
function SelectCellView({
    cell,
    index,
    cols,
    rows,
    defaultDecimals,
    globalNumFmt,
    hostConfirm,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    defaultDecimals: number;
    globalNumFmt?: NumberFormat;
    /** The host widget's own confirmation (prompt text) when this cell writes its main DP (#1054). */
    hostConfirm?: string;
}) {
    const uiScale = useUiScale();
    const { state, value, setValue } = useDatapoint(cell.dpId ?? '');
    // Security confirmation (#1054): the cell's own toggle, or the host widget's
    // when the cell writes the widget's datapoint (Auswahlfeld in layout custom).
    const confirmOn = !!cell.confirmAction || hostConfirm !== undefined;
    const confirmText = cell.confirmText || hostConfirm || undefined;
    const gate = useConfirmGate(confirmOn);
    const anchorRef = useRef<HTMLDivElement | null>(null);
    // Circle display: a second datapoint may take the large line (#864) — only
    // subscribed in that mode, an empty id is a no-op.
    const bigRef =
        cell.selectDisplay === 'circle' && cell.circlePrimary === 'dp' ? (cell.circleValueDp?.trim() ?? '') : '';
    const { value: bigRaw } = useDatapoint(bigRef);
    const cond = useCellConditionStyle(cell, value);
    // The JSON datapoint is only subscribed in that mode — an empty id is a no-op.
    const fromJson = cell.entriesSource === 'json';
    const { value: entriesRaw } = useDatapoint(fromJson ? (cell.entriesDp ?? '') : '');
    const valueKey = cell.entriesValueKey;
    const labelKey = cell.entriesLabelKey;
    const colorKey = cell.entriesColorKey;
    const iconKey = cell.entriesIconKey;
    const imageKey = cell.entriesImageKey;
    const jsonEntries = useMemo(
        () =>
            fromJson
                ? parseEnumEntriesJson(entriesRaw, {
                      value: valueKey,
                      label: labelKey,
                      color: colorKey,
                      icon: iconKey,
                      image: imageKey,
                  })
                : [],
        [fromJson, entriesRaw, valueKey, labelKey, colorKey, iconKey, imageKey],
    );
    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;
    const entries: EnumEntry[] = fromJson ? jsonEntries : ((cell.entries as EnumEntry[] | undefined) ?? []);
    const currentStr = value === null || value === undefined ? '' : String(value);
    const current = entries.find((e) => e.value === currentStr);
    const writePick = (raw: string) => {
        if (raw === 'true') return setValue(true);
        if (raw === 'false') return setValue(false);
        const n = Number(raw);
        if (raw !== '' && Number.isFinite(n)) return setValue(n);
        setValue(raw);
    };
    const onPick = (raw: string) => {
        const entry = entries.find((e) => e.value === raw);
        gate.guard(() => writePick(raw), entry?.label || raw);
    };
    const confirmOverlay = gate.pending && (
        <ConfirmOverlay
            popup
            anchorRef={anchorRef}
            text={confirmText}
            detail={gate.detail}
            onConfirm={gate.confirm}
            onCancel={gate.cancel}
        />
    );
    const hideSelect = cell.hideSelect === true;
    // The closed dropdown already prints the current entry, so the extra label is
    // off by default — but without a dropdown it is all the cell would show.
    const showLabel = cell.showSelectedLabel ?? hideSelect;
    const display = cell.entryDisplay ?? 'text';
    const fallback = currentStr || '–';
    // A matched per-cell condition takes precedence over the entry / cell color.
    const finalColor = cond.color || current?.color || cell.color || 'var(--text-primary)';
    const iconSize = scalePx(cell.fontSize ?? 16, uiScale);

    const selectedView = (grow: boolean) => (
        <div className="flex items-center gap-1 min-w-0" style={{ flex: grow ? '1 1 auto' : '0 1 auto', minWidth: 0 }}>
            <EnumCurrent
                entry={current ? { ...current, size: current.size ?? iconSize } : undefined}
                display={display}
                fallback={fallback}
                style={{
                    ...cellTextStyle(cell, 'var(--text-primary)', cond),
                    color: finalColor,
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                }}
            />
        </div>
    );

    const wrapSty = withCondBg({ ...cellWrapStyle(cell, index, cols, rows), padding: '2px 4px' }, cond);
    if (cond.hide) return <div className={`aura-custom-cell-${index}`} style={wrapSty} />;
    const lcLine = cell.showLastChange && (
        <LastChangeLine lc={lastChangeTs(state, cell.lastChangeSource)} fmt={cell.lastChangeFormat ?? 'relative'} />
    );

    // Circle display (#838): the Auswahlfeld's circle menu inside one cell —
    // every entry a button around the round trigger, optionally − / + steps.
    if (cell.selectDisplay === 'circle') {
        const itemSize = scalePx(cell.circleItemSize || 48, uiScale);
        const step = cell.circleStep;
        const num = typeof value === 'number' ? value : Number(currentStr);
        const canStep = !!step && step > 0 && currentStr !== '' && Number.isFinite(num);
        const stepBy = (dir: 1 | -1) => {
            let next = Math.round((num + dir * step!) / step!) * step!;
            if (cell.min !== undefined) next = Math.max(cell.min, next);
            if (cell.max !== undefined) next = Math.min(cell.max, next);
            // Float noise (0.1 + 0.2) must not reach the datapoint.
            const v = Number(next.toFixed(10));
            gate.guard(() => setValue(v), String(v));
        };
        const itemIcon = Math.round(itemSize * 0.42);
        const items: CircleMenuItem[] = [
            ...(canStep
                ? [
                      {
                          key: 'minus',
                          content: <Minus size={itemIcon} />,
                          title: '−',
                          onSelect: () => stepBy(-1),
                          stays: true,
                      },
                  ]
                : []),
            ...entries.map((e): CircleMenuItem => {
                const active = current?.value === e.value;
                return {
                    key: `value-${e.value}`,
                    content: <EnumCircleContent entry={e} iconPx={Math.round(itemSize * 0.5)} share="70%" />,
                    title: e.label || e.value,
                    active,
                    onSelect: () => onPick(e.value),
                    style: !active && e.color ? { color: e.color } : undefined,
                };
            }),
            ...(canStep
                ? [
                      {
                          key: 'plus',
                          content: <Plus size={itemIcon} />,
                          title: '+',
                          onSelect: () => stepBy(1),
                          stays: true,
                      },
                  ]
                : []),
        ];
        const accent = cond.color || current?.color || cell.color || 'var(--accent)';
        const label = current ? current.label || current.value : fallback;
        const picture = current && (current.icon || entryRenderMode(current) === 'image');
        // Large value from circleValueDp (#864): the current entry drops to the small line.
        const bigNum = typeof bigRaw === 'number' ? bigRaw : Number(bigRaw);
        const bigText = !bigRef
            ? null
            : bigRaw === null || bigRaw === undefined || bigRaw === ''
              ? '–'
              : `${cell.prefix ?? ''}${
                    typeof bigRaw !== 'boolean' && Number.isFinite(bigNum)
                        ? formatNum(bigNum, cell.decimals ?? defaultDecimals, cell.numberFormat ?? globalNumFmt)
                        : String(bigRaw)
                }${cell.suffix ?? ''}`;
        const lineSty: React.CSSProperties = {
            maxWidth: '85%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
        };
        return (
            <div
                {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)}
                style={{ ...wrapSty, alignItems: 'stretch', padding: 2 }}
            >
                <div ref={anchorRef} className="w-full h-full min-h-0">
                    <CircleMenu
                        triggerTitle={label}
                        triggerStyle={{ borderColor: accent }}
                        items={items}
                        direction={cell.circleDirection || 'auto'}
                        itemSize={itemSize}
                        keepOpen={!!cell.circleKeepOpen}
                        center={canStep ? label : undefined}
                        trigger={
                            bigText !== null ? (
                                <>
                                    <span
                                        className="aura-widget-value font-bold tabular-nums text-center"
                                        data-aura-circle-line="big"
                                        style={{
                                            ...lineSty,
                                            color: finalColor,
                                            fontSize: cell.fontSize ? fsPx(cell.fontSize) : '20cqw',
                                            lineHeight: 1.1,
                                        }}
                                    >
                                        {bigText}
                                    </span>
                                    <span
                                        className="tabular-nums text-center"
                                        data-aura-circle-line="small"
                                        style={{ ...lineSty, color: accent, fontSize: '10cqw', lineHeight: 1.2 }}
                                    >
                                        {label}
                                    </span>
                                </>
                            ) : (
                                <>
                                    {picture && current && (
                                        <span
                                            className="flex items-center justify-center"
                                            style={{ color: accent, width: '40%', height: '40%' }}
                                        >
                                            <EnumCircleContent entry={current} share="100%" />
                                        </span>
                                    )}
                                    {(!picture || display !== 'icon') && (
                                        <span
                                            className="font-semibold text-center"
                                            style={{
                                                color: finalColor,
                                                fontSize: cell.fontSize ? fsPx(cell.fontSize) : '16cqw',
                                                lineHeight: 1.15,
                                                maxWidth: '80%',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                            }}
                                        >
                                            {label}
                                        </span>
                                    )}
                                </>
                            )
                        }
                    />
                </div>
                {confirmOverlay}
            </div>
        );
    }

    if (hideSelect) {
        return (
            <div
                {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)}
                style={cell.showLastChange ? { ...wrapSty, flexDirection: 'column' as const, gap: 2 } : wrapSty}
            >
                {showLabel && selectedView(false)}
                {lcLine}
            </div>
        );
    }

    return (
        <div
            {...condDisabledProps(cond.disable, `aura-custom-cell-${index}`)}
            style={cell.showLastChange ? { ...wrapSty, flexDirection: 'column' as const, gap: 2 } : wrapSty}
        >
            <div ref={anchorRef} className="flex items-center gap-1 w-full min-w-0">
                {showLabel && selectedView(true)}
                <div className="min-w-0" style={{ flex: showLabel ? '0 1 auto' : '1 1 auto' }}>
                    <HtmlSelect
                        fullWidth
                        // No placeholder: a value no entry covers shows the dash,
                        // as in the Auswahlfeld widget. Cells sharing one DP with
                        // different entry lists must not echo each other's value (#744).
                        value={current?.value ?? ''}
                        onPick={onPick}
                        entries={entries.map((e) => ({
                            value: e.value,
                            content: <EnumOptionLabel entry={e} size={iconSize} />,
                        }))}
                        style={{
                            // A matched per-cell condition overrides the dropdown's
                            // colour/weight/style (it shows the current value).
                            color: cond.color || cell.color || 'var(--text-primary)',
                            fontSize:
                                (cond.fontSize ?? cell.fontSize) ? fsPx((cond.fontSize ?? cell.fontSize)!) : undefined,
                            fontWeight: (cond.bold ?? cell.bold) ? 'bold' : undefined,
                            fontStyle: (cond.italic ?? cell.italic) ? 'italic' : undefined,
                        }}
                    />
                </div>
            </div>
            {confirmOverlay}
            {lcLine}
        </div>
    );
}

/** Ids of the charts mirrored around this point — two charts mirroring each other would nest forever. */
const MirrorChainContext = React.createContext<readonly string[]>([]);

/**
 * A chart inside the cell (#838): a mirror of a chart widget of the dashboard
 * (`embedWidgetId`) — from a tab, or else from a popup view. The chart fills the cell.
 * A popup chart is mirrored as its template: `{{dp}}` placeholders in it do not resolve.
 */
function WidgetCellView({
    cell,
    index,
    cols,
    rows,
    host,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    host: WidgetConfig;
}) {
    const t = useT();
    const mirrorId = cell.embedWidgetId;
    // Resolve the mirrored chart live from the whole dashboard, like the mirror widget.
    const source = useDashboardStore((st) => {
        if (!mirrorId) return undefined;
        for (const l of st.layouts)
            for (const sec of l.sections)
                for (const tab of sec.tabs) {
                    const w = tab.widgets.find((x) => x.id === mirrorId);
                    if (w) return w;
                }
        return undefined;
    });
    const popupSource = usePopupConfigStore((st) => {
        if (!mirrorId || source) return undefined;
        for (const v of st.views) {
            const w = v.widgets.find((x) => x.id === mirrorId);
            if (w) return { viewId: v.id, widget: w };
        }
        return undefined;
    });
    const updateWidget = useDashboardStore((st) => st.updateWidget);
    const updateWidgetInView = usePopupConfigStore((st) => st.updateWidgetInView);
    const chain = React.useContext(MirrorChainContext);
    const target = source ?? popupSource?.widget;

    const wrap: React.CSSProperties = { ...cellWrapStyle(cell, index, cols, rows), alignItems: 'stretch' };
    const notice = (text: string) => (
        <div className={`aura-custom-cell-${index}`} style={wrap}>
            <div
                className="w-full h-full flex items-center justify-center text-center text-xs p-1"
                style={{ color: 'var(--text-secondary)', border: '1px dashed var(--app-border)', borderRadius: 6 }}
            >
                {text}
            </div>
        </div>
    );

    if (chartSourceOf(cell) === 'own') {
        const dp = ownChartDp(cell, host);
        const unit = !cell.chartDp && typeof host.options?.unit === 'string' ? host.options.unit : undefined;
        return (
            <div className={`aura-custom-cell-${index}`} style={wrap}>
                <React.Suspense fallback={<div className="w-full h-full" />}>
                    <CellChart cell={cell} datapoint={dp} unit={unit} gradientId={`aura-cc-${host.id}-${index}`} />
                </React.Suspense>
            </div>
        );
    }
    if (!mirrorId) return notice(t('customGrid.chartPick'));
    if (mirrorId === host.id) return notice(t('customGrid.chartSelf'));
    if (chain.includes(mirrorId)) return notice(t('customGrid.chartCycle'));
    if (!target) return notice(t('customGrid.chartNotFound', { id: mirrorId }));
    if (!EMBED_MIRROR_TYPES.has(target.type)) return notice(t('customGrid.notAChart'));
    return (
        <div className={`aura-custom-cell-${index}`} style={wrap}>
            <div className="aura-cell-chart w-full h-full min-w-0 min-h-0" style={{ position: 'relative' }}>
                <MirrorChainContext.Provider value={[...chain, host.id, mirrorId]}>
                    <EmbeddedWidget
                        target={target}
                        gridPos={host.gridPos}
                        isolateHeader
                        // The mirrored chart keeps its edits on the source.
                        onOptionsChange={(options) =>
                            popupSource && !source
                                ? updateWidgetInView(popupSource.viewId, target.id, { options })
                                : updateWidget(target.id, { options })
                        }
                        unknownType={notice(t('customGrid.unknownType', { type: target.type }))}
                    />
                </MirrorChainContext.Provider>
            </div>
        </div>
    );
}

/** Date/time picker bound to a DP. Writes back in the configured `dateFormat`. */
function DatePickerCellView({
    cell,
    index,
    cols,
    rows,
}: {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
}) {
    const { state, value } = useDatapoint(cell.dpId ?? '');
    const { setState } = useIoBroker();
    const settings: DateValueSettings = {
        inputFormat: cell.dateInput === 'custom' ? 'custom' : 'picker',
        inputPattern: cell.dateInputPattern,
        timeOnly: cell.timeOnly === true,
        showTime: cell.showTime === true,
        outputFormat: (cell.dateFormat as DateOutputFormat) ?? 'timestamp_ms',
        outputPattern: cell.datePattern,
    };
    // Colour/bold/italic are offered for every cell type, so the field has to
    // honour them here too — only the size did before (#696).
    const inputSty: React.CSSProperties = {
        background: 'var(--app-bg)',
        color: cell.color || 'var(--text-primary)',
        border: '1px solid var(--app-border)',
        borderRadius: 8,
        padding: '4px 6px',
        fontSize: cell.fontSize ? fsPx(cell.fontSize) : fsPx(12),
        fontWeight: cell.bold ? 'bold' : undefined,
        fontStyle: cell.italic ? 'italic' : undefined,
        colorScheme: 'dark' as never,
        flexShrink: 0,
        minWidth: 0,
    };
    const { dateInput, timeInput } = useDateValueFields({
        value,
        settings,
        onWrite: (v) => {
            if (cell.dpId) setState(baseDpId(cell.dpId), v);
        },
        className: 'nodrag focus:outline-none flex-1 min-w-0',
        wrapClassName: 'flex-1 min-w-0',
        style: inputSty,
    });

    if (!cell.dpId) return <div className={`aura-custom-cell-${index}`} style={emptyCellStyle(index, cols)} />;

    const wrapSty = { ...cellWrapStyle(cell, index, cols, rows), padding: '2px 4px' };
    return (
        <div
            className={`aura-custom-cell-${index}`}
            style={cell.showLastChange ? { ...wrapSty, flexDirection: 'column' as const, gap: 2 } : wrapSty}
        >
            <div className="flex flex-wrap gap-1 items-center w-full">
                {dateInput}
                {timeInput}
            </div>
            {cell.showLastChange && (
                <LastChangeLine
                    lc={lastChangeTs(state, cell.lastChangeSource)}
                    fmt={cell.lastChangeFormat ?? 'relative'}
                />
            )}
        </div>
    );
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Display cells that may carry their own click action (issue #729). The controls
 * (switch, slider, button, input, …) already own the click, and an empty cell has
 * nothing to hit.
 */
export const CLICKABLE_CELL_TYPES = new Set<CustomCell['type']>([
    'title',
    'value',
    'unit',
    'text',
    'dp',
    'field',
    'image',
    'icon',
    'state-icon',
    'state-text',
    'progress',
    'lastchange',
]);

const EMPTY_ROW_POPUP_OPTS: RowPopupOptions = {};

function cellPopupOpts(p: CellPopupOptions | undefined): RowPopupOptions | undefined {
    if (!p) return undefined;
    return {
        rowPopupWidth: p.width,
        rowPopupHeight: p.height,
        rowPopupFullscreen: p.fullscreen,
        rowPopupAutoCloseSec: p.autoCloseSec,
        rowPopupAutoCloseCountdown: p.autoCloseCountdown,
        rowPopupTransparency: p.transparency,
        rowPopupBackdropDim: p.backdropDim,
        rowPopupBackground: p.background,
        rowPopupPadding: p.padding,
        rowPopupBackgroundImage: p.backgroundImage,
    };
}

interface CustomGridViewProps {
    config: WidgetConfig;
    /** Widget's main display value (formatted string). Pass '' for complex widgets. */
    value: string;
    /** Raw numeric value before formatting — enables per-cell decimals override on 'value' cells. */
    rawValue?: number | null;
    /** Optional unit for 'unit' type cells. */
    unit?: string;
    /**
     * Optional extra named fields for 'field' type cells.
     * Keys are widget-specific (e.g. 'summary', 'date', 'time', 'calname' for calendar;
     * 'time', 'date' for clock).
     */
    extraFields?: Record<string, string>;
    /**
     * Optional pre-rendered React nodes for 'component' type cells.
     * Keys are widget-specific (e.g. 'slider' for dimmer, 'toggle' for switch).
     */
    extraComponents?: Record<string, React.ReactNode>;
    /** Fallback grid when config has none. Defaults to DEFAULT_CUSTOM_GRID (3×3 title/value/unit). */
    fallback?: CustomGrid | CustomGridDef;
    /** Override fallback color for 'value' static cells (e.g. EnumWidget passes the current entry's color). */
    valueColor?: string;
    /**
     * CSS custom properties set on the grid root — the widget's state colours
     * (`--aura-state-color`, `--aura-value-color` …) that cells of a layout preset
     * refer to, so on/off, threshold or heating colours reach the custom grid (#768).
     */
    cssVars?: Record<string, string | undefined>;
}

export function CustomGridView({
    config,
    value,
    rawValue,
    unit,
    extraFields,
    extraComponents,
    fallback,
    valueColor,
    cssVars,
}: CustomGridViewProps) {
    const grid = normalizeGrid(config.options?.customGrid, fallback);
    const { cols, rows, cells, colSizes, rowSizes, bg, borderColor, vLines, hLines, lineColor } = grid;
    const lineWidth = gridLineWidth(grid.lineWidth);
    const colGap = vLines ? Math.max(GRID_GAP, lineWidth) : GRID_GAP;
    const rowGap = hLines ? Math.max(GRID_GAP, lineWidth) : GRID_GAP;
    const { defaultDecimals, numberFormat: globalNumFmt } = useGlobalSettingsStore();
    // Per-cell click actions reuse the list rows' popup machinery (issue #729).
    const editMode = useDashboardStore((s) => s.editMode);
    const cellPopup = useRowPopup(config, EMPTY_ROW_POPUP_OPTS, editMode);
    const gridId = useId();
    const overlays = useMemo(() => overlayCells(cols, rows, cells), [cols, rows, cells]);
    // minmax(0, 1fr) — ohne die 0-Untergrenze würde CSS-Grid die Spalten/Zeilen am min-content
    // der Zellinhalte ausrichten; ein langer Freitext in einer Außenzelle macht dann die Spalte
    // breiter und verschiebt z.B. den Drehregler in der Mittenzelle aus der Mitte.
    // Ratio tracks get the same 0 floor, otherwise a 0.25fr separator row next to a text row
    // stays at its content's min height and the ratio no longer holds (issue #737).
    const track = (s: string) => (/^\s*\d*\.?\d+fr\s*$/.test(s) ? `minmax(0, ${s.trim()})` : s);
    const gridTemplateColumns = colSizes ? colSizes.map(track).join(' ') : `repeat(${cols}, minmax(0, 1fr))`;
    const gridTemplateRows = rowSizes ? rowSizes.map(track).join(' ') : `repeat(${rows}, minmax(0, 1fr))`;
    // When custom row sizes are used, anchor content at top instead of CSS-grid's default
    // "stretch" which distributes free space across auto rows (causing huge gaps).
    const alignContent = rowSizes ? 'start' : undefined;
    // 'uniform' button width: widest label (in chars) among button-mode switch cells
    // that opted into 'uniform' — every such button gets this as min-width so they align.
    const uniformButtonCh = Math.max(
        0,
        ...cells
            .filter((c) => c.type === 'switch' && c.controlMode === 'button' && c.buttonWidth === 'uniform')
            .map((c) => Math.max(switchButtonLabel(c, true).length, switchButtonLabel(c, false).length)),
    );
    return (
        <div
            className="aura-custom-grid"
            data-aura-grid={gridId}
            style={{
                display: 'grid',
                gridTemplateColumns,
                gridTemplateRows,
                alignContent,
                width: '100%',
                height: '100%',
                columnGap: colGap,
                rowGap,
                // Face and outline of a grid built from a card layout (#768).
                ...(bg ? { background: bg } : null),
                ...(borderColor ? { border: `2px solid ${borderColor}` } : null),
                ...(bg || borderColor ? { borderRadius: 'var(--widget-radius)', boxSizing: 'border-box' } : null),
                ...(cssVars as React.CSSProperties | undefined),
            }}
        >
            {cells.map((cell, i) => {
                const node = renderCell(cell, i);
                const click =
                    cell.clickAction && CLICKABLE_CELL_TYPES.has(cell.type)
                        ? cellPopup.row(
                              cell.dpId ? baseDpId(cell.dpId) : (config.datapoint ?? ''),
                              config.title ?? '',
                              undefined,
                              cell.clickAction,
                              cell.popup?.title,
                              cell.popup?.hideTitle,
                              cellPopupOpts(cell.popup),
                          )
                        : undefined;
                if (!click) return node;
                // display:contents keeps the cell a direct grid item (its own placement
                // style stays in charge); the click still bubbles through the wrapper.
                return (
                    <div
                        key={i}
                        className="aura-custom-cell-clickable"
                        style={{ display: 'contents', cursor: 'pointer' }}
                        {...click}
                    >
                        {node}
                    </div>
                );
            })}
            {overlays.length > 0 && (
                <style>
                    {overlays
                        .map((i) => {
                            const g = `.aura-custom-grid[data-aura-grid="${gridId}"]`;
                            return `${g} > .aura-custom-cell-${i}, ${g} > .aura-custom-cell-clickable > .aura-custom-cell-${i} { position: relative; z-index: 2; }`;
                        })
                        .join(' ')}
                </style>
            )}
            {(vLines || hLines) && (
                <GridLines
                    cols={cols}
                    rows={rows}
                    cells={cells}
                    v={!!vLines}
                    h={!!hLines}
                    color={lineColor}
                    width={lineWidth}
                    colGap={colGap}
                    rowGap={rowGap}
                />
            )}
            {cellPopup.node}
        </div>
    );

    function renderCell(cell: CustomCell, i: number): React.ReactNode {
        switch (cell.type) {
            case 'dp':
                return (
                    <DpCellView
                        key={i}
                        cell={cell}
                        index={i}
                        cols={cols}
                        rows={rows}
                        defaultDecimals={defaultDecimals}
                        globalNumFmt={globalNumFmt}
                    />
                );
            case 'image':
                return <ImageCellView key={i} cell={cell} index={i} cols={cols} rows={rows} />;
            case 'component':
                return (
                    <ComponentCellView
                        key={i}
                        cell={cell}
                        index={i}
                        cols={cols}
                        rows={rows}
                        extraComponents={extraComponents}
                    />
                );
            case 'switch':
                return (
                    <SwitchCellView key={i} cell={cell} index={i} cols={cols} rows={rows} uniformCh={uniformButtonCh} />
                );
            case 'slider':
                return (
                    <SliderCellView
                        key={i}
                        cell={cell}
                        index={i}
                        cols={cols}
                        rows={rows}
                        defaultDecimals={defaultDecimals}
                        globalNumFmt={globalNumFmt}
                    />
                );
            case 'button':
                return <ButtonCellView key={i} cell={cell} index={i} cols={cols} rows={rows} />;
            case 'icon':
                return (
                    <IconCellView key={i} cell={cell} index={i} cols={cols} rows={rows} mainDpId={config.datapoint} />
                );
            case 'state-icon':
                return <StateIconCellView key={i} cell={cell} index={i} cols={cols} rows={rows} />;
            case 'datepicker':
                return <DatePickerCellView key={i} cell={cell} index={i} cols={cols} rows={rows} />;
            case 'stepper':
                return (
                    <StepperCellView
                        key={i}
                        cell={cell}
                        index={i}
                        cols={cols}
                        rows={rows}
                        defaultDecimals={defaultDecimals}
                        globalNumFmt={globalNumFmt}
                    />
                );
            case 'input':
                return <InputCellView key={i} cell={cell} index={i} cols={cols} rows={rows} />;
            case 'progress':
                return (
                    <ProgressCellView
                        key={i}
                        cell={cell}
                        index={i}
                        cols={cols}
                        rows={rows}
                        defaultDecimals={defaultDecimals}
                        globalNumFmt={globalNumFmt}
                    />
                );
            case 'state-text':
                return <StateTextCellView key={i} cell={cell} index={i} cols={cols} rows={rows} />;
            case 'select':
                return (
                    <SelectCellView
                        key={i}
                        cell={cell}
                        index={i}
                        cols={cols}
                        rows={rows}
                        defaultDecimals={defaultDecimals}
                        globalNumFmt={globalNumFmt}
                        hostConfirm={
                            config.options?.confirmAction === true && !!cell.dpId && cell.dpId === config.datapoint
                                ? ((config.options?.confirmText as string | undefined) ?? '')
                                : undefined
                        }
                    />
                );
            case 'widget':
                return <WidgetCellView key={i} cell={cell} index={i} cols={cols} rows={rows} host={config} />;
            case 'lastchange':
                return <LastChangeCellView key={i} cell={cell} index={i} cols={cols} rows={rows} />;
            default:
                return (
                    <StaticCellView
                        key={i}
                        cell={cell}
                        index={i}
                        cols={cols}
                        rows={rows}
                        // A title cell is placed by hand, so it normally ignores showTitle
                        // — but a condition that hides the title has to reach it here too,
                        // otherwise "Titel zeigen: ausblenden" silently does nothing in a
                        // custom layout.
                        title={config.options?.showTitle === false ? '' : config.title}
                        value={value}
                        rawValue={rawValue}
                        unit={unit}
                        extraFields={extraFields}
                        valueColor={valueColor}
                        mainDpId={config.datapoint}
                        globalNumFmt={globalNumFmt}
                    />
                );
        }
    }
}
