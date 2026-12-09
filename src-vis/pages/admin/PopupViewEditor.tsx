import { useCallback, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import ReactGridLayout from 'react-grid-layout/legacy';
import { ArrowLeft, Database, Image as ImageIcon, Plus, Upload } from 'lucide-react';
import {
    usePopupConfigStore,
    BUILTIN_VIEW_IDS,
    MAX_POPUP_TRANSPARENCY,
    MAX_POPUP_PADDING,
    pctOrUndefined,
    pxOrUndefined,
    DEFAULT_POPUP_BACKGROUND,
} from '../../store/popupConfigStore';
import { useEffectiveSettings } from '../../hooks/useEffectiveSettings';
import { useCustomCss } from '../../hooks/useCustomCss';
import { WidgetFrame } from '../../components/layout/WidgetFrame';
import { popupViewFillWidget } from '../../components/widgets/popup/TabEmbedBody';
import { ImportWidgetDialog } from '../../components/config/ImportWidgetDialog';
import { ManualWidgetDialog } from '../../components/config/ManualWidgetDialog';
import { PopupBackgroundField } from '../../components/common/PopupBackgroundField';
import { BackgroundImageField } from '../../components/config/BackgroundImageField';
import { BackgroundImageLayer, BG_IMAGE_HOST_STYLE } from '../../components/common/BackgroundImageLayer';
import { ConfigModal } from '../../components/config/ConfigModal';
import { PopupCountdownSelect } from '../../components/config/PopupCountdownSelect';
import { activeBgImage } from '../../utils/backgroundImage';
import { ActiveLayoutContext } from '../../contexts/ActiveLayoutContext';
import {
    RenderTransformContext,
    SharedTemplateContext,
    type RenderTransform,
} from '../../contexts/RenderTransformContext';
import { DatapointPicker } from '../../components/config/DatapointPicker';
import { buildPopupSubMap, resolvePopupWidget } from '../../utils/popupPlaceholders';
import { useDpNameVars } from '../../hooks/useDpNameVars';
import { findPopupPreviewTriggers } from '../../utils/popupPreviewTriggers';
import { WIDGET_BY_TYPE, ALL_POPUP_PLACEHOLDER_KEYS } from '../../widgetRegistry';
import { useSuperAdmin } from '../../hooks/useSuperAdmin';
import type { WidgetConfig } from '../../types';
import { useGridEditInteraction } from '../../hooks/useGridEditInteraction';
import { TouchArrangeToggle } from '../../components/layout/TouchArrangeToggle';
import { ScaleProvider, effectiveControlScale } from '../../contexts/UiScaleContext';

const DEFAULT_MARGIN = 10;

/** Worked example used throughout the reference panel — a thermostat with Ist-/Soll-
 *  Temperatur as siblings, which is exactly the tricky case ({{parent}}.TIST). */
const EXAMPLE_MAIN_DP = 'alias.0.Heizung.Bad.TSOLL';

/** Documented DP placeholders with their resolved value for EXAMPLE_MAIN_DP. */
const PLACEHOLDER_DOCS: { token: string; example: string; desc: string }[] = [
    { token: '{{dp}}', example: 'alias.0.Heizung.Bad.TSOLL', desc: 'Haupt-Datenpunkt (voll)' },
    { token: '{{parent}}', example: 'alias.0.Heizung.Bad', desc: 'Eltern-Strang (ohne letztes Segment)' },
    {
        token: '{{parent2}}',
        example: 'alias.0.Heizung',
        desc: 'Eine Ebene höher ({{parent3}} usw. — z. B. für den Wartungskanal eines HomeMatic-Geräts)',
    },
    { token: '{{name}}', example: 'TSOLL', desc: 'Letztes Segment' },
    {
        token: '[[dp]]',
        example: '21.5',
        desc: 'Wert des Datenpunkts (Popup-Titel und Widget-Name jedes Widgets)',
    },
];

/** Concrete usage scenarios — what to type, in which field, and what comes out.
 *  These cover the non-obvious cases (sibling DPs, chart series, JSON path). */
const PLACEHOLDER_SCENARIOS: { value: string; field: string; result: string }[] = [
    {
        value: '{{parent}}.TIST',
        field: 'Datenpunkt eines weiteren Wert-/Anzeige-Widgets',
        result: 'alias.0.Heizung.Bad.TIST',
    },
    {
        value: '{{parent}}.TSOLL',
        field: 'Diagramm (Erweitert) → Serie → Datenpunkt',
        result: 'alias.0.Heizung.Bad.TSOLL',
    },
    {
        value: '{{parent}}.BOOST',
        field: 'Schalter- oder Button-Datenpunkt',
        result: 'alias.0.Heizung.Bad.BOOST',
    },
    {
        value: '{{dp}}#battery.soc',
        field: 'Datenpunkt mit JSON-Pfad (Wert aus JSON-Payload)',
        result: 'alias.0.Heizung.Bad.TSOLL#battery.soc',
    },
    {
        value: '{{name}}',
        field: 'Widget-Titel',
        result: 'TSOLL',
    },
    {
        value: '[[{{parent}}.TIST]] °C',
        field: 'Widget-Titel (jedes Widget)',
        result: '21.5 °C (live)',
    },
    {
        value: '{{name}} · [[{{parent}}.TIST]] °C',
        field: 'Popup-Titel (Klick-Aktion)',
        result: 'TSOLL · 21.5 °C (live)',
    },
];

/** Option-based placeholders (everything beyond the core DP vars), listed as plain chips. */
const OPTION_PLACEHOLDER_KEYS = ALL_POPUP_PLACEHOLDER_KEYS.filter((k) => !['dp', 'parent', 'name'].includes(k));

export function PopupViewEditor() {
    const { viewId } = useParams<{ viewId: string }>();
    const navigate = useNavigate();
    // Touch devices: locked unless arranging, grip-only drags (#699).
    const gridEdit = useGridEditInteraction(true);
    const {
        views,
        addWidgetToView,
        removeWidgetFromView,
        updateWidgetInView,
        copyView,
        setViewAutoCloseSec,
        setViewAutoCloseCountdown,
        setViewTransparency,
        setViewBackdropDim,
        setViewPadding,
        setViewBackground,
        setViewBackgroundImage,
    } = usePopupConfigStore();

    const globalPopupBackground = usePopupConfigStore((s) => s.globalPopupBackground);
    const globalPopupBackgroundImage = usePopupConfigStore((s) => s.globalPopupBackgroundImage);
    const [showBgImage, setShowBgImage] = useState(false);

    const isSuperAdmin = useSuperAdmin();
    const view = views.find((v) => v.id === viewId);
    const previewBgImage = activeBgImage(view?.backgroundImage) ?? activeBgImage(globalPopupBackgroundImage);
    const settings = useEffectiveSettings();
    // Popups render inside the frontend, where the custom CSS (fonts!) styles them —
    // the designer shows them the same way, confined to the canvas like the
    // dashboard editor (#1052, #710).
    useCustomCss(undefined, undefined, true);
    const cellSize = settings.gridRowHeight ?? 60;
    const snapX = settings.gridSnapX ?? settings.gridRowHeight ?? 60;
    const MARGIN = settings.gridGap ?? DEFAULT_MARGIN;

    const roRef = useRef<ResizeObserver | null>(null);
    const [containerWidth, setContainerWidth] = useState(0);

    const containerRefCallback = useCallback((el: HTMLDivElement | null) => {
        if (roRef.current) {
            roRef.current.disconnect();
            roRef.current = null;
        }
        if (!el) return;
        setContainerWidth(el.clientWidth);
        const ro = new ResizeObserver(([entry]) => {
            setContainerWidth(Math.floor(entry.contentRect.width));
        });
        ro.observe(el);
        roRef.current = ro;
    }, []);

    const cols = containerWidth > 0 ? Math.max(2, Math.floor((containerWidth - MARGIN) / (snapX + MARGIN))) : 12;

    const [showAdd, setShowAdd] = useState(false);
    const [showPlaceholders, setShowPlaceholders] = useState(false);
    const [showImport, setShowImport] = useState(false);

    // Preview source for the {{dp}} placeholders: a widget that opens this view (default:
    // the first one found), a datapoint picked by hand, or none (sample curves). Resolved
    // only for the rendered copy — the stored view keeps its placeholders.
    const previewTriggers = useMemo(() => (view ? findPopupPreviewTriggers(view) : []), [view]);
    const [previewSel, setPreviewSel] = useState<string | null>(null);
    const [customPreviewDp, setCustomPreviewDp] = useState('');
    const [showPreviewPicker, setShowPreviewPicker] = useState(false);
    const effPreviewSel = previewSel ?? (previewTriggers.length > 0 ? 't0' : '');
    const previewTrigger = effPreviewSel.startsWith('t') ? previewTriggers[Number(effPreviewSel.slice(1))] : undefined;
    const previewDp = previewTrigger?.dp ?? (effPreviewSel === 'custom' ? customPreviewDp.trim() : '');
    const previewTriggerWidget = previewTrigger?.widget;
    const previewNameVars = useDpNameVars(previewDp);
    const renderTransform = useMemo<RenderTransform | null>(() => {
        if (!previewDp) return null;
        const subMap = { ...previewNameVars, ...buildPopupSubMap(previewTriggerWidget, previewDp) };
        return (w) => resolvePopupWidget(w, subMap, previewTriggerWidget);
    }, [previewDp, previewTriggerWidget, previewNameVars]);

    if (!viewId || !view) {
        return (
            <div className="flex items-center justify-center h-64 text-sm" style={{ color: 'var(--text-secondary)' }}>
                View nicht gefunden: {viewId}
            </div>
        );
    }

    if (BUILTIN_VIEW_IDS.has(viewId) && !isSuperAdmin) {
        return (
            <div className="flex flex-col items-center justify-center h-64 gap-4">
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Standard-Views können nicht direkt bearbeitet werden.
                </p>
                <button
                    onClick={() => {
                        const id = copyView(viewId);
                        navigate(`/admin/popups/${id}`);
                    }}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium hover:opacity-80 transition-opacity"
                    style={{ background: 'var(--accent)', color: '#fff' }}
                >
                    <Plus size={14} /> Als Kopie bearbeiten
                </button>
                <button
                    onClick={() => navigate('/admin/popups')}
                    className="text-xs hover:opacity-70 transition-opacity"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    Zurück
                </button>
            </div>
        );
    }

    const widgets = view.widgets;
    // Fill tab (#865): like the dashboard editor, the single fill widget covers the whole
    // canvas instead of its grid slot — the popup stretches it the same way.
    const fillWidget = popupViewFillWidget(view);

    const layout = widgets.map((w) => ({
        i: w.id,
        x: w.gridPos.x ?? 0,
        y: w.gridPos.y ?? 9999,
        w: w.gridPos.w ?? 4,
        h: w.gridPos.h ?? 3,
        minH: 1,
    }));

    const syncLayout = (nl: readonly { i: string; x: number; y: number; w: number; h: number }[]) => {
        nl.forEach(({ i, x, y, w: nw, h: nh }) => {
            const widget = widgets.find((wg) => wg.id === i);
            if (!widget) return;
            if (
                widget.gridPos.x !== x ||
                widget.gridPos.y !== y ||
                widget.gridPos.w !== nw ||
                widget.gridPos.h !== nh
            ) {
                updateWidgetInView(viewId, i, { gridPos: { x, y, w: nw, h: nh } });
            }
        });
    };

    // Widgets come from the same "+ Neues Widget" dialog as on a tab, with {{dp}} prefilled.
    // The type's popup placeholders (e.g. setpointDp: '{{dp}}') fill whatever the dialog left empty.
    const handleAddWidget = (widget: WidgetConfig) => {
        const meta = WIDGET_BY_TYPE[widget.type];
        const options: Record<string, unknown> = { ...widget.options };
        for (const [k, v] of Object.entries(meta?.popupDefaults ?? {})) {
            if (options[k] === undefined || options[k] === '') options[k] = v;
        }
        addWidgetToView(viewId, { ...widget, id: `pw-${Date.now()}`, options });
    };

    return (
        <ActiveLayoutContext.Provider value="">
            <div className="flex flex-col h-full">
                {/* Toolbar */}
                <div
                    className="flex flex-wrap items-center gap-3 px-4 py-3 shrink-0"
                    style={{ borderBottom: '1px solid var(--app-border)', background: 'var(--app-surface)' }}
                >
                    <button
                        onClick={() => navigate('/admin/popups')}
                        className="flex items-center gap-1.5 text-xs hover:opacity-70 transition-opacity"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <ArrowLeft size={14} />
                        Zurück
                    </button>
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {view.name}
                    </span>
                    <button
                        onClick={() => setShowPlaceholders((v) => !v)}
                        className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg hover:opacity-80 transition-opacity font-mono"
                        style={{
                            background: showPlaceholders ? 'var(--accent)' : 'var(--app-bg)',
                            color: showPlaceholders ? '#fff' : 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                        title="Verfügbare Platzhalter anzeigen"
                    >
                        {'{{ }}'} Platzhalter
                    </button>
                    <div className="flex-1" />
                    <label
                        className="flex items-center gap-1.5 text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                        title="Auto-Schließen für diese View (Sek., leer = global)"
                    >
                        Auto-Schließen
                        <input
                            type="number"
                            min={0}
                            max={3600}
                            step={1}
                            value={view.autoCloseSec ?? ''}
                            onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === '') return setViewAutoCloseSec(viewId, undefined);
                                const n = Number(raw);
                                setViewAutoCloseSec(viewId, Number.isFinite(n) && n >= 0 ? n : undefined);
                            }}
                            placeholder="global"
                            className="text-xs rounded-lg px-2 py-1.5 focus:outline-none w-20"
                            style={{
                                background: 'var(--app-bg)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--app-border)',
                            }}
                        />
                    </label>
                    <label
                        className="flex items-center gap-1.5 text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                        title="Ecke, in der die Sekunden bis zum Auto-Schließen herunterlaufen (leer = global)"
                    >
                        Countdown
                        <PopupCountdownSelect
                            value={view.autoCloseCountdown}
                            onChange={(pos) => setViewAutoCloseCountdown(viewId, pos)}
                            inheritLabel="global"
                            className="text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                            style={{
                                background: 'var(--app-bg)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--app-border)',
                            }}
                        />
                    </label>
                    <label
                        className="flex items-center gap-1.5 text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                        title="Transparenz des Popups für diese View (%, leer = global)"
                    >
                        Transparenz
                        <input
                            type="number"
                            min={0}
                            max={MAX_POPUP_TRANSPARENCY}
                            step={5}
                            value={view.transparency ?? ''}
                            onChange={(e) => setViewTransparency(viewId, pctOrUndefined(e.target.value))}
                            placeholder="global"
                            className="text-xs rounded-lg px-2 py-1.5 focus:outline-none w-16"
                            style={{
                                background: 'var(--app-bg)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--app-border)',
                            }}
                        />
                    </label>
                    <label
                        className="flex items-center gap-1.5 text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                        title="Abdunklung des Hintergrunds für diese View (%, leer = global)"
                    >
                        Abdunklung
                        <input
                            type="number"
                            min={0}
                            max={100}
                            step={5}
                            value={view.backdropDim ?? ''}
                            onChange={(e) => setViewBackdropDim(viewId, pctOrUndefined(e.target.value))}
                            placeholder="global"
                            className="text-xs rounded-lg px-2 py-1.5 focus:outline-none w-16"
                            style={{
                                background: 'var(--app-bg)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--app-border)',
                            }}
                        />
                    </label>
                    <PopupBackgroundField
                        label="Hintergrund"
                        value={view.background}
                        onChange={(v) => setViewBackground(viewId, v)}
                        inheritLabel="global"
                        inline
                    />
                    <button
                        onClick={() => setShowBgImage(true)}
                        className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] hover:opacity-80"
                        style={{
                            background: 'var(--app-bg)',
                            color: activeBgImage(view.backgroundImage) ? 'var(--accent)' : 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                        title="Hintergrundbild dieser View (leer = global)"
                    >
                        <ImageIcon size={12} /> Hintergrundbild
                    </button>
                    <label
                        className="flex items-center gap-1.5 text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                        title="Innenabstand zwischen Popup-Rand und den Widgets dieser View (px, leer = global)"
                    >
                        Innenabstand
                        <input
                            type="number"
                            min={0}
                            max={MAX_POPUP_PADDING}
                            step={2}
                            value={view.padding ?? ''}
                            onChange={(e) => setViewPadding(viewId, pxOrUndefined(e.target.value))}
                            placeholder="global"
                            className="text-xs rounded-lg px-2 py-1.5 focus:outline-none w-16"
                            style={{
                                background: 'var(--app-bg)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--app-border)',
                            }}
                        />
                    </label>
                    <TouchArrangeToggle />
                    <button
                        onClick={() => setShowAdd(true)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium hover:opacity-80 transition-opacity"
                        style={{ background: 'var(--accent)', color: '#fff' }}
                    >
                        <Plus size={12} /> Neues Widget
                    </button>
                    <button
                        onClick={() => setShowImport(true)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium hover:opacity-80 transition-opacity"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        <Upload size={12} /> Import
                    </button>
                </div>

                {/* Preview datapoint — what {{dp}} resolves to while editing */}
                <div
                    className="flex flex-wrap items-center gap-2 px-4 py-2 shrink-0 text-[11px]"
                    style={{
                        borderBottom: '1px solid var(--app-border)',
                        background: 'var(--app-surface)',
                        color: 'var(--text-secondary)',
                    }}
                >
                    <span title="Gegen diesen Datenpunkt werden die Platzhalter im Editor aufgelöst — Diagramme zeigen dann den echten Verlauf. Gespeichert werden weiter die Platzhalter.">
                        Vorschau mit
                    </span>
                    <select
                        value={effPreviewSel}
                        onChange={(e) => setPreviewSel(e.target.value)}
                        className="text-xs rounded-lg px-2 py-1 focus:outline-none max-w-[28rem]"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        <option value="">Beispieldaten (Platzhalter)</option>
                        {previewTriggers.map((t, i) => (
                            <option key={`${t.widget.id}|${t.dp}`} value={`t${i}`}>
                                {`${t.widget.title || t.widget.type} — ${t.dp}`}
                            </option>
                        ))}
                        <option value="custom">Eigener Datenpunkt…</option>
                    </select>
                    {effPreviewSel === 'custom' && (
                        <>
                            <input
                                type="text"
                                value={customPreviewDp}
                                onChange={(e) => setCustomPreviewDp(e.target.value)}
                                placeholder="z. B. alias.0.Wohnzimmer.Temperatur"
                                className="text-xs rounded-lg px-2 py-1 focus:outline-none font-mono w-72"
                                style={{
                                    background: 'var(--app-bg)',
                                    color: 'var(--text-primary)',
                                    border: '1px solid var(--app-border)',
                                }}
                            />
                            <button
                                onClick={() => setShowPreviewPicker(true)}
                                className="p-1.5 rounded-lg hover:opacity-80 transition-opacity"
                                style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                title="Datenpunkt auswählen"
                            >
                                <Database size={12} />
                            </button>
                        </>
                    )}
                </div>

                {/* Placeholder reference — collapsible, structured */}
                {showPlaceholders && (
                    <div
                        className="shrink-0 px-4 py-3 text-xs"
                        style={{
                            borderBottom: '1px solid var(--app-border)',
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                        }}
                    >
                        <p className="mb-2" style={{ opacity: 0.8 }}>
                            Platzhalter werden beim Öffnen durch Werte des auslösenden Widgets ersetzt — in{' '}
                            <em>jedem</em> Datenpunkt-Feld der Popup-Widgets (auch in Diagramm-Serien, Titeln usw.).
                            Beispiel-Haupt-DP:{' '}
                            <span className="font-mono" style={{ color: 'var(--text-primary)' }}>
                                {EXAMPLE_MAIN_DP}
                            </span>
                        </p>
                        <p className="mb-2" style={{ opacity: 0.8 }}>
                            <span className="font-mono" style={{ color: 'var(--text-primary)' }}>
                                {'{{…}}'}
                            </span>{' '}
                            ersetzt einmalig <em>Text</em>.{' '}
                            <span className="font-mono" style={{ color: 'var(--text-primary)' }}>
                                {'[[…]]'}
                            </span>{' '}
                            liest dagegen laufend den <em>Wert</em> des Datenpunkts — im Popup-Titel und im Namen jedes
                            Widgets. Beides kombinierbar, die Text-Ersetzung läuft zuerst.
                        </p>
                        <table className="border-collapse" style={{ width: 'auto' }}>
                            <thead>
                                <tr style={{ textAlign: 'left', opacity: 0.6 }}>
                                    <th className="pr-6 pb-1 font-normal">Platzhalter</th>
                                    <th className="pr-6 pb-1 font-normal">ergibt</th>
                                    <th className="pb-1 font-normal">Bedeutung</th>
                                </tr>
                            </thead>
                            <tbody>
                                {PLACEHOLDER_DOCS.map((p) => (
                                    <tr key={p.token}>
                                        <td
                                            className="pr-6 py-0.5 font-mono"
                                            style={{ color: 'var(--text-primary)', whiteSpace: 'nowrap' }}
                                        >
                                            {p.token}
                                        </td>
                                        <td className="pr-6 py-0.5 font-mono" style={{ whiteSpace: 'nowrap' }}>
                                            {p.example}
                                        </td>
                                        <td className="py-0.5">{p.desc}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        {/* Concrete usage scenarios — the part editors actually struggle with */}
                        <p className="mt-3 mb-1 font-medium" style={{ color: 'var(--text-primary)', opacity: 0.85 }}>
                            Beispiele
                        </p>
                        <table className="border-collapse" style={{ width: 'auto' }}>
                            <thead>
                                <tr style={{ textAlign: 'left', opacity: 0.6 }}>
                                    <th className="pr-6 pb-1 font-normal">eingeben</th>
                                    <th className="pr-6 pb-1 font-normal">in Feld</th>
                                    <th className="pb-1 font-normal">ergibt</th>
                                </tr>
                            </thead>
                            <tbody>
                                {PLACEHOLDER_SCENARIOS.map((s) => (
                                    <tr key={s.value + s.field}>
                                        <td
                                            className="pr-6 py-0.5 font-mono"
                                            style={{ color: 'var(--text-primary)', whiteSpace: 'nowrap' }}
                                        >
                                            {s.value}
                                        </td>
                                        <td className="pr-6 py-0.5">{s.field}</td>
                                        <td className="py-0.5 font-mono" style={{ whiteSpace: 'nowrap' }}>
                                            {s.result}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        {OPTION_PLACEHOLDER_KEYS.length > 0 && (
                            <div className="mt-3">
                                <span style={{ opacity: 0.6 }}>Aus Widget-Optionen: </span>
                                <span className="inline-flex flex-wrap gap-1 align-middle">
                                    {OPTION_PLACEHOLDER_KEYS.map((key) => (
                                        <span
                                            key={key}
                                            className="px-1.5 py-0.5 rounded font-mono text-[10px]"
                                            style={{
                                                background: 'var(--app-surface)',
                                                border: '1px solid var(--app-border)',
                                            }}
                                        >
                                            {`{{${key}}}`}
                                        </span>
                                    ))}
                                </span>
                            </div>
                        )}
                    </div>
                )}

                {/* Grid canvas — painted in the popup's own surface colour (and image)
                    so the configured contrast to the widget cards is visible while
                    editing. The wrapper carries both, so the image stays put while
                    the canvas scrolls. */}
                <div
                    className="relative flex-1 min-h-0 flex flex-col"
                    style={{
                        background: view.background ?? globalPopupBackground ?? DEFAULT_POPUP_BACKGROUND,
                        ...(previewBgImage ? BG_IMAGE_HOST_STYLE : {}),
                    }}
                >
                    {previewBgImage && <BackgroundImageLayer image={previewBgImage} />}
                    <div
                        ref={containerRefCallback}
                        className="aura-scroll flex-1 overflow-auto p-4"
                        data-aura-scale=""
                        data-aura-css-scope=""
                        style={
                            {
                                // Same widgets as in the popup itself, hence the same font
                                // scale — an unscaled preview lies about what fits (#668).
                                '--font-scale': String(settings.fontScale ?? 1),
                                '--ui-scale': String(effectiveControlScale(settings)),
                            } as React.CSSProperties
                        }
                    >
                        <ScaleProvider settings={settings}>
                            {widgets.length === 0 ? (
                                <div
                                    className="flex items-center justify-center h-48 text-sm"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    Noch keine Widgets — füge oben welche hinzu.
                                </div>
                            ) : fillWidget ? (
                                <RenderTransformContext.Provider value={renderTransform}>
                                    <SharedTemplateContext.Provider value="template">
                                        <div className="h-full" data-aura-popup-fill="">
                                            <WidgetFrame
                                                config={fillWidget}
                                                editMode
                                                onRemove={(id) => removeWidgetFromView(viewId, id)}
                                                onConfigChange={(cfg) => updateWidgetInView(viewId, cfg.id, cfg)}
                                                onCopy={(copy) => addWidgetToView(viewId, copy)}
                                            />
                                        </div>
                                    </SharedTemplateContext.Provider>
                                </RenderTransformContext.Provider>
                            ) : (
                                containerWidth > 0 && (
                                    <RenderTransformContext.Provider value={renderTransform}>
                                        <SharedTemplateContext.Provider value="template">
                                            <ReactGridLayout
                                                className="layout"
                                                layout={layout}
                                                cols={cols}
                                                rowHeight={cellSize}
                                                width={containerWidth}
                                                isDraggable={gridEdit.editable}
                                                isResizable={gridEdit.editable}
                                                draggableCancel=".nodrag"
                                                draggableHandle={gridEdit.draggableHandle}
                                                onDragStart={(_l, _o, _n, _p, e, node) =>
                                                    gridEdit.onInteractStart(e, node)
                                                }
                                                onDrag={(_l, _o, _n, _p, e, node) => gridEdit.onInteract(e, node)}
                                                onResizeStart={(_l, _o, _n, _p, e, node) =>
                                                    gridEdit.onInteractStart(e, node)
                                                }
                                                onResize={(_l, _o, _n, _p, e, node) => gridEdit.onInteract(e, node)}
                                                onDragStop={(nl, _o, _n, _p, e) =>
                                                    gridEdit.mayPersist(e) && syncLayout(nl)
                                                }
                                                onResizeStop={(nl, _o, _n, _p, e) =>
                                                    gridEdit.mayPersist(e) && syncLayout(nl)
                                                }
                                                margin={[MARGIN, MARGIN]}
                                                containerPadding={[0, 0]}
                                            >
                                                {widgets.map((w) => (
                                                    <div key={w.id}>
                                                        <WidgetFrame
                                                            config={w}
                                                            editMode
                                                            onRemove={(id) => removeWidgetFromView(viewId, id)}
                                                            onConfigChange={(cfg) =>
                                                                updateWidgetInView(viewId, cfg.id, cfg)
                                                            }
                                                            onCopy={(copy) => addWidgetToView(viewId, copy)}
                                                        />
                                                    </div>
                                                ))}
                                            </ReactGridLayout>
                                        </SharedTemplateContext.Provider>
                                    </RenderTransformContext.Provider>
                                )
                            )}
                        </ScaleProvider>
                    </div>
                </div>
            </div>
            {showBgImage && (
                <ConfigModal
                    title="Hintergrundbild der View"
                    maxWidth={480}
                    maxHeight={320}
                    padded
                    onClose={() => setShowBgImage(false)}
                >
                    <BackgroundImageField
                        value={activeBgImage(view.backgroundImage)}
                        onChange={(v) => setViewBackgroundImage(viewId, v)}
                        inheritLabel="leer = global"
                    />
                </ConfigModal>
            )}
            {showPreviewPicker && (
                <DatapointPicker
                    currentValue={customPreviewDp}
                    onSelect={(id) => {
                        setCustomPreviewDp(id);
                        setShowPreviewPicker(false);
                    }}
                    onClose={() => setShowPreviewPicker(false)}
                />
            )}
            {showAdd && (
                <ManualWidgetDialog
                    datapointDefault="{{dp}}"
                    onAdd={handleAddWidget}
                    onClose={() => setShowAdd(false)}
                />
            )}
            {showImport && (
                <ImportWidgetDialog
                    datapointDefault="{{dp}}"
                    onAdd={(widget) =>
                        addWidgetToView(viewId, {
                            ...widget,
                            id: `pw-${Date.now()}`,
                            gridPos: { ...widget.gridPos, x: 0, y: 9999 },
                        })
                    }
                    onClose={() => setShowImport(false)}
                />
            )}
        </ActiveLayoutContext.Provider>
    );
}
