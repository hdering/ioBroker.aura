import { useState } from 'react';
import { Zap, Tag } from 'lucide-react';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useIoBroker } from '../../hooks/useIoBroker';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { ConfirmOverlay } from './ConfirmOverlay';
import type { WidgetProps } from '../../types';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { scalePx, useScaledPx, useUiScale } from '../../contexts/UiScaleContext';

export type ChipItem = {
    id: string;
    label: string;
    icon?: string;
    dp: string;
    value?: string | number | boolean;
    activeValue?: string | number | boolean;
    bg?: string;
    fg?: string;
};

// Slider max for the chip radius option. At the maximum the chip is rendered as
// a full pill (matching the historical `rounded-full` default when unset).
const CHIP_RADIUS_MAX = 40;

export function ChipsWidget({ config }: WidgetProps) {
    const o = config.options ?? {};
    const { setState } = useIoBroker();
    const [pendingChip, setPendingChip] = useState<ChipItem | null>(null);

    const WidgetIcon = getWidgetIcon(config.options?.icon as string | undefined, Tag);
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const uiScale = useUiScale();
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const titleAlign = (o.titleAlign as string) ?? 'left';

    const chips = (o.chips as ChipItem[] | undefined) ?? [];
    const checkDp = (o.checkDp as string) ?? '';
    const layout = (o.layout as string) ?? 'row';
    const align = (o.align as string) ?? 'start';
    const valign = (o.valign as string) ?? 'middle';
    const chipSizeRaw = o.chipSize as string | number | undefined;
    const chipStyle = (o.chipStyle as string) ?? 'outlined';
    const wrapCols = o.wrapCols as number | undefined;
    const gap = (o.gap as number) ?? 6;
    const chipRadiusRaw = o.chipRadius as number | undefined;
    const chipRadius =
        chipRadiusRaw === undefined || chipRadiusRaw >= CHIP_RADIUS_MAX ? 9999 : Math.max(0, chipRadiusRaw);
    const chipBgColor = o.chipBgColor as string | undefined;
    const chipTextColor = o.chipTextColor as string | undefined;
    const showConfirm = o.showConfirm === true;
    const confirmText = (o.confirmText as string) ?? '';

    const { value: checkValue } = useDatapoint(checkDp);

    const execute = (chip: ChipItem) => {
        if (!chip.dp) return;
        setState(chip.dp, chip.value !== undefined ? chip.value : true);
    };

    const handleChip = (chip: ChipItem) => {
        if (showConfirm) {
            setPendingChip(chip);
            return;
        }
        execute(chip);
    };

    const isActive = (chip: ChipItem): boolean => {
        if (!checkDp) return false;
        // Without an explicit value the chip writes `true`, so that is what it
        // compares against as well.
        const compareTo = chip.activeValue ?? chip.value ?? true;
        if (checkValue == null) return false;
        if (checkValue == compareTo) return true;
        // The editor stores comparison values as text: a boolean DP reports
        // `true`, the chip holds "true", and `true == "true"` is false in JS (#1113).
        return String(checkValue).trim().toLowerCase() === String(compareTo).trim().toLowerCase();
    };

    // Chip height (and with it text, padding, icon) follows the dashboard font scale.
    const h = scalePx(
        typeof chipSizeRaw === 'number'
            ? Math.max(16, Math.min(500, chipSizeRaw))
            : chipSizeRaw === 'sm'
              ? 28
              : chipSizeRaw === 'lg'
                ? 42
                : 34,
        uiScale,
    );
    const fs = `${Math.round(h * 0.35)}px`;
    const px = `${Math.round(h * 0.35)}px`;
    const iconSz = Math.round(h * 0.38);

    const alignFlex = align === 'end' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start';

    const valignJustify = valign === 'top' ? 'flex-start' : valign === 'bottom' ? 'flex-end' : 'center';

    const containerStyle: React.CSSProperties =
        layout === 'grid' && wrapCols
            ? {
                  display: 'grid',
                  // Size the grid to its content so the equal `1fr` columns all
                  // resolve to the widest chip's width (fixed columns = uniform,
                  // widest-chip-based width). Alignment is applied to the label
                  // inside each chip via justifyContent below.
                  width: 'fit-content',
                  maxWidth: '100%',
                  gridTemplateColumns: `repeat(${wrapCols}, 1fr)`,
                  gap: `${gap}px`,
                  alignSelf: alignFlex,
              }
            : layout === 'column'
              ? { display: 'flex', flexDirection: 'column', gap: `${gap}px`, alignItems: alignFlex }
              : layout === 'wrap'
                ? { display: 'flex', flexWrap: 'wrap', gap: `${gap}px`, justifyContent: alignFlex }
                : {
                      display: 'flex',
                      gap: `${gap}px`,
                      overflowX: 'auto',
                      scrollbarWidth: 'none',
                      paddingBottom: '2px',
                      justifyContent: alignFlex,
                  };

    const chipActive = 'var(--chip-active, var(--accent))';
    // Tints of the active colour. `${chipActive}22` looked like an 8-digit hex but
    // is invalid once var() is substituted (two tokens), so the tint and the border
    // silently dropped out and --chip-active only ever reached the label (#640).
    const chipTint = `color-mix(in srgb, ${chipActive} 13%, transparent)`;
    const chipTintBorder = `color-mix(in srgb, ${chipActive} 27%, transparent)`;
    const chipBg = (chip: ChipItem, active: boolean) => {
        // Colour precedence for the inactive/base state: per-chip → global →
        // theme default. The active highlight still takes over so the check-DP
        // indication keeps working regardless of custom colours.
        if (!active) {
            if (chip.bg) return chip.bg;
            if (chipBgColor) return chipBgColor;
        }
        return chipStyle === 'filled'
            ? active
                ? chipActive
                : 'var(--chip-bg, var(--app-bg))'
            : chipStyle === 'ghost'
              ? active
                  ? chipTint
                  : 'transparent'
              : active
                ? chipTint
                : 'var(--chip-bg, var(--app-bg))';
    };

    const chipColor = (chip: ChipItem, active: boolean) => {
        // Same precedence as the background: per-chip → global → theme default.
        if (!active) {
            if (chip.fg) return chip.fg;
            if (chipTextColor) return chipTextColor;
        }
        return active ? (chipStyle === 'filled' ? '#fff' : chipActive) : 'var(--text-primary)';
    };

    const chipBorder = (active: boolean) =>
        chipStyle === 'ghost'
            ? 'none'
            : `1px solid ${active ? chipTintBorder : 'var(--chip-border, var(--app-border))'}`;

    return (
        <div className="aura-widget-row relative w-full h-full flex flex-col gap-1.5">
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-1.5 shrink-0 min-w-0">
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
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                <HeaderSlotsRow2 />
            </HeaderGroup>
            <div className="aura-widget-action nodrag flex-1 flex flex-col" style={{ justifyContent: valignJustify }}>
                <div className="nodrag" style={containerStyle}>
                    {chips.map((chip) => {
                        const active = isActive(chip);
                        const ChipIcon = chip.icon ? getWidgetIcon(chip.icon, Zap) : null;
                        return (
                            <button
                                key={chip.id}
                                onClick={() => handleChip(chip)}
                                className="flex items-center gap-1.5 whitespace-nowrap hover:opacity-80 transition-opacity shrink-0"
                                style={{
                                    background: chipBg(chip, active),
                                    color: chipColor(chip, active),
                                    border: chipBorder(active),
                                    borderRadius: chipRadius,
                                    fontSize: fs,
                                    height: `${h}px`,
                                    paddingLeft: px,
                                    paddingRight: px,
                                    // In the grid layout chips share the widest chip's width, so
                                    // align the icon+label inside each (otherwise always left).
                                    justifyContent: layout === 'grid' ? alignFlex : undefined,
                                }}
                            >
                                {ChipIcon && <ChipIcon size={iconSz} />}
                                {chip.label}
                            </button>
                        );
                    })}
                </div>
            </div>
            {pendingChip && (
                <ConfirmOverlay
                    text={confirmText || undefined}
                    onConfirm={() => {
                        execute(pendingChip);
                        setPendingChip(null);
                    }}
                    onCancel={() => setPendingChip(null)}
                />
            )}
        </div>
    );
}
