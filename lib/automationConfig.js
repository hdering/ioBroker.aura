'use strict';

/**
 * Admin › Schaltzentrale (#1096 phase 3): what `config.automations` holds.
 *
 *   {
 *     scripts: [{ id: 'script.js.…', name?: string }],   // released to the Schaltzentrale
 *     items:   [WidgetConfig]                            // timers and countdowns without a widget on a tab
 *   }
 *
 * The admin page writes it (ack=true, an owned configuration value); the adapter reads it for the
 * registry and for "pause all", which also stops the released scripts and starts them again afterwards.
 * Items are stored like widgets (type timer / countdown, options with stateBaseId), so the timer and
 * countdown widgets edit and publish them exactly as on a tab.
 */

/** @typedef {{ id: string, name?: string }} ReleasedScript */
/** @typedef {{ scripts: ReleasedScript[], items: any[] }} AutomationConfig */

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
    const seen = new Set();
    const scripts = [];
    for (const s of Array.isArray(o.scripts) ? o.scripts : []) {
        const id = s && typeof s.id === 'string' ? s.id.trim() : '';
        if (!id.startsWith('script.js.') || seen.has(id)) {
            continue;
        }
        seen.add(id);
        const name = typeof s.name === 'string' ? s.name.trim() : '';
        scripts.push(name ? { id, name } : { id });
    }
    const ids = new Set();
    const items = [];
    for (const w of Array.isArray(o.items) ? o.items : []) {
        if (!w || typeof w !== 'object' || !ITEM_TYPES.has(w.type) || typeof w.id !== 'string' || ids.has(w.id)) {
            continue;
        }
        ids.add(w.id);
        items.push(w);
    }
    return { scripts, items };
}

module.exports = { parseAutomationConfig };
