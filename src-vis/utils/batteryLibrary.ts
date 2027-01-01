/**
 * Battery-type lookup: maps a battery-powered device to its physical battery type
 * (e.g. "CR2032", "2× AA") using a bundled snapshot of the MIT-licensed Home Assistant
 * "Battery Notes" library, plus Aura-owned additions and per-installation overrides.
 *
 * ioBroker has no normalized device registry, so model/manufacturer are read best-effort
 * from adapter-specific `native` fields (zigbee `native.modelId`/`manufacturerName` align
 * best with the library). Manual overrides (global config store) always win over auto.
 *
 * The ~200 KB dataset lives in src-vis/data/batteryLibrary.* and is lazy-imported so it
 * stays out of the main bundle.
 */
import { getObjectViewDirect, getObjectDirect, getStateDirect } from '../hooks/useIoBroker';
import type { ioBrokerObject } from '../types';
import {
    batteryDeviceTest,
    buildBatteryLibIndex,
    applyModelStates,
    buildDeviceModelIndex,
    extractDeviceModel,
    modelStateIds,
    resolveName,
    type BatteryLibIndex,
    type BatteryTypeOverride,
    type BatteryLibEntry,
    type DeviceModel,
} from './batteryLogic';

export * from './batteryLogic';

// ── Library (lazy) ──────────────────────────────────────────────────────────
let libPromise: Promise<BatteryLibIndex> | null = null;
export function loadBatteryLibrary(): Promise<BatteryLibIndex> {
    if (libPromise) return libPromise;
    libPromise = import('../data/batteryLibrary').then((m) =>
        buildBatteryLibIndex(m.default as BatteryLibEntry[], m.SNAPSHOT_DATE, m.SOURCE_VERSION),
    );
    return libPromise;
}

// ── Device model index (lazy, cached) ─────────────────────────────────────────
let deviceIndexCache: Map<string, DeviceModel> | null = null;
let deviceIndexInflight: Promise<Map<string, DeviceModel>> | null = null;

/** One bulk fetch of device + channel objects (with `native`) → id → DeviceModel. */
export function loadDeviceModelIndex(force = false): Promise<Map<string, DeviceModel>> {
    if (deviceIndexCache && !force) return Promise.resolve(deviceIndexCache);
    // Callers arriving while the read runs share it — the Statusübersicht asks from two
    // effects at once, and each read is the whole device + channel list (#882).
    if (!deviceIndexInflight || force) {
        deviceIndexInflight = readDeviceModelIndex().finally(() => {
            deviceIndexInflight = null;
        });
    }
    return deviceIndexInflight;
}

async function readDeviceModelIndex(): Promise<Map<string, DeviceModel>> {
    const [devices, channels] = await Promise.all([getObjectViewDirect('device'), getObjectViewDirect('channel')]);
    const map = buildDeviceModelIndex(devices.rows, channels.rows);
    // Models kept in a state rather than in `native` (X-Sense `type`, #1120).
    const ids = modelStateIds(map);
    if (ids.length > 0) {
        const vals = await Promise.all(ids.map((id) => getStateDirect(id).catch(() => null)));
        applyModelStates(map, Object.fromEntries(ids.map((id, i) => [id, vals[i]?.val])));
    }
    deviceIndexCache = map;
    return map;
}

export function invalidateDeviceModelIndex(): void {
    deviceIndexCache = null;
}

/**
 * Best-effort model lookup by fetching the datapoint's ancestor objects directly.
 * Fallback for devices the bulk index misses (e.g. some HomeMatic IP devices whose
 * model lives in native.TYPE / native.PARENT_TYPE on the device/channel object).
 * Walks channel → device and returns the first object that yields a model.
 */
export async function fetchDeviceModelForDp(
    dpId: string,
): Promise<(Omit<DeviceModel, 'id' | 'kind' | 'name'> & { name?: string }) | null> {
    const parts = dpId.split('.');
    const adapter = parts[0] ?? '';
    let bestName: string | undefined;
    for (let i = parts.length - 1; i >= 3; i--) {
        const id = parts.slice(0, i).join('.');
        const obj = (await getObjectDirect(id).catch(() => null)) as unknown as ioBrokerObject | null;
        if (!obj) continue;
        const nm = resolveName(obj.common?.name, '');
        if (nm && !bestName) bestName = nm; // nearest named ancestor (device/channel)
        const m = extractDeviceModel(obj, adapter);
        if (m.model || m.modelId || m.manufacturer) return { ...m, name: bestName };
    }
    return bestName ? { name: bestName } : null;
}

/** Index + library for the battery gate; undefined when either fails to load (gate as before). */
export function loadBatteryDeviceTest(
    overrides?: Record<string, BatteryTypeOverride>,
): Promise<((deviceId: string) => boolean) | undefined> {
    return Promise.all([loadDeviceModelIndex(), loadBatteryLibrary()])
        .then(([index, lib]) => batteryDeviceTest(index, lib, overrides))
        .catch(() => undefined);
}
