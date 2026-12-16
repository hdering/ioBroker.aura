#!/usr/bin/env node
/**
 * Generates the machine-readable AURA widget schema.
 *
 *   node tools/schema/gen-widget-schema.mjs [--check]
 *
 * Output: public/ai/aura-widget-schema.json (copied to www/ai/… by the build,
 * so it is servable at <aura>/ai/aura-widget-schema.json).
 *
 * The schema describes every widget type an AURA dashboard can hold — its label,
 * default size, available layouts and the option keys it evaluates — so that a
 * language model can produce a valid widget/tab JSON for the existing import
 * dialog ("Widget importieren") without having to read the source.
 *
 * Three sources, in descending order of trust:
 *   1. widgetRegistry.tsx + widgetLayouts.ts — bundled and executed, so the
 *      labels, sizes and layout lists can never drift from the app.
 *   2. A named options interface where the widget has one (StatusOverviewOptions,
 *      AutoListOptions, …) — field types and JSDoc taken verbatim.
 *   3. The option reads in the widget component itself (see extract-options.mjs).
 *
 * On top of that sits the hand-written overlay (widget-schema-overlay.mjs) for
 * descriptions and corrections. `--check` fails when the committed JSON is stale.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

import { SourceIndex } from './ts-source-index.mjs';
import { extractOptionKeys, readWidgetMap, optionsInterfaceName } from './extract-options.mjs';
import {
    KEY_DESCRIPTIONS,
    KEY_TYPES,
    TYPE_NOTES,
    WIDGET_OPTION_NOTES,
    DROP_KEYS,
    EXTRA_OPTIONS,
    UNIVERSAL_OPTIONS,
    OPTION_INHERITS,
} from './widget-schema-overlay.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SRC = path.join(ROOT, 'src-vis');
const WIDGETS_DIR = path.join(SRC, 'components/widgets');
const OUT_FILE = path.join(ROOT, 'public/ai/aura-widget-schema.json');
const OWNERS_FILE = path.join(SRC, 'data/widgetOptionOwners.generated.ts');
const CACHE_DIR = path.join(ROOT, 'node_modules/.cache');

/** A key read by at least this many widgets is hoisted into `commonOptions`. */
const COMMON_MIN = 6;

// ── 1. Registry + layout list, executed rather than parsed ────────────────────

async function loadRegistry() {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const entry = path.join(CACHE_DIR, 'aura-schema-entry.ts');
    fs.writeFileSync(
        entry,
        [
            `export { WIDGET_REGISTRY, WIDGET_GROUPS, DEFAULT_CONDITION_SLOTS } from ${JSON.stringify(path.join(SRC, 'widgetRegistry').replace(/\\/g, '/'))};`,
            `export { getAvailableLayouts } from ${JSON.stringify(path.join(SRC, 'utils/widgetLayouts').replace(/\\/g, '/'))};`,
            `export { buildCustomGridFromLayout, customGridOptionPatch } from ${JSON.stringify(path.join(SRC, 'utils/customGridPresets').replace(/\\/g, '/'))};`,
            `export { COMPONENT_OPTIONS } from ${JSON.stringify(path.join(SRC, 'utils/customGridComponents').replace(/\\/g, '/'))};`,
        ].join('\n'),
    );

    // The registry imports lucide icon components purely to render them; the
    // schema only needs the `iconName` strings next to them. Stub the package so
    // the bundle stays tiny and does not depend on lucide's own build.
    const stubLucide = {
        name: 'stub-lucide',
        setup(build) {
            build.onResolve({ filter: /^lucide-react$/ }, () => ({ path: 'lucide', namespace: 'stub' }));
            build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
                contents: 'module.exports = new Proxy({}, { get: () => () => null });',
                loader: 'js',
            }));
        },
    };

    const outfile = path.join(CACHE_DIR, 'aura-schema-registry.mjs');
    await esbuild.build({
        entryPoints: [entry],
        outfile,
        bundle: true,
        format: 'esm',
        platform: 'node',
        logLevel: 'silent',
        plugins: [stubLucide],
    });
    return import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
}

/**
 * The custom grids the editor builds when a widget switches from one of its fixed
 * layouts to "custom" (#768), computed with the default options. They are the only
 * place a model learns which fields and components a widget hands to its custom
 * grid — and a far better start than an empty 3×3.
 */
function customFromLayout(reg, type) {
    const out = {};
    const patches = {};
    const withStatus = {};
    for (const layout of reg.getAvailableLayouts(type)) {
        const grid = reg.buildCustomGridFromLayout({ type, options: {} }, layout);
        if (!grid) continue;
        out[layout] = grid;
        // The same grid for a widget with status DPs: the editor then adds a
        // 'status-badges' cell. Built with the default options it has none, and a
        // model that took that grid lost every status symbol without a word.
        const status = reg.buildCustomGridFromLayout({ type, options: { batteryDp: 'x' } }, layout);
        if (status && JSON.stringify(status) !== JSON.stringify(grid)) withStatus[layout] = status;
        // Options the preset sets besides the grid (e.g. the knob's dialStyle).
        const patch = reg.customGridOptionPatch({ type, options: {} }, layout);
        if (patch) patches[layout] = patch;
    }
    if (!Object.keys(out).length) return {};
    return {
        customFromLayout: out,
        ...(Object.keys(withStatus).length ? { customFromLayoutWithStatus: withStatus } : {}),
        ...(Object.keys(patches).length ? { customFromLayoutOptions: patches } : {}),
    };
}

/**
 * Every `componentKey` a component cell of the type's custom grid can name: the cell editor's
 * choices plus whatever the editor's own grids use. aura_validate warns about any other key — such
 * a cell stays empty without a word.
 */
function customGridComponents(reg, type, fromLayout) {
    const keys = new Set((reg.COMPONENT_OPTIONS[type] ?? []).map((o) => o.key));
    for (const grid of Object.values(fromLayout.customFromLayout ?? {})) {
        for (const cell of grid.cells ?? []) {
            if (cell?.type === 'component' && cell.componentKey) {
                keys.add(cell.componentKey);
            }
        }
    }
    return keys.size ? { customGridComponents: [...keys].sort() } : {};
}

// ── 2. Type normalisation ─────────────────────────────────────────────────────

const PRIMITIVES = new Set(['string', 'number', 'boolean']);

/**
 * How deep named types are followed.
 *
 * Not a safety limit — cycles are already handled by registering a type in
 * `types` before its fields are visited. It only bounds how much a single option
 * can drag in. Two was too shallow: WidgetCondition arrives at depth 1, so its
 * own fields were normalised at depth 2 and ConditionClause, ConditionStyle,
 * MessageDraft and BadgeSize were left as bare names — referenced by the schema
 * and defined nowhere, which is worse than not mentioning them.
 */
const MAX_TYPE_DEPTH = 5;

/**
 * Split on commas that are not nested inside brackets, so `Record<string, X>`
 * inside a tuple stays one member.
 *
 * @param s
 */
function splitTopLevel(s, seps = ',') {
    const out = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if ('<[({'.includes(c)) {
            depth++;
        } else if ('>])}'.includes(c)) {
            depth--;
        } else if (seps.includes(c) && depth === 0) {
            out.push(s.slice(start, i).trim());
            start = i + 1;
        }
    }
    out.push(s.slice(start).trim());
    return out.filter(Boolean);
}

/** `{ a: 'x'; b?: number }` → one schema entry per field. */
function inlineObjectFields(body, index, types, depth) {
    const inner = body.trim().replace(/^\{/, '').replace(/\}$/, '');
    // A field of a multi-line literal may carry its own doc comment, and that is
    // where the sentence worth having lives. Lifted out BEFORE the split: a comma
    // in the prose ("default \"Geschlossen\", green") is a top-level comma, and it
    // tore the field it belonged to in half — the field was then dropped without
    // a word, which is how a documented literal ends up documented as `object`.
    const docs = [];
    const masked = inner.replace(/\/\*\*[\s\S]*?\*\//g, (block) => {
        docs.push(
            block
                .replace(/^\/\*\*|\*\/$/g, '')
                .replace(/\*/g, ' ')
                .replace(/\s+/g, ' ')
                .trim(),
        );
        return `#${docs.length - 1}#`;
    });
    const out = {};
    for (const raw of splitTopLevel(masked, ';,')) {
        const lead = raw.match(/^#(\d+)#/);
        const part = (lead ? raw.slice(lead[0].length) : raw).trim();
        const m = part.match(/^([A-Za-z_$][\w$]*)\s*(\?)?\s*:\s*(.+)$/);
        if (!m) {
            continue;
        }
        const [, name, optional, type] = m;
        const description = lead ? docs[Number(lead[1])] : null;
        out[name] = {
            ...normalizeType(type.trim(), index, types, depth + 1),
            ...(optional ? {} : { required: true }),
            ...(description ? { description } : {}),
        };
    }
    return out;
}

/**
 * A discriminated union of object literals — `ClickAction` is the one that hurt.
 *
 * It reached the schema as a bare `{ type: 'object' }` with a truncated `tsType`
 * next to it, so both aura_widget_schema and aura_types answered "object" and
 * nothing else. Every kind and every field of the most-used shared option was
 * undocumented; the only way to find `popup-view` or `link-tab` was to read a
 * widget somebody had already built.
 *
 * @param body the alias body, comments included
 * @param index the source index
 * @param types the registry to fill
 * @param depth recursion guard
 * @returns {null | {discriminator: string, variants: object[]}}
 */
function unionVariants(body, index, types, depth) {
    if (!body || !body.includes('|')) {
        return null;
    }
    const parts = splitTopLevel(body.replace(/^\|/, ''), '|');
    if (parts.length < 2) {
        return null;
    }
    const variants = [];
    let discriminator = null;
    // A member may carry its own doc comment — that is where the one sentence
    // explaining what the kind DOES lives. Written above the `|`, it lands at the
    // END of the previous part once the body is split, so it is carried forward.
    let pending = null;
    for (const raw of parts) {
        const lead = raw.match(/^\/\*\*([\s\S]*?)\*\//);
        let part = (lead ? raw.slice(lead[0].length) : raw).trim();
        const doc = lead ? lead[1] : pending;
        pending = null;
        const trail = part.match(/\/\*\*([\s\S]*?)\*\/\s*$/);
        if (trail) {
            pending = trail[1];
            part = part.slice(0, trail.index).trim();
        }
        if (!/^\{[\s\S]*\}$/.test(part)) {
            return null;
        }
        const fields = inlineObjectFields(part, index, types, depth);
        // The discriminator is the first field with a single literal value, and
        // it has to be the same field in every member.
        const key = Object.keys(fields).find(
            (k) => Array.isArray(fields[k].enum) && fields[k].enum.length === 1 && fields[k].required,
        );
        if (!key || (discriminator && key !== discriminator)) {
            return null;
        }
        discriminator = key;
        const value = fields[key].enum[0];
        delete fields[key];
        variants.push({
            value,
            ...(doc ? { description: doc.replace(/\*/g, ' ').replace(/\s+/g, ' ').trim() } : {}),
            ...(Object.keys(fields).length ? { fields } : {}),
        });
    }
    return { discriminator, variants };
}

/**
 * Turn a TypeScript type string into a schema entry, registering any named type
 * it references in `types` so the schema stays self-contained.
 *
 * @param raw
 * @param index
 * @param types
 * @param depth
 */
function normalizeType(raw, index, types, depth = 0) {
    if (!raw) {
        return {};
    }
    let t = String(raw)
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/\s*\|\s*undefined$/, '');

    // 'a' | 'b' | 'c'
    const parts = t.split('|').map((p) => p.trim());
    if (parts.length > 1 && parts.every((p) => /^'[^']*'$/.test(p))) {
        return { type: 'string', enum: parts.map((p) => p.slice(1, -1)) };
    }
    if (/^'[^']*'$/.test(t)) {
        return { type: 'string', enum: [t.slice(1, -1)] };
    }

    if (PRIMITIVES.has(t)) {
        return { type: t };
    }
    if (t === 'unknown' || t === 'any') {
        return {};
    }
    // An inline object type. With the whole literal in hand — the field reader
    // joins a multi-line one — it is expanded into fields like a named type:
    // `{ type: 'object' }` was the answer for `contactAppearance`,
    // `CustomCell.entries` and `MessageDraft.actions`, so their fields could only
    // be found by reading the source. Only a literal that arrived truncated (an
    // unbalanced brace) still falls back to the bare object.
    if (t.startsWith('{')) {
        // `{ … }[]` is a list of them — the shape `CustomCell.entries` and
        // `MessageDraft.actions` are declared in.
        const list = t.match(/^(\{.*\})\s*\[\]$/);
        const body = list ? list[1] : t;
        const balanced = body.endsWith('}') && (body.match(/\{/g) ?? []).length === (body.match(/\}/g) ?? []).length;
        if (balanced && depth < MAX_TYPE_DEPTH) {
            const fields = inlineObjectFields(body, index, types, depth);
            if (Object.keys(fields).length) {
                const spec = { type: 'object', fields };
                return list ? { type: 'array', items: spec } : spec;
            }
        }
        return { type: 'object' };
    }

    // string | number — an option that legitimately accepts either.
    if (parts.length > 1 && parts.every((p) => PRIMITIVES.has(p))) {
        return { type: parts };
    }

    // A union mixing literals, primitives and named string unions:
    //   BadgeSize          = 'sm' | 'md' | 'lg' | number
    //   ListFilterOperator = ConditionOperator | 'empty' | 'notEmpty'
    // Expanding the named members turns the second into a plain enum; the first
    // keeps both halves, with the convention that a STRING value must be one of
    // `enum` while the other entries in `type` are accepted as they are.
    if (parts.length > 1) {
        const literals = [];
        const primitives = [];
        let expandable = true;
        for (const part of parts) {
            if (/^'[^']*'$/.test(part)) {
                literals.push(part.slice(1, -1));
            } else if (PRIMITIVES.has(part)) {
                primitives.push(part);
            } else {
                const members = /^[A-Za-z_$][\w$]*$/.test(part) ? index.stringUnion(part) : null;
                if (members) {
                    literals.push(...members);
                } else {
                    expandable = false;
                    break;
                }
            }
        }
        if (expandable && literals.length) {
            const uniqueLiterals = [...new Set(literals)];
            return primitives.length
                ? { type: [...new Set(['string', ...primitives])], enum: uniqueLiterals }
                : { type: 'string', enum: uniqueLiterals };
        }

        // String literals plus ONE named object type — `RowClickSetting = ClickAction |
        // 'auto'`. Came out as a bare tsType, so `rowClickAction` had no type at all and
        // aura_types answered "Keinen Typ RowClickSetting". A string must be one of
        // `enum`; an object is checked against `objectRef`.
        const named = parts.filter((p) => !/^'[^']*'$/.test(p));
        const lits = parts.filter((p) => /^'[^']*'$/.test(p)).map((p) => p.slice(1, -1));
        if (named.length === 1 && lits.length && /^[A-Za-z_$][\w$]*$/.test(named[0]) && depth < MAX_TYPE_DEPTH) {
            const obj = normalizeType(named[0], index, types, depth + 1);
            if (obj.ref && types[obj.ref] && types[obj.ref].type === 'object') {
                return { type: ['string', 'object'], enum: lits, objectRef: obj.ref };
            }
        }
    }

    // [number, string] — a fixed-length tuple, e.g. one colour threshold.
    const tuple = t.match(/^\[(.+)\]$/);
    if (tuple) {
        return {
            type: 'array',
            tuple: splitTopLevel(tuple[1]).map((p) => normalizeType(p, index, types, depth + 1)),
        };
    }

    // Foo[] / Array<Foo>
    const arr = t.match(/^(.+)\[\]$/) ?? t.match(/^Array<(.+)>$/);
    if (arr) {
        const items = normalizeType(arr[1], index, types, depth + 1);
        return { type: 'array', items };
    }

    // SomeInterface['field']
    const indexed = t.match(/^([A-Za-z_$][\w$]*)\['([^']+)'\]$/);
    if (indexed) {
        const fields = index.interfaceFields(indexed[1]);
        const field = fields[indexed[2]];
        if (field) {
            return normalizeType(field.type, index, types, depth + 1);
        }
        return { type: 'string' };
    }

    // Partial<Record<K, V>> / Record<K, V> where K is a string union: expand it
    // into one optional field per member.
    //
    // This is how `conditions[].elements` is declared
    // (Partial<Record<ConditionPart, ConditionElement>>), and as a bare "object"
    // it was the single most useful option in the whole schema with its shape
    // documented nowhere — the keys (icon/title/value) and their fields only
    // appeared inside one recipe, so a model either copied that recipe or left
    // the option alone.
    const record = t.match(/^(?:Partial<\s*)?Record<\s*([A-Za-z_$][\w$]*)\s*,\s*(.+?)\s*>\s*>?$/);
    if (record) {
        const keys = index.stringUnion(record[1]);
        if (keys && keys.length) {
            const valueSpec = normalizeType(record[2], index, types, depth + 1);
            return {
                type: 'object',
                tsType: t,
                fields: Object.fromEntries(keys.map((k) => [k, { ...valueSpec }])),
            };
        }
    }

    // Other generics — keep the source text, it is more informative to a reader
    // than a bare "object".
    if (/[<>{]/.test(t)) {
        return { type: 'object', tsType: t };
    }

    // A named alias or interface.
    const union = index.stringUnion(t);
    if (union) {
        types[t] ??= { type: 'string', enum: union };
        return { type: 'string', ref: t };
    }
    if (depth < MAX_TYPE_DEPTH && !types[t]) {
        const fields = index.interfaceFields(t);
        if (Object.keys(fields).length) {
            types[t] = { type: 'object', fields: {} };
            for (const [k, f] of Object.entries(fields)) {
                types[t].fields[k] = {
                    ...normalizeType(f.type, index, types, depth + 1),
                    ...(f.optional ? {} : { required: true }),
                    ...(f.description ? { description: f.description } : {}),
                };
            }
        }
    }

    // A union of object literals telling one shape from the next by a literal
    // field: `type ClickAction = { kind: 'none' } | { kind: 'link-tab'; … }`.
    if (depth < MAX_TYPE_DEPTH && !types[t]) {
        const union2 = unionVariants(index.typeAliasBody(t), index, types, depth);
        if (union2) {
            types[t] = { type: 'object', discriminator: union2.discriminator, variants: union2.variants };
        }
    }

    // An alias that is neither a union of literals nor an object — a tuple, for
    // instance (`type ColorThreshold = [number, string]`). Resolve it one level.
    if (depth < MAX_TYPE_DEPTH && !types[t]) {
        const alias = index.typeAliasBody(t);
        if (alias && alias !== t && !alias.startsWith('{')) {
            // A plain alias to another named type (ElementConditionRule =
            // CellConditionRule) resolves to that type rather than to a dead name.
            const resolved = normalizeType(alias, index, types, depth + 1);
            if (resolved.type) {
                types[t] = resolved.ref ? types[resolved.ref] : resolved;
            }
        }
    }

    return types[t] ? { type: types[t].type, ref: t } : { tsType: t };
}

// ── 3. Per-widget option collection ───────────────────────────────────────────

/**
 * Option keys ending in …Dp / …Datapoint hold an ioBroker state id. Flagging
 * them is the single most useful hint in the whole schema: it tells a generator
 * that the value must be an id that exists, not free text it may invent.
 *
 * The name decides the TYPE here too, not just the flag. A `…Dp` option is a
 * state id in every one of them, and the source reader cannot always see that:
 * `!!o.nextDp` is a truthiness test, so the inference read "boolean, default
 * false" — and the mediaplayer's next/prev/shuffle/repeat arrived in the schema
 * as booleans while the frontend's own device detection writes ids into them.
 * The result was a widget type nothing could write at all: every payload came
 * back as `Option "nextDp": string übergeben, erwartet boolean`. `playDp` and
 * `pauseDp` were the other half of the same miss — no type at all, so they were
 * never checked for being an id either.
 *
 * Verified against the whole generated schema: the only keys this rule changes
 * are those six. An enum is left alone — that is a named set of values, not an id.
 *
 * @param options
 */
function markDatapointKeys(options) {
    for (const [key, entry] of Object.entries(options)) {
        if (!DP_KEY.test(key) || entry.enum) {
            continue;
        }
        if (entry.type !== 'string') {
            // A boolean default came from the truthiness test, not from a value
            // anybody stores — carrying it over would advertise `false` as the
            // way to say "no datapoint".
            if (typeof entry.default === 'boolean') {
                delete entry.default;
            }
            entry.type = 'string';
        }
        entry.datapoint = true;
    }
    return options;
}

/**
 * `…Dp`, `…DpId`, `…Datapoint`, `datapoint` and `datapointId`, in options and in
 * fields alike.
 *
 * `datapointId` had to be spelled out: it is the field an eCharts series holds its
 * state id in, and "ends in Id" is not a datapoint rule — so the one place where
 * a dashboard carries a dozen ids in one option went entirely unchecked. A bare
 * `dp` is the same story from the other side: badges, chips, carousel items and
 * slider actions all hold their datapoint there, and none of them was reachable
 * by a rule that only knew the `…Dp` suffix.
 */
const DP_KEY = /(?:Dp|DpId|Datapoint|DatapointId)$|^(dp|datapoint(Id)?)$/;

/**
 * The same flag inside the named types.
 *
 * Only widget options carried it, and the datapoints that actually go wrong are
 * one level down: `statusDp` on a list entry, `datapoint` on a condition clause,
 * `latDp` on a map marker. A typo there produced a row that silently shows
 * nothing, with no validator anywhere to name it.
 *
 * `id` is deliberately NOT covered even where it holds a state id: on a list
 * entry it holds one, on a divider row and on every rule type it is a synthetic
 * key, and a flag that cannot tell them apart would refuse valid dividers.
 * aura_review checks those, where a wrong guess costs a remark rather than a
 * rejected write.
 *
 * @param types the collected named types, edited in place
 */
/**
 * Keys that hold a CSS colour.
 *
 * The flag exists so the one sentence about what a colour value may be — a
 * theme token, a light/dark pair (#689) — is stated ONCE in the notes instead of
 * being repeated in eighty descriptions that would drift apart. Suffix-based
 * like DP_KEY, plus the handful that spell it differently.
 */
const COLOR_KEY = /(?:Colors?|Colour|Bg)$|^(colors?|bg)$/;

/**
 * Same flag, both in widget options and inside the named types (a cell's
 * `trueColor`, an entry's `iconColor`, a series' `color`).
 *
 * Only string-valued keys: `colorThresholds` is a LIST of rules, `colorMode`
 * picks a datapoint layout, and marking either as "a colour goes here" would
 * invite a model to write `#ff0000` into an array.
 *
 * @param fields the collected option/field map, edited in place
 */
function markColorKeys(fields) {
    let marked = 0;
    for (const [key, field] of Object.entries(fields || {})) {
        if (field && field.type === 'string' && !field.enum && COLOR_KEY.test(key)) {
            field.color = true;
            marked++;
        }
    }
    return marked;
}

/**
 * The colour flag inside the named types, mirroring markDatapointFields.
 *
 * @param types the collected named types, edited in place
 */
function markColorFields(types) {
    let marked = 0;
    for (const t of Object.values(types)) {
        marked += markColorKeys(t.fields);
        for (const v of t.variants || []) {
            marked += markColorKeys(v.fields);
        }
    }
    return marked;
}

function markDatapointFields(types) {
    let marked = 0;
    const mark = (fields) => {
        for (const [key, field] of Object.entries(fields || {})) {
            if (field && field.type === 'string' && !field.enum && DP_KEY.test(key)) {
                field.datapoint = true;
                marked++;
            }
        }
    };
    for (const t of Object.values(types)) {
        mark(t.fields);
        // The members of a discriminated union hold them too: `dp` on
        // popup-view / popup-json / popup-image is a real state id.
        for (const v of t.variants || []) {
            mark(v.fields);
        }
    }
    return marked;
}

function collectWidgetOptions(type, file, index, types, otherWidgetFiles) {
    const options = {};

    // 3a. A named options interface, where one exists.
    const ifaceName = file ? optionsInterfaceName(file) : null;
    if (ifaceName) {
        for (const [key, field] of Object.entries(index.interfaceFields(ifaceName))) {
            options[key] = {
                ...normalizeType(field.type, index, types),
                ...(field.description ? { description: field.description } : {}),
                ...(field.optional ? {} : { required: true }),
                source: 'interface',
            };
        }
    }

    // 3b. The reads in the component. Fills in defaults the interface does not
    //     carry and adds keys that never made it into one.
    if (file) {
        for (const [key, info] of Object.entries(extractOptionKeys(file, WIDGETS_DIR, { otherWidgetFiles }))) {
            const existing = options[key];
            if (existing) {
                if (existing.default === undefined && info.default !== undefined) {
                    existing.default = info.default;
                }
                continue;
            }
            options[key] = {
                ...normalizeType(info.type, index, types),
                ...(info.default !== undefined ? { default: info.default } : {}),
                source: 'component',
            };
        }
    }

    // 3c. Options the WidgetFrame wrapper reads for EVERY widget. The reader only
    //     walks components/widgets/, so it cannot see them.
    for (const [key, entry] of Object.entries(UNIVERSAL_OPTIONS)) {
        const { ts, ...rest } = entry;
        options[key] = { ...normalizeType(ts, index, types), ...rest, source: 'universal' };
    }

    // 3d. Overlay: drop misreads, add what the readers cannot see, annotate.
    for (const key of DROP_KEYS[type] ?? []) {
        delete options[key];
    }
    for (const [key, entry] of Object.entries(EXTRA_OPTIONS[type] ?? {})) {
        options[key] = { ...(options[key] ?? {}), ...entry, source: 'overlay' };
    }
    for (const [key, entry] of Object.entries(options)) {
        if (KEY_TYPES[key]) {
            Object.assign(entry, normalizeType(KEY_TYPES[key], index, types));
        }
        if (KEY_DESCRIPTIONS[key]) {
            entry.description = KEY_DESCRIPTIONS[key];
        }
    }
    const stale = [];
    for (const [key, note] of Object.entries(WIDGET_OPTION_NOTES[type] ?? {})) {
        if (options[key]) {
            // `ownWording` survives into the hoisting step below: a note written for ONE widget
            // must not be traded for the shared wording just because the type and default match.
            options[key] = { ...options[key], ...note, ...(note.description ? { ownWording: true } : {}) };
        } else {
            stale.push(`${type}.${key}`);
        }
    }

    markColorKeys(options);
    return { options: markDatapointKeys(options), stale };
}

// ── 4. Assembly ───────────────────────────────────────────────────────────────

/**
 * Same value domain — the precondition for describing a key once, centrally.
 *
 * @param a
 * @param b
 */
function sameDomain(a, b) {
    return a.type === b.type && a.ref === b.ref && JSON.stringify(a.enum) === JSON.stringify(b.enum);
}

/**
 * Same domain AND same default, so a widget can defer to the shared entry.
 *
 * @param a
 * @param b
 */
function sameShape(a, b) {
    return sameDomain(a, b) && JSON.stringify(a.default) === JSON.stringify(b.default);
}

/**
 * The value at least half of the entries agree on, else undefined.
 *
 * @param entries
 */
function majorityDefault(entries) {
    const votes = new Map();
    for (const e of entries) {
        const k = JSON.stringify(e.default ?? null);
        votes.set(k, (votes.get(k) ?? 0) + 1);
    }
    const [best, count] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
    return count * 2 >= entries.length ? JSON.parse(best) : undefined;
}

async function build() {
    const reg = await loadRegistry();
    const index = new SourceIndex(SRC);
    const widgetMap = readWidgetMap(WIDGETS_DIR);
    const types = {};

    const perWidget = {};
    const staleNotes = [];
    // Every widget component file, resolved once: walking into one while reading
    // another widget's options would attribute its options to the wrong type.
    // The static list imports a single helper from the dynamic list, and that was
    // enough to hand it twenty options it never reads.
    const widgetFiles = new Map(Object.entries(widgetMap).map(([type, file]) => [type, path.resolve(file)]));
    for (const meta of reg.WIDGET_REGISTRY) {
        const otherWidgetFiles = new Set(
            [...widgetFiles].filter(([type]) => type !== meta.type).map(([, file]) => file),
        );
        const { options, stale } = collectWidgetOptions(
            meta.type,
            widgetMap[meta.type] ?? null,
            index,
            types,
            otherWidgetFiles,
        );
        perWidget[meta.type] = { meta, options };
        staleNotes.push(...stale);
    }
    // A widget that renders another widget's component (the device card is a
    // GroupWidget inside two contexts) reads that widget's options too — the walk
    // above stops at other widget files on purpose, so they are folded in here.
    for (const [type, base] of Object.entries(OPTION_INHERITS)) {
        if (perWidget[type] && perWidget[base]) {
            perWidget[type].options = { ...perWidget[base].options, ...perWidget[type].options };
        }
    }

    // Hoist option keys that most widgets share (showTitle, iconSize, …) into a
    // single block. Without this, ~40 % of the file is the same dozen keys
    // repeated 55 times — and the whole point is to fit in a prompt.
    const tally = new Map();
    for (const { options } of Object.values(perWidget)) {
        for (const [key, entry] of Object.entries(options)) {
            const list = tally.get(key) ?? [];
            list.push(entry);
            tally.set(key, list);
        }
    }
    const commonOptions = {};
    for (const [key, entries] of tally) {
        if (entries.length < COMMON_MIN) {
            continue;
        }
        // Agreement is on the value domain, not on the default: `showTitle` means
        // the same everywhere even where one widget defaults it to false.
        const ref = entries.find((e) => e.description) ?? entries[0];
        const agreeing = entries.filter((e) => sameDomain(e, ref));
        if (agreeing.length < COMMON_MIN) {
            continue;
        }
        const dflt = majorityDefault(agreeing);
        commonOptions[key] = {
            type: ref.type,
            ...(ref.enum ? { enum: ref.enum } : {}),
            ...(ref.ref ? { ref: ref.ref } : {}),
            ...(ref.items ? { items: ref.items } : {}),
            ...(dflt !== undefined && dflt !== null ? { default: dflt } : {}),
            ...(ref.datapoint ? { datapoint: true } : {}),
            description: KEY_DESCRIPTIONS[key] ?? ref.description,
        };
    }

    const widgets = {};
    const missingDesc = [];
    for (const type of Object.keys(perWidget).sort()) {
        const { meta, options } = perWidget[type];
        const common = [];
        const own = {};
        for (const key of Object.keys(options).sort()) {
            const entry = options[key];
            const shared = commonOptions[key];
            // `onlyLayouts` is the one annotation that must NOT be hoisted away:
            // it says this widget reads the key on some layouts only, and folding
            // the key into the shared block would advertise it unconditionally —
            // the "accepted and silently ignored" case the whole file exists to
            // prevent (mediaplayer.showTitle).
            if (shared && sameShape(entry, shared) && !entry.onlyLayouts && !entry.ownWording) {
                common.push(key);
                continue;
            }
            const { source, ownWording, ...rest } = entry;
            // Same key, different default (or a widget-specific note): keep the
            // entry here but let it inherit the shared wording.
            if (shared && sameDomain(entry, shared) && !rest.description) {
                rest.description = shared.description;
            }
            if (!rest.description) {
                missingDesc.push(`${type}.${key}`);
            }
            own[key] = rest;
        }
        widgets[type] = {
            label: meta.label,
            group: meta.widgetGroup,
            addMode: meta.addMode,
            ...(meta.hint ? { hint: meta.hint } : {}),
            ...(meta.hidden ? { deprecated: true } : {}),
            defaultSize: { w: meta.defaultW, h: meta.defaultH },
            layouts: reg.getAvailableLayouts(type),
            ...customFromLayout(reg, type),
            ...customGridComponents(reg, type, customFromLayout(reg, type)),
            conditionSlots: meta.conditionSlots ?? reg.DEFAULT_CONDITION_SLOTS,
            ...(meta.popupDefaults ? { popupOptionKeys: Object.keys(meta.popupDefaults) } : {}),
            commonOptions: common,
            options: own,
        };
    }

    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const schema = {
        $meta: {
            name: 'AURA widget schema',
            auraVersion: pkg.version,
            generator: 'tools/schema/gen-widget-schema.mjs',
            purpose:
                'Describes every AURA widget type so a JSON widget/tab config can be generated ' +
                'and pasted into the dashboard editor ("Widget importieren").',
            usage: [
                'A widget object needs id, type, title, datapoint and gridPos.',
                'gridPos is in grid cells, not pixels: x/w are columns, y/h are rows. The column count is NOT ' +
                    'fixed — it follows the dashboard width and the configured horizontal snap, so take it from the prompt.',
                'options accepts the keys under widgets.<type>.options plus every key ' +
                    'listed in widgets.<type>.commonOptions (defined once under commonOptions).',
                'layout must be one of widgets.<type>.layouts; omit it for "default".',
                'For layout "custom", widgets.<type>.customFromLayout.<layout> (where present) is the grid the editor ' +
                    'builds from that fixed layout — start from it as options.customGrid and add or change rows; its ' +
                    'cells name the fields and components the widget provides.',
                'widgets.<type>.customGridComponents lists every componentKey a cell of type "component" may name ' +
                    '(plus "status-item:<id>" for own status symbols); any other key renders an empty cell.',
                'An option marked "datapoint": true must be an existing ioBroker state id — never invent one.',
                'Names referenced as "ref" are defined under types.',
                'A missing "description" means the key is only documented by its name, type and default.',
                'An option marked "color": true takes any CSS colour — "#rrggbb", "#rrggbbaa", "rgb(...)" — or ' +
                    'a theme token like "var(--accent)", which follows the light or dark design by itself ' +
                    'and is the better answer whenever no exact colour is required.',
                'A colour option may also carry ONE COLOUR PER BRIGHTNESS: "light-dark(<hell>, <dunkel>)", e.g. ' +
                    '"light-dark(#1e3a8a, #93c5fd)". The frontend picks the half that matches the theme being ' +
                    'rendered. Use it when a fixed colour would vanish on one of the two designs; a pair whose ' +
                    'halves are equal is pointless — write the single colour instead.',
                'A colour option may also take its colour FROM A DATAPOINT: the whole value is "{<state id>}" or ' +
                    '"[[<state id>]]", e.g. "{wled.0.seg.0.col}" — also as one half of a pair: ' +
                    '"light-dark(#000000, {wled.0.col})". The state may hold "#rrggbb", "rrggbb", "r,g,b", ' +
                    '"[r,g,b]", {"r","g","b"} or an integer 0xRRGGBB; anything else falls back to the default ' +
                    'colour. Only a value that is ENTIRELY the binding counts, and the id must be an existing state.',
            ],
        },
        widgetConfig: {
            id: { type: 'string', required: true, description: 'Eindeutige Id, z. B. "w-1712345678-a1b2".' },
            type: { type: 'string', required: true, description: 'Widget-Typ, Schlüssel aus "widgets".' },
            title: {
                type: 'string',
                required: true,
                description:
                    'Überschrift des Widgets. Ein Datenpunkt in doppelten eckigen Klammern zeigt seinen Wert, ' +
                    'z. B. "Wohnzimmer [[0_userdata.0.Temp]] °C" — der Titel folgt dem Wert live.',
            },
            datapoint: {
                type: 'string',
                required: true,
                description: 'ioBroker-State-Id. Leerstring bei Typen mit addMode "free" (Uhr, Überschrift, Gruppe …).',
            },
            gridPos: {
                type: 'object',
                required: true,
                description:
                    'Position und Größe in Rasterzellen: x/w Spalten, y/h Zeilen. Die Spaltenzahl ist nicht fest — ' +
                    'sie folgt der Dashboardbreite und der Raster-Einstellung und steht im Prompt.',
                fields: {
                    x: { type: 'number', required: true },
                    y: { type: 'number', required: true },
                    w: { type: 'number', required: true },
                    h: { type: 'number', required: true },
                },
            },
            layout: { type: 'string', description: 'Darstellungsvariante, siehe widgets.<type>.layouts.' },
            options: { type: 'object', description: 'Widget-spezifische Optionen, siehe widgets.<type>.' },
            mobileOrder: {
                type: 'number',
                description: 'Reihenfolge in der Mobilansicht (einspaltig, oder mobileCols Spalten).',
            },
            mobileCol: {
                type: 'number',
                description:
                    'Spalte in der mehrspaltigen Mobilansicht (Einstellung mobileCols > 1), 0-basiert, auf die Spaltenzahl gekappt. ' +
                    'Fehlt sie, füllt das Widget die Spalte mit den wenigsten Widgets.',
            },
            mobileWide: {
                type: 'boolean',
                description:
                    'true = volle Breite über alle Mobile-Spalten (eigenes Band), false = eine Spalte. ' +
                    'Fehlt sie, entscheidet die Desktop-Breite. Nur bei mobileCols > 1 wirksam.',
            },
            mobileBandCols: {
                type: 'number',
                description:
                    '1–4: dieses Widget beginnt einen neuen Spaltenblock der Mobilansicht mit eigener Spaltenzahl ' +
                    '(z. B. 4 Spalten oben, darunter ein Block mit 2). Gilt bis zum nächsten Band oder Block. ' +
                    'Fehlt sie, gilt mobileCols. Nur bei mobileCols > 1 wirksam.',
            },
            mobileBandWidths: {
                type: 'array',
                items: { type: 'number' },
                description:
                    'Spaltenanteile des Blocks, den dieses Widget mit mobileBandCols beginnt, eine Zahl 1–3 je Spalte ' +
                    '(z. B. [2, 1] = links zwei Drittel, rechts ein Drittel). Länge muss mobileBandCols entsprechen, ' +
                    'sonst gleich breite Spalten. Fehlt sie, sind alle Spalten gleich breit.',
            },
            tabletOrder: {
                type: 'number',
                description:
                    'Reihenfolge im mehrspaltigen Tablet-Fluss (Einstellung tabletBreakpoint/tabletCols). ' +
                    'Fehlt sie, gilt mobileOrder, sonst die Rasterposition.',
            },
            tabletCol: {
                type: 'number',
                description:
                    'Spalte im Tablet-Fluss, 0-basiert, auf die Spaltenzahl gekappt. ' +
                    'Fehlt sie, verteilt die Einstellung flowFill: count = Spalte mit den wenigsten Widgets ' +
                    '(ohne Zuordnung: abwechselnd), height = niedrigste Spalte, compact = so wenige Spalten wie nötig, ' +
                    'Block zentriert. Ein gesetztes tabletCol schließt den Block von compact aus. ' +
                    'Im Querformat mit weniger Spalten (Einstellung landscapeCols) zählt ein tabletCol jenseits der letzten Spalte als nicht gesetzt.',
            },
            tabletWide: {
                type: 'boolean',
                description:
                    'true = volle Breite über alle Tablet-Spalten, als eigenes Band zwischen den Spaltenblöcken; ' +
                    'false = eine Spalte. Fehlt sie, entscheidet die Desktop-Breite (füllt das Widget den Tab, ist es breit).',
            },
            tabletBandCols: {
                type: 'number',
                description:
                    '1–4: dieses Widget beginnt einen neuen Spaltenblock im Tablet-Fluss mit eigener Spaltenzahl. ' +
                    'Gilt bis zum nächsten Band oder Block; tabletCol wird auf diese Zahl gekappt. Fehlt sie, gilt tabletCols. ' +
                    'Im Querformat (landscapeCols) wird sie auf landscapeCols gekappt.',
            },
            tabletBandWidths: {
                type: 'array',
                items: { type: 'number' },
                description:
                    'Spaltenanteile des Blocks, den dieses Widget mit tabletBandCols beginnt, eine Zahl 1–3 je Spalte ' +
                    '(z. B. [2, 1] = links zwei Drittel, rechts ein Drittel; [1, 2, 1] = Mitte doppelt). Länge muss ' +
                    'tabletBandCols entsprechen, sonst gleich breite Spalten. Fehlt sie, sind alle Spalten gleich breit.',
            },
            // Sichtschutz eines einzelnen Widgets (Tresor-Scope "widget"). Steht oben am Widget, weil
            // `options` bei gesperrtem Widget im Tresor liegt und der Stummel diese Felder tragen muss.
            pinCode: {
                type: 'string',
                description:
                    'Sichtschutz: Id einer benannten PIN (Admin › Zugriffsschutz). Bis zur Eingabe zeigt das Widget ' +
                    'nur ein Schloss; Titel, Datenpunkte und Optionen liegen im Tresor des Adapters. Nur für Widgets ' +
                    'direkt in einem Tab. Das MCP kennt die PIN-Ids nicht — nur setzen, wenn der Nutzer die Id nennt, ' +
                    'dann zusammen mit pin "__aura_link__".',
            },
            pin: {
                type: 'string',
                description:
                    'Sichtschutz, intern: "__aura_link__" (PIN neu zuweisen) oder "__aura_keep__" (gespeicherte ' +
                    'behalten). Nie eine echte PIN.',
            },
            pinRelock: {
                type: 'string',
                enum: ['leave', 'session'],
                description:
                    'Sichtschutz: leave = sperrt beim Tab-Wechsel wieder (Standard), session = bis zum Neuladen.',
            },
            pinProtected: {
                type: 'boolean',
                description:
                    'Vom Adapter gesetzt: dieses Widget ist nur der Platzhalter eines gesperrten Widgets. Inhalt ' +
                    'liegt im Tresor; das MCP ändert nur Position und Größe.',
            },
            pinLength: { type: 'number', description: 'Vom Adapter gesetzt: Stellenzahl der PIN fürs Tastenfeld.' },
        },
        groups: reg.WIDGET_GROUPS,
        commonOptions,
        types,
        widgets,
    };

    const dpFields = markDatapointFields(types);
    markColorFields(types);

    // A sentence about the whole type, where the shape alone leaves the reader's
    // real question open (ClickAction: "and which one writes a datapoint?").
    for (const [name, note] of Object.entries(TYPE_NOTES)) {
        if (types[name]) {
            types[name].description = note;
        }
    }

    return { schema, missingDesc, staleNotes, dpFields };
}

// ── 5. CLI ────────────────────────────────────────────────────────────────────

/**
 * Option keys that can hold datapoint ids (a DP-named key, or an array/object that
 * may carry `dp` fields inside) and are read by only some widget types — mapped to
 * those types. The frontend uses it to tell a leftover from another type (a
 * mediaplayer's `chips` on a value widget) from a field the widget really reads:
 * the datapoint check skips leftovers, a type switch drops them.
 * Shared keys (`commonOptions`) are left out — they are never treated as foreign.
 */
function renderOptionOwners(schema) {
    const common = new Set(Object.keys(schema.commonOptions));
    const isDpName = (k) =>
        k === 'datapoint' ||
        k === 'dp' ||
        k === 'datapointId' ||
        k.endsWith('Dp') ||
        k.endsWith('Datapoint') ||
        k.endsWith('DpId');
    const owners = {};
    for (const [type, w] of Object.entries(schema.widgets)) {
        for (const [key, def] of Object.entries(w.options ?? {})) {
            if (common.has(key)) continue;
            if (!isDpName(key) && def?.type !== 'array' && def?.type !== 'object') continue;
            (owners[key] ??= []).push(type);
        }
    }
    const lines = Object.keys(owners)
        .sort()
        .map((key) => {
            const name = /^[A-Za-z_$][\w$]*$/.test(key) ? key : `'${key}'`;
            return `    ${name}: [${owners[key]
                .sort()
                .map((t) => `'${t}'`)
                .join(', ')}],`;
        });
    return [
        '/* eslint-disable */',
        '// AUTO-GENERATED by tools/schema/gen-widget-schema.mjs — do not edit by hand (npm run schema).',
        '// Datapoint-bearing option keys read by only some widget types, and those types.',
        '',
        'export const WIDGET_OPTION_OWNERS: Readonly<Record<string, readonly string[]>> = {',
        ...lines,
        '};',
        '',
    ].join('\n');
}

const { schema, missingDesc, staleNotes, dpFields } = await build();
const json = `${JSON.stringify(schema, null, 2)}\n`;
const ownersTs = renderOptionOwners(schema);
const check = process.argv.includes('--check');

if (check) {
    const current = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : '';
    if (current !== json) {
        console.error('aura-widget-schema.json is stale — run: npm run schema');
        process.exit(1);
    }
    const currentOwners = fs.existsSync(OWNERS_FILE) ? fs.readFileSync(OWNERS_FILE, 'utf8') : '';
    if (currentOwners !== ownersTs) {
        console.error('widgetOptionOwners.generated.ts is stale — run: npm run schema');
        process.exit(1);
    }
    console.log('aura-widget-schema.json is up to date.');
} else {
    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    fs.writeFileSync(OUT_FILE, json);
    fs.writeFileSync(OWNERS_FILE, ownersTs);
    const widgetCount = Object.keys(schema.widgets).length;
    const optionCount = Object.values(schema.widgets).reduce(
        (n, w) => n + Object.keys(w.options).length + w.commonOptions.length,
        0,
    );
    console.log(
        `${path.relative(ROOT, OUT_FILE).replace(/\\/g, '/')}: ${widgetCount} widgets, ` +
            `${optionCount} options (${Object.keys(schema.commonOptions).length} shared), ` +
            `${Object.keys(schema.types).length} types, ${(json.length / 1024).toFixed(0)} KB`,
    );
    console.log(`ohne Beschreibung: ${missingDesc.length}, Datenpunkt-Felder markiert: ${dpFields}`);
    if (staleNotes.length) {
        console.warn(`Overlay-Notizen ohne passenden Schluessel (${staleNotes.length}): ${staleNotes.join(', ')}`);
    }
    if (process.argv.includes('--report')) {
        const byType = {};
        for (const entry of missingDesc) {
            const [t, k] = entry.split('.');
            (byType[t] ??= []).push(k);
        }
        for (const [t, keys] of Object.entries(byType).sort((a, b) => b[1].length - a[1].length)) {
            console.log(`  ${t.padEnd(16)} ${String(keys.length).padStart(3)}  ${keys.join(' ')}`);
        }
    }
}
