/**
 * Strip under the admin save bar when another session (browser, frontend, MCP)
 * saved the config: taken over, waiting for the next save, or merged into it.
 * Deliberately a full-width coloured band, not a word in the save bar — an
 * editor that overlooks "another session saved" overwrites it in good faith.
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
              : t('admin.save.remoteHint');

    return (
        <div
            className="shrink-0 flex items-start gap-2.5 px-4 py-2.5"
            style={{
                background: `color-mix(in srgb, ${tone} 14%, var(--app-surface))`,
                borderBottom: `1px solid color-mix(in srgb, ${tone} 45%, transparent)`,
                borderLeft: `4px solid ${tone}`,
                color: 'var(--text-primary)',
            }}
            data-remote-notice={notice.kind}
            role={warn ? 'alert' : 'status'}
        >
            <Icon size={18} className="shrink-0 mt-px" style={{ color: tone }} />
            <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold leading-snug">{title}</div>
                <div className="text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {detail}
                </div>
            </div>
            <button
                type="button"
                onClick={clearRemoteNotice}
                className="shrink-0 flex items-center justify-center w-7 h-7 rounded-lg hover:opacity-80 transition-opacity"
                style={{ color: 'var(--text-secondary)' }}
                aria-label={t('admin.save.remoteDismiss')}
                title={t('admin.save.remoteDismiss')}
            >
                <X size={15} />
            </button>
        </div>
    );
}
