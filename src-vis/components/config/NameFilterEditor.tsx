import { useMemo } from 'react';
import { Plus, Trash2, ChevronUp, ChevronDown, Eye, EyeOff, TriangleAlert } from 'lucide-react';
import {
    formatItemName,
    finishItemName,
    hasLiveToken,
    parseRegex,
    NAME_FILTER_FIELDS,
    type NameFilterField,
    type NameFilterOp,
    type NameFilterRule,
    type NameSource,
} from '../../utils/nameFilter';
import { useDpTokenResolver } from '../widgets/DynamicTitle';
import { useDpNameVarsList } from '../../hooks/useDpNameVars';
import { useT, type TranslationKey } from '../../i18n';
import type { Translate } from '../../utils/deFallback';

/**
 * Rule-list editor for a widget's name pattern. Each rule reshapes one token value
 * (<Raum>, <Gerät>, …) before it is substituted into the pattern; rules on "Ergebnis" run on
 * the finished label. Order matters — rules on the same field chain.
 *
 * The preview calls the very same formatItemName the widget uses, on real datapoints the
 * owning panel passes in, so it cannot drift from what the widget renders.
 */

interface OpMeta {
    op: NameFilterOp;
    labelKey: TranslationKey;
    /** undefined = no first input */
    valueLabelKey?: TranslationKey;
    valuePh?: string;
    valueOptions?: { v: string; labelKey: TranslationKey }[];
    value2LabelKey?: TranslationKey;
    value2Ph?: string;
    /** Placeholder of the second input when it is words, not a technical sample. */
    value2PhKey?: TranslationKey;
    /** value is a regex → validate and show the error state */
    regex?: boolean;
    hintKey?: TranslationKey;
    /** Append the "›" separator hint after the own hint. */
    sepHint?: boolean;
}

const OPS: OpMeta[] = [
    {
        op: 'remove',
        labelKey: 'cfg.nameFilter.op.remove',
        valueLabelKey: 'endpoints.dp.typeText',
        valuePh: 'ACTUAL_',
        sepHint: true,
    },
    {
        op: 'replace',
        labelKey: 'cfg.nameFilter.op.replace',
        valueLabelKey: 'autolist.search',
        valuePh: '_',
        value2LabelKey: 'iconPicker.customReplace',
        value2PhKey: 'cfg.nameFilter.space',
        sepHint: true,
    },
    {
        op: 'keepBefore',
        labelKey: 'cfg.nameFilter.op.keepBefore',
        valueLabelKey: 'cfg.nameFilter.separator',
        valuePh: ' ',
        hintKey: 'cfg.nameFilter.hint.keepBefore',
        sepHint: true,
    },
    {
        op: 'keepAfter',
        labelKey: 'cfg.nameFilter.op.keepAfter',
        valueLabelKey: 'cfg.nameFilter.separator',
        valuePh: '.',
        hintKey: 'cfg.nameFilter.hint.keepAfter',
        sepHint: true,
    },
    {
        op: 'segment',
        labelKey: 'cfg.nameFilter.op.segment',
        valueLabelKey: 'cfg.nameFilter.separator',
        valuePh: '.',
        value2LabelKey: 'cfg.nameFilter.segmentNo',
        value2Ph: '-1',
        hintKey: 'cfg.nameFilter.hint.segment',
        sepHint: true,
    },
    {
        op: 'stripPrefix',
        labelKey: 'cfg.nameFilter.op.stripPrefix',
        valueLabelKey: 'historytable.cfg.colPrefix',
        valuePh: 'zigbee.0.',
    },
    {
        op: 'stripSuffix',
        labelKey: 'cfg.nameFilter.op.stripSuffix',
        valueLabelKey: 'historytable.cfg.colSuffix',
        valuePh: '_STATE',
    },
    { op: 'firstWords', labelKey: 'cfg.nameFilter.op.firstWords', valueLabelKey: 'widgetLayouts.count', valuePh: '1' },
    { op: 'lastWords', labelKey: 'cfg.nameFilter.op.lastWords', valueLabelKey: 'widgetLayouts.count', valuePh: '2' },
    {
        op: 'stripDigits',
        labelKey: 'cfg.nameFilter.op.stripDigits',
        hintKey: 'cfg.nameFilter.hint.stripDigits',
    },
    {
        op: 'case',
        labelKey: 'cfg.nameFilter.op.case',
        valueLabelKey: 'cfg.nameFilter.variant',
        valueOptions: [
            { v: 'title', labelKey: 'cfg.nameFilter.case.title' },
            { v: 'lower', labelKey: 'cfg.nameFilter.case.lower' },
            { v: 'upper', labelKey: 'cfg.nameFilter.case.upper' },
        ],
    },
    {
        op: 'regexExtract',
        labelKey: 'cfg.nameFilter.op.regexExtract',
        valueLabelKey: 'cfg.nameFilter.regex',
        valuePh: '/^(\\w+)_/',
        regex: true,
        hintKey: 'cfg.nameFilter.hint.regexExtract',
    },
    {
        op: 'regexReplace',
        labelKey: 'cfg.nameFilter.op.regexReplace',
        valueLabelKey: 'cfg.nameFilter.regex',
        valuePh: '/^(ACTUAL|SET)_/i',
        regex: true,
        value2LabelKey: 'iconPicker.customReplace',
        value2PhKey: 'cfg.nameFilter.emptyRemoves',
        hintKey: 'cfg.nameFilter.hint.regexReplace',
    },
];

const OP_META = new Map<NameFilterOp, OpMeta>(OPS.map((o) => [o.op, o]));

/** Hint line of an action: its own text plus — where it applies — the "›" hint (#950). */
function opHint(meta: OpMeta, t: Translate): string {
    return [meta.hintKey && t(meta.hintKey), meta.sepHint && t('cfg.nameFilter.hint.sep')].filter(Boolean).join(' ');
}

/** The tokens are what the pattern contains — only the result pseudo-field gets a translated label. */
function fieldLabel(f: NameFilterField, t: Translate): string {
    return f === 'Ergebnis' ? t('cfg.nameFilter.field.result') : `<${f}>`;
}

/** One-click starters — the entry point for users who do not want to touch regex. */
const PRESETS: { labelKey: TranslationKey; rules: Omit<NameFilterRule, 'id'>[] }[] = [
    {
        labelKey: 'cfg.nameFilter.preset.actualPrefix',
        rules: [{ field: 'DPName', op: 'regexReplace', value: '/^(ACTUAL|SET|CURRENT)_/i', value2: '' }],
    },
    {
        labelKey: 'cfg.nameFilter.preset.underscores',
        rules: [{ field: 'DPName', op: 'replace', value: '_', value2: ' ' }],
    },
    { labelKey: 'cfg.nameFilter.case.title', rules: [{ field: 'DPName', op: 'case', value: 'title' }] },
    {
        labelKey: 'cfg.nameFilter.preset.lastIdSegment',
        rules: [{ field: 'ID', op: 'segment', value: '.', value2: '-1' }],
    },
    {
        // Serials are trailing alphanumeric blocks that contain at least one digit — the
        // lookahead keeps normal upper-case words ("… SCHLAFEN") from being stripped.
        labelKey: 'cfg.nameFilter.preset.serial',
        rules: [{ field: 'Gerät', op: 'regexReplace', value: '/\\s+(?=[A-Z0-9]*\\d)[A-Z0-9]{6,}$/', value2: '' }],
    },
    // hm-rega names channels "<Gerät>:<Kanal>" ("EG_Küche_Fenster:1").
    {
        labelKey: 'cfg.nameFilter.preset.hmChannel',
        rules: [{ field: 'Gerät', op: 'regexReplace', value: '/:\\d+$/', value2: '' }],
    },
    { labelKey: 'cfg.nameFilter.preset.firstWord', rules: [{ field: 'Gerät', op: 'firstWords', value: '1' }] },
    { labelKey: 'cfg.nameFilter.preset.noDigits', rules: [{ field: 'Gerät', op: 'stripDigits' }] },
    // The "›" in composed names is not on the keyboard (#950) — these need no typing.
    // On 'Ergebnis' so they work whatever the name pattern looks like.
    {
        labelKey: 'cfg.nameFilter.preset.onlyDevice',
        rules: [{ field: 'Ergebnis', op: 'segment', value: ' › ', value2: '1' }],
    },
    {
        labelKey: 'cfg.nameFilter.preset.onlyDatapoint',
        rules: [{ field: 'Ergebnis', op: 'segment', value: ' › ', value2: '-1' }],
    },
    {
        labelKey: 'cfg.nameFilter.preset.sepToSpace',
        rules: [{ field: 'Ergebnis', op: 'replace', value: ' › ', value2: ' ' }],
    },
];

const newId = () => `nf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** A value made of spaces looks like an empty field — say so next to the label. */
function wsNote(v: string | undefined, t: Translate): string {
    if (!v || !/^\s+$/.test(v)) return '';
    return v.length === 1 ? ` · ${t('cfg.nameFilter.space')}` : ` · ${t('cfg.nameFilter.spaces', { n: v.length })}`;
}

/** A translation whose `<b>…</b>` parts render as <strong>. */
function withStrong(text: string): React.ReactNode {
    return text.split(/<b>(.*?)<\/b>/).map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));
}

const inputCls = 'w-full text-xs rounded-lg px-2 py-1.5 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const microLabelCls = 'text-[10px] mb-0.5 block';
const microLabelStyle: React.CSSProperties = { color: 'var(--text-secondary)' };

function IconBtn({
    onClick,
    title,
    disabled,
    danger,
    children,
}: {
    onClick: () => void;
    title: string;
    disabled?: boolean;
    danger?: boolean;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={title}
            disabled={disabled}
            className="w-6 h-6 flex items-center justify-center rounded-md hover:opacity-80 shrink-0"
            style={{
                background: 'var(--app-bg)',
                border: '1px solid var(--app-border)',
                color: danger ? '#ef4444' : 'var(--text-secondary)',
                opacity: disabled ? 0.35 : 1,
                cursor: disabled ? 'default' : 'pointer',
            }}
        >
            {children}
        </button>
    );
}

interface Props {
    rules: NameFilterRule[];
    pattern?: string;
    /** Real datapoints of the owning widget, already sliced to a handful of examples. */
    samples: NameSource[];
    /** How many datapoints exist in total, for the "x von y" hint. */
    sampleTotal: number;
    onChange: (rules: NameFilterRule[]) => void;
    /** Leave out the preview - the owner shows its own (status overview "Namen" tab). */
    hidePreview?: boolean;
}

export function NameFilterEditor({ rules, pattern, samples, sampleTotal, onChange, hidePreview }: Props) {
    const t = useT();
    const rulesKey = JSON.stringify(rules);
    // Effective template — formatItemName assumes <Name> when no pattern is set.
    const effectivePattern = pattern || '<Name>';
    /** A rule on a token the pattern never uses can't do anything — that needs its own message. */
    const fieldMissing = (field: NameFilterField) => {
        if (field === 'Ergebnis') return false;
        const token = field === 'Gerät' ? 'Ger(?:ä|ae)t' : field;
        return !new RegExp(`<${token}>`, 'i').test(effectivePattern);
    };
    // The object names behind `{{parentname}}` & co. (#888), loaded as in the widget.
    const nameVars = useDpNameVarsList(
        samples.map((s) => s.id),
        pattern,
    );
    const withNames = (s: NameSource): NameSource => (nameVars[s.id] ? { ...s, nameVars: nameVars[s.id] } : s);
    const rawPreview = useMemo(
        () => samples.map((s) => ({ id: s.id, before: s.name, after: formatItemName(withNames(s), pattern, rules) })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [samples, pattern, rulesKey, nameVars],
    );
    // The widget resolves `[[dp]]` tokens live and only then runs the 'Ergebnis' rules —
    // the preview mirrors both steps, otherwise a pattern like `[[{{parent}}.DeviceName]]`
    // would preview as raw brackets and its result rules would look dead.
    const resolveDpTokens = useDpTokenResolver(rawPreview.map((p) => p.after));
    const finish = (raw: string, fallback: string, rs: NameFilterRule[]) =>
        hasLiveToken(raw) ? finishItemName(resolveDpTokens(raw, fallback), rs, fallback) : raw;
    const preview = rawPreview.map((p) => ({ ...p, after: finish(p.after, p.before, rules) }));

    // A rule that changes nothing in any example is almost always a typo — flag it.
    // Compared on the FINISHED label (not memoised, so it follows the live values): an
    // 'Ergebnis' rule on a `[[dp]]` pattern only bites after the value is in, and would
    // otherwise be reported as dead.
    const label = (s: NameSource, rs: NameFilterRule[]) =>
        finish(formatItemName(withNames(s), pattern, rs), s.name, rs);
    const ineffective = rules.map((r, i) => {
        if (r.disabled || !samples.length) return false;
        const without = rules.map((x, j) => (j === i ? { ...x, disabled: true } : x));
        return samples.every((s) => label(s, rules) === label(s, without));
    });

    const update = (i: number, patch: Partial<NameFilterRule>) =>
        onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    const remove = (i: number) => onChange(rules.filter((_, j) => j !== i));
    const move = (i: number, dir: -1 | 1) => {
        const next = [...rules];
        const j = i + dir;
        if (j < 0 || j >= next.length) return;
        [next[i], next[j]] = [next[j], next[i]];
        onChange(next);
    };
    const add = () => onChange([...rules, { id: newId(), field: 'DPName', op: 'remove', value: '' }]);
    const addPreset = (p: (typeof PRESETS)[number]) =>
        onChange([...rules, ...p.rules.map((r) => ({ ...r, id: newId() }))]);

    return (
        <div className="space-y-3">
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {withStrong(t('cfg.nameFilter.intro'))}
            </p>

            {/* ── Rules ── */}
            {rules.length === 0 && (
                <p
                    className="text-[11px] rounded-lg px-2.5 py-2"
                    style={{ background: 'var(--app-bg)', color: 'var(--text-secondary)' }}
                >
                    {t('cfg.nameFilter.noRules')}
                </p>
            )}
            <div className="space-y-2">
                {rules.map((rule, i) => {
                    const meta = OP_META.get(rule.op);
                    const regexBad = !!meta?.regex && !!rule.value?.trim() && !parseRegex(rule.value);
                    return (
                        <div
                            key={rule.id}
                            className="rounded-lg p-2 space-y-1.5"
                            style={{
                                background: 'var(--app-bg)',
                                border: `1px solid ${regexBad ? '#ef4444' : 'var(--app-border)'}`,
                                opacity: rule.disabled ? 0.5 : 1,
                            }}
                        >
                            <div className="flex items-start gap-1.5">
                                <div className="flex-1 min-w-0 grid grid-cols-2 gap-1.5">
                                    <div>
                                        <label className={microLabelCls} style={microLabelStyle}>
                                            {t('dashboard.brokenDps.colField')}
                                        </label>
                                        <select
                                            value={rule.field}
                                            onChange={(e) => update(i, { field: e.target.value as NameFilterField })}
                                            className={inputCls}
                                            style={inputStyle}
                                        >
                                            {NAME_FILTER_FIELDS.map((f) => (
                                                <option key={f} value={f}>
                                                    {fieldLabel(f, t)}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className={microLabelCls} style={microLabelStyle}>
                                            {t('cfg.nameFilter.action')}
                                        </label>
                                        <select
                                            value={rule.op}
                                            onChange={(e) => {
                                                const op = e.target.value as NameFilterOp;
                                                const m = OP_META.get(op);
                                                // Reset the inputs — a value from another action rarely fits.
                                                update(i, { op, value: m?.valueOptions?.[0]?.v ?? '', value2: '' });
                                            }}
                                            className={inputCls}
                                            style={inputStyle}
                                        >
                                            {OPS.map((o) => (
                                                <option key={o.op} value={o.op}>
                                                    {t(o.labelKey)}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    {(meta?.valueLabelKey || meta?.value2LabelKey) && (
                                        <>
                                            {meta.valueLabelKey && (
                                                <div>
                                                    <label className={microLabelCls} style={microLabelStyle}>
                                                        {t(meta.valueLabelKey)}
                                                        {wsNote(rule.value, t)}
                                                    </label>
                                                    {meta.valueOptions ? (
                                                        <select
                                                            value={rule.value ?? meta.valueOptions[0].v}
                                                            onChange={(e) => update(i, { value: e.target.value })}
                                                            className={inputCls}
                                                            style={inputStyle}
                                                        >
                                                            {meta.valueOptions.map((o) => (
                                                                <option key={o.v} value={o.v}>
                                                                    {t(o.labelKey)}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    ) : (
                                                        <input
                                                            type="text"
                                                            value={rule.value ?? ''}
                                                            onChange={(e) => update(i, { value: e.target.value })}
                                                            placeholder={meta.valuePh}
                                                            className={inputCls}
                                                            style={inputStyle}
                                                        />
                                                    )}
                                                </div>
                                            )}
                                            {meta.value2LabelKey && (
                                                <div>
                                                    <label className={microLabelCls} style={microLabelStyle}>
                                                        {t(meta.value2LabelKey)}
                                                        {wsNote(rule.value2, t)}
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={rule.value2 ?? ''}
                                                        onChange={(e) => update(i, { value2: e.target.value })}
                                                        placeholder={
                                                            meta.value2PhKey ? t(meta.value2PhKey) : meta.value2Ph
                                                        }
                                                        className={inputCls}
                                                        style={inputStyle}
                                                    />
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                                <div className="flex flex-col gap-1 pt-4">
                                    <div className="flex gap-1">
                                        <IconBtn
                                            onClick={() => move(i, -1)}
                                            title={t('common.moveUp')}
                                            disabled={i === 0}
                                        >
                                            <ChevronUp size={13} />
                                        </IconBtn>
                                        <IconBtn
                                            onClick={() => move(i, 1)}
                                            title={t('common.moveDown')}
                                            disabled={i === rules.length - 1}
                                        >
                                            <ChevronDown size={13} />
                                        </IconBtn>
                                    </div>
                                    <div className="flex gap-1">
                                        <IconBtn
                                            onClick={() => update(i, { disabled: !rule.disabled })}
                                            title={t(
                                                rule.disabled
                                                    ? 'cfg.nameFilter.ruleEnable'
                                                    : 'cfg.nameFilter.ruleDisable',
                                            )}
                                        >
                                            {rule.disabled ? <EyeOff size={13} /> : <Eye size={13} />}
                                        </IconBtn>
                                        <IconBtn
                                            onClick={() => remove(i)}
                                            title={t('cfg.nameFilter.ruleDelete')}
                                            danger
                                        >
                                            <Trash2 size={13} />
                                        </IconBtn>
                                    </div>
                                </div>
                            </div>
                            {regexBad ? (
                                <p className="text-[10px] flex items-center gap-1" style={{ color: '#ef4444' }}>
                                    <TriangleAlert size={11} /> {t('cfg.nameFilter.regexInvalid')}
                                </p>
                            ) : (
                                <div className="flex items-center gap-2 flex-wrap">
                                    {meta && (meta.hintKey || meta.sepHint) && (
                                        <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                            {opHint(meta, t)}
                                        </p>
                                    )}
                                    {fieldMissing(rule.field) ? (
                                        <span
                                            className="text-[10px] flex items-center gap-1"
                                            style={{ color: '#f59e0b' }}
                                        >
                                            <TriangleAlert size={11} />
                                            {t('cfg.nameFilter.fieldMissing', {
                                                field: fieldLabel(rule.field, t),
                                                pattern: effectivePattern,
                                            })}
                                        </span>
                                    ) : (
                                        ineffective[i] && (
                                            <span
                                                className="text-[10px] px-1.5 py-0.5 rounded-full"
                                                style={{
                                                    background:
                                                        'color-mix(in srgb, var(--text-secondary) 15%, transparent)',
                                                    color: 'var(--text-secondary)',
                                                }}
                                            >
                                                {t('cfg.nameFilter.noEffect')}
                                            </span>
                                        )
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* ── Add + presets ── */}
            <div className="space-y-1.5">
                <button
                    type="button"
                    onClick={add}
                    className="flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 hover:opacity-80"
                    style={{ background: 'var(--accent)', color: '#fff' }}
                >
                    <Plus size={13} /> {t('cfg.nameFilter.ruleAdd')}
                </button>
                <div>
                    <p className={microLabelCls} style={microLabelStyle}>
                        {t('cfg.nameFilter.presets')}
                    </p>
                    <div className="flex flex-wrap gap-1">
                        {PRESETS.map((p) => (
                            <button
                                key={p.labelKey}
                                type="button"
                                onClick={() => addPreset(p)}
                                className="text-[10px] px-2 py-1 rounded-full hover:opacity-80"
                                style={{
                                    background: 'var(--app-bg)',
                                    border: '1px solid var(--app-border)',
                                    color: 'var(--text-secondary)',
                                }}
                            >
                                + {t(p.labelKey)}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* ── Live preview ── */}
            <div className={hidePreview ? 'hidden' : 'pt-2'} style={{ borderTop: '1px solid var(--app-border)' }}>
                <p className="text-[11px] font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    {t('echart.preview')}{' '}
                    <span className="font-normal opacity-70">
                        {sampleTotal > 0
                            ? `(${t('cfg.nameFilter.sampleCount', { n: preview.length, total: sampleTotal })})`
                            : ''}
                    </span>
                </p>
                {preview.length === 0 ? (
                    <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.nameFilter.noMatches')}
                    </p>
                ) : (
                    <div className="space-y-1">
                        {preview.map((p) => (
                            <div key={p.id} className="text-[11px] leading-tight">
                                <div className="truncate" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                    {p.before}
                                </div>
                                <div className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                                    → {p.after}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
