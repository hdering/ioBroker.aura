/**
 * Payback (#1093): the savings over time as a chart — the curve so far, the investment as a
 * line, the forecast dashed up to the day it is paid back. The numbers come from
 * `paybackSeries`; this file reads the counters' history and draws.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { getHistoryDirect, getObjectDirect, useIoBroker } from '../../hooks/useIoBroker';
import { detectHistoryAdapters } from '../../hooks/useChartHistory';
import { formatNum } from '../../utils/formatValue';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { useT } from '../../i18n';
import {
    counterFactor,
    parseDay,
    paybackCounters,
    type PaybackHistory,
    type PaybackOptions,
    type PaybackSeries,
} from '../../utils/payback';

const DAY_MS = 86_400_000;

/**
 * The counters' history since the start, in kWh: one reading per bucket (the bucket's highest,
 * which for a rising counter is its last). Counters without a history adapter are left out —
 * the series draws them as a straight line.
 */
export function usePaybackHistory(o: PaybackOptions, on: boolean): { history: PaybackHistory; loading: boolean } {
    const { connected } = useIoBroker();
    const counters = useMemo(() => paybackCounters(o), [o]);
    const start = parseDay(o.startDate);
    const key = `${start}|${counters.map((c) => `${c.id}=${c.datapoint}:${c.unit ?? 'auto'}`).join('|')}`;
    const [state, setState] = useState<{ key: string; history: PaybackHistory } | null>(null);

    useEffect(() => {
        if (!on || start === null || !counters.length) return;
        let alive = true;
        const now = Date.now();
        // About 600 buckets over the whole time, never finer than a day.
        const step = Math.max(DAY_MS, Math.ceil((now - start) / 600));
        Promise.all(
            counters.map(async (c): Promise<[string, [number, number][]]> => {
                try {
                    const obj = await getObjectDirect(c.datapoint);
                    const common = (obj?.common ?? {}) as {
                        unit?: string;
                        custom?: Record<string, { enabled?: boolean }>;
                    };
                    const instance = detectHistoryAdapters(common.custom ?? {})[0]?.instance;
                    if (!instance) return [c.id, []];
                    const factor = counterFactor(c, common.unit).factor;
                    const rows = await getHistoryDirect(c.datapoint, {
                        instance,
                        start,
                        end: now,
                        step,
                        aggregate: 'max',
                        count: 1000,
                        removeBorderValues: true,
                    });
                    return [
                        c.id,
                        rows
                            .filter((r) => typeof r.val === 'number' && Number.isFinite(r.val))
                            .map((r): [number, number] => [r.ts, (r.val as number) * factor]),
                    ];
                } catch {
                    return [c.id, []];
                }
            }),
        ).then((list) => {
            if (alive) setState({ key, history: Object.fromEntries(list) });
        });
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, on, connected]);

    const fresh = state?.key === key;
    return { history: fresh ? state.history : {}, loading: on && start !== null && counters.length > 0 && !fresh };
}

/** 1, 2, 2.5, 5 × 10ⁿ: a step that gives about `count` gridlines over `range`. */
function niceStep(range: number, count: number): number {
    const raw = range / Math.max(1, count);
    const mag = 10 ** Math.floor(Math.log10(raw));
    const f = raw / mag;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}

function useSize() {
    const ref = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 0, h: 0 });
    useEffect(() => {
        const el = ref.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
        ro.observe(el);
        setSize({ w: el.clientWidth, h: el.clientHeight });
        return () => ro.disconnect();
    }, []);
    return { ref, ...size };
}

export function PaybackHistoryChart({
    series,
    currency,
    locale,
    now,
}: {
    series: PaybackSeries;
    currency: string;
    locale: string;
    now: number;
}) {
    const t = useT();
    const { ref, w, h } = useSize();
    const font = useScaledPx(10);
    const [hover, setHover] = useState<number | null>(null);

    const { actual, forecast, invested, breakEven } = series;
    const x0 = actual[0][0];
    const xEnd = Math.max(now, forecast.length ? forecast[forecast.length - 1][0] : now);
    const x1 = xEnd + (xEnd - x0) * 0.02;
    const values = [...actual, ...forecast].map((p) => p[1]);
    const lo = Math.min(0, ...values);
    const yStep = niceStep(Math.max(invested, ...values) * 1.08 - lo, 5);
    const y0 = Math.floor(lo / yStep) * yStep;
    const y1 = Math.ceil((Math.max(invested, ...values) * 1.08) / yStep) * yStep;

    const money = (v: number) => `${formatNum(v, 0)} ${currency}`;
    const yTicks: number[] = [];
    for (let v = y0; v <= y1 + yStep / 2; v += yStep) yTicks.push(v);
    const left = Math.ceil(Math.max(...yTicks.map((v) => money(v).length)) * font * 0.56) + 6;
    const pad = { l: left, r: 8, t: font + 6, b: font + 8 };
    const pw = Math.max(1, w - pad.l - pad.r);
    const ph = Math.max(1, h - pad.t - pad.b);
    const sx = (ts: number) => pad.l + ((ts - x0) / (x1 - x0)) * pw;
    const sy = (v: number) => pad.t + (1 - (v - y0) / (y1 - y0)) * ph;

    // Years along the bottom, as many as fit.
    const firstYear = new Date(x0).getFullYear() + 1;
    const lastYear = new Date(x1).getFullYear();
    const yearsFit = Math.max(1, Math.floor(pw / (font * 3.6)));
    const yearStep = [1, 2, 5, 10, 20].find((s) => (lastYear - firstYear + 1) / s <= yearsFit) ?? 50;
    const xTicks: number[] = [];
    for (let y = Math.ceil(firstYear / yearStep) * yearStep; y <= lastYear; y += yearStep) {
        xTicks.push(new Date(y, 0, 1).getTime());
    }

    const line = (pts: [number, number][]) =>
        pts.map(([ts, v], i) => `${i ? 'L' : 'M'}${sx(ts).toFixed(1)},${sy(v).toFixed(1)}`).join(' ');
    const area = `${line(actual)} L${sx(now).toFixed(1)},${sy(Math.max(y0, 0)).toFixed(1)} L${sx(x0).toFixed(1)},${sy(Math.max(y0, 0)).toFixed(1)} Z`;

    // The value at a moment: the curve so far, the forecast after now.
    const valueAt = (ts: number): { v: number; forecast: boolean } | null => {
        const pts = ts <= now || !forecast.length ? actual : forecast;
        if (ts > pts[pts.length - 1][0] || ts < pts[0][0]) return null;
        let i = 1;
        while (i < pts.length - 1 && pts[i][0] < ts) i++;
        const [t0, v0] = pts[i - 1];
        const [t1, v1] = pts[i];
        return { v: t1 <= t0 ? v1 : v0 + ((v1 - v0) * (ts - t0)) / (t1 - t0), forecast: ts > now };
    };
    const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
        const box = e.currentTarget.getBoundingClientRect();
        const ts = x0 + ((e.clientX - box.left - pad.l) / pw) * (x1 - x0);
        setHover(Math.max(x0, Math.min(xEnd, ts)));
    };
    const hv = hover !== null ? valueAt(hover) : null;
    const monthText = (ts: number) => new Date(ts).toLocaleDateString(locale, { month: 'short', year: 'numeric' });

    const accent = 'var(--accent)';
    const green = 'var(--accent-green, #22c55e)';
    const surface = 'var(--app-surface)';
    const beX = breakEven !== null ? sx(breakEven) : null;
    const beLabel = breakEven !== null ? t('payback.chart.breakEven', { date: monthText(breakEven) }) : '';
    const investLabel = t('payback.chart.invested', { value: money(invested) });

    return (
        <div ref={ref} className="relative flex-1 min-h-0 w-full" data-aura-payback-chart>
            {w > 0 && h > 0 && (
                <svg
                    width={w}
                    height={h}
                    role="img"
                    aria-label={`${investLabel}. ${t('payback.chart.now', { value: money(actual[actual.length - 1][1]) })}${beLabel ? `. ${beLabel}` : ''}`}
                    onPointerMove={onMove}
                    onPointerLeave={() => setHover(null)}
                    style={{ display: 'block', touchAction: 'pan-y' }}
                >
                    <defs>
                        <linearGradient id="aura-payback-fill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={accent} stopOpacity={0.22} />
                            <stop offset="100%" stopColor={accent} stopOpacity={0.02} />
                        </linearGradient>
                    </defs>
                    {/* gridlines and their amounts */}
                    {yTicks.map((v) => (
                        <g key={v}>
                            <line
                                x1={pad.l}
                                x2={pad.l + pw}
                                y1={sy(v)}
                                y2={sy(v)}
                                stroke="var(--app-border)"
                                strokeWidth={1}
                                opacity={v === 0 ? 1 : 0.6}
                            />
                            <text
                                x={pad.l - 6}
                                y={sy(v)}
                                dy="0.35em"
                                textAnchor="end"
                                fontSize={font}
                                fill="var(--text-secondary)"
                                style={{ fontVariantNumeric: 'tabular-nums' }}
                            >
                                {money(v)}
                            </text>
                        </g>
                    ))}
                    {xTicks.map((ts) => (
                        <text
                            key={ts}
                            x={sx(ts)}
                            y={h - 4}
                            textAnchor="middle"
                            fontSize={font}
                            fill="var(--text-secondary)"
                        >
                            {new Date(ts).getFullYear()}
                        </text>
                    ))}
                    {/* the investment */}
                    <line
                        x1={pad.l}
                        x2={pad.l + pw}
                        y1={sy(invested)}
                        y2={sy(invested)}
                        stroke="var(--text-secondary)"
                        strokeWidth={1}
                        strokeDasharray="4 3"
                        data-aura-payback-chart-invested
                    />
                    <text x={pad.l + 4} y={sy(invested) - 5} fontSize={font} fill="var(--text-secondary)">
                        {investLabel}
                    </text>
                    {/* the savings so far, and the forecast */}
                    <path d={area} fill="url(#aura-payback-fill)" />
                    <path
                        d={line(actual)}
                        fill="none"
                        stroke={accent}
                        strokeWidth={2}
                        strokeLinejoin="round"
                        data-aura-payback-chart-actual
                    />
                    {forecast.length > 0 && (
                        <path
                            d={line(forecast)}
                            fill="none"
                            stroke={accent}
                            strokeWidth={2}
                            strokeDasharray="5 4"
                            opacity={0.7}
                            data-aura-payback-chart-forecast
                        />
                    )}
                    <circle
                        cx={sx(now)}
                        cy={sy(actual[actual.length - 1][1])}
                        r={4}
                        fill={accent}
                        stroke={surface}
                        strokeWidth={2}
                    />
                    {beX !== null && (
                        <g data-aura-payback-chart-breakeven>
                            <circle cx={beX} cy={sy(invested)} r={5} fill={green} stroke={surface} strokeWidth={2} />
                            <text
                                x={beX}
                                y={sy(invested) - 10}
                                textAnchor={
                                    beX > pad.l + pw * 0.8 ? 'end' : beX < pad.l + pw * 0.2 ? 'start' : 'middle'
                                }
                                fontSize={font}
                                fontWeight={600}
                                fill="var(--text-primary)"
                            >
                                {beLabel}
                            </text>
                        </g>
                    )}
                    {/* hover: a crosshair on the curve */}
                    {hover !== null && hv && (
                        <g pointerEvents="none">
                            <line
                                x1={sx(hover)}
                                x2={sx(hover)}
                                y1={pad.t}
                                y2={pad.t + ph}
                                stroke="var(--text-secondary)"
                                strokeWidth={1}
                                opacity={0.5}
                            />
                            <circle cx={sx(hover)} cy={sy(hv.v)} r={4} fill={accent} stroke={surface} strokeWidth={2} />
                        </g>
                    )}
                    {/* the whole plot is the hover target */}
                    <rect x={pad.l} y={pad.t} width={pw} height={ph} fill="transparent" />
                </svg>
            )}
            {hover !== null && hv && (
                <div
                    className="absolute pointer-events-none rounded-md px-2 py-1 text-xs shadow"
                    style={{
                        left: Math.min(Math.max(0, sx(hover) + 10), Math.max(0, w - 150)),
                        top: Math.max(0, Math.min(sy(hv.v) - 44, h - 48)),
                        background: 'var(--app-surface)',
                        border: '1px solid var(--app-border)',
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                    }}
                    data-aura-payback-chart-tip
                >
                    <div style={{ color: 'var(--text-secondary)' }}>
                        {monthText(hover)}
                        {hv.forecast ? ` · ${t('payback.chart.forecast')}` : ''}
                    </div>
                    <div className="font-semibold tabular-nums">
                        {money(hv.v)}{' '}
                        <span className="font-normal" style={{ color: 'var(--text-secondary)' }}>
                            · {formatNum(Math.max(0, hv.v / invested) * 100, 0)} %
                        </span>
                    </div>
                </div>
            )}
        </div>
    );
}
