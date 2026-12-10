import { useT, type TranslationKey } from '../../i18n';

/**
 * Two px fields "name" and "value" for the font size, shared by the list-wide setting
 * (options.labelFontSize / valueFontSize) and the per-row one (entry.fontSize /
 * valueFontSize). Empty = inherit: the row falls back to the list, the list to the
 * layout's own size.
 */
export function ListFontSizeFields({
    name,
    value,
    onChange,
    placeholderName,
    placeholderValue,
    heading,
    inputClassName,
    inputStyle,
}: {
    name: number | undefined;
    value: number | undefined;
    onChange: (patch: { name?: number; value?: number }) => void;
    /** Shown in an empty field — the size that applies without an own setting. */
    placeholderName?: string;
    placeholderValue?: string;
    /** Optional heading above the two fields. */
    heading?: TranslationKey;
    inputClassName?: string;
    inputStyle?: React.CSSProperties;
}) {
    const t = useT();
    const cls = inputClassName ?? 'w-full text-[10px] rounded px-2 py-1 focus:outline-none tabular-nums';
    const sty: React.CSSProperties = inputStyle ?? {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
    };
    const parse = (raw: string) => {
        const n = parseInt(raw, 10);
        return isFinite(n) && n > 0 ? n : undefined;
    };
    const field = (
        key: 'name' | 'value',
        labelKey: TranslationKey,
        current: number | undefined,
        placeholder: string | undefined,
    ) => (
        <div className="flex-1 min-w-0">
            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                {t(labelKey)}
            </label>
            <input
                type="number"
                min={8}
                max={96}
                className={cls}
                style={sty}
                placeholder={placeholder ?? t('cfg.list.staticEntry.auto')}
                value={current ?? ''}
                onChange={(e) => onChange({ [key]: parse(e.target.value) })}
            />
        </div>
    );
    return (
        <div>
            {heading && (
                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                    {t(heading)}
                </label>
            )}
            <div className="flex gap-1.5">
                {field('name', 'cfg.list.font.name', name, placeholderName)}
                {field('value', 'cfg.list.font.value', value, placeholderValue)}
            </div>
        </div>
    );
}
