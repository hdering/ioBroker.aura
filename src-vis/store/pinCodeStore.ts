import { create } from 'zustand';
import { adminToken } from './authStore';
import { clientIdent } from './connectionStore';
import {
    deviceRename,
    deviceRevoke,
    deviceTrust,
    vaultCodeDelete,
    vaultCodeSave,
    vaultCodes,
    type PinCodeMeta,
    type PinCodeSaveResult,
    type PinExempt,
    type TrustedDevice,
} from '../utils/pinApi';

/**
 * The named PINs („Kinder“, „Gäste“) the admin assigns to sections and tabs.
 *
 * RAM only, like mcpReleaseStore: the PINs live in the server-side vault and are
 * read with the admin token. Only the id ends up in the dashboard config
 * (`pinCode` on a section/tab) — the name and the digit count stay here.
 */
interface PinCodeState {
    codes: Record<string, PinCodeMeta>;
    /** Trusted devices (#1100), and which of them this browser is. */
    devices: Record<string, TrustedDevice>;
    thisDevice: string | null;
    /** false until the first successful read (or when the security API is not there). */
    loaded: boolean;
    load: () => Promise<void>;
    save: (body: { id?: string; name?: string; pin?: string; exempt?: PinExempt }) => Promise<PinCodeSaveResult>;
    remove: (id: string) => Promise<'ok' | 'inUse' | 'error'>;
    /** Trust this browser, or the connected device `client`. Returns the device id. */
    trustDevice: (name: string, client?: string) => Promise<string | null>;
    renameDevice: (id: string, name: string) => Promise<boolean>;
    revokeDevice: (id: string) => Promise<boolean>;
}

export const usePinCodeStore = create<PinCodeState>()((set, get) => ({
    codes: {},
    devices: {},
    thisDevice: null,
    loaded: false,
    load: async () => {
        const token = adminToken();
        if (!token) return;
        const res = await vaultCodes(token);
        // Which view uses which PIN comes from the editor's own layouts — they
        // also hold assignments that are not saved yet.
        if (res) set({ codes: res.codes, devices: res.devices, thisDevice: res.thisDevice, loaded: true });
    },
    save: async (body) => {
        const token = adminToken();
        if (!token) return { ok: false, reason: 'expired' };
        const res = await vaultCodeSave(token, body);
        if (res.ok) set({ codes: { ...get().codes, [res.id]: { name: res.name, len: res.len, exempt: res.exempt } } });
        return res;
    },
    remove: async (id) => {
        const token = adminToken();
        if (!token) return 'error';
        const res = await vaultCodeDelete(token, id);
        if (res === 'ok') {
            const codes = { ...get().codes };
            delete codes[id];
            set({ codes });
        }
        return res;
    },
    // The list is read again after each: a revoked device also leaves the PINs' lists.
    trustDevice: async (name, client) => {
        const token = adminToken();
        const id = token ? await deviceTrust(token, name, clientIdent(), client) : null;
        if (id) await get().load();
        return id;
    },
    renameDevice: async (id, name) => {
        const token = adminToken();
        const ok = !!token && (await deviceRename(token, id, name));
        if (ok) await get().load();
        return ok;
    },
    revokeDevice: async (id) => {
        const token = adminToken();
        const ok = !!token && (await deviceRevoke(token, id));
        if (ok) await get().load();
        return ok;
    },
}));

/** Named PINs sorted by name, for selects and lists. */
export function sortedCodes(codes: Record<string, PinCodeMeta>): [string, PinCodeMeta][] {
    return Object.entries(codes).sort(([, a], [, b]) => a.name.localeCompare(b.name));
}
