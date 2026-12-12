/**
 * localStorage belongs to the origin (host:port), not to the ioBroker behind it.
 * A fresh ioBroker or a re-created Aura instance on the same address used to show
 * the dashboard of the old installation: the config load leaves keys ioBroker holds
 * nothing for untouched, and the admin then even pushed that copy into the empty
 * instance as its "initial setup" (#1099).
 *
 * The adapter writes a random `info.installId` once per instance. The browser keeps
 * the id it last saw; when ioBroker answers with a different one, the stored config
 * copy (and its unsaved-edit flags) belongs to another installation and is dropped.
 */
import { getStateChecked } from '../hooks/useIoBroker';
import { IOBROKER_STATE_MAP, clearDirtyFlag, isScreenshotMode } from '../store/persistManager';
import { NS } from './namespace';

const INSTALL_ID_KEY = 'aura-install-id';

/** Pure decision, exported for the test: what to do with the stored copy. */
export function installVerdict(stored: string | null, remote: unknown): 'keep' | 'adopt' | 'discard' {
    // No answer, or an adapter without the id: nothing to compare against.
    if (typeof remote !== 'string' || !remote) return 'keep';
    if (stored === remote) return 'keep';
    // A browser from before the id existed: its copy may well be this installation's
    // own (and carry unsaved edits) — take the id over, drop nothing.
    if (!stored) return 'adopt';
    return 'discard';
}

/**
 * Compare this browser's config copy with the connected installation. Resolves
 * true when the copy was foreign and the page is reloading — the persisted stores
 * hydrated from it at import time, so only a fresh boot shows the right state.
 */
export async function checkInstallation(): Promise<boolean> {
    if (isScreenshotMode()) return false;
    // Never let this check stand between the page and its config load.
    const read = await getStateChecked(`${NS}.info.installId`).catch(() => null);
    if (!read?.ok) return false;
    const { state } = read;
    let stored: string | null = null;
    try {
        stored = localStorage.getItem(INSTALL_ID_KEY);
    } catch {
        return false;
    }
    const remote = state?.val;
    const verdict = installVerdict(stored, remote);
    if (verdict === 'keep') return false;
    try {
        if (verdict === 'discard') {
            for (const key of Object.keys(IOBROKER_STATE_MAP)) {
                localStorage.removeItem(key);
                clearDirtyFlag(key);
            }
            console.warn('[installGuard] config copy belongs to another ioBroker installation — discarded (#1099)');
        }
        localStorage.setItem(INSTALL_ID_KEY, String(remote));
    } catch {
        return false;
    }
    if (verdict !== 'discard') return false;
    window.location.reload();
    return true;
}
