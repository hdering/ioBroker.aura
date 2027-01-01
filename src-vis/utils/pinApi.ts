import { auraUrl } from './basePath';

/**
 * Client for Aura's server-side security API (main.js → lib/security/apiHandler).
 *
 * Everything secret — the admin password, a section/tab PIN — is verified on the
 * adapter host, not here: these calls send the plaintext once over the (same-
 * origin) connection and get back a signed token or the unlocked content. The
 * frontend never holds a PIN or a password hash. Served on the Aura origin, so
 * plain relative URLs; in the vite dev server (which is not the adapter) these
 * 404 and the UI degrades to "not configured" / "unlock failed".
 */

const API_BASE = auraUrl('/api/aura');

/**
 * Stand-in for "the session the HttpOnly cookie carries" (#997): after a reload
 * the frontend has no token any more — it is deliberately not kept in
 * localStorage, which behind the web extension every page of the web adapter can
 * read — and the server's session cookie authenticates instead. Callers pass it
 * like a token; `request` then sends no token header.
 */
export const COOKIE_SESSION = '@cookie';

export interface UnlockResult {
    content: unknown;
    pinRelock: 'leave' | 'session';
    unlockToken: string;
}

/**
 * The fields the security API answers with, across all routes. Each route fills
 * its own subset; the callers check what they read, since the body may come from
 * an older adapter.
 */
interface ApiJson {
    configured?: boolean;
    ok?: boolean;
    error?: string;
    token?: string;
    exp?: unknown;
    retryAfter?: number;
    sections?: Record<string, VaultSectionMeta>;
    removed?: boolean;
    scope?: string;
    content?: unknown;
    pinRelock?: UnlockResult['pinRelock'];
    unlockToken?: string;
    id?: string;
    name?: string;
    len?: number;
    codes?: Record<string, PinCodeMeta>;
    views?: Record<string, string>;
    // Visibility per ioBroker user (#1091)
    access?: Record<string, { scope: string; node: unknown }>;
    entries?: Record<string, unknown>;
    user?: string | null;
    groups?: string[];
    all?: boolean;
    readOnly?: boolean;
    startLayout?: string | null;
    principals?: AccessPrincipals;
    settings?: AccessSettings;
    rules?: Record<string, { users: string[]; groups: string[] } | null>;
    mode?: string;
    showLocked?: boolean;
    web?: { instance?: string | null; found?: boolean; auth?: boolean; port?: number; secure?: boolean } | null;
    passwordLogin?: boolean;
    iobrokerLogin?: boolean;
    iobrokerUser?: string | null;
    iobrokerAdmin?: boolean;
    login?: { user: string | null; admin: boolean };
    // Exemptions from a named PIN (#1100): the ids for this viewer, or one PIN's list
    exempt?: string[] | PinExempt;
    devices?: Record<string, TrustedDevice>;
    thisDevice?: string | null;
}

/** Which protection runs (#1091): admin PIN + view PINs, the ioBroker login, or both. */
export type AccessMode = 'pin' | 'iobroker' | 'both';

const asMode = (m: unknown): AccessMode => (m === 'iobroker' || m === 'both' ? m : 'pin');

async function request(
    method: string,
    route: string,
    opts: { body?: unknown; token?: string; client?: string } = {},
): Promise<{ status: number; json: ApiJson | null }> {
    // X-Aura-Request: the server accepts its session cookie only with this
    // header — a foreign page cannot add it without a CORS preflight.
    const headers: Record<string, string> = { 'X-Aura-Request': '1' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.client) headers['X-Aura-Client'] = opts.client;
    // The token travels in a header of its own, never in `Authorization`: behind
    // the web extension with authentication on, the web adapter owns that header
    // (Basic credentials, its OAuth/OIDC tokens) and rejects a Bearer token it did
    // not issue with 401 before the request reaches Aura (#1082).
    if (opts.token && opts.token !== COOKIE_SESSION) headers['X-Aura-Token'] = opts.token;
    try {
        const res = await fetch(`${API_BASE}/${route}`, {
            method,
            headers,
            body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        });
        let json: ApiJson | null = null;
        // Only a body that claims to be JSON is an answer from the API. The vite
        // dev server serves index.html for unknown paths — with status 200 — so a
        // status code alone says nothing about who answered (#632 follow-up).
        if ((res.headers.get('content-type') ?? '').includes('json')) {
            try {
                json = await res.json();
            } catch {
                /* empty or broken body */
            }
        }
        return { status: res.status, json };
    } catch {
        // Network error (e.g. dev server without the adapter behind it).
        return { status: 0, json: null };
    }
}

export interface AdminStatus {
    configured: boolean;
    available: boolean;
    mode: AccessMode;
    /** The admin PIN is accepted in this mode. */
    passwordLogin: boolean;
    /** The ioBroker login opens the backend in this mode. */
    iobrokerLogin: boolean;
    /** Who this page is logged in as in ioBroker, and whether that is an administrator. */
    iobrokerUser: string | null;
    iobrokerAdmin: boolean;
}

export async function adminStatus(): Promise<AdminStatus> {
    const { json } = await request('GET', 'admin/status');
    // Anything that is not this endpoint's own answer means the security API is
    // not behind this origin: a network error, a 404, the dev server's index.html
    // or a proxy error page. Trusting the status code offered a first-run setup
    // over a live vault, and every attempt then failed as „wrong PIN“ (#632).
    if (!json || typeof json.configured !== 'boolean')
        return {
            configured: false,
            available: false,
            mode: 'pin',
            passwordLogin: true,
            iobrokerLogin: false,
            iobrokerUser: null,
            iobrokerAdmin: false,
        };
    const mode = asMode(json.mode);
    return {
        configured: json.configured,
        available: true,
        mode,
        // An adapter from before the modes answers without them: the PIN as ever.
        passwordLogin: json.passwordLogin !== false,
        iobrokerLogin: json.iobrokerLogin === true,
        iobrokerUser: typeof json.iobrokerUser === 'string' ? json.iobrokerUser : null,
        iobrokerAdmin: json.iobrokerAdmin === true,
    };
}

export interface AdminSession {
    token: string;
    /** Epoch ms the server stops honouring this token, if it told us. */
    exp: number | null;
}

const session = (token: string, exp: unknown): AdminSession => ({
    token,
    exp: typeof exp === 'number' ? exp : null,
});

export type AdminAuthResult =
    | { ok: true; session: AdminSession }
    | { ok: false; reason: 'wrong' | 'tooShort' | 'exists' | 'locked' | 'unavailable'; retryAfter?: number };

/** First run: set the password. 409 = somebody already did — then log in. */
export async function adminSetup(password: string): Promise<AdminAuthResult> {
    const { status, json } = await request('POST', 'admin/setup', { body: { password } });
    if (status === 200 && json?.token) return { ok: true, session: session(json.token, json.exp) };
    if (status === 409) return { ok: false, reason: 'exists' };
    if (status === 400) return { ok: false, reason: 'tooShort' };
    return { ok: false, reason: 'unavailable' };
}

/** The backend through the ioBroker login of this page (#1091): members of the group administrator. */
export async function adminLoginIobroker(): Promise<AdminAuthResult> {
    const { status, json } = await request('POST', 'admin/login-iobroker');
    if (status === 200 && json?.token) return { ok: true, session: session(json.token, json.exp) };
    if (status === 401 || status === 403) return { ok: false, reason: 'wrong' };
    return { ok: false, reason: 'unavailable' };
}

export async function adminLogin(password: string): Promise<AdminAuthResult> {
    const { status, json } = await request('POST', 'admin/login', { body: { password } });
    if (status === 200 && json?.token) return { ok: true, session: session(json.token, json.exp) };
    if (status === 401) return { ok: false, reason: 'wrong' };
    // The server backs off after five wrong tries; „wrong PIN“ for a lockout sent
    // people typing the right code in circles.
    if (status === 429) return { ok: false, reason: 'locked', retryAfter: Number(json?.retryAfter) || undefined };
    return { ok: false, reason: 'unavailable' };
}

/**
 * Is the admin token we kept still one the server accepts?
 *
 * `'unavailable'` is deliberately distinct from `'expired'`: a network hiccup or an
 * adapter restart must not throw an admin out of the editor, only a real 401 does.
 */
export async function adminSession(token: string): Promise<'ok' | 'expired' | 'unavailable'> {
    const { status } = await request('GET', 'admin/session', { token });
    if (status === 200) return 'ok';
    if (status === 401) return 'expired';
    return 'unavailable';
}

/** End the session server-side too: the HttpOnly cookie is out of the frontend's reach. */
export async function adminLogout(): Promise<void> {
    await request('POST', 'admin/logout');
}

export type AdminChangeResult =
    | { ok: true; session: AdminSession | null }
    | { ok: false; reason: 'expired' | 'tooShort' | 'unavailable' | 'error' };

/**
 * Change the admin password. The reason matters: every failure used to surface as
 * „wrong PIN“ although the form never asks for the old one (#632) — an expired
 * session was the usual cause and the least guessable message.
 */
export async function adminChange(token: string, newPassword: string): Promise<AdminChangeResult> {
    const { status, json } = await request('POST', 'admin/change', { body: { newPassword }, token });
    if (status === 200) return { ok: true, session: json?.token ? session(json.token, json.exp) : null };
    if (status === 401) return { ok: false, reason: 'expired' };
    if (status === 400) return { ok: false, reason: 'tooShort' };
    // 0 = network error, 404 = no adapter behind this origin.
    if (status === 0 || status === 404) return { ok: false, reason: 'unavailable' };
    return { ok: false, reason: 'error' };
}

export interface VaultSectionMeta {
    scope: 'section' | 'tab' | 'widget';
    name: string;
    pinRelock: 'leave' | 'session';
    /** Released for the MCP server to read and write this view's content. */
    mcpWrite?: boolean;
    /** The named PIN this view uses. */
    code?: string;
    /**
     * The redacted view itself — a section's tabs, a tab's widgets. Opaque on
     * purpose: this layer only carries the payload from the adapter to
     * dashboardStore.mergeProtectedContent, which is where the shape is known and
     * narrowed per `scope`. Typing it here would duplicate that knowledge in the
     * transport, and `any` would let a wrong shape through both.
     */
    content: unknown;
}

export async function vaultRead(token: string): Promise<Record<string, VaultSectionMeta> | null> {
    const full = await vaultReadAll(token);
    return full ? full.sections : null;
}

/**
 * The vault for the editor: PIN views and the restricted views (#1091), whose
 * stubs the editor fills from `access` (accessStore) before the PIN content.
 */
export async function vaultReadAll(token: string): Promise<{
    sections: Record<string, VaultSectionMeta>;
    access: Record<string, { scope: string; node: unknown }>;
} | null> {
    const { status, json } = await request('GET', 'vault', { token });
    return status === 200 && json?.sections ? { sections: json.sections, access: json.access ?? {} } : null;
}

// ── Visibility per ioBroker user (#1091) ─────────────────────────────────────

/** Who this browser is for Aura: the ioBroker user web's login names, else nobody. */
export interface AccessMe {
    user: string | null;
    groups: string[];
    /** Aura admin session or ioBroker administrator: sees everything. */
    all: boolean;
    readOnly: boolean;
    /** Layout id (or slug) to start on when the URL names none. */
    startLayout: string | null;
    /** Which protection runs; `pin` from an adapter that does not know the modes. */
    mode: AccessMode;
    /** Named PINs this device or user is not asked for (#1100). */
    exempt: string[];
}

export interface AccessPrincipals {
    users: { id: string; name: string; enabled: boolean }[];
    groups: { id: string; name: string; members: string[]; stateWrite: boolean }[];
}

/** Per-user settings, keys `user:<name>` / `group:<id>`. */
export type AccessSettings = Record<string, { startLayout?: string; readOnly?: boolean }>;

/** null: the API is not there (dev server, old adapter) — then nothing is restricted for this page either. */
export async function accessMe(client?: string): Promise<AccessMe | null> {
    const { status, json } = await request('GET', 'access/me', { client });
    if (status !== 200 || !json || !Array.isArray(json.groups)) return null;
    return {
        user: json.user ?? null,
        groups: json.groups,
        all: json.all === true,
        readOnly: json.readOnly === true,
        startLayout: typeof json.startLayout === 'string' && json.startLayout ? json.startLayout : null,
        mode: asMode(json.mode),
        exempt: Array.isArray(json.exempt) ? json.exempt : [],
    };
}

/** The restricted views this viewer may see, `{ [key]: node }`; null on failure. */
export async function accessContent(): Promise<Record<string, unknown> | null> {
    const { status, json } = await request('GET', 'access/content');
    return status === 200 && json?.entries && typeof json.entries === 'object' ? json.entries : null;
}

export async function accessAdminRead(token: string): Promise<{
    principals: AccessPrincipals;
    settings: AccessSettings;
    mode: AccessMode;
    /** Restricted views drawn with a padlock instead of left out. */
    showLocked: boolean;
    /** The ioBroker login of this page: "ioBroker users only" needs an administrator. */
    login: { user: string | null; admin: boolean };
    /** The web instance of /aura/ and whether it asks for a login; null when unknown. */
    web: WebLogin | null;
} | null> {
    const { status, json } = await request('GET', 'access/admin', { token });
    if (status !== 200 || !json?.principals) return null;
    return {
        principals: json.principals,
        settings: json.settings ?? {},
        mode: asMode(json.mode),
        showLocked: json.showLocked === true,
        login: { user: json.login?.user ?? null, admin: json.login?.admin === true },
        web: json.web
            ? {
                  instance: json.web.instance ?? null,
                  found: json.web.found === true,
                  auth: json.web.auth === true,
                  port: typeof json.web.port === 'number' ? json.web.port : undefined,
                  secure: json.web.secure === true,
              }
            : null,
    };
}

export interface WebLogin {
    /** e.g. `web.0`; null when none is set. */
    instance: string | null;
    found: boolean;
    auth: boolean;
    /** Where the web instance serves /aura/, when it exists. */
    port?: number;
    secure?: boolean;
}

export type AccessModeOutcome =
    | { ok: true; mode: AccessMode; session: AdminSession | null }
    | { ok: false; reason: 'login' | 'expired' | 'error' };

/** Switch the protection mode; "ioBroker users only" hands back a session of the login. */
export async function accessModeSave(token: string, mode: AccessMode): Promise<AccessModeOutcome> {
    const { status, json } = await request('POST', 'access/mode', { body: { mode }, token });
    if (status === 200)
        return { ok: true, mode: asMode(json?.mode), session: json?.token ? session(json.token, json.exp) : null };
    if (status === 409) return { ok: false, reason: 'login' };
    if (status === 401) return { ok: false, reason: 'expired' };
    return { ok: false, reason: 'error' };
}

/** Draw what a viewer may not see with a padlock; the stored value, or null on failure. */
export async function accessShowLockedSave(token: string, value: boolean): Promise<boolean | null> {
    const { status, json } = await request('POST', 'access/show-locked', { body: { value }, token });
    return status === 200 ? json?.showLocked === true : null;
}

export async function accessSettingsSave(token: string, settings: AccessSettings): Promise<AccessSettings | null> {
    const { status, json } = await request('POST', 'access/settings', { body: { settings }, token });
    return status === 200 ? (json?.settings ?? {}) : null;
}

/**
 * Grant or revoke „editable via MCP“ for one protected view.
 *
 * Admin token, never a PIN: the point of the switch is that the AI server gets
 * access without the code ever being typed into a chat. Stored in the vault, so a
 * socket client cannot grant itself a release by writing the config state.
 *
 * `unknown` is its own outcome, not a failure: the vault only learns about a view
 * when the adapter redacts the saved config, so a PIN that was just typed has no
 * entry yet. The editor then parks the release and applies it after the save
 * (see mcpReleaseStore.pending) instead of showing an error.
 */
export type McpReleaseOutcome = 'ok' | 'unknown' | 'error';

export async function vaultSetMcp(token: string, key: string, enabled: boolean): Promise<McpReleaseOutcome> {
    const { status } = await request('POST', 'vault/mcp', { body: { key, enabled }, token });
    if (status === 200) return 'ok';
    return status === 404 ? 'unknown' : 'error';
}

export interface VaultRemoveResult {
    /** false when the vault did not know the key — nothing was protected. */
    removed: boolean;
    scope: 'section' | 'tab';
    /** The payload the adapter wrote back into the config, for the editor to mirror. */
    content?: unknown;
}

/**
 * Remove the PIN of one view: the adapter puts the content back into
 * `config.dashboard` and forgets the vault entry, in one step.
 *
 * Both halves belong together — the vault holds the only copy of the content
 * besides the stub's place in the state, so a client that just dropped the entry
 * would need a save to land the content and a discarded edit in between would
 * take it with it. The payload comes back so the editor can mirror the same
 * result without waiting for the state. `null` = the call failed; nothing changed.
 */
export async function vaultRemove(token: string, key: string): Promise<VaultRemoveResult | null> {
    const { status, json } = await request('POST', 'vault/remove', { body: { key }, token });
    if (status !== 200) return null;
    return {
        removed: json?.removed === true,
        scope: json?.scope === 'section' ? 'section' : 'tab',
        content: json?.content,
    };
}

/** A named PIN as the admin sees it: never the code, only its digit count. */
export interface PinCodeMeta {
    name: string;
    len?: number;
    exempt?: PinExempt;
}

/** Who is not asked for a named PIN (#1100): ioBroker logins and trusted devices. */
export interface PinExempt {
    users?: string[];
    groups?: string[];
    devices?: string[];
}

/** A browser that proves itself with a cookie of its own (#1100). */
export interface TrustedDevice {
    name: string;
    /** Epoch ms; `lastSeen` is kept to the day. */
    created?: number;
    lastSeen?: number;
    /** The connected device (`clients.<id>`) it is, when known. */
    client?: string;
    /** Picked from the connected devices: still to come by, or never did in time. */
    pending?: 'waiting' | 'expired';
}

export interface PinCodeList {
    codes: Record<string, PinCodeMeta>;
    /** Vault key of each stored view → the named PIN it uses. */
    views: Record<string, string>;
    devices: Record<string, TrustedDevice>;
    /** The entry of `devices` this very browser is, if any. */
    thisDevice: string | null;
}

/** The named PINs of the „Zugriffsschutz“ overview. `null` = the call failed. */
export async function vaultCodes(token: string): Promise<PinCodeList | null> {
    const { status, json } = await request('GET', 'vault/codes', { token });
    if (status !== 200 || !json?.codes) return null;
    return {
        codes: json.codes,
        views: json.views ?? {},
        devices: json.devices ?? {},
        thisDevice: json.thisDevice ?? null,
    };
}

export type PinCodeSaveResult =
    | { ok: true; id: string; name: string; len?: number; exempt?: PinExempt }
    | { ok: false; reason: 'tooShort' | 'expired' | 'error' };

/**
 * Create a named PIN (no `id`), or rename / re-key one. A new code reaches every
 * view that uses the PIN at once — the adapter rewrites their hashes, no save needed.
 */
export async function vaultCodeSave(
    token: string,
    body: { id?: string; name?: string; pin?: string; exempt?: PinExempt },
): Promise<PinCodeSaveResult> {
    const { status, json } = await request('POST', 'vault/codes', { body, token });
    if (status === 200 && json?.id) {
        const exempt = json.exempt && !Array.isArray(json.exempt) ? json.exempt : undefined;
        return { ok: true, id: json.id, name: json.name ?? '', len: json.len, exempt };
    }
    if (status === 400) return { ok: false, reason: 'tooShort' };
    if (status === 401) return { ok: false, reason: 'expired' };
    return { ok: false, reason: 'error' };
}

/** Delete an unused named PIN. `inUse` = a stored view still points at it. */
export async function vaultCodeDelete(token: string, id: string): Promise<'ok' | 'inUse' | 'error'> {
    const { status } = await request('POST', 'vault/codes/delete', { body: { id }, token });
    if (status === 200) return 'ok';
    return status === 409 ? 'inUse' : 'error';
}

/** Trust this browser (#1100): the adapter answers with a cookie only it holds. */
/**
 * Trust this browser (`own` says which connected device it is), or with `client`
 * another connected device. Returns the id of the trusted device, null on failure.
 */
export async function deviceTrust(token: string, name: string, own: string, client?: string): Promise<string | null> {
    const { status, json } = await request('POST', 'device/trust', { body: { name, client }, token, client: own });
    return status === 200 && typeof json?.id === 'string' ? json.id : null;
}

export async function deviceRename(token: string, id: string, name: string): Promise<boolean> {
    return (await request('POST', 'device/rename', { body: { id, name }, token })).status === 200;
}

/** Forget a device: from now on every PIN asks it again. */
export async function deviceRevoke(token: string, id: string): Promise<boolean> {
    return (await request('POST', 'device/revoke', { body: { id }, token })).status === 200;
}

export type ContentOutcome =
    | { ok: true; content: unknown; pinRelock: UnlockResult['pinRelock'] }
    /** `denied` = the grant no longer holds (PIN changed, expired); `gone` = the view is no longer protected. */
    | { ok: false; reason: 'denied' | 'gone' | 'error' };

/**
 * The current content of a view this viewer already unlocked — re-read when the
 * vault changes (MCP, another editor), so the open view follows without a reload.
 */
export async function pinContent(key: string, unlockToken: string): Promise<ContentOutcome> {
    const { status, json } = await request('POST', 'pin/content', { body: { key }, token: unlockToken });
    if (status === 200 && json)
        return { ok: true, content: json.content, pinRelock: json.pinRelock === 'session' ? 'session' : 'leave' };
    if (status === 401) return { ok: false, reason: 'denied' };
    if (status === 404 && json) return { ok: false, reason: 'gone' };
    return { ok: false, reason: 'error' };
}

export type UnlockOutcome =
    | { ok: true; result: UnlockResult }
    | { ok: false; reason: 'wrong' | 'ratelimited' | 'error'; retryAfter?: number };

export async function pinUnlock(key: string, pin: string): Promise<UnlockOutcome> {
    const { status, json } = await request('POST', 'pin/unlock', { body: { key, pin } });
    if (status === 200 && json)
        return {
            ok: true,
            result: {
                content: json.content,
                pinRelock: json.pinRelock ?? 'leave',
                unlockToken: json.unlockToken ?? '',
            },
        };
    if (status === 429) return { ok: false, reason: 'ratelimited', retryAfter: json?.retryAfter };
    if (status === 401) return { ok: false, reason: 'wrong' };
    return { ok: false, reason: 'error' };
}

/** Open a PIN view without its PIN: "ioBroker users only" (#1091), or a viewer exempt from it (#1100). */
export async function pinOpen(key: string): Promise<UnlockOutcome> {
    const { status, json } = await request('POST', 'pin/open', { body: { key } });
    if (status === 200 && json)
        return {
            ok: true,
            result: {
                content: json.content,
                pinRelock: json.pinRelock ?? 'leave',
                unlockToken: json.unlockToken ?? '',
            },
        };
    return { ok: false, reason: 'error' };
}

/**
 * Digit count of every named PIN, by id — public, no code and no name. Drives the
 * keypad of a PIN-guarded widget control (auto-submit at the last digit). `null`
 * when the security API is not reachable (vite dev server without adapter).
 */
export async function pinCodeLengths(): Promise<Record<string, number> | null> {
    const { status, json } = await request('GET', 'pin/codes');
    if (status !== 200 || !json?.codes) return null;
    const out: Record<string, number> = {};
    for (const [id, c] of Object.entries(json.codes)) if (typeof c?.len === 'number') out[id] = c.len;
    return out;
}

export type PinVerifyOutcome =
    | { ok: true }
    | { ok: false; reason: 'wrong' | 'ratelimited' | 'unknown' | 'error'; retryAfter?: number };

/**
 * Check a code against a named PIN of the vault (#1037: alarm widget with
 * `pinCheck: 'aura'`). Only says yes or no — it unlocks nothing; the widget writes
 * its command afterwards. Rate-limited per PIN like the view unlock.
 */
export async function pinVerify(code: string, pin: string): Promise<PinVerifyOutcome> {
    const { status, json } = await request('POST', 'pin/verify', { body: { code, pin } });
    if (status === 200 && json?.ok === true) return { ok: true };
    if (status === 429) return { ok: false, reason: 'ratelimited', retryAfter: json?.retryAfter };
    if (status === 401) return { ok: false, reason: 'wrong' };
    if (status === 404 && json?.error === 'unknown code') return { ok: false, reason: 'unknown' };
    return { ok: false, reason: 'error' };
}
