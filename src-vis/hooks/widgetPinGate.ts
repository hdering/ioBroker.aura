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
    /** A write to `dpId` needs a PIN here or further out (open or not). */
    covers: (dpId: string) => boolean;
}

export const WidgetPinGateContext = createContext<PinGate | null>(null);

let currentAction: string | undefined;

/** Run `fn` with exactly `action` as the current mark (also none) — for a check that runs later. */
function withAction<T>(action: string | undefined, fn: () => T): T {
    const prev = currentAction;
    currentAction = action;
    try {
        return fn();
    } finally {
        currentAction = prev;
    }
}

/**
 * Mark the writes `fn` makes (synchronously) as the widget's named action `action`
 * — "up" of a shutter, "on" of a switch. A PIN limited to actions asks only for
 * these. The outermost mark wins: "open fully" stays "up" even though it writes
 * through the same position helper a slider uses.
 */
export function asPinAction<T>(action: string, fn: () => T): T {
    if (currentAction !== undefined) return fn();
    currentAction = action;
    try {
        return fn();
    } finally {
        currentAction = undefined;
    }
}

export function useWidgetPinGate(): PinGate | null {
    return useContext(WidgetPinGateContext);
}

/** The gate for one widget: its own PIN first, then the gates around it. */
export function makePinGate(pin: ActionPin | null, title: string, parent: PinGate | null): PinGate | null {
    if (!pin) return parent;
    // The outer gate runs later (after this PIN) — hand it the action the write was marked with.
    const outer = (dpId: string, write: () => void, action: string | undefined): Promise<ActionPinOutcome> =>
        parent ? withAction(action, () => parent.guard(dpId, write)) : (write(), Promise.resolve('written'));
    return {
        coversAll: pinCoversAll(pin),
        covers: (dpId) => pinCoversWrite(pin, dpId, currentAction) || !!parent?.covers(dpId),
        guard: (dpId, write) => {
            const action = currentAction;
            if (!pinCoversWrite(pin, dpId, action)) return outer(dpId, write, action);
            let inner: Promise<ActionPinOutcome> | null = null;
            return useActionPinStore
                .getState()
                .request(pin, title, dpId, () => {
                    inner = outer(dpId, write, action);
                })
                .then((o) => (o === 'written' && inner ? inner : o));
        },
    };
}

/**
 * Run a write that does not go through `useIoBroker().setState` (setStateDirect,
 * sendToDirect, a bridge) behind the surrounding widget's PIN. `dpId` decides
 * whether a PIN limited to some datapoints applies; a command without a datapoint
 * passes a pseudo id (`sendTo:<command>`), which only a PIN on "all actions" covers.
 */
export function runGuarded(gate: PinGate | null, dpId: string, write: () => void): Promise<ActionPinOutcome> {
    if (!gate) {
        write();
        return Promise.resolve('written');
    }
    return gate.guard(dpId, write);
}

/** `runGuarded` for a write whose answer the caller needs; `null` when the PIN prompt was cancelled. */
export function runGuardedAsync<T>(gate: PinGate | null, dpId: string, run: () => Promise<T>): Promise<T | null> {
    if (!gate) return run();
    return new Promise<T | null>((resolve, reject) => {
        void gate
            .guard(dpId, () => {
                run().then(resolve, reject);
            })
            .then((o) => {
                if (o === 'cancelled') resolve(null);
            });
    });
}

/**
 * One action that writes now and again later — a momentary pulse and its reset.
 * Behind a PIN the whole of it waits for one entry; written step by step, the
 * reset would park on the same datapoint and replace the pulse it belongs to.
 * The inner writes pass the gate on the grant the entry just left open.
 */
export function runAsOne(gate: PinGate | null, dpId: string, fn: () => void): void {
    if (gate && gate.covers(dpId)) void gate.guard(dpId, fn);
    else fn();
}
