/**
 * What the weather widget's layout „Effekte“ draws for the current conditions: the WMO weather
 * code (plus amount, clouds, wind, day/night) turned into amounts of rain, snow, clouds … and a
 * sky. Pure, so the mapping can be checked without a canvas; WeatherEffects paints it.
 */

export type WeatherSceneKind = 'clear' | 'cloudy' | 'overcast' | 'fog' | 'rain' | 'snow' | 'thunder';

export interface WeatherScene {
    kind: WeatherSceneKind;
    night: boolean;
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
}

export interface WeatherSceneInput {
    code: number;
    precipitation?: number;
    cloudCover?: number;
    windSpeed?: number;
    night?: boolean;
}

const SKY: Record<WeatherSceneKind, { day: [string, string]; night: [string, string] }> = {
    clear: { day: ['#1f6fc4', '#5aa7e0'], night: ['#0a1330', '#26386b'] },
    cloudy: { day: ['#2f73b5', '#6d9fc8'], night: ['#0e1731', '#2b3b63'] },
    overcast: { day: ['#4b6076', '#7b8fa2'], night: ['#151c2b', '#323e52'] },
    fog: { day: ['#5d6b78', '#8a97a2'], night: ['#1b2230', '#3d4857'] },
    rain: { day: ['#33485e', '#5d7488'], night: ['#0f1826', '#2a394c'] },
    snow: { day: ['#4f6a86', '#8199b0'], night: ['#17223a', '#3f5170'] },
    thunder: { day: ['#262f42', '#4d5870'], night: ['#0b101d', '#283048'] },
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
        clouds: cloudsByKind[kind],
        rain: kind === 'rain' || kind === 'thunder' ? falling : 0,
        snow: kind === 'snow' ? falling : 0,
        fog: kind === 'fog' ? 1 : 0,
        thunder: kind === 'thunder',
        light: lightByKind[kind],
        wind: clamp01((windSpeed ?? 0) / 60),
        sky: SKY[kind][night ? 'night' : 'day'],
    };
}
