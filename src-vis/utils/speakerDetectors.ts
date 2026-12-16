/**
 * Speakers an announcement can go to (#918, „Ausgabe an Datenpunkte“): the TTS
 * datapoints of Alexa, Sonos, SayIt and every other state with role `media.tts`,
 * found in the datapoint cache — the counterpart of mediaDeviceDetectors.ts for
 * the media player. Pure: the caller hands in the entries and a name lookup, so
 * a test needs no socket.
 */
import type { DatapointEntry } from './datapointEntry';

export interface DetectedSpeaker {
    /** The datapoint the text is written into. */
    dp: string;
    /** Name to show: the device name where the adapter has one. */
    label: string;
    /** Adapter name without instance, e.g. `alexa2`. */
    adapter: string;
    /** First room from enum.rooms, if any. */
    room?: string;
}

/** Name of the device object above an id (lookupDeviceName of the datapoint cache). */
export type DeviceNameLookup = (id: string) => string | null;

interface SpeakerDetector {
    adapter: string;
    /** The adapter's own ids: the role fallback skips them, only `match` counts there. */
    owns: (id: string) => boolean;
    /** Display name of the adapter in the list. */
    title: string;
    match: (id: string) => boolean;
    label: (entry: DatapointEntry, deviceName: DeviceNameLookup) => string;
}

const ALEXA_SPEAK_RE = /^alexa2\.\d+\.Echo-Devices\.([^.]+)\.Commands\.speak$/;
const SONOS_TTS_RE = /^sonos\.\d+\.root\.([^.]+)\.tts$/;
const SAYIT_TTS_RE = /^sayit\.(\d+)\.tts\.text$/;

const DETECTORS: SpeakerDetector[] = [
    {
        adapter: 'alexa2',
        title: 'Alexa',
        // alexa2 marks Commands.announcement (gong, all devices of a group) and Commands.ssml
        // (SSML markup only) as media.tts as well — plain text belongs in speak.
        owns: (id) => /^alexa2\.\d+\./.test(id),
        match: (id) => ALEXA_SPEAK_RE.test(id),
        // Device object alexa2.0.Echo-Devices.<serial> carries the name from the Alexa app.
        label: (e, deviceName) => deviceName(e.id) ?? ALEXA_SPEAK_RE.exec(e.id)?.[1] ?? e.id,
    },
    {
        adapter: 'sonos',
        title: 'Sonos',
        owns: (id) => /^sonos\.\d+\./.test(id),
        match: (id) => SONOS_TTS_RE.test(id),
        label: (e, deviceName) => deviceName(e.id) ?? (SONOS_TTS_RE.exec(e.id)?.[1] ?? e.id).replace(/_/g, '.'),
    },
    {
        adapter: 'sayit',
        title: 'SayIt',
        owns: (id) => /^sayit\.\d+\./.test(id),
        match: (id) => SAYIT_TTS_RE.test(id),
        label: (e) => `sayit.${SAYIT_TTS_RE.exec(e.id)?.[1] ?? '0'}`,
    },
];

/** Adapter name → display title, for the list and the row under a datapoint. */
export function speakerAdapterTitle(adapter: string): string {
    return DETECTORS.find((d) => d.adapter === adapter)?.title ?? adapter;
}

/**
 * Every speaker in the cache: the curated adapters first (Alexa, Sonos, SayIt —
 * one datapoint per device each), then any writable state with role `media.tts`
 * of another adapter. Sorted by adapter, then
 * name; a datapoint appears once.
 */
export function detectSpeakers(
    entries: DatapointEntry[],
    deviceName: DeviceNameLookup = () => null,
): DetectedSpeaker[] {
    const found = new Map<string, DetectedSpeaker>();
    for (const e of entries) {
        if (e.write === false) continue;
        const det = DETECTORS.find((d) => d.match(e.id));
        if (det) {
            found.set(e.id, { dp: e.id, label: det.label(e, deviceName), adapter: det.adapter, room: e.rooms[0] });
        } else if (e.role === 'media.tts' && e.type !== 'boolean' && !DETECTORS.some((d) => d.owns(e.id))) {
            found.set(e.id, {
                dp: e.id,
                label: deviceName(e.id) ?? e.name ?? e.id,
                adapter: e.id.split('.')[0],
                room: e.rooms[0],
            });
        }
    }
    const rank = (a: string) => {
        const i = DETECTORS.findIndex((d) => d.adapter === a);
        return i < 0 ? DETECTORS.length : i;
    };
    return [...found.values()].sort(
        (a, b) =>
            rank(a.adapter) - rank(b.adapter) ||
            a.adapter.localeCompare(b.adapter) ||
            a.label.localeCompare(b.label) ||
            a.dp.localeCompare(b.dp),
    );
}

/** Whether a speaker matches a search text (name, room, adapter or datapoint). */
export function speakerMatches(s: DetectedSpeaker, query: string): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [s.label, s.room ?? '', speakerAdapterTitle(s.adapter), s.dp].some((v) => v.toLowerCase().includes(q));
}
