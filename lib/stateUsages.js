'use strict';

/**
 * Where the dashboards use states - the answer to the message `getStateUsages`, which admin sends to every instance
 * with `common.supportedMessages.stateUsages`. admin shows it in the object editor (tab "Usage"), as markers in the
 * object tree and before an object is deleted.
 *
 *     sendTo('aura.0', 'getStateUsages', { ids?, lang? })
 *       → { version: 1, usages: [{ id, pattern?, access, where, objectId, link, active? }] }
 *
 * Walks the places the broken-datapoint check and the datapoint search walk (src-vis/utils/dpRefs.ts): the widgets of
 * every tab and popup view and the children of groups, panels and device cards - those resolved per card - plus the
 * conditions and badges of tabs and sections. A usage is a datapoint field (`datapoint`, `…Dp`, `…Datapoint`, list
 * rows, cells) or a `{id}` / `[[id]]` binding in a text. One usage per id and widget, with what the widget does there.
 *
 * Only what config.dashboard holds: the content of PIN-protected views stays in the vault - this message is open to
 * every socket client that may use sendTo, the dashboards included.
 *
 * admin asks without ids whenever its object browser opens, so the analysis is kept until one of the three config
 * states changes (`invalidate`).
 */

const shared = require('./shared/auraShared');
const { EXPECT, writeRefs, isDpPlaceholder } = require('./mcp/dpFit');

/** @typedef {'read' | 'write' | 'trigger'} StateUsageAccess */

/**
 * One usage as admin expects it (`StateUsage` of js-controller 8)
 *
 * @typedef {object} StateUsage
 * @property {string} id the ID, or the pattern if `pattern` is set
 * @property {boolean} [pattern] `*` stands for any text
 * @property {StateUsageAccess[]} [access] what the widget does with it
 * @property {string[]} where place in the requested language, coarse to fine
 * @property {string} [objectId] the config state that holds the widget
 * @property {string} [link] the widget in the Aura editor, with the placeholders of common.localLinks
 * @property {boolean} [active] false on a disabled tab
 */

/** In this order in the answer */
const ACCESS_ORDER = ['read', 'write', 'trigger'];

/** Fields a click, a drag or the adapter writes, which the widget does not show */
const WRITE_FIELDS = new Set([
    // shutter in "taster" / "move" mode, shutter rows of a list
    'openDp',
    'closeDp',
    'stopDp',
    'moveDp',
    'shutterUpDp',
    'shutterDownDp',
    'shutterStopDp',
    // media player buttons
    'playDp',
    'pauseDp',
    'nextDp',
    'prevDp',
    // click on a status item, alarm buttons, camera, confirmation of a message
    'writeDp',
    'quitDp',
    'panicDp',
    'delayDp',
    'pinDp',
    'talkDp',
    'wakeUpDp',
    'ackDp',
    // door lock: one command datapoint, or one per action
    'lockCommandDp',
    'cmdLockDp',
    'cmdUnlockDp',
    'cmdOpenDp',
    // what the adapter writes for a timer or a countdown, the answer of an HTTP request
    'targetDp',
    'extraTargetDps',
    'responseDatapoint',
]);

/** Fields the widget shows and sets */
const READ_WRITE_FIELDS = new Set([
    // light
    'switchDp',
    'brightnessDp',
    'colorDp',
    'colorHexDp',
    'hueDp',
    'saturationDp',
    'temperatureDp',
    'effectDp',
    'rDp',
    'gDp',
    'bDp',
    // shutter slats
    'tiltDp',
    'shutterTiltDp',
    // air conditioner
    'powerDp',
    'modeDp',
    'targetTempDp',
    'fanSpeedDp',
    'fanSpeedFixedDp',
    'vaneHDp',
    'vaneVDp',
    'boostDp',
    'ecoDp',
    // setpoint of the climate widget
    'targetDatapoint',
    // media player
    'volumeDp',
    'muteDp',
    'repeatDp',
    'shuffleDp',
    // alarm (own datapoints), thermostat popup, web component
    'stateDp',
    'onOffDp',
    'presenceDp',
    'setpointDp',
    'wcValueDp',
    // chart navigation
    'navDateDp',
    'navRangeDp',
    'navEndDp',
    'echartNavDateDp',
    'echartNavRangeDp',
    'echartNavEndDp',
]);

/** Fields whose change starts something: a countdown, a reload, a step of the chart */
const TRIGGER_FIELDS = new Set(['triggerDp', 'reloadDp', 'wakeUpReadyDp', 'navCommandDp', 'echartNavCommandDp']);

/** Cells of a custom grid that control their `dpId` */
const CELL_ACCESS = { switch: ['read', 'write'], slider: ['read', 'write'], button: ['write'] };

/** The lock actions and the field of each one's own command datapoint (src-vis/utils/lock.ts WRITE_KEYS) */
const LOCK_ACTIONS = [
    ['allowLock', 'cmdLockDp'],
    ['allowUnlock', 'cmdUnlockDp'],
    ['allowOpen', 'cmdOpenDp'],
];

/**
 * Whether a lock writes to its state datapoint: an allowed action without its own command datapoint falls back to
 * lockCommandDp, and without that to the state datapoint (src-vis/utils/lock.ts lockWriteFor)
 *
 * @param {any} o the options of the lock
 */
function lockWritesState(o) {
    if (typeof o.lockCommandDp === 'string' && o.lockCommandDp.trim()) {
        return false;
    }
    return LOCK_ACTIONS.some(([allow, dp]) => o[allow] !== false && !(typeof o[dp] === 'string' && o[dp].trim()));
}

/** A placeholder in an id is filled at runtime; the id is a pattern then, if at least `adapter.instance.` is fixed */
const TEMPLATE_HEAD = /^[\w-]+\.\d+\./;

/** Top-level widget fields that hold no text of the user */
const SKIP_TOP = new Set(['id', 'type', 'layout', 'gridPos']);

const WORDS = {
    layout: {
        en: 'Layout',
        de: 'Layout',
        ru: 'Макет',
        pt: 'Layout',
        nl: 'Lay-out',
        fr: 'Mise en page',
        it: 'Layout',
        es: 'Diseño',
        pl: 'Układ',
        uk: 'Макет',
        'zh-cn': '布局',
    },
    section: {
        en: 'Section',
        de: 'Bereich',
        ru: 'Раздел',
        pt: 'Secção',
        nl: 'Sectie',
        fr: 'Section',
        it: 'Sezione',
        es: 'Sección',
        pl: 'Sekcja',
        uk: 'Розділ',
        'zh-cn': '区域',
    },
    tab: {
        en: 'Tab',
        de: 'Tab',
        ru: 'Вкладка',
        pt: 'Separador',
        nl: 'Tabblad',
        fr: 'Onglet',
        it: 'Scheda',
        es: 'Pestaña',
        pl: 'Karta',
        uk: 'Вкладка',
        'zh-cn': '标签页',
    },
    popup: {
        en: 'Popup',
        de: 'Popup',
        ru: 'Всплывающее окно',
        pt: 'Pop-up',
        nl: 'Pop-up',
        fr: 'Fenêtre pop-up',
        it: 'Popup',
        es: 'Ventana emergente',
        pl: 'Okno pop-up',
        uk: 'Спливне вікно',
        'zh-cn': '弹窗',
    },
    widget: {
        en: 'Widget',
        de: 'Widget',
        ru: 'Виджет',
        pt: 'Widget',
        nl: 'Widget',
        fr: 'Widget',
        it: 'Widget',
        es: 'Widget',
        pl: 'Widżet',
        uk: 'Віджет',
        'zh-cn': '小部件',
    },
};

function word(kind, lang) {
    return WORDS[kind][lang] || WORDS[kind].en;
}

/**
 * A stored value as the id or pattern it stands for, or null when it is no id: a `{{dp}}` placeholder, a separator
 * row, free text. The JSON path of `id?path` is cut off.
 *
 * @param {unknown} value the stored value
 * @returns {{ id: string, pattern?: boolean } | null} the id
 */
function toRef(value) {
    if (typeof value !== 'string') {
        return null;
    }
    let id = value.trim();
    if (!id || isDpPlaceholder(id)) {
        return null;
    }
    id = shared.splitDpRef(id).id.trim();
    // `daikin.0.{mode}.fan` (air conditioner, #701): the mode is filled in live
    if (/\{\w+\}/.test(id)) {
        if (!TEMPLATE_HEAD.test(id)) {
            return null;
        }
        id = id.replace(/\{\w+\}/g, '*');
    }
    if (!id.includes('.') || /[\s{}[\]]/.test(id)) {
        return null;
    }
    return id.includes('*') ? { id, pattern: true } : { id };
}

/**
 * The ids a text reads: `{id}` bindings and expressions, `[[id]]` tokens
 *
 * @param {string} text the text
 */
function textRefs(text) {
    const out = [];
    if (text.includes('{')) {
        out.push(...shared.extractTemplateDpRefs(text));
    }
    if (text.includes('[[')) {
        out.push(...shared.dpTokenRefs(text));
    }
    return out;
}

function getAt(obj, path) {
    return path.reduce((o, key) => (o && typeof o === 'object' ? o[key] : undefined), obj);
}

/**
 * What a widget does with one of its datapoint fields
 *
 * @param {any} widget the widget
 * @param {(string|number)[]} path where the field sits, e.g. ['options', 'chips', 2, 'dp']
 * @returns {StateUsageAccess[]} the access
 */
function fieldAccess(widget, path) {
    const key = path[path.length - 1];
    const o = widget.options || {};
    if (path.length === 1 && key === 'datapoint') {
        if (widget.type === 'lock') {
            return lockWritesState(o) ? ['read', 'write'] : ['read'];
        }
        return EXPECT[widget.type] && EXPECT[widget.type].writes ? ['read', 'write'] : ['read'];
    }
    // The active panel follows the datapoint and, unless switched off, a swipe sets it; the active flag of an
    // alarm mode (options.modes[].activeDp) is only shown
    if (key === 'activeDp') {
        return path.length === 2 && widget.type === 'panels' && o.activeDpWrite !== false
            ? ['read', 'write']
            : ['read'];
    }
    if (typeof key !== 'string') {
        return ['read'];
    }
    if (WRITE_FIELDS.has(key)) {
        return ['write'];
    }
    if (READ_WRITE_FIELDS.has(key)) {
        return ['read', 'write'];
    }
    if (TRIGGER_FIELDS.has(key)) {
        return ['trigger'];
    }
    if (key === 'dp') {
        const parent = getAt(widget, path.slice(0, -1)) || {};
        // A chip, a carousel item or an action button writes its value; one with an active value also shows it
        if (parent.value !== undefined) {
            return parent.activeValue !== undefined ? ['read', 'write'] : ['write'];
        }
        // A status item with a toggle writes to its own datapoint, unless it names another one
        if (parent.action === 'toggle' && !parent.writeDp) {
            return ['read', 'write'];
        }
    }
    return ['read'];
}

/**
 * The fields of a widget that hold datapoints beyond forEachDpField: `dpId` of the custom grid cells and the
 * further targets of a timer.
 *
 * @param {any} widget the widget
 * @param {(value: unknown, access: StateUsageAccess[]) => void} fn called per field
 */
function forEachExtraField(widget, fn) {
    const walk = (obj, depth) => {
        if (!obj || typeof obj !== 'object' || depth > 20) {
            return;
        }
        if (Array.isArray(obj)) {
            obj.forEach((item) => walk(item, depth + 1));
            return;
        }
        if (typeof obj.dpId === 'string') {
            fn(obj.dpId, CELL_ACCESS[obj.type] || ['read']);
        }
        for (const [key, val] of Object.entries(obj)) {
            if (key === 'extraTargetDps' && Array.isArray(val)) {
                val.forEach((id) => fn(id, ['write']));
            } else if (val && typeof val === 'object') {
                walk(val, depth + 1);
            }
        }
    };
    walk(widget.options, 0);
}

/**
 * Every text of a widget the user wrote, which may hold bindings
 *
 * @param {any} widget the widget
 * @param {(text: string) => void} fn called per text
 */
function forEachText(widget, fn) {
    const walk = (val, depth) => {
        if (typeof val === 'string') {
            fn(val);
        } else if (val && typeof val === 'object' && depth < 30) {
            for (const v of Object.values(val)) {
                walk(v, depth + 1);
            }
        }
    };
    for (const [key, val] of Object.entries(widget)) {
        if (!SKIP_TOP.has(key)) {
            walk(val, 0);
        }
    }
}

/**
 * The ids one widget uses, each with what the widget does with it
 *
 * @param {any} widget the widget, placeholders already resolved
 * @returns {Map<string, { id: string, pattern?: boolean, access: Set<StateUsageAccess> }>} by id
 */
function widgetRefs(widget) {
    const found = new Map();
    const add = (value, access) => {
        const ref = toRef(value);
        if (!ref) {
            return;
        }
        const key = `${ref.pattern ? '*' : ''}${ref.id}`;
        let entry = found.get(key);
        if (!entry) {
            entry = { ...ref, access: new Set() };
            found.set(key, entry);
        }
        access.forEach((a) => entry.access.add(a));
    };
    shared.forEachDpField(widget, (path, value) => add(value, fieldAccess(widget, path)));
    forEachExtraField(widget, add);
    // The rows of a list, the limits of a fill level, the channels of a lamp (lib/mcp/dpFit.js)
    for (const ref of writeRefs(widget)) {
        add(ref.id, ['write']);
    }
    forEachText(widget, (text) => textRefs(text).forEach((ref) => add(ref, ['read'])));
    return found;
}

/** `{{dp}}` & co. of a device card (#743) - src-vis/utils/deviceCard.ts deviceCardVars, which the bundle cannot take */
const EXTRA_KEY = /^[A-Za-z][A-Za-z0-9]*$/;
const RESERVED_KEY = /^(?:dp|name|dpname|dpunit|parent\d*|parent\d*name)$/i;
function deviceCardVars(card) {
    const vars = {};
    const seen = new Set();
    const extra = card.options && Array.isArray(card.options.extraDps) ? card.options.extraDps : [];
    for (const e of extra) {
        const key = e && typeof e.key === 'string' ? e.key.trim() : '';
        const dp = e && typeof e.dp === 'string' ? e.dp.trim() : '';
        if (!dp || !EXTRA_KEY.test(key) || RESERVED_KEY.test(key) || seen.has(key)) {
            continue;
        }
        seen.add(key);
        for (const [token, value] of Object.entries(shared.dpVarMap(dp))) {
            vars[token === 'dp' ? key : `${key}_${token}`] = value;
        }
    }
    return { ...vars, ...shared.buildPopupSubMap(card, card.datapoint || '') };
}

/**
 * `%protocol%://%ip%:%port%/#/admin` → `%protocol%://%ip%:%port%/#`, the start of every editor route
 *
 * @param {string | undefined} base the backend link of common.localLinks
 */
function linkRoot(base) {
    const b = typeof base === 'string' && base ? base : '%protocol%://%ip%:%port%/#/admin';
    const i = b.indexOf('#');
    return i >= 0 ? b.slice(0, i + 1) : `${b.replace(/\/?$/, '/')}#`;
}

const enc = encodeURIComponent;

/**
 * Every usage of the configuration, in no language yet
 *
 * @param {{ layouts: any[], defs: Record<string, any[]>, views: any[] }} trees the stored configuration
 * @param {{ namespace: string, linkBase?: string }} opts `linkBase`: the backend link of common.localLinks
 * @returns {{ id: string, pattern?: boolean, access: StateUsageAccess[], place: any }[]} the usages
 */
function collectStateUsages(trees, opts) {
    const layouts = Array.isArray(trees.layouts) ? trees.layouts : [];
    const defs = trees.defs && typeof trees.defs === 'object' ? trees.defs : {};
    const views = Array.isArray(trees.views) ? trees.views : [];
    const root = linkRoot(opts.linkBase);
    const objects = {
        dashboard: `${opts.namespace}.config.dashboard`,
        defs: `${opts.namespace}.config.group-defs`,
        popups: `${opts.namespace}.config.popup-config`,
    };
    const out = [];

    const push = (refs, place) => {
        for (const ref of refs.values()) {
            const access = ACCESS_ORDER.filter((a) => ref.access.has(a));
            out.push({ id: ref.id, ...(ref.pattern ? { pattern: true } : {}), access, place });
        }
    };

    /**
     * A widget and everything it hosts
     *
     * @param {any} w the widget as stored
     * @param {any} place where it sits
     * @param {Record<string, string> | null} vars the tokens of the device card above
     * @param {Set<string>} hosts the defIds on the way here - a def that contains itself would never end
     */
    const visit = (w, place, vars, hosts) => {
        if (!w || typeof w !== 'object') {
            return;
        }
        const widget = vars ? shared.substituteWidget(w, vars) : w;
        const title = typeof widget.title === 'string' ? shared.stripDpTokens(widget.title) : '';
        const here = { ...place, widgets: [...place.widgets, { title, type: String(widget.type || '') }] };
        push(widgetRefs(widget), here);
        if (shared.hostsGroupDef(w) && !hosts.has(w.options.defId)) {
            const defId = w.options.defId;
            const childVars = w.type === 'devicecard' ? deviceCardVars(widget) : vars;
            const childHosts = new Set(hosts).add(defId);
            for (const child of Array.isArray(defs[defId]) ? defs[defId] : []) {
                visit(child, { ...here, objectId: objects.defs }, childVars, childHosts);
            }
        }
    };

    /**
     * Conditions and badges of a tab button or a section entry
     *
     * @param {any} node the tab or section
     * @param {any} place where it sits
     */
    const markers = (node, place) => {
        const options = { conditions: node.conditions, badges: node.badges };
        push(widgetRefs({ type: '', options }), place);
    };

    for (const layout of layouts) {
        const sections = layout && Array.isArray(layout.sections) ? layout.sections.filter(Boolean) : [];
        const layoutName = sections.length ? layout.name || layout.slug || layout.id : '';
        for (const section of sections) {
            const tabs = Array.isArray(section.tabs) ? section.tabs.filter(Boolean) : [];
            const path = [{ kind: 'layout', name: layoutName }];
            if (sections.length > 1) {
                path.push({ kind: 'section', name: section.name || section.slug || section.id });
            }
            const editor = `${root}/admin/editor?layout=${enc(layout.id)}`;
            const firstTab = section.defaultTabId || (tabs[0] && tabs[0].id);
            markers(section, {
                path,
                widgets: [],
                objectId: objects.dashboard,
                link: firstTab ? `${editor}&tab=${enc(firstTab)}` : editor,
            });
            for (const tab of tabs) {
                const tabPath = [...path, { kind: 'tab', name: tab.name || tab.slug || tab.id }];
                const active = tab.disabled !== true;
                const tabLink = `${editor}&tab=${enc(tab.id)}`;
                markers(tab, { path: tabPath, widgets: [], objectId: objects.dashboard, link: tabLink, active });
                for (const w of Array.isArray(tab.widgets) ? tab.widgets : []) {
                    const link = `${tabLink}&focus=${enc(w && w.id)}`;
                    visit(
                        w,
                        { path: tabPath, widgets: [], objectId: objects.dashboard, link, active },
                        null,
                        new Set(),
                    );
                }
            }
        }
    }

    for (const view of views) {
        const path = [{ kind: 'popup', name: (view && (view.name || view.id)) || '' }];
        for (const w of view && Array.isArray(view.widgets) ? view.widgets : []) {
            const link = `${root}/admin/popups/${enc(view.id)}?focus=${enc(w && w.id)}`;
            visit(w, { path, widgets: [], objectId: objects.popups, link, active: true }, null, new Set());
        }
    }
    return out;
}

/**
 * Converts a pattern (`*` or `/regex/flags`) into a regular expression; null if it is broken
 *
 * @param {string} pattern the pattern
 */
function patternToRegExp(pattern) {
    try {
        const m = pattern.match(/^\/(.+)\/([a-z]*)$/);
        if (m) {
            return new RegExp(m[1], m[2].replace(/[gy]/g, ''));
        }
        return new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    } catch {
        return null;
    }
}

/**
 * The usages for one request
 *
 * @param {ReturnType<typeof collectStateUsages>} usages all usages
 * @param {{ ids?: string[], lang?: string }} request only the usages of these ids, including the patterns that match
 *   one of them; the language of `where`
 * @returns {StateUsage[]} the answer
 */
function filterStateUsages(usages, request) {
    const lang = (request && request.lang) || 'en';
    const ids = request && Array.isArray(request.ids) ? request.ids.filter((id) => typeof id === 'string' && id) : [];
    const wanted = ids.length ? new Set(ids) : null;
    const regExps = new Map();
    const matches = (u) => {
        if (!wanted) {
            return true;
        }
        if (!u.pattern) {
            return wanted.has(u.id);
        }
        if (!regExps.has(u.id)) {
            regExps.set(u.id, patternToRegExp(u.id));
        }
        const re = regExps.get(u.id);
        return !!re && ids.some((id) => re.test(id));
    };

    const out = [];
    for (const u of usages) {
        if (!matches(u)) {
            continue;
        }
        const where = [
            ...u.place.path.map((p) => `${word(p.kind, lang)} "${p.name}"`),
            ...u.place.widgets.map((w) =>
                w.title ? `${word('widget', lang)} "${w.title}"` : `${word('widget', lang)} (${w.type})`,
            ),
        ];
        out.push({
            id: u.id,
            ...(u.pattern ? { pattern: true } : {}),
            access: u.access,
            where,
            objectId: u.place.objectId,
            link: u.place.link,
            ...(u.place.active === false ? { active: false } : {}),
        });
    }
    return out;
}

function parseJson(raw, name) {
    if (raw && typeof raw === 'object') {
        return raw;
    }
    if (typeof raw !== 'string' || raw.length < 2) {
        return null;
    }
    try {
        return JSON.parse(raw);
    } catch (e) {
        throw new Error(`${name} holds no valid JSON: ${e.message}`);
    }
}

/**
 * The three config states as stored (zustand persist envelopes, see lib/mcp/auraConfig.js) into the trees
 *
 * @param {{ dashboard?: unknown, groupDefs?: unknown, popupConfig?: unknown }} cfg the state values
 */
function parseConfig(cfg) {
    const dashboard = parseJson(cfg.dashboard, 'config.dashboard');
    const groupDefs = parseJson(cfg.groupDefs, 'config.group-defs');
    const popups = parseJson(cfg.popupConfig, 'config.popup-config');
    const layouts = dashboard && dashboard.state && dashboard.state.layouts;
    const defs = groupDefs && ((groupDefs.state && groupDefs.state.defs) || groupDefs.defs);
    const views = popups && ((popups.state && popups.state.views) || popups.views);
    return {
        layouts: Array.isArray(layouts) ? layouts : [],
        defs: defs && typeof defs === 'object' ? defs : {},
        views: Array.isArray(views) ? views : [],
    };
}

/**
 * The answer to `getStateUsages`, from the configuration read once and kept until `invalidate`
 *
 * @param {object} deps dependencies
 * @param {() => Promise<{ dashboard: unknown, groupDefs: unknown, popupConfig: unknown }>} deps.readConfig the values
 *   of config.dashboard, config.group-defs and config.popup-config
 * @param {() => Promise<string>} deps.linkBase the backend link of common.localLinks
 * @param {string} deps.namespace e.g. aura.0
 */
function createStateUsages({ readConfig, linkBase, namespace }) {
    /** @type {ReturnType<typeof collectStateUsages> | null} */
    let usages = null;
    /** @type {{ generation: number, promise: Promise<ReturnType<typeof collectStateUsages>> } | null} */
    let loading = null;
    let generation = 0;

    function load() {
        if (usages) {
            return Promise.resolve(usages);
        }
        // A load that started before the last change would answer with the old configuration
        if (!loading || loading.generation !== generation) {
            const started = generation;
            const promise = Promise.all([readConfig(), linkBase()]).then(([cfg, base]) => {
                const result = collectStateUsages(parseConfig(cfg), { namespace, linkBase: base });
                if (started === generation) {
                    usages = result;
                }
                return result;
            });
            const done = () => {
                if (loading && loading.promise === promise) {
                    loading = null;
                }
            };
            promise.then(done, done);
            loading = { generation: started, promise };
        }
        return loading.promise;
    }

    /**
     * @param {{ ids?: unknown, lang?: string }} request the message
     * @returns {Promise<{ version: 1, usages: StateUsage[], error?: string }>} the answer
     */
    async function answer(request) {
        const r = request && typeof request === 'object' ? request : {};
        const ids = Array.isArray(r.ids) ? r.ids.filter((id) => typeof id === 'string' && id) : undefined;
        try {
            return { version: 1, usages: filterStateUsages(await load(), { ids, lang: r.lang }) };
        } catch (e) {
            return { version: 1, usages: [], error: e instanceof Error ? e.message : String(e) };
        }
    }

    /** The configuration changed: the next request reads it again */
    function invalidate() {
        generation++;
        usages = null;
    }

    return { answer, invalidate };
}

module.exports = {
    createStateUsages,
    collectStateUsages,
    deviceCardVars,
    filterStateUsages,
    parseConfig,
    patternToRegExp,
    toRef,
};
