import type React from 'react';
/**
 * Condition effects — the animations a matching rule puts on an element or a card
 * (issue #1065). One table for every place that animates: list rows, grid cells,
 * second-line values, a widget's title/icon/value and the card itself, so a
 * speed or a new effect never has to be added in five spots.
 *
 * Every effect is delivered as a CSS `animation` value. That includes the static
 * glow: its keyframes hold one constant filter, which lets it ride the same inline
 * `animation` channel all element render sites already spread, instead of
 * threading a second style property through each of them.
 */

/** Effects a single element (row part, cell, widget title/icon/value) can carry. */
export type ElementEffect =
    | 'pulse'
    | 'blink'
    | 'colorBlink'
    | 'heartbeat'
    | 'glow'
    | 'highlight'
    | 'flash'
    | 'shake'
    | 'altText'
    | 'marquee'
    | 'spin'
    | 'spinCcw'
    | 'flip';

/** Effects the whole card of a widget can carry. `border` pulses the frame alone. */
export type CardEffect = 'pulse' | 'blink' | 'border' | 'glow' | 'shake';

export type EffectSpeed = 'slow' | 'normal' | 'fast';

/** Duration multiplier per speed — slow takes twice as long, fast half. */
export const SPEED_FACTOR: Record<EffectSpeed, number> = { slow: 2, normal: 1, fast: 0.5 };

export const ELEMENT_EFFECTS: ElementEffect[] = [
    'pulse',
    'blink',
    'colorBlink',
    'heartbeat',
    'glow',
    'highlight',
    'flash',
    'shake',
    'altText',
    'marquee',
    'spin',
    'spinCcw',
    'flip',
];
export const CARD_EFFECTS: CardEffect[] = ['pulse', 'blink', 'border', 'glow', 'shake'];

/** Rotations only make sense on a symbol — a turning text or row is unreadable. */
export function isIconOnlyEffect(e: string | undefined): boolean {
    return e === 'spin' || e === 'spinCcw' || e === 'flip';
}

/** Effects that act on the text itself — an icon or a whole row has none to swap or scroll. */
export function isTextOnlyEffect(e: string | undefined): boolean {
    return e === 'altText' || e === 'marquee';
}

/** Glow and highlight are static: a speed has nothing to act on. */
export function effectHasSpeed(e: string | undefined): boolean {
    return !!e && e !== 'none' && e !== 'glow' && e !== 'highlight';
}

/** Effects with a colour of their own: the second blink colour, the marker, the flash. */
export function effectUsesColor(e: string | undefined): boolean {
    return e === 'colorBlink' || e === 'highlight' || e === 'flash';
}

/** Default of that colour per effect — what the editor's swatch shows when none is set. */
export const EFFECT_COLOR_DEFAULT: Record<string, string> = {
    colorBlink: '#ef4444',
    highlight: '#facc15',
    flash: '#facc15',
};

interface Spec {
    name: string;
    seconds: number;
    timing: string;
    reverse?: boolean;
    /** Constant keyframes — the speed does not stretch them. */
    still?: boolean;
    /** Runs once instead of looping (the flash on a change). */
    once?: boolean;
    /** Runs there and back (the ticker scrolls to the end and returns). */
    alternate?: boolean;
}

const SPECS: Record<ElementEffect, Spec> = {
    pulse: { name: 'auraCondPulse', seconds: 1.5, timing: 'ease-in-out' },
    blink: { name: 'blink', seconds: 1, timing: 'step-end' },
    colorBlink: { name: 'auraCondColorBlink', seconds: 1.2, timing: 'step-end' },
    heartbeat: { name: 'auraCondHeartbeat', seconds: 1.4, timing: 'ease-in-out' },
    glow: { name: 'auraCondGlow', seconds: 1, timing: 'linear', still: true },
    highlight: { name: 'auraCondHighlight', seconds: 1, timing: 'linear', still: true },
    flash: { name: 'auraCondFlashA', seconds: 1.2, timing: 'ease-out', once: true },
    altText: { name: 'auraCondAltText', seconds: 4, timing: 'step-end' },
    marquee: { name: 'auraCondMarquee', seconds: 5, timing: 'linear', alternate: true },
    spin: { name: 'auraCondSpin', seconds: 1.6, timing: 'linear' },
    spinCcw: { name: 'auraCondSpin', seconds: 1.6, timing: 'linear', reverse: true },
    flip: { name: 'auraCondFlip', seconds: 2, timing: 'linear' },
    shake: { name: 'auraCondShake', seconds: 2, timing: 'ease-in-out' },
};

export function speedFactor(speed: EffectSpeed | ElementSpeed | undefined): number {
    return SPEED_FACTOR[(speed ?? 'normal') as EffectSpeed] ?? 1;
}

/** An element effect may also take its speed from a datapoint (#1065: fan level → rotation). */
export type ElementSpeed = EffectSpeed | 'dp';

/** Value of effectSpeedMax when the rule names none: a percentage. */
export const DP_SPEED_MAX_DEFAULT = 100;
/** The slowest a datapoint can make an effect: eight times the normal duration. */
const DP_SPEED_SLOWEST = 8;

/**
 * Duration factor for a speed read from a datapoint. Rotations per second follow
 * the value: `max` runs at "schnell" (0.5), half of it at "normal" (1), less turns
 * slower down to 8 × normal. 0, a negative value, false or a non-number is 0 —
 * the effect stands still, so a fan at level 0 does not turn.
 */
export function dpSpeedFactor(raw: unknown, max?: number): number {
    const v = typeof raw === 'boolean' ? (raw ? Infinity : 0) : Number(raw);
    if (!(v > 0)) return 0;
    const full = max && max > 0 ? max : DP_SPEED_MAX_DEFAULT;
    return Math.min(DP_SPEED_SLOWEST, 0.5 / Math.min(1, v / full));
}

/** `1.5` → `1.5s`, without float noise like `0.8000000001s`. */
function secs(n: number): string {
    return `${+n.toFixed(3)}s`;
}

/** Duration of an element effect in seconds after its speed, or undefined for none. */
function effectSeconds(effect: string | undefined, speed?: ElementSpeed, dpFactor?: number): number | undefined {
    const spec = effect ? SPECS[effect as ElementEffect] : undefined;
    if (!spec) return undefined;
    if (spec.still) return spec.seconds;
    const factor = speed === 'dp' ? (dpFactor ?? 1) : speedFactor(speed);
    return spec.seconds * (factor || 1);
}

/**
 * The inline `animation` value for an element effect, or undefined for none.
 * `dpFactor` is the factor dpSpeedFactor() resolved for speed `dp` — 0 pauses the
 * effect where it stands; undefined (value not loaded yet) runs it at normal speed.
 * `phase` drives the flash: 0 = no change seen yet (nothing plays), 1 and 2 swap
 * between two identical keyframes so every change restarts the animation.
 */
export function elementAnimation(
    effect: string | undefined,
    speed?: ElementSpeed,
    dpFactor?: number,
    phase?: number,
): string | undefined {
    const spec = effect ? SPECS[effect as ElementEffect] : undefined;
    const dur = effectSeconds(effect, speed, dpFactor);
    if (!spec || dur === undefined) return undefined;
    if (spec.once) {
        if (!phase) return undefined;
        return `${phase === 2 ? 'auraCondFlashB' : spec.name} ${secs(dur)} ${spec.timing} 1`;
    }
    const paused = !spec.still && speed === 'dp' && dpFactor === 0;
    const dir = spec.reverse ? ' reverse' : spec.alternate ? ' alternate' : '';
    return `${spec.name} ${secs(dur)} ${spec.timing} infinite${dir}${paused ? ' paused' : ''}`;
}

/** What an element effect needs besides its name — a rule's merged verdict for one element. */
export interface ElementFx {
    effect?: string;
    effectSpeed?: ElementSpeed;
    effectFactor?: number;
    effectPhase?: number;
    effectColor?: string;
    effectText?: string;
}

/** A CSS string literal: the alternating text reaches `content` through a variable. */
function cssString(s: string): string {
    return `"${s
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/[\r\n]+/g, ' ')}"`;
}

/**
 * The inline style of an element effect: the animation plus the variables its
 * keyframes read — the effect colour, and for the alternating text the text and
 * the duration its ::after runs in step with.
 */
export function elementFxStyle(fx: ElementFx | undefined): Record<string, string> {
    const animation = elementAnimation(fx?.effect, fx?.effectSpeed, fx?.effectFactor, fx?.effectPhase);
    if (!fx || !animation) return {};
    const out: Record<string, string> = { animation };
    if (fx.effectColor && effectUsesColor(fx.effect)) out['--aura-fx-color'] = fx.effectColor;
    if (fx.effect === 'altText') {
        out['--aura-fx-text'] = cssString(fx.effectText ?? '');
        out['--aura-fx-dur'] = secs(effectSeconds(fx.effect, fx.effectSpeed, fx.effectFactor)!);
    }
    return out;
}

/**
 * Flash phase per element key (#1065 "Aufblitzen"). The rule evaluators are pure
 * functions without state of their own, so the last value seen lives here, keyed
 * by the datapoint: every place that shows it flips in step. The first value is
 * no change — a freshly loaded dashboard must not flash all at once.
 */
const flashSeen = new Map<string, { v: string; phase: number }>();

function valueKey(v: unknown): string {
    return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
}

export function flashPhase(key: string, value: unknown): number {
    if (!key) return 0;
    const v = valueKey(value);
    const seen = flashSeen.get(key);
    // Not loaded yet (undefined, or null from the source resolver) is no value to change from.
    if (!seen || ((seen.v === 'undefined' || seen.v === 'null') && seen.phase === 0)) {
        flashSeen.set(key, { v, phase: 0 });
        return 0;
    }
    if (seen.v !== v) {
        seen.v = v;
        seen.phase = seen.phase === 1 ? 2 : 1;
    }
    return seen.phase;
}

/**
 * The ticker scrolls by exactly the part of the text that does not fit. CSS cannot
 * measure that, so one listener for the whole page measures each ticking element
 * when its animation starts and on every turn (the text may have changed) and hands
 * the distance to the keyframes as --aura-fx-shift. A text that fits stands still.
 */
function installMarquee(): void {
    if (typeof document === 'undefined') return;
    const w = window as unknown as { __auraMarquee?: boolean };
    if (w.__auraMarquee) return;
    w.__auraMarquee = true;
    const measure = (e: AnimationEvent) => {
        if (e.animationName !== 'auraCondMarquee') return;
        const el = e.target as HTMLElement;
        const range = document.createRange();
        range.selectNodeContents(el);
        const textW = range.getBoundingClientRect().width;
        const cs = getComputedStyle(el);
        const boxW = el.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0');
        const shift = Math.max(0, Math.ceil(textW - boxW));
        el.style.setProperty('--aura-fx-shift', `-${shift}px`);
    };
    document.addEventListener('animationstart', measure, true);
    document.addEventListener('animationiteration', measure, true);
}
installMarquee();

/**
 * The frame class per card effect. Classes rather than an inline animation, because
 * the ring and the glow live on a pseudo-element the frame's style cannot reach;
 * the speed travels as --aura-fx-speed beside them.
 */
export const CARD_EFFECT_CLASS: Record<CardEffect, string> = {
    pulse: 'aura-cond-fx-pulse',
    blink: 'aura-cond-fx-blink',
    border: 'aura-cond-ring',
    glow: 'aura-cond-glow',
    shake: 'aura-cond-fx-shake',
};

/** Effects that move the element — switched off under prefers-reduced-motion. */
export function isMotionEffect(e: string | undefined): boolean {
    return e === 'spin' || e === 'spinCcw' || e === 'flip' || e === 'shake' || e === 'heartbeat' || e === 'marquee';
}

/** Effects a tab or a section entry can carry — the same as a card's. */
export type NavEffect = CardEffect;

/**
 * Effects on a tab's / section entry's label and icon. All element effects but the
 * flash: an entry has no value of its own whose change it could answer.
 */
export const NAV_ELEMENT_EFFECTS: ElementEffect[] = ELEMENT_EFFECTS.filter((e) => e !== 'flash');

/** The entry class of the effects drawn by a pseudo-element or a class animation. */
export function navEffectClass(effect: NavEffect | null | undefined): string {
    return effect === 'border' || effect === 'glow' || effect === 'shake' ? CARD_EFFECT_CLASS[effect] : '';
}

/**
 * The inline style a tab / section entry's effect needs: its own (softer) keyframes
 * for pulse and blink, and the duration factor the ring and the shake read from
 * --aura-fx-speed. Glow, ring and shake come as a class — navEffectClass().
 */
export function navEffectStyle(effect: NavEffect | null, speed?: EffectSpeed): React.CSSProperties {
    const f = speedFactor(speed);
    const out: Record<string, string> = {};
    if (effect === 'pulse') out.animation = `tabPulse ${secs(1.5 * f)} ease-in-out infinite`;
    else if (effect === 'blink') out.animation = `tabBlink ${secs(1 * f)} step-end infinite`;
    if ((effect === 'border' || effect === 'shake') && f !== 1) out['--aura-fx-speed'] = String(f);
    return out as React.CSSProperties;
}
