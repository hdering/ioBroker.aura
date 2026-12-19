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

/**
 * How a room page is laid out (the user picks one per room):
 *  - `lists`: thermostats on top, one list per function in two columns;
 *  - `status`: a compact band of the room's state (temperature, humidity and thermostat one
 *    under the other, beside what is open or on), each two tiles wide; a small room's things
 *    follow as tiles in the same band, a big one's (LARGE_ROOM_ROWS or more) as ONE list
 *    with a heading per function;
 *  - `split`: what the room reports on the left (thermostat, windows, alarms, sensors),
 *    what is switched on the right (lights, shutters, sockets).
 */
export type RoomLayout = 'lists' | 'status' | 'split';
export const ROOM_LAYOUTS: RoomLayout[] = ['status', 'lists', 'split'];
export const DEFAULT_ROOM_LAYOUT: RoomLayout = 'status';

/** Parts that are operated rather than watched. */
const CONTROL_TYPES = new Set([
    'light',
    'dimmer',
    'ct',
    'hue',
    'rgb',
    'rgbSingle',
    'rgbwSingle',
    'cie',
    'socket',
    'blind',
    'media',
    'vacuumCleaner',
]);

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

/** Slot id of a group (picks and switched-off slots are kept by it). */
export function roomSlotId(key: string): string {
    return `g-${key.replace(/[^a-zA-Z0-9äöüÄÖÜß]+/g, '-')}`;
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
        case '*':
            return plan.groups.flatMap((g) => g.items);
        case 'control':
        case 'report':
            return plan.groups.filter((g) => isControl(g) === (group === 'control')).flatMap((g) => g.items);
        default:
            return plan.groups.find((g) => g.key === group)?.items ?? [];
    }
}

/** A group of mostly switched things (lights, shutters, sockets) rather than watched ones. */
function isControl(g: RoomGroup): boolean {
    const n = g.items.filter((c) => c.partType && CONTROL_TYPES.has(c.partType)).length;
    return n * 2 > g.items.length;
}

/** From this many things on, a room shows them as a list instead of tiles. */
export const LARGE_ROOM_ROWS = 10;

/** Height of one compact row in the state band, px. */
const COMPACT_PX = 62;

const T = {
    heating: { de: 'Heizung', en: 'Heating' },
    temperature: { de: 'Temperatur', en: 'Temperature' },
    humidity: { de: 'Luftfeuchte', en: 'Humidity' },
    state: { de: 'Zustand', en: 'State' },
    report: { de: 'Melden', en: 'Reports' },
    control: { de: 'Bedienen', en: 'Controls' },
};

/** The page recipe of one room in `layout` (see RoomLayout). */
export function roomRecipeFor(
    recipe: DashboardRecipe,
    ctx: RecipeContext,
    room: string,
    layout: RoomLayout = DEFAULT_ROOM_LAYOUT,
): DashboardRecipe {
    const plan = roomPlan(recipe, ctx, room);
    const need = (group: string) => ({ kind: 'room' as const, recipe: recipe.id, group });
    const thermostats: RecipeSlot = {
        id: 'thermostats',
        label: T.heating,
        need: need('thermostats'),
        many: true,
        widget: 'device',
        icon: 'Thermometer',
    };
    const sections: RecipeSection[] = [];

    if (layout === 'status') {
        // Left: the room's climate, one compact row each; right: what is open or on.
        const climate: RecipeSlot[] = [];
        const compact = { layout: 'compact', height: COMPACT_PX, stack: 'climate', tileSpan: 2 };
        // The thermostat shows the actual temperature itself.
        if (plan.temperature && !plan.thermostats.length)
            climate.push({
                id: 'temperature',
                label: T.temperature,
                need: need('temperature'),
                widget: 'value',
                icon: 'mdi:thermometer',
                ...compact,
            });
        if (plan.humidity)
            climate.push({
                id: 'humidity',
                label: T.humidity,
                need: need('humidity'),
                widget: 'value',
                icon: 'mdi:water-percent',
                ...compact,
            });
        if (plan.thermostats.length) climate.push({ ...thermostats, ...compact });
        const band: RecipeSlot[] = [...climate];
        // One row per reading and per thermostat (the thermostat slot makes one widget each).
        const rows = Math.max(2, climate.length - (plan.thermostats.length ? 1 : 0) + plan.thermostats.length);
        if (plan.groups.length)
            band.push({
                id: 'state',
                label: T.state,
                need: need('*'),
                many: true,
                widget: 'statusoverview',
                tileSpan: 2,
                height: rows * COMPACT_PX + (rows - 1) * 8,
                options: { catWindow: true, catAlarm: true, catLight: true, showTitle: false },
            });
        const count = plan.groups.reduce((a, g) => a + g.items.length, 0);
        // A small room: its tiles follow the state in the same band, beside it while there is room.
        const small = count > 0 && count < LARGE_ROOM_ROWS;
        if (small) band.push({ id: 'all', label: room, need: need('*'), many: true, widget: 'tiles' });
        if (band.length) sections.push({ id: 'state', title: T.state, header: false, slots: band });
        if (count && !small)
            sections.push({
                id: 'list',
                title: room,
                layout: 'columns',
                header: false,
                slots: [
                    {
                        id: 'all',
                        label: room,
                        need: need('*'),
                        many: true,
                        widget: 'list',
                        groupBy: 'group',
                        icon: 'House',
                        options: { showTitle: false },
                    },
                ],
            });
        return { ...recipe, sections };
    }

    if (layout === 'split') {
        // Left column: what the room reports; the other columns: what is operated.
        const left: RecipeSlot[] = [];
        if (plan.thermostats.length) left.push({ ...thermostats, column: 0 });
        if (plan.groups.some((g) => !isControl(g)))
            left.push({
                id: 'report',
                label: T.report,
                need: need('report'),
                many: true,
                widget: 'list',
                groupBy: 'group',
                icon: 'Eye',
                column: 0,
                options: { showTitle: false },
            });
        const right: RecipeSlot[] = plan.groups.some((g) => isControl(g))
            ? [
                  {
                      id: 'control',
                      label: T.control,
                      need: need('control'),
                      many: true,
                      widget: 'list',
                      groupBy: 'group',
                      icon: 'SlidersHorizontal',
                      options: { showTitle: false },
                  },
              ]
            : [];
        sections.push({ id: 'split', title: room, layout: 'columns', header: false, slots: [...left, ...right] });
        return { ...recipe, sections };
    }

    // lists
    const climate = recipe.sections.find((s) => s.id === 'climate');
    if (plan.thermostats.length)
        sections.push({
            id: 'climate',
            title: climate?.title ?? { de: 'Klima', en: 'Climate' },
            icon: 'Thermometer',
            header: false,
            slots: [thermostats],
        });
    if (plan.groups.length)
        sections.push({
            id: 'lists',
            title: room,
            layout: 'columns',
            header: false,
            slots: plan.groups.map((g) => ({
                id: roomSlotId(g.key),
                label: g.title,
                need: need(g.key),
                many: true,
                widget: 'list',
                icon: g.icon,
            })),
        });
    return { ...recipe, sections };
}

/** Whether `room` has anything to show. */
export function roomHasContent(recipe: DashboardRecipe, ctx: RecipeContext, room: string): boolean {
    const plan = roomPlan(recipe, ctx, room);
    return plan.thermostats.length > 0 || plan.groups.some((g) => g.items.length > 0);
}
