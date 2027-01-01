/**
 * Lets the admin, a layout or a section be installed as an app of its own (#1149).
 *
 * The browser reads manifest, app title and home screen icon from the <head> when the
 * user installs, so they follow the page that is open. The adapter builds the manifest
 * for the query (lib/appManifest.js); an installed app opens `?start=<route>`, which
 * takeStartRoute() turns into the hash before the router exists.
 */
import { useDashboardStore } from '../store/dashboardStore';

/** Kept equal to START_ROUTE in lib/appManifest.js. */
const START_ROUTE = /^\/(admin|view\/[^/?#\s]+(\/s\/[^/?#\s]+)?)$/;

/** `?start=/admin` → `#/admin`. A route that is already in the hash wins. */
export function takeStartRoute(): void {
    const { pathname, search, hash } = window.location;
    const query = new URLSearchParams(search);
    const start = query.get('start');
    if (start === null) return;
    query.delete('start');
    const rest = query.toString();
    const target = hash.length > 1 || !START_ROUTE.test(start) ? hash : `#${start}`;
    try {
        window.history.replaceState(window.history.state, '', `${pathname}${rest ? `?${rest}` : ''}${target}`);
    } catch {
        /* sandboxed page: starts at the root */
    }
}

/** The page an app installed here starts with; '' = Aura's root. The tab is left out. */
export function startRoute(route: string): string {
    if (/^\/admin(\/|$)/.test(route)) return '/admin';
    const m = /^(\/view\/[^/?#\s]+(?:\/s\/[^/?#\s]+)?)(?:\/|$)/.exec(route);
    return m ? m[1] : '';
}

function decodeSlug(slug: string): string {
    try {
        return decodeURIComponent(slug);
    } catch {
        return slug;
    }
}

/** The section's name when the route names one, else the layout's; '' while unknown. */
function viewName(start: string): string {
    const [, , layoutSlug, , sectionSlug] = start.split('/').map(decodeSlug);
    const layout = useDashboardStore.getState().layouts.find((l) => l.slug === layoutSlug);
    const section = sectionSlug ? layout?.sections.find((s) => s.slug === sectionSlug) : undefined;
    return section?.name || layout?.name || '';
}

function setAttr(selector: string, attr: string, value: string): void {
    const el = document.head.querySelector(selector);
    if (el && el.getAttribute(attr) !== value) el.setAttribute(attr, value);
}

function applyAppManifest(route: string): void {
    const start = startRoute(route);
    const admin = start === '/admin';
    const name = admin ? 'Aura Admin' : (start && viewName(start)) || 'Aura';
    const query = new URLSearchParams();
    if (start) {
        query.set('start', start);
        query.set('name', name);
    }
    const client = new URLSearchParams(window.location.search).get('client');
    if (client) query.set('client', client);
    const qs = query.toString();
    // Relative to the page, like every other file: Aura may run below /aura/.
    setAttr('link[rel="manifest"]', 'href', `./manifest.webmanifest${qs ? `?${qs}` : ''}`);
    setAttr('link[rel="apple-touch-icon"]', 'href', admin ? './apple-touch-icon-admin.png' : './apple-touch-icon.png');
    setAttr('meta[name="apple-mobile-web-app-title"]', 'content', name);
}

/** Keep the <head> on the open page: on every navigation, and once the layout names are known. */
export function followAppManifest(router: {
    state: { location: { pathname: string } };
    subscribe: (fn: (state: { location: { pathname: string } }) => void) => unknown;
}): void {
    applyAppManifest(router.state.location.pathname);
    router.subscribe((state) => applyAppManifest(state.location.pathname));
    useDashboardStore.subscribe((state, prev) => {
        if (state.layouts !== prev.layouts) applyAppManifest(router.state.location.pathname);
    });
}
