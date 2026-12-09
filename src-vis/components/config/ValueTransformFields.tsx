import { useT, type TranslationKey } from '../../i18n';
import { useDatapoint } from '../../hooks/useDatapoint';
import {
    VALUE_TRANSFORM_PRESETS,
    applyValueTransform,
    chooseTransformPreset,
    selectedTransformPreset,
    toggleTransformSign,
    transformSign,
} from '../../utils/valueTransform';
import { TIME_DISPLAY_PRESETS, formatTimeDisplay, hasTimeDisplay } from '../../utils/timeDisplay';
import { applyValueExpr } from '../../utils/valueExpr';
import { useFnsVersion } from '../../hooks/useFnsVersion';
import { exprToString } from '../../utils/expr';
import { formatNum } from '../../utils/formatValue';

/** What the expression preview prints — an empty result says so instead of showing nothing. */
function exprPreview(v: unknown, t: (key: TranslationKey) => string): string {
    const s = exprToString(v);
    return s === '' ? t('cfg.valueTransform.empty') : s;
}

export interface ValueTransformPatch {
    valueFactor?: number;
    valueOffset?: number;
    /** Selected preset id (or 'custom') — disambiguates presets that share factor/offset (e.g. Wh→kWh vs W→kW). */
    valueTransform?: string;
    /** Expression over `dp`, only with `valueTransform: 'expr'` (lists). */
    valueExpr?: string;
    /** Only emitted when `fillUnit` is set and the chosen preset suggests a unit. */
    unit?: string;
    /** Time output preset id (or 'custom'); undefined / 'none' = plain value. */
    valueTimeFormat?: string;
    /** Token pattern, only used when `valueTimeFormat` is 'custom'. */
    valueTimePattern?: string;
    /** Move value + unit along the prefix ladder (850 Wh / 1.25 kWh); `false` switches a list default off. */
    valueAutoUnit?: boolean;
    /** Decimals above the smallest unit of the ladder; undefined = the normal decimals. */
    valueAutoUnitDecimals?: number;
}

/**
 * Preset dropdown + optional manual factor/offset inputs for display-only value
 * transformation. Stores the result as `valueFactor` / `valueOffset` (+ the
 * selected `valueTransform` id) on the caller's options/cell object via `onPatch`.
 */
export function ValueTransformFields({
    factor,
    offset,
    presetId,
    timeFormat,
    timePattern,
    allowTimeFormat = false,
    writable = false,
    dpId,
    onPatch,
    fillUnit = false,
    explicitNone = false,
    expr,
    allowExpr = false,
    autoUnit,
    autoUnitDecimals,
    inheritedAutoUnit = false,
    autoUnitFromSuffix = false,
    inputStyle,
    inputClassName = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none',
}: {
    factor?: number;
    offset?: number;
    /** Stored expression (preset 'expr'). */
    expr?: string;
    /** Offer "Ausdruck…" — only where the renderer applies it (the lists, issue #794). */
    allowExpr?: boolean;
    /** Stored automatic unit switch (offered together with the time format: text targets only). */
    autoUnit?: boolean;
    /** Stored decimals above the smallest unit of the ladder. */
    autoUnitDecimals?: number;
    /** A list-wide automatic unit is in effect — the entry inherits it until it says otherwise. */
    inheritedAutoUnit?: boolean;
    /** The target has no unit field, its suffix is the unit (custom dp cell). */
    autoUnitFromSuffix?: boolean;
    /** Stored selection id; takes precedence over factor/offset matching. */
    presetId?: string;
    /** Stored time output preset id (or 'custom'). */
    timeFormat?: string;
    /** Stored token pattern for the 'custom' time format. */
    timePattern?: string;
    /** Show the time-formatting section — only for targets that render the value as text. */
    allowTimeFormat?: boolean;
    /** The target also WRITES its datapoint (slider, knob, dimmer, number input): the
     *  conversion then runs both ways and the wording says so (issue #682). */
    writable?: boolean;
    /** Datapoint reference of the edited target; drives the live preview. */
    dpId?: string;
    onPatch: (patch: ValueTransformPatch) => void;
    /** When true, selecting a preset also fills the `unit` field. */
    fillUnit?: boolean;
    /** Store "Keine" as the literal 'none' instead of clearing the field. Needed
     *  where a wider default exists (list-wide transform) that must be switched
     *  off for this target rather than merely left unset. */
    explicitNone?: boolean;
    inputStyle?: React.CSSProperties;
    inputClassName?: string;
}) {
    const t = useT();
    // Live value of the edited datapoint so the automatic time detection is verifiable
    // right here. Passing an empty ref is a no-op in the hook.
    const { value: previewVal } = useDatapoint(allowTimeFormat || allowExpr ? (dpId ?? '') : '');
    // "Draw as negative" is the SIGN of the factor, not a flag of its own — see `transformSign`.
    // The dropdown picks the conversion, the checkbox flips it below the zero line (issue #594).
    const inverted = transformSign(factor) === -1;
    const rawSelected = selectedTransformPreset(presetId, factor, offset);
    // A config carried over from a list into a widget without expressions falls back to "Keine".
    const selected = rawSelected === 'expr' && !allowExpr ? 'none' : rawSelected;
    const isExpr = selected === 'expr';
    const ops = { formatNum: (n: number, d: number) => formatNum(n, d), decimals: 2, t };
    // Re-render the preview once Custom JS registered a `callback()` function (#794).
    useFnsVersion();

    const sty: React.CSSProperties = inputStyle ?? {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
    };
    const labelSty = { color: 'var(--text-secondary)' };

    const choose = (id: string) => {
        const { unit, ...patch } = chooseTransformPreset(id, { factor, offset }, explicitNone);
        onPatch(fillUnit && unit ? { ...patch, unit } : patch);
    };

    /** Flip the sign of whatever conversion is configured; ×1 becomes ×−1 and back. */
    const toggleInvert = () => onPatch(toggleTransformSign({ factor, offset, presetId }));

    const selectedTime = hasTimeDisplay(timeFormat) ? (timeFormat as string) : 'none';
    const chooseTime = (id: string) => {
        if (id === 'none') {
            onPatch({ valueTimeFormat: explicitNone ? 'none' : undefined, valueTimePattern: undefined });
            return;
        }
        onPatch({
            valueTimeFormat: id,
            valueTimePattern: id === 'custom' ? (timePattern ?? 'dd.MM.yyyy HH:mm') : undefined,
        });
    };

    // Checked = in effect here, own setting or the list's. Only a deviation from the list is stored.
    const autoOn = autoUnit ?? inheritedAutoUnit;
    const toggleAutoUnit = () => {
        const next = !autoOn;
        onPatch({
            valueAutoUnit: next === inheritedAutoUnit ? undefined : next,
            valueAutoUnitDecimals: next ? autoUnitDecimals : undefined,
        });
    };

    // Preview runs the same order as the renderers: factor/offset first, then time format.
    const previewText = (() => {
        if (!allowTimeFormat || selectedTime === 'none') return null;
        if (!dpId?.trim()) return t('cfg.valueTransform.noDp');
        const transformed = isExpr
            ? applyValueExpr(previewVal, expr, ops)
            : applyValueTransform(previewVal, factor, offset);
        const formatted = formatTimeDisplay(transformed, selectedTime, t, timePattern);
        return formatted ?? t('cfg.valueTransform.notATime');
    })();

    return (
        <div className="flex flex-col gap-2">
            <div>
                <label className="text-[11px] mb-1 block" style={labelSty}>
                    {writable ? t('cfg.valueTransform.labelWritable') : t('cfg.valueTransform.labelDisplay')}
                </label>
                <select
                    value={selected}
                    onChange={(e) => choose(e.target.value)}
                    className={inputClassName}
                    style={sty}
                >
                    {VALUE_TRANSFORM_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                            {t(p.labelKey)}
                        </option>
                    ))}
                    <option value="custom">{t('cfg.valueTransform.custom')}</option>
                    {allowExpr && <option value="expr">{t('cfg.valueTransform.exprOption')}</option>}
                </select>
            </div>
            {isExpr && (
                <div>
                    <label className="text-[11px] mb-1 block" style={labelSty}>
                        {t('cfg.valueTransform.expr')}
                    </label>
                    <input
                        type="text"
                        value={expr ?? ''}
                        onChange={(e) => onPatch({ valueTransform: 'expr', valueExpr: e.target.value || undefined })}
                        placeholder="dp.objektName * 0.4 | fixed(2)"
                        spellCheck={false}
                        className={`${inputClassName} font-mono`}
                        style={sty}
                    />
                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                        <code>dp</code> {t('cfg.valueTransform.exprHint1')} <code>dp.feld</code>{' '}
                        {t('cfg.valueTransform.exprHint2')} <code>dp.liste[0].feld</code>
                        {t('cfg.valueTransform.exprHint3')} <code>? :</code>, <code>round()</code>{' '}
                        {t('cfg.valueTransform.exprHint4')} <code>|</code>: <code>fixed(2)</code>, <code>round(1)</code>
                        , <code>formatValue(2)</code>, <code>upper</code>…
                    </p>
                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                        {t('cfg.valueTransform.exprCustom1')} <code>aura.registerFn('name', (dp) =&gt; …)</code>{' '}
                        {t('cfg.valueTransform.exprCustom2')} <code>callback("name", dp)</code>
                        {t('cfg.valueTransform.exprCustom3')}
                    </p>
                    {dpId?.trim() && (
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.valueTransform.preview')}{' '}
                            <span className="font-mono" style={{ color: 'var(--text-primary)' }}>
                                {exprPreview(applyValueExpr(previewVal, expr, ops), t)}
                            </span>
                        </p>
                    )}
                </div>
            )}
            {/* Drawing below the zero line is a chart idea (#594) — on a control it would only
                mean "scale runs backwards", which "Eigene…" with a negative factor already says. */}
            {!writable && !isExpr && (
                <label className="flex items-center gap-2 text-[11px] cursor-pointer" style={labelSty}>
                    <input type="checkbox" checked={inverted} onChange={toggleInvert} className="cursor-pointer" />
                    {t('cfg.valueTransform.negative')}
                </label>
            )}
            {selected === 'custom' && (
                <div className="flex gap-2">
                    <div className="flex-1">
                        <label className="text-[11px] mb-1 block" style={labelSty}>
                            {t('cfg.valueTransform.factor')}
                        </label>
                        <input
                            type="number"
                            step="any"
                            value={factor ?? 1}
                            onChange={(e) =>
                                onPatch({
                                    valueTransform: 'custom',
                                    valueFactor: e.target.value === '' ? undefined : Number(e.target.value),
                                    valueOffset: offset,
                                })
                            }
                            className={inputClassName}
                            style={sty}
                        />
                    </div>
                    <div className="flex-1">
                        <label className="text-[11px] mb-1 block" style={labelSty}>
                            {t('cfg.valueTransform.offset')}
                        </label>
                        <input
                            type="number"
                            step="any"
                            value={offset ?? 0}
                            onChange={(e) =>
                                onPatch({
                                    valueTransform: 'custom',
                                    valueFactor: factor,
                                    valueOffset: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                            }
                            className={inputClassName}
                            style={sty}
                        />
                    </div>
                </div>
            )}
            {!isExpr && (
                <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                    {writable ? t('cfg.valueTransform.hintWritable') : t('cfg.valueTransform.hintDisplay')}
                </p>
            )}
            {allowTimeFormat && (
                <div className="flex flex-col gap-2 pt-2" style={{ borderTop: '1px solid var(--app-border)' }}>
                    <label className="flex items-center gap-2 text-[11px] cursor-pointer" style={labelSty}>
                        <input
                            type="checkbox"
                            checked={autoOn}
                            onChange={toggleAutoUnit}
                            className="cursor-pointer"
                            data-testid="value-auto-unit"
                        />
                        {t('cfg.valueTransform.autoUnit')}
                    </label>
                    {autoOn && (
                        <>
                            <div>
                                <label className="text-[11px] mb-1 block" style={labelSty}>
                                    {t('cfg.valueTransform.autoUnitDecimals')}
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    max={6}
                                    step={1}
                                    value={autoUnitDecimals ?? ''}
                                    placeholder={t('cfg.valueTransform.autoUnitDecimalsPh')}
                                    onChange={(e) =>
                                        onPatch({
                                            // Own decimals need an own switch, or the list's pair would win.
                                            valueAutoUnit: true,
                                            valueAutoUnitDecimals:
                                                e.target.value === ''
                                                    ? undefined
                                                    : Math.max(0, Math.min(6, Math.round(Number(e.target.value)))),
                                        })
                                    }
                                    className={inputClassName}
                                    style={sty}
                                />
                            </div>
                            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                                {autoUnitFromSuffix
                                    ? t('cfg.valueTransform.autoUnitSuffix')
                                    : t('cfg.valueTransform.autoUnitUnit')}{' '}
                                {t('cfg.valueTransform.autoUnitHint')}
                            </p>
                        </>
                    )}
                    <div>
                        <label className="text-[11px] mb-1 block" style={labelSty}>
                            {t('cfg.valueTransform.timeFormatting')}
                        </label>
                        <select
                            value={selectedTime}
                            onChange={(e) => chooseTime(e.target.value)}
                            className={inputClassName}
                            style={sty}
                        >
                            {TIME_DISPLAY_PRESETS.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {t(p.labelKey)}
                                </option>
                            ))}
                            <option value="custom">{t('historytable.cfg.colCustomPattern')}</option>
                        </select>
                    </div>
                    {selectedTime === 'custom' && (
                        <div>
                            <input
                                type="text"
                                value={timePattern ?? ''}
                                onChange={(e) =>
                                    onPatch({
                                        valueTimeFormat: 'custom',
                                        valueTimePattern: e.target.value || undefined,
                                    })
                                }
                                placeholder="dd.MM.yyyy HH:mm"
                                className={`${inputClassName} font-mono`}
                                style={sty}
                            />
                            <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                                {t('cfg.valueTransform.timeTokens')}
                            </p>
                        </div>
                    )}
                    {previewText && (
                        <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.valueTransform.preview')}{' '}
                            <span style={{ color: 'var(--text-primary)' }}>{previewText}</span>
                        </p>
                    )}
                    <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                        {t('cfg.valueTransform.timeAutoHint')}
                    </p>
                </div>
            )}
        </div>
    );
}
