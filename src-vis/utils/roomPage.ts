/**
 * The layout of a room page (#1089), the same order in every room:
 *  1. a status band: temperature, humidity, windows, lights on, motion, faults;
 *  2. what is operated, two lists side by side: lights and switches | shutters;
 *  3. the climate: thermostat, its history, the further devices;
 *  4. media players, a bar each over the full width.
 *
 * Only what the room has. A missing block leaves its place to its neighbours, in width and
 * in height: a page ends where a 1280 × 800 tablet does (`tabletRows`), larger screens
 * stretch it (gridHeightMode „fill“). A room with more than fits gets a longer page, its
 * lists keep the height their rows need.
 *
 * Heights are measured on real pages at font scale 1.3 (tools/tests/room-page-fit.mjs).
 */
import type { WidgetConfig } from '../types';
import type { RecipeContext, RecipeSection, RecipeSlot, SlotCandidate, SlotResult } from './dashboardRecipes';
import { recipeText } from './dashboardRecipes';
import { deviceStatusOptions } from './deviceWidgetMap';
import {
    deviceOf,
    devicePiece,
    listEntry,
    partOf,
    rowsFor,
    shortName,
    roomLabel,
    unitOf,
    valueTile,
    type Piece,
    type RecipeGrid,
} from './recipeWidgets';
import { roomRole } from './roomEnums';

export interface RoomBox {
    piece: Piece;
    x: number;
    y: number;
    w: number;
    h: number;
}

type Row = Record<string, unknown>;

/** Shares the page is planned in; a status tile never gets fewer than 15 of them. */
const SHARES = 90;
const BAND_TILES = 6;
const BAND_PX = 104;
const MEDIA_PX = 76;
const CLIMATE_PX = 216;
/** The height the climate row takes before the lists grow beyond what they need. */
const CLIMATE_FULL_PX = 328;
/** Two short lists still look like two lists, not like two bars. */
const CONTROL_PX = 244;
/** Widest page in px that a 1280 px tablet with a docked menu still shows without scrolling sideways. */
const MAX_WIDTH_PX = 1600;
/** A list row taller than this is a big empty box: such a list keeps plain rows at its top. */
const ROW_MAX_PX = 300;

/** Height a boxed, compact list needs so that nothing scrolls. */
export function roomListPx(rows: number, grid: RecipeGrid): number {
    const s = grid.fontScale ?? 1;
    return Math.round(36 * s + 16 + Math.max(1, rows) * (46 * s + 4));
}

/** Columns of a room page: the grid's, but no wider than a small tablet can show. */
export function roomCols(grid: RecipeGrid): number {
    const cols = Math.max(6, grid.cols);
    if (!grid.colWidth) return cols;
    return Math.max(6, Math.min(cols, Math.floor((MAX_WIDTH_PX - grid.gap) / (grid.colWidth + grid.gap))));
}

/**
 * A row's label as people write it: „Traeger“ → „Träger“, „Indirekt1“ → „Indirekt 1“, „Licht
 * Schalter“ (nothing but words for its kind) → „Licht“. „aktuell“ and „Value“ are no umlauts.
 */
function readable(label: string, lang: string): string {
    const words = label
        .replace(/([a-zäöüß])(\d+)$/, '$1 $2')
        .replace(/\s*\b(Leistungsmessung|Messsteckdose)\b/gi, (m, _w, at: number) => (at > 0 ? '' : m))
        .replace(/\bRolladen\b/g, 'Rollladen')
        .split(' ')
        .map((w) => (/uell|ue$/i.test(w) ? w : roomLabel(w, lang)));
    return words.length > 1 && words.every((w) => /^(Licht|Schalter|Rollladen|Steckdose|Kontakt)$/i.test(w))
        ? words[0]
        : words.join(' ');
}

/** A title without the word its icon says already („Bewegungsmelder Garage“ → „Garage“), if anything is left. */
function without(label: string, word: RegExp): string {
    const out = label.replace(word, ' ').replace(/\s+/g, ' ').trim();
    return out || label;
}
const MOTION_WORD = /(^|\s)(Bewegungsmelder|Pr(ä|ae)senzmelder)(?=\s|$)/gi;
const THERMOSTAT_WORD = /(^|\s)(Heizk(ö|oe)rper|Wand)?thermostat(?=\s|$)/gi;

/** The second „Fenster“ of a room becomes „Fenster 2“. */
function numbered(names: string[]): string[] {
    const seen = new Map<string, number>();
    return names.map((n) => {
        const k = (seen.get(n) ?? 0) + 1;
        seen.set(n, k);
        return k > 1 ? `${n} ${k}` : n;
    });
}

function flagOf(ctx: RecipeContext, c: SlotCandidate, name: string): string | undefined {
    return partOf(ctx, c)?.states.find((s) => s.name === name)?.id;
}

const BADGES = { showStatusBadges: true, statusBadgesAlertOnly: true };

/** One figure for the whole room: open windows, lights on, faults. */
function figure(title: string, icon: string, room: string, clear: string, cats: Row): Piece {
    return tile({
        type: 'statusoverview',
        title,
        datapoint: '',
        layout: 'figure' as WidgetConfig['layout'],
        options: {
            filterRooms: room,
            catWindow: false,
            catAlarm: false,
            catBattery: false,
            catUnreach: false,
            catLight: false,
            valueFilter: 'alerts',
            showAllClear: true,
            allClearText: clear,
            icon,
            ...cats,
        },
    });
}

function tile(widget: Piece['widget']): Piece {
    return { widget, span: 1, px: BAND_PX };
}

/** What a heating valve or relay does, as a word; a room without thermostat switches it here. */
function heatingRow(row: Row, c: SlotCandidate, ctx: RecipeContext, readOnly: boolean, de: boolean): Row {
    const common = ctx.objects[c.id]?.common;
    if (/fu(ß|ss)bodenheizung/i.test(c.name) && de) row.label = 'Fußbodenheizung';
    row.icon = c.partType === 'valve' ? 'mdi:heating-coil' : 'mdi:radiator';
    if (common?.type !== 'boolean') return row;
    if (!readOnly && common.write !== false) {
        delete row.writable;
        return {
            ...row,
            displayType: 'switch',
            switchStyle: 'slide',
            activeColor: 'var(--accent-red)',
            inactiveColor: 'var(--text-secondary)',
        };
    }
    delete row.switchStyle;
    return {
        ...row,
        displayType: 'states',
        writable: false,
        states: [
            { value: 'true', label: de ? 'heizt' : 'heating', color: 'var(--accent-red)' },
            { value: 'false', label: de ? 'aus' : 'off', color: 'var(--text-secondary)' },
        ],
    };
}

/** The window behind a shutter, by the last word of both names („… Terrasse links“, „… Kontakt links“). */
function windowOf(shutter: string, windows: { c: SlotCandidate; label: string }[], shutters: string[]) {
    const last = (s: string) => s.toLowerCase().split(' ').pop() ?? '';
    const word = last(shutter);
    const hits = windows.filter((w) => last(w.label) === word);
    return hits.length === 1 && shutters.filter((s) => last(s) === word).length === 1 ? hits[0].c : undefined;
}

function shutterRow(row: Row, c: SlotCandidate, ctx: RecipeContext, win: SlotCandidate | undefined, de: boolean): Row {
    const common = ctx.objects[c.id]?.common;
    if (common?.type !== 'number' || common.write === false) return row;
    for (const k of Object.keys(row)) if (k.startsWith('slider')) delete row[k];
    const out: Row = {
        ...row,
        displayType: 'shutter',
        unit: '%',
        shutterMode: 'position',
        shutterOpenValue: typeof common.max === 'number' ? common.max : 100,
        shutterCloseValue: typeof common.min === 'number' ? common.min : 0,
        shutterShowSlider: true,
        shutterShowValue: true,
        shutterSliderWidth: 90,
        shutterSendOnRelease: true,
    };
    const stop = flagOf(ctx, c, 'STOP');
    const working = flagOf(ctx, c, 'WORKING');
    const direction = flagOf(ctx, c, 'DIRECTION_ENUM') ?? flagOf(ctx, c, 'DIRECTION');
    if (stop) out.shutterStopDp = stop;
    if (working) out.shutterActivityDp = working;
    if (direction) out.shutterDirectionDp = direction;
    if (win) {
        const s = (value: string | number, label: string, color: string) => ({
            value,
            label: `${de ? 'Fenster' : 'Window'} ${label}`,
            color: `var(--accent-${color})`,
        });
        const boolean = ctx.objects[win.id]?.common?.type === 'boolean';
        out.subDps = [
            {
                id: win.id,
                align: 'left',
                fontSize: 9,
                states: boolean
                    ? [s('false', de ? 'zu' : 'closed', 'green'), s('true', de ? 'offen' : 'open', 'red')]
                    : [
                          s(0, de ? 'zu' : 'closed', 'green'),
                          s(1, de ? 'gekippt' : 'tilted', 'yellow'),
                          s(2, de ? 'offen' : 'open', 'red'),
                      ],
            },
        ];
    }
    return out;
}

/** The further devices: a metering plug (the TV) shows what it draws, its switch stays off the page. */
function moreRow(row: Row, c: SlotCandidate, ctx: RecipeContext, de: boolean): Row {
    const common = ctx.objects[c.id]?.common;
    // Short words: the list is the narrowest of the page.
    if (c.partType === 'fireAlarm' && Array.isArray(row.states))
        return {
            ...row,
            label: String(row.label).replace(/Rauch(warn)?melder/g, 'Rauch'),
            states: (row.states as Row[]).map((s) =>
                s.label === 'ALARM' ? s : { ...s, label: de ? 'ruhig' : 'quiet' },
            ),
        };
    // A lock that reports its state as a number: the word for it.
    const named = common?.states;
    if (c.partType === 'lock' && named && typeof named === 'object' && !Array.isArray(named))
        return {
            ...row,
            displayType: 'states',
            writable: false,
            states: Object.entries(named as Record<string, unknown>).map(([value, name]) => {
                const n = String(name).toLowerCase();
                if (n === 'locked') return { value, label: de ? 'verriegelt' : 'locked', color: 'var(--accent-green)' };
                if (n === 'unlocked')
                    return { value, label: de ? 'entriegelt' : 'unlocked', color: 'var(--accent-yellow)' };
                return { value, label: String(name), color: 'var(--text-secondary)' };
            }),
        };
    if (row.displayType === 'auto' && common?.type === 'number') {
        const unit = unitOf(ctx, c.id);
        return { ...row, displayType: 'value', decimals: 1, ...(unit ? { unit: ` ${unit}` } : {}) };
    }
    const power = flagOf(ctx, c, 'ELECTRIC_POWER');
    if (c.partType !== 'socket' || !power) return row;
    delete row.switchStyle;
    return {
        ...row,
        id: power,
        displayType: 'value',
        writable: false,
        unit: ` ${unitOf(ctx, power) ?? 'W'}`,
        decimals: 0,
        ...(/\btv\b|fernseh/i.test(String(row.label)) ? { icon: 'mdi:television' } : {}),
    };
}

/** Two rows of one device (`Licht_Heizung:1`, `:2`) read the same: say what each is. */
function distinct(rows: { row: Row; c: SlotCandidate }[], de: boolean): Row[] {
    const count = new Map<unknown, number>();
    rows.forEach(({ row }) => count.set(row.label, (count.get(row.label) ?? 0) + 1));
    const word: Record<string, string> = de
        ? { lights: 'Licht', switches: 'Schalter', heating: 'Heizung' }
        : { lights: 'Light', switches: 'Switch', heating: 'Heating' };
    const used = new Map<string, number>();
    return rows.map(({ row, c }) => {
        if ((count.get(row.label) ?? 0) > 1) {
            const base = word[roomRole(c)] ?? String(row.label);
            const n = (used.get(base) ?? 0) + 1;
            used.set(base, n);
            row.label = n > 1 ? `${base} ${n}` : base;
        }
        return row;
    });
}

function list(title: string, icon: string, entries: Row[], grid: RecipeGrid, options: Row = {}): Piece {
    return {
        widget: {
            type: 'list',
            title,
            datapoint: '',
            layout: 'default',
            options: {
                icon,
                entries,
                rowStyle: 'boxed',
                rowDensity: 'compact',
                showCount: false,
                hideFilterButton: true,
                ...options,
            },
        },
        span: 1,
        px: roomListPx(entries.length, grid),
    };
}

function climateChart(ctx: RecipeContext, title: string, temp?: string, hum?: string, de = true): Piece {
    const series: Row[] = [];
    if (temp)
        series.push({
            id: 's-t',
            name: de ? 'Temperatur' : 'Temperature',
            datapointId: temp,
            chartType: 'area',
            color: '#eab308',
            smooth: true,
            areaOpacity: 20,
            yAxisIndex: 0,
            decimals: 1,
        });
    if (hum)
        series.push({
            id: 's-h',
            name: de ? 'Feuchte' : 'Humidity',
            datapointId: hum,
            chartType: 'line',
            color: '#3b82f6',
            smooth: true,
            yAxisIndex: temp ? 1 : 0,
            decimals: 0,
        });
    const tempUnit = temp ? (unitOf(ctx, temp) ?? '°C') : '%';
    return {
        widget: {
            type: 'echart',
            title,
            datapoint: (temp ?? hum) as string,
            layout: 'default',
            options: {
                echartMode: 'timeseries',
                echartRange: '24h',
                echartVisibleRanges: ['24h', '7d'],
                autoHistoryInstance: true,
                echartShowLegend: true,
                echartShowCurrent: true,
                echartLeftUnit: tempUnit,
                ...(temp && hum ? { echartRightUnit: '%' } : {}),
                // On the widget too, else the axis repeats „22 °C“ on every line.
                decimals: 1,
                echartSeries: series,
            },
        },
        span: 1,
        px: CLIMATE_PX,
    };
}

function thermostatPiece(ctx: RecipeContext, c: SlotCandidate, title: string): Piece | null {
    const p = devicePiece(ctx, c, title, 2);
    if (!p || p === 'ignore') return null;
    if (p.widget.type !== 'thermostat') return p;
    const { headerItems: _shownInTheBand, ...own } = p.widget.options as Row;
    void _shownInTheBand;
    p.widget.layout = 'dial' as WidgetConfig['layout'];
    p.widget.options = {
        ...own,
        minTemp: 5,
        maxTemp: 30,
        step: 0.5,
        decimals: 1,
        showPresets: false,
        dialColorThresholds: [
            [17, 'var(--text-secondary)'],
            [21.5, 'var(--accent-green)'],
            [99, 'var(--accent-red)'],
        ],
        ...BADGES,
    } as WidgetConfig['options'];
    p.px = CLIMATE_PX;
    return p;
}

/** `pieces` side by side over the full width by `weights`, edges rounded so rows line up. */
function across(pieces: Piece[], weights: number[], y: number, h: number, cols: number): RoomBox[] {
    const total = weights.reduce((a, b) => a + b, 0);
    let sum = 0;
    let x = 0;
    return pieces.map((piece, i) => {
        sum += weights[i];
        const end = Math.round((sum / total) * cols);
        const box = { piece, x, y, w: end - x, h };
        x = end;
        return box;
    });
}

export function roomBoxes(
    section: RecipeSection,
    result: { slots: SlotResult[] },
    ctx: RecipeContext,
    grid: RecipeGrid,
    room: string,
    lang: string,
    off: ReadonlySet<string> | undefined,
): RoomBox[] {
    const bottom = (boxes: RoomBox[]) => Math.max(0, ...boxes.map((b) => b.y + b.h));
    const target = grid.tabletRows ?? grid.rows;
    const all = layOut(section, result, ctx, grid, room, lang, off, false);
    if (target <= 0 || bottom(all) <= target) return all;
    // Too long for the screen: a heating valve the thermostat drives anyway is what the page
    // can do without — when that makes it fit.
    const short = layOut(section, result, ctx, grid, room, lang, off, true);
    return bottom(short) <= target ? short : all;
}

function layOut(
    section: RecipeSection,
    result: { slots: SlotResult[] },
    ctx: RecipeContext,
    grid: RecipeGrid,
    room: string,
    lang: string,
    off: ReadonlySet<string> | undefined,
    withoutValves: boolean,
): RoomBox[] {
    const de = lang === 'de';
    const slotOf = (id: string): RecipeSlot | undefined => section.slots.find((s) => s.id === id);
    const label = (id: string) => recipeText(slotOf(id)?.label, lang);
    const nameOf = (c: SlotCandidate) => readable(shortName(c.name, room), lang);
    const rowOf = (c: SlotCandidate): Row => ({ ...listEntry(ctx, c, room), label: nameOf(c) });
    const heating = result.slots.find((s) => s.slotId === 'heating');
    const hasThermostat = !!heating?.candidates.length;
    /** The things of a slot by name, none when it is missing or switched off. */
    const take = (id: string): SlotCandidate[] => {
        if (off?.has(id) || !slotOf(id)) return [];
        const res = result.slots.find((s) => s.slotId === id);
        if (!res || res.status === 'missing') return [];
        return res.chosen
            .map((x) => res.candidates.find((c) => c.id === x))
            .filter((c): c is SlotCandidate => !!c && !(withoutValves && hasThermostat && roomRole(c) === 'heating'))
            .sort((a, b) => nameOf(a).localeCompare(nameOf(b), lang, { numeric: true }));
    };

    const thermostats = take('heating');
    const windows = take('windows');
    const motions = take('motion');
    const extra: SlotCandidate[] = [];

    // ── 1. status band ──────────────────────────────────────────────────────
    const reading = (id: 'temperature' | 'humidity', limits: [number, string][]): Piece[] =>
        take(id).map((c) => {
            const temp = id === 'temperature';
            const p = valueTile(
                label(id),
                c.id,
                temp ? (unitOf(ctx, c.id) ?? '°C') : '%',
                temp ? 1 : 0,
                temp ? 'mdi:thermometer' : 'mdi:water-percent',
            );
            // Too cold and too warm only mean something in a heated room, not in the garden.
            if (hasThermostat) (p.widget.options as Row).colorThresholds = limits;
            p.px = BAND_PX;
            return p;
        });
    const temperature = reading('temperature', [
        [17, 'var(--accent)'],
        [23.5, 'var(--text-primary)'],
        [99, 'var(--accent-red)'],
    ]);
    const humidity = reading('humidity', [
        [35, 'var(--accent-yellow)'],
        [60, 'var(--text-primary)'],
        [101, 'var(--accent-red)'],
    ]);
    const lit = take('lightsOn');
    const lightsOn =
        lit.length > 1
            ? [
                  figure(label('lightsOn'), 'Lightbulb', room, de ? 'alles aus' : 'all off', {
                      catLight: true,
                      // Relays count as lights when this installation files them under a light function.
                      lightRoleScope: lit.some((c) => /licht|light|lamp/i.test(c.group ?? '')) ? 'all' : 'light',
                      lightsOnlyFunction: true,
                  }),
              ]
            : [];
    const alerts = take('alerts').length
        ? [
              figure(label('alerts'), 'TriangleAlert', room, de ? 'keine' : 'none', {
                  catBattery: true,
                  catUnreach: true,
              }),
          ]
        : [];
    const fixed = temperature.length + humidity.length + lightsOn.length + alerts.length;
    // One or two contacts by name, more as one figure — also when their tiles would not fit.
    const single = windows.length <= 2 && fixed + windows.length + Math.min(1, motions.length) <= BAND_TILES;
    const windowNames = numbered(windows.map(nameOf));
    const windowTiles = !windows.length
        ? []
        : single
          ? windows.flatMap((c, i) => {
                const p = devicePiece(ctx, c, windowNames[i], 1);
                if (!p || p === 'ignore') return [];
                p.widget.options = { ...p.widget.options, titleAlign: 'left', ...BADGES } as WidgetConfig['options'];
                p.px = BAND_PX;
                return [p];
            })
          : [figure(label('windows'), 'AppWindow', room, de ? 'alle zu' : 'all closed', { catWindow: true })];
    const room4motion = Math.max(1, BAND_TILES - fixed - windowTiles.length);
    extra.push(...motions.slice(room4motion));
    const motionNames = numbered(motions.map((c) => without(nameOf(c), MOTION_WORD)));
    const motionTiles = motions.slice(0, room4motion).map((c, i) => {
        const device = deviceOf(ctx, c.deviceId);
        const lux = flagOf(ctx, c, 'SECOND');
        return tile({
            type: 'binarysensor',
            title: motions.length > 1 ? motionNames[i] : label('motion'),
            datapoint: c.id,
            layout: 'default',
            options: {
                ...(device ? { ...deviceStatusOptions(device), ...BADGES } : {}),
                sensorType: 'motion',
                icon: 'mdi:motion-sensor',
                labelOn: de ? 'erkannt' : 'detected',
                labelOff: de ? 'ruhig' : 'quiet',
                colorOn: 'var(--accent-green)',
                colorOff: 'var(--text-secondary)',
                titleAlign: 'left',
                ...(lux && ctx.objects[lux]?.common?.type === 'number'
                    ? {
                          headerItems: [
                              {
                                  id: 'lux',
                                  source: 'dp',
                                  slot: 'r2-right',
                                  dp: lux,
                                  decimals: 0,
                                  unit: ` ${unitOf(ctx, lux) ?? 'lx'}`,
                                  color: 'var(--text-secondary)',
                              },
                          ],
                      }
                    : {}),
            },
        });
    });
    const band = [...temperature, ...humidity, ...windowTiles, ...lightsOn, ...motionTiles, ...alerts];

    // ── 2. what is operated ─────────────────────────────────────────────────
    const order = ['lights', 'switches', 'heating'];
    const operated = take('lights').sort((a, b) => order.indexOf(roomRole(a)) - order.indexOf(roomRole(b)));
    const lampRow = (c: SlotCandidate): Row => {
        const row = rowOf(c);
        const role = roomRole(c);
        if (role === 'heating') return heatingRow(row, c, ctx, hasThermostat, de);
        if (role === 'lights') {
            row.icon = c.partType === 'socket' ? 'mdi:lightbulb' : row.icon;
            row.activeColor = 'var(--light-on, var(--accent-yellow))';
            row.inactiveColor = 'var(--light-off, var(--text-secondary))';
        }
        return row;
    };
    const has = (r: string) => operated.some((c) => roomRole(c) === r);
    const lightWord = de ? 'Licht' : 'Lights';
    const switchWord = de ? 'Schalter' : 'Switches';
    const heatWord = de ? 'Heizung' : 'Heating';
    const lightsTitle = [has('lights') && lightWord, has('switches') && switchWord, has('heating') && heatWord]
        .filter(Boolean)
        .join(' & ');
    const lights = operated.length
        ? list(
              lightsTitle,
              has('lights') ? 'Lightbulb' : 'Plug',
              distinct(
                  operated.map((c) => ({ c, row: lampRow(c) })),
                  de,
              ),
              grid,
              // The buttons switch every row: only where every row is a light.
              operated.length > 1 && !has('switches') && !has('heating')
                  ? { groupSwitch: true, groupActionType: 'switch', groupDimmerOnValue: 100 }
                  : {},
          )
        : undefined;

    const blinds = take('shutters');
    const named = windows.map((c) => ({ c, label: nameOf(c) }));
    const blindNames = blinds.map(nameOf);
    const blindRows = blinds.map((c, i) =>
        shutterRow(rowOf(c), c, ctx, windowOf(blindNames[i], named, blindNames), de),
    );
    const shutters = blinds.length
        ? list(
              blindRows.some((r) => r.subDps) ? (de ? 'Fenster & Rollläden' : 'Windows & shutters') : label('shutters'),
              'Blinds',
              blindRows,
              grid,
              blinds.length > 1 ? { groupSwitch: true, groupActionType: 'shutter' } : {},
          )
        : undefined;

    // ── 3. climate and the rest ─────────────────────────────────────────────
    const dials = thermostats
        .map((c) =>
            thermostatPiece(ctx, c, thermostats.length > 1 ? without(nameOf(c), THERMOSTAT_WORD) : label('heating')),
        )
        .filter((p): p is Piece => !!p);
    const logged = take('chart').map((c) => c.id);
    const recipeTemp = result.slots.find((s) => s.slotId === 'temperature')?.candidates[0]?.id;
    const temp = logged.find((id) => id === recipeTemp);
    const hum = logged.find((id) => id !== recipeTemp);
    const chart = logged.length ? climateChart(ctx, label('chart'), temp, hum, de) : undefined;
    const rest = [...take('more'), ...extra];
    const more = rest.length
        ? list(
              slotOf('more') ? label('more') : de ? 'Weitere Geräte' : 'More devices',
              'Plug',
              distinct(
                  rest.map((c) => ({
                      c,
                      row:
                          roomRole(c) === 'heating'
                              ? heatingRow(rowOf(c), c, ctx, hasThermostat, de)
                              : roomRole(c) === 'more'
                                ? moreRow(rowOf(c), c, ctx, de)
                                : rowOf(c),
                  })),
                  de,
              ),
              grid,
          )
        : undefined;
    const players = take('media')
        .map((c) => devicePiece(ctx, c, nameOf(c), 6))
        .filter((p): p is Piece => !!p && p !== 'ignore');
    for (const p of players) {
        p.widget.layout = 'compact' as WidgetConfig['layout'];
        p.px = MEDIA_PX;
    }

    // ── who stands where ────────────────────────────────────────────────────
    const climate: { piece: Piece; weight: number }[] = [
        ...dials.map((piece) => ({ piece, weight: 25 })),
        ...(chart ? [{ piece: chart, weight: 40 }] : []),
        ...(more ? [{ piece: more, weight: 25 }] : []),
    ];
    const controls: Piece[] = [];
    if (lights) controls.push(lights);
    if (shutters) controls.push(shutters);
    if (controls.length === 1 && climate.length) {
        // The free half: a longer list, else the thermostat, else whatever there is.
        const pick = more && (rest.length > 2 || !dials.length) ? more : (dials[0] ?? more ?? chart);
        controls.push(pick as Piece);
        climate.splice(
            climate.findIndex((c) => c.piece === pick),
            1,
        );
    }
    const rows: { pieces: Piece[]; weights: number[]; px: number; kind: 'controls' | 'climate' }[] = [];
    if (controls.length)
        rows.push({
            pieces: controls,
            weights: controls.map(() => 45),
            px: Math.max(CONTROL_PX, ...controls.map((p) => (p === dials[0] ? CONTROL_PX + 28 : p.px))),
            kind: 'controls',
        });
    for (let i = 0; i < climate.length; ) {
        let sum = 0;
        const part: typeof climate = [];
        while (i < climate.length && sum + climate[i].weight <= SHARES) {
            sum += climate[i].weight;
            part.push(climate[i++]);
        }
        // Two of them: the chart twice as wide as the other, two alike share evenly.
        const weights =
            part.length === 2 && part.some((p) => p.piece === chart)
                ? part.map((p) => (p.piece === chart ? 60 : 30))
                : part.map((p) => p.weight);
        rows.push({
            pieces: part.map((p) => p.piece),
            weights,
            px: Math.max(...part.map((p) => p.piece.px)),
            kind: 'climate',
        });
    }

    // ── heights: what each row needs, then what the page has left ───────────
    const cols = roomCols(grid);
    const heights = rows.map((r) => rowsFor(r.px, grid));
    const bandRows = band.length ? rowsFor(BAND_PX, grid) : 0;
    const mediaRows = rowsFor(MEDIA_PX, grid);
    const target = grid.tabletRows ?? grid.rows;
    let left = target - bandRows - mediaRows * players.length - heights.reduce((a, b) => a + b, 0);
    const full = rowsFor(CLIMATE_FULL_PX, grid);
    rows.forEach((r, i) => {
        if (r.kind !== 'climate' || left <= 0) return;
        const add = Math.max(0, Math.min(left, full - heights[i]));
        heights[i] += add;
        left -= add;
    });
    for (let i = 0; left > 0 && heights.length; i++, left--) heights[i % heights.length]++;

    rows.forEach((r, i) => {
        for (const p of r.pieces) {
            const o = p.widget.options as Row;
            const n = (o.entries as Row[] | undefined)?.length;
            if (n && (heights[i] * (grid.rowHeight + grid.gap)) / n > ROW_MAX_PX) delete o.rowStyle;
        }
    });

    const boxes: RoomBox[] = [];
    let y = 0;
    if (band.length) {
        boxes.push(
            ...across(
                band,
                band.map(() => 1),
                y,
                bandRows,
                cols,
            ),
        );
        y += bandRows;
    }
    rows.forEach((r, i) => {
        const line = across(r.pieces, r.weights, y, heights[i], cols);
        // Below 1280 px the page flows into two columns: each row starts a block of its own.
        line[0].piece.widget.tabletBandCols = 2;
        boxes.push(...line);
        y += heights[i];
    });
    for (const p of players) {
        boxes.push({ piece: p, x: 0, y, w: cols, h: mediaRows });
        y += mediaRows;
    }
    return boxes;
}
