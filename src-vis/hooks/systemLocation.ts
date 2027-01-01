import { getObjectDirect } from './useIoBroker';

/** The ioBroker installation's place (system.config), read once. */
let systemPlace: Promise<{ lat: number; lon: number } | null> | null = null;
export function systemLocation(): Promise<{ lat: number; lon: number } | null> {
    if (!systemPlace) {
        systemPlace = getObjectDirect('system.config')
            .then((obj) => {
                const c = (obj?.common ?? {}) as { latitude?: unknown; longitude?: unknown };
                const lat = Number(c.latitude);
                const lon = Number(c.longitude);
                return Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0) ? { lat, lon } : null;
            })
            .catch(() => null);
        // Unset or unreachable: ask again next time instead of remembering "no place".
        systemPlace.then((p) => {
            if (!p) systemPlace = null;
        });
    }
    return systemPlace;
}
