/**
 * EnergiebilanzConfig — config panel for the "Energiebilanz" widget.
 *
 * Two nested repeaters: an outer list of bars, each with its own inner list of
 * datapoint entries. Reuses the DatapointPicker / IconPickerModal / ColorPicker
 * building blocks and the history-adapter detection of the advanced chart config.
 */
import { useState, useEffect, useRef } from 'react';
import { Database, X, Plus, ChevronUp, ChevronDown, Settings2 } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { REST_COLOR, OVER_COLOR } from '../widgets/EnergiebilanzWidget';
import type { EnergyBalanceOptions, EnergyBar, LegendFormat } from '../widgets/EnergiebilanzWidget';
import type { EnergyAggregate, EnergyEntry } from '../../hooks/useEnergyBalanceValues';
import { ColorPicker } from '../common/ColorPicker';
import { DatapointPicker } from './DatapointPicker';
import { ValueFormatRow } from './ValueFormatRow';
import { ValueTransformButton } from './ValueTransformButton';
import { IconPickerModal } from './IconPickerModal';
import { getObjectDirect } from '../../hooks/useIoBroker';
import { detectHistoryAdapters, chartRangeLabel, type DetectedAdapter } from '../../hooks/useChartHistory';
import type { EChartTimeRange } from '../../hooks/useMultiSeriesData';
import { lucidePascalToIconify } from '../../utils/iconifyLoader';
import { applyDpNameFilter } from '../../utils/dpNameFilter';
import { AuraIcon } from '../common/AuraIcon';
import { useT } from '../../i18n';
import { ConfigSection, SubGroup } from './ConfigSection';
import { ToggleRow, VisibleFieldsSection, type VisibleField } from './VisibleFieldsSection';
import { RangeChipsEditor } from './RangeChipsEditor';
import { ChartNavSettings, PLAIN_NAV_KEYS } from './chart/ChartNavSettings';
import { parseRangeChips, RANGE_UNITS, rangeKey, type RangeUnit } from '../../utils/rangeChips';

// Presets offered for the configured (default) time range.
const DEFAULT_RANGES: EChartTimeRange[] = ['1h', '24h', '7d', '30d', '1y', 'custom'];
// Presets the admin can expose in the frontend range selector.
const FRONTEND_RANGES: EChartTimeRange[] = ['1h', '6h', '24h', '7d', '30d', '1y', 'custom'];
const AGGREGATES: { id: EnergyAggregate; label: string }[] = [
    { id: 'last', label: 'Letzter Wert' },
    { id: 'delta', label: 'Differenz (Ende − Start)' },
    { id: 'consumption', label: 'Verbrauch/Ertrag (Zuwachs — für Zähler)' },
    { id: 'sum', label: 'Summe' },
    { id: 'average', label: 'Durchschnitt' },
    { id: 'max', label: 'Maximum' },
    { id: 'min', label: 'Minimum' },
];
const DEFAULT_COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];
/** Per-element font sizes (#804); the placeholder shows the built-in size used when empty. */
const FONT_SIZE_FIELDS: {
    key: 'barTitleFontSize' | 'totalFontSize' | 'legendFontSize' | 'percentFontSize';
    label: string;
    def: number;
}[] = [
    { key: 'barTitleFontSize', label: 'Gruppentitel', def: 12 },
    { key: 'totalFontSize', label: 'Summe', def: 14 },
    { key: 'legendFontSize', label: 'Legende', def: 12 },
    { key: 'percentFontSize', label: 'Prozent-Labels', def: 11 },
];

const LEGEND_FORMATS: { id: LegendFormat; label: string }[] = [
    { id: 'icon-value', label: 'Icon + Wert' },
    { id: 'icon-label-value', label: 'Icon + Bezeichnung + Wert' },
    { id: 'label-value', label: 'Bezeichnung + Wert' },
    { id: 'label', label: 'Bezeichnung' },
    { id: 'value', label: 'Wert' },
];

function generateId(): string {
    return Math.random().toString(36).slice(2, 9);
}

function toIconifyId(name: string): string {
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

/** Shared control height for the icon/label/unit/color row so they align on one line. */
const ROW2_H = 28;
const inputCls = 'w-full text-[11px] rounded px-2 py-1 focus:outline-none';
const inputStyle = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

interface Props {
    config: WidgetConfig;
    onConfigChange: (config: WidgetConfig) => void;
}

interface AdapterState {
    adapters: DetectedAdapter[];
    checking: boolean;
}

// ── Per-entry row ───────────────────────────────────────────────────────────────

function EntryRow({
    entry,
    adapterState,
    onUpdate,
    onRemove,
    onMove,
    onRefreshAdapters,
    canMoveUp,
    canMoveDown,
}: {
    entry: EnergyEntry;
    adapterState?: AdapterState;
    onUpdate: (patch: Partial<EnergyEntry>) => void;
    onRemove: () => void;
    onMove: (dir: -1 | 1) => void;
    onRefreshAdapters: () => void;
    canMoveUp: boolean;
    canMoveDown: boolean;
}) {
    const [expanded, setExpanded] = useState(false);
    const [iconOpen, setIconOpen] = useState(false);
    const [dpOpen, setDpOpen] = useState(false);
    const adapters = adapterState?.adapters ?? [];

    return (
        <div className="rounded-lg" style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}>
            {/* header */}
            <div className="flex items-center gap-1.5 px-1.5 py-1">
                <div className="flex flex-col">
                    <button
                        onClick={() => onMove(-1)}
                        disabled={!canMoveUp}
                        className="hover:opacity-70 disabled:opacity-25"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <ChevronUp size={12} />
                    </button>
                    <button
                        onClick={() => onMove(1)}
                        disabled={!canMoveDown}
                        className="hover:opacity-70 disabled:opacity-25"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <ChevronDown size={12} />
                    </button>
                </div>
                {entry.icon && (
                    <AuraIcon icon={toIconifyId(entry.icon)} width={15} height={15} style={{ color: entry.color }} />
                )}
                <span className="flex-1 truncate text-[11px]" style={{ color: 'var(--text-primary)' }}>
                    {entry.datapointId || <span style={{ color: 'var(--text-secondary)' }}>Kein Datenpunkt</span>}
                </span>
                <button
                    onClick={() => setExpanded((v) => !v)}
                    className="hover:opacity-70"
                    style={{ color: 'var(--text-secondary)' }}
                    title="Einstellungen"
                >
                    <Settings2 size={13} />
                </button>
                <button
                    onClick={onRemove}
                    className="hover:opacity-70"
                    style={{ color: 'var(--accent-red, #ef4444)' }}
                    title="Entfernen"
                >
                    <X size={13} />
                </button>
            </div>

            {expanded && (
                <div className="px-1.5 pb-1.5 space-y-1.5">
                    {/* Row 1: DP path + icon-only picker */}
                    <div>
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Pfad zu Datenpunkt
                        </label>
                        <div className="flex items-center gap-1.5">
                            <input
                                value={entry.datapointId}
                                placeholder="z.B. javascript.0.energie.pv"
                                onChange={(e) => onUpdate({ datapointId: e.target.value })}
                                className={`${inputCls} font-mono min-w-0`}
                                style={inputStyle}
                            />
                            <button
                                onClick={() => setDpOpen(true)}
                                title="Datenpunkt wählen"
                                className="flex items-center justify-center rounded hover:opacity-80 shrink-0"
                                style={{ background: 'var(--accent)', color: '#fff', width: 28, height: 26 }}
                            >
                                <Database size={13} />
                            </button>
                            {/* Wh → kWh & Co. — converted before a delta/consumption is differenced. */}
                            <ValueTransformButton
                                factor={entry.valueFactor}
                                offset={entry.valueOffset}
                                presetId={entry.valueTransform}
                                dpId={entry.datapointId}
                                fillUnit
                                className="h-[26px]"
                                onPatch={(p) =>
                                    onUpdate({
                                        valueTransform: p.valueTransform,
                                        valueFactor: p.valueFactor,
                                        valueOffset: p.valueOffset,
                                        ...(p.unit ? { unit: p.unit } : {}),
                                    })
                                }
                            />
                        </div>
                    </div>

                    {/* Row 2: Icon, Bezeichnung, Einheit, Farbe — all controls share one height */}
                    <div className="flex items-end gap-1.5">
                        <div>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Icon
                            </label>
                            <button
                                onClick={() => setIconOpen(true)}
                                className="flex items-center justify-center rounded hover:opacity-80"
                                style={{ ...inputStyle, width: 30, height: ROW2_H }}
                                title="Icon wählen"
                            >
                                {entry.icon ? (
                                    <AuraIcon icon={toIconifyId(entry.icon)} width={15} height={15} />
                                ) : (
                                    <span className="text-[9px]" style={{ color: 'var(--text-secondary)' }}>
                                        …
                                    </span>
                                )}
                            </button>
                        </div>
                        <div className="flex-1 min-w-0">
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Bezeichnung
                            </label>
                            <input
                                value={entry.label ?? ''}
                                onChange={(e) => onUpdate({ label: e.target.value || undefined })}
                                title="Bindings erlaubt, z. B. {0_userdata.0.Datum;date(DD.MM.)}"
                                className={`${inputCls} py-0`}
                                style={{ ...inputStyle, height: ROW2_H }}
                            />
                        </div>
                        <div style={{ width: 64 }}>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Einheit
                            </label>
                            <input
                                value={entry.unit ?? ''}
                                placeholder="kWh"
                                onChange={(e) => onUpdate({ unit: e.target.value || undefined })}
                                className={`${inputCls} py-0`}
                                style={{ ...inputStyle, height: ROW2_H }}
                            />
                        </div>
                        <div>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Farbe
                            </label>
                            <ColorPicker
                                value={entry.color ?? DEFAULT_COLORS[0]}
                                onChange={(v) => onUpdate({ color: v })}
                                className="block rounded cursor-pointer"
                                style={{ width: 30, height: ROW2_H, border: '1px solid var(--app-border)' }}
                            />
                        </div>
                    </div>

                    {/* Row 3: Dezimalstellen + 1000er-Trennzeichen */}
                    <ValueFormatRow decimals={entry.decimals} numberFormat={entry.numberFormat} onChange={onUpdate} />

                    {/* Row 4: Aggregation */}
                    <div className="grid grid-cols-2 gap-1.5">
                        <div>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Aggregation
                            </label>
                            <select
                                value={entry.aggregate ?? 'last'}
                                onChange={(e) => onUpdate({ aggregate: e.target.value as EnergyAggregate })}
                                className={inputCls}
                                style={inputStyle}
                            >
                                {AGGREGATES.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                    {entry.aggregate === 'consumption' && (
                        <p className="text-[9px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                            Summiert den Zuwachs des Zählers im Zeitraum. Passt für fortlaufende Zähler ebenso wie für
                            Tageszähler, die um Mitternacht auf 0 zurückspringen — {'„Differenz“'} liefert dort einen
                            negativen Wert.
                        </p>
                    )}

                    {/* History adapter */}
                    <div>
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            History-Adapter
                        </label>
                        {adapters.length > 0 ? (
                            <select
                                value={entry.historyInstance ?? ''}
                                onChange={(e) => onUpdate({ historyInstance: e.target.value || undefined })}
                                className={inputCls}
                                style={inputStyle}
                            >
                                <option value="">Auto ({adapters[0].instance})</option>
                                {adapters.map((a) => (
                                    <option key={a.instance} value={a.instance}>
                                        {a.label}
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <div className="flex items-center gap-1.5">
                                <input
                                    value={entry.historyInstance ?? ''}
                                    placeholder={adapterState?.checking ? 'Suche…' : 'z.B. history.0'}
                                    onChange={(e) => onUpdate({ historyInstance: e.target.value || undefined })}
                                    className={inputCls}
                                    style={inputStyle}
                                />
                                <button
                                    onClick={onRefreshAdapters}
                                    className="text-[9px] px-1.5 py-1 rounded hover:opacity-70 shrink-0"
                                    style={inputStyle}
                                >
                                    Suchen
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {iconOpen && (
                <IconPickerModal
                    current={entry.icon ?? ''}
                    onSelect={(name) => {
                        onUpdate({ icon: name || undefined });
                        setIconOpen(false);
                    }}
                    onClose={() => setIconOpen(false)}
                />
            )}
            {dpOpen && (
                <DatapointPicker
                    currentValue={entry.datapointId}
                    onSelect={(id, unit, name) => {
                        if (id) {
                            const patch: Partial<EnergyEntry> = { datapointId: id };
                            if (!entry.unit && unit) patch.unit = unit;
                            if (!entry.label && name) patch.label = applyDpNameFilter(name);
                            onUpdate(patch);
                        }
                        setDpOpen(false);
                    }}
                    onClose={() => setDpOpen(false)}
                />
            )}
        </div>
    );
}

// ── Per-bar section ──────────────────────────────────────────────────────────────

function BarSection({
    bar,
    index,
    total,
    adapterStates,
    onUpdate,
    onRemove,
    onMove,
    onRefreshAdapters,
}: {
    bar: EnergyBar;
    index: number;
    total: number;
    adapterStates: Record<string, AdapterState>;
    onUpdate: (patch: Partial<EnergyBar>) => void;
    onRemove: () => void;
    onMove: (dir: -1 | 1) => void;
    onRefreshAdapters: (entryId: string, datapointId: string) => void;
}) {
    const entries = bar.entries ?? [];
    const [targetDpOpen, setTargetDpOpen] = useState(false);
    const hasTarget = !!bar.totalDatapoint || typeof bar.totalValue === 'number';

    const setEntries = (next: EnergyEntry[]) => onUpdate({ entries: next });
    const addEntry = () =>
        setEntries([
            ...entries,
            {
                id: generateId(),
                datapointId: '',
                aggregate: 'last',
                // Persist the cycled default so the config swatch matches the bar rendering.
                color: DEFAULT_COLORS[entries.length % DEFAULT_COLORS.length],
            },
        ]);
    const updateEntry = (id: string, patch: Partial<EnergyEntry>) =>
        setEntries(entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
    const removeEntry = (id: string) => setEntries(entries.filter((e) => e.id !== id));
    const moveEntry = (idx: number, dir: -1 | 1) => {
        const swap = idx + dir;
        if (swap < 0 || swap >= entries.length) return;
        const next = [...entries];
        [next[idx], next[swap]] = [next[swap], next[idx]];
        setEntries(next);
    };

    return (
        <div
            className="rounded-lg p-2 space-y-1.5"
            style={{
                background: 'color-mix(in srgb, var(--app-bg) 60%, transparent)',
                border: '1px solid var(--app-border)',
            }}
        >
            <div className="flex items-center gap-1.5">
                <div className="flex flex-col">
                    <button
                        onClick={() => onMove(-1)}
                        disabled={index === 0}
                        className="hover:opacity-70 disabled:opacity-25"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <ChevronUp size={13} />
                    </button>
                    <button
                        onClick={() => onMove(1)}
                        disabled={index === total - 1}
                        className="hover:opacity-70 disabled:opacity-25"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <ChevronDown size={13} />
                    </button>
                </div>
                <input
                    value={bar.title ?? ''}
                    placeholder={`Gruppe ${index + 1}`}
                    onChange={(e) => onUpdate({ title: e.target.value || undefined })}
                    title="Bindings erlaubt, z. B. {0_userdata.0.Datum;date(DD.MM.)}"
                    className="flex-1 text-[11px] font-semibold rounded px-2 py-1 focus:outline-none"
                    style={inputStyle}
                />
                <button
                    onClick={onRemove}
                    className="hover:opacity-70 shrink-0"
                    style={{ color: 'var(--accent-red, #ef4444)' }}
                    title="Gruppe entfernen"
                >
                    <X size={14} />
                </button>
            </div>

            <div className="space-y-1">
                {entries.map((e, idx) => (
                    <EntryRow
                        key={e.id}
                        entry={e}
                        adapterState={adapterStates[e.id]}
                        onUpdate={(patch) => updateEntry(e.id, patch)}
                        onRemove={() => removeEntry(e.id)}
                        onMove={(dir) => moveEntry(idx, dir)}
                        onRefreshAdapters={() => onRefreshAdapters(e.id, e.datapointId)}
                        canMoveUp={idx > 0}
                        canMoveDown={idx < entries.length - 1}
                    />
                ))}
            </div>

            <button
                onClick={addEntry}
                className="w-full flex items-center justify-center gap-1.5 text-[10px] py-1 rounded hover:opacity-80"
                style={inputStyle}
            >
                <Plus size={11} /> Datenpunkt hinzufügen
            </button>

            {/* 100 % reference of this group - without it the group's own sum is 100 %. */}
            <div className="rounded p-1.5 space-y-1" style={{ border: '1px dashed var(--app-border)' }}>
                <label className="text-[9px] block" style={{ color: 'var(--text-secondary)' }}>
                    Vorgabe = 100 % (optional)
                </label>
                <div className="flex items-center gap-1.5">
                    <input
                        value={bar.totalDatapoint ?? ''}
                        placeholder="Datenpunkt, z.B. 0_userdata.0.strom.abschlag"
                        onChange={(e) => onUpdate({ totalDatapoint: e.target.value || undefined })}
                        className={`${inputCls} font-mono min-w-0`}
                        style={inputStyle}
                    />
                    <button
                        onClick={() => setTargetDpOpen(true)}
                        title="Datenpunkt wählen"
                        className="flex items-center justify-center rounded hover:opacity-80 shrink-0"
                        style={{ background: 'var(--accent)', color: '#fff', width: 28, height: 26 }}
                    >
                        <Database size={13} />
                    </button>
                    {/* The reference must read in the unit the entries are shown in. */}
                    <ValueTransformButton
                        factor={bar.totalValueFactor}
                        offset={bar.totalValueOffset}
                        presetId={bar.totalValueTransform}
                        dpId={bar.totalDatapoint}
                        className="h-[26px]"
                        onPatch={(p) =>
                            onUpdate({
                                totalValueTransform: p.valueTransform,
                                totalValueFactor: p.valueFactor,
                                totalValueOffset: p.valueOffset,
                            })
                        }
                    />
                </div>
                <div className="flex items-end gap-1.5">
                    <div style={{ width: 84 }}>
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Fester Wert
                        </label>
                        <input
                            type="number"
                            value={typeof bar.totalValue === 'number' ? bar.totalValue : ''}
                            placeholder="—"
                            onChange={(e) =>
                                onUpdate({ totalValue: e.target.value === '' ? undefined : Number(e.target.value) })
                            }
                            className={`${inputCls} py-0`}
                            style={{ ...inputStyle, height: ROW2_H }}
                        />
                    </div>
                    <div className="flex-1 min-w-0">
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Rest-Bezeichnung
                        </label>
                        <input
                            value={bar.restLabel ?? ''}
                            placeholder="Rest"
                            onChange={(e) => onUpdate({ restLabel: e.target.value || undefined })}
                            title="Bindings erlaubt, z. B. {0_userdata.0.Datum;date(DD.MM.)}"
                            className={`${inputCls} py-0`}
                            style={{ ...inputStyle, height: ROW2_H }}
                        />
                    </div>
                    <div>
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Farbe
                        </label>
                        <ColorPicker
                            value={bar.restColor ?? REST_COLOR}
                            onChange={(v) => onUpdate({ restColor: v })}
                            className="block rounded cursor-pointer"
                            style={{ width: 30, height: ROW2_H, border: '1px solid var(--app-border)' }}
                        />
                    </div>
                </div>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={bar.showRest !== false}
                        onChange={(e) => onUpdate({ showRest: e.target.checked ? undefined : false })}
                        className="rounded"
                    />
                    <span className="text-[9px]" style={{ color: 'var(--text-secondary)' }}>
                        Rest als eigenes Segment anzeigen
                    </span>
                </label>
                {/* Warning colour from a share of the reference - a full bar alone does not
                    say whether the budget was met or blown (#607). */}
                <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={bar.overActive === true}
                        onChange={(e) => onUpdate({ overActive: e.target.checked ? true : undefined })}
                        className="rounded"
                    />
                    <span className="text-[9px]" style={{ color: 'var(--text-secondary)' }}>
                        Farbe ab Schwelle wechseln
                    </span>
                </label>
                {bar.overActive === true && (
                    <div className="flex items-end gap-1.5">
                        <div style={{ width: 84 }}>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Ab %
                            </label>
                            <input
                                type="number"
                                value={typeof bar.overThreshold === 'number' ? bar.overThreshold : ''}
                                placeholder="100"
                                onChange={(e) =>
                                    onUpdate({
                                        overThreshold: e.target.value === '' ? undefined : Number(e.target.value),
                                    })
                                }
                                className={`${inputCls} py-0`}
                                style={{ ...inputStyle, height: ROW2_H }}
                                data-aura-energy-over-threshold={bar.id}
                            />
                        </div>
                        <div>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Warnfarbe
                            </label>
                            <ColorPicker
                                value={bar.overColor ?? OVER_COLOR}
                                onChange={(v) => onUpdate({ overColor: v })}
                                className="block rounded cursor-pointer"
                                style={{ width: 30, height: ROW2_H, border: '1px solid var(--app-border)' }}
                            />
                        </div>
                        <p
                            className="text-[9px] leading-snug flex-1 min-w-0"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            Ab diesem Anteil an der Vorgabe wechseln die Einträge auf die Warnfarbe. Der Rest behält
                            seine Farbe.
                        </p>
                    </div>
                )}
                <p className="text-[9px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {hasTarget
                        ? 'Die Einträge zeigen ihren Anteil an der Vorgabe; die Differenz erscheint als „Rest“. Über der Vorgabe bleibt die Gruppe bei 100 % und der Rest verschwindet.'
                        : 'Leer = die Gruppensumme ist 100 %. Mit Vorgabe (z. B. Abschlag 160 €) zeigt die Gruppe, wie viel davon verbraucht ist. Ein Datenpunkt gewinnt über den festen Wert.'}
                </p>
            </div>

            {targetDpOpen && (
                <DatapointPicker
                    currentValue={bar.totalDatapoint ?? ''}
                    onSelect={(id) => {
                        if (id) onUpdate({ totalDatapoint: id });
                        setTargetDpOpen(false);
                    }}
                    onClose={() => setTargetDpOpen(false)}
                />
            )}
        </div>
    );
}

// ── Main config panel ─────────────────────────────────────────────────────────

export function EnergiebilanzConfig({ config, onConfigChange }: Props) {
    const t = useT();
    const o = (config.options ?? {}) as unknown as EnergyBalanceOptions;
    const bars = o.bars ?? [];
    const [adapterStates, setAdapterStates] = useState<Record<string, AdapterState>>({});

    // Always-current snapshot of bars so async auto-detection (which resolves out of render
    // order) builds on the latest value instead of a stale closure and clobbering siblings.
    const barsRef = useRef(bars);
    barsRef.current = bars;

    const setO = (patch: Partial<EnergyBalanceOptions>) => onConfigChange({ ...config, options: { ...o, ...patch } });

    const setBars = (next: EnergyBar[]) => {
        barsRef.current = next;
        setO({ bars: next });
    };
    const updateBar = (id: string, patch: Partial<EnergyBar>) =>
        setBars(barsRef.current.map((b) => (b.id === id ? { ...b, ...patch } : b)));
    const removeBar = (id: string) => setBars(barsRef.current.filter((b) => b.id !== id));
    const addBar = () => {
        const n = barsRef.current.length;
        setBars([
            ...barsRef.current,
            {
                id: generateId(),
                title: n === 0 ? 'Produktion' : n === 1 ? 'Verbrauch' : `Gruppe ${n + 1}`,
                legendSide: n === 1 ? 'right' : 'left',
                entries: [],
            },
        ]);
    };
    const moveBar = (idx: number, dir: -1 | 1) => {
        const swap = idx + dir;
        if (swap < 0 || swap >= barsRef.current.length) return;
        const next = [...barsRef.current];
        [next[idx], next[swap]] = [next[swap], next[idx]];
        setBars(next);
    };

    // ── History-adapter detection across all entries of all bars ──
    const allEntries = bars.flatMap((b) => b.entries ?? []);
    const detectKey = allEntries.map((e) => `${e.id}:${e.datapointId}`).join(',');

    // patch an entry regardless of which bar it lives in (reads latest via barsRef)
    const updateBarEntry = (entryId: string, patch: Partial<EnergyEntry>) => {
        setBars(
            barsRef.current.map((b) => ({
                ...b,
                entries: (b.entries ?? []).map((e) => (e.id === entryId ? { ...e, ...patch } : e)),
            })),
        );
    };

    const detect = (entryId: string, datapointId: string, force = false) => {
        if (!datapointId || datapointId.includes('{{')) return;
        setAdapterStates((prev) => {
            if (!force && prev[entryId]) return prev;
            return { ...prev, [entryId]: { adapters: [], checking: true } };
        });
        getObjectDirect(datapointId)
            .then((obj) => {
                const custom = obj?.common?.custom;
                const adapters = custom ? detectHistoryAdapters(custom as Record<string, { enabled?: boolean }>) : [];
                setAdapterStates((prev) => ({ ...prev, [entryId]: { adapters, checking: false } }));
                // Auto-select the sole detected adapter when none is chosen yet.
                const entry = barsRef.current.flatMap((b) => b.entries ?? []).find((e) => e.id === entryId);
                if (adapters.length === 1 && entry && !entry.historyInstance) {
                    updateBarEntry(entryId, { historyInstance: adapters[0].instance });
                }
            })
            .catch(() => setAdapterStates((prev) => ({ ...prev, [entryId]: { adapters: [], checking: false } })));
    };

    useEffect(() => {
        for (const e of allEntries) {
            if (!e.datapointId || e.datapointId.includes('{{')) continue;
            if (adapterStates[e.id]) continue;
            detect(e.id, e.datapointId);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [detectKey]);

    const range = o.range ?? '24h';
    const lockRange = o.lockRange === true;
    // Default selection without `1y`, like the widget — existing widgets keep their chips.
    const presetFrontendRanges = FRONTEND_RANGES.filter((r) => r !== 'custom' && r !== '1y');
    const visibleRanges = o.visibleRanges && o.visibleRanges.length > 0 ? o.visibleRanges : presetFrontendRanges;
    // Own chips (#871) supersede the preset toggles.
    const hasOwnChips = parseRangeChips(o.rangeChips).length > 0;
    const customVal = o.rangeCustomValue ?? 24;
    const customUnit: RangeUnit = o.rangeCustomUnit ?? 'h';
    const toggleVisibleRange = (r: EChartTimeRange) => {
        const next = visibleRanges.includes(r)
            ? visibleRanges.filter((x) => x !== r)
            : FRONTEND_RANGES.filter((x) => visibleRanges.includes(x) || x === r);
        if (next.length === 0) return; // keep at least one range selectable
        setO({ visibleRanges: next });
    };

    // Sichtbare Felder: bar titles and the legend bring their own settings. Icon and outside
    // values work independently of the percent labels, so they stay top-level switches.
    const visibleFields: VisibleField[] = [
        {
            key: 'showBarTitles',
            label: 'Balkentitel',
            children: (
                <>
                    <ToggleRow
                        visKey="showTotals"
                        label="Summen"
                        on={o.showTotals !== false}
                        onChange={(v) => setO({ showTotals: v })}
                    />
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Titel/Summe-Ausrichtung
                        </label>
                        <select
                            value={o.barTitleAlign ?? 'center'}
                            onChange={(e) =>
                                setO({
                                    barTitleAlign: e.target.value as EnergyBalanceOptions['barTitleAlign'],
                                })
                            }
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="left">Links</option>
                            <option value="center">Mitte</option>
                            <option value="right">Rechts</option>
                        </select>
                    </div>
                </>
            ),
        },
        { key: 'showPercent', label: 'Prozent-Labels' },
        { key: 'showSegmentIcon', label: 'Icon im Segment', def: false },
        { key: 'showOutsidePercent', label: 'Kleine Werte außerhalb (Torte/Donut)' },
        {
            key: 'showLegend',
            label: 'Legende',
            children: (
                <>
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Legenden-Position
                        </label>
                        <select
                            value={o.legendSide ?? bars[0]?.legendSide ?? 'below'}
                            onChange={(e) => setO({ legendSide: e.target.value as EnergyBar['legendSide'] })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="left">Links</option>
                            <option value="right">Rechts</option>
                            <option value="top">Oben</option>
                            <option value="below">Unten</option>
                        </select>
                    </div>
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Text-Ausrichtung
                        </label>
                        <select
                            value={
                                o.legendAlign ??
                                (() => {
                                    const s = o.legendSide ?? bars[0]?.legendSide ?? 'below';
                                    return s === 'below' || s === 'top' ? 'center' : s === 'right' ? 'right' : 'left';
                                })()
                            }
                            onChange={(e) =>
                                setO({ legendAlign: e.target.value as EnergyBalanceOptions['legendAlign'] })
                            }
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="left">Linksbündig</option>
                            <option value="center">Mittig</option>
                            <option value="right">Rechtsbündig</option>
                        </select>
                    </div>
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Legenden-Inhalt
                        </label>
                        <select
                            value={o.legendFormat ?? 'icon-value'}
                            onChange={(e) => setO({ legendFormat: e.target.value as LegendFormat })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            {LEGEND_FORMATS.map((f) => (
                                <option key={f.id} value={f.id}>
                                    {f.label}
                                </option>
                            ))}
                        </select>
                    </div>
                </>
            ),
        },
    ];

    return (
        <>
            <VisibleFieldsSection
                fields={visibleFields}
                values={o as unknown as Record<string, unknown>}
                onChange={(patch) => setO(patch as Partial<EnergyBalanceOptions>)}
            />
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                <>
                    {/* ── Bars ── */}
                    {bars.map((b, idx) => (
                        <BarSection
                            key={b.id}
                            bar={b}
                            index={idx}
                            total={bars.length}
                            adapterStates={adapterStates}
                            onUpdate={(patch) => updateBar(b.id, patch)}
                            onRemove={() => removeBar(b.id)}
                            onMove={(dir) => moveBar(idx, dir)}
                            onRefreshAdapters={(entryId, dp) => detect(entryId, dp, true)}
                        />
                    ))}
                    <button
                        onClick={addBar}
                        className="w-full flex items-center justify-center gap-1.5 text-xs py-2 rounded-lg hover:opacity-80"
                        style={{ background: 'var(--accent)', color: '#fff' }}
                    >
                        <Plus size={13} /> Gruppe hinzufügen
                    </button>
                    <p className="text-[9px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                        Gruppentitel, Bezeichnung und Rest-Bezeichnung verstehen Bindings wie das HTML-Widget, z. B. ein
                        Datum aus einem Datenpunkt: {'{0_userdata.0.Datum;date(DD.MM.)}'}
                    </p>
                </>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <SubGroup title="Zeitraum">
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Zeitraum
                        </label>
                        <select
                            value={range}
                            onChange={(e) => setO({ range: e.target.value as EChartTimeRange })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            {DEFAULT_RANGES.map((r) => (
                                <option key={r} value={r}>
                                    {chartRangeLabel(r, t)}
                                </option>
                            ))}
                        </select>
                        {range === 'custom' && (
                            <div className="flex items-center gap-1.5 mt-1.5">
                                <input
                                    type="number"
                                    min={1}
                                    value={o.rangeCustomValue ?? 24}
                                    onChange={(e) => setO({ rangeCustomValue: Number(e.target.value) })}
                                    className={inputCls}
                                    style={inputStyle}
                                />
                                <select
                                    value={customUnit}
                                    onChange={(e) => setO({ rangeCustomUnit: e.target.value as RangeUnit })}
                                    className="text-[11px] rounded px-2 py-1 focus:outline-none"
                                    style={inputStyle}
                                >
                                    {RANGE_UNITS.map((u) => (
                                        <option key={u} value={u}>
                                            {t(`rangeChips.unit.${u}`)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {/* Which ranges the frontend selector offers (hidden while locked) */}
                        {!lockRange && !hasOwnChips && (
                            <div className="mt-2">
                                <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    Sichtbare Zeitbereiche im Frontend
                                </label>
                                <div className="flex gap-1 flex-wrap">
                                    {FRONTEND_RANGES.map((r) => {
                                        const active = visibleRanges.includes(r);
                                        return (
                                            <button
                                                key={r}
                                                onClick={() => toggleVisibleRange(r)}
                                                className="flex-1 text-[11px] py-1 rounded-md hover:opacity-80 transition-opacity"
                                                style={{
                                                    background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                    color: active ? '#fff' : 'var(--text-secondary)',
                                                    border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                                    minWidth: 36,
                                                }}
                                            >
                                                {chartRangeLabel(r, t)}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {!lockRange && (
                            <RangeChipsEditor
                                value={o.rangeChips}
                                defaults={visibleRanges.map((r) =>
                                    r === 'custom' ? rangeKey('custom', customVal, customUnit) : r,
                                )}
                                onChange={(next) => setO({ rangeChips: next })}
                            />
                        )}

                        <label className="flex items-center gap-2 mt-2 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={lockRange}
                                onChange={(e) => setO({ lockRange: e.target.checked })}
                                className="rounded"
                            />
                            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                Zeitraum im Frontend sperren
                            </span>
                        </label>
                        <ChartNavSettings
                            o={o as unknown as Record<string, unknown>}
                            set={(p) => setO(p as Partial<EnergyBalanceOptions>)}
                            keys={PLAIN_NAV_KEYS}
                        />
                    </div>
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                <>
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Diagrammtyp
                        </label>
                        <select
                            value={o.chartStyle ?? 'bars'}
                            onChange={(e) => setO({ chartStyle: e.target.value as EnergyBalanceOptions['chartStyle'] })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="bars">Balken</option>
                            <option value="pie">Tortendiagramm</option>
                            <option value="donut">Donut</option>
                        </select>
                    </div>

                    {(o.chartStyle ?? 'bars') === 'bars' && (
                        <div>
                            <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Balken-Breite: {o.barWidth ?? 46} px
                            </label>
                            <input
                                type="range"
                                min={16}
                                max={160}
                                step={2}
                                value={o.barWidth ?? 46}
                                onChange={(e) => setO({ barWidth: Number(e.target.value) })}
                                className="w-full"
                                style={{ accentColor: 'var(--accent)' }}
                            />
                        </div>
                    )}

                    {(o.chartStyle ?? 'bars') === 'bars' && (
                        <div>
                            <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Stapelrichtung
                            </label>
                            <select
                                value={o.barDirection ?? 'down'}
                                onChange={(e) =>
                                    setO({ barDirection: e.target.value as EnergyBalanceOptions['barDirection'] })
                                }
                                className={inputCls}
                                style={inputStyle}
                            >
                                <option value="down">Erster Eintrag oben (Rest unten)</option>
                                <option value="up">Erster Eintrag unten (Rest oben)</option>
                            </select>
                        </div>
                    )}

                    {(o.chartStyle === 'pie' || o.chartStyle === 'donut') && (
                        <div>
                            <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                Diagramm-Größe: {o.pieSize ?? 160} px
                            </label>
                            <input
                                type="range"
                                min={80}
                                max={400}
                                step={10}
                                value={o.pieSize ?? 160}
                                onChange={(e) => setO({ pieSize: Number(e.target.value) })}
                                className="w-full"
                                style={{ accentColor: 'var(--accent)' }}
                            />
                        </div>
                    )}

                    <SubGroup title="Schriftgrößen">
                        <div className="grid grid-cols-2 gap-1.5">
                            {FONT_SIZE_FIELDS.map((f) => (
                                <div key={f.key}>
                                    <label
                                        className="text-[11px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {f.label} (px)
                                    </label>
                                    <input
                                        type="number"
                                        min={6}
                                        max={64}
                                        placeholder={String(f.def)}
                                        value={o[f.key] ?? ''}
                                        onChange={(e) => {
                                            const n = parseInt(e.target.value, 10);
                                            setO({ [f.key]: isFinite(n) && n > 0 ? n : undefined });
                                        }}
                                        className={inputCls}
                                        style={inputStyle}
                                        data-testid={`energy-font-${f.key}`}
                                    />
                                </div>
                            ))}
                        </div>
                    </SubGroup>

                    <ValueFormatRow
                        unit={o.unit}
                        unitPlaceholder="kWh"
                        onUnitChange={(v) => setO({ unit: v })}
                        decimals={o.decimals}
                        numberFormat={o.numberFormat}
                        onChange={setO}
                        inputClassName={inputCls}
                        inputStyle={inputStyle}
                    />
                    <ToggleRow
                        visKey="valueAutoUnit"
                        label="Einheit automatisch anpassen"
                        hint="850 Wh, 1,25 kWh, 3,4 MWh — für Werte und Summen"
                        on={o.valueAutoUnit === true}
                        onChange={(v) => setO({ valueAutoUnit: v || undefined })}
                    >
                        {o.valueAutoUnit === true && (
                            <div>
                                <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    Nachkommastellen ab der zweiten Stufe (kWh, MWh …)
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    max={6}
                                    value={o.valueAutoUnitDecimals ?? ''}
                                    placeholder="wie oben"
                                    onChange={(e) => {
                                        const n = parseInt(e.target.value, 10);
                                        setO({ valueAutoUnitDecimals: isFinite(n) && n >= 0 ? n : undefined });
                                    }}
                                    className={inputCls}
                                    style={inputStyle}
                                />
                            </div>
                        )}
                    </ToggleRow>
                </>
            </ConfigSection>
        </>
    );
}
