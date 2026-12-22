import { Fragment, useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { RefreshCw, List } from 'lucide-react';
import type { WidgetProps, ioBrokerObject, ioBrokerState, ElementConditionRule } from '../../types';
import { useElementConditionStyles, type ElementCondInput } from '../../hooks/useElementConditionStyles';
import {
    condFx,
    condTextStyle,
    partOf,
    rowDisabled,
    rowHidden,
    type ElementCondResult,
} from '../../utils/rowConditions';
import { condDisabledProps, COND_DISABLED_CONTENTS } from '../../utils/condDisabled';
import { getObjectViewDirect, sendToDirect, useIoBroker } from '../../hooks/useIoBroker';
import { NS } from '../../utils/namespace';
import { askUntilAnswered, isSilence } from '../../utils/askAdapter';
import { fetchDatapointEntries } from '../../hooks/useDatapointList';
import { saveAll, saveToIoBroker } from '../../store/persistManager';
import { autoListSyncRound } from '../../utils/autoListSync';
import {
    discoverFromRows,
    rowsSearched,
    hasDiscoveryFilter,
    resolveName,
    withAliases,
    type AutoListDiscoveryOptions,
    type DiscoveredDp,
} from '../../utils/autoListDiscovery';
import { getRoleDisplay } from '../../utils/listEntryDisplay';
import { useNumberDatapoints } from '../../hooks/useNumberDatapoints';
import { getThresholdColor, type ColorThreshold } from '../../utils/colorThresholds';
import { CustomGridView } from './CustomGridView';
import { applyDpNameFilter } from '../../utils/dpNameFilter';
import { useDpNameVarsList } from '../../hooks/useDpNameVars';
import { collectEnumFilterOptions, type EnumFilterOption } from '../../utils/enumFilter';
import { formatItemName, finishItemName, hasLiveToken, type NameFilterRule } from '../../utils/nameFilter';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { useT } from '../../i18n';
import { useContentAutoHeight } from '../../hooks/useContentAutoHeight';
import { formatLastChange } from '../../utils/formatLastChange';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { type NumberFormat } from '../../utils/formatValue';
import { computeListStats, type ListStat } from '../../utils/listStats';
import { useFnsVersion } from '../../hooks/useFnsVersion';
import { StatLine } from './StatLine';
import { useDpTokenResolver } from './DynamicTitle';
import {
    listEntryTarget,
    listDimmerIds,
    listShutterTargets,
    listPulseIds,
    type GroupTarget,
    type GroupActionType,
    type GroupActionConfigOpts,
} from '../../utils/groupTargets';
import { GroupActionControl } from './GroupActionControl';
import { CheckboxControl } from './CheckboxControl';
import { EntrySubLine, subCondKey, useRelativeTick, type EntrySubDp } from './EntrySubLine';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { useHiddenDevices } from '../../hooks/useHiddenDevices';
import { isStampSub, lastChangeTs, subDpsNeedTick } from '../../utils/subDpStamp';
import { resolveSubDpTemplate } from '../../utils/subDpTemplate';
import { ListFilterChip } from './ListFilterChip';
import {
    buildFilterChoices,
    filterEmptyText,
    filterModeLabel,
    matchesFilterMode,
    matchesSearch,
    normalizeFilterMode,
    type ListFilterOptions,
    type ListFilterRow,
} from '../../utils/listFilter';
import { effectiveSortRules, makeSortComparator, type ListSortOptions } from '../../utils/listSort';
import { useRowPopup } from '../../hooks/useRowPopup';
import type { RowClickSetting, RowPopupOptions } from '../../utils/rowClickAction';
import {
    ShutterControl,
    StepperControl,
    SliderControl,
    PresetButtons,
    SelectControl,
    entrySelectLabel,
    MomentaryButton,
    StateDisplay,
    ContactDisplay,
    TimeDisplay,
    InputControl,
    DateEntryControl,
    SwitchControl,
    entryDateText,
    formatEntryTime,
    entryValueText,
    resolveContactDisplay,
    matchStateMap,
    switchEntryActive,
    switchReadValue,
    switchStatusDp,
    entryExtraDps,
    contactLocked,
    ContactLockBadge,
    switchWriteValues,
    NON_TOGGLE_DISPLAY_TYPES,
    type EntryControlConfig,
} from './entryControls';
import type { ValueTransformSettings } from '../../utils/valueTransform';
import { applyListDisplay } from '../../utils/listDisplayDefaults';
import { compactCellPadY, standardRowPadY, type ListRowDensity } from '../../utils/listDensity';
import { HeaderSlotsInline, HeaderSlotsRow2, TitleRow, useHasHeaderItems } from '../layout/HeaderSlotsContext';
import { scalePx, useScaledPx, useUiScale } from '../../contexts/UiScaleContext';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AutoListEntry extends EntryControlConfig {
    id: string;
    label?: string;
    rooms?: string[];
    unit?: string;
    /** Own number format of this row; unset = the list-wide setting. */
    decimals?: number;
    numberFormat?: NumberFormat;
    /** Own colour scale of this row; unset = the list-wide one. */
    colorThresholds?: ColorThreshold[];
    role?: string;
    trueLabel?: string;
    falseLabel?: string;
    writable?: boolean; // false = read-only; undefined/true = writable
    /** Per-DP text color when on/true/>0. Overrides global activeColor. */
    activeColor?: string;
    /** Per-DP text color when off/false/0. Overrides global inactiveColor. */
    inactiveColor?: string;
    /** Per-DP entry background when on/true/>0. Overrides global activeBg. */
    activeBg?: string;
    /** Per-DP entry background when off/false/0. Overrides global inactiveBg. */
    inactiveBg?: string;
    /** Per-row click action. Overrides the list-wide setting; undefined = inherit. */
    clickAction?: RowClickSetting;
    /** Heading of this row's popup. Beats options.rowPopupTitle; unset = the row name. */
    popupTitle?: string;
    /** Title bar of this row's popup: true = hide, false = show, unset = as the list. */
    popupHideTitle?: boolean;
    /** Extra display-only datapoints on a second line. Replaces options.subDpTemplate
     *  for this entry; empty/unset = the template applies. */
    subDps?: EntrySubDp[];
    /** Icon in front of the name — the only place a row icon is configured (issue #572). */
    icon?: string;
    /** Conditional formatting of this row (issue #572). */
    conditions?: ElementConditionRule[];
    /** Label font size of this row in px. Falls back to options.labelFontSize, then the per-layout default. */
    fontSize?: number;
    /** Value font size of this row in px. Falls back to options.valueFontSize, then the per-layout default. */
    valueFontSize?: number;
}

export interface AutoListOptions
    extends GroupActionConfigOpts, RowPopupOptions, ValueTransformSettings, ListFilterOptions, ListSortOptions {
    entries: AutoListEntry[];
    /** Colour scale for the numeric values of every row (see utils/colorThresholds). */
    colorThresholds?: ColorThreshold[];
    filterRoles?: string;
    filterIdPattern?: string;
    filterRooms?: string;
    filterFuncs?: string;
    /**
     * Custom enum categories (issue #568): comma-separated FULL enum ids, e.g.
     * 'enum.floors.og, enum.floors.dg'. Ids, not labels - the same name may exist
     * under several categories. OR inside a category, AND across categories.
     */
    filterEnums?: string;
    filterTypes?: string;
    excludeIdPatterns?: string;
    excludeIds?: string[];
    /** Hide rows whose device reports itself unreachable (UNREACH, available, online …), live (#925). */
    hideUnreachable?: boolean;
    /** Hide alias rows whose alias points at a datapoint that does not exist (#925). */
    hideAliasWithoutTarget?: boolean;
    syncIntervalMin?: number;
    /** Auto-sync also removes entries the filters no longer find — only those without own settings (default false). */
    syncRemove?: boolean;
    decimals?: number;
    numberFormat?: NumberFormat;
    showRoom?: boolean;
    showId?: boolean;
    /** Group entries by their (first) room, rendering the room name as a section heading. */
    groupByRoom?: boolean;
    /** Heading text for entries that have no room assigned. Default 'Ohne Raum'. */
    noRoomLabel?: string;
    /** Font size of room section headings in px. Default 10. */
    roomHeaderFontSize?: number;
    /** Text color of room section headings. Default var(--text-secondary). */
    roomHeaderColor?: string;
    /** Background color of room section headings. Default a faint tint. */
    roomHeaderBg?: string;
    filterRelevant?: boolean;
    /** Entry label template, tokens <Raum> <Gerät> <DPName> <Name> <ID>. Empty = the plain name. */
    namePattern?: string;
    /** Text rules applied to the token values before substitution (see utils/nameFilter). */
    nameFilters?: NameFilterRule[];
    /**
     * Filter the frontend starts with: 'all' (default), the built-ins 'active' /
     * 'inactive', or the id of a filterPresets entry (see utils/listFilter).
     */
    valueFilter?: string;
    showTitle?: boolean;
    showCount?: boolean;
    /**
     * Cap on the rows actually rendered (0 / unset = no cap).
     *
     * The rows of an autolist appear at runtime out of room and function, so its
     * height cannot be planned: a dashboard built to never scroll had to leave
     * the widget out entirely. With a cap the height IS known — and what is cut
     * off is said out loud by the "+N weitere" row rather than silently dropped.
     * Filters and sorting run first, so the cap keeps the rows that matter.
     */
    maxRows?: number;
    /** Show the "+N weitere" row when `maxRows` cuts the list off. Default true. */
    showMore?: boolean;
    filterAdapters?: string;
    cardMinWidth?: number;
    /** Global default label for on/true/>0 state (fallback when entry has no trueLabel). */
    trueText?: string;
    /** Global default label for off/false/0 state (fallback when entry has no falseLabel). */
    falseText?: string;
    /** Global text color when on. Per-DP activeColor overrides. Default: green. */
    activeColor?: string;
    /** Global text color when off. Per-DP inactiveColor overrides. */
    inactiveColor?: string;
    /** Global entry background when on. Per-DP activeBg overrides. */
    activeBg?: string;
    /** Global entry background when off. Per-DP inactiveBg overrides. */
    inactiveBg?: string;
    /**
     * Publish the rows to aura.0.lists.<widgetId> (count, items, text, ts) — computed
     * by the adapter from the stored options, open browser or not (lib/widgetPublish.js).
     */
    publishCount?: boolean;
    /** Filter the published rows use; unset = the stored valueFilter. Never the viewer's own choice. */
    publishFilter?: string;
    /** Backend display filter — independent from frontend valueFilter. Default 'all'. */
    backendValueFilter?: string;
    /** Hide the frontend filter chip in the widget header. Default false. */
    hideFilterButton?: boolean;
    /** Show an aggregate line of numeric values from visible entries below the title. */
    showSum?: boolean;
    /** Which aggregates to show. Default (undefined/empty) = sum only. */
    sumStats?: ListStat[];
    /** Per-stat text prefix. Falls back to a default symbol per stat. */
    statLabels?: Partial<Record<ListStat, string>>;
    /** Per-stat icon (iconify id / lucide name) rendered before the value. */
    statIcons?: Partial<Record<ListStat, string>>;
    /** Legacy prefix label for the sum part (default 'Σ'). Superseded by statLabels.sum. */
    sumLabel?: string;
    /** Text alignment of the sum line. Default 'left'. */
    sumAlign?: 'left' | 'center' | 'right';
    /** Font size of the sum line in px. Default 10. */
    sumFontSize?: number;
    /** Font size of every row name in px; a row's own fontSize wins. Unset = per-layout default. */
    labelFontSize?: number;
    /** Font size of every row value in px; a row's own valueFontSize wins. Unset = per-layout default. */
    valueFontSize?: number;
    /** Show divider lines between list entries (standard/compact layouts). Default true. */
    showDividers?: boolean;
    headerDivider?: boolean; // divider under the header row (default on)
    /** Row spacing in the standard/compact layouts, independent of the text size (#890). Default 'normal'. */
    rowDensity?: ListRowDensity;
    /** Show last-change timestamp under every entry (global toggle — dynamic list has no per-DP config). */
    showEntryLastChange?: boolean;
    /** Which timestamp that line shows: 'lastChange' (lc, default) or 'lastUpdate' (ts). */
    entryLastChangeSource?: 'lastChange' | 'lastUpdate';
    /** Wrap long entry labels AND text values onto multiple lines instead of truncating / overflowing. Default false. */
    wrapText?: boolean;
    /** When wrapText is on: minimum % of the row reserved for the label (10..90). Value gets the rest. Default 50. */
    labelMinPercent?: number;
    /** Second line for EVERY entry: ids may use `{{parent}}` / `{{dp}}` / `{{name}}` and
     *  are resolved per row. An entry's own `subDps` replaces this. */
    subDpTemplate?: EntrySubDp[];
    /** Template rows whose resolved datapoint does not exist are left out instead of
     *  rendering a dash (a device without BATTERY). Default true. */
    subDpTemplateHideMissing?: boolean;
    /**
     * Row icon for EVERY entry — the rows come from a filter and change on each sync,
     * so the icon is configured once for the list (tab "Icon"). An entry's own `icon`
     * wins, a condition rule wins over both.
     */
    entryIcon?: string;
    /** Size of that icon in px. Default 13. */
    entryIconSize?: number;
    /** Colour of that icon. Unset = --text-secondary (the badge colour in `minimal`). */
    entryIconColor?: string;
    /**
     * Display type + its options for EVERY entry — same reason as `entryIcon`: the rows
     * come from a filter, so the display is configured once for the list (tab
     * "Darstellung"). An entry with its own `displayType` is configured completely on
     * its own and ignores this block (see utils/listDisplayDefaults).
     */
    entryDisplay?: EntryControlConfig;
    /**
     * Conditional formatting applied to EVERY row (issue #572). Clause datapoints may
     * use `{{parent}}` / `{{dp}}` / `{{name}}`, resolved per row — that is what makes one
     * rule work for a whole discovered list. Rules on the entry itself are applied
     * afterwards and therefore win per field.
     */
    rowConditions?: ElementConditionRule[];
    // Group action options (groupSwitch, groupActionType, …) come from GroupActionConfigOpts.
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** true = value counts as "active" (on / > 0) — the polarity the row controls render. */
function isActive(val: ioBrokerState['val']): boolean {
    if (val === null || val === undefined) return false;
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return val > 0;
    if (typeof val === 'string') return val !== '' && val !== '0' && val.toLowerCase() !== 'false';
    return false;
}

function isDimmerRole(role?: string) {
    const r = (role ?? '').toLowerCase();
    return r.includes('level') || r.includes('dimmer') || r.includes('brightness');
}

/** Returns true when the role explicitly describes a numeric value — these must
 *  never be rendered as a switch even if their live value happens to be 0 or 1. */
function isNumericRole(role?: string) {
    const r = (role ?? '').toLowerCase();
    return r.startsWith('value.') || r === 'value' || r.startsWith('level.') || r === 'level';
}

/** The entry's own second-line datapoints, empty ids dropped. Empty = the list-wide
 *  template applies — "own" must mean the same thing everywhere or an entry can end up
 *  counted as configured while rendering the template. A timestamp slot survives
 *  without an id: there it means the row's own datapoint (utils/subDpStamp). */
function ownSubDps(entry: AutoListEntry): EntrySubDp[] {
    return (entry.subDps ?? []).filter((s) => !!s?.id || isStampSub(s));
}

export { hasDiscoveryFilter, matchesIdPattern, resolveName, type DiscoveredDp } from '../../utils/autoListDiscovery';

type ViewRow = { id: string; value: ioBrokerObject };

/**
 * ioBroker's plain `state`/`channel`/`device` object view does not return the
 * `alias.*` namespace - a second range query over `alias.` is required, exactly
 * as in hooks/useDatapointList. Without it a dashboard built purely on aliases
 * finds nothing in the datapoint search (issue #524).
 */
async function viewWithAliases(type: 'state' | 'channel' | 'device'): Promise<ViewRow[]> {
    const [plain, aliases] = await Promise.all([
        getObjectViewDirect(type),
        getObjectViewDirect(type, 'alias.', 'alias.香'),
    ]);
    return withAliases(plain.rows, aliases.rows) as ViewRow[];
}

export async function loadFilterOptions(): Promise<{
    roles: string[];
    rooms: string[];
    funcs: string[];
    /** User-defined enum categories, e.g. enum.floors.* (issue #568). */
    enums: EnumFilterOption[];
    types: string[];
    adapters: string[];
}> {
    const [stateRows, enumResult] = await Promise.all([
        viewWithAliases('state'),
        getObjectViewDirect('enum', 'enum.', 'enum.\u9999'),
    ]);
    const rolesSet = new Set<string>();
    const typesSet = new Set<string>();
    const adaptersSet = new Set<string>();
    for (const { id, value: obj } of stateRows) {
        if (obj?.common?.role) rolesSet.add(obj.common.role);
        if (obj?.common?.type) typesSet.add(obj.common.type);
        const parts = id.split('.');
        if (parts.length >= 2) adaptersSet.add(`${parts[0]}.${parts[1]}`);
    }
    const rooms: string[] = [];
    const funcs: string[] = [];
    for (const { value: obj } of enumResult.rows) {
        if (!obj) continue;
        const label = resolveName(obj.common?.name, obj._id.split('.').pop() ?? obj._id);
        if (obj._id.startsWith('enum.rooms.')) rooms.push(label);
        else if (obj._id.startsWith('enum.functions.')) funcs.push(label);
    }
    return {
        roles: Array.from(rolesSet).sort(),
        rooms: rooms.sort(),
        funcs: funcs.sort(),
        enums: collectEnumFilterOptions(enumResult.rows.map((r) => r.value)),
        types: Array.from(typesSet).sort(),
        adapters: Array.from(adaptersSet).sort(),
    };
}

/** The filter options that decide what the search finds — a change asks the adapter again. */
function discoveryKey(opts: AutoListDiscoveryOptions): string {
    const { filterRoles, filterIdPattern, filterRooms, filterFuncs, filterEnums, filterTypes, filterAdapters } = opts;
    return JSON.stringify([
        filterRoles,
        filterIdPattern,
        filterRooms,
        filterFuncs,
        filterEnums,
        filterTypes,
        filterAdapters,
    ]);
}

/**
 * Asks the adapter whether it syncs this list (lib/autoListSync.js, #893) — with `now`,
 * to sync it at once. null = it answered but does not hold the list (or failed): sync
 * here. undefined = no answer (restarting, busy) or cancelled. With `isCancelled` the
 * silence is retried with growing pauses (utils/askAdapter), without it asked once.
 * Silence never means "sync here": that downloads every object view, and every open
 * dashboard doing so while the adapter restarts stalled a large installation.
 */
async function askAdapterSync(
    widgetId: string,
    now: boolean,
    isCancelled?: () => boolean,
): Promise<{ managed: boolean; changed?: boolean } | null | undefined> {
    if (!widgetId) return null;
    const ask = async () => {
        const r = await sendToDirect<{ ok?: boolean; error?: string; managed?: boolean; changed?: boolean }>(
            NS,
            'autolistSync',
            { widgetId, now },
            15000,
        );
        // Started, but the sync is not set up yet — the same as no answer.
        return r && typeof r === 'object' && 'error' in r && r.error === 'not ready' ? { __timeout: true as const } : r;
    };
    const res = isCancelled ? await askUntilAnswered(ask, isCancelled) : await ask();
    if (res === undefined || isSilence(res)) return undefined;
    if (!res || typeof res !== 'object' || !res.ok) return null;
    return { managed: res.managed === true, changed: res.changed };
}

async function searchDatapoints(opts: AutoListDiscoveryOptions): Promise<{ found: DiscoveredDp[]; searched: boolean }> {
    const [states, channels, devices, enumResult] = await Promise.all([
        viewWithAliases('state'),
        viewWithAliases('channel'),
        viewWithAliases('device'),
        getObjectViewDirect('enum', 'enum.', 'enum.香'),
    ]);
    const rows = { states, channels, devices, enums: enumResult.rows };
    return { found: discoverFromRows(rows, opts), searched: rowsSearched(rows, opts) };
}

export async function discoverDatapoints(opts: AutoListDiscoveryOptions): Promise<DiscoveredDp[]> {
    return (await searchDatapoints(opts)).found;
}

// ── Value display: row variant ────────────────────────────────────────────────
/** A value a rule disables (issue #889) keeps its place but greys out and takes no input. */
function EntryValue(props: React.ComponentProps<typeof EntryValueBody>) {
    const body = <EntryValueBody {...props} />;
    if (!props.cond?.disable) return body;
    return <span {...condDisabledProps(true, COND_DISABLED_CONTENTS)}>{body}</span>;
}

function EntryValueBody({
    entry,
    val,
    numeric,
    statusVal,
    lockVal,
    presetsJson,
    dpStates,
    writable,
    setState,
    thresholds,
    decimals,
    numFmt,
    activeColor,
    inactiveColor,
    trueText,
    falseText,
    wrap,
    valueMaxPct,
    listTransform,
    listValueFontSize,
    cond,
}: {
    entry: AutoListEntry;
    val: ioBrokerState['val'];
    /** The datapoint is declared a number: a 0/1 value then stays a value under display "Auto". */
    numeric?: boolean;
    /** Live value of the switch display's status datapoint, when one is configured. */
    statusVal?: ioBrokerState['val'];
    /** Live value of the contact display's lock datapoint, when one is configured. */
    lockVal?: ioBrokerState['val'];
    /** Live value of the preset display's JSON datapoint, when one is configured. */
    presetsJson?: ioBrokerState['val'];
    /** Every subscribed datapoint, for the controls that read more than one
     *  (the shutter's position feedback, slats, activity and lock datapoints). */
    dpStates?: Record<string, ioBrokerState | null>;
    writable: boolean;
    setState: (id: string, v: boolean | number | string) => void;
    thresholds?: ColorThreshold[];
    decimals: number;
    numFmt?: NumberFormat;
    activeColor: string;
    inactiveColor: string;
    trueText?: string;
    falseText?: string;
    wrap?: boolean;
    valueMaxPct?: number;
    /** List-wide value conversion / time format; the entry's own settings win. */
    listTransform?: ValueTransformSettings;
    /** List-wide value font size in px; the entry's own valueFontSize wins. */
    listValueFontSize?: number;
    /** Conditional formatting for this row's value (issue #572). */
    cond?: ElementCondResult;
}) {
    const t = useT();
    // Display-only conversion — text output only, never the writing controls.
    const disp = entryValueText(entry, listTransform, val, decimals, numFmt, t);
    // A condition beats the colour scale — the scale is the default, the rule the
    // exception. Inline weight/style also beat the Tailwind font classes below.
    const condColor = cond?.color;
    const condFont = condTextStyle(cond, entry.valueFontSize ?? listValueFontSize);
    // A rule may replace the value outright — "true" becomes "ONLINE". No control is
    // drawn for it then: the row states a fact instead of offering a switch. No hook
    // runs below this point, so the early return is safe.
    if (cond?.hide) return null;
    if (cond?.text !== undefined)
        return (
            <span className="text-xs font-medium tabular-nums" style={{ color: condColor, ...condFont }}>
                {cond.text}
            </span>
        );
    // For text-style value spans: drop shrink-0 + allow wrapping when wrap=true.
    // maxWidth caps the value (default 50%) so the label always keeps a guaranteed share.
    const textValueCls = wrap
        ? 'text-xs font-medium tabular-nums whitespace-normal break-words [overflow-wrap:anywhere] min-w-0 text-right'
        : 'shrink-0 text-xs font-medium tabular-nums';
    const valueMaxStyle: React.CSSProperties | undefined = wrap ? { maxWidth: `${valueMaxPct ?? 50}%` } : undefined;
    const trueLabel = entry.trueLabel ?? trueText;
    const falseLabel = entry.falseLabel ?? falseText;
    const hasLabels = !!(trueLabel || falseLabel);
    const isBool = typeof val === 'boolean';
    const isBoolLike =
        (isBool || (!numeric && typeof val === 'number' && (val === 0 || val === 1))) && !isNumericRole(entry.role);
    const on = val === true || val === 1;

    // Rich control types — shared with the static list (see entryControls).
    const dt = entry.displayType ?? 'auto';
    if (dt === 'shutter') return <ShutterControl entry={entry} val={val} setState={setState} dpStates={dpStates} />;
    if (dt === 'stepper')
        return (
            <StepperControl
                entry={entry}
                val={val}
                setState={setState}
                decimals={decimals}
                numFmt={numFmt}
                // The stepper prints the raw value (it writes it back), so its colour
                // must be matched against that value, not the converted one.
                valueColor={getThresholdColor(val, thresholds)}
                cond={cond}
            />
        );
    if (dt === 'buttons')
        return (
            <PresetButtons
                entry={entry}
                val={val}
                setState={setState}
                activeColor={activeColor}
                presetsJson={presetsJson}
            />
        );
    if (dt === 'select')
        return <SelectControl entry={entry} val={val} setState={setState} cond={cond} presetsJson={presetsJson} />;
    if (dt === 'momentary') return <MomentaryButton entry={entry} setState={setState} />;
    if (dt === 'states') return <StateDisplay entry={entry} val={val} cond={cond} />;
    if (dt === 'contact') return <ContactDisplay entry={entry} val={val} lockVal={lockVal} cond={cond} />;
    if (dt === 'time')
        return (
            <TimeDisplay
                entry={entry}
                val={disp.value}
                className={textValueCls}
                style={{ ...valueMaxStyle, ...condFont, color: condColor ?? 'var(--text-primary)' }}
            />
        );
    if (dt === 'datepicker') return <DateEntryControl entry={entry} val={val} setState={setState} cond={cond} />;
    if (dt === 'input') return <InputControl entry={entry} val={val} setState={setState} cond={cond} />;
    // Forced "Nur Wert" — skip the role/switch/dimmer paths below, render text only.
    if (dt === 'value') {
        const active = isActive(val);
        return (
            <span
                className={textValueCls}
                style={{
                    ...valueMaxStyle,
                    ...condFont,
                    color:
                        condColor ??
                        getThresholdColor(disp.value, thresholds) ??
                        (active ? 'var(--text-primary)' : 'var(--text-secondary)'),
                }}
            >
                {disp.text != null ? `${disp.text}${disp.unit && !disp.isTime ? ` ${disp.unit}` : ''}` : '–'}
            </span>
        );
    }
    // Forced "Schieberegler" — the shared control with the Schieberegler widget's
    // option set (scale, step, colour, bar look, write on release, read-only).
    if (dt === 'slider')
        return (
            <SliderControl
                entry={entry}
                val={val}
                writable={writable}
                setState={setState}
                valueColor={condColor ?? getThresholdColor(val, thresholds)}
                className={textValueCls}
                textStyle={{ ...valueMaxStyle, ...condFont }}
                cond={cond}
            />
        );
    // Forced "Schalter": the shared control, so a string/enum datapoint gets a toggle
    // too — the automatic path below only ever recognises the boolean-ish shapes.
    if (dt === 'switch')
        return (
            <SwitchControl
                entry={entry}
                val={val}
                statusVal={statusVal}
                writable={writable}
                setState={setState}
                activeColor={activeColor}
                inactiveColor={inactiveColor}
                trueLabel={trueLabel}
                falseLabel={falseLabel}
                cond={cond}
            />
        );

    // Role-based display for sensors (window, door, motion, smoke, …)
    if (isBoolLike && !hasLabels) {
        const roleDisplay = getRoleDisplay(entry.role, val, t);
        if (roleDisplay) {
            // A rule beats the role's own colour, exactly like it beats the scale.
            const fill = condColor ?? roleDisplay.color;
            return (
                <span
                    className="shrink-0 text-xs font-medium px-2 py-0.5 rounded-full"
                    style={{
                        background: `color-mix(in srgb, ${fill} 18%, transparent)`,
                        color: fill,
                        ...condFont,
                    }}
                >
                    {roleDisplay.label}
                </span>
            );
        }
    }

    if (isBoolLike) {
        // Checkbox (issue #683): same row height as the toggle; a label sits beside it.
        if (entry.switchStyle === 'checkbox') {
            const box = (
                <CheckboxControl
                    checked={on}
                    writable={writable}
                    onClick={writable ? () => setState(entry.id, isBool ? !on : on ? 0 : 1) : undefined}
                    size={18}
                    color={activeColor}
                    aria-label={on ? trueLabel || 'AN' : falseLabel || 'AUS'}
                />
            );
            if (!hasLabels) return box;
            return (
                <span className="shrink-0 flex items-center gap-1.5">
                    <span
                        className="text-xs font-medium"
                        style={{ color: condColor ?? (on ? activeColor : 'var(--text-secondary)'), ...condFont }}
                    >
                        {on ? trueLabel || 'AN' : falseLabel || 'AUS'}
                    </span>
                    {box}
                </span>
            );
        }
        if (hasLabels) {
            const fill = condColor ?? (on ? activeColor : inactiveColor);
            return (
                <button
                    onClick={writable ? () => setState(entry.id, isBool ? !on : on ? 0 : 1) : undefined}
                    className="shrink-0 text-xs px-2.5 py-0.5 rounded-full font-medium"
                    style={{
                        background: `color-mix(in srgb, ${fill} 18%, transparent)`,
                        color: fill,
                        cursor: writable ? 'pointer' : 'default',
                        ...condFont,
                    }}
                >
                    {on ? trueLabel || 'AN' : falseLabel || 'AUS'}
                </button>
            );
        }
        if (!writable) {
            return (
                <span
                    className="shrink-0 relative w-9 h-[18px] rounded-full pointer-events-none"
                    style={{ background: on ? activeColor : 'var(--app-border)' }}
                >
                    <span
                        className="absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white"
                        style={{ left: on ? 'calc(100% - 16px)' : '2px' }}
                    />
                </span>
            );
        }
        return (
            <button
                onClick={() => setState(entry.id, isBool ? !on : on ? 0 : 1)}
                className="shrink-0 relative w-9 h-[18px] rounded-full transition-colors"
                style={{ background: on ? activeColor : 'var(--app-border)' }}
            >
                <span
                    className="absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all"
                    style={{ left: on ? 'calc(100% - 16px)' : '2px' }}
                />
            </button>
        );
    }

    const thresholdColor = getThresholdColor(disp.value, thresholds);

    // Automatic dimmer row (LEVEL/DIMMER/BRIGHTNESS): the same control, on its
    // defaults — 0…100 with the value next to it, as it always looked.
    if (typeof val === 'number' && isDimmerRole(entry.id))
        return (
            <SliderControl
                entry={entry}
                val={val}
                writable={writable}
                setState={setState}
                valueColor={condColor ?? thresholdColor}
                className={textValueCls}
                textStyle={{ ...valueMaxStyle, ...condFont }}
                cond={cond}
            />
        );

    return (
        <span
            className={textValueCls}
            style={{ ...valueMaxStyle, ...condFont, color: condColor ?? thresholdColor ?? 'var(--text-primary)' }}
        >
            {disp.text != null ? `${disp.text}${disp.unit && !disp.isTime ? ` ${disp.unit}` : ''}` : '–'}
        </span>
    );
}

// ── Value display: card variant (larger) ──────────────────────────────────────
/** A value a rule disables (issue #889) keeps its place but greys out and takes no input. */
function CardEntryValue(props: React.ComponentProps<typeof CardEntryValueBody>) {
    const body = <CardEntryValueBody {...props} />;
    if (!props.cond?.disable) return body;
    return <span {...condDisabledProps(true, COND_DISABLED_CONTENTS)}>{body}</span>;
}

function CardEntryValueBody({
    entry,
    val,
    numeric,
    statusVal,
    lockVal,
    presetsJson,
    dpStates,
    writable,
    setState,
    thresholds,
    decimals,
    numFmt,
    activeColor,
    inactiveColor,
    trueText,
    falseText,
    wrap,
    valueMaxPct: _valueMaxPct,
    listTransform,
    listValueFontSize,
    cond,
}: {
    entry: AutoListEntry;
    val: ioBrokerState['val'];
    /** The datapoint is declared a number: a 0/1 value then stays a value under display "Auto". */
    numeric?: boolean;
    /** Live value of the switch display's status datapoint, when one is configured. */
    statusVal?: ioBrokerState['val'];
    /** Live value of the contact display's lock datapoint, when one is configured. */
    lockVal?: ioBrokerState['val'];
    /** Live value of the preset display's JSON datapoint, when one is configured. */
    presetsJson?: ioBrokerState['val'];
    /** Every subscribed datapoint, for the controls that read more than one
     *  (the shutter's position feedback, slats, activity and lock datapoints). */
    dpStates?: Record<string, ioBrokerState | null>;
    writable: boolean;
    setState: (id: string, v: boolean | number | string) => void;
    thresholds?: ColorThreshold[];
    decimals: number;
    numFmt?: NumberFormat;
    activeColor: string;
    inactiveColor: string;
    trueText?: string;
    falseText?: string;
    wrap?: boolean;
    /** Accepted for API parity with EntryValue; card layout is vertical so the cap doesn't apply. */
    valueMaxPct?: number;
    /** List-wide value conversion / time format; the entry's own settings win. */
    listTransform?: ValueTransformSettings;
    /** List-wide value font size in px; the entry's own valueFontSize wins. */
    listValueFontSize?: number;
    /** Conditional formatting for this row's value (issue #572). */
    cond?: ElementCondResult;
}) {
    const t = useT();
    // Display-only conversion — text output only, never the writing controls.
    const disp = entryValueText(entry, listTransform, val, decimals, numFmt, t);
    // A condition beats the colour scale — the scale is the default, the rule the
    // exception. Inline weight/style also beat the Tailwind font classes below.
    const condColor = cond?.color;
    const condFont = condTextStyle(cond, entry.valueFontSize ?? listValueFontSize);
    // A rule may replace the value outright — "true" becomes "ONLINE". No control is
    // drawn for it then: the row states a fact instead of offering a switch. No hook
    // runs below this point, so the early return is safe.
    if (cond?.hide) return null;
    if (cond?.text !== undefined)
        return (
            <span className="text-xs font-medium tabular-nums" style={{ color: condColor, ...condFont }}>
                {cond.text}
            </span>
        );
    // Card text values: add break-words when wrap=true so long single tokens still break.
    const cardTextWrap = wrap ? 'break-words [overflow-wrap:anywhere]' : '';
    const trueLabel = entry.trueLabel ?? trueText;
    const falseLabel = entry.falseLabel ?? falseText;
    const hasLabels = !!(trueLabel || falseLabel);
    const isBool = typeof val === 'boolean';
    const isBoolLike =
        (isBool || (!numeric && typeof val === 'number' && (val === 0 || val === 1))) && !isNumericRole(entry.role);
    const on = val === true || val === 1;

    // Rich control types — shared with the static list (see entryControls).
    const dt = entry.displayType ?? 'auto';
    if (dt === 'shutter')
        return <ShutterControl entry={entry} val={val} setState={setState} dpStates={dpStates} card />;
    if (dt === 'stepper')
        return (
            <StepperControl
                entry={entry}
                val={val}
                setState={setState}
                decimals={decimals}
                numFmt={numFmt}
                // The stepper prints the raw value (it writes it back), so its colour
                // must be matched against that value, not the converted one.
                valueColor={getThresholdColor(val, thresholds)}
                cond={cond}
            />
        );
    if (dt === 'buttons')
        return (
            <PresetButtons
                entry={entry}
                val={val}
                setState={setState}
                activeColor={activeColor}
                presetsJson={presetsJson}
            />
        );
    if (dt === 'select')
        return <SelectControl entry={entry} val={val} setState={setState} card cond={cond} presetsJson={presetsJson} />;
    if (dt === 'momentary') return <MomentaryButton entry={entry} setState={setState} />;
    if (dt === 'states') return <StateDisplay entry={entry} val={val} cond={cond} />;
    if (dt === 'contact') return <ContactDisplay entry={entry} val={val} lockVal={lockVal} cond={cond} />;
    if (dt === 'time')
        return (
            <TimeDisplay
                entry={entry}
                val={disp.value}
                className={`text-xl font-bold tabular-nums text-center leading-none ${cardTextWrap}`}
                style={{ color: condColor ?? 'var(--text-primary)', ...condFont }}
            />
        );
    if (dt === 'datepicker')
        return <DateEntryControl entry={entry} val={val} setState={setState} fullWidth cond={cond} />;
    if (dt === 'input') return <InputControl entry={entry} val={val} setState={setState} fullWidth cond={cond} />;
    // Forced "Nur Wert" — see the row variant.
    if (dt === 'value')
        return (
            <span
                className={`text-xl font-bold tabular-nums text-center leading-none ${cardTextWrap}`}
                style={{
                    color: condColor ?? getThresholdColor(disp.value, thresholds) ?? 'var(--text-primary)',
                    ...condFont,
                }}
            >
                {disp.text ?? '–'}
                {disp.unit && !disp.isTime && (
                    <span className="text-sm ml-0.5 font-normal" style={{ color: 'var(--text-secondary)' }}>
                        {disp.unit}
                    </span>
                )}
            </span>
        );
    // Forced "Schieberegler" — see the row variant; `card` fills the cell.
    if (dt === 'slider')
        return (
            <SliderControl
                entry={entry}
                val={val}
                writable={writable}
                setState={setState}
                card
                valueColor={condColor ?? getThresholdColor(val, thresholds)}
                textStyle={condFont}
                cond={cond}
            />
        );
    // Forced "Schalter" — see the row variant; `card` makes it fill the cell.
    if (dt === 'switch')
        return (
            <SwitchControl
                entry={entry}
                val={val}
                statusVal={statusVal}
                writable={writable}
                setState={setState}
                activeColor={activeColor}
                inactiveColor={inactiveColor}
                trueLabel={trueLabel}
                falseLabel={falseLabel}
                card
                cond={cond}
            />
        );

    // Role-based display for sensors
    if (isBoolLike && !hasLabels) {
        const roleDisplay = getRoleDisplay(entry.role, val, t);
        if (roleDisplay) {
            const fill = condColor ?? roleDisplay.color;
            return (
                <span
                    className="w-full py-1.5 rounded-lg text-xs font-semibold text-center block"
                    style={{
                        background: `color-mix(in srgb, ${fill} 18%, transparent)`,
                        color: fill,
                        ...condFont,
                    }}
                >
                    {roleDisplay.label}
                </span>
            );
        }
    }

    if (isBoolLike) {
        // Checkbox (issue #683): centred in the card, the state text beside it.
        if (entry.switchStyle === 'checkbox') {
            return (
                <span className="w-full flex items-center justify-center gap-1.5">
                    <span
                        className="text-xs font-medium"
                        style={{ color: condColor ?? (on ? activeColor : 'var(--text-secondary)'), ...condFont }}
                    >
                        {on ? trueLabel || 'AN' : falseLabel || 'AUS'}
                    </span>
                    <CheckboxControl
                        checked={on}
                        writable={writable}
                        onClick={writable ? () => setState(entry.id, isBool ? !on : on ? 0 : 1) : undefined}
                        size={22}
                        color={activeColor}
                        aria-label={on ? trueLabel || 'AN' : falseLabel || 'AUS'}
                    />
                </span>
            );
        }
        if (hasLabels) {
            const fill = condColor ?? (on ? activeColor : inactiveColor);
            return (
                <button
                    onClick={writable ? () => setState(entry.id, isBool ? !on : on ? 0 : 1) : undefined}
                    className="w-full py-1.5 rounded-lg text-xs font-semibold"
                    style={{
                        background: `color-mix(in srgb, ${fill} 18%, transparent)`,
                        color: fill,
                        cursor: writable ? 'pointer' : 'default',
                        ...condFont,
                    }}
                >
                    {on ? trueLabel || 'AN' : falseLabel || 'AUS'}
                </button>
            );
        }
        return (
            <button
                onClick={writable ? () => setState(entry.id, isBool ? !on : on ? 0 : 1) : undefined}
                className="w-full py-1.5 rounded-lg text-xs font-semibold"
                style={{
                    background: on ? activeColor : 'var(--app-border)',
                    color: condColor ?? (on ? '#fff' : 'var(--text-secondary)'),
                    cursor: writable ? 'pointer' : 'default',
                    ...condFont,
                }}
            >
                {on ? 'AN' : 'AUS'}
            </button>
        );
    }

    const thresholdColor = getThresholdColor(disp.value, thresholds);

    // Automatic dimmer cell — see the row variant.
    if (typeof val === 'number' && isDimmerRole(entry.id))
        return (
            <SliderControl
                entry={entry}
                val={val}
                writable={writable}
                setState={setState}
                card
                valueColor={condColor ?? thresholdColor}
                textStyle={condFont}
                cond={cond}
            />
        );

    return (
        <span
            className={`text-xl font-bold tabular-nums text-center leading-none ${cardTextWrap}`}
            style={{ color: condColor ?? thresholdColor ?? 'var(--text-primary)', ...condFont }}
        >
            {disp.text ?? '–'}
            {disp.unit && !disp.isTime && (
                <span className="text-sm ml-0.5 font-normal" style={{ color: 'var(--text-secondary)' }}>
                    {disp.unit}
                </span>
            )}
        </span>
    );
}

// ── Room section heading (used when groupByRoom is on) ────────────────────────

function RoomHeader({ room, style }: { room: string; style?: React.CSSProperties }) {
    return (
        <div
            className="aura-room-header px-3 py-1 text-[10px] font-semibold uppercase tracking-wide truncate"
            style={{
                color: 'var(--text-secondary)',
                background: 'color-mix(in srgb, var(--text-secondary) 8%, transparent)',
                borderTop: '1px solid var(--widget-border)',
                borderBottom: '1px solid var(--widget-border)',
                ...style,
            }}
        >
            {room}
        </div>
    );
}

// ── Main Widget ───────────────────────────────────────────────────────────────

export function AutoListWidget({ config, editMode, onConfigChange }: WidgetProps) {
    const opts = useMemo(() => (config.options ?? { entries: [] }) as unknown as AutoListOptions, [config.options]);
    // A `callback()` conversion re-runs once Custom JS registered its function (#794).
    const fnsVersion = useFnsVersion();
    // The list-wide display block is folded in here, once: everything downstream —
    // rendering, the group master switch, the row conditions — then sees a row that
    // already carries the display it should get.
    const entries = useMemo<AutoListEntry[]>(
        () => (opts.entries ?? []).filter((e) => !!e?.id).map((e) => applyListDisplay(e, opts.entryDisplay)),
        [opts.entries, opts.entryDisplay],
    );
    // Darstellung → "Höhe automatisch an Inhalt anpassen", or an auto-height popup-view:
    // render the full list without an inner scrollbar. measureRef publishes the height
    // so the Dashboard sizes the grid item to it (utils/autoHeight).
    const { fit: autoHeight, measureRef } = useContentAutoHeight(config);
    const t = useT();
    const { defaultDecimals, numberFormat: globalNumFmt } = useGlobalSettingsStore();
    const decimals = (opts.decimals as number) ?? defaultDecimals;
    const numFmt = opts.numberFormat ?? globalNumFmt;
    const { subscribe, setState, getState } = useIoBroker();
    const [states, setStates] = useState<Record<string, ioBrokerState | null>>({});
    // Numbers declared as such keep showing their value at 0/1 under display "Auto".
    const numberDps = useNumberDatapoints(entries.map((e) => e.id));
    const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({});
    const [resolvedRooms, setResolvedRooms] = useState<Record<string, string[]>>({});
    const [syncing, setSyncing] = useState(false);
    // Newest timestamp across the list's datapoints, for the widget-wide last-change line.
    const lastChangeSource = config.options?.lastChangeSource as string | undefined;
    const lastChangedTs = useMemo(
        () => Object.values(states).reduce((max, s) => (s ? Math.max(max, lastChangeTs(s, lastChangeSource)) : max), 0),
        [states, lastChangeSource],
    );
    // Frontend filter is a per-viewer runtime toggle held in local state — it is
    // NOT persisted back to config. The read-only frontend runs useConfigSync with
    // ignoreDirty (remote wins) + a 30 s poll, so any frontend write to valueFilter
    // would be overwritten on the next sync and reset the filter. Local-only state
    // applies instantly and survives syncs; the effect only adopts the admin-set
    // default on load / when the admin genuinely changes it.
    const [viewFilter, setViewFilter] = useState<string>(opts.valueFilter ?? 'all');
    useEffect(() => {
        setViewFilter(opts.valueFilter ?? 'all');
    }, [opts.valueFilter]);
    // Free-text search: same reasoning as the filter mode — per viewer, never persisted.
    const [searchTerm, setSearchTerm] = useState('');
    const syncMs = (opts.syncIntervalMin ?? 5) * 60_000;
    const layout = config.layout ?? 'default';
    // Row click -> detail popup for that datapoint (issue #524).
    const rowPopup = useRowPopup(config, opts, editMode);

    // ── Second line: extra datapoints per row ──────────────────────────────────
    // Two sources, the entry's own list beating the list-wide template: hand-picked
    // datapoints on a single entry, or the template resolved against each row's own
    // datapoint ({{parent}}.BATTERY & co.). The template is what makes this usable on
    // a list whose rows come from a filter - see utils/subDpTemplate.
    const subDpTemplate = opts.subDpTemplate;
    const entrySubDps = useMemo(() => {
        const map = new Map<string, EntrySubDp[]>();
        for (const e of entries) {
            const own = ownSubDps(e);
            map.set(e.id, own.length ? own : resolveSubDpTemplate(subDpTemplate, e.id));
        }
        return map;
    }, [entries, subDpTemplate]);
    // Outside the entry subscription above: second-line datapoints take no part in
    // sorting or the statistics line, so they get their own read-only subscription
    // (the same hook the value widget uses for its template datapoints). Filter
    // presets and the free-text search DO read them - see utils/listFilter.
    const subDpRefs = useMemo(
        () => [
            ...new Set(
                [...entrySubDps.values()]
                    .flat()
                    .map((s) => s.id)
                    .filter(Boolean),
            ),
        ],
        [entrySubDps],
    );
    // The timestamps ride along with the values on the very same subscription, so a
    // second line showing "vor 5 Min" costs nothing extra (hooks/useTemplateValues).
    const subStates = useTemplateStates(subDpRefs);
    const subValues = useMemo(
        () => Object.fromEntries(Object.entries(subStates).map(([ref, s]) => [ref, s.val])),
        [subStates],
    );
    // One timer for the whole list, and only while a relative timestamp is on screen.
    useRelativeTick(useMemo(() => [...entrySubDps.values()].some(subDpsNeedTick), [entrySubDps]));
    // Metadata of the datapoints a TEMPLATE resolved to. Two jobs: it tells apart
    // "datapoint exists" from "device does not have it" (so a thermostat without
    // BATTERY does not add a dash to its row), and it supplies the unit the template
    // itself cannot know per device. Hand-picked subDps skip this - the user named
    // that exact datapoint and gets a dash if it is missing, like in the static list.
    const templateIds = useMemo(
        () =>
            subDpTemplate?.length
                ? [
                      ...new Set(
                          entries
                              .filter((e) => ownSubDps(e).length === 0)
                              .flatMap((e) => (entrySubDps.get(e.id) ?? []).map((s) => s.id)),
                      ),
                  ]
                : [],
        [entries, entrySubDps, subDpTemplate],
    );
    const templateIdKey = templateIds.join(',');
    const [templateMeta, setTemplateMeta] = useState<Record<string, { unit?: string }>>({});
    useEffect(() => {
        if (!templateIdKey) {
            setTemplateMeta({});
            return;
        }
        let cancelled = false;
        fetchDatapointEntries(templateIdKey.split(','))
            .then((byId) => {
                if (cancelled) return;
                const meta: Record<string, { unit?: string }> = {};
                for (const id of templateIdKey.split(',')) {
                    const found = byId.get(id);
                    if (found) meta[id] = { unit: found.unit };
                }
                setTemplateMeta(meta);
            })
            .catch(() => {
                /* offline - the live-value fallback below still shows what answers */
            });
        return () => {
            cancelled = true;
        };
    }, [templateIdKey]);

    const hideMissingSubDps = opts.subDpTemplateHideMissing !== false;
    // ── Conditional formatting (issue #572) ──────────────────────────────────
    // One hook for the whole list — rows and their second-line datapoints alike.
    // Per row the list-wide rules come first and the entry's own ones after, so the
    // entry wins per field simply by being later in the array.
    const condItems = useMemo<ElementCondInput[]>(() => {
        const listRules = opts.rowConditions ?? [];
        const out: ElementCondInput[] = [];
        for (const e of entries) {
            const rules = e.conditions?.length ? [...listRules, ...e.conditions] : listRules;
            // `in`, not a truthy value: a datapoint that answered with null is loaded
            // too, and the message effect must not read that as "still waiting".
            if (rules.length)
                out.push({
                    key: e.id,
                    dp: e.id,
                    value: states[e.id]?.val ?? null,
                    loaded: e.id in states,
                    rules,
                });
            for (const sub of entrySubDps.get(e.id) ?? []) {
                if (!sub?.id || !sub.conditions?.length) continue;
                out.push({
                    key: subCondKey(e.id, sub.id),
                    dp: sub.id,
                    value: subValues[sub.id] ?? null,
                    rules: sub.conditions,
                });
            }
        }
        return out;
    }, [entries, opts.rowConditions, states, subValues, entrySubDps]);
    const conds = useElementConditionStyles(condItems);

    const subLineFor = (entry: AutoListEntry) => {
        const list = entrySubDps.get(entry.id);
        if (!list?.length) return null;
        const own = ownSubDps(entry).length > 0;
        // A datapoint missing from the cache but answering with a value counts as
        // present: the cache can still be loading, and it lags fresh objects.
        const usable =
            own || !hideMissingSubDps
                ? list
                : list.filter(
                      (s) => (!s.id && isStampSub(s)) || templateMeta[s.id] !== undefined || subValues[s.id] != null,
                  );
        if (!usable.length) return null;
        const resolved = own ? usable : usable.map((s) => (s.unit ? s : { ...s, unit: templateMeta[s.id]?.unit }));
        return (
            <EntrySubLine
                subDps={resolved}
                values={subValues}
                stamps={subStates}
                mainStamp={states[entry.id]}
                listTransform={opts}
                decimals={decimals}
                numFmt={numFmt}
                entryId={entry.id}
                conds={conds}
            />
        );
    };

    const saveOpts = useCallback(
        (patch: Partial<AutoListOptions>) => {
            onConfigChange({ ...config, options: { ...opts, ...patch } });
        },
        [config, opts, onConfigChange],
    );

    // A switch entry may read its state from a separate status datapoint (Tasmota &
    // co.) — those ids go into the same states map, so every layout (incl. the badges,
    // which draw no control of their own) sees the feedback value.
    const statusIds = [...new Set(entries.flatMap(entryExtraDps))].filter((id) => !entries.some((e) => e.id === id));
    const entryKey = [...entries.map((e) => e.id), ...statusIds].join(',');
    // NB: keyed on entryKey only — no prevKey guard. A prevKey ref survives the
    // StrictMode mount→unmount→remount cycle and would make the remount skip
    // re-subscribing (after the unmount tore the subscriptions down), leaving
    // the list with zero live subscriptions in dev.
    useEffect(() => {
        if (entries.length === 0) return;
        const subIds = [...entries.map((e) => e.id), ...statusIds];
        subIds.forEach((id) => getState(id).then((s) => setStates((prev) => ({ ...prev, [id]: s }))));
        const unsubs = subIds.map((id) =>
            subscribe(id, (s) => {
                setStates((prev) => ({ ...prev, [id]: s }));
            }),
        );
        // The rows' own objects plus the enums — not the whole object DB (#882).
        void fetchDatapointEntries(
            entries.map((e) => e.id),
            { rooms: true },
        ).then((byId) => {
            const nameUpdates: Record<string, string> = {};
            const roomUpdates: Record<string, string[]> = {};
            for (const e of entries) {
                const found = byId.get(e.id);
                if (!found) continue;
                if (!e.label && found.name) nameUpdates[e.id] = found.name;
                // Resolve rooms live so grouping reflects current enum assignments even when
                // the stored entry was added without rooms (e.g. via the datapoint picker).
                if (found.rooms?.length) roomUpdates[e.id] = found.rooms;
            }
            if (Object.keys(nameUpdates).length > 0) setResolvedNames((prev) => ({ ...prev, ...nameUpdates }));
            if (Object.keys(roomUpdates).length > 0) setResolvedRooms((prev) => ({ ...prev, ...roomUpdates }));
        });
        return () => unsubs.forEach((u) => u());
    }, [entryKey]); // eslint-disable-line react-hooks/exhaustive-deps

    // The adapter syncs the stored list in its own rhythm (#893). Asked once per widget
    // and filter: true = leave it to the adapter, false = it does not hold this list
    // (unsaved, PIN-protected view, older adapter) — sync here as before. null = asking.
    const [adapterSyncs, setAdapterSyncs] = useState<boolean | null>(null);
    const filterKey = hasDiscoveryFilter(opts) ? discoveryKey(opts) : '';
    useEffect(() => {
        if (!filterKey) return;
        let live = true;
        askAdapterSync(config.id, false, () => !live).then((r) => {
            if (live && r !== undefined) setAdapterSyncs(r?.managed === true);
        });
        return () => {
            live = false;
        };
    }, [config.id, filterKey]);

    const runLocalSync = useCallback(async () => {
        const { found, searched } = await searchDatapoints(opts);
        const next = autoListSyncRound<AutoListEntry>(opts, found, searched);
        if (next.changed) {
            saveOpts({ entries: next.entries });
            // Frontend only: in the editor the new entries are one more unsaved
            // edit under the save bar — flushing here would push every other
            // unsaved change along with them.
            if (!editMode) {
                saveAll();
                // Scoped: the frontend must not push its theme/groups/popup-config
                // copy along with a dashboard edit.
                saveToIoBroker({ only: ['aura-dashboard'] });
            }
        }
    }, [opts, saveOpts, editMode]);

    // "Sync now" and the first search of an empty list. Outside the editor the adapter
    // does it on the stored list and the new entries come in with the config; the
    // editor searches its own (possibly unsaved) filters.
    const runSync = useCallback(async () => {
        if (!hasDiscoveryFilter(opts)) return;
        setSyncing(true);
        try {
            if (!editMode && adapterSyncs !== false) {
                const r = await askAdapterSync(config.id, true);
                // No answer: the adapter syncs the stored list itself once it is back.
                if (r === undefined) return;
                setAdapterSyncs(r?.managed === true);
                if (r?.managed) return;
            }
            await runLocalSync();
        } finally {
            setSyncing(false);
        }
    }, [opts, editMode, adapterSyncs, config.id, runLocalSync]);

    useEffect(() => {
        if (adapterSyncs !== false || !filterKey) return;
        const timer = setInterval(() => runLocalSync().catch(() => {}), syncMs);
        return () => clearInterval(timer);
    }, [adapterSyncs, filterKey, runLocalSync, syncMs]);

    // A list written with filters but no entries (aura_add_widget over the MCP, a
    // copied config) would say "Noch keine Datenpunkte" until the first interval —
    // search right away instead. Once per mount; the interval takes over after that.
    const initialSyncDone = useRef(false);
    useEffect(() => {
        if (initialSyncDone.current || entries.length > 0 || !hasDiscoveryFilter(opts)) return;
        initialSyncDone.current = true;
        runSync().catch(() => {});
    }, [runSync, entries.length, opts]);

    // Label pipeline: composed name → name pattern (incl. the `{{parent}}` variables) →
    // live `[[dp]]` values. The last step is a hook, so the raw labels of every entry are
    // collected first and the resolver subscribes to all referenced datapoints at once.
    const baseName = (entry: AutoListEntry) =>
        applyDpNameFilter(entry.label || resolvedNames[entry.id] || entry.id.split('.').pop() || entry.id);
    const nameVars = useDpNameVarsList(
        entries.map((e) => e.id),
        opts.namePattern,
    );
    const rawLabel = (entry: AutoListEntry) =>
        formatItemName(
            { id: entry.id, name: baseName(entry), room: entry.rooms?.[0], nameVars: nameVars[entry.id] },
            opts.namePattern,
            opts.nameFilters,
        );
    const resolveDpTokens = useDpTokenResolver(entries.map(rawLabel));
    const getLabel = (entry: AutoListEntry) => {
        const raw = rawLabel(entry);
        if (!hasLiveToken(raw)) return raw;
        const base = baseName(entry);
        // 'Ergebnis' rules were deferred until the value was in — see finishItemName.
        return finishItemName(resolveDpTokens(raw, base), opts.nameFilters, base);
    };

    // ── Value filter ───────────────────────────────────────────────────────────
    // Driven by local state so frontend clicks take effect immediately, not
    // only after the config sync round-trips back from the backend. The menu holds
    // the built-ins plus the admin's own presets; a mode that no longer exists
    // (deleted preset) falls back to 'all' instead of hiding every row.
    const filterChoices = useMemo(() => buildFilterChoices(opts, t), [opts, t]);
    const valueFilter = normalizeFilterMode(viewFilter, filterChoices);

    // Everything a filter rule / the free-text search may look at for one row: the main
    // value plus the second line's extra datapoints - per entry or resolved from the
    // list-wide template, exactly as they are rendered.
    // The timestamps ride along because a sort rule may compare them instead of the
    // value ("letzte Änderung", issue #687) - they cost no extra subscription.
    const filterRow = (entry: AutoListEntry): ListFilterRow => ({
        id: entry.id,
        label: getLabel(entry),
        value: states[entry.id]?.val ?? null,
        ts: states[entry.id]?.ts,
        lc: states[entry.id]?.lc,
        subs: (entrySubDps.get(entry.id) ?? []).map((s) => ({
            id: s.id,
            label: s.label,
            value: subValues[s.id] ?? null,
            ts: subStates[s.id]?.ts,
            lc: subStates[s.id]?.lc,
        })),
    });

    // In editMode the Aura admin view honors a separate backendValueFilter so
    // the editor preview can show what users will see (e.g. only active entries).
    const backendValueFilter = opts.backendValueFilter ?? 'all';
    const effectiveFilter = editMode ? backendValueFilter : valueFilter;
    // The search is a frontend-only affordance; the editor preview ignores it. A term
    // typed before the admin hid the field (or the whole chip) is dropped too -
    // otherwise it would keep filtering with no way left to clear it.
    const searchReachable = !opts.hideFilterSearch && !opts.hideFilterButton;
    const effectiveSearch = editMode || !searchReachable ? '' : searchTerm;

    // Rows of devices that are gone (#925) drop out before any other filter, so the
    // counts and the empty state treat them as not there at all.
    const goneDevices = useHiddenDevices(
        useMemo(() => entries.map((e) => e.id), [entries]),
        { unreachable: opts.hideUnreachable === true, aliasWithoutTarget: opts.hideAliasWithoutTarget === true },
    );
    const presentEntries = useMemo(
        () => (goneDevices.size ? entries.filter((e) => !goneDevices.has(e.id)) : entries),
        [entries, goneDevices],
    );

    const matchedEntries = useMemo(() => {
        let result =
            effectiveFilter === 'all' && !effectiveSearch.trim()
                ? presentEntries
                : presentEntries.filter((e) => {
                      const row = filterRow(e);
                      return (
                          matchesFilterMode(effectiveFilter, opts.filterPresets, row) &&
                          matchesSearch(row, effectiveSearch)
                      );
                  });
        // The rule chain (or the legacy sortBy pair mapped onto it) — the row it reads
        // is the one the filters see, built once per entry rather than per comparison.
        const cmp = makeSortComparator(effectiveSortRules(opts), filterRow, (e) => e.id);
        if (cmp) result = [...result].sort(cmp);
        return result;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        presentEntries,
        states,
        subValues,
        entrySubDps,
        effectiveFilter,
        effectiveSearch,
        opts.filterPresets,
        opts.sortRules,
        opts.sortBy,
        opts.sortOrder,
        opts.sortBy2,
        opts.sortOrder2,
        resolvedNames,
    ]);

    // ── Row cap ──────────────────────────────────────────────────────────────────
    // The rows come from a filter, so their number is a runtime fact and the
    // widget's height could not be planned. `maxRows` turns it back into a known
    // one; the cut is announced by the "+N weitere" row below, never silent.
    // Counting, statistics and the empty check keep looking at ALL matched rows —
    // a sum over the visible slice would be a different number wearing the same
    // label.
    const maxRows = Number.isFinite(opts.maxRows) && (opts.maxRows as number) > 0 ? Math.floor(opts.maxRows!) : 0;
    const visibleEntries = useMemo(
        () => (maxRows ? matchedEntries.slice(0, maxRows) : matchedEntries),
        [matchedEntries, maxRows],
    );
    const hiddenCount = matchedEntries.length - visibleEntries.length;
    const moreRow =
        hiddenCount > 0 && opts.showMore !== false ? (
            <p className="aura-list-more shrink-0 px-3 py-1" style={{ color: 'var(--text-secondary)', fontSize: 11 }}>
                {t('calendar.more', { count: hiddenCount })}
            </p>
        ) : null;

    // ── Room grouping ────────────────────────────────────────────────────────────
    // Partition the (already filtered + sorted) entries by their first room. The
    // room name is rendered as a section heading; entries without a room fall into
    // a trailing bucket labelled noRoomLabel. Returns null when grouping is off.
    const groupByRoom = !!opts.groupByRoom;
    const roomSections = useMemo<{ room: string; entries: AutoListEntry[] }[] | null>(() => {
        if (!groupByRoom) return null;
        const NO_ROOM = '\u0000'; // sorts/keys the no-room bucket without clashing with a real room
        const map = new Map<string, AutoListEntry[]>();
        for (const e of visibleEntries) {
            const rooms = resolvedRooms[e.id] ?? e.rooms;
            const key = rooms?.[0] ?? NO_ROOM;
            const arr = map.get(key);
            if (arr) arr.push(e);
            else map.set(key, [e]);
        }
        const noRoomLabel = opts.noRoomLabel || t('cfg.list.main.noRoom');
        return [...map.keys()]
            .sort((a, b) => {
                if (a === NO_ROOM) return 1;
                if (b === NO_ROOM) return -1;
                return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
            })
            .map((key) => ({ room: key === NO_ROOM ? noRoomLabel : key, entries: map.get(key)! }));
    }, [groupByRoom, visibleEntries, resolvedRooms, opts.noRoomLabel, t]);

    // Aggregate (sum / avg / min / max) of numeric values from visible entries.
    const sumInfo = useMemo(
        () => (opts.showSum ? computeListStats(matchedEntries, states, opts) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [matchedEntries, states, opts, fnsVersion],
    );

    // ── Group action control (switch / dimmer / shutter / momentary) ────────────
    const groupSwitchEnabled = !!opts.groupSwitch;
    const groupActionType = (opts.groupActionType ?? 'switch') as GroupActionType;
    const groupExcludeSet = useMemo(() => new Set(opts.groupExcludeIds ?? []), [opts.groupExcludeIds]);
    const groupSwitchTargets = useMemo<GroupTarget[]>(() => {
        if (!groupSwitchEnabled || groupActionType !== 'switch') return [];
        return entries
            .filter((e) => !groupExcludeSet.has(e.id))
            .map((e) => listEntryTarget(e, states[e.id]?.val ?? null, opts))
            .filter((x): x is GroupTarget => x !== null);
    }, [groupSwitchEnabled, groupActionType, entries, states, opts, groupExcludeSet]);
    const groupDimmerIds = useMemo(
        () => (groupSwitchEnabled ? listDimmerIds(entries, groupExcludeSet) : []),
        [groupSwitchEnabled, entries, groupExcludeSet],
    );
    const groupShutterTargets = useMemo(
        () => (groupSwitchEnabled ? listShutterTargets(entries, groupExcludeSet) : []),
        [groupSwitchEnabled, entries, groupExcludeSet],
    );
    const groupPulseIds = useMemo(
        () => (groupSwitchEnabled ? listPulseIds(entries, groupExcludeSet) : []),
        [groupSwitchEnabled, entries, groupExcludeSet],
    );
    const masterSwitch = groupSwitchEnabled ? (
        <GroupActionControl
            type={groupActionType}
            cfg={opts}
            setState={setState}
            switchTargets={groupSwitchTargets}
            dimmerIds={groupDimmerIds}
            shutterTargets={groupShutterTargets}
            pulseIds={groupPulseIds}
            staggerKey={config.id}
            editing={editMode}
            placeholderHint={t('group.masterPlaceholder')}
            placeholderLabel={t('group.masterPlaceholderShort')}
        />
    ) : null;

    const o = config.options ?? {};
    const showTitle = opts.showTitle !== false;
    const hasHeaderItems = useHasHeaderItems();
    const showIcon = o.showIcon !== false;
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const uiScale = useUiScale();
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const showCount = opts.showCount !== false;
    const showLastChange = !!o.showLastChange;
    const lastChangePos = (o.lastChangePosition as string) ?? 'left';

    const lcOverlay =
        showLastChange && lastChangedTs > 0
            ? (() => {
                  const text = formatLastChange(
                      t as (k: string, v?: Record<string, string | number>) => string,
                      lastChangedTs,
                  );
                  const posStyle: React.CSSProperties =
                      lastChangePos === 'center'
                          ? {
                                position: 'absolute',
                                bottom: 6,
                                left: '50%',
                                transform: 'translateX(-50%)',
                                whiteSpace: 'nowrap',
                            }
                          : lastChangePos === 'right'
                            ? { position: 'absolute', bottom: 6, right: 8 }
                            : { position: 'absolute', bottom: 6, left: 8 };
                  return (
                      <div
                          className="aura-last-change pointer-events-none text-[8px] opacity-50 whitespace-nowrap"
                          style={{ ...posStyle, color: 'var(--text-secondary)' }}
                      >
                          {text}
                      </div>
                  );
              })()
            : null;

    const globalThresholds = opts.colorThresholds;
    const globalActiveColor = opts.activeColor || 'var(--accent-green)';
    const globalInactiveColor = opts.inactiveColor || 'var(--text-secondary)';
    const globalActiveBg = opts.activeBg;
    const globalInactiveBg = opts.inactiveBg;
    const showDividers = opts.showDividers ?? true;
    const rowPadY = standardRowPadY(opts.rowDensity);
    const cellPadY = compactCellPadY(opts.rowDensity);
    const showEntryLastChange = !!opts.showEntryLastChange;
    const HeaderIcon = getWidgetIcon(o.icon as string | undefined, List);

    // ── Shared header ──────────────────────────────────────────────────────────
    // Header items keep the row and its divider even with title and icon off (#676).
    const header =
        showTitle || showIcon || (opts.showSum && sumInfo) || masterSwitch || hasHeaderItems ? (
            <div
                className="shrink-0 py-1.5 flex flex-col gap-1"
                style={{
                    borderBottom: `1px solid ${opts.headerDivider === false ? 'transparent' : 'var(--widget-border)'}`,
                }}
            >
                <TitleRow align={titleAlign} className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        {showIcon && (
                            <HeaderIcon
                                size={iconSize}
                                className="aura-widget-icon shrink-0"
                                style={{ '--aura-icon-color': 'var(--text-secondary)' }}
                            />
                        )}
                        <div className="flex-1 min-w-0">
                            {showTitle && (
                                <p
                                    className="aura-widget-title text-xs font-semibold truncate"
                                    style={{
                                        '--aura-title-color': 'var(--text-secondary)',
                                        textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    }}
                                >
                                    {config.title || t('widget.autolist')}
                                    {showCount && entries.length > 0 && (
                                        <span className="ml-1 opacity-50">
                                            ({valueFilter !== 'all' ? `${matchedEntries.length}/` : ''}
                                            {presentEntries.length})
                                        </span>
                                    )}
                                </p>
                            )}
                            {opts.showSum && sumInfo && (
                                <StatLine
                                    stats={sumInfo}
                                    selected={opts.sumStats}
                                    labels={opts.statLabels}
                                    icons={opts.statIcons}
                                    sumLabel={opts.sumLabel}
                                    decimals={decimals}
                                    numFmt={numFmt}
                                    align={opts.sumAlign ?? 'left'}
                                    fontSize={opts.sumFontSize ?? 10}
                                />
                            )}
                        </div>
                    </div>
                    <HeaderSlotsInline />
                    <div className="flex items-center gap-1 shrink-0">
                        {masterSwitch}
                        {!opts.hideFilterButton && (
                            <ListFilterChip
                                choices={filterChoices}
                                value={valueFilter}
                                onChange={setViewFilter}
                                search={searchTerm}
                                onSearchChange={setSearchTerm}
                                showSearch={!opts.hideFilterSearch}
                                searchPlaceholder={opts.filterSearchPlaceholder}
                                label={filterModeLabel(valueFilter, filterChoices)}
                            />
                        )}
                        <button
                            onClick={runSync}
                            title={t('autoList.syncNow')}
                            className="hover:opacity-70 transition-opacity p-0.5"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            <RefreshCw size={11} className={syncing ? 'animate-spin' : ''} />
                        </button>
                    </div>
                </TitleRow>
                <HeaderSlotsRow2 />
            </div>
        ) : null;

    const empty = (editMode ? entries.length === 0 : matchedEntries.length === 0) && (
        <div className="flex-1 flex items-center justify-center p-4">
            <p className="text-xs text-center" style={{ color: 'var(--text-secondary)' }}>
                {entries.length === 0
                    ? hasDiscoveryFilter(opts)
                        ? syncing || !initialSyncDone.current
                            ? t('autoList.searching')
                            : t('autoList.noMatches')
                        : t(editMode ? 'autoList.emptyEdit' : 'autoList.empty')
                    : filterEmptyText(
                          effectiveFilter,
                          effectiveSearch,
                          filterModeLabel(effectiveFilter, filterChoices),
                          t,
                      )}
            </p>
        </div>
    );

    // 'custom' is no longer offered for lists (utils/widgetLayouts NO_CUSTOM) and is
    // undocumented - the branch stays so dashboards that stored it keep rendering.
    if (layout === 'custom') return <CustomGridView config={config} value="" />;

    const wrap = !!opts.wrapText;
    const labelWrapCls = wrap ? 'break-words [overflow-wrap:anywhere]' : 'truncate';
    // Auto-height mode drops the fill-and-scroll classes so the list grows naturally.
    const rootHCls = autoHeight ? '' : 'h-full';
    const fillCls = autoHeight ? '' : 'aura-scroll flex-1 overflow-auto min-h-0';
    const labelMinPct = Math.max(10, Math.min(90, opts.labelMinPercent ?? 50));
    const valueMaxPct = 100 - labelMinPct;
    const labelContainerStyle: React.CSSProperties | undefined = wrap ? { minWidth: `${labelMinPct}%` } : undefined;

    // When grouping is off, render everything as one section with no heading (room=null).
    const sections: { room: string | null; entries: AutoListEntry[] }[] = roomSections ?? [
        { room: null, entries: visibleEntries },
    ];

    // Configurable look of the room section headings (merged into each call site's style;
    // empty values fall back to the RoomHeader component defaults).
    const roomHeaderStyle: React.CSSProperties = {
        ...(opts.roomHeaderColor ? { color: opts.roomHeaderColor } : {}),
        ...(opts.roomHeaderBg ? { background: opts.roomHeaderBg } : {}),
        ...(opts.roomHeaderFontSize ? { fontSize: `${opts.roomHeaderFontSize}px` } : {}),
    };

    // ── ANZAHL (count) — zeigt nur die Anzahl der Einträge ────────────────────
    if (layout === 'count') {
        const count = effectiveFilter === 'all' ? presentEntries.length : matchedEntries.length;
        return (
            <div className="aura-widget-row relative flex flex-col items-center justify-center h-full gap-1">
                {showIcon && (
                    <HeaderIcon
                        className="aura-widget-icon"
                        size={iconSize}
                        style={{ '--aura-icon-color': 'var(--text-secondary)', opacity: 0.7 }}
                    />
                )}
                <span className="text-xl font-bold tabular-nums leading-none" style={{ color: 'var(--text-primary)' }}>
                    {count}
                </span>
                {showTitle && config.title && (
                    <span
                        className="aura-widget-title text-xs truncate max-w-full px-2 text-center"
                        style={{
                            '--aura-title-color': 'var(--text-secondary)',
                            textAlign: titleAlign as React.CSSProperties['textAlign'],
                        }}
                    >
                        {config.title}
                    </span>
                )}
                {lcOverlay}
            </div>
        );
    }

    // ── KACHELN (card) ─────────────────────────────────────────────────────────
    if (layout === 'card') {
        return (
            <div ref={measureRef} className={`aura-widget-row relative flex flex-col ${rootHCls}`}>
                {header}
                {empty}
                {rowPopup.node}
                {visibleEntries.length > 0 && (
                    <div className={`${fillCls} p-2 flex flex-col gap-2`}>
                        {sections.map((sec) => (
                            <div key={sec.room ?? '__all'}>
                                {sec.room != null && (
                                    <RoomHeader room={sec.room} style={{ ...roomHeaderStyle, marginBottom: 6 }} />
                                )}
                                <div
                                    style={{
                                        display: 'grid',
                                        gridTemplateColumns: `repeat(auto-fill, minmax(${opts.cardMinWidth ?? 90}px, 1fr))`,
                                        gap: 6,
                                        alignContent: 'start',
                                    }}
                                >
                                    {sec.entries.map((entry) => {
                                        const state = states[entry.id] ?? null;
                                        const val = state?.val ?? null;
                                        const rc = conds.get(entry.id);
                                        if (rowHidden(rc)) return null;
                                        const cIcon = partOf(rc, 'icon');
                                        const cName = partOf(rc, 'name');
                                        const cValue = partOf(rc, 'value');
                                        // The row icon comes from a rule, from the entry, or from the
                                        // list-wide default (tab "Icon").
                                        const iconName = cIcon.icon ?? entry.icon ?? opts.entryIcon;
                                        const EntryIcon =
                                            iconName && !cIcon.hide ? getWidgetIcon(iconName, null!) : null;
                                        const entryIconSize =
                                            cIcon.iconSize ?? entry.iconSize ?? opts.entryIconSize ?? 13;
                                        const label = getLabel(entry);
                                        const eOn = isActive(val);
                                        const entryActiveColor = entry.activeColor || globalActiveColor;
                                        const entryInactiveColor = entry.inactiveColor || globalInactiveColor;
                                        const stateBg =
                                            rc?.row?.bg ??
                                            ((eOn
                                                ? entry.activeBg || globalActiveBg
                                                : entry.inactiveBg || globalInactiveBg) ||
                                                'var(--app-bg)');
                                        const lcTs = showEntryLastChange
                                            ? lastChangeTs(state, opts.entryLastChangeSource)
                                            : 0;
                                        const rowProps = rowPopup.row(
                                            entry.id,
                                            label,
                                            { role: entry.role },
                                            entry.clickAction,
                                            entry.popupTitle,
                                            entry.popupHideTitle,
                                        );
                                        return (
                                            <div
                                                key={entry.id}
                                                {...condDisabledProps(
                                                    rowDisabled(rc),
                                                    'rounded-xl p-2.5 flex flex-col gap-2 relative',
                                                )}
                                                style={{
                                                    background: stateBg,
                                                    ...condFx(rc?.row),
                                                    border: '1px solid var(--widget-border)',
                                                    cursor: rowProps ? 'pointer' : undefined,
                                                }}
                                                {...rowProps}
                                            >
                                                <span
                                                    className={`flex items-center gap-1 text-[10px] leading-tight ${labelWrapCls}`}
                                                    style={{
                                                        color: cName.color ?? 'var(--text-secondary)',
                                                        fontSize:
                                                            cName.fontSize ?? entry.fontSize ?? opts.labelFontSize,
                                                        fontWeight: cName.bold ? 700 : undefined,
                                                        fontStyle: cName.italic ? 'italic' : undefined,
                                                        ...condFx(cName),
                                                    }}
                                                >
                                                    {EntryIcon && (
                                                        <EntryIcon
                                                            size={entryIconSize}
                                                            className="shrink-0"
                                                            style={{
                                                                color:
                                                                    cIcon.iconColor ??
                                                                    cIcon.color ??
                                                                    opts.entryIconColor ??
                                                                    'var(--text-secondary)',
                                                                ...condFx(cIcon),
                                                            }}
                                                        />
                                                    )}
                                                    {!cName.hide && (cName.text ?? label)}
                                                </span>
                                                <div className="flex items-center justify-center">
                                                    <CardEntryValue
                                                        cond={cValue}
                                                        entry={entry}
                                                        numeric={numberDps.has(entry.id)}
                                                        val={val}
                                                        statusVal={states[switchStatusDp(entry)]?.val}
                                                        lockVal={states[(entry.contactLockDp ?? '').trim()]?.val}
                                                        presetsJson={states[(entry.presetsDp ?? '').trim()]?.val}
                                                        dpStates={states}
                                                        writable={entry.writable !== false}
                                                        setState={setState}
                                                        thresholds={entry.colorThresholds ?? globalThresholds}
                                                        decimals={entry.decimals ?? decimals}
                                                        numFmt={entry.numberFormat ?? numFmt}
                                                        activeColor={entryActiveColor}
                                                        inactiveColor={entryInactiveColor}
                                                        trueText={opts.trueText}
                                                        falseText={opts.falseText}
                                                        wrap={wrap}
                                                        valueMaxPct={valueMaxPct}
                                                        listTransform={opts}
                                                        listValueFontSize={opts.valueFontSize}
                                                    />
                                                </div>
                                                {subLineFor(entry)}
                                                {opts.showRoom && entry.rooms?.length ? (
                                                    <span
                                                        className="text-[9px] truncate opacity-50"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {entry.rooms.join(', ')}
                                                    </span>
                                                ) : null}
                                                {lcTs > 0 && (
                                                    <div
                                                        className="aura-last-change text-[9px] truncate text-center"
                                                        style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                                    >
                                                        {formatLastChange(
                                                            t as (
                                                                k: string,
                                                                v?: Record<string, string | number>,
                                                            ) => string,
                                                            lcTs,
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
                {moreRow}
                {lcOverlay}
            </div>
        );
    }

    // ── KOMPAKT (compact) — 2-column dense list ────────────────────────────────
    if (layout === 'compact') {
        return (
            <div ref={measureRef} className={`aura-widget-row relative flex flex-col ${rootHCls}`}>
                {header}
                {empty}
                {rowPopup.node}
                {visibleEntries.length > 0 && (
                    <div
                        className={fillCls}
                        style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', alignContent: 'start' }}
                    >
                        {sections.map((sec) => (
                            <Fragment key={sec.room ?? '__all'}>
                                {sec.room != null && (
                                    <RoomHeader room={sec.room} style={{ ...roomHeaderStyle, gridColumn: '1 / -1' }} />
                                )}
                                {sec.entries.map((entry, i) => {
                                    const state = states[entry.id] ?? null;
                                    const val = state?.val ?? null;
                                    const rc = conds.get(entry.id);
                                    if (rowHidden(rc)) return null;
                                    const cIcon = partOf(rc, 'icon');
                                    const cName = partOf(rc, 'name');
                                    const cValue = partOf(rc, 'value');
                                    // The row icon comes from a rule, from the entry, or from the
                                    // list-wide default (tab "Icon").
                                    const iconName = cIcon.icon ?? entry.icon ?? opts.entryIcon;
                                    const EntryIcon = iconName && !cIcon.hide ? getWidgetIcon(iconName, null!) : null;
                                    const entryIconSize = scalePx(
                                        cIcon.iconSize ?? entry.iconSize ?? opts.entryIconSize ?? 13,
                                        uiScale,
                                    );
                                    const label = getLabel(entry);
                                    const isRight = i % 2 === 1;
                                    const eOn = isActive(val);
                                    const entryActiveColor = entry.activeColor || globalActiveColor;
                                    const entryInactiveColor = entry.inactiveColor || globalInactiveColor;
                                    const stateBg =
                                        rc?.row?.bg ??
                                        (eOn ? entry.activeBg || globalActiveBg : entry.inactiveBg || globalInactiveBg);
                                    const lcTs = showEntryLastChange
                                        ? lastChangeTs(state, opts.entryLastChangeSource)
                                        : 0;
                                    const rowProps = rowPopup.row(
                                        entry.id,
                                        label,
                                        { role: entry.role },
                                        entry.clickAction,
                                        entry.popupTitle,
                                        entry.popupHideTitle,
                                    );
                                    return (
                                        // Column wrapper so the second line spans the whole cell instead
                                        // of becoming a third flex item next to label and value.
                                        <div
                                            key={entry.id}
                                            {...condDisabledProps(
                                                rowDisabled(rc),
                                                `flex flex-col gap-1 px-2 ${cellPadY}`,
                                            )}
                                            style={{
                                                background: stateBg,
                                                ...condFx(rc?.row),
                                                borderBottom: showDividers
                                                    ? '1px solid var(--widget-border)'
                                                    : undefined,
                                                borderLeft:
                                                    showDividers && isRight
                                                        ? '1px solid var(--widget-border)'
                                                        : undefined,
                                                cursor: rowProps ? 'pointer' : undefined,
                                            }}
                                            {...rowProps}
                                        >
                                            <div className={`flex gap-1.5 ${wrap ? 'items-start' : 'items-center'}`}>
                                                {EntryIcon && (
                                                    <EntryIcon
                                                        size={entryIconSize}
                                                        className="shrink-0"
                                                        style={{
                                                            color:
                                                                cIcon.iconColor ??
                                                                cIcon.color ??
                                                                opts.entryIconColor ??
                                                                'var(--text-secondary)',
                                                            ...condFx(cIcon),
                                                        }}
                                                    />
                                                )}
                                                <div className="flex-1 min-w-0" style={labelContainerStyle}>
                                                    <span
                                                        className={`block text-[11px] ${labelWrapCls}`}
                                                        style={{
                                                            color: cName.color ?? 'var(--text-primary)',
                                                            fontSize:
                                                                cName.fontSize ?? entry.fontSize ?? opts.labelFontSize,
                                                            fontWeight: cName.bold ? 700 : undefined,
                                                            fontStyle: cName.italic ? 'italic' : undefined,
                                                            ...condFx(cName),
                                                        }}
                                                    >
                                                        {!cName.hide && (cName.text ?? label)}
                                                    </span>
                                                    {lcTs > 0 && (
                                                        <span
                                                            className="aura-last-change block text-[8px] truncate"
                                                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                                        >
                                                            {formatLastChange(
                                                                t as (
                                                                    k: string,
                                                                    v?: Record<string, string | number>,
                                                                ) => string,
                                                                lcTs,
                                                            )}
                                                        </span>
                                                    )}
                                                </div>
                                                <EntryValue
                                                    cond={cValue}
                                                    entry={entry}
                                                    numeric={numberDps.has(entry.id)}
                                                    val={val}
                                                    statusVal={states[switchStatusDp(entry)]?.val}
                                                    lockVal={states[(entry.contactLockDp ?? '').trim()]?.val}
                                                    presetsJson={states[(entry.presetsDp ?? '').trim()]?.val}
                                                    dpStates={states}
                                                    writable={entry.writable !== false}
                                                    setState={setState}
                                                    thresholds={entry.colorThresholds ?? globalThresholds}
                                                    decimals={entry.decimals ?? decimals}
                                                    numFmt={entry.numberFormat ?? numFmt}
                                                    activeColor={entryActiveColor}
                                                    inactiveColor={entryInactiveColor}
                                                    trueText={opts.trueText}
                                                    falseText={opts.falseText}
                                                    wrap={wrap}
                                                    valueMaxPct={valueMaxPct}
                                                    listTransform={opts}
                                                    listValueFontSize={opts.valueFontSize}
                                                />
                                            </div>
                                            {subLineFor(entry)}
                                        </div>
                                    );
                                })}
                            </Fragment>
                        ))}
                    </div>
                )}
                {moreRow}
                {lcOverlay}
            </div>
        );
    }

    // ── BADGES (minimal) — inline pill per entry ───────────────────────────────
    if (layout === 'minimal') {
        return (
            <div ref={measureRef} className={`aura-widget-row relative flex flex-col ${rootHCls}`}>
                {header}
                {empty}
                {rowPopup.node}
                {visibleEntries.length > 0 && (
                    <div className={`${fillCls} p-2 flex flex-wrap gap-1.5 content-start`}>
                        {sections.map((sec) => (
                            <Fragment key={sec.room ?? '__all'}>
                                {sec.room != null && (
                                    <RoomHeader
                                        room={sec.room}
                                        style={{ ...roomHeaderStyle, flexBasis: '100%', width: '100%' }}
                                    />
                                )}
                                {sec.entries.map((entry) => {
                                    const state = states[entry.id] ?? null;
                                    const val = state?.val ?? null;
                                    const rc = conds.get(entry.id);
                                    if (rowHidden(rc)) return null;
                                    const cIcon = partOf(rc, 'icon');
                                    const cName = partOf(rc, 'name');
                                    const cValue = partOf(rc, 'value');
                                    // The row icon comes from a rule, from the entry, or from the
                                    // list-wide default (tab "Icon").
                                    const iconName = cIcon.icon ?? entry.icon ?? opts.entryIcon;
                                    const EntryIcon = iconName && !cIcon.hide ? getWidgetIcon(iconName, null!) : null;
                                    const entryIconSize = scalePx(
                                        cIcon.iconSize ?? entry.iconSize ?? opts.entryIconSize ?? 13,
                                        uiScale,
                                    );
                                    const label = getLabel(entry);
                                    const writable = entry.writable !== false;
                                    // Rich controls have no compact pill form — show their value, no toggle.
                                    const lockValue =
                                        entry.displayType === 'value' ||
                                        entry.displayType === 'slider' ||
                                        (!!entry.displayType && NON_TOGGLE_DISPLAY_TYPES.has(entry.displayType));
                                    const trueLabel = entry.trueLabel ?? opts.trueText;
                                    const falseLabel = entry.falseLabel ?? opts.falseText;
                                    const hasLabels = !!(trueLabel || falseLabel);
                                    const isBool = typeof val === 'boolean';
                                    const isBoolLike =
                                        isBool ||
                                        (!numberDps.has(entry.id) &&
                                            typeof val === 'number' &&
                                            (val === 0 || val === 1));
                                    const on = val === true || val === 1;
                                    // A badge draws no control, so it evaluates the switch itself —
                                    // through the shared rule, so status DP, write values and the
                                    // condition mode work here exactly as in the other layouts.
                                    const forceSwitch = entry.displayType === 'switch';
                                    const switchStatusVal = states[switchStatusDp(entry)]?.val;
                                    const switchActive = forceSwitch
                                        ? switchEntryActive(
                                              entry,
                                              switchReadValue(entry, val, switchStatusVal),
                                              entry.id,
                                          )
                                        : isBoolLike && on;
                                    // Multi-state mapping (window handle etc.): match the value to a
                                    // configured state so the badge shows its label + color + icon.
                                    const stateMatch =
                                        entry.displayType === 'states' ? matchStateMap(entry.states, val) : undefined;
                                    // Window/door contact mapping (HmIP/Boolean/… → closed/tilted/open).
                                    const contactMatch =
                                        entry.displayType === 'contact' ? resolveContactDisplay(entry, val) : undefined;
                                    // The contact's lock datapoint rides along as its own small padlock.
                                    const lockState =
                                        entry.displayType === 'contact'
                                            ? contactLocked(entry, states[(entry.contactLockDp ?? '').trim()]?.val)
                                            : null;
                                    // Display-only conversion / time format (per DP or list-wide).
                                    const disp = entryValueText(
                                        entry,
                                        opts,
                                        val,
                                        entry.decimals ?? decimals,
                                        entry.numberFormat ?? numFmt,
                                        t,
                                    );
                                    // Time datapoint rendered as time/date instead of the raw value.
                                    const timeText =
                                        entry.displayType === 'time'
                                            ? formatEntryTime(entry, disp.value, t)
                                            : entry.displayType === 'datepicker'
                                              ? entryDateText(entry, val)
                                              : null;
                                    // A badge draws no control: a select row prints the label of
                                    // the entry matching its value instead of the raw value.
                                    const selectText =
                                        entry.displayType === 'select'
                                            ? entrySelectLabel(entry, val, states[(entry.presetsDp ?? '').trim()]?.val)
                                            : null;
                                    const roleDisplay =
                                        !stateMatch && !contactMatch && !forceSwitch && isBoolLike && !hasLabels
                                            ? getRoleDisplay(entry.role, val, t)
                                            : null;
                                    // Untouched entries keep printing the raw value unrounded —
                                    // that is the badge's established look.
                                    const plainText = disp.active ? disp.text : val != null ? String(val) : null;
                                    const valueStr =
                                        timeText ??
                                        selectText ??
                                        (contactMatch
                                            ? contactMatch.label
                                            : stateMatch
                                              ? (stateMatch.label ?? String(stateMatch.value))
                                              : roleDisplay
                                                ? roleDisplay.label
                                                : forceSwitch || (isBoolLike && hasLabels)
                                                  ? switchActive
                                                      ? trueLabel || 'AN'
                                                      : falseLabel || 'AUS'
                                                  : plainText != null
                                                    ? `${plainText}${disp.unit && !disp.isTime ? `\u202f${disp.unit}` : ''}`
                                                    : '–');
                                    const entryActiveColor = entry.activeColor || globalActiveColor;
                                    const entryInactiveColor = entry.inactiveColor || globalInactiveColor;
                                    const eOn = isActive(val);
                                    const stateBg =
                                        rc?.row?.bg ??
                                        (eOn ? entry.activeBg || globalActiveBg : entry.inactiveBg || globalInactiveBg);
                                    const pillColor = contactMatch
                                        ? contactMatch.color
                                        : stateMatch
                                          ? (stateMatch.color ?? null)
                                          : roleDisplay
                                            ? roleDisplay.color
                                            : switchActive
                                              ? entryActiveColor
                                              : hasLabels
                                                ? entryInactiveColor
                                                : null;
                                    // A rule wins, then the display-type mapping, then the row icon.
                                    const BadgeIcon = cIcon.hide
                                        ? null
                                        : cIcon.icon
                                          ? getWidgetIcon(cIcon.icon, null!)
                                          : contactMatch
                                            ? getWidgetIcon(contactMatch.icon, null!)
                                            : stateMatch?.icon
                                              ? getWidgetIcon(stateMatch.icon, null!)
                                              : EntryIcon;
                                    const lcTs = showEntryLastChange
                                        ? lastChangeTs(state, opts.entryLastChangeSource)
                                        : 0;
                                    const lcText =
                                        lcTs > 0
                                            ? formatLastChange(
                                                  t as (k: string, v?: Record<string, string | number>) => string,
                                                  lcTs,
                                              )
                                            : '';

                                    // A badge is the whole row, so toggling and opening a popup
                                    // would collide: automatic mode only takes over badges that
                                    // have no toggle of their own (sensors, read-only, numeric).
                                    // An explicitly configured action beats the toggle.
                                    const togglable =
                                        writable &&
                                        !roleDisplay &&
                                        !lockValue &&
                                        (forceSwitch || isBoolLike) &&
                                        !rowPopup.explicit(entry.clickAction);
                                    const rowProps = togglable
                                        ? undefined
                                        : rowPopup.row(
                                              entry.id,
                                              label,
                                              { role: entry.role },
                                              entry.clickAction,
                                              entry.popupTitle,
                                              entry.popupHideTitle,
                                          );
                                    return (
                                        <button
                                            key={entry.id}
                                            {...rowProps}
                                            onClick={(e) => {
                                                if (togglable) {
                                                    if (forceSwitch) {
                                                        const w = switchWriteValues(entry, val);
                                                        setState(entry.id, switchActive ? w.off : w.on);
                                                    } else if (isBool) setState(entry.id, !on);
                                                    else setState(entry.id, on ? 0 : 1);
                                                    return;
                                                }
                                                rowProps?.onClick(e);
                                            }}
                                            title={lcText || undefined}
                                            // A chip IS its value — locking either locks the chip.
                                            {...condDisabledProps(
                                                rowDisabled(rc) || cValue.disable,
                                                'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors hover:opacity-80',
                                            )}
                                            style={{
                                                background:
                                                    stateBg ??
                                                    (pillColor
                                                        ? `color-mix(in srgb, ${pillColor} 12%, transparent)`
                                                        : 'var(--app-bg)'),
                                                color: pillColor ?? 'var(--text-secondary)',
                                                border: `1px solid ${stateBg ? 'transparent' : pillColor ? `color-mix(in srgb, ${pillColor} 34%, transparent)` : 'var(--widget-border)'}`,
                                                cursor: togglable || rowProps ? 'pointer' : 'default',
                                            }}
                                        >
                                            {lockState !== null && <ContactLockBadge locked={lockState} />}
                                            {BadgeIcon && (
                                                <BadgeIcon
                                                    size={entryIconSize}
                                                    className="shrink-0 opacity-70"
                                                    style={{
                                                        color: cIcon.iconColor ?? cIcon.color ?? opts.entryIconColor,
                                                        ...condFx(cIcon),
                                                    }}
                                                />
                                            )}
                                            <span
                                                className="opacity-70 truncate"
                                                style={{
                                                    maxWidth: 80,
                                                    color: cName.color,
                                                    fontSize: cName.fontSize ?? entry.fontSize ?? opts.labelFontSize,
                                                    fontWeight: cName.bold ? 700 : undefined,
                                                    fontStyle: cName.italic ? 'italic' : undefined,
                                                    ...condFx(cName),
                                                }}
                                            >
                                                {!cName.hide && (cName.text ?? label)}
                                            </span>
                                            {!cValue.hide && (
                                                <span
                                                    className="font-semibold tabular-nums"
                                                    style={{
                                                        color:
                                                            cValue.color ??
                                                            (isBoolLike || roleDisplay || stateMatch || contactMatch
                                                                ? 'inherit'
                                                                : 'var(--text-primary)'),
                                                        fontSize:
                                                            cValue.fontSize ??
                                                            entry.valueFontSize ??
                                                            opts.valueFontSize,
                                                        fontWeight: cValue.bold ? 700 : undefined,
                                                        fontStyle: cValue.italic ? 'italic' : undefined,
                                                        ...condFx(cValue),
                                                    }}
                                                >
                                                    {cValue.text ?? valueStr}
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </Fragment>
                        ))}
                    </div>
                )}
                {moreRow}
                {lcOverlay}
            </div>
        );
    }

    // ── STANDARD (default) — full-width rows ───────────────────────────────────
    return (
        <div ref={measureRef} className={`relative flex flex-col ${rootHCls}`}>
            {header}
            {empty}
            {rowPopup.node}
            {visibleEntries.length > 0 && (
                <div className={fillCls}>
                    {sections.map((sec) => (
                        <Fragment key={sec.room ?? '__all'}>
                            {sec.room != null && <RoomHeader room={sec.room} style={roomHeaderStyle} />}
                            {sec.entries.map((entry) => {
                                const state = states[entry.id] ?? null;
                                const val = state?.val ?? null;
                                const rc = conds.get(entry.id);
                                if (rowHidden(rc)) return null;
                                const cIcon = partOf(rc, 'icon');
                                const cName = partOf(rc, 'name');
                                const cValue = partOf(rc, 'value');
                                // The row icon comes from a rule, from the entry, or from the
                                // list-wide default (tab "Icon").
                                const iconName = cIcon.icon ?? entry.icon ?? opts.entryIcon;
                                const EntryIcon = iconName && !cIcon.hide ? getWidgetIcon(iconName, null!) : null;
                                const entryIconSize = scalePx(
                                    cIcon.iconSize ?? entry.iconSize ?? opts.entryIconSize ?? 13,
                                    uiScale,
                                );
                                const label = getLabel(entry);
                                const roomLabel = entry.rooms?.join(', ');
                                const eOn = isActive(val);
                                const entryActiveColor = entry.activeColor || globalActiveColor;
                                const entryInactiveColor = entry.inactiveColor || globalInactiveColor;
                                const stateBg =
                                    rc?.row?.bg ??
                                    (eOn ? entry.activeBg || globalActiveBg : entry.inactiveBg || globalInactiveBg);
                                const lcTs = showEntryLastChange ? lastChangeTs(state, opts.entryLastChangeSource) : 0;
                                const rowProps = rowPopup.row(
                                    entry.id,
                                    label,
                                    { role: entry.role },
                                    entry.clickAction,
                                    entry.popupTitle,
                                    entry.popupHideTitle,
                                );
                                return (
                                    // Column wrapper so the second line spans the whole row instead of
                                    // becoming a third flex item next to label and value.
                                    <div
                                        key={entry.id}
                                        {...condDisabledProps(rowDisabled(rc), `flex flex-col gap-1 px-3 ${rowPadY}`)}
                                        style={{
                                            background: stateBg,
                                            ...condFx(rc?.row),
                                            borderBottom: showDividers ? '1px solid var(--widget-border)' : undefined,
                                            cursor: rowProps ? 'pointer' : undefined,
                                        }}
                                        {...rowProps}
                                    >
                                        <div className={`flex gap-2 ${wrap ? 'items-start' : 'items-center'}`}>
                                            {EntryIcon && (
                                                <EntryIcon
                                                    size={entryIconSize}
                                                    className="shrink-0 mt-0.5"
                                                    style={{
                                                        color:
                                                            cIcon.iconColor ??
                                                            cIcon.color ??
                                                            opts.entryIconColor ??
                                                            'var(--text-secondary)',
                                                        ...condFx(cIcon),
                                                    }}
                                                />
                                            )}
                                            <div className="flex-1 min-w-0" style={labelContainerStyle}>
                                                <div
                                                    className={`text-xs ${labelWrapCls}`}
                                                    style={{
                                                        color: cName.color ?? 'var(--text-primary)',
                                                        fontSize:
                                                            cName.fontSize ?? entry.fontSize ?? opts.labelFontSize,
                                                        fontWeight: cName.bold ? 700 : undefined,
                                                        fontStyle: cName.italic ? 'italic' : undefined,
                                                        ...condFx(cName),
                                                    }}
                                                >
                                                    {!cName.hide && (cName.text ?? label)}
                                                </div>
                                                {opts.showRoom && (roomLabel || entry.id) && (
                                                    <div
                                                        className="text-[10px] truncate"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {roomLabel || entry.id}
                                                    </div>
                                                )}
                                                {opts.showId && (
                                                    <div
                                                        className="text-[9px] truncate font-mono"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {entry.id}
                                                    </div>
                                                )}
                                                {lcTs > 0 && (
                                                    <div
                                                        className="aura-last-change text-[9px] truncate"
                                                        style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                                    >
                                                        {formatLastChange(
                                                            t as (
                                                                k: string,
                                                                v?: Record<string, string | number>,
                                                            ) => string,
                                                            lcTs,
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                            <EntryValue
                                                cond={cValue}
                                                entry={entry}
                                                numeric={numberDps.has(entry.id)}
                                                val={val}
                                                statusVal={states[switchStatusDp(entry)]?.val}
                                                lockVal={states[(entry.contactLockDp ?? '').trim()]?.val}
                                                presetsJson={states[(entry.presetsDp ?? '').trim()]?.val}
                                                dpStates={states}
                                                writable={entry.writable !== false}
                                                setState={setState}
                                                thresholds={entry.colorThresholds ?? globalThresholds}
                                                decimals={entry.decimals ?? decimals}
                                                numFmt={entry.numberFormat ?? numFmt}
                                                activeColor={entryActiveColor}
                                                inactiveColor={entryInactiveColor}
                                                trueText={opts.trueText}
                                                falseText={opts.falseText}
                                                wrap={wrap}
                                                valueMaxPct={valueMaxPct}
                                                listTransform={opts}
                                                listValueFontSize={opts.valueFontSize}
                                            />
                                        </div>
                                        {subLineFor(entry)}
                                    </div>
                                );
                            })}
                        </Fragment>
                    ))}
                </div>
            )}
            {moreRow}
            {lcOverlay}
        </div>
    );
}
