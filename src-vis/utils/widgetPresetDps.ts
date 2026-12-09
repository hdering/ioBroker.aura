import type { WidgetConfig, CustomCell, BackgroundImage } from '../types';
import { WIDGET_BY_TYPE } from '../widgetRegistry';
import { isDpOptionKey } from './dpOptionKeys';
import { DEF_HOST_TYPES } from './groupTypes';
import { t, type TranslationKey } from '../i18n';

// ─────────────────────────────────────────────────────────────────────────────
// Datapoint slot collection for Widget-Designer presets.
//
// A preset stores a full widget blueprint with concrete datapoint IDs. When the
// preset is inserted somewhere else, the user must re-point those DPs. This
// module walks the (already cloned, in-memory) widget + its group definitions and
// returns a flat list of DpSlots. Each slot carries a setter closure that writes
// straight into the target objects — no path DSL needed.
//
// DP fields are recognised via the codebase-wide naming convention: option keys
// ending in `Dp` / `Datapoint`, the top-level `datapoint`, custom-grid cell
// `dpId`, and echart series `datapointId`.
// ─────────────────────────────────────────────────────────────────────────────

/** Secondary DPs that are auto-detected from the primary DP's siblings and are
 *  NOT shown as individual pickers in the insert dialog. */
export const AUTO_DP_KEYS = new Set(['batteryDp', 'unreachDp']);

/** Translation keys of the labels for well-known DP option keys. Falls back to the
 *  raw key when a label is missing. */
export const DP_KEY_LABELS: Record<string, TranslationKey> = {
    datapoint: 'presetDp.datapoint',
    actualDatapoint: 'presetDp.actualDatapoint',
    localTempDatapoint: 'presetDp.localTempDatapoint',
    humidityDatapoint: 'presetDp.humidityDatapoint',
    pressureDatapoint: 'presetDp.pressureDatapoint',
    switchDp: 'presetDp.switchDp',
    brightnessDp: 'presetDp.brightnessDp',
    hueDp: 'presetDp.hueDp',
    saturationDp: 'presetDp.saturationDp',
    rDp: 'presetDp.rDp',
    gDp: 'presetDp.gDp',
    bDp: 'presetDp.bDp',
    colorDp: 'presetDp.colorDp',
    temperatureDp: 'presetDp.temperatureDp',
    effectDp: 'presetDp.effectDp',
    activityDp: 'presetDp.activityDp',
    directionDp: 'presetDp.directionDp',
    actualPositionDp: 'presetDp.actualPositionDp',
    tiltDp: 'presetDp.tiltDp',
    actualTiltDp: 'presetDp.actualTiltDp',
    stopDp: 'presetDp.stopDp',
    openDp: 'presetDp.openDp',
    closeDp: 'presetDp.closeDp',
    lockDp: 'presetDp.lockDp',
    batteryDp: 'presetDp.batteryDp',
    unreachDp: 'presetDp.unreachDp',
    windowDp: 'presetDp.windowDp',
    lastChangeDatapoint: 'presetDp.lastChangeDatapoint',
    wcValueDp: 'presetDp.wcValueDp',
};

export interface DpSlot {
    /** Unique id within one collection pass. */
    id: string;
    /** Picker label shown to the user. */
    label: string;
    /** Grouping heading (widget / child title) for sectioning the dialog. */
    group: string;
    /** The DP currently stored in the preset (used to pre-fill the picker). */
    originalDpId: string;
    /** Battery/unreach etc. — filled automatically from the primary DP, hidden in UI. */
    isAuto: boolean;
    /** True for the widget's main `datapoint` field (the anchor for auto-detection). */
    isMain: boolean;
    /** The option key (e.g. 'batteryDp') or 'datapoint' / 'dpId' / 'datapointId'. */
    optionKey: string;
    /** Groups slots that share one options object (widget or group child), so
     *  auto slots can be filled from their owner's primary DP. */
    ownerKey: string;
    /** Write a new DP into the underlying (cloned) object. */
    apply: (newDpId: string) => void;
}

/** Last segment of a datapoint id (e.g. `…Bad.TEMPERATURE` → `TEMPERATURE`). */
function dpLeaf(dpId?: string): string {
    if (typeof dpId !== 'string' || !dpId.trim()) return '';
    return dpId.split('.').pop() ?? '';
}

function extractCells(options: Record<string, unknown> | undefined): CustomCell[] {
    const grid = options?.customGrid;
    if (Array.isArray(grid)) return grid as CustomCell[];
    if (grid && typeof grid === 'object' && Array.isArray((grid as { cells?: unknown }).cells)) {
        return (grid as { cells: CustomCell[] }).cells;
    }
    return [];
}

/**
 * Walk a widget config (+ its group definitions) and collect every datapoint
 * reference as a DpSlot with a setter closure. Mutating closures write into the
 * exact objects passed in, so call this on the already-cloned graph you intend to
 * commit.
 */
export function collectDpSlots(widget: WidgetConfig, groupDefs?: Record<string, WidgetConfig[]>): DpSlot[] {
    const slots: DpSlot[] = [];
    let seq = 0;
    const visitedDefs = new Set<string>();
    const usedNames = new Map<string, number>();

    // A descriptive, unique heading per building block so the user can tell which
    // datapoint goes where. Prefer the widget's title; otherwise fall back to the
    // widget-type label plus the original DP's leaf segment for context
    // (e.g. "Wert · TEMPERATURE"). Duplicates get a numeric suffix.
    function uniqueOwnerName(cfg: WidgetConfig): string {
        const title = cfg.title?.trim();
        const typeLabel = WIDGET_BY_TYPE[cfg.type]?.label || cfg.type;
        const leaf = dpLeaf(cfg.datapoint);
        const base = title || (leaf ? `${typeLabel} · ${leaf}` : typeLabel);
        const n = usedNames.get(base) ?? 0;
        usedNames.set(base, n + 1);
        return n === 0 ? base : `${base} (${n + 1})`;
    }

    function addConfig(cfg: WidgetConfig, ownerPath: string): void {
        const ownerKey = ownerPath;
        const groupName = uniqueOwnerName(cfg);

        // Main datapoint (anchor for auto-detection).
        if (typeof cfg.datapoint === 'string' && cfg.datapoint.trim()) {
            slots.push({
                id: `slot-${seq++}`,
                label: t(DP_KEY_LABELS.datapoint),
                group: groupName,
                originalDpId: cfg.datapoint,
                isAuto: false,
                isMain: true,
                optionKey: 'datapoint',
                ownerKey,
                apply: (v) => {
                    cfg.datapoint = v;
                },
            });
        }

        // Secondary DPs in options (*Dp / *Datapoint).
        const opts = cfg.options;
        if (opts) {
            for (const key of Object.keys(opts)) {
                if (!isDpOptionKey(key) || key === 'datapoint') continue;
                const val = opts[key];
                if (typeof val !== 'string' || !val.trim()) continue;
                slots.push({
                    id: `slot-${seq++}`,
                    label: DP_KEY_LABELS[key] ? t(DP_KEY_LABELS[key]) : key,
                    group: groupName,
                    originalDpId: val,
                    isAuto: AUTO_DP_KEYS.has(key),
                    isMain: false,
                    optionKey: key,
                    ownerKey,
                    apply: (v) => {
                        opts[key] = v;
                    },
                });
            }

            // Custom-grid cells (Universal widget & custom-layout widgets).
            const cells = extractCells(opts);
            cells.forEach((cell, i) => {
                if (typeof cell.dpId !== 'string' || !cell.dpId.trim()) return;
                slots.push({
                    id: `slot-${seq++}`,
                    label: cell.text?.trim() || t('presetDp.cell', { n: i + 1 }),
                    group: t('presetDp.cellsGroup', { name: groupName }),
                    originalDpId: cell.dpId,
                    isAuto: false,
                    isMain: false,
                    optionKey: 'dpId',
                    ownerKey: `${ownerKey}:cell:${i}`,
                    apply: (v) => {
                        cell.dpId = v;
                    },
                });
            });

            // Background image bound to a datapoint (Erweitert → Hintergrundbild).
            const bg = opts.bgImage as BackgroundImage | undefined;
            if (bg && typeof bg.dp === 'string' && bg.dp.trim()) {
                slots.push({
                    id: `slot-${seq++}`,
                    label: t('bgImage.label'),
                    group: groupName,
                    originalDpId: bg.dp,
                    isAuto: false,
                    isMain: false,
                    optionKey: 'bgImage.dp',
                    ownerKey,
                    apply: (v) => {
                        bg.dp = v;
                    },
                });
            }

            // ECharts series datapoints.
            const series = opts.echartSeries;
            if (Array.isArray(series)) {
                (series as Array<Record<string, unknown>>).forEach((s, i) => {
                    if (typeof s.datapointId !== 'string' || !s.datapointId.trim()) return;
                    slots.push({
                        id: `slot-${seq++}`,
                        label: (typeof s.name === 'string' && s.name.trim()) || t('presetDp.series', { n: i + 1 }),
                        group: t('presetDp.seriesGroup', { name: groupName }),
                        originalDpId: s.datapointId,
                        isAuto: false,
                        isMain: false,
                        optionKey: 'datapointId',
                        ownerKey: `${ownerKey}:series:${i}`,
                        apply: (v) => {
                            s.datapointId = v;
                        },
                    });
                });
            }

            // Recurse into group / panels children.
            if (DEF_HOST_TYPES.has(cfg.type) && typeof opts.defId === 'string') {
                const defId = opts.defId;
                if (groupDefs && groupDefs[defId] && !visitedDefs.has(defId)) {
                    visitedDefs.add(defId);
                    groupDefs[defId].forEach((child, i) => addConfig(child, `${ownerKey}:child:${defId}:${i}`));
                }
            }
        }
    }

    addConfig(widget, 'root');
    return slots;
}
