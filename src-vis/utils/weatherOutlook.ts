/**
 * The outlook of the weather widget's layouts „Prognose-Text“ and „Kennzahlen“ (#1089): what a
 * script used to compute into datapoints — warmest hour of the next day, the next rain, frost,
 * gusts, the pressure trend, the week — straight from the Open-Meteo forecast
 * (utils/weatherForecast). Pure: data, time and texts in, figures and sentences out.
 */
import type { WeatherData } from './weatherForecast';

const H = 3_600_000;

export interface WeatherStats {
    /** Temperature of the current hour. */
    tempNow: number | null;
    /** Weather code (WMO) of the current hour. */
    codeNow: number | null;
    max24: number | null;
    max24At: number | null;
    min24: number | null;
    min24At: number | null;
    /** First hour in the next 48 h with rain worth mentioning; null = none. */
    rainAt: number | null;
    rainProb48: number | null;
    rainSum48: number;
    /** Lowest temperature in the next 48 h at or below 0 °C. */
    frost48: boolean;
    min48: number | null;
    gust24: number | null;
    gust24At: number | null;
    /** Pressure now minus 12 h ago (hPa); null without both. */
    pressureTrend12: number | null;
    pressureNow: number | null;
}

/** Rain worth mentioning: a likely shower, or a measurable amount that is not unlikely. */
const isRainy = (prob: number | null, mm: number | null) =>
    (prob !== null && prob >= 60) || ((mm ?? 0) >= 0.1 && (prob === null || prob >= 30));

const round1 = (v: number) => Math.round(v * 10) / 10;

function hourRows(data: WeatherData, from: number, to: number) {
    const t = data.hourly;
    const v = (k: string, i: number) => t.values[k]?.[i] ?? null;
    return t.time
        .map((time, i) => ({
            time,
            temp: v('temperature_2m', i),
            prob: v('precipitation_probability', i),
            mm: v('precipitation', i),
            gust: v('wind_gusts_10m', i),
            pressure: v('pressure_msl', i),
            code: v('weather_code', i),
        }))
        .filter((r) => r.time >= from && r.time < to);
}

function extreme(rows: { time: number; val: number | null }[], kind: 'max' | 'min') {
    let best: { time: number; val: number } | null = null;
    for (const r of rows) {
        if (r.val === null) continue;
        if (!best || (kind === 'max' ? r.val > best.val : r.val < best.val)) best = { time: r.time, val: r.val };
    }
    return best;
}

export function weatherStats(data: WeatherData, now: number = Date.now()): WeatherStats {
    const hourStart = Math.floor(now / H) * H;
    const next24 = hourRows(data, hourStart, hourStart + 24 * H);
    const next48 = hourRows(data, hourStart, hourStart + 48 * H);
    const cur = hourRows(data, hourStart, hourStart + H)[0];
    const past12 = hourRows(data, hourStart - 12 * H, hourStart - 11 * H)[0];
    const max = extreme(
        next24.map((r) => ({ time: r.time, val: r.temp })),
        'max',
    );
    const min = extreme(
        next24.map((r) => ({ time: r.time, val: r.temp })),
        'min',
    );
    const min48 = extreme(
        next48.map((r) => ({ time: r.time, val: r.temp })),
        'min',
    );
    const gust = extreme(
        next24.map((r) => ({ time: r.time, val: r.gust })),
        'max',
    );
    const rain = next48.find((r) => isRainy(r.prob, r.mm));
    const probs = next48.map((r) => r.prob).filter((p): p is number => p !== null);
    const pNow = cur?.pressure ?? null;
    const pThen = past12?.pressure ?? null;
    return {
        tempNow: cur?.temp ?? null,
        codeNow: cur?.code ?? null,
        max24: max ? round1(max.val) : null,
        max24At: max?.time ?? null,
        min24: min ? round1(min.val) : null,
        min24At: min?.time ?? null,
        rainAt: rain?.time ?? null,
        rainProb48: probs.length ? Math.max(...probs) : null,
        rainSum48: round1(next48.reduce((a, r) => a + (r.mm ?? 0), 0)),
        frost48: min48 !== null && min48.val <= 0,
        min48: min48 ? round1(min48.val) : null,
        gust24: gust ? Math.round(gust.val) : null,
        gust24At: gust?.time ?? null,
        pressureTrend12: pNow !== null && pThen !== null ? round1(pNow - pThen) : null,
        pressureNow: pNow !== null ? Math.round(pNow) : null,
    };
}

export interface WeekOutlook {
    rainDays: number;
    warmestDay: number | null;
    warmestMax: number | null;
}

/** The next 7 days from today: rain days (likely or ≥ 1 mm) and the warmest one. */
export function weekOutlook(data: WeatherData, now: number = Date.now()): WeekOutlook {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    const today = d.getTime();
    const t = data.daily;
    let rainDays = 0;
    let warm: { time: number; val: number } | null = null;
    t.time.forEach((time, i) => {
        if (time < today || time >= today + 7 * 24 * H) return;
        const prob = t.values.precipitation_probability_max?.[i] ?? null;
        const sum = t.values.precipitation_sum?.[i] ?? null;
        if ((prob !== null && prob >= 50) || (sum ?? 0) >= 1) rainDays++;
        const max = t.values.temperature_2m_max?.[i] ?? null;
        if (max !== null && (!warm || max > warm.val)) warm = { time, val: max };
    });
    const w = warm as { time: number; val: number } | null;
    return { rainDays, warmestDay: w?.time ?? null, warmestMax: w ? Math.round(w.val) : null };
}

/** „heute 14 Uhr“, „morgen 6 Uhr“, „Do 15 Uhr“ (en: „today 14:00“). */
export function whenText(
    ts: number,
    now: number,
    lang: string,
    words: { today: string; tomorrow: string },
    withHour = true,
): string {
    const day = (x: number) => {
        const d = new Date(x);
        d.setHours(0, 0, 0, 0);
        return d.getTime();
    };
    const diff = Math.round((day(ts) - day(now)) / (24 * H));
    const name =
        diff === 0
            ? words.today
            : diff === 1
              ? words.tomorrow
              : new Date(ts).toLocaleDateString(lang, { weekday: 'short' }).replace('.', '');
    if (!withHour) return name;
    const h = new Date(ts).getHours();
    return lang.startsWith('de') ? `${name} ${h} Uhr` : `${name} ${String(h).padStart(2, '0')}:00`;
}

export type OutlookLineId = 'now' | 'temp' | 'rain' | 'wind' | 'pressure' | 'week';

export interface OutlookLine {
    id: OutlookLineId;
    text: string;
}

type T = (key: string, vars?: Record<string, string | number>) => string;

/**
 * The six lines of the „Prognose-Text“ layout. `describe` names a weather code
 * (the weather widget's own wording). Lines without data are left out.
 */
export function outlookLines(
    data: WeatherData,
    now: number,
    lang: string,
    t: T,
    describe: (code: number) => string,
): OutlookLine[] {
    const s = weatherStats(data, now);
    const w = weekOutlook(data, now);
    const words = { today: t('wx.today'), tomorrow: t('wx.tomorrow') };
    const when = (ts: number) => whenText(ts, now, lang, words);
    const num = (v: number, d = 0) => v.toLocaleString(lang, { maximumFractionDigits: d, minimumFractionDigits: d });
    const out: OutlookLine[] = [];
    if (s.codeNow !== null)
        out.push({
            id: 'now',
            text:
                s.tempNow !== null
                    ? t('wx.nowText', { desc: describe(s.codeNow), temp: num(s.tempNow) })
                    : describe(s.codeNow),
        });
    if (s.min24 !== null && s.max24 !== null && s.max24At !== null)
        out.push({
            id: 'temp',
            text: t('wx.tempText', { min: num(s.min24), max: num(s.max24), when: when(s.max24At) }),
        });
    out.push({
        id: 'rain',
        text:
            s.rainAt === null
                ? t('wx.rainNone')
                : t('wx.rainText', {
                      when: when(s.rainAt),
                      prob: s.rainProb48 ?? 0,
                      sum: num(s.rainSum48, 1),
                  }),
    });
    if (s.gust24 !== null && s.gust24At !== null)
        out.push({
            id: 'wind',
            text:
                s.gust24 < 30
                    ? t('wx.windCalm', { gust: s.gust24 })
                    : t('wx.windText', { gust: s.gust24, when: when(s.gust24At) }),
        });
    if (s.pressureTrend12 !== null && s.pressureNow !== null) {
        const d = s.pressureTrend12;
        out.push({
            id: 'pressure',
            text:
                d >= 1
                    ? t('wx.pressureRising', { d: num(d, 1), p: s.pressureNow })
                    : d <= -1
                      ? t('wx.pressureFalling', { d: num(Math.abs(d), 1), p: s.pressureNow })
                      : t('wx.pressureSteady', { p: s.pressureNow }),
        });
    }
    if (w.warmestDay !== null && w.warmestMax !== null) {
        const day = whenText(w.warmestDay, now, lang, words, false);
        out.push({
            id: 'week',
            text:
                w.rainDays === 0
                    ? t('wx.weekDry', { day, max: w.warmestMax })
                    : t(w.rainDays === 1 ? 'wx.weekRainOne' : 'wx.weekRain', {
                          n: w.rainDays,
                          day,
                          max: w.warmestMax,
                      }),
        });
    }
    return out;
}
