// Verifies the row-condition engine behind the list widgets (issue #572)
// — utils/rowConditions.ts.
//
//   node tools/tests/row-conditions.mjs
//
// No dev server needed: the module is pure, so esbuild bundles it and the test
// drives it directly.
//
// The cases that matter are the two placeholder syntaxes ({dp} is a VALUE,
// {{parent}} is an ID), the precedence between list-wide and per-entry rules, and
// what a row-level effect does and does not hand down to the row's parts.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-rowcond-${process.pid}.mjs`);
await build({
    stdin: {
        contents: [
            'export { resolveRuleRefs, ruleForeignRefs, evalRowRules, partOf, elementOf, rowHidden, isOwnRef, condAnimation, condFx, ELEMENT_TARGETS }',
            "  from './src-vis/utils/rowConditions.ts';",
        ].join('\n'),
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const {
    resolveRuleRefs,
    ruleForeignRefs,
    evalRowRules,
    partOf,
    elementOf,
    condFx,
    rowHidden,
    isOwnRef,
    condAnimation,
    ELEMENT_TARGETS,
} = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` - ${detail}` : ''}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const ROW = 'hm-rpc.0.Thermostat.ACTUAL_TEMPERATURE';
const clause = (datapoint, operator, value = '', extra = {}) => ({ datapoint, operator, value, ...extra });
const rule = (id, clauses, effects = {}) => ({ id, logic: 'AND', clauses, ...effects });
const noValues = new Map();

// ── own-value refs ───────────────────────────────────────────────────────────
check('isOwnRef: empty field', isOwnRef('', ROW) === true);
check('isOwnRef: {dp} token', isOwnRef('{dp}', ROW) === true);
check('isOwnRef: the row datapoint itself', isOwnRef(ROW, ROW) === true);
check('isOwnRef: a neighbour', isOwnRef('hm-rpc.0.Thermostat.UNREACH', ROW) === false);

// ── {{parent}} resolution ────────────────────────────────────────────────────
{
    const rules = [rule('r', [clause('{{parent}}.UNREACH', 'true')])];
    const out = resolveRuleRefs(rules, ROW);
    eq('resolve: {{parent}} becomes the neighbour id', out[0].clauses[0].datapoint, 'hm-rpc.0.Thermostat.UNREACH');
    eq('resolve: the stored rule is untouched', rules[0].clauses[0].datapoint, '{{parent}}.UNREACH');
}
{
    const out = resolveRuleRefs([rule('r', [clause('{{dp}}', '>', '20')])], ROW);
    eq('resolve: {{dp}} becomes the row id', out[0].clauses[0].datapoint, ROW);
}
{
    const out = resolveRuleRefs([rule('r', [clause('shared.0.Outside', '>', '20')])], ROW);
    eq('resolve: an absolute id passes through', out[0].clauses[0].datapoint, 'shared.0.Outside');
}
{
    // {dp} is the VALUE token of the condition layer and must survive untouched.
    const out = resolveRuleRefs([rule('r', [clause('{dp}', '>', '20')])], ROW);
    eq('resolve: single-brace {dp} is not a template token', out[0].clauses[0].datapoint, '{dp}');
}
{
    // A top-level datapoint has no parent strang — the rule cannot mean anything here.
    const out = resolveRuleRefs([rule('r', [clause('{{parent}}.UNREACH', 'true')])], 'toplevel');
    eq('resolve: a rule that stays unresolved is dropped for this row', out.length, 0);
}
{
    const out = resolveRuleRefs(
        [rule('r', [clause('{dp}', '>', '{{parent}}.SETPOINT', { valueType: 'datapoint' })])],
        ROW,
    );
    eq('resolve: the compare side is templated too', out[0].clauses[0].value, 'hm-rpc.0.Thermostat.SETPOINT');
}

// ── subscriptions ────────────────────────────────────────────────────────────
{
    const rules = resolveRuleRefs(
        [
            rule('a', [clause('{dp}', '>', '20')]),
            rule('b', [clause('{{parent}}.UNREACH', 'true')]),
            rule('c', [clause('{dp}', '>', '{{parent}}.SETPOINT', { valueType: 'datapoint' })]),
            rule('d', [clause('{{parent}}.UNREACH', 'false')]),
        ],
        ROW,
    );
    eq('foreign refs: own value excluded, duplicates collapsed', ruleForeignRefs(rules, ROW).sort(), [
        'hm-rpc.0.Thermostat.SETPOINT',
        'hm-rpc.0.Thermostat.UNREACH',
    ]);
}

// ── evaluation ───────────────────────────────────────────────────────────────
{
    const rules = [rule('r', [clause('{dp}', '>', '25')], { target: 'value', color: '#f00' })];
    eq('eval: own value above threshold', evalRowRules(rules, ROW, 30, noValues).value?.color, '#f00');
    eq('eval: own value below threshold', evalRowRules(rules, ROW, 20, noValues).value, undefined);
}
{
    const values = new Map([['hm-rpc.0.Thermostat.UNREACH', true]]);
    const rules = resolveRuleRefs(
        [rule('r', [clause('{{parent}}.UNREACH', 'true')], { target: 'icon', icon: 'CloudOff' })],
        ROW,
    );
    eq('eval: a neighbour datapoint drives the icon', evalRowRules(rules, ROW, 21, values).icon?.icon, 'CloudOff');
}
{
    // The compare value points back at the row's own datapoint.
    const rules = resolveRuleRefs(
        [rule('r', [clause('{{parent}}.SETPOINT', '>', '{dp}', { valueType: 'datapoint' })], { color: '#00f' })],
        ROW,
    );
    const values = new Map([['hm-rpc.0.Thermostat.SETPOINT', 24]]);
    eq('eval: compare against the own value (heating)', evalRowRules(rules, ROW, 21, values).row?.color, '#00f');
    eq('eval: compare against the own value (at target)', evalRowRules(rules, ROW, 25, values).row, undefined);
}
{
    const rules = [
        rule('a', [clause('{dp}', 'true')], { logic: 'OR', target: 'value', text: 'ONLINE', color: '#0f0' }),
        rule('b', [clause('{dp}', 'false')], { logic: 'OR', target: 'value', text: 'OFFLINE', color: '#f00' }),
    ];
    const onVal = evalRowRules(rules, ROW, true, noValues).value;
    const offVal = evalRowRules(rules, ROW, false, noValues).value;
    eq('eval: value mapping true', [onVal.text, onVal.color], ['ONLINE', '#0f0']);
    eq('eval: value mapping false', [offVal.text, offVal.color], ['OFFLINE', '#f00']);
}

// ── precedence ───────────────────────────────────────────────────────────────
{
    // List-wide first, entry-specific after — the entry wins per field, and a field
    // only the list-wide rule sets survives.
    const listWide = rule('lw', [clause('{dp}', 'active')], { target: 'value', color: '#111', bold: true });
    const entry = rule('e', [clause('{dp}', 'active')], { target: 'value', color: '#222' });
    const res = evalRowRules([listWide, entry], ROW, 1, noValues);
    eq('precedence: the entry rule wins the shared field', res.value?.color, '#222');
    eq('precedence: the list-wide field survives', res.value?.bold, true);
}
{
    const res = evalRowRules(
        [rule('a', [clause('{dp}', 'active')], { hide: true }), rule('b', [clause('{dp}', 'active')], { hide: false })],
        ROW,
        1,
        noValues,
    );
    check('precedence: hiding is absorbing', rowHidden(res) === true);
}

// ── row effects vs. part effects ─────────────────────────────────────────────
{
    const res = evalRowRules([rule('r', [clause('{dp}', 'active')], { color: '#abc', bg: '#def' })], ROW, 1, noValues);
    eq('partOf: the row colour reaches the name', partOf(res, 'name').color, '#abc');
    eq('partOf: the row colour reaches the value', partOf(res, 'value').color, '#abc');
    eq('partOf: the row background stays on the row', partOf(res, 'name').bg, undefined);
    eq('partOf: the row background is readable on the row', res.row?.bg, '#def');
}
{
    const res = evalRowRules(
        [
            rule('a', [clause('{dp}', 'active')], { color: '#abc' }),
            rule('b', [clause('{dp}', 'active')], { target: 'value', color: '#123' }),
        ],
        ROW,
        1,
        noValues,
    );
    eq('partOf: a part-specific colour beats the row colour', partOf(res, 'value').color, '#123');
    eq('partOf: the other parts keep the row colour', partOf(res, 'name').color, '#abc');
}
{
    const res = evalRowRules([rule('r', [clause('{dp}', 'active')], { hide: true })], ROW, 1, noValues);
    check('partOf: hiding the row does not blank its name', partOf(res, 'name').hide === undefined);
}
{
    const res = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { icon: 'Zap', iconColor: '#ff0' })],
        ROW,
        1,
        noValues,
    );
    eq('partOf: a row icon reaches the icon part', partOf(res, 'icon').icon, 'Zap');
    eq('partOf: a row icon colour reaches the icon part', partOf(res, 'icon').iconColor, '#ff0');
    eq('partOf: the icon does not leak into the name', partOf(res, 'name').icon, undefined);
}

// ── a single element, not a four-part row (issue #601) ──────────────────
// A second-line datapoint is one value with one icon; its editor offers no target
// select, so every rule lands under 'row'. Read through partOf() the icon and the
// hide flag would be dropped — exactly what partOf() is supposed to do for a row.
{
    const res = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { color: '#f00', icon: 'Zap', iconColor: '#ff0', iconSize: 18 })],
        ROW,
        1,
        noValues,
    );
    eq('elementOf: the colour arrives', elementOf(res).color, '#f00');
    eq('elementOf: the icon arrives', elementOf(res).icon, 'Zap');
    eq('elementOf: the icon colour arrives', elementOf(res).iconColor, '#ff0');
    eq('elementOf: the icon size arrives', elementOf(res).iconSize, 18);
    eq('elementOf: partOf would have dropped the icon', partOf(res, 'value').icon, undefined);
}
{
    const res = evalRowRules([rule('r', [clause('{dp}', 'active')], { hide: true })], ROW, 1, noValues);
    check('elementOf: hiding the element hides it', elementOf(res).hide === true);
    check('elementOf: partOf would have kept it visible', partOf(res, 'value').hide === undefined);
}
{
    // Nothing matched, or nothing configured at all.
    eq('elementOf: no result is no effect', elementOf(undefined), {});
    eq('elementOf: an empty result is no effect', elementOf(evalRowRules([], ROW, 1, noValues)), {});
}
{
    // A rule that does name 'value' still wins over the targetless one.
    const res = evalRowRules(
        [
            rule('a', [clause('{dp}', 'active')], { color: '#abc', icon: 'Zap' }),
            rule('b', [clause('{dp}', 'active')], { target: 'value', color: '#123' }),
        ],
        ROW,
        1,
        noValues,
    );
    eq('elementOf: a value rule beats the targetless one', elementOf(res).color, '#123');
    eq('elementOf: and keeps the icon of the targetless one', elementOf(res).icon, 'Zap');
}

// ── icon size ────────────────────────────────────────────────────────────────
{
    // A size without an icon override is legal: it resizes whatever the row shows.
    const res = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { target: 'icon', iconSize: 28 })],
        ROW,
        1,
        noValues,
    );
    eq('iconSize: an icon rule carries the size', res.icon?.iconSize, 28);
    eq('iconSize: nothing else is touched', res.icon?.icon, undefined);
}
{
    const res = evalRowRules([rule('r', [clause('{dp}', 'active')], { icon: 'Zap', iconSize: 22 })], ROW, 1, noValues);
    eq('iconSize: a row rule reaches the icon part', partOf(res, 'icon').iconSize, 22);
    eq('iconSize: the size does not leak into the name', partOf(res, 'name').iconSize, undefined);
}
{
    const res = evalRowRules(
        [
            rule('lw', [clause('{dp}', 'active')], { target: 'icon', iconSize: 16, iconColor: '#f00' }),
            rule('e', [clause('{dp}', 'active')], { target: 'icon', iconSize: 32 }),
        ],
        ROW,
        1,
        noValues,
    );
    eq('iconSize: the later rule wins', res.icon?.iconSize, 32);
    eq('iconSize: the colour of the earlier rule survives', res.icon?.iconColor, '#f00');
}

// ── text size ────────────────────────────────────────────────────────────────
{
    const res = evalRowRules([rule('r', [clause('{dp}', 'active')], { fontSize: 18 })], ROW, 1, noValues);
    eq('fontSize: a row rule carries the size', res.row?.fontSize, 18);
    eq('fontSize: the row size reaches the name', partOf(res, 'name').fontSize, 18);
    eq('fontSize: the row size reaches the value', partOf(res, 'value').fontSize, 18);
}
{
    const res = evalRowRules(
        [
            rule('a', [clause('{dp}', 'active')], { fontSize: 12 }),
            rule('b', [clause('{dp}', 'active')], { target: 'value', fontSize: 24 }),
        ],
        ROW,
        1,
        noValues,
    );
    eq('fontSize: a part-specific size beats the row size', partOf(res, 'value').fontSize, 24);
    eq('fontSize: the other parts keep the row size', partOf(res, 'name').fontSize, 12);
}
{
    // Size and icon size are separate fields — one must not stand in for the other.
    const res = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { target: 'name', fontSize: 20 })],
        ROW,
        1,
        noValues,
    );
    eq('fontSize: the text size is not an icon size', res.name?.iconSize, undefined);
    eq('fontSize: nothing else is touched', res.name?.color, undefined);
}

// ── pulse / blink, the effects the widget level always had ──────────────────
{
    const res = evalRowRules([rule('r', [clause('{dp}', 'active')], { effect: 'blink' })], ROW, 1, noValues);
    eq('effect: stored on the row', res.row?.effect, 'blink');
    eq('effect: reaches the parts', partOf(res, 'value').effect, 'blink');
    eq('effect: becomes an animation', condAnimation(partOf(res, 'value')), 'blink 1s step-end infinite');
}
{
    const res = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { target: 'icon', effect: 'pulse' })],
        ROW,
        1,
        noValues,
    );
    eq('effect: pulse on one part only', condAnimation(res.icon), 'auraCondPulse 1.5s ease-in-out infinite');
    eq('effect: the other parts stay still', condAnimation(partOf(res, 'name')), undefined);
}

// ── new effects + speed (#1065) ─────────────────────────────────────────────
{
    const res = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { target: 'icon', effect: 'spin', effectSpeed: 'fast' })],
        ROW,
        1,
        noValues,
    );
    eq('spin: fast halves the duration', condAnimation(res.icon), 'auraCondSpin 0.8s linear infinite');
}
{
    const res = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { target: 'icon', effect: 'spinCcw', effectSpeed: 'slow' })],
        ROW,
        1,
        noValues,
    );
    eq('spinCcw: reversed, slow doubles', condAnimation(res.icon), 'auraCondSpin 3.2s linear infinite reverse');
}
{
    const res = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { effect: 'glow', effectSpeed: 'fast' })],
        ROW,
        1,
        noValues,
    );
    eq('glow: static, ignores the speed', condAnimation(partOf(res, 'name')), 'auraCondGlow 1s linear infinite');
}
{
    // Row blinks slowly, the value shakes at normal speed: the row's speed must not leak.
    const res = evalRowRules(
        [
            rule('a', [clause('{dp}', 'active')], { effect: 'blink', effectSpeed: 'slow' }),
            rule('b', [clause('{dp}', 'active')], { target: 'value', effect: 'shake' }),
        ],
        ROW,
        1,
        noValues,
    );
    eq(
        'speed: part effect keeps its own speed',
        condAnimation(partOf(res, 'value')),
        'auraCondShake 2s ease-in-out infinite',
    );
    eq('speed: row speed reaches the other parts', condAnimation(partOf(res, 'name')), 'blink 2s step-end infinite');
}

// ── speed from a datapoint (#1065) ──────────────────────────────────────────
{
    const spin = (ownValue, extra = {}, values = noValues) =>
        condAnimation(
            evalRowRules(
                [
                    rule('r', [clause('{dp}', '>=', '0')], {
                        target: 'icon',
                        effect: 'spin',
                        effectSpeed: 'dp',
                        ...extra,
                    }),
                ],
                ROW,
                ownValue,
                values,
            ).icon,
        );
    eq('dp speed: own value 100 = fast', spin(100), 'auraCondSpin 0.8s linear infinite');
    eq('dp speed: half of max = normal', spin(50), 'auraCondSpin 1.6s linear infinite');
    eq('dp speed: own max', spin(1200, { effectSpeedMax: 2400 }), 'auraCondSpin 1.6s linear infinite');
    eq('dp speed: tiny value stays at 8 x normal', spin(1), 'auraCondSpin 12.8s linear infinite');
    eq('dp speed: 0 stands still', spin(0), 'auraCondSpin 1.6s linear infinite paused');
    eq(
        'dp speed: foreign datapoint',
        spin(0, { effectSpeedDp: 'fan.0.level' }, new Map([['fan.0.level', 100]])),
        'auraCondSpin 0.8s linear infinite',
    );
    eq(
        'dp speed: foreign value not loaded yet = normal',
        spin(0, { effectSpeedDp: 'fan.0.level' }),
        'auraCondSpin 1.6s linear infinite',
    );
}
{
    const rules = resolveRuleRefs(
        [
            rule('r', [clause('{dp}', 'active')], {
                target: 'icon',
                effect: 'spin',
                effectSpeed: 'dp',
                effectSpeedDp: '{{parent}}.LEVEL',
            }),
        ],
        ROW,
    );
    eq('dp speed: {{parent}} resolves per row', rules[0]?.effectSpeedDp, 'hm-rpc.0.Thermostat.LEVEL');
    eq(
        'dp speed: the resolved ref is subscribed',
        ruleForeignRefs(rules, ROW).includes('hm-rpc.0.Thermostat.LEVEL'),
        true,
    );
    eq(
        'dp speed: own value needs no subscription',
        ruleForeignRefs([rule('r', [clause('{dp}', 'active')], { effect: 'spin', effectSpeed: 'dp' })], ROW).length,
        0,
    );
}
{
    const res = evalRowRules([rule('r', [clause('{dp}', 'active')], { effect: 'none' })], ROW, 1, noValues);
    eq('effect: "none" is not an effect', res.row?.effect, undefined);
}
eq('effect: nothing matched, nothing animates', condAnimation(undefined), undefined);

// ── text effects (#1065): colour, alternating text, flash on change ──────────
{
    const blink = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { target: 'name', effect: 'colorBlink', effectColor: '#00ff00' })],
        ROW,
        1,
        noValues,
    );
    const fx = condFx(partOf(blink, 'name'));
    eq('colorBlink: animation', fx.animation, 'auraCondColorBlink 1.2s step-end infinite');
    eq('colorBlink: colour travels as a variable', fx['--aura-fx-color'], '#00ff00');

    const alt = evalRowRules(
        [rule('r', [clause('{dp}', 'active')], { target: 'value', effect: 'altText', effectText: 'Fe "ok"' })],
        ROW,
        1,
        noValues,
    );
    const afx = condFx(partOf(alt, 'value'));
    eq('altText: text as a CSS string', afx['--aura-fx-text'], '"Fe \\"ok\\""');
    eq('altText: duration for the ::after', afx['--aura-fx-dur'], '4s');
    eq('altText: no colour variable', afx['--aura-fx-color'], undefined);

    const hl = condFx(
        partOf(
            evalRowRules(
                [rule('r', [clause('{dp}', 'active')], { effect: 'highlight', effectSpeed: 'fast' })],
                ROW,
                1,
                noValues,
            ),
            'name',
        ),
    );
    eq('highlight: static, speed ignored', hl.animation, 'auraCondHighlight 1s linear infinite');
    const mq = condFx(
        partOf(
            evalRowRules(
                [rule('r', [clause('{dp}', 'active')], { target: 'name', effect: 'marquee' })],
                ROW,
                1,
                noValues,
            ),
            'name',
        ),
    );
    eq('marquee: runs there and back', mq.animation, 'auraCondMarquee 5s linear infinite alternate');

    const FL = 'test.0.flash';
    const flashRule = [rule('r', [clause('{dp}', 'active')], { target: 'value', effect: 'flash' })];
    const at = (v) => condFx(partOf(evalRowRules(flashRule, FL, v, noValues), 'value')).animation;
    eq('flash: first value does not flash', at(1), undefined);
    eq('flash: same value again, still nothing', at(1), undefined);
    eq('flash: a change plays A once', at(2), 'auraCondFlashA 1.2s ease-out 1');
    eq('flash: re-evaluated unchanged, keeps A', at(2), 'auraCondFlashA 1.2s ease-out 1');
    eq('flash: next change swaps to B', at(3), 'auraCondFlashB 1.2s ease-out 1');
    eq('flash: and back to A', at(4), 'auraCondFlashA 1.2s ease-out 1');

    const own = partOf(
        evalRowRules(
            [
                rule('a', [clause('{dp}', 'active')], { effect: 'colorBlink', effectColor: '#111111' }),
                rule('b', [clause('{dp}', 'active')], { target: 'name', effect: 'pulse' }),
            ],
            ROW,
            1,
            noValues,
        ),
        'name',
    );
    eq('part effect drops the row effect colour', own.effectColor, undefined);
}

eq('targets', ELEMENT_TARGETS, ['row', 'name', 'value', 'icon']);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
