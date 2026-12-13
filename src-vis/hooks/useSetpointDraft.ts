import { useEffect, useRef, useState } from 'react';
import { SETPOINT_HOLD_MS, SETPOINT_SEND_DELAY_MS, draftConfirmed, shownSetpoint } from '../utils/setpointDraft';

type Timer = ReturnType<typeof setTimeout>;

/**
 * Local draft of a setpoint (see utils/setpointDraft): `set` shows the value at once and
 * writes it after SETPOINT_SEND_DELAY_MS without a further `set`. The draft stays shown
 * until the datapoint reports it, at most SETPOINT_HOLD_MS after the write, so the display
 * does not fall back to the old setpoint while the device is still taking it over.
 */
export function useSetpointDraft(reported: number | null, write: (value: number) => void) {
    const [draft, setDraft] = useState<number | null>(null);
    const [sent, setSent] = useState(false);
    const draftRef = useRef<number | null>(null);
    const sendTimer = useRef<Timer | null>(null);
    const holdTimer = useRef<Timer | null>(null);
    const writeRef = useRef(write);
    writeRef.current = write;

    const stopTimers = () => {
        if (sendTimer.current) clearTimeout(sendTimer.current);
        if (holdTimer.current) clearTimeout(holdTimer.current);
        sendTimer.current = null;
        holdTimer.current = null;
    };

    const cancel = () => {
        stopTimers();
        draftRef.current = null;
        setDraft(null);
        setSent(false);
    };

    const commit = () => {
        sendTimer.current = null;
        const value = draftRef.current;
        if (value === null) return;
        setSent(true);
        holdTimer.current = setTimeout(cancel, SETPOINT_HOLD_MS);
        writeRef.current(value);
    };

    const set = (value: number) => {
        stopTimers();
        draftRef.current = value;
        setDraft(value);
        setSent(false);
        sendTimer.current = setTimeout(commit, SETPOINT_SEND_DELAY_MS);
    };

    useEffect(() => {
        if (draftConfirmed(draft, reported, sent)) cancel();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [draft, reported, sent]);

    // Closing a popup right after a tap must not swallow the change: write what is pending.
    useEffect(
        () => () => {
            const pending = sendTimer.current !== null ? draftRef.current : null;
            stopTimers();
            if (pending !== null) writeRef.current(pending);
        },
        [],
    );

    return { value: shownSetpoint(draft, reported), set, cancel };
}
