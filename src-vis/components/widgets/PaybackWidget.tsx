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
 * Layouts: default (bar, amount, date), card (adds energy, breakdown, return), compact (one row).
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { PiggyBank, Check, Circle, AlertTriangle } from 'lucide-react';
import type { WidgetProps } from '../../types';
import { getObjectDirect, useIoBroker } from '../../hooks/useIoBroker';
import { useEnergyBalanceValues, type EnergyEntry } from '../../hooks/useEnergyBalanceValues';
import { useConfigStore } from '../../store/configStore';
import { formatNum } from '../../utils/formatValue';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import {
    PAYBACK_REQUIRED,
    computePayback,
    counterFactor,
    paybackCounters,
    type PaybackMissing,
    type PaybackOptions,
    type PaybackResult,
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
import { useScaledPx } from '../../contexts/UiScaleContext';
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

/** Display options on top of the computation's inputs. */
export interface PaybackWidgetOptions extends PaybackOptions {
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
    }
}

/**
 * Reads the counters and price datapoints of `o` and computes the payback. Shared by the
 * widget and its editor (the editor's checklist shows the same hints).
 */
export function usePayback(o: PaybackOptions): PaybackResult & { loading: boolean } {
    const { connected, subscribe } = useIoBroker();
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
            now: minute * 60_000,
        });
        return { ...result, loading };
    }, [counters, values, units, o, minute]);
}

/** The checklist of required inputs: done ones ticked, missing ones open. */
export function PaybackChecklist({ missing, compact }: { missing: PaybackMissing[]; compact?: boolean }) {
    const t = useT();
    return (
        <ul className={compact ? 'space-y-0.5' : 'space-y-1'} data-aura-payback-checklist>
            {PAYBACK_REQUIRED.map((need) => {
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
    const o = (config.options ?? {}) as unknown as PaybackWidgetOptions;
    const t = useT();
    const layout = config.layout ?? 'default';
    const lang = useConfigStore((s) => s.frontend.language) ?? 'de';
    const locale = lang === 'en' ? 'en-GB' : 'de-DE';
    const r = usePayback(o);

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
    const hints = r.warnings.filter((w) => w.code !== 'never' && (r.ready || w.code !== 'uncertain'));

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
                    <PaybackChecklist missing={r.missing} />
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
                    <ProgressBar r={r} breakdown={showBreakdown} height={8} />
                </div>
                <span className="text-sm font-semibold tabular-nums shrink-0" style={{ color: 'var(--text-primary)' }}>
                    {r.ready ? pct : '…'}
                </span>
                {showDate && r.ready && r.paybackDate !== null && (
                    <span className="text-xs tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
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
                            style={{ color: 'var(--text-primary)' }}
                            data-aura-payback-savings
                        >
                            {money(r.savings)}
                        </span>
                        <span className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                            {t('payback.ofInvested', { total: money(r.invested) })}
                        </span>
                        <span
                            className="ml-auto text-sm font-semibold tabular-nums"
                            style={{ color: r.paidBack ? 'var(--accent-green, #22c55e)' : 'var(--text-primary)' }}
                        >
                            {pct}
                        </span>
                    </div>
                    <ProgressBar r={r} breakdown={showBreakdown} height={card ? 12 : 10} />
                    {showDate && (
                        <p
                            className="text-xs truncate"
                            style={{ color: 'var(--text-secondary)' }}
                            data-aura-payback-date
                        >
                            {dateLine}
                            {r.warnings.some((w) => w.code === 'uncertain') ? ` (${t('payback.uncertainShort')})` : ''}
                        </p>
                    )}
                    {showBreakdown && (
                        <div
                            className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            <LegendItem
                                color={PAYBACK_SELF_COLOR}
                                label={t('payback.selfUse')}
                                value={money(r.selfValue)}
                                sub={card && showEnergy ? kwh(r.selfKwh) : undefined}
                            />
                            <LegendItem
                                color={PAYBACK_EXPORT_COLOR}
                                label={t('payback.feedInLabel')}
                                value={money(r.exportValue)}
                                sub={card && showEnergy ? kwh(r.exportedKwh) : undefined}
                            />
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
                            style={{ color: 'var(--text-secondary)' }}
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
