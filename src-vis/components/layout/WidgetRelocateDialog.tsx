import { useMemo, useState } from 'react';
import {
    AppWindow,
    ChevronDown,
    ChevronRight,
    GalleryHorizontal,
    IdCard,
    Layers,
    PanelTop,
    Search,
} from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { ConfigModal } from '../config/ConfigModal';
import { useT } from '../../i18n';
import { useDashboardStore } from '../../store/dashboardStore';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { usePopupConfigStore, BUILTIN_VIEW_IDS } from '../../store/popupConfigStore';
import {
    buildRelocateTree,
    findWidgetLoc,
    mirrorUnavailable,
    ownDefIds,
    relocateBlock,
    relocateWidget,
    sameLoc,
    widgetAt,
    type RelocateBlock,
    type RelocateLoc,
    type RelocateMode,
    type RelocateNode,
} from '../../utils/widgetRelocate';

const MODE_KEY = 'aura-relocate-mode';

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

const MODES: RelocateMode[] = ['move', 'copy', 'mirror'];

function readMode(): RelocateMode {
    try {
        return MODES.find((m) => m === localStorage.getItem(MODE_KEY)) ?? 'move';
    } catch {
        return 'move';
    }
}

function writeMode(mode: RelocateMode): void {
    try {
        localStorage.setItem(MODE_KEY, mode);
    } catch {
        /* private mode — the default is fine */
    }
}

interface Row {
    key: string;
    loc: RelocateLoc;
    label: string;
    /** Breadcrumb shown in the footer. */
    path: string;
    depth: number;
    kind: 'tab' | 'group' | 'panels' | 'devicecard' | 'view';
    hasChildren: boolean;
    expanded: boolean;
    sharedCount: number;
    /** Holds the widget right now (the tab or container it sits in). */
    current: boolean;
    /** The tab holding the widget — marked „(aktuell)“, also when it sits in a group there. */
    currentTab: boolean;
    block: RelocateBlock;
}

/**
 * „Kopieren / Verschieben …“ (#1066): one picker for every target a widget can go
 * to — any tab, any group in any tab (nested ones too) and the custom popup views.
 */
export function WidgetRelocateDialog({
    widget,
    inGroup,
    onClose,
}: {
    widget: WidgetConfig;
    inGroup: boolean;
    onClose: () => void;
}) {
    const t = useT();
    const layouts = useDashboardStore((s) => s.layouts);
    const activeLayoutId = useDashboardStore((s) => s.activeLayoutId);
    const defs = useGroupDefsStore((s) => s.defs);
    const views = usePopupConfigStore((s) => s.views);

    const [modePref, setModeState] = useState<RelocateMode>(readMode);
    const setMode = (m: RelocateMode) => {
        setModeState(m);
        writeMode(m);
    };
    const [query, setQuery] = useState('');
    const [selectedKey, setSelectedKey] = useState<string | null>(null);

    const activeTabId = useMemo(() => {
        const l = layouts.find((x) => x.id === activeLayoutId);
        return l?.sections.find((s) => s.id === l.activeSectionId)?.activeTabId;
    }, [layouts, activeLayoutId]);

    // Where the widget is — fixed while the dialog is open.
    const [source] = useState<RelocateLoc | null>(() =>
        findWidgetLoc(widget.id, { inGroup, activeLayoutId, activeTabId }),
    );
    // A remembered "mirror" falls back to "copy" for a widget that cannot be mirrored.
    const noMirror = mirrorUnavailable(widget, source);
    const mode: RelocateMode = modePref === 'mirror' && noMirror ? 'copy' : modePref;
    const tree = useMemo(() => buildRelocateTree(layouts, defs), [layouts, defs]);
    const own = useMemo(
        () => ownDefIds(widget, defs, mode === 'mirror' ? layouts : undefined),
        [widget, defs, layouts, mode],
    );

    // Keys on the way to the widget: open on start, so its own tab/group is in view.
    const sourcePath = useMemo(() => {
        const keys = new Set<string>();
        const walk = (n: RelocateNode, trail: string[]): boolean => {
            if (sameLoc(n.loc, source)) {
                // The own group too: its nested groups are the nearest targets.
                [...trail, n.key].forEach((k) => keys.add(k));
                return true;
            }
            return n.children.some((c) => walk(c, [...trail, n.key]));
        };
        for (const sec of tree) for (const tab of sec.tabs) walk(tab, []);
        // A tab widget: its tab is the source itself — nothing above it to open,
        // but its groups are what the user most likely wants.
        for (const sec of tree)
            for (const tab of sec.tabs) if (sameLoc(tab.loc, source) || keys.has(tab.key)) keys.add(tab.key);
        return keys;
    }, [tree, source]);
    const [expanded, setExpanded] = useState<Set<string>>(() => sourcePath);
    const toggle = (key: string) =>
        setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });

    const sourceTabKey = useMemo(() => {
        for (const sec of tree)
            for (const tab of sec.tabs) if (sameLoc(tab.loc, source) || sourcePath.has(tab.key)) return tab.key;
        return null;
    }, [tree, source, sourcePath]);

    const containerLabel = (n: RelocateNode): string => {
        if (n.title) return n.title;
        const type = n.loc.kind === 'group' ? n.loc.hostType : 'group';
        const base =
            type === 'panels'
                ? t('relocate.kind.panels')
                : type === 'devicecard'
                  ? t('relocate.kind.devicecard')
                  : t('relocate.kind.group');
        return `${base} ${n.ordinal}`;
    };

    const q = query.trim().toLowerCase();
    const multiSection = tree.length > 1;

    // Flatten the tree into visible rows; the search keeps every match and the path to it.
    const sections = useMemo(() => {
        const ctx = { widgetId: widget.id, ownDefs: own, source, mode };
        return tree
            .map((sec) => {
                const head = multiSection ? `${sec.layoutName} · ${sec.sectionName}` : sec.layoutName;
                const rows: Row[] = [];
                const visit = (n: RelocateNode, depth: number, trail: string, isTab: boolean): boolean => {
                    const label = isTab ? n.title : containerLabel(n);
                    const path = trail ? `${trail} › ${label}` : label;
                    const selfMatch = !q || label.toLowerCase().includes(q);
                    const open = !!q || expanded.has(n.key);
                    const saved = rows.length;
                    // Children are collected into `rows` after this node — remember the slot.
                    const row: Row = {
                        key: n.key,
                        loc: n.loc,
                        label,
                        path,
                        depth,
                        kind: isTab
                            ? 'tab'
                            : n.loc.kind === 'group' && n.loc.hostType === 'panels'
                              ? 'panels'
                              : n.loc.kind === 'group' && n.loc.hostType === 'devicecard'
                                ? 'devicecard'
                                : 'group',
                        hasChildren: n.children.length > 0,
                        expanded: open,
                        sharedCount: n.sharedCount,
                        current: sameLoc(n.loc, source),
                        currentTab: isTab && n.key === sourceTabKey,
                        block: relocateBlock(n.loc, ctx),
                    };
                    rows.push(row);
                    let childMatch = false;
                    // A collapsed node still has to know whether a descendant matches.
                    for (const c of n.children) if (visit(c, depth + 1, path, false)) childMatch = true;
                    if (!open) rows.splice(saved + 1);
                    if (!selfMatch && !childMatch) {
                        rows.splice(saved);
                        return false;
                    }
                    return true;
                };
                for (const tab of sec.tabs) visit(tab, 0, head, true);
                return { key: `${sec.layoutId}:${sec.sectionId}`, head, rows };
            })
            .filter((s) => s.rows.length > 0);
        // containerLabel only reads t — stable per language.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tree, q, expanded, mode, source, own, widget.id, multiSection, sourceTabKey]);

    const viewRows: Row[] = useMemo(() => {
        const ctx = { widgetId: widget.id, ownDefs: own, source, mode };
        return views
            .filter((v) => !BUILTIN_VIEW_IDS.has(v.id))
            .filter((v) => !q || v.name.toLowerCase().includes(q))
            .map((v) => {
                const loc: RelocateLoc = { kind: 'view', viewId: v.id };
                return {
                    key: `v:${v.id}`,
                    loc,
                    label: v.name,
                    path: `${t('wf.menu.popupViews')} › ${v.name}`,
                    depth: 0,
                    kind: 'view' as const,
                    hasChildren: false,
                    expanded: false,
                    sharedCount: 1,
                    current: false,
                    currentTab: false,
                    block: relocateBlock(loc, ctx),
                };
            });
    }, [views, q, widget.id, own, source, mode, t]);

    const allRows = [...sections.flatMap((s) => s.rows), ...viewRows];
    const selected = allRows.find((r) => r.key === selectedKey) ?? null;
    const canRun = !!selected && !selected.block && (mode !== 'move' || !!source);

    const run = (row: Row | null = selected) => {
        if (!row || row.block) return;
        const stored = source ? widgetAt(source, widget.id) : undefined;
        if (relocateWidget({ widget: stored ?? widget, source, target: row.loc, mode })) onClose();
    };

    const blockText = (b: RelocateBlock): string =>
        b === 'here'
            ? t('relocate.block.here')
            : b === 'self'
              ? t('relocate.block.self')
              : t('relocate.block.onlyGroups');

    const modeText = (m: RelocateMode): string =>
        m === 'move' ? t('wf.menu.move') : m === 'copy' ? t('wf.menu.copy') : t('relocate.mirror');
    const noMirrorText = noMirror && t(`relocate.noMirror.${noMirror}`);

    const kindIcon = (kind: Row['kind']) => {
        const p = { size: 13, style: { color: 'var(--text-secondary)', flexShrink: 0 } as React.CSSProperties };
        if (kind === 'tab') return <PanelTop {...p} />;
        if (kind === 'panels') return <GalleryHorizontal {...p} />;
        if (kind === 'devicecard') return <IdCard {...p} />;
        if (kind === 'view') return <AppWindow {...p} />;
        return <Layers {...p} />;
    };

    const renderRow = (r: Row) => {
        const isSel = r.key === selectedKey;
        return (
            <div
                key={r.key}
                role="option"
                aria-selected={isSel}
                aria-disabled={!!r.block}
                data-relocate-row={r.key}
                data-relocate-block={r.block ?? ''}
                className="flex items-center gap-1.5 px-2 py-1 text-xs rounded-md select-none"
                style={{
                    paddingLeft: 8 + r.depth * 16,
                    cursor: r.block ? 'not-allowed' : 'pointer',
                    background: isSel ? 'color-mix(in srgb, var(--accent) 18%, transparent)' : undefined,
                    color: 'var(--text-primary)',
                }}
                title={r.block ? blockText(r.block) : r.path}
                onClick={() => {
                    if (!r.block) setSelectedKey(r.key);
                }}
                onDoubleClick={() => run(r)}
            >
                <button
                    type="button"
                    className="w-4 h-4 flex items-center justify-center shrink-0"
                    style={{ visibility: r.hasChildren && !q ? 'visible' : 'hidden', color: 'var(--text-secondary)' }}
                    onClick={(e) => {
                        e.stopPropagation();
                        toggle(r.key);
                    }}
                    aria-label={r.expanded ? t('relocate.collapse') : t('relocate.expand')}
                >
                    {r.expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
                {kindIcon(r.kind)}
                <span className="truncate" style={{ opacity: r.block ? 0.45 : 1 }}>
                    {r.label}
                </span>
                {r.sharedCount > 1 && !r.block && (
                    <span className="text-[10px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {t('relocate.shared', { count: r.sharedCount })}
                    </span>
                )}
                <span className="ml-auto pl-2 text-[10px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                    {r.current
                        ? t('relocate.here')
                        : r.currentTab
                          ? t('relocate.currentTab')
                          : r.block
                            ? blockText(r.block)
                            : ''}
                </span>
            </div>
        );
    };

    const name = widget.title?.trim() || widget.type;

    return (
        // The dialog is portalled, but React still bubbles its events up the component
        // tree — into the widget's grid item. Without this barrier, dragging the title
        // bar dragged the widget behind it along (react-draggable listens on mousedown).
        <div
            style={{ display: 'contents' }}
            onMouseDown={stop}
            onPointerDown={stop}
            onTouchStart={stop}
            onClick={stop}
            onDoubleClick={stop}
            onKeyDown={stop}
            onContextMenu={stop}
        >
            <ConfigModal
                title={t('relocate.title', { name })}
                maxWidth={720}
                maxHeight={860}
                storageKey="aura-relocate-dialog-v2"
                onClose={onClose}
            >
                <div
                    className="flex flex-col gap-2 p-3 h-full min-h-0"
                    data-relocate-dialog=""
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && canRun) {
                            e.preventDefault();
                            run();
                        }
                    }}
                >
                    <div
                        className="flex rounded-lg p-0.5 self-start"
                        style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                        role="radiogroup"
                    >
                        {MODES.map((m) => (
                            <button
                                key={m}
                                type="button"
                                role="radio"
                                aria-checked={mode === m}
                                data-relocate-mode={m}
                                disabled={m === 'mirror' && !!noMirror}
                                title={m === 'mirror' ? noMirrorText || t('relocate.mirrorHint') : undefined}
                                onClick={() => setMode(m)}
                                className="px-3 py-1 text-xs rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                style={{
                                    background: mode === m ? 'var(--accent)' : 'transparent',
                                    color: mode === m ? '#fff' : 'var(--text-primary)',
                                }}
                            >
                                {modeText(m)}
                            </button>
                        ))}
                    </div>
                    {(noMirrorText || mode === 'mirror') && (
                        <p
                            className="text-[11px]"
                            style={{ color: 'var(--text-secondary)' }}
                            data-relocate-mirror-note=""
                        >
                            {noMirrorText || t('relocate.mirrorHint')}
                        </p>
                    )}
                    <div
                        className="flex items-center gap-1.5 rounded-lg px-2 h-8"
                        style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                    >
                        <Search size={13} style={{ color: 'var(--text-secondary)' }} />
                        <input
                            autoFocus
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={t('relocate.search')}
                            className="flex-1 min-w-0 bg-transparent text-xs focus:outline-none"
                            style={{ color: 'var(--text-primary)' }}
                            data-relocate-search=""
                        />
                    </div>
                    <div
                        className="flex-1 min-h-[160px] overflow-auto rounded-lg py-1"
                        style={{ border: '1px solid var(--app-border)' }}
                        role="listbox"
                    >
                        {sections.map((s) => (
                            <div key={s.key}>
                                <p
                                    className="px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider truncate"
                                    style={{ color: 'var(--accent)' }}
                                >
                                    {s.head}
                                </p>
                                {s.rows.map(renderRow)}
                            </div>
                        ))}
                        {viewRows.length > 0 && (
                            <div>
                                <p
                                    className="px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider"
                                    style={{ color: 'var(--accent-green)' }}
                                >
                                    {t('wf.menu.popupViews')}
                                </p>
                                {viewRows.map(renderRow)}
                            </div>
                        )}
                        {sections.length === 0 && viewRows.length === 0 && (
                            <p className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                                {t('relocate.noMatch')}
                            </p>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <span
                            className="flex-1 min-w-0 truncate text-[11px]"
                            style={{ color: 'var(--text-secondary)' }}
                            data-relocate-target=""
                        >
                            {selected
                                ? `${t('relocate.target')}: ${selected.path}${selected.kind === 'tab' ? ` (${t('relocate.tabLevel')})` : ''}`
                                : t('relocate.pick')}
                        </span>
                        <button
                            type="button"
                            disabled={!canRun}
                            onClick={() => run()}
                            data-relocate-run=""
                            className="px-3 h-8 text-xs rounded-lg font-medium disabled:opacity-40"
                            style={{ background: 'var(--accent)', color: '#fff' }}
                        >
                            {modeText(mode)}
                        </button>
                    </div>
                </div>
            </ConfigModal>
        </div>
    );
}
