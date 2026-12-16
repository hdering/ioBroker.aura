/**
 * Admin › Schaltzentrale (#1096 phase 3).
 *
 * Two things the Schaltzentrale widget lists besides the timers and countdowns of
 * the tabs, stored in `config.automations` (lib/automationConfig.js):
 *   - scripts released to it — switched on and off there, and stopped by
 *     "pause all" (the adapter starts again exactly those that were running);
 *   - timers and countdowns without a widget on a tab. They are stored like
 *     widgets and edited with the real widget and its settings, so they publish
 *     to the adapter exactly as on a tab — as soon as the editor shows them.
 *
 * Saved at once (debounced), not through the save bar: the widget in the editor
 * publishes its schedule to the adapter while it is edited, so a "discard" could
 * not take it back anyway — the same as editing a timer in the dashboard.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Hourglass, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
    getObjectViewDirect,
    getStateDirect,
    setStateDirectAsync,
    subscribeStateDirect,
} from '../../hooks/useIoBroker';
import type { WidgetConfig } from '../../types';
import { NS } from '../../utils/namespace';
import { ConfigModal } from '../../components/config/ConfigModal';
import { TimerConfig } from '../../components/config/TimerConfig';
import { CountdownConfig } from '../../components/config/CountdownConfig';
import { TimerWidget } from '../../components/widgets/TimerWidget';
import { CountdownWidget } from '../../components/widgets/CountdownWidget';
import { WidgetFlushContext } from '../../contexts/WidgetFlushContext';
import { unpublishTimerForWidget } from '../../utils/publishTimerConfig';
import { unpublishCountdownForWidget } from '../../utils/publishCountdown';
import { ADMIN_PAGE_CLASS, AdminPageTitle, AdminPageSubtitle } from './AdminPageHeader';

const STATE_ID = `${NS}.config.automations`;
/** Quiet time before a change is written — typing a title is not a write per key. */
const SAVE_DELAY_MS = 600;

interface ReleasedScript {
    id: string;
    name?: string;
}
interface AutomationConfig {
    scripts: ReleasedScript[];
    items: WidgetConfig[];
}
interface ScriptRow {
    id: string;
    name: string;
    enabled: boolean;
}

const EMPTY: AutomationConfig = { scripts: [], items: [] };

/** Same rules as lib/automationConfig.js parseAutomationConfig. */
export function parseAutomationConfig(raw: unknown): AutomationConfig {
    let v: unknown = raw;
    if (typeof v === 'string') {
        try {
            v = v.trim() ? JSON.parse(v) : {};
        } catch {
            v = {};
        }
    }
    const o = (v && typeof v === 'object' ? v : {}) as { scripts?: unknown; items?: unknown };
    const seen = new Set<string>();
    const scripts: ReleasedScript[] = [];
    for (const s of Array.isArray(o.scripts) ? o.scripts : []) {
        const id = typeof s?.id === 'string' ? s.id.trim() : '';
        if (!id.startsWith('script.js.') || seen.has(id)) continue;
        seen.add(id);
        const name = typeof s?.name === 'string' ? s.name.trim() : '';
        scripts.push(name ? { id, name } : { id });
    }
    const ids = new Set<string>();
    const items: WidgetConfig[] = [];
    for (const w of Array.isArray(o.items) ? (o.items as WidgetConfig[]) : []) {
        if (!w || (w.type !== 'timer' && w.type !== 'countdown') || typeof w.id !== 'string' || ids.has(w.id)) continue;
        ids.add(w.id);
        items.push(w);
    }
    return { scripts, items };
}

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const cardStyle: React.CSSProperties = { background: 'var(--app-surface)', border: '1px solid var(--app-border)' };
const smallBtnStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    border: '1px solid var(--app-border)',
    color: 'var(--text-primary)',
};

function newItem(type: 'timer' | 'countdown'): WidgetConfig {
    const seg =
        typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    return {
        id: `free-${seg}`,
        type,
        title: type === 'timer' ? 'Zeitschaltuhr' : 'Countdown',
        datapoint: '',
        gridPos: { x: 0, y: 0, w: 8, h: 8 },
        options: {},
    } as WidgetConfig;
}

/** What the item switches, in one line. */
function itemSummary(w: WidgetConfig): string {
    const o = (w.options ?? {}) as Record<string, unknown>;
    const target = typeof o.targetDp === 'string' ? o.targetDp : '';
    if (w.type === 'timer') {
        const n = Array.isArray(o.events) ? o.events.length : 0;
        return [target || 'kein Ziel', n === 1 ? '1 Ereignis' : `${n} Ereignisse`].join(' · ');
    }
    const sec = Number(o.durationSec) || 0;
    return [target || 'kein Ziel', sec ? `${Math.round(sec / 60)} min` : ''].filter(Boolean).join(' · ');
}

function ItemEditor({
    item,
    onChange,
    onClose,
}: {
    item: WidgetConfig;
    onChange: (next: WidgetConfig) => void;
    onClose: () => void;
}) {
    const Widget = item.type === 'timer' ? TimerWidget : CountdownWidget;
    const Config = item.type === 'timer' ? TimerConfig : CountdownConfig;
    // The page saves on every change; the widget's own dashboard save must not run here.
    const noFlush = useCallback(() => {}, []);
    return (
        <ConfigModal
            title={item.title || item.type}
            onClose={onClose}
            maxWidth={960}
            storageKey="aura-automation-editor"
        >
            <div className="flex flex-col md:flex-row gap-4 p-4" data-testid="automation-editor">
                <div className="md:w-1/2 space-y-2.5 min-w-0">
                    <label className="block">
                        <span className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            Name
                        </span>
                        <input
                            value={item.title ?? ''}
                            onChange={(e) => onChange({ ...item, title: e.target.value })}
                            className={inputCls}
                            style={inputStyle}
                            data-testid="automation-item-title"
                        />
                    </label>
                    <Config config={item} onConfigChange={onChange} />
                </div>
                <div className="md:w-1/2 min-w-0">
                    <p className="text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                        {item.type === 'timer'
                            ? 'Ereignisse hier anlegen und bearbeiten – wie im Dashboard'
                            : 'Vorschau – startet den echten Countdown'}
                    </p>
                    <div
                        className="rounded-xl p-4 overflow-auto"
                        style={{ ...cardStyle, height: 420 }}
                        data-testid="automation-editor-widget"
                    >
                        <WidgetFlushContext.Provider value={noFlush}>
                            <Widget config={item} editMode={false} onConfigChange={onChange} />
                        </WidgetFlushContext.Provider>
                    </div>
                </div>
            </div>
        </ConfigModal>
    );
}

export function AdminAutomations() {
    const [config, setConfig] = useState<AutomationConfig | null>(null);
    const [scripts, setScripts] = useState<ScriptRow[] | null>(null);
    const [query, setQuery] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
    const pending = useRef<{ timer: ReturnType<typeof setTimeout> | null; value: AutomationConfig | null }>({
        timer: null,
        value: null,
    });

    const flush = useCallback(async () => {
        const p = pending.current;
        if (p.timer) clearTimeout(p.timer);
        p.timer = null;
        const value = p.value;
        p.value = null;
        if (value) await setStateDirectAsync(STATE_ID, JSON.stringify(value), true);
    }, []);

    const save = useCallback(
        (next: AutomationConfig) => {
            setConfig(next);
            const p = pending.current;
            p.value = next;
            if (p.timer) clearTimeout(p.timer);
            p.timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
        },
        [flush],
    );
    // Leaving the page writes what is still waiting.
    useEffect(() => () => void flush(), [flush]);

    useEffect(() => {
        let cancelled = false;
        void getStateDirect(STATE_ID).then((st) => {
            if (!cancelled) setConfig((cur) => cur ?? parseAutomationConfig(st?.val));
        });
        // Another admin tab saved: follow it while nothing waits to be written here.
        const unsub = subscribeStateDirect(STATE_ID, (st) => {
            if (!cancelled && !pending.current.value) setConfig(parseAutomationConfig(st?.val));
        });
        return () => {
            cancelled = true;
            unsub();
        };
    }, []);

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

    const cfg = config ?? EMPTY;
    const released = useMemo(() => new Map(cfg.scripts.map((s) => [s.id, s])), [cfg.scripts]);
    const needle = query.trim().toLowerCase();
    const shownScripts = (scripts ?? []).filter(
        (s) => !needle || s.id.toLowerCase().includes(needle) || s.name.toLowerCase().includes(needle),
    );
    // Released scripts that no longer exist stay visible, so they can be removed.
    const missing = cfg.scripts.filter((s) => scripts && !scripts.some((r) => r.id === s.id));

    const toggleScript = (id: string) =>
        save({
            ...cfg,
            scripts: released.has(id) ? cfg.scripts.filter((s) => s.id !== id) : [...cfg.scripts, { id }],
        });
    const renameScript = (id: string, name: string) =>
        save({
            ...cfg,
            scripts: cfg.scripts.map((s) => (s.id === id ? (name.trim() ? { id, name } : { id }) : s)),
        });

    const updateItem = useCallback(
        (next: WidgetConfig) =>
            setConfig((cur) => {
                const base = cur ?? EMPTY;
                const value = { ...base, items: base.items.map((w) => (w.id === next.id ? next : w)) };
                const p = pending.current;
                p.value = value;
                if (p.timer) clearTimeout(p.timer);
                p.timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
                return value;
            }),
        [flush],
    );
    const addItem = (type: 'timer' | 'countdown') => {
        const item = newItem(type);
        save({ ...cfg, items: [...cfg.items, item] });
        setEditingId(item.id);
    };
    const deleteItem = (w: WidgetConfig) => {
        // The adapter's states go too, as when a widget is deleted from a tab.
        if (w.type === 'timer') unpublishTimerForWidget(w);
        else unpublishCountdownForWidget(w);
        save({ ...cfg, items: cfg.items.filter((x) => x.id !== w.id) });
        setConfirmDelete(null);
    };
    const editing = cfg.items.find((w) => w.id === editingId) ?? null;

    return (
        <div className={ADMIN_PAGE_CLASS} data-aura-admin-automations="">
            <div>
                <AdminPageTitle>Schaltzentrale</AdminPageTitle>
                <AdminPageSubtitle>
                    {
                        'Skripte für das Widget „Schaltzentrale“ freigeben und Zeitschaltuhren oder Countdowns ohne Widget anlegen. Änderungen werden sofort gespeichert.'
                    }
                </AdminPageSubtitle>
            </div>

            <section>
                <div className="flex items-center justify-between mb-3 gap-2">
                    <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Zeitschaltuhren und Countdowns ohne Widget
                    </h2>
                    <div className="flex gap-1.5">
                        <button
                            onClick={() => addItem('timer')}
                            className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg hover:opacity-80"
                            style={smallBtnStyle}
                            disabled={!config}
                            data-testid="automation-add-timer"
                        >
                            <Plus size={12} /> Zeitschaltuhr
                        </button>
                        <button
                            onClick={() => addItem('countdown')}
                            className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg hover:opacity-80"
                            style={smallBtnStyle}
                            disabled={!config}
                            data-testid="automation-add-countdown"
                        >
                            <Plus size={12} /> Countdown
                        </button>
                    </div>
                </div>
                <div className="rounded-xl divide-y" style={cardStyle} data-testid="automation-items">
                    {cfg.items.length === 0 && (
                        <p className="text-xs px-3 py-3" style={{ color: 'var(--text-secondary)' }}>
                            {'Noch keine. Sie erscheinen in der Schaltzentrale unter „ohne Widget“.'}
                        </p>
                    )}
                    {cfg.items.map((w) => {
                        const Icon = w.type === 'timer' ? Clock : Hourglass;
                        return (
                            <div
                                key={w.id}
                                className="flex items-center gap-2 px-3 py-2"
                                style={{ borderColor: 'var(--app-border)' }}
                                data-testid="automation-item"
                            >
                                <Icon size={15} style={{ color: 'var(--text-secondary)' }} className="shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm truncate" style={{ color: 'var(--text-primary)' }}>
                                        {w.title || (w.type === 'timer' ? 'Zeitschaltuhr' : 'Countdown')}
                                    </div>
                                    <div className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                                        {itemSummary(w)}
                                    </div>
                                </div>
                                <button
                                    onClick={() => setEditingId(w.id)}
                                    className="p-1.5 rounded-md hover:opacity-70"
                                    style={{ color: 'var(--text-secondary)' }}
                                    title="Bearbeiten"
                                    data-testid="automation-item-edit"
                                >
                                    <Pencil size={14} />
                                </button>
                                {confirmDelete === w.id ? (
                                    <button
                                        onClick={() => deleteItem(w)}
                                        className="text-xs px-2 py-1 rounded-md text-white"
                                        style={{ background: 'var(--accent-red, #ef4444)' }}
                                        data-testid="automation-item-delete-confirm"
                                    >
                                        Wirklich löschen
                                    </button>
                                ) : (
                                    <button
                                        onClick={() => setConfirmDelete(w.id)}
                                        className="p-1.5 rounded-md hover:opacity-70"
                                        style={{ color: 'var(--text-secondary)' }}
                                        title="Löschen"
                                        data-testid="automation-item-delete"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>
            </section>

            <section>
                <div className="flex items-center justify-between mb-1 gap-2">
                    <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Freigegebene Skripte
                    </h2>
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {cfg.scripts.length} freigegeben
                    </span>
                </div>
                <p className="text-xs mb-3" style={{ color: 'var(--text-secondary)' }}>
                    {
                        'Freigegebene Skripte lassen sich in der Schaltzentrale ein- und ausschalten. „Alle pausieren“ stoppt die laufenden und startet danach genau diese wieder.'
                    }
                </p>
                <div className="relative mb-2">
                    <Search
                        size={13}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2"
                        style={{ color: 'var(--text-secondary)' }}
                    />
                    <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Skript suchen …"
                        className={`${inputCls} pl-8`}
                        style={inputStyle}
                        data-testid="automation-script-search"
                    />
                </div>
                <div className="rounded-xl divide-y max-h-[480px] overflow-y-auto" style={cardStyle}>
                    {scripts === null && (
                        <p className="text-xs px-3 py-3" style={{ color: 'var(--text-secondary)' }}>
                            Skripte werden geladen …
                        </p>
                    )}
                    {scripts !== null && scripts.length === 0 && (
                        <p className="text-xs px-3 py-3" style={{ color: 'var(--text-secondary)' }}>
                            Keine Skripte gefunden (Adapter javascript).
                        </p>
                    )}
                    {missing.map((s) => (
                        <div key={s.id} className="flex items-center gap-2 px-3 py-2" data-testid="automation-script">
                            <input type="checkbox" checked onChange={() => toggleScript(s.id)} />
                            <span
                                className="text-xs font-mono flex-1 truncate"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                {s.id} – nicht mehr vorhanden
                            </span>
                        </div>
                    ))}
                    {shownScripts.map((s) => {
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
                                    onChange={() => toggleScript(s.id)}
                                    aria-label={s.name}
                                    data-testid="automation-script-toggle"
                                />
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm truncate" style={{ color: 'var(--text-primary)' }}>
                                        {s.name}
                                        {!s.enabled && (
                                            <span className="text-xs ml-1.5" style={{ color: 'var(--text-secondary)' }}>
                                                (gestoppt)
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
                                        onChange={(e) => renameScript(s.id, e.target.value)}
                                        placeholder="Name in der Schaltzentrale"
                                        className="text-xs rounded-lg px-2 py-1 w-48 focus:outline-none"
                                        style={inputStyle}
                                        data-testid="automation-script-name"
                                    />
                                )}
                            </div>
                        );
                    })}
                </div>
            </section>

            {editing && <ItemEditor item={editing} onChange={updateItem} onClose={() => setEditingId(null)} />}
        </div>
    );
}
