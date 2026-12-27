import { useEffect, useMemo, useRef, useState } from 'react';
import { Code2 } from 'lucide-react';
import { useDatapoint } from '../../hooks/useDatapoint';
import { useT } from '../../i18n';
import { useTemplateStates } from '../../hooks/useTemplateValues';
import { useTemplateSpecials } from '../../hooks/useTemplateSpecials';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { SwipeEdges } from '../common/SwipeEdges';
import { resolveSandboxAttr, type SandboxPreset } from '../../utils/iframeSandbox';
import { iframeScrollingAttr, resolveHtmlInteractionMode } from '../../utils/iframeInteraction';
import { resolveHtmlAssets } from '../../utils/assetUrl';
import { extractTemplateDpRefs, renderTemplate } from '../../utils/htmlTemplate';
import { BRIDGE_SIZE, injectBridge, injectSizeReporter, sandboxAllowsScripts } from '../../utils/htmlBridge';
import { useHtmlBridge } from '../../hooks/useHtmlBridge';
import { useContentAutoHeight } from '../../hooks/useContentAutoHeight';
import { useWidgetWriteLock } from '../../hooks/widgetWriteLock';
import { extractJsonPath } from '../../utils/dpRef';
import { formatNum, type NumberFormat } from '../../utils/formatValue';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import type { WidgetProps } from '../../types';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';

/** Cap for a reported content height — a runaway page must not stretch the grid endlessly. */
const MAX_CONTENT_H = 20000;
/** Frame height under autoHeight until the document has reported (the browser's iframe default). */
const INITIAL_CONTENT_H = 150;

export function HtmlWidget({ config, onNeedsActionButton }: WidgetProps) {
    const opts = config.options ?? {};
    const htmlContent = (opts.htmlContent as string) ?? '';
    const htmlDatapoint = (opts.htmlDatapoint as string) ?? '';
    const scrollable = (opts.scrollable as boolean) ?? true;
    // Same trade-off as the iFrame widget: the srcDoc frame is its own document,
    // so a click inside it never reaches the click action. `action` lays a blocker
    // over the content and turns the whole surface into the click target (#773).
    const interactionMode = resolveHtmlInteractionMode(opts);
    const sandboxPreset = opts.sandboxPreset as SandboxPreset | undefined;
    const sandboxCustom = opts.sandboxCustom as string | undefined;
    const sandboxAttr = resolveSandboxAttr(sandboxPreset, sandboxCustom, 'standard');
    // `window.aura` inside the frame — bindings read, this writes (issue #649).
    // Pointless without scripts, so a sandbox that forbids them turns it off.
    const apiEnabled = opts.htmlApi !== false && sandboxAllowsScripts(sandboxAttr);
    const showTitle = opts.showTitle !== false;
    const showIcon = opts.showIcon !== false;
    const iconSize = useScaledPx((opts.iconSize as number) || 20);
    const titleAlign = (opts.titleAlign as string) ?? 'left';
    const WidgetIcon = getWidgetIcon(opts.icon as string | undefined, Code2);
    // "Höhe automatisch an Inhalt anpassen" (#884): the frame reports its document
    // height (utils/htmlBridge SIZE_SCRIPT), the iframe takes it, and the root's
    // height goes to the Dashboard like the list widgets' (utils/autoHeight).
    const { fit, measureRef } = useContentAutoHeight(config);
    const [contentH, setContentH] = useState<number | null>(null);

    const { value: dpValue } = useDatapoint(htmlDatapoint);
    const { defaultDecimals, numberFormat: globalNumFmt } = useGlobalSettingsStore();
    const decimals = (opts.decimals as number) ?? defaultDecimals;
    const numFmt = (opts.numberFormat as NumberFormat | undefined) ?? globalNumFmt;

    const rawHtml = htmlDatapoint && dpValue != null && dpValue !== '' ? String(dpValue) : htmlContent;

    // Datapoint placeholders: `{0_userdata.0.temp}` for any state, `{dp}` for the
    // widget's own value datapoint, both with an optional JSON path
    // (`{dp}#battery.soc`, see utils/htmlTemplate). Tokens are also filled in HTML
    // that comes FROM a datapoint, so a script can deliver the markup only once and
    // aura keeps the values live.
    //
    // `{dp}` prefers the explicit option and falls back to the widget's main
    // datapoint (set e.g. when the widget was created from one).
    const mainDp = (opts.valueDatapoint as string) || config.datapoint || '';
    const { value: mainValue } = useDatapoint(mainDp);
    const tokenRefs = useMemo(() => extractTemplateDpRefs(rawHtml), [rawHtml]);
    const tokenStates = useTemplateStates(tokenRefs);
    const specials = useTemplateSpecials(config);
    const t = useT();

    const fmt = (v: unknown): string => {
        if (v === null || v === undefined) return '–';
        return typeof v === 'number' ? formatNum(v, decimals, numFmt) : String(v);
    };

    // srcDoc has no base URL of its own, so `<img src="/adapter/…">` inside the
    // sandbox would resolve against aura's own server and 404 — rewrite every
    // src the same way as the standalone image widget does. (issue #519)
    const html = useMemo(() => {
        if (!rawHtml) return rawHtml;
        const filled = renderTemplate(rawHtml, {
            vars: mainDp ? { dp: fmt(mainValue) } : {},
            resolve: (ref) => fmt(tokenStates[ref]?.val),
            resolveVarPath: (name, path) => (name === 'dp' ? fmt(extractJsonPath(mainValue, path)) : '–'),
            // Calculating forms work on raw values: a display-formatted "1.234,5"
            // could not be multiplied, and a decimal comma would wreck SVG geometry.
            resolveRaw: (ref, field) => tokenStates[ref]?.[field] ?? null,
            rawVars: { dp: mainValue ?? null, ...specials },
            ops: { formatNum: (v, d) => formatNum(v, d, numFmt), decimals, t },
        });
        const withAssets = resolveHtmlAssets(filled);
        const withApi = apiEnabled ? injectBridge(withAssets) : withAssets;
        return fit ? injectSizeReporter(withApi) : withApi;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rawHtml, tokenStates, mainValue, mainDp, decimals, numFmt, specials, apiEnabled, fit, t]);

    const frameRef = useRef<HTMLIFrameElement>(null);
    // Only this widget's own frame is heard — same gate as the bridge.
    useEffect(() => {
        if (!fit) return;
        const onMessage = (ev: MessageEvent) => {
            const win = frameRef.current?.contentWindow;
            if (!win || ev.source !== win) return;
            const d = ev.data as { source?: unknown; h?: unknown } | null;
            if (!d || d.source !== BRIDGE_SIZE || typeof d.h !== 'number' || !Number.isFinite(d.h)) return;
            setContentH(Math.min(MAX_CONTENT_H, Math.max(0, Math.round(d.h))));
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [fit]);
    // The frame's own script can write datapoints through `window.aura`. In a
    // locked editor it must not — the bridge stays closed, so a page that writes
    // on load leaves the house alone while the dashboard is being built. (#655)
    const writeLocked = useWidgetWriteLock();
    useHtmlBridge(frameRef, apiEnabled && !writeLocked);

    // The sandboxed srcDoc frame is its own document, so clicks in the rendered
    // HTML never reach the frame's click action — ask for the action button.
    // `action` has its own blocker below.
    useEffect(() => {
        onNeedsActionButton?.(!!html && interactionMode === 'content');
    }, [onNeedsActionButton, html, interactionMode]);

    if (!html) {
        return (
            <div ref={measureRef} className={`aura-widget-row flex flex-col ${fit ? '' : 'h-full'}`}>
                <HeaderGroup>
                    {(showTitle || showIcon) && (
                        <TitleRow align={titleAlign} className="flex items-center gap-1 shrink-0 mb-1 min-w-0">
                            {showIcon && (
                                <WidgetIcon
                                    className="aura-widget-icon"
                                    size={iconSize}
                                    style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                                />
                            )}
                            {showTitle && (
                                <p
                                    className="aura-widget-title text-xs truncate flex-1 min-w-0"
                                    style={{
                                        '--aura-title-color': 'var(--text-secondary)',
                                        textAlign: titleAlign as React.CSSProperties['textAlign'],
                                    }}
                                >
                                    {config.title}
                                </p>
                            )}
                            <HeaderSlotsInline />
                        </TitleRow>
                    )}
                    <HeaderSlotsRow2 />
                </HeaderGroup>
                <div
                    className={`flex flex-col items-center justify-center ${fit ? 'py-4' : 'flex-1'} gap-2`}
                    style={{ color: 'var(--text-secondary)' }}
                >
                    <WidgetIcon size={32} strokeWidth={1} />
                    <span className="text-xs opacity-60">{t('html.empty')}</span>
                </div>
            </div>
        );
    }

    return (
        <div ref={measureRef} className={`aura-widget-row flex flex-col ${fit ? '' : 'h-full'}`}>
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-1 shrink-0 mb-1 min-w-0">
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                            />
                        )}
                        {showTitle && (
                            <p
                                className="aura-widget-title text-xs truncate flex-1 min-w-0"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                }}
                            >
                                {config.title}
                            </p>
                        )}
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                <HeaderSlotsRow2 />
            </HeaderGroup>
            <div className={`relative flex flex-col ${fit ? '' : 'flex-1 min-h-0'}`}>
                <iframe
                    ref={frameRef}
                    srcDoc={html}
                    sandbox={sandboxAttr}
                    title={config.title || 'HTML'}
                    className={`aura-widget-value aura-frame-neutral w-full block ${fit ? '' : 'flex-1 min-h-0'}`}
                    style={{ border: 'none', ...(fit ? { height: contentH ?? INITIAL_CONTENT_H } : null) }}
                    // A blocked frame cannot be scrolled — its scrollbar would be dead chrome.
                    // Under autoHeight the frame follows its content and never scrolls
                    // either: a width change overflows briefly before the new height lands,
                    // a classic scrollbar steals ~15 px, the content rewraps and the bar
                    // can stick (#940).
                    scrolling={scrollable && !fit ? iframeScrollingAttr(interactionMode) : 'no'}
                />
                {/* Interaction blocker — also the click path for the widget's action (#773) */}
                {interactionMode === 'action' && (
                    <div className="absolute inset-0 z-[1]" style={{ pointerEvents: 'all' }} />
                )}
                {interactionMode !== 'action' && <SwipeEdges />}
            </div>
        </div>
    );
}
