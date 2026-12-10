import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Database } from 'lucide-react';
import { useT } from '../../i18n';
import { ConfigModal } from './ConfigModal';
import { UnavailableReason } from './Unavailable';
import { DatapointPicker } from './DatapointPicker';
import { useDashboardStore } from '../../store/dashboardStore';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { usePopupConfigStore } from '../../store/popupConfigStore';
import { historyGroup } from '../../store/editHistory';
import { sendToDirect } from '../../hooks/useIoBroker';
import { NS } from '../../utils/namespace';
import { notePublishedConfigs } from '../../utils/dpReplaceBackend';
import {
    applyDpHits,
    findDpHits,
    findDpUses,
    normalizeQuery,
    type DpHit,
    type ReplaceMode,
    type ReplaceScope,
} from '../../utils/dpReplace';

export type DpReplaceScopeKind = 'all' | 'layout' | 'tab';

/** Layout and tab the editor shows right now — read once when the dialog opens. */
function activeScope(): { layoutId: string; tabId: string; layoutName: string; tabName: string } {
    const s = useDashboardStore.getState();
    const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
    const sec = l?.sections.find((x) => x.id === l.activeSectionId) ?? l?.sections[0];
    const tab = sec?.tabs.find((x) => x.id === sec.activeTabId) ?? sec?.tabs[0];
    return { layoutId: l?.id ?? '', tabId: tab?.id ?? '', layoutName: l?.name ?? '', tabName: tab?.name ?? '' };
}

/**
 * Datapoint search & replace across all widgets (#681). The list is a preview: every
 * hit can be unticked, nothing is written before „Ersetzen“, and the whole run is one
 * undo step. Ids the target does not have in ioBroker are flagged, not blocked — the
 * new alias may simply not exist yet.
 */
export function DpReplaceDialog({
    initialFrom = '',
    initialScope = 'all',
    inEditor = false,
    onClose,
}: {
    initialFrom?: string;
    initialScope?: DpReplaceScopeKind;
    /**
     * Opened from the editor, where an open layout and tab are on screen. Elsewhere
     * (the overview) "current tab" would mean the one last open in the editor, which
     * the user cannot see — those scopes are greyed out there, with the reason.
     */
    inEditor?: boolean;
    onClose: () => void;
}) {
    const t = useT();
    const [from, setFrom] = useState(initialFrom);
    const [to, setTo] = useState('');
    const [mode, setMode] = useState<ReplaceMode>('exact');
    const [scopeKind, setScopeKind] = useState<DpReplaceScopeKind>(inEditor ? initialScope : 'all');
    const [where] = useState(activeScope);
    const [picker, setPicker] = useState<'from' | 'to' | null>(null);
    const [unticked, setUnticked] = useState<Set<string>>(new Set());
    const [missing, setMissing] = useState<Set<string>>(new Set());
    const [done, setDone] = useState<{ applied: number; stale: number } | null>(null);

    const layouts = useDashboardStore((s) => s.layouts);
    const defs = useGroupDefsStore((s) => s.defs);
    const views = usePopupConfigStore((s) => s.views);

    const scope: ReplaceScope | undefined = useMemo(
        () =>
            scopeKind === 'all'
                ? undefined
                : scopeKind === 'layout'
                  ? { layoutId: where.layoutId }
                  : { layoutId: where.layoutId, tabId: where.tabId },
        [scopeKind, where],
    );
    const query = useMemo(() => normalizeQuery({ from, to, mode }), [from, to, mode]);
    const ready = !!query;
    // The search runs as soon as there is a source id — the uses are listed before
    // anything is typed into the target.
    const hits = useMemo(
        () =>
            query
                ? findDpHits({ layouts, defs, views }, query, scope)
                : findDpUses({ layouts, defs, views }, from, mode, scope),
        [query, from, mode, layouts, defs, views, scope],
    );
    const selected = hits.filter((h) => !unticked.has(h.key));

    // Existence check of the new ids, debounced while typing.
    const newIds = useMemo(
        () => (ready ? Array.from(new Set(hits.flatMap((h) => h.newIds))).sort() : []),
        [hits, ready],
    );
    const idsKey = newIds.join('\n');
    useEffect(() => {
        if (!idsKey) {
            setMissing(new Set());
            return;
        }
        let stale = false;
        const timer = setTimeout(() => {
            void sendToDirect<{ missing?: string[] }>(NS, 'checkDps', { ids: idsKey.split('\n') })
                .then((r) => {
                    if (stale) return;
                    const list = r && typeof r === 'object' && 'missing' in r ? r.missing : undefined;
                    setMissing(new Set(Array.isArray(list) ? list : []));
                })
                .catch(() => {
                    if (!stale) setMissing(new Set());
                });
        }, 400);
        return () => {
            stale = true;
            clearTimeout(timer);
        };
    }, [idsKey]);

    const toggle = (key: string) =>
        setUnticked((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    const allOn = selected.length === hits.length;
    const toggleAll = () => setUnticked(allOn ? new Set(hits.map((h) => h.key)) : new Set());

    const apply = () => {
        if (!ready || selected.length === 0) return;
        const trees = {
            layouts: useDashboardStore.getState().layouts,
            defs: useGroupDefsStore.getState().defs,
            views: usePopupConfigStore.getState().views,
        };
        const res = applyDpHits(trees, selected);
        historyGroup(() => {
            if (res.trees.layouts !== trees.layouts) useDashboardStore.setState({ layouts: res.trees.layouts });
            if (res.trees.defs !== trees.defs) useGroupDefsStore.setState({ defs: res.trees.defs });
            if (res.trees.views !== trees.views) usePopupConfigStore.setState({ views: res.trees.views });
        });
        // Timer / countdown copies in the adapter follow on the next save.
        if (query) notePublishedConfigs(selected, query);
        setDone({ applied: res.applied, stale: res.stale.length });
        setUnticked(new Set());
    };

    const missingCount = selected.filter((h) => h.newIds.some((id) => missing.has(id))).length;

    const inputCls = 'flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-sm font-mono';
    const inputStyle = {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
    } as const;
    const pickBtn = (which: 'from' | 'to') => (
        <button
            type="button"
            onClick={() => setPicker(which)}
            className="px-2 py-1.5 rounded-lg hover:opacity-80"
            style={{ ...inputStyle, color: 'var(--text-secondary)' }}
            title={t('dpReplace.pick')}
            aria-label={t('dpReplace.pick')}
        >
            <Database size={14} />
        </button>
    );
    const segBtn = (on: boolean) => ({
        background: on ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'var(--app-bg)',
        color: on ? 'var(--accent)' : 'var(--text-secondary)',
        border: `1px solid ${on ? 'var(--accent)' : 'var(--app-border)'}`,
    });

    return (
        <ConfigModal title={t('dpReplace.title')} maxWidth={980} maxHeight={720} padded onClose={onClose}>
            <div className="space-y-3 text-sm" data-aura-dp-replace>
                <div className="grid gap-2" style={{ gridTemplateColumns: 'max-content 1fr' }}>
                    <label className="self-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('dpReplace.from')}
                    </label>
                    <div className="flex gap-1.5">
                        <input
                            className={inputCls}
                            style={inputStyle}
                            value={from}
                            onChange={(e) => {
                                setFrom(e.target.value);
                                setDone(null);
                            }}
                            placeholder={mode === 'prefix' ? 'alias.0.wohnzimmer' : 'alias.0.example-1'}
                            spellCheck={false}
                            autoFocus={!initialFrom}
                            data-aura-dp-replace-from
                        />
                        {pickBtn('from')}
                    </div>
                    <label className="self-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('dpReplace.to')}
                    </label>
                    <div className="flex gap-1.5">
                        <input
                            className={inputCls}
                            style={inputStyle}
                            value={to}
                            onChange={(e) => {
                                setTo(e.target.value);
                                setDone(null);
                            }}
                            placeholder={mode === 'prefix' ? 'alias.0.living' : 'alias.0.example-2'}
                            spellCheck={false}
                            autoFocus={!!initialFrom}
                            data-aura-dp-replace-to
                        />
                        {pickBtn('to')}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                    <div className="flex items-center gap-1" role="radiogroup" aria-label={t('dpReplace.mode')}>
                        {(['exact', 'prefix'] as const).map((m) => (
                            <button
                                key={m}
                                type="button"
                                role="radio"
                                aria-checked={mode === m}
                                onClick={() => setMode(m)}
                                className="px-2.5 py-1 rounded-lg"
                                style={segBtn(mode === m)}
                                title={t(`dpReplace.mode.${m}.hint`)}
                                data-aura-dp-replace-mode={m}
                            >
                                {t(`dpReplace.mode.${m}`)}
                            </button>
                        ))}
                    </div>
                    <div className="flex items-center gap-1" role="radiogroup" aria-label={t('dpReplace.scope')}>
                        {(['all', 'layout', 'tab'] as const).map((s) => {
                            const locked = s !== 'all' && !inEditor;
                            const label =
                                s === 'all'
                                    ? t('dpReplace.scope.all')
                                    : locked
                                      ? t(`dpReplace.scope.${s}`)
                                      : t(`dpReplace.scope.${s}Named`, {
                                            name: s === 'layout' ? where.layoutName : where.tabName,
                                        });
                            return (
                                <button
                                    key={s}
                                    type="button"
                                    role="radio"
                                    aria-checked={scopeKind === s}
                                    onClick={() => setScopeKind(s)}
                                    disabled={locked}
                                    className="px-2.5 py-1 rounded-lg disabled:opacity-45 disabled:cursor-not-allowed"
                                    style={segBtn(scopeKind === s)}
                                    title={locked ? t('dpReplace.scope.editorOnly') : undefined}
                                    data-aura-dp-replace-scope={s}
                                >
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                </div>
                {!inEditor && <UnavailableReason reason={t('dpReplace.scope.editorOnly')} />}

                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t(mode === 'prefix' ? 'dpReplace.mode.prefix.hint' : 'dpReplace.mode.exact.hint')}
                </p>

                <div
                    className="aura-scroll rounded-lg overflow-auto"
                    style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)', maxHeight: '46vh' }}
                >
                    {hits.length === 0 ? (
                        <p className="px-3 py-6 text-xs text-center" style={{ color: 'var(--text-secondary)' }}>
                            {from.trim() ? t('dpReplace.noHits') : t('dpReplace.enterFrom')}
                        </p>
                    ) : (
                        <HitTable
                            hits={hits}
                            ready={ready}
                            unticked={unticked}
                            missing={missing}
                            allOn={allOn}
                            onToggle={toggle}
                            onToggleAll={toggleAll}
                        />
                    )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {hits.length > 0 && (
                            <div data-aura-dp-replace-count>
                                {t('dpReplace.selected', { n: selected.length, total: hits.length })}
                            </div>
                        )}
                        {ready && missingCount > 0 && (
                            <div className="flex items-center gap-1" style={{ color: 'var(--accent-yellow)' }}>
                                <AlertTriangle size={12} />
                                {t('dpReplace.missingWarn', { n: missingCount })}
                            </div>
                        )}
                        {done && (
                            <div style={{ color: 'var(--accent-green)' }} data-aura-dp-replace-done>
                                {t('dpReplace.done', { n: done.applied })}
                                {done.stale > 0 && ` ${t('dpReplace.stale', { n: done.stale })}`}
                            </div>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-3 py-1.5 rounded-lg text-sm hover:opacity-80"
                            style={{ ...inputStyle, color: 'var(--text-secondary)' }}
                        >
                            {t('common.close')}
                        </button>
                        <button
                            type="button"
                            onClick={apply}
                            disabled={!ready || selected.length === 0}
                            className="px-3 py-1.5 rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{ background: 'var(--accent)', color: '#fff' }}
                            data-aura-dp-replace-apply
                        >
                            {t('dpReplace.apply', { n: selected.length })}
                        </button>
                    </div>
                </div>
            </div>
            {picker && (
                <DatapointPicker
                    currentValue={picker === 'from' ? from : to}
                    onSelect={(id) => {
                        if (picker === 'from') setFrom(id);
                        else setTo(id);
                        setDone(null);
                        setPicker(null);
                    }}
                    onClose={() => setPicker(null)}
                />
            )}
        </ConfigModal>
    );
}

function HitTable({
    hits,
    ready,
    unticked,
    missing,
    allOn,
    onToggle,
    onToggleAll,
}: {
    hits: DpHit[];
    ready: boolean;
    unticked: Set<string>;
    missing: Set<string>;
    allOn: boolean;
    onToggle: (key: string) => void;
    onToggleAll: () => void;
}) {
    const t = useT();
    return (
        <table className="w-full text-xs">
            <thead>
                <tr style={{ color: 'var(--text-secondary)' }}>
                    <th className="px-3 py-1.5 w-6">
                        <input
                            type="checkbox"
                            checked={allOn}
                            onChange={onToggleAll}
                            aria-label={t('dpReplace.toggleAll')}
                        />
                    </th>
                    <th className="text-left font-medium px-3 py-1.5">{t('dashboard.brokenDps.colWidget')}</th>
                    <th className="text-left font-medium px-3 py-1.5">{t('dashboard.brokenDps.colLocation')}</th>
                    <th className="text-left font-medium px-3 py-1.5">{t('dashboard.brokenDps.colField')}</th>
                    <th className="text-left font-medium px-3 py-1.5">{t('dpReplace.colChange')}</th>
                </tr>
            </thead>
            <tbody>
                {hits.map((h) => {
                    const on = !unticked.has(h.key);
                    const absent = ready && h.newIds.some((id) => missing.has(id));
                    return (
                        <tr
                            key={h.key}
                            style={{
                                color: 'var(--text-primary)',
                                borderTop: '1px solid var(--app-border)',
                                opacity: on ? 1 : 0.5,
                            }}
                            data-aura-dp-replace-row={h.field}
                        >
                            <td className="px-3 py-1.5 align-top">
                                <input type="checkbox" checked={on} onChange={() => onToggle(h.key)} />
                            </td>
                            <td className="px-3 py-1.5 align-top">
                                {h.routeTo ? (
                                    <Link to={h.routeTo} className="hover:underline" style={{ color: 'var(--accent)' }}>
                                        <span className="font-medium">{h.widgetTitle || t('widget.noTitle')}</span>
                                    </Link>
                                ) : (
                                    <span className="font-medium">{h.widgetTitle || t('widget.noTitle')}</span>
                                )}
                                <span className="ml-1.5" style={{ color: 'var(--text-secondary)' }}>
                                    · {h.widgetType}
                                </span>
                            </td>
                            <td className="px-3 py-1.5 align-top" style={{ color: 'var(--text-secondary)' }}>
                                {h.location}
                            </td>
                            <td className="px-3 py-1.5 align-top font-mono" style={{ color: 'var(--text-secondary)' }}>
                                {h.field}
                            </td>
                            <td className="px-3 py-1.5 align-top font-mono break-all">
                                <div style={{ color: 'var(--text-secondary)' }}>{clip(h.before)}</div>
                                {ready && (
                                    <div className="flex items-start gap-1">
                                        <ArrowRight size={11} className="mt-0.5 shrink-0" />
                                        <span
                                            style={{ color: absent ? 'var(--accent-yellow)' : 'var(--accent-green)' }}
                                        >
                                            {clip(h.after)}
                                        </span>
                                        {absent && (
                                            <span title={t('dpReplace.missing')} data-aura-dp-replace-missing>
                                                <AlertTriangle
                                                    size={11}
                                                    className="mt-0.5 shrink-0"
                                                    style={{ color: 'var(--accent-yellow)' }}
                                                />
                                            </span>
                                        )}
                                    </div>
                                )}
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

/** Long template texts would drown the table — show the first part only. */
function clip(s: string): string {
    return s.length > 220 ? `${s.slice(0, 220)}…` : s;
}
