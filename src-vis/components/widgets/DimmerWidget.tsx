import React, { useMemo, useState, type CSSProperties } from 'react';
import { Power, SunDim } from 'lucide-react';
import { asPinAction } from '../../hooks/widgetPinGate';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useReadBackDatapoint } from '../../hooks/useReadBackDatapoint';
import { useReleaseCommit } from '../../hooks/useReleaseCommit';
import { useIoBroker } from '../../hooks/useIoBroker';
import type { WidgetProps, ConditionOperator } from '../../types';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { getThresholdColor, type ColorThreshold } from '../../utils/colorThresholds';
import { StatusBadges } from './StatusBadges';
import { CheckboxControl } from './CheckboxControl';
import { CustomGridView } from './CustomGridView';
import { useStatusFields } from '../../hooks/useStatusFields';
import { evaluateClause } from '../../utils/conditionEval';
import { controlValueTransform } from '../../utils/valueTransform';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { useT } from '../../i18n';

function parseVal(raw: string | undefined, fallback: boolean): boolean | number | string {
    if (raw === undefined || raw === '') return fallback;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
    return raw;
}

export function DimmerWidget({ config }: WidgetProps) {
    const t = useT();
    const o = config.options ?? {};
    // An optional status DP supplies the shown level; writes still go to the main DP (#828).
    const { value } = useReadBackDatapoint(config.datapoint, o.statusDp);
    const switchDp = (o.switchDp as string | undefined) || '';
    const { value: switchValue } = useDatapoint(switchDp);
    const { setState } = useIoBroker();
    // The widget works in 0…100 %. A dimmer whose datapoint counts 0…255 (or anything else) gets
    // a conversion attached instead of a helper script — read converts, every write converts back
    // (issue #682).
    const tr = controlValueTransform(o);
    const pct = tr.toDisplay(value);
    const level = typeof pct === 'number' ? Math.round(pct) : 0;
    const layout = config.layout ?? 'default';
    const CompactIcon = useMemo(
        () => getWidgetIcon(config.options?.icon as string | undefined, SunDim),
        [config.options?.icon],
    );
    const showTitle = o.showTitle !== false;
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const showValue = o.showValue !== false;
    const showSlider = o.showSlider !== false;
    const showToggle = o.showToggle !== false;
    const showIcon = o.showIcon !== false;
    const sendOnRelease = o.sendOnRelease !== false;
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const barStyle = !!o.barStyle;
    const barSize = (o.barSize as number) ?? 100;
    const controlMode = (o.controlMode as string) ?? 'toggle';
    const isIconMode = controlMode === 'icon';
    // Checkbox instead of the slide toggle (issue #683), as tall as the toggle.
    const isCheckboxMode = controlMode === 'checkbox';
    const onColor = (o.onColor as string) || 'var(--accent-green)';
    const offColor = (o.offColor as string) || 'var(--text-secondary)';
    const OnIconComp = useMemo(() => getWidgetIcon(o.onIcon as string | undefined, Power), [o.onIcon]);
    const OffIconComp = useMemo(() => getWidgetIcon(o.offIcon as string | undefined, Power), [o.offIcon]);
    const controlIconSize = useScaledPx((o.controlIconSize as number) || 28);

    const [dragValue, setDragValue] = useState<number | null>(null);
    const displayLevel = dragValue ?? level;
    const fillRatio = displayLevel / 100;

    const handleSliderChange = (v: number) => {
        if (sendOnRelease) {
            setDragValue(v);
        } else {
            asPinAction('brightness', () => setState(config.datapoint, tr.toRaw(v)));
        }
    };
    const handleSliderRelease = () => {
        if (sendOnRelease && dragValue !== null) {
            asPinAction('brightness', () => setState(config.datapoint, tr.toRaw(dragValue)));
            setDragValue(null);
        }
    };
    // The slider's own mouseup/touchend misses a cancelled or keyboard drag — the
    // dragged level then stayed on screen over every later status update (#935).
    useReleaseCommit(dragValue !== null, handleSliderRelease);

    const getBarValue = (e: React.PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = (e.clientX - rect.left) / rect.width;
        return Math.round(Math.max(0, Math.min(1, ratio)) * 100);
    };
    const onBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        handleSliderChange(getBarValue(e));
    };
    const onBarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!(e.buttons & 1)) return;
        handleSliderChange(getBarValue(e));
    };

    const thresholds = o.colorThresholds as ColorThreshold[] | undefined;
    const thresholdColor = useMemo(() => getThresholdColor(displayLevel, thresholds), [thresholds, displayLevel]);
    const valueColor = thresholdColor ?? 'var(--text-primary)';

    const onValue = o.onValue as string | undefined;
    const offValue = o.offValue as string | undefined;
    const trueWrite = parseVal(onValue, true);
    const falseWrite = parseVal(offValue, false);
    // Pure dimmer (no separate switch DP): 'boolean' mode keeps level>0; 'condition'
    // mode lets the on/off icon switch at a configurable threshold (issue #467).
    const isOn = switchDp
        ? onValue !== undefined && onValue !== ''
            ? String(switchValue) === String(trueWrite)
            : typeof switchValue === 'boolean'
              ? switchValue
              : switchValue === 1 || switchValue === '1' || switchValue === 'true'
        : o.stateMode === 'condition'
          ? evaluateClause(
                {
                    datapoint: config.datapoint,
                    operator: (o.stateOperator as ConditionOperator) ?? '>',
                    value: String(o.stateValue ?? '0'),
                    valueType: 'static',
                },
                displayLevel,
                new Map(),
            )
          : displayLevel > 0;
    const handleToggleNow = () => {
        if (switchDp) {
            setState(switchDp, isOn ? falseWrite : trueWrite);
        } else {
            setState(config.datapoint, tr.toRaw(isOn ? 0 : 100));
        }
    };
    const handleToggle = () => asPinAction('power', handleToggleNow);

    const StateIcon = isOn ? OnIconComp : OffIconComp;
    const stateColor = isOn ? onColor : offColor;
    const iconToggleBtn = (
        <button
            onClick={handleToggle}
            className="aura-widget-action nodrag flex items-center justify-center shrink-0 transition-transform hover:scale-110 focus:outline-none"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
            aria-label={isOn ? t('toggle.onCaps') : t('toggle.offCaps')}
        >
            <StateIcon size={controlIconSize} style={{ color: stateColor }} />
        </button>
    );
    const sliderToggleBtn = (
        <button
            onClick={handleToggle}
            className="aura-widget-action aura-ui-zoom nodrag relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0 focus:outline-none"
            style={{
                background: isOn ? 'var(--switch-bg, var(--accent-green))' : 'var(--switch-off-bg, var(--app-border))',
                border: '1px solid var(--switch-border, transparent)',
            }}
        >
            <span
                className={`absolute top-1/2 -translate-y-1/2 left-0.5 w-5 h-5 rounded-full shadow transition-transform duration-200 ${isOn ? 'translate-x-5' : 'translate-x-0'}`}
                style={{ background: 'var(--switch-thumb-color, #fff)' }}
            />
        </button>
    );
    const checkboxToggleBtn = (
        <CheckboxControl
            onClick={handleToggle}
            checked={isOn}
            size={24}
            color={(o.onColor as string) || undefined}
            className="aura-widget-action nodrag"
            aria-label={isOn ? t('toggle.onCaps') : t('toggle.offCaps')}
        />
    );
    const toggleBtn = showToggle && (isIconMode ? iconToggleBtn : isCheckboxMode ? checkboxToggleBtn : sliderToggleBtn);

    const slider = (
        <input
            type="range"
            min={0}
            max={100}
            value={displayLevel}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            onMouseUp={handleSliderRelease}
            onTouchEnd={handleSliderRelease}
            style={{ '--slider-thumb-color': 'var(--light-on, var(--accent-yellow))' } as CSSProperties}
            className="aura-widget-action nodrag w-full h-2 rounded-lg appearance-none cursor-pointer"
        />
    );

    // Thin slider of the compact layout.
    const thinSlider = (
        <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={displayLevel}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            onMouseUp={handleSliderRelease}
            onTouchEnd={handleSliderRelease}
            style={{ '--slider-thumb-color': 'var(--light-on, var(--accent-yellow))' } as CSSProperties}
            className="aura-widget-action nodrag w-full h-1.5 rounded-full appearance-none cursor-pointer"
        />
    );

    // Lamp dot of the default layout when the control is switched off.
    const stateDot = (
        <div
            className="w-3 h-3 rounded-full transition-all"
            style={{
                background: isOn ? 'var(--light-on, var(--accent-yellow))' : 'var(--app-border)',
                boxShadow: isOn ? '0 0 6px var(--light-on, var(--accent-yellow))' : 'none',
            }}
        />
    );

    const barTrack = (
        <div
            className="aura-widget-action nodrag relative rounded-2xl overflow-hidden cursor-pointer select-none"
            style={{
                width: '100%',
                height: `${barSize}%`,
                background: 'color-mix(in srgb, var(--light-on, var(--accent-yellow)) 20%, var(--app-bg))',
                // Without touch-action the browser takes a finger drag as page scroll and cancels the pointer.
                touchAction: 'pan-y',
            }}
            onPointerDown={onBarPointerDown}
            onPointerMove={onBarPointerMove}
            onPointerUp={handleSliderRelease}
            onPointerCancel={handleSliderRelease}
        >
            <div
                className="absolute top-0 left-0 bottom-0 rounded-r-2xl"
                style={{ width: `${fillRatio * 100}%`, background: 'var(--light-on, var(--accent-yellow))' }}
            />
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
        </div>
    );

    const { battery, reach, batteryIcon, reachIcon, statusBadges, statusItemCells } = useStatusFields(config);

    if (layout === 'custom')
        return (
            <CustomGridView
                config={config}
                value={`${level}`}
                rawValue={level}
                cssVars={{
                    // Colours of the fixed layouts, for grids built from them (#768).
                    '--aura-state-color': isOn ? 'var(--light-on, var(--accent-yellow))' : 'var(--text-secondary)',
                    '--aura-value-color': valueColor,
                    '--aura-threshold-color': thresholdColor ?? undefined,
                }}
                extraFields={{
                    level: `${displayLevel}%`,
                    status: level === 0 ? t('common.off') : level === 100 ? t('dimmer.full') : `${level}%`,
                    on: isOn ? t('dimmer.on') : t('common.off'),
                    battery,
                    reach,
                }}
                extraComponents={{
                    icon: showIcon ? (
                        <CompactIcon
                            className="aura-widget-icon"
                            size={iconSize}
                            style={{
                                '--aura-icon-color': isOn
                                    ? 'var(--light-on, var(--accent-yellow))'
                                    : 'var(--text-secondary)',
                                flexShrink: 0,
                            }}
                        />
                    ) : null,
                    'battery-icon': batteryIcon,
                    'reach-icon': reachIcon,
                    'status-badges': statusBadges,
                    ...statusItemCells,
                    slider: barStyle ? (
                        barTrack
                    ) : (
                        <input
                            type="range"
                            min={0}
                            max={100}
                            step={1}
                            value={displayLevel}
                            onChange={(e) => handleSliderChange(Number(e.target.value))}
                            onMouseUp={handleSliderRelease}
                            onTouchEnd={handleSliderRelease}
                            style={{ width: '100%' }}
                            className="aura-widget-action nodrag h-1.5 rounded-full appearance-none cursor-pointer"
                        />
                    ),
                    toggle: isIconMode ? iconToggleBtn : sliderToggleBtn,
                    // The pieces as the fixed layouts draw them (#768).
                    control: isIconMode ? iconToggleBtn : isCheckboxMode ? checkboxToggleBtn : sliderToggleBtn,
                    'state-dot': stateDot,
                    'level-slider': barStyle ? (
                        <div style={{ height: 40, maxHeight: '100%', width: '100%' }}>{barTrack}</div>
                    ) : (
                        slider
                    ),
                    'level-slider-sm': barStyle ? (
                        <div style={{ height: 40, maxHeight: '100%', width: '100%' }}>{barTrack}</div>
                    ) : (
                        thinSlider
                    ),
                }}
            />
        );

    // --- COMPACT ---
    if (layout === 'compact') {
        return (
            <div
                className="aura-widget-row flex flex-col justify-center h-full gap-1.5"
                style={{ position: 'relative' }}
            >
                <div className="flex items-center gap-2">
                    {showIcon && (
                        <CompactIcon
                            className="aura-widget-icon"
                            size={iconSize}
                            style={{
                                '--aura-icon-color': isOn
                                    ? 'var(--light-on, var(--accent-yellow))'
                                    : 'var(--text-secondary)',
                                flexShrink: 0,
                            }}
                        />
                    )}
                    {showTitle && (
                        <span
                            className="aura-widget-title flex-1 text-sm truncate min-w-0"
                            style={{
                                '--aura-title-color': 'var(--text-secondary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title}
                        </span>
                    )}
                    {!showTitle && <span className="flex-1" />}
                    {showValue && (
                        <span className="aura-widget-value text-xl font-bold shrink-0" style={{ color: valueColor }}>
                            {displayLevel}%
                        </span>
                    )}
                    {toggleBtn}
                </div>
                {showSlider &&
                    (barStyle ? (
                        <div style={{ height: 40, width: '100%' }}>{barTrack}</div>
                    ) : (
                        <div className="ml-6 flex">{thinSlider}</div>
                    ))}
                <StatusBadges config={config} />
            </div>
        );
    }

    // --- MINIMAL: Nur Slider + Prozentzahl ---
    if (layout === 'minimal') {
        return (
            <div
                className="aura-widget-row flex flex-col items-center justify-center h-full gap-3"
                style={{ position: 'relative' }}
            >
                {showValue && (
                    <span
                        className="aura-widget-value text-xl font-bold"
                        style={{
                            color:
                                thresholdColor ??
                                (isOn ? 'var(--light-on, var(--accent-yellow))' : 'var(--text-secondary)'),
                        }}
                    >
                        {displayLevel}%
                    </span>
                )}
                {showSlider && (barStyle ? <div style={{ height: 40, width: '100%' }}>{barTrack}</div> : slider)}
                {toggleBtn}
                <StatusBadges config={config} />
            </div>
        );
    }

    // --- DEFAULT ---
    return (
        <div className="aura-widget-row flex flex-col h-full justify-between" style={{ position: 'relative' }}>
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-2">
                        {showIcon && (
                            <CompactIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{
                                    '--aura-icon-color': isOn
                                        ? 'var(--light-on, var(--accent-yellow))'
                                        : 'var(--text-secondary)',
                                }}
                            />
                        )}
                        {showTitle && (
                            <p
                                className="aura-widget-title text-xs truncate"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    flex: '1',
                                    minWidth: 0,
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
            <div className="space-y-2">
                {showValue && (
                    <div className="flex justify-between items-center">
                        <span className="aura-widget-value text-xl font-bold" style={{ color: valueColor }}>
                            {displayLevel}%
                        </span>
                        {showToggle ? toggleBtn : stateDot}
                    </div>
                )}
                {!showValue && toggleBtn && <div className="flex justify-end">{toggleBtn}</div>}
                {showSlider && (barStyle ? <div style={{ height: 40, width: '100%' }}>{barTrack}</div> : slider)}
            </div>
            <StatusBadges config={config} />
        </div>
    );
}
