'use strict';

/**
 * The web app manifest for the page it is installed from (#1149).
 *
 * The plain `manifest.webmanifest` starts every installed app at Aura's root, so the
 * admin, a layout and a `?client=` link all became the same app. The frontend asks
 * for `manifest.webmanifest?start=…&client=…&name=…` instead (src-vis/utils/appManifest.ts)
 * and gets its own `id` and `start_url`.
 *
 * The start page travels as a query parameter, not as `#/admin`: the spec drops the
 * fragment from `id`, and a login page in front of Aura would lose it.
 */

// Admin, a layout, or a section of a layout. Kept equal to START_ROUTE in the frontend.
const START_ROUTE = /^\/(admin|view\/[^/?#\s]+(\/s\/[^/?#\s]+)?)$/;
const MAX_ROUTE = 200;
const MAX_NAME = 60;

/**
 * @param {Record<string, any>} base the plain manifest
 * @param {string} search the query of the request (`?start=/admin`)
 * @param {(raw: unknown) => string} sanitizeClientId cleans a client id
 * @returns {Record<string, any>} the manifest to answer with; `base` itself when the query asks for nothing
 */
function appManifest(base, search, sanitizeClientId) {
    const query = new URLSearchParams(search || '');
    const rawStart = query.get('start') || '';
    const start = rawStart.length <= MAX_ROUTE && START_ROUTE.test(rawStart) ? rawStart : '';
    const client = sanitizeClientId(query.get('client') || '');
    if (!start && !client) {
        return base;
    }

    const target = new URLSearchParams();
    if (client) {
        target.set('client', client);
    }
    if (start) {
        target.set('start', start);
    }
    const url = `./?${target.toString()}`;
    const manifest = Object.assign({}, base, { id: url, start_url: url });

    const name = Array.from((query.get('name') || '').trim())
        .slice(0, MAX_NAME)
        .join('');
    if (start && name) {
        manifest.name = name;
        manifest.short_name = name;
    }
    if (start === '/admin') {
        manifest.icons = (base.icons || []).map((icon) => ({
            ...icon,
            src: icon.src.replace(/^icon-/, 'icon-admin-'),
        }));
    }
    return manifest;
}

module.exports = { appManifest };
