import type React from 'react';
import { useT, type TranslationKey } from '../../i18n';
import { effectHasSpeed, isIconOnlyEffect, type EffectSpeed } from '../../utils/condEffects';

/**
 * Effect + speed of a condition rule (issue #1065) — shared by the widget rules
 * (card and title/icon/value) and the element rules (list row parts, grid cells).
 *
 * Effects the element cannot show stay in the list, greyed, with the reason as a
 * tooltip: a rotation is offered only where an icon turns.
 */

const LABEL_KEYS: Record<string, TranslationKey> = {
    none: 'cond.noEffect',
    pulse: 'cond.pulse',
    blink: 'cond.blink',
    border: 'cond.borderPulse',
    glow: 'cond.glow',
    spin: 'cond.spin',
    spinCcw: 'cond.spinCcw',
    flip: 'cond.flip',
    shake: 'cond.shake',
};

const SPEEDS: EffectSpeed[] = ['slow', 'normal', 'fast'];
const SPEED_KEYS: Record<EffectSpeed, TranslationKey> = {
    slow: 'cond.speedSlow',
    normal: 'cond.speedNormal',
    fast: 'cond.speedFast',
};

export function EffectPicker({
    effect,
    speed,
    effects,
    iconOnly,
    onChange,
    className,
    style,
}: {
    effect: string | undefined;
    speed: EffectSpeed | undefined;
    /** The effects this place knows, in menu order ('none' is added in front). */
    effects: readonly string[];
    /** false = the element is no icon: rotations are greyed out. */
    iconOnly?: boolean;
    onChange: (effect: string | undefined, speed: EffectSpeed | undefined) => void;
    className?: string;
    style?: React.CSSProperties;
}) {
    const t = useT();
    const cur = effect ?? 'none';
    const hasSpeed = effectHasSpeed(cur);
    const iconReason = t('cond.effectIconOnly');
    return (
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <select
                value={cur}
                aria-label={t('cond.effect')}
                onChange={(e) => {
                    const v = e.target.value;
                    // A speed outlives a switch between moving effects, not a switch to none/glow.
                    onChange(v === 'none' ? undefined : v, effectHasSpeed(v) ? speed : undefined);
                }}
                className={`aura-effect-select flex-1 min-w-0 ${className ?? ''}`}
                style={style}
            >
                {['none', ...effects].map((e) => {
                    const blocked = iconOnly === false && isIconOnlyEffect(e) && e !== cur;
                    return (
                        <option key={e} value={e} disabled={blocked} title={blocked ? iconReason : undefined}>
                            {LABEL_KEYS[e] ? t(LABEL_KEYS[e]) : e}
                            {blocked ? ` (${iconReason})` : ''}
                        </option>
                    );
                })}
            </select>
            <select
                value={hasSpeed ? (speed ?? 'normal') : 'normal'}
                aria-label={t('cond.effectSpeed')}
                disabled={!hasSpeed}
                title={hasSpeed ? t('cond.effectSpeed') : t('cond.effectSpeedNone')}
                onChange={(e) => {
                    const v = e.target.value as EffectSpeed;
                    onChange(cur, v === 'normal' ? undefined : v);
                }}
                className={`aura-effect-speed w-[4.5rem] shrink-0 ${className ?? ''}`}
                style={{ ...style, opacity: hasSpeed ? 1 : 0.45 }}
            >
                {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                        {t(SPEED_KEYS[s])}
                    </option>
                ))}
            </select>
        </div>
    );
}
