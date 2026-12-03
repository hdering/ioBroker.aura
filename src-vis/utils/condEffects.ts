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
export type ElementEffect = 'pulse' | 'blink' | 'glow' | 'spin' | 'spinCcw' | 'flip' | 'shake';

/** Effects the whole card of a widget can carry. `border` pulses the frame alone. */
export type CardEffect = 'pulse' | 'blink' | 'border' | 'glow' | 'shake';

export type EffectSpeed = 'slow' | 'normal' | 'fast';

/** Duration multiplier per speed — slow takes twice as long, fast half. */
export const SPEED_FACTOR: Record<EffectSpeed, number> = { slow: 2, normal: 1, fast: 0.5 };

export const ELEMENT_EFFECTS: ElementEffect[] = ['pulse', 'blink', 'glow', 'spin', 'spinCcw', 'flip', 'shake'];
export const CARD_EFFECTS: CardEffect[] = ['pulse', 'blink', 'border', 'glow', 'shake'];

/** Rotations only make sense on a symbol — a turning text or row is unreadable. */
export function isIconOnlyEffect(e: string | undefined): boolean {
    return e === 'spin' || e === 'spinCcw' || e === 'flip';
}

/** Glow is static: a speed has nothing to act on. */
export function effectHasSpeed(e: string | undefined): boolean {
    return !!e && e !== 'none' && e !== 'glow';
}

interface Spec {
    name: string;
    seconds: number;
    timing: string;
    reverse?: boolean;
}

const SPECS: Record<ElementEffect, Spec> = {
    pulse: { name: 'auraCondPulse', seconds: 1.5, timing: 'ease-in-out' },
    blink: { name: 'blink', seconds: 1, timing: 'step-end' },
    glow: { name: 'auraCondGlow', seconds: 1, timing: 'linear' },
    spin: { name: 'auraCondSpin', seconds: 1.6, timing: 'linear' },
    spinCcw: { name: 'auraCondSpin', seconds: 1.6, timing: 'linear', reverse: true },
    flip: { name: 'auraCondFlip', seconds: 2, timing: 'linear' },
    shake: { name: 'auraCondShake', seconds: 2, timing: 'ease-in-out' },
};

export function speedFactor(speed: EffectSpeed | undefined): number {
    return SPEED_FACTOR[speed ?? 'normal'] ?? 1;
}

/** `1.5` → `1.5s`, without float noise like `0.8000000001s`. */
function secs(n: number): string {
    return `${+n.toFixed(3)}s`;
}

/** The inline `animation` value for an element effect, or undefined for none. */
export function elementAnimation(effect: string | undefined, speed?: EffectSpeed): string | undefined {
    const spec = effect ? SPECS[effect as ElementEffect] : undefined;
    if (!spec) return undefined;
    const dur = effect === 'glow' ? spec.seconds : spec.seconds * speedFactor(speed);
    return `${spec.name} ${secs(dur)} ${spec.timing} infinite${spec.reverse ? ' reverse' : ''}`;
}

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
    return e === 'spin' || e === 'spinCcw' || e === 'flip' || e === 'shake';
}

/** Effects a tab or a section entry can carry — the card's minus glow and shake. */
export type NavEffect = 'pulse' | 'blink' | 'border';

/**
 * The inline style a tab / section entry's effect needs: its own (softer) keyframes
 * for pulse and blink, and the duration factor the ring reads from --aura-fx-speed.
 */
export function navEffectStyle(effect: NavEffect | null, speed?: EffectSpeed): React.CSSProperties {
    const f = speedFactor(speed);
    const out: Record<string, string> = {};
    if (effect === 'pulse') out.animation = `tabPulse ${secs(1.5 * f)} ease-in-out infinite`;
    else if (effect === 'blink') out.animation = `tabBlink ${secs(1 * f)} step-end infinite`;
    if (effect === 'border' && f !== 1) out['--aura-fx-speed'] = String(f);
    return out as React.CSSProperties;
}
