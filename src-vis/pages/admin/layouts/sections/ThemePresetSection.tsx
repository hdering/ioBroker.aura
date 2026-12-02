import { useThemeStore } from '../../../../store/themeStore';
import { OverrideField } from '../shared/SettingControls';
import { OverrideState } from '../shared/OverrideState';
import { useLayoutSetting } from '../shared/useLayoutSetting';
import { ResetDefaultsButton } from '../shared/ResetDefaultsButton';
import { InactiveNotice } from '../shared/InactiveNotice';
import { BrightnessTabs, useHalfThemeId, useShownBrightness } from '../shared/BrightnessTabs';
import { useEditBrightness } from '../shared/editBrightness';
import { useThemeModeDp } from '../../../../hooks/useThemeModeDp';
import { useEffectiveBrightnessSource } from '../../../../hooks/useEffectiveSettings';
import { useAllThemes } from '../../../../hooks/useAllThemes';
import { DEFAULT_THEME_ID, getTheme, isUserThemeId, type Theme } from '../../../../themes';
import type { VarScope } from '../../../../utils/themeVars';
import { useT } from '../../../../i18n';

interface ThemePresetSectionProps {
    contextId: string | null;
}

/** The layout/section field that holds a half's design (#1048). */
const HALF_KEY = { light: 'themeIdLight', dark: 'themeIdDark' } as const;

export function ThemePresetSection({ contextId }: ThemePresetSectionProps) {
    const t = useT();
    const themes = useAllThemes();
    const { themeId, applyThemePreset } = useThemeStore();
    const setBrowserDarkThemeId = useThemeStore((s) => s.setBrowserDarkThemeId);
    const setBrowserLightThemeId = useThemeStore((s) => s.setBrowserLightThemeId);
    const { ls, setPatch, clear, layoutId, sectionId } = useLayoutSetting(contextId);
    // The source in effect for this scope — a layout may keep its own (#1063).
    const brightnessSource = useEffectiveBrightnessSource(layoutId, sectionId);
    const { mode, clear: clearMode } = useThemeModeDp();

    // Which designs this scope can pick (#1048):
    // - globally, while the browser decides, the single design is rewritten on
    //   every load — only the pair means anything there;
    // - otherwise the single design plus one per brightness. Globally the pair is
    //   the one the mode datapoint swaps in; in a layout/section it is the
    //   scope's own pair, which before could not be set at all. A fixed
    //   brightness keeps the halves on offer like the variable editor does —
    //   they are stored and apply once the source switches (hint below).
    const scopes: VarScope[] =
        contextId === null && brightnessSource === 'browser' ? ['light', 'dark'] : ['base', 'light', 'dark'];
    // The half is shared with the variable editor and with "save the current
    // look", so the page never works on two halves at once. Where the shared set
    // is not on offer here, the grid shows the half this browser would show.
    const editScope = useEditBrightness((s) => s.scope);
    const setScope = useEditBrightness((s) => s.setScope);
    const shownBrightness = useShownBrightness();
    const scope: VarScope = scopes.includes(editScope) ? editScope : scopes.includes('base') ? 'base' : shownBrightness;
    const half = scope === 'base' ? null : scope;

    const effectiveThemeId = useHalfThemeId(scope, ls);
    // What this scope itself stores for the visible choice (marked in the grid).
    const ownKey = half ? HALF_KEY[half] : 'themeId';
    const ownValue = contextId ? ls?.[ownKey] : undefined;
    const canReset = contextId ? ownValue !== undefined : !half && themeId !== DEFAULT_THEME_ID;

    // A dark/light-mode datapoint replaces a single design of the opposite
    // brightness — with the scope's own half, else the global pair. Only worth
    // mentioning while the shown single design actually clashes with the mode.
    const replacement = useHalfThemeId(mode ?? 'light', ls);
    const modeClashes =
        !half &&
        brightnessSource === 'datapoint' &&
        mode !== null &&
        getTheme(effectiveThemeId).dark !== (mode === 'dark');

    // A half offers only designs of its brightness — a light theme as the dark
    // half would make the switch a no-op.
    const shown: Theme[] = half ? themes.filter((th) => th.dark === (half === 'dark')) : themes;

    const pickTheme = (id: string) => {
        if (half) {
            if (contextId) setPatch({ [HALF_KEY[half]]: id });
            else if (half === 'dark') setBrowserDarkThemeId(id);
            else setBrowserLightThemeId(id);
            return;
        }
        if (!contextId) applyThemePreset(id);
        else setPatch({ themeId: id, customVars: undefined, customVarsLight: undefined, customVarsDark: undefined });
    };

    const reset = () => {
        if (contextId) clear(ownKey);
        else applyThemePreset(DEFAULT_THEME_ID);
    };

    const desc =
        contextId === null && brightnessSource === 'browser'
            ? t('theme.preset.pairDesc')
            : half
              ? t(half === 'dark' ? 'theme.preset.darkDesc' : 'theme.preset.lightDesc')
              : t('theme.preset.desc');

    return (
        <div
            data-aura-theme-presets
            className="rounded-xl p-6"
            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
        >
            <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                <h2 className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {t('theme.preset.title')}
                </h2>
                <div className="flex items-center gap-3 flex-wrap">
                    {scopes.length > 1 && (
                        <BrightnessTabs
                            value={scope}
                            onChange={setScope}
                            scopes={scopes}
                            filled={
                                contextId
                                    ? scopes.filter(
                                          (sc) => ls?.[sc === 'base' ? 'themeId' : HALF_KEY[sc]] !== undefined,
                                      )
                                    : []
                            }
                        />
                    )}
                    {(contextId !== null || !half) && (
                        <ResetDefaultsButton onReset={reset} disabled={!canReset} scoped={contextId !== null} />
                    )}
                </div>
            </div>
            <p className="text-xs mb-4 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {desc}
                {half && brightnessSource === 'fixed' && ` ${t('theme.preset.fixedHint')}`}
            </p>
            {modeClashes && (
                <InactiveNotice
                    text={t(mode === 'dark' ? 'theme.preset.modeDark' : 'theme.preset.modeLight', {
                        theme: getTheme(replacement).name,
                    })}
                    actionLabel={t('theme.preset.modeAction')}
                    onAction={clearMode}
                />
            )}
            <OverrideField
                isOverridden={contextId !== null && ownValue !== undefined}
                info={
                    contextId === null && half ? undefined : (
                        <OverrideState
                            contextId={contextId}
                            keys={[ownKey]}
                            label={t('theme.preset.title')}
                            format={(_, v) => (typeof v === 'string' ? getTheme(v).name : '—')}
                        />
                    )
                }
            >
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {shown.map((theme) => (
                        <button
                            key={theme.id}
                            data-aura-theme-preset={theme.id}
                            onClick={() => pickTheme(theme.id)}
                            className="rounded-xl p-3 text-left transition-opacity hover:opacity-80 space-y-2.5"
                            style={{
                                // Always use the (opaque) admin surface so the theme name stays
                                // readable — transparent/glass theme surfaces rendered over the
                                // dark admin background made the labels invisible (#307).
                                background: 'var(--app-surface)',
                                border: `2px solid ${effectiveThemeId === theme.id ? 'var(--accent)' : 'var(--app-border)'}`,
                            }}
                        >
                            {/* Preview strip: the theme's own background + its palette dots */}
                            <div
                                className="flex items-center gap-1.5 rounded-lg px-2.5 h-9"
                                style={{
                                    background: theme.vars['--app-bg'],
                                    border: `1px solid ${theme.vars['--app-border']}`,
                                }}
                            >
                                {(['--widget-bg', '--accent', '--accent-green', '--accent-yellow'] as const).map(
                                    (k) => (
                                        <div
                                            key={k}
                                            className="w-3.5 h-3.5 rounded-full shrink-0"
                                            style={{
                                                background: theme.vars[k],
                                                border: `1px solid ${theme.vars['--app-border']}`,
                                            }}
                                        />
                                    ),
                                )}
                            </div>
                            <div>
                                <p
                                    className="text-sm font-semibold flex items-center gap-1.5"
                                    style={{ color: 'var(--text-primary)' }}
                                >
                                    <span className="truncate">{theme.name}</span>
                                    {isUserThemeId(theme.id) && (
                                        <span
                                            className="text-[9px] px-1 py-0.5 rounded font-medium shrink-0"
                                            style={{
                                                background: 'color-mix(in srgb, var(--accent) 15%, transparent)',
                                                color: 'var(--accent)',
                                            }}
                                        >
                                            {t('theme.user.badge')}
                                        </span>
                                    )}
                                </p>
                                {effectiveThemeId === theme.id && (
                                    <p className="text-xs mt-0.5" style={{ color: 'var(--accent)' }}>
                                        {t('theme.preset.active')}
                                    </p>
                                )}
                            </div>
                        </button>
                    ))}
                </div>
            </OverrideField>
        </div>
    );
}
