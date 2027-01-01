import type { WidgetConfig } from '../../types';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { useT } from '../../i18n';
import { ToggleRow } from './VisibleFieldsSection';
import { Unavailable } from './Unavailable';

const NO_SLIDES: WidgetConfig[] = [];
const LABEL_CLS = 'text-[11px] mb-1 block';
const FIELD_CLS = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const FIELD_STYLE = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

/** Panels widget: go back to a chosen slide once nobody has touched the panel for a while (#288). */
export function PanelsHomeConfig({
    config,
    onChange,
}: {
    config: WidgetConfig;
    onChange: (patch: Record<string, unknown>) => void;
}) {
    const t = useT();
    const o = config.options ?? {};
    const defId = (o.defId as string | undefined) ?? '';
    const slides = useGroupDefsStore((s) => s.defs[defId] ?? NO_SLIDES);
    const on = !!o.homeReturn;
    const slide = Math.max(1, Math.min(slides.length || 1, (o.homeSlide as number | undefined) ?? 1));

    return (
        <Unavailable reason={o.autoplay ? t('panels.opt.homeAutoplay') : undefined} className="space-y-3">
            <ToggleRow
                label={t('panels.opt.homeReturn')}
                on={on}
                onChange={() => onChange({ homeReturn: !on || undefined })}
            />
            {on && (
                <>
                    <div>
                        <label className={LABEL_CLS} style={{ color: 'var(--text-secondary)' }}>
                            {t('panels.opt.homeSlide')}
                        </label>
                        <select
                            data-panels-home-slide=""
                            value={slide}
                            onChange={(e) => onChange({ homeSlide: Number(e.target.value) })}
                            className={FIELD_CLS}
                            style={FIELD_STYLE}
                        >
                            {(slides.length ? slides : [null]).map((c, i) => (
                                <option key={c?.id ?? i} value={i + 1}>
                                    {i + 1} – {c?.title?.trim() || t('panels.slide')}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className={LABEL_CLS} style={{ color: 'var(--text-secondary)' }}>
                            {t('panels.opt.homeDelay')} <span style={{ opacity: 0.6 }}>(s)</span>
                        </label>
                        <input
                            type="number"
                            min={1}
                            step={1}
                            value={(o.homeReturnDelay as number | undefined) ?? 60}
                            onChange={(e) => onChange({ homeReturnDelay: Math.max(1, Number(e.target.value) || 60) })}
                            className={FIELD_CLS}
                            style={FIELD_STYLE}
                        />
                    </div>
                </>
            )}
        </Unavailable>
    );
}
