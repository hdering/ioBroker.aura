'use strict';

/**
 * Guards the generated AI widget schema (public/ai/aura-widget-schema.json).
 *
 * The schema is what a language model reads to produce an importable widget or
 * tab JSON, so a gap in it does not fail loudly — it just makes the model invent
 * an option that silently does nothing. These checks turn that into a red test:
 *
 *   1. It covers exactly the widget types the app knows.
 *   2. Every layout it offers is a real WidgetLayout.
 *   3. Every `ref` and every `commonOptions` entry resolves.
 *   4. Every option key used by a REAL config (the screenshot harness) exists in
 *      the schema for that type. This is the check with teeth: it caught
 *      `gauge.min` / `gauge.max` / `header.title` being set on widgets that never
 *      read them.
 *
 * Freshness (schema vs. current sources) is a separate step: `npm run schema:check`.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const SCHEMA_PATH = 'public/ai/aura-widget-schema.json';
const schema = JSON.parse(read(SCHEMA_PATH));

// ── 0b. The wrapper's options reach every widget ─────────────────────────────
// conditions, badges, click actions and transparency are read by WidgetFrame, not
// by the widget components, so the source reader cannot see them: it walks
// components/widgets/ only. Left out, a model concludes that only the few widgets
// that happen to read `transparent` themselves can be transparent, and that
// conditions and click actions do not exist at all.
const frame = read('src-vis/components/layout/WidgetFrame.tsx');
const UNIVERSAL = ['conditions', 'badges', 'clickAction', 'transparent', 'transparency', 'styleOverride'];

/**
 * Does `src` read `config.options.<key>` as a whole word?
 *
 * A plain includes() would also accept `config.options.conditionsRenamed`, which
 * is precisely the case this guard exists to catch — so the character after the
 * key has to be checked.
 */
function readsOption(src, key) {
    // `baseConfig` is the frame's config after the render transform (popup-view
    // preview, device card #743) - conditions and badges are read off it.
    for (const prefix of ['config.options?.', 'config.options.', 'baseConfig.options?.']) {
        const needle = prefix + key;
        for (let i = src.indexOf(needle); i >= 0; i = src.indexOf(needle, i + 1)) {
            const after = src[i + needle.length];
            if (!after || !/[A-Za-z0-9_$]/.test(after)) {
                return true;
            }
        }
    }
    return false;
}

for (const key of UNIVERSAL) {
    assert.ok(
        readsOption(frame, key),
        `WidgetFrame no longer reads "${key}" — the schema would now be advertising an option nobody honours`,
    );
    assert.ok(schema.commonOptions[key], `"${key}" must be a shared option — run: npm run schema`);
}

// ── 0c. Every option of the Darstellung panel is in the schema ───────────────
// The panel writes DISPLAY_OPTION_KEYS for every widget, but the source reader
// never sees the frame — a new display option fell through each time (the four
// showLastChange keys did, and the validator then called them ineffective).
const displayKeys = [
    ...frame
        .split('const DISPLAY_OPTION_KEYS = [')[1]
        .split(']')[0]
        .matchAll(/'([A-Za-z0-9_]+)'/g),
].map((m) => m[1]);
assert.ok(displayKeys.length > 10, `expected DISPLAY_OPTION_KEYS in WidgetFrame, got ${displayKeys.length}`);
// A key only some types honour (headerDivider: the list-like headers) is listed
// under those types' own options instead — hoisting it would advertise it to
// widgets that ignore it. Missing from both is the bug this guards against.
const inSomeWidget = (k) => Object.values(schema.widgets).some((w) => w.options?.[k]);
assert.deepStrictEqual(
    displayKeys.filter((k) => !schema.commonOptions[k] && !inSomeWidget(k)),
    [],
    'Darstellung options missing from the schema — add them to UNIVERSAL_OPTIONS ' +
        '(tools/schema/widget-schema-overlay.mjs) and run: npm run schema',
);

// ── 1. Type coverage ─────────────────────────────────────────────────────────
// A union member may carry a JSDoc comment of its own ('framed' does), so the
// comments come out before the members are split apart — otherwise the comment
// sticks to the member above it and that member stops matching.
const union = (name) =>
    read('src-vis/types/index.ts')
        .split(`export type ${name} =`)[1]
        .split(';')[0]
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('|')
        .map((s) => s.trim().replace(/^'|'$/g, ''))
        .filter(Boolean);

const widgetTypes = union('WidgetType');
const layoutTypes = union('WidgetLayout');
assert.ok(widgetTypes.length > 40, `expected the WidgetType union, got ${widgetTypes.length}`);

const inSchema = Object.keys(schema.widgets);
assert.deepStrictEqual(
    widgetTypes.filter((t) => !inSchema.includes(t)),
    [],
    'widget types missing from the schema — run: npm run schema',
);
assert.deepStrictEqual(
    inSchema.filter((t) => !widgetTypes.includes(t)),
    [],
    'schema describes widget types that no longer exist — run: npm run schema',
);

// ── 2./3. Internal consistency ───────────────────────────────────────────────
const refsOf = (entry) => [entry.ref, entry.items && entry.items.ref].filter(Boolean);

for (const [type, w] of Object.entries(schema.widgets)) {
    assert.ok(w.layouts.length > 0, `${type}: no layouts`);
    for (const key of UNIVERSAL) {
        assert.ok(
            key in w.options || w.commonOptions.includes(key),
            `${type} is missing the universal option "${key}"`,
        );
    }
    for (const l of w.layouts) {
        assert.ok(layoutTypes.includes(l), `${type}: "${l}" is not a WidgetLayout`);
    }
    for (const key of w.commonOptions) {
        assert.ok(schema.commonOptions[key], `${type}: commonOptions "${key}" is not defined`);
    }
    for (const [key, entry] of Object.entries(w.options)) {
        for (const ref of refsOf(entry)) {
            assert.ok(schema.types[ref], `${type}.${key}: ref "${ref}" is not in types`);
        }
    }
}
for (const [key, entry] of Object.entries(schema.commonOptions)) {
    for (const ref of refsOf(entry)) {
        assert.ok(schema.types[ref], `commonOptions.${key}: ref "${ref}" is not in types`);
    }
}

// ── 3b. Inline object types keep their fields ────────────────────────────────
// Reported from use: `contactAppearance` was typed `object` and nothing else, so
// the labels of a contact row ("Offen"/"Zu") could not be looked up — the way to
// rename a state for a heating valve was invisible, and the fallback was the
// `states` mapping. The generator expands an inline object literal, multi-line
// ones included; if it ever stops, the shape disappears in silence again.
for (const [type, field] of [
    ['StaticListEntry', 'contactAppearance'],
    ['AutoListEntry', 'contactAppearance'],
    ['EntryControlConfig', 'contactAppearance'],
]) {
    const spec = schema.types[type]?.fields?.[field];
    assert.ok(spec, `${type}.${field} is missing from the schema`);
    assert.ok(spec.fields, `${type}.${field} must carry its fields — run: npm run schema`);
    for (const state of ['closed', 'tilted', 'open']) {
        const st = spec.fields[state];
        assert.ok(st && st.fields, `${type}.${field}.${state} must carry its fields`);
        assert.deepStrictEqual(Object.keys(st.fields), ['label', 'color', 'icon'], `${type}.${field}.${state}`);
    }
    // The doc comment is what says which label a state carries by default.
    assert.match(spec.description ?? '', /Geschlossen/, `${type}.${field} must document the defaults`);
}
for (const [type, field] of [
    ['CustomCell', 'entries'],
    ['MessageDraft', 'actions'],
]) {
    const spec = schema.types[type]?.fields?.[field];
    assert.equal(spec?.type, 'array', `${type}.${field} is a list of inline objects`);
    assert.ok(spec.items?.fields, `${type}.${field}[] must carry its fields — run: npm run schema`);
}

// ── 4. Cross-check against real widget configs ───────────────────────────────
// The screenshot harness configures every widget the way the documentation shows
// it, so its option keys are a working sample of what people actually write.
(async () => {
    const { WIDGETS } = await import('../tools/screenshots/widgets-meta.mjs');

    const unknown = [];
    const check = (type, options) => {
        const w = schema.widgets[type];
        if (!w) {
            return unknown.push(`${type} (whole type)`);
        }
        for (const key of Object.keys(options ?? {})) {
            if (!(key in w.options) && !w.commonOptions.includes(key)) {
                unknown.push(`${type}.${key}`);
            }
        }
    };

    // Every layout the documentation shows must be one the schema offers, and
    // the schema takes its list straight from src-vis/utils/widgetLayouts.ts —
    // the same list the editor's picker reads. Three lists used to say three
    // different things: the editor offered `framed` for the section title, the
    // schema did not (so aura_validate refused what the editor writes every
    // day), and the docs listed a `card` style that rendered as the default.
    const badLayouts = [];
    const checkLayout = (type, layout) => {
        if (!layout) {
            return;
        }
        const known = schema.widgets[type]?.layouts ?? [];
        if (!known.includes(layout)) {
            badLayouts.push(`${type}: "${layout}" (schema: ${known.join(', ') || 'none'})`);
        }
    };

    let checked = 0;
    for (const w of WIDGETS) {
        for (const layout of w.layouts ?? []) {
            checkLayout(w.type, layout);
        }
        if (w.runtime) {
            check(w.type, w.runtime.options);
            checkLayout(w.type, w.runtime.layout);
            checked++;
        }
        for (const shot of w.shots ?? []) {
            check(w.type, shot.options);
            checkLayout(w.type, shot.layout);
            checked++;
        }
    }

    assert.deepStrictEqual(
        badLayouts,
        [],
        'layouts the documentation shows that the schema does not offer — ' +
            'either widgetLayouts.ts is missing one the widget really renders, or the harness ' +
            'shows a style nobody gets',
    );

    // Widgets that need real adapter data have `runtime: null` and contribute
    // nothing here; the rest is a broad enough sample.
    assert.ok(checked > 15, `expected the harness to configure many widgets, got ${checked}`);
    assert.deepStrictEqual(
        unknown,
        [],
        'option keys used by the screenshot harness that no widget reads — ' +
            'either the schema is stale (npm run schema) or the harness sets a dead option',
    );

    const described = Object.values(schema.widgets).reduce(
        (n, w) => n + Object.values(w.options).filter((o) => o.description).length,
        0,
    );
    const total = Object.values(schema.widgets).reduce((n, w) => n + Object.keys(w.options).length, 0);
    console.log(
        `widget schema: ${inSchema.length} types, ${checked} real configs cross-checked, ` +
            `${described}/${total} widget options described`,
    );
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
