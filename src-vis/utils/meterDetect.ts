/**
 * Meters and site power in the object tree, for the dashboard recipes
 * (utils/dashboardRecipes). Gas, water and electricity meters are no devices the
 * type-detector knows: they are a counter state somewhere — an adapter's
 * (sehybrid `meter.1.mImportedWh`), a script's (`0_userdata.0.Gas.Zaehlerstand`) or a
 * camera reader's over MQTT (`mqtt.0.gasmeter.main.value`, no unit, no role).
 *
 * A recipe asks for the counter only: "today", "this month" and "now" are computed
 * from it and its history, so states that already hold such a period are no
 * candidates. Every candidate carries a score and the reasons for it; the recipe
 * resolver turns them into found / ambiguous / missing.
 *
 * Pure: takes the object map, returns candidates.
 */

import { objectName, type DetectObject } from './deviceDetect';
import { SITE_ADAPTERS } from './powerMeters';

export type Medium = 'gas' | 'water' | 'electricity' | 'heat';
/** What an electricity counter counts. `consumption` = one device (a plug's counter). */
export type EnergyFlow = 'import' | 'export' | 'pv' | 'battery' | 'consumption';
export type SitePower = 'pv' | 'home' | 'grid' | 'battery';

export interface MeterCandidate {
    id: string;
    name: string;
    medium: Medium;
    /** Electricity only. */
    flow?: EnergyFlow;
    unit?: string;
    /** A history adapter records it: periods can be computed. */
    logged: boolean;
    score: number;
    reasons: string[];
    /** A state next to the counter that already carries the current rate (m³/h, l/min, kW). */
    rateId?: string;
}

export interface PowerCandidate {
    id: string;
    name: string;
    source: SitePower;
    unit?: string;
    logged: boolean;
    score: number;
    reasons: string[];
}

type Objects = Record<string, DetectObject>;

/** Adapters whose states are aggregates of other states (periods, costs), never a meter. */
const AGGREGATOR_ADAPTERS = new Set(['sourceanalytix', 'statistics', 'history', 'influxdb', 'sql']);

/** A state that already holds a period or a part of one — AURA computes those itself. */
const PERIOD =
    /heute|today|gestern|yesterday|woche|week|monat|month|jahr|year|day|tag|daily|session|last\d|quart|nacht|night|zapfung|schnitt|average|avg|berechnet|forecast|prognose|remaining|available|maximum|rated|limit|plan|charged|target/i;

/** Phases of a three-phase meter: the total next to them is enough. */
const PHASE = /(?:^|[._\s-]|wh|energy|power)(?:l[123]|phase_?[123abc]|[abc])$/i;

const GAS = /(?:^|[^a-z])(?:erd)?gas(?!t)|gasmeter|gaszaehler|gaszähler/i;
const WATER = /wasser|water|h2o/i;
const HEAT = /w(?:ä|ae)rmemenge|heat ?meter|fernw(?:ä|ae)rme/i;
/**
 * States whose meaning an adapter fixes, so no rule has to guess it (evcc's grid power
 * has neither unit nor a telling role). Path below the instance.
 */
const KNOWN_STATES: { adapter: string; path: RegExp; power?: SitePower; meter?: EnergyFlow }[] = [
    { adapter: 'evcc', path: /^status\.pvPower$/, power: 'pv' },
    { adapter: 'evcc', path: /^status\.homePower$/, power: 'home' },
    { adapter: 'evcc', path: /^status\.(Grid\.Power|gridPower)$/, power: 'grid' },
    { adapter: 'evcc', path: /^status\.(Battery\.Power|batteryPower)$/, power: 'battery' },
    { adapter: 'evcc', path: /^status\.Grid\.Energy$/, meter: 'import' },
    { adapter: 'evcc', path: /^status\.Grid\.ReturnEnergy$/, meter: 'export' },
    { adapter: 'evcc', path: /^status\.pvEnergy$/, meter: 'pv' },
    { adapter: 'sehybrid', path: /^meter\.1\.mPower$/, power: 'grid' },
    { adapter: 'sehybrid', path: /^inverter\.acPower$/, power: 'pv' },
    { adapter: 'sehybrid', path: /^meter\.1\.mImportedWh$/, meter: 'import' },
    { adapter: 'sehybrid', path: /^meter\.1\.mExportedWh$/, meter: 'export' },
    { adapter: 'sehybrid', path: /^inverter\.acEnergyWh$/, meter: 'pv' },
];

function knownState(id: string): (typeof KNOWN_STATES)[number] | undefined {
    const m = /^([^.]+)\.\d+\.(.+)$/.exec(id);
    if (!m) return undefined;
    return KNOWN_STATES.find((k) => k.adapter === m[1] && k.path.test(m[2]));
}

/** The state's adapter instance is switched off: its values are stale. */
function instanceOff(objects: Objects, id: string): boolean {
    const m = /^([^.]+\.\d+)\./.exec(id);
    if (!m) return false;
    const inst = objects[`system.adapter.${m[1]}`];
    return inst?.common?.enabled === false;
}

/** Path below the instance plus own name: where a period shows (`status.last24h.energy`). */
function periodText(objects: Objects, id: string, lang: string): string {
    const m = /^[^.]+\.\d+\.(.+)$/.exec(id);
    return `${m ? m[1] : id} ${objectName(objects[id], lang)}`;
}

const COUNTER_WORD = /z(?:ä|ae)hler|meter|counter|stand|total|lifetime|gesamt/i;

function lastSeg(id: string): string {
    return id.slice(id.lastIndexOf('.') + 1);
}

function parentOf(id: string): string {
    const i = id.lastIndexOf('.');
    return i < 0 ? '' : id.slice(0, i);
}

/** Recorded by a history adapter (history, influxdb, sql). */
export function isLogged(obj: DetectObject | undefined): boolean {
    const custom = obj?.common?.custom as Record<string, { enabled?: boolean } | null> | undefined;
    if (!custom) return false;
    return Object.entries(custom).some(([k, v]) => !!v?.enabled && /^(history|influxdb|sql)\.\d+$/.test(k));
}

/** id, own name and the names of channel and device above it — the text the rules read. */
function contextText(objects: Objects, id: string, lang: string): string {
    const parts = [id, objectName(objects[id], lang)];
    let p = parentOf(id);
    for (let i = 0; i < 3 && p; i++, p = parentOf(p)) {
        const o = objects[p];
        if (o && (o.type === 'channel' || o.type === 'device' || o.type === 'folder')) parts.push(objectName(o, lang));
    }
    return parts.join(' ');
}

function displayName(objects: Objects, id: string, lang: string): string {
    const own = objectName(objects[id], lang) || lastSeg(id);
    // The device names the thing ("Kühlschrank"); its channel is often just "Relay0".
    let device = '';
    let channel = '';
    let p = parentOf(id);
    for (let i = 0; i < 3 && p; i++, p = parentOf(p)) {
        const o = objects[p];
        if (o?.type === 'device' && !device) device = objectName(o, lang);
        if (o?.type === 'channel' && !channel) channel = objectName(o, lang);
    }
    const n = device || channel;
    return n && n !== own && !own.includes(n) ? `${n} ${own}` : own;
}

/** Common checks for a readable number that is no setting and no aggregate. */
function plainNumber(id: string, obj: DetectObject): boolean {
    const c = obj.common ?? {};
    if (obj.type !== 'state') return false;
    if (c.read === false) return false;
    if (c.type && c.type !== 'number') return false;
    const role = String(c.role ?? '').toLowerCase();
    if (role.startsWith('level') || role.startsWith('indicator') || role.startsWith('switch')) return false;
    if (role.startsWith('value.fill') || role.startsWith('value.time') || role.startsWith('date')) return false;
    const adapter = id.slice(0, id.indexOf('.'));
    if (adapter === 'system' || AGGREGATOR_ADAPTERS.has(adapter)) return false;
    return true;
}

const ELECTRIC_UNITS = new Set(['wh', 'kwh', 'mwh']);
const VOLUME_UNITS = new Set(['m³', 'm3']);
const LITRE_UNITS = new Set(['l']);

function childStates(objects: Objects): Map<string, string[]> {
    const index = new Map<string, string[]>();
    for (const [id, o] of Object.entries(objects)) {
        if (o.type !== 'state') continue;
        const p = parentOf(id);
        const list = index.get(p);
        if (list) list.push(id);
        else index.set(p, [id]);
    }
    return index;
}

function rateSibling(
    objects: Objects,
    children: Map<string, string[]>,
    id: string,
    medium: Medium,
): string | undefined {
    const parent = parentOf(id);
    if (!parent) return undefined;
    const units = medium === 'water' ? /^(l\/min|l\/h|m³\/h|m3\/h)$/i : /^(m³\/h|m3\/h|kw)$/i;
    for (const sid of children.get(parent) ?? []) {
        const o = objects[sid];
        const unit = String(o.common?.unit ?? '').trim();
        const role = String(o.common?.role ?? '');
        if (role.startsWith('level')) continue;
        if (/peak|limit|continuous|rated/i.test(lastSeg(sid))) continue;
        if (units.test(unit)) return sid;
    }
    return undefined;
}

function electricFlow(role: string, text: string, siteAdapter: boolean): EnergyFlow {
    if (/batter|akku|storage|speicher/i.test(text)) return 'battery';
    if (/loadpoint|wallbox|charger|ladepunkt/i.test(text)) return 'consumption';
    if (/einspeis|export|feed.?in|zur(?:ü|ue)ck|returned/i.test(text)) return 'export';
    if (
        /(?:^|[^a-z])pv|solar|inverter|wechselrichter|ertrag|yield|erzeugung|production|lifetimedata|acenergy/i.test(
            text,
        )
    )
        return 'pv';
    if (/bezug|import|grid|netz/i.test(text)) return 'import';
    // Adapters that meter the site, without a word for the direction: the role tells.
    if (siteAdapter) return role.endsWith('.produced') ? 'pv' : 'import';
    return 'consumption';
}

/** Every state in `objects` that looks like the counter of a gas, water, electricity or heat meter. */
export function findMeters(objects: Objects, lang = 'de'): MeterCandidate[] {
    const out: MeterCandidate[] = [];
    let children: Map<string, string[]> | undefined;
    for (const [id, obj] of Object.entries(objects)) {
        if (!plainNumber(id, obj) || instanceOff(objects, id)) continue;
        // AURA's own results (an Amortisation widget's exportedKwh) are no meter.
        if (/^aura\.\d+\.payback\./.test(id)) continue;
        const known = knownState(id);
        if (known && !known.meter) continue;
        const leaf = lastSeg(id);
        if (!known && PHASE.test(leaf)) continue;
        const own = `${leaf} ${objectName(obj, lang)}`;
        if (!known && PERIOD.test(periodText(objects, id, lang))) continue;

        const c = obj.common ?? {};
        const role = String(c.role ?? '').toLowerCase();
        const unit = String(c.unit ?? '').trim();
        const u = unit.toLowerCase();
        const text = contextText(objects, id, lang);
        const adapter = id.slice(0, id.indexOf('.'));
        const siteAdapter = SITE_ADAPTERS.has(adapter);
        const reasons: string[] = [];
        let medium: Medium | undefined;
        let score = 10;

        if (known) {
            medium = 'electricity';
            reasons.push(`bekannter Datenpunkt von ${adapter}`);
            score += 6;
        } else if (role === 'value.gas' || role.startsWith('value.gas.')) {
            medium = 'gas';
            reasons.push('Rolle value.gas');
            score += 4;
        } else if (role === 'value.water' || role.startsWith('value.water.')) {
            medium = 'water';
            reasons.push('Rolle value.water');
            score += 4;
        } else if (VOLUME_UNITS.has(u)) {
            if (GAS.test(text)) medium = 'gas';
            else if (WATER.test(text)) medium = 'water';
            else continue;
            reasons.push(`Einheit ${unit}, Name`);
        } else if (LITRE_UNITS.has(u)) {
            if (!WATER.test(text)) continue;
            medium = 'water';
            reasons.push(`Einheit ${unit}, Name`);
        } else if (ELECTRIC_UNITS.has(u)) {
            // A gas counter converted to kWh, a heat meter, else electricity.
            if (GAS.test(text)) medium = 'gas';
            else if (HEAT.test(text)) medium = 'heat';
            else if (role.startsWith('value.energy') || role.startsWith('value.power.consumption') || siteAdapter)
                medium = 'electricity';
            else continue;
            reasons.push(`Einheit ${unit}`);
        } else if (!unit) {
            // No unit at all (an MQTT camera reader): only with a clear name.
            if (!/value|total|z(?:ä|ae)hlerstand|counter|reading/i.test(leaf)) continue;
            if (GAS.test(text) && /meter|z(?:ä|ae)hler/i.test(text)) medium = 'gas';
            else if (WATER.test(text) && /meter|z(?:ä|ae)hler/i.test(text)) medium = 'water';
            else continue;
            reasons.push('ohne Einheit, nur Name');
            score -= 4;
        } else {
            continue;
        }

        if (unit) score += 2;
        const logged = isLogged(obj);
        if (logged) {
            score += 3;
            reasons.push('wird aufgezeichnet');
        }
        if (COUNTER_WORD.test(own)) {
            score += 2;
            reasons.push('heißt Zähler/Stand');
        }
        // Gas in m³ is what the meter shows; a kWh copy next to it is a conversion.
        if (medium === 'gas' && ELECTRIC_UNITS.has(u)) score -= 1;

        const cand: MeterCandidate = {
            id,
            name: displayName(objects, id, lang),
            medium,
            unit: unit || undefined,
            logged,
            score,
            reasons,
        };
        if (medium === 'electricity') {
            cand.flow = known?.meter ?? electricFlow(role, text, siteAdapter);
            if (siteAdapter) {
                cand.score += 3;
                cand.reasons.push(`Anlagen-Adapter ${adapter}`);
            }
        }
        // Electricity has its "now" in the site power (findSitePower), not next to the counter.
        if (medium === 'gas' || medium === 'water') {
            const rate = rateSibling(objects, (children ??= childStates(objects)), id, medium);
            if (rate) cand.rateId = rate;
        }
        out.push(cand);
    }
    return out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

const POWER_RULES: [SitePower, RegExp][] = [
    ['battery', /batter|akku|storage|speicher/i],
    ['grid', /grid|netz|bezug|einspeis/i],
    ['pv', /(?:^|[^a-z])pv|solar|photovolt|inverter|wechselrichter|erzeugung|production|dc.?leistung/i],
    ['home', /home|house|haus|gesamtverbrauch|eigenverbrauch|consumption|verbrauch/i],
];

/** Live power of the site (PV, house, grid, battery) — not of single consumers. */
export function findSitePower(objects: Objects, lang = 'de'): PowerCandidate[] {
    const out: PowerCandidate[] = [];
    for (const [id, obj] of Object.entries(objects)) {
        if (!plainNumber(id, obj) || instanceOff(objects, id)) continue;
        const adapter = id.slice(0, id.indexOf('.'));
        const siteAdapter = SITE_ADAPTERS.has(adapter);
        const known = knownState(id);
        if (known?.power) {
            out.push({
                id,
                name: displayName(objects, id, lang),
                source: known.power,
                unit: String(obj.common?.unit ?? '').trim() || undefined,
                logged: isLogged(obj),
                score: 20 + (isLogged(obj) ? 1 : 0),
                reasons: [`bekannter Datenpunkt von ${adapter}`],
            });
            continue;
        }
        if (known) continue;
        // Single consumers (a Shelly plug) are no site power; scripts and aliases may be.
        if (!siteAdapter && !['0_userdata', 'javascript', 'alias'].includes(adapter)) continue;
        const c = obj.common ?? {};
        const unit = String(c.unit ?? '').trim();
        const role = String(c.role ?? '').toLowerCase();
        if (!/^(w|kw)$/i.test(unit)) continue;
        const leaf = lastSeg(id);
        if (PHASE.test(leaf)) continue;
        if (/max|min|peak|limit|continuous|rated|forecast|prognose|ueberschuss|überschuss|surplus|residual/i.test(leaf))
            continue;
        // The state's own words first (Photovoltaik.HausGesamtverbrauch is the house), then the path.
        const own = `${leaf} ${objectName(obj, lang)}`;
        const rule = POWER_RULES.find(([, re]) => re.test(own)) ?? POWER_RULES.find(([, re]) => re.test(id));
        if (!rule) continue;
        const reasons: string[] = [];
        let score = 10;
        if (siteAdapter) {
            score += 3;
            reasons.push(`Anlagen-Adapter ${adapter}`);
        }
        if (role.startsWith('value.power')) score += 2;
        const logged = isLogged(obj);
        if (logged) {
            score += 1;
            reasons.push('wird aufgezeichnet');
        }
        // The W copy beats a kW copy of the same value (scripts often write both).
        if (/^kw$/i.test(unit)) score -= 1;
        out.push({ id, name: displayName(objects, id, lang), source: rule[0], unit, logged, score, reasons });
    }
    return out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
