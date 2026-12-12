/**
 * "Vorschlag passt nicht" (#1098): a ready-to-paste Markdown report of what the device
 * assistant made of one device, for the discussion issue. It carries what a model profile
 * needs — adapter, model, channel types, roles, write flags — and what the user ticked.
 *
 * Nothing that names the installation goes in: datapoints are given below the device
 * (`.4.STATE`, not the serial), and neither the device nor its channels are named.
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
}

const cell = (v: unknown): string =>
    v === undefined || v === null || v === '' ? '' : String(v).replace(/\|/g, '\\|').replace(/\s+/g, ' ');

/** Natural order: `.2.STATE` before `.10.STATE`. */
const natural = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

export function deviceReport(input: DeviceReportInput): string {
    const { device, objects, mode, suggestions, version, askWhat } = input;
    const root = device.id;
    const rel = (id: string | undefined): string => {
        if (!id) return '—';
        return id === root ? '(device)' : id.startsWith(`${root}.`) ? id.slice(root.length) : id;
    };
    const adapter = root.slice(0, root.indexOf('.'));
    const model = deviceModel(objects[root]) || '?';

    const lines: string[] = [];
    lines.push(`**Device:** ${adapter} · ${model}${version ? ` · Aura ${version}` : ''}`);
    lines.push(`**Mode:** ${mode}`);
    lines.push('');
    lines.push('**Detected parts**');
    for (const p of device.parts) {
        const side = p.states
            .filter((st) => st.id !== p.mainId)
            .map((st) => `${st.name} \`${rel(st.id)}\``)
            .join(', ');
        lines.push(`- ${p.type} \`${rel(p.mainId)}\`${p.optional ? ' (optional)' : ''}${side ? ` — ${side}` : ''}`);
    }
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

    // Channels with their types, then every state below the device.
    const below = Object.values(objects)
        .filter((o) => o && (o._id === root || o._id.startsWith(`${root}.`)))
        .sort((a, b) => natural(a._id, b._id));
    const states = below.filter((o) => o.type === 'state');
    const typeOf = (o: DetectObject | undefined): string =>
        ((o?.native as { TYPE?: unknown } | undefined)?.TYPE as string | undefined) ?? '';
    const channelOf = (id: string): DetectObject | undefined => {
        for (let p = id.slice(0, id.lastIndexOf('.')); p.length > root.length; p = p.slice(0, p.lastIndexOf('.'))) {
            if (objects[p]?.type === 'channel') return objects[p];
        }
        return undefined;
    };
    lines.push(`<details><summary>Objects (${states.length} states)</summary>`);
    lines.push('');
    lines.push('| state | channel type | role | type | write | unit | states |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const o of states) {
        const c = o.common ?? {};
        const enumStates =
            c.states && typeof c.states === 'object'
                ? Object.entries(c.states as Record<string, unknown>)
                      .map(([k, v]) => `${k}=${String(v)}`)
                      .join(' ')
                : '';
        lines.push(
            `| \`${rel(o._id)}\` | ${cell(typeOf(channelOf(o._id)))} | ${cell(c.role)} | ${cell(c.type)} | ${cell(c.write)} | ${cell(c.unit)} | ${cell(enumStates)} |`,
        );
    }
    lines.push('');
    lines.push('</details>');
    return lines.join('\n');
}
