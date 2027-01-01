import { createContext, useContext } from 'react';

/**
 * What a widget calls after a change in the dashboard (not the editor) to save it
 * at once — the Zeitschaltuhr's master switch and schedule. Default null = the
 * widget's own dashboard save. The Schaltzentrale (#1096, AutomationItemEditor) renders
 * timers without a tab and saves them itself: there the dashboard save would also
 * write unrelated, unsaved editor changes, so it provides its own (or a no-op).
 */
export const WidgetFlushContext = createContext<(() => void) | null>(null);

export function useWidgetFlush(): (() => void) | null {
    return useContext(WidgetFlushContext);
}
