import { getObjectViewDirect } from './useIoBroker';
import { detectDevices, type DetectObject, type DetectedDevice } from '../utils/deviceDetect';

/**
 * Every object the device detection reads: devices, channels, states and enums, plus the
 * adapter instances the dashboard recipes ask for.
 * ioBroker's plain object view leaves out the `alias.*` namespace, so a second range
 * query per type fills it in (as in useDatapointList / useIoBrokerDevices, #524).
 * Loaded when the assistant opens, never at start-up — on a large installation this
 * is the whole object tree.
 */
export async function loadDeviceObjects(): Promise<Record<string, DetectObject>> {
    const types = ['device', 'channel', 'state'] as const;
    const results = await Promise.all([
        ...types.map((t) => getObjectViewDirect(t)),
        ...types.map((t) => getObjectViewDirect(t, 'alias.', 'alias.香')),
        getObjectViewDirect('enum', 'enum.', 'enum.香'),
        // Adapter instances: which adapters run (dashboard recipes: calendar, waste, evcc).
        getObjectViewDirect('instance', 'system.adapter.', 'system.adapter.香'),
    ]);
    const out: Record<string, DetectObject> = {};
    for (const res of results) {
        for (const row of res?.rows ?? []) {
            const obj = row?.value as DetectObject | undefined;
            if (obj && typeof obj._id === 'string') out[obj._id] = obj;
        }
    }
    return out;
}

/** The loaded object tree and the devices detected in it. */
export interface DeviceCatalog {
    objects: Record<string, DetectObject>;
    devices: DetectedDevice[];
    /** Language the names and enum labels were resolved in. */
    lang: string;
    loadedAt: number;
}

export type DeviceCatalogStage = 'objects' | 'detect';

/**
 * Module-level cache, as the datapoint picker keeps its list: on a real installation
 * (56k objects) loading takes ~4 s (24 MB of state objects) and the detection ~2 s.
 * Kept until the user presses "Aktualisieren" in the assistant.
 */
let catalog: DeviceCatalog | null = null;

/** The cached catalog, if one was loaded in this session (re-detected for another language). */
export function cachedDeviceCatalog(lang: string): DeviceCatalog | null {
    if (!catalog) return null;
    if (catalog.lang !== lang) catalog = detect(catalog.objects, lang, catalog.loadedAt);
    return catalog;
}

function detect(objects: Record<string, DetectObject>, lang: string, loadedAt: number): DeviceCatalog {
    return { objects, devices: detectDevices(objects, { lang, includeUnmatched: true }), lang, loadedAt };
}

let inflight: {
    promise: Promise<DeviceCatalog>;
    listeners: Set<(stage: DeviceCatalogStage) => void>;
    stage: DeviceCatalogStage;
} | null = null;

/**
 * Loads the objects and detects the devices; `onStage` names the step for the loading text.
 * A load already running is shared (StrictMode's second mount, a double click on refresh).
 */
export function loadDeviceCatalog(lang: string, onStage?: (stage: DeviceCatalogStage) => void): Promise<DeviceCatalog> {
    if (inflight) {
        if (onStage) {
            inflight.listeners.add(onStage);
            onStage(inflight.stage);
        }
        return inflight.promise;
    }
    const listeners = new Set<(stage: DeviceCatalogStage) => void>(onStage ? [onStage] : []);
    const stage = (s: DeviceCatalogStage) => {
        if (inflight) inflight.stage = s;
        listeners.forEach((l) => l(s));
    };
    const promise = (async () => {
        stage('objects');
        const objects = await loadDeviceObjects();
        stage('detect');
        // Let the "detecting" text paint before the detection blocks the thread for a moment.
        await new Promise((r) => setTimeout(r, 30));
        catalog = detect(objects, lang, Date.now());
        return catalog;
    })().finally(() => {
        inflight = null;
    });
    inflight = { promise, listeners, stage: 'objects' };
    return promise;
}
