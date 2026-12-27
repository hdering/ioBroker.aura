/**
 * Settings of the energy-flow widget: one list of nodes (popup), the house, the look.
 * The list can be filled from an energy instance (evcc incl. its loadpoints, or any
 * adapter the source scoring recognises) and from the power meters ioBroker has.
 */
import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, MousePointerClick, Plus, Trash2, Sparkles } from 'lucide-react';
import type { CellPopupOptions, ClickAction, EnergyFlowNode, EnergyFlowSide, WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { de, type TranslationKey } from '../../i18n/de';
import { ConfigSection, SubGroup } from './ConfigSection';
import { ClickActionEditor } from './ClickActionEditor';
import { ConfigModal } from './ConfigModal';
import { IconPickerModal } from './IconPickerModal';
import { Unavailable } from './Unavailable';
import { getStateDirect } from '../../hooks/useIoBroker';
import { partActionFromEditorOptions, partActionToEditorOptions, type PartClickAction } from '../../utils/cellPopup';
import { splitDpRef } from '../../utils/dpRef';
import { flowParents } from '../../utils/energyFlowLayout';
import { isPowerState } from '../../utils/powerMeters';
import type { DatapointEntry } from '../../hooks/useDatapointList';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { instanceLabel, isEvccInstance } from '../../utils/energySources';
import { DpField, findDatapoints, readInstanceObjects, useEnergyInstances } from '../widgets/EvccWidget';
import { ENERGY_FLOW_COLOR, ENERGY_FLOW_DEFAULT_SIDE, WATER_FLOW_COLOR } from '../widgets/EnergyFlowWidget';
import { ColorField } from './list/listFieldUi';

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputSty: CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const labelCls = 'text-[11px] mb-1 block';
const labelSty: CSSProperties = { color: 'var(--text-secondary)' };

const ROLES: EnergyFlowNode['role'][] = ['source', 'grid', 'battery', 'consumer'];
const SIDES: EnergyFlowSide[] = ['top', 'bottom', 'left', 'right'];
const ROLE_ICON: Record<EnergyFlowNode['role'], string> = {
    source: 'lucide:sun',
    grid: 'lucide:utility-pole',
    battery: 'lucide:battery-medium',
    consumer: 'lucide:plug',
};

/** getStateDirect with a deadline: a datapoint nobody answers for must not hang the takeover. */
const readState = (id: string) =>
    Promise.race([
        getStateDirect(id).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
    ]);

const newId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Nodes for an energy instance: PV, grid and battery from the datapoint mapping the
 * evcc widget uses, and for evcc each loadpoint as a consumer with the vehicle's SoC.
 */
async function nodesFromInstance(
    instance: string,
    label: (role: EnergyFlowNode['role']) => string,
    loadpointLabel: (n: number) => string,
): Promise<{ nodes: EnergyFlowNode[]; home?: string }> {
    const found = await findDatapoints(instance);
    const nodes: EnergyFlowNode[] = [];
    if (found.pv) nodes.push({ id: newId(), role: 'source', label: label('source'), powerDatapoint: found.pv });
    if (found.grid) nodes.push({ id: newId(), role: 'grid', label: label('grid'), powerDatapoint: found.grid });
    // evcc's status.battery is one JSON object with soc and power.
    const battJson = !!found.batterySoc && /\.status\.battery$/i.test(found.batterySoc) && !found.batteryPower;
    const battPower = battJson ? `${found.batterySoc}?power` : found.batteryPower;
    if (battPower)
        nodes.push({
            id: newId(),
            role: 'battery',
            label: label('battery'),
            powerDatapoint: battPower,
            socDatapoint: battJson ? `${found.batterySoc}?soc` : found.batterySoc,
        });
    const evcc = isEvccInstance(instance);
    if (evcc) {
        const ids = new Set((await readInstanceObjects(instance)).map((c) => c.id));
        for (let n = 1; n <= 8; n++) {
            const base = `${instance}.loadpoint.${n}.status`;
            if (!ids.has(`${base}.chargePower`)) continue;
            const [title, heating] = await Promise.all([
                ids.has(`${base}.title`) ? readState(`${base}.title`) : null,
                ids.has(`${base}.chargerFeatureHeating`) ? readState(`${base}.chargerFeatureHeating`) : null,
            ]);
            const isHeating = heating?.val === true || heating?.val === 'true';
            nodes.push({
                id: newId(),
                role: 'consumer',
                label: (title?.val ? String(title.val) : '') || loadpointLabel(n),
                icon: isHeating ? 'lucide:flame' : 'lucide:car',
                powerDatapoint: `${base}.chargePower`,
                ...(!isHeating && ids.has(`${base}.vehicleSoc`) ? { socDatapoint: `${base}.vehicleSoc` } : {}),
            });
        }
    }
    // evcc's homePower leaves the loadpoints out; without it the house is the sum of what flows in.
    return { nodes, home: evcc ? undefined : found.home };
}

/** Tint per role in the editor list (the diagram itself colours grid/battery by direction). */
const ROLE_TINT: Record<EnergyFlowNode['role'], string> = {
    source: '#f59e0b',
    grid: '#64748b',
    battery: '#3b82f6',
    consumer: '#06b6d4',
};
const WATER_ROLE_ICON: Record<EnergyFlowNode['role'], string> = {
    source: 'lucide:droplets',
    grid: 'lucide:gauge',
    battery: 'lucide:cylinder',
    consumer: 'lucide:shower-head',
};

/** Flow-rate units the water layout reads from common.unit. */
const FLOW_UNIT = /^(l|m[³3])\s*\/\s*(s|min|h)$/i;

/**
 * Translation for the current layout: the water layout has its own text for
 * every key that exists as `energyflow.water.*` (Durchfluss for Leistung …).
 */
function useFlowT(water: boolean) {
    const t = useT();
    return useCallback(
        (key: TranslationKey, vars?: Record<string, string | number>) => {
            const wk = key.replace(/^energyflow\./, 'energyflow.water.');
            return t(water && wk in de ? (wk as TranslationKey) : key, vars);
        },
        [t, water],
    );
}

/** Order of the side groups: as one reads the diagram, top to bottom. */
const SIDE_ORDER: EnergyFlowSide[] = ['top', 'left', 'right', 'bottom'];
const ownSide = (n: EnergyFlowNode): EnergyFlowSide => n.side ?? ENERGY_FLOW_DEFAULT_SIDE[n.role];

/** Small house with the one side marked, as the group header's glyph. */
function SideGlyph({ side }: { side: EnergyFlowSide }) {
    const bar = {
        top: { x: 3, y: 0, w: 10, h: 2 },
        bottom: { x: 3, y: 14, w: 10, h: 2 },
        left: { x: 0, y: 3, w: 2, h: 10 },
        right: { x: 14, y: 3, w: 2, h: 10 },
    }[side];
    return (
        <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden className="shrink-0">
            <rect x={4} y={4} width={8} height={8} rx={2} fill="none" stroke="currentColor" strokeWidth={1.3} />
            <rect {...{ x: bar.x, y: bar.y, width: bar.w, height: bar.h }} rx={1} fill="var(--accent)" />
        </svg>
    );
}

/** "Klick-Aktion" button of a node or the house; opens the standard editor in its own popup. */
function PartClickButton({
    config,
    name,
    datapoint,
    part,
    onChange,
    className,
}: {
    config: WidgetConfig;
    name: string;
    datapoint: string;
    part: PartClickAction;
    onChange: (v: PartClickAction) => void;
    className: string;
}) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const on = !!part.clickAction;
    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={`${className} w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium hover:opacity-90`}
                style={{
                    background: on ? 'var(--accent)' : 'var(--app-bg)',
                    border: `1px solid ${on ? 'var(--accent)' : 'var(--app-border)'}`,
                    color: on ? '#fff' : 'var(--text-primary)',
                }}
            >
                <span className="flex items-center gap-1.5">
                    <MousePointerClick size={14} />
                    {t('wf.menu.clickAction')}
                </span>
                <span
                    className="text-[10px] px-1.5 py-0.5 rounded-full"
                    style={{
                        background: on ? '#ffffff33' : 'var(--app-border)',
                        color: on ? '#fff' : 'var(--text-secondary)',
                    }}
                >
                    {on ? t('design.override.on') : t('design.override.off')}
                </span>
            </button>
            <p className="text-[10px] mt-1" style={labelSty}>
                {t('energyflow.clickHint')}
            </p>
            {open && (
                <ConfigModal
                    title={`${t('wf.menu.clickAction')} · ${name}`}
                    maxWidth={480}
                    maxHeight={560}
                    padded
                    onClose={() => setOpen(false)}
                >
                    <ClickActionEditor
                        config={{
                            ...config,
                            datapoint: splitDpRef(datapoint).id,
                            options: partActionToEditorOptions(part),
                        }}
                        onConfigChange={(next) => onChange(partActionFromEditorOptions(next.options))}
                    />
                </ConfigModal>
            )}
        </>
    );
}

function NodesEditor({
    config,
    value,
    onChange,
    water,
}: {
    config: WidgetConfig;
    value: EnergyFlowNode[];
    onChange: (v: EnergyFlowNode[]) => void;
    water: boolean;
}) {
    const t = useFlowT(water);
    const [iconFor, setIconFor] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const parents = flowParents(value);
    const kidsOf = (id: string) => value.filter((n) => parents.get(n.id) === id);
    const patch = (id: string, p: Partial<EnergyFlowNode>) =>
        onChange(value.map((n) => (n.id === id ? { ...n, ...p } : n)));
    /** Nodes that share an order: the same side of the house, or behind the same node. */
    const placeOf = (n: EnergyFlowNode) => parents.get(n.id) ?? `side:${ownSide(n)}`;
    /** Order only counts within a place: step past the neighbour there. */
    const move = (id: string, d: -1 | 1) => {
        const i = value.findIndex((n) => n.id === id);
        const place = placeOf(value[i]);
        const same = value.map((n, k) => (placeOf(n) === place ? k : -1)).filter((k) => k >= 0);
        const j = same[same.indexOf(i) + d];
        if (j === undefined) return;
        // Move past the neighbour only; nodes elsewhere keep their places.
        const next = value.filter((_, k) => k !== i);
        next.splice(j, 0, value[i]);
        onChange(next);
    };
    const editing = value.find((n) => n.id === iconFor);
    const powerOnly = useMemo(
        () => ({
            label: t('energyflow.powerOnly'),
            test: water
                ? (dp: DatapointEntry) => FLOW_UNIT.test(String(dp.unit ?? '').trim())
                : (dp: DatapointEntry) =>
                      isPowerState({ _id: dp.id, common: { role: dp.role, unit: dp.unit, type: dp.type } }),
        }),
        [t, water],
    );
    const iconBtn = 'w-7 h-7 rounded-md flex items-center justify-center shrink-0 hover:opacity-80 disabled:opacity-25';
    const groups = SIDE_ORDER.map((side) => ({
        side,
        nodes: value.filter((n) => !parents.has(n.id) && ownSide(n) === side),
    })).filter((g) => g.nodes.length);
    const nameOf = (n: EnergyFlowNode) => n.label || t(`energyflow.role.${n.role}`);

    const renderNode = (n: EnergyFlowNode, idx: number, count: number) => {
        const Icon = getWidgetIcon(n.icon || (water ? WATER_ROLE_ICON : ROLE_ICON)[n.role], null);
        const open = openId === n.id;
        const twoValues = n.role === 'grid' || n.role === 'battery';
        const palette = water ? WATER_FLOW_COLOR : ENERGY_FLOW_COLOR;
        const tint = n.color || (water ? palette[n.role === 'grid' ? 'import' : n.role] : ROLE_TINT[n.role]);
        const dp = splitDpRef(n.powerDatapoint).id;
        const parent = parents.get(n.id);
        const hasKids = kidsOf(n.id).length > 0;
        return (
            <div
                key={n.id}
                className="aura-energyflow-node rounded-lg overflow-hidden"
                data-node={n.id}
                data-open={open ? 'true' : undefined}
                style={{
                    border: `1px solid ${open ? 'var(--accent)' : 'var(--app-border)'}`,
                    background: 'var(--app-surface)',
                }}
            >
                <div className="flex items-center gap-2 px-2 py-1.5">
                    <button
                        type="button"
                        onClick={() => setIconFor(n.id)}
                        className="aura-energyflow-node-icon w-8 h-8 rounded-full flex items-center justify-center shrink-0 hover:opacity-80"
                        style={{ background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: tint }}
                        title={t('energyflow.icon')}
                    >
                        <Icon size={15} />
                    </button>
                    <button
                        type="button"
                        onClick={() => setOpenId(open ? null : n.id)}
                        className="aura-energyflow-node-toggle flex-1 min-w-0 text-left"
                    >
                        <span
                            className="block text-xs font-medium truncate"
                            style={{ color: n.label ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                        >
                            {n.label || t(`energyflow.role.${n.role}`)}
                        </span>
                        <span className="block text-[11px] truncate" style={labelSty}>
                            {t(`energyflow.role.${n.role}`)}
                            {' · '}
                            {!dp && hasKids ? (
                                t('energyflow.sumOfChildren')
                            ) : (
                                <span className="font-mono" style={dp ? undefined : { color: '#ef4444' }}>
                                    {dp || t('energyflow.noDp')}
                                </span>
                            )}
                        </span>
                    </button>
                    <button
                        type="button"
                        onClick={() => move(n.id, -1)}
                        disabled={idx === 0}
                        className={`aura-energyflow-node-up ${iconBtn}`}
                        style={{ color: 'var(--text-secondary)' }}
                        title={t('energyflow.up')}
                    >
                        <ArrowUp size={14} />
                    </button>
                    <button
                        type="button"
                        onClick={() => move(n.id, 1)}
                        disabled={idx === count - 1}
                        className={`aura-energyflow-node-down ${iconBtn}`}
                        style={{ color: 'var(--text-secondary)' }}
                        title={t('energyflow.down')}
                    >
                        <ArrowDown size={14} />
                    </button>
                    <button
                        type="button"
                        onClick={() =>
                            // What hung behind it docks at the house again.
                            onChange(
                                value
                                    .filter((x) => x.id !== n.id)
                                    .map((x) => (x.parent === n.id ? { ...x, parent: undefined } : x)),
                            )
                        }
                        className={`aura-energyflow-node-remove ${iconBtn}`}
                        style={{ color: 'var(--text-secondary)' }}
                        title={t('energyflow.remove')}
                    >
                        <Trash2 size={14} />
                    </button>
                    <button
                        type="button"
                        onClick={() => setOpenId(open ? null : n.id)}
                        className={iconBtn}
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <ChevronDown
                            size={15}
                            style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}
                        />
                    </button>
                </div>
                {open && (
                    <div
                        className="aura-energyflow-node-body space-y-3 px-3 pt-3 pb-3"
                        style={{ borderTop: '1px solid var(--app-border)' }}
                    >
                        <div>
                            <label className={labelCls} style={labelSty}>
                                {t('energyflow.name')}
                            </label>
                            <input
                                type="text"
                                value={n.label}
                                onChange={(e) => patch(n.id, { label: e.target.value })}
                                placeholder={t(`energyflow.role.${n.role}`)}
                                className={`aura-energyflow-node-name ${inputCls}`}
                                style={inputSty}
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className={labelCls} style={labelSty}>
                                    {t('energyflow.role')}
                                </label>
                                <select
                                    value={n.role}
                                    onChange={(e) => patch(n.id, { role: e.target.value as EnergyFlowNode['role'] })}
                                    className={`aura-energyflow-node-role ${inputCls}`}
                                    style={inputSty}
                                >
                                    {ROLES.map((r) => (
                                        <option key={r} value={r}>
                                            {t(`energyflow.role.${r}`)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <Unavailable reason={parent ? t('energyflow.sideFromParent') : null}>
                                    <label className={labelCls} style={labelSty}>
                                        {t('energyflow.side')}
                                    </label>
                                    <select
                                        value={n.side ?? ''}
                                        onChange={(e) =>
                                            patch(n.id, {
                                                side: (e.target.value || undefined) as EnergyFlowSide | undefined,
                                            })
                                        }
                                        className={`aura-energyflow-node-side ${inputCls}`}
                                        style={inputSty}
                                    >
                                        <option value="">
                                            {t('energyflow.sideAuto', {
                                                side: t(`energyflow.side.${ENERGY_FLOW_DEFAULT_SIDE[n.role]}`),
                                            })}
                                        </option>
                                        {SIDES.map((s) => (
                                            <option key={s} value={s}>
                                                {t(`energyflow.side.${s}`)}
                                            </option>
                                        ))}
                                    </select>
                                </Unavailable>
                            </div>
                        </div>
                        <div>
                            <Unavailable reason={hasKids ? t('energyflow.parentHasChildren') : null}>
                                <label className={labelCls} style={labelSty}>
                                    {t('energyflow.parent')}
                                </label>
                                <select
                                    value={parent ?? ''}
                                    onChange={(e) => patch(n.id, { parent: e.target.value || undefined })}
                                    className={`aura-energyflow-node-parent ${inputCls}`}
                                    style={inputSty}
                                >
                                    <option value="">{t('energyflow.house')}</option>
                                    {value
                                        .filter((x) => x.id !== n.id && !parents.has(x.id))
                                        .map((x) => (
                                            <option key={x.id} value={x.id}>
                                                {nameOf(x)}
                                            </option>
                                        ))}
                                </select>
                            </Unavailable>
                        </div>
                        <DpField
                            label={t('energyflow.power')}
                            hint={hasKids ? t('energyflow.powerHintSum') : t(`energyflow.powerHint.${n.role}`)}
                            optionKey="ef-power"
                            presetFilter={powerOnly}
                            placeholder={t('cfg.cellEditor.eg', { example: 'shelly.0.plug.power' })}
                            value={n.powerDatapoint}
                            onChange={(v) => patch(n.id, { powerDatapoint: v ?? '' })}
                            className={inputCls}
                            style={inputSty}
                        />
                        <label className="flex items-center gap-2 text-[11px] cursor-pointer" style={labelSty}>
                            <input
                                type="checkbox"
                                className="aura-energyflow-node-invert"
                                checked={!!n.invert}
                                onChange={(e) => patch(n.id, { invert: e.target.checked || undefined })}
                            />
                            {t('energyflow.invert')}
                        </label>
                        <Unavailable reason={hasKids && dp ? null : t('energyflow.restNeeds')}>
                            <label className="flex items-center gap-2 text-[11px] cursor-pointer" style={labelSty}>
                                <input
                                    type="checkbox"
                                    className="aura-energyflow-node-rest"
                                    checked={!!n.showRest}
                                    onChange={(e) => patch(n.id, { showRest: e.target.checked || undefined })}
                                />
                                {t('energyflow.showRest')}
                            </label>
                        </Unavailable>
                        <div className="aura-energyflow-node-colors flex items-end gap-4">
                            <ColorField
                                label={t(n.role === 'grid' ? 'energyflow.colorImport' : 'energyflow.color')}
                                value={n.color}
                                fallback={palette[n.role === 'grid' ? 'import' : n.role]}
                                onChange={(v) => patch(n.id, { color: v })}
                            />
                            {n.role === 'grid' && (
                                <ColorField
                                    label={t('energyflow.colorExport')}
                                    value={n.colorExport}
                                    fallback={palette.export}
                                    onChange={(v) => patch(n.id, { colorExport: v })}
                                />
                            )}
                        </div>
                        <div className="space-y-2 pt-2" style={{ borderTop: '1px dashed var(--app-border)' }}>
                            <div
                                className="text-[10px] font-semibold uppercase tracking-wide"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                {t('energyflow.more')}
                            </div>
                            <DpField
                                label={t('energyflow.soc')}
                                hint="(%)"
                                optionKey="ef-soc"
                                placeholder={t('cfg.cellEditor.eg', { example: 'sma.0.battery.soc' })}
                                value={n.socDatapoint ?? ''}
                                onChange={(v) => patch(n.id, { socDatapoint: v || undefined })}
                                className={inputCls}
                                style={inputSty}
                            />
                            <DpField
                                label={t(
                                    n.role === 'grid'
                                        ? 'energyflow.energyImport'
                                        : n.role === 'battery'
                                          ? 'energyflow.energyCharged'
                                          : 'energyflow.energy',
                                )}
                                hint={water ? '(l/m³)' : '(Wh/kWh)'}
                                optionKey="ef-energy"
                                placeholder={t('cfg.cellEditor.eg', { example: '0_userdata.0.energy.today' })}
                                value={n.energyDatapoint ?? ''}
                                onChange={(v) => patch(n.id, { energyDatapoint: v || undefined })}
                                className={inputCls}
                                style={inputSty}
                            />
                            <Unavailable reason={twoValues ? null : t('energyflow.energy2Only')}>
                                <DpField
                                    label={t(
                                        n.role === 'battery'
                                            ? 'energyflow.energyDischarged'
                                            : 'energyflow.energyExport',
                                    )}
                                    hint={water ? '(l/m³)' : '(Wh/kWh)'}
                                    optionKey="ef-energy2"
                                    placeholder={t('cfg.cellEditor.eg', { example: '0_userdata.0.energy.today' })}
                                    value={n.energy2Datapoint ?? ''}
                                    onChange={(v) => patch(n.id, { energy2Datapoint: v || undefined })}
                                    className={inputCls}
                                    style={inputSty}
                                />
                            </Unavailable>
                        </div>
                        <div style={{ borderTop: '1px dashed var(--app-border)', paddingTop: 10 }}>
                            <PartClickButton
                                config={config}
                                name={n.label || t(`energyflow.role.${n.role}`)}
                                datapoint={n.powerDatapoint}
                                part={n}
                                onChange={(v) => patch(n.id, v)}
                                className="aura-energyflow-node-click"
                            />
                        </div>
                    </div>
                )}
            </div>
        );
    };

    return (
        <div className="aura-energyflow-nodes space-y-4">
            <p className="text-[11px]" style={labelSty}>
                {t('energyflow.nodesHint')}
            </p>
            {groups.map((g) => (
                <div key={g.side} className="aura-energyflow-group space-y-1.5" data-side={g.side}>
                    <div
                        className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <SideGlyph side={g.side} />
                        {t(`energyflow.side.${g.side}`)}
                        <span className="font-normal opacity-70">· {g.nodes.length}</span>
                    </div>
                    {g.nodes.map((n, i) => {
                        const kids = kidsOf(n.id);
                        return (
                            <div key={n.id} className="space-y-1.5">
                                {renderNode(n, i, g.nodes.length)}
                                {kids.length > 0 && (
                                    <div
                                        className="aura-energyflow-children space-y-1.5 ml-4 pl-2.5"
                                        style={{ borderLeft: '2px solid var(--app-border)' }}
                                    >
                                        {kids.map((c, j) => renderNode(c, j, kids.length))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            ))}
            <button
                type="button"
                onClick={() => {
                    const id = newId();
                    onChange([...value, { id, role: 'consumer', label: '', powerDatapoint: '' }]);
                    setOpenId(id);
                }}
                className="aura-energyflow-add w-full flex items-center justify-center gap-1.5 text-xs py-2 rounded-lg hover:opacity-80"
                style={{ border: '1px dashed var(--accent)', color: 'var(--accent)' }}
            >
                <Plus size={13} /> {t('energyflow.add')}
            </button>
            {editing && (
                <IconPickerModal
                    current={editing.icon ?? ''}
                    onSelect={(name) => {
                        patch(editing.id, { icon: name || undefined });
                        setIconFor(null);
                    }}
                    onClose={() => setIconFor(null)}
                />
            )}
        </div>
    );
}

export function EnergyFlowConfig({
    config,
    onConfigChange,
}: {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}) {
    const water = config.layout === 'water';
    const t = useFlowT(water);
    const o = config.options ?? {};
    const set = (patch: Record<string, unknown>) => onConfigChange({ ...config, options: { ...o, ...patch } });
    const nodes = (o.nodes as EnergyFlowNode[] | undefined) ?? [];
    const parents = flowParents(nodes);
    /** Where a node sits, for the summary: its side, or the node it hangs behind. */
    const placeLabel = (n: EnergyFlowNode) => {
        const p = nodes.find((x) => x.id === parents.get(n.id));
        return p
            ? t('energyflow.behind', { name: p.label || t(`energyflow.role.${p.role}`) })
            : t(`energyflow.side.${ownSide(n)}`);
    };
    const setNodes = (v: EnergyFlowNode[]) => set({ nodes: v.length ? v : undefined });
    const instances = useEnergyInstances();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [report, setReport] = useState<string | null>(null);
    const sizeScale = (o.sizeScale as number) ?? 1;

    const takeFrom = async (instance: string) => {
        setBusy(instance);
        setReport(null);
        try {
            const res = await nodesFromInstance(
                instance,
                (role) => t(`energyflow.role.${role}`),
                (n) => t('evcc.loadpoint', { n }),
            );
            // Only what is not there yet: taking over twice changes nothing.
            const have = new Set(nodes.map((n) => n.powerDatapoint));
            const fresh = res.nodes.filter((n) => !have.has(n.powerDatapoint));
            const patch: Record<string, unknown> = { nodes: [...nodes, ...fresh] };
            if (res.home && !o.homePowerDatapoint) patch.homePowerDatapoint = res.home;
            set(patch);
            setReport(t('energyflow.taken', { n: String(fresh.length), instance: instanceLabel(instance) }));
        } finally {
            setBusy(null);
        }
    };

    return (
        <>
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                <SubGroup title={t('energyflow.nodes')}>
                    <div className="space-y-2">
                        {nodes.length > 0 && (
                            <ul className="aura-energyflow-summary space-y-0.5">
                                {nodes.map((n) => (
                                    <li key={n.id} className="text-[11px] truncate" style={labelSty}>
                                        {n.label || t(`energyflow.role.${n.role}`)} · {placeLabel(n)}
                                    </li>
                                ))}
                            </ul>
                        )}
                        <button
                            type="button"
                            onClick={() => setOpen(true)}
                            className="aura-energyflow-open w-full text-xs px-2.5 py-2 rounded-lg hover:opacity-80 text-left"
                            style={inputSty}
                        >
                            {t('energyflow.edit', { n: String(nodes.length) })}
                        </button>
                        {/* Energy instances deliver power, nothing for the water layout. */}
                        {(water ? [] : (instances ?? [])).map((inst) => (
                            <button
                                key={inst.instance}
                                type="button"
                                disabled={!!busy}
                                onClick={() => void takeFrom(inst.instance)}
                                className="aura-energyflow-take w-full flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-lg hover:opacity-80 text-left disabled:opacity-50"
                                data-instance={inst.instance}
                                style={{
                                    background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                                    color: 'var(--accent)',
                                    border: '1px solid color-mix(in srgb, var(--accent) 27%, transparent)',
                                }}
                            >
                                <Sparkles size={12} />
                                {busy === inst.instance
                                    ? t('energyflow.taking')
                                    : t('energyflow.take', { instance: instanceLabel(inst.instance) })}
                            </button>
                        ))}
                        {report && (
                            <p className="aura-energyflow-report text-[10px]" style={labelSty}>
                                {report}
                            </p>
                        )}
                    </div>
                </SubGroup>
                <SubGroup title={t('energyflow.house')}>
                    <div className="space-y-2">
                        <DpField
                            label={t('energyflow.housePower')}
                            hint={t('energyflow.housePowerHint')}
                            optionKey="ef-home"
                            placeholder={t('cfg.cellEditor.eg', { example: 'shelly.0.em.power' })}
                            value={(o.homePowerDatapoint as string) ?? ''}
                            onChange={(v) => set({ homePowerDatapoint: v })}
                            className={inputCls}
                            style={inputSty}
                        />
                        <DpField
                            label={t('energyflow.houseEnergy')}
                            hint={water ? '(l/m³)' : '(Wh/kWh)'}
                            optionKey="ef-home-energy"
                            placeholder={t('cfg.cellEditor.eg', { example: '0_userdata.0.energy.today' })}
                            value={(o.homeEnergyDatapoint as string) ?? ''}
                            onChange={(v) => set({ homeEnergyDatapoint: v })}
                            className={inputCls}
                            style={inputSty}
                        />
                        <div>
                            <PartClickButton
                                config={config}
                                name={t('energyflow.house')}
                                datapoint={(o.homePowerDatapoint as string) ?? ''}
                                part={{
                                    clickAction: o.homeClickAction as ClickAction | undefined,
                                    popup: o.homePopup as CellPopupOptions | undefined,
                                }}
                                onChange={(v) => set({ homeClickAction: v.clickAction, homePopup: v.popup })}
                                className="aura-energyflow-house-click"
                            />
                        </div>
                    </div>
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                <div className="space-y-3">
                    {water ? (
                        <div>
                            <label className={labelCls} style={labelSty}>
                                {t('energyflow.water.unit')}
                            </label>
                            <select
                                value={(o.flowUnit as string) ?? 'l/min'}
                                onChange={(e) =>
                                    set({ flowUnit: e.target.value === 'l/min' ? undefined : e.target.value })
                                }
                                className={`aura-energyflow-flowunit ${inputCls}`}
                                style={inputSty}
                            >
                                <option value="l/min">l/min</option>
                                <option value="l/h">l/h</option>
                                <option value="m³/h">m³/h</option>
                            </select>
                        </div>
                    ) : (
                        <div>
                            <label className={labelCls} style={labelSty}>
                                {t('evcc.powerUnit')}
                            </label>
                            <select
                                value={(o.powerUnit as string) ?? 'kW'}
                                onChange={(e) => set({ powerUnit: e.target.value })}
                                className={`aura-energyflow-unit ${inputCls}`}
                                style={inputSty}
                            >
                                <option value="kW">kW</option>
                                <option value="W">W</option>
                                <option value="auto">{t('evcc.powerUnitAuto')}</option>
                            </select>
                        </div>
                    )}
                    <div>
                        <label className={`${labelCls} flex items-center justify-between`} style={labelSty}>
                            <span>{t('energyflow.size')}</span>
                            <span style={{ color: 'var(--text-primary)' }}>{sizeScale.toFixed(2)}×</span>
                        </label>
                        <input
                            type="range"
                            min={0.5}
                            max={2}
                            step={0.05}
                            value={sizeScale}
                            onChange={(e) => set({ sizeScale: Number(e.target.value) })}
                            className="aura-energyflow-size w-full"
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <label className={labelCls} style={labelSty}>
                                {t('energyflow.vAlign')}
                            </label>
                            <select
                                value={(o.diagramVAlign as string) ?? 'top'}
                                onChange={(e) =>
                                    set({ diagramVAlign: e.target.value === 'top' ? undefined : e.target.value })
                                }
                                className={`aura-energyflow-valign ${inputCls}`}
                                style={inputSty}
                            >
                                <option value="top">{t('energyflow.align.top')}</option>
                                <option value="center">{t('energyflow.align.center')}</option>
                                <option value="bottom">{t('energyflow.align.bottom')}</option>
                            </select>
                        </div>
                        <div>
                            <label className={labelCls} style={labelSty}>
                                {t('energyflow.hAlign')}
                            </label>
                            <select
                                value={(o.diagramHAlign as string) ?? 'stretch'}
                                onChange={(e) =>
                                    set({ diagramHAlign: e.target.value === 'stretch' ? undefined : e.target.value })
                                }
                                className={`aura-energyflow-halign ${inputCls}`}
                                style={inputSty}
                            >
                                <option value="stretch">{t('energyflow.align.stretch')}</option>
                                <option value="left">{t('energyflow.align.left')}</option>
                                <option value="center">{t('energyflow.align.center')}</option>
                                <option value="right">{t('energyflow.align.right')}</option>
                            </select>
                        </div>
                    </div>
                </div>
            </ConfigSection>
            {open && (
                <ConfigModal
                    title={t('energyflow.nodes')}
                    maxWidth={520}
                    maxHeight={720}
                    padded
                    storageKey="aura-energyflow-nodes-modal"
                    onClose={() => setOpen(false)}
                >
                    <NodesEditor config={config} value={nodes} onChange={setNodes} water={water} />
                </ConfigModal>
            )}
        </>
    );
}
