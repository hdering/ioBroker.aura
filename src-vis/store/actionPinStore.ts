import { create } from 'zustand';
import { pinCodeLengths, pinVerify } from '../utils/pinApi';
import { grantFor, grantOpen, mergeGrant, type ActionPin, type ActionPinGrant } from '../utils/actionPin';

/**
 * PIN-guarded widget controls (`options.actionPin`): which named PINs the viewer
 * has entered, and the writes that wait for one.
 *
 * RAM only — a reload locks everything again. A grant belongs to the named PIN,
 * not to the widget: whoever entered the „Garage“ PIN may use every control behind
 * it for as long as the grant runs.
 *
 * Waiting writes are parked per PIN and per datapoint, the LAST value wins: a
 * slider dragged on while the keypad is open writes where it ended, not every
 * step on the way.
 */

export type ActionPinOutcome = 'written' | 'cancelled';

interface Parked {
    title: string;
    pin: ActionPin;
    /** Per datapoint id: the write to run once the PIN is accepted. */
    writes: Map<string, () => void>;
    resolvers: ((o: ActionPinOutcome) => void)[];
}

export interface ActionPinPrompt {
    codeId: string;
    title: string;
    /** Digit count of the PIN — unknown (undefined) means no auto-submit, OK key instead. */
    len?: number;
    /** Reason the last code was not accepted. */
    error?: 'wrong' | 'ratelimited' | 'unknown' | 'error';
    retryAfter?: number;
    busy?: boolean;
}

interface ActionPinState {
    grants: Record<string, ActionPinGrant>;
    /** The keypad on screen (one at a time; further PINs wait in `parked`). */
    prompt: ActionPinPrompt | null;
    lengths: Record<string, number> | null;
    isOpen: (codeId: string) => boolean;
    /** Run `write` now when the PIN is open, otherwise park it and ask. */
    request: (pin: ActionPin, title: string, dpId: string, write: () => void) => Promise<ActionPinOutcome>;
    submit: (code: string) => Promise<void>;
    cancel: () => void;
    /** Open `pin` as if it had been entered (the same named PIN was just accepted elsewhere). */
    grant: (pin: ActionPin) => void;
    /** Navigation: grants with relock `leave` end. */
    dropLeave: () => void;
    lockAll: () => void;
}

const parked = new Map<string, Parked>();
const expiry = new Map<string, ReturnType<typeof setTimeout>>();

export const useActionPinStore = create<ActionPinState>()((set, get) => {
    const showNext = () => {
        const next = parked.entries().next();
        if (next.done) {
            set({ prompt: null });
            return;
        }
        const [codeId, p] = next.value;
        set({ prompt: { codeId, title: p.title, len: get().lengths?.[codeId] } });
        if (!get().lengths)
            void pinCodeLengths().then((lengths) => {
                if (!lengths) return;
                set({ lengths });
                const cur = get().prompt;
                if (cur && cur.len === undefined && lengths[cur.codeId])
                    set({ prompt: { ...cur, len: lengths[cur.codeId] } });
            });
    };

    const setGrant = (codeId: string, grant: ActionPinGrant) => {
        const merged = mergeGrant(get().grants[codeId], grant);
        set({ grants: { ...get().grants, [codeId]: merged } });
        clearTimeout(expiry.get(codeId));
        expiry.delete(codeId);
        // Drop the grant when it runs out, so the padlock on the widgets comes back
        // without waiting for the next write.
        if (merged.until !== undefined) {
            const t = setTimeout(
                () => {
                    expiry.delete(codeId);
                    const g = get().grants[codeId];
                    if (g && !grantOpen(g, Date.now())) {
                        const grants = { ...get().grants };
                        delete grants[codeId];
                        set({ grants });
                    }
                },
                Math.max(0, merged.until - Date.now()) + 20,
            );
            expiry.set(codeId, t);
        }
    };

    return {
        grants: {},
        prompt: null,
        lengths: null,
        isOpen: (codeId) => grantOpen(get().grants[codeId], Date.now()),
        request: (pin, title, dpId, write) => {
            if (get().isOpen(pin.pinCode)) {
                write();
                return Promise.resolve('written');
            }
            return new Promise<ActionPinOutcome>((resolve) => {
                let p = parked.get(pin.pinCode);
                if (!p) {
                    p = { title, pin, writes: new Map(), resolvers: [] };
                    parked.set(pin.pinCode, p);
                }
                p.writes.delete(dpId); // re-insert: the last value goes out last
                p.writes.set(dpId, write);
                p.resolvers.push(resolve);
                if (!get().prompt) showNext();
            });
        },
        submit: async (code) => {
            const prompt = get().prompt;
            if (!prompt || prompt.busy) return;
            set({ prompt: { ...prompt, busy: true, error: undefined } });
            const res = await pinVerify(prompt.codeId, code);
            const p = parked.get(prompt.codeId);
            if (!res.ok) {
                set({ prompt: { ...prompt, busy: false, error: res.reason, retryAfter: res.retryAfter } });
                return;
            }
            parked.delete(prompt.codeId);
            if (p) {
                const grant = grantFor(p.pin, Date.now());
                if (grant) setGrant(prompt.codeId, grant);
                for (const w of p.writes.values()) w();
                for (const r of p.resolvers) r('written');
            }
            showNext();
        },
        cancel: () => {
            const prompt = get().prompt;
            if (!prompt) return;
            const p = parked.get(prompt.codeId);
            parked.delete(prompt.codeId);
            p?.resolvers.forEach((r) => r('cancelled'));
            showNext();
        },
        grant: (pin) => {
            const g = grantFor(pin, Date.now());
            if (g) setGrant(pin.pinCode, g);
        },
        dropLeave: () => {
            const grants = get().grants;
            const stale = Object.keys(grants).filter((k) => grants[k].relock === 'leave');
            if (!stale.length) return;
            const next = { ...grants };
            stale.forEach((k) => delete next[k]);
            set({ grants: next });
        },
        lockAll: () => {
            expiry.forEach((t) => clearTimeout(t));
            expiry.clear();
            set({ grants: {} });
        },
    };
});
