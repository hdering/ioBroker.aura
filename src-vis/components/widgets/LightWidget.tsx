import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lightbulb, Power, SunMedium, Palette, Thermometer, Sparkles, type LucideIcon } from 'lucide-react';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useDpRange } from '../../hooks/useDpRange';
import { useLightAutoDps } from '../../hooks/useLightAutoDps';
import type { LightColorMode, LightEffect, LightTab, WidgetProps } from '../../types';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { StatusBadges } from './StatusBadges';
import { CustomGridView } from './CustomGridView';
import { useStatusFields } from '../../hooks/useStatusFields';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { useT } from '../../i18n';

// ── Color math helpers ────────────────────────────────────────────────────────

function clamp(v: number, lo: number, hi: number) {
    return Math.min(hi, Math.max(lo, v));
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
    h = ((h % 360) + 360) % 360;
    s = clamp(s, 0, 1);
    v = clamp(v, 0, 1);
    const c = v * s;
    const hh = h / 60;
    const x = c * (1 - Math.abs((hh % 2) - 1));
    let r = 0,
        g = 0,
        b = 0;
    if (hh < 1) [r, g, b] = [c, x, 0];
    else if (hh < 2) [r, g, b] = [x, c, 0];
    else if (hh < 3) [r, g, b] = [0, c, x];
    else if (hh < 4) [r, g, b] = [0, x, c];
    else if (hh < 5) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const m = v - c;
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
    r = clamp(r, 0, 255) / 255;
    g = clamp(g, 0, 255) / 255;
    b = clamp(b, 0, 255) / 255;
    const max = Math.max(r, g, b),
        min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return [h, s, max];
}

function hsvToHex(h: number, s: number, v: number): string {
    const [r, g, b] = hsvToRgb(h, s, v);
    return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

function hexToRgb(hex: string): [number, number, number] | null {
    // Accept "#RRGGBB", "RRGGBB" and "0xRRGGBB" (case-insensitive).
    const m = /^(?:#|0x)?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hexToHsv(hex: string): [number, number, number] | null {
    const rgb = hexToRgb(hex);
    return rgb ? rgbToHsv(rgb[0], rgb[1], rgb[2]) : null;
}

/** Approximate CIE D-illuminant temperature to sRGB. Returns "#rrggbb". */
function kelvinToHex(k: number): string {
    const t = clamp(k, 1000, 40000) / 100;
    let r: number, g: number, b: number;
    if (t <= 66) {
        r = 255;
        g = clamp(99.4708025861 * Math.log(t) - 161.1195681661, 0, 255);
        b = t <= 19 ? 0 : clamp(138.5177312231 * Math.log(t - 10) - 305.0447927307, 0, 255);
    } else {
        r = clamp(329.698727446 * Math.pow(t - 60, -0.1332047592), 0, 255);
        g = clamp(288.1221695283 * Math.pow(t - 60, -0.0755148492), 0, 255);
        b = 255;
    }
    return `#${[r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
}

// ── Hooks for typed datapoints ─────────────────────────────────────────────────

const useNum = (dp?: string): number | null => {
    const { value } = useDatapoint(dp || '');
    if (!dp) return null;
    return typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : null;
};
const useBool = (dp?: string): boolean | null => {
    const { value } = useDatapoint(dp || '');
    if (!dp) return null;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    if (typeof value === 'string') return value === 'true' || value === '1' || value === 'on';
    return null;
};
const useStr = (dp?: string): string | null => {
    const { value } = useDatapoint(dp || '');
    if (!dp) return null;
    return value == null ? null : String(value);
};

const DEFAULT_PRESETS = ['#ff3b30', '#ff9500', '#ffd60a', '#e5e5ea', '#5ac8fa', '#bf5af2', '#ff79c6', '#ff453a'];

// ── Sub-components ────────────────────────────────────────────────────────────

interface BrightnessBarProps {
    value: number;
    min: number;
    max: number;
    accent: string;
    maxSize?: number;
    onChange: (v: number) => void;
    onCommit: () => void;
}
function BrightnessBar({ value, min, max, accent, maxSize, onChange, onCommit }: BrightnessBarProps) {
    const ref = useRef<HTMLDivElement>(null);
    const ratio = (value - min) / Math.max(1e-6, max - min);
    const pct = clamp(ratio, 0, 1) * 100;
    const setFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
        const el = ref.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const y = e.clientY - rect.top;
        const r = clamp(1 - y / rect.height, 0, 1);
        onChange(min + r * (max - min));
    };
    return (
        <div
            ref={ref}
            className="nodrag relative rounded-2xl overflow-hidden cursor-pointer select-none mx-auto"
            style={{
                width: '70%',
                height: '100%',
                maxWidth: maxSize ?? 220,
                background: 'color-mix(in srgb, var(--app-bg) 70%, transparent)',
                border: '1px solid var(--app-border)',
                // Without touch-action the browser takes a finger drag as page scroll and cancels the pointer.
                touchAction: 'pan-x',
            }}
            onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setFromPointer(e);
            }}
            onPointerMove={(e) => {
                if (e.buttons & 1) setFromPointer(e);
            }}
            onPointerUp={onCommit}
            onPointerCancel={onCommit}
        >
            <div
                className="absolute left-0 right-0 bottom-0 transition-[height] duration-75"
                style={{
                    height: `${pct}%`,
                    background: `linear-gradient(to top, ${accent}, color-mix(in srgb, ${accent} 60%, white))`,
                }}
            />
            <div
                className="absolute inset-x-0 bottom-2 text-center text-xs font-semibold pointer-events-none"
                style={{
                    color: pct > 25 ? '#fff' : 'var(--text-primary)',
                    textShadow: pct > 25 ? '0 1px 2px rgba(0,0,0,0.4)' : 'none',
                }}
            >
                {Math.round(pct)}%
            </div>
        </div>
    );
}

interface ColorWheelProps {
    hue: number;
    sat: number;
    style: 'disc' | 'ring';
    maxSize?: number;
    onChange: (hue: number, sat: number) => void;
    onCommit: () => void;
}
function ColorWheel({ hue, sat, style, maxSize, onChange, onCommit }: ColorWheelProps) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const ref = useRef<HTMLDivElement>(null);
    const [containerSize, setContainerSize] = useState(220);
    useEffect(() => {
        const el = wrapRef.current;
        if (!el) return;
        const ro = new ResizeObserver((entries) => {
            const r = entries[0].contentRect;
            setContainerSize(Math.max(80, Math.min(r.width, r.height)));
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const size = Math.max(80, Math.min(containerSize, maxSize ?? 240));
    const radius = size / 2;
    const ringW = style === 'ring' ? Math.max(10, size * 0.12) : 0;

    // Coordinate convention: hue = 0° → red at 12 o'clock, increasing clockwise.
    // CSS conic-gradient defaults to `from 0deg` (= 12 o'clock) which matches.
    // Knob math: angle = (hue - 90)° converts the hue convention to math coords
    // (where 0° = +X axis / 3 o'clock, so hue=0 → math angle -90° → top).
    const setFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
        const el = ref.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        // atan2 gives math angle (0° = 3 o'clock). Add 90° to shift to hue convention (0° = 12 o'clock).
        let h = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
        h = ((h % 360) + 360) % 360;
        if (style === 'disc') {
            const s = clamp(dist / radius, 0, 1);
            onChange(h, s);
        } else {
            onChange(h, sat);
        }
    };

    const knobMathAngle = ((hue - 90) * Math.PI) / 180;
    let knobX: number, knobY: number;
    if (style === 'disc') {
        const r = sat * radius;
        knobX = radius + Math.cos(knobMathAngle) * r;
        knobY = radius + Math.sin(knobMathAngle) * r;
    } else {
        const r = radius - ringW / 2;
        knobX = radius + Math.cos(knobMathAngle) * r;
        knobY = radius + Math.sin(knobMathAngle) * r;
    }

    return (
        <div ref={wrapRef} className="flex items-center justify-center w-full h-full" style={{ minHeight: 0 }}>
            <div className="relative" style={{ width: size, height: size }}>
                <div
                    ref={ref}
                    className="nodrag absolute inset-0 rounded-full cursor-crosshair select-none"
                    style={{
                        background: `conic-gradient(from 0deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)`,
                        boxShadow: 'inset 0 0 0 1px var(--app-border)',
                        touchAction: 'none',
                    }}
                    onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setFromPointer(e);
                    }}
                    onPointerMove={(e) => {
                        if (e.buttons & 1) setFromPointer(e);
                    }}
                    onPointerUp={onCommit}
                    onPointerCancel={onCommit}
                >
                    {style === 'disc' && (
                        <div
                            className="absolute inset-0 rounded-full pointer-events-none"
                            style={{ background: `radial-gradient(circle at center, white 0%, transparent 65%)` }}
                        />
                    )}
                    {style === 'ring' && (
                        <div
                            className="absolute rounded-full pointer-events-none"
                            style={{
                                top: ringW,
                                left: ringW,
                                right: ringW,
                                bottom: ringW,
                                background: 'var(--widget-bg, var(--app-bg))',
                                boxShadow: 'inset 0 0 0 1px var(--app-border)',
                            }}
                        />
                    )}
                </div>
                {/* Knob */}
                <div
                    className="absolute w-4 h-4 rounded-full pointer-events-none"
                    style={{
                        left: knobX,
                        top: knobY,
                        transform: 'translate(-50%, -50%)',
                        background: hsvToHex(hue, sat, 1),
                        border: '2px solid #fff',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
                    }}
                />
            </div>
        </div>
    );
}

interface CTSliderProps {
    kelvin: number;
    min: number;
    max: number;
    maxSize?: number;
    onChange: (k: number) => void;
    onCommit: () => void;
}
function CTSlider({ kelvin, min, max, maxSize, onChange, onCommit }: CTSliderProps) {
    const ref = useRef<HTMLDivElement>(null);
    const ratio = (kelvin - min) / Math.max(1, max - min);
    const setFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
        const el = ref.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const y = e.clientY - rect.top;
        const r = clamp(1 - y / rect.height, 0, 1);
        onChange(Math.round(min + r * (max - min)));
    };
    return (
        <div
            ref={ref}
            className="nodrag relative rounded-2xl overflow-hidden cursor-pointer select-none mx-auto"
            style={{
                width: '70%',
                height: '100%',
                maxWidth: maxSize ?? 220,
                background: `linear-gradient(to top, ${kelvinToHex(min)}, ${kelvinToHex((min + max) / 2)}, ${kelvinToHex(max)})`,
                border: '1px solid var(--app-border)',
                touchAction: 'pan-x',
            }}
            onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setFromPointer(e);
            }}
            onPointerMove={(e) => {
                if (e.buttons & 1) setFromPointer(e);
            }}
            onPointerUp={onCommit}
            onPointerCancel={onCommit}
        >
            <div
                className="absolute left-0 right-0 h-0.5 pointer-events-none"
                style={{
                    bottom: `${ratio * 100}%`,
                    background: 'rgba(255,255,255,0.95)',
                    boxShadow: '0 0 4px rgba(0,0,0,0.4)',
                }}
            />
            <div
                className="absolute inset-x-0 bottom-2 text-center text-xs font-semibold pointer-events-none"
                style={{ color: '#1a1a1a', textShadow: '0 1px 2px rgba(255,255,255,0.6)' }}
            >
                {kelvin} K
            </div>
        </div>
    );
}

interface PowerButtonProps {
    isOn: boolean;
    accent: string;
    maxSize?: number;
    onToggle: () => void;
}
function PowerButton({ isOn, accent, maxSize, onToggle }: PowerButtonProps) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const [containerSize, setContainerSize] = useState(120);
    useEffect(() => {
        const el = wrapRef.current;
        if (!el) return;
        const ro = new ResizeObserver((entries) => {
            const r = entries[0].contentRect;
            setContainerSize(Math.max(32, Math.min(r.width, r.height)));
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const size = Math.min(containerSize * 0.85, maxSize ?? 120);
    const iconPx = Math.max(14, Math.min(64, Math.round(size * 0.4)));
    return (
        <div ref={wrapRef} className="flex items-center justify-center w-full h-full">
            <button
                onClick={onToggle}
                className="nodrag rounded-full flex items-center justify-center transition-colors"
                style={{
                    width: size,
                    height: size,
                    background: isOn ? accent : 'var(--app-bg)',
                    border: `2px solid ${isOn ? accent : 'var(--app-border)'}`,
                    boxShadow: isOn ? `0 0 24px color-mix(in srgb, ${accent} 50%, transparent)` : 'none',
                }}
            >
                <Power size={iconPx} color={isOn ? '#fff' : 'var(--text-secondary)'} />
            </button>
        </div>
    );
}

// ── Main widget ───────────────────────────────────────────────────────────────

const TAB_META: Record<LightTab, { icon: LucideIcon; key: LightTab }> = {
    power: { icon: Power, key: 'power' },
    brightness: { icon: SunMedium, key: 'brightness' },
    color: { icon: Palette, key: 'color' },
    temperature: { icon: Thermometer, key: 'temperature' },
    effects: { icon: Sparkles, key: 'effects' },
};

/** A bound typed into the options, or undefined for an empty field. */
function optNum(v: unknown): number | undefined {
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** Whole numbers on a wide scale; a narrow one (a 0…1 level) keeps its fractions. */
function roundInRange(v: number, min: number, max: number): number {
    return max - min >= 10 ? Math.round(v) : Math.round(v * 1000) / 1000;
}

export function LightWidget({ config, onConfigChange }: WidgetProps) {
    const t = useT();
    // Memoise the ?? {} fallback so dependents (persistTab callback below) don't
    // see a brand-new object reference on every render when options is undefined.
    const o = useMemo(() => config.options ?? {}, [config.options]);
    const { setState } = useIoBroker();
    const { batteryIcon, reachIcon, statusBadges, statusItemCells } = useStatusFields(config);

    // Runtime detection (#925): the datapoints come from the lamp's channel instead of
    // the options, so one widget in a shared popup fits every lamp it is opened for.
    const autoDps = o.autoDetectDps === true;
    const detected = useLightAutoDps(config.datapoint, autoDps);
    const mainDp = config.datapoint || '';
    const mainIsSwitch = detected?.mainType === 'boolean';
    const det = (key: string): string | undefined => (autoDps ? detected?.dps[key] || '' : undefined);

    // ── Resolved options ────────────────────────────────────────────────────────
    const colorMode: LightColorMode = autoDps
        ? (detected?.dps.colorMode ?? 'none')
        : ((o.colorMode as LightColorMode) ?? 'none');
    const layout = (config.layout ?? 'light-all') as string;
    const wheelStyle = (o.colorWheelStyle as 'disc' | 'ring') ?? 'disc';
    const presets = (o.colorPresets as string[] | undefined) ?? DEFAULT_PRESETS;
    const showTitle = o.showTitle !== false;
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const showState = o.showState !== false;
    const statusAlign = (o.statusAlign as string) ?? 'left';
    const showPalette = o.showPalette !== false;
    const showIcon = o.showIcon !== false;
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const paletteSwatchPx = useScaledPx(
        (() => {
            const raw = o.paletteSize;
            if (typeof raw === 'number' && Number.isFinite(raw)) return clamp(Math.round(raw), 12, 96);
            if (raw === 'sm') return 22;
            if (raw === 'lg') return 48;
            return 32;
        })(),
    );
    const colorWheelMaxPx = (() => {
        const raw = o.colorWheelSize;
        if (typeof raw === 'number' && Number.isFinite(raw)) return clamp(Math.round(raw), 80, 400);
        return 240;
    })();
    const powerButtonMaxPx = (() => {
        const raw = o.powerButtonSize;
        if (typeof raw === 'number' && Number.isFinite(raw)) return clamp(Math.round(raw), 40, 240);
        return 120;
    })();
    const brightnessBarMaxPx = (() => {
        const raw = o.brightnessBarSize;
        if (typeof raw === 'number' && Number.isFinite(raw)) return clamp(Math.round(raw), 60, 400);
        return 220;
    })();
    const ctSliderMaxPx = (() => {
        const raw = o.ctSliderSize;
        if (typeof raw === 'number' && Number.isFinite(raw)) return clamp(Math.round(raw), 60, 400);
        return 220;
    })();

    // DP IDs — detected ones replace the options. The main datapoint is the switch when
    // it is a boolean, otherwise the brightness (detection never returns it itself).
    const switchDp = autoDps
        ? det('switchDp') || (mainIsSwitch ? mainDp : '')
        : (o.switchDp as string | undefined) || '';
    const brightnessDp = autoDps
        ? det('brightnessDp') || (detected && !mainIsSwitch ? mainDp : '')
        : (o.brightnessDp as string | undefined) || config.datapoint || '';
    const hueDp = det('hueDp') ?? ((o.hueDp as string | undefined) || '');
    const saturationDp = det('saturationDp') ?? ((o.saturationDp as string | undefined) || '');
    const rDp = det('rDp') ?? ((o.rDp as string | undefined) || '');
    const gDp = det('gDp') ?? ((o.gDp as string | undefined) || '');
    const bDp = det('bDp') ?? ((o.bDp as string | undefined) || '');
    const colorDp = det('colorDp') ?? ((o.colorDp as string | undefined) || ''); // HmIP single integer
    const colorHexDp = det('colorHexDp') ?? ((o.colorHexDp as string | undefined) || ''); // single "#RRGGBB" string
    const temperatureDp = det('temperatureDp') ?? ((o.temperatureDp as string | undefined) || '');
    const effectDp = det('effectDp') ?? ((o.effectDp as string | undefined) || '');

    // Ranges — a bound typed into the options wins; an empty one follows the
    // datapoint's common.min/max (read at runtime, so one popup with {{parent}}
    // fits every lamp, #923), then the fixed default.
    const briRange = useDpRange(brightnessDp);
    const ctRange = useDpRange(temperatureDp);
    const briMin = optNum(o.brightnessMin) ?? briRange?.min ?? 0;
    const briMax = optNum(o.brightnessMax) ?? briRange?.max ?? 100;
    const satMax = (o.satMax as number | undefined) ?? 100;
    const ctMin = optNum(o.ctMin) ?? ctRange?.min ?? 2000;
    const ctMax = optNum(o.ctMax) ?? ctRange?.max ?? 6500;
    const hmWhiteValue = (o.hmWhiteValue as number | undefined) ?? 200;

    // Current values
    const switchVal = useBool(switchDp);
    const brightnessVal = useNum(brightnessDp);
    const hueVal = useNum(hueDp);
    const satVal = useNum(saturationDp);
    const rVal = useNum(rDp);
    const gVal = useNum(gDp);
    const bVal = useNum(bDp);
    const colorVal = useNum(colorDp);
    const hexVal = useStr(colorHexDp);
    const ctVal = useNum(temperatureDp);
    const effectVal = useStr(effectDp);

    // Derived hue/sat (0..360 / 0..1)
    const { hue, sat } = useMemo(() => {
        if (colorMode === 'hsv') {
            const h = hueVal != null ? ((hueVal % 360) + 360) % 360 : 0;
            const s = satVal != null ? clamp(satVal / satMax, 0, 1) : 1;
            return { hue: h, sat: s };
        }
        if (colorMode === 'rgb') {
            if (rVal != null && gVal != null && bVal != null) {
                const [h, s] = rgbToHsv(rVal, gVal, bVal);
                return { hue: h, sat: s };
            }
            return { hue: 0, sat: 0 };
        }
        if (colorMode === 'hex') {
            const hsv = hexVal ? hexToHsv(hexVal) : null;
            return hsv ? { hue: hsv[0], sat: hsv[1] } : { hue: 0, sat: 0 };
        }
        if (colorMode === 'hm-color') {
            if (colorVal == null) return { hue: 0, sat: 0 };
            if (colorVal >= hmWhiteValue) return { hue: 0, sat: 0 }; // white mode
            return { hue: (colorVal / 199) * 360, sat: 1 };
        }
        return { hue: 0, sat: 0 };
    }, [colorMode, hueVal, satVal, rVal, gVal, bVal, colorVal, hexVal, satMax, hmWhiteValue]);

    // Drag state for smooth UI without flooding ioBroker
    const [dragBri, setDragBri] = useState<number | null>(null);
    const [dragHS, setDragHS] = useState<[number, number] | null>(null);
    const [dragCT, setDragCT] = useState<number | null>(null);

    const displayBri = dragBri ?? brightnessVal ?? briMin;
    // Tuple literal — memoise so accentOn's useMemo dep doesn't see a new array
    // every render when not dragging.
    const displayHS = useMemo<[number, number]>(() => dragHS ?? [hue, sat], [dragHS, hue, sat]);
    const displayCT = dragCT ?? ctVal ?? Math.round((ctMin + ctMax) / 2);

    // ── Power / on detection ───────────────────────────────────────────────────
    const isOn = switchDp ? !!switchVal : brightnessVal != null ? brightnessVal > briMin : false;

    const accentOn = useMemo(() => {
        if (colorMode === 'none') return 'var(--light-on, var(--accent-yellow))';
        return hsvToHex(displayHS[0], displayHS[1] || 0.0001, 1);
    }, [colorMode, displayHS]);
    const accent = isOn ? accentOn : 'var(--light-off, var(--text-secondary))';

    // ── Writers ────────────────────────────────────────────────────────────────
    const togglePower = useCallback(() => {
        if (switchDp) {
            setState(switchDp, !isOn);
        } else if (brightnessDp) {
            setState(brightnessDp, isOn ? briMin : briMax);
        }
    }, [switchDp, brightnessDp, isOn, briMin, briMax, setState]);

    const writeBri = useCallback(
        (v: number) => {
            if (!brightnessDp) return;
            setState(brightnessDp, roundInRange(clamp(v, briMin, briMax), briMin, briMax));
        },
        [brightnessDp, briMin, briMax, setState],
    );

    const writeColor = useCallback(
        (h: number, s: number) => {
            if (colorMode === 'hsv') {
                if (hueDp) setState(hueDp, Math.round(h));
                if (saturationDp) setState(saturationDp, Math.round(s * satMax));
            } else if (colorMode === 'rgb') {
                const [r, g, b] = hsvToRgb(h, s, 1);
                if (rDp) setState(rDp, r);
                if (gDp) setState(gDp, g);
                if (bDp) setState(bDp, b);
            } else if (colorMode === 'hex') {
                if (colorHexDp) setState(colorHexDp, hsvToHex(h, s, 1).toUpperCase());
            } else if (colorMode === 'hm-color') {
                if (colorDp) {
                    const v = clamp(Math.round((h / 360) * 199), 0, 199);
                    setState(colorDp, v);
                }
            }
        },
        [colorMode, hueDp, saturationDp, rDp, gDp, bDp, colorDp, colorHexDp, satMax, setState],
    );

    const writeCT = useCallback(
        (k: number) => {
            if (colorMode === 'hm-color' && colorDp) {
                // HmIP: white mode = special integer
                setState(colorDp, hmWhiteValue);
                return;
            }
            if (temperatureDp) setState(temperatureDp, Math.round(clamp(k, ctMin, ctMax)));
        },
        [colorMode, colorDp, temperatureDp, ctMin, ctMax, hmWhiteValue, setState],
    );

    const writeEffect = useCallback(
        (v: string) => {
            if (!effectDp) return;
            const n = Number(v);
            setState(effectDp, Number.isFinite(n) && v.trim() !== '' ? n : v);
        },
        [effectDp, setState],
    );

    const applyPreset = useCallback(
        (hex: string) => {
            const hsv = hexToHsv(hex);
            if (!hsv) return;
            writeColor(hsv[0], hsv[1]);
        },
        [writeColor],
    );

    // ── Tabs ────────────────────────────────────────────────────────────────────
    const tabsForLayout = useCallback(
        (lay: string): LightTab[] => {
            const fromLayout = (): LightTab[] => {
                switch (lay) {
                    case 'light-brightness':
                        return ['brightness'];
                    case 'light-color':
                        return ['color'];
                    case 'light-temperature':
                        return ['temperature'];
                    default:
                        return ['brightness', 'color', 'temperature'];
                }
            };
            const base = fromLayout();
            const withPower: LightTab[] = switchDp ? ['power', ...base] : base;
            const list = withPower.filter((tab) => {
                if (tab === 'power') return !!switchDp;
                if (tab === 'brightness') return !!brightnessDp;
                if (tab === 'color') return colorMode !== 'none';
                if (tab === 'temperature') return !!temperatureDp || colorMode === 'hm-color';
                if (tab === 'effects') return !!effectDp;
                return true;
            });
            const allowed: LightTab[] = list.length ? list : brightnessDp ? ['brightness'] : ['color'];
            // Include effects tab automatically if effectDp set and layout=all
            if (lay === 'light-all' && effectDp && !allowed.includes('effects')) return [...allowed, 'effects'];
            return allowed;
        },
        [switchDp, brightnessDp, temperatureDp, effectDp, colorMode],
    );
    const tabs: LightTab[] = useMemo(() => tabsForLayout(layout), [tabsForLayout, layout]);

    // The "power" entry in the pill is a direct on/off toggle, NOT a view that
    // occupies the main control area. View tabs (brightness/color/…) are the only
    // ones the main area cycles through. Only when there is no other control to
    // show (switch-only widget) does power become the main view.
    const viewTabs = useMemo(() => tabs.filter((t) => t !== 'power'), [tabs]);
    const mainTabs = viewTabs.length ? viewTabs : tabs;

    const initialTab: LightTab =
        (o.activeTab as LightTab | undefined) && mainTabs.includes(o.activeTab as LightTab)
            ? (o.activeTab as LightTab)
            : (mainTabs[0] ?? 'brightness');
    const [activeTab, setActiveTab] = useState<LightTab>(initialTab);
    useEffect(() => {
        if (!mainTabs.includes(activeTab)) setActiveTab(mainTabs[0] ?? 'brightness');
    }, [mainTabs, activeTab]);
    // Before the detection lands every datapoint is empty and the tabs fall back to
    // the colour view - a lamp that does have colour would then stay on it instead of
    // opening on brightness. Start over once this lamp's datapoints are known.
    useEffect(() => {
        if (detected) setActiveTab(initialTab);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [detected]);
    const persistTab = useCallback(
        (tab: LightTab) => {
            setActiveTab(tab);
            if ((o.activeTab as LightTab | undefined) !== tab) {
                onConfigChange({ ...config, options: { ...o, activeTab: tab } });
            }
        },
        [config, o, onConfigChange],
    );

    // ── Status text ────────────────────────────────────────────────────────────
    const stateText = (() => {
        if (!isOn) return t('common.off');
        if (brightnessVal != null) {
            const pct = Math.round(((brightnessVal - briMin) / Math.max(1e-6, briMax - briMin)) * 100);
            return t('light.onPct', { pct });
        }
        return t('common.on');
    })();

    // ── Icon ───────────────────────────────────────────────────────────────────
    const CompactIcon = useMemo(() => getWidgetIcon(o.icon as string | undefined, Lightbulb), [o.icon]);

    // ── Control elements (used by both tabbed view and custom grid) ────────────
    const powerEl = <PowerButton isOn={isOn} accent={accent} maxSize={powerButtonMaxPx} onToggle={togglePower} />;

    const brightnessEl = brightnessDp ? (
        <BrightnessBar
            value={displayBri}
            min={briMin}
            max={briMax}
            accent={accent}
            maxSize={brightnessBarMaxPx}
            onChange={(v) => setDragBri(v)}
            onCommit={() => {
                if (dragBri != null) {
                    writeBri(dragBri);
                    setDragBri(null);
                }
            }}
        />
    ) : null;

    const colorEl =
        colorMode === 'none' ? (
            <div
                className="flex items-center justify-center text-xs text-center px-2 h-full"
                style={{ color: 'var(--text-secondary)' }}
            >
                {t('light.noColorDp')}
            </div>
        ) : (
            <ColorWheel
                hue={displayHS[0]}
                sat={displayHS[1]}
                style={wheelStyle}
                maxSize={colorWheelMaxPx}
                onChange={(h, s) => setDragHS([h, s])}
                onCommit={() => {
                    if (dragHS) {
                        writeColor(dragHS[0], dragHS[1]);
                        setDragHS(null);
                    }
                }}
            />
        );

    const temperatureEl =
        colorMode === 'hm-color' && !temperatureDp ? (
            <div className="flex flex-col items-center justify-center w-full h-full gap-2 px-2 text-center">
                <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('light.hmWhite')}
                </p>
                <button
                    onClick={() => writeCT(0)}
                    className="nodrag rounded-full px-3 py-1.5 text-xs font-semibold"
                    style={{
                        background: colorVal === hmWhiteValue ? '#fef3c7' : 'var(--app-bg)',
                        color: colorVal === hmWhiteValue ? '#1a1a1a' : 'var(--text-primary)',
                        border: '1px solid var(--app-border)',
                    }}
                >
                    {t('light.white')}
                </button>
            </div>
        ) : (
            <CTSlider
                kelvin={displayCT}
                min={ctMin}
                max={ctMax}
                maxSize={ctSliderMaxPx}
                onChange={(k) => setDragCT(k)}
                onCommit={() => {
                    if (dragCT != null) {
                        writeCT(dragCT);
                        setDragCT(null);
                    }
                }}
            />
        );

    const effectList = (o.effects as LightEffect[] | undefined) ?? [];
    const effectsEl =
        effectList.length === 0 ? (
            <div
                className="flex items-center justify-center text-xs text-center px-2 h-full"
                style={{ color: 'var(--text-secondary)' }}
            >
                {t('light.noEffects')}
            </div>
        ) : (
            <div className="grid grid-cols-2 gap-1.5 w-full h-full overflow-auto px-1 content-start">
                {effectList.map((eff) => {
                    const active = effectVal != null && String(effectVal) === String(eff.value);
                    return (
                        <button
                            key={eff.value}
                            onClick={() => writeEffect(eff.value)}
                            className="nodrag rounded-lg px-2 py-1.5 text-[10px] font-medium text-left transition-colors"
                            style={{
                                background: active ? eff.color || 'var(--accent)' : 'var(--app-bg)',
                                color: active ? '#fff' : 'var(--text-primary)',
                                border: `1px solid ${active ? eff.color || 'var(--accent)' : 'var(--app-border)'}`,
                            }}
                        >
                            {eff.label}
                        </button>
                    );
                })}
            </div>
        );

    const presetsEl =
        presets.length === 0 || colorMode === 'none' ? null : (
            <div className="flex flex-wrap justify-center items-center gap-1.5 px-1 w-full h-full content-center">
                {presets.slice(0, 8).map((hex, i) => (
                    <button
                        key={i}
                        onClick={() => applyPreset(hex)}
                        className="nodrag rounded-full"
                        style={{
                            width: paletteSwatchPx,
                            height: paletteSwatchPx,
                            background: hex,
                            border: '1px solid color-mix(in srgb, var(--app-border) 60%, transparent)',
                        }}
                        title={hex}
                    />
                ))}
            </div>
        );

    const titleEl = (
        <span
            className="aura-widget-title text-xs truncate block w-full"
            style={{
                '--aura-title-color': 'var(--text-secondary)',
                textAlign: titleAlign as React.CSSProperties['textAlign'],
            }}
        >
            {config.title}
        </span>
    );
    const statusEl = (
        <span
            className="aura-widget-value text-base font-semibold truncate block w-full"
            style={{ color: 'var(--text-primary)', textAlign: statusAlign as React.CSSProperties['textAlign'] }}
        >
            {stateText}
        </span>
    );
    const iconEl = (
        <CompactIcon
            className="aura-widget-icon"
            size={iconSize}
            style={{ '--aura-icon-color': accent, flexShrink: 0 }}
        />
    );

    // Main control and tab pill of a tabbed layout (also the custom grid's 'tabs-*').
    const renderTabbed = (lay: string) => {
        const tbs = lay === layout ? tabs : tabsForLayout(lay);
        const views = tbs.filter((t) => t !== 'power');
        const mains = views.length ? views : tbs;
        const shown = mains.includes(activeTab) ? activeTab : (mains[0] ?? 'brightness');
        const tabContent: Record<LightTab, React.ReactNode> = {
            power: powerEl,
            brightness: brightnessEl,
            color: colorEl,
            temperature: temperatureEl,
            effects: effectsEl,
        };
        return (
            <>
                {/* Main control – fills available space */}
                <div className="aura-widget-action flex-1 min-h-0 flex items-stretch justify-center">
                    {tabContent[shown]}
                </div>

                {/* Tab pill */}
                {tbs.length > 1 && (
                    <div className="flex justify-center shrink-0">
                        <div
                            className="aura-ui-zoom inline-flex items-center gap-1 rounded-full p-1"
                            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                        >
                            {tbs.map((t) => {
                                const TabIcon = TAB_META[t].icon;
                                // Power acts as a direct toggle (reflecting on/off) whenever there
                                // is a separate view to keep above; otherwise it is the main view.
                                const isPowerToggle = t === 'power' && views.length > 0;
                                const active = isPowerToggle ? isOn : shown === t;
                                return (
                                    <button
                                        key={t}
                                        onClick={() => (isPowerToggle ? togglePower() : persistTab(t))}
                                        className="nodrag w-8 h-8 rounded-full flex items-center justify-center transition-colors"
                                        style={{
                                            background: active ? (isPowerToggle ? accent : '#1a1a1a') : 'transparent',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                        }}
                                    >
                                        <TabIcon size={16} />
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
            </>
        );
    };

    // Swatch row under the tabbed layouts.
    const paletteEl =
        colorMode !== 'none' && presets.length > 0 ? (
            <div className="flex flex-wrap justify-center gap-2 px-2 shrink-0">
                {presets.slice(0, 8).map((hex, i) => (
                    <button
                        key={i}
                        onClick={() => applyPreset(hex)}
                        className="nodrag rounded-full"
                        style={{
                            width: paletteSwatchPx,
                            height: paletteSwatchPx,
                            background: hex,
                            border: '1px solid color-mix(in srgb, var(--app-border) 60%, transparent)',
                        }}
                        title={hex}
                    />
                ))}
            </div>
        ) : null;

    // ── Custom grid layout — user places elements freely ──────────────────────
    if (layout === 'custom') {
        const tabbed = (lay: string) => (
            <div className="w-full h-full flex flex-col" style={{ gap: 8 }}>
                {renderTabbed(lay)}
            </div>
        );
        return (
            <CustomGridView
                config={config}
                value={stateText}
                rawValue={brightnessVal ?? 0}
                extraComponents={{
                    power: powerEl,
                    brightness: brightnessEl,
                    color: colorEl,
                    temperature: temperatureEl,
                    effects: effectsEl,
                    presets: presetsEl,
                    title: titleEl,
                    status: statusEl,
                    icon: iconEl,
                    // Main control + tab pill of the fixed layouts, and their swatch row (#768).
                    'tabs-all': tabbed('light-all'),
                    'tabs-brightness': tabbed('light-brightness'),
                    'tabs-color': tabbed('light-color'),
                    'tabs-temperature': tabbed('light-temperature'),
                    palette: paletteEl ? <div className="w-full">{paletteEl}</div> : null,
                    'battery-icon': batteryIcon,
                    'reach-icon': reachIcon,
                    'status-badges': statusBadges,
                    ...statusItemCells,
                }}
            />
        );
    }

    // ── Tabbed layouts ─────────────────────────────────────────────────────────
    return (
        <div className="aura-widget-row flex flex-col h-full" style={{ position: 'relative', gap: 8 }}>
            {/* Header */}
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-2 shrink-0">
                        {showIcon && iconEl}
                        <div className="flex-1 min-w-0">{showTitle && titleEl}</div>
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                <HeaderSlotsRow2 />
            </HeaderGroup>

            {/* Status – between title and main control */}
            {showState && <div className="shrink-0">{statusEl}</div>}

            {renderTabbed(layout)}

            {/* Preset palette */}
            {showPalette && paletteEl}

            <StatusBadges config={config} />
        </div>
    );
}
