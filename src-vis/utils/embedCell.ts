import type { CustomCell, CustomGridDef, WidgetConfig } from '../types';

/**
 * The custom grid's 'widget' cell (#838): a mirror of a chart widget of the
 * dashboard inside one cell — or (#1098) a small chart of its own: the history
 * of the widget's main datapoint with a handful of settings in the cell.
 */

/** Widget types a cell can mirror — charts only. */
export const EMBED_MIRROR_TYPES = new Set(['echart', 'chart', 'echartsPreset']);

/** Every widget of the dashboard a 'widget' cell of `hostId` may mirror. */
export function mirrorableCharts(all: WidgetConfig[], hostId: string): WidgetConfig[] {
    return all.filter((w) => w.id !== hostId && EMBED_MIRROR_TYPES.has(w.type));
}

/** Where the cell's chart comes from: a mirrored chart widget (default) or its own. */
export function chartSourceOf(cell: CustomCell): 'widget' | 'own' {
    return cell.chartSource === 'own' ? 'own' : 'widget';
}

/** The datapoint an own chart draws: the cell's own pick, else the widget's main datapoint. */
export function ownChartDp(cell: CustomCell, host: Pick<WidgetConfig, 'datapoint'>): string {
    return cell.chartDp || host.datapoint || '';
}

export const OWN_CHART_RANGES = ['1h', '6h', '24h', '7d', '30d'] as const;
export type OwnChartRange = (typeof OWN_CHART_RANGES)[number];

/** The own chart's settings with their defaults filled in. */
export function ownChartSettings(cell: CustomCell) {
    return {
        range: (OWN_CHART_RANGES as readonly string[]).includes(cell.chartRange ?? '')
            ? (cell.chartRange as OwnChartRange)
            : ('24h' as OwnChartRange),
        style: cell.chartStyle === 'line' ? ('line' as const) : ('area' as const),
        color: cell.chartColor || undefined,
        yAxis: cell.chartYAxis === true,
        xAxis: cell.chartXAxis === true,
        grid: cell.chartGrid === true,
    };
}

/**
 * "Erweitert": the own chart as a real chart widget with the same settings, for the
 * full chart editor — the cell then mirrors it. Area becomes the chart's card layout
 * (its filled curve), a line its default layout.
 */
export function chartWidgetFromCell(
    cell: CustomCell,
    host: Pick<WidgetConfig, 'datapoint' | 'title' | 'options'>,
    id: string,
): WidgetConfig {
    const s = ownChartSettings(cell);
    const options: Record<string, unknown> = {
        historyRange: s.range,
        showYAxis: s.yAxis,
        showXAxis: s.xAxis,
        showGridLines: s.grid,
    };
    if (s.color) options.lineColor = s.color;
    const unit = host.options?.unit;
    if (typeof unit === 'string' && unit && !cell.chartDp) options.unit = unit;
    return {
        id,
        type: 'chart',
        title: host.title ?? '',
        datapoint: ownChartDp(cell, host),
        layout: s.style === 'area' ? 'card' : 'default',
        gridPos: { x: 0, y: 9999, w: 8, h: 8 },
        options,
    };
}

/**
 * The grid with one more row across its full width: an own chart of the main
 * datapoint (the device assistant's "show history", #1098). The rows above take
 * their content height (fr rows become auto), the chart takes the rest.
 */
export function withOwnChartRow(grid: CustomGridDef, chart: Partial<CustomCell> = {}): CustomGridDef {
    const { cols, rows } = grid;
    const cell: CustomCell = { type: 'widget', chartSource: 'own', ...chart, ...(cols > 1 ? { colSpan: cols } : {}) };
    const filler: CustomCell[] = Array.from({ length: cols - 1 }, () => ({ type: 'empty' }));
    // Rows that shared the height (fr) shrink to their content: the chart takes what is left,
    // instead of a switch row floating in the middle of half the tile.
    const rowSizes =
        grid.rowSizes && grid.rowSizes.length === rows
            ? grid.rowSizes.map((r) => (/fr$/.test(r.trim()) ? 'auto' : r))
            : Array.from({ length: rows }, () => 'auto');
    return {
        ...grid,
        rows: rows + 1,
        cells: [...grid.cells.slice(0, cols * rows), cell, ...filler],
        rowSizes: [...rowSizes, '1fr'],
    };
}
