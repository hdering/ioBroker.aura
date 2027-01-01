/**
 * Warning in the timer editors when the adapter computes in another time zone than
 * this device (#1124): a server in UTC switches "23:00" at midnight Berlin time.
 * One click adopts the browser's zone into the instance settings (sendTo setTimeZone,
 * the instance restarts).
 */
import { useState } from 'react';
import { Globe } from 'lucide-react';
import { useDatapoint } from '../../hooks/useDatapoint';
import { sendToDirect } from '../../hooks/useIoBroker';
import { runGuardedAsync, useWidgetPinGate } from '../../hooks/widgetPinGate';
import { useT } from '../../i18n';
import { NS } from '../../utils/namespace';
import { browserTimeZone, formatUtcOffset, timeZoneOffsetMin, timeZonesDiffer } from '../../utils/timeZone';

export function TimerTimeZoneHint({ className }: { className?: string }) {
    const t = useT();
    // Reachable from the dashboard's timer dialog, so it sits behind the widget's PIN too.
    const pinGate = useWidgetPinGate();
    const { value } = useDatapoint(`${NS}.info.timeZone`);
    const [status, setStatus] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
    const serverTz = typeof value === 'string' ? value : '';
    const localTz = browserTimeZone();
    if (status !== 'done' && !timeZonesDiffer(serverTz, localTz)) return null;

    const label = (tz: string) => `${tz} (${formatUtcOffset(timeZoneOffsetMin(tz))})`;
    const adopt = async () => {
        let sent = false;
        const r = (await runGuardedAsync(pinGate, 'sendTo:setTimeZone', () => {
            sent = true;
            setStatus('busy');
            return sendToDirect(NS, 'setTimeZone', { timeZone: localTz }, 10000);
        })) as { ok?: boolean } | null;
        // PIN prompt cancelled: nothing was sent, nothing failed.
        if (!sent) return;
        setStatus(r && typeof r === 'object' && r.ok ? 'done' : 'error');
    };

    return (
        <div
            data-aura-timer-tz-hint
            className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${className ?? ''}`}
            style={{
                background: 'color-mix(in srgb, var(--accent-yellow) 10%, transparent)',
                border: '1px solid color-mix(in srgb, var(--accent-yellow) 35%, transparent)',
                color: 'var(--text-primary)',
            }}
        >
            <Globe size={14} className="shrink-0 mt-px" style={{ color: 'var(--accent-yellow)' }} />
            <div className="flex-1 min-w-0 space-y-1.5">
                {status === 'done' ? (
                    <p>{t('timer.tz.done', { tz: localTz })}</p>
                ) : (
                    <>
                        <p>{t('timer.tz.differs', { server: label(serverTz), local: label(localTz) })}</p>
                        <button
                            type="button"
                            onClick={() => void adopt()}
                            disabled={status === 'busy'}
                            className="px-2 py-1 rounded-md font-medium hover:opacity-80 disabled:opacity-50"
                            style={{ background: 'var(--accent-yellow)', color: '#000' }}
                        >
                            {t('timer.tz.adopt', { tz: localTz })}
                        </button>
                        {status === 'error' && <p style={{ color: 'var(--accent-red)' }}>{t('timer.tz.error')}</p>}
                    </>
                )}
            </div>
        </div>
    );
}
