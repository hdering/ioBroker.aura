/**
 * What the weather widget's layout „Effekte“ draws for the current conditions: the WMO weather
 * code (plus amount, clouds, wind, day/night) turned into amounts of rain, snow, clouds … and a
 * sky. Pure, so the mapping can be checked without a canvas; WeatherEffects paints it.
 */

export type WeatherSceneKind = 'clear' | 'cloudy' | 'overcast' | 'fog' | 'rain' | 'snow' | 'thunder';

export interface WeatherScene {
    kind: WeatherSceneKind;
    night: boolean;
    /** Pastel daytime sky with dark text on it (option skyStyle „bright“); never at night. */
    bright: boolean;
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

/** skyStyle „bright“, by day: light enough for dark text everywhere, so it needs no veil. */
const BRIGHT_SKY: Record<WeatherSceneKind, [string, string]> = {
    clear: ['#9fd2fa', '#dff1fe'],
    cloudy: ['#aed5f3', '#e4f1fb'],
    overcast: ['#c3d0dc', '#e6ecf1'],
    fog: ['#ccd3d9', '#e8ebee'],
    rain: ['#b7cadb', '#dde7ef'],
    snow: ['#a9c8e4', '#d3e3f1'],
    thunder: ['#b3b9d0', '#d9dce9'],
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
    const bright = !!input.bright && !night;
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
        clouds: cloudsByKind[kind],
        rain: kind === 'rain' || kind === 'thunder' ? falling : 0,
        snow: kind === 'snow' ? falling : 0,
        fog: kind === 'fog' ? 1 : 0,
        thunder: kind === 'thunder',
        light: lightByKind[kind],
        wind: clamp01((windSpeed ?? 0) / 60),
        sky: bright ? BRIGHT_SKY[kind] : SKY[kind][night ? 'night' : 'day'],
        veil: bright ? [0, 0] : night ? DARK_VEIL : VEIL[kind],
    };
}
