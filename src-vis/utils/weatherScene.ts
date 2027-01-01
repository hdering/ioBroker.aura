/**
 * What the weather widget's layout „Effekte“ draws for the current conditions: the WMO weather
 * code (plus amount, clouds, wind, day/night) turned into amounts of rain, snow, clouds … and a
 * sky. Pure, so the mapping can be checked without a canvas; WeatherEffects paints it.
 */

export type WeatherSceneKind = 'clear' | 'cloudy' | 'overcast' | 'fog' | 'rain' | 'snow' | 'thunder';

export interface WeatherScene {
    kind: WeatherSceneKind;
    night: boolean;
    /** Pastel sky with dark text on it, by day and at night (light theme, or skyStyle „bright“ by day). */
    bright: boolean;
    /** Dark sky, by day or at night: clouds are grey instead of white. */
    dark: boolean;
    /** Amounts 0–1. */
    clouds: number;
    rain: number;
    snow: number;
    fog: number;
    thunder: boolean;
    /** Sun or moon visible (1 = clear sky, 0 = hidden behind clouds). */
    light: number;
    /** Wind 0–1 (1 = 60 km/h and more): slant of the rain, drift of snow and clouds. */
    wind: number;
    /** Sky gradient, top to bottom. */
    sky: [string, string];
    /** Dark veil over the sky, left and right (0–1): keeps the white text readable. */
    veil: [number, number];
}

export interface WeatherSceneInput {
    code: number;
    precipitation?: number;
    cloudCover?: number;
    windSpeed?: number;
    night?: boolean;
    bright?: boolean;
    /** Dark sky by day too (dark theme); ignored when `bright`. */
    dark?: boolean;
}

const SKY: Record<WeatherSceneKind, { day: [string, string]; night: [string, string] }> = {
    clear: { day: ['#2f8fe6', '#8fcbf5'], night: ['#0a1330', '#26386b'] },
    cloudy: { day: ['#4a97dc', '#a3cdec'], night: ['#0e1731', '#2b3b63'] },
    overcast: { day: ['#64809b', '#9bb0c3'], night: ['#151c2b', '#323e52'] },
    fog: { day: ['#5d6b78', '#8a97a2'], night: ['#1b2230', '#3d4857'] },
    rain: { day: ['#486580', '#7d97ad'], night: ['#0f1826', '#2a394c'] },
    snow: { day: ['#6688a8', '#a0b9d0'], night: ['#17223a', '#3f5170'] },
    thunder: { day: ['#262f42', '#4d5870'], night: ['#0b101d', '#283048'] },
};

/** Dark theme by day: bluer than the night, so the sun still belongs there. */
const DARK_DAY_SKY: Record<WeatherSceneKind, [string, string]> = {
    clear: ['#10305a', '#2a5a8c'],
    cloudy: ['#14304f', '#31557c'],
    overcast: ['#1d2937', '#3a4a5c'],
    fog: ['#222b36', '#434f5c'],
    rain: ['#162433', '#33475b'],
    snow: ['#1e3048', '#46607c'],
    thunder: ['#121826', '#303a50'],
};

/** Light enough for dark text everywhere, so it needs no veil. */
const BRIGHT_SKY: Record<WeatherSceneKind, [string, string]> = {
    clear: ['#b4dcfc', '#eaf6ff'],
    cloudy: ['#c0dff7', '#edf6fd'],
    overcast: ['#d3dde6', '#f0f4f7'],
    fog: ['#dadfe4', '#f1f3f5'],
    rain: ['#cbdae7', '#ebf1f6'],
    snow: ['#bdd6ec', '#e0ecf6'],
    thunder: ['#c9cee0', '#e8eaf3'],
};

/** Light theme at night: a pale violet dusk, told from the day by its hue and the moon. */
const BRIGHT_NIGHT_SKY: Record<WeatherSceneKind, [string, string]> = {
    clear: ['#bfc7ea', '#eaecfa'],
    cloudy: ['#c7cdea', '#ebedf9'],
    overcast: ['#cfd4e3', '#eceef5'],
    fog: ['#d5d8e2', '#eeeff3'],
    rain: ['#c5cce1', '#e7eaf3'],
    snow: ['#bec8e6', '#dfe4f4'],
    thunder: ['#c5c6df', '#e5e5f1'],
};

const DARK_VEIL: [number, number] = [0.34, 0.12];
/** By day only a hint, otherwise a sunny sky looks like dusk; more where white clouds or fog are behind the text. */
const VEIL: Record<WeatherSceneKind, [number, number]> = {
    clear: [0.12, 0],
    cloudy: [0.18, 0],
    overcast: [0.2, 0.05],
    fog: DARK_VEIL,
    rain: [0.12, 0],
    snow: [0.24, 0.08],
    thunder: DARK_VEIL,
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Light / moderate / heavy per WMO code; a measured amount only ever raises it. */
const LEVEL: Record<number, number> = {
    51: 0.2,
    53: 0.3,
    55: 0.4,
    56: 0.2,
    57: 0.4,
    61: 0.4,
    63: 0.65,
    65: 1,
    66: 0.4,
    67: 1,
    71: 0.35,
    73: 0.65,
    75: 1,
    77: 0.35,
    80: 0.45,
    81: 0.7,
    82: 1,
    85: 0.45,
    86: 1,
    95: 0.8,
    96: 0.9,
    99: 1,
};

function kindOf(code: number, cloudCover?: number): WeatherSceneKind {
    if (code === 45 || code === 48) return 'fog';
    if (code >= 95) return 'thunder';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 51 && code <= 82) return 'rain';
    if (code === 0 || code === 1) return 'clear';
    if (code === 2) return 'cloudy';
    if (code === 3) return 'overcast';
    // A code nobody defined: go by the cloud cover, a few clouds when that is missing too.
    return cloudCover === undefined || cloudCover < 80 ? 'cloudy' : 'overcast';
}

export function weatherScene(input: WeatherSceneInput): WeatherScene {
    const { code, precipitation, cloudCover, windSpeed, night = false } = input;
    const bright = !!input.bright;
    const darkDay = !bright && !night && !!input.dark;
    const kind = kindOf(code, cloudCover);
    const falling = clamp01(Math.max(LEVEL[code] ?? 0, (precipitation ?? 0) / 6));
    const showers = (code >= 80 && code <= 82) || code === 85 || code === 86;
    const cloudsByKind: Record<WeatherSceneKind, number> = {
        clear: code === 1 ? 0.2 : 0,
        cloudy: 0.5,
        overcast: 1,
        fog: 0.3,
        rain: showers ? 0.6 : 0.9,
        snow: showers ? 0.5 : 0.8,
        thunder: 1,
    };
    const lightByKind: Record<WeatherSceneKind, number> = {
        clear: 1,
        cloudy: 0.75,
        overcast: 0,
        fog: 0.15,
        rain: showers ? 0.3 : 0,
        snow: 0,
        thunder: 0,
    };
    return {
        kind,
        night,
        bright,
        dark: !bright && (night || darkDay),
        clouds: cloudsByKind[kind],
        rain: kind === 'rain' || kind === 'thunder' ? falling : 0,
        snow: kind === 'snow' ? falling : 0,
        fog: kind === 'fog' ? 1 : 0,
        thunder: kind === 'thunder',
        light: lightByKind[kind],
        wind: clamp01((windSpeed ?? 0) / 60),
        sky: bright
            ? (night ? BRIGHT_NIGHT_SKY : BRIGHT_SKY)[kind]
            : darkDay
              ? DARK_DAY_SKY[kind]
              : SKY[kind][night ? 'night' : 'day'],
        veil: bright ? [0, 0] : night ? DARK_VEIL : VEIL[kind],
    };
}
