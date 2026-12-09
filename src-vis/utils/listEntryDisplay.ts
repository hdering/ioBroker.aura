/**
 * Role-based display logic for list widget entries.
 * Maps ioBroker state roles to semantic labels + colors,
 * mirroring the behaviour of dedicated widgets (WindowContactWidget, BinarySensorWidget).
 *
 * Pure (no store): the adapter bundles it (tools/build/shared-entry.ts) and publishes the
 * labels into datapoints, where they stay German. The frontend passes its `t`.
 */
import type { TranslationKey } from '../i18n';

/** Translator for the labels below; `t` / `useT()` of the i18n module fits. */
export type RoleLabel = (key: TranslationKey, vars?: Record<string, string | number>) => string;

/** German wording of the role labels — what a caller without a translator gets. */
export const ROLE_DISPLAY_DE: Partial<Record<TranslationKey, string>> = {
    'shutter.opened': 'Geöffnet',
    'stateImage.closed': 'Geschlossen',
    'binarySensor.motion.on': 'Bewegung',
    'binarySensor.calm': 'Ruhig',
    'binarySensor.smoke.on': 'Alarm!',
    'common.ok': 'OK',
    'binarySensor.flood.on': 'Wasser!',
    'binarySensor.flood.off': 'Trocken',
    'binarySensor.vibration.on': 'Vibration',
    'binarySensor.doorbell.on': 'Klingelt',
    'statusItems.active': 'Aktiv',
    'statusItems.inactive': 'Inaktiv',
};
const roleDe: RoleLabel = (key) => ROLE_DISPLAY_DE[key] ?? key;

export interface RoleDisplay {
    label: string;
    color: string;
}

function isOn(val: unknown): boolean {
    if (val === true || val === 1) return true;
    if (typeof val === 'string') return val !== '' && val !== '0' && val.toLowerCase() !== 'false';
    return false;
}

/**
 * Returns role-specific label+color for binary/contact sensors, or null if the
 * role should be rendered as a regular switch toggle / value.
 */
export function getRoleDisplay(role: string | undefined, val: unknown, t: RoleLabel = roleDe): RoleDisplay | null {
    const r = (role ?? '').toLowerCase();
    const on = isOn(val);

    // Window / door contacts
    if (r === 'sensor.window' || r === 'window' || r === 'sensor.door' || r === 'door') {
        return on
            ? { label: t('shutter.opened'), color: 'var(--accent-red, #ef4444)' }
            : { label: t('stateImage.closed'), color: 'var(--accent-green)' };
    }

    // Motion / presence
    if (r === 'motion' || r.startsWith('sensor.motion') || r.includes('presence')) {
        return on
            ? { label: t('binarySensor.motion.on'), color: '#f59e0b' }
            : { label: t('binarySensor.calm'), color: 'var(--accent-green)' };
    }

    // Smoke / fire alarm
    if (r.startsWith('sensor.alarm') || r.includes('smoke') || r.includes('alarm.fire')) {
        return on
            ? { label: t('binarySensor.smoke.on'), color: 'var(--accent-red, #ef4444)' }
            : { label: t('common.ok'), color: 'var(--accent-green)' };
    }

    // Flood / water
    if (r.includes('flood') || r.includes('water')) {
        return on
            ? { label: t('binarySensor.flood.on'), color: 'var(--accent-red, #ef4444)' }
            : { label: t('binarySensor.flood.off'), color: 'var(--accent-green)' };
    }

    // Vibration
    if (r.includes('vibration')) {
        return on
            ? { label: t('binarySensor.vibration.on'), color: '#f59e0b' }
            : { label: t('binarySensor.calm'), color: 'var(--accent-green)' };
    }

    // Doorbell
    if (r.includes('doorbell') || r.includes('bell')) {
        return on
            ? { label: t('binarySensor.doorbell.on'), color: '#f59e0b' }
            : { label: t('binarySensor.calm'), color: 'var(--text-secondary)' };
    }

    // Generic sensor.* read indicators (not alarm) – show active/inactive
    if (r.startsWith('sensor.') || r.startsWith('indicator.')) {
        return on
            ? { label: t('statusItems.active'), color: 'var(--accent-green)' }
            : { label: t('statusItems.inactive'), color: 'var(--text-secondary)' };
    }

    return null; // use default toggle / value display
}
