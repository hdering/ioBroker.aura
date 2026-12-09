/**
 * Keypad for PIN-guarded widget controls (`options.actionPin`). Mounted once by the
 * frontend; shows whatever `useActionPinStore` is waiting for. The code is checked by
 * the adapter (`/api/aura/pin/verify`), never here.
 *
 * With a known digit count it submits by itself at the last digit, like the view
 * prompt; without one (adapter too old / not reachable) the OK key sends it.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Lock, X } from 'lucide-react';
import { usePortalTarget, usePortalThemeVars } from '../../contexts/PortalTargetContext';
import { useT } from '../../i18n';
import { useEscapeLayer } from '../../utils/escapeStack';
import { useActionPinStore, type ActionPinPrompt } from '../../store/actionPinStore';
import { NumericKeypad, PinDots } from './NumericKeypad';

const MAX_DIGITS = 12;

export function ActionPinHost() {
    const prompt = useActionPinStore((s) => s.prompt);
    const submit = useActionPinStore((s) => s.submit);
    const cancel = useActionPinStore((s) => s.cancel);
    if (!prompt) return null;
    return <PinKeypadDialog key={prompt.codeId} prompt={prompt} onSubmit={submit} onCancel={cancel} />;
}

/** What the keypad shows: digit count, the last refusal, whether a check is running. */
export type PinKeypadState = Pick<ActionPinPrompt, 'title' | 'len' | 'error' | 'retryAfter' | 'busy'>;

/**
 * The PIN keypad overlay shared by the widget control PIN (ActionPinHost) and the
 * locked widget tile (LockedWidgetTile). Holds only the typed digits; the caller
 * checks the code and passes the outcome back in `prompt`.
 */
export function PinKeypadDialog({
    prompt,
    onSubmit: submit,
    onCancel: cancel,
    subtitle,
}: {
    prompt: PinKeypadState;
    onSubmit: (code: string) => void | Promise<void>;
    onCancel: () => void;
    subtitle?: string;
}) {
    const t = useT();
    const portal = usePortalTarget();
    const themeVars = usePortalThemeVars();
    const [entry, setEntry] = useState('');
    const entryRef = useRef(entry);
    entryRef.current = entry;
    const len = prompt.len;

    useEscapeLayer(cancel);

    // A failed attempt clears the entry so the next try starts empty.
    useEffect(() => {
        if (prompt.error) setEntry('');
    }, [prompt.error, prompt.retryAfter]);

    // Count the lockout down so the viewer sees when to try again.
    const [wait, setWait] = useState(0);
    useEffect(() => {
        if (prompt.error !== 'ratelimited' || !prompt.retryAfter) return;
        const end = Date.now() + prompt.retryAfter * 1000;
        setWait(prompt.retryAfter);
        const iv = setInterval(() => {
            const left = Math.ceil((end - Date.now()) / 1000);
            setWait(Math.max(0, left));
            if (left <= 0) clearInterval(iv);
        }, 250);
        return () => clearInterval(iv);
    }, [prompt.error, prompt.retryAfter]);
    const blocked = wait > 0 || !!prompt.busy;

    const send = (code: string) => {
        if (code && !blocked) void submit(code);
    };
    const push = (digit: string) => {
        if (blocked) return;
        const next = entryRef.current.length >= (len ?? MAX_DIGITS) ? entryRef.current : entryRef.current + digit;
        setEntry(next);
        if (len && next.length === len) send(next);
    };
    const back = () => setEntry((e) => e.slice(0, -1));

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Backspace') {
                e.preventDefault();
                back();
            } else if (e.key === 'Enter') {
                e.preventDefault();
                send(entryRef.current);
            } else if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                push(e.key);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    const errorText =
        prompt.error === 'ratelimited'
            ? t('apin.locked', { s: String(wait) })
            : prompt.error === 'unknown'
              ? t('apin.unknownCode')
              : prompt.error === 'error'
                ? t('apin.unavailable')
                : prompt.error === 'wrong'
                  ? t('pin.wrong')
                  : '';

    return createPortal(
        <div
            data-aura-app="frontend"
            className="aura-action-pin fixed inset-0 z-[10100] flex items-center justify-center p-4"
            style={{ background: 'rgba(0,0,0,0.5)', color: 'var(--text-primary)', ...themeVars }}
            onClick={cancel}
            data-testid="action-pin-modal"
        >
            <div
                className="w-full flex flex-col items-center gap-4 rounded-2xl px-6 py-6"
                style={{
                    maxWidth: 320,
                    background: 'var(--app-surface)',
                    border: '1px solid var(--app-border)',
                    boxShadow: '0 10px 40px rgba(0,0,0,0.25)',
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex flex-col items-center gap-2 text-center">
                    <span
                        className="w-11 h-11 rounded-full flex items-center justify-center"
                        style={{
                            background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                            color: 'var(--accent)',
                        }}
                    >
                        <Lock size={20} />
                    </span>
                    <div className="text-base font-semibold">{prompt.title || t('apin.title')}</div>
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {subtitle ?? t('apin.prompt')}
                    </div>
                </div>

                <PinDots
                    count={len ?? Math.max(4, entry.length)}
                    filled={entry.length}
                    error={!!prompt.error && !entry}
                />

                <div
                    className="text-[11px] text-center"
                    style={{ minHeight: 14, color: 'var(--color-error, #ef4444)' }}
                    data-testid="action-pin-error"
                >
                    {!entry ? errorText : ''}
                </div>

                <NumericKeypad onDigit={push} onClear={() => setEntry('')} onBack={back} />

                <div className={`grid ${len ? 'grid-cols-1' : 'grid-cols-2'} gap-2 w-full`}>
                    <button
                        data-testid="action-pin-cancel"
                        onClick={cancel}
                        className="h-11 rounded-xl text-sm flex items-center justify-center gap-1.5 hover:opacity-80"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        <X size={15} />
                        {t('common.cancel')}
                    </button>
                    {!len && (
                        <button
                            onClick={() => send(entryRef.current)}
                            disabled={!entry || blocked}
                            className="h-11 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-40"
                            style={{ background: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)' }}
                        >
                            <Check size={15} />
                            {t('alarm.keypad.ok')}
                        </button>
                    )}
                </div>
            </div>
        </div>,
        portal,
    );
}
