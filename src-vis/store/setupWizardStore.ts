import { create } from 'zustand';
import { useConfigStore } from './configStore';
import { useDashboardStore } from './dashboardStore';
import { isScreenshotMode } from './persistManager';

/**
 * Start assistant (first setup). Open state only — not persisted: whether it was
 * finished or skipped is `frontend.setupWizardDone` in the app config, so it counts
 * for the installation, not for one browser.
 */
/** 'start': first setup (language … page assistant). 'design': only the design steps,
 *  opened from the Frontend-Design page on an installation that is already set up. */
export type SetupWizardMode = 'start' | 'design';

interface SetupWizardState {
    open: boolean;
    mode: SetupWizardMode;
    /** Closed with the X in this session: do not offer it again until the next load. */
    closedThisSession: boolean;
    openWizard: (mode?: SetupWizardMode) => void;
    closeWizard: () => void;
}

export const useSetupWizardStore = create<SetupWizardState>()((set) => ({
    open: false,
    mode: 'start',
    closedThisSession: false,
    openWizard: (mode = 'start') => set({ open: true, mode }),
    closeWizard: () => set({ open: false, closedThisSession: true }),
}));

/**
 * A fresh installation: the assistant was neither finished nor skipped, and the
 * dashboard is still the seeded one — one layout, no widget anywhere. An existing
 * installation with widgets never gets it on its own (only from the overview card).
 */
export function isFreshInstallation(): boolean {
    if (useConfigStore.getState().frontend.setupWizardDone) return false;
    const layouts = useDashboardStore.getState().layouts;
    if (layouts.length > 1) return false;
    return layouts.every((l) => l.sections.every((s) => s.tabs.every((t) => t.widgets.length === 0)));
}

/** Called once the admin's first config load has finished. */
export function offerSetupWizardIfFresh(): void {
    const st = useSetupWizardStore.getState();
    if (st.open || st.closedThisSession) return;
    // The screenshot harness (docs, UI tests) starts from the seeded dashboard too —
    // the assistant would cover every shot. Only a test that asks for it gets it.
    if (isScreenshotMode() && !new URLSearchParams(location.search).has('setupWizard')) return;
    if (isFreshInstallation()) st.openWizard();
}
