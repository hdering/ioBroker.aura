/**
 * Unit and value labels of a time switch's main target (#1073), so the switching
 * display says "21 °C" or "Komfort" instead of a bare number. Shared by the timer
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
                setMeta({
                    unit: typeof c.unit === 'string' && c.unit ? c.unit : undefined,
                    states: normalizeStates(c.states),
                });
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [primaryTarget, active]);
    return meta;
}
