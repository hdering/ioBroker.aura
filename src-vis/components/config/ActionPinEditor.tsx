/**
 * „Zugriffsschutz“ of one widget (context menu › Zugriffsschutz): a named PIN on
 * the widget's controls (`options.actionPin`). The widget stays visible; switching,
 * pressing or dragging asks for the PIN first.
 */
import { useMemo } from 'react';
import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { PinCodeSelect } from './PinCodeSelect';
import { collectWidgetDpIds } from '../../utils/dpOptionKeys';
import { DEFAULT_WINDOW_SEC, readActionPin, type ActionPin, type ActionPinRelock } from '../../utils/actionPin';

const FIELD_STYLE = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

export function ActionPinEditor({
    config,
    onConfigChange,
}: {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}) {
    const t = useT();
    const raw = (config.options?.actionPin ?? null) as Partial<ActionPin> | null;
    const pin = readActionPin(raw);
    const on = !!pin;

    // Datapoints the widget references — the candidates for „nur diese Datenpunkte“.
    const dps = useMemo(() => {
        const { actionPin: _drop, ...rest } = config.options ?? {};
        return collectWidgetDpIds({ datapoint: config.datapoint, options: rest });
    }, [config.datapoint, config.options]);

    const write = (patch: Partial<ActionPin> | null) => {
        const options = { ...config.options };
        if (patch === null) delete options.actionPin;
        else options.actionPin = { ...(raw ?? {}), ...patch };
        onConfigChange({ ...config, options });
    };

    const relock = pin?.relock ?? 'window';
    const selected = pin?.dps ?? [];
    const onlySome = selected.length > 0;

    const label = (text: string) => (
        <div className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
            {text}
        </div>
    );

    return (
        <div className="space-y-4" data-testid="action-pin-editor">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {t('apin.editor.intro')}
            </p>

            <div>
                {label(t('pin.field'))}
                <PinCodeSelect
                    node={{ pinCode: pin?.pinCode }}
                    onChange={(patch) => {
                        if (!patch.pinCode) write(null);
                        else write({ pinCode: patch.pinCode });
                    }}
                />
            </div>

            <div style={{ opacity: on ? 1 : 0.5 }} className="space-y-4">
                <div>
                    {label(t('apin.editor.relock'))}
                    <div className="flex gap-2">
                        <select
                            className="flex-1 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                            style={FIELD_STYLE}
                            disabled={!on}
                            value={relock}
                            onChange={(e) => write({ relock: e.target.value as ActionPinRelock })}
                            data-testid="action-pin-relock"
                        >
                            <option value="each">{t('apin.relock.each')}</option>
                            <option value="window">{t('apin.relock.window')}</option>
                            <option value="leave">{t('apin.relock.leave')}</option>
                            <option value="session">{t('apin.relock.session')}</option>
                        </select>
                        {relock === 'window' && (
                            <label
                                className="flex items-center gap-1.5 text-xs"
                                style={{ color: 'var(--text-secondary)' }}
                            >
                                <input
                                    type="number"
                                    min={1}
                                    className="w-16 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                    style={FIELD_STYLE}
                                    disabled={!on}
                                    value={pin?.windowSec ?? DEFAULT_WINDOW_SEC}
                                    onChange={(e) => {
                                        const n = Number(e.target.value);
                                        if (Number.isFinite(n) && n > 0) write({ windowSec: Math.round(n) });
                                    }}
                                />
                                s
                            </label>
                        )}
                    </div>
                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {t('apin.editor.relockHint')}
                    </p>
                </div>

                <div>
                    {label(t('apin.editor.scope'))}
                    <div className="flex flex-col gap-1.5 text-xs" style={{ color: 'var(--text-primary)' }}>
                        <label className="flex items-center gap-2">
                            <input
                                type="radio"
                                disabled={!on}
                                checked={!onlySome}
                                onChange={() => write({ dps: [] })}
                            />
                            {t('apin.editor.scopeAll')}
                        </label>
                        <label
                            className="flex items-center gap-2"
                            style={{ opacity: dps.length ? 1 : 0.5 }}
                            title={dps.length ? undefined : t('apin.editor.noDps')}
                        >
                            <input
                                type="radio"
                                disabled={!on || !dps.length}
                                checked={onlySome}
                                onChange={() => write({ dps: dps.slice(0, 1) })}
                            />
                            {t('apin.editor.scopeDps')}
                        </label>
                    </div>
                    {onlySome && (
                        <div
                            className="mt-2 rounded-lg px-3 py-2 space-y-1 max-h-48 overflow-auto"
                            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                        >
                            {[...new Set([...dps, ...selected])].map((id) => (
                                <label key={id} className="flex items-center gap-2 text-xs font-mono break-all">
                                    <input
                                        type="checkbox"
                                        checked={selected.includes(id)}
                                        onChange={(e) => {
                                            const next = e.target.checked
                                                ? [...selected, id]
                                                : selected.filter((d) => d !== id);
                                            // Unticking the last one would mean „everything“ — keep one.
                                            if (next.length) write({ dps: next });
                                        }}
                                    />
                                    {id}
                                </label>
                            ))}
                        </div>
                    )}
                </div>

                <label
                    className="flex items-center justify-between gap-2 text-xs"
                    style={{ color: 'var(--text-primary)' }}
                >
                    {t('apin.editor.showLock')}
                    <input
                        type="checkbox"
                        disabled={!on}
                        checked={!pin?.hideLock}
                        onChange={(e) => write({ hideLock: !e.target.checked })}
                    />
                </label>

                <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('apin.editor.limit')}
                </p>
            </div>
        </div>
    );
}
