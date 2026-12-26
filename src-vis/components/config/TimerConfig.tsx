/**
 * Configuration panel for the Zeitschaltuhr widget — shown in the widget edit
 * sidebar (admin scope). Admins set the target datapoint and value here; the
 * dashboard user only manages the schedule (events) directly on the widget.
 *
 * Also exposes the global holiday/vacation DPs used by the per-event filters.
 */
import { useState } from 'react';
import { Database, Plus, X } from 'lucide-react';
import type { TimerEventValueOption, TimerExtraTargetValue, WidgetConfig } from '../../types';
import { DatapointPicker } from './DatapointPicker';
import { IconPickerModal } from './IconPickerModal';
import { lucidePascalToIconify } from '../../utils/iconifyLoader';
import { AuraIcon } from '../common/AuraIcon';
import { ConfigSection, SubGroup } from './ConfigSection';
import { useT, type TranslationKey } from '../../i18n';
import { VisibleFieldsSection } from './VisibleFieldsSection';
import { Unavailable } from './Unavailable';
import { AnnouncementOutputsEditor } from './AnnouncementOutputsEditor';
import { TimerValueListEditor } from './TimerValueListEditor';
import { TimerTimeZoneHint } from '../widgets/TimerTimeZoneHint';
import type { AnnouncementOutput } from '../../utils/announcements';
import { useTimerTargetMetas } from '../../hooks/useTimerTargetMeta';
import {
    cleanExtraTargetValues,
    extraTargetValue,
    invertedTimerValue,
    mismatchedTimerValue,
} from '../../utils/timerValue';

/** A translation whose <b>…</b> parts render bold. */
function withBold(text: string): React.ReactNode {
    return text.split(/<b>(.*?)<\/b>/).map((part, i) => (i % 2 === 1 ? <b key={i}>{part}</b> : part));
}

function toIconifyId(name: string): string {
    if (!name) return '';
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

interface Props {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}

// A number picks into extraTargetDps at that index (#774).
type PickerTarget = 'target' | 'holidays' | 'vacation' | number;

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
// Small number fields (delay per DP, #974): fixed width — inputCls' w-full would win over w-14.
const smallInputCls = 'w-14 shrink-0 min-w-0 text-xs rounded-lg px-1.5 py-2 text-right tabular-nums focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const labelCls = 'text-[11px] mb-1 block';
const labelStyle: React.CSSProperties = { color: 'var(--text-secondary)' };
const hintCls = 'text-[10px] mt-0.5';
const hintStyle: React.CSSProperties = { color: 'var(--text-secondary)', opacity: 0.7 };

// Example DP values for the special-day lists — collapsed by default to keep the panel short.
const HOLIDAY_EXAMPLES: { titleKey: TranslationKey; value: string }[] = [
    { titleKey: 'cfg.timer.ex.holidayBool', value: 'true' },
    {
        titleKey: 'cfg.timer.ex.days',
        value: '[\n  "2026-01-01",\n  "2026-04-03",\n  "2026-12-25",\n  "2026-12-26"\n]',
    },
    { titleKey: 'cfg.timer.ex.withRange', value: '[\n  "2026-01-01",\n  "2026-12-24/2026-12-26"\n]' },
];
const VACATION_EXAMPLES: { titleKey: TranslationKey; value: string }[] = [
    { titleKey: 'cfg.timer.ex.vacationBool', value: 'true' },
    {
        titleKey: 'cfg.timer.ex.ranges',
        value: '[\n  "2026-07-20/2026-08-07",\n  "2026-10-26/2026-10-30"\n]',
    },
    { titleKey: 'cfg.timer.ex.mixed', value: '[\n  "2026-05-15",\n  "2026-07-20/2026-08-07"\n]' },
    {
        titleKey: 'cfg.timer.ex.object',
        value: '[\n  { "from": "2026-07-20", "to": "2026-08-07" }\n]',
    },
];

function SpecialDayExamples({ examples }: { examples: { titleKey: TranslationKey; value: string }[] }) {
    const t = useT();
    return (
        <details className="mt-1">
            <summary className="text-[10px] cursor-pointer select-none" style={{ color: 'var(--text-secondary)' }}>
                {t('countdown.cfg.examples')}
            </summary>
            <div className="mt-1 space-y-1">
                {examples.map((ex) => (
                    <div key={ex.titleKey}>
                        <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            {t(ex.titleKey)}
                        </p>
                        <pre
                            className="text-[10px] px-2 py-1 rounded-md font-mono whitespace-pre-wrap"
                            style={{
                                background: 'var(--app-surface)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--app-border)',
                            }}
                        >
                            {ex.value}
                        </pre>
                    </div>
                ))}
            </div>
        </details>
    );
}

// Exception value (#757): written once while the special-day DP marks today.
function ExceptionValueField({
    value,
    disabled,
    placeholder,
    onChange,
}: {
    value: string;
    disabled: boolean;
    placeholder: string;
    onChange: (v: string) => void;
}) {
    const t = useT();
    return (
        <div className="mt-1.5" style={{ opacity: disabled ? 0.5 : 1 }}>
            <label className={labelCls} style={labelStyle}>
                {t('cfg.timer.exceptionValue')}
            </label>
            <input
                type="text"
                value={value}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                className={inputCls}
                style={inputStyle}
            />
            <p className={hintCls} style={hintStyle}>
                {t('cfg.timer.exceptionValueHint')}
            </p>
        </div>
    );
}

/** "Im Frontend bearbeitbar" switch under a special-day DP (#785). */
function FrontendEditableToggle({
    value,
    disabled,
    onChange,
}: {
    value: boolean;
    disabled: boolean;
    onChange: (v: boolean) => void;
}) {
    const t = useT();
    return (
        <div className="flex items-center justify-between mt-1.5" style={{ opacity: disabled ? 0.5 : 1 }}>
            <div className="min-w-0 pr-2">
                <p className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                    {t('cfg.timer.frontendEditable')}
                </p>
                <p className={hintCls} style={hintStyle}>
                    {t('cfg.timer.frontendEditableHint')}
                </p>
            </div>
            <button
                onClick={() => onChange(!value)}
                disabled={disabled}
                className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                style={{ background: value ? 'var(--accent)' : 'var(--app-border)' }}
            >
                <span
                    className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                    style={{ left: value ? '14px' : '2px' }}
                />
            </button>
        </div>
    );
}

/** A value the datapoint's type cannot take — "true / 5" goes out as text (#1135). */
function ValueTypeWarning({ raw, type }: { raw: string | undefined; type: string | undefined }) {
    const t = useT();
    if (raw === undefined) return null;
    return (
        <p className={hintCls} style={{ color: 'var(--accent-red)' }} data-testid="timer-value-mismatch">
            {t(type === 'boolean' ? 'cfg.timer.mismatchBoolean' : 'cfg.timer.mismatchNumber', { value: raw })}
        </p>
    );
}

export function TimerConfig({ config, onConfigChange }: Props) {
    const t = useT();
    const o = config.options ?? {};
    const targetDp = (o.targetDp as string | undefined) ?? '';
    const extraTargetDps = (o.extraTargetDps as string[] | undefined) ?? [];
    const value = (o.value as string | undefined) ?? 'true';
    const allowEventValue = o.allowEventValue === true;
    const allowEventAnnounce = o.allowEventAnnounce === true;
    const allowEventConditions = o.allowEventConditions === true;
    const announceTarget = o.announceTarget === 'all' ? 'all' : 'device';
    const announceOutputs = o.announceOutputs as AnnouncementOutput[] | undefined;
    const announceNoDevices = o.announceNoDevices === true;
    const reapplyOnStart = o.reapplyOnStart === true;
    const stateBaseId = o.stateBaseId as string | undefined;
    const holidaysDp = (o.holidaysDp as string | undefined) ?? '';
    const vacationDp = (o.vacationDp as string | undefined) ?? '';
    const holidaysValue = (o.holidaysValue as string | undefined) ?? '';
    const vacationValue = (o.vacationValue as string | undefined) ?? '';
    const holidaysEditable = o.holidaysEditable !== false;
    const vacationEditable = o.vacationEditable !== false;
    const addIcon = (o.addIcon as string | undefined) ?? '';
    const addIconSize = (o.addIconSize as number | undefined) ?? 16;

    const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
    const [iconPickerOpen, setIconPickerOpen] = useState(false);

    const setOpts = (patch: Record<string, unknown>) => onConfigChange({ ...config, options: { ...o, ...patch } });

    const setExtra = (next: string[]) => setOpts({ extraTargetDps: next.length > 0 ? next : undefined });
    // Delay per extra DP after the trigger (#974), index-aligned with extraTargetDps, in ms.
    const extraTargetDelays = (o.extraTargetDelays as number[] | undefined) ?? [];
    const delayOf = (i: number) => extraTargetDelays[i] ?? 0;
    const delaysPatch = (next: number[]) => ({
        extraTargetDelays: next.some((d) => d > 0) ? next : undefined,
    });
    const setDelay = (i: number, sec: string) => {
        const n = Number(sec);
        const ms = sec === '' || !Number.isFinite(n) || n <= 0 ? 0 : Math.min(600000, Math.round(n * 1000));
        setOpts(delaysPatch(extraTargetDps.map((_, j) => (j === i ? ms : delayOf(j)))));
    };
    // Own on/off value per extra DP (#1135), index-aligned with extraTargetDps.
    const extraTargetValues = (o.extraTargetValues as TimerExtraTargetValue[] | undefined) ?? [];
    const ownOf = (i: number): TimerExtraTargetValue => extraTargetValues[i] ?? {};
    const setOwn = (i: number, patch: TimerExtraTargetValue) =>
        setOpts({
            extraTargetValues: cleanExtraTargetValues(
                extraTargetDps.map((_, j) => (j === i ? { ...ownOf(j), ...patch } : ownOf(j))),
            ),
        });
    // Everything the main target can get, to tell values its type does not take.
    const mainValues = [
        value || 'true',
        ...(allowEventValue ? ((o.eventValues as TimerEventValueOption[] | undefined) ?? []).map((v) => v.value) : []),
    ];
    const metas = useTimerTargetMetas([targetDp, ...extraTargetDps].map((id) => id.trim()));
    const mainType = metas[targetDp.trim()]?.type;
    const extraMismatch = (i: number) =>
        mismatchedTimerValue(
            [...mainValues, ...mainValues.map(invertedTimerValue)].map((raw) => extraTargetValue(ownOf(i), raw)),
            metas[extraTargetDps[i].trim()]?.type,
        );
    const removeExtra = (i: number) => {
        const dps = extraTargetDps.filter((_, j) => j !== i);
        const delays = extraTargetDps.map((_, j) => delayOf(j)).filter((_, j) => j !== i);
        const values = extraTargetDps.map((_, j) => ownOf(j)).filter((_, j) => j !== i);
        setOpts({
            extraTargetDps: dps.length > 0 ? dps : undefined,
            ...delaysPatch(delays),
            extraTargetValues: cleanExtraTargetValues(values),
        });
    };
    const [staggerStep, setStaggerStep] = useState('2');
    const applyStagger = () => {
        const step = Number(staggerStep);
        if (!Number.isFinite(step) || step < 0) return;
        setOpts(delaysPatch(extraTargetDps.map((_, i) => Math.min(600000, Math.round((i + 1) * step * 1000)))));
    };

    const currentPickerValue =
        typeof pickerTarget === 'number'
            ? (extraTargetDps[pickerTarget] ?? '')
            : pickerTarget === 'target'
              ? targetDp
              : pickerTarget === 'holidays'
                ? holidaysDp
                : pickerTarget === 'vacation'
                  ? vacationDp
                  : '';

    const onPick = (id: string) => {
        if (typeof pickerTarget === 'number') setExtra(extraTargetDps.map((v, i) => (i === pickerTarget ? id : v)));
        else if (pickerTarget === 'target') setOpts({ targetDp: id });
        else if (pickerTarget === 'holidays') setOpts({ holidaysDp: id });
        else if (pickerTarget === 'vacation') setOpts({ vacationDp: id });
        setPickerTarget(null);
    };

    return (
        <>
            {pickerTarget !== null && (
                <DatapointPicker
                    currentValue={currentPickerValue}
                    onSelect={onPick}
                    onClose={() => setPickerTarget(null)}
                />
            )}

            {iconPickerOpen && (
                <IconPickerModal
                    current={addIcon}
                    onSelect={(name) => {
                        setOpts({ addIcon: name || undefined });
                        setIconPickerOpen(false);
                    }}
                    onClose={() => setIconPickerOpen(false)}
                />
            )}

            <div className="space-y-2.5">
                <TimerTimeZoneHint />
                <VisibleFieldsSection
                    values={o}
                    onChange={setOpts}
                    fields={[
                        { key: 'showMasterSwitch', label: t('cfg.timer.show.master') },
                        { key: 'showEvents', label: t('cgc.timerEvents') },
                        {
                            key: 'showAddButton',
                            label: t('cfg.timer.show.addButton'),
                            children: (
                                <>
                                    <div>
                                        <label className={labelCls} style={labelStyle}>
                                            {t('cfg.timer.addIcon')}
                                        </label>
                                        <div className="flex items-center gap-1">
                                            <button
                                                onClick={() => setIconPickerOpen(true)}
                                                className="flex-1 flex items-center gap-1.5 text-[10px] rounded px-2 py-1 text-left hover:opacity-80"
                                                style={inputStyle}
                                            >
                                                {addIcon ? (
                                                    <>
                                                        <AuraIcon icon={toIconifyId(addIcon)} width={12} height={12} />
                                                        <span className="truncate font-mono">{addIcon}</span>
                                                    </>
                                                ) : (
                                                    <span style={{ color: 'var(--text-secondary)' }}>
                                                        {t('cfg.timer.addIconNone')}
                                                    </span>
                                                )}
                                            </button>
                                            {addIcon && (
                                                <button
                                                    onClick={() => setOpts({ addIcon: undefined })}
                                                    className="shrink-0 hover:opacity-70 p-1"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                    title={t('cfg.timer.addIconRemove')}
                                                >
                                                    <X size={11} />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    {addIcon && (
                                        <div className="flex items-center gap-2">
                                            <label
                                                className="text-[11px] shrink-0"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('hdr.iconSize')}
                                            </label>
                                            <input
                                                type="range"
                                                min={10}
                                                max={32}
                                                step={1}
                                                value={addIconSize}
                                                onChange={(e) => setOpts({ addIconSize: Number(e.target.value) })}
                                                className="flex-1"
                                            />
                                            <span
                                                className="text-[10px] font-mono w-7 text-right"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {addIconSize}px
                                            </span>
                                        </div>
                                    )}
                                </>
                            ),
                        },
                        { key: 'showAstroSymbol', label: t('cfg.timer.show.astro') },
                        { key: 'showTargetState', label: t('cfg.timer.show.targetState') },
                        { key: 'showLastRun', label: t('cfg.timer.show.lastRun') },
                        { key: 'showNextRun', label: t('cfg.timer.show.nextRun') },
                        { key: 'showSpecialDaysButton', label: t('cfg.timer.show.specialDays') },
                    ]}
                />

                <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                    <SubGroup title={t('countdown.cfg.target')}>
                        <p className={hintCls} style={hintStyle}>
                            {t('cfg.timer.targetIntro')}
                        </p>
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {t('countdown.cfg.targetDp')}
                            </label>
                            <div className="flex gap-1">
                                <input
                                    type="text"
                                    value={targetDp}
                                    onChange={(e) => setOpts({ targetDp: e.target.value || undefined })}
                                    placeholder={t('cfg.timer.targetDpPh')}
                                    className={`flex-1 font-mono min-w-0 ${inputCls}`}
                                    style={inputStyle}
                                />
                                <button
                                    type="button"
                                    onClick={() => setPickerTarget('target')}
                                    className="px-2 rounded-lg shrink-0"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-secondary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                >
                                    <Database size={13} />
                                </button>
                                {/* Same width as the delay field and remove button below, so all inputs line up. */}
                                {extraTargetDps.length > 0 && (
                                    <>
                                        <span
                                            className="w-14 shrink-0 text-[10px] self-center text-right pr-1 tabular-nums"
                                            style={{ color: 'var(--text-secondary)' }}
                                            title={t('cfg.timer.firstImmediate')}
                                        >
                                            +0 s
                                        </span>
                                        <span className="px-1.5 shrink-0 invisible" aria-hidden>
                                            <X size={13} />
                                        </span>
                                    </>
                                )}
                            </div>
                            {extraTargetDps.map((dp, i) => (
                                <div key={i} className="mt-1">
                                    <div className="flex gap-1">
                                        <input
                                            type="text"
                                            value={dp}
                                            onChange={(e) =>
                                                setExtra(extraTargetDps.map((v, j) => (j === i ? e.target.value : v)))
                                            }
                                            placeholder={t('cfg.timer.extraDpPh')}
                                            className={`flex-1 font-mono min-w-0 ${inputCls}`}
                                            style={inputStyle}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setPickerTarget(i)}
                                            className="px-2 rounded-lg shrink-0"
                                            style={{
                                                background: 'var(--app-bg)',
                                                color: 'var(--text-secondary)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                        >
                                            <Database size={13} />
                                        </button>
                                        <input
                                            type="number"
                                            min={0}
                                            step={0.1}
                                            value={delayOf(i) > 0 ? delayOf(i) / 1000 : ''}
                                            onChange={(e) => setDelay(i, e.target.value)}
                                            placeholder="+0 s"
                                            title={t('cfg.timer.delayTitle')}
                                            aria-label={t('cfg.timer.delayAria')}
                                            className={smallInputCls}
                                            style={inputStyle}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => removeExtra(i)}
                                            className="px-1.5 rounded-lg shrink-0 hover:opacity-70"
                                            style={{ color: 'var(--text-secondary)' }}
                                            title={t('echart.boundDpClear')}
                                        >
                                            <X size={13} />
                                        </button>
                                    </div>
                                    <div className="flex gap-2 mt-1 mb-2 pl-3" data-testid="timer-extra-values">
                                        {(['on', 'off'] as const).map((k) => (
                                            <label
                                                key={k}
                                                className="flex-1 min-w-0 flex items-center gap-1.5 text-[11px]"
                                                style={labelStyle}
                                            >
                                                <span className="shrink-0">
                                                    {t(k === 'on' ? 'cfg.timer.extraOn' : 'cfg.timer.extraOff')}
                                                </span>
                                                <input
                                                    type="text"
                                                    value={ownOf(i)[k] ?? ''}
                                                    onChange={(e) => setOwn(i, { [k]: e.target.value })}
                                                    placeholder={t('cfg.timer.extraSame')}
                                                    data-testid={`timer-extra-${k}`}
                                                    className={`min-w-0 ${inputCls}`}
                                                    style={inputStyle}
                                                />
                                            </label>
                                        ))}
                                    </div>
                                    <ValueTypeWarning raw={extraMismatch(i)} type={metas[dp.trim()]?.type} />
                                </div>
                            ))}
                            <button
                                type="button"
                                onClick={() => setExtra([...extraTargetDps, ''])}
                                className="mt-1 flex items-center gap-1 text-[11px] hover:opacity-80"
                                style={{ color: 'var(--accent)' }}
                            >
                                <Plus size={12} /> {t('cfg.timer.addExtraDp')}
                            </button>
                            {extraTargetDps.length > 0 && (
                                <div className="mt-1 flex items-center gap-1 text-[11px]">
                                    <span style={{ color: 'var(--text-secondary)' }}>
                                        {t('cfg.timer.staggerEvery')}
                                    </span>
                                    <input
                                        type="number"
                                        min={0}
                                        step={0.5}
                                        value={staggerStep}
                                        onChange={(e) => setStaggerStep(e.target.value)}
                                        aria-label={t('cfg.timer.staggerAria')}
                                        className={smallInputCls}
                                        style={inputStyle}
                                    />
                                    <span style={{ color: 'var(--text-secondary)' }}>s</span>
                                    <button
                                        type="button"
                                        onClick={applyStagger}
                                        className="hover:opacity-80"
                                        style={{ color: 'var(--accent)' }}
                                    >
                                        {t('cfg.timer.stagger')}
                                    </button>
                                </div>
                            )}
                            <p className={hintCls} style={hintStyle}>
                                {t('cfg.timer.extraDpHint')}
                            </p>
                        </div>
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {t('timer.valueOnFire')}
                            </label>
                            <input
                                type="text"
                                value={value}
                                onChange={(e) => setOpts({ value: e.target.value })}
                                placeholder={t('cfg.timer.valuePh')}
                                className={inputCls}
                                style={inputStyle}
                            />
                            <p className={hintCls} style={hintStyle}>
                                {t('cfg.timer.valueHint')}
                            </p>
                            <ValueTypeWarning raw={mismatchedTimerValue(mainValues, mainType)} type={mainType} />
                        </div>
                        <div className="flex items-center justify-between pt-1">
                            <div className="min-w-0 pr-2">
                                <p className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                                    {t('cfg.timer.allowEventValue')}
                                </p>
                                <p className={hintCls} style={hintStyle}>
                                    {t('cfg.timer.allowEventValueHint')}
                                </p>
                            </div>
                            <button
                                onClick={() => setOpts({ allowEventValue: !allowEventValue })}
                                className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                style={{ background: allowEventValue ? 'var(--accent)' : 'var(--app-border)' }}
                            >
                                <span
                                    className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                    style={{ left: allowEventValue ? '14px' : '2px' }}
                                />
                            </button>
                        </div>
                        <Unavailable reason={allowEventValue ? undefined : t('cfg.timer.eventValuesFirst')}>
                            <TimerValueListEditor
                                values={o.eventValues as TimerEventValueOption[] | undefined}
                                free={o.eventValueFree === true}
                                targetDp={targetDp}
                                onChange={(patch) => setOpts(patch)}
                            />
                        </Unavailable>
                        <div className="flex items-center justify-between pt-1">
                            <div className="min-w-0 pr-2">
                                <p className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                                    {t('cfg.timer.allowConditions')}
                                </p>
                                <p className={hintCls} style={hintStyle}>
                                    {t('cfg.timer.allowConditionsHint')}
                                </p>
                            </div>
                            <button
                                onClick={() =>
                                    setOpts({ allowEventConditions: allowEventConditions ? undefined : true })
                                }
                                className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                style={{ background: allowEventConditions ? 'var(--accent)' : 'var(--app-border)' }}
                                data-field="allowEventConditions"
                            >
                                <span
                                    className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                    style={{ left: allowEventConditions ? '14px' : '2px' }}
                                />
                            </button>
                        </div>
                        <div className="flex items-center justify-between pt-1">
                            <div className="min-w-0 pr-2">
                                <p className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                                    {t('cfg.timer.allowAnnounce')}
                                </p>
                                <p className={hintCls} style={hintStyle}>
                                    {t('cfg.timer.allowAnnounceHint')}
                                </p>
                            </div>
                            <button
                                onClick={() => setOpts({ allowEventAnnounce: allowEventAnnounce ? undefined : true })}
                                className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                style={{ background: allowEventAnnounce ? 'var(--accent)' : 'var(--app-border)' }}
                                data-field="allowEventAnnounce"
                            >
                                <span
                                    className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                    style={{ left: allowEventAnnounce ? '14px' : '2px' }}
                                />
                            </button>
                        </div>
                        <Unavailable reason={allowEventAnnounce ? undefined : t('cfg.timer.announceFirst')}>
                            <Unavailable
                                reason={
                                    announceNoDevices && announceOutputs?.length
                                        ? t('cfg.timer.announceOnlyDps')
                                        : undefined
                                }
                            >
                                <div>
                                    <label className={labelCls} style={labelStyle}>
                                        {t('cfg.timer.announceTarget')}
                                    </label>
                                    <select
                                        value={announceTarget}
                                        onChange={(e) =>
                                            setOpts({ announceTarget: e.target.value === 'all' ? 'all' : undefined })
                                        }
                                        className={inputCls}
                                        style={inputStyle}
                                        data-field="announceTarget"
                                    >
                                        <option value="device">{t('cfg.timer.announceDevice')}</option>
                                        <option value="all">{t('cfg.timer.announceAll')}</option>
                                    </select>
                                </div>
                            </Unavailable>
                            <div className="pt-2">
                                <AnnouncementOutputsEditor
                                    outputs={announceOutputs}
                                    onOutputs={(next) =>
                                        setOpts({
                                            announceOutputs: next,
                                            announceNoDevices: next ? o.announceNoDevices : undefined,
                                        })
                                    }
                                    noDevices={announceNoDevices}
                                    onNoDevices={(next) => setOpts({ announceNoDevices: next })}
                                />
                            </div>
                        </Unavailable>
                        <div className="flex items-center justify-between pt-1">
                            <div className="min-w-0 pr-2">
                                <p className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                                    {t('cfg.timer.reapply')}
                                </p>
                                <p className={hintCls} style={hintStyle}>
                                    {t('cfg.timer.reapplyHint')}{' '}
                                    <code className="font-mono">
                                        {stateBaseId ? `${stateBaseId}.reapply` : 'timers.<id>.reapply'}
                                    </code>{' '}
                                    = <code className="font-mono">true</code>.
                                </p>
                            </div>
                            <button
                                onClick={() => setOpts({ reapplyOnStart: reapplyOnStart ? undefined : true })}
                                className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                style={{ background: reapplyOnStart ? 'var(--accent)' : 'var(--app-border)' }}
                            >
                                <span
                                    className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                    style={{ left: reapplyOnStart ? '14px' : '2px' }}
                                />
                            </button>
                        </div>
                    </SubGroup>
                    <SubGroup title={t('cfg.timer.specialDays')}>
                        <div className={hintCls} style={hintStyle}>
                            <p>{withBold(t('cfg.timer.sd.intro'))}</p>
                            <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
                                <li>
                                    <b>Boolean</b> – <code className="font-mono">true</code> ={' '}
                                    {t('cfg.timer.sd.boolTrue')} <code className="font-mono">false</code> ={' '}
                                    {t('cfg.timer.sd.boolFalse')}
                                </li>
                                <li>
                                    <b>{t('cfg.timer.sd.orJson')}</b> – {t('cfg.timer.sd.days')}{' '}
                                    <code className="font-mono">YYYY-MM-DD</code> {t('cfg.timer.sd.andRanges')}{' '}
                                    <code className="font-mono">YYYY-MM-DD/YYYY-MM-DD</code> {t('cfg.timer.sd.mixed')}
                                </li>
                            </ul>
                        </div>
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.timer.holidaysDp')}
                            </label>
                            <div className="flex gap-1">
                                <input
                                    type="text"
                                    value={holidaysDp}
                                    onChange={(e) => setOpts({ holidaysDp: e.target.value || undefined })}
                                    placeholder={t('cfg.timer.holidaysDpPh')}
                                    className={`flex-1 font-mono min-w-0 ${inputCls}`}
                                    style={inputStyle}
                                />
                                <button
                                    type="button"
                                    onClick={() => setPickerTarget('holidays')}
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
                            <SpecialDayExamples examples={HOLIDAY_EXAMPLES} />
                        </div>
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.timer.vacationDp')}
                            </label>
                            <div className="flex gap-1">
                                <input
                                    type="text"
                                    value={vacationDp}
                                    onChange={(e) => setOpts({ vacationDp: e.target.value || undefined })}
                                    placeholder={t('cfg.timer.vacationDpPh')}
                                    className={`flex-1 font-mono min-w-0 ${inputCls}`}
                                    style={inputStyle}
                                />
                                <button
                                    type="button"
                                    onClick={() => setPickerTarget('vacation')}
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
                            <SpecialDayExamples examples={VACATION_EXAMPLES} />
                        </div>
                        <p className={hintCls} style={hintStyle}>
                            {t('cfg.timer.sd.tipA')} <code className="font-mono">iobroker.javascript</code>{' '}
                            {t('cfg.timer.sd.tipB')}
                        </p>
                        <div>
                            <p className={labelCls} style={labelStyle}>
                                {t('timer.holidays')}
                            </p>
                            <ExceptionValueField
                                value={holidaysValue}
                                disabled={!holidaysDp}
                                placeholder={t('cfg.timer.exceptionPh', { v: 18 })}
                                onChange={(v) => setOpts({ holidaysValue: v || undefined })}
                            />
                            <FrontendEditableToggle
                                value={holidaysEditable}
                                disabled={!holidaysDp}
                                onChange={(v) => setOpts({ holidaysEditable: v ? undefined : false })}
                            />
                        </div>
                        <div>
                            <p className={labelCls} style={labelStyle}>
                                {t('timer.vacation')}
                            </p>
                            <ExceptionValueField
                                value={vacationValue}
                                disabled={!vacationDp}
                                placeholder={t('cfg.timer.exceptionPh', { v: 16 })}
                                onChange={(v) => setOpts({ vacationValue: v || undefined })}
                            />
                            <FrontendEditableToggle
                                value={vacationEditable}
                                disabled={!vacationDp}
                                onChange={(v) => setOpts({ vacationEditable: v ? undefined : false })}
                            />
                        </div>
                    </SubGroup>
                </ConfigSection>
            </div>
        </>
    );
}
