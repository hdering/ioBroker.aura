'use strict';

/**
 * The size the dashboard is allowed to be.
 *
 * The user draws the target device into the editor with the guidelines
 * (Einstellungen -> Layout: "Hilfslinien", e.g. 1280x800 for a wall tablet). That
 * is the one place where the intended screen is written down — and until now the
 * MCP server ignored it: it derived the width from the widest widget it happened
 * to find and knew nothing at all about the height, so a generated tab could run
 * off the bottom of the very device it was built for.
 *
 * This module turns those two pixel values into the numbers a model actually
 * writes: how many grid columns and rows fit on the target screen.
 *
 * The arithmetic mirrors the frontend one-to-one:
 *   - columns  Dashboard.tsx: cols = floor((width - gap) / (snapX + gap))
 *   - rows     a widget at y with height h ends at (y+h)*rowHeight + (y+h-1)*gap
 *   - chrome   utils/guidelinesInset.ts (header 65, tab bar 44, section bar 48)
 *
 * The chrome heights are the same calibrated estimates the editor preview uses
 * as its fallback. The running frontend measures the real chrome from the DOM;
 * the adapter cannot, so a heavily styled header can shift the row budget by a
 * row. That is why every finding built on this is a warning, never an error.
 *
 * Pure functions — settings in, numbers out.
 */

/** Chrome above the grid, measured in the rendered frontend with default styling. */
const CHROME = { header: 65, tabBar: 44, sectionBar: 48 };

const DEFAULT_GRID = { rowHeight: 20, snapX: 20, gap: 10 };
const DEFAULT_DRAWER_WIDTH = 240;

/**
 * How the dashboard draws a widget, where that changes its HEIGHT.
 *
 * Both are settings the height metrics were measured at, and both are
 * three-level keys like the grid: `widgetPadding` is the card's inner margin and
 * sits twice in every widget's chrome, `fontScale` scales every text line and
 * therefore every list row. Reported from the field: a dashboard running
 * padding 8 and font scale 1.3 got answers computed for 16 and 1 — 14 px too
 * much chrome and 4.8 px too little per row, which cancel out at three rows and
 * grow in both directions from there.
 */
const DEFAULT_PRESENTATION = { fontScale: 1, widgetPadding: 16 };

/** First value that was actually set — `??` over a list. */
function pick(...vals) {
    for (const v of vals) {
        if (v !== undefined && v !== null) {
            return v;
        }
    }
    return undefined;
}

/** Global -> layout -> section tab bar, appearance fields only (items only decide visibility). */
function resolveTabBar(global, layout, section) {
    const out = Object.assign({}, global || {});
    for (const ov of [layout || {}, section || {}]) {
        for (const k of Object.keys(ov)) {
            if (k !== 'items' && ov[k] !== undefined) {
                out[k] = ov[k];
            }
        }
    }
    const items = [];
    const seen = new Set();
    for (const src of [global, layout, section]) {
        for (const it of (src && src.items) || []) {
            if (it && !seen.has(it.id)) {
                seen.add(it.id);
                items.push(it);
            }
        }
    }
    out.items = items;
    return out;
}

/**
 * The settings that apply to one tab.
 *
 * Grid and guidelines are 3-level keys (global -> layout -> section, section wins);
 * the frame settings below them belong to the whole layout and a section never
 * overrides them. Mirrors hooks/useEffectiveSettings.ts for the keys used here.
 */
function effectiveSettings(frontend, layout, section) {
    const f = frontend || {};
    const l = (layout && layout.settings) || {};
    const s = (section && section.settings) || {};
    const three = (k) => pick(s[k], l[k], f[k]);
    const two = (k) => pick(l[k], f[k]);
    return {
        gridRowHeight: three('gridRowHeight'),
        gridSnapX: three('gridSnapX'),
        gridGap: three('gridGap'),
        gridWidthMode: three('gridWidthMode'),
        gridCenter: three('gridCenter'),
        fluidDesignWidth: three('fluidDesignWidth'),
        fluidPerTab: three('fluidPerTab'),
        gridHeightMode: three('gridHeightMode'),
        fontScale: three('fontScale'),
        controlScale: three('controlScale'),
        widgetPadding: three('widgetPadding'),
        guidelinesEnabled: three('guidelinesEnabled'),
        guidelinesWidth: three('guidelinesWidth'),
        guidelinesHeight: three('guidelinesHeight'),
        layoutDrawerEnabled: three('layoutDrawerEnabled'),
        layoutDrawerPlacement: two('layoutDrawerPlacement'),
        layoutDrawerShowSingle: two('layoutDrawerShowSingle'),
        layoutDrawerWidth: two('layoutDrawerWidth'),
        showHeader: two('showHeader'),
        tabBar: resolveTabBar(f.tabBar, l.tabBar, s.tabBar),
    };
}

/** The bar's own visibility rule — utils/tabBarVisible.ts. */
function tabBarShowsOnOwn(tabCount, tbs) {
    if (tbs && tbs.hidden === true) return false;
    return tabCount > 1 || (tbs && tbs.showSingle) === true || ((tbs && tbs.items && tbs.items.length) || 0) > 0;
}

/** The grid's three numbers, defaults filled in. */
function gridOf(settings) {
    const s = settings || {};
    return {
        rowHeight: s.gridRowHeight != null ? s.gridRowHeight : DEFAULT_GRID.rowHeight,
        snapX: s.gridSnapX != null ? s.gridSnapX : s.gridRowHeight != null ? s.gridRowHeight : DEFAULT_GRID.snapX,
        gap: s.gridGap != null ? s.gridGap : DEFAULT_GRID.gap,
    };
}

/** The two settings a measured height has to be re-computed for, defaults filled in. */
function presentationOf(settings) {
    const s = settings || {};
    return {
        fontScale: Number.isFinite(s.fontScale) && s.fontScale > 0 ? s.fontScale : DEFAULT_PRESENTATION.fontScale,
        widgetPadding: Number.isFinite(s.widgetPadding) ? s.widgetPadding : DEFAULT_PRESENTATION.widgetPadding,
        // Icons/controls own factor (unset = follows fontScale). Not part of the
        // correction: the metrics were measured with both scales together.
        ...(Number.isFinite(s.controlScale) && s.controlScale > 0 ? { controlScale: s.controlScale } : {}),
    };
}

/** Columns that fit into `px` of grid width — the frontend's own formula. */
function pxToCols(px, grid) {
    const step = grid.snapX + grid.gap;
    if (!(px > 0) || !(step > 0)) {
        return 0;
    }
    return Math.max(1, Math.floor((px - grid.gap) / step));
}

/**
 * The fluid grid (#413, setting gridWidthMode 'fluid'): the frontend keeps the column
 * count and stretches the columns to the window (utils/gridColumns.ts). A column is
 * then no longer snapX px wide — gridPos.x/w are SHARES of the design width, heights
 * stay in px. With fluidDesignWidth 0 the design is whatever the section's widgets
 * occupy, so there is no right edge to run past: `designCols` is null then.
 *
 * A tab decides for itself with `gridFill` (#1147): true fills width and height with the
 * tab's own content, false is the fixed grid (utils/gridColumns.ts tabGridModes).
 */
function widthModeOf(settings, gridFill) {
    const s = settings || {};
    if (gridFill === true) {
        return { widthMode: 'fluid', designCols: null, perTab: true, tabFill: true, heightMode: 'fill' };
    }
    if (gridFill === false) {
        return { widthMode: 'fixed', designCols: null, perTab: false, tabFill: false, heightMode: 'fixed' };
    }
    const fluid = s.gridWidthMode === 'fluid';
    const grid = gridOf(s);
    const designWidth = fluid && Number(s.fluidDesignWidth) > 0 ? Number(s.fluidDesignWidth) : 0;
    return {
        widthMode: fluid ? 'fluid' : 'fixed',
        designCols: designWidth > 0 ? pxToCols(designWidth, grid) : null,
        // Auto design width only (#1095): each tab's own rightmost edge is its 100 %.
        perTab: fluid && designWidth === 0 && s.fluidPerTab === true,
        tabFill: false,
        // Vertical counterpart, only together with the fluid width (utils/gridColumns.ts gridRows).
        heightMode: fluid && (s.gridHeightMode === 'scale' || s.gridHeightMode === 'fill') ? s.gridHeightMode : 'fixed',
    };
}

/** The fluid grid as the sentence that goes into a tool answer ('' on the fixed grid). */
function renderWidthMode(canvas) {
    if (!canvas || canvas.widthMode !== 'fluid') {
        return '';
    }
    return (
        (canvas.tabFill ? 'Dieser Tab füllt den Bildschirm (gridFill: true am Tab, ohne Streckgrenze). ' : '') +
        'Breite: Modus "Fensterbreite füllen" — die Spalten werden auf die Fensterbreite gestreckt (Höhen ' +
        'bleiben in px). gridPos.x/w sind Anteile der Entwurfsbreite, ' +
        (canvas.designCols
            ? `die ${canvas.designCols} Spalten umfasst (fluidDesignWidth); was schmaler bleibt, lässt rechts anteilig Platz.`
            : canvas.perTab
              ? 'und die ist JE TAB dessen eigene belegte Breite (rechteste Widget-Kante des Tabs) — ' +
                'jeder Tab füllt die volle Breite, eine rechte Grenze gibt es nicht. Dasselbe Widget kann daher ' +
                'auf zwei Tabs verschieden breit erscheinen.'
              : 'und die ist die belegte Breite des Bereichs (rechteste Widget-Kante über ALLE Tabs) — ein Tab, ' +
                'der weniger weit nach rechts reicht als der breiteste, lässt rechts anteilig Platz. Nebeneinander ' +
                'stehende Widgets sollten daher bis zur selben rechten Spalte reichen wie der breiteste Tab ' +
                '(oder fluidPerTab: true setzen, dann füllt jeder Tab für sich; nur einen einzelnen Tab: gridFill: true am Tab).') +
        ' Die Pixelbreiten unten gelten für die Entwurfsbreite; im Browser sind sie gestreckt oder gestaucht.' +
        (canvas.heightMode === 'scale'
            ? ' Höhe: "Mitskalieren" — die Zeilenhöhe wächst und schrumpft mit demselben Faktor wie die Breite ' +
              '(Seitenverhältnis bleibt); die px-Höhen unten gelten beim Faktor 1.'
            : canvas.heightMode === 'fill'
              ? ' Höhe: "Fensterhöhe füllen" — die Zeilen jedes Tabs strecken sich, bis sein Inhalt den unteren ' +
                'Rand erreicht; gestaucht wird nie. Die px-Höhen unten sind also das Minimum, ein Widget bekommt ' +
                'im Browser eher mehr Platz. Ein kurzer Tab wird stark gestreckt — Zeilenzahlen trotzdem am ' +
                'Inhalt ausrichten, nicht am Bildschirm.'
              : '')
    );
}

/** Rows that fit into `px` of grid height (every row costs rowHeight, every gap but the last). */
function pxToRowsFit(px, grid) {
    const step = grid.rowHeight + grid.gap;
    if (!(px > 0) || !(step > 0)) {
        return 0;
    }
    return Math.max(0, Math.floor((px + grid.gap) / step));
}

/**
 * The design budget for one tab.
 *
 * @param {object} input
 * @param {object} input.frontend  app-config state.frontend
 * @param {object} [input.layout]  the layout the tab lives in
 * @param {object} [input.section] the section the tab lives in
 * @param {object} [input.tab]     the tab itself (its own gridFill wins over the section)
 * @param {number} [input.tabCount] tabs in that section (decides whether the tab bar renders)
 * @returns {object} { enabled, width, height, grid, menuInset, topInset, maxCols, maxRows }
 */
function designCanvas(input) {
    const { frontend, layout, section, tab, tabCount } = input || {};
    const s = effectiveSettings(frontend, layout, section);
    const grid = gridOf(s);
    const presentation = presentationOf(s);
    const { widthMode, designCols, perTab, tabFill, heightMode } = widthModeOf(s, tab ? tab.gridFill : undefined);
    const width = Number(s.guidelinesWidth);
    const height = Number(s.guidelinesHeight);
    const enabled = s.guidelinesEnabled === true && Number.isFinite(width) && Number.isFinite(height);
    if (!enabled) {
        return {
            enabled: false,
            grid,
            presentation,
            widthMode,
            designCols,
            perTab,
            tabFill,
            heightMode,
            width: null,
            height: null,
            maxCols: null,
            maxRows: null,
            tabBarPending: false,
            maxRowsWithTabBar: null,
        };
    }

    // A docked sidebar takes real horizontal space; a floating menu overlays the
    // grid and costs nothing. Only counted when the menu actually renders, which
    // for a single visible section needs "show for single".
    const visibleSections = layout ? (layout.sections || []).filter((sec) => !sec.hidden).length : 2;
    const menuRenders = s.layoutDrawerEnabled === true && (visibleSections > 1 || s.layoutDrawerShowSingle === true);
    const menuInset =
        menuRenders && s.layoutDrawerPlacement === 'sidebar' ? (s.layoutDrawerWidth ?? DEFAULT_DRAWER_WIDTH) : 0;

    const tabs = Number.isFinite(tabCount) ? tabCount : 2;
    const tabBarVisible = tabBarShowsOnOwn(tabs, s.tabBar);
    const tabBarCounts = (s.tabBar || {}).position !== 'bottom';
    let topInset = 0;
    if (s.showHeader !== false) {
        topInset += CHROME.header;
    }
    if (tabBarVisible && tabBarCounts) {
        topInset += CHROME.tabBar;
    }
    if (menuRenders && s.layoutDrawerPlacement === 'top') {
        topInset += CHROME.sectionBar;
    }

    /**
     * The bar is missing only because this section holds a single tab.
     *
     * Reported from use: a section with one tab was built to "endet auf Zeile 42
     * von 42", and every tab in it broke the moment a second tab was created —
     * the bar that appears with it takes 44 px and the budget drops to 41 without
     * a word. The answer could not even be checked against the earlier one,
     * because with one tab the chrome line does not mention a tab bar at all. A
     * single-tab section is therefore reported with BOTH numbers.
     */
    const tabBarPending = !tabBarVisible && tabBarCounts && tabs <= 1 && !(s.tabBar || {}).hidden;
    const usableWidth = Math.max(0, width - menuInset);
    const usableHeight = Math.max(0, height - topInset);
    return {
        enabled: true,
        width,
        height,
        grid,
        presentation,
        widthMode,
        designCols,
        perTab,
        tabFill,
        heightMode,
        menuInset,
        topInset,
        usableWidth,
        usableHeight,
        tabBarPending,
        // What the budget becomes as soon as a second tab exists. Equal to
        // maxRows wherever the bar is already there (or sits at the bottom), so a
        // caller can use it unconditionally as the number that keeps holding.
        maxRowsWithTabBar: pxToRowsFit(Math.max(0, usableHeight - (tabBarPending ? CHROME.tabBar : 0)), grid),
        // The fluid grid has no device edge on the right — only its design width,
        // and with the automatic one (0) not even that.
        maxCols: widthMode === 'fluid' ? designCols : pxToCols(usableWidth, grid),
        maxRows: pxToRowsFit(usableHeight, grid),
    };
}

/** The budget as the line that goes into a tool answer. */
function renderCanvas(canvas) {
    const fluidNote = renderWidthMode(canvas);
    if (!canvas || !canvas.enabled) {
        return (
            'Hilfslinien sind nicht gesetzt — die Zielgröße des Bildschirms ist unbekannt, die Höhe bleibt ' +
            'daher ungeprüft. Der Nutzer setzt sie im Editor unter Einstellungen → Layout ("Hilfslinien").' +
            (fluidNote ? ` ${fluidNote}` : '')
        );
    }
    const chrome = [];
    if (canvas.topInset) {
        chrome.push(`${canvas.topInset} px Kopfbereich`);
    }
    if (canvas.menuInset) {
        chrome.push(`${canvas.menuInset} px Menü`);
    }
    return (
        `Zielgröße laut Hilfslinien: ${canvas.width}×${canvas.height} px` +
        (chrome.length ? ` (davon ${chrome.join(' + ')} für die Rahmenelemente)` : '') +
        (canvas.maxCols
            ? `. Auf den Bildschirm passen ${canvas.maxCols} Spalten und ${canvas.maxRows} Zeilen — `
            : `. Auf den Bildschirm passen ${canvas.maxRows} Zeilen — `) +
        'darüber hinaus darf gebaut werden, dann muss der Nutzer aber scrollen.' +
        (fluidNote ? ` ${fluidNote}` : '') +
        (canvas.tabBarPending && canvas.maxRowsWithTabBar < canvas.maxRows
            ? ` Achtung: die ${canvas.maxRows} Zeilen gelten nur, solange dieser Bereich GENAU EINEN Tab hat — ` +
              `mit einem zweiten erscheint die Tab-Leiste (${CHROME.tabBar} px) und es sind ` +
              `${canvas.maxRowsWithTabBar}. Auf Dauer mit ${canvas.maxRowsWithTabBar} Zeilen planen; die letzte ` +
              'Zeile darüber hinaus geht verloren, sobald der Bereich einen zweiten Tab bekommt.'
            : '')
    );
}

module.exports = {
    CHROME,
    DEFAULT_PRESENTATION,
    designCanvas,
    effectiveSettings,
    presentationOf,
    pxToCols,
    pxToRowsFit,
    renderCanvas,
    renderWidthMode,
    resolveTabBar,
    tabBarShowsOnOwn,
};
