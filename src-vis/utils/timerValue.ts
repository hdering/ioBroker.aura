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

/** Own values of a further target (#1135) — structurally TimerExtraTargetValue. */
export interface ExtraTargetValue {
    on?: string;
    off?: string;
}

/** The opposite of a value: true → false, 42 → 0, text → '' (as main.js _timerOpposite). */
export function invertedTimerValue(raw: string): string {
    const v = parseTimerValue(raw);
    return typeof v === 'boolean' ? String(!v) : typeof v === 'number' ? '0' : '';
}

/** The main target's "on" and "off" value: off defaults to the opposite (as main.js _timerOnOff, #1135). */
export function timerOnOff(value: string | undefined, offValue: string | undefined): { on: string; off: string } {
    const on = value?.trim() ? value : 'true';
    return { on, off: offValue?.trim() ? offValue : invertedTimerValue(on) };
}

/** What a further target gets when the main target gets `raw` — mirror of main.js _timerTargetValue (#1135). */
export function extraTargetValue(
    own: ExtraTargetValue | null | undefined,
    raw: string,
    main: { on: string; off: string },
): string {
    const v = parseTimerValue(raw);
    const isOff =
        !sameRawTimerValue(raw, main.on) && (sameRawTimerValue(raw, main.off) || v === false || v === 0 || v === '');
    const mine = isOff ? own?.off : own?.on;
    return mine != null && mine.trim() !== '' ? mine : raw;
}

/** The stored list, or undefined once no target has an own value left. */
export function cleanExtraTargetValues(list: ExtraTargetValue[]): ExtraTargetValue[] | undefined {
    const out = list.map((v) => ({ ...(v?.on ? { on: v.on } : {}), ...(v?.off ? { off: v.off } : {}) }));
    return out.some((v) => v.on || v.off) ? out : undefined;
}

/** The first of these values a boolean / number datapoint cannot take, e.g. "true / 5" (#1135). */
export function mismatchedTimerValue(raws: string[], type: string | undefined): string | undefined {
    if (type !== 'boolean' && type !== 'number') return undefined;
    return raws.find((raw) => {
        const v = parseTimerValue(raw);
        return v !== '' && typeof v !== type;
    });
}

/** One entry of the admin's value list for events (#1110). */
export interface TimerValueChoice {
    id?: string;
    value: string;
    /** Own value per further target, index as extraTargetDps (#1135). */
    extraValues?: string[];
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

/** Whether an entry writes own values to the further targets (#1135). */
export function hasExtraValues(c: TimerValueChoice): boolean {
    return !!c.extraValues?.some((v) => typeof v === 'string' && v.trim() !== '');
}

/**
 * The list entry an event chose — mirror of lib/timerException.js eventValueChoice (#1135).
 * The id wins, as several entries may share a value (true + 10, true + 60). An event
 * without id goes by value; one whose entry was deleted never slips to another entry
 * that writes different values to the further targets.
 */
export function chosenEventValue<C extends TimerValueChoice>(
    ev: { value?: string; valueId?: string },
    choices: C[] | undefined,
): C | undefined {
    if (!choices?.length || !ev.value) return undefined;
    const byId = ev.valueId ? choices.find((c) => c.id === ev.valueId && c.value.trim() !== '') : undefined;
    return (
        byId ??
        choices.find(
            (c) => c.value.trim() !== '' && sameRawTimerValue(c.value, ev.value) && !(ev.valueId && hasExtraValues(c)),
        )
    );
}

/** What an event writes to the main target, and the list entry that describes it (#1135). */
export function resolveEventValue(
    ev: { value?: string; valueId?: string },
    widgetDefault: string | undefined,
    allowEventValue: boolean,
    choices: TimerValueChoice[] | undefined,
    allowed?: string[] | null,
): { raw: string; choice?: TimerValueChoice } {
    const own = allowEventValue ? chosenEventValue(ev, choices) : undefined;
    if (own) return { raw: own.value, choice: own };
    const raw = effectiveEventValue(ev.value, widgetDefault, allowEventValue, allowed);
    // The default writes the on/off columns, so an entry with own values does not describe it.
    return {
        raw,
        choice: findTimerValueChoice(
            raw,
            choices?.filter((c) => !hasExtraValues(c)),
        ),
    };
}

/** An entry as stored: no empty optional fields, no trailing empty extra values. */
export function cleanValueChoice<C extends TimerValueChoice>(v: C): TimerValueChoice {
    const extra = (v.extraValues ?? []).map((x) => x ?? '');
    while (extra.length && extra[extra.length - 1].trim() === '') extra.pop();
    return {
        ...(v.id ? { id: v.id } : {}),
        value: v.value,
        ...(extra.length ? { extraValues: extra } : {}),
        ...(v.label ? { label: v.label } : {}),
        ...(v.icon ? { icon: v.icon } : {}),
        ...(v.color ? { color: v.color } : {}),
    };
}

/** Once an entry has own values for the further targets, every entry needs an id: values may repeat (#1135). */
export function withChoiceIds(list: TimerValueChoice[], newId: () => string): TimerValueChoice[] {
    return list.some(hasExtraValues) ? list.map((c) => (c.id ? c : { id: newId(), ...c })) : list;
}

/** The list without the column of a removed further target. */
export function dropExtraColumn(list: TimerValueChoice[] | undefined, index: number): TimerValueChoice[] | undefined {
    return list?.map((c) => cleanValueChoice({ ...c, extraValues: c.extraValues?.filter((_, i) => i !== index) }));
}

/** The entries for the adapter — only when one has an id or own values, plain lists go by value. */
export function publishedValueChoices(
    list: TimerValueChoice[] | undefined,
): { id?: string; value: string; extraValues?: string[] }[] | undefined {
    const out = (list ?? [])
        .filter((c) => c.value.trim() !== '')
        .map(cleanValueChoice)
        .map(({ id, value, extraValues }) => ({
            ...(id ? { id } : {}),
            value: value.trim(),
            ...(extraValues ? { extraValues } : {}),
        }));
    return out.some((c) => c.id || c.extraValues) ? out : undefined;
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
