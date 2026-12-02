/**
 * What the installed web components can do, readable without a promise: utils/autoHeight
 * decides synchronously (Dashboard layout, editor toggle) and must not pull in the
 * catalog loader with its socket. Filled by utils/webComponentRegistry whenever the
 * catalog is read; empty until then (the option then has no effect yet, and the
 * widget's first height report re-renders the Dashboard once it is known).
 */

interface Caps {
    adapter: string;
    autoHeight: boolean;
}

let caps = new Map<string, Caps[]>();

/** Takes the read catalog: tag, adapter and the manifest's `size.autoHeight` (#1061). */
export function setWebComponentCaps(
    list: ReadonlyArray<{ adapter: string; manifest: { tag: string; size?: unknown } }>,
): void {
    const next = new Map<string, Caps[]>();
    for (const c of list) {
        const size = c.manifest.size as { autoHeight?: unknown } | undefined;
        const entry = { adapter: c.adapter, autoHeight: size?.autoHeight === true };
        next.set(c.manifest.tag, [...(next.get(c.manifest.tag) ?? []), entry]);
    }
    caps = next;
}

/**
 * Whether the component of a widget declares `size.autoHeight: true` in its manifest:
 * it then shows itself in its natural height when the host sets `autoHeight` on the
 * element. Same choice as findWebComponent: by tag, the adapter only as a tie-breaker.
 */
export function webComponentSupportsAutoHeight(tag: unknown, adapter?: unknown): boolean {
    if (typeof tag !== 'string' || !tag) return false;
    const withTag = caps.get(tag);
    if (!withTag?.length) return false;
    return (withTag.find((c) => c.adapter === adapter) ?? withTag[0]).autoHeight;
}
