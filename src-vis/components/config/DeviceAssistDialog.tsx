import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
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
    Pin,
    PinOff,
    RefreshCw,
    Rows2,
    Search,
    SquareStack,
} from 'lucide-react';
import { useT, type TranslationKey } from '../../i18n';
import { useConfigStore } from '../../store/configStore';
import { useDashboardStore } from '../../store/dashboardStore';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { usePopupConfigStore } from '../../store/popupConfigStore';
import { collectUsedDpIds } from '../../utils/dpReplace';
import { deviceInstance, devicePlacement, expandAliasTargets, fullyPlaced } from '../../utils/deviceAssistFilters';
import type { WidgetConfig, WidgetLayout, WidgetType } from '../../types';
import { getLayoutOptions } from '../../utils/widgetLayouts';
import { WIDGET_BY_TYPE } from '../../widgetRegistry';
import {
    cachedDeviceCatalog,
    loadDeviceCatalog,
    type DeviceCatalog,
    type DeviceCatalogStage,
} from '../../hooks/deviceObjects';
import type { DetectedDevice, DetectedPart } from '../../utils/deviceDetect';
import {
    applyHistory,
    applyLayouts,
    applyPlacements,
    buildDeviceInsert,
    defaultInsertMode,
    historyFits,
    insertShape,
    insertTiles,
    layoutChoices,
    placementChoices,
    suggestionLayout,
    suggestWidgets,
    type DeviceInsertMode,
    type DevicePlacement,
    type InsertGrid,
    type WidgetSuggestion,
} from '../../utils/deviceWidgetMap';
import { useEffectiveSettings } from '../../hooks/useEffectiveSettings';
import { useActiveLayoutId } from '../../contexts/ActiveLayoutContext';
import { DeviceAssistPreview, isPreviewDefId } from './DeviceAssistPreview';
import { instantiatePreset, commitPresetGroupDefs } from '../../utils/widgetExportImport';
import { ConfigModal } from './ConfigModal';
import { AssistCard, AssistHeader, Segmented, StatusPill } from './AssistUi';
import { getStateChecked, getStateDirect } from '../../hooks/useIoBroker';
import { addonConnected } from '../../utils/deviceProfiles';
import { copyToClipboard } from '../../utils/clipboard';
import { adapterReport, adapterReportStateIds, deviceAdapter, deviceReport } from '../../utils/deviceReport';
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

/** Pinned filter set, as in the datapoint picker (#1005): present = pinned; the dialog opens with it. */
const PINNED_FILTERS_KEY = 'aura-device-assist-filters';

interface PinnedFilters {
    adapter: string;
    kind: string;
    room: string;
    func: string;
    hidePlaced: boolean;
    unmatched: boolean;
}

function readPinnedFilters(): PinnedFilters | null {
    try {
        const raw = localStorage.getItem(PINNED_FILTERS_KEY);
        if (!raw) return null;
        const o = JSON.parse(raw) as Partial<PinnedFilters>;
        const str = (v: unknown) => (typeof v === 'string' ? v : '');
        return {
            adapter: str(o.adapter),
            kind: str(o.kind),
            room: str(o.room),
            func: str(o.func),
            hidePlaced: o.hidePlaced === true,
            unmatched: o.unmatched === true,
        };
    } catch {
        return null;
    }
}

function writePinnedFilters(f: PinnedFilters | null) {
    try {
        if (f) localStorage.setItem(PINNED_FILTERS_KEY, JSON.stringify(f));
        else localStorage.removeItem(PINNED_FILTERS_KEY);
    } catch {
        /* private mode / quota – the filters just aren't remembered */
    }
}

/** A function of the device; its settings (countdown, choices) are no kind to list or filter by. */
const isFunction = (p: DetectedPart) => p.type !== 'setting';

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
    const [initialPin] = useState(readPinnedFilters);
    const [pinned, setPinned] = useState(initialPin !== null);
    const [adapter, setAdapter] = useState(initialPin?.adapter ?? '');
    const [kind, setKind] = useState(initialPin?.kind ?? '');
    const [room, setRoom] = useState(initialPin?.room ?? '');
    const [func, setFunc] = useState(initialPin?.func ?? '');
    const [hidePlaced, setHidePlaced] = useState(initialPin?.hidePlaced ?? false);
    const [showUnmatched, setShowUnmatched] = useState(initialPin?.unmatched ?? false);
    useEffect(() => {
        writePinnedFilters(pinned ? { adapter, kind, room, func, hidePlaced, unmatched: showUnmatched } : null);
    }, [pinned, adapter, kind, room, func, hidePlaced, showUnmatched]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    // Devices ticked in the list, to insert several at once.
    const [marked, setMarked] = useState<Set<string>>(() => new Set());
    const [busy, setBusy] = useState(false);

    const rooms = useMemo(() => [...new Set(allDevices.flatMap((d) => d.rooms))].sort(), [allDevices]);
    const funcs = useMemo(() => [...new Set(allDevices.flatMap((d) => d.funcs))].sort(), [allDevices]);
    const adapters = useMemo(
        () => [...new Set(allDevices.map((d) => deviceInstance(d.id)))].sort((a, b) => a.localeCompare(b)),
        [allDevices],
    );

    // The layout's grid: the widgets are sized for it (#1098 — on a finer grid or with a larger
    // font the base sizes came out too small).
    const settings = useEffectiveSettings(useActiveLayoutId());
    const grid: InsertGrid = useMemo(
        () => ({
            rowHeight: settings.gridRowHeight ?? 20,
            snapX: settings.gridSnapX ?? settings.gridRowHeight ?? 20,
            gap: settings.gridGap ?? 10,
            fontScale: settings.fontScale ?? 1,
        }),
        [settings.gridRowHeight, settings.gridSnapX, settings.gridGap, settings.fontScale],
    );

    const partLabel = useCallback(
        (key: string, vars?: Record<string, string | number>): string => {
            const k = (key.startsWith('slot.') ? `deviceAssist.${key}` : `deviceAssist.part.${key}`) as TranslationKey;
            const v = t(k, vars);
            return v === k ? key : v;
        },
        [t],
    );
    // Device kinds by their label: rgb, hue and cie are all "Farblicht" to the user.
    const kinds = useMemo(
        () =>
            [
                ...new Set(
                    allDevices.flatMap((d) => d.parts.filter(isFunction).map((p) => partLabel(p.kind ?? p.type))),
                ),
            ].sort((a, b) => a.localeCompare(b, lang)),
        [allDevices, partLabel, lang],
    );

    // What the dashboard (tabs, popups, groups) already shows — read when the dialog
    // opens and after each insert, not on every keystroke.
    const layouts = useDashboardStore((s) => s.layouts);
    const allDefs = useGroupDefsStore((s) => s.defs);
    // The live preview's own group is not on the dashboard.
    const defs = useMemo(
        () => Object.fromEntries(Object.entries(allDefs).filter(([id]) => !isPreviewDefId(id))),
        [allDefs],
    );
    const views = usePopupConfigStore((s) => s.views);
    const placement = useMemo(() => {
        const out = new Map<string, { placed: number; total: number }>();
        if (!objects) return out;
        const used = expandAliasTargets(collectUsedDpIds({ layouts, defs, views }), objects);
        for (const d of allDevices) if (d.parts.length) out.set(d.id, devicePlacement(d, used, objects));
        return out;
    }, [layouts, defs, views, allDevices, objects]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return allDevices
            .filter((d) => showUnmatched || d.parts.length > 0)
            .filter((d) => !adapter || deviceInstance(d.id) === adapter)
            .filter((d) => !kind || d.parts.some((p) => isFunction(p) && partLabel(p.kind ?? p.type) === kind))
            .filter((d) => !room || d.rooms.includes(room))
            .filter((d) => !func || d.funcs.includes(func))
            .filter((d) => {
                if (!hidePlaced) return true;
                const pl = placement.get(d.id);
                return !pl || !fullyPlaced(pl);
            })
            .filter((d) => !q || d.name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q))
            .sort((a, b) => a.name.localeCompare(b.name, lang));
    }, [allDevices, showUnmatched, adapter, kind, partLabel, room, func, hidePlaced, placement, search, lang]);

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
    // The widget type the user swapped a suggestion to (#1098: wall thermostat as room
    // climate), per device; it holds in both modes.
    const [widgetTypes, setWidgetTypes] = useState<Record<string, WidgetType>>({});
    const typeChoice = (deviceId: string) => (key: string) => widgetTypes[`${deviceId}|${key}`];
    const baseSuggestions = useMemo(
        () => (selected && objects ? suggestWidgets(selected, objects, mode, typeChoice(selected.id)) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [selected, objects, mode, widgetTypes],
    );
    // Where the user put a suggestion (tile, header, status row, badge), per device and mode:
    // "Einzel-Widgets" starts from its own defaults again.
    const [placements, setPlacements] = useState<Record<string, DevicePlacement>>({});
    const placementKey = (deviceId: string, m: DeviceInsertMode, s: WidgetSuggestion) => `${deviceId}|${m}|${s.key}`;
    // "Verlauf" (#1098): a history chart below the tile, per device and suggestion.
    const [historyOn, setHistoryOn] = useState<Record<string, boolean>>({});
    // The layout per suggestion; keyed with the widget type, as each type has its own layouts.
    const [layoutPicks, setLayoutPicks] = useState<Record<string, WidgetLayout>>({});
    const layoutKey = (deviceId: string, s: WidgetSuggestion) => `${deviceId}|${s.key}|${s.type}`;
    const suggestions = useMemo(
        () =>
            selected
                ? applyHistory(
                      applyLayouts(
                          applyPlacements(baseSuggestions, (s) => placements[`${selected.id}|${mode}|${s.key}`]),
                          (s) => layoutPicks[layoutKey(selected.id, s)],
                      ),
                      (s) => historyOn[`${selected.id}|${s.key}`],
                  )
                : baseSuggestions,
        [baseSuggestions, placements, selected, mode, historyOn, layoutPicks],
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
        for (const s of baseSuggestions) {
            if (!s.addon || !s.datapoint) continue;
            const key = `${selectedId}|${s.key}`;
            const dp = s.datapoint;
            void getStateDirect(dp).then((st) => {
                if (live) setAddon((prev) => ({ ...prev, [key]: addonConnected(st, objects[dp]) }));
            });
        }
        return () => {
            live = false;
        };
    }, [selectedId, objects, baseSuggestions]);
    const isOn = (s: WidgetSuggestion) => choices[choiceKey(s)]?.on ?? (s.primary || addon[choiceKey(s)] === true);
    const orderOf = (s: WidgetSuggestion) => choices[choiceKey(s)]?.order ?? suggestions.indexOf(s);

    // A handful of rows — sorted per render, no memo needed.
    const ordered = [...suggestions].sort((a, b) => orderOf(a) - orderOf(b));
    const chosen = ordered.filter(isOn);
    const shape = insertShape(chosen);
    const tiles = insertTiles(chosen).tiles;
    const tileCount = tiles.length;
    // Only a tile has a layout; the header, status row and badges draw their entries themselves.
    const tileKeys = new Set(tiles.map((s) => s.key));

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
        return {
            mode: m,
            list: applyHistory(
                applyLayouts(
                    applyPlacements(
                        suggestWidgets(d, objs, m, typeChoice(d.id)),
                        (s) => placements[placementKey(d.id, m, s)],
                    ),
                    (s) => layoutPicks[layoutKey(d.id, s)],
                ),
                (s) => historyOn[`${d.id}|${s.key}`],
            ),
        };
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
            titleFor: (s) => s.title ?? partLabel(s.labelKey, s.labelVars),
            grid,
        });
        const { widget, groupDefs } = instantiatePreset({ id: 'device-assist', name: d.name, ...built });
        widget.gridPos = { ...widget.gridPos, x: 0, y: 9999 };
        commitPresetGroupDefs(groupDefs);
        return widget;
    };

    // "Vorschlag passt nicht": a Markdown report for #1098, shown to copy — never sent. For the
    // selected device or every kind of device of its adapter; values only on request.
    const [reportOpen, setReportOpen] = useState(false);
    const [reportScope, setReportScope] = useState<'device' | 'adapter'>('device');
    const [reportValues, setReportValues] = useState(false);
    const [report, setReport] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        setReportOpen(false);
        setReport(null);
        setCopied(false);
    }, [selectedId]);
    // Without a device: the adapter of the adapter filter.
    const reportAdapter = selected ? deviceAdapter(selected) : adapter ? adapter.split('.')[0] : '';
    const scope = selected ? reportScope : 'adapter';
    useEffect(() => {
        if (!reportOpen || !objects || !reportAdapter) {
            setReport(null);
            return;
        }
        let alive = true;
        setCopied(false);
        const kindInput = { adapter: reportAdapter, devices: allDevices, objects };
        const ids =
            scope === 'device' && selected
                ? Object.keys(objects).filter((id) => objects[id]?.type === 'state' && id.startsWith(`${selected.id}.`))
                : adapterReportStateIds(kindInput);
        const readValues = async (): Promise<Record<string, unknown> | undefined> => {
            if (!reportValues) return undefined;
            const out: Record<string, unknown> = {};
            const list = ids.slice(0, 2000);
            for (let i = 0; i < list.length; i += 50) {
                const chunk = list.slice(i, i + 50);
                const states = await Promise.all(
                    chunk.map((id) =>
                        getStateChecked(id, 5000)
                            .then((r) => r.state)
                            .catch(() => null),
                    ),
                );
                chunk.forEach((id, k) => (out[id] = states[k]?.val));
            }
            return out;
        };
        void readValues().then((values) => {
            if (!alive) return;
            setReport(
                scope === 'device' && selected
                    ? deviceReport({
                          device: selected,
                          objects,
                          mode,
                          suggestions: ordered.map((s) => ({ s, on: isOn(s) })),
                          version: appVersion,
                          askWhat: t('deviceAssist.report.ask'),
                          values,
                      })
                    : adapterReport({
                          ...kindInput,
                          version: appVersion,
                          askWhat: t('deviceAssist.report.askAdapter'),
                          values,
                      }),
            );
        });
        return () => {
            alive = false;
        };
        // The suggestions are read when the report is made; ticking afterwards does not redo it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reportOpen, scope, reportValues, reportAdapter, selected, objects, allDevices]);
    // copyToClipboard falls back to execCommand: over plain HTTP there is no navigator.clipboard,
    // and the button did nothing (#1098).
    const copyReport = () => {
        if (!report) return;
        try {
            copyToClipboard(report);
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
                    .list.filter((s) => s.addon && s.datapoint && !(`${d.id}|${s.key}` in reads))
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

    const reportBox = (
        <div className="space-y-2" data-aura-device-report-box>
            <button
                type="button"
                data-aura-device-report
                onClick={() => setReportOpen((v) => !v)}
                className="flex items-center gap-1.5 text-xs hover:underline text-left"
                style={{ color: 'var(--accent)' }}
            >
                <MessageSquareWarning size={13} className="shrink-0" />
                {selected
                    ? t('deviceAssist.report.open')
                    : t('deviceAssist.report.openAdapter', { adapter: reportAdapter })}
            </button>
            {reportOpen && (
                <>
                    {selected && (
                        <div className="flex gap-1">
                            {(['device', 'adapter'] as const).map((sc) => (
                                <button
                                    key={sc}
                                    type="button"
                                    data-aura-device-report-scope={sc}
                                    aria-pressed={reportScope === sc}
                                    onClick={() => setReportScope(sc)}
                                    className="text-xs px-2.5 py-1 rounded-lg"
                                    style={{
                                        ...inputStyle,
                                        ...(reportScope === sc
                                            ? {
                                                  background: 'var(--accent)',
                                                  color: '#fff',
                                                  borderColor: 'var(--accent)',
                                              }
                                            : {}),
                                    }}
                                >
                                    {sc === 'device'
                                        ? t('deviceAssist.report.scopeDevice')
                                        : t('deviceAssist.report.scopeAdapter', { adapter: reportAdapter })}
                                </button>
                            ))}
                        </div>
                    )}
                    <label
                        className="flex items-center gap-2 text-xs cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                        title={t('deviceAssist.report.valuesHint')}
                    >
                        <input
                            type="checkbox"
                            data-aura-device-report-values
                            checked={reportValues}
                            onChange={(e) => setReportValues(e.target.checked)}
                        />
                        {t('deviceAssist.report.values')}
                    </label>
                    <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('deviceAssist.report.hint')}
                    </p>
                    <textarea
                        data-aura-device-report-text
                        readOnly
                        value={report ?? t('deviceAssist.report.making')}
                        rows={10}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full text-[11px] font-mono rounded-lg px-2.5 py-1.5 aura-scroll"
                        style={inputStyle}
                    />
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            data-aura-device-report-copy
                            disabled={!report}
                            onClick={copyReport}
                            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg hover:opacity-80 disabled:opacity-40"
                            style={inputStyle}
                        >
                            {copied ? <Check size={13} /> : <Copy size={13} />}
                            {copied ? t('deviceAssist.report.copied') : t('deviceAssist.report.copy')}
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
    );

    const footer = (
        <div
            className="flex items-center gap-2 px-3 py-2 shrink-0"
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
            <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm" style={inputStyle}>
                {t('common.cancel')}
            </button>
            {markedDevices.length ? (
                <button
                    type="button"
                    data-aura-device-insert
                    onClick={() => void handleInsertMarked()}
                    disabled={busy}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-white whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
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
                    className="px-3 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: 'var(--accent)' }}
                >
                    {shape === 'group' ? t('deviceAssist.insert') : t('deviceAssist.insertSingle')}
                </button>
            )}
        </div>
    );

    const suggestionLabel = (s: WidgetSuggestion) => s.title ?? partLabel(s.labelKey, s.labelVars);
    const placeLabel = (p: DevicePlacement, s: WidgetSuggestion): TranslationKey =>
        p === 'status' && s.type === 'switch' ? 'deviceAssist.placeOpt.statusToggle' : `deviceAssist.placeOpt.${p}`;

    // What "Einfügen" would insert, drawn live next to the choices.
    const previewBuilt =
        selected && chosen.length
            ? buildDeviceInsert(selected, chosen, {
                  orientation,
                  title: groupTitle.trim() || selected.name,
                  titleFor: (s) => s.title ?? partLabel(s.labelKey, s.labelVars),
                  grid,
              })
            : null;

    const selectClass = 'flex-1 min-w-0 text-xs rounded-lg px-2 py-1.5';
    const checkStyle: React.CSSProperties = { accentColor: 'var(--accent)' };
    const fieldLabel = (text: React.ReactNode, reason?: string) => (
        <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            {text}
            {reason && (
                <span className="aura-cfg-unavailable-reason font-normal">
                    {' – '}
                    {reason}
                </span>
            )}
        </div>
    );
    const selectedPlacement = selected ? placement.get(selected.id) : undefined;
    const HeaderIcon = (chosen[0] && WIDGET_BY_TYPE[chosen[0].type]?.Icon) || Cpu;

    return (
        <ConfigModal
            title={t('deviceAssist.title')}
            maxWidth={2400}
            storageKey="aura-device-assist-v2"
            onClose={onClose}
        >
            <div data-aura-device-assist className="flex flex-col" style={{ minHeight: 0, height: '100%' }}>
                <div
                    data-aura-device-beta-notice
                    className="flex items-start gap-2 px-3 py-2 text-xs shrink-0"
                    style={{
                        background: 'color-mix(in srgb, var(--accent-yellow) 10%, transparent)',
                        borderBottom: '1px solid var(--app-border)',
                        color: 'var(--text-primary)',
                    }}
                >
                    <FlaskConical size={14} className="shrink-0 mt-px" style={{ color: 'var(--accent-yellow)' }} />
                    <span>{t('deviceAssist.betaNotice')}</span>
                </div>
                {!objects && !failed && (
                    <div
                        className="flex flex-col items-center justify-center gap-2 p-10 text-sm"
                        style={{ color: 'var(--text-secondary)' }}
                        data-aura-device-loading={stage ?? 'objects'}
                    >
                        <Loader2 size={18} className="animate-spin" />
                        {t(stage === 'detect' ? 'deviceAssist.detecting' : 'deviceAssist.loading')}
                        <span className="text-xs">{t('deviceAssist.loadingHint')}</span>
                    </div>
                )}
                {failed && (
                    <div
                        className="flex flex-col items-center justify-center gap-2 p-10 text-sm"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <AlertTriangle size={18} style={{ color: 'var(--accent-red)' }} />
                        {t('deviceAssist.loadFailed')}
                        <button type="button" onClick={reload} className="px-3 py-1 rounded-lg" style={inputStyle}>
                            {t('deviceAssist.refresh')}
                        </button>
                    </div>
                )}
                {objects && (
                    <div className="flex flex-1 gap-3 p-3 min-h-0" style={{ minHeight: 420 }}>
                        {/* ── Device list ─────────────────────────────────────────── */}
                        <div
                            className="flex flex-col w-80 shrink-0 min-h-0 rounded-xl overflow-hidden"
                            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
                        >
                            <div
                                className="p-3 space-y-2 shrink-0"
                                style={{ borderBottom: '1px solid var(--app-border)' }}
                            >
                                <label
                                    className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm"
                                    style={inputStyle}
                                >
                                    <Search size={13} style={{ color: 'var(--text-secondary)' }} />
                                    <input
                                        data-aura-device-search
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                        placeholder={t('deviceAssist.search')}
                                        className="flex-1 min-w-0 bg-transparent outline-none"
                                        autoFocus
                                    />
                                </label>
                                <div className="flex gap-2">
                                    <select
                                        data-aura-device-adapter
                                        value={adapter}
                                        onChange={(e) => setAdapter(e.target.value)}
                                        className={selectClass}
                                        style={inputStyle}
                                    >
                                        <option value="">{t('deviceAssist.allAdapters')}</option>
                                        {adapters.map((x) => (
                                            <option key={x} value={x}>
                                                {x}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        data-aura-device-kind
                                        value={kind}
                                        onChange={(e) => setKind(e.target.value)}
                                        className={selectClass}
                                        style={inputStyle}
                                    >
                                        <option value="">{t('deviceAssist.allKinds')}</option>
                                        {kinds.map((x) => (
                                            <option key={x} value={x}>
                                                {x}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div className="flex gap-2">
                                    <select
                                        data-aura-device-room
                                        value={room}
                                        onChange={(e) => setRoom(e.target.value)}
                                        className={selectClass}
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
                                        className={selectClass}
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
                                        style={checkStyle}
                                    />
                                    {t('deviceAssist.showUnmatched')}
                                </label>
                                <div className="flex items-center gap-2">
                                    <label
                                        className="flex flex-1 min-w-0 items-center gap-2 text-xs cursor-pointer"
                                        style={{ color: 'var(--text-secondary)' }}
                                        title={t('deviceAssist.hidePlacedHint')}
                                    >
                                        <input
                                            type="checkbox"
                                            data-aura-device-hide-placed
                                            checked={hidePlaced}
                                            onChange={(e) => setHidePlaced(e.target.checked)}
                                            style={checkStyle}
                                        />
                                        {t('deviceAssist.hidePlaced')}
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setPinned((v) => !v)}
                                        title={
                                            pinned
                                                ? t('deviceAssist.unpinFiltersHint')
                                                : t('deviceAssist.pinFiltersHint')
                                        }
                                        aria-pressed={pinned}
                                        data-aura-device-pin
                                        className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] shrink-0 transition-colors"
                                        style={{
                                            background: pinned
                                                ? 'color-mix(in srgb, var(--accent) 13%, transparent)'
                                                : 'transparent',
                                            color: pinned ? 'var(--accent)' : 'var(--text-secondary)',
                                            border: `1px solid ${pinned ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {pinned ? <PinOff size={11} /> : <Pin size={11} />}
                                        {pinned ? t('deviceAssist.unpinFilters') : t('deviceAssist.pinFilters')}
                                    </button>
                                </div>
                            </div>
                            <div
                                className="flex items-center gap-2 px-3 py-1.5 text-[11px] shrink-0"
                                style={{
                                    color: 'var(--text-secondary)',
                                    background: 'var(--app-bg)',
                                    borderBottom: '1px solid var(--app-border)',
                                }}
                            >
                                <input
                                    type="checkbox"
                                    data-aura-device-mark-all
                                    checked={allShownMarked}
                                    disabled={!selectable.length}
                                    title={t('deviceAssist.markAll')}
                                    aria-label={t('deviceAssist.markAll')}
                                    style={checkStyle}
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
                                    className="flex items-center gap-1 shrink-0 disabled:opacity-40"
                                >
                                    <RefreshCw size={11} className={stage ? 'animate-spin' : ''} />
                                    {t('deviceAssist.refresh')}
                                </button>
                            </div>
                            <div className="flex-1 overflow-y-auto aura-scroll p-1.5">
                                {filtered.length === 0 && (
                                    <p className="p-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                                        {t('deviceAssist.noDevices')}
                                    </p>
                                )}
                                {filtered.map((d) => {
                                    const active = d.id === selectedId;
                                    const unmatched = d.parts.length === 0;
                                    const pl = placement.get(d.id);
                                    return (
                                        <div
                                            key={d.id}
                                            className="flex items-start gap-1 rounded-lg transition-colors"
                                            style={{
                                                background: active
                                                    ? 'color-mix(in srgb, var(--accent) 14%, transparent)'
                                                    : 'transparent',
                                                opacity: unmatched ? 0.45 : 1,
                                            }}
                                        >
                                            <input
                                                type="checkbox"
                                                data-aura-device-mark={d.id}
                                                className="mt-2.5 ml-1.5 shrink-0"
                                                style={checkStyle}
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
                                                className="flex-1 min-w-0 text-left px-1.5 py-1.5 disabled:cursor-not-allowed"
                                            >
                                                <div
                                                    className="text-[13px] truncate"
                                                    style={{
                                                        color: active ? 'var(--accent)' : 'var(--text-primary)',
                                                        fontWeight: active ? 600 : 500,
                                                    }}
                                                >
                                                    {d.name}
                                                </div>
                                                <div
                                                    className="text-[10px] truncate font-mono"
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
                                                        [
                                                            ...new Set(
                                                                d.parts
                                                                    .filter(isFunction)
                                                                    .map((p) => partLabel(p.kind ?? p.type)),
                                                            ),
                                                        ].map((l) => (
                                                            <span
                                                                key={l}
                                                                className="text-[10px] px-1.5 rounded-full"
                                                                style={{
                                                                    background:
                                                                        'color-mix(in srgb, var(--accent) 14%, transparent)',
                                                                    color: 'var(--accent)',
                                                                }}
                                                            >
                                                                {l}
                                                            </span>
                                                        ))
                                                    )}
                                                    {pl && pl.placed > 0 && (
                                                        <span
                                                            data-aura-device-placed={`${pl.placed}/${pl.total}`}
                                                            className="inline-flex items-center gap-1 text-[10px] px-1.5 rounded-full"
                                                            style={{
                                                                background:
                                                                    'color-mix(in srgb, var(--accent-green) 14%, transparent)',
                                                                color: 'var(--accent-green)',
                                                            }}
                                                        >
                                                            <span
                                                                className="rounded-full"
                                                                style={{
                                                                    width: 5,
                                                                    height: 5,
                                                                    background: 'var(--accent-green)',
                                                                }}
                                                            />
                                                            {fullyPlaced(pl)
                                                                ? t('deviceAssist.placed')
                                                                : t('deviceAssist.placedPartly', pl)}
                                                        </span>
                                                    )}
                                                    {d.rooms.map((r) => (
                                                        <span
                                                            key={`r-${r}`}
                                                            className="text-[10px] px-1.5 rounded-full"
                                                            style={{
                                                                background: 'var(--app-bg)',
                                                                color: 'var(--text-secondary)',
                                                                border: '1px solid var(--app-border)',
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
                        <div className="flex-1 min-w-0 flex flex-col gap-3 min-h-0">
                            {!selected ? (
                                <div
                                    className="flex-1 flex flex-col items-center justify-center gap-3 p-6 rounded-xl text-sm text-center"
                                    style={{
                                        background: 'var(--app-surface)',
                                        border: '1px solid var(--app-border)',
                                        color: 'var(--text-secondary)',
                                    }}
                                >
                                    <span
                                        className="flex items-center justify-center rounded-xl"
                                        style={{
                                            width: 46,
                                            height: 46,
                                            background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                                            color: 'var(--accent)',
                                        }}
                                    >
                                        <Cpu size={22} />
                                    </span>
                                    <p>
                                        {markedDevices.length
                                            ? t('deviceAssist.pickBatch', { n: markedDevices.length })
                                            : t('deviceAssist.pick')}
                                    </p>
                                    {!markedDevices.length && adapter && <div className="text-left">{reportBox}</div>}
                                </div>
                            ) : (
                                <>
                                    <AssistHeader
                                        icon={HeaderIcon}
                                        over={[deviceInstance(selected.id), ...selected.rooms].join(' · ')}
                                        name={selected.name}
                                        data-aura-device-header
                                        right={
                                            <>
                                                {selectedPlacement && selectedPlacement.placed > 0 && (
                                                    <StatusPill
                                                        tone={fullyPlaced(selectedPlacement) ? 'ok' : 'warn'}
                                                        text={
                                                            fullyPlaced(selectedPlacement)
                                                                ? t('deviceAssist.placed')
                                                                : t('deviceAssist.placedPartly', selectedPlacement)
                                                        }
                                                    />
                                                )}
                                                <StatusPill
                                                    tone={chosen.length ? 'ok' : 'miss'}
                                                    text={t('deviceAssist.chosenOf', {
                                                        n: chosen.length,
                                                        total: ordered.length,
                                                    })}
                                                />
                                            </>
                                        }
                                    />
                                    <div className="flex flex-1 gap-3 min-h-0">
                                        <div className="flex-1 min-w-0 overflow-y-auto aura-scroll flex flex-col gap-3">
                                            <AssistCard
                                                title={t('deviceAssist.cardSetup')}
                                                className="shrink-0"
                                                bodyClassName="p-3 flex flex-col gap-3"
                                            >
                                                <div className="space-y-1">
                                                    {fieldLabel(
                                                        t(
                                                            shape === 'group'
                                                                ? 'deviceAssist.groupTitle'
                                                                : 'deviceAssist.tileTitle',
                                                        ),
                                                    )}
                                                    <input
                                                        data-aura-device-title
                                                        value={groupTitle}
                                                        onChange={(e) => setGroupTitle(e.target.value)}
                                                        className="w-full text-sm rounded-lg px-2.5 py-1.5"
                                                        style={inputStyle}
                                                    />
                                                </div>
                                                <div className="flex flex-wrap gap-x-6 gap-y-3">
                                                    <div
                                                        className="space-y-1"
                                                        data-aura-device-mode-box
                                                        style={{ opacity: canChooseMode ? 1 : 0.5 }}
                                                    >
                                                        {fieldLabel(
                                                            t('deviceAssist.mode'),
                                                            canChooseMode
                                                                ? undefined
                                                                : t('deviceAssist.modeOnlySeveral'),
                                                        )}
                                                        <Segmented
                                                            attr="data-aura-device-mode"
                                                            value={mode}
                                                            disabled={!canChooseMode}
                                                            onChange={(value) =>
                                                                setModeByDevice((prev) => ({
                                                                    ...prev,
                                                                    [selected.id]: value,
                                                                }))
                                                            }
                                                            options={[
                                                                {
                                                                    value: 'combined',
                                                                    icon: SquareStack,
                                                                    label: t('deviceAssist.mode.combined'),
                                                                    title: t('deviceAssist.mode.combined.hint'),
                                                                },
                                                                {
                                                                    value: 'separate',
                                                                    icon: LayoutGrid,
                                                                    label: t('deviceAssist.mode.separate'),
                                                                    title: t('deviceAssist.mode.separate.hint'),
                                                                },
                                                            ]}
                                                        />
                                                    </div>
                                                    <div
                                                        className="space-y-1"
                                                        data-aura-device-orientation-box
                                                        style={{ opacity: shape === 'group' ? 1 : 0.5 }}
                                                    >
                                                        {fieldLabel(
                                                            t('deviceAssist.orientation'),
                                                            shape === 'group'
                                                                ? undefined
                                                                : t('deviceAssist.orientationOnlyGroup'),
                                                        )}
                                                        <Segmented
                                                            attr="data-aura-device-orientation"
                                                            value={orientation}
                                                            disabled={shape !== 'group'}
                                                            onChange={setOrientation}
                                                            options={[
                                                                {
                                                                    value: 'row',
                                                                    icon: Columns2,
                                                                    label: t('deviceAssist.row'),
                                                                },
                                                                {
                                                                    value: 'column',
                                                                    icon: Rows2,
                                                                    label: t('deviceAssist.column'),
                                                                },
                                                            ]}
                                                        />
                                                    </div>
                                                </div>
                                            </AssistCard>

                                            <AssistCard
                                                title={t('deviceAssist.widgets')}
                                                aside={t('deviceAssist.chosenOf', {
                                                    n: chosen.length,
                                                    total: ordered.length,
                                                })}
                                                className="shrink-0"
                                            >
                                                {ordered.map((s, i) => {
                                                    const reg = WIDGET_BY_TYPE[s.type];
                                                    const Icon = reg?.Icon ?? Cpu;
                                                    const on = isOn(s);
                                                    const color = reg?.color ?? 'var(--accent)';
                                                    return (
                                                        <div
                                                            key={s.key}
                                                            data-suggestion-key={s.key}
                                                            data-suggestion-type={s.type}
                                                            className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3 py-1.5"
                                                            style={{
                                                                minHeight: 50,
                                                                borderTop:
                                                                    i === 0 ? undefined : '1px solid var(--app-border)',
                                                            }}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                checked={on}
                                                                className="shrink-0"
                                                                style={{ ...checkStyle, width: 15, height: 15 }}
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
                                                            <span
                                                                className="flex items-center justify-center rounded-lg shrink-0"
                                                                style={{
                                                                    width: 30,
                                                                    height: 30,
                                                                    background: `color-mix(in srgb, ${color} 14%, transparent)`,
                                                                    color,
                                                                    opacity: on ? 1 : 0.5,
                                                                }}
                                                            >
                                                                <Icon size={15} />
                                                            </span>
                                                            <div
                                                                className="min-w-0"
                                                                style={{ flex: '1 1 130px', opacity: on ? 1 : 0.5 }}
                                                            >
                                                                <div
                                                                    className="text-[13px] font-medium truncate"
                                                                    style={{ color: 'var(--text-primary)' }}
                                                                >
                                                                    {suggestionLabel(s)}
                                                                    <span
                                                                        className="font-normal"
                                                                        style={{ color: 'var(--text-secondary)' }}
                                                                    >
                                                                        {!(
                                                                            s.alternatives && s.alternatives.length > 1
                                                                        ) && ` · ${reg?.label ?? s.type}`}
                                                                        {s.fallback &&
                                                                            ` · ${t('deviceAssist.generic')}`}
                                                                        {s.addon &&
                                                                            ` · ${t(addon[choiceKey(s)] === undefined ? 'deviceAssist.optional' : addon[choiceKey(s)] ? 'deviceAssist.optionalOn' : 'deviceAssist.optionalOff')}`}
                                                                    </span>
                                                                </div>
                                                                <div
                                                                    className="text-[10px] font-mono truncate"
                                                                    style={{ color: 'var(--text-secondary)' }}
                                                                    title={s.datapoint}
                                                                >
                                                                    {s.datapoint ||
                                                                        (s.options.streamUrlDp as string | undefined) ||
                                                                        '—'}
                                                                </div>
                                                            </div>
                                                            <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
                                                                {s.historyDp && s.placement === 'tile' && (
                                                                    <label
                                                                        className="flex items-center gap-1 text-xs shrink-0"
                                                                        style={{
                                                                            color: 'var(--text-secondary)',
                                                                            opacity: historyFits(s) ? 1 : 0.5,
                                                                        }}
                                                                        title={
                                                                            historyFits(s)
                                                                                ? t('deviceAssist.historyHint', {
                                                                                      dp: s.historyDp,
                                                                                  })
                                                                                : t('deviceAssist.historyNotInLayout')
                                                                        }
                                                                    >
                                                                        <input
                                                                            type="checkbox"
                                                                            data-aura-device-history={s.key}
                                                                            checked={s.history === true}
                                                                            disabled={!on || !historyFits(s)}
                                                                            style={checkStyle}
                                                                            onChange={(e) =>
                                                                                setHistoryOn((prev) => ({
                                                                                    ...prev,
                                                                                    [`${selected.id}|${s.key}`]:
                                                                                        e.target.checked,
                                                                                }))
                                                                            }
                                                                        />
                                                                        {t('deviceAssist.history')}
                                                                    </label>
                                                                )}
                                                                {s.alternatives && s.alternatives.length > 1 && (
                                                                    <select
                                                                        data-aura-device-widget-type={s.key}
                                                                        value={s.type}
                                                                        disabled={!on}
                                                                        title={t('deviceAssist.widgetTypeHint')}
                                                                        onChange={(e) =>
                                                                            setWidgetTypes((prev) => ({
                                                                                ...prev,
                                                                                [`${selected.id}|${s.key}`]: e.target
                                                                                    .value as WidgetType,
                                                                            }))
                                                                        }
                                                                        className="text-xs rounded-lg px-1.5 py-1 shrink-0"
                                                                        style={inputStyle}
                                                                    >
                                                                        {s.alternatives.map((wt) => (
                                                                            <option key={wt} value={wt}>
                                                                                {WIDGET_BY_TYPE[wt]?.label ?? wt}
                                                                            </option>
                                                                        ))}
                                                                    </select>
                                                                )}
                                                                {layoutChoices(s).length > 1 && (
                                                                    <select
                                                                        data-aura-device-layout={s.key}
                                                                        value={suggestionLayout(s)}
                                                                        disabled={!tileKeys.has(s.key)}
                                                                        title={t(
                                                                            !on || tileKeys.has(s.key)
                                                                                ? 'deviceAssist.layoutHint'
                                                                                : 'deviceAssist.layoutOnlyTile',
                                                                        )}
                                                                        aria-label={t('wf.edit.layout')}
                                                                        onChange={(e) =>
                                                                            setLayoutPicks((prev) => ({
                                                                                ...prev,
                                                                                [layoutKey(selected.id, s)]: e.target
                                                                                    .value as WidgetLayout,
                                                                            }))
                                                                        }
                                                                        className="text-xs rounded-lg px-1.5 py-1 shrink-0 disabled:opacity-50"
                                                                        style={inputStyle}
                                                                    >
                                                                        {getLayoutOptions(s.type, t)
                                                                            .filter((l) =>
                                                                                layoutChoices(s).includes(l.value),
                                                                            )
                                                                            .map((l) => (
                                                                                <option key={l.value} value={l.value}>
                                                                                    {l.label}
                                                                                </option>
                                                                            ))}
                                                                    </select>
                                                                )}
                                                                {(() => {
                                                                    const opts = placementChoices(s, suggestions);
                                                                    if (opts.length < 2)
                                                                        return (
                                                                            <StatusPill
                                                                                tone="info"
                                                                                text={t(placeLabel('tile', s))}
                                                                            />
                                                                        );
                                                                    return (
                                                                        <select
                                                                            data-aura-device-placement={s.key}
                                                                            value={s.placement}
                                                                            disabled={!on}
                                                                            title={t('deviceAssist.placeHint')}
                                                                            onChange={(e) =>
                                                                                setPlacements((prev) => ({
                                                                                    ...prev,
                                                                                    [placementKey(
                                                                                        selected.id,
                                                                                        mode,
                                                                                        s,
                                                                                    )]: e.target
                                                                                        .value as DevicePlacement,
                                                                                }))
                                                                            }
                                                                            className="text-xs rounded-lg px-1.5 py-1 shrink-0"
                                                                            style={inputStyle}
                                                                        >
                                                                            {opts.map((p) => (
                                                                                <option key={p} value={p}>
                                                                                    {t(placeLabel(p, s))}
                                                                                </option>
                                                                            ))}
                                                                        </select>
                                                                    );
                                                                })()}
                                                                <div
                                                                    className="flex shrink-0 rounded-lg overflow-hidden"
                                                                    style={{ border: '1px solid var(--app-border)' }}
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => move(s.key, -1)}
                                                                        disabled={i === 0}
                                                                        title={t('deviceAssist.moveUp')}
                                                                        className="p-1 hover:opacity-70 disabled:opacity-25"
                                                                        style={{ color: 'var(--text-secondary)' }}
                                                                    >
                                                                        <ArrowUp size={13} />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => move(s.key, 1)}
                                                                        disabled={i === ordered.length - 1}
                                                                        title={t('deviceAssist.moveDown')}
                                                                        className="p-1 hover:opacity-70 disabled:opacity-25"
                                                                        style={{
                                                                            color: 'var(--text-secondary)',
                                                                            borderLeft: '1px solid var(--app-border)',
                                                                        }}
                                                                    >
                                                                        <ArrowDown size={13} />
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </AssistCard>

                                            <p className="text-[11px] px-1" style={{ color: 'var(--text-secondary)' }}>
                                                {t('deviceAssist.note')}
                                            </p>

                                            <div className="px-1 pb-1">{reportBox}</div>
                                        </div>

                                        {/* ── Live preview ─────────────────────────────────── */}
                                        <AssistCard
                                            title={t('deviceAssist.preview')}
                                            className="shrink-0"
                                            style={{ width: '44%' }}
                                            bodyClassName="overflow-y-auto aura-scroll p-3 flex flex-col gap-3"
                                            bodyStyle={{ flex: 1, minHeight: 0 }}
                                            data-aura-device-preview-card
                                        >
                                            {previewBuilt ? (
                                                <DeviceAssistPreview built={previewBuilt} maxHeight={560} />
                                            ) : (
                                                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                                    {t('deviceAssist.noneChosen')}
                                                </p>
                                            )}
                                            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('deviceAssist.previewHint')}
                                            </p>
                                        </AssistCard>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                )}
                {objects && (selected || markedDevices.length > 0) && footer}
            </div>
        </ConfigModal>
    );
}
