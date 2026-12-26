import { useEffect } from 'react';
import { getStateDirect, setViewerReadOnly, subscribeStateDirect } from './useIoBroker';
import { NS } from '../utils/namespace';
import { accessContent, accessMe } from '../utils/pinApi';
import { installAccessContent, useAccessStore } from '../store/accessStore';
import { clientIdent } from '../store/connectionStore';
import { refreshUnlockedContent } from './useUnlockedContentRefresh';

/**
 * The frontend's viewer (#1091): who it is for the adapter, what it may see,
 * whether it may switch.
 *
 * Read once the socket is up, again on every vault change (info.vaultRevision —
 * a view got or lost its rule, the content changed, the settings moved) and every
 * five minutes, for a group membership changed in ioBroker. The answer is the
 * adapter's: behind the web extension with a login it knows the user, on the own
 * port nobody, and then only views without a rule show.
 */
async function refresh(): Promise<void> {
    const me = await accessMe(clientIdent());
    const store = useAccessStore.getState();
    const lost = (store.me?.exempt ?? []).some((c) => !me?.exempt.includes(c));
    store.setMe(me);
    // No longer exempt from a PIN (#1100): what the exemption opened closes again.
    if (me && lost) refreshUnlockedContent();
    setViewerReadOnly(!!me?.readOnly, () => useAccessStore.getState().noteBlocked());
    if (!me) return; // no API behind this page (dev server, old adapter)
    const entries = await accessContent();
    if (!entries) return; // network hiccup: keep what is shown
    if (JSON.stringify(entries) !== JSON.stringify(useAccessStore.getState().entries)) {
        useAccessStore.getState().setEntries(entries);
    }
}

let running: Promise<void> | null = null;
let again = false;

function scheduleRefresh(): void {
    if (running) {
        again = true;
        return;
    }
    running = refresh()
        .catch(() => {})
        .finally(() => {
            running = null;
            if (!useAccessStore.getState().contentLoaded) useAccessStore.setState({ contentLoaded: true });
            if (again) {
                again = false;
                scheduleRefresh();
            }
        });
}

export function useAccessViewer(connected: boolean): void {
    useEffect(() => {
        installAccessContent();
    }, []);
    useEffect(() => {
        if (!connected) return;
        scheduleRefresh();
        const id = `${NS}.info.vaultRevision`;
        let seen: unknown;
        const onStamp = (val: unknown) => {
            if (val === undefined || val === null) return;
            const changed = seen !== undefined && val !== seen;
            seen = val;
            if (changed) scheduleRefresh();
        };
        const unsub = subscribeStateDirect(id, (state) => onStamp(state?.val));
        void getStateDirect(id).then((st) => onStamp(st?.val));
        const timer = globalThis.setInterval(scheduleRefresh, 5 * 60_000);
        return () => {
            unsub();
            clearInterval(timer);
        };
    }, [connected]);
}
