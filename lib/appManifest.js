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
 * @param {string} search the query of the request
 * @returns {string} the start page it asks for, '' without a valid one
 */
function startRoute(search) {
    const raw = new URLSearchParams(search || '').get('start') || '';
    return raw.length <= MAX_ROUTE && START_ROUTE.test(raw) ? raw : '';
}

/**
 * What an app starting on this page is called: the section when the route names one,
 * else the layout. Same rule as viewName() in the frontend.
 *
 * @param {string} start a start page of {@link startRoute}
 * @param {unknown} dashboard the value of `config.dashboard`
 * @returns {string} the name, '' when unknown
 */
function appName(start, dashboard) {
    if (start === '/admin') {
        return 'Aura Admin';
    }
    try {
        const [, , layoutSlug, , sectionSlug] = start.split('/').map(decodeURIComponent);
        const layouts = JSON.parse(String(dashboard)).state.layouts;
        const layout = layouts.find((l) => l.slug === layoutSlug);
        const section = sectionSlug ? layout.sections.find((s) => s.slug === sectionSlug) : null;
        return String((section && section.name) || layout.name || '');
    } catch {
        return '';
    }
}

/**
 * Write the app's manifest, icon and name into the page itself. iPadOS takes them from
 * the HTML as delivered and ignores what a script changes later.
 *
 * @param {string} html index.html
 * @param {string} search the query of the request
 * @param {string} name the app's name, '' keeps "Aura"
 * @returns {string} the page
 */
function appHead(html, search, name) {
    const start = startRoute(search);
    const client = new URLSearchParams(search || '').get('client');
    if (!start && !client) {
        return html;
    }
    const query = new URLSearchParams();
    if (start) {
        query.set('start', start);
        query.set('name', name || 'Aura');
    }
    if (client) {
        query.set('client', client);
    }
    const escape = (text) =>
        text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const attr = (page, tag, value) => page.replace(tag, (_, before) => before + escape(value));
    let out = attr(html, /(<link rel="manifest" href=")[^"]*/, `./manifest.webmanifest?${query.toString()}`);
    if (start === '/admin') {
        out = attr(out, /(<link rel="apple-touch-icon"[^>]* href=")[^"]*/, './apple-touch-icon-admin.png');
    }
    if (start && name) {
        out = attr(out, /(<meta name="apple-mobile-web-app-title" content=")[^"]*/, name);
        out = attr(out, /(<title>)[^<]*/, name);
    }
    return out;
}

/**
 * @param {Record<string, any>} base the plain manifest
 * @param {string} search the query of the request (`?start=/admin`)
 * @param {(raw: unknown) => string} sanitizeClientId cleans a client id
 * @returns {Record<string, any>} the manifest to answer with; `base` itself when the query asks for nothing
 */
function appManifest(base, search, sanitizeClientId) {
    const query = new URLSearchParams(search || '');
    const start = startRoute(search);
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

/**
 * Put the home screen icon into the page as a data: URI. Behind web's login or a
 * self-signed certificate the "Add to Home Screen" dialog of an iPad (seen with 15.6)
 * never gets hold of the icon file - neither this link nor the manifest's - and shows a
 * picture of the page instead. iOS 27 is reported to load no icon from the network at all.
 *
 * @param {string} html index.html
 * @param {(file: string) => string | null} dataUri the PNG as a data: URI, null when unreadable
 * @returns {string} the page
 */
function inlineTouchIcon(html, dataUri) {
    return html.replace(
        /(<link rel="apple-touch-icon"[^>]* href=")[^"]*?(apple-touch-icon(?:-admin)?\.png)/,
        (all, before, file) => {
            const uri = dataUri(file);
            return uri ? before + uri : all;
        },
    );
}

module.exports = { inlineTouchIcon, appManifest, appHead, appName, startRoute };
