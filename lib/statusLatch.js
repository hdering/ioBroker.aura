'use strict';

/**
 * Remembered hints for the Statusübersicht widget ("Merken", latch).
 *
 * Battery devices — HomeMatic above all — flip their LOWBAT flag to true in the
 * cold or under load and back to false a little later. The widget only shows the
 * live value, so a weak battery appears and disappears again without anybody ever
 * changing it. With the latch switched on for a category, a hint that was active
 * once stays in the list until somebody closes it ("Gewechselt" / "Quittieren").
 *
 * The state lives here in the adapter, not in a browser: every client sees the
 * same list, a reload changes nothing, and the adapter keeps watching while no
 * browser is open at all. The engine is pure — time is injected, every write goes
 * out through the callbacks — so main.js only moves values between ioBroker and it.
 *
 *   aura.<inst>.status.register        widgets announce what they watch (JSON, ack=false)
 *   aura.<inst>.status.<cat>.sources   merged registrations (JSON, ack=true)
 *   aura.<inst>.status.<cat>.list      the entries (JSON array, ack=true)
 *   aura.<inst>.status.<cat>.cmd       commands from widgets and scripts (ack=false)
 *   aura.<inst>.status.<cat>.event     last event: new | reopened | closed (JSON, ack=true)
 *   aura.<inst>.status.<cat>.history   closed entries, newest first (JSON array, ack=true)
 *   aura.<inst>.status.<cat>.ignored   datapoints never to remember (JSON array, ack=true)
 *   aura.<inst>.status.<cat>.cmdResult outcome of the last command (JSON, ack=true)
 *
 * ignored: a false alarm that will never go away by itself (an empty wallbox
 * reporting 0 % for a car that is not there). An ignored id opens no entry and
 * sends no event, whichever widget watches it and however old its registration
 * is; the widgets hide it too. One entry: {id, name, ignoredAt}.
 *
 * Widget filters: a registration is what a browser last rendered. The adapter
 * also reads the stored dashboard (setWidgetOptions) and applies the id filters
 * of each widget (excludeIds, excludeIdPatterns, filterAdapters, latch switched
 * off) itself, so an edit takes effect at once and not only when somebody opens
 * the page again.
 *
 * list vs. history: a closed entry stays in `list` (ackedAt/closedBy set) for the
 * recheck window, because only there a fresh report can reopen it ("trotz Wechsel
 * am …") — the widget hides it. The record of the change itself goes to `history`
 * at the moment of closing and stays there after the list entry is gone: list =
 * what is open or being rechecked, history = what was done. One history entry:
 *   {id, name, room?, since, closedAt, reason: 'ack'|'auto', imported?,
 *    levelBefore?, levelAfter?, unit?, count, prevClosedAt?}
 * prevClosedAt = the change before this one of the same id (battery lifetime). The
 * history keeps `historyMax` entries / `historyDays` days, but never drops the
 * newest entry of an id — the next change needs it for its lifetime.
 *
 * Commands (text, or JSON — one object or an array of them):
 *   ack:<id>              close the entry ("Gewechselt"/"Quittieren"); the
 *                         recheck window starts. Without an entry (a battery
 *                         changed before it warned) the change is recorded as
 *                         `preventive` (#1018)
 *
 * Record only (trackBatteryChanges, settings.remember === false): the widget watches
 * its batteries without the Merkliste. A report opens no entry; "Gewechselt" still
 * closes one, so the change lands in the history (#1018).
 *   snooze:<id>[@days]    keep it, but "zurückgestellt bis …" (default 2 days)
 *   unsnooze:<id>         take the snooze back
 *   add:<id>[@since]      open an entry by hand / import (since = epoch ms or a date)
 *   remove:<id>           drop the entry ("Verwerfen", a stale or false hint): no
 *                         recheck, no history entry; watching goes on, so a new
 *                         report opens a new entry
 *   reopen:<id>[@closedAt] take a change back (closed by mistake): the history entry
 *                         goes, the list entry is open again → event reopened/manual
 *   import:<JSON array>   old history records ({datenpunkt, ts, seit, name, art} or
 *                         the own format) into the history, duplicates skipped
 *   ignore:<id>           never remember this datapoint again; an entry goes at once
 *                         (event closed/ignored, no history entry)
 *   unignore:<id>         take that back; the current value counts again
 *   {"cmd":"add","id":"…","since":…,"count":3,"name":"…","room":"…"}
 *
 * The text form takes several ids at once: `remove:<id1>,<id2>`.
 *
 * `<id>` is the datapoint id, but a device id or a bare serial number works too
 * (`ack:0020da499b8f41`) — that is what an existing script keeps in its own list.
 */

const LATCH_CATEGORIES = ['battery', 'unreach', 'alarm'];

const DAY_MS = 24 * 3600 * 1000;
/** A report must be at least this much younger than the acknowledgement to reopen. */
const ACK_GRACE_MS = 10 * 60 * 1000;
/** A widget that has not re-registered for this long is forgotten (deleted widget). */
const SOURCE_TTL_MS = 30 * DAY_MS;

const DEFAULT_RECHECK_DAYS = 7;
const DEFAULT_SNOOZE_DAYS = 2;
const DEFAULT_HISTORY_MAX = 50;
const DEFAULT_HISTORY_DAYS = 730;

/** Auto-close thresholds: a clear jump above the lowest value the entry has seen. */
const VOLT_JUMP_ABS = 0.3;
const VOLT_JUMP_REL = 1.25;
const PCT_MIN = 40;
const PCT_JUMP_ABS = 30;

/** @type {Record<string, Omit<ioBroker.StateCommon, 'name'>>} */
const STATUS_STATE_DEFS = {
    list: { type: 'string', role: 'json', read: true, write: false, def: '[]' },
    cmd: { type: 'string', role: 'text', read: true, write: true, def: '' },
    event: { type: 'string', role: 'json', read: true, write: false, def: '' },
    sources: { type: 'string', role: 'json', read: true, write: false, def: '{}' },
    history: { type: 'string', role: 'json', read: true, write: false, def: '[]' },
    ignored: { type: 'string', role: 'json', read: true, write: false, def: '[]' },
    cmdResult: { type: 'string', role: 'json', read: true, write: false, def: '' },
};

/** Option that switches the latch on for a category (statusOverview.ts latchEnabled). */
const LATCH_OPTION = { battery: 'latchBattery', unreach: 'latchUnreach', alarm: 'latchAlarm' };
/** Option that only records the changes, without remembering hints (#1018) — batteries. */
const TRACK_OPTION = { battery: 'trackBatteryChanges' };
const CAT_OPTION = { battery: 'catBattery', unreach: 'catUnreach', alarm: 'catAlarm' };

/**
 * Does this widget remember hints of `cat` (the Merkliste), or does it only record the
 * changes (trackBatteryChanges)? Same rule as statusOverview.ts latchRemembers.
 *
 * @param opts the widget's options
 * @param cat
 */
/**
 * Widget ids of the assistants' previews (recipe page, device assistant): rendered
 * for a moment in a dialog, never stored. Their registrations are refused (#1131).
 */
const PREVIEW_SOURCE_RE = /(^|~)(recipe-preview-|device-assist-preview-)/;

function isPreviewSource(source) {
    return PREVIEW_SOURCE_RE.test(String(source || ''));
}

/** The stored widget id behind a registration (a device card child: `<scope>~<id>`). */
function storedWidgetId(source) {
    const s = String(source || '');
    const i = s.lastIndexOf('~');
    return i < 0 ? s : s.slice(i + 1);
}

function widgetRemembers(opts, cat) {
    const o = opts && typeof opts === 'object' ? opts : {};
    return o[LATCH_OPTION[cat]] === true && o[CAT_OPTION[cat]] !== false;
}

function splitList(csv) {
    return String(csv ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

/**
 * Same rule as the widget (statusOverview.ts matchesIdPattern): plain text matches
 * as a substring, ignoring case; `/body/flags` is a regular expression.
 *
 * @param id
 * @param pattern
 */
function matchesIdPattern(id, pattern) {
    const p = String(pattern).trim();
    if (!p) {
        return false;
    }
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
 * The part of a widget's options the adapter can check without the object tree:
 * does this widget still remember (or record the changes of) `cat`, and which ids
 * does it leave out? Rooms and functions need the enums and stay with the browser.
 *
 * @param opts the widget's options
 * @param cat
 * @returns {null | ((id: string) => boolean)} null = the widget no longer remembers
 *   nor records this category; otherwise whether an id passes its filters
 */
function widgetIdFilter(opts, cat) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const tracks = !!TRACK_OPTION[cat] && o[TRACK_OPTION[cat]] === true && o[CAT_OPTION[cat]] !== false;
    if (!widgetRemembers(o, cat) && !tracks) {
        return null;
    }
    const excludeIds = new Set(Array.isArray(o.excludeIds) ? o.excludeIds : []);
    const patterns = splitList(o.excludeIdPatterns);
    const adapters = splitList(o.filterAdapters);
    return (id) => {
        if (excludeIds.has(id) || patterns.some((p) => matchesIdPattern(id, p))) {
            return false;
        }
        if (adapters.length) {
            const dot2 = id.indexOf('.', id.indexOf('.') + 1);
            const prefix = dot2 !== -1 ? id.slice(0, dot2) : id;
            if (!adapters.some((a) => prefix === a || id.startsWith(a))) {
                return false;
            }
        }
        return true;
    };
}

/**
 * Truthy check for boolean-ish states — same rule as the widget (statusOverview.ts isOn).
 *
 * @param val
 */
function isOn(val) {
    if (val === true || val === 1) {
        return true;
    }
    if (typeof val === 'string') {
        return val !== '' && val !== '0' && val.toLowerCase() !== 'false';
    }
    return false;
}

function toNumber(val) {
    if (typeof val === 'number') {
        return Number.isFinite(val) ? val : null;
    }
    if (typeof val === 'string' && val.trim() !== '') {
        const n = parseFloat(val);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

/**
 * A watched battery voltage (#1000) reading 0 V or less: mains-powered HmIP devices
 * (plugs, switches, dimmers) carry OPERATING_VOLTAGE but measure nothing. That is no
 * battery reading at all, never a weak one.
 *
 * @param {{kind: string, levelUnit?: string}} watch
 * @param val
 */
function isZeroVoltage(watch, val) {
    if (watch.kind !== 'pct' || (watch.levelUnit !== 'V' && watch.levelUnit !== 'mV')) {
        return false;
    }
    const n = toNumber(val);
    return n !== null && n <= 0;
}

/**
 * Whether a watched value means "needs attention". null = unknown (no value yet),
 * which never opens or touches an entry.
 *
 * @param {{kind: 'bool'|'boolInv'|'pct', threshold?: number}} watch
 * @param val
 */
function isAlert(watch, val) {
    if (val === null || val === undefined) {
        return null;
    }
    if (watch.kind === 'pct') {
        const n = toNumber(val);
        if (n === null) {
            return null;
        }
        if (isZeroVoltage(watch, val)) {
            return false;
        }
        return n <= (Number.isFinite(watch.threshold) ? watch.threshold : 20);
    }
    if (watch.kind === 'boolInv') {
        return !isOn(val);
    }
    return isOn(val);
}

/**
 * Has the level jumped clearly above the lowest value the entry has seen?
 * Volt: ≥ 0.3 V and ≥ 25 % above the minimum. Percent: ≥ 40 % and ≥ 30 points above.
 * Temperature wobble (±0.1 V) never qualifies.
 *
 * @param unit
 * @param min
 * @param level
 * @param [relaxed] volt: the absolute rule only — a confirmed change of a battery that was not weak
 */
function levelJumped(unit, min, level, relaxed = false) {
    if (!Number.isFinite(min) || !Number.isFinite(level)) {
        return false;
    }
    if (unit === 'mV') {
        return levelJumped('V', min / 1000, level / 1000, relaxed);
    }
    if (unit === '%') {
        return level >= PCT_MIN && level >= min + PCT_JUMP_ABS;
    }
    if (relaxed) {
        // A confirmed change of a battery that was not weak yet (#1018): from 2.6 V
        // the relative rule (+25 %) is out of reach, the absolute one still holds.
        return level - min >= VOLT_JUMP_ABS - 1e-9;
    }
    // Rounding: 1.2 + 0.3 must count as a jump of 0.3.
    return level - min >= VOLT_JUMP_ABS - 1e-9 && level >= min * VOLT_JUMP_REL - 1e-9;
}

/**
 * "ack:<id>" / "snooze:<id>@3" / JSON → [{ cmd, id, … }]. Unknown input → [].
 *
 * @param raw
 */
function parseStatusCommand(raw) {
    const s = String(raw ?? '').trim();
    if (!s) {
        return [];
    }
    const imp = s.match(/^import\s*:\s*([\s\S]+)$/i);
    if (imp) {
        return [{ cmd: 'import', id: '', data: imp[1].trim() }];
    }
    if (s.startsWith('{') || s.startsWith('[')) {
        let parsed;
        try {
            parsed = JSON.parse(s);
        } catch {
            return [];
        }
        const list = Array.isArray(parsed) ? parsed : [parsed];
        return list
            .filter((c) => c && typeof c === 'object' && typeof c.cmd === 'string' && c.id != null)
            .map((c) => ({ ...c, cmd: c.cmd.toLowerCase(), id: String(c.id).trim() }))
            .filter((c) => c.id);
    }
    const m = s.match(/^(ack|snooze|unsnooze|add|remove|reopen|ignore|unignore)\s*:\s*(.+)$/i);
    if (!m) {
        return [];
    }
    const cmd = m[1].toLowerCase();
    // Several ids at once: `remove:<id1>,<id2>` — each may carry its own @extra.
    const out = [];
    for (const part of m[2].split(',')) {
        let id = part.trim();
        const one = { cmd };
        const at = id.lastIndexOf('@');
        if (at > 0) {
            const extra = id.slice(at + 1).trim();
            id = id.slice(0, at).trim();
            if (cmd === 'snooze') {
                one.days = toNumber(extra);
            } else if (cmd === 'add') {
                one.since = extra;
            } else if (cmd === 'reopen') {
                one.closedAt = extra;
            }
        }
        if (id) {
            one.id = id;
            out.push(one);
        }
    }
    return out;
}

/**
 * epoch ms, a numeric string or anything Date can parse → epoch ms, else null.
 *
 * @param v
 */
function toTime(v) {
    if (v === null || v === undefined || v === '') {
        return null;
    }
    if (typeof v === 'number') {
        return Number.isFinite(v) && v > 0 ? v : null;
    }
    const s = String(v).trim();
    if (/^\d+$/.test(s)) {
        const n = Number(s);
        // Seconds instead of milliseconds — scripts write both.
        return n < 1e11 ? n * 1000 : n;
    }
    const t = Date.parse(s);
    return Number.isFinite(t) ? t : null;
}

class StatusLatchEngine {
    /**
     * @param {object} [opts]
     * @param [opts.now] clock (ms)
     * @param [opts.log] ioBroker-style logger
     * @param [opts.writeList] (cat, entries[]) — persist + publish the list
     * @param [opts.writeEvent] (cat, event) — publish one event
     * @param [opts.writeSources] (cat, sources) — persist the registrations
     * @param [opts.writeHistory] (cat, history[]) — persist + publish the history
     * @param [opts.writeIgnored] (cat, ignored[]) — persist + publish the ignore list
     * @param {number} [opts.historyMax] history entries kept per category
     * @param {number} [opts.historyDays] max age of history entries, 0 = no limit
     */
    constructor(opts = {}) {
        this.now = opts.now || Date.now;
        this.log = opts.log || { debug() {}, info() {}, warn() {} };
        this.writeList = opts.writeList || (() => {});
        this.writeEvent = opts.writeEvent || (() => {});
        this.writeSources = opts.writeSources || (() => {});
        this.writeHistory = opts.writeHistory || (() => {});
        this.writeIgnored = opts.writeIgnored || (() => {});
        this.historyMax =
            Number.isFinite(opts.historyMax) && opts.historyMax > 0 ? opts.historyMax : DEFAULT_HISTORY_MAX;
        // 0 = no age limit.
        this.historyDays =
            Number.isFinite(opts.historyDays) && opts.historyDays >= 0 ? opts.historyDays : DEFAULT_HISTORY_DAYS;
        /** cat → { sources, entries: Map, history: [], watch: Map, levelOf: Map, settings } */
        this.cats = new Map();
        for (const cat of LATCH_CATEGORIES) {
            this.cats.set(cat, {
                sources: {},
                entries: new Map(),
                history: [],
                watch: new Map(),
                /** Watched ids at least one widget remembers; the rest only record changes (#1018). */
                remember: new Set(),
                levelIndex: new Map(),
                ignored: new Map(),
                settings: { recheckDays: DEFAULT_RECHECK_DAYS, autoClose: false },
            });
        }
        /** Last level value per datapoint, so a new entry starts with a known minimum. */
        this.levels = new Map();
        /** Last state per watched datapoint — unignore and a lifted filter read it again. */
        this.lastState = new Map();
        /** widget id → options from the stored dashboard; null = not read (yet). */
        this.widgetOptions = null;
    }

    has(cat) {
        return this.cats.has(cat);
    }

    // ── persistence ──────────────────────────────────────────────────────────

    /**
     * Load what the adapter persisted before it stopped.
     *
     * @param cat
     * @param {object} [data] stored state, each as JSON text or already parsed
     * @param [data.list] open entries
     * @param [data.sources] widget registrations
     * @param [data.history] closed entries
     * @param [data.ignored] ignored datapoints
     */
    restore(cat, { list, sources, history, ignored } = {}) {
        const c = this.cats.get(cat);
        if (!c) {
            return;
        }
        const parse = (v, fallback) => {
            if (v === null || v === undefined || v === '') {
                return fallback;
            }
            if (typeof v !== 'string') {
                return v;
            }
            try {
                return JSON.parse(v);
            } catch {
                return fallback;
            }
        };
        const arr = parse(list, []);
        c.entries.clear();
        let repaired = false;
        if (Array.isArray(arr)) {
            for (const e of arr) {
                if (e && typeof e.id === 'string' && e.id) {
                    // Closed by an older version, which left `active` as it was.
                    repaired = repaired || (!!e.ackedAt && e.active === true);
                    c.entries.set(e.id, e.ackedAt ? { ...e, active: false } : { ...e });
                }
            }
        }
        const src = parse(sources, {});
        c.sources = src && typeof src === 'object' && !Array.isArray(src) ? src : {};
        const hist = parse(history, []);
        c.history = Array.isArray(hist)
            ? hist
                  .filter((h) => h && typeof h.id === 'string' && h.id && Number.isFinite(h.closedAt))
                  .map((h) => ({ ...h }))
                  .sort((a, b) => b.closedAt - a.closedAt)
            : [];
        const ign = parse(ignored, []);
        c.ignored.clear();
        if (Array.isArray(ign)) {
            for (const g of ign) {
                if (g && typeof g.id === 'string' && g.id) {
                    c.ignored.set(g.id, { id: g.id, name: g.name || g.id, ignoredAt: g.ignoredAt || null });
                }
            }
        }
        this._rebuildWatch(cat);
        if (repaired) {
            this._flush(cat);
        }
        // Entries still unresolved from an import may match the stored watch list
        // already — without this they wait for the next widget registration (up to a day).
        this._resolvePending(cat);
    }

    /** Ignored datapoints of one category, oldest first (what the ignored state holds). */
    ignored(cat) {
        const c = this.cats.get(cat);
        return c
            ? [...c.ignored.values()]
                  .map((g) => ({ ...g }))
                  .sort((a, b) => (a.ignoredAt || 0) - (b.ignoredAt || 0) || a.id.localeCompare(b.id))
            : [];
    }

    isIgnored(cat, id) {
        const c = this.cats.get(cat);
        return !!c && c.ignored.has(id);
    }

    /** History of one category, newest first (what the history state holds). */
    history(cat) {
        const c = this.cats.get(cat);
        return c ? c.history.map((h) => ({ ...h })) : [];
    }

    // ── registration ─────────────────────────────────────────────────────────

    /**
     * A widget announces the datapoints it watches for one category.
     *
     * @param {object} payload {source, cat, settings?, watch: [{id, kind, threshold?, name?, room?, levelId?, levelUnit?}], hash?}
     * @returns {{changed: boolean, added: string[]}} added = ids that are new to the watch list
     */
    register(payload) {
        if (!payload || typeof payload !== 'object') {
            return { changed: false, added: [] };
        }
        const cat = String(payload.cat || '');
        const c = this.cats.get(cat);
        const source = String(payload.source || '').trim();
        if (!c || !source || isPreviewSource(source)) {
            return { changed: false, added: [] };
        }
        const before = new Set(this._allWatchedIds());
        const watch = Array.isArray(payload.watch)
            ? payload.watch
                  .filter((w) => w && typeof w.id === 'string' && w.id)
                  .map((w) => ({
                      id: w.id,
                      kind: w.kind === 'pct' || w.kind === 'boolInv' ? w.kind : 'bool',
                      ...(Number.isFinite(w.threshold) ? { threshold: w.threshold } : {}),
                      ...(w.name ? { name: String(w.name) } : {}),
                      ...(w.room ? { room: String(w.room) } : {}),
                      ...(typeof w.levelId === 'string' && w.levelId ? { levelId: w.levelId } : {}),
                      ...(w.levelUnit === '%' || w.levelUnit === 'V' || w.levelUnit === 'mV'
                          ? { levelUnit: w.levelUnit }
                          : {}),
                  }))
            : [];
        if (watch.length === 0) {
            if (!c.sources[source]) {
                return { changed: false, added: [] };
            }
            delete c.sources[source];
        } else {
            const s = payload.settings || {};
            c.sources[source] = {
                ts: this.now(),
                hash: payload.hash ? String(payload.hash) : '',
                settings: {
                    recheckDays: Number.isFinite(s.recheckDays) && s.recheckDays >= 0 ? s.recheckDays : undefined,
                    autoClose: s.autoClose === true,
                    // false = record the changes only, remember no hint (#1018). Older
                    // widgets send nothing — they always remembered.
                    ...(s.remember === false ? { remember: false } : {}),
                },
                watch,
            };
        }
        this._rebuildWatch(cat);
        this._resolvePending(cat);
        this.writeSources(cat, c.sources);
        const added = this._allWatchedIds().filter((id) => !before.has(id));
        return { changed: true, added };
    }

    /**
     * The widgets' options as stored in the dashboard (widget id → options). The
     * registrations are filtered with them from now on — see widgetIdFilter.
     *
     * With `complete` the map is every Statusübersicht there is (the whole stored
     * dashboard was read): registrations of widgets not in it are gone — deleted —
     * and go at once, with the entries only they watched (#1131). Without it a widget
     * missing from the map keeps its registration as sent.
     *
     * @param map Map or plain object; null = unknown again (no filtering)
     * @param [opts] `complete`: the map holds every widget of the stored dashboard
     * @returns {{changed: boolean}} whether the set of watched datapoints changed (resubscribe)
     */
    setWidgetOptions(map, { complete = false } = {}) {
        const key = () => this._allWatchedIds().sort().join(',');
        const before = key();
        this.widgetOptions = map ? new Map(map instanceof Map ? map : Object.entries(map)) : null;
        for (const cat of this.cats.keys()) {
            const dropped = this._dropGoneSources(cat, complete && !!this.widgetOptions);
            this._rebuildWatch(cat);
            if (this._dropExcluded(cat) || this._dropUnwatched(cat, dropped)) {
                this._flush(cat);
            }
        }
        return { changed: key() !== before };
    }

    /**
     * Registrations of preview widgets, and — `gone` — of widgets the stored
     * dashboard no longer has, are removed.
     *
     * @param cat
     * @param gone also drop sources whose widget is not in widgetOptions
     * @returns {Set<string>} the datapoints the removed registrations watched
     */
    _dropGoneSources(cat, gone) {
        const c = this.cats.get(cat);
        const ids = new Set();
        if (!c) {
            return ids;
        }
        let changed = false;
        for (const [source, s] of Object.entries(c.sources)) {
            const deleted = gone && !this.widgetOptions.has(storedWidgetId(source));
            if (!isPreviewSource(source) && !deleted) {
                continue;
            }
            for (const w of (s && Array.isArray(s.watch) && s.watch) || []) {
                ids.add(w.id);
            }
            delete c.sources[source];
            changed = true;
            this.log.info(`[status] ${cat}: registration of removed widget ${source} dropped`);
        }
        if (changed) {
            this.writeSources(cat, c.sources);
        }
        return ids;
    }

    /**
     * Entries of datapoints a removed registration watched and no other one does:
     * nothing would ever close them, and the widget that showed them is gone.
     *
     * @param cat
     * @param ids datapoints of the removed registrations
     * @returns {boolean} whether entries were dropped
     */
    _dropUnwatched(cat, ids) {
        const c = this.cats.get(cat);
        let dropped = false;
        for (const id of ids) {
            const e = c.entries.get(id);
            if (!e || c.watch.has(id)) {
                continue;
            }
            c.entries.delete(id);
            if (!e.ackedAt) {
                this._event(cat, 'closed', e, { reason: 'removed' });
            }
            dropped = true;
        }
        return dropped;
    }

    /**
     * Open entries of datapoints that every remembering widget leaves out
     * (excludeIds, excludeIdPatterns, filterAdapters) go: none of them would ever
     * show it, yet a script reading the list would count it for ever. Only with the
     * stored dashboard read, only ids no registration watches any more, and only when
     * at least one widget remembers the category — an entry added by hand for an id
     * no widget names stays.
     *
     * @param cat
     * @returns {boolean} whether entries were dropped
     */
    _dropExcluded(cat) {
        const c = this.cats.get(cat);
        if (!c || !this.widgetOptions) {
            return false;
        }
        const filters = [];
        for (const o of this.widgetOptions.values()) {
            const f = widgetRemembers(o, cat) ? widgetIdFilter(o, cat) : null;
            if (f) {
                filters.push(f);
            }
        }
        if (!filters.length) {
            return false;
        }
        let dropped = false;
        for (const [id, e] of [...c.entries]) {
            if (e.ackedAt || c.watch.has(id) || filters.some((f) => f(id))) {
                continue;
            }
            c.entries.delete(id);
            this._event(cat, 'closed', e, { reason: 'excluded' });
            dropped = true;
        }
        return dropped;
    }

    _rebuildWatch(cat) {
        const c = this.cats.get(cat);
        c.watch.clear();
        c.remember.clear();
        c.levelIndex.clear();
        // Oldest first, so the most recent registration wins for an id both name.
        const sources = Object.entries(c.sources)
            .filter(([, s]) => s && Array.isArray(s.watch))
            .sort(([, a], [, b]) => (a.ts || 0) - (b.ts || 0));
        let settings = { recheckDays: DEFAULT_RECHECK_DAYS, autoClose: false };
        for (const [source, s] of sources) {
            // A widget found in the stored dashboard: its current filters win over
            // what its last registration listed. Not found (popup, preset, a
            // dashboard not read yet) → the registration as sent.
            /** @type {(id: string) => boolean} */
            let pass = () => true;
            let remembers = !(s.settings && s.settings.remember === false);
            if (this.widgetOptions && this.widgetOptions.has(source)) {
                const o = this.widgetOptions.get(source);
                const f = widgetIdFilter(o, cat);
                if (!f) {
                    continue;
                }
                pass = f;
                remembers = widgetRemembers(o, cat);
            }
            for (const w of s.watch) {
                if (pass(w.id)) {
                    c.watch.set(w.id, w);
                    if (remembers) {
                        c.remember.add(w.id);
                    }
                }
            }
            if (s.settings) {
                settings = {
                    recheckDays: Number.isFinite(s.settings.recheckDays)
                        ? s.settings.recheckDays
                        : DEFAULT_RECHECK_DAYS,
                    autoClose: s.settings.autoClose === true,
                };
            }
        }
        c.settings = settings;
        for (const w of c.watch.values()) {
            const levelId = w.levelId || (w.kind === 'pct' ? w.id : null);
            if (!levelId) {
                continue;
            }
            const list = c.levelIndex.get(levelId) || [];
            list.push(w.id);
            c.levelIndex.set(levelId, list);
        }
    }

    _allWatchedIds() {
        const ids = new Set();
        for (const c of this.cats.values()) {
            for (const w of c.watch.values()) {
                ids.add(w.id);
                if (w.levelId) {
                    ids.add(w.levelId);
                }
            }
        }
        return [...ids];
    }

    /** Every foreign id the adapter has to subscribe (alert and level datapoints). */
    watchedIds() {
        return this._allWatchedIds();
    }

    /** The voltage/percent datapoints among them (read first at start-up). */
    levelIds() {
        const ids = new Set();
        for (const c of this.cats.values()) {
            for (const id of c.levelIndex.keys()) {
                ids.add(id);
            }
        }
        return [...ids];
    }

    // ── value updates ────────────────────────────────────────────────────────

    /**
     * A watched datapoint changed (or its value was read at start-up).
     *
     * @param id
     * @param {{val: any, ts?: number, lc?: number}} state
     */
    update(id, state) {
        if (!state) {
            return;
        }
        this.lastState.set(id, { val: state.val, ts: state.ts, lc: state.lc });
        const num = toNumber(state.val);
        if (num !== null) {
            this.levels.set(id, num);
        }
        for (const [cat, c] of this.cats) {
            const dirty = { list: false };
            const levelOwners = c.levelIndex.get(id);
            if (levelOwners && num !== null) {
                for (const owner of levelOwners) {
                    this._onLevel(cat, c, owner, num, dirty);
                }
            }
            const w = c.watch.get(id);
            if (w) {
                this._onValue(cat, c, w, state, dirty);
            }
            if (dirty.list) {
                this._flush(cat);
            }
        }
    }

    _unitOf(w) {
        if (w.kind === 'pct') {
            // A watched voltage (#1000) carries its own unit; percent otherwise.
            return w.levelUnit === 'V' || w.levelUnit === 'mV' ? w.levelUnit : '%';
        }
        return w.levelUnit || (w.levelId ? 'V' : null);
    }

    _levelOf(w) {
        const levelId = w.levelId || (w.kind === 'pct' ? w.id : null);
        if (!levelId) {
            return null;
        }
        const v = this.levels.get(levelId);
        return Number.isFinite(v) ? v : null;
    }

    _expired(c, e) {
        if (!e.ackedAt) {
            return false;
        }
        return this.now() > e.ackedAt + c.settings.recheckDays * DAY_MS;
    }

    _onValue(cat, c, w, state, dirty) {
        if (c.ignored.has(w.id)) {
            return;
        }
        if (isZeroVoltage(w, state.val)) {
            // No battery behind it: drop an open entry an earlier version created for it
            // and never open one. An acknowledged entry is history and stays.
            const old = c.entries.get(w.id);
            if (old && !old.ackedAt) {
                c.entries.delete(w.id);
                dirty.list = true;
            }
            return;
        }
        const alert = isAlert(w, state.val);
        if (alert === null) {
            return;
        }
        const ts = Number.isFinite(state.ts) && state.ts > 0 ? state.ts : this.now();
        let e = c.entries.get(w.id);
        if (e && this._expired(c, e)) {
            c.entries.delete(w.id);
            e = undefined;
            dirty.list = true;
        }
        if (!c.remember.has(w.id) && (!e || e.ackedAt)) {
            // Only the changes are recorded (#1018): a report opens no entry, and a
            // fresh one after a change does not reopen it — the live row shows it.
            return;
        }
        if (!alert) {
            // The point of the whole thing: back to "ok" does NOT close the entry.
            if (e && !e.ackedAt && e.active) {
                e.active = false;
                dirty.list = true;
            }
            return;
        }
        if (!e) {
            const lc = Number.isFinite(state.lc) && state.lc > 0 ? state.lc : ts;
            e = {
                id: w.id,
                name: w.name || w.id,
                ...(w.room ? { room: w.room } : {}),
                since: Math.min(lc, ts),
                last: ts,
                count: 1,
                active: true,
                snoozedUntil: null,
                ackedAt: null,
            };
            this._seedLevel(e, w);
            c.entries.set(w.id, e);
            dirty.list = true;
            this._event(cat, 'new', e);
            return;
        }
        if (e.ackedAt) {
            // Recheck: only a report clearly AFTER the acknowledgement counts. A device
            // that has not sent anything since the battery change still carries its
            // old "low" value — that must not reopen the entry at once.
            if (ts < e.ackedAt + ACK_GRACE_MS) {
                return;
            }
            const prevAck = e.ackedAt;
            e.reopenedAfter = prevAck;
            e.ackedAt = null;
            e.closedBy = undefined;
            e.since = ts;
            e.last = ts;
            e.count = (e.count || 0) + 1;
            e.active = true;
            e.snoozedUntil = null;
            delete e.minLevel;
            delete e.level;
            this._seedLevel(e, w);
            dirty.list = true;
            this._event(cat, 'reopened', e, { ackedAt: prevAck });
            return;
        }
        if (!e.active) {
            // Rising edge on an open entry: it reported again.
            e.active = true;
            e.last = ts;
            e.count = (e.count || 0) + 1;
            dirty.list = true;
        }
        if (w.name && e.name !== w.name) {
            e.name = w.name;
            dirty.list = true;
        }
    }

    _seedLevel(e, w) {
        const unit = this._unitOf(w);
        const level = this._levelOf(w);
        if (unit && level !== null) {
            e.unit = unit;
            e.minLevel = level;
            e.level = level;
        }
    }

    _onLevel(cat, c, ownerId, level, dirty) {
        const e = c.entries.get(ownerId);
        const w = c.watch.get(ownerId);
        if (!e || !w || c.ignored.has(ownerId)) {
            return;
        }
        const unit = this._unitOf(w);
        if (!unit) {
            return;
        }
        if (e.ackedAt) {
            // Closed by hand: the device reports its new level only later. The first
            // clear jump completes the history entry of that change.
            const h = c.history.find((x) => x.id === e.id && x.closedAt === e.ackedAt);
            if (h && h.levelAfter === undefined && levelJumped(unit, h.levelBefore, level, !!h.preventive)) {
                h.levelAfter = level;
                h.unit = unit;
                this._flushHistory(cat);
            }
            return;
        }
        // The current level rides along, so a quiet entry can say "jetzt 1,6 V" — that
        // tells a stale hint ("Verwerfen") from a battery still on its way out (#1017).
        if (e.level !== level || e.unit !== unit) {
            e.level = level;
            e.unit = unit;
            dirty.list = true;
        }
        if (!Number.isFinite(e.minLevel) || level < e.minLevel) {
            e.minLevel = level;
            dirty.list = true;
            return;
        }
        if (c.settings.autoClose && levelJumped(unit, e.minLevel, level)) {
            this._close(cat, c, e, 'auto', { level });
            dirty.list = true;
        }
    }

    _close(cat, c, e, reason, extra = {}) {
        e.ackedAt = this.now();
        e.closedBy = reason;
        e.snoozedUntil = null;
        // `active` = "reports right now" on an OPEN entry. A closed one must not keep
        // it: a script reading only `active` would count it on (a reopen sets it again).
        e.active = false;
        this._record(cat, c, e, reason, extra.level);
        this._event(cat, 'closed', e, { reason, ...extra, ...(e.preventive ? { preventive: true } : {}) });
    }

    /**
     * The history entry of a close. levelAfter: the jump that closed it (auto), or
     * — closed by hand — the current level if it already shows the new battery;
     * otherwise the next clear jump fills it in (_onLevel).
     *
     * @param cat
     * @param c
     * @param e the list entry being closed
     * @param reason 'ack' | 'auto'
     * @param level the level that closed it (auto)
     */
    _record(cat, c, e, reason, level) {
        const w = c.watch.get(e.id);
        const unit = e.unit || (w ? this._unitOf(w) : null);
        const before = Number.isFinite(e.minLevel) ? e.minLevel : null;
        let after = Number.isFinite(level) ? level : null;
        if (after === null && w && unit && before !== null) {
            const now = this._levelOf(w);
            if (now !== null && levelJumped(unit, before, now)) {
                after = now;
            }
        }
        const prev = c.history.find((h) => h.id === e.id);
        const h = {
            id: e.id,
            name: e.name || e.id,
            ...(e.room ? { room: e.room } : {}),
            since: e.since,
            closedAt: e.ackedAt,
            reason,
            ...(before !== null ? { levelBefore: before } : {}),
            ...(after !== null ? { levelAfter: after } : {}),
            ...(unit && (before !== null || after !== null) ? { unit } : {}),
            count: e.count || 1,
            ...(prev ? { prevClosedAt: prev.closedAt } : {}),
            ...(e.preventive ? { preventive: true } : {}),
        };
        c.history.unshift(h);
        this._trimHistory(c);
        this._flushHistory(cat);
    }

    /**
     * Keep `historyMax` entries and `historyDays` days — but never the newest entry
     * of an id: the next change of that battery takes its lifetime from it.
     *
     * @param c
     * @returns {boolean} whether something was dropped
     */
    _trimHistory(c) {
        const cutoff = this.historyDays > 0 ? this.now() - this.historyDays * DAY_MS : -Infinity;
        const seen = new Set();
        let kept = 0;
        const out = [];
        for (const h of c.history) {
            const newestOfId = !seen.has(h.id);
            seen.add(h.id);
            if (newestOfId || (kept < this.historyMax && h.closedAt >= cutoff)) {
                out.push(h);
                kept++;
            }
        }
        const changed = out.length !== c.history.length;
        c.history = out;
        return changed;
    }

    _flushHistory(cat) {
        this.writeHistory(cat, this.history(cat));
    }

    // ── commands ─────────────────────────────────────────────────────────────

    /**
     * Find the entry/watch id a command means: exact id, device prefix, or serial.
     *
     * @param c
     * @param key
     */
    _resolve(c, key) {
        if (c.entries.has(key) || c.watch.has(key)) {
            return key;
        }
        const lower = key.toLowerCase();
        const match = (id) => {
            const l = id.toLowerCase();
            return l === lower || l.startsWith(`${lower}.`) || (l.split('.')[2] || '') === lower;
        };
        for (const id of c.entries.keys()) {
            if (match(id)) {
                return id;
            }
        }
        for (const id of c.watch.keys()) {
            if (match(id)) {
                return id;
            }
        }
        return null;
    }

    /** Imported entries whose key matched nothing yet — try again with the new watch list. */
    _resolvePending(cat) {
        const c = this.cats.get(cat);
        let changed = false;
        for (const [key, e] of [...c.entries]) {
            if (!e.unresolved) {
                continue;
            }
            const lower = key.toLowerCase();
            for (const id of c.watch.keys()) {
                const l = id.toLowerCase();
                // The key may already be the full datapoint id (an import of the list
                // itself), a device/channel prefix, or the bare serial.
                if (l === lower || l.startsWith(`${lower}.`) || (l.split('.')[2] || '') === lower) {
                    if (key !== id) {
                        c.entries.delete(key);
                    }
                    if (key === id || !c.entries.has(id)) {
                        const w = c.watch.get(id);
                        c.entries.set(id, {
                            ...e,
                            id,
                            unresolved: undefined,
                            name: e.nameGiven ? e.name : w.name || e.name,
                            room: e.room || w.room,
                        });
                    }
                    changed = true;
                    break;
                }
            }
        }
        if (changed) {
            this._flush(cat);
        }
    }

    /**
     * Run one command string (or JSON) against a category.
     *
     * @param cat
     * @param raw
     * @returns {{ok: boolean, done: number, errors: string[]}}
     */
    command(cat, raw) {
        const c = this.cats.get(cat);
        if (!c) {
            return { ok: false, done: 0, errors: [`unknown category ${cat}`] };
        }
        const cmds = parseStatusCommand(raw);
        if (!cmds.length) {
            return { ok: false, done: 0, errors: [`not a command: ${String(raw).slice(0, 80)}`] };
        }
        let done = 0;
        const errors = [];
        const notes = [];
        let dirty = false;
        for (const cmd of cmds) {
            const r = cmd.cmd === 'import' ? this._import(cat, c, cmd.data) : this._run(cat, c, cmd, notes);
            if (r === true) {
                done++;
                dirty = true;
            } else if (typeof r === 'string') {
                errors.push(r);
            }
        }
        if (dirty) {
            this._flush(cat);
        }
        return { ok: errors.length === 0, done, errors, ...(notes.length ? { notes } : {}) };
    }

    _run(cat, c, cmd, notes = []) {
        const now = this.now();
        if (cmd.cmd === 'ignore') {
            return this._ignore(cat, c, cmd, notes);
        }
        if (cmd.cmd === 'unignore') {
            return this._unignore(cat, c, cmd);
        }
        const id = this._resolve(c, cmd.id);
        if (id && c.ignored.has(id) && (cmd.cmd === 'add' || cmd.cmd === 'ack')) {
            return `${cmd.cmd}: ${id} is ignored (unignore:${id} first)`;
        }
        if (cmd.cmd === 'add') {
            return this._add(cat, c, id, cmd);
        }
        if (cmd.cmd === 'reopen') {
            return this._reopen(cat, c, id, cmd);
        }
        if (!id) {
            return `${cmd.cmd}: no entry for ${cmd.id}`;
        }
        let e = c.entries.get(id);
        if (cmd.cmd === 'ack') {
            if (!e) {
                // No entry: a live hint the adapter has not remembered (it just
                // appeared, or only the changes are recorded), or a battery changed
                // before any warning came up (#1018). Close it anyway, so the change
                // is recorded and the recheck window covers it too.
                const w = c.watch.get(id);
                const last = this.lastState.get(id);
                const alerting = !!w && !!last && isAlert(w, last.val) === true;
                const lc = alerting ? toTime(last.lc) || toTime(last.ts) : null;
                e = {
                    id,
                    name: (w && w.name) || id,
                    ...(w && w.room ? { room: w.room } : {}),
                    since: lc && lc <= now ? lc : now,
                    last: now,
                    count: 1,
                    active: alerting,
                    snoozedUntil: null,
                    ackedAt: null,
                    ...(alerting ? {} : { preventive: true }),
                };
                if (w) {
                    this._seedLevel(e, w);
                }
                c.entries.set(id, e);
            }
            if (e.ackedAt) {
                return false;
            }
            this._close(cat, c, e, 'ack');
            return true;
        }
        if (!e) {
            return `${cmd.cmd}: no entry for ${cmd.id}`;
        }
        if (cmd.cmd === 'snooze') {
            const days = Number.isFinite(cmd.days) && cmd.days > 0 ? cmd.days : DEFAULT_SNOOZE_DAYS;
            e.snoozedUntil = now + days * DAY_MS;
            return true;
        }
        if (cmd.cmd === 'unsnooze') {
            if (!e.snoozedUntil) {
                return false;
            }
            e.snoozedUntil = null;
            return true;
        }
        if (cmd.cmd === 'remove') {
            c.entries.delete(id);
            if (!e.ackedAt) {
                this._event(cat, 'closed', e, { reason: 'remove' });
            }
            return true;
        }
        return `unknown command ${cmd.cmd}`;
    }

    /**
     * Never remember this datapoint again. An entry it has goes at once — with a
     * closed/ignored event while it was open, so scripts know, but without a history
     * entry: nothing was changed. An id no widget watches is taken as given (it may
     * show up later), with a note in the result.
     *
     * @param cat
     * @param c
     * @param {{id: string}} cmd
     * @param notes collects hints for the command result
     */
    _ignore(cat, c, cmd, notes) {
        const id = this._resolve(c, cmd.id) || cmd.id;
        if (c.ignored.has(id)) {
            return false;
        }
        const e = c.entries.get(id);
        const w = c.watch.get(id);
        if (!e && !w) {
            notes.push(`ignore: ${id} is not watched by any widget right now (ignored anyway)`);
        }
        c.ignored.set(id, { id, name: (e && e.name) || (w && w.name) || id, ignoredAt: this.now() });
        if (e) {
            c.entries.delete(id);
            if (!e.ackedAt) {
                this._event(cat, 'closed', e, { reason: 'ignored' });
            }
        }
        this._flushIgnored(cat);
        return true;
    }

    /**
     * Take an ignore back. The last known value counts again right away, so a
     * datapoint still in alert reappears without waiting for its next report.
     *
     * @param cat
     * @param c
     * @param {{id: string}} cmd
     */
    _unignore(cat, c, cmd) {
        let id = c.ignored.has(cmd.id) ? cmd.id : null;
        if (!id) {
            const lower = cmd.id.toLowerCase();
            id =
                [...c.ignored.keys()].find((k) => {
                    const l = k.toLowerCase();
                    return l === lower || l.startsWith(`${lower}.`) || (l.split('.')[2] || '') === lower;
                }) || null;
        }
        if (!id) {
            return `unignore: ${cmd.id} is not ignored`;
        }
        c.ignored.delete(id);
        this._flushIgnored(cat);
        const w = c.watch.get(id);
        const st = this.lastState.get(id);
        if (w && st) {
            this._onValue(cat, c, w, st, { list: false });
        }
        return true;
    }

    _flushIgnored(cat) {
        this.writeIgnored(cat, this.ignored(cat));
    }

    /**
     * add / import. An entry that already exists keeps its history; an earlier
     * `since` or a higher `count` from the import wins.
     *
     * @param cat
     * @param c
     * @param id
     * @param cmd
     */
    _add(cat, c, id, cmd) {
        const now = this.now();
        const since = toTime(cmd.since) || now;
        const count = Number.isFinite(cmd.count) && cmd.count > 0 ? Math.floor(cmd.count) : 1;
        const key = id || cmd.id;
        const w = id ? c.watch.get(id) : null;
        const existing = c.entries.get(key);
        if (existing && !existing.ackedAt) {
            existing.since = Math.min(existing.since || since, since);
            existing.count = Math.max(existing.count || 1, count);
            if (cmd.name) {
                existing.name = String(cmd.name);
                existing.nameGiven = true;
            }
            if (cmd.room) {
                existing.room = String(cmd.room);
            }
            return true;
        }
        const e = {
            id: key,
            name: cmd.name ? String(cmd.name) : (w && w.name) || key,
            ...(cmd.name ? { nameGiven: true } : {}),
            ...(cmd.room || (w && w.room) ? { room: String(cmd.room || w.room) } : {}),
            since,
            last: toTime(cmd.last) || since,
            count,
            // An import says "this was reported", not "this is low right now". The
            // live value sets it once the datapoint reports.
            active: cmd.active === true,
            snoozedUntil: toTime(cmd.snoozedUntil),
            ackedAt: null,
            ...(id ? {} : { unresolved: true }),
        };
        if (w) {
            this._seedLevel(e, w);
        }
        c.entries.set(key, e);
        return true;
    }

    /**
     * Take a change back ("Wieder öffnen", for one confirmed by mistake): the history
     * entry goes, the list entry is open again. Without a closedAt the newest change
     * of that id is meant. The list entry may be gone already (recheck window over),
     * then it is rebuilt from the history entry.
     *
     * @param cat
     * @param c
     * @param id resolved id, or null
     * @param {{id: string, closedAt?: any}} cmd
     */
    _reopen(cat, c, id, cmd) {
        const at = toTime(cmd.closedAt);
        const lower = String(cmd.id).toLowerCase();
        const idx = c.history.findIndex(
            (h) => (h.id === id || h.id.toLowerCase() === lower) && (at === null || h.closedAt === at),
        );
        if (idx < 0) {
            return `reopen: no change of ${cmd.id}${at !== null ? ` at ${at}` : ''}`;
        }
        const h = c.history[idx];
        c.history.splice(idx, 1);
        // A later change of the same battery counted its lifetime from this one.
        for (const x of c.history) {
            if (x.id === h.id && x.prevClosedAt === h.closedAt) {
                if (h.prevClosedAt) {
                    x.prevClosedAt = h.prevClosedAt;
                } else {
                    delete x.prevClosedAt;
                }
            }
        }
        let e = c.entries.get(h.id);
        if (e && e.ackedAt && e.ackedAt !== h.closedAt) {
            // The list entry belongs to a later round — leave it, the history entry is gone.
            this._flushHistory(cat);
            return true;
        }
        if (!e) {
            e = {
                id: h.id,
                name: h.name || h.id,
                ...(h.room ? { room: h.room } : {}),
                since: h.since || h.closedAt,
                last: h.since || h.closedAt,
                count: h.count || 1,
            };
            if (Number.isFinite(h.levelBefore) && h.unit) {
                e.minLevel = h.levelBefore;
                e.unit = h.unit;
            }
            c.entries.set(h.id, e);
        }
        const ackedAt = e.ackedAt || h.closedAt;
        e.ackedAt = null;
        e.closedBy = undefined;
        e.active = true;
        e.snoozedUntil = null;
        this._flushHistory(cat);
        this._event(cat, 'reopened', e, { reason: 'manual', ackedAt });
        return true;
    }

    /**
     * Old history records into the history: the format of the former battery script
     * ({datenpunkt, ts, seit, name, art: 'gewechselt'}) or this engine's own. A record
     * already there (same id and time) is skipped, so importing twice does no harm.
     *
     * @param cat
     * @param c
     * @param data JSON text or an array
     * @returns {boolean|string} true, false when every record was already there, or the reason nothing was imported
     */
    _import(cat, c, data) {
        let arr = data;
        if (typeof data === 'string') {
            try {
                arr = JSON.parse(data);
            } catch {
                return 'import: not JSON';
            }
        }
        if (arr && !Array.isArray(arr) && typeof arr === 'object') {
            arr = [arr];
        }
        if (!Array.isArray(arr)) {
            return 'import: not a list';
        }
        let added = 0;
        for (const r of arr) {
            if (!r || typeof r !== 'object') {
                continue;
            }
            const raw = String(r.id ?? r.datenpunkt ?? r.dp ?? '').trim();
            const closedAt = toTime(r.closedAt ?? r.ts);
            if (!raw || closedAt === null) {
                continue;
            }
            const id = this._resolve(c, raw) || raw;
            if (c.history.some((h) => h.id === id && h.closedAt === closedAt)) {
                continue;
            }
            const art = String(r.reason ?? r.art ?? '').toLowerCase();
            const w = c.watch.get(id);
            const since = toTime(r.since ?? r.seit);
            const room = r.room ?? r.raum ?? (w && w.room);
            const num = (v) => (Number.isFinite(v) ? v : toNumber(v));
            const before = num(r.levelBefore);
            const after = num(r.levelAfter);
            c.history.push({
                id,
                name: String(r.name || (w && w.name) || id),
                ...(room ? { room: String(room) } : {}),
                ...(since !== null ? { since } : {}),
                closedAt,
                reason: art.startsWith('auto') ? 'auto' : 'ack',
                ...(before !== null && before !== undefined ? { levelBefore: before } : {}),
                ...(after !== null && after !== undefined ? { levelAfter: after } : {}),
                ...(r.unit === '%' || r.unit === 'V' || r.unit === 'mV' ? { unit: r.unit } : {}),
                count: Number.isFinite(r.count) && r.count > 0 ? Math.floor(r.count) : 1,
                imported: true,
            });
            added++;
        }
        if (!added) {
            return false;
        }
        this._relinkHistory(c);
        this._trimHistory(c);
        this._flushHistory(cat);
        this.log.info(`[status] ${cat}: ${added} history entr${added === 1 ? 'y' : 'ies'} imported`);
        return true;
    }

    /**
     * Sort newest first and link each change to the one before it (after an import).
     * An entry whose predecessor is no longer in the history keeps what it had.
     *
     * @param c
     */
    _relinkHistory(c) {
        c.history.sort((a, b) => b.closedAt - a.closedAt);
        const prevOf = new Map();
        for (let i = c.history.length - 1; i >= 0; i--) {
            const h = c.history[i];
            const prev = prevOf.get(h.id);
            if (prev !== undefined) {
                h.prevClosedAt = prev;
            }
            prevOf.set(h.id, h.closedAt);
        }
    }

    // ── housekeeping ─────────────────────────────────────────────────────────

    /**
     * Drop closed entries whose recheck window is over, and registrations of widgets
     * that have not been seen for 30 days. Call it now and then (hourly).
     *
     * @returns {boolean} whether the watch list changed (resubscribe)
     */
    tick() {
        const now = this.now();
        let watchChanged = false;
        for (const [cat, c] of this.cats) {
            let listChanged = false;
            for (const [id, e] of [...c.entries]) {
                if (this._expired(c, e)) {
                    c.entries.delete(id);
                    listChanged = true;
                }
            }
            if (this._dropExcluded(cat)) {
                listChanged = true;
            }
            let srcChanged = false;
            for (const [key, s] of Object.entries(c.sources)) {
                if (!s || now - (s.ts || 0) > SOURCE_TTL_MS) {
                    delete c.sources[key];
                    srcChanged = true;
                }
            }
            if (srcChanged) {
                this._rebuildWatch(cat);
                this.writeSources(cat, c.sources);
                watchChanged = true;
            }
            if (listChanged) {
                this._flush(cat);
            }
            if (this._trimHistory(c)) {
                this._flushHistory(cat);
            }
        }
        return watchChanged;
    }

    /** Entries of one category, oldest first (the order the list state is written in). */
    entries(cat) {
        const c = this.cats.get(cat);
        if (!c) {
            return [];
        }
        return [...c.entries.values()]
            .map((e) => {
                const out = {};
                for (const [k, v] of Object.entries(e)) {
                    if (v !== undefined) {
                        out[k] = v;
                    }
                }
                return out;
            })
            .sort((a, b) => (a.since || 0) - (b.since || 0) || a.id.localeCompare(b.id));
    }

    _flush(cat) {
        this.writeList(cat, this.entries(cat));
    }

    _event(cat, type, e, extra = {}) {
        this.writeEvent(cat, {
            type,
            cat,
            id: e.id,
            name: e.name,
            ...(e.room ? { room: e.room } : {}),
            since: e.since,
            count: e.count,
            ts: this.now(),
            ...extra,
        });
    }
}

module.exports = {
    StatusLatchEngine,
    parseStatusCommand,
    isAlert,
    levelJumped,
    toTime,
    widgetIdFilter,
    isPreviewSource,
    LATCH_CATEGORIES,
    STATUS_STATE_DEFS,
    ACK_GRACE_MS,
    DAY_MS,
};
