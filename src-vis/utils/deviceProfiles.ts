/**
 * Adapter knowledge for the device detection (#1098), ahead of the role-based type-detector.
 *
 * Stage 1: Homematic (hm-rpc) channel types. Every hm-rpc channel carries its type in
 * `native.TYPE` (`SWITCH_VIRTUAL_RECEIVER`, `CLIMATECONTROL_FLOOR_TRANSCEIVER` …) and the
 * device its model; the roles alone mislead the detector — a floor heating actuator's valve
 * outputs (writable `STATE`, role `switch`) came out as six sockets, a CCU's 50 virtual keys
 * as 50 percentage values, the operating voltage of every battery device as "electricity".
 *
 * Pure, like deviceDetect.ts. Without `native.TYPE` (other adapters, or objects loaded
 * without native) nothing here applies and the detection works on roles as before.
 */
import profileData from '../data/deviceProfiles.json';
import type { DetectObject } from './deviceDetect';

/** What a channel means for the detection. */
export type ChannelProfile =
    /** No device function in it: parts found there are dropped (indicators still count). */
    | { kind: 'skip' }
    /** A reading the roles misstate: `state` becomes a read-only part of `type`. */
    | { kind: 'reading'; type: string; state: string };

/**
 * hm-rpc channel types without a device function: service data (MAINTENANCE: voltage,
 * RSSI, duty cycle), keys and virtual keys (actions, not states), week programs, the
 * condition/decision channels of switch actuators and the receiver halves of direct links.
 */
const HM_NO_FUNCTION =
    /^(MAINTENANCE|VIRTUAL_KEY|KEY|KEY_TRANSCEIVER|STATE_RESET_RECEIVER|RGBW_AUTOMATIC|.+_WEEK_PROFILE|CONDITION_.+|(ALARM_)?COND_SWITCH_TRANSMITTER)$/;

/**
 * hm-rpc channel types whose main state is a reading although it is writable with a control
 * role (the valve outputs of floor heating actuators, HmIP-FAL*, follow the wall thermostats),
 * or that has no role the detector knows.
 */
const HM_READINGS: Record<string, { type: string; state: string }> = {
    CLIMATECONTROL_FLOOR_TRANSCEIVER: { type: 'valve', state: 'STATE' },
    CLIMATECONTROL_FLOOR_PUMP_TRANSCEIVER: { type: 'valve', state: 'STATE' },
    // Window handles and the water sensor carry their STATE with the bare role `state`
    // (0 closed / 1 tilted / 2 open; 0 dry / 1 wet / 2 water): the detector finds nothing.
    ROTARY_HANDLE_SENSOR: { type: 'windowTilt', state: 'STATE' },
    ROTARY_HANDLE_TRANSCEIVER: { type: 'windowTilt', state: 'STATE' },
    WATERDETECTIONSENSOR: { type: 'floodAlarm', state: 'STATE' },
    // HmIP-DLD door lock: no roles at all; LOCK_STATE (1 locked / 2 unlocked) is the lock, the
    // lock widget finds LOCK_TARGET_LEVEL and ACTIVITY_STATE next to it (preset hmip_dld).
    DOOR_LOCK_STATE_TRANSMITTER: { type: 'lock', state: 'LOCK_STATE' },
    // HmIP-SLO light sensor: CURRENT/AVERAGE/HIGHEST/LOWEST_ILLUMINATION carry no role (#1098).
    BRIGHTNESS_TRANSMITTER: { type: 'illuminance', state: 'CURRENT_ILLUMINATION' },
};

/** hm-rpc models that are no device of their own: the CCU's virtual remote and radio module. */
const HM_NO_FUNCTION_MODELS = new Set(['HM-RCV-50', 'HmIP-RCV-50', 'RPI-RF-MOD', 'HM-RCV-50-Team']);

function nativeType(obj: DetectObject | undefined): string {
    const t = (obj?.native as { TYPE?: unknown } | undefined)?.TYPE;
    return typeof t === 'string' ? t : '';
}

/** The profile of a channel, or null when nothing is known about it. */
export function channelProfile(obj: DetectObject | undefined): ChannelProfile | null {
    if (obj?.type !== 'channel' || !obj._id.startsWith('hm-rpc.')) return null;
    const t = nativeType(obj);
    if (!t) return null;
    if (HM_NO_FUNCTION.test(t)) return { kind: 'skip' };
    const reading = HM_READINGS[t];
    return reading ? { kind: 'reading', ...reading } : null;
}

/**
 * How a Homematic channel relates to the device's other channels, by its type:
 * - `receiver`: an HmIP virtual receiver (`SWITCH_VIRTUAL_RECEIVER`), a writable copy of
 *   the nearest lower channel of type `transmitter` (`SWITCH_TRANSMITTER`), which holds the
 *   read-only actual value;
 * - `copy`: a classic Homematic virtual channel (`VIRTUAL_DIMMER`), a second control of the
 *   nearest lower channel of type `base` (`DIMMER`);
 * - `plain`: a channel of a known type that is neither;
 * - null: no channel type (no native.TYPE, not hm-rpc).
 */
export type HmChannelRole =
    | { kind: 'receiver'; transmitter: string }
    | { kind: 'copy'; base: string }
    | { kind: 'plain' };

export function hmChannelRole(obj: DetectObject | undefined): HmChannelRole | null {
    if (obj?.type !== 'channel' || !obj._id.startsWith('hm-rpc.')) return null;
    const t = nativeType(obj);
    if (!t) return null;
    const receiver = /^(.+)_VIRTUAL_RECEIVER$/.exec(t);
    if (receiver) return { kind: 'receiver', transmitter: `${receiver[1]}_TRANSMITTER` };
    const copy = /^VIRTUAL_(.+)$/.exec(t);
    if (copy && copy[1] !== 'KEY') return { kind: 'copy', base: copy[1] };
    return { kind: 'plain' };
}

/** The channel type of a channel object ('' without one). */
export function hmChannelType(obj: DetectObject | undefined): string {
    return obj?.type === 'channel' ? nativeType(obj) : '';
}

/** A device that offers nothing to a dashboard (CCU virtual keys, the radio module). */
export function deviceWithoutFunction(obj: DetectObject | undefined): boolean {
    return obj?.type === 'device' && obj._id.startsWith('hm-rpc.') && HM_NO_FUNCTION_MODELS.has(nativeType(obj));
}

/**
 * The name the user gave a channel, for the widget title: HmIP-FAL230 channels are named
 * per heating circuit (`FußbodenheizungOG.Kind3` → `Kind3`). The device name in front is
 * dropped; default names (`Device:4`) give none. Homematic only: other adapters name their
 * channels after the function (`Relay0`), which the part type already says better.
 */
export function channelLabel(channel: DetectObject | undefined, name: string, deviceName: string): string | undefined {
    if (!channel?._id.startsWith('hm-rpc.')) return undefined;
    let rest = name.trim();
    if (deviceName && rest.startsWith(deviceName)) rest = rest.slice(deviceName.length);
    rest = rest.replace(/^[\s.:_-]+/, '');
    if (!rest || /^\d+$/.test(rest) || /:\d+$/.test(rest)) return undefined;
    return rest;
}

// ── Stage 2: model profiles (src-vis/data/deviceProfiles.json) ─────────────────

/**
 * A part the profile names outright, for adapters whose roles say too little (fullybrowser:
 * every command is `switch`, brightness and battery are bare `value`s). Paths are exact and
 * relative to the device; the first entry of `states` is the main state — without it the
 * part is not offered, the others are taken when they exist.
 */
export interface ProfilePart {
    /** Label key: `deviceAssist.part.<kind>` ("Bildschirm" instead of the type's "Steckdose"); default: the type's. */
    kind?: string;
    /** Values for placeholders in the kind's label ("Leistung L{phase}" → `{ phase: 1 }`). */
    labelVars?: Record<string, string | number>;
    /** Part type that picks the widget (`socket` → switch, `slider` → slider, `enum` → enum …). */
    type: string;
    /**
     * A widget of its own instead of the one the type picks (`weather`, `evcc`): it gets
     * `options` only, where `{root}`, `{instance}` and `{name}` stand for the device.
     */
    widget?: string;
    /** Slot name → path, e.g. `{ SET: 'Commands.screenSwitch', ACTUAL: 'Info.screenOn' }`. */
    states: Record<string, string>;
    /** Offered but not ticked. */
    optional?: boolean;
    /** An add-on sensor that may not be connected: offered, ticked when it reports a plausible value (addonConnected). */
    addon?: boolean;
    /** Options for the part's widget (a 0-255 brightness: `{ min: 0, max: 255 }`). */
    options?: Record<string, unknown>;
}

/** A model profile, compiled. Paths are relative to the device (`ext.temperatureC1`). */
export interface ModelProfile {
    adapter: string;
    name: string;
    /** null: every device of the adapter (it has a single kind of device, or no model to tell). */
    model: RegExp | null;
    /** States left out of the detection. */
    ignore: RegExp[];
    /** Parts whose main state matches are offered but not ticked. */
    optional: RegExp[];
    /** Add-on sensor slots: offered, ticked only when the sensor reports a plausible value. */
    addon: RegExp[];
    /** Parts named outright; their states are left out of the role-based detection. */
    parts: ProfilePart[];
}

interface ProfileJson {
    adapter: string;
    model?: string;
    name?: string;
    ignore?: string[];
    optional?: string[];
    addon?: string[];
    parts?: ProfilePart[];
}

const PROFILES: ModelProfile[] = (profileData.profiles as ProfileJson[]).map((p) => ({
    adapter: p.adapter,
    name: p.name ?? p.model ?? p.adapter,
    model: p.model ? new RegExp(p.model) : null,
    ignore: (p.ignore ?? []).map((r) => new RegExp(r)),
    optional: (p.optional ?? []).map((r) => new RegExp(r)),
    addon: (p.addon ?? []).map((r) => new RegExp(r)),
    parts: p.parts ?? [],
}));

/**
 * The model of a device as its adapter names it: hm-rpc keeps it in `native.TYPE`, the
 * shelly adapter in the device id (`shelly.0.SHSW-1#98CDAC2DDB9B#1` → `SHSW-1`), the zigbee
 * adapter in the device's `common.type` (the zigbee-herdsman-converters model, `TS011F_plug_3`).
 */
export function deviceModel(obj: DetectObject | undefined): string {
    if (!obj) return '';
    const parts = obj._id.split('.');
    if (parts[0] === 'shelly' && parts.length >= 3) return parts[2].split('#')[0];
    if (parts[0] === 'zigbee' && obj.type === 'device' && typeof obj.common?.type === 'string') return obj.common.type;
    return nativeType(obj);
}

/** The profile for a device (or channel root), or null. */
export function modelProfile(obj: DetectObject | undefined): ModelProfile | null {
    if (!obj) return null;
    const adapter = obj._id.slice(0, obj._id.indexOf('.'));
    const model = deviceModel(obj);
    return PROFILES.find((p) => p.adapter === adapter && (p.model ? !!model && p.model.test(model) : true)) ?? null;
}

/** A reading older than this counts as "no sensor": ioBroker keeps the last value of an unplugged one for ever. */
const ADDON_STALE_MS = 24 * 3600 * 1000;

/**
 * Whether an optional add-on reading comes from a connected sensor: a number, fresh
 * (written within a day), inside the state's min/max or, without them, inside what a
 * sensor of that unit can measure (a DS18B20 reports -127 °C when it is gone).
 */
export function addonConnected(
    state: { val?: unknown; ts?: number } | null | undefined,
    obj: DetectObject | undefined,
    now: number = Date.now(),
): boolean {
    if (!state) return false;
    const val = typeof state.val === 'string' && state.val.trim() !== '' ? Number(state.val) : state.val;
    if (typeof val !== 'number' || !Number.isFinite(val)) return false;
    if (typeof state.ts === 'number' && now - state.ts > ADDON_STALE_MS) return false;
    const common = (obj?.common ?? {}) as { min?: unknown; max?: unknown; unit?: unknown };
    const unit = typeof common.unit === 'string' ? common.unit.trim() : '';
    const [lo, hi] =
        unit === '°C' ? [-55, 125] : unit === '°F' ? [-67, 257] : unit === '%' ? [0, 100] : [-Infinity, Infinity];
    const min = typeof common.min === 'number' ? common.min : lo;
    const max = typeof common.max === 'number' ? common.max : hi;
    return val >= min && val <= max;
}
