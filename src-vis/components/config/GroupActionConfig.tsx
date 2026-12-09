/**
 * GroupActionConfig — shared config block for the group action control.
 * Used by the static list, dynamic list and group widget editors. Operates on a
 * plain options object via get (opts) / set (setOpts) so each host can plug in
 * its own persistence. The action type (switch/dimmer/shutter/momentary) decides
 * which extra fields are shown.
 */
import type { GroupActionConfigOpts, GroupActionType, GroupCandidate } from '../../utils/groupTargets';
import { useT, type TranslationKey } from '../../i18n';

interface Props {
    opts: GroupActionConfigOpts;
    setOpts: (patch: Partial<GroupActionConfigOpts>) => void;
    /** Controllable items for the current action type — drives the target checklist. */
    candidates?: GroupCandidate[];
}

const iSty = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
} as React.CSSProperties;
const iCls = 'w-full text-[10px] rounded px-2 py-1 focus:outline-none tabular-nums';

const TYPE_OPTIONS: { value: GroupActionType; labelKey: TranslationKey }[] = [
    { value: 'switch', labelKey: 'widget.switch' },
    { value: 'dimmer', labelKey: 'widget.dimmer' },
    { value: 'shutter', labelKey: 'widget.shutter' },
    { value: 'momentary', labelKey: 'cfg.groupAction.momentary' },
];

function Toggle({ on, onClick }: { on: boolean; onClick: () => void }) {
    return (
        <button
            onClick={onClick}
            className="relative w-9 h-5 rounded-full transition-colors shrink-0"
            style={{ background: on ? 'var(--accent)' : 'var(--app-border)' }}
        >
            <span
                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all"
                style={{ left: on ? '18px' : '2px' }}
            />
        </button>
    );
}

function Info({ children }: { children: React.ReactNode }) {
    return (
        <p className="text-[9px]" style={{ color: 'var(--text-secondary)', opacity: 0.65 }}>
            {children}
        </p>
    );
}

export function GroupActionConfig({ opts, setOpts, candidates }: Props) {
    const t = useT();
    const enabled = !!opts.groupSwitch;
    const type = (opts.groupActionType ?? 'switch') as GroupActionType;
    const includeNumbers = !!opts.groupIncludeNumbers;
    const excluded = opts.groupExcludeIds ?? [];
    const toggleExclude = (key: string) => {
        const next = excluded.includes(key) ? excluded.filter((k) => k !== key) : [...excluded, key];
        setOpts({ groupExcludeIds: next.length ? next : undefined });
    };
    const includedCount = (candidates ?? []).filter((c) => !excluded.includes(c.key)).length;

    return (
        <div>
            <div className="flex items-center justify-between">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('cfg.groupAction.title')}
                </label>
                <Toggle on={enabled} onClick={() => setOpts({ groupSwitch: !enabled })} />
            </div>
            {enabled && (
                <div className="mt-1.5 space-y-1.5">
                    {/* Action type */}
                    <div>
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('editor.manual.type')}
                        </label>
                        <div className="flex flex-wrap gap-1">
                            {TYPE_OPTIONS.map((o) => {
                                const active = type === o.value;
                                return (
                                    <button
                                        key={o.value}
                                        onClick={() =>
                                            setOpts({ groupActionType: o.value === 'switch' ? undefined : o.value })
                                        }
                                        className="text-[10px] px-2 py-1 rounded transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                        }}
                                    >
                                        {t(o.labelKey)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Delay between devices (#974) — for every type */}
                    <div>
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.groupAction.stagger')}
                        </label>
                        <input
                            type="number"
                            min={0}
                            step={0.1}
                            className={iCls}
                            style={iSty}
                            placeholder={t('cfg.groupAction.staggerPlaceholder')}
                            value={opts.groupStaggerMs ? opts.groupStaggerMs / 1000 : ''}
                            onChange={(e) => {
                                const sec = Number(e.target.value);
                                setOpts({
                                    groupStaggerMs:
                                        e.target.value === '' || !Number.isFinite(sec) || sec <= 0
                                            ? undefined
                                            : Math.min(600000, Math.round(sec * 1000)),
                                });
                            }}
                        />
                        <Info>{t('cfg.groupAction.staggerHint')}</Info>
                    </div>

                    {/* ── Schalter (An/Aus) ── */}
                    {type === 'switch' && (
                        <>
                            <Info>{t('cfg.groupAction.switchHint')}</Info>
                            <div>
                                <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.groupAction.style')}
                                </label>
                                <div className="flex gap-1">
                                    {(
                                        [
                                            ['slide', 'cfg.groupAction.slide'],
                                            ['checkbox', 'cfg.groupAction.checkbox'],
                                        ] as const
                                    ).map(([v, lbl]) => {
                                        const active = (opts.groupSwitchStyle ?? 'slide') === v;
                                        return (
                                            <button
                                                key={v}
                                                onClick={() =>
                                                    setOpts({ groupSwitchStyle: v === 'slide' ? undefined : v })
                                                }
                                                className="flex-1 text-[10px] py-1 rounded transition-colors"
                                                style={{
                                                    background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                    color: active ? '#fff' : 'var(--text-secondary)',
                                                    border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                                }}
                                            >
                                                {t(lbl)}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                            <div>
                                <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.groupAction.mixedClick')}
                                </label>
                                <div className="flex gap-1">
                                    {(
                                        [
                                            ['on', 'widget.group.allOn'],
                                            ['off', 'widget.group.allOff'],
                                            ['ask', 'cfg.groupAction.ask'],
                                        ] as const
                                    ).map(([v, lbl]) => {
                                        const active = (opts.groupMixedAction ?? 'on') === v;
                                        return (
                                            <button
                                                key={v}
                                                onClick={() =>
                                                    setOpts({ groupMixedAction: v === 'on' ? undefined : v })
                                                }
                                                className="flex-1 text-[10px] py-1 rounded transition-colors"
                                                style={{
                                                    background: active ? 'var(--accent)' : 'var(--app-bg)',
                                                    color: active ? '#fff' : 'var(--text-secondary)',
                                                    border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                                }}
                                            >
                                                {t(lbl)}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                            <div>
                                <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.groupAction.dimmerOn')}
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    max={100}
                                    className={iCls}
                                    style={iSty}
                                    placeholder="100"
                                    value={opts.groupDimmerOnValue ?? ''}
                                    onChange={(e) => {
                                        const n = parseInt(e.target.value, 10);
                                        setOpts({ groupDimmerOnValue: isFinite(n) ? n : undefined });
                                    }}
                                />
                            </div>
                            <div className="flex items-center justify-between">
                                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.groupAction.includeNumbers')}
                                </label>
                                <Toggle
                                    on={includeNumbers}
                                    onClick={() => setOpts({ groupIncludeNumbers: !includeNumbers })}
                                />
                            </div>
                            {includeNumbers && (
                                <div className="grid grid-cols-2 gap-1.5">
                                    <div>
                                        <label
                                            className="text-[9px] block mb-0.5"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.groupAction.numberOn')}
                                        </label>
                                        <input
                                            type="number"
                                            className={iCls}
                                            style={iSty}
                                            placeholder="1"
                                            value={opts.groupNumberOnValue ?? ''}
                                            onChange={(e) => {
                                                const n = Number(e.target.value);
                                                setOpts({
                                                    groupNumberOnValue:
                                                        e.target.value === '' || !isFinite(n) ? undefined : n,
                                                });
                                            }}
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="text-[9px] block mb-0.5"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.groupAction.numberOff')}
                                        </label>
                                        <input
                                            type="number"
                                            className={iCls}
                                            style={iSty}
                                            placeholder="0"
                                            value={opts.groupNumberOffValue ?? ''}
                                            onChange={(e) => {
                                                const n = Number(e.target.value);
                                                setOpts({
                                                    groupNumberOffValue:
                                                        e.target.value === '' || !isFinite(n) ? undefined : n,
                                                });
                                            }}
                                        />
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {/* ── Dimmer ── */}
                    {type === 'dimmer' && <Info>{t('cfg.groupAction.dimmerHint')}</Info>}

                    {/* ── Rollladen ── */}
                    {type === 'shutter' && <Info>{t('cfg.groupAction.shutterHint')}</Info>}

                    {/* ── Taster ── */}
                    {type === 'momentary' && (
                        <div className="space-y-1.5">
                            <Info>{t('cfg.groupAction.momentaryHint')}</Info>
                            <div className="grid grid-cols-2 gap-1.5">
                                <div>
                                    <label
                                        className="text-[9px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('cond.partLabel')}
                                    </label>
                                    <input
                                        className={iCls.replace(' tabular-nums', '')}
                                        style={iSty}
                                        placeholder={t('entry.trigger')}
                                        value={opts.groupPulseLabel ?? ''}
                                        onChange={(e) => setOpts({ groupPulseLabel: e.target.value || undefined })}
                                    />
                                </div>
                                <div>
                                    <label
                                        className="text-[9px] block mb-0.5"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('cfg.groupAction.pulseValue')}
                                    </label>
                                    <input
                                        className={`${iCls} font-mono`}
                                        style={iSty}
                                        placeholder="true"
                                        value={opts.groupPulseValue === undefined ? '' : String(opts.groupPulseValue)}
                                        onChange={(e) =>
                                            setOpts({
                                                groupPulseValue: e.target.value === '' ? undefined : e.target.value,
                                            })
                                        }
                                    />
                                </div>
                            </div>
                            <div className="flex items-center justify-between">
                                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('cfg.groupAction.pulseReset')}
                                </label>
                                <Toggle
                                    on={!!opts.groupPulseReset}
                                    onClick={() => setOpts({ groupPulseReset: !opts.groupPulseReset })}
                                />
                            </div>
                            {opts.groupPulseReset && (
                                <div className="grid grid-cols-2 gap-1.5">
                                    <div>
                                        <label
                                            className="text-[9px] block mb-0.5"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.groupAction.pulseResetValue')}
                                        </label>
                                        <input
                                            className={`${iCls} font-mono`}
                                            style={iSty}
                                            placeholder="false"
                                            value={
                                                opts.groupPulseResetValue === undefined
                                                    ? ''
                                                    : String(opts.groupPulseResetValue)
                                            }
                                            onChange={(e) =>
                                                setOpts({
                                                    groupPulseResetValue:
                                                        e.target.value === '' ? undefined : e.target.value,
                                                })
                                            }
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="text-[9px] block mb-0.5"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('cfg.groupAction.pulseDelay')}
                                        </label>
                                        <input
                                            type="number"
                                            className={iCls}
                                            style={iSty}
                                            placeholder="500"
                                            value={opts.groupPulseDelay ?? ''}
                                            onChange={(e) =>
                                                setOpts({
                                                    groupPulseDelay:
                                                        e.target.value === '' ? undefined : Number(e.target.value),
                                                })
                                            }
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                    {/* Target checklist — deselect DPs that should not be controlled */}
                    {candidates && candidates.length > 0 && (
                        <details style={{ borderTop: '1px solid var(--app-border)', paddingTop: 6, marginTop: 2 }}>
                            <summary
                                className="text-[10px] cursor-pointer select-none"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                {t('cfg.groupAction.targets', { n: includedCount, total: candidates.length })}
                            </summary>
                            <div className="mt-1 space-y-0.5 max-h-40 overflow-y-auto aura-scroll">
                                {candidates.map((c) => (
                                    <label
                                        key={c.key}
                                        className="flex items-center gap-2 text-[10px] cursor-pointer py-0.5"
                                        style={{ color: 'var(--text-primary)' }}
                                        title={c.key}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={!excluded.includes(c.key)}
                                            onChange={() => toggleExclude(c.key)}
                                            style={{ accentColor: 'var(--accent)' }}
                                        />
                                        <span className="truncate">{c.label}</span>
                                    </label>
                                ))}
                            </div>
                            {includedCount === 0 && (
                                <p className="text-[9px] mt-1" style={{ color: 'var(--accent-red, #ef4444)' }}>
                                    {t('cfg.groupAction.noTargets')}
                                </p>
                            )}
                        </details>
                    )}
                </div>
            )}
        </div>
    );
}
