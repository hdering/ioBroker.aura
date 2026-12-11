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
