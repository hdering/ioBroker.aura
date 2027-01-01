'use strict';

/**
 * The AURA MCP tool surface.
 *
 * Pairs with the ioBroker MCP server: that one knows which datapoints exist, in
 * which room, on which device. This one knows what AURA can render, what the
 * dashboard looks like today, whether a proposed configuration is valid — and
 * writes it. The division of labour is stated in INSTRUCTIONS below, which the
 * client hands to the model on connect, so it does not have to be guessed.
 */

const { renderNamedTypes, renderTypeIndex, renderTypeDetail, renderWidgetShape } = require('./render');
const { findRecipe, renderRecipe, renderRecipeIndex, RECIPES } = require('./recipes');
const { renderReview, reviewWidgets } = require('./review');
const { auditDashboard, renderAudit } = require('./audit');
const { collectDatapointRefs } = require('./dpFit');
const shared = require('../shared/auraShared');
const { RUNTIME_HEIGHT_TYPES, estimateVerdict, measureWidget, renderMeasure, renderRendered } = require('./measure');
const { designCanvas, renderCanvas } = require('./canvas');
const { elementTokenIndex, readThemeChoice, renderPalette, renderTheme, themeValues } = require('./theme');
const { resolveBaseUrl } = require('./clientConfig');
const { adapterDelay, adapterTimers } = require('../timers');
const { ownPortNumber } = require('../serverBind');
const { createAdapterIcons, ioBrokerIconSource } = require('../adapterIcons');
const { listWebComponents } = require('./webComponents');
const { TRIM_REFUSAL, findTrimMark, slimPayload } = require('./slim');
const { validateAny, validateTab, verticalCompact, widgetListOf } = require('./validate');
const {
    STRUCTURE_NOTE,
    hydrateReleased,
    lockedHostOf,
    lockedView,
    missingContentHint,
    sectionGate,
    releaseHint,
    skeletonOf,
    vaultDefIds,
    writeTabRefusal,
} = require('./protectedView');
const {
    allTabs,
    collectDefIds,
    pinLock,
    pinLockedRefusal,
    PIN_LOCKED_LABEL,
    PIN_LOCKED_NOTE,
    readLoggingInstances,
    readStateMeta,
    readStateValues,
    findLayout,
    findPopupView,
    findPreset,
    findWidget,
    mergeWidget,
    findSection,
    insertLayout,
    insertSection,
    insertTab,
    readPopupViews,
    readPresets,
    readRenderReports,
    requestRenderProbe,
    reorderNodes,
    writeGroupDefs,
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
    slugify,
    uniqueSlug,
    designColumns,
    findTab,
    hostOf,
    backupRetention,
    backupTime,
    listBackups,
    listStateIds,
    readCanvas,
    readDashboard,
    readFrontendConfig,
    readGrid,
    readGroupDefs,
    removeNode,
    nodeMarkers,
    renameNode,
    reslugNode,
    replaceTabWidgets,
    replaceGroupDefs,
    restoreBackup,
    updateNode,
    writeBackup,
    writeDashboard,
} = require('./auraConfig');

/**
 * Handed to the model on connect (the `instructions` field of `initialize`).
 * Short on purpose: it is prompt budget on every conversation.
 */
const INSTRUCTIONS = [
    'AURA is an ioBroker dashboard. These tools describe what it can render, read its current',
    'configuration and change it.',
    '',
    'Writing can get things wrong. Show the user what you intend to change before',
    'you write it, prefer aura_add_widget over aura_write_tab (which discards everything else in the',
    'tab), and name the backup file from the answer so the change can be undone.',
    '',
    'REQUIREMENT: this server knows NO datapoints. The ioBroker MCP server is the only source —',
    'list_rooms, list_functions, list_devices, search_objects, get_object. If it is not connected,',
    'say so and stop rather than inventing datapoint ids: an invented id passes as a string and',
    'produces a widget that silently shows nothing.',
    'Both servers must point at the SAME ioBroker installation, or the ids will not resolve here.',
    'An id that exists is not yet an id that works: a control on a state with common.write false looks',
    'right everywhere and does nothing when pressed. aura_validate names those — read its warnings.',
    '',
    'Workflow for building something:',
    '1. aura_dashboard — layouts, sections, tabs, grid geometry, column width.',
    '2. aura_recipes — finished, valid widgets for the usual jobs. Start from the closest one whenever',
    '   there is one; the schema alone reliably produces bare one-value tiles.',
    '3. aura_tab on a tab the user already has — their own dashboard is the style to match.',
    '4. aura_widget_types, then aura_widget_schema for the few types you will use.',
    '5. Get the datapoint ids from the ioBroker MCP.',
    '6. aura_validate — always. A misnamed option is otherwise ignored silently and the user',
    '   is left wondering why the setting did nothing. The same goes for a setting on the wrong',
    '   display: a list row is drawn by its displayType, and everything the display does not read',
    '   is dropped without a word. Read its warnings, not only the errors:',
    '   a chart on a datapoint that no history adapter records is valid JSON and an empty chart',
    '   for ever. Charts need a LOGGED datapoint — ask the ioBroker MCP or the user, and offer',
    '   to switch recording on rather than delivering a frame with no data in it.',
    '   Its answer ends with validated="…": pass that to the write tool INSTEAD of the payload,',
    '   so a tab of fifteen widgets does not go through the conversation twice. Every write',
    '   validates on its own too and refuses on any error, so a separate call is a check before',
    '   committing, not a toll on every write.',
    '7. aura_measure whenever you set a height for a list, table, gauge or chart. Every line of its',
    '   answer says how the type behaves with height: „fills“ takes anything above the minimum (nothing',
    '   can overflow — stop resizing it), „content“ has to be computed to the row or it scrolls,',
    '   „runtime“ becomes plannable only with options.maxRows, „children“ takes its height from the',
    '   group children, „source“ gets its content from an instance or from free HTML and CAN overflow',
    '   with no number to compare against — check that one in the browser (aura_rendered). A line that',
    '   says ACHTUNG names options that replace the typography the measurement was made with; its',
    '   verdict is „NICHT BEURTEILBAR“ — check that widget with aura_rendered. Rows are not',
    '   pixels, and a list cut off after nine of sixteen rows looks correct in the JSON. Its number',
    '   follows the layout, the options and the row displays you set (a card row is twice a default one,',
    '   a second line per entry adds half again, a contact or state chip row is taller than a value row)',
    '   — measure the widget you are about to write, not a plain one.',
    '8. aura_write_tab or aura_add_widget. Every write backs the configuration up first.',
    '',
    'Build the dashboard, not the minimum the schema accepts. A room is one list widget (autolist or',
    'list with per-row displays), not eight value tiles. A counter becomes a chart with delta',
    'aggregation, not a raw reading. A measurement with a good and a bad range gets colorThresholds, a',
    'state worth noticing gets a condition or a badge. Leaving every option at its default is a',
    'defensible way to write valid JSON and a poor way to build a dashboard — fetch the recipe instead.',
    '',
    'Structure: aura_create_tab adds a page, aura_create_section a menu entry, aura_create_layout a',
    'whole separate view with its own URL. Reach for the last one only when the user asks for a',
    'separate screen — another page inside an existing view is a tab.',
    'Popups: aura_popups, aura_popup, aura_write_popup — the views that open on a widget click.',
    'Navigation: aura_update_node sets the properties of a layout, section or tab button — icon, hidden,',
    'conditions, badges and the badge aggregate on a tab or section. aura_dashboard shows which are set.',
    'Popups are not a special case: aura_add_widget, aura_update_widget, aura_copy_widget and',
    'aura_delete take a popup view wherever they take a tab, addressed by its name.',
    'PIN-protected sections/tabs are NOT empty: their content is held server-side and the tools say',
    '„PIN-geschützt, Inhalt nicht einsehbar“ where a widget count would be. Do not read that as data loss',
    'and do not offer to rebuild them. Without a release they answer with the structure only (id, type,',
    'gridPos — enough for aura_measure, aura_rendered and geometry work) and refuse every write; the user',
    'releases one view at a time in the editor („Über MCP bearbeitbar“). Never ask for the PIN.',
    'Review: aura_review with no tab sweeps the whole dashboard for dead datapoints, states nothing has',
    'written to in weeks, options a widget no longer reads and duplicate ids — the answer to "why is this',
    'tile empty". Offer it for any dashboard that has grown over time.',
    'Size: aura_measure converts rows to pixels for THIS dashboard and compares them with the measured',
    'height a type needs. It also returns the URL of the tab — the only way anyone can check how it looks.',
    'Reality check: aura_rendered gives the heights the BROWSER measured — what it rendered, what the',
    'content needs, what scrolls, and which widgets draw nothing at all. aura_measure works off a table',
    'measured once, which ages with every change to the styling; where the two disagree, the browser is',
    'right. A card that is simply bigger than it needs to be is reserve and is reported as no such',
    'disagreement. For a tab nobody has open — the tab you have just built — pass tab=… and probe=true:',
    'a live frontend renders it off-screen and measures it there. Do that after building a tab; it is',
    'the only check that sees the result, and it needs no human to open anything.',
    'Many widgets at once: aura_update_widgets takes a list of patches, validates the END state and writes',
    'once. Rearranging a column with single writes fails on intermediate overlaps the final layout does',
    'not have, and forces a write order to be worked out by hand — this needs none.',
    'Budget: aura_widget_types accepts group=control|special|layout, aura_widget_schema brief=true,',
    'options=[…] for single keys, and sharedTypes=false with aura_types to fetch a named type once',
    'instead of having it reprinted with every widget type.',
    'One widget: aura_update_widget changes it in place — in a tab, or in a group with defId. The',
    'patch is merged, so an adjustment cannot lose the options you did not mention.',
    'Groups: aura_group, aura_write_group — the children of a group, panels or universal widget',
    '(pass the defId from its options).',
    'aura_review on one tab also names what would make it better — the answer to "why does my dashboard',
    'look so bare". Offer it when the user asks about an existing tab.',
    'Find: aura_find locates widgets by datapoint, type or title across tabs, groups and popups —',
    'use it instead of reading every tab when you need to know where something is used.',
    'Rename: aura_replace_datapoint swaps a datapoint id (or a whole folder, mode "prefix") in every widget —',
    'the answer when the user moved or renamed objects in ioBroker. dryRun first, show the list.',
    'Order: aura_reorder puts layouts, sections or tabs in a new sequence — give the complete order.',
    'Reuse: aura_copy_node copies or moves a whole tab, section or layout; aura_copy_widget does the',
    'same for one widget. Copies get fresh ids, so editing the copy leaves the original alone.',
    'aura_add_widget appends into a group when you pass its defId or widgetId — no need to rewrite',
    'the whole child list with aura_write_group.',
    'Reuse: aura_presets, aura_insert_preset',
    'and aura_save_preset work with the saved widget blueprints.',
    'Undo: every change writes a backup first. aura_backups lists them, aura_restore puts one back —',
    'offer that when a change did not turn out as intended.',
    'aura_rename changes a display name and leaves the slug alone ("slug" changes it on request). Jumps:',
    'link-tab / link-widget take the ids aura_dashboard lists. aura_delete removes a widget, tab,',
    'section, layout or popup and takes its content with it — confirm with the user first.',
    'Both may be unavailable; the permission line at the end says what this connection allows.',
    '',
    'Conditions, badges, clickAction and the other shared settings live INSIDE options, never on the',
    'widget itself — written one level too high they are silently ignored.',
    'Text bindings: a datapoint written into a text shows its live value, so a value rarely needs a widget',
    'of its own. A widget title takes [[0_userdata.0.Temp]]; a marker label (badges[].label with style',
    '"label"), the HTML widget content and the value widget template take {0_userdata.0.Temp}, plus',
    '{dp} for the widget own datapoint, {id;round(0)} through operations and {{ a + b }} as an expression.',
    'Any widget can show extra values in its header: options.headerItems, each a datapoint, a value the',
    'widget already has (main value, list sum/count) or a text with bindings, on a slot beside the title or',
    'in a second header row, expanded and/or folded (defaultCollapsed) — recipe "eingeklappt-mit-wert".',
    'gridPos is in grid cells: x/w columns, y/h rows. Widgets must not overlap.',
    'The column count in aura_dashboard is what the existing widgets use, not a hard limit — going',
    'wider warns rather than fails, because the grid grows with the content.',
    'Screen size: if the user has drawn guidelines in the editor, aura_dashboard states the target',
    'device and how many columns and rows fit on it. Build a tab to that budget — beyond it the user',
    'has to scroll. If no guidelines are set, ask what screen the dashboard is for before laying out',
    'a whole tab.',
    'A widget whose rows appear at runtime (autolist, statusoverview) has no height you can plan —',
    'set options.maxRows and it does: the rest shows up as a „+N weitere“ row instead of being cut',
    'off silently, and aura_measure then computes the height to the row.',
    'statusoverview can remember a hint until somebody closes it (latchBattery/latchUnreach — the adapter',
    'keeps the list, so a LOWBAT that flips back to false stays listed; trackBatteryChanges records battery',
    'changes without that list, also preventive ones) and put buttons at the end of a',
    'row that write a datapoint (rowActions, placeholders {id} {device} {serial} {name} {room}) —',
    'recipe "batterie-merkliste". Layout "twoline" draws two-line rows with large touch buttons for that;',
    'layout "table" puts every row part in a column aligned across all rows (values under each other);',
    'options.rowParts orders, places (start/meta/end; twoline: line 1/line 2/right) and hides the row parts',
    'in default/compact/table/twoline; options.tableHeader:false drops the column-name row of the table;',
    'layout "history" ("Zuletzt gewechselt") lists what was closed (status.<cat>.history: when, by button or',
    'detected, how long weak, how long the battery before lasted) — a second instance next to the live one,',
    'without the latch options; maxRows makes its height plannable. A false alarm that never clears (an',
    'empty wallbox at 0 %) is ignored, not excluded by hand: latchIgnore puts „Ignorieren“ on each row,',
    'scripts write "ignore:<id>" to status.<cat>.cmd (list in status.<cat>.ignored).',
    'Web components: a "webcomponent" widget shows an element an installed adapter brings (the flow',
    'diagram of flow …). aura_web_components lists them — take wcTag and the keys of wcSettings from there.',
    'Reading a tab: aura_tab trims an embedded file (a group background as a data: URI) to its head —',
    'one such image made that answer 943 KB against 16 KB of widgets. groupDefs="summary" leaves the',
    'group children out as well. A trimmed payload is refused by the write tools, so patch what changed',
    'with aura_update_widget instead of writing a trimmed copy back.',
    'Colours: never write a hex value into a widget. aura_dashboard hands over this dashboard’s palette',
    'and aura_theme has the rest — var(--accent-green), var(--text-secondary) and so on follow the theme',
    'the user picked and their light/dark switch; a fixed colour holds up in one theme and clashes in the next.',
    'The per-element tokens (--light-on, --switch-bg, --chip-active …) are NOT defined in the CSS unless',
    'the user has set one: var(--light-on) on its own is invalid CSS and paints nothing at all. Always',
    'write them with their fallback — var(--light-on, var(--accent-yellow)) — exactly as aura_theme',
    'prints them. aura_validate reports a bare one.',
    'Answer the user in the language they used.',
].join('\n');

/**
 * What the endpoint is allowed to do, set in the adapter configuration.
 *
 * Escalating, not independent flags: each level includes the ones before it. The
 * order follows how hard a mistake is to undo — content can be rewritten from a
 * backup, a rename breaks nothing structural, a deletion takes the widgets with
 * it. Default is `read`, so switching MCP on grants nothing until it is raised.
 */
const LEVELS = ['read', 'write', 'rename', 'delete'];

function levelIndex(mode) {
    const i = LEVELS.indexOf(String(mode || 'read'));
    return i < 0 ? 0 : i;
}

/** The tools available at this level. */
function toolsFor(mode) {
    const max = levelIndex(mode);
    return TOOLS.filter((t) => levelIndex(t.level) <= max).map(({ level, ...tool }) => tool);
}

const TOOLS = [
    {
        name: 'aura_dashboard',
        level: 'read',
        description:
            'Layouts, sections and tabs of the running AURA instance with their widget counts, plus the grid ' +
            'geometry, the column width this dashboard is designed for and the target screen the user drew ' +
            'with the guidelines (how many columns and rows fit without scrolling). Start here.',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'aura_widget_types',
        level: 'read',
        description:
            'Every AURA widget type with label, default size and available layouts. Pick from here, then fetch ' +
            'the options of the chosen types with aura_widget_schema. Narrow it with group when you already ' +
            'know the kind of widget you need — the full list is long.',
        inputSchema: {
            type: 'object',
            properties: {
                group: { type: 'string', description: 'Only one category: control, special or layout.' },
            },
        },
    },
    {
        name: 'aura_widget_schema',
        level: 'read',
        description:
            'Full option documentation for the named widget types, plus the structure of a widget object. Ask ' +
            'only for the types you intend to use — the complete schema is large. Budget: ask for several types ' +
            'in ONE call (the shared types are then printed once), narrow with options, and set ' +
            'sharedTypes=false plus shape=false on follow-up calls — the named-type block alone is two thirds ' +
            'of the answer.',
        inputSchema: {
            type: 'object',
            properties: {
                types: { type: 'array', items: { type: 'string' }, description: 'e.g. ["switch","thermostat"]' },
                brief: {
                    type: 'boolean',
                    description: 'Names and types only, no descriptions — about a third of the size.',
                },
                options: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Only these option keys, e.g. ["entries","rowConditions"]. Omitted = all of them.',
                },
                sharedTypes: {
                    type: 'boolean',
                    description:
                        'Print the named types (Condition, CustomCell, …). Default true. False names them with ' +
                        'their size instead — fetch what you need with aura_types.',
                },
                shape: {
                    type: 'boolean',
                    description: 'Repeat the "Aufbau eines Widgets" block. Default true; false on follow-up calls.',
                },
                customFrom: {
                    type: 'string',
                    description:
                        'A fixed layout (e.g. "default", "card", "dial"): also print the custom grid the editor ' +
                        'builds from it — the starting point for layout "custom" (options.customGrid). Its cells ' +
                        'show which fields and components the widget offers (all component keys: ' +
                        'widgets.<type>.customGridComponents). Any grid may also mirror a chart: cell type "widget" ' +
                        'with embedWidgetId of another chart widget (echart, chart, echartsPreset) on a tab or in a ' +
                        'popup view (#838), or draw its own history: chartSource "own" plots chartDp (default: the widget\'s main ' +
                        'datapoint) with chartRange/chartStyle/chartColor/chartYAxis/chartXAxis/chartGrid (#1098). ' +
                        'An echart with layout "custom" places its own plot as component "chart".',
                },
            },
            required: ['types'],
        },
    },
    {
        name: 'aura_types',
        level: 'read',
        description:
            'The named types by name — WidgetCondition, CustomCell, StaticListEntry, ColorThreshold and the ' +
            'rest. The companion to aura_widget_schema with sharedTypes=false: fetch a type once instead of ' +
            'having it reprinted with every widget type that references it.',
        inputSchema: {
            type: 'object',
            properties: {
                names: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'e.g. ["WidgetCondition","CustomCell"] — the names from the type lines.',
                },
                brief: { type: 'boolean', description: 'Without the field descriptions.' },
            },
            required: ['names'],
        },
    },
    {
        name: 'aura_recipes',
        level: 'read',
        description:
            'Worked examples: complete, valid widgets for the jobs that come up — a room as one list ' +
            'instead of many tiles, a counter as consumption bars, a tile with colour thresholds and ' +
            'conditions, a status overview, a whole room tab, a countdown that switches a device on for a ' +
            'while (runs in the adapter, scriptable through its cmd state). Without an id it lists what is there. Read ' +
            'the closest one before building something of that kind; it shows which options actually ' +
            'matter, which the schema alone does not.',
        inputSchema: {
            type: 'object',
            properties: {
                id: { type: 'string', description: 'Recipe id from the list. Omitted = the list itself.' },
            },
        },
    },
    {
        name: 'aura_tab',
        level: 'read',
        description:
            'The widgets of one tab as JSON, including the group definitions they reference. Use it as a ' +
            'template for style and sizing, and to find free space. An embedded file (a group background as ' +
            'a data: URI) is trimmed to its head — a model cannot read one anyway, and one such image made ' +
            'this answer 943 KB against 16 KB of widgets. images="full" hands them over whole; a trimmed ' +
            'payload is refused by the write tools, so it cannot destroy an image by being written back. ' +
            'A linked tab (one tab shown in several layouts, „verknüpft mit …“ in aura_dashboard) answers ' +
            'with its original — reading and writing widgets always goes to the original, while ' +
            'aura_rename, aura_reorder, aura_delete and aura_copy_node act on the link itself.',
        inputSchema: {
            type: 'object',
            properties: {
                tab: { type: 'string', description: 'Tab name, slug or id.' },
                layout: { type: 'string', description: 'Layout name or slug, when the tab name is ambiguous.' },
                section: { type: 'string', description: 'Section name or slug, when the tab name is ambiguous.' },
                groupDefs: {
                    type: 'string',
                    enum: ['full', 'summary', 'none'],
                    description:
                        'How much of the group definitions comes along. Default "full". "summary" lists only ' +
                        'the child count and types per group (read one with aura_group), "none" leaves them ' +
                        'out — use either when the tab is only being read as a template.',
                },
                images: {
                    type: 'string',
                    enum: ['trim', 'full'],
                    description:
                        'Embedded files (data: URIs). Default "trim": head plus size. "full" only when the ' +
                        'payload is to be written somewhere else unchanged.',
                },
            },
            required: ['tab'],
        },
    },
    {
        name: 'aura_review',
        level: 'read',
        description:
            'Looks over what already exists. Two halves: style — rows of single-value tiles that belong in one ' +
            'list, numbers without a good or bad range, a meter shown as its raw reading, a tab where nothing ' +
            'reacts to anything; and health — datapoints that no longer exist, datapoints nothing has written ' +
            'to in weeks, options the widget does not read any more, settings one level too high, values the ' +
            'schema does not know (the same check aura_validate runs before a write, here over what is ' +
            'STORED — an unknown layout renders as the default without a word), duplicate ' +
            'widget ids, groups whose children are gone, empty tabs. A named tab is reviewed on its own; ' +
            'without a tab (or with scope="all") it sweeps every tab, popup and group in the dashboard, which ' +
            'is where the health half earns its keep. Suggestions, not edits.',
        inputSchema: {
            type: 'object',
            properties: {
                tab: {
                    type: 'string',
                    description: 'Tab or popup view: name, slug or id. Omitted = the whole dashboard.',
                },
                mode: {
                    type: 'string',
                    enum: ['style', 'health', 'both'],
                    description:
                        'Default: both for one tab, health for the whole dashboard (the style remarks would ' +
                        'otherwise repeat per tab).',
                },
                scope: {
                    type: 'string',
                    enum: ['tab', 'all'],
                    description:
                        'How far the health half looks. Default "tab" when a tab is named (that tab and the ' +
                        'groups it uses), "all" otherwise. Pass "all" together with a tab to get the style ' +
                        'remarks for the tab and the health sweep for the whole dashboard.',
                },
                staleDays: {
                    type: 'number',
                    description: 'How many days without a change count as stale. Default 14.',
                },
                layout: { type: 'string' },
                section: { type: 'string' },
            },
        },
    },
    {
        name: 'aura_theme',
        level: 'read',
        description:
            'The colours of THIS dashboard as the CSS tokens a widget should use — var(--accent-green), ' +
            'var(--text-secondary) and the rest — with the value each one has in the theme the user has ' +
            'selected. Ask before you write any colour: a hard-coded hex holds up in one theme and clashes ' +
            'in the next, and the user switches light/dark.',
        inputSchema: {
            type: 'object',
            properties: {
                elements: {
                    type: 'boolean',
                    description:
                        'Also list the optional per-element tokens (switch, shutter, gauge, chips …). ' +
                        'Default true; false keeps the answer to the base palette.',
                },
            },
        },
    },
    {
        name: 'aura_measure',
        level: 'read',
        description:
            'Does the content fit in the height you gave it? Converts rows to pixels for this dashboard and ' +
            'compares them with what the widget type actually needs — measured in the real frontend, not ' +
            'estimated. Answers "do 16 list rows fit in h=14" without the arithmetic, and names a height that ' +
            'works. Takes an existing tab, or a widget/tab JSON before you write it. Run it whenever you set a ' +
            'height for a list, a table, a gauge or a chart. A list row is measured per layout, per option ' +
            '(second line, header) and per row display — a contact, a state chip or a date picker is taller ' +
            'than a value row, and a list that mixes them is summed row by row. The measured heights are ' +
            "re-computed for THIS dashboard's font scale and widget padding, so they hold for the " +
            'installation and not just for a default one. The answer names the factors that are NOT in the ' +
            'number. With guidelines set it also names the widgets that end outside the target screen. The status ' +
            "overview's card layout is computed as a grid: columns from the width and cardMinWidth, grid rows from " +
            'maxRows, each row as tall as its tallest tile — with the heights for one, two and three name lines and ' +
            'a warning when maxRows needs more grid rows than fit.',
        inputSchema: {
            type: 'object',
            properties: {
                tab: { type: 'string', description: 'Measure the widgets of this tab or popup view.' },
                json: { type: 'string', description: 'Alternative: a widget or aura-tab payload, as a string.' },
                items: {
                    type: 'number',
                    description:
                        'Rows to assume for a type that only knows its content at runtime (autolist, status ' +
                        'overview): with 16 the answer is for 16 rows. The row display is taken from ' +
                        'options.entryDisplay, so an autolist of contacts is not measured as one of values.',
                },
                layout: { type: 'string' },
                section: { type: 'string' },
            },
        },
    },
    {
        name: 'aura_rendered',
        level: 'read',
        description:
            'What the widgets ACTUALLY measure in the browser: rendered height, content height, whether ' +
            'anything scrolls, and content that reaches into the card padding or is cut off without scrolling ' +
            '(„RAGT … IN DEN RAND“ / „ABGESCHNITTEN“) — reported by the frontend itself, not computed. This is the check on ' +
            'aura_measure: its numbers come from a table measured once and that table ages with every ' +
            'change to the styling. The estimate is held against the CONTENT height, and only where that is a ' +
            'real requirement (something scrolls, or the card sizes itself) — a card with deliberate reserve ' +
            'is not a finding, and a [fills] type has no requirement to miss. Every widget of the tab gets a ' +
            'line, including the ones that draw nothing at all. A tab somebody has had OPEN since the adapter ' +
            'started is measured from that; for any other one pass probe=true and a live frontend renders it ' +
            'off-screen and measures it there — that is the check for a tab you have just built, and it needs ' +
            'no human to open anything. Every entry says how old it is and whether it came from a probe. A card with ' +
            'a scroll area also gets its remaining reserve in px; one pixel of overflow already counts as scrolling. ' +
            'For widgets whose rows appear at runtime the line says it is a snapshot of the entries there now — ' +
            'fill=true measures the worst case instead. A POPUP view (tab=<popup name or id>) is always probed: ' +
            'popups are only drawn while open, so a live frontend renders the view body off-screen at its own ' +
            'designed width and measures its widgets — the dialog title bar is not part of it.',
        inputSchema: {
            type: 'object',
            properties: {
                tab: {
                    type: 'string',
                    description:
                        'Only this tab (name, path or id) — or a popup view (name or id), which is then probed. ' +
                        'Default: all of them.',
                },
                dp: {
                    type: 'string',
                    description:
                        'popup only: the main datapoint its {{dp}} placeholders resolve against — what the ' +
                        'clicked widget would hand over. Without it placeholder-bound widgets draw empty.',
                },
                probe: {
                    type: 'boolean',
                    description:
                        'Measure the named tab NOW: a live frontend renders it off-screen at the real grid ' +
                        'width and reports back (takes a few seconds). Needs "tab", and at least one browser ' +
                        'with the dashboard open — not necessarily on that tab. Camera and iframe cards are ' +
                        'empty boxes in a probe (starting a stream or loading a foreign page to measure a ' +
                        'box is not something a measurement may do); both fill their box anyway.',
                },
                fill: {
                    type: 'boolean',
                    description:
                        'probe only: the worst case instead of the current state. Widgets whose rows appear at ' +
                        'runtime (status overview) draw maxRows entries plus one — so the „+N weitere“ line shows — ' +
                        'all with a long device name. Without it "nichts abgeschnitten" only covers the entries ' +
                        'that happen to be there right now. Implies probe=true.',
                },
                width: {
                    type: 'number',
                    description:
                        'probe only: grid width in px to render at. Default: the target device from the ' +
                        'guidelines (Hilfslinien) minus a docked menu — the width the tab was built for, not ' +
                        'the width of whichever browser answers. Without guidelines: the grid width of that browser.',
                },
            },
        },
    },
    {
        name: 'aura_validate',
        level: 'read',
        description:
            'Checks a widget or a tab payload against the widget schema, the live datapoints and the objects ' +
            'behind them: unknown options, wrong layouts, bad gridPos, overlapping widgets, missing datapoint ' +
            'ids (nested ones included — a list entry, a chart series), a chart series on a datapoint no ' +
            'history adapter records, a slider without a range, and every CONTROL that sits on a read-only ' +
            'state — the widget itself, the rows of a list, the up/stop/down of a shutter, the channels of ' +
            'a lamp. A row that says `writable: false`, and a read display (value, states, contact, time), ' +
            'are taken at their word and never reported. It also names the row settings the chosen display ' +
            'never reads: trueLabel/falseLabel on ' +
            'a "value" row, a state mapping without displayType "states", presets outside "buttons"/"select" ' +
            '— all of them dropped in silence, visible only in the browser. Run this before every write.',
        inputSchema: {
            type: 'object',
            properties: {
                json: {
                    type: 'string',
                    description:
                        'The JSON as a string, in any shape the write tools take: one widget, a bare array ' +
                        'of widgets, { widgets: [...] }, or a whole aura-tab payload.',
                },
                checkDatapoints: { type: 'boolean', description: 'Verify datapoint ids. Default true.' },
            },
            required: ['json'],
        },
    },
    {
        name: 'aura_add_widget',
        level: 'write',
        description:
            'Adds one widget below the existing content of a tab or a popup view — or into a group, panels ' +
            'or universal widget when defId or widgetId names one. Validates first and refuses on any ' +
            'error. Backs up the configuration before writing.',
        inputSchema: {
            type: 'object',
            properties: {
                tab: { type: 'string', description: 'Target tab or popup view: name, slug or id.' },
                widget: { type: 'string', description: 'The widget JSON, as a string.' },
                layout: { type: 'string' },
                section: { type: 'string' },
                defId: { type: 'string', description: 'Append into this group instead of a tab (options.defId).' },
                widgetId: { type: 'string', description: 'Alternative: id of the hosting group widget.' },
                validated: {
                    type: 'string',
                    description:
                        'Token from an aura_validate answer, INSTEAD of passing the payload again. ' +
                        'aura_validate keeps what it checked, so a tab of fifteen widgets need not go ' +
                        'through the conversation twice.',
                },
            },
            // Either the payload or a "validated" token — one of two is not
            // something a JSON schema can express, so the handler checks it.
            required: [],
        },
    },
    {
        name: 'aura_write_tab',
        level: 'write',
        description:
            'Replaces the entire widget list of a tab. Validates first and refuses on any error. Backs up the ' +
            'configuration before writing. Read the tab with aura_tab first if you mean to keep anything: ' +
            'leaving an existing widget out removes it, which needs the delete permission.',
        inputSchema: {
            type: 'object',
            properties: {
                tab: { type: 'string', description: 'Target tab name, slug or id.' },
                widgets: { type: 'string', description: 'JSON array of widgets, or an aura-tab payload, as a string.' },
                groupDefs: { type: 'string', description: 'Optional JSON object of group definitions.' },
                layout: { type: 'string' },
                section: { type: 'string' },
                validated: {
                    type: 'string',
                    description:
                        'Token from an aura_validate answer, INSTEAD of passing the payload again. ' +
                        'aura_validate keeps what it checked, so a tab of fifteen widgets need not go ' +
                        'through the conversation twice.',
                },
            },
            required: ['tab'],
        },
    },
    {
        name: 'aura_create_tab',
        level: 'write',
        description:
            'Creates a new, empty tab (or one filled with widgets). Name the layout and section when the ' +
            'dashboard has more than one — a tab in the wrong section is invisible until someone goes looking. ' +
            'In a PIN-protected section the tab goes into the PIN vault, which needs the section released ' +
            '(„Über MCP bearbeitbar“ at the section in the editor); without that release the call is refused.',
        inputSchema: {
            type: 'object',
            properties: {
                name: { type: 'string', description: 'Tab name shown in the tab bar.' },
                widgets: { type: 'string', description: 'Optional JSON array of widgets to start with.' },
                groupDefs: { type: 'string', description: 'Optional JSON object of group definitions.' },
                layout: { type: 'string' },
                section: { type: 'string' },
                validated: {
                    type: 'string',
                    description:
                        'Token from an aura_validate answer, INSTEAD of passing the payload again. ' +
                        'aura_validate keeps what it checked, so a tab of fifteen widgets need not go ' +
                        'through the conversation twice.',
                },
            },
            required: ['name'],
        },
    },
    {
        name: 'aura_create_layout',
        level: 'write',
        description:
            'Creates a new layout — the top-level container, reachable under its own URL. It starts with one ' +
            'section and one tab, the way the editor creates them. Use this only when the user asks for a ' +
            'separate view (a wall tablet, a phone layout); a new page inside an existing one is a tab.',
        inputSchema: {
            type: 'object',
            properties: { name: { type: 'string', description: 'Layout name.' } },
            required: ['name'],
        },
    },
    {
        name: 'aura_create_section',
        level: 'write',
        description:
            'Creates a new section inside a layout. Sections are the entries of the left-hand menu and hold ' +
            'tabs. It starts with one tab. Name the layout when there is more than one.',
        inputSchema: {
            type: 'object',
            properties: {
                name: { type: 'string', description: 'Section name.' },
                layout: { type: 'string', description: 'Layout name, slug or id.' },
            },
            required: ['name'],
        },
    },
    {
        name: 'aura_update_node',
        level: 'write',
        description:
            'Sets the properties of a layout, section or tab button: icon, hidden, and for a tab or section ' +
            'also conditions (same shape as widget conditions: colours, bold/italic, effect pulse|blink|border|glow|shake with effectSpeed slow|normal|fast; elements.title (the label) and elements.icon take an element effect of their own - every one but flash, and a dp speed needs effectSpeedDp, ' +
            'hideWidget hides the entry, disableWidget greys it out and blocks the click), badges and the badge ' +
            'aggregate. All three take ' +
            'backgroundImage {src, dp?, fit?: cover|contain|stretch|repeat, position?, dim?: 0-90}: the image behind ' +
            "the tab's widgets, the nearest level wins (tab > section > layout); dp is a datapoint whose " +
            'value supplies the image, src stays the fallback; src may also be a CSS colour or gradient ' +
            '(e.g. linear-gradient(#e66465, #9198e5)). A tab also takes gridFill: true = its widgets share the ' +
            'full window width AND height, grid sizes count as proportions (several large widgets on one page; for ' +
            'a single one use the widget option fillTab), false = fixed grid, null = the section settings ' +
            '(gridWidthMode/gridHeightMode). Rows are only stretched, never squeezed. The patch is merged. ' +
            'Renaming is NOT done here, use aura_rename.',
        inputSchema: {
            type: 'object',
            properties: {
                kind: { type: 'string', enum: ['layout', 'section', 'tab'], description: 'What to change.' },
                target: { type: 'string', description: 'Its id, or its name.' },
                patch: {
                    type: 'string',
                    description:
                        'JSON of the fields to set, e.g. {"icon":"Lightbulb","badgeAggregate":{"enabled":true}}. ' +
                        'A field set to null is removed. Unknown fields for that kind are refused with the list ' +
                        'of allowed ones.',
                },
                layout: { type: 'string', description: 'Disambiguates a section or tab name.' },
                section: { type: 'string', description: 'Disambiguates a tab name.' },
            },
            required: ['kind', 'target', 'patch'],
        },
    },
    {
        name: 'aura_reorder',
        level: 'write',
        description:
            'Puts layouts, sections or tabs into a new order. Give the COMPLETE new order by name or id — ' +
            'anything left out is refused rather than treated as a deletion.',
        inputSchema: {
            type: 'object',
            properties: {
                kind: { type: 'string', enum: ['layout', 'section', 'tab'], description: 'What to reorder.' },
                order: { type: 'array', items: { type: 'string' }, description: 'All entries, in the wanted order.' },
                layout: { type: 'string', description: 'Which layout, for sections and tabs.' },
                section: { type: 'string', description: 'Which section, for tabs.' },
            },
            required: ['kind', 'order'],
        },
    },
    {
        name: 'aura_copy_widget',
        level: 'write',
        description:
            'Copies or moves one widget into another tab. A copy gets fresh ids — including its own group ' +
            'children, so editing the copy never changes the original.',
        inputSchema: {
            type: 'object',
            properties: {
                widgetId: { type: 'string', description: 'id of the widget.' },
                toTab: { type: 'string', description: 'Target tab or popup view: name, slug or id.' },
                mode: { type: 'string', enum: ['copy', 'move'], description: 'Default "copy".' },
                layout: { type: 'string', description: 'Disambiguates the target tab.' },
                section: { type: 'string', description: 'Disambiguates the target tab.' },
            },
            required: ['widgetId', 'toTab'],
        },
    },
    {
        name: 'aura_presets',
        level: 'read',
        description:
            'Lists the saved widget blueprints from the widget designer. A preset carries a whole widget with ' +
            'its group children, ready to drop into a tab.',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'aura_insert_preset',
        level: 'write',
        description:
            'Inserts a saved preset into a tab, below the existing content, with fresh ids. Pass `datapoint` ' +
            'to re-point the blueprint at another device.',
        inputSchema: {
            type: 'object',
            properties: {
                preset: { type: 'string', description: 'Preset name or id from aura_presets.' },
                tab: { type: 'string', description: 'Target tab name, slug or id.' },
                datapoint: { type: 'string', description: 'Replaces the blueprint main datapoint.' },
                layout: { type: 'string' },
                section: { type: 'string' },
            },
            required: ['preset', 'tab'],
        },
    },
    {
        name: 'aura_save_preset',
        level: 'write',
        description:
            'Saves an existing widget as a reusable preset, together with its group children. It then appears ' +
            'in the widget designer like any hand-made one.',
        inputSchema: {
            type: 'object',
            properties: {
                widgetId: { type: 'string', description: 'id of the widget to save.' },
                name: { type: 'string', description: 'Name for the preset.' },
                icon: { type: 'string', description: 'Optional emoji or icon name for the catalogue card.' },
            },
            required: ['widgetId', 'name'],
        },
    },
    {
        name: 'aura_backups',
        level: 'read',
        description:
            'Lists the backups this server took, newest first. One is written before every change, so there is ' +
            'always a point to go back to. Changes within a minute of each other share one backup — restoring it ' +
            'undoes all of them. Only the newest ones are kept (count and age are set in the instance config).',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'aura_restore',
        level: 'write',
        description:
            'Puts a backup back. Takes a snapshot of the current state first, so restoring the wrong one is ' +
            'itself undoable. Tell the user what will be lost before calling this.',
        inputSchema: {
            type: 'object',
            properties: { backup: { type: 'string', description: 'File name from aura_backups.' } },
            required: ['backup'],
        },
    },
    {
        name: 'aura_rename',
        level: 'rename',
        description:
            'Renames a layout, section, tab or popup. The slug stays as it is, so URLs, bookmarks and the ' +
            'navigate datapoints keep working — only the displayed name changes. To change the slug too ' +
            '(layout, section, tab only), pass "slug" — only when the user wants the URL changed; "name" may ' +
            'then be left out.',
        inputSchema: {
            type: 'object',
            properties: {
                kind: {
                    type: 'string',
                    enum: ['layout', 'section', 'tab', 'popup', 'preset'],
                    description: 'What to rename.',
                },
                target: { type: 'string', description: 'Its id, or its current name.' },
                name: { type: 'string', description: 'The new name.' },
                slug: {
                    type: 'string',
                    description:
                        'New slug (a-z, 0-9, -), unique among its siblings. Changes the URL and the navigate ' +
                        'targets; link-tab click actions use ids and are unaffected.',
                },
                layout: { type: 'string', description: 'Disambiguates a tab or section name.' },
                section: { type: 'string', description: 'Disambiguates a tab name.' },
            },
            required: ['kind', 'target'],
        },
    },
    {
        name: 'aura_delete',
        level: 'delete',
        description:
            'Deletes a widget, tab, section, layout or popup. This takes the content with it — a tab deletes ' +
            'its widgets, a section its tabs. Backs the configuration up first and names the backup file. ' +
            'Confirm with the user before calling this.',
        inputSchema: {
            type: 'object',
            properties: {
                kind: {
                    type: 'string',
                    enum: ['widget', 'tab', 'section', 'layout', 'popup', 'preset'],
                    description: 'What to delete.',
                },
                target: { type: 'string', description: 'Its id, or its name (widget: always the id).' },
                defId: { type: 'string', description: 'For a widget inside a group: the group it belongs to.' },
                layout: { type: 'string', description: 'Disambiguates a tab or section name.' },
                section: { type: 'string', description: 'Disambiguates a tab name.' },
            },
            required: ['kind', 'target'],
        },
    },
    {
        name: 'aura_popups',
        level: 'read',
        description: 'Lists the popup views: id, name and widget count. Popups open on a widget click.',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'aura_popup',
        level: 'read',
        description: 'The widgets of one popup view as JSON, including the group definitions they reference.',
        inputSchema: {
            type: 'object',
            properties: {
                view: { type: 'string', description: 'Popup name or id.' },
                images: {
                    type: 'string',
                    enum: ['trim', 'full'],
                    description:
                        'Embedded files (data: URIs). Default "trim": head plus size — a data: URI is not ' +
                        'readable for a model. "full" only when the payload is to be written back unchanged.',
                },
            },
            required: ['view'],
        },
    },
    {
        name: 'aura_write_popup',
        level: 'write',
        description:
            'Replaces the widget list of a popup view, or creates one when `create` is set. Validates first ' +
            'and refuses on any error. Backs up the configuration before writing. Leaving an existing widget ' +
            'out removes it, which needs the delete permission. Widgets in a view keep their own ' +
            'options.clickAction: a link-tab/link-widget jump closes the popup, a popup action opens a ' +
            'further popup on top (at most 3 deep, then it replaces the topmost one).',
        inputSchema: {
            type: 'object',
            properties: {
                view: { type: 'string', description: 'Popup name or id; with create:true the name of the new one.' },
                widgets: { type: 'string', description: 'JSON array of widgets.' },
                groupDefs: { type: 'string', description: 'Optional JSON object of group definitions.' },
                create: { type: 'boolean', description: 'Create a new view instead of replacing one.' },
                validated: {
                    type: 'string',
                    description:
                        'Token from an aura_validate answer, INSTEAD of passing the payload again. ' +
                        'aura_validate keeps what it checked, so a tab of fifteen widgets need not go ' +
                        'through the conversation twice.',
                },
            },
            required: ['view'],
        },
    },
    {
        name: 'aura_update_widget',
        level: 'write',
        description:
            'Changes ONE widget without rewriting anything around it — in a tab, or inside a group when defId ' +
            'is given. The patch is merged: options AND gridPos are merged key by key, so {"gridPos":{"h":17}} ' +
            'changes the height and leaves x/y/w alone. An option set to null is removed. ' +
            'Use this instead of aura_write_tab or aura_write_group for a single adjustment.',
        inputSchema: {
            type: 'object',
            properties: {
                widgetId: { type: 'string', description: 'id of the widget to change.' },
                patch: {
                    type: 'string',
                    description: 'JSON of the fields to change, e.g. {"title":"Neu","options":{"showTitle":false}}',
                },
                defId: {
                    type: 'string',
                    description: 'Search inside this group instead of the tabs (options.defId of the host widget).',
                },
                replace: {
                    type: 'boolean',
                    description: 'Treat the patch as the complete widget instead of merging it.',
                },
            },
            required: ['widgetId', 'patch'],
        },
    },
    {
        name: 'aura_update_widgets',
        level: 'write',
        description:
            'Changes SEVERAL widgets in one write: one validation of the end state, one backup, one save. ' +
            'Use it for anything that moves more than one widget — rearranging a column, giving three tiles ' +
            'the same height, shifting everything below an enlarged list. Single writes are checked one at a ' +
            'time, so an intermediate state that overlaps is refused even when the FINAL layout is clean, and ' +
            'the caller has to work out an order in which no two widgets ever collide. Here they never ' +
            'collide: the patches are applied together and only the result is validated. The widgets may ' +
            'sit in different tabs, popups and groups. With dryRun:true nothing is written.',
        inputSchema: {
            type: 'object',
            properties: {
                patches: {
                    type: 'string',
                    description:
                        'JSON array, as a string: [{"widgetId":"w-1","patch":{"gridPos":{"h":18}}}, ' +
                        '{"widgetId":"w-2","patch":{"gridPos":{"y":18}}}]. Per entry the same fields as ' +
                        'aura_update_widget: widgetId, patch, optional defId (search in that group) and ' +
                        'replace (patch is the whole widget). The patch is merged key by key.',
                },
                dryRun: { type: 'boolean', description: 'Validate and report, write nothing.' },
            },
            required: ['patches'],
        },
    },
    {
        name: 'aura_compact',
        level: 'write',
        description:
            'Writes the positions the frontend already RENDERS into the stored layout: the widgets are packed ' +
            'upward (react-grid-layout compactType "vertical"), which closes gaps and removes overlaps ' +
            'without moving anything sideways. Use it when a tab reports pre-existing overlaps: outside the ' +
            'editor they are invisible because the dashboard packs the widgets itself, but the editor draws ' +
            'the stored y and starts pushing widgets around as soon as one is touched. Only y changes; x, w ' +
            'and h are left alone. With dryRun:true it only reports what it would move.',
        inputSchema: {
            type: 'object',
            properties: {
                tab: { type: 'string', description: 'Tab or popup view to compact (name or id).' },
                defId: { type: 'string', description: 'Instead of a tab: the group whose children to compact.' },
                layout: { type: 'string', description: 'Disambiguates a tab name.' },
                section: { type: 'string', description: 'Disambiguates a tab name.' },
                dryRun: { type: 'boolean', description: 'Report the moves without writing them.' },
            },
        },
    },
    {
        name: 'aura_find',
        level: 'read',
        description:
            'Finds widgets across all tabs, groups and popups by datapoint, type or title — including ' +
            'datapoints that sit in an option rather than in the widget datapoint. Use this instead of ' +
            'reading every tab when you need to know where something is used.',
        inputSchema: {
            type: 'object',
            properties: {
                datapoint: { type: 'string', description: 'Full or partial state id.' },
                type: { type: 'string', description: 'Exact widget type, e.g. "switch".' },
                title: { type: 'string', description: 'Part of the title.' },
                limit: { type: 'number', description: 'Maximum rows (default 100).' },
            },
        },
    },
    {
        name: 'aura_replace_datapoint',
        level: 'write',
        description:
            'Replaces a datapoint id in every widget that uses it — tabs, groups, device cards and popups, the ' +
            'widget datapoint, every option, list rows, chart series and {…} bindings in texts. mode "exact" ' +
            'changes this one id (alias.0.x-1 never hits alias.0.x-10; a ?path suffix is kept); mode "prefix" ' +
            'moves a whole folder: alias.0.wohnzimmer → alias.0.living turns alias.0.wohnzimmer.licht into ' +
            'alias.0.living.licht. Placeholders ({{dp}}, {mode}) are left alone. Use it when the user has ' +
            'renamed or moved objects in ioBroker; run with dryRun first and show the list. Timer and ' +
            'countdown schedules in the adapter follow. Ids the target does not have yet are reported, not refused.',
        inputSchema: {
            type: 'object',
            properties: {
                from: { type: 'string', description: 'Id (exact) or folder (prefix) to replace.' },
                to: { type: 'string', description: 'New id or folder.' },
                mode: { type: 'string', enum: ['exact', 'prefix'], description: 'Default "exact".' },
                layoutId: { type: 'string', description: 'Only this layout (popups are then skipped).' },
                tabId: { type: 'string', description: 'Only this tab of layoutId.' },
                dryRun: { type: 'boolean', description: 'List the changes, write nothing.' },
            },
            required: ['from', 'to'],
        },
    },
    {
        name: 'aura_icons',
        level: 'read',
        description:
            'Icons of the ioBroker icon adapters and vis-2 icon sets installed on this system (icons-mfd-svg, ' +
            'icons-material-png, vis-icontwo, vis-2-widgets-icontwo …) and the icons the user uploaded to this ' +
            'instance (set "aura", "iob:aura/<path>"), as ids for any icon field: "iob:<adapter>/<path>". Without arguments: the installed ' +
            'sets with their folders. With query: file names that contain it. Iconify ids ("mdi:garage", ' +
            '"lucide:lightbulb") need no lookup and always work; use this only when the user asks for icons of ' +
            'an installed adapter or for their own icons. An SVG takes the icon colour (append "#original" to keep its own colours); ' +
            'a PNG keeps its own colours, so colour rules have no effect on it — append "#tint" to draw a ' +
            'single-coloured PNG (e.g. icons-material-png) in the icon colour.',
        inputSchema: {
            type: 'object',
            properties: {
                query: { type: 'string', description: 'Part of a file name, e.g. "light" or "window".' },
                set: { type: 'string', description: 'Adapter name to limit the lookup to, e.g. "icons-mfd-svg".' },
                limit: { type: 'number', description: 'Maximum ids (default 60).' },
            },
        },
    },
    {
        name: 'aura_web_components',
        level: 'read',
        description:
            'The ioBroker web components the installed adapters bring (io-package common.webComponents) — the ' +
            'only valid wcTag values of a "webcomponent" widget, which shows such a component and has no ' +
            'datapoint of its own. Per component: tag, adapter (wcAdapter), name in English and in the system ' +
            'language, description, preferred size in px and in grid cells, and its settings — the keys ' +
            'wcSettings takes, each with value type, label, default, select options, min/max, the object types ' +
            'and root of an objectId field and the adapter of an instance field. aura_validate does not know ' +
            'these keys, so take them from here. Without arguments every component; tag or adapter narrows it.',
        inputSchema: {
            type: 'object',
            properties: {
                tag: { type: 'string', description: 'Only this component, e.g. "iob-flow-diagram".' },
                adapter: { type: 'string', description: 'Only the components of this adapter, e.g. "flow".' },
            },
        },
    },
    {
        name: 'aura_copy_node',
        level: 'write',
        description:
            'Copies or moves a whole tab, section or layout. A copy gets fresh ids for its widgets and ' +
            'group children, so editing the copy leaves the original alone. Layouts can only be copied.',
        inputSchema: {
            type: 'object',
            properties: {
                kind: {
                    type: 'string',
                    enum: ['tab', 'section', 'layout', 'popup'],
                    description: 'What to copy or move. Layouts and popups can only be copied.',
                },
                target: { type: 'string', description: 'Name, slug or id of the source.' },
                mode: { type: 'string', enum: ['copy', 'move'], description: 'Default "copy".' },
                name: { type: 'string', description: 'Name of the copy. Default: "<name> Kopie".' },
                toLayout: { type: 'string', description: 'Destination layout (for kind section, or to place a tab).' },
                toSection: { type: 'string', description: 'Destination section, for kind tab.' },
                fromLayout: { type: 'string', description: 'Source layout, when the name is ambiguous.' },
                fromSection: { type: 'string', description: 'Source section, when the name is ambiguous.' },
            },
            required: ['kind', 'target'],
        },
    },
    {
        name: 'aura_group',
        level: 'read',
        description:
            'The children of one group, panels, universal or devicecard widget. Address it by the widget id, ' +
            'or by the defId from its options. Device cards SHARE their children: every devicecard with the ' +
            'same defId shows them, resolving {{dp}}/{{parent}}/{{name}} (and the object names {{dpname}}/{{parentname}}) against its own datapoint — writing ' +
            'the children changes every such card.',
        inputSchema: {
            type: 'object',
            properties: {
                widgetId: { type: 'string', description: 'Id of the group/panels/universal/devicecard widget.' },
                defId: { type: 'string', description: 'Alternative: options.defId of that widget.' },
                images: {
                    type: 'string',
                    enum: ['trim', 'full'],
                    description:
                        'Embedded files (data: URIs). Default "trim": head plus size — a data: URI is not ' +
                        'readable for a model. "full" only when the payload is to be written back unchanged.',
                },
            },
        },
    },
    {
        name: 'aura_write_group',
        level: 'write',
        description:
            'Replaces the children of one group, panels or universal widget. Validates first and refuses on ' +
            'any error. Backs up the configuration before writing. Read it with aura_group first if you mean ' +
            'to keep anything: leaving an existing child out removes it, which needs the delete permission.',
        inputSchema: {
            type: 'object',
            properties: {
                widgetId: { type: 'string', description: 'Id of the group/panels/universal/devicecard widget.' },
                defId: { type: 'string', description: 'Alternative: options.defId of that widget.' },
                widgets: { type: 'string', description: 'JSON array of the children.' },
                validated: {
                    type: 'string',
                    description:
                        'Token from an aura_validate answer, INSTEAD of passing the payload again. ' +
                        'aura_validate keeps what it checked, so a tab of fifteen widgets need not go ' +
                        'through the conversation twice.',
                },
            },
            required: [],
        },
    },
];

const text = (s) => ({ content: [{ type: 'text', text: s }] });
const fail = (s) => ({ content: [{ type: 'text', text: s }], isError: true });

function parseJson(raw, label) {
    // A payload that still carries a trimmed data: URI (see slim.js). Refused
    // BEFORE it is parsed: written back it would replace a 918 KB background
    // image with the marker text, and nothing afterwards could say what was lost.
    if (findTrimMark(raw)) {
        return { error: `${label}: ${TRIM_REFUSAL}` };
    }
    try {
        return { value: JSON.parse(String(raw)) };
    } catch (e) {
        return { error: `${label} ist kein gültiges JSON: ${e.message}` };
    }
}

/**
 * Payloads aura_validate has already seen, so a write need not carry them twice.
 *
 * Reported from use: the guidance is "validate, then write", and both tools take
 * the widgets inline only — so a tab of fifteen widgets (~13 KB) goes through the
 * conversation TWICE for one change. Nothing about the second copy is new
 * information; it is the same bytes, and the model has to reproduce them
 * flawlessly or the write is a different tab from the one that was checked.
 *
 * aura_validate therefore keeps what it checked and hands back a short token.
 * `validated: "v-…"` on any write tool puts the stored payload back where that
 * tool expects it. Short-lived and small on purpose: this is a handoff inside one
 * conversation, not a store.
 */
const VALIDATED = new Map();
const VALIDATED_TTL_MS = 30 * 60 * 1000;
const VALIDATED_MAX = 8;

function keepValidated(raw) {
    const token = `v-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    VALIDATED.set(token, { raw: String(raw), ts: Date.now() });
    // Oldest out first, and anything past its time with it.
    for (const [key, entry] of VALIDATED) {
        if (Date.now() - entry.ts > VALIDATED_TTL_MS || VALIDATED.size > VALIDATED_MAX) {
            VALIDATED.delete(key);
        }
    }
    return token;
}

/**
 * Put a stored payload into the argument the tool reads.
 *
 * @returns {string|null} an error to answer with, or null when there is nothing
 *                        to do / it worked
 */
function applyValidated(name, a) {
    if (!a || !a.validated) {
        return null;
    }
    const token = String(a.validated).trim();
    const hit = VALIDATED.get(token);
    if (!hit) {
        return (
            `"validated": ${token} ist hier nicht (mehr) bekannt — die Übergabe gilt nur eine halbe Stunde ` +
            'und nur, solange der Adapter läuft. Den Payload wieder direkt mitgeben, oder aura_validate ' +
            'noch einmal aufrufen.'
        );
    }
    if (Date.now() - hit.ts > VALIDATED_TTL_MS) {
        VALIDATED.delete(token);
        return `"validated": ${token} ist abgelaufen. aura_validate noch einmal aufrufen.`;
    }
    const field = name === 'aura_add_widget' ? 'widget' : 'widgets';
    if (a[field]) {
        return `"validated" und "${field}" zusammen — nur eines von beiden mitgeben.`;
    }
    a[field] = hit.raw;
    return null;
}

function formatFindings(errors, warnings) {
    const parts = [];
    if (errors.length) {
        parts.push(`# ${errors.length} Fehler\n${errors.map((e) => `- ${e}`).join('\n')}`);
    }
    if (warnings.length) {
        parts.push(`# ${warnings.length} Hinweis(e)\n${warnings.map((w) => `- ${w}`).join('\n')}`);
    }
    return parts.join('\n\n');
}

const EDITOR_NOTE =
    'Offene Editor-Fenster übernehmen die Änderung automatisch; ein Editor mit ungespeicherten ' +
    'Änderungen kann sie jedoch beim nächsten Speichern überschreiben.';

const newId = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

const fence = (value) => `\`\`\`json\n${JSON.stringify(value, null, 1)}\n\`\`\``;

const listPopups = (views) => `Vorhanden:\n${views.map((v) => `- ${v.name} (${v.id})`).join('\n')}`;

const listDefs = (defs) => {
    const known = Object.keys(defs);
    return known.length ? `Vorhanden: ${known.join(', ')}` : 'Es sind keine Gruppen konfiguriert.';
};

/**
 * Accept either a plain widget array or a whole aura-tab payload, and merge in
 * group definitions from either place. `arrayOnly` refuses the envelope, for the
 * callers where a tab payload would be meaningless (popup, group children).
 */
function readWidgetList(rawWidgets, rawDefs, arrayOnly) {
    let widgets = [];
    let groupDefs = null;
    if (rawWidgets) {
        const parsed = parseJson(rawWidgets, 'widgets');
        if (parsed.error) {
            return { error: parsed.error };
        }
        const v = parsed.value;
        if (Array.isArray(v)) {
            widgets = v;
        } else if (!arrayOnly && v && Array.isArray(v.widgets)) {
            // `{ widgets: [...] }` — accepted by aura_validate, so accepted here.
            widgets = v.widgets;
            if (v.groupDefs) {
                groupDefs = v.groupDefs;
            }
        } else if (!arrayOnly && v && v.tab && Array.isArray(v.tab.widgets)) {
            widgets = v.tab.widgets;
            if (v.groupDefs) {
                groupDefs = v.groupDefs;
            }
        } else {
            return {
                error: arrayOnly
                    ? '"widgets" muss ein Array von Widgets sein.'
                    : '"widgets" muss ein Array von Widgets oder eine aura-tab-Struktur sein.',
            };
        }
    }
    if (rawDefs) {
        const parsed = parseJson(rawDefs, 'groupDefs');
        if (parsed.error) {
            return { error: parsed.error };
        }
        groupDefs = Object.assign({}, groupDefs, parsed.value);
    }
    return { widgets, groupDefs };
}

/** The group definitions a widget list references, or null when it references none. */
async function withGroupDefs(adapter, widgets) {
    const defs = await readGroupDefs(adapter);
    const used = collectDefIds(widgets, defs);
    if (!used.size) {
        return null;
    }
    const out = {};
    for (const id of used) {
        out[id] = defs[id];
    }
    return out;
}

/** Validate a widget list that is not a dashboard tab (popup, group, new tab). */
/**
 * What the validator needs to judge a colour token.
 *
 * Three things, and they belong together: what a token is WORTH here
 * (`themeValues`, for the canvas colours), which tokens exist only as optional
 * overrides (`elementTokens`, so a bare `var(--light-on)` can be reported as the
 * transparent element it produces), and which of those the user has actually set
 * somewhere (`styledVars`) — a token set per layout or per section is defined and
 * must not be reported. The layout-level overrides are the reason this reads the
 * dashboard at all; `config.theme` alone knows only the global ones.
 */
async function themeCtx(mcp) {
    const { adapter } = mcp;
    const choice = await readThemeChoice(adapter);
    const styledVars = new Set(Object.keys((choice && choice.customVars) || {}));
    try {
        for (const layout of await readDashboard(adapter)) {
            for (const vars of [
                (layout.settings || {}).customVars,
                ...(layout.sections || []).map((sec) => (sec.settings || {}).customVars),
            ]) {
                for (const key of Object.keys(vars || {})) {
                    styledVars.add(key);
                }
            }
        }
    } catch {
        // No dashboard yet, or unreadable: the global overrides are answer enough.
    }
    return {
        themeValues: themeValues(mcp.themeTokens, choice),
        elementTokens: elementTokenIndex(mcp.themeTokens),
        styledVars,
    };
}

let PROBE_WAIT_MS = 12000;

/**
 * Shortens the probe wait — only the test suite calls this, nobody answers there.
 *
 * @param {number} ms
 */
function setProbeWaitMs(ms) {
    PROBE_WAIT_MS = Number(ms) || 12000;
}

/**
 * Wait for a browser to answer a render probe.
 *
 * A frontend needs a moment: it mounts the tab off-screen, lets the lazy widget
 * chunks and the grid settle, and its report goes out 1.2 s after that. Polled
 * rather than pushed, because the answer comes back through a state the adapter
 * already owns — and polling a state every half second for ten seconds is
 * cheaper than a subscription that has to be cleaned up on every path out.
 *
 * @param {object} adapter
 * @param {string} tabId
 * @param {number} since the timestamp of the request
 * @param {object|undefined} before the entry that was there already
 * @returns {Promise<boolean>} true when a report newer than the request arrived
 */
async function waitForRenderReport(adapter, tabId, since, before) {
    const deadline = Date.now() + PROBE_WAIT_MS;
    const wasTs = (before && before.ts) || 0;
    while (Date.now() < deadline) {
        await adapterDelay(adapter, Math.min(500, PROBE_WAIT_MS / 3));
        const entry = (await readRenderReports(adapter))[tabId];
        if (entry && (entry.ts || 0) > Math.max(wasTs, since - 1000)) {
            return true;
        }
    }
    return false;
}

async function validateWidgets(mcp, widgets, label, extra) {
    const { adapter, schema } = mcp;
    const ctx = Object.assign({ knownDatapoints: await listStateIds(adapter) }, extra || {});
    // What a token is worth on THIS dashboard, for the one place a token cannot
    // be used at all (a colour on a canvas). Cheap: one state read plus a lookup
    // in the shipped palette.
    Object.assign(ctx, await themeCtx(mcp));

    // The objects behind the datapoints, not just the fact that the ids exist.
    // aura_validate has looked them up for a while, the write tools never did —
    // so the one chart mistake that is invisible afterwards (a series on a
    // datapoint no history adapter records) was written without a word and drew
    // an empty frame for ever. Checking only where it is checked on demand is
    // exactly the wrong way round: building is when it can still be fixed.
    //
    // `strictIndices` bounds the lookup the same way it bounds the rules —
    // appending one widget to a grown tab must not read two hundred objects.
    const strict = extra && extra.strictIndices ? new Set(extra.strictIndices) : null;
    const refs = new Set();
    (widgets || []).forEach((widget, i) => {
        if (strict && !strict.has(i)) {
            return;
        }
        // `loose`, so the rows of a list are looked up too: a list is one widget
        // with twenty controls in it, and the schema cannot mark `entries[].id`
        // as a datapoint without refusing divider rows. An id that turns out to
        // be synthetic simply has no object and produces no finding.
        for (const ref of collectDatapointRefs(widget, schema, { loose: true })) {
            refs.add(ref.id);
        }
    });
    if (refs.size) {
        const [meta, logging] = await Promise.all([readStateMeta(adapter, refs), readLoggingInstances(adapter)]);
        ctx.datapointMeta = meta;
        ctx.loggingInstances = logging;
    }

    return validateTab({ _type: 'aura-tab', tab: { name: String(label || 'Liste'), widgets } }, schema, ctx);
}

const KIND_LABEL = {
    layout: 'Layout',
    section: 'Bereich',
    tab: 'Tab',
    popup: 'Popup',
    widget: 'Widget',
    preset: 'Vorlage',
};

/**
 * Find the group a call means.
 *
 * The children of a group live under `options.defId`, not under the widget id —
 * but the id a model has in hand comes from aura_tab, and the defId is buried one
 * level down. Accepting either removes a lookup that was easy to get wrong and
 * whose failure read "Keine Gruppe mit defId undefined".
 */
async function resolveDefId(adapter, a, defs) {
    if (a.defId) {
        return defs[a.defId]
            ? { defId: a.defId }
            : { error: `Keine Gruppe mit defId "${a.defId}".\n${listDefs(defs)}` };
    }
    if (!a.widgetId) {
        return { error: `"defId" oder "widgetId" angeben — beides fehlt.\n${listDefs(defs)}` };
    }

    // The widget can sit in a tab, in a popup, or inside another group.
    const layouts = await readDashboard(adapter);
    // A released protected view has to look like an ordinary tab here too, or the
    // group widget that holds the defId is invisible and the answer below claims
    // the id does not exist.
    hydrateReleased(adapter, layouts);
    let widget = null;
    const inTab = findWidget(layouts, a.widgetId);
    if (!inTab.error) {
        widget = inTab.tab.widgets[inTab.index];
    }
    if (!widget) {
        for (const view of await readPopupViews(adapter)) {
            widget = (view.widgets || []).find((w) => w && w.id === a.widgetId) || widget;
        }
    }
    if (!widget) {
        for (const children of Object.values(defs)) {
            widget = (children || []).find((w) => w && w.id === a.widgetId) || widget;
        }
    }
    if (!widget) {
        // Same reason as in locateWidget: a stub without a release has no widgets
        // to search, so the lock gets named instead of the id doubted.
        const locked = lockedHostOf(adapter, allTabs(layouts), a.widgetId);
        if (locked) {
            return { error: releaseHint(locked.label), pinLocked: true };
        }
        return { error: `Kein Widget mit der id "${a.widgetId}".` };
    }
    const defId = widget.options && widget.options.defId;
    if (!defId) {
        return {
            error:
                `Widget "${a.widgetId}" (${widget.type}) hat keine Gruppen-Kinder — ` +
                'nur group, panels und universal haben eine defId.',
        };
    }
    if (!defs[defId]) {
        return { error: `Widget "${a.widgetId}" verweist auf defId "${defId}", die es nicht gibt.\n${listDefs(defs)}` };
    }
    return { defId };
}

/**
 * The stored tab node, not the flattened view findTab returns.
 *
 * findTab answers with layoutName/sectionId alongside the tab's own fields, which
 * is what the addressing needs — but writing that object back would persist the
 * navigation context into the tab itself.
 */
function tabNode(layouts, id) {
    for (const layout of layouts || []) {
        for (const section of layout.sections || []) {
            for (const tab of section.tabs || []) {
                if (tab.id === id) {
                    return tab;
                }
            }
        }
    }
    return null;
}

/**
 * A section that lost its last tab gets a fresh empty one — same rule removeNode
 * follows, because a section with no tabs has nothing to render and no way back
 * through the UI.
 */
function refillEmptySections(layouts) {
    return (layouts || []).map((layout) => ({
        ...layout,
        sections: (layout.sections || []).map((section) => {
            if ((section.tabs || []).length) {
                return section;
            }
            const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const tab = { id: `tab-${stamp}`, name: 'Dashboard', slug: 'dashboard', widgets: [] };
            return { ...section, tabs: [tab], activeTabId: tab.id };
        }),
    }));
}

/**
 * Where inside an options object a string occurs — datapoints hide in statusDp,
 * powerDp, rows[].dp and a dozen other places, so a search that only compared
 * widget.datapoint would answer "not used" for half the dashboard.
 */
function findInOptions(value, needle, path) {
    if (typeof value === 'string') {
        return value.toLowerCase().includes(needle) ? path : '';
    }
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            const hit = findInOptions(value[i], needle, `${path}[${i}]`);
            if (hit) {
                return hit;
            }
        }
        return '';
    }
    if (value && typeof value === 'object') {
        for (const [key, val] of Object.entries(value)) {
            const hit = findInOptions(val, needle, `${path}.${key}`);
            if (hit) {
                return hit;
            }
        }
    }
    return '';
}

/**
 * Everything a widget can live in, read once.
 *
 * `aura_update_widgets` changes several widgets in one go and has to validate
 * the END state, so it cannot re-read the dashboard per widget: the second
 * lookup would see the first change only if it had already been written, which
 * is exactly the half-written state the batch exists to avoid.
 */
async function loadModel(adapter) {
    const [layouts, defs, views] = await Promise.all([
        readDashboard(adapter),
        readGroupDefs(adapter),
        readPopupViews(adapter),
    ]);
    // A PIN-protected view arrives as an empty stub. The ones an admin released for
    // MCP editing („Über MCP bearbeitbar“) get their real widgets filled in here, so
    // every widget tool addresses them like any other tab — and writeDashboard puts
    // them back into the vault instead of the state. Everything NOT released stays
    // empty, which is what makes the refusals fail-closed.
    const released = hydrateReleased(adapter, layouts);
    return { layouts, defs, views, released };
}

/**
 * Where a widget lives, and how to write it back.
 *
 * A widget can sit in a tab, in a popup view or inside a group definition. Until
 * these were unified every tool spoke only to tabs, so changing one widget in a
 * popup meant replacing the whole view with aura_write_popup — the all-or-nothing
 * trap groups had until aura_add_widget learned to append.
 *
 * `model` is an already-read dashboard (loadModel); without it every call reads
 * its own.
 */
async function locateWidget(adapter, a, model) {
    const loaded = model || (await loadModel(adapter));
    const layouts = loaded.layouts;
    const defs = loaded.defs;
    const id = a.widgetId;

    if (a.defId) {
        const list = defs[a.defId];
        if (!list) {
            return { error: `Keine Gruppe mit defId "${a.defId}".\n${listDefs(defs)}` };
        }
        const index = list.findIndex((w) => w && w.id === id);
        if (index < 0) {
            const ids = list.map((w) => (w && w.id) || '?').join(', ');
            return { error: `Kein Kind mit der id "${id}" in Gruppe ${a.defId}.\nVorhanden: ${ids}` };
        }
        return { kind: 'group', layouts, defs, defId: a.defId, list, index, label: `Gruppe ${a.defId}` };
    }

    // Every host is searched, not just the first that answers: widget ids are
    // meant to be unique but are not guaranteed to be — the editor carries a
    // deduplicator for exactly the twins that copying used to produce. Picking
    // the first match would silently edit the wrong one.
    const hits = [];
    for (const tab of allTabs(layouts)) {
        const index = (tab.widgets || []).findIndex((w) => w && w.id === id);
        if (index >= 0) {
            hits.push({
                kind: 'tab',
                layouts,
                defs,
                tab,
                list: tab.widgets,
                index,
                label: `${tab.layoutName} / ${tab.sectionName} / ${tab.name}`,
            });
        }
    }
    const views = loaded.views;
    for (const view of views) {
        const index = (view.widgets || []).findIndex((w) => w && w.id === id);
        if (index >= 0) {
            hits.push({
                kind: 'popup',
                layouts,
                defs,
                views,
                view,
                list: view.widgets,
                index,
                label: `Popup „${view.name}“`,
            });
        }
    }
    for (const [defId, children] of Object.entries(defs)) {
        const index = (children || []).findIndex((w) => w && w.id === id);
        if (index >= 0) {
            hits.push({ kind: 'group', layouts, defs, defId, list: children, index, label: `Gruppe ${defId}` });
        }
    }

    if (!hits.length) {
        // Not a phantom id: it may well exist and only sit in a protected view,
        // where the model carries an empty stub. „Gibt es nicht“ was the answer
        // for an id aura_tab had printed itself — the lock is the reason, and it
        // is the same refusal aura_compact gives (resolveTargetHost).
        const locked = lockedHostOf(adapter, allTabs(layouts), id);
        if (locked) {
            return { error: releaseHint(locked.label), pinLocked: true };
        }
        return { error: `Kein Widget mit der id "${id}" — weder in einem Tab, einem Popup noch in einer Gruppe.` };
    }
    if (hits.length > 1) {
        return {
            error:
                `Die id "${id}" gibt es mehrfach:\n${hits.map((h) => `- ${h.label}`).join('\n')}\n` +
                'Für ein Gruppen-Kind die defId mitgeben; sonst zuerst eine der Dubletten umbenennen.',
        };
    }
    // A widget with a view PIN of its own: the model holds only its stub (place and
    // type), the content is in the vault. Changing the stub would write content
    // next to the vault copy that the frontend never shows.
    const target = hits[0].list && hits[0].list[hits[0].index];
    if (target && target.pinProtected === true) {
        return {
            error:
                `Widget "${id}" (${hits[0].label}) ist mit einer eigenen PIN geschützt — Inhalt und Datenpunkte liegen ` +
                'im Tresor, das MCP sieht und ändert nur Position und Größe (aura_compact). Inhalt im Admin-Editor ' +
                'ändern oder dort unter Zugriffsschutz die Anzeige-PIN entfernen.',
            pinLocked: true,
        };
    }
    return hits[0];
}

/**
 * Read the place back and check that what is stored is what we just wrote.
 *
 * Reported from use: an aura_update_widget on a chart was acknowledged ("Widget
 * geändert", backup named) and the very next read still showed the old height;
 * the second attempt took. A write that is reported as done and is not there is
 * the worst answer this server can give — everything built on top of it is then
 * planned against a dashboard that does not exist.
 *
 * The likeliest cause is a browser with unsaved editor changes: it ignores the
 * inbound change (persistManager keeps a dirty key out of the way, which is
 * right — nobody wants their open edits clobbered) and writes its own copy back
 * on the next save. That cannot be prevented from here, but it CAN be noticed:
 * whatever the cause, the answer now says whether the change is actually in the
 * configuration.
 *
 * @returns {Promise<string|null>} null when it is there, else what was found
 */
async function confirmWritten(adapter, host, expectedList) {
    let stored = null;
    if (host.kind === 'tab') {
        for (const tab of allTabs(await readDashboard(adapter))) {
            if (tab.id === host.tab.id) {
                stored = tab.widgets || [];
            }
        }
    } else if (host.kind === 'popup') {
        const view = (await readPopupViews(adapter)).find((v) => v && v.id === host.view.id);
        stored = view ? view.widgets || [] : null;
    } else if (host.kind === 'group') {
        const defs = await readGroupDefs(adapter);
        stored = defs[host.defId] || null;
    } else {
        return null;
    }
    if (stored === null) {
        return 'die Stelle ist nach dem Schreiben nicht mehr zu finden';
    }
    if (JSON.stringify(stored) !== JSON.stringify(expectedList)) {
        return `gespeichert sind ${stored.length} Widget(s) mit anderem Inhalt`;
    }
    return null;
}

/**
 * The line that goes into the answer of a write: confirmed, or loudly not.
 *
 * @returns {Promise<string[]>} zero or one line to append
 */
async function writeCheckLines(adapter, host, expectedList) {
    const off = await confirmWritten(adapter, host, expectedList);
    return off
        ? [
              `ACHTUNG: Zurückgelesen stimmt die Konfiguration nicht mit dem Geschriebenen überein — ${off}. ` +
                  'Meist ein Browser mit ungespeicherten Änderungen im Editor: der übernimmt die Änderung nicht ' +
                  'und schreibt beim nächsten Speichern seinen Stand zurück. Editor-Fenster schließen (oder dort ' +
                  'speichern) und noch einmal schreiben.',
          ]
        : [];
}

/**
 * Refusal for a new tab in a PIN-protected section that is not released.
 *
 * Without a release the tab could only land in the stub: a tab-bar entry with
 * nothing behind it, unknown to the editor, gone after its next save. Refused
 * before the backup, so nothing half-done is left behind.
 */
function lockedSectionRefusal(where, gate) {
    const label = `${where.layout.name} / ${where.section.name}`;
    if (!gate.known) {
        return (
            `${label} ist PIN-geschützt, und der PIN-Tresor kennt den Bereich nicht — ein neuer Tab ließe ` +
            'sich nur als leerer Platzhalter anlegen. Im Admin-Editor anlegen (Admin-Anmeldung).'
        );
    }
    return (
        `${releaseHint(label)}\n` +
        'Ein neuer Tab gehört hier in den Tresor; ohne Freigabe des Bereichs stünde er nur in der Tab-Leiste, ' +
        'ohne Inhalt, und der Editor würde ihn beim nächsten Speichern verwerfen. Die Freigabe am Bereich gilt ' +
        'für alle seine Tabs, auch für später angelegte.'
    );
}

/** Write a changed widget list back to wherever it came from. */
async function writeHost(adapter, host, nextList, groupDefs) {
    // Backstop, not the check itself: a host that was only handed over for
    // measuring (a locked view without a release) must never reach a write. The
    // tools refuse earlier and with a better message; this is what makes a
    // forgotten path fail closed instead of quietly dropping the widgets.
    if (host.contentHidden) {
        throw new Error(releaseHint(host.label));
    }
    if (host.kind === 'tab') {
        await writeDashboard(adapter, replaceTabWidgets(host.layouts, host.tab.id, nextList), groupDefs || null);
        return;
    }
    if (host.kind === 'popup') {
        if (groupDefs) {
            await writeGroupDefs(adapter, groupDefs);
        }
        await writePopupViews(
            adapter,
            host.views.map((v) => (v.id === host.view.id ? { ...v, widgets: nextList } : v)),
        );
        return;
    }
    await writeGroupDefs(adapter, Object.assign({}, groupDefs || {}, { [host.defId]: nextList }));
}

/**
 * Which of the widgets that are there now would this new list remove?
 *
 * Compared by id, so a widget that only moved, was reordered or had its options
 * rewritten still counts as present. Entries without an id — older content the
 * editor never touched — cannot be tracked individually, so a shrinking count
 * of them is reported as a removal too; otherwise dropping the id would be the
 * way around the check.
 */
function removedWidgets(before, after) {
    const prev = Array.isArray(before) ? before : [];
    const next = Array.isArray(after) ? after : [];
    const kept = new Set();
    let namelessNow = 0;
    for (const w of next) {
        if (w && w.id) {
            kept.add(String(w.id));
        } else if (w) {
            namelessNow++;
        }
    }
    const gone = prev.filter((w) => w && w.id && !kept.has(String(w.id)));
    const namelessBefore = prev.filter((w) => w && !w.id).length;
    for (let i = 0; i < namelessBefore - namelessNow; i++) {
        gone.push({ id: '(ohne id)', type: '?' });
    }
    return gone;
}

/**
 * Refuse a wholesale write that would drop existing widgets, unless the
 * connection is allowed to delete. Returns the refusal text, or '' to go ahead.
 *
 * The list-replacing tools take the complete new content, so leaving an entry
 * out removes it. That turned the permission levels into a suggestion: below
 * `delete` there is no deletion tool, but rewriting the tab without the widget
 * did the same job — and the server had just told the model that deleting was
 * not allowed (issue #614). aura_reorder has refused omissions from the start;
 * this is the same rule for widget lists.
 */
function removalGuard(ctx, before, after, where) {
    const mode = (ctx && ctx.mode) || 'read';
    if (levelIndex(mode) >= levelIndex('delete')) {
        return '';
    }
    const gone = removedWidgets(before, after);
    if (!gone.length) {
        return '';
    }
    const rows = gone
        .slice(0, 10)
        .map((w) => `- ${w.id} (${w.type || '?'})${w.title ? ` „${w.title}“` : ''}`)
        .join('\n');
    return [
        `Nicht geschrieben — die Liste lässt ${gone.length} vorhandene(s) Widget(s) in ${where} weg, ` +
            'das würde sie entfernen:',
        rows + (gone.length > 10 ? `\n… und ${gone.length - 10} weitere` : ''),
        `Diese Verbindung hat die Berechtigung „${mode}“; Entfernen braucht „delete“ (Adapter-Konfiguration, ` +
            '„KI-Zugriff (MCP)“). Die weggelassenen Widgets wieder mitschreiben — oder dem Nutzer sagen, ' +
            'dass die Berechtigung dafür nicht reicht. Mit „delete“ ist aura_delete (kind: "widget") der ' +
            'gezielte Weg, nicht das Weglassen in einer Liste.',
    ].join('\n');
}

/**
 * The same check for a groupDefs payload: a tab write may carry one, and the
 * children of a group are widgets like any other.
 */
async function groupDefsRemovalGuard(ctx, adapter, groupDefs) {
    if (
        !groupDefs ||
        typeof groupDefs !== 'object' ||
        levelIndex((ctx && ctx.mode) || 'read') >= levelIndex('delete')
    ) {
        return '';
    }
    const defs = await readGroupDefs(adapter);
    for (const defId of Object.keys(groupDefs)) {
        // A definition that is new here removes nothing.
        if (!defs[defId]) {
            continue;
        }
        const guard = removalGuard(ctx, defs[defId], groupDefs[defId], `Gruppe ${defId}`);
        if (guard) {
            return guard;
        }
    }
    return '';
}

/**
 * Resolve a target named in `a[key]`: a tab, or a popup view of that name.
 *
 * Popups and tabs are addressed the same way on purpose — a model that was told
 * "put it in Details" should not have to know which of the two Details is.
 */
async function resolveTargetHost(adapter, layouts, a, key, opts) {
    const needle = a[key];
    // Released protected views become ordinary tabs here (and go back into the
    // vault on write, see writeDashboard). Idempotent, so calling it on every
    // resolve is fine.
    hydrateReleased(adapter, layouts);
    const found = findTab(layouts, { tab: needle, layout: a.layout, section: a.section, followLink: true });
    const views = await readPopupViews(adapter);
    const view = findPopupView(views, needle);

    // Both answer to the same name since popups became addressable the way tabs
    // are. Choosing one quietly is how a widget lands somewhere nobody looks.
    if (!found.error && !view.error) {
        return {
            error:
                `„${needle}“ gibt es als Tab (${found.tab.layoutName} / ${found.tab.sectionName}) und als Popup. ` +
                `Die Id angeben: Tab "${found.tab.id}" oder Popup "${view.view.id}".`,
        };
    }
    if (!found.error) {
        const label = `${found.tab.layoutName} / ${found.tab.sectionName} / ${found.tab.name}`;
        // Everything downstream of here either measures the tab's widgets or
        // replaces them. On a redacted stub the first is a measurement of nothing
        // and the second writes NEXT TO the protected content: the state would then
        // carry unprotected widgets that the vault overwrites again on unlock.
        // Hydration above filled in every released view, so a stub that is still
        // empty here means "not released".
        const lv = found.tab.pinLocked ? lockedView(adapter, found.tab) : null;
        if (lv && !(lv.released && lv.available)) {
            // Geometry callers (aura_measure, aura_rendered) may work on a locked
            // view: they answer in rows and pixels, which reveals nothing about
            // what is displayed. `contentHidden` keeps them out of every write.
            if (lv.missing) {
                return { error: missingContentHint(label), pinLocked: true };
            }
            if (opts && opts.geometry && lv.available) {
                return {
                    kind: 'tab',
                    layouts,
                    tab: found.tab,
                    list: lv.widgets,
                    label,
                    contentHidden: true,
                    lockedAt: lv,
                };
            }
            return { error: releaseHint(label), pinLocked: true };
        }
        return {
            kind: 'tab',
            layouts,
            tab: found.tab,
            list: found.tab.widgets || [],
            label,
        };
    }
    if (!view.error) {
        return {
            kind: 'popup',
            layouts,
            views,
            view: view.view,
            list: view.view.widgets || [],
            label: `Popup „${view.view.name}“`,
        };
    }
    // Every line here must work as an INPUT. It did not: a popup was offered as
    // „Popup Wohnzimmer“ and only its id was accepted, so the suggestion list
    // sent the caller round a second time. Tabs now take the printed path and
    // popups the printed name (auraConfig.findTab / findPopupView).
    const names = allTabs(layouts).map((t) => `- ${t.layoutName} / ${t.sectionName} / ${t.name}`);
    const popupNames = views.map((v) => `- ${v.name}   [Popup, id ${v.id}]`);
    return {
        error:
            `${found.error}\nVorhanden (so, wie sie hier stehen, sind sie als "tab" verwendbar):\n` +
            `${names.concat(popupNames).join('\n')}`,
    };
}

/**
 * The grid a tab sits on, as validation context: how wide it is already authored
 * AND how much room the target screen actually has.
 *
 * The second half is the user's own statement of intent — the guidelines they
 * drew in the editor (lib/mcp/canvas.js). Without it the height was never
 * checked at all and a generated tab could end below the bottom edge of the
 * device it was built for.
 *
 * @param {object} adapter
 * @param {Array} layouts
 * @param {string|object} where a tab id, or { layout, section, tabCount }
 */
async function tabGridCtx(adapter, layouts, where) {
    let host = where && typeof where === 'object' ? where : {};
    if (typeof where === 'string' && where) {
        // An id from an already resolved host — or whatever the caller typed, in
        // which case a name and a slug resolve too. Anything that resolves to
        // nothing falls back to the global settings, which is the right answer
        // for "no particular tab".
        host = hostOf(layouts, where);
        if (!host.section) {
            const byName = findTab(layouts, { tab: where });
            if (!byName.error) {
                host = hostOf(layouts, byName.tab.id);
            }
        }
    }
    const canvas = await readCanvas(adapter, host);
    return {
        columns: designColumns(layouts),
        ...(canvas.enabled
            ? { maxCols: canvas.maxCols, maxRows: canvas.maxRows, canvas }
            : canvas.widthMode === 'fluid'
              ? { canvas }
              : {}),
    };
}

/**
 * Drop group definitions nothing references any more.
 *
 * Deleting a group widget used to leave its children behind in
 * `config.group-defs`. The frontend collects them before its next save
 * (gcGroupDefs), so this is about not leaving the store in a state that only
 * looks right after someone opens the editor.
 *
 * Groups inside PIN-protected views are referenced from the vault, not from the
 * dashboard (where those views are empty stubs) — vaultDefIds. When that cannot be
 * read for sure, nothing is pruned.
 *
 * @returns {Promise<string[]>} the defIds removed
 */
async function pruneGroupDefs(adapter) {
    const [defs, layouts, views] = await Promise.all([
        readGroupDefs(adapter),
        readDashboard(adapter),
        readPopupViews(adapter),
    ]);
    const ids = Object.keys(defs);
    if (!ids.length) {
        return [];
    }
    // Same safety net the frontend keeps: never garbage-collect against an empty
    // host set, or a half-loaded state would erase every definition.
    if (!layouts.length && !views.length) {
        return [];
    }
    const referenced = vaultDefIds(adapter, layouts, views, defs);
    if (!referenced) {
        return [];
    }
    for (const tab of allTabs(layouts)) {
        collectDefIds(tab.widgets || [], defs, referenced);
    }
    for (const view of views) {
        collectDefIds(view.widgets || [], defs, referenced);
    }
    const orphans = ids.filter((id) => !referenced.has(id));
    if (!orphans.length) {
        return [];
    }
    const kept = {};
    for (const id of ids) {
        if (referenced.has(id)) {
            kept[id] = defs[id];
        }
    }
    await replaceGroupDefs(adapter, kept);
    return orphans;
}

/** The answer line for pruned definitions — with their ids, so a wrong one shows. */
function prunedNote(dropped, withWord) {
    return dropped.length
        ? ` ${dropped.length} verwaiste Gruppen-Definition(en)${withWord ? ' mit' : ''} entfernt: ${dropped.join(', ')}.`
        : '';
}

/** Kinds that live in the dashboard tree and are addressed through locateNode. */
const STRUCTURAL_KINDS = ['layout', 'section', 'tab'];
const DELETE_KINDS = ['widget', 'tab', 'section', 'layout', 'popup', 'preset'];
const RENAME_KINDS = ['layout', 'section', 'tab', 'popup', 'preset'];

/**
 * A kind outside the enum used to fall through to the tab branch, which then
 * answered "Kein Tab ... gefunden" and listed tabs — an answer about the wrong
 * question entirely.
 */
function unknownKind(kind, allowed) {
    return `"kind": "${kind}" gibt es hier nicht. Erlaubt: ${allowed.join(', ')}.`;
}

/** The saved blueprints, for the "which are there" half of an error message. */
function listPresets(presets) {
    return presets.length
        ? `Vorhanden:\n${presets.map((p) => `- ${p.name} (${p.id})`).join('\n')}`
        : 'Es sind keine Vorlagen gespeichert.';
}

/**
 * Resolve a layout/section/tab by id or name for rename and delete, and describe
 * what it contains — a deletion that takes tabs and widgets with it should say so
 * in the answer rather than leave the user to find out.
 */
/**
 * Ids for the listings and answers (#1056). The ids are what a link-tab /
 * link-widget click action needs; nothing printed them, so a jump to a freshly
 * created tab could not be set up without the editor.
 */
function tabIds(tab) {
    return ` (tabId ${tab.id}${tab.slug ? `, slug ${tab.slug}` : ''})`;
}

function nodeIdsOf(t) {
    return ` (layoutId ${t.layoutId}, sectionId ${t.sectionId}, tabId ${t.id})`;
}

/** The ids a click action needs to jump to a tab that was just created. */
function linkTabIds(layoutId, sectionId, tabId) {
    return `Ids für clickAction link-tab: layoutId "${layoutId}", sectionId "${sectionId}", tabId "${tabId}".`;
}

function locateNode(layouts, a) {
    if (a.kind === 'layout') {
        const found = findLayout(layouts, a.target);
        if (found.error) {
            return { error: `${found.error}\nVorhanden:\n${layouts.map((l) => `- ${l.name}`).join('\n')}` };
        }
        const sections = found.layout.sections || [];
        const tabs = sections.reduce((n, s) => n + (s.tabs || []).length, 0);
        return {
            id: found.layout.id,
            name: found.layout.name,
            slug: found.layout.slug,
            contains: `${sections.length} Bereich(en) und ${tabs} Tab(s)`,
            // Locked views inside: their content is not in this config, so nothing
            // here can say what deleting the layout would take with it.
            locked: allTabs([found.layout])
                .filter((t) => t.pinLocked)
                .map((t) => `${t.sectionName} / ${t.name}`),
        };
    }
    if (a.kind === 'section') {
        const found = findSection(layouts, { layout: a.layout, section: a.target });
        if (found.error) {
            return { error: found.error };
        }
        const tabs = found.section.tabs || [];
        const widgets = tabs.reduce((n, t) => n + (t.widgets || []).length, 0);
        const lock = pinLock(found.section, null);
        return {
            id: found.section.id,
            name: found.section.name,
            slug: found.section.slug,
            contains: lock.locked
                ? `${tabs.length} Tab(s), deren Inhalt hier nicht steht`
                : `${tabs.length} Tab(s) und ${widgets} Widget(s)`,
            pinLocked: lock.locked,
            pinScope: lock.scope,
            locked: allTabs([{ ...found.layout, sections: [found.section] }])
                .filter((t) => t.pinLocked)
                .map((t) => t.name),
        };
    }
    const found = findTab(layouts, { tab: a.target, layout: a.layout, section: a.section });
    if (found.error) {
        const names = allTabs(layouts).map((t) => `- ${t.layoutName}/${t.sectionName}/${t.name}`);
        return { error: `${found.error}\nVorhanden:\n${names.join('\n')}` };
    }
    return {
        id: found.tab.id,
        name: found.tab.name,
        slug: found.tab.slug,
        contains: found.tab.pinLocked ? 'Inhalt, der hier nicht steht' : `${found.tab.widgets.length} Widget(s)`,
        pinLocked: found.tab.pinLocked,
        pinScope: found.tab.pinScope,
        locked: found.tab.pinLocked ? [found.tab.name] : [],
    };
}

/**
 * The address of a tab in the browser.
 *
 * The one thing this server cannot do is look at the result: a truncated label, a
 * squeezed dial or a list that runs over are invisible in the configuration. A
 * link is the honest substitute — the user opens it and sees in a second what no
 * amount of validation can tell them.
 *
 * @param {object} adapter ioBroker adapter instance
 * @param {object} tab a tab as allTabs returns it (carries the slugs)
 * @returns {Promise<string|undefined>} the URL, or undefined when the host is unknown
 */
async function tabUrl(adapter, tab) {
    if (!tab || !tab.slug) {
        return undefined;
    }
    try {
        // Without an own port (#997) the link goes through the web instance's /aura.
        const where =
            typeof adapter._frontendBaseOptions === 'function'
                ? await adapter._frontendBaseOptions()
                : {
                      port: ownPortNumber(adapter.config),
                      https: !!(adapter.config && adapter.config.secure),
                  };
        const base = await resolveBaseUrl({ ...where, timers: adapterTimers(adapter) });
        const parts = [`view/${tab.layoutSlug || ''}`];
        if (tab.sectionSlug) {
            parts.push(`s/${tab.sectionSlug}`);
        }
        parts.push(`tab/${tab.slug}`);
        return `${base}/#/${parts.join('/')}`;
    } catch {
        return undefined;
    }
}

/** Lowest free row in a tab, so an added widget lands below what is there. */
function nextFreeRow(widgets) {
    let bottom = 0;
    for (const w of widgets || []) {
        const gp = w && w.gridPos;
        if (gp && Number.isInteger(gp.y) && Number.isInteger(gp.h)) {
            bottom = Math.max(bottom, gp.y + gp.h);
        }
    }
    return bottom;
}

/**
 * One write at a time, per adapter instance.
 *
 * Every write is read-modify-write across two or three ioBroker states. Two of
 * them in flight at once both read the same dashboard and the second write wins
 * — and because each validated fine on its own base, BOTH answers said it had
 * worked. An assistant that fires two tool calls in parallel (they do) was told
 * it had added two widgets and had added one.
 *
 * Reads stay unqueued: they cannot lose anything, and a long listing should not
 * hold up an edit.
 */
const writeQueues = new Map();

function serializeWrites(adapter, run) {
    const key = (adapter && adapter.namespace) || 'aura';
    const previous = writeQueues.get(key) || Promise.resolve();
    // Run after the previous one whether it succeeded or failed — a refused write
    // must not block the queue.
    const result = previous.then(run, run);
    writeQueues.set(
        key,
        result.then(
            () => {},
            () => {},
        ),
    );
    return result;
}

/** Does this tool change anything? Read-only ones skip the queue. */
function isWriteTool(name) {
    const tool = TOOLS.find((t) => t.name === name);
    return !!tool && tool.level !== 'read';
}

/**
 * @param {string} name tool name
 * @param {object} args tool arguments
 * @param {object} ctx
 * @param {object} ctx.adapter ioBroker adapter instance
 * @param {object} ctx.schema the generated widget schema
 */
/** adapter → icon index, so the storage walk of aura_icons happens once per set. */
const adapterIconIndex = new WeakMap();

async function callTool(name, args, ctx) {
    return isWriteTool(name) ? serializeWrites(ctx.adapter, () => runTool(name, args, ctx)) : runTool(name, args, ctx);
}

async function runTool(name, args, ctx) {
    const { adapter, schema } = ctx;
    const a = args || {};

    // A payload aura_validate already checked, referenced instead of repeated.
    const handoff = applyValidated(name, a);
    if (handoff) {
        return fail(handoff);
    }
    // The replacing tools take the payload OR a token. With neither, an absent
    // one would read as an empty list — and an empty list means "remove every
    // widget", which is not what a forgotten argument should do.
    if (['aura_write_tab', 'aura_write_popup', 'aura_write_group'].includes(name) && !a.widgets) {
        return fail('"widgets" fehlt. Entweder den Payload mitgeben oder validated="…" aus aura_validate.');
    }
    if (name === 'aura_add_widget' && !a.widget) {
        return fail('"widget" fehlt. Entweder das Widget mitgeben oder validated="…" aus aura_validate.');
    }

    switch (name) {
        case 'aura_widget_types':
            return text(
                `AURA ${(schema.$meta && schema.$meta.auraVersion) || ''} — ` +
                    `${Object.keys(schema.widgets).length} Widget-Typen\n\n${renderTypeIndex(schema, a.group)}`,
            );

        case 'aura_widget_schema': {
            const types = Array.isArray(a.types) ? a.types : [];
            if (!types.length) {
                return fail('Keine Typen angegeben. aura_widget_types listet die verfügbaren.');
            }
            const detail = renderTypeDetail(types, schema, a.brief, {
                sharedTypes: a.sharedTypes,
                only: a.options,
                customFrom: typeof a.customFrom === 'string' ? a.customFrom : undefined,
            });
            const shape = a.shape === false ? '' : `# Aufbau eines Widgets\n${renderWidgetShape(schema, a.brief)}\n\n`;
            return text(`${shape}${detail}`);
        }

        case 'aura_types': {
            const names = Array.isArray(a.names) ? a.names.filter((n) => typeof n === 'string') : [];
            if (!names.length) {
                const all = Object.keys(schema.types).sort().join(', ');
                return fail(`Keine Namen angegeben. Vorhanden: ${all}.`);
            }
            return text(renderNamedTypes(names, schema, a.brief));
        }

        case 'aura_dashboard': {
            const [layouts, frontend, logging, themeChoice] = await Promise.all([
                readDashboard(adapter),
                readFrontendConfig(adapter),
                // Nothing anywhere named the available history adapters, so an
                // instance for a chart had to be guessed — and a query against one
                // that does not exist hangs instead of failing.
                readLoggingInstances(adapter),
                // Colours were being invented as hex values because nothing ever
                // named the tokens. The palette belongs where the model starts.
                readThemeChoice(adapter),
            ]);
            if (!layouts.length) {
                return text(
                    `${adapter.namespace} hat noch keine Layouts konfiguriert. Mit aura_create_layout anfangen.`,
                );
            }
            const cols = designColumns(layouts);
            // Grid and guidelines are overridable per layout and per section, so
            // the budget is stated once for the first one and only repeated where
            // a section actually has a different amount of room.
            const canvasOf = (layout, section) =>
                designCanvas({ frontend, layout, section, tabCount: ((section && section.tabs) || []).length });
            const firstSection = (layouts[0] && (layouts[0].sections || [])[0]) || null;
            const baseCanvas = canvasOf(layouts[0], firstSection);
            const grid = baseCanvas.grid;
            const rows = [];
            // Set by any PIN-protected view below, so the note that explains the
            // label is printed once at the end instead of on every locked row.
            let anyLocked = false;
            for (const layout of layouts) {
                for (const section of layout.sections || []) {
                    const secMarks = nodeMarkers(section);
                    const secLock = pinLock(section, null);
                    const cv = canvasOf(layout, section);
                    const differs =
                        cv.enabled &&
                        baseCanvas.enabled &&
                        (cv.maxCols !== baseCanvas.maxCols || cv.maxRows !== baseCanvas.maxRows);
                    if (secLock.locked) {
                        anyLocked = true;
                    }
                    rows.push(
                        `- ${layout.name} / ${section.name}` +
                            ` (layoutId ${layout.id}, sectionId ${section.id}, slug ${layout.slug}/${section.slug})` +
                            (secLock.locked ? ` — ${PIN_LOCKED_LABEL}` : '') +
                            (secMarks.length ? ` [Bereichsmenü: ${secMarks.join(', ')}]` : '') +
                            (differs && !secLock.locked
                                ? ` [Platz hier: ${cv.maxCols ? `${cv.maxCols} Spalten × ` : ''}${cv.maxRows} Zeilen]`
                                : '') +
                            (cv.widthMode === 'fluid' ? ' [Breite: füllt das Fenster]' : ''),
                    );
                    for (const tab of section.tabs || []) {
                        const marks = nodeMarkers(tab);
                        // A linked tab (#896) has no widgets of its own — it shows the
                        // original's, which is listed (and edited) where it lives.
                        if (tab.link && tab.link.sectionId && tab.link.tabId) {
                            const orig = allTabs(layouts).find(
                                (t) => t.sectionId === tab.link.sectionId && t.id === tab.link.tabId && !t.link,
                            );
                            rows.push(
                                `  · ${tab.name}${tabIds(tab)} — verknüpft mit ` +
                                    (orig
                                        ? `${orig.layoutName} / ${orig.sectionName} / ${orig.name}`
                                        : 'einem Tab, den es nicht mehr gibt') +
                                    ' (Widgets nur im Original)' +
                                    (marks.length ? ` [Tab-Button: ${marks.join(', ')}]` : ''),
                            );
                            continue;
                        }
                        // A locked view arrives as an empty stub, so every number
                        // below would be a zero that reads like data loss. Say what
                        // it is instead and print nothing that was not measured.
                        const lock = pinLock(section, tab);
                        if (lock.locked) {
                            anyLocked = true;
                            // The geometry IS available (from the vault, server-side)
                            // even though the content is not — and that is what the
                            // height work needs: how many widgets and where they end.
                            const lv = lockedView(adapter, {
                                pinLocked: true,
                                pinScope: lock.scope,
                                sectionId: section.id,
                                id: tab.id,
                            });
                            const lvEnds = lv.available
                                ? skeletonOf(lv.widgets).reduce(
                                      (m, w) =>
                                          w.gridPos && Number.isFinite(w.gridPos.y) && Number.isFinite(w.gridPos.h)
                                              ? Math.max(m, w.gridPos.y + w.gridPos.h)
                                              : m,
                                      0,
                                  )
                                : 0;
                            rows.push(
                                `  · ${tab.name}${tabIds(tab)} — ${PIN_LOCKED_LABEL}` +
                                    (lock.scope === 'section' ? ' (über den Bereich)' : '') +
                                    (lv.available
                                        ? `: ${lv.widgets.length} Widget(s), endet auf Zeile ${lvEnds}` +
                                          `${cv.enabled ? ` von ${cv.maxRows}` : ''} — nur Struktur lesbar`
                                        : '') +
                                    (lv.missing
                                        ? lv.released
                                            ? ': noch kein Tresor-Inhalt — der nächste Schreibzugriff legt ihn an'
                                            : ': kein Tresor-Inhalt (vermutlich über den MCP außerhalb des ' +
                                              'Tresors angelegt)'
                                        : '') +
                                    (lv.released
                                        ? ` [über MCP bearbeitbar: ${lock.scope === 'section' ? 'Bereich' : 'Tab'}]`
                                        : '') +
                                    (marks.length ? ` [Tab-Button: ${marks.join(', ')}]` : ''),
                            );
                            continue;
                        }
                        // Where the content ENDS, next to the room there is. The
                        // target size was stated once at the top and the answer to
                        // "which tab runs past it" then cost one aura_measure per
                        // tab — seventeen calls to find the three that were over.
                        // It is the same max(y+h) aura_measure computes, and it is
                        // free here.
                        const ends = (tab.widgets || []).reduce(
                            (m, w) =>
                                w && w.gridPos && Number.isFinite(w.gridPos.y) && Number.isFinite(w.gridPos.h)
                                    ? Math.max(m, w.gridPos.y + w.gridPos.h)
                                    : m,
                            0,
                        );
                        // A single-tab section has one row more than it will keep:
                        // the tab bar appears with the second tab and takes it away.
                        // Without this the tab reads „von 42“ and breaks silently
                        // the day someone adds a tab next to it.
                        const fragile =
                            cv.enabled && cv.tabBarPending && ends > cv.maxRowsWithTabBar && ends <= cv.maxRows
                                ? ` — passt nur solange dieser Bereich einen einzigen Tab hat (mit Tab-Leiste ` +
                                  `nur ${cv.maxRowsWithTabBar} Zeilen)`
                                : '';
                        const budget = cv.enabled
                            ? ends > cv.maxRows
                                ? `, endet auf Zeile ${ends} — ${ends - cv.maxRows} über dem Ziel (${cv.maxRows})`
                                : `, endet auf Zeile ${ends} von ${cv.maxRows}${fragile}`
                            : ends
                              ? `, endet auf Zeile ${ends}`
                              : '';
                        rows.push(
                            `  · ${tab.name}${tabIds(tab)} — ${(tab.widgets || []).length} Widget(s)${budget}` +
                                (marks.length ? ` [Tab-Button: ${marks.join(', ')}]` : ''),
                        );
                    }
                }
            }
            return text(
                [
                    `# Dashboard ${adapter.namespace}`,
                    '',
                    `Raster: Zeilenhöhe ${grid.rowHeight} px, Spaltenbreite ${grid.snapX} px, Abstand ${grid.gap} px.`,
                    `Darstellung: Schriftskalierung ${baseCanvas.presentation.fontScale}, Innenabstand der ` +
                        `Widgets ${baseCanvas.presentation.widgetPadding} px — beides geht in die Höhe ein ` +
                        '(aura_measure rechnet damit).',
                    renderCanvas(baseCanvas),
                    `Die vorhandenen Widgets nutzen ${cols} Spalten — daran halten, damit das Dashboard überall ` +
                        'gleich breit bleibt. Das Raster wächst mit, breiter ist also erlaubt und wird nur angemerkt.',
                    renderPalette(ctx.themeTokens, themeChoice),
                    logging === null
                        ? ''
                        : logging.length
                          ? `History-Adapter für Diagramme: ${logging.join(', ')}. Ein Diagramm braucht einen ` +
                            'Datenpunkt, der bei einer dieser Instanzen aufgezeichnet wird (aura_validate sagt es).'
                          : 'Es ist KEIN History-Adapter installiert (history/influxdb/sql/victoriametrics) — Diagramme über die ' +
                            'History bleiben leer, bis einer eingerichtet ist.',
                    '',
                    '# Tabs',
                    'Die Ids (layoutId, sectionId, tabId) erwartet clickAction link-tab / link-widget: ' +
                        '{"kind":"link-tab","layoutId":…,"sectionId":…,"tabId":…}. Der slug ist der Teil der ' +
                        'URL und der navigate-Ziele — für link-tab taugt er nicht.',
                    baseCanvas.enabled
                        ? '„endet auf Zeile N“ ist das unterste Widget des Tabs (max y+h). Alles über der ' +
                          'Zielzeile muss auf dem Zielbildschirm gescrollt werden — aura_measure sagt dann, ' +
                          'welches Widget es ist.'
                        : '„endet auf Zeile N“ ist das unterste Widget des Tabs (max y+h).',
                    ...rows,
                    ...(anyLocked ? ['', PIN_LOCKED_NOTE] : []),
                ].join('\n'),
            );
        }

        case 'aura_recipes': {
            if (!a.id) {
                return text(renderRecipeIndex());
            }
            const recipe = findRecipe(a.id);
            if (!recipe) {
                return fail(`Kein Rezept "${a.id}". Vorhanden: ${RECIPES.map((r) => r.id).join(', ')}.`);
            }
            return text(renderRecipe(recipe));
        }

        case 'aura_tab': {
            const layouts = await readDashboard(adapter);
            const found = findTab(layouts, { ...a, followLink: true });
            if (found.error) {
                const names = allTabs(layouts).map((t) => `- ${t.layoutName}/${t.sectionName}/${t.name}`);
                return fail(`${found.error}\nVorhanden:\n${names.join('\n')}\nPopups liest aura_popup.`);
            }
            // The tab exists but its content does not live here — it is in the
            // vault. Answering with the stub would hand over `widgets: []`, a
            // payload that reads as an empty tab and, fed back to aura_write_tab,
            // would look like a repair. What comes out instead depends on the
            // release: the bare structure, or the real thing.
            if (found.tab.pinLocked) {
                const label = `${found.tab.layoutName} / ${found.tab.sectionName} / ${found.tab.name}`;
                const lv = lockedView(adapter, found.tab);
                if (lv.missing && !lv.available) {
                    return fail(missingContentHint(label));
                }
                if (!lv.available) {
                    return fail(
                        `${label}: ${PIN_LOCKED_LABEL}` +
                            `${found.tab.pinScope === 'section' ? ' (über den Bereich)' : ''}.\n${PIN_LOCKED_NOTE}`,
                    );
                }
                if (!lv.released) {
                    return text(
                        [
                            `${label} — ${PIN_LOCKED_LABEL}` +
                                `${found.tab.pinScope === 'section' ? ' (über den Bereich)' : ''}.`,
                            fence({
                                _type: 'aura-tab-structure',
                                _version: 1,
                                grid: await readGrid(adapter),
                                tab: { name: found.tab.name, widgets: skeletonOf(lv.widgets) },
                            }),
                            '',
                            STRUCTURE_NOTE,
                            '',
                            releaseHint(label),
                        ].join('\n'),
                    );
                }
                // Released: the admin decided this view may be edited over the MCP,
                // so the full payload comes out — with the two things that stay
                // different about it (write path and visibility) said once.
                found.tab.widgets = lv.widgets;
            }
            const defs = await readGroupDefs(adapter);
            const used = collectDefIds(found.tab.widgets, defs);
            const groupDefs = {};
            for (const id of used) {
                groupDefs[id] = defs[id];
            }
            const payload = {
                _type: 'aura-tab',
                _version: 1,
                grid: await readGrid(adapter),
                tab: { name: found.tab.name, widgets: found.tab.widgets },
            };
            // The group definitions are what makes this answer unreadable as soon
            // as one of them carries a background image: reported from use, 918 KB
            // of base64 in a single definition against 16 KB for the twelve
            // widgets. `groupDefs` decides how much of them comes along, `images`
            // whether an embedded file comes whole (slim.js trims it otherwise).
            const defsMode = ['full', 'summary', 'none'].includes(a.groupDefs) ? a.groupDefs : 'full';
            if (used.size && defsMode === 'summary') {
                payload.groupDefs = Object.fromEntries(
                    [...used].map((id) => [
                        id,
                        `${(defs[id] || []).length} Kind(er): ${[
                            ...new Set((defs[id] || []).map((w) => w && w.type).filter(Boolean)),
                        ].join(', ')} — vollständig mit aura_group oder groupDefs="full"`,
                    ]),
                );
            } else if (used.size && defsMode === 'full') {
                payload.groupDefs = groupDefs;
            }
            const slim = slimPayload(payload, a);
            return text(
                [
                    (found.linkedVia
                        ? `${found.linkedVia.layoutName} / ${found.linkedVia.sectionName} / ${found.linkedVia.name} ` +
                          'ist ein verknüpfter Tab und zeigt den Inhalt von '
                        : '') +
                        `${found.tab.layoutName} / ${found.tab.sectionName} / ${found.tab.name}` +
                        nodeIdsOf(found.linkedVia || found.tab) +
                        (found.tab.pinLocked
                            ? ' — PIN-geschützt, über den MCP freigegeben. Änderungen gehen in den Tresor und ' +
                              'erscheinen in einem bereits entsperrten Frontend ohne Neuladen. aura_write_tab ' +
                              'bleibt hier gesperrt.'
                            : ''),
                    fence(slim.value),
                    ...(slim.note ? ['', slim.note] : []),
                    ...(used.size && defsMode !== 'full'
                        ? [
                              '',
                              `Die Gruppen-Definitionen sind ${defsMode === 'none' ? 'weggelassen' : 'nur zusammengefasst'}` +
                                  ` (${used.size} Stück) — so darf der Payload nicht als Eingabe für ` +
                                  'aura_write_tab dienen. Die Kinder einer Gruppe liest aura_group.',
                          ]
                        : []),
                ].join('\n'),
            );
        }

        case 'aura_review': {
            const mode = ['style', 'health', 'both'].includes(a.mode) ? a.mode : a.tab ? 'both' : 'health';
            // Named explicitly, defaulted from what was asked for: a tab means that
            // tab. The health half used to widen to the whole dashboard behind the
            // caller's back — useful, but nobody asked for the shutter groups of
            // three other tabs, and the count in the answer then described something
            // else entirely.
            const scopeArg = ['tab', 'all'].includes(a.scope) ? a.scope : a.tab ? 'tab' : 'all';
            if (scopeArg === 'tab' && !a.tab) {
                return fail('scope "tab" braucht "tab". Ohne Tab ist der Umfang das ganze Dashboard (scope "all").');
            }
            const layouts = await readDashboard(adapter);

            // Without a tab the style half would be a wall of the same four remarks
            // per tab, so the whole-dashboard sweep is the health check — the one
            // that gets more useful the bigger the dashboard.
            let places;
            let scope;
            let styleWidgets = null;
            let tabDefIds = null;
            if (a.tab) {
                const found = await resolveTargetHost(adapter, layouts, a, 'tab');
                if (found.error) {
                    return fail(found.error);
                }
                styleWidgets = found.list;
                if (scopeArg === 'tab') {
                    places = [{ where: found.label, widgets: found.list }];
                    scope = `${found.label} (nur dieser Tab)`;
                    tabDefIds = found.list;
                }
            }
            if (!places) {
                const views = await readPopupViews(adapter);
                places = [
                    ...allTabs(layouts).map((t) => ({
                        where: `${t.layoutName} / ${t.sectionName} / ${t.name}`,
                        // A PIN-protected tab has no widgets HERE — auditing it
                        // would file it under „ohne Widgets“ and report a data loss
                        // that has not happened. audit.js counts it as not checked.
                        pinLocked: t.pinLocked,
                        widgets: t.widgets || [],
                    })),
                    ...views.map((v) => ({ where: `Popup „${v.name}“`, widgets: v.widgets || [] })),
                ];
                scope = `${adapter.namespace} — alle Tabs und Popups`;
            }

            const parts = [];

            // The objects behind the datapoints in scope, read once for both halves.
            // The style half needs them too: telling a meter reading from a power
            // reading is a question about unit and role, and going by the datapoint
            // NAME reported a momentary 240 W as a meter standing at 240.
            const styleRefs = new Set();
            for (const place of places) {
                for (const widget of place.widgets || []) {
                    for (const ref of collectDatapointRefs(widget, schema, { loose: true })) {
                        styleRefs.add(ref.id);
                    }
                }
            }
            const styleMeta = styleRefs.size ? await readStateMeta(adapter, styleRefs) : new Map();

            if (mode === 'style' || mode === 'both') {
                if (!styleWidgets) {
                    // Per tab, so a finding still names where it belongs.
                    for (const place of places) {
                        const findings = reviewWidgets(place.widgets, styleMeta);
                        if (findings.length) {
                            parts.push(renderReview(findings, place.where));
                        }
                    }
                    if (!parts.length) {
                        parts.push(renderReview([], scope));
                    }
                } else {
                    parts.push(renderReview(reviewWidgets(styleWidgets, styleMeta), scope));
                }
            }

            if (mode === 'health' || mode === 'both') {
                // The children of a group live in their own store and are just as
                // invisible to every other check — an option a group child stopped
                // reading is exactly as silent as one in a tab.
                const defs = await readGroupDefs(adapter);
                // Only the groups in scope. collectDefIds follows groups nested in
                // groups, so a tab brings its own children and nothing else — the
                // whole reason a tab review reported ten places instead of one.
                const inScope = tabDefIds ? collectDefIds(tabDefIds, defs) : new Set(Object.keys(defs));
                const groupPlaces = [...inScope].map((defId) => ({
                    where: `Gruppe ${defId}`,
                    widgets: Array.isArray(defs[defId]) ? defs[defId] : defs[defId] && defs[defId].widgets,
                }));
                const all = [...places, ...groupPlaces.filter((p) => Array.isArray(p.widgets))];

                const refs = new Set();
                for (const place of all) {
                    for (const widget of place.widgets || []) {
                        for (const ref of collectDatapointRefs(widget, schema, { loose: true })) {
                            refs.add(ref.id);
                        }
                    }
                }
                // Only what the style pass has not already read: the group children
                // add datapoints, the tabs do not.
                const missing = [...refs].filter((id) => !styleMeta.has(id));
                const [knownDatapoints, stateValues, extraMeta, loggingInstances] = await Promise.all([
                    listStateIds(adapter),
                    readStateValues(adapter, refs),
                    // The objects too, for the history check and the fit check — that
                    // is what answers "why is this chart empty".
                    missing.length ? readStateMeta(adapter, missing) : new Map(),
                    readLoggingInstances(adapter),
                ]);
                const datapointMeta = new Map([...styleMeta, ...extraMeta]);
                // Orphans are a property of the whole dashboard: within one tab every
                // other tab's definitions would look unreferenced. Reported only for
                // a full sweep.
                let orphanDefIds;
                if (scopeArg === 'all' && layouts.length) {
                    const referencedDefs = new Set();
                    for (const place of places) {
                        for (const id of collectDefIds(place.widgets || [], defs)) {
                            referencedDefs.add(id);
                        }
                    }
                    orphanDefIds = Object.keys(defs).filter((id) => !referencedDefs.has(id));
                }

                parts.push(
                    renderAudit(
                        auditDashboard({
                            places: all,
                            schema,
                            knownDatapoints,
                            stateValues,
                            datapointMeta,
                            loggingInstances,
                            ...(await themeCtx(ctx)),
                            defs,
                            orphanDefIds,
                            staleDays: Number.isFinite(a.staleDays) ? a.staleDays : undefined,
                        }),
                        scope,
                    ),
                );
            }

            return text(parts.join('\n\n---\n\n'));
        }

        case 'aura_theme': {
            const choice = await readThemeChoice(adapter);
            return text(renderTheme(ctx.themeTokens, choice, { elements: a.elements !== false }));
        }

        case 'aura_measure': {
            let widgets;
            let where;
            let url;
            let measuredTabId;
            // Set when the tab was PIN-protected: the numbers are real, the content
            // behind them stays in the vault, and the answer has to say so.
            let lockedNote = '';
            // The target screen belongs to the tab, so it is only known once the
            // tab is; a payload measured on its own gets the global settings.
            let canvas = await readCanvas(adapter, {});
            if (a.json) {
                const parsed = parseJson(a.json, 'Die Eingabe');
                if (parsed.error) {
                    return fail(parsed.error);
                }
                const value = parsed.value;
                widgets = Array.isArray(value?.tab?.widgets)
                    ? value.tab.widgets
                    : Array.isArray(value?.widgets)
                      ? value.widgets
                      : Array.isArray(value)
                        ? value
                        : [value];
            } else if (a.tab) {
                const layouts = await readDashboard(adapter);
                // geometry: a PIN-protected tab may be measured. The heights are
                // computed from the real content server-side and the answer is rows
                // and pixels per widget id — no option and no datapoint comes out.
                const found = await resolveTargetHost(adapter, layouts, a, 'tab', { geometry: true });
                if (found.error) {
                    return fail(found.error);
                }
                widgets = found.list;
                if (found.contentHidden) {
                    lockedNote = STRUCTURE_NOTE;
                }
                where = found.label;
                url = found.kind === 'tab' ? await tabUrl(adapter, found.tab) : undefined;
                measuredTabId = found.kind === 'tab' ? found.tab.id : undefined;
                if (found.kind === 'tab') {
                    canvas = await readCanvas(adapter, hostOf(layouts, found.tab.id));
                } else {
                    // A popup floats over the dashboard in its own frame — the
                    // screen guidelines say nothing about it. Font scale and
                    // padding DO apply there, and dropping them (as this line did)
                    // silently measured the popup at the reference presentation:
                    // 14 px too much chrome and ~4.8 px too little per row on a
                    // dashboard running padding 8 and scale 1.3, which cancel at
                    // three rows and diverge from there in both directions.
                    canvas = { enabled: false, grid: canvas.grid, presentation: canvas.presentation };
                }
            } else {
                return fail('Entweder "tab" oder "json" angeben.');
            }
            if (!widgets.length) {
                return text(`${where || 'Die Eingabe'} enthält keine Widgets.`);
            }
            const grid = canvas.grid;
            // Font scale and inner padding decide the height as much as the grid
            // does — they are read from the same layout/section the grid comes
            // from, so a wall-panel layout is measured as the wall panel.
            const presentation = canvas.presentation;
            const rows = widgets.map((w) =>
                measureWidget(w, { metrics: ctx.metrics, grid, presentation, items: a.items }),
            );
            const answer = [renderMeasure(rows, { grid, where, url, metrics: ctx.metrics, canvas, presentation })]
                .concat(lockedNote ? ['', lockedNote] : [])
                .join('\n');
            // If the browser has measured this very tab, say so — the estimate
            // above is a table, the report is the dashboard. Only the short form
            // here (what scrolls, where the two disagree); aura_rendered has the
            // full comparison.
            const live = measuredTabId ? (await readRenderReports(adapter))[measuredTabId] : null;
            if (!live) {
                return text(answer);
            }
            const est = new Map(rows.map((m) => [m.id, { px: m.requiredPx, cls: m.heightClass }]));
            // Same rule as aura_rendered — shared so the two cannot drift apart.
            // Comparing the rendered height against the requirement here is what
            // made this footnote fire for every card with reserve.
            const off = (live.widgets || []).filter(
                (w) => w.scrolls || !w.px || estimateVerdict(w, est.get(w.id) || null),
            );
            return text(
                [
                    answer,
                    '',
                    `Der Browser hat diesen Tab wirklich gezeichnet (${new Date(live.ts).toISOString().slice(11, 16)} ` +
                        `UTC, Fenster ${live.viewport.w}×${live.viewport.h}).` +
                        (off.length
                            ? ` Bei ${off.length} Widget(s) scrollt es, rendert nichts oder widerspricht das ` +
                              'Gezeichnete der Schätzung oben — aura_rendered zeigt beides nebeneinander.'
                            : ' Nichts scrollt, und nichts widerspricht den Schätzungen oben. Wo eine Kachel ' +
                              'größer ist als ihr Bedarf, ist das Reserve und kein Fehler.'),
                ].join('\n'),
            );
        }

        case 'aura_rendered': {
            const layouts = await readDashboard(adapter);
            let asked;
            let target = null;
            // A popup view: drawn only while somebody has it open, so it is always
            // measured by a probe (RenderProbe.tsx → PopupProbe), at its own width.
            let popup = null;
            if (a.tab) {
                // Same as aura_measure: the browser's measurements are pixels per
                // widget id, so a locked tab can be reported on without opening it.
                const found = await resolveTargetHost(adapter, layouts, a, 'tab', { geometry: true });
                if (found.error) {
                    return fail(found.error);
                }
                asked = found.label;
                if (found.kind === 'popup') {
                    popup = found.view;
                    target = { id: found.view.id, widgets: found.view.widgets || [] };
                } else {
                    target = found.tab;
                }
            }
            if (a.fill || popup) {
                a.probe = true;
            }
            if (a.probe && !target) {
                return fail('probe=true braucht "tab" — gemessen wird ein bestimmter Tab, nicht alle.');
            }
            // Have a browser render the tab off-screen and measure it there. The
            // alternative was "ask the user to open the tab", i.e. a human step in
            // the middle of a check the model is doing on its own.
            let probeNote = '';
            if (a.probe) {
                // Render at the device the tab is meant for. Reported from use: a
                // notebook at 1920 px answered "nothing cut off" for a tab built
                // for a 1280 px tablet where seven cards scrolled or clipped.
                // A popup sizes to its own designed width, not to the device's.
                let width = popup ? NaN : Number(a.width);
                if (!popup && !(width > 200)) {
                    const canvas = await readCanvas(adapter, hostOf(layouts, target.id));
                    width = canvas.enabled ? canvas.usableWidth : NaN;
                }
                const before = (await readRenderReports(adapter))[target.id];
                const since = await requestRenderProbe(adapter, target.id, width, {
                    fill: !!a.fill,
                    popup: !!popup,
                    dp: popup && typeof a.dp === 'string' ? a.dp : undefined,
                });
                const fresh = await waitForRenderReport(adapter, target.id, since, before);
                probeNote = fresh
                    ? ''
                    : 'Kein Browser hat auf die Messung geantwortet. Dafür muss das Dashboard mindestens ' +
                      'einmal offen sein (irgendein Tab genügt, nicht dieser) und die Version muss den ' +
                      'Probe-Render kennen. Unten steht daher die letzte vorhandene Messung — oder keine.';
            }
            const reports = await readRenderReports(adapter);
            let wanted = Object.keys(reports);
            if (target) {
                wanted = wanted.filter((id) => id === target.id);
            }
            if (!wanted.length) {
                return text(
                    [
                        asked
                            ? `Für ${asked} liegt keine Messung aus dem Browser vor.`
                            : 'Es liegt keine Messung aus dem Browser vor.',
                        probeNote ||
                            (asked
                                ? 'Mit probe=true wird dieser Tab jetzt gemessen: ein offenes Frontend zeichnet ' +
                                  'ihn unsichtbar und meldet die Höhen zurück — dafür muss das Dashboard ' +
                                  'irgendwo offen sein, auf welchem Tab ist gleichgültig.'
                                : 'Gemessen wird der Tab, der gerade offen ist — oder mit tab=… und probe=true ' +
                                  'ein beliebiger anderer, den ein offenes Frontend dann unsichtbar zeichnet.'),
                        'Der Editor meldet nichts: seine Vorschau ist schmaler als das Dashboard.',
                        'Bis dahin ist aura_measure die Auskunft.',
                    ].join('\n'),
                );
            }

            // The estimate to hold the measurement against: the same computation
            // aura_measure does, for the widgets as they are stored.
            const byId = new Map();
            const tabsById = new Map();
            // Popup views after the tabs: a popup measured by a probe is held against
            // its own widgets even where a copy on a tab carries the same id.
            const hosts = allTabs(layouts).concat(
                Object.keys(reports).some((id) => reports[id].popup) ? await readPopupViews(adapter) : [],
            );
            for (const tab of hosts) {
                tabsById.set(tab.id, tab);
                for (const w of tab.widgets || []) {
                    if (w && w.id) {
                        byId.set(w.id, { widget: w, tab });
                    }
                }
            }
            const list = [];
            for (const tabId of wanted) {
                const report = reports[tabId];
                const canvas = await readCanvas(adapter, hostOf(layouts, tabId));
                const estimates = {};
                for (const w of report.widgets || []) {
                    // The report's own host first: a widget copied between a tab and
                    // a popup keeps its id in both.
                    const own = ((tabsById.get(tabId) || {}).widgets || []).find((x) => x && x.id === w.id);
                    const hit = own ? { widget: own } : byId.get(w.id);
                    if (!hit) {
                        continue;
                    }
                    const m = measureWidget(hit.widget, {
                        metrics: ctx.metrics,
                        grid: canvas.grid,
                        presentation: canvas.presentation,
                    });
                    // The height class decides whether the estimate may be held
                    // against the measurement at all — [fills] has no requirement
                    // to miss.
                    estimates[w.id] = {
                        px: m.requiredPx,
                        cls: m.heightClass,
                        // Whether the rows on screen are a moment and not the configuration —
                        // the answer has to say "nichts abgeschnitten" only holds for now.
                        runtime: RUNTIME_HEIGHT_TYPES.has(w.type),
                        maxRows:
                            Number((hit.widget.options || {}).maxRows) > 0 ? Math.floor(hit.widget.options.maxRows) : 0,
                    };
                }
                // What the tab HAS, so the answer can name the widgets the browser
                // never reported instead of just being one line shorter.
                const configured = ((tabsById.get(tabId) || {}).widgets || [])
                    .filter((w) => w && w.id)
                    .map((w) => ({
                        id: w.id,
                        type: w.type,
                        rows: w.gridPos && w.gridPos.h,
                        fillTab: !!(w.options && w.options.fillTab),
                    }));
                list.push({ report, estimates, configured });
            }
            list.sort((x, y) => (y.report.ts || 0) - (x.report.ts || 0));
            return text(renderRendered(list, { metrics: ctx.metrics }) + (probeNote ? `\n\n${probeNote}` : ''));
        }

        case 'aura_validate': {
            const parsed = parseJson(a.json, 'Die Eingabe');
            if (parsed.error) {
                return fail(parsed.error);
            }
            // The tokens and what they are worth here: a canvas colour has to be
            // the value itself, so the finding can name it instead of sending the
            // caller to aura_theme. Plus the element tokens, which are defined
            // nowhere unless the user set one — a bare var(--light-on) in a
            // colour paints nothing at all.
            const vctx = await themeCtx(ctx);
            let note = 'Datenpunkte nicht geprüft.';
            if (a.checkDatapoints !== false) {
                vctx.knownDatapoints = await listStateIds(adapter);
                note = `${vctx.knownDatapoints.size} Datenpunkte gegengeprüft.`;
                // What the datapoints ARE, not just that they exist: a switch on a
                // read-only state and a slider on a state without min/max pass every
                // other check and then do nothing on the finished dashboard. Only the
                // ids the payload actually names are looked up.
                // The same shapes the validator accepts — a bare array included.
                // Extracting them differently here meant the datapoints of a
                // payload shape were quietly never looked up.
                const widgets = widgetListOf(parsed.value) ?? [parsed.value];
                const refs = new Set();
                for (const widget of widgets) {
                    // loose: the rows of a list carry their datapoint in `id`.
                    for (const ref of collectDatapointRefs(widget, schema, { loose: true })) {
                        refs.add(ref.id);
                    }
                }
                if (refs.size) {
                    const [meta, logging] = await Promise.all([
                        readStateMeta(adapter, refs),
                        readLoggingInstances(adapter),
                    ]);
                    vctx.datapointMeta = meta;
                    vctx.loggingInstances = logging;
                    note += ` ${meta.size} Objekt(e) gelesen.`;
                }
            }
            const layouts = await readDashboard(adapter);
            if (layouts.length) {
                // Nothing is written here, so no tab is named: the budget comes
                // from the tab the caller mentions, else from the global settings.
                Object.assign(vctx, await tabGridCtx(adapter, layouts, a.tab || {}));
            }
            const { errors, warnings } = validateAny(parsed.value, schema, vctx);
            const body = formatFindings(errors, warnings) || 'Keine Beanstandungen.';
            // What was checked, kept for the write that follows. The whole point
            // of "validate, then write" was costing the payload twice.
            const handoffNote = errors.length
                ? ''
                : `\n\nÜbergabe: validated="${keepValidated(a.json)}" — damit schreiben (aura_write_tab, ` +
                  'aura_add_widget, aura_create_tab, aura_write_popup, aura_write_group — nicht aura_update_widget, ' +
                  'dem den Patch direkt geben), dann muss der ' +
                  'Payload nicht ein zweites Mal übergeben werden. Gültig eine halbe Stunde.';
            const suffix =
                `\n\n${note}${vctx.columns ? ` Vorhandene Breite: ${vctx.columns} Spalten.` : ''}` +
                (vctx.canvas ? ` ${renderCanvas(vctx.canvas)}` : '') +
                handoffNote;
            return errors.length ? fail(body + suffix) : text(body + suffix);
        }

        case 'aura_add_widget':
        case 'aura_write_tab': {
            // Appending a single child to a group. Without this the only way in was
            // aura_write_group, which replaces the whole list — twelve tiles had to
            // be written back flawlessly to add a thirteenth.
            if (name === 'aura_add_widget' && (a.defId || a.widgetId)) {
                const defs = await readGroupDefs(adapter);
                const which = await resolveDefId(adapter, a, defs);
                if (which.error) {
                    return fail(which.error);
                }
                const parsed = parseJson(a.widget, 'widget');
                if (parsed.error) {
                    return fail(parsed.error);
                }
                const children = defs[which.defId] || [];
                const child = parsed.value;
                if (child && child.gridPos && !Number.isInteger(child.gridPos.y)) {
                    child.gridPos.y = nextFreeRow(children);
                }
                const nextChildren = children.concat([child]);
                // The group has its own grid, so no dashboard column bound here.
                const check = await validateWidgets(ctx, nextChildren, `Gruppe ${which.defId}`, {
                    strictIndices: [nextChildren.length - 1],
                    baselineWidgets: children,
                });
                if (check.errors.length) {
                    return fail(
                        `Nicht geschrieben — die Gruppe wäre fehlerhaft.\n\n` +
                            formatFindings(check.errors, check.warnings),
                    );
                }
                const backup = await writeBackup(adapter);
                await writeGroupDefs(adapter, { [which.defId]: nextChildren });
                return text(
                    [
                        `Widget "${child && child.id}" an Gruppe ${which.defId} angehängt ` +
                            `(${nextChildren.length} Kind(er)).`,
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                        ...(check.warnings.length ? ['', formatFindings([], check.warnings)] : []),
                    ].join('\n'),
                );
            }

            const layouts = await readDashboard(adapter);
            const found = await resolveTargetHost(adapter, layouts, a, 'tab');
            if (found.error) {
                return fail(found.error);
            }
            // Permanently out of bounds on a protected view, release or no release:
            // it replaces the tab as a whole, so everything it drops is content
            // that never appeared in the conversation.
            if (name === 'aura_write_tab' && found.tab && found.tab.pinLocked) {
                return fail(writeTabRefusal(found.label));
            }

            let widgets;
            let groupDefs = null;
            // Which widgets the caller is contributing: only those get the full
            // per-widget rules. See validateTab's strictIndices.
            let strictIndices = null;
            if (name === 'aura_add_widget') {
                const parsed = parseJson(a.widget, 'widget');
                if (parsed.error) {
                    return fail(parsed.error);
                }
                const w = parsed.value;
                // Place it below existing content unless the caller positioned it.
                if (w && w.gridPos && !Number.isInteger(w.gridPos.y)) {
                    w.gridPos.y = nextFreeRow(found.list);
                }
                widgets = found.list.concat([w]);
                strictIndices = [widgets.length - 1];
            } else {
                const list = readWidgetList(a.widgets, a.groupDefs);
                if (list.error) {
                    return fail(list.error);
                }
                widgets = list.widgets;
                groupDefs = list.groupDefs;
            }
            if (name === 'aura_add_widget' && a.groupDefs) {
                const parsed = parseJson(a.groupDefs, 'groupDefs');
                if (parsed.error) {
                    return fail(parsed.error);
                }
                groupDefs = Object.assign({}, groupDefs, parsed.value);
            }

            // Before the expensive validation: what is missing from the new list
            // would be gone after the write, and that needs the delete permission.
            // aura_add_widget appends, so only the replacing tool can lose anything
            // — its groupDefs can, though, whichever tool carried them.
            if (name === 'aura_write_tab') {
                const guard = removalGuard(ctx, found.list, widgets, found.label);
                if (guard) {
                    return fail(guard);
                }
            }
            const defsGuard = await groupDefsRemovalGuard(ctx, adapter, groupDefs);
            if (defsGuard) {
                return fail(defsGuard);
            }

            // Validate the resulting tab as a whole: overlaps and duplicate ids only
            // show up against the widgets that are already there. Through
            // validateWidgets, so the objects behind the datapoints are read here
            // too — an unlogged chart series is otherwise written without a word.
            const { errors, warnings } = await validateWidgets(ctx, widgets, found.label, {
                // A popup has its own grid, so the dashboard width does not apply.
                ...(found.kind === 'tab' ? await tabGridCtx(adapter, layouts, found.tab && found.tab.id) : {}),
                ...(strictIndices ? { strictIndices } : {}),
                // What is stored right now, so an overlap this write does not touch
                // is reported as the pre-existing one it is.
                baselineWidgets: found.list,
            });
            if (errors.length) {
                return fail(
                    `Nicht geschrieben — ${found.kind === 'popup' ? 'das Popup' : 'der Tab'} wäre fehlerhaft.` +
                        `\n\n${formatFindings(errors, warnings)}`,
                );
            }

            const backup = await writeBackup(adapter);
            await writeHost(adapter, found, widgets, groupDefs);
            const dropped = name === 'aura_write_tab' ? await pruneGroupDefs(adapter) : [];

            const lines = [
                `${found.label}: ${widgets.length} Widget(s) geschrieben.` + prunedNote(dropped, false),
                `Sicherung: ${adapter.namespace}.backups/${backup}`,
                ...(await writeCheckLines(adapter, found, widgets)),
                'Offene Editor-Fenster übernehmen die Änderung automatisch; ein Editor mit ungespeicherten ' +
                    'Änderungen kann sie jedoch beim nächsten Speichern überschreiben.',
            ];
            if (warnings.length) {
                lines.push('', formatFindings([], warnings));
            }
            return text(lines.join('\n'));
        }

        case 'aura_create_tab': {
            const layouts = await readDashboard(adapter);
            const where = findSection(layouts, a);
            if (where.error) {
                const all = allTabs(layouts).map((t) => `- ${t.layoutName} / ${t.sectionName}`);
                return fail(
                    layouts.length
                        ? `${where.error}\nVorhanden:\n${[...new Set(all)].join('\n')}`
                        : `${where.error} Es gibt noch kein Layout — mit aura_create_layout anfangen.`,
                );
            }
            if (typeof a.name !== 'string' || !a.name.trim()) {
                return fail('"name" fehlt.');
            }
            // A section PIN: the tab has to go into the vault, or it is a menu entry
            // with nothing behind it that the editor drops on its next save.
            const gate = sectionGate(adapter, where.section);
            if (gate && !gate.released) {
                return fail(lockedSectionRefusal(where, gate));
            }

            const list = readWidgetList(a.widgets, a.groupDefs);
            if (list.error) {
                return fail(list.error);
            }

            const check = await validateWidgets(
                ctx,
                list.widgets,
                a.name,
                // The tab does not exist yet, so its host is named directly — and it
                // is one tab more than the section has now, which can bring the tab
                // bar in and cost a row.
                await tabGridCtx(adapter, layouts, {
                    layout: where.layout,
                    section: where.section,
                    tabCount: ((where.section && where.section.tabs) || []).length + 1,
                }),
            );
            if (check.errors.length) {
                return fail(
                    `Nicht angelegt — der Tab wäre fehlerhaft.\n\n${formatFindings(check.errors, check.warnings)}`,
                );
            }

            const backup = await writeBackup(adapter);
            const next = insertTab(layouts, where.section.id, a.name.trim(), list.widgets);
            await writeDashboard(adapter, next.layouts, list.groupDefs);
            const inVault = gate
                ? ' — im PIN-Tresor, über MCP bearbeitbar (Freigabe des Bereichs). Im Frontend nach dem Entsperren sichtbar.'
                : '.';
            return text(
                [
                    `Tab „${next.tab.name}“ angelegt in ${where.layout.name} / ${where.section.name} ` +
                        `(slug "${next.tab.slug}", ${list.widgets.length} Widget(s))${inVault}`,
                    linkTabIds(where.layout.id, where.section.id, next.tab.id),
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                    ...(check.warnings.length ? ['', formatFindings([], check.warnings)] : []),
                ].join('\n'),
            );
        }

        case 'aura_create_layout': {
            if (typeof a.name !== 'string' || !a.name.trim()) {
                return fail('"name" fehlt.');
            }
            const layouts = await readDashboard(adapter);
            const backup = await writeBackup(adapter);
            const next = insertLayout(layouts, a.name.trim());
            await writeDashboard(adapter, next.layouts);
            return text(
                [
                    `Layout „${next.layout.name}“ angelegt (slug "${next.layout.slug}"), mit dem Bereich ` +
                        `„${next.section.name}“ und einem Tab „${next.section.tabs[0].name}“.`,
                    linkTabIds(next.layout.id, next.section.id, next.section.tabs[0].id),
                    `Erreichbar unter /#/view/${next.layout.slug}`,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                ].join('\n'),
            );
        }

        case 'aura_create_section': {
            if (typeof a.name !== 'string' || !a.name.trim()) {
                return fail('"name" fehlt.');
            }
            const layouts = await readDashboard(adapter);
            let target;
            if (a.layout) {
                const found = findLayout(layouts, a.layout);
                if (found.error) {
                    return fail(`${found.error}\nVorhanden:\n${layouts.map((l) => `- ${l.name}`).join('\n')}`);
                }
                target = found.layout;
            } else if (layouts.length === 1) {
                target = layouts[0];
            } else {
                return fail(
                    `Es gibt ${layouts.length} Layouts — mit "layout" angeben, in welches.\n` +
                        layouts.map((l) => `- ${l.name}`).join('\n'),
                );
            }

            const backup = await writeBackup(adapter);
            const next = insertSection(layouts, target.id, a.name.trim());
            await writeDashboard(adapter, next.layouts);
            return text(
                [
                    `Bereich „${next.section.name}“ in Layout „${target.name}“ angelegt ` +
                        `(slug "${next.section.slug}"), mit einem Tab „${next.section.tabs[0].name}“.`,
                    linkTabIds(target.id, next.section.id, next.section.tabs[0].id),
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                ].join('\n'),
            );
        }

        case 'aura_update_node': {
            const parsed = parseJson(a.patch, 'patch');
            if (parsed.error) {
                return fail(parsed.error);
            }
            if (!parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
                return fail('"patch" muss ein Objekt sein.');
            }
            const layouts = await readDashboard(adapter);
            const located = locateNode(layouts, a);
            if (located.error) {
                return fail(located.error);
            }
            const updated = updateNode(layouts, a.kind, located.id, parsed.value);
            if (updated.error) {
                return fail(updated.error);
            }
            const backup = await writeBackup(adapter);
            await writeDashboard(adapter, updated.layouts);
            return text(
                [
                    `${KIND_LABEL[a.kind]} „${located.name}“ geändert: ${Object.keys(parsed.value).join(', ')}.`,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                ].join('\n'),
            );
        }

        case 'aura_reorder': {
            if (!Array.isArray(a.order) || !a.order.length) {
                return fail('"order" muss die vollständige neue Reihenfolge enthalten.');
            }
            const layouts = await readDashboard(adapter);

            if (a.kind === 'layout') {
                const res = reorderNodes(layouts, a.order, 'Layouts');
                if (res.error) {
                    return fail(res.error);
                }
                const backup = await writeBackup(adapter);
                await writeDashboard(adapter, res.ordered);
                return text(
                    [
                        `Layouts neu sortiert: ${res.ordered.map((l) => l.name).join(' → ')}.`,
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                    ].join('\n'),
                );
            }

            if (a.kind === 'section') {
                const found = findLayout(layouts, a.layout || (layouts.length === 1 ? layouts[0].id : undefined));
                if (found.error) {
                    return fail(`${found.error}\nMit "layout" angeben, welches gemeint ist.`);
                }
                const res = reorderNodes(found.layout.sections || [], a.order, 'Bereiche');
                if (res.error) {
                    return fail(res.error);
                }
                const backup = await writeBackup(adapter);
                await writeDashboard(
                    adapter,
                    layouts.map((l) => (l.id === found.layout.id ? { ...l, sections: res.ordered } : l)),
                );
                return text(
                    [
                        `Bereiche in „${found.layout.name}“ neu sortiert: ${res.ordered.map((s) => s.name).join(' → ')}.`,
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                    ].join('\n'),
                );
            }

            if (a.kind !== 'tab') {
                return fail(unknownKind(a.kind, ['layout', 'section', 'tab']));
            }
            const where = findSection(layouts, { layout: a.layout, section: a.section });
            if (where.error) {
                return fail(where.error);
            }
            const res = reorderNodes(where.section.tabs || [], a.order, 'Tabs');
            if (res.error) {
                return fail(res.error);
            }
            const backup = await writeBackup(adapter);
            await writeDashboard(
                adapter,
                layouts.map((l) => ({
                    ...l,
                    sections: (l.sections || []).map((s) =>
                        s.id === where.section.id ? { ...s, tabs: res.ordered } : s,
                    ),
                })),
            );
            return text(
                [
                    `Tabs in „${where.layout.name} / ${where.section.name}“ neu sortiert: ` +
                        `${res.ordered.map((t) => t.name).join(' → ')}.`,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                ].join('\n'),
            );
        }

        case 'aura_copy_widget': {
            const layouts = await readDashboard(adapter);
            const source = await locateWidget(adapter, { widgetId: a.widgetId });
            if (source.error) {
                return fail(source.error);
            }
            const target = await resolveTargetHost(adapter, layouts, a, 'toTab');
            if (target.error) {
                return fail(target.error);
            }
            const move = a.mode === 'move';
            if (target.label === source.label) {
                return fail(`Das Widget liegt bereits in „${target.label}“.`);
            }

            const defs = await readGroupDefs(adapter);
            const original = source.list[source.index];
            const newDefs = {};
            const placed = move
                ? { ...original }
                : cloneWidget(original, defs, newDefs, Math.random().toString(36).slice(2, 6));
            placed.gridPos = { ...placed.gridPos, x: 0, y: nextFreeRow(target.list) };

            const nextTarget = target.list.concat([placed]);
            const check = await validateWidgets(ctx, nextTarget, target.label, {
                ...(target.kind === 'tab' ? await tabGridCtx(adapter, layouts, target.tab && target.tab.id) : {}),
                strictIndices: [nextTarget.length - 1],
                baselineWidgets: target.list,
            });
            if (check.errors.length) {
                return fail(
                    `Nicht ${move ? 'verschoben' : 'kopiert'}.\n\n${formatFindings(check.errors, check.warnings)}`,
                );
            }

            const backup = await writeBackup(adapter);
            if (move) {
                // Out of the source first: a move keeps the id, so writing the target
                // first would leave the same id in two places and the removal could
                // no longer tell them apart. Re-resolve in between, because the two
                // hosts may live in the same state.
                await writeHost(
                    adapter,
                    source,
                    source.list.filter((w) => w && w.id !== a.widgetId),
                );
                const fresh = await readDashboard(adapter);
                const again = await resolveTargetHost(adapter, fresh, a, 'toTab');
                if (again.error) {
                    return fail(again.error);
                }
                await writeHost(adapter, again, again.list.concat([placed]));
            } else {
                await writeHost(adapter, target, nextTarget, Object.keys(newDefs).length ? newDefs : null);
            }
            return text(
                [
                    `Widget "${a.widgetId}" ${move ? 'verschoben' : `kopiert als "${placed.id}"`} nach ` +
                        `${target.label}.` +
                        (Object.keys(newDefs).length
                            ? ' Die Gruppen-Kinder wurden mitkopiert und haben eigene Ids.'
                            : ''),
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                    ...(check.warnings.length ? ['', formatFindings([], check.warnings)] : []),
                ].join('\n'),
            );
        }

        case 'aura_presets': {
            const presets = await readPresets(adapter);
            if (!presets.length) {
                return text('Keine Widget-Vorlagen gespeichert.');
            }
            const rows = presets.map(
                (p) =>
                    `- ${p.name} (id ${p.id}) — ${p.widget && p.widget.type}` +
                    `${p.category ? `, ${p.category}` : ''}` +
                    `${p.groupDefs && Object.keys(p.groupDefs).length ? ', mit Gruppen-Kindern' : ''}`,
            );
            return text(`# Widget-Vorlagen (${presets.length})\n${rows.join('\n')}`);
        }

        case 'aura_insert_preset': {
            const presets = await readPresets(adapter);
            const found = findPreset(presets, a.preset);
            if (found.error) {
                return fail(`${found.error}\nVorhanden:\n${presets.map((p) => `- ${p.name} (${p.id})`).join('\n')}`);
            }
            const layouts = await readDashboard(adapter);
            let target;
            if (a.defId || a.widgetId) {
                // Into a group: same addressing aura_add_widget uses.
                const defs = await readGroupDefs(adapter);
                const which = await resolveDefId(adapter, a, defs);
                if (which.error) {
                    return fail(which.error);
                }
                target = {
                    kind: 'group',
                    layouts,
                    defs,
                    defId: which.defId,
                    list: defs[which.defId] || [],
                    label: `Gruppe ${which.defId}`,
                };
            } else {
                target = await resolveTargetHost(adapter, layouts, a, 'tab');
                if (target.error) {
                    return fail(target.error);
                }
            }

            // Fresh ids all the way down, or a second insert of the same preset
            // would share children with the first.
            const suffix = Math.random().toString(36).slice(2, 6);
            const newDefs = {};
            const widget = cloneWidget(found.preset.widget, found.preset.groupDefs || {}, newDefs, suffix);
            widget.id = `w-${Date.now()}-${suffix}`;
            if (typeof a.datapoint === 'string' && a.datapoint) {
                widget.datapoint = a.datapoint;
            }
            widget.gridPos = { ...widget.gridPos, x: 0, y: nextFreeRow(target.list) };

            const nextWidgets = target.list.concat([widget]);
            const check = await validateWidgets(ctx, nextWidgets, target.label, {
                ...(target.kind === 'tab' ? await tabGridCtx(adapter, layouts, target.tab && target.tab.id) : {}),
                strictIndices: [nextWidgets.length - 1],
                baselineWidgets: target.list,
            });
            if (check.errors.length) {
                return fail(`Nicht eingefügt.\n\n${formatFindings(check.errors, check.warnings)}`);
            }

            const backup = await writeBackup(adapter);
            await writeHost(adapter, target, nextWidgets, Object.keys(newDefs).length ? newDefs : null);
            return text(
                [
                    `Vorlage „${found.preset.name}“ als "${widget.id}" in ` + `${target.label} eingefügt.`,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                    ...(check.warnings.length ? ['', formatFindings([], check.warnings)] : []),
                ].join('\n'),
            );
        }

        case 'aura_save_preset': {
            if (typeof a.name !== 'string' || !a.name.trim()) {
                return fail('"name" fehlt.');
            }
            const found = await locateWidget(adapter, a);
            if (found.error) {
                return fail(found.error);
            }
            const defs = found.defs;
            const widget = found.list[found.index];
            const used = collectDefIds([widget], defs);
            const groupDefs = {};
            for (const id of used) {
                groupDefs[id] = defs[id];
            }

            const presets = await readPresets(adapter);
            const preset = {
                id: newId('preset'),
                name: a.name.trim(),
                widget: JSON.parse(JSON.stringify(widget)),
                createdAt: Date.now(),
            };
            if (a.icon) {
                preset.icon = a.icon;
            }
            if (used.size) {
                preset.groupDefs = groupDefs;
            }
            const backup = await writeBackup(adapter);
            await writePresets(adapter, presets.concat([preset]));
            return text(
                [
                    `Vorlage „${preset.name}“ aus Widget "${a.widgetId}" gespeichert` +
                        `${used.size ? ` (mit ${used.size} Gruppen-Definition(en))` : ''}.`,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                ].join('\n'),
            );
        }

        case 'aura_backups': {
            const names = await listBackups(adapter);
            if (!names.length) {
                return text('Noch keine Sicherungen — es wurde über den MCP noch nichts geändert.');
            }
            const rows = names.slice(0, 30).map((n) => {
                // mcp-2026-08-31T09-14-22-812Z.json.gz → readable again
                const t = backupTime(n);
                const stamp = Number.isFinite(t) ? new Date(t).toISOString().slice(0, 19).replace('T', ' ') : '?';
                return `- ${n}  (${stamp} UTC)`;
            });
            const { keep, days } = backupRetention(adapter);
            return text(
                `# Sicherungen (${names.length})\n${rows.join('\n')}` +
                    (names.length > 30 ? `\n… und ${names.length - 30} ältere` : '') +
                    `\nAufbewahrt werden die neuesten ${keep}${days > 0 ? `, höchstens ${days} Tage alt` : ''}; ` +
                    'Änderungen innerhalb einer Minute teilen sich eine Sicherung.',
            );
        }

        case 'aura_restore': {
            const res = await restoreBackup(adapter, a.backup);
            if (res.error) {
                const names = await listBackups(adapter);
                return fail(
                    `${res.error}\nVorhanden:\n${names
                        .slice(0, 10)
                        .map((n) => `- ${n}`)
                        .join('\n')}`,
                );
            }
            return text(
                [
                    `Sicherung "${a.backup}" zurückgespielt (${res.written.join(', ')}).`,
                    `Der Stand davor liegt als ${adapter.namespace}.backups/${res.safety}.`,
                    EDITOR_NOTE,
                ].join('\n'),
            );
        }

        case 'aura_rename': {
            const wantsSlug = typeof a.slug === 'string' && a.slug.trim() !== '';
            const hasName = typeof a.name === 'string' && a.name.trim() !== '';
            if (!hasName && !(wantsSlug && STRUCTURAL_KINDS.includes(a.kind))) {
                return fail('"name" fehlt.');
            }
            if (wantsSlug && !STRUCTURAL_KINDS.includes(a.kind)) {
                return fail('"slug" gibt es nur bei layout, section und tab.');
            }
            const name = hasName ? a.name.trim() : '';

            if (a.kind === 'popup') {
                const views = await readPopupViews(adapter);
                const found = findPopupView(views, a.target);
                if (found.error) {
                    return fail(`${found.error}\n${listPopups(views)}`);
                }
                const backup = await writeBackup(adapter);
                await writePopupViews(
                    adapter,
                    // A renamed built-in must be flagged too, or the rename is undone
                    // by ensureBuiltins() on the next frontend start.
                    views.map((v) => (v.id === found.view.id ? { ...v, name, userEdited: true } : v)),
                );
                return text(
                    [
                        `Popup „${found.view.name}“ heißt jetzt „${name}“.`,
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                    ].join('\n'),
                );
            }

            if (a.kind === 'preset') {
                const presets = await readPresets(adapter);
                const found = findPreset(presets, a.target);
                if (found.error) {
                    return fail(`${found.error}\n${listPresets(presets)}`);
                }
                const backup = await writeBackup(adapter);
                await writePresets(
                    adapter,
                    presets.map((x) => (x.id === found.preset.id ? { ...x, name } : x)),
                );
                return text(
                    [
                        `Vorlage „${found.preset.name}“ heißt jetzt „${name}“.`,
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    ].join('\n'),
                );
            }
            if (!STRUCTURAL_KINDS.includes(a.kind)) {
                return fail(unknownKind(a.kind, RENAME_KINDS));
            }

            const layouts = await readDashboard(adapter);
            const located = locateNode(layouts, a);
            if (located.error) {
                return fail(located.error);
            }
            let nextLayouts = layouts;
            if (name) {
                const renamed = renameNode(nextLayouts, a.kind, located.id, name);
                if (renamed.error) {
                    return fail(renamed.error);
                }
                nextLayouts = renamed.layouts;
            }
            let newSlug = null;
            if (wantsSlug) {
                const reslugged = reslugNode(nextLayouts, a.kind, located.id, a.slug.trim());
                if (reslugged.error) {
                    return fail(reslugged.error);
                }
                nextLayouts = reslugged.layouts;
                newSlug = reslugged.slug;
            }
            const backup = await writeBackup(adapter);
            await writeDashboard(adapter, nextLayouts);
            const slugLine =
                newSlug && newSlug !== located.slug
                    ? `Der slug ist jetzt "${newSlug}" (vorher "${located.slug}") — Lesezeichen, URLs und ` +
                      'navigate-Ziele mit dem alten slug führen nicht mehr hierher. link-tab-Sprünge gehen über ' +
                      'die Id und bleiben heil.'
                    : newSlug
                      ? `Der slug war schon "${newSlug}".`
                      : `Der slug bleibt "${located.slug}", damit Links und Navigations-Datenpunkte weiter ` +
                        'funktionieren (ändern: slug angeben).';
            return text(
                [
                    (name ? `${KIND_LABEL[a.kind]} „${located.name}“ heißt jetzt „${name}“. ` : '') + slugLine,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                ].join('\n'),
            );
        }

        case 'aura_delete': {
            if (a.kind === 'popup') {
                const views = await readPopupViews(adapter);
                const found = findPopupView(views, a.target);
                if (found.error) {
                    return fail(`${found.error}\n${listPopups(views)}`);
                }
                const backup = await writeBackup(adapter);
                await writePopupViews(
                    adapter,
                    views.filter((v) => v.id !== found.view.id),
                );
                return text(
                    [
                        `Popup „${found.view.name}“ gelöscht (${(found.view.widgets || []).length} Widget(s)).`,
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                    ].join('\n'),
                );
            }

            if (a.kind === 'widget') {
                const host = await locateWidget(adapter, { widgetId: a.target, defId: a.defId });
                if (host.error) {
                    return fail(host.error);
                }
                const backup = await writeBackup(adapter);
                await writeHost(
                    adapter,
                    host,
                    host.list.filter((w) => w && w.id !== a.target),
                );
                // A deleted group widget leaves its children behind otherwise.
                const dropped = await pruneGroupDefs(adapter);
                return text(
                    [
                        `Widget "${a.target}" aus ${host.label} gelöscht.` + prunedNote(dropped, true),
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                    ].join('\n'),
                );
            }

            if (a.kind === 'preset') {
                const presets = await readPresets(adapter);
                const found = findPreset(presets, a.target);
                if (found.error) {
                    return fail(`${found.error}\n${listPresets(presets)}`);
                }
                const backup = await writeBackup(adapter);
                await writePresets(
                    adapter,
                    presets.filter((x) => x.id !== found.preset.id),
                );
                return text(
                    [
                        `Vorlage „${found.preset.name}“ gelöscht.`,
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    ].join('\n'),
                );
            }
            if (!STRUCTURAL_KINDS.includes(a.kind)) {
                return fail(unknownKind(a.kind, DELETE_KINDS));
            }

            const layouts = await readDashboard(adapter);
            const located = locateNode(layouts, a);
            if (located.error) {
                return fail(located.error);
            }
            // PIN-protected content lives server-side, so a delete here would drop
            // views whose widgets nothing in this answer could name — and the vault
            // entry behind them with it. Refused rather than confirmed with a „mit 0
            // Widgets“ that was never true.
            if ((located.locked || []).length) {
                return fail(
                    `${KIND_LABEL[a.kind]} „${located.name}“ enthält PIN-geschützte Ansicht(en): ` +
                        `${located.locked.join('; ')}. Deren Inhalt liegt server-seitig im Tresor — hier ist ` +
                        'nicht zu sehen, was gelöscht würde. Im Editor löschen (Admin-Anmeldung), oder die PIN ' +
                        'vorher entfernen.',
                );
            }
            const removed = removeNode(layouts, a.kind, located.id);
            if (removed.error) {
                return fail(removed.error);
            }
            const backup = await writeBackup(adapter);
            await writeDashboard(adapter, removed.layouts);
            const dropped = await pruneGroupDefs(adapter);
            return text(
                [
                    `${KIND_LABEL[a.kind]} „${located.name}“ gelöscht — mit ${located.contains}.` +
                        prunedNote(dropped, true),
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                ].join('\n'),
            );
        }

        case 'aura_popups': {
            const views = await readPopupViews(adapter);
            if (!views.length) {
                return text('Keine Popup-Ansichten konfiguriert.');
            }
            const rows = views.map((v) => `- ${v.name} (id ${v.id}) — ${(v.widgets || []).length} Widget(s)`);
            return text(`# Popups (${views.length})\n${rows.join('\n')}`);
        }

        case 'aura_popup': {
            const views = await readPopupViews(adapter);
            const found = findPopupView(views, a.view);
            if (found.error) {
                return fail(`${found.error}\n${listPopups(views)}`);
            }
            const payload = { name: found.view.name, id: found.view.id, widgets: found.view.widgets || [] };
            const defs = await withGroupDefs(adapter, payload.widgets);
            if (defs) {
                payload.groupDefs = defs;
            }
            const slimPopup = slimPayload(payload, a);
            return text(
                `Popup „${found.view.name}“\n${fence(slimPopup.value)}` +
                    (slimPopup.note ? `\n\n${slimPopup.note}` : ''),
            );
        }

        case 'aura_write_popup': {
            const list = readWidgetList(a.widgets, a.groupDefs, true);
            if (list.error) {
                return fail(list.error);
            }
            const views = await readPopupViews(adapter);
            let target = null;
            if (!a.create) {
                const found = findPopupView(views, a.view);
                if (found.error) {
                    return fail(`${found.error}\n${listPopups(views)}\nZum Anlegen create:true mitgeben.`);
                }
                target = found.view;
            }
            if (a.create && views.some((v) => (v.name || '').toLowerCase() === String(a.view || '').toLowerCase())) {
                // Two views of one name make every later lookup by name ambiguous,
                // and the first one found would silently win from then on.
                return fail(
                    `Es gibt schon eine Ansicht „${a.view}“. Einen anderen Namen wählen, oder ohne create:true ` +
                        'die vorhandene überschreiben.',
                );
            }

            if (target) {
                const guard = removalGuard(ctx, target.widgets, list.widgets, `Popup „${target.name}“`);
                if (guard) {
                    return fail(guard);
                }
            }
            const popupDefsGuard = await groupDefsRemovalGuard(ctx, adapter, list.groupDefs);
            if (popupDefsGuard) {
                return fail(popupDefsGuard);
            }

            // A popup has its own grid, so the dashboard's column bound does not apply.
            const check = await validateWidgets(ctx, list.widgets, a.view, {
                baselineWidgets: (target && target.widgets) || [],
            });
            if (check.errors.length) {
                return fail(
                    `Nicht geschrieben — das Popup wäre fehlerhaft.\n\n${formatFindings(check.errors, check.warnings)}`,
                );
            }

            const backup = await writeBackup(adapter);
            const name = target ? target.name : String(a.view);
            const nextViews = target
                ? // Editing a built-in must flag it, or ensureBuiltins() discards the
                  // change on the next frontend start. The flag is meaningless on a
                  // custom view, so setting it unconditionally is safe.
                  views.map((v) => (v.id === target.id ? { ...v, widgets: list.widgets, userEdited: true } : v))
                : views.concat([{ id: newId('view'), name, widgets: list.widgets, createdAt: Date.now() }]);
            if (list.groupDefs) {
                await writeGroupDefs(adapter, list.groupDefs);
            }
            await writePopupViews(adapter, nextViews);
            return text(
                [
                    `Popup „${name}“ ${target ? 'geschrieben' : 'angelegt'}: ${list.widgets.length} Widget(s).`,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    ...(target ? await writeCheckLines(adapter, { kind: 'popup', view: target }, list.widgets) : []),
                    EDITOR_NOTE,
                    ...(check.warnings.length ? ['', formatFindings([], check.warnings)] : []),
                ].join('\n'),
            );
        }

        case 'aura_update_widget': {
            const parsed = parseJson(a.patch, 'patch');
            if (parsed.error) {
                return fail(parsed.error);
            }
            if (!parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
                return fail('"patch" muss ein Objekt sein.');
            }

            const host = await locateWidget(adapter, a);
            if (host.error) {
                return fail(host.error);
            }
            const list = host.list;
            const index = host.index;
            const before = list[index];

            // replace:true means "this object, whole". Demanding the id back was a
            // trap: a patch that left it out got "Die id darf sich nicht aendern
            // (w-1 -> undefined)" and no hint that it had to be carried along.
            const after = a.replace
                ? Object.assign({ id: before.id }, parsed.value)
                : mergeWidget(before, parsed.value);
            // Renaming it silently would orphan every reference to it.
            if (after.id !== before.id) {
                return fail(`Die id darf sich nicht ändern ("${before.id}" → "${after.id}").`);
            }
            const nextList = list.map((w, i) => (i === index ? after : w));

            // Only the changed widget gets the full rules; its neighbours are not
            // the caller's doing. Overlaps still count across the whole list.
            const { errors, warnings } = await validateWidgets(ctx, nextList, host.label, {
                strictIndices: [index],
                baselineWidgets: list,
                // Tabs share the dashboard grid; groups and popups have their own.
                ...(host.kind === 'tab' ? await tabGridCtx(adapter, host.layouts, host.tab && host.tab.id) : {}),
            });
            if (errors.length) {
                return fail(`Nicht geändert.\n\n${formatFindings(errors, warnings)}`);
            }

            const backup = await writeBackup(adapter);
            await writeHost(adapter, host, nextList);
            const changed = Object.keys(parsed.value).join(', ');
            return text(
                [
                    `Widget "${a.widgetId}" in ${host.label} geändert (${a.replace ? 'ersetzt' : `Felder: ${changed}`}).`,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    ...(await writeCheckLines(adapter, host, nextList)),
                    EDITOR_NOTE,
                    ...(warnings.length ? ['', formatFindings([], warnings)] : []),
                ].join('\n'),
            );
        }

        case 'aura_update_widgets': {
            const parsed = parseJson(a.patches, 'patches');
            if (parsed.error) {
                return fail(parsed.error);
            }
            const entries = parsed.value;
            if (!Array.isArray(entries) || !entries.length) {
                return fail('"patches" muss ein nicht-leeres JSON-Array sein.');
            }

            // ONE read for the whole batch. Everything below works on this object
            // graph, so the second patch sees what the first one did — the reason
            // the batch exists: a stack of single writes is validated against a
            // dashboard in which the earlier moves have NOT happened yet, and an
            // intermediate overlap gets refused even when the end state is clean.
            const model = await loadModel(adapter);
            const seen = new Set();
            const hosts = new Map();
            const changes = [];

            for (const [i, entry] of entries.entries()) {
                const at = `patches[${i}]`;
                if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
                    return fail(`${at}: kein Objekt.`);
                }
                const widgetId = entry.widgetId;
                if (typeof widgetId !== 'string' || !widgetId) {
                    return fail(`${at}: "widgetId" fehlt.`);
                }
                // Two patches for one widget would make the outcome depend on the
                // order inside the array — and the second one is merged onto the
                // first, which is never what was meant. Say so instead.
                if (seen.has(widgetId)) {
                    return fail(`${at}: "${widgetId}" kommt zweimal vor — die Änderungen in einen Patch legen.`);
                }
                seen.add(widgetId);
                // The patch may arrive as an object (the normal case) or, from a
                // client that stringifies everything, as JSON in a string.
                let patch = entry.patch;
                if (typeof patch === 'string') {
                    const inner = parseJson(patch, `${at}.patch`);
                    if (inner.error) {
                        return fail(inner.error);
                    }
                    patch = inner.value;
                }
                if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
                    return fail(`${at}: "patch" muss ein Objekt sein.`);
                }

                const host = await locateWidget(adapter, { widgetId, defId: entry.defId }, model);
                if (host.error) {
                    return fail(`${at}: ${host.error}`);
                }
                const before = host.list[host.index];
                const after = entry.replace ? Object.assign({ id: before.id }, patch) : mergeWidget(before, patch);
                if (after.id !== before.id) {
                    return fail(`${at}: Die id darf sich nicht ändern ("${before.id}" → "${after.id}").`);
                }
                const key =
                    host.kind === 'tab'
                        ? `tab:${host.tab.id}`
                        : host.kind === 'popup'
                          ? `popup:${host.view.id}`
                          : `group:${host.defId}`;
                if (!hosts.has(key)) {
                    // The list as it stood BEFORE this batch, snapshotted BEFORE the
                    // first patch lands in it. mergeWidget returns a new object, so
                    // a shallow copy is enough — but taken one line later it already
                    // holds the change, every overlap the batch creates then looks
                    // pre-existing, and validate.js waves it through as a warning.
                    hosts.set(key, { host, indices: [], baseline: [...host.list] });
                }
                // In place, so every later lookup in this batch sees it.
                host.list[host.index] = after;
                hosts.get(key).indices.push(host.index);
                changes.push(
                    `- ${widgetId} in ${host.label}: ${entry.replace ? 'ersetzt' : Object.keys(patch).join(', ')}`,
                );
            }

            // Validated per host, on the END state — the whole point. Only the
            // widgets this batch touched get the full rules; their neighbours are
            // not the caller's doing, but overlaps still count across the list.
            const errors = [];
            const warnings = [];
            for (const { host, indices, baseline } of hosts.values()) {
                const res = await validateWidgets(ctx, host.list, host.label, {
                    strictIndices: indices,
                    baselineWidgets: baseline,
                    ...(host.kind === 'tab' ? await tabGridCtx(adapter, model.layouts, host.tab && host.tab.id) : {}),
                });
                errors.push(...res.errors);
                warnings.push(...res.warnings);
            }
            if (errors.length) {
                return fail(`Nichts geändert.\n\n${formatFindings(errors, warnings)}`);
            }
            if (a.dryRun) {
                return text(
                    [
                        `${changes.length} Widget(s) würden geändert (dryRun, nichts geschrieben):`,
                        ...changes,
                        ...(warnings.length ? ['', formatFindings([], warnings)] : []),
                    ].join('\n'),
                );
            }

            // One backup for the batch, then one write per store that was touched
            // — the widget arrays were changed in place, so the whole model goes
            // back as it stands.
            const backup = await writeBackup(adapter);
            const kinds = new Set([...hosts.values()].map(({ host }) => host.kind));
            if (kinds.has('tab')) {
                await writeDashboard(adapter, model.layouts, null);
            }
            if (kinds.has('popup')) {
                await writePopupViews(adapter, model.views);
            }
            if (kinds.has('group')) {
                const touched = {};
                for (const { host } of hosts.values()) {
                    if (host.kind === 'group') {
                        touched[host.defId] = host.list;
                    }
                }
                await writeGroupDefs(adapter, touched);
            }

            const checks = [];
            for (const { host } of hosts.values()) {
                checks.push(...(await writeCheckLines(adapter, host, host.list)));
            }
            return text(
                [
                    `${changes.length} Widget(s) in ${hosts.size} Ziel(en) geändert — eine Prüfung, eine ` +
                        'Sicherung, ein Schreibvorgang.',
                    ...changes,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    ...checks,
                    EDITOR_NOTE,
                    ...(warnings.length ? ['', formatFindings([], warnings)] : []),
                ].join('\n'),
            );
        }

        case 'aura_compact': {
            /** @type {any} */
            let host;
            if (a.defId) {
                const defs = await readGroupDefs(adapter);
                const which = await resolveDefId(adapter, a, defs);
                if (which.error) {
                    return fail(which.error);
                }
                host = {
                    kind: 'group',
                    defId: which.defId,
                    list: defs[which.defId] || [],
                    label: `Gruppe ${which.defId}`,
                };
            } else if (a.tab) {
                const layouts = await readDashboard(adapter);
                const found = await resolveTargetHost(adapter, layouts, a, 'tab');
                if (found.error) {
                    return fail(found.error);
                }
                host = found;
            } else {
                return fail('Entweder "tab" oder "defId" angeben.');
            }

            const list = host.list;
            // A widget without a complete gridPos cannot be placed, so it stays
            // where it is and is named — silently dropping it out of the packing
            // would move everything else past it.
            const placeable = list.filter(
                (w) => w && w.gridPos && ['x', 'y', 'w', 'h'].every((k) => Number.isInteger(w.gridPos[k])),
            );
            const skipped = list.length - placeable.length;
            if (!placeable.length) {
                return text(`${host.label}: nichts zu verschieben (kein Widget mit vollständigem gridPos).`);
            }

            // The y-values are mapped back onto the ORIGINAL order: verticalCompact
            // sorts its output, and re-ordering the stored array would churn a diff
            // that has nothing to do with the positions.
            const packedY = new Map();
            for (const w of verticalCompact(placeable)) {
                packedY.set(w.id, w.gridPos.y);
            }
            const moves = [];
            const nextList = list.map((w) => {
                if (!w || !packedY.has(w.id) || packedY.get(w.id) === w.gridPos.y) {
                    return w;
                }
                moves.push(`${w.id}: y ${w.gridPos.y} → ${packedY.get(w.id)}`);
                return { ...w, gridPos: { ...w.gridPos, y: packedY.get(w.id) } };
            });

            const tail = skipped ? [`${skipped} Widget(s) ohne vollständiges gridPos bleiben unverändert.`] : [];
            if (!moves.length) {
                return text([`${host.label}: schon kompakt, keine Änderung.`, ...tail].join('\n'));
            }
            if (a.dryRun) {
                return text(
                    [
                        `${host.label}: ${moves.length} Widget(s) würden verschoben (nur y).`,
                        ...moves.map((m) => `- ${m}`),
                        ...tail,
                        'Ohne dryRun schreiben.',
                    ].join('\n'),
                );
            }

            const backup = await writeBackup(adapter);
            if (host.kind === 'group') {
                await writeGroupDefs(adapter, { [host.defId]: nextList });
            } else {
                await writeHost(adapter, host, nextList);
            }
            return text(
                [
                    `${host.label}: ${moves.length} Widget(s) verschoben (nur y).`,
                    ...moves.map((m) => `- ${m}`),
                    ...tail,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    ...(await writeCheckLines(adapter, host, nextList)),
                    EDITOR_NOTE,
                ].join('\n'),
            );
        }

        case 'aura_group': {
            const defs = await readGroupDefs(adapter);
            const which = await resolveDefId(adapter, a, defs);
            if (which.error) {
                return fail(which.error);
            }
            const children = defs[which.defId];
            const slimGroup = slimPayload(children, a);
            return text(
                `Gruppe ${which.defId} — ${children.length} Kind(er)\n${fence(slimGroup.value)}` +
                    (slimGroup.note ? `\n\n${slimGroup.note}` : ''),
            );
        }

        case 'aura_write_group': {
            const list = readWidgetList(a.widgets, null, true);
            if (list.error) {
                return fail(list.error);
            }
            const defs = await readGroupDefs(adapter);
            const which = await resolveDefId(adapter, a, defs);
            if (which.error) {
                return fail(which.error);
            }
            const defId = which.defId;

            const guard = removalGuard(ctx, defs[defId], list.widgets, `Gruppe ${defId}`);
            if (guard) {
                return fail(guard);
            }

            // Children sit in the group's own grid, not the dashboard's.
            const check = await validateWidgets(ctx, list.widgets, `Gruppe ${defId}`, {
                baselineWidgets: defs[defId],
            });
            if (check.errors.length) {
                return fail(
                    `Nicht geschrieben — die Gruppe wäre fehlerhaft.\n\n${formatFindings(check.errors, check.warnings)}`,
                );
            }

            const backup = await writeBackup(adapter);
            await writeGroupDefs(adapter, { [defId]: list.widgets });
            return text(
                [
                    `Gruppe ${defId}: ${list.widgets.length} Kind(er) geschrieben.`,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    ...(await writeCheckLines(adapter, { kind: 'group', defId }, list.widgets)),
                    EDITOR_NOTE,
                    ...(check.warnings.length ? ['', formatFindings([], check.warnings)] : []),
                ].join('\n'),
            );
        }

        case 'aura_web_components': {
            const frontend = await readFrontendConfig(adapter);
            const grid = await readGrid(adapter);
            const padding = Number.isFinite(frontend.widgetPadding) ? frontend.widgetPadding : 16;
            try {
                return text(await listWebComponents(adapter, { ...grid, padding }, a));
            } catch (e) {
                return fail(`Web-Komponenten nicht lesbar: ${e && e.message ? e.message : e}`);
            }
        }

        case 'aura_icons': {
            let index = adapterIconIndex.get(adapter);
            if (!index) {
                index = createAdapterIcons({ source: ioBrokerIconSource(adapter), log: adapter.log });
                adapterIconIndex.set(adapter, index);
            }
            const sets = await index.sets();
            if (!sets.some((x) => x.count > 0)) {
                return text(
                    'Kein ioBroker-Icon-Adapter installiert (common.type "visualization-icons") und keine eigenen ' +
                        'Icons hochgeladen (Icon-Auswahl → Quelle "Eigene Icons"). ' +
                        'Iconify-IDs wie "mdi:garage" funktionieren immer.',
                );
            }
            const query = typeof a.query === 'string' ? a.query.trim().toLowerCase() : '';
            const only = typeof a.set === 'string' ? a.set.trim() : '';
            if (only && !sets.some((x) => x.id === only)) {
                return fail(
                    `Icon-Adapter "${only}" ist nicht installiert. Installiert: ${sets.map((x) => x.id).join(', ')}.`,
                );
            }
            const kind = (x) =>
                x.custom
                    ? 'vom Nutzer hochgeladen, SVG nimmt Icon-Farbe außer bunten (#original), PNG eigene Farben'
                    : x.raster
                      ? 'PNG, eigene Farben (#tint färbt ein)'
                      : x.multicolor
                        ? 'SVG, bunt (#original)'
                        : 'SVG, nimmt Icon-Farbe';
            if (!query && !only) {
                const lines = sets.map(
                    (x) =>
                        `- ${x.id} — ${x.title}, ${x.count} Icons, ${kind(x)}${x.license ? `, Lizenz ${x.license}` : ''}` +
                        (x.folders.length
                            ? `\n  Ordner: ${x.folders.map((f) => (x.folderLabels && x.folderLabels[f] ? `${f} (${x.folderLabels[f]})` : f)).join(', ')}`
                            : ''),
                );
                return text(
                    `Installierte Icon-Adapter:\n${lines.join('\n')}\n\nMit query nach Dateinamen bzw. Icon-Namen suchen.`,
                );
            }
            const limit = Math.min(500, Math.max(1, Number(a.limit) || 60));
            const out = [];
            let total = 0;
            for (const x of sets) {
                if (only && x.id !== only) continue;
                const files = (await index.files(x.id)) || [];
                // vis-2 pack icons carry a name and keywords — a query matches those too.
                const titles = await index.titles(x.id);
                // The own icons decide per file whether an SVG keeps its colours.
                const keep = x.custom ? new Set(await index.colored(x.id)) : null;
                for (const f of files) {
                    const title = titles[f] || '';
                    if (query && !f.toLowerCase().includes(query) && !title.toLowerCase().includes(query)) continue;
                    total++;
                    if (out.length < limit) {
                        const coloured = keep ? keep.has(f) : x.multicolor;
                        const id = `iob:${x.id}/${f}${coloured && f.toLowerCase().endsWith('.svg') ? '#original' : ''}`;
                        out.push(title ? `${id} — ${title}` : id);
                    }
                }
            }
            if (!out.length) return text(`Keine Icon-Datei${query ? ` mit "${query}"` : ''} gefunden.`);
            return text(
                `${total} Treffer${total > out.length ? `, die ersten ${out.length}` : ''}:\n${out.join('\n')}`,
            );
        }
        case 'aura_replace_datapoint': {
            const mode = a.mode === 'prefix' ? 'prefix' : 'exact';
            const query = shared.normalizeQuery({ from: String(a.from || ''), to: String(a.to || ''), mode });
            if (!query) {
                return fail('"from" und "to" angeben, beide verschieden.');
            }
            const scope =
                typeof a.layoutId === 'string' && a.layoutId
                    ? { layoutId: a.layoutId, ...(typeof a.tabId === 'string' && a.tabId ? { tabId: a.tabId } : {}) }
                    : undefined;
            const model = await loadModel(adapter);
            const trees = { layouts: model.layouts, defs: model.defs, views: model.views };
            const hits = shared.findDpHits(trees, query, scope);
            if (!hits.length) {
                return text(`Kein Widget verwendet ${query.from}${mode === 'prefix' ? ' (oder etwas darunter)' : ''}.`);
            }

            // Which of the new ids ioBroker does not know (yet) — reported, never refused:
            // the user may be about to create the alias.
            const newIds = [...new Set(hits.flatMap((h) => h.newIds))];
            const missing = new Set();
            await Promise.all(
                newIds.map(async (id) => {
                    const obj = await adapter.getForeignObjectAsync(id).catch(() => null);
                    if (!obj) {
                        missing.add(id);
                    }
                }),
            );
            const lines = hits.map((h) => {
                const change = h.kind === 'text' ? 'Bindung im Text' : `${h.before} → ${h.after}`;
                const warn = h.newIds.some((id) => missing.has(id)) ? ' ⚠ Ziel existiert nicht' : '';
                return `- ${h.widgetId} (${h.widgetType}) — ${h.location} · ${h.field}: ${change}${warn}`;
            });
            const missingNote = missing.size
                ? [``, `${missing.size} neue Id(s) gibt es in ioBroker nicht: ${[...missing].slice(0, 10).join(', ')}`]
                : [];
            if (a.dryRun) {
                return text(
                    [
                        `${hits.length} Fundstelle(n) würden ersetzt (dryRun, nichts geschrieben):`,
                        ...lines,
                        ...missingNote,
                    ].join('\n'),
                );
            }

            const res = shared.applyDpHits(trees, hits);
            const backup = await writeBackup(adapter);
            const stores = new Set(hits.map((h) => h.addr.store));
            if (stores.has('dashboard')) {
                await writeDashboard(adapter, res.trees.layouts, null);
            }
            if (stores.has('popups')) {
                await writePopupViews(adapter, res.trees.views);
            }
            if (stores.has('groupDefs')) {
                const touched = {};
                for (const h of hits) {
                    if (h.addr.store === 'groupDefs') {
                        touched[h.addr.defId] = res.trees.defs[h.addr.defId];
                    }
                }
                await writeGroupDefs(adapter, touched);
            }

            // Timer / countdown: the adapter schedules from <stateBaseId>.config, which the
            // widget only republishes while it is rendered — bring it along here.
            const lists = [
                ...res.trees.layouts.flatMap((l) => l.sections.flatMap((s) => s.tabs.map((t) => t.widgets))),
                ...Object.values(res.trees.defs),
                ...res.trees.views.map((v) => v.widgets),
            ];
            let schedules = 0;
            for (const widgetId of new Set(hits.map((h) => h.widgetId))) {
                const w = lists.flat().find((x) => x && x.id === widgetId);
                const base = w && w.options && w.options.stateBaseId;
                if (typeof base !== 'string' || !base) {
                    continue;
                }
                const st = await adapter.getForeignStateAsync(`${base}.config`).catch(() => null);
                if (!st || typeof st.val !== 'string' || !st.val) {
                    continue;
                }
                let parsed;
                try {
                    parsed = JSON.parse(st.val);
                } catch {
                    continue;
                }
                const next = shared.remapPublished(parsed, [query], shared.widgetStrings(w));
                if (next !== parsed) {
                    await adapter.setForeignStateAsync(`${base}.config`, JSON.stringify(next), false);
                    schedules++;
                }
            }

            return text(
                [
                    `${res.applied} Fundstelle(n) ersetzt (${query.from} → ${query.to}, ${mode}).`,
                    ...lines,
                    ...(schedules ? [`${schedules} Zeitplan/Zeitpläne im Adapter nachgezogen.`] : []),
                    ...missingNote,
                    `Sicherung: ${adapter.namespace}.backups/${backup}`,
                    EDITOR_NOTE,
                ].join('\n'),
            );
        }

        case 'aura_find': {
            const needles = {
                datapoint: typeof a.datapoint === 'string' ? a.datapoint.trim().toLowerCase() : '',
                type: typeof a.type === 'string' ? a.type.trim().toLowerCase() : '',
                title: typeof a.title === 'string' ? a.title.trim().toLowerCase() : '',
            };
            if (!needles.datapoint && !needles.type && !needles.title) {
                return fail('Mindestens eines von "datapoint", "type" oder "title" angeben.');
            }
            const layouts = await readDashboard(adapter);
            const defs = await readGroupDefs(adapter);
            const views = await readPopupViews(adapter);
            const hits = [];

            const scan = (widget, where) => {
                if (!widget || typeof widget !== 'object') {
                    return;
                }
                const type = String(widget.type || '').toLowerCase();
                const title = String(widget.title || '').toLowerCase();
                const dp = String(widget.datapoint || '').toLowerCase();
                if (needles.type && type !== needles.type) {
                    return;
                }
                if (needles.title && !title.includes(needles.title)) {
                    return;
                }
                let via = '';
                if (needles.datapoint) {
                    if (dp.includes(needles.datapoint)) {
                        via = 'datapoint';
                    } else {
                        // A datapoint is just as often in an option (statusDp,
                        // powerDp, rows[].dp …) — a search that only looked at
                        // widget.datapoint would report "not used" for half of them.
                        via = findInOptions(widget.options, needles.datapoint, 'options');
                        if (!via) {
                            return;
                        }
                    }
                }
                hits.push(
                    `- ${widget.id} (${widget.type}) „${widget.title || ''}“ — ${where}` +
                        (via && via !== 'datapoint' ? ` · Treffer in ${via}` : '') +
                        (widget.datapoint ? ` · ${widget.datapoint}` : ''),
                );
            };

            for (const tab of allTabs(layouts)) {
                for (const w of tab.widgets || []) {
                    scan(w, `${tab.layoutName} / ${tab.sectionName} / ${tab.name}`);
                }
            }
            for (const [defId, children] of Object.entries(defs)) {
                for (const w of children || []) {
                    scan(w, `Gruppe ${defId}`);
                }
            }
            for (const view of views) {
                for (const w of view.widgets || []) {
                    scan(w, `Popup „${view.name}“`);
                }
            }

            if (!hits.length) {
                return text('Keine Treffer.');
            }
            const limit = Number.isInteger(a.limit) && a.limit > 0 ? a.limit : 100;
            const shown = hits.slice(0, limit);
            return text(
                `# ${hits.length} Treffer\n${shown.join('\n')}` +
                    (hits.length > shown.length ? `\n… ${hits.length - shown.length} weitere` : ''),
            );
        }

        case 'aura_copy_node': {
            const move = a.mode === 'move';
            const layouts = await readDashboard(adapter);
            const defs = await readGroupDefs(adapter);
            const suffix = Math.random().toString(36).slice(2, 6);
            const newDefs = {};

            if (a.kind === 'tab') {
                const source = findTab(layouts, { tab: a.target, layout: a.fromLayout, section: a.fromSection });
                if (source.error) {
                    const names = allTabs(layouts).map((t) => `- ${t.layoutName}/${t.sectionName}/${t.name}`);
                    return fail(`${source.error}\nVorhanden:\n${names.join('\n')}`);
                }
                // A locked tab is an empty stub here: copying it would produce an
                // empty tab that looks like a copy, moving it would strand the
                // vault entry (keyed by section id) on the section left behind.
                if (source.tab.pinLocked) {
                    return fail(
                        pinLockedRefusal(`${source.tab.layoutName} / ${source.tab.sectionName} / ${source.tab.name}`, {
                            scope: source.tab.pinScope,
                        }),
                    );
                }
                const dest = findSection(layouts, { layout: a.toLayout, section: a.toSection });
                if (dest.error) {
                    return fail(`${dest.error}\nZiel mit "toLayout" und "toSection" angeben.`);
                }
                const destGate = sectionGate(adapter, dest.section);
                if (destGate && !destGate.released) {
                    return fail(lockedSectionRefusal(dest, destGate));
                }
                // Nur fuers Verschieben sinnlos — ein Duplikat im selben Bereich ist
                // der haeufigste Kopierwunsch ueberhaupt.
                if (move && dest.section.id === source.tab.sectionId) {
                    return fail(`Der Tab liegt bereits in „${dest.layout.name} / ${dest.section.name}“.`);
                }
                const node = tabNode(layouts, source.tab.id);

                const taken = (dest.section.tabs || []).map((t) => t.slug);
                const backup = await writeBackup(adapter);
                let next;
                let label;
                if (move) {
                    next = attachTab(detachTab(layouts, node.id), dest.section.id, {
                        ...node,
                        slug: uniqueSlug(node.slug, taken),
                    });
                    next = refillEmptySections(next);
                    label = `Tab „${source.tab.name}“ verschoben nach`;
                } else {
                    const copy = cloneTab(node, defs, newDefs, suffix, taken, a.name || `${node.name} Kopie`);
                    next = attachTab(layouts, dest.section.id, copy);
                    label = `Tab „${source.tab.name}“ kopiert als „${copy.name}“ nach`;
                }
                await writeDashboard(adapter, next, Object.keys(newDefs).length ? newDefs : null);
                return text(
                    [
                        `${label} ${dest.layout.name} / ${dest.section.name}.` +
                            (Object.keys(newDefs).length ? ' Gruppen-Kinder wurden mitkopiert.' : ''),
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                    ].join('\n'),
                );
            }

            if (a.kind === 'section') {
                const source = findSection(layouts, { section: a.target, layout: a.fromLayout });
                if (source.error) {
                    return fail(source.error);
                }
                const srcLocked = allTabs([{ ...source.layout, sections: [source.section] }]).filter(
                    (t) => t.pinLocked,
                );
                if (srcLocked.length) {
                    return fail(
                        `„${source.section.name}“ enthält PIN-geschützte Ansicht(en): ` +
                            `${srcLocked.map((t) => t.name).join('; ')}. Hier stehen davon nur leere ` +
                            'Platzhalter — die Kopie wäre leer, und ein Verschieben würde den Tresor-Eintrag ' +
                            'zurücklassen. Im Editor kopieren (Admin-Anmeldung), oder die PIN vorher entfernen.',
                    );
                }
                const dest = findLayout(layouts, a.toLayout);
                if (dest.error) {
                    return fail(`${dest.error}\nZiel-Layout mit "toLayout" angeben.`);
                }
                if (move && dest.layout.id === source.layout.id) {
                    return fail(`Der Bereich liegt bereits in „${dest.layout.name}“.`);
                }
                if (move && (source.layout.sections || []).length < 2) {
                    return fail(
                        `„${source.layout.name}“ hätte danach keinen Bereich mehr. Erst einen zweiten anlegen.`,
                    );
                }

                const taken = (dest.layout.sections || []).map((x) => x.slug);
                const backup = await writeBackup(adapter);
                let next;
                let label;
                if (move) {
                    next = attachSection(detachSection(layouts, source.section.id), dest.layout.id, {
                        ...source.section,
                        slug: uniqueSlug(source.section.slug, taken),
                    });
                    label = `Bereich „${source.section.name}“ verschoben nach`;
                } else {
                    const copy = cloneSection(
                        source.section,
                        defs,
                        newDefs,
                        suffix,
                        taken,
                        a.name || `${source.section.name} Kopie`,
                    );
                    next = attachSection(layouts, dest.layout.id, copy);
                    label = `Bereich „${source.section.name}“ kopiert als „${copy.name}“ nach`;
                }
                await writeDashboard(adapter, next, Object.keys(newDefs).length ? newDefs : null);
                return text(
                    [
                        `${label} „${dest.layout.name}“ (${(source.section.tabs || []).length} Tab(s)).` +
                            (Object.keys(newDefs).length ? ' Gruppen-Kinder wurden mitkopiert.' : ''),
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                    ].join('\n'),
                );
            }

            if (a.kind === 'popup') {
                if (move) {
                    return fail('Eine Popup-Ansicht hat kein übergeordnetes Element — verschieben ergibt hier nichts.');
                }
                const views = await readPopupViews(adapter);
                const src = findPopupView(views, a.target);
                if (src.error) {
                    return fail(`${src.error}\n${listPopups(views)}`);
                }
                const wanted = (a.name || `${src.view.name} Kopie`).trim();
                if (views.some((v) => (v.name || '').toLowerCase() === wanted.toLowerCase())) {
                    return fail(`Es gibt schon eine Ansicht „${wanted}“ — mit "name" einen anderen wählen.`);
                }
                const copy = {
                    id: `view-${Date.now()}-${suffix}`,
                    name: wanted,
                    widgets: cloneWidgets(src.view.widgets || [], defs, newDefs, suffix),
                    userEdited: true,
                };
                const backup = await writeBackup(adapter);
                if (Object.keys(newDefs).length) {
                    await writeGroupDefs(adapter, newDefs);
                }
                await writePopupViews(adapter, views.concat([copy]));
                return text(
                    [
                        `Popup „${src.view.name}“ kopiert als „${copy.name}“ (${copy.widgets.length} Widget(s)).` +
                            (Object.keys(newDefs).length ? ' Gruppen-Kinder wurden mitkopiert.' : ''),
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                    ].join('\n'),
                );
            }

            if (a.kind === 'layout') {
                if (move) {
                    return fail('Ein Layout hat kein übergeordnetes Element — für die Reihenfolge aura_reorder.');
                }
                const source = findLayout(layouts, a.target);
                if (source.error) {
                    return fail(source.error);
                }
                const name = (a.name || `${source.layout.name} Kopie`).trim();
                const sections = [];
                for (const sec of source.layout.sections || []) {
                    sections.push(
                        cloneSection(
                            sec,
                            defs,
                            newDefs,
                            suffix,
                            sections.map((x) => x.slug),
                        ),
                    );
                }
                const copy = {
                    id: `layout-${Date.now()}-${suffix}`,
                    name,
                    slug: uniqueSlug(
                        slugify(name),
                        layouts.map((l) => l.slug),
                    ),
                    sections,
                    activeSectionId: sections.length ? sections[0].id : undefined,
                };
                const backup = await writeBackup(adapter);
                await writeDashboard(adapter, layouts.concat([copy]), Object.keys(newDefs).length ? newDefs : null);
                return text(
                    [
                        `Layout „${source.layout.name}“ kopiert als „${name}“ (slug "${copy.slug}", ` +
                            `${sections.length} Bereich(e)).` +
                            (Object.keys(newDefs).length ? ' Gruppen-Kinder wurden mitkopiert.' : ''),
                        `Sicherung: ${adapter.namespace}.backups/${backup}`,
                        EDITOR_NOTE,
                    ].join('\n'),
                );
            }

            return fail(unknownKind(a.kind, ['tab', 'section', 'layout', 'popup']));
        }

        default:
            return fail(`Unbekanntes Werkzeug: ${name}`);
    }
}

module.exports = { INSTRUCTIONS, LEVELS, TOOLS, callTool, levelIndex, setProbeWaitMs, toolsFor };
