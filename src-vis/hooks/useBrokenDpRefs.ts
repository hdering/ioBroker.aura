import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { useDashboardStore } from '../store/dashboardStore';
import { useGroupDefsStore } from '../store/groupDefsStore';
import { usePopupConfigStore } from '../store/popupConfigStore';
import { isDirty, subscribeDirty } from '../store/persistManager';
import { healthChecksSuppressed } from './healthChecks';
import { sendToDirect } from './useIoBroker';
import { NS } from '../utils/namespace';
import { baseDpId } from '../utils/dpRef';
import { CLIMATE_PROFILES, MODE_PLACEHOLDER, applyModeSlug, getProfile } from '../utils/climateProfiles';
import type { WidgetConfig } from '../types';
import { hostsGroupDef } from '../utils/groupTypes';
import { deviceCardVars } from '../utils/deviceCard';
import { substituteWidget } from '../utils/popupPlaceholders';

export interface BrokenRef {
    widgetId: string;
    widgetTitle: string;
    widgetType: string;
    location: string; // e.g. "Layout / Tab"
    field: string; // e.g. "datapoint" or "options.targetDp"
    dp: string;
    routeTo?: string; // optional deep link to the widget's edit UI
    /** Ids actually probed; the ref is broken only when ALL of them are missing. Defaults to [dp]. */
    probe?: string[];
}

/** Every mode slug any climate profile knows — fallback when the widget names no profile. */
const ALL_MODE_SLUGS = Array.from(new Set(CLIMATE_PROFILES.flatMap((p) => Object.values(p.modeSlugs ?? {}))));

/**
 * The air-control widget stores mode-dependent ids with a literal `{mode}` that it
 * fills live (#701). Such an id never exists as written, so it is probed once per
 * known mode slug. `null` = no slug known, the id cannot be checked at all.
 */
function modeProbeIds(widget: WidgetConfig, dp: string): string[] | null {
    const profile = getProfile(widget.options?.deviceType as string | undefined);
    const own = Object.values(profile?.modeSlugs ?? {});
    const slugs = own.length > 0 ? own : ALL_MODE_SLUGS;
    if (slugs.length === 0) return null;
    return slugs.map((slug) => applyModeSlug(dp, slug));
}

/** A `{word}` token — a placeholder resolved at render time, never part of a real id. */
const SINGLE_PLACEHOLDER = /\{[A-Za-z_]+\}/;

/** Collect all DP-bearing string fields in a widget config. Picks up the
 *  top-level `datapoint` plus any nested key ending in `Dp` or `Datapoint`
 *  inside options (handles TimerWidget events[].targetDp, light_*Dp, etc.). */
function collectRefs(widget: WidgetConfig, location: string, routeTo: string | undefined): BrokenRef[] {
    const refs: BrokenRef[] = [];
    const push = (field: string, dp: string) => {
        if (typeof dp !== 'string') return;
        const trimmed = dp.trim();
        if (!trimmed) return;
        // Popup widgets use handlebars-style placeholders like "{{dp}}" that are
        // resolved at render time — they are not real ioBroker IDs and would
        // always show up as "missing" if we checked them.
        if (trimmed.includes('{{') || trimmed.includes('}}')) return;
        let probe: string[] | undefined;
        if (trimmed.includes(MODE_PLACEHOLDER)) {
            const ids = modeProbeIds(widget, trimmed);
            if (!ids) return;
            probe = ids;
        } else if (SINGLE_PLACEHOLDER.test(trimmed)) {
            // Row-level placeholders filled per row at runtime (status overview
            // rowActions `{id}` `{device}` `{serial}` `{name}` `{room}`, #1008) —
            // the written id is a template, not an ioBroker object.
            return;
        }
        refs.push({
            widgetId: widget.id,
            widgetTitle: widget.title || t('widget.noTitle'),
            widgetType: widget.type,
            location,
            field,
            dp: trimmed,
            routeTo,
            probe,
        });
    };

    if (typeof widget.datapoint === 'string' && widget.datapoint.trim()) {
        push('datapoint', widget.datapoint);
    }

    const walk = (obj: unknown, path: string): void => {
        if (!obj || typeof obj !== 'object') return;
        if (Array.isArray(obj)) {
            obj.forEach((item, i) => walk(item, `${path}[${i}]`));
            return;
        }
        for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
            const here = `${path}.${key}`;
            if (typeof val === 'string' && (key.endsWith('Dp') || key.endsWith('Datapoint'))) {
                push(here, val);
            } else if (val && typeof val === 'object') {
                walk(val, here);
            }
        }
    };
    walk(widget.options, 'options');

    return refs;
}

const isGroupHost = (w: WidgetConfig): boolean => hostsGroupDef(w);

function collectAllRefs(): BrokenRef[] {
    const out: BrokenRef[] = [];
    const layouts = useDashboardStore.getState().layouts;
    const defs = useGroupDefsStore.getState().defs;
    const views = usePopupConfigStore.getState().views;

    // Build a defId -> host map so group children can deep-link into the editor.
    // A defId is hosted by a group/panels widget that lives either on a dashboard
    // tab or inside a popup view, possibly nested inside other group defs. The
    // editor can only focus a *top-level* widget, so we walk each host's def tree
    // and map every reachable defId (including nested ones) back to that same host.
    // Defs that never appear here are orphans (no widget references them anymore)
    // and are skipped below — listing their broken DPs would be noise the user
    // can neither locate nor fix.
    type ParentLoc = { parent: WidgetConfig; route: string; locationPrefix: string };
    const defIdToParent = new Map<string, ParentLoc>();
    // Device card defs (#743) are checked once per card with `{{dp}}` & co. resolved
    // against that card's datapoint — not as a bare def, where the placeholders
    // would be skipped and the fixed DPs counted once more.
    const cardDefs = new Set<string>();
    const collectCard = (card: WidgetConfig, location: string, route: string): void => {
        if (card.type !== 'devicecard' || !hostsGroupDef(card)) return;
        cardDefs.add(card.options.defId);
        const vars = deviceCardVars(card);
        const where = `${location} · in ${card.title || card.type}`;
        for (const child of defs[card.options.defId] ?? []) {
            out.push(...collectRefs(substituteWidget(child, vars), where, route));
        }
    };
    // First-wins (Map.has guard) keeps the deep-link stable when a defId is
    // referenced from multiple hosts, and doubles as cycle protection while
    // recursing through nested group defs.
    const mapDefTree = (defId: string, loc: ParentLoc): void => {
        if (!defId || defIdToParent.has(defId)) return;
        defIdToParent.set(defId, loc);
        for (const child of defs[defId] ?? []) {
            if (isGroupHost(child)) mapDefTree(child.options!.defId as string, loc);
        }
    };

    for (const l of layouts) {
        const multiSection = l.sections.length > 1;
        for (const sec of l.sections) {
            const locationPrefix = multiSection ? `${l.name} / ${sec.name} / ` : `${l.name} / `;
            for (const tab of sec.tabs) {
                for (const w of tab.widgets) {
                    const route = `/admin/editor?layout=${encodeURIComponent(l.id)}&tab=${encodeURIComponent(tab.id)}&focus=${encodeURIComponent(w.id)}`;
                    if (isGroupHost(w)) {
                        mapDefTree(w.options!.defId as string, {
                            parent: w,
                            route,
                            locationPrefix: `${locationPrefix}${tab.name}`,
                        });
                    }
                    collectCard(w, `${locationPrefix}${tab.name}`, route);
                    out.push(...collectRefs(w, `${locationPrefix}${tab.name}`, route));
                }
            }
        }
    }

    for (const v of views) {
        const locationPrefix = `Popup ${v.name || v.id}`;
        for (const w of v.widgets) {
            const route = `/admin/popups/${encodeURIComponent(v.id)}?focus=${encodeURIComponent(w.id)}`;
            if (isGroupHost(w)) mapDefTree(w.options!.defId as string, { parent: w, route, locationPrefix });
            collectCard(w, locationPrefix, route);
            out.push(...collectRefs(w, locationPrefix, route));
        }
    }

    for (const [defId, children] of Object.entries(defs)) {
        const parentLoc = defIdToParent.get(defId);
        if (!parentLoc) continue; // orphaned def — not reachable from any dashboard/popup
        if (cardDefs.has(defId)) continue; // checked per card above
        const location = `${parentLoc.locationPrefix} · in ${parentLoc.parent.title || parentLoc.parent.type}`;
        for (const w of children) {
            out.push(...collectRefs(w, location, parentLoc.route));
        }
    }
    return out;
}

export interface BrokenDpRefsState {
    broken: BrokenRef[];
    loading: boolean;
    refresh: () => Promise<void>;
}

export function useBrokenDpRefs(): BrokenDpRefsState {
    const [broken, setBroken] = useState<BrokenRef[]>([]);
    const [loading, setLoading] = useState(false);

    const refresh = useCallback(async () => {
        if (healthChecksSuppressed()) {
            setBroken([]);
            return;
        }
        // Group / device card children live only in RAM and arrive with the config
        // load. Checked before that, only top-level widgets count and every DP
        // inside a group is silently left out (#859). The effect below re-runs on hydration.
        if (!useGroupDefsStore.getState().hydrated) return;
        setLoading(true);
        try {
            const refs = collectAllRefs();
            // Existence is checked per bare state ID; the JSON-path suffix is a display detail.
            const probeOf = (r: BrokenRef) => (r.probe ?? [r.dp]).map(baseDpId);
            const unique = Array.from(new Set(refs.flatMap(probeOf)));
            if (unique.length === 0) {
                setBroken([]);
                return;
            }
            const r = await sendToDirect<{ ok: boolean; missing?: string[] }>(NS, 'checkDps', { ids: unique });
            const missing = new Set<string>(
                r && typeof r === 'object' && 'missing' in r && Array.isArray((r as { missing?: string[] }).missing)
                    ? (r as { missing: string[] }).missing
                    : [],
            );
            setBroken(refs.filter((ref) => probeOf(ref).every((id) => missing.has(id))));
        } finally {
            setLoading(false);
        }
    }, []);

    const hydrated = useGroupDefsStore((s) => s.hydrated);
    useEffect(() => {
        if (hydrated) void refresh();
    }, [refresh, hydrated]);

    const wasDirtyRef = useRef(isDirty());
    useEffect(() => {
        return subscribeDirty(() => {
            const now = isDirty();
            if (wasDirtyRef.current && !now) void refresh();
            wasDirtyRef.current = now;
        });
    }, [refresh]);

    return { broken, loading, refresh };
}
