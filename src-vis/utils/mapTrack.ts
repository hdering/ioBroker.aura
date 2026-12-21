import { auraUrl } from './basePath';
import { extractLatLon, haversineKm, type LatLon } from './geo';

/**
 * Lines on the map widget: recorded tracks (a points list from a datapoint or the
 * history of a position datapoint, #410) and computed routes between two markers
 * (#790). Pure helpers only — the widget does the fetching lifecycle.
 */

export interface TrackPoint {
    pos: LatLon;
    /** Epoch ms, when the source carries a time stamp. */
    ts?: number;
    /** Speed in km/h, when the source carries one. */
    speed?: number;
    /** Position accuracy in metres, when the source carries one. */
    accuracy?: number;
}

export interface ParsedTrack {
    points: TrackPoint[];
    /** `name` / `title` / `label` of the track object, if any. */
    name?: string;
    /** `lineColor` / `color` of the track object, if any. */
    color?: string;
}

const POINT_LIST_KEYS = ['points', 'track', 'trackpoints', 'path', 'positions', 'coordinates', 'route', 'data'];
const TS_KEYS = ['timestamp', 'ts', 'time', 'date', 'datetime', 'lc'];
const SPEED_KEYS = ['speed', 'velocity', 'spd'];
const ACCURACY_KEYS = ['accuracy', 'acc', 'hdop'];

function num(v: unknown): number | undefined {
    if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
    if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v.replace(',', '.'));
        return Number.isFinite(n) ? n : undefined;
    }
    return undefined;
}

function pickNum(obj: Record<string, unknown>, keys: string[]): number | undefined {
    for (const k of keys) {
        const n = num(obj[k]);
        if (n !== undefined) return n;
    }
    return undefined;
}

/** Epoch ms from a number (s or ms) or a date string. */
function toTs(v: unknown): number | undefined {
    if (typeof v === 'number' && Number.isFinite(v)) return v < 1e11 ? v * 1000 : v;
    if (typeof v === 'string' && v.trim()) {
        const n = Number(v);
        if (Number.isFinite(n)) return toTs(n);
        const d = Date.parse(v);
        return Number.isFinite(d) ? d : undefined;
    }
    return undefined;
}

function getPath(obj: unknown, path: string): unknown {
    return path
        .split('.')
        .filter(Boolean)
        .reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
}

/** Reads time/speed/accuracy off a point object; positions go through extractLatLon. */
function pointFrom(raw: unknown, latPath?: string, lonPath?: string): TrackPoint | null {
    const pos = extractLatLon(raw, latPath, lonPath);
    if (!pos) return null;
    const p: TrackPoint = { pos };
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        const obj = raw as Record<string, unknown>;
        for (const k of TS_KEYS) {
            const ts = toTs(obj[k]);
            if (ts !== undefined) {
                p.ts = ts;
                break;
            }
        }
        const speed = pickNum(obj, SPEED_KEYS);
        if (speed !== undefined) p.speed = speed;
        const acc = pickNum(obj, ACCURACY_KEYS);
        if (acc !== undefined) p.accuracy = acc;
    }
    return p;
}

/** GeoJSON LineString / MultiLineString / Feature / FeatureCollection → [lat, lon] points. */
function fromGeoJson(val: Record<string, unknown>): TrackPoint[] | null {
    const type = val.type;
    if (type === 'FeatureCollection' && Array.isArray(val.features)) {
        const all = (val.features as unknown[]).flatMap((f) =>
            f && typeof f === 'object' ? (fromGeoJson(f as Record<string, unknown>) ?? []) : [],
        );
        return all;
    }
    if (type === 'Feature' && val.geometry && typeof val.geometry === 'object') {
        return fromGeoJson(val.geometry as Record<string, unknown>);
    }
    const lonLat = (c: unknown): TrackPoint | null => {
        if (!Array.isArray(c) || c.length < 2) return null;
        const lon = num(c[0]);
        const lat = num(c[1]);
        return lat !== undefined && lon !== undefined ? { pos: [lat, lon] } : null;
    };
    if (type === 'LineString' && Array.isArray(val.coordinates)) {
        return (val.coordinates as unknown[]).map(lonLat).filter((p): p is TrackPoint => !!p);
    }
    if (type === 'MultiLineString' && Array.isArray(val.coordinates)) {
        return (val.coordinates as unknown[])
            .flatMap((line) => (Array.isArray(line) ? line : []))
            .map(lonLat)
            .filter((p): p is TrackPoint => !!p);
    }
    return null;
}

/**
 * Parses a track from a datapoint value. Accepted shapes:
 *  - an array of points (`{lat, lon, …}`, `[lat, lon]`, `"lat,lon"`)
 *  - an object holding such an array under `pointsPath` or a well-known key
 *    (`points`, `track`, `path`, `positions`, `coordinates`, …), plus optional
 *    `name` and `lineColor`
 *  - GeoJSON (LineString / MultiLineString / Feature / FeatureCollection, [lon, lat])
 *  - a JSON string of any of the above
 */
export function parseTrack(raw: unknown, pointsPath?: string, latPath?: string, lonPath?: string): ParsedTrack {
    let val: unknown = raw;
    if (typeof val === 'string') {
        try {
            val = JSON.parse(val);
        } catch {
            return { points: [] };
        }
    }
    let list: unknown = val;
    let name: string | undefined;
    let color: string | undefined;
    if (val && typeof val === 'object' && !Array.isArray(val)) {
        const obj = val as Record<string, unknown>;
        const geo = fromGeoJson(obj);
        const props =
            obj.type === 'Feature' && obj.properties && typeof obj.properties === 'object'
                ? (obj.properties as Record<string, unknown>)
                : obj;
        const n = props.name ?? props.title ?? props.label;
        if (typeof n === 'string' && n.trim()) name = n.trim();
        const c = props.lineColor ?? props.color ?? props.stroke;
        if (typeof c === 'string' && c.trim()) color = c.trim();
        if (geo) return { points: geo, name, color };
        if (pointsPath?.trim()) list = getPath(obj, pointsPath.trim());
        else list = POINT_LIST_KEYS.map((k) => obj[k]).find(Array.isArray);
    }
    if (!Array.isArray(list)) return { points: [], name, color };
    const points = list.map((p) => pointFrom(p, latPath, lonPath)).filter((p): p is TrackPoint => !!p);
    return { points, name, color };
}

/**
 * Turns the history of a position datapoint (JSON object or "lat,lon" string per
 * entry) into track points, oldest first. Consecutive identical positions collapse
 * into the first one, so a parked car does not stack hundreds of dots.
 */
export function historyToTrack(
    entries: { ts: number; val: unknown }[],
    latPath?: string,
    lonPath?: string,
): TrackPoint[] {
    const out: TrackPoint[] = [];
    const sorted = [...entries].sort((a, b) => a.ts - b.ts);
    for (const e of sorted) {
        let raw: unknown = e.val;
        if (typeof raw === 'string') {
            const s = raw.trim();
            if (s.startsWith('{') || s.startsWith('[')) {
                try {
                    raw = JSON.parse(s);
                } catch {
                    continue;
                }
            }
        }
        const p = pointFrom(raw, latPath, lonPath);
        if (!p) continue;
        if (p.ts === undefined) p.ts = e.ts;
        pushCollapsed(out, p);
    }
    return out;
}

const samePos = (a: TrackPoint | undefined, b: TrackPoint): boolean =>
    !!a && a.pos[0] === b.pos[0] && a.pos[1] === b.pos[1];

/** Pushes a point, keeping only the first and the last of a run at one place: a
 *  parked car does not stack hundreds of dots, but the run still knows how long it
 *  lasted (the stay detection needs both ends). */
function pushCollapsed(out: TrackPoint[], p: TrackPoint): void {
    const n = out.length;
    if (samePos(out[n - 1], p) && samePos(out[n - 2], p)) out[n - 1] = p;
    else out.push(p);
}

/** Appends a live position to a track unless it is older than the track's end. At
 *  the track's last place it only moves the end of that run forward in time. */
export function appendLivePoint(track: TrackPoint[], live: TrackPoint | null): TrackPoint[] {
    if (!live) return track;
    const last = track[track.length - 1];
    if (last?.ts !== undefined && live.ts !== undefined && live.ts <= last.ts) return track;
    if (samePos(last, live) && live.ts === undefined) return track;
    const out = [...track];
    pushCollapsed(out, live);
    return out;
}

// ── Track from two datapoints (#1121) ─────────────────────────────────────────

/** Readings of latitude and longitude this close together belong to one position fix. */
export const LATLON_MERGE_MS = 2000;

interface CoordReading {
    ts: number;
    which: 0 | 1;
    v: number;
}

function coordReadings(entries: { ts: number; val: unknown }[], which: 0 | 1): CoordReading[] {
    const limit = which === 0 ? 90 : 180;
    const out: CoordReading[] = [];
    for (const e of entries) {
        const v = num(e.val);
        if (v === undefined || Math.abs(v) > limit || !Number.isFinite(e.ts)) continue;
        out.push({ ts: e.ts, which, v });
    }
    return out;
}

/**
 * Track points from the separate histories of a latitude and a longitude datapoint
 * (places, Life360, vehicle adapters write them apart). The two are rarely written in the
 * same millisecond, so readings within `windowMs` of each other form one fix with the last
 * value of each from that window — no point out of a new latitude and the old longitude.
 * A fix closes early when the same coordinate comes again (the other did not change). A
 * coordinate that is not in the history in a fix (recorded on change only) keeps its last
 * known value; points start once both are known — pass the last reading before the window
 * with the entries so the track has its start.
 */
export function mergeLatLonHistory(
    lat: { ts: number; val: unknown }[],
    lon: { ts: number; val: unknown }[],
    windowMs = LATLON_MERGE_MS,
): TrackPoint[] {
    const all = [...coordReadings(lat, 0), ...coordReadings(lon, 1)].sort((a, b) => a.ts - b.ts || a.which - b.which);
    const out: TrackPoint[] = [];
    const cur: [number | undefined, number | undefined] = [undefined, undefined];
    let i = 0;
    while (i < all.length) {
        const start = all[i].ts;
        const seen: [boolean, boolean] = [false, false];
        let ts = start;
        while (i < all.length && all[i].ts - start <= windowMs && !seen[all[i].which]) {
            const r = all[i];
            seen[r.which] = true;
            cur[r.which] = r.v;
            ts = r.ts;
            i++;
        }
        if (cur[0] !== undefined && cur[1] !== undefined) pushCollapsed(out, { pos: [cur[0], cur[1]], ts });
    }
    return out;
}

/**
 * The live position from the current values of the two datapoints, or null while it is not
 * settled: one of them was just written and the other is still due (within `windowMs`) —
 * otherwise the track would show a moment of new latitude with the old longitude.
 */
export function liveLatLonPoint(
    lat: { ts?: number; val: unknown } | undefined,
    lon: { ts?: number; val: unknown } | undefined,
    now = Date.now(),
    windowMs = LATLON_MERGE_MS,
): TrackPoint | null {
    const la = num(lat?.val);
    const lo = num(lon?.val);
    if (la === undefined || lo === undefined || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
    const tLa = lat?.ts ?? now;
    const tLo = lon?.ts ?? now;
    const newest = Math.max(tLa, tLo);
    if (Math.abs(tLa - tLo) > windowMs && now - newest < windowMs) return null;
    return { pos: [la, lo], ts: newest };
}

// ── Day window ────────────────────────────────────────────────────────────────

/** Local midnight-to-midnight window of the day `offset` days from `now` (0 = today). */
export function dayRange(offset: number, now = Date.now()): { start: number; end: number } {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offset);
    const start = d.getTime();
    d.setDate(d.getDate() + 1);
    return { start, end: d.getTime() };
}

/** Points of one day. Points without a time stamp cannot be placed and are kept. */
export function filterDay(points: TrackPoint[], start: number, end: number): TrackPoint[] {
    return points.filter((p) => p.ts === undefined || (p.ts >= start && p.ts < end));
}

// ── Simplification (#929) ─────────────────────────────────────────────────────

/**
 * At most `max` points of a track, chosen by Douglas-Peucker: first and last always stay, then the
 * points that bend the line most. Unlike cutting to the newest points the whole window keeps its
 * shape — a week of driving loses detail on the straights, not its first six days.
 *
 * Every point is ranked by the deviation at which Douglas-Peucker would keep it (capped by its
 * parent's, so the ranking nests), and the `max` best are kept in their original order — the
 * target count instead of a tolerance nobody can pick for every zoom level.
 */
export function simplifyTrack(points: TrackPoint[], max: number): TrackPoint[] {
    const n = points.length;
    if (n <= max || n <= 2) return points;
    if (max < 2) return [points[0], points[n - 1]];
    // Plane projection around the track: degrees of longitude shrink with the latitude.
    const k = Math.cos((points[0].pos[0] * Math.PI) / 180);
    const x = (i: number) => points[i].pos[1] * k;
    const y = (i: number) => points[i].pos[0];
    const rank = new Float64Array(n);
    rank[0] = Infinity;
    rank[n - 1] = Infinity;
    const stack: [number, number, number][] = [[0, n - 1, Infinity]];
    while (stack.length) {
        const [a, b, cap] = stack.pop()!;
        if (b - a < 2) continue;
        const ax = x(a);
        const ay = y(a);
        const dx = x(b) - ax;
        const dy = y(b) - ay;
        const len = Math.hypot(dx, dy);
        let best = a + 1;
        let bestD = -1;
        for (let i = a + 1; i < b; i++) {
            // Distance to the segment a–b; with a and b on the same spot (a round trip), to a.
            const d =
                len === 0 ? Math.hypot(x(i) - ax, y(i) - ay) : Math.abs(dx * (ay - y(i)) - dy * (ax - x(i))) / len;
            if (d > bestD) {
                bestD = d;
                best = i;
            }
        }
        const r = Math.min(bestD, cap);
        rank[best] = r;
        stack.push([a, best, r], [best, b, r]);
    }
    // The rank the max-th best point has; ties at that rank fill up in track order.
    const sorted = Array.from(rank).sort((p, q) => q - p);
    const cut = sorted[max - 1];
    let above = 0;
    for (let i = 0; i < n; i++) if (rank[i] > cut) above++;
    let ties = max - above;
    const out: TrackPoint[] = [];
    for (let i = 0; i < n; i++) {
        if (rank[i] > cut || (rank[i] === cut && ties-- > 0)) out.push(points[i]);
    }
    return out;
}

// ── Stays and trips (timeline) ───────────────────────────────────────────────

export interface StaySegment {
    kind: 'stay';
    start: number;
    end: number;
    /** Mean position of the stay. */
    center: LatLon;
}

export interface MoveSegment {
    kind: 'move';
    start: number;
    end: number;
    km: number;
    /** The points of the trip, from the last point of the stay before to the first of the stay after. */
    points: LatLon[];
}

export type TrackSegment = StaySegment | MoveSegment;

const distM = (a: LatLon, b: LatLon): number => haversineKm(a, b) * 1000;

function meanPos(points: TrackPoint[], from: number, to: number): LatLon {
    let la = 0;
    let lo = 0;
    for (let i = from; i <= to; i++) {
        la += points[i].pos[0];
        lo += points[i].pos[1];
    }
    const n = to - from + 1;
    return [la / n, lo / n];
}

/**
 * Splits a timed track into stays (at least `minStayMin` minutes within
 * `radiusM` metres of their centre) and the trips between them. Points without a
 * time stamp are ignored. Two stays at the same place with only a brief break
 * between them (a GPS outlier) merge, so one stray reading does not cut a stay in two.
 */
export function detectSegments(track: TrackPoint[], radiusM = 100, minStayMin = 10): TrackSegment[] {
    const pts = track.filter((p) => p.ts !== undefined).sort((a, b) => a.ts! - b.ts!);
    if (pts.length === 0) return [];
    const minMs = minStayMin * 60_000;

    // 1. Grow a cluster from each point; long enough ones become stays.
    const stays: { from: number; to: number; center: LatLon }[] = [];
    let i = 0;
    while (i < pts.length) {
        let j = i;
        let center = pts[i].pos;
        while (j + 1 < pts.length && distM(center, pts[j + 1].pos) <= radiusM) {
            j++;
            center = meanPos(pts, i, j);
        }
        if (pts[j].ts! - pts[i].ts! >= minMs) {
            const prev = stays[stays.length - 1];
            // Same place after only a brief break (a GPS outlier) → one stay. A real
            // round trip lasts longer and keeps both stays and the trip between.
            if (prev && distM(prev.center, center) <= radiusM && pts[i].ts! - pts[prev.to].ts! < minMs / 2) {
                prev.to = j;
                prev.center = meanPos(pts, prev.from, j);
            } else stays.push({ from: i, to: j, center });
            i = j + 1;
        } else i++;
    }

    // 2. Trips fill the gaps: before the first stay, between stays, after the last.
    const out: TrackSegment[] = [];
    const move = (from: number, to: number) => {
        if (to <= from) return;
        const points = pts.slice(from, to + 1).map((p) => p.pos);
        out.push({ kind: 'move', start: pts[from].ts!, end: pts[to].ts!, km: trackLengthKm(points), points });
    };
    let cursor = 0;
    for (const s of stays) {
        move(cursor, s.from);
        out.push({ kind: 'stay', start: pts[s.from].ts!, end: pts[s.to].ts!, center: s.center });
        cursor = s.to;
    }
    move(cursor, pts.length - 1);
    return out;
}

/** Compass bearing from a to b in degrees (0 = north, clockwise). */
export function bearingDeg(a: LatLon, b: LatLon): number {
    const toRad = (d: number) => (d * Math.PI) / 180;
    const [la1, lo1] = [toRad(a[0]), toRad(a[1])];
    const [la2, lo2] = [toRad(b[0]), toRad(b[1])];
    const y = Math.sin(lo2 - lo1) * Math.cos(la2);
    const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(lo2 - lo1);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Bearing of the last move of a track — skips a trailing run at one place, so a
 *  parked end still points the way the track arrived. */
export function endBearing(points: LatLon[]): number {
    const last = points[points.length - 1];
    for (let i = points.length - 2; i >= 0; i--) {
        if (points[i][0] !== last[0] || points[i][1] !== last[1]) return bearingDeg(points[i], last);
    }
    return 0;
}

/** Nearest place within `radiusM` of a position, or null. */
export function nearestPlace<T extends { pos: LatLon }>(pos: LatLon, places: T[], radiusM: number): T | null {
    let best: T | null = null;
    let bestD = Infinity;
    for (const p of places) {
        const d = distM(pos, p.pos);
        if (d <= radiusM && d < bestD) {
            best = p;
            bestD = d;
        }
    }
    return best;
}

/** Total length of a polyline in kilometres. */
export function trackLengthKm(points: LatLon[]): number {
    let km = 0;
    for (let i = 1; i < points.length; i++) km += haversineKm(points[i - 1], points[i]);
    return km;
}

/** South-west and north-east corner of a point list, or null when empty. */
export function trackBounds(points: LatLon[]): [LatLon, LatLon] | null {
    if (!points.length) return null;
    let s = Infinity;
    let w = Infinity;
    let n = -Infinity;
    let e = -Infinity;
    for (const [la, lo] of points) {
        if (la < s) s = la;
        if (la > n) n = la;
        if (lo < w) w = lo;
        if (lo > e) e = lo;
    }
    return [
        [s, w],
        [n, e],
    ];
}

/** `14 min`, `1 h 05 min`. */
export function formatDuration(minutes: number): string {
    if (!Number.isFinite(minutes) || minutes < 0) return '';
    const m = Math.round(minutes);
    if (m < 60) return `${m} min`;
    return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

// ── Routing (OSRM) ────────────────────────────────────────────────────────────
// FOSSGIS runs public OSRM instances per profile (car/bike/foot), free and without
// a key. Requests go through Aura's /proxy (identifying User-Agent), are cached per
// rounded start/end and serialised with a gap so a moving marker cannot flood the
// service.

export type RouteProfile = 'car' | 'bike' | 'foot';

export interface RouteResult {
    coords: LatLon[];
    distanceKm: number;
    durationMin: number;
}

const ROUTE_PROFILES: RouteProfile[] = ['car', 'bike', 'foot'];
const routeCache = new Map<string, RouteResult | null>();
const routeInflight = new Map<string, Promise<RouteResult | null>>();
const ROUTE_GAP_MS = 1000;
let routeChain: Promise<unknown> = Promise.resolve();
let lastRouteAt = 0;

export function normalizeProfile(p: unknown): RouteProfile {
    return ROUTE_PROFILES.includes(p as RouteProfile) ? (p as RouteProfile) : 'car';
}

/** Cache key: start/end rounded to ~110 m, so a slowly moving marker reuses the route. */
export function routeKey(from: LatLon, to: LatLon, profile: RouteProfile): string {
    const r = (p: LatLon) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
    return `${profile}|${r(from)}|${r(to)}`;
}

export function routeUrl(from: LatLon, to: LatLon, profile: RouteProfile): string {
    const c = (p: LatLon) => `${p[1].toFixed(6)},${p[0].toFixed(6)}`;
    return `https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/${c(from)};${c(to)}?overview=full&geometries=geojson`;
}

/** Parses an OSRM `route` response into [lat, lon] coordinates + distance + duration. */
export function parseOsrmRoute(data: unknown): RouteResult | null {
    const d = data as {
        code?: string;
        routes?: { distance?: number; duration?: number; geometry?: { coordinates?: unknown[] } }[];
    };
    if (d?.code !== 'Ok') return null;
    const r = d.routes?.[0];
    const coords = (r?.geometry?.coordinates ?? [])
        .map((c): LatLon | null => {
            if (!Array.isArray(c)) return null;
            const lon = Number(c[0]);
            const lat = Number(c[1]);
            return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
        })
        .filter((c): c is LatLon => !!c);
    if (coords.length < 2) return null;
    return {
        coords,
        distanceKm: Number(r?.distance ?? 0) / 1000,
        durationMin: Number(r?.duration ?? 0) / 60,
    };
}

function scheduleRoute<T>(fn: () => Promise<T>): Promise<T> {
    const run = routeChain.then(async () => {
        const wait = lastRouteAt + ROUTE_GAP_MS - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        lastRouteAt = Date.now();
        return fn();
    });
    routeChain = run.then(
        () => undefined,
        () => undefined,
    );
    return run;
}

/** Fetches (or returns the cached) route. Transient failures are not cached. */
export function fetchRoute(from: LatLon, to: LatLon, profile: RouteProfile): Promise<RouteResult | null> {
    const key = routeKey(from, to, profile);
    if (routeCache.has(key)) return Promise.resolve(routeCache.get(key) ?? null);
    const existing = routeInflight.get(key);
    if (existing) return existing;
    const req = scheduleRoute(async (): Promise<RouteResult | null> => {
        try {
            const res = await fetch(auraUrl(`/proxy?url=${encodeURIComponent(routeUrl(from, to, profile))}`));
            if (!res.ok) return null;
            const data: unknown = await res.json();
            const route = parseOsrmRoute(data);
            // "NoRoute" is a real answer (e.g. across the sea) — cache it; garbage is not.
            if (route || (data as { code?: string })?.code === 'NoRoute') routeCache.set(key, route);
            return route;
        } catch {
            return null;
        } finally {
            routeInflight.delete(key);
        }
    });
    routeInflight.set(key, req);
    return req;
}
