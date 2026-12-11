/**
 * "Für alle Geräte dieses Modells merken" (#1098): the device assistant keeps the user's
 * choice — insert mode, which parts are ticked, their order — per adapter and model, in
 * this browser, and offers it again for the next device of the same model.
 *
 * Parts are matched by what they show and their datapoint path below the device
 * (`main|.Ext.temperature100C`), so the choice carries over to another device's serial.
 */
import type { DetectObject } from './deviceDetect';
import type { DeviceInsertMode, WidgetSuggestion } from './deviceWidgetMap';
import { deviceModel } from './deviceProfiles';

const STORAGE_KEY = 'aura-device-model-memory';

export interface ModelMemory {
    mode: DeviceInsertMode;
    /** Signatures of the ticked parts, in their order. */
    on: string[];
    /** Signatures of the parts left out. */
    off: string[];
}

/** `<adapter>|<model>` of a device, or null when its adapter names no model. */
export function modelKey(deviceId: string, objects: Record<string, DetectObject>): string | null {
    const model = deviceModel(objects[deviceId]);
    if (!model) return null;
    return `${deviceId.slice(0, deviceId.indexOf('.'))}|${model}`;
}

/** The model as shown to the user (`shelly1g3`, `HmIP-BSM`). */
export function modelName(key: string): string {
    return key.slice(key.indexOf('|') + 1);
}

/** A part, independent of the device it belongs to. */
export function partSignature(deviceId: string, s: WidgetSuggestion): string {
    const dp = s.datapoint || (s.options.streamUrlDp as string | undefined) || '';
    const rel = dp.startsWith(`${deviceId}.`) ? dp.slice(deviceId.length) : dp;
    return `${s.key.slice(s.key.indexOf(':') + 1)}|${rel}`;
}

/** The memory as the dialog applies it: on/off and order per suggestion key, for one device. */
export interface AppliedMemory {
    on: Record<string, boolean>;
    order: Record<string, number>;
}

export function applyMemory(deviceId: string, suggestions: WidgetSuggestion[], mem: ModelMemory): AppliedMemory {
    const on: Record<string, boolean> = {};
    const order: Record<string, number> = {};
    suggestions.forEach((s, i) => {
        const sig = partSignature(deviceId, s);
        const at = mem.on.indexOf(sig);
        if (at >= 0) {
            on[s.key] = true;
            order[s.key] = at;
        } else if (mem.off.includes(sig)) {
            on[s.key] = false;
            order[s.key] = mem.on.length + i;
        }
    });
    // Parts the memory does not know keep their own place, after the remembered ones.
    suggestions.forEach((s, i) => {
        if (!(s.key in order)) order[s.key] = mem.on.length + i;
    });
    return { on, order };
}

/** What to keep from the user's choice: the suggestions in their order, ticked or not. */
export function memoryFrom(
    deviceId: string,
    mode: DeviceInsertMode,
    ordered: WidgetSuggestion[],
    isOn: (s: WidgetSuggestion) => boolean,
): ModelMemory {
    return {
        mode,
        on: ordered.filter(isOn).map((s) => partSignature(deviceId, s)),
        off: ordered.filter((s) => !isOn(s)).map((s) => partSignature(deviceId, s)),
    };
}

function readAll(): Record<string, ModelMemory> {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, ModelMemory>) : {};
    } catch {
        return {};
    }
}

export function loadModelMemory(key: string | null): ModelMemory | null {
    if (!key) return null;
    const m = readAll()[key];
    return m && Array.isArray(m.on) && Array.isArray(m.off) ? m : null;
}

export function saveModelMemory(key: string, mem: ModelMemory | null): void {
    const all = readAll();
    if (mem) all[key] = mem;
    else delete all[key];
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch {
        /* storage full or blocked: the choice is simply not kept */
    }
}
