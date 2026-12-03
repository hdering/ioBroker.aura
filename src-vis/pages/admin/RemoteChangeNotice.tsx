/**
 * Highlighted chip in the admin save bar when another session (browser, frontend,
 * MCP) saved the config: taken over, waiting for the next save, or merged into it.
 */
import { useEffect } from 'react';
import { AlertTriangle, GitMerge, RefreshCw, X } from 'lucide-react';
import { useT } from '../../i18n';
import { clearRemoteNotice, getRemoteNotice, useRemoteNotice } from '../../store/remoteChangeNotice';
import { isDirty, subscribeDirty } from '../../store/persistManager';

const HIDE_AFTER_MS: Record<string, number | undefined> = { applied: 10000, merged: 15000 };

export function RemoteChangeNotice() {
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
        <span
            className="flex items-center gap-1.5 pl-2 pr-0.5 py-0.5 rounded-md text-xs min-w-0"
            style={{
                background: `color-mix(in srgb, ${tone} 18%, transparent)`,
                border: `1px solid color-mix(in srgb, ${tone} 55%, transparent)`,
                color: 'var(--text-primary)',
            }}
            title={detail ? `${title} · ${detail}` : title}
            data-remote-notice={notice.kind}
            role={warn ? 'alert' : 'status'}
        >
            <Icon size={13} className="shrink-0" style={{ color: tone }} />
            <span className="truncate">
                <span className="font-medium">{title}</span>
                {detail && <span style={{ color: 'var(--text-secondary)' }}> · {detail}</span>}
            </span>
            <button
                type="button"
                onClick={clearRemoteNotice}
                className="shrink-0 flex items-center justify-center w-5 h-5 rounded hover:opacity-80 transition-opacity"
                style={{ color: 'var(--text-secondary)' }}
                aria-label={t('admin.save.remoteDismiss')}
                title={t('admin.save.remoteDismiss')}
            >
                <X size={12} />
            </button>
        </span>
    );
}
