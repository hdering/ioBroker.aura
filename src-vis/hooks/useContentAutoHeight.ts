import { createContext, useCallback, useContext, useRef } from 'react';
import type { WidgetConfig } from '../types';
import { usePopupAutoHeight } from '../contexts/PopupAutoHeightContext';
import { runtimeId, useRuntimeScope } from '../contexts/RenderTransformContext';
import { useAutoHeightStore } from '../store/autoHeightStore';
import { usesContentAutoHeight } from '../utils/autoHeight';

/**
 * True where the surrounding container lays its widgets out on its own and ignores
 * a measured content height — group children (fill-scaled on the group's pitch) and
 * popup-view cells (sized by the popup's own auto-height). The option is then off.
 */
export const ContentAutoHeightBlockedContext = createContext(false);

/**
 * True where the widgets below sit in a stack that takes their content height — the
 * Dashboard's phone/tablet flow and a group's stacked form there. A group drawn as a
 * grid inside it resets it. Turns on `autoHeightMobile` (#1053).
 */
export const StackedLayoutContext = createContext(false);

/**
 * Id the widgets below report their content height under instead of their own — set
 * by a widget mirror (#1041): its body is the source's config (source id), but the
 * height belongs to the mirror's grid item, and the source measures apart from it.
 */
export const ContentAutoHeightIdContext = createContext<string | null>(null);

/**
 * Shared "Höhe automatisch an Inhalt anpassen" wiring for content-driven widgets.
 * `fit`: render at natural height — no h-full/flex-1 fill, no inner scrollbar.
 * `measureRef`: attach to the widget's root; publishes its height to autoHeightStore,
 * which the Dashboard turns into the grid item's row count.
 */
export function useContentAutoHeight(config: WidgetConfig): {
    fit: boolean;
    measureRef: (el: HTMLElement | null) => void;
} {
    const popupAuto = usePopupAutoHeight();
    const blocked = useContext(ContentAutoHeightBlockedContext);
    const stacked = useContext(StackedLayoutContext);
    const on = !blocked && usesContentAutoHeight(config, stacked);
    // Inside an auto-height popup the dialog measures the embedded copy itself, and
    // reporting there would resize the dashboard item too.
    const measureOn = on && !popupAuto;
    // Report under the runtime id, so a tab mirror's copy and the original tab do not
    // overwrite each other's height. A device card already hands its children the
    // scoped id (deviceCardTransform) — that one is kept as is.
    const scope = useRuntimeScope();
    const ownId = useContext(ContentAutoHeightIdContext) ?? config.id;
    const widgetId = scope && !ownId.startsWith(`${scope}~`) ? runtimeId(ownId, scope) : ownId;
    const roRef = useRef<ResizeObserver | null>(null);
    const measureRef = useCallback(
        (el: HTMLElement | null) => {
            if (roRef.current) {
                roRef.current.disconnect();
                roRef.current = null;
            }
            if (!el || !measureOn) {
                useAutoHeightStore.getState().clear(widgetId);
                return;
            }
            // An element without a box is on a tab that is not on screen (display:none) and
            // measures 0, whatever its content. Its last height is kept; empty content that
            // is on screen still has a box and reports its 0.
            const report = () => {
                if (el.getClientRects().length) useAutoHeightStore.getState().setHeight(widgetId, el.offsetHeight);
            };
            report();
            const ro = new ResizeObserver(report);
            ro.observe(el);
            roRef.current = ro;
        },
        [measureOn, widgetId],
    );
    // No unmount effect on top of this: React calls the ref with null when the widget
    // goes away (disconnect + clear above), and a second clear from an effect cleanup
    // would wipe a height that the re-attached ref had just reported (StrictMode).
    return { fit: popupAuto || on, measureRef };
}
