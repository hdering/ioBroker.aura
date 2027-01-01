import { useEffect, useState } from 'react';
import { getObjectViewDirect, getStateDirect } from './useIoBroker';
import { NS } from '../utils/namespace';

const byLabel = (a: string, b: string) => a.localeCompare(b, 'de', { sensitivity: 'base' });

export interface KnownClient {
    clientId: string;
    name: string;
    /** Epoch ms, 0 = unknown. Only read with `withLastSeen`. */
    lastSeen: number;
}

/**
 * Known clients (id + display name) — for the device pickers of popup triggers, announcements
 * and trusted devices. `withLastSeen` also reads when each was last here and sorts by it.
 */
export function useClientList(withLastSeen = false): KnownClient[] {
    const [clients, setClients] = useState<KnownClient[]>([]);
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            const result = await getObjectViewDirect('channel', `${NS}.clients.`, `${NS}.clients.香`);
            // Only direct client channels: aura.0.clients.<clientId> → exactly 4 dot-segments
            const rows = result.rows.filter((r) => r.id.split('.').length === 4);
            const data = await Promise.all(
                rows.map(async (row) => {
                    const cId = row.id.split('.')[3];
                    const [nameState, seen] = await Promise.all([
                        getStateDirect(`${row.id}.info.name`),
                        withLastSeen ? getStateDirect(`${row.id}.info.lastSeen`) : null,
                    ]);
                    return {
                        clientId: cId,
                        name: nameState?.val ? String(nameState.val) : cId.slice(0, 8),
                        lastSeen: Number(seen?.val) || 0,
                    };
                }),
            );
            if (!cancelled) setClients(data.sort((a, b) => b.lastSeen - a.lastSeen || byLabel(a.name, b.name)));
        })();
        return () => {
            cancelled = true;
        };
    }, [withLastSeen]);
    return clients;
}
