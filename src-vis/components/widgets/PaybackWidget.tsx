/**
 * PaybackWidget — when has the PV system (battery, heat pump) paid for itself? (#1093)
 *
 * Reads the lifetime counters (production, export, optionally self consumption) and the prices,
 * and shows what was saved so far against the investment: a progress bar, the amount, the
 * (forecast) payback date. The computation is `utils/payback.ts`.
 *
 * Until every required input is there it shows a checklist instead of numbers, so a fresh
 * widget says what to enter rather than "0 %". Plausibility hints (production below export,
 * a price in cent) are shown under the numbers with what to do about them.
 *
 * Layouts: default (bar, amount, date), card (adds energy, breakdown, return), compact (one row),
 * dial (the progress as a ring, percentage and amount in the middle).
 * Extra values (any datapoint, e.g. CO₂ from the inverter's adapter) and the CO₂ computed from
 * the production are shown under the breakdown in default and card.
 */
import { useCallback, useContext, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
    PiggyBank,
    Check,
    Circle,
    AlertTriangle,
    Euro,
    Wallet,
    CalendarDays,
    Gauge,
    ArrowDownUp,
    TrendingUp,
    type LucideIcon,
} from 'lucide-react';
import type { WidgetConfig, WidgetProps } from '../../types';
import { useDashboardStore } from '../../store/dashboardStore';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { PreviewWidgetsContext } from '../../contexts/PreviewWidgetsContext';
import { getObjectDirect, useIoBroker } from '../../hooks/useIoBroker';
import { useEnergyBalanceValues, type EnergyEntry } from '../../hooks/useEnergyBalanceValues';
import { useDatapoint } from '../../hooks/useDatapoint';
import { NS } from '../../utils/namespace';
import { useConfigStore } from '../../store/configStore';
import { formatNum } from '../../utils/formatValue';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import {
    computePayback,
    counterFactor,
    paybackCounters,
    paybackRequired,
    paybackSeries,
    parseDay,
    type PaybackMissing,
    type PaybackOptions,
    type PaybackResult,
    type PaybackTracked,
    type PaybackWarning,
} from '../../utils/payback';
import {
    HeaderGroup,
    HeaderSlotsInline,
    HeaderSlotsRow2,
    TitleRow,
    useHasHeaderItems,
} from '../layout/HeaderSlotsContext';
import { ListHeaderBox, LIST_TITLE_CLS } from '../layout/ListHeaderBox';
import { PaybackHistoryChart, usePaybackHistory } from './PaybackChart';
import { useFontScale, useScaledPx } from '../../contexts/UiScaleContext';
import { PAYBACK_FONT_DEFS, paybackFontPx, type PaybackFontKey } from '../../utils/paybackFontSizes';
import { useT, type TranslationKey } from '../../i18n';

type TFn = ReturnType<typeof useT>;

export const PAYBACK_SELF_COLOR = '#3b82f6';
export const PAYBACK_EXPORT_COLOR = '#22c55e';

const NEED_KEY: Record<PaybackMissing, TranslationKey> = {
    startDate: 'payback.need.startDate',
    costs: 'payback.need.costs',
    production: 'payback.need.production',
    export: 'payback.need.export',
    price: 'payback.need.price',
    feedIn: 'payback.need.feedIn',
};

/** A value shown under the numbers as it is — CO₂ from the inverter's adapter, a yield today. */
export interface PaybackExtra {
    id: string;
    label?: string;
    datapoint: string;
    /** Unit shown after the value; left out: the datapoint's `common.unit`. */
    unit?: string;
    /** Decimal places; default 0. */
    decimals?: number;
}

/** What a "single value" tile (layout `minimal`) shows. */
export type PaybackShow = 'invested' | 'savings' | 'remaining' | 'perDay' | 'perYear' | 'progress' | 'split';

const SHOW_ICON: Record<PaybackShow, LucideIcon> = {
    invested: Euro,
    savings: Wallet,
    remaining: Euro,
    perDay: CalendarDays,
    perYear: TrendingUp,
    progress: Gauge,
    split: ArrowDownUp,
};

/** Options that stay the tile's own when it reads another widget's settings (`sourceWidget`). */
const DISPLAY_KEYS = [
    'showDate',
    'showBreakdown',
    'showEnergy',
    'showReturn',
    'showWarnings',
    'showTitle',
    'showIcon',
    'icon',
    'titleAlign',
    'headerDivider',
    'show',
    'sourceWidget',
    ...PAYBACK_FONT_DEFS.map((d) => d.key),
] as const;

/**
 * The options a widget computes with: its own, or — with `sourceWidget` — those of that
 * widget with its own display options on top, so the details of the system are entered once
 * and several tiles show them. Found in the page assistant's preview, the tabs, the groups.
 */
export function usePaybackSource(own: PaybackWidgetOptions): {
    options: PaybackWidgetOptions;
    sourceId: string | undefined;
    missingSource: boolean;
} {
    const id = own.sourceWidget?.trim() || undefined;
    const preview = useContext(PreviewWidgetsContext);
    const fromPreview = id ? preview?.get(id) : undefined;
    const fromTabs = useDashboardStore(
        useCallback(
            (s) => {
                if (!id || fromPreview) return undefined;
                for (const l of s.layouts)
                    for (const sec of l.sections ?? [])
                        for (const tab of sec.tabs ?? []) {
                            const w = tab.widgets?.find((x) => x.id === id);
                            if (w) return w;
                        }
                return undefined;
            },
            [id, fromPreview],
        ),
    );
    const fromGroups = useGroupDefsStore(
        useCallback(
            (s) => {
                if (!id || fromPreview || fromTabs) return undefined;
                for (const list of Object.values(s.defs)) {
                    const w = list.find((x) => x.id === id);
                    if (w) return w;
                }
                return undefined;
            },
            [id, fromPreview, fromTabs],
        ),
    );
    const src: WidgetConfig | undefined = fromPreview ?? fromTabs ?? fromGroups;
    return useMemo(() => {
        if (!id) return { options: own, sourceId: undefined, missingSource: false };
        if (!src || src.type !== 'payback') return { options: own, sourceId: id, missingSource: true };
        const mine: Record<string, unknown> = {};
        for (const k of DISPLAY_KEYS) if (own[k] !== undefined) mine[k] = own[k];
        if (own.extras?.length) mine.extras = own.extras;
        const base = { ...(src.options as Record<string, unknown>) };
        delete base.sourceWidget;
        return { options: { ...base, ...mine } as PaybackWidgetOptions, sourceId: id, missingSource: false };
    }, [id, src, own]);
}

/** Display options on top of the computation's inputs. */
export interface PaybackWidgetOptions extends PaybackOptions {
    /**
     * Id of another Amortisation widget whose details (dates, costs, counters, prices) this
     * one shows; its own options then only say how. The page assistant links its tiles so.
     */
    sourceWidget?: string;
    /** Layout `minimal` (single value): which number. Default `savings`. */
    show?: PaybackShow;
    /** Extra values under the numbers (default and card layout). */
    extras?: PaybackExtra[];
    /** Show the payback date line. Default true. */
    showDate?: boolean;
    /** Show self consumption and feed-in separately (bar segments + legend). Default true. */
    showBreakdown?: boolean;
    /** Show the energy in kWh (card layout). Default true. */
    showEnergy?: boolean;
    /** Show the return per year (card layout). Default true. */
    showReturn?: boolean;
    /** Show plausibility hints under the numbers. Default true. */
    showWarnings?: boolean;
    showTitle?: boolean;
    showIcon?: boolean;
    icon?: string;
    titleAlign?: string;
    headerDivider?: boolean;
    /** Own font size of the percentage in px (default, card, compact, dial). Empty = the layout's. */
    percentFontSize?: number;
    /** Own font size of the main amount (saved so far; the single value of minimal) in px. */
    valueFontSize?: number;
    /** Own font size of the "of X €" total line in px (default, card, dial). */
    totalFontSize?: number;
    /** Own font size of the payback date line in px (default, card, compact, dial, history). */
    dateFontSize?: number;
    /** Own font size of the detail rows (breakdown, energy, return, extras) in px (default, card). */
    detailFontSize?: number;
    /** Own font size of the labels and the foot line of minimal in px. */
    labelFontSize?: number;
}

/** Inline font size for an own px size (scaled by the font scale); nothing without one. */
function fontCss(px: number | undefined, lineHeight = 1.25): CSSProperties {
    return px ? { fontSize: `calc(${px}px * var(--font-scale, 1))`, lineHeight } : {};
}

/** px per viewBox unit of the dial's svg, measured; 0 until it is laid out. */
function useSvgUnitPx(node: SVGSVGElement | null, vbW: number, vbH: number): number {
    const [unit, setUnit] = useState(0);
    useEffect(() => {
        if (!node) return;
        const measure = () => {
            const r = node.getBoundingClientRect();
            const next = r.width > 0 && r.height > 0 ? Math.min(r.width / vbW, r.height / vbH) : 0;
            setUnit((prev) => (Math.abs(prev - next) < 0.001 ? prev : next));
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(node);
        return () => ro.disconnect();
    }, [node, vbW, vbH]);
    return unit;
}

/** The text of a plausibility hint. */
export function paybackWarningText(w: PaybackWarning, t: TFn, price: number | null, feedIn: number | null): string {
    switch (w.code) {
        case 'selfNegative':
            return t('payback.warn.selfNegative');
        case 'selfLow':
            return t('payback.warn.selfLow', { pct: formatNum(w.share * 100, 1) });
        case 'priceCent':
            return w.which === 'price'
                ? t('payback.warn.priceCent', { value: formatNum(price ?? 0, 2) })
                : t('payback.warn.feedInCent', { value: formatNum(feedIn ?? 0, 2) });
        case 'feedInAbovePrice':
            return t('payback.warn.feedInAbovePrice');
        case 'unitUnknown':
            return t('payback.warn.unitUnknown', { labels: w.labels.join(', ') });
        case 'noValue':
            return t('payback.warn.noValue', { labels: w.labels.join(', ') });
        case 'startFuture':
            return t('payback.warn.startFuture');
        case 'uncertain':
            return t('payback.warn.uncertain');
        case 'never':
            return t('payback.warn.never');
        case 'periodsByDays':
            return t('payback.warn.periodsByDays');
        case 'periodInvalid':
            return t('payback.warn.periodInvalid');
    }
}

/** The adapter's recording of this widget (`track`), from `payback.<widgetId>.tracked`. */
function useTracked(widgetId: string | undefined, on: boolean): PaybackTracked | null {
    const { value } = useDatapoint(on && widgetId ? `${NS}.payback.${widgetId}.tracked` : '');
    return useMemo(() => {
        if (typeof value !== 'string' || !value) return null;
        try {
            const t = JSON.parse(value) as PaybackTracked;
            return typeof t?.since === 'number' ? t : null;
        } catch {
            return null;
        }
    }, [value]);
}

/**
 * Reads the counters and price datapoints of `o` and computes the payback. Shared by the
 * widget and its editor (the editor's checklist shows the same hints). `widgetId` finds the
 * adapter's recording when the widget records (`track`).
 */
export function usePayback(
    o: PaybackOptions,
    widgetId?: string,
): PaybackResult & { loading: boolean; readings: Record<string, number | null>; now: number } {
    const { connected, subscribe } = useIoBroker();
    const tracked = useTracked(widgetId, o.track === true);
    const counters = useMemo(() => paybackCounters(o), [o]);
    const dpKey = counters.map((c) => `${c.id}=${c.datapoint}:${c.unit ?? 'auto'}`).join('|');

    // Each counter's factor to kWh: its own unit setting, else the datapoint's common.unit.
    const [units, setUnits] = useState<Record<string, string | undefined>>({});
    useEffect(() => {
        let alive = true;
        const ids = [...new Set(counters.map((c) => c.datapoint))].filter((id) => !id.includes('{{'));
        Promise.all(ids.map((id) => getObjectDirect(id).catch(() => null))).then((objs) => {
            if (!alive) return;
            const next: Record<string, string | undefined> = {};
            objs.forEach((obj, i) => {
                next[ids[i]] = (obj?.common as { unit?: string } | undefined)?.unit;
            });
            setUnits(next);
        });
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dpKey, connected]);

    const entries: EnergyEntry[] = useMemo(() => {
        const list: EnergyEntry[] = counters.map((c) => ({
            id: `c:${c.id}`,
            datapointId: c.datapoint,
            aggregate: 'last',
            valueFactor: counterFactor(c, units[c.datapoint]).factor,
        }));
        if (o.priceDp?.trim()) list.push({ id: 'price', datapointId: o.priceDp.trim(), aggregate: 'last' });
        if (o.feedInDp?.trim()) list.push({ id: 'feedIn', datapointId: o.feedInDp.trim(), aggregate: 'last' });
        return list;
    }, [counters, units, o.priceDp, o.feedInDp]);
    const values = useEnergyBalanceValues(entries, '24h', connected, subscribe);

    // Once a minute, so the forecast and "years since the start" move on.
    const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
    useEffect(() => {
        const id = globalThis.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 60_000);
        return () => clearInterval(id);
    }, []);

    return useMemo(() => {
        const readings: Record<string, number | null> = {};
        let loading = false;
        for (const c of counters) {
            const r = values.get(`c:${c.id}`);
            readings[c.id] = r?.value ?? null;
            if (!r || r.loading) loading = true;
        }
        const unknownUnits = counters
            .filter((c) => c.datapoint in units && !counterFactor(c, units[c.datapoint]).known)
            .map((c) => c.id);
        const result = computePayback({
            options: o,
            readings,
            unknownUnits,
            priceFromDp: o.priceDp?.trim() ? (values.get('price')?.value ?? null) : undefined,
            feedInFromDp: o.feedInDp?.trim() ? (values.get('feedIn')?.value ?? null) : undefined,
            tracked,
            now: minute * 60_000,
        });
        return { ...result, loading, readings, now: minute * 60_000 };
    }, [counters, values, units, o, minute, tracked]);
}

/** The extra values, read as they are: label and formatted text with unit. */
function usePaybackExtras(list: PaybackExtra[] | undefined): { id: string; label: string; text: string }[] {
    const { connected, subscribe } = useIoBroker();
    const extras = useMemo(() => (list ?? []).filter((x) => x.datapoint?.trim()), [list]);
    const key = extras.map((x) => x.datapoint).join('|');
    const [units, setUnits] = useState<Record<string, string | undefined>>({});
    useEffect(() => {
        let alive = true;
        const ids = [...new Set(extras.map((x) => x.datapoint.trim()))].filter((id) => !id.includes('{{'));
        Promise.all(ids.map((id) => getObjectDirect(id).catch(() => null))).then((objs) => {
            if (!alive) return;
            const next: Record<string, string | undefined> = {};
            objs.forEach((obj, i) => {
                next[ids[i]] = (obj?.common as { unit?: string } | undefined)?.unit;
            });
            setUnits(next);
        });
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, connected]);
    const entries: EnergyEntry[] = useMemo(
        () => extras.map((x) => ({ id: `x:${x.id}`, datapointId: x.datapoint.trim(), aggregate: 'last' })),
        [extras],
    );
    const values = useEnergyBalanceValues(entries, '24h', connected, subscribe);
    return extras.map((x) => {
        const v = values.get(`x:${x.id}`)?.value;
        const unit = x.unit?.trim() || units[x.datapoint.trim()] || '';
        const text = typeof v === 'number' ? `${formatNum(v, x.decimals ?? 0)}${unit ? ` ${unit}` : ''}` : '–';
        return { id: x.id, label: x.label?.trim() || x.datapoint.split('.').pop() || '', text };
    });
}

/** The checklist of required inputs: done ones ticked, missing ones open. */
export function PaybackChecklist({
    missing,
    required,
    compact,
}: {
    missing: PaybackMissing[];
    /** The inputs this widget needs (`paybackRequired`). */
    required: PaybackMissing[];
    compact?: boolean;
}) {
    const t = useT();
    return (
        <ul className={compact ? 'space-y-0.5' : 'space-y-1'} data-aura-payback-checklist>
            {required.map((need) => {
                const open = missing.includes(need);
                return (
                    <li
                        key={need}
                        className="flex items-center gap-1.5 text-xs"
                        data-aura-payback-need={need}
                        data-open={open ? 'true' : 'false'}
                        style={{ color: open ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                    >
                        {open ? (
                            <Circle size={12} style={{ color: 'var(--accent-orange, #f59e0b)', flexShrink: 0 }} />
                        ) : (
                            <Check size={12} style={{ color: 'var(--accent-green, #22c55e)', flexShrink: 0 }} />
                        )}
                        <span className={open ? '' : 'line-through opacity-70'}>{t(NEED_KEY[need])}</span>
                    </li>
                );
            })}
        </ul>
    );
}

function ProgressBar({ r, breakdown, height }: { r: PaybackResult; breakdown: boolean; height: number }) {
    const filled = Math.max(0, Math.min(1, r.progress ?? 0));
    const gross = (r.selfValue ?? 0) + (r.exportValue ?? 0);
    const selfPart = breakdown && gross > 0 ? (r.selfValue ?? 0) / gross : 1;
    const base: CSSProperties = { height: '100%', transition: 'width 0.4s ease' };
    return (
        <div
            className="w-full rounded-full overflow-hidden flex"
            style={{ height, background: 'var(--app-border)' }}
            data-aura-payback-bar
        >
            {r.paidBack ? (
                <div style={{ ...base, width: '100%', background: 'var(--accent-green, #22c55e)' }} />
            ) : breakdown ? (
                <>
                    <div style={{ ...base, width: `${filled * selfPart * 100}%`, background: PAYBACK_SELF_COLOR }} />
                    <div
                        style={{
                            ...base,
                            width: `${filled * (1 - selfPart) * 100}%`,
                            background: PAYBACK_EXPORT_COLOR,
                        }}
                    />
                </>
            ) : (
                <div style={{ ...base, width: `${filled * 100}%`, background: 'var(--accent)' }} />
            )}
        </div>
    );
}

/** "in about 4 years" / "in about 7 months" from now to `date`. */
function relativeText(date: number, t: TFn): string {
    const months = Math.max(0, Math.round((date - Date.now()) / (30.44 * 86_400_000)));
    if (months < 1) return t('payback.soon');
    if (months < 18) return t('payback.inMonths', { n: months });
    return t('payback.inYears', { n: formatNum(months / 12, months < 60 ? 1 : 0) });
}

export function PaybackWidget({ config }: WidgetProps) {
    const own = (config.options ?? {}) as unknown as PaybackWidgetOptions;
    const { options: o, sourceId, missingSource } = usePaybackSource(own);
    const t = useT();
    const layout = config.layout ?? 'default';
    const lang = useConfigStore((s) => s.frontend.language) ?? 'de';
    const locale = lang === 'en' ? 'en-GB' : 'de-DE';
    const r = usePayback(o, sourceId ?? config.id);
    const hist = usePaybackHistory(o, layout === 'history');
    const series = useMemo(
        () => (layout === 'history' ? paybackSeries(o, r, r.readings, hist.history, r.now) : null),
        [layout, o, r, hist.history],
    );

    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const showDate = o.showDate !== false;
    const showBreakdown = o.showBreakdown !== false;
    const showEnergy = o.showEnergy !== false;
    const showReturn = o.showReturn !== false;
    const showWarnings = o.showWarnings !== false;
    const titleAlign = o.titleAlign ?? 'left';
    const iconSize = useScaledPx(20);
    const WidgetIcon = getWidgetIcon(o.icon, PiggyBank);
    const hasHeaderItems = useHasHeaderItems();
    const cur = o.currency?.trim() || '€';
    const money = (v: number | null) => (v === null ? '–' : `${formatNum(v, 0)} ${cur}`);
    const kwh = (v: number | null) => (v === null ? '–' : `${formatNum(v, 0)} kWh`);
    const pct = r.progress === null ? '–' : `${formatNum(Math.max(0, r.progress) * 100, 0)} %`;
    const dateText = (d: number) => new Date(d).toLocaleDateString(locale, { month: 'long', year: 'numeric' });

    const dateLine = !r.ready
        ? ''
        : r.paidBack && r.paybackDate !== null
          ? t('payback.paidBackSince', { date: dateText(r.paybackDate) })
          : r.paybackDate !== null
            ? `${t('payback.paidBackExpected', { date: dateText(r.paybackDate) })} · ${relativeText(r.paybackDate, t)}`
            : t('payback.notForeseeable');

    // Hints worth showing next to numbers: "uncertain" and "never" are in the date line already.
    // "periodsByDays" is how earlier prices work, said once in the editor, not on the dashboard.
    const hints = r.warnings.filter(
        (w) => w.code !== 'never' && w.code !== 'periodsByDays' && (r.ready || w.code !== 'uncertain'),
    );
    const paysFeedIn = (o.feedInMode ?? 'tariff') === 'tariff';
    const extras = usePaybackExtras(o.extras);
    const fpx = (k: PaybackFontKey) => paybackFontPx(o[k]);
    const fontScale = useFontScale();
    const [ringEl, setRingEl] = useState<SVGSVGElement | null>(null);
    const unitPx = useSvgUnitPx(ringEl, 100, 92);
    /** A dial text's size in viewBox units: the own px size converted, else the drawn default. */
    const ringFont = (k: PaybackFontKey, def: number) => {
        const px = fpx(k);
        return px && unitPx > 0 ? (px * fontScale) / unitPx : def;
    };

    const header = (
        <ListHeaderBox divider={o.headerDivider !== false} show={showTitle || showIcon || hasHeaderItems}>
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-1 shrink-0 min-w-0">
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                            />
                        )}
                        {showTitle && (
                            <p
                                className={LIST_TITLE_CLS}
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as CSSProperties['textAlign'],
                                }}
                            >
                                {config.title}
                            </p>
                        )}
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                <HeaderSlotsRow2 />
            </HeaderGroup>
        </ListHeaderBox>
    );

    // ── Single value: one number of the computation as a tile (page assistant: the top row) ──
    if (layout === 'minimal') {
        const show = o.show ?? 'savings';
        const ShowIcon = getWidgetIcon(o.icon, SHOW_ICON[show]);
        const dayText = (d: number | null) =>
            d === null
                ? '–'
                : new Date(d).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
        const money2 = (v: number | null) => (v === null ? '–' : `${formatNum(v, 2)} ${cur}`);
        const startMs = parseDay(o.startDate);
        const days = r.years === null ? null : Math.round(r.years * 365.25);
        let big = '–';
        let foot: [string, string] | null = null;
        if (show === 'invested') {
            // Known from the cost items alone, also while counters are still missing.
            big = money(r.invested);
            foot = [t('payback.kpi.start'), dayText(startMs)];
        } else if (r.ready) {
            if (show === 'savings') {
                big = money(r.savings);
                foot = [t('payback.kpi.progress'), pct];
            } else if (show === 'remaining') {
                big = money(r.remaining);
                foot = [t('payback.kpi.breakeven'), r.paidBack ? t('payback.kpi.paid') : dayText(r.paybackDate)];
            } else if (show === 'perDay') {
                big = money2(r.perYear === null ? null : r.perYear / 365.25);
                foot = [t('payback.kpi.basis'), days === null ? '–' : t('payback.kpi.days', { n: days })];
            } else if (show === 'perYear') {
                big = money(r.perYear);
                foot = [t('payback.kpi.return'), r.returnPct === null ? '–' : `${formatNum(r.returnPct, 1)} %`];
            } else if (show === 'progress') {
                big = pct;
                foot = [t('payback.kpi.breakeven'), r.paidBack ? t('payback.kpi.paid') : dayText(r.paybackDate)];
            }
        }
        return (
            <div
                className="aura-widget-row flex flex-col h-full min-h-0"
                data-aura-payback="value"
                data-aura-payback-show={show}
            >
                {(showTitle || showIcon) && (
                    <div className="flex items-center gap-1.5 min-w-0">
                        {showIcon && (
                            <ShowIcon size={iconSize} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                        )}
                        {showTitle && (
                            <span className="text-sm font-semibold truncate" style={{ color: 'var(--text-secondary)' }}>
                                {config.title}
                            </span>
                        )}
                    </div>
                )}
                {missingSource ? (
                    <p className="flex-1 flex items-center text-xs" style={{ color: 'var(--accent-orange, #f59e0b)' }}>
                        {t('payback.sourceMissing')}
                    </p>
                ) : r.missing.length ? (
                    <p className="flex-1 flex items-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('payback.setup.short', { n: r.missing.length })}
                    </p>
                ) : show === 'split' ? (
                    <div className="flex-1 min-h-0 grid grid-cols-2 gap-2 items-end pb-1">
                        <div className="min-w-0">
                            <p
                                className="text-xs font-medium"
                                style={{ color: 'var(--text-secondary)', ...fontCss(fpx('labelFontSize')) }}
                            >
                                {t('payback.kpi.saving')}
                            </p>
                            <p
                                className="text-xl font-semibold tabular-nums truncate"
                                style={{ color: 'var(--text-primary)', ...fontCss(fpx('valueFontSize')) }}
                                data-aura-payback-value
                            >
                                {r.ready ? money2(r.selfValue) : '–'}
                            </p>
                        </div>
                        <div className="min-w-0">
                            <p
                                className="text-xs font-medium"
                                style={{ color: 'var(--text-secondary)', ...fontCss(fpx('labelFontSize')) }}
                            >
                                {paysFeedIn ? t('payback.kpi.feedIn') : t('payback.produced')}
                            </p>
                            <p
                                className="text-xl font-semibold tabular-nums truncate"
                                style={{ color: 'var(--text-primary)', ...fontCss(fpx('valueFontSize')) }}
                            >
                                {!r.ready ? '–' : paysFeedIn ? money2(r.exportValue) : kwh(r.producedKwh)}
                            </p>
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="flex-1 min-h-0 flex items-center">
                            <span
                                className="text-3xl font-bold tabular-nums leading-none truncate"
                                style={{
                                    color:
                                        show === 'progress' && r.paidBack
                                            ? 'var(--accent-green, #22c55e)'
                                            : 'var(--text-primary)',
                                    ...fontCss(fpx('valueFontSize'), 1),
                                }}
                                data-aura-payback-value
                            >
                                {big}
                            </span>
                        </div>
                        {show === 'savings' && r.ready && (
                            <div className="mb-1.5">
                                <ProgressBar r={r} breakdown={false} height={6} />
                            </div>
                        )}
                        {foot && (
                            <div
                                className="flex items-center justify-between gap-2 text-xs"
                                style={{ color: 'var(--text-secondary)', ...fontCss(fpx('labelFontSize')) }}
                            >
                                <span className="truncate">{foot[0]}</span>
                                <span className="tabular-nums shrink-0">{foot[1]}</span>
                            </div>
                        )}
                    </>
                )}
            </div>
        );
    }

    // ── Not set up yet: what to enter, nothing else ─────────────────────────
    if (r.missing.length) {
        if (layout === 'compact') {
            return (
                <div className="aura-widget-row flex items-center gap-2 h-full min-w-0" data-aura-payback="setup">
                    {showIcon && (
                        <WidgetIcon size={iconSize} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                    )}
                    <span className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t('payback.setup.short', { n: r.missing.length })}
                    </span>
                </div>
            );
        }
        return (
            <div className="aura-widget-row flex flex-col h-full min-h-0" data-aura-payback="setup">
                {header}
                <div className="flex-1 min-h-0 overflow-hidden flex flex-col gap-1.5 pt-1">
                    <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                        {t('payback.setup.title')}
                    </p>
                    <PaybackChecklist missing={r.missing} required={paybackRequired(o)} />
                    <p className="text-[11px] mt-auto" style={{ color: 'var(--text-secondary)' }}>
                        {t('payback.setup.hintEdit')}
                    </p>
                </div>
            </div>
        );
    }

    const warningBlock =
        showWarnings && hints.length > 0 ? (
            <div
                className="flex items-start gap-1 text-[11px] leading-snug"
                style={{ color: 'var(--accent-orange, #f59e0b)' }}
            >
                <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 1 }} />
                <span data-aura-payback-warning={hints[0].code}>
                    {paybackWarningText(hints[0], t, r.price, r.feedIn)}
                    {hints.length > 1 ? ` (+${hints.length - 1})` : ''}
                </span>
            </div>
        ) : null;

    // ── History: the savings over the years, the investment, the forecast ──
    if (layout === 'history') {
        const notReady = r.warnings.find((w) => w.code === 'startFuture' || w.code === 'noValue');
        const estimated = series !== null && !hist.loading && series.fromHistory.length < paybackCounters(o).length;
        return (
            <div className="aura-widget-row flex flex-col h-full min-h-0" data-aura-payback="history">
                {header}
                {!r.ready || !series ? (
                    <div
                        className="flex-1 flex items-center justify-center text-xs"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        {notReady ? paybackWarningText(notReady, t, r.price, r.feedIn) : t('payback.waiting')}
                    </div>
                ) : (
                    <>
                        <PaybackHistoryChart series={series} currency={cur} locale={locale} now={r.now} />
                        {(showDate || estimated) && (
                            <div
                                className="flex items-center gap-2 text-xs pt-1 min-w-0"
                                style={{ color: 'var(--text-secondary)', ...fontCss(fpx('dateFontSize')) }}
                            >
                                {showDate && (
                                    <span className="truncate" data-aura-payback-date>
                                        {dateLine}
                                    </span>
                                )}
                                {estimated && (
                                    <span
                                        className="ml-auto shrink-0"
                                        title={t('payback.chart.estimatedHint')}
                                        data-aura-payback-chart-estimated
                                    >
                                        {t('payback.chart.estimated')}
                                    </span>
                                )}
                            </div>
                        )}
                        {warningBlock}
                    </>
                )}
            </div>
        );
    }

    // ── Dial: the progress as a ring, the amount in the middle ──────────────
    if (layout === 'dial') {
        const breakdown = showBreakdown && paysFeedIn;
        const filled = r.ready ? Math.max(0, Math.min(1, r.progress ?? 0)) : 0;
        const gross = (r.selfValue ?? 0) + (r.exportValue ?? 0);
        const selfPart = breakdown && gross > 0 ? (r.selfValue ?? 0) / gross : 1;
        // A 270° arc, open at the bottom; pathLength 100 makes the dash maths percentages.
        const SWEEP = 75;
        const arc = 'M 22.5 77.5 A 39 39 0 1 1 77.5 77.5';
        const seg = (from: number, len: number, color: string, key: string) =>
            len > 0 ? (
                <path
                    key={key}
                    d={arc}
                    pathLength={SWEEP}
                    fill="none"
                    stroke={color}
                    strokeWidth={9}
                    strokeLinecap="butt"
                    strokeDasharray={`0 ${from} ${len} ${SWEEP}`}
                    style={{ transition: 'stroke-dasharray 0.4s ease' }}
                />
            ) : null;
        const done = filled * SWEEP;
        const shortDate =
            r.ready && r.paybackDate !== null
                ? new Date(r.paybackDate).toLocaleDateString(locale, { month: '2-digit', year: 'numeric' })
                : null;
        return (
            <div className="aura-widget-row flex flex-col h-full min-h-0" data-aura-payback="dial">
                {header}
                <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-1 pt-1">
                    <svg
                        ref={setRingEl}
                        viewBox="0 0 100 92"
                        className="flex-1 min-h-0 w-full"
                        preserveAspectRatio="xMidYMid meet"
                        data-aura-payback-ring
                    >
                        <path
                            d={arc}
                            pathLength={SWEEP}
                            fill="none"
                            stroke="var(--app-border)"
                            strokeWidth={9}
                            strokeLinecap="butt"
                        />
                        {r.paidBack
                            ? seg(0, SWEEP, 'var(--accent-green, #22c55e)', 'all')
                            : breakdown
                              ? [
                                    seg(0, done * selfPart, PAYBACK_SELF_COLOR, 'self'),
                                    seg(done * selfPart, done * (1 - selfPart), PAYBACK_EXPORT_COLOR, 'export'),
                                ]
                              : seg(0, done, 'var(--accent)', 'all')}
                        <text
                            x={50}
                            y={50}
                            textAnchor="middle"
                            fontSize={ringFont('percentFontSize', 17)}
                            fontWeight={600}
                            fill={r.paidBack ? 'var(--accent-green, #22c55e)' : 'var(--text-primary)'}
                            data-aura-payback-savings
                        >
                            {r.ready ? pct : '…'}
                        </text>
                        <text
                            x={50}
                            y={63}
                            textAnchor="middle"
                            fontSize={ringFont('valueFontSize', 7.5)}
                            fill="var(--text-secondary)"
                        >
                            {r.ready ? money(r.savings) : ''}
                        </text>
                        <text
                            x={50}
                            y={72}
                            textAnchor="middle"
                            fontSize={ringFont('totalFontSize', 5.5)}
                            fill="var(--text-secondary)"
                        >
                            {r.ready ? t('payback.ofTotal', { total: money(r.invested) }) : ''}
                        </text>
                        {showDate && (
                            <text
                                x={50}
                                y={90}
                                textAnchor="middle"
                                fontSize={ringFont('dateFontSize', 6.5)}
                                fill="var(--text-secondary)"
                                data-aura-payback-date
                            >
                                {!r.ready
                                    ? t('payback.waiting')
                                    : r.paidBack
                                      ? t('payback.dialPaid', { date: shortDate ?? '' })
                                      : shortDate
                                        ? t('payback.dialExpected', { date: shortDate })
                                        : t('payback.notForeseeable')}
                            </text>
                        )}
                    </svg>
                    {warningBlock}
                </div>
            </div>
        );
    }

    // ── Compact: one row ─────────────────────────────────────────────────────
    if (layout === 'compact') {
        return (
            <div
                className="aura-widget-row flex items-center gap-2 h-full min-w-0"
                data-aura-payback="compact"
                title={dateLine}
            >
                {showIcon && <WidgetIcon size={iconSize} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />}
                {showTitle && config.title && (
                    <span className="text-xs truncate shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {config.title}
                    </span>
                )}
                <div className="flex-1 min-w-[40px]">
                    <ProgressBar r={r} breakdown={showBreakdown && paysFeedIn} height={8} />
                </div>
                <span
                    className="text-sm font-semibold tabular-nums shrink-0"
                    style={{ color: 'var(--text-primary)', ...fontCss(fpx('percentFontSize')) }}
                >
                    {r.ready ? pct : '…'}
                </span>
                {showDate && r.ready && r.paybackDate !== null && (
                    <span
                        className="text-xs tabular-nums shrink-0"
                        style={{ color: 'var(--text-secondary)', ...fontCss(fpx('dateFontSize')) }}
                    >
                        {new Date(r.paybackDate).getFullYear()}
                    </span>
                )}
            </div>
        );
    }

    const card = layout === 'card';
    return (
        <div className="aura-widget-row flex flex-col h-full min-h-0" data-aura-payback={card ? 'card' : 'default'}>
            {header}
            {!r.ready ? (
                <div
                    className="flex-1 flex items-center justify-center text-xs"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    {r.warnings.some((w) => w.code === 'startFuture' || w.code === 'noValue')
                        ? paybackWarningText(
                              r.warnings.find((w) => w.code === 'startFuture' || w.code === 'noValue')!,
                              t,
                              r.price,
                              r.feedIn,
                          )
                        : t('payback.waiting')}
                </div>
            ) : (
                <div className="flex-1 min-h-0 overflow-hidden flex flex-col gap-1.5 pt-1">
                    <div className="flex items-baseline gap-2 min-w-0">
                        <span
                            className="text-2xl font-semibold tabular-nums leading-none"
                            style={{ color: 'var(--text-primary)', ...fontCss(fpx('valueFontSize'), 1) }}
                            data-aura-payback-savings
                        >
                            {money(r.savings)}
                        </span>
                        <span
                            className="text-xs truncate"
                            style={{ color: 'var(--text-secondary)', ...fontCss(fpx('totalFontSize')) }}
                        >
                            {t('payback.ofInvested', { total: money(r.invested) })}
                        </span>
                        <span
                            className="ml-auto text-sm font-semibold tabular-nums"
                            style={{
                                color: r.paidBack ? 'var(--accent-green, #22c55e)' : 'var(--text-primary)',
                                ...fontCss(fpx('percentFontSize')),
                            }}
                        >
                            {pct}
                        </span>
                    </div>
                    <ProgressBar r={r} breakdown={showBreakdown && paysFeedIn} height={card ? 12 : 10} />
                    {showDate && (
                        <p
                            className="text-xs truncate"
                            style={{ color: 'var(--text-secondary)', ...fontCss(fpx('dateFontSize')) }}
                            data-aura-payback-date
                        >
                            {dateLine}
                            {r.warnings.some((w) => w.code === 'uncertain') ? ` (${t('payback.uncertainShort')})` : ''}
                        </p>
                    )}
                    {showBreakdown && (
                        <div
                            className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)', ...fontCss(fpx('detailFontSize')) }}
                        >
                            <LegendItem
                                color={PAYBACK_SELF_COLOR}
                                label={t('payback.selfUse')}
                                value={money(r.selfValue)}
                                sub={card && showEnergy ? kwh(r.selfKwh) : undefined}
                            />
                            {paysFeedIn && (
                                <LegendItem
                                    color={PAYBACK_EXPORT_COLOR}
                                    label={t('payback.feedInLabel')}
                                    value={money(r.exportValue)}
                                    sub={card && showEnergy ? kwh(r.exportedKwh) : undefined}
                                />
                            )}
                            {r.systemUseCost !== null && (
                                <span data-aura-payback-system-use>
                                    {t('payback.systemUse')} −{money(r.systemUseCost)}
                                    {card && showEnergy ? ` · ${kwh(r.systemUseKwh)}` : ''}
                                </span>
                            )}
                            {(r.runningCosts ?? 0) > 0 && (
                                <span>
                                    {t('payback.runningCosts')} −{money(r.runningCosts)}
                                </span>
                            )}
                        </div>
                    )}
                    {card && (
                        <div
                            className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)', ...fontCss(fpx('detailFontSize')) }}
                        >
                            {showEnergy && (
                                <span>
                                    {t('payback.produced')} {kwh(r.producedKwh)}
                                    {r.selfShare !== null && r.selfShare >= 0
                                        ? ` · ${t('payback.selfShare', { pct: formatNum(r.selfShare * 100, 0) })}`
                                        : ''}
                                </span>
                            )}
                            {showReturn && r.perYear !== null && (
                                <span>
                                    {t('payback.perYear', { value: money(r.perYear) })}
                                    {r.returnPct !== null
                                        ? ` · ${t('payback.return', { pct: formatNum(r.returnPct, 1) })}`
                                        : ''}
                                </span>
                            )}
                            {!r.paidBack && (r.remaining ?? 0) > 0 && (
                                <span>{t('payback.remaining', { value: money(r.remaining) })}</span>
                            )}
                        </div>
                    )}
                    {(r.co2Kg !== null || extras.length > 0) && (
                        <div
                            className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)', ...fontCss(fpx('detailFontSize')) }}
                            data-aura-payback-extras
                        >
                            {r.co2Kg !== null && (
                                <span data-aura-payback-co2>
                                    {t('payback.co2')}{' '}
                                    <span style={{ color: 'var(--text-primary)' }}>
                                        {r.co2Kg >= 1000
                                            ? `${formatNum(r.co2Kg / 1000, r.co2Kg >= 100_000 ? 0 : 1)} t`
                                            : `${formatNum(r.co2Kg, 0)} kg`}
                                    </span>
                                </span>
                            )}
                            {extras.map((x) => (
                                <span key={x.id} data-aura-payback-extra={x.id}>
                                    {x.label} <span style={{ color: 'var(--text-primary)' }}>{x.text}</span>
                                </span>
                            ))}
                        </div>
                    )}
                    {warningBlock}
                </div>
            )}
        </div>
    );
}

function LegendItem({ color, label, value, sub }: { color: string; label: string; value: string; sub?: string }) {
    return (
        <span className="inline-flex items-center gap-1 min-w-0">
            <span
                className="inline-block rounded-full"
                style={{ width: 8, height: 8, background: color, flexShrink: 0 }}
            />
            <span className="truncate">
                {label} <span style={{ color: 'var(--text-primary)' }}>{value}</span>
                {sub ? ` · ${sub}` : ''}
            </span>
        </span>
    );
}
