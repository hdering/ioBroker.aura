'use strict';

/**
 * Visibility per ioBroker user and group (#1091).
 *
 * A section or tab can carry `access: { users: [...], groups: [...] }`. Only the
 * named users, and the members of the named groups, see it. Without the rule
 * everybody does, as before. The rule has to be enforced on the server: every
 * connected socket client can read `config.dashboard`, so a section that is only
 * left out of the menu is still readable there. The adapter therefore takes a
 * restricted section or tab out of that state into the vault (`data.access`),
 * the same way as PIN content, and leaves a stub behind. A viewer gets the content
 * from `/api/aura/access/content`, and only what the rules allow them.
 *
 * Runs after the PIN split, on the config it produced: a restricted section that
 * also has a PIN is stored as its PIN stub, so whoever may see it still has to
 * type the PIN. Rules of tabs inside a restricted section stay in that section's
 * node and are applied when it is handed out (viewContent).
 *
 * The stub keeps the node's place in the list. It is hidden and disabled, so the
 * frontend draws nothing for it, and it carries nothing but its id: no name, no
 * slug, no rule. An editor or a frontend that saves the config without the
 * content sends the stub back, and the stored content is kept (splitAccess).
 * Deleting the node in the editor deletes the stub, and the entry with it.
 *
 * Pure logic, no fs, unit-tested in test/access-split.test.js.
 */

/** Marker on a stub whose content lives in `data.access`. */
const STUB_FLAG = 'accessProtected';

/** Group whose members see everything, like ioBroker's own administrators. */
const ADMIN_GROUP = 'administrator';

function clone(v) {
    return v == null ? v : JSON.parse(JSON.stringify(v));
}

function sectionKey(sectionId) {
    return `section:${sectionId}`;
}

function tabKey(sectionId, tabId) {
    return `tab:${sectionId}:${tabId}`;
}

/** A single widget of a tab (#1091): only directly in a tab, like the widget PIN. */
function widgetKey(sectionId, tabId, widgetId) {
    return `widget:${sectionId}:${tabId}:${widgetId}`;
}

/**
 * Where a widget sits - all a restricted widget keeps in the state, so the editor
 * can save the tab without it and the stored widget keeps its place. Nothing to
 * draw: the frontend skips the stub.
 */
const WIDGET_PLACE_FIELDS = [
    'gridPos',
    'layout',
    'mobileOrder',
    'tabletOrder',
    'tabletCol',
    'tabletWide',
    'mobileCol',
    'mobileWide',
    'tabletBandCols',
    'mobileBandCols',
    'tabletBandWidths',
    'mobileBandWidths',
];

/** `system.user.kind` → `kind`, trimmed; anything else that is no name → ''. */
function bareName(raw, prefix) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim();
    return s.startsWith(prefix) ? s.slice(prefix.length) : s;
}

/**
 * The normalised rule of a node, or null when it has none (empty lists included):
 * `{ users: string[], groups: string[] }` without the `system.user.` /
 * `system.group.` prefixes, sorted and without duplicates.
 */
function normRule(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const list = (v, prefix) =>
        [...new Set((Array.isArray(v) ? v : []).map((x) => bareName(x, prefix)).filter(Boolean))].sort();
    const users = list(raw.users, 'system.user.');
    const groups = list(raw.groups, 'system.group.');
    return users.length || groups.length ? { users, groups } : null;
}

function hasRule(node) {
    return !!(node && typeof node === 'object' && normRule(node.access));
}

function isStub(node) {
    return !!(node && typeof node === 'object' && node[STUB_FLAG] === true);
}

/**
 * May `viewer` see a node with this rule? `viewer` is `{ user, groups, all }`:
 * `all` for an Aura admin session and the administrators, `user` null for a
 * request without a login. No rule means everyone.
 */
function allowed(rule, viewer) {
    const r = normRule(rule);
    if (!r) return true;
    if (!viewer) return false;
    if (viewer.all) return true;
    if (viewer.user && r.users.includes(viewer.user)) return true;
    const groups = Array.isArray(viewer.groups) ? viewer.groups : [];
    return r.groups.some((g) => groups.includes(g));
}

/**
 * Marker on a stub the frontend draws with a padlock and „no permission“ instead
 * of leaving it out (`data.accessShowLocked`, opt-in). Such a stub keeps the name,
 * slug and icon - whoever may not open the view learns that it exists and what it
 * is called, nothing more. Without the option a stub carries nothing but its id.
 */
const LOCKED_FLAG = 'accessLocked';

/** The menu fields a shown stub keeps (the same a PIN stub shows). */
const SHOWN_FIELDS = ['name', 'slug', 'icon', 'hideLabel'];

function shownFields(out, node) {
    for (const f of SHOWN_FIELDS) if (node[f] !== undefined) out[f] = clone(node[f]);
    out[LOCKED_FLAG] = true;
    return out;
}

/**
 * @param {object} section the restricted section
 * @param {boolean} [shown] draw it with a padlock (`accessShowLocked`)
 */
function sectionStub(section, shown = false) {
    if (!shown)
        return { id: section.id, slug: String(section.id), name: '', hidden: true, [STUB_FLAG]: true, tabs: [] };
    const out = shownFields({ id: section.id, [STUB_FLAG]: true }, section);
    // Its tabs as shown stubs too, so the tab bar has something to stand on.
    out.tabs = (section.tabs || []).filter((t) => t && !t.hidden).map((t) => tabStub(t, true));
    if (out.tabs.length) out.activeTabId = out.tabs[0].id;
    return out;
}

/**
 * @param {object} tab the restricted tab
 * @param {boolean} [shown] draw it with a padlock (`accessShowLocked`)
 */
function tabStub(tab, shown = false) {
    if (shown) return shownFields({ id: tab.id, [STUB_FLAG]: true, widgets: [] }, tab);
    return {
        id: tab.id,
        slug: String(tab.id),
        name: '',
        hidden: true,
        disabled: true,
        [STUB_FLAG]: true,
        widgets: [],
    };
}

/**
 * @param {object} w the restricted widget
 * @param {boolean} [shown] draw it with a padlock (`accessShowLocked`): keeps its title
 */
function widgetStub(w, shown = false) {
    const out = { id: w.id, type: w.type, title: '', datapoint: '', [STUB_FLAG]: true };
    for (const f of WIDGET_PLACE_FIELDS) if (w[f] !== undefined) out[f] = clone(w[f]);
    if (shown) {
        if (typeof w.title === 'string') out.title = w.title;
        out[LOCKED_FLAG] = true;
    }
    return out;
}

/** Draw restricted views with a padlock instead of leaving them out? */
function showLockedOf(data) {
    return !!(data && data.accessShowLocked === true);
}

/** The widgets of a tab node with every widget stub replaced by its stored widget. */
function fillWidgetStubs(tab, sectionId, before) {
    if (!tab || !Array.isArray(tab.widgets)) return tab;
    tab.widgets = tab.widgets.map((w) => {
        if (!isStub(w)) return w;
        const e = before[widgetKey(sectionId, tab.id, w.id)];
        return e && e.node ? clone(e.node) : w;
    });
    return tab;
}

function replaceInPlace(target, src) {
    for (const k of Object.keys(target)) delete target[k];
    Object.assign(target, src);
}

function layoutsOf(config) {
    return Array.isArray(config && config.layouts) ? config.layouts : [];
}

/**
 * Does the config need the split? True while a node still carries a rule (the
 * editor sent it in full) or an entry's stub is gone (the node was deleted, so the
 * entry has to go too).
 *
 * @param {object} config inner config (`{ layouts }`)
 * @param {Record<string, object>} [entries] `data.access`
 */
function needsAccessSplit(config, entries = {}) {
    const stubs = new Set();
    for (const layout of layoutsOf(config))
        for (const section of layout.sections || []) {
            if (isStub(section)) {
                stubs.add(sectionKey(section.id));
                continue;
            }
            if (hasRule(section)) return true;
            for (const tab of section.tabs || []) {
                if (isStub(tab)) {
                    stubs.add(tabKey(section.id, tab.id));
                    continue;
                }
                if (hasRule(tab)) return true;
                for (const w of tab.widgets || []) {
                    if (isStub(w)) stubs.add(widgetKey(section.id, tab.id, w.id));
                    else if (hasRule(w)) return true;
                }
            }
        }
    return Object.keys(entries || {}).some((k) => !stubs.has(k));
}

/**
 * Take every restricted section and tab out of `config` (in place) and return the
 * entries for `data.access`:
 * `{ [key]: { scope, layoutId, sectionId, tabId?, access, node } }`.
 *
 * A stub that arrives keeps its stored entry. A tab stub inside a section that now
 * gets a rule of its own takes its stored node back first, or the section's node
 * would hold the empty stub and the tab would be lost.
 *
 * @param {object} config inner config (`{ layouts }`), changed in place
 * @param {Record<string, object>} [prev] the current `data.access`
 * A stub without a stored entry has nothing left to stand for: it is removed and
 * named in `lost`.
 *
 * @returns {{ entries: Record<string, object>, lost: string[] }} new entries; `lost` = stubs removed for want of content
 */
function splitAccess(config, prev = {}, opts = {}) {
    const before = prev || {};
    const shown = !!(opts && opts.showLocked);
    const entries = {};
    const lost = [];
    for (const layout of layoutsOf(config)) {
        if (Array.isArray(layout.sections))
            layout.sections = layout.sections.filter((section) => {
                if (!isStub(section) || before[sectionKey(section.id)]) return true;
                lost.push(sectionKey(section.id));
                return false;
            });
        for (const section of layout.sections || []) {
            const sKey = sectionKey(section.id);
            if (isStub(section)) {
                entries[sKey] = before[sKey];
                continue;
            }
            const sRule = normRule(section.access);
            if (sRule) {
                const node = clone(section);
                node.access = sRule;
                // Tab stubs inside: their stored nodes become part of the section.
                node.tabs = (node.tabs || []).map((tab) => {
                    if (!isStub(tab)) return fillWidgetStubs(tab, section.id, before);
                    const e = before[tabKey(section.id, tab.id)];
                    return e && e.node ? clone(e.node) : tab;
                });
                entries[sKey] = { scope: 'section', layoutId: layout.id, sectionId: section.id, access: sRule, node };
                replaceInPlace(section, sectionStub(section, shown));
                continue;
            }
            if (Array.isArray(section.tabs))
                section.tabs = section.tabs.filter((tab) => {
                    if (!isStub(tab) || before[tabKey(section.id, tab.id)]) return true;
                    lost.push(tabKey(section.id, tab.id));
                    return false;
                });
            for (const tab of section.tabs || []) {
                const tKey = tabKey(section.id, tab.id);
                if (isStub(tab)) {
                    entries[tKey] = before[tKey];
                    continue;
                }
                const tRule = normRule(tab.access);
                if (!tRule) {
                    splitWidgets(layout, section, tab, before, entries, lost, shown);
                    continue;
                }
                const node = fillWidgetStubs(clone(tab), section.id, before);
                node.access = tRule;
                entries[tKey] = {
                    scope: 'tab',
                    layoutId: layout.id,
                    sectionId: section.id,
                    tabId: tab.id,
                    access: tRule,
                    node,
                };
                replaceInPlace(tab, tabStub(tab, shown));
            }
        }
    }
    return { entries, lost };
}

/** The widgets of an open tab: restricted ones into `entries`, their stubs stay. */
function splitWidgets(layout, section, tab, before, entries, lost, shown = false) {
    if (!Array.isArray(tab.widgets)) return;
    tab.widgets = tab.widgets.filter((w) => {
        if (!isStub(w) || before[widgetKey(section.id, tab.id, w.id)]) return true;
        lost.push(widgetKey(section.id, tab.id, w.id));
        return false;
    });
    for (const w of tab.widgets) {
        const key = widgetKey(section.id, tab.id, w.id);
        if (isStub(w)) {
            // The stub may have moved (an editor that never read the vault): its place wins.
            const e = clone(before[key]);
            for (const f of WIDGET_PLACE_FIELDS) if (w[f] !== undefined) e.node[f] = clone(w[f]);
            entries[key] = e;
            continue;
        }
        const rule = normRule(w.access);
        if (!rule) continue;
        const node = clone(w);
        node.access = rule;
        entries[key] = {
            scope: 'widget',
            layoutId: layout.id,
            sectionId: section.id,
            tabId: tab.id,
            widgetId: w.id,
            access: rule,
            node,
        };
        replaceInPlace(w, widgetStub(w, shown));
    }
}

/**
 * A copy of `config` with every stub replaced by its stored node — the whole
 * dashboard, for the editor, the MCP and the server's own walks. A stub without an
 * entry stays a stub.
 */
function inflateAccess(config, entries = {}) {
    const out = clone(config) || {};
    const e = entries || {};
    for (const layout of layoutsOf(out))
        for (const section of layout.sections || []) {
            if (isStub(section)) {
                const s = e[sectionKey(section.id)];
                if (s && s.node) replaceInPlace(section, clone(s.node));
                continue;
            }
            section.tabs = (section.tabs || []).map((tab) => {
                if (!isStub(tab)) return fillWidgetStubs(tab, section.id, e);
                const t = e[tabKey(section.id, tab.id)];
                return t && t.node ? clone(t.node) : tab;
            });
        }
    return out;
}

/** A tab node as `viewer` may get it: widgets they may not see become stubs. */
function filterTabNode(tab, viewer, shown = false) {
    if (!tab || !Array.isArray(tab.widgets)) return tab;
    return {
        ...tab,
        widgets: tab.widgets.map((w) => (w && hasRule(w) && !allowed(w.access, viewer) ? widgetStub(w, shown) : w)),
    };
}

/** A section node as `viewer` may get it: tabs and widgets they may not see become stubs. */
function filterSectionNode(node, viewer, shown = false) {
    const out = clone(node);
    out.tabs = (out.tabs || []).map((tab) =>
        tab && hasRule(tab) && !allowed(tab.access, viewer) ? tabStub(tab, shown) : filterTabNode(tab, viewer, shown),
    );
    return out;
}

/**
 * What `viewer` gets from `/api/aura/access/content`: `{ [key]: node }` for every
 * entry the rules allow, the tabs inside a section filtered once more.
 */
function viewContent(entries, viewer, opts = {}) {
    const shown = !!(opts && opts.showLocked);
    const out = {};
    for (const [key, e] of Object.entries(entries || {})) {
        if (!e || !e.node || !allowed(e.access, viewer)) continue;
        out[key] =
            e.scope === 'section'
                ? filterSectionNode(e.node, viewer, shown)
                : e.scope === 'tab'
                  ? filterTabNode(clone(e.node), viewer, shown)
                  : clone(e.node);
    }
    return out;
}

/** The tabs of PIN content (a section's `content.tabs`) as `viewer` may get them. */
function filterPinContent(content, viewer, opts = {}) {
    if (!content || typeof content !== 'object' || !Array.isArray(content.tabs)) return content;
    return filterSectionNode(content, viewer, !!(opts && opts.showLocked));
}

/**
 * The PIN keys (vault `sections`) inside an entry's node, each with the rules on
 * the way to it: a PIN stub inside a restricted node may be unlocked only by whom
 * the node is visible to — otherwise its id and the PIN would be enough.
 *
 * @returns {Array<{ key: string, rules: object[] }>} PIN keys and the rules guarding them
 */
function pinKeysOf(entry) {
    const out = [];
    if (!entry || !entry.node) return out;
    const node = entry.node;
    const widgets = (tab, rules) => {
        for (const w of Array.isArray(tab.widgets) ? tab.widgets : [])
            if (w && w.pinProtected)
                out.push({ key: `widget:${w.id}`, rules: hasRule(w) ? [...rules, w.access] : rules });
    };
    const base = [entry.access];
    if (entry.scope === 'section') {
        if (node.pinProtected) out.push({ key: sectionKey(node.id), rules: base });
        for (const tab of node.tabs || []) {
            const rules = hasRule(tab) ? [...base, tab.access] : base;
            if (tab.pinProtected) out.push({ key: tabKey(node.id, tab.id), rules });
            widgets(tab, rules);
        }
    } else if (entry.scope === 'widget') {
        if (node.pinProtected) out.push({ key: `widget:${node.id}`, rules: base });
    } else {
        if (node.pinProtected) out.push({ key: tabKey(entry.sectionId, node.id), rules: base });
        widgets(node, base);
    }
    return out;
}

/**
 * May `viewer` unlock the PIN view `pinKey`? False only when it sits inside a
 * restricted node they may not see. The content of a PIN section is not covered
 * here (filterPinContent).
 */
function pinKeyAllowed(entries, pinKey, viewer) {
    for (const e of Object.values(entries || {}))
        for (const p of pinKeysOf(e)) if (p.key === pinKey) return p.rules.every((r) => allowed(r, viewer));
    return true;
}

/**
 * An entry's node wrapped as a one-section config, so the PIN helpers that walk
 * `layouts → sections → tabs` (stamps, restoreView) work on it unchanged.
 */
function entryAsConfig(entry) {
    if (entry.scope === 'section') return { layouts: [{ id: entry.layoutId, sections: [entry.node] }] };
    if (entry.scope === 'widget')
        return {
            layouts: [
                {
                    id: entry.layoutId,
                    sections: [{ id: entry.sectionId, tabs: [{ id: entry.tabId, widgets: [entry.node] }] }],
                },
            ],
        };
    return { layouts: [{ id: entry.layoutId, sections: [{ id: entry.sectionId, tabs: [entry.node] }] }] };
}

/**
 * Which protection runs (#1091): `pin` - the admin password and view PINs, as
 * before, the rules per ioBroker user are kept but not applied; `iobroker` - the
 * ioBroker login alone: the backend only for the group administrator, view PINs
 * open for every logged-in user; `both`. Action PINs work in every mode.
 */
const ACCESS_MODES = ['pin', 'iobroker', 'both'];

/**
 * @param {object} data the vault
 * @returns {'pin'|'iobroker'|'both'} the stored mode, `pin` when none is stored
 */
function accessModeOf(data) {
    const m = data && data.accessMode;
    return ACCESS_MODES.includes(m) ? m : 'pin';
}

module.exports = {
    ACCESS_MODES,
    accessModeOf,
    showLockedOf,
    STUB_FLAG,
    LOCKED_FLAG,
    ADMIN_GROUP,
    normRule,
    hasRule,
    isStub,
    allowed,
    needsAccessSplit,
    splitAccess,
    inflateAccess,
    viewContent,
    filterPinContent,
    pinKeyAllowed,
    entryAsConfig,
    sectionKey,
    tabKey,
    widgetKey,
};
