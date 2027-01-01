/**
 * The page assistant's wizard (#1093): a recipe with `wizard.steps` is asked one question at
 * a time instead of listing every slot. A step shows an input form (the same fields as the
 * widget's own dialog), the datapoints of some slots (found ones preselected, any other one
 * pickable), or both. The preview next to it follows every answer; the last step sums up
 * what is still open.
 *
 * Forms are registered here by name (`payback.system` …): a recipe names them, the code that
 * draws them ships with AURA (format 3).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, Circle, Database, Plus, X } from 'lucide-react';
import { useT } from '../../i18n';
import {
    recipeText,
    type DashboardRecipe,
    type RecipeContext,
    type RecipeSlot,
    type RecipeWizardStep,
    type ResolvedRecipe,
    type SlotResult,
} from '../../utils/dashboardRecipes';
import type { RecipePage } from '../../utils/recipeWidgets';
import { paybackMissing, type PaybackMissing, type PaybackOptions } from '../../utils/payback';
import { getStateDirect } from '../../hooks/useIoBroker';
import { DatapointPicker } from './DatapointPicker';
import { EvccImport, Field, NumField, PaybackSystemFields } from './PaybackConfig';

type Answers = Record<string, Record<string, unknown>>;

const boxStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

// ── forms ─────────────────────────────────────────────────────────────────────

interface FormProps {
    answers: Answers;
    setAnswer: (key: string, patch: Record<string, unknown>) => void;
    page: RecipePage | undefined;
    /** The datapoints a slot has chosen now. */
    chosen: (slotId: string) => string[];
    /** Choose the datapoints of a slot, as its own step would. */
    choose: (slotId: string, ids: string[]) => void;
}

interface WizardForm {
    render: (p: FormProps) => ReactNode;
    /** What is still open for this form (named for the summary), from the page as built. */
    open: (page: RecipePage | undefined) => string[];
}

/** The options of the page's Amortisation widget that holds the details (not a tile). */
function paybackMain(page: RecipePage | undefined): PaybackOptions | undefined {
    const w = page?.widgets.find((x) => x.type === 'payback' && !(x.options as { sourceWidget?: string }).sourceWidget);
    return w ? (w.options as unknown as PaybackOptions) : undefined;
}

function paybackOpen(page: RecipePage | undefined, of: PaybackMissing[]): PaybackMissing[] {
    const o = paybackMain(page);
    if (!o) return [];
    // A price datapoint counts as entered: its value is read on the page, not here.
    return paybackMissing(o, o.priceDp ? 1 : undefined, o.feedInDp ? 1 : undefined).filter((m) => of.includes(m));
}

/** Price datapoints are picked here, the form only asks for them. */
function PaybackForm({
    p,
    part,
    children,
}: {
    p: FormProps;
    part: 'system' | 'prices' | 'corrections' | 'mode';
    children?: ReactNode;
}) {
    const o = (p.answers.payback ?? {}) as PaybackOptions;
    const set = (patch: Partial<PaybackOptions>) => p.setAnswer('payback', patch as Record<string, unknown>);
    const [pick, setPick] = useState<'price' | 'feedIn' | 'systemUse' | null>(null);
    const main = paybackMain(p.page) ?? o;
    return (
        <div className="flex flex-col gap-2.5" data-aura-wizard-form={part}>
            {pick && (
                <DatapointPicker
                    currentValue={
                        (pick === 'price'
                            ? o.priceDp
                            : pick === 'feedIn'
                              ? o.feedInDp
                              : o.systemUseCounter?.datapoint) ?? ''
                    }
                    onSelect={(id) => {
                        set(
                            pick === 'price'
                                ? { priceDp: id }
                                : pick === 'feedIn'
                                  ? { feedInDp: id }
                                  : {
                                        systemUseCounter: {
                                            ...(o.systemUseCounter ?? { id: 'systemUse' }),
                                            datapoint: id,
                                        },
                                    },
                        );
                        setPick(null);
                    }}
                    onClose={() => setPick(null)}
                />
            )}
            {children}
            <PaybackSystemFields
                o={o}
                set={set}
                // A price datapoint counts as entered: its value is read on the page, not here.
                missing={paybackMissing(main, main.priceDp ? 1 : undefined, main.feedInDp ? 1 : undefined)}
                onPickDp={setPick}
                part={part}
            />
        </div>
    );
}

/**
 * First step when evcc runs: prices, feed-in tariff and export counter in one click. The
 * counters go into the slots of their own steps (shown ticked there); counters the production
 * step already found stay, evcc's PV meters are taken only when it found none.
 */
function PaybackEvccForm({ p }: { p: FormProps }) {
    const o = (p.answers.payback ?? {}) as PaybackOptions;
    const current: PaybackOptions = {
        ...o,
        producers: p.chosen('pv').map((id, i) => ({ id: `pv${i}`, datapoint: id })),
    };
    return (
        <div className="flex flex-col gap-2.5" data-aura-wizard-form="evcc">
            <EvccImport
                o={current}
                set={(patch) => p.setAnswer('payback', patch as Record<string, unknown>)}
                onApply={(res) => {
                    const { producers, exportCounter, ...rest } = res.patch;
                    if (Object.keys(rest).length) p.setAnswer('payback', rest as Record<string, unknown>);
                    if (producers?.length)
                        p.choose(
                            'pv',
                            producers.map((c) => c.datapoint),
                        );
                    if (exportCounter?.datapoint) p.choose('export', [exportCounter.datapoint]);
                }}
            />
        </div>
    );
}

export const WIZARD_FORMS: Record<string, WizardForm> = {
    'payback.evcc': {
        render: (p) => <PaybackEvccForm p={p} />,
        open: () => [],
    },
    'payback.system': {
        render: (p) => <PaybackForm p={p} part="system" />,
        open: (page) => paybackOpen(page, ['startDate', 'costs']),
    },
    'payback.mode': {
        render: (p) => <PaybackForm p={p} part="mode" />,
        open: () => [],
    },
    'payback.prices': {
        render: (p) => <PaybackForm p={p} part="prices" />,
        open: (page) => paybackOpen(page, ['price', 'feedIn']),
    },
    'payback.extras': {
        render: (p) => {
            const o = (p.answers.payback ?? {}) as PaybackOptions;
            return (
                <PaybackForm p={p} part="corrections">
                    <WizardCo2 value={o.co2Factor} onChange={(v) => p.setAnswer('payback', { co2Factor: v })} />
                </PaybackForm>
            );
        },
        open: () => [],
    },
};

function WizardCo2({ value, onChange }: { value: number | undefined; onChange: (v: number | undefined) => void }) {
    const t = useT();
    return (
        <Field label={t('payback.cfg.co2Factor')} hint={t('payback.cfg.co2FactorHint')}>
            <NumField value={value} onChange={onChange} placeholder="0,38" testId="co2Factor" />
        </Field>
    );
}

// ── slots ─────────────────────────────────────────────────────────────────────

/**
 * The datapoints of one slot: the candidates as a list to tick (several for `many`, one
 * otherwise), any other datapoint through the picker.
 */
function WizardSlot({
    slot,
    res,
    lang,
    ctx,
    values,
    onChoose,
}: {
    slot: RecipeSlot;
    res: SlotResult | undefined;
    lang: string;
    ctx: RecipeContext;
    /** Current values of counter slots (null = none); undefined while reading or for other slots. */
    values?: Record<string, number | null>;
    onChoose: (ids: string[]) => void;
}) {
    const t = useT();
    const [picking, setPicking] = useState(false);
    const chosen = res?.chosen ?? [];
    const candidates = res?.candidates ?? [];
    // Picked datapoints that are no candidate stay in the list, so they can be unticked.
    const extra = chosen.filter((id) => !candidates.some((c) => c.id === id));
    const rows = [
        ...candidates.map((c) => ({ id: c.id, name: c.name })),
        ...extra.map((id) => ({ id, name: nameOf(ctx, id, lang) })),
    ];
    const toggle = (id: string) => {
        if (!slot.many) return onChoose([id]);
        onChoose(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
    };
    return (
        <div className="flex flex-col gap-1" data-aura-wizard-slot={slot.id}>
            <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                {recipeText(slot.label, lang)}
            </div>
            {picking && (
                <DatapointPicker
                    currentValue=""
                    onSelect={(id) => {
                        onChoose(slot.many ? [...new Set([...chosen, id])] : [id]);
                        setPicking(false);
                    }}
                    onClose={() => setPicking(false)}
                />
            )}
            <div className="rounded-xl flex flex-col overflow-hidden" style={boxStyle}>
                {rows.length === 0 && (
                    <div className="px-2 py-1.5 text-xs" style={{ color: 'var(--accent-orange, #f59e0b)' }}>
                        {t('recipeWizard.nothingFound')}
                    </div>
                )}
                {rows.map((row, i) => {
                    const on = chosen.includes(row.id);
                    return (
                        <label
                            key={row.id}
                            className="flex items-start gap-2 px-2 py-1.5 text-xs cursor-pointer"
                            style={{ borderTop: i ? '1px solid var(--app-border)' : undefined }}
                            data-aura-wizard-candidate={row.id}
                            data-on={on ? 'true' : 'false'}
                        >
                            <input
                                type={slot.many ? 'checkbox' : 'radio'}
                                checked={on}
                                onChange={() => toggle(row.id)}
                                className="mt-0.5 shrink-0"
                            />
                            <span className="min-w-0 flex flex-col flex-1">
                                <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                                    {row.name}
                                </span>
                                <span
                                    className="truncate font-mono text-[10px]"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {row.id}
                                </span>
                            </span>
                            {values && row.id in values && (
                                <span
                                    className="shrink-0 text-[11px] tabular-nums"
                                    style={{
                                        color: counterAlive(values[row.id])
                                            ? 'var(--text-secondary)'
                                            : 'var(--accent-orange, #f59e0b)',
                                    }}
                                    data-aura-wizard-value={row.id}
                                    data-alive={counterAlive(values[row.id]) ? 'true' : 'false'}
                                >
                                    {values[row.id] === null
                                        ? t('recipeWizard.noValue')
                                        : `${(values[row.id] as number).toLocaleString(lang, { maximumFractionDigits: 1 })}${unitOf(ctx, row.id)}`}
                                </span>
                            )}
                        </label>
                    );
                })}
            </div>
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    onClick={() => setPicking(true)}
                    data-aura-wizard-pick={slot.id}
                    className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg"
                    style={{ color: 'var(--accent)', border: '1px dashed var(--app-border)' }}
                >
                    {slot.many ? <Plus size={12} /> : <Database size={12} />}
                    {t(slot.many ? 'recipeWizard.addDp' : 'recipeWizard.otherDp')}
                </button>
                {slot.many && chosen.length > 0 && (
                    <button
                        type="button"
                        onClick={() => onChoose([])}
                        className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <X size={12} /> {t('recipeWizard.none')}
                    </button>
                )}
            </div>
        </div>
    );
}

/** A lifetime counter that reads nothing or 0 counts nothing: not taken without asking. */
function counterAlive(v: number | null | undefined): boolean {
    return typeof v === 'number' && v > 0;
}

function unitOf(ctx: RecipeContext, id: string): string {
    const u = ctx.objects[id]?.common?.unit;
    return typeof u === 'string' && u ? ` ${u}` : '';
}

/** Slots that pick lifetime counters. */
function isCounterSlot(slot: RecipeSlot): boolean {
    return (Array.isArray(slot.need) ? slot.need : [slot.need]).some((n) => n.kind === 'meter');
}

/**
 * The current values of the counter slots' candidates, read once. Found counters with no
 * value (an adapter that does not run, objects copied from elsewhere) are swapped for live
 * ones once per slot: else the page would show nothing and not say why.
 */
function useCounterValues(
    stepSlots: RecipeSlot[],
    results: SlotResult[],
    choose: (slotId: string, ids: string[]) => void,
): Record<string, number | null> | undefined {
    const counterSlots = stepSlots.filter(isCounterSlot);
    const ids = [
        ...new Set(
            counterSlots.flatMap((s) => {
                const r = results.find((x) => x.slotId === s.id);
                return [...(r?.candidates ?? []).map((c) => c.id), ...(r?.chosen ?? [])];
            }),
        ),
    ].sort();
    const key = ids.join('|');
    const [values, setValues] = useState<{ key: string; map: Record<string, number | null> } | null>(null);
    useEffect(() => {
        let alive = true;
        const list = key ? key.split('|') : [];
        void Promise.all(list.map((id) => getStateDirect(id).catch(() => null))).then((states) => {
            if (!alive) return;
            const map: Record<string, number | null> = {};
            states.forEach((st, i) => {
                const v = st?.val;
                const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
                map[list[i]] = Number.isFinite(n) ? n : null;
            });
            setValues((cur) => ({ key, map: { ...(cur?.map ?? {}), ...map } }));
        });
        return () => {
            alive = false;
        };
    }, [key]);

    const fixed = useRef(new Set<string>());
    const map = values?.map;
    useEffect(() => {
        if (!map) return;
        for (const slot of counterSlots) {
            if (fixed.current.has(slot.id)) continue;
            const r = results.find((x) => x.slotId === slot.id);
            if (!r) continue;
            const rows = [...r.candidates.map((c) => c.id), ...r.chosen];
            if (rows.some((id) => !(id in map))) continue;
            fixed.current.add(slot.id);
            if (!r.chosen.length || r.chosen.every((id) => counterAlive(map[id]))) continue;
            let keep = r.chosen.filter((id) => counterAlive(map[id]));
            if (!keep.length) {
                // The best live candidate, and for several the live ones of the same instance.
                const live = r.candidates.filter((c) => counterAlive(map[c.id]));
                if (!live.length) continue;
                const inst = live[0].id.split('.').slice(0, 2).join('.');
                keep = slot.many
                    ? live.filter((c) => c.id.split('.').slice(0, 2).join('.') === inst).map((c) => c.id)
                    : [live[0].id];
            }
            choose(slot.id, keep);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map]);
    return map;
}

function nameOf(ctx: RecipeContext, id: string, lang: string): string {
    const n = ctx.objects[id]?.common?.name as unknown;
    if (typeof n === 'string' && n) return n;
    if (n && typeof n === 'object') {
        const o = n as Record<string, string>;
        return o[lang] || o.de || o.en || id;
    }
    return id;
}

// ── the panel ─────────────────────────────────────────────────────────────────

/** The steps that apply to these answers (`when`) and this installation (`adapter`). */
export function visibleSteps(
    recipe: DashboardRecipe,
    answers: Answers,
    ctx: Pick<RecipeContext, 'instances'> | null | undefined,
): RecipeWizardStep[] {
    return (recipe.wizard?.steps ?? []).filter((s) => {
        if (s.adapter && !ctx?.instances.get(s.adapter)?.length) return false;
        if (!s.when) return true;
        const [key, ...path] = s.when.answer.split('.');
        let v: unknown = answers[key];
        for (const p of path) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[p] : undefined;
        return !s.when.not.includes(v ?? null) && !(v === undefined && s.when.not.includes(undefined));
    });
}

/** What a step still lacks: its form's open items and its slots that found nothing. */
function stepOpen(step: RecipeWizardStep, resolved: ResolvedRecipe, page: RecipePage | undefined): string[] {
    const open = step.form ? (WIZARD_FORMS[step.form]?.open(page) ?? []) : [];
    for (const id of step.slots ?? []) {
        const r = resolved.sections.flatMap((s) => s.slots).find((x) => x.slotId === id);
        if (!r || r.status === 'missing' || !r.chosen.length) open.push(id);
    }
    return open;
}

export function RecipeWizardPanel({
    embedded,
    recipe,
    resolved,
    page,
    ctx,
    lang,
    answers,
    setAnswer,
    step,
    setStep,
    choose,
}: {
    /**
     * Inside the assistant's own steps: no back/next of its own (the assistant's buttons step
     * through these questions) and no summary (the assistant's preview comes next).
     */
    embedded?: boolean;
    recipe: DashboardRecipe;
    resolved: ResolvedRecipe;
    page: RecipePage | undefined;
    ctx: RecipeContext;
    lang: string;
    answers: Answers;
    setAnswer: (key: string, patch: Record<string, unknown>) => void;
    step: number;
    setStep: (n: number) => void;
    choose: (slotId: string, ids: string[]) => void;
}) {
    const t = useT();
    const steps = visibleSteps(recipe, answers, ctx);
    // The last place is the summary.
    const total = embedded ? Math.max(1, steps.length) : steps.length + 1;
    const at = Math.max(0, Math.min(step, total - 1));
    const current = steps[at] as RecipeWizardStep | undefined;
    const slots = useMemo(() => recipe.sections.flatMap((s) => s.slots), [recipe]);
    const results = resolved.sections.flatMap((s) => s.slots);
    const opens = steps.map((s) => stepOpen(s, resolved, page));
    const stepSlots = slots.filter((sl) => steps.some((st) => st.slots?.includes(sl.id)));
    const counterValues = useCounterValues(stepSlots, results, choose);

    return (
        <div
            className={
                embedded
                    ? 'flex flex-col gap-2 min-h-0 rounded-xl p-4 [&>*]:max-w-[860px]'
                    : 'flex flex-col gap-2 min-h-0'
            }
            style={
                embedded
                    ? { flex: 1, background: 'var(--app-surface)', border: '1px solid var(--app-border)' }
                    : { flex: 1 }
            }
            data-aura-wizard
            data-step={at}
        >
            {/* progress: one dot per step, done ones ticked */}
            <div className="flex items-center gap-1 flex-wrap">
                {(embedded ? steps : [...steps, null]).map((s, i) => {
                    const done = s ? opens[i].length === 0 : false;
                    const active = i === at;
                    return (
                        <button
                            key={s?.id ?? 'done'}
                            type="button"
                            onClick={() => setStep(i)}
                            title={s ? recipeText(s.title, lang) : t('recipeWizard.summary')}
                            data-aura-wizard-dot={s?.id ?? 'summary'}
                            className="flex items-center justify-center rounded-full text-[10px] font-semibold"
                            style={{
                                width: 20,
                                height: 20,
                                background: active
                                    ? 'var(--accent)'
                                    : done
                                      ? 'var(--accent-green, #22c55e)'
                                      : 'var(--app-bg)',
                                color: active || done ? '#fff' : 'var(--text-secondary)',
                                border: '1px solid var(--app-border)',
                            }}
                        >
                            {done && !active ? <Check size={11} /> : i + 1}
                        </button>
                    );
                })}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {t('recipeWizard.stepOf', { n: at + 1, total })}
            </div>

            <div className="flex flex-col gap-2.5 overflow-y-auto pr-1" style={{ flex: 1, minHeight: 0 }}>
                {current ? (
                    <>
                        <div
                            className="text-sm font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                            data-aura-wizard-title
                        >
                            {recipeText(current.title, lang)}
                        </div>
                        {current.hint && (
                            <p className="text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                                {recipeText(current.hint, lang)}
                            </p>
                        )}
                        {current.form &&
                            WIZARD_FORMS[current.form]?.render({
                                answers,
                                setAnswer,
                                page,
                                chosen: (id) => results.find((r) => r.slotId === id)?.chosen ?? [],
                                choose,
                            })}
                        {(current.slots ?? []).map((id) => {
                            const slot = slots.find((s) => s.id === id);
                            if (!slot) return null;
                            return (
                                <WizardSlot
                                    key={id}
                                    slot={slot}
                                    res={results.find((r) => r.slotId === id)}
                                    lang={lang}
                                    ctx={ctx}
                                    values={isCounterSlot(slot) ? counterValues : undefined}
                                    onChoose={(ids) => choose(id, ids)}
                                />
                            );
                        })}
                    </>
                ) : (
                    <div className="flex flex-col gap-2" data-aura-wizard-summary>
                        <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {t('recipeWizard.summary')}
                        </div>
                        <ul className="flex flex-col gap-1">
                            {steps.map((s, i) => (
                                <li key={s.id}>
                                    <button
                                        type="button"
                                        onClick={() => setStep(i)}
                                        className="flex items-center gap-1.5 text-xs text-left"
                                        style={{
                                            color: opens[i].length ? 'var(--text-primary)' : 'var(--text-secondary)',
                                        }}
                                        data-aura-wizard-summary-step={s.id}
                                        data-open={opens[i].length ? 'true' : 'false'}
                                    >
                                        {opens[i].length ? (
                                            <Circle size={12} style={{ color: 'var(--accent-orange, #f59e0b)' }} />
                                        ) : (
                                            <Check size={12} style={{ color: 'var(--accent-green, #22c55e)' }} />
                                        )}
                                        {recipeText(s.title, lang)}
                                        {opens[i].length > 0 && (
                                            <span style={{ color: 'var(--text-secondary)' }}>
                                                {' '}
                                                – {t('recipeWizard.openN', { n: opens[i].length })}
                                            </span>
                                        )}
                                    </button>
                                </li>
                            ))}
                        </ul>
                        <p className="text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                            {opens.some((o) => o.length)
                                ? t('recipeWizard.summaryOpen')
                                : t('recipeWizard.summaryDone')}
                        </p>
                    </div>
                )}
            </div>

            {!embedded && (
                <div className="flex items-center gap-2 pt-1" style={{ borderTop: '1px solid var(--app-border)' }}>
                    <button
                        type="button"
                        disabled={at === 0}
                        onClick={() => setStep(at - 1)}
                        data-aura-wizard-back
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs disabled:opacity-40"
                        style={boxStyle}
                    >
                        <ChevronLeft size={13} /> {t('recipeWizard.back')}
                    </button>
                    <div className="flex-1" />
                    {at < total - 1 && (
                        <button
                            type="button"
                            onClick={() => setStep(at + 1)}
                            data-aura-wizard-next
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-white"
                            style={{ background: 'var(--accent)' }}
                        >
                            {t('recipeWizard.next')} <ChevronRight size={13} />
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
