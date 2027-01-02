/**
 * Button sizes of the media player in px (#1094). Both are free numbers; nothing set
 * keeps the built-in sizes. The same rule is used by aura_measure (lib/mcp/measure.js).
 */
const MIN_PX = 16;
const MAX_PX = 160;
/** How much larger Play is than the other buttons when only `buttonSize` is set. */
const PLAY_EXTRA_PX = 10;

function px(value: unknown): number | undefined {
    const n = typeof value === 'string' && value.trim() ? Number(value) : value;
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.min(MAX_PX, Math.max(MIN_PX, n)) : undefined;
}

export interface MediaButtonSizes {
    /** Previous, next, stop, shuffle, repeat, mute. */
    button?: number;
    play?: number;
}

export function mediaButtonSizes(options: Record<string, unknown>): MediaButtonSizes {
    const button = px(options.buttonSize);
    return { button, play: px(options.playButtonSize) ?? (button === undefined ? undefined : button + PLAY_EXTRA_PX) };
}

/** Fixed box for a round button; the padding of the built-in size must not add to it. */
export function roundButtonStyle(size: number): React.CSSProperties {
    return {
        width: size,
        height: size,
        padding: 0,
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
    };
}
