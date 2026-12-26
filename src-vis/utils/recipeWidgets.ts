/**
 * Turns a resolved dashboard recipe (utils/dashboardRecipes) into the widgets of one new tab.
 *
 * The look follows dashboards users call tidy (the maintainer's own, see #1089):
 *  - every row ends at the right edge: a section is a BAND of widgets whose widths are
 *    shares of the full width (six value tiles, three thirds, two halves …) and which all
 *    get the band's height;
 *  - a section with lists is laid out in two COLUMNS, each list stacked under the shorter one;
 *  - sections get a framed header with an icon and a subtitle naming what is in them;
 *  - few rich widgets instead of many plain ones: today's electricity is one energiebilanz
 *    with a bar for generation and one for the grid, open windows and alarms one overview,
 *    a room's lights one list with short names, icons and an "unreachable" marker per row.
 *
 * Only widgets AURA already has; nothing new is computed at runtime. A counter's "today"
 * is an energiebilanz on the current day, its month a bar chart from the counter's history
 * (delta aggregation), its "now" the rate state found next to it.
 *
 * Pure: ids are placeholders (`recipe-w-<n>`, group defs `recipe-d-<n>`) — the caller gives
 * them fresh ids when it inserts the tab.
 */

import type { WidgetConfig, WidgetType } from '../types';
import type {
    DashboardRecipe,
    RecipeContext,
    RecipeSection,
    RecipeSlot,
    ResolvedRecipe,
    SlotCandidate,
    SlotResult,
} from './dashboardRecipes';
import { adapterState, recipeText } from './dashboardRecipes';
import { buildDeviceInsert, suggestWidgets } from './deviceWidgetMap';
import type { DetectedDevice, DetectedPart } from './deviceDetect';
import { hostsGroupDef } from './groupTypes';
import type { SitePower } from './meterDetect';

export interface RecipeGrid {
    /** Columns of the full width the page is designed for. */
    cols: number;
    /** Rows that fit on one screen (the guidelines' height); 0 = no limit. */
    rows: number;
    /** Cell height and gap in px: heights are planned in px and turned into rows. */
    rowHeight: number;
    gap: number;
    /** The dashboard's font scale (1.3 makes list rows taller). Default 1. */
    fontScale?: number;
    /** Width of the page in px (the guidelines' or design width); sets how many columns lists get. */
    width?: number;
}

/** A list column should be about this wide (px at font scale 1): narrower cuts names, wider looks blown up. */
const COLUMN_PX = 380;

/**
 * How many columns a `columns` section gets on this page: as many lists of a readable
 * width as fit (two on a 1280 px tablet at font scale 1.3, three at full HD, four above).
 */
export function columnsFor(grid: RecipeGrid): number {
    if (!grid.width) return 2;
    return Math.max(1, Math.min(4, Math.floor(grid.width / (COLUMN_PX * (grid.fontScale ?? 1)))));
}

/** Why a chosen slot produced no widget. */
export type SlotSkip =
    /** The source state the widget reads does not exist (an ical instance without its table). */
    | 'no-source'
    /** The detected device is gone or brings nothing to insert. */
    | 'no-widget'
    /** A chart on a state no history adapter records: it would stay empty. */
    | 'no-history';

export interface RecipePage {
    /** Tab name: the recipe's title, or the room for a room recipe. */
    name: string;
    widgets: WidgetConfig[];
    groupDefs: Record<string, WidgetConfig[]>;
    /** Bottom row of the page. */
    rowsUsed: number;
    /** Taller than one screen of the guidelines. */
    overflow: boolean;
    /** Slots that were found but give no widget, and why. */
    skipped: { slotId: string; reason: SlotSkip }[];
    /** Widget id → id of the recipe whose tab a click on it should open (resolved on insert). */
    links: Record<string, string>;
}

export interface BuildPageOptions {
    lang?: string;
    /** Slots the user switched off, by id. */
    off?: ReadonlySet<string>;
    /** What the wizard's forms entered, by answers key (`payback`). */
    answers?: Record<string, Record<string, unknown>>;
}

/** Every slot result of the page by slot id, for `bind` and `same`. */
type SlotIndex = Map<string, { slot: RecipeSlot; res: SlotResult }>;

/** One widget before placement: its share of a band and the height it needs in px. */
interface Piece {
    widget: Omit<WidgetConfig, 'id' | 'gridPos'>;
    span: number;
    /** Height the content needs, px. A band stretches every piece to its tallest one. */
    px: number;
    defs?: Record<string, WidgetConfig[]>;
    /** Recipe id whose tab a click opens. */
    link?: string;
    /** Slot's `column`: a columns section puts it there, and nothing unpinned beside it. */
    column?: number;
    /** Slot's `stack` key: pieces with the same key stand in one column of the band. */
    stack?: string;
    /** Slot's `row` key: inside a stack, pieces with the same key stand side by side. */
    row?: string;
    /** A tile: a short row keeps its width (see widths). */
    keepSpan?: boolean;
    /** The slot that made it (for `sourceSlot`). */
    slotId?: string;
    /** `options.sourceWidget` points at the widget of this slot. */
    sourceSlot?: string;
    /** A stack: these pieces one under the other, in the band's place of this piece. */
    children?: Piece[];
    /**
     * A list grouped by room: its entries per room (divider first). A columns section may
     * cut it between rooms and continue it in the next column, so the columns end level.
     */
    roomGroups?: Record<string, unknown>[][];
}

/** The list `p` with only these room groups, at their height. */
function listPart(p: Piece, groups: Record<string, unknown>[][], grid: RecipeGrid): Piece {
    const entries = groups.flat();
    return {
        ...p,
        widget: { ...p.widget, options: { ...p.widget.options, entries } },
        px: groupedListPx(entries.length - groups.length, groups.length, grid),
        roomGroups: groups,
    };
}

/** Neighbouring pieces with the same `stack` key become one piece: a column in the band. */
function stackPieces(pieces: Piece[], grid: RecipeGrid): Piece[] {
    const out: Piece[] = [];
    for (const p of pieces) {
        const last = out[out.length - 1];
        if (p.stack && last?.children && last.stack === p.stack) last.children.push(p);
        else if (p.stack)
            out.push({ widget: p.widget, span: p.span, px: p.px, stack: p.stack, keepSpan: p.keepSpan, children: [p] });
        else out.push(p);
    }
    for (const s of out) {
        if (!s.children) continue;
        // Rows of the column: a row is as wide as its pieces together, as tall as its tallest.
        const rows = stackRows(s.children);
        s.span = Math.max(...rows.map((r) => r.reduce((n, c) => n + c.span, 0)));
        s.px = rows.reduce((n, r) => n + Math.max(...r.map((c) => c.px)), 0) + grid.gap * (rows.length - 1);
    }
    return out.map((p) => (p.children?.length === 1 ? p.children[0] : p));
}

/** A stack's pieces by row: neighbours with the same `row` key share one. */
function stackRows(children: Piece[]): Piece[][] {
    const rows: Piece[][] = [];
    for (const c of children) {
        const last = rows[rows.length - 1];
        if (c.row && last && last[0].row === c.row) last.push(c);
        else rows.push([c]);
    }
    return rows;
}

/** Natural height in px per widget type, as on real dashboards (rows of 20 px + 8 px gap). */
const PX: Partial<Record<string, number>> = {
    value: 132,
    clock: 216,
    weather: 216,
    statusoverview: 216,
    calendar: 216,
    trashSchedule: 216,
    lock: 216,
    evcc: 216,
    thermostat: 216,
    climate: 216,
    aircontrol: 272,
    switch: 132,
    dimmer: 160,
    light: 216,
    shutter: 160,
    windowcontact: 132,
    binarysensor: 132,
    group: 160,
    energiebilanz: 300,
    echart: 272,
    mediaplayer: 216,
};

/** Default share of a band's width (6 = the full width). */
const SPAN: Partial<Record<string, number>> = {
    value: 1,
    clock: 1.5,
    weather: 2,
    statusoverview: 2,
    calendar: 2,
    trashSchedule: 2,
    lock: 2,
    evcc: 3,
    energiebilanz: 3,
    echart: 3,
    list: 3,
    thermostat: 2,
    climate: 2,
    aircontrol: 3,
    switch: 1.5,
    dimmer: 1.5,
    light: 1.5,
    shutter: 1.5,
    windowcontact: 1.5,
    binarysensor: 1.5,
    group: 2,
    mediaplayer: 3,
};

/** Height of a room tile, px. */
const TILE_PX = 132;

/** Device widgets without a compact layout: they keep their own look and height. */
const NO_COMPACT = new Set(['climate', 'aircontrol']);

/** A band holds at most this many shares; more pieces wrap into a second full-width row. */
const BAND_SHARES = 6;

/** Band shares of one room tile: two per list column, six in a row on a wide page. */
function tileSpan(grid: RecipeGrid): number {
    return BAND_SHARES / (2 * columnsFor(grid));
}

const POWER_ICON: Record<string, string> = {
    pv: 'mdi:solar-power',
    home: 'mdi:home-lightning-bolt-outline',
    grid: 'mdi:transmission-tower',
    battery: 'mdi:home-battery-outline',
};

/** Calendar period a value tile counts, by the slot's `derive`. */
const DERIVE_PERIOD: Record<string, string> = {
    'delta:today': 'today',
    'delta:week': 'week',
    'delta:month': 'month',
    'delta:year': 'year',
};

/** Periods short enough that water is read in litres. */
const SHORT_PERIODS = new Set(['today', 'yesterday', 'week', 'lastWeek']);

const PERIOD_ICON: Record<string, string> = {
    today: 'mdi:calendar-today',
    yesterday: 'mdi:calendar-arrow-left',
    week: 'mdi:calendar-week',
    lastWeek: 'mdi:calendar-week',
    month: 'mdi:calendar-month',
    lastMonth: 'mdi:calendar-month',
    year: 'mdi:calendar-blank-multiple',
    lastYear: 'mdi:calendar-blank-multiple',
};

const RATE_ICON: Record<string, string> = { gas: 'mdi:fire', water: 'mdi:water-pump', heat: 'mdi:radiator' };

/**
 * Chart colours by medium, so a page reads at a glance: electricity in reds, gas yellow,
 * water blue. Electricity has several series side by side, so it gets distinct shades of
 * the one family. Fixed values: a chart canvas cannot resolve color-mix() from tokens.
 */
const TONE = {
    pv: '#f97316',
    import: '#dc2626',
    export: '#fb7185',
    battery: '#9f1239',
    use: '#ef4444',
    gas: '#eab308',
    water: '#3b82f6',
};

const FLOW_GROUP: Record<string, { id: string; de: string; en: string; color: string }> = {
    pv: { id: 'pv', de: 'Erzeugung', en: 'Generation', color: TONE.pv },
    import: { id: 'grid', de: 'Netz', en: 'Grid', color: TONE.import },
    export: { id: 'grid', de: 'Netz', en: 'Grid', color: TONE.export },
    battery: { id: 'battery', de: 'Batterie', en: 'Battery', color: TONE.battery },
    consumption: { id: 'use', de: 'Verbrauch', en: 'Consumption', color: TONE.use },
};

/** Row label of a counter inside a merged energiebilanz. */
const FLOW_LABEL: Record<string, { de: string; en: string }> = {
    pv: { de: 'PV', en: 'PV' },
    import: { de: 'Bezug', en: 'Import' },
    export: { de: 'Einspeisung', en: 'Feed-in' },
    battery: { de: 'Batterie', en: 'Battery' },
};

const MEDIUM_COLOR: Record<string, string> = {
    gas: TONE.gas,
    water: TONE.water,
    heat: 'var(--accent-red)',
    electricity: TONE.use,
};

/** The colour of a meter's medium (electricity: of its flow), for its charts and tile icons. */
function meterColor(medium: string, flow?: string): string {
    if (medium === 'electricity') return FLOW_GROUP[flow ?? 'consumption']?.color ?? TONE.use;
    return MEDIUM_COLOR[medium] ?? 'var(--accent)';
}

/** Icon per detected part type, for list rows. */
const PART_ICON: Record<string, string> = {
    light: 'mdi:lightbulb',
    dimmer: 'mdi:lightbulb',
    ct: 'mdi:lightbulb',
    hue: 'mdi:lightbulb',
    rgb: 'mdi:led-strip-variant',
    rgbSingle: 'mdi:led-strip-variant',
    rgbwSingle: 'mdi:led-strip-variant',
    cie: 'mdi:lightbulb',
    socket: 'mdi:power-socket-de',
    blind: 'mdi:window-shutter',
    window: 'mdi:window-closed-variant',
    windowTilt: 'mdi:window-closed-variant',
    door: 'mdi:door',
    temperature: 'mdi:thermometer',
    humidity: 'mdi:water-percent',
    motion: 'mdi:motion-sensor',
    media: 'mdi:speaker',
    lock: 'mdi:lock',
    fireAlarm: 'mdi:smoke-detector-variant',
    floodAlarm: 'mdi:water-alert',
};

/** Widgets that find their data in ioBroker themselves, without a datapoint from the slot. */
const SELF_SOURCED = new Set(['adapterstatus', 'scriptstatus', 'adapterlogs', 'messages']);

/** Alarm parts (smoke, water): a row that says ALARM or nothing to report. */
const ALARM_TYPES = new Set(['fireAlarm', 'floodAlarm']);

const WINDOW_TYPES = new Set(['window', 'windowTilt', 'door']);

const LIGHT_TYPES = new Set(['light', 'dimmer', 'ct', 'hue', 'rgb', 'rgbSingle', 'rgbwSingle', 'cie']);

const GENERIC_WORDS =
    /(^|\s)(Licht|Schalter|Fensterkontakt|Drehgriffkontakt|Kontakt|Rollladen|Rolladen|Steckdose)(?=\s|$)/gi;

function needsOf(slot: RecipeSlot) {
    return Array.isArray(slot.need) ? slot.need : [slot.need];
}

function rowsFor(px: number, grid: RecipeGrid): number {
    return Math.max(1, Math.ceil((px + grid.gap) / (grid.rowHeight + grid.gap)));
}

function deviceOf(ctx: RecipeContext, deviceId: string | undefined): DetectedDevice | undefined {
    return deviceId ? ctx.devices.find((d) => d.id === deviceId) : undefined;
}

function unitOf(ctx: RecipeContext, id: string): string | undefined {
    const u = ctx.objects[id]?.common?.unit;
    return typeof u === 'string' && u.trim() ? u.trim() : undefined;
}

function escapeRe(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A short row label from a device name as installations carry it: "Wohnzimmer.Licht.Decke"
 * in the room Wohnzimmer becomes "Decke", "Keller.Flur.Heizkoerperthermostat" in Keller
 * "Flur Heizkoerperthermostat". Separators become spaces; the room, a channel number and
 * words that only repeat the kind ("Licht", "Schalter", "Fensterkontakt") go.
 */
export function shortName(name: string, room?: string): string {
    let n = name.replace(/:\d+$/, '').replace(/[._]+/g, ' ');
    if (room) {
        for (const w of room.split(/\s+/).filter(Boolean))
            n = n.replace(new RegExp(`(^|\\s)${escapeRe(w)}(?=\\s|$)`, 'gi'), ' ');
    }
    const kept = n.replace(GENERIC_WORDS, ' ').replace(/\s+/g, ' ').trim();
    let out = kept || n.replace(/\s+/g, ' ').trim() || name;
    // „Sensor 1 Sensor:1 1“: device name and channel name saying the same twice.
    out = out.replace(/:\d+/g, '').replace(/\s+/g, ' ').trim();
    const words = out.split(' ');
    const half = words.length / 2;
    if (words.length > 1 && words.length % 2 === 0 && words.slice(0, half).join(' ') === words.slice(half).join(' '))
        out = words.slice(0, half).join(' ');
    return out.charAt(0).toUpperCase() + out.slice(1);
}

/**
 * A room name written as an identifier (`BueroMargarete`, `FlurEG`, `GaesteWC`) as people
 * read it: words apart, and in German ue/ae/oe as umlauts (not after a vowel or q, not in
 * „…ael“: Feuer, Dauer, Quelle, Michael stay). Names that already read well stay as they are.
 */
export function roomLabel(room: string, lang: string): string {
    let out = room.replace(/([a-zäöüß])([A-ZÄÖÜ])/g, '$1 $2').replace(/([A-ZÄÖÜ]+)([A-ZÄÖÜ][a-zäöüß])/g, '$1 $2');
    if (lang === 'de')
        out = out.replace(
            /(^|[^aeiouqAEIOUQ])([aou])e(?!l\b)/g,
            (_m, pre: string, v: string) => pre + { a: 'ä', o: 'ö', u: 'ü' }[v],
        );
    return out;
}

/** The part a candidate stands for. */
function partOf(ctx: RecipeContext, c: SlotCandidate): DetectedPart | undefined {
    return deviceOf(ctx, c.deviceId)?.parts.find((p) => p.mainId === c.id);
}

/** A list row for a detected part: label, icon, the control its type wants, unreachable in red. */
function listEntry(ctx: RecipeContext, c: SlotCandidate, room: string | undefined): Record<string, unknown> {
    const part = partOf(ctx, c);
    const type = part?.type ?? c.partType ?? '';
    const entry: Record<string, unknown> = { id: c.id, label: shortName(c.name, room), displayType: 'auto' };
    const icon = PART_ICON[type];
    if (icon) entry.icon = icon;
    if (LIGHT_TYPES.has(type) || type === 'socket') {
        const level = /\.LEVEL$|brightness/i.test(c.id);
        if (level) {
            entry.displayType = 'slider';
            entry.sliderMin = 0;
            entry.sliderMax = 100;
            entry.sliderShowValue = true;
            entry.sliderCommitOnRelease = true;
            entry.unit = '%';
        } else {
            entry.displayType = 'switch';
            entry.switchStyle = 'slide';
        }
        if (LIGHT_TYPES.has(type)) {
            entry.activeColor = 'var(--light-on, var(--accent-yellow))';
            entry.inactiveColor = 'var(--light-off, var(--text-secondary))';
        }
    }
    // A heating valve: how far it is open, not a switch.
    if (type === 'valve') {
        entry.displayType = 'value';
        entry.writable = false;
        const unit = ctx.objects[c.id]?.common?.unit;
        if (unit) entry.unit = unit;
    }
    // A shutter's position as a slider; writing it moves the shutter.
    if (type === 'blind' && ctx.objects[c.id]?.common?.write !== false) {
        entry.displayType = 'slider';
        entry.sliderMin = 0;
        entry.sliderMax = 100;
        entry.sliderShowValue = true;
        entry.sliderCommitOnRelease = true;
        entry.unit = '%';
    }
    const valueType = ctx.objects[c.id]?.common?.type;
    // Motion and presence: a word, not true/false.
    if (type === 'motion' && valueType === 'boolean') {
        const de = ctx.lang === 'de';
        entry.displayType = 'states';
        entry.writable = false;
        entry.states = [
            { value: 'true', label: de ? 'Bewegung' : 'Motion', color: 'var(--accent)' },
            { value: 'false', label: de ? 'ruhig' : 'quiet', color: 'var(--text-secondary)' },
        ];
    }
    // Window and door contacts as contact rows (open / tilted / closed), whatever their values.
    if (WINDOW_TYPES.has(type)) {
        entry.displayType = 'contact';
        entry.writable = false;
        // Booleans and Homematic's 0 closed / 1 tilted / 2 open in one mapping: a state whose
        // declared type differs from its values (it happens) still reads right.
        if (valueType === 'string') entry.contactPreset = 'string_hmip';
        else {
            entry.contactPreset = 'custom';
            entry.contactValuesClosed = 'false,0';
            entry.contactValuesTilted = '1';
            entry.contactValuesOpen = 'true,2,3,4,5,6,7';
        }
    }
    // Smoke and water: ALARM in red, else a quiet „keine Meldung“ / „trocken“.
    const de = ctx.lang === 'de';
    if (ALARM_TYPES.has(type)) {
        const water = type === 'floodAlarm';
        const alarm = water ? (de ? 'Wasser erkannt' : 'Water detected') : 'ALARM';
        const calm = water ? (de ? 'trocken' : 'dry') : de ? 'keine Meldung' : 'all quiet';
        entry.displayType = 'states';
        entry.writable = false;
        entry.states =
            valueType === 'boolean'
                ? [
                      { value: 'true', label: alarm, color: 'var(--accent-red)' },
                      { value: 'false', label: calm, color: 'var(--text-secondary)' },
                  ]
                : [
                      { value: 1, op: '>=', label: alarm, color: 'var(--accent-red)' },
                      { value: 0, label: calm, color: 'var(--text-secondary)' },
                  ];
    }
    const conditions: Record<string, unknown>[] = [];
    const flag = (name: string) => part?.states.find((s) => s.name === name)?.id;
    const lowbat = flag('LOWBAT');
    if (lowbat)
        conditions.push({
            id: 'c-lowbat',
            logic: 'AND',
            clauses: [{ datapoint: lowbat, operator: 'true', value: 'true' }],
            target: 'row',
            color: 'var(--accent-yellow)',
            icon: 'mdi:battery-alert',
            iconColor: 'var(--accent-yellow)',
        });
    if (WINDOW_TYPES.has(type) || ALARM_TYPES.has(type)) {
        const clause =
            valueType === 'boolean'
                ? { datapoint: c.id, operator: 'true', value: 'true' }
                : valueType === 'string'
                  ? { datapoint: c.id, operator: '!=', value: 'closed' }
                  : { datapoint: c.id, operator: '>', value: '0' };
        conditions.push({
            id: ALARM_TYPES.has(type) ? 'c-alarm' : 'c-open',
            logic: 'AND',
            clauses: [clause],
            target: 'row',
            color: 'var(--accent-red)',
            icon: ALARM_TYPES.has(type) ? 'mdi:alert' : type === 'door' ? 'mdi:door-open' : 'mdi:window-open-variant',
            iconColor: 'var(--accent-red)',
        });
    }
    const unreach = flag('UNREACH');
    if (unreach)
        conditions.push({
            id: 'c-unreach',
            logic: 'AND',
            clauses: [{ datapoint: unreach, operator: 'true', value: 'true' }],
            target: 'row',
            color: 'var(--accent-red)',
            icon: 'mdi:wifi-off',
            iconColor: 'var(--accent-red)',
        });
    if (conditions.length) entry.conditions = conditions;
    return entry;
}

/** Rows under one divider per candidate `group`, in the order the groups first appear. */
function groupRowsByGroup(items: { c: SlotCandidate; row: Record<string, unknown> }[]): Record<string, unknown>[] {
    const by = new Map<string, Record<string, unknown>[]>();
    for (const { c, row } of items) {
        const g = c.group ?? '';
        if (!by.has(g)) by.set(g, []);
        by.get(g)!.push(row);
    }
    const out: Record<string, unknown>[] = [];
    let n = 0;
    for (const [g, rows] of by) {
        out.push({
            id: `divider:${++n}`,
            divider: true,
            dividerLabel: g,
            dividerFontSize: 14,
            dividerLine: true,
            dividerColor: 'var(--accent)',
        });
        out.push(...rows);
    }
    return out;
}

/** Rows under one divider per room, rooms in enum order, the rest under „Ohne Raum“ last. */
function groupRowsByRoom(
    ctx: RecipeContext,
    items: { c: SlotCandidate; row: Record<string, unknown> }[],
): Record<string, unknown>[] {
    const rank = (r: string | undefined) => (r === undefined ? Infinity : ctx.rooms.indexOf(r));
    const byRoom = new Map<string | undefined, Record<string, unknown>[]>();
    for (const { c, row } of items) {
        const room = c.rooms?.[0];
        if (!byRoom.has(room)) byRoom.set(room, []);
        byRoom.get(room)!.push({ ...row, label: shortName(String(row.label ?? c.name), room) });
    }
    const out: Record<string, unknown>[] = [];
    let n = 0;
    for (const room of [...byRoom.keys()].sort((a, b) => rank(a) - rank(b))) {
        out.push({
            id: `divider:${++n}`,
            divider: true,
            dividerLabel: room ? roomLabel(room, ctx.lang) : ctx.lang === 'de' ? 'Ohne Raum' : 'No room',
            dividerFontSize: 14,
            dividerLine: true,
            dividerColor: 'var(--accent)',
        });
        out.push(...byRoom.get(room)!);
    }
    return out;
}

/** A tile or chart of one state below an adapter instance (slot `state`). */
function stateTile(slot: RecipeSlot, id: string, ctx: RecipeContext, title: string): Piece {
    const o = (slot.options ?? {}) as Record<string, unknown>;
    const unit = typeof o.unit === 'string' ? o.unit.trim() : (unitOf(ctx, id) ?? '');
    const p = valueTile(
        title,
        id,
        unit,
        typeof o.decimals === 'number' ? o.decimals : 0,
        slot.icon ?? 'mdi:information-outline',
    );
    p.widget.options = { ...p.widget.options, ...o, unit: unit ? ` ${unit}` : '' };
    if (slot.layout) p.widget.layout = slot.layout as WidgetConfig['layout'];
    if (slot.span) p.span = slot.span;
    if (slot.height) p.px = slot.height;
    p.link = slot.link;
    return p;
}

const STATE_COLORS = ['#3b82f6', '#22c55e', '#eab308', '#ef4444'];

/** History of states below an adapter instance, one series per slot (`merge` collects them). */
function stateChartPiece(items: { slot: RecipeSlot; id: string }[], ctx: RecipeContext, lang: string): Piece {
    const first = items[0];
    const o0 = (first.slot.options ?? {}) as Record<string, unknown>;
    const series = items.map(({ slot, id }, i) => {
        const o = (slot.options ?? {}) as Record<string, unknown>;
        return {
            id: `s-${i + 1}`,
            name: recipeText(slot.label, lang),
            datapointId: id,
            chartType: typeof o.chartType === 'string' ? o.chartType : i === 0 ? 'area' : 'line',
            color: typeof o.color === 'string' ? o.color : STATE_COLORS[i % STATE_COLORS.length],
            smooth: o.step ? false : true,
            ...(o.step ? { step: true } : {}),
            lineWidth: 2,
            yAxisIndex: 0,
            decimals: typeof o.decimals === 'number' ? o.decimals : 1,
            ...(typeof o.valueFactor === 'number' ? { valueFactor: o.valueFactor } : {}),
        };
    });
    const unit = typeof o0.unit === 'string' ? o0.unit.trim() : (unitOf(ctx, first.id) ?? '');
    return {
        widget: {
            type: 'echart',
            title: typeof o0.chartTitle === 'string' ? o0.chartTitle : recipeText(first.slot.label, lang),
            datapoint: first.id,
            layout: 'default',
            options: {
                icon: first.slot.icon ?? 'mdi:chart-line',
                echartMode: 'timeseries',
                echartRange: '24h',
                echartVisibleRanges: ['6h', '24h', '7d'],
                autoHistoryInstance: true,
                echartShowLegend: items.length > 1,
                echartShowGridLines: true,
                echartShowCurrent: true,
                echartLeftUnit: unit,
                echartSeries: series,
            },
        },
        span: first.slot.span ?? 2,
        px: first.slot.height ?? (PX.echart as number),
        link: first.slot.link,
    };
}

/** Estimated px of a list with `rows` rows, at the dashboard's font scale. */
function listPx(rows: number, grid: RecipeGrid): number {
    const s = grid.fontScale ?? 1;
    return Math.round(36 * s + Math.max(1, rows) * 27 * s + 12);
}

/**
 * Estimated px of a list grouped by room: its contact and state rows (a pill each) are
 * taller than plain value rows, a room divider (14 px label, line) adds about 35 px.
 * Measured in the browser at font scale 1 and 1.3.
 */
function groupedListPx(rows: number, dividers: number, grid: RecipeGrid): number {
    const s = grid.fontScale ?? 1;
    return Math.round(36 * s + 20 + Math.max(1, rows) * (16 + 20 * s) + dividers * 35);
}

/** The device as the assistant would insert it, limited to the part the slot found. */
/** `ignore`: the part is no thing of its own here (a thermostat's window detection) — no message. */
function devicePiece(ctx: RecipeContext, c: SlotCandidate, title: string, span: number): Piece | null | 'ignore' {
    const device = deviceOf(ctx, c.deviceId);
    if (!device) return null;
    const list = suggestWidgets(device, ctx.objects);
    const partIndex = device.parts.findIndex((p) => p.mainId === c.id);
    const part = device.parts[partIndex];
    // A thermostat's "window open" detection is no window of its own.
    if (part && WINDOW_TYPES.has(part.type) && device.parts.some((p) => p.type === 'thermostat')) return 'ignore';
    // Readings the assistant offers unticked (current, battery level …) stay out as well.
    const ofPart = list.filter(
        (s) =>
            s.key.startsWith(`${partIndex}:`) &&
            (s.primary || s.placement !== 'tile') &&
            (!s.optional || part?.optional),
    );
    let pick = ofPart.some((s) => s.placement === 'tile') ? ofPart : [];
    // The part rides on another tile of its device (a window badge): it gets its own here.
    if (!pick.length) pick = ofPart.map((s) => ({ ...s, placement: 'tile' as const }));
    if (!pick.length) return null;
    const built = buildDeviceInsert(device, pick, { title });
    const type = built.widget.type;
    return {
        widget: built.widget,
        span: SPAN[type] ?? span,
        px: PX[type] ?? built.widget.gridPos.h * 28,
        defs: built.groupDefs,
    };
}

function valueTile(title: string, dp: string, unit: string, decimals: number, icon: string, iconColor?: string): Piece {
    return {
        widget: {
            type: 'value',
            title,
            datapoint: dp,
            layout: 'default',
            options: {
                icon,
                ...(iconColor ? { iconColor } : {}),
                unit: unit ? ` ${unit}` : '',
                decimals,
                showUnit: true,
                titleAlign: 'left',
                colorThresholds: [[99999999, 'var(--text-primary)']],
            },
        },
        span: 1,
        px: PX.value as number,
    };
}

/**
 * "Jetzt" computed from a counter (periodValue "rate": counted in the last minutes, per hour),
 * in the unit people read: gas m³/h, water l/min, kWh → kW, Wh → W.
 */
function rateFromCounter(title: string, dp: string, medium: string, raw: string | undefined): Piece {
    let unit = raw ? `${raw}/h` : '';
    let decimals = 2;
    let factor: number | undefined;
    if (raw === 'm³' && medium === 'water') {
        unit = 'l/min';
        factor = 1000 / 60;
        decimals = 1;
    } else if (raw === 'kWh') unit = 'kW';
    else if (raw === 'Wh') {
        unit = 'W';
        decimals = 0;
    }
    const p = valueTile(title, dp, unit, decimals, 'mdi:gauge');
    const opts = p.widget.options as Record<string, unknown>;
    opts.periodValue = 'rate';
    if (factor) opts.valueFactor = factor;
    return p;
}

/** Wh counters are shown in kWh, as people read them. */
function kwhTransform(unit: string | undefined): Record<string, unknown> {
    return unit === 'Wh' ? { valueTransform: 'wh-kwh', valueFactor: 0.001 } : {};
}

function displayUnit(unit: string | undefined): string {
    return unit === 'Wh' ? 'kWh' : (unit ?? '');
}

interface MeterSlot {
    slot: RecipeSlot;
    res: SlotResult;
    medium: string;
    flow?: string;
}

function rawUnit(ctx: RecipeContext, g: MeterSlot): string | undefined {
    const id = g.res.chosen[0];
    return g.res.candidates.find((c) => c.id === id)?.unit ?? unitOf(ctx, id);
}

/** Today / this month of one or more counters as one energiebilanz: a bar per group. */
function balancePiece(group: MeterSlot[], ctx: RecipeContext, lang: string): Piece {
    const first = group[0];
    const month = first.slot.derive === 'delta:month';
    const unit = displayUnit(rawUnit(ctx, first));
    const bars: { id: string; title: string; showRest: boolean; entries: Record<string, unknown>[] }[] = [];
    group.forEach((g, i) => {
        const raw = rawUnit(ctx, g);
        const key = g.medium === 'electricity' ? (g.flow ?? 'consumption') : g.medium;
        const fg = FLOW_GROUP[key];
        const barId = fg?.id ?? g.medium;
        const barTitle = fg ? (lang === 'de' ? fg.de : fg.en) : recipeText(g.slot.label, lang);
        let bar = bars.find((b) => b.id === barId);
        if (!bar) bars.push((bar = { id: barId, title: barTitle, showRest: false, entries: [] }));
        bar.entries.push({
            id: `e-${i + 1}`,
            datapointId: g.res.chosen[0],
            label: FLOW_LABEL[key] ? (lang === 'de' ? FLOW_LABEL[key].de : FLOW_LABEL[key].en) : barTitle,
            color: fg?.color ?? MEDIUM_COLOR[g.medium] ?? 'var(--accent)',
            aggregate: 'consumption',
            unit: displayUnit(raw),
            decimals: displayUnit(raw) === 'm³' ? 2 : 1,
            ...kwhTransform(raw),
        });
    });
    const options: Record<string, unknown> = {
        icon: month ? 'CalendarDays' : 'Sun',
        chartStyle: 'bars',
        unit,
        decimals: month ? 0 : unit === 'm³' ? 2 : 1,
        range: month ? 'custom' : '24h',
        lockRange: true,
        dayNav: false,
        dayNavDefault: true,
        showLegend: true,
        showPercent: false,
        showTotals: true,
        showBarTitles: bars.length > 1,
        totalFontSize: 20,
        legendSide: 'right',
        legendFormat: 'label-value',
        legendAlign: 'center',
        bars,
    };
    if (month) {
        options.rangeCustomValue = 1;
        options.rangeCustomUnit = 'M';
    }
    return {
        widget: {
            type: 'energiebilanz',
            title: recipeText(first.slot.label, lang),
            datapoint: '',
            layout: 'default',
            options,
        },
        span: SPAN.energiebilanz as number,
        px: PX.energiebilanz as number,
    };
}

/** Range and chips per bar size, as on dashboards that read well. */
const BUCKET_RANGE: Record<string, Record<string, unknown>> = {
    hour: { echartRange: '24h', echartDayNav: true, echartDayNavDefault: true },
    day: { echartRange: '30d', rangeChips: ['7d', '30d', '3M=Quartal'] },
    week: { echartRange: 'custom', rangeChips: ['3M', '6M', '12M'] },
    month: { echartRange: '1y', echartShowValues: true },
    year: { echartRange: 'total', echartShowValues: true },
};

const BUCKET_ICON: Record<string, string> = {
    hour: 'Clock',
    day: 'BarChart3',
    week: 'CalendarDays',
    month: 'CalendarRange',
    year: 'BarChart3',
};

/** Consumption of one or more counters as one bar chart: a bar per hour/day/week/month/year. */
function chartPiece(group: MeterSlot[], ctx: RecipeContext, lang: string): Piece {
    const first = group[0];
    const bucket =
        first.slot.bucket ??
        (first.slot.derive === 'delta:year' ? 'month' : first.slot.derive === 'delta:today' ? 'hour' : 'day');
    const unit = displayUnit(rawUnit(ctx, first));
    const decimals = bucket === 'month' || bucket === 'year' ? 0 : 1;
    const series: Record<string, unknown>[] = group.map((g, i) => {
        const key = g.medium === 'electricity' ? (g.flow ?? 'consumption') : g.medium;
        return {
            id: `s-${i + 1}`,
            name:
                group.length > 1
                    ? (FLOW_LABEL[key]?.[lang === 'de' ? 'de' : 'en'] ?? recipeText(g.slot.label, lang))
                    : recipeText(g.slot.label, lang),
            datapointId: g.res.chosen[0],
            chartType: 'bar',
            color: meterColor(g.medium, g.flow),
            aggregate: 'delta',
            deltaBucket: bucket,
            yAxisIndex: 0,
            decimals,
            periodValue: 'consumption',
            ...kwhTransform(rawUnit(ctx, g)),
        };
    });
    const compare = first.slot.compare;
    if (compare && series.length === 1) {
        series[0].name =
            lang === 'de' ? (compare === 'day' ? 'Heute' : 'Dieses Jahr') : compare === 'day' ? 'Today' : 'This year';
        series.push({
            ...series[0],
            id: 's-compare',
            name:
                lang === 'de'
                    ? compare === 'day'
                        ? 'Vortag'
                        : 'Vorjahr'
                    : compare === 'day'
                      ? 'Day before'
                      : 'Last year',
            color: 'var(--text-secondary)',
            timeShift: 1,
            timeShiftUnit: compare,
        });
    }
    return {
        widget: {
            type: 'echart',
            title: recipeText(first.slot.label, lang),
            datapoint: first.res.chosen[0],
            layout: 'default',
            options: {
                icon: BUCKET_ICON[bucket],
                echartMode: 'timeseries',
                ...BUCKET_RANGE[bucket],
                autoHistoryInstance: true,
                echartShowLegend: series.length > 1,
                echartShowGridLines: true,
                echartShowCurrent: false,
                echartLeftUnit: unit,
                echartLeftMin: 0,
                decimals,
                echartSeries: series,
            },
        },
        span: SPAN.echart as number,
        px: PX.echart as number,
    };
}

const POWER_LABEL: Record<string, { de: string; en: string }> = {
    pv: { de: 'PV', en: 'PV' },
    home: { de: 'Haus', en: 'House' },
    grid: { de: 'Netz', en: 'Grid' },
    battery: { de: 'Batterie', en: 'Battery' },
};

const POWER_COLOR: Record<string, string> = {
    pv: TONE.pv,
    home: TONE.import,
    grid: TONE.export,
    battery: TONE.battery,
};

/** Live power of the site over the last hours as one area chart. */
function powerChartPiece(
    items: { slot: RecipeSlot; res: SlotResult; source: string }[],
    ctx: RecipeContext,
    lang: string,
): Piece {
    const unit = unitOf(ctx, items[0].res.chosen[0]) ?? 'W';
    const series = items.map(({ slot, res, source }, i) => ({
        id: `s-${i + 1}`,
        name: POWER_LABEL[source]?.[lang === 'de' ? 'de' : 'en'] ?? recipeText(slot.label, lang),
        datapointId: res.chosen[0],
        chartType: 'area',
        color: POWER_COLOR[source] ?? 'var(--accent)',
        smooth: true,
        lineWidth: source === 'pv' ? 2 : 1,
        yAxisIndex: 0,
        decimals: 0,
    }));
    return {
        widget: {
            type: 'echart',
            title: recipeText(items[0].slot.label, lang),
            datapoint: items[0].res.chosen[0],
            layout: 'default',
            options: {
                icon: 'TrendingUp',
                echartMode: 'timeseries',
                echartRange: '24h',
                echartVisibleRanges: ['6h', '24h', '7d'],
                echartDayNav: true,
                echartDayNavDefault: true,
                autoHistoryInstance: true,
                echartShowLegend: true,
                echartShowGridLines: true,
                echartShowCurrent: true,
                echartLeftUnit: unit,
                echartSeries: series,
            },
        },
        span: 6,
        px: PX.echart as number,
    };
}

/** Merged power slots that become one widget of their own instead of a chart series each. */
const POWER_MERGE = new Set(['chart', 'energyflow', 'energyLive', 'energyBar']);

/** The chosen state of each site power source (`pv` → its id). */
function powerBySource(items: { res: SlotResult; source: string }[]): Partial<Record<SitePower, string>> {
    const out: Partial<Record<SitePower, string>> = {};
    for (const { res, source } of items)
        if (res.chosen[0] && !out[source as SitePower]) out[source as SitePower] = res.chosen[0];
    return out;
}

/** The evcc instance one of these states belongs to (`evcc.0`), else the first one running. */
function evccInstance(ctx: RecipeContext, ids: (string | undefined)[]): string | undefined {
    for (const id of ids) {
        const m = id ? /^(evcc\.\d+)\./.exec(id) : null;
        if (m) return m[1];
    }
    return ctx.instances.get('evcc')?.[0];
}

/**
 * State of charge next to a battery's power: evcc's own, else a % state in the same channel
 * whose id or name says SoC / Ladezustand.
 */
function batterySoc(ctx: RecipeContext, batteryId: string | undefined): string | undefined {
    if (!batteryId) return undefined;
    const evcc = /^(evcc\.\d+)\./.exec(batteryId);
    if (evcc)
        for (const p of ['status.Battery.Soc', 'status.batterySoc'])
            if (ctx.objects[`${evcc[1]}.${p}`]) return `${evcc[1]}.${p}`;
    const parent = batteryId.slice(0, batteryId.lastIndexOf('.'));
    for (const [id, o] of Object.entries(ctx.objects)) {
        if (o.type !== 'state' || id.slice(0, id.lastIndexOf('.')) !== parent) continue;
        if (String(o.common?.unit ?? '').trim() !== '%') continue;
        const name = typeof o.common?.name === 'string' ? o.common.name : JSON.stringify(o.common?.name ?? '');
        if (/soc|ladezustand|state.?of.?charge/i.test(`${id.slice(parent.length)} ${name}`)) return id;
    }
    return undefined;
}

/** evcc's loadpoints with a power state, in number order: power and (vehicle) SoC. */
function evccLoadpoints(ctx: RecipeContext, prefix: string): { n: number; power: string; soc?: string }[] {
    const out: { n: number; power: string; soc?: string }[] = [];
    for (let n = 1; n <= 10; n++) {
        const power = `${prefix}.loadpoint.${n}.status.chargePower`;
        if (!ctx.objects[power]) continue;
        const soc = `${prefix}.loadpoint.${n}.status.vehicleSoc`;
        out.push({ n, power, soc: ctx.objects[soc] ? soc : undefined });
    }
    return out;
}

/**
 * Energy flow (#1089): the house in the middle, PV above, battery left, grid right, evcc's
 * loadpoints below — from whatever adapter delivers the power, evcc only for the loadpoints.
 */
function energyFlowPiece(
    items: { slot: RecipeSlot; res: SlotResult; source: string }[],
    ctx: RecipeContext,
    lang: string,
): Piece {
    const de = lang === 'de';
    const by = powerBySource(items);
    const nodes: Record<string, unknown>[] = [];
    if (by.pv) nodes.push({ id: 'pv', role: 'source', label: 'PV', powerDatapoint: by.pv });
    if (by.battery) {
        const soc = batterySoc(ctx, by.battery);
        nodes.push({
            id: 'battery',
            role: 'battery',
            label: de ? 'Speicher' : 'Battery',
            powerDatapoint: by.battery,
            ...(soc ? { socDatapoint: soc } : {}),
        });
    }
    if (by.grid) nodes.push({ id: 'grid', role: 'grid', label: de ? 'Netz' : 'Grid', powerDatapoint: by.grid });
    const evcc = evccInstance(ctx, Object.values(by));
    // evcc tells a heater from a car only by values, which the builder does not have: the ring
    // goes to the first loadpoint with a vehicle state (the car card's), not to every one.
    const lps = evcc ? evccLoadpoints(ctx, evcc) : [];
    const carLp = lps.find((l) => l.soc)?.n;
    for (const lp of lps)
        nodes.push({
            id: `lp${lp.n}`,
            role: 'consumer',
            label: de ? `Ladepunkt ${lp.n}` : `Loadpoint ${lp.n}`,
            icon: 'mdi:ev-station',
            powerDatapoint: lp.power,
            ...(lp.soc && lp.n === carLp ? { socDatapoint: lp.soc } : {}),
        });
    return {
        widget: {
            type: 'energyflow' as WidgetType,
            title: recipeText(items[0].slot.label, lang),
            datapoint: '',
            layout: 'default',
            options: {
                showTitle: false,
                showIcon: false,
                powerUnit: 'auto',
                sizeScale: 1.2,
                diagramVAlign: 'center',
                nodes,
                ...(by.home ? { homePowerDatapoint: by.home } : {}),
            },
        },
        span: 3,
        px: 400,
    };
}

/**
 * „Aktuelle Daten“: production and consumption now as two bars. Production = PV, split into
 * feed-in, battery charging and the rest used at once; consumption = the house, split into
 * grid, battery and the rest straight from PV. Grid positive = import, battery positive =
 * discharging (evcc's signs); the bars take the part of the sign they need (signPart).
 */
function energyLivePiece(
    items: { slot: RecipeSlot; res: SlotResult; source: string }[],
    ctx: RecipeContext,
    lang: string,
): Piece {
    const de = lang === 'de';
    const by = powerBySource(items);
    const unit = unitOf(ctx, by.pv ?? by.home ?? by.grid ?? '') ?? 'W';
    const entry = (
        id: string,
        dp: string,
        sign: 'positive' | 'negative',
        label: string,
        icon: string,
        color: string,
    ) => ({
        id,
        datapointId: dp,
        signPart: sign,
        label,
        icon,
        color,
        aggregate: 'last',
    });
    const prodEntries: Record<string, unknown>[] = [];
    const useEntries: Record<string, unknown>[] = [];
    if (by.grid) {
        prodEntries.push(
            entry(
                'e-export',
                by.grid,
                'negative',
                de ? 'Einspeisung' : 'Feed-in',
                'mdi:transmission-tower-import',
                'var(--accent-green)',
            ),
        );
        useEntries.push(
            entry(
                'e-import',
                by.grid,
                'positive',
                de ? 'Netz' : 'Grid',
                'mdi:transmission-tower-export',
                'var(--accent-red)',
            ),
        );
    }
    if (by.battery) {
        prodEntries.push(
            entry(
                'e-charge',
                by.battery,
                'negative',
                de ? 'Batterie laden' : 'Battery charging',
                'mdi:battery-charging',
                'var(--accent)',
            ),
        );
        useEntries.push(
            entry(
                'e-discharge',
                by.battery,
                'positive',
                de ? 'Batterie' : 'Battery',
                'mdi:battery-arrow-down',
                'var(--accent)',
            ),
        );
    }
    const bars: Record<string, unknown>[] = [];
    if (by.pv)
        bars.push({
            id: 'g-prod',
            title: de ? 'Produktion' : 'Production',
            legendSide: 'left',
            totalDatapoint: by.pv,
            showRest: true,
            restLabel: de ? 'Eigenverbrauch' : 'Self-use',
            restColor: 'var(--accent-yellow)',
            entries: prodEntries,
        });
    bars.push({
        id: 'g-use',
        title: de ? 'Verbrauch' : 'Consumption',
        legendSide: 'right',
        ...(by.home ? { totalDatapoint: by.home, showRest: true } : {}),
        restLabel: de ? 'PV direkt' : 'PV direct',
        restColor: 'var(--accent-yellow)',
        entries: useEntries,
    });
    return {
        widget: {
            type: 'energiebilanz',
            title: recipeText(items[0].slot.label, lang),
            datapoint: '',
            layout: 'default',
            options: {
                icon: 'mdi:flash',
                lockRange: true,
                unit,
                decimals: /^kw$/i.test(unit) ? 2 : 0,
                chartStyle: 'bars',
                showTotals: true,
                showPercent: true,
                legendFormat: 'icon-value',
                bars,
            },
        },
        span: 1.5,
        px: PX.energiebilanz as number,
    };
}

/** The evcc energy bar on the found power states — with an evcc instance its loadpoints too. */
function energyBarPiece(
    items: { slot: RecipeSlot; res: SlotResult; source: string }[],
    ctx: RecipeContext,
    lang: string,
): Piece {
    const by = powerBySource(items);
    const evcc = evccInstance(ctx, Object.values(by));
    const soc = batterySoc(ctx, by.battery);
    return {
        widget: {
            type: 'evcc',
            title: recipeText(items[0].slot.label, lang),
            datapoint: '',
            layout: 'bar',
            options: {
                ...(evcc ? { evccPrefix: evcc } : {}),
                powerUnit: 'auto',
                showBattery: !!by.battery,
                showLoadpoints: !!evcc,
                showTitle: false,
                ...(by.pv ? { pvPowerDatapoint: by.pv } : {}),
                ...(by.grid ? { gridPowerDatapoint: by.grid } : {}),
                ...(by.home ? { homePowerDatapoint: by.home } : {}),
                ...(by.battery ? { batteryPowerDatapoint: by.battery } : {}),
                ...(soc ? { batterySocDatapoint: soc } : {}),
            },
        },
        span: 6,
        px: 150,
    };
}

/** A drawn electric car, side view, for the car card (no file to fetch). */
const CAR_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 140"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2e8f0"/><stop offset="1" stop-color="#94a3b8"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#334155"/><stop offset="1" stop-color="#0f172a"/></linearGradient><radialGradient id="s" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs><ellipse cx="160" cy="122" rx="150" ry="12" fill="url(#s)"/><path d="M22 98 C20 84 26 74 44 70 L92 62 C110 42 132 30 168 30 L206 30 C232 30 252 44 270 62 L292 68 C304 71 308 80 306 92 L304 100 C303 104 300 106 296 106 L28 106 C24 106 22 103 22 98 Z" fill="url(#b)"/><path d="M104 64 C118 46 136 38 164 38 L168 38 L168 64 Z" fill="url(#g)"/><path d="M176 38 L204 38 C226 38 242 48 256 64 L176 64 Z" fill="url(#g)"/><path d="M30 84 L300 84" stroke="#64748b" stroke-width="1.5" opacity="0.6"/><rect x="140" y="72" width="16" height="3" rx="1.5" fill="#475569"/><rect x="210" y="72" width="16" height="3" rx="1.5" fill="#475569"/><path d="M292 76 L304 78 L303 86 L294 85 Z" fill="#fef08a"/><path d="M24 80 L34 78 L34 88 L24 89 Z" fill="#f87171"/><path d="M190 88 l-8 12 h6 l-3 9 l10 -14 h-6 l3 -7 z" fill="#22c55e" opacity="0.9"/><circle cx="84" cy="106" r="22" fill="#0f172a"/><circle cx="84" cy="106" r="13" fill="#475569"/><circle cx="84" cy="106" r="5" fill="#cbd5e1"/><circle cx="244" cy="106" r="22" fill="#0f172a"/><circle cx="244" cy="106" r="13" fill="#475569"/><circle cx="244" cy="106" r="5" fill="#cbd5e1"/></svg>';

/**
 * The car at evcc's first loadpoint with a vehicle: a picture, its name, the charge as a bar
 * (red below 20 %) and the range, the loadpoint's mode buttons below. Null: no loadpoint
 * reports a vehicle.
 */
function evccCarPiece(ctx: RecipeContext, prefix: string, title: string, lang: string): Piece | null {
    const lp = evccLoadpoints(ctx, prefix).find((l) => l.soc);
    if (!lp) return null;
    const base = `${prefix}.loadpoint.${lp.n}.status.`;
    const has = (s: string) => !!ctx.objects[base + s];
    const cells: Record<string, unknown>[] = [
        {
            type: 'image',
            imageUrl: `data:image/svg+xml,${encodeURIComponent(CAR_SVG)}`,
            objectFit: 'contain',
            rowSpan: 3,
            align: 'center',
            valign: 'middle',
        },
        has('vehicleTitle')
            ? { type: 'dp', dpId: `${base}vehicleTitle`, fontSize: 18, bold: true, align: 'left', valign: 'bottom' }
            : { type: 'text', text: title, fontSize: 18, bold: true, align: 'left', valign: 'bottom' },
        { type: 'empty' },
        {
            type: 'progress',
            dpId: `${base}vehicleSoc`,
            min: 0,
            max: 100,
            barSize: 100,
            showValue: true,
            suffix: ' %',
            decimals: 0,
            color: 'var(--accent-green)',
            fontSize: 13,
            bold: true,
            align: 'left',
            valign: 'middle',
            conditions: [
                {
                    id: 'soc-low',
                    label: lang === 'de' ? 'Akku unter 20 %' : 'Battery below 20 %',
                    clauses: [{ datapoint: '', operator: '<', value: '20' }],
                    color: 'var(--accent-red)',
                },
            ],
        },
        { type: 'empty' },
        has('vehicleRange')
            ? {
                  type: 'dp',
                  dpId: `${base}vehicleRange`,
                  prefix: lang === 'de' ? 'Reichweite ' : 'Range ',
                  suffix: ' km',
                  decimals: 0,
                  fontSize: 14,
                  color: 'var(--text-secondary)',
                  align: 'left',
                  valign: 'top',
              }
            : { type: 'empty' },
        { type: 'component', componentKey: 'loadpoints', colSpan: 2, align: 'left', valign: 'top' },
        { type: 'empty' },
    ];
    return {
        widget: {
            type: 'evcc',
            title,
            datapoint: '',
            layout: 'custom',
            options: {
                evccPrefix: prefix,
                powerUnit: 'auto',
                showLoadpoints: true,
                visibleLoadpoints: [lp.n - 1],
                showTitle: false,
                showIcon: false,
                customGrid: {
                    cols: 2,
                    rows: 4,
                    colSizes: ['45%', '1fr'],
                    rowSizes: ['1fr', '28px', '1fr', 'auto'],
                    cells,
                },
            },
        },
        span: 3,
        px: PX.echart as number,
    };
}

/**
 * evcc's state as boxes: whether the cheap-tariff optimisation is on and the home battery's
 * charge with its mode. Null: the instance has neither.
 */
function evccStatusPiece(ctx: RecipeContext, prefix: string, title: string, lang: string): Piece | null {
    const de = lang === 'de';
    const lp = evccLoadpoints(ctx, prefix).find((l) => l.soc) ?? evccLoadpoints(ctx, prefix)[0];
    const entries: Record<string, unknown>[] = [];
    const smart = lp ? `${prefix}.loadpoint.${lp.n}.status.smartCostActive` : '';
    if (smart && ctx.objects[smart])
        entries.push({
            id: smart,
            label: de ? 'Optimierung' : 'Optimisation',
            icon: 'mdi:creation',
            displayType: 'states',
            states: [
                {
                    value: 'true',
                    label: de ? 'Günstig' : 'Cheap',
                    icon: 'mdi:circle-medium',
                    color: 'var(--accent-green)',
                },
                {
                    value: 'false',
                    label: de ? 'Aus' : 'Off',
                    icon: 'mdi:circle-medium',
                    color: 'var(--text-secondary)',
                },
            ],
        });
    const soc = batterySoc(ctx, `${prefix}.status.Battery.Power`);
    if (soc) {
        const mode = `${prefix}.status.batteryMode`;
        entries.push({
            id: soc,
            label: de ? 'Batterie' : 'Battery',
            icon: 'mdi:home-battery-outline',
            displayType: 'value',
            unit: '%',
            decimals: 0,
            colorThresholds: [
                [20, 'var(--accent-red)'],
                [50, 'var(--accent-yellow)'],
                [100, 'var(--accent-green)'],
            ],
            ...(ctx.objects[mode]
                ? {
                      subDps: [
                          {
                              id: mode,
                              align: 'right',
                              states: [
                                  { value: 'normal', label: 'Normal' },
                                  { value: 'hold', label: de ? 'Halten' : 'Hold' },
                                  { value: 'holddischarge', label: de ? 'Halten' : 'Hold' },
                                  { value: 'charge', label: de ? 'Netzladen' : 'Grid charging' },
                                  { value: 'unknown', label: '' },
                              ],
                          },
                      ],
                  }
                : {}),
        });
    }
    if (!entries.length) return null;
    return {
        widget: {
            type: 'list',
            title,
            datapoint: '',
            layout: 'default',
            options: {
                showTitle: false,
                showIcon: false,
                rowStyle: 'boxed',
                showDividers: false,
                labelFontSize: 15,
                valueFontSize: 14,
                entries,
            },
        },
        span: 1,
        px: 200,
    };
}

/**
 * The weather page's charts (#1089), as on a hand-built one: the forecast of the place
 * (series source `weather`) next to what the outside sensor measured. `hourly`: temperature
 * forecast (the day before's for the past) and measured, rain risk, precipitation forecast and
 * fallen, a frost line. `daily`: highs and lows forecast and measured (calendar max/min), rain
 * risk. Both page into the future and move together (nav group). No sensor: forecast only.
 */
function weatherChartPiece(slot: RecipeSlot, measuredDp: string | undefined, lang: string): Piece {
    const de = lang === 'de';
    const daily = (slot.options as { chart?: string } | undefined)?.chart === 'daily';
    const w = (id: string, name: string, field: string, extra: Record<string, unknown>) => ({
        id,
        name,
        source: 'weather',
        weatherField: field,
        datapointId: '',
        yAxisIndex: 0,
        ...extra,
    });
    const measured = (id: string, name: string, extra: Record<string, unknown>) =>
        measuredDp ? [{ id, name, datapointId: measuredDp, yAxisIndex: 0, ...extra }] : [];
    const tempAxis = {
        type: 'value',
        scale: true,
        axisLabel: { formatter: '{value} °C', color: '#9ca3af' },
        splitLine: { lineStyle: { color: 'rgba(156,163,175,0.15)' } },
    };
    const series = daily
        ? [
              w('s-maxp', de ? 'Höchst Prognose' : 'High forecast', 'dayTemperatureMax', {
                  weatherRun: 'previous',
                  chartType: 'line',
                  color: '#f97316',
                  smooth: true,
                  lineWidth: 3,
                  decimals: 0,
                  showValues: true,
              }),
              w('s-minp', de ? 'Tiefst Prognose' : 'Low forecast', 'dayTemperatureMin', {
                  weatherRun: 'previous',
                  chartType: 'line',
                  color: '#3b82f6',
                  smooth: true,
                  lineWidth: 3,
                  decimals: 0,
                  showValues: true,
              }),
              ...measured('s-maxi', de ? 'Höchst gemessen' : 'High measured', {
                  aggregate: 'max',
                  deltaBucket: 'day',
                  chartType: 'scatter',
                  color: '#b45309',
                  decimals: 1,
              }),
              ...measured('s-mini', de ? 'Tiefst gemessen' : 'Low measured', {
                  aggregate: 'min',
                  deltaBucket: 'day',
                  chartType: 'scatter',
                  color: '#1e3a8a',
                  decimals: 1,
              }),
              w('s-prob', de ? 'Regenrisiko' : 'Chance of rain', 'dayPrecipitationProbability', {
                  chartType: 'bar',
                  color: '#bfdbfe',
                  yAxisIndex: 1,
                  decimals: 0,
              }),
          ]
        : [
              w('s-prog', de ? 'Temperatur Prognose' : 'Temperature forecast', 'temperature', {
                  weatherRun: 'previous',
                  chartType: 'line',
                  color: '#eab308',
                  smooth: true,
                  lineWidth: 2,
                  decimals: 1,
              }),
              ...measured('s-ist', de ? 'Temperatur gemessen' : 'Temperature measured', {
                  chartType: 'line',
                  color: '#16a34a',
                  smooth: true,
                  lineWidth: 3,
                  decimals: 1,
              }),
              w('s-prob', de ? 'Regenrisiko' : 'Chance of rain', 'precipitationProbability', {
                  chartType: 'area',
                  color: '#3b82f6',
                  yAxisIndex: 1,
                  smooth: true,
                  lineWidth: 1,
                  areaOpacity: 20,
                  decimals: 0,
              }),
              w('s-pp', de ? 'Niederschlag Prognose' : 'Precipitation forecast', 'precipitation', {
                  weatherRun: 'previous',
                  chartType: 'bar',
                  color: '#93c5fd',
                  yAxisIndex: 2,
                  decimals: 1,
              }),
              w('s-pi', de ? 'Niederschlag gefallen' : 'Precipitation fallen', 'precipitation', {
                  weatherRun: 'analysis',
                  chartType: 'bar',
                  color: '#1d4ed8',
                  yAxisIndex: 2,
                  decimals: 1,
              }),
          ];
    const yAxis = daily
        ? [tempAxis, { type: 'value', min: 0, max: 250, show: false }]
        : [
              tempAxis,
              {
                  type: 'value',
                  min: 0,
                  max: 100,
                  axisLabel: { formatter: '{value} %', color: '#9ca3af' },
                  splitLine: { show: false },
              },
              { type: 'value', min: 0, max: 4, show: false },
          ];
    return {
        widget: {
            type: 'echart',
            title: recipeText(slot.label, lang),
            datapoint: '',
            layout: 'default',
            options: {
                icon: daily ? 'mdi:calendar-week' : 'mdi:clock-outline',
                echartMode: 'timeseries',
                echartRange: '7d',
                rangeChips: de
                    ? ['2d+36h=2 Tage', '7d+5d=Woche', '14d+12d=2 Wochen']
                    : ['2d+36h=2 days', '7d+5d=Week', '14d+12d=2 weeks'],
                autoHistoryInstance: true,
                echartJsonExtra: JSON.stringify({ yAxis }),
                echartSeries: series,
                echartDayNav: true,
                echartDayNavDefault: false,
                echartNavAnchor: 'start',
                echartNavFuture: 'data',
                echartNavCurrent: 'starts-today',
                echartNavGroup: 'wetter',
                echartShowLegend: true,
                echartShowXAxis: true,
                echartShowYAxis: true,
                echartShowYAxisRight: !daily,
                echartShowGridLines: true,
                echartShowCurrent: false,
                echartAnimation: false,
                echartNowLine: true,
                echartNowLineLabel: de ? 'jetzt' : 'now',
                echartNowLinePosition: 'top',
                echartLeftUnit: '°C',
                echartRightUnit: '%',
                fullscreenWidget: true,
                ...(daily
                    ? {}
                    : {
                          echartRefLines: [
                              {
                                  id: 'rl-frost',
                                  value: 0,
                                  axis: 0,
                                  color: '#38bdf8',
                                  lineType: 'dashed',
                                  label: 'Frost 0 °C',
                              },
                          ],
                      }),
            },
        },
        span: slot.span ?? 6,
        px: slot.height ?? 440,
    };
}

/** Who is at home: one row per person, „zu Hause“ / „unterwegs“. */
function presencePiece(
    ids: string[],
    ctx: RecipeContext,
    title: string,
    lang: string,
    grid: RecipeGrid,
    span?: number,
): Piece {
    const de = lang === 'de';
    const entries = ids.map((id) => ({
        id,
        label: ctx.presence.find((p) => p.id === id)?.name ?? id,
        displayType: 'states',
        icon: 'mdi:account',
        writable: false,
        states: [
            {
                value: 'true',
                label: de ? 'zu Hause' : 'at home',
                color: 'var(--accent-green)',
                icon: 'mdi:home-account',
            },
            { value: 'false', label: de ? 'unterwegs' : 'away', color: 'var(--text-secondary)', icon: 'mdi:walk' },
        ],
    }));
    return {
        widget: {
            type: 'list',
            title,
            datapoint: '',
            layout: 'default',
            options: { icon: 'UsersRound', showDividers: true, showCount: false, hideFilterButton: true, entries },
        },
        span: span ?? 2,
        // State chips make a row taller than a plain value row.
        px: Math.round((36 + entries.length * 36) * (grid.fontScale ?? 1) + 12),
    };
}

function statusPiece(items: { slot: RecipeSlot; res: SlotResult }[], room: string | undefined, lang: string): Piece {
    const types = new Set(
        items.flatMap(({ slot }) => needsOf(slot).flatMap((n) => (n.kind === 'device' ? n.types : []))),
    );
    const options: Record<string, unknown> = {
        showTitle: true,
        catWindow: ['window', 'windowTilt', 'door'].some((t) => types.has(t)),
        catAlarm: ['fireAlarm', 'floodAlarm'].some((t) => types.has(t)),
        catBattery: false,
        catUnreach: false,
        catLight: [...LIGHT_TYPES].some((t) => types.has(t)),
        valueFilter: 'alerts',
        showAllClear: true,
        allClearText: lang === 'de' ? 'Alles in Ordnung' : 'All clear',
        showRoom: !room,
        showCount: true,
        showSince: true,
        sortBy: 'severity',
        contentAlign: 'center',
        namePattern: '<Gerät>',
        nameFilters: [
            { id: 'nf-1', field: 'Gerät', op: 'regexReplace', value: ':\\d+$', value2: '' },
            {
                id: 'nf-2',
                field: 'Gerät',
                op: 'regexReplace',
                value: '(Fensterkontakt|Drehgriffkontakt)\\.?',
                value2: '',
            },
            { id: 'nf-3', field: 'Gerät', op: 'regexReplace', value: '\\.', value2: ' ' },
        ],
    };
    if (room) options.filterRooms = room;
    Object.assign(options, items[0].slot.options);
    if (options.catLight) options.categoryColors = { window: 'var(--accent-red)', light: '#facc15' };
    return {
        widget: {
            type: 'statusoverview',
            title: recipeText(items[0].slot.label, lang),
            datapoint: '',
            layout: 'card',
            options,
        },
        span: items[0].slot.span ?? (SPAN.statusoverview as number),
        px: PX.statusoverview as number,
    };
}

/** The pieces of one section, in recipe order; slots with the same `merge` key become one. */
function sectionPieces(
    section: RecipeSection,
    result: { slots: SlotResult[] },
    ctx: RecipeContext,
    grid: RecipeGrid,
    room: string | undefined,
    lang: string,
    off: ReadonlySet<string> | undefined,
    skip: (slotId: string, r: SlotSkip) => void,
    index: SlotIndex = new Map(),
    answers: Record<string, Record<string, unknown>> = {},
): Piece[] {
    const pieces: (Piece | null)[] = [];
    const merged = new Map<
        string,
        {
            at: number;
            meters: MeterSlot[];
            status: { slot: RecipeSlot; res: SlotResult }[];
            power: { slot: RecipeSlot; res: SlotResult; source: string }[];
            states: { slot: RecipeSlot; id: string }[];
        }
    >();

    for (const slot of section.slots) {
        // Every piece this slot makes carries its stack key (`continue` passes through finally).
        const from = pieces.length;
        try {
            if (off?.has(slot.id)) continue;
            const res = result.slots.find((s) => s.slotId === slot.id);
            if (!res || res.status === 'missing') continue;
            const title = recipeText(slot.label, lang);
            // Only collects datapoints for other slots (`bind`): no widget of its own.
            if (slot.widget === 'input') continue;
            if (slot.widget === 'payback') {
                pieces.push(paybackPiece(slot, title, ctx, index, answers, off));
                continue;
            }
            const needs = needsOf(slot);
            const meter = needs.find((n) => n.kind === 'meter');
            const powerNeed = needs.find((n) => n.kind === 'power');
            // One state below the found adapter instance (slot `state`, or the need's own for
            // its adapter): a tile, or its history.
            const stateCand = res.candidates.find((c) => c.id === res.chosen[0]);
            const stateSlot =
                slot.state || needs.some((n) => n.kind === 'adapter' && n.state)
                    ? { ...slot, options: { ...slot.options, ...stateCand?.options } }
                    : undefined;
            const stateId =
                stateCand?.stateId ??
                (slot.state && res.chosen[0] ? adapterState(ctx, res.chosen[0], slot.state) : undefined);
            if (stateSlot) {
                if (!stateId) {
                    skip(slot.id, 'no-source');
                    continue;
                }
                if (slot.widget === 'chart') {
                    if (!stateCand?.logged) {
                        skip(slot.id, 'no-history');
                        continue;
                    }
                    if (slot.merge) {
                        let m = merged.get(slot.merge);
                        if (!m) {
                            m = { at: pieces.length, meters: [], status: [], power: [], states: [] };
                            merged.set(slot.merge, m);
                            pieces.push(null);
                        }
                        m.states.push({ slot: stateSlot, id: stateId });
                    } else pieces.push(stateChartPiece([{ slot: stateSlot, id: stateId }], ctx, lang));
                    continue;
                }
                pieces.push(stateTile(stateSlot, stateId, ctx, title));
                continue;
            }

            // Merged widgets: collected here, built where their first slot stands.
            const mergeable =
                (meter && slot.derive && slot.derive !== 'rate') ||
                slot.widget === 'statusoverview' ||
                (powerNeed && POWER_MERGE.has(slot.widget));
            if (slot.merge && mergeable) {
                let m = merged.get(slot.merge);
                if (!m) {
                    m = { at: pieces.length, meters: [], status: [], power: [], states: [] };
                    merged.set(slot.merge, m);
                    pieces.push(null);
                }
                if (meter && meter.kind === 'meter')
                    m.meters.push({ slot, res, medium: meter.medium, flow: meter.flow });
                else if (powerNeed && powerNeed.kind === 'power') m.power.push({ slot, res, source: powerNeed.source });
                else m.status.push({ slot, res });
                continue;
            }

            if (slot.widget === 'weatherChart') {
                pieces.push(weatherChartPiece(slot, res.chosen[0], lang));
                continue;
            }
            // The weather widget with the outside sensor as its local temperature (none found: without).
            if (slot.widget === 'weather' && needs.some((n) => n.kind === 'none')) {
                pieces.push({
                    widget: {
                        type: 'weather',
                        title,
                        datapoint: '',
                        layout: (slot.layout ?? 'default') as WidgetConfig['layout'],
                        options: {
                            showTitle: false,
                            showIcon: false,
                            ...slot.options,
                            ...(res.chosen[0] ? { localTempDatapoint: res.chosen[0] } : {}),
                        },
                    },
                    span: slot.span ?? (SPAN.weather as number),
                    px: slot.height ?? (PX.weather as number),
                });
                continue;
            }

            // Widgets that read ioBroker itself (instances, scripts, logs): the adapter need only
            // says whether the page makes sense here.
            if (needs.every((n) => n.kind === 'none') || SELF_SOURCED.has(slot.widget)) {
                const options: Record<string, unknown> =
                    slot.widget === 'clock'
                        ? {
                              showTitle: false,
                              showIcon: false,
                              display: 'both',
                              dateLength: 'long',
                              showWeek: true,
                              showSunrise: true,
                              showSunset: true,
                          }
                        : {};
                pieces.push({
                    widget: {
                        type: slot.widget as WidgetType,
                        title,
                        datapoint: '',
                        layout: (slot.layout ?? 'default') as WidgetConfig['layout'],
                        options: { ...options, ...slot.options },
                    },
                    span: slot.span ?? SPAN[slot.widget] ?? 2,
                    px: slot.height ?? PX[slot.widget] ?? 216,
                });
                continue;
            }

            if (meter && meter.kind === 'meter') {
                const cand = res.candidates.find((c) => c.id === res.chosen[0]);
                if (!slot.derive) {
                    // The counter itself (Zählerstand).
                    const u = displayUnit(cand?.unit ?? unitOf(ctx, cand?.id ?? ''));
                    const p = valueTile(
                        title,
                        res.chosen[0],
                        cand?.unit ?? '',
                        u === 'm³' ? 3 : 1,
                        slot.icon ?? 'mdi:counter',
                        meterColor(meter.medium, meter.flow),
                    );
                    // Wh counters read in kWh, like their period tiles.
                    if ((cand?.unit ?? unitOf(ctx, res.chosen[0])) === 'Wh') {
                        const opts = p.widget.options as Record<string, unknown>;
                        opts.unit = ' kWh';
                        opts.valueFactor = 0.001;
                        opts.valueTransform = 'wh-kwh';
                    }
                    p.link = slot.link;
                    pieces.push(p);
                    continue;
                }
                if (slot.derive === 'rate') {
                    if (!cand?.rateId) {
                        // No current value next to the counter: AURA computes it from the counter's
                        // last minutes (periodValue "rate", per hour).
                        const p = rateFromCounter(
                            title,
                            res.chosen[0],
                            meter.medium,
                            cand?.unit ?? unitOf(ctx, res.chosen[0]),
                        );
                        (p.widget.options as Record<string, unknown>).icon =
                            slot.icon ?? RATE_ICON[meter.medium] ?? 'mdi:gauge';
                        (p.widget.options as Record<string, unknown>).iconColor = meterColor(meter.medium, meter.flow);
                        p.link = slot.link;
                        pieces.push(p);
                        continue;
                    }
                    const u = unitOf(ctx, cand.rateId) ?? '';
                    const p = valueTile(
                        title,
                        cand.rateId,
                        u,
                        1,
                        slot.icon ?? RATE_ICON[meter.medium] ?? 'mdi:gauge',
                        meterColor(meter.medium, meter.flow),
                    );
                    p.link = slot.link;
                    pieces.push(p);
                    continue;
                }
                if (slot.widget === 'value') {
                    // What the counter counted in a calendar period, as a tile (periodValue).
                    const period = slot.period ?? DERIVE_PERIOD[slot.derive] ?? 'today';
                    const raw = cand?.unit ?? unitOf(ctx, res.chosen[0]);
                    // Water today in litres, as people read it; Wh in kWh.
                    const litres = meter.medium === 'water' && raw === 'm³' && SHORT_PERIODS.has(period);
                    const unit = litres ? 'l' : displayUnit(raw);
                    const decimals = litres ? 0 : unit === 'm³' ? (SHORT_PERIODS.has(period) ? 2 : 1) : 1;
                    const p = valueTile(
                        title,
                        res.chosen[0],
                        unit,
                        decimals,
                        slot.icon ?? PERIOD_ICON[period] ?? 'mdi:calendar-today',
                        meterColor(meter.medium, meter.flow),
                    );
                    const opts = p.widget.options as Record<string, unknown>;
                    opts.periodValue = period;
                    if (litres) opts.valueFactor = 1000;
                    else if (raw === 'Wh') {
                        opts.valueFactor = 0.001;
                        opts.valueTransform = 'wh-kwh';
                    }
                    p.link = slot.link;
                    pieces.push(p);
                    continue;
                }
                const one = [{ slot, res, medium: meter.medium, flow: meter.flow }];
                const p = slot.widget === 'chart' ? chartPiece(one, ctx, lang) : balancePiece(one, ctx, lang);
                if (slot.span) p.span = slot.span;
                p.link = slot.link;
                pieces.push(p);
                continue;
            }

            const power = needs.find((n) => n.kind === 'power');
            if (power && power.kind === 'power') {
                const id = res.chosen[0];
                const p = valueTile(
                    title,
                    id,
                    unitOf(ctx, id) ?? 'W',
                    0,
                    slot.icon ?? POWER_ICON[power.source] ?? 'mdi:flash',
                    POWER_COLOR[power.source],
                );
                (p.widget.options as Record<string, unknown>).colorThresholds = [
                    [50, 'var(--text-secondary)'],
                    [99999999, 'var(--text-primary)'],
                ];
                p.link = slot.link;
                pieces.push(p);
                continue;
            }

            if (slot.widget === 'statusoverview') {
                const p = statusPiece([{ slot, res }], room, lang);
                if (slot.height) p.px = slot.height;
                pieces.push(p);
                continue;
            }

            // A small room's things as tiles: each device as the device assistant draws it,
            // a loose state as a value tile.
            if (slot.widget === 'tiles') {
                // Two tiles per list column: six in a row on a wide page, four on a narrow one.
                const span = tileSpan(grid);
                for (const id of res.chosen) {
                    const c = res.candidates.find((x) => x.id === id);
                    if (!c) continue;
                    const name = shortName(c.name, room);
                    const p = c.deviceId ? devicePiece(ctx, c, name, span) : null;
                    if (p === 'ignore') continue;
                    const unit = unitOf(ctx, id) ?? '';
                    const tile = p ?? valueTile(name, id, unit, unit === '%' ? 0 : 1, 'mdi:information-outline');
                    tile.span = span;
                    tile.keepSpan = true;
                    // All tiles of a room at one small height; a lock as its bar.
                    tile.px = TILE_PX;
                    if (tile.widget.type === 'lock') tile.widget.layout = 'compact';
                    pieces.push(tile);
                }
                continue;
            }

            // A room's reading (its temperature, its humidity) as a tile.
            if (slot.widget === 'value' && needs.some((n) => n.kind === 'room')) {
                const id = res.chosen[0];
                const unit = unitOf(ctx, id) ?? '';
                const p = valueTile(title, id, unit, unit === '%' ? 0 : 1, slot.icon ?? 'mdi:thermometer');
                if (slot.span) p.span = slot.span;
                if (slot.layout) p.widget.layout = slot.layout as WidgetConfig['layout'];
                if (slot.height) p.px = slot.height;
                pieces.push(p);
                continue;
            }

            if (needs.some((n) => n.kind === 'presence')) {
                pieces.push(presencePiece(res.chosen, ctx, title, lang, grid, slot.span));
                continue;
            }

            if (slot.widget === 'list') {
                const found = res.chosen
                    .map((id) => res.candidates.find((c) => c.id === id))
                    .filter((c): c is SlotCandidate => !!c)
                    // A thermostat's "window open" detection is no window of its own.
                    .filter(
                        (c) =>
                            !(
                                WINDOW_TYPES.has(c.partType ?? '') &&
                                deviceOf(ctx, c.deviceId)?.parts.some((p) => p.type === 'thermostat')
                            ),
                    );
                const grouped = (slot.groupBy === 'room' && !room) || slot.groupBy === 'group';
                const rows =
                    slot.groupBy === 'group'
                        ? groupRowsByGroup(found.map((c) => ({ c, row: listEntry(ctx, c, room) })))
                        : slot.groupBy === 'room' && !room
                          ? groupRowsByRoom(
                                ctx,
                                found.map((c) => ({ c, row: listEntry(ctx, c, undefined) })),
                            )
                          : found.map((c) => listEntry(ctx, c, room));
                const types = new Set(res.candidates.map((c) => c.partType));
                const options: Record<string, unknown> = {
                    icon: slot.icon ?? 'List',
                    entries: rows,
                    showDividers: true,
                    showCount: false,
                    hideFilterButton: true,
                    autoHeight: true,
                    ...slot.options,
                };
                if ([...types].every((t) => !!t && LIGHT_TYPES.has(t))) {
                    options.groupSwitch = true;
                    options.groupActionType = 'switch';
                    options.groupDimmerOnValue = 100;
                }
                const roomGroups =
                    grouped && !slot.height
                        ? rows.reduce<Record<string, unknown>[][]>((acc, r) => {
                              if (r.divider || !acc.length) acc.push([]);
                              acc[acc.length - 1].push(r);
                              return acc;
                          }, [])
                        : undefined;
                pieces.push({
                    roomGroups,
                    widget: { type: 'list', title, datapoint: '', layout: 'default', options },
                    span: slot.span ?? (SPAN.list as number),
                    px:
                        slot.height ??
                        (slot.groupBy
                            ? groupedListPx(
                                  rows.filter((r) => !r.divider).length,
                                  rows.filter((r) => r.divider).length,
                                  grid,
                              )
                            : listPx(rows.length, grid)),
                });
                continue;
            }

            if (slot.widget === 'calendar') {
                const colors = ['var(--accent)', 'var(--accent-green)', 'var(--accent-yellow)', 'var(--accent-red)'];
                const calendars = res.chosen
                    .filter((inst) => ctx.objects[`${inst}.data.table`])
                    .map((inst, i) => ({
                        id: `cal-${i + 1}`,
                        url: '',
                        name: inst,
                        color: colors[i % colors.length],
                        showName: false,
                        type: 'adapter',
                        datapoint: `${inst}.data.table`,
                    }));
                if (!calendars.length) {
                    skip(slot.id, 'no-source');
                    continue;
                }
                pieces.push({
                    widget: {
                        type: 'calendar',
                        title,
                        datapoint: '',
                        layout: 'agenda',
                        options: {
                            icon: 'CalendarDays',
                            calendars,
                            daysAhead: 14,
                            maxEvents: 3,
                            showMore: true,
                            showDate: true,
                            showSummary: true,
                            showLocation: false,
                            showCalName: false,
                        },
                    },
                    span: slot.span ?? (SPAN.calendar as number),
                    px: PX.calendar as number,
                });
                continue;
            }

            if (slot.widget === 'trashSchedule') {
                const dp = `${res.chosen[0]}.type.json`;
                if (!ctx.objects[dp]) {
                    skip(slot.id, 'no-source');
                    continue;
                }
                pieces.push({
                    widget: {
                        type: 'trashSchedule',
                        title,
                        datapoint: dp,
                        layout: 'compact',
                        options: {
                            icon: 'Truck',
                            showNames: true,
                            showDays: true,
                            showDate: true,
                            dateFormat: 'EE dd.MM.',
                        },
                    },
                    span: slot.span ?? (SPAN.trashSchedule as number),
                    px: PX.trashSchedule as number,
                });
                continue;
            }

            // A detected device (lock, thermostat, evcc, weather …): the device assistant's widget,
            // one per chosen part. An adapter instance found instead: the widget on that instance.
            for (const id of res.chosen) {
                const c = res.candidates.find((x) => x.id === id);
                // A camera of the cameras adapter: its stream (or snapshot) URL, no device.
                if (c?.camera) {
                    pieces.push({
                        widget: {
                            type: 'camera',
                            title: res.chosen.length > 1 ? c.name : title,
                            datapoint: '',
                            layout: 'default',
                            options: {
                                icon: 'Camera',
                                streamUrl: c.camera.url,
                                refreshInterval: c.camera.live ? 0 : 5,
                                fitMode: 'cover',
                                ...slot.options,
                            },
                        },
                        span: slot.span ?? 2,
                        px: slot.height ?? 420,
                    });
                    continue;
                }
                if (c?.deviceId) {
                    // On a room page the device's own (short) name tells them apart; elsewhere the slot names it.
                    const own = room || res.chosen.length > 1 ? shortName(c.name, room) : title;
                    const p = devicePiece(ctx, c, own, slot.span ?? 2);
                    if (p === 'ignore') continue;
                    if (p) {
                        if (slot.span) p.span = slot.span;
                        // The recipe may ask for a smaller look (a lock as a compact bar).
                        // Not every device widget has the asked look (a climate widget has no compact one).
                        if (slot.layout && !(slot.layout === 'compact' && NO_COMPACT.has(p.widget.type))) {
                            p.widget.layout = slot.layout as WidgetConfig['layout'];
                            if (slot.height) p.px = slot.height;
                        } else if (slot.height && !slot.layout) p.px = slot.height;
                        if (slot.options) p.widget.options = { ...p.widget.options, ...slot.options };
                        pieces.push(p);
                    } else skip(slot.id, 'no-widget');
                    continue;
                }
                if (slot.widget === 'weather') {
                    pieces.push({
                        widget: {
                            type: 'weather',
                            title,
                            datapoint: '',
                            layout: 'default',
                            options: { showTitle: false, showIcon: false, forecastDays: 4 },
                        },
                        span: slot.span ?? (SPAN.weather as number),
                        px: PX.weather as number,
                    });
                } else if (slot.widget === 'evccStatus') {
                    const box = evccStatusPiece(ctx, id, title, lang);
                    if (box) {
                        if (slot.span) box.span = slot.span;
                        pieces.push(box);
                    } else skip(slot.id, 'no-source');
                } else if (slot.widget === 'evccCar') {
                    const car = evccCarPiece(ctx, id, title, lang);
                    if (car) {
                        if (slot.span) car.span = slot.span;
                        pieces.push(car);
                    } else skip(slot.id, 'no-source');
                } else if (slot.widget === 'evcc') {
                    pieces.push({
                        widget: {
                            type: 'evcc',
                            title,
                            datapoint: '',
                            layout: 'bar',
                            options: { evccPrefix: id, showTitle: false, showIcon: false },
                        },
                        span: slot.span ?? (SPAN.evcc as number),
                        px: PX.evcc as number,
                    });
                } else {
                    skip(slot.id, 'no-widget');
                }
            }
        } finally {
            for (let i = from; i < pieces.length; i++) {
                const piece = pieces[i];
                if (piece && slot.stack) piece.stack = slot.stack;
                if (piece && slot.row) piece.row = slot.row;
                if (piece && slot.column !== undefined) piece.column = slot.column;
                if (piece && slot.tileSpan) {
                    piece.span = slot.tileSpan * tileSpan(grid);
                    piece.keepSpan = true;
                }
            }
        }
    }

    for (const m of merged.values()) {
        let p: Piece | null = null;
        if (m.states.length) p = stateChartPiece(m.states, ctx, lang);
        else if (m.status.length) p = statusPiece(m.status, room, lang);
        else if (m.power.length) {
            const kind = m.power[0].slot.widget;
            p =
                kind === 'energyflow'
                    ? energyFlowPiece(m.power, ctx, lang)
                    : kind === 'energyLive'
                      ? energyLivePiece(m.power, ctx, lang)
                      : kind === 'energyBar'
                        ? energyBarPiece(m.power, ctx, lang)
                        : powerChartPiece(m.power, ctx, lang);
            if (m.power[0].slot.span) p.span = m.power[0].slot.span;
            if (m.power[0].slot.height) p.px = m.power[0].slot.height;
            if (m.power[0].slot.stack) p.stack = m.power[0].slot.stack;
            if (m.power[0].slot.row) p.row = m.power[0].slot.row;
            p.link = m.power[0].slot.link;
        } else if (m.meters.length) {
            p =
                m.meters[0].slot.widget === 'chart'
                    ? chartPiece(m.meters, ctx, lang)
                    : balancePiece(m.meters, ctx, lang);
            if (m.meters[0].slot.span) p.span = m.meters[0].slot.span;
            p.link = m.meters[0].slot.link;
        }
        // A merged widget stands in its column and row like the slot it starts with.
        const first = (m.states[0] ?? m.status[0] ?? m.power[0] ?? m.meters[0])?.slot;
        if (p && first?.stack) p.stack = first.stack;
        if (p && first?.row) p.row = first.row;
        pieces[m.at] = p;
    }
    return pieces.filter((p): p is Piece => !!p);
}

/**
 * Widths in columns for `spans` (shares of BAND_SHARES). A row that is nearly full is
 * stretched to end exactly at the right edge; a short one (a single thermostat) is
 * stretched by at most half again and stays left — a lone widget at full width looks
 * blown up.
 */
function widths(spans: number[], cols: number, keep = false): number[] {
    const total = spans.reduce((a, b) => a + b, 0);
    // `keep`: a short last row of tiles keeps the tiles' width instead of stretching them.
    const scale = keep ? 1 : Math.min(BAND_SHARES / total, 1.5);
    const fills = total * scale >= BAND_SHARES - 1e-6;
    // Round the edges, not each width: the same shares end in the same column in every row
    // (a 3-share card lines up with two 1.5-share tiles above it, also with an odd column count).
    let used = 0;
    let shares = 0;
    return spans.map((s, i) => {
        if (fills && i === spans.length - 1) return cols - used;
        shares += s * scale;
        const w = Math.max(2, Math.round((shares / BAND_SHARES) * cols) - used);
        used += w;
        return w;
    });
}

/**
 * An Amortisation widget: the slot's options, the wizard's answers, and the counters the
 * bound slots chose. A tile with `sourceSlot` reads the widget of that slot instead.
 */
function paybackPiece(
    slot: RecipeSlot,
    title: string,
    ctx: RecipeContext,
    index: SlotIndex,
    answers: Record<string, Record<string, unknown>>,
    off: ReadonlySet<string> | undefined,
): Piece {
    const options: Record<string, unknown> = {
        ...slot.options,
        ...(slot.answers && !slot.sourceSlot ? answers[slot.answers] : {}),
    };
    if (!slot.sourceSlot) {
        for (const [key, b] of Object.entries(slot.bind ?? {})) {
            const src = index.get(b.slot);
            if (!src || off?.has(b.slot) || src.res.status === 'missing' || !src.res.chosen.length) continue;
            const counter = (id: string, i: number) => {
                const cand = src.res.candidates.find((c) => c.id === id);
                return {
                    id: `${key}${i ? i + 1 : ''}`,
                    datapoint: id,
                    label: shortName(cand?.name ?? id.split('.').pop() ?? id),
                    unit: 'auto',
                };
            };
            if (b.as === 'counters') options[key] = src.res.chosen.map(counter);
            else if (b.as === 'counter') options[key] = counter(src.res.chosen[0], 0);
            else options[key] = src.res.chosen[0];
        }
    }
    void ctx;
    return {
        widget: {
            type: 'payback' as WidgetType,
            title,
            datapoint: '',
            layout: (slot.layout ?? 'default') as WidgetConfig['layout'],
            options: options as WidgetConfig['options'],
        },
        span: slot.span ?? 2,
        px: slot.height ?? 216,
        slotId: slot.id,
        sourceSlot: slot.sourceSlot,
    };
}

/** The group defs a widget needs, its own and those of groups inside them. */
export function defsOfWidget(
    widget: WidgetConfig,
    all: Record<string, WidgetConfig[]>,
): Record<string, WidgetConfig[]> {
    const out: Record<string, WidgetConfig[]> = {};
    const visit = (w: WidgetConfig) => {
        if (!hostsGroupDef(w)) return;
        const id = w.options?.defId as string | undefined;
        if (!id || out[id] || !all[id]) return;
        out[id] = all[id];
        all[id].forEach(visit);
    };
    visit(widget);
    return out;
}

/** One tab for `resolved`, laid out in `grid`. */
export function buildRecipePage(
    recipe: DashboardRecipe,
    resolved: ResolvedRecipe,
    ctx: RecipeContext,
    grid: RecipeGrid,
    options: BuildPageOptions = {},
): RecipePage {
    const lang = options.lang ?? ctx.lang;
    const cols = Math.max(6, grid.cols);
    const widgets: WidgetConfig[] = [];
    const groupDefs: Record<string, WidgetConfig[]> = {};
    const skipped: RecipePage['skipped'] = [];
    const links: Record<string, string> = {};
    let seq = 0;
    let defSeq = 0;
    let y = 0;
    const slotWidget = new Map<string, string>();
    const sourceRefs: { widgetId: string; slotId: string }[] = [];

    // Every slot result by id; a slot with `same` takes over that slot's choice.
    const index: SlotIndex = new Map();
    for (const section of recipe.sections) {
        const result = resolved.sections.find((s) => s.sectionId === section.id);
        for (const slot of section.slots) {
            const res = result?.slots.find((s) => s.slotId === slot.id);
            if (res) index.set(slot.id, { slot, res });
        }
    }
    const sections = resolved.sections.map((sec) => ({
        ...sec,
        slots: sec.slots.map((res) => {
            const slot = index.get(res.slotId)?.slot;
            const from = slot?.same ? index.get(slot.same)?.res : undefined;
            if (!from) return res;
            // The slot it follows is switched off: so is this one (the assistant does not list it).
            if (options.off?.has(slot!.same!)) return { ...res, status: 'missing' as const, chosen: [] };
            return { ...res, status: from.status, chosen: from.chosen, candidates: from.candidates };
        }),
    }));

    const place = (p: Piece, x: number, py: number, w: number, h: number): void => {
        if (p.children) {
            // A stack: each row at its own height, the last one takes what the band has left;
            // the pieces of a row share the width by their spans.
            const rows = stackRows(p.children);
            let cy = py;
            rows.forEach((row, i) => {
                const last = i === rows.length - 1;
                const ch = last ? Math.max(1, py + h - cy) : rowsFor(Math.max(...row.map((c) => c.px)), grid);
                const total = row.reduce((n, c) => n + c.span, 0);
                let used = 0;
                let shares = 0;
                row.forEach((c, j) => {
                    shares += c.span;
                    const end = j === row.length - 1 ? w : Math.round((w * shares) / total);
                    place(c, x + used, cy, end - used, ch);
                    used = end;
                });
                cy += ch;
            });
            return;
        }
        const widget = { ...p.widget, id: `recipe-w-${++seq}`, gridPos: { x, y: py, w, h } } as WidgetConfig;
        if (p.link) links[widget.id] = p.link;
        if (p.slotId) slotWidget.set(p.slotId, widget.id);
        if (p.sourceSlot) sourceRefs.push({ widgetId: widget.id, slotId: p.sourceSlot });
        // A value tile in a band of taller widgets: a card with a large value, not a small
        // number lost in an empty box.
        if (widget.type === 'value' && h > rowsFor((PX.value as number) * 1.5, grid))
            widget.options = { ...widget.options, valueFontSize: 40 } as WidgetConfig['options'];
        if (widget.type === 'value' && h > rowsFor((PX.value as number) * 1.5, grid)) widget.layout = 'card';
        if (!p.defs) {
            widgets.push(widget);
            return;
        }
        // Placeholder ids of buildDeviceInsert repeat between devices: own ones per page.
        const map: Record<string, string> = {};
        for (const old of Object.keys(p.defs)) map[old] = `recipe-d-${++defSeq}`;
        const remap = (w: WidgetConfig): WidgetConfig =>
            hostsGroupDef(w) && map[w.options.defId as string]
                ? { ...w, options: { ...w.options, defId: map[w.options.defId as string] } }
                : w;
        for (const [old, children] of Object.entries(p.defs)) groupDefs[map[old]] = children.map(remap);
        widgets.push(remap(widget));
    };

    const built = recipe.sections
        .map((section) => {
            const result = sections.find((s) => s.sectionId === section.id);
            if (!result) return null;
            const pieces = sectionPieces(
                section,
                result,
                ctx,
                grid,
                resolved.room,
                lang,
                options.off,
                (slotId, reason) => skipped.push({ slotId, reason }),
                index,
                options.answers ?? {},
            );
            return pieces.length ? { section, pieces: stackPieces(pieces, grid) } : null;
        })
        .filter((s): s is { section: RecipeSection; pieces: Piece[] } => !!s);

    // A room page: sections with one or two widgets share a band without their own header —
    // a header line per lone thermostat or window makes a small room look torn apart.
    if (resolved.room) {
        const merged: typeof built = [];
        for (const item of built) {
            const small = item.pieces.length <= 2 && item.section.layout !== 'columns';
            const last = merged[merged.length - 1];
            if (small && last && last.section.id.startsWith('small:')) last.pieces.push(...item.pieces);
            else if (small)
                merged.push({
                    section: { ...item.section, id: `small:${item.section.id}`, header: false },
                    pieces: [...item.pieces],
                });
            else merged.push(item);
        }
        built.splice(0, built.length, ...merged);
    }

    const headerRows = rowsFor(76, grid);
    for (const { section, pieces } of built) {
        const header = section.header ?? built.length > 1;
        if (header && recipeText(section.title, lang)) {
            const names = [
                ...new Set(
                    pieces
                        .flatMap((p) => p.children ?? [p])
                        .map((p) => p.widget.title)
                        .filter(Boolean),
                ),
            ];
            widgets.push({
                id: `recipe-w-${++seq}`,
                type: 'header',
                title: recipeText(section.title, lang),
                datapoint: '',
                layout: 'framed',
                gridPos: { x: 0, y, w: cols, h: headerRows },
                options: {
                    icon: section.icon ?? 'LayoutGrid',
                    showSubtitle: !!section.subtitle || names.length > 0,
                    subtitle: section.subtitle ? recipeText(section.subtitle, lang) : names.join(' · '),
                },
            });
            y += headerRows;
        }

        if (section.layout === 'columns' && cols >= 40) {
            // Columns (as many as the page width takes, unless the section says), each piece
            // under the shortest one: widgets of different heights keep their own height
            // instead of a band's. Pinned pieces (`column`) go to their column first, and the
            // rest stays out of the pinned columns.
            const n = Math.max(1, Math.min(4, section.columns ?? columnsFor(grid)));
            const colX = Array.from({ length: n }, (_, i) => Math.round((cols * i) / n));
            const colW = colX.map((x, i) => (i === n - 1 ? cols : colX[i + 1]) - x);
            const bottom = colX.map(() => y);
            const pinned = new Set(pieces.filter((p) => p.column !== undefined).map((p) => Math.min(n - 1, p.column!)));
            for (const p of pieces.filter((q) => q.column !== undefined)) {
                const c = Math.min(n - 1, p.column!);
                const h = rowsFor(p.px, grid);
                place(p, colX[c], bottom[c], colW[c], h);
                bottom[c] += h;
            }
            const unpinned = colX.map((_, i) => i).filter((i) => !pinned.has(i));
            const open = unpinned.length ? unpinned : colX.map((_, i) => i);
            const queue = pieces.filter((p) => p.column === undefined);
            // A list is cut at most into as many parts as there are columns.
            const cutsLeft = new Map<Piece, number>();
            while (queue.length) {
                const p = queue.shift()!;
                const c = open.reduce((best, i) => (bottom[i] < bottom[best] ? i : best), open[0]);
                // Where every open column would end if what is left were spread evenly.
                const level =
                    (open.reduce((a, i) => a + bottom[i], 0) +
                        queue.concat(p).reduce((a, q) => a + rowsFor(q.px, grid), 0)) /
                    open.length;
                const free = level - bottom[c];
                // A room-grouped list taller than its share: cut between rooms, the rest
                // goes on under the next shortest column.
                const cuts = cutsLeft.get(p) ?? open.length - 1;
                if (cuts > 0 && p.roomGroups && p.roomGroups.length > 1 && rowsFor(p.px, grid) > free + 1) {
                    // The cut whose first part ends nearest to where the columns would end
                    // with it (each part brings its own title).
                    const others = queue.reduce((a, q) => a + rowsFor(q.px, grid), 0);
                    const placed = open.reduce((a, i) => a + bottom[i], 0);
                    let take = 1;
                    let best = Infinity;
                    for (let k = 1; k < p.roomGroups.length; k++) {
                        const head = rowsFor(listPart(p, p.roomGroups.slice(0, k), grid).px, grid);
                        const rest = rowsFor(listPart(p, p.roomGroups.slice(k), grid).px, grid);
                        const score = Math.abs(bottom[c] + head - (placed + head + rest + others) / open.length);
                        if (score < best) {
                            best = score;
                            take = k;
                        }
                    }
                    const head = listPart(p, p.roomGroups.slice(0, take), grid);
                    const h = rowsFor(head.px, grid);
                    place(head, colX[c], bottom[c], colW[c], h);
                    bottom[c] += h;
                    const rest = listPart(p, p.roomGroups.slice(take), grid);
                    cutsLeft.set(rest, cuts - 1);
                    queue.unshift(rest);
                    continue;
                }
                const h = rowsFor(p.px, grid);
                place(p, colX[c], bottom[c], colW[c], h);
                bottom[c] += h;
            }
            y = Math.max(...bottom);
            continue;
        }

        // Band: rows of at most BAND_SHARES shares, each row filling the full width at one height.
        let row: Piece[] = [];
        let shares = 0;
        const flush = () => {
            if (!row.length) return;
            const ws = widths(
                row.map((p) => p.span),
                cols,
                row.every((p) => p.keepSpan),
            );
            const h = Math.max(...row.map((p) => rowsFor(p.px, grid)));
            let x = 0;
            row.forEach((p, i) => {
                place(p, x, y, ws[i], h);
                x += ws[i];
            });
            y += h;
            row = [];
            shares = 0;
        };
        for (const p of pieces) {
            if (row.length && shares + p.span > BAND_SHARES) flush();
            row.push(p);
            shares += p.span;
        }
        flush();
    }

    // Tiles that read another widget's settings: that widget's id is known only now.
    for (const ref of sourceRefs) {
        const target = slotWidget.get(ref.slotId);
        const w = widgets.find((x) => x.id === ref.widgetId);
        if (w && target) w.options = { ...w.options, sourceWidget: target } as WidgetConfig['options'];
    }

    const name = resolved.room ?? recipeText(recipe.title, lang);
    return { name, widgets, groupDefs, rowsUsed: y, overflow: grid.rows > 0 && y > grid.rows, skipped, links };
}
