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
import { isSourceToken } from '../utils/conditionSources';
import { CLIMATE_PROFILES, MODE_PLACEHOLDER, applyModeSlug, getProfile } from '../utils/climateProfiles';
import type { WidgetConfig } from '../types';
import { collectWidgetSites, forEachDpField, formatDpPath } from '../utils/dpRefs';
import { deviceCardVars } from '../utils/deviceCard';
import { substituteWidget } from '../utils/popupPlaceholders';
import { isForeignOption } from '../utils/foreignOptions';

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
    /** `url`: the field holds a web address, which no datapoint field can use — reported without probing. */
    kind?: 'url';
}

/** `http://…`, `https://…` & co. — a web address typed into a datapoint field. */
const URL_VALUE = /^[a-z][a-z0-9+.-]*:\/\//i;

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

/** Collect all DP-bearing string fields in a widget config (see forEachDpField). */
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
        // Condition/badge sources `{dp}` and `{list:any}`, `{list:count}` … stand for the
        // widget's own value or its list entries, not for an ioBroker object (#1133).
        if (isSourceToken(trimmed)) return;
        let probe: string[] | undefined;
        let kind: BrokenRef['kind'];
        if (URL_VALUE.test(trimmed)) {
            // Never an ioBroker id. The field writes/reads a datapoint, so a URL there
            // does nothing — worth reporting, but as what it is, not as "missing".
            kind = 'url';
        } else if (trimmed.includes(MODE_PLACEHOLDER)) {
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
            kind,
        });
    };

    forEachDpField(widget, (path, value) => {
        // A leftover of another widget type (copied mediaplayer chips on a value widget)
        // is never read — and the editor has no field to fix it in.
        if (path[0] === 'options' && typeof path[1] === 'string' && isForeignOption(widget.type, path[1])) return;
        push(formatDpPath(path), value);
    });
    return refs;
}

function collectAllRefs(): BrokenRef[] {
    const sites = collectWidgetSites({
        layouts: useDashboardStore.getState().layouts,
        defs: useGroupDefsStore.getState().defs,
        views: usePopupConfigStore.getState().views,
    });
    // Device card children (#743) are checked once per card with `{{dp}}` & co.
    // resolved against that card's datapoint — as a bare def the placeholders would
    // be skipped and the fixed DPs counted once more.
    return sites.flatMap((s) =>
        collectRefs(s.card ? substituteWidget(s.widget, deviceCardVars(s.card)) : s.widget, s.location, s.routeTo),
    );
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
            const urls = refs.filter((r) => r.kind === 'url');
            const dpRefs = refs.filter((r) => r.kind !== 'url');
            const unique = Array.from(new Set(dpRefs.flatMap(probeOf)));
            if (unique.length === 0) {
                setBroken(urls);
                return;
            }
            const r = await sendToDirect<{ ok: boolean; missing?: string[] }>(NS, 'checkDps', { ids: unique });
            const missing = new Set<string>(
                r && typeof r === 'object' && 'missing' in r && Array.isArray((r as { missing?: string[] }).missing)
                    ? (r as { missing: string[] }).missing
                    : [],
            );
            setBroken([...dpRefs.filter((ref) => probeOf(ref).every((id) => missing.has(id))), ...urls]);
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
