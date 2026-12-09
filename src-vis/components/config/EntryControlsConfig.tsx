/**
 * EntryControlsConfig — shared editor block for a list entry's "Darstellung"
 * (displayType) plus the per-type fields it needs. Used by both StaticListConfig
 * and AutoListConfig so the static and dynamic lists offer the same controls.
 */
import { useEffect, useState } from 'react';
import { X, Database, Wand2, Plus } from 'lucide-react';
import { DatapointPicker } from './DatapointPicker';
import { IconPickerModal } from './IconPickerModal';
import { ImagePathHint } from './ImagePathHint';
import { ColorPicker } from '../common/ColorPicker';
import { lucidePascalToIconify } from '../../utils/iconifyLoader';
import { getObjectDirect } from '../../hooks/useIoBroker';
import { useDatapoint } from '../../hooks/useDatapoint';
import { t as tStatic, useT, type TranslationKey } from '../../i18n';
import { TIME_DISPLAY_PRESETS, formatTimeDisplay } from '../../utils/timeDisplay';
import { ensureDatapointCache, type DatapointEntry } from '../../hooks/useDatapointList';
import type { ConditionOperator } from '../../types';
import type { EntryControlConfig, EntryDisplayType, EntryPreset, EntryStateMap } from '../widgets/entryControls';
import type { EnumEntryDisplay, EnumRender } from '../widgets/enumEntry';
import { entryDateText } from '../widgets/entryControls';
import { DATE_PATTERN_TOKENS, FORMAT_LABELS, DEFAULT_DATE_PATTERN, type DateOutputFormat } from '../../utils/dateValue';
import {
    type ContactState,
    WC_PRESETS,
    WC_PRESET_LABELS,
    WC_FALLBACK,
    WC_FALLBACK_ICON_NAME,
} from '../../utils/windowContact';
import { AuraIcon } from '../common/AuraIcon';

function toIconifyId(name: string): string {
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

/** Parse an ioBroker `common.states` value (object / array / "k:v;…" string) into
 *  entry state mappings. Numeric-looking keys become numbers so they match the DP. */
function parseCommonStates(states: unknown): EntryStateMap[] {
    if (!states) return [];
    const toValue = (raw: string): string | number => {
        const s = raw.trim();
        const num = Number(s);
        return s !== '' && isFinite(num) ? num : s;
    };
    if (Array.isArray(states)) {
        return states.map((label, i) => ({ value: i, label: String(label) }));
    }
    if (typeof states === 'string') {
        return states
            .split(';')
            .map((pair) => pair.split(':'))
            .filter((kv) => kv.length >= 2 && kv[0].trim() !== '')
            .map((kv) => ({ value: toValue(kv[0]), label: kv.slice(1).join(':').trim() }));
    }
    if (typeof states === 'object') {
        return Object.entries(states as Record<string, unknown>).map(([v, label]) => ({
            value: toValue(v),
            label: String(label),
        }));
    }
    return [];
}

interface Props {
    // entry carries the list-entry id at runtime (StaticListEntry/AutoListEntry);
    // needed to scope sibling lookup for shutter auto-detection.
    entry: EntryControlConfig & { id?: string; unit?: string };
    onUpdate: (patch: Partial<EntryControlConfig>) => void;
    /** Drop the internal "Darstellung" caption - for callers whose own section
     *  heading already says it (the datapoint dialog's detail pane). */
    hideLabel?: boolean;
    /** Caption of the 'auto' choice. The dynamic list renames it to name the
     *  list-wide display an entry without one of its own inherits. */
    autoLabel?: string;
}

// ── Shutter auto-detection ────────────────────────────────────────────────────
// Match up/stop/down command DPs among the siblings of a base shutter DP by
// last-segment keyword or ioBroker role (button.open/stop/close.blind …).
const shutterSeg = (id: string) => id.split('.').pop() ?? id;

const SHUTTER_UP_RE =
    /(?:^|[._])(?:up|open|auf|oeffnen|öffnen|hoch|raise|moving[._]?up)(?:$|[._])|open\.(?:blind|window|slat|shutter)/i;
const SHUTTER_STOP_RE = /(?:^|[._])(?:stop|stopp|halt)(?:$|[._])|stop\.(?:blind|window|slat|shutter)/i;
const SHUTTER_DOWN_RE =
    /(?:^|[._])(?:down|close|ab|zu|schliessen|schließen|runter|tief|lower|moving[._]?down)(?:$|[._])|close\.(?:blind|window|slat|shutter)/i;

function detectShutterDps(
    baseId: string,
    entries: DatapointEntry[],
): { mode: 'commands' | 'position'; up?: string; stop?: string; down?: string } {
    const lastDot = baseId.lastIndexOf('.');
    const parent = lastDot > 0 ? baseId.slice(0, lastDot) : baseId;
    const grandDot = parent.lastIndexOf('.');
    const grand = grandDot > 0 ? parent.slice(0, grandDot) : parent;

    const matchIn = (scope: string, re: RegExp): string | undefined => {
        const cands = entries.filter(
            (e) =>
                e.id !== baseId && e.id.startsWith(`${scope}.`) && (re.test(shutterSeg(e.id)) || re.test(e.role ?? '')),
        );
        if (!cands.length) return undefined;
        // Prefer writable command DPs over read-only status DPs.
        const writable = cands.filter((e) => e.write !== false);
        return (writable[0] ?? cands[0]).id;
    };

    const detect = (scope: string) => ({
        up: matchIn(scope, SHUTTER_UP_RE),
        stop: matchIn(scope, SHUTTER_STOP_RE),
        down: matchIn(scope, SHUTTER_DOWN_RE),
    });

    // Search the immediate parent (channel) first, fall back to the device level.
    let res = detect(parent);
    if (!res.up && !res.stop && !res.down && grand !== parent) res = detect(grand);

    // Discrete up/down command DPs → command mode. Otherwise assume HomeMatic-style
    // position control over the entry's main (LEVEL) DP, keeping any stop DP found.
    if (res.up || res.down) return { mode: 'commands', ...res };
    return { mode: 'position', stop: res.stop };
}

/** German collation, so ä/ö/ü sort next to a/o/u instead of after z. */
const TYPE_LABEL_COLLATOR = new Intl.Collator('de');

/**
 * The "Darstellung" choices: 'auto' first (it is the default — no override), the
 * rest sorted by label. The sort runs here, so a new display type only has to be
 * added to the list, never placed by hand.
 */
export const TYPE_OPTIONS: { value: EntryDisplayType; labelKey: TranslationKey }[] = [
    { value: 'auto', labelKey: 'cfg.entryControls.type.auto' },
    { value: 'switch', labelKey: 'cfg.entryControls.type.switch' },
    { value: 'slider', labelKey: 'cfg.entryControls.type.slider' },
    { value: 'value', labelKey: 'cfg.entryControls.type.value' },
    { value: 'time', labelKey: 'cfg.entryControls.type.time' },
    { value: 'datepicker', labelKey: 'cfg.entryControls.type.datepicker' },
    { value: 'shutter', labelKey: 'cfg.entryControls.type.shutter' },
    { value: 'stepper', labelKey: 'cfg.entryControls.type.stepper' },
    { value: 'buttons', labelKey: 'cfg.entryControls.type.buttons' },
    { value: 'momentary', labelKey: 'cfg.entryControls.type.momentary' },
    { value: 'states', labelKey: 'cfg.entryControls.type.states' },
    { value: 'contact', labelKey: 'cfg.entryControls.type.contact' },
    { value: 'input', labelKey: 'cfg.entryControls.type.input' },
    { value: 'select', labelKey: 'cfg.entryControls.type.select' },
];

/** TYPE_OPTIONS with labels in the current language, sorted by label ('auto' first). */
function sortedTypeOptions(t: (key: TranslationKey) => string): { value: EntryDisplayType; label: string }[] {
    return TYPE_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) })).sort((a, b) =>
        a.value === 'auto' || b.value === 'auto'
            ? Number(b.value === 'auto') - Number(a.value === 'auto')
            : TYPE_LABEL_COLLATOR.compare(a.label, b.label),
    );
}

/** Human label of a display type, e.g. 'switch' -> 'Schalter'. */
export function entryDisplayTypeLabel(dt: EntryDisplayType | undefined): string {
    const opt = TYPE_OPTIONS.find((o) => o.value === (dt ?? 'auto'));
    return tStatic(opt?.labelKey ?? 'cfg.entryControls.type.auto');
}

const iSty = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
} as React.CSSProperties;
const iCls = 'w-full text-[10px] rounded px-2 py-1 focus:outline-none';

function Label({ children }: { children: React.ReactNode }) {
    return (
        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
            {children}
        </label>
    );
}

/** Label + switch on one line - the shape used by every on/off option here. */
function ToggleRow({
    label,
    checked,
    onChange,
}: {
    label: string;
    checked: boolean;
    onChange: (next: boolean) => void;
}) {
    return (
        <div className="flex items-center justify-between">
            <label className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                {label}
            </label>
            <button
                onClick={() => onChange(!checked)}
                className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                style={{ background: checked ? 'var(--accent)' : 'var(--app-border)' }}
            >
                <span
                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                    style={{ left: checked ? '18px' : '2px' }}
                />
            </button>
        </div>
    );
}

/** A single shutter command-DP picker row. */
function DpRow({ label, value, onPick }: { label: string; value?: string; onPick: () => void }) {
    const t = useT();
    return (
        <div>
            <Label>{label}</Label>
            <button
                onClick={onPick}
                className="w-full flex items-center gap-1 text-[9px] font-mono rounded px-1.5 py-1 hover:opacity-80 text-left"
                style={iSty}
            >
                <Database size={9} className="shrink-0" />
                <span className="truncate flex-1">{value || t('cfg.entryControls.pick')}</span>
            </button>
        </div>
    );
}

export function EntryControlsConfig({ entry, onUpdate, hideLabel, autoLabel }: Props) {
    const t = useT();
    const dt = entry.displayType ?? 'auto';
    // Live value of the entry's datapoint, so the automatic time detection is
    // verifiable while configuring. Only subscribed for the date/time display.
    const { value: timeVal } = useDatapoint(dt === 'time' || dt === 'datepicker' ? (entry.id ?? '') : '');
    const timePreview =
        dt === 'time' ? formatTimeDisplay(timeVal, entry.timeFormat || 'time', t, entry.timePattern) : null;
    const datePreview = dt === 'datepicker' ? entryDateText(entry, timeVal ?? null) : null;
    const sMode = entry.shutterMode ?? 'commands';
    const switchStyle = entry.switchStyle ?? 'slide';
    const switchStateMode = entry.stateMode ?? 'boolean';
    const inputSubmitMode = entry.inputSubmitMode ?? 'submit';
    const [pickFor, setPickFor] = useState<
        | null
        | 'shutterUpDp'
        | 'shutterStopDp'
        | 'shutterDownDp'
        | 'statusDp'
        | 'contactLockDp'
        | 'presetsDp'
        | 'shutterActualDp'
        | 'shutterTiltDp'
        | 'shutterTiltActualDp'
        | 'shutterActivityDp'
        | 'shutterDirectionDp'
        | 'shutterLockDp'
    >(null);
    const [switchIconFor, setSwitchIconFor] = useState<null | 'trueIcon' | 'falseIcon'>(null);
    const [statePickFor, setStatePickFor] = useState<number | null>(null);
    const [presetIconFor, setPresetIconFor] = useState<number | null>(null);
    const [contactIconPickFor, setContactIconPickFor] = useState<ContactState | null>(null);
    const [autoMsg, setAutoMsg] = useState<string | null>(null);
    const [stateMsg, setStateMsg] = useState<string | null>(null);
    const presets = entry.presets ?? [];
    const stateMaps = entry.states ?? [];
    const contactPreset = entry.contactPreset ?? 'hmip';

    const setContactAppearance = (st: ContactState, patch: { label?: string; color?: string; icon?: string }) => {
        const prev = entry.contactAppearance ?? {};
        onUpdate({ contactAppearance: { ...prev, [st]: { ...prev[st], ...patch } } });
    };

    const setPreset = (i: number, patch: Partial<EntryPreset>) => {
        const next = presets.map((p, j) => (j === i ? { ...p, ...patch } : p));
        onUpdate({ presets: next });
    };

    const setStateMap = (i: number, patch: Partial<EntryStateMap>) => {
        onUpdate({ states: stateMaps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
    };

    const loadStatesFromObject = async () => {
        if (!entry.id) return;
        const obj = await getObjectDirect(entry.id);
        const parsed = parseCommonStates(obj?.common?.states);
        if (parsed.length) {
            onUpdate({ states: parsed });
            setStateMsg(t('cfg.entryControls.statesLoaded', { n: parsed.length }));
        } else {
            setStateMsg(t('cfg.entryControls.noStates'));
        }
    };

    // On switching to the "states" display with no mappings yet, try to prefill
    // from the DP's common.states. Guarded so it never overwrites manual edits.
    useEffect(() => {
        if (dt !== 'states' || (entry.states?.length ?? 0) > 0 || !entry.id) return;
        let cancelled = false;
        getObjectDirect(entry.id).then((obj) => {
            if (cancelled) return;
            const parsed = parseCommonStates(obj?.common?.states);
            if (parsed.length) {
                onUpdate({ states: parsed });
                setStateMsg(t('cfg.entryControls.statesLoaded', { n: parsed.length }));
            }
        });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dt, entry.id]);

    const autoDetectShutter = async () => {
        if (!entry.id) return;
        const cache = await ensureDatapointCache();
        const det = detectShutterDps(entry.id, cache);
        if (det.mode === 'commands') {
            onUpdate({
                shutterMode: undefined,
                shutterUpDp: det.up,
                shutterStopDp: det.stop,
                shutterDownDp: det.down,
            });
            const n = [det.up, det.stop, det.down].filter(Boolean).length;
            setAutoMsg(t('cfg.entryControls.commandsDetected', { n }));
        } else {
            // No discrete up/down DPs (e.g. HomeMatic) → position control over the LEVEL DP.
            onUpdate({
                shutterMode: 'position',
                shutterStopDp: det.stop,
                shutterUpDp: undefined,
                shutterDownDp: undefined,
            });
            setAutoMsg(det.stop ? t('cfg.entryControls.positionStopDetected') : t('cfg.entryControls.positionLevel'));
        }
    };

    return (
        <div className="space-y-1.5">
            <div>
                {!hideLabel && <Label>{t('cfg.entryControls.display')}</Label>}
                <div className="flex flex-wrap gap-1">
                    {sortedTypeOptions(t).map((o) => {
                        const active = dt === o.value;
                        return (
                            <button
                                key={o.value}
                                onClick={() =>
                                    onUpdate(
                                        o.value === 'time'
                                            ? // Seed a concrete format so the entry renders something meaningful at once.
                                              { displayType: 'time', timeFormat: entry.timeFormat ?? 'time' }
                                            : { displayType: o.value === 'auto' ? undefined : o.value },
                                    )
                                }
                                className="text-[10px] px-2 py-1 rounded transition-colors"
                                style={{
                                    background: active ? 'var(--accent)' : 'var(--app-bg)',
                                    color: active ? '#fff' : 'var(--text-secondary)',
                                    border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                }}
                            >
                                {o.value === 'auto' ? (autoLabel ?? o.label) : o.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* ── Schalter ── */}
            {/* Same option set as the standalone Schalter widget (issue #591), so a
                list row can drive a plug that expects ON/OFF, 0/255 or a split
                command/status pair instead of a plain boolean. */}
            {dt === 'switch' && (
                <div className="space-y-1.5">
                    <div>
                        <Label>{t('cfg.entryControls.switchStyle')}</Label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['slide', 'cfg.groupAction.slide'],
                                    ['checkbox', 'cfg.groupAction.checkbox'],
                                    ['icon', 'wf.edit.icon'],
                                    ['image', 'widget.image'],
                                ] as const
                            ).map(([v, lbl]) => {
                                const active = switchStyle === v;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => onUpdate({ switchStyle: v === 'slide' ? undefined : v })}
                                        className="flex-1 text-[10px] py-1 rounded transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {t(lbl)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    {(switchStyle === 'icon' || switchStyle === 'image') && (
                        <>
                            <div className="grid grid-cols-3 gap-1.5 items-end">
                                {(['trueIcon', 'falseIcon'] as const).map((key) => (
                                    <div key={key}>
                                        <Label>
                                            {key === 'trueIcon'
                                                ? t('cfg.entryControls.iconOn')
                                                : t('cfg.entryControls.iconOff')}
                                        </Label>
                                        <div className="relative">
                                            <button
                                                onClick={() => setSwitchIconFor(key)}
                                                title={entry[key] || t('cfg.entryControls.pickIcon')}
                                                className="w-full flex items-center justify-center rounded hover:opacity-80"
                                                style={{ ...iSty, height: 28 }}
                                            >
                                                {entry[key] ? (
                                                    <AuraIcon icon={toIconifyId(entry[key]!)} width={16} height={16} />
                                                ) : (
                                                    <Plus
                                                        size={13}
                                                        style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                                                    />
                                                )}
                                            </button>
                                            {entry[key] && (
                                                <button
                                                    onClick={() => onUpdate({ [key]: undefined })}
                                                    title={t('cfg.enum.removeIcon')}
                                                    className="absolute -top-1 -right-1 flex items-center justify-center rounded-full hover:opacity-80"
                                                    style={{
                                                        width: 13,
                                                        height: 13,
                                                        background: 'var(--app-bg)',
                                                        border: '1px solid var(--app-border)',
                                                        color: 'var(--text-secondary)',
                                                    }}
                                                >
                                                    <X size={8} />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                                <div>
                                    {/* Size of the SWITCH icon only — the icon in front of the name has its
                                        own field in the entry's "Beschriftung" section (issue #616). Reads
                                        the old shared `iconSize` while nothing has been set here yet. */}
                                    <Label>{t('badge.sizePx')}</Label>
                                    <input
                                        type="number"
                                        min={8}
                                        max={96}
                                        className={`${iCls} tabular-nums`}
                                        style={iSty}
                                        placeholder="22"
                                        value={entry.switchIconSize ?? entry.iconSize ?? ''}
                                        onChange={(e) => {
                                            const n = parseInt(e.target.value, 10);
                                            onUpdate({ switchIconSize: Number.isFinite(n) && n > 0 ? n : undefined });
                                        }}
                                    />
                                </div>
                            </div>
                            {switchStyle === 'image' && (
                                <div className="space-y-1.5">
                                    {(['onImage', 'offImage'] as const).map((key) => {
                                        const img = entry[key] ?? '';
                                        return (
                                            <div key={key}>
                                                <Label>
                                                    {key === 'onImage'
                                                        ? t('cfg.entryControls.imageOn')
                                                        : t('cfg.entryControls.imageOff')}
                                                </Label>
                                                <div className="flex items-center gap-1.5">
                                                    {img && (
                                                        <img
                                                            src={img}
                                                            alt=""
                                                            className="shrink-0 rounded"
                                                            style={{
                                                                width: 24,
                                                                height: 24,
                                                                objectFit: 'contain',
                                                                border: '1px solid var(--app-border)',
                                                            }}
                                                        />
                                                    )}
                                                    <input
                                                        className={`${iCls} font-mono min-w-0`}
                                                        style={iSty}
                                                        placeholder={t('cfg.entryControls.imageUrlPlaceholder')}
                                                        value={img}
                                                        onChange={(e) =>
                                                            onUpdate({ [key]: e.target.value.trim() || undefined })
                                                        }
                                                    />
                                                    <input
                                                        type="file"
                                                        accept="image/*"
                                                        title={t('cfg.entryControls.uploadImage')}
                                                        onChange={(e) => {
                                                            const file = e.target.files?.[0];
                                                            if (!file) return;
                                                            const reader = new FileReader();
                                                            reader.onload = () =>
                                                                onUpdate({ [key]: reader.result as string });
                                                            reader.readAsDataURL(file);
                                                        }}
                                                        className="w-16 shrink-0 text-[9px] cursor-pointer"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                    <ImagePathHint values={[entry.onImage, entry.offImage]} />
                                    <p
                                        className="text-[9px] leading-tight"
                                        style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                    >
                                        {t('cfg.entryControls.imageFallback')}
                                    </p>
                                </div>
                            )}
                        </>
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                        <div>
                            <Label>{t('cfg.entryControls.onValue')}</Label>
                            <input
                                className={`${iCls} font-mono`}
                                style={iSty}
                                placeholder="true"
                                value={entry.onValue ?? ''}
                                onChange={(e) => onUpdate({ onValue: e.target.value || undefined })}
                            />
                        </div>
                        <div>
                            <Label>{t('cfg.entryControls.offValue')}</Label>
                            <input
                                className={`${iCls} font-mono`}
                                style={iSty}
                                placeholder="false"
                                value={entry.offValue ?? ''}
                                onChange={(e) => onUpdate({ offValue: e.target.value || undefined })}
                            />
                        </div>
                    </div>
                    <p className="text-[9px] leading-tight" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {t('cfg.entryControls.writeValuesHint')}
                    </p>
                    <DpRow
                        label={t('cfg.entryControls.statusDp')}
                        value={entry.statusDp}
                        onPick={() => setPickFor('statusDp')}
                    />
                    {entry.statusDp && (
                        <button
                            onClick={() => onUpdate({ statusDp: undefined })}
                            className="text-[9px] hover:opacity-70"
                            style={{ color: 'var(--accent)' }}
                        >
                            {t('cfg.entryControls.removeStatusDp')}
                        </button>
                    )}
                    <p className="text-[9px] leading-tight" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {t('cfg.entryControls.statusDpHint')}
                    </p>
                    <div>
                        <Label>{t('cfg.entryControls.evaluation')}</Label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['boolean', 'autolist.auto'],
                                    ['condition', 'cfg.entryControls.condition'],
                                ] as const
                            ).map(([mode, lbl]) => {
                                const active = switchStateMode === mode;
                                return (
                                    <button
                                        key={mode}
                                        onClick={() =>
                                            onUpdate({ stateMode: mode === 'boolean' ? undefined : 'condition' })
                                        }
                                        className="flex-1 text-[10px] py-1 rounded transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {t(lbl)}
                                    </button>
                                );
                            })}
                        </div>
                        {switchStateMode === 'condition' ? (
                            <div className="flex items-center gap-1 mt-1">
                                <span className="text-[9px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.entryControls.onWhen')}
                                </span>
                                <select
                                    value={entry.stateOperator ?? '>'}
                                    onChange={(e) => onUpdate({ stateOperator: e.target.value as ConditionOperator })}
                                    className={`${iCls} shrink-0 w-14`}
                                    style={iSty}
                                >
                                    {(['==', '!=', '>', '>=', '<', '<='] as const).map((op) => (
                                        <option key={op} value={op}>
                                            {op}
                                        </option>
                                    ))}
                                </select>
                                <input
                                    className={`${iCls} font-mono min-w-0`}
                                    style={iSty}
                                    placeholder="ON"
                                    value={entry.stateValue ?? ''}
                                    onChange={(e) => onUpdate({ stateValue: e.target.value })}
                                />
                            </div>
                        ) : (
                            <p
                                className="text-[9px] leading-tight mt-1"
                                style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                            >
                                {t('cfg.entryControls.booleanHint')}
                            </p>
                        )}
                    </div>
                    <ToggleRow
                        label={t('cfg.entryControls.confirm')}
                        checked={!!entry.confirm}
                        onChange={(v) => onUpdate({ confirm: v || undefined })}
                    />
                    {entry.confirm && (
                        <input
                            className={iCls}
                            style={iSty}
                            placeholder={t('widget.confirm.defaultPrompt')}
                            value={entry.confirmText ?? ''}
                            onChange={(e) => onUpdate({ confirmText: e.target.value || undefined })}
                        />
                    )}
                </div>
            )}

            {/* ── Datum/Zeit ── */}
            {/* ── Schieberegler ── */}
            {/* Same option set as the standalone Schieberegler widget, per row, so a
                list can drive a 0…255 dimmer or a −20…40 setpoint. The widget's
                vertical orientation is left out: a list row is a horizontal strip. */}
            {dt === 'slider' && (
                <div className="space-y-1.5">
                    <div className="grid grid-cols-3 gap-1.5">
                        <div>
                            <Label>Min</Label>
                            <input
                                type="number"
                                className={iCls}
                                style={iSty}
                                placeholder="0"
                                value={entry.sliderMin ?? ''}
                                onChange={(e) =>
                                    onUpdate({ sliderMin: e.target.value === '' ? undefined : Number(e.target.value) })
                                }
                            />
                        </div>
                        <div>
                            <Label>Max</Label>
                            <input
                                type="number"
                                className={iCls}
                                style={iSty}
                                placeholder="100"
                                value={entry.sliderMax ?? ''}
                                onChange={(e) =>
                                    onUpdate({ sliderMax: e.target.value === '' ? undefined : Number(e.target.value) })
                                }
                            />
                        </div>
                        <div>
                            <Label>{t('cfg.entryControls.step')}</Label>
                            <input
                                type="number"
                                className={iCls}
                                style={iSty}
                                placeholder="1"
                                value={entry.sliderStep ?? ''}
                                onChange={(e) =>
                                    onUpdate({ sliderStep: e.target.value === '' ? undefined : Number(e.target.value) })
                                }
                            />
                        </div>
                    </div>
                    <div>
                        <Label>{t('cfg.entryControls.look')}</Label>
                        <div className="flex gap-1">
                            {(
                                [
                                    [false, 'cfg.entryControls.slider'],
                                    [true, 'cfg.entryControls.bar'],
                                ] as const
                            ).map(([bar, label]) => {
                                const active = !!entry.sliderBarStyle === bar;
                                return (
                                    <button
                                        key={label}
                                        onClick={() => onUpdate({ sliderBarStyle: bar || undefined })}
                                        className="flex-1 text-[10px] px-2 py-1 rounded transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {t(label)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                        <div>
                            <Label>
                                {entry.sliderBarStyle
                                    ? t('cfg.entryControls.barHeight')
                                    : t('cfg.entryControls.thickness')}
                            </Label>
                            {entry.sliderBarStyle ? (
                                <input
                                    type="number"
                                    min={5}
                                    max={100}
                                    className={iCls}
                                    style={iSty}
                                    placeholder="100"
                                    value={entry.sliderBarSize ?? ''}
                                    onChange={(e) => {
                                        const n = parseInt(e.target.value, 10);
                                        onUpdate({ sliderBarSize: isFinite(n) && n > 0 ? n : undefined });
                                    }}
                                />
                            ) : (
                                <input
                                    type="number"
                                    min={2}
                                    max={24}
                                    className={iCls}
                                    style={iSty}
                                    placeholder="4"
                                    value={entry.sliderThickness ?? ''}
                                    onChange={(e) => {
                                        const n = parseInt(e.target.value, 10);
                                        onUpdate({ sliderThickness: isFinite(n) && n > 0 ? n : undefined });
                                    }}
                                />
                            )}
                        </div>
                        <div>
                            <Label>{t('cfg.entryControls.sliderWidth')}</Label>
                            <input
                                type="number"
                                min={40}
                                max={600}
                                className={iCls}
                                style={iSty}
                                placeholder="80"
                                value={entry.sliderWidth ?? ''}
                                onChange={(e) => {
                                    const n = parseInt(e.target.value, 10);
                                    onUpdate({ sliderWidth: isFinite(n) && n > 0 ? n : undefined });
                                }}
                            />
                        </div>
                    </div>
                    <div>
                        <Label>{t('wf.edit.header.color')}</Label>
                        <div className="flex gap-1 items-center">
                            <ColorPicker
                                // The whole value: half a `light-dark()` pair would be
                                // written back over the other half on the next edit (#689).
                                value={entry.sliderColor || '#3b82f6'}
                                onChange={(v) => onUpdate({ sliderColor: v })}
                                className="w-7 h-6 rounded cursor-pointer shrink-0"
                                style={{ border: '1px solid var(--app-border)', padding: '1px' }}
                            />
                            <input
                                className={iCls}
                                style={iSty}
                                placeholder="var(--accent)"
                                value={entry.sliderColor ?? ''}
                                onChange={(e) => onUpdate({ sliderColor: e.target.value || undefined })}
                            />
                        </div>
                    </div>
                    <ToggleRow
                        label={t('cfg.entryControls.showValue')}
                        checked={entry.sliderShowValue !== false}
                        onChange={(v) => onUpdate({ sliderShowValue: v ? undefined : false })}
                    />
                    <ToggleRow
                        label={t('cfg.entryControls.showUnit')}
                        checked={entry.sliderShowUnit !== false}
                        onChange={(v) => onUpdate({ sliderShowUnit: v ? undefined : false })}
                    />
                    <ToggleRow
                        label={t('sl.fields.minMax')}
                        checked={!!entry.sliderShowMinMax}
                        onChange={(v) => onUpdate({ sliderShowMinMax: v || undefined })}
                    />
                    <ToggleRow
                        label={t('sl.fields.scale')}
                        checked={!!entry.sliderShowScale}
                        onChange={(v) => onUpdate({ sliderShowScale: v || undefined })}
                    />
                    {entry.sliderShowScale && (
                        <>
                            <div>
                                <Label>{t('cfg.entryControls.scaleLabelEvery')}</Label>
                                <input
                                    type="number"
                                    min={1}
                                    className={iCls}
                                    style={iSty}
                                    placeholder="auto"
                                    value={entry.sliderScaleLabelEvery ?? ''}
                                    onChange={(e) => {
                                        const n = parseInt(e.target.value, 10);
                                        onUpdate({ sliderScaleLabelEvery: isFinite(n) && n > 0 ? n : undefined });
                                    }}
                                />
                            </div>
                            <ToggleRow
                                label={t('sl.style.scaleTicks')}
                                checked={entry.sliderScaleTicks !== false}
                                onChange={(v) => onUpdate({ sliderScaleTicks: v ? undefined : false })}
                            />
                            <p
                                className="text-[9px] leading-tight"
                                style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                            >
                                {t('cfg.entryControls.scaleHint')}
                            </p>
                        </>
                    )}
                    <ToggleRow
                        label={t('cfg.entryControls.commitOnRelease')}
                        checked={!!entry.sliderCommitOnRelease}
                        onChange={(v) => onUpdate({ sliderCommitOnRelease: v || undefined })}
                    />
                    <ToggleRow
                        label={t('cfg.entryControls.readOnlyProgress')}
                        checked={!!entry.sliderReadOnly}
                        onChange={(v) => onUpdate({ sliderReadOnly: v || undefined })}
                    />
                    <p className="text-[9px] leading-tight" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {t('cfg.entryControls.unitHint')}
                    </p>
                </div>
            )}

            {dt === 'time' && (
                <div className="space-y-1.5">
                    <div>
                        <Label>{t('countdown.cfg.format')}</Label>
                        <select
                            value={entry.timeFormat || 'time'}
                            onChange={(e) =>
                                onUpdate({
                                    timeFormat: e.target.value,
                                    timePattern:
                                        e.target.value === 'custom'
                                            ? (entry.timePattern ?? 'dd.MM.yyyy HH:mm')
                                            : undefined,
                                })
                            }
                            className={iCls}
                            style={iSty}
                        >
                            {TIME_DISPLAY_PRESETS.filter((p) => p.id !== 'none').map((p) => (
                                <option key={p.id} value={p.id}>
                                    {t(p.labelKey)}
                                </option>
                            ))}
                            <option value="custom">{t('historytable.cfg.colCustomPattern')}</option>
                        </select>
                    </div>
                    {entry.timeFormat === 'custom' && (
                        <div>
                            <Label>{t('cfg.entryControls.pattern')}</Label>
                            <input
                                className={`${iCls} font-mono`}
                                style={iSty}
                                value={entry.timePattern ?? ''}
                                onChange={(e) => onUpdate({ timePattern: e.target.value || undefined })}
                                placeholder="dd.MM.yyyy HH:mm"
                            />
                            <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {t('cfg.entryControls.timeTokens')}
                            </p>
                        </div>
                    )}
                    <p className="text-[9px]" style={{ color: 'var(--text-secondary)', opacity: 0.75 }}>
                        {timePreview
                            ? t('cfg.entryControls.preview', { value: timePreview })
                            : t('cfg.entryControls.timeAutoHint')}
                    </p>
                </div>
            )}

            {/* ── Datumswähler (Datum/Zeit setzen) ── */}
            {dt === 'datepicker' && (
                <div className="space-y-1.5">
                    <div>
                        <Label>{t('cfg.entryControls.inputFormat')}</Label>
                        <select
                            value={entry.dateInputFormat ?? 'picker'}
                            onChange={(e) =>
                                onUpdate({ dateInputFormat: e.target.value === 'custom' ? 'custom' : undefined })
                            }
                            className={iCls}
                            style={iSty}
                        >
                            <option value="picker">{t('cfg.entryControls.dateTimePicker')}</option>
                            <option value="custom">{t('historytable.cfg.colCustomPattern')}</option>
                        </select>
                    </div>
                    {entry.dateInputFormat === 'custom' ? (
                        <div>
                            <Label>{t('cfg.entryControls.inputPattern')}</Label>
                            <input
                                className={`${iCls} font-mono`}
                                style={iSty}
                                placeholder={t('cfg.entryControls.egPattern')}
                                value={entry.dateInputPattern ?? ''}
                                onChange={(e) => onUpdate({ dateInputPattern: e.target.value || undefined })}
                            />
                            <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {t('cfg.entryControls.patternHint1')} <code>MM.yyyy</code>{' '}
                                {t('cfg.entryControls.patternHint2')} <code>dd.MM.yyyy</code>{' '}
                                {t('cfg.entryControls.patternHint3')} <code>HH:mm</code>{' '}
                                {t('cfg.entryControls.patternHint4')} {DATE_PATTERN_TOKENS}
                            </p>
                        </div>
                    ) : (
                        <>
                            <ToggleRow
                                label={t('cfg.entryControls.timeOnly')}
                                checked={!!entry.dateTimeOnly}
                                onChange={(v) =>
                                    onUpdate({
                                        dateTimeOnly: v || undefined,
                                        dateShowTime: v ? true : entry.dateShowTime,
                                    })
                                }
                            />
                            {!entry.dateTimeOnly && (
                                <ToggleRow
                                    label={t('cfg.entryControls.showTimeInput')}
                                    checked={!!entry.dateShowTime}
                                    onChange={(v) => onUpdate({ dateShowTime: v || undefined })}
                                />
                            )}
                        </>
                    )}
                    <div>
                        <Label>{t('cfg.entryControls.outputFormat')}</Label>
                        <select
                            value={entry.dateOutputFormat ?? 'timestamp_ms'}
                            onChange={(e) => {
                                const v = e.target.value as DateOutputFormat;
                                onUpdate({
                                    dateOutputFormat: v === 'timestamp_ms' ? undefined : v,
                                    dateOutputPattern:
                                        v === 'custom'
                                            ? (entry.dateOutputPattern ?? DEFAULT_DATE_PATTERN)
                                            : entry.dateOutputPattern,
                                });
                            }}
                            className={iCls}
                            style={iSty}
                        >
                            {(Object.entries(FORMAT_LABELS) as [DateOutputFormat, string][]).map(([key, label]) => (
                                <option key={key} value={key}>
                                    {label}
                                </option>
                            ))}
                        </select>
                    </div>
                    {entry.dateOutputFormat === 'custom' && (
                        <div>
                            <Label>{t('cfg.entryControls.outputPattern')}</Label>
                            <input
                                className={`${iCls} font-mono`}
                                style={iSty}
                                placeholder={DEFAULT_DATE_PATTERN}
                                value={entry.dateOutputPattern ?? ''}
                                onChange={(e) => onUpdate({ dateOutputPattern: e.target.value || undefined })}
                            />
                            <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {t('cfg.entryControls.tokens', { tokens: DATE_PATTERN_TOKENS })}
                            </p>
                        </div>
                    )}
                    <p className="text-[9px]" style={{ color: 'var(--text-secondary)', opacity: 0.75 }}>
                        {datePreview && datePreview !== '–'
                            ? t('cfg.entryControls.dateSet', { value: datePreview })
                            : t('cfg.entryControls.dateWriteHint')}
                    </p>
                </div>
            )}

            {/* ── Rollladen (shutter) ── */}
            {dt === 'shutter' && (
                <div className="space-y-1.5">
                    <button
                        onClick={autoDetectShutter}
                        disabled={!entry.id}
                        title={t('cfg.entryControls.autoDetectTitle')}
                        className="w-full flex items-center justify-center gap-1 text-[10px] py-1 rounded hover:opacity-80 disabled:opacity-40"
                        style={{
                            background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                            color: 'var(--accent)',
                            border: '1px solid color-mix(in srgb, var(--accent) 30%, transparent)',
                        }}
                    >
                        <Wand2 size={10} /> {t('cfg.entryControls.autoDetect')}
                    </button>
                    {autoMsg && (
                        <p className="text-[9px]" style={{ color: 'var(--text-secondary)', opacity: 0.75 }}>
                            {autoMsg}
                        </p>
                    )}

                    {/* Steuerungs-Modell: separate Befehls-DPs oder Position über LEVEL */}
                    <div>
                        <Label>{t('cfg.entryControls.control')}</Label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['commands', 'cfg.entryControls.commandDps'],
                                    ['position', 'cfg.entryControls.positionMode'],
                                ] as const
                            ).map(([v, lbl]) => {
                                const active = sMode === v;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => onUpdate({ shutterMode: v === 'commands' ? undefined : v })}
                                        className="flex-1 text-[10px] py-1 rounded transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {t(lbl)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {sMode === 'position' ? (
                        <>
                            <p className="text-[9px]" style={{ color: 'var(--text-secondary)', opacity: 0.65 }}>
                                {t('cfg.entryControls.positionHint')}
                            </p>
                            <div className="grid grid-cols-2 gap-1.5">
                                <div>
                                    <Label>{t('cfg.entryControls.openValue')}</Label>
                                    <input
                                        type="number"
                                        className={iCls}
                                        style={iSty}
                                        placeholder="100"
                                        value={entry.shutterOpenValue ?? ''}
                                        onChange={(e) =>
                                            onUpdate({
                                                shutterOpenValue:
                                                    e.target.value === '' ? undefined : Number(e.target.value),
                                            })
                                        }
                                    />
                                </div>
                                <div>
                                    <Label>{t('cfg.entryControls.closeValue')}</Label>
                                    <input
                                        type="number"
                                        className={iCls}
                                        style={iSty}
                                        placeholder="0"
                                        value={entry.shutterCloseValue ?? ''}
                                        onChange={(e) =>
                                            onUpdate({
                                                shutterCloseValue:
                                                    e.target.value === '' ? undefined : Number(e.target.value),
                                            })
                                        }
                                    />
                                </div>
                            </div>
                            <DpRow
                                label={t('cfg.entryControls.stopDpOptional')}
                                value={entry.shutterStopDp}
                                onPick={() => setPickFor('shutterStopDp')}
                            />
                        </>
                    ) : (
                        <>
                            <div className="grid grid-cols-3 gap-1.5">
                                <DpRow
                                    label={t('cfg.entryControls.upDp')}
                                    value={entry.shutterUpDp}
                                    onPick={() => setPickFor('shutterUpDp')}
                                />
                                <DpRow
                                    label={t('cfg.entryControls.stopDp')}
                                    value={entry.shutterStopDp}
                                    onPick={() => setPickFor('shutterStopDp')}
                                />
                                <DpRow
                                    label={t('cfg.entryControls.downDp')}
                                    value={entry.shutterDownDp}
                                    onPick={() => setPickFor('shutterDownDp')}
                                />
                            </div>
                            <div>
                                <Label>{t('cfg.entryControls.writeValue')}</Label>
                                <input
                                    className={iCls}
                                    style={iSty}
                                    placeholder="true"
                                    value={entry.shutterWriteValue === undefined ? '' : String(entry.shutterWriteValue)}
                                    onChange={(e) =>
                                        onUpdate({
                                            shutterWriteValue: e.target.value === '' ? undefined : e.target.value,
                                        })
                                    }
                                />
                            </div>
                        </>
                    )}

                    <div>
                        <Label>{t('cfg.entryControls.buttonSize')}</Label>
                        <input
                            type="number"
                            min={16}
                            max={80}
                            className={iCls}
                            style={iSty}
                            placeholder="26"
                            value={entry.shutterButtonSize ?? ''}
                            onChange={(e) => {
                                const n = parseInt(e.target.value, 10);
                                onUpdate({ shutterButtonSize: isFinite(n) && n > 0 ? n : undefined });
                            }}
                        />
                    </div>

                    {/* ── Position: Anzeige und Regler in der Zeile ── */}
                    <div className="pt-1" style={{ borderTop: '1px solid var(--app-border)' }}>
                        <Label>{t('shutter.position')}</Label>
                    </div>
                    <DpRow
                        label={t('cfg.entryControls.actualPosition')}
                        value={entry.shutterActualDp}
                        onPick={() => setPickFor('shutterActualDp')}
                    />
                    <ToggleRow
                        label={t('cfg.entryControls.invertPosition')}
                        checked={!!entry.shutterInvert}
                        onChange={(v) => onUpdate({ shutterInvert: v || undefined })}
                    />
                    <ToggleRow
                        label={t('cfg.entryControls.showPosition')}
                        checked={!!entry.shutterShowValue}
                        onChange={(v) => onUpdate({ shutterShowValue: v || undefined })}
                    />
                    {entry.shutterShowValue && (
                        <ToggleRow
                            label={t('cfg.entryControls.closedPercent')}
                            checked={!!entry.shutterShowClosedPercent}
                            onChange={(v) => onUpdate({ shutterShowClosedPercent: v || undefined })}
                        />
                    )}
                    <ToggleRow
                        label={t('cfg.entryControls.sliderInRow')}
                        checked={!!entry.shutterShowSlider}
                        onChange={(v) => onUpdate({ shutterShowSlider: v || undefined })}
                    />
                    {entry.shutterShowSlider && (
                        <>
                            <div>
                                <Label>{t('cfg.entryControls.shutterSliderWidth')}</Label>
                                <input
                                    type="number"
                                    min={30}
                                    max={400}
                                    className={iCls}
                                    style={iSty}
                                    placeholder="64"
                                    value={entry.shutterSliderWidth ?? ''}
                                    onChange={(e) => {
                                        const n = parseInt(e.target.value, 10);
                                        onUpdate({ shutterSliderWidth: isFinite(n) && n > 0 ? n : undefined });
                                    }}
                                />
                            </div>
                            <ToggleRow
                                label={t('cfg.entryControls.commitOnRelease')}
                                checked={entry.shutterSendOnRelease !== false}
                                onChange={(v) => onUpdate({ shutterSendOnRelease: v ? undefined : false })}
                            />
                            <ToggleRow
                                label={t('cfg.entryControls.livePreview')}
                                checked={!!entry.shutterLivePreview}
                                onChange={(v) => onUpdate({ shutterLivePreview: v || undefined })}
                            />
                        </>
                    )}

                    {/* ── Lamellen ── */}
                    <div className="pt-1" style={{ borderTop: '1px solid var(--app-border)' }}>
                        <Label>{t('cfg.entryControls.tiltOptional')}</Label>
                    </div>
                    <DpRow
                        label={t('cfg.entryControls.tiltDp')}
                        value={entry.shutterTiltDp}
                        onPick={() => setPickFor('shutterTiltDp')}
                    />
                    {entry.shutterTiltDp && (
                        <>
                            <DpRow
                                label={t('cfg.entryControls.tiltActualDp')}
                                value={entry.shutterTiltActualDp}
                                onPick={() => setPickFor('shutterTiltActualDp')}
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                                <div>
                                    <Label>{t('cfg.entryControls.tiltClosed')}</Label>
                                    <input
                                        type="number"
                                        className={iCls}
                                        style={iSty}
                                        placeholder="0"
                                        value={entry.shutterTiltMin ?? ''}
                                        onChange={(e) =>
                                            onUpdate({
                                                shutterTiltMin:
                                                    e.target.value === '' ? undefined : Number(e.target.value),
                                            })
                                        }
                                    />
                                </div>
                                <div>
                                    <Label>{t('cfg.entryControls.tiltOpen')}</Label>
                                    <input
                                        type="number"
                                        className={iCls}
                                        style={iSty}
                                        placeholder="100"
                                        value={entry.shutterTiltMax ?? ''}
                                        onChange={(e) =>
                                            onUpdate({
                                                shutterTiltMax:
                                                    e.target.value === '' ? undefined : Number(e.target.value),
                                            })
                                        }
                                    />
                                </div>
                            </div>
                            <div>
                                <Label>{t('cond.partLabel')}</Label>
                                <input
                                    className={iCls}
                                    style={iSty}
                                    placeholder={t('shutter.tilt')}
                                    value={entry.shutterTiltLabel ?? ''}
                                    onChange={(e) => onUpdate({ shutterTiltLabel: e.target.value || undefined })}
                                />
                            </div>
                            <ToggleRow
                                label={t('cfg.entryControls.tiltInvert')}
                                checked={!!entry.shutterTiltInvert}
                                onChange={(v) => onUpdate({ shutterTiltInvert: v || undefined })}
                            />
                            <ToggleRow
                                label={t('cfg.entryControls.tiltShowValue')}
                                checked={!!entry.shutterShowTiltValue}
                                onChange={(v) => onUpdate({ shutterShowTiltValue: v || undefined })}
                            />
                            <ToggleRow
                                label={t('cfg.entryControls.tiltLivePreview')}
                                checked={entry.shutterTiltLivePreview !== false}
                                onChange={(v) => onUpdate({ shutterTiltLivePreview: v ? undefined : false })}
                            />
                            <ToggleRow
                                label={t('cfg.entryControls.commitOnRelease')}
                                checked={entry.shutterTiltSendOnRelease !== false}
                                onChange={(v) => onUpdate({ shutterTiltSendOnRelease: v ? undefined : false })}
                            />
                        </>
                    )}

                    {/* ── Rückmeldungen ── */}
                    <div className="pt-1" style={{ borderTop: '1px solid var(--app-border)' }}>
                        <Label>{t('cfg.entryControls.feedback')}</Label>
                    </div>
                    <DpRow
                        label={t('cfg.entryControls.activityDp')}
                        value={entry.shutterActivityDp}
                        onPick={() => setPickFor('shutterActivityDp')}
                    />
                    {entry.shutterActivityDp && (
                        <div>
                            <Label>{t('cfg.entryControls.movingValues')}</Label>
                            <input
                                className={`${iCls} font-mono`}
                                style={iSty}
                                placeholder="true,1"
                                value={entry.shutterActivityMovingValues ?? ''}
                                onChange={(e) => onUpdate({ shutterActivityMovingValues: e.target.value || undefined })}
                            />
                        </div>
                    )}
                    <DpRow
                        label={t('cfg.entryControls.directionDp')}
                        value={entry.shutterDirectionDp}
                        onPick={() => setPickFor('shutterDirectionDp')}
                    />
                    <DpRow
                        label={t('cfg.entryControls.lock')}
                        value={entry.shutterLockDp}
                        onPick={() => setPickFor('shutterLockDp')}
                    />
                    {entry.shutterLockDp && (
                        <div>
                            <Label>{t('cfg.entryControls.lockedValues')}</Label>
                            <input
                                className={`${iCls} font-mono`}
                                style={iSty}
                                placeholder="true,1"
                                value={entry.shutterLockValues ?? ''}
                                onChange={(e) => onUpdate({ shutterLockValues: e.target.value || undefined })}
                            />
                        </div>
                    )}
                </div>
            )}

            {/* ── Stepper ── */}
            {dt === 'stepper' && (
                <div className="grid grid-cols-3 gap-1.5">
                    {/* Zeit-Formate (#827): Anzeige/Lesen als Dauer, Schreiben getrennt wählbar —
                        Sprinkle Control zeigt "05:00", nimmt aber Minuten als Zahl an. */}
                    <div>
                        <Label>{t('countdown.cfg.format')}</Label>
                        <select
                            value={entry.stepTimeFormat ?? ''}
                            onChange={(e) => {
                                const f = (e.target.value || undefined) as EntryControlConfig['stepTimeFormat'];
                                onUpdate(
                                    f
                                        ? { stepTimeFormat: f }
                                        : {
                                              stepTimeFormat: undefined,
                                              stepUnit: undefined,
                                              stepWrite: entry.stepWrite === 'time' ? undefined : entry.stepWrite,
                                          },
                                );
                            }}
                            className={iCls}
                            style={iSty}
                        >
                            <option value="">{t('cfg.entryControls.number')}</option>
                            <option value="mm:ss">mm:ss</option>
                            <option value="hh:mm">hh:mm</option>
                            <option value="hh:mm:ss">hh:mm:ss</option>
                        </select>
                    </div>
                    <div>
                        <Label>{t('wf.edit.unit')}</Label>
                        <select
                            value={entry.stepUnit ?? ''}
                            disabled={!entry.stepTimeFormat}
                            onChange={(e) =>
                                onUpdate({ stepUnit: (e.target.value || undefined) as EntryControlConfig['stepUnit'] })
                            }
                            className={`${iCls} disabled:opacity-40`}
                            style={iSty}
                        >
                            <option value="">
                                {entry.stepTimeFormat === 'hh:mm'
                                    ? t('cfg.entryControls.minutes')
                                    : t('cfg.entryControls.seconds')}
                            </option>
                            <option value="s">{t('cfg.entryControls.seconds')}</option>
                            <option value="min">{t('cfg.entryControls.minutes')}</option>
                            <option value="h">{t('cfg.entryControls.hours')}</option>
                        </select>
                    </div>
                    <div>
                        <Label>{t('cfg.entryControls.writes')}</Label>
                        <select
                            value={entry.stepWrite ?? 'number'}
                            onChange={(e) =>
                                onUpdate({
                                    stepWrite:
                                        e.target.value === 'number'
                                            ? undefined
                                            : (e.target.value as EntryControlConfig['stepWrite']),
                                })
                            }
                            className={iCls}
                            style={iSty}
                        >
                            <option value="number">{t('cfg.entryControls.number')}</option>
                            <option value="string">{t('cfg.entryControls.numberAsText')}</option>
                            {entry.stepTimeFormat && <option value="time">{entry.stepTimeFormat}</option>}
                        </select>
                    </div>
                    <div>
                        <Label>Min</Label>
                        <input
                            type="number"
                            className={iCls}
                            style={iSty}
                            value={entry.stepMin ?? ''}
                            onChange={(e) =>
                                onUpdate({ stepMin: e.target.value === '' ? undefined : Number(e.target.value) })
                            }
                        />
                    </div>
                    <div>
                        <Label>Max</Label>
                        <input
                            type="number"
                            className={iCls}
                            style={iSty}
                            value={entry.stepMax ?? ''}
                            onChange={(e) =>
                                onUpdate({ stepMax: e.target.value === '' ? undefined : Number(e.target.value) })
                            }
                        />
                    </div>
                    <div>
                        <Label>{t('cfg.entryControls.step')}</Label>
                        <input
                            type="number"
                            className={iCls}
                            style={iSty}
                            placeholder="1"
                            value={entry.stepStep ?? ''}
                            onChange={(e) =>
                                onUpdate({ stepStep: e.target.value === '' ? undefined : Number(e.target.value) })
                            }
                        />
                    </div>
                </div>
            )}

            {/* ── Wert-Presets: Tasten (Pillen) und Auswahlfeld (Dropdown) ──
                Beide Darstellungen teilen sich dieselbe Werteliste, damit ein Umschalten
                zwischen ihnen die gepflegten Einträge behält (Issue #609). */}
            {(dt === 'buttons' || dt === 'select') && (
                <div className="space-y-1">
                    {/* Herkunft der Werte — Liste oder JSON-Datenpunkt, wie beim Auswahl-Widget. */}
                    <div>
                        <Label>{t('cfg.entryControls.source')}</Label>
                        <div className="flex gap-1">
                            {(
                                [
                                    [undefined, 'cfg.entryControls.list'],
                                    ['json', 'cfg.enum.jsonDp'],
                                ] as const
                            ).map(([src, label]) => {
                                const active = (entry.presetsSource ?? undefined) === src;
                                return (
                                    <button
                                        key={label}
                                        onClick={() => onUpdate({ presetsSource: src })}
                                        className="flex-1 text-[10px] px-2 py-1 rounded transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {t(label)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    {dt === 'buttons' && (
                        <ToggleRow
                            label={t('cfg.entryControls.asDropdown')}
                            checked={!!entry.presetSelect}
                            onChange={(v) => onUpdate({ presetSelect: v || undefined })}
                        />
                    )}
                    {dt === 'select' && (
                        <>
                            <ToggleRow
                                label={t('cfg.entryControls.showSelect')}
                                checked={entry.selectShowSelect !== false}
                                onChange={(v) => onUpdate({ selectShowSelect: v ? undefined : false })}
                            />
                            <ToggleRow
                                label={t('cfg.entryControls.showCurrent')}
                                checked={entry.selectShowValue ?? entry.selectShowSelect === false}
                                onChange={(v) => onUpdate({ selectShowValue: v || undefined })}
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                                <div>
                                    <Label>{t('cfg.entryControls.valueDisplay')}</Label>
                                    <select
                                        value={entry.selectEntryDisplay ?? 'text'}
                                        onChange={(e) =>
                                            onUpdate({
                                                selectEntryDisplay:
                                                    e.target.value === 'text'
                                                        ? undefined
                                                        : (e.target.value as EnumEntryDisplay),
                                            })
                                        }
                                        className={iCls}
                                        style={iSty}
                                    >
                                        <option value="text">{t('wf.edit.style.text')}</option>
                                        <option value="icon-text">{t('cfg.enum.iconText')}</option>
                                        <option value="icon">{t('cfg.entryControls.iconOnly')}</option>
                                    </select>
                                </div>
                                <div>
                                    <Label>{t('cfg.entryControls.width')}</Label>
                                    <input
                                        type="number"
                                        min={40}
                                        max={400}
                                        className={iCls}
                                        style={iSty}
                                        placeholder="auto"
                                        value={entry.selectWidth ?? ''}
                                        onChange={(e) => {
                                            const n = parseInt(e.target.value, 10);
                                            onUpdate({ selectWidth: isFinite(n) && n > 0 ? n : undefined });
                                        }}
                                    />
                                </div>
                            </div>
                        </>
                    )}
                    {entry.presetsSource === 'json' ? (
                        <>
                            <DpRow
                                label={t('cfg.entryControls.jsonDp')}
                                value={entry.presetsDp}
                                onPick={() => setPickFor('presetsDp')}
                            />
                            <p className="text-[9px] leading-tight" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.entryControls.jsonHint')}
                            </p>
                            <div className="grid grid-cols-2 gap-1.5">
                                {(
                                    [
                                        ['presetsValueKey', 'cfg.entryControls.valueField', 'value'],
                                        ['presetsLabelKey', 'cfg.entryControls.textField', 'label'],
                                        ['presetsColorKey', 'cfg.entryControls.colorField', 'color'],
                                        ['presetsIconKey', 'cfg.entryControls.iconField', 'icon'],
                                        ['presetsImageKey', 'cfg.entryControls.imageField', 'image'],
                                    ] as const
                                ).map(([key, label, ph]) => (
                                    <div key={key}>
                                        <Label>{t(label)}</Label>
                                        <input
                                            className={`${iCls} font-mono`}
                                            style={iSty}
                                            placeholder={ph}
                                            value={entry[key] ?? ''}
                                            onChange={(e) => onUpdate({ [key]: e.target.value || undefined })}
                                        />
                                    </div>
                                ))}
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="flex items-center justify-between">
                                <Label>
                                    {dt === 'select'
                                        ? t('cfg.entryControls.selectEntries')
                                        : t('cfg.entryControls.valueButtons')}
                                </Label>
                                <button
                                    onClick={() => onUpdate({ presets: [...presets, { value: '', label: '' }] })}
                                    className="text-[10px] px-1.5 py-0.5 rounded hover:opacity-80"
                                    style={{
                                        background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                                        color: 'var(--accent)',
                                    }}
                                >
                                    {t('cfg.entryControls.add')}
                                </button>
                            </div>
                            {presets.map((p, i) => (
                                <div key={i} className="space-y-1">
                                    <div className="flex items-center gap-1">
                                        <button
                                            onClick={() => setPresetIconFor(i)}
                                            title={p.icon || t('cfg.entryControls.pickIcon')}
                                            className="shrink-0 flex items-center justify-center rounded hover:opacity-80"
                                            style={{ ...iSty, width: 26, height: 26 }}
                                        >
                                            {p.icon ? (
                                                <AuraIcon icon={toIconifyId(p.icon)} width={14} height={14} />
                                            ) : (
                                                <Plus
                                                    size={12}
                                                    style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                                                />
                                            )}
                                        </button>
                                        <input
                                            className={`${iCls} font-mono`}
                                            style={{ ...iSty, width: 56 }}
                                            placeholder={t('cond.value')}
                                            value={String(p.value)}
                                            onChange={(e) => {
                                                const raw = e.target.value;
                                                const num = Number(raw);
                                                setPreset(i, { value: raw !== '' && isFinite(num) ? num : raw });
                                            }}
                                        />
                                        <input
                                            className={iCls}
                                            style={iSty}
                                            placeholder={t('cfg.enum.fieldLabel')}
                                            value={p.label ?? ''}
                                            onChange={(e) => setPreset(i, { label: e.target.value || undefined })}
                                        />
                                        <ColorPicker
                                            value={p.color || '#94a3b8'}
                                            onChange={(v) => setPreset(i, { color: v })}
                                            className="w-7 h-6 rounded cursor-pointer shrink-0"
                                            style={{ border: '1px solid var(--app-border)', padding: '1px' }}
                                        />
                                        <button
                                            onClick={() => onUpdate({ presets: presets.filter((_, j) => j !== i) })}
                                            className="shrink-0 hover:opacity-70 p-1"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            <X size={11} />
                                        </button>
                                    </div>
                                    <div className="flex items-center gap-1 pl-[30px]">
                                        <select
                                            value={p.render ?? 'text'}
                                            onChange={(e) => {
                                                const v = e.target.value;
                                                setPreset(i, {
                                                    render: v === 'text' ? undefined : (v as EnumRender),
                                                });
                                            }}
                                            className={iCls}
                                            style={{ ...iSty, width: 78 }}
                                        >
                                            <option value="text">{t('wf.edit.style.text')}</option>
                                            <option value="icon">{t('wf.edit.icon')}</option>
                                            <option value="image">{t('widget.image')}</option>
                                            <option value="html">HTML</option>
                                        </select>
                                        {p.render === 'image' && (
                                            <input
                                                className={`${iCls} font-mono`}
                                                style={iSty}
                                                placeholder={t('cfg.entryControls.imagePath')}
                                                value={p.image ?? ''}
                                                onChange={(e) => setPreset(i, { image: e.target.value || undefined })}
                                            />
                                        )}
                                        {(p.render === 'image' || p.render === 'icon') && (
                                            <input
                                                type="number"
                                                min={8}
                                                max={64}
                                                className={iCls}
                                                style={{ ...iSty, width: 52 }}
                                                placeholder="14"
                                                title={t('cfg.entryControls.sizePx')}
                                                value={p.size ?? ''}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value, 10);
                                                    setPreset(i, { size: isFinite(n) && n > 0 ? n : undefined });
                                                }}
                                            />
                                        )}
                                    </div>
                                </div>
                            ))}
                            {presets.length === 0 && (
                                <p
                                    className="text-[9px] italic"
                                    style={{ color: 'var(--text-secondary)', opacity: 0.45 }}
                                >
                                    {dt === 'select'
                                        ? t('cfg.entryControls.noValuesSelect')
                                        : t('cfg.entryControls.noValuesButtons')}
                                </p>
                            )}
                            <ImagePathHint values={presets.map((p) => p.image)} />
                        </>
                    )}
                </div>
            )}

            {dt === 'momentary' && (
                <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                        <div>
                            <Label>{t('cond.partLabel')}</Label>
                            <input
                                className={iCls}
                                style={iSty}
                                placeholder={t('entry.trigger')}
                                value={entry.pulseLabel ?? ''}
                                onChange={(e) => onUpdate({ pulseLabel: e.target.value || undefined })}
                            />
                        </div>
                        <div>
                            <Label>{t('cfg.groupAction.pulseValue')}</Label>
                            <input
                                className={`${iCls} font-mono`}
                                style={iSty}
                                placeholder="true"
                                value={entry.pulseValue === undefined ? '' : String(entry.pulseValue)}
                                onChange={(e) =>
                                    onUpdate({ pulseValue: e.target.value === '' ? undefined : e.target.value })
                                }
                            />
                        </div>
                    </div>
                    <div className="flex items-center justify-between">
                        <label className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.groupAction.pulseReset')}
                        </label>
                        <button
                            onClick={() => onUpdate({ pulseReset: !entry.pulseReset })}
                            className="relative w-9 h-5 rounded-full transition-colors"
                            style={{ background: entry.pulseReset ? 'var(--accent)' : 'var(--app-border)' }}
                        >
                            <span
                                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                                style={{ left: entry.pulseReset ? '18px' : '2px' }}
                            />
                        </button>
                    </div>
                    {entry.pulseReset && (
                        <div className="grid grid-cols-2 gap-1.5">
                            <div>
                                <Label>{t('cfg.groupAction.pulseResetValue')}</Label>
                                <input
                                    className={`${iCls} font-mono`}
                                    style={iSty}
                                    placeholder="false"
                                    value={entry.pulseResetValue === undefined ? '' : String(entry.pulseResetValue)}
                                    onChange={(e) =>
                                        onUpdate({
                                            pulseResetValue: e.target.value === '' ? undefined : e.target.value,
                                        })
                                    }
                                />
                            </div>
                            <div>
                                <Label>{t('cfg.groupAction.pulseDelay')}</Label>
                                <input
                                    type="number"
                                    className={`${iCls} tabular-nums`}
                                    style={iSty}
                                    placeholder="500"
                                    value={entry.pulseDelay ?? ''}
                                    onChange={(e) =>
                                        onUpdate({
                                            pulseDelay: e.target.value === '' ? undefined : Number(e.target.value),
                                        })
                                    }
                                />
                            </div>
                        </div>
                    )}
                    <ToggleRow
                        label={t('cfg.entryControls.confirm')}
                        checked={!!entry.confirm}
                        onChange={(v) => onUpdate({ confirm: v || undefined })}
                    />
                    {entry.confirm && (
                        <input
                            className={iCls}
                            style={iSty}
                            placeholder={t('cfg.entryControls.confirmTrigger')}
                            value={entry.confirmText ?? ''}
                            onChange={(e) => onUpdate({ confirmText: e.target.value || undefined })}
                        />
                    )}
                </div>
            )}

            {/* ── Zustände (Wert→Label/Icon/Farbe) ── */}
            {dt === 'states' && (
                <div className="space-y-1">
                    <button
                        onClick={loadStatesFromObject}
                        disabled={!entry.id}
                        title={t('cfg.entryControls.loadStatesTitle')}
                        className="w-full flex items-center justify-center gap-1 text-[10px] py-1 rounded hover:opacity-80 disabled:opacity-40"
                        style={{
                            background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                            color: 'var(--accent)',
                            border: '1px solid color-mix(in srgb, var(--accent) 30%, transparent)',
                        }}
                    >
                        <Wand2 size={10} /> {t('cfg.entryControls.loadStates')}
                    </button>
                    {stateMsg && (
                        <p className="text-[9px]" style={{ color: 'var(--text-secondary)', opacity: 0.75 }}>
                            {stateMsg}
                        </p>
                    )}
                    <div className="flex items-center justify-between">
                        <Label>{t('cfg.entryControls.stateMapping')}</Label>
                        <button
                            onClick={() =>
                                onUpdate({ states: [...stateMaps, { value: '', label: '', color: undefined }] })
                            }
                            className="text-[10px] px-1.5 py-0.5 rounded hover:opacity-80"
                            style={{
                                background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                                color: 'var(--accent)',
                            }}
                        >
                            {t('cfg.entryControls.add')}
                        </button>
                    </div>
                    {stateMaps.map((s, i) => (
                        <div key={i} className="space-y-1">
                            <div className="flex items-center gap-1">
                                <button
                                    onClick={() => setStatePickFor(i)}
                                    title={s.icon || t('cfg.entryControls.pickIcon')}
                                    className="shrink-0 flex items-center justify-center rounded hover:opacity-80"
                                    style={{ ...iSty, width: 26, height: 26 }}
                                >
                                    {s.icon ? (
                                        <AuraIcon icon={toIconifyId(s.icon)} width={14} height={14} />
                                    ) : (
                                        <Plus size={12} style={{ color: 'var(--text-secondary)', opacity: 0.6 }} />
                                    )}
                                </button>
                                <select
                                    value={s.op ?? '=='}
                                    title={t('cfg.entryControls.comparison')}
                                    onChange={(e) => {
                                        const v = e.target.value;
                                        setStateMap(i, { op: v === '==' ? undefined : (v as ConditionOperator) });
                                    }}
                                    className={iCls}
                                    style={{ ...iSty, width: 46 }}
                                >
                                    <option value="==">=</option>
                                    <option value="!=">≠</option>
                                    <option value=">">&gt;</option>
                                    <option value=">=">≥</option>
                                    <option value="<">&lt;</option>
                                    <option value="<=">≤</option>
                                    <option value="contains">{t('cfg.entryControls.contains')}</option>
                                </select>
                                <input
                                    className={`${iCls} font-mono`}
                                    style={{ ...iSty, width: 56 }}
                                    placeholder={t('cond.value')}
                                    value={String(s.value)}
                                    onChange={(e) => {
                                        const raw = e.target.value;
                                        const num = Number(raw);
                                        setStateMap(i, { value: raw !== '' && isFinite(num) ? num : raw });
                                    }}
                                />
                                <input
                                    className={iCls}
                                    style={iSty}
                                    placeholder={t('wf.edit.style.text')}
                                    value={s.label ?? ''}
                                    onChange={(e) => setStateMap(i, { label: e.target.value || undefined })}
                                />
                                <ColorPicker
                                    value={s.color || '#94a3b8'}
                                    onChange={(v) => setStateMap(i, { color: v })}
                                    className="w-7 h-6 rounded cursor-pointer shrink-0"
                                    style={{ border: '1px solid var(--app-border)', padding: '1px' }}
                                />
                                <button
                                    onClick={() => onUpdate({ states: stateMaps.filter((_, j) => j !== i) })}
                                    className="shrink-0 hover:opacity-70 p-1"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <X size={11} />
                                </button>
                            </div>
                            <div className="flex items-center gap-1 pl-[30px]">
                                <select
                                    value={s.render ?? 'text'}
                                    onChange={(e) => {
                                        const v = e.target.value;
                                        setStateMap(i, { render: v === 'text' ? undefined : (v as EnumRender) });
                                    }}
                                    className={iCls}
                                    style={{ ...iSty, width: 78 }}
                                >
                                    <option value="text">{t('wf.edit.style.text')}</option>
                                    <option value="icon">{t('wf.edit.icon')}</option>
                                    <option value="image">{t('widget.image')}</option>
                                    <option value="html">HTML</option>
                                </select>
                                {s.render === 'image' && (
                                    <input
                                        className={`${iCls} font-mono`}
                                        style={iSty}
                                        placeholder={t('cfg.entryControls.imagePath')}
                                        value={s.image ?? ''}
                                        onChange={(e) => setStateMap(i, { image: e.target.value || undefined })}
                                    />
                                )}
                                {(s.render === 'image' || s.render === 'icon') && (
                                    <input
                                        type="number"
                                        min={8}
                                        max={64}
                                        className={iCls}
                                        style={{ ...iSty, width: 52 }}
                                        placeholder="16"
                                        title={t('cfg.entryControls.sizePx')}
                                        value={s.size ?? ''}
                                        onChange={(e) => {
                                            const n = parseInt(e.target.value, 10);
                                            setStateMap(i, { size: isFinite(n) && n > 0 ? n : undefined });
                                        }}
                                    />
                                )}
                            </div>
                        </div>
                    ))}
                    <p className="text-[9px] leading-tight" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {t('cfg.entryControls.statesHint')}
                    </p>
                    <ImagePathHint values={stateMaps.map((s) => s.image)} />
                    {stateMaps.length === 0 && (
                        <p className="text-[9px] italic" style={{ color: 'var(--text-secondary)', opacity: 0.45 }}>
                            {t('cfg.entryControls.statesExample')}
                        </p>
                    )}
                </div>
            )}

            {/* ── Fenster-/Türkontakt (Preset-Wertemapping + Aussehen je Zustand) ── */}
            {dt === 'contact' && (
                <div className="space-y-1">
                    <div>
                        <Label>{t('cfg.entryControls.valueMapping')}</Label>
                        <select
                            value={contactPreset}
                            onChange={(e) => {
                                const next = e.target.value;
                                if (next !== 'custom') {
                                    onUpdate({
                                        contactPreset: next,
                                        contactValuesClosed: undefined,
                                        contactValuesTilted: undefined,
                                        contactValuesOpen: undefined,
                                    });
                                } else {
                                    const cur = WC_PRESETS[contactPreset] ?? WC_PRESETS.hmip;
                                    onUpdate({
                                        contactPreset: 'custom',
                                        contactValuesClosed: cur.closed,
                                        contactValuesTilted: cur.tilted,
                                        contactValuesOpen: cur.open,
                                    });
                                }
                            }}
                            className={iCls}
                            style={iSty}
                        >
                            {Object.entries(WC_PRESET_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                    {lbl}
                                </option>
                            ))}
                        </select>
                    </div>
                    {contactPreset === 'custom' &&
                        (['closed', 'tilted', 'open'] as const).map((st) => {
                            const cur =
                                st === 'closed'
                                    ? entry.contactValuesClosed
                                    : st === 'tilted'
                                      ? entry.contactValuesTilted
                                      : entry.contactValuesOpen;
                            return (
                                <div key={st}>
                                    <Label>
                                        {t('cfg.entryControls.contactValues', { state: WC_FALLBACK[st].label })}
                                    </Label>
                                    <input
                                        className={`${iCls} font-mono`}
                                        style={iSty}
                                        placeholder={WC_PRESETS.hmip[st] || '–'}
                                        value={cur ?? WC_PRESETS.hmip[st]}
                                        onChange={(e) => {
                                            const v = e.target.value;
                                            onUpdate(
                                                st === 'closed'
                                                    ? { contactValuesClosed: v }
                                                    : st === 'tilted'
                                                      ? { contactValuesTilted: v }
                                                      : { contactValuesOpen: v },
                                            );
                                        }}
                                    />
                                </div>
                            );
                        })}
                    <Label>{t('cfg.entryControls.appearance')}</Label>
                    {(['closed', 'tilted', 'open'] as const).map((st) => {
                        const ov = entry.contactAppearance?.[st];
                        const fb = WC_FALLBACK[st];
                        return (
                            <div key={st} className="flex items-center gap-1">
                                <button
                                    onClick={() => setContactIconPickFor(st)}
                                    title={ov?.icon || fb.label}
                                    className="shrink-0 flex items-center justify-center rounded hover:opacity-80"
                                    style={{ ...iSty, width: 26, height: 26 }}
                                >
                                    <AuraIcon
                                        icon={toIconifyId(ov?.icon || WC_FALLBACK_ICON_NAME[st])}
                                        width={14}
                                        height={14}
                                    />
                                </button>
                                <input
                                    className={iCls}
                                    style={iSty}
                                    placeholder={fb.label}
                                    value={ov?.label ?? ''}
                                    onChange={(e) => setContactAppearance(st, { label: e.target.value || undefined })}
                                />
                                <ColorPicker
                                    value={ov?.color || fb.color}
                                    onChange={(v) => setContactAppearance(st, { color: v })}
                                    className="w-7 h-6 rounded cursor-pointer shrink-0"
                                    style={{ border: '1px solid var(--app-border)', padding: '1px' }}
                                />
                            </div>
                        );
                    })}
                    {/* Verriegelung - das Schloss-Datenpunkt-Feld des Kontakt-Widgets. */}
                    <DpRow
                        label={t('cfg.entryControls.lockOptional')}
                        value={entry.contactLockDp}
                        onPick={() => setPickFor('contactLockDp')}
                    />
                    {entry.contactLockDp && (
                        <>
                            <div>
                                <Label>{t('cfg.entryControls.lockClosedValues')}</Label>
                                <input
                                    className={`${iCls} font-mono`}
                                    style={iSty}
                                    placeholder="true,1"
                                    value={entry.contactLockValues ?? ''}
                                    onChange={(e) => onUpdate({ contactLockValues: e.target.value || undefined })}
                                />
                            </div>
                            <button
                                onClick={() => onUpdate({ contactLockDp: undefined, contactLockValues: undefined })}
                                className="text-[9px] px-1.5 py-0.5 rounded hover:opacity-80"
                                style={{ background: 'var(--app-bg)', color: 'var(--text-secondary)' }}
                            >
                                {t('cfg.entryControls.removeLock')}
                            </button>
                        </>
                    )}
                </div>
            )}

            {/* ── Eingabefeld (Freitext / Zahl) ── */}
            {dt === 'input' && (
                <div className="space-y-1.5">
                    <div>
                        <Label>{t('cfg.entryControls.placeholder')}</Label>
                        <input
                            className={iCls}
                            style={iSty}
                            placeholder={t('cfg.entryControls.egPlaceholder')}
                            value={entry.inputPlaceholder ?? ''}
                            onChange={(e) => onUpdate({ inputPlaceholder: e.target.value || undefined })}
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                        <div>
                            <Label>{t('cfg.entryControls.fieldWidth')}</Label>
                            <input
                                type="number"
                                min={40}
                                max={600}
                                className={iCls}
                                style={iSty}
                                placeholder="110"
                                value={entry.inputWidth ?? ''}
                                onChange={(e) => {
                                    const n = parseInt(e.target.value, 10);
                                    onUpdate({ inputWidth: isFinite(n) && n > 0 ? n : undefined });
                                }}
                            />
                        </div>
                        <div>
                            <Label>{t('cfg.entryControls.inputMode')}</Label>
                            <select
                                value={entry.inputMode ?? 'text'}
                                onChange={(e) =>
                                    onUpdate({ inputMode: e.target.value === 'number' ? 'number' : undefined })
                                }
                                className={iCls}
                                style={iSty}
                            >
                                <option value="text">{t('wf.edit.style.text')}</option>
                                <option value="number">{t('cfg.entryControls.number')}</option>
                            </select>
                        </div>
                    </div>
                    {/* Zahlmodus: Bereich und Schrittweite wie im Eingabefeld-Widget. */}
                    {entry.inputMode === 'number' && !entry.inputMultiline && (
                        <div className="grid grid-cols-3 gap-1.5">
                            <div>
                                <Label>Min</Label>
                                <input
                                    type="number"
                                    className={iCls}
                                    style={iSty}
                                    value={entry.inputMin ?? ''}
                                    onChange={(e) =>
                                        onUpdate({
                                            inputMin: e.target.value === '' ? undefined : Number(e.target.value),
                                        })
                                    }
                                />
                            </div>
                            <div>
                                <Label>Max</Label>
                                <input
                                    type="number"
                                    className={iCls}
                                    style={iSty}
                                    value={entry.inputMax ?? ''}
                                    onChange={(e) =>
                                        onUpdate({
                                            inputMax: e.target.value === '' ? undefined : Number(e.target.value),
                                        })
                                    }
                                />
                            </div>
                            <div>
                                <Label>{t('cfg.entryControls.step')}</Label>
                                <input
                                    type="number"
                                    className={iCls}
                                    style={iSty}
                                    placeholder="1"
                                    value={entry.inputStep ?? ''}
                                    onChange={(e) =>
                                        onUpdate({
                                            inputStep: e.target.value === '' ? undefined : Number(e.target.value),
                                        })
                                    }
                                />
                            </div>
                        </div>
                    )}
                    <ToggleRow
                        label={t('cfg.entryControls.multiline')}
                        checked={!!entry.inputMultiline}
                        onChange={(v) => onUpdate({ inputMultiline: v || undefined })}
                    />
                    {entry.inputMultiline && (
                        <div>
                            <Label>{t('cfg.entryControls.inputHeight')}</Label>
                            <input
                                type="number"
                                min={24}
                                max={400}
                                className={iCls}
                                style={iSty}
                                placeholder="48"
                                value={entry.inputHeight ?? ''}
                                onChange={(e) => {
                                    const n = parseInt(e.target.value, 10);
                                    onUpdate({ inputHeight: isFinite(n) && n > 0 ? n : undefined });
                                }}
                            />
                        </div>
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                        <div>
                            <Label>{t('cfg.entryControls.submit')}</Label>
                            <select
                                value={entry.inputSubmitMode ?? 'submit'}
                                onChange={(e) =>
                                    onUpdate({ inputSubmitMode: e.target.value === 'live' ? 'live' : undefined })
                                }
                                className={iCls}
                                style={iSty}
                            >
                                <option value="submit">{t('cfg.entryControls.afterConfirm')}</option>
                                <option value="live">{t('cfg.entryControls.everyKey')}</option>
                            </select>
                        </div>
                        <div>
                            <Label>{t('cfg.entryControls.textAlign')}</Label>
                            <select
                                value={entry.inputTextAlign ?? 'left'}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    onUpdate({
                                        inputTextAlign: v === 'left' ? undefined : (v as 'center' | 'right'),
                                    });
                                }}
                                className={iCls}
                                style={iSty}
                            >
                                <option value="left">{t('wf.edit.alignLeft')}</option>
                                <option value="center">{t('cfg.entryControls.center')}</option>
                                <option value="right">{t('wf.edit.alignRight')}</option>
                            </select>
                        </div>
                    </div>
                    {/* Einheit neben dem Feld (Issue #622). Der Text ist die Einheit des
                        Eintrags - in der dynamischen Liste kommt sie beim Abgleich aus
                        common.unit, in der statischen aus dem Feld "Einheit". */}
                    <ToggleRow
                        label={t('cfg.entryControls.unitNextTo')}
                        checked={!!entry.inputShowUnit}
                        onChange={(v) => onUpdate({ inputShowUnit: v || undefined })}
                    />
                    {entry.inputShowUnit && !entry.unit && (
                        <p
                            className="text-[9px] leading-tight"
                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                        >
                            {t('cfg.entryControls.noUnitHint')}
                        </p>
                    )}
                    <p className="text-[9px] leading-tight" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {inputSubmitMode === 'live'
                            ? t('cfg.entryControls.liveHint')
                            : t('cfg.entryControls.submitHint')}
                    </p>
                    {/* Alles darunter gilt nur für „Nach Bestätigung“ und ohne Schreibschutz. */}
                    {inputSubmitMode === 'submit' && !entry.inputReadOnly && (
                        <>
                            <ToggleRow
                                label={t('cfg.entryControls.showSubmit')}
                                checked={entry.inputShowSubmit !== false}
                                onChange={(v) => onUpdate({ inputShowSubmit: v ? undefined : false })}
                            />
                            <ToggleRow
                                label={t('cfg.entryControls.clearAfterSubmit')}
                                checked={!!entry.inputClearAfterSubmit}
                                onChange={(v) => onUpdate({ inputClearAfterSubmit: v || undefined })}
                            />
                            {entry.inputClearAfterSubmit && (
                                <p
                                    className="text-[9px] leading-tight"
                                    style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                >
                                    {t('cfg.entryControls.commandFieldHint')}
                                </p>
                            )}
                            <ToggleRow
                                label={t('cfg.entryControls.confirm')}
                                checked={!!entry.confirm}
                                onChange={(v) => onUpdate({ confirm: v || undefined })}
                            />
                            {entry.confirm && (
                                <input
                                    className={iCls}
                                    style={iSty}
                                    placeholder={t('cfg.entryControls.confirmSend')}
                                    value={entry.confirmText ?? ''}
                                    onChange={(e) => onUpdate({ confirmText: e.target.value || undefined })}
                                />
                            )}
                        </>
                    )}
                    <ToggleRow
                        label={t('cfg.entryControls.readOnly')}
                        checked={!!entry.inputReadOnly}
                        onChange={(v) => onUpdate({ inputReadOnly: v || undefined })}
                    />
                </div>
            )}

            {pickFor && (
                <DatapointPicker
                    currentValue={(entry[pickFor] as string) || ''}
                    onSelect={(id) => {
                        if (id) onUpdate({ [pickFor]: id });
                        setPickFor(null);
                    }}
                    onClose={() => setPickFor(null)}
                />
            )}
            {switchIconFor && (
                <IconPickerModal
                    current={entry[switchIconFor] ?? ''}
                    onSelect={(name) => {
                        onUpdate({ [switchIconFor]: name || undefined });
                        setSwitchIconFor(null);
                    }}
                    onClose={() => setSwitchIconFor(null)}
                />
            )}
            {presetIconFor !== null && (
                <IconPickerModal
                    current={presets[presetIconFor]?.icon ?? ''}
                    onSelect={(name) => {
                        // A picked icon only shows up in the icon/HTML-free modes, so
                        // switch the button over unless it already draws something else.
                        setPreset(presetIconFor, {
                            icon: name || undefined,
                            render: name && !presets[presetIconFor]?.render ? 'icon' : presets[presetIconFor]?.render,
                        });
                        setPresetIconFor(null);
                    }}
                    onClose={() => setPresetIconFor(null)}
                />
            )}
            {statePickFor !== null && (
                <IconPickerModal
                    current={stateMaps[statePickFor]?.icon ?? ''}
                    onSelect={(name) => {
                        setStateMap(statePickFor, { icon: name || undefined });
                        setStatePickFor(null);
                    }}
                    onClose={() => setStatePickFor(null)}
                />
            )}
            {contactIconPickFor !== null && (
                <IconPickerModal
                    current={
                        entry.contactAppearance?.[contactIconPickFor]?.icon ?? WC_FALLBACK_ICON_NAME[contactIconPickFor]
                    }
                    onSelect={(name) => {
                        setContactAppearance(contactIconPickFor, { icon: name || undefined });
                        setContactIconPickFor(null);
                    }}
                    onClose={() => setContactIconPickFor(null)}
                />
            )}
        </div>
    );
}
