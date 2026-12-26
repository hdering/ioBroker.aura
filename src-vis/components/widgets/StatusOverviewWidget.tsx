import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
    Bell,
    Check,
    ShieldCheck,
    TriangleAlert,
    BatteryLow,
    DoorOpen,
    Lightbulb,
    WifiOff,
    CloudOff,
    Siren,
    RefreshCw,
    BatteryFull,
    Wifi,
    History,
    Hand,
    Zap,
    RotateCcw,
    Clock,
    Download,
    type LucideIcon,
} from 'lucide-react';
import type { WidgetProps, ioBrokerState } from '../../types';
import { runAsOne, runGuarded, useWidgetPinGate } from '../../hooks/widgetPinGate';
import {
    useIoBroker,
    setStateDirect,
    setStateDirectAsync,
    getStateDirect,
    getObjectDirect,
    sendToDirect,
} from '../../hooks/useIoBroker';
import { useConnectionLost } from '../../hooks/useConnectionLost';
import { NS } from '../../utils/namespace';
import { askUntilAnswered } from '../../utils/askAdapter';
import { useT, type TranslationKey } from '../../i18n';
import {
    ensureDatapointCache,
    fetchDatapointEntries,
    rememberDatapointEntries,
    type DatapointEntry,
} from '../../hooks/useDatapointList';
import { useConfigStore } from '../../store/configStore';
import { useContentAutoHeight } from '../../hooks/useContentAutoHeight';
import {
    loadDeviceModelIndex,
    loadBatteryLibrary,
    resolveBatteryType,
    resolveDeviceIdForDp,
    loadBatteryDeviceTest,
    type BatteryResolution,
    type BatteryTypeOverride,
    type DeviceModel,
} from '../../utils/batteryLibrary';

const EMPTY_HIDDEN: string[] = [];
import {
    customDeviceName,
    discoverStatusCandidates,
    discoveryOptions,
    STATUS_DISCOVERY_KEYS,
    evaluateItem,
    compareItems,
    isStatusLoading,
    CATEGORY_ORDER,
    isCategoryOn,
    SEVERITY_COLOR,
    LATCH_CATEGORIES,
    latchEnabled,
    latchRemembers,
    latchKind,
    batteryLimit,
    batteryLevelUnit,
    batteryKindsOf,
    isSingleCell,
    parseLatchList,
    applyLatch,
    countsAsHint,
    isAdapterCategory,
    parseIgnoredList,
    ignoredItem,
    latchFacts,
    latchFactList,
    formatLatchLevel,
    formatDay,
    defaultRowParts,
    resolveRowParts,
    tableHeaderLabel,
    type ResolvedRowPart,
    type StatusRowPartKey,
    type StatusRowSlot,
    hashString,
    actionsFor,
    fillRowTemplate,
    typedActionValue,
    coerceActionValue,
    deviceIdFallback,
    historyCategories,
    parseHistory,
    historyPassesScope,
    selectHistory,
    formatAgo,
    formatSpan,
    formatDateTime,
    weakSpan,
    lifetimeSpan,
    formatLevels,
    reopenCommand,
    type HistoryEntry,
    type HistoryRow,
    type CategoryKey,
    type LatchEntry,
    type LatchWatch,
    type StatusItem,
    type StatusOverviewOptions,
    type StatusRowAction,
    type StatusCandidate,
    isPreviewWidgetId,
} from '../../utils/statusOverview';
import { useSharedTemplateMode } from '../../contexts/RenderTransformContext';
import { useProbeFill, PROBE_FILL_NAME } from '../../utils/probeContext';
import { headerShowsStatusHints, statusKey, statusSeverityKey, STATUS_LIGHTS_OFF } from '../../utils/headerItems';
import { publishWidgetValues } from '../../store/widgetValuesStore';
import { useProvideWidgetAction } from '../../store/widgetActionsStore';
import { useConfirmGate } from '../../hooks/useConfirmAction';
import { ConfirmOverlay } from './ConfirmOverlay';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { ListHeaderBox, LIST_TITLE_CLS } from '../layout/ListHeaderBox';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { formatItemName, finishItemName, hasLiveToken } from '../../utils/nameFilter';
import { useDpTokenResolver } from './DynamicTitle';
import { useRowPopup } from '../../hooks/useRowPopup';
import { useDpNameVarsList } from '../../hooks/useDpNameVars';

/**
 * The title row of both status components: title left, then the header items
 * (#676) and the widget's own count chip at the end. A spacer stands in for a
 * hidden title, so the right items and the chip still end up on the right.
 */
function StatusTitleRow({
    config,
    showTitle,
    children,
}: {
    config: WidgetProps['config'];
    showTitle: boolean;
    children?: ReactNode;
}) {
    const titleAlign = (config.options?.titleAlign as string | undefined) ?? 'left';
    return (
        <HeaderGroup>
            <TitleRow align={titleAlign} className="flex items-center gap-2 mb-1.5 shrink-0 min-w-0">
                {showTitle ? (
                    <p
                        className="aura-widget-title text-xs font-semibold truncate min-w-0"
                        style={{
                            '--aura-title-color': 'var(--text-secondary)',
                            // Grows to push the chip right, but shrinks from its own width
                            // like the header items — a narrow card keeps a bit of both.
                            flex: '1 1 auto',
                            textAlign: titleAlign as CSSProperties['textAlign'],
                        }}
                    >
                        {config.title}
                    </p>
                ) : (
                    <span className="flex-1" />
                )}
                <HeaderSlotsInline />
                {children}
            </TitleRow>
            <HeaderSlotsRow2 />
        </HeaderGroup>
    );
}

type TFn = ReturnType<typeof useT>;

/** Per-category icon + label (translation key) used in section headers and rows. */
const CATEGORY_META: Record<CategoryKey, { Icon: LucideIcon; labelKey: TranslationKey }> = {
    alarm: { Icon: Siren, labelKey: 'statusOverview.cat.alarm' },
    window: { Icon: DoorOpen, labelKey: 'statusOverview.cat.window' },
    unreach: { Icon: WifiOff, labelKey: 'statusOverview.cat.unreach' },
    battery: { Icon: BatteryLow, labelKey: 'statusOverview.cat.battery' },
    light: { Icon: Lightbulb, labelKey: 'statusOverview.cat.light' },
    update: { Icon: Download, labelKey: 'statusOverview.cat.update' },
};

/** Compact "how long ago" for open windows, e.g. "gerade", "seit 5 min", "seit 2 h". */
function formatSince(lc: number, t: TFn): string {
    const sec = Math.round((Date.now() - lc) / 1000);
    if (sec < 60) return t('statusOverview.since.now');
    const min = Math.round(sec / 60);
    if (min < 60) return t('statusOverview.since.min', { n: min });
    const h = Math.round(min / 60);
    if (h < 24) return t('statusOverview.since.h', { n: h });
    const d = Math.round(h / 24);
    return t('statusOverview.since.d', { n: d });
}

/**
 * How long the widget waits for the last datapoint values before it shows what it has.
 * A getState round-trip has no timeout of its own, so a request lost on a dropped socket
 * would otherwise keep the widget spinning forever.
 */
const LOADING_GRACE_MS = 20000;

type Candidate = StatusCandidate;

/**
 * The adapter discovers the candidates in its own object DB (#882), so a phone loads a
 * few kB instead of every object. While it does not answer (restarting after an update,
 * busy) it is asked again with growing pauses — never replaced by downloading the whole
 * object DB, which on a large installation stalled the js-controller for minutes
 * (utils/askAdapter). null = it answered, but without candidates (an error, no
 * permission) — only then does the widget discover on its own. undefined = cancelled.
 */
async function discoverOnAdapter(
    opts: StatusOverviewOptions,
    overrides: Record<string, BatteryTypeOverride> | undefined,
    isCancelled: () => boolean,
): Promise<{ candidates: Candidate[]; devices: Map<string, DeviceModel> } | null | undefined> {
    const res = await askUntilAnswered(
        () =>
            sendToDirect<{ ok?: boolean; candidates?: Candidate[]; devices?: DeviceModel[] }>(
                NS,
                'statusDiscover',
                { opts: discoveryOptions(opts), overrides: overrides ?? {} },
                15000,
            ),
        isCancelled,
    );
    if (res === undefined) return undefined;
    if (!res || typeof res !== 'object' || !('ok' in res) || !res.ok || !Array.isArray(res.candidates)) {
        return null;
    }
    return { candidates: res.candidates, devices: new Map((res.devices ?? []).map((d) => [d.id, d])) };
}

/** Registrations already sent in this page, per widget+category → hash (no repeat writes). */
const sentRegistrations = new Map<string, string>();
/** A registration older than this is renewed, so the adapter does not age it out. */
const REGISTRATION_REFRESH_MS = 24 * 3600 * 1000;

/** status.<cat>.sources → { [widgetId]: { hash, ts } } (garbage → {}). */
function parseSources(val: unknown): Record<string, { hash?: string; ts?: number }> {
    if (typeof val !== 'string' || !val) return {};
    try {
        const o = JSON.parse(val);
        return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch {
        return {};
    }
}

/** How long an armed button waits for the confirming second tap. */
const ARM_MS = 3000;

/**
 * A small button at the end of a row. With `confirm` the first tap only arms it
 * (label turns into "Wirklich?") and a second tap within 3 s runs it — touch-friendly,
 * and no window.confirm, which would block the whole page (and a wall tablet's kiosk).
 */
function RowButton({
    label,
    ariaLabel,
    title,
    confirm,
    confirmLabel,
    color,
    kind,
    disabled,
    onRun,
}: {
    /** Text, or an icon (then name it with ariaLabel). */
    label: React.ReactNode;
    ariaLabel?: string;
    title?: string;
    confirm?: boolean;
    confirmLabel?: string;
    color: string;
    /** Adds the class aura-status-action-<kind> (ack, snooze, ignore, unignore). */
    kind?: string;
    disabled?: boolean;
    onRun: () => void;
}) {
    const tr = useT();
    const [armed, setArmed] = useState(false);
    useEffect(() => {
        if (!armed) return;
        const t = setTimeout(() => setArmed(false), ARM_MS);
        return () => clearTimeout(t);
    }, [armed]);
    return (
        <button
            type="button"
            className={`aura-status-action${kind ? ` aura-status-action-${kind}` : ''} shrink-0 rounded px-1.5 text-[10px] font-semibold leading-[14px] border transition-colors`}
            title={title}
            aria-label={armed ? undefined : ariaLabel}
            disabled={disabled}
            style={{
                color: armed ? 'var(--widget-bg, var(--app-surface))' : color,
                background: armed ? color : 'transparent',
                borderColor: `color-mix(in srgb, ${color} 45%, transparent)`,
                opacity: disabled ? 0.5 : undefined,
                pointerEvents: disabled ? 'none' : undefined,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
                e.stopPropagation();
                if (confirm && !armed) {
                    setArmed(true);
                    return;
                }
                setArmed(false);
                onRun();
            }}
        >
            {armed ? confirmLabel || tr('statusOverview.confirm') : label}
        </button>
    );
}

/** How long an armed button of the two-line row waits for the second tap. */
const ARM_MS_TWO_LINE = 4000;
/** A close that the adapter never answers gives the button back after this. */
const BUSY_MAX_MS = 6000;

/**
 * The touch-sized button of the two-line layout (`twoline`). `tone` 'confirm'
 * is the green "Gewechselt"/"Quittieren"; armed it fills green and asks once more.
 * While the write is out it is disabled and shows "…" — the row then disappears
 * with the adapter's updated list, in every open browser at once.
 */
function TwoLineButton({
    label,
    title,
    confirm,
    confirmLabel,
    tone,
    color,
    kind,
    disabled,
    onRun,
}: {
    label: string;
    title?: string;
    confirm?: boolean;
    confirmLabel?: string;
    tone: 'neutral' | 'confirm';
    /** Own colour for text and border (latchActionColors), instead of the tone's. */
    color?: string;
    /** Adds the class aura-status-action-<kind> (ack, snooze, ignore, unignore). */
    kind?: string;
    disabled?: boolean;
    onRun: () => void | Promise<void>;
}) {
    const tr = useT();
    const [armed, setArmed] = useState(false);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        if (!armed) return;
        const t = setTimeout(() => setArmed(false), ARM_MS_TWO_LINE);
        return () => clearTimeout(t);
    }, [armed]);
    useEffect(() => {
        if (!busy) return;
        const t = setTimeout(() => setBusy(false), BUSY_MAX_MS);
        return () => clearTimeout(t);
    }, [busy]);
    const strong =
        color || (tone === 'confirm' ? 'var(--accent-green, #22c55e)' : 'var(--accent, var(--text-primary))');
    const off = disabled || busy;
    return (
        <button
            type="button"
            className={`aura-status-action aura-status-action-lg${kind ? ` aura-status-action-${kind}` : ''} shrink-0 text-xs leading-tight border transition-colors`}
            title={title}
            disabled={off}
            style={{
                padding: '6px 10px',
                minHeight: 28,
                borderRadius: 8,
                fontWeight: tone === 'confirm' ? 600 : 500,
                whiteSpace: 'nowrap',
                color: armed ? '#fff' : color || tone === 'confirm' ? strong : 'var(--text-primary)',
                background: armed ? strong : 'transparent',
                borderColor: armed || color || tone === 'confirm' ? strong : 'var(--widget-border)',
                opacity: off ? 0.5 : undefined,
                pointerEvents: off ? 'none' : undefined,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
                e.stopPropagation();
                if (confirm && !armed) {
                    setArmed(true);
                    return;
                }
                setArmed(false);
                const r = onRun();
                if (r && typeof (r as Promise<void>).then === 'function') setBusy(true);
            }}
        >
            {busy ? '…' : armed ? confirmLabel || tr('statusOverview.confirm') : label}
        </button>
    );
}

const DISMISS_TITLE_KEY: TranslationKey = 'statusOverview.dismissTitle';

/**
 * Line 2 starts with the reading: "Batterie schwach (1,2 V)", "Batterie bei 3 %", "Geöffnet".
 * A quiet remembered battery says what it was and what it reads now —
 * "Batterie war schwach (1,1 V), jetzt 1,6 V" (#1017).
 */
function readingFor(item: StatusItem, t: TFn): string {
    if (item.category !== 'battery' || item.severity === 'ok') return item.label;
    const l = item.latch;
    const lowest = l?.level !== undefined && l.unit ? formatLatchLevel(l.level, l.unit, t) : null;
    if (l && !l.active) {
        const now = /\d\s*(%|m?V)$/.test(item.label) ? item.label : null;
        const was = lowest
            ? t('statusOverview.reading.wasWeakLevel', { level: lowest })
            : t('statusOverview.reading.wasWeak');
        return now ? `${was}, ${t('statusOverview.reading.now', { value: now })}` : was;
    }
    if (/%$/.test(item.label)) return t('statusOverview.reading.at', { value: item.label });
    return lowest ? t('statusOverview.reading.weakLevel', { level: lowest }) : t('statusOverview.reading.weak');
}

function StatusOverviewLive({ config, editMode }: WidgetProps) {
    const { subscribe, getState } = useIoBroker();
    // Commands and row actions sit behind the widget's PIN (options.actionPin). With a
    // PIN the row gets no busy state: a cancelled prompt would leave it spinning.
    const pinGate = useWidgetPinGate();
    const guardedCmd = (id: string, val: string) =>
        pinGate ? void runGuarded(pinGate, id, () => void setStateDirectAsync(id, val)) : setStateDirectAsync(id, val);
    // Without a connection nothing is being watched: "Alles in Ordnung" would only
    // repeat the last verdict, so the all-clear turns into "Status unbekannt".
    const connectionLost = useConnectionLost() !== null;
    const overrides = useConfigStore((s) => s.frontend.batteryTypeOverrides);
    const overridesKey = JSON.stringify(overrides ?? {});
    const hiddenDevices = useConfigStore((s) => s.frontend.batteryHiddenDevices) ?? EMPTY_HIDDEN;
    // Global reachability escape hatch — merged into the effective options.
    const offlineExtraPatterns = useConfigStore((s) => s.frontend.offlineExtraPatterns);
    const offlineInvert = useConfigStore((s) => s.frontend.offlineInvert);
    const opts = useMemo(
        () => ({ ...((config.options ?? {}) as StatusOverviewOptions), offlineExtraPatterns, offlineInvert }),
        [config.options, offlineExtraPatterns, offlineInvert],
    );
    const layout = config.layout ?? 'default';
    // Row click -> detail popup for that datapoint (issue #524). StatusItem carries no
    // role, so the resolver looks it up in the datapoint cache this widget already loads.
    const rowPopup = useRowPopup(config, opts, editMode);
    const hiddenKey = hiddenDevices.join(',');
    const deviceNamesKey = JSON.stringify(opts.deviceNames ?? {});
    const hiddenSet = useMemo(() => new Set(hiddenDevices), [hiddenKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const [candidates, setCandidates] = useState<Candidate[]>([]);
    const [states, setStates] = useState<Record<string, ioBrokerState | null>>({});
    // Discovery finished (the datapoint cache is in) — see the loading block below.
    const [discovered, setDiscovered] = useState(false);
    // The battery gate knows the device models (second discovery pass) — until then the
    // adapter registration waits, so it never sees a list without the classic devices.
    const [batteryGateDone, setBatteryGateDone] = useState(false);
    // Grace period for the outstanding values expired (LOADING_GRACE_MS).
    const [settled, setSettled] = useState(false);
    const [batteryInfo, setBatteryInfo] = useState<
        Record<
            string,
            {
                deviceId: string;
                type: string | null;
                quantity: number;
                deviceName: string;
                source: BatteryResolution['source'];
            }
        >
    >({});

    // ── Discovery ────────────────────────────────────────────────────────────
    // Re-run only when the scope-relevant options change (not on every render).
    const scopeKey = JSON.stringify(STATUS_DISCOVERY_KEYS.map((k) => opts[k]));
    // Device/channel models above the candidates, when the adapter discovered them —
    // battery type, hidden devices and row actions then need no device index of their own.
    const [serverDevices, setServerDevices] = useState<Map<string, DeviceModel> | null>(null);
    useEffect(() => {
        let cancelled = false;
        setDiscovered(false);
        setBatteryGateDone(false);
        discoverOnAdapter(opts, overrides, () => cancelled).then((remote) => {
            if (cancelled || remote === undefined) return;
            if (remote) {
                rememberDatapointEntries(remote.candidates.map((c) => c.dp));
                setServerDevices(remote.devices);
                setCandidates(remote.candidates);
                setDiscovered(true);
                setBatteryGateDone(true);
                return;
            }
            setServerDevices(null);
            ensureDatapointCache({ background: true }).then((cache) => {
                if (cancelled) return;
                const run = (isBatteryDevice?: (deviceId: string) => boolean) => {
                    setCandidates(discoverStatusCandidates(cache, opts, isBatteryDevice));
                    setDiscovered(true);
                };
                // First pass with the voltage gate only; classic HomeMatic battery devices
                // (no voltage, known by model) join once the device index and library are in.
                // The second pass only adds rows, so no mains actuator flickers in.
                run();
                if (opts.catBattery === false) {
                    setBatteryGateDone(true);
                    return;
                }
                loadBatteryDeviceTest(overrides).then((test) => {
                    if (cancelled) return;
                    if (test) run(test);
                    setBatteryGateDone(true);
                });
            });
        });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scopeKey, overridesKey]);

    // ── Live subscriptions on the matched datapoints ───────────────────────────
    const candidateKey = candidates.map((c) => c.dp.id).join(',');
    useEffect(() => {
        if (candidates.length === 0) {
            setStates({});
            return;
        }
        candidates.forEach((c) => getState(c.dp.id).then((s) => setStates((prev) => ({ ...prev, [c.dp.id]: s }))));
        const unsubs = candidates.map((c) =>
            subscribe(c.dp.id, (s) => setStates((prev) => ({ ...prev, [c.dp.id]: s }))),
        );
        return () => unsubs.forEach((u) => u());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [candidateKey]);

    // Safety valve for the loading state: getState has no timeout of its own, so a
    // reply lost on a flaky connection would leave the widget spinning for good.
    useEffect(() => {
        setSettled(false);
        if (!discovered) return;
        const t = setTimeout(() => setSettled(true), LOADING_GRACE_MS);
        return () => clearTimeout(t);
    }, [discovered, candidateKey]);

    // ── Battery type resolution (device model → library, manual override first) ──
    const batteryCandidates = useMemo(() => candidates.filter((c) => c.cat === 'battery'), [candidates]);
    // Show battery type/quantity next to low batteries by default; opt out with batteryTypeEnabled=false.
    const wantBatteryTypes = opts.batteryTypeEnabled !== false;
    // Device-id resolution is also needed (without the library) when devices are hidden,
    // and for the remembered batteries: the adapter's list and its events name the
    // device ("Garage Oeffner Golf"), not the LOW_BAT datapoint.
    // Voltages need the battery type as well: a device on one 1.5 V cell (1× AAA) has
    // its own limit (#1009).
    const kindsCounted = batteryKindsOf(opts);
    const wantVoltCells = kindsCounted.has('volt') || kindsCounted.has('millivolt');
    const wantBatteryLib = wantBatteryTypes || wantVoltCells;
    const needBatteryMeta = wantBatteryLib || hiddenDevices.length > 0 || latchEnabled(opts, 'battery');
    const batteryCandKey = batteryCandidates.map((c) => c.dp.id).join(',');
    useEffect(() => {
        if (!needBatteryMeta || batteryCandidates.length === 0) {
            setBatteryInfo({});
            return;
        }
        let cancelled = false;
        Promise.all([
            serverDevices ?? loadDeviceModelIndex(),
            wantBatteryLib ? loadBatteryLibrary() : Promise.resolve(null),
        ]).then(([index, lib]) => {
            if (cancelled) return;
            const info: Record<
                string,
                {
                    deviceId: string;
                    type: string | null;
                    quantity: number;
                    deviceName: string;
                    source: BatteryResolution['source'];
                }
            > = {};
            for (const c of batteryCandidates) {
                if (lib) {
                    const r = resolveBatteryType(c.dp.id, index, lib, overrides);
                    info[c.dp.id] = {
                        deviceId: r.deviceId,
                        type: r.type,
                        quantity: r.quantity,
                        deviceName: index.get(r.deviceId)?.name || c.dp.name,
                        source: r.source,
                    };
                } else {
                    const deviceId = resolveDeviceIdForDp(c.dp.id, index);
                    info[c.dp.id] = {
                        deviceId,
                        type: null,
                        quantity: 1,
                        deviceName: index.get(deviceId)?.name || c.dp.name,
                        source: null,
                    };
                }
            }
            setBatteryInfo(info);
        });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [batteryCandKey, needBatteryMeta, wantBatteryLib, overridesKey, serverDevices]);

    /** The datapoint as the battery limits read it: marked when the device runs on one 1.5 V cell (#1009). */
    const cellDp = useCallback(
        (dp: DatapointEntry): DatapointEntry => {
            const bi = batteryInfo[dp.id];
            return bi && isSingleCell(bi.type, bi.quantity) ? { ...dp, singleCell: true } : dp;
        },
        [batteryInfo],
    );

    // ── Remembered hints (latch) ───────────────────────────────────────────────
    // The adapter keeps the entries (lib/statusLatch.js), so every browser shows the
    // same list and a closed entry disappears everywhere at once. Nothing here runs
    // unless latchBattery/latchUnreach/latchAlarm is switched on.
    const latchCats = useMemo(() => LATCH_CATEGORIES.filter((c) => latchEnabled(opts, c)), [opts]);
    const latchCatKey = latchCats.join(',');
    const [latchLists, setLatchLists] = useState<Partial<Record<CategoryKey, Map<string, LatchEntry>>>>({});
    useEffect(() => {
        if (latchCats.length === 0) {
            setLatchLists({});
            return;
        }
        const unsubs = latchCats.map((cat) => {
            const id = `${NS}.status.${cat}.list`;
            const apply = (s: ioBrokerState | null) =>
                setLatchLists((prev) => ({ ...prev, [cat]: parseLatchList(s?.val) }));
            getState(id).then(apply);
            return subscribe(id, apply);
        });
        return () => unsubs.forEach((u) => u());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [latchCatKey]);

    // Ignored datapoints (adapter, status.<cat>.ignored) — hidden in every widget,
    // latch or not: an ignore is meant for the whole installation.
    const [ignoredLists, setIgnoredLists] = useState<Partial<Record<CategoryKey, Set<string>>>>({});
    useEffect(() => {
        const unsubs = LATCH_CATEGORIES.map((cat) => {
            const id = `${NS}.status.${cat}.ignored`;
            const apply = (s: ioBrokerState | null) =>
                setIgnoredLists((prev) => ({ ...prev, [cat]: parseIgnoredList(s?.val) }));
            getState(id).then(apply);
            return subscribe(id, apply);
        });
        return () => unsubs.forEach((u) => u());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Tell the adapter which datapoints this widget watches, so it remembers them
    // while no browser is open. Sent only when it changed (or once a day, so the
    // adapter does not forget a widget that is still there).
    const prevLatchCats = useRef<string[]>([]);
    // A preview (assistant dialog, popup-view editor with a sample datapoint) is no
    // widget the adapter should watch for — it would outlive the dialog (#1131).
    const templateMode = useSharedTemplateMode();
    const isPreview = isPreviewWidgetId(config.id ?? '') || templateMode === 'template';
    const batteryInfoReady = !needBatteryMeta || batteryCandidates.length === 0 || Object.keys(batteryInfo).length > 0;
    useEffect(() => {
        if (!discovered || !batteryGateDone || !batteryInfoReady || isPreview) return;
        const source = config.id;
        if (!source) return;
        const send = (cat: CategoryKey, watch: LatchWatch[]) => {
            const payload = {
                source,
                cat,
                settings: {
                    recheckDays: opts.latchRecheckDays ?? 7,
                    autoClose: opts.latchAutoClose === true,
                    // Batteries without the Merkliste: record the changes only (#1018).
                    ...(latchRemembers(opts, cat) ? {} : { remember: false }),
                },
                watch,
            };
            const hash = hashString(JSON.stringify(payload));
            const key = `${source}:${cat}`;
            if (sentRegistrations.get(key) === hash) return;
            sentRegistrations.set(key, hash);
            const write = () => setStateDirect(`${NS}.status.register`, JSON.stringify({ ...payload, hash }), false);
            if (watch.length === 0) {
                write();
                return;
            }
            // Another browser (or an earlier visit) may already have sent the same.
            getStateDirect(`${NS}.status.${cat}.sources`)
                .then((s) => {
                    const known = parseSources(s?.val)[source];
                    if (known?.hash === hash && Date.now() - (known.ts ?? 0) < REGISTRATION_REFRESH_MS) return;
                    write();
                })
                .catch(write);
        };
        for (const cat of latchCats) {
            const watch: LatchWatch[] = [];
            for (const c of candidates) {
                if (c.cat !== cat) continue;
                const bi = cat === 'battery' ? batteryInfo[c.dp.id] : undefined;
                if (bi?.deviceId && hiddenSet.has(bi.deviceId)) continue;
                const kind = latchKind(c.dp, cat, opts);
                watch.push({
                    id: c.dp.id,
                    kind,
                    // Voltages watch in their own unit (V / mV) against the volt threshold (#1000).
                    ...(kind === 'pct' ? { threshold: batteryLimit(cellDp(c.dp), opts) } : {}),
                    ...(kind === 'pct' && batteryLevelUnit(c.dp) !== '%' ? { levelUnit: batteryLevelUnit(c.dp) } : {}),
                    name: customDeviceName(c.dp.id, opts.deviceNames) ?? (bi?.deviceName || c.dp.name),
                    ...(c.dp.rooms[0] ? { room: c.dp.rooms[0] } : {}),
                    ...(c.level ? { levelId: c.level.id, levelUnit: c.level.unit } : {}),
                });
            }
            send(cat, watch);
        }
        // Switched off while this page was open → withdraw the registration.
        for (const cat of prevLatchCats.current) {
            if (!latchCats.includes(cat as CategoryKey)) send(cat as CategoryKey, []);
        }
        prevLatchCats.current = latchCats;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        discovered,
        batteryGateDone,
        batteryInfoReady,
        latchCatKey,
        candidateKey,
        batteryInfo,
        hiddenKey,
        opts.batteryThreshold,
        opts.batteryVoltThreshold,
        opts.batteryVoltThreshold1Cell,
        opts.latchRecheckDays,
        opts.latchAutoClose,
        opts.latchBattery,
        deviceNamesKey,
        config.id,
        isPreview,
    ]);

    // Publish the content (#798): the adapter evaluates the values itself, open browser
    // or not — but which datapoints belong here needs objects, enums and the battery
    // gate, so that list comes from here. Sent when it changed; the adapter keeps it in
    // the channel (native.statusHash), so a reload does not send it again.
    useEffect(() => {
        if (!opts.publishCount || !discovered || !batteryGateDone || !batteryInfoReady || isPreview) return;
        const source = config.id;
        if (!source) return;
        const items = candidates
            .filter((c) => {
                if (c.cat !== 'battery') return true;
                const did = batteryInfo[c.dp.id]?.deviceId;
                return !(did && hiddenSet.has(did));
            })
            .map((c) => ({
                id: c.dp.id,
                cat: c.cat,
                name: customDeviceName(c.dp.id, opts.deviceNames) ?? c.dp.name,
                ...(c.dp.rooms[0] ? { room: c.dp.rooms[0] } : {}),
                ...(c.dp.role ? { role: c.dp.role } : {}),
                ...(c.dp.type ? { type: c.dp.type } : {}),
                ...(c.dp.unit ? { unit: c.dp.unit } : {}),
                ...(Number.isFinite(c.dp.min) ? { min: c.dp.min } : {}),
                ...(Number.isFinite(c.dp.max) ? { max: c.dp.max } : {}),
                ...(c.dp.states && Object.keys(c.dp.states).length ? { states: c.dp.states } : {}),
                ...(cellDp(c.dp).singleCell ? { singleCell: true } : {}),
            }));
        const hash = hashString(JSON.stringify(items));
        const key = `${source}:publish`;
        if (sentRegistrations.get(key) === hash) return;
        sentRegistrations.set(key, hash);
        getObjectDirect(`${NS}.lists.${source}`)
            .then((obj) => {
                if ((obj as { native?: { statusHash?: string } } | null)?.native?.statusHash === hash) return;
                setStateDirect(`${NS}.status.register`, JSON.stringify({ source, publish: true, items, hash }), false);
            })
            .catch(() => sentRegistrations.delete(key));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        opts.publishCount,
        discovered,
        batteryGateDone,
        batteryInfoReady,
        candidateKey,
        batteryInfo,
        hiddenKey,
        deviceNamesKey,
        config.id,
        isPreview,
    ]);

    // Device ids for the {device}/{serial} placeholders of the row actions. The device
    // index is shared and cached; it is only loaded when a widget has row actions.
    const hasRowActions = (opts.rowActions?.length ?? 0) > 0;
    const [deviceIndex, setDeviceIndex] = useState<Awaited<ReturnType<typeof loadDeviceModelIndex>> | null>(null);
    useEffect(() => {
        // After the discovery: what the adapter sent covers every row.
        if (!hasRowActions || !discovered) return;
        if (serverDevices) {
            setDeviceIndex(serverDevices);
            return;
        }
        let cancelled = false;
        loadDeviceModelIndex().then((idx) => {
            if (!cancelled) setDeviceIndex(idx);
        });
        return () => {
            cancelled = true;
        };
    }, [hasRowActions, discovered, serverDevices]);

    // ── Evaluate → attention items ─────────────────────────────────────────────
    const sortBy = opts.sortBy ?? 'severity';
    const showAll = opts.valueFilter === 'all';
    const t = useT();
    const discoveredItems = useMemo<StatusItem[]>(() => {
        const out: StatusItem[] = [];
        const now = Date.now();
        for (const c of candidates) {
            const s = states[c.dp.id];
            if (s === undefined) continue; // not loaded yet
            // Hidden battery devices never appear.
            if (c.cat === 'battery') {
                const did = batteryInfo[c.dp.id]?.deviceId;
                if (did && hiddenSet.has(did)) continue;
            }
            const lc = s?.lc && s.lc > 0 ? s.lc : s?.ts;
            if (ignoredLists[c.cat]?.has(c.dp.id)) {
                if (!opts.showIgnored) continue;
                const live = evaluateItem(cellDp(c.dp), s?.val ?? null, c.cat, opts, lc, true, t);
                if (live) out.push(ignoredItem(live));
                continue;
            }
            const latchList = latchLists[c.cat];
            if (latchList) {
                // The healthy row is needed too: a remembered entry whose datapoint
                // went quiet still shows.
                const live = evaluateItem(cellDp(c.dp), s?.val ?? null, c.cat, opts, lc, true, t);
                const item = applyLatch(
                    live,
                    latchList.get(c.dp.id),
                    { id: c.dp.id, name: c.dp.name, room: c.dp.rooms[0], category: c.cat },
                    showAll,
                    now,
                    t,
                );
                if (item) out.push(item);
                continue;
            }
            const item = evaluateItem(cellDp(c.dp), s?.val ?? null, c.cat, opts, lc, showAll, t);
            if (!item) continue;
            out.push(item);
        }
        out.sort((a, b) => compareItems(a, b, sortBy, opts.sortThen));
        return out;
    }, [candidates, states, opts, sortBy, showAll, batteryInfo, cellDp, hiddenSet, latchLists, ignoredLists, t]);

    // ── Row cap ────────────────────────────────────────────────────────────────
    // The rows of this widget appear at runtime out of the discovered datapoints,
    // so its height could not be planned at all — on a dashboard that must not
    // scroll it had to be left out. `maxRows` bounds it; what is cut off is said
    // out loud by the "+N weitere" row rather than dropped in silence. The alert
    // count and the all-clear keep looking at ALL items: a chip that counts only
    // the visible slice would hide exactly the problem it exists to report.
    const maxRows = Number.isFinite(opts.maxRows) && (opts.maxRows as number) > 0 ? Math.floor(opts.maxRows!) : 0;
    // A fill probe (aura_rendered fill=true) draws the worst case the cap allows
    // instead of the current state: maxRows entries plus one, so the „+N weitere“
    // line shows where it would, all with a long name. Without a cap there is no
    // worst case to draw, and the widget keeps its real rows.
    const fillCount = useProbeFill() && maxRows ? maxRows + 1 : 0;
    const allItems = useMemo<StatusItem[]>(() => {
        if (!fillCount) return discoveredItems;
        const cat = CATEGORY_ORDER.find((c) => isCategoryOn(opts, c)) ?? 'window';
        return Array.from({ length: fillCount }, (_, i) => ({
            id: `__probe.${i}`,
            name: PROBE_FILL_NAME,
            category: cat,
            severity: 'warn',
            // Same text as a window/door role row (getRoleDisplay).
            label: t('shutter.opened'),
            color: SEVERITY_COLOR.warn,
        }));
    }, [fillCount, discoveredItems, opts, t]);
    const items = useMemo(() => (maxRows ? allItems.slice(0, maxRows) : allItems), [allItems, maxRows]);
    const hiddenCount = allItems.length - items.length;
    const moreRow =
        hiddenCount > 0 && opts.showMore !== false ? (
            <p className="aura-status-more shrink-0 pt-1" style={{ color: 'var(--text-secondary)', fontSize: 11 }}>
                {t('calendar.more', { count: hiddenCount })}
            </p>
        ) : null;

    // ── Loading ────────────────────────────────────────────────────────────────
    // Over a slow (external) connection the datapoint discovery and the first value
    // round-trips take a moment. Until they are in, "Alles in Ordnung" would be a lie —
    // the widget says it is still loading and shows the verdict only once the data is in.
    const loadedStates = candidates.reduce((n, c) => (states[c.dp.id] === undefined ? n : n + 1), 0);
    const loading =
        !fillCount && isStatusLoading({ discovered, settled, loaded: loadedStates, expected: candidates.length });
    // data-aura-status-ready: the rows (or the verdict) are in — the metrics script
    // waits for it instead of measuring the loading panel.
    const probeMark = {
        ...(fillCount ? { 'data-aura-probe-filled': fillCount } : {}),
        ...(loading ? {} : { 'data-aura-status-ready': '' }),
    };

    // Label pipeline: name pattern (incl. the `{{parent}}` variables) → live `[[dp]]`
    // values. The resolver is a hook, so it has to run above the layout branches below —
    // it collects the raw labels of every item and subscribes to them in one go.
    // The fill probe's long name is the point of it — a name pattern must not shorten it.
    const nameVars = useDpNameVarsList(
        items.map((i) => i.id),
        fillCount ? undefined : opts.namePattern,
    );
    // The user's own device name (deviceNames) replaces the detected one before the pattern runs.
    const baseName = (item: StatusItem) => customDeviceName(item.id, opts.deviceNames) ?? item.name;
    const rawLabel = (item: StatusItem) =>
        fillCount
            ? item.name
            : formatItemName(
                  { ...item, name: baseName(item), nameVars: nameVars[item.id] },
                  opts.namePattern,
                  opts.nameFilters,
              );
    const resolveDpTokens = useDpTokenResolver(items.map(rawLabel));
    const labelFor = (item: StatusItem) => {
        const raw = rawLabel(item);
        if (!hasLiveToken(raw)) return raw;
        // 'Ergebnis' rules were deferred until the value was in — see finishItemName.
        return finishItemName(resolveDpTokens(raw, baseName(item)), opts.nameFilters, baseName(item));
    };

    // Alerts drive the chip / all-clear; "all" mode additionally lists healthy devices.
    // An entry put back with "Später" stays listed but stops counting — the chip is
    // what says "something needs doing now".
    const total = allItems.reduce((n, i) => (countsAsHint(i) ? n + 1 : n), 0);
    const anyHint = total > 0 || allItems.some((i) => i.severity !== 'ok');
    const hasCrit = allItems.some((i) => i.severity === 'crit');

    // ── Counts per category (#1011): hints and watched devices ─────────────────
    // Devices = what the widget watches: hidden battery devices and "nie mehr melden"
    // entries are out, a device with two battery datapoints counts once.
    const catCounts = useMemo(() => {
        const out = {} as Record<CategoryKey, { hints: number; devices: number; crit: boolean }>;
        for (const c of CATEGORY_ORDER) out[c] = { hints: 0, devices: 0, crit: false };
        const seen = new Set<string>();
        for (const c of candidates) {
            if (ignoredLists[c.cat]?.has(c.dp.id)) continue;
            const did = c.cat === 'battery' ? batteryInfo[c.dp.id]?.deviceId : undefined;
            if (did && hiddenSet.has(did)) continue;
            const key = `${c.cat}\u0001${did || c.dp.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out[c.cat].devices++;
        }
        for (const i of allItems) {
            if (!countsAsHint(i)) continue;
            out[i.category].hints++;
            if (i.severity === 'crit') out[i.category].crit = true;
        }
        return out;
    }, [candidates, ignoredLists, batteryInfo, hiddenSet, allItems]);

    // Hand the counts to the header items (Kopfzeile → Widget-Wert / {hints} …).
    useEffect(() => {
        if (fillCount || !config.id || !discovered) return;
        const values: Record<string, number> = {};
        let devices = 0;
        for (const c of CATEGORY_ORDER) {
            values[statusKey('hints', c)] = catCounts[c].hints;
            values[statusKey('devices', c)] = catCounts[c].devices;
            // 0 ok, 1 warn, 2 crit — the colour of a hint count in the header, as on the chip.
            values[statusSeverityKey(c)] = catCounts[c].hints ? (catCounts[c].crit ? 2 : 1) : 0;
            devices += catCounts[c].devices;
        }
        values[statusKey('hints')] = total;
        values[statusKey('devices')] = devices;
        values[statusSeverityKey()] = total ? (hasCrit ? 2 : 1) : 0;
        publishWidgetValues(config.id, values);
    }, [catCounts, total, hasCrit, fillCount, config.id, discovered]);

    // ── Layout "Spalten": lights off by tap, "Alle aus" as a header item ──────────
    const tapOff = layout === 'columns' && opts.lightTapOff !== false;
    const lightsOn = allItems.filter((i) => i.category === 'light' && i.severity !== 'ok');
    // The optional confirmation of the other widgets (confirmAction / confirmText).
    const lightGate = useConfirmGate(opts.confirmAction === true);
    // A dimmer gets 0, a switch false — same rule as the row action "Licht aus".
    const turnOff = (list: StatusItem[]) => {
        if (list.length === 0 || editMode) return;
        const run = () => {
            // One PIN entry for all: ask on a light the PIN covers, not just on the first one.
            const gateId = list.find((i) => pinGate?.covers(i.id))?.id ?? list[0].id;
            runAsOne(pinGate, gateId, () =>
                list.forEach((i) => {
                    const dp = candidates.find((c) => c.dp.id === i.id)?.dp;
                    void runGuarded(pinGate, i.id, () => setStateDirect(i.id, coerceActionValue(false, dp), false));
                }),
            );
        };
        lightGate.guard(
            run,
            list.length === 1
                ? t('statusOverview.turnOff', { name: labelFor(list[0]) })
                : t('statusOverview.turnOffAll', { n: list.length }),
        );
    };
    const titleIconSize = useScaledPx((config.options?.iconSize as number | undefined) || 18);
    // The header button runs this while the body is mounted (in the editor it shows, but does nothing).
    useProvideWidgetAction(config.id, STATUS_LIGHTS_OFF, tapOff && !fillCount, () => turnOff(lightsOn));
    // Highlight colour for a device in an attention state (per-category, else per-severity).
    const alertColorFor = (item: StatusItem) =>
        item.severity !== 'ok' ? opts.categoryColors?.[item.category] || item.color : item.color;
    // Free-choice background for an attention row/tile (solid), else undefined → default tint.
    const alertBgFor = (item: StatusItem) =>
        item.severity !== 'ok' ? opts.categoryBgColors?.[item.category] : undefined;
    const enabledCats = CATEGORY_ORDER.filter((c) => isCategoryOn(opts, c));

    const showTitle = opts.showTitle !== false && !!config.title;
    // A header item already showing the hint count replaces the chip (#1011).
    const showCount = opts.showCount !== false && !headerShowsStatusHints(config.options);
    const categoryCount = opts.categoryCount ?? 'hints';
    // Horizontal alignment of the content (rows, tiles, pills). Default 'left' keeps
    // every layout exactly as before; 'center'/'right' mainly matter for the Minimal
    // layout, where the wrapped pills otherwise always stick to the left edge.
    const contentAlign = opts.contentAlign ?? 'left';
    const alignFlex = contentAlign === 'center' ? 'center' : contentAlign === 'right' ? 'flex-end' : 'flex-start';
    const isAligned = contentAlign !== 'left';
    // Auto-height (Darstellung → "Höhe automatisch an Inhalt anpassen"): drops the
    // fixed-box fill (h-full/flex-1/overflow) so the widget grows with its content,
    // and measureRef publishes that height so the Dashboard sizes the grid item.
    const { fit: autoHeight, measureRef } = useContentAutoHeight(config);
    const rootCls = autoHeight ? 'w-full flex flex-col' : 'h-full w-full flex flex-col min-h-0';
    // overflow-x-hidden is required, not cosmetic: with only overflow-y set, CSS
    // promotes the other axis from `visible` to `auto`, so the rows' -mx-1 bleed
    // (and a wide card minmax) produced a stray horizontal scrollbar.
    const scrollCls = autoHeight ? 'overflow-visible' : 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden';

    // ── Attention chip (the one "loud" element) ────────────────────────────────
    // While loading it stays neutral: a green "OK" would claim a verdict the widget
    // does not have yet. Already known hints are counted, the count can still grow.
    const chip =
        connectionLost && total === 0 ? (
            <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold shrink-0"
                style={{
                    color: 'var(--text-secondary)',
                    background: 'color-mix(in srgb, var(--text-secondary) 12%, var(--widget-bg, var(--app-surface)))',
                }}
            >
                <CloudOff size={12} />?
            </span>
        ) : loading ? (
            <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold shrink-0"
                style={{
                    color: 'var(--text-secondary)',
                    background: 'color-mix(in srgb, var(--text-secondary) 12%, var(--widget-bg, var(--app-surface)))',
                }}
            >
                <RefreshCw size={12} className="animate-spin" />
                {total > 0 ? `${total} …` : t('calendar.loading')}
            </span>
        ) : (
            <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold shrink-0 transition-colors"
                style={
                    total > 0
                        ? {
                              color: hasCrit ? SEVERITY_COLOR.crit : SEVERITY_COLOR.warn,
                              background: `color-mix(in srgb, ${hasCrit ? SEVERITY_COLOR.crit : SEVERITY_COLOR.warn} 15%, var(--widget-bg, var(--app-surface)))`,
                          }
                        : {
                              color: SEVERITY_COLOR.ok,
                              background: `color-mix(in srgb, ${SEVERITY_COLOR.ok} 12%, var(--widget-bg, var(--app-surface)))`,
                          }
                }
            >
                {total > 0 ? <TriangleAlert size={12} /> : <ShieldCheck size={12} />}
                {total > 0
                    ? t(total === 1 ? 'statusOverview.hints.one' : 'statusOverview.hints.other', { n: total })
                    : t('common.ok')}
            </span>
        );

    // ── count layout: just the chip, centered ──────────────────────────────────
    if (layout === 'count') {
        return (
            <div
                ref={measureRef}
                {...probeMark}
                className={`${autoHeight ? 'w-full py-2' : 'h-full w-full'} flex flex-col items-center justify-center gap-1`}
            >
                {showTitle && (
                    <p
                        className="aura-widget-title text-xs font-semibold truncate"
                        style={{ '--aura-title-color': 'var(--text-secondary)' }}
                    >
                        {config.title}
                    </p>
                )}
                {chip}
            </div>
        );
    }

    const batteryLabelFor = (item: StatusItem) => {
        const bi = item.category === 'battery' ? batteryInfo[item.id] : undefined;
        return bi?.type ? `${bi.quantity > 1 ? `${bi.quantity}× ` : ''}${bi.type}` : null;
    };

    // "seit …" for live rows: windows by default, batteries/reachability on request.
    const sinceCats = opts.sinceCategories ?? ['window'];
    const showSince = opts.showSince !== false;

    /** The placeholder values of one row ({id} {device} {serial} {name} {room}). */
    const templateCtx = (item: StatusItem) => ({
        id: item.id,
        device:
            batteryInfo[item.id]?.deviceId ||
            (deviceIndex ? resolveDeviceIdForDp(item.id, deviceIndex) : deviceIdFallback(item.id)),
        name: labelFor(item),
        room: item.room,
    });
    const runRowAction = (a: StatusRowAction, item: StatusItem) => {
        const ctx = templateCtx(item);
        const dp = fillRowTemplate(a.targetDp, ctx).trim();
        if (!dp) return;
        // "Licht aus" writes false — a dimmer row needs 0 instead.
        const target = candidates.find((c) => c.dp.id === dp)?.dp;
        const val = coerceActionValue(typedActionValue(fillRowTemplate(a.value ?? '', ctx)), target);
        void runGuarded(pinGate, dp, () => setStateDirect(dp, val, false));
    };
    const latchCmd = (item: StatusItem, cmd: string) => {
        const id = `${NS}.status.${item.category}.cmd`;
        void runGuarded(pinGate, id, () => setStateDirect(id, `${cmd}:${item.id}`, false));
    };
    /** "Ignorieren": a hint (live or remembered) of a category the adapter keeps. */
    const canIgnore = (item: StatusItem) =>
        opts.latchIgnore === true &&
        isAdapterCategory(item.category) &&
        !item.ignored &&
        (!!item.latch || item.severity !== 'ok');

    /**
     * "Gewechselt"/"Quittieren": an open or live hint — and (batteries) any row, so a
     * battery changed before it warned lands in the history too (#1018). Not twice:
     * a row closed a moment ago (recheck window) has no button.
     */
    const canAck = (item: StatusItem) =>
        !!latchLists[item.category] &&
        !item.ignored &&
        (!!item.latch || item.severity !== 'ok' || (item.category === 'battery' && !item.closedAt));
    const ackTitle = (item: StatusItem) =>
        item.category !== 'battery'
            ? t('statusOverview.ack.closeHint')
            : item.latch || item.severity !== 'ok'
              ? t('statusOverview.ack.batteryChanged')
              : t('statusOverview.ack.batteryPreventive');

    const actionColors = opts.latchActionColors;
    /** Buttons at the end of a row: the latch's close/snooze, then the configured actions. */
    const rowButtons = (item: StatusItem, color: string) => {
        const buttons: React.ReactNode[] = [];
        if (canAck(item)) {
            const isBattery = item.category === 'battery';
            const snoozeDays = opts.latchSnoozeDays ?? 2;
            buttons.push(
                <RowButton
                    key="latch-ack"
                    label={isBattery ? t('statusOverview.btn.changed') : t('statusOverview.btn.acknowledge')}
                    title={ackTitle(item)}
                    confirm={opts.latchConfirm !== false}
                    color={actionColors?.ack || color}
                    kind="ack"
                    disabled={editMode}
                    onRun={() => latchCmd(item, 'ack')}
                />,
            );
            if (item.latch && !item.latch.active) {
                // Quiet: putting it back helps little; a stale or false hint goes away
                // without booking a battery change (#1017).
                buttons.push(
                    <RowButton
                        key="latch-dismiss"
                        label={t('statusOverview.btn.dismiss')}
                        title={t(DISMISS_TITLE_KEY)}
                        confirm={opts.latchConfirm !== false}
                        confirmLabel={t('statusOverview.btn.dismissConfirm')}
                        color={actionColors?.dismiss || 'var(--text-secondary)'}
                        kind="dismiss"
                        disabled={editMode}
                        onRun={() => latchCmd(item, 'remove')}
                    />,
                );
            } else if (item.latch && !item.latch.snoozedUntil) {
                buttons.push(
                    <RowButton
                        key="latch-snooze"
                        label={t('statusOverview.btn.later')}
                        title={t(
                            snoozeDays === 1 ? 'statusOverview.snoozeTitle.one' : 'statusOverview.snoozeTitle.other',
                            { n: snoozeDays },
                        )}
                        color={actionColors?.snooze || 'var(--text-secondary)'}
                        kind="snooze"
                        disabled={editMode}
                        onRun={() => latchCmd(item, `snooze`)}
                    />,
                );
            }
        }
        if (item.ignored) {
            buttons.push(
                <RowButton
                    key="unignore"
                    label={t('statusOverview.btn.unignore')}
                    title={t('statusOverview.unignoreTitle')}
                    color="var(--text-secondary)"
                    kind="unignore"
                    disabled={editMode}
                    onRun={() => latchCmd(item, 'unignore')}
                />,
            );
        } else if (canIgnore(item)) {
            buttons.push(
                <RowButton
                    key="ignore"
                    label={t('statusOverview.btn.ignore')}
                    title={t('statusOverview.ignoreTitle')}
                    confirm
                    confirmLabel={t('statusOverview.btn.ignoreConfirm')}
                    color={actionColors?.ignore || 'var(--text-secondary)'}
                    kind="ignore"
                    disabled={editMode}
                    onRun={() => latchCmd(item, 'ignore')}
                />,
            );
        }
        actionsFor(opts.rowActions, item.category, item.id).forEach((a, i) =>
            buttons.push(
                <RowButton
                    key={`a${i}`}
                    label={a.label}
                    confirm={a.confirm}
                    confirmLabel={a.confirmLabel}
                    color={color}
                    disabled={editMode}
                    onRun={() => runRowAction(a, item)}
                />,
            ),
        );
        return buttons;
    };

    /** Remembered, but quiet right now or put back — shown muted in every layout. */
    const isMuted = (item: StatusItem) =>
        !!item.ignored || (!!item.latch && (!item.latch.active || !!item.latch.snoozedUntil));

    // ── Row parts (option rowParts, #1003) ──────────────────────────────────────
    // Order, side and visibility of icon, name, room, "seit …", the remembered-hint
    // notes, battery type and value. Unset = the row as it always was.
    // Zweizeilig has its own built-in order (everything but the name on line 2).
    const rowParts = resolveRowParts(opts.rowParts, defaultRowParts(layout));
    const longText = layout === 'twoline';
    const partOn = (p: ResolvedRowPart) =>
        !p.hidden &&
        (p.key === 'room'
            ? opts.showRoom !== false
            : p.key === 'since'
              ? showSince
              : p.key === 'batteryType'
                ? wantBatteryTypes
                : true);
    const shownParts = rowParts.filter(partOn);
    /** The text of a muted part for one row, or null when the row has none. */
    const partText = (item: StatusItem, key: StatusRowPartKey): string | null => {
        switch (key) {
            case 'room':
                return item.room || null;
            case 'since':
                if (item.ignored) return null;
                if (item.latch)
                    return item.latch.since
                        ? t(longText ? 'statusOverview.since.reportedDay' : 'statusOverview.since.day', {
                              day: formatDay(item.latch.since, t),
                          })
                        : null;
                return sinceCats.includes(item.category) && item.lc ? formatSince(item.lc, t) : null;
            case 'facts':
                // Without the day: that is the "since" part's job. The two-line row has the
                // room for the longer wording.
                return latchFacts(item, false, longText, t).join(' · ') || null;
            case 'batteryType':
                return batteryLabelFor(item);
            case 'value':
                return (longText ? readingFor(item, t) : item.label) || null;
            default:
                return null;
        }
    };
    /** Muted parts behind the name, joined (" · "). */
    const metaOf = (item: StatusItem) =>
        shownParts
            .filter((p) => p.slot === 'meta')
            .map((p) => partText(item, p.key))
            .filter(Boolean)
            .join(' · ');

    // A plain function, not a component: an inline component is a new type on every
    // render, and the remount would drop an armed confirm button mid-tap.
    const renderRow = (item: StatusItem) => {
        const color = alertColorFor(item);
        const customBg = alertBgFor(item);
        const alert = item.severity !== 'ok';
        const { Icon } = CATEGORY_META[item.category];
        const sub = metaOf(item);
        const rowProps = rowPopup.row(item.id, labelFor(item));
        // A remembered entry that reports nothing right now, or one put back with
        // "Später", stays in the list — muted, so the live problems stand out.
        const muted = isMuted(item);
        const buttons = rowButtons(item, color);
        // The end parts sit in one inline group (value · type), like the row always
        // looked: a muted part behind anything gets the separating dot.
        const endParts = shownParts.filter((p) => p.slot === 'end');
        let endCount = 0;
        const endNodes = endParts.map((p) => {
            if (p.key === 'icon') {
                endCount++;
                return (
                    <Icon
                        key="icon"
                        size={14}
                        className={`inline-block align-middle${endCount > 1 ? ' ml-1' : ''}`}
                        style={{ color }}
                    />
                );
            }
            const text = partText(item, p.key);
            if (!text) return null;
            const first = endCount === 0;
            endCount++;
            if (p.key === 'value')
                return (
                    <span key="value" className={first ? undefined : 'ml-1'}>
                        {text}
                    </span>
                );
            return (
                <span
                    key={p.key}
                    className={`${first ? '' : 'ml-1 '}font-normal opacity-60`}
                    style={{ color: 'var(--text-secondary)' }}
                >
                    {first ? '' : '· '}
                    {text}
                </span>
            );
        });
        const startParts = shownParts.filter((p) => p.slot === 'start');
        const nameAt = startParts.findIndex((p) => p.key === 'name');
        // Left parts behind the name must sit next to it, not behind the free space the
        // name takes: then the name and those parts share one group that takes it.
        const nameGroup =
            nameAt >= 0 && startParts.slice(nameAt + 1).some((p) => p.key === 'icon' || partText(item, p.key) !== null);
        // The name keeps ~8rem before the buttons give way (flex-wrap above).
        const growStyle: React.CSSProperties = buttons.length && !isAligned ? { flex: '1 1 8rem' } : {};
        const startNodes = startParts.map((p) => {
            if (p.key === 'icon') return <Icon key="icon" size={14} className="shrink-0" style={{ color }} />;
            if (p.key === 'name')
                return (
                    <span
                        key="name"
                        className={`${isAligned || nameGroup ? '' : 'flex-1 '}min-w-0 truncate text-xs`}
                        style={{
                            color: 'var(--text-primary)',
                            ...(nameGroup ? { flex: '0 1 auto' } : growStyle),
                        }}
                        title={item.latch && sub ? `${labelFor(item)} · ${sub}` : undefined}
                    >
                        {labelFor(item)}
                        {sub && <span className="ml-1 opacity-50">· {sub}</span>}
                    </span>
                );
            const text = partText(item, p.key);
            if (!text) return null;
            return p.key === 'value' ? (
                <span key="value" className="text-xs font-semibold shrink-0" style={{ color }}>
                    {text}
                </span>
            ) : (
                <span key={p.key} className="text-xs shrink-0 opacity-60" style={{ color: 'var(--text-secondary)' }}>
                    {text}
                </span>
            );
        });
        return (
            <div
                key={item.id}
                className={`flex items-center gap-2 py-1 px-1 -mx-1 rounded-md min-w-0${buttons.length ? ' flex-wrap' : ''}`}
                data-latch={item.latch ? (muted ? 'muted' : 'active') : undefined}
                data-ignored={item.ignored ? '' : undefined}
                style={{
                    ...(alert
                        ? {
                              background: muted
                                  ? `color-mix(in srgb, ${color} 5%, transparent)`
                                  : (customBg ?? `color-mix(in srgb, ${color} 12%, transparent)`),
                          }
                        : undefined),
                    // Left (default) keeps name and value pushed apart; centring/right-aligning
                    // only works once the label stops eating the free space (flex-1 below).
                    justifyContent: alignFlex,
                    cursor: rowProps ? 'pointer' : undefined,
                    opacity: muted ? 0.65 : undefined,
                    // Buttons: when the row is too narrow they wrap to a line of their own
                    // instead of squeezing the device name out of the row.
                    rowGap: buttons.length ? 2 : undefined,
                }}
                {...rowProps}
            >
                {nameGroup ? (
                    <>
                        {startNodes.slice(0, nameAt)}
                        <span
                            className={`aura-status-start flex items-center gap-2 min-w-0${isAligned ? '' : ' flex-1'}`}
                            style={growStyle}
                        >
                            {startNodes.slice(nameAt)}
                        </span>
                    </>
                ) : (
                    startNodes
                )}
                {endCount > 0 && (
                    <span className="text-xs font-semibold shrink-0" style={{ color }}>
                        {endNodes}
                    </span>
                )}
                {buttons.length > 0 && <span className="flex items-center gap-1 shrink-0 ml-auto">{buttons}</span>}
            </div>
        );
    };

    // ── Table rows (layout 'table', #1003) ──────────────────────────────────────
    // Every shown part is a column of one grid shared by all rows (subgrid), so
    // values, types and rooms line up. Slots do not matter here, only the order.
    // Narrow widgets drop the room/since/notes columns first, then the battery
    // type (container queries in index.css: .aura-status-col-lo / -mid).
    const table = layout === 'table';
    // A column no row has anything for (no room set, no remembered hints) would only
    // add a gap and an empty header — icon, name and value always stay.
    const tableCols = table
        ? shownParts.filter(
              (p) => p.key === 'icon' || p.key === 'name' || p.key === 'value' || items.some((i) => partText(i, p.key)),
          )
        : shownParts;
    const tableButtons = table ? new Map(items.map((i) => [i.id, rowButtons(i, alertColorFor(i))])) : null;
    const tableHasButtons = !!tableButtons && [...tableButtons.values()].some((b) => b.length > 0);
    const tableTemplate = [
        ...tableCols.map((p) =>
            p.key === 'name' ? 'minmax(4rem, 1fr)' : p.key === 'facts' ? 'minmax(0, max-content)' : 'auto',
        ),
        ...(tableHasButtons ? ['auto'] : []),
    ].join(' ');
    const colClass = (key: StatusRowPartKey) =>
        key === 'room' || key === 'since' || key === 'facts'
            ? ' aura-status-col-lo'
            : key === 'batteryType'
              ? ' aura-status-col-mid'
              : '';
    const renderTableRow = (item: StatusItem) => {
        const color = alertColorFor(item);
        const customBg = alertBgFor(item);
        const alert = item.severity !== 'ok';
        const { Icon } = CATEGORY_META[item.category];
        const rowProps = rowPopup.row(item.id, labelFor(item));
        const muted = isMuted(item);
        const buttons = tableButtons?.get(item.id) ?? [];
        return (
            <div
                key={item.id}
                className="aura-status-trow items-center py-1 px-1 -mx-1 rounded-md min-w-0"
                data-latch={item.latch ? (muted ? 'muted' : 'active') : undefined}
                data-ignored={item.ignored ? '' : undefined}
                style={{
                    display: 'grid',
                    gridColumn: '1 / -1',
                    gridTemplateColumns: 'subgrid',
                    ...(alert
                        ? {
                              background: muted
                                  ? `color-mix(in srgb, ${color} 5%, transparent)`
                                  : (customBg ?? `color-mix(in srgb, ${color} 12%, transparent)`),
                          }
                        : undefined),
                    cursor: rowProps ? 'pointer' : undefined,
                    opacity: muted ? 0.65 : undefined,
                }}
                {...rowProps}
            >
                {tableCols.map((p, i) => {
                    const cls = `aura-status-cell aura-status-cell-${p.key}${colClass(p.key)} min-w-0 text-xs`;
                    const pad = i === 0 ? undefined : 12;
                    if (p.key === 'icon')
                        return (
                            <span key="icon" className={`${cls} flex items-center`} style={{ paddingLeft: pad }}>
                                <Icon size={14} style={{ color }} />
                            </span>
                        );
                    if (p.key === 'name')
                        return (
                            <span
                                key="name"
                                className={`${cls} truncate`}
                                style={{ paddingLeft: pad, color: 'var(--text-primary)' }}
                                title={labelFor(item)}
                            >
                                {labelFor(item)}
                            </span>
                        );
                    const text = partText(item, p.key);
                    return p.key === 'value' ? (
                        <span
                            key="value"
                            className={`${cls} font-semibold whitespace-nowrap`}
                            style={{ paddingLeft: pad, color, textAlign: 'right' }}
                        >
                            {text}
                        </span>
                    ) : (
                        <span
                            key={p.key}
                            className={`${cls} ${p.key === 'facts' ? 'break-words' : 'whitespace-nowrap'}`}
                            style={{ paddingLeft: pad, color: 'var(--text-secondary)' }}
                        >
                            {text}
                        </span>
                    );
                })}
                {tableHasButtons && (
                    <span className="flex items-center gap-1 justify-end" style={{ paddingLeft: 12 }}>
                        {buttons}
                    </span>
                )}
            </div>
        );
    };

    // Header row with the column names (option tableHeader, default on). Same cells
    // and column classes as the rows, so the container queries drop its columns too.
    const tableHeaderRow =
        table && opts.tableHeader !== false ? (
            <div
                className="aura-status-thead items-end px-1 -mx-1 pb-0.5 mb-0.5 text-[10px] font-semibold uppercase tracking-wide"
                style={{
                    display: 'grid',
                    gridColumn: '1 / -1',
                    gridTemplateColumns: 'subgrid',
                    color: 'var(--text-secondary)',
                    opacity: 0.75,
                    borderBottom: '1px solid var(--widget-border)',
                }}
            >
                {tableCols.map((p, i) => (
                    <span
                        key={p.key}
                        className={`aura-status-hcell aura-status-cell-${p.key}${colClass(p.key)} min-w-0 truncate`}
                        style={{
                            paddingLeft: i === 0 ? undefined : 12,
                            textAlign: p.key === 'value' ? 'right' : undefined,
                        }}
                    >
                        {tableHeaderLabel(p.key, t)}
                    </span>
                ))}
                {tableHasButtons && <span />}
            </div>
        ) : null;

    // ── Two-line row (layout 'twoline') ───────────────────────────────────────────
    // Dot · name on line 1 · reading and facts muted on line 2 · touch buttons on the
    // right. No tinted background and no muting of quiet entries: line 2 says it.
    const twoLine = layout === 'twoline';
    /** Option markSnoozed: an entry put back with "Später" carries a chip and a grey dot. */
    const snoozedMark = (item: StatusItem) =>
        opts.markSnoozed && !item.ignored && item.latch?.snoozedUntil ? item.latch.snoozedUntil : null;
    const dotColorFor = (item: StatusItem) => {
        if (snoozedMark(item)) return 'var(--text-secondary)';
        if (item.severity === 'ok') return 'var(--accent-green, #22c55e)';
        const own = opts.categoryColors?.[item.category];
        if (own) return own;
        // A window row can carry the colour of its readable state (rd.color).
        if (item.color !== SEVERITY_COLOR.crit && item.color !== SEVERITY_COLOR.warn) return item.color;
        return item.severity === 'crit' ? 'var(--accent-red, #ef4444)' : 'var(--accent-yellow, #f59e0b)';
    };
    const twoLineButtons = (item: StatusItem) => {
        const buttons: React.ReactNode[] = [];
        actionsFor(opts.rowActions, item.category, item.id).forEach((a, i) =>
            buttons.push(
                <TwoLineButton
                    key={`a${i}`}
                    label={a.label}
                    confirm={a.confirm}
                    confirmLabel={a.confirmLabel}
                    tone="neutral"
                    disabled={editMode}
                    onRun={() => runRowAction(a, item)}
                />,
            ),
        );
        if (canAck(item)) {
            const isBattery = item.category === 'battery';
            const snoozeDays = opts.latchSnoozeDays ?? 2;
            if (item.latch && !item.latch.active) {
                buttons.push(
                    <TwoLineButton
                        key="latch-dismiss"
                        label={t('statusOverview.btn.dismiss')}
                        title={t(DISMISS_TITLE_KEY)}
                        confirm={opts.latchConfirm !== false}
                        confirmLabel={t('statusOverview.btn.dismissConfirm')}
                        tone="neutral"
                        color={actionColors?.dismiss}
                        kind="dismiss"
                        disabled={editMode}
                        onRun={() => guardedCmd(`${NS}.status.${item.category}.cmd`, `remove:${item.id}`)}
                    />,
                );
            } else if (item.latch && !item.latch.snoozedUntil) {
                buttons.push(
                    <TwoLineButton
                        key="latch-snooze"
                        label={t(
                            snoozeDays === 1
                                ? 'statusOverview.btn.laterDays.one'
                                : 'statusOverview.btn.laterDays.other',
                            { n: snoozeDays },
                        )}
                        title={t(
                            snoozeDays === 1 ? 'statusOverview.snoozeTitle.one' : 'statusOverview.snoozeTitle.other',
                            { n: snoozeDays },
                        )}
                        tone="neutral"
                        color={actionColors?.snooze}
                        kind="snooze"
                        disabled={editMode}
                        onRun={() => guardedCmd(`${NS}.status.${item.category}.cmd`, `snooze:${item.id}`)}
                    />,
                );
            }
            buttons.push(
                <TwoLineButton
                    key="latch-ack"
                    label={isBattery ? t('statusOverview.btn.changed') : t('statusOverview.btn.acknowledge')}
                    title={ackTitle(item)}
                    confirm={opts.latchConfirm !== false}
                    confirmLabel={
                        isBattery ? t('statusOverview.btn.changedConfirm') : t('statusOverview.btn.acknowledgeConfirm')
                    }
                    tone="confirm"
                    color={actionColors?.ack}
                    kind="ack"
                    disabled={editMode}
                    onRun={() => guardedCmd(`${NS}.status.${item.category}.cmd`, `ack:${item.id}`)}
                />,
            );
        }
        if (item.ignored) {
            buttons.push(
                <TwoLineButton
                    key="unignore"
                    label={t('statusOverview.btn.unignore')}
                    title={t('statusOverview.unignoreTitle')}
                    tone="neutral"
                    kind="unignore"
                    disabled={editMode}
                    onRun={() => guardedCmd(`${NS}.status.${item.category}.cmd`, `unignore:${item.id}`)}
                />,
            );
        } else if (canIgnore(item)) {
            buttons.push(
                <TwoLineButton
                    key="ignore"
                    label={t('statusOverview.btn.ignore')}
                    title={t('statusOverview.ignoreTitle')}
                    confirm
                    confirmLabel={t('statusOverview.btn.ignoreConfirm')}
                    tone="neutral"
                    color={actionColors?.ignore}
                    kind="ignore"
                    disabled={editMode}
                    onRun={() => guardedCmd(`${NS}.status.${item.category}.cmd`, `ignore:${item.id}`)}
                />,
            );
        }
        return buttons;
    };
    // Row parts here: start = line 1 (behind the name), meta = line 2, end = right
    // before the buttons. The icon is the status dot.
    const renderTwoLineRow = (item: StatusItem, first: boolean) => {
        const dot = (key: string) => (
            <span
                key={key}
                className="aura-status-dot shrink-0 rounded-full inline-block"
                style={{ width: 8, height: 8, background: dotColorFor(item) }}
                aria-hidden
            />
        );
        const snoozedUntil = snoozedMark(item);
        const textsOf = (slot: StatusRowSlot) =>
            shownParts
                .filter((p) => p.slot === slot && p.key !== 'name' && p.key !== 'icon')
                .map((p) =>
                    // The chip says "bis …" already — not twice in the facts.
                    snoozedUntil && p.key === 'facts'
                        ? latchFactList(item, false, true, t)
                              .filter((f) => f.kind !== 'snoozed')
                              .map((f) => f.text)
                              .join(' · ') || null
                        : partText(item, p.key),
                )
                .filter(Boolean)
                .join(' · ');
        const iconSlot = shownParts.find((p) => p.key === 'icon')?.slot;
        const line1 = textsOf('start');
        const sub = textsOf('meta');
        const end = textsOf('end');
        const rowProps = rowPopup.row(item.id, labelFor(item));
        const buttons = twoLineButtons(item);
        return (
            <div
                key={item.id}
                className="aura-status-row-2l flex items-center gap-x-3 gap-y-2 flex-wrap min-w-0"
                data-latch={item.latch ? (isMuted(item) ? 'muted' : 'active') : undefined}
                data-ignored={item.ignored ? '' : undefined}
                data-snoozed={snoozedUntil ? '' : undefined}
                style={{
                    padding: '8px 0',
                    borderTop: first ? undefined : '1px solid var(--widget-border)',
                    cursor: rowProps ? 'pointer' : undefined,
                }}
                {...rowProps}
            >
                {iconSlot === 'start' && dot('dot')}
                <div className="min-w-0" style={{ flex: '1 1 10rem' }}>
                    <div className="text-sm font-semibold break-words" style={{ color: 'var(--text-primary)' }}>
                        {labelFor(item)}
                        {snoozedUntil && (
                            <span
                                className="aura-status-2l-snoozed ml-1.5 inline-flex items-center gap-1 rounded-full px-1.5 align-middle text-xs font-medium whitespace-nowrap"
                                title={t('statusOverview.snoozedTitle', { day: formatDay(snoozedUntil, t) })}
                                style={{
                                    color: 'var(--text-secondary)',
                                    border: '1px solid var(--widget-border)',
                                    lineHeight: 1.5,
                                }}
                            >
                                <Clock size={11} aria-hidden />
                                {t('statusOverview.snoozedChip', { day: formatDay(snoozedUntil, t) })}
                            </span>
                        )}
                        {line1 && (
                            <span
                                className="aura-status-2l-line1 ml-1.5 text-xs font-normal"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                {line1}
                            </span>
                        )}
                    </div>
                    {(sub || iconSlot === 'meta') && (
                        <div
                            className={`aura-status-2l-sub text-xs break-words${iconSlot === 'meta' ? ' flex items-center gap-1.5' : ''}`}
                            style={{ color: 'var(--text-secondary)', marginTop: 1 }}
                        >
                            {iconSlot === 'meta' && dot('dot')}
                            {sub && <span className="min-w-0">{sub}</span>}
                        </div>
                    )}
                </div>
                {(end || iconSlot === 'end') && (
                    <span
                        className="aura-status-2l-end flex items-center gap-1.5 shrink-0 text-sm font-semibold"
                        style={{ color: 'var(--text-primary)' }}
                    >
                        {end}
                        {iconSlot === 'end' && dot('dot')}
                    </span>
                )}
                {buttons.length > 0 && (
                    <span className="flex items-center gap-2 shrink-0 ml-auto flex-wrap justify-end">{buttons}</span>
                )}
            </div>
        );
    };
    const rowsOf = (list: StatusItem[]) =>
        twoLine
            ? list.map((item, i) => renderTwoLineRow(item, i === 0))
            : table
              ? list.map(renderTableRow)
              : list.map((item) => renderRow(item));

    // Through TitleRow, so the header items (#676) sit beside the chip instead of
    // the frame's fallback strip lying on top of it (#1011).
    const header = (
        <StatusTitleRow config={config} showTitle={showTitle}>
            {showCount && chip}
        </StatusTitleRow>
    );

    // ── all-clear (the intended normal state) — only when filtering to alerts ────
    // Defined before the layout branches so every layout can show it instead of an
    // empty body when there is nothing to report. Ignored rows (showIgnored) are
    // listed on purpose, so they keep the list.
    const allClear =
        !anyHint &&
        !showAll &&
        !opts.showOkCategories &&
        (!loading || connectionLost) &&
        !allItems.some((i) => i.ignored);
    const okBlock =
        opts.showAllClear === false ? null : twoLine ? (
            <div
                className={`${autoHeight ? 'py-6' : 'flex-1 min-h-0'} flex flex-col items-center justify-center text-center px-2`}
            >
                <p className="text-base font-semibold" style={{ color: 'var(--accent-green, #22c55e)' }}>
                    {opts.allClearText ||
                        (enabledCats.length === 1 && enabledCats[0] === 'battery'
                            ? t('statusOverview.allClear.batteries')
                            : t('statusOverview.allClear'))}
                </p>
            </div>
        ) : (
            <div
                className={`${autoHeight ? 'py-6' : 'flex-1 min-h-0'} flex flex-col items-center justify-center gap-1.5 text-center px-2`}
            >
                <ShieldCheck size={22} style={{ color: SEVERITY_COLOR.ok }} />
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {opts.allClearText || t('statusOverview.allClear')}
                </p>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('statusOverview.watched', {
                        cats: enabledCats.map((c) => t(CATEGORY_META[c].labelKey)).join(' · '),
                    })}
                </p>
            </div>
        );
    // Offline: same slot, but no verdict — shown even with showAllClear off, since an
    // empty body would read as "nothing to report" just the same.
    const unknownBlock = (
        <div
            className={`${autoHeight ? 'py-6' : 'flex-1 min-h-0'} aura-status-unknown flex flex-col items-center justify-center gap-1.5 text-center px-2`}
        >
            <CloudOff size={22} style={{ color: 'var(--text-secondary)' }} />
            <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                {t('connection.statusUnknown')}
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {t('connection.statusUnknownHint')}
            </p>
        </div>
    );
    const allClearBlock = connectionLost ? unknownBlock : okBlock;

    // Still loading and nothing to show yet: the same slot as the all-clear panel, so
    // the widget looks busy instead of reporting a verdict it cannot have yet. Hints
    // that are already in are listed right away (with the spinner in the header).
    const showLoading = loading && items.length === 0 && !connectionLost;
    const loadingBlock = (
        <div
            className={`${autoHeight ? 'py-6' : 'flex-1 min-h-0'} flex flex-col items-center justify-center gap-1.5 text-center px-2`}
        >
            <RefreshCw size={22} className="animate-spin" style={{ color: 'var(--text-secondary)' }} />
            <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                {t('statusOverview.loadingData')}
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {discovered
                    ? t('statusOverview.loadedOf', { loaded: loadedStates, total: candidates.length })
                    : t('statusOverview.searching')}
            </p>
        </div>
    );

    // ── columns / figure: header like the list widgets (icon, title, divider) ────
    const batteryOnly = enabledCats.length === 1 && enabledCats[0] === 'battery';
    // Symbol, its size and whether it shows come from the header settings (Kopfzeile).
    const TitleIcon = getWidgetIcon(opts.icon, batteryOnly ? BatteryLow : Bell);
    const boxedHeader = (right: ReactNode) => (
        <ListHeaderBox spaced={false}>
            <HeaderGroup>
                <TitleRow
                    align={(config.options?.titleAlign as string | undefined) ?? 'left'}
                    className="flex items-center gap-1.5 shrink-0 min-w-0"
                >
                    {opts.showIcon !== false && (
                        <TitleIcon
                            className="aura-widget-icon shrink-0"
                            size={titleIconSize}
                            style={{ '--aura-icon-color': 'var(--text-secondary)' } as CSSProperties}
                        />
                    )}
                    {showTitle ? (
                        <p
                            className={LIST_TITLE_CLS}
                            style={{ '--aura-title-color': 'var(--text-secondary)' } as CSSProperties}
                        >
                            {config.title}
                        </p>
                    ) : (
                        <span className="flex-1" />
                    )}
                    <HeaderSlotsInline />
                    {right}
                </TitleRow>
                <HeaderSlotsRow2 />
            </HeaderGroup>
        </ListHeaderBox>
    );
    const tint = (color: string, pct = 15) =>
        `color-mix(in srgb, ${color} ${pct}%, var(--widget-bg, var(--app-surface)))`;
    const calmPanel = (
        <div className="flex-1 min-h-0 flex items-center justify-center gap-3 px-2">
            <span
                className="flex items-center justify-center rounded-full shrink-0"
                style={{ width: 44, height: 44, background: tint(SEVERITY_COLOR.ok) }}
            >
                <Check size={24} style={{ color: SEVERITY_COLOR.ok }} />
            </span>
            <p className="text-sm font-semibold min-w-0" style={{ color: 'var(--text-primary)' }}>
                {opts.allClearText || t(batteryOnly ? 'statusOverview.allClear.batteries' : 'statusOverview.allClear')}
            </p>
        </div>
    );
    const quietPanel = showLoading
        ? loadingBlock
        : connectionLost
          ? unknownBlock
          : opts.showAllClear === false
            ? null
            : calmPanel;

    if (layout === 'figure') {
        const color = hasCrit ? SEVERITY_COLOR.crit : SEVERITY_COLOR.warn;
        const form = total === 1 ? 'one' : 'other';
        return (
            <div ref={measureRef} className={rootCls} {...probeMark}>
                {boxedHeader(null)}
                {total === 0 ? (
                    quietPanel
                ) : (
                    <div className="aura-status-figure flex-1 min-h-0 flex items-center justify-center gap-3 px-1">
                        <span className="font-semibold leading-none tabular-nums" style={{ fontSize: 40, color }}>
                            {total}
                        </span>
                        <span className="text-[13px] leading-snug max-w-[120px]">
                            {t(
                                batteryOnly
                                    ? `statusOverview.figure.battery.${form}`
                                    : `statusOverview.figure.hints.${form}`,
                            )}
                        </span>
                    </div>
                )}
            </div>
        );
    }

    if (layout === 'columns') {
        // Counts and "Alle aus" are header items (Kopfzeile); only the neutral
        // loading / connection-lost chip stays the widget's own.
        return (
            <div ref={measureRef} className={`${rootCls} relative`} {...probeMark}>
                {boxedHeader(showCount && (loading || connectionLost) ? chip : null)}
                {rowPopup.node}
                {lightGate.pending && (
                    <ConfirmOverlay
                        text={opts.confirmText}
                        detail={lightGate.detail}
                        onConfirm={lightGate.confirm}
                        onCancel={lightGate.cancel}
                    />
                )}
                {items.length === 0 ? (
                    quietPanel
                ) : (
                    <div
                        className={scrollCls}
                        style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))',
                            gridAutoRows: 'minmax(32px, 44px)',
                            alignContent: 'start',
                            columnGap: 20,
                        }}
                    >
                        {items.map((item) => {
                            const color = alertColorFor(item);
                            const { Icon } = CATEGORY_META[item.category];
                            const name = labelFor(item);
                            const isLight = tapOff && !editMode && item.category === 'light' && item.severity !== 'ok';
                            const rowProps = isLight ? null : rowPopup.row(item.id, name);
                            const body = (
                                <>
                                    <Icon size={16} className="shrink-0" style={{ color }} />
                                    <span className="aura-status-name flex-1 min-w-0 truncate text-[13px]" title={name}>
                                        {name}
                                    </span>
                                    <span
                                        className="rounded-full px-2 py-px text-xs font-semibold shrink-0"
                                        style={{ color, background: alertBgFor(item) ?? tint(color) }}
                                    >
                                        {/* "An · 40 %" → "40 %": the row itself already says "on". */}
                                        {item.label.split(' · ').pop()}
                                    </span>
                                </>
                            );
                            const cls =
                                'aura-status-crow flex items-center gap-2 min-w-0 w-full text-left border-b border-solid';
                            const style: CSSProperties = {
                                borderColor: 'var(--widget-border)',
                                color: 'var(--text-primary)',
                                cursor: isLight || rowProps ? 'pointer' : undefined,
                                opacity: isMuted(item) ? 0.65 : undefined,
                            };
                            return isLight ? (
                                <button
                                    key={item.id}
                                    type="button"
                                    className={cls}
                                    style={style}
                                    aria-label={t('statusOverview.turnOff', { name })}
                                    data-no-popup=""
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        turnOff([item]);
                                    }}
                                >
                                    {body}
                                </button>
                            ) : (
                                <div key={item.id} className={cls} style={style} {...rowProps}>
                                    {body}
                                </div>
                            );
                        })}
                    </div>
                )}
                {moreRow}
            </div>
        );
    }

    // Card and minimal render a bare item container, so an empty one would show
    // nothing at all — hand those layouts the all-clear (or loading) block instead.
    if ((showLoading || allClear) && (layout === 'card' || layout === 'minimal')) {
        return (
            <div ref={measureRef} className={rootCls} {...probeMark}>
                {header}
                {showLoading ? loadingBlock : allClearBlock}
            </div>
        );
    }

    // ── card layout: grid of tiles (mirrors the static-list card layout) ─────────
    if (layout === 'card') {
        // Long values (a text datapoint, an MQTT topic as name) either end in "…" or wrap,
        // even inside one long word. Either way nothing runs past the tile.
        const wrap = opts.cardTextWrap === true;
        // leading-tight in both: truncate clips, and at line height 1 it cuts off descenders.
        const valueCls = `leading-tight ${wrap ? '[overflow-wrap:anywhere]' : 'truncate max-w-full'}`;
        return (
            <div ref={measureRef} className={rootCls} {...probeMark}>
                {header}
                {rowPopup.node}
                <div
                    className={scrollCls}
                    style={{
                        display: 'grid',
                        // min(…, 100%) so a card minimum wider than the widget shrinks
                        // instead of overflowing the row horizontally.
                        gridTemplateColumns: `repeat(auto-fill, minmax(min(${opts.cardMinWidth ?? 96}px, 100%), 1fr))`,
                        gap: 6,
                        alignContent: 'start',
                    }}
                >
                    {items.map((item) => {
                        const color = alertColorFor(item);
                        const customBg = alertBgFor(item);
                        const alert = item.severity !== 'ok';
                        const { Icon } = CATEGORY_META[item.category];
                        const batteryLabel = batteryLabelFor(item);
                        const rowProps = rowPopup.row(item.id, labelFor(item));
                        return (
                            <div
                                key={item.id}
                                className="aura-status-tile rounded-xl p-2 flex flex-col gap-1 min-w-0"
                                data-wrap={wrap ? '' : undefined}
                                style={{
                                    alignItems: alignFlex,
                                    textAlign: contentAlign,
                                    background: alert
                                        ? (customBg ??
                                          `color-mix(in srgb, ${color} 14%, var(--widget-bg, var(--app-surface)))`)
                                        : 'var(--app-bg)',
                                    border: `1px solid ${alert ? `color-mix(in srgb, ${color} 40%, transparent)` : 'var(--widget-border)'}`,
                                    cursor: rowProps ? 'pointer' : undefined,
                                    opacity: isMuted(item) ? 0.65 : undefined,
                                }}
                                {...rowProps}
                            >
                                {/* State first, device second: the tile answers "what happened"
                                    before "where", which is how the list is scanned. */}
                                <span
                                    className={`aura-status-tile-value text-sm font-bold ${valueCls}`}
                                    style={{ color }}
                                    title={wrap ? undefined : item.label}
                                >
                                    {item.label}
                                </span>
                                <span
                                    className="flex items-start gap-1 text-[10px] leading-tight"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <Icon size={11} className="shrink-0 mt-px" style={{ color }} />
                                    {/* Names wrap instead of truncating — a tile is the only place
                                        the device name appears, so it must stay fully readable. */}
                                    <span className="aura-status-tile-name min-w-0 [overflow-wrap:anywhere]">
                                        {labelFor(item)}
                                    </span>
                                </span>
                                {batteryLabel && (
                                    <span
                                        className={`text-[10px] ${wrap ? '[overflow-wrap:anywhere]' : 'truncate max-w-full'}`}
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {batteryLabel}
                                    </span>
                                )}
                            </div>
                        );
                    })}
                </div>
                {moreRow}
            </div>
        );
    }

    // ── minimal layout: inline pills (mirrors the static-list badges layout) ─────
    if (layout === 'minimal') {
        return (
            <div ref={measureRef} className={rootCls} {...probeMark}>
                {header}
                {rowPopup.node}
                <div
                    className={`${scrollCls} flex flex-wrap gap-1.5 content-start`}
                    style={{ justifyContent: alignFlex }}
                >
                    {items.map((item) => {
                        const color = alertColorFor(item);
                        const customBg = alertBgFor(item);
                        const alert = item.severity !== 'ok';
                        const { Icon } = CATEGORY_META[item.category];
                        const batteryLabel = batteryLabelFor(item);
                        const rowProps = rowPopup.row(item.id, labelFor(item));
                        return (
                            <span
                                key={item.id}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium max-w-full"
                                style={{
                                    background: alert
                                        ? (customBg ?? `color-mix(in srgb, ${color} 14%, transparent)`)
                                        : 'var(--app-bg)',
                                    color: alert ? color : 'var(--text-primary)',
                                    border: `1px solid ${alert ? `color-mix(in srgb, ${color} 34%, transparent)` : 'var(--widget-border)'}`,
                                    cursor: rowProps ? 'pointer' : undefined,
                                    opacity: isMuted(item) ? 0.65 : undefined,
                                }}
                                {...rowProps}
                            >
                                <Icon size={11} className="shrink-0" style={{ color }} />
                                {/* Full name, wrapped if needed — the pill grows with its label and
                                    is capped at the container width (max-w-full above). */}
                                <span className="min-w-0 break-words">{labelFor(item)}</span>
                                <span className="font-semibold" style={{ color }}>
                                    {item.label}
                                    {batteryLabel ? ` · ${batteryLabel}` : ''}
                                </span>
                            </span>
                        );
                    })}
                </div>
                {moreRow}
            </div>
        );
    }

    return (
        <div ref={measureRef} className={rootCls} {...probeMark}>
            {header}
            {rowPopup.node}

            {showLoading ? (
                loadingBlock
            ) : allClear ? (
                allClearBlock
            ) : (
                <div className={`${scrollCls} pr-0.5${table ? ' aura-status-table-wrap' : ''}`}>
                    <div
                        className={table ? 'aura-status-table' : 'contents'}
                        style={
                            table
                                ? {
                                      display: 'grid',
                                      gridTemplateColumns: tableTemplate,
                                      rowGap: 2,
                                      alignContent: 'start',
                                  }
                                : undefined
                        }
                    >
                        {tableHeaderRow}
                        {layout === 'compact' || ((twoLine || table) && enabledCats.length === 1)
                            ? // A single category needs no heading in the two-line layout: the chip counts.
                              rowsOf(items)
                            : // default (and twoline/table with several categories): grouped by category
                              enabledCats.map((cat) => {
                                  const catItems = items.filter((i) => i.category === cat);
                                  if (catItems.length === 0 && !opts.showOkCategories) return null;
                                  const catAlerts = catItems.reduce((n, i) => (countsAsHint(i) ? n + 1 : n), 0);
                                  const { Icon, labelKey } = CATEGORY_META[cat];
                                  const label = t(labelKey);
                                  return (
                                      // In the table the group is transparent, so its rows join the shared grid.
                                      <div key={cat} className={table ? 'contents' : 'mb-1.5 last:mb-0'}>
                                          <div
                                              className="flex items-center gap-1.5 mt-1 mb-0.5"
                                              style={{
                                                  justifyContent: alignFlex,
                                                  ...(table ? { gridColumn: '1 / -1' } : {}),
                                              }}
                                          >
                                              <Icon
                                                  size={12}
                                                  style={{ color: catAlerts ? SEVERITY_COLOR.warn : SEVERITY_COLOR.ok }}
                                              />
                                              <span
                                                  className="text-[11px] font-semibold uppercase tracking-wide"
                                                  style={{ color: 'var(--text-secondary)' }}
                                              >
                                                  {label}
                                              </span>
                                              {catAlerts > 0 || categoryCount !== 'hints' ? (
                                                  <span
                                                      className="aura-status-cat-count text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0"
                                                      style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                                  >
                                                      {categoryCount === 'devices'
                                                          ? catCounts[cat].devices
                                                          : categoryCount === 'both'
                                                            ? `${catAlerts} / ${catCounts[cat].devices}`
                                                            : catAlerts}
                                                  </span>
                                              ) : (
                                                  <ShieldCheck size={11} style={{ color: SEVERITY_COLOR.ok }} />
                                              )}
                                          </div>
                                          {rowsOf(catItems)}
                                      </div>
                                  );
                              })}
                    </div>
                </div>
            )}
            {moreRow}
            {editMode && discovered && candidates.length === 0 && (
                <p className="text-[10px] mt-1 shrink-0" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                    {t('statusOverview.noMatches')}
                </p>
            )}
        </div>
    );
}

export function StatusOverviewWidget(props: WidgetProps) {
    // Two components, so switching the layout in the editor remounts instead of
    // running a different set of hooks in the same component.
    return props.config.layout === 'history' ? <StatusHistoryLayout {...props} /> : <StatusOverviewLive {...props} />;
}

/** Category icon of a history row: what was done, not what was wrong. */
const HISTORY_ICON: Partial<Record<CategoryKey, LucideIcon>> = {
    battery: BatteryFull,
    unreach: Wifi,
    alarm: Siren,
};

/**
 * Layout "history" ("Zuletzt gewechselt"): the closed hints the adapter recorded in
 * status.<cat>.history — when a battery was changed, how long it was weak before,
 * how long the one before lasted. Read only; "Wieder öffnen" takes a change back
 * that was confirmed by mistake. Nothing is registered with the adapter here: this
 * instance stands next to the live overview, which does that.
 */
function StatusHistoryLayout({ config, editMode }: WidgetProps) {
    const { subscribe, getState } = useIoBroker();
    // Re-opening an entry sits behind the widget's PIN (options.actionPin).
    const pinGate = useWidgetPinGate();
    const hiddenDevices = useConfigStore((s) => s.frontend.batteryHiddenDevices) ?? EMPTY_HIDDEN;
    const opts = useMemo(() => (config.options ?? {}) as StatusOverviewOptions, [config.options]);
    const rowPopup = useRowPopup(config, opts, editMode);
    const t = useT();
    const cats = useMemo(() => historyCategories(opts), [opts]);
    const catKey = cats.join(',');

    const [histories, setHistories] = useState<Partial<Record<CategoryKey, HistoryEntry[]>>>({});
    useEffect(() => {
        setHistories({});
        const unsubs = cats.map((cat) => {
            const id = `${NS}.status.${cat}.history`;
            const apply = (s: ioBrokerState | null) =>
                setHistories((prev) => ({ ...prev, [cat]: parseHistory(s?.val) }));
            getState(id).then(apply);
            return subscribe(id, apply);
        });
        return () => unsubs.forEach((u) => u());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [catKey]);
    const loaded = cats.every((c) => histories[c] !== undefined);

    // Room/function filters need the datapoints' enums — only asked when such a filter
    // is set, and only for the listed datapoints, not the whole object DB (#882).
    const needCache = !!(opts.filterRooms?.trim() || opts.filterFuncs?.trim());
    const histIdKey = needCache
        ? [...new Set(cats.flatMap((c) => (histories[c] ?? []).map((e) => e.id)))].sort().join(',')
        : '';
    const [dpById, setDpById] = useState<Map<string, DatapointEntry> | null>(null);
    useEffect(() => {
        if (!histIdKey) return;
        let cancelled = false;
        fetchDatapointEntries(histIdKey.split(','), { rooms: true }).then((byId) => {
            if (!cancelled) setDpById(byId);
        });
        return () => {
            cancelled = true;
        };
    }, [histIdKey]);

    // Hidden battery devices stay hidden here too.
    const [deviceIndex, setDeviceIndex] = useState<Awaited<ReturnType<typeof loadDeviceModelIndex>> | null>(null);
    const needIndex = hiddenDevices.length > 0;
    useEffect(() => {
        if (!needIndex) return;
        let cancelled = false;
        loadDeviceModelIndex().then((idx) => {
            if (!cancelled) setDeviceIndex(idx);
        });
        return () => {
            cancelled = true;
        };
    }, [needIndex]);

    const now = Date.now();
    const { rows, hidden } = useMemo(() => {
        const all: HistoryRow[] = [];
        const hiddenSet = new Set(hiddenDevices);
        for (const cat of cats) {
            for (const e of histories[cat] ?? []) {
                const dp = dpById?.get(e.id);
                if (!historyPassesScope(e, opts, dp)) continue;
                if (cat === 'battery' && hiddenSet.size && deviceIndex) {
                    if (hiddenSet.has(resolveDeviceIdForDp(e.id, deviceIndex))) continue;
                }
                all.push({ ...e, room: e.room ?? dp?.rooms[0], category: cat });
            }
        }
        return selectHistory(all, opts, now);
        // `now` changes every render; the list only has to follow the data.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [histories, cats, opts, dpById, deviceIndex, hiddenDevices]);

    const nameVars = useDpNameVarsList(
        rows.map((e) => e.id),
        opts.namePattern,
    );
    const baseName = (e: HistoryRow) => customDeviceName(e.id, opts.deviceNames) ?? (e.name || e.id);
    const rawLabel = (e: HistoryRow) =>
        formatItemName(
            { id: e.id, name: baseName(e), room: e.room, nameVars: nameVars[e.id] },
            opts.namePattern,
            opts.nameFilters,
        );
    const resolveDpTokens = useDpTokenResolver(rows.map(rawLabel));
    const labelFor = (e: HistoryRow) => {
        const raw = rawLabel(e);
        if (!hasLiveToken(raw)) return raw;
        return finishItemName(resolveDpTokens(raw, baseName(e)), opts.nameFilters, baseName(e));
    };

    const { fit: autoHeight, measureRef } = useContentAutoHeight(config);
    const rootCls = autoHeight ? 'w-full flex flex-col' : 'h-full w-full flex flex-col min-h-0';
    const scrollCls = autoHeight ? 'overflow-visible' : 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden';
    const showTitle = opts.showTitle !== false && !!config.title;
    const showCount = opts.showCount !== false;
    const showRoom = opts.showRoom !== false;
    const showReason = opts.showReason !== false;
    const showDuration = opts.showDuration !== false;
    const showLifetime = opts.showLifetime !== false;
    const onlyBattery = cats.length === 1 && cats[0] === 'battery';
    const total = rows.length + hidden;

    const header = (
        <StatusTitleRow config={config} showTitle={showTitle}>
            {showCount && loaded && (
                <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold shrink-0"
                    style={{
                        color: 'var(--text-secondary)',
                        background:
                            'color-mix(in srgb, var(--text-secondary) 12%, var(--widget-bg, var(--app-surface)))',
                    }}
                >
                    <History size={12} />
                    {t(
                        onlyBattery
                            ? 'statusOverview.history.changes'
                            : total === 1
                              ? 'statusOverview.history.entries.one'
                              : 'statusOverview.history.entries.other',
                        { n: total },
                    )}
                </span>
            )}
        </StatusTitleRow>
    );

    const maxAge = Number.isFinite(opts.maxAgeDays) && (opts.maxAgeDays as number) > 0 ? opts.maxAgeDays! : 0;
    const anyRecorded = cats.some((c) => (histories[c]?.length ?? 0) > 0);
    const emptyBlock = (
        <div
            className={`${autoHeight ? 'py-6' : 'flex-1 min-h-0'} flex flex-col items-center justify-center gap-1.5 text-center px-2`}
        >
            <History size={22} style={{ color: 'var(--text-secondary)' }} />
            <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                {!loaded
                    ? t('calendar.loading')
                    : anyRecorded && maxAge
                      ? t('statusOverview.history.noneInDays', { n: maxAge })
                      : t('statusOverview.history.none')}
            </p>
            {editMode && loaded && cats.length === 0 && (
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('statusOverview.history.enableHint')}
                </p>
            )}
        </div>
    );

    const renderRow = (e: HistoryRow, first: boolean) => {
        const Icon = HISTORY_ICON[e.category] ?? History;
        const label = labelFor(e);
        const weak = showDuration ? weakSpan(e) : null;
        const life = showLifetime ? lifetimeSpan(e) : null;
        const levels = formatLevels(e, t);
        const isBattery = e.category === 'battery';
        const facts = [
            showRoom ? e.room : null,
            // Changed before it ever warned (#1018) — there is no weak period to tell.
            e.preventive ? t('statusOverview.history.preventive') : null,
            weak !== null
                ? t(isBattery ? 'statusOverview.history.weakFor' : 'statusOverview.history.reportedFor', {
                      span: formatSpan(weak, t),
                  })
                : null,
            life !== null ? t('statusOverview.history.lasted', { span: formatSpan(life, t) }) : null,
            levels,
        ].filter(Boolean) as string[];
        const reasonAuto = e.reason === 'auto';
        const reasonText = reasonAuto
            ? t('statusOverview.history.reasonAuto')
            : t('statusOverview.history.reasonButton');
        const rowProps = rowPopup.row(e.id, label);
        const tip = [
            t(isBattery ? 'statusOverview.history.changedAt' : 'statusOverview.history.closedAt', {
                date: formatDateTime(e.closedAt, t),
            }),
            e.preventive
                ? t('statusOverview.history.preventiveTip')
                : e.since
                  ? t(isBattery ? 'statusOverview.history.weakSince' : 'statusOverview.history.reportedSince', {
                        date: formatDateTime(e.since, t),
                    })
                  : null,
            e.prevClosedAt ? t('statusOverview.history.prevChange', { date: formatDateTime(e.prevClosedAt, t) }) : null,
            reasonAuto ? t('statusOverview.history.reasonAutoTip') : t('statusOverview.history.reasonButtonTip'),
            (e.count ?? 1) > 1 ? t('statusOverview.history.countReported', { n: e.count ?? 1 }) : null,
            e.imported ? t('statusOverview.history.imported') : null,
        ]
            .filter(Boolean)
            .join('\n');
        return (
            <div
                key={`${e.category}:${e.id}@${e.closedAt}`}
                className="aura-status-history-row flex items-center gap-2 py-1 min-w-0"
                data-reason={e.reason ?? 'ack'}
                style={{
                    borderTop: first ? undefined : '1px solid var(--widget-border)',
                    cursor: rowProps ? 'pointer' : undefined,
                }}
                title={tip}
                {...rowProps}
            >
                <Icon
                    size={14}
                    className="shrink-0"
                    style={{ color: 'var(--badge-ok, var(--accent-green, #22c55e))' }}
                />
                <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 min-w-0">
                        <span
                            className="flex-1 min-w-0 truncate text-xs font-medium"
                            style={{ color: 'var(--text-primary)' }}
                        >
                            {label}
                        </span>
                        <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {formatAgo(e.closedAt, now, t)}
                        </span>
                    </div>
                    {(facts.length > 0 || showReason) && (
                        <div
                            className="flex items-center gap-1.5 min-w-0 text-[11px] leading-4"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            {showReason && (
                                <span
                                    className="aura-status-history-reason shrink-0 inline-flex items-center gap-0.5 rounded px-1 text-[10px] leading-[14px] border"
                                    style={{
                                        color: reasonAuto
                                            ? 'var(--badge-ok, var(--accent-green, #22c55e))'
                                            : 'var(--text-secondary)',
                                        borderColor: reasonAuto
                                            ? 'color-mix(in srgb, var(--badge-ok, var(--accent-green, #22c55e)) 45%, transparent)'
                                            : 'var(--widget-border)',
                                    }}
                                >
                                    {reasonAuto ? <Zap size={9} /> : <Hand size={9} />}
                                    {reasonText}
                                </span>
                            )}
                            <span className="min-w-0 truncate">{facts.join(' · ')}</span>
                        </div>
                    )}
                </div>
                <RowButton
                    label={<RotateCcw size={11} className="block my-px" />}
                    ariaLabel={t('statusOverview.history.reopen')}
                    title={t('statusOverview.history.reopenTitle')}
                    confirm
                    confirmLabel={t('statusOverview.confirm')}
                    color="var(--text-secondary)"
                    disabled={editMode}
                    onRun={() => {
                        const id = `${NS}.status.${e.category}.cmd`;
                        void runGuarded(pinGate, id, () => setStateDirect(id, reopenCommand(e), false));
                    }}
                />
            </div>
        );
    };

    const moreRow =
        hidden > 0 && opts.showMore !== false ? (
            <p className="aura-status-more shrink-0 pt-1" style={{ color: 'var(--text-secondary)', fontSize: 11 }}>
                {t('calendar.more', { count: hidden })}
            </p>
        ) : null;

    return (
        <div ref={measureRef} className={rootCls} data-aura-status-ready="">
            {header}
            {rowPopup.node}
            {rows.length === 0 ? (
                emptyBlock
            ) : (
                <div className={`${scrollCls} pr-0.5`}>{rows.map((e, i) => renderRow(e, i === 0))}</div>
            )}
            {moreRow}
        </div>
    );
}
