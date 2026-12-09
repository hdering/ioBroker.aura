import { CircleDot } from 'lucide-react';
import { useDatapoint } from '../../hooks/useDatapoint';
import { evaluateClause } from '../../utils/conditionEval';
import type { WidgetProps, ConditionOperator } from '../../types';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { resolveImageSource } from '../../utils/assetUrl';
import { valueHidden, valueTextOverride } from '../../utils/conditionSet';
import { contentPositionClass } from '../../utils/widgetUtils';
import { StatusBadges } from './StatusBadges';
import { CustomGridView } from './CustomGridView';
import { useStatusFields } from '../../hooks/useStatusFields';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { useT } from '../../i18n';

// ── Types ─────────────────────────────────────────────────────────────────────

type StateCfg = {
    type: 'icon' | 'base64';
    icon?: string;
    color: string;
    base64?: string;
    label: string;
};

// ── State display (icon or base64 image) ──────────────────────────────────────

function StateDisplay({ cfg, size, className }: { cfg: StateCfg; size: number; className?: string }) {
    if (cfg.type === 'base64' && cfg.base64) {
        return (
            <img
                src={resolveImageSource(cfg.base64)}
                className={className}
                style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0 }}
                alt=""
            />
        );
    }
    const Icon = getWidgetIcon(cfg.icon, CircleDot);
    return <Icon className={className} size={size} style={{ '--aura-icon-color': cfg.color, flexShrink: 0 }} />;
}

// ── Widget ────────────────────────────────────────────────────────────────────

export function StateImageWidget({ config }: WidgetProps) {
    const t = useT();
    const opts = config.options ?? {};
    const { value } = useDatapoint(config.datapoint);
    // Active-state detection: 'boolean' mode (default) keeps the historical
    // Boolean(value) coercion; 'condition' mode reuses the shared operator engine
    // (==, !=, >, >=, <, <=) so numeric datapoints (e.g. a dimmer 0=off / >0=on)
    // and thresholds can drive the icon. See issue #467.
    const stateMode = (opts.stateMode as 'boolean' | 'condition') ?? 'boolean';
    const isActive =
        stateMode === 'condition'
            ? evaluateClause(
                  {
                      datapoint: config.datapoint,
                      operator: (opts.stateOperator as ConditionOperator) ?? '>',
                      value: String(opts.stateValue ?? '0'),
                      valueType: 'static',
                  },
                  value,
                  new Map(),
              )
            : Boolean(value);
    const layout = config.layout ?? 'default';

    const showTitle = opts.showTitle !== false;
    const showIcon = opts.showIcon !== false;
    const titleAlign = (opts.titleAlign as string) ?? 'left';
    const showLabel = opts.showLabel !== false;
    const iconSize = useScaledPx((opts.iconSize as number) || 48);

    const trueCfg: StateCfg = {
        type: (opts.trueType as 'icon' | 'base64') ?? 'icon',
        icon: opts.trueIcon as string | undefined,
        color: (opts.trueColor as string) || '#22c55e',
        base64: opts.trueBase64 as string | undefined,
        label: (opts.trueLabel as string) || t('stateImage.open'),
    };
    const falseCfg: StateCfg = {
        type: (opts.falseType as 'icon' | 'base64') ?? 'icon',
        icon: opts.falseIcon as string | undefined,
        color: (opts.falseColor as string) || '#6b7280',
        base64: opts.falseBase64 as string | undefined,
        label: (opts.falseLabel as string) || t('stateImage.closed'),
    };

    const cfg = isActive ? trueCfg : falseCfg;
    // A condition rule may replace the state text ("Anzeige überschreiben").
    const stateLabel = valueHidden(config) ? '' : (valueTextOverride(config) ?? cfg.label);

    const { battery, reach, batteryIcon, reachIcon, statusBadges, statusItemCells } = useStatusFields(config);

    if (layout === 'custom')
        return (
            <CustomGridView
                config={config}
                value={stateLabel}
                cssVars={{ '--aura-state-color': cfg.color, '--aura-card-border': cfg.color }}
                extraFields={{
                    label: stateLabel,
                    battery,
                    reach,
                }}
                extraComponents={{
                    icon: <StateDisplay cfg={cfg} size={iconSize} className="aura-widget-icon" />,
                    'battery-icon': batteryIcon,
                    'reach-icon': reachIcon,
                    'status-badges': statusBadges,
                    ...statusItemCells,
                }}
            />
        );

    // ── CARD ──────────────────────────────────────────────────────────────────
    if (layout === 'card') {
        return (
            <div
                className="aura-widget-row w-full h-full flex flex-col items-center justify-center gap-2 rounded-widget"
                style={{ position: 'relative', background: 'var(--app-bg)', border: `2px solid ${cfg.color}` }}
            >
                {showIcon && <StateDisplay cfg={cfg} size={iconSize} className="aura-widget-icon" />}
                <div className="text-center">
                    {showTitle && (
                        <p
                            className="aura-widget-title font-bold text-sm"
                            style={{
                                '--aura-title-color': 'var(--text-primary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title}
                        </p>
                    )}
                    {showLabel && (
                        <p className="aura-widget-value text-xs" style={{ color: cfg.color }}>
                            {stateLabel}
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
                {showIcon && <StateDisplay cfg={cfg} size={iconSize} className="aura-widget-icon" />}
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
                        style={{ background: `${cfg.color}22`, color: cfg.color, border: `1px solid ${cfg.color}55` }}
                    >
                        {stateLabel}
                    </span>
                )}
                <StatusBadges config={config} />
            </div>
        );
    }

    // ── MINIMAL ───────────────────────────────────────────────────────────────
    if (layout === 'minimal') {
        return (
            <div
                className="aura-widget-row flex flex-col items-center justify-center h-full gap-1"
                style={{ position: 'relative' }}
            >
                {showIcon && <StateDisplay cfg={cfg} size={iconSize} className="aura-widget-icon" />}
                {showLabel && (
                    <span className="aura-widget-value text-xl font-bold" style={{ color: cfg.color }}>
                        {stateLabel}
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
                        {showIcon && <StateDisplay cfg={cfg} size={iconSize} className="aura-widget-icon" />}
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
                <span className="aura-widget-value text-base font-semibold" style={{ color: cfg.color }}>
                    {stateLabel}
                </span>
            )}
            <StatusBadges config={config} />
        </div>
    );
}
