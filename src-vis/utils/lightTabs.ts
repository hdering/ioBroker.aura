import type { LightTab } from '../types';

export interface LightTabDps {
    switchDp: string;
    brightnessDp: string;
    colorMode: string;
    temperatureDp: string;
    effectDp: string;
}

/**
 * The tabs a fixed light layout shows for the datapoints it has. Shared by the widget and
 * its editor, so the editor knows when the big on/off button is drawn at all (#1108).
 */
export function lightTabsForLayout(lay: string, dps: LightTabDps): LightTab[] {
    const { switchDp, brightnessDp, colorMode, temperatureDp, effectDp } = dps;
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
}

/**
 * Whether the big on/off button is drawn. With any other view (brightness, colour, …) the
 * fixed layouts show on/off only as a toggle in the tab pill, which powerButtonSize does
 * not size; the custom grid always places the big button.
 */
export function lightShowsPowerButton(lay: string, dps: LightTabDps): boolean {
    if (!dps.switchDp) return false;
    if (lay === 'custom') return true;
    return lightTabsForLayout(lay, dps).every((tab) => tab === 'power');
}

/** Largest value of the "switch size (max.)" option, editor and widget alike. */
export const POWER_BUTTON_MAX_PX = 480;
