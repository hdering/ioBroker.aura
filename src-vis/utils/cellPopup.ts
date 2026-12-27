import type { BackgroundImage, CellPopupOptions, ClickAction, PopupCountdownPosition } from '../types';
import type { RowPopupOptions } from './rowClickAction';

/**
 * Click action of one part of a widget (custom-grid cell, energy-flow node).
 *
 * The part stores `clickAction` + `popup`; the ClickActionEditor reads and writes
 * the widget-level option names (`clickAction`, `popup*`) and useRowPopup takes
 * `rowPopup*`. These are the mappings between the three.
 */
export interface PartClickAction {
    clickAction?: ClickAction;
    popup?: CellPopupOptions;
}

/**
 * Options of the proxy config handed to the ClickActionEditor. A stored 'none'
 * keeps the widget type's default action out of the editor.
 */
export function partActionToEditorOptions(part: PartClickAction): Record<string, unknown> {
    const p = part.popup ?? {};
    return {
        clickAction: part.clickAction ?? { kind: 'none' },
        popupTitle: p.title,
        popupHideTitle: p.hideTitle,
        popupWidth: p.width,
        popupHeight: p.height,
        popupFullscreen: p.fullscreen,
        popupHideClose: p.hideClose,
        popupAutoCloseSec: p.autoCloseSec,
        popupAutoCloseCountdown: p.autoCloseCountdown,
        popupTransparency: p.transparency,
        popupBackdropDim: p.backdropDim,
        popupBackground: p.background,
        popupPadding: p.padding,
        popupBackgroundImage: p.backgroundImage,
    };
}

/** What the editor returned, as stored on the part; both fields undefined when switched off. */
export function partActionFromEditorOptions(options: Record<string, unknown> | undefined): PartClickAction {
    const o = options ?? {};
    const action = o.clickAction as ClickAction | undefined;
    if (!action || action.kind === 'none') return { clickAction: undefined, popup: undefined };
    const popup: CellPopupOptions = {
        title: (o.popupTitle as string) || undefined,
        hideTitle: (o.popupHideTitle as boolean) || undefined,
        width: o.popupWidth as number | undefined,
        height: o.popupHeight as number | undefined,
        fullscreen: (o.popupFullscreen as boolean) || undefined,
        hideClose: (o.popupHideClose as boolean) || undefined,
        autoCloseSec: o.popupAutoCloseSec as number | undefined,
        autoCloseCountdown: o.popupAutoCloseCountdown as PopupCountdownPosition | undefined,
        transparency: o.popupTransparency as number | undefined,
        backdropDim: o.popupBackdropDim as number | undefined,
        background: (o.popupBackground as string) || undefined,
        padding: o.popupPadding as number | undefined,
        backgroundImage: o.popupBackgroundImage as BackgroundImage | undefined,
    };
    const hasPopup = Object.values(popup).some((v) => v !== undefined);
    return { clickAction: action, popup: hasPopup ? popup : undefined };
}

/** Popup settings as useRowPopup takes them (title and hideTitle are separate arguments there). */
export function cellPopupOpts(p: CellPopupOptions | undefined): RowPopupOptions | undefined {
    if (!p) return undefined;
    return {
        rowPopupWidth: p.width,
        rowPopupHeight: p.height,
        rowPopupFullscreen: p.fullscreen,
        rowPopupHideClose: p.hideClose,
        rowPopupAutoCloseSec: p.autoCloseSec,
        rowPopupAutoCloseCountdown: p.autoCloseCountdown,
        rowPopupTransparency: p.transparency,
        rowPopupBackdropDim: p.backdropDim,
        rowPopupBackground: p.background,
        rowPopupPadding: p.padding,
        rowPopupBackgroundImage: p.backgroundImage,
    };
}
