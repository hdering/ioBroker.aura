import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { useDatapoint } from '../../hooks/useDatapoint';
import type { WidgetProps } from '../../types';
import { contentPositionClass } from '../../utils/widgetUtils';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { valueHidden, valueTextOverride } from '../../utils/conditionSet';
import { StatusBadges } from './StatusBadges';
import { CustomGridView } from './CustomGridView';
import { useStatusFields } from '../../hooks/useStatusFields';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { t, useT } from '../../i18n';

// Preset configurations per sensor sub-type. The labels are getters, so they follow
// the frontend language at the time they are read, not at import.
export const BINARY_SENSOR_PRESETS: Record<
    string,
    {
        labelOn: string;
        labelOff: string;
        colorOn: string;
        colorOff: string;
    }
> = {
    motion: {
        get labelOn() {
            return t('binarySensor.motion.on');
        },
        get labelOff() {
            return t('binarySensor.calm');
        },
        colorOn: '#f59e0b',
        colorOff: 'var(--accent-green)',
    },
    smoke: {
        get labelOn() {
            return t('binarySensor.smoke.on');
        },
        get labelOff() {
            return t('common.ok');
        },
        colorOn: 'var(--accent-red, #ef4444)',
        colorOff: 'var(--accent-green)',
    },
    doorbell: {
        get labelOn() {
            return t('binarySensor.doorbell.on');
        },
        get labelOff() {
            return t('binarySensor.calm');
        },
        colorOn: '#f59e0b',
        colorOff: 'var(--text-secondary)',
    },
    vibration: {
        get labelOn() {
            return t('binarySensor.vibration.on');
        },
        get labelOff() {
            return t('binarySensor.calm');
        },
        colorOn: '#f59e0b',
        colorOff: 'var(--accent-green)',
    },
    flood: {
        get labelOn() {
            return t('binarySensor.flood.on');
        },
        get labelOff() {
            return t('binarySensor.flood.off');
        },
        colorOn: 'var(--accent-red, #ef4444)',
        colorOff: 'var(--accent-green)',
    },
    lowbat: {
        get labelOn() {
            return t('binarySensor.lowbat.on');
        },
        get labelOff() {
            return t('common.ok');
        },
        colorOn: 'var(--accent-red, #ef4444)',
        colorOff: 'var(--accent-green)',
    },
    generic: {
        get labelOn() {
            return t('statusItems.active');
        },
        get labelOff() {
            return t('statusItems.inactive');
        },
        colorOn: 'var(--accent-green)',
        colorOff: 'var(--text-secondary)',
    },
};

export function BinarySensorWidget({ config }: WidgetProps) {
    // Re-renders on a language switch, so the preset labels below are read anew.
    const tr = useT();
    const opts = config.options ?? {};
    const { value } = useDatapoint(config.datapoint);

    const isActive = Boolean(value);
    const layout = config.layout ?? 'default';

    const preset = BINARY_SENSOR_PRESETS[(opts.sensorType as string) ?? 'generic'];
    const labelOn = (opts.labelOn as string) || preset.labelOn;
    const labelOff = (opts.labelOff as string) || preset.labelOff;
    const colorOn = (opts.colorOn as string) || preset.colorOn;
    const colorOff = (opts.colorOff as string) || preset.colorOff;

    // A condition rule may replace the state text ("Anzeige überschreiben").
    const label = valueHidden(config) ? '' : (valueTextOverride(config) ?? (isActive ? labelOn : labelOff));
    const color = isActive ? colorOn : colorOff;
    // Keep the icon component reference stable across active/inactive toggles.
    // A custom Iconify icon is cached by iconId+fallback, so flipping the
    // fallback (ShieldAlert/CheckCircle2) with isActive would remount the
    // wrapper on every state change → brief reload → title shift. With a custom
    // icon we therefore pin one fallback; without one the static Lucide icon
    // swaps instantly and can still reflect the state.
    const Icon = opts.icon ? getWidgetIcon(opts.icon as string, ShieldAlert) : isActive ? ShieldAlert : CheckCircle2;
    const showTitle = opts.showTitle !== false;
    const showIcon = opts.showIcon !== false;
    const titleAlign = (opts.titleAlign as string) ?? 'left';
    const showLabel = opts.showLabel !== false;
    const iconSize = useScaledPx((opts.iconSize as number) || 20);

    const { battery, reach, batteryIcon, reachIcon, statusBadges, statusItemCells } = useStatusFields(config);

    if (layout === 'custom')
        return (
            <CustomGridView
                config={config}
                value={isActive ? labelOn : labelOff}
                cssVars={{
                    '--aura-state-color': color,
                    // Card face (#768) — the same colours the card layout paints.
                    '--aura-card-bg': isActive
                        ? `linear-gradient(135deg, ${colorOn}, color-mix(in srgb, ${colorOn} 60%, black))`
                        : 'var(--app-bg)',
                    '--aura-card-border': color,
                    '--aura-card-icon': isActive ? '#fff' : color,
                    '--aura-card-title': isActive ? '#fff' : 'var(--text-primary)',
                    '--aura-card-label': `color-mix(in srgb, ${isActive ? '#fff' : color} 80%, transparent)`,
                }}
                extraFields={{
                    label: isActive ? labelOn : labelOff,
                    labelOn: labelOn,
                    labelOff: labelOff,
                    active: isActive ? tr('common.yes') : tr('common.no'),
                    battery,
                    reach,
                }}
                extraComponents={{
                    icon: (
                        <Icon
                            className="aura-widget-icon"
                            size={iconSize}
                            style={{ '--aura-icon-color': `var(--aura-cell-color, ${color})`, flexShrink: 0 }}
                        />
                    ),
                    'battery-icon': batteryIcon,
                    'reach-icon': reachIcon,
                    'status-badges': statusBadges,
                    ...statusItemCells,
                }}
            />
        );

    // ── CARD ─────────────────────────────────────────────────────────────────
    if (layout === 'card') {
        return (
            <div
                className="aura-widget-row w-full h-full flex flex-col items-center justify-center gap-2 rounded-widget"
                style={{
                    position: 'relative',
                    background: isActive
                        ? `linear-gradient(135deg, ${colorOn}, color-mix(in srgb, ${colorOn} 60%, black))`
                        : 'var(--app-bg)',
                    border: `2px solid ${color}`,
                }}
            >
                {showIcon && (
                    <Icon
                        className="aura-widget-icon"
                        size={iconSize}
                        // A flex-col child: without this a short card squeezes the
                        // icon flat instead of the card showing it needs more rows.
                        style={{ '--aura-icon-color': isActive ? '#fff' : color, flexShrink: 0 }}
                    />
                )}
                <div className="text-center">
                    {showTitle && (
                        <p
                            className="aura-widget-title font-bold text-sm"
                            style={{
                                '--aura-title-color': isActive ? '#fff' : 'var(--text-primary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title}
                        </p>
                    )}
                    {showLabel && (
                        <p
                            className="aura-widget-value text-xs opacity-80"
                            style={{ color: isActive ? '#fff' : color }}
                        >
                            {label}
                        </p>
                    )}
                </div>
                <StatusBadges config={config} />
            </div>
        );
    }

    // ── COMPACT ──────────────────────────────────────────────────────────────
    if (layout === 'compact') {
        return (
            <div className="aura-widget-row flex items-center gap-2 h-full" style={{ position: 'relative' }}>
                {showIcon && (
                    <Icon
                        className="aura-widget-icon"
                        size={iconSize}
                        style={{ '--aura-icon-color': color, flexShrink: 0 }}
                    />
                )}
                {showTitle && (
                    <span
                        className="aura-widget-title flex-1 text-sm truncate"
                        style={{
                            '--aura-title-color': 'var(--text-secondary)',
                            textAlign: titleAlign as React.CSSProperties['textAlign'],
                        }}
                    >
                        {config.title}
                    </span>
                )}
                {!showTitle && <span className="flex-1" />}
                {showLabel && (
                    <span
                        className="aura-widget-value text-xs font-semibold px-2 py-0.5 rounded-full shrink-0"
                        style={{ background: `${color}22`, color, border: `1px solid ${color}55` }}
                    >
                        {label}
                    </span>
                )}
                <StatusBadges config={config} />
            </div>
        );
    }

    // ── MINIMAL ──────────────────────────────────────────────────────────────
    if (layout === 'minimal') {
        return (
            <div
                className="aura-widget-row flex flex-col items-center justify-center h-full gap-1"
                style={{ position: 'relative' }}
            >
                {showIcon && (
                    <Icon
                        className="aura-widget-icon"
                        size={iconSize}
                        style={{ '--aura-icon-color': color, flexShrink: 0 }}
                    />
                )}
                {showLabel && (
                    <span className="aura-widget-value text-xl font-bold" style={{ color }}>
                        {label}
                    </span>
                )}
                {showTitle && (
                    <span
                        className="aura-widget-title text-xs"
                        style={{
                            '--aura-title-color': 'var(--text-secondary)',
                            textAlign: titleAlign as React.CSSProperties['textAlign'],
                        }}
                    >
                        {config.title}
                    </span>
                )}
                <StatusBadges config={config} />
            </div>
        );
    }

    // ── DEFAULT ───────────────────────────────────────────────────────────────
    const posClass = contentPositionClass(opts.contentPosition as string | undefined);

    return (
        <div className={`aura-widget-row flex flex-col h-full gap-2 ${posClass}`} style={{ position: 'relative' }}>
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-2">
                        {showIcon && (
                            <Icon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': color, flexShrink: 0 }}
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
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                <HeaderSlotsRow2 />
            </HeaderGroup>
            {showLabel && (
                <span className="aura-widget-value text-base font-semibold" style={{ color }}>
                    {label}
                </span>
            )}
            <StatusBadges config={config} />
        </div>
    );
}
