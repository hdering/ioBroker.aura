/**
 * StaticListConfig – config panel for the "Statische Liste" widget.
 *
 * Unlike AutoListConfig (filter-based discovery), entries are added
 * manually one at a time via the DatapointPicker (object browser).
 */
import { useState, useEffect, useMemo } from 'react';
import { Plus } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { isDivider, type StaticListEntry, type StaticListOptions } from '../widgets/ListWidget';
import type { ListStat } from '../../utils/listStats';
import { ColorField } from './list/listFieldUi';
import { ConfigSection, SubGroup } from './ConfigSection';
import { ListDensityField } from './ListDensityField';
import { ListFontSizeFields } from './ListFontSizeFields';
import { VisibleFieldsSection, type VisibleField } from './VisibleFieldsSection';
import { useT } from '../../i18n';
import { DatapointPicker } from './DatapointPicker';
import { IconPickerModal } from './IconPickerModal';
import { lookupDatapointEntry, ensureDatapointCache } from '../../hooks/useDatapointList';
import { applyDpNameFilter } from '../../utils/dpNameFilter';
import type { NameSource } from '../../utils/nameFilter';
import { NameDisplayFields } from './NameDisplayFields';
import { ValueTransformFields } from './ValueTransformFields';
import { ColorThresholdsEditor } from './ColorThresholdsEditor';
import { StaticEntryDetail } from './list/StaticEntryDetail';
import { RowConditionsPanel } from './list/RowConditionsPanel';
import { ListSortSection } from './list/ListSortSection';
import { sortSummary } from '../../utils/listSort';
import { DividerDetail } from './list/DividerDetail';
import { DatapointManagerField } from './list/DatapointManagerField';
import { ListFilterSection } from './list/ListFilterSection';
import { PublishSection } from './list/PublishSection';
import type { EditorFilterRow } from './list/ListFilterEditor';
import { RowClickSection } from './RowClickSection';
import { lucidePascalToIconify } from '../../utils/iconifyLoader';
import { AuraIcon } from '../common/AuraIcon';

function toIconifyId(name: string): string {
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

/** A translation whose `<b>…</b>` parts become <strong> elements. */
function withStrong(text: string): React.ReactNode {
    return text.split(/<b>(.*?)<\/b>/).map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));
}

interface Props {
    config: WidgetConfig;
    onConfigChange: (config: WidgetConfig) => void;
}

// ── Main config panel ─────────────────────────────────────────────────────────

export function StaticListConfig({ config, onConfigChange }: Props) {
    const t = useT();
    const opts = (config.options ?? { entries: [] }) as unknown as StaticListOptions;
    const entries = opts.entries ?? [];
    const [showPicker, setShowPicker] = useState(false);
    const [statIconPicker, setStatIconPicker] = useState<ListStat | null>(null);
    const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({});

    useEffect(() => {
        ensureDatapointCache().then((cache) => {
            const map: Record<string, string> = {};
            for (const e of cache) map[e.id] = e.name;
            setResolvedNames(map);
        });
    }, []);

    const setOpts = (patch: Partial<StaticListOptions>) => {
        onConfigChange({ ...config, options: { ...opts, ...patch } });
    };

    // Name-filter preview examples — built exactly like ListWidget's getLabel, so the
    // preview in the sub-editor matches what the widget will render.
    const entryKey = entries.map((e) => `${e.id}|${e.label ?? ''}`).join(',');
    const nameSamples: NameSource[] = useMemo(
        () =>
            entries
                .filter((e) => !isDivider(e))
                .slice(0, 6)
                .map((e) => ({
                    id: e.id,
                    name: applyDpNameFilter(e.label || resolvedNames[e.id] || e.id.split('.').pop() || e.id),
                    room: lookupDatapointEntry(e.id)?.rooms[0],
                })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [entryKey, resolvedNames],
    );

    // What the filter editor evaluates against: every entry with its own second-line
    // datapoints, so a rule can be built from the values that are really there.
    const subDpKey = entries.map((e) => (e.subDps ?? []).map((s) => `${s?.id}|${s?.label ?? ''}`).join('+')).join(',');
    const filterRows = useMemo<EditorFilterRow[]>(
        () =>
            entries
                .filter((e) => !isDivider(e))
                .map((e) => ({
                    id: e.id,
                    label: e.label || resolvedNames[e.id] || e.id.split('.').pop() || e.id,
                    subs: (e.subDps ?? []).filter((s) => !!s?.id).map((s) => ({ id: s.id, label: s.label })),
                })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [entryKey, subDpKey, resolvedNames],
    );

    const addEntry = (id: string, _name?: string, unit?: string) => {
        if (!id || entries.find((e) => e.id === id)) return;
        const dp = lookupDatapointEntry(id);
        const writable = dp?.write !== false ? undefined : false;
        setOpts({ entries: [...entries, { id, label: undefined, unit: unit || undefined, role: dp?.role, writable }] });
    };

    const removeEntry = (id: string) => setOpts({ entries: entries.filter((e) => e.id !== id) });

    /** Appends a separator row. Its id only has to be unique and stable — it is a React
     *  key and the selection key, never an ioBroker object. */
    const addDivider = () => {
        let n = 1;
        while (entries.some((e) => e.id === `divider:${n}`)) n++;
        setOpts({ entries: [...entries, { id: `divider:${n}`, divider: true }] });
    };

    const updateEntry = (id: string, patch: Partial<StaticListEntry>) =>
        setOpts({ entries: entries.map((e) => (e.id === id ? { ...e, ...patch } : e)) });

    const changeEntryId = (oldId: string, newId: string, unit?: string, role?: string, writable?: boolean) => {
        if (!newId || oldId === newId) return;
        if (entries.some((e) => e.id === newId)) {
            window.alert(t('cfg.list.main.dupId', { id: newId }));
            return;
        }
        setOpts({
            entries: entries.map((e) =>
                e.id === oldId ? { ...e, id: newId, unit: unit ?? e.unit, role: role ?? e.role, writable } : e,
            ),
        });
    };

    // With separators in the list the manual order keeps mattering even while a sort
    // order is active — the sections are placed by hand and only sorted within.
    const hasDividers = entries.some((e) => isDivider(e));
    // What the manage-datapoints dialog warns with: a sort chain overrides the
    // hand-made order, so it has to say so where that order is dragged around.
    const sortText = sortSummary(opts, t);

    const reorderEntries = (fromIdx: number, toIdx: number) => {
        if (fromIdx === toIdx) return;
        if (fromIdx < 0 || fromIdx >= entries.length) return;
        if (toIdx < 0 || toIdx >= entries.length) return;
        const next = [...entries];
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        setOpts({ entries: next });
    };

    // Sichtbare Felder first: the list shows these parts of itself or not.
    const visibleFields: VisibleField[] = [
        { key: 'showCount', label: t('widgetLayouts.count') },
        { key: 'showRoom', label: t('autolist.room'), def: false },
        { key: 'showId', label: t('cfg.list.main.showId'), def: false },
        { key: 'showDividers', label: t('cfg.list.main.showDividers') },
        { key: 'hideFilterButton', label: t('cfg.list.main.filterButton'), invert: true, def: true },
    ];

    return (
        <>
            <VisibleFieldsSection
                fields={visibleFields}
                values={opts as unknown as Record<string, unknown>}
                onChange={(p) => setOpts(p as Partial<StaticListOptions>)}
            />
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                <>
                    {/* ── Datapoints (own dialog) ── */}
                    <DatapointManagerField
                        title={t('echart.manageSeries')}
                        storageKey="aura-staticlist-dp-modal"
                        count={entries.length}
                        hint={t('cfg.list.main.dpHintStatic')}
                        entries={entries}
                        resolvedNames={resolvedNames}
                        onRemove={removeEntry}
                        onRemoveAll={() => setOpts({ entries: [] })}
                        onAdd={() => setShowPicker(true)}
                        onAddDivider={addDivider}
                        onReorder={reorderEntries}
                        sortHint={
                            !sortText
                                ? undefined
                                : hasDividers
                                  ? t('cfg.list.main.sortHintDividers', { sort: sortText })
                                  : t('cfg.list.main.sortHintManual', { sort: sortText })
                        }
                        keepDraggable={hasDividers}
                        renderDetail={(id, api) => {
                            const found = entries.find((e) => e.id === id)!;
                            if (isDivider(found))
                                return <DividerDetail entry={found} onUpdate={(patch) => updateEntry(id, patch)} />;
                            return (
                                <StaticEntryDetail
                                    entry={entries.find((e) => e.id === id)!}
                                    listConfig={config}
                                    onUpdate={(patch) => updateEntry(id, patch)}
                                    onChangeId={(newId, unit, role, writable) => {
                                        changeEntryId(id, newId, unit, role, writable);
                                        // The id is the selection key - follow it, or the detail
                                        // pane would empty out mid-edit.
                                        api.select(newId);
                                    }}
                                />
                            );
                        }}
                        tabs={[
                            {
                                key: 'rowconds',
                                label: t('wf.edit.conditions'),
                                node: (
                                    <RowConditionsPanel
                                        rules={opts.rowConditions}
                                        sampleDp={entries.find((e) => !!e.id)?.id}
                                        onChange={(next) => setOpts({ rowConditions: next.length ? next : undefined })}
                                    />
                                ),
                            },
                            {
                                key: 'rowclick',
                                label: t('cfg.list.main.tabRowClick'),
                                node: (
                                    <RowClickSection config={config} opts={opts} onChange={setOpts} entries={entries} />
                                ),
                            },
                            {
                                key: 'names',
                                label: t('trashSchedule.cfg.names'),
                                node: (
                                    <NameDisplayFields
                                        pattern={opts.namePattern}
                                        rules={opts.nameFilters}
                                        samples={nameSamples}
                                        sampleTotal={entries.length}
                                        onChange={setOpts}
                                        inline
                                    />
                                ),
                            },
                        ]}
                    />
                </>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <SubGroup title={t('echart.valuesTab')}>
                    {/* ── Wert-Umrechnung / Zeit (global) ── */}
                    <div>
                        <label className="text-[11px] mb-1.5 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.list.main.valueTransform')}
                        </label>
                        <ValueTransformFields
                            factor={opts.valueFactor}
                            offset={opts.valueOffset}
                            presetId={opts.valueTransform}
                            expr={opts.valueExpr}
                            allowExpr
                            timeFormat={opts.valueTimeFormat}
                            timePattern={opts.valueTimePattern}
                            allowTimeFormat
                            autoUnit={opts.valueAutoUnit}
                            autoUnitDecimals={opts.valueAutoUnitDecimals}
                            dpId={entries[0]?.id}
                            onPatch={setOpts}
                            inputClassName="w-full text-[10px] rounded px-2 py-1 focus:outline-none"
                        />
                        <p className="text-[9px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.65 }}>
                            {t('cfg.list.main.valueTransformHint')}
                        </p>
                    </div>
                </SubGroup>
                <SubGroup title={t('cfg.list.main.stats')}>
                    <div>
                        <div className="flex items-center justify-between">
                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.list.main.showStats')}
                            </label>
                            <button
                                onClick={() => setOpts({ showSum: !(opts.showSum ?? false) })}
                                className="relative w-9 h-5 rounded-full transition-colors"
                                style={{ background: (opts.showSum ?? false) ? 'var(--accent)' : 'var(--app-border)' }}
                            >
                                <span
                                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                                    style={{ left: (opts.showSum ?? false) ? '18px' : '2px' }}
                                />
                            </button>
                        </div>
                        {opts.showSum && (
                            <div
                                className="mt-1.5 ml-1 pl-2 space-y-1.5"
                                style={{ borderLeft: '2px solid color-mix(in srgb, var(--accent) 45%, transparent)' }}
                            >
                                <div>
                                    <label
                                        className="text-[9px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('echart.valuesTab')}
                                    </label>
                                    <div className="flex flex-wrap gap-1">
                                        {(
                                            [
                                                ['sum', t('cfg.list.main.statSum')],
                                                ['avg', t('echart.periodAverage')],
                                                ['min', t('echart.aggMin')],
                                                ['max', t('echart.aggMax')],
                                            ] as const
                                        ).map(([key, lbl]) => {
                                            const sel = (opts.sumStats ?? ['sum']) as ('sum' | 'avg' | 'min' | 'max')[];
                                            const active = sel.includes(key);
                                            return (
                                                <button
                                                    key={key}
                                                    onClick={() => {
                                                        const cur = (opts.sumStats ?? ['sum']) as (
                                                            | 'sum'
                                                            | 'avg'
                                                            | 'min'
                                                            | 'max'
                                                        )[];
                                                        const next = cur.includes(key)
                                                            ? cur.filter((s) => s !== key)
                                                            : [...cur, key];
                                                        setOpts({ sumStats: next.length ? next : undefined });
                                                    }}
                                                    className="text-[10px] px-2 py-1 rounded-full transition-colors"
                                                    style={{
                                                        background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                        color: active ? '#fff' : 'var(--text-secondary)',
                                                        border: '1px solid var(--app-border)',
                                                    }}
                                                >
                                                    {lbl}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                                <div>
                                    <label
                                        className="text-[9px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('cfg.list.main.statPrefix')}
                                    </label>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {(
                                            [
                                                ['sum', t('cfg.list.main.statSum'), 'Σ'],
                                                ['avg', t('echart.periodAverage'), 'ø'],
                                                ['min', t('echart.aggMin'), '↓'],
                                                ['max', t('echart.aggMax'), '↑'],
                                            ] as const
                                        )
                                            .filter(([key]) =>
                                                (
                                                    (opts.sumStats ?? ['sum']) as ('sum' | 'avg' | 'min' | 'max')[]
                                                ).includes(key),
                                            )
                                            .map(([key, lbl, sym]) => (
                                                <div key={key}>
                                                    <label
                                                        className="text-[9px] block mb-0.5"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {lbl}
                                                    </label>
                                                    <div className="flex items-center gap-1">
                                                        <button
                                                            onClick={() => setStatIconPicker(key)}
                                                            title={opts.statIcons?.[key] || t('cfg.list.main.pickIcon')}
                                                            className="shrink-0 flex items-center justify-center rounded hover:opacity-80"
                                                            style={{
                                                                background: 'var(--app-bg)',
                                                                color: 'var(--text-primary)',
                                                                border: '1px solid var(--app-border)',
                                                                width: 26,
                                                                height: 26,
                                                            }}
                                                        >
                                                            {opts.statIcons?.[key] ? (
                                                                <AuraIcon
                                                                    icon={toIconifyId(opts.statIcons[key]!)}
                                                                    width={14}
                                                                    height={14}
                                                                />
                                                            ) : (
                                                                <Plus
                                                                    size={12}
                                                                    style={{
                                                                        color: 'var(--text-secondary)',
                                                                        opacity: 0.6,
                                                                    }}
                                                                />
                                                            )}
                                                        </button>
                                                        <input
                                                            className="flex-1 min-w-0 text-[10px] rounded px-2 py-1 focus:outline-none"
                                                            style={{
                                                                background: 'var(--app-bg)',
                                                                color: 'var(--text-primary)',
                                                                border: '1px solid var(--app-border)',
                                                            }}
                                                            placeholder={sym}
                                                            value={
                                                                opts.statLabels?.[key] ??
                                                                (key === 'sum' ? (opts.sumLabel ?? '') : '')
                                                            }
                                                            onChange={(e) =>
                                                                setOpts({
                                                                    statLabels: {
                                                                        ...opts.statLabels,
                                                                        [key]: e.target.value || undefined,
                                                                    },
                                                                })
                                                            }
                                                        />
                                                    </div>
                                                </div>
                                            ))}
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                    <div>
                                        <label
                                            className="text-[9px] block mb-0.5"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('historytable.cfg.colAlign')}
                                        </label>
                                        <div
                                            className="flex rounded-lg overflow-hidden"
                                            style={{ border: '1px solid var(--app-border)' }}
                                        >
                                            {(['left', 'center', 'right'] as const).map((v) => {
                                                const lbl =
                                                    v === 'left'
                                                        ? t('settings.tabBar.posLeft')
                                                        : v === 'center'
                                                          ? t('settings.tabBar.posCenter')
                                                          : t('settings.tabBar.posRight');
                                                const active = (opts.sumAlign ?? 'left') === v;
                                                return (
                                                    <button
                                                        key={v}
                                                        onClick={() =>
                                                            setOpts({ sumAlign: v === 'left' ? undefined : v })
                                                        }
                                                        className="flex-1 text-[10px] py-1 transition-colors"
                                                        style={{
                                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                            color: active ? '#fff' : 'var(--text-secondary)',
                                                            borderRight:
                                                                v !== 'right'
                                                                    ? '1px solid var(--app-border)'
                                                                    : undefined,
                                                        }}
                                                    >
                                                        {lbl}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <div>
                                        <label
                                            className="text-[9px] block mb-0.5"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('historytable.cfg.fontSize')}
                                        </label>
                                        <input
                                            type="number"
                                            min={8}
                                            max={96}
                                            className="w-full text-[10px] rounded px-2 py-1 focus:outline-none tabular-nums"
                                            style={{
                                                background: 'var(--app-bg)',
                                                color: 'var(--text-primary)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                            placeholder="10"
                                            value={opts.sumFontSize ?? ''}
                                            onChange={(e) => {
                                                const n = parseInt(e.target.value, 10);
                                                setOpts({ sumFontSize: isFinite(n) && n > 0 ? n : undefined });
                                            }}
                                        />
                                    </div>
                                </div>
                                {statIconPicker && (
                                    <IconPickerModal
                                        current={opts.statIcons?.[statIconPicker] ?? ''}
                                        onSelect={(name) => {
                                            setOpts({
                                                statIcons: { ...opts.statIcons, [statIconPicker]: name || undefined },
                                            });
                                            setStatIconPicker(null);
                                        }}
                                        onClose={() => setStatIconPicker(null)}
                                    />
                                )}
                            </div>
                        )}
                    </div>
                </SubGroup>
                <SubGroup title={t('cfg.list.main.filterSort')}>
                    <ListFilterSection
                        opts={opts}
                        setOpts={setOpts}
                        rows={filterRows}
                        storageKey="aura-staticlist-filter-modal"
                    />

                    {/* ── Sortierung (eigener Dialog) ── */}
                    <ListSortSection
                        opts={opts}
                        setOpts={setOpts}
                        rows={filterRows}
                        storageKey="aura-staticlist-sort-modal"
                        hint={
                            /* Only worth saying once a separator exists — otherwise it describes
                           a case the user has not built. */
                            hasDividers ? (
                                <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                    {withStrong(t('cfg.list.main.sortWithinDividers'))}
                                </p>
                            ) : undefined
                        }
                    />
                </SubGroup>
                <SubGroup title={t('cfg.list.main.publish')}>
                    <PublishSection widgetId={config.id} opts={opts} setOpts={setOpts} kind="list" />
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                <SubGroup title={t('cfg.list.main.tabDisplay')}>
                    <ListDensityField
                        layout={config.layout}
                        value={opts.rowDensity}
                        onChange={(v) => setOpts({ rowDensity: v })}
                    />
                    {(!config.layout || config.layout === 'default') && (
                        <div className="flex items-center justify-between">
                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.list.main.rowBoxed')}
                            </label>
                            <button
                                onClick={() => setOpts({ rowStyle: opts.rowStyle === 'boxed' ? undefined : 'boxed' })}
                                className="relative w-9 h-5 rounded-full transition-colors"
                                style={{
                                    background: opts.rowStyle === 'boxed' ? 'var(--accent)' : 'var(--app-border)',
                                }}
                            >
                                <span
                                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                                    style={{ left: opts.rowStyle === 'boxed' ? '18px' : '2px' }}
                                />
                            </button>
                        </div>
                    )}
                    <ListFontSizeFields
                        heading="cfg.list.font.heading"
                        name={opts.labelFontSize}
                        value={opts.valueFontSize}
                        onChange={(p) => setOpts('name' in p ? { labelFontSize: p.name } : { valueFontSize: p.value })}
                    />
                    <div>
                        <div className="flex items-center justify-between">
                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.list.main.wrapText')}
                            </label>
                            <button
                                onClick={() => setOpts({ wrapText: !(opts.wrapText ?? false) })}
                                className="relative w-9 h-5 rounded-full transition-colors"
                                style={{ background: (opts.wrapText ?? false) ? 'var(--accent)' : 'var(--app-border)' }}
                            >
                                <span
                                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                                    style={{ left: (opts.wrapText ?? false) ? '18px' : '2px' }}
                                />
                            </button>
                        </div>
                        {opts.wrapText && (
                            <div className="mt-1.5 flex items-center gap-2">
                                <label className="text-[10px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.list.main.labelMinWidth')}
                                </label>
                                <input
                                    type="range"
                                    min={10}
                                    max={90}
                                    step={5}
                                    value={Math.max(10, Math.min(90, opts.labelMinPercent ?? 50))}
                                    onChange={(e) => setOpts({ labelMinPercent: Number(e.target.value) })}
                                    className="flex-1 h-1"
                                    style={{ accentColor: 'var(--accent)' }}
                                />
                                <span
                                    className="text-[10px] tabular-nums w-9 text-right"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {Math.max(10, Math.min(90, opts.labelMinPercent ?? 50))}%
                                </span>
                            </div>
                        )}
                    </div>
                </SubGroup>
                <SubGroup title={t('cfg.list.main.onOff')}>
                    {/* ── Darstellung AN/AUS (global) ── */}
                    <div>
                        <label className="text-[11px] mb-1.5 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.list.main.onOffGlobal')}
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                            <div>
                                <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.list.main.textOn')}
                                </label>
                                <input
                                    className="w-full text-[10px] rounded px-2 py-1 focus:outline-none"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-primary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                    placeholder={t('toggle.onCaps')}
                                    value={opts.trueText ?? ''}
                                    onChange={(e) => setOpts({ trueText: e.target.value || undefined })}
                                />
                            </div>
                            <div>
                                <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.list.main.textOff')}
                                </label>
                                <input
                                    className="w-full text-[10px] rounded px-2 py-1 focus:outline-none"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-primary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                    placeholder={t('toggle.offCaps')}
                                    value={opts.falseText ?? ''}
                                    onChange={(e) => setOpts({ falseText: e.target.value || undefined })}
                                />
                            </div>
                            <ColorField
                                label={t('cfg.list.main.textColorOn')}
                                value={opts.activeColor}
                                fallback="#22c55e"
                                onChange={(v) => setOpts({ activeColor: v })}
                            />
                            <ColorField
                                label={t('cfg.list.main.textColorOff')}
                                value={opts.inactiveColor}
                                fallback="#94a3b8"
                                onChange={(v) => setOpts({ inactiveColor: v })}
                            />
                            <ColorField
                                label={t('cfg.list.main.bgOn')}
                                value={opts.activeBg}
                                fallback="#22c55e"
                                onChange={(v) => setOpts({ activeBg: v })}
                            />
                            <ColorField
                                label={t('cfg.list.main.bgOff')}
                                value={opts.inactiveBg}
                                fallback="#1f2937"
                                onChange={(v) => setOpts({ inactiveBg: v })}
                            />
                        </div>
                        <p className="text-[9px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.65 }}>
                            {t('cfg.list.main.onOffHint')}
                        </p>
                    </div>
                </SubGroup>
                <SubGroup title={t('cfg.list.main.thresholds')}>
                    {/* ── Farbschwellen (global) ── */}
                    <div>
                        <ColorThresholdsEditor
                            label={t('cfg.list.main.thresholdsGlobal')}
                            thresholds={opts.colorThresholds ?? []}
                            onChange={(next) => setOpts({ colorThresholds: next.length ? next : undefined })}
                        />
                        <p className="text-[9px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.65 }}>
                            {t('cfg.list.main.thresholdsHintStatic')}
                        </p>
                    </div>
                </SubGroup>
            </ConfigSection>

            {/* ── DatapointPicker (multi-select) ── */}
            {showPicker && (
                <DatapointPicker
                    currentValue=""
                    onSelect={(id, unit, name) => {
                        addEntry(id, name, unit);
                        setShowPicker(false);
                    }}
                    onClose={() => setShowPicker(false)}
                    multiSelect
                    onMultiSelect={(picks) => {
                        const newEntries = picks
                            .filter((p) => !!p.id && !entries.find((e) => e.id === p.id))
                            .map((p) => ({
                                id: p.id,
                                label: undefined,
                                unit: p.unit || undefined,
                                role: p.role,
                                writable: p.write !== false ? undefined : false,
                            }));
                        if (newEntries.length > 0) setOpts({ entries: [...entries, ...newEntries] });
                        setShowPicker(false);
                    }}
                />
            )}
        </>
    );
}
