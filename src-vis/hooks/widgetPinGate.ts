import { createContext, useContext } from 'react';
import { useActionPinStore, type ActionPinOutcome } from '../store/actionPinStore';
import { pinCoversAll, pinCoversWrite, type ActionPin } from '../utils/actionPin';

/**
 * The PIN gate of the surrounding widget (`options.actionPin`, „Bedienschutz“).
 *
 * WidgetFrame provides it around the widget body (and its click popup); every write
 * the widget makes goes through `guard`. `useIoBroker().setState` does so by itself,
 * so a widget needs no code of its own for it. Widgets that write through the
 * hook-free helpers (setStateDirect, sendToDirect) must call `guard` themselves.
 *
 * Gates nest: a group's PIN covers its children, a child with a PIN of its own asks
 * for both (once each — an accepted PIN stays open for its grant).
 */
export interface PinGate {
    /** Run `write` once every PIN on the way to it is open. */
    guard: (dpId: string, write: () => void) => Promise<ActionPinOutcome>;
    /** This gate (without the outer ones) covers every write — a confirm dialog on top adds nothing. */
    coversAll: boolean;
}

export const WidgetPinGateContext = createContext<PinGate | null>(null);

export function useWidgetPinGate(): PinGate | null {
    return useContext(WidgetPinGateContext);
}

/** The gate for one widget: its own PIN first, then the gates around it. */
export function makePinGate(pin: ActionPin | null, title: string, parent: PinGate | null): PinGate | null {
    if (!pin) return parent;
    const outer = (dpId: string, write: () => void): Promise<ActionPinOutcome> =>
        parent ? parent.guard(dpId, write) : (write(), Promise.resolve('written'));
    return {
        coversAll: pinCoversAll(pin),
        guard: (dpId, write) => {
            if (!pinCoversWrite(pin, dpId)) return outer(dpId, write);
            let inner: Promise<ActionPinOutcome> | null = null;
            return useActionPinStore
                .getState()
                .request(pin, title, dpId, () => {
                    inner = outer(dpId, write);
                })
                .then((o) => (o === 'written' && inner ? inner : o));
        },
    };
}
