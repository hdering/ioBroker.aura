import { useState, useEffect, useMemo } from 'react';
import { Plus } from 'lucide-react';
import { ValueFormatRow } from './ValueFormatRow';
import { ValueTransformFields } from './ValueTransformFields';
import { ColorThresholdsEditor } from './ColorThresholdsEditor';
import type { WidgetConfig } from '../../types';
import type { AutoListOptions, AutoListEntry } from '../widgets/AutoListWidget';
import { useT } from '../../i18n';
import { ensureDatapointCache } from '../../hooks/useDatapointList';
import { applyDpNameFilter } from '../../utils/dpNameFilter';
import type { NameSource } from '../../utils/nameFilter';
import { NameDisplayFields } from './NameDisplayFields';
import { RowConditionsPanel } from './list/RowConditionsPanel';
import { ListSortSection } from './list/ListSortSection';
import { AutoEntryDetail } from './list/AutoEntryDetail';
import { AutoDiscoveryPanel } from './list/AutoDiscoveryPanel';
import { SubDpTemplatePanel } from './list/SubDpTemplatePanel';
import { ListIconPanel } from './list/ListIconPanel';
import { ListDisplayPanel } from './list/ListDisplayPanel';
import { DatapointManagerField } from './list/DatapointManagerField';
import { ListFilterSection } from './list/ListFilterSection';
import { PublishSection } from './list/PublishSection';
import type { EditorFilterRow } from './list/ListFilterEditor';
import { resolveSubDpTemplate } from '../../utils/subDpTemplate';
import { isStampSub } from '../../utils/subDpStamp';
import { useDpDiscovery } from '../../hooks/useDpDiscovery';
import { RowClickSection } from './RowClickSection';
import { ColorField } from './list/listFieldUi';
import { ConfigSection, SubGroup } from './ConfigSection';
import { ListDensityField } from './ListDensityField';
import { ListFontSizeFields } from './ListFontSizeFields';
import { ToggleRow } from './VisibleFieldsSection';
import { VisibleFieldsSection, type VisibleField } from './VisibleFieldsSection';
import { IconPickerModal } from './IconPickerModal';
import { lucidePascalToIconify } from '../../utils/iconifyLoader';
import type { ListStat } from '../../utils/listStats';
import { AuraIcon } from '../common/AuraIcon';
import { LastChangeSourcePicker } from './LastChangeSourcePicker';

function toIconifyId(name: string): string {
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

// ── Per-entry config row ───────────────────────────────────────────────────────

// ── Main config panel ──────────────────────────────────────────────────────────

interface Props {
    config: WidgetConfig;
    onConfigChange: (config: WidgetConfig) => void;
}

export function AutoListConfig({ config, onConfigChange }: Props) {
    const t = useT();
    const opts = (config.options ?? { entries: [] }) as unknown as AutoListOptions;

    const [statIconPicker, setStatIconPicker] = useState<ListStat | null>(null);
    const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({});

    useEffect(() => {
        ensureDatapointCache().then((cache) => {
            const map: Record<string, string> = {};
            for (const e of cache) map[e.id] = e.name;
            setResolvedNames(map);
        });
    }, []);

    const setOpts = (patch: Partial<AutoListOptions>) => {
        onConfigChange({ ...config, options: { ...opts, ...patch } });
    };

    // Datapoint search state. Owned here, not by the dialog, so filter drafts and
    // results survive closing it - and so the uncached filter-option scan runs once.
    const discovery = useDpDiscovery(opts, setOpts);

    const iSty = {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
    } as React.CSSProperties;
    const iCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';

    // Name-filter preview examples — built exactly like AutoListWidget's getLabel, so the
    // preview in the sub-editor matches what the widget will render.
    const nameEntries = opts.entries ?? [];
    const nameEntryKey = nameEntries.map((e) => `${e.id}|${e.label ?? ''}`).join(',');
    const nameSamples: NameSource[] = useMemo(
        () =>
            nameEntries.slice(0, 6).map((e) => ({
                id: e.id,
                name: applyDpNameFilter(e.label || resolvedNames[e.id] || e.id.split('.').pop() || e.id),
                room: e.rooms?.[0],
            })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [nameEntryKey, resolvedNames],
    );

    // What the filter editor evaluates against: every entry with the second-line
    // datapoints it actually gets — its own list, or the list-wide template resolved
    // for that row (same precedence as AutoListWidget).
    const ownSubDpKey = nameEntries
        .map((e) => (e.subDps ?? []).map((s) => `${s?.id}|${s?.label ?? ''}`).join('+'))
        .join(',');
    const filterRows = useMemo<EditorFilterRow[]>(
        () =>
            nameEntries.map((e) => {
                // Same "own" rule as ownSubDps in the widget: a timestamp slot counts
                // even without an id. Filters still only see real datapoints.
                const own = (e.subDps ?? []).filter((s) => !!s?.id || isStampSub(s));
                const subs = own.length ? own : resolveSubDpTemplate(opts.subDpTemplate, e.id);
                return {
                    id: e.id,
                    label: e.label || resolvedNames[e.id] || e.id.split('.').pop() || e.id,
                    subs: subs.filter((s) => !!s.id).map((s) => ({ id: s.id, label: s.label })),
                };
            }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [nameEntryKey, ownSubDpKey, opts.subDpTemplate, resolvedNames],
    );

    const removeEntry = (id: string) => discovery.removeEntries([id]);

    const updateEntry = (id: string, patch: Partial<AutoListEntry>) =>
        setOpts({ entries: (opts.entries ?? []).map((e) => (e.id === id ? { ...e, ...patch } : e)) });

    // Sichtbare Felder first: the list shows these parts of itself or not.
    const visibleFields: VisibleField[] = [
        {
            key: 'showMore',
            label: t('cfg.list.main.showMore'),
            hint: t('cfg.list.main.showMoreHint'),
            hidden: !opts.maxRows,
        },
        { key: 'showCount', label: t('widgetLayouts.count') },
        { key: 'showRoom', label: t('autolist.room'), def: false },
        { key: 'showId', label: t('cfg.list.main.showId'), def: false },
        { key: 'showDividers', label: t('cfg.list.main.showDividers') },
        {
            key: 'showEntryLastChange',
            label: t('cfg.list.main.showEntryLastChange'),
            def: false,
            children: (
                <LastChangeSourcePicker
                    value={opts.entryLastChangeSource}
                    onChange={(next) => setOpts({ entryLastChangeSource: next })}
                />
            ),
        },
        { key: 'hideFilterButton', label: t('cfg.list.main.filterButton'), invert: true, def: true },
    ];

    return (
        <>
            <VisibleFieldsSection
                fields={visibleFields}
                values={opts as unknown as Record<string, unknown>}
                onChange={(p) => setOpts(p as Partial<AutoListOptions>)}
            />
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                <>
                    {/* -- Datapoints (own dialog) -- */}
                    <DatapointManagerField
                        title={t('echart.manageSeries')}
                        storageKey="aura-autolist-dp-modal"
                        count={(opts.entries ?? []).length}
                        hint={t('cfg.list.main.dpHintAuto')}
                        entries={opts.entries ?? []}
                        resolvedNames={resolvedNames}
                        entriesTabIndex={3}
                        onRemove={removeEntry}
                        onRemoveAll={discovery.removeAllEntries}
                        emptyState={t('cfg.list.main.emptyAuto')}
                        renderDetail={(id) => (
                            <AutoEntryDetail
                                entry={(opts.entries ?? []).find((e) => e.id === id)!}
                                listConfig={config}
                                onUpdate={(patch) => updateEntry(id, patch)}
                            />
                        )}
                        tabs={[
                            {
                                key: 'discovery',
                                label: t('cfg.list.main.tabDiscovery'),
                                node: (api) => (
                                    <AutoDiscoveryPanel
                                        opts={opts}
                                        onOptsChange={setOpts}
                                        discovery={discovery}
                                        onApplied={(firstNewId) => {
                                            if (firstNewId) api.select(firstNewId);
                                            api.goToEntries();
                                        }}
                                    />
                                ),
                            },
                            {
                                key: 'icon',
                                label: t('layouts.field.icon'),
                                node: (
                                    <ListIconPanel opts={opts} onOptsChange={setOpts} resolvedNames={resolvedNames} />
                                ),
                            },
                            {
                                key: 'display',
                                label: t('cfg.list.main.tabDisplay'),
                                node: (
                                    <ListDisplayPanel
                                        opts={opts}
                                        onOptsChange={setOpts}
                                        resolvedNames={resolvedNames}
                                    />
                                ),
                            },
                            {
                                key: 'rowconds',
                                label: t('wf.edit.conditions'),
                                node: (
                                    <RowConditionsPanel
                                        rules={opts.rowConditions}
                                        sampleDp={(opts.entries ?? []).find((e) => !!e.id)?.id}
                                        onChange={(next) => setOpts({ rowConditions: next.length ? next : undefined })}
                                    />
                                ),
                            },
                            {
                                key: 'subline',
                                label: t('cfg.list.main.tabSubline'),
                                node: (
                                    <SubDpTemplatePanel
                                        opts={opts}
                                        onOptsChange={setOpts}
                                        resolvedNames={resolvedNames}
                                    />
                                ),
                            },
                            {
                                key: 'rowclick',
                                label: t('cfg.list.main.tabRowClick'),
                                node: (
                                    <RowClickSection
                                        config={config}
                                        opts={opts}
                                        onChange={setOpts}
                                        entries={opts.entries ?? []}
                                    />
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
                                        sampleTotal={(opts.entries ?? []).length}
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
                    <ValueFormatRow decimals={opts.decimals} numberFormat={opts.numberFormat} onChange={setOpts} />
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
                            dpId={opts.entries?.[0]?.id}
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
                        storageKey="aura-autolist-filter-modal"
                    />
                    {/* Devices that are gone (#925) - before every other filter. */}
                    <ToggleRow
                        visKey="hideUnreachable"
                        label={t('cfg.list.main.hideUnreachable')}
                        hint={t('cfg.list.main.hideUnreachableHint')}
                        on={opts.hideUnreachable === true}
                        onChange={(v) => setOpts({ hideUnreachable: v || undefined })}
                    />
                    <ToggleRow
                        visKey="hideAliasWithoutTarget"
                        label={t('cfg.list.main.hideAliasNoTarget')}
                        hint={t('cfg.list.main.hideAliasNoTargetHint')}
                        on={opts.hideAliasWithoutTarget === true}
                        onChange={(v) => setOpts({ hideAliasWithoutTarget: v || undefined })}
                    />
                    {/* ── Sortierung (eigener Dialog) ── */}
                    <ListSortSection
                        opts={opts}
                        setOpts={setOpts}
                        rows={filterRows}
                        storageKey="aura-autolist-sort-modal"
                    />
                </SubGroup>
                <SubGroup title={t('cfg.list.main.publish')}>
                    <PublishSection widgetId={config.id} opts={opts} setOpts={setOpts} kind="autolist" />
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                <SubGroup title={t('cfg.list.main.tabDisplay')}>
                    <div>
                        <label className="text-[11px] block mb-1" style={{ color: 'var(--text-secondary)' }}>
                            {t('autolist.maxRows')}
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            value={opts.maxRows ?? 0}
                            onChange={(e) => setOpts({ maxRows: Number(e.target.value) || undefined })}
                            className="w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none"
                            style={{
                                background: 'var(--app-bg)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--app-border)',
                            }}
                        />
                        <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.8 }}>
                            {t('autolist.maxRowsHint')}
                        </p>
                    </div>
                    <div>
                        <div className="flex items-center justify-between">
                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.list.main.groupByRoom')}
                            </label>
                            <button
                                onClick={() => setOpts({ groupByRoom: !(opts.groupByRoom ?? false) })}
                                className="relative w-9 h-5 rounded-full transition-colors"
                                style={{
                                    background: (opts.groupByRoom ?? false) ? 'var(--accent)' : 'var(--app-border)',
                                }}
                            >
                                <span
                                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                                    style={{ left: (opts.groupByRoom ?? false) ? '18px' : '2px' }}
                                />
                            </button>
                        </div>
                        {opts.groupByRoom && (
                            <div className="mt-1.5">
                                <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.list.main.noRoomHeading')}
                                </label>
                                <input
                                    className="w-full text-[10px] rounded px-2 py-1 focus:outline-none"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-primary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                    placeholder={t('cfg.list.main.noRoom')}
                                    value={opts.noRoomLabel ?? ''}
                                    onChange={(e) => setOpts({ noRoomLabel: e.target.value || undefined })}
                                />
                                <p
                                    className="text-[9px] mt-0.5"
                                    style={{ color: 'var(--text-secondary)', opacity: 0.65 }}
                                >
                                    {t('cfg.list.main.groupByRoomHint')}
                                </p>
                                <div className="mt-2">
                                    <label
                                        className="text-[9px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('cfg.list.main.headingFontSize')}
                                    </label>
                                    <input
                                        type="number"
                                        min={8}
                                        max={32}
                                        className="w-full text-[10px] rounded px-2 py-1 focus:outline-none tabular-nums"
                                        style={{
                                            background: 'var(--app-bg)',
                                            color: 'var(--text-primary)',
                                            border: '1px solid var(--app-border)',
                                        }}
                                        placeholder="10"
                                        value={opts.roomHeaderFontSize ?? ''}
                                        onChange={(e) => {
                                            const n = parseInt(e.target.value, 10);
                                            setOpts({ roomHeaderFontSize: isFinite(n) && n > 0 ? n : undefined });
                                        }}
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-1.5 mt-1.5">
                                    <ColorField
                                        label={t('cfg.list.main.headingColor')}
                                        value={opts.roomHeaderColor}
                                        fallback="#94a3b8"
                                        onChange={(v) => setOpts({ roomHeaderColor: v })}
                                    />
                                    <ColorField
                                        label={t('cfg.list.main.headingBg')}
                                        value={opts.roomHeaderBg}
                                        fallback="#1f2937"
                                        onChange={(v) => setOpts({ roomHeaderBg: v })}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                    <ListDensityField
                        layout={config.layout}
                        value={opts.rowDensity}
                        onChange={(v) => setOpts({ rowDensity: v })}
                    />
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
                    {/* ── Layout: Karte – Kartenbreite ── */}
                    {config.layout === 'card' && (
                        <div>
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.list.main.cardMinWidth')}
                            </label>
                            <input
                                type="number"
                                min={60}
                                max={400}
                                step={10}
                                className={iCls}
                                style={iSty}
                                value={opts.cardMinWidth ?? 90}
                                onChange={(e) => setOpts({ cardMinWidth: Number(e.target.value) || undefined })}
                            />
                            <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.list.main.cardMinWidthHint')}
                            </p>
                        </div>
                    )}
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
                            {t('cfg.list.main.thresholdsHintAuto')}
                        </p>
                    </div>
                </SubGroup>
            </ConfigSection>
        </>
    );
}
