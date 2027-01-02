/**
 * Scenes widget (#825) — the dashboard surface of the ioBroker scenes adapter.
 *
 * Aura keeps no scenes of its own: the list, the members and their values live in
 * `scene.0.*` objects of the scenes adapter. Tapping a scene writes `true` to it
 * (the adapter sets the members); scenes that can be switched off (#1152) have a button that
 * writes `false`. It is there whether or not the scene counts as active: one device changed
 * by hand ends "active", and the light still has to come back on. Scenes are managed in the widget's edit dialog
 * (ScenesConfig); with `allowEdit` also right here: "+" and "⋯" open SceneEditModal,
 * whose writes go through the Aura backend (lib/scenes.js) — it finds the scenes
 * instance itself, checks every device and only touches `scene.0.aura.*`.
 *
 * Layouts: `default` = list, `card` = tiles. A scene's own icon (#1152) replaces the dot
 * in the list and the clapperboard on the tile.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { runGuarded, useWidgetPinGate } from '../../hooks/widgetPinGate';
import { Clapperboard, Lock, MoreHorizontal, Plus, Power, AlertTriangle } from 'lucide-react';
import { getStateDirect, setStateDirect, subscribeStateDirect, useIoBroker } from '../../hooks/useIoBroker';
import { useContentAutoHeight } from '../../hooks/useContentAutoHeight';
import { useWidgetWriteLock } from '../../hooks/widgetWriteLock';
import { useT } from '../../i18n';
import type { WidgetProps } from '../../types';
import { AuraIcon } from '../common/AuraIcon';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { SceneEditModal } from './SceneEditModal';
import { cleanDpPatterns } from '../../utils/dpPatterns';
import {
    loadScenes,
    onScenesChanged,
    sceneSaveNotice,
    type SceneInfo,
    type SceneReply,
    type SceneSaved,
    type SceneStatus,
} from './scenesApi';
import { scalePx, useScaledPx, useUiScale } from '../../contexts/UiScaleContext';

export function ScenesWidget({ config }: WidgetProps) {
    const t = useT();
    const writeLocked = useWidgetWriteLock();
    const pinGate = useWidgetPinGate();
    const { connected } = useIoBroker();
    const o = config.options ?? {};
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const titleAlign = (o.titleAlign as 'left' | 'center' | 'right') ?? 'left';
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const uiScale = useUiScale();
    const showForeign = o.showForeignScenes === true;
    const allowEdit = o.allowEdit === true;
    const showDeviceCount = o.showDeviceCount !== false;
    const sceneDps = useMemo(() => cleanDpPatterns(o.sceneDps as string[] | undefined), [o.sceneDps]);
    const tiles = config.layout === 'card';
    const Icon = getWidgetIcon((o.icon as string) ?? 'Clapperboard', Clapperboard);
    const { fit: autoHeight, measureRef } = useContentAutoHeight(config);
    const rootRef = useCallback((el: HTMLDivElement | null) => measureRef(el), [measureRef]);

    const [status, setStatus] = useState<SceneStatus | null>(null);
    const [scenes, setScenes] = useState<SceneInfo[]>([]);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [values, setValues] = useState<Record<string, unknown>>({});
    const [editing, setEditing] = useState<SceneInfo | 'new' | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const reload = useCallback(async (): Promise<SceneInfo[]> => {
        const r = await loadScenes();
        if (r.error) {
            setLoadError(r.error === 'timeout' ? t('scenes.err.timeout') : r.error);
            return [];
        }
        setLoadError(null);
        setStatus(r.status);
        setScenes(r.scenes);
        return r.scenes;
    }, [t]);

    useEffect(() => {
        // Also before the socket is up: the screenshot harness answers sendTo itself,
        // and a real reconnect re-runs this anyway.
        void reload();
    }, [connected, reload]);
    // Also when the other place saved: the widget behind the edit dialog kept the old icon (#1152).
    useEffect(() => onScenesChanged(() => void reload()), [reload]);

    const visible = useMemo(() => scenes.filter((s) => s.own || showForeign), [scenes, showForeign]);

    // With a mix of icons and dots every row reserves the icon's width, so the names line up.
    const anyIcon = visible.some((s) => s.icon);

    // Scene state: true = all members at their "on" value (the adapter keeps it current).
    const idsKey = visible.map((s) => s.id).join('|');
    useEffect(() => {
        if (!visible.length) return;
        const unsubs = visible.map((s) => {
            void getStateDirect(s.id).then((st) => setValues((p) => ({ ...p, [s.id]: st?.val })));
            return subscribeStateDirect(s.id, (st) => setValues((p) => ({ ...p, [s.id]: st?.val })));
        });
        return () => unsubs.forEach((u) => u());
    }, [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const trigger = (s: SceneInfo, on = true) => {
        // A locked editor click is meant for the layout, never for the house (#655).
        if (writeLocked) return;
        void runGuarded(pinGate, s.id, () => setStateDirect(s.id, on));
    };

    const afterWrite = (r: SceneReply, sent?: SceneSaved) => {
        setNotice(sceneSaveNotice(r, t, sent));
    };

    const editingScene = editing && editing !== 'new' ? editing : null;
    const canEdit = allowEdit && !!status?.installed;

    const header = (
        <HeaderGroup>
            {(showTitle || showIcon) && (
                <TitleRow align={titleAlign} className="flex items-center gap-2 shrink-0">
                    {showIcon && (
                        <Icon
                            size={iconSize}
                            style={{ '--aura-icon-color': 'var(--accent)' }}
                            className="aura-widget-icon shrink-0"
                        />
                    )}
                    {showTitle && (
                        <p
                            className="aura-widget-title text-xs flex-1 min-w-0 truncate"
                            style={{
                                '--aura-title-color': 'var(--text-secondary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title || t('scenes.title')}
                        </p>
                    )}
                    <HeaderSlotsInline />
                </TitleRow>
            )}
            <HeaderSlotsRow2 />
        </HeaderGroup>
    );

    const hint = (text: string, warn = false) => (
        <div
            className="flex items-start gap-1.5 text-xs px-2 py-1.5 rounded-lg shrink-0"
            style={
                warn
                    ? { background: '#f59e0b22', color: 'var(--text-primary)', border: '1px solid #f59e0b55' }
                    : { color: 'var(--text-secondary)' }
            }
            data-testid="scenes-hint"
        >
            {warn && (
                <AlertTriangle size={scalePx(13, uiScale)} className="shrink-0 mt-0.5" style={{ color: '#f59e0b' }} />
            )}
            <span className="flex-1 break-words">{text}</span>
        </div>
    );

    // Larger than the icon for the finger; the negative margin keeps the row height.
    const offButton = (s: SceneInfo) =>
        s.canOff ? (
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    trigger(s, false);
                }}
                // Enter on the button must not reach the row, which would switch the scene on.
                onKeyDown={(e) => e.stopPropagation()}
                className="aura-scene-off shrink-0 p-2 -my-2 rounded-md hover:opacity-70"
                style={{ color: 'var(--text-secondary)' }}
                title={t('scenes.switchOff')}
                aria-label={t('scenes.switchOffName', { name: s.name })}
                data-testid="scene-off"
            >
                <Power size={scalePx(16, uiScale)} />
            </button>
        ) : null;

    const editButton = (s: SceneInfo) =>
        canEdit && s.own ? (
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    if (!writeLocked) setEditing(s);
                }}
                className="shrink-0 p-1 rounded-md hover:opacity-70"
                style={{ color: 'var(--text-secondary)' }}
                title={t('scenes.edit')}
                data-testid="scene-edit"
            >
                <MoreHorizontal size={scalePx(16, uiScale)} />
            </button>
        ) : canEdit ? (
            // Not hidden: a touch screen has no tooltip, so the tap says why it cannot be edited.
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    setNotice(t('scenes.foreignLocked'));
                }}
                className="shrink-0 p-1 rounded-md"
                style={{ color: 'var(--text-secondary)', opacity: 0.45 }}
                title={t('scenes.foreignLocked')}
                data-testid="scene-locked"
            >
                <Lock size={scalePx(16, uiScale)} />
            </button>
        ) : null;

    const activeStyle = (active: boolean): React.CSSProperties => ({
        background: active ? 'color-mix(in srgb, var(--accent) 16%, var(--app-bg))' : 'var(--app-bg)',
        border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
    });

    const addButton = canEdit ? (
        <button
            onClick={() => !writeLocked && setEditing('new')}
            className={`flex items-center justify-center gap-1.5 text-xs rounded-lg hover:opacity-80 ${
                tiles ? 'flex-col min-h-[72px]' : 'px-2 py-2'
            }`}
            style={{ border: '1px dashed var(--app-border)', color: 'var(--text-secondary)' }}
            data-testid="scene-add"
        >
            <Plus size={tiles ? 18 : 14} />
            {t('scenes.new')}
        </button>
    ) : null;

    let body: React.ReactNode;
    if (loadError) {
        body = hint(loadError, true);
    } else if (!status) {
        body = connected ? null : hint(t('scenes.notConnected'));
    } else if (!status.installed) {
        body = hint(t('scenes.notInstalled'), true);
    } else {
        body = (
            <>
                {!status.running && hint(t('scenes.notRunning', { instance: status.instance }), true)}
                {visible.length === 0 && !canEdit && hint(t('scenes.empty'))}
                <div
                    className={
                        tiles
                            ? `grid gap-1.5 content-start ${autoHeight ? '' : 'flex-1 min-h-0 overflow-y-auto'}`
                            : `flex flex-col gap-1 ${autoHeight ? '' : 'flex-1 min-h-0 overflow-y-auto'}`
                    }
                    style={tiles ? { gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' } : undefined}
                    data-testid="scenes-list"
                >
                    {visible.map((s) => {
                        const active = values[s.id] === true;
                        return tiles ? (
                            <div
                                key={s.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => trigger(s)}
                                onKeyDown={(e) => e.key === 'Enter' && trigger(s)}
                                className="aura-scene relative flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 cursor-pointer text-center"
                                style={{ ...activeStyle(active), minHeight: scalePx(72, uiScale) }}
                                data-active={active || undefined}
                                data-testid="scene"
                            >
                                {s.icon ? (
                                    <AuraIcon
                                        icon={s.icon}
                                        width={scalePx(20, uiScale)}
                                        height={scalePx(20, uiScale)}
                                        className="aura-scene-icon"
                                        style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)' }}
                                    />
                                ) : (
                                    <Clapperboard
                                        size={scalePx(20, uiScale)}
                                        className="aura-scene-icon"
                                        style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)' }}
                                    />
                                )}
                                <span
                                    className="text-sm leading-tight line-clamp-2"
                                    style={{ color: 'var(--text-primary)' }}
                                >
                                    {s.name}
                                </span>
                                {s.canOff && <span className="absolute top-2 left-0">{offButton(s)}</span>}
                                {canEdit && <span className="absolute top-0.5 right-0.5">{editButton(s)}</span>}
                            </div>
                        ) : (
                            <div
                                key={s.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => trigger(s)}
                                onKeyDown={(e) => e.key === 'Enter' && trigger(s)}
                                className="aura-scene flex items-center gap-2 rounded-lg px-2 py-1.5 cursor-pointer"
                                style={activeStyle(active)}
                                data-active={active || undefined}
                                data-testid="scene"
                            >
                                <span
                                    className="shrink-0 flex items-center justify-center"
                                    style={{ width: anyIcon ? scalePx(16, uiScale) : 8 }}
                                >
                                    {s.icon ? (
                                        <AuraIcon
                                            icon={s.icon}
                                            width={scalePx(16, uiScale)}
                                            height={scalePx(16, uiScale)}
                                            className="aura-scene-icon"
                                            style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)' }}
                                        />
                                    ) : (
                                        <span
                                            className="inline-block rounded-full"
                                            style={{
                                                width: 8,
                                                height: 8,
                                                background: active ? 'var(--accent)' : 'var(--app-border)',
                                            }}
                                        />
                                    )}
                                </span>
                                <span
                                    className="flex-1 min-w-0 truncate text-sm"
                                    style={{ color: 'var(--text-primary)' }}
                                >
                                    {s.name}
                                </span>
                                {showDeviceCount && (
                                    <span className="shrink-0 text-xs" style={{ color: 'var(--text-secondary)' }}>
                                        {s.memberCount === 1
                                            ? t('scenes.deviceCountOne')
                                            : t('scenes.deviceCount', { n: s.memberCount })}
                                    </span>
                                )}
                                {offButton(s)}
                                {editButton(s)}
                            </div>
                        );
                    })}
                    {addButton}
                </div>
                {notice && hint(notice, true)}
            </>
        );
    }

    return (
        <div
            ref={rootRef}
            className={`aura-widget-row w-full flex flex-col gap-2 ${autoHeight ? '' : 'h-full overflow-hidden'}`}
        >
            {header}
            {body}
            {editing && status && (
                <SceneEditModal
                    scene={editingScene}
                    onClose={() => setEditing(null)}
                    onDone={afterWrite}
                    allowedDps={sceneDps}
                />
            )}
        </div>
    );
}
