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
import { useT, type TranslationKey } from '../../i18n';
import { ConfigSection, SubGroup } from './ConfigSection';
import { ToggleRow, VisibleFieldsSection, type VisibleField } from './VisibleFieldsSection';
import { RangeChipsEditor } from './RangeChipsEditor';
import { ChartNavSettings, PLAIN_NAV_KEYS } from './chart/ChartNavSettings';
import { parseRangeChips, RANGE_UNITS, rangeKey, type RangeUnit } from '../../utils/rangeChips';

// Presets offered for the configured (default) time range.
const DEFAULT_RANGES: EChartTimeRange[] = ['1h', '24h', '7d', '30d', '1y', 'custom'];
// Presets the admin can expose in the frontend range selector.
const FRONTEND_RANGES: EChartTimeRange[] = ['1h', '6h', '24h', '7d', '30d', '1y', 'custom'];
const AGGREGATES: { id: EnergyAggregate; labelKey: TranslationKey }[] = [
    { id: 'last', labelKey: 'echart.currentValueLast' },
    { id: 'delta', labelKey: 'echart.periodChange' },
    { id: 'consumption', labelKey: 'cfg.energy.agg.consumption' },
    { id: 'sum', labelKey: 'cfg.energy.agg.sum' },
    { id: 'average', labelKey: 'cfg.energy.agg.average' },
    { id: 'max', labelKey: 'echart.aggMax' },
    { id: 'min', labelKey: 'echart.aggMin' },
];
const DEFAULT_COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];
/** Per-element font sizes (#804); the placeholder shows the built-in size used when empty. */
const FONT_SIZE_FIELDS: {
    key: 'barTitleFontSize' | 'totalFontSize' | 'legendFontSize' | 'percentFontSize';
    labelKey: TranslationKey;
    def: number;
}[] = [
    { key: 'barTitleFontSize', labelKey: 'cfg.energy.groupTitle', def: 12 },
    { key: 'totalFontSize', labelKey: 'cfg.energy.agg.sum', def: 14 },
    { key: 'legendFontSize', labelKey: 'echart.showLegend', def: 12 },
    { key: 'percentFontSize', labelKey: 'cfg.energy.percentLabels', def: 11 },
];

const LEGEND_FORMATS: { id: LegendFormat; labelKey: TranslationKey }[] = [
    { id: 'icon-value', labelKey: 'cfg.energy.legend.iconValue' },
    { id: 'icon-label-value', labelKey: 'cfg.energy.legend.iconLabelValue' },
    { id: 'label-value', labelKey: 'cfg.energy.legend.labelValue' },
    { id: 'label', labelKey: 'cfg.energy.label' },
    { id: 'value', labelKey: 'cfg.energy.legend.value' },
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
    const t = useT();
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
                    {entry.datapointId || (
                        <span style={{ color: 'var(--text-secondary)' }}>{t('countdown.noDatapoint')}</span>
                    )}
                </span>
                <button
                    onClick={() => setExpanded((v) => !v)}
                    className="hover:opacity-70"
                    style={{ color: 'var(--text-secondary)' }}
                    title={t('cfg.section.settings')}
                >
                    <Settings2 size={13} />
                </button>
                <button
                    onClick={onRemove}
                    className="hover:opacity-70"
                    style={{ color: 'var(--accent-red, #ef4444)' }}
                    title={t('common.remove')}
                >
                    <X size={13} />
                </button>
            </div>

            {expanded && (
                <div className="px-1.5 pb-1.5 space-y-1.5">
                    {/* Row 1: DP path + icon-only picker */}
                    <div>
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.energy.dpPath')}
                        </label>
                        <div className="flex items-center gap-1.5">
                            <input
                                value={entry.datapointId}
                                placeholder={t('cfg.energy.dpPathPh')}
                                onChange={(e) => onUpdate({ datapointId: e.target.value })}
                                className={`${inputCls} font-mono min-w-0`}
                                style={inputStyle}
                            />
                            <button
                                onClick={() => setDpOpen(true)}
                                title={t('dp.picker.title')}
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
                                {t('wf.edit.icon')}
                            </label>
                            <button
                                onClick={() => setIconOpen(true)}
                                className="flex items-center justify-center rounded hover:opacity-80"
                                style={{ ...inputStyle, width: 30, height: ROW2_H }}
                                title={t('cfg.energy.pickIcon')}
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
                                {t('cfg.energy.label')}
                            </label>
                            <input
                                value={entry.label ?? ''}
                                onChange={(e) => onUpdate({ label: e.target.value || undefined })}
                                title={t('cfg.energy.bindingsTitle')}
                                className={`${inputCls} py-0`}
                                style={{ ...inputStyle, height: ROW2_H }}
                            />
                        </div>
                        <div style={{ width: 64 }}>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('wf.edit.unit')}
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
                                {t('wf.edit.header.color')}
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
                                {t('echart.aggregation')}
                            </label>
                            <select
                                value={entry.aggregate ?? 'last'}
                                onChange={(e) => onUpdate({ aggregate: e.target.value as EnergyAggregate })}
                                className={inputCls}
                                style={inputStyle}
                            >
                                {AGGREGATES.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {t(a.labelKey)}
                                    </option>
                                ))}
                            </select>
                        </div>
                        {entry.aggregate !== 'consumption' && entry.aggregate !== 'delta' && (
                            <div>
                                <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.energy.signPart')}
                                </label>
                                <select
                                    value={entry.signPart ?? ''}
                                    onChange={(e) =>
                                        onUpdate({
                                            signPart: (e.target.value || undefined) as EnergyEntry['signPart'],
                                        })
                                    }
                                    className={inputCls}
                                    style={inputStyle}
                                >
                                    <option value="">{t('cfg.energy.signPartAll')}</option>
                                    <option value="positive">{t('cfg.energy.signPartPositive')}</option>
                                    <option value="negative">{t('cfg.energy.signPartNegative')}</option>
                                </select>
                            </div>
                        )}
                    </div>
                    {entry.aggregate === 'consumption' && (
                        <p className="text-[9px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.energy.consumptionHint')}
                        </p>
                    )}

                    {/* History adapter */}
                    <div>
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.energy.historyAdapter')}
                        </label>
                        {adapters.length > 0 ? (
                            <select
                                value={entry.historyInstance ?? ''}
                                onChange={(e) => onUpdate({ historyInstance: e.target.value || undefined })}
                                className={inputCls}
                                style={inputStyle}
                            >
                                <option value="">{t('cfg.energy.historyAuto', { inst: adapters[0].instance })}</option>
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
                                    placeholder={
                                        adapterState?.checking ? t('iconPicker.searching') : t('cfg.energy.historyPh')
                                    }
                                    onChange={(e) => onUpdate({ historyInstance: e.target.value || undefined })}
                                    className={inputCls}
                                    style={inputStyle}
                                />
                                <button
                                    onClick={onRefreshAdapters}
                                    className="text-[9px] px-1.5 py-1 rounded hover:opacity-70 shrink-0"
                                    style={inputStyle}
                                >
                                    {t('autolist.search')}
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
    const t = useT();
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
                    placeholder={t('cfg.energy.groupN', { n: index + 1 })}
                    onChange={(e) => onUpdate({ title: e.target.value || undefined })}
                    title={t('cfg.energy.bindingsTitle')}
                    className="flex-1 text-[11px] font-semibold rounded px-2 py-1 focus:outline-none"
                    style={inputStyle}
                />
                <button
                    onClick={onRemove}
                    className="hover:opacity-70 shrink-0"
                    style={{ color: 'var(--accent-red, #ef4444)' }}
                    title={t('cfg.energy.removeGroup')}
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
                <Plus size={11} /> {t('cfg.energy.addDp')}
            </button>

            {/* 100 % reference of this group - without it the group's own sum is 100 %. */}
            <div className="rounded p-1.5 space-y-1" style={{ border: '1px dashed var(--app-border)' }}>
                <label className="text-[9px] block" style={{ color: 'var(--text-secondary)' }}>
                    {t('cfg.energy.target')}
                </label>
                <div className="flex items-center gap-1.5">
                    <input
                        value={bar.totalDatapoint ?? ''}
                        placeholder={t('cfg.energy.targetDpPh')}
                        onChange={(e) => onUpdate({ totalDatapoint: e.target.value || undefined })}
                        className={`${inputCls} font-mono min-w-0`}
                        style={inputStyle}
                    />
                    <button
                        onClick={() => setTargetDpOpen(true)}
                        title={t('dp.picker.title')}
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
                            {t('cfg.energy.fixedValue')}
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
                            {t('cfg.energy.restLabel')}
                        </label>
                        <input
                            value={bar.restLabel ?? ''}
                            placeholder={t('energyBalance.rest')}
                            onChange={(e) => onUpdate({ restLabel: e.target.value || undefined })}
                            title={t('cfg.energy.bindingsTitle')}
                            className={`${inputCls} py-0`}
                            style={{ ...inputStyle, height: ROW2_H }}
                        />
                    </div>
                    <div>
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('wf.edit.header.color')}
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
                        {t('cfg.energy.showRest')}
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
                        {t('cfg.energy.overActive')}
                    </span>
                </label>
                {bar.overActive === true && (
                    <div className="flex items-end gap-1.5">
                        <div style={{ width: 84 }}>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.energy.overThreshold')}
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
                                {t('cfg.energy.overColor')}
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
                            {t('cfg.energy.overHint')}
                        </p>
                    </div>
                )}
                <p className="text-[9px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {hasTarget ? t('cfg.energy.targetHintSet') : t('cfg.energy.targetHintEmpty')}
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
            label: t('cfg.energy.barTitles'),
            children: (
                <>
                    <ToggleRow
                        visKey="showTotals"
                        label={t('cfg.energy.totals')}
                        on={o.showTotals !== false}
                        onChange={(v) => setO({ showTotals: v })}
                    />
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.energy.titleAlign')}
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
                            <option value="left">{t('settings.tabBar.alignLeft')}</option>
                            <option value="center">{t('settings.tabBar.alignCenter')}</option>
                            <option value="right">{t('settings.tabBar.alignRight')}</option>
                        </select>
                    </div>
                </>
            ),
        },
        { key: 'showPercent', label: t('cfg.energy.percentLabels') },
        { key: 'showSegmentIcon', label: t('cfg.energy.segmentIcon'), def: false },
        { key: 'showOutsidePercent', label: t('cfg.energy.outsidePercent') },
        {
            key: 'showLegend',
            label: t('echart.showLegend'),
            children: (
                <>
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.energy.legendSide')}
                        </label>
                        <select
                            value={o.legendSide ?? bars[0]?.legendSide ?? 'below'}
                            onChange={(e) => setO({ legendSide: e.target.value as EnergyBar['legendSide'] })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="left">{t('settings.tabBar.alignLeft')}</option>
                            <option value="right">{t('settings.tabBar.alignRight')}</option>
                            <option value="top">{t('settings.tabBar.positionTop')}</option>
                            <option value="below">{t('editor.mobile.bottom')}</option>
                        </select>
                    </div>
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.energy.legendAlign')}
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
                            <option value="left">{t('cfg.energy.alignLeft')}</option>
                            <option value="center">{t('wf.edit.alignCenter')}</option>
                            <option value="right">{t('cfg.energy.alignRight')}</option>
                        </select>
                    </div>
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.energy.legendFormat')}
                        </label>
                        <select
                            value={o.legendFormat ?? 'icon-value'}
                            onChange={(e) => setO({ legendFormat: e.target.value as LegendFormat })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            {LEGEND_FORMATS.map((f) => (
                                <option key={f.id} value={f.id}>
                                    {t(f.labelKey)}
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
                        <Plus size={13} /> {t('cfg.energy.addGroup')}
                    </button>
                    <p className="text-[9px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.energy.bindingsHint')} {'{0_userdata.0.Datum;date(DD.MM.)}'}
                    </p>
                </>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <SubGroup title={t('echart.timeRange')}>
                    <div>
                        <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('echart.timeRange')}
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
                                    {t('echart.visibleRanges')}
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
                                {t('echart.lockRangeToggle')}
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
                            {t('echart.chartType')}
                        </label>
                        <select
                            value={o.chartStyle ?? 'bars'}
                            onChange={(e) => setO({ chartStyle: e.target.value as EnergyBalanceOptions['chartStyle'] })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="bars">{t('echart.bar')}</option>
                            <option value="pie">{t('cfg.energy.pie')}</option>
                            <option value="donut">{t('cfg.energy.donut')}</option>
                        </select>
                    </div>

                    {(o.chartStyle ?? 'bars') === 'bars' && (
                        <div>
                            <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.energy.barWidth', { n: o.barWidth ?? 46 })}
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
                                {t('cfg.energy.barDirection')}
                            </label>
                            <select
                                value={o.barDirection ?? 'down'}
                                onChange={(e) =>
                                    setO({ barDirection: e.target.value as EnergyBalanceOptions['barDirection'] })
                                }
                                className={inputCls}
                                style={inputStyle}
                            >
                                <option value="down">{t('cfg.energy.dirDown')}</option>
                                <option value="up">{t('cfg.energy.dirUp')}</option>
                            </select>
                        </div>
                    )}

                    {(o.chartStyle === 'pie' || o.chartStyle === 'donut') && (
                        <div>
                            <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.energy.pieSize', { n: o.pieSize ?? 160 })}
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

                    <SubGroup title={t('cfg.energy.fontSizes')}>
                        <div className="grid grid-cols-2 gap-1.5">
                            {FONT_SIZE_FIELDS.map((f) => (
                                <div key={f.key}>
                                    <label
                                        className="text-[11px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t(f.labelKey)} (px)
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
                        label={t('cfg.energy.autoUnit')}
                        hint={t('cfg.energy.autoUnitHint')}
                        on={o.valueAutoUnit === true}
                        onChange={(v) => setO({ valueAutoUnit: v || undefined })}
                    >
                        {o.valueAutoUnit === true && (
                            <div>
                                <label className="text-[11px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.energy.autoUnitDecimals')}
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    max={6}
                                    value={o.valueAutoUnitDecimals ?? ''}
                                    placeholder={t('cfg.energy.autoUnitDecimalsPh')}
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
