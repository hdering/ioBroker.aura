import { useState } from 'react';
import type React from 'react';
import { Database } from 'lucide-react';
import { useT, type TranslationKey } from '../../i18n';
import { DatapointPicker } from './DatapointPicker';
import { DP_SPEED_MAX_DEFAULT, effectHasSpeed, isIconOnlyEffect, type ElementSpeed } from '../../utils/condEffects';

/**
 * Effect + speed of a condition rule (issue #1065) — shared by the widget rules
 * (card and title/icon/value) and the element rules (list row parts, grid cells).
 *
 * Effects the element cannot show stay in the list, greyed, with the reason as a
 * tooltip: a rotation is offered only where an icon turns.
 *
 * On an element the speed may come from a datapoint ("aus Datenpunkt"): a fan's
 * level turns its icon faster or slower, 0 stops it.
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

const SPEED_KEYS: Record<ElementSpeed, TranslationKey> = {
    slow: 'cond.speedSlow',
    normal: 'cond.speedNormal',
    fast: 'cond.speedFast',
    dp: 'cond.speedDp',
};

/** What the picker changes — the dp fields only travel with speed `dp`. */
export interface EffectPatch {
    effect: string | undefined;
    effectSpeed: ElementSpeed | undefined;
    effectSpeedDp: string | undefined;
    effectSpeedMax: number | undefined;
}

export function EffectPicker({
    effect,
    speed,
    speedDp,
    speedMax,
    effects,
    iconOnly,
    allowDp = false,
    onChange,
    className,
    style,
}: {
    effect: string | undefined;
    speed: ElementSpeed | undefined;
    speedDp?: string;
    speedMax?: number;
    /** The effects this place knows, in menu order ('none' is added in front). */
    effects: readonly string[];
    /** false = the element is no icon: rotations are greyed out. */
    iconOnly?: boolean;
    /** Offer "aus Datenpunkt" — elements only, the card and the tabs keep the three steps. */
    allowDp?: boolean;
    onChange: (patch: EffectPatch) => void;
    className?: string;
    style?: React.CSSProperties;
}) {
    const t = useT();
    const [picking, setPicking] = useState(false);
    const cur = effect ?? 'none';
    const hasSpeed = effectHasSpeed(cur);
    const iconReason = t('cond.effectIconOnly');
    const speeds: ElementSpeed[] = allowDp ? ['slow', 'normal', 'fast', 'dp'] : ['slow', 'normal', 'fast'];
    const fromDp = hasSpeed && speed === 'dp';

    const emit = (next: Partial<EffectPatch>) => {
        const merged: EffectPatch = {
            effect,
            effectSpeed: speed,
            effectSpeedDp: speedDp,
            effectSpeedMax: speedMax,
            ...next,
        };
        if (merged.effectSpeed !== 'dp') {
            merged.effectSpeedDp = undefined;
            merged.effectSpeedMax = undefined;
        }
        onChange(merged);
    };

    return (
        <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 min-w-0">
                <select
                    value={cur}
                    aria-label={t('cond.effect')}
                    onChange={(e) => {
                        const v = e.target.value;
                        // A speed outlives a switch between moving effects, not a switch to none/glow.
                        emit({
                            effect: v === 'none' ? undefined : v,
                            effectSpeed: effectHasSpeed(v) ? speed : undefined,
                        });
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
                        const v = e.target.value as ElementSpeed;
                        emit({ effectSpeed: v === 'normal' ? undefined : v });
                    }}
                    className={`aura-effect-speed w-[5.5rem] shrink-0 ${className ?? ''}`}
                    style={{ ...style, opacity: hasSpeed ? 1 : 0.45 }}
                >
                    {speeds.map((s) => (
                        <option key={s} value={s}>
                            {t(SPEED_KEYS[s])}
                        </option>
                    ))}
                </select>
            </div>
            {fromDp && (
                <div className="flex items-center gap-1.5 min-w-0">
                    <input
                        type="text"
                        value={speedDp ?? ''}
                        onChange={(e) => emit({ effectSpeedDp: e.target.value || undefined })}
                        placeholder={t('cond.speedDpOwn')}
                        title={t('cond.speedDpHint')}
                        className={`aura-effect-speed-dp flex-1 min-w-0 font-mono ${className ?? ''}`}
                        style={style}
                    />
                    <button
                        type="button"
                        onClick={() => setPicking(true)}
                        className="px-1.5 py-1 rounded hover:opacity-80 shrink-0"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                        title={t('cond.fromIoBroker')}
                    >
                        <Database size={11} />
                    </button>
                    <input
                        type="number"
                        min={0}
                        value={speedMax ?? ''}
                        onChange={(e) => {
                            const n = Number(e.target.value);
                            emit({ effectSpeedMax: e.target.value !== '' && n > 0 ? n : undefined });
                        }}
                        placeholder={String(DP_SPEED_MAX_DEFAULT)}
                        title={t('cond.speedDpMax')}
                        aria-label={t('cond.speedDpMax')}
                        className={`aura-effect-speed-max w-14 shrink-0 text-center ${className ?? ''}`}
                        style={style}
                    />
                </div>
            )}
            {picking && (
                <DatapointPicker
                    currentValue={speedDp ?? ''}
                    onSelect={(id) => emit({ effectSpeedDp: id })}
                    onClose={() => setPicking(false)}
                />
            )}
        </div>
    );
}
