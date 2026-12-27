import { ConfigSection, SubGroup } from '../config/ConfigSection';
import { VisibleFieldsSection, type VisibleField } from '../config/VisibleFieldsSection';
import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { Sun, Home, Zap, Battery, Car, Plug, PlugZap, Flame, Database, Plus, Trash2 } from 'lucide-react';
import { useThemeEpoch } from '../../store/themeEpoch';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { formatNum } from '../../utils/formatValue';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { useIoBroker, getObjectViewDirect, getObjectDirect, getStateDirect } from '../../hooks/useIoBroker';
import { findPowerMeters, type MeterObject, type PowerMeter } from '../../utils/powerMeters';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { splitDpRef } from '../../utils/dpRef';
import type { WidgetProps, WidgetConfig, ioBrokerState, EvccBarConsumer } from '../../types';
import { useT } from '../../i18n';
import { CustomGridView } from './CustomGridView';
import { EnergyBarView, type EnergyBarConsumer } from './EvccEnergyBar';
import { EnergyFlowDiagram, type FlowNodeView } from './EnergyFlowDiagram';
import { DatapointPicker } from '../config/DatapointPicker';
import type { DatapointEntry } from '../../hooks/useDatapointList';
import { ConfigModal } from '../config/ConfigModal';
import { IconPickerModal } from '../config/IconPickerModal';
import { Unavailable } from '../config/Unavailable';
import {
    ENERGY_ADAPTERS,
    ENERGY_SLOTS,
    SLOT_OPTION,
    instanceLabel,
    isEvccInstance,
    mapEnergyDatapoints,
    mapEvccDatapoints,
    powerUnitFactor,
    type CandidateState,
    type EnergySlot,
} from '../../utils/energySources';

// ── helpers ───────────────────────────────────────────────────────────────────

export type PowerUnit = 'kW' | 'W' | 'auto';

export function normalizePowerUnit(v: unknown): PowerUnit {
    return v === 'W' || v === 'auto' ? v : 'kW';
}

/**
 * Formats a power value given in watts.
 * kW = original behaviour, W = always watts, auto = below 1000 W in watts, above in kW.
 * Watts carry no thousands separator: the kW branch prints a dot as decimal mark,
 * and a locale-grouped "1.234 W" next to "1.2 kW" would read as the same number.
 * `auto` compares the rounded value, so 999.6 W shows "1.0 kW", not "1000 W".
 */
export function formatPower(w: number, unit: PowerUnit): string {
    const rounded = Math.round(w);
    if (unit === 'W' || (unit === 'auto' && Math.abs(rounded) < 1000)) {
        return `${rounded} W`;
    }
    if (w < 100) return `${(w / 1000).toFixed(2)} kW`;
    return `${(w / 1000).toFixed(1)} kW`;
}

// The unit is a widget option, but the formatting happens in many small
// components (flow row, flow SVG, compact row, loadpoint card, ...). A context
// hands the chosen unit down without threading a prop through all of them.
const PowerUnitContext = createContext<PowerUnit>('kW');

function useFmtPower(): (w: number) => string {
    const unit = useContext(PowerUnitContext);
    return useCallback((w: number) => formatPower(w, unit), [unit]);
}

function fmtDuration(ns: number): string {
    const s = Math.floor(ns / 1e9);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h > 0) return `${h}:${String(m).padStart(2, '0')} h`;
    return `${m}:${String(s % 60).padStart(2, '0')} min`;
}

/** Decimals of the measured charge levels (option `socDecimals`): 0–2, anything else is 0. */
export function normalizeSocDecimals(v: unknown): number {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(0, Math.min(2, n)) : 0;
}

// Same reason as PowerUnitContext: charge levels are printed in many small components.
const SocDecimalsContext = createContext(0);

/** Charge level without its unit – the layouts differ in "64%" and "64 %". */
function useSocNum(): (v: number) => string {
    const decimals = useContext(SocDecimalsContext);
    const format = useGlobalSettingsStore((s) => s.numberFormat);
    return useCallback((v: number) => formatNum(v, decimals, format), [decimals, format]);
}

function useFmtSoc(): (v: number) => string {
    const socNum = useSocNum();
    return useCallback((v: number) => `${socNum(v)}%`, [socNum]);
}

/** Charge limits are set in whole percent, so they never carry decimals. */
function fmtLimitSoc(v: number): string {
    return `${Math.round(v)}%`;
}

// Newer evcc adapters (or the "resolve nested nodes" option) no longer expose
// gridPower/batteryPower/batterySoc as flat number states — grid/battery arrive
// only as JSON objects like {"power":-9.2,...}. Extract the numeric power from a
// value that may be a plain number, a JSON object string, or a numeric string.
// Since adapter 0.2.9 the JSON keys are capitalized (`Power`), so accept both.
export function parsePower(raw: unknown): number | null {
    if (raw == null) return null;
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const str = String(raw).trim();
    if (str.startsWith('{')) {
        try {
            const o = JSON.parse(str) as { power?: number; Power?: number };
            const p = o.power ?? o.Power;
            return typeof p === 'number' ? p : null;
        } catch {
            return null;
        }
    }
    const n = parseFloat(str);
    return Number.isFinite(n) ? n : null;
}

// ── responsive container-size hook (ResizeObserver via callback ref) ──────────

// The node comes back as well: the layout branches below each mount their own
// box, and useCssFontScale has to read the variable off whichever one is live.
function useContainerSize() {
    const [size, setSize] = useState<{ w: number; h: number }>({ w: 280, h: 220 });
    const [node, setNode] = useState<HTMLElement | null>(null);

    const ref = useCallback((n: HTMLElement | null) => setNode(n), []);

    useEffect(() => {
        if (!node) return;
        const ro = new ResizeObserver((entries) => {
            const e = entries[0];
            if (e) setSize({ w: e.contentRect.width, h: e.contentRect.height });
        });
        ro.observe(node);
        return () => ro.disconnect();
    }, [node]);

    return [ref, size, node] as const;
}

// ── data sources present in this ioBroker ─────────────────────────────────────
// The high sentinel getObjectView ranges end on, as `getObjectViewDirect` uses it.
const KEY_END = '\u9999';

export interface EnergyInstance {
    /** Adapter instance as the widget addresses it, e.g. "sma.0". */
    instance: string;
    enabled: boolean;
    /** evcc is driveable by prefix alone; everything else needs its datapoints found. */
    evcc: boolean;
}

/**
 * The instances the config panel can offer as a data source.
 *
 * `null` while the round-trip is still out — the panel then shows nothing rather
 * than flashing "none found" at every open. An empty array is a real answer: this
 * ioBroker runs no energy adapter we recognise, and the datapoints have to be
 * picked by hand.
 *
 * One query for all instances, filtered here: a query per candidate adapter would
 * be twenty round-trips for a list that is usually two entries long.
 */
export function useEnergyInstances(): EnergyInstance[] | null {
    const [instances, setInstances] = useState<EnergyInstance[] | null>(null);

    useEffect(() => {
        let cancelled = false;
        const known = new Set(ENERGY_ADAPTERS.map((a) => a.name));
        getObjectViewDirect('instance', 'system.adapter.', `system.adapter.${KEY_END}`)
            .then((res) => {
                if (cancelled) return;
                const found: EnergyInstance[] = (res.rows ?? [])
                    .filter((row) => /^system\.adapter\.[^.]+\.\d+$/.test(String(row.id ?? '')))
                    .map((row) => ({
                        id: String(row.id).slice('system.adapter.'.length),
                        enabled: (row.value as { common?: { enabled?: boolean } })?.common?.enabled !== false,
                    }))
                    .filter(({ id }) => known.has(id.replace(/\.\d+$/, '')))
                    .map(({ id, enabled }) => ({
                        instance: id,
                        // A stopped adapter publishes nothing, so it is worth saying out
                        // loud before the user wonders why the diagram is empty.
                        enabled,
                        evcc: isEvccInstance(id),
                    }))
                    // evcc first (it can do the most), then alphabetical.
                    .sort(
                        (a, b) =>
                            Number(b.evcc) - Number(a.evcc) ||
                            a.instance.localeCompare(b.instance, 'en', { numeric: true }),
                    );
                setInstances(found);
            })
            .catch(() => {
                if (!cancelled) setInstances([]);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    return instances;
}

/**
 * Every state an instance publishes, in the shape the scoring wants — whatever its
 * type, because evcc keeps some values as JSON strings. One object-view range query
 * over the instance; the caller narrows it down to numbers for the scoring.
 */
export async function readInstanceObjects(instance: string): Promise<CandidateState[]> {
    const res = await getObjectViewDirect('state', `${instance}.`, `${instance}.${KEY_END}`);
    return (res.rows ?? [])
        .filter((row) => String(row.id ?? '').startsWith(`${instance}.`))
        .map((row) => {
            const common = (row.value as { common?: Record<string, unknown> })?.common ?? {};
            const name = common.name;
            return {
                id: String(row.id),
                role: typeof common.role === 'string' ? common.role : undefined,
                unit: typeof common.unit === 'string' ? common.unit : undefined,
                type: typeof common.type === 'string' ? common.type : undefined,
                name: typeof name === 'string' ? name : undefined,
                read: typeof common.read === 'boolean' ? common.read : undefined,
                min: typeof common.min === 'number' ? common.min : undefined,
                max: typeof common.max === 'number' ? common.max : undefined,
            };
        });
}

// ── unit normalisation ────────────────────────────────────────────────────────

/**
 * What to multiply this datapoint's value by to get watts.
 *
 * Everything downstream — the formatting, and the 10 W "is anything flowing"
 * threshold — is in watts, but adapters publish kW just as happily. Read from the
 * object's own `common.unit`, so it is right for a hand-typed datapoint too and
 * needs no extra setting. Objects are cached in the socket layer, so this is one
 * round-trip per datapoint per session.
 */
function usePowerFactor(id: string): number {
    const [factor, setFactor] = useState(1);

    useEffect(() => {
        if (!id) {
            setFactor(1);
            return;
        }
        let cancelled = false;
        getObjectDirect(id)
            .then((obj) => {
                if (cancelled) return;
                setFactor(powerUnitFactor(obj?.common?.unit));
            })
            .catch(() => {
                if (!cancelled) setFactor(1);
            });
        return () => {
            cancelled = true;
        };
    }, [id]);

    return factor;
}

/** usePowerFactor for a list of datapoints (the energy bar's consumers), by id. */
export function usePowerFactors(ids: string[]): Record<string, number> {
    const key = ids.join('\u0000');
    const [factors, setFactors] = useState<Record<string, number>>({});
    useEffect(() => {
        const list = key ? key.split('\u0000') : [];
        let cancelled = false;
        for (const id of list) {
            getObjectDirect(id)
                .then((obj) => {
                    if (!cancelled) setFactors((f) => ({ ...f, [id]: powerUnitFactor(obj?.common?.unit) }));
                })
                .catch(() => undefined);
        }
        return () => {
            cancelled = true;
        };
    }, [key]);
    return factors;
}

// ── the global font scale, as a number ────────────────────────────────────────

/**
 * `--font-scale` as it applies at `node`.
 *
 * The widget sizes itself in inline pixels, so it is invisible to the Tailwind
 * text-* rules through which every other widget picks the scale up. Reading the
 * computed variable instead also covers the per-layout and per-section overrides
 * App.tsx writes into a scoped <style> — and the theme epoch is what tells us the
 * variables in the DOM have changed (see store/themeEpoch).
 */
export function useCssFontScale(node: HTMLElement | null): number {
    const epoch = useThemeEpoch();
    const [scale, setScale] = useState(1);

    useEffect(() => {
        if (!node) return;
        const raw = parseFloat(getComputedStyle(node).getPropertyValue('--font-scale'));
        const next = Number.isFinite(raw) && raw > 0 ? raw : 1;
        setScale((prev) => (prev === next ? prev : next));
    }, [node, epoch]);

    return scale;
}

/** Sentinel for the "type the evcc prefix myself" entry of the source dropdown. */
const CUSTOM_PREFIX = '__custom__';
/** Sentinel for "I pick the datapoints myself". */
const MANUAL_SOURCE = '__manual__';

// `control.pvControl` of the ioBroker.evcc adapter: 0 off, 1 pv, 2 minpv, 3 now.
// evcc 0.316 renamed pv to `smart` and turned minpv into the "always charge"
// option of Smart, but still accepts the old values on the write path:
// pv = Smart with always charge off, minpv = Smart with always charge on.
const MODE_MAP: Record<string, number> = { off: 0, pv: 1, minpv: 2, now: 3 };
type ModeDef = { key: string; label: string; activeColor: string };
const LEGACY_MODES: ModeDef[] = [
    { key: 'off', label: 'AUS', activeColor: '#6b7280' },
    { key: 'pv', label: 'PV', activeColor: '#f59e0b' },
    { key: 'minpv', label: 'MIN+PV', activeColor: '#f97316' },
    { key: 'now', label: 'SOFORT', activeColor: '#ef4444' },
];
const SMART_MODES: ModeDef[] = [
    { key: 'off', label: 'AUS', activeColor: '#6b7280' },
    { key: 'smart', label: 'SMART', activeColor: '#f59e0b' },
    { key: 'now', label: 'SOFORT', activeColor: '#ef4444' },
];
const ALWAYS_COLOR = '#f97316';

/** evcc >= 0.316 reports `smart` and publishes `alwaysCharge` per loadpoint. */
function usesSmartModes(lp: LoadpointState): boolean {
    return lp.mode === 'smart' || lp.alwaysCharge !== '';
}

/** `once` lasts for the current session only, but charges the same way as `on`. */
function isAlwaysCharge(value: string): boolean {
    return value === 'on' || value === 'once';
}

// ── state types ───────────────────────────────────────────────────────────────

interface SiteState {
    pvPower: number;
    gridPower: number;
    homePower: number;
    batteryPower: number;
    batterySoc: number;
    batteryMode: string;
    greenShareHome: number;
    greenShareLoadpoints: number;
    tariffGrid: number;
}

interface LoadpointState {
    chargePower: number;
    chargedEnergy: number;
    charging: boolean;
    connected: boolean;
    mode: string;
    /** evcc >= 0.316: off | on | once; empty while the datapoint does not exist. */
    alwaysCharge: string;
    vehicleTitle: string;
    vehicleSoc: number;
    vehicleRange: number;
    effectiveLimitSoc: number;
    sessionSolarPercentage: number;
    sessionPrice: number;
    planActive: boolean;
    effectivePlanTime: string;
    chargeDuration: number;
    phasesActive: number;
    title: string;
    featureHeating: boolean;
}

const DEFAULT_SITE: SiteState = {
    pvPower: 0,
    gridPower: 0,
    homePower: 0,
    batteryPower: 0,
    batterySoc: 0,
    batteryMode: '',
    greenShareHome: 0,
    greenShareLoadpoints: 0,
    tariffGrid: 0,
};

const DEFAULT_LP: LoadpointState = {
    chargePower: 0,
    chargedEnergy: 0,
    charging: false,
    connected: false,
    mode: 'off',
    alwaysCharge: '',
    vehicleTitle: '',
    vehicleSoc: 0,
    vehicleRange: 0,
    effectiveLimitSoc: 80,
    sessionSolarPercentage: 0,
    sessionPrice: 0,
    planActive: false,
    effectivePlanTime: '',
    chargeDuration: 0,
    phasesActive: 0,
    title: '',
    featureHeating: false,
};

// ── useDetectedLoadpointCount ─────────────────────────────────────────────────

const MAX_LOADPOINTS = 8;

/**
 * How many loadpoints the evcc instance really has (every one publishes
 * `loadpoint.<n>.status.title`), 0 while unknown or with `enabled` false. The
 * energy bar needs them all: evcc's homePower leaves the loadpoints out, so one
 * that is not counted (a heating rod as loadpoint 2 while `loadpointCount` is
 * still the default 1) drops out of the balance without a trace.
 */
function useDetectedLoadpointCount(prefix: string, enabled: boolean): number {
    const { getState, connected } = useIoBroker();
    const [count, setCount] = useState(0);
    useEffect(() => {
        if (!enabled || !prefix) {
            setCount(0);
            return;
        }
        if (!connected) return;
        let alive = true;
        // Each answer on its own: one read that never comes back must not hold up the rest.
        for (let n = 1; n <= MAX_LOADPOINTS; n++) {
            getState(`${prefix}.loadpoint.${n}.status.title`).then(
                (s) => {
                    if (alive && s) setCount((c) => Math.max(c, n));
                },
                () => undefined,
            );
        }
        return () => {
            alive = false;
        };
    }, [prefix, enabled, connected, getState]);
    return count;
}

// ── useEvccData ───────────────────────────────────────────────────────────────

function useEvccData(prefix: string, loadpointCount: number) {
    const { subscribe, getState } = useIoBroker();
    const [site, setSite] = useState<SiteState>({ ...DEFAULT_SITE });
    const [loadpoints, setLoadpoints] = useState<LoadpointState[]>(
        Array.from({ length: loadpointCount }, () => ({ ...DEFAULT_LP })),
    );

    const updateSite = useCallback((key: keyof SiteState, val: ioBrokerState['val']) => {
        setSite((prev) => ({ ...prev, [key]: val ?? prev[key] }));
    }, []);

    const updateLp = useCallback((idx: number, key: keyof LoadpointState, val: ioBrokerState['val']) => {
        setLoadpoints((prev) => {
            const next = [...prev];
            next[idx] = { ...next[idx], [key]: val ?? next[idx][key] };
            return next;
        });
    }, []);

    useEffect(() => {
        setSite({ ...DEFAULT_SITE });
        setLoadpoints(Array.from({ length: loadpointCount }, () => ({ ...DEFAULT_LP })));

        // No instance configured: the widget is running off free datapoints, so
        // there is nothing to subscribe to here (and `.status.pvPower` without a
        // prefix would be a bogus id).
        if (!prefix) return;

        const cleanups: (() => void)[] = [];

        const sitePoints: [string, keyof SiteState][] = [
            ['pvPower', 'pvPower'],
            ['gridPower', 'gridPower'],
            ['homePower', 'homePower'],
            ['batteryPower', 'batteryPower'],
            ['batterySoc', 'batterySoc'],
            ['batteryMode', 'batteryMode'],
            ['greenShareHome', 'greenShareHome'],
            ['greenShareLoadpoints', 'greenShareLoadpoints'],
            ['tariffGrid', 'tariffGrid'],
        ];

        for (const [dp, key] of sitePoints) {
            const id = `${prefix}.status.${dp}`;
            const cb = (s: ioBrokerState) => updateSite(key, s.val);
            cleanups.push(subscribe(id, cb));
            getState(id).then((s) => {
                if (s) updateSite(key, s.val);
            });
        }

        for (let n = 1; n <= loadpointCount; n++) {
            const idx = n - 1;
            const base = `${prefix}.loadpoint.${n}.status`;
            const lpPoints: [string, keyof LoadpointState][] = [
                ['chargePower', 'chargePower'],
                ['chargedEnergy', 'chargedEnergy'],
                ['charging', 'charging'],
                ['connected', 'connected'],
                ['mode', 'mode'],
                ['alwaysCharge', 'alwaysCharge'],
                ['vehicleTitle', 'vehicleTitle'],
                ['vehicleSoc', 'vehicleSoc'],
                ['vehicleRange', 'vehicleRange'],
                ['effectiveLimitSoc', 'effectiveLimitSoc'],
                ['sessionSolarPercentage', 'sessionSolarPercentage'],
                ['sessionPrice', 'sessionPrice'],
                ['planActive', 'planActive'],
                ['effectivePlanTime', 'effectivePlanTime'],
                ['chargeDuration', 'chargeDuration'],
                ['phasesActive', 'phasesActive'],
                ['title', 'title'],
                ['chargerFeatureHeating', 'featureHeating'],
            ];
            for (const [dp, key] of lpPoints) {
                const id = `${base}.${dp}`;
                const cb = (s: ioBrokerState) => updateLp(idx, key, s.val);
                cleanups.push(subscribe(id, cb));
                getState(id).then((s) => {
                    if (s) updateLp(idx, key, s.val);
                });
            }
        }

        return () => cleanups.forEach((fn) => fn());
    }, [prefix, loadpointCount, subscribe, getState, updateSite, updateLp]);

    return { site, loadpoints };
}

// ── Animated flow arrow (horizontal, CSS-based) ───────────────────────────────

function FlowArrow({
    active,
    color,
    reverse = false,
    power = 0,
    scale = 1,
}: {
    active: boolean;
    color: string;
    reverse?: boolean;
    power?: number;
    scale?: number;
}) {
    const dur = active ? Math.max(0.5, 2.5 - power / 5000) : 2;
    const h = 16 * scale;
    const dot = 9 * scale;
    const line = Math.max(1, 1.5 * scale);
    return (
        <div className="flex-1 relative flex items-center" style={{ height: h, overflow: 'hidden' }}>
            <div
                className="w-full"
                style={{ height: line, background: active ? color : 'var(--app-border)', opacity: 0.45 }}
            />
            {active && (
                <div
                    style={{
                        position: 'absolute',
                        width: dot,
                        height: dot,
                        borderRadius: '50%',
                        background: color,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        animation: `${reverse ? 'evcc-r' : 'evcc-f'} ${dur}s linear infinite`,
                    }}
                />
            )}
        </div>
    );
}

// ── Animated flow arrow (vertical, SVG-based) ─────────────────────────────────

function VertFlowArrow({
    active,
    color,
    power = 0,
    down = true,
    scale = 1,
}: {
    active: boolean;
    color: string;
    power?: number;
    down?: boolean;
    scale?: number;
}) {
    const dur = active ? Math.max(0.5, 2.5 - power / 5000) : 2;
    const H = 24 * scale;
    const W = 10 * scale;
    const cx = W / 2;
    const path = down ? `M ${cx} 0 L ${cx} ${H}` : `M ${cx} ${H} L ${cx} 0`;
    return (
        <svg width={W} height={H} style={{ overflow: 'visible' }}>
            <line
                x1={cx}
                y1={0}
                x2={cx}
                y2={H}
                stroke={active ? color : 'var(--app-border)'}
                strokeWidth={Math.max(1, 1.5 * scale)}
                strokeOpacity={0.45}
            />
            {active && (
                <circle r={4.5 * scale} fill={color} opacity={0.9}>
                    <animateMotion dur={`${dur}s`} repeatCount="indefinite" path={path} />
                </circle>
            )}
        </svg>
    );
}

// ── Energy flow row (default/card layout) ─────────────────────────────────────

function EnergyFlowRow({ site, showBattery, scale = 1 }: { site: SiteState; showBattery: boolean; scale?: number }) {
    const t = useT();
    const fmtKW = useFmtPower();
    const fmtSoc = useFmtSoc();
    const hasSolar = site.pvPower > 10;
    const gridImport = site.gridPower > 10;
    const gridExport = site.gridPower < -10;
    const battCharge = site.batteryPower < -10;
    const battDisch = site.batteryPower > 10;
    const battActive = battCharge || battDisch;
    const gridColor = gridImport ? '#ef4444' : gridExport ? '#10b981' : 'var(--text-secondary)';
    const battColor = battCharge ? '#3b82f6' : '#f59e0b';

    const colW = 58 * scale;
    const iconSz = Math.max(10, Math.round(16 * scale));
    const valFs = 12 * scale;
    const labelFs = 9 * scale;
    const battFs = 12 * scale;
    const battSub = 10 * scale;
    const battIc = Math.max(10, Math.round(13 * scale));

    return (
        <div className="flex flex-col">
            <style>{`
        @keyframes evcc-f { 0%{left:-6px} 100%{left:calc(100% + 3px)} }
        @keyframes evcc-r { 0%{left:calc(100% + 3px)} 100%{left:-6px} }
      `}</style>

            <div className="flex items-center">
                <div className="flex flex-col items-center" style={{ width: colW, gap: 2 * scale }}>
                    <Sun size={iconSz} color="#f59e0b" />
                    <span className="font-semibold tabular-nums" style={{ color: '#f59e0b', fontSize: valFs }}>
                        {fmtKW(site.pvPower)}
                    </span>
                    <span style={{ color: 'var(--text-secondary)', fontSize: labelFs }}>{t('evcc.solar')}</span>
                </div>

                <FlowArrow active={hasSolar} color="#f59e0b" power={site.pvPower} scale={scale} />

                <div className="flex flex-col items-center" style={{ width: colW, gap: 2 * scale }}>
                    <Home size={iconSz} color="var(--text-secondary)" />
                    <span
                        className="font-semibold tabular-nums"
                        style={{ color: 'var(--text-primary)', fontSize: valFs }}
                    >
                        {fmtKW(site.homePower)}
                    </span>
                    <span style={{ color: 'var(--text-secondary)', fontSize: labelFs }}>{t('evcc.house')}</span>
                </div>

                <FlowArrow
                    active={gridImport || gridExport}
                    color={gridColor}
                    reverse={gridImport}
                    power={Math.abs(site.gridPower)}
                    scale={scale}
                />

                <div className="flex flex-col items-center" style={{ width: colW, gap: 2 * scale }}>
                    <Zap size={iconSz} color={gridColor} />
                    <span className="font-semibold tabular-nums" style={{ color: gridColor, fontSize: valFs }}>
                        {fmtKW(Math.abs(site.gridPower))}
                    </span>
                    <span style={{ color: 'var(--text-secondary)', fontSize: labelFs }}>
                        {gridImport ? t('evcc.grid') : gridExport ? t('evcc.feedIn') : t('evcc.gridLabel')}
                    </span>
                </div>
            </div>

            {showBattery && (
                <div className="flex flex-col items-center">
                    <VertFlowArrow
                        active={battActive}
                        color={battColor}
                        power={Math.abs(site.batteryPower)}
                        down={battCharge}
                        scale={scale}
                    />
                    <div
                        className="flex items-center rounded-xl"
                        style={{
                            background: `${battColor}18`,
                            border: `1px solid ${battColor}44`,
                            gap: 6 * scale,
                            paddingLeft: 12 * scale,
                            paddingRight: 12 * scale,
                            paddingTop: 4 * scale,
                            paddingBottom: 4 * scale,
                        }}
                    >
                        <Battery size={battIc} color={battColor} />
                        <span className="font-bold tabular-nums" style={{ color: battColor, fontSize: battFs }}>
                            {fmtSoc(site.batterySoc)}
                        </span>
                        {site.batteryPower !== 0 && (
                            <span style={{ color: 'var(--text-secondary)', fontSize: battSub }}>
                                · {fmtKW(Math.abs(site.batteryPower))}
                            </span>
                        )}
                        {site.batteryMode && site.batteryMode !== 'normal' && site.batteryMode !== 'unknown' && (
                            <span style={{ color: 'var(--text-secondary)', fontSize: battSub }}>
                                · {site.batteryMode}
                            </span>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

// ── Energy flow SVG (flow layout only) ───────────────────────────────────────

function FlowPath({
    x1,
    y1,
    x2,
    y2,
    active,
    color,
    reverse = false,
    power = 0,
}: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    active: boolean;
    color: string;
    reverse?: boolean;
    power?: number;
}) {
    const dur = active ? Math.max(0.6, 2.0 - power / 5000) : 2;
    const fwd = `M ${x1} ${y1} L ${x2} ${y2}`;
    const rev = `M ${x2} ${y2} L ${x1} ${y1}`;
    const animPath = reverse ? rev : fwd;
    return (
        <g>
            <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={active ? color : 'var(--app-border)'}
                strokeWidth={active ? 2 : 1.5}
                strokeOpacity={active ? 0.25 : 0.4}
            />
            {active &&
                [0, 0.35, 0.7].map((offset, i) => (
                    <circle key={i} r={2.8} fill={color} opacity={0.9}>
                        <animateMotion
                            dur={`${dur}s`}
                            begin={`${-offset * dur}s`}
                            repeatCount="indefinite"
                            path={animPath}
                        />
                    </circle>
                ))}
        </g>
    );
}

function EnergyFlowSVG({
    site,
    loadpoints,
    showBattery,
    visibleLpIndices,
}: {
    site: SiteState;
    loadpoints: LoadpointState[];
    showBattery: boolean;
    visibleLpIndices: number[];
}) {
    const t = useT();
    const fmtKW = useFmtPower();
    const fmtSoc = useFmtSoc();
    const hasSolar = site.pvPower > 10;
    const gridImport = site.gridPower > 10;
    const gridExport = site.gridPower < -10;
    const battCharge = site.batteryPower < -10;
    const battDisch = site.batteryPower > 10;
    const visLps = visibleLpIndices.map((i) => loadpoints[i]).filter(Boolean);
    const chargingLps = visLps.filter((lp) => lp.chargePower > 10);
    const gridColor = gridImport ? '#ef4444' : gridExport ? '#10b981' : 'var(--text-secondary)';
    const battColor = battCharge ? '#3b82f6' : '#f59e0b';
    const cx = 110,
        cy = 75,
        sx = 35,
        sy = 35,
        gx = 185,
        gy = 35,
        bx = 35,
        by = 140;
    const lpPositions = visLps.map((_, i) => ({ x: 185, y: showBattery ? 105 + i * 40 : 120 + i * 35 }));

    return (
        <svg viewBox="0 0 220 170" className="w-full h-full" style={{ overflow: 'visible' }}>
            <FlowPath x1={sx} y1={sy} x2={cx} y2={cy} active={hasSolar} color="#f59e0b" power={site.pvPower} />
            <FlowPath
                x1={gx}
                y1={gy}
                x2={cx}
                y2={cy}
                active={gridImport}
                color="#ef4444"
                power={Math.abs(site.gridPower)}
            />
            <FlowPath
                x1={gx}
                y1={gy}
                x2={cx}
                y2={cy}
                active={gridExport}
                color="#10b981"
                reverse
                power={Math.abs(site.gridPower)}
            />
            {showBattery && (
                <>
                    <FlowPath
                        x1={bx}
                        y1={by}
                        x2={cx}
                        y2={cy}
                        active={battDisch}
                        color="#f59e0b"
                        power={Math.abs(site.batteryPower)}
                    />
                    <FlowPath
                        x1={bx}
                        y1={by}
                        x2={cx}
                        y2={cy}
                        active={battCharge}
                        color="#3b82f6"
                        reverse
                        power={Math.abs(site.batteryPower)}
                    />
                </>
            )}
            {lpPositions.map((pos, i) => (
                <FlowPath
                    key={i}
                    x1={cx}
                    y1={cy}
                    x2={pos.x}
                    y2={pos.y}
                    active={chargingLps.includes(visLps[i])}
                    color={visLps[i].featureHeating ? '#f97316' : '#6366f1'}
                    power={visLps[i].chargePower}
                />
            ))}
            <circle cx={sx} cy={sy} r={18} fill="#f59e0b22" stroke="#f59e0b" strokeWidth={1.5} />
            <text x={sx} y={sy + 5} textAnchor="middle" fontSize={14}>
                ☀️
            </text>
            <text x={sx} y={sy + 26} textAnchor="middle" fontSize={8} fill="#f59e0b" fontWeight="bold">
                {hasSolar ? fmtKW(site.pvPower) : '–'}
            </text>
            <text x={sx} y={sy + 35} textAnchor="middle" fontSize={7} fill="var(--text-secondary)">
                {t('evcc.solar')}
            </text>
            <circle cx={gx} cy={gy} r={18} fill={`${gridColor}22`} stroke={gridColor} strokeWidth={1.5} />
            <text x={gx} y={gy + 5} textAnchor="middle" fontSize={13}>
                ⚡
            </text>
            <text x={gx} y={gy + 26} textAnchor="middle" fontSize={8} fill={gridColor} fontWeight="bold">
                {fmtKW(Math.abs(site.gridPower))}
            </text>
            <text x={gx} y={gy + 35} textAnchor="middle" fontSize={7} fill="var(--text-secondary)">
                {gridImport ? t('evcc.grid') : gridExport ? t('evcc.feedIn') : t('evcc.gridLabel')}
            </text>
            <circle cx={cx} cy={cy} r={22} fill="var(--app-surface)" stroke="var(--app-border)" strokeWidth={2} />
            <text x={cx} y={cy + 5} textAnchor="middle" fontSize={15}>
                🏠
            </text>
            <text x={cx} y={cy + 20} textAnchor="middle" fontSize={8} fill="var(--text-primary)" fontWeight="bold">
                {fmtKW(site.homePower)}
            </text>
            <text x={cx} y={cy + 30} textAnchor="middle" fontSize={7} fill="var(--text-secondary)">
                {t('evcc.house')}
            </text>
            {showBattery && (
                <>
                    <circle cx={bx} cy={by} r={18} fill={`${battColor}22`} stroke={battColor} strokeWidth={1.5} />
                    <text x={bx} y={by + 5} textAnchor="middle" fontSize={13}>
                        🔋
                    </text>
                    <text x={bx} y={by + 26} textAnchor="middle" fontSize={8} fill={battColor} fontWeight="bold">
                        {fmtSoc(site.batterySoc)}
                    </text>
                    <text x={bx} y={by + 35} textAnchor="middle" fontSize={7} fill="var(--text-secondary)">
                        {site.batteryPower !== 0 ? fmtKW(Math.abs(site.batteryPower)) : '–'}
                    </text>
                </>
            )}
            {lpPositions.map((pos, i) => {
                const lp = visLps[i];
                const isCharging = lp.chargePower > 10;
                const isConnected = lp.connected;
                const isHeat = lp.featureHeating;
                const baseColor = isHeat ? '#f97316' : '#6366f1';
                const color = isCharging
                    ? baseColor
                    : isConnected
                      ? isHeat
                          ? '#fb923c'
                          : '#818cf8'
                      : 'var(--text-secondary)';
                return (
                    <g key={i}>
                        <circle
                            cx={pos.x}
                            cy={pos.y}
                            r={16}
                            fill={`${isConnected || isHeat ? baseColor : 'var(--app-border)'}22`}
                            stroke={color}
                            strokeWidth={1.5}
                        />
                        <text x={pos.x} y={pos.y + 5} textAnchor="middle" fontSize={12}>
                            {isHeat ? '🔥' : isConnected ? '🚗' : '🔌'}
                        </text>
                        <text x={pos.x} y={pos.y + 24} textAnchor="middle" fontSize={8} fill={color} fontWeight="bold">
                            {isCharging
                                ? fmtKW(lp.chargePower)
                                : !isHeat && lp.vehicleSoc > 0
                                  ? fmtSoc(lp.vehicleSoc)
                                  : '–'}
                        </text>
                        {isCharging && (
                            <circle cx={pos.x + 11} cy={pos.y - 11} r={3} fill={baseColor}>
                                <animate attributeName="opacity" values="1;0.3;1" dur="1.2s" repeatCount="indefinite" />
                            </circle>
                        )}
                    </g>
                );
            })}
        </svg>
    );
}

// ── Compact row ───────────────────────────────────────────────────────────────

function CompactRow({ site, showBattery, scale = 1 }: { site: SiteState; showBattery: boolean; scale?: number }) {
    const fmtKW = useFmtPower();
    const fmtSoc = useFmtSoc();
    const gridColor = site.gridPower > 0 ? '#ef4444' : site.gridPower < 0 ? '#10b981' : 'var(--text-secondary)';
    const battColor = site.batteryPower < 0 ? '#3b82f6' : '#f59e0b';
    const fs = 12 * scale;
    const dotFs = 9 * scale;
    return (
        <div className="flex items-center flex-wrap" style={{ gap: 8 * scale, fontSize: fs }}>
            <span className="flex items-center gap-1 font-medium" style={{ color: '#f59e0b' }}>
                ☀️ {fmtKW(site.pvPower)}
            </span>
            <span style={{ color: 'var(--text-secondary)', fontSize: dotFs }}>·</span>
            <span className="flex items-center gap-1 font-medium" style={{ color: 'var(--text-primary)' }}>
                🏠 {fmtKW(site.homePower)}
            </span>
            <span style={{ color: 'var(--text-secondary)', fontSize: dotFs }}>·</span>
            <span className="flex items-center gap-1 font-medium" style={{ color: gridColor }}>
                ⚡ {fmtKW(Math.abs(site.gridPower))}
            </span>
            {showBattery && (
                <>
                    <span style={{ color: 'var(--text-secondary)', fontSize: dotFs }}>·</span>
                    <span className="flex items-center gap-1 font-medium" style={{ color: battColor }}>
                        🔋 {fmtSoc(site.batterySoc)}
                    </span>
                </>
            )}
        </div>
    );
}

// ── Battery-only view ─────────────────────────────────────────────────────────

function BatteryView({ site, scale = 1 }: { site: SiteState; scale?: number }) {
    const fmtKW = useFmtPower();
    const fmtSoc = useFmtSoc();
    const battCharge = site.batteryPower < -10;
    const battDisch = site.batteryPower > 10;
    const battColor = battCharge ? '#3b82f6' : battDisch ? '#f59e0b' : '#10b981';
    const soc = Math.max(0, Math.min(100, site.batterySoc));

    const iconFs = 36 * scale;
    const barH = 20 * scale;
    const barW = 140 * scale;
    const socFs = 11 * scale;
    const valFs = 14 * scale;
    const modeFs = 10 * scale;

    return (
        <div className="flex flex-col items-center justify-center h-full" style={{ gap: 12 * scale }}>
            <div style={{ fontSize: iconFs, lineHeight: 1 }}>🔋</div>
            <div style={{ width: '100%', maxWidth: barW }}>
                <div
                    className="relative rounded-full overflow-hidden"
                    style={{ height: barH, background: 'var(--app-border)' }}
                >
                    <div
                        className="absolute inset-y-0 left-0 rounded-full transition-all duration-700"
                        style={{ width: `${soc}%`, background: battColor }}
                    />
                    <span
                        className="absolute inset-0 flex items-center justify-center font-bold"
                        style={{ color: '#fff', textShadow: '0 1px 2px #0005', fontSize: socFs }}
                    >
                        {fmtSoc(soc)}
                    </span>
                </div>
            </div>
            {site.batteryPower !== 0 && (
                <div className="font-semibold" style={{ color: battColor, fontSize: valFs }}>
                    {battCharge ? '↓ ' : battDisch ? '↑ ' : ''}
                    {fmtKW(Math.abs(site.batteryPower))}
                </div>
            )}
            {site.batteryMode && site.batteryMode !== 'normal' && site.batteryMode !== 'unknown' && (
                <div style={{ color: 'var(--text-secondary)', fontSize: modeFs }}>{site.batteryMode}</div>
            )}
        </div>
    );
}

// ── Production-only view ──────────────────────────────────────────────────────

function ProductionView({ site, scale = 1 }: { site: SiteState; scale?: number }) {
    const t = useT();
    const fmtKW = useFmtPower();
    const feedIn = site.gridPower < -10;
    const feedInW = Math.abs(Math.min(0, site.gridPower));
    const iconFs = 30 * scale;
    const valFs = 30 * scale;
    const subFs = 12 * scale;
    const greenFs = 10 * scale;

    return (
        <div className="flex flex-col items-center justify-center h-full" style={{ gap: 8 * scale }}>
            <div style={{ fontSize: iconFs, lineHeight: 1 }}>☀️</div>
            <div className="font-black" style={{ color: '#f59e0b', fontSize: valFs, lineHeight: 1 }}>
                {fmtKW(site.pvPower)}
            </div>
            {feedIn && (
                <div className="flex items-center gap-1" style={{ color: '#10b981', fontSize: subFs }}>
                    <span>↗</span>
                    <span>{t('evcc.feedInPower', { power: fmtKW(feedInW) })}</span>
                </div>
            )}
            {site.greenShareHome > 0 && (
                <div style={{ color: '#10b981', fontSize: greenFs }}>
                    🌿 {t('evcc.greenShare', { pct: Math.round(site.greenShareHome * 100) })}
                </div>
            )}
        </div>
    );
}

// ── Consumption-only view ─────────────────────────────────────────────────────

function ConsumptionView({ site, scale = 1 }: { site: SiteState; scale?: number }) {
    const fmtKW = useFmtPower();
    const gridImport = site.gridPower > 10;
    const gridColor = gridImport ? '#ef4444' : '#10b981';
    const iconFs = 30 * scale;
    const valFs = 30 * scale;
    const subFs = 12 * scale;
    const tariffFs = 10 * scale;
    return (
        <div className="flex flex-col items-center justify-center h-full" style={{ gap: 8 * scale }}>
            <div style={{ fontSize: iconFs, lineHeight: 1 }}>🏠</div>
            <div className="font-black" style={{ color: 'var(--text-primary)', fontSize: valFs, lineHeight: 1 }}>
                {fmtKW(site.homePower)}
            </div>
            <div className="flex items-center gap-1" style={{ color: gridColor, fontSize: subFs }}>
                <span>{gridImport ? '↓ Bezug' : '↑ Einspeisung'}</span>
                <span className="font-semibold">{fmtKW(Math.abs(site.gridPower))}</span>
            </div>
            {site.tariffGrid > 0 && (
                <div style={{ color: 'var(--text-secondary)', fontSize: tariffFs }}>
                    {site.tariffGrid.toFixed(4)} €/kWh
                </div>
            )}
        </div>
    );
}

// ── SocBar ────────────────────────────────────────────────────────────────────

function SocBar({
    current,
    target,
    color,
    scale = 1,
}: {
    current: number;
    target: number;
    color: string;
    scale?: number;
}) {
    return (
        <div
            className="relative rounded-full overflow-hidden"
            style={{ height: 8 * scale, background: 'var(--app-border)' }}
        >
            <div
                className="absolute left-0 top-0 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, current)}%`, background: color }}
            />
            {target > 0 && target < 100 && (
                <div
                    className="absolute top-0 h-full"
                    style={{
                        left: `${target}%`,
                        width: Math.max(1, 2 * scale),
                        background: 'var(--text-primary)',
                        opacity: 0.6,
                    }}
                />
            )}
        </div>
    );
}

// ── LoadpointCard ─────────────────────────────────────────────────────────────

function LoadpointCard({
    lp,
    idx,
    prefix,
    compact,
    scale = 1,
}: {
    lp: LoadpointState;
    idx: number;
    prefix: string;
    compact: boolean;
    scale?: number;
}) {
    const t = useT();
    const { setState } = useIoBroker();
    const fmtKW = useFmtPower();
    const fmtSoc = useFmtSoc();

    const [pendingMode, setPendingMode] = useState<string | null>(null);
    const [pendingAlways, setPendingAlways] = useState<boolean | null>(null);
    const [pendingLimitSoc, setPendingLimitSoc] = useState<number | null>(null);

    useEffect(() => {
        if (pendingMode !== null && lp.mode === pendingMode) setPendingMode(null);
    }, [lp.mode, pendingMode]);

    useEffect(() => {
        if (pendingAlways !== null && isAlwaysCharge(lp.alwaysCharge) === pendingAlways) setPendingAlways(null);
    }, [lp.alwaysCharge, pendingAlways]);

    useEffect(() => {
        if (pendingAlways === null) return;
        const id = setTimeout(() => setPendingAlways(null), 35000);
        return () => clearTimeout(id);
    }, [pendingAlways]);

    useEffect(() => {
        if (pendingLimitSoc !== null && lp.effectiveLimitSoc === pendingLimitSoc) setPendingLimitSoc(null);
    }, [lp.effectiveLimitSoc, pendingLimitSoc]);

    useEffect(() => {
        if (pendingMode === null) return;
        const id = setTimeout(() => setPendingMode(null), 35000);
        return () => clearTimeout(id);
    }, [pendingMode]);

    useEffect(() => {
        if (pendingLimitSoc === null) return;
        const id = setTimeout(() => setPendingLimitSoc(null), 35000);
        return () => clearTimeout(id);
    }, [pendingLimitSoc]);

    const smartModes = usesSmartModes(lp);
    const modes = smartModes ? SMART_MODES : LEGACY_MODES;
    const alwaysCharge = isAlwaysCharge(lp.alwaysCharge);
    const displayAlways = pendingAlways ?? alwaysCharge;
    const pvControlId = `${prefix}.loadpoint.${idx + 1}.control.pvControl`;

    const setMode = (modeKey: string) => {
        if (modeKey !== 'smart') {
            setPendingMode(modeKey);
            setState(pvControlId, MODE_MAP[modeKey]);
            return;
        }
        // Writing pv would switch "always charge" off; already in Smart there is
        // nothing to do, otherwise the old value that keeps the option is written.
        if (lp.mode === 'smart') return;
        setPendingMode('smart');
        setState(pvControlId, alwaysCharge ? MODE_MAP.minpv : MODE_MAP.pv);
    };
    // Through the adapter only reachable together with Smart: minpv = on, pv = off.
    const toggleAlways = () => {
        const next = !displayAlways;
        setPendingAlways(next);
        if (lp.mode !== 'smart') setPendingMode('smart');
        setState(pvControlId, next ? MODE_MAP.minpv : MODE_MAP.pv);
    };
    const setLimitSoc = (v: number) => {
        setPendingLimitSoc(v);
        setState(`${prefix}.loadpoint.${idx + 1}.control.limitSoc`, v);
    };

    const displayMode = pendingMode ?? lp.mode;
    const displayLimitSoc = pendingLimitSoc ?? lp.effectiveLimitSoc;

    const lpTitle = lp.title || t('evcc.loadpoint', { n: idx + 1 });
    const vehicleName = lp.vehicleTitle || lpTitle;

    const isHeating = lp.featureHeating;
    const accent = isHeating ? '#f97316' : '#6366f1';

    if (compact) {
        const HeadIcon = isHeating ? Flame : lp.connected ? PlugZap : Plug;
        const headColor = isHeating ? accent : lp.connected ? accent : 'var(--text-secondary)';
        const fs = 12 * scale;
        const dot = Math.max(4, 6 * scale);
        return (
            <div className="flex items-center flex-wrap" style={{ gap: 8 * scale, fontSize: fs }}>
                <HeadIcon size={Math.max(10, Math.round(13 * scale))} color={headColor} />
                <span style={{ color: isHeating || lp.connected ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                    {isHeating ? lpTitle : lp.connected ? vehicleName : lpTitle}
                </span>
                {!isHeating && lp.vehicleSoc > 0 && (
                    <span style={{ color: accent }}>
                        {fmtSoc(lp.vehicleSoc)}→{fmtLimitSoc(lp.effectiveLimitSoc)}
                    </span>
                )}
                {lp.charging && (
                    <span className="flex items-center gap-1" style={{ color: accent }}>
                        <span
                            className="inline-block rounded-full animate-pulse"
                            style={{ background: accent, width: dot, height: dot }}
                        />
                        {fmtKW(lp.chargePower)}
                    </span>
                )}
                <span
                    className="ml-auto font-medium flex items-center gap-1"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    {pendingMode !== null && (
                        <span
                            className="inline-block rounded-full animate-pulse"
                            style={{ background: 'var(--text-secondary)', width: dot, height: dot }}
                        />
                    )}
                    {modes.find((m) => m.key === displayMode)?.label ?? displayMode}
                    {smartModes && displayMode === 'smart' && displayAlways && ' ♾'}
                </span>
            </div>
        );
    }

    const HeadIcon = isHeating ? Flame : lp.connected ? PlugZap : Plug;
    const headColor = isHeating ? accent : lp.connected ? accent : 'var(--text-secondary)';
    const titleFs = 14 * scale;
    const labelFs = 11 * scale;
    const subFs = 11 * scale;
    const valFs = 12 * scale;
    const headIcSz = Math.max(12, Math.round(16 * scale));
    const carIcSz = Math.max(8, Math.round(11 * scale));
    const minBtnH = 28 * scale;
    const modeFs = 11 * scale;
    const chargeDot = Math.max(5, 8 * scale);
    const pendingDot = Math.max(4, 6 * scale);

    return (
        <div
            className="border-t"
            style={{
                borderColor: 'var(--app-border)',
                paddingTop: 8 * scale,
                display: 'flex',
                flexDirection: 'column',
                gap: 8 * scale,
            }}
        >
            <div className="flex items-center" style={{ gap: 8 * scale }}>
                <HeadIcon size={headIcSz} color={headColor} />
                <span
                    className="font-semibold flex-1 truncate"
                    style={{ color: 'var(--text-primary)', fontSize: titleFs }}
                >
                    {isHeating ? lpTitle : lp.connected ? vehicleName : lpTitle}
                </span>
                {lp.charging && (
                    <span className="flex items-center gap-1" style={{ color: accent, fontSize: valFs }}>
                        <span
                            className="inline-block rounded-full animate-pulse"
                            style={{ background: accent, width: chargeDot, height: chargeDot }}
                        />
                        {t(isHeating ? 'evcc.heating' : 'evcc.charging')}
                    </span>
                )}
                {lp.chargePower > 0 && (
                    <span className="font-bold" style={{ color: accent, fontSize: valFs }}>
                        {fmtKW(lp.chargePower)}
                    </span>
                )}
            </div>

            {!isHeating && lp.connected && lp.vehicleSoc > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 * scale }}>
                    <div
                        className="flex items-center justify-between"
                        style={{ color: 'var(--text-secondary)', fontSize: labelFs }}
                    >
                        <div className="flex items-center gap-1">
                            <Car size={carIcSz} />
                            <span>{fmtSoc(lp.vehicleSoc)}</span>
                            {lp.vehicleRange > 0 && <span>· {Math.round(lp.vehicleRange)} km</span>}
                        </div>
                        <div className="flex items-center gap-1">
                            <span>{t('evcc.targetSoc')}</span>
                            <button
                                className="font-semibold hover:opacity-80 flex items-center gap-0.5"
                                style={{ color: '#6366f1' }}
                                onClick={() => setLimitSoc(Math.min(100, displayLimitSoc + 10))}
                            >
                                {pendingLimitSoc !== null && (
                                    <span
                                        className="inline-block rounded-full animate-pulse"
                                        style={{ background: '#6366f1', width: pendingDot, height: pendingDot }}
                                    />
                                )}
                                {fmtLimitSoc(displayLimitSoc)}
                            </button>
                            {lp.sessionSolarPercentage > 0 && (
                                <span style={{ color: '#10b981' }}>· 🌿 {Math.round(lp.sessionSolarPercentage)}%</span>
                            )}
                        </div>
                    </div>
                    <SocBar current={lp.vehicleSoc} target={lp.effectiveLimitSoc} color="#6366f1" scale={scale} />
                </div>
            )}

            {lp.charging && (
                <div
                    className="flex items-center"
                    style={{ color: 'var(--text-secondary)', gap: 12 * scale, fontSize: subFs }}
                >
                    {lp.chargeDuration > 0 && <span>{fmtDuration(lp.chargeDuration)}</span>}
                    {lp.chargedEnergy > 0 && <span>{(lp.chargedEnergy / 1000).toFixed(2)} kWh</span>}
                    {lp.sessionPrice > 0 && <span>{lp.sessionPrice.toFixed(2)} €</span>}
                    {lp.phasesActive > 0 && <span>{lp.phasesActive}ϕ</span>}
                    {lp.planActive && lp.effectivePlanTime && (
                        <span style={{ color: '#f59e0b' }}>
                            📅{' '}
                            {new Date(lp.effectivePlanTime).toLocaleTimeString(undefined, {
                                hour: '2-digit',
                                minute: '2-digit',
                            })}
                        </span>
                    )}
                </div>
            )}

            <div className="flex" style={{ gap: 4 * scale }}>
                {modes.map((m) => {
                    const active = displayMode === m.key;
                    const pending = active && pendingMode !== null;
                    return (
                        <button
                            key={m.key}
                            onClick={() => setMode(m.key)}
                            className="flex-1 font-medium rounded-md transition-all hover:opacity-90 active:scale-95 flex items-center justify-center gap-1"
                            style={{
                                minHeight: minBtnH,
                                fontSize: modeFs,
                                background: active ? m.activeColor : 'var(--app-bg)',
                                color: active ? '#fff' : 'var(--text-secondary)',
                                border: `1px solid ${active ? m.activeColor : 'var(--app-border)'}`,
                                opacity: pending ? 0.75 : 1,
                            }}
                        >
                            {pending && (
                                <span
                                    className="inline-block rounded-full animate-pulse bg-white"
                                    style={{ width: pendingDot, height: pendingDot }}
                                />
                            )}
                            {m.label}
                        </button>
                    );
                })}
                {smartModes && !isHeating && (
                    <button
                        onClick={toggleAlways}
                        title={t('evcc.alwaysCharge')}
                        aria-label={t('evcc.alwaysCharge')}
                        aria-pressed={displayAlways}
                        className="font-medium rounded-md transition-all hover:opacity-90 active:scale-95 flex items-center justify-center gap-1"
                        style={{
                            minHeight: minBtnH,
                            minWidth: minBtnH,
                            paddingInline: 6 * scale,
                            fontSize: modeFs * 1.3,
                            background: displayAlways ? ALWAYS_COLOR : 'var(--app-bg)',
                            color: displayAlways ? '#fff' : 'var(--text-secondary)',
                            border: `1px solid ${displayAlways ? ALWAYS_COLOR : 'var(--app-border)'}`,
                            opacity: pendingAlways !== null ? 0.75 : displayMode === 'smart' ? 1 : 0.6,
                        }}
                    >
                        {pendingAlways !== null && (
                            <span
                                className="inline-block rounded-full animate-pulse"
                                style={{
                                    width: pendingDot,
                                    height: pendingDot,
                                    background: displayAlways ? '#fff' : 'var(--text-secondary)',
                                }}
                            />
                        )}
                        ♾
                    </button>
                )}
            </div>
        </div>
    );
}

// ── EvccWidget ────────────────────────────────────────────────────────────────

/**
 * The unit and the charge-level decimals are read here and handed to every formatter
 * below through PowerUnitContext / SocDecimalsContext; the real widget (EvccWidgetInner) sits underneath so it can
 * use the hook for its own strings (the custom layout's `value` / `extraFields`).
 */
export function EvccWidget(props: WidgetProps) {
    const unit = normalizePowerUnit(props.config.options?.powerUnit);
    const socDecimals = normalizeSocDecimals(props.config.options?.socDecimals);
    return (
        <PowerUnitContext.Provider value={unit}>
            <SocDecimalsContext.Provider value={socDecimals}>
                <EvccWidgetInner {...props} />
            </SocDecimalsContext.Provider>
        </PowerUnitContext.Provider>
    );
}

function EvccWidgetInner({ config }: WidgetProps) {
    const t = useT();
    const fmtKW = useFmtPower();
    const fmtSoc = useFmtSoc();
    const socNum = useSocNum();
    const { connected } = useIoBroker();
    const o = config.options ?? {};
    // `??`, not `||`: an EMPTY prefix is a deliberate state — the widget then runs
    // purely off the datapoints configured below, with no evcc instance at all.
    // Only an unset option falls back, which is what a freshly added widget has.
    const prefix = ((o.evccPrefix as string) ?? 'evcc.0').trim();
    const loadpointCount = Math.max(1, Math.min(8, (o.loadpointCount as number) ?? 1));
    const showBattery = (o.showBattery as boolean) ?? true;
    const showLoadpoints = (o.showLoadpoints as boolean) ?? true;
    const layout = config.layout ?? 'default';
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const WidgetIcon = getWidgetIcon(o.icon as string | undefined, Zap);

    // ── responsive sizing ─────────────────────────────────────────────────────
    // Everything below is measured against scale 1, and scale 1 is deliberately the
    // size of every other widget: a 12 px title next to a 20 px icon, 14/12/11 px in
    // the loadpoint card. So the automatic scaling only ever SHRINKS — down to
    // `autoScaleMin` for a tile too narrow for the three flow columns (3 × 58 px plus
    // the arrows ≈ REF_W). It used to run up to 2.2×, which made a freshly added
    // widget (12 columns, and 2.2× at full width) tower over its neighbours; growing
    // is now the user's decision, via the scale sliders or a raised `autoScaleMax`.
    const [boxRef, boxSize, boxNode] = useContainerSize();
    const autoScaleEnabled = o.autoScale !== false;
    const REF_W = 280;
    const autoMin = (o.autoScaleMin as number) ?? 0.6;
    const autoMax = (o.autoScaleMax as number) ?? 1;
    const autoScale = autoScaleEnabled ? Math.max(autoMin, Math.min(autoMax, boxSize.w / REF_W)) : 1;
    // Every size here is an inline pixel value, so the Tailwind text-* rules that
    // carry --font-scale for the other widgets never reach it. Read the variable off
    // our own box instead — that picks up a layout- or section-scoped override too.
    const fontScale = useCssFontScale(boxNode);
    const globalScale = ((o.sizeScale as number) ?? 1) * fontScale;
    const headerScale = ((o.headerScale as number) ?? 1) * autoScale * globalScale;
    const flowScale = ((o.flowScale as number) ?? 1) * autoScale * globalScale;
    const lpScale = ((o.loadpointScale as number) ?? 1) * autoScale * globalScale;
    const mainScale = ((o.mainScale as number) ?? 1) * autoScale * globalScale;
    const tariffScale = ((o.tariffScale as number) ?? 1) * autoScale * globalScale;

    // ── Which loadpoints to show (0-based indices); default = all ────────────
    const visibleLpIndices: number[] = (() => {
        const raw = o.visibleLoadpoints as number[] | undefined;
        if (raw && raw.length > 0) return raw;
        return Array.from({ length: loadpointCount }, (_, i) => i);
    })();

    // ── Battery datapoints (manual override) ──────────────────────────────────
    const batterySocDp = (o.batterySocDatapoint as string) ?? '';
    const batteryPowerDp = (o.batteryPowerDatapoint as string) ?? '';
    const effectiveBattDp = batterySocDp || (prefix ? `${prefix}.status.battery` : '');

    const { value: extSoc } = useDatapoint(effectiveBattDp);
    const { value: extPower } = useDatapoint(batteryPowerDp);
    const battPowerFactor = usePowerFactor(batteryPowerDp);
    // Inverters disagree on the sign of the battery power; the widget expects
    // negative = charging, so a datapoint with positive = charging needs flipping (#803).
    const battPowerSign = ((o.batteryPowerInvert as boolean) ?? false) ? -1 : 1;

    // Grid power fallback chain — the evcc adapter reshaped the grid states
    // several times:
    //   • `status.gridPower`      flat number (old adapters, read in useEvccData)
    //   • `status.grid`           JSON object {"power":…} (resolved nodes off)
    //   • `status.Grid.power`     resolved nodes, adapter ≤ 0.2.8
    //   • `status.Grid.Power`     resolved nodes, adapter ≥ 0.2.9 (issue #516)
    // First source with a finite number wins; a manual datapoint beats them all.
    const gridPowerDp = (o.gridPowerDatapoint as string) ?? '';
    const { value: gridManual } = useDatapoint(gridPowerDp);
    // Production and house consumption, same override mechanism as grid and battery.
    // With all five set the widget needs no evcc instance at all (#629).
    const pvPowerDp = (o.pvPowerDatapoint as string) ?? '';
    const homePowerDp = (o.homePowerDatapoint as string) ?? '';
    const { value: pvManual } = useDatapoint(pvPowerDp);
    const { value: homeManual } = useDatapoint(homePowerDp);
    // Does an evcc instance publish the house consumption? Decides below whether
    // the widget has to work it out from the balance.
    const { value: evccHomeRaw } = useDatapoint(prefix ? `${prefix}.status.homePower` : '');
    // Adapters publish W or kW as they please, so normalise by the datapoint's own
    // unit — without it a 4.2 kW reading renders as "0.00 kW" and the flow line
    // stays dead, which looks exactly like a wrong datapoint.
    const pvFactor = usePowerFactor(pvPowerDp);
    const homeFactor = usePowerFactor(homePowerDp);
    const gridFactor = usePowerFactor(gridPowerDp);
    const pvRaw = pvPowerDp ? parsePower(pvManual) : null;
    const homeRaw = homePowerDp ? parsePower(homeManual) : null;
    const pvPowerOverride = pvRaw != null ? pvRaw * pvFactor : null;
    const homePowerOverride = homeRaw != null ? homeRaw * homeFactor : null;
    const { value: gridRaw } = useDatapoint(prefix ? `${prefix}.status.grid` : '');
    const { value: gridNodeUpper } = useDatapoint(prefix ? `${prefix}.status.Grid.Power` : '');
    const { value: gridNodeLower } = useDatapoint(prefix ? `${prefix}.status.Grid.power` : '');
    const gridManualW = (() => {
        const raw = gridPowerDp ? parsePower(gridManual) : null;
        return raw != null ? raw * gridFactor : null;
    })();
    const gridPowerOverride =
        gridManualW ?? parsePower(gridNodeUpper) ?? parsePower(gridNodeLower) ?? parsePower(gridRaw);

    // The bar is a balance: it reads every loadpoint the instance has, not only the
    // `loadpointCount` configured for the cards of the other layouts.
    const detectedLpCount = useDetectedLoadpointCount(prefix, layout === 'bar' && showLoadpoints);
    const dataLpCount = Math.max(loadpointCount, detectedLpCount);
    const { site: rawSite, loadpoints } = useEvccData(prefix, dataLpCount);

    // Metered consumers (smart plugs and the like): their own bracket in the bar,
    // their own node in the rail diagram. The custom grid may hold either.
    const usesConsumers = layout === 'bar' || layout === 'rail' || layout === 'custom';
    const meterDefs = usesConsumers ? ((o.barConsumers as EvccBarConsumer[] | undefined) ?? []) : [];
    const meterRefs = meterDefs.map((c) => (c.datapoint ?? '').trim()).filter(Boolean);
    const meterStates = useTemplateStates(meterRefs);
    const meterFactors = usePowerFactors(meterRefs.map((ref) => splitDpRef(ref).id));

    const batteryJson = (() => {
        if (!effectiveBattDp || extSoc == null) return null;
        const str = String(extSoc).trim();
        if (!str.startsWith('{')) return null;
        try {
            return JSON.parse(str) as { soc?: number; power?: number };
        } catch {
            return null;
        }
    })();

    const siteWithOverrides: SiteState = {
        ...rawSite,
        ...(pvPowerOverride != null ? { pvPower: pvPowerOverride } : {}),
        ...(homePowerOverride != null ? { homePower: homePowerOverride } : {}),
        ...(gridPowerOverride != null ? { gridPower: gridPowerOverride } : {}),
        ...(batteryJson
            ? {
                  ...(batteryJson.soc != null ? { batterySoc: batteryJson.soc } : {}),
                  ...(batteryJson.power != null ? { batteryPower: batteryJson.power } : {}),
              }
            : {
                  ...(effectiveBattDp && extSoc != null ? { batterySoc: parseFloat(String(extSoc)) } : {}),
                  ...(batteryPowerDp && extPower != null
                      ? { batteryPower: parseFloat(String(extPower)) * battPowerFactor * battPowerSign }
                      : {}),
              }),
    };

    // Without evcc most sources have no house consumption of their own: a Shelly 3EM
    // measures only the grid, an inverter only PV and battery. The house is then the
    // balance — what comes from PV, grid and battery, minus what goes to the cars (#629).
    // Only when no datapoint is set AND no evcc instance publishes homePower, so an
    // evcc setup keeps evcc's own number.
    const deriveHome =
        !homePowerDp && !!(pvPowerDp || gridPowerDp || batteryPowerDp) && parsePower(evccHomeRaw) == null;
    const site: SiteState = deriveHome
        ? {
              ...siteWithOverrides,
              homePower: Math.max(
                  0,
                  (siteWithOverrides.pvPower || 0) +
                      (siteWithOverrides.gridPower || 0) +
                      (siteWithOverrides.batteryPower || 0) -
                      loadpoints.reduce((n, lp) => n + Math.max(0, lp.chargePower || 0), 0),
              ),
          }
        : siteWithOverrides;

    // ── shared header element ────────────────────────────────────────────────
    const headerIcon = Math.max(10, Math.round(((o.iconSize as number) || 20) * headerScale));
    const headerFs = 12 * headerScale;
    const headerEl =
        showTitle || showIcon ? (
            <div className="flex items-center shrink-0 min-w-0" style={{ gap: 6 * headerScale }}>
                {showIcon && (
                    <WidgetIcon
                        className="aura-widget-icon"
                        size={headerIcon}
                        style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                    />
                )}
                {showTitle && (
                    <p
                        className="aura-widget-title truncate flex-1 min-w-0"
                        style={{
                            '--aura-title-color': 'var(--text-secondary)',
                            textAlign: titleAlign as React.CSSProperties['textAlign'],
                            fontSize: headerFs,
                        }}
                    >
                        {config.title}
                    </p>
                )}
            </div>
        ) : null;

    if (!connected) {
        return (
            <div ref={boxRef} className="aura-widget-row flex flex-col h-full">
                {headerEl && <div style={{ marginBottom: 4 * headerScale }}>{headerEl}</div>}
                <div
                    className="flex flex-col items-center justify-center flex-1"
                    style={{ color: 'var(--text-secondary)', gap: 8 * mainScale }}
                >
                    <Zap size={Math.max(16, Math.round(24 * mainScale))} strokeWidth={1.5} />
                    <span style={{ fontSize: 12 * mainScale }}>{t('evcc.noConnection')}</span>
                </div>
            </div>
        );
    }

    const visLps = showLoadpoints
        ? visibleLpIndices.map((i) => ({ lp: loadpoints[i], idx: i })).filter(({ lp }) => !!lp)
        : [];
    const flowLpIndices = showLoadpoints ? visibleLpIndices : [];

    const flowH = (showBattery ? 190 : 160) * flowScale;
    // Layout `bar`: the loadpoints get their own bracket below the bar, cut out of
    // the house like evcc does (evcc's homePower already leaves them out).
    // Loadpoints beyond `loadpointCount` were never pickable in the settings, so
    // they always count; within it the picker's choice still applies.
    const barLps = showLoadpoints
        ? [
              ...visLps,
              ...loadpoints.map((lp, idx) => ({ lp, idx })).filter(({ lp, idx }) => idx >= loadpointCount && !!lp),
          ]
        : [];
    const lpParts: EnergyBarConsumer[] = barLps.map(({ lp, idx }) => ({
        key: `lp${idx}`,
        label: lp.title || lp.vehicleTitle || t('evcc.loadpoint', { n: idx + 1 }),
        icon: lp.featureHeating ? 'heat' : 'car',
        w: Math.max(0, Number(lp.chargePower) || 0),
    }));
    // Grouped like evcc: one bracket for all loadpoints. Its icon follows the ones
    // drawing power (all heating → flame, all vehicles → car, mixed → plug).
    const groupLps = o.barGroupLoadpoints !== false;
    const lpGroup = (): EnergyBarConsumer[] => {
        if (lpParts.length <= 1) return lpParts;
        const active = lpParts.filter((p) => p.w > 10);
        const basis = active.length ? active : lpParts;
        const kinds = new Set(basis.map((p) => p.icon));
        return [
            {
                key: 'lps',
                label: active.length ? active.map((p) => p.label).join(', ') : t('evcc.bar.loadpoints'),
                icon: kinds.size === 1 ? basis[0].icon : 'plug',
                w: lpParts.reduce((n, p) => n + p.w, 0),
            },
        ];
    };
    const meterParts: (EnergyBarConsumer & { inHome: boolean })[] = meterDefs
        .filter((c) => (c.datapoint ?? '').trim())
        .map((c) => {
            const ref = c.datapoint.trim();
            const raw = parsePower(meterStates[ref]?.val);
            const factor = meterFactors[splitDpRef(ref).id] ?? 1;
            return {
                key: `m:${c.id}`,
                label: c.label || ref,
                icon: 'plug' as const,
                customIcon: c.icon,
                w: raw != null ? Math.max(0, raw * factor) : 0,
                inHome: c.inHome !== false,
            };
        });
    const barConsumers: EnergyBarConsumer[] = [
        ...(groupLps ? lpGroup() : lpParts),
        ...meterParts.map(({ inHome: _inHome, ...p }) => p),
    ];
    // The metered devices are part of evcc's homePower: take them out, so the house
    // bracket is what is left. Never below 0 — the meters report at other moments
    // than evcc and may briefly add up to more.
    const meteredInHome = meterParts.reduce((n, p) => n + (p.inHome ? p.w : 0), 0);
    const energyBar = (
        <EnergyBarView
            pv={site.pvPower}
            grid={site.gridPower}
            home={Math.max(0, site.homePower - meteredInHome)}
            battery={site.batteryPower}
            soc={effectiveBattDp || batteryJson ? site.batterySoc : null}
            showBattery={showBattery}
            consumers={barConsumers}
            fmt={fmtKW}
            fmtSoc={socNum}
            scale={flowScale}
        />
    );
    // ── Rail diagram (layout `rail`, custom cell `flow-rail`) ─────────────────
    // Fixed arrangement: PV top, grid right, battery left, loadpoints and the
    // metered consumers below. Loadpoints only with an evcc instance.
    const battSocKnown = !!(effectiveBattDp || batteryJson) && Number.isFinite(site.batterySoc);
    const railNodes: FlowNodeView[] = [
        {
            key: 'pv',
            side: 'top',
            label: t('evcc.solar'),
            icon: 'pv',
            power: Math.max(0, site.pvPower),
            dir: 'in',
            color: '#f59e0b',
            lines: [],
        },
        {
            key: 'grid',
            side: 'right',
            label: t('evcc.gridLabel'),
            icon: 'grid',
            power: Math.abs(site.gridPower),
            dir: site.gridPower > 0 ? 'in' : site.gridPower < 0 ? 'out' : 'none',
            color: site.gridPower < 0 ? '#10b981' : '#ef4444',
            lines: [],
        },
        ...(showBattery
            ? [
                  {
                      key: 'battery',
                      side: 'left' as const,
                      label: t('evcc.bar.battery'),
                      icon: 'battery' as const,
                      power: Math.abs(site.batteryPower),
                      dir:
                          site.batteryPower > 0
                              ? ('in' as const)
                              : site.batteryPower < 0
                                ? ('out' as const)
                                : ('none' as const),
                      color: '#3b82f6',
                      ring: battSocKnown ? site.batterySoc : null,
                      lines: battSocKnown ? [`${socNum(site.batterySoc)} %`] : [],
                  },
              ]
            : []),
        ...(prefix
            ? visLps.map(({ lp, idx }): FlowNodeView => {
                  const socShown = !lp.featureHeating && lp.connected && lp.vehicleSoc > 0;
                  return {
                      key: `lp${idx + 1}`,
                      side: 'bottom',
                      label: lp.title || lp.vehicleTitle || t('evcc.loadpoint', { n: idx + 1 }),
                      icon: lp.featureHeating ? 'heat' : 'car',
                      power: Math.max(0, Number(lp.chargePower) || 0),
                      dir: 'out',
                      color: lp.featureHeating ? '#f97316' : '#6366f1',
                      ring: socShown ? lp.vehicleSoc : null,
                      lines: socShown ? [`${socNum(lp.vehicleSoc)} %`] : [],
                  };
              })
            : []),
        ...meterParts.map(
            (p): FlowNodeView => ({
                key: p.key,
                side: 'bottom',
                label: p.label,
                icon: 'plug',
                customIcon: p.customIcon,
                power: p.w,
                dir: 'out',
                color: '#06b6d4',
                lines: [],
            }),
        ),
    ];
    const railDiagram = (
        <EnergyFlowDiagram
            nodes={railNodes}
            house={{ power: Math.max(0, site.homePower), lines: [] }}
            fmt={fmtKW}
            scale={flowScale}
        />
    );

    const tariffEl =
        site.tariffGrid > 0 ? (
            <div className="text-right shrink-0" style={{ color: 'var(--text-secondary)', fontSize: 10 * tariffScale }}>
                {site.tariffGrid.toFixed(4)} €/kWh
            </div>
        ) : null;

    if (layout === 'custom')
        return (
            <div ref={boxRef} className="w-full h-full">
                <CustomGridView
                    config={config}
                    value={fmtKW(site.pvPower)}
                    // The pieces of the fixed layouts, scaled like there (#768).
                    extraComponents={{
                        header: headerEl ? <div className="w-full min-w-0">{headerEl}</div> : null,
                        'flow-row': (
                            <div className="w-full">
                                <EnergyFlowRow site={site} showBattery={showBattery} scale={flowScale} />
                            </div>
                        ),
                        'flow-diagram': (
                            <div className="w-full shrink-0" style={{ height: flowH }}>
                                <EnergyFlowSVG
                                    site={site}
                                    loadpoints={loadpoints}
                                    showBattery={showBattery}
                                    visibleLpIndices={flowLpIndices}
                                />
                            </div>
                        ),
                        'flow-rail': <div className="w-full shrink-0">{railDiagram}</div>,
                        'energy-bar': <div className="w-full">{energyBar}</div>,
                        'compact-row': (
                            <div className="w-full">
                                <CompactRow site={site} showBattery={showBattery} scale={mainScale} />
                            </div>
                        ),
                        'battery-view': (
                            <div className="w-full h-full">
                                <BatteryView site={site} scale={mainScale} />
                            </div>
                        ),
                        'production-view': (
                            <div className="w-full h-full">
                                <ProductionView site={site} scale={mainScale} />
                            </div>
                        ),
                        'consumption-view': (
                            <div className="w-full h-full">
                                <ConsumptionView site={site} scale={mainScale} />
                            </div>
                        ),
                        loadpoints:
                            visLps.length > 0 ? (
                                <div className="w-full flex flex-col" style={{ gap: 8 * lpScale }}>
                                    {visLps.map(({ lp, idx }) => (
                                        <LoadpointCard
                                            key={idx}
                                            lp={lp}
                                            idx={idx}
                                            prefix={prefix}
                                            compact={false}
                                            scale={lpScale}
                                        />
                                    ))}
                                </div>
                            ) : null,
                        'loadpoints-compact':
                            visLps.length > 0 ? (
                                <div className="w-full flex flex-col" style={{ gap: 6 * mainScale }}>
                                    {visLps.map(({ lp, idx }) => (
                                        <LoadpointCard
                                            key={idx}
                                            lp={lp}
                                            idx={idx}
                                            prefix={prefix}
                                            compact
                                            scale={lpScale}
                                        />
                                    ))}
                                </div>
                            ) : null,
                        tariff: tariffEl ? <div className="w-full">{tariffEl}</div> : null,
                    }}
                    extraFields={{
                        pvPower: fmtKW(site.pvPower),
                        gridPower: fmtKW(Math.abs(site.gridPower)),
                        homePower: fmtKW(site.homePower),
                        batterySoc: fmtSoc(site.batterySoc),
                        batteryPower: fmtKW(Math.abs(site.batteryPower)),
                        gridImport: site.gridPower > 10 ? 'Ja' : 'Nein',
                        gridExport: site.gridPower < -10 ? 'Ja' : 'Nein',
                    }}
                />
            </div>
        );

    if (layout === 'bar')
        return (
            <div
                ref={boxRef}
                className="aura-widget-row flex flex-col h-full justify-center"
                style={{ gap: 4 * headerScale }}
            >
                {headerEl}
                {energyBar}
            </div>
        );

    if (layout === 'battery')
        return (
            <div ref={boxRef} className="aura-widget-row flex flex-col h-full">
                {headerEl && <div style={{ marginBottom: 4 * headerScale }}>{headerEl}</div>}
                <div className="flex-1 min-h-0">
                    <BatteryView site={site} scale={mainScale} />
                </div>
            </div>
        );

    if (layout === 'production')
        return (
            <div ref={boxRef} className="aura-widget-row flex flex-col h-full">
                {headerEl && <div style={{ marginBottom: 4 * headerScale }}>{headerEl}</div>}
                <div className="flex-1 min-h-0">
                    <ProductionView site={site} scale={mainScale} />
                </div>
            </div>
        );

    if (layout === 'consumption')
        return (
            <div ref={boxRef} className="aura-widget-row flex flex-col h-full">
                {headerEl && <div style={{ marginBottom: 4 * headerScale }}>{headerEl}</div>}
                <div className="flex-1 min-h-0">
                    <ConsumptionView site={site} scale={mainScale} />
                </div>
            </div>
        );

    if (layout === 'loadpoints') {
        return (
            <div
                ref={boxRef}
                className="aura-widget-row aura-scroll flex flex-col h-full overflow-auto"
                style={{ gap: 8 * lpScale }}
            >
                {headerEl}
                {visLps.map(({ lp, idx }) => (
                    <LoadpointCard key={idx} lp={lp} idx={idx} prefix={prefix} compact={false} scale={lpScale} />
                ))}
            </div>
        );
    }

    if (layout === 'compact') {
        return (
            <div
                ref={boxRef}
                className="aura-widget-row flex flex-col h-full justify-center px-1"
                style={{ gap: 6 * mainScale }}
            >
                {headerEl}
                <CompactRow site={site} showBattery={showBattery} scale={mainScale} />
                {visLps.map(({ lp, idx }) => (
                    <LoadpointCard key={idx} lp={lp} idx={idx} prefix={prefix} compact scale={lpScale} />
                ))}
            </div>
        );
    }

    if (layout === 'rail') {
        return (
            <div
                ref={boxRef}
                className="aura-widget-row aura-scroll flex flex-col h-full overflow-auto"
                style={{ gap: 8 * lpScale }}
            >
                {headerEl}
                <div className="shrink-0">{railDiagram}</div>
                {prefix &&
                    o.railLoadpointCards !== false &&
                    visLps.map(({ lp, idx }) => (
                        <LoadpointCard key={idx} lp={lp} idx={idx} prefix={prefix} compact={false} scale={lpScale} />
                    ))}
            </div>
        );
    }

    if (layout === 'flow') {
        return (
            <div
                ref={boxRef}
                className="aura-widget-row aura-scroll flex flex-col h-full overflow-auto"
                style={{ gap: 8 * lpScale }}
            >
                {headerEl}
                <div className="shrink-0" style={{ height: flowH }}>
                    <EnergyFlowSVG
                        site={site}
                        loadpoints={loadpoints}
                        showBattery={showBattery}
                        visibleLpIndices={flowLpIndices}
                    />
                </div>
                {visLps.map(({ lp, idx }) => (
                    <LoadpointCard key={idx} lp={lp} idx={idx} prefix={prefix} compact={false} scale={lpScale} />
                ))}
            </div>
        );
    }

    // ── Layout: default / card ────────────────────────────────────────────────
    return (
        <div
            ref={boxRef}
            className="aura-widget-row aura-scroll flex flex-col h-full overflow-auto"
            style={{ gap: 8 * lpScale }}
        >
            {headerEl}
            <div className="shrink-0">
                <EnergyFlowRow site={site} showBattery={showBattery} scale={flowScale} />
            </div>

            {visLps.map(({ lp, idx }) => (
                <LoadpointCard key={idx} lp={lp} idx={idx} prefix={prefix} compact={false} scale={lpScale} />
            ))}

            {tariffEl}
        </div>
    );
}

// ── EvccConfig ────────────────────────────────────────────────────────────────

/**
 * One free datapoint that overrides whatever the data source delivers for that value.
 *
 * Deliberately a module-level component, not one built inside EvccConfig: an inline
 * component gets a fresh identity on every render, so React tears the <input> down
 * and rebuilds it on each keystroke — the field loses focus and only the first
 * character ever arrives.
 */
export function DpField({
    label,
    hint,
    optionKey,
    placeholder,
    value,
    onChange,
    className,
    style,
    presetFilter,
}: {
    label: string;
    hint?: string;
    optionKey: string;
    /** Preset filter for the picker, switchable off there (see DatapointPicker). */
    presetFilter?: { label: string; test: (dp: DatapointEntry) => boolean };
    placeholder: string;
    value: string;
    onChange: (v: string | undefined) => void;
    className: string;
    style: React.CSSProperties;
}) {
    const t = useT();
    const [picking, setPicking] = useState(false);
    return (
        <div>
            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                {label} {hint && <span style={{ opacity: 0.6 }}>{hint}</span>}
            </label>
            <div className="flex gap-1">
                <input
                    type="text"
                    value={value}
                    onChange={(e) => onChange(e.target.value || undefined)}
                    placeholder={placeholder}
                    className={`aura-evcc-dp-${optionKey} ${className} font-mono flex-1 min-w-0`}
                    style={style}
                />
                <button
                    type="button"
                    onClick={() => setPicking(true)}
                    className={`aura-evcc-pick-${optionKey} px-2 rounded-lg hover:opacity-80 shrink-0`}
                    style={{ ...style, color: 'var(--text-secondary)' }}
                    title={t('evcc.pickDp')}
                >
                    <Database size={13} />
                </button>
            </div>
            {picking && (
                <DatapointPicker
                    currentValue={value}
                    presetFilter={presetFilter}
                    onSelect={(id) => {
                        onChange(id || undefined);
                        setPicking(false);
                    }}
                    onClose={() => setPicking(false)}
                />
            )}
        </div>
    );
}

function newConsumerId(): string {
    return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** At most this many current values are read for the import list. */
const IMPORT_VALUE_READS = 400;

type ImportRow = PowerMeter & { w: number | null };

/**
 * Picks consumers from the power meters ioBroker already has (role value.power*
 * or unit W/kW), largest current draw first — the washing machine that is running
 * right now is the one you recognise.
 */
function BarConsumerImport({
    exclude,
    onImport,
    onClose,
    inputCls,
    inputSty,
}: {
    exclude: string[];
    onImport: (meters: PowerMeter[]) => void;
    onClose: () => void;
    inputCls: string;
    inputSty: React.CSSProperties;
}) {
    const t = useT();
    const [rows, setRows] = useState<ImportRow[] | null>(null);
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [filter, setFilter] = useState('');
    const excludeKey = exclude.join('\u0000');

    useEffect(() => {
        let cancelled = false;
        const range = async (type: 'state' | 'channel' | 'device' | 'enum') => {
            const [plain, alias] = await Promise.all([
                getObjectViewDirect(type, '', KEY_END),
                type === 'enum'
                    ? Promise.resolve({ rows: [] })
                    : getObjectViewDirect(type, 'alias.', `alias.${KEY_END}`),
            ]);
            const seen = new Set<string>();
            const out: MeterObject[] = [];
            for (const row of [...(plain.rows ?? []), ...(alias.rows ?? [])]) {
                const v = row.value as MeterObject | undefined;
                if (!v?._id || seen.has(v._id)) continue;
                seen.add(v._id);
                out.push({ ...v, type: v.type ?? type });
            }
            return out;
        };
        void (async () => {
            try {
                const [states, channels, devices, enums] = await Promise.all([
                    range('state'),
                    range('channel'),
                    range('device'),
                    range('enum'),
                ]);
                const meters = findPowerMeters(
                    [...devices, ...channels, ...states],
                    enums,
                    new Set(excludeKey ? excludeKey.split('\u0000') : []),
                );
                const values = await Promise.all(
                    meters.map((m, i) =>
                        i < IMPORT_VALUE_READS
                            ? getStateDirect(m.id).then(
                                  (s) => {
                                      const raw = parsePower(s?.val);
                                      return raw != null ? raw * powerUnitFactor(m.unit) : null;
                                  },
                                  () => null,
                              )
                            : Promise.resolve(null),
                    ),
                );
                if (cancelled) return;
                setRows(
                    meters
                        .map((m, i) => ({ ...m, w: values[i] }))
                        .sort((a, b) => (b.w ?? -1) - (a.w ?? -1) || a.name.localeCompare(b.name)),
                );
            } catch {
                if (!cancelled) setRows([]);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [excludeKey]);

    const q = filter.trim().toLowerCase();
    const shown = (rows ?? []).filter((r) => !q || `${r.name} ${r.room ?? ''} ${r.id}`.toLowerCase().includes(q));
    const toggle = (id: string) =>
        setPicked((p) => {
            const next = new Set(p);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    return (
        <ConfigModal
            title={t('evcc.bar.importTitle')}
            maxWidth={560}
            maxHeight={720}
            padded
            storageKey="aura-evcc-consumer-import"
            onClose={onClose}
        >
            <div className="aura-evcc-import flex flex-col gap-2 h-full min-h-0">
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('evcc.bar.importHint')}
                </p>
                <input
                    type="text"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder={t('evcc.bar.importFilter')}
                    className={`aura-evcc-import-filter ${inputCls}`}
                    style={inputSty}
                />
                <div className="flex-1 min-h-0 overflow-y-auto space-y-1" style={{ maxHeight: 460 }}>
                    {rows === null && (
                        <p className="text-xs py-4 text-center" style={{ color: 'var(--text-secondary)' }}>
                            {t('evcc.bar.importSearching')}
                        </p>
                    )}
                    {rows !== null && shown.length === 0 && (
                        <p className="text-xs py-4 text-center" style={{ color: 'var(--text-secondary)' }}>
                            {t('evcc.bar.importNone')}
                        </p>
                    )}
                    {shown.map((r) => {
                        const Icon = getWidgetIcon(r.icon, Plug);
                        const on = picked.has(r.id);
                        return (
                            <label
                                key={r.id}
                                className="aura-evcc-import-row flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer"
                                style={{
                                    background: on ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : undefined,
                                    border: `1px solid ${on ? 'color-mix(in srgb, var(--accent) 40%, transparent)' : 'var(--app-border)'}`,
                                }}
                                data-id={r.id}
                            >
                                <input type="checkbox" checked={on} onChange={() => toggle(r.id)} />
                                <Icon size={15} style={{ flexShrink: 0, color: 'var(--text-secondary)' }} />
                                <span className="flex-1 min-w-0">
                                    <span className="block text-xs truncate" style={{ color: 'var(--text-primary)' }}>
                                        {r.name}
                                        {r.room && <span style={{ color: 'var(--text-secondary)' }}> · {r.room}</span>}
                                    </span>
                                    <span
                                        className="block text-[10px] font-mono truncate"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {r.id}
                                    </span>
                                </span>
                                <span
                                    className="text-xs tabular-nums shrink-0"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {r.w != null ? formatPower(r.w, 'auto') : '–'}
                                </span>
                            </label>
                        );
                    })}
                </div>
                <button
                    type="button"
                    disabled={picked.size === 0}
                    onClick={() => onImport((rows ?? []).filter((r) => picked.has(r.id)))}
                    className="aura-evcc-import-apply w-full text-xs py-2 rounded-lg hover:opacity-90 disabled:opacity-40"
                    style={{ background: 'var(--accent)', color: '#fff' }}
                >
                    {t('evcc.bar.importApply', { n: String(picked.size) })}
                </button>
            </div>
        </ConfigModal>
    );
}

/** Popup list of the energy bar's metered consumers: name, power datapoint, icon. */
function BarConsumersEditor({
    value,
    onChange,
    siteDatapoints,
    layout,
    inputCls,
    inputSty,
}: {
    value: EvccBarConsumer[];
    onChange: (v: EvccBarConsumer[]) => void;
    /** Current layout: inHome is read by the bar only, so it is greyed out in the rail diagram. */
    layout: string;
    /** The site's own datapoints (PV, house, grid, battery): never offered for import. */
    siteDatapoints: string[];
    inputCls: string;
    inputSty: React.CSSProperties;
}) {
    const t = useT();
    const [iconFor, setIconFor] = useState<string | null>(null);
    const [importing, setImporting] = useState(false);
    const patch = (id: string, p: Partial<EvccBarConsumer>) =>
        onChange(value.map((c) => (c.id === id ? { ...c, ...p } : c)));
    const editing = value.find((c) => c.id === iconFor);
    return (
        <div className="aura-evcc-consumers space-y-3">
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {t('evcc.bar.consumersHint')}
            </p>
            {value.length === 0 && (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('evcc.bar.consumersEmpty')}
                </p>
            )}
            {value.map((c) => {
                const Icon = getWidgetIcon(c.icon, Plug);
                const inHome = c.inHome !== false;
                return (
                    <div
                        key={c.id}
                        className="aura-evcc-consumer space-y-2 rounded-lg p-2"
                        style={{ border: '1px solid var(--app-border)' }}
                    >
                        <div className="flex gap-1 items-center">
                            <button
                                type="button"
                                onClick={() => setIconFor(c.id)}
                                className="aura-evcc-consumer-icon w-8 h-8 rounded-lg flex items-center justify-center shrink-0 hover:opacity-80"
                                style={inputSty}
                                title="Icon"
                            >
                                <Icon size={15} />
                            </button>
                            <input
                                type="text"
                                value={c.label}
                                onChange={(e) => patch(c.id, { label: e.target.value })}
                                placeholder={t('evcc.bar.consumerName')}
                                className={`aura-evcc-consumer-name ${inputCls} flex-1 min-w-0`}
                                style={inputSty}
                            />
                            <button
                                type="button"
                                onClick={() => onChange(value.filter((x) => x.id !== c.id))}
                                className="aura-evcc-consumer-remove w-8 h-8 rounded-lg flex items-center justify-center shrink-0 hover:opacity-80"
                                style={{ ...inputSty, color: 'var(--text-secondary)' }}
                                title={t('evcc.bar.consumerRemove')}
                            >
                                <Trash2 size={14} />
                            </button>
                        </div>
                        <DpField
                            label={t('evcc.bar.consumerDp')}
                            hint={t('evcc.unitWatt')}
                            optionKey="consumer"
                            placeholder={t('cfg.cellEditor.eg', { example: 'shelly.0.plug.power' })}
                            value={c.datapoint}
                            onChange={(v) => patch(c.id, { datapoint: v ?? '' })}
                            className={inputCls}
                            style={inputSty}
                        />
                        <Unavailable reason={layout === 'rail' ? t('evcc.bar.onlyBar') : null}>
                            <label
                                className="flex items-center gap-2 text-[11px] cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                <input
                                    type="checkbox"
                                    className="aura-evcc-consumer-inhome"
                                    checked={inHome}
                                    onChange={(e) => patch(c.id, { inHome: e.target.checked ? undefined : false })}
                                />
                                {t('evcc.bar.consumerInHome')}
                            </label>
                        </Unavailable>
                    </div>
                );
            })}
            <button
                type="button"
                onClick={() => onChange([...value, { id: newConsumerId(), label: '', datapoint: '' }])}
                className="aura-evcc-consumer-add w-full flex items-center justify-center gap-1 text-xs py-2 rounded-lg hover:opacity-80"
                style={{ ...inputSty, color: 'var(--accent)' }}
            >
                <Plus size={13} /> {t('evcc.bar.consumerAdd')}
            </button>
            <button
                type="button"
                onClick={() => setImporting(true)}
                className="aura-evcc-consumer-import w-full flex items-center justify-center gap-1 text-xs py-2 rounded-lg hover:opacity-80"
                style={{ ...inputSty, color: 'var(--accent)' }}
            >
                <Database size={13} /> {t('evcc.bar.import')}
            </button>
            {importing && (
                <BarConsumerImport
                    exclude={[...siteDatapoints, ...value.map((c) => splitDpRef(c.datapoint).id)].filter(Boolean)}
                    onImport={(meters) => {
                        onChange([
                            ...value,
                            ...meters.map((m) => ({
                                id: newConsumerId(),
                                label: m.name,
                                datapoint: m.id,
                                icon: m.icon,
                            })),
                        ]);
                        setImporting(false);
                    }}
                    onClose={() => setImporting(false)}
                    inputCls={inputCls}
                    inputSty={inputSty}
                />
            )}
            {editing && (
                <IconPickerModal
                    current={editing.icon ?? ''}
                    onSelect={(n) => {
                        patch(editing.id, { icon: n || undefined });
                        setIconFor(null);
                    }}
                    onClose={() => setIconFor(null)}
                />
            )}
        </div>
    );
}

/**
 * The five datapoints for `instance`, as option values. evcc by its known paths,
 * everything else — and whatever evcc left open — by scoring what it publishes.
 */
export async function findDatapoints(instance: string): Promise<Partial<Record<EnergySlot, string>>> {
    const all = await readInstanceObjects(instance);
    const evcc = isEvccInstance(instance);
    const out: Partial<Record<EnergySlot, string>> = evcc
        ? mapEvccDatapoints(
              instance,
              all.map((c) => c.id),
          )
        : {};
    // A JSON battery object already carries the power — see mapEvccDatapoints.
    const powerInSoc = evcc && !!out.batterySoc && /\.status\.battery$/i.test(out.batterySoc);
    const used = new Set(Object.values(out));
    const numeric = all.filter((c) => (c.type === undefined || c.type === 'number') && !used.has(c.id));
    const scored = mapEnergyDatapoints(numeric);
    for (const slot of ENERGY_SLOTS) {
        if (out[slot] || (slot === 'batteryPower' && powerInSoc)) continue;
        const id = scored[slot]?.id;
        if (id && !used.has(id)) {
            out[slot] = id;
            used.add(id);
        }
    }
    return out;
}

export function EvccConfig({
    config,
    onConfigChange,
}: {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}) {
    const t = useT();
    const o = config.options ?? {};
    const set = (patch: Record<string, unknown>) => onConfigChange({ ...config, options: { ...o, ...patch } });

    // Empty is a legitimate state here: the field is being retyped. `??` (not `||`)
    // so a cleared field stays cleared while the user types the new prefix.
    const prefix = (o.evccPrefix as string) ?? 'evcc.0';
    const instances = useEnergyInstances();
    // Which entry of the source dropdown is current. An evcc prefix wins; failing
    // that the instance we auto-mapped from; failing that, hand-picked datapoints.
    const sourceAdapter = (o.sourceAdapter as string) ?? '';
    const selectedSource = prefix || sourceAdapter || MANUAL_SOURCE;
    const onKnownInstance = !!instances?.some((i) => i.instance === selectedSource);
    const [scanning, setScanning] = useState(false);
    // An empty prefix means both "manual" and "about to type a prefix by hand", so
    // the dropdown choice cannot be derived from the options alone.
    const [typingPrefix, setTypingPrefix] = useState(false);
    const [scanReport, setScanReport] = useState<{
        instance: string;
        found: EnergySlot[];
        missing: EnergySlot[];
    } | null>(null);

    /**
     * Point the widget at `instance`: for evcc that is just the prefix, for anything
     * else we read what the instance publishes and fill the five datapoint fields
     * with the best match. The result is a suggestion sitting in visible fields —
     * the user sees exactly what was picked and can correct any of it.
     */
    const pickSource = async (value: string) => {
        setScanReport(null);
        setTypingPrefix(value === CUSTOM_PREFIX);
        if (value === MANUAL_SOURCE || value === CUSTOM_PREFIX) {
            set({ evccPrefix: '', sourceAdapter: undefined });
            return;
        }
        setScanning(true);
        try {
            const found = await findDatapoints(value);
            const patch: Record<string, unknown> = isEvccInstance(value)
                ? { evccPrefix: value, sourceAdapter: undefined }
                : { evccPrefix: '', sourceAdapter: value };
            for (const slot of ENERGY_SLOTS) patch[SLOT_OPTION[slot]] = found[slot];
            set(patch);
            setScanReport({
                instance: value,
                found: ENERGY_SLOTS.filter((slot) => found[slot]),
                missing: ENERGY_SLOTS.filter((slot) => !found[slot]),
            });
        } finally {
            setScanning(false);
        }
    };

    // A widget created with the evcc default (or saved before the fields were
    // filled in) shows five empty fields although evcc knows every one of them.
    // Fill them once when the panel opens — only when all are empty, so nothing
    // the user typed is touched.
    const slotsEmpty = ENERGY_SLOTS.every((slot) => !o[SLOT_OPTION[slot]]);
    const autoFillFor = isEvccInstance(prefix) && onKnownInstance && slotsEmpty ? prefix : '';
    useEffect(() => {
        if (!autoFillFor) return;
        void pickSource(autoFillFor);
        // pickSource is recreated every render; the instance is what matters.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [autoFillFor]);
    const lpCount = (o.loadpointCount as number) ?? 1;
    const showBattery = (o.showBattery as boolean) ?? true;
    const visibleLps = (o.visibleLoadpoints as number[]) ?? [];
    const groupLps = o.barGroupLoadpoints !== false;
    const barConsumers = (o.barConsumers as EvccBarConsumer[] | undefined) ?? [];
    const [consumersOpen, setConsumersOpen] = useState(false);
    const layoutName = config.layout ?? 'default';
    const consumerLayout = layoutName === 'bar' || layoutName === 'rail' || layoutName === 'custom';
    const lpCards = o.railLoadpointCards !== false;

    const powerUnit = normalizePowerUnit(o.powerUnit);
    const socDecimals = normalizeSocDecimals(o.socDecimals);
    const autoScale = o.autoScale !== false;
    const sizeScale = (o.sizeScale as number) ?? 1;
    const headerScale = (o.headerScale as number) ?? 1;
    const flowScale = (o.flowScale as number) ?? 1;
    const loadpointScale = (o.loadpointScale as number) ?? 1;
    const mainScale = (o.mainScale as number) ?? 1;
    const tariffScale = (o.tariffScale as number) ?? 1;

    const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
    const inputSty: React.CSSProperties = {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
    };

    const toggleLp = (idx: number) => {
        const all = Array.from({ length: lpCount }, (_, i) => i);
        const current = visibleLps.length > 0 ? visibleLps : all;
        const next = current.includes(idx) ? current.filter((i) => i !== idx) : [...current, idx].sort();
        set({ visibleLoadpoints: next.length === lpCount ? [] : next });
    };

    const all = Array.from({ length: lpCount }, (_, i) => i);
    const effectiveVisible = visibleLps.length > 0 ? visibleLps : all;

    const ScaleSlider = ({ label, k, val }: { label: string; k: string; val: number }) => (
        <div>
            <label
                className="text-[11px] mb-1 flex items-center justify-between"
                style={{ color: 'var(--text-secondary)' }}
            >
                <span>{label}</span>
                <span style={{ color: 'var(--text-primary)' }}>{val.toFixed(2)}×</span>
            </label>
            <input
                type="range"
                min={0.5}
                max={2.5}
                step={0.05}
                value={val}
                onChange={(e) => set({ [k]: Number(e.target.value) })}
                className="w-full"
            />
        </div>
    );

    // Sichtbare Felder: the loadpoint picker sits under its switch (more than one loadpoint only).
    const visibleFields: VisibleField[] = [
        { key: 'showBattery', label: t('evcc.showBattery') },
        {
            key: 'showLoadpoints',
            label: t('evcc.showLoadpoints'),
            children:
                lpCount > 1 ? (
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('evcc.loadpointsShown')}
                        </label>
                        <div className="flex flex-wrap gap-1">
                            {all.map((idx) => {
                                const active = effectiveVisible.includes(idx);
                                return (
                                    <button
                                        key={idx}
                                        onClick={() => toggleLp(idx)}
                                        className="text-xs px-2 py-1 rounded-lg transition-all"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        LP {idx + 1}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ) : undefined,
        },
    ];

    return (
        <>
            <VisibleFieldsSection fields={visibleFields} values={o} onChange={set} />
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                <SubGroup title={t('evcc.sourceSection')}>
                    <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('evcc.sourceLabel')}
                    </label>
                    {instances !== null && (
                        <select
                            value={
                                onKnownInstance
                                    ? selectedSource
                                    : prefix || typingPrefix
                                      ? CUSTOM_PREFIX
                                      : MANUAL_SOURCE
                            }
                            onChange={(e) => void pickSource(e.target.value)}
                            className={`aura-evcc-instance ${inputCls} mb-1`}
                            style={inputSty}
                        >
                            {instances.map((inst) => (
                                <option key={inst.instance} value={inst.instance}>
                                    {instanceLabel(inst.instance)}
                                    {inst.enabled ? '' : ` ${t('evcc.instanceDisabled')}`}
                                </option>
                            ))}
                            {/* An evcc instance that was renamed, or one on another host. */}
                            <option value={CUSTOM_PREFIX}>{t('evcc.instanceCustom')}</option>
                            <option value={MANUAL_SOURCE}>{t('evcc.sourceManual')}</option>
                        </select>
                    )}
                    {/* The prefix field appears only for the evcc-by-hand case; picking
                    datapoints yourself is the "manual" entry, which needs no prefix. */}
                    {(instances === null || (!onKnownInstance && (prefix !== '' || typingPrefix))) && (
                        <input
                            type="text"
                            value={prefix}
                            // No `|| 'evcc.0'` here — that snapped the field back the moment
                            // it was cleared, and the next keystrokes landed BEHIND the old
                            // value ("evcc.0fronius.0"). The fallback belongs where the value
                            // is read, not where it is typed.
                            //
                            // `setTypingPrefix` keeps the field on screen: an empty prefix
                            // otherwise reads as "manual", and the field would unmount from
                            // under the cursor at the moment it was cleared.
                            onChange={(e) => {
                                setTypingPrefix(true);
                                set({ evccPrefix: e.target.value });
                            }}
                            placeholder="evcc.0"
                            className={`aura-evcc-prefix ${inputCls} font-mono`}
                            style={inputSty}
                        />
                    )}
                    {instances !== null && instances.length === 0 && (
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                            {t('evcc.sourceNone')}
                        </p>
                    )}
                    {scanning && (
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                            {t('evcc.scanning')}
                        </p>
                    )}
                    {scanReport && !scanning && (
                        <p
                            className="aura-evcc-scan-report text-[10px] mt-1"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            {t('evcc.scanFound', {
                                n: String(scanReport.found.length),
                                total: String(ENERGY_SLOTS.length),
                            })}
                            {scanReport.missing.length > 0 &&
                                ` ${t('evcc.scanMissing', {
                                    slots: scanReport.missing.map((slot) => t(`evcc.slot.${slot}` as never)).join(', '),
                                })}`}
                        </p>
                    )}
                    {(sourceAdapter || (onKnownInstance && isEvccInstance(prefix))) && !scanning && (
                        <button
                            onClick={() => void pickSource(sourceAdapter || prefix)}
                            className="aura-evcc-rescan w-full text-[11px] px-2.5 py-1.5 mt-1 rounded-lg transition-colors hover:opacity-80 text-left"
                            style={{
                                background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                                color: 'var(--accent)',
                                border: '1px solid color-mix(in srgb, var(--accent) 27%, transparent)',
                            }}
                        >
                            ✨ {t('evcc.scanAgain')}
                        </button>
                    )}
                </SubGroup>
                <SubGroup title={t('evcc.dpSection')}>
                    {/* ── Free datapoints ──────────────────────────────────────────────
                Every value the flow diagram draws can come from a datapoint of the
                user's choosing instead of the instance above. Filled in completely,
                the widget runs without evcc — that is what makes it a PV widget
                rather than an evcc widget (#629). */}
                    <p className="text-[10px] mb-2" style={{ color: 'var(--text-secondary)' }}>
                        {t('evcc.dpSectionHint')}
                    </p>
                    <div className="space-y-2">
                        <DpField
                            label={t('evcc.pvPowerDp')}
                            hint={t('evcc.unitWatt')}
                            optionKey="pvPowerDatapoint"
                            placeholder={t('cfg.cellEditor.eg', { example: 'sma.0.pv.power' })}
                            value={(o.pvPowerDatapoint as string) ?? ''}
                            onChange={(v) => set({ pvPowerDatapoint: v })}
                            className={inputCls}
                            style={inputSty}
                        />
                        <DpField
                            label={t('evcc.homePowerDp')}
                            hint={t('evcc.homePowerDpHint')}
                            optionKey="homePowerDatapoint"
                            placeholder={t('cfg.cellEditor.eg', { example: 'shelly.0.em.power' })}
                            value={(o.homePowerDatapoint as string) ?? ''}
                            onChange={(v) => set({ homePowerDatapoint: v })}
                            className={inputCls}
                            style={inputSty}
                        />
                        <DpField
                            label={t('evcc.gridPowerDp')}
                            hint={t('evcc.gridPowerDpHint')}
                            optionKey="gridPowerDatapoint"
                            placeholder={t('cfg.cellEditor.eg', { example: 'sma.0.grid.power' })}
                            value={(o.gridPowerDatapoint as string) ?? ''}
                            onChange={(v) => set({ gridPowerDatapoint: v })}
                            className={inputCls}
                            style={inputSty}
                        />
                        {showBattery && (
                            <>
                                <DpField
                                    label={t('evcc.batterySocDp')}
                                    hint={t('evcc.batterySocDpHint')}
                                    optionKey="batterySocDatapoint"
                                    placeholder={t('cfg.cellEditor.eg', { example: 'sma.0.battery.soc' })}
                                    value={(o.batterySocDatapoint as string) ?? ''}
                                    onChange={(v) => set({ batterySocDatapoint: v })}
                                    className={inputCls}
                                    style={inputSty}
                                />
                                <DpField
                                    label={t('evcc.batteryPowerDp')}
                                    hint={t('evcc.batteryPowerDpHint')}
                                    optionKey="batteryPowerDatapoint"
                                    placeholder={t('cfg.cellEditor.eg', { example: 'sma.0.battery.power' })}
                                    value={(o.batteryPowerDatapoint as string) ?? ''}
                                    onChange={(v) => set({ batteryPowerDatapoint: v })}
                                    className={inputCls}
                                    style={inputSty}
                                />
                                {!!o.batteryPowerDatapoint && (
                                    <div className="flex items-center justify-between gap-2">
                                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                            {t('evcc.batteryPowerInvert')}{' '}
                                            <span style={{ opacity: 0.6 }}>{t('evcc.batteryPowerInvertHint')}</span>
                                        </label>
                                        <button
                                            onClick={() => set({ batteryPowerInvert: !o.batteryPowerInvert })}
                                            className="aura-evcc-battery-invert relative w-9 h-5 rounded-full transition-colors shrink-0"
                                            style={{
                                                background: o.batteryPowerInvert
                                                    ? 'var(--accent)'
                                                    : 'var(--app-border)',
                                            }}
                                        >
                                            <span
                                                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                                style={{ left: o.batteryPowerInvert ? '18px' : '2px' }}
                                            />
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </SubGroup>
                <SubGroup title={t('evcc.loadpointSection')}>
                    {/* Loadpoints are the one part that is genuinely evcc-only: they are read
                from `<prefix>.loadpoint.N.status.*` and written back to `control.*`,
                paths no other adapter has. The heading says so. */}
                    <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('evcc.loadpointsTotal')}
                    </label>
                    <div className="flex gap-1">
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                            <button
                                key={n}
                                onClick={() => set({ loadpointCount: n, visibleLoadpoints: [] })}
                                className="flex-1 text-xs py-1.5 rounded-lg transition-all"
                                style={{
                                    background: lpCount === n ? 'var(--accent)' : 'var(--app-bg)',
                                    color: lpCount === n ? '#fff' : 'var(--text-secondary)',
                                    border: `1px solid ${lpCount === n ? 'var(--accent)' : 'var(--app-border)'}`,
                                }}
                            >
                                {n}
                            </button>
                        ))}
                    </div>
                    <Unavailable reason={layoutName === 'rail' ? null : t('evcc.rail.onlyRail')} className="mt-2">
                        <div className="flex items-center justify-between gap-2 mt-2">
                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('evcc.rail.loadpointCards')}
                            </label>
                            <button
                                onClick={() => set({ railLoadpointCards: lpCards ? false : undefined })}
                                className="aura-evcc-rail-lp-cards relative w-9 h-5 rounded-full transition-colors shrink-0"
                                style={{ background: lpCards ? 'var(--accent)' : 'var(--app-border)' }}
                            >
                                <span
                                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                    style={{ left: lpCards ? '18px' : '2px' }}
                                />
                            </button>
                        </div>
                    </Unavailable>
                </SubGroup>
                <SubGroup title={t('evcc.bar.consumers')}>
                    <Unavailable reason={consumerLayout ? null : t('evcc.bar.onlyBarRail')} className="space-y-2">
                        <button
                            type="button"
                            onClick={() => setConsumersOpen(true)}
                            className="aura-evcc-consumers-open w-full text-xs px-2.5 py-2 rounded-lg hover:opacity-80 text-left"
                            style={inputSty}
                        >
                            {t('evcc.bar.consumersEdit', { n: String(barConsumers.length) })}
                        </button>
                    </Unavailable>
                    {consumersOpen && (
                        <ConfigModal
                            title={t('evcc.bar.consumers')}
                            maxWidth={480}
                            maxHeight={640}
                            padded
                            storageKey="aura-evcc-consumers-modal"
                            onClose={() => setConsumersOpen(false)}
                        >
                            <BarConsumersEditor
                                value={barConsumers}
                                onChange={(v) => set({ barConsumers: v.length ? v : undefined })}
                                siteDatapoints={[
                                    o.pvPowerDatapoint,
                                    o.homePowerDatapoint,
                                    o.gridPowerDatapoint,
                                    o.batterySocDatapoint,
                                    o.batteryPowerDatapoint,
                                ]
                                    .filter((x): x is string => typeof x === 'string' && !!x)
                                    .map((x) => splitDpRef(x).id)}
                                layout={layoutName}
                                inputCls={inputCls}
                                inputSty={inputSty}
                            />
                        </ConfigModal>
                    )}
                </SubGroup>
                <SubGroup title={t('evcc.bar.section')}>
                    <Unavailable reason={layoutName === 'bar' ? null : t('evcc.bar.onlyBar')} className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('evcc.bar.groupLoadpoints')}{' '}
                                <span style={{ opacity: 0.6 }}>{t('evcc.bar.groupLoadpointsHint')}</span>
                            </label>
                            <button
                                onClick={() => set({ barGroupLoadpoints: !groupLps })}
                                className="aura-evcc-group-lps relative w-9 h-5 rounded-full transition-colors shrink-0"
                                style={{ background: groupLps ? 'var(--accent)' : 'var(--app-border)' }}
                            >
                                <span
                                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                    style={{ left: groupLps ? '18px' : '2px' }}
                                />
                            </button>
                        </div>
                    </Unavailable>
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                <>
                    <div className="mb-3">
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('evcc.powerUnit')}
                        </label>
                        <select
                            value={powerUnit}
                            onChange={(e) => set({ powerUnit: e.target.value })}
                            className={`aura-evcc-power-unit ${inputCls}`}
                            style={inputSty}
                        >
                            <option value="kW">kW</option>
                            <option value="W">W</option>
                            <option value="auto">{t('evcc.powerUnitAuto')}</option>
                        </select>
                    </div>

                    <div className="mb-3">
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('evcc.socDecimals')} <span style={{ opacity: 0.6 }}>{t('evcc.socDecimalsHint')}</span>
                        </label>
                        <select
                            value={socDecimals}
                            onChange={(e) => set({ socDecimals: Number(e.target.value) || undefined })}
                            className={`aura-evcc-soc-decimals ${inputCls}`}
                            style={inputSty}
                        >
                            <option value={0}>0</option>
                            <option value={1}>1</option>
                            <option value={2}>2</option>
                        </select>
                    </div>

                    <div className="flex items-center justify-between mb-2">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('evcc.autoScale')} <span style={{ opacity: 0.6 }}>{t('evcc.autoScaleHint')}</span>
                        </label>
                        <button
                            onClick={() => set({ autoScale: !autoScale })}
                            className="relative w-9 h-5 rounded-full transition-colors"
                            style={{ background: autoScale ? 'var(--accent)' : 'var(--app-border)' }}
                        >
                            <span
                                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                style={{ left: autoScale ? '18px' : '2px' }}
                            />
                        </button>
                    </div>

                    <div className="space-y-2">
                        <ScaleSlider label="Global" k="sizeScale" val={sizeScale} />
                        <ScaleSlider label="Header" k="headerScale" val={headerScale} />
                        <ScaleSlider label={t('evcc.scale.flow')} k="flowScale" val={flowScale} />
                        <ScaleSlider label={t('evcc.scale.loadpoints')} k="loadpointScale" val={loadpointScale} />
                        <ScaleSlider label={t('evcc.scale.main')} k="mainScale" val={mainScale} />
                        <ScaleSlider label={t('evcc.scale.tariff')} k="tariffScale" val={tariffScale} />
                    </div>
                </>
            </ConfigSection>
        </>
    );
}
