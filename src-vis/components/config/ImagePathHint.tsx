import { useT, type TranslationKey } from '../../i18n';

/** Every accepted image source, shared by all places where an image URL or an
 *  image datapoint can be configured (image widget, custom cells, JSON table
 *  columns, image popups, state images, cover art). Rendered collapsed so it
 *  never blows up the options panel. (issue #519) */
const IMAGE_PATH_EXAMPLES: { path: string; noteKey: TranslationKey }[] = [
    { path: 'https://server/bild.png', noteKey: 'cfg.image.noteExternal' },
    { path: '/adapter/pirate-weather/icons/icebear/cloudy.svg', noteKey: 'cfg.image.noteAdapterAsset' },
    { path: '/vis.0/main/bild.png', noteKey: 'cfg.image.noteFs' },
    { path: 'sonos/coverImage/192.168.1.10.png', noteKey: 'cfg.image.noteRelative' },
    { path: 'aura-file:/opt/iobroker/…/icon.png', noteKey: 'cfg.image.noteAuraFile' },
    { path: 'data:image/png;base64,iVBORw0…', noteKey: 'cfg.image.noteDataUri' },
    { path: 'iVBORw0KGgo…', noteKey: 'cfg.image.noteBase64' },
    { path: '<svg xmlns="…">…</svg>', noteKey: 'cfg.image.noteSvg' },
];

/** From this size on an embedded image gets a warning — small icons are harmless. */
const INLINE_WARN_BYTES = 20 * 1024;

/**
 * Size of an image embedded in the value (data: URI or raw Base64), or 0 when the
 * value is a path, a URL or SVG markup.
 */
export function inlineImageBytes(value: unknown): number {
    if (typeof value !== 'string') return 0;
    if (value.startsWith('data:')) return value.length;
    // Raw Base64 (a camera snapshot pasted in): long and only Base64 characters.
    if (value.length > 256 && /^[A-Za-z0-9+/=\s]+$/.test(value.slice(0, 256))) return value.length;
    return 0;
}

/**
 * `values`: the image source(s) of this field. An embedded image above
 * INLINE_WARN_BYTES gets a warning under the field: it is part of the saved
 * configuration, so every device loads it on every start (#882).
 */
export function ImagePathHint({ className, values }: { className?: string; values?: unknown[] }) {
    const t = useT();
    const inlineBytes = (values ?? []).reduce<number>((n, v) => n + inlineImageBytes(v), 0);
    return (
        <>
            {inlineBytes >= INLINE_WARN_BYTES && (
                <p className="text-[10px] leading-snug" style={{ color: 'var(--accent-yellow, #f59e0b)' }}>
                    {t('cfg.image.inlineWarn', { kb: Math.round(inlineBytes / 1024) })}
                </p>
            )}
            <details className={className}>
                <summary
                    className="text-[10px] cursor-pointer select-none"
                    style={{ color: 'var(--text-secondary)', opacity: 0.8 }}
                >
                    {t('cfg.image.whichPaths')}
                </summary>
                <ul className="mt-1 space-y-0.5">
                    {IMAGE_PATH_EXAMPLES.map((e) => (
                        <li key={e.path} className="text-[10px] leading-snug break-all">
                            <code className="font-mono" style={{ color: 'var(--accent)' }}>
                                {e.path}
                            </code>
                            <span style={{ color: 'var(--text-secondary)', opacity: 0.75 }}> — {t(e.noteKey)}</span>
                        </li>
                    ))}
                </ul>
                <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.75 }}>
                    {t('cfg.image.pathsHint')}
                </p>
            </details>
        </>
    );
}
