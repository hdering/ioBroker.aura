import { ConfigSection, SubGroup } from './ConfigSection';
import { useT, type TranslationKey } from '../../i18n';
import { VisibleFieldsSection, type VisibleField } from './VisibleFieldsSection';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ChevronDown, Plus, SlidersHorizontal } from 'lucide-react';
import { ConfirmActionFields } from './ConfirmActionFields';
import type { WidgetConfig } from '../../types';
import {
    customDeviceName,
    discoverStatusCandidates,
    CATEGORY_ORDER,
    CATEGORY_OPTION,
    isCategoryOn,
    BATTERY_KINDS,
    DEFAULT_BATTERY_KINDS,
    DEFAULT_BATTERY_VOLT_THRESHOLD,
    DEFAULT_BATTERY_VOLT_THRESHOLD_1CELL,
    type BatteryKind,
    type StatusOverviewOptions,
    type StatusCandidate,
    type CategoryKey,
    type StatusSortThen,
} from '../../utils/statusOverview';
import { StatusDatapointsEditor, aliasPairsOf, type StatusDpMode } from './StatusDatapointsEditor';
import { StatusRowPartsEditor } from './StatusRowPartsEditor';
import { Unavailable } from './Unavailable';
import { headerShowsStatusHints } from '../../utils/headerItems';

/** Labels of the battery datapoint kinds (option batteryKinds, #1000). */
const BATTERY_KIND_LABELS: Record<BatteryKind, TranslationKey> = {
    bool: 'cfg.statusOverview.batteryKind.bool',
    percent: 'cfg.statusOverview.batteryKind.percent',
    volt: 'cfg.statusOverview.batteryKind.volt',
    millivolt: 'cfg.statusOverview.batteryKind.millivolt',
};
import { DeviceNamesEditor, deviceRowsOf, type DeviceNameRow } from './StatusDeviceNamesEditor';
import type { NameSource } from '../../utils/nameFilter';
import { ensureDatapointCache } from '../../hooks/useDatapointList';
import { loadBatteryDeviceTest } from '../../utils/batteryLibrary';
import { useConfigStore } from '../../store/configStore';
import { ColorPicker } from '../common/ColorPicker';
import { TabbedConfigModal, type TabbedConfigTab } from './ConfigModalTabs';
import { NamePatternField } from './NameDisplayFields';
import { NamePreview } from './NamePreview';
import { RowClickSection } from './RowClickSection';
import { StatusRowActionsEditor } from './StatusRowActionsEditor';
import { PublishSection } from './list/PublishSection';
import { DatapointPicker } from './DatapointPicker';

/**
 * Appends picked datapoint ids to a comma list of patterns, skipping ones already in
 * it. Exported for the test.
 */
export function appendPatternIds(current: string | undefined, ids: string[]): string {
    const parts = (current ?? '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
    for (const id of ids) if (id && !parts.includes(id)) parts.push(id);
    return parts.join(', ');
}

// Lazy - the rule editor is only needed once step 2 of the Namen tab is opened.
const NameFilterEditor = lazy(() => import('./NameFilterEditor').then((m) => ({ default: m.NameFilterEditor })));

// Lazy so the ~battery admin page stays out of the config chunk until opened.
const AdminBatteries = lazy(() =>
    import('../../pages/admin/AdminBatteries').then((m) => ({ default: m.AdminBatteries })),
);

type LatchActionKey = keyof NonNullable<StatusOverviewOptions['latchActionColors']>;
/** The picker's swatch when unset — "Gewechselt" really takes the row colour (Zweizeilig: green). */
const LATCH_ACTION_COLOR_FIELDS: { key: LatchActionKey; labelKey: TranslationKey; fallback: string }[] = [
    { key: 'ack', labelKey: 'cfg.statusOverview.latchColor.ack', fallback: '#22c55e' },
    { key: 'snooze', labelKey: 'statusOverview.btn.later', fallback: '#94a3b8' },
    { key: 'dismiss', labelKey: 'statusOverview.btn.dismiss', fallback: '#94a3b8' },
    { key: 'ignore', labelKey: 'statusOverview.btn.ignore', fallback: '#94a3b8' },
];

/** Tabs of the "Statusübersicht konfigurieren" dialog. */
type StatusTab = 'categories' | 'datapoints' | 'latch' | 'rows' | 'actions' | 'names' | 'batteries';

/** Category names in the dialog's category list. */
const CAT_LABEL: Record<CategoryKey, TranslationKey> = {
    window: 'cfg.statusOverview.cat.window',
    battery: 'cfg.statusOverview.cat.battery',
    light: 'cfg.statusOverview.cat.light',
    alarm: 'cfg.statusOverview.cat.alarm',
    unreach: 'cfg.statusOverview.cat.unreach',
    update: 'cfg.statusOverview.cat.update',
};
/** The on/off option of each category. */
const CAT_OPTION = CATEGORY_OPTION;

/** The categories the Merkliste can remember, in panel order, and their option keys. */
const LATCH_TOGGLES: { cat: 'battery' | 'unreach' | 'alarm'; label: TranslationKey; short: TranslationKey }[] = [
    { cat: 'battery', label: 'cfg.statusOverview.latch.battery', short: 'cfg.statusOverview.latch.batteryShort' },
    { cat: 'unreach', label: 'cfg.statusOverview.latch.unreach', short: 'cfg.statusOverview.latch.unreachShort' },
    { cat: 'alarm', label: 'cfg.statusOverview.latch.alarm', short: 'cfg.statusOverview.latch.alarmShort' },
];
const LATCH_KEY = { battery: 'latchBattery', unreach: 'latchUnreach', alarm: 'latchAlarm' } as const;
const CAT_KEY = { battery: 'catBattery', unreach: 'catUnreach', alarm: 'catAlarm' } as const;

interface Props {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const labelCls = 'text-[11px] mb-1 block';
const labelStyle: React.CSSProperties = { color: 'var(--text-secondary)' };
const hintCls = 'text-[11px]';
const hintStyle: React.CSSProperties = { color: 'var(--text-secondary)', opacity: 0.8 };
const jumpBtnCls =
    'inline-flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-2 hover:opacity-80 transition-opacity';
const jumpBtnStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

/** One numbered step of the "Namen" tab; `foldable` folds it behind its heading. */
function NameStep({
    n,
    title,
    count,
    text,
    foldable,
    defaultOpen,
    children,
}: {
    n: number;
    title: string;
    count?: string;
    text: string;
    foldable?: boolean;
    defaultOpen?: boolean;
    children: React.ReactNode;
}) {
    const head = (
        <span className="flex items-center gap-2 min-w-0">
            <span
                className="w-5 h-5 shrink-0 rounded-full flex items-center justify-center text-[11px] font-semibold"
                style={{ background: 'var(--accent)', color: '#fff' }}
            >
                {n}
            </span>
            <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                {title}
            </span>
            {count && (
                <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                    {count}
                </span>
            )}
        </span>
    );
    const body = (
        <div className="space-y-2 pl-7">
            <p className={hintCls} style={hintStyle}>
                {text}
            </p>
            {children}
        </div>
    );
    const boxStyle: React.CSSProperties = { borderTop: '1px solid var(--app-border)' };
    if (!foldable)
        return (
            <section className="space-y-1.5 pt-2.5" style={boxStyle} data-name-step={n}>
                {head}
                {body}
            </section>
        );
    return (
        <details className="pt-2.5 group" style={boxStyle} data-name-step={n} open={defaultOpen || undefined}>
            <summary className="cursor-pointer list-none flex items-center gap-1.5 select-none">
                {head}
                <ChevronDown
                    size={13}
                    className="shrink-0 transition-transform group-open:rotate-180"
                    style={{ color: 'var(--text-secondary)' }}
                />
            </summary>
            <div className="pt-1.5">{body}</div>
        </details>
    );
}

/** A bare switch (no text) for the category list; `label` names it for screen readers. */
function Switch({
    checked,
    onChange,
    label,
    onAccent,
}: {
    checked: boolean;
    onChange: (v: boolean) => void;
    label: string;
    onAccent?: boolean;
}) {
    return (
        <button
            role="switch"
            aria-checked={checked}
            aria-label={label}
            onClick={() => onChange(!checked)}
            className="relative w-8 h-4 rounded-full transition-colors shrink-0"
            style={{
                background: checked ? (onAccent ? 'rgba(255,255,255,0.45)' : 'var(--accent)') : 'var(--app-border)',
            }}
        >
            <span
                className="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform shadow"
                style={{ left: checked ? 'calc(100% - 14px)' : '2px' }}
            />
        </button>
    );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
    return (
        <label className="flex items-center gap-2 cursor-pointer select-none">
            <div
                className="relative w-8 h-4 rounded-full transition-colors shrink-0"
                style={{ background: checked ? 'var(--accent)' : 'var(--app-border)' }}
                onClick={() => onChange(!checked)}
            >
                <div
                    className="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform shadow"
                    style={{ left: checked ? 'calc(100% - 14px)' : '2px' }}
                />
            </div>
            <span className="text-xs" style={{ color: 'var(--text-primary)' }}>
                {label}
            </span>
        </label>
    );
}

export function StatusOverviewConfig({ config, onConfigChange }: Props) {
    const t = useT();
    const o = (config.options ?? {}) as StatusOverviewOptions;
    const set = (patch: Partial<StatusOverviewOptions>) =>
        onConfigChange({ ...config, options: { ...config.options, ...patch } });

    // Open tab of the config dialog; null = closed.
    const [cfgTab, setCfgTab] = useState<StatusTab | null>(null);
    const [selCat, setSelCat] = useState<CategoryKey>('window');
    const cfgBtnRef = useRef<HTMLButtonElement>(null);
    // A Merkliste chip jumps to its category; the latch switch there blinks so the eye finds it.
    // `n` re-triggers the blink on a second click of the same chip.
    const [latchFlash, setLatchFlash] = useState<{ cat: CategoryKey; n: number } | null>(null);
    // "+ Datenpunkt" next to a pattern field: the field's value and how to write it back.
    const [pickExtra, setPickExtra] = useState<{ value: string; apply: (next: string) => void } | null>(null);
    useEffect(() => {
        if (!latchFlash) return;
        // After the tab switch has painted - the detail is hidden until then.
        const raf = requestAnimationFrame(() => {
            const el = document.querySelector<HTMLElement>(
                `[data-status-cat-detail="${latchFlash.cat}"] [data-latch-toggle="${latchFlash.cat}"]`,
            );
            if (!el) return;
            el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            const on = {
                background: 'color-mix(in srgb, var(--accent) 22%, transparent)',
                boxShadow: '0 0 0 2px var(--accent)',
            };
            const off = { background: 'transparent', boxShadow: '0 0 0 2px transparent' };
            el.animate([off, on, off, on, off], { duration: 1400, easing: 'ease-in-out' });
        });
        return () => cancelAnimationFrame(raf);
    }, [latchFlash]);

    // Reachability escape hatch is global (device-level), not per-widget.
    const offlineExtraPatterns = useConfigStore((s) => s.frontend.offlineExtraPatterns);
    const offlineInvert = useConfigStore((s) => s.frontend.offlineInvert);
    const updateFrontend = useConfigStore((s) => s.updateFrontend);

    // Name-filter preview examples: the widget's own discovery, so the preview shows
    // datapoints this widget really lists. ensureDatapointCache is module-level (5 min TTL).
    const [samples, setSamples] = useState<NameSource[]>([]);
    const [sampleTotal, setSampleTotal] = useState(0);
    // One row per found device, for the "Gerätenamen" popup.
    const [devices, setDevices] = useState<DeviceNameRow[]>([]);
    // Discovery without excludeIds — the rows of the "Erkannte Datenpunkte" popup (#1002).
    const [found, setFound] = useState<StatusCandidate[]>([]);
    // Alias ↔ original pairs the widget shows twice right now (neither side hidden): the
    // settings panel points at them, since the fix sits two clicks deep in the popup.
    const [openDupes, setOpenDupes] = useState<Map<string, string>>(new Map());
    // Filter the datapoint manager opens with; the duplicate hint opens it on 'dupes'.
    const [dpMode, setDpMode] = useState<StatusDpMode>('all');
    const namedSamples = samples.map((s) => {
        const own = customDeviceName(s.id, o.deviceNames);
        return own ? { ...s, name: own } : s;
    });
    const namedCount = Object.values(o.deviceNames ?? {}).filter((v) => v.trim()).length;
    const batteryKinds = o.batteryKinds ?? DEFAULT_BATTERY_KINDS;
    const hasVoltKind = batteryKinds.includes('volt') || batteryKinds.includes('millivolt');
    // Everything discovery reads except excludeIds — the datapoint manager's list key (#1002).
    const foundKey = JSON.stringify([
        o.catBattery,
        o.catWindow,
        o.catLight,
        o.catUnreach,
        o.catAlarm,
        o.catUpdate,
        o.updateExtraPatterns,
        o.includeLowbatBoolean,
        o.batteryKinds,
        o.batteryExtraPatterns,
        o.alarmExtraPatterns,
        o.windowExtraPatterns,
        o.lightExtraPatterns,
        o.lightRoleScope,
        o.lightsOnlyFunction,
        o.lightIncludeDimmers,
        o.filterRooms,
        o.filterFuncs,
        o.filterAdapters,
        o.excludeIdPatterns,
        offlineExtraPatterns,
        offlineInvert,
    ]);
    const scopeKey = JSON.stringify([foundKey, o.excludeIds]);
    useEffect(() => {
        let cancelled = false;
        const opts: StatusOverviewOptions = { ...o, offlineExtraPatterns, offlineInvert };
        Promise.all([ensureDatapointCache(), opts.catBattery === false ? undefined : loadBatteryDeviceTest()]).then(
            ([cache, isBatteryDevice]) => {
                if (cancelled) return;
                // The widget's own discovery, minus the battery-level lookup the preview has no use for.
                const kept = discoverStatusCandidates(
                    cache,
                    { ...opts, latchBattery: false, trackBatteryChanges: false },
                    isBatteryDevice,
                );
                const count = kept.length;
                setDevices(deviceRowsOf(kept));
                setOpenDupes(aliasPairsOf(kept));
                const byCat = new Map<CategoryKey, NameSource[]>();
                for (const { dp, cat } of kept) {
                    const list = byCat.get(cat) ?? [];
                    if (list.length < 2) list.push({ id: dp.id, name: dp.name, room: dp.rooms[0] });
                    byCat.set(cat, list);
                }
                // Spread the examples over the active categories instead of showing six batteries.
                const spread: NameSource[] = [];
                for (const cat of CATEGORY_ORDER) spread.push(...(byCat.get(cat) ?? []));
                setSamples(spread.slice(0, 6));
                setSampleTotal(count);
            },
        );
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scopeKey]);

    // The datapoint manager (#1002) lists what excludeIds hides too, so it can be ticked back
    // on: discovery without excludeIds. Only while the popup is open, and not again per tick —
    // the list does not depend on excludeIds.
    useEffect(() => {
        if (!cfgTab) return;
        let cancelled = false;
        const opts: StatusOverviewOptions = {
            ...o,
            offlineExtraPatterns,
            offlineInvert,
            latchBattery: false,
            trackBatteryChanges: false,
            excludeIds: undefined,
        };
        Promise.all([ensureDatapointCache(), opts.catBattery === false ? undefined : loadBatteryDeviceTest()]).then(
            ([cache, isBatteryDevice]) => {
                if (!cancelled) setFound(discoverStatusCandidates(cache, opts, isBatteryDevice));
            },
        );
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [foundKey, !!cfgTab]);

    const lightScope = o.lightRoleScope ?? 'light';

    // Merkliste: which categories are on (a switched-off category cannot be remembered).
    const catOn = (cat: keyof typeof CAT_KEY) => o[CAT_KEY[cat]] !== false;
    const latchOn = (cat: keyof typeof LATCH_KEY) => o[LATCH_KEY[cat]] === true;
    const latchActive = LATCH_TOGGLES.filter(({ cat }) => catOn(cat) && latchOn(cat)).map((l) => t(l.short));
    const latchSummary =
        (latchActive.length
            ? t('cfg.statusOverview.latch.summaryOn', { cats: latchActive.join(', ') })
            : t('cfg.statusOverview.latch.summaryOff')) +
        (o.latchIgnore ? t('cfg.statusOverview.latch.summaryIgnore') : '');
    const rowActionCount = (o.rowActions ?? []).filter((a) => a.label && a.targetDp).length;
    const buttonCount =
        rowActionCount === 1
            ? t('cfg.statusOverview.actions.count.one')
            : t('cfg.statusOverview.actions.count.other', { n: rowActionCount });

    // Default highlight colour per category (severity): crit = red, warn = amber.
    const DEFAULT_CAT_HEX: Record<CategoryKey, string> = {
        window: '#ef4444',
        alarm: '#ef4444',
        battery: '#f59e0b',
        light: '#f59e0b',
        unreach: '#f59e0b',
        update: '#3b82f6',
    };
    const setCatColor = (cat: CategoryKey, color: string | null) => {
        const next = { ...(o.categoryColors ?? {}) };
        if (color) next[cat] = color;
        else delete next[cat];
        set({ categoryColors: next });
    };
    const setLatchActionColor = (key: LatchActionKey, color: string | null) => {
        const next = { ...(o.latchActionColors ?? {}) };
        if (color) next[key] = color;
        else delete next[key];
        set({ latchActionColors: Object.keys(next).length ? next : undefined });
    };
    const setCatBg = (cat: CategoryKey, color: string | null) => {
        const next = { ...(o.categoryBgColors ?? {}) };
        if (color) next[cat] = color;
        else delete next[cat];
        set({ categoryBgColors: next });
    };
    const CatColor = ({ cat }: { cat: CategoryKey }) => {
        const custom = o.categoryColors?.[cat];
        const customBg = o.categoryBgColors?.[cat];
        return (
            <div className="flex gap-4">
                <div>
                    <label className={labelCls} style={labelStyle}>
                        {t('cfg.statusOverview.highlightColor')}
                    </label>
                    <div className="flex items-center gap-2">
                        <ColorPicker
                            value={custom || DEFAULT_CAT_HEX[cat]}
                            onChange={(v) => setCatColor(cat, v)}
                            className="w-8 h-7 rounded cursor-pointer p-0.5"
                            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                        />
                        {custom && (
                            <button
                                onClick={() => setCatColor(cat, null)}
                                className="text-[11px] hover:opacity-80"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                {t('cfg.statusOverview.resetDefault')}
                            </button>
                        )}
                    </div>
                </div>
                <div>
                    <label className={labelCls} style={labelStyle}>
                        {t('cfg.statusOverview.bgColor')}
                    </label>
                    <div className="flex items-center gap-2">
                        <ColorPicker
                            value={customBg || custom || DEFAULT_CAT_HEX[cat]}
                            onChange={(v) => setCatBg(cat, v)}
                            className="w-8 h-7 rounded cursor-pointer p-0.5"
                            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                        />
                        {customBg ? (
                            <button
                                onClick={() => setCatBg(cat, null)}
                                className="text-[11px] hover:opacity-80"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                {t('cfg.statusOverview.resetDefault')}
                            </button>
                        ) : (
                            <span className="text-[11px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {t('cfg.statusOverview.auto')}
                            </span>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    // Sichtbare Felder first; the "seit …" categories and the all-clear text sit under their switch.
    const visibleFields: VisibleField[] = [
        {
            key: 'showMore',
            label: t('cfg.statusOverview.vis.showMore'),
            hint: t('cfg.statusOverview.vis.showMoreHint'),
            hidden: !o.maxRows,
        },
        { key: 'showReason', label: t('cfg.statusOverview.vis.showReason'), hidden: config.layout !== 'history' },
        { key: 'showDuration', label: t('cfg.statusOverview.vis.showDuration'), hidden: config.layout !== 'history' },
        {
            key: 'showLifetime',
            label: t('cfg.statusOverview.vis.showLifetime'),
            hint: t('cfg.statusOverview.vis.showLifetimeHint'),
            hidden: config.layout !== 'history',
        },
        {
            key: 'showCount',
            label: t('cfg.statusOverview.vis.showCount'),
            hint: t('cfg.statusOverview.vis.showCountHint'),
            disabledReason:
                config.layout !== 'history' && config.layout !== 'count' && headerShowsStatusHints(config.options)
                    ? t('cfg.statusOverview.vis.showCountInHeader')
                    : undefined,
        },
        {
            key: 'showRoom',
            label: t('cfg.statusOverview.vis.showRoom'),
            hint: t('cfg.statusOverview.vis.showRoomHint'),
        },
        {
            key: 'showSince',
            label: t('cfg.statusOverview.vis.showSince'),
            hint: t('cfg.statusOverview.vis.showSinceHint'),
            children: (
                <div className="flex flex-wrap gap-1">
                    {(['window', 'battery', 'unreach'] as CategoryKey[]).map((cat) => {
                        const cur = o.sinceCategories ?? ['window'];
                        const on = cur.includes(cat);
                        const label =
                            cat === 'window'
                                ? t('cfg.statusOverview.vis.since.window')
                                : cat === 'battery'
                                  ? t('cfg.statusOverview.vis.since.battery')
                                  : t('cfg.statusOverview.vis.since.unreach');
                        return (
                            <button
                                key={cat}
                                onClick={() => {
                                    const next = on ? cur.filter((c) => c !== cat) : [...cur, cat];
                                    // ['window'] is the default — store nothing for it.
                                    set({
                                        sinceCategories: next.length === 1 && next[0] === 'window' ? undefined : next,
                                    });
                                }}
                                className="text-[11px] rounded-full px-2 py-0.5"
                                style={{
                                    background: on ? 'var(--accent)' : 'transparent',
                                    color: on ? '#fff' : 'var(--text-secondary)',
                                    border: `1px solid ${on ? 'var(--accent)' : 'var(--app-border)'}`,
                                }}
                            >
                                {label}
                            </button>
                        );
                    })}
                </div>
            ),
        },
        {
            key: 'showOkCategories',
            label: t('cfg.statusOverview.vis.showOkCategories'),
            def: false,
            hint: t('cfg.statusOverview.vis.showOkCategoriesHint'),
        },
        {
            key: 'showAllClear',
            label: t('cfg.statusOverview.vis.showAllClear'),
            hint: t('cfg.statusOverview.vis.showAllClearHint'),
            children: (
                <div>
                    <label className={labelCls} style={labelStyle}>
                        {t('cfg.statusOverview.vis.allClearText')}
                    </label>
                    <input
                        type="text"
                        value={o.allClearText ?? ''}
                        onChange={(e) => set({ allClearText: e.target.value || undefined })}
                        placeholder={t('statusOverview.allClear')}
                        className={inputCls}
                        style={inputStyle}
                    />
                </div>
            ),
        },
    ];
    // "Alles in Ordnung" on is the default and stored as unset, like before.
    const setVisible = (patch: Record<string, unknown>) =>
        set((patch.showAllClear === true ? { showAllClear: undefined } : patch) as Partial<StatusOverviewOptions>);

    // ── Dialog "Statusübersicht konfigurieren" ──────────────────────────────────────────
    const catEnabled = (cat: CategoryKey) => isCategoryOn(o, cat);
    const activeCatCount = CATEGORY_ORDER.filter(catEnabled).length;
    const excludedCount = o.excludeIds?.length ?? 0;
    const openConfig = (tab: StatusTab = 'categories') => setCfgTab(tab);
    /** Hides one side of every pair still shown twice; the other side stays. */
    const hideDupeSide = (side: 'aliases' | 'originals') => {
        const next = new Set(o.excludeIds ?? []);
        for (const [alias, orig] of openDupes) next.add(side === 'aliases' ? alias : orig);
        set({ excludeIds: [...next] });
    };

    /** The Merkliste switch of one category, shown in that category's detail. */
    const latchToggle = (cat: 'battery' | 'unreach' | 'alarm') => {
        const def = LATCH_TOGGLES.find((l) => l.cat === cat)!;
        return (
            <div
                className="space-y-2 pt-2 pb-1.5 -mx-1.5 px-1.5 rounded-md"
                data-latch-toggle={cat}
                style={{ borderTop: '1px solid var(--app-border)' }}
            >
                <label className={labelCls} style={labelStyle}>
                    {t('cfg.statusOverview.latch.title')}
                </label>
                <Toggle
                    checked={latchOn(cat)}
                    onChange={(v) => set({ [LATCH_KEY[cat]]: v || undefined })}
                    label={t(def.label)}
                />
                {cat === 'battery' && (
                    <div data-track-battery-changes>
                        <Unavailable
                            reason={latchOn('battery') ? t('cfg.statusOverview.latch.trackAlready') : undefined}
                        >
                            <Toggle
                                checked={latchOn('battery') || !!o.trackBatteryChanges}
                                onChange={(v) => set({ trackBatteryChanges: v || undefined })}
                                label={t('cfg.statusOverview.latch.track')}
                            />
                        </Unavailable>
                        <p className={hintCls} style={hintStyle}>
                            {t('cfg.statusOverview.latch.trackHint')}
                        </p>
                    </div>
                )}
                {cat === 'battery' && latchOn('battery') && (
                    <>
                        <Toggle
                            checked={!!o.latchAutoClose}
                            onChange={(v) => set({ latchAutoClose: v || undefined })}
                            label={t('cfg.statusOverview.latch.autoClose')}
                        />
                        <p className={hintCls} style={hintStyle}>
                            {t('cfg.statusOverview.latch.autoCloseHint')}
                        </p>
                    </>
                )}
            </div>
        );
    };

    /** "Zusätzliche … Datenpunkte": ids or /regex/ that join a category whatever their role. */
    const patternField = (p: {
        attr: Record<string, string>;
        label: string;
        value: string;
        onChange: (next: string) => void;
        placeholder: string;
        hint?: string;
    }) => (
        <div {...p.attr}>
            <label className={labelCls} style={labelStyle}>
                {p.label}
            </label>
            <div className="flex gap-1.5">
                <input
                    type="text"
                    value={p.value}
                    onChange={(e) => p.onChange(e.target.value)}
                    placeholder={p.placeholder}
                    className={`${inputCls} flex-1 min-w-0`}
                    style={inputStyle}
                />
                <button
                    type="button"
                    data-extra-pick
                    onClick={() => setPickExtra({ value: p.value, apply: p.onChange })}
                    title={t('cfg.statusOverview.pickExtra')}
                    className="shrink-0 flex items-center gap-1 text-xs rounded-lg px-2.5 hover:opacity-80"
                    style={{ border: '1px solid var(--app-border)', color: 'var(--text-secondary)' }}
                >
                    <Plus size={12} />
                    {t('cfg.statusOverview.pickExtraBtn')}
                </button>
            </div>
            {p.hint && (
                <p className={`${hintCls} mt-1`} style={hintStyle}>
                    {p.hint}
                </p>
            )}
        </div>
    );

    /** "Zusätzliche … Datenpunkte": ids or /regex/ that join a category whatever their role. */
    const extraField = (
        key:
            | 'batteryExtraPatterns'
            | 'alarmExtraPatterns'
            | 'windowExtraPatterns'
            | 'lightExtraPatterns'
            | 'updateExtraPatterns',
        label: string,
        placeholder: string,
        hint: string,
        attr: Record<string, string> = {},
    ) =>
        patternField({
            attr: { 'data-extra-patterns': key, ...attr },
            label: t('cfg.statusOverview.extraLabel', { label }),
            value: o[key] ?? '',
            onChange: (v) => set({ [key]: v || undefined }),
            placeholder,
            hint,
        });

    const catBody = (cat: CategoryKey, goTo: (key: string) => void) => {
        switch (cat) {
            case 'window':
                return (
                    <>
                        <CatColor cat="window" />
                        {extraField(
                            'windowExtraPatterns',
                            t('cfg.statusOverview.window.extra'),
                            'mqtt.0.shelly., /.contact$/',
                            t('cfg.statusOverview.window.extraHint'),
                        )}
                    </>
                );
            case 'battery':
                return (
                    <>
                        <CatColor cat="battery" />
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.statusOverview.battery.kinds')}
                            </label>
                            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                                {BATTERY_KINDS.map((k) => (
                                    <Toggle
                                        key={k}
                                        checked={batteryKinds.includes(k)}
                                        onChange={(v) => {
                                            const next = BATTERY_KINDS.filter((x) =>
                                                x === k ? v : batteryKinds.includes(x),
                                            );
                                            const isDefault =
                                                next.length === DEFAULT_BATTERY_KINDS.length &&
                                                next.every((x) => DEFAULT_BATTERY_KINDS.includes(x));
                                            set({ batteryKinds: isDefault ? undefined : next });
                                        }}
                                        label={t(BATTERY_KIND_LABELS[k])}
                                    />
                                ))}
                            </div>
                            <p className={hintCls} style={hintStyle}>
                                {t('cfg.statusOverview.battery.kindsHint')}
                            </p>
                        </div>
                        <Unavailable
                            reason={
                                batteryKinds.includes('bool') ? undefined : t('cfg.statusOverview.battery.onlyBool')
                            }
                        >
                            <Toggle
                                checked={o.includeLowbatBoolean !== false}
                                onChange={(v) => set({ includeLowbatBoolean: v })}
                                label={t('cfg.statusOverview.battery.lowbatByName')}
                            />
                        </Unavailable>
                        {extraField(
                            'batteryExtraPatterns',
                            t('cfg.statusOverview.battery.extra'),
                            'mqtt.0.shelly., /.battery$/',
                            t('cfg.statusOverview.battery.extraHint'),
                            { 'data-battery-extra': '' },
                        )}
                        <div className="flex gap-3 items-start">
                            <div className="flex-1">
                                <Unavailable
                                    reason={
                                        batteryKinds.includes('percent')
                                            ? undefined
                                            : t('cfg.statusOverview.battery.onlyPercent')
                                    }
                                >
                                    <label className={labelCls} style={labelStyle}>
                                        {t('cfg.statusOverview.battery.thresholdPct')}
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={100}
                                        value={o.batteryThreshold ?? 20}
                                        onChange={(e) =>
                                            set({
                                                batteryThreshold: e.target.value ? Number(e.target.value) : undefined,
                                            })
                                        }
                                        className={inputCls}
                                        style={inputStyle}
                                    />
                                </Unavailable>
                            </div>
                            <div className="flex-1">
                                <Unavailable
                                    reason={hasVoltKind ? undefined : t('cfg.statusOverview.battery.onlyVolt')}
                                >
                                    <label className={labelCls} style={labelStyle}>
                                        {t('cfg.statusOverview.battery.thresholdVolt')}
                                    </label>
                                    <input
                                        type="number"
                                        min={0.1}
                                        max={60}
                                        step={0.05}
                                        value={o.batteryVoltThreshold ?? DEFAULT_BATTERY_VOLT_THRESHOLD}
                                        onChange={(e) =>
                                            set({
                                                batteryVoltThreshold: e.target.value
                                                    ? Number(e.target.value)
                                                    : undefined,
                                            })
                                        }
                                        className={inputCls}
                                        style={inputStyle}
                                    />
                                </Unavailable>
                            </div>
                            <div className="flex-1">
                                <Unavailable
                                    reason={hasVoltKind ? undefined : t('cfg.statusOverview.battery.onlyVolt')}
                                >
                                    <label
                                        className={labelCls}
                                        style={labelStyle}
                                        title={t('cfg.statusOverview.battery.threshold1CellTitle')}
                                    >
                                        {t('cfg.statusOverview.battery.threshold1Cell')}
                                    </label>
                                    <input
                                        type="number"
                                        min={0.1}
                                        max={1.6}
                                        step={0.05}
                                        value={o.batteryVoltThreshold1Cell ?? DEFAULT_BATTERY_VOLT_THRESHOLD_1CELL}
                                        onChange={(e) =>
                                            set({
                                                batteryVoltThreshold1Cell: e.target.value
                                                    ? Number(e.target.value)
                                                    : undefined,
                                            })
                                        }
                                        className={inputCls}
                                        style={inputStyle}
                                    />
                                </Unavailable>
                            </div>
                        </div>
                        {hasVoltKind && (
                            <p className={hintCls} style={hintStyle}>
                                {t('cfg.statusOverview.battery.threshold1CellHint')}
                            </p>
                        )}
                        <Toggle
                            checked={o.batteryTypeEnabled !== false}
                            onChange={(v) => set({ batteryTypeEnabled: v ? undefined : false })}
                            label={t('cfg.statusOverview.battery.showType')}
                        />
                        <p className={hintCls} style={hintStyle}>
                            {t('cfg.statusOverview.battery.typeHint')}
                        </p>
                        <button onClick={() => goTo('batteries')} className={jumpBtnCls} style={jumpBtnStyle}>
                            {t('cfg.statusOverview.battery.assignTypes')}
                        </button>
                        {latchToggle('battery')}
                    </>
                );
            case 'light':
                return (
                    <>
                        <CatColor cat="light" />
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.statusOverview.light.scope')}
                            </label>
                            <select
                                value={lightScope}
                                onChange={(e) => set({ lightRoleScope: e.target.value as 'light' | 'all' })}
                                className={inputCls}
                                style={inputStyle}
                            >
                                <option value="light">{t('cfg.statusOverview.light.scopeLight')}</option>
                                <option value="all">{t('cfg.statusOverview.light.scopeAll')}</option>
                            </select>
                        </div>
                        <Unavailable reason={lightScope === 'all' ? undefined : t('cfg.statusOverview.light.onlyAll')}>
                            <Toggle
                                checked={!!o.lightsOnlyFunction}
                                onChange={(v) => set({ lightsOnlyFunction: v })}
                                label={t('cfg.statusOverview.light.onlyFunction')}
                            />
                        </Unavailable>
                        <Toggle
                            checked={o.lightIncludeDimmers !== false}
                            onChange={(v) => set({ lightIncludeDimmers: v })}
                            label={t('cfg.statusOverview.light.dimmers')}
                        />
                        {extraField(
                            'lightExtraPatterns',
                            t('cfg.statusOverview.light.extra'),
                            'mqtt.0.shelly., /.light.0.on$/',
                            t('cfg.statusOverview.light.extraHint'),
                        )}
                    </>
                );
            case 'alarm':
                return (
                    <>
                        <CatColor cat="alarm" />
                        {extraField(
                            'alarmExtraPatterns',
                            t('cfg.statusOverview.alarm.extra'),
                            '/.sensor.flood$/',
                            t('cfg.statusOverview.alarm.extraHint'),
                        )}
                        {latchToggle('alarm')}
                    </>
                );
            case 'unreach':
                return (
                    <>
                        <CatColor cat="unreach" />
                        <p className={hintCls} style={hintStyle}>
                            {t('cfg.statusOverview.unreach.hint')}
                        </p>
                        {patternField({
                            attr: { 'data-extra-patterns': 'offlineExtraPatterns' },
                            label: t('cfg.statusOverview.unreach.extra'),
                            value: offlineExtraPatterns,
                            onChange: (v) => updateFrontend({ offlineExtraPatterns: v }),
                            placeholder: '.UNREACHABLE, /\\.offline$/',
                        })}
                        <Toggle
                            checked={offlineInvert}
                            onChange={(v) => updateFrontend({ offlineInvert: v })}
                            label={t('cfg.statusOverview.unreach.invert')}
                        />
                        {latchToggle('unreach')}
                    </>
                );
            case 'update':
                return (
                    <>
                        <CatColor cat="update" />
                        <p className={hintCls} style={hintStyle}>
                            {t('cfg.statusOverview.update.hint')}
                        </p>
                        {extraField(
                            'updateExtraPatterns',
                            t('cfg.statusOverview.update.extra'),
                            '/.info.update$/',
                            t('cfg.statusOverview.update.extraHint'),
                        )}
                    </>
                );
        }
    };

    const categoriesTab = (goTo: (key: string) => void) => (
        <div className="flex flex-wrap gap-3 items-start">
            <div className="w-[230px] max-w-full shrink-0 space-y-1" data-status-cat-list>
                {CATEGORY_ORDER.map((cat) => {
                    const on = catEnabled(cat);
                    const sel = cat === selCat;
                    return (
                        <div
                            key={cat}
                            data-status-cat={cat}
                            className="flex items-center gap-2 rounded-lg px-2.5 py-2"
                            style={{
                                background: sel ? 'var(--accent)' : 'var(--app-bg)',
                                border: `1px solid ${sel ? 'var(--accent)' : 'var(--app-border)'}`,
                            }}
                        >
                            <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{
                                    background: o.categoryColors?.[cat] || DEFAULT_CAT_HEX[cat],
                                    opacity: on ? 1 : 0.35,
                                    boxShadow: sel ? '0 0 0 1px #fff' : undefined,
                                }}
                            />
                            <button
                                onClick={() => setSelCat(cat)}
                                className="flex-1 min-w-0 text-left text-xs truncate"
                                style={{ color: sel ? '#fff' : 'var(--text-primary)', opacity: on || sel ? 1 : 0.6 }}
                            >
                                {t(CAT_LABEL[cat])}
                            </button>
                            <Switch
                                checked={on}
                                onChange={(v) => set({ [CAT_OPTION[cat]]: v })}
                                label={t(on ? 'cfg.statusOverview.catSwitchOff' : 'cfg.statusOverview.catSwitchOn', {
                                    cat: t(CAT_LABEL[cat]),
                                })}
                                onAccent={sel}
                            />
                        </div>
                    );
                })}
            </div>
            <div
                className="flex-1 min-w-[280px] rounded-lg p-3 space-y-2.5"
                style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                data-status-cat-detail={selCat}
            >
                {/* Switched in the list on the left - here only the name, no second switch. */}
                <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {t(CAT_LABEL[selCat])}
                </h3>
                <Unavailable reason={catEnabled(selCat) ? undefined : t('cfg.statusOverview.catOff')}>
                    <div className="space-y-2.5" style={catEnabled(selCat) ? undefined : { pointerEvents: 'none' }}>
                        {catBody(selCat, goTo)}
                    </div>
                </Unavailable>
            </div>
        </div>
    );

    const anyLatch = LATCH_TOGGLES.some(({ cat }) => catOn(cat) && latchOn(cat));
    const merklisteTab = (goTo: (key: string) => void) => (
        <div className="space-y-2.5 aura-status-merkliste">
            <p className={hintCls} style={hintStyle}>
                {t('cfg.statusOverview.latch.intro')}
            </p>
            <SubGroup title={t('cfg.statusOverview.latch.remembered')} count={latchSummary}>
                <div className="flex flex-wrap gap-1.5" data-latch-summary>
                    {LATCH_TOGGLES.map(({ cat, short }) => {
                        const on = catOn(cat) && latchOn(cat);
                        return (
                            <button
                                key={cat}
                                data-latch-jump={cat}
                                onClick={() => {
                                    setSelCat(cat);
                                    goTo('categories');
                                    setLatchFlash((f) => ({ cat, n: (f?.n ?? 0) + 1 }));
                                }}
                                className="text-[11px] rounded-full px-2 py-0.5"
                                title={
                                    catOn(cat)
                                        ? t('cfg.statusOverview.latch.jumpTitle')
                                        : t('cfg.statusOverview.catOff')
                                }
                                style={{
                                    background: on ? 'var(--accent)' : 'transparent',
                                    color: on ? '#fff' : 'var(--text-secondary)',
                                    border: `1px solid ${on ? 'var(--accent)' : 'var(--app-border)'}`,
                                    opacity: catOn(cat) ? 1 : 0.5,
                                }}
                            >
                                {t('cfg.statusOverview.latch.chip', {
                                    cat: t(short),
                                    state: on
                                        ? t('cfg.statusOverview.latch.on')
                                        : t('cfg.statusOverview.latch.summaryOff'),
                                })}
                            </button>
                        );
                    })}
                </div>
                <p className={hintCls} style={hintStyle}>
                    {t('cfg.statusOverview.latch.switchHint')}
                </p>
            </SubGroup>
            <SubGroup title={t('cfg.statusOverview.latch.common')}>
                <Unavailable reason={anyLatch ? undefined : t('cfg.statusOverview.latch.needOne')}>
                    <div className="space-y-2" style={anyLatch ? undefined : { pointerEvents: 'none' }}>
                        <div className="flex gap-3">
                            <div className="flex-1">
                                <label className={labelCls} style={labelStyle}>
                                    {t('cfg.statusOverview.latch.snoozeDays')}
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    max={60}
                                    value={o.latchSnoozeDays ?? 2}
                                    onChange={(e) =>
                                        set({ latchSnoozeDays: e.target.value ? Number(e.target.value) : undefined })
                                    }
                                    className={inputCls}
                                    style={inputStyle}
                                />
                            </div>
                            <div className="flex-1">
                                <label className={labelCls} style={labelStyle}>
                                    {t('cfg.statusOverview.latch.recheckDays')}
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    max={90}
                                    value={o.latchRecheckDays ?? 7}
                                    onChange={(e) =>
                                        set({
                                            latchRecheckDays:
                                                e.target.value === '' ? undefined : Number(e.target.value),
                                        })
                                    }
                                    className={inputCls}
                                    style={inputStyle}
                                />
                            </div>
                        </div>
                        <p className={hintCls} style={hintStyle}>
                            {t('cfg.statusOverview.latch.recheckHint')}
                        </p>
                        <Toggle
                            checked={o.latchConfirm !== false}
                            onChange={(v) => set({ latchConfirm: v ? undefined : false })}
                            label={t('cfg.statusOverview.latch.confirm')}
                        />
                        <div data-mark-snoozed>
                            <Unavailable
                                reason={
                                    config.layout === 'twoline' ? undefined : t('cfg.statusOverview.latch.onlyTwoLine')
                                }
                            >
                                <Toggle
                                    checked={!!o.markSnoozed}
                                    onChange={(v) => set({ markSnoozed: v || undefined })}
                                    label={t('cfg.statusOverview.latch.markSnoozed')}
                                />
                            </Unavailable>
                        </div>
                    </div>
                </Unavailable>
            </SubGroup>
            <SubGroup title={t('cfg.statusOverview.ignore.title')}>
                <div className="space-y-2" data-ignore-settings>
                    <Toggle
                        checked={!!o.latchIgnore}
                        onChange={(v) => set({ latchIgnore: v || undefined })}
                        label={t('cfg.statusOverview.ignore.button')}
                    />
                    <p className={hintCls} style={hintStyle}>
                        {t('cfg.statusOverview.ignore.hint')}
                    </p>
                    <Toggle
                        checked={!!o.showIgnored}
                        onChange={(v) => set({ showIgnored: v || undefined })}
                        label={t('cfg.statusOverview.ignore.show')}
                    />
                </div>
            </SubGroup>
            <SubGroup title={t('cfg.statusOverview.buttonColors')}>
                <div className="flex flex-wrap gap-4" data-latch-action-colors>
                    {LATCH_ACTION_COLOR_FIELDS.map(({ key, labelKey, fallback }) => {
                        const custom = o.latchActionColors?.[key];
                        return (
                            <div key={key}>
                                <span className="block text-[11px] mb-0.5" style={labelStyle}>
                                    {t(labelKey)}
                                </span>
                                <div className="flex items-center gap-2">
                                    <ColorPicker
                                        value={custom || fallback}
                                        onChange={(v) => setLatchActionColor(key, v)}
                                        className="w-8 h-7 rounded cursor-pointer p-0.5"
                                        style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                    />
                                    {custom ? (
                                        <button
                                            onClick={() => setLatchActionColor(key, null)}
                                            className="text-[11px] hover:opacity-80"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.statusOverview.resetDefault')}
                                        </button>
                                    ) : (
                                        <span
                                            className="text-[11px]"
                                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                        >
                                            {t('cfg.statusOverview.default')}
                                        </span>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </SubGroup>
        </div>
    );

    const filterField = (
        key: 'filterRooms' | 'filterFuncs' | 'filterAdapters' | 'excludeIdPatterns',
        label: string,
        placeholder: string,
    ) => (
        <div>
            <label className={labelCls} style={labelStyle}>
                {label}
            </label>
            <input
                type="text"
                value={o[key] ?? ''}
                onChange={(e) => set({ [key]: e.target.value || undefined })}
                placeholder={placeholder}
                className={inputCls}
                style={inputStyle}
            />
        </div>
    );
    const datapointsTab = (
        <>
            <SubGroup title={t('cfg.statusOverview.filter.title')}>
                <div className="grid gap-2 sm:grid-cols-2">
                    {filterField(
                        'filterRooms',
                        t('cfg.statusOverview.filter.rooms'),
                        t('cfg.statusOverview.filter.roomsPlaceholder'),
                    )}
                    {filterField(
                        'filterFuncs',
                        t('cfg.statusOverview.filter.funcs'),
                        t('cfg.statusOverview.filter.funcsPlaceholder'),
                    )}
                    {filterField('filterAdapters', t('cfg.statusOverview.filter.adapters'), 'zigbee.0, hm-rpc.0')}
                    {filterField(
                        'excludeIdPatterns',
                        t('cfg.statusOverview.filter.exclude'),
                        'homee.0., .info., _REMOTE_',
                    )}
                </div>
            </SubGroup>
            <SubGroup
                title={t('cfg.statusOverview.found.title')}
                count={excludedCount ? t('cfg.statusOverview.found.hidden', { n: excludedCount }) : undefined}
            >
                <p className={hintCls} style={hintStyle}>
                    {t('cfg.statusOverview.found.hint')}
                </p>
                <StatusDatapointsEditor
                    initialMode={dpMode}
                    found={found}
                    excludeIds={o.excludeIds}
                    onChange={(v) => set({ excludeIds: v })}
                />
            </SubGroup>
        </>
    );

    const rowsTab = (
        <SubGroup title={t('cfg.statusOverview.rows.title')} className="aura-status-rowparts">
            <StatusRowPartsEditor opts={o} layout={config.layout ?? 'default'} set={set} />
        </SubGroup>
    );

    const actionsTab = (
        <>
            <SubGroup
                title={t('cfg.statusOverview.actions.title')}
                count={rowActionCount ? buttonCount : t('cfg.statusOverview.actions.none')}
                className="aura-status-row-actions"
            >
                <p className={hintCls} style={hintStyle}>
                    {t('cfg.statusOverview.actions.hint')}
                </p>
                <StatusRowActionsEditor actions={o.rowActions ?? []} onChange={(v) => set({ rowActions: v })} />
            </SubGroup>
            <SubGroup title={t('cfg.statusOverview.rowClick')} className="aura-status-row-click">
                <RowClickSection config={config} opts={o} onChange={set} bare />
            </SubGroup>
        </>
    );

    // Three ways to change a name, laid out general → specific with one shared preview on top.
    const ruleCount = o.nameFilters?.length ?? 0;
    const detectedNames = Object.fromEntries(samples.map((s) => [s.id, s.name]));
    const namesTab = (
        <>
            <div
                className="rounded-lg p-2.5 space-y-1.5"
                style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
            >
                <div className="grid grid-cols-2 gap-3 text-[11px] font-semibold" style={labelStyle}>
                    <span>{t('cfg.statusOverview.names.detected')}</span>
                    <span>{t('cfg.statusOverview.names.shown')}</span>
                </div>
                <NamePreview
                    samples={namedSamples}
                    sampleTotal={sampleTotal}
                    pattern={o.namePattern}
                    rules={o.nameFilters}
                    detected={detectedNames}
                />
            </div>
            <NameStep n={1} title={t('cfg.statusOverview.names.step1')} text={t('cfg.statusOverview.names.step1Text')}>
                <NamePatternField pattern={o.namePattern} onChange={set} />
            </NameStep>
            <NameStep
                n={2}
                title={t('cfg.statusOverview.names.step2')}
                count={
                    ruleCount
                        ? ruleCount === 1
                            ? t('cfg.statusOverview.names.rules.one')
                            : t('cfg.statusOverview.names.rules.other', { n: ruleCount })
                        : t('cfg.statusOverview.names.noRules')
                }
                text={t('cfg.statusOverview.names.step2Text')}
                foldable
                defaultOpen={ruleCount > 0}
            >
                <Suspense
                    fallback={
                        <div className="text-xs" style={labelStyle}>
                            {t('cfg.statusOverview.loading')}
                        </div>
                    }
                >
                    <NameFilterEditor
                        rules={o.nameFilters ?? []}
                        pattern={o.namePattern}
                        samples={namedSamples}
                        sampleTotal={sampleTotal}
                        onChange={(next) => set({ nameFilters: next.length ? next : undefined })}
                        hidePreview
                    />
                </Suspense>
            </NameStep>
            <NameStep
                n={3}
                title={t('cfg.statusOverview.names.step3')}
                count={
                    namedCount
                        ? namedCount === 1
                            ? t('cfg.statusOverview.names.devices.one')
                            : t('cfg.statusOverview.names.devices.other', { n: namedCount })
                        : undefined
                }
                text={t('cfg.statusOverview.names.step3Text')}
            >
                <DeviceNamesEditor devices={devices} names={o.deviceNames} onChange={(v) => set({ deviceNames: v })} />
            </NameStep>
        </>
    );

    const tabs: TabbedConfigTab[] = [
        {
            key: 'categories',
            label: t('cfg.statusOverview.tab.categories', { n: activeCatCount }),
            node: categoriesTab,
        },
        {
            key: 'datapoints',
            label: openDupes.size
                ? t('cfg.statusOverview.tab.datapointsDupes', { n: openDupes.size })
                : t('cfg.statusOverview.tab.datapoints'),
            node: datapointsTab,
        },
        { key: 'latch', label: t('cfg.statusOverview.latch.title'), node: merklisteTab },
        { key: 'rows', label: t('cfg.statusOverview.rows.title'), node: rowsTab },
        {
            key: 'actions',
            label: rowActionCount
                ? t('cfg.statusOverview.tab.actionsCount', { n: rowActionCount })
                : t('cfg.statusOverview.actions.title'),
            node: actionsTab,
        },
        { key: 'names', label: t('cfg.statusOverview.tab.names'), node: namesTab },
    ];
    if (o.catBattery !== false)
        tabs.push({
            key: 'batteries',
            label: t('cfg.statusOverview.tab.batteries'),
            node: (
                <Suspense
                    fallback={
                        <div className="p-8 text-sm" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.statusOverview.loading')}
                        </div>
                    }
                >
                    <AdminBatteries />
                </Suspense>
            ),
        });

    const cfgSummary = [
        t('cfg.statusOverview.summary.cats', { n: activeCatCount, total: CATEGORY_ORDER.length }),
        excludedCount ? t('cfg.statusOverview.found.hidden', { n: excludedCount }) : null,
        t('cfg.statusOverview.summary.latch', { state: latchSummary }),
        rowActionCount ? buttonCount : null,
    ]
        .filter(Boolean)
        .join(' · ');

    return (
        <div className="space-y-2.5">
            {pickExtra && (
                <DatapointPicker
                    currentValue=""
                    multiSelect
                    onMultiSelect={(picks) => {
                        pickExtra.apply(
                            appendPatternIds(
                                pickExtra.value,
                                picks.map((d) => d.id),
                            ),
                        );
                        setPickExtra(null);
                    }}
                    onSelect={(id) => {
                        pickExtra.apply(appendPatternIds(pickExtra.value, [id]));
                        setPickExtra(null);
                    }}
                    onClose={() => setPickExtra(null)}
                />
            )}
            {openDupes.size > 0 && (
                <div
                    className="rounded-lg px-2.5 py-2 space-y-1.5"
                    style={{
                        border: '1px solid var(--accent)',
                        background: 'color-mix(in srgb, var(--accent) 10%, transparent)',
                    }}
                    data-status-dupe-hint
                >
                    <p className="text-xs" style={{ color: 'var(--text-primary)' }}>
                        {t('cfg.statusOverview.dupeHint.text', { n: openDupes.size })}
                    </p>
                    <p className={hintCls} style={hintStyle}>
                        {t('cfg.statusOverview.dupeHint.sub')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                        <button
                            type="button"
                            onClick={() => hideDupeSide('aliases')}
                            className={jumpBtnCls}
                            style={jumpBtnStyle}
                            data-status-dupe-hide="aliases"
                        >
                            {t('cfg.statusOverview.dupeHint.hideAliases')}
                        </button>
                        <button
                            type="button"
                            onClick={() => hideDupeSide('originals')}
                            className={jumpBtnCls}
                            style={jumpBtnStyle}
                            data-status-dupe-hide="originals"
                        >
                            {t('cfg.statusOverview.dupeHint.hideOriginals')}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setDpMode('dupes');
                                openConfig('datapoints');
                            }}
                            className={jumpBtnCls}
                            style={jumpBtnStyle}
                            data-status-dupe-show
                        >
                            {t('cfg.statusOverview.dupeHint.show')}
                        </button>
                    </div>
                </div>
            )}
            <VisibleFieldsSection fields={visibleFields} values={o as Record<string, unknown>} onChange={setVisible} />
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <div>
                    <button
                        ref={cfgBtnRef}
                        onClick={() => openConfig()}
                        data-status-config-open
                        className="w-full flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-2 hover:opacity-80 transition-opacity"
                        style={{ background: 'var(--accent)', color: '#fff' }}
                    >
                        <SlidersHorizontal size={13} /> {t('cfg.statusOverview.configure')}
                    </button>
                    <p className={`${hintCls} mt-1`} style={hintStyle} data-status-config-summary>
                        {cfgSummary}
                    </p>
                    <p className={`${hintCls} mt-1`} style={hintStyle}>
                        {t('cfg.statusOverview.configureHint')}
                    </p>
                </div>
                <SubGroup title={t('cfg.statusOverview.publish')}>
                    <PublishSection widgetId={config.id} opts={o} setOpts={set} kind="status" />
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                <div className="space-y-2 mt-2">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.statusOverview.align')}
                        </label>
                        <select
                            value={o.contentAlign ?? 'left'}
                            onChange={(e) =>
                                set({
                                    contentAlign:
                                        e.target.value === 'left' ? undefined : (e.target.value as 'center' | 'right'),
                                })
                            }
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="left">{t('cfg.statusOverview.align.left')}</option>
                            <option value="center">{t('wf.edit.alignCenter')}</option>
                            <option value="right">{t('cfg.statusOverview.align.right')}</option>
                        </select>
                    </div>
                    {config.layout === 'card' && (
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.statusOverview.cardMinWidth')}
                            </label>
                            <input
                                type="number"
                                min={60}
                                max={400}
                                step={10}
                                value={o.cardMinWidth ?? 96}
                                onChange={(e) =>
                                    set({ cardMinWidth: e.target.value ? Number(e.target.value) : undefined })
                                }
                                className={inputCls}
                                style={inputStyle}
                            />
                        </div>
                    )}
                    {config.layout === 'columns' && (
                        <div data-status-light-tap-off>
                            <Toggle
                                checked={o.lightTapOff !== false}
                                // On is the default — store nothing for it.
                                onChange={(v) => set({ lightTapOff: v ? undefined : false })}
                                label={t('cfg.statusOverview.lightTapOff')}
                            />
                            <p className={`${hintCls} mt-1`} style={hintStyle}>
                                {t('cfg.statusOverview.lightTapOffHint')}
                            </p>
                            {o.lightTapOff !== false && (
                                <div className="mt-2">
                                    <ConfirmActionFields
                                        options={o as Record<string, unknown>}
                                        setO={(patch) => set(patch)}
                                        hintText={t('cfg.statusOverview.lightConfirmHint')}
                                        placeholder={t('widget.confirm.defaultPrompt')}
                                    />
                                </div>
                            )}
                        </div>
                    )}
                    {config.layout === 'card' && (
                        <div data-card-text-wrap>
                            <Toggle
                                checked={o.cardTextWrap === true}
                                onChange={(v) => set({ cardTextWrap: v || undefined })}
                                label={t('cfg.statusOverview.cardTextWrap')}
                            />
                        </div>
                    )}
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.statusOverview.valueFilter')}
                        </label>
                        <select
                            value={o.valueFilter ?? 'alerts'}
                            onChange={(e) => set({ valueFilter: e.target.value as 'alerts' | 'all' })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="alerts">{t('cfg.statusOverview.valueFilter.alerts')}</option>
                            <option value="all">{t('cfg.statusOverview.valueFilter.all')}</option>
                        </select>
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.statusOverview.maxRows')}
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            value={o.maxRows ?? 0}
                            onChange={(e) => set({ maxRows: Number(e.target.value) || undefined })}
                            className={inputCls}
                            style={inputStyle}
                        />
                        <p className={`${hintCls} mt-1`} style={hintStyle}>
                            {t('cfg.statusOverview.maxRowsHint')}
                        </p>
                    </div>
                    {config.layout === 'history' && (
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.statusOverview.maxAgeDays')}
                            </label>
                            <input
                                type="number"
                                min={0}
                                max={3650}
                                step={1}
                                value={o.maxAgeDays ?? 0}
                                onChange={(e) => set({ maxAgeDays: Number(e.target.value) || undefined })}
                                className={inputCls}
                                style={inputStyle}
                            />
                            <p className={`${hintCls} mt-1`} style={hintStyle}>
                                {t('cfg.statusOverview.maxAgeDaysHint')}
                            </p>
                        </div>
                    )}
                    {config.layout !== 'history' && (
                        <Unavailable
                            reason={
                                ['count', 'compact', 'card', 'minimal'].includes(config.layout ?? 'default')
                                    ? t('cfg.statusOverview.catCount.onlyLayouts')
                                    : undefined
                            }
                        >
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.statusOverview.catCount')}
                            </label>
                            <select
                                value={o.categoryCount ?? 'hints'}
                                onChange={(e) =>
                                    set({
                                        categoryCount:
                                            e.target.value === 'hints'
                                                ? undefined
                                                : (e.target.value as 'devices' | 'both'),
                                    })
                                }
                                className={inputCls}
                                style={inputStyle}
                                data-status-category-count
                            >
                                <option value="hints">{t('cfg.statusOverview.catCount.hints')}</option>
                                <option value="devices">{t('cfg.statusOverview.catCount.devices')}</option>
                                <option value="both">{t('cfg.statusOverview.catCount.both')}</option>
                            </select>
                            <p className={`${hintCls} mt-1`} style={hintStyle}>
                                {t('cfg.statusOverview.catCount.hint')}
                            </p>
                        </Unavailable>
                    )}
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.statusOverview.sort')}
                        </label>
                        <select
                            value={o.sortBy ?? 'severity'}
                            onChange={(e) => set({ sortBy: e.target.value as 'severity' | 'room' })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="severity">{t('cfg.statusOverview.sort.severity')}</option>
                            <option value="room">{t('cfg.statusOverview.sort.room')}</option>
                        </select>
                        <p className={`${hintCls} mt-1`} style={hintStyle}>
                            {t('cfg.statusOverview.sort.hint')}
                        </p>
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.statusOverview.sortThen')}
                        </label>
                        <select
                            value={o.sortThen && o.sortThen !== (o.sortBy ?? 'severity') ? o.sortThen : 'name'}
                            onChange={(e) => set({ sortThen: e.target.value as StatusSortThen })}
                            className={inputCls}
                            style={inputStyle}
                            data-status-sort-then
                        >
                            <option value="name">{t('cfg.statusOverview.sort.name')}</option>
                            {(o.sortBy ?? 'severity') !== 'room' && (
                                <option value="room">{t('cfg.statusOverview.sort.room')}</option>
                            )}
                            {o.sortBy === 'room' && (
                                <option value="severity">{t('cfg.statusOverview.sort.severity')}</option>
                            )}
                        </select>
                        <p className={`${hintCls} mt-1`} style={hintStyle}>
                            {t('cfg.statusOverview.sortThen.hint')}
                        </p>
                    </div>
                    <button onClick={() => openConfig('rows')} className={jumpBtnCls} style={jumpBtnStyle}>
                        {t('cfg.statusOverview.jump.rows')}
                    </button>
                    <button
                        onClick={() => openConfig('actions')}
                        className={`${jumpBtnCls} ml-1.5`}
                        style={jumpBtnStyle}
                    >
                        {t('cfg.statusOverview.jump.actions')}
                    </button>
                    <button onClick={() => openConfig('names')} className={`${jumpBtnCls} ml-1.5`} style={jumpBtnStyle}>
                        {t('cfg.statusOverview.jump.names', { count: namedCount ? ` (${namedCount})` : '' })}
                    </button>
                </div>
            </ConfigSection>

            {cfgTab && (
                <TabbedConfigModal
                    title={t('cfg.statusOverview.configure')}
                    storageKey="aura-status-config-modal"
                    tabs={tabs}
                    active={tabs.some((tb) => tb.key === cfgTab) ? cfgTab : 'categories'}
                    onActiveChange={(k) => setCfgTab(k as StatusTab)}
                    onClose={() => {
                        setCfgTab(null);
                        setDpMode('all');
                        // The dialog portals out of the panel - hand the focus back to the trigger.
                        cfgBtnRef.current?.focus();
                    }}
                />
            )}
        </div>
    );
}
