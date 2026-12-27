import { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import type { CellPopupOptions, ClickAction, EnergyFlowNode, EnergyFlowSide, WidgetProps } from '../../types';
import { useT } from '../../i18n';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { getObjectDirect } from '../../hooks/useIoBroker';
import { useRowPopup } from '../../hooks/useRowPopup';
import { useDashboardStore } from '../../store/dashboardStore';
import { cellPopupOpts } from '../../utils/cellPopup';
import type { RowPopupOptions } from '../../utils/rowClickAction';
import { splitDpRef } from '../../utils/dpRef';
import { flowParents } from '../../utils/energyFlowLayout';
import { energyUnitFactor } from '../../utils/energySources';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { EnergyFlowDiagram, type FlowIconKind, type FlowNodeView } from './EnergyFlowDiagram';
import { formatPower, normalizePowerUnit, parsePower, useCssFontScale, usePowerFactors } from './EvccWidget';

/**
 * Energy flow: the house in the middle, every other node a power datapoint
 * docked on one side of it. Generic — PV, grid, battery and consumers are just
 * nodes with a role, so any adapter works; the settings can fill the list from
 * an evcc instance or another energy adapter they recognise.
 *
 * Layout `water` (Wasserfluss): the same nodes with flow rates instead of power
 * (l/min, l/h, m³/h — normalised to l/min from common.unit), drawn as pipes;
 * daily values keep their datapoint's unit (l, m³).
 *
 * A node can hang behind another one (`parent`): it does not count towards the
 * house, and a parent without a datapoint shows the sum of what hangs behind it.
 */

export const ENERGY_FLOW_DEFAULT_SIDE: Record<EnergyFlowNode['role'], EnergyFlowSide> = {
    source: 'top',
    grid: 'right',
    battery: 'left',
    consumer: 'bottom',
};

const ROLE_ICON: Record<EnergyFlowNode['role'], FlowIconKind> = {
    source: 'pv',
    grid: 'grid',
    battery: 'battery',
    consumer: 'plug',
};

export const ENERGY_FLOW_COLOR = {
    source: '#f59e0b',
    import: '#ef4444',
    export: '#10b981',
    battery: '#3b82f6',
    consumer: '#06b6d4',
};

/** Default colours of the water layout: one water blue, returning water teal. */
export const WATER_FLOW_COLOR: typeof ENERGY_FLOW_COLOR = {
    source: '#38bdf8',
    import: '#38bdf8',
    export: '#14b8a6',
    battery: '#38bdf8',
    consumer: '#38bdf8',
};

const WATER_ICON: Record<EnergyFlowNode['role'], FlowIconKind> = {
    source: 'inflow',
    grid: 'meter',
    battery: 'tank',
    consumer: 'tap',
};

export type WaterFlowUnit = 'l/min' | 'l/h' | 'm³/h';

/** Factor from a flow datapoint's common.unit to l/min; unknown units count as l/min. */
export function flowUnitFactor(unit: string | undefined): number {
    const u = (unit ?? '').toLowerCase().replace(/\s+/g, '').replace('³', '3');
    if (/^l\/h$/.test(u)) return 1 / 60;
    if (/^l\/s$/.test(u)) return 60;
    if (/^m3\/h$/.test(u)) return 1000 / 60;
    if (/^m3\/min$/.test(u)) return 1000;
    if (/^m3\/s$/.test(u)) return 60000;
    return 1;
}

/** A flow in l/min in the display unit. */
export function formatFlow(lpm: number, unit: WaterFlowUnit): string {
    if (unit === 'm³/h') return `${((lpm * 60) / 1000).toFixed(2)} m³/h`;
    const v = unit === 'l/h' ? lpm * 60 : lpm;
    return `${v.toFixed(Math.abs(v) < 10 ? 1 : 0)} ${unit}`;
}

/** common.unit per datapoint id ('' while unknown or unset). */
function useUnits(ids: string[]): Record<string, string> {
    const key = ids.join('\u0000');
    const [units, setUnits] = useState<Record<string, string>>({});
    useEffect(() => {
        const list = key ? key.split('\u0000') : [];
        let cancelled = false;
        for (const id of list) {
            getObjectDirect(id)
                .then((obj) => {
                    if (!cancelled) setUnits((u) => ({ ...u, [id]: String(obj?.common?.unit ?? '') }));
                })
                .catch(() => undefined);
        }
        return () => {
            cancelled = true;
        };
    }, [key]);
    return units;
}

/** Water: idle below 0.05 l/min; ripples speed up with the flow. */
const WATER_DIAGRAM = {
    variant: 'water' as const,
    activeMin: 0.05,
    speed: (lpm: number) => 14 + Math.min(70, lpm * 4),
};

/** Nodes carry their own popup settings; nothing is set widget-wide. */
const NO_POPUP_OPTS: RowPopupOptions = {};

const trimRef = (r: string | undefined) => (r ?? '').trim();

export function EnergyFlowWidget({ config }: WidgetProps) {
    const t = useT();
    const o = config.options ?? {};
    const water = config.layout === 'water';
    const palette = water ? WATER_FLOW_COLOR : ENERGY_FLOW_COLOR;
    const roleLabel = (role: EnergyFlowNode['role']) =>
        t(water ? `energyflow.water.role.${role}` : `energyflow.role.${role}`);
    const allNodes = (o.nodes as EnergyFlowNode[] | undefined) ?? [];
    const parents = flowParents(allNodes);
    // Shown: nodes with a datapoint, and those without one that others hang behind.
    const measured = allNodes.filter((n) => trimRef(n.powerDatapoint));
    const withKids = new Set(measured.map((n) => parents.get(n.id)));
    const nodes = allNodes.filter((n) => trimRef(n.powerDatapoint) || withKids.has(n.id));
    const unit = normalizePowerUnit(o.powerUnit);
    const flowUnit = ((o.flowUnit as WaterFlowUnit | undefined) ?? 'l/min') as WaterFlowUnit;
    const fmt = (v: number) => (water ? formatFlow(v, flowUnit) : formatPower(v, unit));
    const homeDp = trimRef(o.homePowerDatapoint as string | undefined);
    const homeEnergyDp = trimRef(o.homeEnergyDatapoint as string | undefined);
    const editMode = useDashboardStore((s) => s.editMode);
    const nodePopup = useRowPopup(config, NO_POPUP_OPTS, editMode);
    const vAlign = (o.diagramVAlign as 'top' | 'center' | 'bottom' | undefined) ?? 'top';
    const hAlign = (o.diagramHAlign as 'stretch' | 'left' | 'center' | 'right' | undefined) ?? 'stretch';

    const [box, setBox] = useState<HTMLDivElement | null>(null);
    const scale = ((o.sizeScale as number) ?? 1) * useCssFontScale(box);

    const powerRefs = [...nodes.map((n) => trimRef(n.powerDatapoint)), homeDp].filter(Boolean);
    const energyRefs = [
        ...nodes.flatMap((n) => [trimRef(n.energyDatapoint), trimRef(n.energy2Datapoint)]),
        homeEnergyDp,
    ].filter(Boolean);
    const socRefs = nodes.map((n) => trimRef(n.socDatapoint)).filter(Boolean);
    const states = useTemplateStates([...new Set([...powerRefs, ...energyRefs, ...socRefs])]);
    const powerIds = [...new Set(powerRefs.map((r) => splitDpRef(r).id))];
    const powerFactors = usePowerFactors(water ? [] : powerIds);
    const flowUnits = useUnits(water ? powerIds : []);
    const energyUnits = useUnits([...new Set(energyRefs.map((r) => splitDpRef(r).id))]);

    /** Power in W (water: flow in l/min), null while unknown. */
    const power = (ref: string): number | null => {
        const raw = parsePower(states[ref]?.val);
        if (raw == null) return null;
        const id = splitDpRef(ref).id;
        return raw * (water ? flowUnitFactor(flowUnits[id]) : (powerFactors[id] ?? 1));
    };
    const energyLine = (ref: string | undefined, label?: string): string[] => {
        const r = trimRef(ref);
        if (!r) return [];
        const raw = parsePower(states[r]?.val);
        if (raw == null) return [];
        const u = energyUnits[splitDpRef(r).id];
        // Water: the amount as the datapoint keeps it (l, m³).
        const text = water
            ? `${raw.toFixed(Math.abs(raw) < 10 ? 2 : Math.abs(raw) < 100 ? 1 : 0)}${u ? ` ${u}` : ''}`
            : (() => {
                  const v = raw * energyUnitFactor(u);
                  return `${v.toFixed(Math.abs(v) < 10 ? 2 : 1)} kWh`;
              })();
        return [label ? `${label} ${text}` : text];
    };

    const byId = new Map(allNodes.map((n) => [n.id, n]));
    const ownPower = (n: EnergyFlowNode) => (power(trimRef(n.powerDatapoint)) ?? 0) * (n.invert ? -1 : 1);
    /** What a measured node sends towards the house; negative = takes from it. */
    const towardsHouse = (n: EnergyFlowNode) => {
        const p = ownPower(n);
        return n.role === 'consumer' ? -Math.max(0, p) : n.role === 'source' ? Math.max(0, p) : p;
    };
    const kidsTowardsHouse = (n: EnergyFlowNode) =>
        measured.filter((c) => parents.get(c.id) === n.id).reduce((sum, c) => sum + towardsHouse(c), 0);
    /** „Rest“: what the node measures beyond the nodes behind it. */
    const restLine = (n: EnergyFlowNode): string[] => {
        if (!n.showRest || !withKids.has(n.id) || power(trimRef(n.powerDatapoint)) == null) return [];
        const own = towardsHouse(n);
        const sign = n.role === 'consumer' || own < 0 ? -1 : 1;
        // Meters do not report at the same moment: a small negative rest is noise.
        return [`${t('energyflow.rest')} ${fmt(Math.max(0, sign * (own - kidsTowardsHouse(n))))}`];
    };

    let inflow = 0;
    const views: FlowNodeView[] = nodes.map((n) => {
        const parent = parents.get(n.id);
        const anchor = (parent && byId.get(parent)) || n;
        const p = ownPower(n);
        const socRaw = trimRef(n.socDatapoint) ? parsePower(states[trimRef(n.socDatapoint)]?.val) : null;
        const soc = socRaw != null && Number.isFinite(socRaw) ? socRaw : null;
        const label = n.label || roleLabel(n.role);
        const base = {
            key: n.id,
            parent,
            side: anchor.side ?? ENERGY_FLOW_DEFAULT_SIDE[anchor.role],
            label,
            icon: (water ? WATER_ICON : ROLE_ICON)[n.role],
            customIcon: n.icon || undefined,
            ring: soc,
            click: n.clickAction
                ? nodePopup.row(
                      splitDpRef(trimRef(n.powerDatapoint)).id,
                      label,
                      undefined,
                      n.clickAction,
                      n.popup?.title,
                      n.popup?.hideTitle,
                      cellPopupOpts(n.popup),
                  )
                : undefined,
        };
        const socLine = [...(soc != null ? [`${Math.round(soc)} %`] : []), ...restLine(n)];
        if (!trimRef(n.powerDatapoint)) {
            // No meter of its own: the sum behind it, in whichever direction it flows.
            const sum = kidsTowardsHouse(n);
            if (n.role !== 'consumer' || sum > 0) inflow += sum;
            return {
                ...base,
                power: Math.abs(sum),
                dir: sum > 0 ? 'in' : sum < 0 ? 'out' : 'none',
                color:
                    n.role === 'grid'
                        ? sum < 0
                            ? n.colorExport || palette.export
                            : n.color || palette.import
                        : n.color || palette[n.role],
                lines: [...socLine, ...energyLine(n.energyDatapoint)],
            };
        }
        // Only what docks at the house counts there; the rest is part of its parent.
        if (!parent && n.role !== 'consumer') inflow += towardsHouse(n);
        switch (n.role) {
            case 'source':
                return {
                    ...base,
                    power: Math.max(0, p),
                    dir: 'in',
                    color: n.color || palette.source,
                    lines: [...socLine, ...energyLine(n.energyDatapoint)],
                };
            case 'grid':
                return {
                    ...base,
                    power: Math.abs(p),
                    dir: p > 0 ? 'in' : p < 0 ? 'out' : 'none',
                    color: p < 0 ? n.colorExport || palette.export : n.color || palette.import,
                    lines: [
                        ...restLine(n),
                        ...energyLine(n.energyDatapoint, t('energyflow.import')),
                        ...energyLine(n.energy2Datapoint, t(water ? 'energyflow.water.export' : 'energyflow.export')),
                    ],
                };
            case 'battery':
                return {
                    ...base,
                    power: Math.abs(p),
                    dir: p > 0 ? 'in' : p < 0 ? 'out' : 'none',
                    color: n.color || palette.battery,
                    lines: [
                        ...socLine,
                        ...energyLine(n.energyDatapoint, t(water ? 'energyflow.water.charged' : 'energyflow.charged')),
                        ...energyLine(
                            n.energy2Datapoint,
                            t(water ? 'energyflow.water.discharged' : 'energyflow.discharged'),
                        ),
                    ],
                };
            default:
                return {
                    ...base,
                    power: Math.max(0, p),
                    dir: 'out',
                    color: n.color || palette.consumer,
                    lines: [...socLine, ...energyLine(n.energyDatapoint)],
                };
        }
    });
    // The house: its own datapoint, or what flows in from sources, grid and battery.
    const homeW = homeDp ? (power(homeDp) ?? 0) : inflow;

    const homeAction = o.homeClickAction as ClickAction | undefined;
    const homePopup = o.homePopup as CellPopupOptions | undefined;
    const homeClick = homeAction
        ? nodePopup.row(
              splitDpRef(homeDp).id,
              t('energyflow.house'),
              undefined,
              homeAction,
              homePopup?.title,
              homePopup?.hideTitle,
              cellPopupOpts(homePopup),
          )
        : undefined;

    const showTitle = o.showTitle !== false && !!config.title;
    const showIcon = o.showIcon !== false;
    const WidgetIcon = getWidgetIcon(o.icon as string | undefined, Zap);
    const header =
        showTitle || showIcon ? (
            <div className="flex items-center shrink-0 min-w-0" style={{ gap: 6 * scale }}>
                {showIcon && (
                    <WidgetIcon
                        className="aura-widget-icon"
                        size={Math.round(((o.iconSize as number) || 20) * scale)}
                        style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                    />
                )}
                {showTitle && (
                    <p
                        className="aura-widget-title truncate flex-1 min-w-0"
                        style={{ '--aura-title-color': 'var(--text-secondary)', fontSize: 12 * scale }}
                    >
                        {config.title}
                    </p>
                )}
            </div>
        ) : null;

    return (
        <div ref={setBox} className="aura-widget-row aura-scroll flex flex-col h-full overflow-auto" style={{ gap: 8 }}>
            {header}
            {nodes.length === 0 ? (
                <p
                    className="aura-energyflow-empty text-xs flex-1 flex items-center justify-center text-center"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    {t(water ? 'energyflow.water.empty' : 'energyflow.empty')}
                </p>
            ) : (
                // Auto margins, not justify-content: a diagram taller than the tile
                // still scrolls from its top instead of being cut off above.
                <div
                    className="aura-energyflow-diagram shrink-0"
                    style={{
                        marginTop: vAlign === 'top' ? undefined : 'auto',
                        marginBottom: vAlign === 'bottom' ? undefined : 'auto',
                    }}
                >
                    <EnergyFlowDiagram
                        nodes={views}
                        house={{ power: Math.max(0, homeW), lines: energyLine(homeEnergyDp), click: homeClick }}
                        fmt={fmt}
                        scale={scale}
                        align={hAlign}
                        {...(water ? WATER_DIAGRAM : {})}
                    />
                </div>
            )}
            {nodePopup.node}
        </div>
    );
}
