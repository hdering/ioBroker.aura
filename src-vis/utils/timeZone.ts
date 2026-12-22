/**
 * Time zone comparison between this browser and the adapter (#1124).
 *
 * The adapter computes every timer time in its own zone (info.timeZone); a server
 * in UTC switched "23:00" at midnight Berlin time. These helpers tell whether the
 * two zones would switch at different wall-clock times — two names with the same
 * rules (Europe/Paris, Europe/Berlin) are no difference.
 */

/** The zone this browser runs in, e.g. "Europe/Berlin". */
export function browserTimeZone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
        return '';
    }
}

/** Minutes east of UTC of a zone at a moment; NaN for an unknown zone. */
export function timeZoneOffsetMin(tz: string, ts: number = Date.now()): number {
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: tz,
            hourCycle: 'h23',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        }).formatToParts(new Date(ts));
        const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
        const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
        return Math.round((asUtc - Math.floor(ts / 1000) * 1000) / 60000);
    } catch {
        return NaN;
    }
}

/** "UTC+01:00" */
export function formatUtcOffset(min: number): string {
    if (!Number.isFinite(min)) return 'UTC?';
    const abs = Math.abs(min);
    return `UTC${min < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/**
 * Whether the adapter zone switches at other wall-clock times than the browser
 * zone — now or within the coming year (summer time starts on other dates
 * elsewhere). False when either zone is unknown.
 */
export function timeZonesDiffer(serverTz: string, localTz: string, now: number = Date.now()): boolean {
    if (!serverTz || !localTz || serverTz === localTz) return false;
    for (let m = 0; m < 12; m++) {
        const ts = now + m * 30.5 * 86400000;
        const a = timeZoneOffsetMin(serverTz, ts);
        const b = timeZoneOffsetMin(localTz, ts);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
        if (a !== b) return true;
    }
    return false;
}
