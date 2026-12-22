/**
 * Unit and value labels of a time switch's main target (#1073), so the switching
 * display says "21 °C" or "Komfort" instead of a bare number; type and range pick
 * the value input of the event popup (#1110). Shared by the timer
 * body and the folded header (#1075), which has no body to ask, and — for many
 * targets at once — the Schaltzentrale (#1122).
 */
import { useEffect, useState } from 'react';
import { getObjectDirect } from './useIoBroker';
import { normalizeStates } from '../utils/datapointEntry';
import type { TargetMeta } from '../utils/timerStatus';

/** The target's object → display meta. */
async function readTargetMeta(id: string): Promise<TargetMeta> {
    const obj = await getObjectDirect(id.split('#')[0]);
    const c = (obj?.common ?? {}) as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    return {
        unit: typeof c.unit === 'string' && c.unit ? c.unit : undefined,
        states: normalizeStates(c.states),
        type: typeof c.type === 'string' ? c.type : undefined,
        min: num(c.min),
        max: num(c.max),
        step: num(c.step),
    };
}

/** `active` false (or no target) fetches nothing and returns undefined. */
export function useTimerTargetMeta(primaryTarget: string, active: boolean): TargetMeta | undefined {
    const [meta, setMeta] = useState<TargetMeta | undefined>(undefined);
    useEffect(() => {
        if (!primaryTarget || !active) {
            setMeta(undefined);
            return;
        }
        let alive = true;
        readTargetMeta(primaryTarget)
            .then((m) => {
                if (alive) setMeta(m);
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [primaryTarget, active]);
    return meta;
}

/** Meta of several targets, keyed by id; ids still loading are missing from the map. */
export function useTimerTargetMetas(ids: string[]): Record<string, TargetMeta> {
    const [metas, setMetas] = useState<Record<string, TargetMeta>>({});
    const key = [...new Set(ids.filter(Boolean))].sort().join('\u0000');
    useEffect(() => {
        const list = key ? key.split('\u0000') : [];
        if (!list.length) return;
        let alive = true;
        for (const id of list) {
            readTargetMeta(id)
                .then((m) => {
                    if (alive) setMetas((prev) => ({ ...prev, [id]: m }));
                })
                .catch(() => {});
        }
        return () => {
            alive = false;
        };
    }, [key]);
    return metas;
}
