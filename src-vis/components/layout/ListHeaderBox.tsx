import type { ReactNode } from 'react';

/**
 * Header box of list-like widgets (static list, waste collection, calendar): the
 * title row (plus header row 2) with the same padding and divider as the static list,
 * so these widgets read alike side by side.
 */
export function ListHeaderBox({
    show = true,
    spaced = true,
    divider = true,
    children,
}: {
    /** False when the header is empty (title and icon off, no header items): no lone divider. */
    show?: boolean;
    /** Space below the divider; off where the parent column already has a gap. */
    spaced?: boolean;
    /** Option `headerDivider`. Off keeps the line's room (transparent), so the height never jumps. */
    divider?: boolean;
    children: ReactNode;
}): ReactNode {
    if (!show) return children;
    return (
        <div
            className={`shrink-0 py-1.5 ${spaced ? 'mb-1.5 ' : ''}flex flex-col gap-1 min-w-0`}
            style={{ borderBottom: `1px solid ${divider ? 'var(--widget-border)' : 'transparent'}` }}
            data-list-header=""
        >
            {children}
        </div>
    );
}

/** Title classes shared with the static list header. */
export const LIST_TITLE_CLS = 'aura-widget-title text-xs font-semibold truncate flex-1 min-w-0';

/** Widget types whose header draws the divider (option headerDivider, header dialog toggle). */
export const LIST_HEADER_TYPES: ReadonlySet<string> = new Set([
    'list',
    'autolist',
    'trash',
    'trashSchedule',
    'calendar',
]);
