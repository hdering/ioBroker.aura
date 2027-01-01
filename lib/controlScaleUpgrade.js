'use strict';

/**
 * Since 1.13.0 the font size also scales icons and controls. An installation that
 * set a font size before that had them at 100 %, and its lists were sized for it.
 * Pins `controlScale` to 1 so the dashboards look as before; the admin can link it
 * to the font size again (Frontend Design - Typography).
 */

const parse = (raw) => {
    try {
        const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
    } catch {
        return null;
    }
};

const isChanged = (settings) => Number.isFinite(settings?.fontScale) && settings.fontScale !== 1;

/**
 * @param {unknown} appConfigRaw value of `config.app-config`
 * @param {unknown} dashboardRaw value of `config.dashboard` - layouts and sections may set a font size of their own
 * @returns {string | null} the new value of `config.app-config`, null when nothing has to change
 */
function pinControlScale(appConfigRaw, dashboardRaw) {
    const empty = appConfigRaw === null || appConfigRaw === undefined || appConfigRaw === '';
    const app = empty ? {} : parse(appConfigRaw);
    if (!app) {
        return null; // unreadable: leave it alone
    }
    const frontend = app.state?.frontend;
    if (frontend?.controlScale !== undefined) {
        return null;
    }
    const layouts = parse(dashboardRaw)?.state?.layouts;
    const scaled =
        isChanged(frontend) ||
        (Array.isArray(layouts) &&
            layouts.some(
                (l) => isChanged(l?.settings) || (l?.sections || []).some?.((section) => isChanged(section?.settings)),
            ));
    if (!scaled) {
        return null;
    }
    return JSON.stringify({
        version: 0,
        ...app,
        state: { ...app.state, frontend: { ...frontend, controlScale: 1 } },
    });
}

module.exports = { pinControlScale };
