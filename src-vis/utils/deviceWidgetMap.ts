/**
 * Detected device → Aura widgets, for the "add device" assistant.
 *
 * `suggestWidgets` turns each part `detectDevices` found (dimmer, thermostat, blind …)
 * into a finished widget config: main datapoint plus the option keys the widget reads,
 * filled from the type-detector slots (SET, ACTUAL, ON_SET, TILT_SET …). Measurements a
 * part carries on the side (humidity of a thermostat, power of a socket) become extra
 * suggestions that start unselected.
 *
 * `buildDeviceGroup` puts the chosen suggestions into one group, shaped like a widget
 * preset (`{ widget, groupDefs }`) so the editor inserts it through instantiatePreset —
 * which also hands out fresh ids. The battery/reachability badge goes on the first child.
 *
 * Pure: no stores, no registry, no i18n. Titles come from the caller (`titleFor`).
 */
import type { WidgetConfig, WidgetType } from '../types';
import type { DetectedDevice, DetectedPart, DetectObject } from './deviceDetect';
import { partState } from './deviceDetect';
import { detectLockDps, type LockDpEntry } from './lock';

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
    /** Selected by default: the part's own widget yes, side measurements no. */
    primary: boolean;
    /** The part has no dedicated widget; this is the generic switch/slider/value fallback. */
    fallback: boolean;
    type: WidgetType;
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

/** Side measurements worth their own (unselected) value tile. */
const SIDE_SLOTS = ['HUMIDITY', 'ELECTRIC_POWER', 'CONSUMPTION', 'VALVE', 'CO2', 'PM25'] as const;

const BINARY_SENSOR: Record<string, string> = {
    motion: 'motion',
    fireAlarm: 'smoke',
    coAlarm: 'smoke',
    floodAlarm: 'generic',
    contact: 'generic',
    buttonSensor: 'generic',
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
    for (const [k, v] of Object.entries(options)) if (v !== undefined && v !== '') clean[k] = v;
    return {
        key: `${index}:${what}`,
        partType: part.type,
        labelKey: part.type,
        primary: true,
        fallback: false,
        type,
        datapoint,
        options: clean,
        w,
        h,
        ...extra,
    };
}

/** Generic widget for a part without a dedicated one: writable boolean → switch, writable number → slider, else value. */
function fallbackFor(objects: Objects, part: DetectedPart, index: number): WidgetSuggestion {
    const main = objects[part.mainId]?.common;
    const unit = unitOf(objects, part.mainId);
    if (main?.write && main.type === 'boolean')
        return suggestion(part, index, 'main', 'switch', part.mainId, {}, { fallback: true });
    if (main?.write && main.type === 'number')
        return suggestion(part, index, 'main', 'slider', part.mainId, { unit }, { fallback: true });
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

function partSuggestions(
    objects: Objects,
    device: DetectedDevice,
    part: DetectedPart,
    index: number,
): WidgetSuggestion[] {
    const id = (n: string) => partState(part, n)?.id;
    const t = part.type;
    const out: WidgetSuggestion[] = [];

    if (t === 'light') {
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
            out.push(
                suggestion(part, index, 'main', 'thermostat', set, {
                    actualDatapoint: id('ACTUAL'),
                }),
            );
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
        out.push(suggestion(part, index, 'main', 'slider', id('SET')!, { unit: unitOf(objects, id('SET')) }));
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
    } else if (t === 'electricity') {
        const power = id('ELECTRIC_POWER') ?? id('CONSUMPTION') ?? part.mainId;
        out.push(suggestion(part, index, 'main', 'value', power, { unit: unitOf(objects, power) }));
    } else {
        out.push(fallbackFor(objects, part, index));
    }

    // Side measurements: own value tile, not selected by default. Skip what the main widget shows already.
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
                { labelKey: `slot.${slot}`, primary: false },
            ),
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

/** All widgets the assistant offers for one device, in part order. */
export function suggestWidgets(device: DetectedDevice, objects: Objects): WidgetSuggestion[] {
    const list = device.parts.flatMap((part, i) => partSuggestions(objects, device, part, i));
    return mergeClimate(list);
}

/** Battery and reachability of a device, as the common badge options every widget reads. */
export function deviceStatusOptions(device: DetectedDevice): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const part of device.parts) {
        const unreach = partState(part, 'UNREACH')?.id;
        if (unreach && !out.unreachDp) out.unreachDp = unreach;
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

export interface BuildDeviceGroupOptions {
    /** Children side by side (`row`, default) or one below the other (`column`). */
    orientation?: 'row' | 'column';
    /** Group title; default the device name. */
    title?: string;
    /** Child title for a suggestion, e.g. a translated `labelKey`. Default: empty. */
    titleFor?: (s: WidgetSuggestion) => string;
}

/**
 * One group with the chosen suggestions as children, shaped like a widget preset.
 * Ids are placeholders — insert it through instantiatePreset, which replaces them.
 */
export function buildDeviceGroup(
    device: DetectedDevice,
    chosen: WidgetSuggestion[],
    opts: BuildDeviceGroupOptions = {},
): { widget: WidgetConfig; groupDefs: Record<string, WidgetConfig[]> } {
    const orientation = opts.orientation ?? 'row';
    const status = deviceStatusOptions(device);
    let x = 0;
    let y = 0;
    let maxW = 0;
    let maxH = 0;
    const children: WidgetConfig[] = chosen.map((s, i) => {
        const gridPos = { x, y, w: s.w, h: s.h };
        if (orientation === 'row') x += s.w;
        else y += s.h;
        maxW = Math.max(maxW, gridPos.x + s.w);
        maxH = Math.max(maxH, gridPos.y + s.h);
        const child: WidgetConfig = {
            id: `dev-child-${i}`,
            type: s.type,
            title: opts.titleFor?.(s) ?? '',
            datapoint: s.datapoint,
            gridPos,
            options: i === 0 ? { ...s.options, ...status } : { ...s.options },
        };
        if (s.layout) child.layout = s.layout as WidgetConfig['layout'];
        return child;
    });
    const defId = 'dev-def';
    return {
        widget: {
            id: 'dev-group',
            type: 'group',
            title: opts.title ?? device.name,
            datapoint: '',
            // One cell of inset on the right, two rows for the title bar; the group hugs its children anyway.
            gridPos: { x: 0, y: 0, w: maxW + 1, h: maxH + 2 },
            options: { defId },
        },
        groupDefs: { [defId]: children },
    };
}
