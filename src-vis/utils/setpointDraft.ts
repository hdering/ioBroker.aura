/**
 * Setpoint draft for the +/− buttons of the thermostat and climate widgets.
 *
 * A radiator thermostat (Homematic IP, Zigbee, …) takes a moment to confirm a new setpoint.
 * Until it does, the datapoint still reports the old value — so three quick taps on + all
 * computed "old + step" and wrote the same value three times, and the display jumped back
 * to the old setpoint in between. The widgets now count on from a local draft, show it at
 * once and write it only after the taps have stopped for a moment.
 */

/** Quiet time after the last tap before the setpoint is written. */
export const SETPOINT_SEND_DELAY_MS = 700;

/** How long a written draft is shown at most when the device never reports it back. */
export const SETPOINT_HOLD_MS = 15000;

/** The value the widget shows and counts from: the draft while there is one. */
export function shownSetpoint(draft: number | null, reported: number | null): number | null {
    return draft ?? reported;
}

/** The device has confirmed the written draft — the draft can go. */
export function draftConfirmed(draft: number | null, reported: number | null, sent: boolean): boolean {
    return sent && draft !== null && reported !== null && Math.abs(reported - draft) < 0.001;
}
