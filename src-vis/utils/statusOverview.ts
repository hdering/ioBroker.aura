/**
 * Pure helpers for the Statusübersicht ("Home Health" / attention panel) widget.
 *
 * The widget scans the datapoint cache for a small set of "problem" categories and,
 * per live value, decides whether a datapoint currently needs attention. This module
 * holds the framework-free logic: category detection (structural, from the DP cache),
 * scope filtering, and per-value evaluation. The React widget owns discovery + live
 * subscriptions and calls into these helpers.
 *
 * Reuses conventions from listEntryDisplay (getRoleDisplay for window/door labels) and
 * StatusBadges (percent-vs-boolean battery + threshold). BATTERY sibling id fragments
 * mirror dpTemplates.BATTERY_NAMES (kept local — that const is not exported).
 */
import type { DatapointEntry } from './datapointEntry';
import { getRoleDisplay } from './listEntryDisplay';
import type { NameFilterRule } from './nameFilter';
import type { RowPopupOptions } from './rowClickAction';

export type Severity = 'crit' | 'warn' | 'ok';
export type CategoryKey = 'battery' | 'window' | 'light' | 'unreach' | 'alarm' | 'update';
/** Kinds of battery datapoints (option batteryKinds, #1000). */
export type BatteryKind = 'bool' | 'percent' | 'volt' | 'millivolt';
export const BATTERY_KINDS: BatteryKind[] = ['bool', 'percent', 'volt', 'millivolt'];
export const DEFAULT_BATTERY_KINDS: BatteryKind[] = ['bool', 'percent'];
export const DEFAULT_BATTERY_VOLT_THRESHOLD = 2.4;
/** Weak-battery limit of a device that runs on a single 1.5 V cell (1× AA/AAA, #1009). */
export const DEFAULT_BATTERY_VOLT_THRESHOLD_1CELL = 1.2;

/** Battery types of one 1.5 V cell: AA, AAA, … and their IEC / common names. */
const CELL_1V5_TYPES = new Set([
    'aa',
    'aaa',
    'aaaa',
    'c',
    'd',
    'n',
    'lr6',
    'lr03',
    'lr61',
    'lr14',
    'lr20',
    'lr1',
    'fr6',
    'fr03',
    'mignon',
    'micro',
]);

/**
 * True when a device runs on one 1.5 V cell (battery library or manual assignment:
 * quantity 1 of AA, AAA, …). Its voltage then compares against batteryVoltThreshold1Cell (#1009).
 */
export function isSingleCell(type: string | null | undefined, quantity: number | undefined): boolean {
    if (!type || (quantity ?? 1) !== 1) return false;
    return CELL_1V5_TYPES.has(type.trim().toLowerCase());
}

// Ordered by urgency: safety alarms and open contacts first, maintenance last.
export const CATEGORY_ORDER: CategoryKey[] = ['alarm', 'window', 'unreach', 'battery', 'light', 'update'];

/** The on/off option of each category. */
export const CATEGORY_OPTION = {
    battery: 'catBattery',
    window: 'catWindow',
    light: 'catLight',
    unreach: 'catUnreach',
    alarm: 'catAlarm',
    update: 'catUpdate',
} as const satisfies Record<CategoryKey, keyof StatusOverviewOptions>;

/**
 * Is a category switched on? All are on unless switched off - except firmware updates
 * (#1070), which came later: on by default they would turn up unasked in every existing
 * widget, its count and its published list.
 */
export function isCategoryOn(opts: Partial<StatusOverviewOptions>, cat: CategoryKey): boolean {
    const v = opts[CATEGORY_OPTION[cat]];
    return cat === 'update' ? v === true : v !== false;
}

/** Colour of a pending firmware update - a notice, not a fault. */
export const UPDATE_COLOR = 'var(--badge-info, #3b82f6)';

/** Severity colours as theme tokens so the widget adapts to every theme. */
export const SEVERITY_COLOR: Record<Severity, string> = {
    crit: 'var(--badge-crit, var(--accent-red, #ef4444))',
    warn: 'var(--badge-warn, #f59e0b)',
    ok: 'var(--badge-ok, var(--accent-green, #22c55e))',
};

/** Truthy check for boolean-ish states — mirror of the private isOn() in listEntryDisplay. */
export function isOn(val: unknown): boolean {
    if (val === true || val === 1) return true;
    if (typeof val === 'string') return val !== '' && val !== '0' && val.toLowerCase() !== 'false';
    return false;
}

/** Lower-cased id fragments that mark a boolean low-battery indicator (mirror dpTemplates). */
const LOWBAT_ID_FRAGMENTS = ['lowbat', 'low_bat', 'battery_low', 'batterylow'];

/** Lower-cased id fragments that mark a boolean unreachable/offline indicator (mirror dpTemplates). */
const UNREACH_ID_FRAGMENTS = ['unreach', 'offline'];

/** True when a role means "reachable" (online=true) rather than "unreachable" (offline=true). */
/** Roles where a truthy value means ONLINE (so offline = !value). */
function isReachableRole(r: string): boolean {
    return (
        r === 'reachable' ||
        r === 'connected' ||
        r === 'available' ||
        r.endsWith('.reachable') ||
        r.endsWith('.connected') ||
        r.endsWith('.available')
    );
}

/**
 * Roles that mark a window/door contact directly. `value.window`/`value.door` is what
 * hm-rega gives a classic HomeMatic contact (HM-Sec-SCo: number 0/1, CLOSED/OPEN).
 */
function isWindowRole(r: string): boolean {
    return (
        r === 'sensor.window' ||
        r === 'window' ||
        r === 'sensor.door' ||
        r === 'door' ||
        r === 'value.window' ||
        r === 'value.door'
    );
}

export type ContactLevel = 'closed' | 'tilted' | 'open';

/** Word matchers for the three contact states, matched against a `common.states` label. */
const CONTACT_WORDS: Record<ContactLevel, RegExp> = {
    closed: /(closed|geschlossen|^zu$|^dicht$)/,
    tilted: /(tilted|gekippt|kipp)/,
    open: /(open|offen|geöffnet|geoeffnet)/,
};

/**
 * The contact level a datapoint's `common.states` enum maps a value to, or null when
 * the datapoint has no such enum (or the value is not part of it).
 */
function levelFromStates(dp: DatapointEntry, val: unknown): ContactLevel | null {
    const label = dp.states?.[String(val)];
    if (!label) return null;
    const l = label.toLowerCase().trim();
    // tilted first: "gekippt" must not be swallowed by a broader open/closed match.
    if (CONTACT_WORDS.tilted.test(l)) return 'tilted';
    if (CONTACT_WORDS.closed.test(l)) return 'closed';
    if (CONTACT_WORDS.open.test(l)) return 'open';
    return null;
}

/**
 * True when a datapoint carries a *tri-state* contact enum instead of a contact role:
 * rotary handles (HmIP-SRH, HM-Sec-RHS) publish role `state` with
 * `common.states` = { 0: CLOSED, 1: TILTED, 2: OPEN }, so a role check alone never
 * sees them. Detected from the state labels, so it works for every adapter using the
 * same wording. A plain closed/open enum is NOT matched — those either carry a contact
 * role already or are a thermostat's derived WINDOW_STATE, which would only duplicate
 * the real contact.
 */
export function hasContactStates(dp: DatapointEntry): boolean {
    const labels = Object.values(dp.states ?? {}).map((l) => l.toLowerCase().trim());
    if (labels.length < 2) return false;
    return (
        labels.some((l) => CONTACT_WORDS.tilted.test(l)) &&
        labels.some((l) => CONTACT_WORDS.closed.test(l) || CONTACT_WORDS.open.test(l))
    );
}

/**
 * Resolves a contact value to closed/tilted/open. The datapoint's own enum wins; without
 * one, anything that is not an explicit "closed" value counts as open — a numeric contact
 * reporting 2 (HomeMatic OPEN) must not read as closed the way a plain truthy check does.
 */
export function contactLevel(dp: DatapointEntry, val: unknown): ContactLevel {
    const fromStates = levelFromStates(dp, val);
    if (fromStates) return fromStates;
    if (val === null || val === undefined || val === false || val === 0) return 'closed';
    if (typeof val === 'string') {
        const s = val.toLowerCase().trim();
        if (s === '' || s === '0' || s === 'false' || CONTACT_WORDS.closed.test(s)) return 'closed';
        if (CONTACT_WORDS.tilted.test(s)) return 'tilted';
    }
    return 'open';
}

/** True when a role marks a smoke/fire/water/flood safety alarm. */
function isAlarmRole(r: string): boolean {
    return (
        r.startsWith('sensor.alarm') ||
        r.includes('smoke') ||
        r.includes('fire') ||
        r.includes('flood') ||
        r.includes('leak')
    );
}

function isLightFunc(label: string): boolean {
    const f = label.toLowerCase();
    return f.includes('licht') || f.includes('light') || f.includes('lamp');
}

export interface StatusOverviewOptions extends RowPopupOptions {
    // Categories (default: all on)
    catBattery?: boolean;
    catWindow?: boolean;
    catLight?: boolean;
    catUnreach?: boolean;
    catAlarm?: boolean;
    catUpdate?: boolean; // pending firmware updates (default false, #1070)
    // Battery
    batteryThreshold?: number; // % (default 20)
    includeLowbatBoolean?: boolean; // also match boolean LOWBAT-style DPs (default true)
    /**
     * Which battery datapoints count (default ['bool', 'percent']): 'bool' = LOWBAT-style
     * flags, 'percent' = value.battery in %, 'volt' / 'millivolt' = battery voltage
     * (OPERATING_VOLTAGE, voltage of a battery device) in V / mV. A device with a percent
     * value shows that; else its voltage row replaces its LOWBAT flag (#1000).
     */
    batteryKinds?: BatteryKind[];
    batteryVoltThreshold?: number; // V (default 2.4): voltage at or below counts as weak; mV datapoints compare x1000
    batteryVoltThreshold1Cell?: number; // V (default 1.2): limit for devices on one 1.5 V cell (1x AA/AAA by battery library or manual assignment) instead of batteryVoltThreshold
    // Lights
    lightRoleScope?: 'light' | 'all'; // which switches count as a light: 'light' = only role switch.light (default); 'all' = also switch/switch.power. Dimmers are not affected by the scope — see lightIncludeDimmers
    lightsOnlyFunction?: boolean; // when scope 'all', require a "Licht"/"Light" function enum for the switches
    lightIncludeDimmers?: boolean; // also list dimmers (role level.dimmer/level.brightness) as lights — only those in a "Licht"/"Light" function, in every scope; on = value > 0, row label "An · 60 %"; a channel with both a switch and a dimmer counts once (default true)
    alarmExtraPatterns?: string; // extra smoke/water alarm DPs the roles miss (MQTT, scripts): comma list, text or /regex/; true/1 = alarm
    windowExtraPatterns?: string; // extra window/door contacts the roles miss: comma list, text or /regex/; read like any contact (true/open/2 = open)
    lightExtraPatterns?: string; // extra lamps the roles miss: comma list, text or /regex/; boolean = on/off, number = brightness
    updateExtraPatterns?: string; // extra firmware-update DPs the built-in names miss: comma list, text or /regex/; true/1 or a text like "available" = update pending
    batteryExtraPatterns?: string; // extra battery DPs the roles miss (MQTT, scripts): comma list, text or /regex/; number/text = level in %, boolean = LOWBAT (true = weak)
    // Reachability (global escape hatch — merged from config store)
    offlineExtraPatterns?: string; // extra DP id patterns to treat as offline indicators (text or /regex/)
    offlineInvert?: boolean; // for those extra DPs: true = value FALSE means offline (reachable semantics)
    // Scope (comma-separated). Empty = no restriction.
    filterRooms?: string; // room labels
    filterFuncs?: string; // function labels
    filterAdapters?: string; // adapter.instance prefixes, e.g. "zigbee.0"
    excludeIds?: string[];
    excludeIdPatterns?: string; // comma list: plain substring or /regex/flags
    // Battery type
    batteryTypeEnabled?: boolean; // show physical battery type (· CR2032) next to low batteries
    // Display
    valueFilter?: 'alerts' | 'all'; // 'alerts' = only devices needing attention (default); 'all' = every found device
    /** Per-category highlight colour for devices in an attention state (default: per-severity). */
    categoryColors?: Partial<Record<CategoryKey, string>>;
    /** Per-category background colour for attention rows/tiles (default: tint of the highlight colour). */
    categoryBgColors?: Partial<Record<CategoryKey, string>>;
    cardMinWidth?: number; // card layout: min tile width in px (default 96)
    cardTextWrap?: boolean; // card layout: long values wrap onto more lines (also inside long words) instead of ending in "…"
    /** Horizontal alignment of the rows/tiles/pills (default 'left'; mainly relevant for the Minimal layout). */
    contentAlign?: 'left' | 'center' | 'right';
    namePattern?: string; // device label template, tokens <Raum> <Gerät> <DPName> <Name> <ID>
    nameFilters?: NameFilterRule[]; // text rules applied to the token values before substitution
    deviceNames?: Record<string, string>; // own display names: device id (adapter.instance.device) or datapoint id → name; replaces the detected name before namePattern/nameFilters run
    showTitle?: boolean; // show the widget title in the header (default true)
    showCount?: boolean; // show the hint-count chip in the header top-right (default true)
    /**
     * Cap on the rows actually rendered (0 / unset = no cap).
     *
     * The rows are discovered at runtime, so the widget's height could not be
     * planned — on a dashboard that must not scroll it had to be left out. With
     * a cap the height is known, and the "+N weitere" row says what was cut.
     * Sorting runs first, so the cap keeps the most urgent rows; the alert chip
     * keeps counting all of them.
     */
    maxRows?: number;
    showMore?: boolean; // show the "+N weitere" row when maxRows cuts the list off (default true)
    showRoom?: boolean; // show the device room next to the name (default true; layouts Standard/Kompakt/Tabelle/Zweizeilig)
    /**
     * Order, side and visibility of the parts of a row (layouts Standard, Kompakt, Tabelle, Zweizeilig; #1003).
     * Unset = the built-in order (icon, name, room, since, facts | value, battery type);
     * Zweizeilig: icon, name | value, battery type, room, since, facts on line 2.
     * In Zweizeilig the sides read start = line 1, meta = line 2, end = right before the buttons.
     * Parts missing from the list keep their default place at the end of their side.
     * Room, since and battery type are switched by showRoom / showSince / batteryTypeEnabled,
     * the others by `hidden`. In layout Tabelle every visible part is a column in this order.
     */
    rowParts?: StatusRowPart[];
    tableHeader?: boolean; // layout Tabelle: header row with the column names (default true)
    showSince?: boolean; // show how long a window/door has been open ("seit 5 min", default true)
    /**
     * Categories whose rows show "seit …" (default ['window']). Windows/doors count the
     * time since they opened; batteries and reachability the time since the datapoint
     * last changed. Remembered hints (latch) always show the day of their first report.
     */
    sinceCategories?: CategoryKey[];
    /**
     * Buttons at the end of a row (layouts Standard, Kompakt and Zweizeilig). Each writes a value
     * to a datapoint; placeholders from the row fill target and value.
     */
    rowActions?: StatusRowAction[];
    /** Remember weak batteries until they are closed ("Gewechselt"), even when LOWBAT goes back to false. Needs the AURA adapter. */
    latchBattery?: boolean;
    /**
     * Document battery changes without the Merkliste: "Gewechselt" on every battery row, also
     * before any warning came up, and an entry in the history. Implied by latchBattery. Needs the AURA adapter.
     */
    trackBatteryChanges?: boolean;
    /** Remember unreachable devices until they are acknowledged ("Quittieren"). Needs the AURA adapter. */
    latchUnreach?: boolean;
    /** Remember smoke/water alarms that went off until they are acknowledged ("Quittieren"), even after the sensor is quiet again. Needs the AURA adapter. */
    latchAlarm?: boolean;
    /** Recheck after closing, in days (default 7): a new report in that time reopens the entry ("trotz Wechsel am …"). */
    latchRecheckDays?: number;
    /** How long "Später" puts an entry back, in days (default 2). */
    latchSnoozeDays?: number;
    /** Zweizeilig: mark an entry put back with "Später" — chip "später · bis …" behind the name, grey dot (default false). */
    markSnoozed?: boolean;
    /** Batteries: close automatically when the voltage (OPERATING_VOLTAGE) or the percent value clearly jumps up (default false). */
    latchAutoClose?: boolean;
    /** Ask before "Gewechselt"/"Quittieren" — the first tap arms the button, the second closes (default true). */
    latchConfirm?: boolean;
    /**
     * Row action "Ignorieren" (batteries, reachability, alarms): the AURA adapter never remembers that
     * datapoint again and every Statusübersicht hides it — for false alarms such as an empty wallbox
     * reporting 0 %. Asks before it runs (default false).
     */
    latchIgnore?: boolean;
    /**
     * Colour of the latch buttons — text and border (armed: fill). CSS colour or theme token
     * like categoryColors. Unset: "Gewechselt"/"Quittieren" keep the row colour (Zweizeilig: green),
     * "Später", "Verwerfen" and "Ignorieren" stay neutral.
     */
    latchActionColors?: { ack?: string; snooze?: string; ignore?: string; dismiss?: string };
    /** Also list the ignored datapoints of this widget, muted, with "Aufnehmen" to take the ignore back (default false). */
    showIgnored?: boolean;
    /**
     * Publish the shown hints to aura.0.lists.<widgetId> (count, items, text, ts). The widget
     * registers its datapoints with the adapter, which evaluates them without a browser (#798).
     */
    publishCount?: boolean;
    /**
     * Layout "history" (Zuletzt gewechselt): only changes of the last N days
     * (0 / unset = everything the adapter keeps). maxRows caps the rows as usual.
     */
    maxAgeDays?: number;
    /** Layout "history": mark how the hint was closed — by the button or detected automatically (default true). */
    showReason?: boolean;
    /** Layout "history": how long the battery was weak before the change ("3 Wochen schwach", default true). */
    showDuration?: boolean;
    /** Layout "history": how long the battery before lasted, when the device was changed before ("hielt 14 Monate", default true). */
    showLifetime?: boolean;
    autoHeight?: boolean; // size the widget to its content in the stacked/mobile view (default false)
    showOkCategories?: boolean; // also list categories with no alerts (default false)
    categoryCount?: 'hints' | 'devices' | 'both'; // number beside a category heading: hints (default), devices in the category, or "hints / devices"
    showAllClear?: boolean; // show the „Alles in Ordnung“ panel when nothing needs attention (default true)
    allClearText?: string;
    sortBy?: 'severity' | 'room'; // default 'severity'
    sortThen?: StatusSortThen; // second rule when sortBy ties (default 'name'); the name always breaks the last tie
}

/** Second sort rule of the Statusübersicht (#1012). */
export type StatusSortThen = 'name' | 'room' | 'severity';

/** One datapoint currently in an attention state. */
export interface StatusItem {
    id: string;
    name: string;
    room?: string;
    category: CategoryKey;
    severity: Severity;
    label: string; // status text, e.g. "12 %", "Geöffnet", "An"
    color: string;
    lc?: number; // last change (unix ms), for "seit …"
    // Battery-type enrichment (attached by the widget, not by evaluateItem)
    deviceId?: string;
    batteryType?: string;
    batteryQuantity?: number;
    /** Remembered-hint state, set by applyLatch when the category latches. */
    latch?: LatchInfo;
    /** Ignored in the adapter (status.<cat>.ignored); only listed with showIgnored. */
    ignored?: boolean;
    /** Closed in the adapter, still in its recheck window (applyLatch) — no second "Gewechselt". */
    closedAt?: number;
}

const HM_ADAPTERS = new Set(['hm-rpc', 'hmip', 'homematic']);

/** HomeMatic serial key (adapter.instance.serial, lowercased) — stable across channels. */
function hmSerialKey(id: string): string {
    return id.split('.').slice(0, 3).join('.').toLowerCase();
}

/**
 * Collects HomeMatic devices that are actually battery-powered. Mains-powered HomeMatic
 * actuators (HM-LC-Sw…, dimmers, …) also carry a LOWBAT flag — so LOWBAT alone must not
 * qualify them. Two signals count:
 *  - an OPERATING_VOLTAGE datapoint (or a value.battery) — HmIP devices;
 *  - `isBatteryDevice(deviceId)` — the device model is a battery device in the battery
 *    library. Classic HomeMatic (HM-Sec-SCo, HM-Sec-RHS, …) has no voltage at all, only
 *    LOWBAT; the library knows them and does not know the mains actuators.
 * Returns a set of serial keys; pass it to categoryOf to gate LOWBAT.
 */
export function collectHmBatterySerials(
    cache: DatapointEntry[],
    isBatteryDevice?: (deviceId: string) => boolean,
): Set<string> {
    const set = new Set<string>();
    const asked = new Set<string>();
    for (const dp of cache) {
        const adapter = dp.id.split('.')[0] ?? '';
        if (!HM_ADAPTERS.has(adapter)) continue;
        const key = hmSerialKey(dp.id);
        if (set.has(key)) continue;
        const r = (dp.role ?? '').toLowerCase();
        if (dp.id.toLowerCase().includes('operating_voltage') || r === 'value.battery') {
            set.add(key);
            continue;
        }
        if (!isBatteryDevice || asked.has(key)) continue;
        asked.add(key);
        if (isBatteryDevice(dp.id.split('.').slice(0, 3).join('.'))) set.add(key);
    }
    return set;
}

/**
 * Classic HomeMatic sensors report LOWBAT in channel 0 and again in channel 1
 * (HM-Sec-SCo, HM-Sec-SD-2, HM-Sec-RHS, …). One row per device: keep channel 0 (else the
 * lowest channel) and drop the other low-battery flags of the same serial.
 */
export function dedupeHmLowbat<T extends { dp: DatapointEntry; cat: CategoryKey }>(found: T[]): T[] {
    const isFlag = (c: T) =>
        c.cat === 'battery' &&
        HM_ADAPTERS.has(c.dp.id.split('.')[0] ?? '') &&
        c.dp.type !== 'number' &&
        (c.dp.role ?? '').toLowerCase() !== 'value.battery';
    const channelOf = (id: string) => {
        const n = parseInt(id.split('.')[3] ?? '', 10);
        return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
    };
    const keep = new Map<string, string>();
    for (const c of found) {
        if (!isFlag(c)) continue;
        const key = hmSerialKey(c.dp.id);
        const cur = keep.get(key);
        if (cur === undefined || channelOf(c.dp.id) < channelOf(cur)) keep.set(key, c.dp.id);
    }
    return found.filter((c) => !isFlag(c) || keep.get(hmSerialKey(c.dp.id)) === c.dp.id);
}

/**
 * Returns the category a datapoint could belong to (structural match), or null.
 * `hmBatterySerials` (from collectHmBatterySerials) gates HomeMatic LOWBAT detection so
 * mains devices are not treated as battery devices. When omitted, LOWBAT always qualifies.
 */
export function categoryOf(
    dp: DatapointEntry,
    opts: StatusOverviewOptions,
    hmBatterySerials?: Set<string>,
): CategoryKey | null {
    const r = (dp.role ?? '').toLowerCase();
    const id = dp.id.toLowerCase();

    // Explicit user patterns win over every role guess - the user named this datapoint.
    if (opts.catBattery !== false && matchesBatteryExtra(dp, opts)) return 'battery';
    if (opts.catAlarm !== false && matchesAlarmExtra(dp, opts)) return 'alarm';
    if (opts.catWindow !== false && matchesWindowExtra(dp, opts)) return 'window';
    if (opts.catLight !== false && matchesLightExtra(dp, opts)) return 'light';
    if (opts.catUpdate === true && matchesUpdateExtra(dp, opts)) return 'update';
    if (opts.catAlarm !== false && isAlarmRole(r)) return 'alarm';
    if (opts.catWindow !== false) {
        if (isWindowRole(r)) return 'window';
        if (hasContactStates(dp)) return 'window';
    }
    if (opts.catUnreach !== false) {
        // Explicit user patterns win (even the sticky twin, if the user really wants it).
        if (matchesOfflineExtra(dp, opts)) return 'unreach';
        // Skip the latching STICKY_UNREACH twin — it stays true after any past outage, so it
        // would both duplicate the live UNREACH and wrongly flag currently-reachable devices.
        if (!id.includes('sticky')) {
            if (r === 'indicator.unreach' || r.endsWith('.unreach') || isReachableRole(r)) return 'unreach';
            if (dp.type === 'boolean' && UNREACH_ID_FRAGMENTS.some((f) => id.includes(f))) return 'unreach';
        }
    }
    if (opts.catUpdate === true && isUpdateDp(dp)) return 'update';
    if (opts.catBattery !== false) {
        const kinds = batteryKindsOf(opts);
        const kind = batteryKindOf(dp);
        if (kind === 'volt' || kind === 'millivolt') return kinds.has(kind) ? 'battery' : null;
        if (r === 'value.battery' && dp.type === 'number') return kinds.has('percent') ? 'battery' : null;
        if (kinds.has('bool') || (dp.type === 'number' && kinds.has('percent'))) {
            // LOWBAT: HomeMatic mains devices also expose it → require a real battery signal
            // (OPERATING_VOLTAGE or a battery model, see collectHmBatterySerials) first.
            const isHm = HM_ADAPTERS.has(id.split('.')[0] ?? '');
            const hmOk = !isHm || !hmBatterySerials || hmBatterySerials.has(hmSerialKey(id));
            if (r === 'indicator.lowbat' || r === 'indicator.battery') {
                if (dp.type !== 'number' && !kinds.has('bool')) return null;
                return hmOk ? 'battery' : null;
            }
            if (
                kinds.has('bool') &&
                opts.includeLowbatBoolean !== false &&
                dp.type === 'boolean' &&
                LOWBAT_ID_FRAGMENTS.some((f) => id.includes(f))
            )
                return hmOk ? 'battery' : null;
        }
    }
    if (opts.catLight !== false && matchLight(dp, opts)) return 'light';

    return null;
}

/** The battery kinds a widget counts (option batteryKinds; unset = bool + percent). */
export function batteryKindsOf(opts: StatusOverviewOptions): Set<BatteryKind> {
    return new Set(opts.batteryKinds ?? DEFAULT_BATTERY_KINDS);
}

/**
 * A number in V or mV that is a battery voltage, not a mains or solar reading: the
 * HomeMatic OPERATING_VOLTAGE, or a datapoint whose id, role or own name mentions the
 * battery (Zigbee: "voltage", named "Battery voltage"; HomeMatic: BATTERY_STATE).
 */
function isBatteryVoltage(dp: DatapointEntry): boolean {
    const lid = dp.id.toLowerCase();
    if (lid.endsWith('.operating_voltage')) return true;
    const leaf = lid.slice(lid.lastIndexOf('.') + 1);
    const ownName = (dp.name.split(' › ').pop() ?? '').toLowerCase();
    return /batt/.test(`${leaf} ${(dp.role ?? '').toLowerCase()} ${ownName}`);
}

/**
 * Which kind of battery datapoint this is, or null when it is none. Structural only —
 * whether the widget counts that kind is batteryKindsOf's business.
 */
export function batteryKindOf(dp: DatapointEntry): BatteryKind | null {
    const r = (dp.role ?? '').toLowerCase();
    if (dp.type === 'number') {
        const unit = (dp.unit ?? '').trim();
        if ((unit === 'V' || unit === 'mV') && isBatteryVoltage(dp)) return unit === 'V' ? 'volt' : 'millivolt';
        if (r === 'value.battery' || r === 'indicator.lowbat' || r === 'indicator.battery') return 'percent';
        return null;
    }
    if (r === 'indicator.lowbat' || r === 'indicator.battery') return 'bool';
    if (dp.type === 'boolean' && LOWBAT_ID_FRAGMENTS.some((f) => dp.id.toLowerCase().includes(f))) return 'bool';
    return null;
}

/** Weak-battery limit in the datapoint's own unit: % for percent, V or mV for voltages. */
export function batteryLimit(dp: DatapointEntry, opts: StatusOverviewOptions): number {
    const kind = batteryKindOf(dp);
    const volt = dp.singleCell
        ? (opts.batteryVoltThreshold1Cell ?? DEFAULT_BATTERY_VOLT_THRESHOLD_1CELL)
        : (opts.batteryVoltThreshold ?? DEFAULT_BATTERY_VOLT_THRESHOLD);
    if (kind === 'volt') return volt;
    if (kind === 'millivolt') return volt * 1000;
    return opts.batteryThreshold ?? 20;
}

/** Unit of a numeric battery datapoint for the latch (mV compares in mV). */
export function batteryLevelUnit(dp: DatapointEntry): '%' | 'V' | 'mV' {
    const kind = batteryKindOf(dp);
    return kind === 'volt' ? 'V' : kind === 'millivolt' ? 'mV' : '%';
}

/** "2,95 V" — mV shown in V, two decimals at most. */
function formatVolt(v: number): string {
    return `${String(Math.round(v * 100) / 100).replace('.', ',')} V`;
}

/**
 * One battery row per device once voltages count (#1000): a percent value wins over a
 * voltage, a voltage over the LOWBAT flag of the same device. Without voltage rows
 * nothing changes, so the default keeps its rows.
 */
export function dedupeBatteryKinds<T extends { dp: DatapointEntry; cat: CategoryKey }>(found: T[]): T[] {
    const rank = (c: T) => {
        const k = batteryKindOf(c.dp);
        return k === 'volt' || k === 'millivolt' ? 2 : k === 'percent' ? 3 : 1;
    };
    const device = (c: T) => deviceIdFallback(c.dp.id).toLowerCase();
    const best = new Map<string, number>();
    let anyVolt = false;
    for (const c of found) {
        if (c.cat !== 'battery') continue;
        const rk = rank(c);
        if (rk === 2) anyVolt = true;
        best.set(device(c), Math.max(best.get(device(c)) ?? 0, rk));
    }
    if (!anyVolt) return found;
    return found.filter((c) => {
        if (c.cat !== 'battery') return true;
        const rk = rank(c);
        const top = best.get(device(c)) ?? 0;
        // Only what a voltage displaces (the flag), or a voltage a percent value displaces.
        if (top === 2 && rk === 1) return false;
        if (top === 3 && rk === 2) return false;
        return true;
    });
}

/** Roles of a dimmer level that can stand for a lamp. */
const DIMMER_ROLES = new Set(['level.dimmer', 'level.brightness']);

/** True for a numeric dimmer level — a light whose value is a brightness, not on/off. */
export function isDimmerDp(dp: DatapointEntry): boolean {
    return DIMMER_ROLES.has((dp.role ?? '').toLowerCase()) && (dp.type === undefined || dp.type === 'number');
}

function matchLight(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    const r = (dp.role ?? '').toLowerCase();
    if (r === 'switch.light') return true;
    // Dimmers only from the light function: a dimmer device also carries virtual
    // channels and RGBW colour/program channels with the same role, and only the
    // function enum knows which one is the lamp.
    if (isDimmerDp(dp)) return opts.lightIncludeDimmers !== false && dp.funcs.some(isLightFunc);
    if ((opts.lightRoleScope ?? 'light') === 'all' && (r === 'switch' || r === 'switch.power')) {
        if (opts.lightsOnlyFunction) return dp.funcs.some(isLightFunc);
        return true;
    }
    return false;
}

/**
 * A channel that exposes both a switch and a dimmer level (Zigbee/Hue lamp, some
 * HomeMatic dimmers) is one lamp: keep the level, drop the switch of the same parent.
 */
export function dedupeLights<T extends { dp: DatapointEntry; cat: CategoryKey }>(found: T[]): T[] {
    const parentOf = (id: string) => id.slice(0, id.lastIndexOf('.'));
    const dimmerParents = new Set(
        found.filter((c) => c.cat === 'light' && isDimmerDp(c.dp)).map((c) => parentOf(c.dp.id)),
    );
    if (!dimmerParents.size) return found;
    return found.filter((c) => c.cat !== 'light' || isDimmerDp(c.dp) || !dimmerParents.has(parentOf(c.dp.id)));
}

/**
 * Brightness of a dimmer value in percent (0 = off), normalised over common.min/max:
 * HmIP LEVEL comes as 0–100 %, older devices as 0–1, Zigbee often 0–254.
 */
export function dimmerPercent(dp: DatapointEntry, val: unknown): number {
    const num =
        typeof val === 'number' ? val : typeof val === 'boolean' ? (val ? 100 : 0) : parseFloat(String(val ?? ''));
    if (!Number.isFinite(num) || num <= 0) return 0;
    const declaredMax = Number.isFinite(dp.max) && (dp.max as number) > 0 ? (dp.max as number) : undefined;
    // No max declared: a % unit or a value above 1 means 0–100, else the 0–1 scale.
    const max = declaredMax ?? ((dp.unit ?? '').trim() === '%' || num > 1 ? 100 : 1);
    const min = Number.isFinite(dp.min) && (dp.min as number) < max ? (dp.min as number) : 0;
    return Math.max(0, Math.min(100, ((num - min) / (max - min)) * 100));
}

function matchesExtra(dp: DatapointEntry, list: string | undefined): boolean {
    const patterns = splitList(list);
    return patterns.length > 0 && patterns.some((p) => matchesIdPattern(dp.id, p));
}

/** User-defined extra window/door contacts (option windowExtraPatterns), read like any contact. */
export function matchesWindowExtra(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    return matchesExtra(dp, opts.windowExtraPatterns);
}

/** User-defined extra lamps (option lightExtraPatterns); a number is their brightness. */
export function matchesLightExtra(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    return matchesExtra(dp, opts.lightExtraPatterns);
}

/** A light row whose value is a brightness: a dimmer role, or a numeric pattern hit. */
function isLevelLight(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    return isDimmerDp(dp) || (dp.type === 'number' && matchesLightExtra(dp, opts));
}

/**
 * User-defined extra alarm DPs (option alarmExtraPatterns) - a flood or smoke sensor
 * without an alarm role, e.g. a Shelly Flood mirrored over MQTT (`….sensor.flood`,
 * role "state"). A truthy value is an alarm, as for the role-detected ones.
 */
export function matchesAlarmExtra(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    const patterns = splitList(opts.alarmExtraPatterns);
    return patterns.length > 0 && patterns.some((p) => matchesIdPattern(dp.id, p));
}

/**
 * User-defined extra battery DPs (option batteryExtraPatterns) - for datapoints without a
 * battery role, e.g. a Shelly mirrored over MQTT (`mqtt.0.….battery`, role "variable").
 */
export function matchesBatteryExtra(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    const patterns = splitList(opts.batteryExtraPatterns);
    return patterns.length > 0 && patterns.some((p) => matchesIdPattern(dp.id, p));
}

/** User-defined extra firmware-update DPs (option updateExtraPatterns, #1070). */
export function matchesUpdateExtra(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    const patterns = splitList(opts.updateExtraPatterns);
    return patterns.length > 0 && patterns.some((p) => matchesIdPattern(dp.id, p));
}

/**
 * Last id segments of a boolean "firmware update available" flag (#1070): HomeMatic
 * UPDATE_PENDING, zigbee2mqtt update_available, UniFi upgradable, ...
 */
const UPDATE_FLAG_NAMES = new Set([
    'update_pending',
    'updatepending',
    'update_available',
    'updateavailable',
    'firmware_update_available',
    'firmwareupdateavailable',
    'firmware_available',
    'new_firmware',
    'newfirmware',
    'new_firmware_available',
    'upgradable',
    'upgradeable',
    'upgrade_available',
]);

/** Last id segments of a text state that names the update state ("available", "idle", ...). */
const UPDATE_STATE_NAMES = new Set(['update_state', 'updatestate', 'firmware_update_state', 'ota_state']);

/** Text values of such a state that mean an update is waiting. */
const UPDATE_STATE_PENDING = new Set([
    'available',
    'update_available',
    'new_firmware_available',
    'live_new_firmware_available',
    'ready_for_update',
    'do_update_pending',
    'pending',
]);

/** Text values that mean the update is running right now. */
const UPDATE_STATE_RUNNING = new Set(['updating', 'performing_update', 'in_progress', 'installing']);

/** HomeMatic IP: the firmware is being sent to the device in the background (can take days). */
const UPDATE_STATE_TRANSFER = new Set(['deliver_firmware_image', 'live_deliver_firmware_image']);

/**
 * A datapoint that says whether a device has a firmware update waiting (#1070). By name,
 * as no ioBroker role covers it: a boolean flag (UPDATE_PENDING, update_available, Shelly
 * `firmware`, UniFi `upgradable`) or a text state (`update_state`, zigbee2mqtt `update.state`).
 * Buttons that start the update (Shelly `firmwareupdate`) are no indicator.
 */
export function isUpdateDp(dp: DatapointEntry): boolean {
    const r = (dp.role ?? '').toLowerCase();
    if (r.startsWith('button')) return false;
    if (r === 'indicator.update' || r === 'indicator.firmware') return true;
    const id = dp.id.toLowerCase();
    const last = id.slice(id.lastIndexOf('.') + 1);
    if (dp.type === 'boolean') {
        if (UPDATE_FLAG_NAMES.has(last)) return true;
        // Shelly: <device>.firmware = "new firmware available"
        return last === 'firmware' && id.startsWith('shelly.');
    }
    if (dp.type === 'string' || dp.type === 'mixed') {
        return UPDATE_STATE_NAMES.has(last) || id.endsWith('.update.state');
    }
    return false;
}

export type UpdateState = 'pending' | 'transfer' | 'running';

/** What a firmware-update datapoint's value says; null = up to date. */
export function updateStateOf(val: unknown): UpdateState | null {
    if (typeof val === 'string') {
        const s = val.trim().toLowerCase();
        if (UPDATE_STATE_RUNNING.has(s)) return 'running';
        if (UPDATE_STATE_TRANSFER.has(s)) return 'transfer';
        if (UPDATE_STATE_PENDING.has(s)) return 'pending';
        // Any other text ("idle", "UP_TO_DATE") is no update; only a stringified flag is.
        return s === 'true' || s === '1' ? 'pending' : null;
    }
    return isOn(val) ? 'pending' : null;
}

/** Row text of a firmware-update state. */
export const UPDATE_STATE_LABEL: Record<UpdateState, string> = {
    pending: 'Update verfügbar',
    transfer: 'Wird übertragen',
    running: 'Update läuft',
};

/**
 * One row per device channel: HomeMatic IP has both FIRMWARE_UPDATE_STATE (text) and
 * UPDATE_PENDING (flag) on channel 0 - the text says more, so the flag next to it goes.
 */
export function dedupeUpdates<T extends { dp: DatapointEntry; cat: CategoryKey }>(found: T[]): T[] {
    const parent = (id: string) => id.slice(0, id.lastIndexOf('.'));
    const withText = new Set(
        found.filter((c) => c.cat === 'update' && c.dp.type !== 'boolean').map((c) => parent(c.dp.id)),
    );
    if (!withText.size) return found;
    return found.filter((c) => c.cat !== 'update' || c.dp.type !== 'boolean' || !withText.has(parent(c.dp.id)));
}

/**
 * A battery datapoint whose value is the level in % rather than a LOWBAT flag. A user
 * pattern hit counts as a level unless it is a boolean - MQTT states are often "mixed"
 * or "string" with "85" as the value.
 */
export function isPercentBattery(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    const r = (dp.role ?? '').toLowerCase();
    if (r === 'value.battery' || dp.type === 'number') return true;
    return dp.type !== 'boolean' && matchesBatteryExtra(dp, opts);
}

/** User-defined extra offline-indicator DPs (global escape hatch). */
function matchesOfflineExtra(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    const patterns = splitList(opts.offlineExtraPatterns);
    return patterns.length > 0 && patterns.some((p) => matchesIdPattern(dp.id, p));
}

function splitList(csv?: string): string[] {
    return (csv ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

function matchesIdPattern(id: string, pattern: string): boolean {
    const p = pattern.trim();
    if (!p) return false;
    if (p.startsWith('/')) {
        const lastSlash = p.lastIndexOf('/');
        const body = p.slice(1, lastSlash > 0 ? lastSlash : undefined);
        const flags = lastSlash > 0 ? p.slice(lastSlash + 1) : 'i';
        try {
            return new RegExp(body, flags || 'i').test(id);
        } catch {
            return false;
        }
    }
    return id.toLowerCase().includes(p.toLowerCase());
}

/**
 * Left out by the widget's own exclusions (excludeIds / excludeIdPatterns). Needs no
 * object tree, so the adapter applies it to a published count as well.
 */
export function isExcludedId(
    id: string,
    opts: Pick<StatusOverviewOptions, 'excludeIds' | 'excludeIdPatterns'>,
): boolean {
    if (opts.excludeIds?.includes(id)) return true;
    return splitList(opts.excludeIdPatterns).some((p) => matchesIdPattern(id, p));
}

/** Applies the user's scope + exclusion filters to a candidate datapoint. */
export function passesScope(dp: DatapointEntry, opts: StatusOverviewOptions): boolean {
    if (isExcludedId(dp.id, opts)) return false;

    const rooms = splitList(opts.filterRooms);
    if (rooms.length && !dp.rooms.some((r) => rooms.includes(r))) return false;

    const funcs = splitList(opts.filterFuncs);
    if (funcs.length && !dp.funcs.some((f) => funcs.includes(f))) return false;

    const adapters = splitList(opts.filterAdapters);
    if (adapters.length) {
        const dot2 = dp.id.indexOf('.', dp.id.indexOf('.') + 1);
        const prefix = dot2 !== -1 ? dp.id.slice(0, dot2) : dp.id;
        if (!adapters.some((a) => prefix === a || dp.id.startsWith(a))) return false;
    }
    return true;
}

/**
 * Given a candidate's category and its live value, returns a StatusItem.
 * By default only devices needing attention are returned (null otherwise). Pass
 * `includeOk` to also return healthy devices (severity 'ok') — used by the "show all"
 * value filter. The OK color is muted; the widget applies the alert highlight colour.
 */
export function evaluateItem(
    dp: DatapointEntry,
    val: unknown,
    cat: CategoryKey,
    opts: StatusOverviewOptions,
    lc?: number,
    includeOk = false,
): StatusItem | null {
    const base = { id: dp.id, name: dp.name, room: dp.rooms[0], category: cat, lc };
    const OK = 'var(--text-secondary)';
    const ok = (label: string): StatusItem | null => (includeOk ? { ...base, severity: 'ok', label, color: OK } : null);

    if (cat === 'battery') {
        const kind = batteryKindOf(dp);
        if (kind === 'volt' || kind === 'millivolt') {
            const raw = typeof val === 'number' ? val : parseFloat(String(val ?? ''));
            if (isNaN(raw)) return ok('–');
            // 0 V: a mains device that carries the datapoint but measures nothing — no
            // battery, so no row, not even under "all found devices" (#1000).
            if (raw <= 0) return null;
            const label = formatVolt(kind === 'millivolt' ? raw / 1000 : raw);
            if (raw > batteryLimit(dp, opts)) return ok(label);
            return { ...base, severity: 'warn', label, color: SEVERITY_COLOR.warn };
        }
        if (isPercentBattery(dp, opts)) {
            const num = typeof val === 'number' ? val : parseFloat(String(val ?? ''));
            // A pattern hit of type "mixed" may carry a flag after all.
            if (isNaN(num) && typeof val === 'boolean' && matchesBatteryExtra(dp, opts)) {
                if (!val) return ok('OK');
                return { ...base, severity: 'warn', label: 'schwach', color: SEVERITY_COLOR.warn };
            }
            if (isNaN(num)) return ok('–');
            if (num > (opts.batteryThreshold ?? 20)) return ok(`${Math.round(num)} %`);
            return { ...base, severity: 'warn', label: `${Math.round(num)} %`, color: SEVERITY_COLOR.warn };
        }
        if (!isOn(val)) return ok('OK'); // boolean LOWBAT: truthy = low
        return { ...base, severity: 'warn', label: 'schwach', color: SEVERITY_COLOR.warn };
    }

    if (cat === 'window') {
        const level = contactLevel(dp, val);
        // Role labels stay in charge of the wording ("Geöffnet" for a door role), but they
        // are asked with the resolved level — getRoleDisplay's own truthy check would read
        // a numeric 2 (OPEN) as closed.
        const rd = getRoleDisplay(dp.role, level !== 'closed');
        if (level === 'closed')
            return includeOk ? { ...base, severity: 'ok', label: rd?.label ?? 'Geschlossen', color: OK } : null;
        if (level === 'tilted') return { ...base, severity: 'warn', label: 'Gekippt', color: SEVERITY_COLOR.warn };
        return { ...base, severity: 'crit', label: rd?.label ?? 'Offen', color: rd?.color ?? SEVERITY_COLOR.crit };
    }

    if (cat === 'light') {
        if (isLevelLight(dp, opts)) {
            const pct = dimmerPercent(dp, val);
            if (pct <= 0) return ok('Aus');
            // A tiny level still reads "1 %", never "0 %" next to "An".
            const shown = Math.max(1, Math.round(pct));
            return { ...base, severity: 'warn', label: `An · ${shown} %`, color: SEVERITY_COLOR.warn };
        }
        if (!isOn(val)) return ok('Aus');
        return { ...base, severity: 'warn', label: 'An', color: SEVERITY_COLOR.warn };
    }

    if (cat === 'unreach') {
        const r = (dp.role ?? '').toLowerCase();
        // Reachable/connected/available roles → true means online. User extra-pattern DPs
        // follow offlineInvert (true = value FALSE means offline). Everything else (UNREACH,
        // offline indicators) → true means offline.
        const reachSemantics = isReachableRole(r) || (opts.offlineInvert === true && matchesOfflineExtra(dp, opts));
        const offline = reachSemantics ? !isOn(val) : isOn(val);
        if (!offline) return ok('Online');
        return { ...base, severity: 'warn', label: 'Offline', color: SEVERITY_COLOR.warn };
    }

    if (cat === 'update') {
        const st = updateStateOf(val);
        if (!st) return ok('Aktuell');
        return {
            ...base,
            severity: 'warn',
            label: UPDATE_STATE_LABEL[st],
            color: UPDATE_COLOR,
        };
    }

    if (cat === 'alarm') {
        const rd = getRoleDisplay(dp.role, val);
        if (!isOn(val)) return includeOk ? { ...base, severity: 'ok', label: rd?.label ?? 'OK', color: OK } : null;
        return { ...base, severity: 'crit', label: rd?.label ?? 'Alarm!', color: rd?.color ?? SEVERITY_COLOR.crit };
    }

    return null;
}

/**
 * True while the widget must not claim a verdict yet: the datapoint scan is still
 * running, or values are still missing. Over a slow (external) connection both take a
 * moment, and "Alles in Ordnung" during that window is simply wrong — it flips to open
 * windows and weak batteries the second the data lands.
 *
 * `settled` is the grace-period escape hatch: a getState reply lost on a flaky
 * connection would otherwise keep the widget loading forever.
 */
export function isStatusLoading(p: {
    discovered: boolean;
    settled: boolean;
    loaded: number;
    expected: number;
}): boolean {
    if (!p.discovered) return true;
    return !p.settled && p.loaded < p.expected;
}

const SEVERITY_RANK: Record<Severity, number> = { crit: 0, warn: 1, ok: 2 };

/**
 * Sort comparator for status items: by severity (crit first) or by room, then by the second
 * rule `sortThen` (default name); the name breaks any tie left (#1012).
 */
export function compareItems(
    a: StatusItem,
    b: StatusItem,
    sortBy: 'severity' | 'room',
    sortThen: StatusSortThen = 'name',
): number {
    const byRoom = (): number => {
        const ra = a.room ?? '￿';
        const rb = b.room ?? '￿';
        return ra === rb ? 0 : ra.localeCompare(rb, 'de');
    };
    const bySeverity = (): number => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    const first = sortBy === 'room' ? byRoom() : bySeverity();
    if (first) return first;
    const second = sortThen === 'room' ? byRoom() : sortThen === 'severity' ? bySeverity() : 0;
    if (second) return second;
    return a.name.localeCompare(b.name, 'de');
}

// ── Row actions ─────────────────────────────────────────────────────────────

/** One button in a row of the Statusübersicht. */
export interface StatusRowAction {
    label: string; // button text
    targetDp: string; // datapoint to write — placeholders {id} {device} {serial} {name} {room} allowed
    value: string; // value to write, same placeholders; "true"/"false" and plain numbers are written typed
    categories?: CategoryKey[]; // only rows of these categories (unset/empty = every row)
    idPattern?: string; // only rows whose datapoint id matches: comma list, text or /regex/ (unset = every row), e.g. "shelly." for a Shelly-only button
    confirm?: boolean; // ask first: the first tap arms the button, the second writes (default false)
    confirmLabel?: string; // text of the armed button (default "Wirklich?")
}

/** Values a row hands to the {…} placeholders of a row action. */
export interface RowTemplateCtx {
    id: string;
    device: string;
    name: string;
    room?: string;
}

/**
 * Device id without channel and datapoint — the fallback when no device object is
 * known: adapter.instance.device (`hm-rpc.1.0020DA499B8F41.0.LOW_BAT` →
 * `hm-rpc.1.0020DA499B8F41`). An alias is its own folder: aliases are usually filed as
 * alias.0.<room>.<device>.<state>, and three segments would make a whole room one
 * device — its battery rows folded into one, its names shared (#1002).
 */
export function deviceIdFallback(id: string): string {
    if (id.startsWith('alias.')) {
        const cut = id.lastIndexOf('.');
        // alias.0.<state> directly: no folder to stand for the device.
        if (cut > 'alias.0'.length && id.split('.').length > 3) return id.slice(0, cut);
    }
    return legacyDeviceId(id);
}

/** adapter.instance.device — the key deviceNames used for aliases before #1002 too. */
function legacyDeviceId(id: string): string {
    const parts = id.split('.');
    return parts.slice(0, Math.min(3, Math.max(1, parts.length - 1))).join('.');
}

/**
 * The user's own name for a row (option deviceNames): the datapoint's own entry wins,
 * else the one of its device, so one entry renames the battery, offline and window rows
 * of a device alike. Blank entries count as unset.
 */
export function customDeviceName(id: string, names: Record<string, string> | undefined): string | undefined {
    if (!names) return undefined;
    // legacyDeviceId: an alias name saved before #1002 sits on the room folder.
    const own = names[id]?.trim() || names[deviceIdFallback(id)]?.trim() || names[legacyDeviceId(id)]?.trim();
    return own || undefined;
}

/** Fills {id} {device} {serial} {name} {room} in a row-action template. */
export function fillRowTemplate(tpl: string, ctx: RowTemplateCtx): string {
    const serial = ctx.device.split('.').pop() ?? '';
    return tpl.replace(/\{(id|device|serial|name|room)\}/g, (_, k: string) => {
        switch (k) {
            case 'id':
                return ctx.id;
            case 'device':
                return ctx.device;
            case 'serial':
                return serial;
            case 'name':
                return ctx.name;
            default:
                return ctx.room ?? '';
        }
    });
}

/** "true"/"false" → boolean, a plain number → number, anything else stays text. */
export function typedActionValue(raw: string): boolean | number | string {
    const s = raw.trim();
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    return raw;
}

/**
 * Fits a typed row-action value to the datapoint it is written to: a boolean on a
 * numeric datapoint (the "Licht aus" preset on a dimmer row) becomes min/0 or max.
 * Unknown datapoint → the value as it is.
 */
export function coerceActionValue(
    value: boolean | number | string,
    dp: DatapointEntry | undefined,
): boolean | number | string {
    if (typeof value !== 'boolean' || !dp || dp.type !== 'number') return value;
    if (!value) return Number.isFinite(dp.min) && (dp.min as number) > 0 ? (dp.min as number) : 0;
    return Number.isFinite(dp.max) ? (dp.max as number) : 100;
}

/**
 * Ready-made row buttons the editor offers ("Vorlage hinzufügen"). `{id}` as target
 * writes the row's own datapoint, so "Licht aus" works as it is; the other two write
 * to a datapoint of the user's own (`needsDp`) that the editor asks to adjust.
 */
export const ROW_ACTION_PRESETS: {
    key: string;
    title: string;
    hint: string;
    needsDp: boolean;
    action: StatusRowAction;
}[] = [
    {
        key: 'light-off',
        title: 'Licht aus',
        hint: 'Schaltet das Licht der Zeile aus (schreibt false in seinen eigenen Datenpunkt, bei einem Dimmer 0).',
        needsDp: false,
        action: { label: 'Aus', targetDp: '{id}', value: 'false', categories: ['light'] },
    },
    {
        key: 'window-remind',
        title: 'Fenster: Erinnern',
        hint: 'Schreibt „<Name> (<Raum>) ist offen“ in einen eigenen Datenpunkt – z. B. für ein Skript, das später erinnert.',
        needsDp: true,
        action: {
            label: 'Erinnern',
            targetDp: '0_userdata.0.Erinnerung',
            value: '{name} ({room}) ist offen',
            categories: ['window'],
        },
    },
    {
        key: 'battery-script',
        title: 'Batterie: an Skript melden',
        hint: 'Meldet „gewechselt:<Seriennummer>“ an ein eigenes Batterie-Skript. Mit der Merkliste nicht nötig – dort gibt es „Gewechselt“ schon.',
        needsDp: true,
        action: {
            label: 'Gewechselt',
            targetDp: '0_userdata.0.Batterien.Befehl',
            value: 'gewechselt:{serial}',
            categories: ['battery'],
            confirm: true,
        },
    },
    {
        key: 'shelly-firmware',
        title: 'Shelly: Firmware-Update starten',
        hint: 'Drückt den Knopf „firmwareupdate“ des Shelly (schreibt true in den Nachbarn …firmwareupdate des Datenpunkts …firmware). Nur an Shelly-Zeilen der Firmware-Updates, mit Rückfrage.',
        needsDp: false,
        action: {
            label: 'Update',
            targetDp: '{id}update',
            value: 'true',
            categories: ['update'],
            idPattern: 'shelly.',
            confirm: true,
        },
    },
];

/** The row actions that apply to one category. */
export function actionsFor(actions: StatusRowAction[] | undefined, cat: CategoryKey, id?: string): StatusRowAction[] {
    return (actions ?? []).filter((a) => {
        if (!a || !a.label || !a.targetDp) return false;
        if (a.categories?.length && !a.categories.includes(cat)) return false;
        const patterns = splitList(a.idPattern);
        return !patterns.length || id === undefined || patterns.some((p) => matchesIdPattern(id, p));
    });
}

// ── Remembered hints (latch) ────────────────────────────────────────────────
// The adapter keeps the entries (lib/statusLatch.js); the widget announces what it
// watches and merges the entries into its live rows.

/** Categories the adapter can remember. */
export const LATCH_CATEGORIES: CategoryKey[] = ['battery', 'unreach', 'alarm'];

/** One entry of aura.0.status.<cat>.list — mirror of the engine's entry. */
export interface LatchEntry {
    id: string;
    name?: string;
    room?: string;
    since?: number;
    last?: number;
    count?: number;
    active?: boolean;
    snoozedUntil?: number | null;
    ackedAt?: number | null;
    closedBy?: string;
    reopenedAfter?: number;
    minLevel?: number;
    /** The level the adapter saw last (open entries only). */
    level?: number;
    unit?: string;
    unresolved?: boolean;
}

/** What a row shows of its remembered entry. */
export interface LatchInfo {
    since?: number;
    count: number;
    active: boolean;
    snoozedUntil?: number;
    reopenedAfter?: number;
    /** Lowest level the adapter saw while the entry is open (voltage or percent). */
    level?: number;
    /** The level it reports now — on a quiet entry, what tells a stale hint apart (#1017). */
    current?: number;
    unit?: string;
}

/** "1,2 V" / "450 mV" / "3 %" — a remembered level in the German number format. */
export function formatLatchLevel(level: number, unit: string): string {
    const n = level.toLocaleString('de-DE', { maximumFractionDigits: unit === 'V' ? 2 : 0 });
    return `${n} ${unit}`;
}

/** What the widget hands the adapter per watched datapoint. */
export interface LatchWatch {
    id: string;
    kind: 'bool' | 'boolInv' | 'pct';
    threshold?: number;
    name?: string;
    room?: string;
    levelId?: string;
    levelUnit?: 'V' | 'mV' | '%';
}

/**
 * Does the adapter keep a list for this category — remembered hints, or (batteries) only
 * the record of changes (trackBatteryChanges, #1018)?
 */
export function latchEnabled(opts: StatusOverviewOptions, cat: CategoryKey): boolean {
    if (cat === 'battery')
        return (opts.latchBattery === true || opts.trackBatteryChanges === true) && opts.catBattery !== false;
    return latchRemembers(opts, cat);
}

/** Does the adapter remember a hint of this category until it is closed (the Merkliste)? */
export function latchRemembers(opts: StatusOverviewOptions, cat: CategoryKey): boolean {
    if (cat === 'battery') return opts.latchBattery === true && opts.catBattery !== false;
    if (cat === 'unreach') return opts.latchUnreach === true && opts.catUnreach !== false;
    if (cat === 'alarm') return opts.latchAlarm === true && opts.catAlarm !== false;
    return false;
}

/** The parsed list state, keyed by datapoint id. Garbage → empty. */
export function parseLatchList(val: unknown): Map<string, LatchEntry> {
    const out = new Map<string, LatchEntry>();
    let arr: unknown = val;
    if (typeof val === 'string') {
        try {
            arr = JSON.parse(val);
        } catch {
            return out;
        }
    }
    if (!Array.isArray(arr)) return out;
    for (const e of arr) {
        if (e && typeof e === 'object' && typeof (e as LatchEntry).id === 'string') out.set((e as LatchEntry).id, e);
    }
    return out;
}

/**
 * How the adapter has to read a candidate: a percent value against the threshold, a
 * boolean where true = problem, or a reachable-style boolean where false = problem.
 */
export function latchKind(dp: DatapointEntry, cat: CategoryKey, opts: StatusOverviewOptions): LatchWatch['kind'] {
    const r = (dp.role ?? '').toLowerCase();
    if (cat === 'battery') return isPercentBattery(dp, opts) ? 'pct' : 'bool';
    if (cat === 'unreach') {
        const reach = isReachableRole(r) || (opts.offlineInvert === true && matchesOfflineExtra(dp, opts));
        return reach ? 'boolInv' : 'bool';
    }
    return 'bool';
}

/**
 * The voltage or percent datapoint next to a boolean low-battery flag, so the adapter
 * can tell a real battery change from a flag that only went quiet:
 * OPERATING_VOLTAGE in the same channel, else anywhere under the same device, else a
 * value.battery under the same device.
 */
export function findBatteryLevelDp(
    dp: DatapointEntry,
    cache: DatapointEntry[],
    opts: StatusOverviewOptions = {},
): { id: string; unit: 'V' | '%' } | null {
    if (isPercentBattery(dp, opts)) return null; // the value itself is the level
    const parent = dp.id.slice(0, dp.id.lastIndexOf('.'));
    const device = deviceIdFallback(dp.id);
    let sameDevice: string | null = null;
    let pct: string | null = null;
    for (const c of cache) {
        if (c.id === dp.id || !c.id.startsWith(`${device}.`)) continue;
        const lid = c.id.toLowerCase();
        if (lid.endsWith('.operating_voltage')) {
            if (c.id.startsWith(`${parent}.`)) return { id: c.id, unit: 'V' };
            sameDevice ??= c.id;
        } else if ((c.role ?? '').toLowerCase() === 'value.battery' && c.type === 'number') {
            pct ??= c.id;
        }
    }
    if (sameDevice) return { id: sameDevice, unit: 'V' };
    if (pct) return { id: pct, unit: '%' };
    return null;
}

/**
 * Merges a remembered entry into the row the live value produced.
 *
 * `live` is evaluateItem's answer WITH includeOk — the healthy row is needed to show a
 * remembered entry whose datapoint went quiet. Returns the row to show, or null.
 *
 *   no entry            → the live row as before (alerts only unless showAll)
 *   closed entry        → hidden (the live value may still be the stale "low"); in
 *                         "all" mode it shows as ok
 *   open entry, alert   → the live row plus what is remembered
 *   open entry, quiet   → kept as a hint, marked inactive ("bleibt gemerkt")
 */
export function applyLatch(
    live: StatusItem | null,
    entry: LatchEntry | undefined,
    base: { id: string; name: string; room?: string; category: CategoryKey },
    showAll: boolean,
    now: number,
): StatusItem | null {
    const alertLive = !!live && live.severity !== 'ok';
    if (!entry || entry.unresolved) return alertLive || (showAll && live) ? live : null;
    if (entry.ackedAt) {
        if (!showAll || !live) return null;
        const closedAt = entry.ackedAt;
        return alertLive
            ? { ...live, severity: 'ok', color: 'var(--text-secondary)', closedAt }
            : { ...live, closedAt };
    }
    const latch: LatchInfo = {
        since: entry.since,
        count: entry.count ?? 1,
        active: alertLive,
        ...(entry.snoozedUntil && entry.snoozedUntil > now ? { snoozedUntil: entry.snoozedUntil } : {}),
        ...(entry.reopenedAfter ? { reopenedAfter: entry.reopenedAfter } : {}),
        ...(Number.isFinite(entry.minLevel) && entry.unit ? { level: entry.minLevel, unit: entry.unit } : {}),
        ...(Number.isFinite(entry.level) && entry.unit ? { current: entry.level, unit: entry.unit } : {}),
    };
    if (alertLive) return { ...live!, latch };
    // A remembered alarm stays red: it did go off, even if the sensor is quiet again.
    const isAlarm = base.category === 'alarm';
    // A quiet battery shows what it reads now ("1,6 V", "45 %") instead of a bare "schwach":
    // the value is what tells a stale hint from a battery on its way out (#1017).
    const label =
        base.category === 'battery'
            ? live && /\d\s*(%|m?V)$/.test(live.label)
                ? live.label
                : latch.current !== undefined && latch.unit
                  ? formatLatchLevel(latch.current, latch.unit)
                  : 'schwach'
            : isAlarm
              ? 'Ausgelöst'
              : 'Offline';
    return {
        ...(live ?? base),
        severity: isAlarm ? 'crit' : 'warn',
        label,
        color: isAlarm ? SEVERITY_COLOR.crit : SEVERITY_COLOR.warn,
        latch,
    };
}

/** Counts towards the hint chip: needs attention and is not put back ("Später"). */
export function countsAsHint(item: StatusItem): boolean {
    return item.severity !== 'ok' && !item.latch?.snoozedUntil && !item.ignored;
}

/** Categories the adapter keeps a list for — only these can be ignored. */
export function isAdapterCategory(cat: CategoryKey): boolean {
    return LATCH_CATEGORIES.includes(cat);
}

/** The ids of the ignored state (status.<cat>.ignored). Garbage → empty. */
export function parseIgnoredList(val: unknown): Set<string> {
    const out = new Set<string>();
    let arr: unknown = val;
    if (typeof val === 'string') {
        try {
            arr = JSON.parse(val);
        } catch {
            return out;
        }
    }
    if (!Array.isArray(arr)) return out;
    for (const e of arr) {
        if (e && typeof e === 'object' && typeof (e as { id?: unknown }).id === 'string')
            out.add((e as { id: string }).id);
    }
    return out;
}

/**
 * An ignored datapoint as a row (showIgnored): muted, never an alert, whatever the
 * live value says.
 */
export function ignoredItem(live: StatusItem): StatusItem {
    return { ...live, severity: 'ok', color: 'var(--text-secondary)', latch: undefined, ignored: true };
}

/** Small, stable string hash — tells the widget whether its registration changed. */
export function hashString(s: string): string {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
}

/** "05.10." — the day of a remembered report. */
export function formatDay(ts: number): string {
    const d = new Date(ts);
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
}

// ── Row parts (option rowParts, #1003) ───────────────────────────────────────

/** A piece of a status row the user can order and place. */
export type StatusRowPartKey = 'icon' | 'name' | 'room' | 'since' | 'facts' | 'batteryType' | 'value';
/** Where a part sits: before the free space, muted behind the name, or at the row end. */
export type StatusRowSlot = 'start' | 'meta' | 'end';

/** One entry of option rowParts. */
export interface StatusRowPart {
    key: StatusRowPartKey; // which part: icon, name, room, since ("seit …"), facts (remembered-hint notes), batteryType, value
    slot?: StatusRowSlot; // start = left, meta = muted behind the name, end = right edge (default per part); Zweizeilig: line 1 / line 2 / right; ignored in layout Tabelle
    hidden?: boolean; // hide icon, facts or value (room/since/batteryType use showRoom/showSince/batteryTypeEnabled; the name always shows)
}

/** The built-in row, as it was before rowParts existed. */
export const DEFAULT_ROW_PARTS: readonly Required<Omit<StatusRowPart, 'hidden'>>[] = [
    { key: 'icon', slot: 'start' },
    { key: 'name', slot: 'start' },
    { key: 'room', slot: 'meta' },
    { key: 'since', slot: 'meta' },
    { key: 'facts', slot: 'meta' },
    { key: 'value', slot: 'end' },
    { key: 'batteryType', slot: 'end' },
];

/** The built-in two-line row: dot and name on line 1, everything else on line 2. */
export const TWOLINE_ROW_PARTS: readonly Required<Omit<StatusRowPart, 'hidden'>>[] = [
    { key: 'icon', slot: 'start' },
    { key: 'name', slot: 'start' },
    { key: 'value', slot: 'meta' },
    { key: 'batteryType', slot: 'meta' },
    { key: 'room', slot: 'meta' },
    { key: 'since', slot: 'meta' },
    { key: 'facts', slot: 'meta' },
];

/** The built-in part list of a layout. */
export function defaultRowParts(layout: string | undefined): readonly Required<Omit<StatusRowPart, 'hidden'>>[] {
    return layout === 'twoline' ? TWOLINE_ROW_PARTS : DEFAULT_ROW_PARTS;
}

/** Column names of the table header (layout Tabelle). */
export const TABLE_HEADER_LABELS: Record<StatusRowPartKey, string> = {
    icon: '',
    name: 'Gerät',
    room: 'Raum',
    since: 'Seit',
    facts: 'Hinweis',
    batteryType: 'Typ',
    value: 'Wert',
};

/** German labels of the parts (editor). */
export const ROW_PART_LABELS: Record<StatusRowPartKey, string> = {
    icon: 'Symbol',
    name: 'Name',
    room: 'Raum',
    since: '„seit …“',
    facts: 'Merk-Hinweise',
    batteryType: 'Batterietyp',
    value: 'Wert',
};

/** A part with everything decided: its slot and whether its own `hidden` flag is set. */
export interface ResolvedRowPart {
    key: StatusRowPartKey;
    slot: StatusRowSlot;
    hidden: boolean;
}

/**
 * The full, ordered part list of a row: the stored list cleaned up (unknown and
 * duplicate keys dropped, the name always shown and never muted), then every part
 * the list does not mention at its default place.
 */
export function resolveRowParts(
    stored: readonly StatusRowPart[] | undefined,
    base: readonly Required<Omit<StatusRowPart, 'hidden'>>[] = DEFAULT_ROW_PARTS,
): ResolvedRowPart[] {
    const defaults = new Map(base.map((p) => [p.key, p.slot]));
    const seen = new Set<StatusRowPartKey>();
    const out: ResolvedRowPart[] = [];
    for (const p of stored ?? []) {
        if (!p || !defaults.has(p.key) || seen.has(p.key)) continue;
        seen.add(p.key);
        const slot: StatusRowSlot =
            p.slot === 'start' || p.slot === 'meta' || p.slot === 'end' ? p.slot : defaults.get(p.key)!;
        out.push(
            p.key === 'name'
                ? { key: 'name', slot: slot === 'meta' ? 'start' : slot, hidden: false }
                : { key: p.key, slot, hidden: p.hidden === true },
        );
    }
    for (const d of base) {
        if (seen.has(d.key)) continue;
        // Behind the last stored part of the same slot, so a forgotten part does not
        // jump in front of the ones the user placed.
        // No part of that slot yet: start goes first, meta behind the start parts,
        // end last — the column order of layout Tabelle follows from that.
        const rank = { start: 0, meta: 1, end: 2 } as const;
        let at = out.findIndex((p) => rank[p.slot] > rank[d.slot]);
        if (at < 0) at = out.length;
        for (let i = out.length - 1; i >= 0; i--) {
            if (out[i].slot === d.slot) {
                at = i + 1;
                break;
            }
        }
        out.splice(at, 0, { key: d.key, slot: d.slot, hidden: false });
    }
    return out;
}

/** True when the stored list draws the row exactly like the built-in one (stores nothing then). */
export function isDefaultRowParts(
    parts: readonly ResolvedRowPart[],
    base: readonly Required<Omit<StatusRowPart, 'hidden'>>[] = DEFAULT_ROW_PARTS,
): boolean {
    return (
        parts.length === base.length &&
        parts.every((p, i) => p.key === base[i].key && p.slot === base[i].slot && !p.hidden)
    );
}

/**
 * The extra facts of a remembered row, in reading order:
 * "seit 05.10." · "3× gemeldet" · "meldet zurzeit nichts, bleibt gemerkt" ·
 * "zurückgestellt bis 07.10." · "trotz Wechsel am 01.10."
 */
export function latchFacts(item: StatusItem, showSince: boolean, long = false): string[] {
    if (item.ignored) return [long ? 'ignoriert, wird nicht gemerkt' : 'ignoriert'];
    const l = item.latch;
    if (!l) return [];
    const out: string[] = [];
    // The two-line row has the room for the longer wording.
    if (showSince && l.since) out.push(`${long ? 'gemeldet seit' : 'seit'} ${formatDay(l.since)}`);
    if (l.count > 1) out.push(`${l.count}× ${item.category === 'alarm' ? 'ausgelöst' : 'gemeldet'}`);
    if (!l.active) {
        // The two-line row names the lowest level in its reading already.
        if (!long && item.category === 'battery' && l.level !== undefined && l.unit)
            out.push(`tiefster Wert ${formatLatchLevel(l.level, l.unit)}`);
        out.push(long ? 'meldet zurzeit nichts, bleibt aber gemerkt' : 'meldet zurzeit nichts, bleibt gemerkt');
    }
    if (l.snoozedUntil) out.push(`zurückgestellt bis ${formatDay(l.snoozedUntil)}`);
    if (l.reopenedAfter)
        out.push(
            `${item.category === 'battery' ? 'trotz Wechsel' : 'trotz Quittierung'} am ${formatDay(l.reopenedAfter)}`,
        );
    return out;
}

// ── History (layout "history", "Zuletzt gewechselt") ─────────────────────────
// The adapter records every closed hint in aura.0.status.<cat>.history, newest
// first (lib/statusLatch.js). The widget only reads it — the record has to survive
// a restart and look the same on every device.

const DAY_MS = 24 * 3600 * 1000;

/** One entry of aura.0.status.<cat>.history — mirror of the engine's record. */
export interface HistoryEntry {
    id: string;
    name?: string;
    room?: string;
    /** When the hint first came up (battery weak since). */
    since?: number;
    closedAt: number;
    /** 'ack' = closed by the button, 'auto' = the level jump was detected. */
    reason?: 'ack' | 'auto';
    levelBefore?: number;
    levelAfter?: number;
    unit?: string;
    /** How often the hint came up before it was closed. */
    count?: number;
    /** The change before this one of the same datapoint — the battery's lifetime. */
    prevClosedAt?: number;
    /** Taken over from the former battery script. */
    imported?: boolean;
    /** Changed before any warning came up (#1018) — there was no weak period. */
    preventive?: boolean;
}

/** A history entry with its category — what the history layout lists. */
export interface HistoryRow extends HistoryEntry {
    category: CategoryKey;
}

/** The parsed history state, newest first. Garbage → []. */
export function parseHistory(val: unknown): HistoryEntry[] {
    let arr: unknown = val;
    if (typeof val === 'string') {
        try {
            arr = JSON.parse(val);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(arr)) return [];
    return (arr as HistoryEntry[])
        .filter((e) => e && typeof e === 'object' && typeof e.id === 'string' && Number.isFinite(e.closedAt))
        .sort((a, b) => b.closedAt - a.closedAt);
}

/** The categories the history layout reads: those with a history that are switched on. */
export function historyCategories(opts: StatusOverviewOptions): CategoryKey[] {
    return LATCH_CATEGORIES.filter(
        (c) =>
            (c === 'battery' && opts.catBattery !== false) ||
            (c === 'unreach' && opts.catUnreach !== false) ||
            (c === 'alarm' && opts.catAlarm !== false),
    );
}

/**
 * The same scope filters as the live rows. The datapoint may be gone by now (a
 * device replaced with its battery) — then the entry's own room and id stand in.
 */
export function historyPassesScope(e: HistoryEntry, opts: StatusOverviewOptions, dp?: DatapointEntry): boolean {
    return passesScope(
        dp ??
            ({
                id: e.id,
                name: e.name ?? e.id,
                rooms: e.room ? [e.room] : [],
                funcs: [],
            } as unknown as DatapointEntry),
        opts,
    );
}

/** Newest first, within maxAgeDays, then the cap. Returns the rows and how many the cap cut. */
export function selectHistory(
    rows: HistoryRow[],
    opts: StatusOverviewOptions,
    now: number,
): { rows: HistoryRow[]; hidden: number } {
    const maxAge = Number.isFinite(opts.maxAgeDays) && (opts.maxAgeDays as number) > 0 ? opts.maxAgeDays! : 0;
    const cutoff = maxAge ? now - maxAge * DAY_MS : -Infinity;
    const all = rows.filter((r) => r.closedAt >= cutoff).sort((a, b) => b.closedAt - a.closedAt);
    const cap = Number.isFinite(opts.maxRows) && (opts.maxRows as number) > 0 ? Math.floor(opts.maxRows!) : 0;
    const shown = cap ? all.slice(0, cap) : all;
    return { rows: shown, hidden: all.length - shown.length };
}

/** "heute", "gestern", "vor 3 Tagen", "vor 2 Wochen", "vor 5 Monaten", "vor 1 Jahr". */
export function formatAgo(ts: number, now: number): string {
    const startOf = (t: number) => {
        const d = new Date(t);
        d.setHours(0, 0, 0, 0);
        return d.getTime();
    };
    const days = Math.round((startOf(now) - startOf(ts)) / DAY_MS);
    if (days <= 0) return 'heute';
    if (days === 1) return 'gestern';
    if (days < 14) return `vor ${days} Tagen`;
    if (days < 60) return `vor ${Math.round(days / 7)} Wochen`;
    const months = Math.round(days / 30.44);
    if (months < 12) return `vor ${months} Monaten`;
    const years = Math.round(days / 365.25);
    return years === 1 ? 'vor 1 Jahr' : `vor ${years} Jahren`;
}

/** "3 Tage", "2 Wochen", "14 Monate", "2 Jahre" — a span, rounded to its natural unit. */
export function formatSpan(ms: number): string {
    const days = Math.max(0, Math.round(ms / DAY_MS));
    if (days < 1) return 'weniger als 1 Tag';
    if (days < 14) return days === 1 ? '1 Tag' : `${days} Tage`;
    if (days < 60) return `${Math.round(days / 7)} Wochen`;
    const months = Math.round(days / 30.44);
    if (months < 24) return `${months} Monate`;
    return `${Math.round(days / 365.25)} Jahre`;
}

/** "08.10.2026, 14:03" — the absolute moment behind a relative date (tooltip). */
export function formatDateTime(ts: number): string {
    const d = new Date(ts);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** How long the battery was weak before it was changed (null = unknown). */
export function weakSpan(e: HistoryEntry): number | null {
    if (e.preventive) return null; // changed before it ever reported weak (#1018)
    return Number.isFinite(e.since) && e.since! > 0 && e.since! <= e.closedAt ? e.closedAt - e.since! : null;
}

/** How long the battery before lasted: from the previous change to this one (null = first change). */
export function lifetimeSpan(e: HistoryEntry): number | null {
    return Number.isFinite(e.prevClosedAt) && e.prevClosedAt! < e.closedAt ? e.closedAt - e.prevClosedAt! : null;
}

/** "1,1 V → 1,5 V" — the levels around the change, when the adapter saw them. */
export function formatLevels(e: HistoryEntry): string | null {
    if (!e.unit || (!Number.isFinite(e.levelBefore) && !Number.isFinite(e.levelAfter))) return null;
    // mV datapoints are remembered in mV and read in V.
    const mv = e.unit === 'mV';
    const unit = mv ? 'V' : e.unit;
    const f = (n: number) =>
        `${(mv ? n / 1000 : n).toLocaleString('de-DE', { maximumFractionDigits: unit === '%' ? 0 : 2 })} ${unit}`;
    if (Number.isFinite(e.levelBefore) && Number.isFinite(e.levelAfter))
        return `${f(e.levelBefore!)} → ${f(e.levelAfter!)}`;
    return Number.isFinite(e.levelAfter) ? `jetzt ${f(e.levelAfter!)}` : `zuletzt ${f(e.levelBefore!)}`;
}

/** The command that takes a change back: "reopen:<id>@<closedAt>" on status.<cat>.cmd. */
export function reopenCommand(e: HistoryEntry): string {
    return `reopen:${e.id}@${e.closedAt}`;
}

/**
 * A window state that only mirrors real contacts: the WINDOW_STATE a thermostat or a
 * heating group derives, or any window datapoint of a HomeMatic virtual group (serial
 * INT…). It says "a window in this room is open" but not which one.
 */
export function isDerivedWindow(dp: DatapointEntry): boolean {
    const parts = dp.id.toLowerCase().split('.');
    if (parts[parts.length - 1] === 'window_state') return true;
    return HM_ADAPTERS.has(parts[0] ?? '') && /^int\d+/.test(parts[2] ?? '');
}

/**
 * Drops derived window states (isDerivedWindow) from a room that has a real contact of
 * its own — otherwise every open window shows twice, once by itself and once as the
 * group, and the group row cannot tell which window it means. A derived state in a room
 * without any contact stays: it is the only hint there is.
 */
export function dedupeDerivedWindows<T extends { dp: DatapointEntry; cat: CategoryKey }>(found: T[]): T[] {
    const contactRooms = new Set<string>();
    for (const c of found) {
        if (c.cat === 'window' && !isDerivedWindow(c.dp)) c.dp.rooms.forEach((r) => contactRooms.add(r));
    }
    if (!contactRooms.size) return found;
    return found.filter(
        (c) => c.cat !== 'window' || !isDerivedWindow(c.dp) || !c.dp.rooms.some((r) => contactRooms.has(r)),
    );
}

/** A datapoint that structurally belongs to a category; whether it alerts is decided live. */
export interface StatusCandidate {
    dp: DatapointEntry;
    cat: CategoryKey;
    /** Voltage/percent datapoint next to a boolean low-battery flag (for the latch's auto-close). */
    level?: { id: string; unit: 'V' | '%' } | null;
}

/**
 * The datapoints a Statusübersicht watches, from the full datapoint list. Runs in the
 * browser and — so a phone does not download the whole object DB (#882) — in the
 * adapter (lib/statusDiscovery.js). Without `isBatteryDevice` the HomeMatic LOWBAT gate
 * only takes devices with a voltage datapoint.
 */
export function discoverStatusCandidates(
    cache: DatapointEntry[],
    opts: StatusOverviewOptions,
    isBatteryDevice?: (deviceId: string) => boolean,
): StatusCandidate[] {
    const wantLevel = latchEnabled(opts, 'battery');
    const hmBatterySerials = collectHmBatterySerials(cache, isBatteryDevice);
    const found: StatusCandidate[] = [];
    for (const dp of cache) {
        const cat = categoryOf(dp, opts, hmBatterySerials);
        if (!cat) continue;
        if (!passesScope(dp, opts)) continue;
        found.push({
            dp,
            cat,
            ...(wantLevel && cat === 'battery' ? { level: findBatteryLevelDp(dp, cache, opts) } : {}),
        });
    }
    return dedupeUpdates(dedupeDerivedWindows(dedupeBatteryKinds(dedupeHmLowbat(dedupeLights(found)))));
}

/** The options discoverStatusCandidates reads — all the adapter needs to discover (#882). */
export const STATUS_DISCOVERY_KEYS = [
    'catBattery',
    'catWindow',
    'catLight',
    'catUnreach',
    'catAlarm',
    'catUpdate',
    'updateExtraPatterns',
    'alarmExtraPatterns',
    'windowExtraPatterns',
    'lightExtraPatterns',
    'includeLowbatBoolean',
    'batteryKinds',
    'batteryExtraPatterns',
    'lightRoleScope',
    'lightsOnlyFunction',
    'lightIncludeDimmers',
    'filterRooms',
    'filterFuncs',
    'filterAdapters',
    'excludeIds',
    'excludeIdPatterns',
    'offlineExtraPatterns',
    'offlineInvert',
    'latchBattery',
    'trackBatteryChanges',
] as const satisfies readonly (keyof StatusOverviewOptions)[];

export function discoveryOptions(opts: StatusOverviewOptions): Partial<StatusOverviewOptions> {
    const out: Record<string, unknown> = {};
    for (const k of STATUS_DISCOVERY_KEYS) if (opts[k] !== undefined) out[k] = opts[k];
    return out as Partial<StatusOverviewOptions>;
}
