/**
 * Schaltzentrale (#1096): editor for a timer or countdown without a widget on a tab,
 * opened from the automation widget ("allowAdd"). Shows the real widget next to its
 * settings, so it publishes to the adapter exactly as on a tab while it is open.
 *
 * Saved at once (debounced) to config.automations — the widget publishes its schedule
 * while it is edited, so a "discard" could not take it back anyway.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { ConfigModal } from '../config/ConfigModal';
import { TimerConfig } from '../config/TimerConfig';
import { CountdownConfig } from '../config/CountdownConfig';
import { TimerWidget } from './TimerWidget';
import { CountdownWidget } from './CountdownWidget';
import { WidgetFlushContext } from '../../contexts/WidgetFlushContext';
import { unpublishTimerForWidget } from '../../utils/publishTimerConfig';
import { unpublishCountdownForWidget } from '../../utils/publishCountdown';
import { writeFreeItem } from '../../utils/automationFreeItems';

/** Quiet time before a change is written — typing a title is not a write per key. */
const SAVE_DELAY_MS = 600;

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

export function AutomationItemEditor({ initial, onClose }: { initial: WidgetConfig; onClose: () => void }) {
    const t = useT();
    const [item, setItem] = useState(initial);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const pending = useRef<{ timer: ReturnType<typeof setTimeout> | null; value: WidgetConfig | null }>({
        timer: null,
        value: null,
    });

    const flush = useCallback(async () => {
        const p = pending.current;
        if (p.timer) clearTimeout(p.timer);
        p.timer = null;
        const value = p.value;
        p.value = null;
        if (value) await writeFreeItem(value.id, value);
    }, []);
    // Closing writes what is still waiting.
    useEffect(() => () => void flush(), [flush]);

    const onChange = useCallback(
        (next: WidgetConfig) => {
            setItem(next);
            const p = pending.current;
            p.value = next;
            if (p.timer) clearTimeout(p.timer);
            p.timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
        },
        [flush],
    );

    const remove = async () => {
        const p = pending.current;
        if (p.timer) clearTimeout(p.timer);
        p.timer = null;
        p.value = null;
        // The adapter's states go too, as when a widget is deleted from a tab.
        if (item.type === 'timer') unpublishTimerForWidget(item);
        else unpublishCountdownForWidget(item);
        await writeFreeItem(item.id, null);
        onClose();
    };

    const Widget = item.type === 'timer' ? TimerWidget : CountdownWidget;
    const Config = item.type === 'timer' ? TimerConfig : CountdownConfig;
    // Saved here on every change; the widget's own dashboard save must not run.
    const noFlush = useCallback(() => {}, []);
    return (
        <ConfigModal
            title={item.title || t(item.type === 'timer' ? 'automation.new.timer' : 'automation.new.countdown')}
            onClose={onClose}
            maxWidth={960}
            storageKey="aura-automation-editor"
        >
            <div className="flex flex-col md:flex-row gap-4 p-4" data-testid="automation-editor">
                <div className="md:w-1/2 space-y-2.5 min-w-0">
                    <label className="block">
                        <span className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                            {t('automation.editor.name')}
                        </span>
                        <input
                            value={item.title ?? ''}
                            onChange={(e) => onChange({ ...item, title: e.target.value })}
                            className={inputCls}
                            style={inputStyle}
                            data-testid="automation-item-title"
                        />
                    </label>
                    <Config config={item} onConfigChange={onChange} />
                    <div className="pt-2">
                        {confirmDelete ? (
                            <button
                                onClick={() => void remove()}
                                className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg text-white"
                                style={{ background: 'var(--accent-red, #ef4444)' }}
                                data-testid="automation-item-delete-confirm"
                            >
                                <Trash2 size={12} /> {t('automation.editor.deleteConfirm')}
                            </button>
                        ) : (
                            <button
                                onClick={() => setConfirmDelete(true)}
                                className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg hover:opacity-80"
                                style={{ ...inputStyle, color: 'var(--accent-red, #ef4444)' }}
                                data-testid="automation-item-delete"
                            >
                                <Trash2 size={12} /> {t('automation.editor.delete')}
                            </button>
                        )}
                    </div>
                </div>
                <div className="md:w-1/2 min-w-0">
                    <p className="text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                        {item.type === 'timer'
                            ? t('automation.editor.timerHint')
                            : t('automation.editor.countdownHint')}
                    </p>
                    <div
                        className="rounded-xl p-4 overflow-auto"
                        style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)', height: 420 }}
                        data-testid="automation-editor-widget"
                    >
                        <WidgetFlushContext.Provider value={noFlush}>
                            <Widget config={item} editMode={false} onConfigChange={onChange} />
                        </WidgetFlushContext.Provider>
                    </div>
                </div>
            </div>
        </ConfigModal>
    );
}
