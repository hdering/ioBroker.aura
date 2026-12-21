import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    MapContainer,
    TileLayer,
    Pane,
    Marker,
    Tooltip,
    Polyline,
    CircleMarker,
    Popup,
    useMap,
    useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useDatapoint } from '../../hooks/useDatapoint';
import {
    getHistoryDirect,
    getObjectDirect,
    isHistoryStubbed,
    useIoBroker,
    type HistoryEntry,
} from '../../hooks/useIoBroker';
import { detectHistoryAdapters } from '../../hooks/useChartHistory';
import { useChartNav } from '../../hooks/useChartNav';
import { useT, type Language, type TranslationKey } from '../../i18n';
import type { WidgetProps } from '../../types';
import { MAX_MAP_ZOOM } from '../../utils/mapZoom';
import { spreadOffsets } from '../../utils/mapSpread';
import { parseRangeChips } from '../../utils/rangeChips';
import { shiftBy, type NavSpan, type NavWindow } from '../../utils/chartNav';
import {
    ChartControlsRow,
    ChartNavBar,
    chartControlCls,
    chartControlGap,
    chartControlSize,
    chartControlsBelow,
} from './ChartNavBar';
import {
    extractLatLon,
    geocodeAddress,
    haversineKm,
    formatDistance,
    reverseGeocode,
    type LatLon,
    type ReverseAddress,
} from '../../utils/geo';
import {
    appendLivePoint,
    detectSegments,
    endBearing,
    filterDay,
    nearestPlace,
    fetchRoute,
    formatDuration,
    historyToTrack,
    liveLatLonPoint,
    mergeLatLonHistory,
    parseTrack,
    routeKey,
    simplifyTrack,
    trackBounds,
    trackLengthKm,
    normalizeProfile,
    type RouteProfile,
    type ParsedTrack,
    type RouteResult,
    type TrackPoint,
    type TrackSegment,
} from '../../utils/mapTrack';
import { useConfigStore } from '../../store/configStore';

export type MapMarkerMode = 'json' | 'latlon' | 'static' | 'address';

export interface MapMarker {
    id: string;
    label?: string;
    mode: MapMarkerMode;
    /** JSON / object DP holding the position (mode = 'json'). */
    jsonDp?: string;
    latPath?: string;
    lonPath?: string;
    /** Separate numeric DPs (mode = 'latlon'). */
    latDp?: string;
    lonDp?: string;
    /** Fixed coordinates (mode = 'static'). */
    lat?: number;
    lon?: number;
    /** Free-text address, geocoded via OpenStreetMap (mode = 'address'). */
    address?: string;
    emoji?: string;
    color?: string;
}

/** `custom` = own tile server from `tileUrl` (offline installs, local tile cache — #934). */
export type MapStyle = 'standard' | 'satellite' | 'terrain' | 'custom';
type PresetStyle = Exclude<MapStyle, 'custom'>;

/** Where a line's points come from: a route computed between two markers (#790),
 *  a points list in a datapoint, or the history of a position datapoint (#410). */
export type MapLineSource = 'route' | 'json' | 'history';

/** A line drawn on the map — a computed route or a recorded track. */
export interface MapLine {
    id: string;
    /** Name in the info box and tooltip (default: the track's name, or "start → end" for routes). */
    label?: string;
    source: MapLineSource;
    /** Line colour (default: lineColor of the track value, else blue for routes and red for tracks). */
    color?: string;
    /** Stroke width in px (default 4). */
    width?: number;
    /** Route: start marker (id from `markers`). */
    fromMarkerId?: string;
    /** Route: end marker (id from `markers`). */
    toMarkerId?: string;
    /** Route: car, bike or foot (default car). */
    profile?: RouteProfile;
    /** json: DP holding the points list; history: the position DP whose history is drawn. */
    dp?: string;
    /** history: separate latitude / longitude DPs instead of `dp` (places, Life360, …; #1121).
     *  Readings within 2 s of each other form one point; a coordinate missing from a fix keeps
     *  its last value. Both set → `dp` is ignored. */
    latDp?: string;
    lonDp?: string;
    /** json: path to the points array inside the DP value (auto-detected when empty). */
    pointsPath?: string;
    /** json/history: key of the latitude inside each point (auto-detected when empty). */
    latPath?: string;
    /** json/history: key of the longitude inside each point (auto-detected when empty). */
    lonPath?: string;
    /** history: adapter instance (first logging adapter of the DP when empty). */
    historyInstance?: string;
    /** history: time window in hours (default 24). */
    historyHours?: number;
    /** json/history: points drawn at most (default 2000); longer tracks are simplified (Douglas-Peucker, #929). */
    maxPoints?: number;
    /** Draw a dot per recorded point; tapping it shows time, speed and accuracy. */
    showPoints?: boolean;
    /** Marker (id from `markers`) the line chip shows and hides together with the line (#895). */
    markerId?: string;
}

/** Corner of the line info box (name, length, travel time), or 'off'. */
export type MapLineInfoMode = 'off' | MapChipsCorner;

/** A quick-access chip that recenters the map on a configured position.
 *  The target position resolves the same way a marker does (JSON DP, two DPs,
 *  static coordinates, or a geocoded address). `mode` defaults to 'static' so
 *  chips created before modes existed (bare lat/lon) keep working. */
export interface MapQuickView {
    id: string;
    label?: string;
    mode?: MapMarkerMode;
    /** JSON / object DP holding the position (mode = 'json'). */
    jsonDp?: string;
    latPath?: string;
    lonPath?: string;
    /** Separate numeric DPs (mode = 'latlon'). */
    latDp?: string;
    lonDp?: string;
    /** Fixed coordinates (mode = 'static'). */
    lat?: number;
    lon?: number;
    /** Free-text address, geocoded via OpenStreetMap (mode = 'address'). */
    address?: string;
    /** Target zoom when jumping; keeps the current zoom when unset. */
    zoom?: number;
    emoji?: string;
    color?: string;
    /** Paint `color` across the whole chip instead of only its border, so the
     *  colour coding stays readable at a glance. Per chip. */
    filled?: boolean;
}

/** Where the quick-access chips are rendered relative to the map. */
export type MapChipsPosition = 'overlay' | 'below';

/** Which corner an overlay chip group is anchored to. Used by the quick-access
 *  chips (only for `chipsPosition === 'overlay'`) and by the map-type switcher. */
export type MapChipsCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;

function normalizeCorner(value: unknown, fallback: MapChipsCorner): MapChipsCorner {
    return (CORNERS as readonly string[]).includes(value as string) ? (value as MapChipsCorner) : fallback;
}

interface MapOptions {
    markers?: MapMarker[];
    center?: LatLon;
    zoom?: number;
    followMarkers?: boolean;
    mapStyle?: MapStyle;
    /** Own tile server ({z}/{x}/{y} template) — overrides mapStyle when set (#934). */
    tileUrl?: string;
    tileAttribution?: string;
    /** Own tile server: lowest / highest level it delivers. Hard limits — the map cannot zoom past them. */
    tileMinZoom?: number;
    tileMaxZoom?: number;
    showDistance?: boolean;
    homeMarkerId?: string;
    quickViews?: MapQuickView[];
    chipsPosition?: MapChipsPosition;
    chipsCorner?: MapChipsCorner;
    /** Show the map-type switcher (chips) over the map, so the type can be
     *  changed in the running frontend instead of only in the editor. */
    showStyleChips?: boolean;
    styleChipsCorner?: MapChipsCorner;
    /** Which types the switcher offers; unset or empty offers all presets. */
    styleChoices?: MapStyle[];
    /** Overlay place names and borders on the satellite imagery (default on). */
    satelliteLabels?: boolean;
    lines?: MapLine[];
    /** Corner of the box listing each line's length (default bottom-left), or 'off'. */
    lineInfo?: MapLineInfoMode;
    /** Range chips above the map (`"6h"`, `"7d"`, `"1M=Monat"`): recorded tracks show the picked
     *  range instead of each line's historyHours (#929). The first chip is the start range. */
    rangeChips?: string[];
    /** Paging ‹ › ⇥ 📅 through the active range (one day without chips), like the charts (#871). */
    dayNav?: boolean;
    /** With dayNav: open on the current window (today) instead of the rolling range. Default true. */
    dayNavDefault?: boolean;
    /** The picked date is the window's 'end' (default) or 'start'. */
    navAnchor?: 'end' | 'start';
    /** Link group: maps and charts with the same name share range and date. */
    navGroup?: string;
    navGroupMode?: 'all' | 'date';
    /** Date datapoint (read + write). */
    navDateDp?: string;
    /** End of a free range (read + write) — makes navDateDp the start (#931). */
    navEndDp?: string;
    /** The date button picks a free range from–to (#931). */
    navFreeRange?: boolean;
    /** Minutes without use after which the chart returns to its configured range (#932). */
    navIdleReset?: number;
    /** Range datapoint (read + write). */
    navRangeDp?: string;
    /** Command datapoint: prev, next, today, now. */
    navCommandDp?: string;
    rangeChipSize?: 'sm' | 'md' | 'lg';
    rangeChipPosition?: 'top' | 'bottom';
    navSize?: 'sm' | 'md' | 'lg';
    navPosition?: 'top' | 'bottom';
    /** One chip per line above the map; tapping a chip shows that line. */
    lineChips?: boolean;
    /** Chips toggle lines independently instead of showing one line at a time. */
    lineChipsMulti?: boolean;
    /** Pull apart markers on (almost) the same spot so each stays visible (default on, #895). */
    markerSpread?: boolean;
    /** Timeline of stays and trips under the map, for the first visible recorded track. */
    timeline?: boolean;
    /** Timeline: a stay keeps within this many metres (default 100). */
    stayRadius?: number;
    /** Timeline: minimum minutes at one place to count as a stay (default 10). */
    stayMinutes?: number;
}

/** Last level a tile server delivers when nothing else is known (custom tile URL). */
const DEFAULT_NATIVE_ZOOM = 19;

/** Free tile presets (no API key required). `maxNativeZoom` is the last level the
 *  server delivers; beyond it the tiles are scaled up. */
export const TILE_PRESETS: Record<
    PresetStyle,
    { url: string; attribution: string; maxNativeZoom: number; labelsUrl?: string }
> = {
    standard: {
        url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '&copy; OpenStreetMap',
        maxNativeZoom: 19,
    },
    satellite: {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attribution: '&copy; Esri, Maxar, Earthstar Geographics',
        // Deeper levels exist only in some regions; elsewhere Esri answers with "no data" tiles.
        maxNativeZoom: 19,
        // Imagery carries no names; this transparent layer adds places and borders on top.
        labelsUrl:
            'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    },
    terrain: {
        url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
        attribution: '&copy; OpenStreetMap, SRTM &middot; OpenTopoMap',
        maxNativeZoom: 17,
    },
};

/** Chip labels for the map-type switcher, in the presets' order. */
const STYLE_LABEL_KEYS: Record<MapStyle, TranslationKey> = {
    standard: 'map.style.standard',
    satellite: 'map.style.satellite',
    terrain: 'map.style.terrain',
    custom: 'map.style.custom',
};

const ALL_STYLES = Object.keys(TILE_PRESETS) as PresetStyle[];

/** A zoom limit of the own tile server, clamped to what the map supports; undefined when unset. */
function tileZoom(value: unknown): number | undefined {
    if (value === undefined || value === null || value === '') return undefined;
    const n = Number(value);
    if (!Number.isFinite(n)) return undefined;
    return Math.min(MAX_MAP_ZOOM, Math.max(0, Math.round(n)));
}

const DEFAULT_CENTER: LatLon = [51.1657, 10.4515]; // Germany
const DEFAULT_ZOOM = 6;

/** Build an emoji/dot pin as a Leaflet divIcon (avoids broken default marker PNG paths). */
function buildIcon(marker: MapMarker, offset: [number, number] = [0, 0]): L.DivIcon {
    const color = marker.color || '#2563eb';
    const inner = marker.emoji
        ? `<span style="font-size:16px;line-height:1">${marker.emoji}</span>`
        : '<span style="display:block;width:10px;height:10px;border-radius:50%;background:#fff"></span>';
    const html = `
        <div data-aura-map-marker="${marker.id.replace(/["&<>]/g, '')}" style="
            width:30px;height:30px;border-radius:50% 50% 50% 0;
            transform:rotate(-45deg);
            background:${color};
            border:2px solid #fff;
            box-shadow:0 1px 3px rgba(0,0,0,.4);
            display:flex;align-items:center;justify-content:center;">
            <div style="transform:rotate(45deg);display:flex;align-items:center;justify-content:center;">${inner}</div>
        </div>`;
    return L.divIcon({
        html,
        className: 'aura-map-pin',
        iconSize: [30, 30],
        // A spread marker (#895) draws its pin `offset` px away from its real spot.
        iconAnchor: [15 - offset[0], 30 - offset[1]],
        tooltipAnchor: [offset[0], offset[1] - 28],
    });
}

/** The position-relevant subset shared by markers and quick-access chips. */
interface PositionSpec {
    mode?: MapMarkerMode;
    jsonDp?: string;
    latPath?: string;
    lonPath?: string;
    latDp?: string;
    lonDp?: string;
    lat?: number;
    lon?: number;
    address?: string;
}

/**
 * Resolves live coordinates from a spec's datapoint(s)/address/static fields.
 * All three DP hooks are always called (with '' for unused modes) so the hook
 * count stays constant even when the mode changes via the config editor.
 * Shared by both markers and quick-access chips.
 */
function useResolvedPosition(spec: PositionSpec): LatLon | null {
    const mode = spec.mode ?? 'static';
    const jsonState = useDatapoint(mode === 'json' ? (spec.jsonDp ?? '') : '');
    const latDp = useDatapoint(mode === 'latlon' ? (spec.latDp ?? '') : '');
    const lonDp = useDatapoint(mode === 'latlon' ? (spec.lonDp ?? '') : '');

    // Address mode: geocode the free-text address (cached) into coordinates.
    const [geoPos, setGeoPos] = useState<LatLon | null>(null);
    useEffect(() => {
        if (mode !== 'address' || !spec.address?.trim()) {
            setGeoPos(null);
            return;
        }
        let cancelled = false;
        const address = spec.address;
        // Debounce so typing an address in the editor doesn't fire a request per keystroke.
        const handle = setTimeout(() => {
            void geocodeAddress(address).then((p) => {
                if (!cancelled) setGeoPos(p);
            });
        }, 600);
        return () => {
            cancelled = true;
            clearTimeout(handle);
        };
    }, [mode, spec.address]);

    return useMemo<LatLon | null>(() => {
        if (mode === 'static') {
            return Number.isFinite(spec.lat) && Number.isFinite(spec.lon)
                ? [spec.lat as number, spec.lon as number]
                : null;
        }
        if (mode === 'latlon') {
            if (latDp.value == null || latDp.value === '' || lonDp.value == null || lonDp.value === '') return null;
            const la = Number(latDp.value);
            const lo = Number(lonDp.value);
            return Number.isFinite(la) && Number.isFinite(lo) ? [la, lo] : null;
        }
        if (mode === 'address') {
            return geoPos;
        }
        // json
        return extractLatLon(jsonState.state?.val, spec.latPath, spec.lonPath);
    }, [mode, spec.lat, spec.lon, spec.latPath, spec.lonPath, jsonState.state?.val, latDp.value, lonDp.value, geoPos]);
}

/** Resolves a chip's live position (no visible output) and reports it upward. */
function QuickViewResolver({
    view,
    onResolve,
}: {
    view: MapQuickView;
    onResolve: (id: string, pos: LatLon | null) => void;
}) {
    const pos = useResolvedPosition(view);
    useEffect(() => {
        onResolve(view.id, pos);
        return () => onResolve(view.id, null);
    }, [view.id, pos, onResolve]);
    return null;
}

/**
 * Resolves a single marker's live coordinates and renders a Leaflet marker.
 */
function MarkerLayer({
    marker,
    homePos,
    isHome,
    showDistance,
    hidden,
    offset,
    onResolve,
}: {
    marker: MapMarker;
    homePos: LatLon | null;
    isHome: boolean;
    showDistance: boolean;
    /** Switched off by its line's chip (#895) — still resolves, a route may start here. */
    hidden: boolean;
    offset?: [number, number];
    onResolve: (id: string, pos: LatLon | null) => void;
}) {
    const pos = useResolvedPosition(marker);

    useEffect(() => {
        onResolve(marker.id, pos);
        return () => onResolve(marker.id, null);
    }, [marker.id, pos, onResolve]);

    // Only the visual fields affect the icon — rebuilding on every marker change is wasteful.
    const dx = offset?.[0] ?? 0;
    const dy = offset?.[1] ?? 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const icon = useMemo(() => buildIcon(marker, [dx, dy]), [marker.emoji, marker.color, dx, dy]);

    if (!pos || hidden) return null;

    const dist = showDistance && homePos && !isHome ? haversineKm(homePos, pos) : null;

    return (
        <Marker position={pos} icon={icon}>
            {(marker.label || dist != null) && (
                <Tooltip direction="top" offset={[0, -4]}>
                    {marker.label && <div style={{ fontWeight: 600 }}>{marker.label}</div>}
                    {dist != null && <div>{formatDistance(dist)}</div>}
                </Tooltip>
            )}
        </Marker>
    );
}

// ── Lines: computed routes (#790) and recorded tracks (#410) ─────────────────

/** What a line reports upward: the info-box row and the corners for auto-fit. */
interface LineInfo {
    label: string;
    color: string;
    km: number | null;
    durationMin?: number;
    bounds: [LatLon, LatLon] | null;
    /** Recorded points (json/history) — feeds the timeline. Compared by reference. */
    track?: TrackPoint[];
}

/** The time of the range chips and the paging bar (#929): a fixed window while paging, else the
 *  span rolling up to now. Without either, each line keeps its own historyHours. */
interface TrackWindow {
    fixed: NavWindow | null;
    span: NavSpan | null;
}

/** Start and end of a track window right now; null = the line's own hours. */
function resolveWindow(w: TrackWindow | null, now: number): NavWindow | null {
    if (!w) return null;
    if (w.fixed) return { start: w.fixed.start, end: Math.min(w.fixed.end, now) };
    return w.span ? { start: shiftBy(now, -w.span.value, w.span.unit), end: now } : null;
}

const ROUTE_COLOR = '#2563eb';
const TRACK_COLOR = '#e11d48';
/** A moving start/end marker re-requests its route at most this often. */
const ROUTE_REFRESH_MS = 30_000;
/** Recorded history is re-read this often so the time window keeps sliding. */
const HISTORY_REFRESH_MS = 5 * 60_000;
/** More dots than this are thinned out — the line itself always keeps every point. */
const MAX_DOTS = 1000;
/** Points drawn per recorded line by default; more are simplified, not cut (#929). */
const DEFAULT_MAX_POINTS = 2000;
/** Rows one history query returns at most. Longer windows are read a day at a time, so a week
 *  of a tracker that logs every few seconds is not cut to its last day. */
const HISTORY_QUERY_CAP = 10_000;
/** Day queries in flight at once. */
const HISTORY_PARALLEL = 4;
const EMPTY_TRACK: ParsedTrack = { points: [] };

/** Route between two resolved positions, throttled for moving markers. */
function useRoute(from: LatLon | null, to: LatLon | null, profile: RouteProfile): RouteResult | null {
    const [route, setRoute] = useState<RouteResult | null>(null);
    const [lastFetch, setLastFetch] = useState(0);
    const key = from && to ? routeKey(from, to, profile) : '';
    useEffect(() => {
        if (!from || !to) {
            setRoute(null);
            return;
        }
        let cancelled = false;
        // Short debounce for edits, the refresh gap for markers that keep moving.
        const wait = Math.max(600, lastFetch + ROUTE_REFRESH_MS - Date.now());
        const handle = setTimeout(() => {
            setLastFetch(Date.now());
            void fetchRoute(from, to, profile).then((r) => {
                if (!cancelled) setRoute(r);
            });
        }, wait);
        return () => {
            cancelled = true;
            clearTimeout(handle);
        };
        // `from`/`to` are read fresh at fire time; the rounded key decides when to re-route.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    return route;
}

/** The query windows of one track window: a single one up to a day, else split at local midnight. */
function historyChunks(start: number, end: number): NavWindow[] {
    if (end - start <= 26 * 3_600_000) return [{ start, end }];
    const out: NavWindow[] = [];
    const mid = new Date(start);
    mid.setHours(0, 0, 0, 0);
    let from = start;
    let to = shiftBy(mid.getTime(), 1, 'd');
    while (from < end) {
        out.push({ start: from, end: Math.min(to, end) });
        from = to;
        to = shiftBy(to, 1, 'd');
    }
    return out;
}

/** Last reading before a window is looked for this far back (split lat/lon DPs, #1121). */
const LATLON_LOOKBACK_MS = 30 * 86_400_000;

/** History of a position DP as track points, plus the live value appended. With a
 *  window from the range chips / paging bar that window is read (a day at a time when it is
 *  longer); the live value only belongs to a window that reaches now. With `latDp`/`lonDp`
 *  instead of `dp` both histories are read and merged into fixes (#1121). */
function useHistoryTrack(line: MapLine, enabled: boolean, win: TrackWindow | null): TrackPoint[] {
    const { connected: socketConnected } = useIoBroker();
    // A stubbed history (screenshot harness) counts as connected, like the history table.
    const connected = socketConnected || isHistoryStubbed();
    const latDp = enabled ? (line.latDp ?? '').trim() : '';
    const lonDp = enabled ? (line.lonDp ?? '').trim() : '';
    const split = !!latDp && !!lonDp;
    const dp = enabled && !split ? (line.dp ?? '').trim() : '';
    /** The DP the logging adapter is detected on and the refresh hangs on. */
    const mainDp = split ? latDp : dp;
    const live = useDatapoint(dp);
    const liveLat = useDatapoint(latDp);
    const liveLon = useDatapoint(lonDp);
    const [detected, setDetected] = useState<string | undefined>();
    const [rows, setRows] = useState<TrackPoint[]>([]);
    const [tick, setTick] = useState(0);
    const instance = line.historyInstance || detected;
    const hours = Number.isFinite(line.historyHours) && (line.historyHours as number) > 0 ? line.historyHours! : 24;
    const fixedStart = win?.fixed?.start;
    const fixedEnd = win?.fixed?.end;
    const spanValue = win?.span?.value;
    const spanUnit = win?.span?.unit;
    const isLive = fixedEnd === undefined || fixedEnd > Date.now();
    // Whole past days do not change — re-reading a live week only fetches today again.
    const dayCache = useRef(new Map<string, TrackPoint[]>());
    const rawCache = useRef(new Map<string, HistoryEntry[]>());

    useEffect(() => {
        if (!mainDp || line.historyInstance) return;
        let cancelled = false;
        void getObjectDirect(mainDp).then((obj) => {
            if (cancelled) return;
            const custom = obj?.common?.custom as Record<string, { enabled?: boolean }> | undefined;
            setDetected(custom ? detectHistoryAdapters(custom)[0]?.instance : undefined);
        });
        return () => {
            cancelled = true;
        };
    }, [mainDp, line.historyInstance]);

    useEffect(() => {
        // A past day is complete — only a live window needs re-reading.
        if (!mainDp || !isLive) return;
        const id = globalThis.setInterval(() => setTick((n) => n + 1), HISTORY_REFRESH_MS);
        return () => clearInterval(id);
    }, [mainDp, isLive]);

    useEffect(() => {
        if (!mainDp || !instance || !connected) {
            setRows([]);
            return;
        }
        let cancelled = false;
        const now = Date.now();
        const fixed = fixedStart !== undefined && fixedEnd !== undefined ? { start: fixedStart, end: fixedEnd } : null;
        const span = spanValue !== undefined && spanUnit !== undefined ? { value: spanValue, unit: spanUnit } : null;
        const w = resolveWindow(fixed || span ? { fixed, span } : null, now) ?? {
            start: now - hours * 3_600_000,
            end: now,
        };
        const complete = (c: NavWindow) => c.end - c.start >= 23 * 3_600_000 && c.end <= now;
        const query = (id: string, c: NavWindow) =>
            getHistoryDirect(id, {
                instance,
                start: c.start,
                end: c.end,
                count: HISTORY_QUERY_CAP,
                aggregate: 'none',
                returnNewestEntries: true,
                removeBorderValues: true,
            });
        const cache = dayCache.current;
        const raw = rawCache.current;
        const keyOf = (c: NavWindow) =>
            `${dp}|${instance}|${line.latPath ?? ''}|${line.lonPath ?? ''}|${c.start}|${c.end}`;
        const read = async (c: NavWindow): Promise<TrackPoint[]> => {
            const key = keyOf(c);
            const hit = cache.get(key);
            if (hit) return hit;
            const pts = historyToTrack(await query(dp, c), line.latPath, line.lonPath);
            // Only a whole day that is over can be kept; today's keeps growing.
            if (complete(c)) cache.set(key, pts);
            return pts;
        };
        // Split DPs: raw readings per DP and day — a fix can span midnight, so they are
        // merged over the whole window, not day by day.
        const readRaw = async (id: string, c: NavWindow): Promise<HistoryEntry[]> => {
            const key = `${id}|${instance}|${c.start}|${c.end}`;
            const hit = raw.get(key);
            if (hit) return hit;
            const entries = await query(id, c);
            if (complete(c)) raw.set(key, entries);
            return entries;
        };
        // The last reading of a DP before the window, so the first point has both coordinates.
        const before = (id: string) =>
            getHistoryDirect(id, {
                instance,
                start: w.start - LATLON_LOOKBACK_MS,
                end: w.start,
                count: 1,
                aggregate: 'none',
                returnNewestEntries: true,
                removeBorderValues: true,
            });
        void (async () => {
            const chunks = historyChunks(w.start, w.end);
            const jobs: (() => Promise<unknown>)[] = [];
            const parts: TrackPoint[][] = new Array(chunks.length);
            const latParts: HistoryEntry[][] = new Array(chunks.length + 1);
            const lonParts: HistoryEntry[][] = new Array(chunks.length + 1);
            if (split) {
                jobs.push(async () => (latParts[0] = await before(latDp)));
                jobs.push(async () => (lonParts[0] = await before(lonDp)));
                chunks.forEach((c, i) => {
                    jobs.push(async () => (latParts[i + 1] = await readRaw(latDp, c)));
                    jobs.push(async () => (lonParts[i + 1] = await readRaw(lonDp, c)));
                });
            } else {
                chunks.forEach((c, i) => jobs.push(async () => (parts[i] = await read(c))));
            }
            let next = 0;
            const worker = async () => {
                while (!cancelled && next < jobs.length) await jobs[next++]();
            };
            await Promise.all(Array.from({ length: Math.min(HISTORY_PARALLEL, jobs.length) }, worker));
            if (cancelled) return;
            if (split) {
                // Of the readings before the window only the position at its start is kept.
                const merged = mergeLatLonHistory(latParts.flat(), lonParts.flat());
                const first = merged.findIndex((p) => p.ts === undefined || p.ts >= w.start);
                const from = first < 0 ? merged.length - 1 : Math.max(0, first - 1);
                setRows(from > 0 ? merged.slice(from) : merged);
            } else setRows(parts.length === 1 ? parts[0] : parts.flat());
        })();
        return () => {
            cancelled = true;
        };
    }, [
        dp,
        split,
        latDp,
        lonDp,
        mainDp,
        instance,
        connected,
        hours,
        line.latPath,
        line.lonPath,
        tick,
        fixedStart,
        fixedEnd,
        spanValue,
        spanUnit,
    ]);

    const liveVal = live.state?.val;
    const liveTs = live.state?.ts;
    const latVal = liveLat.state?.val;
    const latTs = liveLat.state?.ts;
    const lonVal = liveLon.state?.val;
    const lonTs = liveLon.state?.ts;
    return useMemo(() => {
        if (!isLive) return rows;
        if (split) {
            return appendLivePoint(rows, liveLatLonPoint({ ts: latTs, val: latVal }, { ts: lonTs, val: lonVal }));
        }
        if (liveVal == null) return rows;
        const [p] = historyToTrack([{ ts: liveTs ?? Date.now(), val: liveVal }], line.latPath, line.lonPath);
        return appendLivePoint(rows, p ?? null);
    }, [rows, split, liveVal, liveTs, latVal, latTs, lonVal, lonTs, isLive, line.latPath, line.lonPath]);
}

function sameInfo(a: LineInfo | undefined, b: LineInfo): boolean {
    if (!a) return false;
    const { track: ta, ...ra } = a;
    const { track: tb, ...rb } = b;
    return ta === tb && JSON.stringify(ra) === JSON.stringify(rb);
}

/** Arrow head at the end of a track, pointing the way it was travelled. */
function arrowIcon(color: string, deg: number): L.DivIcon {
    return L.divIcon({
        className: 'aura-map-arrow',
        html: `<svg width="22" height="22" viewBox="0 0 22 22" style="transform:rotate(${deg}deg);display:block"><path d="M11 2 L19 19 L11 14.5 L3 19 Z" fill="${color}" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
    });
}

/** Time, speed and accuracy of one recorded point. */
function PointPopup({ p }: { p: TrackPoint }) {
    return (
        <div style={{ fontSize: 12, lineHeight: 1.4 }}>
            {p.ts !== undefined && <div style={{ fontWeight: 600 }}>{new Date(p.ts).toLocaleString()}</div>}
            {p.speed !== undefined && <div>{Math.round(p.speed)} km/h</div>}
            {p.accuracy !== undefined && <div>± {Math.round(p.accuracy)} m</div>}
            <div style={{ opacity: 0.6 }}>
                {p.pos[0].toFixed(5)}, {p.pos[1].toFixed(5)}
            </div>
        </div>
    );
}

/** Resolves one line (route or track), draws it and reports its info upward.
 *  Every hook runs for every source (with '' / disabled inputs) so switching the
 *  source in the editor keeps the hook order stable. */
function LineLayer({
    line,
    markers,
    positions,
    win,
    visible,
    onInfo,
}: {
    line: MapLine;
    markers: MapMarker[];
    positions: Record<string, LatLon>;
    win: TrackWindow | null;
    /** Hidden by the line chips: still resolved (the chip needs its name), not drawn. */
    visible: boolean;
    onInfo: (id: string, info: LineInfo | null) => void;
}) {
    const source = line.source;
    const from = source === 'route' && line.fromMarkerId ? (positions[line.fromMarkerId] ?? null) : null;
    const to = source === 'route' && line.toMarkerId ? (positions[line.toMarkerId] ?? null) : null;
    const route = useRoute(from, to, normalizeProfile(line.profile));

    const jsonState = useDatapoint(source === 'json' ? (line.dp ?? '').trim() : '');
    const parsed = useMemo<ParsedTrack>(
        () =>
            source === 'json'
                ? parseTrack(jsonState.state?.val, line.pointsPath, line.latPath, line.lonPath)
                : EMPTY_TRACK,
        [source, jsonState.state?.val, line.pointsPath, line.latPath, line.lonPath],
    );
    const history = useHistoryTrack(line, source === 'history', win);

    const track = useMemo<TrackPoint[]>(() => {
        if (source === 'history') return history;
        if (source !== 'json') return EMPTY_TRACK.points;
        const w = resolveWindow(win, Date.now());
        return w ? filterDay(parsed.points, w.start, w.end) : parsed.points;
    }, [source, parsed, history, win]);
    // Drawn: at most maxPoints, simplified over the whole window. Length and timeline keep every point.
    const maxPoints =
        Number.isFinite(line.maxPoints) && (line.maxPoints as number) >= 2 ? line.maxPoints! : DEFAULT_MAX_POINTS;
    const drawn = useMemo(() => simplifyTrack(track, maxPoints), [track, maxPoints]);
    const hasEnds = !!from && !!to;
    const coords = useMemo<LatLon[]>(
        () => (source === 'route' ? (route && hasEnds ? route.coords : []) : drawn.map((p) => p.pos)),
        [source, route, hasEnds, drawn],
    );
    const trackKm = useMemo(() => (source === 'route' ? 0 : trackLengthKm(track.map((p) => p.pos))), [source, track]);

    const color = line.color || parsed.color || (source === 'route' ? ROUTE_COLOR : TRACK_COLOR);
    const markerLabel = (id?: string) => markers.find((m) => m.id === id)?.label || '';
    const label =
        line.label ||
        parsed.name ||
        (source === 'route' && (line.fromMarkerId || line.toMarkerId)
            ? `${markerLabel(line.fromMarkerId)} → ${markerLabel(line.toMarkerId)}`
            : '');
    const info = useMemo<LineInfo>(
        () => ({
            label,
            color,
            km:
                coords.length > 1
                    ? source === 'route'
                        ? route
                            ? route.distanceKm
                            : trackLengthKm(coords)
                        : trackKm
                    : null,
            durationMin: source === 'route' && route && coords.length > 1 ? route.durationMin : undefined,
            bounds: trackBounds(coords),
            track: source === 'route' ? undefined : track,
        }),
        [label, color, coords, source, route, track, trackKm],
    );

    useEffect(() => {
        onInfo(line.id, info);
    }, [line.id, info, onInfo]);
    useEffect(() => () => onInfo(line.id, null), [line.id, onInfo]);

    if (!visible || (coords.length < 2 && !(line.showPoints && coords.length === 1))) return null;
    const weight = Number.isFinite(line.width) && (line.width as number) > 0 ? (line.width as number) : 4;
    const dots = line.showPoints && source !== 'route' ? drawn.slice(-MAX_DOTS) : [];
    // A recorded track shows where it began and which way it went.
    const isTrack = source !== 'route' && coords.length > 1;
    const endDeg = isTrack ? endBearing(coords) : 0;
    return (
        <>
            {coords.length > 1 && (
                <Polyline
                    positions={coords}
                    pathOptions={{ color, weight, opacity: 0.85, lineJoin: 'round', lineCap: 'round' }}
                    // Marker for tests: which line this path belongs to.
                    eventHandlers={{
                        add: (e) => (e.target as L.Polyline).getElement()?.setAttribute('data-aura-map-line', line.id),
                    }}
                >
                    {label && (
                        <Tooltip sticky>
                            <div style={{ fontWeight: 600 }}>{label}</div>
                            {info.km != null && <div>{formatDistance(info.km)}</div>}
                        </Tooltip>
                    )}
                </Polyline>
            )}
            {isTrack && (
                <>
                    <CircleMarker
                        center={coords[0]}
                        radius={6}
                        interactive={false}
                        pathOptions={{ color, weight: 3, fillColor: '#fff', fillOpacity: 1 }}
                    />
                    <Marker
                        position={coords[coords.length - 1]}
                        icon={arrowIcon(color, endDeg)}
                        interactive={false}
                        keyboard={false}
                    />
                </>
            )}
            {dots.map((p, i) => (
                <CircleMarker
                    key={`${i}:${p.pos[0]},${p.pos[1]}`}
                    center={p.pos}
                    radius={4}
                    pathOptions={{ color: '#fff', weight: 1.5, fillColor: color, fillOpacity: 1 }}
                >
                    <Popup>
                        <PointPopup p={p} />
                    </Popup>
                </CircleMarker>
            ))}
        </>
    );
}

/** One row of the line info box: colour swatch, name, length and travel time. */
function LineInfoRow({ info }: { info: LineInfo }) {
    const parts = [
        info.km != null ? formatDistance(info.km) : '…',
        info.durationMin !== undefined ? formatDuration(info.durationMin) : '',
    ].filter(Boolean);
    return (
        <div className="flex items-center gap-1.5 text-[11px] whitespace-nowrap" data-aura-map-line-info>
            <span style={{ width: 12, height: 3, borderRadius: 2, background: info.color, flexShrink: 0 }} />
            {info.label && <span className="truncate max-w-[140px] font-medium">{info.label}</span>}
            <span style={{ color: 'var(--text-secondary)' }}>{parts.join(' · ')}</span>
        </div>
    );
}

// ── Day bar, line chips and timeline (#410) ──────────────────────────────────

const localeOf = (lang: Language): string => (lang === 'de' ? 'de-DE' : 'en-GB');
const clockTime = (ts: number, lang: Language): string =>
    new Date(ts).toLocaleTimeString(localeOf(lang), { hour: '2-digit', minute: '2-digit' });

const barStyle: React.CSSProperties = {
    flexShrink: 0,
    background: 'var(--widget-bg)',
    borderBottom: '1px solid var(--app-border)',
};

/** Range chips and paging bar of the charts (#929) on one edge of the map. */
function TimeBar({ chips, bar, below }: { chips: React.ReactNode; bar: React.ReactNode; below: boolean }) {
    if (!chips && !bar) return null;
    return (
        <div
            className="px-2 py-1"
            style={
                below ? { ...barStyle, borderBottom: undefined, borderTop: '1px solid var(--app-border)' } : barStyle
            }
            data-aura-map-timebar={below ? 'bottom' : 'top'}
        >
            {/* The row's own outer margin would only pad the bar further. */}
            <div className="[&>.aura-chart-controls]:m-0">
                <ChartControlsRow chips={chips} bar={bar} below={below} />
            </div>
        </div>
    );
}

/** One chip per line; the active ones are tinted in their line colour. */
function LineChipBar({
    chips,
    isActive,
    onToggle,
}: {
    chips: { id: string; label: string; color: string }[];
    isActive: (id: string) => boolean;
    onToggle: (id: string) => void;
}) {
    return (
        <div className="flex flex-wrap gap-1.5 px-2 py-1.5" style={barStyle}>
            {chips.map((c) => {
                const on = isActive(c.id);
                return (
                    <button
                        key={c.id}
                        type="button"
                        onClick={() => onToggle(c.id)}
                        aria-pressed={on}
                        data-aura-map-line-chip={c.id}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap hover:opacity-85"
                        style={{
                            color: 'var(--text-primary)',
                            background: on
                                ? `color-mix(in srgb, ${c.color} 18%, var(--widget-bg))`
                                : 'var(--widget-bg)',
                            border: `1.5px solid ${on ? c.color : 'var(--app-border)'}`,
                            opacity: on ? 1 : 0.7,
                        }}
                    >
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: c.color }} />
                        <span className="truncate max-w-[140px]">{c.label}</span>
                    </button>
                );
            })}
        </div>
    );
}

/** Address of a position (reverse geocoded, cached), null while loading or unknown. */
function useAddress(pos: LatLon, lang: Language): ReverseAddress | null {
    const [addr, setAddr] = useState<ReverseAddress | null>(null);
    const key = `${pos[0].toFixed(4)},${pos[1].toFixed(4)}`;
    useEffect(() => {
        let cancelled = false;
        setAddr(null);
        void reverseGeocode(pos, lang).then((a) => {
            if (!cancelled) setAddr(a);
        });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, lang]);
    return addr;
}

/** A known place for the timeline: a fixed marker (static coordinates or address). */
interface KnownPlace {
    pos: LatLon;
    label: string;
}

const RAIL = 'var(--app-border)';

/** Time column + rail dot + content, one per timeline entry. */
function TimelineRow({
    time,
    dot,
    onClick,
    kind,
    children,
}: {
    time: string;
    dot: React.ReactNode;
    onClick: () => void;
    kind: TrackSegment['kind'];
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="w-full text-left grid hover:opacity-85"
            style={{ gridTemplateColumns: '44px 20px 1fr', columnGap: 6, padding: '6px 0' }}
            data-aura-map-timeline-row={kind}
        >
            <span className="text-[11px] text-right pt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {time}
            </span>
            <span className="flex justify-center pt-1" style={{ position: 'relative', zIndex: 1 }}>
                {dot}
            </span>
            <span className="min-w-0">{children}</span>
        </button>
    );
}

function StayRow({
    seg,
    color,
    places,
    radiusM,
    lang,
    onFocus,
}: {
    seg: Extract<TrackSegment, { kind: 'stay' }>;
    color: string;
    places: KnownPlace[];
    radiusM: number;
    lang: Language;
    onFocus: () => void;
}) {
    const addr = useAddress(seg.center, lang);
    const known = nearestPlace(seg.center, places, Math.max(radiusM, 150));
    const title = known?.label || addr?.title || `${seg.center[0].toFixed(4)}, ${seg.center[1].toFixed(4)}`;
    return (
        <TimelineRow
            kind="stay"
            time={clockTime(seg.start, lang)}
            onClick={onFocus}
            dot={
                <span
                    style={{
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        background: color,
                        border: '2.5px solid var(--widget-bg)',
                        boxShadow: `0 0 0 1px ${color}`,
                    }}
                />
            }
        >
            <span className="flex items-start gap-2">
                <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                        {title}
                    </span>
                    {addr && (
                        <span className="block text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                            {addr.address}
                        </span>
                    )}
                    <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {clockTime(seg.start, lang)}–{clockTime(seg.end, lang)} ·{' '}
                        {formatDuration((seg.end - seg.start) / 60_000)}
                    </span>
                </span>
                {known && (
                    <span style={{ color: '#f59e0b', fontSize: 16, lineHeight: 1 }} title={known.label}>
                        ★
                    </span>
                )}
            </span>
        </TimelineRow>
    );
}

/** Stays and trips of one recorded track, oldest first. Tapping an entry zooms to it. */
function Timeline({
    track,
    color,
    radiusM,
    minStayMin,
    places,
    lang,
    onFocusStay,
    onFocusMove,
}: {
    track: TrackPoint[];
    color: string;
    radiusM: number;
    minStayMin: number;
    places: KnownPlace[];
    lang: Language;
    onFocusStay: (pos: LatLon) => void;
    onFocusMove: (points: LatLon[]) => void;
}) {
    const t = useT();
    const segments = useMemo(() => detectSegments(track, radiusM, minStayMin), [track, radiusM, minStayMin]);
    return (
        <div
            className="aura-scroll"
            style={{
                flex: '0 1 auto',
                maxHeight: '50%',
                overflowY: 'auto',
                background: 'var(--widget-bg)',
                borderTop: '1px solid var(--app-border)',
                padding: '4px 10px 6px 0',
            }}
            data-aura-map-timeline
        >
            {segments.length === 0 ? (
                <p className="text-xs px-3 py-2" style={{ color: 'var(--text-secondary)' }}>
                    {t('map.timeline.empty')}
                </p>
            ) : (
                <div style={{ position: 'relative' }}>
                    {/* The rail behind the dots, from the first entry to the last. */}
                    <span
                        style={{
                            position: 'absolute',
                            left: 44 + 6 + 9,
                            top: 14,
                            bottom: 14,
                            width: 2,
                            background: RAIL,
                        }}
                    />
                    {segments.map((s, i) =>
                        s.kind === 'stay' ? (
                            <StayRow
                                key={i}
                                seg={s}
                                color={color}
                                places={places}
                                radiusM={radiusM}
                                lang={lang}
                                onFocus={() => onFocusStay(s.center)}
                            />
                        ) : (
                            <TimelineRow
                                key={i}
                                kind="move"
                                time={clockTime(s.start, lang)}
                                onClick={() => onFocusMove(s.points)}
                                dot={
                                    <span
                                        style={{
                                            width: 10,
                                            height: 10,
                                            borderRadius: '50%',
                                            background: 'var(--widget-bg)',
                                            border: '2.5px solid var(--text-secondary)',
                                        }}
                                    />
                                }
                            >
                                <span className="block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    {t('map.timeline.moving')}
                                </span>
                                <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                                    {formatDuration((s.end - s.start) / 60_000)} · {formatDistance(s.km)}
                                </span>
                            </TimelineRow>
                        ),
                    )}
                </div>
            )}
        </div>
    );
}

/** Fits the view to a set of bounds whenever the `nonce` changes (timeline taps). */
function FitController({ target }: { target: { bounds: [LatLon, LatLon]; nonce: number } | null }) {
    const map = useMap();
    useEffect(() => {
        if (!target) return;
        const size = map.getSize();
        if (!size.x || !size.y) return;
        try {
            map.flyToBounds(L.latLngBounds(target.bounds as L.LatLngTuple[]), { padding: [30, 30], maxZoom: 17 });
        } catch {
            // Transient layout/zoom race — the next tap will retry.
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [target?.nonce]);
    return null;
}

/** Applies the zoom range to the mounted map — MapContainer ignores later prop changes.
 *  Leaflet then keeps the view and the zoom buttons inside the range. */
function ZoomLimits({ min, max }: { min: number; max: number }) {
    const map = useMap();
    useEffect(() => {
        map.setMinZoom(min);
        map.setMaxZoom(max);
    }, [map, min, max]);
    return null;
}

/** Keeps the Leaflet canvas sized to the (resizable) widget body. */
function ResizeHandler() {
    const map = useMap();
    useEffect(() => {
        const container = map.getContainer();
        const ro = new ResizeObserver(() => map.invalidateSize());
        ro.observe(container);
        // Initial fix-up after first layout.
        const t = setTimeout(() => map.invalidateSize(), 0);
        return () => {
            ro.disconnect();
            clearTimeout(t);
        };
    }, [map]);
    return null;
}

/**
 * All markers, with the ones on (almost) the same spot pulled apart (#895). Offsets are worked
 * out in screen pixels, so they are redone on every zoom: two people a street apart share a
 * spot in the overview and separate as soon as one zooms in.
 */
function MarkerLayers({
    markers,
    positions,
    hidden,
    spread,
    homeMarkerId,
    showDistance,
    onResolve,
}: {
    markers: MapMarker[];
    positions: Record<string, LatLon>;
    hidden: Set<string>;
    spread: boolean;
    homeMarkerId?: string;
    showDistance: boolean;
    onResolve: (id: string, pos: LatLon | null) => void;
}) {
    const map = useMap();
    const [zoom, setZoom] = useState(() => map.getZoom());
    useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
    const offsets = useMemo<Record<string, [number, number]>>(() => {
        if (!spread || !Number.isFinite(zoom)) return {};
        const points = markers
            .filter((m) => positions[m.id] && !hidden.has(m.id))
            .map((m) => {
                const p = map.project(positions[m.id], zoom);
                return { id: m.id, x: p.x, y: p.y };
            });
        return points.length > 1 ? spreadOffsets(points) : {};
    }, [spread, zoom, markers, positions, hidden, map]);
    const homePos = homeMarkerId ? (positions[homeMarkerId] ?? null) : null;
    return (
        <>
            {markers.map((m) => (
                <MarkerLayer
                    key={m.id}
                    marker={m}
                    homePos={homePos}
                    isHome={m.id === homeMarkerId}
                    showDistance={showDistance}
                    hidden={hidden.has(m.id)}
                    offset={offsets[m.id]}
                    onResolve={onResolve}
                />
            ))}
        </>
    );
}

/** Auto-fits the view to all resolved markers when "follow markers" is enabled.
 *  `maxZoom`, when configured, caps how far the auto-fit zooms in (and is the
 *  target zoom for the single-marker case); undefined keeps the built-in defaults. */
function FollowMarkers({
    positions,
    enabled,
    maxZoom,
}: {
    positions: Record<string, LatLon>;
    enabled: boolean;
    maxZoom?: number;
}) {
    const map = useMap();
    const list = Object.values(positions);
    // ~0.1 m precision: coarser rounding (e.g. 4 places ≈ 11 m) made a slowly
    // moving marker (a robot mower, a car crawling in a yard) never change the
    // key, so the effect never re-ran and the map stopped following it.
    const key = list.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join('|');
    useEffect(() => {
        if (!enabled || list.length === 0) return;
        let cancelled = false;
        // Whether a fit has already succeeded for the CURRENT positions (this effect
        // run). Once true we stop re-fitting on resize so a user/grid resize doesn't
        // abort in-flight tiles and blank the map. Reset whenever `key` changes.
        let fitted = false;
        const fit = () => {
            if (cancelled || fitted || !map) return;
            // Guard against a not-yet-laid-out container: getSize() returns 0 (or NaN)
            // before layout, and a NaN/0 size or zoom makes Leaflet try to load an
            // infinite number of tiles and throw. Leave `fitted` false so the resize
            // listener below re-attempts once the container has a real size.
            const size = map.getSize();
            if (!size.x || !size.y) return;
            const hasMax = Number.isFinite(maxZoom);
            try {
                if (list.length === 1) {
                    // Prefer the configured zoom; otherwise keep the previous "zoom in
                    // to at least 13" behavior so a lone marker isn't lost in the world view.
                    const cur = map.getZoom();
                    const z = hasMax ? (maxZoom as number) : Number.isFinite(cur) ? Math.max(cur, 13) : DEFAULT_ZOOM;
                    map.setView(list[0], z);
                } else {
                    const bounds = L.latLngBounds(list as L.LatLngTuple[]);
                    if (bounds.isValid())
                        map.fitBounds(bounds, { padding: [30, 30], maxZoom: hasMax ? (maxZoom as number) : 16 });
                }
                fitted = true;
            } catch {
                // Transient layout/zoom race — leave `fitted` false so the next
                // resize (or a positions change) re-attempts.
            }
        };
        // Fit once the map is ready and again whenever marker positions change (the
        // effect re-runs because `key` is in the deps). Also re-attempt on 'resize'
        // UNTIL the first successful fit: a position resolved from the prefetch cache
        // before the grid lays the container out makes the initial fit bail on a
        // 0-size container; without this retry the map would stay on the default
        // center until the next position change (looks like "map never centers").
        // After the first success `fitted` short-circuits further resize fits, so a
        // normal user/grid resize still does NOT re-fit (which would abort tiles).
        map.whenReady(fit);
        map.on('resize', fit);
        return () => {
            cancelled = true;
            map.off('resize', fit);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, enabled, maxZoom]);
    return null;
}

/** Recenters the map when a quick-access chip is clicked. Re-runs on every
 *  click (the `nonce` changes) even if the same chip is tapped twice. */
function FlyToController({ target }: { target: { pos: LatLon; zoom?: number; nonce: number } | null }) {
    const map = useMap();
    useEffect(() => {
        if (!target) return;
        // Guard against a not-yet-laid-out container (getSize() ~0) which would
        // make Leaflet try to load an infinite number of tiles and throw.
        const size = map.getSize();
        if (!size.x || !size.y) return;
        const cur = map.getZoom();
        const z = Number.isFinite(target.zoom) ? (target.zoom as number) : Number.isFinite(cur) ? cur : DEFAULT_ZOOM;
        try {
            map.flyTo(target.pos, z, { duration: 0.6 });
        } catch {
            // Transient layout/zoom race — the next click will retry.
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [target?.nonce]);
    return null;
}

/** Picks a readable label colour for a filled chip from the fill's perceived
 *  brightness. Two cases cannot be measured: a non-hex fill (CSS variable — the
 *  accent default) gets white, and a mostly transparent fill keeps the theme's
 *  text colour, because there the widget background still shows through. */
function labelOn(fill: string): string {
    const raw = /^#([0-9a-f]{3,8})$/i.exec(fill.trim())?.[1] ?? '';
    // #rgb / #rgba are shorthand for the doubled form; everything else is taken as is.
    const hex = raw.length <= 4 ? raw.replace(/./g, (c) => c + c) : raw;
    if (hex.length !== 6 && hex.length !== 8) return '#fff';
    if (hex.length === 8 && parseInt(hex.slice(6, 8), 16) < 128) return 'var(--text-primary)';
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.6 ? '#111827' : '#fff';
}

/** One map-type chip. The active type is filled with the accent colour, so the
 *  switcher doubles as an indicator of what is currently on screen. */
function StyleChip({
    style,
    label,
    active,
    onSelect,
}: {
    style: MapStyle;
    label: string;
    active: boolean;
    onSelect: () => void;
}) {
    return (
        <button
            type="button"
            // Marker + pressed state for tests and screen readers.
            data-aura-map-style={style}
            aria-pressed={active}
            onClick={(e) => {
                e.stopPropagation();
                onSelect();
            }}
            className="px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 hover:opacity-85 transition-opacity"
            style={{
                background: active ? 'var(--accent)' : 'var(--widget-bg)',
                color: active ? '#fff' : 'var(--text-primary)',
                border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                boxShadow: '0 1px 3px rgba(0,0,0,.25)',
                cursor: 'pointer',
            }}
            title={label}
        >
            {label}
        </button>
    );
}

/** Anchors one or more chip rows to a map corner. Rows stack vertically, so the
 *  quick-access chips and the map-type switcher can share a corner without
 *  covering each other. The wrapper stays click-through; the chips themselves
 *  re-enable pointer events. */
function CornerOverlay({
    corner,
    editMode,
    children,
}: {
    corner: MapChipsCorner;
    editMode?: boolean;
    children: React.ReactNode;
}) {
    const isTop = corner === 'top-left' || corner === 'top-right';
    const isLeft = corner === 'top-left' || corner === 'bottom-left';
    return (
        <div
            style={{
                position: 'absolute',
                [isTop ? 'top' : 'bottom']: 6,
                // Clear the zoom control, which Leaflet puts in the top-left corner.
                [isLeft ? 'left' : 'right']: corner === 'top-left' && !editMode ? 44 : 6,
                maxWidth: 'calc(100% - 12px)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: isLeft ? 'flex-start' : 'flex-end',
                gap: 4,
                zIndex: 1000,
                pointerEvents: 'none',
            }}
        >
            {children}
        </div>
    );
}

/** One wrapping row of chips inside a `CornerOverlay`. */
function ChipRow({ alignRight, children }: { alignRight: boolean; children: React.ReactNode }) {
    return (
        <div
            style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 4,
                justifyContent: alignRight ? 'flex-end' : 'flex-start',
            }}
        >
            {children}
        </div>
    );
}

/** A single quick-access chip pill. */
function QuickChip({ view, onJump }: { view: MapQuickView; onJump: (v: MapQuickView) => void }) {
    const color = view.color || 'var(--accent)';
    const filled = view.filled === true;
    return (
        <button
            type="button"
            onClick={(e) => {
                e.stopPropagation();
                onJump(view);
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 hover:opacity-85 transition-opacity"
            style={{
                background: filled ? color : 'var(--widget-bg)',
                color: filled ? labelOn(color) : 'var(--text-primary)',
                border: `1px solid ${color}`,
                boxShadow: '0 1px 3px rgba(0,0,0,.25)',
                cursor: 'pointer',
            }}
            title={view.label || 'Position'}
        >
            {view.emoji && <span style={{ lineHeight: 1 }}>{view.emoji}</span>}
            <span className="truncate max-w-[120px]">{view.label || 'Position'}</span>
        </button>
    );
}

export function MapWidget({ config, editMode }: WidgetProps) {
    const t = useT();
    const o = (config.options ?? {}) as MapOptions;
    const markers = useMemo<MapMarker[]>(() => (Array.isArray(o.markers) ? o.markers : []), [o.markers]);

    // ── Map type: starts from the admin config, switchable at runtime via chips ──
    // An own tile URL wins over the preset, whatever mapStyle says — older maps carry
    // tileUrl next to a preset mapStyle and must keep their server (#934).
    const hasCustom = typeof o.tileUrl === 'string' && o.tileUrl.trim() !== '';
    const cfgStyle: MapStyle = hasCustom
        ? 'custom'
        : o.mapStyle && o.mapStyle in TILE_PRESETS
          ? o.mapStyle
          : 'standard';
    const [styleOverride, setStyleOverride] = useState<MapStyle | null>(null);
    // Editing the type in the admin config drops a stale frontend selection.
    useEffect(() => setStyleOverride(null), [cfgStyle, o.tileUrl]);
    const activeStyle = styleOverride ?? cfgStyle;
    const customTiles = activeStyle === 'custom' && hasCustom;
    const preset = TILE_PRESETS[activeStyle as PresetStyle] ?? TILE_PRESETS.standard;
    const tileUrl = customTiles ? (o.tileUrl as string).trim() : preset.url;
    const attribution = customTiles ? (o.tileAttribution ?? '') : preset.attribution;
    const labelsUrl = !customTiles && o.satelliteLabels !== false ? preset.labelsUrl : undefined;
    // Own server: min/max are hard limits — levels it has no tiles for cannot be chosen.
    let zoomMin = customTiles ? (tileZoom(o.tileMinZoom) ?? 0) : 0;
    let zoomMax = customTiles ? (tileZoom(o.tileMaxZoom) ?? MAX_MAP_ZOOM) : MAX_MAP_ZOOM;
    if (zoomMin > zoomMax) [zoomMin, zoomMax] = [zoomMax, zoomMin];
    const nativeZoom = customTiles
        ? tileZoom(o.tileMaxZoom) !== undefined
            ? zoomMax
            : DEFAULT_NATIVE_ZOOM
        : preset.maxNativeZoom;
    // react-leaflet ignores option changes on a mounted TileLayer and the base layer
    // must not be remounted (see below), so a style switch patches the option in place.
    const baseLayerRef = useRef<L.TileLayer | null>(null);
    useEffect(() => {
        const layer = baseLayerRef.current;
        if (!layer || layer.options.maxNativeZoom === nativeZoom) return;
        layer.options.maxNativeZoom = nativeZoom;
        layer.redraw();
    }, [nativeZoom]);

    const showStyleChips = o.showStyleChips === true;
    const styleCorner = normalizeCorner(o.styleChipsCorner, 'top-left');
    // An empty/garbled choice list offers every preset rather than no chip at all.
    // The own server is offered only when one is configured.
    const styleChoices = useMemo<MapStyle[]>(() => {
        const all: MapStyle[] = hasCustom ? [...ALL_STYLES, 'custom'] : ALL_STYLES;
        const picked = Array.isArray(o.styleChoices) ? all.filter((st) => o.styleChoices?.includes(st)) : [];
        return picked.length ? picked : all;
    }, [o.styleChoices, hasCustom]);

    const followMarkers = o.followMarkers ?? true;
    const showDistance = !!o.showDistance;

    // Quick-access chips: show every configured entry so the user always gets
    // visual feedback; the jump itself is guarded against missing coordinates.
    const quickViews = useMemo<MapQuickView[]>(() => (Array.isArray(o.quickViews) ? o.quickViews : []), [o.quickViews]);
    const chipsPosition: MapChipsPosition = o.chipsPosition === 'below' ? 'below' : 'overlay';
    const chipsCorner = normalizeCorner(o.chipsCorner, 'top-right');
    const hasChips = quickViews.length > 0;
    const chipsBelow = hasChips && chipsPosition === 'below';
    const column =
        chipsBelow ||
        o.dayNav === true ||
        parseRangeChips(o.rangeChips).some((c) => c.range !== 'total') ||
        (o.lineChips === true && Array.isArray(o.lines) && o.lines.length > 0) ||
        o.timeline === true;

    // Live positions resolved for each chip (from DP / address / static coords).
    const [chipPositions, setChipPositions] = useState<Record<string, LatLon>>({});
    const onResolveChip = useCallback((id: string, pos: LatLon | null) => {
        setChipPositions((prev) => {
            if (!pos) {
                if (!(id in prev)) return prev;
                const next = { ...prev };
                delete next[id];
                return next;
            }
            const cur = prev[id];
            if (cur && cur[0] === pos[0] && cur[1] === pos[1]) return prev;
            return { ...prev, [id]: pos };
        });
    }, []);

    const [flyTarget, setFlyTarget] = useState<{ pos: LatLon; zoom?: number; nonce: number } | null>(null);
    const onJump = useCallback(
        (v: MapQuickView) => {
            const pos = chipPositions[v.id];
            if (!pos) return; // position not resolved yet (DP empty, address pending, coords missing)
            const z = Number(v.zoom);
            setFlyTarget((prev) => ({
                pos,
                zoom: Number.isFinite(z) ? z : undefined,
                nonce: (prev?.nonce ?? 0) + 1,
            }));
        },
        [chipPositions],
    );

    const [positions, setPositions] = useState<Record<string, LatLon>>({});
    const onResolve = useCallback((id: string, pos: LatLon | null) => {
        setPositions((prev) => {
            if (!pos) {
                if (!(id in prev)) return prev;
                const next = { ...prev };
                delete next[id];
                return next;
            }
            const cur = prev[id];
            if (cur && cur[0] === pos[0] && cur[1] === pos[1]) return prev;
            return { ...prev, [id]: pos };
        });
    }, []);

    // ── Lines (routes + tracks) ──
    const lines = useMemo<MapLine[]>(() => (Array.isArray(o.lines) ? o.lines : []), [o.lines]);
    const lineInfoCorner: MapLineInfoMode = o.lineInfo === 'off' ? 'off' : normalizeCorner(o.lineInfo, 'bottom-left');
    const [lineInfos, setLineInfos] = useState<Record<string, LineInfo>>({});
    const onLineInfo = useCallback((id: string, info: LineInfo | null) => {
        setLineInfos((prev) => {
            if (!info) {
                if (!(id in prev)) return prev;
                const next = { ...prev };
                delete next[id];
                return next;
            }
            return sameInfo(prev[id], info) ? prev : { ...prev, [id]: info };
        });
    }, []);
    // ── Time: range chips and paging like the charts (#929) ──
    // Recorded tracks follow the chips / paging / link group; without any, each line keeps its
    // own historyHours. Without chips the range is one day — the former day bar.
    const lang = useConfigStore((s) => (s.frontend.language ?? 'de') as Language);
    const rangeChips = parseRangeChips(o.rangeChips, t).filter((c) => c.range !== 'total');
    const firstChip = rangeChips[0];
    const navGroup = typeof o.navGroup === 'string' ? o.navGroup.trim() : '';
    const paging = o.dayNav === true;
    const nav = useChartNav({
        startRange: firstChip?.range ?? '24h',
        startCustomValue: firstChip?.value ?? 24,
        startCustomUnit: firstChip?.unit ?? 'h',
        startLead: firstChip?.lead,
        lockRange: false,
        paging,
        // A map pages to look at a day, so it opens on today unless switched off.
        startOnCurrent: o.dayNavDefault !== false,
        anchor: o.navAnchor === 'start' ? 'start' : 'end',
        group: navGroup,
        groupMode: o.navGroupMode === 'date' ? 'date' : 'all',
        dateDp: o.navDateDp ?? '',
        endDp: o.navEndDp ?? '',
        freeRange: o.navFreeRange === true,
        idleResetMinutes: Number(o.navIdleReset) || 0,
        rangeDp: o.navRangeDp ?? '',
        commandDp: o.navCommandDp ?? '',
    });
    const timeNav = rangeChips.length > 0 || paging || !!navGroup || !!(o.navRangeDp ?? '').trim();
    const navFixedStart = nav.window?.start;
    const navFixedEnd = nav.window?.end;
    const navSpanValue = nav.span?.value;
    const navSpanUnit = nav.span?.unit;
    const trackWin = useMemo<TrackWindow | null>(() => {
        if (!timeNav) return null;
        return {
            fixed:
                navFixedStart !== undefined && navFixedEnd !== undefined
                    ? { start: navFixedStart, end: navFixedEnd }
                    : null,
            span:
                navSpanValue !== undefined && navSpanUnit !== undefined
                    ? { value: navSpanValue, unit: navSpanUnit }
                    : null,
        };
    }, [timeNav, navFixedStart, navFixedEnd, navSpanValue, navSpanUnit]);
    const chipSize = chartControlSize(o.rangeChipSize);
    const rangeSelector =
        rangeChips.length > 0 ? (
            <div className={`nodrag flex ${chartControlGap(chipSize)} min-w-0 overflow-x-auto aura-no-scrollbar`}>
                {rangeChips.map((c) => {
                    const active = nav.chipKey === c.key;
                    return (
                        <button
                            key={c.key}
                            type="button"
                            className={`${chartControlCls(chipSize)} shrink-0 whitespace-nowrap`}
                            style={{
                                background: active ? 'var(--accent)' : 'var(--app-border)',
                                color: active ? '#fff' : 'var(--text-secondary)',
                            }}
                            aria-pressed={active}
                            data-aura-map-range={c.key}
                            onClick={() => nav.selectChip(c)}
                        >
                            {c.label}
                        </button>
                    );
                })}
            </div>
        ) : null;
    const navBar = paging ? <ChartNavBar nav={nav} chips={rangeChips} size={chartControlSize(o.navSize)} /> : null;
    const chipsAtBottom = chartControlsBelow(o.rangeChipPosition);
    const navAtBottom = chartControlsBelow(o.navPosition);
    const timeBarTop = (rangeSelector && !chipsAtBottom) || (navBar && !navAtBottom);
    const timeBarBottom = (rangeSelector && chipsAtBottom) || (navBar && navAtBottom);

    // ── Line chips: one line at a time, or each toggled on its own ──
    const lineChips = o.lineChips === true && lines.length > 0;
    const chipsMulti = o.lineChipsMulti === true;
    const [pickedLine, setPickedLine] = useState<string | null>(null);
    const [hiddenLines, setHiddenLines] = useState<Set<string>>(() => new Set());
    const isLineVisible = useCallback(
        (id: string) => {
            if (!lineChips) return true;
            if (chipsMulti) return !hiddenLines.has(id);
            const picked = lines.some((l) => l.id === pickedLine) ? pickedLine : lines[0]?.id;
            return id === picked;
        },
        [lineChips, chipsMulti, hiddenLines, pickedLine, lines],
    );
    const toggleLineChip = useCallback(
        (id: string) => {
            if (!chipsMulti) {
                setPickedLine(id);
                return;
            }
            setHiddenLines((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
            });
        },
        [chipsMulti],
    );
    const visibleLines = lines.filter((l) => isLineVisible(l.id));
    // A marker tied to lines (`markerId`) hides once none of its lines is shown (#895).
    const hiddenMarkers = useMemo(() => {
        const shown = new Map<string, boolean>();
        if (lineChips) {
            for (const l of lines) {
                if (l.markerId) shown.set(l.markerId, (shown.get(l.markerId) ?? false) || isLineVisible(l.id));
            }
        }
        return new Set([...shown].filter(([, on]) => !on).map(([id]) => id));
    }, [lineChips, lines, isLineVisible]);
    const lineChipList = lines.map((l, i) => ({
        id: l.id,
        label: lineInfos[l.id]?.label || l.label || `${i + 1}`,
        color: lineInfos[l.id]?.color || l.color || (l.source === 'route' ? ROUTE_COLOR : TRACK_COLOR),
    }));

    // Auto-fit covers the visible lines too: each contributes its bounding corners.
    const fitPositions = useMemo<Record<string, LatLon>>(() => {
        const out: Record<string, LatLon> = {};
        for (const [id, pos] of Object.entries(positions)) if (!hiddenMarkers.has(id)) out[id] = pos;
        for (const [id, info] of Object.entries(lineInfos)) {
            if (!info.bounds || !isLineVisible(id)) continue;
            out[`line:${id}:sw`] = info.bounds[0];
            out[`line:${id}:ne`] = info.bounds[1];
        }
        return out;
    }, [positions, lineInfos, isLineVisible, hiddenMarkers]);
    const infoRows = visibleLines
        .map((l) => lineInfos[l.id])
        .filter((i): i is LineInfo => !!i && (i.km != null || !!i.label));

    // ── Timeline: stays and trips of the first visible recorded track ──
    const timelineOn = o.timeline === true;
    const timelineInfo = timelineOn
        ? visibleLines.map((l) => lineInfos[l.id]).find((i) => i?.track !== undefined)
        : undefined;
    const stayRadius = Number.isFinite(o.stayRadius) && (o.stayRadius as number) > 0 ? (o.stayRadius as number) : 100;
    const stayMinutes =
        Number.isFinite(o.stayMinutes) && (o.stayMinutes as number) > 0 ? (o.stayMinutes as number) : 10;
    // Fixed markers name the places they sit on; moving ones (a person's own
    // position) would otherwise label every stay after themselves.
    const knownPlaces = useMemo<KnownPlace[]>(
        () =>
            markers
                .filter((m) => (m.mode === 'static' || m.mode === 'address') && positions[m.id])
                .map((m) => ({ pos: positions[m.id], label: m.label || (m.emoji ?? '') })),
        [markers, positions],
    );
    const [fitTarget, setFitTarget] = useState<{ bounds: [LatLon, LatLon]; nonce: number } | null>(null);
    const focusStay = useCallback(
        (pos: LatLon) => setFlyTarget((prev) => ({ pos, zoom: 16, nonce: (prev?.nonce ?? 0) + 1 })),
        [],
    );
    const focusMove = useCallback((points: LatLon[]) => {
        const bounds = trackBounds(points);
        if (bounds) setFitTarget((prev) => ({ bounds, nonce: (prev?.nonce ?? 0) + 1 }));
    }, []);

    // Coerce to finite values — a NaN center/zoom (e.g. from a half-edited config)
    // would put Leaflet into a broken NaN state.
    const rawCenter = o.center;
    const center: LatLon =
        Array.isArray(rawCenter) && Number.isFinite(rawCenter[0]) && Number.isFinite(rawCenter[1])
            ? [rawCenter[0], rawCenter[1]]
            : DEFAULT_CENTER;
    const zoom = Number.isFinite(o.zoom) ? (o.zoom as number) : DEFAULT_ZOOM;
    // Only pass a follow-mode zoom cap when the user actually configured one, so
    // an unset zoom keeps the built-in auto-fit behavior.
    const followMaxZoom = Number.isFinite(o.zoom) ? (o.zoom as number) : undefined;
    // In follow mode `o.zoom` is a MAX-zoom cap for the auto-fit, not the initial
    // view. Opening the container at that cap (often 19) shows an unrecognisable,
    // fully-zoomed-in patch of the default center until the first position
    // resolves — which reads as "the map takes forever to show my position".
    // Start from a sensible overview and let FollowMarkers zoom in once a
    // position is known. With follow off, `zoom` is the fixed user zoom.
    const initialZoom = followMarkers ? DEFAULT_ZOOM : zoom;

    return (
        <div
            style={{
                position: 'absolute',
                inset: 0,
                // Round to the theme radius directly rather than inheriting it: a
                // transparent map widget's frame drops its border-radius to 0 in
                // view mode (only the edit-mode dashed outline is rounded), so
                // `inherit` left the map with square corners in the live frontend.
                borderRadius: 'var(--widget-radius)',
                overflow: 'hidden',
                // Numeric z-index establishes a stacking context so Leaflet's internal
                // panes (z-index up to ~700) stay contained and don't paint over the
                // frame's edit chrome (z-10/20). In edit mode let clicks/drag pass
                // through so the "edit widget" button and grid dragging keep working.
                zIndex: 0,
                pointerEvents: editMode ? 'none' : 'auto',
                // Bars above/below the map (day, line chips, chip bar, timeline) lay out as a column.
                display: column ? 'flex' : undefined,
                flexDirection: column ? 'column' : undefined,
            }}
        >
            {/* Non-visual resolvers keep each chip's live position up to date. */}
            {quickViews.map((v) => (
                <QuickViewResolver key={v.id} view={v} onResolve={onResolveChip} />
            ))}

            {timeBarTop && (
                <TimeBar chips={!chipsAtBottom && rangeSelector} bar={!navAtBottom && navBar} below={false} />
            )}
            {lineChips && <LineChipBar chips={lineChipList} isActive={isLineVisible} onToggle={toggleLineChip} />}

            <div style={column ? { position: 'relative', flex: 1, minHeight: 0 } : { position: 'absolute', inset: 0 }}>
                <MapContainer
                    center={center}
                    zoom={Math.min(zoomMax, Math.max(zoomMin, initialZoom))}
                    minZoom={zoomMin}
                    maxZoom={zoomMax}
                    style={{ width: '100%', height: '100%' }}
                    // Disable interaction in edit mode so the widget can be dragged/resized on the grid.
                    dragging={!editMode}
                    scrollWheelZoom={!editMode}
                    doubleClickZoom={!editMode}
                    touchZoom={!editMode}
                    zoomControl={!editMode}
                >
                    {/* No key here on purpose: react-leaflet updates the url in place via
                        setUrl. Remounting the layer triggers Leaflet onAdd → _resetView,
                        which can throw "infinite number of tiles" and crash the tree. */}
                    <TileLayer
                        ref={baseLayerRef}
                        url={tileUrl}
                        attribution={attribution}
                        maxZoom={MAX_MAP_ZOOM}
                        maxNativeZoom={nativeZoom}
                    />
                    <ZoomLimits min={zoomMin} max={zoomMax} />
                    {/* Own pane above the tiles, below markers/lines; no pointer events so the
                        map underneath stays draggable. Adding/removing this extra layer is safe —
                        only remounting the base layer trips _resetView. */}
                    <Pane name="placeLabels" style={{ zIndex: 450, pointerEvents: 'none' }}>
                        {labelsUrl && <TileLayer url={labelsUrl} maxZoom={MAX_MAP_ZOOM} maxNativeZoom={nativeZoom} />}
                    </Pane>
                    <ResizeHandler />
                    <FollowMarkers positions={fitPositions} enabled={followMarkers} maxZoom={followMaxZoom} />
                    <FlyToController target={flyTarget} />
                    <FitController target={fitTarget} />
                    {lines.map((l) => (
                        <LineLayer
                            key={l.id}
                            line={l}
                            markers={markers}
                            positions={positions}
                            win={trackWin}
                            visible={isLineVisible(l.id)}
                            onInfo={onLineInfo}
                        />
                    ))}
                    <MarkerLayers
                        markers={markers}
                        positions={positions}
                        hidden={hiddenMarkers}
                        spread={o.markerSpread !== false}
                        homeMarkerId={o.homeMarkerId}
                        showDistance={showDistance}
                        onResolve={onResolve}
                    />
                </MapContainer>

                {/* Overlay chips float over the map, anchored per corner. Both groups
                    are rendered through the same corner wrapper, so putting them in
                    the same corner stacks them instead of overlapping. */}
                {CORNERS.map((corner) => {
                    const rows = [
                        hasChips && chipsPosition === 'overlay' && chipsCorner === corner ? (
                            <ChipRow key="quick" alignRight={corner.endsWith('right')}>
                                {quickViews.map((v) => (
                                    <div key={v.id} style={{ pointerEvents: 'auto' }}>
                                        <QuickChip view={v} onJump={onJump} />
                                    </div>
                                ))}
                            </ChipRow>
                        ) : null,
                        showStyleChips && styleCorner === corner ? (
                            <ChipRow key="style" alignRight={corner.endsWith('right')}>
                                {styleChoices.map((st) => (
                                    <div key={st} style={{ pointerEvents: 'auto' }}>
                                        <StyleChip
                                            style={st}
                                            label={t(STYLE_LABEL_KEYS[st])}
                                            active={st === activeStyle}
                                            onSelect={() => setStyleOverride(st)}
                                        />
                                    </div>
                                ))}
                            </ChipRow>
                        ) : null,
                        infoRows.length > 0 && lineInfoCorner === corner ? (
                            <div
                                key="lines"
                                className="flex flex-col gap-0.5 px-2 py-1 rounded-lg"
                                style={{
                                    pointerEvents: 'auto',
                                    background: 'var(--widget-bg)',
                                    color: 'var(--text-primary)',
                                    border: '1px solid var(--app-border)',
                                    boxShadow: '0 1px 3px rgba(0,0,0,.25)',
                                    maxWidth: '100%',
                                }}
                            >
                                {infoRows.map((info, i) => (
                                    <LineInfoRow key={i} info={info} />
                                ))}
                            </div>
                        ) : null,
                    ].filter(Boolean);
                    if (!rows.length) return null;
                    return (
                        <CornerOverlay key={corner} corner={corner} editMode={editMode}>
                            {rows}
                        </CornerOverlay>
                    );
                })}
            </div>

            {timeBarBottom && <TimeBar chips={chipsAtBottom && rangeSelector} bar={navAtBottom && navBar} below />}

            {/* Chip bar below the map (camera-widget style). */}
            {chipsBelow && (
                <div
                    style={{
                        flexShrink: 0,
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 6,
                        padding: 6,
                        overflow: 'auto',
                        background: 'var(--widget-bg)',
                        borderTop: '1px solid var(--app-border)',
                    }}
                >
                    {quickViews.map((v) => (
                        <QuickChip key={v.id} view={v} onJump={onJump} />
                    ))}
                </div>
            )}

            {timelineOn && (
                <Timeline
                    track={timelineInfo?.track ?? EMPTY_TRACK.points}
                    color={timelineInfo?.color ?? TRACK_COLOR}
                    radiusM={stayRadius}
                    minStayMin={stayMinutes}
                    places={knownPlaces}
                    lang={lang}
                    onFocusStay={focusStay}
                    onFocusMove={focusMove}
                />
            )}
        </div>
    );
}
