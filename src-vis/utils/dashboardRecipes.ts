/**
 * Dashboard recipes for the start templates (#1089): what belongs on a dashboard, as
 * slots that look for their datapoints. A recipe says "the start page has a clock, the
 * weather, the calendar, open windows, gas today …"; this module finds, for one
 * installation, what fills each slot — from the device detection (utils/deviceDetect),
 * the meters and site power (utils/meterDetect) and the adapter instances.
 *
 * Every slot ends up found, ambiguous (several candidates, none clearly ahead: the user
 * picks) or missing (an optional slot is dropped, a required one asks for a datapoint).
 * "Today", "this month" and "now" are not looked for: a slot names the counter and a
 * `derive`, AURA computes the period from the counter's history.
 *
 * Pure: no UI, no widgets yet. Takes the object map, returns the resolution.
 */

import { detectDevices, objectName, type DetectedDevice, type DetectObject } from './deviceDetect';
import { findPresence, type PresenceCandidate } from './presenceDetect';
import { findAdapterCameras, type AdapterCamera } from './cameraDetect';
import { roomGroupCandidates, roomHasContent, roomRecipeFor } from './roomEnums';
import {
    findMeters,
    findSitePower,
    isLogged,
    type EnergyFlow,
    type Medium,
    type MeterCandidate,
    type PowerCandidate,
    type SitePower,
} from './meterDetect';

export type RecipeText = string | Record<string, string>;

export type RecipeNeed =
    /** Nothing to find (a clock). */
    | { kind: 'none' }
    /**
     * A running instance of one of these adapters (ical, trashschedule). `state`: a datapoint
     * below it the slot shows (as the slot's `state`, for this adapter only), `options` on
     * top of the slot's for it (unit, factor): one slot for UniFi or the FRITZ!Box.
     */
    | { kind: 'adapter'; adapters: string[]; state?: string; options?: Record<string, unknown> }
    /** Device parts of these detected types (window, thermostat, light); `where: 'outdoor'` only outside. */
    | { kind: 'device'; types: string[]; where?: 'outdoor' }
    /** Whether each person is at home (utils/presenceDetect). */
    | { kind: 'presence' }
    /**
     * One group of a room page as utils/roomEnums plans it from the room's enums (built by
     * roomRecipeFor, not written in a recipe file).
     */
    | { kind: 'room'; recipe: string; group: string }
    /** The counter of a meter. `flow` only for electricity. */
    | { kind: 'meter'; medium: Medium; flow?: EnergyFlow }
    /** Live power of the site. */
    | { kind: 'power'; source: SitePower };

/** What AURA computes from a counter: the difference over a period, or the current rate. */
export type RecipeDerive = 'delta:today' | 'delta:week' | 'delta:month' | 'delta:year' | 'rate';

export interface RecipeSlot {
    id: string;
    label: RecipeText;
    /** One need, or alternatives whose candidates are pooled (weather: a weather device or the adapter). */
    need: RecipeNeed | RecipeNeed[];
    derive?: RecipeDerive;
    /** Takes every match (all window contacts of a room), not the best one. */
    many?: boolean;
    /**
     * `many`: which matches start ticked. `sameAdapter`: those of the best match's adapter
     * (both sehybrid inverters, not evcc's sum of them as well — counters that are added up
     * must not count the same energy twice). Default: all.
     */
    manyPick?: 'sameAdapter';
    /** `columns` sections: always in this column (0 = left); the others then share the rest. */
    column?: number;
    /** Neighbouring slots with the same key stand one under the other, as one column of the band. */
    stack?: string;
    /**
     * Inside a stack: neighbouring slots with the same key share one row of the column, side by
     * side by their spans (current data next to the day's balance under the energy bar).
     */
    row?: string;
    /**
     * Width in room tiles (two tiles per list column, see recipeWidgets): the widget keeps it
     * on every page width instead of stretching over a short band row.
     */
    tileSpan?: number;
    /** Missing → ask for a datapoint instead of dropping the slot. */
    required?: boolean;
    /** Widget type the slot becomes (`clock`, `value`, `chart`, `windowcontact` …). */
    widget: string;
    /**
     * What the slot expects, shown under it in the assistant. Default: built from `need` and
     * `derive` (a power value and its signs, a counter and what AURA computes from it …).
     */
    hint?: RecipeText;
    /** Share of a band's width (a value tile is 1, six of them fill the width). Default per widget type. */
    span?: number;
    /**
     * Slots of a section with the same key become ONE widget: meters with a period one
     * energiebilanz (a bar per group) or one chart (a series each), status slots one overview.
     * The first slot's label is the widget's title, the others name their bar or series.
     */
    merge?: string;
    /** Icon of the widget (mdi:… or a Lucide name). */
    icon?: string;
    /** Charts of a counter: one bar per hour, day, week, month or year (default from `derive`). */
    bucket?: 'hour' | 'day' | 'week' | 'month' | 'year';
    /** Charts: the same counter shifted back a day or a year as a grey second series. */
    compare?: 'day' | 'year';
    /**
     * A value tile of a counter with a `derive` period: which calendar period it counts
     * (`today`, `yesterday`, `week`, `lastWeek`, `month`, `lastMonth`, `year`, `lastYear`).
     * Default from `derive`. Computed by the tile from the counter's history (periodValue).
     */
    period?: string;
    /** Id of a recipe of the same group: a click on the widget opens that tab. */
    link?: string;
    /** Widgets that find their own datapoints (status overview): layout and options as they are. */
    layout?: string;
    options?: Record<string, unknown>;
    /** Height the widget should get, px (a long overview); default per widget type. */
    height?: number;
    /**
     * Adapter needs: a state below the found instance that the widget shows
     * (`default.health.www.latency`). `*` stands for one level of any name (a UniFi site).
     * An instance without it is no candidate. With `value` a tile, with `chart` its history
     * (only when it is recorded).
     */
    state?: string;
    /**
     * Lists: one divider per room, the rows under it (rooms in enum order). `group`: one
     * divider per candidate `group` (room pages: per function), in candidate order.
     */
    groupBy?: 'room' | 'group';
    /**
     * Options filled from other slots' choices (a wizard step picks the counters, the widget
     * gets them): option → slot id and shape. `counters`: every chosen state as a counter
     * `{id, datapoint, label}`; `counter`: the first one; `id`: the first id as text.
     * Overrides the same option from `answers` only when that slot chose something.
     */
    bind?: Record<string, { slot: string; as: 'counters' | 'counter' | 'id' }>;
    /** Key of the wizard's answers merged into the options (`payback`: what the forms entered). */
    answers?: string;
    /** `options.sourceWidget` = the id of the widget this slot made (tiles reading one widget's settings). */
    sourceSlot?: string;
    /** Uses the choice of that slot (a chart of the counters picked for the widget). */
    same?: string;
}

/**
 * One step of a recipe's wizard: a question at a time instead of every slot at once.
 * `form` names an input form of the assistant (`payback.evcc`, `payback.system`, `payback.mode`,
 * `payback.prices`, `payback.extras`) that writes the answers; `slots` lists the slots whose
 * datapoints are chosen in this step (found ones preselected). Both may be set: form first.
 */
export interface RecipeWizardStep {
    id: string;
    title: RecipeText;
    hint?: RecipeText;
    form?: string;
    slots?: string[];
    /** Shown only when the answer at `answer` (dot path) is not one of `not`. */
    when?: { answer: string; not: unknown[] };
    /** Shown only when this adapter has an enabled instance (`evcc`). */
    adapter?: string;
}

export interface RecipeWizard {
    /** Answers to start with (keyed like `answers` of the slots). */
    answers?: Record<string, Record<string, unknown>>;
    steps: RecipeWizardStep[];
}

export interface RecipeSection {
    id: string;
    title: RecipeText;
    /** `band`: side by side, full width, one height (default). `columns`: columns, stacked. */
    layout?: 'band' | 'columns';
    /** `columns`: how many (1–4); default from the page width (recipeWidgets columnsFor). */
    columns?: number;
    /** Draw a header above the section (default true when the page has several sections). */
    header?: boolean;
    /** Lucide icon of the header. */
    icon?: string;
    /** Second line of the header; default: the titles of what is in the section. */
    subtitle?: RecipeText;
    slots: RecipeSlot[];
}

export interface DashboardRecipe {
    id: string;
    /**
     * Not offered. In the source it keeps a recipe back; in the published file
     * `{ "id": "room", "hidden": true }` withdraws it, the shipped copy included.
     */
    hidden?: boolean;
    title: RecipeText;
    description?: RecipeText;
    /** overview: one start page; topic: one page per subject; room: one page per room. */
    kind: 'overview' | 'topic' | 'room';
    /**
     * Recipes of one group become the tabs of a NEW section (Energie: Übersicht, Strom, Gas,
     * Wasser). A room recipe always gets a section of its own, one tab per room.
     */
    group?: { id: string; title: RecipeText; icon?: string };
    sections: RecipeSection[];
    /** Asked step by step (format 3); without it the assistant lists every slot at once. */
    wizard?: RecipeWizard;
}

export interface SlotCandidate {
    /** State id, or the instance (`ical.0`) for an adapter need. */
    id: string;
    name: string;
    score: number;
    reasons: string[];
    /** A history adapter records it (for `derive`). */
    logged?: boolean;
    unit?: string;
    /** Device needs: the detected part type and the device. */
    partType?: string;
    deviceId?: string;
    rooms?: string[];
    /** Room pages: the heading the row stands under (a function, „Weitere“). */
    group?: string;
    /** Meter needs: a state next to the counter with the current rate. */
    rateId?: string;
    /** Adapter needs with a `state`: the datapoint found below the instance, and its options. */
    stateId?: string;
    options?: Record<string, unknown>;
    /** A camera of the cameras adapter (no device, no state): the URL its widget shows. */
    camera?: { url: string; live: boolean };
}

export type SlotStatus = 'found' | 'ambiguous' | 'missing';

export type SlotWarning =
    /** `derive` needs history, and the chosen state is not recorded. */
    | 'not-logged'
    /** A required slot found nothing. */
    | 'required-missing';

export interface SlotResult {
    slotId: string;
    status: SlotStatus;
    /** What the slot uses: the best candidate, every candidate for `many`, or the user's pick. */
    chosen: string[];
    candidates: SlotCandidate[];
    warnings: SlotWarning[];
}

export interface SectionResult {
    sectionId: string;
    slots: SlotResult[];
}

export interface ResolvedRecipe {
    recipeId: string;
    /** Room recipes: the room label the page is for. */
    room?: string;
    sections: SectionResult[];
    summary: Record<SlotStatus, number>;
}

export interface RecipeContext {
    objects: Record<string, DetectObject>;
    lang: string;
    devices: DetectedDevice[];
    meters: MeterCandidate[];
    power: PowerCandidate[];
    /** adapter name → its enabled instances (`ical` → [`ical.0`, `ical.1`]). */
    instances: Map<string, string[]>;
    /** Room labels in enum order. */
    rooms: string[];
    /** Per-person presence states. */
    presence: PresenceCandidate[];
    /** Cameras of the cameras adapter, configured in its instance (utils/cameraDetect). */
    cameras: AdapterCamera[];
}

/** A candidate this far ahead of the next one is taken without asking. */
export const CLEAR_LEAD = 3;

export function recipeText(text: RecipeText | undefined, lang = 'de'): string {
    if (!text) return '';
    if (typeof text === 'string') return text;
    return text[lang] ?? text.en ?? text.de ?? Object.values(text)[0] ?? '';
}

/** Everything the resolver reads, built once per installation. */
export function buildRecipeContext(
    objects: Record<string, DetectObject>,
    options: { lang?: string; devices?: DetectedDevice[]; host?: string } = {},
): RecipeContext {
    const lang = options.lang ?? 'de';
    const instances = new Map<string, string[]>();
    const rooms: string[] = [];
    for (const [id, obj] of Object.entries(objects)) {
        const m = /^system\.adapter\.([^.]+)\.(\d+)$/.exec(id);
        if (m && obj.type === 'instance' && obj.common?.enabled !== false) {
            const list = instances.get(m[1]) ?? [];
            list.push(`${m[1]}.${m[2]}`);
            instances.set(m[1], list);
        }
        // Same label as the device detection gives its devices' rooms.
        if (obj.type === 'enum' && id.startsWith('enum.rooms.')) {
            const label = objectName(obj, lang);
            if (label && !rooms.includes(label)) rooms.push(label);
        }
    }
    for (const list of instances.values()) list.sort();
    return {
        objects,
        lang,
        devices: options.devices ?? detectDevices(objects, { lang }),
        meters: findMeters(objects, lang),
        power: findSitePower(objects, lang),
        instances,
        rooms,
        presence: findPresence(objects, lang),
        cameras: findAdapterCameras(
            objects,
            options.host ?? (globalThis as { location?: { hostname?: string } }).location?.hostname ?? 'localhost',
        ),
    };
}

/** An instance as people know it: the adapter's title (`Abfallkalender`), with its number if there are several. */
function instanceTitle(ctx: RecipeContext, inst: string, numbered: boolean): string {
    const common = ctx.objects[`system.adapter.${inst}`]?.common ?? {};
    const titles = common.titleLang as Record<string, string> | undefined;
    const title =
        (titles && (titles[ctx.lang] || titles.en)) ||
        (typeof common.title === 'string' && common.title) ||
        inst.split('.')[0];
    return numbered ? `${title} ${inst.split('.')[1]}` : title;
}

const stateCache = new WeakMap<RecipeContext, Map<string, string | null>>();

/**
 * The state `pattern` below the adapter instance `inst`: the id when it exists, else
 * undefined. `*` matches one level of any name; with several matches the first in sort
 * order wins (a UniFi site „default“ before others).
 */
export function adapterState(ctx: RecipeContext, inst: string, pattern: string): string | undefined {
    const direct = `${inst}.${pattern}`;
    if (!pattern.includes('*')) return ctx.objects[direct] ? direct : undefined;
    let cache = stateCache.get(ctx);
    if (!cache) stateCache.set(ctx, (cache = new Map()));
    if (!cache.has(direct)) {
        const re = new RegExp(
            `^${direct
                .split('*')
                .map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
                .join('[^.]+')}$`,
        );
        const hits = Object.keys(ctx.objects)
            .filter((id) => id.startsWith(`${inst}.`) && re.test(id))
            .sort((a, b) => Number(!a.includes('.default.')) - Number(!b.includes('.default.')) || a.localeCompare(b));
        cache.set(direct, hits[0] ?? null);
    }
    return cache.get(direct) ?? undefined;
}

/** Rooms and names that are outside the house. */
const OUTDOOR = /au(ß|ss)en|outdoor|outside|drau(ß|ss)en/i;
const OUTDOOR_NEAR = /garten|terrass|balkon|hof\b|garden|terrace|balcony|patio|yard/i;

function needCandidates(need: RecipeNeed, ctx: RecipeContext, room: string | undefined): SlotCandidate[] {
    switch (need.kind) {
        case 'none':
            return [];
        case 'adapter':
            return need.adapters.flatMap((a) =>
                (ctx.instances.get(a) ?? []).flatMap((inst, _i, all) => {
                    const c: SlotCandidate = {
                        id: inst,
                        name: instanceTitle(ctx, inst, all.length > 1),
                        score: 10,
                        reasons: [`Adapter ${a} läuft`],
                    };
                    if (!need.state) return [c];
                    // This adapter's own datapoint for the slot: an instance without it is none.
                    const st = adapterState(ctx, inst, need.state);
                    if (!st) return [];
                    return [{ ...c, stateId: st, logged: isLogged(ctx.objects[st]), options: need.options }];
                }),
            );
        case 'device': {
            const out: SlotCandidate[] = [];
            for (const d of ctx.devices) {
                if (room && !d.rooms.includes(room)) continue;
                // Outside: by its room or its name. A plain "Außen" beats the garden, a sensor
                // with humidity one without, the device itself its alias.
                let bonus = 0;
                if (need.where === 'outdoor') {
                    const text = `${d.rooms.join(' ')} ${d.name}`;
                    if (OUTDOOR.test(text)) bonus = 5;
                    else if (OUTDOOR_NEAR.test(text)) bonus = 2;
                    else continue;
                    if (d.id.startsWith('alias.')) bonus -= 1;
                }
                for (const p of d.parts) {
                    if (!need.types.includes(p.type)) continue;
                    const humid = need.where === 'outdoor' && p.states.some((s) => s.name === 'SECOND') ? 3 : 0;
                    out.push({
                        id: p.mainId,
                        name: p.label ? `${d.name} ${p.label}` : d.name,
                        score: 10 + bonus + humid,
                        reasons: [`erkannt als ${p.type}`],
                        partType: p.type,
                        deviceId: d.id,
                        rooms: d.rooms,
                    });
                }
            }
            // The cameras adapter's cameras are no devices (instance configuration). One that
            // only relays a camera the eusec adapter already shows (type eufy) is left out then.
            if (need.types.includes('camera') && !room && !need.where) {
                const eusec = out.some((c) => c.partType === 'camera' && c.deviceId?.startsWith('eusec.'));
                for (const cam of ctx.cameras) {
                    if (cam.type === 'eufy' && eusec) continue;
                    out.push({
                        id: cam.id,
                        name: cam.label,
                        score: 10,
                        reasons: [`Kamera im Adapter ${cam.instance}`],
                        partType: 'camera',
                        camera: { url: cam.url, live: cam.live },
                    });
                }
            }
            return out;
        }
        case 'room':
            return room ? roomGroupCandidates(ctx, room, need.recipe, need.group) : [];
        case 'presence':
            return ctx.presence.map((p) => ({ id: p.id, name: p.name, score: p.score, reasons: ['Anwesenheit'] }));
        case 'meter':
            return ctx.meters
                .filter((m) => m.medium === need.medium && (!need.flow || m.flow === need.flow))
                .map((m) => ({
                    id: m.id,
                    name: m.name,
                    score: m.score,
                    reasons: m.reasons,
                    logged: m.logged,
                    unit: m.unit,
                    rateId: m.rateId,
                }));
        case 'power':
            return ctx.power
                .filter((p) => p.source === need.source)
                .map((p) => ({
                    id: p.id,
                    name: p.name,
                    score: p.score,
                    reasons: p.reasons,
                    logged: p.logged,
                    unit: p.unit,
                }));
    }
}

function resolveSlot(
    slot: RecipeSlot,
    ctx: RecipeContext,
    room: string | undefined,
    picked: string[] | undefined,
): SlotResult {
    const needs = Array.isArray(slot.need) ? slot.need : [slot.need];
    const warnings: SlotWarning[] = [];

    if (needs.every((n) => n.kind === 'none')) {
        return { slotId: slot.id, status: 'found', chosen: [], candidates: [], warnings };
    }

    const byId = new Map<string, SlotCandidate>();
    for (const n of needs) {
        for (const c of needCandidates(n, ctx, room)) {
            const prev = byId.get(c.id);
            if (!prev || c.score > prev.score) byId.set(c.id, c);
        }
    }
    // A slot showing one state of the instance: only instances that have it, recorded or not.
    if (slot.state) {
        for (const [id, c] of [...byId]) {
            if (c.deviceId || c.stateId) continue;
            const st = adapterState(ctx, id, slot.state);
            if (!st) byId.delete(id);
            else c.logged = isLogged(ctx.objects[st]);
        }
    }
    // An instance and a device found inside it are one source: the device is the more precise answer.
    for (const id of [...byId.keys()]) {
        if (!/^[^.]+\.\d+$/.test(id)) continue;
        const prefix = `${id}.`;
        if ([...byId.keys()].some((other) => other.startsWith(prefix))) byId.delete(id);
    }
    const candidates = [...byId.values()].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

    let status: SlotStatus;
    let chosen: string[];
    const pick = picked?.filter((id) => byId.has(id) || ctx.objects[id]);
    if (pick?.length) {
        status = 'found';
        chosen = slot.many ? pick : pick.slice(0, 1);
    } else if (!candidates.length && needs.some((n) => n.kind === 'none')) {
        // `none` among the alternatives: the slot works without a find too (a weather chart
        // without the outside sensor's measured line).
        status = 'found';
        chosen = [];
    } else if (!candidates.length) {
        status = 'missing';
        chosen = [];
        if (slot.required) warnings.push('required-missing');
    } else if (slot.many) {
        status = 'found';
        const top = candidates[0].id.split('.')[0];
        chosen = (
            slot.manyPick === 'sameAdapter' ? candidates.filter((c) => c.id.split('.')[0] === top) : candidates
        ).map((c) => c.id);
    } else {
        const [first, second] = candidates;
        status = !second || first.score - second.score >= CLEAR_LEAD ? 'found' : 'ambiguous';
        // Ambiguous still has a default: the preview shows it, the user may change it.
        chosen = [first.id];
    }

    if (slot.derive && chosen.length) {
        const rateCovered = slot.derive === 'rate' && chosen.every((id) => byId.get(id)?.rateId);
        const unlogged = chosen.some((id) => {
            const c = byId.get(id);
            return c ? !c.logged : true;
        });
        if (unlogged && !rateCovered) warnings.push('not-logged');
    }

    return { slotId: slot.id, status, chosen, candidates, warnings };
}

/**
 * Resolves `recipe` for the installation in `ctx`. `room` limits device needs to one
 * room (room recipes); `picks` holds the user's choices by slot id and wins over the
 * ranking.
 */
export function resolveRecipe(
    recipe: DashboardRecipe,
    ctx: RecipeContext,
    options: { room?: string; picks?: Record<string, string[]> } = {},
): ResolvedRecipe {
    const summary: Record<SlotStatus, number> = { found: 0, ambiguous: 0, missing: 0 };
    const sections = recipe.sections.map((sec) => ({
        sectionId: sec.id,
        slots: sec.slots.map((slot) => {
            const r = resolveSlot(slot, ctx, options.room, options.picks?.[slot.id]);
            summary[r.status]++;
            return r;
        }),
    }));
    return { recipeId: recipe.id, room: options.room, sections, summary };
}

/**
 * A room recipe once per room that has something to show — a detected device or a member
 * of the room's enums (utils/roomEnums); rooms without get no page. Each result is for the
 * room's own page recipe (`roomRecipeFor`), which is what the page must be built with.
 */
export function resolveRoomRecipe(
    recipe: DashboardRecipe,
    ctx: RecipeContext,
): (ResolvedRecipe & { recipe: DashboardRecipe })[] {
    const out: (ResolvedRecipe & { recipe: DashboardRecipe })[] = [];
    for (const room of ctx.rooms) {
        if (!roomHasContent(recipe, ctx, room)) continue;
        const page = roomRecipeFor(recipe, ctx, room);
        const r = resolveRecipe(page, ctx, { room });
        if (r.summary.found + r.summary.ambiguous > 0) out.push({ ...r, recipe: page });
    }
    return out;
}

/**
 * What slots looked for, merged: one entry per adapter (with the datapoints it should have
 * had), one per kind of device, meter or power. The assistant shows it for what it did not
 * find, so "nothing found" says where it looked (#1089).
 */
export type SearchHint =
    /** `instances`: its enabled instances (empty: none installed or all disabled); `states`: datapoints below them that were missing. */
    | { kind: 'adapter'; adapter: string; instances: string[]; states: string[] }
    | { kind: 'device'; types: string[]; outdoor: boolean }
    | { kind: 'meter'; medium: Medium; flow?: EnergyFlow }
    | { kind: 'power'; source: SitePower }
    | { kind: 'presence' };

export function searchHints(slots: RecipeSlot[], ctx: RecipeContext): SearchHint[] {
    const out: SearchHint[] = [];
    const keyOf = new Map<string, SearchHint>();
    const add = (key: string, make: () => SearchHint): SearchHint => {
        let h = keyOf.get(key);
        if (!h) {
            h = make();
            keyOf.set(key, h);
            out.push(h);
        }
        return h;
    };
    for (const slot of slots) {
        for (const n of Array.isArray(slot.need) ? slot.need : [slot.need]) {
            switch (n.kind) {
                case 'adapter':
                    for (const a of n.adapters) {
                        const instances = ctx.instances.get(a) ?? [];
                        const h = add(`adapter:${a}`, () => ({ kind: 'adapter', adapter: a, instances, states: [] }));
                        const st = n.state ?? slot.state;
                        if (h.kind === 'adapter' && st && instances.length && !h.states.includes(st)) h.states.push(st);
                    }
                    break;
                case 'device': {
                    const outdoor = n.where === 'outdoor';
                    const h = add(`device:${outdoor}`, () => ({ kind: 'device', types: [], outdoor }));
                    if (h.kind === 'device') for (const t of n.types) if (!h.types.includes(t)) h.types.push(t);
                    break;
                }
                case 'meter':
                    add(`meter:${n.medium}:${n.flow ?? ''}`, () => ({ kind: 'meter', medium: n.medium, flow: n.flow }));
                    break;
                case 'power':
                    add(`power:${n.source}`, () => ({ kind: 'power', source: n.source }));
                    break;
                case 'presence':
                    add('presence', () => ({ kind: 'presence' }));
                    break;
            }
        }
    }
    return out;
}

/** Recipe errors a JSON file can have: unknown need kinds, duplicate ids, missing widget. */
export function checkRecipe(recipe: DashboardRecipe): string[] {
    const errors: string[] = [];
    const ids = new Set<string>();
    const kinds = new Set(['none', 'adapter', 'device', 'meter', 'power', 'presence']);
    const media = new Set(['gas', 'water', 'electricity', 'heat']);
    const sources = new Set(['pv', 'home', 'grid', 'battery']);
    const derives = new Set(['delta:today', 'delta:week', 'delta:month', 'delta:year', 'rate']);
    if (!['overview', 'topic', 'room'].includes(recipe.kind)) errors.push(`${recipe.id}: kind ${recipe.kind}`);
    for (const sec of recipe.sections) {
        for (const slot of sec.slots) {
            const where = `${recipe.id}/${sec.id}/${slot.id}`;
            if (ids.has(slot.id)) errors.push(`${where}: Slot-Id doppelt`);
            ids.add(slot.id);
            if (!slot.widget) errors.push(`${where}: widget fehlt`);
            if (slot.derive && !derives.has(slot.derive)) errors.push(`${where}: derive ${slot.derive}`);
            const slotNeeds = Array.isArray(slot.need) ? slot.need : [slot.need];
            if (slot.state !== undefined && (!slot.state || !slotNeeds.some((n) => n.kind === 'adapter')))
                errors.push(`${where}: state nur bei adapter`);
            if (
                slotNeeds.some((n) => n.kind === 'adapter' && n.state) &&
                slotNeeds.some((n) => n.kind === 'adapter' && !n.state) &&
                !slot.state
            )
                errors.push(`${where}: state fehlt bei einem adapter`);
            if (slot.groupBy !== undefined && slot.groupBy !== 'room') errors.push(`${where}: groupBy ${slot.groupBy}`);
            for (const n of Array.isArray(slot.need) ? slot.need : [slot.need]) {
                if (!kinds.has(n.kind)) errors.push(`${where}: need.kind ${(n as { kind: string }).kind}`);
                if (n.kind === 'meter' && !media.has(n.medium)) errors.push(`${where}: medium ${n.medium}`);
                if (n.kind === 'power' && !sources.has(n.source)) errors.push(`${where}: source ${n.source}`);
                if (n.kind === 'device' && !n.types?.length) errors.push(`${where}: types leer`);
                if (n.kind === 'adapter' && !n.adapters?.length) errors.push(`${where}: adapters leer`);
                if (slot.derive && n.kind !== 'meter') errors.push(`${where}: derive nur bei meter`);
            }
        }
    }
    return errors;
}
