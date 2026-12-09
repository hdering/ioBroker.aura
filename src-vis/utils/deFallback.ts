/**
 * Translator injection for pure utils.
 *
 * Modules that are bundled into the adapter (tools/build/shared-entry.ts) or into the
 * esbuild unit tests must not import src-vis/i18n — it drags in the config store and
 * `import.meta.env`. They take a `Translate` parameter instead; components pass their
 * `useT()`, everything else gets the German default built here from the module's own
 * table (same `{name}` placeholders as the i18n module).
 */
import type { TranslationKey } from '../i18n';

export type Translate = (key: TranslationKey, vars?: Record<string, string | number>) => string;

export function deFallback(table: Record<string, string>): Translate {
    return (key, vars) => {
        const str = table[key] ?? key;
        if (!vars || !str.includes('{')) return str;
        return str.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
    };
}
