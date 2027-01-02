/**
 * Edit-dialog section of the Scenes widget (#825): the place to manage scenes. Lists the
 * scenes made in Aura (`scene.0.aura.*`); "+ New scene" and "⋯" open SceneManagerModal,
 * the "Datenpunkte verwalten"-style editor (order, datapoint and value per device). The
 * widget's runtime popup with `allowEdit` is the smaller SceneEditModal. Scenes of the
 * scenes adapter's own admin are only counted — they are edited there.
 *
 * Also edits option `sceneDps`: which datapoints the runtime popup may add (patterns —
 * a whole instance like `hm-rpc.0` or wildcards like `*.STATE`; empty = all).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Lock, MoreHorizontal, Plus, X } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { useDatapointList } from '../../hooks/useDatapointList';
import { cleanDpPatterns, matchesDpPattern } from '../../utils/dpPatterns';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useT } from '../../i18n';
import { SceneManagerModal } from './SceneManagerModal';
import {
    loadScenes,
    onScenesChanged,
    sceneSaveNotice,
    type SceneInfo,
    type SceneReply,
    type SceneSaved,
    type SceneStatus,
} from '../widgets/scenesApi';
import { ConfigSection, SubGroup } from './ConfigSection';
import { Unavailable } from './Unavailable';
import { AuraIcon } from '../common/AuraIcon';

const btnStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-secondary)',
    border: '1px solid var(--app-border)',
};

interface Props {
    config: WidgetConfig;
    onConfigChange: (config: WidgetConfig) => void;
}

/** Instance ids (`adapter.N`) that own at least one datapoint. */
function instancesOf(ids: string[]): string[] {
    const set = new Set<string>();
    for (const id of ids) {
        const m = /^([^.]+\.\d+)\./.exec(id);
        if (m) set.add(m[1]);
    }
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** Option `sceneDps`: chips with the number of matching datapoints, free input, instance select. */
function SceneDpFilter({ config, onConfigChange }: Props) {
    const t = useT();
    const o = config.options ?? {};
    const patterns = cleanDpPatterns(o.sceneDps);
    const { datapoints, loaded, load } = useDatapointList();
    const [draft, setDraft] = useState('');

    useEffect(() => {
        void load();
    }, [load]);

    const ids = useMemo(() => datapoints.map((d) => d.id), [datapoints]);
    const instances = useMemo(() => instancesOf(ids), [ids]);
    const countOf = (p: string) => ids.filter((id) => matchesDpPattern(id, p)).length;

    const write = (next: string[]) =>
        onConfigChange({ ...config, options: { ...o, sceneDps: next.length ? next : undefined } });
    const add = (raw: string) => {
        const next = cleanDpPatterns([...patterns, ...raw.split(/[,;\s]+/)]);
        if (next.length !== patterns.length) write(next);
        setDraft('');
    };

    return (
        <SubGroup
            title={t('scenes.cfg.allowedTitle')}
            count={patterns.length ? String(patterns.length) : t('scenes.cfg.allowedAll')}
            className="aura-scenes-dp-filter"
        >
            {patterns.length > 0 && (
                <div className="flex flex-wrap gap-1" data-testid="scenes-dp-patterns">
                    {patterns.map((p) => (
                        <span
                            key={p}
                            className="inline-flex items-center gap-1 pl-2 pr-0.5 py-0.5 rounded-md text-xs font-mono"
                            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                            data-testid="scenes-dp-pattern"
                            data-pattern={p}
                        >
                            <span style={{ color: 'var(--text-primary)' }}>{p}</span>
                            {loaded && (
                                <span className="font-sans text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                    {countOf(p)}
                                </span>
                            )}
                            <button
                                onClick={() => write(patterns.filter((x) => x !== p))}
                                className="p-0.5 rounded hover:opacity-70"
                                style={{ color: 'var(--text-secondary)' }}
                                title={t('scenes.remove')}
                                data-testid="scenes-dp-pattern-remove"
                            >
                                <X size={11} />
                            </button>
                        </span>
                    ))}
                </div>
            )}
            <div className="flex gap-1.5">
                <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && draft.trim()) add(draft);
                    }}
                    placeholder={t('scenes.cfg.allowedPlaceholder')}
                    className="flex-1 min-w-0 text-xs rounded-lg px-2.5 py-1.5 font-mono focus:outline-none"
                    style={{ ...btnStyle, color: 'var(--text-primary)' }}
                    data-testid="scenes-dp-input"
                />
                <button
                    onClick={() => add(draft)}
                    disabled={!draft.trim()}
                    className="shrink-0 px-2 rounded-lg hover:opacity-80 disabled:opacity-40"
                    style={btnStyle}
                    title={t('scenes.cfg.allowedAdd')}
                    data-testid="scenes-dp-add"
                >
                    <Plus size={12} />
                </button>
            </div>
            <select
                value=""
                onChange={(e) => e.target.value && add(e.target.value)}
                className="w-full text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                style={{ ...btnStyle, color: 'var(--text-primary)' }}
                data-testid="scenes-dp-instance"
            >
                <option value="">{t('scenes.cfg.allowedInstance')}</option>
                {instances
                    .filter((i) => !patterns.includes(i))
                    .map((i) => (
                        <option key={i} value={i}>
                            {i}
                        </option>
                    ))}
            </select>
            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                {t('scenes.cfg.allowedHint')}
            </p>
            {o.allowEdit !== true && patterns.length > 0 && (
                <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                    {t('scenes.cfg.allowedNoEdit')}
                </p>
            )}
        </SubGroup>
    );
}

export function ScenesConfig({ config, onConfigChange }: Props) {
    const t = useT();
    const { connected } = useIoBroker();
    const [status, setStatus] = useState<SceneStatus | null>(null);
    const [scenes, setScenes] = useState<SceneInfo[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [editing, setEditing] = useState<SceneInfo | 'new' | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const reload = useCallback(async () => {
        const r = await loadScenes();
        setError(r.error ? (r.error === 'timeout' ? t('scenes.err.timeout') : r.error) : null);
        setStatus(r.status);
        setScenes(r.scenes);
    }, [t]);

    useEffect(() => {
        void reload();
    }, [connected, reload]);
    // Also when the other place saved: the widget behind the edit dialog kept the old icon (#1152).
    useEffect(() => onScenesChanged(() => void reload()), [reload]);

    const own = scenes.filter((s) => s.own);
    const foreign = scenes.filter((s) => !s.own);

    const afterWrite = (r: SceneReply, sent?: SceneSaved) => {
        setNotice(sceneSaveNotice(r, t, sent));
    };

    const warn = (text: string) => (
        <p
            className="flex items-start gap-1.5 text-[11px] px-2 py-1.5 rounded-lg"
            style={{ background: '#f59e0b22', color: 'var(--text-primary)', border: '1px solid #f59e0b55' }}
            data-testid="scenes-cfg-hint"
        >
            <AlertTriangle size={12} className="shrink-0 mt-0.5" style={{ color: '#f59e0b' }} />
            <span>{text}</span>
        </p>
    );

    return (
        <ConfigSection
            title={t('scenes.cfg.section')}
            sectionKey="scenes"
            count={status ? String(own.length) : undefined}
        >
            <div className="space-y-2 pt-2" data-testid="scenes-cfg">
                {error && warn(error)}
                {status && !status.installed && warn(t('scenes.notInstalled'))}
                {status?.installed && !status.running && warn(t('scenes.notRunning', { instance: status.instance }))}

                {status?.installed && (
                    <>
                        {own.length === 0 ? (
                            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('scenes.cfg.none')}
                            </p>
                        ) : (
                            <div className="flex flex-col gap-1">
                                {own.map((s) => (
                                    <div
                                        key={s.id}
                                        className="flex items-center gap-2 pl-2.5 pr-1 py-1 rounded-lg text-xs"
                                        style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                        data-testid="scenes-cfg-scene"
                                    >
                                        {s.icon && (
                                            <AuraIcon
                                                icon={s.icon}
                                                width={14}
                                                height={14}
                                                style={{ color: 'var(--text-secondary)', flexShrink: 0 }}
                                            />
                                        )}
                                        <span
                                            className="flex-1 min-w-0 truncate"
                                            style={{ color: 'var(--text-primary)' }}
                                        >
                                            {s.name}
                                        </span>
                                        <span className="shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                            {s.memberCount === 1
                                                ? t('scenes.deviceCountOne')
                                                : t('scenes.deviceCount', { n: s.memberCount })}
                                        </span>
                                        <button
                                            onClick={() => setEditing(s)}
                                            className="shrink-0 p-1 rounded-md hover:opacity-70"
                                            style={{ color: 'var(--text-secondary)' }}
                                            title={t('scenes.edit')}
                                            data-testid="scenes-cfg-edit"
                                        >
                                            <MoreHorizontal size={14} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                        <button
                            onClick={() => setEditing('new')}
                            className="w-full flex items-center justify-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 hover:opacity-80"
                            style={{ ...btnStyle, borderStyle: 'dashed' }}
                            data-testid="scenes-cfg-add"
                        >
                            <Plus size={12} />
                            {t('scenes.new')}
                        </button>
                        <p
                            className="text-[10px]"
                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                            data-testid="scenes-cfg-foreign"
                        >
                            {foreign.length > 0
                                ? t('scenes.cfg.foreign', { n: foreign.length })
                                : t('scenes.cfg.noForeign')}
                        </p>
                        {foreign.length > 0 && (
                            <Unavailable
                                reason={t('scenes.foreignLocked')}
                                className="flex flex-col gap-1 max-h-40 overflow-y-auto"
                            >
                                {foreign.map((s) => (
                                    <div
                                        key={s.id}
                                        className="flex items-center gap-2 px-2.5 py-1 rounded-lg text-xs shrink-0"
                                        style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                        title={s.id}
                                        data-testid="scenes-cfg-foreign-scene"
                                    >
                                        <span
                                            className="flex-1 min-w-0 truncate"
                                            style={{ color: 'var(--text-primary)' }}
                                        >
                                            {s.name}
                                        </span>
                                        <Lock size={12} className="shrink-0" />
                                    </div>
                                ))}
                            </Unavailable>
                        )}
                        {notice && warn(notice)}
                    </>
                )}
                <SceneDpFilter config={config} onConfigChange={onConfigChange} />
            </div>
            {editing && (
                <SceneManagerModal
                    scene={editing === 'new' ? null : editing}
                    onClose={() => setEditing(null)}
                    onDone={afterWrite}
                />
            )}
        </ConfigSection>
    );
}
