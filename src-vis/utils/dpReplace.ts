/**
 * Datapoint search & replace across all widgets (#681) — pure logic.
 *
 * Built for rebuilding the alias tree: `alias.0.example-1` → `alias.0.example-2`
 * (exact), or a whole folder `alias.0.wohnzimmer` → `alias.0.living` (prefix).
 *
 * What counts as a hit:
 *   - any string value of a widget whose id part equals the search id (exact) or
 *     lies in the searched folder (prefix). Matching on the value rather than on
 *     known key names also catches rows (`entries[].id`), id arrays (`excludeIds`)
 *     and option names nobody listed; a JSON path suffix (`?soc`) is kept.
 *   - a datapoint binding inside a template string (`{alias.0.x}`, `{{ alias.0.x * 2 }}`,
 *     `{h:alias.0.x;h*2}`) — only inside the braces, and only when the template parser
 *     itself reads that id (utils/htmlTemplate).
 *
 * Ids only match at segment boundaries, so `example-1` never hits `example-10`.
 */
import type { WidgetConfig } from '../types';
import { collectWidgetSites, formatDpPath, type ConfigTrees, type DpPath, type WidgetAddr } from './dpRefs';
import { extractTemplateDpRefs } from './htmlTemplate';
import { baseDpId } from './dpRef';

export type ReplaceMode = 'exact' | 'prefix';

export interface ReplaceQuery {
    from: string;
    to: string;
    mode: ReplaceMode;
}

/** Limit the run to one layout, or to one tab of it. Popups only count without a scope. */
export interface ReplaceScope {
    layoutId?: string;
    tabId?: string;
}

export interface DpHit {
    /** Stable identity: storage address + widget id + field path. */
    key: string;
    addr: WidgetAddr;
    widgetId: string;
    widgetTitle: string;
    widgetType: string;
    location: string;
    routeTo?: string;
    path: DpPath;
    /** `options.rows[2].dp` */
    field: string;
    /** `field` = the whole value is an id; `text` = binding(s) inside a template. */
    kind: 'field' | 'text';
    before: string;
    after: string;
    /** Bare state ids the field reads after the change — for the existence check. */
    newIds: string[];
}

/** Characters an ioBroker id segment is made of — a hit must not continue into one. */
const ID_CHAR = /[\w-]/;
/** Field suffixes of the template/expression syntax: `{alias.0.x.ts}`. */
const FIELD_SUFFIX = /^\.(?:ts|lc|val)(?![\w-])/;

/** Strip a trailing dot: `alias.0.wz.` and `alias.0.wz` name the same folder. */
function normId(id: string): string {
    return id.trim().replace(/\.+$/, '');
}

/** Normalised query, or null when it cannot do anything. */
export function normalizeQuery(q: ReplaceQuery): ReplaceQuery | null {
    const from = normId(q.from);
    const to = normId(q.to);
    if (!from || !to || from === to) return null;
    return { from, to, mode: q.mode };
}

/** The new id for `id`, or null when the query does not touch it. */
export function mapDpId(id: string, q: ReplaceQuery): string | null {
    if (id === q.from) return q.to;
    if (q.mode === 'prefix' && id.startsWith(`${q.from}.`)) return q.to + id.slice(q.from.length);
    return null;
}

/** A whole stored value: id plus an optional `?path`, which is carried over verbatim. */
export function mapWholeValue(value: string, q: ReplaceQuery): string | null {
    const i = value.indexOf('?');
    const base = i === -1 ? value : value.slice(0, i);
    const mapped = mapDpId(base, q);
    return mapped === null ? null : mapped + (i === -1 ? '' : value.slice(i));
}

/** `{{ … }}` or a single-brace `{…}` token — the only places a binding can sit. */
const TOKEN_RE = /\{\{[\s\S]*?\}\}|\{[^{}]+\}/g;

/**
 * Replaces the bindings of `text` that the query touches. Returns null when there is
 * none — also when the id only appears as prose outside a binding.
 */
function mapTemplate(text: string, q: ReplaceQuery): { after: string; newIds: string[] } | null {
    if (!text.includes('{')) return null;
    const read = new Set(extractTemplateDpRefs(text).map(baseDpId));
    const touched = [...read].filter((id) => mapDpId(id, q) !== null);
    if (touched.length === 0) return null;

    const newIds = new Set<string>();
    const after = text.replace(TOKEN_RE, (token) => {
        let out = '';
        let pos = 0;
        while (pos < token.length) {
            const at = token.indexOf(q.from, pos);
            if (at === -1) break;
            const end = at + q.from.length;
            const prev = at > 0 ? token[at - 1] : '';
            const leftOk = !prev || !(ID_CHAR.test(prev) || prev === '.');
            // Only rewrite an id the parser reads — never a look-alike in a CSS value.
            const id = leftOk ? idReadAt(token, at, touched) : null;
            if (id) {
                out += token.slice(pos, at) + q.to;
                newIds.add(mapDpId(id, q)!);
            } else {
                out += token.slice(pos, end);
            }
            pos = end;
        }
        return out + token.slice(pos);
    });
    return after === text ? null : { after, newIds: [...newIds] };
}

/**
 * The longest of `ids` (ids the parser reads that the query touches) written at `at`
 * and ending there: followed by no further id character, or only by a field suffix
 * (`.ts`), a path (`#soc`, `?soc`) or the closing syntax. `alias.0.x` written as part
 * of `alias.0.xy` or `alias.0.x.y` therefore does not count.
 */
function idReadAt(token: string, at: number, ids: string[]): string | null {
    let best: string | null = null;
    for (const id of ids) {
        if (!token.startsWith(id, at)) continue;
        const next = token.slice(at + id.length);
        if (next && ID_CHAR.test(next[0])) continue;
        if (next[0] === '.' && !FIELD_SUFFIX.test(next)) continue;
        if (!best || id.length > best.length) best = id;
    }
    return best;
}

/** Keys of a widget that are never datapoint ids, however their value looks. */
const SKIP_TOP = new Set(['id', 'type', 'layout', 'gridPos', 'title']);

function forEachString(widget: WidgetConfig, fn: (path: DpPath, value: string) => void): void {
    const walk = (val: unknown, path: DpPath): void => {
        if (typeof val === 'string') {
            fn(path, val);
        } else if (Array.isArray(val)) {
            val.forEach((v, i) => walk(v, [...path, i]));
        } else if (val && typeof val === 'object') {
            for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
                if (path.length === 0 && SKIP_TOP.has(k)) continue;
                if (k === 'defId' && path.length === 1 && path[0] === 'options') continue;
                walk(v, [...path, k]);
            }
        }
    };
    walk(widget, []);
}

function addrKey(a: WidgetAddr): string {
    switch (a.store) {
        case 'dashboard':
            return `d:${a.layoutId}/${a.sectionId}/${a.tabId}`;
        case 'groupDefs':
            return `g:${a.defId}`;
        case 'popups':
            return `p:${a.viewId}`;
    }
}

function inScope(host: WidgetAddr, scope: ReplaceScope | undefined): boolean {
    if (!scope || (!scope.layoutId && !scope.tabId)) return true;
    if (host.store !== 'dashboard') return false;
    if (scope.layoutId && host.layoutId !== scope.layoutId) return false;
    if (scope.tabId && host.tabId !== scope.tabId) return false;
    return true;
}

/** Every place the query would change, in config order. */
export function findDpHits(trees: ConfigTrees, query: ReplaceQuery, scope?: ReplaceScope): DpHit[] {
    const q = normalizeQuery(query);
    if (!q) return [];
    const hits: DpHit[] = [];
    const seen = new Set<string>();

    for (const site of collectWidgetSites(trees)) {
        if (!inScope(site.host, scope)) continue;
        const w = site.widget;
        forEachString(w, (path, value) => {
            const key = `${addrKey(site.addr)}|${w.id}|${formatDpPath(path)}`;
            if (seen.has(key)) return; // a device card child is listed once per card
            let after: string | null = mapWholeValue(value, q);
            let kind: DpHit['kind'] = 'field';
            let newIds: string[] = [];
            if (after !== null) {
                newIds = [baseDpId(after)];
            } else {
                const t = mapTemplate(value, q);
                if (!t) return;
                after = t.after;
                newIds = t.newIds;
                kind = 'text';
            }
            seen.add(key);
            hits.push({
                key,
                addr: site.addr,
                widgetId: w.id,
                widgetTitle: w.title ?? '',
                widgetType: w.type,
                location: site.location,
                routeTo: site.routeTo,
                path,
                field: formatDpPath(path),
                kind,
                before: value,
                after,
                newIds,
            });
        });
    }
    return hits;
}

/**
 * Where `from` is used, before a target is known: the same hits as findDpHits, with
 * `after` / `newIds` meaningless. Lets the dialog list the uses while the user is
 * still typing the new id.
 */
export function findDpUses(trees: ConfigTrees, from: string, mode: ReplaceMode, scope?: ReplaceScope): DpHit[] {
    const f = normId(from);
    if (!f) return [];
    // Any target that differs from the source does; it never leaves this function.
    return findDpHits(trees, { from: f, to: `${f}\u0000`, mode }, scope).map((h) => ({ ...h, after: '', newIds: [] }));
}

/** Copy of `obj` with the string at `path` set to `value`; untouched branches are shared. */
function setAt<T>(obj: T, path: DpPath, value: string): T {
    if (path.length === 0) return value as unknown as T;
    const [head, ...rest] = path;
    if (Array.isArray(obj)) {
        const copy = obj.slice();
        copy[head as number] = setAt(copy[head as number], rest, value);
        return copy as unknown as T;
    }
    const src = (obj ?? {}) as Record<string, unknown>;
    return { ...src, [head]: setAt(src[head as string], rest, value) } as T;
}

/**
 * The trees with `hits` applied. A hit whose field no longer holds `before` is
 * skipped (the config changed after the search) — and reported back.
 */
export function applyDpHits(
    trees: ConfigTrees,
    hits: DpHit[],
): { trees: ConfigTrees; applied: number; stale: DpHit[] } {
    const byWidget = new Map<string, DpHit[]>();
    for (const h of hits) {
        const k = `${addrKey(h.addr)}|${h.widgetId}`;
        const list = byWidget.get(k);
        if (list) list.push(h);
        else byWidget.set(k, [h]);
    }
    let applied = 0;
    const stale: DpHit[] = [];

    const patch = (addr: WidgetAddr, w: WidgetConfig): WidgetConfig => {
        const list = byWidget.get(`${addrKey(addr)}|${w.id}`);
        if (!list) return w;
        let next = w;
        for (const h of list) {
            const current = h.path.reduce<unknown>(
                (o, p) => (o && typeof o === 'object' ? (o as Record<string | number, unknown>)[p] : undefined),
                next,
            );
            if (current !== h.before) {
                stale.push(h);
                continue;
            }
            next = setAt(next, h.path, h.after);
            applied++;
        }
        return next;
    };
    const patchList = (addr: WidgetAddr, list: WidgetConfig[]): WidgetConfig[] => {
        let changed = false;
        const out = list.map((w) => {
            const n = patch(addr, w);
            if (n !== w) changed = true;
            return n;
        });
        return changed ? out : list;
    };

    const layouts = trees.layouts.map((l) => {
        let lc = false;
        const sections = l.sections.map((sec) => {
            let sc = false;
            const tabs = sec.tabs.map((tab) => {
                const widgets = patchList(
                    { store: 'dashboard', layoutId: l.id, sectionId: sec.id, tabId: tab.id },
                    tab.widgets,
                );
                if (widgets === tab.widgets) return tab;
                sc = true;
                return { ...tab, widgets };
            });
            if (!sc) return sec;
            lc = true;
            return { ...sec, tabs };
        });
        return lc ? { ...l, sections } : l;
    });

    let defsChanged = false;
    const defs: Record<string, WidgetConfig[]> = {};
    for (const [defId, children] of Object.entries(trees.defs)) {
        const next = patchList({ store: 'groupDefs', defId }, children);
        if (next !== children) defsChanged = true;
        defs[defId] = next;
    }

    const views = trees.views.map((v) => {
        const widgets = patchList({ store: 'popups', viewId: v.id }, v.widgets);
        return widgets === v.widgets ? v : { ...v, widgets };
    });

    return {
        trees: { layouts, defs: defsChanged ? defs : trees.defs, views },
        applied,
        stale,
    };
}

/** Every string a widget holds, at any depth — what a published copy may legitimately name. */
export function widgetStrings(widget: WidgetConfig): Set<string> {
    const out = new Set<string>();
    const walk = (v: unknown): void => {
        if (typeof v === 'string') out.add(v);
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(walk);
    };
    walk(widget);
    return out;
}

/**
 * A config the adapter reads (timer / countdown `…config`, published from the widget)
 * with the queries applied to its whole-value ids. A mapped id is only taken over when
 * the stored widget holds it now (`allowed`) — after an undo nothing changes.
 * Returns the same reference when nothing did.
 */
export function remapPublished<T>(value: T, queries: ReplaceQuery[], allowed: Set<string>): T {
    if (typeof value === 'string') {
        for (const q of queries) {
            const m = mapWholeValue(value, q);
            if (m !== null && allowed.has(m)) return m as unknown as T;
        }
        return value;
    }
    if (Array.isArray(value)) {
        let changed = false;
        const out = value.map((v) => {
            const n = remapPublished(v, queries, allowed);
            if (n !== v) changed = true;
            return n;
        });
        return (changed ? out : value) as unknown as T;
    }
    if (value && typeof value === 'object') {
        let changed = false;
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            const n = remapPublished(v, queries, allowed);
            if (n !== v) changed = true;
            out[k] = n;
        }
        return (changed ? out : value) as T;
    }
    return value;
}

/**
 * Every bare datapoint id some widget reads — whole-value fields and template bindings
 * alike, a JSON path suffix (`?soc`) stripped. Used by "Gerät hinzufügen" to tell which
 * devices are already on the dashboard (#1098). Loose on purpose: any string with a dot
 * counts, so an unknown option name is never missed; a stray non-id string only adds a
 * key nobody looks up.
 */
export function collectUsedDpIds(trees: ConfigTrees): Set<string> {
    const used = new Set<string>();
    for (const site of collectWidgetSites(trees)) {
        forEachString(site.widget, (_path, value) => {
            const v = value.trim();
            if (!v) return;
            if (v.includes('.') && !/\s/.test(v)) used.add(baseDpId(v));
            if (v.includes('{')) for (const ref of extractTemplateDpRefs(v)) used.add(baseDpId(ref));
        });
    }
    return used;
}
