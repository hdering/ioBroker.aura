import type { TranslationKey } from '../i18n';

/**
 * The Amortisation widget's own font sizes, one per element it draws (px, scaled by
 * the font scale like every explicit px size). Which layout draws which element is
 * listed here once: the widget, the editor (greyed out where the layout has no such
 * element) and the defaults shown in the empty fields read it.
 */
export type PaybackFontKey =
    | 'percentFontSize'
    | 'valueFontSize'
    | 'totalFontSize'
    | 'dateFontSize'
    | 'detailFontSize'
    | 'labelFontSize';

export interface PaybackFontDef {
    key: PaybackFontKey;
    label: TranslationKey;
    /** Size without an own setting, per layout; 'auto' = grows with the widget (ring). */
    defaults: Partial<Record<string, number | 'auto'>>;
}

export const PAYBACK_FONT_DEFS: PaybackFontDef[] = [
    {
        key: 'percentFontSize',
        label: 'payback.font.percent',
        defaults: { default: 14, card: 14, compact: 14, dial: 'auto' },
    },
    {
        key: 'valueFontSize',
        label: 'payback.font.value',
        defaults: { default: 24, card: 24, dial: 'auto', minimal: 30 },
    },
    {
        key: 'totalFontSize',
        label: 'payback.font.total',
        defaults: { default: 12, card: 12, dial: 'auto' },
    },
    {
        key: 'dateFontSize',
        label: 'payback.font.date',
        defaults: { default: 12, card: 12, compact: 12, dial: 'auto', history: 12 },
    },
    {
        key: 'detailFontSize',
        label: 'payback.font.detail',
        defaults: { default: 12, card: 12 },
    },
    {
        key: 'labelFontSize',
        label: 'payback.font.label',
        defaults: { minimal: 12 },
    },
];

export const PAYBACK_FONT_MIN = 6;
export const PAYBACK_FONT_MAX = 96;

/** A stored size, or undefined when unset or invalid. */
export function paybackFontPx(raw: unknown): number | undefined {
    const n = Number(raw);
    if (raw === undefined || raw === null || raw === '' || !Number.isFinite(n) || n <= 0) return undefined;
    return Math.max(PAYBACK_FONT_MIN, Math.min(PAYBACK_FONT_MAX, n));
}
