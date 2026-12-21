import { useState } from 'react';
import { ChevronRight, Database, Plus, Trash2, MapPin } from 'lucide-react';
import { ConfigSection, SubGroup } from './ConfigSection';
import { useT, type TranslationKey } from '../../i18n';
import { VisibleFieldsSection, type VisibleField } from './VisibleFieldsSection';
import { ColorPicker } from '../common/ColorPicker';
import { Unavailable } from './Unavailable';
import { RangeChipsEditor } from './RangeChipsEditor';
import { ChartNavSettings, PLAIN_NAV_KEYS } from './chart/ChartNavSettings';
import type { WidgetConfig } from '../../types';
import { MAX_MAP_ZOOM } from '../../utils/mapZoom';
import type {
    MapMarker,
    MapMarkerMode,
    MapStyle,
    MapQuickView,
    MapChipsPosition,
    MapChipsCorner,
    MapLine,
    MapLineSource,
    MapLineInfoMode,
} from '../widgets/MapWidget';
import type { RouteProfile } from '../../utils/mapTrack';

const MAP_STYLES: { value: MapStyle; labelKey: TranslationKey }[] = [
    { value: 'standard', labelKey: 'map.style.standard' },
    { value: 'satellite', labelKey: 'map.style.satellite' },
    { value: 'terrain', labelKey: 'cfg.map.style.terrain' },
    { value: 'custom', labelKey: 'cfg.map.style.custom' },
];

/** Placeholders a tile URL template needs, so missing ones can be pointed out. */
const TILE_PLACEHOLDERS = ['{z}', '{x}', '{y}'];

interface Props {
    config: WidgetConfig;
    onConfigChange: (config: WidgetConfig) => void;
    /** Opens the shared datapoint picker for a marker's lat/lon/json field. */
    onPickMarkerDp: (idx: number, field: 'jsonDp' | 'latDp' | 'lonDp') => void;
    /** Opens the shared datapoint picker for a quick-access chip's lat/lon/json field. */
    onPickQuickViewDp: (idx: number, field: 'jsonDp' | 'latDp' | 'lonDp') => void;
    /** Opens the shared datapoint picker for a line's datapoint (or its lat/lon DP, #1121). */
    onPickLineDp: (idx: number, field?: 'dp' | 'latDp' | 'lonDp') => void;
}

/** History line on separate latitude/longitude DPs (#1121) — also while one of them is still empty. */
const lineSplit = (l: MapLine) => l.latDp !== undefined || l.lonDp !== undefined;

const LINE_SOURCES: { value: MapLineSource; labelKey: TranslationKey }[] = [
    { value: 'route', labelKey: 'cfg.map.line.route' },
    { value: 'json', labelKey: 'cfg.map.line.json' },
    { value: 'history', labelKey: 'cfg.map.line.history' },
];

const ROUTE_PROFILES: { value: RouteProfile; labelKey: TranslationKey }[] = [
    { value: 'car', labelKey: 'cfg.map.profile.car' },
    { value: 'bike', labelKey: 'cfg.map.profile.bike' },
    { value: 'foot', labelKey: 'cfg.map.profile.foot' },
];

const iCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const iSty: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const lblCls = 'text-[11px] mb-1 block';
const lblSty: React.CSSProperties = { color: 'var(--text-secondary)' };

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

const CORNER_LABELS: { value: MapChipsCorner; labelKey: TranslationKey }[] = [
    { value: 'top-left', labelKey: 'cfg.map.corner.topLeft' },
    { value: 'top-right', labelKey: 'cfg.map.corner.topRight' },
    { value: 'bottom-left', labelKey: 'cfg.map.corner.bottomLeft' },
    { value: 'bottom-right', labelKey: 'cfg.map.corner.bottomRight' },
];

const MODE_LABELS: { value: MapMarkerMode; labelKey: TranslationKey }[] = [
    { value: 'json', labelKey: 'cfg.map.mode.json' },
    { value: 'latlon', labelKey: 'cfg.map.mode.latlon' },
    { value: 'static', labelKey: 'cfg.map.mode.static' },
    { value: 'address', labelKey: 'cfg.map.mode.address' },
];

function genId(): string {
    return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function DpField({
    value,
    placeholder,
    onChange,
    onPick,
}: {
    value: string;
    placeholder: string;
    onChange: (v: string) => void;
    onPick: () => void;
}) {
    const t = useT();
    return (
        <div className="flex gap-1">
            <input
                type="text"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                className={`${iCls} flex-1 font-mono min-w-0`}
                style={iSty}
            />
            <button
                type="button"
                onClick={onPick}
                className="px-2 rounded-lg hover:opacity-80 shrink-0"
                style={{
                    background: 'var(--app-bg)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--app-border)',
                }}
                title={t('wf.edit.fromIoBroker')}
            >
                <Database size={13} />
            </button>
        </div>
    );
}

export function MapConfig({ config, onConfigChange, onPickMarkerDp, onPickQuickViewDp, onPickLineDp }: Props) {
    const t = useT();
    const o = config.options ?? {};
    const markers: MapMarker[] = Array.isArray(o.markers) ? (o.markers as MapMarker[]) : [];

    const set = (patch: Record<string, unknown>) => onConfigChange({ ...config, options: { ...o, ...patch } });

    // Marker, line and chip cards fold down to their header row. Entries start folded so a
    // long list stays scannable; a freshly added one opens, because it still needs filling in.
    const [openItems, setOpenItems] = useState<Set<string>>(() => new Set());
    const isItemOpen = (id: string) => openItems.has(id);
    const toggleItem = (id: string) =>
        setOpenItems((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    const openItem = (id: string) => {
        setOpenItems((prev) => new Set(prev).add(id));
        return id;
    };
    const setMarkers = (next: MapMarker[]) => set({ markers: next });
    const patchMarker = (idx: number, patch: Partial<MapMarker>) =>
        setMarkers(markers.map((m, i) => (i === idx ? { ...m, ...patch } : m)));

    const addMarker = () =>
        setMarkers([...markers, { id: openItem(genId()), mode: 'latlon', label: '', emoji: '📍', color: '#2563eb' }]);
    const removeMarker = (idx: number) => {
        const removed = markers[idx];
        const next = markers.filter((_, i) => i !== idx);
        const patch: Record<string, unknown> = { markers: next };
        if (o.homeMarkerId === removed?.id) patch.homeMarkerId = undefined;
        set(patch);
    };

    const followMarkers = (o.followMarkers as boolean) ?? true;

    const quickViews: MapQuickView[] = Array.isArray(o.quickViews) ? (o.quickViews as MapQuickView[]) : [];
    const chipsPosition: MapChipsPosition = o.chipsPosition === 'below' ? 'below' : 'overlay';
    const chipsCorner: MapChipsCorner = (o.chipsCorner as MapChipsCorner) || 'top-right';
    const setQuickViews = (next: MapQuickView[]) => set({ quickViews: next });
    const patchQuickView = (idx: number, patch: Partial<MapQuickView>) =>
        setQuickViews(quickViews.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
    const addQuickView = () =>
        setQuickViews([
            ...quickViews,
            { id: openItem(genId()), mode: 'static', label: '', emoji: '📍', color: '#2563eb' },
        ]);
    const removeQuickView = (idx: number) => setQuickViews(quickViews.filter((_, i) => i !== idx));

    const lines: MapLine[] = Array.isArray(o.lines) ? (o.lines as MapLine[]) : [];
    const setLines = (next: MapLine[]) => set({ lines: next.length ? next : undefined });
    const patchLine = (idx: number, patch: Partial<MapLine>) =>
        setLines(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
    const addLine = () =>
        setLines([
            ...lines,
            {
                id: openItem(genId()),
                source: 'route',
                fromMarkerId: markers[0]?.id,
                toMarkerId: markers[1]?.id,
            },
        ]);
    const removeLine = (idx: number) => setLines(lines.filter((_, i) => i !== idx));
    const lineInfo: MapLineInfoMode = (o.lineInfo as MapLineInfoMode | undefined) ?? 'bottom-left';
    const numOrUndef = (v: string) => (v === '' ? undefined : Number(v));

    // Runtime map-type switcher. An empty `styleChoices` means "offer all types",
    // which is why the option is stored as undefined once nothing is picked.
    const styleChipsCorner: MapChipsCorner = (o.styleChipsCorner as MapChipsCorner) || 'top-left';
    const styleChoices: MapStyle[] = Array.isArray(o.styleChoices) ? (o.styleChoices as MapStyle[]) : [];
    // An own tile URL wins over mapStyle (older maps carry both), so it decides the type shown here.
    const tileUrl = typeof o.tileUrl === 'string' ? o.tileUrl : '';
    const isCustom = tileUrl.trim() !== '' || o.mapStyle === 'custom';
    const styleValue: MapStyle = isCustom ? 'custom' : ((o.mapStyle as MapStyle | undefined) ?? 'standard');
    // Picking a preset drops tileUrl (it would win otherwise); keep it for switching back.
    const [stashedTileUrl, setStashedTileUrl] = useState('');
    const pickStyle = (value: MapStyle) => {
        if (value === 'custom') {
            set({ mapStyle: 'custom', tileUrl: tileUrl || stashedTileUrl || undefined });
            return;
        }
        if (tileUrl) setStashedTileUrl(tileUrl);
        set({ mapStyle: value, tileUrl: undefined });
    };
    const missingPlaceholders = TILE_PLACEHOLDERS.filter((ph) => !tileUrl.includes(ph));
    const tileMax = Number.isFinite(o.tileMaxZoom) ? Math.min(MAX_MAP_ZOOM, o.tileMaxZoom as number) : MAX_MAP_ZOOM;
    const toggleStyleChoice = (value: MapStyle) => {
        const on = styleChoices.includes(value);
        // Rebuild from MAP_STYLES so the chips keep the preset order while toggling.
        const next = MAP_STYLES.map((s) => s.value).filter((s) => (s === value ? !on : styleChoices.includes(s)));
        set({ styleChoices: next.length ? next : undefined });
    };

    // Sichtbare Felder first; the switcher's and the distance's options sit under their switch.
    const visibleFields: VisibleField[] = [
        {
            key: 'showStyleChips',
            label: t('cfg.map.styleChips'),
            def: false,
            hint: t('cfg.map.styleChipsHint'),
            children: (
                <div className="mt-2 space-y-2">
                    <div>
                        <label className={lblCls} style={lblSty}>
                            {t('cfg.map.styleChipsCorner')}
                        </label>
                        <select
                            value={styleChipsCorner}
                            onChange={(e) => set({ styleChipsCorner: e.target.value as MapChipsCorner })}
                            className={iCls}
                            style={iSty}
                        >
                            {CORNER_LABELS.map((c) => (
                                <option key={c.value} value={c.value}>
                                    {t(c.labelKey)}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className={lblCls} style={lblSty}>
                            {t('cfg.map.styleChoices')}
                        </label>
                        <div className="flex flex-wrap gap-1">
                            {MAP_STYLES.filter((s) => s.value !== 'custom' || isCustom).map((s) => {
                                const on = styleChoices.includes(s.value);
                                return (
                                    <button
                                        key={s.value}
                                        type="button"
                                        onClick={() => toggleStyleChoice(s.value)}
                                        className="px-2 py-1 rounded-full text-[11px] hover:opacity-80"
                                        style={{
                                            background: on ? 'var(--accent)' : 'var(--app-bg)',
                                            color: on ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${on ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {t(s.labelKey)}
                                    </button>
                                );
                            })}
                        </div>
                        <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                            {t('cfg.map.styleChoicesHint')}
                        </p>
                    </div>
                </div>
            ),
        },
        {
            key: 'showDistance',
            label: t('cfg.map.distance'),
            def: false,
            children: (
                <div>
                    <label className={lblCls} style={lblSty}>
                        <MapPin size={11} className="inline mr-1" />
                        {t('cfg.map.homeMarker')}
                    </label>
                    <select
                        value={(o.homeMarkerId as string | undefined) ?? ''}
                        onChange={(e) => set({ homeMarkerId: e.target.value || undefined })}
                        className={iCls}
                        style={iSty}
                    >
                        <option value="">{t('cfg.map.homeMarkerNone')}</option>
                        {markers.map((m) => (
                            <option key={m.id} value={m.id}>
                                {m.label || m.id}
                            </option>
                        ))}
                    </select>
                </div>
            ),
        },
    ];

    return (
        <div className="space-y-2">
            <VisibleFieldsSection fields={visibleFields} values={o} onChange={set} />
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                <SubGroup
                    title={t('cfg.map.markers')}
                    count={String(markers.length)}
                    action={
                        <button
                            type="button"
                            onClick={addMarker}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] normal-case tracking-normal hover:opacity-80"
                            style={{ background: 'var(--accent)', color: '#fff' }}
                        >
                            <Plus size={12} /> {t('cfg.map.addMarker')}
                        </button>
                    }
                >
                    <div>
                        {markers.length === 0 && (
                            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                                {t('cfg.map.markersEmpty')}
                            </p>
                        )}

                        <div className="space-y-2">
                            {markers.map((m, idx) => (
                                <div
                                    key={m.id}
                                    className="rounded-lg p-2 space-y-2"
                                    style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                >
                                    <div className="flex gap-1 items-center">
                                        <button
                                            type="button"
                                            onClick={() => toggleItem(m.id)}
                                            className="p-1 rounded hover:opacity-80 shrink-0"
                                            style={{ color: 'var(--text-secondary)' }}
                                            title={
                                                isItemOpen(m.id) ? t('wf.collapse.collapse') : t('wf.collapse.expand')
                                            }
                                            aria-expanded={isItemOpen(m.id)}
                                            data-aura-map-item-toggle
                                        >
                                            <ChevronRight
                                                size={14}
                                                className="transition-transform"
                                                style={{ transform: isItemOpen(m.id) ? 'rotate(90deg)' : undefined }}
                                            />
                                        </button>
                                        <input
                                            type="text"
                                            value={m.label ?? ''}
                                            onChange={(e) => patchMarker(idx, { label: e.target.value })}
                                            placeholder={t('cfg.map.markerLabelPh')}
                                            className={`${iCls} flex-1 min-w-0`}
                                            style={iSty}
                                        />
                                        <input
                                            type="text"
                                            value={m.emoji ?? ''}
                                            onChange={(e) => patchMarker(idx, { emoji: e.target.value })}
                                            placeholder="📍"
                                            className="w-10 text-center text-base rounded-lg px-1 py-1 focus:outline-none"
                                            style={iSty}
                                            title={t('cfg.map.emoji')}
                                        />
                                        <ColorPicker
                                            value={m.color ?? '#2563eb'}
                                            onChange={(v) => patchMarker(idx, { color: v })}
                                            className="w-8 h-8 rounded-lg cursor-pointer shrink-0"
                                            style={{
                                                background: 'var(--app-bg)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                            title={t('wf.edit.header.color')}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => removeMarker(idx)}
                                            className="p-1.5 rounded-lg hover:opacity-80 shrink-0"
                                            style={{ color: 'var(--danger, #ef4444)' }}
                                            title={t('cfg.map.removeMarker')}
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>

                                    {isItemOpen(m.id) && (
                                        <>
                                            <select
                                                value={m.mode}
                                                onChange={(e) =>
                                                    patchMarker(idx, { mode: e.target.value as MapMarkerMode })
                                                }
                                                className={iCls}
                                                style={iSty}
                                            >
                                                {MODE_LABELS.map((opt) => (
                                                    <option key={opt.value} value={opt.value}>
                                                        {t(opt.labelKey)}
                                                    </option>
                                                ))}
                                            </select>

                                            {m.mode === 'json' && (
                                                <>
                                                    <DpField
                                                        value={m.jsonDp ?? ''}
                                                        placeholder={t('cfg.map.egPh', { v: 'tr-064.0.location' })}
                                                        onChange={(v) => patchMarker(idx, { jsonDp: v || undefined })}
                                                        onPick={() => onPickMarkerDp(idx, 'jsonDp')}
                                                    />
                                                    <p
                                                        className="text-[10px]"
                                                        style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                                                    >
                                                        {t('cfg.map.jsonHintA')} {'{ "lat": 52.5, "lon": 13.4 }'}{' '}
                                                        {t('cfg.map.jsonHintB')}
                                                    </p>
                                                </>
                                            )}

                                            {m.mode === 'latlon' && (
                                                <div className="grid grid-cols-1 gap-1">
                                                    <DpField
                                                        value={m.latDp ?? ''}
                                                        placeholder={t('cfg.map.latDpPh')}
                                                        onChange={(v) => patchMarker(idx, { latDp: v || undefined })}
                                                        onPick={() => onPickMarkerDp(idx, 'latDp')}
                                                    />
                                                    <DpField
                                                        value={m.lonDp ?? ''}
                                                        placeholder={t('cfg.map.lonDpPh')}
                                                        onChange={(v) => patchMarker(idx, { lonDp: v || undefined })}
                                                        onPick={() => onPickMarkerDp(idx, 'lonDp')}
                                                    />
                                                </div>
                                            )}

                                            {m.mode === 'address' && (
                                                <>
                                                    <input
                                                        type="text"
                                                        value={m.address ?? ''}
                                                        onChange={(e) =>
                                                            patchMarker(idx, { address: e.target.value || undefined })
                                                        }
                                                        placeholder={t('cfg.map.addressPh')}
                                                        className={iCls}
                                                        style={iSty}
                                                    />
                                                    <p
                                                        className="text-[10px]"
                                                        style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                                                    >
                                                        {t('cfg.map.addressHint')}
                                                    </p>
                                                </>
                                            )}

                                            {m.mode === 'static' && (
                                                <div className="grid grid-cols-2 gap-1">
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={m.lat ?? ''}
                                                        onChange={(e) =>
                                                            patchMarker(idx, {
                                                                lat:
                                                                    e.target.value === ''
                                                                        ? undefined
                                                                        : Number(e.target.value),
                                                            })
                                                        }
                                                        placeholder={t('cfg.map.latPh')}
                                                        className={iCls}
                                                        style={iSty}
                                                    />
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={m.lon ?? ''}
                                                        onChange={(e) =>
                                                            patchMarker(idx, {
                                                                lon:
                                                                    e.target.value === ''
                                                                        ? undefined
                                                                        : Number(e.target.value),
                                                            })
                                                        }
                                                        placeholder={t('cfg.map.lonPh')}
                                                        className={iCls}
                                                        style={iSty}
                                                    />
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </SubGroup>
                <SubGroup
                    title={t('cfg.map.lines')}
                    count={String(lines.length)}
                    action={
                        <button
                            type="button"
                            onClick={addLine}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] normal-case tracking-normal hover:opacity-80"
                            style={{ background: 'var(--accent)', color: '#fff' }}
                            data-aura-map-add-line
                        >
                            <Plus size={12} /> {t('cfg.map.addLine')}
                        </button>
                    }
                >
                    <div>
                        {lines.length === 0 ? (
                            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                                {t('cfg.map.linesEmpty')}
                            </p>
                        ) : (
                            <>
                                <div className="mb-2">
                                    <label className={lblCls} style={lblSty}>
                                        {t('cfg.map.lineInfo')}
                                    </label>
                                    <select
                                        value={lineInfo}
                                        onChange={(e) =>
                                            set({
                                                lineInfo:
                                                    e.target.value === 'bottom-left'
                                                        ? undefined
                                                        : (e.target.value as MapLineInfoMode),
                                            })
                                        }
                                        className={iCls}
                                        style={iSty}
                                    >
                                        {CORNER_LABELS.map((c) => (
                                            <option key={c.value} value={c.value}>
                                                {t(c.labelKey)}
                                            </option>
                                        ))}
                                        <option value="off">{t('cfg.map.lineInfoOff')}</option>
                                    </select>
                                </div>

                                <div className="mb-2 space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <label className="text-[11px]" style={lblSty}>
                                            {t('cfg.map.lineChips')}
                                        </label>
                                        <Toggle
                                            value={o.lineChips === true}
                                            onToggle={() => set({ lineChips: o.lineChips === true ? undefined : true })}
                                        />
                                    </div>
                                    {o.lineChips === true && (
                                        <div className="flex items-center justify-between gap-2 pl-3">
                                            <label className="text-[11px]" style={lblSty}>
                                                {t('cfg.map.lineChipsMulti')}
                                            </label>
                                            <Toggle
                                                value={o.lineChipsMulti === true}
                                                onToggle={() =>
                                                    set({
                                                        lineChipsMulti: o.lineChipsMulti === true ? undefined : true,
                                                    })
                                                }
                                            />
                                        </div>
                                    )}
                                    <div className="flex items-center justify-between gap-2">
                                        <label className="text-[11px]" style={lblSty}>
                                            {t('cfg.map.timeline')}
                                        </label>
                                        <Toggle
                                            value={o.timeline === true}
                                            onToggle={() => set({ timeline: o.timeline === true ? undefined : true })}
                                        />
                                    </div>
                                    {o.timeline === true && (
                                        <>
                                            <div className="grid grid-cols-2 gap-1 pl-3">
                                                <div>
                                                    <label className={lblCls} style={lblSty}>
                                                        {t('cfg.map.stayRadius')}
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={10}
                                                        value={(o.stayRadius as number | undefined) ?? ''}
                                                        onChange={(e) =>
                                                            set({ stayRadius: numOrUndef(e.target.value) })
                                                        }
                                                        placeholder="100"
                                                        className={iCls}
                                                        style={iSty}
                                                    />
                                                </div>
                                                <div>
                                                    <label className={lblCls} style={lblSty}>
                                                        {t('cfg.map.stayMinutes')}
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        value={(o.stayMinutes as number | undefined) ?? ''}
                                                        onChange={(e) =>
                                                            set({ stayMinutes: numOrUndef(e.target.value) })
                                                        }
                                                        placeholder="10"
                                                        className={iCls}
                                                        style={iSty}
                                                    />
                                                </div>
                                            </div>
                                            <p
                                                className="text-[10px] pl-3"
                                                style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                                            >
                                                {t('cfg.map.timelineHint')}
                                            </p>
                                        </>
                                    )}
                                </div>

                                <div className="space-y-2">
                                    {lines.map((l, idx) => (
                                        <div
                                            key={l.id}
                                            className="rounded-lg p-2 space-y-2"
                                            style={{
                                                background: 'var(--app-bg)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                        >
                                            <div className="flex gap-1 items-center">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleItem(l.id)}
                                                    className="p-1 rounded hover:opacity-80 shrink-0"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                    title={
                                                        isItemOpen(l.id)
                                                            ? t('wf.collapse.collapse')
                                                            : t('wf.collapse.expand')
                                                    }
                                                    aria-expanded={isItemOpen(l.id)}
                                                    data-aura-map-item-toggle
                                                >
                                                    <ChevronRight
                                                        size={14}
                                                        className="transition-transform"
                                                        style={{
                                                            transform: isItemOpen(l.id) ? 'rotate(90deg)' : undefined,
                                                        }}
                                                    />
                                                </button>
                                                <input
                                                    type="text"
                                                    value={l.label ?? ''}
                                                    onChange={(e) =>
                                                        patchLine(idx, { label: e.target.value || undefined })
                                                    }
                                                    placeholder={t('cfg.map.lineLabelPh')}
                                                    className={`${iCls} flex-1 min-w-0`}
                                                    style={iSty}
                                                />
                                                <ColorPicker
                                                    value={l.color ?? (l.source === 'route' ? '#2563eb' : '#e11d48')}
                                                    onChange={(v) => patchLine(idx, { color: v })}
                                                    className="w-8 h-8 rounded-lg cursor-pointer shrink-0"
                                                    style={{
                                                        background: 'var(--app-bg)',
                                                        border: '1px solid var(--app-border)',
                                                    }}
                                                    title={t('cfg.map.lineColor')}
                                                />
                                                <input
                                                    type="number"
                                                    min={1}
                                                    max={12}
                                                    value={l.width ?? ''}
                                                    onChange={(e) =>
                                                        patchLine(idx, { width: numOrUndef(e.target.value) })
                                                    }
                                                    placeholder="4"
                                                    className="w-12 text-xs rounded-lg px-1.5 py-2 focus:outline-none shrink-0"
                                                    style={iSty}
                                                    title={t('cfg.map.lineWidth')}
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => removeLine(idx)}
                                                    className="p-1.5 rounded-lg hover:opacity-80 shrink-0"
                                                    style={{ color: 'var(--danger, #ef4444)' }}
                                                    title={t('cfg.map.removeLine')}
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>

                                            {isItemOpen(l.id) && (
                                                <>
                                                    <select
                                                        value={l.source}
                                                        onChange={(e) =>
                                                            patchLine(idx, { source: e.target.value as MapLineSource })
                                                        }
                                                        className={iCls}
                                                        style={iSty}
                                                    >
                                                        {LINE_SOURCES.map((opt) => (
                                                            <option key={opt.value} value={opt.value}>
                                                                {t(opt.labelKey)}
                                                            </option>
                                                        ))}
                                                    </select>

                                                    <Unavailable
                                                        reason={
                                                            o.lineChips === true
                                                                ? undefined
                                                                : t('cfg.map.lineMarkerUnavailable')
                                                        }
                                                    >
                                                        <label className={lblCls} style={lblSty}>
                                                            {t('cfg.map.lineMarker')}
                                                        </label>
                                                        <select
                                                            value={l.markerId ?? ''}
                                                            onChange={(e) =>
                                                                patchLine(idx, {
                                                                    markerId: e.target.value || undefined,
                                                                })
                                                            }
                                                            className={iCls}
                                                            style={iSty}
                                                        >
                                                            <option value="">{t('cfg.map.none')}</option>
                                                            {markers.map((m) => (
                                                                <option key={m.id} value={m.id}>
                                                                    {m.label || m.id}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </Unavailable>

                                                    {l.source === 'route' && (
                                                        <>
                                                            <div className="grid grid-cols-2 gap-1">
                                                                {(['fromMarkerId', 'toMarkerId'] as const).map(
                                                                    (field) => (
                                                                        <div key={field}>
                                                                            <label className={lblCls} style={lblSty}>
                                                                                {field === 'fromMarkerId'
                                                                                    ? t('cfg.map.routeFrom')
                                                                                    : t('cfg.map.routeTo')}
                                                                            </label>
                                                                            <select
                                                                                value={l[field] ?? ''}
                                                                                onChange={(e) =>
                                                                                    patchLine(idx, {
                                                                                        [field]:
                                                                                            e.target.value || undefined,
                                                                                    })
                                                                                }
                                                                                className={iCls}
                                                                                style={iSty}
                                                                            >
                                                                                <option value="">
                                                                                    {t('cfg.map.pickMarker')}
                                                                                </option>
                                                                                {markers.map((m) => (
                                                                                    <option key={m.id} value={m.id}>
                                                                                        {m.label || m.id}
                                                                                    </option>
                                                                                ))}
                                                                            </select>
                                                                        </div>
                                                                    ),
                                                                )}
                                                            </div>
                                                            <div>
                                                                <label className={lblCls} style={lblSty}>
                                                                    {t('cfg.map.profile')}
                                                                </label>
                                                                <select
                                                                    value={l.profile ?? 'car'}
                                                                    onChange={(e) =>
                                                                        patchLine(idx, {
                                                                            profile:
                                                                                e.target.value === 'car'
                                                                                    ? undefined
                                                                                    : (e.target.value as RouteProfile),
                                                                        })
                                                                    }
                                                                    className={iCls}
                                                                    style={iSty}
                                                                >
                                                                    {ROUTE_PROFILES.map((p) => (
                                                                        <option key={p.value} value={p.value}>
                                                                            {t(p.labelKey)}
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                            <p
                                                                className="text-[10px]"
                                                                style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                                                            >
                                                                {t('cfg.map.routeHint')}
                                                            </p>
                                                        </>
                                                    )}

                                                    {(l.source === 'json' || l.source === 'history') && (
                                                        <>
                                                            {l.source === 'history' && (
                                                                <select
                                                                    value={lineSplit(l) ? 'latlon' : 'json'}
                                                                    onChange={(e) =>
                                                                        patchLine(
                                                                            idx,
                                                                            e.target.value === 'latlon'
                                                                                ? {
                                                                                      latDp: l.latDp ?? '',
                                                                                      lonDp: l.lonDp ?? '',
                                                                                  }
                                                                                : {
                                                                                      latDp: undefined,
                                                                                      lonDp: undefined,
                                                                                  },
                                                                        )
                                                                    }
                                                                    className={iCls}
                                                                    style={iSty}
                                                                >
                                                                    <option value="json">
                                                                        {t('cfg.map.mode.json')}
                                                                    </option>
                                                                    <option value="latlon">
                                                                        {t('cfg.map.mode.latlon')}
                                                                    </option>
                                                                </select>
                                                            )}
                                                            {l.source === 'history' && lineSplit(l) ? (
                                                                <>
                                                                    <div className="grid grid-cols-1 gap-1">
                                                                        <DpField
                                                                            value={l.latDp ?? ''}
                                                                            placeholder={t('cfg.map.latDpPh')}
                                                                            onChange={(v) =>
                                                                                patchLine(idx, { latDp: v })
                                                                            }
                                                                            onPick={() => onPickLineDp(idx, 'latDp')}
                                                                        />
                                                                        <DpField
                                                                            value={l.lonDp ?? ''}
                                                                            placeholder={t('cfg.map.lonDpPh')}
                                                                            onChange={(v) =>
                                                                                patchLine(idx, { lonDp: v })
                                                                            }
                                                                            onPick={() => onPickLineDp(idx, 'lonDp')}
                                                                        />
                                                                    </div>
                                                                    <p
                                                                        className="text-[10px]"
                                                                        style={{
                                                                            color: 'var(--text-secondary)',
                                                                            opacity: 0.6,
                                                                        }}
                                                                    >
                                                                        {t('cfg.map.lineHistoryLatLonHint')}
                                                                    </p>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <DpField
                                                                        value={l.dp ?? ''}
                                                                        placeholder={
                                                                            l.source === 'json'
                                                                                ? t('cfg.map.lineJsonDpPh')
                                                                                : t('cfg.map.lineHistoryDpPh')
                                                                        }
                                                                        onChange={(v) =>
                                                                            patchLine(idx, { dp: v || undefined })
                                                                        }
                                                                        onPick={() => onPickLineDp(idx)}
                                                                    />
                                                                    <p
                                                                        className="text-[10px]"
                                                                        style={{
                                                                            color: 'var(--text-secondary)',
                                                                            opacity: 0.6,
                                                                        }}
                                                                    >
                                                                        {l.source === 'json'
                                                                            ? t('cfg.map.lineJsonHint', {
                                                                                  v: '{ "lat", "lon", "timestamp", "speed", "accuracy" }',
                                                                              })
                                                                            : t('cfg.map.lineHistoryHint')}
                                                                    </p>
                                                                    {l.source === 'json' && (
                                                                        <input
                                                                            type="text"
                                                                            value={l.pointsPath ?? ''}
                                                                            onChange={(e) =>
                                                                                patchLine(idx, {
                                                                                    pointsPath:
                                                                                        e.target.value || undefined,
                                                                                })
                                                                            }
                                                                            placeholder={t('cfg.map.pointsPathPh')}
                                                                            className={`${iCls} font-mono`}
                                                                            style={iSty}
                                                                        />
                                                                    )}
                                                                    <div className="grid grid-cols-2 gap-1">
                                                                        <input
                                                                            type="text"
                                                                            value={l.latPath ?? ''}
                                                                            onChange={(e) =>
                                                                                patchLine(idx, {
                                                                                    latPath:
                                                                                        e.target.value || undefined,
                                                                                })
                                                                            }
                                                                            placeholder={t('cfg.map.latPathPh')}
                                                                            className={`${iCls} font-mono`}
                                                                            style={iSty}
                                                                        />
                                                                        <input
                                                                            type="text"
                                                                            value={l.lonPath ?? ''}
                                                                            onChange={(e) =>
                                                                                patchLine(idx, {
                                                                                    lonPath:
                                                                                        e.target.value || undefined,
                                                                                })
                                                                            }
                                                                            placeholder={t('cfg.map.lonPathPh')}
                                                                            className={`${iCls} font-mono`}
                                                                            style={iSty}
                                                                        />
                                                                    </div>
                                                                </>
                                                            )}
                                                            {l.source === 'history' && (
                                                                <>
                                                                    <div className="grid grid-cols-2 gap-1">
                                                                        <div>
                                                                            <label className={lblCls} style={lblSty}>
                                                                                {t('cfg.map.historyHours')}
                                                                            </label>
                                                                            <input
                                                                                type="number"
                                                                                min={1}
                                                                                value={l.historyHours ?? ''}
                                                                                onChange={(e) =>
                                                                                    patchLine(idx, {
                                                                                        historyHours: numOrUndef(
                                                                                            e.target.value,
                                                                                        ),
                                                                                    })
                                                                                }
                                                                                placeholder="24"
                                                                                className={iCls}
                                                                                style={iSty}
                                                                            />
                                                                        </div>
                                                                        <div>
                                                                            <label className={lblCls} style={lblSty}>
                                                                                {t('cfg.map.maxPoints')}
                                                                            </label>
                                                                            <input
                                                                                type="number"
                                                                                min={2}
                                                                                value={l.maxPoints ?? ''}
                                                                                onChange={(e) =>
                                                                                    patchLine(idx, {
                                                                                        maxPoints: numOrUndef(
                                                                                            e.target.value,
                                                                                        ),
                                                                                    })
                                                                                }
                                                                                placeholder="2000"
                                                                                className={iCls}
                                                                                style={iSty}
                                                                            />
                                                                        </div>
                                                                    </div>
                                                                    <input
                                                                        type="text"
                                                                        value={l.historyInstance ?? ''}
                                                                        onChange={(e) =>
                                                                            patchLine(idx, {
                                                                                historyInstance:
                                                                                    e.target.value.trim() || undefined,
                                                                            })
                                                                        }
                                                                        placeholder={t('cfg.map.historyInstancePh')}
                                                                        className={`${iCls} font-mono`}
                                                                        style={iSty}
                                                                    />
                                                                </>
                                                            )}
                                                            <div className="flex items-center justify-between gap-2">
                                                                <label className="text-[11px]" style={lblSty}>
                                                                    {t('cfg.map.showPoints')}
                                                                </label>
                                                                <Toggle
                                                                    value={l.showPoints === true}
                                                                    onToggle={() =>
                                                                        patchLine(idx, {
                                                                            showPoints:
                                                                                l.showPoints === true
                                                                                    ? undefined
                                                                                    : true,
                                                                        })
                                                                    }
                                                                />
                                                            </div>
                                                        </>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </>
                        )}
                    </div>
                </SubGroup>
                {/* Range chips + paging like the charts, shared through the link group (#929). */}
                <SubGroup title={t('echart.timeRange')}>
                    <div data-aura-map-time-settings>
                        <Unavailable
                            reason={lines.some((l) => l.source !== 'route') ? undefined : t('cfg.map.rangeUnavailable')}
                        >
                            <p className="text-[10px] mb-1" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {t('cfg.map.rangeHint')}
                            </p>
                            <RangeChipsEditor
                                value={o.rangeChips}
                                defaults={['24h', '7d', '30d']}
                                onChange={(next) => set({ rangeChips: next })}
                            />
                            <ChartNavSettings
                                o={{ ...o, dayNavDefault: o.dayNavDefault !== false }}
                                set={set}
                                keys={PLAIN_NAV_KEYS}
                            />
                        </Unavailable>
                    </div>
                </SubGroup>
                <SubGroup
                    title={t('cfg.map.quickViews')}
                    count={String(quickViews.length)}
                    action={
                        <button
                            type="button"
                            onClick={addQuickView}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] normal-case tracking-normal hover:opacity-80"
                            style={{ background: 'var(--accent)', color: '#fff' }}
                        >
                            <Plus size={12} /> {t('cfg.map.addChip')}
                        </button>
                    }
                >
                    <div>
                        {quickViews.length === 0 ? (
                            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                                {t('cfg.map.quickViewsEmpty')}
                            </p>
                        ) : (
                            <>
                                <div className="mb-2">
                                    <label className={lblCls} style={lblSty}>
                                        {t('cfg.map.chipsPosition')}
                                    </label>
                                    <select
                                        value={chipsPosition}
                                        onChange={(e) => set({ chipsPosition: e.target.value as MapChipsPosition })}
                                        className={iCls}
                                        style={iSty}
                                    >
                                        <option value="overlay">{t('cfg.map.chipsOverlay')}</option>
                                        <option value="below">{t('cfg.map.chipsBelow')}</option>
                                    </select>
                                </div>

                                {chipsPosition === 'overlay' && (
                                    <div className="mb-2">
                                        <label className={lblCls} style={lblSty}>
                                            {t('cfg.map.chipsCorner')}
                                        </label>
                                        <select
                                            value={chipsCorner}
                                            onChange={(e) => set({ chipsCorner: e.target.value as MapChipsCorner })}
                                            className={iCls}
                                            style={iSty}
                                        >
                                            {CORNER_LABELS.map((c) => (
                                                <option key={c.value} value={c.value}>
                                                    {t(c.labelKey)}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}

                                <div className="space-y-2">
                                    {quickViews.map((v, idx) => (
                                        <div
                                            key={v.id}
                                            className="rounded-lg p-2 space-y-2"
                                            style={{
                                                background: 'var(--app-bg)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                        >
                                            <div className="flex gap-1 items-center">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleItem(v.id)}
                                                    className="p-1 rounded hover:opacity-80 shrink-0"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                    title={
                                                        isItemOpen(v.id)
                                                            ? t('wf.collapse.collapse')
                                                            : t('wf.collapse.expand')
                                                    }
                                                    aria-expanded={isItemOpen(v.id)}
                                                    data-aura-map-item-toggle
                                                >
                                                    <ChevronRight
                                                        size={14}
                                                        className="transition-transform"
                                                        style={{
                                                            transform: isItemOpen(v.id) ? 'rotate(90deg)' : undefined,
                                                        }}
                                                    />
                                                </button>
                                                <input
                                                    type="text"
                                                    value={v.label ?? ''}
                                                    onChange={(e) => patchQuickView(idx, { label: e.target.value })}
                                                    placeholder={t('cfg.map.chipLabelPh')}
                                                    className={`${iCls} flex-1 min-w-0`}
                                                    style={iSty}
                                                />
                                                <input
                                                    type="text"
                                                    value={v.emoji ?? ''}
                                                    onChange={(e) => patchQuickView(idx, { emoji: e.target.value })}
                                                    placeholder="📍"
                                                    className="w-10 text-center text-base rounded-lg px-1 py-1 focus:outline-none"
                                                    style={iSty}
                                                    title={t('cfg.map.emoji')}
                                                />
                                                <ColorPicker
                                                    value={v.color ?? '#2563eb'}
                                                    onChange={(val) => patchQuickView(idx, { color: val })}
                                                    className="w-8 h-8 rounded-lg cursor-pointer shrink-0"
                                                    style={{
                                                        background: 'var(--app-bg)',
                                                        border: '1px solid var(--app-border)',
                                                    }}
                                                    title={t('wf.edit.header.color')}
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => removeQuickView(idx)}
                                                    className="p-1.5 rounded-lg hover:opacity-80 shrink-0"
                                                    style={{ color: 'var(--danger, #ef4444)' }}
                                                    title={t('cfg.map.removeChip')}
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>

                                            {isItemOpen(v.id) && (
                                                <>
                                                    <div className="flex items-center justify-between gap-2">
                                                        <label className="text-[11px]" style={lblSty}>
                                                            {t('cfg.map.chipFilled')}
                                                        </label>
                                                        <Toggle
                                                            value={v.filled === true}
                                                            onToggle={() =>
                                                                patchQuickView(idx, {
                                                                    filled: v.filled === true ? undefined : true,
                                                                })
                                                            }
                                                        />
                                                    </div>

                                                    <select
                                                        value={v.mode ?? 'static'}
                                                        onChange={(e) =>
                                                            patchQuickView(idx, {
                                                                mode: e.target.value as MapMarkerMode,
                                                            })
                                                        }
                                                        className={iCls}
                                                        style={iSty}
                                                    >
                                                        {MODE_LABELS.map((opt) => (
                                                            <option key={opt.value} value={opt.value}>
                                                                {t(opt.labelKey)}
                                                            </option>
                                                        ))}
                                                    </select>

                                                    {(v.mode ?? 'static') === 'json' && (
                                                        <>
                                                            <DpField
                                                                value={v.jsonDp ?? ''}
                                                                placeholder={t('cfg.map.egPh', {
                                                                    v: 'tr-064.0.location',
                                                                })}
                                                                onChange={(val) =>
                                                                    patchQuickView(idx, { jsonDp: val || undefined })
                                                                }
                                                                onPick={() => onPickQuickViewDp(idx, 'jsonDp')}
                                                            />
                                                            <p
                                                                className="text-[10px]"
                                                                style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                                                            >
                                                                {t('cfg.map.jsonHintA')}{' '}
                                                                {'{ "lat": 52.5, "lon": 13.4 }'}{' '}
                                                                {t('cfg.map.jsonHintB')}
                                                            </p>
                                                        </>
                                                    )}

                                                    {(v.mode ?? 'static') === 'latlon' && (
                                                        <div className="grid grid-cols-1 gap-1">
                                                            <DpField
                                                                value={v.latDp ?? ''}
                                                                placeholder={t('cfg.map.latDpPh')}
                                                                onChange={(val) =>
                                                                    patchQuickView(idx, { latDp: val || undefined })
                                                                }
                                                                onPick={() => onPickQuickViewDp(idx, 'latDp')}
                                                            />
                                                            <DpField
                                                                value={v.lonDp ?? ''}
                                                                placeholder={t('cfg.map.lonDpPh')}
                                                                onChange={(val) =>
                                                                    patchQuickView(idx, { lonDp: val || undefined })
                                                                }
                                                                onPick={() => onPickQuickViewDp(idx, 'lonDp')}
                                                            />
                                                        </div>
                                                    )}

                                                    {(v.mode ?? 'static') === 'address' && (
                                                        <>
                                                            <input
                                                                type="text"
                                                                value={v.address ?? ''}
                                                                onChange={(e) =>
                                                                    patchQuickView(idx, {
                                                                        address: e.target.value || undefined,
                                                                    })
                                                                }
                                                                placeholder={t('cfg.map.addressPh')}
                                                                className={iCls}
                                                                style={iSty}
                                                            />
                                                            <p
                                                                className="text-[10px]"
                                                                style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                                                            >
                                                                {t('cfg.map.addressHintShort')}
                                                            </p>
                                                        </>
                                                    )}

                                                    {(v.mode ?? 'static') === 'static' && (
                                                        <div className="grid grid-cols-2 gap-1">
                                                            <input
                                                                type="number"
                                                                step="any"
                                                                value={v.lat ?? ''}
                                                                onChange={(e) =>
                                                                    patchQuickView(idx, {
                                                                        lat:
                                                                            e.target.value === ''
                                                                                ? undefined
                                                                                : Number(e.target.value),
                                                                    })
                                                                }
                                                                placeholder={t('cfg.map.latPh')}
                                                                className={iCls}
                                                                style={iSty}
                                                            />
                                                            <input
                                                                type="number"
                                                                step="any"
                                                                value={v.lon ?? ''}
                                                                onChange={(e) =>
                                                                    patchQuickView(idx, {
                                                                        lon:
                                                                            e.target.value === ''
                                                                                ? undefined
                                                                                : Number(e.target.value),
                                                                    })
                                                                }
                                                                placeholder={t('cfg.map.lonPh')}
                                                                className={iCls}
                                                                style={iSty}
                                                            />
                                                        </div>
                                                    )}

                                                    <div>
                                                        <label className={lblCls} style={lblSty}>
                                                            {t('cfg.map.chipZoom', { max: MAX_MAP_ZOOM })}
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            max={MAX_MAP_ZOOM}
                                                            value={v.zoom ?? ''}
                                                            onChange={(e) =>
                                                                patchQuickView(idx, {
                                                                    zoom:
                                                                        e.target.value === ''
                                                                            ? undefined
                                                                            : Number(e.target.value),
                                                                })
                                                            }
                                                            placeholder={t('cfg.map.chipZoomPh')}
                                                            className={iCls}
                                                            style={iSty}
                                                        />
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </>
                        )}
                    </div>
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <SubGroup title={t('cfg.map.style')}>
                    <div>
                        <label className={lblCls} style={lblSty}>
                            {t('cfg.map.style')}
                        </label>
                        <select
                            value={styleValue}
                            onChange={(e) => pickStyle(e.target.value as MapStyle)}
                            className={iCls}
                            style={iSty}
                        >
                            {MAP_STYLES.map((s) => (
                                <option key={s.value} value={s.value}>
                                    {t(s.labelKey)}
                                </option>
                            ))}
                        </select>
                    </div>
                    {isCustom && (
                        <div className="space-y-2" data-aura-map-custom-tiles>
                            <div>
                                <label className={lblCls} style={lblSty}>
                                    {t('cfg.map.tileUrl')}
                                </label>
                                <input
                                    type="text"
                                    value={tileUrl}
                                    onChange={(e) => set({ mapStyle: 'custom', tileUrl: e.target.value || undefined })}
                                    placeholder="http://192.168.1.10:8080/tiles/{z}/{x}/{y}.png"
                                    className={`${iCls} font-mono`}
                                    style={iSty}
                                />
                                <p
                                    className="text-[10px] mt-0.5"
                                    style={{
                                        color:
                                            tileUrl && missingPlaceholders.length
                                                ? 'var(--danger, #ef4444)'
                                                : 'var(--text-secondary)',
                                        opacity: tileUrl && missingPlaceholders.length ? 1 : 0.6,
                                    }}
                                >
                                    {!tileUrl
                                        ? t('cfg.map.tileUrlEmpty')
                                        : missingPlaceholders.length
                                          ? t('cfg.map.tileUrlMissing', { list: missingPlaceholders.join(' ') })
                                          : t('cfg.map.tileUrlHint', {
                                                z: '{z}',
                                                x: '{x}',
                                                y: '{y}',
                                                s: '{s}',
                                            })}
                                </p>
                            </div>
                            <div className="grid grid-cols-2 gap-1">
                                <div>
                                    <label className={lblCls} style={lblSty}>
                                        {t('cfg.map.tileMinZoom')}
                                    </label>
                                    <input
                                        type="number"
                                        min={0}
                                        max={MAX_MAP_ZOOM}
                                        value={(o.tileMinZoom as number | undefined) ?? ''}
                                        onChange={(e) => set({ tileMinZoom: numOrUndef(e.target.value) })}
                                        placeholder="0"
                                        className={iCls}
                                        style={iSty}
                                    />
                                </div>
                                <div>
                                    <label className={lblCls} style={lblSty}>
                                        {t('cfg.map.tileMaxZoom')}
                                    </label>
                                    <input
                                        type="number"
                                        min={0}
                                        max={MAX_MAP_ZOOM}
                                        value={(o.tileMaxZoom as number | undefined) ?? ''}
                                        onChange={(e) => set({ tileMaxZoom: numOrUndef(e.target.value) })}
                                        placeholder={String(MAX_MAP_ZOOM)}
                                        className={iCls}
                                        style={iSty}
                                    />
                                </div>
                            </div>
                            <p className="text-[10px] -mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                                {t('cfg.map.tileZoomHint')}
                            </p>
                            <div>
                                <label className={lblCls} style={lblSty}>
                                    {t('cfg.map.attribution')}
                                </label>
                                <input
                                    type="text"
                                    value={(o.tileAttribution as string | undefined) ?? ''}
                                    onChange={(e) => set({ tileAttribution: e.target.value || undefined })}
                                    placeholder="© OpenStreetMap"
                                    className={iCls}
                                    style={iSty}
                                />
                            </div>
                        </div>
                    )}
                    <div className="flex items-center justify-between">
                        <label className={lblCls} style={lblSty}>
                            {t('cfg.map.satelliteLabels')}
                        </label>
                        <Toggle
                            value={o.satelliteLabels !== false}
                            onToggle={() => set({ satelliteLabels: o.satelliteLabels === false })}
                        />
                    </div>
                </SubGroup>
                <SubGroup title={t('cfg.map.view')}>
                    <div className="flex items-center justify-between">
                        <label className={lblCls} style={lblSty}>
                            {t('cfg.map.followMarkers')}
                        </label>
                        <Toggle value={followMarkers} onToggle={() => set({ followMarkers: !followMarkers })} />
                    </div>
                    <div className="flex items-center justify-between">
                        <label className={lblCls} style={lblSty}>
                            {t('cfg.map.markerSpread')}
                        </label>
                        <Toggle
                            value={o.markerSpread !== false}
                            onToggle={() => set({ markerSpread: o.markerSpread === false ? undefined : false })}
                        />
                    </div>

                    {!followMarkers && (
                        <div className="grid grid-cols-2 gap-1">
                            <input
                                type="number"
                                step="any"
                                value={(o.center as [number, number] | undefined)?.[0] ?? ''}
                                onChange={(e) => {
                                    const c = (o.center as [number, number] | undefined) ?? [51.1657, 10.4515];
                                    set({ center: [e.target.value === '' ? 0 : Number(e.target.value), c[1]] });
                                }}
                                placeholder="Center Lat"
                                className={iCls}
                                style={iSty}
                            />
                            <input
                                type="number"
                                step="any"
                                value={(o.center as [number, number] | undefined)?.[1] ?? ''}
                                onChange={(e) => {
                                    const c = (o.center as [number, number] | undefined) ?? [51.1657, 10.4515];
                                    set({ center: [c[0], e.target.value === '' ? 0 : Number(e.target.value)] });
                                }}
                                placeholder="Center Lon"
                                className={iCls}
                                style={iSty}
                            />
                        </div>
                    )}

                    {/* ── Zoom level (fixed zoom when not following; max zoom cap when following) ── */}
                    <div>
                        <label className={lblCls} style={lblSty}>
                            {t(followMarkers ? 'cfg.map.maxZoom' : 'cfg.map.zoom', {
                                max: isCustom ? tileMax : MAX_MAP_ZOOM,
                            })}
                        </label>
                        <input
                            type="number"
                            min={1}
                            max={isCustom ? tileMax : MAX_MAP_ZOOM}
                            value={(o.zoom as number | undefined) ?? ''}
                            onChange={(e) => set({ zoom: e.target.value === '' ? undefined : Number(e.target.value) })}
                            placeholder={followMarkers ? t('cfg.map.zoomAuto') : '6'}
                            className={iCls}
                            style={iSty}
                        />
                        <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                            {followMarkers ? t('cfg.map.maxZoomHint') : t('cfg.map.zoomHint')}
                        </p>
                    </div>
                </SubGroup>
            </ConfigSection>
        </div>
    );
}
