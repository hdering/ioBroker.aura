import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ArrowDown,
    ArrowUp,
    Check,
    Copy,
    ExternalLink,
    Columns2,
    Cpu,
    FlaskConical,
    LayoutGrid,
    Loader2,
    MessageSquareWarning,
    RefreshCw,
    Rows2,
    Search,
    SquareStack,
} from 'lucide-react';
import { useT, type TranslationKey } from '../../i18n';
import { useConfigStore } from '../../store/configStore';
import type { WidgetConfig } from '../../types';
import { WIDGET_BY_TYPE } from '../../widgetRegistry';
import {
    cachedDeviceCatalog,
    loadDeviceCatalog,
    type DeviceCatalog,
    type DeviceCatalogStage,
} from '../../hooks/deviceObjects';
import type { DetectedDevice } from '../../utils/deviceDetect';
import {
    buildDeviceInsert,
    defaultInsertMode,
    insertShape,
    suggestWidgets,
    type DeviceInsertMode,
    type WidgetSuggestion,
} from '../../utils/deviceWidgetMap';
import { instantiatePreset, commitPresetGroupDefs } from '../../utils/widgetExportImport';
import { ConfigModal } from './ConfigModal';
import { getStateChecked, getStateDirect } from '../../hooks/useIoBroker';
import { addonConnected } from '../../utils/deviceProfiles';
import { deviceReport } from '../../utils/deviceReport';
import { version as appVersion } from '../../../package.json';

/**
 * "Gerät hinzufügen": pick a device from ioBroker, Aura detects what it can do
 * (utils/deviceDetect, built on `@iobroker/type-detector`) and suggests finished
 * widgets (utils/deviceWidgetMap). The chosen ones go in as one group — ordinary
 * widgets from then on; nothing is detected again at runtime.
 */

const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

type DeviceGroupOrientation = 'row' | 'column';

interface Choice {
    on: boolean;
    order: number;
}

export function DeviceAssistDialog({
    onInsert,
    onClose,
}: {
    onInsert: (widget: WidgetConfig) => void;
    onClose: () => void;
}) {
    const t = useT();
    const lang = useConfigStore((s) => s.frontend.language ?? 'de');

    // Objects and detected devices are cached for the session (hooks/deviceObjects): the
    // first open loads the whole object tree, later ones are instant. "Aktualisieren"
    // reloads on purpose — the user then knows it may take a moment.
    const [catalog, setCatalog] = useState<DeviceCatalog | null>(() => cachedDeviceCatalog(lang));
    const [stage, setStage] = useState<DeviceCatalogStage | null>(null);
    const [failed, setFailed] = useState(false);
    const aliveRef = useRef(true);
    useEffect(() => {
        // Set again on mount: StrictMode unmounts once in between.
        aliveRef.current = true;
        return () => {
            aliveRef.current = false;
        };
    }, []);
    const reload = useCallback(() => {
        setFailed(false);
        loadDeviceCatalog(lang, (s) => aliveRef.current && setStage(s))
            .then((c) => aliveRef.current && setCatalog(c))
            .catch(() => aliveRef.current && setFailed(true))
            .finally(() => aliveRef.current && setStage(null));
    }, [lang]);
    useEffect(() => {
        if (catalog?.lang === lang) return;
        const cached = cachedDeviceCatalog(lang);
        if (cached) setCatalog(cached);
        else reload();
    }, [lang, catalog, reload]);

    const objects = catalog?.objects ?? null;
    const allDevices = useMemo(() => catalog?.devices ?? [], [catalog]);
    const loadedAt = catalog
        ? new Date(catalog.loadedAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
        : '';

    const [search, setSearch] = useState('');
    const [room, setRoom] = useState('');
    const [func, setFunc] = useState('');
    const [showUnmatched, setShowUnmatched] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    // Devices ticked in the list, to insert several at once.
    const [marked, setMarked] = useState<Set<string>>(() => new Set());
    const [busy, setBusy] = useState(false);

    const rooms = useMemo(() => [...new Set(allDevices.flatMap((d) => d.rooms))].sort(), [allDevices]);
    const funcs = useMemo(() => [...new Set(allDevices.flatMap((d) => d.funcs))].sort(), [allDevices]);

    const partLabel = (key: string): string => {
        const k = (key.startsWith('slot.') ? `deviceAssist.${key}` : `deviceAssist.part.${key}`) as TranslationKey;
        const v = t(k);
        return v === k ? key : v;
    };

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return allDevices
            .filter((d) => showUnmatched || d.parts.length > 0)
            .filter((d) => !room || d.rooms.includes(room))
            .filter((d) => !func || d.funcs.includes(func))
            .filter((d) => !q || d.name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q))
            .sort((a, b) => a.name.localeCompare(b.name, lang));
    }, [allDevices, showUnmatched, room, func, search, lang]);

    const selected: DetectedDevice | null = useMemo(
        () => allDevices.find((d) => d.id === selectedId) ?? null,
        [allDevices, selectedId],
    );
    // One widget or one per part, per device; the device's default until the user picks.
    const [modeByDevice, setModeByDevice] = useState<Record<string, DeviceInsertMode>>({});
    const mode: DeviceInsertMode = useMemo(
        () => (selected && objects ? (modeByDevice[selected.id] ?? defaultInsertMode(selected, objects)) : 'combined'),
        [selected, objects, modeByDevice],
    );
    const suggestions = useMemo(
        () => (selected && objects ? suggestWidgets(selected, objects, mode) : []),
        [selected, objects, mode],
    );
    const canChooseMode = suggestions.length > 1;

    // Per-device choices: which suggestions are on, in which order. Reset on device change.
    const [choices, setChoices] = useState<Record<string, Choice>>({});
    const [orientation, setOrientation] = useState<DeviceGroupOrientation>('row');
    const [groupTitle, setGroupTitle] = useState('');
    useEffect(() => {
        setGroupTitle(selected?.name ?? '');
    }, [selected]);
    // Choices are keyed per device, so nothing carries over to the next one; what the user
    // has not touched falls back to the suggestion's own default in the same render.
    const choiceKey = (s: WidgetSuggestion) => `${selectedId}|${s.key}`;
    // Optional add-on readings: read their current value once; a plausible, fresh one
    // means the sensor is connected, and that ticks it by default.
    const [addon, setAddon] = useState<Record<string, boolean>>({});
    useEffect(() => {
        if (!selectedId || !objects) return;
        let live = true;
        for (const s of suggestions) {
            if (!s.optional || !s.datapoint) continue;
            const key = `${selectedId}|${s.key}`;
            const dp = s.datapoint;
            void getStateDirect(dp).then((st) => {
                if (live) setAddon((prev) => ({ ...prev, [key]: addonConnected(st, objects[dp]) }));
            });
        }
        return () => {
            live = false;
        };
    }, [selectedId, objects, suggestions]);
    const isOn = (s: WidgetSuggestion) => choices[choiceKey(s)]?.on ?? (s.primary || addon[choiceKey(s)] === true);
    const orderOf = (s: WidgetSuggestion) => choices[choiceKey(s)]?.order ?? suggestions.indexOf(s);

    // A handful of rows — sorted per render, no memo needed.
    const ordered = [...suggestions].sort((a, b) => orderOf(a) - orderOf(b));
    const chosen = ordered.filter(isOn);
    const shape = insertShape(chosen);
    const tileCount = chosen.filter((s) => s.placement === 'tile').length;

    const move = (key: string, dir: -1 | 1) => {
        const idx = ordered.findIndex((s) => s.key === key);
        const other = ordered[idx + dir];
        if (!other) return;
        const self = ordered[idx];
        setChoices((prev) => ({
            ...prev,
            [choiceKey(self)]: { on: isOn(self), order: orderOf(other) },
            [choiceKey(other)]: { on: isOn(other), order: orderOf(self) },
        }));
    };

    /** A device's mode and suggestions as the dialog shows them (the selected one: as on screen). */
    const planFor = (d: DetectedDevice, objs: NonNullable<typeof objects>) => {
        if (d.id === selectedId) return { mode, list: suggestions };
        const m = modeByDevice[d.id] ?? defaultInsertMode(d, objs);
        return { mode: m, list: suggestWidgets(d, objs, m) };
    };

    /** The widget for one device: the user's choices where they made some, else the defaults. */
    const widgetFor = (d: DetectedDevice, addonOn: Record<string, boolean>, title: string): WidgetConfig | null => {
        if (!objects) return null;
        const { list } = planFor(d, objects);
        const ck = (s: WidgetSuggestion) => `${d.id}|${s.key}`;
        const on = (s: WidgetSuggestion) => choices[ck(s)]?.on ?? (s.primary || addonOn[ck(s)] === true);
        const ord = (s: WidgetSuggestion) => choices[ck(s)]?.order ?? list.indexOf(s);
        const pick = [...list].sort((a, b) => ord(a) - ord(b)).filter(on);
        if (!pick.length) return null;
        const built = buildDeviceInsert(d, pick, {
            orientation,
            title,
            titleFor: (s) => s.title ?? partLabel(s.labelKey),
        });
        const { widget, groupDefs } = instantiatePreset({ id: 'device-assist', name: d.name, ...built });
        widget.gridPos = { ...widget.gridPos, x: 0, y: 9999 };
        commitPresetGroupDefs(groupDefs);
        return widget;
    };

    // "Vorschlag passt nicht": a Markdown report for #1098, shown to copy — never sent.
    const [report, setReport] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        setReport(null);
        setCopied(false);
    }, [selectedId]);
    const openReport = () => {
        if (!selected || !objects) return;
        setCopied(false);
        setReport(
            deviceReport({
                device: selected,
                objects,
                mode,
                suggestions: ordered.map((s) => ({ s, on: isOn(s) })),
                version: appVersion,
                askWhat: t('deviceAssist.report.ask'),
            }),
        );
    };
    const copyReport = async () => {
        if (!report) return;
        try {
            await navigator.clipboard.writeText(report);
            setCopied(true);
        } catch {
            setCopied(false);
        }
    };

    const handleInsert = () => {
        if (!selected || !chosen.length) return;
        const widget = widgetFor(selected, addon, groupTitle.trim() || selected.name);
        if (widget) onInsert(widget);
        onClose();
    };

    // All ticked devices, in the list's order. Add-on sensors of devices not opened yet are
    // read now (a few seconds at most), so they are ticked as they would be on screen.
    const markedDevices = allDevices
        .filter((d) => marked.has(d.id) && d.parts.length > 0)
        .sort((a, b) => a.name.localeCompare(b.name, lang));
    const handleInsertMarked = async () => {
        if (!objects || !markedDevices.length) return;
        setBusy(true);
        const reads: Record<string, boolean> = { ...addon };
        await Promise.all(
            markedDevices.flatMap((d) =>
                planFor(d, objects)
                    .list.filter((s) => s.optional && s.datapoint && !(`${d.id}|${s.key}` in reads))
                    .map(async (s) => {
                        const r = await getStateChecked(s.datapoint, 3000);
                        reads[`${d.id}|${s.key}`] = r.ok && addonConnected(r.state, objects[s.datapoint]);
                    }),
            ),
        );
        for (const d of markedDevices) {
            const widget = widgetFor(d, reads, d.id === selectedId ? groupTitle.trim() || d.name : d.name);
            if (widget) onInsert(widget);
        }
        setBusy(false);
        onClose();
    };
    const selectable = filtered.filter((d) => d.parts.length > 0);
    const allShownMarked = selectable.length > 0 && selectable.every((d) => marked.has(d.id));
    const toggleMark = (id: string, on: boolean) =>
        setMarked((prev) => {
            const next = new Set(prev);
            if (on) next.add(id);
            else next.delete(id);
            return next;
        });

    const footer = (
        <div
            className="flex items-center justify-end gap-2 px-4 py-3"
            style={{ borderTop: '1px solid var(--app-border)' }}
        >
            <span
                className="text-xs mr-auto"
                data-aura-device-result={markedDevices.length ? 'batch' : shape}
                style={{ color: 'var(--text-secondary)' }}
            >
                {markedDevices.length
                    ? t('deviceAssist.batchResult', { n: markedDevices.length })
                    : shape === 'none'
                      ? t('deviceAssist.noneChosen')
                      : shape === 'single'
                        ? t('deviceAssist.result.single')
                        : t('deviceAssist.result.group', { n: tileCount })}
            </span>
            <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm rounded-lg hover:opacity-80"
                style={{ ...inputStyle, color: 'var(--text-secondary)' }}
            >
                {t('common.cancel')}
            </button>
            {markedDevices.length ? (
                <button
                    type="button"
                    data-aura-device-insert
                    onClick={() => void handleInsertMarked()}
                    disabled={busy}
                    className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white rounded-lg whitespace-nowrap hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: 'var(--accent)' }}
                >
                    {busy && <Loader2 size={14} className="animate-spin" />}
                    {t('deviceAssist.batchInsert', { n: markedDevices.length })}
                </button>
            ) : (
                <button
                    type="button"
                    data-aura-device-insert
                    onClick={handleInsert}
                    disabled={!chosen.length}
                    className="px-4 py-2 text-sm font-medium text-white rounded-lg hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: 'var(--accent)' }}
                >
                    {shape === 'group' ? t('deviceAssist.insert') : t('deviceAssist.insertSingle')}
                </button>
            )}
        </div>
    );

    const suggestionLabel = (s: WidgetSuggestion) => s.title ?? partLabel(s.labelKey);

    return (
        <ConfigModal title={t('deviceAssist.title')} maxWidth={980} storageKey="aura-device-assist" onClose={onClose}>
            <div data-aura-device-assist className="flex flex-col" style={{ minHeight: 0, height: '100%' }}>
                <div
                    data-aura-device-beta-notice
                    className="flex items-start gap-2 px-4 py-2 text-xs shrink-0"
                    style={{
                        background: 'color-mix(in srgb, var(--accent-yellow) 12%, transparent)',
                        borderBottom: '1px solid var(--app-border)',
                        color: 'var(--text-primary)',
                    }}
                >
                    <FlaskConical size={14} className="shrink-0 mt-px" style={{ color: 'var(--accent-yellow)' }} />
                    <span>{t('deviceAssist.betaNotice')}</span>
                </div>
                {!objects && !failed && (
                    <div
                        className="flex items-center gap-2 p-6 text-sm"
                        style={{ color: 'var(--text-secondary)' }}
                        data-aura-device-loading={stage ?? 'objects'}
                    >
                        <Loader2 size={16} className="animate-spin" />
                        <span>
                            {t(stage === 'detect' ? 'deviceAssist.detecting' : 'deviceAssist.loading')}
                            <span className="block text-xs mt-0.5">{t('deviceAssist.loadingHint')}</span>
                        </span>
                    </div>
                )}
                {failed && (
                    <div className="p-6 text-sm" style={{ color: 'var(--text-secondary)' }}>
                        {t('deviceAssist.loadFailed')}
                    </div>
                )}
                {objects && (
                    <div className="flex flex-1 min-h-0" style={{ minHeight: 420 }}>
                        {/* ── Device list ─────────────────────────────────────────── */}
                        <div
                            className="flex flex-col w-80 shrink-0 min-h-0"
                            style={{ borderRight: '1px solid var(--app-border)' }}
                        >
                            <div className="p-3 space-y-2" style={{ borderBottom: '1px solid var(--app-border)' }}>
                                <div className="relative">
                                    <Search
                                        size={14}
                                        className="absolute left-2.5 top-1/2 -translate-y-1/2"
                                        style={{ color: 'var(--text-secondary)' }}
                                    />
                                    <input
                                        data-aura-device-search
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                        placeholder={t('deviceAssist.search')}
                                        className="w-full text-sm rounded-lg pl-8 pr-2 py-1.5"
                                        style={inputStyle}
                                        autoFocus
                                    />
                                </div>
                                <div className="flex gap-2">
                                    <select
                                        data-aura-device-room
                                        value={room}
                                        onChange={(e) => setRoom(e.target.value)}
                                        className="flex-1 min-w-0 text-xs rounded-lg px-2 py-1.5"
                                        style={inputStyle}
                                    >
                                        <option value="">{t('deviceAssist.allRooms')}</option>
                                        {rooms.map((r) => (
                                            <option key={r} value={r}>
                                                {r}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        data-aura-device-func
                                        value={func}
                                        onChange={(e) => setFunc(e.target.value)}
                                        className="flex-1 min-w-0 text-xs rounded-lg px-2 py-1.5"
                                        style={inputStyle}
                                    >
                                        <option value="">{t('deviceAssist.allFuncs')}</option>
                                        {funcs.map((f) => (
                                            <option key={f} value={f}>
                                                {f}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <label
                                    className="flex items-center gap-2 text-xs cursor-pointer"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <input
                                        type="checkbox"
                                        data-aura-device-unmatched
                                        checked={showUnmatched}
                                        onChange={(e) => setShowUnmatched(e.target.checked)}
                                    />
                                    {t('deviceAssist.showUnmatched')}
                                </label>
                                <label
                                    className="flex items-center gap-2 text-xs cursor-pointer"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <input
                                        type="checkbox"
                                        data-aura-device-mark-all
                                        checked={allShownMarked}
                                        disabled={!selectable.length}
                                        onChange={(e) =>
                                            setMarked((prev) => {
                                                const next = new Set(prev);
                                                for (const d of selectable) {
                                                    if (e.target.checked) next.add(d.id);
                                                    else next.delete(d.id);
                                                }
                                                return next;
                                            })
                                        }
                                    />
                                    {t('deviceAssist.markAll')}
                                </label>
                                <div
                                    className="flex items-center gap-2 text-[11px]"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <span className="flex-1 min-w-0 truncate" data-aura-device-count>
                                        {stage
                                            ? t(stage === 'detect' ? 'deviceAssist.detecting' : 'deviceAssist.loading')
                                            : `${t('deviceAssist.count', { n: filtered.length })} · ${t('deviceAssist.loadedAt', { time: loadedAt })}`}
                                    </span>
                                    <button
                                        type="button"
                                        data-aura-device-refresh
                                        onClick={reload}
                                        disabled={!!stage}
                                        title={t('deviceAssist.refreshHint')}
                                        className="flex items-center gap-1 px-2 py-1 rounded-lg shrink-0 hover:opacity-80 disabled:opacity-40 transition-opacity"
                                        style={inputStyle}
                                    >
                                        <RefreshCw size={11} className={stage ? 'animate-spin' : ''} />
                                        {t('deviceAssist.refresh')}
                                    </button>
                                </div>
                            </div>
                            <div className="flex-1 overflow-y-auto aura-scroll">
                                {filtered.length === 0 && (
                                    <p className="p-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
                                        {t('deviceAssist.noDevices')}
                                    </p>
                                )}
                                {filtered.map((d) => {
                                    const active = d.id === selectedId;
                                    const unmatched = d.parts.length === 0;
                                    return (
                                        <div
                                            key={d.id}
                                            className="flex items-start"
                                            style={{
                                                background: active ? 'var(--app-bg)' : 'transparent',
                                                borderLeft: `3px solid ${active ? 'var(--accent)' : 'transparent'}`,
                                                opacity: unmatched ? 0.45 : 1,
                                            }}
                                        >
                                            <input
                                                type="checkbox"
                                                data-aura-device-mark={d.id}
                                                className="mt-2.5 ml-2 shrink-0"
                                                title={t('deviceAssist.mark')}
                                                aria-label={t('deviceAssist.mark')}
                                                disabled={unmatched}
                                                checked={marked.has(d.id)}
                                                onChange={(e) => toggleMark(d.id, e.target.checked)}
                                            />
                                            <button
                                                type="button"
                                                data-device-id={d.id}
                                                onClick={() => !unmatched && setSelectedId(d.id)}
                                                disabled={unmatched}
                                                title={unmatched ? t('deviceAssist.unmatched') : d.id}
                                                className="flex-1 min-w-0 text-left px-2 py-2 disabled:cursor-not-allowed"
                                            >
                                                <div
                                                    className="text-sm truncate"
                                                    style={{ color: 'var(--text-primary)' }}
                                                >
                                                    {d.name}
                                                </div>
                                                <div
                                                    className="text-[11px] truncate font-mono"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                >
                                                    {d.id}
                                                </div>
                                                <div className="flex flex-wrap gap-1 mt-1">
                                                    {unmatched ? (
                                                        <span
                                                            className="text-[10px]"
                                                            style={{ color: 'var(--text-secondary)' }}
                                                        >
                                                            {t('deviceAssist.unmatched')}
                                                        </span>
                                                    ) : (
                                                        [...new Set(d.parts.map((p) => partLabel(p.type)))].map((l) => (
                                                            <span
                                                                key={l}
                                                                className="text-[10px] px-1.5 rounded"
                                                                style={{
                                                                    background:
                                                                        'color-mix(in srgb, var(--accent) 15%, transparent)',
                                                                    color: 'var(--accent)',
                                                                }}
                                                            >
                                                                {l}
                                                            </span>
                                                        ))
                                                    )}
                                                    {d.rooms.map((r) => (
                                                        <span
                                                            key={`r-${r}`}
                                                            className="text-[10px] px-1.5 rounded"
                                                            style={{
                                                                background: 'var(--app-bg)',
                                                                color: 'var(--text-secondary)',
                                                            }}
                                                        >
                                                            {r}
                                                        </span>
                                                    ))}
                                                </div>
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* ── Suggestions for the selected device ─────────────────── */}
                        <div className="flex-1 min-w-0 flex flex-col min-h-0">
                            {!selected ? (
                                <>
                                    <p className="flex-1 p-6 text-sm" style={{ color: 'var(--text-secondary)' }}>
                                        {markedDevices.length
                                            ? t('deviceAssist.pickBatch', { n: markedDevices.length })
                                            : t('deviceAssist.pick')}
                                    </p>
                                    {markedDevices.length > 0 && footer}
                                </>
                            ) : (
                                <>
                                    <div className="flex-1 overflow-y-auto aura-scroll p-4 space-y-4">
                                        <div className="space-y-1">
                                            <label className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                                {t(
                                                    shape === 'group'
                                                        ? 'deviceAssist.groupTitle'
                                                        : 'deviceAssist.tileTitle',
                                                )}
                                            </label>
                                            <input
                                                data-aura-device-title
                                                value={groupTitle}
                                                onChange={(e) => setGroupTitle(e.target.value)}
                                                className="w-full text-sm rounded-lg px-2.5 py-1.5"
                                                style={inputStyle}
                                            />
                                        </div>

                                        <div
                                            className="space-y-1"
                                            data-aura-device-mode-box
                                            style={{ opacity: canChooseMode ? 1 : 0.5 }}
                                        >
                                            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                                {t('deviceAssist.mode')}
                                                {!canChooseMode && (
                                                    <span className="aura-cfg-unavailable-reason">
                                                        {' – '}
                                                        {t('deviceAssist.modeOnlySeveral')}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex gap-2">
                                                {(
                                                    [
                                                        ['combined', SquareStack, 'deviceAssist.mode.combined'],
                                                        ['separate', LayoutGrid, 'deviceAssist.mode.separate'],
                                                    ] as const
                                                ).map(([value, Icon, label]) => (
                                                    <button
                                                        key={value}
                                                        type="button"
                                                        data-aura-device-mode={value}
                                                        aria-pressed={mode === value}
                                                        disabled={!canChooseMode}
                                                        onClick={() =>
                                                            selected &&
                                                            setModeByDevice((prev) => ({
                                                                ...prev,
                                                                [selected.id]: value,
                                                            }))
                                                        }
                                                        title={t(`${label}.hint`)}
                                                        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg"
                                                        style={{
                                                            ...inputStyle,
                                                            borderColor:
                                                                mode === value ? 'var(--accent)' : 'var(--app-border)',
                                                            color:
                                                                mode === value
                                                                    ? 'var(--accent)'
                                                                    : 'var(--text-secondary)',
                                                        }}
                                                    >
                                                        <Icon size={14} /> {t(label)}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        <div className="space-y-1.5">
                                            <div
                                                className="text-xs font-semibold"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('deviceAssist.widgets')}
                                            </div>
                                            {ordered.map((s, i) => {
                                                const reg = WIDGET_BY_TYPE[s.type];
                                                const Icon = reg?.Icon ?? Cpu;
                                                const on = isOn(s);
                                                return (
                                                    <div
                                                        key={s.key}
                                                        data-suggestion-key={s.key}
                                                        data-suggestion-type={s.type}
                                                        className="flex items-center gap-2 rounded-lg px-2.5 py-2"
                                                        style={{
                                                            ...inputStyle,
                                                            opacity: on ? 1 : 0.6,
                                                        }}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={on}
                                                            onChange={(e) =>
                                                                setChoices((prev) => ({
                                                                    ...prev,
                                                                    [choiceKey(s)]: {
                                                                        order: orderOf(s),
                                                                        on: e.target.checked,
                                                                    },
                                                                }))
                                                            }
                                                        />
                                                        <Icon
                                                            size={16}
                                                            style={{ color: reg?.color ?? 'var(--accent)' }}
                                                            className="shrink-0"
                                                        />
                                                        <div className="flex-1 min-w-0">
                                                            <div
                                                                className="text-sm truncate"
                                                                style={{ color: 'var(--text-primary)' }}
                                                            >
                                                                {suggestionLabel(s)}
                                                                <span style={{ color: 'var(--text-secondary)' }}>
                                                                    {' · '}
                                                                    {reg?.label ?? s.type}
                                                                    {s.placement === 'header' &&
                                                                        ` · ${t('deviceAssist.place.header')}`}
                                                                    {s.placement === 'badge' &&
                                                                        ` · ${t('deviceAssist.place.badge')}`}
                                                                    {s.placement === 'status' &&
                                                                        ` · ${t(
                                                                            s.type === 'switch'
                                                                                ? 'deviceAssist.place.statusToggle'
                                                                                : 'deviceAssist.place.status',
                                                                        )}`}
                                                                    {s.fallback && ` · ${t('deviceAssist.generic')}`}
                                                                    {s.optional &&
                                                                        ` · ${t(addon[choiceKey(s)] === undefined ? 'deviceAssist.optional' : addon[choiceKey(s)] ? 'deviceAssist.optionalOn' : 'deviceAssist.optionalOff')}`}
                                                                </span>
                                                            </div>
                                                            <div
                                                                className="text-[11px] font-mono truncate"
                                                                style={{ color: 'var(--text-secondary)' }}
                                                                title={s.datapoint}
                                                            >
                                                                {s.datapoint ||
                                                                    (s.options.streamUrlDp as string | undefined) ||
                                                                    '—'}
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => move(s.key, -1)}
                                                            disabled={i === 0}
                                                            title={t('deviceAssist.moveUp')}
                                                            className="p-1 rounded hover:opacity-70 disabled:opacity-25"
                                                            style={{ color: 'var(--text-secondary)' }}
                                                        >
                                                            <ArrowUp size={14} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => move(s.key, 1)}
                                                            disabled={i === ordered.length - 1}
                                                            title={t('deviceAssist.moveDown')}
                                                            className="p-1 rounded hover:opacity-70 disabled:opacity-25"
                                                            style={{ color: 'var(--text-secondary)' }}
                                                        >
                                                            <ArrowDown size={14} />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div
                                            className="space-y-1"
                                            data-aura-device-orientation-box
                                            style={{ opacity: shape === 'group' ? 1 : 0.5 }}
                                        >
                                            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                                {t('deviceAssist.orientation')}
                                                {shape !== 'group' && (
                                                    <span className="aura-cfg-unavailable-reason">
                                                        {' – '}
                                                        {t('deviceAssist.orientationOnlyGroup')}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex gap-2">
                                                {(
                                                    [
                                                        ['row', Columns2, 'deviceAssist.row'],
                                                        ['column', Rows2, 'deviceAssist.column'],
                                                    ] as const
                                                ).map(([value, Icon, label]) => (
                                                    <button
                                                        key={value}
                                                        type="button"
                                                        data-aura-device-orientation={value}
                                                        disabled={shape !== 'group'}
                                                        onClick={() => setOrientation(value)}
                                                        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg"
                                                        style={{
                                                            ...inputStyle,
                                                            borderColor:
                                                                orientation === value
                                                                    ? 'var(--accent)'
                                                                    : 'var(--app-border)',
                                                            color:
                                                                orientation === value
                                                                    ? 'var(--accent)'
                                                                    : 'var(--text-secondary)',
                                                        }}
                                                    >
                                                        <Icon size={14} /> {t(label)}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                            {t('deviceAssist.note')}
                                        </p>

                                        <div className="space-y-2" data-aura-device-report-box>
                                            <button
                                                type="button"
                                                data-aura-device-report
                                                onClick={() => (report ? setReport(null) : openReport())}
                                                className="flex items-center gap-1.5 text-xs hover:underline"
                                                style={{ color: 'var(--accent)' }}
                                            >
                                                <MessageSquareWarning size={13} />
                                                {t('deviceAssist.report.open')}
                                            </button>
                                            {report && (
                                                <>
                                                    <p
                                                        className="text-[11px]"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {t('deviceAssist.report.hint')}
                                                    </p>
                                                    <textarea
                                                        data-aura-device-report-text
                                                        readOnly
                                                        value={report}
                                                        rows={10}
                                                        onFocus={(e) => e.currentTarget.select()}
                                                        className="w-full text-[11px] font-mono rounded-lg px-2.5 py-1.5 aura-scroll"
                                                        style={inputStyle}
                                                    />
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            type="button"
                                                            data-aura-device-report-copy
                                                            onClick={() => void copyReport()}
                                                            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg hover:opacity-80"
                                                            style={inputStyle}
                                                        >
                                                            {copied ? <Check size={13} /> : <Copy size={13} />}
                                                            {copied
                                                                ? t('deviceAssist.report.copied')
                                                                : t('deviceAssist.report.copy')}
                                                        </button>
                                                        <a
                                                            href="https://github.com/hdering/ioBroker.aura/issues/1098"
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg hover:opacity-80"
                                                            style={{ ...inputStyle, color: 'var(--accent)' }}
                                                        >
                                                            <ExternalLink size={13} />
                                                            {t('deviceAssist.report.issue')}
                                                        </a>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    {footer}
                                </>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </ConfigModal>
    );
}
