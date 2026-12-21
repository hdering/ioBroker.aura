/**
 * FillTabToggle — "Fill tab" switch for embed-like widgets (iframe, image, slideshow, camera).
 * The Dashboard renders a `fillTab` widget as an overlay over the whole tab area, a
 * popup view stretches it over the popup body (#865). Either way it only makes sense
 * as the single widget there: greyed out while others share the tab or view.
 * `fillTabMargin` keeps the edge the grid tabs have around their widgets (#1119);
 * `fillTabMarginPx` sets that edge in px instead.
 */
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { useActiveSection } from '../../store/dashboardStore';
import { DEFAULT_POPUP_PADDING, usePopupConfigStore } from '../../store/popupConfigStore';
import { useT } from '../../i18n';

interface Props {
    config: WidgetConfig;
    set: (patch: Record<string, unknown>) => void;
}

export function FillTabToggle({ config, set }: Props) {
    const t = useT();
    const section = useActiveSection();
    const popupView = usePopupConfigStore((s) => s.views.find((v) => v.widgets.some((w) => w.id === config.id)));
    const currentTab = section?.tabs.find((tab) => tab.widgets?.some((w) => w.id === config.id));
    const siblings = popupView?.widgets ?? currentTab?.widgets;
    const otherCount = (siblings?.length ?? 1) - 1;
    const isEnabled = !!config.options?.fillTab;
    const usable = otherCount === 0 || isEnabled;
    const hasMargin = !!config.options?.fillTabMargin;
    const marginPx = config.options?.fillTabMarginPx as number | undefined;
    const pxUsable = isEnabled && hasMargin;
    // The edge used while no px value is set: the popup's inner padding in a popup view,
    // otherwise the grid scroller's padding (p-2 = 8, from sm on p-4 = 16).
    const globalPopupPadding = usePopupConfigStore((s) => s.globalPopupPadding);
    const defaultPx = popupView
        ? (popupView.padding ?? globalPopupPadding ?? DEFAULT_POPUP_PADDING)
        : typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches
          ? 16
          : 8;
    // Text being typed — an emptied field must not snap back to the default mid-edit.
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <>
            <div className="flex items-start justify-between gap-2" data-aura-fill-tab="">
                <div style={{ opacity: usable ? 1 : 0.5 }}>
                    <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.fillTab')}
                    </label>
                    <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {!usable
                            ? t(popupView ? 'cfg.fillTabBlockedPopup' : 'cfg.fillTabBlocked', { n: otherCount })
                            : t(popupView ? 'cfg.fillTabHintPopup' : 'cfg.fillTabHint')}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => {
                        if (usable) set({ fillTab: isEnabled ? undefined : true });
                    }}
                    disabled={!usable}
                    className="relative w-9 h-5 rounded-full transition-colors shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
                    style={{ background: isEnabled ? 'var(--accent)' : 'var(--app-border)' }}
                >
                    <span
                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                        style={{ left: isEnabled ? '18px' : '2px' }}
                    />
                </button>
            </div>
            <div
                className="flex items-start justify-between gap-2"
                data-aura-fill-tab-margin=""
                title={isEnabled ? undefined : t('cfg.fillTabMarginOff')}
            >
                <div style={{ opacity: isEnabled ? 1 : 0.5 }}>
                    <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.fillTabMargin')}
                    </label>
                    <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {isEnabled ? t('cfg.fillTabMarginHint') : t('cfg.fillTabMarginOff')}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => {
                        if (isEnabled) set({ fillTabMargin: hasMargin ? undefined : true });
                    }}
                    disabled={!isEnabled}
                    className="relative w-9 h-5 rounded-full transition-colors shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
                    style={{ background: isEnabled && hasMargin ? 'var(--accent)' : 'var(--app-border)' }}
                >
                    <span
                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                        style={{ left: hasMargin ? '18px' : '2px' }}
                    />
                </button>
            </div>
            <div
                className="flex items-center justify-between gap-2"
                data-aura-fill-tab-margin-px=""
                title={pxUsable ? undefined : t('cfg.fillTabMarginPxOff')}
            >
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)', opacity: pxUsable ? 1 : 0.5 }}>
                    {t('cfg.fillTabMarginPx')}
                </label>
                <div className="flex items-center gap-1 shrink-0">
                    <input
                        type="number"
                        min={0}
                        step={1}
                        value={draft ?? String(marginPx ?? defaultPx)}
                        disabled={!pxUsable}
                        onChange={(e) => {
                            const v = e.target.value.trim();
                            setDraft(v);
                            const n = Number(v);
                            if (v !== '' && Number.isFinite(n)) set({ fillTabMarginPx: Math.max(0, n) });
                        }}
                        onBlur={() => setDraft(null)}
                        className="w-20 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed"
                        style={{
                            background: 'var(--app-bg)',
                            color: marginPx === undefined ? 'var(--text-secondary)' : 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                    />
                    {/* Always rendered, only hidden — the field would jump sideways otherwise. */}
                    <button
                        type="button"
                        onClick={() => {
                            setDraft(null);
                            set({ fillTabMarginPx: undefined });
                        }}
                        title={t('common.reset')}
                        aria-hidden={marginPx === undefined}
                        tabIndex={marginPx === undefined ? -1 : 0}
                        disabled={!pxUsable}
                        className="text-[10px] px-1.5 py-0.5 rounded"
                        data-aura-fill-tab-margin-reset=""
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                            visibility: marginPx === undefined ? 'hidden' : 'visible',
                        }}
                    >
                        <RotateCcw size={12} />
                    </button>
                </div>
            </div>
        </>
    );
}
