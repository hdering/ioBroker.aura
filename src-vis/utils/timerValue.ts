/**
 * Helpers for interpreting a Zeitschaltuhr event's target value.
 *
 * Kept in sync with the backend scheduler's `_parseValue` (main.js): a stored
 * string is coerced to boolean / number / string exactly the same way, so the
 * on/off indicator the UI shows matches what actually gets written.
 */

/** Mirror of main.js `_parseValue` — turn the stored string into its typed value. */
export function parseTimerValue(raw: string): boolean | number | string {
    const s = raw.trim();
    if (s === '') return '';
    if (s.toLowerCase() === 'true') return true;
    if (s.toLowerCase() === 'false') return false;
    // German decimal comma too, as the adapter reads it (#769).
    if (/^-?\d+([.,]\d+)?$/.test(s)) return Number(s.replace(',', '.'));
    return s;
}

export type TimerValueKind = 'on' | 'off' | 'other';

/** Classify a raw value string for display: boolean → on/off, everything else → other. */
export function classifyTimerValue(raw: string | undefined): TimerValueKind {
    const v = parseTimerValue(raw ?? '');
    if (v === true) return 'on';
    if (v === false) return 'off';
    return 'other';
}

/**
 * The value an event actually writes: the per-event override when the admin
 * enabled overrides, it is set and (with a value list, #1110) listed, otherwise
 * the widget default (which the backend treats as `'true'` when unset).
 */
export function effectiveEventValue(
    eventValue: string | undefined,
    widgetDefault: string | undefined,
    allowEventValue: boolean,
    allowed?: string[] | null,
): string {
    if (
        allowEventValue &&
        typeof eventValue === 'string' &&
        eventValue !== '' &&
        eventValueAllowed(eventValue, allowed)
    )
        return eventValue;
    return widgetDefault != null && widgetDefault !== '' ? widgetDefault : 'true';
}

/** One entry of the admin's value list for events (#1110). */
export interface TimerValueChoice {
    value: string;
    label?: string;
    icon?: string;
    color?: string;
}

/** Same value as the scheduler writes it: "21" equals "21.0", "TRUE" equals "true". */
export function sameRawTimerValue(a: string | undefined, b: string | undefined): boolean {
    return parseTimerValue(a ?? '') === parseTimerValue(b ?? '');
}

/** The list entry for a raw value, if the admin listed it. */
export function findTimerValueChoice(
    raw: string | undefined,
    choices: TimerValueChoice[] | undefined,
): TimerValueChoice | undefined {
    if (!choices?.length || raw == null || raw === '') return undefined;
    return choices.find((c) => sameRawTimerValue(c.value, raw));
}

/**
 * The values the adapter honors per event (#1110): the admin's list when free input
 * is off, otherwise null (anything goes). Mirrored to the payload as allowedEventValues.
 */
export function allowedEventValues(
    choices: TimerValueChoice[] | undefined,
    free: boolean | undefined,
): string[] | null {
    const list = (choices ?? []).map((c) => c.value.trim()).filter((v) => v !== '');
    return list.length && free !== true ? list : null;
}

/** The per-event value is used only when it is on the allowed list (null = no list). */
export function eventValueAllowed(raw: string, allowed: string[] | null | undefined): boolean {
    return !allowed || allowed.some((a) => sameRawTimerValue(a, raw));
}

/** What the target datapoint says about its values — structurally TargetMeta (timerStatus). */
export interface TimerTargetValueMeta {
    type?: string;
    states?: Record<string, string>;
    unit?: string;
    min?: number;
    max?: number;
    step?: number;
}

/** A button of the event popup; `builtin` = the stock on/off pair (icon and colour from the theme). */
export interface ResolvedValueChoice extends TimerValueChoice {
    builtin?: 'on' | 'off';
}

/** How the event popup asks for the value (#1110). */
export interface EventValueInput {
    choices: ResolvedValueChoice[];
    /** Free input besides the buttons: a number field, a text field or none. */
    free: 'number' | 'text' | null;
    unit?: string;
    min?: number;
    max?: number;
    step?: number;
}

const ON_OFF: ResolvedValueChoice[] = [
    { value: 'true', builtin: 'on' },
    { value: 'false', builtin: 'off' },
];

/**
 * The value input of the event popup (#1110). The admin's list wins; without one the
 * target datapoint decides: a boolean gets on/off, common.states their entries, a
 * number a number field with its unit. Unknown targets keep the old on/off + text.
 */
export function eventValueInput(
    list: TimerValueChoice[] | undefined,
    free: boolean | undefined,
    meta: TimerTargetValueMeta | undefined,
): EventValueInput {
    const range = { unit: meta?.unit, min: meta?.min, max: meta?.max, step: meta?.step };
    const freeKind: 'number' | 'text' = meta?.type === 'number' ? 'number' : 'text';
    const own = (list ?? []).filter((c) => c.value.trim() !== '');
    if (own.length) return { choices: own, free: free === true ? freeKind : null, ...range };
    const states = meta?.states ? Object.entries(meta.states) : [];
    if (states.length) return { choices: states.map(([value, label]) => ({ value, label })), free: freeKind, ...range };
    if (meta?.type === 'boolean') return { choices: ON_OFF, free: null };
    if (meta?.type === 'number') return { choices: [], free: 'number', ...range };
    return { choices: ON_OFF, free: 'text', ...range };
}
