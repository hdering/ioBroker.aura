/**
 * The user's own icons (#1064) — uploaded into this instance's `aura.0.icons`
 * storage and offered by the adapter as icon set `aura` (`iob:aura/<path>`).
 *
 * Writes go through `sendTo <ns> customIcons` (lib/customIcons.js), which checks
 * name, type and size and refreshes the set listing; reads use the same
 * `/adapter-icons/…` routes as every installed icon adapter.
 */
import { sendToDirect } from '../hooks/useIoBroker';
import { NS } from './namespace';
import { auraUrl } from './basePath';

/** Set id of the own icons — mirrors CUSTOM_ICON_SET in lib/customIcons.js. */
export const CUSTOM_ICON_SET = 'aura';
/** Backup payload key holding the own icons as `{ <path>: <base64> }`. */
export const CUSTOM_ICONS_BACKUP_KEY = 'aura-custom-icons';
/** Same limit as the adapter's. */
export const CUSTOM_ICON_MAX_BYTES = 512 * 1024;
export const CUSTOM_ICON_ACCEPT = '.svg,.png,.gif,.webp,image/svg+xml,image/png,image/gif,image/webp';

const EXT_RE = /\.(svg|png|gif|webp)$/i;
const SEGMENT_RE = /^[A-Za-z0-9äöüÄÖÜß _().+-]+$/;

export type CustomIconError = 'exists' | 'too large' | 'not an image' | 'invalid path' | 'no data' | 'failed';

export interface CustomIconResult {
    ok: boolean;
    path?: string;
    error?: CustomIconError;
}

/** A file or folder name the adapter accepts: unsafe characters become `-`. */
export function cleanIconSegment(name: string): string {
    return name
        .trim()
        .replace(/[^A-Za-z0-9äöüÄÖÜß _().+-]/g, '-')
        .replace(/^\.+/, '')
        .slice(0, 120);
}

/** `folder/file.svg` of an upload — folder optional, file name cleaned. */
export function customIconPath(folder: string, fileName: string): string | null {
    const file = cleanIconSegment(fileName);
    if (!EXT_RE.test(file)) return null;
    const dir = folder
        .split('/')
        .map(cleanIconSegment)
        .filter((s) => s && SEGMENT_RE.test(s))
        .slice(0, 2)
        .join('/');
    return dir ? `${dir}/${file}` : file;
}

function toBase64(buf: ArrayBuffer): string {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
}

async function ask(message: Record<string, unknown>): Promise<CustomIconResult> {
    const r = await sendToDirect<CustomIconResult>(NS, 'customIcons', message, 30000);
    if (r && typeof r === 'object' && 'ok' in r) return r as CustomIconResult;
    return { ok: false, error: 'failed' };
}

export async function uploadCustomIcon(path: string, file: Blob, overwrite = false): Promise<CustomIconResult> {
    if (file.size > CUSTOM_ICON_MAX_BYTES) return { ok: false, error: 'too large' };
    return ask({ action: 'put', path, data: toBase64(await file.arrayBuffer()), overwrite });
}

export function deleteCustomIcon(path: string): Promise<CustomIconResult> {
    return ask({ action: 'delete', path });
}

/** Every own icon as `{ path: base64 }` — for the backup file. Empty when there are none. */
export async function exportCustomIcons(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    let files: string[] = [];
    try {
        const r = await fetch(auraUrl(`/adapter-icons/list?set=${CUSTOM_ICON_SET}`), { cache: 'no-store' });
        const d = r.ok ? ((await r.json()) as { icons?: string[] }) : null;
        files = Array.isArray(d?.icons) ? d.icons : [];
    } catch {
        return out;
    }
    for (const f of files) {
        try {
            const url = auraUrl(
                `/adapter-icons/file/${CUSTOM_ICON_SET}/${f.split('/').map(encodeURIComponent).join('/')}`,
            );
            const r = await fetch(url, { cache: 'no-store' });
            if (r.ok) out[f] = toBase64(await r.arrayBuffer());
        } catch {
            /* one unreadable icon does not stop the backup */
        }
    }
    return out;
}

/** Put the icons of a backup file back (existing files of the same name are replaced). */
export async function importCustomIcons(icons: unknown): Promise<{ written: number; failed: number }> {
    let written = 0;
    let failed = 0;
    if (!icons || typeof icons !== 'object') return { written, failed };
    for (const [path, data] of Object.entries(icons as Record<string, unknown>)) {
        if (typeof data !== 'string') continue;
        const r = await ask({ action: 'put', path, data, overwrite: true });
        if (r.ok) written++;
        else failed++;
    }
    return { written, failed };
}

/** How often the stored configuration names an icon file — before it is deleted. */
export function countCustomIconUses(path: string): number {
    const needle = `iob:${CUSTOM_ICON_SET}/${path}`;
    let n = 0;
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith('aura-')) continue;
            const raw = localStorage.getItem(key) ?? '';
            let at = raw.indexOf(needle);
            while (at >= 0) {
                const next = raw[at + needle.length];
                // `…/a.svg` must not count `…/a.svg2.svg`; a flag or the closing quote may follow
                if (next === '"' || next === '\\' || next === '#' || next === undefined) n++;
                at = raw.indexOf(needle, at + needle.length);
            }
        }
    } catch {
        /* no storage */
    }
    return n;
}
