'use strict';

/**
 * Schaltzentrale (#1096): what `config.automations` holds.
 *
 *   { items: [WidgetConfig] }   // timers and countdowns created in the widget, without a widget on a tab
 *
 * The automation widget writes it (ack=true, an owned configuration value) when "allowAdd" is on; the adapter
 * reads it for the registry. Items are stored like widgets (type timer / countdown, options with stateBaseId),
 * so the timer and countdown widgets edit and publish them exactly as on a tab.
 * Scripts are released per widget (options.scripts of the automation widget), not here; an older `scripts`
 * list in the state is ignored.
 */

/** @typedef {{ items: any[] }} AutomationConfig */

const ITEM_TYPES = new Set(['timer', 'countdown']);

/**
 * The state's value → a clean config; anything unreadable → empty
 *
 * @param {unknown} raw state value
 * @returns {AutomationConfig} parsed
 */
function parseAutomationConfig(raw) {
    let v = raw;
    if (typeof v === 'string') {
        try {
            v = v.trim() ? JSON.parse(v) : {};
        } catch {
            v = {};
        }
    }
    const o = v && typeof v === 'object' ? /** @type {Record<string, unknown>} */ (v) : {};
    const ids = new Set();
    const items = [];
    for (const w of Array.isArray(o.items) ? o.items : []) {
        if (!w || typeof w !== 'object' || !ITEM_TYPES.has(w.type) || typeof w.id !== 'string' || ids.has(w.id)) {
            continue;
        }
        ids.add(w.id);
        items.push(w);
    }
    return { items };
}

module.exports = { parseAutomationConfig };
