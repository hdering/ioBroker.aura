import { useState, type CSSProperties } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useReadBackDatapoint } from '../../hooks/useReadBackDatapoint';
import { useIoBroker } from '../../hooks/useIoBroker';
import type { WidgetProps, CustomGrid } from '../../types';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { CustomGridView } from './CustomGridView';
import { SliderScale } from './SliderScale';
import { StatusBadges } from './StatusBadges';
import { useStatusFields } from '../../hooks/useStatusFields';
import { controlValueTransform } from '../../utils/valueTransform';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';

type SliderAction = {
    id: string;
    icon: string;
    label?: string;
    dp: string;
    value?: string | number | boolean;
};

export const DEFAULT_SLIDER_GRID: CustomGrid = [
    { type: 'title', fontSize: 14, bold: true, align: 'left', valign: 'top' },
    { type: 'empty' },
    { type: 'field', fieldKey: 'value', align: 'right', valign: 'top' },
    { type: 'component', componentKey: 'slider', align: 'center', valign: 'middle' },
    { type: 'empty' },
    { type: 'empty' },
    { type: 'component', componentKey: 'actions', align: 'left', valign: 'bottom' },
    { type: 'empty' },
    { type: 'component', componentKey: 'status-badges', align: 'right', valign: 'bottom' },
];

export function SliderWidget({ config }: WidgetProps) {
    const o = config.options ?? {};
    const layout = config.layout ?? 'default';
    const { setState } = useIoBroker();

    const min = (o.min as number) ?? 0;
    const max = (o.max as number) ?? 100;
    const step = (o.step as number) ?? 1;
    const isVertical = (o.orientation as string) === 'vertical';
    const sliderColor = (o.color as string) || 'var(--slider-fill, var(--accent))';
    const commitOnRelease = !!o.commitOnRelease;
    const readOnly = !!o.readOnly;
    const unit = (o.unit as string) ?? '';
    const showTitle = o.showTitle !== false;
    const showValue = o.showValue !== false;
    const showUnit = o.showUnit !== false;
    const showScale = !!o.showScale;
    const scaleLabelEvery = (o.scaleLabelEvery as number) || undefined;
    const scaleTicks = o.scaleTicks !== false;
    // The scale already ends on min and max — printing them beside the track as
    // well would only say the same thing twice.
    const showMinMax = !!o.showMinMax && !showScale;
    const showIcon = o.showIcon !== false;
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const actions = (o.actions as SliderAction[] | undefined) ?? [];
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const WidgetIcon = getWidgetIcon(o.icon as string | undefined, SlidersHorizontal);
    const barStyle = !!o.barStyle;
    const barSize = (o.barSize as number) ?? 100;
    // Track thickness of the native control (the editor offers it whenever the bar
    // style is off); the bar style sizes itself through barSize instead.
    const thickness = (o.sliderThickness as number) || 6;

    // Everything above — min, max, step, unit, the scale labels — is configured in the unit the
    // user wants to work in. Only the two ends of the pipe convert, so a datapoint in seconds can
    // be driven in minutes without a helper script (issue #682).
    const tr = controlValueTransform(o);
    // An optional status DP supplies the shown position; dragging still writes the main DP (#828).
    const { value: dpVal } = useReadBackDatapoint(config.datapoint, o.statusDp);
    const rawVal = tr.toDisplay(dpVal);
    const numericVal = typeof rawVal === 'number' ? rawVal : Number.isFinite(Number(rawVal)) ? Number(rawVal) : min;

    const [pending, setPending] = useState<number | null>(null);
    const displayVal = pending ?? numericVal;
    const fillRatio = Math.max(0, Math.min(1, (displayVal - min) / (max - min)));

    const writeStepped = (v: number) => {
        const stepped = Math.round(v / step) * step;
        const clamped = Math.max(min, Math.min(max, stepped));
        setState(config.datapoint, tr.toRaw(clamped));
    };

    const onSliderChange = (v: number) => {
        if (commitOnRelease) setPending(v);
        else writeStepped(v);
    };

    const onSliderRelease = () => {
        if (commitOnRelease && pending != null) {
            writeStepped(pending);
            setPending(null);
        }
    };

    const triggerAction = (a: SliderAction) => {
        if (!a.dp) return;
        setState(a.dp, a.value !== undefined ? a.value : true);
    };

    const { battery, reach, batteryIcon, reachIcon, statusBadges, statusItemCells } = useStatusFields(config);

    // ── Bar-style pointer handling ──────────────────────────────────────────────
    const getBarValue = (e: React.PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = isVertical ? 1 - (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width;
        return min + Math.max(0, Math.min(1, ratio)) * (max - min);
    };

    const onBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        onSliderChange(getBarValue(e));
    };

    const onBarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!(e.buttons & 1)) return;
        onSliderChange(getBarValue(e));
    };

    // ── Elements ────────────────────────────────────────────────────────────────
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const vertAttrs: any = isVertical ? { orient: 'vertical' } : {};

    const sliderEl = (
        <input
            {...vertAttrs}
            type="range"
            min={min}
            max={max}
            step={step}
            value={displayVal}
            disabled={readOnly}
            onChange={readOnly ? undefined : (e) => onSliderChange(Number(e.target.value))}
            onMouseUp={readOnly ? undefined : onSliderRelease}
            onTouchEnd={readOnly ? undefined : onSliderRelease}
            onKeyUp={readOnly ? undefined : onSliderRelease}
            style={
                {
                    '--slider-thumb-color': sliderColor,
                    ...(isVertical
                        ? {
                              writingMode: 'vertical-lr' as React.CSSProperties['writingMode'],
                              direction: 'rtl',
                              height: '100%',
                              width: thickness,
                          }
                        : { width: '100%', height: thickness }),
                    ...(readOnly ? { opacity: 1, cursor: 'default' } : {}),
                } as unknown as CSSProperties
            }
            className={`aura-widget-action nodrag rounded-full appearance-none${readOnly ? '' : ' cursor-pointer'}`}
        />
    );

    const barTrack = (
        <div
            className={`aura-widget-action nodrag relative rounded-2xl overflow-hidden select-none${readOnly ? '' : ' cursor-pointer'}`}
            style={{
                width: isVertical ? `${barSize}%` : '100%',
                height: isVertical ? '100%' : `${barSize}%`,
                background: `color-mix(in srgb, ${sliderColor} 20%, var(--app-bg))`,
                // Without touch-action the browser takes a finger drag as page scroll and cancels the pointer.
                touchAction: readOnly ? undefined : isVertical ? 'pan-x' : 'pan-y',
            }}
            onPointerDown={readOnly ? undefined : onBarPointerDown}
            onPointerMove={readOnly ? undefined : onBarPointerMove}
            onPointerUp={readOnly ? undefined : onSliderRelease}
            onPointerCancel={readOnly ? undefined : onSliderRelease}
        >
            {/* Fill */}
            {isVertical ? (
                <div
                    className="absolute bottom-0 left-0 right-0 rounded-t-2xl"
                    style={{ height: `${fillRatio * 100}%`, background: sliderColor }}
                />
            ) : (
                <div
                    className="absolute top-0 left-0 bottom-0 rounded-r-2xl"
                    style={{ width: `${fillRatio * 100}%`, background: sliderColor }}
                />
            )}
            {/* Handle line */}
            {readOnly ? null : isVertical ? (
                <div
                    className="absolute pointer-events-none rounded-full"
                    style={{
                        top: `${(1 - fillRatio) * 100}%`,
                        transform: 'translateY(6px)',
                        left: '20%',
                        right: '20%',
                        height: '3px',
                        background: 'rgba(255,255,255,0.85)',
                    }}
                />
            ) : (
                <div
                    className="absolute pointer-events-none rounded-full"
                    style={{
                        left: `${fillRatio * 100}%`,
                        transform: 'translateX(-9px)',
                        top: '20%',
                        bottom: '20%',
                        width: '3px',
                        background: 'rgba(255,255,255,0.85)',
                    }}
                />
            )}
        </div>
    );

    const actionsEl =
        actions.length > 0 ? (
            <div className="aura-widget-action nodrag flex items-center gap-1 flex-wrap">
                {actions.map((a) => {
                    const Icon = getWidgetIcon(a.icon, SlidersHorizontal);
                    return (
                        <button
                            key={a.id}
                            type="button"
                            onClick={() => triggerAction(a)}
                            title={a.label ?? a.icon}
                            className="nodrag aura-ui-zoom p-1.5 rounded-full hover:opacity-80 transition-opacity"
                            style={{
                                background: 'var(--app-bg)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--app-border)',
                            }}
                        >
                            <Icon size={14} />
                        </button>
                    );
                })}
            </div>
        ) : null;

    const valueStr = `${displayVal}${showUnit && unit ? unit : ''}`;

    // The scale shares the track's inset: the native control keeps half a thumb
    // (16 px in index.css) free at both ends, the bar look runs edge to edge.
    const scaleEl = showScale ? (
        <SliderScale
            min={min}
            max={max}
            step={step}
            labelEvery={scaleLabelEvery}
            ticks={scaleTicks}
            vertical={isVertical}
            inset={barStyle ? 0 : 8}
        />
    ) : null;

    // Control plus scale as one block. The track keeps a definite height from the
    // flex row above it, so a bar's percentage height still has something to
    // resolve against once the scale sits underneath.
    const controlBlock = scaleEl ? (
        isVertical ? (
            <div className="w-full h-full flex items-stretch justify-center gap-1">
                <div className="flex-1 min-w-0 flex items-center justify-center">{barStyle ? barTrack : sliderEl}</div>
                {scaleEl}
            </div>
        ) : (
            <div className="w-full h-full flex flex-col min-w-0">
                <div className="flex-1 min-h-0 flex items-center">{barStyle ? barTrack : sliderEl}</div>
                {scaleEl}
            </div>
        )
    ) : null;

    // The horizontal layout's control line: [min] [slider] [max].
    const sliderLine = (
        <div className="flex-1 flex items-center gap-2 min-h-0 w-full h-full">
            {showMinMax && (
                <span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>
                    {min}
                </span>
            )}
            {controlBlock ? (
                <div className="flex-1 self-stretch min-w-0">{controlBlock}</div>
            ) : barStyle ? (
                <div className="flex-1 self-stretch flex items-center">{barTrack}</div>
            ) : (
                <div className="flex-1">{sliderEl}</div>
            )}
            {showMinMax && (
                <span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>
                    {max}
                </span>
            )}
        </div>
    );

    if (layout === 'custom') {
        const customGrid = (o.customGrid as CustomGrid | undefined) ?? DEFAULT_SLIDER_GRID;
        return (
            <CustomGridView
                config={{ ...config, options: { ...o, customGrid } }}
                value={valueStr}
                rawValue={displayVal}
                extraFields={{ value: String(displayVal), unit, min: String(min), max: String(max), battery, reach }}
                extraComponents={{
                    slider: controlBlock ?? (barStyle ? barTrack : sliderEl),
                    // The pieces of the fixed layout (#768).
                    'slider-line': sliderLine,
                    icon: showIcon ? (
                        <WidgetIcon
                            className="aura-widget-icon"
                            size={iconSize}
                            style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                        />
                    ) : null,
                    actions: actionsEl,
                    'battery-icon': batteryIcon,
                    'reach-icon': reachIcon,
                    'status-badges': statusBadges,
                    ...statusItemCells,
                }}
            />
        );
    }

    if (isVertical) {
        return (
            <div className="aura-widget-row flex flex-col h-full items-center gap-1" style={{ position: 'relative' }}>
                {showValue && (
                    <p
                        className="aura-widget-value text-xl font-bold shrink-0"
                        style={{ color: 'var(--text-primary)' }}
                    >
                        {valueStr}
                    </p>
                )}
                {showMinMax && (
                    <span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {max}
                    </span>
                )}
                {controlBlock ? (
                    <div className="flex-1 min-h-0 w-full flex">{controlBlock}</div>
                ) : (
                    <div className={`flex-1 flex items-center justify-center min-h-0${barStyle ? ' w-full' : ''}`}>
                        {barStyle ? barTrack : sliderEl}
                    </div>
                )}
                {showMinMax && (
                    <span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {min}
                    </span>
                )}
                {actionsEl}
                <StatusBadges config={config} />
            </div>
        );
    }

    return (
        <div className="aura-widget-row flex flex-col h-full gap-2" style={{ position: 'relative' }}>
            <HeaderGroup>
                {(showTitle || showIcon || showValue) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                            {showIcon && (
                                <WidgetIcon
                                    className="aura-widget-icon"
                                    size={iconSize}
                                    style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                                />
                            )}
                            {showTitle && (
                                <p
                                    className="aura-widget-title text-xs truncate flex-1 min-w-0"
                                    style={{
                                        '--aura-title-color': 'var(--text-secondary)',
                                        textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    }}
                                >
                                    {config.title}
                                </p>
                            )}
                        </div>
                        {showValue && (
                            <p
                                className="aura-widget-value text-xl font-bold shrink-0"
                                style={{ color: 'var(--text-primary)' }}
                            >
                                {valueStr}
                            </p>
                        )}
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                <HeaderSlotsRow2 />
            </HeaderGroup>
            {sliderLine}
            {actionsEl}
            <StatusBadges config={config} />
        </div>
    );
}
