/**
 * A widget with a view PIN of its own („Sichtschutz“), as long as it is locked.
 *
 * The adapter serves such a widget as a stub — place and type only; title,
 * datapoints and options are in the server vault (dashboardVault, scope "widget").
 * This tile holds the widget's place in the grid; a tap opens the keypad, the code
 * goes to `/api/aura/pin/unlock`, and the content that comes back is kept in
 * unlockContentStore — WidgetFrame then renders the real widget over the stub.
 * Relock follows the view rules: `leave` closes it on the next tab change.
 *
 * In the editor the tile never unlocks: an editor that rendered the vault copy
 * could save it back without its PIN. The editor gets the content from the vault
 * merge after the admin login instead.
 */
import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { pinOpen, pinUnlock } from '../../utils/pinApi';
import { isPinExempt, useAccessStore } from '../../store/accessStore';
import { widgetPinKey } from '../../utils/pinLock';
import { readActionPin } from '../../utils/actionPin';
import { useUnlockContentStore } from '../../store/unlockContentStore';
import { usePinStore } from '../../store/pinStore';
import { useActionPinStore } from '../../store/actionPinStore';
import { PinKeypadDialog, type PinKeypadState } from './ActionPinHost';

export function LockedWidgetTile({ config, editMode }: { config: WidgetConfig; editMode: boolean }) {
    const t = useT();
    const [prompt, setPrompt] = useState<PinKeypadState | null>(null);
    const key = widgetPinKey(config.id);
    // "ioBroker users only" (#1091): no PIN - the widget opens for the logged-in viewer.
    // The same for a device or user exempt from its PIN (#1100).
    const opensItself = useAccessStore((s) => s.me?.mode === 'iobroker' || isPinExempt(s.me, config.pinCode));
    const [openFailed, setOpenFailed] = useState(false);
    useEffect(() => {
        if (!opensItself || editMode || openFailed) return;
        let cancelled = false;
        void pinOpen(key).then((res) => {
            if (cancelled) return;
            if (!res.ok) {
                setOpenFailed(true);
                return;
            }
            const { content, pinRelock, unlockToken } = res.result;
            useUnlockContentStore.getState().setContent(key, content, pinRelock, unlockToken || undefined);
            usePinStore.getState().unlock(key, pinRelock);
        });
        return () => {
            cancelled = true;
        };
    }, [opensItself, editMode, openFailed, key]);

    const open = () => {
        // Clicks inside the keypad bubble up here through the portal — never restart it.
        if (editMode || prompt) return;
        setPrompt({ title: t('wpin.title'), len: config.pinLength });
    };

    const submit = async (code: string) => {
        if (!prompt) return;
        setPrompt({ ...prompt, busy: true, error: undefined });
        const res = await pinUnlock(key, code);
        if (!res.ok) {
            setPrompt({ ...prompt, busy: false, error: res.reason, retryAfter: res.retryAfter });
            return;
        }
        const { content, pinRelock, unlockToken } = res.result;
        useUnlockContentStore.getState().setContent(key, content, pinRelock, unlockToken || undefined);
        usePinStore.getState().unlock(key, pinRelock);
        // The same named PIN on the controls: entering it once opens both.
        const ap = readActionPin((content as WidgetConfig | null)?.options?.actionPin);
        if (ap && ap.pinCode === config.pinCode) useActionPinStore.getState().grant(ap);
        setPrompt(null);
    };

    return (
        <div
            className={`aura-widget aura-widget-${config.id} aura-widget-type-${config.type} aura-widget-pin-locked h-full w-full flex flex-col items-center justify-center gap-1.5 select-none`}
            style={{
                background: 'var(--widget-bg)',
                borderRadius: 'var(--widget-radius)',
                boxShadow: 'var(--widget-shadow)',
                borderWidth: 'var(--widget-border-width)',
                borderStyle: 'solid',
                borderColor: 'var(--widget-border)',
                color: 'var(--text-secondary)',
                cursor: editMode ? 'default' : 'pointer',
            }}
            onClick={open}
            role={editMode ? undefined : 'button'}
            data-widget-pin-locked=""
            title={editMode ? t('wpin.editorHint') : undefined}
        >
            <Lock size={18} />
            <span className="text-xs">{t('wpin.locked')}</span>
            {prompt && (
                <PinKeypadDialog
                    prompt={prompt}
                    subtitle={t('wpin.prompt')}
                    onSubmit={submit}
                    onCancel={() => setPrompt(null)}
                />
            )}
        </div>
    );
}
