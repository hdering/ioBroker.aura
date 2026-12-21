/**
 * Settings of the energy-flow widget: one list of nodes (popup), the house, the look.
 * The list can be filled from an energy instance (evcc incl. its loadpoints, or any
 * adapter the source scoring recognises) and from the power meters ioBroker has.
 */
import { useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, Database, Sparkles } from 'lucide-react';
import type { EnergyFlowNode, EnergyFlowSide, WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { ConfigSection, SubGroup } from './ConfigSection';
import { ConfigModal } from './ConfigModal';
import { IconPickerModal } from './IconPickerModal';
import { Unavailable } from './Unavailable';
import { getStateDirect } from '../../hooks/useIoBroker';
import { splitDpRef } from '../../utils/dpRef';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { instanceLabel, isEvccInstance } from '../../utils/energySources';
import {
    BarConsumerImport,
    DpField,
    findDatapoints,
    readInstanceObjects,
    useEnergyInstances,
} from '../widgets/EvccWidget';
import { ENERGY_FLOW_DEFAULT_SIDE } from '../widgets/EnergyFlowWidget';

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

function NodesEditor({
    value,
    onChange,
    onImportMeters,
}: {
    value: EnergyFlowNode[];
    onChange: (v: EnergyFlowNode[]) => void;
    onImportMeters: () => void;
}) {
    const t = useT();
    const [iconFor, setIconFor] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const patch = (id: string, p: Partial<EnergyFlowNode>) =>
        onChange(value.map((n) => (n.id === id ? { ...n, ...p } : n)));
    const move = (i: number, d: -1 | 1) => {
        const j = i + d;
        if (j < 0 || j >= value.length) return;
        const next = [...value];
        [next[i], next[j]] = [next[j], next[i]];
        onChange(next);
    };
    const editing = value.find((n) => n.id === iconFor);
    return (
        <div className="aura-energyflow-nodes space-y-2">
            <p className="text-[11px]" style={labelSty}>
                {t('energyflow.nodesHint')}
            </p>
            {value.map((n, i) => {
                const Icon = getWidgetIcon(n.icon || ROLE_ICON[n.role], null);
                const open = openId === n.id;
                const twoValues = n.role === 'grid' || n.role === 'battery';
                return (
                    <div
                        key={n.id}
                        className="aura-energyflow-node space-y-2 rounded-lg p-2"
                        data-node={n.id}
                        style={{ border: '1px solid var(--app-border)' }}
                    >
                        <div className="flex gap-1 items-center">
                            <button
                                type="button"
                                onClick={() => setIconFor(n.id)}
                                className="aura-energyflow-node-icon w-8 h-8 rounded-lg flex items-center justify-center shrink-0 hover:opacity-80"
                                style={inputSty}
                                title={t('energyflow.icon')}
                            >
                                <Icon size={15} />
                            </button>
                            <input
                                type="text"
                                value={n.label}
                                onChange={(e) => patch(n.id, { label: e.target.value })}
                                placeholder={t(`energyflow.role.${n.role}`)}
                                className={`aura-energyflow-node-name ${inputCls} flex-1 min-w-0`}
                                style={inputSty}
                            />
                            <button
                                type="button"
                                onClick={() => move(i, -1)}
                                disabled={i === 0}
                                className="aura-energyflow-node-up w-7 h-8 rounded-lg flex items-center justify-center shrink-0 hover:opacity-80 disabled:opacity-30"
                                style={{ ...inputSty, color: 'var(--text-secondary)' }}
                                title={t('energyflow.up')}
                            >
                                <ArrowUp size={13} />
                            </button>
                            <button
                                type="button"
                                onClick={() => move(i, 1)}
                                disabled={i === value.length - 1}
                                className="aura-energyflow-node-down w-7 h-8 rounded-lg flex items-center justify-center shrink-0 hover:opacity-80 disabled:opacity-30"
                                style={{ ...inputSty, color: 'var(--text-secondary)' }}
                                title={t('energyflow.down')}
                            >
                                <ArrowDown size={13} />
                            </button>
                            <button
                                type="button"
                                onClick={() => onChange(value.filter((x) => x.id !== n.id))}
                                className="aura-energyflow-node-remove w-7 h-8 rounded-lg flex items-center justify-center shrink-0 hover:opacity-80"
                                style={{ ...inputSty, color: 'var(--text-secondary)' }}
                                title={t('energyflow.remove')}
                            >
                                <Trash2 size={13} />
                            </button>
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
                            </div>
                        </div>
                        <DpField
                            label={t('energyflow.power')}
                            hint={t(`energyflow.powerHint.${n.role}`)}
                            optionKey="ef-power"
                            placeholder={t('cfg.cellEditor.eg', { example: 'shelly.0.plug.power' })}
                            value={n.powerDatapoint}
                            onChange={(v) => patch(n.id, { powerDatapoint: v ?? '' })}
                            className={inputCls}
                            style={inputSty}
                        />
                        <button
                            type="button"
                            onClick={() => setOpenId(open ? null : n.id)}
                            className="aura-energyflow-node-more text-[11px] hover:opacity-80"
                            style={{ color: 'var(--accent)' }}
                        >
                            {open ? t('energyflow.less') : t('energyflow.more')}
                        </button>
                        {open && (
                            <div className="space-y-2">
                                <label className="flex items-center gap-2 text-[11px] cursor-pointer" style={labelSty}>
                                    <input
                                        type="checkbox"
                                        className="aura-energyflow-node-invert"
                                        checked={!!n.invert}
                                        onChange={(e) => patch(n.id, { invert: e.target.checked || undefined })}
                                    />
                                    {t('energyflow.invert')}
                                </label>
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
                                    hint="(Wh/kWh)"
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
                                        hint="(Wh/kWh)"
                                        optionKey="ef-energy2"
                                        placeholder={t('cfg.cellEditor.eg', { example: '0_userdata.0.energy.today' })}
                                        value={n.energy2Datapoint ?? ''}
                                        onChange={(v) => patch(n.id, { energy2Datapoint: v || undefined })}
                                        className={inputCls}
                                        style={inputSty}
                                    />
                                </Unavailable>
                            </div>
                        )}
                    </div>
                );
            })}
            <button
                type="button"
                onClick={() => {
                    const id = newId();
                    onChange([...value, { id, role: 'consumer', label: '', powerDatapoint: '' }]);
                    setOpenId(null);
                }}
                className="aura-energyflow-add w-full flex items-center justify-center gap-1 text-xs py-2 rounded-lg hover:opacity-80"
                style={{ ...inputSty, color: 'var(--accent)' }}
            >
                <Plus size={13} /> {t('energyflow.add')}
            </button>
            <button
                type="button"
                onClick={onImportMeters}
                className="aura-energyflow-import-meters w-full flex items-center justify-center gap-1 text-xs py-2 rounded-lg hover:opacity-80"
                style={{ ...inputSty, color: 'var(--accent)' }}
            >
                <Database size={13} /> {t('energyflow.importMeters')}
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
    const t = useT();
    const o = config.options ?? {};
    const set = (patch: Record<string, unknown>) => onConfigChange({ ...config, options: { ...o, ...patch } });
    const nodes = (o.nodes as EnergyFlowNode[] | undefined) ?? [];
    const setNodes = (v: EnergyFlowNode[]) => set({ nodes: v.length ? v : undefined });
    const instances = useEnergyInstances();
    const [open, setOpen] = useState(false);
    const [importingMeters, setImportingMeters] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [report, setReport] = useState<string | null>(null);
    const sizeScale = (o.sizeScale as number) ?? 1;

    const usedIds = nodes.map((n) => splitDpRef(n.powerDatapoint).id).filter(Boolean);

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
                                        {n.label || t(`energyflow.role.${n.role}`)} ·{' '}
                                        {t(`energyflow.side.${n.side ?? ENERGY_FLOW_DEFAULT_SIDE[n.role]}`)}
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
                        {(instances ?? []).map((inst) => (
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
                            hint="(Wh/kWh)"
                            optionKey="ef-home-energy"
                            placeholder={t('cfg.cellEditor.eg', { example: '0_userdata.0.energy.today' })}
                            value={(o.homeEnergyDatapoint as string) ?? ''}
                            onChange={(v) => set({ homeEnergyDatapoint: v })}
                            className={inputCls}
                            style={inputSty}
                        />
                    </div>
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                <div className="space-y-3">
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
                    <NodesEditor value={nodes} onChange={setNodes} onImportMeters={() => setImportingMeters(true)} />
                </ConfigModal>
            )}
            {importingMeters && (
                <BarConsumerImport
                    exclude={[...usedIds, (o.homePowerDatapoint as string) ?? ''].filter(Boolean)}
                    onImport={(meters) => {
                        setNodes([
                            ...nodes,
                            ...meters.map(
                                (m): EnergyFlowNode => ({
                                    id: newId(),
                                    role: 'consumer',
                                    label: m.name,
                                    powerDatapoint: m.id,
                                    ...(m.icon ? { icon: m.icon } : {}),
                                }),
                            ),
                        ]);
                        setImportingMeters(false);
                    }}
                    onClose={() => setImportingMeters(false)}
                    inputCls={inputCls}
                    inputSty={inputSty}
                />
            )}
        </>
    );
}
