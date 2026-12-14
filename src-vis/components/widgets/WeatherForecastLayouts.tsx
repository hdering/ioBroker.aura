import { useEffect, useState } from 'react';
import {
    CalendarDays,
    CloudRain,
    Gauge,
    Loader,
    Snowflake,
    Thermometer,
    ThermometerSnowflake,
    Umbrella,
    Wind,
} from 'lucide-react';
import { useT, type TranslationKey } from '../../i18n';
import { loadWeather, type WeatherData } from '../../utils/weatherForecast';
import { outlookLines, weatherStats, whenText, type OutlookLineId } from '../../utils/weatherOutlook';

/**
 * The weather widget's layouts „Prognose-Text“ (`outlook`) and „Kennzahlen“ (`stats`) (#1089):
 * the same place as the widget, the hourly forecast of Open-Meteo (shared with the weather
 * chart series, utils/weatherForecast) turned into six lines or six figures — what a script
 * used to write into datapoints.
 */

const REFRESH_MS = 30 * 60_000;

function useForecast(place: { lat: number; lon: number } | null) {
    const [data, setData] = useState<WeatherData | null>(null);
    const [error, setError] = useState(false);
    const [tick, setTick] = useState(0);
    useEffect(() => {
        const id = globalThis.setInterval(() => setTick((n) => n + 1), REFRESH_MS);
        return () => clearInterval(id);
    }, []);
    useEffect(() => {
        if (!place) return;
        let alive = true;
        loadWeather(place.lat, place.lon, 'current')
            .then((d) => {
                if (!alive) return;
                setData(d);
                setError(false);
            })
            .catch(() => alive && setError(true));
        return () => {
            alive = false;
        };
    }, [place?.lat, place?.lon, tick]); // eslint-disable-line react-hooks/exhaustive-deps
    return { data, error };
}

const LINE_ICON: Record<OutlookLineId, { Icon: typeof Thermometer; color: string; period: string }> = {
    now: { Icon: Thermometer, color: 'var(--text-secondary)', period: 'wx.period.now' },
    temp: { Icon: Thermometer, color: 'var(--accent-yellow)', period: 'wx.period.24h' },
    rain: { Icon: Umbrella, color: 'var(--accent)', period: 'wx.period.48h' },
    wind: { Icon: Wind, color: 'var(--text-secondary)', period: 'wx.period.24h' },
    pressure: { Icon: Gauge, color: 'var(--accent-green)', period: 'wx.period.12h' },
    week: { Icon: CalendarDays, color: 'var(--accent-red)', period: 'wx.period.7d' },
};

export function WeatherForecastLayout({
    layout,
    place,
    lang,
    describe,
    emoji,
    fontScale = 1,
}: {
    layout: 'outlook' | 'stats';
    place: { lat: number; lon: number } | null;
    lang: string;
    describe: (code: number) => string;
    emoji: (code: number) => string;
    fontScale?: number;
}) {
    const t = useT();
    const tt = (key: string, vars?: Record<string, string | number>) => t(key as TranslationKey, vars);
    const { data, error } = useForecast(place);
    const now = Date.now();
    const px = (n: number) => `${Math.round(n * fontScale)}px`;

    if (!data)
        return (
            <div
                className="h-full flex items-center justify-center gap-2 text-xs"
                style={{ color: 'var(--text-secondary)' }}
            >
                {error ? t('weather.noData') : <Loader size={14} className="animate-spin" />}
            </div>
        );

    if (layout === 'outlook') {
        const lines = outlookLines(data, now, lang, tt, describe);
        const code = weatherStats(data, now).codeNow;
        return (
            <div
                data-aura-weather-outlook
                className="h-full grid items-center gap-x-2.5 gap-y-1 overflow-hidden"
                style={{ gridTemplateColumns: 'auto auto 1fr', gridAutoRows: 'minmax(0, 1fr)' }}
            >
                {lines.map((l) => {
                    const def = LINE_ICON[l.id];
                    return (
                        <div key={l.id} className="contents">
                            <span className="flex justify-center" style={{ color: def.color }}>
                                {l.id === 'now' && code !== null ? (
                                    <span style={{ fontSize: px(22), lineHeight: 1 }}>{emoji(code)}</span>
                                ) : (
                                    <def.Icon size={Math.round(16 * fontScale)} />
                                )}
                            </span>
                            <span
                                className="font-semibold whitespace-nowrap"
                                style={{ color: 'var(--text-secondary)', fontSize: px(12) }}
                            >
                                {t(def.period as TranslationKey)}
                            </span>
                            <span
                                className={`truncate ${l.id === 'now' ? 'font-bold' : ''}`}
                                style={{ color: 'var(--text-primary)', fontSize: px(l.id === 'now' ? 17 : 14) }}
                                title={l.text}
                            >
                                {l.text}
                            </span>
                        </div>
                    );
                })}
            </div>
        );
    }

    // ── Kennzahlen ──
    const s = weatherStats(data, now);
    const words = { today: t('wx.today'), tomorrow: t('wx.tomorrow') };
    const n1 = (v: number) => v.toLocaleString(lang, { maximumFractionDigits: 1 });
    const tempColor = (v: number | null) =>
        v === null
            ? undefined
            : v <= 0
              ? 'var(--accent)'
              : v >= 30
                ? 'var(--accent-red)'
                : v >= 25
                  ? 'var(--accent-yellow)'
                  : undefined;
    const tiles: { id: string; Icon: typeof Thermometer; title: string; value: string; color?: string }[] = [
        {
            id: 'rain',
            Icon: CloudRain,
            title: t('wx.stat.rain'),
            value: s.rainAt !== null ? whenText(s.rainAt, now, lang, words) : t('wx.stat.noRain'),
            color: s.rainAt !== null ? 'var(--accent)' : 'var(--accent-green)',
        },
        {
            id: 'frost',
            Icon: Snowflake,
            title: t('wx.stat.frost'),
            value: s.frost48 ? t('wx.stat.frostYes') : t('wx.stat.frostNo'),
            color: s.frost48 ? 'var(--accent)' : 'var(--accent-green)',
        },
        {
            id: 'max',
            Icon: Thermometer,
            title: t('wx.stat.max'),
            value: s.max24 !== null ? `${n1(s.max24)} °C` : '–',
            color: tempColor(s.max24),
        },
        {
            id: 'min',
            Icon: ThermometerSnowflake,
            title: t('wx.stat.min'),
            value: s.min24 !== null ? `${n1(s.min24)} °C` : '–',
            color: tempColor(s.min24),
        },
        {
            id: 'gust',
            Icon: Wind,
            title: t('wx.stat.gust'),
            value: s.gust24 !== null ? `${s.gust24} km/h` : '–',
            color:
                s.gust24 === null
                    ? undefined
                    : s.gust24 >= 50
                      ? 'var(--accent-red)'
                      : s.gust24 >= 35
                        ? 'var(--accent-yellow)'
                        : 'var(--accent-green)',
        },
        {
            id: 'pressure',
            Icon: Gauge,
            title: t('wx.stat.pressure'),
            value: s.pressureTrend12 !== null ? `${s.pressureTrend12 > 0 ? '+' : ''}${n1(s.pressureTrend12)} hPa` : '–',
            color:
                s.pressureTrend12 === null
                    ? undefined
                    : s.pressureTrend12 <= -4
                      ? 'var(--accent-red)'
                      : s.pressureTrend12 <= -2
                        ? 'var(--accent-yellow)'
                        : 'var(--accent-green)',
        },
    ];
    return (
        <div className="h-full" style={{ containerType: 'inline-size' }}>
            <div
                data-aura-weather-stats
                className="aura-weather-stats h-full grid gap-1.5"
                style={{
                    // Six figures in even rows: 3 × 2, or 2 × 3 when the widget is narrow.
                    gridTemplateColumns: 'repeat(var(--wx-cols, 3), minmax(0, 1fr))',
                    gridAutoRows: 'minmax(0, 1fr)',
                }}
            >
                {tiles.map((tile) => (
                    <div
                        key={tile.id}
                        data-aura-weather-stat={tile.id}
                        className="rounded-lg px-2 py-1.5 flex flex-col justify-center min-w-0"
                        style={{ background: 'var(--app-bg)' }}
                    >
                        <span
                            className="flex items-center gap-1 truncate"
                            style={{ color: 'var(--text-secondary)', fontSize: px(11) }}
                        >
                            <tile.Icon size={Math.round(13 * fontScale)} className="shrink-0" />
                            {tile.title}
                        </span>
                        <span
                            className="font-semibold truncate"
                            style={{ color: tile.color ?? 'var(--text-primary)', fontSize: px(16) }}
                            title={tile.value}
                        >
                            {tile.value}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}
