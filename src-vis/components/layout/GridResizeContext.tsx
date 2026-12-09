import { createContext } from 'react';

/** How the grid draws one item right now — what react-grid-layout gets. */
export interface GridResizeItem {
    w: number;
    h: number;
    minH?: number;
    maxH?: number;
    isResizable?: boolean;
}

/**
 * The grid a widget sits in (a tab's grid or a group's inner grid), for the "Größe" section of
 * the edit dialog (#1086): it reads the drawn size and limits, and sets a size in cells the
 * same way the corner handle does — neighbours it now covers move down, all of it persisted.
 * Only the size section reads this context, so a new value never re-renders the widget frames.
 */
export interface GridResizeApi {
    cols: number;
    item: (id: string) => GridResizeItem | undefined;
    resize: (id: string, w: number, h: number) => void;
}

export const GridResizeContext = createContext<GridResizeApi | null>(null);
