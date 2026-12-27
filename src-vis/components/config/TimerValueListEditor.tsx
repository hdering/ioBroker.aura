/**
 * Zeitschaltuhr: the values an event may write (#1110). Without a list the event
 * popup derives its buttons from the target datapoint (on/off, common.states or a
 * number field); with one it offers exactly these — and, unless free input is on,
 * the adapter ignores any other per-event value.
 *
 * The row in the options panel shows a summary and opens the list in a ConfigModal.
 */
import { useState } from 'react';
import { ArrowDown, ArrowUp, Database, Plus, Trash2 } from 'lucide-react';
import type { TimerEventValueOption } from '../../types';
import { ConfigModal } from './ConfigModal';
import { IconPickerModal } from './IconPickerModal';
import { AuraIcon } from '../common/AuraIcon';
import { ColorPicker } from '../common/ColorPicker';
import { lucidePascalToIconify } from '../../utils/iconifyLoader';
import { mergeStatesIntoEntries, readCommonStates } from '../../utils/commonStates';
import { cleanValueChoice, withChoiceIds } from '../../utils/timerValue';
import { getObjectDirect } from '../../hooks/useIoBroker';
import { useT } from '../../i18n';

const inputCls = 'w-full text-xs rounded-lg px-2 py-1.5 focus:outline-none min-w-0';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const smallBtnStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    border: '1px solid var(--app-border)',
    color: 'var(--text-primary)',
};
const hintCls = 'text-[10px] mt-0.5';
const hintStyle: React.CSSProperties = { color: 'var(--text-secondary)', opacity: 0.7 };

function toIconifyId(name: string): string {
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

interface Props {
    values: TimerEventValueOption[] | undefined;
    free: boolean;
    /** Main target, for „Aus Datenpunkt übernehmen“. */
    targetDp: string;
    /** Further targets: each gets its own value column (#1135). */
    extraTargetDps: string[];
    /** What a further target gets for a main value when its cell stays empty. */
    extraDefault: (index: number, raw: string) => string;
    /** Empty list → undefined, so an unused option leaves no trace in the config. */
    onChange: (patch: { eventValues?: TimerEventValueOption[]; eventValueFree?: boolean }) => void;
}

/** Column titles: the last part of each id, with the part before it where that is not unique. */
function columnTitles(ids: string[]): string[] {
    const last = ids.map((id) => id.split('.').pop() ?? id);
    return ids.map((id, i) =>
        last.indexOf(last[i]) === last.lastIndexOf(last[i]) ? last[i] : id.split('.').slice(-2).join('.'),
    );
}

const newId = () => Math.random().toString(36).slice(2, 10);

export function TimerValueListEditor({ values, free, targetDp, extraTargetDps, extraDefault, onChange }: Props) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const list = values ?? [];
    const names = list.map((v) => v.label || v.value).filter((s) => s.trim() !== '');
    const summary = names.length ? names.join(' · ') : t('cfg.timer.eventValuesAuto');
    const columns = extraTargetDps.filter((dp) => dp.trim()).length;

    return (
        <div className="flex items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
                <p className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                    {t('cfg.timer.eventValues')}
                </p>
                <p className={`${hintCls} truncate`} style={hintStyle} title={summary}>
                    {summary}
                </p>
            </div>
            <button
                onClick={() => setOpen(true)}
                className="shrink-0 text-[11px] px-2 py-1 rounded-lg hover:opacity-80"
                style={smallBtnStyle}
                data-field="eventValues"
            >
                {t('cfg.timer.eventValuesEdit')}
            </button>
            {open && (
                <ConfigModal
                    title={t('cfg.timer.eventValues')}
                    maxWidth={Math.min(960, 560 + columns * 102)}
                    maxHeight={620}
                    padded
                    onClose={() => setOpen(false)}
                >
                    <ValueListBody
                        values={list}
                        free={free}
                        targetDp={targetDp}
                        extraTargetDps={extraTargetDps}
                        extraDefault={extraDefault}
                        onChange={onChange}
                    />
                </ConfigModal>
            )}
        </div>
    );
}

function ValueListBody({
    values,
    free,
    targetDp,
    extraTargetDps,
    extraDefault,
    onChange,
}: Omit<Props, 'values'> & { values: TimerEventValueOption[] }) {
    const t = useT();
    // Index as in extraTargetDps; a row without a datapoint yet has no column.
    const extras = extraTargetDps.map((dp, index) => ({ dp: dp.trim(), index })).filter((x) => x.dp);
    const titles = columnTitles([targetDp.trim(), ...extras.map((x) => x.dp)]);
    const [iconFor, setIconFor] = useState<number | null>(null);
    const [importNote, setImportNote] = useState<string | null>(null);

    const setList = (next: TimerEventValueOption[]) =>
        onChange({
            eventValues: next.length ? withChoiceIds(next, newId) : undefined,
            eventValueFree: next.length ? free || undefined : undefined,
        });
    const patchRow = (i: number, p: Partial<TimerEventValueOption>) =>
        setList(values.map((v, j) => (j === i ? cleanValueChoice({ ...v, ...p }) : v)));
    const setExtraValue = (i: number, index: number, raw: string) => {
        const extraValues = extraTargetDps.map((_, j) => (j === index ? raw : (values[i].extraValues?.[j] ?? '')));
        patchRow(i, { extraValues });
    };
    const move = (i: number, d: -1 | 1) => {
        const j = i + d;
        if (j < 0 || j >= values.length) return;
        const next = [...values];
        [next[i], next[j]] = [next[j], next[i]];
        setList(next);
    };

    /** common.states of the target, or on/off for a boolean one. */
    const importFromDp = async () => {
        const dp = targetDp.split('#')[0].trim();
        if (!dp) return;
        setImportNote(null);
        try {
            let states = await readCommonStates(dp);
            if (!states) {
                const obj = await getObjectDirect(dp);
                if ((obj?.common as { type?: string } | undefined)?.type === 'boolean')
                    states = { true: t('timer.on'), false: t('common.off') };
            }
            if (!states) {
                setImportNote(t('cfg.timer.eventValuesNoStates'));
                return;
            }
            setList(
                mergeStatesIntoEntries(values.map(withLabel), states, (value, label) => ({ value, label })).map(
                    cleanValueChoice,
                ),
            );
        } catch {
            setImportNote(t('cfg.timer.eventValuesNoStates'));
        }
    };

    return (
        <div className="space-y-3">
            <p className={hintCls} style={hintStyle}>
                {t('cfg.timer.eventValuesIntro')}
                {extras.length > 0 && ` ${t('cfg.timer.eventValuesPerTarget')}`}
            </p>
            {values.length > 0 && (
                <div className="space-y-1.5 overflow-x-auto pb-1">
                    <div className="flex items-center gap-1.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                        <span className="w-24 shrink-0 truncate" title={targetDp || undefined}>
                            {extras.length > 0 && titles[0] ? titles[0] : t('cfg.timer.eventValueValue')}
                        </span>
                        {extras.map((x, k) => (
                            <span
                                key={x.index}
                                className="w-24 shrink-0 truncate"
                                title={x.dp}
                                data-testid="timer-value-extra-title"
                            >
                                {titles[k + 1]}
                            </span>
                        ))}
                        <span className="flex-1">{t('cfg.timer.eventValueLabel')}</span>
                    </div>
                    {values.map((v, i) => (
                        <div key={i} className="flex items-center gap-1.5" data-testid="timer-value-row">
                            <input
                                type="text"
                                value={v.value}
                                onChange={(e) => patchRow(i, { value: e.target.value })}
                                placeholder="21"
                                className={`${inputCls} font-mono`}
                                style={{ ...inputStyle, width: 96, flex: 'none' }}
                            />
                            {extras.map((x) => (
                                <input
                                    key={x.index}
                                    type="text"
                                    value={v.extraValues?.[x.index] ?? ''}
                                    onChange={(e) => setExtraValue(i, x.index, e.target.value)}
                                    placeholder={v.value.trim() ? extraDefault(x.index, v.value) : ''}
                                    title={x.dp}
                                    className={`${inputCls} font-mono`}
                                    style={{ ...inputStyle, width: 96, flex: 'none' }}
                                    data-testid="timer-value-extra"
                                />
                            ))}
                            <input
                                type="text"
                                value={v.label ?? ''}
                                onChange={(e) => patchRow(i, { label: e.target.value })}
                                placeholder={t('cfg.timer.eventValueLabelPh')}
                                className={inputCls}
                                style={{ ...inputStyle, minWidth: 96 }}
                            />
                            <button
                                onClick={() => setIconFor(i)}
                                className="w-7 h-7 shrink-0 flex items-center justify-center rounded-lg hover:opacity-80"
                                style={smallBtnStyle}
                                title={t('cfg.timer.eventValueIcon')}
                            >
                                {v.icon ? (
                                    <AuraIcon icon={toIconifyId(v.icon)} width={14} height={14} />
                                ) : (
                                    <Plus size={12} style={{ color: 'var(--text-secondary)' }} />
                                )}
                            </button>
                            <ColorPicker
                                value={v.color ?? '#3b82f6'}
                                unset={!v.color}
                                dual={false}
                                onChange={(c) => patchRow(i, { color: c || undefined })}
                                className="w-7 h-7 rounded-lg cursor-pointer border-0 p-0 shrink-0"
                                title={t('cfg.timer.eventValueColor')}
                            />
                            <button
                                onClick={() => move(i, -1)}
                                disabled={i === 0}
                                className="shrink-0 hover:opacity-70 disabled:opacity-30"
                                style={{ color: 'var(--text-secondary)' }}
                                aria-label={t('cfg.timer.eventValueUp')}
                            >
                                <ArrowUp size={12} />
                            </button>
                            <button
                                onClick={() => move(i, 1)}
                                disabled={i === values.length - 1}
                                className="shrink-0 hover:opacity-70 disabled:opacity-30"
                                style={{ color: 'var(--text-secondary)' }}
                                aria-label={t('cfg.timer.eventValueDown')}
                            >
                                <ArrowDown size={12} />
                            </button>
                            <button
                                onClick={() => setList(values.filter((_, j) => j !== i))}
                                className="shrink-0 hover:opacity-70"
                                style={{ color: 'var(--accent-red)' }}
                                aria-label={t('common.delete')}
                            >
                                <Trash2 size={12} />
                            </button>
                        </div>
                    ))}
                </div>
            )}
            <div className="flex flex-wrap gap-1.5">
                <button
                    onClick={() => setList([...values, { value: '' }])}
                    className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg hover:opacity-80"
                    style={smallBtnStyle}
                    data-testid="timer-value-add"
                >
                    <Plus size={12} /> {t('cfg.timer.eventValueAdd')}
                </button>
                <button
                    onClick={() => void importFromDp()}
                    disabled={!targetDp.trim()}
                    className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg hover:opacity-80 disabled:opacity-40"
                    style={smallBtnStyle}
                    title={targetDp.trim() ? targetDp : t('cfg.timer.eventValuesNeedTarget')}
                >
                    <Database size={12} /> {t('cfg.timer.eventValuesImport')}
                </button>
            </div>
            {importNote && (
                <p className={hintCls} style={{ color: 'var(--accent-red)' }}>
                    {importNote}
                </p>
            )}
            <label
                className="flex items-start gap-2 text-[11px] cursor-pointer"
                style={{ color: values.length ? 'var(--text-primary)' : 'var(--text-secondary)' }}
            >
                <input
                    type="checkbox"
                    checked={free}
                    disabled={!values.length}
                    onChange={(e) => onChange({ eventValues: values, eventValueFree: e.target.checked || undefined })}
                    className="mt-0.5"
                    data-field="eventValueFree"
                />
                <span>
                    {t('cfg.timer.eventValueFree')}
                    <span className={`block ${hintCls}`} style={hintStyle}>
                        {values.length ? t('cfg.timer.eventValueFreeHint') : t('cfg.timer.eventValueFreeNeedsList')}
                    </span>
                </span>
            </label>
            {iconFor !== null && (
                <IconPickerModal
                    current={values[iconFor]?.icon ?? ''}
                    onSelect={(name) => {
                        patchRow(iconFor, { icon: name || undefined });
                        setIconFor(null);
                    }}
                    onClose={() => setIconFor(null)}
                />
            )}
        </div>
    );
}

/** mergeStatesIntoEntries needs a label field on every entry. */
function withLabel(v: TimerEventValueOption): TimerEventValueOption & { label: string } {
    return { ...v, label: v.label ?? '' };
}
