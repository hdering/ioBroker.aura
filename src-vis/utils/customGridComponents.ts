/**
 * The components a widget hands to its custom grid (cell type "component", `componentKey`) —
 * the choices of the cell editor. The schema generator exports them too, so aura_validate can
 * name a key the widget does not provide. Keys made up at runtime ride along: own status symbols
 * (`status-item:<id>`) and the calendar's per-event components with an index suffix (`cal-icon2`).
 *
 * Labels are translation keys, resolved by the cell editor (`componentOptionLabel`): the schema
 * generator bundles this module on its own, so it must not pull in the i18n store.
 */
import type { TranslationKey } from '../i18n/de';

export interface ComponentOption {
    key: string;
    labelKey: TranslationKey;
    labelVars?: Record<string, string | number>;
    /** Translated into the `{day}` placeholder of the label. */
    dayKey?: TranslationKey;
}

/** The picker label of a component, in the language of `t`. */
export function componentOptionLabel(
    o: ComponentOption,
    t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
): string {
    return t(o.labelKey, o.dayKey ? { ...o.labelVars, day: t(o.dayKey) } : o.labelVars);
}

/** One entry per forecast day 0–6 (`<prefix>0` … `<prefix>6`), labelled "Tag n (heute/morgen/+n …)". */
function weatherDays(prefix: string, labelKey: TranslationKey): ComponentOption[] {
    return Array.from({ length: 7 }, (_, n) => ({
        key: `${prefix}${n}`,
        labelKey,
        labelVars: { n, day: `+${n}` },
        ...(n === 0 ? { dayKey: 'cgc.dayToday' as const } : n === 1 ? { dayKey: 'cgc.dayTomorrow' as const } : {}),
    }));
}

export const COMPONENT_OPTIONS: Record<string, ComponentOption[]> = {
    echart: [{ key: 'chart', labelKey: 'cgc.echartChart' }],
    climate: [
        { key: 'circle-menu', labelKey: 'cgc.circleMenuSetpoint' },
        { key: 'btn-plus', labelKey: 'cgc.btnPlusSetpoint' },
        { key: 'btn-minus', labelKey: 'cgc.btnMinusSetpoint' },
        { key: 'presets', labelKey: 'cgc.presetsSetpoint' },
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'actual', labelKey: 'cgc.actualLarge' },
        { key: 'main-values', labelKey: 'cgc.mainValues' },
        { key: 'secondary-values', labelKey: 'cgc.secondaryValues' },
        { key: 'metrics', labelKey: 'cgc.metrics' },
        { key: 'comfort-badge', labelKey: 'cgc.comfortBadge' },
        { key: 'range-chips', labelKey: 'cgc.rangeChips' },
        { key: 'chart', labelKey: 'cgc.historyChart' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'window-icon', labelKey: 'cgc.windowIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    value: [
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    switch: [
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'toggle', labelKey: 'cgc.toggle' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    dimmer: [
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'slider', labelKey: 'cgc.dimmerSlider' },
        { key: 'toggle', labelKey: 'cgc.onOffToggle' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    slider: [
        { key: 'slider', labelKey: 'cgc.slider' },
        { key: 'actions', labelKey: 'cgc.actions' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    thermostat: [
        { key: 'circle-menu', labelKey: 'wf.edit.layout.circle' },
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'btn-plus', labelKey: 'cgc.btnPlusTemp' },
        { key: 'btn-minus', labelKey: 'cgc.btnMinusTemp' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'window-icon', labelKey: 'cgc.windowIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    shutter: [
        { key: 'circle-menu', labelKey: 'wf.edit.layout.circle' },
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'btn-up', labelKey: 'cgc.btnUp' },
        { key: 'btn-stop', labelKey: 'cgc.btnStop' },
        { key: 'btn-down', labelKey: 'cgc.btnDown' },
        { key: 'slider', labelKey: 'cgc.positionSlider' },
        { key: 'tilt-slider-v', labelKey: 'cgc.tiltSliderV' },
        { key: 'tilt-slider-h', labelKey: 'cgc.tiltSliderH' },
        { key: 'btn-tilt', labelKey: 'cgc.tiltPopover' },
        { key: 'btn-tilt-open', labelKey: 'cgc.tiltOpen' },
        { key: 'btn-tilt-close', labelKey: 'cgc.tiltClose' },
        { key: 'presets', labelKey: 'cgc.presets' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'window-icon', labelKey: 'cgc.windowIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    windowcontact: [
        { key: 'icon', labelKey: 'cgc.statusIcon' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'lock-icon', labelKey: 'cgc.lockIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    binarysensor: [
        { key: 'icon', labelKey: 'cgc.statusIcon' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    stateimage: [
        { key: 'icon', labelKey: 'cgc.stateIcon' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    httpRequest: [{ key: 'button', labelKey: 'cgc.httpButton' }],
    enum: [
        { key: 'circle-menu', labelKey: 'wf.edit.layout.circle' },
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'select', labelKey: 'cgc.select' },
        { key: 'label', labelKey: 'cgc.currentSelection' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    knob: [
        { key: 'dial', labelKey: 'cgc.dial' },
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    light: [
        { key: 'power', labelKey: 'cgc.lightPower' },
        { key: 'brightness', labelKey: 'cgc.lightBrightness' },
        { key: 'color', labelKey: 'cgc.lightColor' },
        { key: 'temperature', labelKey: 'cgc.lightTemperature' },
        { key: 'effects', labelKey: 'cgc.lightEffects' },
        { key: 'presets', labelKey: 'cgc.lightPresets' },
        { key: 'title', labelKey: 'cgc.title' },
        { key: 'status', labelKey: 'cgc.statusText' },
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    button: [{ key: 'icon', labelKey: 'cgc.buttonIcon' }],
    input: [
        { key: 'input', labelKey: 'cgc.input' },
        { key: 'submit', labelKey: 'cgc.submit' },
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
    ],
    timer: [
        { key: 'icon', labelKey: 'cgc.statusIcon' },
        { key: 'master', labelKey: 'cgc.timerMaster' },
        { key: 'status', labelKey: 'cgc.statusText' },
        { key: 'events', labelKey: 'cgc.timerEvents' },
        { key: 'add', labelKey: 'cgc.timerAdd' },
    ],
    countdown: [
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'digits', labelKey: 'cgc.countdownDigits' },
        { key: 'progress', labelKey: 'cgc.countdownProgress' },
        { key: 'controls', labelKey: 'cgc.countdownControls' },
        { key: 'step', labelKey: 'cgc.countdownStep' },
        { key: 'presets', labelKey: 'cgc.countdownPresets' },
    ],
    calendar: [
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'cal-icon', labelKey: 'cgc.calIcon' },
    ],
    clock: [
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'sunrise-icon', labelKey: 'cgc.sunriseIcon' },
        { key: 'sunset-icon', labelKey: 'cgc.sunsetIcon' },
        { key: 'city-icon', labelKey: 'cgc.cityIcon' },
        { key: 'week-icon', labelKey: 'cgc.weekIcon' },
    ],
    mediaplayer: [
        { key: 'play-pause', labelKey: 'cgc.mediaPlayPause' },
        { key: 'stop', labelKey: 'cgc.mediaStop' },
        { key: 'prev', labelKey: 'cgc.mediaPrev' },
        { key: 'next', labelKey: 'cgc.mediaNext' },
        { key: 'shuffle', labelKey: 'cgc.mediaShuffle' },
        { key: 'repeat', labelKey: 'cgc.mediaRepeat' },
        { key: 'mute', labelKey: 'cgc.mediaMute' },
        { key: 'volume-slider', labelKey: 'cgc.mediaVolume' },
        { key: 'cover', labelKey: 'cgc.mediaCover' },
        { key: 'chips', labelKey: 'cgc.mediaChips' },
        { key: 'battery-icon', labelKey: 'cgc.batteryIcon' },
        { key: 'reach-icon', labelKey: 'cgc.reachIcon' },
        { key: 'status-badges', labelKey: 'cgc.statusBadges' },
    ],
    weather: [
        { key: 'icon', labelKey: 'cgc.widgetIcon' },
        { key: 'weather-icon', labelKey: 'cgc.weatherIconToday' },
        { key: 'weather-icon-tomorrow', labelKey: 'cgc.weatherIconTomorrow' },
        ...weatherDays('weather-icon-day-', 'cgc.weatherIconDay'),
        ...weatherDays('tempBar', 'cgc.weatherTempBar'),
        ...weatherDays('tempBarOnly', 'cgc.weatherTempBarOnly'),
        { key: 'forecast', labelKey: 'cgc.weatherForecast' },
        { key: 'warnings', labelKey: 'cgc.weatherWarnings' },
    ],
};
