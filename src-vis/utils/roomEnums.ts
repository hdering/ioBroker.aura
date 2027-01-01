/**
 * Room pages of the page assistant (#1089) from the user's own enums.
 *
 * Installations whose rooms and functions are kept in ioBroker's enums say there what is
 * in a room and what it is for. A room page follows that:
 *  - what is in the room: the members of the room's enums (all enums with that name — a
 *    flat `enum.rooms.Bad` and a nested `enum.rooms.EG.Bad` are one room), nearest
 *    membership first (a channel in the garden beats its device in the cellar);
 *  - what it is for: the function enum of the part (Licht, Heizung, Rolladen …). A part
 *    without one goes by its name (`FlurEG.Licht.Schalter` → Licht), then by what parts of
 *    its type are elsewhere in this installation (window contacts are „Verschluss“ here),
 *    and only then by the type the detection gave it — the recipe's fixed sections;
 *  - nothing is lost: a member no detected device covers (a script's states, a pH probe)
 *    becomes a row of its own, under its function or „Weitere“.
 *
 * Without function enums every part goes by its type: the recipe's sections as before.
 */

import { objectName, type DetectedDevice, type DetectedPart, type DetectObject } from './deviceDetect';
import { isLogged } from './meterDetect';
import type {
    DashboardRecipe,
    RecipeContext,
    RecipeSection,
    RecipeSlot,
    RecipeText,
    SlotCandidate,
} from './dashboardRecipes';

/** Thermostats get the device's own widget above the lists. */
const THERMOSTAT_TYPES = new Set(['thermostat', 'airCondition']);
const WINDOW_TYPES = new Set(['window', 'windowTilt', 'door']);
/** Parts that are no thing in a room of their own. */
const SKIP_TYPES = new Set([
    'setting',
    'info',
    'button',
    'buttonSensor',
    'location',
    'weatherForecast',
    'weatherCurrent',
]);

export interface RoomGroup {
    /** Stable key: `fn:<function>`, `sec:<recipe section>` or `rest`. */
    key: string;
    title: RecipeText;
    icon: string;
    items: SlotCandidate[];
}

export interface RoomPlan {
    thermostats: SlotCandidate[];
    groups: RoomGroup[];
    /** The room's temperature and humidity (the thermostat's, else a sensor's). */
    temperature?: SlotCandidate;
    humidity?: SlotCandidate;
}

/** What a thing is on the room page, whatever function it is filed under. */
export type RoomRole =
    | 'windows'
    | 'motion'
    | 'lights'
    | 'switches'
    /** A floor heating valve, a switch filed under heating. */
    | 'heating'
    | 'shutters'
    | 'media'
    /** Smoke, locks, further sensors, metering plugs, a script's states. */
    | 'more';

const LIGHT_TYPES = new Set(['light', 'dimmer', 'ct', 'hue', 'rgb', 'rgbSingle', 'rgbwSingle', 'cie']);
const LIGHT_NAME = /licht|light|beleucht|lamp/i;
const HEAT_NAME = /heiz|heat/i;
const METER_NAME = /energie|energy|strom|power|verbrauch/i;

function textOf(t: RecipeText, lang: string): string {
    return typeof t === 'string' ? t : (t[lang] ?? t.en ?? t.de ?? Object.values(t)[0] ?? '');
}

interface EnumIndex {
    /** Room label → every member of the enums with that label (sub-enums expanded). */
    rooms: Map<string, Set<string>>;
    /** Function labels in enum order. */
    funcOrder: string[];
    memberFuncs: Map<string, string[]>;
    memberRooms: Map<string, string[]>;
}

interface PartInfo {
    cand: SlotCandidate;
    part: DetectedPart;
    type: string;
    funcs: string[];
    rooms: string[];
}

interface Analysis {
    index: EnumIndex;
    parts: PartInfo[];
    /** Every state id a detected part uses, and every id above one (its channels and device). */
    covered: Set<string>;
    /** type → the function most parts of that type have here. */
    learned: Map<string, string>;
    plans: Map<string, RoomPlan>;
}

const cache = new WeakMap<RecipeContext, Analysis>();

/** Room recipes by id: the need `{ kind: 'room' }` names its recipe, the plan needs its sections. */
const known = new Map<string, DashboardRecipe>();

function parent(id: string): string {
    const i = id.lastIndexOf('.');
    return i > 0 ? id.slice(0, i) : '';
}

function buildIndex(objects: Record<string, DetectObject>, lang: string): EnumIndex {
    const rooms = new Map<string, Set<string>>();
    const funcOrder: string[] = [];
    const memberFuncs = new Map<string, string[]>();
    const memberRooms = new Map<string, string[]>();
    const enumIds = Object.keys(objects)
        .filter((id) => objects[id]?.type === 'enum')
        .sort();
    // Members of an enum, enums among them expanded (a floor holding its rooms).
    const membersOf = (id: string, seen = new Set<string>()): string[] => {
        if (seen.has(id)) return [];
        seen.add(id);
        const m = objects[id]?.common?.members;
        if (!Array.isArray(m)) return [];
        return m.flatMap((x: string) => (x.startsWith('enum.') ? membersOf(x, seen) : [x]));
    };
    for (const id of enumIds) {
        const isRoom = id.startsWith('enum.rooms.');
        const isFunc = id.startsWith('enum.functions.');
        if (!isRoom && !isFunc) continue;
        const label = objectName(objects[id], lang);
        if (!label) continue;
        const members = membersOf(id);
        if (isRoom) {
            const set = rooms.get(label) ?? new Set<string>();
            members.forEach((m) => set.add(m));
            rooms.set(label, set);
        } else if (members.length && !funcOrder.includes(label)) funcOrder.push(label);
        const target = isRoom ? memberRooms : memberFuncs;
        for (const m of members) {
            const list = target.get(m) ?? [];
            if (!list.includes(label)) list.push(label);
            target.set(m, list);
        }
    }
    return { rooms, funcOrder, memberFuncs, memberRooms };
}

/** Labels of the nearest enum membership of any of `ids` (the id itself, else the closest id above it). */
function nearest(map: Map<string, string[]>, ids: string[]): string[] {
    const out: string[] = [];
    for (const id of ids) {
        for (let p = id; p && p.includes('.'); p = parent(p)) {
            const hit = map.get(p);
            if (hit) {
                hit.forEach((l) => !out.includes(l) && out.push(l));
                break;
            }
        }
    }
    return out;
}

/**
 * The part's name. Several parts of one device without a label of their own (the channels
 * of a switch actuator) take their channel's name, else they would all read the same.
 */
function partName(ctx: RecipeContext, d: DetectedDevice, p: DetectedPart, siblings: number): string {
    if (p.label) return `${d.name} ${p.label}`;
    if (siblings > 1) {
        for (let q = parent(p.mainId); q && q.length > d.id.length; q = parent(q)) {
            const o = ctx.objects[q];
            if (o?.type === 'channel') {
                const n = objectName(o, ctx.lang, q);
                if (n && n !== d.name) return n;
                break;
            }
        }
    }
    return d.name;
}

function partCandidate(name: string, d: DetectedDevice, p: DetectedPart, rooms: string[]): SlotCandidate {
    return {
        id: p.mainId,
        name,
        score: 10,
        reasons: [`erkannt als ${p.type}`],
        partType: p.type,
        deviceId: d.id,
        rooms,
    };
}

function analyse(ctx: RecipeContext): Analysis {
    const hit = cache.get(ctx);
    if (hit) return hit;
    const index = buildIndex(ctx.objects, ctx.lang);
    const parts: PartInfo[] = [];
    const covered = new Set<string>();
    const seen = new Set<string>();
    for (const d of ctx.devices) {
        const hasThermostat = d.parts.some((p) => THERMOSTAT_TYPES.has(p.type));
        const idsOf = (p: DetectedPart) => [p.mainId, ...p.states.map((s) => s.id)];
        // Channels of the device in rooms of their own (a heating manifold, one channel per
        // room): a part outside them belongs to none of those rooms, not to all of them.
        const channelRooms = d.parts.some(
            (p) =>
                nearest(
                    index.memberRooms,
                    idsOf(p).filter((id) => id !== d.id),
                ).length,
        );
        const siblings = d.parts.filter((p) => !p.optional && !SKIP_TYPES.has(p.type)).length;
        for (const p of d.parts) {
            const ids = idsOf(p);
            for (const id of ids) for (let q = id; q && q.includes('.'); q = parent(q)) covered.add(q);
            if (seen.has(p.mainId) || p.optional || SKIP_TYPES.has(p.type)) continue;
            // A thermostat's "window open" detection is no window of its own.
            if (WINDOW_TYPES.has(p.type) && hasThermostat) continue;
            seen.add(p.mainId);
            const own = nearest(index.memberRooms, ids);
            const rooms = own.length ? own : channelRooms ? [] : d.rooms;
            const funcs = nearest(index.memberFuncs, ids).sort(
                (a, b) => index.funcOrder.indexOf(a) - index.funcOrder.indexOf(b),
            );
            parts.push({
                cand: partCandidate(partName(ctx, d, p, siblings), d, p, rooms),
                part: p,
                type: p.type,
                funcs,
                rooms,
            });
        }
    }
    // What this installation calls each type: the function most of its parts are in.
    const counts = new Map<string, Map<string, number>>();
    for (const p of parts) {
        if (!p.funcs.length) continue;
        const c = counts.get(p.type) ?? new Map<string, number>();
        c.set(p.funcs[0], (c.get(p.funcs[0]) ?? 0) + 1);
        counts.set(p.type, c);
    }
    const learned = new Map<string, string>();
    for (const [type, c] of counts) {
        const total = [...c.values()].reduce((a, b) => a + b, 0);
        const [best, n] = [...c.entries()].sort((a, b) => b[1] - a[1])[0];
        if (n >= 2 && n / total > 0.5) learned.set(type, best);
    }
    const a: Analysis = { index, parts, covered, learned, plans: new Map() };
    cache.set(ctx, a);
    return a;
}

const HM_SERVICE_CHANNEL = /^hm-rpc\.\d+\.[^.]+\.0$|^hmip\.\d+\.devices\.[^.]+\.channels\.0$/;
const REST_ROLE = /^(value|sensor|level|switch|indicator|state|text)/;
const REST_SKIP_ROLE = /maintenance|unreach|lowbat|reachable|battery|error|rssi|config/i;

/** A room member no detected part covers: the member itself (a state) or its readable states. */
function restStates(ctx: RecipeContext, member: string): string[] {
    const obj = ctx.objects[member];
    if (!obj) return [];
    if (obj.type === 'state') return [member];
    if (HM_SERVICE_CHANNEL.test(member)) return [];
    const prefix = `${member}.`;
    return Object.keys(ctx.objects)
        .filter((id) => id.startsWith(prefix) && ctx.objects[id]?.type === 'state')
        .filter((id) => {
            const role = String(ctx.objects[id]?.common?.role ?? '');
            return REST_ROLE.test(role) && !REST_SKIP_ROLE.test(role) && !REST_SKIP_ROLE.test(id);
        })
        .slice(0, 8);
}

/** „tempIn“ under „Luftwaermepumpe“ says nothing alone: a name that is just the id's last part gets its parent's. */
function restName(ctx: RecipeContext, id: string): string {
    const own = objectName(ctx.objects[id], ctx.lang, id);
    const last = id.slice(id.lastIndexOf('.') + 1);
    if (own !== last) return own;
    const p = parent(id);
    const up = ctx.objects[p] ? objectName(ctx.objects[p], ctx.lang, p) : p.slice(p.lastIndexOf('.') + 1);
    return `${up} ${own}`;
}

const ICONS: [RegExp, string][] = [
    [/licht|light|beleucht|lamp/i, 'Lightbulb'],
    [/heiz|klima|heat|climate|thermo/i, 'Thermometer'],
    [/roll|jalou|beschatt|shutter|blind|markise/i, 'Blinds'],
    [/verschluss|fenster|t(ü|ue)r|window|door|lock|schloss/i, 'DoorOpen'],
    [/sicher|security|alarm|rauch|smoke/i, 'Shield'],
    [/beweg|motion|pr(ä|ae)senz|presence/i, 'Activity'],
    [/energie|strom|power|steckdose|socket|verbrauch/i, 'Plug'],
    [/garten|garden|pool|bew(ä|ae)sser/i, 'Flower2'],
    [/wetter|umwelt|weather|environment/i, 'CloudSun'],
    [/media|musik|music|audio|tv|fernseh/i, 'Music'],
];

function iconFor(label: string, fallback = 'List'): string {
    return ICONS.find(([re]) => re.test(label))?.[1] ?? fallback;
}

function escapeRe(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** What is in `room` and under which heading, for the room recipe `recipe`. */
export function roomPlan(recipe: DashboardRecipe, ctx: RecipeContext, room: string): RoomPlan {
    known.set(recipe.id, recipe);
    const a = analyse(ctx);
    const cached = a.plans.get(room);
    if (cached) return cached;
    const roomWords = room.toLowerCase();
    // A function named in a part's name (not the room's own name: „Garten“ in the garden).
    const byName = a.index.funcOrder
        .filter((f) => f.length >= 4 && !roomWords.includes(f.toLowerCase()))
        .map((f) => ({ f, re: new RegExp(`(^|[^a-zäöüß])${escapeRe(f.toLowerCase())}`) }));
    const sectionOf = (type: string): RecipeSection | undefined =>
        recipe.sections.find((s) =>
            s.slots.some((sl) =>
                (Array.isArray(sl.need) ? sl.need : [sl.need]).some(
                    (n) => n.kind === 'device' && n.types.includes(type),
                ),
            ),
        );

    const groups = new Map<string, RoomGroup>();
    const add = (key: string, title: RecipeText, icon: string, c: SlotCandidate) => {
        let g = groups.get(key);
        if (!g) groups.set(key, (g = { key, title, icon, items: [] }));
        if (!g.items.some((x) => x.id === c.id)) g.items.push(c);
    };
    const place = (c: SlotCandidate, type: string | undefined, funcs: string[]) => {
        const name = c.name.toLowerCase();
        const fn = funcs[0] ?? byName.find((x) => x.re.test(name))?.f ?? (type ? a.learned.get(type) : undefined);
        if (fn) return add(`fn:${fn}`, fn, iconFor(fn, iconFor(type ?? '')), c);
        const sec = type ? sectionOf(type) : undefined;
        if (sec) return add(`sec:${sec.id}`, sec.title, sec.icon ?? 'List', c);
        add('rest', { de: 'Weitere', en: 'More' }, 'List', c);
    };

    const thermostats: SlotCandidate[] = [];
    let temperature: SlotCandidate | undefined;
    let humidity: SlotCandidate | undefined;
    const reading = (id: string | undefined, name: string): SlotCandidate | undefined =>
        id ? { id, name, score: 10, reasons: ['Raumklima'], rooms: [room] } : undefined;
    const stateOf = (p: DetectedPart, ...names: string[]) => p.states.find((x) => names.includes(x.name))?.id;
    for (const p of a.parts) {
        if (!p.rooms.includes(room)) continue;
        if (THERMOSTAT_TYPES.has(p.type)) {
            thermostats.push(p.cand);
            temperature ??= reading(stateOf(p.part, 'ACTUAL'), p.cand.name);
            humidity ??= reading(stateOf(p.part, 'HUMIDITY'), p.cand.name);
        } else place(p.cand, p.type, p.funcs);
    }
    for (const p of a.parts) {
        if (!p.rooms.includes(room)) continue;
        if (p.type === 'temperature') {
            temperature ??= reading(p.part.mainId, p.cand.name);
            humidity ??= reading(stateOf(p.part, 'SECOND'), p.cand.name);
        }
        if (p.type === 'humidity') humidity ??= reading(p.part.mainId, p.cand.name);
    }
    // Members of the room that no detected device covers.
    for (const m of a.index.rooms.get(room) ?? []) {
        if (a.covered.has(m)) continue;
        for (const id of restStates(ctx, m)) {
            if (a.covered.has(id)) continue;
            const funcs = nearest(a.index.memberFuncs, [id]);
            place(
                { id, name: restName(ctx, id), score: 10, reasons: ['im Raum-Enum'], rooms: [room] },
                undefined,
                funcs,
            );
        }
    }

    // A fixed section with the title of a function is that function (Licht and Licht).
    for (const g of [...groups.values()]) {
        if (!g.key.startsWith('sec:')) continue;
        const title = typeof g.title === 'string' ? g.title : Object.values(g.title);
        const same = [...groups.values()].find(
            (o) =>
                o.key.startsWith('fn:') &&
                [title].flat().some((t) => t.toLowerCase() === String(o.title).toLowerCase()),
        );
        if (same) {
            g.items.forEach((c) => !same.items.some((x) => x.id === c.id) && same.items.push(c));
            groups.delete(g.key);
        }
    }
    const rank = (g: RoomGroup) =>
        g.key.startsWith('fn:')
            ? a.index.funcOrder.indexOf(g.key.slice(3))
            : g.key.startsWith('sec:')
              ? 1000 + recipe.sections.findIndex((s) => `sec:${s.id}` === g.key)
              : 9999;
    const plan: RoomPlan = {
        thermostats,
        temperature,
        humidity,
        groups: [...groups.values()]
            .sort((x, y) => rank(x) - rank(y))
            .map((g) => ({
                ...g,
                items: g.items
                    .sort((x, y) => x.name.localeCompare(y.name))
                    .map((c) => ({ ...c, group: textOf(g.title, ctx.lang) })),
            })),
    };
    a.plans.set(room, plan);
    return plan;
}

/**
 * The role of a room's thing: by its detected type, and for a switch by its function (a relay
 * filed under Licht is a light, one under Heizung heats). A plug filed under energy only
 * measures something (the TV): it is watched, not switched.
 */
export function roomRole(c: SlotCandidate): RoomRole {
    const type = c.partType ?? '';
    const fn = c.group ?? '';
    if (WINDOW_TYPES.has(type)) return 'windows';
    if (type === 'motion') return 'motion';
    if (LIGHT_TYPES.has(type)) return 'lights';
    if (type === 'blind') return 'shutters';
    if (type === 'media') return 'media';
    if (type === 'valve') return 'heating';
    if (type === 'socket') {
        if (LIGHT_NAME.test(fn)) return 'lights';
        if (HEAT_NAME.test(fn)) return 'heating';
        return METER_NAME.test(fn) ? 'more' : 'switches';
    }
    return 'more';
}

/** The candidates of one group of the room plan (the need `{ kind: 'room' }`). */
export function roomGroupCandidates(
    ctx: RecipeContext,
    room: string,
    recipeId: string,
    group: string,
): SlotCandidate[] {
    const recipe = known.get(recipeId);
    if (!recipe) return [];
    const plan = roomPlan(recipe, ctx, room);
    switch (group) {
        case 'thermostats':
            return plan.thermostats;
        case 'temperature':
            return plan.temperature ? [plan.temperature] : [];
        case 'humidity':
            return plan.humidity ? [plan.humidity] : [];
        case 'faults':
            // Things that can report an empty battery or that they are out of reach.
            return [...plan.thermostats, ...plan.groups.flatMap((g) => g.items)].filter((c) =>
                ctx.devices
                    .find((d) => d.id === c.deviceId)
                    ?.parts.some((p) => p.states.some((x) => x.name === 'UNREACH' || x.name === 'LOWBAT')),
            );
        case 'climate':
            // What the climate chart can draw: only what a history adapter records.
            return [plan.temperature, plan.humidity].filter(
                (c): c is SlotCandidate => !!c && isLogged(ctx.objects[c.id]),
            );
        default:
            return plan.groups
                .flatMap((g) => g.items)
                .filter((c) => {
                    // The reading the band shows already is no further sensor.
                    if (c.id === plan.temperature?.id || c.id === plan.humidity?.id) return false;
                    return group.split('+').includes(roomRole(c));
                });
    }
}

const T: Record<string, RecipeText> = {
    temperature: { de: 'Temperatur', en: 'Temperature' },
    humidity: { de: 'Feuchte', en: 'Humidity' },
    windows: { de: 'Fenster', en: 'Windows' },
    lightsOn: { de: 'Licht an', en: 'Lights on' },
    motion: { de: 'Bewegung', en: 'Motion' },
    alerts: { de: 'Störungen', en: 'Faults' },
    lights: { de: 'Licht & Schalter', en: 'Lights & switches' },
    shutters: { de: 'Rollläden', en: 'Shutters' },
    heating: { de: 'Heizung', en: 'Heating' },
    chart: { de: 'Klimaverlauf', en: 'Climate history' },
    more: { de: 'Weitere Geräte', en: 'More devices' },
    media: { de: 'Medien', en: 'Media' },
};

/**
 * The page recipe of one room: a status band, the things to operate as two lists, the
 * climate, the media players. Only slots the room has something for; how they share the
 * page is up to the page builder (utils/roomPage), after the user switched some off.
 */
export function roomRecipeFor(recipe: DashboardRecipe, ctx: RecipeContext, room: string): DashboardRecipe {
    roomPlan(recipe, ctx, room);
    const found = (group: string) => roomGroupCandidates(ctx, room, recipe.id, group);
    const slots: RecipeSlot[] = [];
    const add = (id: string, group: string, widget: string, icon: string, many = true) => {
        if (!found(group).length) return;
        slots.push({
            id,
            label: T[id] ?? T.more,
            need: { kind: 'room', recipe: recipe.id, group },
            many,
            widget,
            icon,
        });
    };
    add('temperature', 'temperature', 'value', 'mdi:thermometer', false);
    add('humidity', 'humidity', 'value', 'mdi:water-percent', false);
    add('windows', 'windows', 'windowcontact', 'AppWindow');
    if (found('lights').length > 1) add('lightsOn', 'lights', 'statusoverview', 'Lightbulb');
    add('motion', 'motion', 'binarysensor', 'mdi:motion-sensor');
    add('alerts', 'faults', 'statusoverview', 'TriangleAlert');
    // A heating valve alone is nothing to operate: it goes with the further devices.
    const operated = found('lights+switches').length > 0;
    add('lights', operated ? 'lights+switches+heating' : 'lights+switches', 'list', 'Lightbulb');
    add('shutters', 'shutters', 'list', 'Blinds');
    if (found('thermostats').length) {
        add('heating', 'thermostats', 'device', 'Thermometer');
    }
    add('chart', 'climate', 'chart', 'mdi:chart-line');
    add('more', operated ? 'more' : 'more+heating', 'list', 'Plug');
    add('media', 'media', 'device', 'Music');
    return { ...recipe, sections: [{ id: 'room', title: room, layout: 'room', header: false, slots }] };
}

/** Whether `room` has anything to show. */
export function roomHasContent(recipe: DashboardRecipe, ctx: RecipeContext, room: string): boolean {
    const plan = roomPlan(recipe, ctx, room);
    return plan.thermostats.length > 0 || plan.groups.some((g) => g.items.length > 0);
}
