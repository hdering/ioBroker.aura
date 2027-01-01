'use strict';

/**
 * Reading and writing the AURA dashboard configuration from inside the adapter.
 *
 * The dashboard lives in `<ns>.config.dashboard` as a zustand-persist snapshot
 * (`{ version, state: { layouts: [...] } }`); group/panels children live in a
 * SEPARATE state, `<ns>.config.group-defs`. Every read and every write has to
 * treat the two as one unit — a group written without its defs renders empty.
 *
 * Running inside the adapter means no socket, no URL, no auth: `getStateAsync`
 * and `getObjectViewAsync` are already connected.
 */

const { designCanvas } = require('./canvas.js');
const { flushHydrated } = require('./protectedView.js');
const zlib = require('node:zlib');

const DEFAULT_GRID = { rowHeight: 20, snapX: 20, gap: 10 };

/** Config blobs are owned values, so they land acknowledged — as the frontend writes them. */
const WRITE_ACK = true;

async function readJsonState(adapter, key) {
    const state = await adapter.getStateAsync(`config.${key}`);
    const raw = state && state.val;
    if (typeof raw !== 'string' || raw.length < 3) {
        return null;
    }
    try {
        return JSON.parse(raw);
    } catch (e) {
        throw new Error(`${adapter.namespace}.config.${key} enthält kein gültiges JSON: ${e.message}`);
    }
}

/**
 * What the frontend last measured, per tab id.
 *
 * Written by the browser (src-vis/utils/renderReport.ts → sendTo 'renderReport',
 * merged in main.js). Missing, empty or unparseable means "nobody has had that
 * tab open since the adapter started" — never an error: the whole feature is
 * additional evidence, and an answer that refuses to be given because a tablet
 * is asleep is worse than one that says so.
 */
async function readRenderReports(adapter) {
    let raw;
    try {
        const state = await adapter.getStateAsync('info.rendered');
        raw = state && state.val;
    } catch {
        return {};
    }
    if (typeof raw !== 'string' || raw.length < 3) {
        return {};
    }
    try {
        const parsed = JSON.parse(raw);
        return parsed && parsed.tabs && typeof parsed.tabs === 'object' ? parsed.tabs : {};
    } catch {
        return {};
    }
}

/** How many tabs' measurements are kept before the oldest is dropped. */
const RENDER_REPORT_TABS = 40;

/**
 * One report from a browser, cut down to what may be stored.
 *
 * Lives here rather than in main.js so the writer and `readRenderReports` share
 * one definition of the format — the two are in different files and the only
 * thing that would have caught a drift is somebody noticing that aura_rendered
 * had gone quiet.
 *
 * @param {object} msg the sendTo payload
 * @returns {object|null} the entry, or null when it says nothing
 */
function renderReportEntry(msg) {
    const m = msg || {};
    const widgets = Array.isArray(m.widgets) ? m.widgets : null;
    const tabId = typeof m.tabId === 'string' ? m.tabId.slice(0, 128) : '';
    if (!tabId || !widgets || !widgets.length) {
        return null;
    }
    const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
    const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    return {
        tabId,
        entry: {
            ts: Number.isFinite(m.ts) ? m.ts : Date.now(),
            tab: str(m.tab, 200),
            client: str(m.client, 32),
            clientName: str(m.clientName, 64),
            viewport: { w: num(m.viewport && m.viewport.w), h: num(m.viewport && m.viewport.h) },
            // Width of the grid the widgets were laid out in — in a probe the
            // requested one, not the window's.
            ...(num(m.gridWidth) > 0 ? { gridWidth: num(m.gridWidth) } : {}),
            presentation: {
                fontScale: Number(m.presentation && m.presentation.fontScale) || 1,
                widgetPadding: num(m.presentation && m.presentation.widgetPadding),
            },
            grid: {
                rowHeight: num(m.grid && m.grid.rowHeight),
                gap: num(m.grid && m.grid.gap),
                snapX: num(m.grid && m.grid.snapX),
            },
            // Measured off-screen on a tab nobody had open (RenderProbe) instead
            // of on a screen in use. Kept so the answer can say which it is: the
            // grid and the width are the real ones, but camera and iframe cards
            // are empty boxes there.
            probe: !!m.probe,
            // A fill probe: the runtime lists were filled to their cap with long
            // names, so the heights are the worst case and not the current state.
            ...(m.fill === true ? { fill: true } : {}),
            // The id is a popup view, drawn off-screen at its own width.
            ...(m.popup === true ? { popup: true } : {}),
            // Which bundle measured, and what its walk can see (renderReport.ts
            // RENDER_CHECKS). Absent = a bundle from before the edge check.
            frontend: {
                version: str(m.frontend && m.frontend.version, 32),
                build: str(m.frontend && m.frontend.build, 32),
                checks: num(m.frontend && m.frontend.checks),
            },
            widgets: widgets.slice(0, 200).map((w) => ({
                id: str(w && w.id, 128),
                type: str(w && w.type, 40),
                rows: num(w && w.rows),
                px: num(w && w.px),
                contentPx: num(w && w.contentPx),
                scrolls: !!(w && w.scrolls),
                // Decides whether contentPx is a requirement or just the box —
                // see RenderedWidget.autoBox. Dropping it here would put the old
                // "card height against minimum requirement" comparison back.
                autoBox: !!(w && w.autoBox),
                // Text cut off sideways (ellipsis / overflow hidden) — the
                // vertical check cannot see a title that no longer fits.
                ...(num(w && w.clipX) > 0 ? { clipX: num(w.clipX) } : {}),
                // Content in the card's padding / cut off vertically, without a
                // scrollbar — the scroll check misses both (RenderedWidget.edgePx).
                ...(num(w && w.edgePx) > 0 ? { edgePx: num(w.edgePx) } : {}),
                ...(num(w && w.cutPx) > 0 ? { cutPx: num(w.cutPx) } : {}),
                // Free room in the scroll area, negative where cut off — a number
                // instead of "nothing cut off" (RenderedWidget.reservePx).
                ...(w && typeof w.reservePx === 'number' && Number.isFinite(w.reservePx)
                    ? { reservePx: Math.round(Number(w.reservePx)) }
                    : {}),
                // Entries a fill probe put in (maxRows + 1, long names).
                ...(num(w && w.filled) > 0 ? { filled: num(w.filled) } : {}),
            })),
            // Ids of widgets a condition took out of the layout, so the answer can
            // say WHY a configured widget has no measurement.
            hidden: (Array.isArray(m.hidden) ? m.hidden : [])
                .slice(0, 200)
                .map((id) => str(id, 128))
                .filter(Boolean),
        },
    };
}

/**
 * Put one report into the store, oldest first out.
 *
 * Merging on the adapter and not in the browser is deliberate: several clients
 * report, and a browser that merged client-side would race every other one and
 * drop their tabs.
 *
 * @param {object} store the tabs map as it stands
 * @param {string} tabId
 * @param {object} entry from renderReportEntry
 * @returns {object} the new tabs map
 */
function mergeRenderReport(store, tabId, entry) {
    const next = Object.assign({}, store && typeof store === 'object' ? store : {});
    next[tabId] = entry;
    const ids = Object.keys(next);
    if (ids.length > RENDER_REPORT_TABS) {
        ids.sort((a, b) => (next[a].ts || 0) - (next[b].ts || 0));
        for (const id of ids.slice(0, ids.length - RENDER_REPORT_TABS)) {
            delete next[id];
        }
    }
    return next;
}

/**
 * Ask every live frontend to measure one tab off-screen.
 *
 * @param {object} adapter
 * @param {string} tabId
 * @returns {Promise<number>} the timestamp written, to tell a fresh report from an old one
 */
async function requestRenderProbe(adapter, tabId, width, opts) {
    const ts = Date.now();
    // The width to render at — the target device's (guidelines), not the width
    // of whichever browser happens to answer.
    const req = Number.isFinite(width) && width > 200 ? { tabId, ts, width: Math.round(width) } : { tabId, ts };
    // Fill the runtime lists to their cap with long names (probeContext.tsx).
    if (opts && opts.fill) {
        req.fill = true;
    }
    // A popup view instead of a tab (RenderProbe.tsx → PopupProbe), with the main
    // datapoint its `{{dp}}` placeholders resolve against.
    if (opts && opts.popup) {
        req.popup = true;
        if (typeof opts.dp === 'string' && opts.dp) {
            req.dp = opts.dp;
        }
    }
    await adapter.setStateAsync('info.renderProbe', { val: JSON.stringify(req), ack: true });
    return ts;
}

/** The full persist envelope, so a write can put the layouts back where they came from. */
async function readDashboardEnvelope(adapter) {
    const parsed = await readJsonState(adapter, 'dashboard');
    if (parsed && parsed.state && Array.isArray(parsed.state.layouts)) {
        // Sections and tabs visible only to some users (#1091) are stubs in the
        // state; the MCP works on the whole dashboard, as the editor does.
        if (adapter && typeof adapter.inflateAccessLayouts === 'function') {
            parsed.state.layouts = adapter.inflateAccessLayouts(parsed.state.layouts);
        }
        return parsed;
    }
    return null;
}

async function readDashboard(adapter) {
    const env = await readDashboardEnvelope(adapter);
    return env ? env.state.layouts : [];
}

async function readGroupDefs(adapter) {
    const parsed = await readJsonState(adapter, 'group-defs');
    // Both shapes occur: the zustand persist envelope and a plain { defs }.
    const defs = (parsed && parsed.state && parsed.state.defs) || (parsed && parsed.defs);
    return defs && typeof defs === 'object' ? defs : {};
}

/** The frontend half of the app config — grid, frame and guidelines all live here. */
async function readFrontendConfig(adapter) {
    const parsed = await readJsonState(adapter, 'app-config');
    return (parsed && parsed.state && parsed.state.frontend) || {};
}

async function readGrid(adapter) {
    const f = await readFrontendConfig(adapter);
    return {
        rowHeight: f.gridRowHeight != null ? f.gridRowHeight : DEFAULT_GRID.rowHeight,
        snapX: f.gridSnapX != null ? f.gridSnapX : f.gridRowHeight != null ? f.gridRowHeight : DEFAULT_GRID.snapX,
        gap: f.gridGap != null ? f.gridGap : DEFAULT_GRID.gap,
    };
}

/**
 * The target screen for a tab: what the user drew with the guidelines, converted
 * into columns and rows (lib/mcp/canvas.js).
 *
 * Grid and guidelines are overridable per layout and per section, so a wall-panel
 * layout and a desktop layout in the same installation get different budgets —
 * hence the target, not just the global settings.
 */
async function readCanvas(adapter, target) {
    const frontend = await readFrontendConfig(adapter);
    const t = target || {};
    const tabCount = Number.isFinite(t.tabCount)
        ? t.tabCount
        : t.section && Array.isArray(t.section.tabs)
          ? t.section.tabs.length
          : undefined;
    return designCanvas({ frontend, layout: t.layout, section: t.section, tab: t.tab, tabCount });
}

/** Finds the layout/section a tab id belongs to, for readCanvas. */
function hostOf(layouts, tabId) {
    for (const layout of layouts || []) {
        for (const section of layout.sections || []) {
            for (const tab of section.tabs || []) {
                if (tab.id === tabId) {
                    return { layout, section, tab, tabCount: (section.tabs || []).length };
                }
            }
        }
    }
    return {};
}

/**
 * How many columns to design for.
 *
 * The running dashboard derives its column count from the grid's pixel width,
 * which the adapter cannot know. What it CAN know is how wide this dashboard is
 * already authored: the largest x + w across every widget. Staying inside that
 * stays inside the layout the user already has.
 */
function designColumns(layouts) {
    let max = 0;
    for (const tab of allTabs(layouts)) {
        for (const w of tab.widgets || []) {
            const gp = w && w.gridPos;
            if (gp && Number.isInteger(gp.x) && Number.isInteger(gp.w)) {
                max = Math.max(max, gp.x + gp.w);
            }
        }
    }
    return max || 48;
}

/**
 * A PIN-protected section or tab does not arrive here with its content: the
 * adapter moves that into the server-side vault and leaves a stub behind (see
 * lib/security/dashboardVault.js). The stub carries `pinProtected: true` and an
 * EMPTY widget list — and read literally that is indistinguishable from a tab
 * whose widgets were lost.
 *
 * Reported from use: a protected section read as „0 Widget(s), endet auf Zeile 0“,
 * aura_tab answered `widgets: []` and aura_review filed it under „ohne Widgets —
 * steht im Menü, zeigt eine leere Seite“. Half an hour of hunting for a data loss
 * that had not happened. Everything that prints or walks a tab therefore asks
 * `pinLock` first and says PROTECTED where it would otherwise say empty.
 */
function pinLock(section, tab) {
    if (section && section.pinProtected) {
        return { locked: true, scope: 'section', name: section.name };
    }
    if (tab && tab.pinProtected) {
        return { locked: true, scope: 'tab', name: tab.name };
    }
    return { locked: false, scope: null, name: null };
}

/** The one label for a locked view. Never „leer“, never a widget count. */
const PIN_LOCKED_LABEL = 'PIN-geschützt, Inhalt nicht einsehbar';

/** Why an answer says that — printed once per answer, not per tab. */
const PIN_LOCKED_NOTE =
    `${PIN_LOCKED_LABEL}: der Inhalt liegt server-seitig im PIN-Tresor und kommt nur nach dem Entsperren ` +
    'im Frontend heraus. Über diesen MCP ist er weder lesbar noch schreibbar — ein solcher Tab ist NICHT ' +
    'leer, und dass hier keine Widgets stehen, ist kein Datenverlust. Zum Bearbeiten: im Admin anmelden, ' +
    'dann hat der Editor den Inhalt.';

/**
 * The refusal a locked view gets — for reading and for writing alike, naming what
 * to do instead. There is nothing here to measure and nothing to replace: a write
 * would land NEXT TO the protected content and be overwritten again on the next
 * unlock, which is worse than a plain no.
 */
function pinLockedRefusal(label, lock) {
    return (
        `${label} ist PIN-geschützt${lock && lock.scope === 'section' ? ' (der ganze Bereich)' : ''} — ` +
        'der Inhalt liegt server-seitig im Tresor, hier steht nur ein leerer Platzhalter. Darum ist hier ' +
        'weder etwas zu lesen noch zu schreiben: ein Schreibzugriff würde neben dem geschützten Inhalt ' +
        'landen und beim Entsperren wieder verschwinden. Im Editor bearbeiten (Admin-Anmeldung), oder die ' +
        'PIN vorher entfernen.'
    );
}

/** Flattened view of every tab with its layout and section, for addressing. */
function allTabs(layouts) {
    const out = [];
    for (const layout of layouts || []) {
        for (const section of layout.sections || []) {
            for (const tab of section.tabs || []) {
                const lock = pinLock(section, tab);
                out.push({
                    layoutId: layout.id,
                    layoutName: layout.name,
                    layoutSlug: layout.slug,
                    sectionId: section.id,
                    sectionName: section.name,
                    sectionSlug: section.slug,
                    id: tab.id,
                    name: tab.name,
                    slug: tab.slug,
                    disabled: !!tab.disabled,
                    // Locked views keep their empty stub list — callers must check
                    // `pinLocked` before reading anything into it being empty.
                    pinLocked: lock.locked,
                    pinScope: lock.scope,
                    widgets: tab.widgets || [],
                    // Linked tab (#896): shows the widgets of the tab this points at.
                    link: tab.link && tab.link.sectionId && tab.link.tabId ? tab.link : null,
                });
            }
        }
    }
    return out;
}

/**
 * Find one tab by name, slug or id. Ambiguity is reported rather than guessed:
 * several sections may hold a tab called "Licht", and silently picking the first
 * would put widgets somewhere the user never asked for.
 */
function findTab(layouts, opts) {
    const given = String((opts && opts.tab) || '');
    // Every list of tabs prints them as „Layout / Bereich / Tab“, and a caller
    // that hands one of those lines back was told the tab does not exist while
    // it stood in the list underneath. The path is now a valid address: the last
    // segment is the tab, the ones in front narrow layout and section exactly
    // like the separate arguments do (which still win where both are given).
    const path = given.includes('/')
        ? given
              .split('/')
              .map((p) => p.trim())
              .filter(Boolean)
        : null;
    const needle = (path ? path[path.length - 1] : given).toLowerCase();
    let hits = allTabs(layouts).filter(
        (t) =>
            (t.name || '').toLowerCase() === needle ||
            (t.slug || '').toLowerCase() === needle ||
            t.id === (opts && opts.tab),
    );
    if (path && path.length > 1) {
        const sec = path[path.length - 2].toLowerCase();
        hits = hits.filter(
            (t) => (t.sectionName || '').toLowerCase() === sec || (t.sectionSlug || '').toLowerCase() === sec,
        );
    }
    if (path && path.length > 2) {
        const lay = path[path.length - 3].toLowerCase();
        hits = hits.filter(
            (t) => (t.layoutName || '').toLowerCase() === lay || (t.layoutSlug || '').toLowerCase() === lay,
        );
    }
    if (opts && opts.layout) {
        const l = String(opts.layout).toLowerCase();
        hits = hits.filter((t) => (t.layoutName || '').toLowerCase() === l || (t.layoutSlug || '').toLowerCase() === l);
    }
    if (opts && opts.section) {
        const s = String(opts.section).toLowerCase();
        hits = hits.filter(
            (t) => (t.sectionName || '').toLowerCase() === s || (t.sectionSlug || '').toLowerCase() === s,
        );
    }
    if (hits.length === 0) {
        return { error: `Kein Tab "${opts && opts.tab}" gefunden.` };
    }
    if (hits.length > 1) {
        const where = hits.map((c) => `${c.layoutName} / ${c.sectionName}`).join('; ');
        return { error: `"${opts.tab}" gibt es mehrfach (${where}) — layout und/oder section mitgeben.` };
    }
    // A linked tab (#896) has no widgets of its own. Whoever reads or writes
    // widgets (`followLink`) gets the original; rename, move and delete act on
    // the link itself and leave the option off.
    if (opts && opts.followLink && hits[0].link) {
        const link = hits[0].link;
        const original = allTabs(layouts).find((t) => t.sectionId === link.sectionId && t.id === link.tabId && !t.link);
        if (!original) {
            return {
                error: `"${hits[0].name}" ist ein verknüpfter Tab, dessen Original es nicht mehr gibt.`,
            };
        }
        return { tab: original, linkedVia: hits[0] };
    }
    return { tab: hits[0] };
}

/** The group-def ids a widget tree references, so a slice can carry its children. */
function collectDefIds(widgets, defs, into) {
    const acc = into || new Set();
    for (const w of widgets || []) {
        const id = w && w.options && w.options.defId;
        if (typeof id === 'string' && defs[id] && !acc.has(id)) {
            acc.add(id);
            collectDefIds(defs[id], defs, acc);
        }
    }
    return acc;
}

// ── Writing ───────────────────────────────────────────────────────────────────

/** `mcp-<ISO stamp>.json` or `mcp-<ISO stamp>.json.gz` (gzip+base64). */
const MCP_BACKUP_RE = /^mcp-[\w.-]+?\.json(\.gz)?$/;
/** Writes inside this window after a backup share it — one AI turn often fires several tools in seconds. */
const BACKUP_COALESCE_MS = 60 * 1000;
const BACKUP_KEEP_DEFAULT = 50;
const BACKUP_DAYS_DEFAULT = 30;
/** The age limit never prunes below this many — an instance left alone for a month keeps a way back. */
const BACKUP_KEEP_MIN = 5;
/** Last backup written per adapter, for coalescing: `{ name, at }`. */
const lastBackup = new WeakMap();

/** Retention from the instance config: `keep` newest files, none older than `days` (0 = no age limit). */
function backupRetention(adapter) {
    const c = (adapter && adapter.config) || {};
    const keep = Number(c.mcpBackupKeep);
    const days = Number(c.mcpBackupDays);
    return {
        keep: Number.isFinite(keep) && keep >= 1 ? Math.floor(keep) : BACKUP_KEEP_DEFAULT,
        days: Number.isFinite(days) && days >= 0 ? days : BACKUP_DAYS_DEFAULT,
    };
}

/** Time a backup was taken, read back from its file name; NaN when the name is not ours. */
function backupTime(name) {
    const m = /^mcp-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/.exec(String(name || ''));
    return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : NaN;
}

/**
 * Snapshot both config states into the adapter's backup namespace before a write.
 *
 * `<ns>.backups` already exists for the frontend's own auto-backups; this drops a
 * plainly named file next to them so a bad generated tab can be undone without
 * digging through ioBroker states.
 *
 * Each snapshot is a full copy of the configuration (2-3 MB raw), and every file
 * in `<ns>.backups` ends up in every ioBroker backup — so they are gzipped, a
 * burst of writes shares one snapshot, and the ring is pruned on every write.
 * `force` skips the coalescing, for the safety snapshot of a restore.
 */
async function writeBackup(adapter, opts) {
    const now = Date.now();
    const last = lastBackup.get(adapter);
    if (!(opts && opts.force) && last && now - last.at >= 0 && now - last.at < BACKUP_COALESCE_MS) {
        // Only while that file is still there — the answer names it as the way back.
        if ((await listBackups(adapter).catch(() => [])).includes(last.name)) {
            return last.name;
        }
    }
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    const name = `mcp-${stamp}.json.gz`;
    // Every state a write path can touch — a backup that covers only the dashboard
    // is useless the moment a popup is edited or a preset overwritten.
    const [dashboard, groupDefs, popups, presets] = await Promise.all([
        adapter.getStateAsync('config.dashboard'),
        adapter.getStateAsync('config.group-defs'),
        adapter.getStateAsync('config.popup-config'),
        adapter.getStateAsync('config.widget-presets'),
    ]);
    const payload = {
        _type: 'aura-mcp-backup',
        _ts: now,
        dashboard: (dashboard && dashboard.val) || null,
        'group-defs': (groupDefs && groupDefs.val) || null,
        'popup-config': (popups && popups.val) || null,
        'widget-presets': (presets && presets.val) || null,
    };
    // gzip+base64 like the frontend's and the config guard's backups: plain text
    // in the file store, a small fraction of the raw size.
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8')).toString('base64');
    await adapter.writeFileAsync(`${adapter.namespace}.backups`, name, gz);
    lastBackup.set(adapter, { name, at: now });
    await pruneBackups(adapter).catch(() => {});
    return name;
}

/** The backups this server wrote, newest first. */
async function listBackups(adapter) {
    const files = await adapter.readDirAsync(`${adapter.namespace}.backups`, '');
    return (files || [])
        .map((f) => (typeof f === 'string' ? f : f.file))
        .filter((name) => typeof name === 'string' && MCP_BACKUP_RE.test(name))
        .sort()
        .reverse();
}

/**
 * Drop backups beyond the configured retention: everything past the newest
 * `keep`, and everything older than `days` — but never below BACKUP_KEEP_MIN.
 * Runs after every backup and once at adapter start, which also clears the
 * uncompressed files older versions piled up without limit.
 *
 * @returns {Promise<number>} how many files were deleted
 */
async function pruneBackups(adapter, now = Date.now()) {
    const { keep, days } = backupRetention(adapter);
    const names = await listBackups(adapter);
    const cutoff = days > 0 ? now - days * 86400000 : -Infinity;
    let deleted = 0;
    for (let i = 0; i < names.length; i++) {
        const t = backupTime(names[i]);
        const tooMany = i >= keep;
        const tooOld = i >= BACKUP_KEEP_MIN && Number.isFinite(t) && t < cutoff;
        if (!tooMany && !tooOld) {
            continue;
        }
        try {
            await adapter.delFileAsync(`${adapter.namespace}.backups`, names[i]);
            deleted++;
        } catch {
            /* already gone */
        }
    }
    return deleted;
}

/**
 * Put a backup back.
 *
 * Writing a backup on every change is only half a safety net — without a way to
 * put one back, a bad generated tab still has to be repaired by hand. A snapshot
 * is taken of the CURRENT state first, so restoring the wrong one is itself
 * undoable.
 *
 * Only the states the backup actually holds are written: an older file may
 * predate popup support, and writing `null` over the live popups would turn a
 * restore into a second accident.
 */
async function restoreBackup(adapter, name) {
    if (!MCP_BACKUP_RE.test(String(name || ''))) {
        return { error: `"${name}" ist kein Sicherungsname aus diesem Server.` };
    }
    let payload;
    try {
        const raw = await adapter.readFileAsync(`${adapter.namespace}.backups`, name);
        const data = raw && raw.file !== undefined ? raw.file : raw;
        const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
        payload = JSON.parse(
            name.endsWith('.gz') ? zlib.gunzipSync(Buffer.from(text, 'base64')).toString('utf8') : text,
        );
    } catch (e) {
        return { error: `Sicherung "${name}" nicht lesbar: ${e.message}` };
    }
    if (!payload || payload._type !== 'aura-mcp-backup') {
        return { error: `"${name}" ist keine Sicherung dieses Servers.` };
    }

    const safety = await writeBackup(adapter, { force: true });
    const written = [];
    for (const key of ['dashboard', 'group-defs', 'popup-config', 'widget-presets']) {
        if (typeof payload[key] === 'string' && payload[key]) {
            await adapter.setStateAsync(`config.${key}`, { val: payload[key], ack: WRITE_ACK });
            written.push(key);
        }
    }
    // The next change takes a backup of its own — reusing the safety snapshot
    // would make "undo that change" also undo this restore.
    lastBackup.delete(adapter);
    return { written, safety, ts: payload._ts };
}

/**
 * Write layouts (and optionally group-defs) back, preserving the persist envelope.
 *
 * Both states are written in one go. They cannot be made truly atomic across two
 * ioBroker states, so group-defs goes FIRST: a widget referencing a defId that
 * already exists renders correctly, while the reverse — a defId written after the
 * widget that points at it — shows an empty group in the window between them.
 */
async function writeGroupDefs(adapter, groupDefs) {
    const current = (await readJsonState(adapter, 'group-defs')) || { state: {}, version: 0 };
    const nextDefs = Object.assign({}, await readGroupDefs(adapter), groupDefs);
    const envelope = current.state ? current : { state: {}, version: 0 };
    envelope.state = Object.assign({}, envelope.state, { defs: nextDefs, hydrated: true });
    await adapter.setStateAsync('config.group-defs', { val: JSON.stringify(envelope), ack: WRITE_ACK });
}

/**
 * Write the group definitions EXACTLY as given, dropping what is not in them.
 *
 * writeGroupDefs merges, which is right for adding — but pruning needs to be able
 * to remove, and a merge can never remove.
 */
async function replaceGroupDefs(adapter, defs) {
    const current = (await readJsonState(adapter, 'group-defs')) || { state: {}, version: 0 };
    const envelope = current.state ? current : { state: {}, version: 0 };
    envelope.state = Object.assign({}, envelope.state, { defs, hydrated: true });
    await adapter.setStateAsync('config.group-defs', { val: JSON.stringify(envelope), ack: WRITE_ACK });
}

/**
 * The one write path for the dashboard — and therefore the one place that decides
 * what happens to PIN-protected content.
 *
 * A protected section/tab is an empty stub in this state and its widgets live in
 * the vault (lib/mcp/protectedView). A model that was hydrated for a RELEASED view
 * carries those widgets, and they must not travel into `config.dashboard`, which
 * every connected socket client can read: flushHydrated writes them back into the
 * vault and hands over a copy in which the stub is empty again. Doing it here and
 * not in each tool is deliberate — a tool that forgot would either leak the
 * content or drop the change without a trace.
 */
async function writeDashboard(adapter, layouts, groupDefs) {
    const env = (await readDashboardEnvelope(adapter)) || { state: {}, version: 0 };
    if (groupDefs) {
        await writeGroupDefs(adapter, groupDefs);
    }
    const safe = flushHydrated(adapter, layouts);
    if (safe.refused.length && adapter.log) {
        // Widgets on a stub that nobody released. Nothing legitimate produces this,
        // so it is dropped rather than stored — and said out loud.
        adapter.log.warn(
            `aura MCP: widgets on a protected stub without a release were dropped (${safe.refused.join(', ')})`,
        );
    }
    // Restricted views (#1091) go into the vault before the write, never into the state.
    const stored =
        typeof adapter.splitAccessLayouts === 'function' ? adapter.splitAccessLayouts(safe.layouts) : safe.layouts;
    env.state = Object.assign({}, env.state, { layouts: stored });
    await adapter.setStateAsync('config.dashboard', { val: JSON.stringify(env), ack: WRITE_ACK });
    return safe;
}

// ── Popup views ───────────────────────────────────────────────────────────────

/**
 * Popup views live in `<ns>.config.popup-config`, again behind a persist envelope.
 * The other keys in that state (typeDefaults, deletedBuiltinIds) must survive a
 * write, so the envelope is read back rather than rebuilt.
 */
async function readPopupViews(adapter) {
    const parsed = await readJsonState(adapter, 'popup-config');
    const views = (parsed && parsed.state && parsed.state.views) || (parsed && parsed.views);
    return Array.isArray(views) ? views : [];
}

async function writePopupViews(adapter, views) {
    const current = (await readJsonState(adapter, 'popup-config')) || { state: {}, version: 0 };
    const envelope = current.state ? current : { state: {}, version: 0 };
    envelope.state = Object.assign({}, envelope.state, { views });
    await adapter.setStateAsync('config.popup-config', { val: JSON.stringify(envelope), ack: WRITE_ACK });
}

/**
 * Find one popup view by name or id, refusing to guess on ambiguity — same rule
 * as findTab, for the same reason.
 *
 * A leading „Popup “ is stripped first. Every list that names popups alongside
 * tabs writes them as „Popup Wohnzimmer“ to say which of the two it is, and a
 * caller that hands that line straight back was told „Kein Popup gefunden“ with
 * the same string in the list underneath — a suggestion that did not work as an
 * input. The lists now print the bare name (see `popupChoices`); accepting the
 * prefix as well costs nothing and repairs the calls already out there.
 */
function findPopupView(views, needle) {
    const raw = String(needle || '');
    const plain = raw.trim().toLowerCase();
    // A popup actually NAMED „Popup Wohnzimmer“ still answers to its own name:
    // both readings are tried, the unstripped one first.
    const stripped = raw
        .replace(/^\s*popup[\s:„"]*/i, '')
        .replace(/[“"]\s*$/, '')
        .trim()
        .toLowerCase();
    const hits = views.filter((v) => {
        const name = (v.name || '').toLowerCase();
        return v.id === raw || name === plain || (!!stripped && name === stripped);
    });
    if (hits.length === 0) {
        return { error: `Kein Popup "${needle}" gefunden.` };
    }
    if (hits.length > 1) {
        return { error: `"${needle}" gibt es mehrfach — die Id angeben.` };
    }
    return { view: hits[0] };
}

// ── Widget presets ────────────────────────────────────────────────────────────

/**
 * Saved widget blueprints from the widget designer, in `<ns>.config.widget-presets`.
 * A preset carries the widget AND the group definitions it references, so a whole
 * composite can be dropped in somewhere else.
 */
async function readPresets(adapter) {
    const parsed = await readJsonState(adapter, 'widget-presets');
    const presets = (parsed && parsed.state && parsed.state.presets) || (parsed && parsed.presets);
    return Array.isArray(presets) ? presets : [];
}

async function writePresets(adapter, presets) {
    const current = (await readJsonState(adapter, 'widget-presets')) || { state: {}, version: 0 };
    const envelope = current.state ? current : { state: {}, version: 0 };
    envelope.state = Object.assign({}, envelope.state, { presets });
    await adapter.setStateAsync('config.widget-presets', { val: JSON.stringify(envelope), ack: WRITE_ACK });
}

function findPreset(presets, needle) {
    const n = String(needle || '').toLowerCase();
    const hits = presets.filter((p) => p.id === needle || (p.name || '').toLowerCase() === n);
    if (hits.length === 0) {
        return { error: `Keine Vorlage "${needle}" gefunden.` };
    }
    if (hits.length > 1) {
        return { error: `"${needle}" gibt es mehrfach — die Id angeben.` };
    }
    return { preset: hits[0] };
}

// ── Creating a tab ────────────────────────────────────────────────────────────

function slugify(name) {
    return (
        String(name)
            .toLowerCase()
            .replace(/ä/g, 'ae')
            .replace(/ö/g, 'oe')
            .replace(/ü/g, 'ue')
            .replace(/ß/g, 'ss')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'tab'
    );
}

/** Mirrors uniqueTabSlug in dashboardStore: the slug is part of the tab's URL. */
function uniqueSlug(base, taken) {
    const seen = new Set(taken);
    let slug = base;
    let i = 2;
    while (seen.has(slug)) {
        slug = `${base}-${i++}`;
    }
    return slug;
}

/**
 * Pick the section a new tab goes into. With exactly one section anywhere the
 * choice is obvious; otherwise it has to be named, because putting a tab in the
 * wrong section is invisible until someone goes looking for it.
 */
function findSection(layouts, opts) {
    const all = [];
    for (const layout of layouts || []) {
        for (const section of layout.sections || []) {
            all.push({ layout, section });
        }
    }
    let hits = all;
    if (opts && opts.layout) {
        const l = String(opts.layout).toLowerCase();
        hits = hits.filter(
            (h) => (h.layout.name || '').toLowerCase() === l || (h.layout.slug || '').toLowerCase() === l,
        );
    }
    if (opts && opts.section) {
        const sec = String(opts.section).toLowerCase();
        hits = hits.filter(
            (h) => (h.section.name || '').toLowerCase() === sec || (h.section.slug || '').toLowerCase() === sec,
        );
    }
    if (hits.length === 0) {
        return { error: 'Kein passender Bereich gefunden.' };
    }
    if (hits.length > 1) {
        const where = hits.map((h) => `${h.layout.name} / ${h.section.name}`).join('; ');
        return { error: `Mehrere Bereiche möglich (${where}) — layout und/oder section angeben.` };
    }
    return { layout: hits[0].layout, section: hits[0].section };
}

/**
 * Locate one widget by id across every tab.
 *
 * Widget ids are meant to be unique, but an id that was copied rather than
 * regenerated does occur — reporting both places beats editing whichever came
 * first.
 */
function findWidget(layouts, widgetId) {
    const hits = [];
    for (const tab of allTabs(layouts)) {
        const index = (tab.widgets || []).findIndex((w) => w && w.id === widgetId);
        if (index >= 0) {
            hits.push({ tab, index });
        }
    }
    if (hits.length === 0) {
        return { error: `Kein Widget mit der id "${widgetId}" in einem Tab gefunden.` };
    }
    if (hits.length > 1) {
        const where = hits.map((h) => `${h.tab.layoutName} / ${h.tab.sectionName} / ${h.tab.name}`).join('; ');
        return { error: `Die id "${widgetId}" kommt mehrfach vor (${where}).` };
    }
    return hits[0];
}

/**
 * Merge a patch onto a widget.
 *
 * `options` and `gridPos` are merged rather than replaced, because those are the
 * fields a caller almost always means to adjust one key of. An explicit null
 * removes a key — the only way to take an option away again without resending
 * the whole widget.
 *
 * `gridPos` used to be replaced, and the tool description said "the patch is
 * merged" without excepting it: `{"gridPos":{"h":17}}` — a height change, the
 * commonest single edit there is — came back as "gridPos.x muss eine ganze Zahl
 * sein", which reads like a complaint about a value the caller never sent.
 * A null inside gridPos is refused rather than honoured: x/y/w/h are all
 * required, so removing one only produces that same error one step later.
 */
function mergeWidget(widget, patch) {
    const next = { ...widget };
    for (const [key, value] of Object.entries(patch || {})) {
        if (value === null) {
            delete next[key];
        } else if (
            (key === 'options' || key === 'gridPos') &&
            value &&
            typeof value === 'object' &&
            !Array.isArray(value)
        ) {
            const merged = { ...(widget[key] || {}) };
            for (const [k, v] of Object.entries(value)) {
                if (v === null && key === 'options') {
                    delete merged[k];
                } else {
                    merged[k] = v;
                }
            }
            next[key] = merged;
        } else {
            next[key] = value;
        }
    }
    return next;
}

/** Find one layout by name, slug or id — same no-guessing rule as findTab. */
function findLayout(layouts, needle) {
    const n = String(needle || '').toLowerCase();
    const hits = (layouts || []).filter(
        (l) => l.id === needle || (l.name || '').toLowerCase() === n || (l.slug || '').toLowerCase() === n,
    );
    if (hits.length === 0) {
        return { error: `Kein Layout "${needle}" gefunden.` };
    }
    if (hits.length > 1) {
        return { error: `"${needle}" gibt es mehrfach — die Id angeben.` };
    }
    return { layout: hits[0] };
}

/**
 * A fresh section, complete with one tab.
 *
 * The frontend does the same when the user adds one: a section without tabs has
 * nothing to show and no activeTabId to point at.
 */
function makeSection(name, takenSlugs) {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const tabId = `tab-${stamp}`;
    return {
        id: `section-${stamp}`,
        name,
        slug: uniqueSlug(slugify(name), takenSlugs),
        tabs: [{ id: tabId, name: 'Dashboard', slug: 'dashboard', widgets: [] }],
        activeTabId: tabId,
    };
}

/** Append a new layout with one section and one tab. */
function insertLayout(layouts, name) {
    const section = makeSection('Standard', []);
    const layout = {
        id: `layout-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        slug: uniqueSlug(
            slugify(name),
            (layouts || []).map((l) => l.slug),
        ),
        sections: [section],
        activeSectionId: section.id,
    };
    return { layouts: [...(layouts || []), layout], layout, section };
}

/** Append a new section (with one tab) to the given layout. */
function insertSection(layouts, layoutId, name) {
    let created = null;
    const next = (layouts || []).map((layout) => {
        if (layout.id !== layoutId) {
            return layout;
        }
        created = makeSection(
            name,
            (layout.sections || []).map((sec) => sec.slug),
        );
        return { ...layout, sections: [...(layout.sections || []), created] };
    });
    return { layouts: next, section: created };
}

/**
 * The properties each navigation node accepts, beyond its structure.
 *
 * Deliberately different per kind, because they genuinely are: a tab button and a
 * section menu entry carry conditions (the section since #907), and a layout has
 * neither conditions, badges nor an aggregate. Setting one of those on a layout
 * would otherwise be stored and silently ignored — the exact failure this whole
 * schema effort exists to prevent.
 *
 * `name` is NOT here: renaming has its own permission level, and accepting it
 * through a property patch would let the write level bypass that gate. id, slug
 * and the child lists are absent because structure has its own tools, and the
 * slug has to stay put for URLs and navigate datapoints to keep working.
 */
const NODE_FIELDS = {
    layout: ['icon', 'hidden', 'defaultSectionId', 'settings', 'backgroundImage'],
    section: [
        'icon',
        'hidden',
        'defaultTabId',
        'conditions',
        'badges',
        'badgeAggregate',
        'settings',
        'backgroundImage',
    ],
    tab: [
        'icon',
        'hideLabel',
        'disabled',
        'hidden',
        'conditions',
        'badges',
        'badgeAggregate',
        'backgroundImage',
        'gridFill',
    ],
};

/**
 * Shape of a backgroundImage (#442).
 *
 * @param {any} value the patch value; null removes the image
 * @returns {string|null} what is wrong with it, or null when it is fine
 */
function backgroundImageError(value) {
    if (value === null) {
        return null;
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return 'backgroundImage ist ein Objekt { src, dp?, fit?, position?, dim? }.';
    }
    if (value.dp !== undefined && typeof value.dp !== 'string') {
        return 'backgroundImage.dp ist eine Datenpunkt-ID (String).';
    }
    const hasSrc = typeof value.src === 'string' && value.src.trim() !== '';
    const hasDp = typeof value.dp === 'string' && value.dp.trim() !== '';
    if (!hasSrc && !hasDp) {
        return 'backgroundImage.src fehlt — URL, /vis.0/…-Pfad, aura-file:, data:-URI, CSS-Farbe oder Verlauf (oder dp: Datenpunkt mit dem Bild).';
    }
    if (value.fit !== undefined && !['cover', 'contain', 'stretch', 'repeat'].includes(value.fit)) {
        return `backgroundImage.fit "${value.fit}" gibt es nicht — cover, contain, stretch oder repeat.`;
    }
    if (value.dim !== undefined && (typeof value.dim !== 'number' || value.dim < 0 || value.dim > 90)) {
        return 'backgroundImage.dim ist eine Zahl von 0 bis 90 (Prozent).';
    }
    return null;
}

/** Which navigation properties are currently set — for the dashboard overview. */
function nodeMarkers(node) {
    const marks = [];
    if (node.icon) {
        marks.push('Icon');
    }
    if (node.hidden) {
        marks.push('ausgeblendet');
    }
    if (node.disabled) {
        marks.push('deaktiviert');
    }
    if (typeof node.gridFill === 'boolean') {
        marks.push(node.gridFill ? 'Raster füllt den Bildschirm' : 'festes Raster');
    }
    if (Array.isArray(node.conditions) && node.conditions.length) {
        marks.push(`${node.conditions.length} Bedingung(en)`);
    }
    if (Array.isArray(node.badges) && node.badges.length) {
        marks.push(`${node.badges.length} Marker`);
    }
    if (node.badgeAggregate && node.badgeAggregate.enabled) {
        marks.push('Aggregat-Anzahl');
    }
    return marks;
}

/**
 * Merge a property patch into one layout, section or tab.
 *
 * Merged rather than replaced, for the same reason as widgets: a caller adjusting
 * one field should not have to resend the others and risk dropping them. A field
 * set to null is removed. badgeAggregate is merged key by key, being an object.
 */
function updateNode(layouts, kind, id, patch) {
    const allowed = NODE_FIELDS[kind];
    if (!allowed) {
        return { error: `Unbekannte Art "${kind}".` };
    }
    const unknown = Object.keys(patch || {}).filter((k) => !allowed.includes(k));
    if (unknown.length) {
        return {
            error:
                `Ein ${kind} kennt ${unknown.map((k) => `"${k}"`).join(', ')} nicht — ` +
                `erlaubt: ${allowed.join(', ')}. Zum Umbenennen aura_rename verwenden.`,
        };
    }
    if (patch && 'backgroundImage' in patch) {
        const bgError = backgroundImageError(patch.backgroundImage);
        if (bgError) {
            return { error: bgError };
        }
    }

    if (patch && 'gridFill' in patch && patch.gridFill !== null && typeof patch.gridFill !== 'boolean') {
        return { error: 'gridFill ist true (füllt den Bildschirm), false (festes Raster) oder null (wie Bereich).' };
    }

    const apply = (node) => {
        const next = { ...node };
        for (const [key, value] of Object.entries(patch || {})) {
            if (value === null) {
                delete next[key];
            } else if (key === 'badgeAggregate' && value && typeof value === 'object') {
                next.badgeAggregate = { ...(node.badgeAggregate || {}), ...value };
            } else {
                next[key] = value;
            }
        }
        return next;
    };

    let done = false;
    const next = (layouts || []).map((layout) => {
        if (kind === 'layout') {
            if (layout.id !== id) {
                return layout;
            }
            done = true;
            return apply(layout);
        }
        return {
            ...layout,
            sections: (layout.sections || []).map((section) => {
                if (kind === 'section') {
                    if (section.id !== id) {
                        return section;
                    }
                    done = true;
                    return apply(section);
                }
                return {
                    ...section,
                    tabs: (section.tabs || []).map((tab) => {
                        if (tab.id !== id) {
                            return tab;
                        }
                        done = true;
                        return apply(tab);
                    }),
                };
            }),
        };
    });
    return done ? { layouts: next } : { error: `Nichts mit der id "${id}" gefunden.` };
}

/**
 * Change the slug of a layout, section or tab — only when asked for explicitly
 * (#1056), as the editor's slug field does it. Same character set as there
 * (a-z, 0-9, -), and unique where it has to be: layouts among layouts, a section
 * within its layout, a tab within its section — otherwise the URL is ambiguous.
 *
 * @returns {{layouts?: object[], slug?: string, error?: string}}
 */
function reslugNode(layouts, kind, id, rawSlug) {
    const slug = String(rawSlug || '')
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '');
    if (!slug) {
        return { error: `"${rawSlug}" ist kein gültiger slug — erlaubt sind a-z, 0-9 und -.` };
    }
    const list = layouts || [];
    let siblings = null;
    if (kind === 'layout') {
        siblings = list;
    } else {
        for (const layout of list) {
            for (const section of layout.sections || []) {
                if (kind === 'section' && section.id === id) {
                    siblings = layout.sections || [];
                }
                if (kind === 'tab' && (section.tabs || []).some((t) => t.id === id)) {
                    siblings = section.tabs || [];
                }
            }
        }
    }
    if (!siblings || !siblings.some((n) => n.id === id)) {
        return { error: `Nichts mit der id "${id}" gefunden.` };
    }
    if (siblings.some((n) => n.id !== id && n.slug === slug)) {
        return { error: `Der slug "${slug}" ist an dieser Stelle schon vergeben.` };
    }
    const patch = (n) => (n.id === id ? { ...n, slug } : n);
    const next = list.map((layout) =>
        kind === 'layout'
            ? patch(layout)
            : {
                  ...layout,
                  sections: (layout.sections || []).map((section) =>
                      kind === 'section' ? patch(section) : { ...section, tabs: (section.tabs || []).map(patch) },
                  ),
              },
    );
    return { layouts: next, slug };
}

/**
 * Rename a layout, section or tab. The SLUG is deliberately left alone, exactly
 * as the editor does it: the slug is part of the URL, and of the navigate targets
 * the adapter publishes, so changing it on a rename would break bookmarks and
 * scripts for a cosmetic edit.
 */
function renameNode(layouts, kind, id, name) {
    let done = false;
    const next = (layouts || []).map((layout) => {
        if (kind === 'layout') {
            if (layout.id !== id) {
                return layout;
            }
            done = true;
            return { ...layout, name };
        }
        return {
            ...layout,
            sections: (layout.sections || []).map((section) => {
                if (kind === 'section') {
                    if (section.id !== id) {
                        return section;
                    }
                    done = true;
                    return { ...section, name };
                }
                return {
                    ...section,
                    tabs: (section.tabs || []).map((tab) => {
                        if (tab.id !== id) {
                            return tab;
                        }
                        done = true;
                        return { ...tab, name };
                    }),
                };
            }),
        };
    });
    return done ? { layouts: next } : { error: `Nichts mit der id "${id}" gefunden.` };
}

/**
 * Remove a layout, section or tab.
 *
 * Mirrors the editor's guards: the last layout and the last section of a layout
 * stay, and a section that would end up without tabs gets a fresh one — a section
 * with no tabs has nothing to render and no activeTabId to point at. The editor
 * silently declines; here it is an error, because a caller that asked for a
 * deletion deserves to hear that it did not happen.
 */
function removeNode(layouts, kind, id) {
    const list = layouts || [];
    if (kind === 'layout') {
        if (!list.some((l) => l.id === id)) {
            return { error: `Kein Layout mit der id "${id}".` };
        }
        if (list.length <= 1) {
            return { error: 'Das letzte Layout kann nicht gelöscht werden.' };
        }
        return { layouts: list.filter((l) => l.id !== id) };
    }

    let found = false;
    let refused = null;
    const next = list.map((layout) => {
        if (kind === 'section') {
            if (!(layout.sections || []).some((s) => s.id === id)) {
                return layout;
            }
            found = true;
            if ((layout.sections || []).length <= 1) {
                refused = `„${layout.name}“ hat nur diesen einen Bereich — er kann nicht gelöscht werden.`;
                return layout;
            }
            const sections = layout.sections.filter((s) => s.id !== id);
            return {
                ...layout,
                sections,
                activeSectionId: layout.activeSectionId === id ? sections[0].id : layout.activeSectionId,
            };
        }
        return {
            ...layout,
            sections: (layout.sections || []).map((section) => {
                if (!(section.tabs || []).some((t) => t.id === id)) {
                    return section;
                }
                found = true;
                const tabs = section.tabs.filter((t) => t.id !== id);
                if (tabs.length === 0) {
                    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                    tabs.push({ id: `tab-${stamp}`, name: 'Dashboard', slug: 'dashboard', widgets: [] });
                }
                return {
                    ...section,
                    tabs,
                    activeTabId: section.activeTabId === id ? tabs[0].id : section.activeTabId,
                };
            }),
        };
    });
    if (refused) {
        return { error: refused };
    }
    return found ? { layouts: next } : { error: `Nichts mit der id "${id}" gefunden.` };
}

/**
 * Reorder a list of layouts, sections or tabs.
 *
 * The caller gives the complete new order by name or id, not a from/to index
 * pair: an index is meaningless to someone who read the dashboard as a list of
 * names, and an off-by-one silently moves the wrong entry. Demanding the whole
 * set also makes omission impossible — leaving something out would otherwise
 * read as "delete it".
 */
function reorderNodes(list, order, label) {
    const byKey = new Map();
    for (const item of list) {
        byKey.set(item.id, item);
        byKey.set(String(item.name || '').toLowerCase(), item);
        if (item.slug) {
            byKey.set(String(item.slug).toLowerCase(), item);
        }
    }
    const picked = [];
    for (const key of order || []) {
        const item = byKey.get(key) || byKey.get(String(key).toLowerCase());
        if (!item) {
            return { error: `"${key}" gibt es unter den ${label} nicht.` };
        }
        if (picked.includes(item)) {
            return { error: `"${key}" kommt in der Reihenfolge mehrfach vor.` };
        }
        picked.push(item);
    }
    const missing = list.filter((item) => !picked.includes(item));
    if (missing.length) {
        return {
            error:
                `Die Reihenfolge muss alle ${label} enthalten — es fehlen: ` +
                `${missing.map((m) => `"${m.name}"`).join(', ')}.`,
        };
    }
    return { ordered: picked };
}

/**
 * Deep-rewrite `widgetId` references inside a copied set.
 *
 * Click actions carry them (`popup-widget`, `link-widget`) at many depths —
 * widget options, list entries, carousel items — so the walk is generic rather
 * than enumerating shapes. A reference to something outside the copied set is
 * left alone: it still points at a widget that exists. Mirrors
 * src-vis/utils/widgetCopy.ts, which does the same for copies made in the editor.
 */
function remapWidgetRefs(value, idMap) {
    if (!idMap || !idMap.size) {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => remapWidgetRefs(item, idMap));
    }
    if (value && typeof value === 'object') {
        const next = {};
        for (const [key, val] of Object.entries(value)) {
            next[key] =
                key === 'widgetId' && typeof val === 'string' && idMap.has(val)
                    ? idMap.get(val)
                    : remapWidgetRefs(val, idMap);
        }
        return next;
    }
    return value;
}

/**
 * Clone a list of widgets: fresh ids, cloned group children, references inside
 * the copy pointing at the copy. Returns the new list; `newDefs` collects the
 * group definitions the copy created.
 */
function cloneWidgets(widgets, defs, newDefs, suffix) {
    const idMap = new Map();
    const copies = (widgets || []).map((w) => cloneWidget(w, defs, newDefs, suffix, idMap));
    for (const key of Object.keys(newDefs)) {
        newDefs[key] = remapWidgetRefs(newDefs[key], idMap);
    }
    return remapWidgetRefs(copies, idMap);
}

/** A tab with a new id, a slug free in its new home, and cloned widgets. */
function cloneTab(tab, defs, newDefs, suffix, takenSlugs, name) {
    const label = name || tab.name;
    return {
        id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: label,
        slug: uniqueSlug(slugify(label), takenSlugs),
        widgets: cloneWidgets(tab.widgets || [], defs, newDefs, suffix),
        ...(tab.icon ? { icon: tab.icon } : {}),
    };
}

/** A section with a new id and cloned tabs. */
function cloneSection(section, defs, newDefs, suffix, takenSlugs, name) {
    const label = name || section.name;
    const taken = [];
    const tabs = (section.tabs || []).map((t) => {
        const copy = cloneTab(t, defs, newDefs, suffix, taken);
        taken.push(copy.slug);
        return copy;
    });
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    return {
        id: `section-${stamp}`,
        name: label,
        slug: uniqueSlug(slugify(label), takenSlugs),
        tabs,
        activeTabId: tabs.length ? tabs[0].id : undefined,
        ...(section.icon ? { icon: section.icon } : {}),
    };
}

/** Put a prepared section into a layout. */
function attachSection(layouts, layoutId, section) {
    return (layouts || []).map((l) => (l.id === layoutId ? { ...l, sections: [...(l.sections || []), section] } : l));
}

/** Put a prepared tab into a section. */
function attachTab(layouts, sectionId, tab) {
    return (layouts || []).map((l) => ({
        ...l,
        sections: (l.sections || []).map((s) => (s.id === sectionId ? { ...s, tabs: [...(s.tabs || []), tab] } : s)),
    }));
}

/** Take a tab out of whichever section holds it. */
function detachTab(layouts, tabId) {
    return (layouts || []).map((l) => ({
        ...l,
        sections: (l.sections || []).map((s) => ({ ...s, tabs: (s.tabs || []).filter((t) => t.id !== tabId) })),
    }));
}

/** Take a section out of whichever layout holds it. */
function detachSection(layouts, sectionId) {
    return (layouts || []).map((l) => ({ ...l, sections: (l.sections || []).filter((s) => s.id !== sectionId) }));
}

/**
 * Copy or move one widget into another tab.
 *
 * A copied widget needs a new id, and a copied GROUP needs new group-def ids too:
 * sharing a defId would make the copy and the original the same children, so
 * editing one would change the other with nothing to suggest why.
 */
function cloneWidget(widget, defs, newDefs, suffix, idMap) {
    const copy = JSON.parse(JSON.stringify(widget));
    copy.id = `${widget.id}-${suffix}`;
    if (idMap) {
        idMap.set(widget.id, copy.id);
    }
    const oldDefId = copy.options && copy.options.defId;
    if (typeof oldDefId === 'string' && defs[oldDefId]) {
        const nextDefId = `${oldDefId}-${suffix}`;
        copy.options.defId = nextDefId;
        newDefs[nextDefId] = (defs[oldDefId] || []).map((child) => cloneWidget(child, defs, newDefs, suffix, idMap));
    }
    return copy;
}

/** Insert a new tab, returning the new layout tree and the created tab. */
function insertTab(layouts, sectionId, name, widgets) {
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let created = null;
    const next = layouts.map((layout) => ({
        ...layout,
        sections: (layout.sections || []).map((section) => {
            if (section.id !== sectionId) {
                return section;
            }
            const slug = uniqueSlug(
                slugify(name),
                (section.tabs || []).map((t) => t.slug),
            );
            created = { id, name, slug, widgets: widgets || [] };
            return { ...section, tabs: [...(section.tabs || []), created] };
        }),
    }));
    return { layouts: next, tab: created };
}

/** Replace one tab's widget list inside the layout tree, returning a new tree. */
function replaceTabWidgets(layouts, tabId, widgets) {
    return layouts.map((layout) => ({
        ...layout,
        sections: (layout.sections || []).map((section) => ({
            ...section,
            tabs: (section.tabs || []).map((tab) => (tab.id === tabId ? { ...tab, widgets } : tab)),
        })),
    }));
}

/** Every state id in the installation, aliases included. */
async function listStateIds(adapter) {
    const [plain, aliases] = await Promise.all([
        adapter.getObjectViewAsync('system', 'state', { startkey: '', endkey: '香' }),
        // getObjectView('state') does NOT return alias objects. Without this second
        // range query an alias-only installation validates as "datapoint does not
        // exist" for every widget.
        adapter.getObjectViewAsync('system', 'state', { startkey: 'alias.', endkey: 'alias.香' }),
    ]);
    const ids = new Set();
    for (const rows of [plain && plain.rows, aliases && aliases.rows]) {
        for (const row of rows || []) {
            if (row && row.id) {
                ids.add(row.id);
            }
        }
    }
    return ids;
}

/**
 * The logging adapters switched on for a datapoint, from `common.custom`.
 *
 * Exactly the rule the frontend uses (detectHistoryAdapters in
 * hooks/useChartHistory.ts): an entry counts when it is enabled and its instance
 * belongs to history, influxdb, sql or victoriametrics. A chart on a datapoint
 * with none of them has nothing to draw and stays empty forever — which is the one chart mistake
 * that looks like a working configuration from every angle.
 *
 * @param {object} custom the object's common.custom
 * @returns {string[]} instance ids, e.g. ['influxdb.0']
 */
function loggingInstances(custom) {
    if (!custom || typeof custom !== 'object') {
        return [];
    }
    return Object.entries(custom)
        .filter(([key, val]) => val && val.enabled && /^(history|influxdb|sql|victoriametrics)\./.test(key))
        .map(([key]) => key);
}

/**
 * The logging adapter instances this installation has.
 *
 * Needed twice over: a datapoint may name an instance that was uninstalled (its
 * `custom` entry survives), and nothing anywhere lists what IS available — so a
 * model configuring a chart has to guess the instance name. A query against a
 * missing instance does not fail either; `sendTo` waits for an answer nobody will
 * send, and the client eventually times out.
 *
 * @param {object} adapter ioBroker adapter instance
 * @returns {Promise<string[]>} instance ids, e.g. ['influxdb.0']
 */
async function readLoggingInstances(adapter) {
    try {
        const view = await adapter.getObjectViewAsync('system', 'instance', {
            startkey: 'system.adapter.',
            endkey: 'system.adapter.香',
        });
        return (view && view.rows ? view.rows : [])
            .map((row) => String((row && row.id) || '').replace('system.adapter.', ''))
            .filter((id) => /^(history|influxdb|sql|victoriametrics)\.\d+$/.test(id))
            .sort();
    } catch {
        // A failed lookup must not turn into "no instance installed" — that would
        // report every logged datapoint as recorded by a ghost.
        return null;
    }
}

/**
 * What the objects behind a handful of datapoints declare.
 *
 * Only the fields a check can act on, and only for the ids actually referenced —
 * the object view would hand over every state in the installation, which for the
 * question "does this state accept a write" is thousands of times more data than
 * the answer needs.
 *
 * @param {object} adapter ioBroker adapter instance
 * @param {Iterable<string>} ids the datapoint ids to look up
 * @param {number} [max] safety cap; beyond it the rest is skipped
 * @returns {Promise<Map<string, object>>} id → { type, role, write, min, max, unit, states, name, logging }
 */
async function readStateMeta(adapter, ids, max = 400) {
    const wanted = [...new Set([...ids])].slice(0, max);
    const meta = new Map();
    const chunk = 40;
    for (let i = 0; i < wanted.length; i += chunk) {
        const slice = wanted.slice(i, i + chunk);
        const objs = await Promise.all(slice.map((id) => adapter.getForeignObjectAsync(id).catch(() => null)));
        slice.forEach((id, n) => {
            const common = objs[n] && objs[n].common;
            if (!common) {
                return;
            }
            meta.set(id, {
                type: common.type,
                role: common.role,
                write: common.write,
                min: common.min,
                max: common.max,
                unit: common.unit,
                states: common.states,
                name: typeof common.name === 'string' ? common.name : undefined,
                logging: loggingInstances(common.custom),
            });
        });
    }
    return meta;
}

/**
 * The last value and its timestamp for the given ids.
 *
 * The question a grown dashboard needs answered is not "does this state exist"
 * but "is anything still writing to it": five generations of datapoints for the
 * same heat pump all exist, and only one of them is alive.
 *
 * @param {object} adapter ioBroker adapter instance
 * @param {Iterable<string>} ids the datapoint ids to read
 * @param {number} [max] safety cap
 * @returns {Promise<Map<string, {val: any, ts: number, ack: boolean}|null>>}
 */
async function readStateValues(adapter, ids, max = 400) {
    const wanted = [...new Set([...ids])].slice(0, max);
    const out = new Map();
    const chunk = 40;
    for (let i = 0; i < wanted.length; i += chunk) {
        const slice = wanted.slice(i, i + chunk);
        const states = await Promise.all(slice.map((id) => adapter.getForeignStateAsync(id).catch(() => null)));
        slice.forEach((id, n) => {
            const s = states[n];
            out.set(id, s ? { val: s.val, ts: s.ts, ack: s.ack } : null);
        });
    }
    return out;
}

module.exports = {
    loggingInstances,
    pinLock,
    pinLockedRefusal,
    PIN_LOCKED_LABEL,
    PIN_LOCKED_NOTE,
    readLoggingInstances,
    readStateMeta,
    readStateValues,
    allTabs,
    findLayout,
    findWidget,
    mergeWidget,
    NODE_FIELDS,
    nodeMarkers,
    removeNode,
    renameNode,
    reslugNode,
    insertLayout,
    insertSection,
    findPopupView,
    findPreset,
    findSection,
    insertTab,
    readPopupViews,
    readPresets,
    readRenderReports,
    requestRenderProbe,
    renderReportEntry,
    mergeRenderReport,
    RENDER_REPORT_TABS,
    slugify,
    uniqueSlug,
    writeGroupDefs,
    replaceGroupDefs,
    writePopupViews,
    writePresets,
    cloneWidget,
    cloneWidgets,
    cloneSection,
    cloneTab,
    attachSection,
    attachTab,
    detachSection,
    detachTab,
    remapWidgetRefs,
    collectDefIds,
    designColumns,
    hostOf,
    readCanvas,
    readFrontendConfig,
    findTab,
    backupRetention,
    backupTime,
    listBackups,
    listStateIds,
    readDashboard,
    readGrid,
    readGroupDefs,
    pruneBackups,
    reorderNodes,
    replaceTabWidgets,
    restoreBackup,
    updateNode,
    writeBackup,
    writeDashboard,
};
