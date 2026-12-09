/**
 * FillStatusSection — the optional status datapoints of the fill widget (#671, #691).
 *
 * "Charging", "discharging" and "connected" are statements about the device, not about
 * the level, so they get their own block below the colours. Each row is a datapoint plus
 * the rule that turns its value into a yes/no: an HmIP flag is a boolean, an `UNREACH` is
 * an inverted one, and a PV storage reports a pack power that is positive while charging
 * and negative while feeding back — that one id fills both rows, with `gt0` above and
 * `lt0` below, which is why the discharge field offers to copy it over.
 *
 * Everything below only shows up once the datapoint above it is filled — an empty field
 * means the widget looks exactly as it always did.
 */
import { SubGroup } from './ConfigSection';
import { useState } from 'react';
import { Database } from 'lucide-react';
import { ColorPicker } from '../common/ColorPicker';
import { IconPickerModal } from './IconPickerModal';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { DEFAULT_CHARGE_ICON, DEFAULT_DISCHARGE_ICON, DEFAULT_OFFLINE_ICON } from '../widgets/FillStatus';
import {
    FILL_CONDITIONS,
    DEFAULT_DISCHARGE_CONDITION,
    type FillCondition,
    type FillChargeEffect,
} from '../../utils/fillStatus';
import { useT, type TranslationKey } from '../../i18n';

const CONDITION_LABEL: Record<FillCondition, TranslationKey> = {
    true: 'cfg.fill.status.cond.true',
    false: 'cfg.fill.status.cond.false',
    gt0: 'cfg.fill.status.cond.gt0',
    lt0: 'cfg.fill.status.cond.lt0',
    eq: 'cfg.fill.status.cond.eq',
};

/** Turns `<code>…</code>` in a translation into code elements. */
function withCode(text: string): React.ReactNode {
    return text.split(/<code>(.*?)<[/]code>/).map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part));
}

/** The value field that belongs to each condition select (read by `eq`). */
const VALUE_OPTION = {
    chargeCondition: 'chargeValue',
    dischargeCondition: 'dischargeValue',
    connectedCondition: 'connectedValue',
} as const;

const EFFECT_LABEL: Record<FillChargeEffect, TranslationKey> = {
    none: 'cfg.fill.status.effect.none',
    blink: 'cond.blink',
    scan: 'cfg.fill.status.effect.scan',
};

/** Which row a datapoint picker / icon picker was opened for. */
type DpKey = 'charge' | 'discharge' | 'connected';
type IconKey = 'charge' | 'discharge' | 'offline';

const DP_OPTION: Record<DpKey, string> = {
    charge: 'chargeDatapoint',
    discharge: 'dischargeDatapoint',
    connected: 'connectedDatapoint',
};
const ICON_OPTION: Record<IconKey, string> = {
    charge: 'chargeIcon',
    discharge: 'dischargeIcon',
    offline: 'offlineIcon',
};
const ICON_DEFAULT: Record<IconKey, string> = {
    charge: DEFAULT_CHARGE_ICON,
    discharge: DEFAULT_DISCHARGE_ICON,
    offline: DEFAULT_OFFLINE_ICON,
};

export interface FillStatusSectionProps {
    options: Record<string, unknown>;
    set: (patch: Record<string, unknown>) => void;
    /** Opens the panel's datapoint picker for that row. */
    onPick: (which: DpKey) => void;
    /** Panel input classes / styling (fCls / fSty). */
    inputClassName: string;
    inputStyle?: React.CSSProperties;
    /** Default colours of the three badges. */
    chargeColor: string;
    dischargeColor: string;
    offlineColor: string;
}

export function FillStatusSection({
    options: o,
    set,
    onPick,
    inputClassName,
    inputStyle,
    chargeColor,
    dischargeColor,
    offlineColor,
}: FillStatusSectionProps) {
    const chargeDp = (o.chargeDatapoint as string) ?? '';
    const dischargeDp = (o.dischargeDatapoint as string) ?? '';
    const connectedDp = (o.connectedDatapoint as string) ?? '';
    const t = useT();
    const [iconPicker, setIconPicker] = useState<IconKey | null>(null);

    const label = (text: string) => (
        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
            {text}
        </label>
    );

    const dpRow = (which: DpKey, value: string, text: string, placeholder: string) => (
        <div>
            {label(text)}
            <div className="flex gap-1">
                <input
                    type="text"
                    value={value}
                    onChange={(e) => set({ [DP_OPTION[which]]: e.target.value })}
                    placeholder={placeholder}
                    className={`${inputClassName} font-mono flex-1 min-w-0`}
                    style={inputStyle}
                />
                <button
                    type="button"
                    onClick={() => onPick(which)}
                    className="px-2 rounded-lg hover:opacity-80 shrink-0"
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--app-border)',
                    }}
                    title={t('dp.picker.title')}
                >
                    <Database size={13} />
                </button>
            </div>
        </div>
    );

    const conditionRow = (
        key: 'chargeCondition' | 'dischargeCondition' | 'connectedCondition',
        text: string,
        def: FillCondition = 'true',
    ) => {
        const cond = (o[key] as FillCondition) ?? def;
        const valueKey = VALUE_OPTION[key];
        const raw = o[valueKey];
        return (
            <div>
                {label(text)}
                <div className="flex gap-1">
                    <select
                        value={cond}
                        onChange={(e) => set({ [key]: e.target.value })}
                        className={`${inputClassName} ${cond === 'eq' ? 'flex-1 min-w-0' : ''}`}
                        style={inputStyle}
                    >
                        {FILL_CONDITIONS.map((c) => (
                            <option key={c} value={c}>
                                {t(CONDITION_LABEL[c])}
                            </option>
                        ))}
                    </select>
                    {cond === 'eq' && (
                        <input
                            type="text"
                            value={raw === undefined || raw === null ? '' : String(raw)}
                            onChange={(e) => set({ [valueKey]: e.target.value === '' ? undefined : e.target.value })}
                            placeholder={t('cfg.fill.status.eqPlaceholder')}
                            className={`${inputClassName} font-mono w-24 shrink-0`}
                            style={inputStyle}
                        />
                    )}
                </div>
            </div>
        );
    };

    const toggle = (key: string, text: string, def = true) => {
        const val = (o[key] as boolean | undefined) ?? def;
        return (
            <div className="flex items-center justify-between">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {text}
                </label>
                <button
                    onClick={() => set({ [key]: !val })}
                    className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                    style={{ background: val ? 'var(--accent)' : 'var(--app-border)' }}
                >
                    <span
                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                        style={{ left: val ? '18px' : '2px' }}
                    />
                </button>
            </div>
        );
    };

    /** The fill effect while the state holds. Same three choices for both directions. */
    const effectRow = (key: 'chargeEffect' | 'dischargeEffect', text: string) => (
        <div>
            {label(text)}
            <select
                value={(o[key] as FillChargeEffect) ?? 'none'}
                onChange={(e) => set({ [key]: e.target.value })}
                className={inputClassName}
                style={inputStyle}
            >
                {(['none', 'blink', 'scan'] as FillChargeEffect[]).map((e) => (
                    <option key={e} value={e}>
                        {t(EFFECT_LABEL[e])}
                    </option>
                ))}
            </select>
        </div>
    );

    /** Icon button + name, like the limits editor. Empty stored value = the default icon. */
    const iconRow = (which: IconKey, text: string) => {
        const key = ICON_OPTION[which];
        const fallback = ICON_DEFAULT[which];
        const name = (o[key] as string) || '';
        const Icon = getWidgetIcon(name || fallback, null);
        return (
            <div>
                {label(text)}
                <button
                    onClick={() => setIconPicker(which)}
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 w-full hover:opacity-80"
                    style={inputStyle}
                >
                    {Icon ? <Icon size={15} /> : null}
                    <span className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                        {name || t('cfg.fill.iconDefault', { icon: fallback })}
                    </span>
                </button>
            </div>
        );
    };

    const colorRow = (key: 'chargeColor' | 'dischargeColor' | 'offlineColor', text: string, fallback: string) => (
        <div className="flex items-center justify-between">
            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {text}
            </label>
            <ColorPicker
                value={(o[key] as string) || fallback}
                onChange={(v) => set({ [key]: v })}
                className="w-8 h-8 rounded cursor-pointer shrink-0"
                style={{ border: '1px solid var(--app-border)', padding: '1px' }}
            />
        </div>
    );

    // One topic, kept together: each datapoint with its condition, effect, icon and colour.
    return (
        <SubGroup title={t('cfg.fill.status.title')}>
            {dpRow('charge', chargeDp, t('cfg.fill.status.chargeDp'), t('cfg.fill.status.chargeDpPlaceholder'))}
            {chargeDp.trim() !== '' && (
                <>
                    {conditionRow('chargeCondition', t('cfg.fill.status.chargeCond'))}
                    {effectRow('chargeEffect', t('cfg.fill.status.chargeEffect'))}
                    {toggle('showChargeIcon', t('cfg.fill.status.showIcon'))}
                    {(o.showChargeIcon ?? true) !== false && iconRow('charge', t('cfg.fill.status.chargeIcon'))}
                    {colorRow('chargeColor', t('cfg.fill.status.color'), chargeColor)}
                </>
            )}

            {dpRow(
                'discharge',
                dischargeDp,
                t('cfg.fill.status.dischargeDp'),
                t('cfg.fill.status.dischargeDpPlaceholder'),
            )}
            {/* A signed power answers both questions. One click saves typing the id twice. */}
            {dischargeDp.trim() === '' && chargeDp.trim() !== '' && (
                <button
                    type="button"
                    onClick={() => set({ dischargeDatapoint: chargeDp })}
                    className="text-[10px] text-left underline underline-offset-2 hover:opacity-80 -mt-1"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    {t('cfg.fill.status.copyChargeDp')}
                </button>
            )}
            {dischargeDp.trim() !== '' && (
                <>
                    {conditionRow(
                        'dischargeCondition',
                        t('cfg.fill.status.dischargeCond'),
                        DEFAULT_DISCHARGE_CONDITION,
                    )}
                    {effectRow('dischargeEffect', t('cfg.fill.status.dischargeEffect'))}
                    {toggle('showDischargeIcon', t('cfg.fill.status.showIcon'))}
                    {(o.showDischargeIcon ?? true) !== false &&
                        iconRow('discharge', t('cfg.fill.status.dischargeIcon'))}
                    {colorRow('dischargeColor', t('cfg.fill.status.color'), dischargeColor)}
                </>
            )}

            {dpRow(
                'connected',
                connectedDp,
                t('cfg.fill.status.connectedDp'),
                t('cfg.fill.status.connectedDpPlaceholder'),
            )}
            {connectedDp.trim() !== '' && (
                <>
                    {conditionRow('connectedCondition', t('cfg.fill.status.connectedCond'))}
                    {toggle('showOfflineIcon', t('cfg.fill.status.showOfflineIcon'))}
                    {(o.showOfflineIcon ?? true) !== false && iconRow('offline', t('cfg.fill.status.offlineIcon'))}
                    {toggle('offlineDim', t('cfg.fill.status.offlineDim'))}
                    {colorRow('offlineColor', t('cfg.fill.status.offlineColor'), offlineColor)}
                </>
            )}

            <p className="text-[10px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                {withCode(t('cfg.fill.status.help'))}
            </p>

            {iconPicker && (
                <IconPickerModal
                    current={(o[ICON_OPTION[iconPicker]] as string) ?? ''}
                    onSelect={(name) => {
                        set({ [ICON_OPTION[iconPicker]]: name || undefined });
                        setIconPicker(null);
                    }}
                    onClose={() => setIconPicker(null)}
                />
            )}
        </SubGroup>
    );
}
