/**
 * PaybackConfig — settings of the payback widget (#1093).
 *
 * Built so a user knows what to enter: every field says where the number comes from (the
 * commissioning record, the invoice, the electricity bill), required fields that are still
 * empty carry a marker, and each section header counts what is still open. The hints of the
 * computation (production below export, a price in cent) are repeated here with what to do.
 *
 * `PaybackSystemFields` (dates, costs, prices, corrections) is exported on its own: the page
 * assistant asks for the same inputs when it builds the payback page.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Database, Plus, X, AlertTriangle } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { DatapointPicker } from './DatapointPicker';
import { ConfigSection, SubGroup } from './ConfigSection';
import { VisibleFieldsSection } from './VisibleFieldsSection';
import { NS } from '../../utils/namespace';
import { getObjectViewDirect, getStateDirect } from '../../hooks/useIoBroker';
import { evccPayback, evccValueIds, type EvccPaybackResult } from '../../utils/paybackEvcc';
import {
    type PaybackCost,
    type PaybackCounter,
    type PaybackFeedInMode,
    type PaybackMissing,
    type PaybackOptions,
    type PaybackPricePeriod,
    type PaybackUnit,
} from '../../utils/payback';
import {
    paybackWarningText,
    usePayback,
    usePaybackSource,
    type PaybackExtra,
    type PaybackShow,
    type PaybackWidgetOptions,
} from '../widgets/PaybackWidget';
import { useDashboardStore } from '../../store/dashboardStore';

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const labelCls = 'text-[11px] mb-1 flex items-center gap-1';
const labelStyle: CSSProperties = { color: 'var(--text-secondary)' };
const hintCls = 'text-[10px] mt-0.5 leading-snug';
const hintStyle: CSSProperties = { color: 'var(--text-secondary)', opacity: 0.75 };
const UNITS: PaybackUnit[] = ['auto', 'Wh', 'kWh', 'MWh'];

const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Orange dot for a required input that is still empty. */
function OpenMark({ open }: { open: boolean }) {
    const t = useT();
    if (!open) return null;
    return (
        <span
            className="inline-block rounded-full"
            title={t('payback.cfg.required')}
            data-aura-payback-open
            style={{ width: 6, height: 6, background: 'var(--accent-orange, #f59e0b)', flexShrink: 0 }}
        />
    );
}

export function Field({
    label,
    hint,
    open,
    children,
}: {
    /** Left out under a SubGroup that already names the input: the hint then comes first. */
    label?: string;
    hint?: ReactNode;
    open?: boolean;
    children: ReactNode;
}) {
    if (!label) {
        return (
            <div className="space-y-1.5">
                {hint && (
                    <p className={hintCls} style={hintStyle}>
                        {hint}
                    </p>
                )}
                {children}
            </div>
        );
    }
    return (
        <div>
            <label className={labelCls} style={labelStyle}>
                {label}
                <OpenMark open={!!open} />
            </label>
            {children}
            {hint && (
                <p className={hintCls} style={hintStyle}>
                    {hint}
                </p>
            )}
        </div>
    );
}

/** A number field that accepts a decimal comma and keeps what is typed ("0,") while typing. */
export function NumField({
    value,
    onChange,
    placeholder,
    testId,
}: {
    value: number | undefined;
    onChange: (v: number | undefined) => void;
    placeholder?: string;
    testId?: string;
}) {
    const fmt = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? '' : String(v).replace('.', ','));
    const [draft, setDraft] = useState(() => fmt(value));
    useEffect(() => {
        const parsed = parseNum(draft);
        if (parsed !== value) setDraft(fmt(value));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);
    return (
        <input
            type="text"
            inputMode="decimal"
            value={draft}
            placeholder={placeholder}
            data-aura-payback-field={testId}
            onChange={(e) => {
                setDraft(e.target.value);
                onChange(parseNum(e.target.value));
            }}
            className={`${inputCls} tabular-nums`}
            style={inputStyle}
        />
    );
}

function parseNum(text: string): number | undefined {
    const s = text.trim().replace(/\s/g, '');
    if (!s) return undefined;
    // "1.234,56" (German grouping) and "1234.56" both work.
    const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : undefined;
}

function DpInput({
    value,
    onChange,
    onPick,
    placeholder,
    testId,
}: {
    value: string;
    onChange: (v: string) => void;
    onPick: () => void;
    placeholder?: string;
    testId?: string;
}) {
    return (
        <div className="flex gap-1">
            <input
                type="text"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                data-aura-payback-field={testId}
                className={`flex-1 font-mono min-w-0 ${inputCls}`}
                style={inputStyle}
            />
            <button
                type="button"
                onClick={onPick}
                className="px-2 rounded-lg shrink-0"
                style={{
                    background: 'var(--app-bg)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--app-border)',
                }}
            >
                <Database size={13} />
            </button>
        </div>
    );
}

type PickTarget =
    | { kind: 'counter'; slot: 'producers' | 'exportCounter' | 'selfCounter' | 'systemUseCounter'; id: string }
    | { kind: 'price' }
    | { kind: 'feedIn' }
    | { kind: 'extra'; id: string };

const FEED_IN_MODES: PaybackFeedInMode[] = ['tariff', 'none', 'zero'];

/** Buttons side by side, one active. */
function Segmented<T extends string>({
    value,
    options,
    onChange,
    testId,
}: {
    value: T;
    options: { value: T; label: string }[];
    onChange: (v: T) => void;
    testId?: string;
}) {
    return (
        <div className="flex gap-1">
            {options.map((opt) => {
                const active = opt.value === value;
                return (
                    <button
                        key={opt.value}
                        type="button"
                        onClick={() => onChange(opt.value)}
                        data-aura-payback-choice={testId ? `${testId}-${opt.value}` : undefined}
                        data-active={active ? 'true' : 'false'}
                        className="flex-1 text-[10px] leading-tight rounded-lg px-2 py-1"
                        style={{
                            background: active ? 'var(--accent)' : 'var(--app-surface)',
                            color: active ? '#fff' : 'var(--text-primary)',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                        }}
                    >
                        {opt.label}
                    </button>
                );
            })}
        </div>
    );
}

/** One counter: datapoint, unit, reading at the start, optional name. */
function CounterRow({
    counter,
    onChange,
    onRemove,
    onPick,
    placeholder,
    testId,
}: {
    counter: PaybackCounter;
    onChange: (c: PaybackCounter) => void;
    onRemove?: () => void;
    onPick: () => void;
    placeholder: string;
    testId: string;
}) {
    const t = useT();
    return (
        <div
            className="space-y-1.5 rounded-lg p-2"
            style={{ border: '1px solid var(--app-border)' }}
            data-aura-payback-counter={testId}
        >
            <div className="flex gap-1">
                <input
                    type="text"
                    value={counter.label ?? ''}
                    onChange={(e) => onChange({ ...counter, label: e.target.value })}
                    placeholder={t('payback.cfg.counterName')}
                    className={`flex-1 min-w-0 ${inputCls}`}
                    style={inputStyle}
                />
                {onRemove && (
                    <button
                        type="button"
                        onClick={onRemove}
                        title={t('common.delete')}
                        className="px-2 rounded-lg shrink-0"
                        style={{ color: 'var(--text-secondary)', border: '1px solid var(--app-border)' }}
                    >
                        <X size={13} />
                    </button>
                )}
            </div>
            <DpInput
                value={counter.datapoint}
                onChange={(v) => onChange({ ...counter, datapoint: v })}
                onPick={onPick}
                placeholder={placeholder}
                testId={`${testId}-dp`}
            />
            <div className="flex gap-1.5">
                <label className="flex-1 min-w-0">
                    <span className="text-[10px] block mb-0.5" style={labelStyle}>
                        {t('payback.cfg.unit')}
                    </span>
                    <select
                        value={counter.unit ?? 'auto'}
                        onChange={(e) => onChange({ ...counter, unit: e.target.value as PaybackUnit })}
                        className={inputCls}
                        style={inputStyle}
                    >
                        {UNITS.map((u) => (
                            <option key={u} value={u}>
                                {u === 'auto' ? t('payback.cfg.unitAuto') : u}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex-1 min-w-0">
                    <span className="text-[10px] block mb-0.5" style={labelStyle}>
                        {t('payback.cfg.startReading')}
                    </span>
                    <NumField
                        value={counter.startReading}
                        onChange={(v) => onChange({ ...counter, startReading: v })}
                        placeholder="0"
                    />
                </label>
            </div>
        </div>
    );
}

/** Price as a fixed number or from a datapoint (evcc's tariff). */
function PriceField({
    label,
    hint,
    open,
    value,
    dp,
    onValue,
    onDp,
    onPick,
    testId,
    placeholder,
}: {
    label: string;
    hint: string;
    open: boolean;
    value: number | undefined;
    dp: string | undefined;
    onValue: (v: number | undefined) => void;
    onDp: (v: string | undefined) => void;
    onPick: () => void;
    testId: string;
    placeholder: string;
}) {
    const t = useT();
    const fromDp = dp !== undefined;
    return (
        <Field label={label} hint={hint} open={open}>
            <div className="flex gap-1 mb-1">
                {(['fixed', 'dp'] as const).map((mode) => {
                    const active = (mode === 'dp') === fromDp;
                    return (
                        <button
                            key={mode}
                            type="button"
                            onClick={() => onDp(mode === 'dp' ? (dp ?? '') : undefined)}
                            className="flex-1 text-[10px] leading-tight rounded-lg px-2 py-1"
                            style={{
                                background: active ? 'var(--accent)' : 'var(--app-surface)',
                                color: active ? '#fff' : 'var(--text-primary)',
                                border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                            }}
                        >
                            {t(mode === 'dp' ? 'payback.cfg.fromDp' : 'payback.cfg.fixed')}
                        </button>
                    );
                })}
            </div>
            {fromDp ? (
                <DpInput value={dp ?? ''} onChange={(v) => onDp(v)} onPick={onPick} testId={`${testId}-dp`} />
            ) : (
                <NumField value={value} onChange={onValue} placeholder={placeholder} testId={testId} />
            )}
        </Field>
    );
}

/**
 * Startdatum, cost items, running costs, prices and corrections — everything the user has to
 * know about the system rather than pick from ioBroker — and the counter of the system's own
 * draw, which belongs with the corrections. `onPickDp` opens the datapoint picker for a price
 * datapoint or that counter (left out: price only as a number, the counter typed by hand).
 */
export function PaybackSystemFields({
    o,
    set,
    missing,
    onPickDp,
    part,
}: {
    o: PaybackOptions;
    set: (patch: Partial<PaybackOptions>) => void;
    missing: PaybackMissing[];
    onPickDp?: (which: 'price' | 'feedIn' | 'systemUse') => void;
    /** Which group to render; default all three. */
    part?: 'system' | 'prices' | 'corrections' | 'mode';
}) {
    const t = useT();
    const costs = o.costs ?? [];
    const setCost = (id: string, patch: Partial<PaybackCost>) =>
        set({ costs: costs.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

    const system = (
        <SubGroup title={t('payback.cfg.groupSystem')} count={countOpen(missing, ['startDate', 'costs'], t)}>
            <Field
                label={t('payback.cfg.startDate')}
                hint={t('payback.cfg.startDateHint')}
                open={missing.includes('startDate')}
            >
                <input
                    type="date"
                    value={o.startDate ?? ''}
                    onChange={(e) => set({ startDate: e.target.value || undefined })}
                    data-aura-payback-field="startDate"
                    className={inputCls}
                    style={inputStyle}
                />
            </Field>
            <Field label={t('payback.cfg.costs')} hint={t('payback.cfg.costsHint')} open={missing.includes('costs')}>
                <div className="space-y-1.5">
                    {costs.map((c) => (
                        <div key={c.id} className="flex gap-1 items-center" data-aura-payback-cost={c.id}>
                            <input
                                type="text"
                                value={c.label ?? ''}
                                onChange={(e) => setCost(c.id, { label: e.target.value })}
                                placeholder={t('payback.cfg.costLabel')}
                                className={`flex-[3] min-w-0 ${inputCls}`}
                                style={inputStyle}
                            />
                            <input
                                type="date"
                                value={c.date ?? ''}
                                onChange={(e) => setCost(c.id, { date: e.target.value || undefined })}
                                title={t('payback.cfg.costDate')}
                                className={`flex-[3] min-w-0 ${inputCls}`}
                                style={inputStyle}
                            />
                            <div className="flex-[2] min-w-0">
                                <NumField
                                    value={c.amount || undefined}
                                    onChange={(v) => setCost(c.id, { amount: v ?? 0 })}
                                    placeholder={t('payback.cfg.costAmount')}
                                    testId="costAmount"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => set({ costs: costs.filter((x) => x.id !== c.id) })}
                                title={t('common.delete')}
                                className="px-1.5 py-2 rounded-lg shrink-0"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                <X size={13} />
                            </button>
                        </div>
                    ))}
                    <button
                        type="button"
                        onClick={() =>
                            set({
                                costs: [
                                    ...costs,
                                    {
                                        id: newId('c'),
                                        label: costs.length ? '' : t('payback.cfg.costDefaultLabel'),
                                        date: costs.length ? undefined : o.startDate,
                                        amount: 0,
                                    },
                                ],
                            })
                        }
                        data-aura-payback-add="cost"
                        className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg"
                        style={{ color: 'var(--accent)', border: '1px dashed var(--app-border)' }}
                    >
                        <Plus size={12} /> {t('payback.cfg.addCost')}
                    </button>
                </div>
            </Field>
            <Field label={t('payback.cfg.yearlyCosts')} hint={t('payback.cfg.yearlyCostsHint')}>
                <NumField value={o.yearlyCosts} onChange={(v) => set({ yearlyCosts: v })} placeholder="0" />
            </Field>
        </SubGroup>
    );

    const mode = o.feedInMode ?? 'tariff';
    const periods = o.pricePeriods ?? [];
    const setPeriod = (id: string, patch: Partial<PaybackPricePeriod>) =>
        set({ pricePeriods: periods.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

    const modeField = (
        <Field label={t('payback.cfg.feedInMode')} hint={t(`payback.cfg.feedInModeHint.${mode}`)}>
            <Segmented
                value={mode}
                options={FEED_IN_MODES.map((m) => ({ value: m, label: t(`payback.cfg.feedInMode.${m}`) }))}
                onChange={(m) => set({ feedInMode: m === 'tariff' ? undefined : m })}
                testId="feedInMode"
            />
        </Field>
    );

    const prices = (
        <SubGroup title={t('payback.cfg.groupPrices')} count={countOpen(missing, ['price', 'feedIn'], t)}>
            <PriceField
                label={t('payback.cfg.price')}
                hint={t('payback.cfg.priceHint')}
                open={missing.includes('price')}
                value={o.price}
                dp={o.priceDp}
                onValue={(v) => set({ price: v })}
                onDp={(v) => set({ priceDp: v })}
                onPick={() => onPickDp?.('price')}
                testId="price"
                placeholder="0,32"
            />
            {part !== 'prices' && modeField}
            {mode === 'tariff' && (
                <PriceField
                    label={t('payback.cfg.feedIn')}
                    hint={t('payback.cfg.feedInHint')}
                    open={missing.includes('feedIn')}
                    value={o.feedIn}
                    dp={o.feedInDp}
                    onValue={(v) => set({ feedIn: v })}
                    onDp={(v) => set({ feedInDp: v })}
                    onPick={() => onPickDp?.('feedIn')}
                    testId="feedIn"
                    placeholder="0,082"
                />
            )}
            <Field label={t('payback.cfg.periods')} hint={t('payback.cfg.periodsHint')}>
                <div className="space-y-1.5">
                    {periods.map((p) => (
                        <div key={p.id} className="flex gap-1 items-center" data-aura-payback-period={p.id}>
                            <span className="text-[10px] shrink-0" style={labelStyle}>
                                {t('payback.cfg.periodUntil')}
                            </span>
                            <input
                                type="date"
                                value={p.until ?? ''}
                                onChange={(e) => setPeriod(p.id, { until: e.target.value || undefined })}
                                className={`flex-[3] min-w-0 ${inputCls}`}
                                style={inputStyle}
                            />
                            <div className="flex-[2] min-w-0">
                                <NumField
                                    value={p.price}
                                    onChange={(v) => setPeriod(p.id, { price: v })}
                                    placeholder={t('payback.cfg.periodPrice')}
                                    testId="periodPrice"
                                />
                            </div>
                            {mode === 'tariff' && (
                                <div className="flex-[2] min-w-0">
                                    <NumField
                                        value={p.feedIn}
                                        onChange={(v) => setPeriod(p.id, { feedIn: v })}
                                        placeholder={t('payback.cfg.periodFeedIn')}
                                    />
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={() => set({ pricePeriods: periods.filter((x) => x.id !== p.id) })}
                                title={t('common.delete')}
                                className="px-1.5 py-2 rounded-lg shrink-0"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                <X size={13} />
                            </button>
                        </div>
                    ))}
                    <button
                        type="button"
                        onClick={() => set({ pricePeriods: [...periods, { id: newId('pp') }] })}
                        data-aura-payback-add="period"
                        className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg"
                        style={{ color: 'var(--accent)', border: '1px dashed var(--app-border)' }}
                    >
                        <Plus size={12} /> {t('payback.cfg.addPeriod')}
                    </button>
                </div>
            </Field>
            <Field label={t('payback.cfg.currency')}>
                <input
                    type="text"
                    value={o.currency ?? ''}
                    onChange={(e) => set({ currency: e.target.value || undefined })}
                    placeholder="€"
                    className={inputCls}
                    style={inputStyle}
                />
            </Field>
        </SubGroup>
    );

    const systemUseCounter = o.systemUseCounter;
    const systemUse = (
        <SubGroup title={t('payback.cfg.systemUse')}>
            <p className={hintCls} style={hintStyle}>
                {t('payback.cfg.systemUseHint')}
            </p>
            {systemUseCounter ? (
                <CounterRow
                    counter={systemUseCounter}
                    onChange={(c) => set({ systemUseCounter: c })}
                    onRemove={() => set({ systemUseCounter: undefined })}
                    onPick={() => onPickDp?.('systemUse')}
                    placeholder=""
                    testId="systemUse"
                />
            ) : (
                <button
                    type="button"
                    onClick={() =>
                        set({
                            systemUseCounter: {
                                id: 'systemUse',
                                datapoint: '',
                                label: t('payback.cfg.systemUseLabel'),
                            },
                        })
                    }
                    data-aura-payback-add="systemUse"
                    className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg"
                    style={{ color: 'var(--accent)', border: '1px dashed var(--app-border)' }}
                >
                    <Plus size={12} /> {t('payback.cfg.addSystemUse')}
                </button>
            )}
            <Field label={t('payback.cfg.systemUseCorrection')} hint={t('payback.cfg.systemUseCorrectionHint')}>
                <NumField
                    value={o.systemUseCorrection}
                    onChange={(v) => set({ systemUseCorrection: v })}
                    placeholder="0"
                    testId="systemUseCorrection"
                />
            </Field>
        </SubGroup>
    );

    const corrections = (
        <SubGroup title={t('payback.cfg.groupCorrections')}>
            <p className={hintCls} style={hintStyle}>
                {t('payback.cfg.correctionsIntro')}
            </p>
            <Field label={t('payback.cfg.productionCorrection')} hint={t('payback.cfg.productionCorrectionHint')}>
                <NumField
                    value={o.productionCorrection}
                    onChange={(v) => set({ productionCorrection: v })}
                    placeholder="0"
                    testId="productionCorrection"
                />
            </Field>
            <Field label={t('payback.cfg.exportCorrection')} hint={t('payback.cfg.exportCorrectionHint')}>
                <NumField value={o.exportCorrection} onChange={(v) => set({ exportCorrection: v })} placeholder="0" />
            </Field>
        </SubGroup>
    );

    if (part === 'mode') return modeField;
    if (part === 'system') return system;
    if (part === 'prices') return prices;
    if (part === 'corrections')
        return (
            <>
                {systemUse}
                {corrections}
            </>
        );
    return (
        <>
            {system}
            {prices}
            {systemUse}
            {corrections}
        </>
    );
}

/**
 * "Aus evcc übernehmen": shown when an evcc instance exists. Fills the prices, the export
 * counter and — where evcc's PV meters report energy — the production, and says what it did.
 */
export function EvccImport({
    o,
    set,
    onApply,
}: {
    o: PaybackOptions;
    set: (patch: Partial<PaybackOptions>) => void;
    /** Takes the result instead of `set` (the page assistant puts the counters into its slots). */
    onApply?: (res: EvccPaybackResult) => void;
}) {
    const t = useT();
    const [instances, setInstances] = useState<string[]>([]);
    const [inst, setInst] = useState('');
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState<(EvccPaybackResult & { inst: string }) | null>(null);
    useEffect(() => {
        let alive = true;
        const start = 'system.adapter.evcc.';
        void getObjectViewDirect('instance', start, `${start}香`).then((view) => {
            if (!alive) return;
            const list = (view.rows ?? [])
                .map((row) => row.id.replace(/^system\.adapter\./, ''))
                .filter((id) => /^evcc\.\d+$/.test(id))
                .sort();
            setInstances(list);
            setInst((cur) => cur || list[0] || '');
        });
        return () => {
            alive = false;
        };
    }, []);
    if (!instances.length) return null;

    const run = async () => {
        setBusy(true);
        try {
            const start = `${inst}.status.`;
            const view = await getObjectViewDirect('state', start, `${start}香`);
            const ids = (view.rows ?? []).map((r) => r.id);
            const values: Record<string, unknown> = {};
            for (const id of evccValueIds(inst, ids)) {
                values[id] = (await getStateDirect(id).catch(() => null))?.val;
            }
            const res = evccPayback(inst, ids, values, o);
            if (onApply) onApply(res);
            else if (Object.keys(res.patch).length) set(res.patch);
            setDone({ ...res, inst });
        } finally {
            setBusy(false);
        }
    };

    return (
        <div
            className="rounded-lg p-2 space-y-1.5"
            style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)' }}
            data-aura-payback-evcc
        >
            <div className="flex items-center gap-1.5">
                <span className="text-[11px] flex-1 min-w-0" style={{ color: 'var(--text-primary)' }}>
                    {t('payback.evcc.found', { inst: instances.length === 1 ? instances[0] : 'evcc' })}
                </span>
                {instances.length > 1 && (
                    <select
                        value={inst}
                        onChange={(e) => setInst(e.target.value)}
                        className="text-[11px] rounded-lg px-1.5 py-1"
                        style={inputStyle}
                    >
                        {instances.map((i) => (
                            <option key={i} value={i}>
                                {i}
                            </option>
                        ))}
                    </select>
                )}
                <button
                    type="button"
                    disabled={busy || !inst}
                    onClick={() => void run()}
                    data-aura-payback-evcc-apply
                    className="text-[11px] px-2 py-1 rounded-lg shrink-0"
                    style={{ background: 'var(--accent)', color: '#fff', opacity: busy ? 0.6 : 1 }}
                >
                    {t('payback.evcc.apply')}
                </button>
            </div>
            <p className={hintCls} style={hintStyle}>
                {t('payback.evcc.hint')}
            </p>
            {done && (
                <div className="space-y-0.5 text-[10px]" data-aura-payback-evcc-result>
                    {done.filled.length === 0 && (
                        <p style={{ color: 'var(--accent-orange, #f59e0b)' }}>
                            {t('payback.evcc.nothing', { inst: done.inst })}
                        </p>
                    )}
                    {done.filled.map((f) => (
                        <p key={f} style={{ color: 'var(--text-secondary)' }} data-aura-payback-evcc-filled={f}>
                            ✓ {t(`payback.evcc.filled.${f}`)}
                        </p>
                    ))}
                    {done.productionMissing && (
                        <p style={{ color: 'var(--accent-orange, #f59e0b)' }} data-aura-payback-evcc-noproduction>
                            {t('payback.evcc.noProduction')}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}

/** The result states listed under "publish" (all of them are written; these are the useful ones). */
const PUBLISHED = ['savings', 'progress', 'remaining', 'paybackDate', 'perYear', 'text'] as const;

function Toggle({
    label,
    hint,
    on,
    onChange,
    testId,
}: {
    label: string;
    hint?: string;
    on: boolean;
    onChange: (v: boolean) => void;
    testId?: string;
}) {
    return (
        <div>
            <div className="flex items-center justify-between gap-2">
                <label className="text-[11px]" style={labelStyle}>
                    {label}
                </label>
                <button
                    type="button"
                    onClick={() => onChange(!on)}
                    data-aura-payback-toggle={testId}
                    data-active={on ? 'true' : 'false'}
                    className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                    style={{ background: on ? 'var(--accent)' : 'var(--app-border)' }}
                >
                    <span
                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                        style={{ left: on ? '18px' : '2px' }}
                    />
                </button>
            </div>
            {hint && (
                <p className={hintCls} style={hintStyle}>
                    {hint}
                </p>
            )}
        </div>
    );
}

function countOpen(missing: PaybackMissing[], of: PaybackMissing[], t: ReturnType<typeof useT>): string | undefined {
    const n = of.filter((m) => missing.includes(m)).length;
    return n ? t('payback.cfg.openCount', { n }) : undefined;
}

export function PaybackConfig({
    config,
    onConfigChange,
}: {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}) {
    const o = (config.options ?? {}) as unknown as PaybackWidgetOptions;
    const set = (patch: Partial<PaybackWidgetOptions>) =>
        onConfigChange({ ...config, options: { ...(config.options ?? {}), ...patch } });
    const source = usePaybackSource(o);
    if (o.sourceWidget) return <LinkedPaybackConfig config={config} own={o} source={source} set={set} />;
    return <PaybackOwnConfig config={config} o={o} set={set} />;
}

const SHOWS: PaybackShow[] = ['savings', 'invested', 'remaining', 'perDay', 'perYear', 'progress', 'split'];

/** Single value: which number the tile shows. */
function ShowSelect({ value, onChange }: { value: PaybackShow | undefined; onChange: (v: PaybackShow) => void }) {
    const t = useT();
    return (
        <Field label={t('payback.cfg.show')} hint={t('payback.cfg.showHint')}>
            <select
                value={value ?? 'savings'}
                onChange={(e) => onChange(e.target.value as PaybackShow)}
                data-aura-payback-field="show"
                className={inputCls}
                style={inputStyle}
            >
                {SHOWS.map((s) => (
                    <option key={s} value={s}>
                        {t(`payback.show.${s}`)}
                    </option>
                ))}
            </select>
        </Field>
    );
}

/**
 * A tile that shows another Amortisation widget's numbers: says where the details are,
 * which number it shows, and can be cut loose (it then gets a copy of the details).
 */
function LinkedPaybackConfig({
    config,
    own,
    source,
    set,
}: {
    config: WidgetConfig;
    own: PaybackWidgetOptions;
    source: ReturnType<typeof usePaybackSource>;
    set: (patch: Partial<PaybackWidgetOptions>) => void;
}) {
    const t = useT();
    const title = useDashboardStore((s) => {
        for (const l of s.layouts)
            for (const sec of l.sections ?? [])
                for (const tab of sec.tabs ?? []) {
                    const w = tab.widgets?.find((x) => x.id === own.sourceWidget);
                    if (w) return w.title || w.id;
                }
        return undefined;
    });
    return (
        <div className="space-y-2.5">
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <p
                    className="text-[11px] leading-snug"
                    style={{ color: source.missingSource ? 'var(--accent-orange, #f59e0b)' : 'var(--text-secondary)' }}
                    data-aura-payback-linked
                >
                    {source.missingSource
                        ? t('payback.cfg.linkedMissing')
                        : t('payback.cfg.linked', { title: title ?? own.sourceWidget ?? '' })}
                </p>
                {config.layout === 'minimal' && <ShowSelect value={own.show} onChange={(v) => set({ show: v })} />}
                {!source.missingSource && (
                    <button
                        type="button"
                        onClick={() => {
                            // A copy of the details, the tile's own display options on top.
                            const { options } = source;
                            set({ ...options, sourceWidget: undefined });
                        }}
                        data-aura-payback-unlink
                        className="text-[11px] px-2 py-1 rounded-lg"
                        style={{ color: 'var(--accent)', border: '1px dashed var(--app-border)' }}
                    >
                        {t('payback.cfg.unlink')}
                    </button>
                )}
            </ConfigSection>
        </div>
    );
}

function PaybackOwnConfig({
    config,
    o,
    set,
}: {
    config: WidgetConfig;
    o: PaybackWidgetOptions;
    set: (patch: Partial<PaybackWidgetOptions>) => void;
}) {
    const t = useT();
    const r = usePayback(o, config.id);
    // computePayback already checks the inputs, with the values of price/feed-in datapoints.
    // (A fallback to paybackMissing(o) without those values flagged a price datapoint as open
    // exactly when nothing else was missing, #1093.)
    const missing = r.missing;
    const [pick, setPick] = useState<PickTarget | null>(null);

    const producers = o.producers ?? [];
    const setProducer = (c: PaybackCounter) => set({ producers: producers.map((p) => (p.id === c.id ? c : p)) });
    const exportCounter = o.exportCounter ?? { id: 'export', datapoint: '' };
    const selfCounter = o.selfCounter;
    const systemUseCounter = o.systemUseCounter;
    const mode = o.feedInMode ?? 'tariff';
    const extras = o.extras ?? [];
    const setExtra = (id: string, patch: Partial<PaybackExtra>) =>
        set({ extras: extras.map((x) => (x.id === id ? { ...x, ...patch } : x)) });

    const pickValue = (() => {
        if (!pick) return '';
        if (pick.kind === 'price') return o.priceDp ?? '';
        if (pick.kind === 'feedIn') return o.feedInDp ?? '';
        if (pick.kind === 'extra') return extras.find((x) => x.id === pick.id)?.datapoint ?? '';
        if (pick.slot === 'producers') return producers.find((p) => p.id === pick.id)?.datapoint ?? '';
        if (pick.slot === 'exportCounter') return exportCounter.datapoint;
        if (pick.slot === 'systemUseCounter') return systemUseCounter?.datapoint ?? '';
        return selfCounter?.datapoint ?? '';
    })();
    const onPicked = (id: string) => {
        if (!pick) return;
        if (pick.kind === 'price') set({ priceDp: id });
        else if (pick.kind === 'feedIn') set({ feedInDp: id });
        else if (pick.kind === 'extra') setExtra(pick.id, { datapoint: id });
        else if (pick.slot === 'producers')
            set({ producers: producers.map((p) => (p.id === pick.id ? { ...p, datapoint: id } : p)) });
        else if (pick.slot === 'exportCounter') set({ exportCounter: { ...exportCounter, datapoint: id } });
        else if (pick.slot === 'systemUseCounter')
            set({ systemUseCounter: { ...(systemUseCounter ?? { id: 'systemUse' }), datapoint: id } });
        else set({ selfCounter: { ...(selfCounter ?? { id: 'self' }), datapoint: id } });
        setPick(null);
    };

    // The hints worth acting on in the editor ("waiting" and "uncertain" are not).
    const hints = r.warnings.filter((w) => w.code !== 'uncertain' || r.ready);
    const openCounters = countOpen(missing, ['production', 'export'], t);
    const openSettings = countOpen(missing, ['startDate', 'costs', 'price', 'feedIn'], t);

    return (
        <>
            {pick && <DatapointPicker currentValue={pickValue} onSelect={onPicked} onClose={() => setPick(null)} />}
            <div className="space-y-2.5">
                <VisibleFieldsSection
                    values={o as Record<string, unknown>}
                    onChange={(patch) => set(patch as Partial<PaybackWidgetOptions>)}
                    fields={[
                        { key: 'showDate', label: t('payback.cfg.showDate') },
                        { key: 'showBreakdown', label: t('payback.cfg.showBreakdown') },
                        { key: 'showEnergy', label: t('payback.cfg.showEnergy'), hint: t('payback.cfg.cardOnly') },
                        { key: 'showReturn', label: t('payback.cfg.showReturn'), hint: t('payback.cfg.cardOnly') },
                        { key: 'showWarnings', label: t('payback.cfg.showWarnings') },
                    ]}
                />

                <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints" count={openCounters}>
                    <p className={hintCls} style={hintStyle}>
                        {t('payback.cfg.countersIntro')}
                    </p>
                    <EvccImport o={o} set={set} />
                    <SubGroup title={t('payback.cfg.producers')} count={countOpen(missing, ['production'], t)}>
                        <Field hint={t('payback.cfg.producersHint')}>
                            <div className="space-y-1.5">
                                {producers.map((c, i) => (
                                    <CounterRow
                                        key={c.id}
                                        counter={c}
                                        onChange={setProducer}
                                        onRemove={() => set({ producers: producers.filter((p) => p.id !== c.id) })}
                                        onPick={() => setPick({ kind: 'counter', slot: 'producers', id: c.id })}
                                        placeholder="sehybrid.0.inverter.acEnergyWh"
                                        testId={`producer-${i}`}
                                    />
                                ))}
                                <button
                                    type="button"
                                    onClick={() =>
                                        set({
                                            producers: [
                                                ...producers,
                                                { id: newId('p'), datapoint: '', label: `WR${producers.length + 1}` },
                                            ],
                                        })
                                    }
                                    data-aura-payback-add="producer"
                                    className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg"
                                    style={{ color: 'var(--accent)', border: '1px dashed var(--app-border)' }}
                                >
                                    <Plus size={12} /> {t('payback.cfg.addProducer')}
                                </button>
                            </div>
                        </Field>
                    </SubGroup>
                    <SubGroup title={t('payback.cfg.export')} count={countOpen(missing, ['export'], t)}>
                        {mode === 'zero' ? (
                            <p className={hintCls} style={hintStyle} data-aura-payback-export-zero>
                                {t('payback.cfg.exportZero')}
                            </p>
                        ) : (
                            <Field hint={t(mode === 'none' ? 'payback.cfg.exportHintNone' : 'payback.cfg.exportHint')}>
                                <CounterRow
                                    counter={exportCounter}
                                    onChange={(c) => set({ exportCounter: c })}
                                    onPick={() =>
                                        setPick({ kind: 'counter', slot: 'exportCounter', id: exportCounter.id })
                                    }
                                    placeholder="sehybrid.0.meter.1.mExportedWh"
                                    testId="export"
                                />
                            </Field>
                        )}
                    </SubGroup>
                    {mode !== 'zero' && (
                        <SubGroup title={t('payback.cfg.self')}>
                            <p className={hintCls} style={hintStyle}>
                                {t('payback.cfg.selfHint')}
                            </p>
                            {selfCounter ? (
                                <CounterRow
                                    counter={selfCounter}
                                    onChange={(c) => set({ selfCounter: c })}
                                    onRemove={() => set({ selfCounter: undefined })}
                                    onPick={() => setPick({ kind: 'counter', slot: 'selfCounter', id: selfCounter.id })}
                                    placeholder=""
                                    testId="self"
                                />
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => set({ selfCounter: { id: 'self', datapoint: '' } })}
                                    className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg"
                                    style={{ color: 'var(--accent)', border: '1px dashed var(--app-border)' }}
                                >
                                    <Plus size={12} /> {t('payback.cfg.addSelf')}
                                </button>
                            )}
                        </SubGroup>
                    )}
                    <SubGroup title={t('payback.cfg.extras')}>
                        <p className={hintCls} style={hintStyle}>
                            {t('payback.cfg.extrasHint')}
                        </p>
                        {extras.map((x, i) => (
                            <div
                                key={x.id}
                                className="space-y-1.5 rounded-lg p-2"
                                style={{ border: '1px solid var(--app-border)' }}
                                data-aura-payback-extra-row={i}
                            >
                                <div className="flex gap-1">
                                    <input
                                        type="text"
                                        value={x.label ?? ''}
                                        onChange={(e) => setExtra(x.id, { label: e.target.value })}
                                        placeholder={t('payback.cfg.extraLabel')}
                                        className={`flex-1 min-w-0 ${inputCls}`}
                                        style={inputStyle}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => set({ extras: extras.filter((e) => e.id !== x.id) })}
                                        title={t('common.delete')}
                                        className="px-2 rounded-lg shrink-0"
                                        style={{
                                            color: 'var(--text-secondary)',
                                            border: '1px solid var(--app-border)',
                                        }}
                                    >
                                        <X size={13} />
                                    </button>
                                </div>
                                <DpInput
                                    value={x.datapoint}
                                    onChange={(v) => setExtra(x.id, { datapoint: v })}
                                    onPick={() => setPick({ kind: 'extra', id: x.id })}
                                    testId={`extra-${i}-dp`}
                                />
                                <div className="flex gap-1.5">
                                    <label className="flex-1 min-w-0">
                                        <span className="text-[10px] block mb-0.5" style={labelStyle}>
                                            {t('payback.cfg.unit')}
                                        </span>
                                        <input
                                            type="text"
                                            value={x.unit ?? ''}
                                            onChange={(e) => setExtra(x.id, { unit: e.target.value || undefined })}
                                            placeholder={t('payback.cfg.unitAuto')}
                                            className={inputCls}
                                            style={inputStyle}
                                        />
                                    </label>
                                    <label className="flex-1 min-w-0">
                                        <span className="text-[10px] block mb-0.5" style={labelStyle}>
                                            {t('payback.cfg.decimals')}
                                        </span>
                                        <NumField
                                            value={x.decimals}
                                            onChange={(v) =>
                                                setExtra(x.id, {
                                                    decimals:
                                                        v === undefined
                                                            ? undefined
                                                            : Math.max(0, Math.min(4, Math.round(v))),
                                                })
                                            }
                                            placeholder="0"
                                        />
                                    </label>
                                </div>
                            </div>
                        ))}
                        <button
                            type="button"
                            onClick={() => set({ extras: [...extras, { id: newId('x'), datapoint: '' }] })}
                            data-aura-payback-add="extra"
                            className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg"
                            style={{ color: 'var(--accent)', border: '1px dashed var(--app-border)' }}
                        >
                            <Plus size={12} /> {t('payback.cfg.addExtra')}
                        </button>
                        <Field label={t('payback.cfg.co2Factor')} hint={t('payback.cfg.co2FactorHint')}>
                            <NumField
                                value={o.co2Factor}
                                onChange={(v) => set({ co2Factor: v })}
                                placeholder="0,38"
                                testId="co2Factor"
                            />
                        </Field>
                    </SubGroup>
                </ConfigSection>

                <ConfigSection title={t('cfg.section.settings')} sectionKey="settings" count={openSettings}>
                    {config.layout === 'minimal' && <ShowSelect value={o.show} onChange={(v) => set({ show: v })} />}
                    {hints.length > 0 && (
                        <SubGroup title={t('payback.cfg.hints')}>
                            {hints.map((w, i) => (
                                <div
                                    key={`${w.code}-${i}`}
                                    className="flex items-start gap-1 text-[11px] leading-snug"
                                    style={{ color: 'var(--accent-orange, #f59e0b)' }}
                                    data-aura-payback-hint={w.code}
                                >
                                    <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 1 }} />
                                    <span>{paybackWarningText(w, t, r.price, r.feedIn)}</span>
                                </div>
                            ))}
                        </SubGroup>
                    )}
                    <PaybackSystemFields
                        o={o}
                        set={set}
                        missing={missing}
                        onPickDp={(which) =>
                            setPick(
                                which === 'systemUse'
                                    ? { kind: 'counter', slot: 'systemUseCounter', id: 'systemUse' }
                                    : { kind: which },
                            )
                        }
                    />
                </ConfigSection>

                <ConfigSection title={t('cfg.section.behavior')} sectionKey="behavior">
                    <SubGroup title={t('payback.cfg.adapter')}>
                        <Toggle
                            label={t('payback.cfg.publish')}
                            hint={t('payback.cfg.publishHint')}
                            on={o.publish === true}
                            onChange={(v) => set({ publish: v || undefined })}
                            testId="publish"
                        />
                        {o.publish === true && (
                            <div className="space-y-0.5" data-aura-payback-publish-list>
                                {PUBLISHED.map((key) => (
                                    <p
                                        key={key}
                                        className="text-[10px] font-mono truncate"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {NS}.payback.{config.id}.{key}
                                        <span className="font-sans" style={{ opacity: 0.7 }}>
                                            {' '}
                                            – {t(`payback.cfg.state.${key}`)}
                                        </span>
                                    </p>
                                ))}
                            </div>
                        )}
                        <Toggle
                            label={t('payback.cfg.track')}
                            hint={t('payback.cfg.trackHint')}
                            on={o.track === true}
                            onChange={(v) => set({ track: v || undefined })}
                            testId="track"
                        />
                        {o.track === true && (
                            <p className={hintCls} style={hintStyle} data-aura-payback-track-status>
                                {r.tracking ? t('payback.cfg.trackActive') : t('payback.cfg.trackWaiting')}
                            </p>
                        )}
                    </SubGroup>
                </ConfigSection>
            </div>
        </>
    );
}
