/**
 * The small panel a status-row entry opens on a click (#1098): a number field with
 * minus/plus for action 'set', the list of choices for action 'select'. Portaled next to
 * the symbol like the confirm popup, so a tile's overflow cannot clip it.
 *
 * Limits, step, choices and the value type come from the entry where it names them, else
 * from the object of the datapoint written (common.min/max/step/states/type).
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus } from 'lucide-react';
import { useT } from '../../i18n';
import { usePortalTarget } from '../../contexts/PortalTargetContext';
import { getObjectDirect } from '../../hooks/useIoBroker';
import { useEscapeLayer } from '../../utils/escapeStack';
import { parseCommonStates } from '../../utils/commonStates';
import { typedActionValue } from '../../utils/statusOverview';
import type { StatusItem } from '../../types';

interface Common {
    type?: string;
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    states?: unknown;
}

/** common of a datapoint, read once per id (getObjectDirect caches). */
export function useCommonOf(id: string, enabled = true): Common | null {
    const [common, setCommon] = useState<Common | null>(null);
    useEffect(() => {
        if (!enabled || !id) return;
        let live = true;
        void getObjectDirect(id).then((o) => live && setCommon((o?.common as Common | undefined) ?? {}));
        return () => {
            live = false;
        };
    }, [id, enabled]);
    return common;
}

/** The choices of a 'select' entry: its own `states`, else the object's. */
export function selectChoices(item: StatusItem, common: Common | null): Record<string, string> | null {
    return parseCommonStates(item.states?.trim() ? item.states : common?.states);
}

/** A picked choice typed for the datapoint: a number on a number state, a boolean on a boolean one. */
export function typedChoice(raw: string, common: Common | null): boolean | number | string {
    if (common?.type === 'string') return raw;
    if (common?.type === 'number') return Number(raw);
    if (common?.type === 'boolean') return raw === 'true' || raw === '1';
    return typedActionValue(raw);
}

/** Limits of a 'set' entry, the entry's own before the object's. */
export function setLimits(item: StatusItem, common: Common | null): { min?: number; max?: number; step: number } {
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const step = num(item.step) ?? num(common?.step);
    return {
        min: num(item.min) ?? num(common?.min),
        max: num(item.max) ?? num(common?.max),
        step: step && step > 0 ? step : 1,
    };
}

/** Clamped into the limits and rounded to the step's decimals (0.1 + 0.2 stays 0.3). */
export function clampStep(v: number, lim: { min?: number; max?: number; step: number }): number {
    const decimals = (String(lim.step).split('.')[1] ?? '').length;
    let out = Number(v.toFixed(Math.min(decimals, 10)));
    if (lim.min !== undefined) out = Math.max(lim.min, out);
    if (lim.max !== undefined) out = Math.min(lim.max, out);
    return out;
}

type Vars = Record<'appBg' | 'appSurface' | 'appBorder' | 'textPrimary' | 'textSecondary' | 'accent', string>;

function readVars(el: HTMLElement): Vars {
    const s = getComputedStyle(el);
    const v = (k: string, fallback: string) => s.getPropertyValue(k).trim() || fallback;
    return {
        appBg: v('--app-bg', '#ffffff'),
        appSurface: v('--app-surface', '#ffffff'),
        appBorder: v('--app-border', '#e5e7eb'),
        textPrimary: v('--text-primary', '#111827'),
        textSecondary: v('--text-secondary', '#6b7280'),
        accent: v('--accent', '#3b82f6'),
    };
}

export function StatusItemInput({
    item,
    writeDp,
    current,
    anchorRef,
    onWrite,
    onClose,
}: {
    item: StatusItem;
    /** The datapoint written; its object supplies what the entry leaves open. */
    writeDp: string;
    current: unknown;
    anchorRef: RefObject<HTMLElement | null>;
    onWrite: (val: boolean | number | string) => void;
    onClose: () => void;
}) {
    const t = useT();
    const portalTarget = usePortalTarget();
    const common = useCommonOf(writeDp);
    const isSet = item.action === 'set';
    const lim = setLimits(item, common);
    const choices = isSet ? null : selectChoices(item, common);
    const unit = item.unit ?? common?.unit ?? '';
    // Re-placed once the choices arrive: the panel grows and may have to go above.
    const hasChoices = choices !== null;

    const start = typeof current === 'number' ? current : parseFloat(String(current ?? ''));
    const [draft, setDraft] = useState(() => (Number.isFinite(start) ? String(start) : ''));
    const draftNum = parseFloat(draft.replace(',', '.'));
    const valid = Number.isFinite(draftNum);
    const bump = (dir: -1 | 1) => {
        const base = valid ? draftNum : (lim.min ?? 0);
        setDraft(String(clampStep(base + dir * lim.step, lim)));
    };
    const commitNumber = () => {
        if (!valid) return;
        onWrite(clampStep(draftNum, lim));
        onClose();
    };

    useEscapeLayer(onClose);
    const [pos, setPos] = useState<{ top: number; left: number; placeAbove: boolean } | null>(null);
    const [vars, setVars] = useState<Vars | null>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = anchorRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const margin = 6;
        const panelH = panelRef.current?.offsetHeight || (isSet ? 90 : 160);
        const placeAbove = r.bottom + margin + panelH > window.innerHeight;
        // Centred under the symbol, but kept inside the window: a symbol near the edge
        // would otherwise push half the panel off screen.
        const half = (panelRef.current?.offsetWidth ?? 160) / 2;
        const edge = 8;
        const left = Math.min(Math.max(r.left + r.width / 2, half + edge), window.innerWidth - half - edge);
        setPos({ top: placeAbove ? r.top - margin : r.bottom + margin, left, placeAbove });
        setVars(readVars(el));
    }, [anchorRef, isSet, hasChoices]);

    const btn = (primary: boolean): React.CSSProperties =>
        primary
            ? { background: vars?.accent, color: '#fff', border: 'none' }
            : { background: vars?.appBg, color: vars?.textSecondary, border: `1px solid ${vars?.appBorder}` };
    const stop = (e: React.SyntheticEvent) => e.stopPropagation();

    return createPortal(
        <>
            <div
                className="fixed inset-0 z-[399]"
                onPointerDown={stop}
                onClick={(e) => {
                    e.stopPropagation();
                    onClose();
                }}
            />
            <div
                ref={panelRef}
                data-aura-status-input={item.action}
                className="fixed z-[400] rounded-xl shadow-2xl px-3 py-2 flex flex-col gap-1.5"
                style={{
                    background: vars?.appSurface ?? '#ffffff',
                    border: `1px solid ${vars?.appBorder ?? '#e5e7eb'}`,
                    color: vars?.textPrimary,
                    top: pos?.top ?? -9999,
                    left: pos?.left ?? -9999,
                    transform: pos?.placeAbove ? 'translate(-50%, -100%)' : 'translateX(-50%)',
                    visibility: pos && vars ? 'visible' : 'hidden',
                    minWidth: 150,
                }}
                onClick={stop}
                onPointerDown={stop}
            >
                {item.label && (
                    <p
                        className="text-xs text-center font-medium whitespace-nowrap"
                        style={{ color: vars?.textPrimary }}
                    >
                        {item.label}
                    </p>
                )}
                {isSet ? (
                    <>
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                data-aura-status-input-minus
                                onClick={() => bump(-1)}
                                className="p-1 rounded-md"
                                style={btn(false)}
                                aria-label="-"
                            >
                                <Minus size={14} />
                            </button>
                            <input
                                type="text"
                                inputMode="decimal"
                                data-aura-status-input-value
                                value={draft}
                                autoFocus
                                onChange={(e) => setDraft(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitNumber();
                                }}
                                className="w-20 text-sm text-center rounded-md px-1 py-1 tabular-nums"
                                style={{
                                    background: vars?.appBg,
                                    color: vars?.textPrimary,
                                    border: `1px solid ${vars?.appBorder}`,
                                }}
                            />
                            <button
                                type="button"
                                data-aura-status-input-plus
                                onClick={() => bump(1)}
                                className="p-1 rounded-md"
                                style={btn(false)}
                                aria-label="+"
                            >
                                <Plus size={14} />
                            </button>
                            {unit && (
                                <span className="text-xs" style={{ color: vars?.textSecondary }}>
                                    {unit}
                                </span>
                            )}
                        </div>
                        {(lim.min !== undefined || lim.max !== undefined) && (
                            <p className="text-[10px] text-center" style={{ color: vars?.textSecondary }}>
                                {lim.min ?? '…'} – {lim.max ?? '…'}
                                {unit ? ` ${unit}` : ''}
                            </p>
                        )}
                        <div className="flex gap-1.5 justify-center">
                            <button
                                type="button"
                                data-aura-status-input-ok
                                disabled={!valid}
                                onClick={commitNumber}
                                className="px-2.5 py-1 rounded-md text-xs font-medium disabled:opacity-40"
                                style={btn(true)}
                            >
                                {t('common.ok')}
                            </button>
                            <button
                                type="button"
                                onClick={onClose}
                                className="px-2.5 py-1 rounded-md text-xs font-medium"
                                style={btn(false)}
                            >
                                {t('common.cancel')}
                            </button>
                        </div>
                    </>
                ) : choices ? (
                    <div className="flex flex-col gap-1 max-h-64 overflow-y-auto">
                        {Object.entries(choices).map(([value, label]) => {
                            const on = String(current) === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    data-aura-status-input-choice={value}
                                    aria-pressed={on}
                                    onClick={() => {
                                        onWrite(typedChoice(value, common));
                                        onClose();
                                    }}
                                    className="px-2.5 py-1 rounded-md text-xs text-left whitespace-nowrap"
                                    style={btn(on)}
                                >
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <p className="text-xs" style={{ color: vars?.textSecondary }}>
                        {common ? t('statusItems.noChoices') : '…'}
                    </p>
                )}
            </div>
        </>,
        portalTarget,
    );
}
