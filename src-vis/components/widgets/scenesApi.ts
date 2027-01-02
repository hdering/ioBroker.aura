/**
 * Shared by the Scenes widget and its edit-dialog section (#825): the sendTo calls to
 * the Aura backend (lib/scenes.js) and their types.
 */
import { sendToDirect } from '../../hooks/useIoBroker';
import { NS } from '../../utils/namespace';
import type { useT } from '../../i18n';

/** A datapoint as the backend describes it (sceneDevices). */
export interface SceneDevice {
    id: string;
    name: string;
    type: string;
    unit: string;
    min?: number;
    max?: number;
    step?: number;
    states?: Record<string, string>;
    /** current value */
    value?: unknown;
    /** why it cannot be a member (read-only, missing, …); null = fine */
    problem?: string | null;
}

export interface SceneInfo {
    id: string;
    name: string;
    own: boolean;
    enabled: boolean;
    memberCount: number;
    /** Icon picked for this scene (#1152), stored with the scene itself. */
    icon?: string;
    /** Writing false switches the scene off (#1152); missing from an older adapter = no. */
    canOff?: boolean;
    /** Own scenes only: members with their stored "on" and "off" value (off null = stays as it is). */
    members?: { id: string; value: unknown; offValue?: unknown }[];
}

export interface SceneStatus {
    ok: boolean;
    instance: string;
    installed: boolean;
    running: boolean;
}

/** What an editor asked the adapter to store — compared with its reply, see sceneSaveNotice. */
export interface SceneSaved {
    icon: string;
    canOff: boolean;
}

/**
 * Off value of a member nobody set yet: the opposite of an on/off value, null (= the device
 * stays as it is) for everything else — there is no opposite of 30 %.
 */
export const autoOffValue = (value: unknown): unknown => (typeof value === 'boolean' ? !value : null);

/** Off value as it is saved: the one set by hand, else the automatic one that follows the on value. */
export const effectiveOffValue = (m: { value: unknown; offValue?: unknown }): unknown =>
    m.offValue === undefined ? autoOffValue(m.value) : m.offValue;

/**
 * Stored off value → editor state. undefined = automatic. In a scene that cannot be switched
 * off yet, null only means "never set"; in one that can, it is the choice "stays as it is".
 */
export const initialOffValue = (scene: SceneInfo, stored: unknown): unknown =>
    scene.canOff ? (stored ?? null) : (stored ?? undefined);

/** '' and null both mean: the device stays as it is. */
export const isOffValueSet = (v: unknown): boolean => v !== null && v !== undefined && v !== '';

export type SceneReply = { ok?: boolean; error?: string; missing?: string[] } & Record<string, unknown>;

/** Every mounted scene list of this page: the widgets and the edit dialog's section. */
const changeListeners = new Set<() => void>();

/** Run `fn` after any scene was saved or deleted on this page, whichever editor did it. */
export function onScenesChanged(fn: () => void): () => void {
    changeListeners.add(fn);
    return () => void changeListeners.delete(fn);
}

/** sendTo to this page's aura instance, normalised to { ok, error } — timeouts and permission strings included. */
export async function callSceneBackend(command: string, payload: Record<string, unknown> = {}): Promise<SceneReply> {
    const r = await sendToDirect<SceneReply>(NS, command, payload);
    if (r && typeof r === 'object' && '__timeout' in r) return { ok: false, error: 'timeout' };
    if (typeof r === 'string') return { ok: false, error: r };
    if (!r) return { ok: false, error: 'no reply' };
    if (r.ok && (command === 'saveScene' || command === 'deleteScene')) changeListeners.forEach((fn) => fn());
    return r as SceneReply;
}

/** Names of every device looked up so far — for the "no value" notice after saving. */
const deviceNames: Record<string, string> = {};

export async function loadSceneDevices(ids: string[]): Promise<SceneDevice[]> {
    const r = await callSceneBackend('sceneDevices', { ids });
    // Only what was asked for — a reply may describe more than that.
    const list = r.ok && Array.isArray(r.devices) ? (r.devices as SceneDevice[]).filter((d) => ids.includes(d.id)) : [];
    list.forEach((d) => (deviceNames[d.id] = d.name));
    return list;
}

export const sceneDeviceName = (id: string): string => deviceNames[id] ?? id;

/**
 * Notice after a save, or null: devices without a value, and a picked icon or the off
 * switch the adapter did not store — one older than the page answers ok and drops the field (#1152).
 */
export function sceneSaveNotice(r: SceneReply, t: ReturnType<typeof useT>, sent?: SceneSaved): string | null {
    const parts: string[] = [];
    if (sent?.icon && r.icon !== sent.icon) parts.push(t('scenes.iconNotSaved'));
    if (sent?.canOff && r.canOff !== true) parts.push(t('scenes.offNotSaved'));
    if (r.missing?.length) parts.push(t('scenes.learnMissing', { list: r.missing.map(sceneDeviceName).join(', ') }));
    return parts.length ? parts.join(' ') : null;
}

/** Status and scene list in one go; `error` set when the backend did not answer. */
export async function loadScenes(): Promise<{ status: SceneStatus | null; scenes: SceneInfo[]; error?: string }> {
    const [st, list] = await Promise.all([callSceneBackend('sceneStatus'), callSceneBackend('listScenes')]);
    if (!st.ok) return { status: null, scenes: [], error: st.error ?? 'error' };
    const scenes = list.ok && Array.isArray(list.scenes) ? (list.scenes as SceneInfo[]) : [];
    return { status: st as unknown as SceneStatus, scenes };
}
