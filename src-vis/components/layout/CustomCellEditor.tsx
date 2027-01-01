/**
 * Editor panel for a single custom-grid cell.
 * Owns the cell-type select + per-type configuration UI + shared styling controls.
 * Extracted from WidgetFrame to keep that file focused on widget-level concerns.
 *
 * Picker dialogs (icon / DP / image picker) live in WidgetFrame and are opened
 * via the callbacks in props — this component never holds picker state itself.
 */
import React, { useState } from 'react';
import {
    Database,
    FolderOpen,
    HelpCircle,
    MousePointerClick,
    Plus,
    SlidersHorizontal,
    type LucideIcon,
} from 'lucide-react';
import { JsonPathButton } from '../config/JsonPathButton';
import type { CustomCell, StatusItem, WidgetConfig, WidgetType } from '../../types';
import { WidgetCellEditor } from './WidgetCellEditor';
import { COMPONENT_OPTIONS, componentOptionLabel } from '../../utils/customGridComponents';
import { t as tr, useT, type TranslationKey } from '../../i18n';
import { STATUS_ITEM_CELL_PREFIX } from '../widgets/StatusBadges';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { CLICKABLE_CELL_TYPES, CONTENT_BG_TYPES } from '../widgets/CustomGridView';
import { FORMAT_LABELS, DATE_PATTERN_TOKENS, DEFAULT_DATE_PATTERN, type DateOutputFormat } from '../../utils/dateValue';
import { IconPickerModal } from '../config/IconPickerModal';
import { EnumJsonSourceSection } from '../config/EnumJsonSourceSection';
import { ImagePathHint } from '../config/ImagePathHint';
import { ImageSourceField } from '../config/ImageSourceField';
import { ValueTransformButton } from '../config/ValueTransformButton';
import { ValueFormatRow } from '../config/ValueFormatRow';
import { getObjectDirect } from '../../hooks/useIoBroker';
import { useIsDarkTheme } from '../../contexts/BrightnessContext';
import { pickDual } from '../../utils/dualColor';
import type { EnumJsonKeys } from '../../utils/enumEntriesJson';
import { ColorPicker } from '../common/ColorPicker';
import { BarValueFields } from '../config/BarValueFields';
import { LastChangeSourcePicker } from '../config/LastChangeSourcePicker';

/** Cell option carrying the field-name override for one JSON field (#615). */
const ENTRY_KEY_OPTION: Record<keyof EnumJsonKeys, string> = {
    value: 'entriesValueKey',
    label: 'entriesLabelKey',
    color: 'entriesColorKey',
    icon: 'entriesIconKey',
    image: 'entriesImageKey',
};

const CELL_LABEL_KEYS: Record<string, TranslationKey> = {
    title: 'cond.setTitle',
    value: 'cond.value',
    unit: 'wf.edit.unit',
    text: 'cond.colorText',
    field: 'dashboard.brokenDps.colField',
    component: 'cfg.cellEditor.type.component',
    switch: 'endpoints.dp.typeSwitch',
    slider: 'cfg.cellEditor.type.slider',
    'state-icon': 'cgc.statusIcon',
    datepicker: 'cfg.cellEditor.type.datepicker',
    input: 'cfg.cellEditor.type.input',
    progress: 'cfg.cellEditor.type.progress',
    'state-text': 'cgc.statusText',
    select: 'countdown.cfg.announceTarget.clients',
    lastchange: 'listSort.mode.lastChange',
    widget: 'echart.formatFollowChart',
};

/** Cell type → name. The translated names are getters, so every read follows the editor language. */
export const CELL_LABELS: Record<string, string> = {
    empty: '–',
    dp: 'DP',
    button: 'Button',
    icon: 'Icon',
    stepper: 'Stepper',
};
for (const [type, key] of Object.entries(CELL_LABEL_KEYS))
    Object.defineProperty(CELL_LABELS, type, { get: () => tr(key), enumerable: true });

/** Has a 'component' entry in COMPONENT_OPTIONS for the given widget type. */
export function hasComponentOptions(widgetType: WidgetType): boolean {
    return !!COMPONENT_OPTIONS[widgetType];
}

type CellOpt = { key: string; label: string };
const sortDe = (a: CellOpt, b: CellOpt) => a.label.localeCompare(b.label, 'de');

/** A picker entry whose label is looked up when read, so it follows the editor language. */
function lbl(key: string, labelKey: TranslationKey, vars?: () => Record<string, string | number>): CellOpt {
    return {
        key,
        get label() {
            return tr(labelKey, vars?.());
        },
    };
}

// "Vom Widget (Haupt-DP)" — base items; 'component' added conditionally at render time
const WIDGET_CELL_OPTS: CellOpt[] = [
    lbl('field', 'cfg.cellEditor.widgetField'),
    lbl('title', 'cond.setTitle'),
    lbl('unit', 'cfg.cellEditor.unitDp1'),
    lbl('value', 'cfg.cellEditor.mainValueDp1'),
] satisfies CellOpt[];

// "Eigener Datenpunkt" — add new entries anywhere; list self-sorts.
// NOTE: 'button' (Button (DP schreiben)) is deprecated — superseded by the
// 'switch' cell's button control mode. Kept out of the picker but still
// rendered (and editable) for existing configs; see deprecated option below.
const OWN_DP_CELL_OPTS: CellOpt[] = [
    lbl('datepicker', 'cfg.cellEditor.type.datepicker'),
    lbl('dp', 'cfg.cellEditor.opt.dpValue'),
    lbl('input', 'widget.input'),
    lbl('lastchange', 'listSort.mode.lastChange'),
    lbl('progress', 'countdown.cfg.showProgress'),
    lbl('select', 'widget.enum'),
    lbl('slider', 'theme.vars.elSlider'),
    lbl('state-icon', 'cgc.statusIcon'),
    lbl('state-text', 'cgc.statusText'),
    { key: 'stepper', label: 'Stepper +/−' },
    lbl('switch', 'endpoints.dp.typeSwitch'),
] satisfies CellOpt[];

// "Statisch" — add new entries anywhere; list self-sorts
const STATIC_CELL_OPTS: CellOpt[] = [
    lbl('icon', 'cfg.cellEditor.opt.staticIcon'),
    lbl('image', 'cfg.cellEditor.opt.image'),
    lbl('text', 'camera.slot.text'),
] satisfies CellOpt[];

/**
 * Kalender-Felder, die es fuer JEDEN sichtbaren Termin gibt. Das Widget haengt die
 * 1-basierte Termin-Nummer an den Schluessel (summary -> summary3), damit sich eine
 * ganze Terminliste als Zellenmatrix bauen laesst; der Editor blendet dafuer ein
 * Nummernfeld ein. Alles andere (z.B. count) gilt fuer das ganze Widget.
 */
const CALENDAR_EVENT_FIELDS = new Set([
    'summary',
    'date',
    'time',
    'endtime',
    'timespan',
    'calname',
    'location',
    'running',
    'week',
    'kw',
    'kwnew',
    'day',
    'daycount',
]);

/** Dasselbe fuer die Komponenten-Schluessel des Kalenders. */
const CALENDAR_EVENT_COMPONENTS = new Set(['cal-icon']);

/** Zerlegt summary3 in Basis-Schluessel + Termin-Nummer (ohne Ziffer: Termin 1). */
function splitEventKey(key: string): { base: string; index: number } {
    const m = /^(.*[^0-9])([0-9]+)$/.exec(key);
    return m ? { base: m[1], index: Number(m[2]) } : { base: key, index: 1 };
}

const FIELD_OPTIONS: Record<string, { key: string; label: string }[]> = {
    climate: [
        lbl('target', 'cfg.cellEditor.field.setpoint'),
        lbl('humidity', 'weather.humidity'),
        lbl('pressure', 'wf.weather.showPressure'),
        lbl('average', 'cfg.cellEditor.field.average'),
        lbl('minmax', 'cfg.cellEditor.field.minmax'),
        lbl('comfort', 'cfg.cellEditor.field.comfort'),
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
        lbl('window', 'statusItems.fixedWindow'),
    ],
    calendar: [
        lbl('summary', 'cfg.cellEditor.field.summary'),
        lbl('date', 'cfg.cellEditor.field.dateTime'),
        lbl('time', 'cfg.cellEditor.field.timeFrom'),
        lbl('endtime', 'cfg.cellEditor.field.timeTo'),
        lbl('timespan', 'cfg.cellEditor.field.timespan'),
        lbl('calname', 'cfg.cellEditor.field.calname'),
        lbl('location', 'dashboard.brokenDps.colLocation'),
        lbl('running', 'cfg.cellEditor.field.running'),
        lbl('count', 'cfg.cellEditor.field.count'),
        lbl('week', 'cfg.cellEditor.field.week'),
        lbl('kw', 'cfg.cellEditor.field.kw'),
        lbl('kwnew', 'cfg.cellEditor.field.kwnew'),
        lbl('day', 'cfg.cellEditor.field.day'),
        lbl('daycount', 'cfg.cellEditor.field.daycount'),
    ],
    clock: [
        lbl('time', 'cfg.cellEditor.field.time'),
        lbl('date', 'slideshow.caption.date'),
        lbl('custom', 'windowContact.preset.custom'),
        lbl('city', 'cfg.cellEditor.field.city'),
        lbl('sunrise', 'cfg.cellEditor.field.sunrise'),
        lbl('sunset', 'cfg.cellEditor.field.sunset'),
        lbl('week', 'cfg.cellEditor.field.week'),
        lbl('kw', 'cfg.cellEditor.field.kw'),
        lbl('relative', 'cfg.cellEditor.field.relative'),
    ],
    value: [
        lbl('unit', 'wf.edit.unit'),
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
    ],
    switch: [lbl('battery', 'statusItems.fixedBattery'), lbl('reach', 'statusItems.fixedReach')],
    thermostat: [
        lbl('setpoint', 'cfg.cellEditor.field.setpoint'),
        lbl('actual', 'cfg.cellEditor.field.actual'),
        lbl('status', 'cfg.cellEditor.field.heatStatus'),
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
        lbl('window', 'statusItems.fixedWindow'),
    ],
    shutter: [
        { key: 'position', label: 'Position (%)' },
        lbl('tilt', 'cfg.cellEditor.field.tilt'),
        { key: 'status', label: 'Status' },
        lbl('moving', 'cfg.cellEditor.field.moving'),
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
        lbl('window', 'statusItems.fixedWindow'),
    ],
    dimmer: [
        lbl('level', 'cfg.cellEditor.field.level'),
        { key: 'status', label: 'Status' },
        lbl('on', 'cfg.cellEditor.field.onOff'),
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
    ],
    gauge: [
        lbl('value', 'cond.value'),
        lbl('unit', 'wf.edit.unit'),
        lbl('percent', 'cfg.cellEditor.field.percent'),
        { key: 'min', label: 'Minimum' },
        { key: 'max', label: 'Maximum' },
    ],
    echart: [lbl('current', 'echart.showCurrentValue'), lbl('unit', 'wf.edit.unit')],
    windowcontact: [
        lbl('label', 'cgc.statusText'),
        lbl('open', 'shutter.opened'),
        lbl('tilted', 'windowContact.tilted'),
        lbl('closed', 'stateImage.closed'),
        lbl('lock', 'cfg.cellEditor.field.lock'),
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
    ],
    binarysensor: [
        lbl('label', 'cgc.statusText'),
        lbl('active', 'theme.vars.elActive'),
        lbl('labelOn', 'cfg.cellEditor.field.labelOn'),
        lbl('labelOff', 'cfg.cellEditor.field.labelOff'),
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
    ],
    stateimage: [
        lbl('label', 'cgc.statusText'),
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
    ],
    evcc: [
        { key: 'pvPower', label: 'Solar (kW)' },
        lbl('homePower', 'cfg.cellEditor.field.homePower'),
        lbl('gridPower', 'cfg.cellEditor.field.gridPower'),
        lbl('gridImport', 'evcc.bar.gridImport'),
        lbl('gridExport', 'cfg.cellEditor.field.gridExport'),
        lbl('batterySoc', 'cfg.cellEditor.field.batterySoc'),
        lbl('batteryPower', 'evcc.slot.batteryPower'),
    ],
    image: [lbl('url', 'cfg.cellEditor.field.imageUrl'), lbl('dp', 'cond.datapointId')],
    weather: (() => {
        const base: { key: string; label: string }[] = [
            lbl('title', 'cfg.cellEditor.field.widgetTitle'),
            lbl('temp', 'cfg.cellEditor.field.w.temp'),
            lbl('tempValue', 'cfg.cellEditor.field.w.tempValue'),
            lbl('feelsLike', 'cfg.cellEditor.field.w.feelsLike'),
            lbl('feelsLikeValue', 'cfg.cellEditor.field.w.feelsLikeValue'),
            lbl('feelsLikeLine', 'cfg.cellEditor.field.w.feelsLikeLine'),
            lbl('humidity', 'cfg.cellEditor.field.w.humidity'),
            lbl('humidityValue', 'cfg.cellEditor.field.w.humidityValue'),
            lbl('humidityLine', 'cfg.cellEditor.field.w.humidityLine'),
            lbl('humidityCloud', 'cfg.cellEditor.field.w.humidityCloud'),
            lbl('wind', 'cfg.cellEditor.field.w.wind'),
            lbl('windValue', 'cfg.cellEditor.field.w.windValue'),
            lbl('condition', 'cfg.cellEditor.field.w.condition'),
            lbl('emoji', 'cfg.cellEditor.field.w.emoji'),
            lbl('cloudCover', 'cfg.cellEditor.field.w.cloudCover'),
            lbl('cloudCoverValue', 'cfg.cellEditor.field.w.cloudCoverValue'),
            lbl('pressure', 'cfg.cellEditor.field.w.pressure'),
            lbl('pressureValue', 'cfg.cellEditor.field.w.pressureValue'),
            lbl('rainNow', 'cfg.cellEditor.field.w.rainNow'),
            lbl('rainNowValue', 'cfg.cellEditor.field.w.rainNowValue'),
            lbl('rainLine', 'cfg.cellEditor.field.w.rainLine'),
            lbl('location', 'cfg.cellEditor.field.w.location'),
            lbl('warningsLine', 'cfg.cellEditor.field.w.warningsLine'),
        ];
        const dayLabel = (i: number) =>
            i === 0 ? tr('weather.today') : i === 1 ? tr('calendar.tomorrow') : tr('cfg.cellEditor.day.plus', { n: i });
        for (let i = 0; i < 7; i++) {
            const dl = () => ({ day: dayLabel(i) });
            base.push(
                lbl(`day${i}`, 'cfg.cellEditor.field.w.day.dayName', dl),
                lbl(`emoji${i}`, 'cfg.cellEditor.field.w.day.emoji', dl),
                lbl(`condition${i}`, 'cfg.cellEditor.field.w.day.condition', dl),
                lbl(`tempMax${i}`, 'cfg.cellEditor.field.w.day.tempMax', dl),
                lbl(`tempMin${i}`, 'cfg.cellEditor.field.w.day.tempMin', dl),
                lbl(`tempRange${i}`, 'cfg.cellEditor.field.w.day.tempRange', dl),
                lbl(`rainProb${i}`, 'cfg.cellEditor.field.w.day.rainProb', dl),
                lbl(`rainSum${i}`, 'cfg.cellEditor.field.w.day.rainSum', dl),
                lbl(`rainLine${i}`, 'cfg.cellEditor.field.w.day.rainLine', dl),
            );
        }
        base.push(
            lbl('dayTomorrow', 'cfg.cellEditor.field.w.old.day'),
            lbl('emojiTomorrow', 'cfg.cellEditor.field.w.old.emoji'),
            lbl('conditionTomorrow', 'cfg.cellEditor.field.w.old.condition'),
            lbl('tempMaxTomorrow', 'cfg.cellEditor.field.w.old.max'),
            lbl('tempMinTomorrow', 'cfg.cellEditor.field.w.old.min'),
            lbl('tempRangeTomorrow', 'cfg.cellEditor.field.w.old.range'),
            lbl('rainProbTomorrow', 'cfg.cellEditor.field.w.old.rainProb'),
            lbl('rainSumTomorrow', 'cfg.cellEditor.field.w.old.rainSum'),
            lbl('rainLineTomorrow', 'cfg.cellEditor.field.w.old.rainLine'),
        );
        return base;
    })(),
    mediaplayer: [
        lbl('title', 'cond.setTitle'),
        lbl('artist', 'cfg.cellEditor.field.artist'),
        { key: 'album', label: 'Album' },
        lbl('source', 'cfg.cellEditor.field.source'),
        lbl('volume', 'slideshow.cfg.videoVolume'),
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
    ],
    slider: [
        lbl('value', 'cond.value'),
        lbl('unit', 'wf.edit.unit'),
        { key: 'min', label: 'Minimum' },
        { key: 'max', label: 'Maximum' },
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
    ],
    knob: [
        lbl('value', 'cond.value'),
        lbl('unit', 'wf.edit.unit'),
        { key: 'min', label: 'Minimum' },
        { key: 'max', label: 'Maximum' },
        lbl('battery', 'statusItems.fixedBattery'),
        lbl('reach', 'statusItems.fixedReach'),
    ],
    httpRequest: [lbl('status', 'cfg.cellEditor.field.httpStatus')],
    timer: [
        { key: 'status', label: 'Status (X/Y)' },
        lbl('count', 'cfg.cellEditor.field.timerCount'),
        lbl('enabled', 'cfg.cellEditor.field.timerEnabled'),
        lbl('target', 'cfg.cellEditor.field.targetDp'),
        lbl('value', 'cfg.cellEditor.field.targetValue'),
    ],
    countdown: [
        lbl('remaining', 'cfg.cellEditor.field.remaining'),
        lbl('state', 'cfg.cellEditor.field.stateText'),
        lbl('duration', 'cfg.cellEditor.field.duration'),
        lbl('target', 'cfg.cellEditor.field.targetDp'),
    ],
};

const inputCls = 'w-full text-xs rounded-lg px-2 py-1.5 focus:outline-none';
const inputSty: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

/** What a switch / state-icon cell draws when no colour is stored — the pickers
 *  show exactly this, so an untouched field does not look set (#716). Keep in
 *  step with CustomGridView. */
const SWITCH_TRUE_DEFAULT = 'var(--accent-green)';
const STATE_ICON_TRUE_DEFAULT = 'var(--accent)';
const STATE_FALSE_DEFAULT = 'var(--text-secondary)';

/** Icon size slider for 'icon' / 'state-icon' cells — both render `fontSize` as the icon's px size (default 28). */
function IconSizeRow({ cell, onChange }: { cell: CustomCell; onChange: (patch: Partial<CustomCell>) => void }) {
    const t = useT();
    const size = cell.fontSize ?? 28;
    return (
        <div>
            <div className="flex items-center justify-between mb-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('cond.setIconSize')}
                </label>
                <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {size} px
                </span>
            </div>
            <input
                type="range"
                min={12}
                max={192}
                step={2}
                value={size}
                onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
                className="w-full h-1"
                style={{ accentColor: 'var(--accent)' }}
            />
        </div>
    );
}

/** Shared active-state detection editor: boolean coercion vs. an operator/value comparison.
 *  Used by 'state-icon' (#467) and by 'switch' / 'state-text' (#567). */
function StateEvalRow({ cell, onChange }: { cell: CustomCell; onChange: (patch: Partial<CustomCell>) => void }) {
    const t = useT();
    const mode = cell.stateMode ?? 'boolean';
    return (
        <div>
            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                {t('cfg.cellEditor.evaluation')}
            </label>
            <div className="flex gap-1">
                {(
                    [
                        ['boolean', 'Boolean'],
                        ['condition', t('cfg.cellEditor.condition')],
                    ] as const
                ).map(([m, lbl]) => (
                    <button
                        key={m}
                        onClick={() => onChange({ stateMode: m })}
                        className="flex-1 text-[10px] py-1 rounded-lg transition-colors"
                        style={{
                            background: mode === m ? 'var(--accent)' : 'var(--app-bg)',
                            color: mode === m ? '#fff' : 'var(--text-secondary)',
                            border: `1px solid ${mode === m ? 'var(--accent)' : 'var(--app-border)'}`,
                        }}
                    >
                        {lbl}
                    </button>
                ))}
            </div>
            {mode === 'condition' && (
                <div className="flex gap-1 items-center mt-1.5">
                    <span className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {t('cond.value')}
                    </span>
                    <select
                        value={cell.stateOperator ?? '>'}
                        onChange={(e) => onChange({ stateOperator: e.target.value as CustomCell['stateOperator'] })}
                        className="text-xs rounded-lg px-2 py-1.5 focus:outline-none shrink-0"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        {['==', '!=', '>', '>=', '<', '<='].map((op) => (
                            <option key={op} value={op}>
                                {op}
                            </option>
                        ))}
                    </select>
                    <input
                        type="text"
                        value={cell.stateValue ?? ''}
                        onChange={(e) => onChange({ stateValue: e.target.value })}
                        placeholder="0"
                        className="flex-1 min-w-0 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                    />
                </div>
            )}
            {mode === 'boolean' && (
                <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                    {t('cfg.cellEditor.boolHint')}
                </p>
            )}
        </div>
    );
}

export interface CustomCellEditorProps {
    cell: CustomCell;
    index: number;
    cols: number;
    rows: number;
    widgetType: WidgetType;
    isUniversal: boolean;
    onChange: (patch: Partial<CustomCell>) => void;
    onOpenIconPicker: (slot: 'iconName' | 'trueIcon' | 'falseIcon') => void;
    onOpenDpPicker: (field?: 'dpId' | 'statusDpId' | 'circleValueDp' | 'chartDp') => void;
    onOpenImagePicker: () => void;
    onOpenConditions: () => void;
    /** Opens the cell's click-action popup (display cells only, issue #729). */
    onOpenClickAction?: () => void;
    /** The widget's own status symbols — each one is a pickable component (#792). */
    statusItems?: StatusItem[];
    /** Id of the widget that owns the grid — a 'widget' cell must not mirror it (#838). */
    hostId?: string;
    /** The widget that owns the grid — the own chart of a 'widget' cell draws its main datapoint (#1098). */
    host?: Pick<WidgetConfig, 'datapoint' | 'title' | 'options'>;
}

// Value-bearing / icon cell types that support per-cell conditional formatting.
// Every type whose renderer actually reads the rules (see CustomGridView). The
// static ones — title/unit/text/field/icon/image/button — have no own value, so a
// clause there reads the widget's main datapoint or a foreign one.
const CELL_CONDITION_TYPES = new Set<CustomCell['type']>([
    'dp',
    'value',
    'title',
    'unit',
    'text',
    'field',
    'icon',
    'image',
    'button',
    'progress',
    'state-text',
    'state-icon',
    'lastchange',
    'select',
    'stepper',
    'slider',
    'input',
    'switch',
]);

export function CustomCellEditor({
    cell,
    index,
    cols,
    rows,
    widgetType,
    isUniversal,
    onChange,
    onOpenIconPicker,
    onOpenDpPicker,
    onOpenImagePicker,
    onOpenConditions,
    onOpenClickAction,
    statusItems,
    hostId = '',
    host,
}: CustomCellEditorProps) {
    // Only for the small previews in this panel: a colour may be a light/dark
    // pair (#689), and a preview has to show the half that applies right now.
    const t = useT();
    const dark = useIsDarkTheme();
    const preview = (v: string | undefined, fallback: string) => (v ? pickDual(v, dark) : fallback);

    const [entryIconPicker, setEntryIconPicker] = useState<number | null>(null);
    const [importStatus, setImportStatus] = useState<string | null>(null);
    const [importing, setImporting] = useState(false);

    // Select cell: import DP-value → label pairs from the datapoint's common.states.
    const importSelectStates = async () => {
        if (!cell.dpId) {
            setImportStatus(t('cfg.cellEditor.noDpId'));
            return;
        }
        setImporting(true);
        setImportStatus(null);
        try {
            const obj = await getObjectDirect(cell.dpId);
            const states = (obj?.common as { states?: Record<string, string> | string } | undefined)?.states;
            let parsed: Record<string, string> | null = null;
            if (typeof states === 'object' && states) {
                parsed = states as Record<string, string>;
            } else if (typeof states === 'string') {
                // legacy "0:zu;1:auf" format
                parsed = {};
                states.split(';').forEach((pair) => {
                    const [k, v] = pair.split(':');
                    if (k !== undefined && v !== undefined) parsed![k.trim()] = v.trim();
                });
            }
            if (!parsed || Object.keys(parsed).length === 0) {
                setImportStatus(t('cfg.cellEditor.noStates'));
                return;
            }
            const imported = Object.entries(parsed).map(([k, v]) => ({ value: String(k), label: String(v) }));
            onChange({ entries: imported });
            setImportStatus(t('cfg.cellEditor.imported', { n: imported.length }));
        } catch (err) {
            setImportStatus(t('cfg.cellEditor.readError'));
            console.error('[CustomCellEditor] states import failed', err);
        } finally {
            setImporting(false);
        }
    };
    return (
        <>
            <p className="text-[10px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                {t('cfg.cellEditor.position', {
                    row: Math.floor(index / cols) + 1,
                    col: (index % cols) + 1,
                    index,
                })}
            </p>

            {/* Type */}
            <div>
                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                    {t('alarm.cfg.pinPayload')}
                </label>
                <select
                    value={cell.type}
                    onChange={(e) => onChange({ type: e.target.value as CustomCell['type'] })}
                    className={inputCls}
                    style={inputSty}
                >
                    <option value="empty">{t('cfg.cellEditor.empty')}</option>
                    {!isUniversal && (
                        <optgroup label={t('cfg.cellEditor.fromWidget')}>
                            {[
                                ...WIDGET_CELL_OPTS,
                                ...(COMPONENT_OPTIONS[widgetType]
                                    ? [{ key: 'component', label: t('cfg.cellEditor.actionIcon') }]
                                    : []),
                            ]
                                .sort(sortDe)
                                .map(({ key, label }) => (
                                    <option key={key} value={key}>
                                        {label}
                                    </option>
                                ))}
                        </optgroup>
                    )}
                    {isUniversal && <option value="title">{t('cond.setTitle')}</option>}
                    <optgroup label={t('cfg.cellEditor.ownDp')}>
                        {[...OWN_DP_CELL_OPTS].sort(sortDe).map(({ key, label }) => (
                            <option key={key} value={key}>
                                {label}
                            </option>
                        ))}
                        {/* Deprecated: only shown when an existing cell still uses it. */}
                        {cell.type === 'button' && (
                            <option value="button">{t('cfg.cellEditor.deprecatedButton')}</option>
                        )}
                    </optgroup>
                    <optgroup label={t('cfg.cellEditor.static')}>
                        {[...STATIC_CELL_OPTS].sort(sortDe).map(({ key, label }) => (
                            <option key={key} value={key}>
                                {label}
                            </option>
                        ))}
                    </optgroup>
                    <optgroup label={t('cfg.cellEditor.embedded')}>
                        <option value="widget">{t('echart.formatFollowChart')}</option>
                    </optgroup>
                </select>
            </div>

            {/* Free text content */}
            {cell.type === 'text' && (
                <div>
                    <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        Text
                    </label>
                    <input
                        type="text"
                        value={cell.text ?? ''}
                        onChange={(e) => onChange({ text: e.target.value })}
                        className={inputCls}
                        style={inputSty}
                    />
                </div>
            )}

            {/* Mirrored chart (#838) */}
            {cell.type === 'widget' && (
                <WidgetCellEditor
                    cell={cell}
                    hostId={hostId}
                    host={host}
                    onChange={onChange}
                    onOpenDpPicker={() => onOpenDpPicker('chartDp')}
                />
            )}

            {/* Image URL / base64 */}
            {cell.type === 'image' && (
                <>
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.imageUrl')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={cell.imageUrl ?? ''}
                                onChange={(e) => onChange({ imageUrl: e.target.value || undefined })}
                                placeholder="https://… · /adapter/… · data:image/png;base64,…"
                                className={`flex-1 ${inputCls}`}
                                style={inputSty}
                            />
                            <button
                                onClick={onOpenImagePicker}
                                className="px-2 rounded-lg hover:opacity-80 shrink-0"
                                style={{
                                    background: 'var(--app-bg)',
                                    color: 'var(--text-secondary)',
                                    border: '1px solid var(--app-border)',
                                }}
                                title={t('cfg.cellEditor.pickServerFile')}
                            >
                                <FolderOpen size={13} />
                            </button>
                        </div>
                        {(cell.imageUrl ?? '').startsWith('aura-file:') && (
                            <p className="text-[10px] mt-1 truncate" style={{ color: 'var(--accent)' }}>
                                {(cell.imageUrl as string).slice('aura-file:'.length).split('/').pop()}
                            </p>
                        )}
                        {!(cell.imageUrl ?? '').startsWith('aura-file:') && (
                            <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.base64Tip')}
                            </p>
                        )}
                        <ImagePathHint className="mt-1.5" values={[cell.imageUrl]} />
                    </div>
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('bgImage.dp')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={cell.dpId ?? ''}
                                onChange={(e) => onChange({ dpId: e.target.value || undefined })}
                                placeholder={t('cfg.cellEditor.imageDpPlaceholder')}
                                className="flex-1 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                style={inputSty}
                            />
                            <button
                                onClick={() => onOpenDpPicker('dpId')}
                                className="text-xs px-2 py-1.5 rounded-lg shrink-0"
                                style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}
                                title={t('cfg.cellEditor.pickDp')}
                            >
                                <Database size={12} />
                            </button>
                        </div>
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.imageDpHint')}
                        </p>
                    </div>
                    <div className="flex gap-2">
                        <div className="flex-1">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.widthPx')}
                            </label>
                            <input
                                type="number"
                                min={1}
                                step={1}
                                value={cell.imageWidth ?? ''}
                                onChange={(e) =>
                                    onChange({ imageWidth: e.target.value ? Number(e.target.value) : undefined })
                                }
                                placeholder="auto"
                                className={inputCls}
                                style={inputSty}
                            />
                        </div>
                        <div className="flex-1">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.heightPx')}
                            </label>
                            <input
                                type="number"
                                min={1}
                                step={1}
                                value={cell.imageHeight ?? ''}
                                onChange={(e) =>
                                    onChange({ imageHeight: e.target.value ? Number(e.target.value) : undefined })
                                }
                                placeholder="auto"
                                className={inputCls}
                                style={inputSty}
                            />
                        </div>
                    </div>
                    <p className="text-[10px] -mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {t('cfg.cellEditor.sizeHint')}
                    </p>
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('menuItem.idleReturn.show')}
                        </label>
                        <div className="flex gap-1">
                            {(['contain', 'cover', 'fill'] as const).map((fit) => {
                                const active = (cell.objectFit ?? 'contain') === fit;
                                return (
                                    <button
                                        key={fit}
                                        onClick={() => onChange({ objectFit: fit === 'contain' ? undefined : fit })}
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {fit === 'contain'
                                            ? t('cfg.cellEditor.fitContain')
                                            : fit === 'cover'
                                              ? t('cfg.cellEditor.fitCover')
                                              : t('bgImage.fit.stretch')}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </>
            )}

            {/* Widget field key (for 'field' type) */}
            {cell.type === 'field' &&
                (() => {
                    const options = FIELD_OPTIONS[widgetType] ?? [];
                    const perEvent = widgetType === 'calendar';
                    const { base, index } = perEvent
                        ? splitEventKey(cell.fieldKey ?? '')
                        : { base: cell.fieldKey ?? '', index: 1 };
                    const indexed = perEvent && CALENDAR_EVENT_FIELDS.has(base);
                    // Termin 1 keeps the plain key, so grids built before the per-event
                    // fields existed stay byte-identical.
                    const commit = (nextBase: string, nextIndex: number) =>
                        onChange({
                            fieldKey:
                                perEvent && CALENDAR_EVENT_FIELDS.has(nextBase) && nextIndex > 1
                                    ? `${nextBase}${nextIndex}`
                                    : nextBase,
                        });
                    return (
                        <div>
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.widgetField')}
                            </label>
                            {options.length > 0 ? (
                                <select
                                    value={base}
                                    onChange={(e) => commit(e.target.value, index)}
                                    className={inputCls}
                                    style={inputSty}
                                >
                                    <option value="">{t('cfg.cellEditor.chooseField')}</option>
                                    {options.map(({ key, label }) => (
                                        <option key={key} value={key}>
                                            {label}
                                        </option>
                                    ))}
                                </select>
                            ) : (
                                <input
                                    type="text"
                                    value={cell.fieldKey ?? ''}
                                    onChange={(e) => onChange({ fieldKey: e.target.value })}
                                    placeholder={t('cfg.cellEditor.eg', { example: 'summary' })}
                                    className={inputCls}
                                    style={inputSty}
                                />
                            )}
                            {indexed && (
                                <div className="flex items-center gap-2 mt-1.5">
                                    <label className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                        {t('cfg.cellEditor.event')}
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={50}
                                        value={index}
                                        onChange={(e) => commit(base, Math.max(1, Number(e.target.value) || 1))}
                                        className="w-20 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                        style={inputSty}
                                    />
                                    <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                        {t('cfg.cellEditor.eventHint')}
                                    </span>
                                </div>
                            )}
                        </div>
                    );
                })()}

            {/* Component key selector */}
            {cell.type === 'component' &&
                (() => {
                    const fixedOptions = (COMPONENT_OPTIONS[widgetType] ?? []).map((o) => ({
                        key: o.key,
                        label: componentOptionLabel(o, tr),
                    }));
                    // Own status symbols ride along wherever the status row can be picked.
                    const options = fixedOptions.some((o) => o.key === 'status-badges')
                        ? [
                              ...fixedOptions,
                              ...(statusItems ?? []).map((it) => ({
                                  key: STATUS_ITEM_CELL_PREFIX + it.id,
                                  label: t('cfg.cellEditor.ownSymbol', { name: it.label || it.dp || it.id }),
                              })),
                          ]
                        : fixedOptions;
                    const perEvent = widgetType === 'calendar';
                    const { base, index } = perEvent
                        ? splitEventKey(cell.componentKey ?? '')
                        : { base: cell.componentKey ?? '', index: 1 };
                    const indexed = perEvent && CALENDAR_EVENT_COMPONENTS.has(base);
                    const commit = (nextBase: string, nextIndex: number) =>
                        onChange({
                            componentKey:
                                perEvent && CALENDAR_EVENT_COMPONENTS.has(nextBase) && nextIndex > 1
                                    ? `${nextBase}${nextIndex}`
                                    : nextBase,
                        });
                    return (
                        <>
                            <div>
                                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.actionIcon')}
                                </label>
                                <select
                                    value={base}
                                    onChange={(e) => commit(e.target.value, index)}
                                    className={inputCls}
                                    style={inputSty}
                                >
                                    <option value="">{t('cfg.cellEditor.choose')}</option>
                                    {options.map(({ key, label }) => (
                                        <option key={key} value={key}>
                                            {label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            {indexed && (
                                <div className="flex items-center gap-2">
                                    <label className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                        {t('cfg.cellEditor.event')}
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={50}
                                        value={index}
                                        onChange={(e) => commit(base, Math.max(1, Number(e.target.value) || 1))}
                                        className="w-20 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                        style={inputSty}
                                    />
                                    <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                        {t('cfg.cellEditor.eventHint')}
                                    </span>
                                </div>
                            )}
                            <div className="flex items-center gap-2">
                                <label className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                    {t('echart.controlSize')}
                                </label>
                                <input
                                    type="number"
                                    min={16}
                                    max={512}
                                    step={2}
                                    value={cell.fontSize ?? ''}
                                    onChange={(e) =>
                                        onChange({ fontSize: e.target.value ? Number(e.target.value) : undefined })
                                    }
                                    placeholder="auto"
                                    className="w-20 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                    style={inputSty}
                                />
                                <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.pxFill')}
                                </span>
                            </div>
                        </>
                    );
                })()}

            {/* DP selector (dp / switch / slider / button / state-icon / state-text / datepicker / stepper / input / progress / select) */}
            {(cell.type === 'dp' ||
                cell.type === 'switch' ||
                cell.type === 'slider' ||
                cell.type === 'button' ||
                cell.type === 'state-icon' ||
                cell.type === 'state-text' ||
                cell.type === 'datepicker' ||
                cell.type === 'stepper' ||
                cell.type === 'input' ||
                cell.type === 'progress' ||
                cell.type === 'select' ||
                cell.type === 'lastchange') && (
                <div>
                    <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('cond.srcDatapoint')}
                    </label>
                    <div className="flex gap-1">
                        <input
                            type="text"
                            value={cell.dpId ?? ''}
                            onChange={(e) => onChange({ dpId: e.target.value })}
                            placeholder={t('cfg.cellEditor.eg', { example: 'hm-rpc.0.ABC.TEMP' })}
                            className="flex-1 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                            style={inputSty}
                        />
                        <button
                            onClick={() => onOpenDpPicker('dpId')}
                            className="text-xs px-2 py-1.5 rounded-lg shrink-0"
                            style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}
                        >
                            <Database size={12} />
                        </button>
                        <JsonPathButton value={cell.dpId} onChange={(ref) => onChange({ dpId: ref })} size={12} />
                        {(cell.type === 'dp' || cell.type === 'progress') && (
                            <ValueTransformButton
                                factor={cell.valueFactor}
                                offset={cell.valueOffset}
                                presetId={cell.valueTransform}
                                timeFormat={cell.valueTimeFormat}
                                timePattern={cell.valueTimePattern}
                                allowTimeFormat={cell.type === 'dp'}
                                autoUnit={cell.valueAutoUnit}
                                autoUnitDecimals={cell.valueAutoUnitDecimals}
                                autoUnitFromSuffix
                                dpId={cell.dpId}
                                onPatch={({ unit: _unit, ...cellPatch }) => onChange(cellPatch)}
                                size={12}
                            />
                        )}
                    </div>
                    {/* The states import fills the manual list — pointless while the
                        entries come from a JSON datapoint. */}
                    {cell.type === 'select' && cell.entriesSource !== 'json' && (
                        <div className="flex items-center gap-2 mt-1">
                            <button
                                onClick={importSelectStates}
                                disabled={importing || !cell.dpId}
                                className="text-[11px] px-2 py-1 rounded-lg hover:opacity-80 disabled:opacity-40"
                                style={{
                                    background: 'var(--app-bg)',
                                    color: 'var(--text-secondary)',
                                    border: '1px solid var(--app-border)',
                                }}
                            >
                                {importing ? t('cfg.cellEditor.reading') : t('cfg.cellEditor.importStates')}
                            </button>
                            {importStatus && (
                                <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                    {importStatus}
                                </span>
                            )}
                        </div>
                    )}
                </div>
            )}

            {(cell.type === 'switch' || cell.type === 'slider') && (
                <>
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.statusDp')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={cell.statusDpId ?? ''}
                                onChange={(e) => onChange({ statusDpId: e.target.value || undefined })}
                                placeholder={
                                    cell.type === 'slider'
                                        ? t('cfg.cellEditor.eg', { example: 'mqtt.1.dimmer1.stat.Dimmer' })
                                        : t('cfg.cellEditor.eg', { example: 'mqtt.1.plug1.stat.POWER' })
                                }
                                className="flex-1 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                style={inputSty}
                            />
                            <button
                                onClick={() => onOpenDpPicker('statusDpId')}
                                className="text-xs px-2 py-1.5 rounded-lg shrink-0"
                                style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}
                            >
                                <Database size={12} />
                            </button>
                            <JsonPathButton
                                value={cell.statusDpId}
                                onChange={(ref) => onChange({ statusDpId: ref })}
                                size={12}
                            />
                        </div>
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                            {cell.type === 'slider'
                                ? t('cfg.cellEditor.statusDpSliderHint')
                                : t('cfg.cellEditor.statusDpSwitchHint')}
                        </p>
                    </div>
                    {cell.type === 'switch' && <StateEvalRow cell={cell} onChange={onChange} />}
                </>
            )}

            {cell.type === 'switch' && (
                <div>
                    <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.cellEditor.onOffValues')}
                    </label>
                    <div className="flex gap-1">
                        <input
                            type="text"
                            value={cell.trueValue ?? ''}
                            onChange={(e) => onChange({ trueValue: e.target.value || undefined })}
                            placeholder={t('cfg.cellEditor.onTrue')}
                            className={inputCls}
                            style={inputSty}
                        />
                        <input
                            type="text"
                            value={cell.falseValue ?? ''}
                            onChange={(e) => onChange({ falseValue: e.target.value || undefined })}
                            placeholder={t('cfg.cellEditor.offFalse')}
                            className={inputCls}
                            style={inputSty}
                        />
                    </div>
                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {t('cfg.cellEditor.writeValuesHint')}
                    </p>
                </div>
            )}

            {/* Switch: control mode + icons + colors */}
            {cell.type === 'switch' &&
                (() => {
                    const mode = cell.controlMode ?? 'toggle';
                    const ctrlIconSize = cell.fontSize ?? 28;
                    const momentary = !!cell.momentary;
                    const TruePrev = cell.trueIcon
                        ? getWidgetIcon(cell.trueIcon, (() => null) as unknown as LucideIcon)
                        : null;
                    const FalsePrev = cell.falseIcon
                        ? getWidgetIcon(cell.falseIcon, (() => null) as unknown as LucideIcon)
                        : null;
                    // Same fallbacks as the cell itself (CustomGridView) — a picker that
                    // showed green while the cell drew something else read as "set" (#716).
                    const trueCol = preview(cell.trueColor || cell.color, SWITCH_TRUE_DEFAULT);
                    const falseCol = preview(cell.falseColor, STATE_FALSE_DEFAULT);
                    const pickBtn = (
                        slot: 'trueIcon' | 'falseIcon',
                        Preview: LucideIcon | null,
                        name: string | undefined,
                        color: string,
                    ) => (
                        <button
                            onClick={() => onOpenIconPicker(slot)}
                            className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-colors w-full text-left"
                            style={{
                                background: 'var(--app-bg)',
                                border: '1px solid var(--app-border)',
                                color: 'var(--text-primary)',
                            }}
                        >
                            {Preview ? (
                                <Preview size={14} style={{ flexShrink: 0, color }} />
                            ) : (
                                <span style={{ width: 14, height: 14, display: 'inline-block', flexShrink: 0 }} />
                            )}
                            <span
                                className="flex-1 truncate text-[11px]"
                                style={{ color: name ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                            >
                                {name ?? t('cfg.cellEditor.pickIcon')}
                            </span>
                        </button>
                    );
                    // Button mode colours: per-state keys, falling back to the older
                    // state-independent color/buttonTextColor of existing configs.
                    const baseBg = preview(cell.color, '#3b82f6');
                    const baseFg = preview(cell.buttonTextColor, '#ffffff');
                    return (
                        <>
                            <div>
                                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.control')}
                                </label>
                                <div className="flex gap-1">
                                    {(
                                        [
                                            ['toggle', t('cfg.cellEditor.toggle')],
                                            ['checkbox', 'Checkbox'],
                                            ['icon', 'Icon'],
                                            ['image', t('widget.image')],
                                            ['button', 'Button'],
                                        ] as const
                                    ).map(([val, lbl]) => (
                                        <button
                                            key={val}
                                            onClick={() => onChange({ controlMode: val })}
                                            className="flex-1 text-[11px] py-1.5 rounded-lg transition-colors"
                                            style={{
                                                background: mode === val ? 'var(--accent)' : 'var(--app-bg)',
                                                color: mode === val ? '#fff' : 'var(--text-secondary)',
                                                border: `1px solid ${mode === val ? 'var(--accent)' : 'var(--app-border)'}`,
                                            }}
                                        >
                                            {lbl}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            {mode === 'icon' && (
                                <>
                                    <div className="flex gap-2">
                                        <div className="flex-1 min-w-0">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.iconOn')}
                                            </label>
                                            {pickBtn('trueIcon', TruePrev, cell.trueIcon, trueCol)}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.iconOff')}
                                            </label>
                                            {pickBtn('falseIcon', FalsePrev, cell.falseIcon, falseCol)}
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        <div className="flex-1">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.colorOn')}
                                            </label>
                                            <ColorPicker
                                                // The whole value, not just a hex: the
                                                // picker takes a theme colour and a
                                                // light/dark pair, and a stripped value
                                                // would be written back over the pair (#689).
                                                value={cell.trueColor || cell.color || SWITCH_TRUE_DEFAULT}
                                                onChange={(v) => onChange({ trueColor: v })}
                                                className="w-full h-7 rounded cursor-pointer border-0 p-0"
                                            />
                                        </div>
                                        <div className="flex-1">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.colorOff')}
                                            </label>
                                            <ColorPicker
                                                value={cell.falseColor || STATE_FALSE_DEFAULT}
                                                onChange={(v) => onChange({ falseColor: v })}
                                                className="w-full h-7 rounded cursor-pointer border-0 p-0"
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('cond.setIconSize')}
                                            </label>
                                            <span
                                                className="text-[11px] tabular-nums"
                                                style={{ color: 'var(--text-primary)' }}
                                            >
                                                {ctrlIconSize} px
                                            </span>
                                        </div>
                                        <input
                                            type="range"
                                            min={16}
                                            max={192}
                                            step={2}
                                            value={ctrlIconSize}
                                            onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
                                            className="w-full h-1"
                                            style={{ accentColor: 'var(--accent)' }}
                                        />
                                    </div>
                                </>
                            )}
                            {mode === 'image' && (
                                <>
                                    {(['trueImage', 'falseImage'] as const).map((slot) => (
                                        <ImageSourceField
                                            key={slot}
                                            label={
                                                slot === 'trueImage'
                                                    ? t('cfg.cellEditor.imageOn')
                                                    : t('cfg.cellEditor.imageOff')
                                            }
                                            value={cell[slot]}
                                            onChange={(v) => onChange({ [slot]: v })}
                                            placeholder={
                                                slot === 'falseImage' ? t('cfg.cellEditor.sameAsOn') : undefined
                                            }
                                        />
                                    ))}
                                    <ImagePathHint values={[cell.trueImage, cell.falseImage]} />
                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('slideshow.cfg.fit')}
                                            </label>
                                            <span
                                                className="text-[11px] tabular-nums"
                                                style={{ color: 'var(--text-primary)' }}
                                            >
                                                {ctrlIconSize} px
                                            </span>
                                        </div>
                                        <input
                                            type="range"
                                            min={16}
                                            max={192}
                                            step={2}
                                            value={ctrlIconSize}
                                            onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
                                            className="w-full h-1"
                                            style={{ accentColor: 'var(--accent)' }}
                                        />
                                    </div>
                                </>
                            )}
                            {mode === 'button' && (
                                <>
                                    <div className="flex gap-2">
                                        <div className="flex-1 min-w-0">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.labelOn')}
                                            </label>
                                            <input
                                                type="text"
                                                value={cell.trueText ?? ''}
                                                onChange={(e) => onChange({ trueText: e.target.value || undefined })}
                                                placeholder={cell.text || t('toggle.onCaps')}
                                                className={inputCls}
                                                style={inputSty}
                                            />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.labelOff')}
                                            </label>
                                            <input
                                                type="text"
                                                value={cell.falseText ?? ''}
                                                onChange={(e) => onChange({ falseText: e.target.value || undefined })}
                                                placeholder={cell.text || t('toggle.offCaps')}
                                                className={inputCls}
                                                style={inputSty}
                                            />
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        <div className="flex-1">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.bgOn')}
                                            </label>
                                            <ColorPicker
                                                value={cell.buttonTrueColor || baseBg}
                                                onChange={(v) => onChange({ buttonTrueColor: v })}
                                                className="w-full h-7 rounded cursor-pointer border-0 p-0"
                                            />
                                        </div>
                                        <div className="flex-1">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.bgOff')}
                                            </label>
                                            <ColorPicker
                                                value={cell.buttonFalseColor || baseBg}
                                                onChange={(v) => onChange({ buttonFalseColor: v })}
                                                className="w-full h-7 rounded cursor-pointer border-0 p-0"
                                            />
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        <div className="flex-1">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.textColorOn')}
                                            </label>
                                            <ColorPicker
                                                value={cell.buttonTrueTextColor || baseFg}
                                                onChange={(v) => onChange({ buttonTrueTextColor: v })}
                                                className="w-full h-7 rounded cursor-pointer border-0 p-0"
                                            />
                                        </div>
                                        <div className="flex-1">
                                            <label
                                                className="text-[11px] mb-1 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.textColorOff')}
                                            </label>
                                            <ColorPicker
                                                value={cell.buttonFalseTextColor || baseFg}
                                                onChange={(v) => onChange({ buttonFalseTextColor: v })}
                                                className="w-full h-7 rounded cursor-pointer border-0 p-0"
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('cfg.cellEditor.buttonSize')}
                                            </label>
                                            <span
                                                className="text-[11px] tabular-nums"
                                                style={{ color: 'var(--text-primary)' }}
                                            >
                                                {cell.buttonSize ?? 8} px
                                            </span>
                                        </div>
                                        <input
                                            type="range"
                                            min={2}
                                            max={40}
                                            step={1}
                                            value={cell.buttonSize ?? 8}
                                            onChange={(e) => onChange({ buttonSize: Number(e.target.value) })}
                                            className="w-full h-1"
                                            style={{ accentColor: 'var(--accent)' }}
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="text-[11px] block mb-1"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.cellEditor.buttonWidth')}
                                        </label>
                                        <select
                                            value={cell.buttonWidth ?? 'auto'}
                                            onChange={(e) =>
                                                onChange({
                                                    buttonWidth: e.target.value as CustomCell['buttonWidth'],
                                                })
                                            }
                                            className={inputCls}
                                            style={inputSty}
                                        >
                                            <option value="auto">{t('cfg.cellEditor.widthAuto')}</option>
                                            <option value="full">{t('cfg.cellEditor.widthFull')}</option>
                                            <option value="uniform">{t('cfg.cellEditor.widthUniform')}</option>
                                        </select>
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('cond.styleFontSize')}
                                            </label>
                                            <span
                                                className="text-[11px] tabular-nums"
                                                style={{ color: 'var(--text-primary)' }}
                                            >
                                                {cell.fontSize ?? 12} px
                                            </span>
                                        </div>
                                        <input
                                            type="range"
                                            min={8}
                                            max={48}
                                            step={1}
                                            value={cell.fontSize ?? 12}
                                            onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
                                            className="w-full h-1"
                                            style={{ accentColor: 'var(--accent)' }}
                                        />
                                    </div>
                                </>
                            )}
                            <div>
                                <div className="flex items-center justify-between">
                                    <div>
                                        <label
                                            className="text-[11px] font-medium"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.cellEditor.momentary')}
                                        </label>
                                        <p
                                            className="text-[10px]"
                                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                        >
                                            {t('cfg.cellEditor.momentaryHint')}
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => onChange({ momentary: !momentary })}
                                        className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                        style={{ background: momentary ? 'var(--accent)' : 'var(--app-border)' }}
                                    >
                                        <span
                                            className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                            style={{ left: momentary ? '18px' : '2px' }}
                                        />
                                    </button>
                                </div>
                                {momentary && (
                                    <div className="mt-2">
                                        <label
                                            className="text-[11px] mb-1 block"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.cellEditor.momentaryDelay')}
                                        </label>
                                        <input
                                            type="number"
                                            min={50}
                                            step={50}
                                            value={cell.momentaryDelay ?? ''}
                                            onChange={(e) =>
                                                onChange({
                                                    momentaryDelay:
                                                        e.target.value === '' ? undefined : Number(e.target.value),
                                                })
                                            }
                                            placeholder="500"
                                            className={inputCls}
                                            style={inputSty}
                                        />
                                    </div>
                                )}
                            </div>
                            <div>
                                <div className="flex items-center justify-between">
                                    <div>
                                        <label
                                            className="text-[11px] font-medium"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.cellEditor.confirm')}
                                        </label>
                                        <p
                                            className="text-[10px]"
                                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                        >
                                            {t('cfg.cellEditor.confirmHint')}
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => onChange({ confirmAction: !cell.confirmAction })}
                                        className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                        style={{
                                            background: cell.confirmAction ? 'var(--accent)' : 'var(--app-border)',
                                        }}
                                    >
                                        <span
                                            className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                            style={{ left: cell.confirmAction ? '18px' : '2px' }}
                                        />
                                    </button>
                                </div>
                                {cell.confirmAction && (
                                    <div className="mt-2">
                                        <label
                                            className="text-[11px] mb-1 block"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.cellEditor.confirmText')}
                                        </label>
                                        <input
                                            type="text"
                                            value={cell.confirmText ?? ''}
                                            onChange={(e) => onChange({ confirmText: e.target.value || undefined })}
                                            placeholder={t('widget.confirm.defaultPrompt')}
                                            className={inputCls}
                                            style={inputSty}
                                        />
                                    </div>
                                )}
                            </div>
                        </>
                    );
                })()}

            {/* Slider min/max/step */}
            {cell.type === 'slider' && (
                <div className="flex gap-2">
                    {(
                        [
                            { key: 'min', label: 'Min', def: 0 },
                            { key: 'max', label: 'Max', def: 100 },
                            { key: 'step', label: 'Step', def: 1 },
                        ] as const
                    ).map(({ key, label, def }) => (
                        <div key={key} className="flex-1">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {label}
                            </label>
                            <input
                                type="number"
                                value={(cell as unknown as Record<string, number | undefined>)[key] ?? ''}
                                onChange={(e) =>
                                    onChange({
                                        [key]: e.target.value === '' ? undefined : Number(e.target.value),
                                    } as Partial<CustomCell>)
                                }
                                placeholder={String(def)}
                                className={inputCls}
                                style={inputSty}
                            />
                        </div>
                    ))}
                </div>
            )}

            {/* Slider: Stil + Orientierung + Balkengröße */}
            {cell.type === 'slider' && (
                <div className="flex flex-col gap-2">
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('wf.edit.style')}
                        </label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['false', t('wf.edit.layout.standard')],
                                    ['true', t('echart.bar')],
                                ] as const
                            ).map(([val, lbl]) => {
                                const active = val === 'true' ? !!cell.barStyle : !cell.barStyle;
                                return (
                                    <button
                                        key={val}
                                        onClick={() => onChange({ barStyle: val === 'true' })}
                                        className="flex-1 text-[11px] py-1.5 rounded-lg transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {lbl}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('settings.frontend.layoutDrawerItemAlign')}
                        </label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['horizontal', 'Horizontal'],
                                    ['vertical', t('sl.style.vertical')],
                                ] as const
                            ).map(([val, lbl]) => {
                                const active = (cell.orientation ?? 'horizontal') === val;
                                return (
                                    <button
                                        key={val}
                                        onClick={() => onChange({ orientation: val })}
                                        className="flex-1 text-[11px] py-1.5 rounded-lg transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {lbl}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    {cell.barStyle && (
                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.barSize')}
                                </label>
                                <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-primary)' }}>
                                    {cell.barSize ?? 100}%
                                </span>
                            </div>
                            <input
                                type="range"
                                min={10}
                                max={100}
                                step={5}
                                value={cell.barSize ?? 100}
                                onChange={(e) => onChange({ barSize: Number(e.target.value) })}
                                className="w-full h-1"
                                style={{ accentColor: 'var(--accent)' }}
                            />
                        </div>
                    )}
                    {/* Skala: Zahlen entlang der Spur, ersetzt keine Wert-Anzeige */}
                    <div className="flex items-center justify-between">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('sl.fields.scale')}
                        </label>
                        <button
                            onClick={() => onChange({ showScale: cell.showScale ? undefined : true })}
                            className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                            style={{ background: cell.showScale ? 'var(--accent)' : 'var(--app-border)' }}
                        >
                            <span
                                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                style={{ left: cell.showScale ? '18px' : '2px' }}
                            />
                        </button>
                    </div>
                    {cell.showScale && (
                        <>
                            <div>
                                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.scaleEvery')}
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    value={cell.scaleLabelEvery ?? ''}
                                    onChange={(e) =>
                                        onChange({
                                            scaleLabelEvery: e.target.value === '' ? undefined : Number(e.target.value),
                                        })
                                    }
                                    placeholder="auto"
                                    className={inputCls}
                                    style={inputSty}
                                />
                            </div>
                            <div className="flex items-center justify-between">
                                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('sl.style.scaleTicks')}
                                </label>
                                <button
                                    onClick={() =>
                                        onChange({ scaleTicks: cell.scaleTicks === false ? undefined : false })
                                    }
                                    className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                    style={{
                                        background: cell.scaleTicks !== false ? 'var(--accent)' : 'var(--app-border)',
                                    }}
                                >
                                    <span
                                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                        style={{ left: cell.scaleTicks !== false ? '18px' : '2px' }}
                                    />
                                </button>
                            </div>
                        </>
                    )}
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('widget.value')}
                        </label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['none', t('common.off')],
                                    ['left', t('wf.edit.alignLeft')],
                                    ['right', t('wf.edit.alignRight')],
                                    ['top', t('settings.frontend.layoutDrawerItemPosTop')],
                                    ['bottom', t('settings.frontend.layoutDrawerItemPosBottom')],
                                ] as const
                            ).map(([val, lbl]) => {
                                const active = (cell.valuePosition ?? 'none') === val;
                                return (
                                    <button
                                        key={val}
                                        onClick={() => onChange({ valuePosition: val })}
                                        className="flex-1 text-[11px] py-1.5 rounded-lg transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {lbl}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    {/* Dezimalstellen / 1000er-Trennzeichen — only relevant when the value display is on */}
                    {(cell.valuePosition ?? 'none') !== 'none' && (
                        <ValueFormatRow decimals={cell.decimals} numberFormat={cell.numberFormat} onChange={onChange} />
                    )}
                </div>
            )}

            {/* Button label + payload (deprecated — use 'Schalter (DP)' → Button mode) */}
            {cell.type === 'button' && (
                <>
                    <p
                        className="text-[10px] rounded-lg px-2 py-1.5"
                        style={{
                            color: 'var(--text-secondary)',
                            background: 'var(--app-bg)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        {t('cfg.cellEditor.deprecatedHint')}
                    </p>
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cond.partLabel')}
                        </label>
                        <input
                            type="text"
                            value={cell.text ?? ''}
                            onChange={(e) => onChange({ text: e.target.value })}
                            placeholder={t('cfg.cellEditor.eg', { example: 'AUS' })}
                            className={inputCls}
                            style={inputSty}
                        />
                    </div>
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.sendValue')}
                        </label>
                        <input
                            type="text"
                            value={cell.sendValue ?? ''}
                            onChange={(e) => onChange({ sendValue: e.target.value })}
                            placeholder={t('cfg.cellEditor.eg', { example: 'true' })}
                            className={inputCls}
                            style={inputSty}
                        />
                    </div>
                </>
            )}

            {/* Icon name (static icon) */}
            {cell.type === 'icon' &&
                (() => {
                    const iconName = cell.iconName;
                    const Preview = iconName ? getWidgetIcon(iconName, (() => null) as unknown as LucideIcon) : null;
                    return (
                        <div>
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                Icon
                            </label>
                            <button
                                onClick={() => onOpenIconPicker('iconName')}
                                className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-colors w-full text-left"
                                style={{
                                    background: 'var(--app-bg)',
                                    border: '1px solid var(--app-border)',
                                    color: 'var(--text-primary)',
                                }}
                            >
                                {Preview ? (
                                    <Preview
                                        size={14}
                                        style={{ flexShrink: 0, color: cell.color || 'var(--text-primary)' }}
                                    />
                                ) : (
                                    <span style={{ width: 14, height: 14, display: 'inline-block', flexShrink: 0 }} />
                                )}
                                <span
                                    className="flex-1 truncate text-[11px]"
                                    style={{ color: iconName ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                                >
                                    {iconName ?? t('cfg.cellEditor.pickIcon')}
                                </span>
                            </button>
                            <div className="mt-2">
                                <IconSizeRow cell={cell} onChange={onChange} />
                            </div>
                        </div>
                    );
                })()}

            {/* State-icon: true/false icons & colors */}
            {cell.type === 'state-icon' &&
                (() => {
                    const TruePrev = cell.trueIcon
                        ? getWidgetIcon(cell.trueIcon, (() => null) as unknown as LucideIcon)
                        : null;
                    const FalsePrev = cell.falseIcon
                        ? getWidgetIcon(cell.falseIcon, (() => null) as unknown as LucideIcon)
                        : null;
                    // Same fallbacks as StateIconCellView — see the switch above (#716).
                    const trueCol = preview(cell.trueColor || cell.color, STATE_ICON_TRUE_DEFAULT);
                    const falseCol = preview(cell.falseColor || cell.color, STATE_FALSE_DEFAULT);
                    const pickBtn = (
                        slot: 'trueIcon' | 'falseIcon',
                        Preview: LucideIcon | null,
                        name: string | undefined,
                        color: string,
                    ) => (
                        <button
                            onClick={() => onOpenIconPicker(slot)}
                            className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-colors w-full text-left"
                            style={{
                                background: 'var(--app-bg)',
                                border: '1px solid var(--app-border)',
                                color: 'var(--text-primary)',
                            }}
                        >
                            {Preview ? (
                                <Preview size={14} style={{ flexShrink: 0, color }} />
                            ) : (
                                <span style={{ width: 14, height: 14, display: 'inline-block', flexShrink: 0 }} />
                            )}
                            <span
                                className="flex-1 truncate text-[11px]"
                                style={{ color: name ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                            >
                                {name ?? t('cfg.cellEditor.pickIcon')}
                            </span>
                        </button>
                    );
                    const stateMode = cell.stateMode ?? 'boolean';
                    return (
                        <>
                            {/* Active-state detection: boolean vs. operator/value comparison (issue #467) */}
                            <StateEvalRow cell={cell} onChange={onChange} />
                            <div className="flex gap-2">
                                <div className="flex-1 min-w-0">
                                    <label
                                        className="text-[11px] mb-1 block"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {stateMode === 'condition'
                                            ? t('cfg.cellEditor.iconActive')
                                            : t('cfg.cellEditor.iconTrue')}
                                    </label>
                                    {pickBtn('trueIcon', TruePrev, cell.trueIcon, trueCol)}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <label
                                        className="text-[11px] mb-1 block"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {stateMode === 'condition'
                                            ? t('cfg.cellEditor.iconInactive')
                                            : t('cfg.cellEditor.iconFalse')}
                                    </label>
                                    {pickBtn('falseIcon', FalsePrev, cell.falseIcon, falseCol)}
                                </div>
                            </div>
                            <div className="flex gap-2">
                                <div className="flex-1">
                                    <label
                                        className="text-[11px] mb-1 block"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('cfg.cellEditor.colorOnLc')}
                                    </label>
                                    <ColorPicker
                                        value={cell.trueColor || cell.color || STATE_ICON_TRUE_DEFAULT}
                                        onChange={(v) => onChange({ trueColor: v })}
                                        className="w-full h-7 rounded cursor-pointer border-0 p-0"
                                    />
                                </div>
                                <div className="flex-1">
                                    <label
                                        className="text-[11px] mb-1 block"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('cfg.cellEditor.colorOffLc')}
                                    </label>
                                    <ColorPicker
                                        value={cell.falseColor || cell.color || STATE_FALSE_DEFAULT}
                                        onChange={(v) => onChange({ falseColor: v })}
                                        className="w-full h-7 rounded cursor-pointer border-0 p-0"
                                    />
                                </div>
                            </div>
                            <IconSizeRow cell={cell} onChange={onChange} />
                        </>
                    );
                })()}

            {/* Stepper / Progress: min / max / step */}
            {(cell.type === 'stepper' || cell.type === 'progress') && (
                <div className="flex gap-2">
                    {(
                        [
                            { key: 'min', label: 'Min', def: 0 },
                            { key: 'max', label: 'Max', def: 100 },
                            ...(cell.type === 'stepper' ? [{ key: 'step', label: 'Step', def: 1 }] : []),
                        ] as const
                    ).map(({ key, label, def }) => (
                        <div key={key} className="flex-1">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {label}
                            </label>
                            <input
                                type="number"
                                value={(cell as unknown as Record<string, number | undefined>)[key] ?? ''}
                                onChange={(e) =>
                                    onChange({
                                        [key]: e.target.value === '' ? undefined : Number(e.target.value),
                                    } as Partial<CustomCell>)
                                }
                                placeholder={String(def)}
                                className={inputCls}
                                style={inputSty}
                            />
                        </div>
                    ))}
                </div>
            )}

            {/* Progress: orientation + bar size + show-value */}
            {cell.type === 'progress' && (
                <div className="flex flex-col gap-2">
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('settings.frontend.layoutDrawerItemAlign')}
                        </label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['horizontal', 'Horizontal'],
                                    ['vertical', t('sl.style.vertical')],
                                ] as const
                            ).map(([val, lbl]) => {
                                const active = (cell.orientation ?? 'horizontal') === val;
                                return (
                                    <button
                                        key={val}
                                        onClick={() => onChange({ orientation: val })}
                                        className="flex-1 text-[11px] py-1.5 rounded-lg transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {lbl}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.barSize')}
                            </label>
                            <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-primary)' }}>
                                {cell.barSize ?? 100}%
                            </span>
                        </div>
                        <input
                            type="range"
                            min={10}
                            max={100}
                            step={5}
                            value={cell.barSize ?? 100}
                            onChange={(e) => onChange({ barSize: Number(e.target.value) })}
                            className="w-full h-1"
                            style={{ accentColor: 'var(--accent)' }}
                        />
                    </div>
                    <div className="flex items-center justify-between">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('echart.refShowValue')}
                        </label>
                        <button
                            onClick={() => onChange({ showValue: !cell.showValue })}
                            className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                            style={{ background: cell.showValue ? 'var(--accent)' : 'var(--app-border)' }}
                        >
                            <span
                                className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                style={{ left: cell.showValue ? '14px' : '2px' }}
                            />
                        </button>
                    </div>
                    {/* Same block as the fill widget's bar layout (#719, #720). */}
                    <BarValueFields
                        showValue={!!cell.showValue}
                        placement={cell.valuePlacement ?? 'inside'}
                        fillColor={cell.color || undefined}
                        fillFallback="var(--accent)"
                        onFillColor={(v) => onChange({ color: v ?? '' })}
                        trackColor={cell.trackColor}
                        trackFallback="var(--app-bg)"
                        valueFilledColor={cell.valueFilledColor}
                        valueEmptyColor={cell.valueEmptyColor}
                        onChange={onChange}
                    />
                </div>
            )}

            {/* Input: text / number mode + min/max/step for number */}
            {cell.type === 'input' && (
                <>
                    <div className="flex items-center justify-between">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.multiline')}
                        </label>
                        <button
                            onClick={() => onChange({ multiline: cell.multiline ? undefined : true })}
                            className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                            style={{ background: cell.multiline ? 'var(--accent)' : 'var(--app-border)' }}
                        >
                            <span
                                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                style={{ left: cell.multiline ? '18px' : '2px' }}
                            />
                        </button>
                    </div>
                    <div className="flex gap-2">
                        <div style={{ flex: '2 1 0%', minWidth: 0 }}>
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.placeholder')}
                            </label>
                            <input
                                type="text"
                                value={cell.text ?? ''}
                                onChange={(e) => onChange({ text: e.target.value || undefined })}
                                placeholder="optional"
                                className={inputCls}
                                style={inputSty}
                            />
                        </div>
                        {/* Leer = keine Einheit — die Zelle sieht dann aus wie bisher. */}
                        <div style={{ flex: '1 1 0%', minWidth: 0 }}>
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('wf.edit.unit')}
                            </label>
                            <input
                                type="text"
                                value={cell.inputUnit ?? ''}
                                onChange={(e) => onChange({ inputUnit: e.target.value || undefined })}
                                placeholder={t('cfg.cellEditor.eg', { example: '°C' })}
                                className={inputCls}
                                style={inputSty}
                            />
                        </div>
                    </div>
                    {!cell.multiline && (
                        <div>
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.inputMode')}
                            </label>
                            <div className="flex gap-1">
                                {(
                                    [
                                        ['text', 'Text'],
                                        ['number', t('endpoints.dp.typeNum')],
                                    ] as const
                                ).map(([val, lbl]) => {
                                    const active = (cell.inputMode ?? 'text') === val;
                                    return (
                                        <button
                                            key={val}
                                            onClick={() => onChange({ inputMode: val })}
                                            className="flex-1 text-[11px] py-1.5 rounded-lg transition-colors"
                                            style={{
                                                background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                color: active ? '#fff' : 'var(--text-secondary)',
                                                border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                            }}
                                        >
                                            {lbl}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                    {/* Zahl-Optionen — visuell als Untergruppe von "Zahl" */}
                    {cell.inputMode === 'number' && !cell.multiline && (
                        <div
                            className="flex gap-2"
                            style={{ borderLeft: '2px solid var(--app-border)', paddingLeft: 10, marginLeft: 2 }}
                        >
                            {(
                                [
                                    { key: 'min', label: 'Min', def: '' },
                                    { key: 'max', label: 'Max', def: '' },
                                    { key: 'step', label: 'Step', def: 1 },
                                ] as const
                            ).map(({ key, label, def }) => (
                                <div key={key} className="flex-1">
                                    <label
                                        className="text-[11px] mb-1 block"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {label}
                                    </label>
                                    <input
                                        type="number"
                                        value={(cell as unknown as Record<string, number | undefined>)[key] ?? ''}
                                        onChange={(e) =>
                                            onChange({
                                                [key]: e.target.value === '' ? undefined : Number(e.target.value),
                                            } as Partial<CustomCell>)
                                        }
                                        placeholder={String(def)}
                                        className={inputCls}
                                        style={inputSty}
                                    />
                                </div>
                            ))}
                        </div>
                    )}
                    {/* Schreib-Modus */}
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.submitMode')}
                        </label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['submit', t('cfg.cellEditor.submitOnConfirm')],
                                    ['live', t('cfg.cellEditor.submitLive')],
                                ] as const
                            ).map(([val, lbl]) => {
                                const active = (cell.submitMode ?? 'submit') === val;
                                return (
                                    <button
                                        key={val}
                                        onClick={() => onChange({ submitMode: val === 'submit' ? undefined : val })}
                                        className="flex-1 text-[10px] py-1.5 px-2 rounded-lg transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {lbl}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    {/* Submit-Modus-Optionen — visuell als Untergruppe von "Nach Bestätigung" */}
                    {(cell.submitMode ?? 'submit') === 'submit' && (
                        <div
                            className="flex flex-col gap-2"
                            style={{ borderLeft: '2px solid var(--app-border)', paddingLeft: 10, marginLeft: 2 }}
                        >
                            <div className="flex items-center justify-between">
                                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.showSubmit')}
                                </label>
                                <button
                                    onClick={() =>
                                        onChange({ showSubmit: cell.showSubmit === false ? undefined : false })
                                    }
                                    className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                    style={{
                                        background: cell.showSubmit !== false ? 'var(--accent)' : 'var(--app-border)',
                                    }}
                                >
                                    <span
                                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                        style={{ left: cell.showSubmit !== false ? '18px' : '2px' }}
                                    />
                                </button>
                            </div>
                            <div className="flex items-center justify-between">
                                <div>
                                    <label
                                        className="text-[11px] font-medium"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('cfg.cellEditor.clearAfterSubmit')}
                                    </label>
                                    <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                        {t('cfg.cellEditor.clearAfterSubmitHint')}
                                    </p>
                                </div>
                                <button
                                    onClick={() =>
                                        onChange({ clearAfterSubmit: cell.clearAfterSubmit ? undefined : true })
                                    }
                                    className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                    style={{
                                        background: cell.clearAfterSubmit ? 'var(--accent)' : 'var(--app-border)',
                                    }}
                                >
                                    <span
                                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                        style={{ left: cell.clearAfterSubmit ? '18px' : '2px' }}
                                    />
                                </button>
                            </div>
                            <div>
                                <div className="flex items-center justify-between">
                                    <div>
                                        <label
                                            className="text-[11px] font-medium"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.cellEditor.confirm')}
                                        </label>
                                        <p
                                            className="text-[10px]"
                                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                        >
                                            {t('cfg.cellEditor.confirmHint')}
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => onChange({ confirmAction: !cell.confirmAction })}
                                        className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                        style={{
                                            background: cell.confirmAction ? 'var(--accent)' : 'var(--app-border)',
                                        }}
                                    >
                                        <span
                                            className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                            style={{ left: cell.confirmAction ? '18px' : '2px' }}
                                        />
                                    </button>
                                </div>
                                {cell.confirmAction && (
                                    <div
                                        className="mt-2"
                                        style={{
                                            borderLeft: '2px solid var(--app-border)',
                                            paddingLeft: 10,
                                            marginLeft: 2,
                                        }}
                                    >
                                        <label
                                            className="text-[11px] mb-1 block"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.cellEditor.confirmText')}
                                        </label>
                                        <input
                                            type="text"
                                            value={cell.confirmText ?? ''}
                                            onChange={(e) => onChange({ confirmText: e.target.value || undefined })}
                                            placeholder={t('cfg.cellEditor.confirmSend')}
                                            className={inputCls}
                                            style={inputSty}
                                        />
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                    {/* Textausrichtung */}
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.textAlign')}
                        </label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['left', t('wf.edit.alignLeft')],
                                    ['center', t('cfg.cellEditor.centered')],
                                    ['right', t('wf.edit.alignRight')],
                                ] as const
                            ).map(([val, lbl]) => {
                                const active = (cell.align ?? 'left') === val;
                                return (
                                    <button
                                        key={val}
                                        onClick={() => onChange({ align: val })}
                                        className="flex-1 text-[10px] py-1.5 px-2 rounded-lg transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {lbl}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </>
            )}

            {/* State-Text: trueText / falseText + colors */}
            {cell.type === 'state-text' && (
                <>
                    <StateEvalRow cell={cell} onChange={onChange} />
                    <div className="flex gap-2">
                        <div className="flex-1 min-w-0">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.textTrue')}
                            </label>
                            <input
                                type="text"
                                value={cell.trueText ?? ''}
                                onChange={(e) => onChange({ trueText: e.target.value })}
                                placeholder={t('cfg.cellEditor.eg', { example: 'AN' })}
                                className={inputCls}
                                style={inputSty}
                            />
                        </div>
                        <div className="flex-1 min-w-0">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.textFalse')}
                            </label>
                            <input
                                type="text"
                                value={cell.falseText ?? ''}
                                onChange={(e) => onChange({ falseText: e.target.value })}
                                placeholder={t('cfg.cellEditor.eg', { example: 'AUS' })}
                                className={inputCls}
                                style={inputSty}
                            />
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <div className="flex-1">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.colorOnLc')}
                            </label>
                            <ColorPicker
                                value={cell.trueColor || '#22c55e'}
                                onChange={(v) => onChange({ trueColor: v })}
                                className="w-full h-7 rounded cursor-pointer border-0 p-0"
                            />
                        </div>
                        <div className="flex-1">
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.colorOffLc')}
                            </label>
                            <ColorPicker
                                value={cell.falseColor || '#64748b'}
                                onChange={(v) => onChange({ falseColor: v })}
                                className="w-full h-7 rounded cursor-pointer border-0 p-0"
                            />
                        </div>
                    </div>
                </>
            )}

            {/* Select: entries (manual list or JSON datapoint) + presentation toggles */}
            {cell.type === 'select' &&
                (() => {
                    const entries = cell.entries ?? [];
                    const fromJson = cell.entriesSource === 'json';
                    const update = (next: NonNullable<CustomCell['entries']>) => onChange({ entries: next });
                    const patchEntry = (i: number, patch: Partial<NonNullable<CustomCell['entries']>[number]>) =>
                        update(entries.map((e, idx) => (idx === i ? { ...e, ...patch } : e)));
                    const addEntry = () => update([...entries, { value: String(entries.length), label: '' }]);
                    // Wert-Spalte wächst mit dem längsten Wert (#679): 60 px reichten
                    // nur für Zahlen, Text-Werte waren abgeschnitten. Höchstens die
                    // halbe Zeile, damit das Label nicht verschwindet.
                    const longestValue = Math.max(0, ...entries.map((e) => String(e.value ?? '').length));
                    const valueColWidth = `min(50%, ${Math.max(60, Math.round(longestValue * 6.4) + 18)}px)`;
                    const removeEntry = (i: number) => update(entries.filter((_, idx) => idx !== i));
                    const moveEntry = (i: number, dir: -1 | 1) => {
                        const j = i + dir;
                        if (j < 0 || j >= entries.length) return;
                        const next = [...entries];
                        [next[i], next[j]] = [next[j], next[i]];
                        update(next);
                    };
                    return (
                        <>
                            {/* Herkunft der Einträge — Liste oder JSON-Datenpunkt (#615),
                                dieselben Optionen wie beim Auswahlfeld-Widget. */}
                            <div className="flex items-center justify-between gap-2">
                                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.entries')}
                                </label>
                                <div
                                    className="flex rounded-lg overflow-hidden shrink-0"
                                    style={{ border: '1px solid var(--app-border)' }}
                                >
                                    {(
                                        [
                                            { key: 'manual', label: t('trashSchedule.cfg.manual') },
                                            { key: 'json', label: t('cfg.cellEditor.jsonDp') },
                                        ] as const
                                    ).map(({ key, label }) => {
                                        const active = (fromJson ? 'json' : 'manual') === key;
                                        return (
                                            <button
                                                key={key}
                                                onClick={() => onChange({ entriesSource: key })}
                                                className="text-[10px] px-2 py-1 transition-colors"
                                                style={{
                                                    background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                    color: active ? '#fff' : 'var(--text-secondary)',
                                                    border: 'none',
                                                }}
                                            >
                                                {label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {fromJson && (
                                <EnumJsonSourceSection
                                    dp={cell.entriesDp ?? ''}
                                    keys={{
                                        value: cell.entriesValueKey,
                                        label: cell.entriesLabelKey,
                                        color: cell.entriesColorKey,
                                        icon: cell.entriesIconKey,
                                        image: cell.entriesImageKey,
                                    }}
                                    onDpChange={(dp) => onChange({ entriesDp: dp })}
                                    onKeyChange={(field, v) => onChange({ [ENTRY_KEY_OPTION[field]]: v })}
                                    compact
                                />
                            )}

                            {!fromJson && (
                                <div>
                                    <div className="mb-1">
                                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                            {t('cfg.cellEditor.valueToEntry', { n: entries.length })}
                                        </label>
                                    </div>
                                    {entries.length === 0 && (
                                        <p
                                            className="text-[10px]"
                                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                        >
                                            {t('cfg.cellEditor.entriesHint')}
                                        </p>
                                    )}
                                    <div className="flex flex-col gap-1">
                                        {entries.map((e, i) => {
                                            const EntryIcon = e.icon ? getWidgetIcon(e.icon, HelpCircle) : null;
                                            return (
                                                <div key={i} className="flex items-center gap-1">
                                                    <input
                                                        type="text"
                                                        value={e.value}
                                                        onChange={(ev) => patchEntry(i, { value: ev.target.value })}
                                                        placeholder={t('cond.value')}
                                                        className="text-xs rounded-lg px-2 py-1 focus:outline-none"
                                                        style={{ ...inputSty, width: valueColWidth, flexShrink: 0 }}
                                                    />
                                                    <button
                                                        onClick={() => setEntryIconPicker(i)}
                                                        title={
                                                            e.icon ? `Icon: ${e.icon}` : t('cfg.cellEditor.pickIcon')
                                                        }
                                                        className="h-7 w-7 rounded flex items-center justify-center shrink-0"
                                                        style={{
                                                            background: 'var(--app-bg)',
                                                            border: '1px solid var(--app-border)',
                                                            color: e.icon
                                                                ? 'var(--text-primary)'
                                                                : 'var(--text-secondary)',
                                                        }}
                                                    >
                                                        {EntryIcon ? (
                                                            <EntryIcon size={14} />
                                                        ) : (
                                                            <HelpCircle size={14} style={{ opacity: 0.4 }} />
                                                        )}
                                                    </button>
                                                    {e.icon && (
                                                        <button
                                                            onClick={() => patchEntry(i, { icon: undefined })}
                                                            title={t('cfg.cond.removeIcon')}
                                                            className="text-[10px] px-1 py-1 rounded shrink-0"
                                                            style={{
                                                                background: 'var(--app-bg)',
                                                                color: 'var(--text-secondary)',
                                                                border: '1px solid var(--app-border)',
                                                            }}
                                                        >
                                                            ×
                                                        </button>
                                                    )}
                                                    <input
                                                        type="text"
                                                        value={e.label}
                                                        onChange={(ev) => patchEntry(i, { label: ev.target.value })}
                                                        placeholder="Label"
                                                        className="flex-1 min-w-0 text-xs rounded-lg px-2 py-1 focus:outline-none"
                                                        style={inputSty}
                                                    />
                                                    <ColorPicker
                                                        value={e.color || '#ffffff'}
                                                        onChange={(v) => patchEntry(i, { color: v })}
                                                        title={t('cfg.cellEditor.colorOptional')}
                                                        className="h-7 w-7 rounded cursor-pointer border-0 p-0 shrink-0"
                                                    />
                                                    {e.color && (
                                                        <button
                                                            onClick={() => patchEntry(i, { color: undefined })}
                                                            title={t('cfg.cellEditor.colorReset')}
                                                            className="text-[10px] px-1 py-1 rounded shrink-0"
                                                            style={{
                                                                background: 'var(--app-bg)',
                                                                color: 'var(--text-secondary)',
                                                                border: '1px solid var(--app-border)',
                                                            }}
                                                        >
                                                            ×
                                                        </button>
                                                    )}
                                                    <div className="flex flex-col shrink-0">
                                                        <button
                                                            onClick={() => moveEntry(i, -1)}
                                                            disabled={i === 0}
                                                            className="text-[9px] leading-none px-1"
                                                            style={{
                                                                color: 'var(--text-secondary)',
                                                                opacity: i === 0 ? 0.3 : 1,
                                                            }}
                                                        >
                                                            ▲
                                                        </button>
                                                        <button
                                                            onClick={() => moveEntry(i, 1)}
                                                            disabled={i === entries.length - 1}
                                                            className="text-[9px] leading-none px-1"
                                                            style={{
                                                                color: 'var(--text-secondary)',
                                                                opacity: i === entries.length - 1 ? 0.3 : 1,
                                                            }}
                                                        >
                                                            ▼
                                                        </button>
                                                    </div>
                                                    <button
                                                        onClick={() => removeEntry(i)}
                                                        title={t('cfg.cellEditor.deleteEntry')}
                                                        className="text-[11px] px-1.5 py-1 rounded shrink-0"
                                                        style={{
                                                            background: 'var(--app-bg)',
                                                            color: 'var(--text-secondary)',
                                                            border: '1px solid var(--app-border)',
                                                        }}
                                                    >
                                                        ✕
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <button
                                        onClick={addEntry}
                                        className="w-full mt-1 text-[11px] py-1.5 rounded-lg hover:opacity-80 flex items-center justify-center gap-1"
                                        style={{
                                            background: 'var(--app-bg)',
                                            color: 'var(--text-secondary)',
                                            border: '1px dashed var(--app-border)',
                                        }}
                                    >
                                        <Plus size={12} /> {t('cfg.cellEditor.addEntries')}
                                    </button>
                                    {entryIconPicker !== null && entries[entryIconPicker] && (
                                        <IconPickerModal
                                            current={entries[entryIconPicker].icon ?? ''}
                                            onSelect={(name) => {
                                                patchEntry(entryIconPicker, { icon: name || undefined });
                                                setEntryIconPicker(null);
                                            }}
                                            onClose={() => setEntryIconPicker(null)}
                                        />
                                    )}
                                </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('menuItem.idleReturn.show')}
                                </label>
                                <div
                                    className="aura-select-display flex rounded-lg overflow-hidden shrink-0"
                                    style={{ border: '1px solid var(--app-border)' }}
                                >
                                    {(
                                        [
                                            { key: 'dropdown', label: 'Dropdown' },
                                            { key: 'circle', label: t('wf.edit.layout.circle') },
                                        ] as const
                                    ).map(({ key, label }) => {
                                        const active = (cell.selectDisplay ?? 'dropdown') === key;
                                        return (
                                            <button
                                                key={key}
                                                onClick={() =>
                                                    onChange({ selectDisplay: key === 'dropdown' ? undefined : key })
                                                }
                                                className="text-[10px] px-2 py-1 transition-colors"
                                                style={{
                                                    background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                    color: active ? '#fff' : 'var(--text-secondary)',
                                                    border: 'none',
                                                }}
                                            >
                                                {label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                            {cell.selectDisplay === 'circle' && (
                                <div className="aura-select-circle space-y-2">
                                    <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                        {t('cfg.cellEditor.circleHint')}
                                    </p>
                                    <div className="aura-select-circle-value">
                                        <label
                                            className="text-[11px] mb-1 block"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.cellEditor.circlePrimary')}
                                        </label>
                                        <select
                                            value={cell.circlePrimary === 'dp' ? 'dp' : 'entry'}
                                            onChange={(e) =>
                                                onChange({
                                                    circlePrimary: e.target.value === 'dp' ? 'dp' : undefined,
                                                })
                                            }
                                            className={inputCls}
                                            style={inputSty}
                                        >
                                            <option value="entry">{t('cfg.cellEditor.circlePrimaryEntry')}</option>
                                            <option value="dp">{t('cfg.cellEditor.circlePrimaryDp')}</option>
                                        </select>
                                        <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                                            {cell.circlePrimary === 'dp'
                                                ? t('cfg.cellEditor.circlePrimaryDpHint')
                                                : t('cfg.cellEditor.circlePrimaryEntryHint')}
                                        </p>
                                    </div>
                                    {cell.circlePrimary === 'dp' && (
                                        <div className="aura-select-circle-value-dp">
                                            <div className="flex gap-1">
                                                <input
                                                    type="text"
                                                    value={cell.circleValueDp ?? ''}
                                                    onChange={(e) =>
                                                        onChange({ circleValueDp: e.target.value || undefined })
                                                    }
                                                    placeholder={t('cfg.cellEditor.circleValueDp')}
                                                    className="flex-1 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                                    style={inputSty}
                                                />
                                                <button
                                                    onClick={() => onOpenDpPicker('circleValueDp')}
                                                    className="text-xs px-2 py-1.5 rounded-lg shrink-0"
                                                    style={{
                                                        background: 'var(--accent)',
                                                        color: '#fff',
                                                        border: 'none',
                                                    }}
                                                >
                                                    <Database size={12} />
                                                </button>
                                            </div>
                                            <div className="grid grid-cols-3 gap-2 mt-1">
                                                <div>
                                                    <label
                                                        className="text-[10px] mb-0.5 block"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {t('historytable.cfg.colPrefix')}
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={cell.prefix ?? ''}
                                                        onChange={(e) =>
                                                            onChange({ prefix: e.target.value || undefined })
                                                        }
                                                        className={inputCls}
                                                        style={inputSty}
                                                    />
                                                </div>
                                                <div>
                                                    <label
                                                        className="text-[10px] mb-0.5 block"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        Suffix
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={cell.suffix ?? ''}
                                                        placeholder="°C"
                                                        onChange={(e) =>
                                                            onChange({ suffix: e.target.value || undefined })
                                                        }
                                                        className={inputCls}
                                                        style={inputSty}
                                                    />
                                                </div>
                                                <div>
                                                    <label
                                                        className="text-[10px] mb-0.5 block"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {t('cfg.cellEditor.decimals')}
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        max={6}
                                                        value={cell.decimals ?? ''}
                                                        placeholder="–"
                                                        onChange={(e) =>
                                                            onChange({
                                                                decimals:
                                                                    e.target.value === ''
                                                                        ? undefined
                                                                        : Number(e.target.value),
                                                            })
                                                        }
                                                        className={inputCls}
                                                        style={inputSty}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                    <div className="grid grid-cols-3 gap-2">
                                        {(
                                            [
                                                ['circleStep', t('cfg.cellEditor.circleStep')],
                                                ['min', 'Min'],
                                                ['max', 'Max'],
                                            ] as const
                                        ).map(([key, label]) => (
                                            <div key={key}>
                                                <label
                                                    className="text-[10px] mb-0.5 block"
                                                    style={{ color: 'var(--text-secondary)' }}
                                                >
                                                    {label}
                                                </label>
                                                <input
                                                    type="number"
                                                    value={cell[key] ?? ''}
                                                    placeholder="–"
                                                    onChange={(e) =>
                                                        onChange({
                                                            [key]:
                                                                e.target.value === ''
                                                                    ? undefined
                                                                    : Number(e.target.value),
                                                        })
                                                    }
                                                    className={inputCls}
                                                    style={inputSty}
                                                />
                                            </div>
                                        ))}
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label
                                                className="text-[10px] mb-0.5 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('presetDp.directionDp')}
                                            </label>
                                            <select
                                                value={cell.circleDirection ?? 'auto'}
                                                onChange={(e) =>
                                                    onChange({
                                                        circleDirection:
                                                            e.target.value === 'auto'
                                                                ? undefined
                                                                : (e.target.value as CustomCell['circleDirection']),
                                                    })
                                                }
                                                className={inputCls}
                                                style={inputSty}
                                            >
                                                <option value="auto">{t('common.auto')}</option>
                                                <option value="full">{t('cfg.cellEditor.dirFull')}</option>
                                                <option value="top">{t('cfg.cellEditor.dirTop')}</option>
                                                <option value="right">{t('cfg.cellEditor.dirRight')}</option>
                                                <option value="bottom">{t('cfg.cellEditor.dirBottom')}</option>
                                                <option value="left">{t('cfg.cellEditor.dirLeft')}</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label
                                                className="text-[10px] mb-0.5 block"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                {t('cfg.cellEditor.circleItemSize')}
                                            </label>
                                            <input
                                                type="number"
                                                min={32}
                                                max={96}
                                                value={cell.circleItemSize ?? 48}
                                                onChange={(e) =>
                                                    onChange({
                                                        circleItemSize:
                                                            e.target.value === '' || Number(e.target.value) === 48
                                                                ? undefined
                                                                : Number(e.target.value),
                                                    })
                                                }
                                                className={inputCls}
                                                style={inputSty}
                                            />
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                            {t('cfg.cellEditor.circleKeepOpen')}
                                        </label>
                                        <button
                                            onClick={() =>
                                                onChange({ circleKeepOpen: cell.circleKeepOpen ? undefined : true })
                                            }
                                            className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                            style={{
                                                background: cell.circleKeepOpen ? 'var(--accent)' : 'var(--app-border)',
                                            }}
                                        >
                                            <span
                                                className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                                style={{ left: cell.circleKeepOpen ? '14px' : '2px' }}
                                            />
                                        </button>
                                    </div>
                                </div>
                            )}
                            <div className="flex items-center justify-between">
                                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.confirm')}
                                </label>
                                <button
                                    data-aura-cfg="cell-confirmAction"
                                    onClick={() => onChange({ confirmAction: cell.confirmAction ? undefined : true })}
                                    className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                    style={{ background: cell.confirmAction ? 'var(--accent)' : 'var(--app-border)' }}
                                >
                                    <span
                                        className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                        style={{ left: cell.confirmAction ? '14px' : '2px' }}
                                    />
                                </button>
                            </div>
                            {cell.confirmAction && (
                                <input
                                    type="text"
                                    value={cell.confirmText ?? ''}
                                    onChange={(e) => onChange({ confirmText: e.target.value || undefined })}
                                    placeholder={t('cfg.cellEditor.confirmText')}
                                    className={inputCls}
                                    style={inputSty}
                                />
                            )}
                            {cell.selectDisplay !== 'circle' && (
                                <div className="flex items-center justify-between">
                                    <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                        {t('cfg.cellEditor.showSelectedLabel')}
                                    </label>
                                    <button
                                        onClick={() => onChange({ showSelectedLabel: !cell.showSelectedLabel })}
                                        className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                        style={{
                                            background: cell.showSelectedLabel ? 'var(--accent)' : 'var(--app-border)',
                                        }}
                                    >
                                        <span
                                            className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                            style={{ left: cell.showSelectedLabel ? '14px' : '2px' }}
                                        />
                                    </button>
                                </div>
                            )}
                            {cell.selectDisplay !== 'circle' && (
                                <div className="flex items-center justify-between">
                                    <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                        {t('cfg.cellEditor.hideSelect')}
                                    </label>
                                    <button
                                        onClick={() => onChange({ hideSelect: !cell.hideSelect })}
                                        className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                        style={{ background: cell.hideSelect ? 'var(--accent)' : 'var(--app-border)' }}
                                    >
                                        <span
                                            className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                            style={{ left: cell.hideSelect ? '14px' : '2px' }}
                                        />
                                    </button>
                                </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.entryDisplay')}
                                </label>
                                <div
                                    className="flex rounded-lg overflow-hidden shrink-0"
                                    style={{ border: '1px solid var(--app-border)' }}
                                >
                                    {(
                                        [
                                            { key: 'text', label: 'Text' },
                                            { key: 'icon-text', label: 'Icon + Text' },
                                            { key: 'icon', label: 'Icon' },
                                        ] as const
                                    ).map(({ key, label }) => {
                                        const active = (cell.entryDisplay ?? 'text') === key;
                                        return (
                                            <button
                                                key={key}
                                                onClick={() => onChange({ entryDisplay: key })}
                                                className="text-[10px] px-2 py-1 transition-colors"
                                                style={{
                                                    background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                    color: active ? '#fff' : 'var(--text-secondary)',
                                                    border: 'none',
                                                }}
                                            >
                                                {label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </>
                    );
                })()}

            {/* Datepicker: timeOnly / showTime / output format */}
            {cell.type === 'datepicker' &&
                (() => {
                    const fmt = (cell.dateFormat as DateOutputFormat) ?? 'timestamp_ms';
                    return (
                        <>
                            <div>
                                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.inputFormat')}
                                </label>
                                <select
                                    value={cell.dateInput ?? 'picker'}
                                    onChange={(e) => onChange({ dateInput: e.target.value as 'picker' | 'custom' })}
                                    className={inputCls}
                                    style={inputSty}
                                >
                                    <option value="picker">{t('cfg.cellEditor.datePicker')}</option>
                                    <option value="custom">{t('historytable.cfg.colCustomPattern')}</option>
                                </select>
                            </div>
                            {cell.dateInput === 'custom' && (
                                <div>
                                    <label
                                        className="text-[11px] mb-1 block"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('cfg.cellEditor.inputPattern')}
                                    </label>
                                    <input
                                        type="text"
                                        value={cell.dateInputPattern ?? ''}
                                        onChange={(e) => onChange({ dateInputPattern: e.target.value || undefined })}
                                        placeholder={t('cfg.cellEditor.eg', { example: 'MM.yyyy' })}
                                        className={`${inputCls} font-mono`}
                                        style={inputSty}
                                    />
                                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                                        {t('cfg.cellEditor.inputPatternHint', {
                                            tokens: DATE_PATTERN_TOKENS,
                                        })}
                                    </p>
                                </div>
                            )}
                            {/* Picker-Modus: beim eigenen Format legt das Muster die Felder fest. */}
                            {cell.dateInput !== 'custom' && (
                                <>
                                    <div className="flex items-center justify-between">
                                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                            {t('cfg.cellEditor.timeOnly')}
                                        </label>
                                        <button
                                            onClick={() =>
                                                onChange({
                                                    timeOnly: !cell.timeOnly,
                                                    showTime: !cell.timeOnly ? true : cell.showTime,
                                                })
                                            }
                                            className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                            style={{
                                                background: cell.timeOnly ? 'var(--accent)' : 'var(--app-border)',
                                            }}
                                        >
                                            <span
                                                className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                                style={{ left: cell.timeOnly ? '14px' : '2px' }}
                                            />
                                        </button>
                                    </div>
                                    {!cell.timeOnly && (
                                        <div className="flex items-center justify-between">
                                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                                {t('cfg.cellEditor.showTime')}
                                            </label>
                                            <button
                                                onClick={() => onChange({ showTime: !cell.showTime })}
                                                className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                                                style={{
                                                    background: cell.showTime ? 'var(--accent)' : 'var(--app-border)',
                                                }}
                                            >
                                                <span
                                                    className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                                                    style={{ left: cell.showTime ? '14px' : '2px' }}
                                                />
                                            </button>
                                        </div>
                                    )}
                                </>
                            )}
                            <div>
                                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.outputFormat')}
                                </label>
                                <select
                                    value={fmt}
                                    onChange={(e) => onChange({ dateFormat: e.target.value })}
                                    className={inputCls}
                                    style={inputSty}
                                >
                                    {(Object.entries(FORMAT_LABELS) as [DateOutputFormat, string][]).map(
                                        ([key, label]) => (
                                            <option key={key} value={key}>
                                                {label}
                                            </option>
                                        ),
                                    )}
                                </select>
                            </div>
                            {fmt === 'custom' && (
                                <div>
                                    <label
                                        className="text-[11px] mb-1 block"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('cfg.cellEditor.outputPattern')}
                                    </label>
                                    <input
                                        type="text"
                                        value={cell.datePattern ?? ''}
                                        onChange={(e) => onChange({ datePattern: e.target.value || undefined })}
                                        placeholder={DEFAULT_DATE_PATTERN}
                                        className={`${inputCls} font-mono`}
                                        style={inputSty}
                                    />
                                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                                        Tokens: {DATE_PATTERN_TOKENS}
                                    </p>
                                </div>
                            )}
                        </>
                    );
                })()}

            {/* Prefix / Suffix for value / dp / stepper / progress */}
            {(cell.type === 'value' || cell.type === 'dp' || cell.type === 'stepper' || cell.type === 'progress') && (
                <div className="flex gap-2">
                    <div className="flex-1">
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            Prefix
                        </label>
                        <input
                            type="text"
                            value={cell.prefix ?? ''}
                            onChange={(e) => onChange({ prefix: e.target.value || undefined })}
                            placeholder={t('cfg.cellEditor.eg', { example: '~' })}
                            className="w-full text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                            style={inputSty}
                        />
                    </div>
                    <div className="flex-1">
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            Suffix
                        </label>
                        <input
                            type="text"
                            value={cell.suffix ?? ''}
                            onChange={(e) => onChange({ suffix: e.target.value || undefined })}
                            placeholder={t('cfg.cellEditor.eg', { example: '°C' })}
                            className="w-full text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                            style={inputSty}
                        />
                    </div>
                </div>
            )}

            {/* Dezimalstellen / 1000er-Trennzeichen for value / dp / stepper / progress */}
            {(cell.type === 'value' || cell.type === 'dp' || cell.type === 'stepper' || cell.type === 'progress') && (
                <ValueFormatRow decimals={cell.decimals} numberFormat={cell.numberFormat} onChange={onChange} />
            )}

            {/* Alignment for component cells */}
            {cell.type === 'component' && (
                <>
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('settings.frontend.layoutDrawerItemAlign')}
                        </label>
                        <div className="flex gap-1">
                            {(['left', 'center', 'right'] as const).map((a) => {
                                const active = (cell.align ?? 'center') === a;
                                return (
                                    <button
                                        key={a}
                                        onClick={() => onChange({ align: a })}
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {a === 'left'
                                            ? t('wf.edit.alignLeft')
                                            : a === 'center'
                                              ? t('wf.edit.iconPlace.r1-center')
                                              : t('wf.edit.alignRight')}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.valign')}
                        </label>
                        <div className="flex gap-1">
                            {(['top', 'middle', 'bottom'] as const).map((v) => {
                                const active = (cell.valign ?? 'middle') === v;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => onChange({ valign: v })}
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {v === 'top'
                                            ? t('settings.frontend.layoutDrawerItemPosTop')
                                            : v === 'middle'
                                              ? t('wf.edit.iconPlace.r1-center')
                                              : t('settings.frontend.layoutDrawerItemPosBottom')}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </>
            )}

            {/* Format picker for the dedicated "Letzte Änderung" cell — the timestamp is the content */}
            {cell.type === 'lastchange' && (
                <>
                    <LastChangeSourcePicker
                        value={cell.lastChangeSource}
                        onChange={(next) => onChange({ lastChangeSource: next })}
                    />
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            Format
                        </label>
                        <div className="flex gap-1">
                            {(
                                [
                                    ['relative', t('cfg.cellEditor.relative')],
                                    ['time', t('cfg.cellEditor.field.time')],
                                    ['datetime', t('cfg.cellEditor.dateTime')],
                                ] as const
                            ).map(([val, lbl]) => {
                                const active = (cell.lastChangeFormat ?? 'relative') === val;
                                return (
                                    <button
                                        key={val}
                                        onClick={() => onChange({ lastChangeFormat: val })}
                                        className="flex-1 text-[10px] py-1.5 rounded-lg transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {lbl}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </>
            )}

            {/* Last-change timestamp */}
            {cell.type !== 'empty' &&
                cell.type !== 'text' &&
                cell.type !== 'image' &&
                cell.type !== 'icon' &&
                cell.type !== 'component' &&
                cell.type !== 'widget' &&
                cell.type !== 'lastchange' && (
                    <>
                        <div className="flex items-center justify-between">
                            <div>
                                <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                                    {t('listSort.mode.lastChange')}
                                </label>
                                <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                    {t('cfg.cellEditor.showLastChange')}
                                </p>
                            </div>
                            <button
                                onClick={() => onChange({ showLastChange: !cell.showLastChange })}
                                className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                style={{ background: cell.showLastChange ? 'var(--accent)' : 'var(--app-border)' }}
                            >
                                <span
                                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                    style={{ left: cell.showLastChange ? '18px' : '2px' }}
                                />
                            </button>
                        </div>
                        {cell.showLastChange && (
                            <LastChangeSourcePicker
                                value={cell.lastChangeSource}
                                onChange={(next) => onChange({ lastChangeSource: next })}
                            />
                        )}
                        {cell.showLastChange && (
                            <div>
                                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                    Format
                                </label>
                                <div className="flex gap-1">
                                    {(
                                        [
                                            ['relative', t('cfg.cellEditor.relative')],
                                            ['time', t('cfg.cellEditor.field.time')],
                                            ['datetime', t('cfg.cellEditor.dateTime')],
                                        ] as const
                                    ).map(([val, lbl]) => {
                                        const active = (cell.lastChangeFormat ?? 'relative') === val;
                                        return (
                                            <button
                                                key={val}
                                                onClick={() => onChange({ lastChangeFormat: val })}
                                                className="flex-1 text-[10px] py-1.5 rounded-lg transition-colors"
                                                style={{
                                                    background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                    color: active ? '#fff' : 'var(--text-secondary)',
                                                    border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                                }}
                                            >
                                                {lbl}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </>
                )}

            {/* Spans (col + row) — available for any non-empty cell */}
            {cell.type !== 'empty' && (
                <div className="flex gap-2">
                    <div className="flex-1">
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.colSpan')}
                        </label>
                        <div className="flex gap-1 flex-wrap">
                            {Array.from({ length: cols }, (_, i) => i + 1).map((v) => {
                                const active = (cell.colSpan ?? 1) === v;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => onChange({ colSpan: v === 1 ? undefined : v })}
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                            minWidth: 24,
                                        }}
                                    >
                                        ×{v}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div className="flex-1">
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.rowSpan')}
                        </label>
                        <div className="flex gap-1 flex-wrap">
                            {Array.from({ length: rows }, (_, i) => i + 1).map((v) => {
                                const active = (cell.rowSpan ?? 1) === v;
                                return (
                                    <button
                                        key={v}
                                        onClick={() => onChange({ rowSpan: v === 1 ? undefined : v })}
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                            minWidth: 24,
                                        }}
                                    >
                                        ×{v}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {cell.type !== 'empty' && cell.type !== 'component' && (
                <>
                    {/* Text style in one row: size, line height (#933), bold, italic, color, background.
                        Icon cells set the size as "Icon-Größe" in their content block. */}
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                        {cell.type !== 'icon' && cell.type !== 'state-icon' && (
                            <>
                                <label
                                    className="flex items-center gap-1.5 text-[11px]"
                                    style={{ color: 'var(--text-secondary)' }}
                                    title={t('cfg.cellEditor.fontSizeHint')}
                                >
                                    {t('echart.controlSize')}
                                    <input
                                        type="number"
                                        aria-label={t('settings.frontend.layoutDrawerFontSize')}
                                        min={8}
                                        max={192}
                                        step={1}
                                        value={cell.fontSize ?? ''}
                                        onChange={(e) =>
                                            onChange({ fontSize: e.target.value ? Number(e.target.value) : undefined })
                                        }
                                        placeholder="auto"
                                        className="w-14 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                        style={inputSty}
                                    />
                                </label>
                                <label
                                    className="flex items-center gap-1.5 text-[11px]"
                                    style={{ color: 'var(--text-secondary)' }}
                                    title={t('cfg.cellEditor.lineHeightHint')}
                                >
                                    {t('cfg.cellEditor.lineHeight')}
                                    <input
                                        type="number"
                                        aria-label={t('cfg.cellEditor.lineHeightAria')}
                                        min={0.5}
                                        max={3}
                                        step={0.05}
                                        value={cell.lineHeight ?? ''}
                                        onChange={(e) =>
                                            onChange({
                                                lineHeight: e.target.value ? Number(e.target.value) : undefined,
                                            })
                                        }
                                        placeholder="1.3"
                                        className="w-14 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                        style={inputSty}
                                    />
                                </label>
                            </>
                        )}
                        <div className="flex gap-1">
                            {(
                                [
                                    {
                                        key: 'bold',
                                        label: t('cond.styleBold'),
                                        glyph: 'B',
                                        glyphSty: { fontWeight: 700 },
                                    },
                                    {
                                        key: 'italic',
                                        label: t('cond.styleItalic'),
                                        glyph: 'I',
                                        glyphSty: { fontStyle: 'italic' },
                                    },
                                ] as const
                            ).map(({ key, label, glyph, glyphSty }) => {
                                const val = !!cell[key];
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        title={label}
                                        aria-label={label}
                                        aria-pressed={val}
                                        onClick={() => onChange({ [key]: !val })}
                                        className="w-7 h-7 rounded-lg text-xs shrink-0"
                                        style={{
                                            ...glyphSty,
                                            fontFamily: 'serif',
                                            background: val ? 'var(--accent)' : 'var(--app-bg)',
                                            color: val ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${val ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {glyph}
                                    </button>
                                );
                            })}
                        </div>
                        {/* Text color + background (#732), pushed to the right edge */}
                        <div className="flex items-center gap-1.5 ml-auto">
                            <label className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                {t('wf.edit.header.color')}
                            </label>
                            <ColorPicker
                                value={cell.color || '#ffffff'}
                                onChange={(v) => onChange({ color: v })}
                                className="w-8 h-7 rounded cursor-pointer border-0 p-0"
                                style={{ background: 'none' }}
                            />
                            <button
                                onClick={() => onChange({ color: '' })}
                                className="text-[10px] px-2 py-0.5 rounded"
                                style={{
                                    background: 'var(--app-bg)',
                                    color: 'var(--text-secondary)',
                                    border: '1px solid var(--app-border)',
                                }}
                            >
                                Theme
                            </button>
                        </div>
                        {/* e.g. a semi-transparent label over a photo */}
                        <div className="flex items-center gap-1.5">
                            <label className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                {t('cond.colorBg')}
                            </label>
                            <ColorPicker
                                value={cell.bg || '#00000080'}
                                unset={!cell.bg}
                                onChange={(v) => onChange({ bg: v })}
                                className="w-8 h-7 rounded cursor-pointer border-0 p-0"
                                style={{ background: 'none' }}
                            />
                            {cell.bg && (
                                <button
                                    onClick={() => onChange({ bg: undefined, bgMode: undefined })}
                                    className="text-[10px] px-2 py-0.5 rounded"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-secondary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                >
                                    {t('cfg.cellEditor.bgNone')}
                                </button>
                            )}
                        </div>
                    </div>
                    {cell.bg && CONTENT_BG_TYPES.has(cell.type) && (
                        <div className="flex gap-1">
                            {(['cell', 'content'] as const).map((m) => {
                                const active = (cell.bgMode ?? 'cell') === m;
                                return (
                                    <button
                                        key={m}
                                        onClick={() => onChange({ bgMode: m === 'cell' ? undefined : m })}
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {m === 'cell' ? t('cfg.cellEditor.bgCell') : t('cfg.cellEditor.bgContent')}
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {/* Horizontal align */}
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('settings.frontend.layoutDrawerItemAlign')}
                        </label>
                        <div className="flex gap-1">
                            {(['left', 'center', 'right'] as const).map((a) => {
                                const active = (cell.align ?? 'center') === a;
                                return (
                                    <button
                                        key={a}
                                        onClick={() => onChange({ align: a })}
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {a === 'left'
                                            ? t('wf.edit.alignLeft')
                                            : a === 'center'
                                              ? t('wf.edit.iconPlace.r1-center')
                                              : t('wf.edit.alignRight')}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Vertical align */}
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.valign')}
                        </label>
                        <div className="flex gap-1">
                            {(['top', 'middle', 'bottom', 'baseline'] as const).map((v) => {
                                const active = (cell.valign ?? 'middle') === v;
                                // Only horizontal text has a baseline to share with its row neighbours (#879).
                                const noBaseline =
                                    v === 'baseline' &&
                                    (!CONTENT_BG_TYPES.has(cell.type) ||
                                        (!!cell.textDirection && cell.textDirection !== 'horizontal'));
                                return (
                                    <button
                                        key={v}
                                        onClick={() => onChange({ valign: v })}
                                        disabled={noBaseline && !active}
                                        title={
                                            v !== 'baseline'
                                                ? undefined
                                                : noBaseline
                                                  ? t('cfg.cellEditor.baselineNo')
                                                  : t('cfg.cellEditor.baselineHint')
                                        }
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                            opacity: noBaseline ? 0.45 : undefined,
                                            cursor: noBaseline && !active ? 'not-allowed' : undefined,
                                        }}
                                    >
                                        {v === 'top'
                                            ? t('settings.frontend.layoutDrawerItemPosTop')
                                            : v === 'middle'
                                              ? t('wf.edit.iconPlace.r1-center')
                                              : v === 'bottom'
                                                ? t('settings.frontend.layoutDrawerItemPosBottom')
                                                : t('cfg.cellEditor.baseline')}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Text overflow */}
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.overflow')}
                        </label>
                        <div className="flex gap-1">
                            {([false, true] as const).map((v) => {
                                const active = (cell.allowOverflow ?? false) === v;
                                return (
                                    <button
                                        key={String(v)}
                                        onClick={() => onChange({ allowOverflow: v || undefined })}
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {v ? t('cfg.cellEditor.overflowShow') : t('cfg.cellEditor.overflowClip')}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Textumbruch */}
                    <div>
                        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.cellEditor.wrap')}
                        </label>
                        <div className="flex gap-1">
                            {([false, true] as const).map((v) => {
                                const active = (cell.wrap ?? false) === v;
                                return (
                                    <button
                                        key={String(v)}
                                        onClick={() => onChange({ wrap: v || undefined })}
                                        className="flex-1 text-[10px] py-1 rounded"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {v ? t('cfg.cellEditor.wrapOn') : t('cfg.cellEditor.wrapOff')}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Textrichtung (#734) */}
                    {CONTENT_BG_TYPES.has(cell.type) && (
                        <div>
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.cellEditor.textDirection')}
                            </label>
                            <div className="grid grid-cols-4 gap-1">
                                {(
                                    [
                                        [
                                            'horizontal',
                                            t('cfg.cellEditor.dirHorizontal'),
                                            t('cfg.cellEditor.dirHorizontalHint'),
                                        ],
                                        ['vertical-cw', '↻ 90°', t('cfg.cellEditor.dirCwHint')],
                                        ['vertical-ccw', '↺ 90°', t('cfg.cellEditor.dirCcwHint')],
                                        ['stacked', t('cfg.cellEditor.dirStacked'), t('cfg.cellEditor.dirStackedHint')],
                                    ] as const
                                ).map(([v, label, hint]) => {
                                    const active = (cell.textDirection ?? 'horizontal') === v;
                                    return (
                                        <button
                                            key={v}
                                            title={hint}
                                            onClick={() =>
                                                onChange({ textDirection: v === 'horizontal' ? undefined : v })
                                            }
                                            className="text-[10px] py-1 rounded"
                                            style={{
                                                background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                color: active ? '#fff' : 'var(--text-secondary)',
                                                border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                            }}
                                        >
                                            {label}
                                        </button>
                                    );
                                })}
                            </div>
                            {(cell.textDirection ?? 'horizontal') !== 'horizontal' && (
                                <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.cellEditor.verticalHint')}
                                </p>
                            )}
                        </div>
                    )}
                </>
            )}

            {/* Per-cell click action (own popup, issue #729) — same look as Bedingungen: neutral until set, accent once set */}
            {onOpenClickAction && CLICKABLE_CELL_TYPES.has(cell.type) && (
                <div style={{ borderTop: '1px solid var(--app-border)', paddingTop: 10, marginTop: 6 }}>
                    <button
                        onClick={onOpenClickAction}
                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors hover:opacity-90"
                        style={{
                            background: cell.clickAction ? 'var(--accent)' : 'var(--app-bg)',
                            border: `1px solid ${cell.clickAction ? 'var(--accent)' : 'var(--app-border)'}`,
                            color: cell.clickAction ? '#fff' : 'var(--text-primary)',
                        }}
                    >
                        <span className="flex items-center gap-1.5">
                            <MousePointerClick size={14} />
                            {t('wf.menu.clickAction')}
                        </span>
                        <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full"
                            style={{
                                background: cell.clickAction ? '#ffffff33' : 'var(--app-border)',
                                color: cell.clickAction ? '#fff' : 'var(--text-secondary)',
                            }}
                        >
                            {cell.clickAction ? t('design.override.on') : t('design.override.off')}
                        </span>
                    </button>
                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.cellEditor.clickActionHint')}
                    </p>
                </div>
            )}

            {/* Per-cell conditional formatting (own popup) — always last, highlighted */}
            {CELL_CONDITION_TYPES.has(cell.type) && (
                <div style={{ borderTop: '1px solid var(--app-border)', paddingTop: 10, marginTop: 6 }}>
                    <button
                        onClick={onOpenConditions}
                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors hover:opacity-90"
                        style={{
                            background: cell.conditions?.length ? 'var(--accent)' : 'var(--app-bg)',
                            border: `1px solid ${cell.conditions?.length ? 'var(--accent)' : 'var(--app-border)'}`,
                            color: cell.conditions?.length ? '#fff' : 'var(--text-primary)',
                        }}
                    >
                        <span className="flex items-center gap-1.5">
                            <SlidersHorizontal size={14} />
                            {t('wf.edit.conditions')}
                        </span>
                        <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full"
                            style={{
                                background: cell.conditions?.length ? '#ffffff33' : 'var(--app-border)',
                                color: cell.conditions?.length ? '#fff' : 'var(--text-secondary)',
                            }}
                        >
                            {cell.conditions?.length ?? 0}
                        </span>
                    </button>
                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.cellEditor.conditionsHint')}
                    </p>
                </div>
            )}
        </>
    );
}
