import { createContext, useContext } from 'react';

/**
 * The frontend is still loading its saved configuration (and, behind a login,
 * the content of the views this viewer may see). A fresh browser - incognito, a
 * new tablet - has no cached copy, so every tab is empty for a moment: it shows
 * a loading notice then instead of "No widgets configured". Default false: the
 * editor, previews and the screenshot harness never wait for it.
 */
export const BootLoadingContext = createContext(false);

export function useBootLoading(): boolean {
    return useContext(BootLoadingContext);
}
