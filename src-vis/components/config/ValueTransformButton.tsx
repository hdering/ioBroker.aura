import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FunctionSquare, X } from 'lucide-react';
import { usePortalThemeVars } from '../../contexts/PortalTargetContext';
import { matchValueTransformPreset } from '../../utils/valueTransform';
import { hasTimeDisplay } from '../../utils/timeDisplay';
import { useEscapeLayer } from '../../utils/escapeStack';
import { ValueTransformFields, type ValueTransformPatch } from './ValueTransformFields';
import { useT } from '../../i18n';

interface ValueTransformButtonProps {
    factor?: number;
    offset?: number;
    /** Stored selection id; takes precedence over factor/offset matching. */
    presetId?: string;
    /** Stored time output preset id (or 'custom'). */
    timeFormat?: string;
    /** Stored token pattern for the 'custom' time format. */
    timePattern?: string;
    /** Show the time-formatting section — only for targets that render the value as text. */
    allowTimeFormat?: boolean;
    /** The target also WRITES its datapoint — the conversion runs both ways (issue #682). */
    writable?: boolean;
    /** Datapoint reference of the edited target; drives the live preview. */
    dpId?: string;
    onPatch: (patch: ValueTransformPatch) => void;
    /** When true, selecting a preset also fills the `unit` field. */
    fillUnit?: boolean;
    /** Store "Keine" as 'none' so it switches off a list-wide default. */
    explicitNone?: boolean;
    /** Stored expression (preset 'expr'). */
    expr?: string;
    /** Offer "Ausdruck…" — only where the renderer applies it (the lists, issue #794). */
    allowExpr?: boolean;
    /** Stored automatic unit switch (shown with the time format). */
    autoUnit?: boolean;
    /** Stored decimals above the smallest unit of the ladder. */
    autoUnitDecimals?: number;
    /** A list-wide automatic unit is in effect here. */
    inheritedAutoUnit?: boolean;
    /** The target's suffix is its unit (custom dp cell). */
    autoUnitFromSuffix?: boolean;
    /** Icon size — match the sibling picker / JSON-path buttons. */
    size?: number;
    /** Extra classes on the button, e.g. a height when the sibling field can wrap. */
    className?: string;
}

/**
 * Compact control to attach a display-only value transform (factor/offset, and
 * optionally a time format) to a datapoint. Sits next to the DP picker button;
 * clicking opens a small popover with the preset dropdowns + manual fields
 * instead of taking inline space.
 */
export function ValueTransformButton({
    factor,
    offset,
    presetId,
    timeFormat,
    timePattern,
    allowTimeFormat = false,
    writable = false,
    dpId,
    onPatch,
    fillUnit = false,
    explicitNone = false,
    expr,
    allowExpr = false,
    autoUnit,
    autoUnitDecimals,
    inheritedAutoUnit = false,
    autoUnitFromSuffix = false,
    size = 13,
    className = '',
}: ValueTransformButtonProps) {
    const t = useT();
    const themeVars = usePortalThemeVars();
    const [open, setOpen] = useState(false);
    const closePopover = useCallback(() => setOpen(false), []);
    const btnRef = useRef<HTMLButtonElement | null>(null);
    const popRef = useRef<HTMLDivElement | null>(null);
    const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

    const active =
        (allowExpr && presetId === 'expr'
            ? !!expr?.trim()
            : presetId !== 'expr' && matchValueTransformPreset(factor, offset) !== 'none') ||
        hasTimeDisplay(timeFormat) ||
        (allowTimeFormat && autoUnit === true);

    useLayoutEffect(() => {
        if (!open || !btnRef.current) return;
        const r = btnRef.current.getBoundingClientRect();
        const width = 280;
        const left = Math.max(8, Math.min(window.innerWidth - width - 8, r.right - width));
        setPos({ left, top: r.bottom + 6 });
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            const target = e.target as Node;
            if (popRef.current?.contains(target) || btnRef.current?.contains(target)) return;
            setOpen(false);
        };
        window.addEventListener('mousedown', onDown, true);
        return () => window.removeEventListener('mousedown', onDown, true);
    }, [open]);

    // Escape closes the popover only, never the config dialog behind it.
    useEscapeLayer(closePopover, open);

    return (
        <>
            <button
                ref={btnRef}
                type="button"
                onClick={() => setOpen((v) => !v)}
                title={
                    writable
                        ? t('cfg.valueTransform.labelWritable')
                        : allowTimeFormat
                          ? t('cfg.valueTransform.btnTitleTime')
                          : t('cfg.valueTransform.labelDisplay')
                }
                className={`px-2 rounded-lg hover:opacity-80 shrink-0 relative flex items-center justify-center ${className}`}
                style={{
                    background: active ? 'color-mix(in srgb, var(--accent) 18%, var(--app-bg))' : 'var(--app-bg)',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                }}
            >
                <FunctionSquare size={size} />
            </button>
            {open &&
                pos &&
                createPortal(
                    <div
                        ref={popRef}
                        style={{
                            ...themeVars,
                            position: 'fixed',
                            left: pos.left,
                            top: pos.top,
                            width: 280,
                            zIndex: 10000,
                            background: 'linear-gradient(var(--app-surface), var(--app-surface)), var(--app-bg)',
                            border: '1px solid var(--app-border)',
                            borderRadius: '0.6rem',
                            padding: '10px',
                            boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
                        }}
                    >
                        <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {allowTimeFormat
                                    ? t('cfg.valueTransform.popTitleTime')
                                    : t('cfg.valueTransform.popTitle')}
                            </span>
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                className="hover:opacity-60"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                <X size={13} />
                            </button>
                        </div>
                        <ValueTransformFields
                            factor={factor}
                            offset={offset}
                            presetId={presetId}
                            timeFormat={timeFormat}
                            timePattern={timePattern}
                            allowTimeFormat={allowTimeFormat}
                            writable={writable}
                            dpId={dpId}
                            onPatch={onPatch}
                            fillUnit={fillUnit}
                            explicitNone={explicitNone}
                            expr={expr}
                            allowExpr={allowExpr}
                            autoUnit={autoUnit}
                            autoUnitDecimals={autoUnitDecimals}
                            inheritedAutoUnit={inheritedAutoUnit}
                            autoUnitFromSuffix={autoUnitFromSuffix}
                        />
                    </div>,
                    document.body,
                )}
        </>
    );
}
