import { useState, useEffect, useLayoutEffect, useMemo } from 'react';
import { Cloud, Loader } from 'lucide-react';
import type { WidgetProps, CustomGrid } from '../../types';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useAdapterWeather } from '../../hooks/useAdapterWeather';
import { loadWeatherCache, saveWeatherCache } from '../../utils/weatherCache';
import { useT, type Language } from '../../i18n';
import { useConfigStore } from '../../store/configStore';
import { CustomGridView } from './CustomGridView';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { systemLocation } from '../../hooks/systemLocation';
import { WeatherForecastLayout } from './WeatherForecastLayouts';
import { WeatherEffects, useNight } from './WeatherEffects';
import { useIsDarkTheme } from '../../contexts/BrightnessContext';

// ── Default 3×3 grid used when layout='custom' has no overrides ──────────────
export const DEFAULT_WEATHER_GRID: CustomGrid = [
    { type: 'title', align: 'left', valign: 'top', colSpan: 3 },
    { type: 'empty' },
    { type: 'empty' },
    { type: 'component', componentKey: 'weather-icon', align: 'center', valign: 'middle' },
    { type: 'value', fontSize: 32, bold: true, align: 'left', valign: 'middle', colSpan: 2 },
    { type: 'empty' },
    { type: 'component', componentKey: 'forecast', align: 'left', valign: 'middle', colSpan: 3 },
    { type: 'empty' },
    { type: 'empty' },
];

// ── Open-Meteo types ──────────────────────────────────────────────────────────
interface WeatherData {
    current: {
        temperature_2m: number;
        apparent_temperature: number;
        relative_humidity_2m: number;
        weather_code: number;
        wind_speed_10m: number;
        cloud_cover?: number;
        precipitation?: number;
        pressure_msl?: number;
    };
    daily: {
        time: string[];
        weather_code: number[];
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        precipitation_probability_max?: number[];
        precipitation_sum?: number[];
    };
}

// ── Brightsky (DWD) warning types ─────────────────────────────────────────────
type Severity = 'minor' | 'moderate' | 'severe' | 'extreme';

// Raw item from Brightsky /alerts: text fields are language-suffixed (no plain
// `headline`/`event`/`description`) and `severity` is lowercase.
interface RawDwdAlert {
    id: number;
    headline_en: string | null;
    headline_de: string | null;
    description_en: string | null;
    description_de: string | null;
    event_en: string | null;
    event_de: string | null;
    severity: string;
    onset: string;
    expires: string | null;
}

// Normalized warning the UI renders (localized text + lowercased severity).
interface DwdWarning {
    id: number;
    headline: string;
    description: string | null;
    severity: Severity;
    event: string;
    onset: string;
    expires: string | null;
}

// Map a raw Brightsky alert to the normalized shape, picking the active language
// (falling back to the other language) and coercing severity to a known key.
function normalizeAlert(a: RawDwdAlert, lang: Language): DwdWarning {
    const pick = (de: string | null, en: string | null) => (lang === 'de' ? (de ?? en) : (en ?? de)) ?? '';
    const sev = String(a.severity ?? '').toLowerCase();
    const severity: Severity =
        sev === 'extreme' || sev === 'severe' || sev === 'moderate' ? (sev as Severity) : 'minor';
    return {
        id: a.id,
        headline: pick(a.headline_de, a.headline_en),
        description:
            (lang === 'de' ? (a.description_de ?? a.description_en) : (a.description_en ?? a.description_de)) ?? null,
        severity,
        event: pick(a.event_de, a.event_en),
        onset: a.onset,
        expires: a.expires,
    };
}

type TFn = (key: Parameters<ReturnType<typeof useT>>[0], vars?: Record<string, string | number>) => string;

function getWeatherInfo(code: number, t: TFn): { desc: string; emoji: string } {
    // WMO weather codes (Open-Meteo): 0 clear, 1 mainly clear, 2 partly cloudy, 3 overcast.
    if (code === 0) return { desc: t('weather.sunny'), emoji: '☀️' };
    if (code === 1) return { desc: t('weather.mainlyClear'), emoji: '🌤️' };
    if (code === 2) return { desc: t('weather.partlyCloudy'), emoji: '⛅' };
    if (code === 3) return { desc: t('weather.overcast'), emoji: '☁️' };
    if (code === 45 || code === 48) return { desc: t('weather.fog'), emoji: '🌫️' };
    if (code >= 51 && code <= 57) return { desc: t('weather.drizzle'), emoji: '🌦️' };
    if (code >= 61 && code <= 67) return { desc: t('weather.rain'), emoji: '🌧️' };
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { desc: t('weather.snow'), emoji: '❄️' };
    if (code >= 80 && code <= 82) return { desc: t('weather.showers'), emoji: '🌦️' };
    if (code >= 95 && code <= 99) return { desc: t('weather.thunderstorm'), emoji: '⛈️' };
    return { desc: t('weather.unknown'), emoji: '🌡️' };
}

function dayName(dateStr: string, t: TFn): string {
    const day = new Date(dateStr).getDay();
    return t(`cal.day.${day}` as Parameters<TFn>[0]);
}

// "ab X°C → Farbe" semantics. Returns the color of the highest threshold whose
// `from` is <= temp; undefined if no threshold matches (caller falls back to default).
function getTempBarColor(temp: number, thresholds?: [number, string][]): string | undefined {
    if (!thresholds?.length) return undefined;
    const sorted = [...thresholds].sort((a, b) => a[0] - b[0]);
    let chosen: string | undefined;
    for (const [from, c] of sorted) {
        if (temp >= from) chosen = c;
        else break;
    }
    return chosen;
}

// Rain amount as a short string: whole "0" for dry days (no noisy "0.0"),
// one decimal otherwise. Used everywhere a mm value is shown so the forecast
// column stays consistent instead of dropping the amount on dry days.
function fmtRainMm(v: number): string {
    return v > 0 ? v.toFixed(1) : '0';
}

const SEVERITY_COLOR: Record<Severity, string> = {
    minor: '#f59e0b',
    moderate: '#f97316',
    severe: '#ef4444',
    extreme: '#7c3aed',
};

const SEVERITY_EMOJI: Record<Severity, string> = {
    minor: '⚠️',
    moderate: '🔶',
    severe: '🔴',
    extreme: '🟣',
};

// ── Warnings panel ────────────────────────────────────────────────────────────
function WarningsPanel({
    warnings,
    loading,
    t,
    scale = 1,
}: {
    warnings: DwdWarning[];
    loading: boolean;
    t: TFn;
    scale?: number;
}) {
    const fs = (rem: number) => `${rem * scale}rem`;
    if (loading) {
        return (
            <div className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)', fontSize: fs(0.75) }}>
                <Loader size={12 * scale} className="animate-spin" /> {t('weather.warnings')}
            </div>
        );
    }
    if (warnings.length === 0) {
        return (
            <div className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)', fontSize: fs(0.75) }}>
                <span>✅</span> {t('weather.noWarnings')}
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-1">
            {warnings.map((w) => (
                <div
                    key={w.id}
                    className="rounded-lg px-2 py-1.5"
                    style={{
                        background: `${SEVERITY_COLOR[w.severity] ?? '#f59e0b'}18`,
                        border: `1px solid ${SEVERITY_COLOR[w.severity] ?? '#f59e0b'}55`,
                    }}
                >
                    <div className="flex items-center gap-1 flex-wrap">
                        <span style={{ fontSize: fs(0.8) }}>{SEVERITY_EMOJI[w.severity] ?? '⚠️'}</span>
                        <span
                            className="font-semibold leading-tight"
                            style={{ color: SEVERITY_COLOR[w.severity] ?? '#f59e0b', fontSize: fs(0.7) }}
                        >
                            {w.headline || w.event}
                        </span>
                    </div>
                    {w.description && (
                        <p
                            className="mt-0.5 leading-snug"
                            style={{ color: 'var(--text-secondary)', fontSize: fs(0.625) }}
                        >
                            {w.description.length > 120 ? `${w.description.slice(0, 120)}…` : w.description}
                        </p>
                    )}
                </div>
            ))}
        </div>
    );
}

/** Below this the text is no longer readable; the widget scrolls instead. */
const MIN_SCALE = 0.55;

// ── Main widget ───────────────────────────────────────────────────────────────
export function WeatherWidget({ config }: WidgetProps) {
    const t = useT();
    const lang = useConfigStore((s) => (s.frontend.language ?? 'de') as Language);
    const opts = config.options ?? {};
    // No place set: the one in ioBroker's system settings (a widget the page assistant made has
    // none), Munich only when that is empty too.
    const ownPlace = typeof opts.latitude === 'number' && typeof opts.longitude === 'number';
    const [sysPlace, setSysPlace] = useState<{ lat: number; lon: number } | null | undefined>(undefined);
    useEffect(() => {
        if (ownPlace) return;
        let alive = true;
        systemLocation().then((p) => alive && setSysPlace(p));
        return () => {
            alive = false;
        };
    }, [ownPlace]);
    const placeReady = ownPlace || sysPlace !== undefined;
    const lat = ownPlace ? (opts.latitude as number) : (sysPlace?.lat ?? 48.1);
    const lon = ownPlace ? (opts.longitude as number) : (sysPlace?.lon ?? 11.6);
    const locationName = (opts.locationName as string) ?? '';
    const refreshMin = (opts.refreshMinutes as number) ?? 30;
    const showForecast = (opts.showForecast as boolean) ?? true;
    const forecastDays = (opts.forecastDays as number) ?? 5;
    const showToday = (opts.showToday as boolean) ?? true;
    const showWeather = (opts.showWeather as boolean) ?? true;
    const showWarnings = (opts.showWarnings as boolean) ?? false;
    const showRainProb = (opts.showRainProb as boolean) ?? true;
    const showRainAmount = (opts.showRainAmount as boolean) ?? false;
    const showCloudCover = (opts.showCloudCover as boolean) ?? false;
    const showPressure = (opts.showPressure as boolean) ?? false;
    const tempThresholds = opts.forecastTempThresholds as [number, string][] | undefined;
    const localTempDp = (opts.localTempDatapoint as string) ?? '';
    const dataSource = (opts.dataSource as 'online' | 'adapter') ?? 'online';
    const adapterPath = (opts.adapterLocationPath as string) ?? '';
    const useAdapter = dataSource === 'adapter' && adapterPath.length > 0;
    const layout = config.layout ?? 'default';
    // Layout „Effekte“, or the same sky behind a custom grid.
    const showEffects = (opts.showEffects as boolean) ?? false;
    const onSky = layout === 'effects' || (layout === 'custom' && showEffects);
    // „auto“ follows the theme, so the widget matches the dashboard around it by day and at night.
    const skyStyle = (opts.skyStyle as 'auto' | 'natural' | 'bright') ?? 'auto';
    const darkTheme = useIsDarkTheme();
    const night = useNight(lat, lon, onSky);
    const brightSky = onSky && (skyStyle === 'auto' ? !darkTheme : skyStyle === 'bright' && !night);
    // On the bright sky the accent is a dark text colour, too heavy for a bar.
    const todayBar = brightSky
        ? 'linear-gradient(to right, #f59e0b, #fbbf24)'
        : 'linear-gradient(to right, var(--accent), color-mix(in srgb, var(--accent) 75%, transparent))';
    const effectAnimation = (opts.effectAnimation as boolean) ?? true;
    const showTitle = opts.showTitle !== false;
    const showIcon = opts.showIcon !== false;
    const iconSize = useScaledPx((opts.iconSize as number) || 20);
    const titleAlign = (opts.titleAlign as string) ?? 'left';
    const WidgetIcon = getWidgetIcon(opts.icon as string | undefined, Cloud);
    // ── Display/typography customization ─────────────────────────────────────
    const showCondition = (opts.showCondition as boolean) ?? true;
    const showHumidityLabel = (opts.showHumidityLabel as boolean) ?? true;
    const feelsLikeStyle = (opts.feelsLikeStyle as 'text' | 'icon' | 'hidden') ?? 'text';
    const tempFontSize = (opts.tempFontSize as number) || 0; // 0 = auto (matches condition text)
    const fontScale = (opts.fontScale as number) || 1; // multiplier on auto scale
    const forecastRowGap = (opts.forecastRowGap as number) || 0; // rem; 0 = default (0.375)
    const forecastWrap = (opts.forecastWrap as boolean) ?? false;

    // ── DWD warnings state (declared here so the height baseline can size them) ─
    const [warnings, setWarnings] = useState<DwdWarning[]>([]);
    const [warningsLoading, setWarnLoading] = useState(false);

    // ── Responsive sizing: scale font/icon/bar with widget dimensions ────────
    // State, not a ref: loading, content and the sky's wrapper are different elements, and the
    // observer has to follow the one that is mounted.
    const [container, setContainer] = useState<HTMLDivElement | null>(null);
    const [size, setSize] = useState({ w: 260, h: 200 });
    useEffect(() => {
        if (!container) return;
        const ro = new ResizeObserver((entries) => {
            const r = entries[0].contentRect;
            if (r.width > 0 && r.height > 0) setSize({ w: r.width, h: r.height });
        });
        ro.observe(container);
        return () => ro.disconnect();
    }, [container]);
    // Scale from the limiting dimension so content never overflows the widget.
    // Height baseline includes header (~64px) + per-row (~22px) for shown
    // forecast rows + optional title row (~22px). Width baseline ~260px.
    // When warnings are shown we reserve a fixed slice of the baseline for them
    // (so the weather block can't claim the full height) and cap the scale lower
    // — the warnings live in their own flex region that grows with the widget and
    // scrolls internally, rather than being inflated by the global scale.
    // The two typography options enter the baseline too — with fixed 64/22 px the
    // widget overflowed at every height once tempFontSize or forecastRowGap was set.
    // The temperature line (0.85 rem by default, line-height 1.5) only exists in
    // the layouts that draw the current block; minimal and compact have their own.
    const titleRowH = showTitle || showIcon ? 22 : 0;
    const drawsCurrentBlock = layout !== 'minimal' && layout !== 'compact';
    const tempExtraH = drawsCurrentBlock && tempFontSize > 0.85 ? (tempFontSize - 0.85) * 16 * 1.5 : 0;
    const headerH = showWeather ? 64 + tempExtraH : 0;
    const fcRows = showWeather && showForecast ? forecastDays : 0;
    // A forecast row is ~16 px of content plus the default 0.375 rem gap (22 px).
    // The gap is a plain rem value, not run through fs(), so a custom gap does not
    // scale with the widget: what it adds over the default is taken off the height
    // before scaling instead of going into the scaled baseline.
    const gapExtraPx = forecastRowGap > 0 && fcRows > 1 ? (fcRows - 1) * (forecastRowGap - 0.375) * 16 : 0;
    const warnReserve = showWarnings ? 110 : 0; // ≈ room for two compact alert boxes
    // compact and minimal draw neither the title row nor the forecast: their own
    // block is the baseline (compact one line, tight line height, ≈ 24 px; minimal symbol over temperature
    // ≈ 92 px in a ≈ 120 px column). With the default baseline both sat at the 0.55 floor.
    const baseContentH =
        layout === 'compact'
            ? 24
            : layout === 'minimal'
              ? 92 + warnReserve
              : Math.max(60, titleRowH + headerH + fcRows * 22 + warnReserve + 8);
    const scaleW = size.w / (layout === 'minimal' ? 120 : 260);
    const scaleH = Math.max(1, size.h - gapExtraPx) / baseContentH;
    const scaleCap = showWarnings ? 1.5 : 2.4; // keep the weather block from eating the warnings' space
    // The baseline is an estimate: gaps do not scale and a long place name wraps. `fit` takes back
    // what it was off by (measured below), so the widget does not start with a scrollbar.
    const [fit, setFit] = useState(1);
    const scaleAuto = Math.max(MIN_SCALE, Math.min(scaleCap, Math.min(scaleW, scaleH)) * fit);
    const scale = scaleAuto * fontScale;
    const fs = (rem: number) => `${rem * scale}rem`;
    // Warnings stay readable but never balloon with the widget, so two alerts fit
    // in the reserved/flex area without forcing the widget to be huge. A separate
    // user factor (`warningsScale`) lets them be enlarged independently.
    const warningsScale = (opts.warningsScale as number) || 1;
    const warnScale = Math.min(scale, 1.1) * warningsScale;

    // ── Local temperature sensor ──────────────────────────────────────────────
    const { value: localTempRaw } = useDatapoint(localTempDp);
    const localTemp = localTempDp && localTempRaw !== undefined && localTempRaw !== null ? Number(localTempRaw) : null;

    // ── Online weather (REST) ─────────────────────────────────────────────────
    const [onlineData, setOnlineData] = useState<WeatherData | null>(null);
    const [onlineLoading, setOnlineLoading] = useState(true);
    const [onlineError, setOnlineError] = useState(false);

    // The outlook layouts fetch the hourly forecast themselves (WeatherForecastLayouts).
    const ownForecast = layout === 'outlook' || layout === 'stats';
    useEffect(() => {
        if (!showWeather || useAdapter || ownForecast) {
            setOnlineLoading(false);
            return;
        }
        if (!placeReady) return;
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let hasData = false;
        // Retry quickly while we have no data yet (or last fetch failed), so a
        // transient network blip doesn't leave the widget stuck on "no data" until
        // the next full refresh window. A phone waking up often has no network for
        // its first seconds, so the first retries come fast and then back off (#1039).
        const RETRY_STEPS_MS = [3_000, 10_000, 30_000];
        let failures = 0;
        const fetchWeather = async () => {
            let ok = false;
            try {
                const apiForecastDays = Math.min(forecastDays + 1, 8);
                const url =
                    `https://api.open-meteo.com/v1/forecast` +
                    `?latitude=${lat}&longitude=${lon}` +
                    `&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,apparent_temperature,cloud_cover,precipitation,pressure_msl` +
                    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum` +
                    `&timezone=auto&forecast_days=${apiForecastDays}&wind_speed_unit=kmh`;
                const res = await fetch(url);
                if (!res.ok) throw new Error('HTTP error');
                const json = (await res.json()) as WeatherData;
                if (!cancelled) {
                    setOnlineData(json);
                    setOnlineError(false);
                    setOnlineLoading(false);
                    hasData = true;
                    ok = true;
                }
            } catch {
                if (!cancelled) {
                    setOnlineError(true);
                    setOnlineLoading(false);
                }
            }
            if (!cancelled) {
                failures = ok ? 0 : failures + 1;
                const nextMs =
                    ok && hasData
                        ? refreshMin * 60_000
                        : RETRY_STEPS_MS[Math.min(Math.max(failures - 1, 0), RETRY_STEPS_MS.length - 1)];
                timer = setTimeout(fetchWeather, nextMs);
            }
        };
        // Network back (phone woke up, WLAN rejoined): ask now instead of waiting
        // for the retry or refresh timer.
        const refetchNow = () => {
            if (cancelled) return;
            if (timer) clearTimeout(timer);
            timer = null;
            void fetchWeather();
        };
        setOnlineLoading(true);
        fetchWeather();
        window.addEventListener('online', refetchNow);
        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
            window.removeEventListener('online', refetchNow);
        };
    }, [lat, lon, refreshMin, forecastDays, showWeather, useAdapter, ownForecast, placeReady]);

    // ── Adapter weather (ioBroker open-meteo-weather.*) ──────────────────────
    const adapter = useAdapterWeather(useAdapter ? adapterPath : '');

    // ── Last forecast of this device, shown until fresh data arrives (#1039) ──
    const cacheKey = !showWeather ? '' : useAdapter ? `adapter:${adapterPath}` : `online:${lat},${lon},${forecastDays}`;
    const cachedData = useMemo(() => loadWeatherCache<WeatherData>(cacheKey), [cacheKey]);
    const liveData: WeatherData | null = useAdapter ? (adapter.data as WeatherData | null) : onlineData;
    useEffect(() => {
        if (liveData) saveWeatherCache(cacheKey, liveData);
    }, [cacheKey, liveData]);

    // ── Effective data / loading / error (source-agnostic) ────────────────────
    const data: WeatherData | null = liveData ?? cachedData;
    const loading: boolean = useAdapter ? adapter.loading : onlineLoading;
    const error: boolean = useAdapter ? adapter.error : onlineError;

    // ── Shrink until the content fits (layouts that stack current weather + forecast) ──
    // Not with an own font factor above 1 (asked for, may scroll) and not with warnings, which
    // scroll in a region of their own.
    const fits = (layout === 'default' || layout === 'card' || layout === 'effects') && !showWarnings && fontScale <= 1;
    useLayoutEffect(() => setFit(1), [container, size, config.options, config.title, data, localTemp, lang, fits]);
    useLayoutEffect(() => {
        if (!fits || !container || scaleAuto <= MIN_SCALE) return;
        const { clientHeight, scrollHeight } = container;
        if (clientHeight > 0 && scrollHeight > clientHeight)
            setFit((f) => f * Math.min(0.97, clientHeight / scrollHeight));
    }, [container, size, config.options, config.title, data, localTemp, lang, fits, scaleAuto]);

    // ── DWD warnings (Brightsky) — fetch (state declared above for scaling) ───
    useEffect(() => {
        if (!showWarnings) {
            setWarnings([]);
            return;
        }
        let cancelled = false;
        let retry: ReturnType<typeof setTimeout> | null = null;
        let failures = 0;
        const fetchWarnings = async () => {
            if (retry) clearTimeout(retry);
            retry = null;
            setWarnLoading(true);
            try {
                const res = await fetch(`https://api.brightsky.dev/alerts?lat=${lat}&lon=${lon}`);
                if (!res.ok) throw new Error('HTTP error');
                const json = (await res.json()) as { alerts?: RawDwdAlert[] };
                if (!cancelled) {
                    setWarnings((json.alerts ?? []).map((a) => normalizeAlert(a, lang)));
                    setWarnLoading(false);
                }
            } catch {
                // Keep the warnings already shown and try again soon - a failed read
                // right after waking up used to clear them for a whole refresh window.
                // A few quick retries only: without internet the regular interval is enough.
                if (!cancelled) {
                    setWarnLoading(false);
                    if (failures++ < 3) retry = setTimeout(fetchWarnings, 15_000);
                    return;
                }
            }
            failures = 0;
        };
        fetchWarnings();
        const id = setInterval(fetchWarnings, refreshMin * 60_000);
        window.addEventListener('online', fetchWarnings);
        return () => {
            cancelled = true;
            clearInterval(id);
            if (retry) clearTimeout(retry);
            window.removeEventListener('online', fetchWarnings);
        };
    }, [lat, lon, refreshMin, showWarnings, lang]);

    // ── Warnings-only mode ────────────────────────────────────────────────────
    if (!showWeather && showWarnings) {
        return (
            <div ref={setContainer} className="aura-widget-row aura-scroll flex flex-col h-full gap-1.5 overflow-auto">
                {locationName && (
                    <div
                        className="shrink-0 font-semibold"
                        style={{ color: 'var(--text-secondary)', fontSize: fs(0.75) }}
                    >
                        {locationName}
                    </div>
                )}
                <WarningsPanel warnings={warnings} loading={warningsLoading} t={t} scale={warnScale} />
            </div>
        );
    }

    // ── Prognose-Text / Kennzahlen: their own hourly forecast ─────────────────
    const forecastLayout = (kind: 'outlook' | 'stats') => (
        <WeatherForecastLayout
            layout={kind}
            place={placeReady ? { lat, lon } : null}
            lang={lang}
            describe={(code) => getWeatherInfo(code, t).desc}
            emoji={(code) => getWeatherInfo(code, t).emoji}
            fontScale={fontScale}
        />
    );
    if (layout === 'outlook' || layout === 'stats') {
        return (
            <div ref={setContainer} className="aura-widget-row flex flex-col h-full gap-1.5">
                {showTitle && config.title && (
                    <p
                        className="aura-widget-title truncate shrink-0"
                        style={{ '--aura-title-color': 'var(--text-secondary)', fontSize: '0.75rem' }}
                    >
                        {config.title}
                    </p>
                )}
                <div className="flex-1 min-h-0">{forecastLayout(layout)}</div>
            </div>
        );
    }

    // ── Only local sensor + no online weather ─────────────────────────────────
    if (!showWeather && !showWarnings) {
        if (localTemp !== null) {
            return (
                <div
                    ref={setContainer}
                    className="aura-widget-row flex flex-col items-center justify-center h-full gap-1"
                >
                    <span
                        className="font-black tabular-nums"
                        style={{ color: 'var(--text-primary)', fontSize: fs(2.25) }}
                    >
                        {Math.round(localTemp)}°
                    </span>
                </div>
            );
        }
        return (
            <div
                ref={setContainer}
                className="aura-widget-row flex items-center justify-center h-full"
                style={{ color: 'var(--text-secondary)', fontSize: fs(0.75) }}
            >
                {t('weather.noData')}
            </div>
        );
    }

    // ── Loading state (online weather) ────────────────────────────────────────
    if (showWeather && loading && !data) {
        return (
            <div ref={setContainer} className="aura-widget-row flex items-center justify-center h-full">
                <Loader size={24 * scale} className="animate-spin" style={{ color: 'var(--text-secondary)' }} />
            </div>
        );
    }

    if (showWeather && !data) {
        return (
            <div
                ref={setContainer}
                className="aura-widget-row flex flex-col items-center justify-center h-full gap-2"
                style={{ color: 'var(--text-secondary)' }}
            >
                <span style={{ fontSize: fs(1.5) }}>🌡️</span>
                <span style={{ fontSize: fs(0.75) }}>{t('weather.noData')}</span>
            </div>
        );
    }

    // Effective temperature: local sensor overrides online
    const onlineTemp = data ? Math.round(data.current.temperature_2m) : null;
    const displayTemp = localTemp !== null ? Math.round(localTemp) : (onlineTemp ?? 0);
    const tempStr = `${displayTemp}°C`;

    const cur = data!.current;
    // A moon in the sky and „sunny“ next to it would contradict each other.
    const info =
        night && cur.weather_code === 0
            ? { desc: t('weather.clear'), emoji: '🌙' }
            : getWeatherInfo(cur.weather_code, t);
    const feel = `${Math.round(cur.apparent_temperature)}°`;

    const withSky = (content: React.ReactElement) =>
        onSky ? (
            <WeatherEffects
                code={cur.weather_code}
                precipitation={cur.precipitation}
                cloudCover={cur.cloud_cover}
                windSpeed={cur.wind_speed_10m}
                night={night}
                bright={brightSky}
                dark={skyStyle === 'auto' && darkTheme}
                animate={effectAnimation}
            >
                {content}
            </WeatherEffects>
        ) : (
            content
        );

    // ── Forecast items (computed early so custom layout can render them) ─────
    const startIdx = showToday ? 0 : 1;
    const fcItems: {
        day: string;
        info: ReturnType<typeof getWeatherInfo>;
        max: number;
        min: number;
        isToday: boolean;
        rainProb?: number;
        rainSum?: number;
    }[] = [];
    for (let i = startIdx; i < data!.daily.time.length && fcItems.length < forecastDays; i++) {
        fcItems.push({
            day: i === 0 ? t('weather.today') : dayName(data!.daily.time[i], t),
            info: getWeatherInfo(data!.daily.weather_code[i], t),
            max: Math.round(data!.daily.temperature_2m_max[i]),
            min: Math.round(data!.daily.temperature_2m_min[i]),
            isToday: i === 0,
            rainProb: data!.daily.precipitation_probability_max?.[i],
            rainSum: data!.daily.precipitation_sum?.[i],
        });
    }
    const allMins = fcItems.map((d) => d.min);
    const allMaxs = fcItems.map((d) => d.max);
    const globalMin = Math.min(...allMins);
    const globalMax = Math.max(...allMaxs);
    const scaleRange = globalMax - globalMin || 1;

    const forecastRowGapStyle = forecastRowGap > 0 ? `${forecastRowGap}rem` : '0.375rem';
    const forecastRows =
        showForecast && fcItems.length > 0 ? (
            <div className="flex flex-col w-full" style={{ rowGap: forecastRowGapStyle }}>
                {fcItems.map((fc) => {
                    const leftPct = ((fc.min - globalMin) / scaleRange) * 100;
                    const widthPct = ((fc.max - fc.min) / scaleRange) * 100;
                    const minCol = getTempBarColor(fc.min, tempThresholds);
                    const maxCol = getTempBarColor(fc.max, tempThresholds);
                    const haveThreshold = minCol || maxCol;
                    const barBg = haveThreshold
                        ? `linear-gradient(to right, ${minCol ?? maxCol}, ${maxCol ?? minCol})`
                        : fc.isToday
                          ? todayBar
                          : onSky && !brightSky
                            ? 'linear-gradient(to right, #9fdcff, #ffffff)'
                            : 'linear-gradient(to right, #06b6d4, #3b82f6)';
                    const showRainCol = showRainProb || showRainAmount;
                    const rainEl = showRainCol ? (
                        <span
                            className="shrink-0 tabular-nums text-right"
                            style={{ color: 'var(--text-secondary)', fontSize: fs(0.7), minWidth: `${2.6 * scale}rem` }}
                        >
                            {showRainProb && fc.rainProb !== undefined && fc.rainProb !== null && (
                                <span>💧{fc.rainProb}%</span>
                            )}
                            {showRainAmount && fc.rainSum !== undefined && fc.rainSum !== null && (
                                <span>
                                    {showRainProb ? ' ' : ''}
                                    {fmtRainMm(fc.rainSum)}mm
                                </span>
                            )}
                        </span>
                    ) : null;
                    if (forecastWrap) {
                        return (
                            <div key={fc.day} className="flex flex-col min-w-0" style={{ gap: '0.15rem' }}>
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                        className="font-semibold"
                                        style={{
                                            color: fc.isToday ? 'var(--accent)' : 'var(--text-secondary)',
                                            fontSize: fs(0.8),
                                        }}
                                    >
                                        {fc.day}
                                    </span>
                                    <span style={{ fontSize: fs(0.9), lineHeight: 1 }}>{fc.info.emoji}</span>
                                    {rainEl}
                                </div>
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                        className="shrink-0 text-right tabular-nums"
                                        style={{
                                            color: 'var(--text-secondary)',
                                            fontSize: fs(0.75),
                                            width: `${1.75 * scale}rem`,
                                        }}
                                    >
                                        {fc.min}°
                                    </span>
                                    <div className="flex-1 relative min-w-0" style={{ height: `${1 * scale}rem` }}>
                                        <div
                                            className="absolute inset-y-0 left-0 right-0 rounded-full opacity-15"
                                            style={{ background: 'var(--text-secondary)' }}
                                        />
                                        <div
                                            className="absolute inset-y-0 rounded-full"
                                            style={{
                                                left: `${leftPct}%`,
                                                width: `${Math.max(widthPct, 4)}%`,
                                                background: barBg,
                                            }}
                                        />
                                    </div>
                                    <span
                                        className="font-semibold shrink-0 tabular-nums"
                                        style={{
                                            color: fc.isToday ? 'var(--accent)' : 'var(--text-primary)',
                                            fontSize: fs(0.75),
                                            width: `${1.75 * scale}rem`,
                                        }}
                                    >
                                        {fc.max}°
                                    </span>
                                </div>
                            </div>
                        );
                    }
                    return (
                        <div key={fc.day} className="flex items-center gap-1.5 min-w-0">
                            <span
                                className="font-semibold shrink-0"
                                style={{
                                    color: fc.isToday ? 'var(--accent)' : 'var(--text-secondary)',
                                    fontSize: fs(0.75),
                                    width: `${1.75 * scale}rem`,
                                }}
                            >
                                {fc.day}
                            </span>
                            <span style={{ fontSize: fs(0.9), lineHeight: 1, flexShrink: 0 }}>{fc.info.emoji}</span>
                            <span
                                className="shrink-0 text-right tabular-nums"
                                style={{
                                    color: 'var(--text-secondary)',
                                    fontSize: fs(0.75),
                                    width: `${1.75 * scale}rem`,
                                }}
                            >
                                {fc.min}°
                            </span>
                            <div className="flex-1 relative min-w-0" style={{ height: `${1 * scale}rem` }}>
                                <div
                                    className="absolute inset-y-0 left-0 right-0 rounded-full opacity-15"
                                    style={{ background: 'var(--text-secondary)' }}
                                />
                                <div
                                    className="absolute inset-y-0 rounded-full"
                                    style={{
                                        left: `${leftPct}%`,
                                        width: `${Math.max(widthPct, 4)}%`,
                                        background: barBg,
                                    }}
                                />
                            </div>
                            <span
                                className="font-semibold shrink-0 tabular-nums"
                                style={{
                                    color: fc.isToday ? 'var(--accent)' : 'var(--text-primary)',
                                    fontSize: fs(0.75),
                                    width: `${1.75 * scale}rem`,
                                }}
                            >
                                {fc.max}°
                            </span>
                            {rainEl}
                        </div>
                    );
                })}
            </div>
        ) : null;

    // ── Tomorrow (next-day) values for custom layout ─────────────────────────
    const tomorrowIdx = 1;
    const hasTomorrow = data!.daily.time.length > tomorrowIdx;
    const tomorrowInfo = hasTomorrow ? getWeatherInfo(data!.daily.weather_code[tomorrowIdx], t) : null;
    const tomorrowMax = hasTomorrow ? Math.round(data!.daily.temperature_2m_max[tomorrowIdx]) : null;
    const tomorrowMin = hasTomorrow ? Math.round(data!.daily.temperature_2m_min[tomorrowIdx]) : null;
    const tomorrowDay = hasTomorrow ? dayName(data!.daily.time[tomorrowIdx], t) : '';
    const tomorrowRainP = hasTomorrow ? data!.daily.precipitation_probability_max?.[tomorrowIdx] : undefined;
    const tomorrowRainS = hasTomorrow ? data!.daily.precipitation_sum?.[tomorrowIdx] : undefined;

    // ── Pieces of the standard layouts (#768) ──────────────────────────────────
    // The layouts below draw these, and the custom grid offers them as components
    // ('current', 'current-line', 'current-big', 'title-row'), so a grid built from
    // a layout looks like it — same markup, same size-driven scale (fs). The custom
    // branch measures its box through containerRef as well.
    const currentBlock = (
        <div className="flex items-start gap-3 shrink-0 w-full min-w-0">
            <span style={{ fontSize: fs(2.2), lineHeight: 1 }}>{info.emoji}</span>
            <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2 flex-wrap">
                    {showCondition && (
                        <span className="font-bold" style={{ color: 'var(--text-secondary)', fontSize: fs(0.85) }}>
                            {info.desc},
                        </span>
                    )}
                    <span
                        className="font-bold tabular-nums"
                        style={{
                            color: showCondition ? 'var(--text-secondary)' : 'var(--text-primary)',
                            fontSize: fs(tempFontSize > 0 ? tempFontSize : 0.85),
                        }}
                    >
                        {tempStr}
                    </span>
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: fs(0.75) }}>
                    💧 {cur.relative_humidity_2m}%{showHumidityLabel ? ` ${t('weather.humidity')}` : ''}
                    {showCloudCover && cur.cloud_cover !== undefined && (
                        <span> · ☁️ {Math.round(cur.cloud_cover)}%</span>
                    )}
                    {showPressure && cur.pressure_msl !== undefined && (
                        <span> · ⏲️ {Math.round(cur.pressure_msl)} hPa</span>
                    )}
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: fs(0.75) }}>
                    {feelsLikeStyle === 'text' && (
                        <span>{t('weather.feelsLike', { feel, wind: Math.round(cur.wind_speed_10m) })}</span>
                    )}
                    {feelsLikeStyle === 'icon' && (
                        <span>
                            🌡️ {feel} · 💨 {Math.round(cur.wind_speed_10m)} km/h
                        </span>
                    )}
                    {feelsLikeStyle === 'hidden' && (
                        <span>
                            {feel} · 💨 {Math.round(cur.wind_speed_10m)} km/h
                        </span>
                    )}
                    {locationName ? ` · ${locationName}` : ''}
                    {error && (
                        <span className="ml-1" style={{ color: 'var(--accent-red, #ef4444)' }}>
                            !
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
    const currentLineBlock = (
        <div className="flex items-center gap-2 w-full min-w-0">
            <span style={{ fontSize: fs(1.4), lineHeight: 1, flexShrink: 0 }}>{info.emoji}</span>
            <span
                className="font-bold tabular-nums shrink-0"
                style={{ color: 'var(--text-primary)', fontSize: fs(1.25), lineHeight: 1.2 }}
            >
                {tempStr}
            </span>
            <span
                className="flex-1 truncate min-w-0"
                style={{ color: 'var(--text-secondary)', fontSize: fs(0.75), lineHeight: 1.2 }}
            >
                {info.desc}
                {locationName ? ` · ${locationName}` : ''}
            </span>
        </div>
    );
    const currentBigBlock = (
        <>
            <span style={{ fontSize: fs(2.5), lineHeight: 1 }}>{info.emoji}</span>
            <span className="font-black tabular-nums" style={{ color: 'var(--text-primary)', fontSize: fs(1.875) }}>
                {displayTemp}°
            </span>
        </>
    );

    if (layout === 'custom') {
        const customGrid = (opts.customGrid as CustomGrid | undefined) ?? DEFAULT_WEATHER_GRID;
        // The default layout's title row (symbol + title, scaled like the layout).
        const titleRowBlock =
            showTitle || showIcon ? (
                <div className="flex items-center gap-1 min-w-0 w-full">
                    {showIcon && (
                        <WidgetIcon
                            className="aura-widget-icon"
                            size={iconSize * scale}
                            style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                        />
                    )}
                    {showTitle && (
                        <p
                            className="aura-widget-title truncate flex-1 min-w-0"
                            style={{
                                '--aura-title-color': 'var(--text-secondary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                                fontSize: fs(0.75),
                            }}
                        >
                            {config.title}
                        </p>
                    )}
                </div>
            ) : null;
        // Custom-layout typography & sizing for the temp-bar component.
        const barFontSize = (opts.customForecastBarFontSize as number) || 0.75; // rem
        const barHeight = (opts.customForecastBarHeight as number) || 0.9; // rem
        const fmtRainLine = (rp?: number | null, rs?: number | null): string => {
            const parts: string[] = [];
            if (rp !== undefined && rp !== null) parts.push(`${rp}%`);
            if (rs !== undefined && rs !== null) parts.push(`${fmtRainMm(rs)} mm`);
            return parts.length ? `💧 ${parts.join(' · ')}` : '';
        };
        const cellEmoji = <span style={{ fontSize: '2.4em', lineHeight: 1 }}>{info.emoji}</span>;
        const cellEmojiTomorrow = tomorrowInfo ? (
            <span style={{ fontSize: '2.4em', lineHeight: 1 }}>{tomorrowInfo.emoji}</span>
        ) : null;
        const cellWidgetIcon = (
            <WidgetIcon
                className="aura-widget-icon"
                size={Math.max(16, iconSize * scale)}
                style={{ '--aura-icon-color': 'var(--text-secondary)' }}
            />
        );
        const cellWarnings = showWarnings ? (
            <WarningsPanel warnings={warnings} loading={warningsLoading} t={t} scale={scale} />
        ) : null;

        // ── Per-day fields & components (absolute API index 0..6) ──────────────
        const perDayFields: Record<string, string> = {};
        const perDayComponents: Record<string, React.ReactNode> = {};
        const maxDays = Math.min(data!.daily.time.length, 7);
        // Global temp range over all available API days — used to scale per-day temp bars consistently.
        const allMaxsApi = Array.from({ length: maxDays }, (_, j) => Math.round(data!.daily.temperature_2m_max[j]));
        const allMinsApi = Array.from({ length: maxDays }, (_, j) => Math.round(data!.daily.temperature_2m_min[j]));
        const gMin = Math.min(...allMinsApi);
        const gMax = Math.max(...allMaxsApi);
        const gRange = gMax - gMin || 1;
        for (let i = 0; i < maxDays; i++) {
            const di = getWeatherInfo(data!.daily.weather_code[i], t);
            const tMax = Math.round(data!.daily.temperature_2m_max[i]);
            const tMin = Math.round(data!.daily.temperature_2m_min[i]);
            const dn = i === 0 ? t('weather.today') : dayName(data!.daily.time[i], t);
            const rp = data!.daily.precipitation_probability_max?.[i];
            const rs = data!.daily.precipitation_sum?.[i];
            perDayFields[`day${i}`] = dn;
            perDayFields[`emoji${i}`] = di.emoji;
            perDayFields[`condition${i}`] = di.desc;
            perDayFields[`tempMax${i}`] = `${tMax}°`;
            perDayFields[`tempMin${i}`] = `${tMin}°`;
            perDayFields[`tempRange${i}`] = `${tMin}° / ${tMax}°`;
            perDayFields[`rainProb${i}`] = rp !== undefined && rp !== null ? `${rp}%` : '';
            perDayFields[`rainSum${i}`] = rs !== undefined && rs !== null ? `${fmtRainMm(rs)} mm` : '';
            perDayFields[`rainLine${i}`] = fmtRainLine(rp, rs);
            perDayComponents[`weather-icon-day-${i}`] = (
                <span style={{ fontSize: '2.4em', lineHeight: 1 }}>{di.emoji}</span>
            );

            // Per-day temperature bar (min° | colored bar | max°) — same visual as the forecast component.
            const leftPct = ((tMin - gMin) / gRange) * 100;
            const widthPct = ((tMax - tMin) / gRange) * 100;
            const minCol = getTempBarColor(tMin, tempThresholds);
            const maxCol = getTempBarColor(tMax, tempThresholds);
            const haveThr = minCol || maxCol;
            const barBg = haveThr
                ? `linear-gradient(to right, ${minCol ?? maxCol}, ${maxCol ?? minCol})`
                : i === 0
                  ? todayBar
                  : 'linear-gradient(to right, #06b6d4, #3b82f6)';
            perDayComponents[`tempBar${i}`] = (
                <div className="flex items-center gap-1.5 w-full">
                    <span
                        className="shrink-0 text-right tabular-nums"
                        style={{
                            color: 'var(--text-secondary)',
                            minWidth: `${barFontSize * 2.3}rem`,
                            fontSize: `${barFontSize}rem`,
                        }}
                    >
                        {tMin}°
                    </span>
                    <div className="flex-1 relative min-w-0" style={{ height: `${barHeight}rem` }}>
                        <div
                            className="absolute inset-y-0 left-0 right-0 rounded-full opacity-15"
                            style={{ background: 'var(--text-secondary)' }}
                        />
                        <div
                            className="absolute inset-y-0 rounded-full"
                            style={{ left: `${leftPct}%`, width: `${Math.max(widthPct, 4)}%`, background: barBg }}
                        />
                    </div>
                    <span
                        className="font-semibold shrink-0 tabular-nums"
                        style={{
                            color: i === 0 ? 'var(--accent)' : 'var(--text-primary)',
                            minWidth: `${barFontSize * 2.3}rem`,
                            fontSize: `${barFontSize}rem`,
                        }}
                    >
                        {tMax}°
                    </span>
                </div>
            );
            perDayComponents[`tempBarOnly${i}`] = (
                <div className="relative w-full" style={{ height: `${barHeight}rem` }}>
                    <div
                        className="absolute inset-y-0 left-0 right-0 rounded-full opacity-15"
                        style={{ background: 'var(--text-secondary)' }}
                    />
                    <div
                        className="absolute inset-y-0 rounded-full"
                        style={{ left: `${leftPct}%`, width: `${Math.max(widthPct, 4)}%`, background: barBg }}
                    />
                </div>
            );
        }

        return withSky(
            // Measured like the layouts' root, so the components above scale the same way.
            <div ref={setContainer} className="w-full h-full">
                <CustomGridView
                    config={{ ...config, options: { ...opts, customGrid } }}
                    value={displayTemp ? `${displayTemp}°C` : ''}
                    extraFields={{
                        temp: `${displayTemp}°C`,
                        tempShort: `${displayTemp}°`,
                        tempValue: `${displayTemp}`,
                        feelsLike: `${feel}C`,
                        feelsLikeValue: feel,
                        humidity: `${cur.relative_humidity_2m}%`,
                        humidityValue: `${cur.relative_humidity_2m}`,
                        wind: `${Math.round(cur.wind_speed_10m)} km/h`,
                        windValue: `${Math.round(cur.wind_speed_10m)}`,
                        condition: info.desc,
                        emoji: info.emoji,
                        cloudCover: cur.cloud_cover !== undefined ? `${Math.round(cur.cloud_cover)}%` : '',
                        cloudCoverValue: cur.cloud_cover !== undefined ? `${Math.round(cur.cloud_cover)}` : '',
                        pressure: cur.pressure_msl !== undefined ? `${Math.round(cur.pressure_msl)} hPa` : '',
                        pressureValue: cur.pressure_msl !== undefined ? `${Math.round(cur.pressure_msl)}` : '',
                        rainNow: cur.precipitation !== undefined ? `${cur.precipitation.toFixed(1)} mm` : '',
                        rainNowValue: cur.precipitation !== undefined ? cur.precipitation.toFixed(1) : '',
                        // Combined "current" rain line — uses today's daily prob + current precipitation amount.
                        rainLine: fmtRainLine(
                            data!.daily.precipitation_probability_max?.[0] ?? null,
                            cur.precipitation ?? null,
                        ),
                        location: locationName,
                        conditionLine: `${info.desc}${locationName ? ` · ${locationName}` : ''}`,
                        // Combined lines that mirror the standard layout
                        title: config.title,
                        humidityLine: `💧 ${cur.relative_humidity_2m}%${showHumidityLabel ? ` ${t('weather.humidity')}` : ''}`,
                        humidityCloud: `💧 ${cur.relative_humidity_2m}%${showHumidityLabel ? ` ${t('weather.humidity')}` : ''}${cur.cloud_cover !== undefined ? ` · ☁️ ${Math.round(cur.cloud_cover)}%` : ''}`,
                        feelsLikeLine: (() => {
                            const w = Math.round(cur.wind_speed_10m);
                            if (feelsLikeStyle === 'text')
                                return `${t('weather.feelsLike', { feel, wind: w })}${locationName ? ` · ${locationName}` : ''}`;
                            if (feelsLikeStyle === 'icon')
                                return `🌡️ ${feel} · 💨 ${w} km/h${locationName ? ` · ${locationName}` : ''}`;
                            return `${feel} · 💨 ${w} km/h${locationName ? ` · ${locationName}` : ''}`;
                        })(),
                        warningsLine: warningsLoading
                            ? t('weather.warnings')
                            : warnings.length === 0
                              ? `✅ ${t('weather.noWarnings')}`
                              : warnings
                                    .map((w) => `${SEVERITY_EMOJI[w.severity] ?? '⚠️'} ${w.headline || w.event}`)
                                    .join(' · '),
                        // Backwards-compatible tomorrow shortcuts (= day1)
                        dayTomorrow: tomorrowDay,
                        emojiTomorrow: tomorrowInfo?.emoji ?? '',
                        conditionTomorrow: tomorrowInfo?.desc ?? '',
                        tempMaxTomorrow: tomorrowMax !== null ? `${tomorrowMax}°` : '',
                        tempMinTomorrow: tomorrowMin !== null ? `${tomorrowMin}°` : '',
                        tempRangeTomorrow:
                            tomorrowMin !== null && tomorrowMax !== null ? `${tomorrowMin}° / ${tomorrowMax}°` : '',
                        rainProbTomorrow:
                            tomorrowRainP !== undefined && tomorrowRainP !== null ? `${tomorrowRainP}%` : '',
                        rainSumTomorrow:
                            tomorrowRainS !== undefined && tomorrowRainS !== null
                                ? `${fmtRainMm(tomorrowRainS)} mm`
                                : '',
                        rainLineTomorrow: fmtRainLine(tomorrowRainP, tomorrowRainS),
                        ...perDayFields,
                    }}
                    extraComponents={{
                        icon: cellWidgetIcon,
                        'weather-icon': cellEmoji,
                        'weather-icon-tomorrow': cellEmojiTomorrow,
                        forecast: forecastRows,
                        warnings: cellWarnings,
                        current: currentBlock,
                        'current-line': currentLineBlock,
                        'current-big': <div className="flex flex-col items-center gap-1">{currentBigBlock}</div>,
                        'title-row': titleRowBlock,
                        // Mounted (and fetched) only when a cell uses them.
                        outlook: <div className="w-full h-full">{forecastLayout('outlook')}</div>,
                        stats: <div className="w-full h-full">{forecastLayout('stats')}</div>,
                        ...perDayComponents,
                    }}
                />
            </div>,
        );
    }

    // ── MINIMAL ──────────────────────────────────────────────────────────────
    if (layout === 'minimal') {
        return (
            <div ref={setContainer} className="aura-widget-row flex flex-col h-full gap-1.5">
                <div className="flex flex-col items-center justify-center flex-1 gap-1">{currentBigBlock}</div>
                {showWarnings && (
                    <div className="shrink-0 min-h-0 aura-scroll overflow-auto">
                        <WarningsPanel warnings={warnings} loading={warningsLoading} t={t} scale={warnScale} />
                    </div>
                )}
            </div>
        );
    }

    // ── COMPACT ───────────────────────────────────────────────────────────────
    if (layout === 'compact') {
        return (
            <div ref={setContainer} className="aura-widget-row flex items-center gap-2 h-full">
                {currentLineBlock}
            </div>
        );
    }

    // ── DEFAULT / CARD / EFFECTS (the same content on an animated sky) ────────────────────────────────────────────────────────
    // With warnings the card itself does NOT scroll — the warnings region below
    // is the only scroller — so the last alert can never be clipped a few px by
    // the card's own overflow. Without warnings, keep the card scrollable.
    return withSky(
        <div
            ref={setContainer}
            className={`aura-widget-row flex flex-col h-full gap-2 ${showWarnings ? 'overflow-hidden' : 'aura-scroll overflow-auto'}`}
        >
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-1 shrink-0 mb-1 min-w-0">
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize * scale}
                                style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                            />
                        )}
                        {showTitle && (
                            <p
                                className="aura-widget-title truncate flex-1 min-w-0"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    fontSize: fs(0.75),
                                }}
                            >
                                {config.title}
                            </p>
                        )}
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                <HeaderSlotsRow2 />
            </HeaderGroup>
            {/* ── Current weather header ── */}
            {currentBlock}

            {/* ── Forecast ── */}
            {forecastRows && <div className="shrink-0">{forecastRows}</div>}

            {/* ── Weather warnings — own flex region: grows with the widget, scrolls internally ── */}
            {showWarnings && (
                <div className="flex-1 min-h-0 aura-scroll overflow-auto">
                    <div
                        className={onSky ? 'rounded-lg' : undefined}
                        style={
                            onSky
                                ? { background: brightSky ? 'rgba(255,255,255,0.65)' : 'rgba(10,18,32,0.6)' }
                                : undefined
                        }
                    >
                        <WarningsPanel warnings={warnings} loading={warningsLoading} t={t} scale={warnScale} />
                    </div>
                </div>
            )}
        </div>,
    );
}
