/**
 * Shuffle / repeat datapoints of the media player (issue #782).
 *
 * Adapters expose these modes in three shapes:
 *  - a plain button (`role: button…`, Yamaha `…Toggle`) → write `true`, no state to show
 *  - a boolean switch (Sonos `shuffle`, Alexa `controlShuffle`) → write the opposite
 *  - an enum (Sonos `repeat` 0/1/2, Spotify `repeat` off/context/track) → step to the
 *    next entry of `common.states`
 * Writing `true` to all of them – what the widget used to do – switched a boolean
 * shuffle on and never off again, and the button never showed the current mode.
 */

export interface ModeMeta {
    type?: string;
    role?: string;
    /** Normalised `common.states` (value → label), keys in declaration order. */
    states?: Record<string, string>;
}

export interface ModeView {
    /** The mode is on (shuffle on, repeat anything but off). */
    active: boolean;
    /** Repeat is on the single track – the button shows the "1" variant. */
    one: boolean;
}

const OFF_WORDS = new Set(['', '0', 'false', 'off', 'none', 'no', 'aus', 'disabled']);
const ONE_RE = /\b(one|track|single|song|einzel|titel)\b/i;

function isButton(meta: ModeMeta | null): boolean {
    const role = meta?.role ?? '';
    return role === 'button' || role.startsWith('button.');
}

function isOffValue(value: unknown): boolean {
    if (value === null || value === undefined || value === false || value === 0) return true;
    return OFF_WORDS.has(String(value).trim().toLowerCase());
}

/** What the button shows for the datapoint's current value. */
export function modeView(value: unknown, meta: ModeMeta | null): ModeView {
    if (isButton(meta)) return { active: false, one: false };
    const states = meta?.states;
    if (states) {
        const key = String(value);
        const label = states[key];
        if (label === undefined) return { active: !isOffValue(value), one: false };
        const active = !isOffValue(key) && !isOffValue(label);
        return { active, one: active && ONE_RE.test(label) };
    }
    return { active: !isOffValue(value), one: false };
}

/** The value a click writes, given the datapoint's current value. */
export function nextModeValue(value: unknown, meta: ModeMeta | null): boolean | number | string {
    if (isButton(meta)) return true;
    const states = meta?.states;
    const numeric = meta?.type === 'number' || typeof value === 'number';
    if (states && meta?.type !== 'boolean') {
        const keys = Object.keys(states);
        if (keys.length > 0) {
            const i = keys.indexOf(String(value));
            const next = keys[(i + 1) % keys.length];
            return numeric && next.trim() !== '' && Number.isFinite(Number(next)) ? Number(next) : next;
        }
    }
    if (typeof value === 'boolean' || meta?.type === 'boolean') return !(value === true || value === 'true');
    if (typeof value === 'string') {
        const v = value.trim().toLowerCase();
        if (v === 'on') return 'off';
        if (v === 'off') return 'on';
    }
    if (typeof value === 'number') return value === 0 ? 1 : 0;
    // Nothing known about it (no value yet, no object): behave like a button.
    return true;
}

// ── Shuffle and repeat in one datapoint (#1094) ──────────────────────────────
//
// LinkPlay devices (WiiM, Arylic) have a single enum for both modes: 0 = Repeat all,
// 2 = Shuffle + Repeat, 3 = Shuffle, 4 = No repeat … The labels of `common.states` say
// what each value means, so the two buttons can share the datapoint: each one changes
// its own half and keeps the other.

export type ModeKind = 'shuffle' | 'repeat';
type RepeatMode = 'off' | 'all' | 'one';
interface CombinedMode {
    shuffle: boolean;
    repeat: RepeatMode;
}

const SHUFFLE_WORD = /shuffle|random|zufall/;
const REPEAT_WORD = /repeat|loop|wiederhol/;
const NEGATION = /\b(no|not|off|aus|ohne|kein\w*|disabled)\b/;
const SINGLE_WORD = /\b(one|once|track|single|song|einzel\w*|titel)\b/;

function parseCombined(label: string): CombinedMode {
    const mode: CombinedMode = { shuffle: false, repeat: 'off' };
    for (const part of label
        .toLowerCase()
        .replace(/_/g, ' ')
        .split(/[+,;&/|]|\band\b|\bund\b/)) {
        if (NEGATION.test(part)) continue;
        if (SHUFFLE_WORD.test(part)) mode.shuffle = true;
        if (REPEAT_WORD.test(part)) mode.repeat = SINGLE_WORD.test(part) ? 'one' : 'all';
    }
    return mode;
}

/** The enum's values by meaning, or null when it does not carry both modes. */
function combinedModes(states: Record<string, string> | undefined): Map<string, CombinedMode> | null {
    if (!states) return null;
    const modes = new Map(Object.entries(states).map(([key, label]) => [key, parseCombined(String(label))]));
    const all = [...modes.values()];
    const both = all.some((m) => m.shuffle) && all.some((m) => m.repeat !== 'off') && all.some((m) => !m.shuffle);
    return both ? modes : null;
}

export function isCombinedMode(states: Record<string, string> | undefined): boolean {
    return combinedModes(states) !== null;
}

/** Button view for one half of a combined enum; null = not a combined datapoint. */
export function combinedModeView(value: unknown, meta: ModeMeta | null, kind: ModeKind): ModeView | null {
    const modes = combinedModes(meta?.states);
    if (!modes) return null;
    const mode = modes.get(String(value));
    if (!mode) return { active: false, one: false };
    return kind === 'shuffle'
        ? { active: mode.shuffle, one: false }
        : { active: mode.repeat !== 'off', one: mode.repeat === 'one' };
}

const REPEAT_ORDER: RepeatMode[] = ['off', 'all', 'one'];

/** The value that steps one half and keeps the other; null = not a combined datapoint. */
export function nextCombinedValue(value: unknown, meta: ModeMeta | null, kind: ModeKind): number | string | null {
    const modes = combinedModes(meta?.states);
    if (!modes) return null;
    const now = modes.get(String(value)) ?? { shuffle: false, repeat: 'off' };
    const find = (shuffle: boolean, repeat: RepeatMode) =>
        [...modes].find(([, m]) => m.shuffle === shuffle && m.repeat === repeat)?.[0];

    let key: string | undefined;
    if (kind === 'shuffle') {
        // Not every device offers each combination: then shuffle wins over the repeat mode.
        key =
            find(!now.shuffle, now.repeat) ??
            find(!now.shuffle, 'off') ??
            [...modes].find(([, m]) => m.shuffle !== now.shuffle)?.[0];
    } else {
        const at = REPEAT_ORDER.indexOf(now.repeat);
        for (let step = 1; step < REPEAT_ORDER.length && key === undefined; step++) {
            key = find(now.shuffle, REPEAT_ORDER[(at + step) % REPEAT_ORDER.length]);
        }
    }
    if (key === undefined) return null;
    const numeric = meta?.type === 'number' || typeof value === 'number';
    return numeric && Number.isFinite(Number(key)) ? Number(key) : key;
}
