import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, CircleHelp, Loader2, Minus, RefreshCw } from 'lucide-react';
import { useT, type TranslationKey } from '../../i18n';
import { useConfigStore } from '../../store/configStore';
import { useDashboardStore } from '../../store/dashboardStore';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { withSuppressedDirty } from '../../store/persistManager';
import { useEffectiveSettings } from '../../hooks/useEffectiveSettings';
import { useActiveLayoutId } from '../../contexts/ActiveLayoutContext';
import { cachedDeviceCatalog, loadDeviceCatalog, type DeviceCatalog } from '../../hooks/deviceObjects';
import {
    buildRecipeContext,
    recipeText,
    resolveRecipe,
    resolveRoomRecipe,
    type DashboardRecipe,
    type RecipeContext,
    type ResolvedRecipe,
    type SlotResult,
} from '../../utils/dashboardRecipes';
import { buildRecipePage, defsOfWidget, type RecipeGrid, type RecipePage } from '../../utils/recipeWidgets';
import { colsForWidth } from '../../utils/gridColumns';
import { hostsGroupDef } from '../../utils/groupTypes';
import { instantiatePreset, commitPresetGroupDefs } from '../../utils/widgetExportImport';
import type { WidgetConfig } from '../../types';
import recipesJson from '../../data/dashboardRecipes.json';
import { ConfigModal } from './ConfigModal';
import { WidgetFrame } from '../layout/WidgetFrame';

/**
 * "Seiten-Assistent" (#1089): new tabs from dashboard recipes. The user picks recipes
 * (start page, energy, one page per room), sees per slot what was found in ioBroker,
 * settles the ambiguous ones, and gets a live preview of each page in the size the
 * guidelines set. Only new tabs are created; nothing existing is touched.
 */

const RECIPES = recipesJson as unknown as DashboardRecipe[];

/** Room around the screen the scroller and the header take (estimate, as in the editor's guidelines). */
const SCREEN_CHROME_PX = 140;
const SCROLLER_PAD = 32;

interface PageDef {
    key: string;
    recipe: DashboardRecipe;
    resolved: ResolvedRecipe;
}

const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

function StatusIcon({ status }: { status: SlotResult['status'] }) {
    if (status === 'found') return <Check size={14} style={{ color: 'var(--accent-green)' }} />;
    if (status === 'ambiguous') return <CircleHelp size={14} style={{ color: 'var(--accent-yellow)' }} />;
    return <Minus size={14} style={{ color: 'var(--text-secondary)' }} />;
}

export function RecipeAssistDialog({ onClose }: { onClose: () => void }) {
    const t = useT();
    const lang = useConfigStore((s) => s.frontend.language ?? 'de');
    const settings = useEffectiveSettings(useActiveLayoutId());

    // ── objects: shared with the device assistant (hooks/deviceObjects) ──────────
    const [catalog, setCatalog] = useState<DeviceCatalog | null>(() => cachedDeviceCatalog(lang));
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);
    const reload = useCallback(() => {
        setFailed(false);
        setLoading(true);
        loadDeviceCatalog(lang)
            .then((c) => alive.current && setCatalog(c))
            .catch(() => alive.current && setFailed(true))
            .finally(() => alive.current && setLoading(false));
    }, [lang]);
    useEffect(() => {
        if (!catalog) reload();
    }, [catalog, reload]);

    const ctx: RecipeContext | null = useMemo(
        () => (catalog ? buildRecipeContext(catalog.objects, { lang, devices: catalog.devices }) : null),
        [catalog, lang],
    );

    // ── the grid the pages are laid out for ─────────────────────────────────────
    // The width the section's tabs already use (the fluid grid stretches exactly that to the
    // window); a section without widgets: as many columns as the guidelines' screen holds.
    const sectionCols = useDashboardStore((s) => {
        const layout = s.layouts.find((l) => l.id === s.activeLayoutId) ?? s.layouts[0];
        const section = layout?.sections.find((x) => x.id === layout.activeSectionId) ?? layout?.sections[0];
        return (section?.tabs ?? []).reduce(
            (m, tab) => (tab.widgets ?? []).reduce((mm, w) => Math.max(mm, w.gridPos.x + w.gridPos.w), m),
            0,
        );
    });
    const grid: RecipeGrid = useMemo(() => {
        const snapX = settings.gridSnapX ?? 20;
        const rowHeight = settings.gridRowHeight ?? 20;
        const gap = settings.gridGap ?? 10;
        const width = settings.guidelinesEnabled
            ? (settings.guidelinesWidth ?? 1280)
            : settings.fluidDesignWidth || (settings.guidelinesWidth ?? 1280);
        const height = settings.guidelinesHeight ?? 800;
        const cols = sectionCols >= 24 ? sectionCols : colsForWidth(width - SCROLLER_PAD, snapX, gap);
        const rows = Math.max(4, Math.floor((height - SCREEN_CHROME_PX - SCROLLER_PAD + gap) / (rowHeight + gap)));
        return { cols, rows, rowHeight, gap, fontScale: settings.fontScale ?? 1 };
    }, [settings, sectionCols]);

    // ── recipes, rooms, choices ─────────────────────────────────────────────────
    const [chosenRecipes, setChosenRecipes] = useState<Set<string>>(() => new Set(['start']));
    const [roomsOff, setRoomsOff] = useState<Set<string>>(() => new Set());
    const [picks, setPicks] = useState<Record<string, Record<string, string[]>>>({});
    const [slotsOff, setSlotsOff] = useState<Record<string, Set<string>>>({});
    const [activeKey, setActiveKey] = useState('');

    const roomPages = useMemo(() => {
        const rec = RECIPES.find((r) => r.kind === 'room');
        if (!ctx || !rec) return [];
        return resolveRoomRecipe(rec, ctx).map((r) => r.room as string);
    }, [ctx]);

    const pages: PageDef[] = useMemo(() => {
        if (!ctx) return [];
        const out: PageDef[] = [];
        for (const recipe of RECIPES) {
            if (!chosenRecipes.has(recipe.id)) continue;
            if (recipe.kind === 'room') {
                for (const room of roomPages) {
                    if (roomsOff.has(room)) continue;
                    const key = `room:${room}`;
                    out.push({ key, recipe, resolved: resolveRecipe(recipe, ctx, { room, picks: picks[key] }) });
                }
            } else {
                out.push({ key: recipe.id, recipe, resolved: resolveRecipe(recipe, ctx, { picks: picks[recipe.id] }) });
            }
        }
        return out;
    }, [ctx, chosenRecipes, roomPages, roomsOff, picks]);

    const built: Record<string, RecipePage> = useMemo(() => {
        if (!ctx) return {};
        const out: Record<string, RecipePage> = {};
        for (const p of pages)
            out[p.key] = buildRecipePage(p.recipe, p.resolved, ctx, grid, { lang, off: slotsOff[p.key] });
        return out;
    }, [pages, ctx, grid, lang, slotsOff]);

    const active = pages.find((p) => p.key === activeKey) ?? pages[0];
    const activePage = active ? built[active.key] : undefined;

    const toggleRecipe = (id: string) =>
        setChosenRecipes((s) => {
            const n = new Set(s);
            if (n.has(id)) n.delete(id);
            else n.add(id);
            return n;
        });
    const toggleRoom = (room: string) =>
        setRoomsOff((s) => {
            const n = new Set(s);
            if (n.has(room)) n.delete(room);
            else n.add(room);
            return n;
        });
    const toggleSlot = (key: string, slotId: string) =>
        setSlotsOff((all) => {
            const n = new Set(all[key] ?? []);
            if (n.has(slotId)) n.delete(slotId);
            else n.add(slotId);
            return { ...all, [key]: n };
        });
    const pick = (key: string, slotId: string, id: string) =>
        setPicks((all) => ({ ...all, [key]: { ...all[key], [slotId]: [id] } }));

    // ── create the tabs ─────────────────────────────────────────────────────────
    const addTabFromImport = useDashboardStore((s) => s.addTabFromImport);
    const addSectionFromImport = useDashboardStore((s) => s.addSectionFromImport);
    const updateWidgetInLayoutTab = useDashboardStore((s) => s.updateWidgetInLayoutTab);
    const nonEmpty = pages.filter((p) => built[p.key]?.widgets.length);

    /** The page's widgets with fresh ids (group defs committed), and old id → new id. */
    const instantiate = (page: RecipePage) => {
        const idMap: Record<string, string> = {};
        const widgets: WidgetConfig[] = page.widgets.map((w) => {
            const inst = instantiatePreset({
                id: 'recipe',
                name: page.name,
                widget: w,
                groupDefs: defsOfWidget(w, page.groupDefs),
            });
            commitPresetGroupDefs(inst.groupDefs);
            idMap[w.id] = inst.widget.id;
            return { ...inst.widget, gridPos: w.gridPos };
        });
        return { widgets, idMap };
    };

    const create = () => {
        // Single pages: new tabs in the section that is open. Groups (Energie) and the rooms:
        // one NEW section each, its tabs in recipe order. Nothing existing is changed.
        const sections = new Map<string, { title: string; icon?: string; pages: PageDef[] }>();
        for (const p of nonEmpty) {
            if (p.recipe.kind === 'room') {
                const key = `room:${p.recipe.id}`;
                if (!sections.has(key))
                    sections.set(key, { title: t('recipeAssist.roomsSection'), icon: 'House', pages: [] });
                sections.get(key)!.pages.push(p);
            } else if (p.recipe.group) {
                const key = `group:${p.recipe.group.id}`;
                if (!sections.has(key))
                    sections.set(key, {
                        title: recipeText(p.recipe.group.title, lang),
                        icon: p.recipe.group.icon,
                        pages: [],
                    });
                sections.get(key)!.pages.push(p);
            } else {
                addTabFromImport({ name: built[p.key].name, slug: '', widgets: instantiate(built[p.key]).widgets });
            }
        }
        let seq = 0;
        for (const sec of sections.values()) {
            const stamp = Date.now();
            const made = sec.pages.map((p) => {
                const { widgets, idMap } = instantiate(built[p.key]);
                return { p, tabId: `tab-${stamp}-${++seq}`, widgets, idMap };
            });
            addSectionFromImport({
                name: sec.title,
                slug: '',
                icon: sec.icon,
                tabs: made.map((m) => ({ id: m.tabId, name: built[m.p.key].name, slug: '', widgets: m.widgets })),
                activeTabId: made[0].tabId,
            });
            // A tile on the overview opens its detail tab: the ids exist only now.
            const st = useDashboardStore.getState();
            const layout = st.layouts.find((l) => l.id === st.activeLayoutId);
            const sectionId = layout?.activeSectionId;
            if (!layout || !sectionId) continue;
            for (const m of made) {
                for (const [oldId, recipeId] of Object.entries(built[m.p.key].links)) {
                    const target = made.find((x) => x.p.recipe.id === recipeId && x !== m);
                    const widgetId = m.idMap[oldId];
                    const widget = m.widgets.find((w) => w.id === widgetId);
                    if (!target || !widget) continue;
                    updateWidgetInLayoutTab(layout.id, m.tabId, widgetId, {
                        options: {
                            ...widget.options,
                            clickAction: { kind: 'link-tab', layoutId: layout.id, sectionId, tabId: target.tabId },
                        },
                    });
                }
            }
        }
        onClose();
    };

    const skipText = (reason: string) => t(`recipeAssist.skip.${reason}` as TranslationKey);

    return (
        <ConfigModal title={t('recipeAssist.title')} maxWidth={1400} storageKey="aura-recipe-assist" onClose={onClose}>
            <div data-aura-recipe-assist className="flex flex-col" style={{ minHeight: 0, height: '100%' }}>
                {!ctx ? (
                    <div
                        className="flex flex-col items-center justify-center gap-2 p-10 text-sm"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        {failed ? (
                            <>
                                <AlertTriangle size={18} style={{ color: 'var(--accent-red)' }} />
                                {t('recipeAssist.failed')}
                                <button onClick={reload} className="px-3 py-1 rounded-lg" style={inputStyle}>
                                    {t('deviceAssist.refresh')}
                                </button>
                            </>
                        ) : (
                            <>
                                <Loader2 size={18} className="animate-spin" />
                                {t('deviceAssist.loading')}
                                <span className="text-xs">{t('deviceAssist.loadingHint')}</span>
                            </>
                        )}
                    </div>
                ) : (
                    <div className="flex gap-3 p-3" style={{ minHeight: 0, flex: 1 }}>
                        {/* ── recipes and pages ── */}
                        <div className="flex flex-col gap-2 overflow-y-auto" style={{ width: 230, flexShrink: 0 }}>
                            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                {t('recipeAssist.intro')}
                            </div>
                            {RECIPES.map((r, ri) => (
                                <div
                                    key={r.id}
                                    className="rounded-lg p-2"
                                    style={{ ...inputStyle, marginLeft: r.group ? 12 : 0 }}
                                >
                                    {r.group && RECIPES[ri - 1]?.group?.id !== r.group.id && (
                                        <div
                                            className="text-[11px] font-semibold uppercase mb-1"
                                            style={{ color: 'var(--text-secondary)' }}
                                            data-aura-recipe-group={r.group.id}
                                        >
                                            {t('recipeAssist.groupSection', { name: recipeText(r.group.title, lang) })}
                                        </div>
                                    )}
                                    <label className="flex items-start gap-2 cursor-pointer text-sm font-medium">
                                        <input
                                            type="checkbox"
                                            data-aura-recipe={r.id}
                                            checked={chosenRecipes.has(r.id)}
                                            onChange={() => toggleRecipe(r.id)}
                                            className="mt-0.5"
                                        />
                                        <span>
                                            {recipeText(r.title, lang)}
                                            {r.kind === 'room' && ` (${roomPages.length})`}
                                            <span
                                                className="block text-xs font-normal"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {recipeText(r.description, lang)}
                                            </span>
                                        </span>
                                    </label>
                                    {r.kind === 'room' && chosenRecipes.has(r.id) && (
                                        <div className="mt-1 ml-5 flex flex-col gap-0.5">
                                            {roomPages.map((room) => (
                                                <label
                                                    key={room}
                                                    className="flex items-center gap-2 text-xs cursor-pointer"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={!roomsOff.has(room)}
                                                        onChange={() => toggleRoom(room)}
                                                    />
                                                    {room}
                                                </label>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}
                            <button
                                onClick={reload}
                                disabled={loading}
                                className="flex items-center gap-1 text-xs mt-1 self-start"
                                style={{ color: 'var(--text-secondary)' }}
                                title={t('deviceAssist.refreshHint')}
                            >
                                <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />{' '}
                                {t('deviceAssist.refresh')}
                            </button>
                        </div>

                        {/* ── slots of the active page ── */}
                        <div className="flex flex-col gap-2 overflow-y-auto" style={{ width: 360, flexShrink: 0 }}>
                            <div className="flex flex-wrap gap-1">
                                {pages.map((p) => {
                                    const page = built[p.key];
                                    const on = active?.key === p.key;
                                    return (
                                        <button
                                            key={p.key}
                                            data-aura-recipe-page={p.key}
                                            onClick={() => setActiveKey(p.key)}
                                            className="px-2 py-0.5 rounded-md text-xs"
                                            style={{
                                                ...inputStyle,
                                                background: on ? 'var(--accent)' : 'var(--app-bg)',
                                                color: on ? '#fff' : 'var(--text-primary)',
                                                opacity: page?.widgets.length ? 1 : 0.5,
                                            }}
                                        >
                                            {page?.name ?? p.key}
                                            {p.resolved.summary.ambiguous > 0 && (
                                                <CircleHelp
                                                    size={12}
                                                    className="inline ml-1 -mt-0.5"
                                                    style={{ color: on ? '#fff' : 'var(--accent-yellow)' }}
                                                    aria-label={t('recipeAssist.pageAmbiguous')}
                                                >
                                                    <title>{t('recipeAssist.pageAmbiguous')}</title>
                                                </CircleHelp>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                            {active &&
                                active.recipe.sections.map((sec) => {
                                    const res = active.resolved.sections.find((s) => s.sectionId === sec.id);
                                    const visible = sec.slots.filter((slot) => {
                                        const r = res?.slots.find((s) => s.slotId === slot.id);
                                        return active.recipe.kind !== 'room' || (r && r.status !== 'missing');
                                    });
                                    if (!visible.length) return null;
                                    return (
                                        <div key={sec.id} className="rounded-lg p-2" style={inputStyle}>
                                            <div className="text-xs font-semibold mb-1">
                                                {recipeText(sec.title, lang)}
                                            </div>
                                            {visible.map((slot) => {
                                                const r = res?.slots.find((s) => s.slotId === slot.id);
                                                if (!r) return null;
                                                const off = slotsOff[active.key]?.has(slot.id) ?? false;
                                                const skip = activePage?.skipped.find((s) => s.slotId === slot.id);
                                                const single = !slot.many && r.candidates.length > 1;
                                                return (
                                                    <div
                                                        key={slot.id}
                                                        data-aura-recipe-slot={slot.id}
                                                        className="py-1 text-xs"
                                                        style={{ borderTop: '1px solid var(--app-border)' }}
                                                    >
                                                        <label className="flex items-center gap-2 cursor-pointer">
                                                            <input
                                                                type="checkbox"
                                                                checked={!off && r.status !== 'missing'}
                                                                disabled={r.status === 'missing'}
                                                                onChange={() => toggleSlot(active.key, slot.id)}
                                                            />
                                                            <StatusIcon status={r.status} />
                                                            <span className="font-medium">
                                                                {recipeText(slot.label, lang)}
                                                            </span>
                                                            <span
                                                                className="ml-auto"
                                                                style={{ color: 'var(--text-secondary)' }}
                                                            >
                                                                {r.status === 'missing'
                                                                    ? t('recipeAssist.missing')
                                                                    : slot.many
                                                                      ? t('recipeAssist.count', { n: r.chosen.length })
                                                                      : ''}
                                                            </span>
                                                        </label>
                                                        {single && !off && (
                                                            <select
                                                                value={r.chosen[0] ?? ''}
                                                                onChange={(e) =>
                                                                    pick(active.key, slot.id, e.target.value)
                                                                }
                                                                className="mt-1 w-full rounded px-1 py-0.5 text-xs"
                                                                style={inputStyle}
                                                                title={r.chosen[0]}
                                                            >
                                                                {r.candidates.map((c) => (
                                                                    <option key={c.id} value={c.id}>
                                                                        {c.name} — {c.id}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        )}
                                                        {!slot.many && r.candidates.length === 1 && !off && (
                                                            <div
                                                                className="mt-0.5 ml-6 truncate"
                                                                style={{ color: 'var(--text-secondary)' }}
                                                                title={r.chosen[0]}
                                                            >
                                                                {r.candidates[0].name}
                                                            </div>
                                                        )}
                                                        {r.status === 'ambiguous' && !off && (
                                                            <div
                                                                className="mt-0.5"
                                                                style={{ color: 'var(--accent-yellow)' }}
                                                            >
                                                                {t('recipeAssist.ambiguous')}
                                                            </div>
                                                        )}
                                                        {r.warnings.includes('not-logged') && !off && (
                                                            <div
                                                                className="mt-0.5"
                                                                style={{ color: 'var(--accent-yellow)' }}
                                                            >
                                                                {t('recipeAssist.notLogged')}
                                                            </div>
                                                        )}
                                                        {skip && !off && (
                                                            <div
                                                                className="mt-0.5"
                                                                style={{ color: 'var(--text-secondary)' }}
                                                            >
                                                                {skipText(skip.reason)}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    );
                                })}
                        </div>

                        {/* ── preview ── */}
                        <div className="flex flex-col gap-1" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
                            <div className="text-xs flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                                {t('recipeAssist.preview', { cols: grid.cols, rows: grid.rows })}
                                {activePage?.overflow && (
                                    <span style={{ color: 'var(--accent-yellow)' }}>
                                        {t('recipeAssist.overflow', { rows: activePage.rowsUsed })}
                                    </span>
                                )}
                            </div>
                            <div className="overflow-auto rounded-lg" style={{ ...inputStyle, flex: 1, minHeight: 0 }}>
                                {activePage && <RecipePagePreview page={activePage} grid={grid} />}
                            </div>
                        </div>
                    </div>
                )}

                <div className="flex items-center gap-2 px-3 py-2" style={{ borderTop: '1px solid var(--app-border)' }}>
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('recipeAssist.onlyNew')}
                    </span>
                    <div className="flex-1" />
                    <button onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm" style={inputStyle}>
                        {t('common.cancel')}
                    </button>
                    <button
                        data-aura-recipe-create
                        onClick={create}
                        disabled={!nonEmpty.length}
                        className="px-3 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-40"
                        style={{ background: 'var(--accent)' }}
                    >
                        {t('recipeAssist.create', { n: nonEmpty.length })}
                    </button>
                </div>
            </div>
        </ConfigModal>
    );
}

const NOOP = () => {};
let previewSeq = 0;

/**
 * The page as it will look: every widget live, at its grid position, scaled to the room the
 * dialog has. The dashed line marks the bottom of the guidelines' screen. Group children
 * live in groupDefsStore under ids of the preview's own (as in DeviceAssistPreview).
 */
function RecipePagePreview({ page, grid }: { page: RecipePage; grid: RecipeGrid }) {
    const settings = useEffectiveSettings(useActiveLayoutId());
    const colW = settings.gridSnapX ?? 20;
    const { rowHeight, gap } = grid;
    const [prefix] = useState(() => `recipe-preview-${++previewSeq}`);

    const key = JSON.stringify(page);
    const config = useMemo(() => {
        const map: Record<string, string> = {};
        Object.keys(page.groupDefs).forEach((id, i) => (map[id] = `${prefix}-def-${i}`));
        const remap = (w: WidgetConfig, id: string): WidgetConfig =>
            hostsGroupDef(w)
                ? { ...w, id, options: { ...w.options, defId: map[w.options.defId as string] } }
                : { ...w, id };
        const defs: Record<string, WidgetConfig[]> = {};
        for (const [id, children] of Object.entries(page.groupDefs))
            defs[map[id]] = children.map((c, i) => remap(c, `${prefix}-${id}-${i}`));
        return { widgets: page.widgets.map((w) => remap(w, `${prefix}-${w.id}`)), defs };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, prefix]);

    useEffect(() => {
        const ids = Object.keys(config.defs);
        withSuppressedDirty(() => {
            const { setDef } = useGroupDefsStore.getState();
            for (const id of ids) setDef(id, config.defs[id]);
        });
        return () =>
            withSuppressedDirty(() => {
                const { removeDef } = useGroupDefsStore.getState();
                for (const id of ids) removeDef(id);
            });
    }, [config]);

    const [avail, setAvail] = useState(0);
    const ro = useRef<ResizeObserver | null>(null);
    const boxRef = useCallback((el: HTMLDivElement | null) => {
        ro.current?.disconnect();
        if (!el) return;
        setAvail(el.clientWidth);
        ro.current = new ResizeObserver(([e]) => setAvail(Math.floor(e.contentRect.width)));
        ro.current.observe(el);
    }, []);
    const inertRef = useCallback((el: HTMLDivElement | null) => el?.setAttribute('inert', ''), []);

    const width = grid.cols * (colW + gap) + gap;
    const rows = Math.max(page.rowsUsed, grid.rows);
    const height = rows * (rowHeight + gap) + gap;
    const scale = avail > 0 ? Math.min(1, avail / width) : 1;
    const px = (cells: number, unit: number) => cells * (unit + gap);

    return (
        <div ref={boxRef} style={{ width: '100%' }}>
            <div style={{ width: width * scale, height: height * scale, overflow: 'hidden' }}>
                <div
                    ref={inertRef}
                    aria-hidden
                    data-aura-recipe-preview
                    style={{
                        position: 'relative',
                        width,
                        height,
                        transform: scale < 1 ? `scale(${scale})` : undefined,
                        transformOrigin: 'top left',
                        pointerEvents: 'none',
                        userSelect: 'none',
                    }}
                >
                    {grid.rows > 0 && (
                        <div
                            style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                top: px(grid.rows, rowHeight) + gap / 2,
                                borderTop: '2px dashed var(--accent-red)',
                                opacity: 0.6,
                                zIndex: 5,
                            }}
                        />
                    )}
                    {config.widgets.map((w) => (
                        <div
                            key={w.id}
                            style={{
                                position: 'absolute',
                                left: gap + px(w.gridPos.x, colW),
                                top: gap + px(w.gridPos.y, rowHeight),
                                width: px(w.gridPos.w, colW) - gap,
                                height: px(w.gridPos.h, rowHeight) - gap,
                                overflow: 'hidden',
                            }}
                        >
                            <WidgetFrame config={w} editMode={false} onRemove={NOOP} onConfigChange={NOOP} />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}
