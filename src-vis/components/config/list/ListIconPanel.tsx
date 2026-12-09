/**
 * The dynamic list's row icon, configured ONCE for every row.
 *
 * The static list configures an icon per entry — the right shape there, because those
 * entries are hand-picked. Here the rows come from a filter and change on every sync,
 * so a per-datapoint icon can only ever cover the rows that happen to exist right now.
 * This panel sets the default every discovered row starts with.
 *
 * Precedence in the widget (all four layouts): a condition rule beats the entry's own
 * icon, which beats this default — `cIcon.icon ?? entry.icon ?? opts.entryIcon`. The
 * colour has no per-entry step, so there a rule beats `opts.entryIconColor` directly.
 */
import { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { IconPickerModal } from '../IconPickerModal';
import { ColorField } from './listFieldUi';
import { lucidePascalToIconify } from '../../../utils/iconifyLoader';
import type { AutoListOptions } from '../../widgets/AutoListWidget';
import { AuraIcon } from '../../common/AuraIcon';
import { useT } from '../../../i18n';

const PREVIEW_ROWS = 6;
const DEFAULT_SIZE = 13;
/** What an icon without a colour renders as — the picker starts there. */
const DEFAULT_COLOR = '#6b7280';

/** A translation whose `<b>…</b>` parts become <strong>. */
function withStrong(text: string): React.ReactNode {
    return text.split(/<b>(.*?)<\/b>/).map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));
}

function toIconifyId(name: string): string {
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

export function ListIconPanel({
    opts,
    onOptsChange,
    resolvedNames,
}: {
    opts: AutoListOptions;
    onOptsChange: (patch: Partial<AutoListOptions>) => void;
    /** `id → name` from the config panel's datapoint cache, for the preview labels. */
    resolvedNames: Record<string, string>;
}) {
    const t = useT();
    const [pickerOpen, setPickerOpen] = useState(false);

    const entries = (opts.entries ?? []).filter((e) => !!e?.id);
    const icon = opts.entryIcon;
    const size = opts.entryIconSize;
    const color = opts.entryIconColor;
    const ownIconCount = entries.filter((e) => !!e.icon).length;

    const previewKey = entries.map((e) => `${e.id}|${e.icon ?? ''}|${e.iconSize ?? ''}`).join(',');
    const preview = useMemo(
        () =>
            entries.slice(0, PREVIEW_ROWS).map((e) => ({
                id: e.id,
                name: e.label || resolvedNames[e.id] || e.id.split('.').pop() || e.id,
                icon: e.icon ?? icon,
                size: e.iconSize ?? size ?? DEFAULT_SIZE,
                own: !!e.icon,
            })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [previewKey, icon, size, resolvedNames],
    );

    const label = { color: 'var(--text-secondary)' } as React.CSSProperties;
    const box: React.CSSProperties = {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
    };

    /** Drop every per-datapoint icon, so the list-wide default is what shows. */
    const clearOwnIcons = () =>
        onOptsChange({
            entries: (opts.entries ?? []).map((e) => ({ ...e, icon: undefined, iconSize: undefined })),
        });

    return (
        <div className="space-y-3">
            <p className="text-[11px]" style={{ ...label, opacity: 0.85 }}>
                {withStrong(t('cfg.list.icon.intro'))}
            </p>

            <div className="flex items-end gap-2">
                <div>
                    <label className="text-[10px] block mb-0.5" style={label}>
                        {t('layouts.field.icon')}
                    </label>
                    <div className="relative" style={{ width: 52 }}>
                        <button
                            onClick={() => setPickerOpen(true)}
                            title={icon || t('cfg.list.icon.pick')}
                            className="w-full flex items-center justify-center rounded-lg hover:opacity-80"
                            style={{ ...box, height: 32 }}
                        >
                            {icon ? (
                                <AuraIcon icon={toIconifyId(icon)} width={18} height={18} />
                            ) : (
                                <Plus size={15} style={{ color: 'var(--text-secondary)', opacity: 0.6 }} />
                            )}
                        </button>
                        {icon && (
                            <button
                                onClick={() =>
                                    onOptsChange({
                                        entryIcon: undefined,
                                        entryIconSize: undefined,
                                        entryIconColor: undefined,
                                    })
                                }
                                title={t('cfg.list.icon.remove')}
                                className="absolute -top-1.5 -right-1.5 flex items-center justify-center rounded-full hover:opacity-80"
                                style={{
                                    width: 15,
                                    height: 15,
                                    background: 'var(--app-bg)',
                                    border: '1px solid var(--app-border)',
                                    color: 'var(--text-secondary)',
                                }}
                            >
                                <X size={9} />
                            </button>
                        )}
                    </div>
                </div>
                {icon && (
                    <div style={{ width: 64 }}>
                        <label className="text-[10px] block mb-0.5" style={label}>
                            {t('badge.sizePx')}
                        </label>
                        <input
                            type="number"
                            min={8}
                            max={64}
                            className="w-full text-[11px] rounded-lg px-2 py-1.5 focus:outline-none"
                            style={box}
                            placeholder={String(DEFAULT_SIZE)}
                            value={size ?? ''}
                            onChange={(e) =>
                                onOptsChange({
                                    entryIconSize: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                            }
                        />
                    </div>
                )}
                {icon && (
                    <div className="pb-0.5">
                        <ColorField
                            label={t('wf.edit.header.color')}
                            value={color}
                            fallback={DEFAULT_COLOR}
                            onChange={(v) => onOptsChange({ entryIconColor: v })}
                        />
                    </div>
                )}
                <p className="text-[10px] flex-1 min-w-0 pb-1.5" style={{ ...label, opacity: 0.7 }}>
                    {icon ? icon : t('cfg.list.icon.none')}
                </p>
            </div>

            {ownIconCount > 0 && (
                <div className="rounded-lg px-2.5 py-2 space-y-1.5" style={{ border: '1px solid var(--app-border)' }}>
                    <p className="text-[10px]" style={{ ...label, opacity: 0.85 }}>
                        {t('cfg.list.icon.ownCount', { n: ownIconCount, total: entries.length })}
                    </p>
                    <button
                        onClick={clearOwnIcons}
                        className="text-[10px] rounded px-2 py-1 hover:opacity-80"
                        style={box}
                    >
                        {t('cfg.list.icon.clearOwn', { n: ownIconCount })}
                    </button>
                </div>
            )}

            {preview.length > 0 && (
                <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--app-border)' }}>
                    <div
                        className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide"
                        style={{ ...label, borderBottom: '1px solid var(--app-border)' }}
                    >
                        {t('cfg.list.display.preview', { n: preview.length, total: entries.length })}
                    </div>
                    <div>
                        {preview.map((p, i) => (
                            <div
                                key={p.id}
                                className="px-2 py-1 flex items-center gap-1.5"
                                style={{ borderTop: i ? '1px solid var(--app-border)' : undefined }}
                            >
                                {p.icon ? (
                                    <AuraIcon
                                        icon={toIconifyId(p.icon)}
                                        width={p.size}
                                        height={p.size}
                                        style={{ color: color ?? 'var(--text-secondary)', flexShrink: 0 }}
                                    />
                                ) : (
                                    <span style={{ width: DEFAULT_SIZE, flexShrink: 0 }} />
                                )}
                                <span className="text-[10px] truncate" style={{ color: 'var(--text-primary)' }}>
                                    {p.name}
                                </span>
                                {p.own && (
                                    <span className="text-[9px] shrink-0" style={{ ...label, opacity: 0.7 }}>
                                        {t('cfg.list.icon.ownIcon')}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {entries.length === 0 && (
                <p className="text-[11px]" style={label}>
                    {t('cfg.list.display.empty')}
                </p>
            )}

            {pickerOpen && (
                <IconPickerModal
                    current={icon ?? ''}
                    onSelect={(name) => {
                        onOptsChange({ entryIcon: name || undefined });
                        setPickerOpen(false);
                    }}
                    onClose={() => setPickerOpen(false)}
                />
            )}
        </div>
    );
}
