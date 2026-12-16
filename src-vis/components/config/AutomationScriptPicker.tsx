/**
 * Schaltzentrale (#1096): which scripts of the javascript adapter this widget lists
 * (options.scripts), each with an optional own name. Released scripts get an on/off
 * switch in the widget; "pause all" stops the running ones and starts them again after.
 */
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { getObjectViewDirect } from '../../hooks/useIoBroker';
import { useT } from '../../i18n';
import { ConfigModal } from './ConfigModal';

export interface ReleasedScript {
    id: string;
    name?: string;
}

interface ScriptRow {
    id: string;
    name: string;
    enabled: boolean;
}

const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

/** options.scripts → clean list (script.js.* ids, no duplicates). */
export function parseReleasedScripts(raw: unknown): ReleasedScript[] {
    const seen = new Set<string>();
    const out: ReleasedScript[] = [];
    for (const s of Array.isArray(raw) ? raw : []) {
        const id = typeof s?.id === 'string' ? s.id.trim() : '';
        if (!id.startsWith('script.js.') || seen.has(id)) continue;
        seen.add(id);
        const name = typeof s?.name === 'string' ? s.name : '';
        out.push(name ? { id, name } : { id });
    }
    return out;
}

export function AutomationScriptPicker({
    value,
    onChange,
    onClose,
}: {
    value: ReleasedScript[];
    onChange: (next: ReleasedScript[]) => void;
    onClose: () => void;
}) {
    const t = useT();
    const [scripts, setScripts] = useState<ScriptRow[] | null>(null);
    const [query, setQuery] = useState('');

    useEffect(() => {
        let cancelled = false;
        void getObjectViewDirect('script', 'script.js.', 'script.js.香').then((res) => {
            if (cancelled) return;
            const rows: ScriptRow[] = [];
            for (const r of res.rows) {
                if (!r.id.startsWith('script.js.') || r.value?.type !== 'script') continue;
                const n = r.value.common?.name as unknown;
                const name =
                    typeof n === 'string'
                        ? n
                        : n && typeof n === 'object'
                          ? String((n as Record<string, string>).de ?? (n as Record<string, string>).en ?? '')
                          : '';
                rows.push({
                    id: r.id,
                    name: name || r.id.split('.').pop() || r.id,
                    enabled: (r.value.common as { enabled?: boolean })?.enabled === true,
                });
            }
            rows.sort((a, b) => a.id.localeCompare(b.id));
            setScripts(rows);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const released = new Map(value.map((s) => [s.id, s]));
    const needle = query.trim().toLowerCase();
    const shown = (scripts ?? []).filter(
        (s) => !needle || s.id.toLowerCase().includes(needle) || s.name.toLowerCase().includes(needle),
    );
    // Released scripts that no longer exist stay visible, so they can be removed.
    const missing = value.filter((s) => scripts && !scripts.some((r) => r.id === s.id));
    const toggle = (id: string) => onChange(released.has(id) ? value.filter((s) => s.id !== id) : [...value, { id }]);
    const rename = (id: string, name: string) =>
        onChange(value.map((s) => (s.id === id ? (name ? { id, name } : { id }) : s)));

    return (
        <ConfigModal
            title={t('automation.scripts.title')}
            onClose={onClose}
            maxWidth={640}
            padded
            storageKey="aura-automation-scripts"
        >
            <div className="space-y-2" data-testid="automation-script-picker">
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('automation.scripts.intro')}
                </p>
                <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                        <Search
                            size={13}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2"
                            style={{ color: 'var(--text-secondary)' }}
                        />
                        <input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={t('automation.scripts.search')}
                            className="w-full text-xs rounded-lg pl-8 pr-2.5 py-2 focus:outline-none"
                            style={inputStyle}
                            data-testid="automation-script-search"
                        />
                    </div>
                    <span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {t('automation.scripts.count', { n: value.length })}
                    </span>
                </div>
                <div
                    className="rounded-xl divide-y"
                    style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
                >
                    {scripts === null && (
                        <p className="text-xs px-3 py-3" style={{ color: 'var(--text-secondary)' }}>
                            {t('automation.scripts.loading')}
                        </p>
                    )}
                    {scripts !== null && scripts.length === 0 && (
                        <p className="text-xs px-3 py-3" style={{ color: 'var(--text-secondary)' }}>
                            {t('automation.scripts.none')}
                        </p>
                    )}
                    {missing.map((s) => (
                        <label
                            key={s.id}
                            className="flex items-center gap-2 px-3 py-2"
                            style={{ borderColor: 'var(--app-border)' }}
                            data-testid="automation-script"
                        >
                            <input type="checkbox" checked onChange={() => toggle(s.id)} />
                            <span
                                className="text-xs font-mono flex-1 truncate"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                {t('automation.scripts.gone', { id: s.id })}
                            </span>
                        </label>
                    ))}
                    {shown.map((s) => {
                        const rel = released.get(s.id);
                        return (
                            <div
                                key={s.id}
                                className="flex items-center gap-2 px-3 py-2"
                                style={{ borderColor: 'var(--app-border)' }}
                                data-testid="automation-script"
                            >
                                <input
                                    type="checkbox"
                                    checked={!!rel}
                                    onChange={() => toggle(s.id)}
                                    aria-label={s.name}
                                    data-testid="automation-script-toggle"
                                />
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm truncate" style={{ color: 'var(--text-primary)' }}>
                                        {s.name}
                                        {!s.enabled && (
                                            <span className="text-xs ml-1.5" style={{ color: 'var(--text-secondary)' }}>
                                                {t('automation.scripts.stopped')}
                                            </span>
                                        )}
                                    </div>
                                    <div
                                        className="text-[11px] font-mono truncate"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {s.id.slice('script.js.'.length)}
                                    </div>
                                </div>
                                {rel && (
                                    <input
                                        value={rel.name ?? ''}
                                        onChange={(e) => rename(s.id, e.target.value)}
                                        placeholder={t('automation.scripts.namePlaceholder')}
                                        className="text-xs rounded-lg px-2 py-1 w-40 focus:outline-none"
                                        style={inputStyle}
                                        data-testid="automation-script-name"
                                    />
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        </ConfigModal>
    );
}
