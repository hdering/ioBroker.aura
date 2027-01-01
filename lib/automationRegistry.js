'use strict';

/**
 * Schaltzentrale (#1096): every Zeitschaltuhr and Countdown of the dashboard in one list, for the `automation` widget.
 *
 * The adapter runs both (main.js _timerTick, lib/countdowns.js) but only knows them by their backend key
 * (`timers.<key>`, `countdowns.<key>`). This module joins those keys with the stored configuration, so each entry
 * names where it sits (layout, section, tab, popup view, device card) and what it switches, and writes the result to
 * `automations.registry`. Live values (enabled, nextRun, countdown state) are NOT part of it: the widget subscribes to
 * the entry's own states, the registry only changes when the configuration or the set of keys does.
 *
 * Keys follow the frontend (src-vis/utils/templateInstanceKey.ts): a plain widget publishes under the last segment
 * of options.stateBaseId, a widget inside a device card or a popup view under `<base>_<fnv(targets)>`, one per device.
 * Device cards are resolved here; a popup view's devices are only known when it opens, so its keys are matched by
 * base.
 *
 * - A key with no widget in config.dashboard but one in the PIN vault becomes `protected: true` without name or place
 *   (the registry is socket-readable, the vault is not).
 * - A key with no widget anywhere is left out (a deleted widget whose states remain).
 * - A widget whose key was never published (its widget has not been rendered yet) is listed with
 *   `published: false`, so the Schaltzentrale can say why it does not switch.
 */

const shared = require('./shared/auraShared');
const { parseConfig, deviceCardVars } = require('./stateUsages');
const { parseAutomationConfig } = require('./automationConfig');

const REGISTRY_VERSION = 1;

/** FNV-1a, base36 - src-vis/utils/templateInstanceKey.ts hashKey */
function hashKey(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
}

/** Base key of a backend key - itself for a plain widget */
function instanceBase(key) {
    return String(key).split('_')[0];
}

/** @param {any} v a value @returns {string} trimmed text or '' */
function str(v) {
    return typeof v === 'string' ? v.trim() : '';
}

/** What a timer writes: targetDp plus extraTargetDps - src-vis/utils/timerStatus.ts timerTargets */
function timerTargets(o) {
    const opts = o || {};
    const extra = Array.isArray(opts.extraTargetDps) ? opts.extraTargetDps : [];
    return [...new Set([opts.targetDp, ...extra].map(str).filter(Boolean))];
}

/** @param {'timer' | 'countdown'} kind @param {any} o options @returns {string[]} what a widget switches */
function targetsOf(kind, o) {
    if (kind === 'timer') {
        return timerTargets(o);
    }
    const t = str(o && o.targetDp);
    return t ? [t] : [];
}

/**
 * The key a widget publishes under, as the frontend computes it (TimerWidget / CountdownWidget backendKey)
 *
 * @param {'timer' | 'countdown'} kind the widget type
 * @param {any} o the options, `{{…}}` already substituted for a device card
 * @param {boolean} perDevice inside a device card
 * @returns {string | null} null: nothing published (yet)
 */
function backendKeyOf(kind, o, perDevice) {
    const base =
        str(o && o.stateBaseId)
            .split('.')
            .pop() || '';
    if (!base) {
        return null;
    }
    if (!perDevice) {
        return base;
    }
    if (kind === 'timer') {
        const targets = timerTargets(o);
        if (!targets.length || targets.some((t) => t.includes('{{'))) {
            return null;
        }
        return `${base}_${hashKey(targets.join('|'))}`;
    }
    const target = str(o.targetDp);
    const trigger = str(o.triggerDp);
    if (target.includes('{{') || trigger.includes('{{')) {
        return null;
    }
    const parts = [target, trigger].filter(Boolean);
    return parts.length ? `${base}_${hashKey(parts.join('|'))}` : base;
}

/** @param {any} w a widget @returns {'timer' | 'countdown' | null} */
function kindOf(w) {
    if (!w || typeof w !== 'object') {
        return null;
    }
    if (w.type === 'timer') {
        return 'timer';
    }
    if (w.type === 'countdown' && (w.options || {}).source !== 'datapoint') {
        return 'countdown';
    }
    return null;
}

/**
 * Base keys of the timers and countdowns inside the PIN vault
 *
 * @param {unknown} root vault content (vault.load().sections)
 * @returns {Set<string>} base keys
 */
function protectedBases(root) {
    const out = new Set();
    const walk = (node, depth) => {
        if (!node || typeof node !== 'object' || depth > 60) {
            return;
        }
        if (Array.isArray(node)) {
            for (const x of node) {
                walk(x, depth + 1);
            }
            return;
        }
        if (kindOf(node)) {
            const base = str(node.options && node.options.stateBaseId)
                .split('.')
                .pop();
            if (base) {
                out.add(base);
            }
        }
        for (const v of Object.values(node)) {
            walk(v, depth + 1);
        }
    };
    walk(root, 0);
    return out;
}

/**
 * Scripts released in automation widgets (options.scripts), in order of first appearance
 *
 * @param {{ layouts: any[], defs: Record<string, any[]>, views: any[] }} trees parsed configuration
 * @returns {string[]} script ids (script.js.*)
 */
function collectWidgetScripts(trees) {
    const out = new Set();
    const walk = (node, depth) => {
        if (!node || typeof node !== 'object' || depth > 60) {
            return;
        }
        if (Array.isArray(node)) {
            for (const x of node) {
                walk(x, depth + 1);
            }
            return;
        }
        if (node.type === 'automation' && node.options && Array.isArray(node.options.scripts)) {
            for (const sc of node.options.scripts) {
                const id = str(sc && typeof sc === 'object' ? sc.id : sc);
                if (id.startsWith('script.js.')) {
                    out.add(id);
                }
            }
        }
        for (const v of Object.values(node)) {
            walk(v, depth + 1);
        }
    };
    walk([trees.layouts, trees.defs, trees.views], 0);
    return [...out];
}

/**
 * Room of a datapoint: the first enum.rooms entry naming it or one of its parents
 *
 * @param {string} id datapoint id
 * @param {Map<string, string[]>} rooms member id → room names
 * @returns {string} room name or ''
 */
function roomOf(id, rooms) {
    if (!id || !rooms || !rooms.size) {
        return '';
    }
    const parts = id.split('.');
    for (let i = parts.length; i >= 2; i--) {
        const hit = rooms.get(parts.slice(0, i).join('.'));
        if (hit && hit.length) {
            return hit[0];
        }
    }
    return '';
}

/**
 * Every place a timer or countdown widget sits in the configuration
 *
 * @param {{ layouts: any[], defs: Record<string, any[]>, views: any[], free?: any[] }} trees parsed configuration
 * @returns {{ kind: 'timer' | 'countdown', key: string | null, base: string, popup: boolean, widget: any,
 *   place: any }[]} occurrences
 */
function collectOccurrences(trees) {
    const out = [];
    const defs = trees.defs || {};

    /**
     * @param {any} w stored widget
     * @param {any} place location
     * @param {Record<string, string> | null} vars device card tokens
     * @param {Set<string>} hosts defIds on the way, against self-containing defs
     * @param {boolean} popup inside a popup view
     */
    const visit = (w, place, vars, hosts, popup) => {
        if (!w || typeof w !== 'object') {
            return;
        }
        const widget = vars ? shared.substituteWidget(w, vars) : w;
        const kind = kindOf(w);
        if (kind) {
            const base =
                str(w.options && w.options.stateBaseId)
                    .split('.')
                    .pop() || '';
            if (base) {
                const perDevice = !!vars;
                out.push({
                    kind,
                    key: popup ? null : backendKeyOf(kind, widget.options || {}, perDevice),
                    base,
                    popup,
                    widget,
                    place: { ...place, widgetId: String(w.id || '') },
                });
            }
        }
        if (shared.hostsGroupDef(w) && !hosts.has(w.options.defId)) {
            const defId = w.options.defId;
            const isCard = w.type === 'devicecard';
            const childVars = isCard ? deviceCardVars(widget) : vars;
            const childPlace = isCard
                ? { ...place, card: shared.stripDpTokens(str(widget.title)) || str(widget.datapoint) }
                : place;
            for (const child of Array.isArray(defs[defId]) ? defs[defId] : []) {
                visit(child, childPlace, childVars, new Set(hosts).add(defId), popup);
            }
        }
    };

    for (const layout of Array.isArray(trees.layouts) ? trees.layouts : []) {
        const sections = layout && Array.isArray(layout.sections) ? layout.sections.filter(Boolean) : [];
        for (const section of sections) {
            for (const tab of Array.isArray(section.tabs) ? section.tabs.filter(Boolean) : []) {
                const place = {
                    layoutId: String(layout.id || ''),
                    layout: str(layout.name) || str(layout.slug),
                    layoutSlug: str(layout.slug),
                    sectionId: String(section.id || ''),
                    section: sections.length > 1 ? str(section.name) || str(section.slug) : '',
                    sectionSlug: sections.length > 1 ? str(section.slug) : '',
                    tabId: String(tab.id || ''),
                    tab: str(tab.name) || str(tab.slug),
                    tabSlug: str(tab.slug),
                };
                for (const w of Array.isArray(tab.widgets) ? tab.widgets : []) {
                    visit(w, place, null, new Set(), false);
                }
            }
        }
    }
    for (const view of Array.isArray(trees.views) ? trees.views : []) {
        const place = { popupId: String((view && view.id) || ''), popup: str(view && view.name) || '' };
        for (const w of view && Array.isArray(view.widgets) ? view.widgets : []) {
            visit(w, place, null, new Set(), true);
        }
    }
    // Timers and countdowns created in the Schaltzentrale widget, without a widget on a tab (config.automations).
    for (const w of Array.isArray(trees.free) ? trees.free : []) {
        visit(w, { free: true }, null, new Set(), false);
    }
    return out;
}

/**
 * The registry
 *
 * @param {{ layouts: any[], defs: Record<string, any[]>, views: any[], free?: any[] }} trees parsed configuration
 * @param {object} live what the adapter runs
 * @param {Map<string, any>} live.timers published timer key → payload of timers.<key>.config
 * @param {Map<string, any>} live.countdowns published countdown key → payload of countdowns.<key>.config
 * @param {Set<string>} [live.protectedBases] base keys found in the PIN vault
 * @param {Map<string, string[]>} [live.rooms] enum.rooms member → room names
 * @param {string[]} [live.scripts] script ids released in automation widgets (collectWidgetScripts)
 * @param {Map<string, string>} [live.scriptNames] script id → object name, for the scripts that exist
 * @returns {{ v: number, items: any[] }} the value of automations.registry (without ts)
 */
function collectAutomations(trees, live) {
    const occurrences = collectOccurrences(trees);
    const vaulted = live.protectedBases || new Set();
    const rooms = live.rooms || new Map();
    const items = [];

    for (const kind of /** @type {const} */ (['timer', 'countdown'])) {
        const published = kind === 'timer' ? live.timers : live.countdowns;
        const mine = occurrences.filter((o) => o.kind === kind);
        const byKey = new Map();
        const popupByBase = new Map();
        for (const o of mine) {
            if (o.popup) {
                if (!popupByBase.has(o.base)) {
                    popupByBase.set(o.base, o);
                }
            } else if (o.key && !byKey.has(o.key)) {
                byKey.set(o.key, o);
            }
        }
        const matched = new Set();

        for (const [key, payload] of published) {
            const p = payload && typeof payload === 'object' ? payload : {};
            const base = instanceBase(key);
            // A plain widget and a device card are found by their exact key; a popup view's devices only by base.
            // A device key nothing computes any more (the card's datapoint changed) is a leftover and left out.
            const occ = byKey.get(key) || (key !== base ? popupByBase.get(base) : undefined);
            const ownTargets = targetsOf(kind, p);
            const targets = ownTargets.length ? ownTargets : occ ? targetsOf(kind, occ.widget.options) : [];
            if (occ) {
                matched.add(occ);
                const widgetTitle = shared.stripDpTokens(str(occ.widget.title));
                items.push({
                    kind,
                    key,
                    title: str(p.title) && key !== base ? str(p.title) : widgetTitle || str(p.title),
                    targets,
                    room: roomOf(targets[0] || '', rooms),
                    location: occ.place,
                    published: true,
                    ...(kind === 'timer' ? { events: Array.isArray(p.events) ? p.events.length : 0 } : {}),
                });
                continue;
            }
            if (vaulted.has(base) && !byKey.has(key)) {
                items.push({
                    kind,
                    key,
                    title: '',
                    targets: [],
                    room: '',
                    location: null,
                    protected: true,
                    published: true,
                });
            }
            // else: no widget anywhere any more - left out
        }

        for (const o of mine) {
            if (matched.has(o) || o.popup) {
                continue;
            }
            // A plain widget is matched once; another device of the same card may still be unpublished.
            if (o.key && published.has(o.key)) {
                continue;
            }
            const targets = targetsOf(kind, o.widget.options);
            items.push({
                kind,
                key: o.key || o.base,
                title: shared.stripDpTokens(str(o.widget.title)),
                targets,
                room: roomOf(targets[0] || '', rooms),
                location: o.place,
                published: false,
                ...(kind === 'timer'
                    ? {
                          events: Array.isArray(o.widget.options && o.widget.options.events)
                              ? o.widget.options.events.length
                              : 0,
                      }
                    : {}),
            });
        }
    }
    // Released scripts (#1096 phase 3): switched on and off through setScriptEnabled.
    const names = live.scriptNames || new Map();
    // Each widget shows only its own (options.scripts) and may name them itself.
    for (const id of live.scripts || []) {
        items.push({
            kind: 'script',
            key: id,
            title: names.get(id) || id.slice('script.js.'.length),
            targets: [id],
            room: roomOf(id, rooms),
            location: { free: true },
            // A released script that was deleted or renamed in the javascript adapter
            published: names.has(id),
        });
    }
    return { v: REGISTRY_VERSION, items };
}

/**
 * Keeps automations.registry current
 *
 * @param {object} deps dependencies
 * @param {() => Promise<{ dashboard: unknown, groupDefs: unknown, popupConfig: unknown, automations?: unknown }>}
 *   deps.readConfig the config states the registry reads
 * @param {(ids: string[]) => Promise<Map<string, string>>} [deps.scriptNames] names of the scripts that exist
 * @param {() => { timers: Map<string, any>, countdowns: Map<string, any> }} deps.live what the adapter runs
 * @param {() => unknown} deps.vault the vault sections, or null
 * @param {() => Promise<Map<string, string[]>>} deps.rooms enum.rooms
 * @param {(value: string) => Promise<void>} deps.write writes automations.registry
 * @param {{ setTimeout: Function, clearTimeout: Function }} deps.timers adapter timers
 * @param {{ debug: Function, warn: Function }} deps.log logger
 */
function createAutomationRegistry({ readConfig, live, vault, rooms, write, timers, log, scriptNames }) {
    let timer = null;
    let last = '';
    let running = Promise.resolve();
    /** @type {string[]} script ids released in automation widgets, as of the last rebuild */
    let scripts = [];

    async function rebuild() {
        const [cfg, roomMap] = await Promise.all([readConfig(), rooms().catch(() => new Map())]);
        let vaultRoot = null;
        try {
            vaultRoot = vault();
        } catch {
            vaultRoot = null;
        }
        const now = live();
        const auto = parseAutomationConfig(cfg.automations);
        const parsed = parseConfig(cfg);
        scripts = collectWidgetScripts(parsed);
        const names = scriptNames ? await scriptNames(scripts).catch(() => new Map()) : new Map();
        const result = collectAutomations(
            { ...parsed, free: auto.items },
            {
                timers: now.timers,
                countdowns: now.countdowns,
                protectedBases: protectedBases(vaultRoot),
                rooms: roomMap,
                scripts,
                scriptNames: names,
            },
        );
        const json = JSON.stringify(result);
        if (json === last) {
            return;
        }
        last = json;
        await write(JSON.stringify({ ...result, ts: Date.now() }));
        log.debug(`[automations] registry: ${result.items.length} entr${result.items.length === 1 ? 'y' : 'ies'}`);
    }

    /** Something the registry depends on changed: rebuild after a quiet second */
    function schedule(delayMs = 1000) {
        if (timer) {
            timers.clearTimeout(timer);
        }
        timer = timers.setTimeout(() => {
            timer = null;
            running = running
                .then(rebuild)
                .catch((e) => log.warn(`[automations] registry not built: ${e instanceof Error ? e.message : e}`));
        }, delayMs);
    }

    function dispose() {
        if (timer) {
            timers.clearTimeout(timer);
            timer = null;
        }
    }

    return {
        schedule,
        rebuild: () => (running = running.then(rebuild)),
        dispose,
        /** Script ids released in automation widgets ("pause all" stops them) */
        scriptIds: () => scripts.slice(),
    };
}

module.exports = {
    REGISTRY_VERSION,
    backendKeyOf,
    collectAutomations,
    collectOccurrences,
    collectWidgetScripts,
    createAutomationRegistry,
    hashKey,
    protectedBases,
    roomOf,
};
