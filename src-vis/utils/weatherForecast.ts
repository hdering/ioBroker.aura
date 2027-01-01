/**
 * Weather as a chart source (#1089): the forecast of Open-Meteo, fetched by the browser like
 * the weather widget does, as time series the advanced chart draws next to history — no script,
 * no forecast written into a database.
 *
 * - `current`: 14 days back (the model's analysis of what happened) and 16 days ahead.
 * - `previous`: what was forecast the day before (Open-Meteo's previous-runs API,
 *   `*_previous_day1`) for the past, the current forecast from now on — "Prognose" next to
 *   "gemessen" shows how good the forecast was.
 *
 * Daily fields sit at noon of their day. One fetch per place and API serves every chart, kept
 * for 30 minutes. The pure parts (points, daily reduction) are exported for the tests.
 */
/** `analysis`: the current model up to now only — what fell, next to a forecast series. */
export type WeatherRun = 'current' | 'previous' | 'analysis';

export interface WeatherFieldDef {
    id: string;
    /** Open-Meteo variable: hourly, or daily for a day field. */
    api: string;
    daily?: boolean;
    unit: string;
    /** Hourly variable a `previous` day field is reduced from, and how. */
    fromHourly?: { api: string; reduce: 'max' | 'min' | 'sum' };
    /** The previous-runs API has it (hourly; precipitation probability it has not). */
    previous?: boolean;
}

export const WEATHER_FIELDS: WeatherFieldDef[] = [
    { id: 'temperature', api: 'temperature_2m', unit: '°C', previous: true },
    { id: 'apparentTemperature', api: 'apparent_temperature', unit: '°C', previous: true },
    { id: 'humidity', api: 'relative_humidity_2m', unit: '%', previous: true },
    { id: 'precipitation', api: 'precipitation', unit: 'mm', previous: true },
    { id: 'precipitationProbability', api: 'precipitation_probability', unit: '%' },
    { id: 'windSpeed', api: 'wind_speed_10m', unit: 'km/h', previous: true },
    { id: 'windGusts', api: 'wind_gusts_10m', unit: 'km/h', previous: true },
    { id: 'pressure', api: 'pressure_msl', unit: 'hPa', previous: true },
    { id: 'cloudCover', api: 'cloud_cover', unit: '%', previous: true },
    {
        id: 'dayTemperatureMax',
        api: 'temperature_2m_max',
        daily: true,
        unit: '°C',
        fromHourly: { api: 'temperature_2m', reduce: 'max' },
    },
    {
        id: 'dayTemperatureMin',
        api: 'temperature_2m_min',
        daily: true,
        unit: '°C',
        fromHourly: { api: 'temperature_2m', reduce: 'min' },
    },
    {
        id: 'dayPrecipitation',
        api: 'precipitation_sum',
        daily: true,
        unit: 'mm',
        fromHourly: { api: 'precipitation', reduce: 'sum' },
    },
    { id: 'dayPrecipitationProbability', api: 'precipitation_probability_max', daily: true, unit: '%' },
    {
        id: 'dayWindGusts',
        api: 'wind_gusts_10m_max',
        daily: true,
        unit: 'km/h',
        fromHourly: { api: 'wind_gusts_10m', reduce: 'max' },
    },
    { id: 'daySunshine', api: 'sunshine_duration', daily: true, unit: 'h' },
];

export const WEATHER_FIELD_IDS = WEATHER_FIELDS.map((f) => f.id);

export function weatherField(id: string | undefined): WeatherFieldDef | undefined {
    return WEATHER_FIELDS.find((f) => f.id === id);
}

/** One answer of the API: times in ms, a value array per variable (null where there is none). */
export interface WeatherTable {
    time: number[];
    values: Record<string, (number | null)[]>;
}

export interface WeatherData {
    hourly: WeatherTable;
    daily: WeatherTable;
    /** previous-runs: `<api>_previous_day1` per hourly variable. */
    previous?: WeatherTable;
}

// weather_code rides along for the outlook texts (weather widget layouts), it is no chart field.
const HOURLY = [...WEATHER_FIELDS.filter((f) => !f.daily).map((f) => f.api), 'weather_code'];
const DAILY = [...WEATHER_FIELDS.filter((f) => f.daily).map((f) => f.api), 'weather_code'];
const PREVIOUS = WEATHER_FIELDS.filter((f) => !f.daily && f.previous).map((f) => f.api);
const PAST_DAYS = 14;
const FORECAST_DAYS = 16;
const TTL_MS = 30 * 60_000;
const NOON = 12 * 3_600_000;

function table(raw: unknown, keys: string[], suffix = ''): WeatherTable {
    const obj = (raw ?? {}) as Record<string, unknown>;
    const time = Array.isArray(obj.time) ? (obj.time as number[]).map((t) => t * 1000) : [];
    const values: Record<string, (number | null)[]> = {};
    for (const k of keys) {
        const arr = obj[`${k}${suffix}`];
        values[k] = Array.isArray(arr) ? arr.map((v) => (typeof v === 'number' ? v : null)) : [];
    }
    return { time, values };
}

/** Parse the forecast API's answer (timeformat=unixtime). */
export function parseForecast(json: unknown): Omit<WeatherData, 'previous'> {
    const j = (json ?? {}) as { hourly?: unknown; daily?: unknown };
    return { hourly: table(j.hourly, HOURLY), daily: table(j.daily, DAILY) };
}

/** Parse the previous-runs answer: `<api>_previous_day1` filed under `<api>`. */
export function parsePrevious(json: unknown): WeatherTable {
    return table((json as { hourly?: unknown } | null)?.hourly, PREVIOUS, '_previous_day1');
}

const cache = new Map<string, { at: number; data: Promise<unknown> }>();

function cachedJson(url: string, fetchImpl: typeof fetch): Promise<unknown> {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
    const data = fetchImpl(url).then((r) => {
        if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`);
        return r.json() as Promise<unknown>;
    });
    cache.set(url, { at: Date.now(), data });
    // A failed answer is not kept: the next chart refresh asks again.
    data.catch(() => cache.delete(url));
    return data;
}

const coord = (v: number) => v.toFixed(4);

export function forecastUrl(lat: number, lon: number): string {
    return (
        `https://api.open-meteo.com/v1/forecast?latitude=${coord(lat)}&longitude=${coord(lon)}` +
        `&hourly=${HOURLY.join(',')}&daily=${DAILY.join(',')}` +
        `&past_days=${PAST_DAYS}&forecast_days=${FORECAST_DAYS}` +
        `&timezone=auto&timeformat=unixtime&wind_speed_unit=kmh`
    );
}

export function previousUrl(lat: number, lon: number): string {
    return (
        `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${coord(lat)}&longitude=${coord(lon)}` +
        `&hourly=${PREVIOUS.map((k) => `${k}_previous_day1`).join(',')}` +
        `&past_days=${PAST_DAYS}&forecast_days=2&timezone=auto&timeformat=unixtime&wind_speed_unit=kmh`
    );
}

/** The forecast (and, for `previous`, the previous runs) for a place. Shared by every chart. */
export async function loadWeather(
    lat: number,
    lon: number,
    run: WeatherRun,
    fetchImpl: typeof fetch = fetch,
): Promise<WeatherData> {
    const base = parseForecast(await cachedJson(forecastUrl(lat, lon), fetchImpl));
    if (run !== 'previous') return base;
    const previous = await cachedJson(previousUrl(lat, lon), fetchImpl)
        .then(parsePrevious)
        .catch(() => undefined);
    return { ...base, previous };
}

function dayStart(ts: number): number {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
}

/** Hourly values reduced to one per local day, at noon. */
export function reduceDaily(
    time: number[],
    values: (number | null)[],
    reduce: 'max' | 'min' | 'sum',
): [number, number][] {
    const days = new Map<number, number[]>();
    time.forEach((t, i) => {
        const v = values[i];
        if (v === null || v === undefined) return;
        const d = dayStart(t);
        const list = days.get(d) ?? [];
        list.push(v);
        days.set(d, list);
    });
    return [...days.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([d, vs]): [number, number] => [
            d + NOON,
            reduce === 'max'
                ? Math.max(...vs)
                : reduce === 'min'
                  ? Math.min(...vs)
                  : Math.round(vs.reduce((a, b) => a + b, 0) * 10) / 10,
        ]);
}

/**
 * The points of `field` in [start, end]. `previous` takes the day-before forecast up to `now`
 * and the current one after it (a gap in the previous run is filled from the current one).
 */
export function weatherPoints(
    data: WeatherData,
    fieldId: string,
    run: WeatherRun,
    start: number,
    end: number,
    now: number = Date.now(),
): [number, number][] {
    const f = weatherField(fieldId);
    if (!f) return [];
    let pts: [number, number][];
    if (f.daily) {
        const t = data.daily;
        pts = t.time
            .map((time, i): [number, number | null] => [time + NOON, t.values[f.api]?.[i] ?? null])
            .filter((p): p is [number, number] => p[1] !== null);
        // Sunshine comes in seconds.
        if (f.id === 'daySunshine') pts = pts.map(([ts, v]) => [ts, Math.round((v / 3600) * 10) / 10]);
        if (run === 'previous' && f.fromHourly && data.previous) {
            const prev = reduceDaily(
                data.previous.time,
                data.previous.values[f.fromHourly.api] ?? [],
                f.fromHourly.reduce,
            ).filter(([ts]) => dayStart(ts) < dayStart(now));
            const prevDays = new Set(prev.map(([ts]) => ts));
            pts = [...prev, ...pts.filter(([ts]) => !prevDays.has(ts) && dayStart(ts) >= dayStart(now))];
        }
    } else {
        const t = data.hourly;
        const current = new Map<number, number>();
        t.time.forEach((time, i) => {
            const v = t.values[f.api]?.[i];
            if (v !== null && v !== undefined) current.set(time, v);
        });
        if (run === 'previous' && f.previous && data.previous) {
            const p = data.previous;
            p.time.forEach((time, i) => {
                const v = p.values[f.api]?.[i];
                if (time <= now && v !== null && v !== undefined) current.set(time, v);
            });
        }
        pts = [...current.entries()].sort((a, b) => a[0] - b[0]);
    }
    if (run === 'analysis') pts = pts.filter(([ts]) => (f.daily ? ts - NOON < now : ts <= now));
    return pts.filter(([ts]) => ts >= start && ts <= end).sort((a, b) => a[0] - b[0]);
}

/** Last timestamp the forecast reaches — how far a chart may page into the future. */
export function weatherNewest(data: WeatherData, fieldId: string): number | null {
    const f = weatherField(fieldId);
    if (!f) return null;
    const time = f.daily ? data.daily.time.map((t) => t + NOON) : data.hourly.time;
    return time.length ? time[time.length - 1] : null;
}
