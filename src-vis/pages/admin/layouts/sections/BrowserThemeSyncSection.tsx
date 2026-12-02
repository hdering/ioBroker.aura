import { Lock, Monitor, ToggleRight } from 'lucide-react';
import { useThemeStore, type BrightnessSource } from '../../../../store/themeStore';
import { useEffectiveBrightnessSource } from '../../../../hooks/useEffectiveSettings';
import { useThemeModeDp } from '../../../../hooks/useThemeModeDp';
import { OverrideField } from '../shared/SettingControls';
import { OverrideState } from '../shared/OverrideState';
import { useLayoutSetting } from '../shared/useLayoutSetting';
import { NS } from '../../../../utils/namespace';
import { useT } from '../../../../i18n';

/**
 * What switches the frontend between light and dark (#1048) — one card at the
 * top of the Theme tab, on every scope (#1063).
 *
 * Globally it is the dashboard-wide setting; on a layout or section it is an
 * override of it, typically „Fest“ so that one layout stays on its design while
 * the others follow the mode datapoint or the browser. The designs per
 * brightness live right below in the preset grid (Hell/Dunkel tabs) — this card
 * used to carry a second picker for the global pair on a tab of its own, which
 * left the same setting in two places.
 */
export function BrowserThemeSyncSection({ contextId }: { contextId: string | null }) {
    const t = useT();
    const globalSource = useThemeStore((s) => s.brightnessSource);
    const setBrightnessSource = useThemeStore((s) => s.setBrightnessSource);
    const { ls, layoutId, sectionId, setPatch } = useLayoutSetting(contextId);
    const effective = useEffectiveBrightnessSource(layoutId, sectionId);
    const { mode, clear: clearMode } = useThemeModeDp();
    const scoped = contextId !== null;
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
    const descKey =
        effective === 'fixed'
            ? 'theme.source.fixedDesc'
            : effective === 'browser'
              ? 'theme.source.browserDesc'
              : 'theme.source.datapointDesc';

    const pick = (id: BrightnessSource) => (scoped ? setPatch({ brightnessSource: id }) : setBrightnessSource(id));

    return (
        <div
            data-aura-brightness-source={effective}
            className="rounded-xl p-6 space-y-3"
            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
        >
            <div>
                <h2 className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {t('theme.source.title')}
                </h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t(scoped ? 'theme.source.scopeDesc' : 'theme.source.subtitle')}
                </p>
            </div>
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
                            data-aura-brightness-source-option={o.id}
                            aria-pressed={effective === o.id}
                            onClick={() => pick(o.id)}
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
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {t(descKey, { dp: `${NS}.config.themeMode.frontend` })}
            </p>
            {effective !== 'fixed' && mode !== null && (
                <div className="flex items-center gap-2 flex-wrap text-xs" style={{ color: 'var(--accent-yellow)' }}>
                    <span>{t(mode === 'dark' ? 'theme.source.modeDark' : 'theme.source.modeLight')}</span>
                    <button
                        onClick={clearMode}
                        className="px-2 py-0.5 rounded-md"
                        style={{ border: '1px solid var(--app-border)', color: 'var(--text-secondary)' }}
                    >
                        {t('theme.preset.modeAction')}
                    </button>
                </div>
            )}
        </div>
    );
}
