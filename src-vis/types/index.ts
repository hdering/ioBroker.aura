import type { NumberFormat } from '../utils/formatValue';
import type { ColorThreshold } from '../utils/colorThresholds';

export interface WidgetConfig {
    id: string;
    type: WidgetType;
    title: string;
    datapoint: string; // ioBroker Datenpunkt ID
    gridPos: {
        x: number;
        y: number;
        w: number;
        h: number;
    };
    layout?: WidgetLayout;
    options?: Record<string, unknown>; // Widget-spezifische Optionen
    mobileOrder?: number; // Sortierung in der mobilen Ansicht (einzelne Spalte)
    tabletOrder?: number; // Sortierung in der Tablet-Ansicht (N Spalten); fehlt sie, gilt mobileOrder
    tabletCol?: number; // Spalte im Tablet-Fluss (0-basiert); fehlt sie, füllt das Widget die Spalte mit den wenigsten Widgets
    tabletWide?: boolean; // true = volle Breite über alle Tablet-Spalten (eigenes Band); fehlt sie, entscheidet die Desktop-Breite
    mobileCol?: number; // Spalte in der mehrspaltigen Mobilansicht (mobileCols > 1, 0-basiert); fehlt sie, füllt das Widget die Spalte mit den wenigsten Widgets
    mobileWide?: boolean; // true = volle Breite über alle Mobile-Spalten (eigenes Band); fehlt sie, entscheidet die Desktop-Breite
    tabletBandCols?: number; // 1–4: beginnt hier einen neuen Spaltenblock im Tablet-Fluss mit eigener Spaltenzahl; fehlt sie, gilt tabletCols
    mobileBandCols?: number; // 1–4: beginnt hier einen neuen Spaltenblock in der mehrspaltigen Mobilansicht mit eigener Spaltenzahl; fehlt sie, gilt mobileCols
    /** Spaltenanteile des Blocks, den dieses Widget mit tabletBandCols beginnt (z. B. [2, 1] = linke Spalte doppelt so breit); je 1–3, Länge = Spaltenzahl; fehlt sie, sind alle Spalten gleich breit */
    tabletBandWidths?: number[];
    /** Spaltenanteile des Blocks, den dieses Widget mit mobileBandCols beginnt (z. B. [2, 1]); je 1–3, Länge = Spaltenzahl; fehlt sie, sind alle Spalten gleich breit */
    mobileBandWidths?: number[];
    pinCode?: string; // Sichtschutz: Id der benannten PIN (Admin › Zugriffsschutz); Inhalt und Datenpunkte des Widgets liegen dann im Tresor des Adapters. Nur für Widgets direkt im Tab; das MCP kann es nicht setzen
    pin?: string; // Sichtschutz, intern: Platzhalter des Editors (__aura_keep__ / __aura_link__), nie die PIN selbst
    pinProtected?: boolean; // Sichtschutz, vom Adapter gesetzt: dies ist nur der Platzhalter (Position, Typ), der Inhalt liegt im Tresor
    pinLength?: number; // Sichtschutz, vom Adapter gesetzt: Stellenzahl der PIN fürs Tastenfeld
    pinRelock?: 'leave' | 'session'; // Sichtschutz: leave = sperrt beim Tab-Wechsel wieder (Standard), session = bis zum Neuladen
    /** Sichtbar für (#1091): nur diese ioBroker-Benutzer/-Gruppen sehen das Widget; leer = alle. Nur für Widgets direkt im Tab */
    access?: { users?: string[]; groups?: string[] };
    /** Vom Adapter gesetzt: nur der Platzhalter eines eingeschränkten Widgets (Position), der Inhalt liegt im Tresor */
    accessProtected?: boolean;
    /** Vom Adapter gesetzt: Platzhalter wird mit Schloss und „Keine Berechtigung“ gezeichnet (Option accessShowLocked) */
    accessLocked?: boolean;
}

/**
 * A saved, reusable widget blueprint ("Widget-Designer" preset). Stores a full
 * widget config plus any group/panels definitions it references, so the whole
 * composite can be re-inserted elsewhere. Datapoints are kept as-is; on insert a
 * mapping dialog lets the user re-point them (see utils/widgetPresetDps.ts).
 */
export interface WidgetPreset {
    id: string; // preset-<ts>-<rand>
    name: string; // user-provided name
    icon?: string; // emoji shown on the catalog card
    category?: string; // optional, reuses DP_TEMPLATE_CATEGORIES ids
    widget: WidgetConfig; // the blueprint (id/gridPos are reassigned on insert)
    groupDefs?: Record<string, WidgetConfig[]>; // for group/panels/universal composites
    createdAt?: number;
}

export type WidgetType =
    | 'switch'
    | 'value'
    | 'dimmer'
    | 'thermostat'
    | 'chart'
    | 'list'
    | 'clock'
    | 'calendar'
    | 'header'
    | 'group'
    | 'echart'
    | 'evcc'
    | 'weather'
    | 'gauge'
    | 'camera'
    | 'autolist'
    | 'image'
    | 'iframe'
    | 'fill'
    | 'trash'
    | 'shutter'
    | 'jsontable'
    | 'windowcontact'
    | 'lock'
    | 'binarysensor'
    | 'stateimage'
    | 'echartsPreset'
    | 'html'
    | 'datepicker'
    | 'mediaplayer'
    | 'slider'
    | 'chips'
    | 'trashSchedule'
    | 'httpRequest'
    | 'button'
    | 'climate'
    | 'aircontrol'
    | 'universal'
    | 'enum'
    | 'light'
    | 'carousel'
    | 'panels'
    | 'knob'
    | 'timer'
    | 'countdown'
    | 'adapterstatus'
    | 'scriptstatus'
    | 'adapterlogs'
    | 'loadtimes'
    | 'input'
    | 'alarm'
    | 'map'
    | 'statusoverview'
    | 'energiebilanz'
    | 'payback'
    | 'energyflow'
    | 'mirror'
    | 'menu'
    | 'messages'
    | 'devicecard'
    | 'historytable'
    | 'scenes'
    | 'automation'
    | 'slideshow'
    | 'feed'
    | 'announcements'
    | 'webcomponent';

/**
 * Every layout any widget offers. `segments` / `wave` / `bar` belong to the fill
 * widget — the flat `bar` is the one that carries the draggable limits (#613).
 *
 * Keep this a plain union of string literals: test/widget-schema.test.js parses it
 * by splitting on `|`, so a comment between the members breaks the parse.
 */
export type WidgetLayout =
    | 'default'
    | 'card'
    | 'compact'
    | 'minimal'
    /** Section title drawn as a normal widget card (background, border, padding). */
    | 'framed'
    | 'agenda'
    | 'flow'
    /** evcc: energy flow as a rail diagram, the house in the middle. */
    | 'rail'
    | 'battery'
    | 'production'
    | 'consumption'
    | 'loadpoints'
    | 'custom'
    | 'count'
    | 'list'
    | 'light-all'
    | 'light-brightness'
    | 'light-color'
    | 'light-temperature'
    | 'light-custom'
    | 'knob-endless'
    | 'knob-scale'
    | 'dial'
    | 'circle'
    | 'segments'
    | 'wave'
    | 'bar'
    /** Status overview: two-line rows (dot, bold name, muted facts) with touch buttons. */
    | 'twoline'
    /** Status overview: compact rows in columns, one chip per category, lights switch off by tap. */
    | 'columns'
    /** Status overview: the number of hints as one big figure. */
    | 'figure'
    /** Status overview: rows as a table — every row part is a column aligned across all rows. */
    | 'table'
    /** Status overview: the closed hints from the adapter's history ("Zuletzt gewechselt"). */
    | 'history'
    /** News: the headlines as one scrolling line. */
    | 'ticker'
    /** News: one article at a time, rotating. */
    | 'single'
    /** Slideshow: browse the folder by hand - arrows, counter, video controls, no timer (#1044). */
    | 'viewer'
    /** Weather: the forecast in six lines — now, 24 h, 48 h rain, wind, pressure, week (#1089). */
    | 'outlook'
    /** Energy flow: the same nodes as water pipes — flow rate instead of power, l/min, m³/h */
    | 'water'
    /** Weather: the default content on an animated sky — rain, snow, sunshine, clouds, fog, lightning. */
    | 'effects'
    /** Weather: six figures — next rain, frost, high, low, gusts, pressure trend (#1089). */
    | 'stats';

// ── News widget (#854) ────────────────────────────────────────────────────────

/** One feed of the news widget (`options.feeds`). */
export interface FeedSource {
    id: string;
    type: 'url' | 'adapter'; // url = RSS/Atom address fetched by the Aura server; adapter = ioBroker.rssfeed state
    url?: string; // Feed address (type url), http or https
    datapoint?: string; // State of the rssfeed adapter holding the feed JSON (type adapter), e.g. rssfeed.0.ntv
    name?: string; // Source label next to the articles; empty = the feed's own title
    color?: string; // Colour of the source dot / label; empty = from the palette by position
    enabled?: boolean; // false = kept in the list but not shown
}

// ── Light widget option types ─────────────────────────────────────────────────

/** Which DPs the widget uses for color. */
export type LightColorMode = 'hsv' | 'rgb' | 'hex' | 'hm-color' | 'none';

/** Tab identifiers inside the light widget. */
export type LightTab = 'power' | 'brightness' | 'color' | 'temperature' | 'effects';

export interface LightEffect {
    /** Display name shown in the effects list */
    label: string;
    /** Value written to effectDp on selection (parsed as number or string) */
    value: string;
    /** Optional preview color (hex) for the chip */
    color?: string;
}

// ── Timer / Zeitschaltuhr widget ──────────────────────────────────────────────

export type TimerWeekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type TimerAstroEvent = 'sunrise' | 'sunset' | 'dawn' | 'dusk' | 'solarNoon';

/** A moment of a day: a clock time or a sun event with offset (start / end of a daily range, #1117). */
export type TimerDayPoint =
    | { kind: 'time'; hour: number; minute: number }
    | { kind: 'astro'; event: TimerAstroEvent; offsetMin: number };

export type TimerTrigger =
    | { kind: 'time'; hour: number; minute: number }
    | { kind: 'astro'; event: TimerAstroEvent; offsetMin: number }
    | { kind: 'once'; iso: string } // YYYY-MM-DDTHH:mm — fires once at this moment
    | { kind: 'range'; fromIso: string; toIso: string } // fires once at fromIso, once at toIso
    // Every day (weekdays of the start) from `from` to the next `to` — the same or the next day,
    // e.g. sunset → sunrise (#1117). Start writes the value, end the opposite, as a range.
    | { kind: 'dailyRange'; from: TimerDayPoint; to: TimerDayPoint };

/**
 * Filter that restricts on which days the trigger may fire.
 * - all-days:       no restriction (default)
 * - no-special:     skip days listed in holidaysDp / vacationDp
 * - only-holidays:  fire ONLY on days listed in holidaysDp
 * - only-vacation:  fire ONLY on days listed in vacationDp
 * - blocked:        skip if current time is within blockFromMin..blockToMin
 */
export type TimerFilter = 'all-days' | 'no-special' | 'only-holidays' | 'only-vacation' | 'blocked';

export interface TimerEvent {
    id: string;
    enabled: boolean;
    label?: string;
    weekdays: TimerWeekday[]; // empty array = never fires
    trigger: TimerTrigger;
    filter: TimerFilter;
    blockFromMin?: number; // filter='blocked': start of blocked window (minutes since 00:00)
    blockToMin?: number; // filter='blocked': end of blocked window
    value?: string; // per-event override — only honored when allowEventValue is on
    valueId?: string; // id of the chosen eventValues entry (#1135), needed when several entries share a value; the entry then decides what is written
    announce?: string; // text or sound file announced when the event fires ([[id]] = a value); only with allowEventAnnounce (#918)
    announceClients?: string[]; // devices that announce it — set to the device that saved the event; ignored with announceTarget 'all'
    /**
     * Only switch when these hold at the moment of the event (#1107) — same clauses as
     * the widget conditions, checked by the adapter. Not met = the event is left out.
     * Only honored when allowEventConditions is on. The end of a range has no own
     * condition: it is left out exactly when its start was.
     */
    conditions?: TimerEventConditions;
}

/** Own values of a further timer target (#1135) — see TimerWidgetOptions.extraTargetValues. */
export interface TimerExtraTargetValue {
    on?: string; // written when targetDp gets its "on" value (any value that is not "off"); unset = the same value as targetDp
    off?: string; // written when targetDp gets offValue, false, 0 or empty (also the end of a range); unset = the same value as targetDp
}

/** One value an event may write (#1110) — see TimerWidgetOptions.eventValues. */
export interface TimerEventValueOption {
    id?: string; // stable id the event keeps in valueId; needed when two entries share a value, e.g. true + 10 and true + 60 (#1135)
    value: string; // written as the widget value: true/false, number or text
    extraValues?: string[]; // own value per extraTargetDps index (#1135); empty or missing = the on/off value of that target (extraTargetValues)
    label?: string; // shown instead of the raw value
    icon?: string; // icon on the button and in the event list
    color?: string; // colour of the button and the badge
}

/** Conditions of a timer event (#1107): clauses with AND / OR and brackets as in ClauseList. */
export interface TimerEventConditions {
    /** The clauses, as in the widget conditions; a datapoint without a value fails its clause. */
    clauses: ConditionClause[];
    logic?: 'AND' | 'OR'; // fallback join of clauses without their own `join`, default AND
    catchUp?: 'minutes' | 'until'; // not met at the moment: the event waits and switches as soon as the condition holds — for catchUpMinutes or until catchUpUntil, never past the timer's next write or the end of a range; unset = no catching up
    catchUpMinutes?: number; // catchUp 'minutes': how long the event waits, 1–1440, default 60
    catchUpUntil?: string; // catchUp 'until': "HH:mm", the first such moment after the event (01:00 after a sunset = that night)
    follow?: boolean; // range only: during the range the target follows the condition — end value when it stops holding, start value when it holds again; the range end only switches back what is still on
    followBack?: boolean; // follow only: false = never switches back — the event writes its value every time the condition becomes true during the range, and nothing when it stops holding or at the range end (#1134); default true
    followOffMin?: number; // follow only: minutes the target stays on after the condition stopped holding, cancelled when it holds again (#1117); unset/0 = at once
}

/**
 * Widget-level options. The target datapoint and value to write are configured
 * by the admin in the widget edit panel; the dashboard user only edits the
 * schedule (events) via the on-widget modal.
 *
 * Persisted in WidgetConfig.options and mirrored to aura.0.timers.<widgetId>.config
 * for the backend scheduler.
 */
export interface TimerWidgetOptions {
    enabled?: boolean;
    events?: TimerEvent[];
    targetDp?: string; // datapoint written when an event fires (admin-set)
    value?: string; // value written (parsed to bool/number/string)
    allowEventValue?: boolean; // when true, frontend modal shows per-event value field (overrides widget value)
    /**
     * Values offered per event instead of the automatic choice (#1110): value = what is
     * written, label/icon/color = how the event popup and the list show it. Empty =
     * automatic from the target datapoint (on/off, its common.states or a number field).
     */
    eventValues?: TimerEventValueOption[];
    eventValueFree?: boolean; // with eventValues: free input besides the list; off = only listed values, the adapter ignores others
    allowEventAnnounce?: boolean; // event popup offers an announcement per event; a timer may then run without targetDp (#918)
    allowEventConditions?: boolean; // event popup offers conditions per event, the adapter checks them (#1107)
    announceTarget?: 'device' | 'all'; // device (default) = where the event was saved, all = every device
    announceOutputs?: { dp: string; volume?: number }[]; // the text also goes into these DPs (Alexa Commands.speak, sayit.0.tts.text, Sonos tts), volume → "80;Text"
    announceNoDevices?: boolean; // only announceOutputs speak, no Aura device
    holidaysDp?: string; // optional DP — JSON array of days "YYYY-MM-DD" / ranges "A/B" or {from,to}, or boolean (true = today)
    vacationDp?: string; // optional DP — same format as holidaysDp, for vacation days
    holidaysValue?: string; // optional — written once when holidaysDp marks today; regular events pause meanwhile
    vacationValue?: string; // optional — written once when vacationDp marks today; regular events pause meanwhile
    reapplyOnStart?: boolean; // adapter writes the value the schedule wants right now on start; anytime via DP timers.<id>.reapply = true (#872)
    showTargetState?: boolean; // live value of the target DP(s) in the header, a hand when set by hand since the last switching (#1073); default true
    showLastRun?: boolean; // status line shows the scheduler's last write (DP timers.<id>.lastRun) and marks that event (#1073); default true
    showNextRun?: boolean; // status line shows the next planned write (DP timers.<id>.nextRun) and marks that event (#1073); default true
    showSpecialDaysButton?: boolean; // calendar button opening the frontend holiday / vacation editor (#785); default true
    holidaysEditable?: boolean; // holidaysDp list editable from that popup; default true, a boolean DP is never overwritten
    vacationEditable?: boolean; // vacationDp list editable from that popup; default true, a boolean DP is never overwritten
    stateBaseId?: string; // the timers.<widgetId> base path used by the backend scheduler
    /** Popup view / device card only (#778): events and master switch per device, keyed by the resolved target DPs joined with "|". A device without an entry uses events/enabled of the template. */
    timerInstances?: Record<string, { events: TimerEvent[]; enabled: boolean }>;
}

// ── Countdown widget (#675) ───────────────────────────────────────────────────

/** Where the remaining time comes from. */
export type CountdownSource = 'aura' | 'datapoint';
/** What a foreign remaining-time datapoint holds. */
export type CountdownDpKind = 'remaining-ms' | 'remaining-s' | 'end-ts';
/** A trigger the Ansagen widget offers by name instead of a datapoint id (#918). */
export interface AnnouncementTriggerDef {
    dp: string; // datapoint the announcement rule watches
    name: string; // name shown in the widget, e.g. "Haustürklingel"; empty = the datapoint id
}

/** Where the countdown's end announcement speaks (#918). */
export type CountdownAnnounceTarget = 'starter' | 'all' | 'clients';
/** Digit format of the remaining time. */
export type CountdownFormat = 'auto' | 'hms' | 'ms' | 'hm';

/**
 * Options of the Countdown widget. With source 'aura' the adapter runs the
 * countdown (lib/countdowns.js) and the widget only sends commands; with
 * 'datapoint' the widget displays a foreign datapoint (e.g. mytime's `end`).
 */
export interface CountdownWidgetOptions {
    source?: CountdownSource; // aura = the adapter runs the countdown (default); datapoint = show a foreign remaining-time datapoint
    dpKind?: CountdownDpKind; // source=datapoint: remaining-ms, remaining-s or end-ts (epoch ms or s)
    durationSec?: number; // default duration in seconds — the value Start counts down from
    stepSec?: number; // seconds the + and − buttons add or remove
    presets?: number[]; // preset durations in seconds, shown as chips
    targetDp?: string; // datapoint written when the countdown ends
    valueOnEnd?: string; // value written to targetDp at the end, parsed to boolean / number / text; default "false", empty string = write nothing
    valueOnStart?: string; // value written to targetDp at start; default "true" ("on for N minutes"), empty string = write nothing
    stopWritesEnd?: boolean; // Stop also writes valueOnEnd (default: on as long as valueOnStart is not empty)
    publishRemaining?: boolean; // adapter writes remainingMs once per second while running, for scripts
    triggerDp?: string; // watched datapoint: switching to triggerValue starts the countdown in the adapter (usually = targetDp, #796)
    triggerValue?: string; // value whose arrival starts the countdown, compared as boolean / number / text; default "true"
    triggerStopOnRevert?: boolean; // trigger leaves triggerValue while running → back to idle without writing valueOnEnd
    triggerRestart?: boolean; // triggerValue arrives again while running → the time starts over (motion sensor); default: keep running
    announceText?: string; // text or sound file announced when the countdown ends ({{title}}, [[id]]); empty = no announcement (#918)
    announceTarget?: CountdownAnnounceTarget; // where it is announced: starter = the device that started it (default), all, clients = announceClients
    announceClients?: string[]; // client ids for announceTarget clients; empty = every device
    announceVolume?: number; // 0..100; empty = the device's speech.volume
    announceInterrupt?: boolean; // stop a running announcement and drop the queue first
    format?: CountdownFormat; // auto (mm:ss below one hour), hms, ms or hm
    showDays?: boolean; // show days as their own field from 24 h on
    digitSize?: number; // font size of the digits in px, 0 = fit the widget width
    showProgress?: boolean; // progress bar under the digits
    showControls?: boolean; // Start / Pause / Stop buttons
    showStep?: boolean; // + and − buttons
    showPresets?: boolean; // preset chips
    endedText?: string; // text shown instead of 00:00 once the countdown has ended
    stateBaseId?: string; // the countdowns.<key> base path used by the adapter
}

/** Quick-select button of the shutter widget (`positionPresets`). */
export interface ShutterPreset {
    pos?: number; // target position in percent, read like the widget's display (showClosedPercent on = percent closed); empty = position untouched, only the slats move (needs tilt)
    label?: string; // button text; empty = the percentage
    tilt?: number; // slat angle in percent (0 = closed, 100 = open), only with tiltDp; empty = slats untouched
}

// ── Custom-Grid layout ────────────────────────────────────────────────────────

export type CustomCellType =
    | 'empty'
    | 'title'
    | 'value'
    | 'unit'
    | 'text'
    | 'dp'
    | 'field'
    | 'image'
    | 'component'
    // Interactive cell types (Universal Widget)
    | 'switch'
    | 'slider'
    | 'button'
    | 'icon'
    | 'state-icon'
    | 'datepicker'
    | 'stepper'
    | 'input'
    | 'progress'
    | 'state-text'
    | 'select'
    | 'lastchange'
    // Embedded chart (#838)
    | 'widget';
export type CustomCellAlign = 'left' | 'center' | 'right';
export type CustomCellValign = 'top' | 'middle' | 'bottom' | 'baseline';

export interface CustomCell {
    type: CustomCellType;
    text?: string; // 'text' / 'button' type: static text content / button label
    dpId?: string; // 'dp' / 'switch' / 'slider' / 'button' / 'state-icon' type: ioBroker datapoint ID
    fieldKey?: string; // 'field' type: key into widget-supplied extraFields map
    componentKey?: string; // 'component' type: key into widget-supplied extraComponents map
    prefix?: string; // 'value' / 'dp' type, and the circleValueDp of a 'select' cell: text prepended to value
    suffix?: string; // 'value' / 'dp' type, and the circleValueDp of a 'select' cell: text appended to value
    decimals?: number; // 'value' / 'dp' type, and the circleValueDp of a 'select' cell: decimal places override (undefined = use global)
    numberFormat?: NumberFormat; // 'value' / 'dp' type: thousands separator override (undefined = use global)
    valueFactor?: number; // 'dp' / 'progress' type: display-only multiplier (default 1)
    valueOffset?: number; // 'dp' / 'progress' type: display-only additive offset (default 0)
    valueTransform?: string; // 'dp' / 'progress' type: selected transform preset id (editor only; disambiguates presets sharing factor/offset)
    valueTimeFormat?: string; // 'dp' type: render the value as time/date (see TIME_DISPLAY_PRESETS); undefined = plain value
    valueTimePattern?: string; // 'dp' type: token pattern, only used when valueTimeFormat is 'custom'
    valueAutoUnit?: boolean; // 'dp' type: treat the suffix as unit and move value + unit along its prefix ladder (" Wh" → 850 Wh / 1.25 kWh / 3.4 MWh; also W, VA, V, A, Hz, g, m, l, B, bit/s)
    valueAutoUnitDecimals?: number; // 'dp' type, with valueAutoUnit: decimal places above the smallest unit of the ladder (kWh, MWh …); undefined = `decimals`
    fontSize?: number; // px; undefined = auto. 'icon' / 'state-icon' cells: icon size in px (default 28)
    lineHeight?: number; // text line height as a multiple of the font size (e.g. 1); undefined = 1.3 plus a small descender reserve below. A set value drops that reserve, so a large value fits a flat cell (#933)
    bold?: boolean;
    italic?: boolean;
    color?: string; // CSS color; '' / undefined = theme default
    bg?: string; // cell background (CSS color, may carry alpha, e.g. #00000080); '' / undefined = none. A matched condition's bg replaces it
    bgMode?: 'cell' | 'content'; // where `bg` sits: 'cell' fills the whole grid cell (default), 'content' hugs the text as a label (title/value/unit/text/field/dp/state-text/lastchange cells; others always fill the cell)
    conditions?: CellConditionRule[]; // per-cell conditional formatting (Universal Widget) — reacts to the cell's own or a foreign DP value
    align?: CustomCellAlign; // default: 'center' (input cells: the field itself is left-aligned)
    valign?: CustomCellValign; // default: 'middle'. 'baseline' sits at the bottom like 'bottom' but lines the text baseline up with every other 'baseline' cell of the same grid row (e.g. a 40 px value next to an 18 px unit); text cells only (title/value/unit/text/field/dp/state-text/lastchange), other cells and vertical text treat it as 'bottom'. The cell then hugs its content, so a cell-wide bg only covers the content
    allowOverflow?: boolean; // allow text to overflow into adjacent cells
    wrap?: boolean; // wrap long text onto multiple lines instead of ellipsis (default false)
    textDirection?: 'horizontal' | 'vertical-cw' | 'vertical-ccw' | 'stacked'; // text cells (title/value/unit/text/field/dp/state-text/lastchange): 'vertical-cw' turned 90° clockwise (reads top to bottom), 'vertical-ccw' 90° counter-clockwise (reads bottom to top), 'stacked' upright letters one below the other; default 'horizontal'. Vertical text needs cell height (rowSpan or a taller row); align/valign stay physical (left/right, top/bottom of the cell)
    colSpan?: number; // 'component' type: how many grid columns to span (1..cols)
    rowSpan?: number; // analog colSpan, vertical
    imageUrl?: string; // 'image' type: static URL or base64 data URI (fallback when dpId is empty)
    objectFit?: 'contain' | 'cover' | 'fill'; // 'image' type: CSS object-fit
    imageWidth?: number; // 'image' type: explicit width in px (undefined = fill cell width)
    imageHeight?: number; // 'image' type: explicit height in px (undefined = fill cell height)
    // NOTE: 'image' cells also reuse `dpId` — when set, the image source is read from that datapoint's value (URL / path / base64), like the standalone Image widget.
    // 'slider' type
    min?: number; // 'slider' cell: lower end; 'select' cell in circle display: lowest value the − entry steps to (unset = no limit)
    max?: number; // 'slider' cell: upper end; 'select' cell in circle display: highest value the + entry steps to (unset = no limit)
    step?: number; // 'slider' cell: step width
    barStyle?: boolean;
    barSize?: number;
    orientation?: 'horizontal' | 'vertical';
    valuePosition?: 'none' | 'left' | 'right' | 'top' | 'bottom'; // 'slider' cell: where to render the current DP value (default 'none')
    showScale?: boolean; // 'slider' cell: step scale with numbers along the track
    scaleLabelEvery?: number; // 'slider' cell: label every n-th step (unset = as many as fit)
    scaleTicks?: boolean; // 'slider' cell: draw the scale's marks (default true)
    // 'button' type
    sendValue?: string; // payload sent to dpId on click (parsed as bool/number/string)
    // 'icon' / 'state-icon' type
    iconName?: string; // Lucide icon name
    trueIcon?: string; // 'state-icon' / 'switch' (icon mode): Lucide icon for truthy value
    falseIcon?: string; // 'state-icon' / 'switch' (icon mode): Lucide icon for falsy value
    trueColor?: string; // 'state-icon' / 'switch' (icon mode): color for truthy value
    falseColor?: string; // 'state-icon' / 'switch' (icon mode): color for falsy value
    // active-state detection for 'state-icon' (issue #467), 'switch' and 'state-text' (issue #567)
    stateMode?: 'boolean' | 'condition'; // default 'boolean' (truthy coercion: true/1/'true'/'1'/'on'); 'condition' uses operator + value
    stateOperator?: ConditionOperator; // 'condition' mode: comparison against stateValue
    stateValue?: string; // 'condition' mode: comparison value (parsed numerically where needed)
    // 'switch' type
    statusDpId?: string; // 'switch' / 'slider' cell: read-back DP — state, label, colours and slider position come from here while clicks/drags still write to dpId (split command/status devices, issues #567, #866)
    controlMode?: 'toggle' | 'checkbox' | 'icon' | 'button' | 'image'; // 'switch' cell: visual control style — 'toggle' slide switch (default), 'checkbox' tick box, 'icon' clickable icon, 'button' labelled button, 'image' clickable image (trueImage/falseImage)
    trueImage?: string; // 'switch' cell (image mode): image for the ON state — URL, aura-file: path, adapter path or data: URI
    falseImage?: string; // 'switch' cell (image mode): image for the OFF state (empty = trueImage)
    buttonTextColor?: string; // 'switch' cell (button mode): label text color (default #fff)
    buttonTrueColor?: string; // 'switch' cell (button mode): background for truthy value (falls back to color)
    buttonFalseColor?: string; // 'switch' cell (button mode): background for falsy value (falls back to color)
    buttonTrueTextColor?: string; // 'switch' cell (button mode): label color for truthy value (falls back to buttonTextColor)
    buttonFalseTextColor?: string; // 'switch' cell (button mode): label color for falsy value (falls back to buttonTextColor)
    buttonSize?: number; // 'switch' cell (button mode): padding scale in px (default 8)
    buttonWidth?: 'auto' | 'full' | 'uniform'; // 'switch' cell (button mode): 'auto' fits text, 'full' fills cell, 'uniform' matches widest sibling button (default 'auto')
    momentary?: boolean; // 'switch' cell: Taster-Modus — write trueValue on press, falseValue after delay
    momentaryDelay?: number; // 'switch' cell: ms before writing falseValue (default 500)
    confirmAction?: boolean; // 'switch' / 'input' / 'select' cell: require confirmation before writing
    confirmText?: string; // 'switch' / 'input' / 'select' cell: optional prompt text in confirmation overlay
    trueValue?: string; // 'switch' cell: payload written when switching ON  (parsed as bool/number/string; default true)
    falseValue?: string; // 'switch' cell: payload written when switching OFF (parsed as bool/number/string; default false)
    // 'datepicker' type
    dateFormat?: string; // DateOutputFormat string: how to encode the picked date when writing to dpId
    datePattern?: string; // token pattern used when dateFormat === 'custom' (e.g. 'MM.yyyy')
    dateInput?: 'picker' | 'custom'; // 'datepicker' cell: native pickers (default) or a free-text pattern field
    dateInputPattern?: string; // token pattern typed into the field when dateInput === 'custom'
    showTime?: boolean; // show time-of-day picker alongside date input
    timeOnly?: boolean; // hide date input, only edit/write time-of-day
    // 'input' type
    inputMode?: 'text' | 'number'; // 'input' cell: which native input variant (default 'text')
    multiline?: boolean; // 'input' cell: render a multi-line textarea instead of a single-line input
    submitMode?: 'submit' | 'live'; // 'input' cell: write on Enter/Send/blur ('submit', default) or on every keystroke ('live')
    showSubmit?: boolean; // 'input' cell: show the Send button in submit mode (default true)
    clearAfterSubmit?: boolean; // 'input' cell: command field — clear the field after sending and never show the DP value
    inputUnit?: string; // 'input' cell: unit rendered right of the field (issue #622); empty = none. Named apart from the 'unit' cell type, which prints the widget's own unit.
    // 'progress' type
    showValue?: boolean; // 'progress' cell: print the current value (in the bar or beside it, see valuePlacement)
    valuePlacement?: 'inside' | 'outside'; // 'progress' cell: value over the bar ('inside', default) or beside it, leaving the bar the rest of the cell ('outside')
    trackColor?: string; // 'progress' cell: colour of the unfilled part of the bar (default: the fill colour at 20 % over the background); the fill itself is `color`
    valueFilledColor?: string; // 'progress' cell: text colour of the value where it lies over the filled part (inside placement; default white). Setting this or valueEmptyColor replaces the single blended text colour
    valueEmptyColor?: string; // 'progress' cell: text colour of the value where it lies over the unfilled part (inside placement; default the theme text colour)
    // 'state-text' type — reuses trueColor/falseColor + color/text styling
    trueText?: string; // 'state-text' cell / 'switch' cell (button mode): label rendered for truthy value
    falseText?: string; // 'state-text' cell / 'switch' cell (button mode): label rendered for falsy value
    // 'select' type — dropdown that maps DP values to labels (mini enum widget per cell)
    // Everything the standalone Auswahlfeld widget can do, including the JSON
    // source and the rich render modes (issue #615).
    /** 'select' cell: selectable value/label pairs (entriesSource 'manual'). */
    entries?: {
        value: string;
        label: string;
        color?: string;
        icon?: string; // Lucide/Iconify ID
        image?: string; // image URL or aura-file: path (render === 'image')
        render?: 'text' | 'image' | 'html' | 'icon'; // default: text (html when the label is markup)
        size?: number; // px size for image/icon entries
    }[]; // 'select' cell: selectable value/label pairs (entriesSource 'manual')
    entriesSource?: 'manual' | 'json'; // 'select' cell: where the entries come from (default 'manual')
    entriesDp?: string; // 'select' cell: datapoint holding the JSON list (entriesSource 'json'), may carry a ?path
    entriesValueKey?: string; // 'select' cell: field name overrides for the JSON rows (empty = auto-detect)
    entriesLabelKey?: string; // 'select' cell: JSON field holding the label (empty = auto-detect)
    entriesColorKey?: string; // 'select' cell: JSON field holding the colour (empty = auto-detect)
    entriesIconKey?: string; // 'select' cell: JSON field holding the icon ID (empty = auto-detect)
    entriesImageKey?: string; // 'select' cell: JSON field holding the image URL (empty = auto-detect)
    showSelectedLabel?: boolean; // 'select' cell: render current label next to dropdown
    hideSelect?: boolean; // 'select' cell: hide dropdown and render entries as a button group
    selectDisplay?: 'dropdown' | 'circle'; // 'select' cell: 'dropdown' (default) or 'circle' — a round button with the current entry that fans every entry out as a circle menu, like the Auswahlfeld's circle layout (#838); hideSelect and showSelectedLabel are ignored then
    circleStep?: number; // 'select' cell in circle display: adds − / + entries that step a numeric datapoint by this amount (within min/max); unset = only the entries
    circleDirection?: 'auto' | 'full' | 'top' | 'right' | 'bottom' | 'left'; // 'select' cell in circle display: where the menu fans out — 'auto' full circle when it fits, else the half with the most room (default)
    circleItemSize?: number; // 'select' cell in circle display: diameter of the entries in px (default 48)
    circleKeepOpen?: boolean; // 'select' cell in circle display: stay open after an entry was picked (− / + always keep it open)
    circlePrimary?: 'entry' | 'dp'; // 'select' cell in circle display: what the button shows large — 'entry' the value of the select's own datapoint, i.e. the matching entry (default), 'dp' the value of circleValueDp (e.g. the measured temperature while the select writes the setpoint) with the entry small below (#864)
    circleValueDp?: string; // 'select' cell in circle display with circlePrimary 'dp': datapoint shown large in the button, formatted with the cell's decimals / prefix / suffix (#864)
    entryDisplay?: 'icon' | 'icon-text' | 'text'; // 'select' cell: how the current entry is shown (default 'text')
    // last-change display (for value-bearing cells)
    showLastChange?: boolean; // show lc timestamp below the cell content
    lastChangeFormat?: 'relative' | 'time' | 'datetime'; // timestamp format (default 'relative')
    lastChangeSource?: 'lastChange' | 'lastUpdate'; // which timestamp the last-change line and the lastchange cell show: 'lastChange' = when the value last changed (lc, default), 'lastUpdate' = when the datapoint was last written, even with the same value (ts)
    // click action on display cells (issue #729) — see CLICKABLE_CELL_TYPES in CustomGridView
    // 'widget' type — a mirror of a chart widget drawn inside the cell (#838)
    embedWidgetId?: string; // 'widget' cell: id of the chart widget shown (type chart, echart or echartsPreset; any tab or layout); its settings stay on that widget
    chartSource?: 'widget' | 'own'; // 'widget' cell: 'widget' mirrors the chart widget in embedWidgetId (default), 'own' draws the history of a datapoint of this widget with the chart* settings below (#1098)
    chartDp?: string; // 'widget' cell with chartSource 'own': datapoint whose history is drawn; unset = the widget's main datapoint. Needs a history adapter (history, influxdb, sql) recording it
    chartRange?: '1h' | '6h' | '24h' | '7d' | '30d'; // 'widget' cell with chartSource 'own': time span shown, rolling up to now (default '24h')
    chartStyle?: 'line' | 'area'; // 'widget' cell with chartSource 'own': plain line or line with a filled area below (default 'area')
    chartColor?: string; // 'widget' cell with chartSource 'own': line colour, any CSS colour; unset = accent colour
    chartYAxis?: boolean; // 'widget' cell with chartSource 'own': show the value axis on the left (default false)
    chartXAxis?: boolean; // 'widget' cell with chartSource 'own': show the time axis below (default false)
    chartGrid?: boolean; // 'widget' cell with chartSource 'own': horizontal helper lines at the value ticks (default false)
    /** Display cells only (text, value, dp, image, icon, …): what a click on this cell does — same actions as a widget click (popup view, link to tab, …). Unset = the cell is not clickable and a click reaches the widget's own action. */
    clickAction?: ClickAction;
    /** Popup settings for the cell's clickAction; each field unset = inherit popup view / global setting. */
    popup?: CellPopupOptions;
}

/** Corner of a popup where the seconds until its auto-close run down; 'off' = explicitly none. */
export type PopupCountdownPosition = 'off' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** Per-cell popup settings of a Universal-Widget cell (issue #729). */
export interface CellPopupOptions {
    title?: string; // popup heading; empty = widget title
    hideTitle?: boolean; // hide the popup's title bar
    width?: number; // popup width in px; unset = view/global
    height?: number; // popup height in px; unset = view/global
    fullscreen?: boolean; // popup covers the whole screen; width/height are ignored
    hideClose?: boolean; // hide the close X; the popup then closes by backdrop tap (not in fullscreen), Escape, auto-close or its trigger
    autoCloseSec?: number; // 0 = never close automatically, >0 = seconds; unset = view/global
    autoCloseCountdown?: PopupCountdownPosition; // corner where the seconds until auto-close run down; 'off' = none; unset = view/global
    transparency?: number; // popup transparency in % (0 = opaque)
    backdropDim?: number; // backdrop dim in % (0 = clear)
    background?: string; // popup surface colour (any CSS colour)
    padding?: number; // inner padding in px (0…40)
    /** Popup background image; unset = view/global. */
    backgroundImage?: BackgroundImage;
}

/**
 * Background image of a widget card or a popup (issue #442). Painted above the
 * background colour and below the content, so the colour still shows through
 * transparent image areas and while the image loads.
 */
export interface BackgroundImage {
    src: string; // image URL, aura-file: path, adapter path (/vis.0/…) or data: URI — same sources as the image widget; or a CSS colour (red, #e66465, rgba(…)) or gradient (linear-/radial-/conic-gradient(…)) painted instead of an image
    dp?: string; // datapoint whose value supplies the image (URL, path, Base64, colour or gradient); wins over src while it holds a value, src stays the fallback
    fit?: BackgroundImageFit; // cover = fill and crop (default), contain = whole image, stretch = distort to fill, repeat = tile at natural size
    position?: BackgroundImagePosition; // which part stays visible when the image is cropped (default center)
    dim?: number; // darken the image in % (0…90) so text on it stays legible; default 0
}
export type BackgroundImageFit = 'cover' | 'contain' | 'stretch' | 'repeat';
export type BackgroundImagePosition =
    | 'center'
    | 'top'
    | 'bottom'
    | 'left'
    | 'right'
    | 'top left'
    | 'top right'
    | 'bottom left'
    | 'bottom right';

/** Legacy: 9-element array, row-major (index = row*3 + col). Kept as alias for compat. */
export type CustomGrid = CustomCell[];

/** New custom-grid format with variable dimensions. */
export interface CustomGridDef {
    cols: number; // >= 1
    rows: number; // >= 1
    cells: CustomCell[]; // length = cols*rows, row-major (index = row*cols + col)
    /** Optional per-column CSS grid-template-columns track sizes (e.g. 'auto', '1fr', '60px'). Length must equal cols. */
    colSizes?: string[];
    /** Optional per-row CSS grid-template-rows track sizes (e.g. 'auto', '1fr', '0.25fr', '40px'). Length must equal rows. 'Nfr' = share of the widget height (1fr / 0.25fr / 1fr gives a thin separator row), 'auto' = as tall as the content. */
    rowSizes?: string[];
    /** Background of the whole grid — any CSS background (colour, gradient, var(...)). The card layouts' coloured face when a grid was built from one (#768); unset = none. */
    bg?: string;
    /** Colour of a 2px frame around the whole grid, rounded like the widget — the card layouts' outline (#768); unset = no frame. */
    borderColor?: string;
    vLines?: boolean; // thin vertical line between neighbouring columns, drawn in the gap and not through a cell spanning both (#793)
    hLines?: boolean; // thin horizontal line between neighbouring rows, drawn in the gap and not through a cell spanning both (#793)
    lineColor?: string; // colour of the vLines/hLines, any CSS colour; unset = muted text colour (--text-secondary at 35 %), visible in borderless themes too
    lineWidth?: number; // thickness of the vLines/hLines in px, 1..10, default 1; above 2 px the gap between the cells widens to the line width
}

export interface ioBrokerState {
    val: boolean | number | string | null;
    ack: boolean;
    ts: number;
    lc: number;
    from?: string;
    q?: number;
}

export interface WidgetProps {
    config: WidgetConfig;
    editMode: boolean;
    onConfigChange: (config: WidgetConfig) => void;
    /**
     * Widgets without a single ioBroker datapoint (e.g. CalendarWidget fetching
     * iCal feeds) can report their own last-update timestamp here so that the
     * generic "Letzte Änderung anzeigen" overlay in WidgetFrame can render it.
     */
    onLastChange?: (ts: number) => void;
    /**
     * Widgets whose body is a cross-document iframe report `true` here. Clicks
     * inside such a frame never enter the host document's event path, so the
     * widget's click action would be unreachable — WidgetFrame answers this by
     * rendering a small host-side action button over the widget. (issue #527)
     */
    onNeedsActionButton?: (needs: boolean) => void;
}

export interface ioBrokerObject {
    _id: string;
    type: 'state' | 'channel' | 'device' | 'folder' | 'adapter' | 'instance' | 'enum' | 'script';
    common: {
        name: string | Record<string, string>;
        type?: 'boolean' | 'number' | 'string' | 'mixed';
        role?: string;
        unit?: string;
        min?: number;
        max?: number;
        step?: number;
        read?: boolean;
        write?: boolean;
        enabled?: boolean; // instance: whether the adapter instance is enabled
        members?: string[]; // enum.rooms / enum.functions member IDs
        custom?: Record<string, { enabled?: boolean } | null>;
        // Value→text map for multi-state DPs. ioBroker allows several shapes:
        //   { "0": "closed", … } · ["closed", …] · "0:closed;1:tilted;2:open"
        states?: Record<string, string> | string[] | string;
    };
    /** Adapter-specific fields (device model/manufacturer, etc.). Shape varies per adapter. */
    native?: Record<string, unknown>;
}

export interface ObjectViewResult {
    rows: { id: string; value: ioBrokerObject }[];
}

// ── Widget click action ───────────────────────────────────────────────────────

export type ClickAction =
    | { kind: 'none' }
    | { kind: 'popup-dimmer' }
    | { kind: 'popup-thermostat'; setpointDp?: string; modeDp?: string }
    | { kind: 'popup-switch' }
    | { kind: 'popup-shutter' }
    | { kind: 'popup-mediaplayer' }
    | { kind: 'popup-image'; url?: string; dp?: string; fit?: 'contain' | 'cover' }
    | {
          kind: 'popup-iframe';
          url: string; // Page address; may hold {dp} (own/row datapoint value) and {adapter.0.id} placeholders (#1006)
          sandbox?: boolean;
          sandboxPreset?: 'off' | 'minimal' | 'standard' | 'extended' | 'full' | 'custom';
          sandboxCustom?: string;
      }
    | { kind: 'popup-json'; json?: string; dp?: string }
    | { kind: 'popup-html'; html?: string; dp?: string }
    | { kind: 'popup-widget'; widgetId?: string }
    | { kind: 'link-tab'; layoutId: string; tabId: string; sectionId?: string }
    | {
          kind: 'link-external';
          url: string; // Target address; may hold {dp} (own/row datapoint value) and {adapter.0.id} placeholders (#1006)
          newTab?: boolean;
      }
    | { kind: 'link-widget'; layoutId: string; tabId: string; widgetId: string; sectionId?: string }
    | { kind: 'popup-view'; viewId: string; dp?: string }
    /**
     * Lists every datapoint that sits under the same parent / channel / device as
     * the clicked one. `dp` overrides the source datapoint (default: the widget's
     * own, or the clicked list row's).
     */
    | { kind: 'popup-dps'; scope?: 'parent' | 'channel' | 'device'; dp?: string; relevantOnly?: boolean };

// options.clickAction?: ClickAction
// options.popupTitle?: string      – override header title in popup
// options.popupHideTitle?: boolean  – hide the title bar entirely
// options.popupHideClose?: boolean  – hide the close X (backdrop tap, Escape, auto-close or the trigger still close it)
// options.popupFullscreen?: boolean – popup covers the whole screen (no margin/corners); width/height are ignored;
//   a lone widget without content height (iframe, camera, chart …) then fills it edge to edge
// options.popupShowHistory?: boolean – show history icon in popup header
// options.popupAutoCloseSec?: number – per-click-action auto-close override (0 = off, >0 = seconds; undefined = inherit view/global)
// options.popupAutoCloseCountdown?: PopupCountdownPosition – per-click-action countdown corner for the auto-close ('off' = none; undefined = inherit view/global)
// options.popupTransparency?: number – per-click-action popup transparency in % (0 = opaque; undefined = inherit view/global)
// options.popupBackdropDim?: number – per-click-action backdrop dim in % (0 = clear; undefined = inherit view/global)
// options.popupBackground?: string – per-click-action popup surface colour (any CSS colour; undefined = inherit view/global/theme)
// options.popupBackgroundImage?: BackgroundImage – per-click-action popup background image (undefined = inherit view/global)
// options.popupPadding?: number – per-click-action inner padding in px (0…40; undefined = inherit view/global)

// ── Messages (issue #429) ─────────────────────────────────────────────────────
// An info / warning / error notice pushed into Aura by writing JSON — or plain
// text — to one of the `messages.send` datapoints. The adapter parses, defaults
// and archives every payload, so what reaches the frontend is already validated;
// see docs/einstellungen/meldungen.md for the wire format.

export type MessageSeverity = 'info' | 'success' | 'warning' | 'error';

export type MessagePosition =
    | 'top-left'
    | 'top-center'
    | 'top-right'
    | 'center-left'
    | 'center'
    | 'center-right'
    | 'bottom-left'
    | 'bottom-center'
    | 'bottom-right';

/**
 * How the severity colour is applied to the card.
 *   bar     accent stripe on the leading edge (default)
 *   filled  the whole card takes the colour
 *   outline the colour runs all the way around
 *   plain   no accent at all
 */
export type MessageAppearance = 'bar' | 'filled' | 'outline' | 'plain';

export type MessageAlign = 'left' | 'center' | 'right';

/** How the card prints the send time — `time` = 14:07, `datetime` = 17.08.26, 14:07. */
export type MessageTimeFormat = 'time' | 'datetime';

/** A button on the toast. Writes `value` to `dp`, then closes unless close=false. */
export interface MessageAction {
    label: string;
    dp: string;
    value: string; // always string; parsed to bool/number/string on write
    close: boolean;
}

/** Who sees the message. Absent fields mean "no restriction". */
export interface MessageTarget {
    clients?: string[]; // aura.0.clients.<id>
    layout?: string; // layout slug, id or name
    tab?: string; // tab slug, id or name
}

export interface AuraMessage {
    id: string;
    ts: number;
    severity: MessageSeverity;
    /** Confirmed by someone. Shared across clients — the counter counts !read. */
    read: boolean;
    /** Seconds until auto-close. 0 = stays open; always 0 when requireAck is set. */
    durationSec: number;
    /** No auto-close, no click-away — only the confirm button closes it. */
    requireAck: boolean;
    position: MessagePosition;
    /** 0..100. A higher value pushes past a full position and pauses the lowest one. */
    priority: number;
    /** false = deliver but keep out of the archive. */
    persist: boolean;
    title?: string;
    text?: string;
    html?: string;
    image?: string;
    icon?: string; // Lucide/Iconify id, overrides the severity icon
    /** Popup view (name or id) rendered as the body instead of text/html/image. */
    view?: string;
    /** `{{dp}}` context for that view. */
    dp?: string;
    width?: number;
    height?: number;
    transparency?: number;
    /** Where the accent colour goes. Undefined = the admin default. */
    appearance?: MessageAppearance;
    /** Replaces the severity colour for bar / fill / outline. */
    color?: string;
    /** Explicit card background; wins over what `appearance` would paint. */
    background?: string;
    /** Explicit text colour for title and body. */
    textColor?: string;
    align?: MessageAlign;
    /** Print `ts` on the card. Absent = off; the adapter resolves the admin default. */
    showTime?: boolean;
    /** Only set alongside showTime; absent falls back to `time`. */
    timeFormat?: MessageTimeFormat;
    /** Datapoint written when the message is confirmed. */
    ackDp?: string;
    ackValue?: string;
    actions?: MessageAction[];
    target?: MessageTarget;
    /** Read title and text out on the devices that show it. Absent = off; the adapter resolves the admin default. */
    speak?: boolean;
    /** Set once the message was closed on every client (ack or dismiss). */
    dismissed?: boolean;
    ackedAt?: number;
}

/**
 * What `messages.lastMessage` carries. Either a fresh message, or a close marker
 * telling every client to drop an open toast — `dismissed` is the discriminator,
 * a real message never sets it at delivery time.
 */
export type MessageBroadcast = AuraMessage | { id: string; ts: number; dismissed: true; read: boolean };

/**
 * A message as the MessageBuilder form holds it — every field a string, so an
 * empty input round-trips as "not set" rather than 0/false. Persisted (not just
 * the derived payload) wherever a message is configured in the UI, so re-opening
 * the editor shows what was entered. `draftToPayload` turns it into the JSON that
 * goes on the wire.
 */
export interface MessageDraft {
    id: string;
    severity: MessageSeverity;
    title: string;
    text: string;
    html: string;
    image: string;
    icon: string;
    view: string;
    dp: string;
    position: '' | MessagePosition;
    durationSec: string;
    requireAck: boolean;
    priority: string;
    width: string;
    height: string;
    transparency: string;
    appearance: '' | MessageAppearance;
    align: '' | MessageAlign;
    /**
     * Timestamp override. '' = take the admin default, 'off' = force it away, a
     * format = show it in exactly that shape. One control instead of a toggle plus
     * a format select, because "show it" is never asked without "in which shape".
     */
    showTime: '' | 'off' | MessageTimeFormat;
    color: string;
    background: string;
    textColor: string;
    ackDp: string;
    ackValue: string;
    persist: boolean;
    /** Read out: '' = admin default per severity, 'on' / 'off' = force it. */
    speak?: '' | 'on' | 'off';
    actions: { label: string; dp: string; value: string; close: boolean }[];
    targetClients: string;
    targetLayout: string;
    targetTab: string;
}

// ── Conditional widget styling ────────────────────────────────────────────────

// 'active'/'inactive' are the truthiness test (isActiveVal): > 0, true or a
// non-empty string. Distinct from 'true'/'false', which only match true/1 resp.
// false/0 — a dimmer at 42 is 'active' but not 'true'.
//
// 'changed' is an *event*, not a state: it is true only for the single evaluation
// that follows a new value arriving, and needs a caller that tracks which refs
// just changed (useConditionStyle). Everywhere else it stays false — see
// evaluateClause. Its purpose is `refreshWidget`, where "the datapoint moved at
// all" is the trigger and no comparison value exists (issue #537).
//
// 'unchangedFor' / 'changedWithin' ask how long ago the value last changed (state.lc),
// `value` in minutes. Timer event conditions only (#1134, utils/timerCondition.ts) —
// everywhere else they never match.
export type ConditionOperator =
    | '=='
    | '!='
    | '>'
    | '>='
    | '<'
    | '<='
    | 'true'
    | 'false'
    | 'active'
    | 'inactive'
    | 'contains'
    | 'changed'
    | 'unchangedFor'
    | 'changedWithin';

export interface ConditionClause {
    datapoint: string;
    operator: ConditionOperator;
    value: string; // always string; parsed numerically where needed; minutes for unchangedFor / changedWithin
    valueType?: 'static' | 'datapoint'; // when 'datapoint', `value` is the second DP ID
    /**
     * How this clause hangs off the one before it (issue #635). Undefined falls back
     * to the rule-wide `logic`, which is what every config written before this
     * existed relies on -- so a stored rule keeps meaning exactly what it meant.
     * Ignored on the first clause of its level. AND binds tighter than OR.
     */
    join?: 'AND' | 'OR';
    /**
     * Bracket marker. Absent = top level; 'open' starts a bracket, 'in' continues
     * the one the row above opened. A bracket hangs off the outer level with the
     * `join` of its 'open' row -- so `A AND (B OR C)` is
     * [A], [B join AND bracket open], [C join OR bracket in].
     *
     * 'open' rather than a plain depth flag, because a depth flag cannot put a
     * boundary between two ADJACENT brackets: `(A OR B) AND (C OR D)` needs the
     * third row to say "a new bracket starts here", not just "I am inside one".
     *
     * Deliberately a marker on a FLAT list instead of a nested tree: every consumer
     * of `clauses` (foreign-ref collection, template resolution, export
     * anonymisation, the schema extractor) keeps working unchanged, and one nesting
     * level covers what a dashboard rule actually needs.
     */
    bracket?: 'open' | 'in';
}

export interface ConditionStyle {
    /** Colour of the pulsing ring — only read by the effect `border`. */
    ringColor?: string;
    accent?: string;
    bg?: string; // --widget-bg
    border?: string; // --widget-border
    borderWidth?: string; // --widget-border-width, e.g. '2px'
    radius?: string; // --widget-radius, e.g. '18px'
    opacity?: string; // --widget-opacity, 0…1
    textPrimary?: string;
    textSecondary?: string;
    /** Whole-card text style. Not a CSS variable — see the .aura-cond-* rules. */
    bold?: boolean;
    italic?: boolean;
}

// ── "Anzeige überschreiben" ──────────────────────────────────────────────────
// Effects that cannot be expressed as a CSS variable because they replace a value
// the widget reads out of its own config (issue #96). WidgetFrame merges them into
// the *rendered* copy of the config only — the edit dialog and every onConfigChange
// keep the raw values, exactly like the `[[dp]]` title substitution beside it.
//
// title / showTitle / icon / iconSize / showIcon need no per-widget wiring: every
// widget already reads those options (44 read `icon`, 51 read `iconSize`, all via
// getWidgetIcon). `valueText` does — a widget has to read `options.valueTextOverride`
// for it to show up, which is why widgetRegistry declares per type which slots the
// editor offers.
//
// Derived, not stored: the rules carry `elements`, and computeResult() folds the
// matching ones into this shape for applyConditionSet().
export interface ConditionSet {
    title?: string; // replaces config.title ([[dp]] tokens in it still resolve)
    showTitle?: boolean;
    icon?: string; // replaces options.icon
    iconSize?: number;
    showIcon?: boolean;
    valueText?: string; // replaces the displayed value (widgets with the 'value' slot)
    showValue?: boolean;
}

/** Which override slots a widget type actually honours — see widgetRegistry. */
export type ConditionSlot = 'icon' | 'title' | 'value';

/** The animations a rule can put on one element — see utils/condEffects. */
export type ElementEffectName =
    | 'none'
    | 'pulse'
    | 'blink'
    | 'colorBlink'
    | 'heartbeat'
    | 'glow'
    | 'highlight'
    | 'flash'
    | 'shake'
    | 'altText'
    | 'marquee'
    | 'spin'
    | 'spinCcw'
    | 'flip';

/**
 * A single element of a widget: its title, its icon, the value it prints. A rule
 * says per element what should happen to it — everything about one element lives
 * in one place, instead of splitting visibility and content from appearance.
 */
export type ConditionPart = ConditionSlot;

export interface ConditionElement {
    /**
     * `undefined` leaves the visibility alone, `true` shows the element (and opens
     * the content fields), `false` hides it. The only way to hide — there is no
     * second switch for it.
     */
    show?: boolean;
    /** Replaces the text of the title resp. the value. */
    text?: string;
    /** Icon element only. */
    icon?: string;
    iconSize?: number;
    /**
     * Appearance. Travels as a class + variable on the frame root, read by the
     * .aura-cond-* rules in index.css against the class every widget puts on its
     * title/icon/value — so it needs no wiring per widget type. `bold`/`italic`
     * and `fontSize` are meaningless on the icon and not offered there (the icon
     * has `iconSize` instead).
     */
    color?: string;
    bold?: boolean;
    italic?: boolean;
    /** Text size in px. undefined = the size the widget renders the element at. */
    fontSize?: number;
    /** Animation on this element alone. spin / spinCcw / flip turn the icon and are not offered on title or value; altText / marquee act on a text and are not offered on the icon. glow is a steady halo in the element's colour, highlight a marker behind the text, colorBlink alternates with effectColor, heartbeat beats in size, flash lights up once whenever the widget's own value changes, altText alternates with effectText, marquee scrolls a text too long for its space. */
    effect?: ElementEffectName;
    effectSpeed?: 'slow' | 'normal' | 'fast' | 'dp'; // speed of the moving effects; default normal; dp = follows effectSpeedDp
    effectSpeedDp?: string; // effectSpeed dp: datapoint whose value sets the speed ({dp} = the element's own value); 0 or below stops the effect
    effectSpeedMax?: number; // effectSpeed dp: value at which the effect runs at full speed (default 100); half of it = normal speed
    effectColor?: string; // colour of the effect: second colour of colorBlink (default red), marker of highlight and flash (default yellow)
    effectText?: string; // altText: the text shown in turn with the element's own
}

export interface WidgetCondition {
    id: string;
    label?: string;
    logic: 'AND' | 'OR'; // how to combine multiple clauses
    clauses: ConditionClause[];
    style: ConditionStyle;
    /** What the rule does to the widget's elements while it matches (issue #96). */
    elements?: Partial<Record<ConditionPart, ConditionElement>>;
    /** `border` pulses the frame alone, so the content stays readable; `glow` is a steady halo in the ring colour, `shake` jiggles the card (both widget only — a tab or section knows pulse, blink and border). */
    effect?: 'none' | 'pulse' | 'blink' | 'border' | 'glow' | 'shake';
    effectSpeed?: 'slow' | 'normal' | 'fast'; // speed of the moving effects (pulse, blink, border, shake); default normal
    // Remount the widget when the rule fires, so embedded content (iframe, camera,
    // image) re-fetches. Rules with a 'changed' clause fire on every change; all
    // others fire on the rising edge of the match (issue #537).
    refreshWidget?: boolean;
    /**
     * Send a message when the rule fires — same edge semantics as refreshWidget
     * (issue #429). Stored as the builder draft so the editor can re-open it.
     */
    notify?: MessageDraft;
    hideWidget?: boolean; // enable visibility control (see visibilityMode)
    // Polarity of the visibility control. 'hideOnMatch' (default, back-compat) hides
    // the widget when the condition is true; 'showOnMatch' shows it only when true
    // (i.e. hides while the condition is false).
    visibilityMode?: 'hideOnMatch' | 'showOnMatch';
    reflow?: boolean; // if hiding: remove from grid so other widgets slide up
    disableWidget?: boolean; // while the rule matches: grey the widget out and block every click and write (on a tab: the tab stays in the bar, greyed, and cannot be opened)
}

// ── Conditional formatting of a single element ────────────────────────────────
// One rule combines ConditionClauses (own value when `datapoint` is empty or the
// {dp} token, otherwise a foreign DP) and, when matched, overrides how ONE element
// looks. Several matching rules are merged in order, later wins per field, so
// effects stack. Same evaluateClause() operator engine as WidgetCondition.
//
// Carried by:
//   CustomCell.conditions           — a custom-grid cell (any widget in layout 'custom')
//   StaticListEntry.conditions      — one row of the static list
//   AutoListEntry.conditions        — one row of the dynamic list
//   options.rowConditions           — all rows of a list; clause DPs may use {{parent}}
//   EntrySubDp.conditions           — one datapoint of a row's second line
//
// The name CellConditionRule is kept because it is what the stored configs
// reference; ElementConditionRule is the alias the list code reads with.

/**
 * Which part of an element a rule paints. Cells have only one part and ignore it;
 * a list row has four, matching how issue #572 phrases it ("Farbe des Wertes,
 * Namens und Icons"). Default 'row' — background and hiding act on the whole row.
 */
export type ElementConditionTarget = 'row' | 'name' | 'value' | 'icon';

export interface CellConditionRule {
    id: string;
    label?: string;
    logic?: 'AND' | 'OR'; // how to combine clauses (default 'AND')
    clauses: ConditionClause[]; // empty `datapoint` = the element's own value; otherwise a foreign DP ref
    /** Which part of the element to paint. Ignored by custom-grid cells. */
    target?: ElementConditionTarget;
    // Effects applied when the rule matches (undefined = no override):
    color?: string; // text / icon color — and the fill of a progress or bar-style slider cell
    bg?: string; // element background (the whole cell / row, never the bar of a progress cell; on a cell with bgMode 'content' only its label)
    bold?: boolean;
    italic?: boolean;
    icon?: string; // icon override (icon / state-icon cells, list row icon)
    iconColor?: string; // icon colour, when it should differ from the text colour
    iconSize?: number; // icon size in px (list rows / second-line datapoints); undefined = the element's configured size
    fontSize?: number; // text size in px; undefined = the size the element is rendered at
    text?: string; // replaces the displayed text ("true" → "ONLINE")
    /** Animation on this element alone. spin / spinCcw / flip turn it and are meant for an icon (target icon, or a cell); altText / marquee act on a text (target name / value, or a cell). glow is a steady halo in the element's colour, highlight a marker behind the text, colorBlink alternates with effectColor, heartbeat beats in size, flash lights up once whenever the element's own value changes, altText alternates with effectText, marquee scrolls a text too long for its space. */
    effect?: ElementEffectName;
    effectSpeed?: 'slow' | 'normal' | 'fast' | 'dp'; // speed of the moving effects; default normal; dp = follows effectSpeedDp
    effectSpeedDp?: string; // effectSpeed dp: datapoint whose value sets the speed ({dp} = the element's own value); 0 or below stops the effect
    effectSpeedMax?: number; // effectSpeed dp: value at which the effect runs at full speed (default 100); half of it = normal speed
    effectColor?: string; // colour of the effect: second colour of colorBlink (default red), marker of highlight and flash (default yellow)
    effectText?: string; // altText: the text shown in turn with the element's own
    hide?: boolean; // blank the element (background is kept)
    disable?: boolean; // grey the element out and block its controls and clicks while the rule matches (target row / value, or a whole cell; never name or icon)
    /**
     * Send a message when the rule starts matching — once per element, so a rule on
     * a list sends one message per row that triggers (issue #605). Stored as the
     * builder draft, like the widget level's `notify`. The draft may address the
     * element with `{{dp}}` / `{{parent}}` / `{{name}}`; see utils/notifyTemplate.
     */
    notify?: MessageDraft;
}

/** The list code's name for the same rule — see the comment above. */
export type ElementConditionRule = CellConditionRule;

// ── Raumklima: weitere Werte ────────────────────────────────────────────────
// A room sensor reports far more than temperature, humidity and pressure (CO₂,
// VOC, dew point, brightness, presence …). Those three have their own options
// for historical reasons; everything else is one entry in `metrics`, so a new
// reading needs no new option. The three legacy keys are translated into the
// same shape when the widget reads them (utils/climateMetrics.ts) — the stored
// config of an existing widget is never rewritten.

/** Where a metric's number comes from. */
export type ClimateMetricSource = 'datapoint' | 'dewpoint' | 'absoluteHumidity' | 'comfort';

/** How a metric is drawn. */
export type ClimateMetricDisplay = 'value' | 'badge' | 'dot' | 'text';

/** Where a metric sits in the card. */
export type ClimateMetricSlot = 'primary' | 'secondary' | 'grid';

/** One value → one label, for readings that are really an enumeration. */
export interface ClimateValueMapEntry {
    /** The datapoint value this row matches (compared loosely: 1, '1' and true are the same row). */
    v: number | string | boolean;
    /** Text shown instead of the number. */
    label: string;
    /** Colour of the text/pill for this row; empty = the metric's colour. */
    color?: string;
}

export interface ClimateMetric {
    /** Stable key — also the React key and the chart series id. */
    id: string;
    /** 'datapoint' reads `datapoint`; every other value is computed from temperature and humidity. */
    source?: ClimateMetricSource;
    /** ioBroker datapoint, only for source 'datapoint'. */
    datapoint?: string;
    /** Caption in front of the value; empty = only icon and value. */
    label?: string;
    /** Lucide icon name, e.g. 'Wind'. Empty = no icon. */
    icon?: string;
    /** Unit appended to the value, e.g. 'ppm'. */
    unit?: string;
    /** Decimal places; unset = the widget's `decimals`. */
    decimals?: number;
    /** Colour token like everywhere else, e.g. 'var(--accent-green)'. A matching threshold wins over it. */
    color?: string;
    /** 'value' plain, 'badge' as a pill, 'dot' as a coloured point (on/off), 'text' without a unit. */
    display?: ClimateMetricDisplay;
    /** 'grid' = tile below (default), 'secondary' = right-hand column, 'primary' = big, next to the temperature. */
    slot?: ClimateMetricSlot;
    /** Font size in px at scale 1; unset = the size of the slot. */
    fontSize?: number;
    /** Number → text, for readings like comfort (0/1/2) or a school grade. */
    valueMap?: ClimateValueMapEntry[];
    /** Colour bands [upperBound, colour] — the first band the value stays below wins. */
    thresholds?: ColorThreshold[];
    /** Display conversion: shown = raw × factor + offset. */
    valueFactor?: number;
    /** Added after the factor. */
    valueOffset?: number;
    /** Draw this reading in the chart as its own series. */
    inChart?: boolean;
    /** Which y axis the series is scaled against — 'right' for a reading in a different order of magnitude. */
    chartAxis?: 'left' | 'right';
    /** Shape of the series. */
    chartType?: 'line' | 'area';
    /** History instance for this series; unset = the widget's `historyInstance`. */
    historyInstance?: string;
    /** Hide without deleting. */
    hidden?: boolean;
}

// ── Header items (issue #676) ───────────────────────────────────────────────
// Extra values in a widget's header row: a free datapoint, a value the widget
// already has (main value, list sum …) or a text with bindings. Stored in
// options.headerItems; several items may share a slot and sit side by side.

/** Where a header item sits. Row 1 left belongs to the title; row 2 only appears when used. */
export type WidgetHeaderSlot = 'r1-left' | 'r1-center' | 'r1-right' | 'r2-left' | 'r2-center' | 'r2-right';
export type WidgetHeaderSource = 'dp' | 'widget' | 'text' | 'action' | 'button';
/** What a 'button' header item does — status overview "Spalten": switch every light found off. */
export type WidgetHeaderButton = 'lightsOff';
/** 'always' (default), only while the widget is folded, or only while unfolded. */
export type WidgetHeaderShow = 'always' | 'collapsed' | 'expanded';

export interface WidgetHeaderItem {
    id: string;
    source: WidgetHeaderSource; // 'dp' = datapoint below, 'widget' = widgetValue, 'text' = text with bindings, 'action' = the click-action icon (replaces the corner button), 'button' = a labelled button the widget offers (see button)
    slot: WidgetHeaderSlot; // 'r1-left' (left end of the title row) | 'r1-center' | 'r1-right' | 'r2-left' | 'r2-center' | 'r2-right'
    show?: WidgetHeaderShow; // default 'always'
    titleSide?: 'before' | 'after'; // slot 'r1-center' with a centred title (titleAlign 'center'): left or right of the title; default 'after'. Below the title = slot 'r2-center'
    dp?: string; // source 'dp': state id, JSON path allowed ('0_userdata.0.x?soc')
    decimals?: number; // source 'dp' / 'widget': fixed decimals; unset = global default (main value: the widget's own)
    unit?: string; // source 'dp' / 'widget': appended after a space; 'widget' falls back to the widget's unit
    /** source 'widget': 'main' (the widget's own datapoint, with its unit, decimals and
     *  value factor); static/dynamic list: 'list:sum' | 'list:avg' | 'list:min' | 'list:max' |
     *  'list:count' | 'list:active' over all entries; thermostat: 'thermo:actual'; room climate:
     *  'climate:target' | 'climate:humidity' | 'climate:pressure' | 'metric:<metrics[].id>'
     *  (readings with a datapoint); layout 'custom': 'cell:<index>' (row-major cell with dpId);
     *  status overview (live layouts): 'status:hints' | 'status:devices' overall and
     *  'status:<battery|window|light|unreach|alarm>:hints|devices' per category, the short text
     *  'status:<category>:summary' ("5 Lichter an", hidden at 0) — counted by the
     *  widget body, so a widget folded since loading shows them only after it was opened once. */
    widgetValue?: string;
    /** source 'button': which button. 'lightsOff' = status overview layout 'columns' with lightTapOff, "Alle aus";
     *  shown only while lights are on and the widget is open. The label is `text`, default "Alle aus". */
    button?: WidgetHeaderButton;
    /** source 'text': free text with the same bindings as a marker label — '{0_userdata.0.pv;round(0)} W',
     *  '{dp}' for the widget's own value, '{{ a + b }}'; list widgets also offer {sum} {avg} {min} {max}
     *  {count} {active}; the status overview {hints} {devices} and {<category>_hints} {<category>_devices}. HTML is supported (sanitised), e.g. '<img src="/moon/{0_userdata.0.moon}.png">'. */
    text?: string;
    icon?: string; // optional Iconify id / Lucide name before the text
    iconColor?: string; // icon colour (CSS, var(--token), light-dark pair); default = color
    iconSize?: number; // icon size in px (scaled by the global font scale); default 13
    textSize?: number; // text size in px (scaled by the global font scale); default 12 (text-xs)
    color?: string; // text colour (CSS, var(--token), light-dark pair); default var(--text-primary) — status overview hint counts: by severity (green / orange / red)
    chip?: boolean; // draw as a pill: background tinted with the text colour, like the status overview's count chip; default false
    logic?: 'AND' | 'OR'; // combine clauses; default 'AND'
    /** Only show the item while these hold (same shape as marker conditions). Empty/absent =
     *  no condition. An empty clause datapoint means the widget's own datapoint; list widgets
     *  also take '{list:count}', '{list:active}', '{list:sum}' … and '{list:any|all|none}'. */
    clauses?: ConditionClause[];
}

// ── Own status symbols ──────────────────────────────────────────────────────
// Extra entries of a device widget's status row (next to battery / reach /
// window / lock, issue #792): a two-state symbol driven by one datapoint,
// optionally switched by a click on it.

/** Side of the energy-flow diagram a node docks on; the house is always in the middle. */
export type EnergyFlowSide = 'top' | 'bottom' | 'left' | 'right';

/** One node of the energy-flow widget: a power datapoint drawn as a circle on one side of the house. */
export interface EnergyFlowNode {
    id: string; // unique within the widget
    role: 'source' | 'grid' | 'battery' | 'consumer'; // source (PV …) flows into the house, consumer out of it; grid: positive = import, battery: positive = discharging
    label: string; // name on the chip above the circle
    icon?: string; // icon name; empty = by role (sun, pole, battery, plug)
    side?: EnergyFlowSide; // empty = by role: source top, grid right, battery left, consumer bottom. Order on a side = order of the list. Ignored with parent
    parent?: string; // id of the node this one hangs behind (sub-distribution -> oven, inverter -> PV string); empty = the house. Drawn one row further out on the parent's side; one level only; does not count towards the house
    powerDatapoint: string; // power, W or kW (read from common.unit); may carry a JSON path (status.battery?power). Empty on a node others hang behind = sum of those
    showRest?: boolean; // line "Rest" = own power minus the nodes behind it; needs powerDatapoint and at least one node with parent = this id
    invert?: boolean; // flip the sign of powerDatapoint (a meter that reports the other way round)
    socDatapoint?: string; // state of charge in %, drawn as a ring (battery, vehicle)
    energyDatapoint?: string; // daily energy, Wh or kWh (read from common.unit); grid: import, battery: charged
    energy2Datapoint?: string; // second daily value, only grid (feed-in) and battery (discharged)
    color?: string; // colour of line, glow, circle and chip while power flows; grid: while importing; empty = by role
    colorExport?: string; // grid only: colour while feeding in; empty = green
    /** Click on the node: open a popup or jump to a tab, same actions as options.clickAction of a widget; {dp} / {{dp}} = the node's powerDatapoint. Unset = the click falls through to the widget's own clickAction. */
    clickAction?: ClickAction;
    /** Popup settings for the node's clickAction; title empty = the node's name, every other field unset = inherit popup view / global setting. */
    popup?: CellPopupOptions;
}

/** A device with its own power metering, drawn as its own bracket below the evcc energy bar. */
export interface EvccBarConsumer {
    id: string; // unique within the widget
    label: string; // name in the tooltip
    datapoint: string; // power datapoint; W or kW (read from common.unit), may carry a JSON path
    icon?: string; // icon name; default a plug
    inHome?: boolean; // part of the house consumption (default true): taken out of the house bracket. Layout bar only
}

/** Corner of the widget the status row sits in (standard layouts; the custom grid places it as a cell). */
export type StatusPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export interface StatusItem {
    id: string; // unique within the widget; also the key in statusOrder
    dp: string; // datapoint whose value decides active/inactive (may carry a JSON path)
    display?: 'symbol' | 'value'; // 'value': show the datapoint's value as text instead of a glyph (#875); empty = symbol
    activeValues?: string; // comma-separated values meaning "active"; empty = 'true,1'. Display 'value': highlight rule, also '>30', '<=5', '!=0'; empty = never highlighted. Ignored while clauses is set
    logic?: 'AND' | 'OR'; // combines clauses (fallback for a clause without its own join); empty = AND
    /** Condition over several datapoints that decides "active" instead of activeValues (#1074), e.g. valve open AND pump on. An empty clause datapoint = this entry's dp. With clauses, dp may stay empty (display only). */
    clauses?: ConditionClause[];
    decimals?: number; // display 'value': fixed decimals; empty = the global default as a maximum
    unit?: string; // display 'value': appended after a space (only without own text)
    text?: string; // display 'value': own text with bindings, '{dp}' = this entry's value — '{dp;round(0)} W', '{0_userdata.0.x} / {dp}'
    icon?: string; // Iconify id while active, e.g. 'mdi:motion-sensor-off'; empty = a plain dot (display 'value': no icon before the text)
    iconInactive?: string; // Iconify id while inactive; empty = icon
    color?: string; // colour while active (CSS, var(--token)); empty = var(--accent)
    colorInactive?: string; // colour while inactive; empty = the green OK colour of the status row (display 'value': var(--text-secondary))
    label?: string; // tooltip while active
    labelInactive?: string; // tooltip while inactive
    show?: 'always' | 'active' | 'inactive'; // when the symbol shows; empty = always (statusBadgesAlertOnly reads it as 'active')
    action?: 'none' | 'toggle' | 'set' | 'select'; // 'toggle': a click writes offValue while active, else onValue; 'set': a click opens a number field (min/max/step) and writes the number; 'select': a click opens the choices (states) and writes the picked value; empty = none
    min?: number; // action 'set': lowest value; empty = common.min of the written datapoint
    max?: number; // action 'set': highest value; empty = common.max of the written datapoint
    step?: number; // action 'set': step of the minus/plus buttons; empty = common.step, else 1
    states?: string; // action 'select': choices as 'value:text;value:text'; empty = common.states of the written datapoint. With display 'value' the entry also shows the text of the current value
    writeDp?: string; // datapoint the click writes; empty = dp (without its JSON path)
    onValue?: string; // value written to become active ("true"/"false"/numbers are typed); empty = true, or 1 on a numeric datapoint
    offValue?: string; // value written to become inactive; empty = false, or 0 on a numeric datapoint
}

// ── Badges ──────────────────────────────────────────────────────────────────
// Small overlay indicators that sit on the edge/corner of a widget, group or
// tab. A badge is a self-contained element (not a condition effect): it can be
// always visible, or gated by an optional condition that reuses ConditionClause.

export type BadgeStyle = 'dot' | 'count' | 'label';
export type BadgeCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type BadgeSize = 'sm' | 'md' | 'lg' | number; // preset or explicit pixel size

export interface BadgeDef {
    id: string;
    style: BadgeStyle;
    corner: BadgeCorner; // which edge/corner the badge sits on
    color?: string; // dot/pill colour (CSS); falls back to var(--accent)
    size?: BadgeSize; // dot/text size, default 'md'
    dp?: string; // 'count': datapoint ref (supports JSON path) whose live value is shown
    /**
     * 'label': the text. Carries the same datapoint bindings as free HTML, so the
     * marker can state a value: '{0_userdata.0.Pool.MaxRun} min', '{dp} °C' for the
     * widget's own datapoint, '{id;round(0)}' through operations, '{{ a + b }}' as an
     * expression (see utils/badgeLabel and utils/htmlTemplate).
     */
    label?: string;
    icon?: string; // 'label': optional Iconify id
    // default 'always'. 'nonzero' is legacy — the editor no longer offers it and
    // rewrites it to a 'condition' with an 'active' clause on the same dp; the
    // runtime still evaluates stored ones (show while dp is >0 / true / non-empty).
    visibility?: 'always' | 'nonzero' | 'condition';
    logic?: 'AND' | 'OR'; // combine clauses when visibility === 'condition'
    clauses?: ConditionClause[]; // visibility clauses (reuses the condition shape)
    /** Opt out of a tab's/section's aggregate badge. Default true — a stored marker
     *  counts exactly as it did before the option existed. */
    countInAggregate?: boolean;
}

/**
 * What the aggregate badge of a tab / section counts:
 *   'widgets'     — widgets that show at least one marker (default, legacy)
 *   'conditional' — the same, but only markers that are gated by a condition, so a
 *                   permanently visible free-text marker does not inflate the number
 *   'sum'         — the sum of the numeric values of all visible 'count' markers
 */
export type BadgeAggregateMode = 'widgets' | 'conditional' | 'sum';

export interface BadgeAggregate {
    enabled: boolean;
    mode?: BadgeAggregateMode; // default 'widgets'
    corner?: BadgeCorner;
    color?: string;
    size?: BadgeSize;
}

// ── Alarm system (#1037) ─────────────────────────────────────────────────────

/** State of the alarm system as the widget shows it, whatever the source. */
export type AlarmPhase =
    | 'off'
    | 'armed'
    | 'inside'
    | 'night'
    | 'arming'
    | 'triggered'
    | 'silent'
    | 'failed'
    | 'aborted';

/** One mode button. Adapter mode: only label/icon/color/hidden/order apply. */
export interface AlarmModeDef {
    key: string; // stable id; adapter mode: off | sharp | inside | night
    label?: string; // button text; empty = default text (adapter) or key
    icon?: string; // icon name (lucide/Iconify); empty = shield icon
    color?: string; // button colour when active
    hidden?: boolean; // keep the entry but do not show the button
    writeDp?: string; // manual mode: datapoint the button writes; empty = stateDp
    writeValue?: string; // manual mode: value written; empty = key
    activeWhen?: string; // manual mode: value that lights the button (of activeDp, else stateDp); empty = writeValue, with activeDp "true"
    activeDp?: string; // manual mode: own datapoint that says whether this mode is on (systems with one boolean per mode)
    phase?: AlarmPhase; // manual mode: status shown while this button is active and stateDp is empty; unset = off (disarm) / armed
    disarm?: boolean; // manual mode: this button disarms (PIN rule "Deaktivieren", always reachable during an alarm)
    requirePin?: boolean; // manual mode: PIN for this button; unset = requirePinForDisarm / requirePinForArm
}

/** One zone tile. Adapter mode: only label/hidden/order apply (key one | two | three). */
export interface AlarmZoneDef {
    key: string; // stable id
    label?: string; // tile text
    hidden?: boolean; // keep the entry but do not show the tile
    onOffDp?: string; // manual mode: boolean datapoint, zone armed; a click toggles it
    triggeredDp?: string; // manual mode: boolean datapoint, zone triggered (display only)
}

/** Manual mode: how one raw value of stateDp is shown. */
export interface AlarmStateMapEntry {
    value: string; // raw value of stateDp (compared as text, true/false for booleans)
    phase: AlarmPhase; // off | armed | inside | night | arming | triggered | silent | failed | aborted
    label?: string; // text in the status pill; empty = default text of the phase
}

/** Manual mode: a door/window contact; open contacts are listed and can block arming. */
export interface AlarmContactDef {
    dp: string; // contact datapoint; true / non-zero / "open" = open
    name?: string; // shown in the list of open contacts; empty = datapoint id
}
