/**
 * Pieces of the protection mode (#1091) shared by the settings of sections, tabs
 * and widgets: „Sichtbar für“ (only with the rules per ioBroker user on) and the
 * wrapper that greys out a PIN part in "ioBroker users only".
 */
import type { ReactNode } from 'react';
import { useT } from '../../i18n';
import { useAuthStore } from '../../store/authStore';
import type { AccessRule } from '../../store/dashboardStore';
import { RuleChips, usePrincipals } from '../../pages/admin/layouts/manage/AccessUsers';

/** Which protection runs, as the login page read it; null before that. */
export function useAccessMode() {
    return useAuthStore((s) => s.loginInfo?.mode ?? null);
}

/** A view PIN does not apply in "ioBroker users only": greyed out and locked, kept stored. */
export function OffInIobroker({ children, note }: { children: ReactNode; note: string }) {
    const off = useAccessMode() === 'iobroker';
    if (!off) return <>{children}</>;
    return (
        <div className="space-y-1.5">
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }} data-aura-view-pin-off>
                {note}
            </p>
            <div
                ref={(el) => {
                    if (el) el.inert = true;
                }}
                style={{ opacity: 0.45, filter: 'grayscale(1)' }}
                aria-disabled
            >
                {children}
            </div>
        </div>
    );
}

/** „Sichtbar für“ with its chips; nothing in "PIN only" (the rules do not apply there). */
export function VisibilityField({
    rule,
    onChange,
    emptyLabel,
    className,
}: {
    rule: AccessRule | undefined;
    onChange: (rule: AccessRule | undefined) => void;
    emptyLabel?: string;
    className?: string;
}) {
    const t = useT();
    const mode = useAccessMode();
    const principals = usePrincipals();
    if (!mode || mode === 'pin') return null;
    return (
        <div className={className} data-aura-visibility-field>
            <p className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('wvis.title')}
            </p>
            <RuleChips
                rule={rule}
                principals={principals}
                onChange={onChange}
                emptyLabel={emptyLabel ?? t('access.vis.everyone')}
            />
        </div>
    );
}
