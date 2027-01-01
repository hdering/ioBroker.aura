import type { CSSProperties, ReactNode } from 'react';

export const fieldStyle: CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

export function choiceStyle(active: boolean): CSSProperties {
    return {
        background: active ? 'color-mix(in srgb, var(--accent) 14%, var(--app-bg))' : 'var(--app-bg)',
        border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
        color: 'var(--text-primary)',
    };
}

export function Heading({ title, text }: { title: string; text: string }) {
    return (
        <div className="mb-3">
            <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                {title}
            </h3>
            <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                {text}
            </p>
        </div>
    );
}

export function Label({ children }: { children: ReactNode }) {
    return (
        <div className="text-xs font-medium mt-5 mb-2" style={{ color: 'var(--text-secondary)' }}>
            {children}
        </div>
    );
}

/** One plain-language sentence under a setting: what it does. */
export function Hint({ children }: { children: ReactNode }) {
    return (
        <p className="text-xs mt-1.5 leading-snug" style={{ color: 'var(--text-secondary)' }}>
            {children}
        </p>
    );
}

/** Small pill choice. */
export function Pill({
    active,
    onClick,
    children,
    data,
}: {
    active: boolean;
    onClick: () => void;
    children: ReactNode;
    data?: Record<string, string>;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="px-3 py-1.5 rounded-lg text-xs"
            style={choiceStyle(active)}
            {...data}
        >
            {children}
        </button>
    );
}

/** A larger choice card with a title, an optional picture and one line of explanation. */
export function ChoiceCard({
    active,
    onClick,
    title,
    hint,
    picture,
    data,
}: {
    active: boolean;
    onClick: () => void;
    title: string;
    hint?: string;
    picture?: ReactNode;
    data?: Record<string, string>;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="flex flex-col items-start gap-1.5 p-2.5 rounded-xl text-left"
            style={choiceStyle(active)}
            {...data}
        >
            {picture}
            <span className="text-sm font-medium">{title}</span>
            {hint && (
                <span className="text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {hint}
                </span>
            )}
        </button>
    );
}

/** A number with a few sensible presets and a field for anything else. */
export function NumberPicker({
    label,
    hint,
    value,
    presets,
    onChange,
    min,
    max,
    unit = 'px',
    data,
}: {
    label: string;
    hint: string;
    value: number;
    presets: number[];
    onChange: (v: number) => void;
    min: number;
    max: number;
    unit?: string;
    data?: string;
}) {
    return (
        <div>
            <Label>{label}</Label>
            <div className="flex items-center gap-1.5 flex-wrap">
                {presets.map((p) => (
                    <Pill key={p} active={value === p} onClick={() => onChange(p)}>
                        {p} {unit}
                    </Pill>
                ))}
                <input
                    type="number"
                    min={min}
                    max={max}
                    value={value}
                    data-aura-setup-number={data}
                    onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.round(n))));
                    }}
                    className="w-20 px-2 py-1 rounded-lg text-xs"
                    style={fieldStyle}
                />
            </div>
            <Hint>{hint}</Hint>
        </div>
    );
}

export function Check({
    checked,
    onChange,
    label,
    hint,
    data,
}: {
    checked: boolean;
    onChange: (v: boolean) => void;
    label: string;
    hint?: string;
    data?: string;
}) {
    return (
        <label className="flex items-start gap-2 mt-3 text-sm cursor-pointer" style={{ color: 'var(--text-primary)' }}>
            <input
                type="checkbox"
                checked={checked}
                data-aura-setup-check={data}
                onChange={(e) => onChange(e.target.checked)}
                className="mt-0.5"
            />
            <span>
                {label}
                {hint && (
                    <span className="block text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {hint}
                    </span>
                )}
            </span>
        </label>
    );
}

/** Settings on the left, the drawings on the right (stacked on narrow screens). */
export function WithPreview({ children, preview }: { children: ReactNode; preview: ReactNode }) {
    return (
        <div className="grid md:grid-cols-[1fr_400px] 2xl:grid-cols-[1fr_480px] gap-6">
            <div className="min-w-0">{children}</div>
            <div className="space-y-3" data-aura-setup-pictures>
                {preview}
            </div>
        </div>
    );
}
