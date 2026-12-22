import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { Unavailable } from './Unavailable';
import {
    PAYBACK_FONT_DEFS,
    PAYBACK_FONT_MAX,
    PAYBACK_FONT_MIN,
    paybackFontPx,
    type PaybackFontDef,
} from '../../utils/paybackFontSizes';

/**
 * The Amortisation widget's font sizes, one px field per element. The elements the
 * current layout draws come first; the others stay visible but greyed out, so a size
 * set for another layout is still found (and kept when switching back).
 */
export function PaybackFontFields({
    config,
    onConfigChange,
}: {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}) {
    const t = useT();
    const layout = config.layout ?? 'default';
    const o = (config.options ?? {}) as Record<string, unknown>;
    const inLayout = PAYBACK_FONT_DEFS.filter((d) => d.defaults[layout] !== undefined);
    const other = PAYBACK_FONT_DEFS.filter((d) => d.defaults[layout] === undefined);

    const field = (d: PaybackFontDef) => {
        const def = d.defaults[layout];
        const v = o[d.key];
        return (
            <div key={d.key} className="min-w-0">
                <label className="text-[10px] block mb-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                    {t(d.label)}
                </label>
                <input
                    type="number"
                    min={PAYBACK_FONT_MIN}
                    max={PAYBACK_FONT_MAX}
                    step={1}
                    value={typeof v === 'number' ? v : ''}
                    placeholder={def === undefined ? '' : def === 'auto' ? t('common.auto') : String(def)}
                    onChange={(e) => {
                        const raw = e.target.value;
                        const n = Number(raw);
                        onConfigChange({
                            ...config,
                            options: {
                                ...config.options,
                                [d.key]: raw === '' || !Number.isFinite(n) || n <= 0 ? undefined : n,
                            },
                        });
                    }}
                    onBlur={() => {
                        if (typeof v !== 'number') return;
                        const c = paybackFontPx(v);
                        if (c !== v) onConfigChange({ ...config, options: { ...config.options, [d.key]: c } });
                    }}
                    className="w-full text-xs rounded-lg px-2.5 py-1.5 focus:outline-none tabular-nums"
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--app-border)',
                    }}
                    data-payback-font={d.key}
                />
            </div>
        );
    };

    return (
        <div className="space-y-2" data-payback-font-fields="">
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {t('payback.font.heading')}
            </p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2">{inLayout.map(field)}</div>
            {other.length > 0 && (
                <Unavailable reason={t('payback.font.otherLayout')}>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-2">{other.map(field)}</div>
                </Unavailable>
            )}
            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                {t('payback.font.hint')}
            </p>
        </div>
    );
}
