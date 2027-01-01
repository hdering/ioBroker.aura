/**
 * Protocol of the door lock widget (#1092) — "who opened when", from nuki-extended's
 * `logs` datapoint (parseLockLog). Opened from the "last action" line or, in the
 * compact layout, from the history button. Rendered into the portal target like
 * the other widget modals so it overlays the dashboard and picks up the frontend theme.
 */
import { createPortal } from 'react-dom';
import { DoorClosed, DoorOpen, Lock, LockOpen, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { usePortalTarget, usePortalThemeVars } from '../../contexts/PortalTargetContext';
import { useWidgetDialogZ } from '../../contexts/OverlayZContext';
import { useT } from '../../i18n';
import type { TranslationKey } from '../../i18n';
import { useEscapeLayer } from '../../utils/escapeStack';
import type { LockLogAction, LockLogEntry } from '../../utils/lock';

interface Props {
    title: string;
    entries: LockLogEntry[];
    onClose: () => void;
}

export const LOG_ACTION_LOOK: Record<LockLogAction, { Icon: LucideIcon; label: TranslationKey; color: string }> = {
    lock: { Icon: Lock, label: 'lock.action.lock', color: 'var(--accent-green)' },
    unlock: { Icon: LockOpen, label: 'lock.action.unlock', color: 'var(--accent-yellow)' },
    open: { Icon: DoorOpen, label: 'lock.action.open', color: 'var(--accent)' },
    lockngo: { Icon: Lock, label: 'lock.log.lockngo', color: 'var(--accent-green)' },
    lockngoOpen: { Icon: DoorOpen, label: 'lock.log.lockngoOpen', color: 'var(--accent)' },
    doorOpened: { Icon: DoorOpen, label: 'lock.log.doorOpened', color: 'var(--text-secondary)' },
    doorClosed: { Icon: DoorClosed, label: 'lock.log.doorClosed', color: 'var(--text-secondary)' },
    doorAjar: { Icon: DoorOpen, label: 'lock.log.doorAjar', color: 'var(--accent-yellow)' },
};

/** "User3 · Fingerabdruck" — who and how, whichever of the two is known. */
export function logWho(e: LockLogEntry, t: (k: TranslationKey) => string): string {
    const via = e.via ? t(`lock.log.via.${e.via}` as TranslationKey) : '';
    // "Nuki Web" / "Nuki Keypad" already say how — no "Nuki Web · Nuki Web".
    const parts = [e.user, via && via.toLowerCase() !== e.user.toLowerCase() ? via : ''].filter(Boolean);
    return parts.join(' · ');
}

export function LockLogModal({ title, entries, onClose }: Props) {
    const t = useT();
    const portal = usePortalTarget();
    const themeVars = usePortalThemeVars();
    const dialogZ = useWidgetDialogZ();
    useEscapeLayer(onClose);
    const locale = t('echart.dateLocale');
    const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit' });
    const timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });

    let lastDay = '';
    return createPortal(
        <div
            data-aura-app="frontend"
            className="aura-lock-log-modal fixed inset-0 flex items-center justify-center p-4"
            style={{ zIndex: dialogZ, background: 'rgba(0,0,0,0.5)', color: 'var(--text-primary)', ...themeVars }}
            onClick={onClose}
        >
            <div
                className="rounded-2xl shadow-2xl w-full max-w-sm flex flex-col"
                style={{
                    background: 'var(--app-surface)',
                    border: '1px solid var(--app-border)',
                    maxHeight: 'min(80vh, 640px)',
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <div
                    className="flex items-center gap-2 px-4 py-3 border-b shrink-0"
                    style={{ borderColor: 'var(--app-border)' }}
                >
                    <p className="text-sm font-semibold flex-1 truncate">
                        {t('lock.log.title')}
                        {title ? ` · ${title}` : ''}
                    </p>
                    <button
                        onClick={onClose}
                        className="hover:opacity-70"
                        style={{ color: 'var(--text-secondary)' }}
                        aria-label={t('lock.log.close')}
                    >
                        <X size={16} />
                    </button>
                </div>
                <div className="aura-scroll overflow-y-auto px-4 py-2">
                    {entries.length === 0 && (
                        <p className="text-xs py-4 text-center" style={{ color: 'var(--text-secondary)' }}>
                            {t('lock.log.empty')}
                        </p>
                    )}
                    {entries.map((e, i) => {
                        const day = dayFmt.format(e.time);
                        const showDay = day !== lastDay;
                        lastDay = day;
                        const look = LOG_ACTION_LOOK[e.action];
                        const Icon = e.failed ? TriangleAlert : look.Icon;
                        const color = e.failed ? 'var(--accent-red)' : look.color;
                        const who = logWho(e, t);
                        return (
                            <div key={`${e.time}-${i}`}>
                                {showDay && (
                                    <p
                                        className="text-[11px] font-medium pt-2 pb-1"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {day}
                                    </p>
                                )}
                                <div
                                    className="aura-lock-log-entry flex items-center gap-2.5 py-1.5"
                                    data-failed={e.failed || undefined}
                                >
                                    <Icon size={16} className="shrink-0" style={{ color }} />
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm truncate" style={e.failed ? { color } : undefined}>
                                            {e.failed
                                                ? `${t(look.label)} – ${t(`lock.log.reason.${e.reason ?? 'other'}` as TranslationKey)}`
                                                : t(look.label)}
                                        </p>
                                        {who && (
                                            <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                                                {who}
                                            </p>
                                        )}
                                    </div>
                                    <span
                                        className="text-xs tabular-nums shrink-0"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {timeFmt.format(e.time)}
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>,
        portal,
    );
}
