/**
 * Filters of the "Gerät hinzufügen" list (#1098) — pure, no store, no i18n.
 *
 *   - adapter instance of a device (`hm-rpc.1`, `shelly.0`, `alias.0`);
 *   - how many of its parts the dashboard already shows, so placed devices can be hidden.
 *     A part counts as placed when a widget reads one of its value states (not the
 *     battery/unreach indicators, those sit on many widgets as a side line). Aliases are
 *     followed both ways: a widget on `alias.0.x` places the hm-rpc device behind it,
 *     a widget on the hm-rpc state places the alias device.
 */
import type { DetectObject, DetectedDevice, DetectedPart } from './deviceDetect';
import { aliasTargetOf } from './deviceReach';

/** `hm-rpc.1.0001…` → `hm-rpc.1`. */
export function deviceInstance(id: string): string {
    return id.split('.').slice(0, 2).join('.');
}

/** The used ids plus what the alias ids among them read from. */
export function expandAliasTargets(used: Set<string>, objects: Record<string, DetectObject>): Set<string> {
    const out = new Set(used);
    for (const id of used) {
        if (!id.startsWith('alias.')) continue;
        const target = aliasTargetOf(objects[id]?.common);
        if (target) out.add(target);
    }
    return out;
}

function partPlaced(part: DetectedPart, used: Set<string>, objects: Record<string, DetectObject>): boolean {
    const ids = part.states.filter((s) => !s.indicator).map((s) => s.id);
    if (!ids.includes(part.mainId)) ids.push(part.mainId);
    return ids.some((id) => {
        if (used.has(id)) return true;
        const target = id.startsWith('alias.') ? aliasTargetOf(objects[id]?.common) : undefined;
        return !!target && used.has(target);
    });
}

export interface PlacedInfo {
    /** Parts a widget already reads. */
    placed: number;
    /** Parts that count: the non-optional ones (all of them when every part is optional). */
    total: number;
}

/** How much of the device the dashboard shows; `used` should already hold the alias targets. */
export function devicePlacement(
    device: DetectedDevice,
    used: Set<string>,
    objects: Record<string, DetectObject>,
): PlacedInfo {
    const required = device.parts.filter((p) => !p.optional);
    const counted = required.length ? required : device.parts;
    return { placed: counted.filter((p) => partPlaced(p, used, objects)).length, total: counted.length };
}

/** Everything the device brings is on the dashboard already. */
export function fullyPlaced(info: PlacedInfo): boolean {
    return info.total > 0 && info.placed >= info.total;
}
