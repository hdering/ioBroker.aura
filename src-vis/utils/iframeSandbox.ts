import type { TranslationKey } from '../i18n';

export type SandboxPreset = 'off' | 'minimal' | 'standard' | 'extended' | 'full' | 'custom';

export interface SandboxPresetInfo {
    value: SandboxPreset;
    /** Translation key of the name — render with `t(labelKey)`. */
    labelKey: TranslationKey;
    flags: string;
    /** Translation key of the explanation below the dropdown. */
    descriptionKey: TranslationKey;
}

export const SANDBOX_PRESETS: SandboxPresetInfo[] = [
    {
        value: 'off',
        labelKey: 'iframeSandbox.off',
        flags: '',
        descriptionKey: 'iframeSandbox.off.desc',
    },
    {
        value: 'minimal',
        labelKey: 'iframeSandbox.minimal',
        flags: 'allow-scripts',
        descriptionKey: 'iframeSandbox.minimal.desc',
    },
    {
        value: 'standard',
        labelKey: 'iframeSandbox.standard',
        flags: 'allow-scripts allow-same-origin',
        descriptionKey: 'iframeSandbox.standard.desc',
    },
    {
        value: 'extended',
        labelKey: 'iframeSandbox.extended',
        flags: 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-presentation',
        descriptionKey: 'iframeSandbox.extended.desc',
    },
    {
        value: 'full',
        labelKey: 'iframeSandbox.full',
        flags: 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-presentation allow-downloads allow-top-navigation allow-pointer-lock',
        descriptionKey: 'iframeSandbox.full.desc',
    },
    {
        value: 'custom',
        labelKey: 'iframeSandbox.custom',
        flags: '',
        descriptionKey: 'iframeSandbox.custom.desc',
    },
];

export function resolveSandboxAttr(
    preset: SandboxPreset | undefined,
    custom: string | undefined,
    fallback: SandboxPreset = 'off',
): string | undefined {
    const effective = preset ?? fallback;
    if (effective === 'off') return undefined;
    if (effective === 'custom') {
        const trimmed = (custom ?? '').trim();
        return trimmed === '' ? '' : trimmed;
    }
    const info = SANDBOX_PRESETS.find((p) => p.value === effective);
    return info?.flags || undefined;
}
