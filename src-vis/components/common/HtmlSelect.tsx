/**
 * HtmlSelect — a select-style dropdown whose options can render arbitrary
 * React content (text, <img> logos, sanitised HTML, icons), which a native
 * <select>/<option> cannot do.
 *
 * The open list is rendered into a portal (usePortalTarget) so it is not
 * clipped by the widget's overflow, positioned + viewport-clamped like the
 * PortalDropdown in WidgetFrame.tsx. Each option supplies a precomputed
 * `content` node so this component stays agnostic of how labels are rendered.
 */
import { useScaledPx } from '../../contexts/UiScaleContext';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { usePortalTarget } from '../../contexts/PortalTargetContext';

export interface HtmlSelectEntry {
    value: string;
    content: React.ReactNode;
}

/** Control size. `sm` is the original look, so an unset size renders as before. */
export type HtmlSelectSize = 'sm' | 'md' | 'lg';

/**
 * Per-size classes for the closed control, the chevron and the menu rows.
 *
 * Deliberately Tailwind text classes rather than inline px: `text-*` carries
 * `--font-scale` (index.css), so a dashboard's own font scaling keeps working on
 * top of the chosen size. The paddings are plain px — they set the control's
 * height and should not scale twice.
 */
const SIZE: Record<HtmlSelectSize, { control: string; chevron: number; chevronPos: string; item: string }> = {
    sm: { control: 'text-xs pl-2.5 pr-7 py-1.5', chevron: 12, chevronPos: 'right-2', item: 'text-xs px-3 py-1.5' },
    md: { control: 'text-sm pl-3 pr-8 py-2', chevron: 14, chevronPos: 'right-2.5', item: 'text-sm px-3 py-2' },
    lg: {
        control: 'text-base pl-3.5 pr-9 py-2.5',
        chevron: 16,
        chevronPos: 'right-3',
        item: 'text-base px-3.5 py-2.5',
    },
};

/**
 * Theme vars the portaled menu references (directly or via inheritance). They
 * are copied from the anchor's resolved style onto the portal panel so the menu
 * matches the widget's theme even when it portals into a differently-themed
 * scope (e.g. a per-layout theme is scoped to [data-aura-app="frontend"] while
 * the menu lands on document.body, which only carries the global :root theme).
 */
const THEME_VAR_NAMES = [
    '--app-bg',
    '--app-surface',
    '--app-border',
    '--widget-bg',
    '--widget-border',
    '--widget-radius',
    '--widget-shadow',
    '--text-primary',
    '--text-secondary',
    '--accent',
    '--accent-green',
    '--accent-yellow',
    '--accent-red',
] as const;

interface Props {
    entries: HtmlSelectEntry[];
    /** Currently selected entry value (''=none). */
    value: string;
    onPick: (value: string) => void;
    /** Stretch to the container width instead of hugging the current label —
     *  what a list row with a fixed control width or a card cell needs. */
    fullWidth?: boolean;
    /** Shown while no entry matches the value. Default a dash; a list row hands
     *  in the raw value so an unmapped state stays readable. */
    placeholder?: React.ReactNode;
    /** Extra style for the closed control — a custom-grid cell hands in its own
     *  font size, colour and weight so the dropdown matches the rest of the cell. */
    style?: React.CSSProperties;
    /** Control size (#679). Default 'sm' — the size this component always had. */
    size?: HtmlSelectSize;
}

export function HtmlSelect({ entries, value, onPick, fullWidth, placeholder, style, size = 'sm' }: Props) {
    const [open, setOpen] = useState(false);
    const anchorRef = useRef<HTMLButtonElement>(null);
    const sz = SIZE[size] ?? SIZE.sm;
    const chevronPx = useScaledPx(sz.chevron);

    const current = entries.find((e) => e.value === value);

    return (
        <div
            className={`aura-widget-action relative ${fullWidth ? 'flex w-full' : 'inline-flex'} items-center`}
            style={{ minWidth: 0 }}
        >
            <button
                ref={anchorRef}
                type="button"
                onClick={() => setOpen((v) => !v)}
                className={`nodrag rounded-lg focus:outline-none inline-flex items-center truncate ${sz.control} ${fullWidth ? 'w-full' : ''}`}
                style={{
                    background: 'var(--app-bg)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--app-border)',
                    maxWidth: '100%',
                    ...style,
                }}
            >
                {current ? (
                    current.content
                ) : (
                    <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {placeholder ?? '–'}
                    </span>
                )}
            </button>
            <ChevronDown
                size={chevronPx}
                className={`absolute ${sz.chevronPos} pointer-events-none`}
                style={{ color: 'var(--text-secondary)' }}
            />
            {open && (
                <HtmlSelectMenu
                    anchorRef={anchorRef}
                    entries={entries}
                    value={value}
                    itemCls={sz.item}
                    onClose={() => setOpen(false)}
                    onPick={(v) => {
                        onPick(v);
                        setOpen(false);
                    }}
                />
            )}
        </div>
    );
}

function HtmlSelectMenu({
    anchorRef,
    entries,
    value,
    itemCls,
    onClose,
    onPick,
}: {
    anchorRef: React.RefObject<HTMLButtonElement>;
    entries: HtmlSelectEntry[];
    value: string;
    /** Font size and padding of one menu row — matches the closed control. */
    itemCls: string;
    onClose: () => void;
    onPick: (value: string) => void;
}) {
    const portalTarget = usePortalTarget();
    const panelRef = useRef<HTMLDivElement>(null);

    // Position below the trigger, clamped into the viewport (flip up if needed).
    useLayoutEffect(() => {
        const panel = panelRef.current;
        const anchor = anchorRef.current;
        if (!panel || !anchor) return;

        // Inherit the widget's theme: copy the anchor's resolved CSS vars onto the
        // panel so var(--app-surface) etc. resolve to the same values the trigger
        // uses, regardless of which DOM scope the portal target lives in.
        const cs = getComputedStyle(anchor);
        for (const name of THEME_VAR_NAMES) {
            const v = cs.getPropertyValue(name).trim();
            if (v) panel.style.setProperty(name, v);
        }

        const panelRect = panel.getBoundingClientRect();
        const anchorRect = anchor.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const GAP = 4;

        let left = anchorRect.left;
        if (left + panelRect.width > vw - GAP) left = vw - GAP - panelRect.width;
        if (left < GAP) left = GAP;

        let top = anchorRect.bottom + GAP;
        if (top + panelRect.height > vh - GAP) top = anchorRect.top - panelRect.height - GAP;
        if (top < GAP) top = GAP;

        panel.style.top = `${top}px`;
        panel.style.left = `${left}px`;
        panel.style.minWidth = `${anchorRect.width}px`;
        panel.style.visibility = 'visible';
    });

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (
                anchorRef.current &&
                !anchorRef.current.contains(e.target as Node) &&
                panelRef.current &&
                !panelRef.current.contains(e.target as Node)
            ) {
                onClose();
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [anchorRef, onClose]);

    return createPortal(
        <div
            ref={panelRef}
            className="nodrag fixed z-[9999] rounded-lg shadow-2xl py-1 overflow-auto"
            style={{
                top: -9999,
                left: -9999,
                maxHeight: '60vh',
                background: 'var(--app-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--app-border)',
                visibility: 'hidden',
            }}
            onMouseDown={(e) => e.stopPropagation()}
        >
            {entries.length === 0 && (
                <div className={itemCls} style={{ color: 'var(--text-secondary)' }}>
                    –
                </div>
            )}
            {entries.map((e) => (
                <button
                    key={e.value}
                    type="button"
                    onClick={() => onPick(e.value)}
                    className={`w-full text-left flex items-center hover:opacity-80 ${itemCls}`}
                    style={{ background: e.value === value ? 'var(--app-bg)' : 'transparent' }}
                >
                    {e.content}
                </button>
            ))}
        </div>,
        portalTarget,
    );
}
