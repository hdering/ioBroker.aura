/**
 * Pause dialog of the Schaltzentrale (#1096 phase 2) — for one timer (⋯ of a row)
 * or for all of them (header). Presets, a free end time, and the row's own
 * actions on top (skip the next write, end the pause).
 * Rendered into the portal target like CountdownDurationModal, so it overlays the
 * dashboard and picks up the frontend theme.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { usePortalTarget, usePortalThemeVars } from '../../contexts/PortalTargetContext';
import { useWidgetDialogZ } from '../../contexts/OverlayZContext';
import { useT } from '../../i18n';
import { useEscapeLayer } from '../../utils/escapeStack';
import {
    PAUSE_PRESETS,
    fromLocalInput,
    pausePresetEnd,
    toLocalInput,
    type PausePreset,
} from '../../utils/automationRegistry';

export interface PauseDialogAction {
    label: string;
    hint?: string;
    onClick: () => void;
    testId: string;
}

interface Props {
    title: string;
    /** Shown above the presets, e.g. what the next write is. */
    subtitle?: string;
    actions?: PauseDialogAction[];
    /** "Until switched on again" — only the pause of all timers has no end. */
    allowIndefinite?: boolean;
    /** ms, or 0 = no end */
    onPause: (until: number) => void;
    onClose: () => void;
}

const btnStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

export function AutomationPauseDialog({ title, subtitle, actions = [], allowIndefinite, onPause, onClose }: Props) {
    const t = useT();
    const portal = usePortalTarget();
    const themeVars = usePortalThemeVars();
    const dialogZ = useWidgetDialogZ();
    useEscapeLayer(onClose);
    const [custom, setCustom] = useState(() => toLocalInput(pausePresetEnd('morning', Date.now())));
    const customTs = fromLocalInput(custom);
    const pause = (until: number) => {
        onPause(until);
        onClose();
    };

    return createPortal(
        <div
            data-aura-app="frontend"
            className="aura-automation-dialog fixed inset-0 flex items-center justify-center"
            style={{ zIndex: dialogZ, background: 'rgba(0,0,0,0.5)', color: 'var(--text-primary)', ...themeVars }}
            onClick={onClose}
            data-testid="automation-dialog"
        >
            <div
                className="rounded-2xl shadow-2xl w-full max-w-xs flex flex-col"
                style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
                onClick={(e) => e.stopPropagation()}
            >
                <div
                    className="flex items-center gap-2 px-4 py-3 border-b"
                    style={{ borderColor: 'var(--app-border)' }}
                >
                    <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate">{title}</p>
                        {subtitle && (
                            <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                                {subtitle}
                            </p>
                        )}
                    </div>
                    <button
                        onClick={onClose}
                        className="hover:opacity-70"
                        style={{ color: 'var(--text-secondary)' }}
                        aria-label={t('common.close')}
                    >
                        <X size={16} />
                    </button>
                </div>

                <div className="px-4 py-3 space-y-3">
                    {actions.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                            {actions.map((a) => (
                                <button
                                    key={a.testId}
                                    onClick={() => {
                                        a.onClick();
                                        onClose();
                                    }}
                                    className="text-left text-sm px-3 py-2 rounded-lg hover:opacity-80"
                                    style={btnStyle}
                                    data-testid={a.testId}
                                >
                                    {a.label}
                                    {a.hint && (
                                        <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                                            {a.hint}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    )}
                    <div>
                        <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('automation.pauseFor')}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            {PAUSE_PRESETS.map((p: PausePreset) => (
                                <button
                                    key={p}
                                    onClick={() => pause(pausePresetEnd(p, Date.now()))}
                                    className="text-xs px-2.5 py-1 rounded-full hover:opacity-80"
                                    style={btnStyle}
                                    data-testid={`automation-pause-${p}`}
                                >
                                    {t(`automation.preset.${p}`)}
                                </button>
                            ))}
                            {allowIndefinite && (
                                <button
                                    onClick={() => pause(0)}
                                    className="text-xs px-2.5 py-1 rounded-full hover:opacity-80"
                                    style={btnStyle}
                                    data-testid="automation-pause-indefinite"
                                >
                                    {t('automation.preset.indefinite')}
                                </button>
                            )}
                        </div>
                    </div>
                    <div>
                        <p className="text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('automation.pauseUntil')}
                        </p>
                        <div className="flex gap-1.5">
                            <input
                                type="datetime-local"
                                value={custom}
                                onChange={(e) => setCustom(e.target.value)}
                                className="flex-1 min-w-0 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                style={btnStyle}
                                data-testid="automation-pause-custom"
                            />
                            <button
                                onClick={() => pause(customTs)}
                                disabled={customTs <= Date.now()}
                                className="px-3 py-1.5 text-xs rounded-lg text-white hover:opacity-80 disabled:opacity-40"
                                style={{ background: 'var(--accent)' }}
                                data-testid="automation-pause-apply"
                            >
                                {t('automation.pause')}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>,
        portal,
    );
}
