/**
 * Unit and value labels of a time switch's main target (#1073), so the switching
 * display says "21 °C" or "Komfort" instead of a bare number; type and range pick
 * the value input of the event popup (#1110). Shared by the timer
 * body and the folded header (#1075), which has no body to ask.
 */
import { useEffect, useState } from 'react';
import { getObjectDirect } from './useIoBroker';
import { normalizeStates } from '../utils/datapointEntry';
import type { TargetMeta } from '../utils/timerStatus';

/** `active` false (or no target) fetches nothing and returns undefined. */
export function useTimerTargetMeta(primaryTarget: string, active: boolean): TargetMeta | undefined {
    const [meta, setMeta] = useState<TargetMeta | undefined>(undefined);
    useEffect(() => {
        if (!primaryTarget || !active) {
            setMeta(undefined);
            return;
        }
        let alive = true;
        getObjectDirect(primaryTarget.split('#')[0])
            .then((obj) => {
                if (!alive) return;
                const c = (obj?.common ?? {}) as Record<string, unknown>;
                const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
                setMeta({
                    unit: typeof c.unit === 'string' && c.unit ? c.unit : undefined,
                    states: normalizeStates(c.states),
                    type: typeof c.type === 'string' ? c.type : undefined,
                    min: num(c.min),
                    max: num(c.max),
                    step: num(c.step),
                });
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [primaryTarget, active]);
    return meta;
}
