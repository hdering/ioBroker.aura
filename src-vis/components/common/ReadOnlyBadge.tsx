import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { useAccessStore } from '../../store/accessStore';
import { useT } from '../../i18n';

/**
 * A read-only viewer (#1091) sees a small padlock in the corner; when a control
 * is pressed anyway, the write stays out (useIoBroker) and the badge says why
 * for a moment instead of letting the button look broken.
 */
export function ReadOnlyBadge() {
    const t = useT();
    const me = useAccessStore((s) => s.me);
    const blockedAt = useAccessStore((s) => s.blockedAt);
    const [explain, setExplain] = useState(false);

    useEffect(() => {
        if (!blockedAt) return;
        setExplain(true);
        const timer = setTimeout(() => setExplain(false), 3500);
        return () => clearTimeout(timer);
    }, [blockedAt]);

    if (!me?.readOnly) return null;
    return (
        <div
            role="status"
            aria-live="polite"
            data-testid="viewer-readonly"
            className="fixed z-[60] bottom-3 left-3 flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs shadow-md pointer-events-none select-none"
            style={{
                background: 'var(--widget-bg)',
                color: explain ? 'var(--accent-red)' : 'var(--text-secondary)',
                border: `1px solid ${explain ? 'var(--accent-red)' : 'var(--app-border)'}`,
                opacity: explain ? 1 : 0.85,
                transition: 'color 150ms, border-color 150ms, opacity 150ms',
            }}
        >
            <Lock size={12} />
            <span>
                {explain
                    ? t('viewer.blocked')
                    : me.user
                      ? t('viewer.readOnlyAs', { user: me.user })
                      : t('viewer.readOnly')}
            </span>
        </div>
    );
}
