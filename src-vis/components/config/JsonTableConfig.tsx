import { useMemo, useState, type ReactNode } from 'react';
import { Plus, Trash2, X, ChevronUp, ChevronDown, RefreshCw, AlignLeft, AlignCenter, AlignRight } from 'lucide-react';
import { parseJson, type JsonColumnDef } from '../widgets/JsonTableWidget';
import { ColorPicker } from '../common/ColorPicker';
import { ImagePathHint } from './ImagePathHint';
import { ConfigModal } from './ConfigModal';
import { EnumEntriesEditor } from './EnumEntriesEditor';
import { CommonStatesImport } from './CommonStatesImport';
import { mergeStatesIntoEntries } from '../../utils/commonStates';
import { RowClickSection } from './RowClickSection';
import type { RowPopupOptions } from '../../utils/rowClickAction';
import { rowTokenName } from '../../utils/jsonTableFormat';
import type { WidgetConfig } from '../../types';
import { JsonTableSortSection } from './JsonTableSortSection';
import { ConfigSection, SubGroup } from './ConfigSection';
import { ToggleRow, VisibleFieldsSection, type VisibleField } from './VisibleFieldsSection';
import type { JsonSortRule } from '../../utils/jsonTableSort';
import { getStateDirect } from '../../hooks/useIoBroker';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useT } from '../../i18n';
import {
    VALUE_TRANSFORM_PRESETS,
    applyValueTransform,
    chooseTransformPreset,
    selectedTransformPreset,
} from '../../utils/valueTransform';
import { TIME_DISPLAY_PRESETS, formatTimeDisplay, hasTimeDisplay } from '../../utils/timeDisplay';
import { NUMBER_FORMATS, NUMBER_FORMAT_SAMPLES, type NumberFormat } from '../../utils/formatValue';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';

interface Props {
    /** Whole widget — the row-click editor reuses the regular click-action editor. */
    config: WidgetConfig;
    datapoint: string;
    options: Record<string, unknown>;
    onChange: (patch: Record<string, unknown>) => void;
    /** The shared main datapoint field (WidgetFrame renderMainDpField). */
    mainDpField: ReactNode;
}

const jCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
/** Tighter field, for the format sections nested inside a column card. */
const fmtCls = 'w-full text-xs rounded-lg px-2 py-1 focus:outline-none';
const fmtMonoCls = `${fmtCls} font-mono`;
const hintSty: React.CSSProperties = { color: 'var(--text-secondary)', opacity: 0.7 };
const jSty: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

function Toggle({ value, onToggle }: { value: boolean; onToggle: () => void }) {
    return (
        <button
            onClick={onToggle}
            className="relative w-9 h-5 rounded-full transition-colors shrink-0"
            style={{ background: value ? 'var(--accent)' : 'var(--app-border)' }}
        >
            <span
                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                style={{ left: value ? '18px' : '2px' }}
            />
        </button>
    );
}

/**
 * Colour row of the look options: a picker plus a text field for theme tokens and CSS
 * values. The picker gets the whole value — it takes a theme token and a light/dark
 * pair, and handing it a default instead would write that default back over the
 * pair (#689); `pickerFallback` only fills an unset value.
 */
function ColorField({
    label,
    value,
    fallback,
    pickerFallback,
    onChange,
}: {
    label: string;
    value: string | undefined;
    /** What the widget uses while unset — shown in the text field and as placeholder. */
    fallback: string;
    pickerFallback: string;
    onChange: (v: string | undefined) => void;
}) {
    return (
        <div className="flex items-center gap-2">
            <ColorPicker
                value={value || pickerFallback}
                onChange={(v) => onChange(v)}
                className="w-8 h-7 rounded cursor-pointer shrink-0"
                style={{ border: '1px solid var(--app-border)', padding: '1px' }}
            />
            <div className="flex-1">
                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                    {label}
                </label>
                <input
                    type="text"
                    value={value ?? fallback}
                    onChange={(e) => onChange(e.target.value || undefined)}
                    placeholder={fallback}
                    className={jCls}
                    style={jSty}
                />
            </div>
        </div>
    );
}

/** Starting point of a row popup (#858): every field of the row as a label/value table. */
function rowFieldsHtml(keys: string[], cols: JsonColumnDef[]): string {
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const lines = keys.map((k) => {
        const label = cols.find((c) => c.key === k)?.label || k;
        return `  <tr><th style="text-align:left;padding:2px 12px 2px 0">${esc(label)}</th><td>{{rowtext_${rowTokenName(k)}}}</td></tr>`;
    });
    return ['<table>', ...lines, '</table>'].join('\n');
}

function parseHeadersFromRaw(raw: unknown): string[] | null {
    let data: unknown;
    if (typeof raw === 'string') {
        try {
            data = JSON.parse(raw as string);
        } catch {
            return null;
        }
    } else {
        data = raw;
    }
    if (!data) return null;
    if (
        Array.isArray(data) &&
        data.length > 0 &&
        typeof data[0] === 'object' &&
        data[0] !== null &&
        !Array.isArray(data[0])
    ) {
        return Object.keys(data[0] as object);
    }
    if (Array.isArray(data) && data.length > 1 && Array.isArray(data[0])) {
        return (data[0] as unknown[]).map(String);
    }
    if (!Array.isArray(data) && typeof data === 'object' && 'headers' in (data as object)) {
        return (data as { headers: unknown[] }).headers.map(String);
    }
    return null;
}

export function JsonTableConfig({ config, datapoint, options: o, onChange, mainDpField }: Props) {
    const set = (patch: Record<string, unknown>) => onChange(patch);

    const colDefs: JsonColumnDef[] = (o.columns as JsonColumnDef[] | undefined) ?? [];
    const setColDefs = (cols: JsonColumnDef[]) => set({ columns: cols });

    const [newKey, setNewKey] = useState('');
    // Column whose value mapping is open in the popup (#852).
    const [mapEditKey, setMapEditKey] = useState<string | null>(null);
    const mapEditIdx = mapEditKey === null ? -1 : colDefs.findIndex((c) => c.key === mapEditKey);
    const [loading, setLoading] = useState(false);
    const t = useT();
    const globalNumFmt = useGlobalSettingsStore((s) => s.numberFormat);

    // First row of the live data — the format section previews against it, so
    // "Millisekunden-Stempel wird zu 10.07.2024" is verifiable before saving.
    const { value: liveValue } = useDatapoint(datapoint);
    const liveTable = useMemo(() => parseJson(liveValue), [liveValue]);
    const sampleRow = liveTable?.rows[0];
    // Field names of the live data, for the row-click token hint (#858).
    const rowKeys = [...new Set([...(liveTable?.headers ?? []), ...colDefs.map((c) => c.key)])];

    // The two format switches work like the Bild/HTML ones, but they have no flag of
    // their own — they stand for a group of values. So the switch reads those values,
    // and a switch turned on before anything is picked is remembered here until then.
    const [formatOpen, setFormatOpen] = useState<
        Record<string, { time?: boolean; convert?: boolean; color?: boolean }>
    >({});
    const timeShown = (c: JsonColumnDef) => formatOpen[c.key]?.time ?? hasTimeDisplay(c.valueTimeFormat);
    const convertShown = (c: JsonColumnDef) =>
        formatOpen[c.key]?.convert ??
        (c.valueTransform !== undefined ||
            c.valueFactor !== undefined ||
            c.valueOffset !== undefined ||
            c.decimals !== undefined ||
            c.numberFormat !== undefined);
    const colorShown = (c: JsonColumnDef) => formatOpen[c.key]?.color ?? !!(c.cellBg || c.cellColor);
    const setFormatFlag = (key: string, flag: 'time' | 'convert' | 'color', on: boolean) =>
        setFormatOpen((prev) => ({ ...prev, [key]: { ...prev[key], [flag]: on } }));

    /** What the first row's cell will look like - also says when a value is no time at all. */
    const previewFormat = (col: JsonColumnDef, sample: unknown): string => {
        if (sample === null || sample === undefined || sample === '') return t('cfg.jsonTable.noSample');
        const value = applyValueTransform(sample, col.valueFactor, col.valueOffset);
        return (
            formatTimeDisplay(value, col.valueTimeFormat ?? 'datetime', t, col.valueTimePattern) ??
            t('cfg.valueTransform.notATime')
        );
    };

    function boolOpt(key: string, def: boolean): boolean {
        return (o[key] as boolean) ?? def;
    }

    function toggleOpt(key: string, def: boolean) {
        set({ [key]: !boolOpt(key, def) });
    }

    async function loadFromDatapoint() {
        if (!datapoint) return;
        setLoading(true);
        try {
            const state = await getStateDirect(datapoint);
            const headers = parseHeadersFromRaw(state?.val);
            if (headers && headers.length > 0) {
                // Merge with existing colDefs: keep existing defs, add new keys
                const existingKeys = new Set(colDefs.map((c) => c.key));
                const newDefs: JsonColumnDef[] = [...colDefs];
                headers.forEach((h, i) => {
                    if (!existingKeys.has(h)) {
                        newDefs.push({ key: h, order: colDefs.length + i });
                    }
                });
                // Re-assign order to match header sequence
                const orderedDefs = headers.map((h, i) => {
                    const existing = newDefs.find((c) => c.key === h);
                    return existing ? { ...existing, order: i } : { key: h, order: i };
                });
                setColDefs(orderedDefs);
            }
        } finally {
            setLoading(false);
        }
    }

    function addColumn() {
        const k = newKey.trim();
        if (!k || colDefs.some((c) => c.key === k)) return;
        setColDefs([...colDefs, { key: k, order: colDefs.length }]);
        setNewKey('');
    }

    function updateCol(idx: number, patch: Partial<JsonColumnDef>) {
        const updated = colDefs.map((c, i) => (i === idx ? { ...c, ...patch } : c));
        setColDefs(updated);
    }

    /** Datum/Zeit switch: on picks a default so the column changes right away, off clears it. */
    function toggleTimeFormat(idx: number, col: JsonColumnDef) {
        const on = !timeShown(col);
        setFormatFlag(col.key, 'time', on);
        updateCol(
            idx,
            on
                ? { valueTimeFormat: col.valueTimeFormat ?? 'datetime' }
                : { valueTimeFormat: undefined, valueTimePattern: undefined },
        );
    }

    /** Zahlenformat switch: off takes factor, offset, decimals and separator with it. */
    function toggleConvert(idx: number, col: JsonColumnDef) {
        const on = !convertShown(col);
        setFormatFlag(col.key, 'convert', on);
        if (!on) {
            updateCol(idx, {
                valueTransform: undefined,
                valueFactor: undefined,
                valueOffset: undefined,
                decimals: undefined,
                numberFormat: undefined,
            });
        }
    }

    /** Farben switch: off clears both colours. */
    function toggleColor(idx: number, col: JsonColumnDef) {
        const on = !colorShown(col);
        setFormatFlag(col.key, 'color', on);
        if (!on) updateCol(idx, { cellBg: undefined, cellColor: undefined });
    }

    function removeCol(idx: number) {
        setColDefs(colDefs.filter((_, i) => i !== idx));
    }

    function moveCol(idx: number, dir: -1 | 1) {
        const next = idx + dir;
        if (next < 0 || next >= colDefs.length) return;
        const arr = [...colDefs];
        [arr[idx], arr[next]] = [arr[next], arr[idx]];
        // Update order values to match position
        setColDefs(arr.map((c, i) => ({ ...c, order: i })));
    }

    const firstColHeader = boolOpt('firstColHeader', false);

    // Columns a sort rule can read: the configured ones (hidden ones too — a hidden
    // timestamp is a fine sort key) plus whatever else the data holds.
    const sortKeys = [...new Set([...colDefs.map((c) => c.key), ...(liveTable?.headers ?? [])])];
    const visibleFields: VisibleField[] = [{ key: 'showSearch', label: t('cfg.jsonTable.search'), def: false }];

    return (
        <>
            <VisibleFieldsSection fields={visibleFields} values={o} onChange={set} />
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                {mainDpField}
            </ConfigSection>
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <SubGroup title={t('cfg.jsonTable.rowsSorting')}>
                    {/* Sortable columns */}
                    <div className="flex items-center justify-between">
                        <div>
                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.jsonTable.sortable')}
                            </label>
                            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {t('cfg.jsonTable.sortableHint')}
                            </p>
                        </div>
                        <Toggle value={boolOpt('sortable', false)} onToggle={() => toggleOpt('sortable', false)} />
                    </div>

                    {/* Sort rules (#706) — the static list's rule chain, per column. */}
                    <JsonTableSortSection
                        rules={(o.sortRules as JsonSortRule[] | undefined) ?? []}
                        onChange={(next) => set({ sortRules: next })}
                        keys={sortKeys}
                        colDefs={colDefs}
                        rows={liveTable?.rows ?? []}
                    />

                    {/* Max rows */}
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.jsonTable.maxRows')}
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={9999}
                            value={(o.maxRows as number) ?? 0}
                            onChange={(e) => set({ maxRows: Math.max(0, Number(e.target.value) || 0) || undefined })}
                            className={jCls}
                            style={jSty}
                        />
                    </div>
                </SubGroup>
                <SubGroup title={t('historytable.cfg.columns')}>
                    {/* ── Columns editor ── */}
                    <div className="mt-1">
                        <div className="flex items-center justify-between mb-1.5">
                            <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                                {t('historytable.cfg.columns')} ({colDefs.length === 0 ? 'auto' : colDefs.length})
                            </label>
                            <button
                                onClick={loadFromDatapoint}
                                disabled={!datapoint || loading}
                                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] transition-opacity disabled:opacity-40"
                                style={{ background: 'var(--app-border)', color: 'var(--text-primary)' }}
                                title={t('cfg.jsonTable.loadColumnsTitle')}
                            >
                                <RefreshCw size={9} className={loading ? 'animate-spin' : ''} />
                                {t('cfg.jsonTable.load')}
                            </button>
                        </div>

                        {colDefs.length === 0 && (
                            <p className="text-[10px] mb-2" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                                {t('cfg.jsonTable.noColumns')}
                            </p>
                        )}

                        <div className="flex flex-col gap-1.5">
                            {colDefs.map((col, idx) => (
                                <div
                                    key={col.key}
                                    className="rounded-lg p-2 flex flex-col gap-1.5"
                                    style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                >
                                    {/* Row 1: key + move + delete */}
                                    <div className="flex items-center gap-1">
                                        <span
                                            className="text-[10px] font-mono flex-1 truncate"
                                            style={{ color: 'var(--text-secondary)' }}
                                            title={col.key}
                                        >
                                            {col.key}
                                        </span>
                                        <button
                                            onClick={() => moveCol(idx, -1)}
                                            disabled={idx === 0}
                                            className="p-0.5 rounded hover:opacity-70 disabled:opacity-25"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            <ChevronUp size={12} />
                                        </button>
                                        <button
                                            onClick={() => moveCol(idx, 1)}
                                            disabled={idx === colDefs.length - 1}
                                            className="p-0.5 rounded hover:opacity-70 disabled:opacity-25"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            <ChevronDown size={12} />
                                        </button>
                                        <button
                                            onClick={() => removeCol(idx)}
                                            className="p-0.5 rounded hover:opacity-70"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            <Trash2 size={12} />
                                        </button>
                                    </div>
                                    {/* Row 2: label input */}
                                    <input
                                        type="text"
                                        value={col.label ?? ''}
                                        onChange={(e) => updateCol(idx, { label: e.target.value || undefined })}
                                        placeholder={t('cfg.jsonTable.displayNamePh', { key: col.key })}
                                        className={jCls}
                                        style={jSty}
                                    />
                                    {/* Row 3: toggles */}
                                    <div className="flex items-center gap-3 flex-wrap">
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <Toggle
                                                value={col.image ?? false}
                                                onToggle={() =>
                                                    updateCol(idx, {
                                                        image: !(col.image ?? false),
                                                        html: (col.image ?? false) ? col.html : false,
                                                        iconify: (col.image ?? false) ? col.iconify : false,
                                                        mapValues: (col.image ?? false) ? col.mapValues : false,
                                                    })
                                                }
                                            />
                                            <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('widget.image')}
                                            </span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <Toggle
                                                value={col.html ?? false}
                                                onToggle={() =>
                                                    updateCol(idx, {
                                                        html: !(col.html ?? false),
                                                        image: (col.html ?? false) ? col.image : false,
                                                        iconify: (col.html ?? false) ? col.iconify : false,
                                                        mapValues: (col.html ?? false) ? col.mapValues : false,
                                                    })
                                                }
                                            />
                                            <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                                HTML
                                            </span>
                                        </label>
                                        {/* A mapped column draws its icons from the entries, so the
                                    inline-token switch has nothing left to do there. */}
                                        {!col.mapValues && (
                                            <label
                                                className="flex items-center gap-1.5 cursor-pointer"
                                                title={t('cfg.jsonTable.iconsTitle')}
                                            >
                                                <Toggle
                                                    value={col.iconify ?? false}
                                                    onToggle={() =>
                                                        updateCol(idx, {
                                                            iconify: !(col.iconify ?? false),
                                                            image: (col.iconify ?? false) ? col.image : false,
                                                            html: (col.iconify ?? false) ? col.html : false,
                                                        })
                                                    }
                                                />
                                                <span
                                                    className="text-[10px]"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                >
                                                    {t('layouts.subtab.icons')}
                                                </span>
                                            </label>
                                        )}
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <Toggle
                                                value={col.hidden ?? false}
                                                onToggle={() => updateCol(idx, { hidden: !(col.hidden ?? false) })}
                                            />
                                            <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('historytable.cfg.colHidden')}
                                            </span>
                                        </label>
                                        <label
                                            className="flex items-center gap-1.5 cursor-pointer"
                                            title={t('cfg.jsonTable.colorsTitle')}
                                        >
                                            <Toggle value={colorShown(col)} onToggle={() => toggleColor(idx, col)} />
                                            <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('historytable.cfg.colColors')}
                                            </span>
                                        </label>
                                        {/* A path or markup is nothing a value format could sensibly touch,
                                    so these two only show up for plain text columns. */}
                                        {!col.image && !col.html && (
                                            <>
                                                <label
                                                    className="flex items-center gap-1.5 cursor-pointer"
                                                    title={t('cfg.jsonTable.mapValuesTitle')}
                                                >
                                                    <Toggle
                                                        value={col.mapValues ?? false}
                                                        onToggle={() =>
                                                            updateCol(idx, {
                                                                mapValues: !(col.mapValues ?? false) || undefined,
                                                            })
                                                        }
                                                    />
                                                    <span
                                                        className="text-[10px]"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {t('cfg.jsonTable.mapValues')}
                                                    </span>
                                                </label>
                                                <label
                                                    className="flex items-center gap-1.5 cursor-pointer"
                                                    title={t('cfg.jsonTable.timeTitle')}
                                                >
                                                    <Toggle
                                                        value={timeShown(col)}
                                                        onToggle={() => toggleTimeFormat(idx, col)}
                                                    />
                                                    <span
                                                        className="text-[10px]"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {t('historytable.cfg.colTime')}
                                                    </span>
                                                </label>
                                                <label
                                                    className="flex items-center gap-1.5 cursor-pointer"
                                                    title={t('cfg.jsonTable.convertTitle')}
                                                >
                                                    <Toggle
                                                        value={convertShown(col)}
                                                        onToggle={() => toggleConvert(idx, col)}
                                                    />
                                                    <span
                                                        className="text-[10px]"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {t('echart.formatTab')}
                                                    </span>
                                                </label>
                                            </>
                                        )}
                                    </div>
                                    {/* Row 3.4: value mapping (#852) — the list itself lives in a popup */}
                                    {col.mapValues && !col.image && !col.html && (
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setMapEditKey(col.key)}
                                                className="text-[11px] px-2 py-1 rounded-lg hover:opacity-80"
                                                style={{ ...jSty, color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.jsonTable.editMappings', { n: col.valueMap?.length ?? 0 })}
                                            </button>
                                            <span className="text-[10px]" style={hintSty}>
                                                {t('cfg.jsonTable.unmappedHint')}
                                            </span>
                                        </div>
                                    )}
                                    {/* Row 3.5: width / alignment / wrap */}
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <div className="flex items-center gap-1">
                                            <label className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('historytable.cfg.colWidth')}
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                max={2000}
                                                value={col.width ?? ''}
                                                onChange={(e) =>
                                                    updateCol(idx, { width: Number(e.target.value) || undefined })
                                                }
                                                placeholder="auto"
                                                className="text-xs rounded-lg px-2 py-1 focus:outline-none w-16"
                                                style={jSty}
                                            />
                                            <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                                px
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-0.5">
                                            {(
                                                [
                                                    ['left', AlignLeft],
                                                    ['center', AlignCenter],
                                                    ['right', AlignRight],
                                                ] as const
                                            ).map(([val, Ico]) => {
                                                const active = (col.align ?? 'left') === val;
                                                return (
                                                    <button
                                                        key={val}
                                                        type="button"
                                                        onClick={() =>
                                                            updateCol(idx, { align: val === 'left' ? undefined : val })
                                                        }
                                                        className="p-1 rounded transition-colors"
                                                        style={{
                                                            background: active ? 'var(--accent)' : 'var(--app-border)',
                                                            color: active ? '#fff' : 'var(--text-secondary)',
                                                        }}
                                                        title={t('cfg.jsonTable.alignTitle', { align: val })}
                                                    >
                                                        <Ico size={12} />
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <Toggle
                                                value={col.wrap ?? false}
                                                onToggle={() => updateCol(idx, { wrap: !(col.wrap ?? false) })}
                                            />
                                            <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('historytable.cfg.colWrap')}
                                            </span>
                                        </label>
                                    </div>
                                    {/* Row 3.6: prefix / suffix (text decoration, not for image columns) */}
                                    {!col.image && (
                                        <div className="flex items-center gap-2">
                                            <div className="flex-1">
                                                <label
                                                    className="text-[10px] block mb-1"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                >
                                                    {t('historytable.cfg.colPrefix')}
                                                </label>
                                                <input
                                                    type="text"
                                                    value={col.prefix ?? ''}
                                                    onChange={(e) =>
                                                        updateCol(idx, { prefix: e.target.value || undefined })
                                                    }
                                                    placeholder={t('cfg.jsonTable.prefixPh')}
                                                    className={jCls}
                                                    style={jSty}
                                                />
                                            </div>
                                            <div className="flex-1">
                                                <label
                                                    className="text-[10px] block mb-1"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                >
                                                    {t('historytable.cfg.colSuffix')}
                                                </label>
                                                <input
                                                    type="text"
                                                    value={col.suffix ?? ''}
                                                    onChange={(e) =>
                                                        updateCol(idx, { suffix: e.target.value || undefined })
                                                    }
                                                    placeholder={t('cfg.jsonTable.suffixPh')}
                                                    className={jCls}
                                                    style={jSty}
                                                />
                                            </div>
                                        </div>
                                    )}
                                    {/* Row 3.65: column colours (#715) — the switch above decides whether this shows. */}
                                    {colorShown(col) && (
                                        <div className="flex items-center gap-3 flex-wrap">
                                            {(
                                                [
                                                    ['cellBg', t('historytable.cfg.colBg'), '#6366f1'],
                                                    ['cellColor', t('historytable.cfg.colText'), '#ffffff'],
                                                ] as const
                                            ).map(([field, label, fallback]) => (
                                                <div key={field} className="flex items-center gap-1.5">
                                                    <ColorPicker
                                                        value={col[field] || fallback}
                                                        unset={!col[field]}
                                                        onChange={(v) => updateCol(idx, { [field]: v || undefined })}
                                                        className="w-8 h-7 rounded cursor-pointer shrink-0"
                                                        style={{
                                                            border: '1px solid var(--app-border)',
                                                            padding: '1px',
                                                        }}
                                                    />
                                                    <span
                                                        className="text-[10px]"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {label}
                                                    </span>
                                                    {col[field] && (
                                                        <button
                                                            type="button"
                                                            onClick={() => updateCol(idx, { [field]: undefined })}
                                                            className="p-0.5 rounded hover:opacity-70"
                                                            style={{ color: 'var(--text-secondary)' }}
                                                            title={t('historytable.cfg.removeColor')}
                                                        >
                                                            <X size={11} />
                                                        </button>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    {/* Row 3.7: Datum/Zeit — the switch above decides whether this shows. */}
                                    {!col.image && !col.html && timeShown(col) && (
                                        <div
                                            className="rounded-lg p-1.5 flex flex-col gap-1.5"
                                            style={{ border: '1px solid var(--app-border)' }}
                                        >
                                            <select
                                                value={col.valueTimeFormat ?? 'datetime'}
                                                onChange={(e) =>
                                                    updateCol(idx, {
                                                        valueTimeFormat: e.target.value,
                                                        valueTimePattern:
                                                            e.target.value === 'custom'
                                                                ? (col.valueTimePattern ?? 'dd.MM.yyyy HH:mm')
                                                                : undefined,
                                                    })
                                                }
                                                className={fmtCls}
                                                style={jSty}
                                            >
                                                {TIME_DISPLAY_PRESETS.filter((pr) => pr.id !== 'none').map((pr) => (
                                                    <option key={pr.id} value={pr.id}>
                                                        {t(pr.labelKey)}
                                                    </option>
                                                ))}
                                                <option value="custom">{t('historytable.cfg.colCustomPattern')}</option>
                                            </select>
                                            {col.valueTimeFormat === 'custom' && (
                                                <div>
                                                    <input
                                                        type="text"
                                                        value={col.valueTimePattern ?? ''}
                                                        onChange={(e) =>
                                                            updateCol(idx, {
                                                                valueTimePattern: e.target.value || undefined,
                                                            })
                                                        }
                                                        placeholder="dd.MM.yyyy HH:mm"
                                                        className={fmtMonoCls}
                                                        style={jSty}
                                                    />
                                                    <p className="text-[9px] mt-1" style={hintSty}>
                                                        {t('cfg.valueTransform.timeTokens')}
                                                    </p>
                                                </div>
                                            )}
                                            <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('cfg.valueTransform.preview')}{' '}
                                                <span style={{ color: 'var(--text-primary)' }}>
                                                    {previewFormat(col, sampleRow?.[col.key])}
                                                </span>
                                            </p>
                                            <p className="text-[9px]" style={hintSty}>
                                                {t('cfg.valueTransform.timeAutoHint')}
                                            </p>
                                        </div>
                                    )}
                                    {/* Row 3.8: Zahlenformat — conversion, decimal places and thousands separator in one row;
                                the custom factor/offset follow below. */}
                                    {!col.image && !col.html && convertShown(col) && (
                                        <div
                                            className="rounded-lg p-1.5 flex flex-col gap-1.5"
                                            style={{ border: '1px solid var(--app-border)' }}
                                        >
                                            <div className="flex items-end gap-2">
                                                <div className="flex-1 min-w-0">
                                                    <label className="text-[9px] block mb-0.5 truncate" style={hintSty}>
                                                        {t('cfg.valueTransform.conversion')}
                                                    </label>
                                                    <select
                                                        value={selectedTransformPreset(
                                                            col.valueTransform,
                                                            col.valueFactor,
                                                            col.valueOffset,
                                                        )}
                                                        onChange={(e) => {
                                                            const { unit: _unit, ...patch } = chooseTransformPreset(
                                                                e.target.value,
                                                                {
                                                                    factor: col.valueFactor,
                                                                    offset: col.valueOffset,
                                                                },
                                                            );
                                                            updateCol(idx, patch);
                                                        }}
                                                        className={fmtCls}
                                                        style={jSty}
                                                    >
                                                        {VALUE_TRANSFORM_PRESETS.map((pr) => (
                                                            <option key={pr.id} value={pr.id}>
                                                                {t(pr.labelKey)}
                                                            </option>
                                                        ))}
                                                        <option value="custom">{t('cfg.valueTransform.custom')}</option>
                                                    </select>
                                                </div>
                                                <div className="w-32 shrink-0">
                                                    <label className="text-[9px] block mb-0.5" style={hintSty}>
                                                        {t('hdr.decimals')}
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        max={10}
                                                        value={col.decimals ?? ''}
                                                        onChange={(e) =>
                                                            updateCol(idx, {
                                                                decimals:
                                                                    e.target.value === ''
                                                                        ? undefined
                                                                        : Math.max(
                                                                              0,
                                                                              Math.min(10, Number(e.target.value)),
                                                                          ),
                                                            })
                                                        }
                                                        placeholder={t('cond.setUnchanged')}
                                                        className={fmtCls}
                                                        style={jSty}
                                                    />
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <label className="text-[9px] block mb-0.5 truncate" style={hintSty}>
                                                        {t('cfg.valueTransform.thousandsSep')}
                                                    </label>
                                                    <select
                                                        value={col.numberFormat ?? 'global'}
                                                        onChange={(e) =>
                                                            updateCol(idx, {
                                                                numberFormat:
                                                                    e.target.value === 'global'
                                                                        ? undefined
                                                                        : (e.target.value as NumberFormat),
                                                            })
                                                        }
                                                        className={fmtCls}
                                                        style={jSty}
                                                    >
                                                        <option value="global">
                                                            {t('config.numberFormat.global')} (
                                                            {globalNumFmt && globalNumFmt !== 'plain'
                                                                ? NUMBER_FORMAT_SAMPLES[globalNumFmt]
                                                                : t('cfg.valueTransform.noSeparator')}
                                                            )
                                                        </option>
                                                        {NUMBER_FORMATS.map((f) => (
                                                            <option key={f} value={f}>
                                                                {f === 'plain'
                                                                    ? t('cfg.valueTransform.noSeparator')
                                                                    : NUMBER_FORMAT_SAMPLES[f]}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                            </div>
                                            {selectedTransformPreset(
                                                col.valueTransform,
                                                col.valueFactor,
                                                col.valueOffset,
                                            ) === 'custom' && (
                                                <div className="flex items-center gap-2">
                                                    <div className="flex-1">
                                                        <label className="text-[9px] block mb-0.5" style={hintSty}>
                                                            {t('cfg.valueTransform.factorShort')}
                                                        </label>
                                                        <input
                                                            type="number"
                                                            step="any"
                                                            value={col.valueFactor ?? 1}
                                                            onChange={(e) =>
                                                                updateCol(idx, {
                                                                    valueTransform: 'custom',
                                                                    valueFactor:
                                                                        e.target.value === ''
                                                                            ? undefined
                                                                            : Number(e.target.value),
                                                                })
                                                            }
                                                            className={fmtCls}
                                                            style={jSty}
                                                        />
                                                    </div>
                                                    <div className="flex-1">
                                                        <label className="text-[9px] block mb-0.5" style={hintSty}>
                                                            Offset
                                                        </label>
                                                        <input
                                                            type="number"
                                                            step="any"
                                                            value={col.valueOffset ?? 0}
                                                            onChange={(e) =>
                                                                updateCol(idx, {
                                                                    valueTransform: 'custom',
                                                                    valueOffset:
                                                                        e.target.value === ''
                                                                            ? undefined
                                                                            : Number(e.target.value),
                                                                })
                                                            }
                                                            className={fmtCls}
                                                            style={jSty}
                                                        />
                                                    </div>
                                                </div>
                                            )}
                                            <p className="text-[9px]" style={hintSty}>
                                                {t('cfg.valueTransform.displayOnlyHint')}
                                            </p>
                                        </div>
                                    )}
                                    {/* Row 4: image size (only if image enabled) */}
                                    {col.image && (
                                        <>
                                            <div className="flex items-center gap-2">
                                                <label
                                                    className="text-[10px]"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                >
                                                    {t('cfg.jsonTable.imageSize')}
                                                </label>
                                                <input
                                                    type="number"
                                                    min={8}
                                                    max={512}
                                                    value={col.imageSize ?? 32}
                                                    onChange={(e) =>
                                                        updateCol(idx, {
                                                            imageSize: Number(e.target.value) || undefined,
                                                        })
                                                    }
                                                    className={`${jCls} flex-1`}
                                                    style={jSty}
                                                />
                                            </div>
                                            <div>
                                                <label
                                                    className="text-[10px] block mb-1"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                >
                                                    {t('cfg.jsonTable.pathPrefix')}
                                                </label>
                                                <input
                                                    type="text"
                                                    value={col.imagePathPrefix ?? ''}
                                                    onChange={(e) =>
                                                        updateCol(idx, { imagePathPrefix: e.target.value || undefined })
                                                    }
                                                    placeholder={t('cfg.jsonTable.pathPrefixPh')}
                                                    className={jCls}
                                                    style={jSty}
                                                />
                                                <p
                                                    className="text-[9px] mt-0.5"
                                                    style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                                >
                                                    {t('cfg.jsonTable.pathPrefixHint')}
                                                </p>
                                                <ImagePathHint className="mt-1.5" />
                                            </div>
                                        </>
                                    )}
                                    {col.html && (
                                        <div className="flex items-center gap-2">
                                            <label
                                                className="text-[10px] shrink-0"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.jsonTable.htmlWidth')}
                                            </label>
                                            <select
                                                value={col.htmlWidth ?? (col.htmlFill ? 'fill' : 'auto')}
                                                onChange={(e) =>
                                                    updateCol(idx, {
                                                        htmlWidth: e.target.value as JsonColumnDef['htmlWidth'],
                                                        htmlFill: undefined,
                                                    })
                                                }
                                                className={`${jCls} flex-1`}
                                                style={jSty}
                                                title={t('cfg.jsonTable.htmlWidthTitle')}
                                            >
                                                <option value="auto">{t('cfg.jsonTable.htmlWidthAuto')}</option>
                                                <option value="fill">{t('cfg.jsonTable.htmlWidthFill')}</option>
                                                <option value="scale">{t('cfg.jsonTable.htmlWidthScale')}</option>
                                            </select>
                                        </div>
                                    )}
                                    {col.html && (
                                        <p
                                            className="text-[9px]"
                                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                        >
                                            {t('cfg.jsonTable.htmlImgHint1')} <code>{'<img>'}</code>{' '}
                                            {t('cfg.jsonTable.htmlImgHint2')} <code>aura-file:</code>
                                            {t('cfg.jsonTable.htmlImgHint3')}{' '}
                                            <code>
                                                {
                                                    '<img src="aura-file:/opt/iobroker/iobroker-data/files/vis.0/Aura/icon.png">'
                                                }
                                            </code>
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>

                        {/* Add column manually */}
                        <div className="flex gap-1 mt-1.5">
                            <input
                                type="text"
                                value={newKey}
                                onChange={(e) => setNewKey(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && addColumn()}
                                placeholder={t('cfg.jsonTable.newKeyPh')}
                                className={`${jCls} flex-1`}
                                style={jSty}
                            />
                            <button
                                onClick={addColumn}
                                disabled={!newKey.trim()}
                                className="px-2 rounded-lg shrink-0 disabled:opacity-40"
                                style={{ background: 'var(--accent)', color: '#fff' }}
                            >
                                <Plus size={13} />
                            </button>
                        </div>
                    </div>
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                <>
                    <SubGroup title={t('cfg.jsonTable.headerFooter')}>
                        <div data-testid="jsontable-header">
                            <ToggleRow
                                label={t('hdr.title')}
                                on={boolOpt('showHeader', true)}
                                onChange={(v) => set({ showHeader: v })}
                            >
                                {boolOpt('showHeader', true) && (
                                    <>
                                        <ColorField
                                            label={t('cfg.jsonTable.headerBg')}
                                            value={o.headerBg as string | undefined}
                                            fallback="var(--accent)"
                                            pickerFallback="#6366f1"
                                            onChange={(v) => set({ headerBg: v })}
                                        />
                                        <ColorField
                                            label={t('cfg.jsonTable.headerColor')}
                                            value={o.headerColor as string | undefined}
                                            fallback="#ffffff"
                                            pickerFallback="#ffffff"
                                            onChange={(v) => set({ headerColor: v })}
                                        />
                                    </>
                                )}
                            </ToggleRow>
                        </div>
                        <div data-testid="jsontable-footer">
                            <ToggleRow
                                label={t('cfg.jsonTable.footerRow')}
                                hint={t('cfg.jsonTable.footerRowHint')}
                                on={boolOpt('footerRow', false)}
                                onChange={(v) => set({ footerRow: v })}
                            >
                                {boolOpt('footerRow', false) && (
                                    <>
                                        <ColorField
                                            label={t('cfg.jsonTable.footerBg')}
                                            value={o.footerBg as string | undefined}
                                            fallback="var(--app-bg)"
                                            pickerFallback="#1e1e2e"
                                            onChange={(v) => set({ footerBg: v })}
                                        />
                                        <ColorField
                                            label={t('cfg.jsonTable.footerColor')}
                                            value={o.footerColor as string | undefined}
                                            fallback="var(--text-primary)"
                                            pickerFallback="#ffffff"
                                            onChange={(v) => set({ footerColor: v })}
                                        />
                                        <ToggleRow
                                            label={t('cond.styleBold')}
                                            on={boolOpt('footerBold', true)}
                                            onChange={(v) => set({ footerBold: v })}
                                        />
                                        <ToggleRow
                                            label={t('cond.styleItalic')}
                                            on={boolOpt('footerItalic', false)}
                                            onChange={(v) => set({ footerItalic: v })}
                                        />
                                        <ToggleRow
                                            label={t('cfg.jsonTable.footerSticky')}
                                            hint={t('cfg.jsonTable.footerStickyHint')}
                                            on={boolOpt('footerSticky', true)}
                                            disabledReason={
                                                o.transparent ? t('cfg.jsonTable.notTransparent') : undefined
                                            }
                                            onChange={(v) => set({ footerSticky: v })}
                                        />
                                    </>
                                )}
                            </ToggleRow>
                        </div>
                    </SubGroup>
                    {/* First column as label */}
                    <div className="flex items-center justify-between">
                        <div>
                            <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.jsonTable.firstColHeader')}
                            </label>
                            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {t('cfg.jsonTable.firstColHeaderHint')}
                            </p>
                        </div>
                        <Toggle value={firstColHeader} onToggle={() => toggleOpt('firstColHeader', false)} />
                    </div>
                    {firstColHeader && (
                        <>
                            <ColorField
                                label={t('cfg.jsonTable.firstColBg')}
                                value={o.firstColBg as string | undefined}
                                fallback="var(--app-bg)"
                                pickerFallback="#1e1e2e"
                                onChange={(v) => set({ firstColBg: v })}
                            />
                            <ColorField
                                label={t('cfg.jsonTable.firstColColor')}
                                value={o.firstColColor as string | undefined}
                                fallback="var(--text-secondary)"
                                pickerFallback="#8b8b9e"
                                onChange={(v) => set({ firstColColor: v })}
                            />
                        </>
                    )}

                    {/* Striped rows */}
                    <div className="flex items-center justify-between">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.jsonTable.striped')}
                        </label>
                        <Toggle value={boolOpt('striped', true)} onToggle={() => toggleOpt('striped', true)} />
                    </div>

                    {/* Font size */}
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('historytable.cfg.fontSize')}
                        </label>
                        <input
                            type="number"
                            min={8}
                            max={96}
                            value={(o.fontSize as number) ?? 12}
                            onChange={(e) => set({ fontSize: Number(e.target.value) })}
                            className={jCls}
                            style={jSty}
                        />
                    </div>
                </>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.behavior')} sectionKey="behavior">
                <RowClickSection
                    config={config}
                    opts={o as RowPopupOptions}
                    onChange={(patch) => set(patch as Record<string, unknown>)}
                    allowAuto={false}
                    defaultAction={{ kind: 'popup-html', html: rowFieldsHtml(rowKeys, colDefs) }}
                    hint={
                        <div className="text-[10px] mt-2 space-y-1" style={hintSty}>
                            <p>
                                {t('cfg.jsonTable.rowHint')} <span className="font-mono">{'{{row_<feld>}}'}</span>{' '}
                                {t('cfg.jsonTable.rowHintRaw')}{' '}
                                <span className="font-mono">{'{{rowtext_<feld>}}'}</span>{' '}
                                {t('cfg.jsonTable.rowHintText')}
                            </p>
                            {rowKeys.length > 0 && (
                                <p className="font-mono break-all">
                                    {rowKeys.map((k) => `{{row_${rowTokenName(k)}}}`).join('  ')}
                                </p>
                            )}
                        </div>
                    }
                />
            </ConfigSection>

            {mapEditIdx >= 0 && (
                <ConfigModal
                    title={t('cfg.jsonTable.mapTitle', { name: colDefs[mapEditIdx].label || colDefs[mapEditIdx].key })}
                    maxWidth={560}
                    maxHeight={440}
                    padded
                    storageKey="aura-jsontable-valuemap-modal"
                    onClose={() => setMapEditKey(null)}
                >
                    <p className="text-[11px] mb-2" style={hintSty}>
                        {t('cfg.jsonTable.mapHelp')}
                    </p>
                    <div className="mb-3">
                        <CommonStatesImport
                            defaultDp={datapoint}
                            onImport={(states) => {
                                const before = colDefs[mapEditIdx].valueMap ?? [];
                                const next = mergeStatesIntoEntries(before, states, (value, label) => ({
                                    value,
                                    label,
                                }));
                                updateCol(mapEditIdx, { valueMap: next.length ? next : undefined });
                                return next.length - before.length;
                            }}
                        />
                    </div>
                    <EnumEntriesEditor
                        entries={colDefs[mapEditIdx].valueMap ?? []}
                        onChange={(next) => updateCol(mapEditIdx, { valueMap: next.length ? next : undefined })}
                        emptyHint={t('cfg.jsonTable.mapEmpty')}
                        labelPlaceholder={t('alarm.cfg.stateMap.label')}
                    />
                </ConfigModal>
            )}
        </>
    );
}
