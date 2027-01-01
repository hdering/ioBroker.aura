import { useMemo } from 'react';
import { Activity, AlertTriangle, TrendingUp, Hash } from 'lucide-react';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useT } from '../../i18n';
import type { WidgetProps } from '../../types';
import { contentPositionClass, titlePositionStyle } from '../../utils/widgetUtils';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { getThresholdColor, type ColorThreshold } from '../../utils/colorThresholds';
import { CustomGridView } from './CustomGridView';
import { StatusBadges } from './StatusBadges';
import { useStatusFields } from '../../hooks/useStatusFields';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { formatNum, type NumberFormat } from '../../utils/formatValue';
import { applyValueTransform, autoScaleUnit, autoUnitDecimals } from '../../utils/valueTransform';
import { formatTimeDisplay, hasTimeDisplay } from '../../utils/timeDisplay';
import { extractTemplateDpRefs, renderTemplate } from '../../utils/htmlTemplate';
import { extractJsonPath } from '../../utils/dpRef';
import { valueTextOverride } from '../../utils/conditionSet';
import { proxifyHtmlAssets, resolveHtmlAssets } from '../../utils/assetUrl';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { useTemplateSpecials } from '../../hooks/useTemplateSpecials';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { AccentBar } from './AccentBar';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { isPeriodValue, usePeriodConsumption } from '../../hooks/usePeriodConsumption';

export function ValueWidget({ config }: WidgetProps) {
    const t = useT();
    const { value: dpValue } = useDatapoint(config.datapoint);
    // "Verbrauch aus Zählerstand" (#1089): instead of the datapoint's value, what the counter
    // counted today / this week / this month / … — computed from its history.
    const period = isPeriodValue(config.options?.periodValue) ? config.options.periodValue : undefined;
    const counted = usePeriodConsumption(config.datapoint, period);
    const value = period ? counted.value : dpValue;
    // No history adapter on the counter: say so instead of showing a number.
    const noHistoryBadge =
        period && counted.noHistory ? (
            <div
                data-aura-no-history
                className="absolute bottom-1 left-1 z-10 flex items-center gap-1 max-w-[90%] px-1.5 py-0.5 rounded text-[10px]"
                style={{
                    background: 'var(--app-bg)',
                    color: 'var(--accent-yellow)',
                    border: '1px solid var(--app-border)',
                }}
                title={t('value.noHistoryHint')}
            >
                <AlertTriangle size={11} className="shrink-0" />
                <span className="truncate">{t('value.noHistory')}</span>
            </div>
        ) : null;
    // A popup's `{{dpunit}}` stays a literal until the datapoint's object is loaded.
    const rawUnit = config.options?.unit as string | undefined;
    const configUnit = rawUnit?.includes('{{') ? undefined : rawUnit;
    const htmlTemplate = config.options?.htmlTemplate as string | undefined;
    const layout = config.layout ?? 'default';
    const CardIcon = getWidgetIcon(config.options?.icon as string | undefined, Activity);
    const CompactIcon = getWidgetIcon(config.options?.icon as string | undefined, Hash);
    const DefaultIcon = getWidgetIcon(config.options?.icon as string | undefined, TrendingUp);

    const o = config.options ?? {};
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const showValue = o.showValue !== false;
    // A condition rule may replace the whole value text ("Anzeige überschreiben").
    // It then *is* the text, so the unit is not appended to it — same reasoning as
    // the time display, where a unit behind "14:32" would be nonsense.
    const valueOverride = valueTextOverride(config);
    const showUnit = o.showUnit !== false && valueOverride === undefined;
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const valueFontSize = Number(o.valueFontSize) || 0;
    const valueSizeStyle = valueFontSize > 0 ? { fontSize: `${valueFontSize}px`, lineHeight: 1.1 } : undefined;
    const valueSizeCls = valueFontSize > 0 ? '' : 'text-xl';
    const { defaultDecimals, numberFormat: globalNumFmt } = useGlobalSettingsStore();
    const decimals = (o.decimals as number) ?? defaultDecimals;
    const numFmt = (o.numberFormat as NumberFormat | undefined) ?? globalNumFmt;

    // Display-only transform: rawValue * factor + offset. Datapoint itself is untouched.
    // A counted amount gets the factor only: the offset belongs to a reading, a difference has none.
    const tValue = applyValueTransform(value, Number(o.valueFactor ?? 1), period ? 0 : Number(o.valueOffset ?? 0));

    // Time datapoints (epoch s/ms, ISO string, HH:mm) are rendered as time/date when
    // configured; unreadable values show the placeholder instead of "Invalid Date".
    const timeFormat = o.valueTimeFormat as string | undefined;
    const timeStr = hasTimeDisplay(timeFormat)
        ? (formatTimeDisplay(tValue, timeFormat, t, o.valueTimePattern as string | undefined) ?? '–')
        : null;

    // A condition rule may replace the whole value text ("Anzeige überschreiben").
    // It wins over formatting and time display, but not over the threshold colour —
    // colours are a separate effect with their own field.
    // Automatic unit (850 Wh, 1.25 kWh): value and unit move together. Thresholds below keep
    // matching the unscaled `tValue`, so they stay configured in one unit.
    const auto = o.valueAutoUnit === true && !timeStr ? autoScaleUnit(tValue, configUnit) : null;
    const unit = auto ? auto.unit : configUnit;
    const shownValue = auto ? auto.value : tValue;
    const shownDecimals = auto
        ? autoUnitDecimals(auto.scaledUp, decimals, o.valueAutoUnitDecimals as number | undefined)
        : decimals;
    const displayValue =
        valueOverride ??
        timeStr ??
        (shownValue === null
            ? '–'
            : typeof shownValue === 'number'
              ? formatNum(shownValue, shownDecimals, numFmt)
              : String(shownValue));

    // The scale is matched against the transformed (displayed) value, so it is
    // configured in display units.
    const thresholds = o.colorThresholds as ColorThreshold[] | undefined;
    const thresholdColor = useMemo(() => getThresholdColor(tValue, thresholds), [thresholds, tValue]);

    const accentColor = thresholdColor ?? 'var(--accent)';
    const valueColor = thresholdColor ?? 'var(--text-primary)';

    const { battery, reach, batteryIcon, reachIcon, statusBadges, statusItemCells } = useStatusFields(config);

    // Template tokens: {dp} = own value, {color} = current threshold color (so it
    // can be applied to any element, e.g. an icon), {unit} = configured unit. Any
    // other {<id>} token is a foreign datapoint, subscribed live below.
    const extraRefs = useMemo(() => extractTemplateDpRefs(htmlTemplate), [htmlTemplate]);
    const extraStates = useTemplateStates(extraRefs);
    const specials = useTemplateSpecials(config);
    const fmtToken = (v: unknown): string => {
        if (v === null || v === undefined) return '–';
        return typeof v === 'number' ? formatNum(v, decimals, numFmt) : String(v);
    };
    const htmlValueNode = htmlTemplate ? (
        <div
            dangerouslySetInnerHTML={{
                __html: resolveHtmlAssets(
                    proxifyHtmlAssets(
                        renderTemplate(htmlTemplate, {
                            vars: { dp: displayValue, color: accentColor, unit: unit ?? '' },
                            resolve: (ref) => fmtToken(extraStates[ref]?.val),
                            // `{dp}#soc` — a JSON path into the widget's own value, so an
                            // object datapoint can feed several spots of one template.
                            resolveVarPath: (name, path) =>
                                name === 'dp' ? fmtToken(extractJsonPath(value, path)) : '–',
                            // Calculations see the untransformed raw values, never the
                            // display strings — see utils/htmlTemplate.
                            resolveRaw: (ref, field) => extraStates[ref]?.[field] ?? null,
                            rawVars: { dp: value ?? null, color: accentColor, unit: unit ?? '', ...specials },
                            ops: { formatNum: (v, d) => formatNum(v, d, numFmt), decimals, t },
                        }),
                    ),
                ),
            }}
        />
    ) : null;

    // --- CUSTOM ---
    if (layout === 'custom')
        return (
            <CustomGridView
                config={config}
                value={displayValue}
                rawValue={typeof tValue === 'number' ? tValue : null}
                unit={unit}
                cssVars={{ '--aura-state-color': accentColor, '--aura-value-color': valueColor }}
                extraFields={{ unit: unit ?? '', battery, reach }}
                extraComponents={{
                    'accent-bar': <AccentBar color={accentColor} />,
                    icon: (
                        <DefaultIcon
                            className="aura-widget-icon"
                            size={iconSize}
                            style={{ '--aura-icon-color': `var(--aura-cell-color, ${accentColor})`, flexShrink: 0 }}
                        />
                    ),
                    // The symbol the card / compact layout draws when no icon is configured.
                    'icon-card': (
                        <CardIcon
                            className="aura-widget-icon"
                            size={iconSize}
                            style={{ '--aura-icon-color': `var(--aura-cell-color, ${accentColor})`, flexShrink: 0 }}
                        />
                    ),
                    'icon-compact': (
                        <CompactIcon
                            className="aura-widget-icon"
                            size={iconSize}
                            style={{
                                '--aura-icon-color': 'var(--aura-cell-color, var(--text-secondary))',
                                flexShrink: 0,
                            }}
                        />
                    ),
                    'battery-icon': batteryIcon,
                    'reach-icon': reachIcon,
                    'status-badges': statusBadges,
                    ...statusItemCells,
                }}
            />
        );

    // --- CARD: Akzent-Leiste links, großer Wert zentriert ---
    if (layout === 'card') {
        return (
            <div className="aura-widget-row flex h-full gap-3" style={{ position: 'relative' }}>
                {noHistoryBadge}
                <AccentBar color={accentColor} />
                <div className="flex flex-col justify-between flex-1">
                    <HeaderGroup>
                        {(showTitle || showIcon) && (
                            <TitleRow align={titleAlign} className="flex items-center gap-2">
                                {showIcon && (
                                    <CardIcon
                                        className="aura-widget-icon"
                                        size={iconSize}
                                        style={{ '--aura-icon-color': accentColor }}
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
                    {showValue &&
                        (htmlValueNode ?? (
                            <div className="aura-widget-value">
                                <span className={`${valueSizeCls}`} style={{ color: valueColor, ...valueSizeStyle }}>
                                    {displayValue}
                                </span>
                                {showUnit && unit && (
                                    <span className="text-lg ml-1 font-medium" style={{ color: accentColor }}>
                                        {unit}
                                    </span>
                                )}
                            </div>
                        ))}
                </div>
                <StatusBadges config={config} />
            </div>
        );
    }

    // --- COMPACT: Inline-Darstellung ---
    if (layout === 'compact') {
        return (
            <div
                className="aura-widget-row flex items-center justify-between h-full gap-2"
                style={{ position: 'relative' }}
            >
                {noHistoryBadge}
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-2 min-w-0">
                        {showIcon && (
                            <CompactIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                            />
                        )}
                        {showTitle && (
                            <span
                                className="aura-widget-title text-sm truncate"
                                style={{
                                    '--aura-title-color': 'var(--text-primary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    flex: '1',
                                    minWidth: 0,
                                }}
                            >
                                {config.title}
                            </span>
                        )}
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                {showValue &&
                    (htmlValueNode ?? (
                        <span
                            className={`aura-widget-value ${valueSizeCls} shrink-0`}
                            style={{ color: valueColor, ...valueSizeStyle }}
                        >
                            {displayValue}
                            {showUnit && unit && (
                                <span className="text-sm ml-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {unit}
                                </span>
                            )}
                        </span>
                    ))}
                <StatusBadges config={config} />
            </div>
        );
    }

    // --- MINIMAL: Nur Zahl, sehr groß ---
    if (layout === 'minimal') {
        // Value above title, both centred in a box whose height the grid fixes. Nothing
        // here can wrap or shrink, so a bigger font scale (or a short cell) pushed the
        // pair past the card edge and the title — the lower one — was cut in half (#668).
        // Both sizes are therefore capped against the card height: `.aura-fit-box` makes
        // this row a size container, so 100cqh IS the height available, minus the 8px
        // gap of `mt-2`. The two shares add up to just under that space (0.48 × 1.15
        // line box + 0.33 × 1.35 line box), and `min()` means the cap only ever shrinks:
        // at the nominal sizes the configured value wins and nothing changes.
        const fitBox = 'calc(100cqh - 8px)';
        const nominalValue = valueFontSize > 0 ? `${valueFontSize}px` : 'calc(1.25rem * var(--font-scale, 1))';
        const fitValue = `max(10px, min(${nominalValue}, calc(${fitBox} * 0.48)))`;
        const fitTitle = `max(8px, min(calc(0.75rem * var(--font-scale, 1)), calc(${fitBox} * 0.33)))`;
        return (
            <div
                className="aura-widget-row aura-fit-box flex flex-col items-center justify-center h-full"
                style={{ position: 'relative' }}
            >
                {noHistoryBadge}
                {showValue &&
                    (htmlValueNode ?? (
                        <div className="aura-widget-value flex items-baseline gap-1 leading-none">
                            <span style={{ color: accentColor, fontSize: fitValue }}>{displayValue}</span>
                            {showUnit && unit && (
                                <span
                                    className="font-medium"
                                    style={{ color: 'var(--text-secondary)', fontSize: `calc(${fitValue} * 0.9)` }}
                                >
                                    {unit}
                                </span>
                            )}
                        </div>
                    ))}
                {showTitle && (
                    <span
                        className="aura-widget-title mt-2 truncate max-w-full"
                        style={{
                            '--aura-title-color': 'var(--text-secondary)',
                            textAlign: titleAlign as React.CSSProperties['textAlign'],
                            fontSize: fitTitle,
                            // Relative, so the line box shrinks with the font — an absolute
                            // one (what text-xs ships) would keep reserving the unscaled
                            // height and clip the descenders.
                            lineHeight: 1.35,
                        }}
                    >
                        {config.title}
                    </span>
                )}
                <StatusBadges config={config} />
            </div>
        );
    }

    // --- DEFAULT ---
    const posClass = contentPositionClass(config.options?.contentPosition as string | undefined);
    const titlePos = config.options?.titlePosition as string | undefined;
    const titleStyle = titlePositionStyle(titlePos);

    return (
        <div className={`aura-widget-row flex flex-col h-full gap-2 ${posClass}`} style={{ position: 'relative' }}>
            {noHistoryBadge}
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-2" style={titleStyle}>
                        {showIcon && (
                            <DefaultIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                            />
                        )}
                        {showTitle && (
                            <p
                                className="aura-widget-title text-xs"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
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
            {showValue &&
                (htmlValueNode ?? (
                    <div className="aura-widget-value flex items-end gap-1.5">
                        <span className={`${valueSizeCls}`} style={{ color: valueColor, ...valueSizeStyle }}>
                            {displayValue}
                        </span>
                        {showUnit && unit && (
                            <span className="text-sm mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                {unit}
                            </span>
                        )}
                    </div>
                ))}
            <StatusBadges config={config} />
        </div>
    );
}
