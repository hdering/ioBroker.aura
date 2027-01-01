/**
 * Device detection for the "add device" assistant (and later the start templates, #1089).
 *
 * Wraps `@iobroker/type-detector` — the same role/structure based detection material,
 * matter, alexa and the devices adapter use — so Aura does not keep its own mapping of
 * roles to device kinds. Input is the plain object map (states, channels, devices and
 * enums); output is one entry per physical device with every detected part, e.g. an
 * Aqara sensor in a channel → `temperature {ACTUAL, SECOND, BATTERY}` + `pressure`.
 *
 * Precedence (agreed in discussion #1105, capability model by oweitman):
 *   1. `declared` — `common.capability` on a channel or state, once adapters set it; wins.
 *   2. `profile`  — Aura's device database (channel-type rules, model profiles, #1098).
 *   3. `inferred` — type-detector pattern guessing as the last resort.
 * New detection paths slot into this order; results should carry their origin so the
 * assistant can show how certain a suggestion is. Once the capability names settle, the
 * device database emits them in that format.
 *
 * Pure: no stores, no React, no socket — it is bundled for the adapter as well.
 * Detection runs once when a device is inserted; nothing here is evaluated at render time.
 */
import { ChannelDetector, Types, type DetectOptions } from '@iobroker/type-detector';
import {
    channelLabel,
    channelProfile,
    deviceWithoutFunction,
    hmChannelRole,
    hmChannelType,
    modelProfile,
    type ModelProfile,
} from './deviceProfiles';
import { CLIMATE_PROFILES, deviceRootRegex, requiredStateIds, type ClimateProfile } from './climateProfiles';

/** The slice of an ioBroker object the detection reads. */
export interface DetectObject {
    _id: string;
    type: string;
    common?: {
        name?: string | Record<string, string>;
        role?: string;
        type?: string;
        members?: string[];
        [key: string]: unknown;
    };
    [key: string]: unknown;
}

export interface DetectedState {
    /** Name of the slot in the type-detector pattern, e.g. `SET`, `ACTUAL`, `BATTERY`. */
    name: string;
    id: string;
    role?: string;
    /** The pattern needs this state to recognise the type. */
    required: boolean;
    /** A small status flag (battery low, unreachable …) rather than a value of its own. */
    indicator: boolean;
}

export interface DetectedPart {
    /** type-detector type, e.g. `dimmer`, `temperature`, `blind`, `lock`. */
    type: string;
    /** The state that carries the part: the first required slot that was found. */
    mainId: string;
    /** Only the slots a state was found for. */
    states: DetectedState[];
    /** Name the user gave the part's channel (Homematic: `Kind3`), for the widget title. */
    label?: string;
    /** The model profile marks it optional: offered, not ticked. */
    optional?: boolean;
    /** An add-on sensor that may not be connected (implies optional): ticked when it reports a plausible value. */
    addon?: boolean;
    /** Label key from a model profile (`screen` → "Bildschirm"); without it the type names the part. */
    kind?: string;
    /** Values for placeholders in the kind's label (a phase number: "Leistung L1"). */
    labelVars?: Record<string, string | number>;
    /** Widget options from a model profile (a 0-255 brightness: min/max). */
    options?: Record<string, unknown>;
    /** A model profile picks the widget itself (`weather`, `evcc`); `options` is all it gets. */
    widget?: string;
    /** Id of the climate profile (utils/climateProfiles) the device matches: an aircontrol widget. */
    climateProfile?: string;
}

export interface DetectedDevice {
    /** The device (or, without one above, the channel) the parts were found in. */
    id: string;
    name: string;
    objectType: 'device' | 'channel';
    rooms: string[];
    funcs: string[];
    parts: DetectedPart[];
}

export interface DetectDevicesOptions {
    /** Language for `common.name` objects; falls back to en, de, then the first one. */
    lang?: string;
    /** Only look at these device/channel ids (and what lies below them). Default: all. */
    rootIds?: string[];
    /** Keep devices without any detected part (for a greyed-out "nothing recognised" row). */
    includeUnmatched?: boolean;
    /** type-detector types to skip. Default: DEFAULT_EXCLUDED_TYPES. */
    excludedTypes?: string[];
}

/**
 * Types that are no device function of their own: `info` is the catch-all for leftover
 * states; buttons are actions (reboot, update, the 50 virtual keys of a CCU); positions and
 * weather data (and its icons) have widgets of their own. Measured on a real installation (52k objects):
 * with them, 437 action buttons became switch tiles and a weather adapter 102 tiles.
 */
export const DEFAULT_EXCLUDED_TYPES: string[] = [
    Types.info,
    Types.button,
    Types.buttonSensor,
    Types.location,
    Types.locationOne,
    Types.weatherCurrent,
    Types.weatherForecast,
    Types.chart,
    Types.image,
];

/**
 * Adapter namespaces that hold no devices: Aura's own per-browser remote control
 * (`aura.0.clients.*` — idle, navigation, speech volume) came up as 112 "devices".
 */
const IGNORED_NAMESPACES = ['aura.'];

/** Roles that make the type-detector offer a control. */
const CONTROL_ROLE = /^(switch|level)(\.|$)/;

/**
 * States that carry a control role but are no device function: a calibration offset
 * (Shelly `ext.temperatureOffsetC1`, level.temperature) made every Shelly relay with an
 * add-on sensor a thermostat; UniFi's `blocked` (switch: lock a WLAN client out) made 161
 * network clients sockets; alexa2 keeps settings in `#`-states (`#includeInAllQuery`); Shelly
 * Gen3 flags an inverted input as a switch (`Input0.InputInverted`) — a second "socket".
 */
const IGNORED_STATE_NAME = /offset|^blocked$|^#|inverted$/i;

/** Units of a run time; a `level` in one of them is a timer setting (see detectable). */
const TIME_UNITS = new Set(['ms', 's', 'sec', 'min', 'h']);

/** Most settings offered per device: a zigbee device lists a dozen, most of them rarely wanted. */
const MAX_SETTINGS = 6;

/**
 * Settings made once when the device is installed, not on a dashboard: how a Shelly's
 * input or button is wired and what the relay does after a power cut, Homematic's
 * heating/cooling switch (cooling on a heating thermostat) and the door lock's options.
 * Seen on a real installation (#1098): 15 Shelly relays offered ButtonType and ButtonReverse.
 */
const SETUP_SETTING = /^(ButtonType|ButtonReverse|InputType|InputMode|InitialState|HEATING_COOLING|WP_OPTIONS)$/i;

/**
 * Tuning of a sensor, set once and left (zigbee presence sensors: `static_detection_sensitivity`
 * 0…10, `static_detection_distance` 0…6 m, role `level`): a setting, no slider — as one it was
 * the main function of a ZG-204ZM presence sensor (#1098).
 */
const TUNING_SETTING = /sensitivity|_distance$/i;

/** Named choices of a state (common.states, either spelling), at least two. */
function hasChoices(states: unknown): boolean {
    if (typeof states === 'string') return states.split(';').filter((p) => p.includes(':')).length >= 2;
    if (states && typeof states === 'object') return Object.keys(states).length >= 2;
    return false;
}

/**
 * A setting of a device that no part takes (#1098): a run time (zigbee `countdown`, role
 * `level`, unit s — left out of the detection, see detectable) or a writable value with
 * named choices (zigbee `indicator_mode`, `power_outage_memory`). Offered unticked, as an
 * entry of the status row that opens a number field or the choices.
 */
function isSetting(id: string, obj: DetectObject | undefined): boolean {
    const c = obj?.common;
    if (obj?.type !== 'state' || c?.write !== true || c.read === false) return false;
    const name = id.slice(id.lastIndexOf('.') + 1);
    if (IGNORED_STATE_NAME.test(name) || SETUP_SETTING.test(name)) return false;
    const role = String(c.role ?? '');
    if (/^(button|switch|indicator|value)(\.|$)/.test(role)) return false;
    if (c.type === 'number' && /^level(\.timer(\..*)?)?$/.test(role) && TIME_UNITS.has(String(c.unit ?? '')))
        return true;
    if (c.type === 'number' && /^level$/.test(role) && TUNING_SETTING.test(name)) return true;
    return (c.type === 'string' || c.type === 'number') && hasChoices(c.states);
}

/**
 * Readings under a role the type-detector does not match, and the role it matches:
 * - `value.energy` (zigbee `energy`, kWh): its electricity pattern knows only
 *   `value.energy.consumed` and `value.power.consumption`, so the meter reading was lost.
 * - an electrical measurement under a `level` role (zigbee `voltage`: `level.voltage`, read
 *   only): it is no control, and only `value.voltage` & co. land in the electricity slots.
 *   Mapped only when read-only; a writable `level.voltage` stays what it is.
 */
const READING_ROLE: Record<string, string> = {
    'value.energy': 'value.energy.consumed',
    'level.voltage': 'value.voltage',
    'level.current': 'value.current',
    'level.power': 'value.power',
    'level.frequency': 'value.frequency',
};

/** The supply voltage of a battery device: a read-only voltage in mV. */
function isSupplyVoltage(obj: DetectObject | undefined): boolean {
    const c = obj?.common;
    return (
        obj?.type === 'state' && c?.unit === 'mV' && c.write !== true && /^(value|level)\.voltage$/.test(c.role ?? '')
    );
}

/**
 * Leaves out what must not reach the detector (see above), controls on a read-only state
 * and writable flags without a role:
 * a switch or colour that cannot be written is a reading (trashschedule's bin colours as
 * colour lights, Shelly's `ext.switch1` as a socket). Without them the detector can still
 * pick the sensor type for the same state.
 */
function detectable(objects: Record<string, DetectObject>): Record<string, DetectObject> {
    const out: Record<string, DetectObject> = {};
    for (const id in objects) {
        let obj = objects[id];
        if (IGNORED_NAMESPACES.some((ns) => id.startsWith(ns))) continue;
        if (obj?.type === 'state') {
            // The main state of a channel the adapter profile names a reading (floor heating
            // valves): detectDevices adds it as that part; the detector would make it a socket.
            const profile = channelProfile(objects[parentId(id)]);
            if (profile?.kind === 'reading' && id.endsWith(`.${profile.state}`)) continue;
            let role = obj.common?.role ?? '';
            const asRole = READING_ROLE[role];
            if (asRole && (!role.startsWith('level.') || obj.common?.write === false)) {
                // A reading under a role the detector does not know (see READING_ROLE): handed
                // to it under the one it does. A copy — the objects are the caller's.
                obj = { ...obj, common: { ...obj.common, role: asRole } };
                role = asRole;
            }
            // A run time in seconds or minutes (zigbee `countdown`, role `level`, 0…43200 s)
            // is a setting of the switch, no slider: as one it took the switch as its ON slot,
            // and the plug was no socket any more (#1098, BlitzWolf BW-SHP15).
            if (/^level(\.timer(\..*)?)?$/.test(role) && TIME_UNITS.has(String(obj.common?.unit ?? ''))) continue;
            if (role === 'level' && TUNING_SETTING.test(id.slice(id.lastIndexOf('.') + 1))) continue;
            if (CONTROL_ROLE.test(role)) {
                if (obj.common?.write === false) continue;
                if (IGNORED_STATE_NAME.test(id.slice(id.lastIndexOf('.') + 1))) continue;
                // A write-only level is a command, no setting with a value to show: zigbee
                // `colortemp_move` / `brightness_move` (role level, read false, -50…50) came out
                // as sliders, and moving one switched the light out of its white mode (#1098).
                if (role.startsWith('level') && obj.common?.read === false) continue;
            }
            // A voltage in millivolts is the supply of a battery device (zigbee `voltage`,
            // 3000 mV on an Aqara button), not a mains reading: as one it became "electricity".
            // detectDevices offers it next to the battery level instead.
            if (isSupplyVoltage(obj)) continue;
            // A writable boolean with the bare role `state` is the detector's fallback for a
            // socket: settings and flags (Shelly `Sys.eco`, PoE per switch port, ping's
            // `browse.running`) — 119 of 246 sockets on that installation. Real relays carry
            // a switch role (Shelly `Relay0.Switch`, Homematic `STATE`, Tasmota `POWER`).
            if (role === 'state' && obj.common?.type === 'boolean' && obj.common?.write !== false) continue;
            // The same reading in °F next to °C (Shelly add-on: temperatureF1 beside
            // temperatureC1): keep the Celsius one, the detector otherwise took either.
            if (obj.common?.unit === '°F') {
                const cut = id.lastIndexOf('.') + 1;
                const name = id.slice(cut);
                const f = name.lastIndexOf('F');
                const twin =
                    f >= 0 ? objects[`${id.slice(0, cut)}${name.slice(0, f)}C${name.slice(f + 1)}`] : undefined;
                if (twin?.common?.unit === '°C') continue;
            }
        }
        out[id] = obj;
    }
    return out;
}

/** Picks the name in `lang` from a plain or translated `common.name`; falls back to the id's last segment. */
export function objectName(obj: DetectObject | undefined, lang = 'de', fallbackId = ''): string {
    const n = obj?.common?.name;
    const id = obj?._id ?? fallbackId;
    if (typeof n === 'string' && n.trim()) return n;
    if (n && typeof n === 'object') {
        const pick = n[lang] ?? n.en ?? n.de ?? Object.values(n).find((v) => typeof v === 'string' && v.trim());
        if (pick) return pick;
    }
    return id.split('.').pop() ?? id;
}

function parentId(id: string): string {
    const i = id.lastIndexOf('.');
    return i > 0 ? id.slice(0, i) : '';
}

function hasDeviceAncestor(objects: Record<string, DetectObject>, id: string): boolean {
    for (let p = parentId(id); p; p = parentId(p)) {
        if (objects[p]?.type === 'device') return true;
    }
    return false;
}

/** memberId → room/function labels, from `enum.rooms.*` and `enum.functions.*`. */
function buildEnumIndex(
    objects: Record<string, DetectObject>,
    lang: string,
): Map<string, { rooms: string[]; funcs: string[] }> {
    const index = new Map<string, { rooms: string[]; funcs: string[] }>();
    for (const obj of Object.values(objects)) {
        if (obj?.type !== 'enum') continue;
        const isRoom = obj._id.startsWith('enum.rooms.');
        const isFunc = obj._id.startsWith('enum.functions.');
        if (!isRoom && !isFunc) continue;
        const members = obj.common?.members;
        if (!Array.isArray(members) || !members.length) continue;
        const label = objectName(obj, lang);
        for (const member of members) {
            let entry = index.get(member);
            if (!entry) index.set(member, (entry = { rooms: [], funcs: [] }));
            (isRoom ? entry.rooms : entry.funcs).push(label);
        }
    }
    return index;
}

/** Rooms/functions of a device: enum members at the device, above it, or at any state found in it. */
function enumsFor(
    index: Map<string, { rooms: string[]; funcs: string[] }>,
    rootId: string,
    stateIds: string[],
): { rooms: string[]; funcs: string[] } {
    const rooms = new Set<string>();
    const funcs = new Set<string>();
    const add = (id: string) => {
        const e = index.get(id);
        if (!e) return;
        e.rooms.forEach((r) => rooms.add(r));
        e.funcs.forEach((f) => funcs.add(f));
    };
    for (let p = rootId; p; p = parentId(p)) add(p);
    for (const id of stateIds) {
        // State and the channels between it and the device root.
        for (let p = id; p && p.length > rootId.length; p = parentId(p)) add(p);
    }
    return { rooms: [...rooms].sort(), funcs: [...funcs].sort() };
}

/** Slot name of a relay's further virtual channel, followed by the channel number. */
export const CHANNEL_SLOT = 'CHANNEL_';

/** Index of a numbered channel (`hm-rpc.1.0008…A241.4` → 4), else -1. */
function channelIndex(channelId: string): number {
    const last = channelId.slice(channelId.lastIndexOf('.') + 1);
    return /^\d+$/.test(last) ? Number(last) : -1;
}

/**
 * Homematic IP actuators carry one relay (or dimmer, shutter) as a transmitter channel with
 * the read-only actual value and three virtual receiver channels right after it, each with a
 * writable copy (HmIP-BSM: `3.STATE` read-only, `4.STATE`…`6.STATE` writable). The detector
 * sees three sockets; it is one. Keeps the first virtual channel, adds the transmitter's value
 * as ACTUAL, and hands the device's power metering (its own channel) to that part, along
 * with the further virtual channels (`CHANNEL_5`, `CHANNEL_6`: the relay is on while any of
 * them is, so they can hold it against the button on the device) — offered, not ticked (#1098).
 * Read from the unfiltered objects: the read-only transmitter state is left out of detection.
 *
 * With channel types (hm-rpc `native.TYPE`) the pairing comes from them: a
 * `<X>_VIRTUAL_RECEIVER` belongs to the nearest lower `<X>_TRANSMITTER`, and a classic
 * `VIRTUAL_<X>` channel (HM-LC-Dim1T: `VIRTUAL_DIMMER` 2 and 3) is a second control of
 * channel `<X>` and goes. Without them the write flags decide (a read-only state with
 * writable copies in the next one to three channels).
 */
function mergeVirtualChannels(all: Record<string, DetectObject>, rootId: string, parts: DetectedPart[]): void {
    /** The transmitter state for a part's main state, if the part sits in a virtual channel. */
    /** The nearest lower channel of a type, as `<base>.<n>`. */
    const lowerOfType = (base: string, n: number, type: string): string | null => {
        for (let k = n - 1; k >= 0; k--) if (hmChannelType(all[`${base}.${k}`]) === type) return `${base}.${k}`;
        return null;
    };
    const transmitterOf = (part: DetectedPart): string | null => {
        const channel = parentId(part.mainId);
        const name = part.mainId.slice(channel.length + 1);
        const n = channelIndex(channel);
        if (n < 1) return null;
        const base = parentId(channel);
        const role = hmChannelRole(all[channel]);
        if (role) {
            if (role.kind !== 'receiver') return null;
            const tx = lowerOfType(base, n, role.transmitter);
            return tx && all[`${tx}.${name}`]?.type === 'state' ? `${tx}.${name}` : null;
        }
        for (let k = 1; k <= 3 && n - k >= 0; k++) {
            const t = all[`${base}.${n - k}.${name}`];
            if (t?.type === 'state' && t.common?.write === false) return t._id;
            // Every channel between the transmitter and this one is a writable copy as well.
            if (all[`${base}.${n - k}.${name}`]?.common?.write !== true) return null;
        }
        return null;
    };
    // Lowest channel first: the first virtual channel is the one kept. A copy may come out
    // as another type (a channel in the "light" function enum is a light, its twins sockets).
    const byChannel = [...parts].sort((a, b) => channelIndex(parentId(a.mainId)) - channelIndex(parentId(b.mainId)));
    /** Transmitter state → the part kept for it. */
    const seen = new Map<string, DetectedPart>();
    const drop = new Set<DetectedPart>();
    /** Kept part → main states of its further virtual channels. */
    const copies = new Map<DetectedPart, string[]>();
    const partChannels = new Set(parts.map((p) => parentId(p.mainId)));
    for (const part of byChannel) {
        // A classic virtual channel goes when its base channel is a part of its own.
        const channel = parentId(part.mainId);
        const role = hmChannelRole(all[channel]);
        if (role?.kind === 'copy') {
            const base = lowerOfType(parentId(channel), channelIndex(channel), role.base);
            if (base && partChannels.has(base)) drop.add(part);
            continue;
        }
        const tx = transmitterOf(part);
        if (!tx) continue;
        const kept = seen.get(tx);
        if (kept) {
            drop.add(part);
            copies.set(kept, [...(copies.get(kept) ?? []), part.mainId]);
            continue;
        }
        seen.set(tx, part);
        // The light pattern names its actual value ON_ACTUAL, the others ACTUAL.
        const actualSlot = part.type === 'light' ? 'ON_ACTUAL' : 'ACTUAL';
        if (!partState(part, actualSlot)) {
            part.states.push({
                name: actualSlot,
                id: tx,
                role: all[tx]?.common?.role,
                required: false,
                indicator: false,
            });
        }
    }
    // A transmitter state that is also writable (no write flag) came out as a part of its own;
    // it is the merged part's actual value now.
    for (const part of parts) if (seen.has(part.mainId)) drop.add(part);
    if (!drop.size) return;
    parts.splice(0, parts.length, ...parts.filter((p) => !drop.has(p)));

    // The power metering lives in a channel of its own (HmIP-BSM channel 7); with a single
    // merged switch it belongs to that switch.
    const switches = parts.filter((p) => p.type === 'socket' || p.type === 'light');
    if (switches.length !== 1) return;
    for (const id of copies.get(switches[0]) ?? []) {
        switches[0].states.push({
            name: `${CHANNEL_SLOT}${channelIndex(parentId(id))}`,
            id,
            role: all[id]?.common?.role,
            required: false,
            indicator: false,
        });
    }
    const used = new Set(parts.flatMap((p) => p.states.map((st) => st.id)));
    const prefix = `${rootId}.`;
    for (const [slot, role] of [
        ['ELECTRIC_POWER', 'value.power'],
        ['CONSUMPTION', 'value.power.consumption'],
        ['CURRENT', 'value.current'],
        ['VOLTAGE', 'value.voltage'],
        ['FREQUENCY', 'value.frequency'],
    ] as const) {
        if (partState(switches[0], slot)) continue;
        const id = Object.keys(all).find(
            (k) =>
                k.startsWith(prefix) &&
                all[k]?.type === 'state' &&
                all[k].common?.role === role &&
                !used.has(k) &&
                // The electronics' own supply (0.OPERATING_VOLTAGE) is no mains reading.
                channelIndex(parentId(k)) !== 0,
        );
        if (id) switches[0].states.push({ name: slot, id, role, required: false, indicator: false });
    }
}

/**
 * Parts of the same type in id order (Relay0 before Relay1, channel 2 before 10); the
 * order between different types stays as detected — the main function comes first.
 */
function sortSameTypeParts(parts: DetectedPart[]): void {
    const byType = new Map<string, DetectedPart[]>();
    for (const p of parts) {
        const list = byType.get(p.type);
        if (list) list.push(p);
        else byType.set(p.type, [p]);
    }
    const sorted = [...byType.values()].flatMap((list) =>
        list.sort((a, b) => a.mainId.localeCompare(b.mainId, undefined, { numeric: true })),
    );
    parts.splice(0, parts.length, ...sorted);
}

/**
 * Detects the devices in `objects`. Roots are all `device` objects plus every `channel`
 * that has no device above it (adapters that model a device as a channel, aliases of the
 * devices adapter). A state belongs to at most one detected part.
 */
export function detectDevices(
    allObjects: Record<string, DetectObject>,
    options: DetectDevicesOptions = {},
): DetectedDevice[] {
    const objects = detectable(allObjects);
    const lang = options.lang ?? 'de';
    const excluded = (options.excludedTypes ?? DEFAULT_EXCLUDED_TYPES) as Types[];
    let keys = Object.keys(objects).sort();

    let roots: string[];
    if (options.rootIds) {
        roots = options.rootIds.filter((id) => objects[id]);
    } else {
        roots = keys.filter((id) => {
            const t = objects[id]?.type;
            return t === 'device' || (t === 'channel' && !hasDeviceAncestor(objects, id));
        });
        roots = roots.filter((id) => !deviceWithoutFunction(objects[id]));
    }
    // Inner devices first (eusec: the cameras are devices inside the base station): the
    // detector scans everything below a root, and the outer device took a camera's states.
    // Only devices: a channel inside a channel (energiefluss-erweitert's calculation.battery)
    // stays with the outer one, as before.
    const rank = (id: string) => (objects[id]?.type === 'device' ? -id.split('.').length : 0);
    roots.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

    // Air conditioners a climate profile knows (utils/climateProfiles): one aircontrol
    // widget with every datapoint; the rest of the device stays out of the detection.
    const climate = new Map<string, ClimateProfile>();
    for (const id of roots) {
        const cp = CLIMATE_PROFILES.find(
            (p) =>
                deviceRootRegex(p).exec(`${id}.x`)?.[1] === id &&
                requiredStateIds(p, id).every((s) => allObjects[s]?.type === 'state'),
        );
        if (cp) climate.set(id, cp);
    }
    if (climate.size) {
        for (const id of keys) {
            if (objects[id]?.type !== 'state') continue;
            for (let p = parentId(id); p; p = parentId(p)) {
                if (climate.has(p)) {
                    delete objects[id];
                    break;
                }
            }
        }
        keys = keys.filter((id) => objects[id]);
    }

    // Model profiles (deviceProfiles.json): states a profile ignores leave the detection.
    const profiles = new Map<string, ModelProfile>();
    for (const id of roots) {
        const profile = modelProfile(objects[id]);
        if (profile) profiles.set(id, profile);
    }
    if (profiles.size) {
        for (const id of keys) {
            if (objects[id]?.type !== 'state') continue;
            for (let p = parentId(id); p; p = parentId(p)) {
                const profile = profiles.get(p);
                if (!profile) continue;
                const rel = id.slice(p.length + 1);
                if (profile.ignore.some((r) => r.test(rel))) delete objects[id];
                // A state a profile part names is that part's; the roles would make it another.
                // Only where the part exists (its main state does): the zigbee remote's part
                // names the battery too, which a plug without `action` keeps for its own parts.
                else if (
                    profile.parts.some((part) => {
                        const states = Object.values(part.states);
                        // allObjects: this loop deletes from `objects`; a part's main state taken
                        // first must not release the part's other states (3EM: Voltage after Power).
                        return states.includes(rel) && allObjects[`${p}.${states[0]}`]?.type === 'state';
                    })
                )
                    delete objects[id];
                break;
            }
        }
        keys = keys.filter((id) => objects[id]);
    }

    const enumIndex = buildEnumIndex(objects, lang);

    // Channels below each root, collected once — scanning every key per root took
    // seconds on a real installation (52k objects, 3.9k roots).
    const rootSet = new Set(roots);
    const channelsOf = new Map<string, string[]>();
    for (const id of keys) {
        if (objects[id]?.type !== 'channel') continue;
        for (let p = parentId(id); p; p = parentId(p)) {
            if (!rootSet.has(p)) continue;
            const list = channelsOf.get(p);
            if (list) list.push(id);
            else channelsOf.set(p, [id]);
            break;
        }
    }
    // Settings per root (isSetting), collected once like the channels.
    const settingsOf = new Map<string, string[]>();
    for (const id of Object.keys(allObjects)) {
        if (IGNORED_NAMESPACES.some((ns) => id.startsWith(ns)) || !isSetting(id, allObjects[id])) continue;
        for (let p = parentId(id); p; p = parentId(p)) {
            if (!rootSet.has(p)) continue;
            const list = settingsOf.get(p);
            if (list) list.push(id);
            else settingsOf.set(p, [id]);
            break;
        }
    }
    // Supply voltage of battery devices in mV (zigbee `voltage`), kept from the detector by
    // detectable(); handed to the part with the battery below.
    const supplyOf = new Map<string, string>();
    for (const id in allObjects) {
        if (!isSupplyVoltage(allObjects[id])) continue;
        for (let p = parentId(id); p; p = parentId(p)) {
            if (!rootSet.has(p)) continue;
            if (!supplyOf.has(p)) supplyOf.set(p, id);
            break;
        }
    }
    const detector = new ChannelDetector();
    const usedIds: string[] = [];
    /** Value states already in a part — across all devices, so no state is offered twice. */
    const usedValues = new Set<string>();
    const out: DetectedDevice[] = [];

    for (const rootId of roots) {
        const detectOptions: DetectOptions = {
            objects: objects as unknown as DetectOptions['objects'],
            id: rootId,
            _keysOptional: keys,
            _keysOptionalSorted: true,
            _usedIdsOptional: usedIds,
            excludedTypes: excluded,
            ignoreIndicators: ['UNREACH_STICKY'],
            ignoreCache: true,
        };
        const found = detector.detect(detectOptions) ?? [];
        // The detector reports each type once per call: a second relay of the same kind
        // (Shelly 2.5, multi-channel actuators) is lost. Ask every channel below the root
        // as well — usedIds keeps the states already found out of it.
        for (const id of channelsOf.get(rootId) ?? []) {
            found.push(...(detector.detect({ ...detectOptions, id }) ?? []));
        }

        const parts: DetectedPart[] = [];
        for (const control of found) {
            const states: DetectedState[] = [];
            for (const s of control.states) {
                if (!s.id) continue;
                states.push({
                    name: s.name,
                    id: s.id,
                    role: objects[s.id]?.common?.role,
                    required: !!(s.required || s.requiredOneOf),
                    indicator: !!s.indicator,
                });
            }
            if (!states.length) continue;
            // The channel pass above finds the root's parts a second time: a part whose
            // values are taken already is a duplicate. Status flags (UNREACH, LOWBAT …)
            // are shared by every part of a device and do not count.
            const values = states.filter((s) => !s.indicator).map((s) => s.id);
            if (values.some((id) => usedValues.has(id))) continue;
            values.forEach((id) => usedValues.add(id));
            const main = states.find((s) => s.required) ?? states[0];
            // A channel without a device function (service data, keys, week programs).
            if (channelProfile(objects[parentId(main.id)])?.kind === 'skip') continue;
            dropForeignActual(objects, states);
            parts.push({ type: control.type, mainId: main.id, states });
        }
        for (const id of channelsOf.get(rootId) ?? []) {
            const profile = channelProfile(objects[id]);
            if (profile?.kind !== 'reading') continue;
            const stateId = `${id}.${profile.state}`;
            const st = allObjects[stateId];
            if (st?.type !== 'state') continue;
            // A model profile names it in a part of its own (HmIP-SLO) or leaves it out.
            const own = profiles.get(rootId);
            const rel = stateId.slice(rootId.length + 1);
            if (
                own &&
                (own.ignore.some((r) => r.test(rel)) ||
                    own.parts.some((part) => Object.values(part.states).includes(rel)))
            )
                continue;
            parts.push({
                type: profile.type,
                mainId: stateId,
                states: [
                    { name: 'ACTUAL', id: stateId, role: st.common?.role, required: true, indicator: false },
                    ...maintenanceFlags(allObjects, rootId),
                ],
            });
        }

        mergeVirtualChannels(allObjects, rootId, parts);
        addThermostatHumidity(allObjects, parts);
        dropColourTwins(parts);
        nameElectricity(parts);
        const profile = profiles.get(rootId);
        if (profile) {
            for (const part of parts) {
                const rel = part.mainId.slice(rootId.length + 1);
                if (profile.optional.some((r) => r.test(rel))) part.optional = true;
                if (profile.addon.some((r) => r.test(rel))) {
                    part.optional = true;
                    part.addon = true;
                }
            }
        }
        sortSameTypeParts(parts);
        // Parts a profile names come first, in the profile's order: it lists the main function first.
        if (profile)
            parts.unshift(...profileParts(allObjects, rootId, profile, objectName(objects[rootId], lang, rootId)));
        const cp = climate.get(rootId);
        if (cp) {
            const main = requiredStateIds(cp, rootId)[0];
            parts.unshift({
                type: 'airCondition',
                mainId: main,
                states: requiredStateIds(cp, rootId).map((id, i) => ({
                    name: i === 0 ? 'POWER' : `F${i}`,
                    id,
                    role: allObjects[id]?.common?.role,
                    required: i === 0,
                    indicator: false,
                })),
                climateProfile: cp.id,
            });
        }
        if (!parts.length && !options.includeUnmatched) continue;
        const root = objects[rootId];
        const rootName = objectName(root, lang, rootId);
        for (const part of parts) {
            const channel = objects[parentId(part.mainId)];
            if (channel?.type !== 'channel') continue;
            const label = channelLabel(channel, objectName(channel, lang), rootName);
            if (label) part.label = label;
        }
        const supply = supplyOf.get(rootId);
        const powered = supply ? parts.find((p) => partState(p, 'BATTERY')) : undefined;
        if (supply && powered && !profile?.ignore.some((r) => r.test(supply.slice(rootId.length + 1)))) {
            powered.states.push({
                name: 'BATTERY_VOLTAGE',
                id: supply,
                role: allObjects[supply]?.common?.role,
                required: false,
                indicator: false,
            });
        }
        // Settings no part takes, after the device's functions; only next to them — a device
        // of settings alone is no device to add.
        if (parts.length) {
            const taken = new Set(parts.flatMap((p) => p.states.map((st) => st.id)));
            const settings = (settingsOf.get(rootId) ?? [])
                .filter((id) => !taken.has(id) && !usedValues.has(id))
                .filter((id) => !profile?.ignore.some((r) => r.test(id.slice(rootId.length + 1))))
                .sort()
                .slice(0, MAX_SETTINGS);
            for (const id of settings) {
                usedValues.add(id);
                const st = allObjects[id];
                parts.push({
                    type: 'setting',
                    mainId: id,
                    states: [{ name: 'SET', id, role: st?.common?.role, required: true, indicator: false }],
                    label: objectName(st, lang, id.slice(id.lastIndexOf('.') + 1)),
                    optional: true,
                });
            }
        }
        const { rooms, funcs } = enumsFor(
            enumIndex,
            rootId,
            parts.flatMap((p) => p.states.map((s) => s.id)),
        );
        out.push({
            id: rootId,
            name: rootName,
            objectType: root?.type === 'device' ? 'device' : 'channel',
            rooms,
            funcs,
            parts,
        });
    }
    // In id order, whatever order the roots were detected in.
    return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * A numeric ACTUAL is matched on the bare role `value`: any number below the device will do
 * (zigbee `link_quality`, 0…255, became the actual value of a 0…43200 s countdown). When
 * both states name their range and the ranges differ, the ACTUAL is no feedback of the SET
 * and leaves the part. Only for the bare role: a thermostat's `value.temperature` (-10…50)
 * is its room temperature whatever the setpoint's range (4.5…30) — it was dropped (#1098).
 */
function dropForeignActual(objects: Record<string, DetectObject>, states: DetectedState[]): void {
    const set = states.find((s) => s.name === 'SET');
    const actual = states.find((s) => s.name === 'ACTUAL');
    if (!set || !actual || actual.role !== 'value') return;
    const a = objects[set.id]?.common;
    const b = objects[actual.id]?.common;
    if (a?.type !== 'number' || b?.type !== 'number') return;
    const range = (c: typeof a) =>
        typeof c?.min === 'number' && typeof c?.max === 'number' ? `${c.min}…${c.max}` : null;
    const ra = range(a);
    const rb = range(b);
    if (ra && rb && ra !== rb) states.splice(states.indexOf(actual), 1);
}

/**
 * Status flags of a Homematic device from its maintenance channel (`0.LOW_BAT`, `0.UNREACH`),
 * for a part the channel type adds (a reading the detector never saw has none of its own).
 */
function maintenanceFlags(all: Record<string, DetectObject>, rootId: string): DetectedState[] {
    const out: DetectedState[] = [];
    for (const [slot, names] of [
        ['LOWBAT', ['LOW_BAT', 'LOWBAT']],
        ['UNREACH', ['UNREACH']],
    ] as const) {
        const id = names.map((n) => `${rootId}.0.${n}`).find((k) => all[k]?.type === 'state');
        if (id) out.push({ name: slot, id, role: all[id].common?.role, required: false, indicator: true });
    }
    return out;
}

/**
 * The humidity next to a thermostat's room temperature that carries no role (Homematic
 * HM-CC-VG-1 and HM-CC-RT-DN groups: `1.ACTUAL_HUMIDITY`, %) — the detector's HUMIDITY slot
 * wants one (#1098).
 */
function addThermostatHumidity(all: Record<string, DetectObject>, parts: DetectedPart[]): void {
    for (const part of parts) {
        if (part.type !== 'thermostat' || partState(part, 'HUMIDITY')) continue;
        const set = partState(part, 'SET') ?? partState(part, 'SET_HEATING');
        if (!set) continue;
        const id = `${parentId(set.id)}.ACTUAL_HUMIDITY`;
        const c = all[id]?.common;
        if (all[id]?.type !== 'state' || c?.type !== 'number' || c.unit !== '%') continue;
        part.states.push({ name: 'HUMIDITY', id, role: c.role, required: false, indicator: false });
    }
}

/** Light parts that carry a colour. */
const COLOUR_TYPES = new Set(['rgb', 'rgbSingle', 'rgbwSingle', 'hue', 'cie']);
/** Slots that make a colour part a lamp of its own rather than another way to set its colour. */
const LIGHT_CONTROL_SLOTS = new Set(['ON', 'ON_LIGHT', 'ON_SET', 'ON_ACTUAL', 'DIMMER', 'BRIGHTNESS', 'TEMPERATURE']);

/**
 * The same lamp's colour in a second format (zigbee `hex_color` next to `color_rgb.r/g/b`):
 * the first colour part took switch, brightness and colour temperature, the second has the
 * colour alone — a second colour light that only switched the lamp out of its white mode
 * (#1098, ZB-RGBCW). A colour part with nothing but its colour (and status flags) goes when
 * another colour part of the device has more; so does one without switch, brightness or
 * colour temperature (a zigbee group's `color_hs.hue` + `saturation` next to `color_rgb`
 * with `state` and `brightness`) when another colour part has them.
 */
function dropColourTwins(parts: DetectedPart[]): void {
    const values = (p: DetectedPart) => p.states.filter((s) => !s.indicator).length;
    const controls = (p: DetectedPart) => p.states.some((s) => LIGHT_CONTROL_SLOTS.has(s.name));
    const colour = parts.filter((p) => COLOUR_TYPES.has(p.type));
    const richer = colour.some((p) => values(p) > 1);
    const controlled = colour.some(controls);
    if (!richer && !controlled) return;
    const drop = new Set(colour.filter((p) => (richer && values(p) <= 1) || (controlled && !controls(p))));
    if (drop.size) parts.splice(0, parts.length, ...parts.filter((p) => !drop.has(p)));
}

/**
 * An electricity part is named after what its widget shows: "Leistung" for the power (W),
 * "Spannung" or "Strom" for a voltage or a current alone; only a meter reading stays
 * "Energie" — "Strom" for a power in W read as current (#1098).
 */
function nameElectricity(parts: DetectedPart[]): void {
    for (const p of parts) {
        if (p.type !== 'electricity' || p.kind) continue;
        const values = p.states.filter((s) => !s.indicator);
        if (!values.length) continue;
        if (values.some((s) => s.name === 'ELECTRIC_POWER')) p.kind = 'activePower';
        else if (values.every((s) => s.name === 'VOLTAGE')) p.kind = 'voltage';
        else if (values.every((s) => s.name === 'CURRENT')) p.kind = 'current';
    }
}

/** Slots that are a status flag of the device rather than a value of the part. */
const INDICATOR_SLOTS = new Set(['UNREACH', 'LOWBAT', 'BATTERY', 'MAINTAIN', 'ERROR', 'WORKING']);

/** The parts a profile names outright (see ProfilePart), as far as their main state exists. */
function profileParts(
    all: Record<string, DetectObject>,
    rootId: string,
    profile: ModelProfile,
    rootName: string,
): DetectedPart[] {
    const out: DetectedPart[] = [];
    const instance = rootId.split('.').slice(0, 2).join('.');
    const fill = (v: unknown): unknown =>
        typeof v === 'string'
            ? v
                  .replace(/\{root\}/g, rootId)
                  .replace(/\{instance\}/g, instance)
                  .replace(/\{name\}/g, rootName)
            : v;
    for (const def of profile.parts) {
        const states: DetectedState[] = [];
        Object.entries(def.states).forEach(([name, rel], i) => {
            const id = `${rootId}.${rel}`;
            if (all[id]?.type !== 'state') return;
            states.push({
                name,
                id,
                role: all[id].common?.role,
                required: i === 0,
                indicator: INDICATOR_SLOTS.has(name),
            });
        });
        if (!states[0]?.required) continue;
        out.push({
            type: def.type,
            mainId: states[0].id,
            states,
            ...(def.kind ? { kind: def.kind } : {}),
            ...(def.labelVars ? { labelVars: def.labelVars } : {}),
            ...(def.widget ? { widget: def.widget } : {}),
            ...(def.optional || def.addon ? { optional: true } : {}),
            ...(def.addon ? { addon: true } : {}),
            ...(def.options
                ? { options: Object.fromEntries(Object.entries(def.options).map(([k, v]) => [k, fill(v)])) }
                : {}),
        });
    }
    return out;
}

/** The state found for slot `name` in a part, e.g. `partState(dimmer, 'SET')`. */
export function partState(part: DetectedPart, name: string): DetectedState | undefined {
    return part.states.find((s) => s.name === name);
}
