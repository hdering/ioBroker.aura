/**
 * Door lock (#1092) — pure value mapping, write targets and device detection for
 * the `lock` widget. Free of React so the editor, the widget and node tests share it.
 *
 * Every adapter encodes a lock differently. What they have in common is captured by
 * one model:
 *   - a state datapoint (the widget's main datapoint), read through value lists for
 *     locked / unlocked / open (latch pulled) / moving / jammed — anything else is unknown;
 *   - three actions (lock, unlock, open), each a pair datapoint + value. A missing
 *     action datapoint falls back to `lockCommandDp`, then to the state datapoint;
 *   - optional side datapoints for "moving" and "error" where the adapter reports them
 *     separately instead of inside the state value.
 *
 * Presets (exports of real devices, see the issue):
 *   typedetector  ioBroker type-detector `lock` (Matter, aliases), HM Keymatic:
 *                 SET/STATE boolean `switch.lock` — true = unlocked; OPEN button
 *   hmip_dld      HmIP-DLD: LOCK_STATE 1/2, LOCK_TARGET_LEVEL 0/1/2, ACTIVITY_STATE 1/2 = moving
 *   nuki_local    nuki-local: status.lockState 0…255, one button per action under commands.*
 *   nuki_extended nuki-extended: state.lockState 0…255 (same codes), _ACTION 1 = unlock, 2 = lock, 3 = unlatch
 *   nukihub       NukiHub over MQTT: lock/state and lock/action as strings
 *   boolean       plain boolean, true = locked (status.locked, indicator.lock …)
 */

export type LockState = 'locked' | 'unlocked' | 'open' | 'moving' | 'jammed' | 'unknown';
export type LockAction = 'lock' | 'unlock' | 'open';

export const LOCK_ACTIONS: LockAction[] = ['lock', 'unlock', 'open'];

export const LOCK_STATES: LockState[] = ['locked', 'unlocked', 'open', 'moving', 'jammed', 'unknown'];

/** Default symbol (Lucide name) and colour per state — what an unset `<state>Icon` / `<state>Color` shows. */
export const LOCK_STATE_DEFAULTS: Record<LockState, { icon: string; color: string }> = {
    locked: { icon: 'Lock', color: 'var(--accent-green)' },
    unlocked: { icon: 'LockOpen', color: 'var(--accent-yellow)' },
    open: { icon: 'DoorOpen', color: 'var(--accent)' },
    moving: { icon: 'Loader2', color: 'var(--accent)' },
    jammed: { icon: 'TriangleAlert', color: 'var(--accent-red)' },
    unknown: { icon: 'HelpCircle', color: 'var(--text-secondary)' },
};

/** Value lists (comma separated) that map the state datapoint to a lock state. */
export interface LockReadMap {
    locked: string;
    unlocked: string;
    open: string;
    moving: string;
    jammed: string;
}

/** Values written for each action. */
export interface LockWriteMap {
    lock: string;
    unlock: string;
    open: string;
}

export interface LockPreset {
    read: LockReadMap;
    write: LockWriteMap;
}

export const LOCK_PRESETS: Record<string, LockPreset> = {
    typedetector: {
        read: { locked: 'false,0', unlocked: 'true,1', open: '', moving: '', jammed: '' },
        write: { lock: 'false', unlock: 'true', open: 'true' },
    },
    hmip_dld: {
        read: { locked: '1', unlocked: '2', open: '', moving: '', jammed: '' },
        write: { lock: '0', unlock: '1', open: '2' },
    },
    nuki_local: {
        read: { locked: '1', unlocked: '3,6', open: '5', moving: '2,4,7', jammed: '254' },
        write: { lock: 'true', unlock: 'true', open: 'true' },
    },
    nuki_extended: {
        read: { locked: '1', unlocked: '3,6', open: '5', moving: '2,4,7', jammed: '254' },
        write: { lock: '2', unlock: '1', open: '3' },
    },
    nukihub: {
        read: {
            locked: 'locked',
            unlocked: 'unlocked,unlockedlnga',
            open: 'unlatched',
            moving: 'locking,unlocking,unlatching',
            jammed: 'motorblocked',
        },
        write: { lock: 'lock', unlock: 'unlock', open: 'unlatch' },
    },
    boolean: {
        read: { locked: 'true,1', unlocked: 'false,0', open: '', moving: '', jammed: '' },
        write: { lock: 'true', unlock: 'false', open: '' },
    },
};

export const LOCK_PRESET_IDS = [...Object.keys(LOCK_PRESETS), 'custom'] as const;
export const DEFAULT_LOCK_PRESET = 'typedetector';

const READ_KEYS: Record<keyof LockReadMap, string> = {
    locked: 'stateLocked',
    unlocked: 'stateUnlocked',
    open: 'stateOpen',
    moving: 'stateMoving',
    jammed: 'stateJammed',
};
const WRITE_KEYS: Record<LockAction, { dp: string; value: string }> = {
    lock: { dp: 'cmdLockDp', value: 'cmdLockValue' },
    unlock: { dp: 'cmdUnlockDp', value: 'cmdUnlockValue' },
    open: { dp: 'cmdOpenDp', value: 'cmdOpenValue' },
};

function str(v: unknown): string {
    return typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v);
}

export function matchesList(value: unknown, list: string): boolean {
    if (!list.trim() || value === undefined || value === null) return false;
    const s = String(value).trim().toLowerCase();
    return list
        .split(',')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean)
        .some((v) => v === s);
}

function presetOf(o: Record<string, unknown>): LockPreset | null {
    const id = str(o.lockPreset) || DEFAULT_LOCK_PRESET;
    return id === 'custom' ? null : (LOCK_PRESETS[id] ?? LOCK_PRESETS[DEFAULT_LOCK_PRESET]);
}

/** The read lists in effect: the preset's, or the own ones for `custom`. */
export function lockReadMap(o: Record<string, unknown>): LockReadMap {
    const p = presetOf(o);
    if (p) return p.read;
    const out = {} as LockReadMap;
    for (const k of Object.keys(READ_KEYS) as (keyof LockReadMap)[]) out[k] = str(o[READ_KEYS[k]]);
    return out;
}

/** The write values in effect: the preset's, or the own ones for `custom`. */
export function lockWriteMap(o: Record<string, unknown>): LockWriteMap {
    const p = presetOf(o);
    if (p) return p.write;
    return {
        lock: str(o.cmdLockValue),
        unlock: str(o.cmdUnlockValue),
        open: str(o.cmdOpenValue),
    };
}

/** Option keys of the own read lists / write values (editor of the `custom` preset). */
export const LOCK_READ_OPTION = READ_KEYS;
export const LOCK_WRITE_OPTION = WRITE_KEYS;

/**
 * Lock state from the state value plus the optional side datapoints.
 * Order: jammed before moving before the resting states — a lock that reports
 * "motor blocked" while it still says "locked" must not look fine.
 */
export function resolveLockState(
    value: unknown,
    map: LockReadMap,
    side?: { moving?: boolean; error?: boolean },
): LockState {
    if (side?.error || matchesList(value, map.jammed)) return 'jammed';
    if (side?.moving || matchesList(value, map.moving)) return 'moving';
    if (matchesList(value, map.open)) return 'open';
    if (matchesList(value, map.locked)) return 'locked';
    if (matchesList(value, map.unlocked)) return 'unlocked';
    return 'unknown';
}

/** A configured value as it is written: true/false, a number, or the text itself. */
export function parseWriteValue(raw: string): boolean | number | string {
    const s = raw.trim();
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (s !== '' && Number.isFinite(Number(s))) return Number(s);
    return s;
}

export interface LockWrite {
    dp: string;
    value: boolean | number | string;
}

/**
 * Where and what an action writes; null when it cannot be done — no datapoint, or no
 * value (a boolean lock without an OPEN button has no "open").
 */
export function lockWriteFor(action: LockAction, o: Record<string, unknown>, stateDp: string): LockWrite | null {
    const own = str(o[WRITE_KEYS[action].dp]).trim();
    const dp = own || str(o.lockCommandDp).trim() || stateDp.trim();
    const raw = lockWriteMap(o)[action];
    if (!dp || !raw.trim()) return null;
    return { dp, value: parseWriteValue(raw) };
}

/**
 * Text of the "last action" value. A number the datapoint explains in common.states
 * (nuki-extended state.lastAction: 1 = UNLOCK …) shows that text; the adapter's own
 * names for the three actions become the widget's labels. Anything else stays as it is.
 */
export function lastActionText(
    value: unknown,
    states: Record<string, string> | null,
    actionLabel: (a: LockAction) => string,
): string {
    if (value === undefined || value === null) return '';
    const raw = String(value).trim();
    const text = (states && states[raw]) ?? raw;
    const key = text
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, '');
    const action: LockAction | null =
        key === 'lock' ? 'lock' : key === 'unlock' ? 'unlock' : key === 'unlatch' ? 'open' : null;
    return action ? actionLabel(action) : text;
}

/** The action the main button of the compact layout performs in a given state. */
export function toggleActionFor(state: LockState): LockAction {
    return state === 'locked' ? 'unlock' : 'lock';
}

// ─── detection ────────────────────────────────────────────────────────────────

/** One state object below the lock's device, as the editor's detection reads it. */
export interface LockDpEntry {
    id: string;
    role?: string;
    type?: string;
    write?: boolean;
    /** Current value, where the caller has it — only read for nuki-extended's doorState. */
    val?: unknown;
}

/**
 * Options the detection fills — only keys it found something for. `datapoint` is not an
 * option: it replaces the widget's main datapoint (SET picked, ACTUAL is the read-back).
 */
export type LockDetection = Record<string, string>;

const last = (id: string) => id.split('.').pop() ?? '';
const parentOf = (id: string) => id.split('.').slice(0, -1).join('.');

/**
 * Preset and datapoints of a lock, from its state datapoint and the states around it
 * (its channel, and the device above where the adapter spreads one lock over several
 * channels). Returns the options to merge; status datapoints go to the shared keys
 * every widget reads (batteryDp, unreachDp, windowDp).
 */
export function detectLockDps(mainId: string, entries: LockDpEntry[]): LockDetection {
    const out: LockDetection = {};
    const name = last(mainId);
    const parent = parentOf(mainId);
    const grand = parentOf(parent);
    const byPath = (path: string) => entries.find((e) => e.id === path)?.id;
    const inParent = (n: string) => byPath(`${parent}.${n}`);
    const inGrand = (path: string) => byPath(`${grand}.${path}`);
    const firstMatch = (test: (e: LockDpEntry) => boolean) => entries.find((e) => e.id !== mainId && test(e))?.id;

    if (name === 'LOCK_STATE' && inParent('LOCK_TARGET_LEVEL')) {
        out.lockPreset = 'hmip_dld';
        out.lockCommandDp = inParent('LOCK_TARGET_LEVEL')!;
        const act = inParent('ACTIVITY_STATE');
        if (act) {
            out.movingDp = act;
            out.movingValues = '1,2';
        }
        const jam = inGrand('0.ERROR_JAMMED');
        if (jam) out.errorDp = jam;
    } else if (name === 'lockState' && mainId.includes('.status.') && inGrand('commands.lock')) {
        out.lockPreset = 'nuki_local';
        out.cmdLockDp = inGrand('commands.lock')!;
        if (inGrand('commands.unlock')) out.cmdUnlockDp = inGrand('commands.unlock')!;
        if (inGrand('commands.unlatch')) out.cmdOpenDp = inGrand('commands.unlatch')!;
        if (inGrand('activity.lastActionText')) out.lastActionDp = inGrand('activity.lastActionText')!;
        if (inGrand('activity.lastUser')) out.lastUserDp = inGrand('activity.lastUser')!;
        if (inGrand('activity.lastDate')) out.lastTimeDp = inGrand('activity.lastDate')!;
    } else if (name === 'lockState' && last(parent) === 'state' && inGrand('_ACTION')) {
        out.lockPreset = 'nuki_extended';
        out.lockCommandDp = inGrand('_ACTION')!;
        if (inParent('lastAction')) out.lastActionDp = inParent('lastAction')!;
        if (inParent('lastStateUpdate')) out.lastTimeDp = inParent('lastStateUpdate')!;
        // doorState (Nuki Web API): 2 = closed, 3 = open; 0 = no sensor, 1 = deactivated,
        // the rest unknown/calibrating/removed. Only a sensor that reports is taken, and
        // with its own open value — the default list would read 2 (closed) as open.
        const door = entries.find((e) => e.id === `${parent}.doorState`);
        if (door && (door.val === 2 || door.val === 3 || door.val === '2' || door.val === '3')) {
            out.windowDp = door.id;
            out.windowOpenValues = '3';
        }
    } else if (name === 'state' && last(parent) === 'lock' && inParent('action')) {
        out.lockPreset = 'nukihub';
        out.lockCommandDp = inParent('action')!;
    } else {
        // type-detector lock (Matter, aliases) and Homematic Keymatic: SET/ACTUAL/STATE + OPEN.
        const set = inParent('SET');
        const actual = inParent('ACTUAL');
        const main = entries.find((e) => e.id === mainId);
        if (set || actual || main?.role === 'switch.lock') {
            out.lockPreset = 'typedetector';
            if (set && set !== mainId) out.lockCommandDp = set;
            // Picked the command (SET) while a read-back (ACTUAL) exists: read the
            // read-back, write the command.
            if (set === mainId && actual) {
                out.datapoint = actual;
                out.lockCommandDp = set;
            }
            const open = inParent('OPEN');
            if (open) out.cmdOpenDp = open;
            const dir = inParent('DIRECTION');
            if (dir) {
                out.movingDp = dir;
                out.movingValues = '1,2';
            }
            const err = inParent('ERROR');
            if (err) {
                out.errorDp = err;
                out.errorValues = '1,2';
            }
        }
    }

    // Shared status datapoints — the same keys every widget's status section reads.
    const battPct = firstMatch(
        (e) => e.role === 'value.battery' || /(^|\.)(BATTERY|percent|level|batteryCharge)$/.test(e.id),
    );
    const lowBat = firstMatch((e) => !!e.role?.includes('lowbat') || /(^|\.)(LOW_BAT|LOWBAT|critical)$/.test(e.id));
    const bat = battPct ?? lowBat;
    if (bat) out.batteryDp = bat;
    // A percentage read as on/off would never warn (100 is not "true,1").
    if (battPct && entries.find((e) => e.id === battPct)?.type === 'number') out.batteryMode = 'percent';
    const unreach = firstMatch((e) => /(^|\.)UNREACH$/.test(e.id) || e.role === 'indicator.unreach');
    if (unreach) out.unreachDp = unreach;
    const door = firstMatch((e) => e.role === 'sensor.door');
    if (door && !out.windowDp) out.windowDp = door;
    return out;
}

/**
 * Which ids the detection reads around `mainId`: the channel, and the device above when
 * the adapter spreads one lock over several channels (HmIP channel 0 holds the battery,
 * nuki-local keeps commands next to status, Matter keeps the PowerSource next to the
 * DoorLock). A plain folder of other devices (alias.0.Haus) must not be searched.
 */
export function lockDetectionScopes(mainId: string, grandType: string | undefined): string[] {
    const parent = parentOf(mainId);
    const grand = parentOf(parent);
    const scopes = [parent];
    if (grand.split('.').length >= 3) {
        if (grandType === 'device' || grandType === 'channel') scopes.push(grand);
        // Matter: matter.0.controller.<node> (folder) holds the DoorLock and the PowerSource.
        else if (mainId.startsWith('matter.') && grandType === 'folder') scopes.push(grand);
    }
    return scopes;
}
