import { Power } from 'lucide-react';
import { useT } from '../../i18n';
import { useDatapoint } from '../../hooks/useDatapoint';
import { asPinAction, runAsOne, useWidgetPinGate } from '../../hooks/widgetPinGate';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useConfirmAction } from '../../hooks/useConfirmAction';
import type { WidgetProps } from '../../types';
import { contentPositionClass, titlePositionStyle } from '../../utils/widgetUtils';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { valueHidden, valueTextOverride } from '../../utils/conditionSet';
import { resolveImageSource } from '../../utils/assetUrl';
import { StatusBadges } from './StatusBadges';
import { cellStateActive, type StateEvalConfig } from '../../utils/cellState';
import { CustomGridView } from './CustomGridView';
import { useStatusFields } from '../../hooks/useStatusFields';
import { ConfirmOverlay } from './ConfirmOverlay';
import { CheckboxControl } from './CheckboxControl';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';

function parseVal(raw: string | undefined, fallback: boolean): boolean | number | string {
    if (raw === undefined || raw === '') return fallback;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
    return raw;
}

export function SwitchWidget({ config }: WidgetProps) {
    const t = useT();
    const { value } = useDatapoint(config.datapoint);
    const { setState } = useIoBroker();
    const layout = config.layout ?? 'default';
    const o = config.options ?? {};
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const momentary = (o.momentary as boolean) ?? false;
    const momentaryDelay = (o.momentaryDelay as number) ?? 500;
    const confirmAction = (o.confirmAction as boolean) ?? false;
    const confirmText = (o.confirmText as string) ?? '';

    const onValue = o.onValue as string | undefined;
    const offValue = o.offValue as string | undefined;
    const trueWrite = parseVal(onValue, true);
    const falseWrite = parseVal(offValue, false);
    // Devices that split command and status (MQTT/Tasmota plugs: cmnd.POWER takes the write
    // and falls back to null, stat.POWER reports ON/OFF) point statusDp at the read-back DP.
    // State, label and colours then come from there while every write stays on the main DP.
    const statusDp = ((o.statusDp as string) ?? '').trim();
    const status = useDatapoint(statusDp);
    const readValue = statusDp ? status.value : value;
    const stateEval: StateEvalConfig = {
        stateMode: o.stateMode as StateEvalConfig['stateMode'],
        stateOperator: o.stateOperator as StateEvalConfig['stateOperator'],
        stateValue: o.stateValue as string | undefined,
    };
    // The AN write value doubles as the state comparison, but only while reading the DP we
    // write to — a status DP reports its own vocabulary (issue #567).
    const isOn =
        stateEval.stateMode !== 'condition' && !statusDp && onValue !== undefined && onValue !== ''
            ? String(readValue) === String(trueWrite)
            : cellStateActive(stateEval, readValue, statusDp || config.datapoint, true);

    const pinGate = useWidgetPinGate();
    const toggle = () => {
        if (momentary) {
            asPinAction('on', () =>
                runAsOne(pinGate, config.datapoint, () => {
                    setState(config.datapoint, trueWrite);
                    setTimeout(() => setState(config.datapoint, falseWrite), momentaryDelay);
                }),
            );
        } else {
            asPinAction(isOn ? 'off' : 'on', () => setState(config.datapoint, isOn ? falseWrite : trueWrite));
        }
    };

    const { run: handleToggle, pending, confirm, cancel } = useConfirmAction(toggle, confirmAction);

    const WidgetIcon = getWidgetIcon(config.options?.icon as string | undefined, Power);
    const showTitle = o.showTitle !== false;
    const showLabel = o.showLabel !== false;
    const showIcon = o.showIcon !== false;

    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const { battery, reach, batteryIcon, reachIcon, statusBadges, statusItemCells } = useStatusFields(config);

    // Icon-/Bild-Modus statt Schiebeschalter
    const controlMode = (o.controlMode as string) ?? 'toggle';
    const isIconMode = controlMode === 'icon';
    const isImageMode = controlMode === 'image';
    // Labelled button like the universal widget's switch cell. As tall as the toggle by default.
    const isButtonMode = controlMode === 'button';
    // Checkbox instead of the slide toggle (issue #683). Sized like the toggle of each
    // layout so the card keeps its height; an explicit onColor paints the checked box.
    const isCheckboxMode = controlMode === 'checkbox';
    const onColor = (o.onColor as string) || 'var(--accent-green)';
    const offColor = (o.offColor as string) || 'var(--text-secondary)';
    const OnIconComp = getWidgetIcon(o.onIcon as string | undefined, WidgetIcon);
    const OffIconComp = getWidgetIcon(o.offIcon as string | undefined, WidgetIcon);
    const StateIcon = isOn ? OnIconComp : OffIconComp;
    const stateColor = isOn ? onColor : offColor;
    const controlIconSize = useScaledPx((o.controlIconSize as number) || 28);
    const onImage = o.onImage as string | undefined;
    const offImage = o.offImage as string | undefined;
    const stateImage = isOn ? onImage : offImage;
    // A condition rule may replace the state text ("Anzeige überschreiben"). It also
    // drives the accessible name, so what is read out matches what is shown.
    const stateLabel = valueHidden(config)
        ? ''
        : (valueTextOverride(config) ?? t(isOn ? 'toggle.onCaps' : 'toggle.offCaps'));

    // Bedienelement für Icon- oder Bild-Modus (gemeinsamer Button-Wrapper)
    const iconControlButton = (extraClass = '') => (
        <button
            onClick={handleToggle}
            className={`aura-widget-action nodrag flex items-center justify-center shrink-0 transition-transform hover:scale-110 focus:outline-none ${extraClass}`}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
            aria-label={stateLabel}
        >
            {isImageMode && stateImage ? (
                <img
                    src={resolveImageSource(stateImage)}
                    style={{ width: controlIconSize, height: controlIconSize, objectFit: 'contain' }}
                    alt=""
                />
            ) : (
                <StateIcon size={controlIconSize} style={{ color: stateColor }} />
            )}
        </button>
    );

    const checkboxControl = (size: number, extraClass = '') => (
        <CheckboxControl
            onClick={handleToggle}
            checked={isOn}
            size={size}
            color={(o.onColor as string) || undefined}
            className={`aura-widget-action nodrag ${extraClass}`}
            aria-label={stateLabel}
        />
    );

    // Button mode: per-state caption and colours, falling back to the state text and the accent.
    const buttonPad = useScaledPx((o.buttonSize as number) ?? 4);
    const buttonCaption =
        ((isOn ? o.onText : o.offText) as string | undefined) ||
        valueTextOverride(config) ||
        t(isOn ? 'toggle.onCaps' : 'toggle.offCaps');
    const buttonControl = (extraClass = '') => (
        <button
            onClick={handleToggle}
            className={`aura-widget-action nodrag shrink-0 rounded-lg text-xs font-medium hover:opacity-85 transition-opacity focus:outline-none ${extraClass}`}
            style={{
                background: ((isOn ? o.buttonOnColor : o.buttonOffColor) as string) || 'var(--accent)',
                color: ((isOn ? o.buttonOnTextColor : o.buttonOffTextColor) as string) || '#fff',
                border: 'none',
                cursor: 'pointer',
                padding: `${buttonPad}px ${buttonPad * 3}px`,
                whiteSpace: 'nowrap',
            }}
            aria-label={buttonCaption}
        >
            {buttonCaption}
        </button>
    );

    // The control in the size of the default layout — 'toggle-lg' in the custom grid (#768).
    const largeToggle =
        isIconMode || isImageMode ? (
            iconControlButton()
        ) : isButtonMode ? (
            buttonControl()
        ) : isCheckboxMode ? (
            checkboxControl(24)
        ) : (
            <button
                onClick={handleToggle}
                className="aura-widget-action aura-ui-zoom nodrag relative shrink-0 w-12 h-6 rounded-full transition-colors duration-200 focus:outline-none"
                style={{
                    background: isOn
                        ? 'var(--switch-bg, var(--accent-green))'
                        : 'var(--switch-off-bg, var(--app-border))',
                    border: '1px solid var(--switch-border, transparent)',
                }}
                aria-label={stateLabel}
            >
                <span
                    className={`absolute top-1/2 -translate-y-1/2 left-0.5 w-5 h-5 rounded-full shadow transition-transform duration-200 ${isOn ? 'translate-x-6' : 'translate-x-0'}`}
                    style={{ background: 'var(--switch-thumb-color, #fff)' }}
                />
            </button>
        );

    if (layout === 'custom')
        return (
            <div className="relative w-full h-full">
                <CustomGridView
                    config={config}
                    value={stateLabel}
                    cssVars={{
                        '--aura-state-color': isOn ? 'var(--accent-green)' : 'var(--text-secondary)',
                        // Card face (#768) — the same colours the card layout paints.
                        '--aura-card-bg': isOn
                            ? 'linear-gradient(135deg, var(--accent-green), color-mix(in srgb, var(--accent-green) 60%, black))'
                            : 'var(--app-bg)',
                        '--aura-card-border': isOn ? 'var(--accent-green)' : 'var(--app-border)',
                        '--aura-card-icon': isOn ? '#fff' : 'var(--text-secondary)',
                        '--aura-card-title': isOn ? '#fff' : 'var(--text-secondary)',
                        '--aura-card-label': isOn
                            ? 'color-mix(in srgb, #fff 70%, transparent)'
                            : 'color-mix(in srgb, var(--text-secondary) 70%, transparent)',
                    }}
                    extraFields={{ battery, reach }}
                    extraComponents={{
                        'toggle-lg': largeToggle,
                        // The card layout toggles on a click anywhere; in the grid the icon takes that role.
                        'icon-button': (
                            <button
                                onClick={handleToggle}
                                className="aura-widget-action nodrag flex items-center justify-center focus:outline-none"
                                style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
                                aria-label={stateLabel}
                            >
                                <WidgetIcon
                                    className="aura-widget-icon"
                                    size={iconSize}
                                    style={{
                                        '--aura-icon-color': `var(--aura-cell-color, ${isOn ? 'var(--accent-green)' : 'var(--text-secondary)'})`,
                                        filter: isOn ? 'drop-shadow(0 0 8px rgba(255,255,255,0.5))' : 'none',
                                    }}
                                />
                            </button>
                        ),
                        icon: showIcon ? (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{
                                    '--aura-icon-color': `var(--aura-cell-color, ${isOn ? 'var(--accent-green)' : 'var(--text-secondary)'})`,
                                    flexShrink: 0,
                                }}
                            />
                        ) : null,
                        'battery-icon': batteryIcon,
                        'reach-icon': reachIcon,
                        'status-badges': statusBadges,
                        ...statusItemCells,
                        toggle:
                            isIconMode || isImageMode ? (
                                iconControlButton()
                            ) : isButtonMode ? (
                                buttonControl()
                            ) : isCheckboxMode ? (
                                checkboxControl(20)
                            ) : (
                                <button
                                    onClick={handleToggle}
                                    className="aura-widget-action aura-ui-zoom nodrag relative shrink-0 w-10 h-5 rounded-full transition-colors focus:outline-none"
                                    style={{
                                        background: isOn
                                            ? 'var(--switch-bg, var(--accent))'
                                            : 'var(--switch-off-bg, var(--app-border))',
                                        border: '1px solid var(--switch-border, transparent)',
                                    }}
                                >
                                    <span
                                        className="absolute top-1/2 -translate-y-1/2 w-4 h-4 rounded-full shadow transition-transform"
                                        style={{
                                            left: isOn ? '22px' : '2px',
                                            background: 'var(--switch-thumb-color, #fff)',
                                        }}
                                    />
                                </button>
                            ),
                    }}
                />
                {pending && <ConfirmOverlay text={confirmText} onConfirm={confirm} onCancel={cancel} />}
            </div>
        );

    // --- CARD: Vollflächige farbige Karte mit großem Icon ---
    if (layout === 'card') {
        return (
            <button
                onClick={handleToggle}
                className="aura-widget-row aura-widget-action w-full h-full flex flex-col items-center justify-center gap-3 rounded-widget transition-all duration-300"
                style={{
                    position: 'relative',
                    background: isOn
                        ? 'linear-gradient(135deg, var(--accent-green), color-mix(in srgb, var(--accent-green) 60%, black))'
                        : 'var(--app-bg)',
                    border: `2px solid ${isOn ? 'var(--accent-green)' : 'var(--app-border)'}`,
                }}
            >
                {showIcon && (
                    <WidgetIcon
                        className="aura-widget-icon"
                        size={iconSize}
                        style={{
                            '--aura-icon-color': isOn ? '#fff' : 'var(--text-secondary)',
                            filter: isOn ? 'drop-shadow(0 0 8px rgba(255,255,255,0.5))' : 'none',
                        }}
                    />
                )}
                <div className="text-center">
                    {showTitle && (
                        <p
                            className="aura-widget-title font-bold text-sm"
                            style={{
                                '--aura-title-color': isOn ? '#fff' : 'var(--text-secondary)',
                                textAlign: titleAlign as React.CSSProperties['textAlign'],
                            }}
                        >
                            {config.title}
                        </p>
                    )}
                    {showLabel && (
                        <p
                            className="aura-widget-value text-xs opacity-70"
                            style={{ color: isOn ? '#fff' : 'var(--text-secondary)' }}
                        >
                            {stateLabel}
                        </p>
                    )}
                </div>
                <StatusBadges config={config} />
                {pending && <ConfirmOverlay text={confirmText} onConfirm={confirm} onCancel={cancel} />}
            </button>
        );
    }

    // --- COMPACT: Zeile mit Icon + Titel + Toggle ---
    if (layout === 'compact') {
        return (
            <div className="aura-widget-row flex items-center gap-2 h-full" style={{ position: 'relative' }}>
                {showIcon && (
                    <WidgetIcon
                        className="aura-widget-icon"
                        size={iconSize}
                        style={{
                            '--aura-icon-color': isOn ? 'var(--accent-green)' : 'var(--text-secondary)',
                            flexShrink: 0,
                        }}
                    />
                )}
                {showTitle && (
                    <span
                        className="aura-widget-title flex-1 text-sm truncate"
                        style={{
                            '--aura-title-color': 'var(--text-primary)',
                            textAlign: titleAlign as React.CSSProperties['textAlign'],
                        }}
                    >
                        {config.title}
                    </span>
                )}
                {!showTitle && <span className="flex-1" />}
                {isIconMode || isImageMode ? (
                    iconControlButton()
                ) : isButtonMode ? (
                    buttonControl()
                ) : isCheckboxMode ? (
                    checkboxControl(24)
                ) : (
                    <button
                        onClick={handleToggle}
                        className="aura-widget-action aura-ui-zoom relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0 focus:outline-none"
                        style={{
                            background: isOn
                                ? 'var(--switch-bg, var(--accent-green))'
                                : 'var(--switch-off-bg, var(--app-border))',
                            border: '1px solid var(--switch-border, transparent)',
                        }}
                    >
                        <span
                            className={`absolute top-1/2 -translate-y-1/2 left-0.5 w-5 h-5 rounded-full shadow transition-transform duration-200 ${isOn ? 'translate-x-5' : 'translate-x-0'}`}
                            style={{ background: 'var(--switch-thumb-color, #fff)' }}
                        />
                    </button>
                )}
                <StatusBadges config={config} />
                {pending && <ConfirmOverlay text={confirmText} onConfirm={confirm} onCancel={cancel} />}
            </div>
        );
    }

    // --- DEFAULT ---
    const posClass = contentPositionClass(config.options?.contentPosition as string | undefined);
    const titlePos = config.options?.titlePosition as string | undefined;
    const titleStyle = titlePositionStyle(titlePos);

    return (
        <div className={`aura-widget-row flex flex-col h-full gap-2 ${posClass}`} style={{ position: 'relative' }}>
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-2" style={titleStyle}>
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{
                                    '--aura-icon-color': isOn ? 'var(--accent-green)' : 'var(--text-secondary)',
                                    flexShrink: 0,
                                }}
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
            <div className="flex items-center justify-between">
                {showLabel && (
                    <span
                        className="aura-widget-value text-base font-semibold"
                        style={{ color: isOn ? 'var(--accent-green)' : 'var(--text-secondary)' }}
                    >
                        {stateLabel}
                    </span>
                )}
                {isIconMode || isImageMode ? (
                    iconControlButton(!showLabel ? 'ml-auto' : '')
                ) : isButtonMode ? (
                    buttonControl(!showLabel ? 'ml-auto' : '')
                ) : isCheckboxMode ? (
                    checkboxControl(24, !showLabel ? 'ml-auto' : '')
                ) : (
                    <button
                        onClick={handleToggle}
                        className={`aura-widget-action aura-ui-zoom relative shrink-0 w-12 h-6 rounded-full transition-colors duration-200 focus:outline-none ${!showLabel ? 'ml-auto' : ''}`}
                        style={{
                            background: isOn
                                ? 'var(--switch-bg, var(--accent-green))'
                                : 'var(--switch-off-bg, var(--app-border))',
                            border: '1px solid var(--switch-border, transparent)',
                        }}
                    >
                        <span
                            className={`absolute top-1/2 -translate-y-1/2 left-0.5 w-5 h-5 rounded-full shadow transition-transform duration-200 ${isOn ? 'translate-x-6' : 'translate-x-0'}`}
                            style={{ background: 'var(--switch-thumb-color, #fff)' }}
                        />
                    </button>
                )}
            </div>
            <StatusBadges config={config} />
            {pending && <ConfirmOverlay text={confirmText} onConfirm={confirm} onCancel={cancel} />}
        </div>
    );
}
