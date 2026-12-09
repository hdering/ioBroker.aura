/**
 * PIN protection for the controls of one widget ("Bedienschutz").
 *
 * A widget with `options.actionPin` stays visible, but every write it makes on the
 * user's behalf asks for a named PIN of the vault (Admin › Zugriffsschutz) first.
 * The check runs server-side through `POST /api/aura/pin/verify`; the frontend only
 * parks the write until the answer is yes. Writes go from the browser straight to
 * ioBroker, so this protects the OPERATION in the dashboard, not the datapoint.
 *
 * Only named PINs exist here — a widget never carries a code of its own, so
 * nothing about it has to be redacted out of the dashboard state.
 *
 * Pure module (no React, no store imports) so tools/tests/action-pin-logic.mjs can
 * bundle and drive it directly.
 */

/** How long an accepted PIN keeps the widgets behind it open. */
export type ActionPinRelock =
    /** every operation asks again (a grace of EACH_GRACE_MS keeps one drag / pulse together) */
    | 'each'
    /** open for `windowSec` seconds (default) */
    | 'window'
    /** open until the viewer leaves the tab */
    | 'leave'
    /** open until the page is reloaded */
    | 'session';

export interface ActionPin {
    /** Id of the named PIN (vault `codes`). */
    pinCode: string;
    relock?: ActionPinRelock;
    /** Seconds for relock `window`. */
    windowSec?: number;
    /** Only writes to these datapoints ask; empty / missing = every write of the widget. */
    dps?: string[];
    /**
     * Only these named actions of the widget ask (WIDGET_PIN_ACTIONS, e.g. "up" of a
     * shutter, "on" of a switch, "value:2" of an enum). Wins over `dps`.
     */
    actions?: string[];
    /** Do not draw the padlock on the widget. */
    hideLock?: boolean;
}

export const DEFAULT_WINDOW_SEC = 30;
const RELOCKS: ActionPinRelock[] = ['each', 'window', 'leave', 'session'];

/** The widget's `actionPin`, cleaned up — `null` when it has none (or no PIN picked). */
export function readActionPin(raw: unknown): ActionPin | null {
    if (!raw || typeof raw !== 'object') return null;
    const o = raw as Record<string, unknown>;
    const pinCode = typeof o.pinCode === 'string' ? o.pinCode.trim() : '';
    if (!pinCode) return null;
    const relock = RELOCKS.includes(o.relock as ActionPinRelock) ? (o.relock as ActionPinRelock) : 'window';
    const sec = Number(o.windowSec);
    const dps = Array.isArray(o.dps)
        ? o.dps.filter((d): d is string => typeof d === 'string' && d.trim() !== '').map((d) => d.trim())
        : [];
    const actions = Array.isArray(o.actions)
        ? o.actions.filter((a): a is string => typeof a === 'string' && a.trim() !== '').map((a) => a.trim())
        : [];
    return {
        pinCode,
        relock,
        windowSec: Number.isFinite(sec) && sec > 0 ? Math.round(sec) : DEFAULT_WINDOW_SEC,
        dps,
        actions,
        hideLock: o.hideLock === true,
    };
}

/**
 * `true` when a write to `dpId` has to pass the PIN. `action` is the named action
 * the widget marked the write with (asPinAction); a write without one is free when
 * the PIN is limited to actions.
 */
export function pinCoversWrite(pin: ActionPin, dpId: string, action?: string): boolean {
    if (pin.actions?.length) return !!action && pin.actions.includes(action);
    if (!pin.dps?.length) return true;
    return pin.dps.includes(dpId.trim());
}

/** `true` when every write of the widget passes the PIN (a confirmation dialog is then redundant). */
export function pinCoversAll(pin: ActionPin | null | undefined): boolean {
    return !!pin && !pin.dps?.length && !pin.actions?.length;
}

/** What an accepted PIN leaves open; `null` = nothing (relock `each`). */
export interface ActionPinGrant {
    relock: Exclude<ActionPinRelock, 'each'>;
    /** Epoch ms after which the grant is gone (relock `window`). */
    until?: number;
}

/**
 * "Jedes Mal fragen" still needs a moment: a slider drag writes many values, a
 * group pulse writes its reset after a gap — one operation, one PIN.
 */
export const EACH_GRACE_MS = 3000;

export function grantFor(pin: ActionPin, now: number): ActionPinGrant | null {
    const relock = pin.relock ?? 'window';
    if (relock === 'each') return { relock: 'window', until: now + EACH_GRACE_MS };
    if (relock === 'window') return { relock, until: now + (pin.windowSec ?? DEFAULT_WINDOW_SEC) * 1000 };
    return { relock };
}

/**
 * Two widgets on the same PIN with different relock modes: the longer grant wins,
 * so a `session` widget does not get shortened by a `window` one entered later.
 */
export function mergeGrant(prev: ActionPinGrant | undefined, next: ActionPinGrant): ActionPinGrant {
    if (!prev || !grantOpen(prev, Date.now())) return next;
    const rank = (g: ActionPinGrant) => (g.relock === 'session' ? 3 : g.relock === 'leave' ? 2 : 1);
    if (rank(prev) !== rank(next)) return rank(prev) > rank(next) ? prev : next;
    if (prev.until !== undefined && next.until !== undefined) return prev.until >= next.until ? prev : next;
    return next;
}

export function grantOpen(grant: ActionPinGrant | undefined, now: number): boolean {
    if (!grant) return false;
    return grant.until === undefined || grant.until > now;
}

/** Unlock-store key of a named PIN's grant. */
export function actionPinKey(codeId: string): string {
    return `action:${codeId}`;
}
