/**
 * Detected device → Aura widgets, for the "add device" assistant.
 *
 * `suggestWidgets` turns each part `detectDevices` found (dimmer, thermostat, blind …)
 * into a finished widget config: main datapoint plus the option keys the widget reads,
 * filled from the type-detector slots (SET, ACTUAL, ON_SET, TILT_SET …). Measurements a
 * part carries on the side (humidity of a thermostat, power of a socket) go into the
 * header of the main widget, a window contact next to a thermostat becomes its window
 * badge — one device, one tile, wherever the widget can show it (`placement`).
 * The caller picks the mode: `combined` puts everything that fits into the first tile
 * (readings in its header, further switches and sensors in its status row), `separate`
 * makes every part a tile of its own.
 *
 * `buildDeviceInsert` turns the chosen suggestions into what the editor inserts, shaped
 * like a widget preset (`{ widget, groupDefs }`) so it goes through instantiatePreset —
 * which also hands out fresh ids. One tile is inserted as it is, titled with the device
 * name; several become a group with even heights. Battery/reachability badge on the
 * first tile.
 *
 * Pure: no stores, no registry, no i18n. Titles come from the caller (`titleFor`).
 */
import type { WidgetConfig, WidgetLayout, WidgetType } from '../types';
import type { DetectedDevice, DetectedPart, DetectObject } from './deviceDetect';
import { CHANNEL_SLOT, partState } from './deviceDetect';
import { isLogged } from './meterDetect';
import { buildCustomGridFromLayout, hasCustomGridPreset } from './customGridPresets';
import { withOwnChartRow } from './embedCell';
import { detectLockDps, type LockDpEntry } from './lock';
import { buildDpMap, getProfile } from './climateProfiles';
import { defaultLayoutFor, getAvailableLayouts } from './widgetLayouts';

/** `badge`: the window badge (windowDp); `marker`: a value badge on the corner (options.badges). */
export type DevicePlacement = 'tile' | 'header' | 'badge' | 'status' | 'marker';

/** `combined`: one tile carries what fits; `separate`: one tile per part. */
export type DeviceInsertMode = 'combined' | 'separate';

export interface WidgetSuggestion {
    /** Stable within one device: `<partIndex>:<what>`. */
    key: string;
    /** type-detector type of the part it comes from. */
    partType: string;
    /**
     * What the widget shows, for the caller's title lookup: a type-detector type
     * (`dimmer`, `temperature` …) or `slot.<NAME>` for a side measurement (`slot.HUMIDITY`).
     */
    labelKey: string;
    /** Values for placeholders in the label (a phase number: "Leistung L{phase}"). */
    labelVars?: Record<string, string | number>;
    /** Title the user gave the part's channel (Homematic `Kind3`); wins over the labelKey lookup. */
    title?: string;
    /** The model profile marks the part optional: offered, not ticked. */
    optional?: boolean;
    /** An add-on sensor that may not be connected: the dialog ticks it when it reports a plausible value. */
    addon?: boolean;
    /** Selected by default. */
    primary: boolean;
    /**
     * Where it ends up: an own `tile`, a value in the `header` of the first tile
     * (headerItems), the window `badge` of the first tile (windowDp), or an entry of the
     * first tile's `status` row (statusItems; a switch toggles on click).
     */
    placement: DevicePlacement;
    /** The part has no dedicated widget; this is the generic switch/slider/value fallback. */
    fallback: boolean;
    type: WidgetType;
    /**
     * Widget types the same datapoints fit (#1098), the current one included — a wall
     * thermostat as thermostat or as room climate. Absent: no choice.
     */
    alternatives?: WidgetType[];
    /**
     * A recorded reading this tile can show as a history chart below it (#1098): its own
     * value, the thermostat's actual temperature, or a reading of the same part (a plug's
     * power). Set only where the widget has a custom layout to draw it in.
     */
    historyDp?: string;
    /** The user asked for the history chart (the dialog sets it; off by default). */
    history?: boolean;
    datapoint: string;
    layout?: string;
    options: Record<string, unknown>;
    /** Default size in grid cells (the widget's own default size). */
    w: number;
    h: number;
}

// Default sizes, as in the widget registry (defaultW/defaultH). Kept here so this
// module stays free of React components and can be bundled for the adapter.
const SIZE: Partial<Record<WidgetType, [number, number]>> = {
    switch: [8, 4],
    enum: [8, 4],
    aircontrol: [12, 8],
    evcc: [12, 6],
    weather: [10, 5],
    dimmer: [10, 5],
    light: [8, 9],
    shutter: [8, 5],
    thermostat: [10, 6],
    lock: [8, 5],
    value: [8, 4],
    binarysensor: [8, 4],
    windowcontact: [8, 4],
    climate: [10, 6],
    mediaplayer: [14, 6],
    camera: [10, 5],
    slider: [8, 4],
};

/** Layouts that need more room than the widget's default size (device-assist-sizes.mjs). */
const LAYOUT_SIZE: Partial<Record<WidgetType, Partial<Record<WidgetLayout, [number, number]>>>> = {
    // The dial shares its height with the header values and the presets: at 6 rows it was a 70 px ring.
    thermostat: { dial: [10, 9], circle: [10, 7] },
    shutter: { minimal: [8, 6], circle: [8, 6] },
    enum: { circle: [8, 6] },
};

/**
 * Share of a widget's height that grows with the font: measured on the assistant's inserts
 * at font scale 1.3 (tools/tests/device-assist-sizes.mjs), the colour light needed 16 % more,
 * the media player 12 %, the thermostat 3 % — 0.6 × the scale's growth covers all of them.
 */
const FONT_SHARE = 0.6;

/** The grid SIZE is drawn for: 20 px rows and columns, 10 px gap, font scale 1. */
const BASE_GRID = { rowHeight: 20, snapX: 20, gap: 10 };

/** The grid an insert lands on (the layout's settings). */
export interface InsertGrid {
    rowHeight: number;
    gap: number;
    /** Column width; default the row height. */
    snapX?: number;
    fontScale?: number;
}

const basePx = (cells: number, cell: number) => cells * cell + (cells - 1) * BASE_GRID.gap;
const cellsFor = (px: number, cell: number, gap: number) => Math.max(1, Math.ceil((px + gap) / (cell + gap)));

/**
 * A size in SIZE cells, for another grid (#1098): the widgets came out too small on a finer
 * grid (10 px rows: a light got half its height and width) and with a larger font. The size
 * goes to px on the base grid, grows with the font scale and goes back to cells of `grid`.
 */
export function sizeOnGrid(w: number, h: number, grid?: InsertGrid): [number, number] {
    if (!grid) return [w, h];
    const f = grid.fontScale ?? 1;
    const hPx = basePx(h, BASE_GRID.rowHeight) * (1 + Math.max(0, f - 1) * FONT_SHARE);
    const wPx = basePx(w, BASE_GRID.snapX);
    return [cellsFor(wPx, grid.snapX ?? grid.rowHeight, grid.gap), cellsFor(hPx, grid.rowHeight, grid.gap)];
}

/** Side measurements of a part, shown in the header of its main widget. */
const SIDE_SLOTS = ['HUMIDITY', 'ELECTRIC_POWER', 'CONSUMPTION', 'VALVE', 'CO2', 'PM25'] as const;

/**
 * Side measurements offered but not ticked (#1098): a metering plug's current, voltage and
 * frequency, a battery device's level and supply voltage (its status badge shows the level
 * only as a symbol).
 */
const OPTIONAL_SLOTS = ['CURRENT', 'VOLTAGE', 'FREQUENCY', 'BATTERY', 'BATTERY_VOLTAGE'] as const;

/** Header icon per side measurement (Lucide names). */
const SIDE_ICON: Record<string, string> = {
    HUMIDITY: 'Droplets',
    ELECTRIC_POWER: 'Zap',
    CONSUMPTION: 'Gauge',
    VALVE: 'Percent',
    CO2: 'Wind',
    PM25: 'Wind',
    CURRENT: 'Zap',
    VOLTAGE: 'Zap',
    FREQUENCY: 'Activity',
    BATTERY: 'Battery',
    BATTERY_VOLTAGE: 'Battery',
};

/**
 * Most tiles selected by default. Hubs and virtual devices bring dozens of parts (a CCU's
 * 50 virtual channels, a forecast with one reading per day); the rest is listed unticked.
 */
export const MAX_PRESELECTED_TILES = 8;

/** Widest a host tile grows for its header values (grid cells). */
const HOST_MAX_W = 16;

/** Header icon of a reading that came as a part of its own (Lucide names). */
const PART_ICON: Record<string, string> = {
    temperature: 'Thermometer',
    humidity: 'Droplets',
    electricity: 'Zap',
    pressure: 'Gauge',
    illuminance: 'Sun',
    fillLevel: 'Percent',
    flow: 'Waves',
};

/**
 * Which tile carries the others in `combined` mode: the device's main control before a
 * reading — a Shelly plug with its temperature is a switch with a value in its header, a
 * Shelly relay with an add-on temperature/humidity sensor a switch with both in its header.
 */
const HOST_RANK: WidgetType[] = [
    'thermostat',
    'shutter',
    'light',
    'dimmer',
    'lock',
    'mediaplayer',
    'switch',
    'slider',
    'climate',
    'camera',
    'binarysensor',
    'windowcontact',
    'value',
];
const hostRank = (t: WidgetType) => {
    const i = HOST_RANK.indexOf(t);
    return i < 0 ? HOST_RANK.length : i;
};

/** Status-row look per widget that becomes a status entry (Iconify ids). */
const STATUS_ICON: Record<string, [string, string]> = {
    switch: ['mdi:power-plug', 'mdi:power-plug-off'],
    motion: ['mdi:motion-sensor', 'mdi:motion-sensor-off'],
    smoke: ['mdi:smoke-detector-alert', 'mdi:smoke-detector'],
    generic: ['mdi:checkbox-marked-circle', 'mdi:checkbox-blank-circle-outline'],
    windowcontact: ['mdi:window-open-variant', 'mdi:window-closed-variant'],
};

/** Status-row icon of a reading moved into the status row (Iconify ids; the header takes Lucide names). */
const STATUS_VALUE_ICON: Record<string, string> = {
    Droplets: 'mdi:water-percent',
    Zap: 'mdi:flash',
    Gauge: 'mdi:gauge',
    Percent: 'mdi:percent',
    Wind: 'mdi:weather-windy',
    Thermometer: 'mdi:thermometer',
    Sun: 'mdi:white-balance-sunny',
    Waves: 'mdi:waves',
    Activity: 'mdi:sine-wave',
    Battery: 'mdi:battery',
};

/** Widgets that show a window contact as their own badge (windowDp). */
const WINDOW_HOSTS = new Set<WidgetType>(['thermostat', 'climate', 'shutter']);

const BINARY_SENSOR: Record<string, string> = {
    motion: 'motion',
    fireAlarm: 'smoke',
    coAlarm: 'smoke',
    floodAlarm: 'flood',
    contact: 'generic',
    buttonSensor: 'generic',
    /** Floor heating valve output (deviceProfiles.ts): open/closed, not switchable. */
    valve: 'generic',
};

const LIGHT_TYPES = new Set(['ct', 'hue', 'rgb', 'rgbSingle', 'rgbwSingle', 'cie']);

type Objects = Record<string, DetectObject>;

function unitOf(objects: Objects, id: string | undefined): string | undefined {
    const u = id ? objects[id]?.common?.unit : undefined;
    return typeof u === 'string' && u ? u : undefined;
}

function suggestion(
    part: DetectedPart,
    index: number,
    what: string,
    type: WidgetType,
    datapoint: string,
    options: Record<string, unknown>,
    extra: Partial<WidgetSuggestion> = {},
): WidgetSuggestion {
    const [w, h] = SIZE[type] ?? [8, 4];
    // Drop empty option values, so the config carries only what was found.
    const clean: Record<string, unknown> = {};
    // A model profile's widget options (min/max of a 0-255 brightness) go on the main widget.
    const merged = what === 'main' && part.options ? { ...options, ...part.options } : options;
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== '') clean[k] = v;
    return {
        key: `${index}:${what}`,
        partType: part.type,
        labelKey: part.kind ?? part.type,
        ...(part.labelVars ? { labelVars: part.labelVars } : {}),
        ...(what === 'main' && part.label ? { title: part.label } : {}),
        primary: !part.optional,
        ...(part.optional ? { optional: true } : {}),
        ...(part.addon ? { addon: true } : {}),
        placement: 'tile',
        fallback: false,
        type,
        datapoint,
        options: clean,
        w,
        h,
        ...extra,
    };
}

/** `common.states` as enum entries (`{ value, label }`), in the object's order. */
function stateEntries(objects: Objects, id: string | undefined): Array<{ value: string; label: string }> {
    const states = id ? objects[id]?.common?.states : undefined;
    if (!states) return [];
    if (typeof states === 'string')
        return states
            .split(';')
            .map((pair) => pair.split(':'))
            .filter((kv) => kv.length >= 2 && kv[0] !== '')
            .map(([value, ...label]) => ({ value, label: label.join(':') }));
    if (Array.isArray(states)) return states.map((label, i) => ({ value: String(i), label: String(label) }));
    if (typeof states === 'object')
        return Object.entries(states as Record<string, unknown>).map(([value, label]) => ({
            value,
            label: String(label),
        }));
    return [];
}

/** min/max of a number state, for a slider; nothing where the object names none. */
function rangeOf(objects: Objects, id: string | undefined): Record<string, number> {
    const c = id ? objects[id]?.common : undefined;
    const out: Record<string, number> = {};
    if (typeof c?.min === 'number') out.min = c.min;
    if (typeof c?.max === 'number' && c.max < 1e9) out.max = c.max;
    return out;
}

/** A state with named values: the enum widget, its entries from common.states; read-only shows only. */
function enumSuggestion(objects: Objects, part: DetectedPart, index: number, id: string): WidgetSuggestion {
    const writable = objects[id]?.common?.write !== false;
    return suggestion(part, index, 'main', 'enum', id, {
        entries: stateEntries(objects, id),
        ...(writable ? {} : { showSelect: false }),
    });
}

/** Generic widget for a part without a dedicated one: writable boolean → switch, writable number → slider, else value. */
function fallbackFor(objects: Objects, part: DetectedPart, index: number): WidgetSuggestion {
    const main = objects[part.mainId]?.common;
    const unit = unitOf(objects, part.mainId);
    if (main?.write && main.type === 'boolean')
        return suggestion(part, index, 'main', 'switch', part.mainId, {}, { fallback: true });
    if (main?.write && main.type === 'number' && stateEntries(objects, part.mainId).length > 1)
        return { ...enumSuggestion(objects, part, index, part.mainId), fallback: true };
    if (main?.write && main.type === 'number')
        return suggestion(
            part,
            index,
            'main',
            'slider',
            part.mainId,
            { unit, ...rangeOf(objects, part.mainId) },
            { fallback: true },
        );
    return suggestion(part, index, 'main', 'value', part.mainId, { unit }, { fallback: true });
}

function lightOptions(part: DetectedPart): { datapoint: string; options: Record<string, unknown> } {
    const id = (n: string) => partState(part, n)?.id;
    const brightness = id('DIMMER') ?? id('BRIGHTNESS');
    const colorMode =
        part.type === 'hue' ? 'hsv' : part.type === 'rgb' ? 'rgb' : part.type === 'rgbSingle' ? 'hex' : 'none';
    return {
        datapoint: brightness ?? id('ON') ?? part.mainId,
        options: {
            switchDp: id('ON'),
            brightnessDp: brightness,
            temperatureDp: id('TEMPERATURE'),
            effectDp: id('EFFECT'),
            colorMode,
            hueDp: part.type === 'hue' ? id('HUE') : undefined,
            saturationDp: part.type === 'hue' ? id('SATURATION') : undefined,
            rDp: part.type === 'rgb' ? id('RED') : undefined,
            gDp: part.type === 'rgb' ? id('GREEN') : undefined,
            bDp: part.type === 'rgb' ? id('BLUE') : undefined,
            colorHexDp: part.type === 'rgbSingle' ? id('RGB') : undefined,
        },
    };
}

/** Lock: reuse the lock widget's own detection (presets for Matter, HmIP, Nuki …). */
function lockSuggestion(objects: Objects, device: DetectedDevice, part: DetectedPart, index: number): WidgetSuggestion {
    const set = partState(part, 'SET')?.id ?? part.mainId;
    const entries: LockDpEntry[] = Object.values(objects)
        .filter((o) => o?.type === 'state' && o._id.startsWith(`${device.id}.`))
        .map((o) => ({
            id: o._id,
            role: o.common?.role,
            type: o.common?.type,
            write: o.common?.write as boolean | undefined,
        }));
    const found = detectLockDps(set, entries);
    const { datapoint, ...options } = found;
    return suggestion(part, index, 'main', 'lock', datapoint ?? set, options);
}

/** The widget type the user picked for a suggestion (by its key), if any. */
export type WidgetTypeChoice = (key: string) => WidgetType | undefined;

function partSuggestions(
    objects: Objects,
    device: DetectedDevice,
    part: DetectedPart,
    index: number,
    typeFor?: WidgetTypeChoice,
): WidgetSuggestion[] {
    const id = (n: string) => partState(part, n)?.id;
    const t = part.type;
    const out: WidgetSuggestion[] = [];

    if (part.widget) {
        // A model profile picks the widget (weather, evcc): it reads its options, no datapoint.
        out.push(suggestion(part, index, 'main', part.widget as WidgetType, '', {}));
    } else if (part.climateProfile) {
        const cp = getProfile(part.climateProfile);
        const root = device.id;
        out.push(
            suggestion(part, index, 'main', 'aircontrol', '', {
                deviceType: part.climateProfile,
                deviceName: device.name,
                ...(cp ? buildDpMap(cp, root) : {}),
                ...(cp && !cp.tempRangeFromDatapoint
                    ? { tempMin: cp.tempRange.min, tempMax: cp.tempRange.max, tempStep: cp.tempRange.step }
                    : {}),
            }),
        );
    } else if (t === 'enum') {
        out.push(enumSuggestion(objects, part, index, part.mainId));
    } else if (t === 'light') {
        out.push(suggestion(part, index, 'main', 'switch', id('SET')!, { statusDp: id('ON_ACTUAL') }));
    } else if (t === 'socket') {
        out.push(suggestion(part, index, 'main', 'switch', id('SET')!, { statusDp: id('ACTUAL') }));
    } else if (t === 'dimmer') {
        out.push(suggestion(part, index, 'main', 'dimmer', id('SET')!, { switchDp: id('ON_SET') }));
    } else if (LIGHT_TYPES.has(t)) {
        const { datapoint, options } = lightOptions(part);
        out.push(suggestion(part, index, 'main', 'light', datapoint, options));
    } else if (t === 'thermostat') {
        const set = id('SET') ?? id('SET_HEATING');
        if (set) {
            const actual = id('ACTUAL');
            // With a reading, the same datapoints make a room climate tile with an adjustable
            // setpoint (#1098): temperature and humidity in front, the target behind +/-.
            const alternatives: WidgetType[] | undefined = actual ? ['thermostat', 'climate'] : undefined;
            if (actual && typeFor?.(`${index}:main`) === 'climate') {
                out.push(
                    suggestion(
                        part,
                        index,
                        'main',
                        'climate',
                        actual,
                        {
                            targetDatapoint: set,
                            targetControl: true,
                            humidityDatapoint: id('HUMIDITY'),
                            unit: unitOf(objects, actual),
                        },
                        { alternatives },
                    ),
                );
            } else {
                out.push(
                    suggestion(part, index, 'main', 'thermostat', set, { actualDatapoint: actual }, { alternatives }),
                );
            }
        } else out.push(fallbackFor(objects, part, index));
    } else if (t === 'blind') {
        const set = id('SET')!;
        const actual = id('ACTUAL');
        out.push(
            suggestion(part, index, 'main', 'shutter', set, {
                actualPositionDp: actual && actual !== set ? actual : undefined,
                stopDp: id('STOP'),
                tiltDp: id('TILT_SET'),
                actualTiltDp: id('TILT_ACTUAL'),
                directionDp: id('DIRECTION'),
            }),
        );
    } else if (t === 'lock') {
        out.push(lockSuggestion(objects, device, part, index));
    } else if (t === 'window' || t === 'door') {
        const actual = id('ACTUAL')!;
        const preset = objects[actual]?.common?.type === 'boolean' ? 'boolean' : 'hmip';
        out.push(suggestion(part, index, 'main', 'windowcontact', actual, { statePreset: preset }));
    } else if (t === 'windowTilt') {
        out.push(suggestion(part, index, 'main', 'windowcontact', id('ACTUAL')!, { statePreset: 'hmip' }));
    } else if (t in BINARY_SENSOR) {
        out.push(
            suggestion(part, index, 'main', 'binarysensor', part.mainId, {
                sensorType: BINARY_SENSOR[t],
            }),
        );
    } else if (t === 'temperature') {
        const actual = id('ACTUAL')!;
        const second = id('SECOND');
        // Temperature with humidity (SECOND) is a room climate: the climate widget shows both.
        // A pressure part of the same device joins it in mergeClimate().
        if (second) {
            out.push(
                suggestion(part, index, 'main', 'climate', actual, {
                    humidityDatapoint: second,
                    unit: unitOf(objects, actual),
                }),
            );
        } else out.push(suggestion(part, index, 'main', 'value', actual, { unit: unitOf(objects, actual) }));
    } else if (t === 'humidity' || t === 'illuminance' || t === 'fillLevel' || t === 'flow' || t === 'pressure') {
        out.push(suggestion(part, index, 'main', 'value', part.mainId, { unit: unitOf(objects, part.mainId) }));
    } else if (t === 'percentage' || t === 'slider' || t === 'volume' || t === 'volumeGroup') {
        const set = id('SET')!;
        // A number with named values (operating mode, input, quick select) is a choice, not a range.
        if (stateEntries(objects, set).length > 1) out.push(enumSuggestion(objects, part, index, set));
        else
            out.push(
                suggestion(part, index, 'main', 'slider', set, {
                    unit: unitOf(objects, set),
                    ...rangeOf(objects, set),
                }),
            );
    } else if (t === 'media') {
        out.push(
            suggestion(part, index, 'main', 'mediaplayer', id('STATE')!, {
                playStateDp: id('STATE'),
                playDp: id('PLAY'),
                pauseDp: id('PAUSE'),
                stopDp: id('STOP'),
                nextDp: id('NEXT'),
                prevDp: id('PREV'),
                shuffleDp: id('SHUFFLE'),
                repeatDp: id('REPEAT'),
                artistDp: id('ARTIST'),
                albumDp: id('ALBUM'),
                titleDp: id('TITLE'),
                coverDp: id('COVER'),
                mediaLengthDp: id('DURATION'),
                mediaProgressDp: id('ELAPSED'),
                volumeDp: id('VOLUME'),
                muteDp: id('MUTE'),
            }),
        );
    } else if (t === 'camera') {
        out.push(
            suggestion(part, index, 'main', 'camera', '', {
                streamUrlMode: 'datapoint',
                streamUrlDp: id('URL'),
            }),
        );
    } else if (t === 'setting') {
        // A run time or a value with named choices (deviceDetect isSetting): choices → enum,
        // a number → slider; both generic, so the status row takes them.
        const id = part.mainId;
        out.push(
            stateEntries(objects, id).length > 1
                ? { ...enumSuggestion(objects, part, index, id), fallback: true }
                : suggestion(
                      part,
                      index,
                      'main',
                      'slider',
                      id,
                      { unit: unitOf(objects, id), ...rangeOf(objects, id) },
                      {
                          fallback: true,
                      },
                  ),
        );
    } else if (t === 'electricity') {
        const power = id('ELECTRIC_POWER') ?? id('CONSUMPTION') ?? part.mainId;
        out.push(suggestion(part, index, 'main', 'value', power, { unit: unitOf(objects, power) }));
    } else {
        out.push(fallbackFor(objects, part, index));
    }

    // Side measurements: a value in the main widget's header. Skip what the main widget shows already.
    const shown = new Set<string>();
    for (const s of out) {
        shown.add(s.datapoint);
        for (const v of Object.values(s.options)) if (typeof v === 'string') shown.add(v);
    }
    for (const slot of SIDE_SLOTS) {
        const sid = id(slot);
        if (!sid || shown.has(sid)) continue;
        out.push(
            suggestion(
                part,
                index,
                slot,
                'value',
                sid,
                { unit: unitOf(objects, sid) },
                { labelKey: `slot.${slot}`, placement: 'header' },
            ),
        );
    }
    const unticked = { primary: false, optional: true };
    for (const slot of OPTIONAL_SLOTS) {
        const sid = id(slot);
        if (!sid || shown.has(sid)) continue;
        out.push(
            suggestion(
                part,
                index,
                slot,
                'value',
                sid,
                { unit: unitOf(objects, sid) },
                { labelKey: `slot.${slot}`, labelVars: undefined, placement: 'header', ...unticked },
            ),
        );
    }
    // The further virtual channels of a Homematic relay: a switch each, showing its own state.
    for (const st of part.states) {
        if (!st.name.startsWith(CHANNEL_SLOT)) continue;
        const labelVars = { channel: st.name.slice(CHANNEL_SLOT.length) };
        out.push(
            suggestion(part, index, st.name, 'switch', st.id, {}, { labelKey: 'slot.CHANNEL', labelVars, ...unticked }),
        );
    }
    return out;
}

/** Aqara & co.: the detector reports pressure as a part of its own — fold it into the climate widget. */
function mergeClimate(list: WidgetSuggestion[]): WidgetSuggestion[] {
    const climate = list.find((s) => s.type === 'climate');
    const pressure = list.find((s) => s.partType === 'pressure' && s.labelKey === 'pressure');
    if (!climate || !pressure || climate.options.pressureDatapoint) return list;
    climate.options.pressureDatapoint = pressure.datapoint;
    return list.filter((s) => s !== pressure);
}

/**
 * `separate`: every suggestion a tile. `combined`: the main control hosts the rest — a
 * window contact next to a thermostat, climate or shutter becomes its badge, readings go
 * into its header, further switches and sensors into its status row; what cannot be shown
 * there (a second dimmer, a volume slider) stays a tile and the device becomes a group.
 * Header values need a tile to sit in — without one they stay tiles of their own.
 */
/** A climate suggestion as plain readings: temperature, humidity and pressure, each a value. */
function climateValues(s: WidgetSuggestion): WidgetSuggestion[] {
    const value = (key: string, datapoint: unknown, extra: Partial<WidgetSuggestion>): WidgetSuggestion[] =>
        typeof datapoint === 'string' && datapoint
            ? [
                  {
                      ...s,
                      key: `${s.key}:${key}`,
                      type: 'value',
                      datapoint,
                      title: undefined,
                      alternatives: undefined,
                      ...extra,
                  },
              ]
            : [];
    return [
        ...value('t', s.datapoint, { options: s.options.unit ? { unit: s.options.unit } : {} }),
        ...value('h', s.options.humidityDatapoint, { labelKey: 'slot.HUMIDITY', options: { unit: '%' } }),
        ...value('p', s.options.pressureDatapoint, { partType: 'pressure', labelKey: 'pressure', options: {} }),
    ];
}

function placeOnHost(list: WidgetSuggestion[], mode: DeviceInsertMode): WidgetSuggestion[] {
    if (mode === 'separate') {
        for (const s of list) s.placement = 'tile';
    } else {
        // A trigger button hosts nothing; an unticked tile only when nothing is ticked.
        const candidates = list.filter((s) => s.placement === 'tile' && !isTrigger(s));
        const ticked = candidates.filter((s) => s.primary);
        const tiles = ticked.length ? ticked : candidates;
        const host = tiles.reduce<WidgetSuggestion | undefined>(
            (best, s) => (!best || hostRank(s.type) < hostRank(best.type) ? s : best),
            undefined,
        );
        if (host) {
            // A climate reading under another host: its values go into the header.
            list = list.flatMap((s) =>
                s !== host && s.placement === 'tile' && s.type === 'climate' ? climateValues(s) : [s],
            );
            // The host first: buildDeviceInsert hangs everything on the first tile.
            list.splice(list.indexOf(host), 1);
            list.unshift(host);
            let badge = false;
            for (const s of list) {
                if (s === host || s.placement !== 'tile' || isTrigger(s)) continue;
                if (s.type === 'windowcontact' && WINDOW_HOSTS.has(host.type) && !badge) {
                    s.placement = 'badge';
                    badge = true;
                } else if (s.type === 'value') s.placement = 'header';
                else if (s.type === 'switch' || s.type === 'binarysensor' || s.type === 'windowcontact' || settable(s))
                    s.placement = 'status';
            }
        }
    }
    if (!list.some((s) => s.placement === 'tile')) {
        for (const s of list) s.placement = 'tile';
    }
    let tileCount = 0;
    for (const s of list) {
        if (s.placement === 'tile' && s.primary && ++tileCount > MAX_PRESELECTED_TILES) s.primary = false;
    }
    return list;
}

/**
 * The mode a device starts in: several equal controls (two relays, three dimmers) are
 * separate tiles — one switch in another's status row is not what a two-gang actuator
 * is; everything else is combined into one tile.
 */
export function defaultInsertMode(device: DetectedDevice, objects: Objects): DeviceInsertMode {
    // Settings (countdown, choices) are no control of their own: two Shelly timers made every
    // plug a group.
    // A remote's trigger buttons (single/double/hold) are no relays either, nor are the further
    // virtual channels of one relay.
    const all = suggestWidgets(device, objects, 'separate').filter(
        (s) => s.partType !== 'setting' && !isTrigger(s) && s.labelKey !== 'slot.CHANNEL',
    );
    const controls = all.filter((s) => s.type !== 'value' && s.type !== 'binarysensor' && s.type !== 'windowcontact');
    // A device of sensors only (six floor heating valves) counts its sensors instead.
    const types = (controls.length ? controls : all.filter((s) => s.type === 'binarysensor')).map((s) => s.type);
    return new Set(types).size < types.length ? 'separate' : 'combined';
}

/**
 * All widgets the assistant offers for one device; in `combined` mode the host first.
 * Without a mode, the device's default (defaultInsertMode). `typeFor` swaps a suggestion
 * for one of its `alternatives` — before placement, as the type decides the host.
 */
export function suggestWidgets(
    device: DetectedDevice,
    objects: Objects,
    mode?: DeviceInsertMode,
    typeFor?: WidgetTypeChoice,
): WidgetSuggestion[] {
    let list = device.parts.flatMap((part, i) => partSuggestions(objects, device, part, i, typeFor));
    // A setting another widget writes already (the lock's LOCK_TARGET_LEVEL) is no extra entry.
    const used = new Set<string>();
    for (const s of list) {
        if (s.partType === 'setting') continue;
        used.add(s.datapoint);
        for (const v of Object.values(s.options)) if (typeof v === 'string') used.add(v);
    }
    list = list.filter((s) => s.partType !== 'setting' || !used.has(s.datapoint));
    // Every part of a device carries its battery: offered once.
    const offered = new Set<string>();
    list = list.filter((s) => {
        if (!s.optional || !s.labelKey.startsWith('slot.')) return true;
        if (
            offered.has(s.datapoint) ||
            list.some((o) => o.datapoint === s.datapoint && !o.labelKey.startsWith('slot.'))
        )
            return false;
        offered.add(s.datapoint);
        return true;
    });
    return withHistoryDps(placeOnHost(mergeClimate(list), mode ?? defaultInsertMode(device, objects)), objects);
}

/**
 * Marks every suggestion that could carry a history chart (#1098) with the reading to
 * draw: a logged number, first its own value (a value or climate tile), then the
 * thermostat's actual temperature, then readings of the same part — a plug's power.
 */
function withHistoryDps(list: WidgetSuggestion[], objects: Objects): WidgetSuggestion[] {
    const recorded = (id: unknown): id is string =>
        typeof id === 'string' && !!id && objects[id]?.common?.type === 'number' && isLogged(objects[id]);
    const partOf = (s: WidgetSuggestion) => s.key.split(':')[0];
    for (const s of list) {
        if (!hasCustomGridPreset(s.type, (s.layout as WidgetConfig['layout']) ?? 'default')) continue;
        const candidates = [
            s.type === 'value' || s.type === 'climate' ? s.datapoint : undefined,
            s.options.actualDatapoint,
            // Not the unticked ones: a contact's battery level is no history of the contact.
            ...list
                .filter((o) => o !== s && o.type === 'value' && !o.optional && partOf(o) === partOf(s))
                .map((o) => o.datapoint),
        ];
        const hit = candidates.find(recorded);
        if (hit) s.historyDp = hit;
    }
    return list;
}

/** The layout a suggestion is drawn in: the chosen one, else what the widget falls back to. */
export function suggestionLayout(s: WidgetSuggestion): WidgetLayout {
    return (s.layout as WidgetLayout | undefined) ?? defaultLayoutFor(s.type);
}

/**
 * The layouts the user may pick for a suggestion: all of the widget's own except `custom`,
 * which is a grid to be built in the editor, not a finished look.
 */
export function layoutChoices(s: WidgetSuggestion): WidgetLayout[] {
    return getAvailableLayouts(s.type).filter((l) => l !== 'custom');
}

/**
 * The suggestions with the user's layouts where they picked one; a layout the widget does
 * not have (or its default one) leaves the suggestion as it is. New objects.
 */
export function applyLayouts(
    list: WidgetSuggestion[],
    chosenLayout: (s: WidgetSuggestion) => WidgetLayout | undefined,
): WidgetSuggestion[] {
    return list.map((s) => {
        const layout = chosenLayout(s);
        if (!layout || layout === suggestionLayout(s) || !layoutChoices(s).includes(layout)) return s;
        const [w, h] = LAYOUT_SIZE[s.type]?.[layout] ?? [s.w, s.h];
        return { ...s, layout, w: Math.max(s.w, w), h: Math.max(s.h, h) };
    });
}

/** Can the history chart be drawn below this tile? It needs the layout as a custom grid. */
export function historyFits(s: WidgetSuggestion): boolean {
    return !!s.historyDp && hasCustomGridPreset(s.type, suggestionLayout(s));
}

/** The suggestions with the user's history choice applied (#1098); new objects. */
export function applyHistory(
    list: WidgetSuggestion[],
    chosen: (s: WidgetSuggestion) => boolean | undefined,
): WidgetSuggestion[] {
    return list.map((s) => (historyFits(s) && chosen(s) ? { ...s, history: true } : s));
}

/** Rows a history chart adds below a tile, on the base grid. */
const HISTORY_ROWS = 5;

/**
 * A momentary switch (a remote's single/double/hold flag written from the dashboard): the
 * status row only toggles, so it stays a tile of its own and never hosts the others.
 */
function isTrigger(s: WidgetSuggestion): boolean {
    return s.type === 'switch' && s.options.momentary === true;
}

/**
 * A writable number or choice with no widget of its own (the generic slider or enum): it
 * fits the status row as an entry that opens a number field or the choices on a click.
 */
function settable(s: WidgetSuggestion): boolean {
    return s.fallback && (s.type === 'slider' || (s.type === 'enum' && s.options.showSelect !== false));
}

/**
 * Where the user may move a suggestion (#1098): its own tile always; a reading also into
 * the header or the status row of the first tile, a switch or sensor into the status row, a
 * window contact also onto the window badge — when the device has a widget that shows one.
 * A reading can also become a badge on the corner of the first tile (`marker`); a writable
 * number or choice without a widget of its own an entry of the status row.
 * Everything else (a dimmer, a slider) can only be a tile.
 */
export function placementChoices(s: WidgetSuggestion, list: WidgetSuggestion[]): DevicePlacement[] {
    if (isTrigger(s)) return ['tile'];
    if (settable(s)) return ['tile', 'status'];
    if (s.type === 'value') return ['tile', 'header', 'status', 'marker'];
    if (s.type === 'switch' || s.type === 'binarysensor') return ['tile', 'status'];
    if (s.type === 'windowcontact')
        return list.some((o) => o !== s && WINDOW_HOSTS.has(o.type)) ? ['tile', 'status', 'badge'] : ['tile', 'status'];
    return ['tile'];
}

/**
 * The suggestions with the user's placements where they made one; a placement the
 * suggestion cannot take keeps the assistant's. New objects — the list is not changed.
 */
export function applyPlacements(
    list: WidgetSuggestion[],
    chosenPlacement: (s: WidgetSuggestion) => DevicePlacement | undefined,
): WidgetSuggestion[] {
    return list.map((s) => {
        const p = chosenPlacement(s);
        return p && p !== s.placement && placementChoices(s, list).includes(p) ? { ...s, placement: p } : s;
    });
}

/** Battery and reachability of a device, as the common badge options every widget reads. */
export function deviceStatusOptions(device: DetectedDevice): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const part of device.parts) {
        const unreach = partState(part, 'UNREACH');
        if (unreach && !out.unreachDp) {
            out.unreachDp = unreach.id;
            // `alive`, `available`, `online` (a profile names them UNREACH): true = reachable.
            const name = unreach.id.slice(unreach.id.lastIndexOf('.') + 1).toLowerCase();
            if (
                /^indicator\.(reachable|available)$/.test(unreach.role ?? '') ||
                ['alive', 'available', 'online', 'reachable', 'connected'].includes(name)
            )
                out.reachMode = 'available';
        }
        const lowbat = partState(part, 'LOWBAT')?.id;
        if (lowbat && !out.batteryDp) out.batteryDp = lowbat;
    }
    if (!out.batteryDp) {
        for (const part of device.parts) {
            const pct = partState(part, 'BATTERY')?.id;
            if (pct) {
                out.batteryDp = pct;
                out.batteryMode = 'percent';
                break;
            }
        }
    }
    return out;
}

export interface BuildDeviceInsertOptions {
    /** Several tiles side by side (`row`, default) or one below the other (`column`). */
    orientation?: 'row' | 'column';
    /** Title of the single tile or the group; default the device name. */
    title?: string;
    /** Title of a tile inside a group, e.g. a translated `labelKey`. Default: the labelKey; repeated titles get numbered. */
    titleFor?: (s: WidgetSuggestion) => string;
    /** The grid of the target layout: sizes are converted to it (sizeOnGrid). Default: the base grid. */
    grid?: InsertGrid;
}

/**
 * The chosen suggestions split into tiles and what goes onto the first tile. With no tile
 * ticked (the host was unticked) the first chosen one becomes the tile and the rest keep
 * their places on it — a 3EM with every value in the header was 15 loose tiles (#1098).
 */
export function insertTiles(chosen: WidgetSuggestion[]): { tiles: WidgetSuggestion[]; extras: WidgetSuggestion[] } {
    const tiles = chosen.filter((s) => s.placement === 'tile');
    if (tiles.length || !chosen.length) return { tiles, extras: chosen.filter((s) => s.placement !== 'tile') };
    const [first, ...rest] = chosen;
    return { tiles: [{ ...first, placement: 'tile' }], extras: rest };
}

/** What the chosen suggestions turn into: one widget, or a group of several. */
export function insertShape(chosen: WidgetSuggestion[]): 'single' | 'group' | 'none' {
    const n = insertTiles(chosen).tiles.length;
    return n === 0 ? 'none' : n === 1 ? 'single' : 'group';
}

/** Tiles side by side before a group starts a new row: 15 in one row ran far off the screen. */
const MAX_ROW_TILES = 4;

/**
 * The chosen suggestions as the editor inserts them, shaped like a widget preset.
 * Ids are placeholders — insert it through instantiatePreset, which replaces them.
 */
export function buildDeviceInsert(
    device: DetectedDevice,
    chosen: WidgetSuggestion[],
    opts: BuildDeviceInsertOptions = {},
): { widget: WidgetConfig; groupDefs: Record<string, WidgetConfig[]> } {
    const split = insertTiles(chosen);
    // A history chart below a tile needs rows of its own.
    let tiles = split.tiles.map((s) => (s.history && s.historyDp ? { ...s, h: s.h + HISTORY_ROWS } : s));
    const extras = split.extras;
    const title = opts.title ?? device.name;

    // The first tile carries the device's status badges, header values and window badge.
    const hostOptions: Record<string, unknown> = { ...tiles[0].options, ...deviceStatusOptions(device) };
    const header = extras.filter((s) => s.placement === 'header');
    // Header values share the title row: two cells more per value, so the title and all values fit
    // (measured on a real flush switch: at the default 8 cells, title and power left no room for energy).
    if (header.length) tiles[0] = { ...tiles[0], w: Math.min(tiles[0].w + 2 * header.length, HOST_MAX_W) };
    if (header.length) {
        hostOptions.headerItems = header.map((s, i) => {
            const item: Record<string, unknown> = {
                id: `dev-hdr-${i}`,
                source: 'dp',
                slot: 'r1-right',
                dp: s.datapoint,
            };
            if (typeof s.options.unit === 'string') item.unit = s.options.unit;
            const slot = s.labelKey.startsWith('slot.') ? s.labelKey.slice(5) : '';
            const icon = SIDE_ICON[slot] ?? PART_ICON[s.partType];
            if (icon) item.icon = icon;
            return item;
        });
    }
    // One window badge, and only on a widget that shows one; a second contact, or one the
    // user moved above another first tile, goes into the status row instead.
    const badge = WINDOW_HOSTS.has(tiles[0].type) ? extras.find((s) => s.placement === 'badge') : undefined;
    if (badge) hostOptions.windowDp = badge.datapoint;
    const status = extras.filter((s) => s.placement === 'status' || (s.placement === 'badge' && s !== badge));
    if (status.length) {
        hostOptions.statusItems = status.map((s, i) => {
            const label = s.title || opts.titleFor?.(s) || s.labelKey;
            if (s.type === 'value') {
                // A reading: its value as text, with the icon it would have in the header.
                const slot = s.labelKey.startsWith('slot.') ? s.labelKey.slice(5) : '';
                const icon = STATUS_VALUE_ICON[SIDE_ICON[slot] ?? PART_ICON[s.partType] ?? ''];
                const item: Record<string, unknown> = {
                    id: `dev-st-${i}`,
                    dp: s.datapoint,
                    display: 'value',
                    label,
                    labelInactive: label,
                };
                if (typeof s.options.unit === 'string') item.unit = s.options.unit;
                if (icon) item.icon = icon;
                return item;
            }
            if (settable(s)) {
                // Shows the value; a click opens a number field (slider) or the choices (enum).
                const item: Record<string, unknown> = {
                    id: `dev-st-${i}`,
                    dp: s.datapoint,
                    display: 'value',
                    label,
                    labelInactive: label,
                    icon: s.type === 'slider' ? 'mdi:tune-variant' : 'mdi:format-list-bulleted',
                };
                if (s.type === 'slider') {
                    item.action = 'set';
                    if (typeof s.options.unit === 'string') item.unit = s.options.unit;
                    if (typeof s.options.min === 'number') item.min = s.options.min;
                    if (typeof s.options.max === 'number') item.max = s.options.max;
                } else {
                    item.action = 'select';
                    const entries = Array.isArray(s.options.entries)
                        ? (s.options.entries as Array<{ value: string; label: string }>)
                        : [];
                    // From common.states already; a text with ';' or ':' would break the
                    // short form — then the entry reads common.states itself.
                    if (entries.length && entries.every((e) => !/[;:]/.test(`${e.value}${e.label}`)))
                        item.states = entries.map((e) => `${e.value}:${e.label}`).join(';');
                }
                return item;
            }
            const look = s.type === 'binarysensor' ? String(s.options.sensorType ?? 'generic') : (s.type as string);
            const [icon, iconInactive] = STATUS_ICON[look] ?? STATUS_ICON.generic;
            const item: Record<string, unknown> = {
                id: `dev-st-${i}`,
                dp: s.datapoint,
                icon,
                iconInactive,
                label,
                labelInactive: label,
            };
            if (s.type === 'switch') {
                // Shown from the actual value where the device has one, written to the switch.
                const actual = s.options.statusDp;
                if (typeof actual === 'string' && actual) {
                    item.dp = actual;
                    item.writeDp = s.datapoint;
                }
                item.action = 'toggle';
            }
            // HmIP window states: 0 closed, 1 tilted, 2 open.
            if (s.type === 'windowcontact' && s.options.statePreset === 'hmip') item.activeValues = '1,2';
            return item;
        });
    }

    // Readings as badges on the corner of the first tile: the value with its unit.
    const markers = extras.filter((s) => s.placement === 'marker');
    if (markers.length) {
        hostOptions.badges = markers.map((s, i) => {
            const slot = s.labelKey.startsWith('slot.') ? s.labelKey.slice(5) : '';
            const icon = STATUS_VALUE_ICON[SIDE_ICON[slot] ?? PART_ICON[s.partType] ?? ''];
            const unit = typeof s.options.unit === 'string' && s.options.unit ? ` ${s.options.unit}` : '';
            const badge: Record<string, unknown> = {
                id: `dev-bdg-${i}`,
                style: 'label',
                corner: 'top-right',
                label: `{${s.datapoint}}${unit}`,
                visibility: 'always',
            };
            if (icon) badge.icon = icon;
            return badge;
        });
    }

    // Sizes in cells of the target grid.
    if (opts.grid) {
        tiles = tiles.map((s) => {
            const [w, h] = sizeOnGrid(s.w, s.h, opts.grid);
            return { ...s, w, h };
        });
    }

    const toWidget = (s: WidgetSuggestion, i: number, gridPos: WidgetConfig['gridPos'], t: string): WidgetConfig => {
        const w: WidgetConfig = {
            id: `dev-child-${i}`,
            type: s.type,
            title: t,
            datapoint: s.datapoint,
            gridPos,
            options: i === 0 ? hostOptions : { ...s.options },
        };
        if (s.layout) w.layout = s.layout as WidgetConfig['layout'];
        // A trigger button carries its part's name ("Doppelt"), not AN/AUS.
        if (isTrigger(s) && s.options.controlMode === 'button' && !s.options.onText) {
            const text = opts.titleFor?.(s) || t;
            w.options = { ...w.options, onText: text, offText: text };
        }
        // History chart (#1098): the widget's own layout as a custom grid, the chart below it.
        if (s.history && s.historyDp) {
            const grid = buildCustomGridFromLayout({ type: w.type, options: w.options }, w.layout ?? 'default');
            if (grid) {
                w.layout = 'custom';
                w.options = {
                    ...w.options,
                    customGrid: withOwnChartRow(grid, s.historyDp !== w.datapoint ? { chartDp: s.historyDp } : {}),
                };
            }
        }
        return w;
    };

    if (tiles.length === 1) {
        const s = tiles[0];
        const widget = toWidget(s, 0, { x: 0, y: 0, w: s.w, h: s.h }, title);
        widget.id = 'dev-widget';
        return { widget, groupDefs: {} };
    }

    // Child titles; the same one twice (two relays) gets numbered: "Steckdose 1", "Steckdose 2".
    const raw = tiles.map((s) => s.title || opts.titleFor?.(s) || s.labelKey);
    const seen = new Map<string, number>();
    const childTitles = raw.map((r) => {
        if (raw.filter((x) => x === r).length < 2) return r;
        const n = (seen.get(r) ?? 0) + 1;
        seen.set(r, n);
        return `${r} ${n}`;
    });

    // Several tiles: even heights in a row, even widths in a column, so they line up. A row
    // wraps after MAX_ROW_TILES.
    const orientation = opts.orientation ?? 'row';
    const rowH = Math.max(...tiles.map((s) => s.h));
    const colW = Math.max(...tiles.map((s) => s.w));
    let x = 0;
    let y = 0;
    let maxW = 0;
    let maxH = 0;
    const children = tiles.map((s, i) => {
        if (orientation === 'row' && i > 0 && i % MAX_ROW_TILES === 0) {
            x = 0;
            y += rowH;
        }
        const gridPos = orientation === 'row' ? { x, y, w: s.w, h: rowH } : { x: 0, y, w: colW, h: s.h };
        if (orientation === 'row') x += s.w;
        else y += s.h;
        maxW = Math.max(maxW, gridPos.x + gridPos.w);
        maxH = Math.max(maxH, gridPos.y + gridPos.h);
        return toWidget(s, i, gridPos, childTitles[i]);
    });
    const defId = 'dev-def';
    // One cell of inset on the right, two rows for the title bar (on the base grid).
    const [insetW, titleH] = sizeOnGrid(1, 2, opts.grid);
    return {
        widget: {
            id: 'dev-group',
            type: 'group',
            title,
            datapoint: '',
            // The group hugs its children anyway.
            gridPos: { x: 0, y: 0, w: maxW + insetW, h: maxH + titleH },
            options: { defId },
        },
        groupDefs: { [defId]: children },
    };
}
