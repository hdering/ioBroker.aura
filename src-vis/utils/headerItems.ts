/**
 * Header items (issue #676): extra values in a widget's header — a free datapoint, a
 * value the widget already has, or a text with bindings — each on one of five slots:
 *
 *   [icon] Title           [r1-center]           [r1-right]
 *   [r2-left]              [r2-center]           [r2-right]     ← only when used
 *
 * The folded card draws them in its own header (WidgetFrame); expanded, the widget
 * places them into its own title row (components/layout/HeaderSlotsContext). The
 * values have to work without the widget body: it is not even mounted while folded. Everything a
 * value needs is therefore derived here from the stored config plus the live states
 * the frame subscribes to — the list aggregates run over `options.entries`, which the
 * dynamic list persists, exactly like the list tokens of markers and conditions.
 *
 * Pure logic, testable without a browser (tools/tests/header-items-logic.mjs).
 */
import type {
    WidgetHeaderButton,
    WidgetHeaderItem,
    WidgetHeaderSource,
    WidgetHeaderSlot,
    WidgetConfig,
} from '../types';
import type { TranslationKey } from '../i18n';
import { extractTemplateDpRefs } from './htmlTemplate';
import { computeListStats } from './listStats';
import { isActiveVal } from './groupTargets';
import { applyValueTransform } from './valueTransform';
import {
    applySourceValues,
    clauseSourceRefs,
    evaluateConditionWithSource,
    widgetSourceCtx,
    type DpSourceCtx,
} from './conditionSources';
import type { ValueTransformSettings } from './valueTransform';
import { TIMER_HEADER_KEYS, TIMER_HEADER_VAR, timerRunIds, timerTargets } from './timerStatus';

export const HEADER_SLOTS: readonly WidgetHeaderSlot[] = [
    'r1-left',
    'r1-center',
    'r1-right',
    'r2-left',
    'r2-center',
    'r2-right',
];
export const DEFAULT_HEADER_SLOT: WidgetHeaderSlot = 'r1-right';
const SOURCES: readonly WidgetHeaderSource[] = ['dp', 'widget', 'text', 'action', 'button'];

/** The stored items, with anything malformed dropped and an unknown slot moved right. */
export function headerItems(options: Record<string, unknown> | undefined): WidgetHeaderItem[] {
    const raw = options?.headerItems;
    if (!Array.isArray(raw)) return [];
    return raw
        .filter(
            (x): x is WidgetHeaderItem =>
                !!x &&
                typeof x === 'object' &&
                typeof (x as WidgetHeaderItem).id === 'string' &&
                SOURCES.includes((x as WidgetHeaderItem).source),
        )
        .map((x) => (HEADER_SLOTS.includes(x.slot) ? x : { ...x, slot: DEFAULT_HEADER_SLOT }));
}

// ── Time-switch status entries (#1075) ───────────────────────────────────────
// Ordinary header items — visible, movable and deletable in the header editor —
// that a time switch gets once: on creation, by the load migration for timers that
// fold, or from the editor's "Schaltstatus einfügen" button. The marker option
// `timerStatusSeeded` keeps the migration from bringing back items the user deleted.

export const TIMER_STATUS_SEEDED = 'timerStatusSeeded';

/** The two status entries: next switching, then the target state as a chip at the right edge. */
export function timerStatusItems(existing: WidgetHeaderItem[] = []): WidgetHeaderItem[] {
    const taken = new Set(existing.map((i) => i.id));
    const freeId = (base: string) => {
        let id = base;
        for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
        taken.add(id);
        return id;
    };
    return [
        {
            id: freeId('hi-timer-next'),
            source: 'widget',
            widgetValue: 'timer:next',
            slot: 'r1-right',
            show: 'collapsed',
        },
        {
            id: freeId('hi-timer-target'),
            source: 'widget',
            widgetValue: 'timer:target',
            slot: 'r1-right',
            show: 'collapsed',
            chip: true,
        },
    ];
}

/**
 * Options with the status entries added and the marker set. Already marked, or
 * already showing timer values of its own: only the marker is set.
 */
export function withTimerStatusItems(options: Record<string, unknown> | undefined): Record<string, unknown> {
    const o = options ?? {};
    if (o[TIMER_STATUS_SEEDED] === true) return o;
    const stored = headerItems(o);
    if (stored.some(itemUsesTimer)) return { ...o, [TIMER_STATUS_SEEDED]: true };
    const raw = Array.isArray(o.headerItems) ? (o.headerItems as unknown[]) : [];
    return { ...o, headerItems: [...raw, ...timerStatusItems(stored)], [TIMER_STATUS_SEEDED]: true };
}

/**
 * Load migration: a stored time switch that folds and was never seeded gets the
 * status entries. Every other widget comes back unchanged (same object).
 */
export function migrateTimerStatusItems<T extends Pick<WidgetConfig, 'type' | 'options'>>(w: T): T {
    if (w.type !== 'timer') return w;
    const o = w.options ?? {};
    if (o[TIMER_STATUS_SEEDED] === true || o.defaultCollapsed !== true) return w;
    return { ...w, options: withTimerStatusItems(o) };
}

export function headerItemVisible(item: WidgetHeaderItem, collapsed: boolean): boolean {
    const show = item.show ?? 'always';
    if (show === 'always') return true;
    return (show === 'collapsed') === collapsed;
}

/** Whether the expanded widget shows header items — a group keeps its header bar for them (#832). */
export function hasExpandedHeaderItems(options: Record<string, unknown> | undefined): boolean {
    return headerItems(options).some((i) => headerItemVisible(i, false));
}

let seq = 0;
export function newHeaderItem(
    slot: WidgetHeaderSlot = DEFAULT_HEADER_SLOT,
    source: WidgetHeaderSource = 'dp',
): WidgetHeaderItem {
    seq += 1;
    return { id: `hi-${Date.now().toString(36)}-${seq}`, source, slot };
}

// ── Widget values ─────────────────────────────────────────────────────────────

export type ListValueKey = 'list:sum' | 'list:avg' | 'list:min' | 'list:max' | 'list:count' | 'list:active';
export const LIST_VALUE_KEYS: readonly ListValueKey[] = [
    'list:sum',
    'list:avg',
    'list:min',
    'list:max',
    'list:count',
    'list:active',
];

/** Template variable behind each list value — `{sum}`, `{count}` … in a text item. */
export const LIST_VAR: Record<ListValueKey, string> = {
    'list:sum': 'sum',
    'list:avg': 'avg',
    'list:min': 'min',
    'list:max': 'max',
    'list:count': 'count',
    'list:active': 'active',
};

export interface WidgetValueOption {
    key: string;
    labelKey: TranslationKey;
    /** Free text shown after the translated label (a custom-layout cell's position and datapoint). */
    detail?: string;
}

/**
 * A value the widget reads from a datapoint of its own beyond the main one: the
 * thermostat's actual temperature, the room climate's target / humidity / pressure
 * and its extra readings, a custom-layout cell. Formatted like the widget does.
 */
export interface ExtraValue extends WidgetValueOption {
    dp: string;
    unit?: string;
    decimals?: number;
    factor?: number;
    offset?: number;
}

const TEMP_TYPES = new Set(['thermostat', 'climate']);

interface CellLike {
    type?: string;
    dpId?: string;
    prefix?: string;
    suffix?: string;
    decimals?: number;
    valueFactor?: number;
    valueOffset?: number;
}

/** The cells of a custom layout, whichever of the two stored shapes it has. */
function customCells(options: Record<string, unknown> | undefined): { cells: CellLike[]; cols: number } {
    const raw = options?.customGrid as unknown;
    if (Array.isArray(raw)) return { cells: raw as CellLike[], cols: 3 };
    if (raw && typeof raw === 'object' && Array.isArray((raw as { cells?: unknown }).cells)) {
        const def = raw as { cells: CellLike[]; cols?: number };
        return { cells: def.cells, cols: Math.max(1, def.cols || 3) };
    }
    return { cells: [], cols: 3 };
}

function lastSegment(id: string): string {
    const parts = id.split('.');
    return parts[parts.length - 1] || id;
}

/** Every extra value this widget offers, keyed like `widgetValue`. */
export function extraWidgetValues(config: WidgetConfig): ExtraValue[] {
    const o = config.options ?? {};
    const out: ExtraValue[] = [];
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const tempUnit = str(o.unit) || '°C';
    const decimals = typeof o.decimals === 'number' ? o.decimals : undefined;
    if (config.type === 'thermostat') {
        const actual = str(o.actualDatapoint);
        if (actual)
            out.push({ key: 'thermo:actual', labelKey: 'hdr.val.actual', dp: actual, unit: tempUnit, decimals });
    }
    if (config.type === 'climate') {
        const target = str(o.targetDatapoint);
        const humidity = str(o.humidityDatapoint);
        const pressure = str(o.pressureDatapoint);
        if (target)
            out.push({ key: 'climate:target', labelKey: 'hdr.val.target', dp: target, unit: tempUnit, decimals });
        if (humidity)
            out.push({ key: 'climate:humidity', labelKey: 'hdr.val.humidity', dp: humidity, unit: '%', decimals: 0 });
        if (pressure)
            out.push({ key: 'climate:pressure', labelKey: 'hdr.val.pressure', dp: pressure, unit: 'hPa', decimals: 0 });
        const metrics = Array.isArray(o.metrics) ? (o.metrics as Array<Record<string, unknown>>) : [];
        for (const m of metrics) {
            // Only readings with a datapoint of their own; dew point, absolute humidity and
            // comfort are computed by the widget and not repeated here.
            const dp = str(m.datapoint);
            if ((m.source ?? 'datapoint') !== 'datapoint' || !dp || typeof m.id !== 'string') continue;
            out.push({
                key: `metric:${m.id}`,
                labelKey: 'hdr.val.metric',
                detail: str(m.label) || lastSegment(dp),
                dp,
                unit: str(m.unit) || undefined,
                decimals: typeof m.decimals === 'number' ? m.decimals : decimals,
            });
        }
    }
    if (config.layout === 'custom') {
        const { cells, cols } = customCells(o);
        cells.forEach((c, i) => {
            const dp = str(c?.dpId);
            if (!dp) return;
            out.push({
                key: `cell:${i}`,
                labelKey: 'hdr.val.cell',
                detail: `${Math.floor(i / cols) + 1}/${(i % cols) + 1} · ${str(c.prefix) || lastSegment(dp)}`,
                dp,
                unit: str(c.suffix) || undefined,
                decimals: c.decimals,
                factor: c.valueFactor,
                offset: c.valueOffset,
            });
        });
    }
    return out;
}

/** The main value's label: what the main datapoint means for this type. */
function mainLabel(type: string): TranslationKey {
    if (type === 'thermostat') return 'hdr.val.target';
    if (type === 'climate') return 'hdr.val.temperature';
    return 'hdr.val.main';
}

function isListType(type: string): boolean {
    return type === 'list' || type === 'autolist';
}

interface EntryLike extends ValueTransformSettings {
    id: string;
    unit?: string;
}

/** The list entries a header value aggregates over (the dynamic list persists its discovery). */
export function listEntries(config: WidgetConfig): EntryLike[] {
    if (!isListType(config.type)) return [];
    const entries = config.options?.entries;
    if (!Array.isArray(entries)) return [];
    return (entries as EntryLike[]).filter((e) => typeof e?.id === 'string' && e.id.trim() !== '');
}

// ── Status overview counts (#1011) ───────────────────────────────────────────
// Computed by the widget body (discovery, battery gate, latch) and published to
// store/widgetValuesStore — the only values here that do not come from config + states.

export const STATUS_CATS = ['battery', 'window', 'light', 'unreach', 'alarm', 'update'] as const;
export type StatusCat = (typeof STATUS_CATS)[number];
const STATUS_CAT_OPTION: Record<StatusCat, string> = {
    battery: 'catBattery',
    window: 'catWindow',
    light: 'catLight',
    unreach: 'catUnreach',
    alarm: 'catAlarm',
    update: 'catUpdate',
};

/** Whether the widget publishes status counts (the live layouts of the status overview). */
export function hasStatusValues(config: WidgetConfig): boolean {
    return config.type === 'statusoverview' && config.layout !== 'history';
}

/** The enabled categories, in display order. */
export function statusCats(config: WidgetConfig): StatusCat[] {
    const o = config.options ?? {};
    // Firmware updates are off unless switched on (#1070) - mirror of isCategoryOn.
    return STATUS_CATS.filter((c) =>
        c === 'update' ? o[STATUS_CAT_OPTION[c]] === true : o[STATUS_CAT_OPTION[c]] !== false,
    );
}

/**
 * Key of a published status count: 'status:hints' | 'status:devices' overall,
 * 'status:<cat>:hints' | 'status:<cat>:devices' per category.
 */
export const statusKey = (what: 'hints' | 'devices', cat?: StatusCat) =>
    cat ? `status:${cat}:${what}` : `status:${what}`;

/** Text variable of a status count: {hints} {devices}, {battery_hints} {battery_devices} … */
export const statusVar = (what: 'hints' | 'devices', cat?: StatusCat) => (cat ? `${cat}_${what}` : what);

/** Every status count with its key and text variable. */
export function statusValueDefs(): { key: string; name: string }[] {
    const out = [
        { key: statusKey('hints'), name: statusVar('hints') },
        { key: statusKey('devices'), name: statusVar('devices') },
    ];
    for (const c of STATUS_CATS) {
        out.push({ key: statusKey('hints', c), name: statusVar('hints', c) });
        out.push({ key: statusKey('devices', c), name: statusVar('devices', c) });
    }
    return out;
}

const STATUS_TEXT_VAR_RE = new RegExp(`\\{(?:(?:${STATUS_CATS.join('|')})_)?(?:hints|devices)(?:[;}?#])`);

/** True when an item shows a status count (as widget value or text variable). */
export function itemUsesStatus(item: WidgetHeaderItem): boolean {
    if (item.source === 'widget') return (item.widgetValue ?? '').startsWith('status:');
    // "Alle aus" shows only while lights are on — it reads the light count.
    if (item.source === 'button') return item.button === 'lightsOff';
    if (item.source === 'text') return STATUS_TEXT_VAR_RE.test(item.text ?? '');
    return false;
}

const HINTS_TEXT_VAR_RE = /\{hints(?:[;}?#])/;
const CAT_HINTS_TEXT_VAR_RE = new RegExp(`\\{(${STATUS_CATS.join('|')})_hints(?:[;}?#])`);

/** Key of a published severity: 0 = ok, 1 = warn, 2 = crit — overall or per category. */
export const statusSeverityKey = (cat?: StatusCat) => (cat ? `status:${cat}:severity` : 'status:severity');

/**
 * The severity a status hint count follows for its automatic colour (#1011): the
 * overall one for "Hinweise gesamt" / {hints}, the category's for its own count.
 * null = the item shows no hint count (devices, other widgets).
 */
export function statusSeverityFor(item: WidgetHeaderItem): string | null {
    if (item.source === 'widget') {
        const m = /^status:(?:([a-z]+):)?(?:hints|summary)$/.exec(item.widgetValue ?? '');
        if (!m) return null;
        return m[1] ? statusSeverityKey(m[1] as StatusCat) : statusSeverityKey();
    }
    if (item.source === 'text') {
        const text = item.text ?? '';
        if (HINTS_TEXT_VAR_RE.test(text)) return statusSeverityKey();
        const m = CAT_HINTS_TEXT_VAR_RE.exec(text);
        return m ? statusSeverityKey(m[1] as StatusCat) : null;
    }
    return null;
}

/**
 * Whether the expanded header already shows the overall hint count — then the
 * widget's own count chip would only repeat it and steps back (#1011).
 */
export function headerShowsStatusHints(options: Record<string, unknown> | undefined): boolean {
    return headerItems(options).some(
        (i) =>
            headerItemVisible(i, false) &&
            ((i.source === 'widget' && i.widgetValue === statusKey('hints')) ||
                (i.source === 'text' && HINTS_TEXT_VAR_RE.test(i.text ?? ''))),
    );
}

// ── Status overview, layout "Spalten" ───────────────────────────────────────
// The short texts per category ("5 Lichter an", "2 offen") and the "Alle aus" button
// are ordinary header items: the user moves, restyles or deletes them in the header
// editor. The layout gets them once — on choosing it, or from the load migration for
// widgets stored with it — and the marker keeps deleted ones from coming back.

export const STATUS_COLUMNS_SEEDED = 'statusColumnsSeeded';

/** Short text of a category: 'status:light:summary' → "5 Lichter an"; nothing at 0. */
export const statusSummaryKey = (cat: StatusCat) => `status:${cat}:summary`;
/** Key of the "Alle aus" handler the status overview body offers (store/widgetActionsStore). */
export const STATUS_LIGHTS_OFF = 'status:light:allOff';

/** The buttons a widget offers to its header (source 'button'). */
export function headerButtonOptions(config: WidgetConfig): WidgetHeaderButton[] {
    return config.type === 'statusoverview' && config.layout === 'columns' && statusCats(config).includes('light')
        ? ['lightsOff']
        : [];
}

const SUMMARY_RE = new RegExp(`^status:(${STATUS_CATS.join('|')}):summary$`);

/** The category of a short-text widget value, or null. */
export function statusSummaryCat(widgetValue: string | undefined): StatusCat | null {
    const m = SUMMARY_RE.exec(widgetValue ?? '');
    return m ? (m[1] as StatusCat) : null;
}

/** One short text per enabled category, then the lights-off button — all on the right of row 1. */
export function statusColumnsItems(config: WidgetConfig, existing: WidgetHeaderItem[] = []): WidgetHeaderItem[] {
    const taken = new Set(existing.map((i) => i.id));
    const freeId = (base: string) => {
        let id = base;
        for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
        taken.add(id);
        return id;
    };
    const cats = statusCats(config);
    const out: WidgetHeaderItem[] = cats.map((c) => ({
        id: freeId(`hi-status-${c}`),
        source: 'widget',
        widgetValue: statusSummaryKey(c),
        slot: 'r1-right',
        chip: true,
    }));
    if (cats.includes('light')) {
        out.push({
            id: freeId('hi-status-lights-off'),
            source: 'button',
            button: 'lightsOff',
            slot: 'r1-right',
        });
    }
    return out;
}

/**
 * A status overview in layout "Spalten" that never got its header items gets them
 * (and the marker). Every other widget comes back unchanged (same object).
 */
export function withStatusColumnsItems<T extends Pick<WidgetConfig, 'type' | 'layout' | 'options'>>(w: T): T {
    if (w.type !== 'statusoverview' || w.layout !== 'columns') return w;
    const o = w.options ?? {};
    if (o[STATUS_COLUMNS_SEEDED] === true) return w;
    const stored = headerItems(o);
    const raw = Array.isArray(o.headerItems) ? (o.headerItems as unknown[]) : [];
    return {
        ...w,
        options: {
            ...o,
            headerItems: [...raw, ...statusColumnsItems(w as unknown as WidgetConfig, stored)],
            [STATUS_COLUMNS_SEEDED]: true,
        },
    };
}

/** Text of a 'widget' item showing a status count — '' while the widget has published nothing. */
export function statusItemText(
    item: WidgetHeaderItem,
    values: Readonly<Record<string, number | null>> | undefined,
    fmt: ValueFormat,
): string {
    const v = values?.[item.widgetValue ?? ''];
    if (typeof v !== 'number') return '';
    const text = fmtNumber(v, fmt, 0);
    return item.unit ? `${text} ${item.unit}` : text;
}

/** What the 'widget' source can pick for this widget. Empty = the source is unavailable. */
export function widgetValueOptions(config: WidgetConfig): WidgetValueOption[] {
    const out: WidgetValueOption[] = [];
    if (config.datapoint?.trim()) out.push({ key: 'main', labelKey: mainLabel(config.type) });
    if (isListType(config.type)) {
        for (const key of LIST_VALUE_KEYS) {
            out.push({ key, labelKey: `hdr.val.${LIST_VAR[key]}` as TranslationKey });
        }
    }
    if (hasStatusValues(config)) {
        out.push({ key: statusKey('hints'), labelKey: 'hdr.val.statusHints' });
        out.push({ key: statusKey('devices'), labelKey: 'hdr.val.statusDevices' });
        for (const c of statusCats(config)) {
            out.push({ key: statusKey('hints', c), labelKey: `hdr.val.status.${c}.hints` as TranslationKey });
            out.push({ key: statusKey('devices', c), labelKey: `hdr.val.status.${c}.devices` as TranslationKey });
            out.push({ key: statusSummaryKey(c), labelKey: `hdr.val.status.${c}.summary` as TranslationKey });
        }
    }
    if (config.type === 'timer') {
        for (const key of TIMER_HEADER_KEYS) {
            out.push({ key, labelKey: `hdr.val.${key.replace(':', '.')}` as TranslationKey });
        }
    }
    for (const x of extraWidgetValues(config)) out.push({ key: x.key, labelKey: x.labelKey, detail: x.detail });
    return out;
}

/**
 * CSS class naming each item by its place, like `.aura-custom-cell-<index>` in the custom
 * grid: slot plus position among the slot's items in the stored order, from 0 —
 * `aura-header-item-r1-right-0`. Hidden or conditional items keep their number.
 */
export function headerItemPlaceClasses(items: WidgetHeaderItem[]): Map<string, string> {
    const seen: Partial<Record<WidgetHeaderSlot, number>> = {};
    const out = new Map<string, string>();
    for (const item of items) {
        const n = seen[item.slot] ?? 0;
        seen[item.slot] = n + 1;
        out.set(item.id, `aura-header-item-${item.slot}-${n}`);
    }
    return out;
}

// ── Subscriptions ─────────────────────────────────────────────────────────────

const LIST_TEXT_VAR_RE = /\{(sum|avg|min|max|count|active)(?:[;}?#])/;
const OWN_TEXT_VAR_RE = /\{dp(?:[;}?#])/;

/** True when an item reads the list entries (a list value, or a list variable in its text). */
export function itemUsesList(item: WidgetHeaderItem): boolean {
    if (item.source === 'widget') return (item.widgetValue ?? '').startsWith('list:');
    if (item.source === 'text') return LIST_TEXT_VAR_RE.test(item.text ?? '');
    return false;
}

const TIMER_TEXT_VAR_RE = new RegExp(`\\{(?:${Object.values(TIMER_HEADER_VAR).join('|')})(?:[;}?#])`);

/** True when an item shows a time-switch value (#1075), as widget value or text variable. */
export function itemUsesTimer(item: WidgetHeaderItem): boolean {
    if (item.source === 'widget') return (item.widgetValue ?? '').startsWith('timer:');
    if (item.source === 'text') return TIMER_TEXT_VAR_RE.test(item.text ?? '');
    return false;
}

/** The datapoints the time-switch values read: every target plus lastRun / lastSkip / nextRun. */
export function timerHeaderRefs(config: Pick<WidgetConfig, 'type' | 'options'>, ns: string): string[] {
    if (config.type !== 'timer') return [];
    const { lastRunId, lastSkipId, nextRunId } = timerRunIds(config.options, ns);
    return [...timerTargets(config.options), lastRunId, lastSkipId, nextRunId].filter(Boolean);
}

/** True when an item reads the widget's own datapoint. */
export function itemUsesOwn(item: WidgetHeaderItem): boolean {
    if (item.source === 'widget') return item.widgetValue === 'main';
    if (item.source === 'text') return OWN_TEXT_VAR_RE.test(item.text ?? '');
    return false;
}

/** The extra value a 'widget' item points at, if it points at one. */
export function extraValueFor(item: WidgetHeaderItem, config: WidgetConfig): ExtraValue | null {
    if (item.source !== 'widget' || !item.widgetValue) return null;
    return extraWidgetValues(config).find((x) => x.key === item.widgetValue) ?? null;
}

/** Text of an extra value: the widget's own factor, decimals and unit; the item's win. */
export function extraValueText(item: WidgetHeaderItem, extra: ExtraValue, val: unknown, fmt: ValueFormat): string {
    const raw = applyValueTransform(val, Number(extra.factor ?? 1), Number(extra.offset ?? 0));
    const text = fmtNumber(raw, fmt, typeof item.decimals === 'number' ? item.decimals : extra.decimals);
    const unit = item.unit ?? extra.unit;
    return unit ? `${text} ${unit}` : text;
}

/** Template text of a 'dp' item: the datapoint, rounded when asked to, then the unit. */
export function dpItemTemplate(item: WidgetHeaderItem): string {
    const ref = item.dp?.trim();
    if (!ref) return '';
    const token = typeof item.decimals === 'number' ? `{${ref};formatValue(${item.decimals})}` : `{${ref}}`;
    return item.unit ? `${token} ${item.unit}` : token;
}

/** Every datapoint ref the visible items need, de-duplicated. */
export function headerItemRefs(items: WidgetHeaderItem[], config: WidgetConfig): string[] {
    const refs = new Set<string>();
    const own = config.datapoint?.trim();
    for (const item of items) {
        if (item.source === 'dp') for (const r of extractTemplateDpRefs(dpItemTemplate(item))) refs.add(r);
        if (item.source === 'text') for (const r of extractTemplateDpRefs(item.text)) refs.add(r);
        if (own && itemUsesOwn(item)) refs.add(own);
        if (itemUsesList(item)) for (const e of listEntries(config)) refs.add(e.id);
        const extra = extraValueFor(item, config);
        if (extra) refs.add(extra.dp);
    }
    return [...refs];
}

// ── Values ────────────────────────────────────────────────────────────────────

export interface ValueFormat {
    /** Locale-aware number rendering with a fixed number of decimals. */
    formatNum: (n: number, decimals: number) => string;
    /** Global default decimals — a maximum, like for markers: '12 min', not '12.00 min'. */
    defaultDecimals: number;
}

/** A number with the given decimals, or the global default as a maximum. */
export function fmtNumber(v: unknown, fmt: ValueFormat, decimals?: number): string {
    if (v === null || v === undefined) return '–';
    if (typeof v === 'boolean') return String(v);
    if (typeof v !== 'number' || !Number.isFinite(v)) return String(v);
    if (typeof decimals === 'number') return fmt.formatNum(v, Math.max(0, decimals));
    const rounded = Number(v.toFixed(Math.max(0, fmt.defaultDecimals)));
    return fmt.formatNum(rounded, (String(rounded).split('.')[1] ?? '').length);
}

export interface OwnValue {
    raw: unknown;
    text: string;
    unit?: string;
}

/** The widget's own value the way the widget would show it: value factor, decimals, unit. */
export function ownValue(config: WidgetConfig, val: unknown, fmt: ValueFormat, decimals?: number): OwnValue {
    const o = config.options ?? {};
    const raw = applyValueTransform(val, Number(o.valueFactor ?? 1), Number(o.valueOffset ?? 0));
    const d = typeof decimals === 'number' ? decimals : typeof o.decimals === 'number' ? o.decimals : undefined;
    // Thermostat and room climate show °C without a stored unit.
    const unit = typeof o.unit === 'string' && o.unit ? o.unit : TEMP_TYPES.has(config.type) ? '°C' : undefined;
    return { raw, text: fmtNumber(raw, fmt, d), unit };
}

export interface ListValues {
    /** Raw numbers (null when nothing numeric), keyed by variable name (sum, avg …). */
    raw: Record<string, number | null>;
    /** Shared unit of the entries, if any. */
    unit?: string;
}

/** Sum, mean, min, max over the numeric entries plus the entry count and how many are active. */
export function listValues(config: WidgetConfig, states: Record<string, { val?: unknown } | undefined>): ListValues {
    const entries = listEntries(config);
    const listDefault = config.options as ValueTransformSettings | undefined;
    const stats = computeListStats(entries, states, listDefault);
    const active = entries.filter((e) => isActiveVal((states[e.id]?.val ?? null) as never)).length;
    return {
        raw: {
            sum: stats?.sum ?? null,
            avg: stats?.avg ?? null,
            min: stats?.min ?? null,
            max: stats?.max ?? null,
            count: entries.length,
            active,
        },
        unit: stats?.unit,
    };
}

/** Text of a 'widget' item. Count and active carry no unit. */
export function widgetItemText(
    item: WidgetHeaderItem,
    own: OwnValue | null,
    list: ListValues | null,
    fmt: ValueFormat,
): string {
    const key = item.widgetValue ?? '';
    if (key === 'main') {
        if (!own) return '';
        const unit = item.unit ?? own.unit;
        return unit ? `${own.text} ${unit}` : own.text;
    }
    if (key.startsWith('list:') && list) {
        const name = LIST_VAR[key as ListValueKey];
        if (!name) return '';
        const counted = name === 'count' || name === 'active';
        const text = fmtNumber(list.raw[name], fmt, counted ? 0 : item.decimals);
        const unit = counted ? item.unit : (item.unit ?? list.unit);
        return unit ? `${text} ${unit}` : text;
    }
    return '';
}

// ── Conditions ────────────────────────────────────────────────────────────────

/** True when the item carries a condition of its own. */
export function hasItemCondition(item: WidgetHeaderItem): boolean {
    return Array.isArray(item.clauses) && item.clauses.length > 0;
}

/** The value sources a clause may name — the same ones markers and conditions offer. */
export function headerSourceCtx(config: WidgetConfig): DpSourceCtx {
    return widgetSourceCtx(config);
}

/** Datapoints the conditions of these items read. */
export function headerConditionRefs(items: WidgetHeaderItem[], ctx: DpSourceCtx): string[] {
    const refs = new Set<string>();
    for (const item of items) {
        if (!hasItemCondition(item)) continue;
        for (const clause of item.clauses ?? []) for (const r of clauseSourceRefs(clause, ctx)) if (r) refs.add(r);
    }
    return [...refs];
}

/**
 * The value map the clause evaluation reads: every subscribed value by its ref,
 * plus the derived tokens (own datapoint, list count / active / sum …).
 */
export function conditionValues(
    states: Record<string, { val?: unknown } | undefined>,
    ctx: DpSourceCtx,
): Map<string, unknown> {
    const values = new Map<string, unknown>();
    for (const [ref, st] of Object.entries(states)) values.set(ref, st?.val ?? null);
    applySourceValues(values, ctx);
    return values;
}

/** Whether the item's condition currently holds; an item without one always passes. */
export function headerItemPasses(item: WidgetHeaderItem, values: Map<string, unknown>, ctx: DpSourceCtx): boolean {
    if (!hasItemCondition(item)) return true;
    return evaluateConditionWithSource({ logic: item.logic ?? 'AND', clauses: item.clauses ?? [] }, values, ctx);
}

// ── Layout ────────────────────────────────────────────────────────────────────

export type SlotMap<T> = Record<WidgetHeaderSlot, T[]>;

/** Items grouped by slot, in list order. */
export function groupBySlot<T extends { slot: WidgetHeaderSlot }>(items: T[]): SlotMap<T> {
    const out = Object.fromEntries(HEADER_SLOTS.map((s) => [s, [] as T[]])) as SlotMap<T>;
    for (const item of items) out[item.slot].push(item);
    return out;
}

/**
 * Where the widget's own symbol stands in the header (options.iconPlace). 'lead' where
 * the widget put it (left end of row 1), 'beforeTitle' / 'afterTitle' right beside the
 * title wherever that is, 'trail' far right in row 1, 'r1-center' in the middle of row 1
 * (beside a centred title: in front of it), 'r2-*' on the second row (#725).
 */
export type IconPlace =
    | 'lead'
    | 'beforeTitle'
    | 'afterTitle'
    | 'trail'
    | 'r1-center'
    | 'r2-left'
    | 'r2-center'
    | 'r2-right';

export type RowTwoIconPlace = 'r2-left' | 'r2-center' | 'r2-right';

/** The symbol stands on the second row — that row then exists (and costs its height). */
export const isRowTwoPlace = (p: string | undefined): p is RowTwoIconPlace =>
    p === 'r2-left' || p === 'r2-center' || p === 'r2-right';

/** True when anything sits on the second row — only then does the row exist. */
export function hasSecondRow<T extends { slot: WidgetHeaderSlot }>(items: T[]): boolean {
    return items.some((i) => i.slot.startsWith('r2-'));
}
