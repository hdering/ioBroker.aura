/**
 * Power meters in the object tree — the "known list" the evcc energy bar imports
 * its consumers from. Every adapter that meters a device (Shelly, Tasmota,
 * FRITZ!DECT, Homematic, Zigbee, Tuya …) publishes a state with role
 * `value.power*` or unit W/kW; that is the list, no catalogue to maintain.
 *
 * Pure: takes object-view rows, returns candidates. The caller fetches.
 */

export interface MeterObject {
    _id: string;
    type?: string;
    common?: {
        name?: string | Record<string, string>;
        role?: string;
        unit?: string;
        type?: string;
        read?: boolean;
        members?: string[];
    };
}

export interface PowerMeter {
    id: string;
    /** Device or channel name — "Power" alone says nothing. */
    name: string;
    room?: string;
    unit?: string;
    /** Icon name guessed from the name, undefined = default plug. */
    icon?: string;
}

/**
 * Adapters whose power states are the site itself (inverters, house meters,
 * evcc): those already fill PV, grid, battery and house, they are no consumers.
 * Shelly and Modbus stay in — they meter single devices just as often.
 */
export const SITE_ADAPTERS = new Set([
    'evcc',
    'sma-em',
    'sma',
    'smaevcharger',
    'fronius',
    'e3dc',
    'e3dc-rscp',
    'solaredge',
    'sehybrid',
    'kostal',
    'kostalpiko',
    'senec',
    'sonnen',
    'growatt',
    'goodwe',
    'huawei-solar',
    'solarmanager',
    'solarwetter',
    'victron',
    'victronenergy',
    'tibberlink',
    // calculated flows, no meters of their own
    'energiefluss',
    'energiefluss-erweitert',
]);

function nameOf(obj: MeterObject | undefined): string {
    const n = obj?.common?.name;
    if (!n) return '';
    if (typeof n === 'string') return n;
    return n.de ?? n.en ?? Object.values(n)[0] ?? '';
}

/** A state that carries a power reading (not an energy counter, not a setpoint). */
export function isPowerState(obj: MeterObject): boolean {
    const c = obj.common ?? {};
    if (c.read === false) return false;
    if (c.type && c.type !== 'number') return false;
    const role = (c.role ?? '').toLowerCase();
    const unit = (c.unit ?? '').trim();
    // value.power.consumption / .produced are kWh counters despite the prefix.
    if (/^value\.power\.(consumption|produced|reactive)/.test(role)) return false;
    if (/^level\./.test(role)) return false;
    if (/wh$/i.test(unit) || /var$/i.test(unit)) return false;
    if (role === 'value.power' || role.startsWith('value.power.')) return true;
    return unit === 'W' || unit === 'kW';
}

/** Phase readings of a three-phase meter: the total next to them is enough. */
const PHASE = /(?:^|[._\s-])(?:l[123]|phase[_\s]?[abc123]|power[_\s]?[abc123]|[abc]_?power)$/i;

const ICON_RULES: [RegExp, string][] = [
    [/w(ä|ae)rmepumpe|heat ?pump/i, 'Fan'],
    [/wasch|washer|washing/i, 'WashingMachine'],
    [/trockner|dryer/i, 'Wind'],
    [/sp(ü|ue)l|geschirr|dishwasher/i, 'Droplets'],
    [/k(ü|ue)hl|gefrier|fridge|freezer|refrigerator/i, 'Refrigerator'],
    [/mikrowelle|microwave/i, 'Microwave'],
    [/herd|backofen|ofen\b|oven|stove|kochfeld|induktion/i, 'CookingPot'],
    [/kaffee|coffee|espresso/i, 'Coffee'],
    [/\btv\b|fernseh|television/i, 'Tv'],
    [/server|\bnas\b/i, 'Server'],
    [/router|\bswitch\b.*netz|network/i, 'Router'],
    [/\bpc\b|computer|rechner|monitor|b(ü|ue)ro|desk/i, 'Monitor'],
    [/drucker|printer/i, 'Printer'],
    [/konsole|playstation|xbox|gaming/i, 'Gamepad2'],
    [/klima|air ?con/i, 'AirVent'],
    [/l(ü|ue)ft|ventilat|\bfan\b/i, 'Fan'],
    [/sauna/i, 'Flame'],
    [/heiz|heater|radiator|boiler|warmwasser/i, 'Heater'],
    [/pool|pumpe|pump/i, 'Waves'],
    [/aquarium/i, 'Fish'],
    [/e-?bike|fahrrad/i, 'Bike'],
    [/wallbox|\bauto\b|\bcar\b/i, 'Car'],
    [/lampe|licht|leuchte|light|lamp/i, 'Lightbulb'],
];

export function guessConsumerIcon(text: string): string | undefined {
    return ICON_RULES.find(([re]) => re.test(text))?.[1];
}

/**
 * The power meters among `objects`, named after their device, with room and a
 * guessed icon. `exclude` holds ids that are already in use (the site's own
 * datapoints, consumers already in the list).
 */
export function findPowerMeters(objects: MeterObject[], enums: MeterObject[], exclude: Set<string>): PowerMeter[] {
    const byId = new Map(objects.map((o) => [o._id, o]));
    const roomOf = new Map<string, string>();
    for (const e of enums) {
        if (!e._id.startsWith('enum.rooms.')) continue;
        const label = nameOf(e) || e._id.slice('enum.rooms.'.length);
        for (const m of e.common?.members ?? []) if (!roomOf.has(m)) roomOf.set(m, label);
    }

    const out: PowerMeter[] = [];
    for (const obj of objects) {
        if (obj.type !== 'state' || exclude.has(obj._id)) continue;
        const parts = obj._id.split('.');
        if (parts[0] === 'system' || SITE_ADAPTERS.has(parts[0])) continue;
        if (!isPowerState(obj)) continue;
        if (PHASE.test(parts[parts.length - 1])) continue;

        // Named after the device above the state (a Shelly's channel is "Relay0"),
        // else the channel, else the state itself (a free 0_userdata datapoint).
        let device = '';
        let channel = '';
        let room: string | undefined;
        for (let i = parts.length; i >= 2; i--) {
            const pid = parts.slice(0, i).join('.');
            room ??= roomOf.get(pid);
            if (i === parts.length) continue;
            const p = byId.get(pid);
            if (p?.type === 'device' && !device) device = nameOf(p);
            if (p?.type === 'channel' && !channel) channel = nameOf(p);
        }
        const own = nameOf(obj) || parts[parts.length - 1];
        // "Kaffeemaschine Leistung" → "Kaffeemaschine": the bracket is a power anyway.
        const name = device || channel || own.replace(/[\s_-]+(leistung|power|watt|w)$/i, '') || own;
        out.push({
            id: obj._id,
            name,
            room,
            unit: obj.common?.unit,
            // The room is no hint: a lamp in the office is no computer.
            icon: guessConsumerIcon(`${name} ${channel} ${own}`),
        });
    }
    return out;
}
