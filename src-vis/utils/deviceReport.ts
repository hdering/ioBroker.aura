/**
 * Feedback for the device assistant (#1098), as ready-to-paste Markdown:
 *
 *   - deviceReport: "Vorschlag passt nicht" for one device — what the assistant made of it,
 *     what the user ticked, and the device's objects;
 *   - adapterReport: every kind of device of one adapter, so a model profile can be written
 *     without asking for each device on its own.
 *
 * Both carry what a profile needs (adapter, model, channel types, roles, types, write flags,
 * units, ranges, named states) and leave out what names the installation:
 *   - datapoints are given below the device (`.4.STATE`), never with the device id;
 *   - serial numbers, MAC addresses and UUIDs inside a path become `<id1>`, `<id2>` …
 *     (the same one everywhere in a report, so the structure stays readable);
 *   - no device, channel or room names, no `native` beyond the channel type;
 *   - values only on request, and only numbers and true/false: a text value (a URL, a
 *     network name, a person) shows as `text`, timestamps are never read.
 * Nothing is sent: the dialog shows the text, the user reads and copies it.
 */
import type { DetectedDevice, DetectObject } from './deviceDetect';
import type { DeviceInsertMode, WidgetSuggestion } from './deviceWidgetMap';
import { deviceModel } from './deviceProfiles';

export interface DeviceReportInput {
    device: DetectedDevice;
    objects: Record<string, DetectObject>;
    mode: DeviceInsertMode;
    /** The suggestions in the order shown, each with whether it is ticked. */
    suggestions: { s: WidgetSuggestion; on: boolean }[];
    version?: string;
    /** Heading of the user's own part ("Was stimmt nicht?"), in the UI language. */
    askWhat: string;
    /** Current values by state id, when the user chose to include them. */
    values?: Record<string, unknown>;
}

export interface AdapterReportInput {
    /** Adapter name (`worx`); every instance of it counts. */
    adapter: string;
    /** All detected devices (those of other adapters are skipped), unmatched ones included. */
    devices: DetectedDevice[];
    objects: Record<string, DetectObject>;
    version?: string;
    askWhat: string;
    values?: Record<string, unknown>;
    /** At most this many device kinds; the rest is counted. Default 25. */
    maxKinds?: number;
}

/** Rows per objects table, and the length of a whole report: a GitHub comment takes 65,536 characters. */
const MAX_ROWS = 250;
export const MAX_REPORT_CHARS = 60000;

const cell = (v: unknown): string =>
    v === undefined || v === null || v === '' ? '' : String(v).replace(/\|/g, '\\|').replace(/\s+/g, ' ');

/** Natural order: `.2.STATE` before `.10.STATE`. */
const natural = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

const MAC = /^[0-9a-f]{2}([:-][0-9a-f]{2}){5}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A path segment that identifies a thing rather than naming a function: a MAC, a UUID, a
 * long number, or a long mix of letters and digits (`T8123P102203058F`, `000A95699C7334`,
 * `G0922J0624540TWT`). Function names (`temperatureC1`, `Relay0`, `hour12`) stay.
 */
export function isIdentifier(segment: string): boolean {
    if (MAC.test(segment) || UUID.test(segment)) return true;
    const core = segment.replace(/^[^0-9a-z]+|[^0-9a-z]+$/gi, '');
    if (/^\d{8,}$/.test(core)) return true;
    if (core.length < 10 || !/^[0-9a-z_-]+$/i.test(core)) return false;
    const digits = (core.match(/\d/g) ?? []).length;
    return digits >= 4 && digits / core.length >= 0.25;
}

/** A name a person wrote: spaces, brackets, quotes or letters beyond ASCII (`Tibber (VW e-up!)`). */
const NAME_LIKE = /[\s()'’"`]|[^ -~]/;

const WEEKDAYS = /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\d?$/i;

/**
 * Path segments that are keys of a repeated structure rather than function names: several
 * siblings with the same children (ping: `HandyHermann.alive/rps/time` next to another host;
 * alexa: one entry per alarm). Their names are the user's or the installation's. Channel
 * numbers (`1`, `2`) and weekdays stay: they name a function.
 */
export function repeatedKeys(ids: string[]): Set<string> {
    const children = new Map<string, Set<string>>();
    for (const id of ids) {
        const segs = id.split('.');
        for (let i = 1; i < segs.length; i++) {
            const parent = segs.slice(0, i).join('.');
            let set = children.get(parent);
            if (!set) children.set(parent, (set = new Set()));
            set.add(segs[i]);
        }
    }
    // Top-level segments have the device as parent.
    const top = new Set(ids.map((id) => id.split('.')[0]));
    children.set('', top);
    const keys = new Set<string>();
    for (const [parent, kids] of children) {
        const bySig = new Map<string, string[]>();
        for (const k of kids) {
            const grand = children.get(parent ? `${parent}.${k}` : k);
            if (!grand || grand.size < 2) continue;
            const sig = [...grand].sort().join('|');
            const list = bySig.get(sig);
            if (list) list.push(k);
            else bySig.set(sig, [k]);
        }
        for (const list of bySig.values()) {
            if (list.length < 2) continue;
            for (const k of list) if (!/^\d+$/.test(k) && !WEEKDAYS.test(k)) keys.add(k);
        }
    }
    return keys;
}

/**
 * Replaces identifiers by `<id1>`, `<id2>` … and names by `<name1>` …, the same token for the
 * same text everywhere in a report.
 */
function anonymizer(keys: Set<string> = new Set()): (text: string) => string {
    const seen = new Map<string, string>();
    let ids = 0;
    let names = 0;
    const token = (seg: string) => {
        const id = isIdentifier(seg);
        if (!id && !keys.has(seg) && !NAME_LIKE.test(seg)) return seg;
        let t = seen.get(seg);
        if (!t) seen.set(seg, (t = id ? `<id${++ids}>` : `<name${++names}>`));
        return t;
    };
    return (text) =>
        text
            .split('.')
            .map((seg) => seg.split('#').map(token).join('#'))
            .join('.');
}

/** A value as the report shows it: numbers and true/false, anything else only that it is there. */
function shownValue(v: unknown): string {
    if (v === undefined) return '';
    if (v === null) return 'null';
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return String(v);
    if (typeof v === 'string' && v.trim() === '') return '""';
    return 'text';
}

/** Identifiers out of a state label; the label text itself names a value, not the installation. */
const idsOnly = (text: string): string =>
    text
        .split(/(\s+)/)
        .map((w) => (isIdentifier(w) ? '<id>' : w))
        .join('');

function namedStates(states: unknown): string {
    let pairs: [string, string][] = [];
    if (typeof states === 'string')
        pairs = states
            .split(';')
            .map((p) => p.split(':'))
            .filter((kv) => kv.length >= 2)
            .map(([k, ...v]) => [k, v.join(':')]);
    else if (Array.isArray(states)) pairs = states.map((v, i) => [String(i), String(v)]);
    else if (states && typeof states === 'object')
        pairs = Object.entries(states as Record<string, unknown>).map(([k, v]) => [k, String(v)]);
    const shown = pairs.slice(0, 30).map(([k, v]) => `${idsOnly(k)}=${idsOnly(v)}`);
    if (pairs.length > 30) shown.push(`… +${pairs.length - 30}`);
    return shown.join(' ');
}

const typeOf = (o: DetectObject | undefined): string =>
    ((o?.native as { TYPE?: unknown } | undefined)?.TYPE as string | undefined) ?? '';

/** All states below `root`, sorted. */
function statesBelow(root: string, objects: Record<string, DetectObject>): DetectObject[] {
    return Object.values(objects)
        .filter((o) => o && o.type === 'state' && o._id.startsWith(`${root}.`))
        .sort((a, b) => natural(a._id, b._id));
}

/** The objects table of one device. */
function objectsTable(
    root: string,
    objects: Record<string, DetectObject>,
    anon: (s: string) => string,
    values?: Record<string, unknown>,
): string[] {
    const rel = (id: string) => anon(id.slice(root.length));
    const channelOf = (id: string): DetectObject | undefined => {
        for (let p = id.slice(0, id.lastIndexOf('.')); p.length > root.length; p = p.slice(0, p.lastIndexOf('.'))) {
            if (objects[p]?.type === 'channel') return objects[p];
        }
        return undefined;
    };
    const all = statesBelow(root, objects);
    const states = all.slice(0, MAX_ROWS);
    const out: string[] = [];
    out.push(`<details><summary>Objects (${all.length} states)</summary>`);
    out.push('');
    const withValues = !!values;
    out.push(`| state | channel type | role | type | rw | unit | min/max | states |${withValues ? ' value |' : ''}`);
    out.push(`|---|---|---|---|---|---|---|---|${withValues ? '---|' : ''}`);
    for (const o of states) {
        const c = o.common ?? {};
        const rw = `${c.read === false ? '' : 'r'}${c.write === false ? '' : 'w'}` || '-';
        const range = c.min !== undefined || c.max !== undefined ? `${cell(c.min)}…${cell(c.max)}` : '';
        const row = [
            `\`${rel(o._id)}\``,
            cell(typeOf(channelOf(o._id))),
            cell(c.role),
            cell(c.type),
            rw,
            cell(c.unit),
            range,
            cell(namedStates(c.states)),
        ];
        if (values) row.push(cell(shownValue(values[o._id])));
        out.push(`| ${row.join(' | ')} |`);
    }
    if (all.length > states.length) out.push(`| … ${all.length - states.length} more |`);
    out.push('');
    out.push('</details>');
    return out;
}

function partLines(device: DetectedDevice, rel: (id: string) => string): string[] {
    if (!device.parts.length) return ['- (nothing detected)'];
    return device.parts.map((p) => {
        const side = p.states
            .filter((st) => st.id !== p.mainId)
            .map((st) => `${st.name} \`${rel(st.id)}\``)
            .join(', ');
        const name = p.kind ? `${p.kind} (${p.type})` : p.type;
        return `- ${name} \`${rel(p.mainId)}\`${p.optional ? ' (optional)' : ''}${side ? ` — ${side}` : ''}`;
    });
}

export function deviceReport(input: DeviceReportInput): string {
    const { device, objects, mode, suggestions, version, askWhat, values } = input;
    const root = device.id;
    const anon = anonymizer(repeatedKeys(statesBelow(root, objects).map((o) => o._id.slice(root.length + 1))));
    const rel = (id: string | undefined): string => {
        if (!id) return '—';
        return id === root ? '(device)' : id.startsWith(`${root}.`) ? anon(id.slice(root.length)) : anon(id);
    };
    const adapter = root.slice(0, root.indexOf('.'));
    const model = deviceModel(objects[root]) || '?';

    const lines: string[] = [];
    lines.push(`**Device:** ${adapter} · ${model}${version ? ` · Aura ${version}` : ''}`);
    lines.push(`**Mode:** ${mode}`);
    lines.push('');
    lines.push('**Detected parts**');
    lines.push(...partLines(device, rel));
    lines.push('');
    lines.push('**Suggestions** (✓ ticked, ✗ not)');
    for (const { s, on } of suggestions) {
        lines.push(`- ${on ? '✓' : '✗'} ${s.type} · ${s.placement} · ${s.labelKey} · \`${rel(s.datapoint)}\``);
    }
    lines.push('');
    lines.push(`**${askWhat}**`);
    lines.push('');
    lines.push('…');
    lines.push('');
    lines.push(...objectsTable(root, objects, anon, values));
    return lines.join('\n');
}

type KindInput = Pick<AdapterReportInput, 'adapter' | 'devices' | 'objects' | 'maxKinds'>;

/**
 * The device's shape: its model where the adapter names one, else its datapoints below the
 * device with identifiers blanked — two Shelly Plugs or two Echo Dots are one kind.
 */
function deviceKind(device: DetectedDevice, objects: Record<string, DetectObject>): string {
    const model = deviceModel(objects[device.id]);
    if (model) return `model:${model}`;
    const blank = (seg: string) => (isIdentifier(seg) ? '*' : seg);
    return statesBelow(device.id, objects)
        .map((o) =>
            o._id
                .slice(device.id.length)
                .split('.')
                .map((s) => s.split('#').map(blank).join('#'))
                .join('.'),
        )
        .join('|');
}

/** One device per kind, with how many devices share it. */
function pickKinds(input: KindInput): { device: DetectedDevice; count: number }[] {
    const kinds = new Map<string, { device: DetectedDevice; count: number }>();
    for (const d of input.devices) {
        if (d.id.slice(0, d.id.indexOf('.')) !== input.adapter) continue;
        const k = deviceKind(d, input.objects);
        const e = kinds.get(k);
        if (e) e.count++;
        else kinds.set(k, { device: d, count: 1 });
    }
    return [...kinds.values()];
}

/** Ids of the states an adapter report shows (one device per kind), to read the values for. */
export function adapterReportStateIds(input: KindInput): string[] {
    return pickKinds(input)
        .slice(0, input.maxKinds ?? 25)
        .flatMap(({ device }) => statesBelow(device.id, input.objects).map((o) => o._id));
}

/** The adapters among the devices, for the "whole adapter" choice. */
export function deviceAdapter(device: DetectedDevice): string {
    return device.id.slice(0, device.id.indexOf('.'));
}

export function adapterReport(input: AdapterReportInput): string {
    const { adapter, devices, objects, version, askWhat, values } = input;
    const all = devices.filter((d) => deviceAdapter(d) === adapter);
    const kinds = pickKinds(input);
    const shown = kinds.slice(0, input.maxKinds ?? 25);
    const keys = new Set<string>();
    for (const { device } of shown)
        for (const k of repeatedKeys(statesBelow(device.id, objects).map((o) => o._id.slice(device.id.length + 1))))
            keys.add(k);
    const anon = anonymizer(keys);

    const lines: string[] = [];
    lines.push(
        `**Adapter:** ${adapter} · ${all.length} devices, ${kinds.length} kinds${version ? ` · Aura ${version}` : ''}`,
    );
    if (kinds.length > shown.length) lines.push(`(first ${shown.length} kinds shown)`);
    lines.push('');
    lines.push(`**${askWhat}**`);
    lines.push('');
    lines.push('…');
    let used = lines.join('\n').length;
    for (let i = 0; i < shown.length; i++) {
        const { device, count } = shown[i];
        const root = device.id;
        const rel = (id: string) => (id.startsWith(`${root}.`) ? anon(id.slice(root.length)) : anon(id));
        const model = deviceModel(objects[root]);
        const block = [
            '',
            `### Kind ${i + 1}: ${model || objects[root]?.type || '?'} (${count}×)`,
            '',
            ...partLines(device, rel),
            '',
            ...objectsTable(root, objects, anon, values),
        ].join('\n');
        if (used + block.length > MAX_REPORT_CHARS) {
            lines.push('', `(${shown.length - i} more kinds left out: a GitHub comment takes 65,536 characters)`);
            break;
        }
        lines.push(block);
        used += block.length + 1;
    }
    return lines.join('\n');
}
