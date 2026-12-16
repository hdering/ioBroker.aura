import { WIDGET_OPTION_OWNERS } from '../data/widgetOptionOwners.generated';

/**
 * Options left behind by another widget type: a widget copied from a mediaplayer and
 * switched to „Wert“ keeps the mediaplayer's `chips` — invisible in its editor, never
 * read, yet its datapoint fields were reported by the datapoint check.
 *
 * Only datapoint-bearing keys that the schema assigns to some types are known here;
 * anything else (shared keys, keys no type lists) is never foreign.
 */
export function isForeignOption(type: string, key: string): boolean {
    const owners = WIDGET_OPTION_OWNERS[key];
    return !!owners && !owners.includes(type);
}

/** `options` without the keys that belong to other widget types — same object when nothing is foreign. */
export function dropForeignOptions<T extends Record<string, unknown> | undefined>(type: string, options: T): T {
    if (!options) return options;
    const foreign = Object.keys(options).filter((k) => isForeignOption(type, k));
    if (foreign.length === 0) return options;
    const next = { ...options };
    for (const k of foreign) delete next[k];
    return next;
}
