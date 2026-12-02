import { Lock, Monitor, ToggleRight } from 'lucide-react';
import { useThemeStore, type BrightnessSource } from '../../../../store/themeStore';
import { useAllThemes } from '../../../../hooks/useAllThemes';
import { useThemeModeDp } from '../../../../hooks/useThemeModeDp';
import { NS } from '../../../../utils/namespace';
import { useT } from '../../../../i18n';

/** Anchor id so other cards can point the user at this switch. */
export const BROWSER_SYNC_ANCHOR = 'browser-theme-sync';

/**
 * What switches the frontend between light and dark (#1048).
 *
 * This used to be one switch, "follow the browser", while the mode datapoint
 * and the header's sun/moon button worked on the side with no setting of their
 * own — so the admin could not say which of the three was in charge, and hid the
 * light/dark editors unless the browser switch was on.
 */
export function BrowserThemeSyncSection() {
    const t = useT();
    const themes = useAllThemes();
    const {
        brightnessSource,
        browserDarkThemeId,
        browserLightThemeId,
        setBrightnessSource,
        setBrowserDarkThemeId,
        setBrowserLightThemeId,
    } = useThemeStore();
    const { mode, clear: clearMode } = useThemeModeDp();

    const selSty = {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
        borderRadius: 8,
        padding: '4px 8px',
        fontSize: 12,
    };

    const options: { id: BrightnessSource; icon: React.ReactNode; label: string }[] = [
        { id: 'fixed', icon: <Lock size={13} />, label: t('theme.source.fixed') },
        { id: 'datapoint', icon: <ToggleRight size={13} />, label: t('theme.source.datapoint') },
        { id: 'browser', icon: <Monitor size={13} />, label: t('theme.source.browser') },
    ];
    const descKey =
        brightnessSource === 'fixed'
            ? 'theme.source.fixedDesc'
            : brightnessSource === 'browser'
              ? 'theme.source.browserDesc'
              : 'theme.source.datapointDesc';

    return (
        <div
            id={BROWSER_SYNC_ANCHOR}
            data-aura-brightness-source={brightnessSource}
            className="rounded-xl p-4 space-y-3"
            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
        >
            <div>
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {t('theme.source.title')}
                </p>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('theme.source.subtitle')}
                </p>
            </div>
            <div
                className="inline-flex flex-wrap rounded-lg p-0.5 gap-0.5"
                style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
            >
                {options.map((o) => (
                    <button
                        key={o.id}
                        data-aura-brightness-source-option={o.id}
                        aria-pressed={brightnessSource === o.id}
                        onClick={() => setBrightnessSource(o.id)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors"
                        style={{
                            background:
                                brightnessSource === o.id
                                    ? 'color-mix(in srgb, var(--accent) 18%, transparent)'
                                    : 'transparent',
                            color: brightnessSource === o.id ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                    >
                        {o.icon}
                        {o.label}
                    </button>
                ))}
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {t(descKey, { dp: `${NS}.config.themeMode.frontend` })}
            </p>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {t('theme.source.globalHint')}
            </p>
            {brightnessSource !== 'fixed' && mode !== null && (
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
            {brightnessSource !== 'fixed' && (
                <>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {t('theme.source.pairHint')}
                    </p>
                    <div className="flex gap-3 flex-wrap">
                        <div className="flex-1 min-w-0">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('theme.browserSync.lightTheme')}
                            </label>
                            <select
                                value={browserLightThemeId}
                                style={selSty}
                                className="w-full focus:outline-none"
                                onChange={(e) => setBrowserLightThemeId(e.target.value)}
                            >
                                {themes
                                    .filter((th) => !th.dark)
                                    .map((th) => (
                                        <option key={th.id} value={th.id}>
                                            {th.name}
                                        </option>
                                    ))}
                            </select>
                        </div>
                        <div className="flex-1 min-w-0">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('theme.browserSync.darkTheme')}
                            </label>
                            <select
                                value={browserDarkThemeId}
                                style={selSty}
                                className="w-full focus:outline-none"
                                onChange={(e) => setBrowserDarkThemeId(e.target.value)}
                            >
                                {themes
                                    .filter((th) => th.dark)
                                    .map((th) => (
                                        <option key={th.id} value={th.id}>
                                            {th.name}
                                        </option>
                                    ))}
                            </select>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
