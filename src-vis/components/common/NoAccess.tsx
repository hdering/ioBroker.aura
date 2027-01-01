/**
 * What a viewer sees of a view or widget they may not open (#1091), when the admin
 * chose „show with a padlock“ (`accessShowLocked`): the adapter then leaves the
 * stub with its name in the config, marked `accessLocked`. There is nothing to
 * unlock here — unlike a PIN, only another login or a changed rule opens it — so
 * both only say so, and who this viewer is logged in as.
 */
import { Lock } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { useAccessStore } from '../../store/accessStore';

function useWho(): string {
    const t = useT();
    const user = useAccessStore((s) => s.me?.user ?? null);
    return user ? t('noAccess.as', { user }) : t('noAccess.anonymous');
}

/** In place of a section's or tab's content. */
export function NoAccessView({ scope, name }: { scope: 'section' | 'tab'; name: string }) {
    const t = useT();
    const who = useWho();
    return (
        <div
            className="aura-no-access flex-1 min-h-0 flex items-center justify-center p-4"
            style={{ background: 'var(--app-bg)' }}
            data-no-access={scope}
        >
            <div
                className="w-full flex flex-col items-center gap-2 text-center rounded-2xl px-6 py-7"
                style={{
                    maxWidth: 360,
                    background: 'var(--app-surface)',
                    border: '1px solid var(--app-border)',
                    boxShadow: '0 10px 40px rgba(0,0,0,0.25)',
                }}
            >
                <span
                    className="w-11 h-11 rounded-full flex items-center justify-center"
                    style={{ background: 'var(--accent)22', color: 'var(--accent)' }}
                >
                    <Lock size={20} />
                </span>
                {name && (
                    <div className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {name}
                    </div>
                )}
                <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {t('noAccess.title')}
                </div>
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {scope === 'section' ? t('noAccess.section') : t('noAccess.tab')} {who}
                </div>
            </div>
        </div>
    );
}

/** In place of a widget, at its place in the grid. */
export function NoAccessTile({ config }: { config: WidgetConfig }) {
    const t = useT();
    const who = useWho();
    return (
        <div
            className={`aura-widget aura-widget-${config.id} aura-widget-no-access h-full w-full flex flex-col items-center justify-center gap-1 p-2 text-center select-none`}
            style={{
                background: 'var(--widget-bg)',
                borderRadius: 'var(--widget-radius)',
                boxShadow: 'var(--widget-shadow)',
                borderWidth: 'var(--widget-border-width)',
                borderStyle: 'solid',
                borderColor: 'var(--widget-border)',
                color: 'var(--text-secondary)',
            }}
            data-widget-no-access=""
            title={`${t('noAccess.title')} – ${who}`}
        >
            <Lock size={18} />
            {config.title && (
                <span className="text-xs font-medium truncate max-w-full" style={{ color: 'var(--text-primary)' }}>
                    {config.title}
                </span>
            )}
            <span className="text-[11px]">{t('noAccess.title')}</span>
        </div>
    );
}
