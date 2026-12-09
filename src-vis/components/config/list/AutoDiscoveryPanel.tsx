import { useEffect } from 'react';
import { RefreshCw, Search, Check, X, ChevronDown, ChevronUp, Ban, Plus, PlusCircle } from 'lucide-react';
import { MultiSelect } from '../MultiSelect';
import { DatapointPicker } from '../DatapointPicker';
import type { AutoListOptions, DiscoveredDp } from '../../widgets/AutoListWidget';
import type { DpDiscovery } from '../../../hooks/useDpDiscovery';
import { useT, type TranslationKey } from '../../../i18n';

/** A preset chip: either a literal label (technical token) or a translation key + vars. */
type Preset = { label?: string; labelKey?: TranslationKey; vars?: Record<string, string>; value: string };

const PRESETS_ID: Preset[] = [
    { labelKey: 'cfg.list.discovery.endsWith', vars: { s: '.POWER' }, value: '/\\.POWER$/i' },
    { labelKey: 'cfg.list.discovery.endsWith', vars: { s: '.STATE' }, value: '/\\.STATE$/i' },
    { labelKey: 'cfg.list.discovery.endsWith', vars: { s: '.SET' }, value: '/\\.SET$/i' },
    { labelKey: 'cfg.list.discovery.contains', vars: { s: '.ENERGY' }, value: '/\\.ENERGY/i' },
    { labelKey: 'cfg.list.discovery.endsWith', vars: { s: '.ACTUAL' }, value: '/\\.ACTUAL$/i' },
];

const PRESETS_EXCLUDE: Preset[] = [
    { label: '.info.', value: '.info.' },
    { label: '.connection', value: '.connection' },
    { label: 'powerSave', value: '/powerSaveMode/i' },
    { label: 'powerFactor', value: '/powerFactor/i' },
    { label: '_REMOTE_', value: '_REMOTE_' },
    { labelKey: 'cfg.list.discovery.indicators', value: '/\\.indicator\\./i' },
];

function appendPattern(current: string, value: string): string {
    const trimmed = current.trim();
    return trimmed ? `${trimmed}, ${value}` : value;
}

function PresetChips({ presets, onAdd }: { presets: Preset[]; onAdd: (v: string) => void }) {
    const t = useT();
    return (
        <div className="flex flex-wrap gap-1 mt-1">
            {presets.map((p) => (
                <button
                    key={p.value}
                    type="button"
                    onClick={() => onAdd(p.value)}
                    title={p.value}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] hover:opacity-80 transition-opacity"
                    style={{ background: 'var(--app-border)', color: 'var(--text-secondary)' }}
                >
                    <PlusCircle size={8} />
                    {p.labelKey ? t(p.labelKey, p.vars) : p.label}
                </button>
            ))}
        </div>
    );
}

/**
 * "Suchen & Filter" tab of the datapoint dialog: which datapoints the dynamic list
 * pulls in. All state lives in the caller's useDpDiscovery hook so filter drafts and
 * search results survive closing the dialog - see the hook for why.
 */
export function AutoDiscoveryPanel({
    opts,
    onOptsChange,
    discovery,
    onApplied,
}: {
    opts: AutoListOptions;
    onOptsChange: (patch: Partial<AutoListOptions>) => void;
    discovery: DpDiscovery;
    /** Called after "Übernehmen" with the first newly added entry, if any. */
    onApplied?: (firstNewId?: string) => void;
}) {
    const t = useT();
    const {
        availRoles,
        availRooms,
        availFuncs,
        availEnums,
        availTypes,
        availAdapters,
        optLoading,
        ensureOptionsLoaded,
        selRoles,
        setSelRoles,
        selRooms,
        setSelRooms,
        selFuncs,
        setSelFuncs,
        selEnums,
        setSelEnums,
        selTypes,
        setSelTypes,
        selAdapters,
        setSelAdapters,
        idPat,
        setIdPat,
        excludePats,
        setExcludePats,
        excludeIds,
        setExcludeIds,
        showExcludePicker,
        setShowExcludePicker,
        results,
        selected,
        setSelected,
        loading,
        searched,
        showOthers,
        setShowOthers,
        resetSearch,
        search,
        toggle,
        canSearch,
    } = discovery;

    // The filter values need a full object scan; only pay for it once this tab exists.
    useEffect(() => {
        ensureOptionsLoaded();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const apply = () => onApplied?.(discovery.apply());

    // Only enum.rooms / enum.functions exist in this installation - the category filter
    // has nothing to offer and says so instead of standing there empty.
    const noCategories = !optLoading && availEnums.length === 0 && selEnums.length === 0;

    const iSty = {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
    } as React.CSSProperties;
    const iCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';

    return (
        <>
            {/* ── Filters ── */}
            <div className="grid grid-cols-2 gap-2">
                <MultiSelect
                    label="Adapter"
                    options={availAdapters}
                    selected={selAdapters}
                    onChange={(v) => {
                        setSelAdapters(v);
                        resetSearch();
                    }}
                    loading={optLoading}
                />
                <MultiSelect
                    label={t('autolist.roles')}
                    options={availRoles}
                    selected={selRoles}
                    onChange={(v) => {
                        setSelRoles(v);
                        resetSearch();
                    }}
                    loading={optLoading}
                />
                <MultiSelect
                    label={t('autolist.room')}
                    options={availRooms}
                    selected={selRooms}
                    onChange={(v) => {
                        setSelRooms(v);
                        resetSearch();
                    }}
                    loading={optLoading}
                />
                <MultiSelect
                    label={t('autolist.func')}
                    options={availFuncs}
                    selected={selFuncs}
                    onChange={(v) => {
                        setSelFuncs(v);
                        resetSearch();
                    }}
                    loading={optLoading}
                />
                {/* Always rendered, even with nothing to choose: hiding the field made
                    "where is it?" the first question instead of "why is it empty?". */}
                <div>
                    <MultiSelect
                        label={t('autolist.categories')}
                        options={availEnums.map((e) => ({
                            value: e.id,
                            label: e.label,
                            group: e.categoryLabel,
                        }))}
                        selected={selEnums}
                        onChange={(v) => {
                            setSelEnums(v);
                            resetSearch();
                        }}
                        loading={optLoading}
                        placeholder={noCategories ? t('autolist.categoriesNone') : undefined}
                    />
                    <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {noCategories ? t('autolist.categoriesNoneHint') : t('autolist.categoriesHint')}
                    </p>
                </div>
                <MultiSelect
                    label={t('cfg.list.discovery.types')}
                    options={availTypes}
                    selected={selTypes}
                    onChange={(v) => {
                        setSelTypes(v);
                        resetSearch();
                    }}
                    loading={optLoading}
                />
                <div className="col-span-2">
                    <label className="text-xs mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('autolist.idContains')} <span className="opacity-60">{t('cfg.list.discovery.commaOr')}</span>
                    </label>
                    <input
                        className={iCls}
                        style={iSty}
                        placeholder="shelly, /\.POWER$/i"
                        value={idPat}
                        onChange={(e) => {
                            setIdPat(e.target.value);
                            resetSearch();
                        }}
                        onKeyDown={(e) => e.key === 'Enter' && canSearch && search()}
                    />
                    <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.list.discovery.patternHintText')} <span className="font-mono">/regex/flags</span>{' '}
                        {t('cfg.list.discovery.patternHintPossible')}
                    </p>
                    <PresetChips
                        presets={PRESETS_ID}
                        onAdd={(v) => {
                            setIdPat((p) => appendPattern(p, v));
                            resetSearch();
                        }}
                    />
                </div>
            </div>

            {/* ── Exclude section ── */}
            <div className="space-y-2 pt-0.5">
                <div className="flex items-center gap-1.5">
                    <Ban size={10} style={{ color: 'var(--text-secondary)' }} />
                    <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.list.discovery.excludes')}
                    </span>
                </div>
                <div>
                    <label className="text-[10px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.list.discovery.excludePatterns')}{' '}
                        <span className="opacity-60">{t('cfg.list.discovery.commaSeparated')}</span>
                    </label>
                    <input
                        className={iCls}
                        style={iSty}
                        placeholder=".info., .connection, /powerSaveMode/i"
                        value={excludePats}
                        onChange={(e) => {
                            setExcludePats(e.target.value);
                            resetSearch();
                        }}
                    />
                    <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.list.discovery.patternHintText')} <span className="font-mono">/regex/flags</span>{' '}
                        {t('cfg.list.discovery.patternHintPossible')}
                    </p>
                    <PresetChips
                        presets={PRESETS_EXCLUDE}
                        onAdd={(v) => {
                            setExcludePats((p) => appendPattern(p, v));
                            resetSearch();
                        }}
                    />
                </div>
                <div>
                    <div className="flex items-center justify-between mb-1">
                        <label className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.list.discovery.excludeIds')}{' '}
                            {excludeIds.length > 0 && <span className="opacity-60">({excludeIds.length})</span>}
                        </label>
                        <button
                            type="button"
                            onClick={() => setShowExcludePicker(true)}
                            className="flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded hover:opacity-80"
                            style={{ background: 'var(--app-border)', color: 'var(--text-secondary)' }}
                        >
                            <Plus size={9} /> {t('fs.picker.select')}
                        </button>
                    </div>
                    {excludeIds.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                            {excludeIds.map((id) => (
                                <span
                                    key={id}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono"
                                    style={{
                                        background: 'color-mix(in srgb, #ef4444 12%, transparent)',
                                        color: '#ef4444',
                                        border: '1px solid color-mix(in srgb, #ef4444 30%, transparent)',
                                    }}
                                >
                                    <span className="max-w-[120px] truncate">{id.split('.').slice(-2).join('.')}</span>
                                    <button
                                        onClick={() => {
                                            setExcludeIds((prev) => prev.filter((x) => x !== id));
                                            resetSearch();
                                        }}
                                        className="hover:opacity-70 shrink-0"
                                    >
                                        <X size={8} />
                                    </button>
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            <button
                onClick={search}
                disabled={loading || !canSearch}
                className="w-full flex items-center justify-center gap-1.5 text-xs py-2 rounded-lg hover:opacity-80 disabled:opacity-40"
                style={{ background: 'var(--accent)', color: '#fff' }}
            >
                {loading ? <RefreshCw size={11} className="animate-spin" /> : <Search size={11} />}
                {t('autolist.search')}
            </button>

            {/* ── Search results ── */}
            {searched && results.length === 0 && (
                <p className="text-[11px] text-center py-2" style={{ color: 'var(--text-secondary)' }}>
                    {t('autolist.noneFound')}
                </p>
            )}
            {searched &&
                results.length > 0 &&
                (() => {
                    const relevant = results.filter((d) => d.isRelevant);
                    const others = results.filter((d) => !d.isRelevant);
                    const DpRow = ({ dp, dimmed }: { dp: DiscoveredDp; dimmed?: boolean }) => (
                        <label
                            key={dp.id}
                            className="flex items-center gap-2 px-2.5 py-2 rounded cursor-pointer hover:opacity-90"
                            style={{
                                background: selected.has(dp.id)
                                    ? 'color-mix(in srgb, var(--accent) 10%, transparent)'
                                    : 'transparent',
                                opacity: dimmed ? 0.55 : 1,
                            }}
                        >
                            <div
                                className="w-3.5 h-3.5 rounded shrink-0 flex items-center justify-center"
                                style={{ background: selected.has(dp.id) ? 'var(--accent)' : 'var(--app-border)' }}
                            >
                                {selected.has(dp.id) && <Check size={9} color="#fff" />}
                            </div>
                            <input
                                type="checkbox"
                                className="sr-only"
                                checked={selected.has(dp.id)}
                                onChange={() => toggle(dp.id)}
                            />
                            <div className="min-w-0 flex-1">
                                <div className="text-xs truncate" style={{ color: 'var(--text-primary)' }}>
                                    {dp.name}
                                    {dp.unit && (
                                        <span className="ml-1 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                            [{dp.unit}]
                                        </span>
                                    )}
                                </div>
                                <div
                                    className="text-[10px] truncate font-mono"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {dp.id}
                                    {dp.rooms.length > 0 ? ` · ${dp.rooms[0]}` : ''}
                                </div>
                            </div>
                        </label>
                    );
                    return (
                        <>
                            <div className="flex items-center justify-between">
                                <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('autolist.found', { count: results.length, selected: selected.size })}
                                </span>
                                <div className="flex gap-2">
                                    <button
                                        className="text-[10px] hover:opacity-70"
                                        style={{ color: 'var(--accent)' }}
                                        onClick={() => {
                                            setSelected(new Set(results.map((d) => d.id)));
                                            setShowOthers(true);
                                        }}
                                    >
                                        {t('common.all')}
                                    </button>
                                    <button
                                        className="text-[10px] hover:opacity-70"
                                        style={{ color: 'var(--text-secondary)' }}
                                        onClick={() => setSelected(new Set())}
                                    >
                                        {t('common.none')}
                                    </button>
                                </div>
                            </div>
                            <div className="aura-scroll space-y-0.5 max-h-56 overflow-y-auto -mx-1 px-1">
                                {relevant.map((dp) => (
                                    <DpRow key={dp.id} dp={dp} />
                                ))}
                                {others.length > 0 && (
                                    <>
                                        <button
                                            onClick={() => setShowOthers((v) => !v)}
                                            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded text-[10px] hover:opacity-80 transition-opacity mt-1"
                                            style={{ background: 'var(--app-border)', color: 'var(--text-secondary)' }}
                                        >
                                            {showOthers ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                                            <span>{t('cfg.list.discovery.moreDps', { count: others.length })}</span>
                                        </button>
                                        {showOthers && others.map((dp) => <DpRow key={dp.id} dp={dp} dimmed />)}
                                    </>
                                )}
                            </div>
                            <button
                                onClick={apply}
                                disabled={selected.size === 0}
                                className="w-full flex items-center justify-center gap-1.5 text-xs py-2 rounded-lg hover:opacity-80 disabled:opacity-40"
                                style={{ background: 'var(--accent-green)', color: '#fff' }}
                            >
                                <Check size={11} /> {t('autolist.apply', { count: selected.size })}
                            </button>
                        </>
                    );
                })()}
            {/* ── Auto-sync: how the filters keep pulling datapoints in ── */}
            <div style={{ height: 1, background: 'var(--app-border)' }} />
            <div className="flex items-end gap-3">
                <div className="flex-1 min-w-0">
                    <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('autolist.syncMin')}
                    </label>
                    <input
                        type="number"
                        min={1}
                        className={iCls}
                        style={iSty}
                        value={opts.syncIntervalMin ?? 5}
                        onChange={(e) => onOptsChange({ syncIntervalMin: Number(e.target.value) })}
                    />
                </div>
                <div className="flex-1 flex items-center justify-between gap-2 pb-2">
                    <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.list.discovery.onlyRelevant')}
                    </label>
                    <button
                        onClick={() => onOptsChange({ filterRelevant: !(opts.filterRelevant ?? true) })}
                        className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                        style={{ background: (opts.filterRelevant ?? true) ? 'var(--accent)' : 'var(--app-border)' }}
                    >
                        <span
                            className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                            style={{ left: (opts.filterRelevant ?? true) ? '18px' : '2px' }}
                        />
                    </button>
                </div>
            </div>
            <div className="flex items-center justify-between gap-2">
                <label
                    className="text-[11px]"
                    style={{ color: 'var(--text-secondary)' }}
                    title={t('cfg.list.discovery.syncRemoveHint')}
                >
                    {t('cfg.list.discovery.syncRemove')}
                </label>
                <button
                    onClick={() => onOptsChange({ syncRemove: !opts.syncRemove })}
                    className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                    style={{ background: opts.syncRemove ? 'var(--accent)' : 'var(--app-border)' }}
                >
                    <span
                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                        style={{ left: opts.syncRemove ? '18px' : '2px' }}
                    />
                </button>
            </div>

            {/* ── DatapointPicker for exclude blacklist ── */}
            {showExcludePicker && (
                <DatapointPicker
                    currentValue=""
                    onSelect={() => setShowExcludePicker(false)}
                    onClose={() => setShowExcludePicker(false)}
                    multiSelect
                    onMultiSelect={(picks) => {
                        setExcludeIds((prev) => {
                            const next = new Set(prev);
                            picks.forEach((p) => next.add(p.id));
                            return [...next];
                        });
                        resetSearch();
                        setShowExcludePicker(false);
                    }}
                />
            )}
        </>
    );
}
