/**
 * Named actions a widget marks its writes with (asPinAction in hooks/widgetPinGate),
 * so a control PIN (options.actionPin.actions) can guard some of them only — where
 * the actions write the SAME datapoint and "only these datapoints" cannot tell them
 * apart: open vs. stop of a shutter, on vs. off of a switch, one value of an enum.
 *
 * Every key listed here must be marked in the widget (and its popup body); a key
 * nobody marks would be offered in the editor and then never ask.
 */
import type { WidgetConfig } from '../types';
import type { TranslationKey } from '../i18n';

export interface PinActionOption {
    key: string;
    /** Translated label; `label` wins (enum entries carry their own). */
    labelKey?: TranslationKey;
    label?: string;
}

const STATIC: Record<string, string[]> = {
    switch: ['on', 'off'],
    shutter: ['up', 'down', 'stop', 'position', 'tilt'],
    dimmer: ['power', 'brightness'],
    lock: ['lock', 'unlock', 'open'],
};

export function pinActionsFor(config: Pick<WidgetConfig, 'type' | 'options'>): PinActionOption[] {
    if (config.type === 'enum') {
        const entries = (config.options?.entries ?? []) as { value?: unknown; label?: unknown }[];
        if (config.options?.entriesSource === 'json' || !Array.isArray(entries)) return [];
        return entries
            .filter((e) => e && e.value !== undefined && e.value !== '')
            .map((e) => ({
                key: `value:${String(e.value)}`,
                label: typeof e.label === 'string' && e.label ? e.label : String(e.value),
            }));
    }
    return (STATIC[config.type] ?? []).map((key) => ({ key, labelKey: `apin.act.${key}` as TranslationKey }));
}

/** Types whose actions come from their entries — the editor explains an empty list differently. */
export function pinActionsFromEntries(type: string): boolean {
    return type === 'enum';
}

/**
 * A readable name for each datapoint of a widget, where its options give one — the
 * rows of a list (`{ id, label }`), the series of a chart (`{ datapoint, name }`).
 * For "only these datapoints", where a bare id says little.
 */
export function dpLabels(options: Record<string, unknown> | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    const seen = new Set<object>();
    const walk = (node: unknown): void => {
        if (!node || typeof node !== 'object' || seen.has(node)) return;
        seen.add(node);
        if (Array.isArray(node)) {
            node.forEach(walk);
            return;
        }
        const o = node as Record<string, unknown>;
        const name = [o.label, o.name, o.title].find((v): v is string => typeof v === 'string' && v.trim() !== '');
        if (name)
            for (const k of ['id', 'dp', 'dpId', 'datapoint', 'datapointId'])
                if (typeof o[k] === 'string' && (o[k] as string).includes('.') && !out[o[k] as string])
                    out[o[k] as string] = name.trim();
        Object.values(o).forEach(walk);
    };
    walk(options);
    return out;
}
