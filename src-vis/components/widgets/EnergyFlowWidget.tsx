import { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import type { EnergyFlowNode, EnergyFlowSide, WidgetProps } from '../../types';
import { useT } from '../../i18n';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { getObjectDirect } from '../../hooks/useIoBroker';
import { splitDpRef } from '../../utils/dpRef';
import { energyUnitFactor } from '../../utils/energySources';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { EnergyFlowDiagram, type FlowIconKind, type FlowNodeView } from './EnergyFlowDiagram';
import { formatPower, normalizePowerUnit, parsePower, useCssFontScale, usePowerFactors } from './EvccWidget';

/**
 * Energy flow: the house in the middle, every other node a power datapoint
 * docked on one side of it. Generic — PV, grid, battery and consumers are just
 * nodes with a role, so any adapter works; the settings can fill the list from
 * an evcc instance or another energy adapter they recognise.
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

const COLOR = {
    source: '#f59e0b',
    import: '#ef4444',
    export: '#10b981',
    battery: '#3b82f6',
    consumer: '#06b6d4',
};

/** Factor to kWh per datapoint id, from its common.unit. */
function useEnergyFactors(ids: string[]): Record<string, number> {
    const key = ids.join('\u0000');
    const [factors, setFactors] = useState<Record<string, number>>({});
    useEffect(() => {
        const list = key ? key.split('\u0000') : [];
        let cancelled = false;
        for (const id of list) {
            getObjectDirect(id)
                .then((obj) => {
                    if (!cancelled) setFactors((f) => ({ ...f, [id]: energyUnitFactor(obj?.common?.unit) }));
                })
                .catch(() => undefined);
        }
        return () => {
            cancelled = true;
        };
    }, [key]);
    return factors;
}

const trimRef = (r: string | undefined) => (r ?? '').trim();

export function EnergyFlowWidget({ config }: WidgetProps) {
    const t = useT();
    const o = config.options ?? {};
    const nodes = ((o.nodes as EnergyFlowNode[] | undefined) ?? []).filter((n) => trimRef(n.powerDatapoint));
    const unit = normalizePowerUnit(o.powerUnit);
    const fmt = (w: number) => formatPower(w, unit);
    const homeDp = trimRef(o.homePowerDatapoint as string | undefined);
    const homeEnergyDp = trimRef(o.homeEnergyDatapoint as string | undefined);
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
    const powerFactors = usePowerFactors([...new Set(powerRefs.map((r) => splitDpRef(r).id))]);
    const energyFactors = useEnergyFactors([...new Set(energyRefs.map((r) => splitDpRef(r).id))]);

    /** Power in W, null while unknown. */
    const power = (ref: string): number | null => {
        const raw = parsePower(states[ref]?.val);
        return raw == null ? null : raw * (powerFactors[splitDpRef(ref).id] ?? 1);
    };
    const energyLine = (ref: string | undefined, label?: string): string[] => {
        const r = trimRef(ref);
        if (!r) return [];
        const raw = parsePower(states[r]?.val);
        if (raw == null) return [];
        const v = raw * (energyFactors[splitDpRef(r).id] ?? 1);
        const text = `${v.toFixed(Math.abs(v) < 10 ? 2 : 1)} kWh`;
        return [label ? `${label} ${text}` : text];
    };

    let inflow = 0;
    const views: FlowNodeView[] = nodes.map((n) => {
        const p = (power(trimRef(n.powerDatapoint)) ?? 0) * (n.invert ? -1 : 1);
        const socRaw = trimRef(n.socDatapoint) ? parsePower(states[trimRef(n.socDatapoint)]?.val) : null;
        const soc = socRaw != null && Number.isFinite(socRaw) ? socRaw : null;
        const base = {
            key: n.id,
            side: n.side ?? ENERGY_FLOW_DEFAULT_SIDE[n.role],
            label: n.label || t(`energyflow.role.${n.role}`),
            icon: ROLE_ICON[n.role],
            customIcon: n.icon || undefined,
            ring: soc,
        };
        const socLine = soc != null ? [`${Math.round(soc)} %`] : [];
        switch (n.role) {
            case 'source':
                inflow += Math.max(0, p);
                return {
                    ...base,
                    power: Math.max(0, p),
                    dir: 'in',
                    color: n.color || COLOR.source,
                    lines: [...socLine, ...energyLine(n.energyDatapoint)],
                };
            case 'grid':
                inflow += p;
                return {
                    ...base,
                    power: Math.abs(p),
                    dir: p > 0 ? 'in' : p < 0 ? 'out' : 'none',
                    color: n.color || (p < 0 ? COLOR.export : COLOR.import),
                    lines: [
                        ...energyLine(n.energyDatapoint, t('energyflow.import')),
                        ...energyLine(n.energy2Datapoint, t('energyflow.export')),
                    ],
                };
            case 'battery':
                inflow += p;
                return {
                    ...base,
                    power: Math.abs(p),
                    dir: p > 0 ? 'in' : p < 0 ? 'out' : 'none',
                    color: n.color || COLOR.battery,
                    lines: [
                        ...socLine,
                        ...energyLine(n.energyDatapoint, t('energyflow.charged')),
                        ...energyLine(n.energy2Datapoint, t('energyflow.discharged')),
                    ],
                };
            default:
                return {
                    ...base,
                    power: Math.max(0, p),
                    dir: 'out',
                    color: n.color || COLOR.consumer,
                    lines: [...socLine, ...energyLine(n.energyDatapoint)],
                };
        }
    });
    // The house: its own datapoint, or what flows in from sources, grid and battery.
    const homeW = homeDp ? (power(homeDp) ?? 0) : inflow;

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
                    {t('energyflow.empty')}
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
                        house={{ power: Math.max(0, homeW), lines: energyLine(homeEnergyDp) }}
                        fmt={fmt}
                        scale={scale}
                        align={hAlign}
                    />
                </div>
            )}
        </div>
    );
}
