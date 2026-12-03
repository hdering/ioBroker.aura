/**
 * Three-way merge of a config blob when two editors saved concurrently.
 *
 * An admin with unsaved edits ignores inbound config changes (they would wipe its
 * work), and every save writes the whole blob — config.dashboard holds every layout,
 * tab and widget. Without a merge, editor 1 saving after editor 2 wrote everything
 * editor 1 loaded back over editor 2's changes.
 *
 *   base   — the server value this editor's stores descend from
 *   local  — what this editor is about to save
 *   remote — what the server holds now
 *
 * Whatever changed between base and remote is taken over, whatever changed between
 * base and local is kept. Lists of objects with an `id` (layouts, sections, tabs,
 * widgets …) merge per entry, so two editors working on different widgets — or
 * different fields of the same widget — both keep their changes. When both changed
 * the very same value, this editor's wins: it is the one saving right now.
 *
 * Pure module (no React, no store imports) so a test can bundle it directly.
 */

type Json = unknown;
type Obj = Record<string, Json>;

const isObj = (v: Json): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

function deepEqual(a: Json, b: Json): boolean {
    if (a === b) return true;
    if (Array.isArray(a)) {
        if (!Array.isArray(b) || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
        return true;
    }
    if (isObj(a)) {
        if (!isObj(b)) return false;
        const ka = Object.keys(a);
        if (ka.length !== Object.keys(b).length) return false;
        for (const k of ka) if (!(k in b) || !deepEqual(a[k], b[k])) return false;
        return true;
    }
    return false;
}

export interface MergeResult {
    value: Json;
    /** Values both sides changed differently — this editor's change was kept. */
    conflicts: number;
}

/** A list merged per entry: every element an object with a string id, no id twice. */
function idList(v: Json): Map<string, Obj> | null {
    if (!Array.isArray(v)) return null;
    const map = new Map<string, Obj>();
    for (const el of v) {
        if (!isObj(el) || typeof el.id !== 'string' || map.has(el.id)) return null;
        map.set(el.id, el);
    }
    return map;
}

function ids(v: Json): string[] {
    return (v as Obj[]).map((el) => el.id as string);
}

/** True when the entries both lists still hold appear in a different order. */
function orderChanged(from: string[], to: string[]): boolean {
    const keep = new Set(to);
    const a = from.filter((id) => keep.has(id));
    const inFrom = new Set(from);
    const b = to.filter((id) => inFrom.has(id));
    return a.some((id, i) => id !== b[i]);
}

function mergeIdLists(
    base: Map<string, Obj>,
    local: Map<string, Obj>,
    remote: Map<string, Obj>,
    baseIds: string[],
    localIds: string[],
    remoteIds: string[],
    counter: { conflicts: number },
): Obj[] {
    // Skeleton: the order of the side that reordered; this editor's when both did.
    const localReordered = orderChanged(baseIds, localIds);
    const useRemoteOrder = !localReordered && orderChanged(baseIds, remoteIds);
    const skeleton = useRemoteOrder ? remoteIds : localIds;
    const otherIds = useRemoteOrder ? localIds : remoteIds;
    const skeletonSide = useRemoteOrder ? remote : local;

    const out: string[] = [...skeleton];
    // Entries the skeleton side lacks (added there, or removed here) go in after
    // their predecessor on the other side; the loop below drops a removal that holds.
    otherIds.forEach((id, i) => {
        if (skeletonSide.has(id)) return;
        let at = 0;
        for (let j = i - 1; j >= 0; j--) {
            const pos = out.indexOf(otherIds[j]);
            if (pos >= 0) {
                at = pos + 1;
                break;
            }
        }
        out.splice(at, 0, id);
    });

    const result: Obj[] = [];
    for (const id of out) {
        const b = base.get(id);
        const l = local.get(id);
        const r = remote.get(id);
        if (b === undefined) {
            // Added on one side (or both, with the same id).
            if (l && r) result.push(merge(undefined, l, r, counter) as Obj);
            else if (l || r) result.push((l ?? r) as Obj);
            continue;
        }
        if (!l && !r) continue; // removed on both sides
        if (!l) {
            // Removed here. If the other editor changed it meanwhile, its work wins
            // over a removal of what it did not know — nothing is lost silently.
            if (r && !deepEqual(b, r)) {
                counter.conflicts++;
                result.push(r);
            }
            continue;
        }
        if (!r) {
            if (!deepEqual(b, l)) {
                counter.conflicts++;
                result.push(l);
            }
            continue;
        }
        result.push(merge(b, l, r, counter) as Obj);
    }
    return result;
}

function merge(base: Json, local: Json, remote: Json, counter: { conflicts: number }): Json {
    if (deepEqual(local, remote)) return local;
    if (deepEqual(base, local)) return remote;
    if (deepEqual(base, remote)) return local;

    // Removed here, changed there: keep the other editor's work (see mergeIdLists).
    if (local === undefined) {
        counter.conflicts++;
        return remote;
    }

    if (isObj(local) && isObj(remote)) {
        const b = isObj(base) ? base : {};
        const out: Obj = {};
        const keys = [...Object.keys(local), ...Object.keys(remote).filter((k) => !(k in local))];
        for (const k of keys) {
            const v = merge(b[k], local[k], remote[k], counter);
            if (v !== undefined) out[k] = v;
        }
        return out;
    }

    const bl = idList(base ?? []);
    const ll = idList(local);
    const rl = idList(remote);
    if (bl && ll && rl) {
        return mergeIdLists(bl, ll, rl, ids(base ?? []), ids(local), ids(remote), counter);
    }

    // Plain values, plain lists, a type change: both sides changed it — keep ours.
    counter.conflicts++;
    return local;
}

/** Merge parsed values. */
export function mergeConfig(base: Json, local: Json, remote: Json): MergeResult {
    const counter = { conflicts: 0 };
    const value = merge(base, local, remote, counter);
    return { value, conflicts: counter.conflicts };
}

/**
 * Merge serialized config blobs. Returns null when one of them is no JSON — the
 * caller then falls back to writing `local` unchanged. `prepare` may normalize the
 * parsed base and remote against the parsed local before merging (the dashboard
 * fills PIN-protected stubs with the editor's content there).
 */
export function mergeConfigRaw(
    baseRaw: string,
    localRaw: string,
    remoteRaw: string,
    prepare?: (base: Json, local: Json, remote: Json) => void,
): { raw: string; conflicts: number } | null {
    let base: Json, local: Json, remote: Json;
    try {
        base = JSON.parse(baseRaw);
        local = JSON.parse(localRaw);
        remote = JSON.parse(remoteRaw);
    } catch {
        return null;
    }
    prepare?.(base, local, remote);
    const { value, conflicts } = mergeConfig(base, local, remote);
    return { raw: JSON.stringify(value), conflicts };
}

/** Cheap fingerprint of a blob — to recognise a value this tab already knew. */
export function rawFingerprint(raw: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < raw.length; i++) {
        h ^= raw.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return `${raw.length}:${(h >>> 0).toString(36)}`;
}
