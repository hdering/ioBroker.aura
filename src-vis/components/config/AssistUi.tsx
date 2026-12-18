import type { CSSProperties, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/**
 * The look the assistants share (page assistant #1093, "Gerät hinzufügen"): cards on the
 * surface colour with a quiet header strip, a header with the accent symbol, status pills.
 */

/** A small status mark: found (green), check it (yellow), missing (orange), neutral info. */
export function StatusPill({
    tone,
    text,
    title,
    ...rest
}: {
    tone: 'ok' | 'warn' | 'miss' | 'info';
    text: ReactNode;
    title?: string;
    [k: `data-${string}`]: string | undefined;
}) {
    const color =
        tone === 'info'
            ? 'var(--text-secondary)'
            : tone === 'ok'
              ? 'var(--accent-green, #22c55e)'
              : tone === 'warn'
                ? 'var(--accent-yellow, #eab308)'
                : 'var(--accent-orange, #f59e0b)';
    return (
        <span
            className="shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
            style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}
            title={title}
            data-aura-recipe-pill={tone}
            {...rest}
        >
            <span className="rounded-full" style={{ width: 6, height: 6, background: color }} />
            {text}
        </span>
    );
}

/** The open item on top: symbol on the accent colour, a small line above, the name, pills right. */
export function AssistHeader({
    icon: Icon,
    over,
    name,
    right,
    ...rest
}: {
    icon: LucideIcon;
    over: ReactNode;
    name: ReactNode;
    right?: ReactNode;
    [k: `data-${string}`]: string | boolean | undefined;
}) {
    return (
        <div
            className="flex items-center gap-3 p-3 rounded-xl shrink-0"
            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
            {...rest}
        >
            <span
                className="flex items-center justify-center rounded-xl shrink-0"
                style={{ width: 42, height: 42, background: 'var(--accent)', color: '#fff' }}
            >
                <Icon size={21} />
            </span>
            <div className="min-w-0">
                <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                    {over}
                </div>
                <div className="text-base font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                    {name}
                </div>
            </div>
            <div className="flex-1" />
            {right && <div className="flex items-center gap-1.5 flex-wrap justify-end">{right}</div>}
        </div>
    );
}

/** A card with a header strip: an uppercase title, and beside it a hint or a count. */
export function AssistCard({
    title,
    aside,
    asideGrow,
    children,
    className = '',
    style,
    bodyClassName = 'flex flex-col',
    bodyStyle,
    ...rest
}: {
    title: ReactNode;
    /** Right of the title: a count (right-aligned), or with asideGrow a hint that fills the strip. */
    aside?: ReactNode;
    asideGrow?: boolean;
    children: ReactNode;
    className?: string;
    style?: CSSProperties;
    bodyClassName?: string;
    bodyStyle?: CSSProperties;
    [k: `data-${string}`]: string | boolean | undefined;
}) {
    return (
        <div
            className={`rounded-xl flex flex-col overflow-hidden ${className}`}
            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)', ...style }}
            {...rest}
        >
            <div
                className="flex items-center gap-2 px-3 py-2 shrink-0"
                style={{ borderBottom: '1px solid var(--app-border)', background: 'var(--app-bg)' }}
            >
                <span
                    className={`text-[11px] font-semibold uppercase tracking-wide ${asideGrow ? '' : 'flex-1'}`}
                    style={{ color: 'var(--text-secondary)' }}
                >
                    {title}
                </span>
                {aside !== undefined && (
                    <span
                        className={`text-[11px] ${asideGrow ? 'flex-1 truncate' : 'tabular-nums'}`}
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        {aside}
                    </span>
                )}
            </div>
            <div className={bodyClassName} style={bodyStyle}>
                {children}
            </div>
        </div>
    );
}

/** Segmented choice (two or three options) in the card look. */
export function Segmented<V extends string>({
    value,
    options,
    onChange,
    disabled,
    attr,
}: {
    value: V;
    options: readonly { value: V; icon?: LucideIcon; label: string; title?: string }[];
    onChange: (v: V) => void;
    disabled?: boolean;
    /** Data attribute each button carries with its value (tests). */
    attr: string;
}) {
    return (
        <div
            className="inline-flex rounded-lg p-0.5 gap-0.5"
            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
        >
            {options.map(({ value: v, icon: Icon, label, title }) => {
                const on = v === value;
                return (
                    <button
                        key={v}
                        type="button"
                        {...{ [attr]: v }}
                        aria-pressed={on}
                        disabled={disabled}
                        title={title}
                        onClick={() => onChange(v)}
                        className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md transition-colors"
                        style={{
                            background: on ? 'var(--accent)' : 'transparent',
                            color: on ? '#fff' : 'var(--text-secondary)',
                            fontWeight: on ? 600 : 400,
                        }}
                    >
                        {Icon && <Icon size={13} />} {label}
                    </button>
                );
            })}
        </div>
    );
}
