import { getObjectViewDirect } from './useIoBroker';
import type { DetectObject } from '../utils/deviceDetect';

/**
 * Every object the device detection reads: devices, channels, states and enums.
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
