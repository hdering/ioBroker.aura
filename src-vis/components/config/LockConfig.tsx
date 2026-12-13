/**
 * LockConfig — edit panel of the door lock widget (#1092).
 *
 * Datenpunkte: state (main datapoint), command datapoint, one datapoint per action,
 *   "moving" / "error" side datapoints, the "last action" datapoints, and a button
 *   that detects all of it from the device of the state datapoint.
 * Einstellungen: preset (value mapping); the own value lists of `custom` — shown greyed
 *   with the preset's values otherwise, so the mapping in effect is always visible.
 *   Which actions are offered.
 * Verhalten: confirmation per action (open: on by default).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RotateCcw, ScanSearch } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import type { TranslationKey } from '../../i18n';
import { ConfigSection, SubGroup } from './ConfigSection';
import { StatusDpField } from './StatusDpField';
import { ToggleRow } from './VisibleFieldsSection';
import { Unavailable } from './Unavailable';
import { WINDOW_OPEN_DEFAULT } from '../widgets/StatusBadges';
import { IconButton } from './ConditionEditor';
import { ColorPicker } from '../common/ColorPicker';
import { getObjectDirect, getObjectViewDirect, getStateDirect } from '../../hooks/useIoBroker';
import {
    DEFAULT_LOCK_PRESET,
    LOCK_STATES,
    LOCK_STATE_DEFAULTS,
    LOCK_PRESET_IDS,
    LOCK_READ_OPTION,
    LOCK_WRITE_OPTION,
    detectLockDps,
    lockDetectionScopes,
    lockReadMap,
    lockWriteMap,
    type LockAction,
    type LockDpEntry,
    type LockReadMap,
    type LockState,
} from '../../utils/lock';

interface Props {
    config: WidgetConfig;
    onConfigChange: (config: WidgetConfig) => void;
    /** The shared main datapoint field (WidgetFrame renderMainDpField). */
    mainDpField: ReactNode;
}

const fieldSty: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const labelCls = 'text-[11px] mb-1 block';
const labelSty = { color: 'var(--text-secondary)' };

const STATE_LABEL: Record<LockState, TranslationKey> = {
    locked: 'lock.state.locked',
    unlocked: 'lock.state.unlocked',
    open: 'lock.state.open',
    moving: 'lock.state.moving',
    jammed: 'lock.state.jammed',
    unknown: 'lock.state.unknown',
};
const READ_LABEL: Record<keyof LockReadMap, TranslationKey> = {
    locked: 'lock.state.locked',
    unlocked: 'lock.state.unlocked',
    open: 'lock.state.open',
    moving: 'lock.state.moving',
    jammed: 'lock.state.jammed',
};
const ACTION_LABEL: Record<LockAction, TranslationKey> = {
    lock: 'lock.action.lock',
    unlock: 'lock.action.unlock',
    open: 'lock.action.open',
};
const ALLOW_KEY: Record<LockAction, string> = { lock: 'allowLock', unlock: 'allowUnlock', open: 'allowOpen' };

/** States around the lock's state datapoint, for detectLockDps. */
async function readLockEntries(mainId: string): Promise<LockDpEntry[]> {
    const parts = mainId.split('.');
    const grandId = parts.slice(0, -2).join('.');
    const grand = grandId.split('.').length >= 3 ? await getObjectDirect(grandId) : null;
    const scopes = lockDetectionScopes(mainId, grand?.type);
    const seen = new Map<string, LockDpEntry>();
    for (const scope of scopes) {
        const res = await getObjectViewDirect('state', `${scope}.`, `${scope}.香`);
        for (const r of res.rows) {
            if (!r.id.startsWith(`${scope}.`)) continue;
            const c = (r.value?.common ?? {}) as { role?: string; type?: string; write?: boolean };
            seen.set(r.id, { id: r.id, role: c.role, type: c.type, write: c.write });
        }
    }
    // The detection reads one value: nuki-extended's doorState says whether a door sensor is fitted.
    for (const entry of seen.values()) {
        if (entry.id.endsWith('.state.doorState')) entry.val = (await getStateDirect(entry.id).catch(() => null))?.val;
    }
    return [...seen.values()];
}

export function LockConfig({ config, onConfigChange, mainDpField }: Props) {
    const t = useT();
    const o = config.options ?? {};
    const setO = (patch: Record<string, unknown>) => onConfigChange({ ...config, options: { ...o, ...patch } });
    const preset = (o.lockPreset as string) || DEFAULT_LOCK_PRESET;
    const isCustom = preset === 'custom';
    const readMap = lockReadMap(o);
    const writeMap = lockWriteMap(o);
    const [detectMsg, setDetectMsg] = useState<string | null>(null);
    const [detecting, setDetecting] = useState(false);

    // The async detection must merge into the configuration as it is when it returns.
    const latest = useRef(config);
    latest.current = config;

    const detect = async (mainId: string, quiet = false) => {
        if (!mainId) {
            if (!quiet) setDetectMsg(t('cfg.lock.detectNoDp'));
            return;
        }
        setDetecting(true);
        try {
            const found = detectLockDps(mainId, await readLockEntries(mainId));
            const { datapoint, ...opts } = found;
            const n = Object.keys(found).length;
            if (!n) {
                if (!quiet) setDetectMsg(t('cfg.lock.detectNone'));
                return;
            }
            const cur = latest.current;
            onConfigChange({
                ...cur,
                ...(datapoint ? { datapoint } : {}),
                options: { ...(cur.options ?? {}), ...opts },
            });
            setDetectMsg(t('cfg.lock.detected', { n }));
        } catch (err) {
            console.error('[LockConfig] detection failed', err);
            if (!quiet) setDetectMsg(t('cfg.lock.detectError'));
        } finally {
            setDetecting(false);
        }
    };

    // A state datapoint on an unconfigured widget: detect right away — also when the widget
    // arrives with its datapoint already set (picked before the type, copied, written by the
    // MCP); otherwise an HmIP-DLD stays on the default preset and neither reads nor writes.
    const lastDetected = useRef<string | undefined>(undefined);
    useEffect(() => {
        const id = config.datapoint;
        if (!id || id === lastDetected.current) return;
        lastDetected.current = id;
        const configured = o.lockPreset || o.lockCommandDp || o.cmdLockDp || o.cmdUnlockDp || o.cmdOpenDp;
        if (!configured) void detect(id, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [config.datapoint]);

    const dp = (key: string, label: string, hint: string, placeholder?: string) => (
        <div data-aura-cfg={key}>
            <StatusDpField
                value={o[key] as string | undefined}
                onChange={(id) => setO({ [key]: id })}
                label={label}
                hint={hint}
                placeholder={placeholder ?? t('cfg.lock.optionalDp')}
            />
        </div>
    );

    const valuesField = (key: string, label: string, value: string, def: string) => (
        <div data-aura-cfg={key}>
            <label className={labelCls} style={labelSty}>
                {label}
            </label>
            <input
                type="text"
                value={value}
                onChange={(e) => setO({ [key]: e.target.value || undefined })}
                placeholder={def}
                className={`${inputCls} font-mono`}
                style={fieldSty}
            />
        </div>
    );

    return (
        <>
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                {mainDpField}
                <div className="flex items-center gap-2">
                    <button
                        data-aura-cfg="lockDetect"
                        onClick={() => void detect(config.datapoint)}
                        disabled={detecting}
                        className="flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 hover:opacity-80 disabled:opacity-50"
                        style={{ ...fieldSty, color: 'var(--text-primary)' }}
                    >
                        <ScanSearch size={13} />
                        {t('cfg.lock.detect')}
                    </button>
                    {detectMsg && (
                        <span className="text-[10px]" style={labelSty}>
                            {detectMsg}
                        </span>
                    )}
                </div>
                <SubGroup title={t('cfg.lock.commands')}>
                    {dp(
                        'lockCommandDp',
                        t('cfg.lock.commandDp'),
                        t('cfg.lock.commandDpHint'),
                        config.datapoint || undefined,
                    )}
                    {dp(
                        'cmdLockDp',
                        t('cfg.lock.actionDp', { action: t('lock.action.lock') }),
                        t('cfg.lock.actionDpHint'),
                    )}
                    {dp(
                        'cmdUnlockDp',
                        t('cfg.lock.actionDp', { action: t('lock.action.unlock') }),
                        t('cfg.lock.actionDpHint'),
                    )}
                    {dp(
                        'cmdOpenDp',
                        t('cfg.lock.actionDp', { action: t('lock.action.open') }),
                        t('cfg.lock.actionDpHint'),
                    )}
                </SubGroup>
                <SubGroup title={t('cfg.lock.sideDps')}>
                    {dp('movingDp', t('cfg.lock.movingDp'), t('cfg.lock.movingDpHint'))}
                    {o.movingDp
                        ? valuesField(
                              'movingValues',
                              t('cfg.lock.whenValues'),
                              (o.movingValues as string) ?? '',
                              'true,1',
                          )
                        : null}
                    {dp('errorDp', t('cfg.lock.errorDp'), t('cfg.lock.errorDpHint'))}
                    {o.errorDp
                        ? valuesField(
                              'errorValues',
                              t('cfg.lock.whenValues'),
                              (o.errorValues as string) ?? '',
                              'true,1',
                          )
                        : null}
                </SubGroup>
                <SubGroup title={t('cfg.lock.lastAction')}>
                    {dp('lastActionDp', t('cfg.lock.lastActionDp'), t('cfg.lock.lastActionDpHint'))}
                    {dp('lastUserDp', t('cfg.lock.lastUserDp'), t('cfg.lock.lastUserDpHint'))}
                    {dp('lastTimeDp', t('cfg.lock.lastTimeDp'), t('cfg.lock.lastTimeDpHint'))}
                    {dp('logDp', t('cfg.lock.logDp'), t('cfg.lock.logDpHint'))}
                </SubGroup>
            </ConfigSection>

            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <SubGroup title={t('cfg.lock.values')}>
                    <div data-aura-cfg="lockPreset">
                        <label className={labelCls} style={labelSty}>
                            {t('cfg.lock.preset')}
                        </label>
                        <select
                            value={preset}
                            onChange={(e) => {
                                const next = e.target.value;
                                // Switching to "custom" starts from the mapping in effect.
                                if (next === 'custom' && !isCustom) {
                                    const patch: Record<string, unknown> = { lockPreset: 'custom' };
                                    for (const k of Object.keys(LOCK_READ_OPTION) as (keyof LockReadMap)[])
                                        patch[LOCK_READ_OPTION[k]] = readMap[k] || undefined;
                                    for (const a of Object.keys(LOCK_WRITE_OPTION) as LockAction[])
                                        patch[LOCK_WRITE_OPTION[a].value] = writeMap[a] || undefined;
                                    setO(patch);
                                } else setO({ lockPreset: next });
                            }}
                            className={inputCls}
                            style={fieldSty}
                        >
                            {LOCK_PRESET_IDS.map((id) => (
                                <option key={id} value={id}>
                                    {t(`cfg.lock.preset.${id}` as TranslationKey)}
                                </option>
                            ))}
                        </select>
                    </div>
                    <Unavailable reason={isCustom ? undefined : t('cfg.lock.fromPreset')} className="space-y-2.5">
                        <p className="text-[10px]" style={labelSty}>
                            {t('cfg.lock.readHint')}
                        </p>
                        {(Object.keys(LOCK_READ_OPTION) as (keyof LockReadMap)[]).map((k) =>
                            valuesField(
                                LOCK_READ_OPTION[k],
                                t('cfg.lock.readValues', { state: t(READ_LABEL[k]) }),
                                isCustom ? ((o[LOCK_READ_OPTION[k]] as string) ?? '') : readMap[k],
                                '',
                            ),
                        )}
                        <p className="text-[10px]" style={labelSty}>
                            {t('cfg.lock.writeHint')}
                        </p>
                        {(Object.keys(LOCK_WRITE_OPTION) as LockAction[]).map((a) =>
                            valuesField(
                                LOCK_WRITE_OPTION[a].value,
                                t('cfg.lock.writeValue', { action: t(ACTION_LABEL[a]) }),
                                isCustom ? ((o[LOCK_WRITE_OPTION[a].value] as string) ?? '') : writeMap[a],
                                '',
                            ),
                        )}
                    </Unavailable>
                </SubGroup>
                <SubGroup title={t('cfg.lock.actions')}>
                    {(['lock', 'unlock', 'open'] as LockAction[]).map((a) => (
                        <div key={a} data-aura-cfg={ALLOW_KEY[a]}>
                            <ToggleRow
                                label={t(ACTION_LABEL[a])}
                                on={o[ALLOW_KEY[a]] !== false}
                                onChange={(next) => setO({ [ALLOW_KEY[a]]: next ? undefined : false })}
                                disabledReason={writeMap[a].trim() ? undefined : t('cfg.lock.noWriteValue')}
                            />
                        </div>
                    ))}
                </SubGroup>
            </ConfigSection>

            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                <SubGroup title={t('cfg.lock.stateLook')}>
                    {LOCK_STATES.map((st) => {
                        const iconKey = `${st}Icon`;
                        const colorKey = `${st}Color`;
                        const d = LOCK_STATE_DEFAULTS[st];
                        const color = o[colorKey] as string | undefined;
                        return (
                            <div key={st} data-aura-cfg={`lockLook-${st}`} className="flex items-center gap-1.5">
                                <span className="text-[11px] w-20 shrink-0 truncate" style={labelSty}>
                                    {t(STATE_LABEL[st])}
                                </span>
                                <IconButton
                                    value={o[iconKey] as string | undefined}
                                    fallback={d.icon}
                                    placeholder={d.icon}
                                    onChange={(v) => setO({ [iconKey]: v || undefined })}
                                />
                                <ColorPicker
                                    value={color || d.color}
                                    onChange={(v) => setO({ [colorKey]: v || undefined })}
                                    title={t('cfg.lock.stateColor')}
                                    className="w-8 h-7 rounded cursor-pointer shrink-0 p-0.5"
                                    style={fieldSty}
                                />
                                <button
                                    onClick={() => setO({ [iconKey]: undefined, [colorKey]: undefined })}
                                    disabled={!o[iconKey] && !color}
                                    title={t('cfg.lock.lookReset')}
                                    aria-label={t('cfg.lock.lookReset')}
                                    className="shrink-0 p-1 rounded hover:opacity-80 disabled:opacity-30"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <RotateCcw size={12} />
                                </button>
                            </div>
                        );
                    })}
                </SubGroup>
                <SubGroup title={t('cfg.lock.buttons')}>
                    <Unavailable
                        reason={
                            o.showActions === false
                                ? t('cfg.lock.buttonsHidden')
                                : config.layout === 'compact'
                                  ? t('cfg.lock.highlightCompact')
                                  : undefined
                        }
                    >
                        <div data-aura-cfg="actionHighlight">
                            <label className={labelCls} style={labelSty}>
                                {t('cfg.lock.highlight')}
                            </label>
                            <select
                                value={(o.actionHighlight as string) || 'current'}
                                onChange={(e) =>
                                    setO({ actionHighlight: e.target.value === 'current' ? undefined : e.target.value })
                                }
                                className={inputCls}
                                style={fieldSty}
                            >
                                <option value="current">{t('cfg.lock.highlight.current')}</option>
                                <option value="available">{t('cfg.lock.highlight.available')}</option>
                                <option value="none">{t('cfg.lock.highlight.none')}</option>
                            </select>
                        </div>
                    </Unavailable>
                    <Unavailable reason={o.showActions === false ? t('cfg.lock.buttonsHidden') : undefined}>
                        <div data-aura-cfg="openButtonColor" className="flex items-center gap-1.5">
                            <span className="text-[11px] flex-1 min-w-0" style={labelSty}>
                                {t('cfg.lock.openButtonColor')}
                            </span>
                            <ColorPicker
                                value={(o.openButtonColor as string) || ''}
                                onChange={(v) => setO({ openButtonColor: v || undefined })}
                                title={t('cfg.lock.openButtonColor')}
                                className="w-8 h-7 rounded cursor-pointer shrink-0 p-0.5"
                                style={fieldSty}
                            />
                            <button
                                onClick={() => setO({ openButtonColor: undefined })}
                                disabled={!o.openButtonColor}
                                title={t('cfg.lock.lookReset')}
                                aria-label={t('cfg.lock.lookReset')}
                                className="shrink-0 p-1 rounded hover:opacity-80 disabled:opacity-30"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                <RotateCcw size={12} />
                            </button>
                        </div>
                        <p className="text-[10px] mt-1" style={{ ...labelSty, opacity: 0.75 }}>
                            {t('cfg.lock.openButtonColorHint')}
                        </p>
                    </Unavailable>
                </SubGroup>
            </ConfigSection>

            <ConfigSection title={t('cfg.section.behavior')} sectionKey="behavior">
                <SubGroup title={t('cfg.lock.block')}>
                    {dp('lockBlockDp', t('cfg.lock.blockDp'), t('cfg.lock.blockDpHint'))}
                    {!o.lockBlockDp && o.windowDp ? (
                        <button
                            data-aura-cfg="lockBlockFromWindow"
                            onClick={() =>
                                setO({
                                    lockBlockDp: o.windowDp,
                                    ...(o.windowOpenValues ? { lockBlockValues: o.windowOpenValues } : {}),
                                })
                            }
                            className="text-[11px] rounded-lg px-2.5 py-1.5 hover:opacity-80"
                            style={{ ...fieldSty, color: 'var(--text-primary)' }}
                        >
                            {t('cfg.lock.blockFromWindow')}
                        </button>
                    ) : null}
                    <Unavailable reason={o.lockBlockDp ? undefined : t('cfg.lock.blockNeedsDp')}>
                        {valuesField(
                            'lockBlockValues',
                            t('cfg.lock.blockValues'),
                            (o.lockBlockValues as string) ?? '',
                            WINDOW_OPEN_DEFAULT,
                        )}
                        <div data-aura-cfg="lockBlockMode">
                            <label className={labelCls} style={labelSty}>
                                {t('cfg.lock.blockMode')}
                            </label>
                            <select
                                value={o.lockBlockMode === 'warn' ? 'warn' : 'block'}
                                onChange={(e) =>
                                    setO({ lockBlockMode: e.target.value === 'block' ? undefined : e.target.value })
                                }
                                className={inputCls}
                                style={fieldSty}
                            >
                                <option value="block">{t('cfg.lock.blockMode.block')}</option>
                                <option value="warn">{t('cfg.lock.blockMode.warn')}</option>
                            </select>
                        </div>
                    </Unavailable>
                </SubGroup>
                <SubGroup title={t('cfg.lock.confirm')}>
                    <ToggleRow
                        label={t('lock.action.open')}
                        hint={t('cfg.lock.confirmOpenHint')}
                        on={o.confirmOpen !== false}
                        onChange={(next) => setO({ confirmOpen: next ? undefined : false })}
                    />
                    <ToggleRow
                        label={t('lock.action.unlock')}
                        on={o.confirmUnlock === true}
                        onChange={(next) => setO({ confirmUnlock: next || undefined })}
                    />
                    <ToggleRow
                        label={t('lock.action.lock')}
                        on={o.confirmLock === true}
                        onChange={(next) => setO({ confirmLock: next || undefined })}
                    />
                    <p className="text-[10px]" style={{ ...labelSty, opacity: 0.75 }}>
                        {t('cfg.lock.pinHint')}
                    </p>
                </SubGroup>
            </ConfigSection>
        </>
    );
}
