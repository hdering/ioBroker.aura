import { useRef, useState } from 'react';
import { useWidgetPinGate } from './widgetPinGate';

export function useConfirmAction(action: () => void, enabledOpt: boolean) {
    const [pending, setPending] = useState(false);
    // Entering the widget's PIN is a confirmation already — no dialog on top.
    const pinGate = useWidgetPinGate();
    const enabled = enabledOpt && !pinGate?.coversAll;

    const run = () => {
        if (!enabled) {
            action();
            return;
        }
        setPending(true);
    };

    const confirm = () => {
        setPending(false);
        action();
    };
    const cancel = () => setPending(false);

    return { run, pending, confirm, cancel };
}

/**
 * Confirmation gate for widgets with several different writes (shutter, thermostat — #977).
 *
 * `guard(fn, detail)` runs `fn` straight away when the gate is off; otherwise it parks
 * the closure (with a short description of what it will do) until the user confirms.
 * A ref, not state: the closure already carries its target value, so nothing a later
 * render changes can alter what gets written. Cancelling drops it for good.
 */
export function useConfirmGate(enabledOpt: boolean, onCancel?: () => void) {
    const pinGate = useWidgetPinGate();
    const enabled = enabledOpt && !pinGate?.coversAll;
    const parked = useRef<(() => void) | null>(null);
    const [pending, setPending] = useState(false);
    const [detail, setDetail] = useState<string | undefined>(undefined);

    const guard = (fn: () => void, what?: string) => {
        if (!enabled) {
            fn();
            return;
        }
        parked.current = fn;
        setDetail(what);
        setPending(true);
    };
    const confirm = () => {
        const fn = parked.current;
        parked.current = null;
        setPending(false);
        fn?.();
    };
    const cancel = () => {
        parked.current = null;
        setPending(false);
        onCancel?.();
    };

    return { guard, pending, detail, confirm, cancel };
}
