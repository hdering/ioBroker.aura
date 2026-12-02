import { Lock, Monitor, ToggleRight } from 'lucide-react';
import { useThemeStore, type BrightnessSource } from '../../../../store/themeStore';
import { useEffectiveBrightnessSource } from '../../../../hooks/useEffectiveSettings';
import { OverrideField } from '../shared/SettingControls';
import { OverrideState } from '../shared/OverrideState';
import { useLayoutSetting } from '../shared/useLayoutSetting';
import { useT } from '../../../../i18n';

/**
 * The light/dark source of one layout or section (#1063).
 *
 * The global switch (Design → Global → Hell/Dunkel) decides for the whole
 * dashboard; here a layout can keep its own — typically „Fest“, so it stays on
 * its design while the others follow the mode datapoint or the browser.
 */
export function ScopeBrightnessSourceSection({ contextId }: { contextId: string }) {
    const t = useT();
    const globalSource = useThemeStore((s) => s.brightnessSource);
    const { ls, layoutId, sectionId, setPatch } = useLayoutSetting(contextId);
    const effective = useEffectiveBrightnessSource(layoutId, sectionId);
    const own = ls?.brightnessSource;

    const label: Record<BrightnessSource, string> = {
        fixed: t('theme.source.fixed'),
        datapoint: t('theme.source.datapoint'),
        browser: t('theme.source.browser'),
    };
    const options: { id: BrightnessSource; icon: React.ReactNode }[] = [
        { id: 'fixed', icon: <Lock size={13} /> },
        { id: 'datapoint', icon: <ToggleRight size={13} /> },
        { id: 'browser', icon: <Monitor size={13} /> },
    ];

    return (
        <div
            data-aura-scope-brightness-source={effective}
            className="rounded-xl p-6"
            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
        >
            <h2 className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
                {t('theme.source.title')}
            </h2>
            <p className="text-xs mb-3 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {t('theme.source.scopeDesc')}
            </p>
            <OverrideField
                isOverridden={own !== undefined}
                info={
                    <OverrideState
                        contextId={contextId}
                        keys={['brightnessSource']}
                        label={t('theme.source.title')}
                        globalValue={globalSource}
                        format={(_, v) => (typeof v === 'string' ? (label[v as BrightnessSource] ?? v) : '—')}
                    />
                }
            >
                <div
                    className="inline-flex flex-wrap rounded-lg p-0.5 gap-0.5"
                    style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                >
                    {options.map((o) => (
                        <button
                            key={o.id}
                            data-aura-scope-brightness-option={o.id}
                            aria-pressed={effective === o.id}
                            onClick={() => setPatch({ brightnessSource: o.id })}
                            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors"
                            style={{
                                background:
                                    effective === o.id
                                        ? 'color-mix(in srgb, var(--accent) 18%, transparent)'
                                        : 'transparent',
                                color: effective === o.id ? 'var(--accent)' : 'var(--text-secondary)',
                            }}
                        >
                            {o.icon}
                            {label[o.id]}
                        </button>
                    ))}
                </div>
            </OverrideField>
        </div>
    );
}
