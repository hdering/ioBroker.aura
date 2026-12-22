import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
    AlertTriangle,
    BatteryLow,
    CloudSun,
    Cctv,
    DoorOpen,
    Droplets,
    FileCode,
    Flame,
    Gauge,
    House,
    LayoutGrid,
    MessageSquare,
    Network,
    PiggyBank,
    Puzzle,
    ScrollText,
    Server,
    Shield,
    Siren,
    Zap,
    type LucideIcon,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    CircleHelp,
    Database,
    Loader2,
    RefreshCw,
    Search,
} from 'lucide-react';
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
    searchHints,
    type DashboardRecipe,
    type RecipeSlot,
    type SearchHint,
    type RecipeContext,
    type ResolvedRecipe,
    type SlotResult,
} from '../../utils/dashboardRecipes';
import { DEFAULT_ROOM_LAYOUT, ROOM_LAYOUTS, roomRecipeFor, type RoomLayout } from '../../utils/roomEnums';
import { buildRecipePage, defsOfWidget, type RecipeGrid, type RecipePage } from '../../utils/recipeWidgets';
import { colsForWidth } from '../../utils/gridColumns';
import { hostsGroupDef } from '../../utils/groupTypes';
import { instantiatePreset, commitPresetGroupDefs } from '../../utils/widgetExportImport';
import type { WidgetConfig } from '../../types';
import recipesJson from '../../data/dashboardRecipes.json';
import { loadRecipes, readSeenRecipes, recipeNews, type RecipeSourceResult } from '../../utils/recipeSource';
import { useRecipeNewsStore } from '../../store/recipeNewsStore';
import { ConfigModal } from './ConfigModal';
import { WidgetFrame } from '../layout/WidgetFrame';
import { RecipeWizardPanel, visibleSteps } from './RecipeWizard';
import { DatapointPicker } from './DatapointPicker';
import { PreviewWidgetsContext } from '../../contexts/PreviewWidgetsContext';
import { AssistCard, AssistHeader, StatusPill } from './AssistUi';

/**
 * "Seiten-Assistent" (#1089): new tabs from dashboard recipes. The user picks recipes
 * (start page, energy, one page per room), sees per slot what was found in ioBroker,
 * settles the ambiguous ones, and gets a live preview of each page in the size the
 * guidelines set. Only new tabs are created; nothing existing is touched.
 */

/** The recipes shipped with this build: the fallback, and what shows until the published copy is in. */
const BUNDLED = (recipesJson as unknown as DashboardRecipe[]).filter((r) => !r.hidden);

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

/** Where a state comes from, in short (`evcc.0`): tells apart candidates with the same name. */
const sourceOf = (id: string) => id.split('.').slice(0, 2).join('.');

/** Option text for a candidate: its name, and its source only where the name alone is ambiguous. */
function candidateLabels(cands: SlotResult['candidates']): Record<string, string> {
    const count = new Map<string, number>();
    for (const c of cands) count.set(c.name, (count.get(c.name) ?? 0) + 1);
    const out: Record<string, string> = {};
    for (const c of cands) {
        const unit = c.unit ? ` (${c.unit})` : '';
        out[c.id] = (count.get(c.name) ?? 0) > 1 ? `${c.name}${unit} · ${sourceOf(c.id)}` : `${c.name}${unit}`;
    }
    return out;
}

/** At most this many missing datapoints are named per adapter, the rest as "+n". */
const MAX_STATES = 3;

/** One line per hint: what was looked for, and for an adapter whether it is there at all. */
function searchLines(hints: SearchHint[], t: ReturnType<typeof useT>): string[] {
    const part = (type: string) => t(`deviceAssist.part.${type}` as TranslationKey);
    return hints.map((h) => {
        switch (h.kind) {
            case 'adapter': {
                if (!h.instances.length) return t('recipeAssist.looked.adapterNone', { name: h.adapter });
                const shown = h.states.slice(0, MAX_STATES).join(', ');
                const more = h.states.length > MAX_STATES ? ` +${h.states.length - MAX_STATES}` : '';
                return t('recipeAssist.looked.adapterStates', {
                    name: h.adapter,
                    instances: h.instances.join(', '),
                    states: shown + more,
                });
            }
            case 'device':
                return t(h.outdoor ? 'recipeAssist.looked.devicesOutdoor' : 'recipeAssist.looked.devices', {
                    types: [...new Set(h.types.map(part))].join(', '),
                });
            case 'meter':
                return t('recipeAssist.looked.meter', {
                    what: h.flow
                        ? `${t(`recipeAssist.looked.medium.${h.medium}` as TranslationKey)} (${t(`recipeAssist.looked.flow.${h.flow}` as TranslationKey)})`
                        : t(`recipeAssist.looked.medium.${h.medium}` as TranslationKey),
                });
            case 'power':
                return t('recipeAssist.looked.power', {
                    what: t(`recipeAssist.looked.source.${h.source}` as TranslationKey),
                });
            case 'presence':
                return t('recipeAssist.looked.presence');
        }
    });
}

/**
 * What a slot expects, in one short sentence under its name: the recipe's own `hint`, else
 * built from its needs — a power value with its signs, a counter and what AURA computes from
 * it, the kind of device, the adapter.
 */
function slotExpectation(slot: RecipeSlot, t: ReturnType<typeof useT>, lang: string): string {
    if (slot.hint) return recipeText(slot.hint, lang);
    const part = (type: string) => t(`deviceAssist.part.${type}` as TranslationKey);
    const needs = Array.isArray(slot.need) ? slot.need : [slot.need];
    const texts = needs.flatMap((n): string[] => {
        switch (n.kind) {
            case 'power':
                return [t(`recipeAssist.expect.power.${n.source}` as TranslationKey)];
            case 'meter': {
                const medium = t(`recipeAssist.looked.medium.${n.medium}` as TranslationKey);
                const what = n.flow
                    ? `${medium} (${t(`recipeAssist.looked.flow.${n.flow}` as TranslationKey)})`
                    : medium;
                const d = slot.derive ? (slot.derive === 'rate' ? 'rate' : slot.derive.slice(6)) : 'none';
                return [
                    t('recipeAssist.expect.meter', {
                        what,
                        derive: t(`recipeAssist.expect.derive.${d}` as TranslationKey),
                    }),
                ];
            }
            case 'device': {
                const types = [...new Set(n.types.map(part))].join(', ');
                const key = n.where === 'outdoor' ? 'devicesOutdoor' : slot.many ? 'devicesMany' : 'devices';
                return [t(`recipeAssist.expect.${key}` as TranslationKey, { types })];
            }
            case 'adapter': {
                // Several adapters that would do (weather services): one sentence naming them all.
                const state = n.state ?? slot.state;
                const name = n.adapters.join(', ');
                return [
                    state
                        ? t('recipeAssist.expect.adapterState', { name, state })
                        : t('recipeAssist.expect.adapter', { name }),
                ];
            }
            case 'presence':
                return [t('recipeAssist.expect.presence')];
            default:
                return [];
        }
    });
    return [...new Set(texts)].join(t('recipeAssist.expect.or'));
}

/** "Searched for: …" under what was not found, so an empty result does not look like a broken dialog. */
function SearchedFor({ slots, ctx, title }: { slots: RecipeSlot[]; ctx: RecipeContext; title?: string }) {
    const t = useT();
    const lines = searchLines(searchHints(slots, ctx), t);
    if (!lines.length) return null;
    return (
        <div className="flex flex-col gap-0.5" data-aura-recipe-searched>
            <span>{title ?? t('recipeAssist.looked.title')}</span>
            {lines.map((l) => (
                <span key={l} className="pl-2" style={{ opacity: 0.85 }}>
                    · {l}
                </span>
            ))}
        </div>
    );
}

/**
 * One place of the page, on one line: switch, label, and on the right what fills it — the
 * device's name, a choice where several match, or how many for a list. Hints sit behind
 * small icons; datapoint ids only in tooltips.
 */
function SlotRow({
    slotId,
    label,
    expect,
    many,
    result: r,
    off,
    skip,
    first,
    onToggle,
    onPick,
    onPickOther,
}: {
    slotId: string;
    label: string;
    /** What the slot expects, one short sentence. */
    expect?: string;
    many: boolean;
    result: SlotResult;
    off: boolean;
    skip?: string;
    first: boolean;
    onToggle: () => void;
    onPick: (id: string) => void;
    /** Pick any datapoint instead of the candidates. */
    onPickOther?: () => void;
}) {
    const t = useT();
    const choose = !many && r.candidates.length > 1;
    const labels = useMemo(() => candidateLabels(r.candidates), [r.candidates]);
    const chosen = r.candidates.find((c) => c.id === r.chosen[0]);
    const dim = off || !!skip;
    const hint = (text: string) => (
        <AlertTriangle size={13} className="shrink-0" style={{ color: 'var(--accent-yellow)' }} aria-label={text}>
            <title>{text}</title>
        </AlertTriangle>
    );
    return (
        <div
            data-aura-recipe-slot={slotId}
            className="flex items-center gap-3 px-3 py-1.5 text-xs"
            style={{ minHeight: 46, borderTop: first ? undefined : '1px solid var(--app-border)' }}
        >
            <input
                type="checkbox"
                checked={!off}
                onChange={onToggle}
                className="shrink-0"
                style={{ accentColor: 'var(--accent)', width: 15, height: 15 }}
            />
            <div
                className="min-w-0 flex flex-col cursor-pointer"
                style={{ opacity: dim ? 0.5 : 1, flex: choose && !off && !skip ? '0 0 34%' : '1 1 auto' }}
                onClick={onToggle}
            >
                <span className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                    {label}
                </span>
                {!off && skip && (
                    <span
                        className="text-[11px] truncate"
                        style={{ color: 'var(--text-secondary)' }}
                        title={t(`recipeAssist.skip.${skip}` as TranslationKey)}
                    >
                        {t('recipeAssist.skipped')} · {t(`recipeAssist.skip.${skip}` as TranslationKey)}
                    </span>
                )}
                {!off && !skip && !choose && (
                    <span
                        className="text-[11px] truncate"
                        style={{ color: 'var(--text-secondary)' }}
                        title={many ? r.chosen.join('\n') : r.chosen[0]}
                    >
                        {many ? t('recipeAssist.count', { n: r.chosen.length }) : (chosen?.name ?? '')}
                    </span>
                )}
                {expect && (
                    <span
                        className="text-[11px] leading-snug"
                        style={{ color: 'var(--text-secondary)', opacity: 0.8 }}
                        data-aura-recipe-slot-expect
                    >
                        {expect}
                    </span>
                )}
            </div>
            {!off && !skip && choose && (
                <select
                    value={r.chosen[0] ?? ''}
                    onChange={(e) => onPick(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-xs"
                    style={{
                        ...inputStyle,
                        borderColor: r.status === 'ambiguous' ? 'var(--accent-yellow)' : 'var(--app-border)',
                    }}
                    title={r.chosen[0]}
                >
                    {r.candidates.map((c) => (
                        <option key={c.id} value={c.id} title={c.id}>
                            {labels[c.id]}
                        </option>
                    ))}
                </select>
            )}
            {!off && !skip && r.warnings.includes('not-logged') && hint(t('recipeAssist.notLogged'))}
            {!off && !skip && (
                <StatusPill
                    tone={r.status === 'ambiguous' ? 'warn' : 'ok'}
                    text={r.status === 'ambiguous' ? t('recipeAssist.pillCheck') : t('recipeAssist.pillFound')}
                    title={r.status === 'ambiguous' ? t('recipeAssist.ambiguous') : undefined}
                />
            )}
            {!off && onPickOther ? (
                <button
                    type="button"
                    onClick={onPickOther}
                    title={t('recipeWizard.otherDp')}
                    data-aura-recipe-slot-pick={slotId}
                    className="shrink-0 flex items-center justify-center rounded-lg"
                    style={{
                        width: 28,
                        height: 28,
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--app-border)',
                    }}
                >
                    <Database size={13} />
                </button>
            ) : (
                <span className="shrink-0" style={{ width: 28 }} />
            )}
        </div>
    );
}

/** Step 2: the open page — symbol, where it stands, its name, and what was found. */
function PageHeader({
    icon: Icon,
    over,
    name,
    summary,
    wizard,
    pills,
    extra,
}: {
    icon: LucideIcon;
    over: string;
    name: string;
    summary: Record<'found' | 'ambiguous' | 'missing', number>;
    wizard: boolean;
    /** Shown before the pills (a room page's layout choice). */
    extra?: ReactNode;
    /** Replaces the found/check/missing pills (the preview shows its own). */
    pills?: ReactNode;
}) {
    const t = useT();
    return (
        <AssistHeader
            icon={Icon}
            over={over}
            name={name}
            data-aura-recipe-page-title
            right={
                <>
                    {extra}
                    {pills ??
                        (!wizard && (
                            <>
                                {summary.found > 0 && (
                                    <StatusPill tone="ok" text={t('recipeAssist.sumFound', { n: summary.found })} />
                                )}
                                {summary.ambiguous > 0 && (
                                    <StatusPill
                                        tone="warn"
                                        text={t('recipeAssist.sumCheck', { n: summary.ambiguous })}
                                    />
                                )}
                                {summary.missing > 0 && (
                                    <StatusPill
                                        tone="miss"
                                        text={t('recipeAssist.sumMissing', { n: summary.missing })}
                                    />
                                )}
                            </>
                        ))}
                </>
            }
        />
    );
}

/** A room page's layout: one button per RoomLayout, the chosen one filled. */
function RoomLayoutPicker({ value, onChange }: { value: RoomLayout; onChange: (l: RoomLayout) => void }) {
    const t = useT();
    return (
        <div
            className="flex items-center rounded-lg overflow-hidden text-xs"
            style={{ border: '1px solid var(--app-border)' }}
            data-aura-room-layout={value}
        >
            {ROOM_LAYOUTS.map((l) => (
                <button
                    key={l}
                    type="button"
                    className="px-2.5 py-1"
                    title={t(`recipeAssist.roomLayoutHint.${l}`)}
                    data-aura-room-layout-btn={l}
                    onClick={() => onChange(l)}
                    style={{
                        background: l === value ? 'var(--accent)' : 'transparent',
                        color: l === value ? '#fff' : 'var(--text-primary)',
                    }}
                >
                    {t(`recipeAssist.roomLayout.${l}`)}
                </button>
            ))}
        </div>
    );
}

/** Slots whose datapoints can be swapped for any other (not a clock or an overview that finds its own). */
function pickable(slot: RecipeSlot): boolean {
    const needs = Array.isArray(slot.need) ? slot.need : [slot.need];
    return needs.some((n) => n.kind === 'meter' || n.kind === 'power' || n.kind === 'device');
}

/** A checkbox that can show "some" (indeterminate). */
function TriCheck({
    on,
    some,
    onChange,
    ...rest
}: {
    on: boolean;
    some: boolean;
    onChange: () => void;
    [k: string]: unknown;
}) {
    const ref = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (ref.current) ref.current.indeterminate = some && !on;
    }, [on, some]);
    return <input ref={ref} type="checkbox" checked={on} onChange={onChange} className="shrink-0" {...rest} />;
}

/** „Neu“ / „Geändert“ beside a recipe published since the assistant was last opened. */
function FreshTag({ kind }: { kind: 'new' | 'changed' }) {
    const t = useT();
    return (
        <span
            data-aura-recipe-fresh={kind}
            className="shrink-0 px-1 rounded text-[10px] font-semibold leading-4"
            style={{
                background: 'color-mix(in srgb, var(--accent) 18%, transparent)',
                color: 'var(--accent)',
            }}
        >
            {t(kind === 'new' ? 'recipeAssist.freshNew' : 'recipeAssist.freshChanged')}
        </span>
    );
}

/** A small accent dot: something in here is new (seen also while the group is collapsed). */
function FreshDot() {
    return <span className="shrink-0 w-1.5 h-1.5 rounded-full" style={{ background: 'var(--accent)' }} />;
}

interface PickerGroup {
    key: string;
    title: string;
    /** Where the pages go: the open section, or a new one. */
    note: string;
    items: {
        id: string;
        title: string;
        hint?: string;
        fresh?: 'new' | 'changed';
        on: boolean;
        toggle: () => void;
        attrs: Record<string, string>;
    }[];
    /** Set when the group stands for one recipe (the rooms) and that one is new or changed. */
    fresh?: 'new' | 'changed';
    /** The group's own switch: all on / all off. */
    toggleAll: () => void;
    attrs: Record<string, string>;
}

/** Symbols of the templates and their groups in step 1 (a template without one gets a grid). */
const RECIPE_ICON: Record<string, LucideIcon> = {
    start: House,
    weather: CloudSun,
    energy: Gauge,
    electricity: Zap,
    gas: Flame,
    water: Droplets,
    payback: PiggyBank,
    openings: DoorOpen,
    alarms: Siren,
    cameras: Cctv,
    adapters: Puzzle,
    scripts: FileCode,
    logs: ScrollText,
    messages: MessageSquare,
    batteries: BatteryLow,
    network: Network,
};
const GROUP_ICON: Record<string, LucideIcon> = {
    single: LayoutGrid,
    'group:energy': Zap,
    'group:security': Shield,
    'group:system': Server,
    rooms: House,
};
type Phase = 'choose' | 'points' | 'preview';
const PHASES: Phase[] = ['choose', 'points', 'preview'];

/** The assistant's three steps on top; done and reachable ones can be clicked. */
function PhaseBar({ phase, canGo, onGo }: { phase: Phase; canGo: (p: Phase) => boolean; onGo: (p: Phase) => void }) {
    const t = useT();
    const at = PHASES.indexOf(phase);
    return (
        <div
            className="flex items-center gap-2 px-3 py-2"
            style={{ borderBottom: '1px solid var(--app-border)' }}
            data-aura-recipe-phasebar
        >
            {PHASES.map((p, i) => {
                const active = p === phase;
                const done = i < at;
                return (
                    <div key={p} className="flex items-center gap-2">
                        {i > 0 && <span style={{ width: 24, height: 1, background: 'var(--app-border)' }} />}
                        <button
                            type="button"
                            disabled={!canGo(p)}
                            onClick={() => onGo(p)}
                            data-aura-recipe-phase-btn={p}
                            data-active={active ? 'true' : 'false'}
                            className="flex items-center gap-1.5 text-xs disabled:opacity-40"
                            style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                        >
                            <span
                                className="flex items-center justify-center rounded-full text-[10px] font-semibold"
                                style={{
                                    width: 20,
                                    height: 20,
                                    background: active
                                        ? 'var(--accent)'
                                        : done
                                          ? 'var(--accent-green, #22c55e)'
                                          : 'var(--app-bg)',
                                    color: active || done ? '#fff' : 'var(--text-secondary)',
                                    border: '1px solid var(--app-border)',
                                }}
                            >
                                {done ? <Check size={11} /> : i + 1}
                            </span>
                            <span className={active ? 'font-semibold' : ''}>{t(`recipeAssist.phase.${p}`)}</span>
                        </button>
                    </div>
                );
            })}
        </div>
    );
}

/**
 * The recipes, one line each, in collapsible groups by the section the pages land in
 * (single pages, „Energie“, „Sicherheit“, the rooms). Descriptions are tooltips, a search
 * narrows the list: it stays short however many recipes there will be.
 */
function RecipePicker({
    wide,
    recipes,
    lang,
    chosen,
    setChosen,
    rooms,
    roomsOff,
    setRoomsOff,
    loading,
    reload,
    fresh,
}: {
    /** Step 1 of the assistant: the whole width, descriptions shown under each template. */
    wide?: boolean;
    fresh: Map<string, 'new' | 'changed'>;
    recipes: DashboardRecipe[];
    lang: string;
    chosen: Set<string>;
    setChosen: (fn: (s: Set<string>) => Set<string>) => void;
    rooms: string[];
    roomsOff: Set<string>;
    setRoomsOff: (fn: (s: Set<string>) => Set<string>) => void;
    loading: boolean;
    reload: () => void;
}) {
    const t = useT();
    const [query, setQuery] = useState('');
    const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(['rooms']));

    const groups: PickerGroup[] = useMemo(() => {
        const setRecipe = (id: string, on: boolean) =>
            setChosen((s) => {
                const n = new Set(s);
                if (on) n.add(id);
                else n.delete(id);
                return n;
            });
        const out: PickerGroup[] = [];
        const byKey = new Map<string, PickerGroup>();
        for (const r of recipes) {
            if (r.kind === 'room') {
                const roomOn = (room: string) => chosen.has(r.id) && !roomsOff.has(room);
                const anyOn = rooms.some(roomOn);
                out.push({
                    key: 'rooms',
                    title: recipeText(r.title, lang),
                    note: t('recipeAssist.noteRooms'),
                    fresh: fresh.get(r.id),
                    attrs: { 'data-aura-recipe': r.id },
                    toggleAll: () => {
                        setRoomsOff(() => new Set());
                        setRecipe(r.id, !anyOn);
                    },
                    items: rooms.map((room) => ({
                        id: room,
                        title: room,
                        on: roomOn(room),
                        attrs: { 'data-aura-recipe-room': room },
                        toggle: () => {
                            if (!chosen.has(r.id)) {
                                // First room picked while the rooms are off: just this one.
                                setRoomsOff(() => new Set(rooms.filter((x) => x !== room)));
                                setRecipe(r.id, true);
                                return;
                            }
                            setRoomsOff((s) => {
                                const n = new Set(s);
                                if (n.has(room)) n.delete(room);
                                else n.add(room);
                                return n;
                            });
                        },
                    })),
                });
                continue;
            }
            const key = r.group ? `group:${r.group.id}` : 'single';
            let g = byKey.get(key);
            if (!g) {
                g = {
                    key,
                    title: r.group ? recipeText(r.group.title, lang) : t('recipeAssist.singlePages'),
                    note: r.group ? t('recipeAssist.noteNewSection') : t('recipeAssist.noteOpenSection'),
                    attrs: r.group ? { 'data-aura-recipe-group': r.group.id } : {},
                    items: [],
                    toggleAll: () => {
                        const items = byKey.get(key)?.items ?? [];
                        const all = items.every((x) => x.on);
                        for (const x of items) if (x.on === all) x.toggle();
                    },
                };
                byKey.set(key, g);
                out.push(g);
            }
            g.items.push({
                id: r.id,
                title: recipeText(r.title, lang),
                hint: recipeText(r.description, lang),
                fresh: fresh.get(r.id),
                on: chosen.has(r.id),
                attrs: { 'data-aura-recipe': r.id },
                toggle: () => setRecipe(r.id, !chosen.has(r.id)),
            });
        }
        return out;
    }, [recipes, chosen, rooms, roomsOff, lang, t, setChosen, setRoomsOff, fresh]);

    const q = query.trim().toLowerCase();
    const match = (x: { title: string; hint?: string }) =>
        !q || x.title.toLowerCase().includes(q) || (x.hint ?? '').toLowerCase().includes(q);

    if (wide) {
        const totalOn = groups.reduce((a, g) => a + g.items.filter((i) => i.on).length, 0);
        return (
            <div className="w-full flex flex-col gap-6 pb-2" data-aura-recipe-cards>
                <div className="flex items-end gap-4 flex-wrap">
                    <div className="flex-1 min-w-[260px]">
                        <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {t('recipeAssist.chooseTitle')}
                        </h2>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('recipeAssist.intro')}
                        </p>
                    </div>
                    <label
                        className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs"
                        style={{ ...inputStyle, width: 240 }}
                    >
                        <Search size={13} style={{ color: 'var(--text-secondary)' }} />
                        <input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={t('recipeAssist.search')}
                            className="flex-1 min-w-0 bg-transparent outline-none"
                            data-aura-recipe-search
                        />
                    </label>
                </div>

                {groups.map((g) => {
                    const groupHit = match({ title: g.title });
                    const items = groupHit ? g.items : g.items.filter(match);
                    if (!items.length && !groupHit) return null;
                    const n = g.items.filter((i) => i.on).length;
                    const all = n > 0 && n === g.items.length;
                    const GroupIcon = GROUP_ICON[g.key] ?? LayoutGrid;
                    return (
                        <section key={g.key} className="flex flex-col gap-2.5" data-aura-recipe-card-group={g.key}>
                            <div className="flex items-center gap-2.5">
                                <span
                                    className="flex items-center justify-center rounded-lg shrink-0"
                                    style={{
                                        width: 30,
                                        height: 30,
                                        background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                                        color: 'var(--accent)',
                                    }}
                                >
                                    <GroupIcon size={16} />
                                </span>
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                        <span
                                            className="text-sm font-semibold"
                                            style={{ color: 'var(--text-primary)' }}
                                        >
                                            {g.title}
                                        </span>
                                        {g.fresh && <FreshTag kind={g.fresh} />}
                                        {n > 0 && (
                                            <span
                                                className="text-[10px] font-semibold tabular-nums px-1.5 rounded-full"
                                                style={{ background: 'var(--accent)', color: '#fff' }}
                                            >
                                                {n}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                        {g.note}
                                    </div>
                                </div>
                                <div className="flex-1" />
                                {g.items.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={g.toggleAll}
                                        className="text-[11px] px-2 py-1 rounded-lg"
                                        style={{ color: 'var(--accent)' }}
                                        {...g.attrs}
                                        data-aura-recipe-toggle-all={g.key}
                                    >
                                        {all ? t('recipeAssist.selectNone') : t('recipeAssist.selectAll')}
                                    </button>
                                )}
                            </div>

                            {g.key === 'rooms' ? (
                                <div className="flex flex-wrap gap-1.5">
                                    {items.length === 0 && (
                                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                            {t('recipeAssist.noRooms')}
                                        </span>
                                    )}
                                    {items.map((i) => (
                                        <label
                                            key={i.id}
                                            className="flex items-center gap-1.5 pl-2 pr-3 py-1 rounded-full text-xs cursor-pointer transition-colors"
                                            style={{
                                                background: i.on
                                                    ? 'color-mix(in srgb, var(--accent) 12%, var(--app-surface))'
                                                    : 'var(--app-surface)',
                                                border: `1px solid ${i.on ? 'var(--accent)' : 'var(--app-border)'}`,
                                                color: 'var(--text-primary)',
                                            }}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={i.on}
                                                onChange={i.toggle}
                                                style={{ accentColor: 'var(--accent)' }}
                                                {...i.attrs}
                                            />
                                            {i.title}
                                        </label>
                                    ))}
                                </div>
                            ) : (
                                <div
                                    className="grid gap-2.5"
                                    style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))' }}
                                >
                                    {items.map((i) => {
                                        const Icon = RECIPE_ICON[i.id] ?? LayoutGrid;
                                        return (
                                            <label
                                                key={i.id}
                                                className="relative flex items-start gap-3 p-3 rounded-xl cursor-pointer transition-colors"
                                                style={{
                                                    background: i.on
                                                        ? 'color-mix(in srgb, var(--accent) 7%, var(--app-surface))'
                                                        : 'var(--app-surface)',
                                                    border: `1.5px solid ${i.on ? 'var(--accent)' : 'var(--app-border)'}`,
                                                }}
                                                data-aura-recipe-card={i.id}
                                                data-on={i.on ? 'true' : 'false'}
                                            >
                                                <span
                                                    className="flex items-center justify-center rounded-lg shrink-0 transition-colors"
                                                    style={{
                                                        width: 38,
                                                        height: 38,
                                                        background: i.on ? 'var(--accent)' : 'var(--app-bg)',
                                                        color: i.on ? '#fff' : 'var(--text-secondary)',
                                                    }}
                                                >
                                                    <Icon size={19} />
                                                </span>
                                                <span className="min-w-0 flex-1 flex flex-col gap-0.5 pr-5">
                                                    <span className="flex items-center gap-1.5">
                                                        <span
                                                            className="text-sm font-medium truncate"
                                                            style={{ color: 'var(--text-primary)' }}
                                                        >
                                                            {i.title}
                                                        </span>
                                                        {i.fresh && <FreshTag kind={i.fresh} />}
                                                    </span>
                                                    {i.hint && (
                                                        <span
                                                            className="text-[11px] leading-snug"
                                                            style={{
                                                                color: 'var(--text-secondary)',
                                                                display: '-webkit-box',
                                                                WebkitLineClamp: 3,
                                                                WebkitBoxOrient: 'vertical',
                                                                overflow: 'hidden',
                                                            }}
                                                        >
                                                            {i.hint}
                                                        </span>
                                                    )}
                                                </span>
                                                <input
                                                    type="checkbox"
                                                    checked={i.on}
                                                    onChange={i.toggle}
                                                    className="absolute"
                                                    style={{ top: 12, right: 12, accentColor: 'var(--accent)' }}
                                                    {...i.attrs}
                                                />
                                            </label>
                                        );
                                    })}
                                </div>
                            )}
                        </section>
                    );
                })}

                <div className="flex items-center gap-3">
                    <span
                        className="text-xs"
                        style={{ color: 'var(--text-secondary)' }}
                        data-aura-recipe-selected={totalOn}
                    >
                        {t('recipeAssist.selectedN', { n: totalOn })}
                    </span>
                    <button
                        onClick={reload}
                        disabled={loading}
                        className="flex items-center gap-1 text-xs"
                        style={{ color: 'var(--text-secondary)' }}
                        title={t('deviceAssist.refreshHint')}
                    >
                        <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> {t('deviceAssist.refresh')}
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div
            className="flex flex-col gap-2 overflow-y-auto"
            style={wide ? { width: '100%', maxWidth: 760 } : { width: 230, flexShrink: 0 }}
        >
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {t('recipeAssist.intro')}
            </div>
            <label className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs" style={inputStyle}>
                <Search size={12} style={{ color: 'var(--text-secondary)' }} />
                <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('recipeAssist.search')}
                    className="flex-1 min-w-0 bg-transparent outline-none"
                    data-aura-recipe-search
                />
            </label>
            {groups.map((g) => {
                const groupHit = match({ title: g.title });
                const items = groupHit ? g.items : g.items.filter(match);
                if (!items.length && !groupHit) return null;
                const open = !!q || !collapsed.has(g.key);
                const n = g.items.filter((i) => i.on).length;
                return (
                    <div key={g.key} className="rounded-lg" style={inputStyle}>
                        <div className="flex items-center gap-1.5 px-2 py-1.5">
                            <TriCheck
                                on={n > 0 && n === g.items.length}
                                some={n > 0}
                                onChange={g.toggleAll}
                                {...g.attrs}
                            />
                            <button
                                className="flex-1 min-w-0 flex items-center gap-1 text-left"
                                onClick={() =>
                                    setCollapsed((s) => {
                                        const c = new Set(s);
                                        if (c.has(g.key)) c.delete(g.key);
                                        else c.add(g.key);
                                        return c;
                                    })
                                }
                            >
                                <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1 text-sm font-medium">
                                        <span className="truncate">{g.title}</span>
                                        {!g.fresh && g.items.some((i) => i.fresh) && <FreshDot />}
                                        {g.fresh && <FreshTag kind={g.fresh} />}
                                    </span>
                                    <span className="block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                        {g.note}
                                    </span>
                                </span>
                                <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                                    {n}/{g.items.length}
                                </span>
                                {open ? (
                                    <ChevronDown size={14} style={{ color: 'var(--text-secondary)' }} />
                                ) : (
                                    <ChevronRight size={14} style={{ color: 'var(--text-secondary)' }} />
                                )}
                            </button>
                        </div>
                        {open && items.length > 0 && (
                            <div
                                className="flex flex-col pb-1"
                                style={{
                                    borderTop: '1px solid var(--app-border)',
                                    maxHeight: g.key === 'rooms' ? 260 : undefined,
                                    overflowY: 'auto',
                                }}
                            >
                                {items.map((i) => (
                                    <label
                                        key={i.id}
                                        className="flex items-center gap-2 pl-7 pr-2 py-1 text-xs cursor-pointer"
                                        title={i.hint}
                                    >
                                        <input type="checkbox" checked={i.on} onChange={i.toggle} {...i.attrs} />
                                        {wide && i.hint ? (
                                            <span className="min-w-0 flex flex-col">
                                                <span className="flex items-center gap-1">
                                                    <span className="truncate font-medium">{i.title}</span>
                                                    {i.fresh && <FreshTag kind={i.fresh} />}
                                                </span>
                                                <span
                                                    className="text-[11px]"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                >
                                                    {i.hint}
                                                </span>
                                            </span>
                                        ) : (
                                            <>
                                                <span className="truncate">{i.title}</span>
                                                {i.fresh && <FreshTag kind={i.fresh} />}
                                            </>
                                        )}
                                    </label>
                                ))}
                            </div>
                        )}
                    </div>
                );
            })}
            <button
                onClick={reload}
                disabled={loading}
                className="flex items-center gap-1 text-xs mt-1 self-start"
                style={{ color: 'var(--text-secondary)' }}
                title={t('deviceAssist.refreshHint')}
            >
                <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> {t('deviceAssist.refresh')}
            </button>
        </div>
    );
}

/**
 * The pages that will be made, as a list grouped like the sections they land in. It keeps
 * its own scroll, so two dozen rooms do not push the places of the open page away.
 */
function PageList({
    pages,
    built,
    activeKey,
    lang,
    onPick,
    open,
}: {
    pages: PageDef[];
    built: Record<string, RecipePage>;
    activeKey?: string;
    lang: string;
    onPick: (key: string) => void;
    open?: (p: PageDef) => number;
}) {
    const t = useT();
    const groups: { key: string; title: string; pages: PageDef[] }[] = [];
    for (const p of pages) {
        const key = p.recipe.kind === 'room' ? 'rooms' : p.recipe.group ? `group:${p.recipe.group.id}` : 'single';
        let g = groups.find((x) => x.key === key);
        if (!g) {
            const title =
                key === 'rooms'
                    ? recipeText(p.recipe.title, lang)
                    : p.recipe.group
                      ? recipeText(p.recipe.group.title, lang)
                      : t('recipeAssist.singlePages');
            g = { key, title, pages: [] };
            groups.push(g);
        }
        g.pages.push(p);
    }
    if (!pages.length) return null;
    return (
        <div
            className="rounded-xl overflow-y-auto shrink-0 p-1.5"
            style={{
                background: 'var(--app-surface)',
                border: '1px solid var(--app-border)',
                maxHeight: open ? '100%' : '40%',
            }}
            data-aura-recipe-pages
        >
            {groups.map((g) => (
                <div key={g.key}>
                    <div
                        className="sticky top-0 z-10 flex items-center px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wide"
                        style={{ color: 'var(--text-secondary)', background: 'var(--app-surface)' }}
                    >
                        <span className="flex-1 truncate">{g.title}</span>
                        <span className="tabular-nums font-normal">{g.pages.length}</span>
                    </div>
                    {g.pages.map((p) => {
                        const page = built[p.key];
                        const on = activeKey === p.key;
                        const empty = !page?.widgets.length;
                        return (
                            <button
                                key={p.key}
                                data-aura-recipe-page={p.key}
                                onClick={() => onPick(p.key)}
                                className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left rounded-lg transition-colors"
                                style={{
                                    background: on
                                        ? 'color-mix(in srgb, var(--accent) 14%, transparent)'
                                        : 'transparent',
                                    color: on ? 'var(--accent)' : 'var(--text-primary)',
                                    fontWeight: on ? 600 : 400,
                                    opacity: empty && !on ? 0.5 : 1,
                                }}
                                title={empty ? t('recipeAssist.pageEmpty') : undefined}
                            >
                                {(() => {
                                    const PIcon =
                                        p.recipe.kind === 'room' ? House : (RECIPE_ICON[p.recipe.id] ?? LayoutGrid);
                                    return <PIcon size={14} className="shrink-0" style={{ opacity: on ? 1 : 0.7 }} />;
                                })()}
                                <span className="flex-1 truncate">{page?.name ?? p.key}</span>
                                {p.resolved.summary.ambiguous > 0 && (
                                    <CircleHelp
                                        size={12}
                                        className="shrink-0"
                                        style={{ color: 'var(--accent-yellow)' }}
                                        aria-label={t('recipeAssist.pageAmbiguous')}
                                    >
                                        <title>{t('recipeAssist.pageAmbiguous')}</title>
                                    </CircleHelp>
                                )}
                            </button>
                        );
                    })}
                </div>
            ))}
        </div>
    );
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
        return { cols, rows, rowHeight, gap, fontScale: settings.fontScale ?? 1, width: width - SCROLLER_PAD };
    }, [settings, sectionCols]);

    // ── recipes: the published copy, fetched on opening (utils/recipeSource) ────
    const [source, setSource] = useState<RecipeSourceResult>(() => ({
        recipes: BUNDLED,
        source: 'bundled',
        rejected: [],
    }));
    const [sourceLoading, setSourceLoading] = useState(true);
    /** Recipes published since the assistant was last opened: marked „new“ / „changed“. */
    const [fresh, setFresh] = useState<Map<string, 'new' | 'changed'>>(() => new Map());
    const channel = useConfigStore((s) => s.frontend.recipeChannel) ?? 'published';
    useEffect(() => {
        let live = true;
        // The dev server shows the source file as it is, unpublished changes included; the
        // published copy would replace them. localStorage aura-recipes-remote=1 tries the
        // GitHub path in dev too.
        if (import.meta.env.DEV && localStorage.getItem('aura-recipes-remote') !== '1') {
            setSource({ recipes: BUNDLED, source: 'local', rejected: [] });
            setSourceLoading(false);
            return;
        }
        setSourceLoading(true);
        loadRecipes(BUNDLED, fetch, channel)
            .then((r) => {
                if (!live) return;
                setSource(r);
                if (r.source !== 'remote' && r.source !== 'cache') return;
                // Marked in the list while the dialog is open; the button's hint goes now.
                const news = recipeNews(r.recipes, readSeenRecipes(BUNDLED));
                setFresh(new Map(news.map((n) => [n.id, n.kind])));
                useRecipeNewsStore.getState().markSeen(r.recipes);
            })
            .finally(() => live && setSourceLoading(false));
        return () => {
            live = false;
        };
    }, [channel]);
    const RECIPES = source.recipes;
    const sourceDate = source.updated
        ? new Date(`${source.updated}T12:00:00`).toLocaleDateString(lang, {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
          })
        : '';

    // ── recipes, rooms, choices ─────────────────────────────────────────────────
    const [chosenRecipes, setChosenRecipes] = useState<Set<string>>(() => new Set());
    const [roomsOff, setRoomsOff] = useState<Set<string>>(() => new Set());
    /** Layout per room page; the default (localStorage `aura-room-layout` for the preview tool) for the rest. */
    const [roomLayouts, setRoomLayouts] = useState<Record<string, RoomLayout>>({});
    const defaultRoomLayout = useMemo<RoomLayout>(() => {
        const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('aura-room-layout') : null;
        return ROOM_LAYOUTS.includes(stored as RoomLayout) ? (stored as RoomLayout) : DEFAULT_ROOM_LAYOUT;
    }, []);
    const layoutOf = useCallback(
        (room: string) => roomLayouts[room] ?? defaultRoomLayout,
        [roomLayouts, defaultRoomLayout],
    );
    const [picks, setPicks] = useState<Record<string, Record<string, string[]>>>({});
    const [slotsOff, setSlotsOff] = useState<Record<string, Set<string>>>({});
    const [activeKey, setActiveKey] = useState('');
    /** Wizard: what the forms entered and which step is open, per page. */
    const [answers, setAnswers] = useState<Record<string, Record<string, Record<string, unknown>>>>({});
    const [steps, setSteps] = useState<Record<string, number>>({});
    const answersOf = useCallback(
        (p: { key: string; recipe: DashboardRecipe }) => answers[p.key] ?? p.recipe.wizard?.answers ?? {},
        [answers],
    );

    const roomRecipe = RECIPES.find((r) => r.kind === 'room');
    const roomPages = useMemo(() => {
        const rec = RECIPES.find((r) => r.kind === 'room');
        if (!ctx || !rec) return [];
        return resolveRoomRecipe(rec, ctx).map((r) => r.room as string);
    }, [ctx, RECIPES]);

    const pages: PageDef[] = useMemo(() => {
        if (!ctx) return [];
        const out: PageDef[] = [];
        for (const recipe of RECIPES) {
            if (!chosenRecipes.has(recipe.id)) continue;
            if (recipe.kind === 'room') {
                for (const room of roomPages) {
                    if (roomsOff.has(room)) continue;
                    const key = `room:${room}`;
                    // The room's own page recipe: its groups come from its enums (utils/roomEnums).
                    const page = roomRecipeFor(recipe, ctx, room, layoutOf(room));
                    out.push({ key, recipe: page, resolved: resolveRecipe(page, ctx, { room, picks: picks[key] }) });
                }
            } else {
                out.push({ key: recipe.id, recipe, resolved: resolveRecipe(recipe, ctx, { picks: picks[recipe.id] }) });
            }
        }
        return out;
    }, [ctx, RECIPES, chosenRecipes, roomPages, roomsOff, picks, layoutOf]);

    const built: Record<string, RecipePage> = useMemo(() => {
        if (!ctx) return {};
        const out: Record<string, RecipePage> = {};
        for (const p of pages)
            out[p.key] = buildRecipePage(p.recipe, p.resolved, ctx, grid, {
                lang,
                off: slotsOff[p.key],
                answers: answersOf(p),
            });
        return out;
    }, [pages, ctx, grid, lang, slotsOff, answersOf]);

    const active = pages.find((p) => p.key === activeKey) ?? pages[0];
    const activePage = active ? built[active.key] : undefined;

    const toggleSlot = (key: string, slotId: string) =>
        setSlotsOff((all) => {
            const n = new Set(all[key] ?? []);
            if (n.has(slotId)) n.delete(slotId);
            else n.add(slotId);
            return { ...all, [key]: n };
        });
    const pick = (key: string, slotId: string, id: string) =>
        setPicks((all) => ({ ...all, [key]: { ...all[key], [slotId]: [id] } }));
    /** Wizard: the datapoints of a slot as ticked (an empty choice switches the slot off). */
    const chooseMany = (key: string, slotId: string, ids: string[]) => {
        setPicks((all) => ({ ...all, [key]: { ...all[key], [slotId]: ids } }));
        setSlotsOff((all) => {
            const n = new Set(all[key] ?? []);
            if (ids.length) n.delete(slotId);
            else n.add(slotId);
            return { ...all, [key]: n };
        });
    };
    // ── the assistant's steps: choose templates → datapoints page by page → preview ──
    const [phase, setPhase] = useState<Phase>('choose');
    const [dpPick, setDpPick] = useState<{ key: string; slotId: string; add: string[] | null } | null>(null);
    const pageIdx = Math.max(
        0,
        pages.findIndex((p) => p.key === active?.key),
    );
    const innerSteps = (p: PageDef | undefined) =>
        p?.recipe.wizard ? visibleSteps(p.recipe, answersOf(p), ctx).length : 0;
    const goPage = (i: number, atEnd = false) => {
        const p = pages[i];
        if (!p) return;
        setActiveKey(p.key);
        if (p.recipe.wizard) setSteps((all) => ({ ...all, [p.key]: atEnd ? Math.max(0, innerSteps(p) - 1) : 0 }));
    };
    const goPhase = (next: Phase) => {
        if (next !== 'choose' && !pages.length) return;
        if (next === 'points' && phase === 'choose') goPage(0);
        setPhase(next);
    };
    const forward = () => {
        if (phase === 'choose') return goPhase('points');
        // The preview's button creates the pages (create, below).
        if (phase === 'preview') return;
        const inner = active ? (steps[active.key] ?? 0) : 0;
        if (active?.recipe.wizard && inner < innerSteps(active) - 1) {
            setSteps((all) => ({ ...all, [active.key]: inner + 1 }));
            return;
        }
        if (pageIdx < pages.length - 1) return goPage(pageIdx + 1);
        setPhase('preview');
    };
    const backward = () => {
        if (phase === 'preview') {
            setPhase('points');
            return goPage(pages.length - 1, true);
        }
        if (phase !== 'points') return;
        const inner = active ? (steps[active.key] ?? 0) : 0;
        if (active?.recipe.wizard && inner > 0) {
            setSteps((all) => ({ ...all, [active.key]: inner - 1 }));
            return;
        }
        if (pageIdx > 0) return goPage(pageIdx - 1, true);
        setPhase('choose');
    };
    /** Per page: required slots that found nothing, ambiguous ones (a mark in the page list). */
    const openOf = (p: PageDef) => p.resolved.summary.ambiguous;

    const setAnswer = (p: PageDef, ansKey: string, patch: Record<string, unknown>) =>
        setAnswers((all) => {
            const cur = all[p.key] ?? p.recipe.wizard?.answers ?? {};
            return { ...all, [p.key]: { ...cur, [ansKey]: { ...cur[ansKey], ...patch } } };
        });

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
        // Tiles reading another widget's settings point at its new id.
        for (const w of widgets) {
            const src = (w.options as { sourceWidget?: string } | undefined)?.sourceWidget;
            if (src && idMap[src]) w.options = { ...w.options, sourceWidget: idMap[src] };
        }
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

    return (
        <ConfigModal
            title={t('recipeAssist.title')}
            maxWidth={2400}
            storageKey="aura-recipe-assist-v2"
            onClose={onClose}
        >
            <div data-aura-recipe-assist className="flex flex-col" style={{ minHeight: 0, height: '100%' }}>
                {dpPick && (
                    <DatapointPicker
                        currentValue=""
                        onSelect={(id) => {
                            if (dpPick.add) chooseMany(dpPick.key, dpPick.slotId, [...new Set([...dpPick.add, id])]);
                            else chooseMany(dpPick.key, dpPick.slotId, [id]);
                            setDpPick(null);
                        }}
                        onClose={() => setDpPick(null)}
                    />
                )}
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
                    <div className="flex flex-col" style={{ minHeight: 0, flex: 1 }}>
                        <PhaseBar phase={phase} canGo={(p) => p === 'choose' || pages.length > 0} onGo={goPhase} />
                        {phase === 'choose' && (
                            <div
                                className="flex-1 min-h-0 overflow-y-auto p-3 flex justify-center"
                                data-aura-recipe-phase="choose"
                            >
                                <RecipePicker
                                    wide
                                    recipes={RECIPES}
                                    lang={lang}
                                    chosen={chosenRecipes}
                                    setChosen={setChosenRecipes}
                                    rooms={roomPages}
                                    roomsOff={roomsOff}
                                    setRoomsOff={setRoomsOff}
                                    loading={loading}
                                    reload={reload}
                                    fresh={fresh}
                                />
                            </div>
                        )}
                        {phase !== 'choose' && (
                            <div
                                className="flex gap-3 p-3"
                                style={{ minHeight: 0, flex: 1 }}
                                data-aura-recipe-phase={phase}
                            >
                                <div
                                    className="flex flex-col gap-2"
                                    style={{ width: 240, flexShrink: 0, minHeight: 0 }}
                                >
                                    <PageList
                                        pages={pages}
                                        built={built}
                                        activeKey={active?.key}
                                        lang={lang}
                                        onPick={(key) => {
                                            setActiveKey(key);
                                        }}
                                        open={openOf}
                                    />
                                </div>
                                {phase === 'points' && (
                                    <div className="flex flex-col gap-2" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
                                        {active && (
                                            <PageHeader
                                                icon={
                                                    active.recipe.kind === 'room'
                                                        ? House
                                                        : (RECIPE_ICON[active.recipe.id] ?? LayoutGrid)
                                                }
                                                over={`${t('recipeAssist.pageN', { n: pageIdx + 1, total: pages.length })}${
                                                    active.recipe.group
                                                        ? ` · ${recipeText(active.recipe.group.title, lang)}`
                                                        : ''
                                                }`}
                                                name={activePage?.name ?? ''}
                                                summary={active.resolved.summary}
                                                wizard={!!active.recipe.wizard}
                                                extra={
                                                    active.resolved.room ? (
                                                        <RoomLayoutPicker
                                                            value={layoutOf(active.resolved.room)}
                                                            onChange={(l) =>
                                                                setRoomLayouts((all) => ({
                                                                    ...all,
                                                                    [active.resolved.room as string]: l,
                                                                }))
                                                            }
                                                        />
                                                    ) : undefined
                                                }
                                            />
                                        )}
                                        <div
                                            className="flex flex-col gap-2 overflow-y-auto"
                                            style={{ flex: 1, minHeight: 0 }}
                                        >
                                            {roomRecipe && chosenRecipes.has(roomRecipe.id) && !roomPages.length && (
                                                <div
                                                    className="rounded-lg flex flex-col gap-1 px-2 py-1.5 text-xs"
                                                    style={{ ...inputStyle, color: 'var(--text-secondary)' }}
                                                    data-aura-recipe-no-rooms
                                                >
                                                    <span style={{ color: 'var(--text-primary)' }}>
                                                        {ctx.rooms.length
                                                            ? t('recipeAssist.noRoomPages', { n: ctx.rooms.length })
                                                            : t('recipeAssist.noRooms')}
                                                    </span>
                                                    {ctx.rooms.length > 0 && (
                                                        <SearchedFor
                                                            slots={roomRecipe.sections.flatMap((sec) => sec.slots)}
                                                            ctx={ctx}
                                                        />
                                                    )}
                                                </div>
                                            )}
                                            {active && active.recipe.wizard && (
                                                <RecipeWizardPanel
                                                    embedded
                                                    recipe={active.recipe}
                                                    resolved={active.resolved}
                                                    page={activePage}
                                                    ctx={ctx}
                                                    lang={lang}
                                                    answers={answersOf(active)}
                                                    setAnswer={(k, patch) => setAnswer(active, k, patch)}
                                                    step={steps[active.key] ?? 0}
                                                    setStep={(n) => setSteps((all) => ({ ...all, [active.key]: n }))}
                                                    choose={(slotId, ids) => chooseMany(active.key, slotId, ids)}
                                                />
                                            )}
                                            {active && !active.recipe.wizard && (
                                                <div
                                                    className="grid gap-2 items-start"
                                                    style={{
                                                        gridTemplateColumns:
                                                            'repeat(auto-fill, minmax(min(100%, 460px), 1fr))',
                                                    }}
                                                    data-aura-recipe-sections
                                                >
                                                    {active.recipe.sections.map((sec) => {
                                                        const res = active.resolved.sections.find(
                                                            (s) => s.sectionId === sec.id,
                                                        );
                                                        // A slot with `same` takes another slot's choice: asked once, there.
                                                        const rows = sec.slots
                                                            .filter((slot) => !slot.same)
                                                            .map((slot) => ({
                                                                slot,
                                                                r: res?.slots.find((s) => s.slotId === slot.id),
                                                            }))
                                                            .filter(
                                                                (x): x is { slot: typeof x.slot; r: SlotResult } =>
                                                                    !!x.r,
                                                            );
                                                        const shown = rows.filter((x) => x.r.status !== 'missing');
                                                        // Rooms list only what the room has; the other pages name what is missing
                                                        // in one quiet line instead of a row each.
                                                        const missing =
                                                            active.recipe.kind === 'room'
                                                                ? []
                                                                : rows.filter((x) => x.r.status === 'missing');
                                                        if (!shown.length && !missing.length) return null;
                                                        return (
                                                            <AssistCard
                                                                key={sec.id}
                                                                className="shrink-0"
                                                                title={recipeText(sec.title, lang)}
                                                                aside={t('recipeAssist.sectionFound', {
                                                                    n: shown.length,
                                                                    total: rows.length,
                                                                })}
                                                                data-aura-recipe-section={sec.id}
                                                            >
                                                                {shown.map(({ slot, r }, i) => (
                                                                    <SlotRow
                                                                        key={slot.id}
                                                                        slotId={slot.id}
                                                                        label={recipeText(slot.label, lang)}
                                                                        expect={slotExpectation(slot, t, lang)}
                                                                        many={!!slot.many}
                                                                        result={r}
                                                                        off={
                                                                            slotsOff[active.key]?.has(slot.id) ?? false
                                                                        }
                                                                        skip={
                                                                            activePage?.skipped.find(
                                                                                (s) => s.slotId === slot.id,
                                                                            )?.reason
                                                                        }
                                                                        first={i === 0}
                                                                        onToggle={() => toggleSlot(active.key, slot.id)}
                                                                        onPick={(id) => pick(active.key, slot.id, id)}
                                                                        onPickOther={
                                                                            pickable(slot)
                                                                                ? () =>
                                                                                      setDpPick({
                                                                                          key: active.key,
                                                                                          slotId: slot.id,
                                                                                          add: slot.many
                                                                                              ? r.chosen
                                                                                              : null,
                                                                                      })
                                                                                : undefined
                                                                        }
                                                                    />
                                                                ))}
                                                                {missing.length > 0 && (
                                                                    <div
                                                                        className="px-2 py-1.5 text-xs"
                                                                        style={{
                                                                            color: 'var(--text-secondary)',
                                                                            borderTop: shown.length
                                                                                ? '1px solid var(--app-border)'
                                                                                : undefined,
                                                                        }}
                                                                        data-aura-recipe-missing
                                                                    >
                                                                        {t('recipeAssist.missingList', {
                                                                            names: missing
                                                                                .map((x) =>
                                                                                    recipeText(x.slot.label, lang),
                                                                                )
                                                                                .join(', '),
                                                                        })}
                                                                        <div className="flex flex-wrap gap-1 mt-1">
                                                                            {missing
                                                                                .filter((x) => pickable(x.slot))
                                                                                .map((x) => (
                                                                                    <button
                                                                                        key={x.slot.id}
                                                                                        type="button"
                                                                                        onClick={() =>
                                                                                            setDpPick({
                                                                                                key: active.key,
                                                                                                slotId: x.slot.id,
                                                                                                add: x.slot.many
                                                                                                    ? []
                                                                                                    : null,
                                                                                            })
                                                                                        }
                                                                                        data-aura-recipe-missing-pick={
                                                                                            x.slot.id
                                                                                        }
                                                                                        className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px]"
                                                                                        style={{
                                                                                            color: 'var(--accent)',
                                                                                            border: '1px dashed var(--app-border)',
                                                                                        }}
                                                                                    >
                                                                                        <Database size={11} />
                                                                                        {recipeText(x.slot.label, lang)}
                                                                                    </button>
                                                                                ))}
                                                                        </div>
                                                                        {ctx && (
                                                                            <div className="mt-1">
                                                                                <SearchedFor
                                                                                    slots={missing.map((x) => x.slot)}
                                                                                    ctx={ctx}
                                                                                />
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </AssistCard>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                                {phase === 'preview' && (
                                    <div className="flex flex-col gap-2" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
                                        {active && (
                                            <PageHeader
                                                icon={
                                                    active.recipe.kind === 'room'
                                                        ? House
                                                        : (RECIPE_ICON[active.recipe.id] ?? LayoutGrid)
                                                }
                                                over={`${t('recipeAssist.pageN', { n: pageIdx + 1, total: pages.length })}${
                                                    active.recipe.group
                                                        ? ` · ${recipeText(active.recipe.group.title, lang)}`
                                                        : ''
                                                }`}
                                                name={activePage?.name ?? ''}
                                                summary={active.resolved.summary}
                                                wizard={!!active.recipe.wizard}
                                                extra={
                                                    active.resolved.room ? (
                                                        <RoomLayoutPicker
                                                            value={layoutOf(active.resolved.room)}
                                                            onChange={(l) =>
                                                                setRoomLayouts((all) => ({
                                                                    ...all,
                                                                    [active.resolved.room as string]: l,
                                                                }))
                                                            }
                                                        />
                                                    ) : undefined
                                                }
                                                pills={
                                                    <>
                                                        <StatusPill
                                                            tone={activePage?.widgets.length ? 'ok' : 'miss'}
                                                            text={t('recipeAssist.previewWidgets', {
                                                                n: activePage?.widgets.length ?? 0,
                                                            })}
                                                        />
                                                        <StatusPill
                                                            tone="info"
                                                            text={t('recipeAssist.previewGrid', {
                                                                cols: grid.cols,
                                                                rows: grid.rows,
                                                            })}
                                                            title={t('recipeAssist.preview', {
                                                                cols: grid.cols,
                                                                rows: grid.rows,
                                                            })}
                                                        />
                                                        {activePage?.overflow && (
                                                            <StatusPill
                                                                tone="warn"
                                                                text={t('recipeAssist.overflowPill', {
                                                                    rows: activePage.rowsUsed,
                                                                })}
                                                                title={t('recipeAssist.overflow', {
                                                                    rows: activePage.rowsUsed,
                                                                })}
                                                            />
                                                        )}
                                                    </>
                                                }
                                            />
                                        )}
                                        <AssistCard
                                            title={t('recipeAssist.phase.preview')}
                                            aside={t('recipeAssist.previewHint')}
                                            asideGrow
                                            style={{ flex: 1, minHeight: 0 }}
                                            bodyClassName="overflow-auto p-3"
                                            bodyStyle={{ flex: 1, minHeight: 0 }}
                                            data-aura-recipe-preview-card
                                        >
                                            {activePage && active && ctx && !activePage.widgets.length ? (
                                                <div
                                                    className="flex flex-col gap-2 p-1 text-xs"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                    data-aura-recipe-empty
                                                >
                                                    <span className="text-sm" style={{ color: 'var(--text-primary)' }}>
                                                        {t('recipeAssist.pageEmpty')}
                                                    </span>
                                                    <SearchedFor
                                                        slots={active.recipe.sections.flatMap((sec) => sec.slots)}
                                                        ctx={ctx}
                                                        title={t('recipeAssist.looked.titlePage')}
                                                    />
                                                </div>
                                            ) : (
                                                activePage && <RecipePagePreview page={activePage} grid={grid} />
                                            )}
                                        </AssistCard>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                <div className="flex items-center gap-2 px-3 py-2" style={{ borderTop: '1px solid var(--app-border)' }}>
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('recipeAssist.onlyNew')}
                    </span>
                    <span
                        className="text-xs flex items-center gap-1"
                        style={{ color: 'var(--text-secondary)' }}
                        data-aura-recipe-source={source.source}
                    >
                        {sourceLoading ? (
                            <Loader2 size={12} className="animate-spin" />
                        ) : (
                            `· ${
                                source.source === 'remote'
                                    ? source.channel === 'source'
                                        ? t('recipeAssist.sourceTest')
                                        : t('recipeAssist.sourceRemote', { date: sourceDate })
                                    : source.source === 'cache'
                                      ? t('recipeAssist.sourceCache', { date: sourceDate })
                                      : source.source === 'local'
                                        ? t('recipeAssist.sourceLocal')
                                        : t('recipeAssist.sourceBundled')
                            }`
                        )}
                    </span>
                    <div className="flex-1" />
                    <button onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm" style={inputStyle}>
                        {t('common.cancel')}
                    </button>
                    {phase !== 'choose' && (
                        <button
                            data-aura-recipe-back
                            onClick={backward}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm"
                            style={inputStyle}
                        >
                            <ChevronLeft size={14} /> {t('recipeWizard.back')}
                        </button>
                    )}
                    {phase === 'preview' ? (
                        <button
                            data-aura-recipe-create
                            onClick={create}
                            disabled={!nonEmpty.length}
                            className="px-3 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-40"
                            style={{ background: 'var(--accent)' }}
                        >
                            {t('recipeAssist.create', { n: nonEmpty.length })}
                        </button>
                    ) : (
                        <button
                            data-aura-recipe-next
                            onClick={forward}
                            disabled={!pages.length}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-40"
                            style={{ background: 'var(--accent)' }}
                        >
                            {phase === 'points' &&
                            pageIdx === pages.length - 1 &&
                            !(active?.recipe.wizard && (steps[active.key] ?? 0) < innerSteps(active) - 1)
                                ? t('recipeAssist.toPreview')
                                : t('recipeWizard.next')}{' '}
                            <ChevronRight size={14} />
                        </button>
                    )}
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
        const widgets = page.widgets.map((w) => {
            const r = remap(w, `${prefix}-${w.id}`);
            const src = (r.options as { sourceWidget?: string } | undefined)?.sourceWidget;
            return src ? { ...r, options: { ...r.options, sourceWidget: `${prefix}-${src}` } } : r;
        });
        return { widgets, defs };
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
    const byId = useMemo(() => new Map(config.widgets.map((w) => [w.id, w])), [config]);

    const width = grid.cols * (colW + gap) + gap;
    const rows = Math.max(page.rowsUsed, grid.rows);
    const height = rows * (rowHeight + gap) + gap;
    const scale = avail > 0 ? Math.min(1, avail / width) : 1;
    const px = (cells: number, unit: number) => cells * (unit + gap);

    return (
        <PreviewWidgetsContext.Provider value={byId}>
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
        </PreviewWidgetsContext.Provider>
    );
}
