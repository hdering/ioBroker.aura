/**
 * Popup at the very top left of the admin content, over the save bar, when another
 * session (browser, frontend, MCP) saved the config: taken over, waiting for the
 * next save, or merged into it. Floats, so nothing below moves; one long line
 * rather than a tall box.
 */
import { useEffect } from 'react';
import { AlertTriangle, GitMerge, RefreshCw, X } from 'lucide-react';
import { useT } from '../../i18n';
import { clearRemoteNotice, getRemoteNotice, useRemoteNotice } from '../../store/remoteChangeNotice';
import { isDirty, subscribeDirty } from '../../store/persistManager';

const HIDE_AFTER_MS: Record<string, number | undefined> = { applied: 10000, merged: 15000 };

/** `inset`: distance from the left edge — past the menu button on narrow screens. */
export function RemoteChangeNotice({ inset = 12 }: { inset?: number }) {
    const t = useT();
    const notice = useRemoteNotice();

    useEffect(() => {
        const ms = notice ? HIDE_AFTER_MS[notice.kind] : undefined;
        if (!ms) return;
        const id = setTimeout(clearRemoteNotice, ms);
        return () => clearTimeout(id);
    }, [notice]);

    // "Waits for your save" is void once nothing is unsaved any more — a save
    // replaces it with "merged", a discard with "applied".
    useEffect(
        () =>
            subscribeDirty(() => {
                if (getRemoteNotice()?.kind === 'held' && !isDirty()) clearRemoteNotice();
            }),
        [],
    );

    if (!notice) return null;
    const warn = notice.kind === 'held' || notice.conflicts > 0;
    const tone = warn ? 'var(--accent-yellow)' : 'var(--accent)';
    const Icon = notice.kind === 'applied' ? RefreshCw : warn ? AlertTriangle : GitMerge;
    const title =
        notice.kind === 'applied'
            ? t('admin.save.remoteApplied')
            : notice.kind === 'held'
              ? t('admin.save.remoteHeld')
              : t('admin.save.remoteMerged');
    const detail =
        notice.kind === 'held'
            ? t('admin.save.remoteHeldDetail')
            : notice.conflicts > 0
              ? t('admin.save.remoteConflicts', { n: String(notice.conflicts) })
              : null;

    return (
        <div
            className="absolute z-30 flex items-center gap-2 pl-3 pr-1 py-1 rounded-lg shadow-lg"
            style={{
                top: 6,
                left: inset,
                maxWidth: `min(720px, calc(100% - ${inset + 12}px))`,
                minHeight: 32,
                background: 'var(--app-surface)',
                border: `1px solid color-mix(in srgb, ${tone} 50%, var(--app-border))`,
                borderLeft: `3px solid ${tone}`,
                color: 'var(--text-primary)',
            }}
            data-remote-notice={notice.kind}
            role={warn ? 'alert' : 'status'}
        >
            <Icon size={14} className="shrink-0" style={{ color: tone }} />
            <div className="flex-1 min-w-0 text-xs leading-snug">
                <span className="font-semibold">{title}</span>
                {detail && <span style={{ color: 'var(--text-secondary)' }}> · {detail}</span>}
            </div>
            <button
                type="button"
                onClick={clearRemoteNotice}
                className="shrink-0 flex items-center justify-center w-6 h-6 rounded-md hover:opacity-80 transition-opacity"
                style={{ color: 'var(--text-secondary)' }}
                aria-label={t('admin.save.remoteDismiss')}
                title={t('admin.save.remoteDismiss')}
            >
                <X size={13} />
            </button>
        </div>
    );
}
