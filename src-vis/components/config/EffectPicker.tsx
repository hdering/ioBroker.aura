import { useState } from 'react';
import type React from 'react';
import { Database } from 'lucide-react';
import { useT, type TranslationKey } from '../../i18n';
import { DatapointPicker } from './DatapointPicker';
import { ColorPicker } from '../common/ColorPicker';
import {
    DP_SPEED_MAX_DEFAULT,
    EFFECT_COLOR_DEFAULT,
    effectHasSpeed,
    effectUsesColor,
    isIconOnlyEffect,
    isTextOnlyEffect,
    type ElementSpeed,
} from '../../utils/condEffects';

/**
 * Effect + speed of a condition rule (issue #1065) — shared by the widget rules
 * (card and title/icon/value) and the element rules (list row parts, grid cells).
 *
 * Effects the element cannot show stay in the list, greyed, with the reason as a
 * tooltip: a rotation is offered only where an icon turns, the alternating text
 * and the ticker only where a text is.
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
    colorBlink: 'cond.colorBlink',
    heartbeat: 'cond.heartbeat',
    highlight: 'cond.highlight',
    flash: 'cond.flash',
    altText: 'cond.altText',
    marquee: 'cond.marquee',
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
    effectColor: string | undefined;
    effectText: string | undefined;
}

export function EffectPicker({
    effect,
    speed,
    speedDp,
    speedMax,
    color,
    text,
    effects,
    iconOnly,
    textOk,
    allowDp = false,
    ownValue = true,
    onChange,
    className,
    style,
}: {
    effect: string | undefined;
    speed: ElementSpeed | undefined;
    speedDp?: string;
    speedMax?: number;
    color?: string;
    text?: string;
    /** The effects this place knows, in menu order ('none' is added in front). */
    effects: readonly string[];
    /** false = the element is no icon: rotations are greyed out. */
    iconOnly?: boolean;
    /** false = the element is no text (icon, row, cell): alternating text and ticker are greyed out. */
    textOk?: boolean;
    /** Offer "aus Datenpunkt" — elements only, the card and the tabs keep the three steps. */
    allowDp?: boolean;
    /** false = no value of its own (a tab, a section): the speed datapoint has to be named. */
    ownValue?: boolean;
    onChange: (patch: EffectPatch) => void;
    className?: string;
    style?: React.CSSProperties;
}) {
    const t = useT();
    const [picking, setPicking] = useState(false);
    const cur = effect ?? 'none';
    const hasSpeed = effectHasSpeed(cur);
    const iconReason = t('cond.effectIconOnly');
    const textReason = t('cond.effectTextOnly');
    const speeds: ElementSpeed[] = allowDp ? ['slow', 'normal', 'fast', 'dp'] : ['slow', 'normal', 'fast'];
    const fromDp = hasSpeed && speed === 'dp';

    const emit = (next: Partial<EffectPatch>) => {
        const merged: EffectPatch = {
            effect,
            effectSpeed: speed,
            effectSpeedDp: speedDp,
            effectSpeedMax: speedMax,
            effectColor: color,
            effectText: text,
            ...next,
        };
        // Colour and text belong to the effects that use them — a switch drops them.
        if (!effectUsesColor(merged.effect)) merged.effectColor = undefined;
        if (merged.effect !== 'altText') merged.effectText = undefined;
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
                        const noIcon = iconOnly === false && isIconOnlyEffect(e) && e !== cur;
                        const noText = textOk === false && isTextOnlyEffect(e) && e !== cur;
                        const reason = noIcon ? iconReason : noText ? textReason : undefined;
                        return (
                            <option key={e} value={e} disabled={!!reason} title={reason}>
                                {LABEL_KEYS[e] ? t(LABEL_KEYS[e]) : e}
                                {reason ? ` (${reason})` : ''}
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
            {(effectUsesColor(cur) || cur === 'altText') && (
                <div className="flex items-center gap-1.5 min-w-0">
                    {effectUsesColor(cur) && (
                        <ColorPicker
                            value={color ?? EFFECT_COLOR_DEFAULT[cur]}
                            unset={!color}
                            onChange={(v) => emit({ effectColor: v || undefined })}
                            className="aura-effect-color w-6 h-6 rounded cursor-pointer border-0 p-0 shrink-0"
                            title={t('cond.effectColor')}
                        />
                    )}
                    {effectUsesColor(cur) && (
                        <span className="text-[10px] truncate" style={{ color: 'var(--text-secondary)' }}>
                            {t(cur === 'colorBlink' ? 'cond.effectColorSecond' : 'cond.effectColor')}
                        </span>
                    )}
                    {cur === 'altText' && (
                        <input
                            type="text"
                            value={text ?? ''}
                            onChange={(e) => emit({ effectText: e.target.value || undefined })}
                            placeholder={t('cond.altTextPlaceholder')}
                            title={t('cond.altTextHint')}
                            className={`aura-effect-text flex-1 min-w-0 ${className ?? ''}`}
                            style={style}
                        />
                    )}
                </div>
            )}
            {fromDp && (
                <div className="flex items-center gap-1.5 min-w-0">
                    <input
                        type="text"
                        value={speedDp ?? ''}
                        onChange={(e) => emit({ effectSpeedDp: e.target.value || undefined })}
                        placeholder={t(ownValue ? 'cond.speedDpOwn' : 'cond.speedDpPick')}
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
