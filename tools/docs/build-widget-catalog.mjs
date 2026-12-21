// Build the machine-readable widget catalog (SSoT) + a compact "referenz.md"
// primer that Claude reads before designing a dashboard mockup.
//
// Structural data (type, slug, group, default grid, layouts, shot files,
// screenshot paths) is derived automatically from widgets-meta.mjs. Because the
// code has no central per-widget option schema (WidgetConfig.options is
// Record<string, unknown>), the per-widget OPTION_SEED and CUSTOM_KEYS maps
// below are hand-maintained and grow as widgets are piloted. Cross-cutting
// options that apply to nearly all widgets live once in CROSSCUTTING.
//
// Run: node tools/docs/build-widget-catalog.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { WIDGETS, GROUPS } from '../screenshots/widgets-meta.mjs';

// The layouts come from the generated AI schema, which takes them from
// src-vis/utils/widgetLayouts.ts — the same list the editor's picker reads.
// They used to be hand-kept in widgets-meta and had drifted: the table
// advertised a `card` section title that renders exactly like the default, and
// listed `default` alone for the 40-odd widgets nobody had filled in by hand.
const SCHEMA = JSON.parse(readFileSync('public/ai/aura-widget-schema.json', 'utf8'));

const DOCS = 'docs/widgets';

// ── Options that apply to (nearly) every widget ──────────────────────────────
const CROSSCUTTING = [
    {
        key: 'clickAction',
        type: 'ClickAction',
        default: '{ kind: "none" }',
        note: 'Klick/Tap-Aktion (Popup, Link, DP schreiben …)',
    },
    { key: 'conditions', type: 'WidgetCondition[]', default: '[]', note: 'Bedingte Farb-/Sichtbarkeits-Styles' },
    { key: 'badges', type: 'BadgeDef[]', default: '[]', note: 'Overlay-Indikatoren an der Kartenecke' },
    { key: 'batteryDp', type: 'datapoint', default: '—', note: 'Batterie-Badge' },
    { key: 'unreachDp', type: 'datapoint', default: '—', note: 'Erreichbarkeits-Badge' },
    { key: 'popupTitle', type: 'string', default: '—', note: 'Titel im geöffneten Popup' },
    { key: 'popupShowHistory', type: 'boolean', default: 'false', note: 'History-Icon im Popup' },
];

// ── Per-widget option schema, seeded from the MD tables + component source ────
// scope: 'widget' = widget-specific · 'datapoint' = DP reference.
const OPTION_SEED = {
    thermostat: [
        { key: 'actualDatapoint', type: 'datapoint', default: '—', note: 'Ist-Temperatur-DP' },
        { key: 'showTitle', type: 'boolean', default: 'true' },
        { key: 'showIcon', type: 'boolean', default: 'true' },
        { key: 'showSetpoint', type: 'boolean', default: 'true' },
        { key: 'showActualTemp', type: 'boolean', default: 'true' },
        { key: 'showControls', type: 'boolean', default: 'true' },
        { key: 'showPresets', type: 'boolean', default: 'true' },
        { key: 'presets', type: 'number[]', default: '[18,20,22,24]' },
        { key: 'icon', type: 'lucide-icon', default: 'Thermometer' },
        { key: 'iconSize', type: 'number(px)', default: '20' },
        { key: 'titleAlign', type: 'enum', enum: ['left', 'center', 'right'], default: 'left' },
        { key: 'decimals', type: 'number', default: 'global' },
        { key: 'minTemp', type: 'number', default: '10' },
        { key: 'maxTemp', type: 'number', default: '30' },
        { key: 'step', type: 'number', default: '0.5' },
        { key: 'colorThresholds', type: '[number,color][]', default: '—', note: 'färbt die Ist-Temperatur' },
    ],
    verteilung: [
        { key: 'bars', type: 'EnergyBar[]', default: '[]', note: 'Gruppen — je Gruppe ein Balken bzw. Kreis' },
        { key: 'bars[].title', type: 'string', default: '—', note: 'Titel über der Gruppe' },
        {
            key: 'bars[].legendSide',
            type: 'enum',
            enum: ['left', 'right', 'top', 'below'],
            default: 'below',
            note: 'Legende dieser Gruppe',
        },
        { key: 'bars[].entries', type: 'EnergyEntry[]', default: '[]', note: 'Einträge der Gruppe' },
        { key: 'entries[].datapointId', type: 'datapoint', default: '—', note: 'Pflicht je Eintrag' },
        {
            key: 'entries[].historyInstance',
            type: 'string',
            default: 'auto',
            note: 'history/influxdb/sql/victoriametrics; leer = aus common.custom erkannt',
        },
        {
            key: 'entries[].aggregate',
            type: 'enum',
            enum: ['last', 'delta', 'sum', 'average', 'max', 'min'],
            default: 'last',
            note: 'reduziert den Eintrag auf EINEN Wert im Zeitraum',
        },
        { key: 'entries[].label', type: 'string', default: '—', note: 'Bezeichnung in der Legende' },
        { key: 'entries[].icon', type: 'lucide-icon', default: '—' },
        { key: 'entries[].color', type: 'color', default: 'Palette' },
        { key: 'entries[].unit', type: 'string', default: 'unit', note: 'Einheit nur für diesen Eintrag' },
        { key: 'entries[].decimals', type: 'number', default: 'decimals' },
        { key: 'chartStyle', type: 'enum', enum: ['bars', 'pie', 'donut'], default: 'bars' },
        { key: 'barWidth', type: 'number(px)', default: '46', note: 'nur chartStyle bars' },
        { key: 'pieSize', type: 'number(px)', default: '160', note: 'nur pie/donut' },
        { key: 'unit', type: 'string', default: 'kWh' },
        { key: 'decimals', type: 'number', default: 'global' },
        {
            key: 'range',
            type: 'enum',
            enum: ['1h', '6h', '24h', '7d', '30d', 'custom'],
            default: '24h',
            note: 'gemeinsames Fenster aller Einträge',
        },
        { key: 'rangeCustomValue', type: 'number', default: '24', note: 'nur range custom' },
        { key: 'rangeCustomUnit', type: 'enum', enum: ['h', 'd'], default: 'h', note: 'nur range custom' },
        {
            key: 'visibleRanges',
            type: 'EChartTimeRange[]',
            default: 'alle Presets',
            note: 'Auswahl des Frontend-Umschalters',
        },
        { key: 'lockRange', type: 'boolean', default: 'false', note: 'Umschalter im Frontend ausblenden' },
        { key: 'showTitle', type: 'boolean', default: 'true' },
        { key: 'showBarTitles', type: 'boolean', default: 'true', note: 'Titel je Gruppe' },
        { key: 'showTotals', type: 'boolean', default: 'true', note: 'Summe je Gruppe' },
        { key: 'barTitleAlign', type: 'enum', enum: ['left', 'center', 'right'], default: 'center' },
        { key: 'showPercent', type: 'boolean', default: 'true', note: 'Prozent-Label im Segment' },
        { key: 'showSegmentIcon', type: 'boolean', default: 'false', note: 'Icon zusätzlich im Segment' },
        {
            key: 'showOutsidePercent',
            type: 'boolean',
            default: 'true',
            note: 'kleine Segmente außen anschreiben (pie/donut)',
        },
        { key: 'showLegend', type: 'boolean', default: 'true' },
        {
            key: 'legendSide',
            type: 'enum',
            enum: ['left', 'right', 'top', 'below'],
            default: 'je Gruppe',
            note: 'gilt für alle Gruppen',
        },
        { key: 'legendAlign', type: 'enum', enum: ['left', 'center', 'right'], default: 'aus der Position' },
        {
            key: 'legendFormat',
            type: 'enum',
            enum: ['value', 'icon-value', 'label', 'label-value', 'icon-label-value'],
            default: 'icon-value',
        },
        { key: 'icon', type: 'lucide-icon', default: 'PieChart' },
        { key: 'showIcon', type: 'boolean', default: 'true' },
        { key: 'iconSize', type: 'number(px)', default: '18' },
        { key: 'titleAlign', type: 'enum', enum: ['left', 'center', 'right'], default: 'left' },
    ],
    menue: [
        {
            key: 'menuMode',
            type: 'enum',
            enum: ['section', 'tab'],
            default: 'section',
            note: 'Bereiche des Layouts bzw. Tabs des Bereichs',
        },
        { key: 'hiddenItems', type: 'string[]', default: '[]', note: 'abgewählte Einträge (Slug oder ID)' },
        { key: 'variant', type: 'enum', enum: ['hbar', 'pills', 'vlist', 'grid'], default: 'hbar' },
        {
            key: 'indicatorStyle',
            type: 'enum',
            enum: ['text', 'underline', 'filled', 'pills'],
            default: 'underline',
            note: 'Aktiv-Stil; variant pills erzwingt pills',
        },
        {
            key: 'align',
            type: 'enum',
            enum: ['start', 'center', 'end'],
            default: 'start',
            note: 'wirkt bei hbar und pills',
        },
        { key: 'gridCols', type: 'number', default: '3', note: 'nur variant grid (1–12)' },
        { key: 'gap', type: 'number(px)', default: '6' },
        { key: 'iconSize', type: 'number(px)', default: '18' },
        {
            key: 'showIcons',
            type: 'boolean',
            default: 'true',
            note: 'Icons stammen aus Bereich/Tab, nicht aus dem Widget',
        },
        { key: 'showLabels', type: 'boolean', default: 'true' },
    ],
    geraetekarte: [
        {
            key: 'datapoint',
            type: 'datapoint',
            default: '—',
            note: 'Grundlage der Platzhalter {{dp}} {{parent}} {{name}} der Kinder',
        },
        { key: 'defId', type: 'string', default: 'neu', note: 'geteilter Aufbau: gleiche defId = gleiche Kinder' },
    ],
    spiegel: [
        {
            key: 'targetWidgetId',
            type: 'string',
            default: '—',
            note: 'ID des Quell-Widgets; Inhalt, Titel und Werte kommen live von dort',
        },
        {
            key: 'transparent',
            type: 'boolean',
            default: 'false',
            note: 'Rahmen des Spiegels; beim Auswählen von der Quelle übernommen',
        },
        { key: 'transparency', type: 'number', default: '—', note: 'wie transparent' },
        { key: 'styleOverride', type: 'Record<string,string>', default: '—', note: 'wie transparent' },
    ],
};

// Component keys usable in a widget's custom-layout cells (extraComponents / extraFields).
const CUSTOM_KEYS = {
    thermostat: {
        components: [
            'icon',
            'dial',
            'presets',
            'status-icon',
            'actual-line',
            'btn-plus',
            'btn-minus',
            'btn-plus-round',
            'btn-minus-round',
            'battery-icon',
            'reach-icon',
            'status-badges',
        ],
        fields: ['setpoint', 'actual', 'actualTemp', 'actualSlash', 'actualLine', 'status', 'battery', 'reach'],
    },
    drehregler: { components: ['dial', 'icon'], fields: ['value', 'unit', 'min', 'max'] },
    dimmer: {
        components: [
            'icon',
            'slider',
            'toggle',
            'control',
            'state-dot',
            'level-slider',
            'level-slider-sm',
            'battery-icon',
            'reach-icon',
            'status-badges',
        ],
        fields: ['level', 'status', 'on', 'battery', 'reach'],
    },
    rollladen: {
        components: [
            'icon',
            'viz',
            'btn-col',
            'btn-row',
            'btn-up',
            'btn-stop',
            'btn-down',
            'btn-up-min',
            'btn-stop-min',
            'btn-down-min',
            'slider',
            'tilt-slider-v',
            'tilt-slider-h',
            'btn-tilt',
            'btn-tilt-open',
            'btn-tilt-close',
            'tilt-aside',
            'tilt-aside-flat',
            'tilt-row',
            'presets',
            'battery-icon',
            'reach-icon',
            'status-badges',
        ],
        fields: ['position', 'status', 'movingArrow', 'moving', 'tilt', 'battery', 'reach'],
    },
    schieberegler: {
        components: ['slider', 'slider-line', 'icon', 'actions', 'battery-icon', 'reach-icon', 'status-badges'],
        fields: ['value', 'unit', 'min', 'max', 'battery', 'reach'],
    },
    auswahlfeld: {
        components: [
            'icon',
            'select',
            'label',
            'label-lg',
            'accent-bar',
            'battery-icon',
            'reach-icon',
            'status-badges',
        ],
        fields: ['battery', 'reach'],
    },
    button: { components: ['icon'], fields: [] },
    'http-aktion': { components: ['button', 'button-wide', 'icon'], fields: ['status'] },
    eingabefeld: { components: ['input', 'submit', 'input-row', 'submit-auto', 'icon'], fields: [] },
    uhrzeit: {
        components: ['icon', 'sunrise-icon', 'sunset-icon', 'city-icon', 'week-icon', 'extras'],
        fields: ['time', 'date', 'custom', 'city', 'sunrise', 'sunset', 'week', 'kw', 'relative'],
    },
    zeitschaltuhr: {
        components: [
            'icon',
            'master',
            'master-sm',
            'status',
            'status-line',
            'events',
            'event-list',
            'events-compact',
            'add',
            'special-days',
            'special-days-sm',
            'actions',
            'target-state',
            'run-line',
        ],
        fields: ['status', 'target', 'value', 'count', 'enabled', 'countShort', 'targetState', 'lastRun', 'nextRun'],
    },
    countdown: {
        components: [
            'icon',
            'digits',
            'digits-fill',
            'digits-inline',
            'progress',
            'controls',
            'step',
            'presets',
            'primary-sm',
            'stop-sm',
        ],
        fields: ['remaining', 'state', 'duration', 'target'],
    },
    mediaplayer: {
        components: [
            'cover',
            'play-pause',
            'stop',
            'prev',
            'next',
            'shuffle',
            'repeat',
            'mute',
            'volume-slider',
            'chips',
            'chips-row',
            'player',
            'player-compact',
            'progress',
            'status-badges',
            'battery-icon',
            'reach-icon',
        ],
        fields: ['title', 'artist', 'album', 'source', 'volume', 'battery', 'reach'],
    },
    'rgb-licht': {
        components: [
            'power',
            'brightness',
            'color',
            'temperature',
            'effects',
            'presets',
            'title',
            'status',
            'icon',
            'tabs-all',
            'tabs-brightness',
            'tabs-color',
            'tabs-temperature',
            'palette',
        ],
        fields: [],
    },
    kalender: {
        components: [
            'icon',
            'cal-icon',
            'cal-icon1 …',
            'refresh',
            'events-list',
            'events-agenda',
            'next-event',
            'next-row',
            'count',
        ],
        fields: [
            'summary',
            'date',
            'time',
            'endtime',
            'timespan',
            'calname',
            'location',
            'running',
            'count',
            'week',
            'kw',
            'day',
            'daycount',
            'summary1 … (je Termin)',
        ],
    },
    evcc: {
        components: [
            'header',
            'flow-row',
            'flow-diagram',
            'flow-rail',
            'energy-bar',
            'compact-row',
            'battery-view',
            'production-view',
            'consumption-view',
            'loadpoints',
            'loadpoints-compact',
            'tariff',
        ],
        fields: ['pvPower', 'gridPower', 'homePower', 'batterySoc', 'batteryPower', 'gridImport', 'gridExport'],
    },
};

// ── Derive one catalog entry per widget ──────────────────────────────────────
function heroShot(w) {
    if (!Array.isArray(w.shots) || !w.shots.length) return `assets/${w.slug}/runtime.png`;
    const def = w.shots.find((s) => s.file === 'layout-default') ?? w.shots[0];
    return `assets/${w.slug}/${def.file}.png`;
}

const widgets = WIDGETS.map((w) => {
    const rt = w.runtime ?? {};
    const shots = Array.isArray(w.shots) ? w.shots.map((s) => ({ file: s.file, layout: s.layout ?? 'default' })) : [];
    return {
        type: w.type,
        slug: w.slug,
        label: w.label,
        group: w.group,
        hint: w.hint,
        // Hand-documented widgets carry their own grid + images (no runtime.png).
        defaultGrid: w.defaultGrid ?? { w: rt.w ?? 12, h: rt.h ?? 6 },
        layouts: SCHEMA.widgets[w.type]?.layouts ?? w.layouts ?? ['default'],
        options: OPTION_SEED[w.slug] ?? [],
        crosscutting: w.runtime === null ? [] : CROSSCUTTING.map((o) => o.key),
        customComponentKeys: CUSTOM_KEYS[w.slug] ?? null,
        screenshots: {
            hero: w.hero ?? heroShot(w),
            // `configShot: null` = no config shot on purpose (hand-documented widgets).
            config: 'configShot' in w ? w.configShot : `assets/${w.slug}/config.png`,
            shots: Object.fromEntries(shots.map((s) => [s.file, `assets/${w.slug}/${s.file}.png`])),
        },
    };
});

const catalog = {
    version: 1,
    generatedFrom: 'tools/screenshots/widgets-meta.mjs',
    generatedAt: new Date().toISOString().slice(0, 10),
    note: 'SSoT for Aura widgets. Options are seeded semi-automatically (see build-widget-catalog.mjs).',
    groups: GROUPS,
    crosscutting: CROSSCUTTING,
    widgets,
};

writeFileSync(`${DOCS}/catalog.json`, JSON.stringify(catalog, null, 2) + '\n');
console.log(`wrote catalog.json (${widgets.length} widgets)`);

// ── Render the compact referenz.md primer ────────────────────────────────────
const L = [];
L.push('# Widget-Referenz (Primer)');
L.push('');
L.push(
    'Maschinenlesbarer Katalog aller Aura-Widgets — Single Source of Truth für Layouts, Optionen und Farben. Für optische Mockups **zuerst diese Seite und die [Design-Tokens](../einstellungen/design-tokens) lesen**, dann die Einzelseiten für Details/Screenshots. Rohdaten: [`catalog.json`](./catalog.json).',
);
L.push('');
L.push(
    'Nicht nur das Default-Layout verwenden: jedes Widget kann in **allen** unten gelisteten Layouts gerendert werden.',
);
L.push('');

for (const grp of GROUPS) {
    const inGroup = widgets.filter((w) => w.group === grp.id);
    if (!inGroup.length) continue;
    L.push(`## ${grp.label}`, '');
    L.push('| Widget | `type` | Layouts | Default-Grid (w×h) |');
    L.push('| --- | --- | --- | --- |');
    for (const w of inGroup) {
        L.push(
            `| [${w.label}](./${w.slug}) | \`${w.type}\` | ${w.layouts.map((l) => `\`${l}\``).join(' · ')} | ${w.defaultGrid.w}×${w.defaultGrid.h} |`,
        );
    }
    L.push('');
}

// Detailed option tables for widgets that have a seeded schema.
const detailed = widgets.filter((w) => w.options.length);
if (detailed.length) {
    L.push('## Detaillierte Optionen', '');
    L.push('Bislang formal erfasst (weitere folgen; alle Optionen stehen auf der jeweiligen Widget-Seite):', '');
    for (const w of detailed) {
        L.push(`### ${w.label} \`${w.type}\``, '');
        L.push('| Option | Typ | Standard | |');
        L.push('| --- | --- | --- | --- |');
        for (const o of w.options) {
            const type = o.enum ? o.enum.map((e) => `\`${e}\``).join(' · ') : `\`${o.type}\``;
            L.push(`| \`${o.key}\` | ${type} | \`${o.default}\` | ${o.note ?? ''} |`);
        }
        L.push('');
        if (w.customComponentKeys) {
            const { components, fields } = w.customComponentKeys;
            L.push(
                `**Custom-Layout-Schlüssel** — Komponenten: ${components.map((c) => `\`${c}\``).join(', ')} · Felder: ${fields.map((f) => `\`${f}\``).join(', ')}`,
                '',
            );
        }
    }
}

// Cross-cutting options once.
L.push('## Querschnitts-Optionen', '');
L.push('Gelten für nahezu alle Widgets (außer reinen Layout-/Spezial-Widgets ohne Datenpunkt):', '');
L.push('| Option | Typ | Standard | |');
L.push('| --- | --- | --- | --- |');
for (const o of CROSSCUTTING) L.push(`| \`${o.key}\` | \`${o.type}\` | \`${o.default}\` | ${o.note ?? ''} |`);
L.push('');

writeFileSync(`${DOCS}/referenz.md`, L.join('\n'));
console.log('wrote referenz.md');
