'use strict';

/**
 * Amortisation (#1093) in the adapter: results as datapoints, and recording with the price
 * of the moment.
 *
 *   publish  the widget's numbers go to aura.0.payback.<widgetId>.* (savings, progress,
 *            date …), so a gauge, a fill level or a script can use them — computed here,
 *            with every browser closed, by the very code the widget uses (utils/payback.ts
 *            through lib/shared/auraShared.js).
 *   track    every new kWh is valued with the price of its moment: once a minute the
 *            energy since the last round times the price now. A dynamic tariff (evcc's
 *            tariffGrid) is then counted as it was, not today's price for all of the past.
 *            Kept in payback.<widgetId>.tracked (JSON, PaybackTracked plus what the next
 *            round needs); the widget reads it from there.
 *
 * Tracking starts over when the counters change (another datapoint, start reading,
 * correction, feed-in mode): the recorded energy would no longer fit the readings. What
 * was recorded until then is valued like the time before — with the prices entered.
 *
 * The engine is pure: values come in through update()/setMeta(), writes go out through
 * the injected callbacks. main.js only moves data between ioBroker and here.
 */

const shared = require('./shared/auraShared');

const ROUND = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);

/** The result states. `unit: 'currency'` is replaced by the widget's currency. */
/** @type {Record<string, Omit<ioBroker.StateCommon, 'name'>>} */
const PAYBACK_STATE_DEFS = {
    savings: { type: 'number', role: 'value', unit: 'currency', read: true, write: false, def: 0 },
    progress: { type: 'number', role: 'value', unit: '%', read: true, write: false, def: 0 },
    remaining: { type: 'number', role: 'value', unit: 'currency', read: true, write: false, def: 0 },
    invested: { type: 'number', role: 'value', unit: 'currency', read: true, write: false, def: 0 },
    perYear: { type: 'number', role: 'value', unit: 'currency', read: true, write: false, def: 0 },
    returnPct: { type: 'number', role: 'value', unit: '%', read: true, write: false, def: 0 },
    paybackDate: { type: 'number', role: 'value.time', read: true, write: false, def: 0 },
    paidBack: { type: 'boolean', role: 'indicator', read: true, write: false, def: false },
    selfValue: { type: 'number', role: 'value', unit: 'currency', read: true, write: false, def: 0 },
    exportValue: { type: 'number', role: 'value', unit: 'currency', read: true, write: false, def: 0 },
    producedKwh: { type: 'number', role: 'value.energy', unit: 'kWh', read: true, write: false, def: 0 },
    selfKwh: { type: 'number', role: 'value.energy', unit: 'kWh', read: true, write: false, def: 0 },
    exportedKwh: { type: 'number', role: 'value.energy', unit: 'kWh', read: true, write: false, def: 0 },
    systemUseKwh: { type: 'number', role: 'value.energy', unit: 'kWh', read: true, write: false, def: 0 },
    systemUseCost: { type: 'number', role: 'value', unit: 'currency', read: true, write: false, def: 0 },
    co2Kg: { type: 'number', role: 'value', unit: 'kg', read: true, write: false, def: 0 },
    ready: { type: 'boolean', role: 'indicator', read: true, write: false, def: false },
    text: { type: 'string', role: 'text', read: true, write: false, def: '' },
    ts: { type: 'number', role: 'value.time', read: true, write: false, def: 0 },
};
/** @type {Omit<ioBroker.StateCommon, 'name'>} */
const TRACKED_STATE_DEF = { type: 'string', role: 'json', read: true, write: false, def: '' };
const RESULT_KEYS = Object.keys(PAYBACK_STATE_DEFS);
/** Persist the recording at most this often (a restart loses no energy, only the price split of a few minutes). */
const PERSIST_MS = 5 * 60 * 1000;

/** Is this a payback widget the adapter works for? */
function paybackWanted(w) {
    return !!w && w.type === 'payback' && !!w.options && (w.options.publish === true || w.options.track === true);
}

/** The states a widget has: the results when it publishes, `tracked` when it records. */
function paybackKeys(options) {
    const keys = options.publish === true ? [...RESULT_KEYS] : [];
    if (options.track === true) {
        keys.push('tracked');
    }
    return keys;
}

const toNum = (v) => {
    if (typeof v === 'number' && Number.isFinite(v)) {
        return v;
    }
    if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v.replace(',', '.'));
        return Number.isFinite(n) ? n : null;
    }
    return null;
};

class PaybackPublishEngine {
    /**
     * @param {object} io callbacks
     * @param {(widgetId: string, title: string, keys: string[], currency: string) => void} io.ensure create the channel and states
     * @param {(widgetId: string, values: Record<string, any>) => void} io.write write changed values
     * @param {(widgetId: string, keys: string[] | null) => void} io.remove remove states (null: the whole channel)
     * @param {() => number} [io.now] clock
     * @param {{debug: Function, info: Function, warn: Function}} [io.log] logger
     */
    constructor(io) {
        this.io = io;
        this.now = io.now || (() => Date.now());
        this.log = io.log || { debug() {}, info() {}, warn() {} };
        /** @type {Map<string, {id: string, title: string, options: any}>} */
        this.widgets = new Map();
        /** datapoint id → last value */
        this.values = new Map();
        /** datapoint id → common.unit (undefined: object read, no unit) */
        this.units = new Map();
        /** widget id → recording (PaybackTracked + key, lastSelf, lastExport) */
        this.tracked = new Map();
        /** widget id → when `tracked` was last written */
        this.persistedAt = new Map();
        /** widget id → values last written */
        this.written = new Map();
        /** widget id → keys last ensured (as text, with title and currency) */
        this.ensured = new Map();
    }

    /** A recording read back at start (`payback.<id>.tracked`). */
    restoreTracked(widgetId, raw) {
        try {
            const t = typeof raw === 'string' && raw ? JSON.parse(raw) : null;
            if (t && typeof t === 'object' && typeof t.since === 'number' && typeof t.key === 'string') {
                this.tracked.set(widgetId, t);
                this.persistedAt.set(widgetId, this.now());
            }
        } catch {
            /* unreadable: starts over */
        }
    }

    /** The widgets of the stored dashboard (collectWidgets with paybackWanted). */
    setWidgets(map) {
        for (const id of [...this.widgets.keys()]) {
            if (!map.has(id)) {
                this.widgets.delete(id);
                this.tracked.delete(id);
                this.written.delete(id);
                this.ensured.delete(id);
                this.io.remove(id, null);
            }
        }
        for (const [id, w] of map) {
            const before = this.widgets.get(id);
            this.widgets.set(id, w);
            const keys = paybackKeys(w.options);
            if (before) {
                const gone = paybackKeys(before.options).filter((k) => !keys.includes(k));
                if (gone.length) {
                    this.io.remove(id, gone);
                    if (gone.includes('tracked')) {
                        this.tracked.delete(id);
                    }
                    this.written.delete(id);
                    this.ensured.delete(id);
                }
            }
        }
    }

    /** Datapoints to subscribe: counters and price datapoints. */
    watchedIds() {
        const ids = new Set();
        for (const w of this.widgets.values()) {
            for (const c of shared.paybackCounters(w.options)) {
                ids.add(c.datapoint.trim());
            }
            for (const k of ['priceDp', 'feedInDp']) {
                const id = typeof w.options[k] === 'string' ? w.options[k].trim() : '';
                if (id) {
                    ids.add(id);
                }
            }
        }
        return [...ids].filter((id) => !id.includes('{{'));
    }

    /** Counter datapoints whose object (common.unit) is still unread. */
    metaIds() {
        const ids = new Set();
        for (const w of this.widgets.values()) {
            for (const c of shared.paybackCounters(w.options)) {
                if (!this.units.has(c.datapoint.trim())) {
                    ids.add(c.datapoint.trim());
                }
            }
        }
        return [...ids];
    }

    setMeta(id, obj) {
        this.units.set(id, obj && obj.common ? obj.common.unit : undefined);
    }

    update(id, state) {
        this.values.set(id, state ? toNum(state.val) : null);
    }

    /** Counter readings in kWh, and the counters whose unit is unknown. */
    _readings(o) {
        /** @type {Record<string, number | null>} */
        const readings = {};
        const unknownUnits = [];
        for (const c of shared.paybackCounters(o)) {
            const dp = c.datapoint.trim();
            const raw = this.values.has(dp) ? this.values.get(dp) : null;
            const { factor, known } = shared.counterFactor(c, this.units.get(dp));
            readings[c.id] = raw === null || raw === undefined ? null : raw * factor;
            if (this.units.has(dp) && !known) {
                unknownUnits.push(c.id);
            }
        }
        return { readings, unknownUnits };
    }

    _dpValue(o, key) {
        const id = typeof o[key] === 'string' ? o[key].trim() : '';
        return id ? (this.values.has(id) ? this.values.get(id) : null) : undefined;
    }

    /**
     * Book the energy since the last round at the price of now.
     *
     * @returns {boolean} the recording changed
     */
    _book(widgetId, o, readings, price, feedIn, now) {
        if (Object.values(readings).some((v) => v === null) || price === null || feedIn === null) {
            return false;
        }
        const e = shared.paybackEnergy(o, readings);
        const key = shared.paybackCounterKey(o);
        let t = this.tracked.get(widgetId);
        if (!t || t.key !== key) {
            if (t) {
                this.log.info(`[payback] ${widgetId}: counters changed, recording starts over`);
            }
            t = {
                key,
                since: now,
                selfKwh0: e.self,
                exportKwh0: e.exported,
                selfKwh: 0,
                exportKwh: 0,
                selfValue: 0,
                exportValue: 0,
                useKwh0: e.systemUse,
                useKwh: 0,
                useValue: 0,
                lastSelf: e.self,
                lastExport: e.exported,
                lastProduced: e.produced,
                lastUse: e.systemUse,
            };
            this.tracked.set(widgetId, t);
            return true;
        }
        const dSelf = e.self - t.lastSelf;
        const dExport = e.exported - t.lastExport;
        const dProduced = e.produced - (typeof t.lastProduced === 'number' ? t.lastProduced : e.produced);
        const dUse = e.systemUse - (typeof t.lastUse === 'number' ? t.lastUse : e.systemUse);
        if (dSelf === 0 && dExport === 0 && dUse === 0) {
            return false;
        }
        // A counter that went down was reset or replaced: nothing to book, carry on from here.
        if (dExport < -0.001 || dProduced < -0.001 || dUse < -0.001) {
            this.log.info(`[payback] ${widgetId}: a counter went down, not booked`);
        } else {
            t.selfKwh += dSelf;
            t.exportKwh += dExport;
            t.selfValue += dSelf * price;
            t.exportValue += dExport * feedIn;
            t.useKwh = (t.useKwh || 0) + dUse;
            t.useValue = (t.useValue || 0) + dUse * price;
        }
        t.lastSelf = e.self;
        t.lastExport = e.exported;
        t.lastProduced = e.produced;
        t.lastUse = e.systemUse;
        return true;
    }

    /** One round: record, compute, write what changed. Once a minute from main.js. */
    tick() {
        const now = this.now();
        for (const [id, w] of this.widgets) {
            try {
                this._tickWidget(id, w, now);
            } catch (e) {
                this.log.warn(`[payback] ${id}: ${e.message}`);
            }
        }
    }

    _tickWidget(id, w, now) {
        const o = w.options;
        const keys = paybackKeys(o);
        const currency = (typeof o.currency === 'string' && o.currency.trim()) || '€';
        const ensureKey = JSON.stringify([w.title, currency, keys]);
        if (this.ensured.get(id) !== ensureKey) {
            this.io.ensure(id, w.title, keys, currency);
            this.ensured.set(id, ensureKey);
        }
        const { readings, unknownUnits } = this._readings(o);
        const priceFromDp = this._dpValue(o, 'priceDp');
        const feedInFromDp = this._dpValue(o, 'feedInDp');
        const out = {};

        if (o.track === true) {
            const mode = o.feedInMode || 'tariff';
            const price = priceFromDp !== undefined ? priceFromDp : toNum(o.price);
            const feedIn = mode !== 'tariff' ? 0 : feedInFromDp !== undefined ? feedInFromDp : toNum(o.feedIn);
            const changed = this._book(id, o, readings, price, feedIn, now);
            const t = this.tracked.get(id);
            const last = this.persistedAt.get(id) || 0;
            if (t && changed && (now - last >= PERSIST_MS || t.since === now)) {
                out.tracked = JSON.stringify(t);
                this.persistedAt.set(id, now);
            }
        }

        if (o.publish === true) {
            const r = shared.computePayback({
                options: o,
                readings,
                unknownUnits,
                priceFromDp,
                feedInFromDp,
                tracked: o.track === true ? this.tracked.get(id) || null : null,
                now,
            });
            const vals = {
                savings: ROUND(r.savings),
                progress: r.progress === null ? null : ROUND(r.progress * 100, 1),
                remaining: ROUND(r.remaining),
                invested: ROUND(r.invested),
                perYear: ROUND(r.perYear),
                returnPct: ROUND(r.returnPct, 2),
                paybackDate: r.paybackDate === null ? 0 : Math.round(r.paybackDate / 86400000) * 86400000,
                paidBack: r.paidBack,
                selfValue: ROUND(r.selfValue),
                exportValue: ROUND(r.exportValue),
                producedKwh: ROUND(r.producedKwh, 1),
                selfKwh: ROUND(r.selfKwh, 1),
                exportedKwh: ROUND(r.exportedKwh, 1),
                systemUseKwh: ROUND(r.systemUseKwh, 1),
                systemUseCost: ROUND(r.systemUseCost),
                co2Kg: ROUND(r.co2Kg, 0),
                ready: r.ready,
            };
            vals.text = r.ready ? textLine(r, currency) : r.missing.length ? `missing: ${r.missing.join(', ')}` : '';
            const prev = this.written.get(id) || {};
            const changed = Object.keys(vals).filter((k) => prev[k] !== vals[k]);
            if (changed.length) {
                for (const k of changed) {
                    out[k] = vals[k];
                }
                out.ts = now;
                this.written.set(id, vals);
            }
        }
        if (Object.keys(out).length) {
            this.io.write(id, out);
        }
    }

    /** Write every recording now (adapter stops). */
    flush() {
        for (const [id, t] of this.tracked) {
            const w = this.widgets.get(id);
            if (w && w.options.track === true) {
                this.io.write(id, { tracked: JSON.stringify(t) });
            }
        }
    }
}

/** "48 % · 9591 € of 20000 € · 08/2039" — the same in every language, for a message. */
function textLine(r, currency) {
    const money = (v) => `${Math.round(v)} ${currency}`;
    const pct = `${Math.round(Math.max(0, r.progress) * 100)} %`;
    let date = '';
    if (r.paybackDate !== null) {
        const d = new Date(r.paybackDate);
        date = ` · ${r.paidBack ? '✓ ' : ''}${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    }
    return `${pct} · ${money(r.savings)} / ${money(r.invested)}${date}`;
}

module.exports = {
    PaybackPublishEngine,
    PAYBACK_STATE_DEFS,
    TRACKED_STATE_DEF,
    paybackWanted,
    paybackKeys,
    textLine,
};
