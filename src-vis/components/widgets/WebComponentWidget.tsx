import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Puzzle } from 'lucide-react';
import { runGuardedAsync, useWidgetPinGate, type PinGate } from '../../hooks/widgetPinGate';
import {
    importWebComponent,
    isSameTheme,
    NAVIGATE_EVENT,
    resolveManifestUrl,
    type WebComponentElement,
    type WebComponentTheme,
    type WebComponentSocket,
} from '@iobroker/web-components';
import { useT } from '../../i18n';
import { useThemeEpoch } from '../../store/themeEpoch';
import { useDashboardStore } from '../../store/dashboardStore';
import { useNavigationStore } from '../../store/navigationStore';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { useConfigStore } from '../../store/configStore';
import {
    diagnoseWebComponentLoad,
    findKnownWebComponent,
    findRepoWebComponent,
    repoWebComponentName,
    findTabForView,
    HEADER_EVENT,
    headerSource,
    parseComponentHeader,
    resolveWidgetHeader,
    themeFromVars,
    type ComponentHeader,
    typedSettings,
    type WebComponentLoadProblem,
    webComponentClick,
    withoutHostSettings,
} from '../../utils/webComponentHost';
import {
    findWebComponent,
    getWebComponentSocket,
    useRepoWebComponents,
    useWebComponentCatalog,
} from '../../utils/webComponentRegistry';
import type { WidgetProps } from '../../types';
import { useWebComponentValue } from '../../hooks/useWebComponentValue';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useWebComponentDialogs } from './WebComponentDialog';
import { useScaledPx } from '../../contexts/UiScaleContext';
import { useContentAutoHeight } from '../../hooks/useContentAutoHeight';
import { webComponentCanReportHeight } from '../../utils/autoHeight';
import { recordWebComponentMount } from '../../utils/webComponentDiag';

const FILL = { display: 'block', width: '100%', height: '100%' } as const;
/** The component takes no clicks: the widget's click action (if any) answers */
const INERT = { ...FILL, pointerEvents: 'none' } as const;
/** Under autoHeight (#1061) the element takes its natural height: no height:100% */
const NATURAL = { display: 'block', width: '100%' } as const;
/** The event a component may fire with its own height (`{ height }`, ioBroker/web-components#8) */
const RESIZE_EVENT = 'iob-resize';
/** Cap for a reported height — a runaway component must not stretch the grid endlessly */
const MAX_CONTENT_H = 20000;

type Status = 'loading' | 'ready' | 'missing' | 'failed' | 'unset';

/**
 * Shows an ioBroker web component (`@iobroker/web-components`) of an installed
 * adapter: its custom element gets Aura's socket, the settings stored in the
 * widget, the colors and the font of the theme, the edit mode and Aura's dialogs
 * (WebComponentDialog). The element subscribes and writes on its own.
 */
/** The shared socket, with `setState` (commands, ack false) behind the widget's PIN. */
function withPinGate(socket: WebComponentSocket, gateRef: { current: PinGate | null }): WebComponentSocket {
    const wrapped = Object.create(socket) as WebComponentSocket;
    wrapped.setState = (id: string, val: unknown, ack?: boolean) => {
        if (ack) return socket.setState(id, val, ack);
        return runGuardedAsync(gateRef.current, id, () => socket.setState(id, val, ack)).then((r) => {
            if (r === null) throw new Error('cancelled');
        });
    };
    return wrapped;
}

export function WebComponentWidget({ config, editMode }: WidgetProps) {
    const t = useT();
    const opts = config.options ?? {};
    const tag = typeof opts.wcTag === 'string' ? opts.wcTag : '';
    const showTitle = opts.showTitle !== false;
    const showIcon = opts.showIcon !== false;
    const iconSize = useScaledPx((opts.iconSize as number) || 20);
    // does the component take clicks? If not, a click is the widget's (its click action, if set)
    const click = webComponentClick(opts.wcClick);
    const inert = !editMode && click === 'off';
    const titleAlign = (opts.titleAlign as string) ?? 'left';
    const valueDp = typeof opts.wcValueDp === 'string' ? opts.wcValueDp : '';
    const WidgetIcon = getWidgetIcon(opts.icon as string | undefined, Puzzle);

    const { components, loading } = useWebComponentCatalog();
    const component = findWebComponent(components, tag, opts.wcAdapter);
    // "Höhe automatisch an Inhalt anpassen" (#1061): only for a component whose manifest
    // declares size.autoHeight. Aura sets `autoHeight` on the element, which then drops
    // height:100% and scales by its width; the widget's root is measured like a list's.
    const contentAuto = useContentAutoHeight(config);
    const fit = contentAuto.fit && !!component && webComponentCanReportHeight(opts);
    const measureRef = contentAuto.measureRef;
    const known = component ? undefined : findKnownWebComponent(tag, opts.wcAdapter);
    const lang = useConfigStore((s) => s.frontend.language ?? 'de');
    // in the editor, a component that is neither installed nor known: its name from the repository
    const repo = findRepoWebComponent(
        useRepoWebComponents(!!editMode && !!tag && !loading && !component && !known),
        tag,
        opts.wcAdapter,
    );

    const [status, setStatus] = useState<Status>(tag ? 'loading' : 'unset');
    const [error, setError] = useState('');
    // why it failed, when the module or the shared React it imports is not served
    const [problem, setProblem] = useState<WebComponentLoadProblem | null>(null);
    useEffect(() => {
        if (!tag) {
            setStatus('unset');
            return;
        }
        if (!component) {
            setStatus(loading ? 'loading' : 'missing');
            return;
        }
        let alive = true;
        setStatus('loading');
        setProblem(null);
        // The module first: the element must have its class before it gets its properties
        importWebComponent(component).then(
            () => alive && setStatus('ready'),
            (e: unknown) => {
                if (!alive) return;
                console.warn(`[webcomponent] <${tag}> failed to load:`, e);
                setError(e instanceof Error ? e.message : String(e));
                setStatus('failed');
                // the browser names neither the file nor the reason: look for it
                void diagnoseWebComponentLoad(component.moduleUrl).then((p) => alive && setProblem(p));
            },
        );
        return () => {
            alive = false;
        };
    }, [tag, component, loading]);

    const elRef = useRef<WebComponentElement | null>(null);
    const hostRef = useRef<HTMLDivElement | null>(null);

    // socket: one bridge for all elements, per language of the frontend (its systemLang).
    // With a PIN on the widget's controls (options.actionPin) the element gets a
    // wrapper whose writes wait for it — sendTo stays open, components read with it.
    const pinGate = useWidgetPinGate();
    const pinGateRef = useRef(pinGate);
    pinGateRef.current = pinGate;
    const gated = !!pinGate;
    useLayoutEffect(() => {
        if (status !== 'ready') return;
        let alive = true;
        void getWebComponentSocket(lang).then((socket) => {
            if (alive && elRef.current) elRef.current.socket = gated ? withPinGate(socket, pinGateRef) : socket;
        });
        return () => {
            alive = false;
        };
    }, [status, gated, lang]);

    // settings: a new object only when the values changed - the element subscribes anew on each one
    // (without what the widget frame covers itself - the element keeps its defaults there)
    const settingsJson = JSON.stringify(
        component
            ? withoutHostSettings(
                  typedSettings(component.manifest, opts.wcSettings),
                  tag,
                  component.adapter,
                  component.manifest,
              )
            : {},
    );
    const settings = useMemo(
        () => JSON.parse(settingsJson) as Record<string, string | number | boolean>,
        [settingsJson],
    );
    useLayoutEffect(() => {
        if (status === 'ready' && elRef.current) elRef.current.settings = settings;
    }, [status, settings]);

    useLayoutEffect(() => {
        if (status === 'ready' && elRef.current) elRef.current.editMode = editMode;
    }, [status, editMode]);

    // for the diagnostics report: the element's box when it got ready
    useLayoutEffect(() => {
        if (status === 'ready' && elRef.current) recordWebComponentMount(elRef.current);
    }, [status]);

    // autoHeight: set only once it is on - a host that never sets it keeps every component as before.
    // Remembered per element (a component may have a getter): false only for one that got true.
    const autoSetRef = useRef<Element | null>(null);
    useLayoutEffect(() => {
        const el = elRef.current as (WebComponentElement & { autoHeight?: boolean }) | null;
        if (status !== 'ready' || !el) return;
        if (fit) {
            el.autoHeight = true;
            autoSetRef.current = el;
        } else if (autoSetRef.current === el) {
            el.autoHeight = false;
            autoSetRef.current = null;
        }
    }, [status, fit]);

    // iob-resize: a component that knows its height better than a measurement (during an
    // animation) reports it - the element then takes exactly that height
    const [reportedH, setReportedH] = useState<number | null>(null);
    useEffect(() => {
        const el = elRef.current;
        setReportedH(null);
        if (status !== 'ready' || !el || !fit) return;
        const onResize = (event: Event): void => {
            const h = (event as CustomEvent<{ height?: unknown } | null>).detail?.height;
            if (typeof h !== 'number' || !Number.isFinite(h)) return;
            setReportedH(Math.min(MAX_CONTENT_H, Math.max(0, Math.round(h))));
        };
        el.addEventListener(RESIZE_EVENT, onResize);
        return () => el.removeEventListener(RESIZE_EVENT, onResize);
    }, [status, fit, tag]);

    // theme: Aura's variables as they apply to this widget (a section may have its own theme)
    const themeEpoch = useThemeEpoch();
    // remembered per element: after a reconnect the catalog is read again and the element
    // is created anew - it needs the theme even when the theme itself did not change (#1043)
    const themeRef = useRef<{ el: WebComponentElement; theme: WebComponentTheme } | null>(null);
    useLayoutEffect(() => {
        if (status !== 'ready' || !elRef.current || !hostRef.current) return;
        const css = getComputedStyle(hostRef.current);
        const root = getComputedStyle(document.documentElement);
        const theme = themeFromVars(
            (name) => css.getPropertyValue(name),
            root.colorScheme === 'dark',
            css.fontFamily,
            parseFloat(root.fontSize) || 16,
        );
        const el = elRef.current;
        if (themeRef.current?.el === el && isSameTheme(themeRef.current.theme, theme)) return;
        themeRef.current = { el, theme };
        el.theme = theme;
    }, [status, themeEpoch]);

    // dialogs: in Aura's look instead of the browser's <dialog>
    const dialog = useWebComponentDialogs(elRef, status === 'ready', editMode, config);

    // iob-navigate: show a tab of this layout, named by slug, id or name
    useEffect(() => {
        const el = elRef.current;
        if (status !== 'ready' || !el) return;
        const onNavigate = (event: Event): void => {
            if (editMode) return;
            const view = (event as CustomEvent<{ view?: unknown }>).detail?.view;
            const { layouts, activeLayoutId } = useDashboardStore.getState();
            const layout = layouts.find((l) => l.id === activeLayoutId);
            const target = findTabForView(view, layouts, activeLayoutId, layout?.activeSectionId);
            if (!target) return;
            event.preventDefault();
            useNavigationStore.getState().navigateTo(target.layoutId, target.tabId, undefined, target.sectionId);
        };
        el.addEventListener(NAVIGATE_EVENT, onNavigate);
        return () => el.removeEventListener(NAVIGATE_EVENT, onNavigate);
    }, [status, editMode]);

    // title row: Aura's own, or what the component reports (wcTitleSource / wcIconSource)
    const titleSource = headerSource(opts.wcTitleSource);
    const iconSource = headerSource(opts.wcIconSource);
    const wantsHeader = titleSource === 'component' || iconSource === 'component';
    const [header, setHeader] = useState<ComponentHeader>({});
    // on the box, which exists before the element: a component that reports while it is
    // connected (in the same commit that creates it) is heard as well
    useEffect(() => {
        const box = hostRef.current;
        if (!box || !wantsHeader) return;
        const onHeader = (event: Event): void => setHeader(parseComponentHeader((event as CustomEvent).detail));
        box.addEventListener(HEADER_EVENT, onHeader);
        return () => box.removeEventListener(HEADER_EVENT, onHeader);
    }, [wantsHeader]);
    useEffect(() => {
        if (status !== 'ready' || !wantsHeader) {
            setHeader({});
            return;
        }
        // a component may also keep it in its `header` property
        const own = parseComponentHeader((elRef.current as unknown as { header?: unknown } | null)?.header);
        if (own.title || own.icon) setHeader(own);
    }, [status, wantsHeader, tag]);
    const shown = resolveWidgetHeader(
        { titleSource, iconSource },
        config.title ?? '',
        header,
        component ? resolveManifestUrl(component.manifest.icon, component.url) : undefined,
        (url) => (component ? resolveManifestUrl(url, component.url) : url),
    );
    // value: bound to a datapoint (wcValueDp) - state -> element.value, iob-change -> state
    useWebComponentValue(elRef, status === 'ready', valueDp, editMode);

    let body: React.ReactNode;
    if (status === 'ready' && component) {
        // inert: no pointer, no focus, no keys - the frame's click action gets the click
        body = createElement(component.manifest.tag, {
            ref: elRef,
            style: fit
                ? {
                      ...NATURAL,
                      ...(reportedH != null ? { height: reportedH } : {}),
                      ...(inert ? { pointerEvents: 'none' as const } : {}),
                  }
                : inert
                  ? INERT
                  : FILL,
            ...(inert ? { inert: '' } : {}),
        });
    } else if (editMode || status === 'unset') {
        const text =
            status === 'unset'
                ? t('wc.unset')
                : status === 'missing'
                  ? known
                      ? t('wc.missingAdapter', {
                            name: lang === 'de' ? known.name.de : known.name.en,
                            adapter: known.adapter,
                            version: known.minVersion,
                        })
                      : repo
                        ? t('wc.missingAdapter', {
                              name: repoWebComponentName(repo, lang) || tag,
                              adapter: repo.adapter,
                              version: repo.version,
                          })
                        : t('wc.missing', { tag })
                  : status === 'failed'
                    ? problem?.kind === 'module'
                        ? t('wc.failedModule', { tag, adapter: component?.adapter ?? '', status: problem.status })
                        : problem?.kind === 'react'
                          ? t('wc.failedReact', { tag, file: problem.file, status: problem.status })
                          : t('wc.failed', { tag, error })
                    : t('common.loading');
        body = (
            <div
                className={`${fit ? 'py-4' : 'h-full'} flex items-center justify-center text-center text-xs px-2`}
                style={{ color: 'var(--text-secondary)' }}
            >
                {text}
            </div>
        );
    } else {
        body = null; // at runtime a missing component stays empty instead of showing an error
    }

    return (
        <div ref={measureRef} className={`aura-widget-row flex flex-col ${fit ? '' : 'h-full'}`}>
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-1 shrink-0 mb-1 min-w-0">
                        {showIcon && shown.iconUrl ? (
                            <img
                                src={shown.iconUrl}
                                alt=""
                                className="aura-widget-icon object-contain"
                                style={{ width: iconSize, height: iconSize, flexShrink: 0 }}
                            />
                        ) : showIcon ? (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                            />
                        ) : null}
                        {showTitle && (
                            <p
                                className="aura-widget-title text-xs truncate flex-1 min-w-0"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                }}
                            >
                                {shown.title}
                            </p>
                        )}
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                <HeaderSlotsRow2 />
            </HeaderGroup>
            <div
                ref={hostRef}
                // the component answers its clicks itself: the frame's click action stays quiet
                data-no-popup={!editMode && click === 'component' ? '' : undefined}
                data-wc-click={click}
                className={`aura-widget-value relative ${fit ? '' : 'flex-1 min-h-0'}`}
                style={{ color: 'var(--text-primary)' }}
            >
                {body}
            </div>
            {dialog}
        </div>
    );
}
