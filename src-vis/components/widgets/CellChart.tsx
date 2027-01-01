/**
 * The own chart of a custom-grid 'widget' cell (#1098): the history of one datapoint
 * of the widget — by default its main datapoint — with a handful of settings kept on
 * the cell (range, line or area, colour, axes, helper lines). No title, no value: the
 * widget around it has both. For more, the cell editor turns it into a chart widget.
 *
 * Loaded lazily from CustomGridView, so recharts stays out of widgets without a chart.
 */
import { useEffect, useRef, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart2, Loader } from 'lucide-react';
import type { CustomCell } from '../../types';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useChartHistory } from '../../hooks/useChartHistory';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { formatNum } from '../../utils/formatValue';
import { formatYTick } from '../../utils/chartFormat';
import { samplePreviewHistory } from '../../utils/sampleChartData';
import { ownChartSettings } from '../../utils/embedCell';
import { useFontScale } from '../../contexts/UiScaleContext';
import { HistoryErrorNote } from './HistoryErrorNote';
import { useT } from '../../i18n';

const RANGE_MS = { '1h': 3_600_000, '6h': 21_600_000, '24h': 86_400_000, '7d': 604_800_000, '30d': 2_592_000_000 };
const PREVIEW_HISTORY = samplePreviewHistory();

function tickLabel(ts: number, rangeMs: number): string {
    const d = new Date(ts);
    return rangeMs >= 2 * 86_400_000
        ? d.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' })
        : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export default function CellChart({
    cell,
    datapoint,
    unit,
    gradientId,
}: {
    cell: CustomCell;
    datapoint: string;
    unit?: string;
    /** Unique per cell: two charts on one page must not share their fill gradient. */
    gradientId: string;
}) {
    const t = useT();
    const fontScale = useFontScale();
    const { subscribe, connected } = useIoBroker();
    const { defaultDecimals, numberFormat } = useGlobalSettingsStore();
    const s = ownChartSettings(cell);
    const color = s.color ?? 'var(--accent)';
    const rangeMs = RANGE_MS[s.range];

    const raw = useChartHistory(datapoint || undefined, undefined, s.range, connected, subscribe);
    // A popup template ({{dp}}) has no history: a sample curve shows what the cell will look like.
    const isPreview = datapoint.startsWith('{{') && raw.history.length === 0;
    const history = isPreview ? PREVIEW_HISTORY : raw.history;
    const loading = isPreview ? false : raw.loading;

    // recharts warns about 0×0 containers (a hidden tab): mount the chart only with a size.
    const boxRef = useRef<HTMLDivElement>(null);
    const [hasSize, setHasSize] = useState(false);
    useEffect(() => {
        const el = boxRef.current;
        if (!el) return;
        const check = () => setHasSize(el.clientWidth > 0 && el.clientHeight > 0);
        check();
        const ro = new ResizeObserver(check);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const fmt = (v: number) => `${formatNum(v, defaultDecimals, numberFormat)}${unit ? ` ${unit}` : ''}`;
    const tickStyle = { fontSize: Math.round(10 * fontScale), fill: 'var(--text-secondary)' };
    const end = isPreview ? (history[history.length - 1]?.t ?? Date.now()) : Date.now();
    const xDomain: [number, number] = [end - rangeMs, end];
    const tooltip = (
        <Tooltip
            contentStyle={{
                background: 'var(--app-surface)',
                border: '1px solid var(--app-border)',
                borderRadius: 8,
                fontSize: Math.round(11 * fontScale),
                color: 'var(--text-primary)',
            }}
            labelFormatter={(label) => new Date(Number(label)).toLocaleString()}
            formatter={(v) => fmt(Number(v))}
        />
    );
    const axes = (
        <>
            {s.grid && <CartesianGrid horizontal vertical={false} stroke="var(--app-border)" />}
            <YAxis
                domain={['auto', 'auto']}
                hide={!s.yAxis}
                tick={tickStyle}
                tickLine={false}
                axisLine={false}
                width={s.yAxis ? 30 : 0}
                tickFormatter={(v: number) => formatYTick(v, defaultDecimals, true, numberFormat)}
            />
            <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={xDomain}
                hide={!s.xAxis}
                tick={tickStyle}
                tickLine={false}
                axisLine={false}
                minTickGap={24}
                tickFormatter={(v: number) => tickLabel(v, rangeMs)}
            />
            {tooltip}
        </>
    );

    let body: React.ReactNode;
    if (!datapoint) {
        body = (
            <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                {t('customGrid.chartNoDp')}
            </div>
        );
    } else if (history.length > 1) {
        body = hasSize ? (
            <ResponsiveContainer width="100%" height="100%">
                {s.style === 'area' ? (
                    <AreaChart data={history} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                        <defs>
                            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor={color} stopOpacity={0.3} />
                                <stop offset="95%" stopColor={color} stopOpacity={0} />
                            </linearGradient>
                        </defs>
                        {axes}
                        <Area
                            type="monotone"
                            dataKey="v"
                            stroke={color}
                            strokeWidth={2}
                            fill={`url(#${gradientId})`}
                            dot={false}
                            isAnimationActive={false}
                        />
                    </AreaChart>
                ) : (
                    <LineChart data={history} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                        {axes}
                        <Line
                            type="monotone"
                            dataKey="v"
                            stroke={color}
                            strokeWidth={2}
                            dot={false}
                            isAnimationActive={false}
                        />
                    </LineChart>
                )}
            </ResponsiveContainer>
        ) : null;
    } else if (raw.error && !loading) {
        body = <HistoryErrorNote message={raw.error} variant="block" />;
    } else {
        body = (
            <div
                className="h-full flex flex-col items-center justify-center gap-1"
                style={{ color: 'var(--text-secondary)' }}
            >
                {loading ? (
                    <Loader size={16} strokeWidth={1.5} className="animate-spin" />
                ) : (
                    <BarChart2 size={18} strokeWidth={1} />
                )}
                <span className="text-xs">{loading ? t('historytable.loading') : t('chart.waitingForData')}</span>
            </div>
        );
    }

    return (
        <div
            ref={boxRef}
            className="aura-cell-own-chart w-full h-full min-w-0 min-h-0"
            data-aura-cell-chart={datapoint}
            data-aura-cell-chart-points={history.length}
            style={{ position: 'relative' }}
        >
            {body}
        </div>
    );
}
