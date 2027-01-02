/**
 * Elapsed / total time of the media player, built from the numeric datapoints (#1094).
 *
 * Most adapters offer position and length only as numbers, some in seconds and some in
 * milliseconds – and the declared unit is not always right (the WiiM adapter labels its
 * length "ms" but writes seconds). The size of the length settles the doubtful cases.
 */

export interface MediaTimeInput {
    progress: unknown;
    length: unknown;
    progressUnit?: string;
    lengthUnit?: string;
}

export interface MediaTime {
    /** Seconds; undefined when the value is missing or is not a time. */
    progress?: number;
    length?: number;
}

/** Without a unit: 10 h in seconds, 36 s in milliseconds. */
const MS_FROM_UNKNOWN = 36000;
/** Declared "ms": below 10 s of playing time the label is more likely wrong. */
const MS_FROM_DECLARED = 10000;

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

const unitOf = (unit: string | undefined): 's' | 'ms' | 'other' | '' => {
    const u = (unit ?? '').trim().toLowerCase();
    if (!u) return '';
    if (/^(ms|msec|milliseconds?|millisekunden?)$/.test(u)) return 'ms';
    if (/^(s|sec|secs|seconds?|sek|sekunden?)$/.test(u)) return 's';
    return 'other';
};

export function mediaTime({ progress, length, progressUnit, lengthUnit }: MediaTimeInput): MediaTime {
    const pos = num(progress);
    const len = num(length) || undefined; // 0 = live stream, no length
    const pu = unitOf(progressUnit);
    const lu = unitOf(lengthUnit);

    let lengthIsMs: boolean | undefined;
    if (len !== undefined && lu !== 'other') {
        lengthIsMs = lu === 's' ? false : len >= (lu === 'ms' ? MS_FROM_DECLARED : MS_FROM_UNKNOWN);
    }

    let progressIsMs: boolean | undefined;
    if (pu === 's') progressIsMs = false;
    else if (pu === 'ms') progressIsMs = lu === 's' ? true : (lengthIsMs ?? true);
    // No unit: same scale as the length. Without a length it may just as well be a
    // percentage, so there is no time to show.
    else if (pu === '') progressIsMs = lengthIsMs;

    const toSeconds = (v: number | undefined, isMs: boolean | undefined) =>
        v === undefined || isMs === undefined ? undefined : isMs ? v / 1000 : v;
    return { progress: toSeconds(pos, progressIsMs), length: toSeconds(len, lengthIsMs) };
}

/** 222 → "03:42", 3725 → "1:02:05" */
export function formatMediaTime(seconds: number): string {
    const total = Math.floor(seconds);
    const two = (n: number) => String(n).padStart(2, '0');
    const h = Math.floor(total / 3600);
    const rest = `${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
    return h > 0 ? `${h}:${rest}` : rest;
}

/** Whether the times are shown while `showTime` is unset. */
export function mediaTimeDefault(layout: string | undefined, options: Record<string, unknown>): boolean {
    return layout !== 'compact' || !!(options.mediaProgressStrDp || options.mediaLengthStrDp);
}
